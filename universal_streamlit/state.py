"""Client inputs, workspace snapshots and calculation invalidation."""
import hashlib
import json
import os
import streamlit as st
from core.targets import return_targets

DEFAULTS={'age':35,'risk_aversion':3.0,'wealth':250000.0,'income':90000.0,'horizon':25,'retirement_age':65,'currency':'CAD','reserve':30000.0,'esg':0,'expenses':45000.0,'wage_growth':2.0,'expense_growth':2.0,'inheritance':0.0,'messages':[],'results':{},'proposals':[],'preferences':'','tickers':'','demo':False,'allow_short':False,'custom_return':False,'desired_return_pct':8.0,'risk_days':21,'max_var':10.0,'max_es':15.0,'rf':3.0,'inflation':2.0,'frequency':'Quarterly','after_shock':True,'eq_shock':-20.0,'yield_shock':100,'fx_shock':5.0}

def initialize_state():
    import copy
    for k,v in DEFAULTS.items():
        if k not in st.session_state: st.session_state[k]=copy.deepcopy(v)
    for k in list(DEFAULTS)+['universe','confidence']:
        if k in st.session_state: st.session_state[k]=st.session_state[k]

def secret(k,d=''):
    try:return st.secrets.get(k,os.getenv(k,d))
    except (FileNotFoundError,KeyError):return os.getenv(k,d)

def apply_proposal(p):
    for k,v in p.get('values',{}).items():
        if k in {'risk_aversion','expenses','wage_growth','expense_growth','reserve','tickers'}:st.session_state[k]=v
    st.session_state.proposals=[]
    st.session_state.results={}

def snapshot():
    s=st.session_state
    payload = {'schema_version':'2.0','client':{'age':s.age,'risk_aversion':s.risk_aversion,'wealth':s.wealth,'annual_gross_income':s.income,'horizon_years':s.horizon,'retirement_age':s.retirement_age,'base_currency':s.currency,'emergency_reserve':s.reserve,'wealth_includes_reserve':True,'deployable_wealth':max(0,s.wealth-s.reserve),'esg_strength':s.esg,'annual_expenses':s.expenses,'wage_growth':s.wage_growth/100,'expense_growth':s.expense_growth/100,'inheritance_target':s.inheritance},'preferences':s.preferences,'market':{'universe':s.get('universe','US only'),'reviewed_tickers':[t.strip().upper() for t in s.tickers.split(',') if t.strip()],'risk_free_rate':s.get('rf',3.0)/100,'inflation':s.get('inflation',2.0)/100,'forecast_method':'Team model pending','fx_quote':'CAD per USD'},'risk':{'confidence':s.get('confidence',0.95),'horizon_trading_days':s.get('risk_days',21),'max_var':s.get('max_var',10.0)/100,'max_es':s.get('max_es',15.0)/100},'constraints':{'allow_short':s.allow_short,'allow_borrowing':False,'allow_negative_cash':False,'use_short_proceeds_for_longs':False,'short_collateral_required':True,'funding_limit':'deployable_wealth'},'policy':{'rebalance_frequency':s.get('frequency','Quarterly'),'shock_review':s.get('after_shock',True)},'stress':{'equity_return':s.get('eq_shock',-20.0)/100,'yield_delta_bps':s.get('yield_shock',100),'fx_return':s.get('fx_shock',5.0)/100},'goals':s.get('goals',[]),'results':dict(s.results)}
    payload['constraints'].update(return_targets(s.results.get('required_return',{}),s.custom_return,s.desired_return_pct,s.results.get('return_risk',{})))
    payload['constraints']['use_custom_return_target']=s.custom_return
    return payload

def invalidate():
    p=snapshot();p.pop('results')
    for derived in ['required_return','benchmark_expected_return','minimum_expected_return','return_target_status']:
        p['constraints'].pop(derived,None)
    digest=hashlib.sha256(json.dumps(p,sort_keys=True).encode()).hexdigest()
    if st.session_state.get('fingerprint') not in (None,digest):st.session_state.results={}
    st.session_state.fingerprint=digest

