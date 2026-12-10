import { analyzeCurrencyRisk, analyzeParityAndCarry } from '../lib/intlMath';
import { ageFactor } from './client_profile';
import { TRADING_DAYS } from './risk_metrics';
import type { ModelResult, WorkspacePayload } from './types';

function dailyReturns(values: number[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < values.length; i++) {
    out.push(values[i] / values[i - 1] - 1);
  }
  return out;
}

function mean(arr: number[]): number {
  let s = 0;
  for (const v of arr) s += v;
  return s / arr.length;
}

function sampleCov(a: number[], b: number[]): number {
  const n = Math.min(a.length, b.length);
  if (n < 2) return 0;
  const ma = mean(a.slice(0, n));
  const mb = mean(b.slice(0, n));
  let s = 0;
  for (let i = 0; i < n; i++) s += (a[i] - ma) * (b[i] - mb);
  return s / (n - 1);
}

export function run(payload: WorkspacePayload): ModelResult {
  const marketData = payload.results?.market_data;
  if (!marketData || marketData.status !== 'ok') {
    return {
      status: 'not_connected',
      message: 'Download market data first to compute empirical FX and natural-hedge metrics.',
    };
  }

  try {
    const baseCurrency = payload.client.base_currency;
    const localRows: Array<Record<string, any>> = marketData.local_adjusted_close ?? [];
    const baseRows: Array<Record<string, any>> = marketData.adjusted_close ?? [];
    const fxRows: Array<{ date: string; usdcad: number }> = marketData.fx_series ?? [];

    if (localRows.length < 4 || fxRows.length < 4) {
      throw new Error('Market data is missing local-currency prices or USDCAD=X FX history.');
    }

    const fxByDate = new Map(fxRows.map((r) => [r.date, r.usdcad]));
    const alignedDates = localRows
      .map((r) => String(r.date))
      .filter((d) => fxByDate.has(d));
    if (alignedDates.length < 4) {
      throw new Error('Insufficient aligned dates between asset prices and FX series.');
    }

    const localByDate = new Map(localRows.map((r) => [String(r.date), r]));
    const baseByDate = new Map(baseRows.map((r) => [String(r.date), r]));

    // FX direction: CAD per USD if base=CAD (or analyzing CAD investor), or USD per CAD if analyzing foreign
    const usdcadPrices = alignedDates.map((d) => fxByDate.get(d)!);
    // For a CAD investor holding USD, S_t = CAD/USD; for a USD investor, show both USD portfolio and CAD-perspective SPY benchmark
    const fxPricesForPair =
      baseCurrency === 'CAD' ? usdcadPrices : usdcadPrices;
    const fxRets = dailyReturns(fxPricesForPair);
    const fxVarAnnual = sampleCov(fxRets, fxRets) * TRADING_DAYS;
    const sigmaFx = Math.sqrt(Math.max(0, fxVarAnnual));

    const mktBasePrices = alignedDates.map((d) => Number(baseByDate.get(d)!['^GSPC']));
    const mktBaseRets = dailyReturns(mktBasePrices);
    const mktVar = sampleCov(mktBaseRets, mktBaseRets);
    const betaFx = mktVar > 0 ? sampleCov(fxRets, mktBaseRets) / mktVar : 0;

    const aversion = Number(payload.client.risk_aversion) || 3.0;
    const factor = ageFactor(Number(payload.client.age) || 35);
    const effAversion = aversion / factor;

    const intl = payload.international ?? {
      hedge_ratio: 0,
      cad_rf: 0.03,
      usd_rf: Number(marketData.risk_free_rate ?? 0.05),
      uip_beta: -0.565,
    };
    const spot = Number(marketData.usdcad_spot ?? usdcadPrices[usdcadPrices.length - 1]);
    const parity = analyzeParityAndCarry(spot, intl.cad_rf, intl.usd_rf, intl.uip_beta);

    const tickers: string[] = Array.isArray(marketData.reviewed_tickers)
      ? marketData.reviewed_tickers
      : payload.market.reviewed_tickers ?? [];
    const assetCurrencies: Record<string, string> = marketData.asset_currencies ?? {};
    const optimization = payload.results?.optimization;
    const weightsMap: Record<string, number> = {};
    if (optimization?.status === 'ok' && Array.isArray(optimization.weights)) {
      for (const row of optimization.weights) {
        weightsMap[row.ticker] = Number(row.weight);
      }
    }

    const assetDiagnostics: Array<Record<string, any>> = [];
    const analyzedSymbols = Array.from(new Set([...tickers, 'SPY']));
    for (const ticker of analyzedSymbols) {
      const localPrices = alignedDates.map((d) => Number(localByDate.get(d)![ticker]));
      const basePrices = alignedDates.map((d) => Number(baseByDate.get(d)![ticker]));
      if (localPrices.some((p) => !Number.isFinite(p) || p <= 0)) continue;

      const rLocal = dailyReturns(localPrices);
      const rBase = dailyReturns(basePrices);
      const sigmaLocal = Math.sqrt(Math.max(0, sampleCov(rLocal, rLocal) * TRADING_DAYS));
      const sigmaBaseEmpirical = Math.sqrt(Math.max(0, sampleCov(rBase, rBase) * TRADING_DAYS));
      const covLocalFx = sampleCov(rLocal, fxRets) * TRADING_DAYS;
      const rho = sigmaLocal > 0 && sigmaFx > 0 ? covLocalFx / (sigmaLocal * sigmaFx) : 0;
      const muLocal = mean(rLocal) * TRADING_DAYS;

      const betaLocal = mktVar > 0 ? sampleCov(rLocal, mktBaseRets) / mktVar : 0;
      const betaBase = mktVar > 0 ? sampleCov(rBase, mktBaseRets) / mktVar : 0;

      const summary = analyzeCurrencyRisk({
        sigmaLocal,
        sigmaFx,
        rho,
        expectedLocal: muLocal,
        expectedFx: parity.empiricalExpectedFx,
        hedgeRatio: intl.hedge_ratio,
        forwardCarry: parity.forwardCarry,
        effectiveAversion: effAversion,
      });

      assetDiagnostics.push({
        ticker,
        asset_currency: assetCurrencies[ticker] ?? 'USD',
        portfolio_weight: weightsMap[ticker] ?? null,
        sigma_local: sigmaLocal,
        sigma_fx: sigmaFx,
        sigma_base_empirical: sigmaBaseEmpirical,
        correlation_local_fx: rho,
        covariance_local_fx: covLocalFx,
        rho_beat_full_threshold: summary.rhoBeatFull,
        rho_zero_hedge_threshold: summary.rhoZeroHedge,
        h_star_min_var: summary.hStarMv,
        h_star_mean_var: summary.hStarMeanVar,
        beta_local: betaLocal,
        beta_fx: betaFx,
        beta_base_total: betaBase,
        regime: summary.regime,
      });
    }

    // Build weighted foreign sleeve (or SPY fallback if no foreign holdings in optimization)
    let foreignWeightTotal = 0;
    const foreignTickers = tickers.filter(
      (t) => (assetCurrencies[t] ?? 'USD') === 'USD' && Math.abs(weightsMap[t] ?? 0) > 1e-8
    );
    for (const t of foreignTickers) foreignWeightTotal += weightsMap[t] ?? 0;

    let sleeveLabel = 'SPY (USD benchmark from CAD perspective)';
    let sleeveRets = dailyReturns(alignedDates.map((d) => Number(localByDate.get(d)!['SPY'])));
    if (foreignTickers.length > 0 && Math.abs(foreignWeightTotal) > 1e-6) {
      sleeveLabel = `Portfolio USD sleeve (${foreignTickers.join(', ')})`;
      const nDays = sleeveRets.length;
      const combined = new Array<number>(nDays).fill(0);
      for (const t of foreignTickers) {
        const w = (weightsMap[t] ?? 0) / foreignWeightTotal;
        const rT = dailyReturns(alignedDates.map((d) => Number(localByDate.get(d)![t])));
        for (let i = 0; i < nDays; i++) combined[i] += w * rT[i];
      }
      sleeveRets = combined;
    }

    const sigmaLocalSleeve = Math.sqrt(
      Math.max(0, sampleCov(sleeveRets, sleeveRets) * TRADING_DAYS)
    );
    const covSleeveFx = sampleCov(sleeveRets, fxRets) * TRADING_DAYS;
    const rhoSleeve =
      sigmaLocalSleeve > 0 && sigmaFx > 0 ? covSleeveFx / (sigmaLocalSleeve * sigmaFx) : 0;
    const muLocalSleeve = mean(sleeveRets) * TRADING_DAYS;

    const portfolioAnalysis = analyzeCurrencyRisk({
      sigmaLocal: sigmaLocalSleeve,
      sigmaFx,
      rho: rhoSleeve,
      expectedLocal: muLocalSleeve,
      expectedFx: parity.empiricalExpectedFx,
      hedgeRatio: intl.hedge_ratio,
      forwardCarry: parity.forwardCarry,
      effectiveAversion: effAversion,
    });

    return {
      status: 'ok',
      base_currency: baseCurrency,
      sleeve_label: sleeveLabel,
      observations: alignedDates.length,
      as_of_date: alignedDates[alignedDates.length - 1],
      usdcad_spot: spot,
      effective_risk_aversion: effAversion,
      age_factor: factor,
      beta_fx: betaFx,
      portfolio_analysis: portfolioAnalysis,
      parity_and_carry: parity,
      asset_diagnostics: assetDiagnostics,
      message:
        'International finance currency risk, natural-hedge thresholds, CAPM beta decomposition, and optimal hedge ratios computed.',
    };
  } catch (err: any) {
    return {
      status: 'error',
      message: `International finance analysis unavailable: ${err?.message ?? String(err)}`,
    };
  }
}
