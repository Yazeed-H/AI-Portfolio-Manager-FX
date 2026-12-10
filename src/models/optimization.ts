import { finiteNumber } from './cashflows';
import { ageFactor as getAgeFactor } from './client_profile';
import { minimumExpectedReturn, validateRequiredResult } from './required_return';
import { PORTFOLIO_BENCHMARK } from './return_risk';
import {
  contextSignature,
  evaluatePortfolio,
  getShortAlphaThreshold,
  normalTailFactors,
  TOLERANCE,
  TRADING_DAYS,
} from './risk_metrics';
import type { ModelResult, WorkspacePayload } from './types';

const RETURN_BASIS = 'annual_nominal_base_currency';

// Euclidean projection onto the sub-simplex { x >= 0 : sum(x) <= 1 }
function projectSubSimplex(v: number[]): number[] {
  const n = v.length;
  const pos = v.map((x) => Math.max(0, x));
  const sum = pos.reduce((a, b) => a + b, 0);
  if (sum <= 1) return pos;
  const sorted = [...pos].sort((a, b) => b - a);
  let cssv = 0;
  let rho = -1;
  for (let i = 0; i < n; i++) {
    cssv += sorted[i];
    if (sorted[i] - (cssv - 1) / (i + 1) > 0) {
      rho = i;
    }
  }
  let theta = 0;
  if (rho >= 0) {
    let s = 0;
    for (let i = 0; i <= rho; i++) s += sorted[i];
    theta = (s - 1) / (rho + 1);
  }
  return pos.map((x) => Math.max(0, x - theta));
}

function solveConvexOnSimplex(
  dim: number,
  initial: number[],
  evalFn: (x: number[]) => { value: number; grad: number[] },
  maxIter = 800
): number[] {
  let x = projectSubSimplex(initial);
  let y = [...x];
  let t = 1;
  let step = 0.25;

  for (let iter = 0; iter < maxIter; iter++) {
    const { value: fy, grad: gy } = evalFn(y);
    let xNext = x;
    // Backtracking line search along projected gradient
    let accepted = false;
    for (let ls = 0; ls < 40; ls++) {
      const candidate = projectSubSimplex(y.map((yi, i) => yi - step * gy[i]));
      const { value: fc } = evalFn(candidate);
      let quad = fy;
      let normSq = 0;
      for (let i = 0; i < dim; i++) {
        const diff = candidate[i] - y[i];
        quad += gy[i] * diff;
        normSq += diff * diff;
      }
      if (fc <= quad + (0.5 / step) * normSq + 1e-15) {
        xNext = candidate;
        accepted = true;
        break;
      }
      step *= 0.5;
    }
    if (!accepted) break;

    let diffNorm = 0;
    let restartDot = 0;
    for (let i = 0; i < dim; i++) {
      const dx = xNext[i] - x[i];
      diffNorm += dx * dx;
      restartDot += (y[i] - xNext[i]) * dx;
    }

    if (Math.sqrt(diffNorm) < 1e-11 && iter > 20) {
      x = xNext;
      break;
    }

    if (restartDot > 0) {
      // Adaptive FISTA restart
      t = 1;
      y = [...xNext];
    } else {
      const tNext = 0.5 * (1 + Math.sqrt(1 + 4 * t * t));
      const beta = (t - 1) / tNext;
      y = xNext.map((xi, i) => xi + beta * (xi - x[i]));
      t = tNext;
    }
    x = xNext;
    step = Math.min(1.0, step * 1.25);
  }
  return x;
}

