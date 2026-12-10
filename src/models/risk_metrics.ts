import { finiteNumber, sha256Hex } from './cashflows';
import { minimumExpectedReturn } from './required_return';
import type { ModelResult, WorkspacePayload } from './types';

export const TRADING_DAYS = 252;
export const SHORT_ALPHA_THRESHOLD = -0.025;
export const TOLERANCE = 1e-7;

export function getShortAlphaThreshold(payload?: WorkspacePayload): number {
  const raw = payload?.risk?.short_alpha_threshold;
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : SHORT_ALPHA_THRESHOLD;
}

// Acklam's inverse normal CDF approximation (error < 1.15e-9)
export function normInvCdf(p: number): number {
  if (p <= 0 || p >= 1) throw new Error('Probability must be in (0, 1).');
  const a = [
    -3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2,
    1.38357751867269e2, -3.066479806614716e1, 2.506628277459239,
  ];
  const b = [
    -5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2,
    6.680131188771972e1, -1.328068155288572e1,
  ];
  const c = [
    -7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838,
    -2.549732539343734, 4.374664141464968, 2.938163982698783,
  ];
  const d = [
    7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996,
    3.754408661907416,
  ];
  const pLow = 0.02425;
  const pHigh = 1 - pLow;
  if (p < pLow) {
    const q = Math.sqrt(-2 * Math.log(p));
    return (
      (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
    );
  }
  if (p <= pHigh) {
    const q = p - 0.5;
    const r = q * q;
    return (
      ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) /
      (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1)
    );
  }
  const q = Math.sqrt(-2 * Math.log(1 - p));
  return -(
    (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
    ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
  );
}

export function normPdf(x: number): number {
  return Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI);
}

export function normalTailFactors(horizonYears: number, confidence: number): [number, number] {
  const z = normInvCdf(confidence);
  const sqrtH = Math.sqrt(horizonYears);
  return [sqrtH * z, sqrtH * (normPdf(z) / (1 - confidence))];
}

export function normalRisk(
  expectedReturn: number,
  annualVariance: number,
  horizonDays: number,
  confidence: number
) {
  const mean = finiteNumber(expectedReturn, 'Expected return');
  const variance = finiteNumber(annualVariance, 'Annual variance');
  const days = finiteNumber(horizonDays, 'Risk horizon');
  const level = finiteNumber(confidence, 'Confidence');
  if (variance < -TOLERANCE || days <= 0 || level <= 0.5 || level >= 1) {
    throw new Error('Use nonnegative variance, a positive horizon and confidence between 0.5 and 1.');
  }
  const sigma = Math.sqrt(Math.max(variance, 0));
  const horizon = days / TRADING_DAYS;
  const [fVar, fEs] = normalTailFactors(horizon, level);
  return {
    expected_return: mean,
    volatility: sigma,
    var: Math.max(fVar * sigma - horizon * mean, 0),
    es: Math.max(fEs * sigma - horizon * mean, 0),
    confidence: level,
    horizon_trading_days: days,
  };
}

export function contextSignature(payload: WorkspacePayload): string {
  const data: Record<string, any> = {
    client: payload.client ?? {},
    risk: payload.risk ?? {},
    goals: payload.goals ?? [],
    preferences: payload.preferences ?? '',
    flows: (payload as any).flows ?? {},
  };
  data.constraints = {
    allow_short: payload.constraints?.allow_short,
    allow_borrowing: payload.constraints?.allow_borrowing,
    allow_negative_cash: payload.constraints?.allow_negative_cash,
    use_short_proceeds_for_longs: payload.constraints?.use_short_proceeds_for_longs,
    short_collateral_required: payload.constraints?.short_collateral_required,
    funding_limit: payload.constraints?.funding_limit,
  };
  data.market = {
    reviewed_tickers: payload.market?.reviewed_tickers,
    universe: payload.market?.universe,
    asset_classes: payload.market?.asset_classes,
    bond_assumed_maturities: payload.market?.bond_assumed_maturities,
  };
  const results = payload.results ?? {};
  data.return_risk = results.return_risk ?? {};
  data.required_return = results.required_return ?? {};
  return sha256Hex(data);
}

