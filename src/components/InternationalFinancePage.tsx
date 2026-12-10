import React, { useEffect, useState } from 'react';
import { analyzeCurrencyRisk, analyzeParityAndCarry } from '../lib/intlMath';
import type { ClientState, ModelName, ModelResult } from '../models/types';
import { DataTable, Expander, MetricCard, ResultExpander } from './ResultExpander';

interface InternationalFinancePageProps {
  state: ClientState;
  updateState: (patch: Partial<ClientState>) => void;
  results: Record<string, ModelResult>;
  runModelAction: (moduleName: ModelName) => Promise<void>;
  runningModule: string | null;
}

export const InternationalFinancePage: React.FC<InternationalFinancePageProps> = ({
  state,
  updateState,
  results,
  runModelAction,
  runningModule,
}) => {
  const intlResult = results.international_finance;
  const marketData = results.market_data;
  const ageFactor = state.age < 40 ? 1.0 : state.age < 60 ? 0.85 : 0.7;
  const effAversion = state.risk_aversion / ageFactor;

  // Interactive parameters (default to Econ 9503 numerical example: sigma_USD = 20%, sigma_FX = 10%, rho = -0.50)
  const [sourceMode, setSourceMode] = useState<'empirical' | 'custom'>('custom');
  const [sigmaLocalPct, setSigmaLocalPct] = useState(20.0);
  const [sigmaFxPct, setSigmaFxPct] = useState(10.0);
  const [rho, setRho] = useState(-0.5);
  const [expLocalPct, setExpLocalPct] = useState(5.0);
  const [spotRate, setSpotRate] = useState(1.4);

  // Two-state natural hedge simulator (Slides 9-11)
  const [recProb, setRecProb] = useState(50);
  const [recLocal, setRecLocal] = useState(-20);
  const [recFx, setRecFx] = useState(10);
  const [expLocalState, setExpLocalState] = useState(30);
  const [expFxState, setExpFxState] = useState(-10);

  // Sync from empirical model when newly computed
  useEffect(() => {
    if (intlResult?.status === 'ok' && intlResult.portfolio_analysis) {
      const pa = intlResult.portfolio_analysis;
      setSigmaLocalPct(Number((pa.sigmaLocal * 100).toFixed(2)));
      setSigmaFxPct(Number((pa.sigmaFx * 100).toFixed(2)));
      setRho(Number(pa.rho.toFixed(3)));
      setExpLocalPct(Number((pa.expectedLocal * 100 || 5.0).toFixed(2)));
      if (typeof intlResult.usdcad_spot === 'number') {
        setSpotRate(Number(intlResult.usdcad_spot.toFixed(4)));
      }
      setSourceMode('empirical');
    }
  }, [intlResult?.as_of_date, intlResult?.sleeve_label, intlResult?.status]);

  const parity = analyzeParityAndCarry(
    spotRate,
    state.cad_rf_pct / 100,
    state.usd_rf_pct / 100,
    state.uip_beta
  );

  const analysis = analyzeCurrencyRisk({
    sigmaLocal: sigmaLocalPct / 100,
    sigmaFx: sigmaFxPct / 100,
    rho,
    expectedLocal: expLocalPct / 100,
    expectedFx: parity.empiricalExpectedFx,
    hedgeRatio: state.hedge_ratio / 100,
    forwardCarry: parity.forwardCarry,
    effectiveAversion: effAversion,
  });

  // Two-state computation (exact multiplicative identity)
  const pRec = Math.min(1, Math.max(0, recProb / 100));
  const pExp = 1 - pRec;
  const rRecLocal = recLocal / 100;
  const rRecFx = recFx / 100;
  const rExpLocal = expLocalState / 100;
  const rExpFx = expFxState / 100;

  const rRecCad = (1 + rRecLocal) * (1 + rRecFx) - 1;
  const rExpCad = (1 + rExpLocal) * (1 + rExpFx) - 1;
  const meanLocal2 = pRec * rRecLocal + pExp * rExpLocal;
  const meanFx2 = pRec * rRecFx + pExp * rExpFx;
  const meanCad2 = pRec * rRecCad + pExp * rExpCad;
  const varLocal2 =
    pRec * Math.pow(rRecLocal - meanLocal2, 2) + pExp * Math.pow(rExpLocal - meanLocal2, 2);
  const varCad2 =
    pRec * Math.pow(rRecCad - meanCad2, 2) + pExp * Math.pow(rExpCad - meanCad2, 2);
  const cov2 =
    pRec * (rRecLocal - meanLocal2) * (rRecFx - meanFx2) +
    pExp * (rExpLocal - meanLocal2) * (rExpFx - meanFx2);

  // SVG Chart A: Volatility vs Correlation (Slide 15)
  const chartA = (() => {
    const W = 440;
    const H = 220;
    const pad = { l: 44, r: 16, t: 18, b: 32 };
    const iw = W - pad.l - pad.r;
    const ih = H - pad.t - pad.b;

    const rhos: number[] = [];
    for (let i = -20; i <= 20; i++) rhos.push(i / 20);
    const vols = rhos.map((r) => {
      const v = Math.max(
        0,
        Math.pow(analysis.sigmaLocal, 2) +
          Math.pow(analysis.sigmaFx, 2) +
          2 * r * analysis.sigmaLocal * analysis.sigmaFx
      );
      return Math.sqrt(v) * 100;
    });
    const fullHedgePct = analysis.volFullHedge * 100;
    const minY = Math.max(0, Math.floor(Math.min(...vols, fullHedgePct) - 2));
    const maxY = Math.ceil(Math.max(...vols, fullHedgePct) + 2);
    const xPos = (r: number) => pad.l + ((r + 1) / 2) * iw;
    const yPos = (v: number) => pad.t + (1 - (v - minY) / Math.max(1, maxY - minY)) * ih;

    const pathD = rhos
      .map((r, i) => `${i === 0 ? 'M' : 'L'} ${xPos(r).toFixed(1)} ${yPos(vols[i]).toFixed(1)}`)
      .join(' ');

    const curVol = analysis.volUnhedged * 100;
    const thresholdValid = analysis.rhoBeatFull >= -1 && analysis.rhoBeatFull <= 1;

    return (
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full">
        {/* Grid lines */}
        {[-1, -0.5, 0, 0.5, 1].map((tick) => (
          <g key={tick}>
            <line
              x1={xPos(tick)}
              y1={pad.t}
              x2={xPos(tick)}
              y2={H - pad.b}
              stroke="#e6eefb"
              strokeWidth={1}
            />
            <text
              x={xPos(tick)}
              y={H - 10}
              textAnchor="middle"
              className="fill-[#607492] text-[10px]"
            >
              {tick.toFixed(1)}
            </text>
          </g>
        ))}
        {[minY, (minY + maxY) / 2, maxY].map((yv, idx) => (
          <g key={idx}>
            <line
              x1={pad.l}
              y1={yPos(yv)}
              x2={W - pad.r}
              y2={yPos(yv)}
              stroke="#e6eefb"
              strokeWidth={1}
            />
            <text
              x={pad.l - 6}
              y={yPos(yv) + 3}
              textAnchor="end"
              className="fill-[#607492] text-[10px]"
            >
              {yv.toFixed(0)}%
            </text>
          </g>
        ))}

        {/* Full hedge reference line (USD stock / hedged) */}
        <line
          x1={pad.l}
          y1={yPos(fullHedgePct)}
          x2={W - pad.r}
          y2={yPos(fullHedgePct)}
          stroke="#607492"
          strokeDasharray="5 4"
          strokeWidth={1.5}
        />

        {/* Natural-hedge threshold marker */}
        {thresholdValid && (
          <line
            x1={xPos(analysis.rhoBeatFull)}
            y1={pad.t}
            x2={xPos(analysis.rhoBeatFull)}
            y2={H - pad.b}
            stroke="#0ca678"
            strokeDasharray="3 3"
            strokeWidth={1.2}
          />
        )}

        {/* Unhedged CAD curve */}
        <path d={pathD} fill="none" stroke="#075dff" strokeWidth={2.5} />

        {/* Current rho dot */}
        <circle
          cx={xPos(rho)}
          cy={yPos(curVol)}
          r={5}
          fill="#075dff"
          stroke="#ffffff"
          strokeWidth={2}
        />

        <text
          x={W / 2}
          y={H - 0}
          textAnchor="middle"
          className="fill-[#183257] text-[10px] font-semibold"
        >
          Correlation ρ(R_Local, R_FX)
        </text>
      </svg>
    );
  })();

  // SVG Chart B: Hedged Volatility vs Hedge Ratio h in [0, 1]
  const chartB = (() => {
    const W = 440;
    const H = 220;
    const pad = { l: 44, r: 16, t: 18, b: 32 };
    const iw = W - pad.l - pad.r;
    const ih = H - pad.t - pad.b;

    const hs: number[] = [];
    for (let i = 0; i <= 20; i++) hs.push(i / 20);
    const vols = hs.map((h) => Math.sqrt(analysis.varianceAt(h)) * 100);
    const minY = Math.max(0, Math.floor(Math.min(...vols) - 1.5));
    const maxY = Math.ceil(Math.max(...vols) + 1.5);
    const xPos = (h: number) => pad.l + h * iw;
    const yPos = (v: number) => pad.t + (1 - (v - minY) / Math.max(1, maxY - minY)) * ih;

    const pathD = hs
      .map((h, i) => `${i === 0 ? 'M' : 'L'} ${xPos(h).toFixed(1)} ${yPos(vols[i]).toFixed(1)}`)
      .join(' ');

    return (
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full">
        {[0, 0.25, 0.5, 0.75, 1].map((tick) => (
          <g key={tick}>
            <line
              x1={xPos(tick)}
              y1={pad.t}
              x2={xPos(tick)}
              y2={H - pad.b}
              stroke="#e6eefb"
              strokeWidth={1}
            />
            <text
              x={xPos(tick)}
              y={H - 10}
              textAnchor="middle"
              className="fill-[#607492] text-[10px]"
            >
              {(tick * 100).toFixed(0)}%
            </text>
          </g>
        ))}
        {[minY, (minY + maxY) / 2, maxY].map((yv, idx) => (
          <g key={idx}>
            <line
              x1={pad.l}
              y1={yPos(yv)}
              x2={W - pad.r}
              y2={yPos(yv)}
              stroke="#e6eefb"
              strokeWidth={1}
            />
            <text
              x={pad.l - 6}
              y={yPos(yv) + 3}
              textAnchor="end"
              className="fill-[#607492] text-[10px]"
            >
              {yv.toFixed(1)}%
            </text>
          </g>
        ))}

        <path d={pathD} fill="none" stroke="#075dff" strokeWidth={2.5} />

        {/* Min-Var optimal h* marker */}
        <circle
          cx={xPos(analysis.hStarMv)}
          cy={yPos(analysis.volAtOptimalMv * 100)}
          r={5}
          fill="#0ca678"
          stroke="#ffffff"
          strokeWidth={2}
        />

        {/* Active slider h marker */}
        <circle
          cx={xPos(state.hedge_ratio / 100)}
          cy={yPos(analysis.volAtH * 100)}
          r={5}
          fill="#075dff"
          stroke="#ffffff"
          strokeWidth={2}
        />

        <text
          x={W / 2}
          y={H - 0}
          textAnchor="middle"
          className="fill-[#183257] text-[10px] font-semibold"
        >
          Forward Hedge Ratio h (%)
        </text>
      </svg>
    );
  })();

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-[1.9rem] font-extrabold tracking-tight text-[#0b2148]">
          International Finance · Currency Risk &amp; Natural Hedge
        </h1>
        <p className="text-sm text-[#607492]">
          Analyze exchange-rate return decomposition, natural-hedge covariance, CAPM FX beta, CIP/UIP carry, and optimal forward hedge ratios.
        </p>
      </div>

      {/* Connected Empirical Portfolio Section */}
      <div className="space-y-3 rounded-[12px] border border-[#d4e1f6] bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-[1.12rem] font-bold text-[#102447]">
              Empirical Portfolio Currency Analysis
            </h3>
            <p className="text-xs text-[#607492]">
              Uses downloaded Yahoo Finance local-currency prices, USDCAD=X FX history, portfolio weights, and age-adjusted risk aversion (A_eff = {effAversion.toFixed(2)}).
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {marketData?.status !== 'ok' && (
              <button
                type="button"
                disabled={runningModule !== null}
                onClick={() => runModelAction('market_data')}
                className="min-h-[37px] rounded-[8px] border border-[#b7ccef] bg-white px-3.5 py-1.5 text-sm font-semibold text-[#075dff] hover:bg-[#f5f8ff] disabled:opacity-50"
              >
                {runningModule === 'market_data' ? 'Downloading…' : 'Download market data'}
              </button>
            )}
            <button
              type="button"
              disabled={runningModule !== null}
              onClick={() => runModelAction('international_finance')}
              className="min-h-[37px] rounded-[8px] border border-[#075dff] bg-[#075dff] px-3.5 py-1.5 text-sm font-semibold text-white hover:bg-[#004bdb] disabled:opacity-50"
            >
              {runningModule === 'international_finance'
                ? 'Analyzing…'
                : 'Analyze portfolio FX & natural hedge'}
            </button>
          </div>
        </div>

        <ResultExpander moduleName="international_finance" result={intlResult} />

        {intlResult?.status === 'ok' && intlResult.portfolio_analysis ? (
          <div className="space-y-3 pt-1">
            <div className="rounded-[9px] border border-[#cde0ff] bg-[#edf4ff] px-3.5 py-2.5 text-xs text-[#102447]">
              <strong>Analyzed sleeve:</strong> {intlResult.sleeve_label} ·{' '}
              <strong>Regime:</strong> {intlResult.portfolio_analysis.regime} ·{' '}
              <strong>Spot USDCAD:</strong> {Number(intlResult.usdcad_spot).toFixed(4)} ·{' '}
              <strong>FX Market Beta (β_FX):</strong> {Number(intlResult.beta_fx).toFixed(3)}
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <MetricCard
                label="Unhedged vs Hedged Vol"
                value={`${(intlResult.portfolio_analysis.volUnhedged * 100).toFixed(2)}% vs ${(intlResult.portfolio_analysis.volFullHedge * 100).toFixed(2)}%`}
              />
              <MetricCard
                label="Empirical Corr ρ(Local, FX)"
                value={intlResult.portfolio_analysis.rho.toFixed(3)}
              />
              <MetricCard
                label="Min-Variance Hedge h*_MV"
                value={`${(intlResult.portfolio_analysis.hStarMv * 100).toFixed(1)}%`}
              />
              <MetricCard
                label="Mean-Var Hedge h*"
                value={`${(intlResult.portfolio_analysis.hStarMeanVar * 100).toFixed(1)}%`}
              />
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() =>
                  updateState({
                    hedge_ratio: Number((intlResult.portfolio_analysis.hStarMv * 100).toFixed(1)),
                  })
                }
                className="rounded-[8px] border border-[#b7ccef] bg-white px-3 py-1.5 text-xs font-semibold text-[#075dff] hover:bg-[#edf4ff]"
              >
                Apply Min-Variance h* ({(intlResult.portfolio_analysis.hStarMv * 100).toFixed(1)}%)
              </button>
              <button
                type="button"
                onClick={() =>
                  updateState({
                    hedge_ratio: Number(
                      (intlResult.portfolio_analysis.hStarMeanVar * 100).toFixed(1)
                    ),
                  })
                }
                className="rounded-[8px] border border-[#b7ccef] bg-white px-3 py-1.5 text-xs font-semibold text-[#075dff] hover:bg-[#edf4ff]"
              >
                Apply Mean-Variance h* (
                {(intlResult.portfolio_analysis.hStarMeanVar * 100).toFixed(1)}%)
              </button>
            </div>

            {Array.isArray(intlResult.asset_diagnostics) &&
              intlResult.asset_diagnostics.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-xs font-bold text-[#183257]">
                    Per-asset volatility, natural-hedge thresholds &amp; CAPM beta decomposition (β_Base ≈ β_Local + β_FX)
                  </div>
                  <DataTable
                    rows={intlResult.asset_diagnostics}
                    formatCell={(c, v) => {
                      if (v === null || v === undefined) return '—';
                      if (typeof v === 'number') {
                        if (
                          [
                            'portfolio_weight',
                            'sigma_local',
                            'sigma_fx',
                            'sigma_base_empirical',
                            'h_star_min_var',
                            'h_star_mean_var',
                          ].includes(c)
                        ) {
                          return `${(v * 100).toFixed(2)}%`;
                        }
                        return v.toFixed(3);
                      }
                      return String(v);
                    }}
                  />
                </div>
              )}
          </div>
        ) : (
          <div className="rounded-[9px] border border-[#cde0ff] bg-[#edf4ff] px-3.5 py-2.5 text-xs text-[#102447]">
            Download market data in Portfolio Overview (or click above) to populate empirical asset correlations, CAPM FX betas, and optimal hedge ratios. Use the interactive lab below anytime.
          </div>
        )}
      </div>

      {/* Interactive Hedge Ratio & Variance Decomposition Lab */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Controls & Variance Decomposition */}
        <div className="space-y-4 rounded-[12px] border border-[#d4e1f6] bg-white p-4">
          <div className="flex items-center justify-between">
            <h3 className="text-[1.12rem] font-bold text-[#102447]">
              Natural Hedge &amp; Hedging Frontier
            </h3>
            <button
              type="button"
              onClick={() => {
                setSigmaLocalPct(20);
                setSigmaFxPct(10);
                setRho(-0.5);
                setExpLocalPct(5);
                updateState({ hedge_ratio: 0 });
                setSourceMode('custom');
              }}
              className="rounded-[7px] border border-[#b7ccef] bg-white px-2.5 py-1 text-xs font-semibold text-[#075dff] hover:bg-[#edf4ff]"
            >
              Load Econ 9503 preset
            </button>
          </div>

          <p className="text-xs text-[#607492]">
            Mode: <strong>{sourceMode === 'empirical' ? 'Synced from downloaded market data' : 'Interactive scenario'}</strong>. Changing the forward hedge ratio <em>h</em> also updates Portfolio currency exposure and Risk FX stress testing.
          </p>

          <div className="space-y-3">
            <div>
              <div className="mb-1 flex justify-between text-xs font-semibold text-[#183257]">
                <span>Forward currency hedge ratio · h</span>
                <span className="text-[#075dff]">{state.hedge_ratio.toFixed(1)}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={state.hedge_ratio}
                onChange={(e) => updateState({ hedge_ratio: Number(e.target.value) })}
                className="w-full accent-[#075dff]"
              />
            </div>

            <div>
              <div className="mb-1 flex justify-between text-xs font-semibold text-[#183257]">
                <span>Local equity volatility · σ_Local</span>
                <span className="text-[#075dff]">{sigmaLocalPct.toFixed(1)}%</span>
              </div>
              <input
                type="range"
                min={1}
                max={50}
                step={0.5}
                value={sigmaLocalPct}
                onChange={(e) => {
                  setSigmaLocalPct(Number(e.target.value));
                  setSourceMode('custom');
                }}
                className="w-full accent-[#075dff]"
              />
            </div>

            <div>
              <div className="mb-1 flex justify-between text-xs font-semibold text-[#183257]">
                <span>FX volatility · σ_FX</span>
                <span className="text-[#075dff]">{sigmaFxPct.toFixed(1)}%</span>
              </div>
              <input
                type="range"
                min={1}
                max={30}
                step={0.5}
                value={sigmaFxPct}
                onChange={(e) => {
                  setSigmaFxPct(Number(e.target.value));
                  setSourceMode('custom');
                }}
                className="w-full accent-[#075dff]"
              />
            </div>

            <div>
              <div className="mb-1 flex justify-between text-xs font-semibold text-[#183257]">
                <span>Equity–FX correlation · ρ</span>
                <span className="text-[#075dff]">{rho.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={-1}
                max={1}
                step={0.05}
                value={rho}
                onChange={(e) => {
                  setRho(Number(e.target.value));
                  setSourceMode('custom');
                }}
                className="w-full accent-[#075dff]"
              />
            </div>
          </div>

          {/* Variance Decomposition Card */}
          <div className="space-y-2 rounded-[10px] border border-[#d4e1f6] bg-[#f5f8ff] p-3 text-xs">
            <div className="font-bold text-[#102447]">
              Variance &amp; Return Decomposition (h = {state.hedge_ratio.toFixed(0)}%)
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <span className="text-[#607492]">Equity variance (σ_Local²):</span>{' '}
                <strong>{(Math.pow(analysis.sigmaLocal, 2) * 10000).toFixed(1)} bps²</strong>
              </div>
              <div>
                <span className="text-[#607492]">Direct FX risk ((1−h)²σ_FX²):</span>{' '}
                <strong>
                  {(
                    Math.pow(1 - state.hedge_ratio / 100, 2) *
                    analysis.directFxVariance *
                    10000
                  ).toFixed(1)}{' '}
                  bps²
                </strong>
              </div>
              <div>
                <span className="text-[#607492]">Insurance effect (2(1−h)Cov):</span>{' '}
                <strong
                  className={
                    analysis.diversificationEffect < 0 ? 'text-emerald-700' : 'text-red-700'
                  }
                >
                  {((1 - state.hedge_ratio / 100) * analysis.diversificationEffect * 10000).toFixed(
                    1
                  )}{' '}
                  bps²
                </strong>
              </div>
              <div>
                <span className="text-[#607492]">Volatility at h:</span>{' '}
                <strong className="text-[#075dff]">{(analysis.volAtH * 100).toFixed(2)}%</strong>
              </div>
            </div>
            <hr className="border-[#d4e1f6]" />
            <div className="grid grid-cols-2 gap-2">
              <div>
                <span className="text-[#607492]">Beat full hedge (ρ &lt; −σ_FX/2σ_Local):</span>{' '}
                <strong>{analysis.rhoBeatFull.toFixed(3)}</strong>
              </div>
              <div>
                <span className="text-[#607492]">Zero-hedge opt (ρ ≤ −σ_FX/σ_Local):</span>{' '}
                <strong>{analysis.rhoZeroHedge.toFixed(3)}</strong>
              </div>
              <div>
                <span className="text-[#607492]">Optimal Min-Var h*:</span>{' '}
                <strong className="text-emerald-700">
                  {(analysis.hStarMv * 100).toFixed(1)}%
                </strong>
              </div>
              <div>
                <span className="text-[#607492]">Optimal Mean-Var h*:</span>{' '}
                <strong className="text-[#075dff]">
                  {(analysis.hStarMeanVar * 100).toFixed(1)}%
                </strong>
              </div>
            </div>
            <div className="pt-1 font-medium text-[#102447]">
              Status: {analysis.regime}
            </div>
          </div>
        </div>

        {/* Charts A & B */}
        <div className="space-y-4 rounded-[12px] border border-[#d4e1f6] bg-white p-4">
          <div>
            <div className="mb-1 flex items-center justify-between">
              <h4 className="text-sm font-bold text-[#102447]">
                Unhedged Base Volatility vs Correlation ρ
              </h4>
              <div className="flex gap-3 text-[11px] text-[#607492]">
                <span className="flex items-center gap-1">
                  <span className="inline-block h-2 w-3 bg-[#075dff]" /> Unhedged
                </span>
                <span className="flex items-center gap-1">
                  <span className="inline-block h-0.5 w-3 border-t-2 border-dashed border-[#607492]" />{' '}
                  Full hedge
                </span>
              </div>
            </div>
            {chartA}
          </div>

          <hr className="border-[#d4e1f6]" />

          <div>
            <div className="mb-1 flex items-center justify-between">
              <h4 className="text-sm font-bold text-[#102447]">
                Portfolio Volatility vs Hedge Ratio h
              </h4>
              <div className="flex gap-3 text-[11px] text-[#607492]">
                <span className="flex items-center gap-1">
                  <span className="inline-block h-2.5 w-2.5 rounded-full bg-[#0ca678]" /> h*_MV (
                  {(analysis.hStarMv * 100).toFixed(0)}%)
                </span>
                <span className="flex items-center gap-1">
                  <span className="inline-block h-2.5 w-2.5 rounded-full bg-[#075dff]" /> Current (
                  {state.hedge_ratio.toFixed(0)}%)
                </span>
              </div>
            </div>
            {chartB}
          </div>
        </div>
      </div>

      {/* CIP / UIP / Carry Trade & Two-State Natural Hedge Simulator */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Expander title="Covered & Uncovered Interest Parity (CIP / UIP) & Carry Trade" defaultOpen={true}>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#183257]">
                Spot S_t (CAD/USD)
              </label>
              <input
                type="number"
                step={0.01}
                min={0.1}
                value={spotRate}
                onChange={(e) => setSpotRate(Number(e.target.value))}
                className="h-9 w-full rounded-[7px] border border-[#d1dcef] px-2.5 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#183257]">
                CAD r_f (%)
              </label>
              <input
                type="number"
                step={0.25}
                value={state.cad_rf_pct}
                onChange={(e) => updateState({ cad_rf_pct: Number(e.target.value) })}
                className="h-9 w-full rounded-[7px] border border-[#d1dcef] px-2.5 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#183257]">
                USD r_f (%)
              </label>
              <input
                type="number"
                step={0.25}
                value={state.usd_rf_pct}
                onChange={(e) => updateState({ usd_rf_pct: Number(e.target.value) })}
                className="h-9 w-full rounded-[7px] border border-[#d1dcef] px-2.5 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#183257]">
                Fama slope β̂
              </label>
              <input
                type="number"
                step={0.05}
                value={state.uip_beta}
                onChange={(e) => updateState({ uip_beta: Number(e.target.value) })}
                className="h-9 w-full rounded-[7px] border border-[#d1dcef] px-2.5 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <MetricCard label="CIP Forward F_t" value={parity.forwardRate.toFixed(4)} />
            <MetricCard
              label="Forward Carry (F/S−1)"
              value={`${(parity.forwardCarry * 100).toFixed(2)}%`}
            />
            <MetricCard
              label="Empirical E[R_FX]"
              value={`${(parity.empiricalExpectedFx * 100).toFixed(2)}%`}
            />
            <MetricCard
              label="Carry Trade E[R_carry]"
              value={`${(parity.expectedCarryTrade * 100).toFixed(2)}%`}
            />
          </div>

          <p className="text-xs text-[#607492]">
            Under strict UIP (β = 1), expected FX return is{' '}
            <strong>{(parity.uipExpectedFx * 100).toFixed(2)}%</strong> and carry payoff is 0%. With
            empirical Canadian Fama slope β̂ = {state.uip_beta}, the return-motive term adjusts the
            mean-variance hedge ratio by{' '}
            <strong>{(analysis.returnMotive * 100).toFixed(1)}%</strong>.
          </p>
        </Expander>

        <Expander title="Two-State Natural Hedge Simulator (Recession vs Expansion)" defaultOpen={true}>
          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#183257]">
                Recession Prob (%)
              </label>
              <input
                type="number"
                min={0}
                max={100}
                value={recProb}
                onChange={(e) => setRecProb(Number(e.target.value))}
                className="h-8 w-full rounded border border-[#d1dcef] px-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#183257]">
                Recession Equity (%)
              </label>
              <input
                type="number"
                value={recLocal}
                onChange={(e) => setRecLocal(Number(e.target.value))}
                className="h-8 w-full rounded border border-[#d1dcef] px-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#183257]">
                Recession FX (%)
              </label>
              <input
                type="number"
                value={recFx}
                onChange={(e) => setRecFx(Number(e.target.value))}
                className="h-8 w-full rounded border border-[#d1dcef] px-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#183257]">
                Expansion Prob (%)
              </label>
              <input
                type="number"
                disabled
                value={100 - recProb}
                className="h-8 w-full rounded border border-[#d1dcef] bg-[#f5f8ff] px-2 text-xs text-[#607492]"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#183257]">
                Expansion Equity (%)
              </label>
              <input
                type="number"
                value={expLocalState}
                onChange={(e) => setExpLocalState(Number(e.target.value))}
                className="h-8 w-full rounded border border-[#d1dcef] px-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#183257]">
                Expansion FX (%)
              </label>
              <input
                type="number"
                value={expFxState}
                onChange={(e) => setExpFxState(Number(e.target.value))}
                className="h-8 w-full rounded border border-[#d1dcef] px-2 text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <MetricCard label="Recession Base Ret" value={`${(rRecCad * 100).toFixed(2)}%`} />
            <MetricCard label="Expansion Base Ret" value={`${(rExpCad * 100).toFixed(2)}%`} />
            <MetricCard
              label="σ_USD vs σ_Base"
              value={`${(Math.sqrt(varLocal2) * 100).toFixed(1)}% → ${(Math.sqrt(varCad2) * 100).toFixed(1)}%`}
            />
            <MetricCard
              label="Exact E[R_Base] (E[R_FX])"
              value={`${(meanCad2 * 100).toFixed(2)}% (${(meanFx2 * 100).toFixed(1)}%)`}
            />
          </div>

          <p className="text-xs text-[#607492]">
            Cov(R_Local, R_FX) = <strong>{cov2.toFixed(4)}</strong>. When USD appreciates during
            recessions, currency gains offset equity drawdowns even with zero expected FX
            appreciation.
          </p>
        </Expander>
      </div>
    </div>
  );
};
