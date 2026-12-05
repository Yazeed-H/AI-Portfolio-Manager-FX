"""Equity historical-mean forecasts, CAPM beta and expected alpha."""
import numpy as np
import pandas as pd
from .common import TRADING_DAYS,CAPM_BENCHMARK,PORTFOLIO_BENCHMARK
from .price_returns import _daily_returns

def forecast_equities(assets, benchmark, rf, spy):
    """Use dated adjusted prices and dated annual risk-free rates in one currency."""
    assets = assets.sort_index().dropna()
    benchmark = benchmark.squeeze("columns") if isinstance(benchmark, pd.DataFrame) else benchmark
    benchmark = benchmark.sort_index().dropna()
    spy = spy.sort_index().dropna()
    for series in (assets, benchmark, spy):
        values = series.to_numpy(dtype=float)
        if not np.isfinite(values).all() or (values <= 0).any():
            raise ValueError("Adjusted prices must be finite and positive.")
    if min(len(assets), len(benchmark), len(spy)) < 4:
        raise ValueError("Supply at least four daily prices per series.")

    asset_returns = _daily_returns(assets)
    market_returns = _daily_returns(benchmark)
    spy_returns = _daily_returns(spy)

    # Use a common price date as the forecasting cutoff across all inputs.
    cutoff = min(series.index[-1] for series in (asset_returns, market_returns, spy_returns))
    asset_returns = asset_returns.loc[:cutoff]
    market_returns = market_returns.loc[:cutoff]
    spy_returns = spy_returns.loc[:cutoff]
    rf = rf.sort_index().loc[:cutoff].dropna()
    if rf.empty or not np.isfinite(rf.to_numpy(dtype=float)).all() or (rf < -1).any():
        raise ValueError("Supply valid annual decimal risk-free rates through the sample.")

    joined = pd.concat(
        [asset_returns, market_returns.rename("market_return"), (rf / TRADING_DAYS).rename("rf")],
        axis=1,
        join="inner",
    ).dropna()
    if min(len(joined), len(spy_returns)) < 3:
        raise ValueError("Need at least three matched daily CAPM observations and three SPY returns.")

    excess_market = joined["market_return"] - joined["rf"]
    market_variance = excess_market.var()
    if market_variance <= 0:
        raise ValueError("Market excess returns must vary to estimate CAPM beta.")

    annual_rf = float(rf.iloc[-1])
    annual_market = float(TRADING_DAYS * market_returns.mean())
    forecasts = asset_returns.mean() * TRADING_DAYS
    betas = {
        ticker: (joined[ticker] - joined["rf"]).cov(excess_market) / market_variance
        for ticker in assets.columns
    }
    estimates = []
    for ticker, beta in betas.items():
        forecast = float(forecasts[ticker])
        capm_return = annual_rf + float(beta) * (annual_market - annual_rf)
        estimates.append({
            "ticker": ticker,
            "asset_class": "Equity",
            "forecast_return": forecast,
            "capm_return": capm_return,
            "beta": float(beta),
            "expected_alpha": forecast - capm_return,
        })

    return {
        "status": "ok",
        "return_basis": "annual_nominal_base_currency",
        "forecast_method": "Historical daily mean annualized by 252",
        "as_of_date": cutoff.date().isoformat(),
        "capm_benchmark_ticker": CAPM_BENCHMARK,
        "capm_market_expected_return": annual_market,
        "benchmark_ticker": PORTFOLIO_BENCHMARK,
        "benchmark_expected_return": float(TRADING_DAYS * spy_returns.mean()),
        "estimates": estimates,
        "annual_covariance": {
            "tickers": assets.columns.tolist(),
            "values": (asset_returns.cov() * TRADING_DAYS).to_numpy().tolist(),
        },
    }
