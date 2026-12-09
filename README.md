# Website entry point

From the repository root:

```bash
python -m pip install -r requirements.txt
python -m streamlit run universal_streamlit/app.py
```

Financial implementations are loaded directly from `../PROJECT.ipynb` by `master_loader.py`. Edit the master notebook to change the calculations. There is no separate `models/` or `core/` financial implementation to update.

See the root [README](../README.md) for the workflow, AI connection, assumptions and tests.
