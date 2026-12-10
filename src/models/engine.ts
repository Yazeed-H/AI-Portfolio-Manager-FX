import * as benchmark from './benchmark';
import * as cashflows from './cashflows';
import * as client_profile from './client_profile';
import * as international_finance from './international_finance';
import * as market_data from './market_data';
import * as optimization from './optimization';
import * as rebalancing from './rebalancing';
import * as required_return from './required_return';
import * as return_risk from './return_risk';
import * as risk_metrics from './risk_metrics';
import * as stress_test from './stress_test';
import type { ModelName, ModelResult, WorkspacePayload } from './types';

export const MODULES: Record<ModelName, string> = {
  client_profile: 'Age / risk preferences → constraints',
  cashflows: 'AI annual forecast → validated net contributions / withdrawals',
  required_return: 'AI cash-flow DCF → required return',
  market_data: 'Yahoo prices and FRED DGS30 → aligned market history',
  return_risk: 'Beta / forecasts / covariance',
  optimization: 'Constraints and forecasts → portfolio weights',
  risk_metrics: 'VaR / ES',
  stress_test: 'Equity / bond yield / FX shocks → stressed portfolio',
  rebalancing: 'Policy and holdings → hold / rebalance decision',
  benchmark: 'Comparable performance results',
  international_finance: 'Currency risk, natural hedge, CIP/UIP & optimal FX hedge ratio',
};

export const DEPENDENTS: Partial<Record<ModelName, ModelName[]>> = {
  market_data: [
    'return_risk',
    'optimization',
    'risk_metrics',
    'benchmark',
    'stress_test',
    'rebalancing',
    'international_finance',
  ],
  return_risk: [
    'optimization',
    'risk_metrics',
    'benchmark',
    'stress_test',
    'rebalancing',
    'international_finance',
  ],
  cashflows: [
    'required_return',
    'optimization',
    'risk_metrics',
    'benchmark',
    'stress_test',
    'rebalancing',
    'international_finance',
  ],
  required_return: [
    'optimization',
    'risk_metrics',
    'benchmark',
    'stress_test',
    'rebalancing',
    'international_finance',
  ],
  optimization: ['risk_metrics', 'benchmark', 'stress_test', 'rebalancing', 'international_finance'],
  stress_test: ['rebalancing', 'risk_metrics'],
  rebalancing: ['risk_metrics'],
};

export function invalidateDependents(
  results: Record<string, ModelResult>,
  moduleName: ModelName
): Array<{ module: ModelName; result: ModelResult }> {
  const cleared: Array<{ module: ModelName; result: ModelResult }> = [];
  for (const name of DEPENDENTS[moduleName] ?? []) {
    const pending: ModelResult = {
      status: 'not_connected',
      message: `${moduleName} updated. Recalculate ${name}.`,
    };
    results[name] = pending;
    cleared.push({ module: name, result: pending });
  }
  return cleared;
}

const RUNNERS: Record<ModelName, (payload: WorkspacePayload) => ModelResult | Promise<ModelResult>> = {
  client_profile: client_profile.run,
  cashflows: cashflows.run,
  required_return: required_return.run,
  market_data: market_data.run,
  return_risk: return_risk.run,
  optimization: optimization.run,
  risk_metrics: risk_metrics.run,
  stress_test: stress_test.run,
  rebalancing: rebalancing.run,
  benchmark: benchmark.run,
  international_finance: international_finance.run,
};

export async function runModel(moduleName: ModelName, payload: WorkspacePayload): Promise<ModelResult> {
  if (!(moduleName in MODULES)) {
    throw new Error('Unknown model module');
  }
  if (!payload || typeof payload !== 'object' || typeof payload.results !== 'object') {
    throw new Error('Model payload and results must be dictionaries.');
  }
  const result = await RUNNERS[moduleName](payload);
  if (!result || !['ok', 'not_connected', 'infeasible', 'error'].includes(result.status)) {
    throw new Error('Model must return a valid status.');
  }
  return result;
}
