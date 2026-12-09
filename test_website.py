"""Exercise the real Streamlit framework, with external market data replaced by fixtures."""
import json
import sys
from pathlib import Path
from unittest.mock import patch

import pytest
from streamlit.testing.v1 import AppTest

from test_models import FakeTicker, PRICES, RATES, forecast, mock_download
from master_loader import load_master
from models.cashflows import submit_forecast
from models import market_data
from state import build_payload

APP=Path(__file__).resolve().parents[1]/'universal_streamlit/app.py'


class Store(dict):
    __getattr__=dict.__getitem__


def payload(app):
    return build_payload(app.session_state)


def button(app,label):
    return next(b for b in app.button if b.label==label)


def page(app,label):
    next(r for r in app.radio if r.label=='Workspace').set_value(label)
    app.run(timeout=30)
    assert not app.exception, [e.message for e in app.exception]


def test_all_pages_and_buttons_call_master_and_preserve_scenario_targets():
    app=AppTest.from_file(str(APP)).run(timeout=30)
    assert not app.exception
    for key,value in {'age':45,'horizon':10,'inheritance':300000.}.items():
        app.number_input(key=key).set_value(value)
    app.selectbox(key='currency').set_value('USD')
    app.session_state['tickers']='AAA, BBB, IEF'
    app.session_state['allow_short']=True
    app.run(timeout=30)
    p=payload(app)
    app.session_state['results']={'cashflows':submit_forecast(p,forecast(p))}
    button(app,'Build cash-flow schedule').click().run(timeout=30)
    button(app,'Find required return').click().run(timeout=30)
    assert not app.exception
    assert app.session_state['results']['required_return']['status']=='ok'
    page(app,'Portfolio')
    with patch('yfinance.Ticker',FakeTicker), patch.object(market_data,'_download',side_effect=mock_download), \
         patch.object(market_data,'download_rf',return_value=RATES), \
         patch.object(market_data,'fetch_bond_ytm',return_value={'ytm':.045,'source_url':''}):
        for label,module in [('Download market data','market_data'),('Estimate returns & beta','return_risk'),
                             ('Optimize portfolio','optimization'),('Calculate benchmark comparison','benchmark')]:
            button(app,label).click().run(timeout=30)
            assert not app.exception,[e.message for e in app.exception]
            assert app.session_state['results'][module]['status']=='ok',app.session_state['results'][module]
    original=app.session_state['results']['optimization']['weights']
    page(app,'Risk & Rebalancing')
    for label,module in [('Calculate volatility, VaR & ES','risk_metrics'),('Simulate shock','stress_test')]:
        button(app,label).click().run(timeout=30)
        assert not app.exception,[e.message for e in app.exception]
        assert app.session_state['results'][module]['status']=='ok'
    app.slider(key='eq_shock').set_value(-30.).run(timeout=30)
    assert app.session_state['results']['optimization']['weights']==original
    assert 'stress_test' not in app.session_state['results']
    button(app,'Simulate shock').click().run(timeout=30)
    button(app,'Review rebalance').click().run(timeout=30)
    assert not app.exception,[e.message for e in app.exception]
    results=app.session_state['results']
    assert results['rebalancing']['post_rebalancing_checks_passed']
    assert results['risk_metrics']['portfolio_basis']=='Proposed post-rebalancing portfolio'
    assert results['risk_metrics']['portfolio_value']==pytest.approx(results['stress_test']['value_after'])
    page(app,'Client & AI')
    assert app.session_state['results']['optimization']['status']=='ok'


def test_session_key_is_masked_and_not_exported_or_sent_in_workspace():
    app=AppTest.from_file(str(APP)).run(timeout=30)
    key='sk-test-sentinel-not-a-real-key'
    app.text_input(key='session_openai_key').set_value(key).run(timeout=30)
    assert not app.exception
    assert app.text_input(key='session_openai_key').proto.type==app.text_input(key='session_openai_key').proto.PASSWORD
    assert 'AI key configured' in [item.value for item in app.sidebar.caption]
    assert key not in json.dumps(payload(app),allow_nan=False)
    page(app,'Portfolio')
    assert app.session_state['session_openai_key']==key
    assert key not in json.dumps(payload(app),allow_nan=False)


def test_absent_prerequisites_display_messages_without_crashing():
    app=AppTest.from_file(str(APP)).run(timeout=30)
    button(app,'Find required return').click().run(timeout=30)
    assert not app.exception
    assert app.session_state['results']['required_return']['status']=='not_connected'
    page(app,'Risk & Rebalancing')
    for label in ['Calculate volatility, VaR & ES','Simulate shock','Review rebalance']:
        button(app,label).click().run(timeout=30)
        assert not app.exception,[e.message for e in app.exception]
    assert app.session_state['results']['rebalancing']['status']=='not_connected'
