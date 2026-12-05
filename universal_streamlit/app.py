"""Universal entry point: layout and navigation only."""
import json
import streamlit as st
from ui.styles import apply_styles
from ui.state import initialize_state, secret, snapshot, invalidate
from ui import client, portfolio, risk

st.set_page_config(page_title="Universal | Portfolio Manager",page_icon="🌐",layout="wide")
initialize_state()
apply_styles()

with st.sidebar:
    st.markdown('<div class="brand">▥ UNIVERSAL</div>',unsafe_allow_html=True)
    st.caption('Investment research workspace')
    st.divider()
    page=st.radio('Workspace',['Client & AI','Portfolio','Risk & Rebalancing'],label_visibility='collapsed')
    st.divider()
    st.toggle('Preview illustrative portfolio',key='demo',help='Shows sample holdings and metrics, never calculated client results.')
    key=secret('OPENAI_API_KEY');enabled=str(secret('ENABLE_AI',False)).lower() in {'true','1','yes'}
    model=secret('OPENAI_MODEL','gpt-4.1')
    st.caption('AI connected' if key and enabled else 'AI not connected · configure server Secrets')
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
st.caption("Session workspace · download your plan before closing. Model code is maintained in GitHub.")
