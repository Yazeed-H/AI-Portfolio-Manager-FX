# Universal — AI Portfolio Manager

**`PROJECT.ipynb` is the single master code.** It contains the original calculation helpers and all financial model implementations. The Streamlit website reads those definitions directly; there is no duplicate financial code to synchronize.

Live app: https://ai-portfolio-manager-universal-ryan-ding.streamlit.app/

## Start locally

```bash
python -m pip install -r requirements.txt
python -m streamlit run universal_streamlit/app.py
```

The existing deployment entry point remains `universal_streamlit/app.py` on `main`.

## Connect AI

Open **Connect AI** in the website sidebar. Create your own key at https://platform.openai.com/api-keys and enter it in the masked **OpenAI API key** field. The key lasts for that Streamlit session and is excluded from plan exports and model payloads. ChatGPT subscriptions and API usage have separate billing.

For a persistent owner-managed deployment, set `OPENAI_API_KEY` in Streamlit's server Secrets instead. `ENABLE_AI` defaults to enabled when a key is supplied; an explicit `ENABLE_AI = false` disables it. `OPENAI_MODEL` defaults to `gpt-4.1`. Never commit a real key.

## Workflow

1. Enter the client profile, expenses, dated future goals and reviewed ticker universe. Apply AI-proposed profile changes before calculation.
2. AI forecasts annual **disposable income**, living expenses and other signed cash flows. Python deducts entered future goals exactly once in the specified years. Gross income is not automatically investable cash flow; tax calculations are outside scope.
3. Python calculates the **minimum feasible funding return**: no projected year may have negative wealth, and final wealth must meet or exceed the inheritance target. An earlier withdrawal may bind and leave a terminal surplus. A finite negative minimum is retained; the existing 0% convention applies when no attained minimum above −100% is needed.
4. Download adjusted Yahoo prices and historical **FRED DGS30** rates together. Estimate daily returns, annual covariance/volatility, CAPM beta and expected returns, AR(1) equity forecasts, and the existing SPY forecast. ^GSPC is the CAPM market benchmark; SPY is the forecast return comparator. Bonds use published ETF YTM.
5. Optimize mean–variance utility with the annual floor **max(required funding return, SPY forecast)**, client risk aversion, age adjustment, VaR/ES limits and funding constraints. The desired-return third floor and alpha penalty are absent.
6. Display portfolio beta, Sharpe, volatility, VaR/ES percentages and currency amounts, and SPY comparison.
7. Apply equity or bond yield shocks; propose restoring original target weights using post-shock wealth. Check the proposed portfolio's risk, funding and position rules. Passing proposals refresh risk metrics; failed proposals return reasons and no executable trade list. No real trades execute.

## Calculation choices

- Annual mean–variance utility is expected return minus `A_effective × variance / 2`, where `A_effective = A / age_factor`. The original age factors are 1.00 below 40, 0.85 at 40–59 and 0.70 from 60 onward.
- Equity short eligibility requires alpha **strictly below −2.5%** and client permission. A short signal permits a short; it does not force a position. Other equities may be held, included or excluded by the reviewed universe and optimizer. Bond ETFs are long-only.
- Borrowing and negative cash are prohibited. Short proceeds are segregated; long purchases plus 100% additional short collateral must fit within deployable wealth. Restricted cash earns the modeled cash-rate proxy; trading and borrow costs are excluded under the existing project assumptions.
- DGS30 percentages are converted to annual decimals and forward-filled across missing quotation days, never backfilled from future quotes. CAPM, cash returns and Sharpe use the same downloaded rate. DGS30 is the chosen project proxy; a traded bond ETF is not treated as risk-free cash. Non-USD use is explicitly labeled as a US-yield proxy assumption.
- With annual mean `mu`, annual volatility `sigma`, horizon `h = trading_days / 252`, and confidence `c`, the existing normal loss model uses `VaR = max(z(c)*sigma*sqrt(h)-h*mu, 0)` and `ES = max(phi(z(c))/(1-c)*sigma*sqrt(h)-h*mu, 0)`. Amounts multiply these fractions by net portfolio value.
- Bond stress uses published duration when available and otherwise the labeled maturity-to-duration assumptions: ≤5 years→3, ≤10→7, ≤15→10, >15→15. Assumed maturity can be entered in Portfolio controls. Convexity is excluded.
- Post-rebalancing checks retain the original forecasts, covariance and funding-return floor. They do not estimate a stressed distribution or redo the lifetime funding plan. Identical restored weights can have unchanged percentage VaR/ES with changed currency amounts.
- FX analytics are outside this update; the existing price-currency conversion is preserved and FX stress is held at zero. Frequency controls are preferences, not a background scheduler.

## Editing and code map

| File | Responsibility |
|---|---|
| `PROJECT.ipynb` | All financial formulas, data retrieval, AI tools and ten registered model implementations |
| `universal_streamlit/master_loader.py` | Imports literal financial definitions from the master; skips setup, magics and example execution |
| `universal_streamlit/engine.py`, `ai.py` | Thin adapters to the active master definitions |
| `universal_streamlit/app.py`, `client.py`, `portfolio.py`, `risk.py` | Existing pages and controls |
| `universal_streamlit/state.py`, `actions.py` | Public input payload, stored results and dependent-result invalidation |
| `universal_streamlit/charts.py`, `styles.py`, `targets.py`, `validation.py` | Display and interface helpers |
| `tests/` | Model, funding, loader and real Streamlit framework checks |

The ten model names are `client_profile`, `cashflows`, `required_return`, `market_data`, `return_risk`, `optimization`, `risk_metrics`, `benchmark`, `stress_test`, and `rebalancing`.

Use `engine.run_model(name, payload)`, store the result in `payload['results'][name]`, and invalidate dependent results when an upstream model changes. The website does this through `actions.run()`. AI uses the same model registry and keeps full market history in Python instead of repeatedly sending it to the language model.

Original public notebook helpers, including `calculate_betas`, `risky_allocation` and `calculate_portfolio_beta`, remain available in the notebook and through `master_loader.calculations()`. Edit the relevant master cell and commit `PROJECT.ipynb`; no export/build step is needed. A changed master revision reloads on the next website action and clears old calculation results.

## Validation and external services

```bash
python -m pip install -r requirements-dev.txt
python -m pytest tests -q
```

The suite covers the complete model/tool workflow, entered goals, interim funding constraints, terminal surplus, negative required returns, original helpers, direct notebook loading/reloading, actual Streamlit pages/buttons, masked key handling, stale-result rejection, short/funding constraints and risk formulas. Market/AI fixtures make these checks repeatable without paid API usage.

Live Yahoo downloading succeeded during integration validation. This execution environment returned an upstream HTTP 503 when requesting FRED downloads; no manual rate was substituted. Real OpenAI calls require the user's key and were not made during validation. Data-provider or API failures are displayed explicitly and do not produce invented portfolio results.

Sources: [FRED DGS30](https://fred.stlouisfed.org/series/DGS30), [OpenAI API keys](https://help.openai.com/en/articles/4936850-where-do-i-find-my-openai-api-key), [API billing](https://help.openai.com/en/articles/9039756-managing-billing-for-chatgpt-and-the-api-platform).
