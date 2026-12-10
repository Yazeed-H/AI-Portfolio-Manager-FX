import { BOND_SOURCES, fetchBondYtm, validateObservation } from './bond_yields';
import type { ModelResult, WorkspacePayload } from './types';

function toUtcDateStr(epochSec: number): string {
  return new Date(epochSec * 1000).toISOString().slice(0, 10);
}

export async function downloadRf(
  startDate: string,
  endDate: string
): Promise<Array<{ date: string; rate: number }>> {
  const url = 'https://fred.stlouisfed.org/graph/fredgraph.csv?id=DGS30';
  const resp = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0' },
    signal: AbortSignal.timeout(30000),
  });
  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status} downloading FRED DGS30.`);
  }
  const csv = await resp.text();
  const lines = csv.trim().split(/\r?\n/);
  if (lines.length < 2) {
    throw new Error('FRED returned an empty DGS30 CSV.');
  }
  const headers = lines[0].split(',').map((h) => h.trim());
  const dateIdx = headers.findIndex((h) => h === 'observation_date' || h === 'DATE' || h === 'date');
  const valIdx = headers.indexOf('DGS30');
  if (dateIdx === -1 || valIdx === -1) {
    throw new Error('FRED CSV missing observation_date or DGS30 column.');
  }
  const seen = new Set<string>();
  const rows: Array<{ date: string; rate: number }> = [];
  for (let i = 1; i < lines.length; i++) {
    const parts = lines[i].split(',');
    if (parts.length <= Math.max(dateIdx, valIdx)) continue;
    const date = parts[dateIdx].trim();
    const raw = parts[valIdx].trim();
    if (!date || raw === '' || raw === '.') continue;
    const val = Number(raw);
    if (!Number.isFinite(val)) {
      throw new Error(`Invalid DGS30 value at ${date}: ${raw}`);
    }
    const rate = val / 100;
    if (rate <= -1) {
      throw new Error(`Invalid DGS30 rate <= -1 at ${date}`);
    }
    if (seen.has(date)) {
      throw new Error(`Duplicate FRED observation_date: ${date}`);
    }
    seen.add(date);
    if (date >= startDate && date <= endDate) {
      rows.push({ date, rate });
    }
  }
  rows.sort((a, b) => a.date.localeCompare(b.date));
  if (rows.length === 0) {
    throw new Error('FRED returned no valid unique DGS30 observations for this sample.');
  }
  return rows;
}

interface YahooChartMeta {
  currency?: string;
  instrumentType?: string;
  longName?: string;
  shortName?: string;
  symbol?: string;
}

interface YahooSeries {
  meta: YahooChartMeta;
  dates: Map<string, number>;
}

async function fetchYahooChart(
  symbol: string,
  startDate: string,
  endDate: string
): Promise<YahooSeries> {
  const period1 = Math.floor(new Date(startDate + 'T00:00:00Z').getTime() / 1000);
  const period2 = Math.floor(new Date(endDate + 'T23:59:59Z').getTime() / 1000) + 86400;
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
    symbol
  )}?period1=${period1}&period2=${period2}&interval=1d&events=div%2Csplits`;
  const resp = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0' },
    signal: AbortSignal.timeout(30000),
  });
  if (!resp.ok) {
    throw new Error(`Yahoo returned HTTP ${resp.status} for ${symbol}.`);
  }
  const json: any = await resp.json();
  const result = json?.chart?.result?.[0];
  if (!result) {
    const errDesc = json?.chart?.error?.description ?? 'No chart data returned';
    throw new Error(`Yahoo has no adjusted prices for ${symbol}: ${errDesc}`);
  }
  const meta: YahooChartMeta = result.meta ?? {};
  const timestamps: number[] = result.timestamp ?? [];
  const adjClose: Array<number | null> =
    result.indicators?.adjclose?.[0]?.adjclose ?? result.indicators?.quote?.[0]?.close ?? [];
  const dates = new Map<string, number>();
  for (let i = 0; i < timestamps.length; i++) {
    const val = adjClose[i];
    if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
      dates.set(toUtcDateStr(timestamps[i]), val);
    }
  }
  if (dates.size === 0) {
    throw new Error(`Yahoo has no adjusted prices for: ${symbol}.`);
  }
  return { meta, dates };
}

