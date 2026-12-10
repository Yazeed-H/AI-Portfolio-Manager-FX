import { contextSignature, evaluatePortfolio } from './risk_metrics';
import type { ModelResult, WorkspacePayload } from './types';

export function calculateRebalancingTrades(
  stress: ModelResult,
  targetWeights: Record<string, number>
) {
  const currentValues = new Map<string, number>();
  for (const pos of stress.holdings) {
    const val = Number(pos.value_after);
    if (!Number.isFinite(val)) {
      throw new Error('Post-shock values must be finite.');
    }
    currentValues.set(pos.ticker, val);
  }
  let portfolioValue = 0;
  for (const v of currentValues.values()) portfolioValue += v;
  if (portfolioValue <= 0) {
    throw new Error('Portfolio equity must be positive to rebalance.');
  }

  const targetSum = Object.values(targetWeights).reduce((a, b) => a + b, 0);
  if (Object.values(targetWeights).some((w) => !Number.isFinite(w))) {
    throw new Error('Use unique target tickers and finite weights.');
  }
  if (Math.abs(targetSum - 1.0) > 1e-7) {
    throw new Error('Target weights must sum to one, including cash.');
  }

  const tickers = Array.from(
    new Set([...currentValues.keys(), ...Object.keys(targetWeights)])
  ).sort();
  const tolerance = 1e-8 * portfolioValue;
  return tickers.map((ticker) => {
    const currentValue = currentValues.get(ticker) ?? 0;
    const targetWeight = targetWeights[ticker] ?? 0;
    const targetValue = targetWeight * portfolioValue;
    const tradeAmount = targetValue - currentValue;
    const action =
      tradeAmount > tolerance ? 'BUY' : tradeAmount < -tolerance ? 'SELL' : 'HOLD';
    return {
      ticker,
      current_value: currentValue,
      target_weight: targetWeight,
      target_value: targetValue,
      trade_amount: tradeAmount,
      action,
    };
  });
}

export function run(payload: WorkspacePayload): ModelResult {
  const results = payload.results ?? {};
  const stress = results.stress_test;
  const optimization = results.optimization;
  if (!stress || stress.status !== 'ok' || !optimization || optimization.status !== 'ok') {
    return {
      status: 'not_connected',
      message: 'Optimize and run the stress test before reviewing rebalancing.',
    };
  }
  try {
    const signature = contextSignature(payload);
    if (optimization.context_signature !== signature || stress.context_signature !== signature) {
      throw new Error('Portfolio/forecast/risk inputs changed. Rerun optimization and stress testing.');
    }
    if (JSON.stringify(stress.scenario) !== JSON.stringify(payload.stress ?? {})) {
      throw new Error('Shock inputs changed. Rerun the stress test.');
    }
    const currency = payload.client.base_currency;
    if (stress.currency !== currency || optimization.currency !== currency) {
      throw new Error('Portfolio currencies must match.');
    }
    const wealth = stress.holdings.reduce((acc: number, p: any) => acc + Number(p.value_after), 0);
    if (!Number.isFinite(wealth) || wealth <= 0) {
      return {
        status: 'infeasible',
        decision: 'HOLD',
        trades: [],
        message: 'Post-shock equity is not positive; ordinary rebalancing is infeasible.',
      };
    }

    const target = optimization.weights;
    const targetWeights: Record<string, number> = {};
    for (const p of target) {
      if (p.ticker in targetWeights) {
        throw new Error('Target tickers must be unique.');
      }
      targetWeights[p.ticker] = Number(p.weight);
    }

    const trades = calculateRebalancingTrades(stress, targetWeights);
    const current = stress.holdings.map((p: any) => ({
      ticker: p.ticker,
      asset_class: p.asset_class,
      weight: Number(p.value_after) / wealth,
    }));
    const beforeRisk = evaluatePortfolio(payload, current, wealth);
    const afterRisk = evaluatePortfolio(payload, target, wealth);
    const passed = Boolean(afterRisk.all_checks_passed);
    const needsRebalancing = trades.some((t) => t.action !== 'HOLD');

    const comparison = [
      { label: 'Before rebalancing', risk: beforeRisk },
      { label: 'After proposed rebalancing', risk: afterRisk },
    ].map(({ label, risk }) => ({
      portfolio: label,
      currency,
      portfolio_value: wealth,
      expected_return: risk.expected_return,
      annual_volatility: risk.volatility,
      var: risk.var,
      es: risk.es,
      var_amount: risk.var_amount,
      es_amount: risk.es_amount,
      all_checks_passed: risk.all_checks_passed,
    }));

    const result: ModelResult = {
      status: passed ? 'ok' : 'infeasible',
      decision: passed && needsRebalancing ? 'REBALANCE' : 'HOLD',
      currency,
      method: 'Restore original optimized target weights',
      context_signature: signature,
      scenario: { ...payload.stress },
      portfolio_value_after_shock: wealth,
      target_weights: target,
      risk_before_rebalancing: beforeRisk,
      risk_after_rebalancing: afterRisk,
      post_rebalancing_checks_passed: passed,
      trades: passed ? trades : [],
      comparison,
      message: passed
        ? 'Proposed allocation passed VaR/ES, return-floor, short eligibility, bond and funding checks. No trades were executed.'
        : 'Proposed allocation failed the post-rebalancing checks; no executable trade list is returned.',
      risk_parameter_basis:
        'Original annual forecasts and covariance; only holdings and portfolio equity are repriced.',
      funding_plan_basis:
        'Uses the existing DCF return floor; long-term goals are not reprojected after this shock.',
    };
    if (!passed) {
      result.proposed_trades = trades;
    }
    return result;
  } catch (err: any) {
    return {
      status: 'error',
      message: `Rebalancing unavailable: ${err?.message ?? String(err)}`,
    };
  }
}
