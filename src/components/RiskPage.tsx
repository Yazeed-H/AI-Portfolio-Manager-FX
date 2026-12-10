import React from 'react';
import type { ClientState, ModelName, ModelResult } from '../models/types';
import { DataTable, MetricCard, ResultExpander } from './ResultExpander';

interface RiskPageProps {
  state: ClientState;
  updateState: (patch: Partial<ClientState>) => void;
  results: Record<string, ModelResult>;
  runModelAction: (moduleName: ModelName) => Promise<void>;
  runningModule: string | null;
}

export const RiskPage: React.FC<RiskPageProps> = ({
  state,
  updateState,
  results,
  runModelAction,
  runningModule,
}) => {
  const risk = results.risk_metrics ?? {};
  const reb = results.rebalancing ?? {};
  const stress = results.stress_test ?? {};
  const checks = reb.risk_after_rebalancing?.checks;
  const comparison = reb.comparison || stress.comparison;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-[1.9rem] font-extrabold tracking-tight text-[#0b2148]">
          Risk, Shocks &amp; Rebalancing
        </h1>
        <p className="text-sm text-[#607492]">
          Assess losses, simulate shocks, and review portfolio adjustments.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Left column */}
        <div className="space-y-4 rounded-[12px] border border-[#d4e1f6] bg-white p-4">
          <div className="space-y-3">
            <h3 className="text-[1.12rem] font-bold text-[#102447]">Portfolio risk</h3>
            <button
              type="button"
              disabled={runningModule !== null}
              onClick={() => runModelAction('risk_metrics')}
              className="min-h-[37px] rounded-[8px] border border-[#b7ccef] bg-white px-3.5 py-1.5 text-sm font-semibold text-[#075dff] hover:bg-[#f5f8ff] disabled:opacity-50"
            >
              {runningModule === 'risk_metrics'
                ? 'Calculating…'
                : 'Calculate volatility, VaR & ES'}
            </button>

            <div className="grid grid-cols-3 gap-2.5">
              <MetricCard label="Annual volatility" value={risk.volatility_display ?? '—'} />
              <MetricCard label="VaR" value={risk.var_display ?? '—'} />
              <MetricCard label="ES" value={risk.es_display ?? '—'} />
            </div>

            <p className="text-xs text-[#607492]">
              {(state.confidence * 100).toFixed(1)}% confidence · {state.risk_days} trading days
            </p>

            {risk.status === 'ok' && (
              <div className="space-y-1 text-sm text-[#102447]">
                <p className="text-xs text-[#607492]">
                  {risk.portfolio_basis ?? ''} · {risk.currency}{' '}
                  {Number(risk.portfolio_value).toLocaleString(undefined, {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                </p>
                <p>
                  VaR:{' '}
                  {Number(risk.var_amount).toLocaleString(undefined, {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}{' '}
                  {risk.currency} · ES:{' '}
                  {Number(risk.es_amount).toLocaleString(undefined, {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}{' '}
                  {risk.currency}
                </p>
              </div>
            )}

            <ResultExpander moduleName="risk_metrics" result={results.risk_metrics} />
          </div>

          <hr className="border-[#d4e1f6]" />

          <div className="space-y-3">
            <h3 className="text-[1.12rem] font-bold text-[#102447]">Shock scenario</h3>

            <div>
              <div className="mb-1 flex items-center justify-between text-xs font-semibold text-[#183257]">
                <span>Equity return shock · %</span>
                <span className="text-[#075dff]">{state.eq_shock.toFixed(1)}%</span>
              </div>
              <input
                type="range"
                min={-80}
                max={50}
                step={0.5}
                value={state.eq_shock}
                onChange={(e) => updateState({ eq_shock: Number(e.target.value) })}
                className="w-full accent-[#075dff]"
              />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between text-xs font-semibold text-[#183257]">
                <span>Bond yield change · basis points</span>
                <span className="text-[#075dff]">{state.yield_shock} bps</span>
              </div>
              <input
                type="range"
                min={-500}
                max={500}
                step={5}
                value={state.yield_shock}
                onChange={(e) => updateState({ yield_shock: Number(e.target.value) })}
                className="w-full accent-[#075dff]"
              />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between text-xs font-semibold text-[#183257]">
                <span>FX return shock (USD vs CAD) · %</span>
                <span className="text-[#075dff]">
                  {state.fx_shock >= 0 ? `+${state.fx_shock.toFixed(1)}%` : `${state.fx_shock.toFixed(1)}%`}
                </span>
              </div>
              <input
                type="range"
                min={-30}
                max={30}
                step={0.5}
                value={state.fx_shock}
                onChange={(e) => updateState({ fx_shock: Number(e.target.value) })}
                className="w-full accent-[#075dff]"
              />
            </div>

            <p className="text-xs text-[#607492]">
              Foreign-currency holdings compound exact local and unhedged FX shocks:{' '}
              <span className="font-mono">
                (1 + R_local)(1 + (1 − {state.hedge_ratio.toFixed(0)}%)·R_FX) − 1
              </span>
              . Bond local returns use the duration approximation. Adjust the FX forward hedge
              ratio in International Finance.
            </p>

            <button
              type="button"
              disabled={runningModule !== null}
              onClick={() => runModelAction('stress_test')}
              className="min-h-[37px] rounded-[8px] border border-[#075dff] bg-[#075dff] px-3.5 py-1.5 text-sm font-semibold text-white hover:bg-[#004bdb] disabled:opacity-50"
            >
              {runningModule === 'stress_test' ? 'Simulating…' : 'Simulate shock'}
            </button>

            <ResultExpander moduleName="stress_test" result={results.stress_test} />
          </div>
        </div>

        {/* Right column */}
        <div className="space-y-4 rounded-[12px] border border-[#d4e1f6] bg-white p-4">
          <div className="space-y-3">
            <h3 className="text-[1.12rem] font-bold text-[#102447]">Rebalancing settings</h3>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#183257]">
                Rebalancing frequency
              </label>
              <select
                value={state.frequency}
                onChange={(e) =>
                  updateState({
                    frequency: e.target.value as ClientState['frequency'],
                  })
                }
                className="h-9 w-full rounded-[7px] border border-[#d1dcef] bg-white px-2.5 text-sm text-[#193454]"
              >
                {['Monthly', 'Quarterly', 'Semiannual', 'Annual', 'Trigger only'].map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
            </div>

            <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-[#102447]">
              <input
                type="checkbox"
                checked={state.after_shock}
                onChange={(e) => updateState({ after_shock: e.target.checked })}
                className="h-4 w-4 accent-[#075dff]"
              />
              <span>Review rebalancing after shock</span>
            </label>

            <p className="text-xs text-[#607492]">
              A review may conclude HOLD. Simulation only; no automatic trading or background
              scheduler.
            </p>

            <button
              type="button"
              disabled={runningModule !== null}
              onClick={() => runModelAction('rebalancing')}
              className="min-h-[37px] rounded-[8px] border border-[#075dff] bg-[#075dff] px-3.5 py-1.5 text-sm font-semibold text-white hover:bg-[#004bdb] disabled:opacity-50"
            >
              {runningModule === 'rebalancing' ? 'Reviewing…' : 'Review rebalance'}
            </button>

            {Array.isArray(reb.trades) && reb.trades.length > 0 ? (
              <DataTable
                rows={reb.trades}
                formatCell={(c, v) => {
                  if (c === 'target_weight' && typeof v === 'number') {
                    return `${(v * 100).toFixed(2)}%`;
                  }
                  if (typeof v === 'number') {
                    return v.toLocaleString(undefined, {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    });
                  }
                  return String(v ?? '—');
                }}
              />
            ) : reb.status === 'infeasible' ? (
              <div className="rounded-[9px] border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-900">
                {reb.message ?? 'The proposed rebalance failed its checks.'}
              </div>
            ) : (
              <div className="rounded-[9px] border border-[#cde0ff] bg-[#edf4ff] px-3.5 py-2.5 text-xs text-[#102447]">
                Run optimization and a shock scenario before reviewing the proposed trades.
              </div>
            )}

            {checks && (
              <div className="space-y-2">
                <DataTable
                  rows={Object.entries(checks).map(([name, passed]) => ({
                    check: name.replace(/_/g, ' '),
                    passed,
                  }))}
                />
                {reb.post_rebalancing_checks_passed && (
                  <div className="rounded-[9px] border border-emerald-300 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-900">
                    Proposed post-rebalancing portfolio passed all checks. No trades executed.
                  </div>
                )}
              </div>
            )}

            <ResultExpander moduleName="rebalancing" result={results.rebalancing} />
          </div>

          <hr className="border-[#d4e1f6]" />

          <div className="space-y-3">
            <h3 className="text-[1.12rem] font-bold text-[#102447]">Before / after comparison</h3>
            {Array.isArray(comparison) && comparison.length > 0 ? (
              <DataTable
                rows={comparison}
                formatCell={(c, v) => {
                  if (v === null || v === undefined) return '—';
                  if (typeof v === 'boolean') return v ? 'True' : 'False';
                  if (
                    typeof v === 'number' &&
                    ['portfolio_return', 'expected_return', 'annual_volatility', 'var', 'es'].includes(c)
                  ) {
                    return `${(v * 100).toFixed(2)}%`;
                  }
                  if (typeof v === 'number') {
                    return v.toLocaleString(undefined, {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    });
                  }
                  return String(v);
                }}
              />
            ) : (
              <div className="rounded-[9px] border border-[#cde0ff] bg-[#edf4ff] px-3.5 py-2.5 text-xs text-[#102447]">
                Portfolio value, funding status and risk changes will appear after a connected stress
                test.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
