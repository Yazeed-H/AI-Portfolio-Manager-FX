import pandas as pd
import streamlit as st
from validation import portfolio_table
from state import invalidate
from actions import run, result
from charts import charts

def render():
    st.title('Portfolio Overview')
    st.caption('Review allocation, holdings, forecasts and currency exposure.')
    with st.expander('Universe & model controls'):
        st.text_input('Reviewed tickers · comma separated',key='tickers')
        tickers=list(dict.fromkeys(t.strip().upper() for t in st.session_state.tickers.split(',') if t.strip()))
        if tickers:
            existing=st.session_state.get('asset_settings',{})
            settings=st.data_editor(pd.DataFrame([
                {'ticker':t,'asset_class':existing.get(t,{}).get('asset_class','Auto'),
                 'assumed_maturity_years':existing.get(t,{}).get('assumed_maturity_years',10.0)}
                for t in tickers]),hide_index=True,disabled=['ticker'],key='asset_settings_editor',width='stretch',
                column_config={'asset_class':st.column_config.SelectboxColumn('Asset class',options=['Auto','Equity','Bond'],required=True),
                               'assumed_maturity_years':st.column_config.NumberColumn('Assumed bond ETF maturity · years',min_value=0.1,max_value=100.0,step=0.5,required=True)})
            st.session_state.asset_settings=settings.set_index('ticker').to_dict('index')
            st.caption('Auto uses Yahoo classification. Override an ambiguous classification here. Bond holdings must be ETFs. Maturity is used only when published duration/maturity is unavailable.')
        a,b=st.columns(2)
        market_data=st.session_state.results.get('market_data',{})
        rate=market_data.get('risk_free_rate') if market_data.get('status')=='ok' else None
        a.metric('FRED DGS30 · cash-rate proxy', 'Download data first' if rate is None else f'{rate:.2%}')
        b.metric('Reporting currency',st.session_state.currency)
        if rate is not None:
            st.caption(f"FRED observation: {market_data.get('risk_free_as_of_date', '—')}. {market_data.get('risk_free_proxy_assumption', '')}")
        st.caption('Short-selling permission is set in Client & AI. Borrowing is disabled for every portfolio.')
        a,b,c=st.columns(3)
        if a.button('Download market data'):run('market_data')
        if b.button('Estimate returns & beta'):run('return_risk')
        if c.button('Optimize portfolio',type='primary'):run('optimization')
        result('market_data');result('return_risk');result('optimization')
        estimates=st.session_state.results.get('return_risk',{})
        if estimates.get('status')=='ok':
            st.dataframe(estimates['estimates'],hide_index=True,width='stretch')
            st.caption('SHORT_SIGNAL identifies alpha below −2.5%; a short is eligible only when the client also allows it. HOLD_OR_INCLUDE leaves inclusion to the reviewed universe and optimizer; no short is forced.')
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
                    st.caption('Compare the optimized expected return with the existing SPY forecast in the same base currency.')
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
    else:st.info('Download market data, estimate returns and run optimization to populate holdings. Missing cash-flow forecasts or data are reported by the model.')
