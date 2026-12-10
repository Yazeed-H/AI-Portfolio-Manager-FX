import React from 'react';
import type { ClientState, ModelName, ModelResult } from '../models/types';
import { M, Var } from './MathText';
import { DataTable, MetricCard, PlainEnglishNote, ResultExpander } from './ResultExpander';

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
        <h1 className="text-[1.9rem] font-extrabold tracking-tight text-[var(--text-heading)]">
          Risk, Shocks &amp; Rebalancing
        </h1>
        <p className="text-sm text-[var(--text-muted)]">
          Assess losses, simulate shocks, and review portfolio adjustments.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Left column */}
        <div className="space-y-4 rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
          <div className="space-y-3">
            <h3 className="text-[1.12rem] font-bold text-[var(--text-primary)]">Portfolio risk</h3>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={runningModule !== null}
                onClick={() => runModelAction('risk_metrics')}
                className="min-h-[37px] rounded-[8px] border border-[var(--border-button)] bg-[var(--bg-surface)] px-3.5 py-1.5 text-xs font-semibold text-[var(--text-accent)] hover:bg-[var(--bg-hover)] disabled:opacity-50"
              >
                {runningModule === 'risk_metrics'
                  ? 'Auto-calculating volatility, VaR & ES…'
                  : risk.status === 'ok'
                  ? 'Volatility, VaR & ES · Auto (Recalculate)'
                  : 'Volatility, VaR & ES · Auto'}
              </button>
              <span className="text-[11px] text-[var(--text-muted)]">
                Updates automatically after optimization or risk limit changes.
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <MetricCard
                label={
                  <>
                    Annual volatility (<Var sym="σ" sub="p" />)
                  </>
                }
                value={risk.volatility_display ?? '—'}
              />
              <MetricCard
                label={
                  <>
                    <Var sym="VaR" italic={false} sub={`${(state.confidence * 100).toFixed(0)}%`} />{' '}
                    ({risk.currency ?? state.currency})
                  </>
                }
                value={
                  risk.status === 'ok' && typeof risk.var_amount === 'number'
                    ? Number(risk.var_amount).toLocaleString(undefined, {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })
                    : '—'
                }
              />
              <MetricCard
                label={
                  <>
                    <Var sym="ES" italic={false} sub={`${(state.confidence * 100).toFixed(0)}%`} />{' '}
                    ({risk.currency ?? state.currency})
                  </>
                }
                value={
                  risk.status === 'ok' && typeof risk.es_amount === 'number'
                    ? Number(risk.es_amount).toLocaleString(undefined, {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })
                    : '—'
                }
              />
            </div>

            <p className="tabular-nums text-xs text-[var(--text-muted)]">
              {(state.confidence * 100).toFixed(1)}% confidence · {state.risk_days}{' '}
              {state.risk_days === 1 ? 'trading day' : 'trading days'}
            </p>

            {risk.status === 'ok' && (
              <div className="tabular-nums space-y-1 text-sm text-[var(--text-primary)]">
                <p className="text-xs text-[var(--text-muted)]">
                  {risk.portfolio_basis ?? ''} · {risk.currency}{' '}
                  {Number(risk.portfolio_value).toLocaleString(undefined, {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                </p>
                <p>
                  <Var sym="VaR" italic={false} />:{' '}
                  {Number(risk.var_amount).toLocaleString(undefined, {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}{' '}
                  {risk.currency} ({risk.var_display ?? '—'}) · <Var sym="ES" italic={false} />:{' '}
                  {Number(risk.es_amount).toLocaleString(undefined, {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}{' '}
                  {risk.currency} ({risk.es_display ?? '—'})
                </p>
              </div>
            )}

            <ResultExpander moduleName="risk_metrics" result={results.risk_metrics} />
            <PlainEnglishNote>
              Annual volatility is how bouncy your investments are in a typical year. VaR (Value at
              Risk) estimates the biggest dollar drop during an unusually bad stretch (e.g., 95%
              confidence means only 1 in 20 periods is worse), while ES (Expected Shortfall) shows
              the average loss if one of those rare worst-case drops actually occurs.
            </PlainEnglishNote>
          </div>

          <hr className="border-[var(--border-hairline)]" />

          <div className="space-y-3">
            <h3 className="text-[1.12rem] font-bold text-[var(--text-primary)]">Shock scenario</h3>

            <div>
              <div className="mb-1 flex items-center justify-between text-xs font-semibold text-[var(--text-secondary)]">
                <span>
                  Equity return shock · <Var sym="R" sub="eq" />
                </span>
                <span className="tabular-nums text-[var(--text-accent)]">
                  {state.eq_shock.toFixed(1)}%
                </span>
              </div>
              <input
                type="range"
                min={-80}
                max={50}
                step={0.5}
                value={state.eq_shock}
                onChange={(e) => updateState({ eq_shock: Number(e.target.value) })}
                className="w-full accent-[var(--accent-primary)]"
              />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between text-xs font-semibold text-[var(--text-secondary)]">
                <span>
                  Bond yield change · <M>Δ<Var sym="y" /></M> (bps)
                </span>
                <span className="tabular-nums text-[var(--text-accent)]">
                  {state.yield_shock} bps
                </span>
              </div>
              <input
                type="range"
                min={-500}
                max={500}
                step={5}
                value={state.yield_shock}
                onChange={(e) => updateState({ yield_shock: Number(e.target.value) })}
                className="w-full accent-[var(--accent-primary)]"
              />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between text-xs font-semibold text-[var(--text-secondary)]">
                <span>
                  FX return shock (USD vs CAD) · <Var sym="R" sub="FX" />
                </span>
                <span className="tabular-nums text-[var(--text-accent)]">
                  {state.fx_shock >= 0
                    ? `+${state.fx_shock.toFixed(1)}%`
                    : `${state.fx_shock.toFixed(1)}%`}
                </span>
              </div>
              <input
                type="range"
                min={-30}
                max={30}
                step={0.5}
                value={state.fx_shock}
                onChange={(e) => updateState({ fx_shock: Number(e.target.value) })}
                className="w-full accent-[var(--accent-primary)]"
              />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between text-xs font-semibold text-[var(--text-secondary)]">
                <span>
                  Gold / commodity return shock · <Var sym="R" sub="cmdty" />
                </span>
                <span className="tabular-nums text-[var(--text-accent)]">
                  {(state.commodity_shock ?? 0) >= 0
                    ? `+${(state.commodity_shock ?? 0).toFixed(1)}%`
                    : `${(state.commodity_shock ?? 0).toFixed(1)}%`}
                </span>
              </div>
              <input
                type="range"
                min={-50}
                max={50}
                step={0.5}
                value={state.commodity_shock ?? 0}
                onChange={(e) => updateState({ commodity_shock: Number(e.target.value) })}
                className="w-full accent-[var(--accent-primary)]"
              />
            </div>

            <div className="rounded-[9px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3.5 py-2.5 text-xs text-[var(--text-secondary)]">
              <div>
                Foreign-currency holdings compound exact local and unhedged FX shocks:
              </div>
              <div className="mt-1 text-sm text-[var(--text-primary)]">
                <M>
                  <Var sym="R" sub="base" /> = (1 + <Var sym="R" sub="local" />)(1 + (1 −{' '}
                  <Var sym="h" />)<Var sym="R" sub="FX" />) − 1
                </M>
                <span className="ml-2 text-xs text-[var(--text-muted)] tabular-nums">
                  (<Var sym="h" /> = {state.hedge_ratio.toFixed(0)}%)
                </span>
              </div>
              <div className="mt-1 text-[11px] text-[var(--text-muted)]">
                Bond local returns use the duration approximation. Adjust the FX forward hedge ratio{' '}
                <Var sym="h" /> in International Finance.
              </div>
            </div>

            <button
              type="button"
              disabled={runningModule !== null}
              onClick={() => runModelAction('stress_test')}
              className="min-h-[37px] rounded-[8px] border border-[var(--accent-primary)] bg-[var(--accent-primary)] px-3.5 py-1.5 text-sm font-semibold text-[var(--text-on-accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50"
            >
              {runningModule === 'stress_test' ? 'Simulating…' : 'Simulate shock'}
            </button>

            <ResultExpander moduleName="stress_test" result={results.stress_test} />
            <PlainEnglishNote>
              Think of this as a fire drill for your savings. Use the sliders to see what happens
              tomorrow if stocks plunge, interest rates jump (which pushes bond prices down), gold or
              commodities rally or fall, or the US dollar swings—and how your currency hedge changes
              the final impact.
            </PlainEnglishNote>
          </div>
        </div>

        {/* Right column */}
        <div className="space-y-4 rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
          <div className="space-y-3">
            <h3 className="text-[1.12rem] font-bold text-[var(--text-primary)]">
              Rebalancing settings
            </h3>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                Rebalancing frequency
              </label>
              <select
                value={state.frequency}
                onChange={(e) =>
                  updateState({
                    frequency: e.target.value as ClientState['frequency'],
                  })
                }
                className="h-9 w-full rounded-[7px] border border-[var(--border-input)] bg-[var(--bg-input)] px-2.5 text-sm text-[var(--text-primary)]"
              >
                {['Monthly', 'Quarterly', 'Semiannual', 'Annual', 'Trigger only'].map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
            </div>

            <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-[var(--text-primary)]">
              <input
                type="checkbox"
                checked={state.after_shock}
                onChange={(e) => updateState({ after_shock: e.target.checked })}
                className="h-4 w-4 accent-[var(--accent-primary)]"
              />
              <span>Review rebalancing after shock</span>
            </label>

            <p className="text-xs text-[var(--text-muted)]">
              A review may conclude HOLD. Simulation only; no automatic trading or background
              scheduler.
            </p>

            <button
              type="button"
              disabled={runningModule !== null}
              onClick={() => runModelAction('rebalancing')}
              className="min-h-[37px] rounded-[8px] border border-[var(--accent-primary)] bg-[var(--accent-primary)] px-3.5 py-1.5 text-sm font-semibold text-[var(--text-on-accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50"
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
              <div className="rounded-[9px] border border-amber-300 dark:border-amber-700/70 bg-amber-50 dark:bg-amber-950/50 px-3.5 py-2.5 text-xs font-medium text-amber-900 dark:text-amber-200">
                {reb.message ?? 'The proposed rebalance failed its checks.'}
              </div>
            ) : (
              <div className="rounded-[9px] border border-[var(--border-info)] bg-[var(--bg-info)] px-3.5 py-2.5 text-xs text-[var(--text-primary)]">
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
                  <div className="rounded-[9px] border border-emerald-300 dark:border-emerald-700/70 bg-emerald-50 dark:bg-emerald-950/50 px-3.5 py-2.5 text-xs font-medium text-emerald-900 dark:text-emerald-200">
                    Proposed post-rebalancing portfolio passed all checks. No trades executed.
                  </div>
                )}
              </div>
            )}

            <ResultExpander moduleName="rebalancing" result={results.rebalancing} />
            <PlainEnglishNote>
              After a big market move, your careful mix of stocks and bonds can drift off course.
              Rebalancing is like steering back into your lane—buying a bit of what dipped on sale
              and trimming what grew too large—so your portfolio stays within your safety limits.
              This only previews the trades; nothing is bought or sold automatically.
            </PlainEnglishNote>
          </div>

          <hr className="border-[var(--border-hairline)]" />

          <div className="space-y-3">
            <h3 className="text-[1.12rem] font-bold text-[var(--text-primary)]">
              Before / after comparison
            </h3>
            {Array.isArray(comparison) && comparison.length > 0 ? (
              <DataTable
                rows={comparison}
                formatHeader={(c) => {
                  if (c === 'annual_volatility') return <>Volatility (<Var sym="σ" />)</>;
                  if (c === 'var') return <Var sym="VaR" italic={false} />;
                  if (c === 'es') return <Var sym="ES" italic={false} />;
                  return c.replace(/_/g, ' ');
                }}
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
              <div className="rounded-[9px] border border-[var(--border-info)] bg-[var(--bg-info)] px-3.5 py-2.5 text-xs text-[var(--text-primary)]">
                Portfolio value, funding status and risk changes will appear after a connected stress
                test.
              </div>
            )}
            <PlainEnglishNote>
              This scorecard compares your savings before the simulated crash, right after the
              crash hits, and after rebalancing—showing at a glance whether your plan still meets
              your financial goals and stays inside your comfort limits.
            </PlainEnglishNote>
          </div>
        </div>
      </div>
    </div>
  );
};
