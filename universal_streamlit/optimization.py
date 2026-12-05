"""Lecture 5 constrained mean–variance optimizer for Universal."""

import math

import numpy as np

from .common import PORTFOLIO_BENCHMARK, TRADING_DAYS, _finite_number
from .optimization_solver import _solve

RETURN_BASIS = "annual_nominal_base_currency"
TOLERANCE = 1e-7




def run(payload: dict) -> dict:
    """Recompute the return floor from the latest model outputs and optimize."""
    results = payload.get("results", {})
    forecasts = results.get("return_risk", {})
    required = results.get("required_return", {})
    if any(item.get("status") != "ok" for item in (forecasts, required)):
        return {"status": "not_connected", "message": "Run return estimates and the required-return model first."}

    try:
        client = payload["client"]
        currency = client["base_currency"]
        if forecasts["currency"] != currency or forecasts["return_basis"] != RETURN_BASIS:
            raise ValueError("Return estimates must be annual nominal rates in the client's base currency.")
        if required.get("currency", currency) != currency or required.get("return_basis", RETURN_BASIS) != RETURN_BASIS:
            raise ValueError("The required return must use the same currency and annual basis.")
        if forecasts["benchmark_ticker"] != PORTFOLIO_BENCHMARK:
            raise ValueError("The return estimates must include the SPY forecast.")
        if _finite_number(client["deployable_wealth"], "Deployable wealth") <= 0:
            return {"status": "infeasible", "message": "No investable wealth remains after the emergency reserve."}

        constraints = payload["constraints"]
        targets = [
            _finite_number(required["required_return"], "Required return"),
            _finite_number(forecasts["benchmark_expected_return"], "SPY expected return"),
        ]
        if constraints.get("use_custom_return_target", False):
            targets.append(_finite_number(constraints.get("desired_return"), "Desired return"))
        target = max(targets)
        cash_rate = _finite_number(payload["market"]["risk_free_rate"], "Cash return")
        aversion = _finite_number(client["risk_aversion"], "Risk aversion")
        risk_inputs = payload["risk"]
        horizon = _finite_number(risk_inputs["horizon_trading_days"], "Risk horizon")
        confidence = _finite_number(risk_inputs["confidence"], "Risk confidence")
        var_limit = _finite_number(risk_inputs["max_var"], "VaR limit")
        es_limit = _finite_number(risk_inputs["max_es"], "Expected shortfall limit")
        if aversion < 0 or not 0.5 < confidence < 1 or horizon <= 0 or min(var_limit, es_limit) < 0:
            raise ValueError("Use nonnegative risk aversion and limits, a positive horizon and valid confidence.")

        matrix = forecasts["annual_covariance"]
        tickers = matrix["tickers"]
        estimates = {row["ticker"]: row for row in forecasts["estimates"]}
        reviewed = set(payload["market"]["reviewed_tickers"])
        if not tickers or len(set(tickers)) != len(tickers) or set(tickers) != set(estimates) or set(tickers) != reviewed:
            raise ValueError("Reviewed tickers, return estimates and covariance rows must match.")
        covariance = np.asarray(matrix["values"], dtype=float)
        if covariance.shape != (len(tickers), len(tickers)) or not np.isfinite(covariance).all():
            raise ValueError("The covariance matrix must be square, finite and ordered by ticker.")
        if not np.allclose(covariance, covariance.T, rtol=0, atol=1e-10):
            raise ValueError("The covariance matrix must be symmetric.")
        eigenvalues, eigenvectors = np.linalg.eigh((covariance + covariance.T) / 2)
        if eigenvalues[0] < -1e-10:
            raise ValueError("The covariance matrix must be positive semidefinite.")
        covariance = (eigenvectors * np.maximum(eigenvalues, 0)) @ eigenvectors.T
        means = np.array([_finite_number(estimates[t]["forecast_return"], f"{t} return") for t in tickers])
        if any(estimates[t]["asset_class"] not in {"Equity", "Bond"} for t in tickers):
            raise ValueError("Use Equity and Bond estimates; the optimizer adds cash.")

        result = _solve(
            means, covariance, cash_rate, aversion, target,
            (horizon / TRADING_DAYS, var_limit, es_limit, confidence),
            constraints.get("allow_short", False),
        )
        result["minimum_expected_return"] = target
        if result["status"] != "ok":
            return result

        weights = result.pop("weights")
        positions = [
            {**estimates[ticker], "weight": float(weight)}
            for ticker, weight in zip(tickers, weights)
        ]
        cash = 1 - float(weights.sum())
        short_notional = float(-np.minimum(weights, 0).sum())
        result.update({
            "status": "ok",
            "currency": currency,
            "return_basis": RETURN_BASIS,
            "weights": [*positions, {
                "ticker": f"{currency} cash", "asset_class": "Cash", "weight": max(cash, 0.0),
                "forecast_return": cash_rate, "capm_return": None, "beta": None,
            }],
            "expected_return_display": f"{result['expected_return']:.2%}",
            "sharpe_display": (
                f"{(result['expected_return'] - cash_rate) / result['volatility']:.2f}"
                if result["volatility"] > TOLERANCE else "—"
            ),
            "short_proceeds_weight": short_notional,
            "short_collateral_weight": short_notional,
            "rationale": (
                "Maximizes lecture mean–variance utility under the return floor, funding rules, and normal "
                "VaR and ES limits. Shorts require 100% additional cash collateral. Cash earns the modeled "
                "risk-free rate, including restricted balances. Short-borrow and trading fees are excluded."
            ),
        })
        return result
    except (AttributeError, KeyError, TypeError, ValueError, OverflowError, np.linalg.LinAlgError) as error:
        return {"status": "error", "message": f"Optimization unavailable: {error}"}
