import React, { useState } from 'react';
import { Plus, Send, Trash2 } from 'lucide-react';
import { returnTargets } from '../lib/state';
import type {
  AssumptionProposal,
  ChatMessage,
  ClientState,
  GoalItem,
  ModelName,
  ModelResult,
} from '../models/types';
import { M, Var } from './MathText';
import { DataTable, Expander, MetricCard, PlainEnglishNote, ResultExpander } from './ResultExpander';

interface ClientPageProps {
  state: ClientState;
  updateState: (patch: Partial<ClientState>) => void;
  results: Record<string, ModelResult>;
  runModelAction: (moduleName: ModelName) => Promise<void>;
  runningModule: string | null;
  messages: ChatMessage[];
  proposals: AssumptionProposal[];
  applyProposal: (p: AssumptionProposal) => void;
  aiConfigured: boolean;
  aiEnabled: boolean;
  onSendChat: (prompt: string) => Promise<void>;
  chatBusy: boolean;
  chatError: string | null;
}

const INPUT_CLASS =
  'h-9 w-full rounded-[7px] border border-[var(--border-input)] bg-[var(--bg-input)] px-2.5 text-sm text-[var(--text-primary)] tabular-nums';

const PROPOSAL_LABELS: Record<string, string> = {
  age: 'Age',
  risk_aversion: 'Risk aversion (A)',
  wealth: 'Initial wealth',
  income: 'Annual gross income',
  horizon: 'Investment horizon (yrs)',
  retirement_age: 'Retirement age',
  currency: 'Base currency',
  reserve: 'Emergency cash reserve',
  esg: 'ESG strength',
  universe: 'Investment universe',
  allow_short: 'Allow short selling',
  preferences: 'Preferences & notes',
  expenses: 'Annual expenses',
  wage_growth: 'Wage growth (%)',
  expense_growth: 'Expense growth (%)',
  inheritance: 'Inheritance target',
  goals: 'Future goals',
  confidence: 'VaR / ES confidence',
  risk_days: 'Risk horizon (days)',
  max_var: 'Max VaR (%)',
  max_es: 'Max ES (%)',
  tickers: 'Reviewed stock tickers',
};

function formatProposalValue(key: string, val: unknown): string {
  if (val === null || val === undefined || val === '') return '—';
  if (key === 'allow_short') return val ? 'Allowed' : 'Disabled';
  if (key === 'confidence' && typeof val === 'number') return `${(val * 100).toFixed(1)}%`;
  if (key === 'goals' && Array.isArray(val)) {
    if (val.length === 0) return 'None';
    return val
      .map(
        (g: any) =>
          `${g.purpose || 'Goal'} (Yr ${g.year}: ${Number(g.amount).toLocaleString()})`
      )
      .join(', ');
  }
  if (typeof val === 'number') {
    if (['wage_growth', 'expense_growth', 'max_var', 'max_es'].includes(key)) {
      return `${val}%`;
    }
    return val.toLocaleString(undefined, { maximumFractionDigits: 2 });
  }
  return String(val);
}

