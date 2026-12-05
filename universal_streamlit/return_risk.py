"""Combine equity and bond estimates for the optimizer."""
import json
import pandas as pd
from .common import TRADING_DAYS,CAPM_BENCHMARK,PORTFOLIO_BENCHMARK,_finite_number
from .price_returns import _dated_frame,_daily_returns,_aligned_prices
from .equity_returns import forecast_equities
from .bond_returns import _bond_ytm

def run(payload: dict) -> dict:
    """Estimate equity and bond returns and a covariance matrix for the optimizer."""
    market_data = payload.get("results", {}).get("market_data", {})
    if market_data.get("status") != "ok":
        return {"status": "not_connected", "message": "Run market_data successfully first."}

    try:
        currency = payload["client"]["base_currency"]
        if market_data["currency"] != currency:
            raise ValueError("Adjusted prices must use the client's base currency.")

        tickers = list(dict.fromkeys(payload["market"]["reviewed_tickers"]))
        if not tickers:
            raise ValueError("Apply at least one reviewed equity ticker.")
        asset_classes = market_data["asset_classes"]
        unsupported = [
            ticker for ticker in tickers if asset_classes.get(ticker) not in {"Equity", "Bond"}
        ]
        if CAPM_BENCHMARK in tickers or unsupported:
            raise ValueError("Classify reviewed assets as Equity or Bond; ^GSPC is benchmark data.")

        equities = [ticker for ticker in tickers if asset_classes[ticker] == "Equity"]
        bonds = [ticker for ticker in tickers if asset_classes[ticker] == "Bond"]
        bond_yields = {ticker: _bond_ytm(market_data, ticker) for ticker in bonds}
        prices = _dated_frame(market_data["adjusted_close"]).astype(float)
        columns = [*tickers, PORTFOLIO_BENCHMARK]
        if equities:
            columns.append(CAPM_BENCHMARK)

        if bonds:
            prices = _aligned_prices(prices, columns)
        if equities:
            if market_data["risk_free_currency"] != currency:
                raise ValueError("Risk-free rates must use the client's base currency.")
            rates = _dated_frame(market_data["risk_free_rates"])["rate"].astype(float)
            result = forecast_equities(
                prices[equities], prices[CAPM_BENCHMARK], rates, prices[PORTFOLIO_BENCHMARK]
            )
        else:
            spy_return = _daily_returns(prices[PORTFOLIO_BENCHMARK]).mean() * TRADING_DAYS
            result = {
                "status": "ok",
                "return_basis": "annual_nominal_base_currency",
                "as_of_date": prices.index[-1].date().isoformat(),
                "benchmark_ticker": PORTFOLIO_BENCHMARK,
                "benchmark_expected_return": float(spy_return),
                "estimates": [],
            }

        if bonds:
            estimates = {row["ticker"]: row for row in result["estimates"]}
            for ticker, annual_yield in bond_yields.items():
                estimates[ticker] = {
                    "ticker": ticker,
                    "asset_class": "Bond",
                    "forecast_return": annual_yield,
                    "forecast_method": "Supplied YTM with unchanged yields and FX",
                    "capm_return": None,
                    "beta": None,
                    "expected_alpha": None,
                }
            result["estimates"] = [estimates[ticker] for ticker in tickers]
            covariance = _daily_returns(prices[tickers]).cov() * TRADING_DAYS
            result["annual_covariance"] = {
                "tickers": tickers,
                "values": covariance.to_numpy().tolist(),
            }
            result["forecast_method"] = (
                "Equity historical daily mean annualized by 252; bond YTM with unchanged yields and FX"
                if equities else "Bond YTM with unchanged yields and FX"
            )

        result["currency"] = currency
        json.dumps(result, allow_nan=False)
        return result
    except (AttributeError, KeyError, TypeError, ValueError, OverflowError) as error:
        return {"status": "error", "message": f"Return forecasts unavailable: {error}"}
