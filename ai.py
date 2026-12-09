"""Website AI adapter; tool definitions and financial calls live in PROJECT.ipynb."""
from master_loader import load_master


def respond(api_key, model, messages, workspace, client=None):
    return load_master().ai.respond(api_key, model, messages, workspace, client=client)
