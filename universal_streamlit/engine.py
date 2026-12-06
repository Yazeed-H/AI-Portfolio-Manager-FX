"""Registered model dispatch; financial formulas live in models/."""
import importlib
import json

MODULES = {
 'client_profile': 'Age / risk preferences → constraints',
 'cashflows': 'Income / expenses → annual net investment flows',
 'required_return': 'Cash-flow discounting → required return',
 'market_data': 'Yahoo or uploaded data → return history',
 'return_risk': 'Beta / forecasts / covariance',
 'optimization': 'Constraints and forecasts → portfolio weights',
 'risk_metrics': 'VaR / ES',
 'stress_test': 'Equity / bond yield / FX shocks → stressed portfolio',
 'rebalancing': 'Policy and holdings → hold / rebalance decision',
 'benchmark': 'Comparable performance results',
}

def run_model(module, payload):
    if module not in MODULES:
        raise ValueError('Unknown model module')
    try:
        adapter = importlib.import_module(module)
    except ModuleNotFoundError as exc:
        if exc.name == module:
            return {'status':'not_connected','message':f'Team model not connected: add {module}.py with run(payload).'}
        raise
    runner = getattr(adapter, 'run', None)
    if not callable(runner):
        return {'status': 'not_connected', 'module': module,
                'message': 'Your team model has not been connected yet.'}
    result = runner(payload)
    if not isinstance(result, dict) or result.get('status') not in {'ok', 'not_connected', 'infeasible', 'error'}:
        raise ValueError('Model must return a dict with status ok/not_connected/infeasible/error.')
    json.dumps(result, allow_nan=False)
    return result
