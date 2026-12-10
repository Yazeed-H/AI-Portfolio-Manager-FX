import React, { useState } from 'react';
import { validatePortfolioTable } from '../lib/state';
import type { ClientState, ModelName, ModelResult } from '../models/types';
import { Charts } from './Charts';
import { DataTable, Expander, MetricCard, ResultExpander } from './ResultExpander';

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
    { ticker: 'CAD cash', asset_class: 'Cash', weight: 0.05, forecast_return: 0.02, capm_return: null, beta: 0 },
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

export const PortfolioPage: React.FC<PortfolioPageProps> = ({
  state,
  updateState,
  results,
  runModelAction,
  runningModule,
}) => {
  const [tab, setTab] = useState<'overview' | 'details'>('overview');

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
    patch: { asset_class?: 'Auto' | 'Equity' | 'Bond'; assumed_maturity_years?: number }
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

  // Group by asset_class for overview pie
  const classSummary = (() => {
    const map = new Map<string, number>();
    for (const row of df) {
      map.set(row.asset_class, (map.get(row.asset_class) ?? 0) + row.weight);
    }
    return Array.from(map.entries()).map(([ticker, weight]) => ({ ticker, weight }));
  })();

  const equityRows = df
    .filter((x) => ['equity', 'stock'].includes(String(x.asset_class).toLowerCase()))
    .map((x) => ({ ticker: x.ticker, weight: x.weight }));

  const bondRows = df
    .filter((x) => ['bond', 'fixed income'].includes(String(x.asset_class).toLowerCase()))
    .map((x) => ({ ticker: x.ticker, weight: x.weight }));

  const deployable = Math.max(0, state.wealth - state.reserve);
  const classDenom = new Map<string, number>();
  for (const row of df) {
    classDenom.set(row.asset_class, (classDenom.get(row.asset_class) ?? 0) + Math.abs(row.weight));
  }

  const detailedView = df.map((row) => {
    const denom = classDenom.get(row.asset_class) ?? 0;
    const out: Record<string, any> = {
      ticker: row.ticker,
      asset_class: row.asset_class,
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

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-[1.9rem] font-extrabold tracking-tight text-[#0b2148]">
          Portfolio Overview
        </h1>
        <p className="text-sm text-[#607492]">
          Review allocation, holdings, forecasts and currency exposure.
        </p>
      </div>

      <Expander title="Universe & model controls" defaultOpen={false}>
        <div>
          <label className="mb-1 block text-xs font-semibold text-[#183257]">
            Reviewed tickers · comma separated
          </label>
          <input
            type="text"
            value={state.tickers}
            placeholder="e.g. AAPL, MSFT, IEF"
            onChange={(e) => updateState({ tickers: e.target.value })}
            className="h-9 w-full rounded-[7px] border border-[#d1dcef] px-3 text-sm text-[#193454]"
          />
        </div>

        {tickers.length > 0 && (
          <div className="space-y-1.5">
            <div className="overflow-x-auto rounded-lg border border-[#d4e1f6]">
              <table className="min-w-full divide-y divide-[#d4e1f6] text-xs">
                <thead className="bg-[#edf4ff] text-[#183257]">
                  <tr>
                    <th className="px-3 py-2 text-left font-semibold">ticker</th>
                    <th className="px-3 py-2 text-left font-semibold">Asset class</th>
                    <th className="px-3 py-2 text-left font-semibold">
                      Assumed bond ETF maturity · years
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e6eefb] bg-white">
                  {tickers.map((t) => {
                    const setting = state.asset_settings[t] ?? {
                      asset_class: 'Auto',
                      assumed_maturity_years: 10.0,
                    };
                    return (
                      <tr key={t}>
                        <td className="px-3 py-2 font-semibold text-[#102447]">{t}</td>
                        <td className="px-3 py-1.5">
                          <select
                            value={setting.asset_class}
                            onChange={(e) =>
                              updateAssetSetting(t, {
                                asset_class: e.target.value as 'Auto' | 'Equity' | 'Bond',
                              })
                            }
                            className="h-8 rounded border border-[#d1dcef] bg-white px-2 text-xs"
                          >
                            <option value="Auto">Auto</option>
                            <option value="Equity">Equity</option>
                            <option value="Bond">Bond</option>
                          </select>
                        </td>
                        <td className="px-3 py-1.5">
                          <input
                            type="number"
                            min={0.1}
                            max={100}
                            step={0.5}
                            value={setting.assumed_maturity_years}
                            onChange={(e) =>
                              updateAssetSetting(t, {
                                assumed_maturity_years: Number(e.target.value),
                              })
                            }
                            className="h-8 w-28 rounded border border-[#d1dcef] px-2 text-xs"
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="text-xs text-[#607492]">
              Auto uses Yahoo classification. Override an ambiguous classification here. Bond
              holdings must be ETFs. Maturity is used only when published duration/maturity is
              unavailable.
            </p>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <MetricCard
            label="FRED DGS30 · cash-rate proxy"
            value={rate === null ? 'Download data first' : `${(rate * 100).toFixed(2)}%`}
          />
          <MetricCard label="Reporting currency" value={state.currency} />
        </div>

        {rate !== null && (
          <p className="text-xs text-[#607492]">
            FRED observation: {marketData.risk_free_as_of_date ?? '—'}.{' '}
            {marketData.risk_free_proxy_assumption ?? ''}
          </p>
        )}

        <p className="text-xs text-[#607492]">
          Short-selling permission is set in Client &amp; AI. Borrowing is disabled for every
          portfolio.
        </p>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          <button
            type="button"
            disabled={runningModule !== null}
            onClick={() => runModelAction('market_data')}
            className="min-h-[37px] rounded-[8px] border border-[#b7ccef] bg-white px-3 py-1.5 text-sm font-semibold text-[#075dff] hover:bg-[#f5f8ff] disabled:opacity-50"
          >
            {runningModule === 'market_data' ? 'Downloading…' : 'Download market data'}
          </button>
          <button
            type="button"
            disabled={runningModule !== null}
            onClick={() => runModelAction('return_risk')}
            className="min-h-[37px] rounded-[8px] border border-[#b7ccef] bg-white px-3 py-1.5 text-sm font-semibold text-[#075dff] hover:bg-[#f5f8ff] disabled:opacity-50"
          >
            {runningModule === 'return_risk' ? 'Estimating…' : 'Estimate returns & beta'}
          </button>
          <button
            type="button"
            disabled={runningModule !== null}
            onClick={() => runModelAction('optimization')}
            className="min-h-[37px] rounded-[8px] border border-[#075dff] bg-[#075dff] px-3 py-1.5 text-sm font-semibold text-white hover:bg-[#004bdb] disabled:opacity-50"
          >
            {runningModule === 'optimization' ? 'Optimizing…' : 'Optimize portfolio'}
          </button>
        </div>

        <ResultExpander moduleName="market_data" result={results.market_data} />
        <ResultExpander moduleName="return_risk" result={results.return_risk} />
        <ResultExpander moduleName="optimization" result={results.optimization} />

        {estimates?.status === 'ok' && Array.isArray(estimates.estimates) && (
          <div className="space-y-1.5">
            <DataTable rows={estimates.estimates} />
            <p className="text-xs text-[#607492]">
              SHORT_SIGNAL identifies alpha below −2.5%; a short is eligible only when the client
              also allows it. HOLD_OR_INCLUDE leaves inclusion to the reviewed universe and
              optimizer; no short is forced.
            </p>
          </div>
        )}
      </Expander>

      {state.demo && (
        <div className="rounded-[9px] border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs font-medium text-amber-900">
          Illustrative preview · these figures are not calculated from this client profile.
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <MetricCard label="Expected return" value={r.expected_return_display ?? '—'} />
        <MetricCard
          label="Required return"
          value={results.required_return?.display_value ?? '—'}
        />
        <MetricCard label="Portfolio beta" value={r.beta_display ?? '—'} />
        <MetricCard label="Sharpe ratio" value={r.sharpe_display ?? '—'} />
      </div>

      {/* Tabs */}
      <div className="border-b border-[#d4e1f6]">
        <div className="flex gap-6">
          {[
            { id: 'overview', label: 'Overview' },
            { id: 'details', label: 'Detailed Holdings' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as 'overview' | 'details')}
              className={`border-b-2 pb-2 text-sm font-semibold transition-colors ${
                tab === t.id
                  ? 'border-[#075dff] text-[#075dff]'
                  : 'border-transparent text-[#496181] hover:text-[#102447]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {tableError && (
        <div className="rounded-[9px] border border-red-300 bg-red-50 px-4 py-2.5 text-xs text-red-800">
          {tableError}
        </div>
      )}

      {r.status === 'ok' && df.length > 0 ? (
        tab === 'overview' ? (
          <div className="grid grid-cols-1 gap-6 pt-2 md:grid-cols-2">
            <div className="rounded-[12px] border border-[#d4e1f6] bg-white p-4">
              <Charts rows={classSummary} title="Asset allocation" />
            </div>
            <div className="space-y-4 rounded-[12px] border border-[#d4e1f6] bg-white p-4">
              <div>
                <h3 className="text-[1.05rem] font-bold text-[#102447]">Currency exposure</h3>
                <p className="mt-1 text-xs text-[#607492]">
                  Base-currency reporting includes FX. Listing currency alone does not measure
                  economic currency exposure.
                </p>
                {Array.isArray(r.currency_exposure) && r.currency_exposure.length > 0 ? (
                  <div className="mt-2 space-y-1.5">
                    <DataTable
                      rows={r.currency_exposure}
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
                    <p className="text-[11px] text-[#607492]">
                      Active forward FX hedge ratio: {state.hedge_ratio.toFixed(0)}%. Configure in
                      International Finance.
                    </p>
                  </div>
                ) : (
                  <div className="mt-2 rounded-[9px] border border-[#cde0ff] bg-[#edf4ff] px-3.5 py-2.5 text-xs text-[#102447]">
                    Run portfolio optimization to calculate live currency and forward-hedge exposure.
                  </div>
                )}
              </div>

              <div>
                <h3 className="text-[1.05rem] font-bold text-[#102447]">Benchmark comparison</h3>
                <p className="mt-1 text-xs text-[#607492]">
                  Compare the optimized expected return with the existing SPY forecast in the same
                  base currency.
                </p>
                <button
                  type="button"
                  disabled={runningModule !== null}
                  onClick={() => runModelAction('benchmark')}
                  className="mt-2 min-h-[37px] rounded-[8px] border border-[#b7ccef] bg-white px-3.5 py-1.5 text-sm font-semibold text-[#075dff] hover:bg-[#f5f8ff] disabled:opacity-50"
                >
                  {runningModule === 'benchmark'
                    ? 'Calculating…'
                    : 'Calculate benchmark comparison'}
                </button>
                <div className="mt-2 space-y-2">
                  <ResultExpander moduleName="benchmark" result={results.benchmark} />
                  {results.benchmark?.status === 'ok' &&
                    Array.isArray(results.benchmark.comparison) && (
                      <DataTable rows={results.benchmark.comparison} />
                    )}
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-4 pt-2">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="rounded-[12px] border border-[#d4e1f6] bg-white p-4">
                <Charts rows={equityRows} title="Individual equity composition" />
              </div>
              <div className="rounded-[12px] border border-[#d4e1f6] bg-white p-4">
                <Charts rows={bondRows} title="Individual bond composition" />
              </div>
            </div>

            <DataTable
              rows={detailedView}
              formatCell={(c, v) => {
                if (v === null || v === undefined) return '—';
                if (c === 'amount_base_currency') {
                  return Number(v).toLocaleString(undefined, { maximumFractionDigits: 2 });
                }
                if (c === 'beta') return Number(v).toFixed(3);
                if (
                  typeof v === 'number' &&
                  ['weight', 'within_class_absolute_share', 'forecast_return', 'capm_return', 'expected_alpha'].includes(c)
                ) {
                  return `${(v * 100).toFixed(2)}%`;
                }
                return String(v);
              }}
            />

            <p className="text-xs text-[#607492]">
              Weights and amounts refer to the deployable portfolio. Emergency reserves are
              separate. Within-class shares use absolute exposure; signed weights retain long/short
              direction. Equity CAPM alpha is not automatically a suitable bond pricing model.
            </p>
            {r.rationale && <p className="text-sm text-[#102447]">{r.rationale}</p>}
          </div>
        )
      ) : (
        <div className="rounded-[9px] border border-[#cde0ff] bg-[#edf4ff] px-4 py-3 text-sm text-[#102447]">
          Download market data, estimate returns and run optimization to populate holdings. Missing
          cash-flow forecasts or data are reported by the model.
        </div>
      )}
    </div>
  );
};
