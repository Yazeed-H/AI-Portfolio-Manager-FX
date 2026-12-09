"""Deterministic integration checks; external market/AI services are replaced by fixtures."""
import ast
import copy
import importlib
import io
import json
import math
from pathlib import Path
from statistics import NormalDist
import sys
import types
import unittest
from unittest.mock import patch

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'universal_streamlit'))
from master_loader import load_master, read_master
load_master()
from models import market_data, return_risk, risk_metrics, optimization, rebalancing, stress_test
from models.cashflows import submit_forecast
from models.engine import MODULES, run_model, invalidate_dependents


def plan(currency='USD', tickers=None):
    return {
        'schema_version': '2.0',
        'client': {'age': 45, 'risk_aversion': 3.0, 'wealth': 250000.0,
                   'emergency_reserve': 30000.0, 'wealth_includes_reserve': True,
                   'deployable_wealth': 220000.0, 'horizon_years': 10,
                   'inheritance_target': 300000.0, 'base_currency': currency,
                   'retirement_age': 65, 'annual_gross_income': 90000.0,
                   'annual_expenses': 45000.0, 'wage_growth': .02,
                   'expense_growth': .02, 'esg_strength': 0},
        'market': {'reviewed_tickers': tickers or ['AAA', 'BBB', 'IEF'],
                   'risk_free_rate': .99, 'universe': 'US only', 'inflation': .02},
        'risk': {'confidence': .95, 'horizon_trading_days': 21, 'max_var': .10, 'max_es': .15},
        'constraints': {'allow_short': True, 'allow_borrowing': False,
                        'allow_negative_cash': False, 'use_short_proceeds_for_longs': False,
                        'short_collateral_required': True, 'funding_limit': 'deployable_wealth'},
        'stress': {'equity_return': -.20, 'yield_delta_bps': 100, 'fx_return': 0.0},
        'policy': {'rebalance_frequency': 'Quarterly', 'shock_review': True},
        'preferences': '', 'goals': [], 'results': {},
    }


def forecast(payload):
    return {'currency': payload['client']['base_currency'],
            'assumptions': 'Fixture: disposable income 60k and expenses 45k; no retirement in this horizon.',
            'years': [{'year': i, 'disposable_income': 60000., 'expenses': 45000.,
                       'other_net_cashflow': 0.} for i in range(1, 11)]}


def fixtures():
    dates = pd.bdate_range(end=pd.Timestamp.now().normalize() - pd.Timedelta(days=1), periods=1001)
    rng = np.random.default_rng(9536)
    shocks = rng.normal(size=(1000, 5))
    shocks -= shocks.mean(axis=0)
    m = .07 / 252 + shocks[:, 0] * .010
    daily = {
        '^GSPC': m, 'SPY': .055 / 252 + (m - m.mean()) * .98 + shocks[:, 1] * .0005,
        'AAA': .105 / 252 + 1.2 * (m - m.mean()) + shocks[:, 2] * .006,
        'BBB': -.055 / 252 + .8 * (m - m.mean()) + shocks[:, 3] * .006,
        'IEF': .03 / 252 - .04 * (m - m.mean()) + shocks[:, 4] * .003,
    }
    prices = pd.DataFrame({t: 100 * np.cumprod(np.r_[1., 1. + r]) for t, r in daily.items()}, index=dates)
    rates = pd.Series(np.linspace(.03, .04, len(dates)), index=dates, name='rate')
    # Include an unquoted day to verify prior-day alignment instead of a future quote.
    rates = rates.drop(dates[400])
    return prices, rates


PRICES, RATES = fixtures()


class FakeTicker:
    def __init__(self, ticker): self.ticker = ticker
    def get_info(self):
        return {'currency': 'USD', 'quoteType': 'ETF' if self.ticker == 'IEF' else 'EQUITY', 'category': 'Treasury Bond'}


def mock_download(tickers, start, end):
    if tickers == ['USDCAD=X']:
        return pd.DataFrame({'USDCAD=X': 1.35}, index=PRICES.index)
    return PRICES[tickers].copy()


