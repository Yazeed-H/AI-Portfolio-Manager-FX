import type { ClientState, ModelName, ModelResult, WorkspacePayload } from '../models/types';
import { sha256Sync, stableStringify } from './hash';

export const DEFAULT_CLIENT_STATE: ClientState = {
  age: 35,
  risk_aversion: 3.0,
  wealth: 250000.0,
  income: 90000.0,
  horizon: 25,
  retirement_age: 65,
  currency: 'CAD',
  reserve: 30000.0,
  esg: 0,
  universe: 'US only',
  expenses: 45000.0,
  wage_growth: 2.0,
  expense_growth: 2.0,
  inheritance: 0.0,
  preferences: '',
  tickers: '',
  demo: false,
  allow_short: false,
  custom_return: false,
  desired_return_pct: 8.0,
  confidence: 0.95,
  risk_days: 1,
  max_var: 10.0,
  max_es: 15.0,
  short_alpha_pct: -2.5,
  rf: 3.0,
  inflation: 2.0,
  frequency: 'Quarterly',
  after_shock: true,
  eq_shock: -20.0,
  yield_shock: 100,
  fx_shock: 0.0,
  commodity_shock: 0.0,
  hedge_ratio: 0.0,
  cad_rf_pct: 3.0,
  usd_rf_pct: 5.0,
  uip_beta: -0.565,
  goals: [],
  asset_settings: {},
};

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
    minimum_expected_return: ready ? Math.max(required!, benchmark!) : null,
    return_target_status: ready ? 'ready' : 'awaiting_required_return_or_benchmark',
    return_basis: 'annual_nominal_base_currency',
    benchmark_ticker: 'SPY',
  };
}

export function buildPayload(
  s: ClientState,
  results: Record<string, ModelResult>
): WorkspacePayload {
  const reviewedTickers = Array.from(
    new Set(
      s.tickers
        .split(',')
        .map((t) => t.trim().toUpperCase())
        .filter(Boolean)
    )
  );
  const assetClasses: Record<string, string> = {};
  const bondAssumedMaturities: Record<string, number> = {};
  for (const t of reviewedTickers) {
    const setting = s.asset_settings[t];
    if (setting) {
      if (setting.asset_class && setting.asset_class !== 'Auto') {
        assetClasses[t] = setting.asset_class;
      }
      if (setting.assumed_maturity_years != null) {
        bondAssumedMaturities[t] = setting.assumed_maturity_years;
      }
    }
  }

  const targets = returnTargets(
    results.required_return,
    s.custom_return,
    s.desired_return_pct,
    results.return_risk
  );

  return {
    schema_version: '2.0',
    client: {
      age: s.age,
      risk_aversion: s.risk_aversion,
      wealth: s.wealth,
      annual_gross_income: s.income,
      horizon_years: s.horizon,
      retirement_age: s.retirement_age,
      base_currency: s.currency,
      emergency_reserve: s.reserve,
      wealth_includes_reserve: true,
      deployable_wealth: Math.max(0, s.wealth - s.reserve),
      esg_strength: s.esg,
      annual_expenses: s.expenses,
      wage_growth: s.wage_growth / 100,
      expense_growth: s.expense_growth / 100,
      inheritance_target: s.inheritance,
    },
    preferences: s.preferences,
    market: {
      universe: s.universe,
      reviewed_tickers: reviewedTickers,
      risk_free_rate: results.market_data?.risk_free_rate ?? null,
      inflation: s.inflation / 100,
      forecast_method: 'AR(1) equities; bond YTM',
      fx_quote: 'CAD per USD',
      asset_classes: assetClasses,
      bond_assumed_maturities: bondAssumedMaturities,
    },
    risk: {
      confidence: s.confidence,
      horizon_trading_days: s.risk_days,
      max_var: s.max_var / 100,
      max_es: s.max_es / 100,
      short_alpha_threshold: (s.short_alpha_pct ?? -2.5) / 100,
    },
    constraints: {
      allow_short: s.allow_short,
      allow_borrowing: false,
      allow_negative_cash: false,
      use_short_proceeds_for_longs: false,
      short_collateral_required: true,
      funding_limit: 'deployable_wealth',
      ...targets,
      use_custom_return_target: false,
    },
    policy: {
      rebalance_frequency: s.frequency,
      shock_review: s.after_shock,
    },
    stress: {
      equity_return: s.eq_shock / 100,
      yield_delta_bps: s.yield_shock,
      fx_return: s.fx_shock / 100,
      commodity_return: (s.commodity_shock ?? 0) / 100,
    },
    international: {
      hedge_ratio: s.hedge_ratio / 100,
      cad_rf: s.cad_rf_pct / 100,
      usd_rf: s.usd_rf_pct / 100,
      uip_beta: s.uip_beta,
    },
    goals: s.goals,
    results: { ...results },
  };
}

export type FingerprintGroup =
  | 'plan'
  | 'market'
  | 'risk'
  | 'alpha_threshold'
  | 'shock'
  | 'policy'
  | 'international'
  | 'hedge';

