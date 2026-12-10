import { finiteNumber } from './cashflows';
import { getShortAlphaThreshold, TRADING_DAYS } from './risk_metrics';
import type { ModelResult, WorkspacePayload } from './types';

export const PORTFOLIO_BENCHMARK = 'SPY';
export const CAPM_BENCHMARK = '^GSPC';
export const AR1_METHOD = 'AR(1) 252-day conditional forecast';

function dailySimpleReturns(prices: number[]): number[] {
  const rets: number[] = [];
  for (let i = 1; i < prices.length; i++) {
    rets.push(prices[i] / prices[i - 1] - 1);
  }
  return rets;
}

export function annualAr1(returns: number[]): number {
  if (returns.length < 3 || returns.some((v) => !Number.isFinite(v))) {
    throw new Error('AR(1) needs at least three finite daily returns.');
  }
  const n = returns.length - 1;
  let minLag = Infinity;
  let maxLag = -Infinity;
  let sumX = 0;
  let sumY = 0;
  for (let i = 0; i < n; i++) {
    const x = returns[i];
    const y = returns[i + 1];
    if (x < minLag) minLag = x;
    if (x > maxLag) maxLag = x;
    sumX += x;
    sumY += y;
  }
  let intercept: number;
  let persistence: number;
  if (maxLag - minLag === 0) {
    intercept = sumY / n;
    persistence = 0;
  } else {
    const meanX = sumX / n;
    const meanY = sumY / n;
    let sxx = 0;
    let sxy = 0;
    for (let i = 0; i < n; i++) {
      const dx = returns[i] - meanX;
      const dy = returns[i + 1] - meanY;
      sxx += dx * dx;
      sxy += dx * dy;
    }
    persistence = sxx > 0 ? sxy / sxx : 0;
    intercept = meanY - persistence * meanX;
  }
  let nextReturn = returns[returns.length - 1];
  let total = 0;
  for (let d = 0; d < TRADING_DAYS; d++) {
    nextReturn = intercept + persistence * nextReturn;
    if (!Number.isFinite(nextReturn)) {
      throw new Error('AR(1) forecast is not finite.');
    }
    total += nextReturn;
  }
  return total;
}

function sampleMean(arr: number[]): number {
  let s = 0;
  for (const v of arr) s += v;
  return s / arr.length;
}

function sampleCov(a: number[], b: number[]): number {
  const n = a.length;
  if (n < 2) throw new Error('Need at least 2 observations for covariance.');
  const ma = sampleMean(a);
  const mb = sampleMean(b);
  let sum = 0;
  for (let i = 0; i < n; i++) {
    sum += (a[i] - ma) * (b[i] - mb);
  }
  return sum / (n - 1);
}

function sampleCovMatrix(seriesList: number[][]): number[][] {
  const m = seriesList.length;
  const mat: number[][] = Array.from({ length: m }, () => new Array(m).fill(0));
  for (let i = 0; i < m; i++) {
    for (let j = i; j < m; j++) {
      const c = sampleCov(seriesList[i], seriesList[j]) * TRADING_DAYS;
      mat[i][j] = c;
      mat[j][i] = c;
    }
  }
  return mat;
}