def market_result(payload, rates=None):
    fake_yf = types.SimpleNamespace(Ticker=FakeTicker)
    obs = {'ticker': 'IEF', 'ytm': .045, 'source_url': '',
           'issuer': 'Fixture only', 'as_of_date': PRICES.index[-1].date().isoformat()}
    with patch.dict(sys.modules, {'yfinance': fake_yf}), \
         patch.object(market_data, '_download', side_effect=mock_download), \
         patch.object(market_data, 'download_rf', return_value=RATES if rates is None else rates), \
         patch.object(market_data, 'fetch_bond_ytm', return_value=obs):
        return run_model('market_data', payload)


def through_optimization(currency='USD', tickers=None):
    p = plan(currency, tickers)
    p['results']['cashflows'] = submit_forecast(p, forecast(p))
    for name in ['client_profile', 'cashflows', 'required_return']:
        p['results'][name] = run_model(name, p)
        assert p['results'][name]['status'] == 'ok', p['results'][name]
    p['results']['market_data'] = market_result(p)
    for name in ['return_risk', 'optimization']:
        p['results'][name] = run_model(name, p)
        assert p['results'][name]['status'] == 'ok', p['results'][name]
    return p


class FredTests(unittest.TestCase):
    def test_csv_series_units_missing_days_and_date_slice(self):
        csv = b'observation_date,DGS30\n2026-01-01,.\n2026-01-02,4.5\n2026-01-05,4.6\n2026-01-06,4.7\n'
        with patch('urllib.request.urlopen', return_value=io.BytesIO(csv)) as request:
            rates = market_data.download_rf('2026-01-02', '2026-01-05')
        self.assertEqual(rates.index.strftime('%Y-%m-%d').tolist(), ['2026-01-02', '2026-01-05'])
        np.testing.assert_allclose(rates, [.045, .046])
        self.assertIn('id=DGS30', request.call_args.args[0].full_url)

    def test_invalid_fred_csv_fails(self):
        for csv in [b'date,DGS3\n2026-01-02,4\n', b'date,DGS30\n2026-01-02,4\n2026-01-02,4\n', b'date,DGS30\n2026-01-02,.\n']:
            with self.subTest(csv=csv), patch('urllib.request.urlopen', return_value=io.BytesIO(csv)):
                with self.assertRaises(ValueError): market_data.download_rf('2026-01-01', '2026-01-10')

    def test_forward_fill_without_lookahead(self):
        r = market_result(plan())
        self.assertEqual(r['status'], 'ok', r)
        rates = pd.DataFrame(r['risk_free_rates']).set_index('date')['rate']
        self.assertAlmostEqual(rates.loc[PRICES.index[400].date().isoformat()], RATES.loc[PRICES.index[399]])
        self.assertEqual(r['risk_free_rate'], .04)
        self.assertEqual(r['risk_free_source'], 'FRED DGS30 (US 30-year Treasury yield)')

    def test_missing_or_stale_fred_not_manual_fallback(self):
        for rates in [RATES.iloc[20:], RATES.iloc[:-20]]:
            r = market_result(plan(), rates)
            self.assertEqual(r['status'], 'error', r)
            self.assertNotIn('risk_free_rate', r)

    def test_fred_network_error_is_reported(self):
        with patch.object(market_data, 'download_rf', side_effect=OSError('Fixture connection failure')):
            fake_yf = types.SimpleNamespace(Ticker=FakeTicker)
            with patch.dict(sys.modules, {'yfinance': fake_yf}), patch.object(market_data, '_download', side_effect=mock_download), patch.object(market_data, 'fetch_bond_ytm', return_value={'ytm': .045}):
                r = run_model('market_data', plan())
        self.assertEqual(r['status'], 'error')
        self.assertIn('Fixture connection failure', r['message'])


