import { createHash } from 'crypto';
import type { ModelResult, WorkspacePayload } from './types';

export const RETURN_BASIS = 'annual_nominal_base_currency';

export function finiteNumber(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`${label} must be a finite number.`);
  }
  return value;
}

export function stableStringify(obj: unknown): string {
  if (obj === null || typeof obj !== 'object') {
    return JSON.stringify(obj);
  }
  if (Array.isArray(obj)) {
    return '[' + obj.map((v) => (v === undefined ? 'null' : stableStringify(v))).join(',') + ']';
  }
  const keys = Object.keys(obj as Record<string, unknown>).sort();
  const parts: string[] = [];
  for (const k of keys) {
    const v = (obj as Record<string, unknown>)[k];
    if (v !== undefined) {
      parts.push(JSON.stringify(k) + ':' + stableStringify(v));
    }
  }
  return '{' + parts.join(',') + '}';
}

export function sha256Hex(obj: unknown): string {
  return createHash('sha256').update(stableStringify(obj)).digest('hex');
}

export function planningInputs(payload: WorkspacePayload): {
  horizon: number;
  currency: string;
  wealth: number;
  target: number;
} {
  const client = payload.client;
  const horizonRaw = client.horizon_years;
  if (typeof horizonRaw !== 'number' || !Number.isInteger(horizonRaw) || horizonRaw <= 0) {
    throw new Error('Investment horizon must be a positive integer.');
  }
  const currency = client.base_currency;
  if (currency !== 'CAD' && currency !== 'USD') {
    throw new Error('Base currency must be CAD or USD.');
  }
  const wealth = finiteNumber(client.deployable_wealth, 'Deployable wealth');
  const target = finiteNumber(client.inheritance_target, 'Terminal wealth target');
  if (wealth <= 0 || target < 0) {
    throw new Error('Use positive deployable wealth and a nonnegative terminal wealth target.');
  }
  return { horizon: horizonRaw, currency, wealth, target };
}

export function profileSignature(payload: WorkspacePayload): string {
  const client = payload.client;
  const clientSubset: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(client)) {
    if (k !== 'risk_aversion') clientSubset[k] = v;
  }
  return sha256Hex({
    client: clientSubset,
    goals: payload.goals ?? [],
    preferences: payload.preferences ?? '',
  });
}

export function scheduledGoalWithdrawals(payload: WorkspacePayload, horizon: number): number[] {
  const totals = new Array<number>(horizon).fill(0);
  for (const goal of payload.goals ?? []) {
    const year = goal?.year;
    if (typeof year !== 'number' || !Number.isInteger(year) || year < 1 || year > horizon) {
      throw new Error(`Goal year must be an integer between 1 and ${horizon}.`);
    }
    const amount = finiteNumber(goal?.amount, 'Goal withdrawal');
    if (amount < 0) {
      throw new Error('Goal withdrawals must be nonnegative.');
    }
    totals[year - 1] += amount;
  }
  return totals;
}

export interface CashflowForecastInput {
  currency: string;
  assumptions: string;
  years: Array<{
    year: number;
    disposable_income: number;
    expenses: number;
    other_net_cashflow: number;
  }>;
}

export function submitForecast(payload: WorkspacePayload, forecast: CashflowForecastInput): ModelResult {
  const { horizon, currency, wealth, target } = planningInputs(payload);
  if (!forecast || typeof forecast !== 'object') {
    throw new Error('Forecast payload must be an object.');
  }
  if (forecast.currency !== currency) {
    throw new Error('Forecast currency must match the client base currency.');
  }
  const assumptions = String(forecast.assumptions ?? '').trim();
  if (!assumptions) {
    throw new Error('Explain the AI forecast assumptions, including retirement income.');
  }
  const years = forecast.years;
  if (!Array.isArray(years) || years.length !== horizon) {
    throw new Error('Supply one annual forecast for every year of the investment horizon.');
  }
  const goalWithdrawals = scheduledGoalWithdrawals(payload, horizon);
  const rows: Array<Record<string, number>> = [];
  for (let idx = 0; idx < years.length; idx++) {
    const year = idx + 1;
    const item = years[idx];
    if (typeof item.year !== 'number' || item.year !== year) {
      throw new Error('Forecast years must be consecutive: 1, 2, ..., horizon_years.');
    }
    const income = finiteNumber(item.disposable_income, `Year ${year} disposable income`);
    const expenses = finiteNumber(item.expenses, `Year ${year} expenses`);
    const other = finiteNumber(item.other_net_cashflow, `Year ${year} other net cash flow`);
    if (Math.min(income, expenses) < 0) {
      throw new Error('Income and expenses must be nonnegative; other cash flow is signed.');
    }
    const net = finiteNumber(income - expenses + other - goalWithdrawals[year - 1], `Year ${year} net addition`);
    rows.push({
      year,
      disposable_income: income,
      expenses,
      other_net_cashflow: other,
      goal_withdrawal: goalWithdrawals[year - 1],
      net_addition: net,
      contribution: Math.max(net, 0),
      withdrawal: Math.max(-net, 0),
    });
  }
  const forecastData = { currency, years, assumptions };
  const forecastHash = sha256Hex(forecastData);
  return {
    status: 'ok',
    currency,
    return_basis: RETURN_BASIS,
    source: 'AI-generated cash-flow assumptions; not realized financial data',
    assumptions,
    timing: 'Year-end net contributions and withdrawals',
    goal_treatment: 'Entered future goals are deducted by Python; AI other_net_cashflow excludes those goals.',
    initial_wealth: wealth,
    terminal_wealth_target: target,
    horizon_years: horizon,
    forecast: forecastData,
    schedule: rows,
    forecast_cashflows: rows.map((r) => r.net_addition),
    profile_signature: profileSignature(payload),
    forecast_signature: forecastHash,
  };
}

export function run(payload: WorkspacePayload): ModelResult {
  const saved = payload.results?.cashflows;
  if (!saved || saved.status !== 'ok') {
    return {
      status: 'not_connected',
      message: 'Ask AI to forecast annual cash flows and call submit_cashflow_forecast first.',
    };
  }
  try {
    if (saved.profile_signature !== profileSignature(payload)) {
      return {
        status: 'not_connected',
        message: 'Client inputs changed. Ask AI to submit an updated cash-flow forecast.',
      };
    }
    return submitForecast(payload, saved.forecast);
  } catch (err: any) {
    return {
      status: 'error',
      message: `Cash-flow forecast unavailable: ${err?.message ?? String(err)}`,
    };
  }
}
