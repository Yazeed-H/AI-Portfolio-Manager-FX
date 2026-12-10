import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, Download, ExternalLink, Menu, Palette, X } from 'lucide-react';
import { ClientPage } from './components/ClientPage';
import { InternationalFinancePage } from './components/InternationalFinancePage';
import { PortfolioPage } from './components/PortfolioPage';
import { RiskPage } from './components/RiskPage';
import {
  buildPayload,
  DEFAULT_CLIENT_STATE,
  inputFingerprints,
  invalidatedModules,
  type FingerprintGroup,
} from './lib/state';
import { applyTheme, getStoredTheme, THEME_OPTIONS, type ThemeId } from './lib/theme';
import type {
  AssumptionProposal,
  ChatMessage,
  ClientState,
  ModelName,
  ModelResult,
} from './models/types';

type WorkspacePage =
  | 'Client & AI'
  | 'Portfolio'
  | 'Risk & Rebalancing'
  | 'International Finance';

async function readJsonSafe<T = any>(resp: Response): Promise<T> {
  const raw = await resp.text();
  const trimmed = raw.trim();
  if (!trimmed) {
    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status} ${resp.statusText || 'Error'}`.trim());
    }
    return {} as T;
  }
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    const looksLikeHtml = /^</.test(trimmed);
    const hint = looksLikeHtml
      ? `Server returned an HTML page (HTTP ${resp.status}) instead of JSON. Refresh or wait a moment if the server is restarting.`
      : `Server returned an invalid non-JSON response (HTTP ${resp.status}).`;
    throw new Error(hint);
  }
}

function nextAutoModule(s: ClientState, res: Record<string, ModelResult>): ModelName | null {
  const needs = (m: ModelName) => !res[m] || res[m].status === 'not_connected';
  const hasTickers = s.tickers.split(',').some((t) => t.trim().length > 0);
  const canInvest = s.wealth > s.reserve && s.horizon >= 1;

  if (res.cashflows?.status === 'ok' && canInvest && needs('required_return')) {
    return 'required_return';
  }
  if (hasTickers && needs('market_data')) {
    return 'market_data';
  }
  if (res.market_data?.status === 'ok' && needs('return_risk')) {
    return 'return_risk';
  }
  if (
    res.market_data?.status === 'ok' &&
    res.return_risk?.status === 'ok' &&
    res.required_return?.status === 'ok' &&
    canInvest &&
    needs('optimization')
  ) {
    return 'optimization';
  }
  if (
    res.market_data?.status === 'ok' &&
    res.return_risk?.status === 'ok' &&
    res.optimization?.status === 'ok' &&
    needs('risk_metrics')
  ) {
    return 'risk_metrics';
  }
  if (
    res.return_risk?.status === 'ok' &&
    res.optimization?.status === 'ok' &&
    needs('benchmark')
  ) {
    return 'benchmark';
  }
  if (res.market_data?.status === 'ok' && needs('international_finance')) {
    return 'international_finance';
  }
  return null;
}

export default function App() {
  const [page, setPage] = useState<WorkspacePage>('Client & AI');
  const [state, setState] = useState<ClientState>(DEFAULT_CLIENT_STATE);
  const [results, setResults] = useState<Record<string, ModelResult>>({});
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [proposals, setProposals] = useState<AssumptionProposal[]>([]);
  const [sessionGeminiKey, setSessionGeminiKey] = useState('');
  const [selectedModel, setSelectedModel] = useState('auto');
  const [lastActiveModel, setLastActiveModel] = useState<string | null>(null);
  const [serverConfig, setServerConfig] = useState({
    serverKeyConfigured: false,
    enabled: true,
    model: 'gemini-4-hydrogen',
  });
  const [connectOpen, setConnectOpen] = useState(true);
  const [runningModule, setRunningModule] = useState<string | null>(null);
  const [warningBanner, setWarningBanner] = useState<string | null>(null);
  const [chatBusy, setChatBusy] = useState(false);
  const [buildingCashflows, setBuildingCashflows] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [theme, setTheme] = useState<ThemeId>(() => getStoredTheme());

  const prevFingerprintsRef = useRef<Record<FingerprintGroup, string> | null>(null);
  const requestEpochRef = useRef(0);
  const lastUserInputAtRef = useRef(0);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  useEffect(() => {
    fetch('/api/config')
      .then((r) => readJsonSafe(r))
      .then((cfg) => {
        setServerConfig({
          serverKeyConfigured: Boolean(cfg.serverKeyConfigured),
          enabled: cfg.enabled !== false,
          model: cfg.model || 'gemini-4-hydrogen',
        });
        if (cfg.serverKeyConfigured) {
          setConnectOpen(false);
        }
      })
      .catch(() => {});
  }, []);

  // Replicate state.invalidate() whenever client inputs change
  const applyStateUpdate = (patch: Partial<ClientState>) => {
    requestEpochRef.current += 1;
    lastUserInputAtRef.current = Date.now();
    setState((prev) => {
      const next = { ...prev, ...patch };
      const payload = buildPayload(next, results);
      const currentFp = inputFingerprints(payload);
      if (prevFingerprintsRef.current) {
        const toClear = invalidatedModules(prevFingerprintsRef.current, currentFp);
        if (toClear.size > 0) {
          setResults((prevRes) => {
            const copy = { ...prevRes };
            for (const m of toClear) delete copy[m];
            return copy;
          });
        }
      }
      prevFingerprintsRef.current = currentFp;
      return next;
    });
  };

  // Initialize initial fingerprint once
  useEffect(() => {
    if (!prevFingerprintsRef.current) {
      prevFingerprintsRef.current = inputFingerprints(buildPayload(state, results));
    }
  }, []);

  const aiConfigured = Boolean(sessionGeminiKey.trim() || serverConfig.serverKeyConfigured);
  const aiEnabled = serverConfig.enabled;

  const runModelAction = async (moduleName: ModelName) => {
    const startEpoch = requestEpochRef.current;
    setWarningBanner(null);
    setRunningModule(moduleName);
    try {
      const payload = buildPayload(state, results);
      const resp = await fetch(`/api/model/${moduleName}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await readJsonSafe(resp);
      if (requestEpochRef.current !== startEpoch) {
        return;
      }
      if (!resp.ok && !data.result) {
        throw new Error(data.error || data.message || `Model request failed (HTTP ${resp.status})`);
      }
      const nextResults = data.results ?? results;
      if (data.results) {
        setResults(data.results);
      }
      if (
        moduleName === 'market_data' &&
        data.result?.status === 'ok' &&
        Array.isArray(data.result.dropped_tickers) &&
        data.result.dropped_tickers.length > 0
      ) {
        setWarningBanner(
          `Ticker issue(s) found for ${data.result.dropped_tickers
            .map((d: any) => d.ticker)
            .join(', ')}. Review and fix or remove them on the Portfolio tab.`
        );
      } else if (data.result && data.result.status !== 'ok') {
        setWarningBanner(data.result.message || 'Model unavailable');
      }
    } catch (err: any) {
      if (requestEpochRef.current === startEpoch) {
        setWarningBanner(err?.message ?? 'Failed to run model');
      }
    } finally {
      setRunningModule(null);
    }
  };

  // Automatically execute required_return, market_data, return_risk, optimization, risk_metrics, and benchmark
  useEffect(() => {
    if (runningModule !== null || chatBusy) return;
    const nextMod = nextAutoModule(state, results);
    if (!nextMod) return;
    const elapsedSinceInput = Date.now() - lastUserInputAtRef.current;
    const delay = elapsedSinceInput < 750 ? Math.max(40, 750 - elapsedSinceInput) : 40;
    const timer = window.setTimeout(() => {
      void runModelAction(nextMod);
    }, delay);
    return () => window.clearTimeout(timer);
  }, [state, results, runningModule, chatBusy]);

  const applyProposal = (p: AssumptionProposal) => {
    const allowedKeys = new Set([
      'age',
      'risk_aversion',
      'wealth',
      'income',
      'horizon',
      'retirement_age',
      'currency',
      'reserve',
      'esg',
      'universe',
      'allow_short',
      'preferences',
      'expenses',
      'wage_growth',
      'expense_growth',
      'inheritance',
      'goals',
      'confidence',
      'risk_days',
      'max_var',
      'max_es',
      'short_alpha_pct',
      'tickers',
    ]);
    const patch: Partial<ClientState> = {};
    for (const [k, v] of Object.entries(p.values ?? {})) {
      if (allowedKeys.has(k) && v !== undefined) {
        (patch as any)[k] = v;
      }
    }
    requestEpochRef.current += 1;
    lastUserInputAtRef.current = Date.now();
    setProposals([]);
    setState((prev) => {
      const next = { ...prev, ...patch };
      const prevFp = prevFingerprintsRef.current;
      const nextFp = inputFingerprints(buildPayload(next, results));
      const toClear = invalidatedModules(prevFp, nextFp);
      if (toClear.size > 0) {
        setResults((prevRes) => {
          const copy = { ...prevRes };
          for (const m of toClear) delete copy[m];
          return copy;
        });
      }
      prevFingerprintsRef.current = nextFp;
      return next;
    });
  };

  const handleSendChat = async (prompt: string) => {
    setChatError(null);
    const prevMessages = messages;
    const nextMessages: ChatMessage[] = [...prevMessages, { role: 'user', content: prompt }];
    setMessages(nextMessages);
    setChatBusy(true);
    try {
      const payload = buildPayload(state, results);
      const resp = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          apiKey: sessionGeminiKey.trim() || undefined,
          model: selectedModel === 'auto' ? undefined : selectedModel,
          messages: nextMessages,
          workspace: payload,
        }),
      });
      const data = await readJsonSafe(resp);
      if (!resp.ok) {
        throw new Error(data.error || `AI request failed (HTTP ${resp.status}).`);
      }
      if (typeof data.modelUsed === 'string' && data.modelUsed) {
        setLastActiveModel(data.modelUsed);
      }
      setMessages((prev) => [...prev, { role: 'assistant', content: data.reply }]);
      if (Array.isArray(data.traces)) {
        const nextResults = { ...results };
        let hasProposal = false;
        let mergedValues: AssumptionProposal['values'] = {};
        let mergedRationale = '';
        let mergedMessage = 'Proposed only; user must apply in interface.';
        for (const t of data.traces) {
          if (t.applied === false) continue;
          if (t.module === 'propose_assumptions' && t.result?.status === 'ok') {
            hasProposal = true;
            if (t.result.values && typeof t.result.values === 'object') {
              mergedValues = { ...mergedValues, ...t.result.values };
            }
            if (typeof t.result.rationale === 'string' && t.result.rationale) {
              mergedRationale = t.result.rationale;
            }
            if (typeof t.result.message === 'string' && t.result.message) {
              mergedMessage = t.result.message;
            }
          } else if (t.module) {
            nextResults[t.module] = t.result;
          }
        }
        setResults(nextResults);
        if (hasProposal) {
          setProposals([
            {
              status: 'ok',
              values: mergedValues,
              rationale: mergedRationale,
              message: mergedMessage,
            },
          ]);
        }
      }
    } catch (err: any) {
      setMessages(prevMessages);
      setChatError(
        err?.message ||
          'AI request failed. Check your Gemini API key, model selection, and network connection.'
      );
    } finally {
      setChatBusy(false);
    }
  };

  const handleBuildCashflowsWithAi = async () => {
    if (chatBusy || runningModule !== null) return;
    if (!aiEnabled) {
      setChatError('AI is disabled by server configuration.');
      return;
    }
    if (!aiConfigured) {
      setConnectOpen(true);
      setChatError(
        'Enter your Gemini API key in "Connect AI" in the sidebar so the assistant can build your cash-flow schedule.'
      );
      return;
    }
    setBuildingCashflows(true);
    try {
      await handleSendChat(
        'Please build and submit the annual cash-flow forecast right now using my current applied client profile (call submit_cashflow_forecast immediately).'
      );
    } finally {
      setBuildingCashflows(false);
    }
  };

  const handleExportPlan = () => {
    const payload = buildPayload(state, results);
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'universal_plan.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between px-3 py-6 text-[var(--sidebar-text)]">
      <div className="space-y-4">
        <div>
          <div className="font-display whitespace-nowrap text-[1.4rem] font-extrabold tracking-wide text-white">
            ▥ UNIVERSAL
          </div>
          <p className="mt-1 text-[0.875rem] text-[var(--sidebar-muted)]">
            Invest in your universe
          </p>
        </div>

        <hr className="border-[var(--sidebar-border)]" />

        <nav className="space-y-1.5" aria-label="Workspace">
          {(
            [
              'Client & AI',
              'Portfolio',
              'Risk & Rebalancing',
              'International Finance',
            ] as WorkspacePage[]
          ).map((item) => {
            const active = page === item;
            return (
              <button
                key={item}
                type="button"
                onClick={() => {
                  setPage(item);
                  setWarningBanner(null);
                  setMobileMenuOpen(false);
                }}
                className={`w-full rounded-[8px] px-2.5 py-2.5 text-left text-[0.94rem] font-semibold transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[var(--sidebar-active-bg,var(--accent-primary))] text-[var(--text-on-accent)] shadow-[0_3px_12px_rgba(32,20,54,0.28)]'
                    : 'text-[var(--sidebar-text)] hover:bg-white/10'
                }`}
              >
                {item}
              </button>
            );
          })}
        </nav>

        <hr className="border-[var(--sidebar-border)]" />

        {/* Theme Switcher */}
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--sidebar-muted)]">
            <Palette className="h-3.5 w-3.5" />
            <span>Workspace theme</span>
          </div>
          <div
            role="group"
            aria-label="Workspace theme"
            className="grid grid-cols-2 gap-1 rounded-[9px] border border-[var(--sidebar-border)] bg-white/10 p-1"
          >
            {THEME_OPTIONS.map((opt, idx) => {
              const active = theme === opt.id;
              const isLastOdd = THEME_OPTIONS.length % 2 === 1 && idx === THEME_OPTIONS.length - 1;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setTheme(opt.id)}
                  className={`flex items-center justify-center gap-1.5 rounded-[6px] px-1.5 py-1.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                    isLastOdd ? 'col-span-2' : ''
                  } ${
                    active
                      ? 'bg-white/25 text-white shadow-sm'
                      : 'text-[var(--sidebar-muted)] hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className="inline-block h-2.5 w-2.5 shrink-0 rounded-[3px] border border-white/40"
                    style={{ background: `linear-gradient(135deg, ${opt.swatch} 50%, ${opt.accent} 50%)` }}
                  />
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <label className="flex cursor-pointer items-start gap-2.5 text-sm text-[var(--sidebar-text)]">
          <input
            type="checkbox"
            checked={state.demo}
            onChange={(e) => applyStateUpdate({ demo: e.target.checked })}
            className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--accent-primary)]"
          />
          <span className="leading-snug">Preview illustrative portfolio</span>
        </label>

        {/* Connect AI expander */}
        <div className="rounded-[10px] border border-[var(--sidebar-border)] bg-white/5">
          <button
            type="button"
            onClick={() => setConnectOpen((o) => !o)}
            className="flex w-full items-center justify-between px-3 py-2.5 text-left text-sm font-semibold text-white"
          >
            <span>Connect AI</span>
            {connectOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
          </button>
          {connectOpen && (
            <div className="space-y-2 border-t border-[var(--sidebar-border)] p-3 text-xs">
              <label className="block font-semibold text-[var(--sidebar-text)]">Gemini API key</label>
              <input
                type="password"
                value={sessionGeminiKey}
                onChange={(e) => setSessionGeminiKey(e.target.value)}
                placeholder="AIza... or AQ...."
                autoComplete="off"
                className="h-8 w-full rounded-[7px] border border-[var(--border-input)] bg-[var(--bg-input)] px-2 text-xs text-[var(--text-primary)]"
              />
              <label className="block pt-1 font-semibold text-[var(--sidebar-text)]">Gemini model</label>
              <select
                value={selectedModel}
                onChange={(e) => setSelectedModel(e.target.value)}
                className="h-8 w-full rounded-[7px] border border-[var(--border-input)] bg-[var(--bg-input)] px-2 text-xs text-[var(--text-primary)]"
              >
                <option value="auto">Auto ({serverConfig.model})</option>
                <option value="gemini-4-hydrogen">gemini-4-hydrogen</option>
                <option value="gemini-2.5-flash">gemini-2.5-flash</option>
                <option value="gemini-3.5-flash-lite">gemini-3.5-flash-lite</option>
              </select>
              {serverConfig.serverKeyConfigured && (
                <p className="text-[11px] leading-relaxed text-[#9fc2ff]">
                  Server Gemini key configured (optional session override above).
                </p>
              )}
              <p className="text-[11px] leading-relaxed text-[var(--sidebar-muted)]">
                Use your Google AI Studio Gemini API key or server environment key.
              </p>
              <a
                href="https://aistudio.google.com/apikey"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-[7px] border border-[var(--sidebar-border)] bg-white/10 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-white/20"
              >
                <span>Get a Gemini API key</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          )}
        </div>

        <div className="space-y-1 text-xs text-[var(--sidebar-muted)]">
          <p>
            {aiConfigured && aiEnabled
              ? `Gemini connected · ${
                  selectedModel === 'auto'
                    ? lastActiveModel || serverConfig.model
                    : selectedModel
                }`
              : 'Gemini not connected · add a key above'}
          </p>
          <p>Master code: PROJECT.ipynb</p>
          <p>Research simulation · no live trading</p>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] transition-colors duration-200">
      {/* Desktop Sidebar */}
      <aside className="universal-sidebar hidden w-[238px] shrink-0 md:block">
        <div className="sticky top-0 h-screen overflow-y-auto">{sidebarContent}</div>
      </aside>

      {/* Mobile Header + Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div className="universal-sidebar h-full w-[238px] overflow-y-auto shadow-xl">
            <div className="flex justify-end px-3 pt-3">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="rounded p-1 text-white hover:bg-white/10"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {sidebarContent}
          </div>
          <div className="flex-1 bg-black/50" onClick={() => setMobileMenuOpen(false)} />
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 overflow-x-hidden">
        <div className="mx-auto max-w-[1600px] px-4 py-4 sm:px-6 lg:py-5">
          {/* Mobile menu bar & compact theme toggle */}
          <div className="mb-3 flex items-center justify-between gap-2 md:hidden">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="inline-flex items-center gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-1.5 text-sm font-semibold text-[var(--text-primary)] whitespace-nowrap"
            >
              <Menu className="h-4 w-4" />
              <span>▥ UNIVERSAL</span>
            </button>
            <div className="flex items-center gap-2">
              <select
                aria-label="Theme"
                value={theme}
                onChange={(e) => setTheme(e.target.value as ThemeId)}
                className="h-8 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 text-xs font-semibold text-[var(--text-primary)]"
              >
                {THEME_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <span className="text-xs font-semibold text-[var(--text-accent)] whitespace-nowrap">{page}</span>
            </div>
          </div>

          {warningBanner && (
            <div className="mb-4 flex items-center justify-between rounded-[9px] border border-amber-300 dark:border-amber-700/70 bg-amber-50 dark:bg-amber-950/50 px-4 py-2.5 text-xs font-medium text-amber-900 dark:text-amber-200">
              <span>{warningBanner}</span>
              <button
                type="button"
                onClick={() => setWarningBanner(null)}
                className="ml-4 font-bold hover:underline"
              >
                Dismiss
              </button>
            </div>
          )}

          {page === 'Client & AI' && (
            <ClientPage
              state={state}
              updateState={applyStateUpdate}
              results={results}
              runModelAction={runModelAction}
              runningModule={runningModule}
              messages={messages}
              proposals={proposals}
              applyProposal={applyProposal}
              aiConfigured={aiConfigured}
              aiEnabled={aiEnabled}
              onSendChat={handleSendChat}
              onBuildCashflows={handleBuildCashflowsWithAi}
              buildingCashflows={buildingCashflows}
              chatBusy={chatBusy}
              chatError={chatError}
            />
          )}

          {page === 'Portfolio' && (
            <PortfolioPage
              state={state}
              updateState={applyStateUpdate}
              results={results}
              runModelAction={runModelAction}
              runningModule={runningModule}
            />
          )}

          {page === 'Risk & Rebalancing' && (
            <RiskPage
              state={state}
              updateState={applyStateUpdate}
              results={results}
              runModelAction={runModelAction}
              runningModule={runningModule}
            />
          )}

          {page === 'International Finance' && (
            <InternationalFinancePage
              state={state}
              updateState={applyStateUpdate}
              results={results}
              runModelAction={runModelAction}
              runningModule={runningModule}
            />
          )}

          <hr className="my-6 border-[var(--border-hairline)]" />

          <div className="space-y-2 pb-4">
            <button
              type="button"
              onClick={handleExportPlan}
              className="inline-flex min-h-[37px] items-center gap-2 rounded-[8px] border border-[var(--border-button)] bg-[var(--bg-surface)] px-4 py-1.5 text-sm font-semibold text-[var(--text-accent)] hover:bg-[var(--bg-hover)] whitespace-nowrap"
            >
              <Download className="h-4 w-4" />
              <span>Export plan &amp; results</span>
            </button>
            <p className="text-xs text-[var(--text-muted)]">
              Session workspace · download your plan before closing.
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}
