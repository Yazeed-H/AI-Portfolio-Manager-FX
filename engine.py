"""Website adapter; all financial implementations are read from PROJECT.ipynb."""
from master_loader import load_master

MODULES = load_master().engine.MODULES


def run_model(module, payload):
    return load_master().engine.run_model(module, payload)


def invalidate_dependents(results, module):
    return load_master().engine.invalidate_dependents(results, module)
