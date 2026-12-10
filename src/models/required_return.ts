import { finiteNumber, RETURN_BASIS, run as getCashflows } from './cashflows';
import type { ModelResult, WorkspacePayload } from './types';

export class FundingError extends Error {}

export function calculateCashFlow(
  initialWealth: number,
  forecastCashflows: number[],
  terminalWealthTarget: number
): { table: Array<Record<string, number>>; summary: Record<string, any> } {
  const initial = finiteNumber(initialWealth, 'Initial investable wealth');
  const target = finiteNumber(terminalWealthTarget, 'Terminal wealth target');
  const flows = forecastCashflows.map((v) => finiteNumber(v, 'Forecast cash flow'));

  if (initial <= 0 || target < 0 || flows.length === 0) {
    throw new Error('Use positive initial wealth, a nonnegative target and at least one forecast year.');
  }

  const funded = (rate: number): boolean => {
    let balance = initial;
    for (const flow of flows) {
      balance = balance * (1 + rate) + flow;
      if (balance < 0 || Number.isNaN(balance)) return false;
      if (!Number.isFinite(balance)) return true;
    }
    return balance >= target;
  };

  // Nextafter(-1.0, 0.0) in IEEE-754 double precision
  const lowInit = -1.0 + 1.1102230246251565e-16;
  let low = lowInit;
  const noAttainedMinimum = funded(low);
  let required = 0.0;
  let method = 'No positive return required; no attained minimum above -100%';

  if (!noAttainedMinimum) {
    let high = 0.0;
    if (!funded(high)) {
      high = 0.1;
      let bracketed = false;
      for (let i = 0; i < 1024; i++) {
        if (funded(high)) {
          bracketed = true;
          break;
        }
        high = 2 * high + 1;
        if (!Number.isFinite(high)) {
          throw new FundingError('Funding return exceeds the supported numeric range.');
        }
      }
      if (!bracketed) {
        throw new FundingError('Could not bracket a feasible funding return.');
      }
    }
    for (let i = 0; i < 256; i++) {
      const midpoint = low + (high - low) / 2;
      if (midpoint === low || midpoint === high) break;
      if (funded(midpoint)) {
        high = midpoint;
      } else {
        low = midpoint;
      }
      if (high - low <= 1e-12 * Math.max(1.0, Math.abs(high))) break;
    }
    required = high;
    method = 'DCF / minimum feasible funding return';
    if (!funded(required)) {
      throw new Error('Required return did not pass the independent funding check.');
    }
  }

  const investorFlows = [-initial, ...flows.map((f) => -f)];
  investorFlows[investorFlows.length - 1] += target;
  if (!investorFlows.every((v) => Number.isFinite(v))) {
    throw new Error('Cash-flow magnitudes exceed the supported numeric range.');
  }

  const log1pR = Math.log1p(required);
  const discounts = investorFlows.map((_, idx) => Math.exp(-idx * log1pR));
  const discounted = investorFlows.map((v, idx) => v * discounts[idx]);
  if (!discounted.every((v) => Number.isFinite(v))) {
    throw new Error('DCF discounting is numerically unstable for these cash flows.');
  }
  const npv = discounted.reduce((acc, v) => acc + v, 0);
  const scale = Math.max(1, initial, target, ...flows.map((f) => Math.abs(f)));
  const tolerance = 1e-7 * scale;

  const table: Array<Record<string, number>> = [
    {
      year: 0,
      net_addition: 0,
      opening_wealth: initial,
      investment_gain_loss: 0,
      closing_wealth: initial,
      terminal_wealth_target: 0,
      investor_cash_flow: investorFlows[0],
      discount_factor: 1,
      discounted_cash_flow: discounted[0],
    },
  ];

  let balance = initial;
  const binding: string[] = [];
  for (let i = 0; i < flows.length; i++) {
    const year = i + 1;
    const flow = flows[i];
    const gain = balance * required;
    const closing = balance + gain + flow;
    if (!Number.isFinite(closing)) {
      throw new Error('Projected wealth is not finite; rescale the inputs or review the required return.');
    }
    if (closing < -tolerance) {
      throw new FundingError(`Funding check failed in year ${year}; borrowing is not allowed.`);
    }
    if (Math.abs(closing) <= tolerance && !noAttainedMinimum) {
      binding.push(`year_${year}_nonnegative_wealth`);
    }
    table.push({
      year,
      net_addition: flow,
      opening_wealth: balance,
      investment_gain_loss: gain,
      closing_wealth: closing,
      terminal_wealth_target: year === flows.length ? target : 0,
      investor_cash_flow: investorFlows[year],
      discount_factor: discounts[year],
      discounted_cash_flow: discounted[year],
    });
    balance = closing;
  }

  if (balance < target - tolerance) {
    throw new FundingError('The proposed return does not fund the terminal wealth target.');
  }
  if (Math.abs(balance - target) <= tolerance && !noAttainedMinimum) {
    binding.push('terminal_wealth_target');
  }

  return {
    table,
    summary: {
      required_return: required,
      terminal_wealth_target: target,
      closing_wealth_at_required_return: balance,
      terminal_surplus: Math.max(0, balance - target),
      binding_constraints: binding,
      dcf_npv: npv,
      dcf_note:
        'NPV uses the minimum terminal target; an interim funding constraint can leave terminal surplus and nonzero NPV.',
      calculation_method: method,
    },
  };
}

