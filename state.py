"""Client inputs, workspace snapshots and calculation invalidation."""
import hashlib
import json
import os
import streamlit as st
from targets import return_targets

DEFAULTS={'age':35,'risk_aversion':3.0,'wealth':250000.0,'income':90000.0,'horizon':25,'retirement_age':65,'currency':'CAD','reserve':30000.0,'esg':0,'expenses':45000.0,'wage_growth':2.0,'expense_growth':2.0,'inheritance':0.0,'messages':[],'results':{},'proposals':[],'preferences':'','tickers':'','demo':False,'allow_short':False,'custom_return':False,'desired_return_pct':8.0,'risk_days':21,'max_var':10.0,'max_es':15.0,'rf':3.0,'inflation':2.0,'frequency':'Quarterly','after_shock':True,'eq_shock':-20.0,'yield_shock':100,'fx_shock':0.0}

def initialize_state(calculation_revision=None):
    import copy
    for k,v in DEFAULTS.items():
        if k not in st.session_state: st.session_state[k]=copy.deepcopy(v)
    for k in list(DEFAULTS)+['universe','confidence']:
        if k in st.session_state: st.session_state[k]=st.session_state[k]
    if calculation_revision is not None and st.session_state.get('_master_revision') != calculation_revision:
        st.session_state.results={}
        st.session_state.proposals=[]
        st.session_state['_master_revision']=calculation_revision

def secret(k,d=''):
    try:return st.secrets.get(k,os.getenv(k,d))
    except (FileNotFoundError,KeyError):return os.getenv(k,d)

def apply_proposal(p):
    for k,v in p.get('values',{}).items():
        if k in {'risk_aversion','expenses','wage_growth','expense_growth','reserve','tickers'}:st.session_state[k]=v
    st.session_state.proposals=[]
    st.session_state.results={}

def build_payload(s):
    """Build the public model payload; session credentials are intentionally excluded."""
    payload = {'schema_version':'2.0','client':{'age':s.age,'risk_aversion':s.risk_aversion,'wealth':s.wealth,'annual_gross_income':s.income,'horizon_years':s.horizon,'retirement_age':s.retirement_age,'base_currency':s.currency,'emergency_reserve':s.reserve,'wealth_includes_reserve':True,'deployable_wealth':max(0,s.wealth-s.reserve),'esg_strength':s.esg,'annual_expenses':s.expenses,'wage_growth':s.wage_growth/100,'expense_growth':s.expense_growth/100,'inheritance_target':s.inheritance},'preferences':s.preferences,'market':{'universe':s.get('universe','US only'),'reviewed_tickers':[t.strip().upper() for t in s.tickers.split(',') if t.strip()],'risk_free_rate':s.results.get('market_data',{}).get('risk_free_rate'),'inflation':s.get('inflation',2.0)/100,'forecast_method':'AR(1) equities; bond YTM','fx_quote':'CAD per USD'},'risk':{'confidence':s.get('confidence',0.95),'horizon_trading_days':s.get('risk_days',21),'max_var':s.get('max_var',10.0)/100,'max_es':s.get('max_es',15.0)/100},'constraints':{'allow_short':s.allow_short,'allow_borrowing':False,'allow_negative_cash':False,'use_short_proceeds_for_longs':False,'short_collateral_required':True,'funding_limit':'deployable_wealth'},'policy':{'rebalance_frequency':s.get('frequency','Quarterly'),'shock_review':s.get('after_shock',True)},'stress':{'equity_return':s.get('eq_shock',-20.0)/100,'yield_delta_bps':s.get('yield_shock',100),'fx_return':0.0},'goals':s.get('goals',[]),'results':dict(s.results)}
    payload['constraints'].update(return_targets(s.results.get('required_return',{}),s.custom_return,s.desired_return_pct,s.results.get('return_risk',{})))
    payload['constraints']['use_custom_return_target']=False
    settings=s.get('asset_settings',{})
    reviewed=payload['market']['reviewed_tickers']
    payload['market']['asset_classes']={t:settings[t]['asset_class'] for t in reviewed
        if t in settings and settings[t].get('asset_class','Auto')!='Auto'}
    payload['market']['bond_assumed_maturities']={t:settings[t]['assumed_maturity_years'] for t in reviewed
        if t in settings and settings[t].get('assumed_maturity_years') is not None}
    return payload


def snapshot():
    return build_payload(st.session_state)

def input_fingerprints(payload):
    """Separate plan inputs from risk limits and the manually selected shock."""
    market = {k: v for k, v in payload['market'].items() if k != 'risk_free_rate'}
    market['base_currency'] = payload['client']['base_currency']
    constraints = {k: payload['constraints'].get(k) for k in (
        'allow_short', 'allow_borrowing', 'allow_negative_cash',
        'use_short_proceeds_for_longs', 'short_collateral_required', 'funding_limit',
    )}
    groups = {
        'plan': {**{k: payload.get(k, {}) for k in ('preferences', 'goals', 'flows')},
                 'client': {k:v for k,v in payload.get('client',{}).items() if k!='risk_aversion'}},
        'market': market,
        'risk': {'risk': payload['risk'], 'constraints': constraints,
                 'risk_aversion': payload['client'].get('risk_aversion')},
        'shock': payload['stress'],
        'policy': payload['policy'],
    }
    return {k: hashlib.sha256(json.dumps(v, sort_keys=True, allow_nan=False).encode()).hexdigest()
            for k, v in groups.items()}


def invalidated_modules(previous, current):
    if previous is None:
        return set()
    changed = {k for k in current if current[k] != previous.get(k)}
    models = set()
    if 'plan' in changed:
        models.update(('client_profile', 'cashflows', 'required_return', 'optimization',
                       'risk_metrics', 'benchmark', 'stress_test', 'rebalancing'))
    # Currency belongs to the market fingerprint; other client edits reuse dated prices/rates.
    if 'market' in changed:
        models.update(('market_data', 'return_risk', 'optimization', 'risk_metrics',
                       'benchmark', 'stress_test', 'rebalancing'))
    if 'risk' in changed:
        models.update(('optimization', 'risk_metrics', 'benchmark', 'stress_test', 'rebalancing'))
    if 'shock' in changed:
        models.update(('stress_test', 'rebalancing', 'risk_metrics'))
    if 'policy' in changed:
        models.update(('rebalancing', 'risk_metrics'))
    return models


def invalidate():
    current = input_fingerprints(snapshot())
    previous = st.session_state.get('_input_fingerprints')
    for module in invalidated_modules(previous, current):
        st.session_state.results.pop(module, None)
    st.session_state['_input_fingerprints'] = current