class PipelineTests(unittest.TestCase):
    def setUp(self): self.p = through_optimization()

    def test_all_ten_registered_models_and_json(self):
        p = self.p
        for name in MODULES:
            self.assertTrue(callable(importlib.import_module('models.' + name).run))
        for name in ['risk_metrics', 'benchmark', 'stress_test', 'rebalancing', 'risk_metrics']:
            p['results'][name] = run_model(name, p)
            self.assertEqual(p['results'][name]['status'], 'ok', p['results'][name])
            json.dumps(p['results'][name], allow_nan=False)
        self.assertEqual(p['results']['risk_metrics']['portfolio_basis'], 'Proposed post-rebalancing portfolio')
        self.assertTrue(p['results']['rebalancing']['post_rebalancing_checks_passed'])

    def test_one_fred_rate_across_capm_cash_sharpe(self):
        p = self.p; f = p['results']['return_risk']; opt = p['results']['optimization']
        self.assertEqual(f['risk_free_rate'], .04)
        self.assertEqual(opt['risk_free_rate'], .04)
        for e in f['estimates']:
            if e['asset_class'] == 'Equity':
                self.assertAlmostEqual(e['capm_return'], .04 + e['beta'] * (f['capm_market_expected_return'] - .04))
        cash = next(row for row in opt['weights'] if row['asset_class'] == 'Cash')
        self.assertEqual(cash['forecast_return'], .04)
        self.assertEqual(opt['sharpe_display'], f"{(opt['expected_return'] - .04) / opt['volatility']:.2f}")
        from models.benchmark import _weighted_return
        legacy = copy.deepcopy(opt)
        next(row for row in legacy['weights'] if row['asset_class'] == 'Cash')['forecast_return'] = None
        self.assertAlmostEqual(_weighted_return(p, f, legacy), opt['expected_return'])

    def test_portfolio_beta_includes_bonds_and_signed_equities(self):
        p = self.p; f = p['results']['return_risk']; opt = p['results']['optimization']
        self.assertIn('IEF', f['asset_betas'])
        beta = math.fsum(row['weight'] * f['asset_betas'][row['ticker']] for row in opt['weights'] if row['asset_class'] != 'Cash')
        self.assertAlmostEqual(opt['portfolio_beta'], beta)

    def test_return_floor_and_age_adjustment(self):
        opt = self.p['results']['optimization']
        floor = max(self.p['results']['required_return']['required_return'], self.p['results']['return_risk']['benchmark_expected_return'])
        self.assertEqual(opt['minimum_expected_return'], floor)
        self.assertGreaterEqual(opt['expected_return'] + 1e-7, floor)
        self.assertEqual(opt['age_factor'], .85)
        self.assertAlmostEqual(opt['effective_risk_aversion'], 3 / .85)

    def test_no_bond_shorts_and_equity_threshold(self):
        opt = self.p['results']['optimization']
        for row in opt['weights']:
            if row['asset_class'] in ('Cash', 'Bond'): self.assertGreaterEqual(row['weight'], -1e-7)
            elif row['weight'] < -1e-7: self.assertLess(row['expected_alpha'], -.025)
        self.p['constraints']['allow_short'] = False
        opt = run_model('optimization', self.p)
        self.assertEqual(opt['status'], 'ok', opt)
        self.assertTrue(all(row['weight'] >= -1e-7 for row in opt['weights']))

    def test_rebalance_uses_repriced_wealth_and_restored_targets(self):
        p = self.p
        p['results']['stress_test'] = run_model('stress_test', p)
        reb = run_model('rebalancing', p)
        self.assertEqual(reb['status'], 'ok', reb)
        expected_wealth = p['results']['stress_test']['value_after']
        self.assertEqual(reb['portfolio_value_after_shock'], expected_wealth)
        self.assertAlmostEqual(sum(row['trade_amount'] for row in reb['trades']), 0., places=7)
        for row in reb['trades']:
            self.assertAlmostEqual(row['target_value'], row['target_weight'] * expected_wealth)
        self.assertAlmostEqual(reb['risk_after_rebalancing']['var'], p['results']['optimization']['var'])
        self.assertAlmostEqual(reb['risk_after_rebalancing']['var_amount'], reb['risk_after_rebalancing']['var'] * expected_wealth)
        self.assertTrue(all(reb['risk_after_rebalancing']['checks'].values()))

    def test_duration_fallback_and_signed_short_shock(self):
        r = run_model('stress_test', self.p)
        self.assertEqual(r['status'], 'ok', r)
        bond = next(row for row in r['holdings'] if row['ticker'] == 'IEF')
        if bond['weight_before'] != 0:
            self.assertEqual(bond['duration'], 7)
            self.assertAlmostEqual(bond['shock_return'], -.07)
        for row in r['holdings']:
            if row['weight_before'] < 0: self.assertGreaterEqual(row['profit_loss'], 0.)

    def test_changed_scenario_requires_new_stress(self):
        self.p['results']['stress_test'] = run_model('stress_test', self.p)
        self.p['stress']['equity_return'] = -.30
        self.assertEqual(run_model('rebalancing', self.p)['status'], 'error')
        self.assertEqual(run_model('stress_test', self.p)['status'], 'ok')

    def test_stale_risk_inputs_reject_old_optimization(self):
        self.p['risk']['max_var'] /= 2
        self.assertEqual(run_model('risk_metrics', self.p)['status'], 'error')
        self.assertEqual(run_model('stress_test', self.p)['status'], 'error')

    def test_failed_post_rebalance_checks_return_no_executable_trades(self):
        p = self.p
        # A deliberately supplied target allocation breaches the tight current limits.
        p['risk']['max_var'] = 0.; p['risk']['max_es'] = 0.
        p['results']['optimization']['context_signature'] = risk_metrics.context_signature(p)
        p['results']['stress_test'] = run_model('stress_test', p)
        reb = run_model('rebalancing', p)
        self.assertEqual(reb['status'], 'infeasible', reb)
        self.assertEqual(reb['trades'], [])
        self.assertFalse(reb['post_rebalancing_checks_passed'])
        self.assertIn('proposed_trades', reb)

    def test_impossible_return_target_remains_infeasible(self):
        p = self.p
        p['results']['return_risk']['benchmark_expected_return'] = 9.
        self.assertEqual(run_model('optimization', p)['status'], 'infeasible')

    def test_cad_proxy_labeled_and_bond_only_runs(self):
        p = through_optimization('CAD')
        self.assertIn('proxy', p['results']['market_data']['risk_free_proxy_assumption'])
        bond_plan = plan(tickers=['IEF'])
        bond_plan['results']['market_data'] = market_result(bond_plan)
        f = run_model('return_risk', bond_plan)
        self.assertEqual(f['status'], 'ok', f)
        self.assertEqual(f['risk_free_rate'], .04)
        self.assertEqual(set(f['asset_betas']), {'IEF'})


