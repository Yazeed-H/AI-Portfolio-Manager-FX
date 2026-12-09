"""Load financial definitions directly from the repository's single master notebook.

Only literal install_notebook_module(name, source) definitions are imported.
Notebook setup cells, pip magics, examples and downloads are never executed here.
"""
from __future__ import annotations

import ast
import hashlib
import importlib.abc
import importlib.machinery
import json
from pathlib import Path
import sys
import threading
import types

MASTER_PATH = Path(__file__).resolve().parents[1] / "PROJECT.ipynb"
MODULE_NAMES = (
    "cashflows", "required_return", "bond_yields", "bond_observations",
    "return_risk", "market_data", "client_profile", "risk_metrics",
    "optimization", "benchmark", "stress_test", "rebalancing", "engine", "ai",
)
_LOCK = threading.RLock()


def read_master(path=None):
    """Validate and compile every financial module before exposing any of them."""
    path = Path(MASTER_PATH if path is None else path)
    raw = path.read_bytes()
    notebook = json.loads(raw)
    if notebook.get("nbformat") != 4:
        raise ValueError("PROJECT.ipynb must be a version-4 notebook.")
    sources, helpers = {}, []
    for cell in notebook.get("cells", []):
        if cell.get("cell_type") != "code":
            continue
        source = "".join(cell.get("source", []))
        if cell.get("metadata", {}).get("econ9536_role") == "calculation_helpers":
            helper_source = "".join(line for line in source.splitlines(True)
                                    if not line.lstrip().startswith("%"))
            tree = ast.parse(helper_source)
            if any(not isinstance(node, (ast.Import, ast.ImportFrom, ast.FunctionDef,
                                         ast.ClassDef)) for node in tree.body):
                raise ValueError("Calculation helper cells may contain only imports and definitions.")
            helpers.append(helper_source)
            continue
        # The installer itself is not evaluated; its literal sources are extracted.
        if "install_notebook_module(" not in source:
            continue
        tree = ast.parse(source)
        for node in tree.body:
            if not isinstance(node, ast.Assign) or not isinstance(node.value, ast.Call):
                continue
            call = node.value
            if not isinstance(call.func, ast.Name) or call.func.id != "install_notebook_module":
                continue
            if len(call.args) != 2 or call.keywords:
                raise ValueError("Master module declarations must have two literal arguments.")
            name, code = map(ast.literal_eval, call.args)
            if name not in {"models." + value for value in MODULE_NAMES} or not isinstance(code, str):
                raise ValueError(f"Unexpected master module declaration: {name!r}.")
            if name in sources:
                raise ValueError(f"Duplicate master module: {name}.")
            sources[name] = code
    expected = {"models." + value for value in MODULE_NAMES}
    if set(sources) != expected:
        raise ValueError(f"Master module set is incomplete: {sorted(expected - set(sources))}.")
    sources["models.calculations"] = "\n\n".join(helpers)
    if not helpers:
        raise ValueError("Original calculation helper cells are missing.")
    for name, source in sources.items():
        compile(source, f"{path.name}:{name}", "exec")
    return hashlib.sha256(raw).hexdigest(), sources


class _NotebookImporter(importlib.abc.MetaPathFinder, importlib.abc.Loader):
    """Supply ordinary Python imports from the master, including reload support."""
    def find_spec(self, fullname, path=None, target=None):
        if fullname in self.sources:
            return importlib.machinery.ModuleSpec(fullname, self, origin=str(MASTER_PATH))
        return None

    def create_module(self, spec):
        return None

    def exec_module(self, module):
        module.__file__ = str(MASTER_PATH)
        module.__master_revision__ = self.revision
        exec(compile(self.sources[module.__name__], f"PROJECT.ipynb:{module.__name__}", "exec"),
             module.__dict__)


_IMPORTER = _NotebookImporter()
_IMPORTER.sources = {}
_IMPORTER.revision = None


def load_master():
    """Return the active package; a changed notebook reloads on the next app action."""
    import importlib
    with _LOCK:
        revision, sources = read_master()
        package = sys.modules.get("models")
        if package is not None and getattr(package, "__master_revision__", None) == revision:
            return package
        previous = {name: module for name, module in sys.modules.items()
                    if name == "models" or name.startswith("models.")}
        old_sources, old_revision = _IMPORTER.sources, _IMPORTER.revision
        if _IMPORTER not in sys.meta_path:
            sys.meta_path.insert(0, _IMPORTER)
        try:
            for name in previous:
                del sys.modules[name]
            package = types.ModuleType("models")
            package.__path__ = []
            package.__master_revision__ = revision
            package.__file__ = str(MASTER_PATH)
            package.__spec__ = importlib.machinery.ModuleSpec("models", loader=None, is_package=True)
            sys.modules["models"] = package
            _IMPORTER.sources, _IMPORTER.revision = sources, revision
            for name in MODULE_NAMES:
                importlib.import_module("models." + name)
            return package
        except Exception:
            for name in list(sys.modules):
                if name == "models" or name.startswith("models."):
                    del sys.modules[name]
            sys.modules.update(previous)
            _IMPORTER.sources, _IMPORTER.revision = old_sources, old_revision
            raise


def master_revision():
    return load_master().__master_revision__


def calculations():
    """Original public helper functions, imported lazily from their notebook cells."""
    import importlib
    load_master()
    return importlib.import_module("models.calculations")
