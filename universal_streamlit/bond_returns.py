"""Bond yield input assumptions; not a full bond-pricing model."""
from .common import _finite_number

def _bond_ytm(market_data, ticker):
    value = market_data.get("bond_ytm", {}).get(ticker)
    rate = _finite_number(value, f"{ticker} annual YTM (decimal)")
    if rate <= -1:
        raise ValueError(f"{ticker} annual YTM must be greater than -100%.")
    return rate