function classifyYahooAsset(
  ticker: string,
  meta: YahooChartMeta,
  suppliedClass?: string,
  hasAiYield?: boolean
): 'Equity' | 'Bond' {
  if (ticker in BOND_SOURCES || hasAiYield) return 'Bond';
  if (suppliedClass === 'Equity' || suppliedClass === 'Bond') return suppliedClass;
  const qType = (meta.instrumentType ?? '').toUpperCase();
  if (qType === 'EQUITY') return 'Equity';
  if (qType === 'ETF') {
    const desc = `${meta.longName ?? ''} ${meta.shortName ?? ''}`.toLowerCase();
    if (
      desc.includes('bond') ||
      desc.includes('fixed income') ||
      desc.includes('treasury') ||
      desc.includes('aggregate') ||
      desc.includes('corporate') ||
      desc.includes('credit') ||
      desc.includes('municipal') ||
      desc.includes('govt') ||
      desc.includes('tips')
    ) {
      return 'Bond';
    }
    return 'Equity';
  }
  throw new Error(
    `Provide market.asset_classes for ${ticker}; Yahoo classification is ambiguous.`
  );
}

export async function run(payload: WorkspacePayload): Promise<ModelResult> {
  try {
    const market = payload.market;
    const baseCurrency = payload.client.base_currency;
    const tickers = Array.from(new Set(market.reviewed_tickers.map((t) => t.trim().toUpperCase()).filter(Boolean)));
    if (tickers.length === 0) {
      throw new Error('Apply a reviewed ticker shortlist first.');
    }

    const now = new Date();
    const end = now.toISOString().slice(0, 10);
    const startObj = new Date(Date.UTC(now.getUTCFullYear() - 5, now.getUTCMonth(), now.getUTCDate()));
    const start = startObj.toISOString().slice(0, 10);

    const symbols = Array.from(new Set([...tickers, 'SPY', '^GSPC']));
    const seriesMap = new Map<string, YahooSeries>();
    await Promise.all(
      symbols.map(async (sym) => {
        const s = await fetchYahooChart(sym, start, end);
        seriesMap.set(sym, s);
      })
    );

    const currencies: Record<string, string> = { SPY: 'USD', '^GSPC': 'USD' };
    const classes: Record<string, string> = {};
    const suppliedClasses = market.asset_classes ?? {};
    const aiYields = payload.results?.bond_yields?.observations ?? {};
    const bondObservations: Record<string, any> = {};

    for (const ticker of tickers) {
      const s = seriesMap.get(ticker)!;
      const currency = s.meta.currency;
      if (!currency) {
        throw new Error(`Yahoo did not identify ${ticker}'s price currency.`);
      }
      currencies[ticker] = currency;
      const assetClass = classifyYahooAsset(
        ticker,
        s.meta,
        suppliedClasses[ticker],
        Boolean(aiYields[ticker])
      );
      classes[ticker] = assetClass;
      const qType = (s.meta.instrumentType ?? '').toUpperCase();
      if (assetClass === 'Bond' && qType !== 'ETF') {
        throw new Error(`${ticker}: the Bond sleeve accepts bond ETFs only.`);
      }
      if (assetClass === 'Bond') {
        if (aiYields[ticker]) {
          const item = aiYields[ticker];
          bondObservations[ticker] = validateObservation(item, tickers, new Set([item.source_url]));
        } else {
          bondObservations[ticker] = await fetchBondYtm(ticker);
        }
      }
    }

    // Collect common dates across all symbols
    const allDateSets = symbols.map((sym) => seriesMap.get(sym)!.dates);
    const commonDates = Array.from(allDateSets[0].keys())
      .filter((d) => allDateSets.every((m) => m.has(d)))
      .sort();

    // FX conversion if currency !== baseCurrency, plus always track USDCAD=X for international finance analytics
    const distinctCurrencies = Array.from(new Set(Object.values(currencies)));
    const fxMaps = new Map<string, Map<string, number>>();
    let usdcadSeries: Map<string, number> | null = null;

    await Promise.all([
      ...distinctCurrencies
        .filter((c) => c !== baseCurrency)
        .map(async (c) => {
          const fxSym = `${c}${baseCurrency}=X`;
          const fxSeries = await fetchYahooChart(fxSym, start, end);
          fxMaps.set(c, fxSeries.dates);
          if (fxSym === 'USDCAD=X') usdcadSeries = fxSeries.dates;
        }),
      ...(distinctCurrencies.some((c) => c === 'USD') && baseCurrency !== 'CAD'
        ? []
        : []),
    ]);

    if (!usdcadSeries) {
      try {
        const fxSeries = await fetchYahooChart('USDCAD=X', start, end);
        usdcadSeries = fxSeries.dates;
      } catch {
        usdcadSeries = null;
      }
    }

    const forwardFillLookup = (map: Map<string, number>, date: string): number | undefined => {
      const direct = map.get(date);
      if (direct !== undefined) return direct;
      let latest = '';
      for (const d of map.keys()) {
        if (d <= date && d > latest) latest = d;
      }
      return latest ? map.get(latest) : undefined;
    };

    const adjustedClose: Array<Record<string, any>> = [];
    const localAdjustedClose: Array<Record<string, any>> = [];
    const fxSeriesRows: Array<{ date: string; usdcad: number }> = [];

    for (const date of commonDates) {
      const row: Record<string, any> = { date };
      const localRow: Record<string, any> = { date };
      let valid = true;
      for (const sym of symbols) {
        const localPrice = seriesMap.get(sym)!.dates.get(date)!;
        localRow[sym] = localPrice;
        let price = localPrice;
        const c = currencies[sym];
        if (c !== baseCurrency) {
          const fxDates = fxMaps.get(c)!;
          const fxRate = forwardFillLookup(fxDates, date);
          if (fxRate === undefined) {
            valid = false;
            break;
          }
          price = price * fxRate;
        }
        if (!Number.isFinite(price) || price <= 0) {
          valid = false;
          break;
        }
        row[sym] = price;
      }
      if (valid) {
        adjustedClose.push(row);
        localAdjustedClose.push(localRow);
        if (usdcadSeries) {
          const fx = forwardFillLookup(usdcadSeries, date);
          if (typeof fx === 'number' && Number.isFinite(fx) && fx > 0) {
            fxSeriesRows.push({ date, usdcad: fx });
          }
        }
      }
    }

    if (adjustedClose.length < 4) {
      throw new Error('Insufficient common, positive adjusted prices after currency conversion.');
    }

    const lastPriceDate = adjustedClose[adjustedClose.length - 1].date as string;
    const rateStartObj = new Date(startObj.getTime() - 14 * 86400 * 1000);
    const rateStart = rateStartObj.toISOString().slice(0, 10);
    const fredAll = await downloadRf(rateStart, end);
    const fred = fredAll.filter((r) => r.date <= lastPriceDate);
    if (fred.length === 0) {
      throw new Error('DGS30 observations are missing or stale at the market-data cutoff.');
    }
    const lastFredDate = fred[fred.length - 1].date;
    const gapDays =
      (new Date(lastPriceDate + 'T00:00:00Z').getTime() -
        new Date(lastFredDate + 'T00:00:00Z').getTime()) /
      86400000;
    if (gapDays > 10) {
      throw new Error('DGS30 observations are missing or stale at the market-data cutoff.');
    }

    // Forward fill across holidays; never backfill from a future observation
    const riskFreeRates: Array<{ date: string; rate: number }> = [];
    let fIdx = 0;
    for (const row of adjustedClose) {
      const d = row.date as string;
      while (fIdx + 1 < fred.length && fred[fIdx + 1].date <= d) {
        fIdx++;
      }
      if (fred[fIdx].date > d) {
        throw new Error('FRED history does not cover the price sample.');
      }
      riskFreeRates.push({ date: d, rate: fred[fIdx].rate });
    }

    const rate = riskFreeRates[riskFreeRates.length - 1].rate;
    const proxyNote =
      baseCurrency !== 'USD'
        ? `DGS30 is used as the project cash-rate proxy in ${baseCurrency}; it is a US Treasury yield, not a downloaded local-currency risk-free yield.`
        : 'DGS30 is the project risk-free rate proxy; a traded 30-year bond is not modeled as zero-volatility cash.';

    return {
      status: 'ok',
      source: 'Yahoo Finance via HTTP chart API',
      currency: baseCurrency,
      risk_free_currency: baseCurrency,
      risk_free_source: 'FRED DGS30 (US 30-year Treasury yield)',
      risk_free_rate: rate,
      risk_free_as_of_date: lastFredDate,
      risk_free_observation_currency: 'USD',
      risk_free_proxy_assumption: proxyNote,
      asset_classes: classes,
      asset_currencies: currencies,
      usdcad_spot: fxSeriesRows.length > 0 ? fxSeriesRows[fxSeriesRows.length - 1].usdcad : null,
      bond_assumed_maturities: market.bond_assumed_maturities ?? {},
      bond_ytm: Object.fromEntries(Object.entries(bondObservations).map(([t, v]) => [t, v.ytm])),
      bond_ytm_sources: bondObservations,
      adjusted_close: adjustedClose,
      local_adjusted_close: localAdjustedClose,
      fx_series: fxSeriesRows,
      risk_free_rates: riskFreeRates,
      as_of_date: lastPriceDate,
      observations: adjustedClose.length,
      message: 'Yahoo prices, FRED DGS30 rates and any selected bond YTMs are ready for return estimation.',
    };
  } catch (err: any) {
    return {
      status: 'error',
      message: `Market data unavailable: ${err?.name ?? 'Error'}: ${err?.message ?? String(err)}`,
    };
  }
}
