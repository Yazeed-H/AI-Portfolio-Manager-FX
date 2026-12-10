import { finiteNumber, planningInputs } from './cashflows';
import type { ModelResult, WorkspacePayload } from './types';

export function ageFactor(age: number): number {
  return age < 40 ? 1.0 : age < 60 ? 0.85 : 0.7;
}

export function run(payload: WorkspacePayload): ModelResult {
  try {
    const { horizon, currency, wealth, target } = planningInputs(payload);
    const age = finiteNumber(payload.client.age, 'Age');
    const aversion = finiteNumber(payload.client.risk_aversion, 'Risk aversion');
    if (age <= 0 || aversion < 0) {
      throw new Error('Use positive age and nonnegative risk aversion.');
    }
    const factor = ageFactor(age);
    return {
      status: 'ok',
      currency,
      deployable_wealth: wealth,
      horizon_years: horizon,
      terminal_wealth_target: target,
      age_factor: factor,
      effective_risk_aversion: aversion / factor,
      allow_short: Boolean(payload.constraints?.allow_short),
    };
  } catch (err: any) {
    return {
      status: 'error',
      message: `Client profile unavailable: ${err?.message ?? String(err)}`,
    };
  }
}
