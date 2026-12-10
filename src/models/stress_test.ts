import { stripHtmlToVisibleText } from './bond_yields';
import { contextSignature } from './risk_metrics';
import type { ModelResult, WorkspacePayload } from './types';

export const ASSUMED_MATURITIES: Record<string, number> = {};
export const DEFAULT_MATURITY = 10.0;

export function durationFromMaturity(years: number): number {
  if (years <= 5) return 3.0;
  if (years <= 10) return 7.0;
  if (years <= 15) return 10.0;
  return 15.0;
}

async function publishedBondStats(url: string): Promise<{ duration?: number; maturity?: number }> {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    const supported = ['blackrock.com', 'ishares.com'].some(
      (d) => host === d || host.endsWith('.' + d)
    );
    if (parsed.protocol !== 'https:' || !supported) return {};
    const resp = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(8000),
    });
    if (!resp.ok || resp.url !== url) return {};
    const html = (await resp.text()).slice(0, 5_000_000);
    const text = stripHtmlToVisibleText(html);
    const optionalDate = '(?:as of\\s+\\d{1,2}/[A-Za-z]+/\\d{4}\\s+)?';
    const stats: { duration?: number; maturity?: number } = {};
    for (const [key, label] of [
      ['duration', '(?:Effective|Modified) Duration'],
      ['maturity', 'Weighted Av(?:erage|g\\.?) Maturity'],
    ] as const) {
      const re = new RegExp(
        `${label}\\s+${optionalDate}(\\d+(?:\\.\\d+)?)\\s*(?:yrs?|years?)\\b`,
        'i'
      );
      const match = text.match(re);
      if (match) {
        const value = Number(match[1]);
        if (value > 0 && value <= 100) {
          stats[key] = value;
        }
      }
    }
    return stats;
  } catch {
    return {};
  }
}

async function getBondDuration(
  ticker: string,
  marketData: Record<string, any>,
  cache: Map<string, { duration?: number; maturity?: number }>
): Promise<{ duration: number; source: string; url: string }> {
  const observation = marketData?.bond_ytm_sources?.[ticker] ?? {};
  const url: string = observation.source_url ?? '';
  if (!cache.has(url)) {
    cache.set(url, url ? await publishedBondStats(url) : {});
  }
  const published = cache.get(url)!;
  if (published.duration !== undefined) {
    return { duration: published.duration, source: 'Published duration', url };
  }
  let maturity: number;
  let source: string;
  if (published.maturity !== undefined) {
    maturity = published.maturity;
    source = `Assumed duration from published average maturity (${maturity} years)`;
  } else {
    maturity = Number(
      marketData?.bond_assumed_maturities?.[ticker] ??
        ASSUMED_MATURITIES[ticker] ??
        DEFAULT_MATURITY
    );
    if (!Number.isFinite(maturity) || maturity <= 0) {
      throw new Error('Assumed maturity must be finite and positive.');
    }
    source = `Assumed duration from assumed maturity (${maturity} years)`;
  }
  return { duration: durationFromMaturity(maturity), source, url };
}

