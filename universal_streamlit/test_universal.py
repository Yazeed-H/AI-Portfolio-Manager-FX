import os
import sys
from pathlib import Path
from unittest.mock import patch
import unittest
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
os.chdir(ROOT)
from streamlit.testing.v1 import AppTest
from core.engine import run_model
from core.validation import portfolio_table

class UniversalTests(unittest.TestCase):
    def test_return_targets(self):
        from core.targets import return_targets
        self.assertEqual(return_targets({'status':'ok','required_return':.06},True,8,{'status':'ok','benchmark_expected_return':.07})['minimum_expected_return'],.08)
        self.assertEqual(return_targets({'status':'ok','required_return':.10},True,8,{'status':'ok','benchmark_expected_return':.07})['minimum_expected_return'],.10)
        self.assertEqual(return_targets({'status':'ok','required_return':.06},False,8,{'status':'ok','benchmark_expected_return':.05})['minimum_expected_return'],.06)
        self.assertIsNone(return_targets({},True,8)['minimum_expected_return'])
    def test_return_switch(self):
        at=AppTest.from_file(str(ROOT/'app.py')).run()
        self.assertTrue(at.number_input(key='desired_return_pct').disabled)
        at.toggle(key='custom_return').set_value(True).run()
        at.number_input(key='desired_return_pct').set_value(9.5).run()
        at.toggle(key='allow_short').set_value(True).run()
        at.sidebar.radio[0].set_value('Portfolio').run()
        at.sidebar.radio[0].set_value('Client & AI').run()
        self.assertFalse(at.exception)
        self.assertEqual(at.number_input(key='desired_return_pct').value,9.5)
        self.assertTrue(at.toggle(key='allow_short').value)

    def test_navigation_and_demo(self):
        at=AppTest.from_file(str(ROOT/'app.py')).run()
        self.assertFalse(at.exception)
        self.assertFalse(at.get('file_uploader'))
        at.number_input(key='wealth').set_value(300000).run()
        at.sidebar.radio[0].set_value('Portfolio').run()
        self.assertFalse(at.exception)
        at.toggle(key='demo').set_value(True).run()
        self.assertFalse(at.exception)
        self.assertEqual(len(at.get('plotly_chart')),3)
        at.sidebar.radio[0].set_value('Risk & Rebalancing').run()
        self.assertFalse(at.exception)
        at.sidebar.radio[0].set_value('Client & AI').run()
        self.assertEqual(at.number_input(key='wealth').value,300000)
    def test_missing_and_signed(self):
        self.assertEqual(run_model('stress_test',{})['status'],'not_connected')
        df=portfolio_table({'weights':[{'ticker':'A','weight':1.2},{'ticker':'B','weight':-.2}]})
        self.assertEqual(len(df),2)

if __name__=='__main__':unittest.main()