export function solveMeanVariance(
  means: number[],
  covariance: number[][],
  cashRate: number,
  aversion: number,
  target: number,
  risk: [number, number, number, number],
  shortIndices: number[]
): ModelResult {
  const n = means.length;
  const s = shortIndices.length;
  const dim = n + s;
  const [horizon, varLimit, esLimit, confidence] = risk;
  const tail = normalTailFactors(horizon, confidence);

  // Build exposure weights w = x_long - x_short (for shortIndices)
  const toWeights = (x: number[]): number[] => {
    const w = x.slice(0, n);
    for (let j = 0; j < s; j++) {
      w[shortIndices[j]] -= x[n + j];
    }
    return w;
  };

  const toExGrad = (wGrad: number[]): number[] => {
    const g = new Array<number>(dim).fill(0);
    for (let i = 0; i < n; i++) g[i] = wGrad[i];
    for (let j = 0; j < s; j++) g[n + j] = -wGrad[shortIndices[j]];
    return g;
  };

  const premiums = new Array<number>(dim).fill(0);
  for (let i = 0; i < n; i++) premiums[i] = means[i] - cashRate;
  for (let j = 0; j < s; j++) premiums[n + j] = -(means[shortIndices[j]] - cashRate);

  const maxPremium = Math.max(0, ...premiums);
  if (cashRate + maxPremium < target - TOLERANCE) {
    return { status: 'infeasible', message: 'The funded portfolio cannot reach the return floor.' };
  }

  const evalStats = (x: number[]) => {
    const w = toWeights(x);
    const sigW = new Array<number>(n).fill(0);
    let variance = 0;
    for (let i = 0; i < n; i++) {
      let rowDot = 0;
      for (let j = 0; j < n; j++) rowDot += covariance[i][j] * w[j];
      sigW[i] = rowDot;
      variance += w[i] * rowDot;
    }
    variance = Math.max(variance, 0);
    const gradVar = toExGrad(sigW.map((v) => 2 * v));
    let ret = cashRate;
    for (let i = 0; i < dim; i++) ret += premiums[i] * x[i];
    return { w, variance, gradVar, ret };
  };

  // Smooth norm sigma = sqrt(variance + eps) to avoid non-differentiability at x=0
  const EPS = 1e-18;
  const evalConstraints = (x: number[]) => {
    const { variance, gradVar, ret } = evalStats(x);
    const sigma = Math.sqrt(variance + EPS);
    const gradSigma = gradVar.map((g) => g / (2 * sigma));
    // g_0 >= 0 => ret - target >= 0
    // g_1 >= 0 => varLimit - (tail[0]*sigma - horizon*ret) >= 0
    // g_2 >= 0 => esLimit - (tail[1]*sigma - horizon*ret) >= 0
    const g = [
      ret - target,
      varLimit - (tail[0] * sigma - horizon * ret),
      esLimit - (tail[1] * sigma - horizon * ret),
    ];
    const grads = [
      premiums,
      gradSigma.map((gs, i) => horizon * premiums[i] - tail[0] * gs),
      gradSigma.map((gs, i) => horizon * premiums[i] - tail[1] * gs),
    ];
    return { g, grads, variance, gradVar, ret };
  };

  // Phase 1: Minimize squared constraint violations over the simplex
  let xPhase1 = solveConvexOnSimplex(
    dim,
    new Array(dim).fill(0),
    (x) => {
      const { g, grads } = evalConstraints(x);
      let val = 0;
      const grad = new Array<number>(dim).fill(0);
      for (let k = 0; k < 3; k++) {
        if (g[k] < 0) {
          val += 0.5 * g[k] * g[k];
          for (let i = 0; i < dim; i++) {
            grad[i] += g[k] * grads[k][i];
          }
        }
      }
      return { value: val, grad };
    },
    1000
  );

  const phase1Check = evalConstraints(xPhase1);
  if (Math.min(...phase1Check.g) < -TOLERANCE) {
    return {
      status: 'infeasible',
      message: 'No funded portfolio meets the return floor and both risk limits.',
    };
  }

  // Phase 2: Augmented Lagrangian over the simplex
  let x = xPhase1;
  const lambda = [0, 0, 0];
  let rho = 20.0;

  for (let outer = 0; outer < 24; outer++) {
    x = solveConvexOnSimplex(
      dim,
      x,
      (cand) => {
        const { g, grads, variance, gradVar, ret } = evalConstraints(cand);
        let val = (aversion * variance) / 2 - ret;
        const grad = gradVar.map((gv, i) => (aversion * gv) / 2 - premiums[i]);
        for (let k = 0; k < 3; k++) {
          const t = lambda[k] - rho * g[k];
          if (t > 0) {
            val += (t * t - lambda[k] * lambda[k]) / (2 * rho);
            for (let i = 0; i < dim; i++) {
              grad[i] -= t * grads[k][i];
            }
          } else {
            val -= (lambda[k] * lambda[k]) / (2 * rho);
          }
        }
        return { value: val, grad };
      },
      700
    );

    const { g } = evalConstraints(x);
    let maxViol = 0;
    for (let k = 0; k < 3; k++) {
      lambda[k] = Math.max(0, lambda[k] - rho * g[k]);
      maxViol = Math.max(maxViol, -g[k]);
    }
    if (maxViol <= 1e-8 && outer >= 6) break;
    rho = Math.min(1e9, rho * 2.5);
  }

  const finalStats = evalConstraints(x);
  if (Math.min(...finalStats.g) < -TOLERANCE || x.reduce((a, b) => a + b, 0) > 1 + TOLERANCE) {
    return {
      status: 'error',
      message: 'The solver did not verify an optimal feasible allocation.',
    };
  }

  const weights = toWeights(x);
  const volatility = Math.sqrt(finalStats.variance);
  const varVal = Math.max(tail[0] * volatility - horizon * finalStats.ret, 0);
  const esVal = Math.max(tail[1] * volatility - horizon * finalStats.ret, 0);
  return {
    status: 'ok',
    weights,
    expected_return: finalStats.ret,
    volatility,
    var: varVal,
    es: esVal,
    utility: finalStats.ret - (aversion * finalStats.variance) / 2,
  };
}