export const ClientPage: React.FC<ClientPageProps> = ({
  state,
  updateState,
  results,
  runModelAction,
  runningModule,
  messages,
  proposals,
  applyProposal,
  aiConfigured,
  aiEnabled,
  onSendChat,
  chatBusy,
  chatError,
}) => {
  const [shareToAi, setShareToAi] = useState(false);
  const [promptInput, setPromptInput] = useState('');

  const targets = returnTargets(
    results.required_return,
    state.custom_return,
    state.desired_return_pct,
    results.return_risk
  );

  const addGoal = () => {
    const next: GoalItem = { purpose: '', year: 1, amount: 0 };
    updateState({ goals: [...state.goals, next] });
  };

  const updateGoal = (idx: number, patch: Partial<GoalItem>) => {
    const next = state.goals.map((g, i) => (i === idx ? { ...g, ...patch } : g));
    updateState({ goals: next });
  };

  const removeGoal = (idx: number) => {
    updateState({ goals: state.goals.filter((_, i) => i !== idx) });
  };

  const handleChatSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = promptInput.trim();
    if (!trimmed || chatBusy || !(aiConfigured && aiEnabled && shareToAi)) return;
    setPromptInput('');
    await onSendChat(trimmed);
  };

  const cashflows = results.cashflows;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-[1.9rem] font-extrabold tracking-tight text-[var(--text-heading)]">
          Client Profile &amp; AI
        </h1>
        <p className="text-sm text-[var(--text-muted)]">
          Define the client, discuss assumptions, and build the investment plan.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1.1fr_1fr]">
        {/* Left Column */}
        <div className="space-y-3">
          {/* Client profile card */}
          <div className="space-y-3 rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
            <h3 className="text-[1.12rem] font-bold text-[var(--text-primary)]">Client profile</h3>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                  Age
                </label>
                <input
                  type="number"
                  min={18}
                  max={100}
                  value={state.age}
                  onChange={(e) => updateState({ age: Number(e.target.value) })}
                  className={INPUT_CLASS}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                  Risk aversion · <Var sym="A" />
                </label>
                <input
                  type="number"
                  min={0.1}
                  max={30}
                  step={0.1}
                  value={state.risk_aversion}
                  onChange={(e) => updateState({ risk_aversion: Number(e.target.value) })}
                  className={INPUT_CLASS}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                  Initial wealth · including reserve
                </label>
                <input
                  type="number"
                  min={0}
                  step={1000}
                  value={state.wealth}
                  onChange={(e) => updateState({ wealth: Number(e.target.value) })}
                  className={INPUT_CLASS}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                  Annual gross income
                </label>
                <input
                  type="number"
                  min={0}
                  step={1000}
                  value={state.income}
                  onChange={(e) => updateState({ income: Number(e.target.value) })}
                  className={INPUT_CLASS}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                  Investment horizon · years
                </label>
                <input
                  type="number"
                  min={1}
                  max={70}
                  value={state.horizon}
                  onChange={(e) =>
                    updateState({ horizon: Math.max(1, Math.round(Number(e.target.value))) })
                  }
                  className={INPUT_CLASS}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                  Retirement age
                </label>
                <input
                  type="number"
                  min={18}
                  max={100}
                  value={state.retirement_age}
                  onChange={(e) => updateState({ retirement_age: Number(e.target.value) })}
                  className={INPUT_CLASS}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                  Base currency
                </label>
                <select
                  value={state.currency}
                  onChange={(e) => updateState({ currency: e.target.value as 'CAD' | 'USD' })}
                  className={INPUT_CLASS}
                >
                  <option value="CAD">CAD</option>
                  <option value="USD">USD</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                  Emergency cash reserve
                </label>
                <input
                  type="number"
                  min={0}
                  step={1000}
                  value={state.reserve}
                  onChange={(e) => updateState({ reserve: Number(e.target.value) })}
                  className={INPUT_CLASS}
                />
              </div>
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between text-xs font-semibold text-[var(--text-secondary)]">
                <span>ESG preference strength</span>
                <span className="tabular-nums text-[var(--text-accent)]">{state.esg}</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={state.esg}
                onChange={(e) => updateState({ esg: Number(e.target.value) })}
                className="w-full accent-[var(--accent-primary)]"
              />
            </div>

            <div>
              <div className="mb-1 text-xs font-semibold text-[var(--text-secondary)]">
                Investment universe
              </div>
              <div className="flex gap-4 text-sm text-[var(--text-primary)]">
                {(['US only', 'International'] as const).map((u) => (
                  <label key={u} className="flex cursor-pointer items-center gap-1.5">
                    <input
                      type="radio"
                      name="universe"
                      checked={state.universe === u}
                      onChange={() => updateState({ universe: u })}
                      className="accent-[var(--accent-primary)]"
                    />
                    <span>{u}</span>
                  </label>
                ))}
              </div>
            </div>

            <p className="text-xs text-[var(--text-muted)]">
              Annual nominal return in the base currency. The minimum is{' '}
              <M>
                max(<Var sym="r" sub="DCF" />, <Var sym="E" italic={false} />[<Var sym="R" sub="SPY" />])
              </M>
              . This is an expected-return target, not a guarantee.
            </p>

            <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-[var(--text-primary)]">
              <input
                type="checkbox"
                checked={state.allow_short}
                onChange={(e) => updateState({ allow_short: e.target.checked })}
                className="h-4 w-4 accent-[var(--accent-primary)]"
              />
              <span>Allow short selling</span>
            </label>

            <p className="text-xs text-[var(--text-muted)]">
              No borrowing. Long purchases and required short collateral must fit within available
              investable wealth. Short-sale proceeds cannot fund extra long positions.
            </p>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                Preferences, restrictions and qualitative needs
              </label>
              <textarea
                rows={3}
                value={state.preferences}
                onChange={(e) => updateState({ preferences: e.target.value })}
                className="w-full rounded-[7px] border border-[var(--border-input)] bg-[var(--bg-input)] p-2.5 text-sm text-[var(--text-primary)]"
              />
            </div>

            {state.reserve > state.wealth && (
              <div className="rounded-[9px] border border-red-300 dark:border-red-700/70 bg-red-50 dark:bg-red-950/50 px-3.5 py-2.5 text-xs font-medium text-red-800 dark:text-red-200">
                Emergency reserve exceeds initial wealth. Reconcile before running models.
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <MetricCard
                label="Emergency reserve"
                value={`${state.reserve.toLocaleString()} ${state.currency}`}
              />
              <MetricCard
                label="Available for investment"
                value={`${Math.max(0, state.wealth - state.reserve).toLocaleString()} ${state.currency}`}
              />
            </div>

            <PlainEnglishNote>
              This is your household snapshot. You set aside an untouchable rainy-day emergency
              fund first, see how much cash is left to invest, pick your timeline, and set how much
              bumpy market movement you are comfortable with (a higher risk aversion number means
              preferring steadier, calmer investments).
            </PlainEnglishNote>
          </div>

          {/* Cash-flow assumptions & future goals */}
          <Expander title="Cash-flow assumptions & future goals" defaultOpen={true}>
            <p className="text-xs text-[var(--text-muted)]">
              AI proposals are editable assumptions. Gross income needs an explicit
              disposable-income assumption; tax calculations are outside this app.
            </p>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                  Annual expenses
                </label>
                <input
                  type="number"
                  min={0}
                  step={1000}
                  value={state.expenses}
                  onChange={(e) => updateState({ expenses: Number(e.target.value) })}
                  className={INPUT_CLASS}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                  Annual wage growth · <M>%</M>
                </label>
                <input
                  type="number"
                  min={-20}
                  max={30}
                  step={0.5}
                  value={state.wage_growth}
                  onChange={(e) => updateState({ wage_growth: Number(e.target.value) })}
                  className={INPUT_CLASS}
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                Annual expense growth · <M>%</M>
              </label>
              <input
                type="number"
                min={-10}
                max={30}
                step={0.5}
                value={state.expense_growth}
                onChange={(e) => updateState({ expense_growth: Number(e.target.value) })}
                className={INPUT_CLASS}
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                Terminal portfolio wealth / inheritance target
              </label>
              <input
                type="number"
                min={0}
                step={1000}
                value={state.inheritance}
                onChange={(e) => updateState({ inheritance: Number(e.target.value) })}
                className={INPUT_CLASS}
              />
            </div>

            <p className="text-xs text-[var(--text-muted)]">
              Enter future goals as positive year-end withdrawals. Calculations deduct these once; AI
              forecasts exclude the same goal amounts.
            </p>

            {/* Editable goals table */}
            <div className="space-y-2">
              <div className="overflow-x-auto rounded-lg border border-[var(--border-hairline)]">
                <table className="min-w-full divide-y divide-[var(--border-hairline)] text-xs">
                  <thead className="bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
                    <tr>
                      <th className="px-2.5 py-2 text-left font-semibold">Purpose</th>
                      <th className="px-2.5 py-2 text-left font-semibold">Year</th>
                      <th className="px-2.5 py-2 text-left font-semibold">Goal withdrawal</th>
                      <th className="w-9 px-2 py-2" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-row)] bg-[var(--bg-surface)]">
                    {state.goals.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="px-3 py-2.5 text-center text-[var(--text-muted)]">
                          No future goals added yet.
                        </td>
                      </tr>
                    ) : (
                      state.goals.map((g, idx) => (
                        <tr key={idx}>
                          <td className="p-1.5">
                            <input
                              type="text"
                              value={g.purpose}
                              placeholder="e.g. Tuition"
                              onChange={(e) => updateGoal(idx, { purpose: e.target.value })}
                              className="h-8 w-full rounded border border-[var(--border-input)] bg-[var(--bg-input)] px-2 text-xs text-[var(--text-primary)]"
                            />
                          </td>
                          <td className="p-1.5">
                            <input
                              type="number"
                              min={1}
                              max={state.horizon}
                              step={1}
                              value={g.year}
                              onChange={(e) =>
                                updateGoal(idx, { year: Math.round(Number(e.target.value)) })
                              }
                              className="tabular-nums h-8 w-20 rounded border border-[var(--border-input)] bg-[var(--bg-input)] px-2 text-xs text-[var(--text-primary)]"
                            />
                          </td>
                          <td className="p-1.5">
                            <input
                              type="number"
                              min={0}
                              step={100}
                              value={g.amount}
                              onChange={(e) => updateGoal(idx, { amount: Number(e.target.value) })}
                              className="tabular-nums h-8 w-28 rounded border border-[var(--border-input)] bg-[var(--bg-input)] px-2 text-xs text-[var(--text-primary)]"
                            />
                          </td>
                          <td className="p-1.5 text-center">
                            <button
                              type="button"
                              onClick={() => removeGoal(idx)}
                              className="rounded p-1 text-[var(--text-muted)] hover:bg-red-50 dark:hover:bg-red-950/40 hover:text-red-600"
                              title="Delete goal"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
              <button
                type="button"
                onClick={addGoal}
                className="inline-flex items-center gap-1 rounded-[7px] border border-[var(--border-button)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs font-semibold text-[var(--text-accent)] hover:bg-[var(--bg-hover)]"
              >
                <Plus className="h-3.5 w-3.5" /> Add goal row
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 pt-1">
              <button
                type="button"
                disabled={runningModule !== null}
                onClick={() => runModelAction('cashflows')}
                className="min-h-[37px] rounded-[8px] border border-[var(--border-button)] bg-[var(--bg-surface)] px-3 py-1.5 text-sm font-semibold text-[var(--text-accent)] hover:bg-[var(--bg-hover)] disabled:opacity-50"
              >
                {runningModule === 'cashflows' ? 'Running…' : 'Build cash-flow schedule'}
              </button>
              <button
                type="button"
                disabled={runningModule !== null}
                onClick={() => runModelAction('required_return')}
                className="min-h-[37px] rounded-[8px] border border-[var(--accent-primary)] bg-[var(--accent-primary)] px-3 py-1.5 text-sm font-semibold text-[var(--text-on-accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50"
              >
                {runningModule === 'required_return' ? 'Calculating…' : 'Find required return'}
              </button>
            </div>

            <ResultExpander moduleName="cashflows" result={results.cashflows} />
            <ResultExpander moduleName="required_return" result={results.required_return} />

            {cashflows?.status === 'ok' && Array.isArray(cashflows.schedule) && (
              <div className="space-y-1.5">
                <DataTable
                  rows={cashflows.schedule}
                  formatCell={(c, v) =>
                    c === 'year'
                      ? String(v)
                      : typeof v === 'number'
                      ? v.toLocaleString(undefined, { maximumFractionDigits: 2 })
                      : String(v ?? '—')
                  }
                />
                {cashflows.assumptions && (
                  <p className="text-xs text-[var(--text-muted)]">{cashflows.assumptions}</p>
                )}
              </div>
            )}

            <div className="grid grid-cols-3 gap-2.5 pt-1">
              <MetricCard
                label="Calculated required return"
                value={
                  targets.required_return === null
                    ? 'Pending'
                    : `${(targets.required_return * 100).toFixed(2)}%`
                }
              />
              <MetricCard
                label="Forecast SPY return"
                value={
                  targets.benchmark_expected_return === null
                    ? 'Pending'
                    : `${(targets.benchmark_expected_return * 100).toFixed(2)}%`
                }
              />
              <MetricCard
                label="Minimum expected return"
                value={
                  targets.minimum_expected_return === null
                    ? 'Pending models'
                    : `${(targets.minimum_expected_return * 100).toFixed(2)}%`
                }
              />
            </div>
            <p className="text-xs text-[var(--text-muted)]">
              The SPY expected-return benchmark must be calculated in the same base currency before
              the minimum is available.
            </p>

            <PlainEnglishNote>
              This maps the money coming in and going out over the years—your paychecks, everyday
              bills, big milestones like tuition or a home, and what you hope to leave behind. Clicking
              “Find required return” works backward to find the minimum yearly growth rate your
              investments need to earn so your money lasts.
            </PlainEnglishNote>
          </Expander>

          {/* Risk preferences */}
          <Expander title="Risk preferences" defaultOpen={false}>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                VaR / ES confidence · <M>1 − <Var sym="α" /></M>
              </label>
              <select
                value={state.confidence}
                onChange={(e) => updateState({ confidence: Number(e.target.value) })}
                className={INPUT_CLASS}
              >
                <option value={0.95}>95.0%</option>
                <option value={0.975}>97.5%</option>
                <option value={0.99}>99.0%</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                Risk horizon · trading days (<Var sym="T" />)
              </label>
              <input
                type="number"
                min={1}
                max={252}
                value={state.risk_days}
                onChange={(e) =>
                  updateState({ risk_days: Math.max(1, Math.round(Number(e.target.value))) })
                }
                className={INPUT_CLASS}
              />
            </div>
            <div>
              <div className="mb-1 flex items-center justify-between text-xs font-semibold text-[var(--text-secondary)]">
                <span>
                  Maximum acceptable <Var sym="VaR" italic={false} /> · % of investable portfolio
                </span>
                <span className="tabular-nums text-[var(--text-accent)]">
                  {state.max_var.toFixed(1)}%
                </span>
              </div>
              <input
                type="range"
                min={0.1}
                max={50}
                step={0.1}
                value={state.max_var}
                onChange={(e) => updateState({ max_var: Number(e.target.value) })}
                className="w-full accent-[var(--accent-primary)]"
              />
            </div>
            <div>
              <div className="mb-1 flex items-center justify-between text-xs font-semibold text-[var(--text-secondary)]">
                <span>
                  Maximum acceptable <Var sym="ES" italic={false} /> · % of investable portfolio
                </span>
                <span className="tabular-nums text-[var(--text-accent)]">
                  {state.max_es.toFixed(1)}%
                </span>
              </div>
              <input
                type="range"
                min={0.1}
                max={75}
                step={0.1}
                value={state.max_es}
                onChange={(e) => updateState({ max_es: Number(e.target.value) })}
                className="w-full accent-[var(--accent-primary)]"
              />
            </div>

            <PlainEnglishNote>
              Think of these sliders as your financial seatbelts. You decide how big a temporary drop
              you could stomach during a rough stretch: VaR is the worst dip you&apos;d expect in a
              typical bad period, while ES (Expected Shortfall) is the average loss if one of those
              rare worst-case crashes actually happens.
            </PlainEnglishNote>
          </Expander>
        </div>

        {/* Right Column: Universal AI */}
        <div>
          <div className="space-y-3 rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
            <h3 className="text-[1.12rem] font-bold text-[var(--text-primary)]">Universal AI</h3>
            <p className="text-xs text-[var(--text-muted)]">
              Share your situation—the assistant will ask tailored follow-up questions and help
              adjust any profile, cash-flow, goal, or risk setting.
            </p>

            {!(aiConfigured && aiEnabled) && (
              <div className="rounded-[9px] border border-[var(--border-info)] bg-[var(--bg-info)] px-3.5 py-2.5 text-xs text-[var(--text-primary)]">
                Open “Connect AI” in the sidebar and enter your Gemini API key. A server-side key in
                environment settings also works.
              </div>
            )}

            <div className="h-[390px] space-y-2.5 overflow-y-auto rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3">
              {messages.length === 0 ? (
                <div className="flex h-full items-center justify-center px-4 text-center text-xs text-[var(--text-muted)]">
                  Tell Universal about your age, savings, income, family goals, or comfort with
                  market swings. It will ask focused follow-up questions and propose settings you
                  can apply in one click.
                </div>
              ) : (
                messages.map((m, idx) => (
                  <div
                    key={idx}
                    className={`rounded-[10px] px-3.5 py-2.5 text-sm whitespace-pre-wrap ${
                      m.role === 'user'
                        ? 'ml-6 bg-[var(--accent-soft)] text-[var(--text-primary)]'
                        : 'mr-6 border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                    }`}
                  >
                    <div className="mb-0.5 text-[11px] font-bold tracking-wide text-[var(--text-muted)]">
                      {m.role === 'user' ? 'Client' : 'Universal'}
                    </div>
                    {m.content}
                  </div>
                ))
              )}
              {chatBusy && (
                <div className="mr-6 rounded-[10px] bg-[var(--bg-subtle)] px-3.5 py-2.5 text-xs text-[var(--text-muted)]">
                  Reviewing the plan…
                </div>
              )}
            </div>

            {proposals.map((p, idx) => {
              const entries = Object.entries(p.values ?? {}).filter(
                ([, val]) => val !== undefined
              );
              return (
                <div
                  key={idx}
                  className="space-y-2.5 rounded-[10px] border border-[var(--border-button)] bg-[var(--bg-subtle)] p-3"
                >
                  <div className="text-xs font-bold text-[var(--text-primary)]">
                    Proposed Client Page updates
                  </div>
                  {p.rationale && (
                    <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                      {p.rationale}
                    </p>
                  )}
                  <div className="overflow-x-auto rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
                    <table className="min-w-full divide-y divide-[var(--border-hairline)] text-left text-xs">
                      <thead className="bg-[var(--bg-subtle)] text-[var(--text-muted)]">
                        <tr>
                          <th className="px-2.5 py-1.5 font-semibold">Setting</th>
                          <th className="px-2.5 py-1.5 font-semibold">Current</th>
                          <th className="px-2.5 py-1.5 font-semibold">Proposed</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-row)]">
                        {entries.map(([k, val]) => (
                          <tr key={k}>
                            <td className="px-2.5 py-1.5 font-medium text-[var(--text-secondary)]">
                              {PROPOSAL_LABELS[k] ?? k}
                            </td>
                            <td className="tabular-nums px-2.5 py-1.5 text-[var(--text-muted)]">
                              {formatProposalValue(k, (state as any)[k])}
                            </td>
                            <td className="tabular-nums px-2.5 py-1.5 font-semibold text-[var(--text-accent)]">
                              {formatProposalValue(k, val)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <button
                    type="button"
                    onClick={() => applyProposal(p)}
                    className="min-h-[34px] rounded-[8px] border border-[var(--accent-primary)] bg-[var(--accent-primary)] px-3 py-1 text-xs font-semibold text-[var(--text-on-accent)] hover:bg-[var(--accent-hover)]"
                  >
                    Apply proposed settings
                  </button>
                </div>
              );
            })}

            {chatError && (
              <div className="rounded-[9px] border border-red-300 dark:border-red-700/70 bg-red-50 dark:bg-red-950/50 px-3 py-2 text-xs text-red-800 dark:text-red-200">
                {chatError}
              </div>
            )}

            <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-[var(--text-secondary)]">
              <input
                type="checkbox"
                checked={shareToAi}
                onChange={(e) => setShareToAi(e.target.checked)}
                className="h-4 w-4 accent-[var(--accent-primary)]"
              />
              <span>Send this client profile and results to Gemini when chatting</span>
            </label>

            <form onSubmit={handleChatSubmit} className="flex items-center gap-2">
              <input
                type="text"
                value={promptInput}
                onChange={(e) => setPromptInput(e.target.value)}
                disabled={!(aiConfigured && aiEnabled && shareToAi) || chatBusy}
                placeholder="Tell Universal about the client…"
                className="h-10 flex-1 rounded-[9px] border border-[var(--border-input)] bg-[var(--bg-input)] px-3 text-sm text-[var(--text-primary)] disabled:bg-[var(--bg-subtle)] disabled:text-[var(--text-muted)]"
              />
              <button
                type="submit"
                disabled={
                  !(aiConfigured && aiEnabled && shareToAi) || chatBusy || !promptInput.trim()
                }
                className="inline-flex h-10 items-center justify-center rounded-[9px] bg-[var(--accent-primary)] px-3.5 text-[var(--text-on-accent)] hover:bg-[var(--accent-hover)] disabled:opacity-40"
              >
                <Send className="h-4 w-4" />
              </button>
            </form>

            <p className="text-xs text-[var(--text-muted)]">
              AI suggests assumptions and assets. Installed financial models calculate results.
            </p>

            <PlainEnglishNote>
              Instead of guessing financial numbers yourself, you can chat here in everyday language
              about your family plans, timeline, and comfort level. The assistant suggests starter
              settings for you to review—nothing in your plan changes unless you click Apply.
            </PlainEnglishNote>
          </div>
        </div>
      </div>
    </div>
  );
};