export interface PositionRow {
  ticker: string;
  asset_class: string;
  weight: number;
  [key: string]: any;
}

export function evaluatePortfolio(
  payload: WorkspacePayload,
  positions: PositionRow[],
  portfolioValue: number
): ModelResult {
  const forecasts = payload.results?.return_risk;
  if (!forecasts || forecasts.status !== 'ok') {
    throw new Error('Run the return-risk model first.');
  }
  const currency = payload.client.base_currency;
  if (forecasts.currency !== currency) {
    throw new Error('Portfolio and forecasts must use the same base currency.');
  }
  const wealth = finiteNumber(portfolioValue, 'Portfolio value');
  if (wealth <= 0) {
    throw new Error('Positive portfolio equity is required for risk checks.');
  }
  const cashRate = finiteNumber(forecasts.risk_free_rate, 'FRED cash rate');
  const matrix = forecasts.annual_covariance;
  const tickers: string[] = matrix.tickers;
  if (!tickers.length || new Set(tickers).size !== tickers.length) {
    throw new Error('Covariance tickers must be unique and non-empty.');
  }
  const cov: number[][] = matrix.values;
  if (
    cov.length !== tickers.length ||
    cov.some((row) => row.length !== tickers.length || row.some((v) => !Number.isFinite(v)))
  ) {
    throw new Error('Invalid covariance matrix.');
  }
  // Verify positive semidefinite symmetry
  for (let i = 0; i < tickers.length; i++) {
    for (let j = i; j < tickers.length; j++) {
      if (Math.abs(cov[i][j] - cov[j][i]) > 1e-8) {
        throw new Error('Covariance matrix must be symmetric.');
      }
    }
    if (cov[i][i] < -1e-10) {
      throw new Error('Covariance matrix must be positive semidefinite.');
    }
  }

  const estimates: Record<string, any> = {};
  for (const row of forecasts.estimates) {
    estimates[row.ticker] = row;
  }

  const weightsMap: Record<string, number> = Object.fromEntries(tickers.map((t) => [t, 0]));
  const allWeights: number[] = [];
  const seen = new Set<string>();
  let cash = 0;
  let bondOk = true;
  let shortOk = true;
  const allowShort = Boolean(payload.constraints?.allow_short);

  for (const pos of positions) {
    const ticker = pos.ticker;
    const assetClass = pos.asset_class;
    const w = finiteNumber(pos.weight, `${ticker} weight`);
    if (seen.has(ticker)) {
      throw new Error('Duplicate ticker in portfolio weights.');
    }
    seen.add(ticker);
    allWeights.push(w);
    if (assetClass === 'Cash') {
      cash += w;
    } else {
      if (!(ticker in estimates) || estimates[ticker].asset_class !== assetClass) {
        throw new Error(`Ticker ${ticker} does not match return_risk estimates.`);
      }
      weightsMap[ticker] = w;
      if (
        (assetClass === 'Bond' || assetClass === 'Commodity' || assetClass === 'Alternative') &&
        w < -TOLERANCE
      ) {
        bondOk = false;
      }
      if (w < -TOLERANCE) {
        const est = estimates[ticker];
        const shortAlphaLimit = getShortAlphaThreshold(payload);
        if (!allowShort || assetClass !== 'Equity' || !(est.expected_alpha < shortAlphaLimit)) {
          shortOk = false;
        }
      }
    }
  }

  const wVec = tickers.map((t) => weightsMap[t]);
  let mean = cash * cashRate;
  for (let i = 0; i < tickers.length; i++) {
    mean += wVec[i] * estimates[tickers[i]].forecast_return;
  }
  let variance = 0;
  for (let i = 0; i < tickers.length; i++) {
    for (let j = 0; j < tickers.length; j++) {
      variance += wVec[i] * cov[i][j] * wVec[j];
    }
  }
  if (variance < -1e-8) {
    throw new Error('Portfolio variance cannot be negative.');
  }
  variance = Math.max(variance, 0);

  const limits = payload.risk;
  const metrics = normalRisk(mean, variance, limits.horizon_trading_days, limits.confidence);
  const varLimit = finiteNumber(limits.max_var, 'VaR limit');
  const esLimit = finiteNumber(limits.max_es, 'ES limit');
  if (Math.min(varLimit, esLimit) < 0) {
    throw new Error('Risk limits must be nonnegative.');
  }
  const longWeight = wVec.reduce((acc, w) => acc + Math.max(w, 0), 0);
  const shortWeight = wVec.reduce((acc, w) => acc + Math.max(-w, 0), 0);
  const sumAll = allWeights.reduce((a, b) => a + b, 0);

  const checks: Record<string, boolean> = {
    weights_sum_to_one: Math.abs(sumAll - 1.0) <= TOLERANCE,
    nonnegative_cash: cash >= -TOLERANCE,
    funding_and_short_collateral: longWeight + shortWeight <= 1 + TOLERANCE,
    bonds_long_only: bondOk,
    equity_shorts_eligible: shortOk,
    var_within_limit: metrics.var <= varLimit + TOLERANCE,
    es_within_limit: metrics.es <= esLimit + TOLERANCE,
  };

  const required = payload.results?.required_return;
  let minFloor: number | undefined;
  if (required && required.status === 'ok') {
    minFloor = minimumExpectedReturn(required, forecasts);
    checks.return_floor_met = mean >= minFloor - TOLERANCE;
  }

  const betas: Record<string, number> = forecasts.asset_betas ?? {};
  const hasAllBetas = tickers.every((t) => typeof betas[t] === 'number');
  const beta = hasAllBetas ? tickers.reduce((acc, t) => acc + weightsMap[t] * betas[t], 0) : null;

  const result: ModelResult = {
    ...metrics,
    status: 'ok',
    currency,
    portfolio_value: wealth,
    risk_free_rate: cashRate,
    risk_free_source: forecasts.risk_free_source,
    risk_parameter_basis: 'Existing annual forecasts and covariance; no stressed-distribution estimation',
    var_limit: varLimit,
    es_limit: esLimit,
    var_amount: metrics.var * wealth,
    es_amount: metrics.es * wealth,
    volatility_display: `${(metrics.volatility * 100).toFixed(2)}%`,
    var_display: `${(metrics.var * 100).toFixed(2)}%`,
    es_display: `${(metrics.es * 100).toFixed(2)}%`,
    portfolio_beta: beta,
    beta_display: beta !== null ? beta.toFixed(3) : '—',
    sharpe_display:
      metrics.volatility > TOLERANCE ? ((mean - cashRate) / metrics.volatility).toFixed(2) : '—',
    checks,
    all_checks_passed: Object.values(checks).every(Boolean),
  };
  if (minFloor !== undefined) {
    result.minimum_expected_return = minFloor;
  }
  return result;
}

