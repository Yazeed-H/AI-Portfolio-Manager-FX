import copy
import json
import math
from pathlib import Path
import subprocess
import sys

import pytest

from test_models import plan, forecast, through_optimization, PRICES, RATES
from master_loader import MASTER_PATH, read_master, calculations
from models.cashflows import submit_forecast, run as cashflow_run
from models.required_return import calculate_cash_flow, run as funding_run
from models.engine import run_model
from models.client_profile import age_factor


def test_entered_goals_are_subtracted_exactly_once_and_not_lost_on_reuse():
    p=plan()
    p['goals']=[{'purpose':'Tuition','year':2,'amount':25000.},
                {'purpose':'Travel','year':2,'amount':5000.}]
    result=submit_forecast(p,forecast(p))
    assert result['schedule'][1]['goal_withdrawal']==30000.
    assert result['schedule'][1]['net_addition']==-15000.
    assert result['schedule'][0]['net_addition']==15000.
    p['results']['cashflows']=result
    assert cashflow_run(p)['forecast_cashflows']==result['forecast_cashflows']
    assert funding_run(p)['cashflow_table'][2]['goal_withdrawal']==30000.


@pytest.mark.parametrize('goal',[
    {'year':0,'amount':10}, {'year':11,'amount':10}, {'year':1.5,'amount':10},
    {'year':1,'amount':-10}, {'year':1,'amount':float('nan')},
])
def test_invalid_goal_inputs_are_rejected(goal):
    p=plan();p['goals']=[goal]
    with pytest.raises(ValueError):submit_forecast(p,forecast(p))


def test_earlier_withdrawal_can_bind_with_terminal_surplus():
    table,result=calculate_cash_flow(100.,[-200.,100.],0.)
    assert result['required_return']==pytest.approx(1.,abs=1e-9)
    assert min(row['closing_wealth'] for row in table)>=-1e-8
    assert result['closing_wealth_at_required_return']==pytest.approx(100.,abs=1e-7)
    assert result['terminal_surplus']==pytest.approx(100.,abs=1e-7)
    assert 'year_1_nonnegative_wealth' in result['binding_constraints']
    assert result['dcf_npv']<0


def test_terminal_target_binding_matches_closed_form_dcf():
    table,result=calculate_cash_flow(100.,[0.,0.],121.)
    assert result['required_return']==pytest.approx(.10,abs=1e-10)
    assert result['closing_wealth_at_required_return']==pytest.approx(121.,abs=1e-7)
    assert abs(result['dcf_npv'])<1e-7
    assert 'terminal_wealth_target' in result['binding_constraints']


def test_multiple_investor_irrs_do_not_prevent_a_feasible_funding_plan():
    table,result=calculate_cash_flow(100.,[-110.,30.],0.)
    assert result['required_return']==pytest.approx(.10,abs=1e-9)
    assert result['terminal_surplus']==pytest.approx(30.,abs=1e-7)
    assert all(row['closing_wealth']>=-1e-8 for row in table)


def test_negative_funding_return_is_retained_when_it_is_the_finite_minimum():
    _,result=calculate_cash_flow(100.,[0.],90.)
    assert result['required_return']==pytest.approx(-.10,abs=1e-10)


def test_zero_return_convention_when_no_finite_minimum_is_needed():
    _,result=calculate_cash_flow(100.,[10.,10.],0.)
    assert result['required_return']==0.
    assert result['terminal_surplus']==120.


def test_long_horizon_funding_stays_finite_and_covers_the_target():
    table,result=calculate_cash_flow(220000.,[15000.]*70,3000000.)
    assert len(table)==71
    assert result['closing_wealth_at_required_return']>=3000000.-.1
    assert all(math.isfinite(row['closing_wealth']) and row['closing_wealth']>=0 for row in table)


def test_benchmark_rejects_stale_optimized_outputs():
    p=through_optimization();p['client']['risk_aversion']=7.
    assert run_model('benchmark',p)['status']=='error'


def test_age_boundaries_and_original_public_helpers_are_preserved():
    assert [age_factor(a) for a in [39,40,59,60]]==[1.,.85,.85,.70]
    helper=calculations()
    expected=['download_assets','download_benchmark','download_rf','risky_allocation',
              'calculate_returns','annualized_returns_individual','annualized_variance_individual',
              'annualized_covariance','benchmark_returns','annualized_benchmark_returns',
              'annualized_benchmark_variance','calculate_betas','expected_returns','calculate_portfolio_beta']
    assert all(callable(getattr(helper,name)) for name in expected)
    weights={'AAA':.6,'IEF':.4}
    betas=helper.calculate_betas(PRICES[['AAA','IEF']],PRICES[['^GSPC']],RATES)
    portfolio_beta=helper.calculate_portfolio_beta(weights,PRICES[['AAA','IEF']],PRICES[['^GSPC']],RATES)
    assert portfolio_beta==pytest.approx(.6*betas['AAA']+.4*betas['IEF'])


def test_loader_rejects_duplicates_and_missing_modules_before_execution(tmp_path):
    notebook=json.loads(MASTER_PATH.read_text())
    module=next(c for c in notebook['cells'] if c['cell_type']=='code' and 'cashflows_module = ' in ''.join(c['source']))
    invalid=copy.deepcopy(notebook);invalid['cells'].append(module)
    path=tmp_path/'bad.ipynb';path.write_text(json.dumps(invalid))
    with pytest.raises(ValueError,match='Duplicate'):read_master(path)
    invalid=copy.deepcopy(notebook);invalid['cells'].remove(module);path.write_text(json.dumps(invalid))
    with pytest.raises(ValueError,match='incomplete'):read_master(path)


