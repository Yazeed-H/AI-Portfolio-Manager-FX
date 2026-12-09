import streamlit as st
from actions import run, result

def render():
    st.title('Risk, Shocks & Rebalancing')
    st.caption('Assess losses, simulate shocks, and review portfolio adjustments.')
    a,b=st.columns(2)
    with a:
        st.subheader('Portfolio risk')
        if st.button('Calculate volatility, VaR & ES'):run('risk_metrics')
        risk=st.session_state.results.get('risk_metrics',{})
        x,y,z=st.columns(3)
        x.metric('Annual volatility',risk.get('volatility_display','—'));y.metric('VaR',risk.get('var_display','—'));z.metric('ES',risk.get('es_display','—'))
        st.caption(f"{st.session_state.get('confidence',.95):.1%} confidence · {st.session_state.get('risk_days',21)} trading days")
        if risk.get('status')=='ok':
            st.caption(f"{risk.get('portfolio_basis', '')} · {risk['currency']} {risk['portfolio_value']:,.2f}")
            st.write(f"VaR: {risk['var_amount']:,.2f} {risk['currency']} · ES: {risk['es_amount']:,.2f} {risk['currency']}")
        result('risk_metrics')
        st.subheader('Shock scenario')
        st.slider('Equity return shock · %',-80.0,50.0,key='eq_shock')
        st.slider('Bond yield change · basis points',-500,500,key='yield_shock')
        st.caption('Bond returns use the duration approximation. FX stress is outside this update and is held at zero. Risk checks use existing forecasts and covariance.')
        if st.button('Simulate shock',type='primary'):run('stress_test')
        result('stress_test')
    with b:
        st.subheader('Rebalancing settings')
        st.selectbox('Rebalancing frequency',['Monthly','Quarterly','Semiannual','Annual','Trigger only'],key='frequency')
        st.toggle('Review rebalancing after shock',key='after_shock')
        st.caption('A review may conclude HOLD. Simulation only; no automatic trading or background scheduler.')
        if st.button('Review rebalance',type='primary'):
            run('rebalancing')
            st.rerun()
        reb=st.session_state.results.get('rebalancing',{})
        if reb.get('trades'):st.dataframe(reb['trades'],width='stretch')
        elif reb.get('status')=='infeasible':st.warning(reb.get('message','The proposed rebalance failed its checks.'))
        else:st.info('Run optimization and a shock scenario before reviewing the proposed trades.')
        checks=reb.get('risk_after_rebalancing',{}).get('checks',{})
        if checks:
            st.dataframe([{'check':name.replace('_',' '),'passed':passed} for name,passed in checks.items()],hide_index=True,width='stretch')
            if reb.get('post_rebalancing_checks_passed'):st.success('Proposed post-rebalancing portfolio passed all checks. No trades executed.')
        result('rebalancing')
        st.subheader('Before / after comparison')
        stress=st.session_state.results.get('stress_test',{})
        comparison=reb.get('comparison') or stress.get('comparison')
        if comparison:st.dataframe(comparison,width='stretch')
        else:st.info('Portfolio value, funding status and risk changes will appear after a connected stress test.')
