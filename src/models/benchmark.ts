import { finiteNumber } from './cashflows';
import { PORTFOLIO_BENCHMARK } from './return_risk';
import { contextSignature } from './risk_metrics';
import type { ModelResult, WorkspacePayload } from './types';

export function weightedReturn(
  payload: WorkspacePayload,
  forecasts: ModelResult,
  optimization: ModelResult
): number {
  const estimates: Record<string, any> = Object.fromEntries(
    forecasts.estimates.map((row: any) => [row.ticker, row])
  );
  const weightedReturns: number[] = [];
  const weights: number[] = [];
  const seen = new Set<string>();

  for (const row of optimization.weights) {
    const ticker: string = row.ticker;
    const assetClass: string = row.asset_class;
    const weight = finiteNumber(row.weight, `${ticker} weight`);
    if (
      seen.has(ticker) ||
      !['Equity', 'Bond', 'Commodity', 'Alternative', 'Cash'].includes(assetClass)
    ) {
      throw new Error('Use distinct tickers and Equity, Bond, Commodity, Alternative or Cash positions.');
    }
    if (assetClass === 'Cash' && weight < 0) {
      throw new Error('Universal requires nonnegative cash.');
    }
    if (weight < 0 && !payload.constraints.allow_short) {
      throw new Error("Short weights require the client's short-selling permission.");
    }
    seen.add(ticker);
    weights.push(weight);
    if (weight === 0) continue;
    let expectedReturn: number;
    if (assetClass === 'Cash') {
      expectedReturn = forecasts.risk_free_rate;
    } else {
      const est = estimates[ticker];
      if (!est || est.asset_class !== assetClass) {
        throw new Error(`${ticker} asset class differs from its return estimate.`);
      }
      expectedReturn = est.forecast_return;
    }
    weightedReturns.push(weight * finiteNumber(expectedReturn, `${ticker} annual return`));
  }

  const sumWeights = weights.reduce((a, b) => a + b, 0);
  if (Math.abs(sumWeights - 1.0) > 0.001) {
    throw new Error('Signed portfolio weights must sum to 1, including cash.');
  }
  return weightedReturns.reduce((a, b) => a + b, 0);
}

export function run(payload: WorkspacePayload): ModelResult {
  const results = payload.results ?? {};
  const forecasts = results.return_risk;
  const optimization = results.optimization;
  if (!forecasts || forecasts.status !== 'ok' || !optimization || optimization.status !== 'ok') {
    return {
      status: 'not_connected',
      message: 'Run return estimates and portfolio optimization before comparing.',
    };
  }
  try {
    if (optimization.context_signature !== contextSignature(payload)) {
      throw new Error('Portfolio inputs changed. Recalculate optimization before comparing returns.');
    }
    const currency = payload.client.base_currency;
    const returnBasis = 'annual_nominal_base_currency';
    if (forecasts.currency !== currency || (optimization.currency ?? currency) !== currency) {
      throw new Error("Both returns must use the client's base currency.");
    }
    for (const r of [forecasts, optimization]) {
      if ((r.return_basis ?? returnBasis) !== returnBasis) {
        throw new Error('Both returns must use the annual nominal return basis.');
      }
    }
    if (forecasts.benchmark_ticker !== PORTFOLIO_BENCHMARK) {
      throw new Error('The benchmark forecast must be for SPY.');
    }
    const spyReturn = finiteNumber(forecasts.benchmark_expected_return, 'SPY forecast');
    const reportedReturn = optimization.expected_return;
    const portfolioReturn = weightedReturn(payload, forecasts, optimization);
    if (
      reportedReturn != null &&
      Math.abs(portfolioReturn - finiteNumber(reportedReturn, 'Optimized portfolio expected return')) > 1e-7
    ) {
      throw new Error('Reported return does not match the current signed weights and forecasts.');
    }
    const gap = portfolioReturn - spyReturn;
    return {
      status: 'ok',
      currency,
      return_basis: returnBasis,
      benchmark_ticker: PORTFOLIO_BENCHMARK,
      comparison: [
        {
          portfolio: 'Optimized portfolio',
          expected_return: portfolioReturn,
          expected_return_above_spy: gap,
        },
        {
          portfolio: 'S&P 500 total return (SPY)',
          expected_return: spyReturn,
          expected_return_above_spy: 0,
        },
      ],
    };
  } catch (err: any) {
    return {
      status: 'error',
      message: `Benchmark comparison unavailable: ${err?.message ?? String(err)}`,
    };
  }
}
