export type ModelStatus = 'ok' | 'not_connected' | 'infeasible' | 'error';

export type ModelName =
  | 'client_profile'
  | 'cashflows'
  | 'required_return'
  | 'market_data'
  | 'return_risk'
  | 'optimization'
  | 'risk_metrics'
  | 'stress_test'
  | 'rebalancing'
  | 'benchmark'
  | 'international_finance';

export interface GoalItem {
  purpose: string;
  year: number;
  amount: number;
}

export interface AssetSetting {
  asset_class: 'Auto' | 'Equity' | 'Bond' | 'Commodity' | 'Alternative';
  assumed_maturity_years: number;
}

export interface ClientState {
  age: number;
  risk_aversion: number;
  wealth: number;
  income: number;
  horizon: number;
  retirement_age: number;
  currency: 'CAD' | 'USD';
  reserve: number;
  esg: number;
  universe: 'US only' | 'International';
  expenses: number;
  wage_growth: number;
  expense_growth: number;
  inheritance: number;
  preferences: string;
  tickers: string;
  demo: boolean;
  allow_short: boolean;
  custom_return: boolean;
  desired_return_pct: number;
  confidence: number;
  risk_days: number;
  max_var: number;
  max_es: number;
  short_alpha_pct: number;
  rf: number;
  inflation: number;
  frequency: 'Monthly' | 'Quarterly' | 'Semiannual' | 'Annual' | 'Trigger only';
  after_shock: boolean;
  eq_shock: number;
  yield_shock: number;
  fx_shock: number;
  commodity_shock?: number;
  hedge_ratio: number;
  cad_rf_pct: number;
  usd_rf_pct: number;
  uip_beta: number;
  goals: GoalItem[];
  asset_settings: Record<string, AssetSetting>;
}

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export type ProposableClientField =
  | 'age'
  | 'risk_aversion'
  | 'wealth'
  | 'income'
  | 'horizon'
  | 'retirement_age'
  | 'currency'
  | 'reserve'
  | 'esg'
  | 'universe'
  | 'allow_short'
  | 'preferences'
  | 'expenses'
  | 'wage_growth'
  | 'expense_growth'
  | 'inheritance'
  | 'goals'
  | 'confidence'
  | 'risk_days'
  | 'max_var'
  | 'max_es'
  | 'short_alpha_pct'
  | 'tickers';

export interface AssumptionProposal {
  status: 'ok';
  values: Partial<Pick<ClientState, ProposableClientField>>;
  rationale: string;
  message: string;
}

export interface ModelResult {
  status: ModelStatus;
  message?: string;
  [key: string]: any;
}

export interface WorkspacePayload {
  schema_version: string;
  client: {
    age: number;
    risk_aversion: number;
    wealth: number;
    annual_gross_income: number;
    horizon_years: number;
    retirement_age: number;
    base_currency: 'CAD' | 'USD';
    emergency_reserve: number;
    wealth_includes_reserve: boolean;
    deployable_wealth: number;
    esg_strength: number;
    annual_expenses: number;
    wage_growth: number;
    expense_growth: number;
    inheritance_target: number;
  };
  preferences: string;
  market: {
    universe: string;
    reviewed_tickers: string[];
    risk_free_rate: number | null;
    inflation: number;
    forecast_method: string;
    fx_quote: string;
    asset_classes: Record<string, string>;
    bond_assumed_maturities: Record<string, number>;
  };
  risk: {
    confidence: number;
    horizon_trading_days: number;
    max_var: number;
    max_es: number;
    short_alpha_threshold?: number;
  };
  constraints: {
    allow_short: boolean;
    allow_borrowing: boolean;
    allow_negative_cash: boolean;
    use_short_proceeds_for_longs: boolean;
    short_collateral_required: boolean;
    funding_limit: string;
    required_return: number | null;
    desired_return: number | null;
    benchmark_expected_return: number | null;
    minimum_expected_return: number | null;
    return_target_status: string;
    return_basis: string;
    benchmark_ticker: string;
    use_custom_return_target: boolean;
  };
  policy: {
    rebalance_frequency: string;
    shock_review: boolean;
  };
  stress: {
    equity_return: number;
    yield_delta_bps: number;
    fx_return: number;
    commodity_return?: number;
  };
  international?: {
    hedge_ratio: number;
    cad_rf: number;
    usd_rf: number;
    uip_beta: number;
  };
  goals: GoalItem[];
  results: Record<string, ModelResult>;
}
