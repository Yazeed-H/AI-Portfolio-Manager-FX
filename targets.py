"""Website return-floor display adapter to the policy in PROJECT.ipynb."""
from master_loader import load_master


def return_targets(required_result, custom_enabled=False, desired_percent=None, benchmark_result=None):
    return load_master().required_return.return_targets(
        required_result, custom_enabled, desired_percent, benchmark_result)
