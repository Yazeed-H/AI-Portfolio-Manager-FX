import React, { useState } from 'react';
import { validatePortfolioTable } from '../lib/state';
import type { ClientState, ModelName, ModelResult } from '../models/types';
import { Charts } from './Charts';
import { M, Var } from './MathText';
import { DataTable, MetricCard, PlainEnglishNote, ResultExpander } from './ResultExpander';

interface PortfolioPageProps {
  state: ClientState;
  updateState: (patch: Partial<ClientState>) => void;
  results: Record<string, ModelResult>;
  runModelAction: (moduleName: ModelName) => Promise<void>;
  runningModule: string | null;
}

const DEMO_RESULT: ModelResult = {
  status: 'ok',
  expected_return_display: '7.2%',
  beta_display: '0.85',
  sharpe_display: '0.62',
  weights: [
    { ticker: 'AAPL', asset_class: 'Equity', weight: 0.2, forecast_return: 0.09, capm_return: 0.08, beta: 1.2 },
    { ticker: 'MSFT', asset_class: 'Equity', weight: 0.25, forecast_return: 0.1, capm_return: 0.09, beta: 1.1 },
    { ticker: 'JNJ', asset_class: 'Equity', weight: 0.15, forecast_return: 0.06, capm_return: 0.055, beta: 0.6 },
    { ticker: 'IEF', asset_class: 'Bond', weight: 0.2, forecast_return: 0.04, capm_return: null, beta: null },
    { ticker: 'LQD', asset_class: 'Bond', weight: 0.15, forecast_return: 0.05, capm_return: null, beta: null },
    { ticker: 'CAD cash (US Treasuries)', asset_class: 'Cash', weight: 0.05, forecast_return: 0.02, capm_return: null, beta: 0 },
  ],
  currency_exposure: [
    {
      currency: 'USD',
      assets: 5,
      portfolio_weight: 0.95,
      net_unhedged_fx_weight: 0.95,
      amount_base_currency: 95000,
      status: 'Unhedged foreign currency',
    },
    {
      currency: 'CAD',
      assets: 1,
      portfolio_weight: 0.05,
      net_unhedged_fx_weight: 0,
      amount_base_currency: 5000,
      status: 'Domestic base currency',
    },
  ],
};

function formatHoldingsHeader(col: string): React.ReactNode {
  switch (col) {
    case 'ticker':
      return 'Ticker';
    case 'asset_class':
      return 'Asset class';
    case 'weight':
      return (
        <>
          Weight (<Var sym="w" />)
        </>
      );
    case 'position':
      return 'Position';
    case 'amount_base_currency':
      return 'Value (base)';
    case 'within_class_absolute_share':
      return (
        <>
          Class share (<M>|<Var sym="w" />|</M>)
        </>
      );
    case 'forecast_return':
      return (
        <>
          Forecast <Var sym="E" italic={false} />[<Var sym="R" />]
        </>
      );
    case 'capm_return':
      return (
        <>
          CAPM <Var sym="E" italic={false} />[<Var sym="R" />]
        </>
      );
    case 'beta':
      return <Var sym="β" />;
    case 'expected_alpha':
      return (
        <>
          Alpha (<Var sym="α" />)
        </>
      );
    default:
      return col.replace(/_/g, ' ');
  }
}

