"""Presentation styles only; no financial calculations."""
import streamlit as st

def apply_styles():
    st.markdown('''<style>
    :root { --primary-color:#075dff; --text-color:#102447; --background-color:#f5f8ff; --secondary-background-color:#edf4ff; }
    html {font-size:16px;}
    .stApp {background:#f5f8ff;color:#102447;font-family:Arial,Helvetica,sans-serif;}
    [data-testid="stHeader"] {background:transparent;}
    .block-container {max-width:1600px;padding:1.15rem 1.5rem 2rem;}
    h1 {color:#0b2148!important;font-size:1.9rem!important;font-weight:800!important;letter-spacing:-.8px!important;padding:0 0 .35rem!important;line-height:1.15!important;}
    h2 {font-size:1.35rem!important;} h3 {font-size:1.12rem!important;color:#102447!important;font-weight:750!important;padding:.2rem 0 .5rem!important;}
    p {font-size:1rem;line-height:1.4;}[data-testid="stCaptionContainer"] p {font-size:.875rem;color:#607492;line-height:1.4;}
    [data-testid="stVerticalBlock"] {gap:.65rem;}
    [data-testid="stHorizontalBlock"] {gap:1rem;}
    [data-testid="stSidebar"] {background:linear-gradient(155deg,#102c59 0%,#061a3d 100%);min-width:225px!important;max-width:225px!important;width:225px!important;}
    [data-testid="stSidebarUserContent"] {padding:1.5rem .75rem!important;}
    [data-testid="stSidebar"] p,[data-testid="stSidebar"] label {color:#f5f8ff!important;}
    [data-testid="stSidebar"] [data-testid="stCaptionContainer"] p {color:#c5d4ed!important;font-size:.875rem;}
    .brand {font-size:1.45rem;font-weight:800;letter-spacing:.5px;color:white;white-space:nowrap;}
    [data-testid="stSidebar"] hr {border-color:#385078;margin:1rem 0;}
    [data-testid="stSidebar"] [role="radiogroup"] {gap:.35rem;}
    [data-testid="stSidebar"] [role="radiogroup"] label {padding:.6rem .55rem;border-radius:8px;width:100%;margin:0;}
    [data-testid="stSidebar"] [role="radiogroup"] label:has(input:checked) {background:#075dff;box-shadow:0 3px 12px #0002;}
    [data-testid="stSidebar"] [role="radiogroup"] label>div:first-child {display:none;}
    [data-testid="stSidebar"] [role="radiogroup"] label p {font-weight:600;font-size:.94rem;}
    [data-testid="stVerticalBlockBorderWrapper"]>div {background:white;border-color:#d4e1f6!important;border-radius:12px!important;}
    [data-testid="stVerticalBlockBorderWrapper"] {border-radius:12px!important;}
    [data-testid="stExpander"] {background:white;border:1px solid #d4e1f6!important;border-radius:10px;}
    [data-testid="stWidgetLabel"] p {font-size:.875rem!important;font-weight:600;color:#183257;}
    [data-testid="stNumberInputContainer"], [data-baseweb="select"]>div, [data-baseweb="input"], [data-baseweb="textarea"] {background:#fff!important;border-color:#d1dcef!important;border-radius:7px!important;min-height:36px!important;}
    [data-testid="stNumberInputContainer"] {height:36px!important;}
    [data-testid="stNumberInputContainer"] input {padding:.3rem .65rem!important;min-height:32px!important;height:32px!important;}
    input,textarea,[data-baseweb="select"] {font-size:.9rem!important;color:#193454!important;}
    input[type="checkbox"],input[type="radio"] {accent-color:#075dff!important;}
    [role="slider"] {background:#075dff!important;}
    [data-baseweb="slider"] [data-testid="stTickBar"] {color:#075dff!important;}
    [data-baseweb="slider"]>div>div>div {background-color:#075dff!important;}
    [data-testid="stSlider"] [data-testid="stThumbValue"] {color:#075dff!important;}
    [data-testid="stRadio"] label>div:first-child {color:#075dff!important;}
    [data-testid="stRadio"] label:has(input:checked)>div:first-child {background-color:#075dff!important;border-color:#075dff!important;}
    [data-testid="stCheckbox"] label:has(input:checked)>span {background-color:#075dff!important;border-color:#075dff!important;}
    .stButton button,.stDownloadButton button {border:1px solid #b7ccef;border-radius:8px;min-height:37px;color:#075dff;background:white;font-weight:600;}
    button[kind="primary"] {background:#075dff!important;color:#fff!important;border-color:#075dff!important;}
    button[kind="primary"]:hover {background:#004bdb!important;}
    [data-testid="stMetric"] {background:linear-gradient(135deg,#fff,#f1f6ff);border:1px solid #d4e1f6;border-radius:10px;padding:.8rem!important;}
    [data-testid="stMetricValue"] {color:#075dff;font-size:1.55rem!important;font-weight:750;}
    [data-testid="stMetricLabel"] p {font-size:.875rem!important;}
    [data-testid="stAlert"] {border-radius:9px;font-size:.875rem;}
    [data-testid="stChatMessage"] {border-radius:10px;background:#edf4ff;padding:.65rem;}
    [data-testid="stChatMessage"]:has([data-testid="stChatMessageAvatarUser"]) {background:#dceaff;}
    [data-testid="stChatInput"] {border:1px solid #b9cef2;border-radius:9px;background:white;}
    button[data-baseweb="tab"] {font-weight:650;color:#496181;}button[data-baseweb="tab"][aria-selected="true"] {color:#075dff;}
    [data-baseweb="tab-highlight"] {background:#075dff!important;}
    @media(min-width:1100px){[data-testid="stMainBlockContainer"]{padding-top:1rem!important;}}
    @media(max-width:800px){.block-container{padding:.8rem;}h1{font-size:1.6rem!important;}[data-testid="stSidebar"]{min-width:210px!important;max-width:210px!important;}}
    </style>''',unsafe_allow_html=True)
