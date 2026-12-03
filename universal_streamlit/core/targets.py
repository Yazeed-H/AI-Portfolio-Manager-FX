"""Return-target policy. Annual nominal returns in base currency, as decimals."""
import math

def return_targets(required_result, custom_enabled, desired_percent):
    required = required_result.get('required_return') if required_result.get('status') == 'ok' else None
    if isinstance(required, bool) or not isinstance(required, (float, int)) or not math.isfinite(required):
        required = None
    desired = desired_percent / 100 if custom_enabled else None
    minimum = max(required, desired) if required is not None and desired is not None else required
    return {'required_return':required, 'desired_return':desired, 'minimum_expected_return':minimum,
            'return_target_status':'ready' if required is not None else 'awaiting_required_return',
            'return_basis':'annual_nominal_base_currency'}