export function run(payload: WorkspacePayload): ModelResult {
  const results = payload.results ?? {};
  const forecasts = results.return_risk;
  const required = results.required_return;
  if (!forecasts || forecasts.status !== 'ok' || !required || required.status !== 'ok') {
    return {
      status: 'not_connected',
      message: 'Run return estimates and the required-return model first.',
    };
  }
  try {
    validateRequiredResult(payload, required);
    const client = payload.client;
    const currency = client.base_currency;
    if (forecasts.currency !== currency || forecasts.return_basis !== RETURN_BASIS) {
      throw new Error("Return estimates must be annual nominal rates in the client's base currency.");
    }
    if (
      (required.currency ?? currency) !== currency ||
      (required.return_basis ?? RETURN_BASIS) !== RETURN_BASIS
    ) {
      throw new Error('The required return must use the same currency and annual basis.');
    }
    if (forecasts.benchmark_ticker !== PORTFOLIO_BENCHMARK) {
      throw new Error('The return estimates must include the SPY forecast.');
    }
    if (finiteNumber(client.deployable_wealth, 'Deployable wealth') <= 0) {
      return {
        status: 'infeasible',
        message: 'No investable wealth remains after the emergency reserve.',
      };
    }

    const constraints = payload.constraints;
    const target = minimumExpectedReturn(required, forecasts);
    const cashRate = finiteNumber(forecasts.risk_free_rate, 'FRED cash return');
    const aversion = finiteNumber(client.risk_aversion, 'Risk aversion');
    const age = finiteNumber(client.age, 'Age');
    const ageFac = getAgeFactor(age);
    const riskInputs = payload.risk;
    const horizon = finiteNumber(riskInputs.horizon_trading_days, 'Risk horizon');
    const confidence = finiteNumber(riskInputs.confidence, 'Risk confidence');
    const varLimit = finiteNumber(riskInputs.max_var, 'VaR limit');
    const esLimit = finiteNumber(riskInputs.max_es, 'Expected shortfall limit');

    if (
      aversion < 0 ||
      confidence <= 0.5 ||
      confidence >= 1 ||
      horizon <= 0 ||
      Math.min(varLimit, esLimit) < 0
    ) {
      throw new Error(
        'Use nonnegative risk aversion and limits, a positive horizon and valid confidence.'
      );
    }

    const matrix = forecasts.annual_covariance;
    const tickers: string[] = matrix.tickers;
    const estimates: Record<string, any> = Object.fromEntries(
      forecasts.estimates.map((row: any) => [row.ticker, row])
    );
    const activeReviewed = Array.isArray(results.market_data?.reviewed_tickers)
      ? results.market_data.reviewed_tickers
      : payload.market.reviewed_tickers;
    const reviewed = new Set(activeReviewed);
    if (
      !tickers.length ||
      new Set(tickers).size !== tickers.length ||
      tickers.length !== Object.keys(estimates).length ||
      tickers.some((t) => !(t in estimates) || !reviewed.has(t)) ||
      reviewed.size !== tickers.length
    ) {
      throw new Error('Reviewed tickers, return estimates and covariance rows must match.');
    }

    const cov: number[][] = matrix.values;
    const means = tickers.map((t) => finiteNumber(estimates[t].forecast_return, `${t} return`));
    const supportedClasses = new Set(['Equity', 'Bond', 'Commodity', 'Alternative']);
    if (tickers.some((t) => !supportedClasses.has(estimates[t].asset_class))) {
      throw new Error('Use Equity, Bond, Commodity, or Alternative estimates; the optimizer adds cash.');
    }
    const alphas = tickers.map((t) => {
      const row = estimates[t];
      return row.asset_class === 'Equity' && row.expected_alpha != null
        ? finiteNumber(row.expected_alpha, `${t} expected alpha`)
        : 0;
    });

    const shortAlphaThreshold = getShortAlphaThreshold(payload);
    const shortIndices: number[] = [];
    for (let i = 0; i < tickers.length; i++) {
      if (
        constraints.allow_short &&
        estimates[tickers[i]].asset_class === 'Equity' &&
        alphas[i] < shortAlphaThreshold
      ) {
        shortIndices.push(i);
      }
    }

    const res = solveMeanVariance(
      means,
      cov,
      cashRate,
      aversion / ageFac,
      target,
      [horizon / TRADING_DAYS, varLimit, esLimit, confidence],
      shortIndices
    );
    res.minimum_expected_return = target;
    res.age_factor = ageFac;
    res.effective_risk_aversion = aversion / ageFac;
    if (res.status !== 'ok') {
      return res;
    }

    const weightsArr: number[] = res.weights;
    delete res.weights;
    const positions = tickers.map((ticker, i) => ({
      ...estimates[ticker],
      weight: weightsArr[i],
      short_eligible: shortIndices.includes(i),
    }));
    const cash = 1 - weightsArr.reduce((a, b) => a + b, 0);
    const shortNotional = weightsArr.reduce((a, w) => a + Math.max(-w, 0), 0);

    const out: ModelResult = {
      ...res,
      status: 'ok',
      currency,
      return_basis: RETURN_BASIS,
      weights: [
        ...positions,
        {
          ticker: `${currency} cash`,
          asset_class: 'Cash',
          weight: Math.max(cash, 0),
          forecast_return: cashRate,
          capm_return: null,
          beta: null,
        },
      ],
      expected_return_display: `${(res.expected_return * 100).toFixed(2)}%`,
      sharpe_display:
        res.volatility > TOLERANCE
          ? ((res.expected_return - cashRate) / res.volatility).toFixed(2)
          : '—',
      short_proceeds_weight: shortNotional,
      short_collateral_weight: shortNotional,
      rationale:
        `Uses age-adjusted risk aversion (${(ageFac * 100).toFixed(0)}% allocation factor). ` +
        `Equity shorts require expected alpha below ${(shortAlphaThreshold * 100).toFixed(1)}% and client permission. ` +
        'Enforces the return floor, funding rules, and normal VaR and ES limits. Bonds, commodities, and alternatives are long-only. ' +
        'Borrowing is prohibited; long purchases plus short collateral fit within investable wealth. ' +
        'Equity shorts require 100% additional cash collateral. Cash earns the modeled risk-free rate, ' +
        'including restricted balances. Short-borrow and trading fees are excluded.',
    };

    const metrics = evaluatePortfolio(payload, out.weights, client.deployable_wealth);
    for (const k of [
      'portfolio_beta',
      'beta_display',
      'risk_free_rate',
      'risk_free_source',
      'volatility',
      'var',
      'es',
      'var_amount',
      'es_amount',
      'volatility_display',
      'var_display',
      'es_display',
      'sharpe_display',
    ]) {
      out[k] = metrics[k];
    }
    out.risk_checks = metrics.checks;
    if (!metrics.all_checks_passed) {
      return {
        status: 'error',
        message: 'Optimized allocation failed the independent portfolio limit checks.',
        risk_checks: metrics.checks,
      };
    }
    const assetCurrencies: Record<string, string> = results.market_data?.asset_currencies ?? {};
    const deployable = Number(client.deployable_wealth) || 0;
    const hedgeRatio = payload.international?.hedge_ratio ?? 0;
    const currMap = new Map<string, { weight: number; assets: number }>();
    for (const pos of out.weights) {
      const c = pos.asset_class === 'Cash' ? currency : assetCurrencies[pos.ticker] ?? 'USD';
      const entry = currMap.get(c) ?? { weight: 0, assets: 0 };
      entry.weight += pos.weight;
      if (Math.abs(pos.weight) > 1e-6) entry.assets += 1;
      currMap.set(c, entry);
    }
    out.currency_exposure = Array.from(currMap.entries()).map(([curr, info]) => {
      const isForeign = curr !== currency;
      const unhedgedWeight = info.weight;
      const netFxWeight = isForeign ? unhedgedWeight * (1 - hedgeRatio) : 0;
      return {
        currency: curr,
        assets: info.assets,
        portfolio_weight: unhedgedWeight,
        net_unhedged_fx_weight: isForeign ? netFxWeight : 0,
        amount_base_currency: unhedgedWeight * deployable,
        status: isForeign
          ? hedgeRatio > 0
            ? `${(hedgeRatio * 100).toFixed(0)}% forward hedged`
            : 'Unhedged foreign currency'
          : 'Domestic base currency',
      };
    });

    out.context_signature = contextSignature(payload);
    return out;
  } catch (err: any) {
    return {
      status: 'error',
      message: `Optimization unavailable: ${err?.message ?? String(err)}`,
    };
  }
}