def test_loader_ignores_examples_and_installation_cells(tmp_path):
    notebook=json.loads(MASTER_PATH.read_text())
    notebook['cells'].append({'cell_type':'code','metadata':{},'source':['raise RuntimeError("Example cells must not run")']})
    path=tmp_path/'with_example.ipynb';path.write_text(json.dumps(notebook))
    _,sources=read_master(path)
    assert len(sources)==15
    assert not any('Example cells must not run' in source for source in sources.values())


def test_editing_master_changes_the_runtime_without_exported_model_files(tmp_path):
    path=tmp_path/'PROJECT.ipynb';notebook=json.loads(MASTER_PATH.read_text())
    path.write_text(json.dumps(notebook))
    script='''
import json,sys
from pathlib import Path
sys.path.insert(0,sys.argv[2])
import master_loader
master_loader.MASTER_PATH=Path(sys.argv[1])
first=master_loader.load_master();revision=master_loader.master_revision()
assert first.client_profile.age_factor(45)==.85
n=json.loads(Path(sys.argv[1]).read_text())
for cell in n['cells']:
    if cell.get('cell_type')=='code' and 'client_profile_module = ' in ''.join(cell['source']):
        cell['source']=''.join(cell['source']).replace('else 0.85 if age < 60','else 0.80 if age < 60').splitlines(True)
Path(sys.argv[1]).write_text(json.dumps(n))
second=master_loader.load_master()
assert second.client_profile.age_factor(45)==.80
assert master_loader.master_revision()!=revision
'''
    subprocess.run([sys.executable,'-c',script,str(path),str(MASTER_PATH.parent/'universal_streamlit')],
                   check=True,capture_output=True,text=True)


@pytest.mark.parametrize('mean,short_indices',[(.10,[]),(-.10,[0])])
def test_mean_variance_optimizer_matches_single_asset_cash_closed_form(mean,short_indices):
    import numpy as np
    from models.optimization import _solve
    rate,variance,aversion=.03,.09,3.
    result=_solve(np.array([mean]),np.array([[variance]]),rate,aversion,0.,(21/252,1.,1.,.95),short_indices)
    assert result['status']=='ok',result
    assert result['weights'][0]==pytest.approx((mean-rate)/(aversion*variance),abs=1e-6)


def test_required_return_floor_binds_to_known_single_asset_weight():
    import numpy as np
    from models.optimization import _solve
    result=_solve(np.array([.10]),np.array([[.09]]),.03,3.,.086,(21/252,1.,1.,.95),[])
    assert result['status']=='ok',result
    assert result['weights'][0]==pytest.approx(.8,abs=1e-6)


def test_var_cap_binds_to_known_normal_loss_boundary():
    import numpy as np
    from statistics import NormalDist
    from models.optimization import _solve
    h,rate,mean,sigma,limit=21/252,.03,.30,.20,.03
    result=_solve(np.array([mean]),np.array([[sigma**2]]),rate,.1,0.,(h,limit,1.,.95),[])
    expected=(limit+h*rate)/(NormalDist().inv_cdf(.95)*sigma*math.sqrt(h)-h*(mean-rate))
    assert result['status']=='ok',result
    assert result['weights'][0]==pytest.approx(expected,abs=1e-6)
    assert result['var']==pytest.approx(limit,abs=1e-7)


def test_ai_market_history_is_kept_for_python_without_repeated_prompt_payloads():
    from models.ai import _model_view
    result={'status':'ok','as_of_date':'2026-12-08','risk_free_rate':.04,
            'adjusted_close':[{'date':'2026-12-08','AAPL':100.}],
            'risk_free_rates':[{'date':'2026-12-08','rate':.04}]}
    summary=_model_view('market_data',result)
    assert summary['risk_free_rate']==.04
    assert 'adjusted_close' not in summary and 'risk_free_rates' not in summary
    assert result['adjusted_close'][0]['AAPL']==100.


def test_risk_aversion_change_reuses_cashflows_and_market_data():
    from state import input_fingerprints,invalidated_modules
    from models.required_return import validate_required_result
    p=through_optimization();previous=input_fingerprints(p)
    p['client']['risk_aversion']=7.
    invalidated=invalidated_modules(previous,input_fingerprints(p))
    assert {'cashflows','required_return','market_data','return_risk'}.isdisjoint(invalidated)
    assert 'optimization' in invalidated
    validate_required_result(p,p['results']['required_return'])
    assert run_model('optimization',p)['status']=='ok'


def test_currency_change_invalidates_market_data_but_wealth_change_reuses_it():
    from state import input_fingerprints,invalidated_modules
    p=plan();previous=input_fingerprints(p)
    p['client']['wealth']+=1000.;p['client']['deployable_wealth']+=1000.
    invalidated=invalidated_modules(previous,input_fingerprints(p))
    assert 'cashflows' in invalidated and 'market_data' not in invalidated
    p['client']['base_currency']='CAD'
    assert 'market_data' in invalidated_modules(previous,input_fingerprints(p))