export async function run(payload: WorkspacePayload): Promise<ModelResult> {
  const optimization = payload.results?.optimization;
  if (!optimization || optimization.status !== 'ok') {
    return { status: 'not_connected', message: 'Optimize the portfolio first.' };
  }
  try {
    if (optimization.context_signature !== contextSignature(payload)) {
      throw new Error('Portfolio inputs changed. Recalculate optimization first.');
    }
    const scenario = payload.stress;
    const equityShock = Number(scenario.equity_return);
    const yieldBps = Number(scenario.yield_delta_bps);
    const fxShock = Number(scenario.fx_return);
    const commodityShock = Number(scenario.commodity_return ?? 0);
    const wealth = Number(payload.client.deployable_wealth);
    const currency = payload.client.base_currency;

    if (![equityShock, yieldBps, fxShock, commodityShock, wealth].every(Number.isFinite)) {
      throw new Error('Inputs must be finite.');
    }
    if (equityShock < -1 || commodityShock < -1 || wealth <= 0) {
      throw new Error('Equity and commodity shocks must be at least -100%; wealth must be positive.');
    }
    if (fxShock < -0.99) {
      throw new Error('FX shock must be above -99%.');
    }
    if (optimization.currency !== currency) {
      throw new Error('Recalculate the portfolio in the current currency.');
    }

    const marketData = payload.results?.market_data ?? {};
    const assetCurrencies: Record<string, string> = marketData.asset_currencies ?? {};
    const hedgeRatio = Math.min(1, Math.max(0, Number(payload.international?.hedge_ratio ?? 0)));
    const effectiveFxShock = (1 - hedgeRatio) * fxShock;

    const holdings: Array<Record<string, any>> = [];
    const cache = new Map<string, { duration?: number; maturity?: number }>();
    const seen = new Set<string>();

    for (const position of optimization.weights) {
      const ticker: string = position.ticker;
      const assetClass: string = position.asset_class;
      const weight = Number(position.weight);
      if (seen.has(ticker) || !Number.isFinite(weight)) {
        throw new Error('Use unique tickers and finite weights.');
      }
      seen.add(ticker);
      let duration: number | null = null;
      let source: string | null = null;
      let url: string | null = null;
      let localShock = 0;

      if (assetClass === 'Equity') {
        localShock = equityShock;
      } else if (assetClass === 'Commodity') {
        if (weight < 0) {
          throw new Error('Commodity positions must be long-only.');
        }
        localShock = commodityShock;
      } else if (assetClass === 'Alternative') {
        if (weight < 0) {
          throw new Error('Alternative positions must be long-only.');
        }
        localShock = 0.5 * equityShock + 0.5 * commodityShock;
      } else if (assetClass === 'Bond') {
        if (weight < 0) {
          throw new Error('Bond ETFs must be long-only.');
        }
        if (weight !== 0 && yieldBps !== 0) {
          const dInfo = await getBondDuration(ticker, marketData, cache);
          duration = dInfo.duration;
          source = dInfo.source;
          url = dInfo.url;
          localShock = (-duration * yieldBps) / 10_000;
          if (localShock < -1) {
            throw new Error(
              'Duration approximation gives a negative bond price; use a smaller shock.'
            );
          }
        }
      } else if (assetClass === 'Cash') {
        if (weight < 0) {
          throw new Error('Negative cash is not allowed.');
        }
        localShock = 0;
      } else {
        throw new Error(`Unsupported asset class: ${assetClass}`);
      }

      const assetCurrency = assetClass === 'Cash' ? currency : assetCurrencies[ticker] ?? 'USD';
      const isForeign = assetCurrency !== currency && assetClass !== 'Cash';
      const appliedFx = isForeign ? effectiveFxShock : 0;
      // Exact multiplicative decomposition: (1 + R_Base) = (1 + R_Local)(1 + (1-h)*R_FX)
      const shock = isForeign ? (1 + localShock) * (1 + appliedFx) - 1 : localShock;

      const before = weight * wealth;
      holdings.push({
        ticker,
        asset_class: assetClass,
        asset_currency: assetCurrency,
        weight_before: weight,
        local_shock_return: localShock,
        fx_shock_return: appliedFx,
        shock_return: shock,
        duration,
        duration_source: source,
        source_url: url,
        value_before: before,
        profit_loss: before * shock,
        value_after: before * (1 + shock),
      });
    }

    const totalWeight = holdings.reduce((acc, p) => acc + p.weight_before, 0);
    if (!holdings.length || Math.abs(totalWeight - 1.0) > 1e-7) {
      throw new Error('Weights must sum to one, including cash.');
    }
    const after = holdings.reduce((acc, p) => acc + p.value_after, 0);
    for (const pos of holdings) {
      pos.weight_after = after > 0 ? pos.value_after / after : null;
    }

    const comparison = [
      {
        scenario: 'Before shock',
        portfolio_value: wealth,
        profit_loss: 0,
        portfolio_return: 0,
      },
      {
        scenario: 'After shock',
        portfolio_value: after,
        profit_loss: after - wealth,
        portfolio_return: after / wealth - 1,
      },
    ];

    return {
      status: 'ok',
      currency,
      context_signature: contextSignature(payload),
      scenario: { ...scenario },
      equity_shock: equityShock,
      yield_shock_bps: yieldBps,
      value_before: wealth,
      value_after: after,
      profit_loss: after - wealth,
      portfolio_return: after / wealth - 1,
      positive_equity: after > 0,
      holdings,
      comparison,
    };
  } catch (err: any) {
    return {
      status: 'error',
      message: `Stress test unavailable: ${err?.message ?? String(err)}`,
    };
  }
}
