"""Date alignment and daily price-return transformations."""
import pandas as pd
import numpy as np

def _dated_frame(rows):
    frame = pd.DataFrame(rows)
    dates = pd.to_datetime(frame.pop("date"), format="%Y-%m-%d", errors="raise")
    if dates.isna().any() or dates.duplicated().any():
        raise ValueError("Use one valid row per date (YYYY-MM-DD).")
    return frame.set_index(dates.rename("date")).sort_index()

def _daily_returns(prices):
    return prices.pct_change(fill_method=None).dropna()

def _aligned_prices(prices, tickers):
    panel = prices.loc[:, list(dict.fromkeys(tickers))].dropna()
    if len(panel) < 4 or not np.isfinite(panel.to_numpy()).all() or (panel <= 0).any().any():
        raise ValueError("Supply at least four common dates with finite positive adjusted prices.")
    return panel