export function inputFingerprints(payload: WorkspacePayload): Record<FingerprintGroup, string> {
  const { risk_free_rate: _rf, ...marketRest } = payload.market;
  const market: Record<string, any> = {
    ...marketRest,
    base_currency: payload.client.base_currency,
  };
  const constraints = {
    allow_short: payload.constraints.allow_short,
    allow_borrowing: payload.constraints.allow_borrowing,
    allow_negative_cash: payload.constraints.allow_negative_cash,
    use_short_proceeds_for_longs: payload.constraints.use_short_proceeds_for_longs,
    short_collateral_required: payload.constraints.short_collateral_required,
    funding_limit: payload.constraints.funding_limit,
  };
  const clientWithoutAversion: Record<string, any> = {};
  for (const [k, v] of Object.entries(payload.client)) {
    if (k !== 'risk_aversion') clientWithoutAversion[k] = v;
  }

  const groups: Record<FingerprintGroup, unknown> = {
    plan: {
      preferences: payload.preferences,
      goals: payload.goals,
      flows: (payload as any).flows ?? {},
      client: clientWithoutAversion,
    },
    market,
    risk: {
      risk: payload.risk,
      constraints,
      risk_aversion: payload.client.risk_aversion,
    },
    alpha_threshold: {
      short_alpha_threshold: payload.risk?.short_alpha_threshold ?? -0.025,
    },
    shock: payload.stress,
    policy: payload.policy,
    international: {
      cad_rf: payload.international?.cad_rf ?? 0.03,
      usd_rf: payload.international?.usd_rf ?? 0.05,
      uip_beta: payload.international?.uip_beta ?? -0.565,
    },
    hedge: {
      hedge_ratio: payload.international?.hedge_ratio ?? 0,
    },
  };

  return {
    plan: sha256Sync(stableStringify(groups.plan)),
    market: sha256Sync(stableStringify(groups.market)),
    risk: sha256Sync(stableStringify(groups.risk)),
    alpha_threshold: sha256Sync(stableStringify(groups.alpha_threshold)),
    shock: sha256Sync(stableStringify(groups.shock)),
    policy: sha256Sync(stableStringify(groups.policy)),
    international: sha256Sync(stableStringify(groups.international)),
    hedge: sha256Sync(stableStringify(groups.hedge)),
  };
}

export function invalidatedModules(
  previous: Record<FingerprintGroup, string> | null,
  current: Record<FingerprintGroup, string>
): Set<ModelName> {
  if (!previous) return new Set();
  const changed = new Set<FingerprintGroup>();
  for (const k of Object.keys(current) as FingerprintGroup[]) {
    if (current[k] !== previous[k]) changed.add(k);
  }
  const models = new Set<ModelName>();
  if (changed.has('plan')) {
    for (const m of [
      'client_profile',
      'cashflows',
      'required_return',
      'optimization',
      'risk_metrics',
      'benchmark',
      'stress_test',
      'rebalancing',
      'international_finance',
    ] as ModelName[]) {
      models.add(m);
    }
  }
  if (changed.has('market')) {
    for (const m of [
      'market_data',
      'return_risk',
      'optimization',
      'risk_metrics',
      'benchmark',
      'stress_test',
      'rebalancing',
      'international_finance',
    ] as ModelName[]) {
      models.add(m);
    }
  }
  if (changed.has('risk')) {
    for (const m of [
      'optimization',
      'risk_metrics',
      'benchmark',
      'stress_test',
      'rebalancing',
      'international_finance',
    ] as ModelName[]) {
      models.add(m);
    }
  }
  if (changed.has('alpha_threshold')) {
    for (const m of [
      'return_risk',
      'optimization',
      'risk_metrics',
      'benchmark',
      'stress_test',
      'rebalancing',
      'international_finance',
    ] as ModelName[]) {
      models.add(m);
    }
  }
  if (changed.has('shock')) {
    for (const m of ['stress_test', 'rebalancing', 'risk_metrics'] as ModelName[]) {
      models.add(m);
    }
  }
  if (changed.has('policy')) {
    for (const m of ['rebalancing', 'risk_metrics'] as ModelName[]) {
      models.add(m);
    }
  }
  if (changed.has('international')) {
    for (const m of ['international_finance', 'stress_test', 'rebalancing'] as ModelName[]) {
      models.add(m);
    }
  }
  if (changed.has('hedge')) {
    for (const m of ['stress_test', 'rebalancing'] as ModelName[]) {
      models.add(m);
    }
  }
  return models;
}

export function validatePortfolioTable(result: ModelResult): Array<Record<string, any>> {
  const weights = result?.weights;
  if (!Array.isArray(weights) || weights.length === 0) return [];
  let sum = 0;
  for (const row of weights) {
    if (!row || typeof row.ticker !== 'string' || typeof row.weight !== 'number' || !Number.isFinite(row.weight)) {
      throw new Error('weights requires finite ticker and weight columns');
    }
    sum += row.weight;
  }
  if (Math.abs(sum - 1) > 0.001) {
    throw new Error('Net portfolio weights must sum to 1, including cash / borrowing.');
  }
  return weights;
}
