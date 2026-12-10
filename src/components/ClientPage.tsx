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
import { DataTable, Expander, MetricCard, ResultExpander } from './ResultExpander';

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
        <h1 className="text-[1.9rem] font-extrabold tracking-tight text-[#0b2148]">
          Client Profile &amp; AI
        </h1>
        <p className="text-sm text-[#607492]">
          Define the client, discuss assumptions, and build the investment plan.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1.1fr_1fr]">
        {/* Left Column */}
        <div className="space-y-3">
          {/* Client profile card */}
          <div className="space-y-3 rounded-[12px] border border-[#d4e1f6] bg-white p-4">
            <h3 className="text-[1.12rem] font-bold text-[#102447]">Client profile</h3>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#183257]">Age</label>
                <input
                  type="number"
                  min={18}
                  max={100}
                  value={state.age}
                  onChange={(e) => updateState({ age: Number(e.target.value) })}
                  className="h-9 w-full rounded-[7px] border border-[#d1dcef] px-2.5 text-sm text-[#193454]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#183257]">
                  Risk aversion · A
                </label>
                <input
                  type="number"
                  min={0.1}
                  max={30}
                  step={0.1}
                  value={state.risk_aversion}
                  onChange={(e) => updateState({ risk_aversion: Number(e.target.value) })}
                  className="h-9 w-full rounded-[7px] border border-[#d1dcef] px-2.5 text-sm text-[#193454]"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#183257]">
                  Initial wealth · including reserve
                </label>
                <input
                  type="number"
                  min={0}
                  step={1000}
                  value={state.wealth}
                  onChange={(e) => updateState({ wealth: Number(e.target.value) })}
                  className="h-9 w-full rounded-[7px] border border-[#d1dcef] px-2.5 text-sm text-[#193454]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#183257]">
                  Annual gross income
                </label>
                <input
                  type="number"
                  min={0}
                  step={1000}
                  value={state.income}
                  onChange={(e) => updateState({ income: Number(e.target.value) })}
                  className="h-9 w-full rounded-[7px] border border-[#d1dcef] px-2.5 text-sm text-[#193454]"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#183257]">
                  Investment horizon · years
                </label>
                <input
                  type="number"
                  min={1}
                  max={70}
                  value={state.horizon}
                  onChange={(e) => updateState({ horizon: Math.max(1, Math.round(Number(e.target.value))) })}
                  className="h-9 w-full rounded-[7px] border border-[#d1dcef] px-2.5 text-sm text-[#193454]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#183257]">
                  Retirement age
                </label>
                <input
                  type="number"
                  min={18}
                  max={100}
                  value={state.retirement_age}
                  onChange={(e) => updateState({ retirement_age: Number(e.target.value) })}
                  className="h-9 w-full rounded-[7px] border border-[#d1dcef] px-2.5 text-sm text-[#193454]"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#183257]">
                  Base currency
                </label>
                <select
                  value={state.currency}
                  onChange={(e) => updateState({ currency: e.target.value as 'CAD' | 'USD' })}
                  className="h-9 w-full rounded-[7px] border border-[#d1dcef] bg-white px-2.5 text-sm text-[#193454]"
                >
                  <option value="CAD">CAD</option>
                  <option value="USD">USD</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#183257]">
                  Emergency cash reserve
                </label>
                <input
                  type="number"
                  min={0}
                  step={1000}
                  value={state.reserve}
                  onChange={(e) => updateState({ reserve: Number(e.target.value) })}
                  className="h-9 w-full rounded-[7px] border border-[#d1dcef] px-2.5 text-sm text-[#193454]"
                />
              </div>
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between text-xs font-semibold text-[#183257]">
                <span>ESG preference strength</span>
                <span className="text-[#075dff]">{state.esg}</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={state.esg}
                onChange={(e) => updateState({ esg: Number(e.target.value) })}
                className="w-full accent-[#075dff]"
              />
            </div>

            <div>
              <div className="mb-1 text-xs font-semibold text-[#183257]">Investment universe</div>
              <div className="flex gap-4 text-sm text-[#102447]">
                {(['US only', 'International'] as const).map((u) => (
                  <label key={u} className="flex cursor-pointer items-center gap-1.5">
                    <input
                      type="radio"
                      name="universe"
                      checked={state.universe === u}
                      onChange={() => updateState({ universe: u })}
                      className="accent-[#075dff]"
                    />
                    <span>{u}</span>
                  </label>
                ))}
              </div>
            </div>

            <p className="text-xs text-[#607492]">
              Annual nominal return in the base currency. The minimum is the greater of the DCF
              required return and existing SPY forecast. This is an expected-return target, not a
              guarantee.
            </p>

            <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-[#102447]">
              <input
                type="checkbox"
                checked={state.allow_short}
                onChange={(e) => updateState({ allow_short: e.target.checked })}
                className="h-4 w-4 accent-[#075dff]"
              />
              <span>Allow short selling</span>
            </label>

            <p className="text-xs text-[#607492]">
              No borrowing. Long purchases and required short collateral must fit within available
              investable wealth. Short-sale proceeds cannot fund extra long positions.
            </p>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#183257]">
                Preferences, restrictions and qualitative needs
              </label>
              <textarea
                rows={3}
                value={state.preferences}
                onChange={(e) => updateState({ preferences: e.target.value })}
                className="w-full rounded-[7px] border border-[#d1dcef] p-2.5 text-sm text-[#193454]"
              />
            </div>

            {state.reserve > state.wealth && (
              <div className="rounded-[9px] border border-red-300 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800">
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
          </div>

          {/* Cash-flow assumptions & future goals */}
          <Expander title="Cash-flow assumptions & future goals" defaultOpen={true}>
            <p className="text-xs text-[#607492]">
              AI proposals are editable assumptions. Gross income needs an explicit
              disposable-income assumption; tax calculations are outside this app.
            </p>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#183257]">
                  Annual expenses
                </label>
                <input
                  type="number"
                  min={0}
                  step={1000}
                  value={state.expenses}
                  onChange={(e) => updateState({ expenses: Number(e.target.value) })}
                  className="h-9 w-full rounded-[7px] border border-[#d1dcef] px-2.5 text-sm text-[#193454]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#183257]">
                  Annual wage growth · %
                </label>
                <input
                  type="number"
                  min={-20}
                  max={30}
                  step={0.5}
                  value={state.wage_growth}
                  onChange={(e) => updateState({ wage_growth: Number(e.target.value) })}
                  className="h-9 w-full rounded-[7px] border border-[#d1dcef] px-2.5 text-sm text-[#193454]"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#183257]">
                Annual expense growth · %
              </label>
              <input
                type="number"
                min={-10}
                max={30}
                step={0.5}
                value={state.expense_growth}
                onChange={(e) => updateState({ expense_growth: Number(e.target.value) })}
                className="h-9 w-full rounded-[7px] border border-[#d1dcef] px-2.5 text-sm text-[#193454]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[#183257]">
                Terminal portfolio wealth / inheritance target
              </label>
              <input
                type="number"
                min={0}
                step={1000}
                value={state.inheritance}
                onChange={(e) => updateState({ inheritance: Number(e.target.value) })}
                className="h-9 w-full rounded-[7px] border border-[#d1dcef] px-2.5 text-sm text-[#193454]"
              />
            </div>

            <p className="text-xs text-[#607492]">
              Enter future goals as positive year-end withdrawals. Calculations deduct these once; AI
              forecasts exclude the same goal amounts.
            </p>

            {/* Editable goals table */}
            <div className="space-y-2">
              <div className="overflow-x-auto rounded-lg border border-[#d4e1f6]">
                <table className="min-w-full divide-y divide-[#d4e1f6] text-xs">
                  <thead className="bg-[#edf4ff] text-[#183257]">
                    <tr>
                      <th className="px-2.5 py-2 text-left font-semibold">Purpose</th>
                      <th className="px-2.5 py-2 text-left font-semibold">Year</th>
                      <th className="px-2.5 py-2 text-left font-semibold">Goal withdrawal</th>
                      <th className="w-9 px-2 py-2" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#e6eefb] bg-white">
                    {state.goals.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="px-3 py-2.5 text-center text-[#607492]">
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
                              className="h-8 w-full rounded border border-[#d1dcef] px-2 text-xs"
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
                              className="h-8 w-20 rounded border border-[#d1dcef] px-2 text-xs"
                            />
                          </td>
                          <td className="p-1.5">
                            <input
                              type="number"
                              min={0}
                              step={100}
                              value={g.amount}
                              onChange={(e) => updateGoal(idx, { amount: Number(e.target.value) })}
                              className="h-8 w-28 rounded border border-[#d1dcef] px-2 text-xs"
                            />
                          </td>
                          <td className="p-1.5 text-center">
                            <button
                              type="button"
                              onClick={() => removeGoal(idx)}
                              className="rounded p-1 text-[#607492] hover:bg-red-50 hover:text-red-600"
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
                className="inline-flex items-center gap-1 rounded-[7px] border border-[#b7ccef] bg-white px-2.5 py-1 text-xs font-semibold text-[#075dff] hover:bg-[#edf4ff]"
              >
                <Plus className="h-3.5 w-3.5" /> Add goal row
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 pt-1">
              <button
                type="button"
                disabled={runningModule !== null}
                onClick={() => runModelAction('cashflows')}
                className="min-h-[37px] rounded-[8px] border border-[#b7ccef] bg-white px-3 py-1.5 text-sm font-semibold text-[#075dff] hover:bg-[#f5f8ff] disabled:opacity-50"
              >
                {runningModule === 'cashflows' ? 'Running…' : 'Build cash-flow schedule'}
              </button>
              <button
                type="button"
                disabled={runningModule !== null}
                onClick={() => runModelAction('required_return')}
                className="min-h-[37px] rounded-[8px] border border-[#075dff] bg-[#075dff] px-3 py-1.5 text-sm font-semibold text-white hover:bg-[#004bdb] disabled:opacity-50"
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
                  <p className="text-xs text-[#607492]">{cashflows.assumptions}</p>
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
            <p className="text-xs text-[#607492]">
              The SPY expected-return benchmark must be calculated in the same base currency before
              the minimum is available.
            </p>
          </Expander>

          {/* Risk preferences */}
          <Expander title="Risk preferences" defaultOpen={false}>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#183257]">
                VaR / ES confidence
              </label>
              <select
                value={state.confidence}
                onChange={(e) => updateState({ confidence: Number(e.target.value) })}
                className="h-9 w-full rounded-[7px] border border-[#d1dcef] bg-white px-2.5 text-sm text-[#193454]"
              >
                <option value={0.95}>95.0%</option>
                <option value={0.975}>97.5%</option>
                <option value={0.99}>99.0%</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#183257]">
                Risk horizon · trading days
              </label>
              <input
                type="number"
                min={1}
                max={252}
                value={state.risk_days}
                onChange={(e) => updateState({ risk_days: Math.max(1, Math.round(Number(e.target.value))) })}
                className="h-9 w-full rounded-[7px] border border-[#d1dcef] px-2.5 text-sm text-[#193454]"
              />
            </div>
            <div>
              <div className="mb-1 flex items-center justify-between text-xs font-semibold text-[#183257]">
                <span>Maximum acceptable VaR · % of investable portfolio</span>
                <span className="text-[#075dff]">{state.max_var.toFixed(1)}%</span>
              </div>
              <input
                type="range"
                min={0.1}
                max={50}
                step={0.1}
                value={state.max_var}
                onChange={(e) => updateState({ max_var: Number(e.target.value) })}
                className="w-full accent-[#075dff]"
              />
            </div>
            <div>
              <div className="mb-1 flex items-center justify-between text-xs font-semibold text-[#183257]">
                <span>Maximum acceptable ES · % of investable portfolio</span>
                <span className="text-[#075dff]">{state.max_es.toFixed(1)}%</span>
              </div>
              <input
                type="range"
                min={0.1}
                max={75}
                step={0.1}
                value={state.max_es}
                onChange={(e) => updateState({ max_es: Number(e.target.value) })}
                className="w-full accent-[#075dff]"
              />
            </div>
          </Expander>
        </div>

        {/* Right Column: Universal AI */}
        <div>
          <div className="space-y-3 rounded-[12px] border border-[#d4e1f6] bg-white p-4">
            <h3 className="text-[1.12rem] font-bold text-[#102447]">✧ Universal AI</h3>
            <p className="text-xs text-[#607492]">
              Discuss risk tolerance, expenses, wage growth and asset preferences.
            </p>

            {!(aiConfigured && aiEnabled) && (
              <div className="rounded-[9px] border border-[#cde0ff] bg-[#edf4ff] px-3.5 py-2.5 text-xs text-[#102447]">
                Open “Connect AI” in the sidebar and enter your OpenAI API key. A server-side key in
                environment settings also works.
              </div>
            )}

            <div className="h-[390px] space-y-2.5 overflow-y-auto rounded-[10px] border border-[#e3ecfa] bg-[#fafcff] p-3">
              {messages.length === 0 ? (
                <div className="flex h-full items-center justify-center text-center text-xs text-[#607492]">
                  Start a conversation to forecast annual cash flows, propose assumptions, or run
                  models.
                </div>
              ) : (
                messages.map((m, idx) => (
                  <div
                    key={idx}
                    className={`rounded-[10px] px-3.5 py-2.5 text-sm whitespace-pre-wrap ${
                      m.role === 'user'
                        ? 'ml-6 bg-[#dceaff] text-[#102447]'
                        : 'mr-6 bg-[#edf4ff] text-[#102447]'
                    }`}
                  >
                    <div className="mb-0.5 text-[11px] font-bold uppercase tracking-wide text-[#607492]">
                      {m.role === 'user' ? 'Client' : 'Universal'}
                    </div>
                    {m.content}
                  </div>
                ))
              )}
              {chatBusy && (
                <div className="mr-6 rounded-[10px] bg-[#edf4ff] px-3.5 py-2.5 text-xs text-[#607492]">
                  Reviewing the plan…
                </div>
              )}
            </div>

            {proposals.map((p, idx) => (
              <div
                key={idx}
                className="space-y-2 rounded-[10px] border border-[#b7ccef] bg-[#f5f8ff] p-3"
              >
                <div className="text-xs font-bold text-[#102447]">Proposed assumptions</div>
                <pre className="max-h-40 overflow-auto rounded bg-white p-2 text-xs text-[#102447]">
                  {JSON.stringify(p, null, 2)}
                </pre>
                <button
                  type="button"
                  onClick={() => applyProposal(p)}
                  className="min-h-[34px] rounded-[8px] border border-[#b7ccef] bg-white px-3 py-1 text-xs font-semibold text-[#075dff] hover:bg-[#edf4ff]"
                >
                  Apply proposed assumptions
                </button>
              </div>
            ))}

            {chatError && (
              <div className="rounded-[9px] border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-800">
                {chatError}
              </div>
            )}

            <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-[#183257]">
              <input
                type="checkbox"
                checked={shareToAi}
                onChange={(e) => setShareToAi(e.target.checked)}
                className="h-4 w-4 accent-[#075dff]"
              />
              <span>Send this client profile and results to OpenAI when chatting</span>
            </label>

            <form onSubmit={handleChatSubmit} className="flex items-center gap-2">
              <input
                type="text"
                value={promptInput}
                onChange={(e) => setPromptInput(e.target.value)}
                disabled={!(aiConfigured && aiEnabled && shareToAi) || chatBusy}
                placeholder="Tell Universal about the client…"
                className="h-10 flex-1 rounded-[9px] border border-[#b9cef2] bg-white px-3 text-sm text-[#193454] disabled:bg-[#f5f8ff] disabled:text-[#607492]"
              />
              <button
                type="submit"
                disabled={
                  !(aiConfigured && aiEnabled && shareToAi) || chatBusy || !promptInput.trim()
                }
                className="inline-flex h-10 items-center justify-center rounded-[9px] bg-[#075dff] px-3.5 text-white hover:bg-[#004bdb] disabled:opacity-40"
              >
                <Send className="h-4 w-4" />
              </button>
            </form>

            <p className="text-xs text-[#607492]">
              AI suggests assumptions and assets. Installed financial models calculate results.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
