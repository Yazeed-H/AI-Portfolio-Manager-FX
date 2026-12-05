"""Shared constants and numerical validation."""
import math
TRADING_DAYS=252
CAPM_BENCHMARK="^GSPC"
PORTFOLIO_BENCHMARK="SPY"

def _finite_number(value, label):
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
        raise ValueError(f"{label} must be a finite number.")
    return float(value)