export function run(payload: WorkspacePayload): ModelResult {
  const results = payload.results ?? {};
  const optimization = results.optimization;
  if (!optimization || optimization.status !== 'ok') {
    return { status: 'not_connected', message: 'Optimize the portfolio before calculating risk.' };
  }
  try {
    const sig = contextSignature(payload);
    if (optimization.context_signature !== sig) {
      throw new Error('Plan or risk inputs changed. Recalculate optimization first.');
    }
    const rebalancing = results.rebalancing ?? {};
    const useRebalanced =
      rebalancing.status === 'ok' &&
      rebalancing.context_signature === sig &&
      JSON.stringify(rebalancing.scenario) === JSON.stringify(payload.stress ?? {});
    const positions = useRebalanced ? rebalancing.target_weights : optimization.weights;
    const wealth = useRebalanced
      ? rebalancing.portfolio_value_after_shock
      : payload.client.deployable_wealth;
    const result = evaluatePortfolio(payload, positions, wealth);
    result.portfolio_basis = useRebalanced
      ? 'Proposed post-rebalancing portfolio'
      : 'Optimized portfolio';
    return result;
  } catch (err: any) {
    return {
      status: 'error',
      message: `Risk metrics unavailable: ${err?.message ?? String(err)}`,
    };
  }
}