export const PortfolioPage: React.FC<PortfolioPageProps> = ({
  state,
  updateState,
  results,
  runModelAction,
  runningModule,
}) => {
  const [tab, setTab] = useState<'overview' | 'details'>('overview');
  const [tickerEdits, setTickerEdits] = useState<Record<string, string>>({});

  const tickers = Array.from(
    new Set(
      state.tickers
        .split(',')
        .map((t) => t.trim().toUpperCase())
        .filter(Boolean)
    )
  );

  const updateAssetSetting = (
    ticker: string,
    patch: {
      asset_class?: 'Auto' | 'Equity' | 'Bond' | 'Commodity' | 'Alternative';
      assumed_maturity_years?: number;
    }
  ) => {
    const prev = state.asset_settings[ticker] ?? {
      asset_class: 'Auto',
      assumed_maturity_years: 10.0,
    };
    updateState({
      asset_settings: {
        ...state.asset_settings,
        [ticker]: { ...prev, ...patch },
      },
    });
  };

  const handleFixTicker = (oldTicker: string) => {
    const upperOld = oldTicker.toUpperCase();
    const cleaned = (tickerEdits[upperOld] ?? upperOld).trim().toUpperCase();
    if (!cleaned) return;

    if (cleaned === upperOld) {
      setTickerEdits((prev) => {
        const next = { ...prev };
        delete next[upperOld];
        return next;
      });
      void runModelAction('market_data');
      return;
    }

    const nextTickers: string[] = [];
    for (const t of tickers) {
      const candidate = t === upperOld ? cleaned : t;
      if (!nextTickers.includes(candidate)) nextTickers.push(candidate);
    }
    const nextSettings = { ...state.asset_settings };
    if (nextSettings[upperOld] && !nextSettings[cleaned]) {
      nextSettings[cleaned] = nextSettings[upperOld];
    }
    delete nextSettings[upperOld];

    setTickerEdits((prev) => {
      const next = { ...prev };
      delete next[upperOld];
      return next;
    });
    updateState({
      tickers: nextTickers.join(', '),
      asset_settings: nextSettings,
    });
  };

  const handleRemoveTicker = (targetTicker: string) => {
    const upperTarget = targetTicker.toUpperCase();
    const nextTickers = tickers.filter((t) => t !== upperTarget);
    const nextSettings = { ...state.asset_settings };
    delete nextSettings[upperTarget];
    setTickerEdits((prev) => {
      const next = { ...prev };
      delete next[upperTarget];
      return next;
    });
    updateState({
      tickers: nextTickers.join(', '),
      asset_settings: nextSettings,
    });
  };

  const handleRemoveAllDropped = (droppedList: Array<{ ticker: string }>) => {
    const toRemove = new Set(droppedList.map((d) => String(d.ticker).toUpperCase()));
    const nextTickers = tickers.filter((t) => !toRemove.has(t));
    const nextSettings = { ...state.asset_settings };
    for (const t of toRemove) delete nextSettings[t];
    setTickerEdits((prev) => {
      const next = { ...prev };
      for (const t of toRemove) delete next[t];
      return next;
    });
    updateState({
      tickers: nextTickers.join(', '),
      asset_settings: nextSettings,
    });
  };

  const marketData = results.market_data ?? {};
  const rate = marketData.status === 'ok' ? marketData.risk_free_rate : null;
  const estimates = results.return_risk;

  const r = state.demo ? DEMO_RESULT : results.optimization ?? {};

  let df: Array<Record<string, any>> = [];
  let tableError: string | null = null;
  if (r.status === 'ok') {
    try {
      df = validatePortfolioTable(r).map((row) => ({
        ...row,
        asset_class: row.asset_class || 'Unclassified',
      }));
    } catch (e: any) {
      tableError = e?.message ?? String(e);
      df = [];
    }
  }

  const classSummary = (() => {
    const map = new Map<string, number>();
    for (const row of df) {
      const label = row.asset_class === 'Cash' ? 'Cash (US Treasuries)' : row.asset_class;
      map.set(label, (map.get(label) ?? 0) + row.weight);
    }
    return Array.from(map.entries()).map(([ticker, weight]) => ({ ticker, weight }));
  })();

  const equityRows = df
    .filter((x) => ['equity', 'stock'].includes(String(x.asset_class).toLowerCase()))
    .map((x) => ({ ticker: x.ticker, weight: x.weight }));

  const bondRows = df
    .filter((x) => ['bond', 'fixed income'].includes(String(x.asset_class).toLowerCase()))
    .map((x) => ({ ticker: x.ticker, weight: x.weight }));

  const commodityOrAltRows = df
    .filter((x) =>
      ['commodity', 'alternative', 'gold', 'real estate'].includes(
        String(x.asset_class).toLowerCase()
      )
    )
    .map((x) => ({ ticker: x.ticker, weight: x.weight }));

  const deployable = Math.max(0, state.wealth - state.reserve);
  const classDenom = new Map<string, number>();
  for (const row of df) {
    classDenom.set(row.asset_class, (classDenom.get(row.asset_class) ?? 0) + Math.abs(row.weight));
  }

  const detailedView = df.map((row) => {
    const denom = classDenom.get(row.asset_class) ?? 0;
    const isCash = row.asset_class === 'Cash';
    const tickerDisplay =
      isCash && !String(row.ticker).includes('(US Treasuries)')
        ? `${row.ticker} (US Treasuries)`
        : row.ticker;
    const out: Record<string, any> = {
      ticker: tickerDisplay,
      asset_class: isCash ? 'Cash (US Treasuries)' : row.asset_class,
      weight: row.weight,
      position: row.weight < 0 ? 'Short' : row.weight > 0 ? 'Long' : 'Flat',
      amount_base_currency: row.weight * deployable,
      within_class_absolute_share: denom > 0 ? Math.abs(row.weight) / denom : null,
      forecast_return: row.forecast_return ?? null,
      capm_return: row.capm_return ?? null,
      beta: row.beta ?? null,
    };
    if (typeof row.forecast_return === 'number' && typeof row.capm_return === 'number') {
      out.expected_alpha = row.forecast_return - row.capm_return;
    } else {
      out.expected_alpha = null;
    }
    return out;
  });

  const droppedTickers: Array<{ ticker: string; reason: string }> = Array.isArray(
    marketData?.dropped_tickers
  )
    ? marketData.dropped_tickers
    : [];

  const liveCurrencyExposure = Array.isArray(r.currency_exposure)
    ? r.currency_exposure.map((row: Record<string, any>) => {
        const isForeign = row.currency !== state.currency;
        if (!isForeign) {
          return {
            ...row,
            status: `${state.currency} cash (US Treasuries)`,
          };
        }
        const h = state.demo ? 0 : Math.min(1, Math.max(0, state.hedge_ratio / 100));
        const w = Number(row.portfolio_weight) || 0;
        return {
          ...row,
          net_unhedged_fx_weight: w * (1 - h),
          status:
            h >= 0.999
              ? '100% forward hedged'
              : h > 0.001
              ? `${(h * 100).toFixed(0)}% forward hedged`
              : 'Unhedged foreign currency',
        };
      })
    : [];

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-[1.9rem] font-extrabold tracking-tight text-[var(--text-heading)]">
          Portfolio Overview
        </h1>
        <p className="text-sm text-[var(--text-muted)]">
          Review allocation, holdings, forecasts and currency exposure.
        </p>
      </div>

      <section className="space-y-3 rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[1.12rem] font-bold text-[var(--text-primary)]">
            Universe &amp; model controls
          </h3>
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
            Reviewed tickers · comma separated
          </label>
          <input
            type="text"
            value={state.tickers}
            placeholder="e.g. AAPL, MSFT, IEF"
            onChange={(e) => updateState({ tickers: e.target.value })}
            className="h-9 w-full rounded-[7px] border border-[var(--border-input)] bg-[var(--bg-input)] px-3 text-sm text-[var(--text-primary)]"
          />
        </div>

        {tickers.length > 0 && (
          <div className="space-y-1.5">
            <div className="overflow-x-auto rounded-lg border border-[var(--border-hairline)]">
              <table className="min-w-full divide-y divide-[var(--border-hairline)] text-xs">
                <thead className="bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
                  <tr>
                    <th className="px-3 py-2 text-left font-semibold">Ticker</th>
                    <th className="px-3 py-2 text-left font-semibold">Asset class</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-row)] bg-[var(--bg-surface)]">
                  {tickers.map((t) => {
                    const setting = state.asset_settings[t] ?? {
                      asset_class: 'Auto',
                      assumed_maturity_years: 10.0,
                    };
                    return (
                      <tr key={t}>
                        <td className="px-3 py-2 font-semibold text-[var(--text-primary)]">{t}</td>
                        <td className="px-3 py-1.5">
                          <select
                            value={setting.asset_class}
                            onChange={(e) =>
                              updateAssetSetting(t, {
                                asset_class: e.target.value as
                                  | 'Auto'
                                  | 'Equity'
                                  | 'Bond'
                                  | 'Commodity'
                                  | 'Alternative',
                              })
                            }
                            className="h-8 rounded border border-[var(--border-input)] bg-[var(--bg-input)] px-2 text-xs text-[var(--text-primary)]"
                          >
                            <option value="Auto">Auto</option>
                            <option value="Equity">Equity</option>
                            <option value="Bond">Bond</option>
                            <option value="Commodity">Commodity</option>
                            <option value="Alternative">Alternative</option>
                          </select>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="text-xs text-[var(--text-muted)]">
              Auto uses Yahoo classification (equities, bond funds, gold/commodity futures &amp;
              trusts, and alternatives like REITs). Override an ambiguous classification here. Bond
              holdings can be bond ETFs or issuers matched with published YTM.
            </p>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <MetricCard
            label={
              <>
                FRED DGS30 · cash rate (<Var sym="r" sub="f" /> · US Treasuries)
              </>
            }
            value={rate === null ? 'Download data first' : `${(rate * 100).toFixed(2)}%`}
          />
          <MetricCard label="Reporting currency" value={state.currency} />
        </div>

        <p className="text-xs text-[var(--text-muted)]">
          Uninvested {state.currency} cash balances ({state.currency} cash (US Treasuries)) are
          modeled as cash invested in US Treasuries using the FRED DGS30 yield proxy.
          {rate !== null && (
            <>
              {' '}
              FRED observation: {marketData.risk_free_as_of_date ?? '—'}.{' '}
              {marketData.risk_free_proxy_assumption ?? ''}
            </>
          )}
        </p>

        <p className="text-xs text-[var(--text-muted)]">
          Short-selling permission is set in Client &amp; AI. Borrowing is disabled for every
          portfolio.
        </p>

        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {(
              [
                { key: 'market_data', label: '1. Market data' },
                { key: 'return_risk', label: '2. Returns & beta' },
                { key: 'optimization', label: '3. Optimization' },
                { key: 'risk_metrics', label: '4. VaR & ES' },
              ] as const
            ).map((step) => {
              const resStatus = results[step.key]?.status;
              const isRunning = runningModule === step.key;
              const statusText = isRunning
                ? 'Running…'
                : resStatus === 'ok'
                ? 'Up to date'
                : resStatus === 'infeasible'
                ? 'Infeasible'
                : resStatus === 'error'
                ? 'Error'
                : step.key === 'optimization' && results.required_return?.status !== 'ok'
                ? 'Needs schedule'
                : tickers.length === 0
                ? 'Enter tickers'
                : 'Queued';
              return (
                <div
                  key={step.key}
                  className="rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-xs"
                >
                  <div className="font-semibold text-[var(--text-secondary)]">{step.label}</div>
                  <div
                    className={`mt-0.5 font-medium ${
                      isRunning || resStatus === 'ok'
                        ? 'text-[var(--text-accent)]'
                        : resStatus === 'error' || resStatus === 'infeasible'
                        ? 'text-amber-700 dark:text-amber-300'
                        : 'text-[var(--text-muted)]'
                    }`}
                  >
                    {statusText}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <button
              type="button"
              disabled={runningModule !== null}
              onClick={() => runModelAction('market_data')}
              className="min-h-[37px] rounded-[8px] border border-[var(--border-button)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--text-accent)] hover:bg-[var(--bg-hover)] disabled:opacity-50"
            >
              {runningModule === 'market_data'
                ? 'Downloading market data…'
                : 'Refresh market data (Auto)'}
            </button>
            <button
              type="button"
              disabled={runningModule !== null}
              onClick={() => runModelAction('return_risk')}
              className="min-h-[37px] rounded-[8px] border border-[var(--border-button)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--text-accent)] hover:bg-[var(--bg-hover)] disabled:opacity-50"
            >
              {runningModule === 'return_risk'
                ? 'Estimating returns & beta…'
                : 'Refresh returns & beta (Auto)'}
            </button>
            <button
              type="button"
              disabled={runningModule !== null}
              onClick={() => runModelAction('optimization')}
              className="min-h-[37px] rounded-[8px] border border-[var(--border-button)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--text-accent)] hover:bg-[var(--bg-hover)] disabled:opacity-50"
            >
              {runningModule === 'optimization'
                ? 'Optimizing portfolio…'
                : 'Refresh optimization (Auto)'}
            </button>
          </div>
          <p className="text-[11px] text-[var(--text-muted)]">
            Market data, return/beta estimation, optimization, and portfolio risk update
            automatically when you change tickers or settings (once your cash-flow schedule is
            built). Use the refresh buttons only if you want to force a manual re-fetch.
          </p>
        </div>

        <ResultExpander moduleName="market_data" result={results.market_data} />
        {droppedTickers.length > 0 && (
          <div className="space-y-2.5 rounded-[10px] border border-amber-300 dark:border-amber-700/70 bg-amber-50 dark:bg-amber-950/40 px-4 py-3 text-xs text-amber-950 dark:text-amber-100">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <strong className="text-[13px]">
                  Ticker issue{droppedTickers.length > 1 ? 's' : ''} found
                </strong>
                <p className="mt-0.5 text-[11px] text-amber-900/90 dark:text-amber-200/90">
                  These tickers were kept in your list so you can edit the symbol, adjust its asset
                  class above, or remove it.
                </p>
              </div>
              {droppedTickers.length > 1 && (
                <button
                  type="button"
                  disabled={runningModule !== null}
                  onClick={() => handleRemoveAllDropped(droppedTickers)}
                  className="rounded-[7px] border border-amber-400 dark:border-amber-600 bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] font-semibold text-amber-900 dark:text-amber-100 hover:bg-amber-100 dark:hover:bg-amber-900/40 disabled:opacity-50"
                >
                  Remove all invalid
                </button>
              )}
            </div>
            <div className="space-y-2">
              {droppedTickers.map((d) => {
                const upper = String(d.ticker).toUpperCase();
                const editVal = tickerEdits[upper] ?? upper;
                return (
                  <div
                    key={upper}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-amber-200 dark:border-amber-800/70 bg-[var(--bg-surface)] px-3 py-2"
                  >
                    <div className="min-w-0 flex-1">
                      <span className="font-mono font-bold text-[var(--text-primary)]">{upper}</span>
                      <span className="mx-1.5 text-[var(--text-muted)]">·</span>
                      <span className="text-[var(--text-secondary)]">{d.reason}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <input
                        type="text"
                        aria-label={`Replacement ticker for ${upper}`}
                        value={editVal}
                        onChange={(e) =>
                          setTickerEdits((prev) => ({
                            ...prev,
                            [upper]: e.target.value,
                          }))
                        }
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleFixTicker(upper);
                          }
                        }}
                        placeholder="New ticker"
                        className="h-7 w-28 rounded border border-[var(--border-input)] bg-[var(--bg-input)] px-2 font-mono text-xs uppercase text-[var(--text-primary)]"
                      />
                      <button
                        type="button"
                        disabled={runningModule !== null || !editVal.trim()}
                        onClick={() => handleFixTicker(upper)}
                        className="h-7 rounded-[6px] border border-[var(--accent-primary)] bg-[var(--accent-primary)] px-2.5 text-[11px] font-semibold text-[var(--text-on-accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50"
                      >
                        Fix &amp; retry
                      </button>
                      <button
                        type="button"
                        disabled={runningModule !== null}
                        onClick={() => handleRemoveTicker(upper)}
                        className="h-7 rounded-[6px] border border-[var(--border-input)] bg-[var(--bg-subtle)] px-2.5 text-[11px] font-semibold text-[var(--text-secondary)] hover:bg-red-50 hover:text-red-700 hover:border-red-300 dark:hover:bg-red-950/40 dark:hover:text-red-300 disabled:opacity-50"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
        <ResultExpander moduleName="return_risk" result={results.return_risk} />
        <ResultExpander moduleName="optimization" result={results.optimization} />

        {estimates?.status === 'ok' && Array.isArray(estimates.estimates) && (
          <div className="space-y-1.5">
            <DataTable
              rows={estimates.estimates}
              formatHeader={(c) => {
                if (c === 'alpha') return <>Alpha (<Var sym="α" />)</>;
                if (c === 'beta') return <Var sym="β" />;
                return c.replace(/_/g, ' ');
              }}
            />
            <p className="text-xs text-[var(--text-muted)]">
              {(() => {
                const val = state.short_alpha_pct ?? -2.5;
                const abs = Math.abs(val);
                const formatted = Number.isInteger(abs)
                  ? String(abs)
                  : String(Number(abs.toFixed(2)));
                const sign = val < 0 ? '−' : '';
                return (
                  <M>
                    <Var sym="α" /> &lt; {sign}
                    {formatted}%
                  </M>
                );
              })()}{' '}
              flags a short signal; a short is eligible only when the client also allows it.
              Remaining assets are left to the optimizer; no short is forced.
            </p>
          </div>
        )}

        <PlainEnglishNote>
          Here you list the stocks, ETFs, US Treasuries, bond funds, gold or commodity holdings,
          and alternatives you&apos;re considering, download real market prices and safe government
          bond rates, and let the math find the steadiest mix that still aims for your required
          return.
        </PlainEnglishNote>
      </section>

      {state.demo && (
        <div className="rounded-[9px] border border-amber-300 dark:border-amber-700/70 bg-amber-50 dark:bg-amber-950/50 px-4 py-2.5 text-xs font-medium text-amber-900 dark:text-amber-200">
          Illustrative preview · these figures are not calculated from this client profile.
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <MetricCard
          label={
            <>
              Expected return <M><Var sym="E" italic={false} />[<Var sym="R" sub="p" />]</M>
            </>
          }
          value={r.expected_return_display ?? '—'}
        />
        <MetricCard
          label={
            <>
              Required return <M><Var sym="r" sub="req" /></M>
            </>
          }
          value={results.required_return?.display_value ?? '—'}
        />
        <MetricCard
          label={
            <>
              Portfolio beta (<Var sym="β" sub="p" />)
            </>
          }
          value={r.beta_display ?? '—'}
        />
        <MetricCard label="Sharpe ratio" value={r.sharpe_display ?? '—'} />
      </div>

      {/* Tabs */}
      <div className="border-b border-[var(--border-hairline)]">
        <div className="flex gap-6">
          {[
            { id: 'overview', label: 'Overview' },
            { id: 'details', label: 'Detailed Holdings' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as 'overview' | 'details')}
              className={`border-b-2 pb-2 text-sm font-semibold transition-colors whitespace-nowrap ${
                tab === t.id
                  ? 'border-[var(--accent-primary)] text-[var(--text-accent)]'
                  : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {tableError && (
        <div className="rounded-[9px] border border-red-300 dark:border-red-700/70 bg-red-50 dark:bg-red-950/50 px-4 py-2.5 text-xs text-red-800 dark:text-red-200">
          {tableError}
        </div>
      )}

      {r.status === 'ok' && df.length > 0 ? (
        tab === 'overview' ? (
          <div className="grid grid-cols-1 gap-6 pt-2 md:grid-cols-2">
            <div className="rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
              <Charts rows={classSummary} title="Asset allocation" />
              <PlainEnglishNote>
                This chart shows how your investment money is split between stocks (for growth),
                bonds (for steadiness), gold or commodities (for inflation protection), alternatives,
                and cash (held in US Treasuries). At the top, Expected return is what this mix aims
                to earn each year, Beta compares its ups and downs to the overall market (1.0 moves
                with the market), and the Sharpe ratio measures how much reward you get for the
                bumpiness—higher is better.
              </PlainEnglishNote>
            </div>
            <div className="space-y-4 rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
              <div>
                <h3 className="text-[1.05rem] font-bold text-[var(--text-primary)]">
                  Currency exposure
                </h3>
                <p className="mt-1 text-xs text-[var(--text-muted)]">
                  Base-currency reporting includes FX. Listing currency alone does not measure
                  economic currency exposure. {state.currency} cash is held as cash in US Treasuries.
                </p>
                {liveCurrencyExposure.length > 0 ? (
                  <div className="mt-2 space-y-1.5">
                    <DataTable
                      rows={liveCurrencyExposure}
                      formatHeader={(c) => {
                        if (c === 'portfolio_weight') return <>Weight (<Var sym="w" />)</>;
                        if (c === 'net_unhedged_fx_weight')
                          return <>Unhedged <M>(1 − <Var sym="h" />)<Var sym="w" /></M></>;
                        if (c === 'amount_base_currency') return 'Amount (base)';
                        return c.replace(/_/g, ' ');
                      }}
                      formatCell={(c, v) => {
                        if (v === null || v === undefined) return '—';
                        if (
                          typeof v === 'number' &&
                          ['portfolio_weight', 'net_unhedged_fx_weight'].includes(c)
                        ) {
                          return `${(v * 100).toFixed(1)}%`;
                        }
                        if (c === 'amount_base_currency' && typeof v === 'number') {
                          return v.toLocaleString(undefined, { maximumFractionDigits: 0 });
                        }
                        return String(v);
                      }}
                    />
                    <p className="text-[11px] text-[var(--text-muted)]">
                      Active forward FX hedge ratio <Var sym="h" /> ={' '}
                      <span className="tabular-nums font-semibold">
                        {state.hedge_ratio.toFixed(0)}%
                      </span>
                      . Configure in International Finance.
                    </p>
                  </div>
                ) : (
                  <div className="mt-2 rounded-[9px] border border-[var(--border-info)] bg-[var(--bg-info)] px-3.5 py-2.5 text-xs text-[var(--text-primary)]">
                    Run portfolio optimization to calculate live currency and forward-hedge exposure.
                  </div>
                )}
                <PlainEnglishNote>
                  If you spend Canadian dollars at home (with cash reserves held in US Treasuries)
                  and own US stocks, swings in the USD/CAD exchange rate change your balance even if
                  the stock price doesn&apos;t budge. This table shows how much is exposed to
                  foreign currency moves versus locked in with a currency hedge.
                </PlainEnglishNote>
              </div>

              <div>
                <h3 className="text-[1.05rem] font-bold text-[var(--text-primary)]">
                  Benchmark comparison
                </h3>
                <p className="mt-1 text-xs text-[var(--text-muted)]">
                  Compare the optimized expected return with the existing SPY forecast in the same
                  base currency.
                </p>
                <button
                  type="button"
                  disabled={runningModule !== null}
                  onClick={() => runModelAction('benchmark')}
                  className="mt-2 min-h-[37px] rounded-[8px] border border-[var(--border-button)] bg-[var(--bg-surface)] px-3.5 py-1.5 text-sm font-semibold text-[var(--text-accent)] hover:bg-[var(--bg-hover)] disabled:opacity-50"
                >
                  {runningModule === 'benchmark'
                    ? 'Calculating…'
                    : results.benchmark?.status === 'ok'
                    ? 'Benchmark · Auto (Refresh)'
                    : 'Calculate benchmark comparison (Auto)'}
                </button>
                <div className="mt-2 space-y-2">
                  <ResultExpander moduleName="benchmark" result={results.benchmark} />
                  {results.benchmark?.status === 'ok' &&
                    Array.isArray(results.benchmark.comparison) && (
                      <DataTable rows={results.benchmark.comparison} />
                    )}
                </div>
                <PlainEnglishNote>
                  This runs a simple sanity check: is this tailored mix expected to beat just
                  putting everything into a standard US stock market fund (SPY), measured in your
                  home currency?
                </PlainEnglishNote>
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-4 pt-2">
            <div
              className={`grid grid-cols-1 gap-4 ${
                commodityOrAltRows.length > 0 ? 'md:grid-cols-3' : 'md:grid-cols-2'
              }`}
            >
              <div className="rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
                <Charts rows={equityRows} title="Individual equity composition" />
              </div>
              <div className="rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
                <Charts rows={bondRows} title="Individual bond composition" />
              </div>
              {commodityOrAltRows.length > 0 && (
                <div className="rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
                  <Charts rows={commodityOrAltRows} title="Commodity & alternative composition" />
                </div>
              )}
            </div>

            <DataTable
              rows={detailedView}
              formatHeader={formatHoldingsHeader}
              formatCell={(c, v) => {
                if (v === null || v === undefined) return '—';
                if (c === 'amount_base_currency') {
                  return Number(v).toLocaleString(undefined, { maximumFractionDigits: 2 });
                }
                if (c === 'beta') return Number(v).toFixed(3);
                if (
                  typeof v === 'number' &&
                  [
                    'weight',
                    'within_class_absolute_share',
                    'forecast_return',
                    'capm_return',
                    'expected_alpha',
                  ].includes(c)
                ) {
                  return `${(v * 100).toFixed(2)}%`;
                }
                return String(v);
              }}
            />

            <p className="text-xs text-[var(--text-muted)]">
              Weights and amounts refer to the deployable portfolio. Emergency reserves are
              separate. Within-class shares use absolute exposure; signed weights retain long/short
              direction. Equity CAPM <Var sym="α" /> is not automatically a suitable bond pricing
              model.
            </p>
            {r.rationale && <p className="text-sm text-[var(--text-primary)]">{r.rationale}</p>}
            <PlainEnglishNote>
              This breaks down every individual stock, bond fund, gold/commodity holding, and
              alternative inside your plan. “Long” means owning assets expecting them to gain value;
              “Short” (only when allowed for equities) means betting a weak stock will fall. Alpha
              tells you whether a stock is expected to earn more (+) or less (−) than another
              investment with the same market risk.
            </PlainEnglishNote>
          </div>
        )
      ) : (
        <div className="rounded-[9px] border border-[var(--border-info)] bg-[var(--bg-info)] px-4 py-3 text-sm text-[var(--text-primary)]">
          Download market data, estimate returns and run optimization to populate holdings. Missing
          cash-flow forecasts or data are reported by the model.
        </div>
      )}
    </div>
  );
};
