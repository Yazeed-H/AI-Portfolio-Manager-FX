"""Portfolio-output validation shared by the interface."""
def portfolio_table(result):
    """Validate before displaying weights; support short positions without a misleading pie."""
    import pandas as pd
    df = pd.DataFrame(result.get('weights', []))
    if df.empty:
        return df
    if not {'ticker', 'weight'}.issubset(df.columns):
        raise ValueError('weights requires ticker and weight columns')
    df['weight'] = pd.to_numeric(df['weight'], errors='raise')
    import math
    if any(not math.isfinite(x) for x in df.weight):
        raise ValueError('Weights must be finite')
    if abs(df.weight.sum() - 1) > 0.001:
        raise ValueError('Net portfolio weights must sum to 1, including cash / borrowing.')
    return df
