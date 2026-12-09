from pathlib import Path
import runpy
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import master_loader
master_loader.MASTER_PATH = ROOT / "PROJECT.ipynb"

runpy.run_path(str(ROOT / "app.py"), run_name="__main__")
