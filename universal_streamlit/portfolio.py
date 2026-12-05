import pandas as pd
import streamlit as st
from core.validation import portfolio_table
from ui.state import invalidate
from ui.actions import run, result
from ui.charts import charts

def render():
    st.title('Portfolio Overview')
    st.caption('Review allocation, holdings, forecasts and currency exposure.')
    with st.expander('Universe & model controls'):
        st.text_input('Reviewed tickers · comma separated',key='tickers')
        a,b=st.columns(2)
        a.number_input('Risk-free rate · %',key='rf');b.number_input('Expected inflation · %',key='inflation')
        st.caption('Short-selling permission is set in Client & AI. Borrowing is disabled for every portfolio.')
        a,b,c=st.columns(3)
        if a.button('Download market data'):run('market_data')
        if b.button('Estimate returns & beta'):run('return_risk')
        if c.button('Optimize portfolio',type='primary'):run('optimization')
        result('market_data');result('return_risk');result('optimization')
    invalidate()
    r=st.session_state.results.get('optimization',{})
    demo=st.session_state.demo
    if demo:
        st.warning('Illustrative preview · these figures are not calculated from this client profile.')
        r={'status':'ok','expected_return_display':'7.2%','beta_display':'0.85','sharpe_display':'0.62','weights':[{'ticker':t,'asset_class':c,'weight':w,'forecast_return':f,'capm_return':q,'beta':beta} for t,c,w,f,q,beta in [('AAPL','Equity',.20,.09,.08,1.2),('MSFT','Equity',.25,.10,.09,1.1),('JNJ','Equity',.15,.06,.055,.6),('IEF','Bond',.20,.04,None,None),('LQD','Bond',.15,.05,None,None),('CAD cash','Cash',.05,.02,None,0)]]}
    a,b,c,d=st.columns(4)
    a.metric('Expected return',r.get('expected_return_display','—'));b.metric('Required return',st.session_state.results.get('required_return',{}).get('display_value','—'));c.metric('Portfolio beta',r.get('beta_display','—'));d.metric('Sharpe ratio',r.get('sharpe_display','—'))
    overview,details=st.tabs(['Overview','Detailed Holdings'])
    if r.get('status')=='ok':
        try:df=portfolio_table(r)
        except ValueError as e:st.error(str(e));df=pd.DataFrame()
        if not df.empty:
            if 'asset_class' not in df:df['asset_class']='Unclassified'
            with overview:
                a,b=st.columns(2)
                with a:charts(df.groupby('asset_class',as_index=False).weight.sum().rename(columns={'asset_class':'ticker'}),'Asset allocation')
                with b:
                    st.subheader('Currency exposure')
                    st.caption('Base-currency reporting includes FX. Listing currency alone does not measure economic currency exposure.')
                    if r.get('currency_exposure'):st.dataframe(r['currency_exposure'],width='stretch')
                    else:st.info('FX exposure awaits the connected model.')
                    st.subheader('Benchmark comparison')
                    st.caption('Compare against S&P 500 total return and an equity–bond benchmark in the same base currency.')
                    if st.button('Calculate benchmark comparison'):run('benchmark')
                    result('benchmark')
            with details:
                a,b=st.columns(2)
                with a:charts(df[df.asset_class.str.lower().isin(['equity','stock'])],'Individual equity composition')
                with b:charts(df[df.asset_class.str.lower().isin(['bond','fixed income'])],'Individual bond composition')
                view=df.copy();view['position']=view.weight.map(lambda w:'Short' if w<0 else 'Long' if w>0 else 'Flat')
                view['amount_base_currency']=view.weight*max(0,st.session_state.wealth-st.session_state.reserve)
                denom=view.groupby('asset_class').weight.transform(lambda w:w.abs().sum())
                view['within_class_absolute_share']=view.weight.abs()/denom.replace(0,float('nan'))
                if {'forecast_return','capm_return'}.issubset(view):view['expected_alpha']=view.forecast_return-view.capm_return
                st.dataframe(view,width='stretch',hide_index=True)
                st.caption('Weights and amounts refer to the deployable portfolio. Emergency reserves are separate. Within-class shares use absolute exposure; signed weights retain long/short direction. Equity CAPM alpha is not automatically a suitable bond pricing model.')
                if r.get('rationale'):st.write(r['rationale'])
    else:st.info('Connect the team’s optimization model to populate charts and holdings. Switch on the illustrative preview to explore the layout.')
