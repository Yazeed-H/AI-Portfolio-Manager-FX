# Team model integration

Each models/<module>.py exports run(payload) returning a JSON-serializable dict with status ok, not_connected, infeasible, or error. Models receive the full version 2 workspace snapshot, including prior results. Implement cashflows, required_return, market_data, return_risk, optimization, risk_metrics, stress_test, rebalancing, benchmark and client_profile. No executable uploads.

Optimization output: weights is a list of {ticker, asset_class, weight}; class names Equity, Bond, Cash. Signed weights must sum to 1, including cash/borrowing. Optional fields per holding: forecast_return, capm_return, beta. Use null when equity CAPM does not apply. Optional headline fields expected_return_display, beta_display, sharpe_display; currency_exposure list and rationale text.

Required return: display_value. Risk metrics: volatility_display, var_display, es_display. Stress test: comparison list of rows, calibrated stressed risk only if distribution model supports it. Rebalancing: trades list. All numeric returns in decimal, all money in base currency unless explicitly labelled. Emergency reserve is outside the optimized deployable portfolio.

Expected alpha must compare same-horizon independent forecasts and required returns. Short directions and exposure constraints belong in optimization. Bond forecasts need appropriate bond models. VaR/ES preferences include loss limits AND separate confidence/horizon. Scenario shocks alone do not identify stressed VaR/ES.

## Fixed funding policy
Client controls allow_short (default false). allow_borrowing=false and allow_negative_cash=false are fixed. If shorts are allowed, segregate short-sale proceeds; they cannot finance long purchases. Long purchases plus the model’s explicit short-collateral requirement must fit within deployable_wealth; the emergency reserve is unavailable. Do not use net weights summing to one as proof that funding constraints pass. State the collateral assumption and return infeasible if no funded portfolio meets all requirements. These rules must be implemented in the optimization and rebalancing adapters; interface flags alone do not enforce them.

## Required and desired returns
required_return adapter must return status=ok, required_return as a finite numeric annual nominal base-currency decimal (e.g. 0.06), and optionally display_value. Do not parse a display string. Client custom-return switch enables desired_return; otherwise it is null. constraints.minimum_expected_return = max(required_return, desired_return) when enabled, or required_return otherwise. Until valid DCF output exists, minimum_expected_return remains null and return_target_status is awaiting_required_return. Optimization must stop and request DCF, not substitute zero or ignore funding needs. Enforce this minimum together with VaR/ES, funding and short-sale constraints, and preserve infeasible outcomes.
