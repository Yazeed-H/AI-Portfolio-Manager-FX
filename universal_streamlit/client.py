import json
import pandas as pd
import streamlit as st
from core.ai import respond
from ui.state import apply_proposal, snapshot, invalidate
from ui.actions import run, result

def render(key, enabled, model):
    st.title('Client Profile & AI')
    st.caption('Define the client, discuss assumptions, and build the investment plan.')
    left,right=st.columns([1.1,1],gap='medium')
    with left:
        with st.container(border=True):
            st.subheader('Client profile')
            a,b=st.columns(2)
            a.number_input('Age',18,100,key='age');b.number_input('Risk aversion · A',.1,30.0,step=.1,key='risk_aversion')
            a,b=st.columns(2)
            a.number_input('Initial wealth · including reserve',min_value=0.0,step=1000.0,key='wealth');b.number_input('Annual gross income',min_value=0.0,step=1000.0,key='income')
            a,b=st.columns(2)
            a.number_input('Investment horizon · years',1,70,key='horizon');b.number_input('Retirement age',18,100,key='retirement_age')
            a,b=st.columns(2)
            a.selectbox('Base currency',['CAD','USD'],key='currency');b.number_input('Emergency cash reserve',min_value=0.0,step=1000.0,key='reserve')
            st.slider('ESG preference strength',0,100,key='esg')
            st.radio('Investment universe',['US only','International'],horizontal=True,key='universe')
            st.toggle('Use a custom return target',key='custom_return')
            st.number_input('Desired annual return · %',min_value=0.0,max_value=100.0,step=0.5,key='desired_return_pct',disabled=not st.session_state.custom_return)
            st.caption('Annual nominal return in the base currency. The minimum meets or exceeds the calculated funding requirement, forecast SPY return, and your enabled desired return. This is an expected-return target, not a guarantee.')
            st.toggle('Allow short selling',key='allow_short')
            st.caption('No borrowing. Long purchases and required short collateral must fit within available investable wealth. Short-sale proceeds cannot fund extra long positions.')
            st.text_area('Preferences, restrictions and qualitative needs',key='preferences')
            if st.session_state.reserve>st.session_state.wealth:st.error('Emergency reserve exceeds initial wealth. Reconcile before running models.')
            a,b=st.columns(2)
            a.metric('Emergency reserve',f'{st.session_state.reserve:,.0f} {st.session_state.currency}')
            b.metric('Available for investment',f'{max(0,st.session_state.wealth-st.session_state.reserve):,.0f} {st.session_state.currency}')
        with st.expander('Cash-flow assumptions & future goals',expanded=True):
            st.caption('AI proposals are editable assumptions. Gross income needs an explicit disposable-income assumption; tax calculations are outside this app.')
            a,b=st.columns(2)
            a.number_input('Annual expenses',min_value=0.0,step=1000.0,key='expenses');b.number_input('Annual wage growth · %',-20.0,30.0,key='wage_growth')
            st.number_input('Annual expense growth · %',-10.0,30.0,key='expense_growth')
            st.number_input('Terminal wealth / inheritance target',min_value=0.0,key='inheritance')
            goals=st.data_editor(pd.DataFrame(st.session_state.get('goals',[]),columns=['purpose','year','amount']),num_rows='dynamic',key='goal_editor',width='stretch')
            st.session_state.goals=json.loads(goals.to_json(orient='records'))
            a,b=st.columns(2)
            if a.button('Build cash-flow schedule'):run('cashflows')
            if b.button('Find required return',type='primary'):run('required_return')
            invalidate()
            result('cashflows');result('required_return')
            targets=snapshot()['constraints']
            a,b,c=st.columns(3)
            a.metric('Calculated required return', 'Pending' if targets['required_return'] is None else f"{targets['required_return']:.2%}")
            b.metric('Desired return', 'Not set' if targets['desired_return'] is None else f"{targets['desired_return']:.2%}")
            st.caption('The SPY expected-return benchmark must be calculated in the same base currency before the minimum is available.')
            c.metric('Minimum expected return', 'Pending models' if targets['minimum_expected_return'] is None else f"{targets['minimum_expected_return']:.2%}")
        with st.expander('Risk preferences'):
            st.selectbox('VaR / ES confidence',[.95,.975,.99],format_func=lambda x:f'{x:.1%}',key='confidence')
            st.number_input('Risk horizon · trading days',1,252,key='risk_days')
            st.slider('Maximum acceptable VaR · % of wealth',.1,50.0,key='max_var')
            st.slider('Maximum acceptable ES · % of wealth',.1,75.0,key='max_es')
    with right:
        with st.container(border=True):
            st.subheader('✧ Universal AI')
            st.caption('Discuss risk tolerance, expenses, wage growth and asset preferences.')
            if not(key and enabled):st.info('Configure OPENAI_API_KEY and ENABLE_AI=true in Streamlit Secrets to connect the AI.')
            with st.container(height=390):
                for m in st.session_state.messages:
                    with st.chat_message(m['role']):st.markdown(m['content'])
            for p in st.session_state.proposals:
                st.markdown('**Proposed assumptions**');st.json(p)
                st.button('Apply proposed assumptions',on_click=apply_proposal,args=(p,))
            share=st.checkbox('Send this client profile and results to OpenAI when chatting')
            prompt=st.chat_input('Tell Universal about the client…',disabled=not(key and enabled and share))
            if prompt:
                invalidate();st.session_state.messages.append({'role':'user','content':prompt})
                try:
                    with st.spinner('Reviewing the plan…'):reply,traces=respond(key,model,st.session_state.messages,snapshot())
                    st.session_state.messages.append({'role':'assistant','content':reply})
                    for t in traces:
                        if t['module']=='propose_assumptions':st.session_state.proposals=[t['result']]
                        else:st.session_state.results[t['module']]=t['result']
                    st.rerun()
                except Exception:st.error('AI request failed. Check server Secrets, model access and API billing.')
            st.caption('AI suggests assumptions and assets. Installed Python models calculate results.')