export function minimumExpectedReturn(requiredResult: ModelResult, benchmarkResult: ModelResult): number {
  return Math.max(
    finiteNumber(requiredResult.required_return, 'Required return'),
    finiteNumber(benchmarkResult.benchmark_expected_return, 'SPY forecast')
  );
}

export function returnTargets(
  requiredResult?: ModelResult | null,
  _customEnabled = false,
  _desiredPercent?: number | null,
  benchmarkResult?: ModelResult | null
) {
  const reqObj: Partial<ModelResult> = requiredResult ?? {};
  const benchObj: Partial<ModelResult> = benchmarkResult ?? {};
  const isFin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  const required = reqObj.status === 'ok' && isFin(reqObj.required_return) ? reqObj.required_return : null;
  const benchmark =
    benchObj.status === 'ok' && isFin(benchObj.benchmark_expected_return)
      ? benchObj.benchmark_expected_return
      : null;
  const ready = required !== null && benchmark !== null;
  return {
    required_return: required,
    desired_return: null,
    benchmark_expected_return: benchmark,
    minimum_expected_return: ready ? minimumExpectedReturn(reqObj as ModelResult, benchObj as ModelResult) : null,
    return_target_status: ready ? 'ready' : 'awaiting_required_return_or_benchmark',
    return_basis: RETURN_BASIS,
    benchmark_ticker: 'SPY',
  };
}

export function validateRequiredResult(payload: WorkspacePayload, required: ModelResult): void {
  const cashflows = getCashflows(payload);
  if (cashflows.status !== 'ok') {
    throw new Error(cashflows.message ?? 'Run the cash-flow model first.');
  }
  if (
    required.profile_signature !== cashflows.profile_signature ||
    required.forecast_signature !== cashflows.forecast_signature
  ) {
    throw new Error('Cash flows or client inputs changed. Run required_return again before optimization.');
  }
}

export function run(payload: WorkspacePayload): ModelResult {
  const cashflows = getCashflows(payload);
  if (cashflows.status !== 'ok') {
    return cashflows;
  }
  try {
    const { table, summary } = calculateCashFlow(
      cashflows.initial_wealth,
      cashflows.forecast_cashflows,
      cashflows.terminal_wealth_target
    );
    for (let i = 0; i < cashflows.schedule.length; i++) {
      Object.assign(table[i + 1], cashflows.schedule[i]);
    }
    return {
      status: 'ok',
      currency: cashflows.currency,
      return_basis: RETURN_BASIS,
      ...summary,
      display_value: `${(summary.required_return * 100).toFixed(2)}%`,
      cashflow_table: table,
      forecast_assumptions: cashflows.assumptions,
      horizon_years: cashflows.horizon_years,
      profile_signature: cashflows.profile_signature,
      forecast_signature: cashflows.forecast_signature,
      message: 'Minimum feasible DCF funding return calculated. Optimization compares it with the existing SPY forecast.',
    };
  } catch (err: any) {
    if (err instanceof FundingError) {
      return { status: 'infeasible', message: err.message };
    }
    return {
      status: 'error',
      message: `Required return unavailable: ${err?.message ?? String(err)}`,
    };
  }
}