class RiskFormulaTests(unittest.TestCase):
    def test_normal_loss_formula_percent_and_money(self):
        mean, variance, days, confidence = .08, .04, 21, .95
        r = risk_metrics.normal_risk(mean, variance, days, confidence)
        h = days / 252; z = NormalDist().inv_cdf(confidence)
        self.assertAlmostEqual(r['var'], z * math.sqrt(h * variance) - h * mean)
        self.assertAlmostEqual(r['es'], NormalDist().pdf(z) / (1-confidence) * math.sqrt(h * variance) - h * mean)

    def test_cash_only_has_zero_market_risk_and_beta(self):
        p = through_optimization()
        r = risk_metrics.evaluate_portfolio(p, [{'ticker': 'USD cash', 'asset_class': 'Cash', 'weight': 1.}], 100000)
        self.assertEqual(r['var'], 0.); self.assertEqual(r['es'], 0.)
        self.assertEqual(r['portfolio_beta'], 0.)
        self.assertEqual(r['expected_return'], .04)

    def test_funding_and_bond_short_violation(self):
        p = through_optimization()
        rows = [{'ticker': 'AAA', 'asset_class': 'Equity', 'weight': 1.},
                {'ticker': 'IEF', 'asset_class': 'Bond', 'weight': -.2},
                {'ticker': 'USD cash', 'asset_class': 'Cash', 'weight': .2}]
        r = risk_metrics.evaluate_portfolio(p, rows, 100000)
        self.assertFalse(r['checks']['bonds_long_only'])
        self.assertFalse(r['checks']['funding_and_short_collateral'])
        self.assertFalse(r['all_checks_passed'])

    def test_nonpositive_wealth_and_bad_covariance_fail(self):
        p = through_optimization(); rows = p['results']['optimization']['weights']
        with self.assertRaises(ValueError): risk_metrics.evaluate_portfolio(p, rows, 0.)
        p['results']['return_risk']['annual_covariance']['values'][0][0] = -1.
        with self.assertRaises(ValueError): risk_metrics.evaluate_portfolio(p, rows, 100000.)


