# Universal — modular version

See ../CODE_MAP.md for the new file responsibilities and upload instructions.
The entry point remains universal_streamlit/app.py. AI configuration remains in Streamlit Secrets.

# Universal — Streamlit

Three pages: Client & AI; Portfolio (Overview and Detailed Holdings); Risk & Rebalancing.

Run `python -m pip install -r requirements.txt`, then `python -m streamlit run app.py` from this folder. For the existing GitHub folder layout, replace the contents of atlas_streamlit with these files; retain Streamlit entry atlas_streamlit/app.py.

Set OPENAI_API_KEY, ENABLE_AI=true and optionally OPENAI_MODEL in Streamlit server Secrets. No key is included. AI can propose editable assumptions and call registered model adapters; proposals require Apply before use. Live API access depends on your key and billing.

Financial adapters remain placeholders pending team code. No financial results are fabricated. The sidebar illustrative preview uses clearly labelled sample holdings; exports never include those sample results.

Tax and code uploads removed. Code integration happens in GitHub. The app has session storage only. Download plan JSON to retain a record; import/restore is not implemented. No automatic trading or background monitoring.

Initial wealth INCLUDES emergency reserve; deployable wealth = wealth minus reserve. All returns and risks must use the same currency and horizon. Cash-flow models must explicitly determine disposable income rather than investing gross salary.

See MODEL_CONTRACTS.md for model outputs.
