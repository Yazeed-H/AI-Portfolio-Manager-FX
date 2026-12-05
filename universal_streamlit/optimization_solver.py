"""Numerical mean-variance solver and normal VaR/ES constraints."""
import math
from statistics import NormalDist
import numpy as np
from scipy.optimize import minimize
TOLERANCE=1e-7

def _solve(means, covariance, cash_rate, aversion, target, risk, allow_short):
    size = len(means)
    identity = np.eye(size)
    # One unit of additional cash collateral per unit short, plus segregated proceeds.
    exposure = np.concatenate((identity, -identity), axis=1) if allow_short else identity
    premiums = (means - cash_rate) @ exposure
    dimension = len(premiums)
    horizon, var_limit, es_limit, confidence = risk
    normal = NormalDist()
    z_score = normal.inv_cdf(confidence)
    tail = np.sqrt(horizon) * np.array([z_score, normal.pdf(z_score) / (1 - confidence)])
    risk_limits = np.array([var_limit, es_limit])

    def annual_return(x):
        return cash_rate + premiums @ x

    def statistics(x):
        weights = exposure @ x
        variance = max(float(weights @ covariance @ weights), 0.0)
        gradient = exposure.T @ covariance @ weights
        return variance, gradient

    def loss(x):
        variance, _ = statistics(x)
        return tail * math.sqrt(variance) - horizon * annual_return(x)

    def utility_cost(x):
        variance, _ = statistics(x)
        return aversion * variance / 2 - annual_return(x)

    def utility_gradient(x):
        _, gradient = statistics(x)
        return aversion * gradient - premiums

    def margins(x):
        return np.r_[1 - x.sum(), annual_return(x) - target, risk_limits - loss(x)]

    def margin_gradient(x):
        variance, gradient = statistics(x)
        sigma_gradient = gradient / math.sqrt(variance) if variance > 0 else np.zeros(dimension)
        risk_gradient = horizon * premiums - tail[:, None] * sigma_gradient
        return np.vstack([-np.ones(dimension), premiums, risk_gradient])

    if cash_rate + max(0.0, float(premiums.max())) < target - TOLERANCE:
        return {"status": "infeasible", "message": "The funded portfolio cannot reach the return floor."}

    # First minimize a common violation of the return and risk constraints.
    # The funding constraint remains hard while finding a feasible starting point.
    bounds = [(0, 1)] * dimension
    zero = np.zeros(dimension)
    initial_slack = max(0.0, -float(margins(zero)[1:].min()))

    def relaxed(y):
        return margins(y[:-1]) + y[-1] * np.array([0, 1, 1, 1])

    def relaxed_gradient(y):
        return np.column_stack([margin_gradient(y[:-1]), [0, 1, 1, 1]])

    options = {"ftol": 1e-12, "maxiter": 1000}
    phase = minimize(
        lambda y: y[-1], np.r_[zero, initial_slack], method="SLSQP",
        jac=lambda y: np.r_[zero, 1], bounds=[*bounds, (0, None)],
        constraints={"type": "ineq", "fun": relaxed, "jac": relaxed_gradient},
        options=options,
    )
    if not phase.success or relaxed(phase.x).min() < -TOLERANCE:
        return {"status": "error", "message": "The solver could not verify feasibility."}
    if margins(phase.x[:-1]).min() < -TOLERANCE:
        return {"status": "infeasible", "message": "No funded portfolio meets the return floor and both risk limits."}

    optimum = minimize(
        utility_cost, phase.x[:-1], method="SLSQP", jac=utility_gradient, bounds=bounds,
        constraints={"type": "ineq", "fun": margins, "jac": margin_gradient},
        options=options,
    )
    if not optimum.success or margins(optimum.x).min() < -TOLERANCE:
        return {"status": "error", "message": "The solver did not verify an optimal feasible allocation."}

    weights = exposure @ optimum.x
    volatility = math.sqrt(statistics(optimum.x)[0])
    var, es = np.maximum(loss(optimum.x), 0)
    return {
        "status": "ok", "weights": weights, "expected_return": float(annual_return(optimum.x)),
        "volatility": volatility, "var": float(var), "es": float(es),
        "utility": float(-utility_cost(optimum.x)),
    }