class UiStateTests(unittest.TestCase):
    def setUp(self):
        self.state = importlib.import_module('state')
        self.p = plan(); self.p['market']['risk_free_rate'] = None

    def changed(self, mutated):
        return self.state.invalidated_modules(self.state.input_fingerprints(self.p), self.state.input_fingerprints(mutated))

    def test_shock_change_keeps_optimized_holdings(self):
        changed = copy.deepcopy(self.p); changed['stress']['equity_return'] = -.35
        invalidated = self.changed(changed)
        self.assertEqual(invalidated, {'stress_test', 'rebalancing', 'risk_metrics'})
        self.assertNotIn('optimization', invalidated)

    def test_risk_change_keeps_fred_and_dcf(self):
        changed = copy.deepcopy(self.p); changed['risk']['max_var'] = .07
        invalidated = self.changed(changed)
        self.assertIn('optimization', invalidated)
        self.assertTrue({'market_data', 'return_risk', 'required_return', 'cashflows'}.isdisjoint(invalidated))

    def test_fred_result_and_derived_floor_do_not_self_invalidate(self):
        changed = copy.deepcopy(self.p)
        changed['market']['risk_free_rate'] = .04
        changed['constraints'].update({'minimum_expected_return': .08, 'desired_return': .99})
        changed['results']['market_data'] = {'status': 'ok', 'risk_free_rate': .04}
        self.assertEqual(self.changed(changed), set())

    def test_legacy_desired_return_is_ignored(self):
        from targets import return_targets
        r = return_targets({'status': 'ok', 'required_return': .07}, True, 99,
                           {'status': 'ok', 'benchmark_expected_return': .08})
        self.assertEqual(r['minimum_expected_return'], .08)
        self.assertIsNone(r['desired_return'])

    def test_dependency_invalidation(self):
        result = {name: {'status': 'ok'} for name in MODULES}
        invalidate_dependents(result, 'stress_test')
        self.assertEqual(result['optimization']['status'], 'ok')
        self.assertEqual(result['rebalancing']['status'], 'not_connected')


class AiAndNotebookTests(unittest.TestCase):
    def test_ai_tools_chain_with_fixtures(self):
        from models.ai import respond
        p = plan()
        steps = [('submit_cashflow_forecast', forecast(p))]
        steps += [('run_model', {'module': m}) for m in ('client_profile', 'required_return', 'market_data', 'return_risk', 'optimization', 'risk_metrics', 'benchmark', 'stress_test', 'rebalancing', 'risk_metrics')]
        class Responses:
            def __init__(self): self.n = 0
            def create(self, **kwargs):
                if self.n == len(steps):
                    return types.SimpleNamespace(output=[], output_text='Fixture pipeline complete.')
                name, args = steps[self.n]; self.n += 1
                call = types.SimpleNamespace(type='function_call', name=name, arguments=json.dumps(args), call_id=str(self.n), model_dump=lambda: {'type': 'function_call'})
                return types.SimpleNamespace(output=[call], output_text='')
        fake_client = types.SimpleNamespace(responses=Responses())
        fake_yf = types.SimpleNamespace(Ticker=FakeTicker)
        with patch.dict(sys.modules, {'yfinance': fake_yf}), patch.object(market_data, '_download', side_effect=mock_download), patch.object(market_data, 'download_rf', return_value=RATES), patch.object(market_data, 'fetch_bond_ytm', return_value={'ytm': .045, 'source_url': ''}):
            reply, traces = respond('fixture', 'fixture-model', [], p, client=fake_client)
        self.assertEqual(reply, 'Fixture pipeline complete.')
        saved = {row['module']: row['result'] for row in traces}
        self.assertTrue(saved['rebalancing']['post_rebalancing_checks_passed'], saved)
        self.assertEqual(saved['risk_metrics']['portfolio_basis'], 'Proposed post-rebalancing portfolio')
        self.assertEqual(saved['optimization']['status'], 'ok')

    def test_sources_compile_and_notebook_matches_exports(self):
        for path in ROOT.rglob('*.py'): ast.parse(path.read_text(), filename=str(path))
        notebook = ROOT / 'PROJECT.ipynb'
        if not notebook.exists(): self.skipTest('Notebook distributed separately.')
        n = json.loads(notebook.read_text()); found = []
        for cell in n['cells']:
            if cell['cell_type'] != 'code': continue
            tree = ast.parse(''.join(line for line in cell['source'] if not line.startswith('%')))
            for node in ast.walk(tree):
                if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id == 'install_notebook_module':
                    name = ast.literal_eval(node.args[0]); source = ast.literal_eval(node.args[1]); ast.parse(source)
                    self.assertEqual(source.strip(), read_master()[1][name].strip())
                    found.append(name)
        self.assertEqual(len(found), 14)
        self.assertEqual(len(found), len(set(found)))


if __name__ == '__main__': unittest.main()
