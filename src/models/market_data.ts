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
  const rawText = await resp.text();
  if (!resp.ok) {
    throw new Error(`Yahoo returned HTTP ${resp.status} for ${symbol}.`);
  }
  let json: any;
  try {
    json = JSON.parse(rawText);
  } catch {
    throw new Error(`Yahoo returned an unexpected non-JSON response for ${symbol}.`);
  }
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

export type AssetClassName = 'Equity' | 'Bond' | 'Commodity' | 'Alternative';

const COMMODITY_TICKERS = new Set([
  'GLD',
  'IAU',
  'IAUM',
  'SGOL',
  'BAR',
  'PHYS',
  'GLDM',
  'AAAU',
  'SLV',
  'PSLV',
  'SIVR',
  'PPLT',
  'PALL',
  'DBC',
  'PDBC',
  'GSG',
  'USO',
  'UNG',
  'COMT',
  'GC=F',
  'SI=F',
  'CL=F',
  'HG=F',
  'NG=F',
  'PL=F',
  'PA=F',
]);

function classifyYahooAsset(
  ticker: string,
  meta: YahooChartMeta,
  suppliedClass?: string,
  hasAiYield?: boolean
): AssetClassName {
  if (
    suppliedClass === 'Equity' ||
    suppliedClass === 'Bond' ||
    suppliedClass === 'Commodity' ||
    suppliedClass === 'Alternative'
  ) {
    return suppliedClass;
  }
  if (ticker in BOND_SOURCES || hasAiYield) return 'Bond';

  const qType = (meta.instrumentType ?? '').toUpperCase();
  const desc = `${meta.longName ?? ''} ${meta.shortName ?? ''}`.toLowerCase();

  if (qType === 'FUTURE' || COMMODITY_TICKERS.has(ticker)) {
    return 'Commodity';
  }
  if (qType === 'CRYPTOCURRENCY') {
    return 'Alternative';
  }
  if (qType === 'EQUITY') return 'Equity';
  if (qType === 'ETF' || qType === 'MUTUALFUND') {
    if (
      desc.includes('gold') ||
      desc.includes('silver') ||
      desc.includes('bullion') ||
      desc.includes('precious metal') ||
      desc.includes('platinum') ||
      desc.includes('palladium') ||
      desc.includes('commodity') ||
      desc.includes('commodities') ||
      desc.includes('crude oil') ||
      desc.includes('natural gas') ||
      desc.includes('copper')
    ) {
      return 'Commodity';
    }
    if (
      desc.includes('bond') ||
      desc.includes('fixed income') ||
      desc.includes('treasury') ||
      desc.includes('aggregate') ||
      desc.includes('corporate') ||
      desc.includes('credit') ||
      desc.includes('municipal') ||
      desc.includes('govt') ||
      desc.includes('tips') ||
      desc.includes('muni') ||
      desc.includes('high yield') ||
      desc.includes('t-bill') ||
      desc.includes('floating rate')
    ) {
      return 'Bond';
    }
    if (
      desc.includes('real estate') ||
      desc.includes('reit') ||
      desc.includes('bitcoin') ||
      desc.includes('ethereum') ||
      desc.includes('crypto')
    ) {
      return 'Alternative';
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

    const benchmarkSymbols = ['SPY', '^GSPC'];
    const allSymbolsToFetch = Array.from(new Set([...tickers, ...benchmarkSymbols]));
    const seriesMap = new Map<string, YahooSeries>();
    const droppedReasons = new Map<string, string>();
    const dropTicker = (ticker: string, reason: string) => {
      if (!droppedReasons.has(ticker)) {
        droppedReasons.set(ticker, reason);
      }
    };

    await Promise.all(
      allSymbolsToFetch.map(async (sym) => {
        try {
          const s = await fetchYahooChart(sym, start, end);
          seriesMap.set(sym, s);
        } catch (err: any) {
          if (benchmarkSymbols.includes(sym)) {
            throw err;
          }
          dropTicker(sym, err?.message ?? 'Missing Yahoo price history.');
        }
      })
    );

    const currencies: Record<string, string> = { SPY: 'USD', '^GSPC': 'USD' };
    const classes: Record<string, string> = {};
    const suppliedClasses = market.asset_classes ?? {};
    const aiYields = payload.results?.bond_yields?.observations ?? {};
    const bondObservations: Record<string, any> = {};
    let keptTickers: string[] = [];

    for (const ticker of tickers) {
      if (droppedReasons.has(ticker)) continue;
      const s = seriesMap.get(ticker);
      if (!s) {
        dropTicker(ticker, 'Missing Yahoo price history.');
        continue;
      }
      const currency = s.meta.currency;
      if (!currency) {
        dropTicker(ticker, `Yahoo did not identify ${ticker}'s price currency.`);
        continue;
      }

      let assetClass: AssetClassName;
      try {
        assetClass = classifyYahooAsset(
          ticker,
          s.meta,
          suppliedClasses[ticker],
          Boolean(aiYields[ticker])
        );
      } catch (err: any) {
        dropTicker(ticker, err?.message ?? `Ambiguous Yahoo classification for ${ticker}.`);
        continue;
      }

      const qType = (s.meta.instrumentType ?? '').toUpperCase();
      if (assetClass === 'Bond' && qType !== 'ETF' && qType !== 'MUTUALFUND') {
        dropTicker(ticker, `${ticker}: the Bond sleeve accepts bond funds/ETFs only.`);
        continue;
      }

      if (assetClass === 'Bond') {
        try {
          if (aiYields[ticker]) {
            const item = aiYields[ticker];
            bondObservations[ticker] = validateObservation(item, tickers, new Set([item.source_url]));
          } else {
            bondObservations[ticker] = await fetchBondYtm(ticker);
          }
        } catch (err: any) {
          dropTicker(ticker, err?.message ?? `Missing YTM for ${ticker}.`);
          continue;
        }
      }

      currencies[ticker] = currency;
      classes[ticker] = assetClass;
      keptTickers.push(ticker);
    }

    // FX conversion if currency !== baseCurrency, plus always track USDCAD=X for international finance analytics
    const distinctCurrencies = Array.from(
      new Set([
        'USD',
        ...keptTickers.map((t) => currencies[t]).filter(Boolean),
      ])
    );
    const fxMaps = new Map<string, Map<string, number>>();
    let usdcadSeries: Map<string, number> | null = null;

    await Promise.all(
      distinctCurrencies
        .filter((c) => c !== baseCurrency)
        .map(async (c) => {
          const fxSym = `${c}${baseCurrency}=X`;
          try {
            const fxSeries = await fetchYahooChart(fxSym, start, end);
            fxMaps.set(c, fxSeries.dates);
            if (fxSym === 'USDCAD=X') usdcadSeries = fxSeries.dates;
          } catch (err: any) {
            if (c === 'USD') {
              throw new Error(`Missing FX rate ${fxSym} required for benchmark conversion.`);
            }
            for (const t of keptTickers) {
              if (currencies[t] === c) {
                dropTicker(t, err?.message ?? `Missing FX conversion history (${fxSym}).`);
              }
            }
          }
        })
    );

    keptTickers = keptTickers.filter((t) => !droppedReasons.has(t));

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

    const spyDates = seriesMap.get('SPY')!.dates;
    const gspcDates = seriesMap.get('^GSPC')!.dates;
    const benchmarkDates = Array.from(spyDates.keys())
      .filter((d) => {
        if (!gspcDates.has(d)) return false;
        if (baseCurrency !== 'USD') {
          const usdFx = fxMaps.get('USD');
          if (!usdFx || forwardFillLookup(usdFx, d) === undefined) return false;
        }
        return true;
      })
      .sort();

    // Drop individual tickers with insufficient overlapping price or FX dates
    const validDatesForTicker = new Map<string, Set<string>>();
    for (const ticker of keptTickers) {
      const tDates = seriesMap.get(ticker)!.dates;
      const c = currencies[ticker];
      const fxDates = c !== baseCurrency ? fxMaps.get(c) : undefined;
      const matched = new Set<string>();
      for (const d of benchmarkDates) {
        const p = tDates.get(d);
        if (typeof p !== 'number' || !Number.isFinite(p) || p <= 0) continue;
        if (c !== baseCurrency) {
          if (!fxDates) continue;
          const fxRate = forwardFillLookup(fxDates, d);
          if (typeof fxRate !== 'number' || !Number.isFinite(fxRate) || fxRate <= 0) continue;
        }
        matched.add(d);
      }
      if (matched.size < 4) {
        dropTicker(ticker, `Insufficient aligned price/FX history (${matched.size} overlapping dates).`);
      } else {
        validDatesForTicker.set(ticker, matched);
      }
    }
    keptTickers = keptTickers.filter((t) => !droppedReasons.has(t));

    // If combining tickers reduces joint commonDates below 4 (e.g., mismatched lifespans), drop shortest-overlap ticker iteratively
    let commonDates = benchmarkDates.filter((d) =>
      keptTickers.every((t) => validDatesForTicker.get(t)!.has(d))
    );
    while (commonDates.length < 4 && keptTickers.length > 0) {
      let worstIdx = 0;
      let worstOverlap = Infinity;
      for (let i = 0; i < keptTickers.length; i++) {
        const overlap = validDatesForTicker.get(keptTickers[i])!.size;
        if (overlap < worstOverlap) {
          worstOverlap = overlap;
          worstIdx = i;
        }
      }
      const [removed] = keptTickers.splice(worstIdx, 1);
      dropTicker(removed, 'Insufficient overlapping trading dates with the remaining portfolio tickers.');
      commonDates = benchmarkDates.filter((d) =>
        keptTickers.every((t) => validDatesForTicker.get(t)!.has(d))
      );
    }

    const droppedList = tickers
      .filter((t) => droppedReasons.has(t))
      .map((t) => ({ ticker: t, reason: droppedReasons.get(t)! }));

    if (keptTickers.length === 0) {
      const detail = droppedList.map((d) => `${d.ticker} (${d.reason})`).join('; ');
      return {
        status: 'error',
        reviewed_tickers: [],
        dropped_tickers: droppedList,
        message: `Market data unavailable for ${detail}. Fix or remove the ticker(s) to continue.`,
      };
    }

    const finalSymbols = Array.from(new Set([...keptTickers, ...benchmarkSymbols]));
    const filteredClasses: Record<string, string> = {};
    const filteredCurrencies: Record<string, string> = { SPY: 'USD', '^GSPC': 'USD' };
    for (const t of keptTickers) {
      filteredClasses[t] = classes[t];
      filteredCurrencies[t] = currencies[t];
    }

    const adjustedClose: Array<Record<string, any>> = [];
    const localAdjustedClose: Array<Record<string, any>> = [];
    const fxSeriesRows: Array<{ date: string; usdcad: number }> = [];

    for (const date of commonDates) {
      const row: Record<string, any> = { date };
      const localRow: Record<string, any> = { date };
      let valid = true;
      for (const sym of finalSymbols) {
        const localPrice = seriesMap.get(sym)!.dates.get(date)!;
        localRow[sym] = localPrice;
        let price = localPrice;
        const c = filteredCurrencies[sym];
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

    const message =
      droppedList.length > 0
        ? `Dropped ${droppedList.map((d) => `${d.ticker} (${d.reason})`).join('; ')}. Kept ${keptTickers.length} ticker(s): ${keptTickers.join(', ')}.`
        : 'Yahoo prices, FRED DGS30 rates and any selected bond YTMs are ready for return estimation.';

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
      reviewed_tickers: keptTickers,
      dropped_tickers: droppedList,
      asset_classes: filteredClasses,
      asset_currencies: filteredCurrencies,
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
      message,
    };
  } catch (err: any) {
    return {
      status: 'error',
      message: `Market data unavailable: ${err?.name ?? 'Error'}: ${err?.message ?? String(err)}`,
    };
  }
}
