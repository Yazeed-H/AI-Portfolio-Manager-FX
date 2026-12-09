"""Website entry point. Financial definitions are loaded from PROJECT.ipynb."""
import json
from pathlib import Path
import sys
import streamlit as st

APP_DIR = Path(__file__).resolve().parent
if str(APP_DIR) not in sys.path:
    sys.path.insert(0, str(APP_DIR))

from master_loader import master_revision
from styles import apply_styles
from state import initialize_state, secret, snapshot, invalidate
import client, portfolio, risk

st.set_page_config(page_title="Universal | Portfolio Manager",page_icon="🌐",layout="wide")
revision = master_revision()
initialize_state(revision)
apply_styles()

with st.sidebar:
    st.markdown('<div class="brand">▥ UNIVERSAL</div>',unsafe_allow_html=True)
    st.caption('Investment research workspace')
    st.divider()
    page=st.radio('Workspace',['Client & AI','Portfolio','Risk & Rebalancing'],label_visibility='collapsed')
    st.divider()
    st.toggle('Preview illustrative portfolio',key='demo',help='Shows sample holdings and metrics, never calculated client results.')
    server_key=secret('OPENAI_API_KEY')
    with st.expander('Connect AI', expanded=not bool(server_key or st.session_state.get('session_openai_key'))):
        session_key=st.text_input('OpenAI API key',type='password',key='session_openai_key',
            help='Kept only for this Streamlit session. Never included in exported plans.')
        st.caption('Use your own OpenAI API key. API usage is billed separately from ChatGPT.')
        st.link_button('Get an OpenAI API key','https://platform.openai.com/api-keys')
    key=session_key.strip() or server_key
    enabled=str(secret('ENABLE_AI',True)).lower() in {'true','1','yes'}
    model=secret('OPENAI_MODEL','gpt-4.1')
    st.caption('AI key configured' if key and enabled else 'AI not connected · add a key above')
    st.caption(f'Master code: PROJECT.ipynb · {revision[:10]}')
    st.caption('Research simulation · no live trading')

invalidate()
if page=="Client & AI":
    client.render(key,enabled,model)
elif page=="Portfolio":
    portfolio.render()
else:
    risk.render()
invalidate()
st.divider()
st.download_button("Export plan & results",json.dumps(snapshot(),indent=2),"universal_plan.json","application/json")
st.caption("Session workspace · download your plan before closing.")
