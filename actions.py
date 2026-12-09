"""Buttons call model adapters and display their status."""
import streamlit as st
from engine import run_model, invalidate_dependents
from state import invalidate, snapshot

def run(module):
    invalidate()
    try:r=run_model(module,snapshot())
    except Exception as e:r={'status':'error','message':str(e)}
    invalidate_dependents(st.session_state.results, module)
    st.session_state.results[module]=r
    if module == 'rebalancing' and r.get('status') == 'ok':
        st.session_state.results['risk_metrics'] = run_model('risk_metrics', snapshot())
    if r['status']!='ok':st.warning(r.get('message','Model unavailable'))
    return r

def result(module):
    r=st.session_state.results.get(module)
    if r:
        with st.expander(module.replace('_',' ').title()+' · '+r['status']):st.json(r)
