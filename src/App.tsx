import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, Download, ExternalLink, Menu, X } from 'lucide-react';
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

export default function App() {
  const [page, setPage] = useState<WorkspacePage>('Client & AI');
  const [state, setState] = useState<ClientState>(DEFAULT_CLIENT_STATE);
  const [results, setResults] = useState<Record<string, ModelResult>>({});
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [proposals, setProposals] = useState<AssumptionProposal[]>([]);
  const [sessionGeminiKey, setSessionGeminiKey] = useState('');
  const [serverConfig, setServerConfig] = useState({
    serverKeyConfigured: false,
    enabled: true,
    model: 'gemini-4-hydrogen',
  });
  const [connectOpen, setConnectOpen] = useState(true);
  const [runningModule, setRunningModule] = useState<string | null>(null);
  const [warningBanner, setWarningBanner] = useState<string | null>(null);
  const [chatBusy, setChatBusy] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const prevFingerprintsRef = useRef<Record<FingerprintGroup, string> | null>(null);

  useEffect(() => {
    fetch('/api/config')
      .then((r) => r.json())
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
    setWarningBanner(null);
    setRunningModule(moduleName);
    try {
      const payload = buildPayload(state, results);
      const resp = await fetch(`/api/model/${moduleName}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await resp.json();
      if (data.results) {
        setResults(data.results);
      }
      if (data.result && data.result.status !== 'ok') {
        setWarningBanner(data.result.message || 'Model unavailable');
      }
    } catch (err: any) {
      setWarningBanner(err?.message ?? 'Failed to run model');
    } finally {
      setRunningModule(null);
    }
  };

  const applyProposal = (p: AssumptionProposal) => {
    const allowedKeys = new Set([
      'risk_aversion',
      'expenses',
      'wage_growth',
      'expense_growth',
      'reserve',
      'tickers',
    ]);
    const patch: Partial<ClientState> = {};
    for (const [k, v] of Object.entries(p.values ?? {})) {
      if (allowedKeys.has(k)) {
        (patch as any)[k] = v;
      }
    }
    setProposals([]);
    setResults({});
    setState((prev) => {
      const next = { ...prev, ...patch };
      prevFingerprintsRef.current = inputFingerprints(buildPayload(next, {}));
      return next;
    });
  };

  const handleSendChat = async (prompt: string) => {
    setChatError(null);
    const nextMessages: ChatMessage[] = [...messages, { role: 'user', content: prompt }];
    setMessages(nextMessages);
    setChatBusy(true);
    try {
      const payload = buildPayload(state, results);
      const resp = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          apiKey: sessionGeminiKey.trim() || undefined,
          messages: nextMessages,
          workspace: payload,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || 'AI request failed.');
      }
      setMessages((prev) => [...prev, { role: 'assistant', content: data.reply }]);
      if (Array.isArray(data.traces)) {
        const nextResults = { ...results };
        let nextProposals: AssumptionProposal[] | null = null;
        for (const t of data.traces) {
          if (t.applied === false) continue;
          if (t.module === 'propose_assumptions') {
            nextProposals = [t.result];
          } else if (t.module) {
            nextResults[t.module] = t.result;
          }
        }
        setResults(nextResults);
        if (nextProposals) setProposals(nextProposals);
      }
    } catch (err: any) {
      setChatError(
        err?.message ||
          'AI request failed. Check server configuration, model access and API billing.'
      );
    } finally {
      setChatBusy(false);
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
    <div className="flex h-full flex-col justify-between px-3 py-6 text-[#f5f8ff]">
      <div className="space-y-4">
        <div>
          <div className="whitespace-nowrap text-[1.4rem] font-extrabold tracking-wide text-white">
            ▥ UNIVERSAL
          </div>
          <p className="mt-1 text-[0.875rem] text-[#c5d4ed]">Investment research workspace</p>
        </div>

        <hr className="border-[#385078]" />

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
                className={`w-full rounded-[8px] px-2.5 py-2.5 text-left text-[0.94rem] font-semibold transition-colors ${
                  active
                    ? 'bg-[#075dff] text-white shadow-[0_3px_12px_rgba(0,0,0,0.18)]'
                    : 'text-[#f5f8ff] hover:bg-white/10'
                }`}
              >
                {item}
              </button>
            );
          })}
        </nav>

        <hr className="border-[#385078]" />

        <label className="flex cursor-pointer items-start gap-2.5 text-sm text-[#f5f8ff]">
          <input
            type="checkbox"
            checked={state.demo}
            onChange={(e) => applyStateUpdate({ demo: e.target.checked })}
            className="mt-0.5 h-4 w-4 shrink-0 accent-[#075dff]"
          />
          <span className="leading-snug">Preview illustrative portfolio</span>
        </label>

        {/* Connect AI expander */}
        <div className="rounded-[10px] border border-[#385078] bg-white/5">
          <button
            type="button"
            onClick={() => setConnectOpen((o) => !o)}
            className="flex w-full items-center justify-between px-3 py-2.5 text-left text-sm font-semibold text-white"
          >
            <span>Connect AI</span>
            {connectOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
          </button>
          {connectOpen && (
            <div className="space-y-2 border-t border-[#385078] p-3 text-xs">
              <label className="block font-semibold text-[#f5f8ff]">Gemini API key</label>
              <input
                type="password"
                value={sessionGeminiKey}
                onChange={(e) => setSessionGeminiKey(e.target.value)}
                placeholder="AIza..."
                autoComplete="off"
                className="h-8 w-full rounded-[7px] border border-[#d1dcef] bg-white px-2 text-xs text-[#193454]"
              />
              {serverConfig.serverKeyConfigured && (
                <p className="text-[11px] leading-relaxed text-[#9fc2ff]">
                  Server Gemini key configured (optional session override above).
                </p>
              )}
              <p className="text-[11px] leading-relaxed text-[#c5d4ed]">
                Use your Google AI Studio Gemini API key or server environment key.
              </p>
              <a
                href="https://aistudio.google.com/apikey"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-[7px] border border-[#5b77a6] bg-white/10 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-white/20"
              >
                <span>Get a Gemini API key</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          )}
        </div>

        <div className="space-y-1 text-xs text-[#c5d4ed]">
          <p>
            {aiConfigured && aiEnabled
              ? `Gemini connected · ${serverConfig.model}`
              : 'Gemini not connected · add a key above'}
          </p>
          <p>Master code: PROJECT.ipynb</p>
          <p>Research simulation · no live trading</p>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#f5f8ff] text-[#102447]">
      {/* Desktop Sidebar */}
      <aside className="universal-sidebar hidden w-[225px] shrink-0 md:block">
        <div className="sticky top-0 h-screen overflow-y-auto">{sidebarContent}</div>
      </aside>

      {/* Mobile Header + Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div className="universal-sidebar h-full w-[225px] overflow-y-auto shadow-xl">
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
          <div className="flex-1 bg-black/40" onClick={() => setMobileMenuOpen(false)} />
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 overflow-x-hidden">
        <div className="mx-auto max-w-[1600px] px-4 py-4 sm:px-6 lg:py-5">
          {/* Mobile menu bar */}
          <div className="mb-3 flex items-center justify-between md:hidden">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="inline-flex items-center gap-2 rounded-lg border border-[#d4e1f6] bg-white px-3 py-1.5 text-sm font-semibold text-[#102447]"
            >
              <Menu className="h-4 w-4" />
              <span>▥ UNIVERSAL</span>
            </button>
            <span className="text-xs font-semibold text-[#075dff]">{page}</span>
          </div>

          {warningBanner && (
            <div className="mb-4 flex items-center justify-between rounded-[9px] border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs font-medium text-amber-900">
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

          <hr className="my-6 border-[#d4e1f6]" />

          <div className="space-y-2 pb-4">
            <button
              type="button"
              onClick={handleExportPlan}
              className="inline-flex min-h-[37px] items-center gap-2 rounded-[8px] border border-[#b7ccef] bg-white px-4 py-1.5 text-sm font-semibold text-[#075dff] hover:bg-[#edf4ff]"
            >
              <Download className="h-4 w-4" />
              <span>Export plan &amp; results</span>
            </button>
            <p className="text-xs text-[#607492]">
              Session workspace · download your plan before closing.
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}
