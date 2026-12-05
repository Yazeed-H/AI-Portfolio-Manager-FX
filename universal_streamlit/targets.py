"""Required, desired and SPY annual return-floor policy."""
import math

def finite_return(value):
    return isinstance(value,(float,int)) and not isinstance(value,bool) and math.isfinite(value)

def return_targets(required_result, custom_enabled, desired_percent, benchmark_result=None):
    required=required_result.get('required_return') if required_result.get('status')=='ok' else None
    if not finite_return(required):required=None
    benchmark_result=benchmark_result or {}
    benchmark=benchmark_result.get('benchmark_expected_return') if benchmark_result.get('status')=='ok' else None
    if not finite_return(benchmark):benchmark=None
    desired=desired_percent/100 if custom_enabled else None
    ready=required is not None and benchmark is not None
    minimum=max([required,benchmark]+([desired] if desired is not None else [])) if ready else None
    return {'required_return':required,'desired_return':desired,'benchmark_expected_return':benchmark,
            'minimum_expected_return':minimum,'return_target_status':'ready' if ready else 'awaiting_required_return_or_benchmark',
            'return_basis':'annual_nominal_base_currency','benchmark_ticker':'SPY'}