export function run(payload: WorkspacePayload): ModelResult {
  const marketData = payload.results?.market_data;
  if (!marketData || marketData.status !== 'ok') {
    return { status: 'not_connected', message: 'Run market_data successfully first.' };
  }
  try {
    const currency = payload.client.base_currency;
    if (marketData.currency !== currency) {
      throw new Error("Adjusted prices must use the client's base currency.");
    }
    const rawTickers = Array.isArray(marketData.reviewed_tickers)
      ? marketData.reviewed_tickers
      : payload.market.reviewed_tickers;
    const tickers = Array.from(new Set(rawTickers));
    if (tickers.length === 0) {
      throw new Error('Apply at least one reviewed equity ticker.');
    }
    const assetClasses: Record<string, string> = marketData.asset_classes;
    const supportedClasses = new Set(['Equity', 'Bond', 'Commodity', 'Alternative']);
    const unsupported = tickers.filter((t) => !supportedClasses.has(assetClasses[t]));
    if (tickers.includes(CAPM_BENCHMARK) || unsupported.length > 0) {
      throw new Error(
        'Classify reviewed assets as Equity, Bond, Commodity, or Alternative; ^GSPC is benchmark data.'
      );
    }
    const equities = tickers.filter((t) => assetClasses[t] === 'Equity');
    const bonds = tickers.filter((t) => assetClasses[t] === 'Bond');
    const priceReturnAssets = tickers.filter((t) => assetClasses[t] !== 'Bond');
    const bondYtmMap: Record<string, number> = marketData.bond_ytm ?? {};
    for (const b of bonds) {
      finiteNumber(bondYtmMap[b], `${b} YTM`);
    }

    if (marketData.risk_free_currency !== currency) {
      throw new Error('Risk-free proxy and price reporting currencies must match.');
    }

    const priceRows: Array<Record<string, any>> = [...marketData.adjusted_close].sort((a, b) =>
      String(a.date).localeCompare(String(b.date))
    );
    const rfRows: Array<{ date: string; rate: number }> = [...marketData.risk_free_rates].sort((a, b) =>
      a.date.localeCompare(b.date)
    );
    const rfByDate = new Map(rfRows.map((r) => [r.date, Number(r.rate)]));

    const cols = Array.from(new Set([...tickers, PORTFOLIO_BENCHMARK, CAPM_BENCHMARK]));
    const aligned = priceRows.filter((row) =>
      cols.every((c) => typeof row[c] === 'number' && Number.isFinite(row[c]) && row[c] > 0)
    );
    if (aligned.length < 4) {
      throw new Error('Supply at least four common dates with finite positive adjusted prices.');
    }

    const returnDates = aligned.slice(1).map((r) => String(r.date));
    const asOfDate = returnDates[returnDates.length - 1];
    const retSeries: Record<string, number[]> = {};
    for (const c of cols) {
      retSeries[c] = dailySimpleReturns(aligned.map((r) => Number(r[c])));
    }

    // Build excess returns matched with daily rf
    const matchedIndices: number[] = [];
    for (let i = 0; i < returnDates.length; i++) {
      const rfVal = rfByDate.get(returnDates[i]);
      if (typeof rfVal === 'number' && Number.isFinite(rfVal) && rfVal > -1) {
        matchedIndices.push(i);
      }
    }
    if (matchedIndices.length < 3 || retSeries[PORTFOLIO_BENCHMARK].length < 3) {
      throw new Error('Need at least three matched daily CAPM observations and three SPY returns.');
    }

    const excessMarket = matchedIndices.map(
      (i) => retSeries[CAPM_BENCHMARK][i] - rfByDate.get(returnDates[i])! / TRADING_DAYS
    );
    const marketVariance = sampleCov(excessMarket, excessMarket);
    if (!Number.isFinite(marketVariance) || marketVariance <= 0) {
      throw new Error('Market excess returns must vary to estimate CAPM beta.');
    }

    const latestRfDate = rfRows.filter((r) => r.date <= asOfDate).pop();
    if (!latestRfDate) {
      throw new Error('Supply valid annual decimal risk-free rates through the sample.');
    }
    const annualRf = latestRfDate.rate;
    const annualMarket = TRADING_DAYS * sampleMean(retSeries[CAPM_BENCHMARK]);
    const spyExpected = annualAr1(retSeries[PORTFOLIO_BENCHMARK]);

    const assetBetas: Record<string, number> = {};
    for (const ticker of tickers) {
      const excessAsset = matchedIndices.map(
        (i) => retSeries[ticker][i] - rfByDate.get(returnDates[i])! / TRADING_DAYS
      );
      assetBetas[ticker] = sampleCov(excessAsset, excessMarket) / marketVariance;
    }

    const shortAlphaThreshold = getShortAlphaThreshold(payload);
    const estimates: Array<Record<string, any>> = [];
    for (const ticker of tickers) {
      const aClass = assetClasses[ticker];
      if (aClass === 'Equity') {
        const forecast = annualAr1(retSeries[ticker]);
        const beta = assetBetas[ticker];
        const capmReturn = annualRf + beta * (annualMarket - annualRf);
        const expectedAlpha = forecast - capmReturn;
        const signal = expectedAlpha < shortAlphaThreshold;
        estimates.push({
          ticker,
          asset_class: 'Equity',
          forecast_return: forecast,
          capm_return: capmReturn,
          beta,
          expected_alpha: expectedAlpha,
          short_signal: signal,
          decision_signal: signal ? 'SHORT_SIGNAL' : 'HOLD_OR_INCLUDE',
        });
      } else if (aClass === 'Commodity' || aClass === 'Alternative') {
        const forecast = annualAr1(retSeries[ticker]);
        estimates.push({
          ticker,
          asset_class: aClass,
          forecast_return: forecast,
          forecast_method: AR1_METHOD,
          capm_return: null,
          beta: assetBetas[ticker],
          expected_alpha: null,
          short_signal: false,
          decision_signal: 'LONG_ONLY',
        });
      } else {
        estimates.push({
          ticker,
          asset_class: 'Bond',
          forecast_return: finiteNumber(bondYtmMap[ticker], `${ticker} YTM`),
          forecast_method: 'Supplied YTM with unchanged yields and FX',
          capm_return: null,
          beta: null,
          expected_alpha: null,
          short_signal: false,
          decision_signal: 'LONG_ONLY',
        });
      }
    }

    const covValues = sampleCovMatrix(tickers.map((t) => retSeries[t]));
    const forecastMethod =
      priceReturnAssets.length > 0 && bonds.length > 0
        ? `Equities/commodities/alternatives: ${AR1_METHOD}; bond YTM with unchanged yields and FX`
        : priceReturnAssets.length > 0
        ? AR1_METHOD
        : 'Bond YTM with unchanged yields and FX';

    return {
      status: 'ok',
      return_basis: 'annual_nominal_base_currency',
      forecast_method: forecastMethod,
      as_of_date: asOfDate,
      ...(equities.length > 0
        ? {
            capm_benchmark_ticker: CAPM_BENCHMARK,
            capm_market_expected_return: annualMarket,
          }
        : {}),
      benchmark_ticker: PORTFOLIO_BENCHMARK,
      benchmark_expected_return: spyExpected,
      benchmark_forecast_method: AR1_METHOD,
      estimates,
      annual_covariance: {
        tickers,
        values: covValues,
      },
      asset_betas: assetBetas,
      short_alpha_threshold: shortAlphaThreshold,
      risk_free_rate: annualRf,
      risk_free_source: marketData.risk_free_source,
      risk_free_as_of_date: marketData.risk_free_as_of_date,
      risk_free_proxy_assumption: marketData.risk_free_proxy_assumption,
      currency,
    };
  } catch (err: any) {
    return {
      status: 'error',
      message: `Return forecasts unavailable: ${err?.message ?? String(err)}`,
    };
  }
}
