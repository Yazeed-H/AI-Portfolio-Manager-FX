"""Allocation charts; absolute exposure pies and signed short weights."""
import plotly.express as px
import streamlit as st

def charts(df,title):
    if df.empty:st.info('No positions in this asset class.');return
    df=df.copy();df['absolute_exposure']=df.weight.abs()
    if df.absolute_exposure.sum()==0:st.info('No exposure.');return
    short=(df.weight<0).any()
    fig=px.pie(df,names='ticker',values='absolute_exposure',hole=.62,title=title+(' · absolute exposure' if short else ''),color_discrete_sequence=['#075dff','#4d94ff','#8ac4ff','#173d85','#72ded5','#b2bfff'])
    fig.update_layout(paper_bgcolor='rgba(0,0,0,0)',margin=dict(t=50,b=15,l=0,r=0),height=330)
    st.plotly_chart(fig,width='stretch')
    if short:
        st.caption('Pie slices are |weight| / sum(|weight|), not signed allocation.')
        st.plotly_chart(px.bar(df,x='ticker',y='weight',title='Signed portfolio weights'),width='stretch')
