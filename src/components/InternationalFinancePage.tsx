import React, { useEffect, useState } from 'react';
import { analyzeCurrencyRisk, analyzeParityAndCarry } from '../lib/intlMath';
import type { ClientState, ModelName, ModelResult } from '../models/types';
import { Expect, Frac, M, Var } from './MathText';
import { DataTable, Expander, MetricCard, PlainEnglishNote, ResultExpander } from './ResultExpander';

interface InternationalFinancePageProps {
  state: ClientState;
  updateState: (patch: Partial<ClientState>) => void;
  results: Record<string, ModelResult>;
  runModelAction: (moduleName: ModelName) => Promise<void>;
  runningModule: string | null;
}

function formatIntlHeader(col: string): React.ReactNode {
  switch (col) {
    case 'ticker':
      return 'Ticker';
    case 'asset_currency':
      return 'Currency';
    case 'portfolio_weight':
      return (
        <>
          Weight (<Var sym="w" />)
        </>
      );
    case 'sigma_local':
      return <Var sym="σ" sub="Local" />;
    case 'sigma_fx':
      return <Var sym="σ" sub="FX" />;
    case 'sigma_base_empirical':
      return <Var sym="σ" sub="Base" />;
    case 'correlation_local_fx':
      return <Var sym="ρ" sub="Local,FX" />;
    case 'covariance_local_fx':
      return (
        <M>
          Cov(<Var sym="R" sub="Local" />, <Var sym="R" sub="FX" />)
        </M>
      );
    case 'rho_beat_full_threshold':
      return (
        <M>
          <Var sym="ρ" sub="beat" />
        </M>
      );
    case 'rho_zero_hedge_threshold':
      return (
        <M>
          <Var sym="ρ" sub="h*=0" />
        </M>
      );
    case 'h_star_min_var':
      return <Var sym="h" sub="MV" sup="∗" />;
    case 'h_star_mean_var':
      return <Var sym="h" sub="MV-Ret" sup="∗" />;
    case 'beta_local':
      return <Var sym="β" sub="Local" />;
    case 'beta_fx':
      return <Var sym="β" sub="FX" />;
    case 'beta_base_total':
      return <Var sym="β" sub="Base" />;
    case 'regime':
      return 'Regime';
    default:
      return col.replace(/_/g, ' ');
  }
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

  const [sourceMode, setSourceMode] = useState<'empirical' | 'custom'>('custom');
  const [sigmaLocalPct, setSigmaLocalPct] = useState(20.0);
  const [sigmaFxPct, setSigmaFxPct] = useState(10.0);
  const [rho, setRho] = useState(-0.5);
  const [expLocalPct, setExpLocalPct] = useState(5.0);
  const [spotRate, setSpotRate] = useState(1.4);

  const [recProb, setRecProb] = useState(50);
  const [recLocal, setRecLocal] = useState(-20);
  const [recFx, setRecFx] = useState(10);
  const [expLocalState, setExpLocalState] = useState(30);
  const [expFxState, setExpFxState] = useState(-10);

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

  // SVG Chart A: Volatility vs Correlation
  const chartA = (() => {
    const W = 440;
    const H = 220;
    const pad = { l: 44, r: 16, t: 18, b: 34 };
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
        {[-1, -0.5, 0, 0.5, 1].map((tick) => (
          <g key={tick}>
            <line
              x1={xPos(tick)}
              y1={pad.t}
              x2={xPos(tick)}
              y2={H - pad.b}
              stroke="var(--chart-grid)"
              strokeWidth={1}
            />
            <text
              x={xPos(tick)}
              y={H - 15}
              textAnchor="middle"
              fill="var(--text-muted)"
              className="text-[10px]"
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
              stroke="var(--chart-grid)"
              strokeWidth={1}
            />
            <text
              x={pad.l - 6}
              y={yPos(yv) + 3}
              textAnchor="end"
              fill="var(--text-muted)"
              className="text-[10px]"
            >
              {yv.toFixed(0)}%
            </text>
          </g>
        ))}

        <line
          x1={pad.l}
          y1={yPos(fullHedgePct)}
          x2={W - pad.r}
          y2={yPos(fullHedgePct)}
          stroke="var(--text-muted)"
          strokeDasharray="5 4"
          strokeWidth={1.5}
        />

        {thresholdValid && (
          <line
            x1={xPos(analysis.rhoBeatFull)}
            y1={pad.t}
            x2={xPos(analysis.rhoBeatFull)}
            y2={H - pad.b}
            stroke="var(--chart-positive)"
            strokeDasharray="3 3"
            strokeWidth={1.2}
          />
        )}

        <path d={pathD} fill="none" stroke="var(--accent-primary)" strokeWidth={2.5} />

        <circle
          cx={xPos(rho)}
          cy={yPos(curVol)}
          r={5}
          fill="var(--accent-primary)"
          stroke="var(--chart-stroke)"
          strokeWidth={2}
        />

        <text
          x={W / 2}
          y={H - 2}
          textAnchor="middle"
          fill="var(--text-secondary)"
          className="text-[10.5px] font-semibold"
        >
          Correlation ρ(R<tspan dy="2.5" fontSize="7.5">Local</tspan>
          <tspan dy="-2.5">, R</tspan>
          <tspan dy="2.5" fontSize="7.5">FX</tspan>
          <tspan dy="-2.5">)</tspan>
        </text>
      </svg>
    );
  })();

  // SVG Chart B: Hedged Volatility vs Hedge Ratio h in [0, 1]
  const chartB = (() => {
    const W = 440;
    const H = 220;
    const pad = { l: 44, r: 16, t: 18, b: 34 };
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
              stroke="var(--chart-grid)"
              strokeWidth={1}
            />
            <text
              x={xPos(tick)}
              y={H - 15}
              textAnchor="middle"
              fill="var(--text-muted)"
              className="text-[10px]"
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
              stroke="var(--chart-grid)"
              strokeWidth={1}
            />
            <text
              x={pad.l - 6}
              y={yPos(yv) + 3}
              textAnchor="end"
              fill="var(--text-muted)"
              className="text-[10px]"
            >
              {yv.toFixed(1)}%
            </text>
          </g>
        ))}

        <path d={pathD} fill="none" stroke="var(--accent-primary)" strokeWidth={2.5} />

        <circle
          cx={xPos(analysis.hStarMv)}
          cy={yPos(analysis.volAtOptimalMv * 100)}
          r={5}
          fill="var(--chart-positive)"
          stroke="var(--chart-stroke)"
          strokeWidth={2}
        />

        <circle
          cx={xPos(state.hedge_ratio / 100)}
          cy={yPos(analysis.volAtH * 100)}
          r={5}
          fill="var(--accent-primary)"
          stroke="var(--chart-stroke)"
          strokeWidth={2}
        />

        <text
          x={W / 2}
          y={H - 2}
          textAnchor="middle"
          fill="var(--text-secondary)"
          className="text-[10.5px] font-semibold"
        >
          Forward Hedge Ratio{' '}
          <tspan fontStyle="italic">h</tspan> (%)
        </text>
      </svg>
    );
  })();

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-[1.9rem] font-extrabold tracking-tight text-[var(--text-heading)]">
          International Finance · Currency Risk &amp; Natural Hedge
        </h1>
        <p className="text-sm text-[var(--text-muted)]">
          Analyze exchange-rate return decomposition, natural-hedge covariance, CAPM FX beta,
          CIP/UIP carry, and optimal forward hedge ratios.
        </p>
      </div>

      {/* Connected Empirical Portfolio Section */}
      <div className="space-y-3 rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-[1.12rem] font-bold text-[var(--text-primary)]">
              Empirical Portfolio Currency Analysis
            </h3>
            <p className="text-xs text-[var(--text-muted)]">
              Uses downloaded Yahoo Finance local-currency prices,{' '}
              <span className="font-mono">USDCAD=X</span> FX history, portfolio weights, and
              age-adjusted risk aversion (<Var sym="A" sub="eff" /> ={' '}
              <span className="tabular-nums font-semibold">{effAversion.toFixed(2)}</span>).
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {marketData?.status !== 'ok' && (
              <button
                type="button"
                disabled={runningModule !== null}
                onClick={() => runModelAction('market_data')}
                className="min-h-[37px] rounded-[8px] border border-[var(--border-button)] bg-[var(--bg-surface)] px-3.5 py-1.5 text-sm font-semibold text-[var(--text-accent)] hover:bg-[var(--bg-hover)] disabled:opacity-50"
              >
                {runningModule === 'market_data' ? 'Downloading…' : 'Download market data'}
              </button>
            )}
            <button
              type="button"
              disabled={runningModule !== null}
              onClick={() => runModelAction('international_finance')}
              className="min-h-[37px] rounded-[8px] border border-[var(--accent-primary)] bg-[var(--accent-primary)] px-3.5 py-1.5 text-sm font-semibold text-[var(--text-on-accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50"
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
            <div className="rounded-[9px] border border-[var(--border-info)] bg-[var(--bg-info)] px-3.5 py-2.5 text-xs text-[var(--text-primary)]">
              <strong>Analyzed sleeve:</strong> {intlResult.sleeve_label} ·{' '}
              <strong>Regime:</strong> {intlResult.portfolio_analysis.regime} ·{' '}
              <strong>Spot USDCAD:</strong>{' '}
              <span className="tabular-nums">{Number(intlResult.usdcad_spot).toFixed(4)}</span> ·{' '}
              <strong>
                FX Market Beta (<Var sym="β" sub="FX" />):
              </strong>{' '}
              <span className="tabular-nums">{Number(intlResult.beta_fx).toFixed(3)}</span>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <MetricCard
                label="Unhedged vs Hedged Vol"
                value={`${(intlResult.portfolio_analysis.volUnhedged * 100).toFixed(2)}% vs ${(intlResult.portfolio_analysis.volFullHedge * 100).toFixed(2)}%`}
              />
              <MetricCard
                label={
                  <>
                    Empirical <Var sym="ρ" />(<Var sym="R" sub="Local" />,{' '}
                    <Var sym="R" sub="FX" />)
                  </>
                }
                value={intlResult.portfolio_analysis.rho.toFixed(3)}
              />
              <MetricCard
                label={
                  <>
                    Min-Variance <Var sym="h" sub="MV" sup="∗" />
                  </>
                }
                value={`${(intlResult.portfolio_analysis.hStarMv * 100).toFixed(1)}%`}
              />
              <MetricCard
                label={
                  <>
                    Mean-Variance <Var sym="h" sup="∗" />
                  </>
                }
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
                className="rounded-[8px] border border-[var(--border-button)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--text-accent)] hover:bg-[var(--bg-hover)]"
              >
                Apply Min-Variance <Var sym="h" sub="MV" sup="∗" /> (
                <span className="tabular-nums">
                  {(intlResult.portfolio_analysis.hStarMv * 100).toFixed(1)}%
                </span>
                )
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
                className="rounded-[8px] border border-[var(--border-button)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--text-accent)] hover:bg-[var(--bg-hover)]"
              >
                Apply Mean-Variance <Var sym="h" sup="∗" /> (
                <span className="tabular-nums">
                  {(intlResult.portfolio_analysis.hStarMeanVar * 100).toFixed(1)}%
                </span>
                )
              </button>
            </div>

            {Array.isArray(intlResult.asset_diagnostics) &&
              intlResult.asset_diagnostics.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-xs font-bold text-[var(--text-secondary)]">
                    Per-asset volatility, natural-hedge thresholds &amp; CAPM beta decomposition (
                    <M>
                      <Var sym="β" sub="Base" /> ≈ <Var sym="β" sub="Local" /> +{' '}
                      <Var sym="β" sub="FX" />
                    </M>
                    )
                  </div>
                  <DataTable
                    rows={intlResult.asset_diagnostics}
                    formatHeader={formatIntlHeader}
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
          <div className="rounded-[9px] border border-[var(--border-info)] bg-[var(--bg-info)] px-3.5 py-2.5 text-xs text-[var(--text-primary)]">
            Download market data in Portfolio Overview (or click above) to populate empirical asset
            correlations, CAPM FX betas, and optimal hedge ratios. Use the interactive lab below
            anytime.
          </div>
        )}

        <PlainEnglishNote>
          This checks your actual investments against real US/Canadian exchange-rate history. It
          measures whether a rising US dollar has tended to soften the blow when stocks fall, and
          suggests how much of your foreign currency exposure to lock in (“hedge”) versus leave
          unhedged.
        </PlainEnglishNote>
      </div>

      {/* Reference Mathematical Identities */}
      <div className="grid grid-cols-1 gap-3 rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3 text-xs md:grid-cols-3">
        <div>
          <div className="font-semibold text-[var(--text-muted)]">Exact Return Decomposition</div>
          <div className="mt-1 text-[0.95rem] text-[var(--text-primary)]">
            <M>
              1 + <Var sym="R" sub="Base" /> = (1 + <Var sym="R" sub="Local" />)(1 +{' '}
              <Var sym="R" sub="FX" />)
            </M>
          </div>
        </div>
        <div>
          <div className="font-semibold text-[var(--text-muted)]">Hedged Variance Approximation</div>
          <div className="mt-1 text-[0.95rem] text-[var(--text-primary)]">
            <M>
              <Var sym="σ" sub="h" sup="2" /> ≈ <Var sym="σ" sub="Local" sup="2" /> + (1 −{' '}
              <Var sym="h" />)<sup className="text-[0.68em]">2</sup>
              <Var sym="σ" sub="FX" sup="2" /> + 2(1 − <Var sym="h" />)Cov(
              <Var sym="R" sub="Local" />, <Var sym="R" sub="FX" />)
            </M>
          </div>
        </div>
        <div>
          <div className="font-semibold text-[var(--text-muted)]">Optimal Mean-Variance Hedge Ratio</div>
          <div className="mt-1 text-[0.95rem] text-[var(--text-primary)]">
            <M>
              <Var sym="h" sup="∗" /> = 1 +{' '}
              <Frac
                num={
                  <>
                    Cov(<Var sym="R" sub="Local" />, <Var sym="R" sub="FX" />)
                  </>
                }
                den={<Var sym="σ" sub="FX" sup="2" />}
              />{' '}
              +{' '}
              <Frac
                num={
                  <>
                    <Frac num={<Var sym="F" sub="t" />} den={<Var sym="S" sub="t" />} /> − 1 −{' '}
                    <Expect>
                      <Var sym="R" sub="FX" />
                    </Expect>
                  </>
                }
                den={
                  <>
                    <Var sym="A" sub="eff" />
                    <Var sym="σ" sub="FX" sup="2" />
                  </>
                }
              />
            </M>
          </div>
        </div>
        <div className="md:col-span-3">
          <PlainEnglishNote>
            In everyday terms, these formulas say: (1) your total return at home combines how your
            stocks did plus how the exchange rate moved, (2) overall bumpiness shrinks when stocks
            and the currency move in opposite directions, and (3) the best hedge percentage balances
            calmer swings against expected currency gains or costs.
          </PlainEnglishNote>
        </div>
      </div>

      {/* Interactive Hedge Ratio & Variance Decomposition Lab */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Controls & Variance Decomposition */}
        <div className="space-y-4 rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[1.12rem] font-bold text-[var(--text-primary)]">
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
              className="rounded-[7px] border border-[var(--border-button)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs font-semibold text-[var(--text-accent)] hover:bg-[var(--bg-hover)] whitespace-nowrap"
            >
              Load Econ 9503 preset
            </button>
          </div>

          <p className="text-xs text-[var(--text-muted)]">
            Mode:{' '}
            <strong>
              {sourceMode === 'empirical'
                ? 'Synced from downloaded market data'
                : 'Interactive scenario'}
            </strong>
            . Changing the forward hedge ratio <Var sym="h" /> also updates Portfolio currency
            exposure and Risk FX stress testing.
          </p>

          <div className="space-y-3">
            <div>
              <div className="mb-1 flex justify-between text-xs font-semibold text-[var(--text-secondary)]">
                <span>
                  Forward currency hedge ratio · <Var sym="h" />
                </span>
                <span className="tabular-nums text-[var(--text-accent)]">
                  {state.hedge_ratio.toFixed(1)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={state.hedge_ratio}
                onChange={(e) => updateState({ hedge_ratio: Number(e.target.value) })}
                className="w-full accent-[var(--accent-primary)]"
              />
            </div>

            <div>
              <div className="mb-1 flex justify-between text-xs font-semibold text-[var(--text-secondary)]">
                <span>
                  Local equity volatility · <Var sym="σ" sub="Local" />
                </span>
                <span className="tabular-nums text-[var(--text-accent)]">
                  {sigmaLocalPct.toFixed(1)}%
                </span>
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
                className="w-full accent-[var(--accent-primary)]"
              />
            </div>

            <div>
              <div className="mb-1 flex justify-between text-xs font-semibold text-[var(--text-secondary)]">
                <span>
                  FX volatility · <Var sym="σ" sub="FX" />
                </span>
                <span className="tabular-nums text-[var(--text-accent)]">
                  {sigmaFxPct.toFixed(1)}%
                </span>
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
                className="w-full accent-[var(--accent-primary)]"
              />
            </div>

            <div>
              <div className="mb-1 flex justify-between text-xs font-semibold text-[var(--text-secondary)]">
                <span>
                  Equity–FX correlation · <Var sym="ρ" />
                </span>
                <span className="tabular-nums text-[var(--text-accent)]">{rho.toFixed(2)}</span>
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
                className="w-full accent-[var(--accent-primary)]"
              />
            </div>
          </div>

          {/* Variance Decomposition Box */}
          <div className="space-y-2 rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-3 text-xs">
            <div className="font-bold text-[var(--text-primary)]">
              Variance &amp; Return Decomposition (<Var sym="h" /> ={' '}
              <span className="tabular-nums">{state.hedge_ratio.toFixed(0)}%</span>)
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <span className="text-[var(--text-muted)]">
                  Equity variance (<Var sym="σ" sub="Local" sup="2" />):
                </span>{' '}
                <strong className="tabular-nums">
                  {(Math.pow(analysis.sigmaLocal, 2) * 10000).toFixed(1)} bps²
                </strong>
              </div>
              <div>
                <span className="text-[var(--text-muted)]">
                  Direct FX risk (
                  <M>
                    (1 − <Var sym="h" />)<sup className="text-[0.68em]">2</sup>
                    <Var sym="σ" sub="FX" sup="2" />
                  </M>
                  ):
                </span>{' '}
                <strong className="tabular-nums">
                  {(
                    Math.pow(1 - state.hedge_ratio / 100, 2) *
                    analysis.directFxVariance *
                    10000
                  ).toFixed(1)}{' '}
                  bps²
                </strong>
              </div>
              <div>
                <span className="text-[var(--text-muted)]">
                  Insurance effect (
                  <M>
                    2(1 − <Var sym="h" />)Cov
                  </M>
                  ):
                </span>{' '}
                <strong
                  className="tabular-nums"
                  style={{
                    color:
                      analysis.diversificationEffect < 0 ? 'var(--positive)' : 'var(--negative)',
                  }}
                >
                  {((1 - state.hedge_ratio / 100) * analysis.diversificationEffect * 10000).toFixed(
                    1
                  )}{' '}
                  bps²
                </strong>
              </div>
              <div>
                <span className="text-[var(--text-muted)]">
                  Volatility at <Var sym="h" />:
                </span>{' '}
                <strong className="tabular-nums text-[var(--text-accent)]">
                  {(analysis.volAtH * 100).toFixed(2)}%
                </strong>
              </div>
            </div>
            <hr className="border-[var(--border-hairline)]" />
            <div className="grid grid-cols-2 gap-2">
              <div>
                <span className="text-[var(--text-muted)]">
                  Beat full hedge (
                  <M>
                    <Var sym="ρ" /> &lt; −<Frac num={<Var sym="σ" sub="FX" />} den={<>2<Var sym="σ" sub="Local" /></>} />
                  </M>
                  ):
                </span>{' '}
                <strong className="tabular-nums">{analysis.rhoBeatFull.toFixed(3)}</strong>
              </div>
              <div>
                <span className="text-[var(--text-muted)]">
                  Zero-hedge opt (
                  <M>
                    <Var sym="ρ" /> ≤ −<Frac num={<Var sym="σ" sub="FX" />} den={<Var sym="σ" sub="Local" />} />
                  </M>
                  ):
                </span>{' '}
                <strong className="tabular-nums">{analysis.rhoZeroHedge.toFixed(3)}</strong>
              </div>
              <div>
                <span className="text-[var(--text-muted)]">
                  Optimal Min-Var <Var sym="h" sub="MV" sup="∗" />:
                </span>{' '}
                <strong className="tabular-nums" style={{ color: 'var(--positive)' }}>
                  {(analysis.hStarMv * 100).toFixed(1)}%
                </strong>
              </div>
              <div>
                <span className="text-[var(--text-muted)]">
                  Optimal Mean-Var <Var sym="h" sup="∗" />:
                </span>{' '}
                <strong className="tabular-nums text-[var(--text-accent)]">
                  {(analysis.hStarMeanVar * 100).toFixed(1)}%
                </strong>
              </div>
            </div>
            <div className="pt-1 font-medium text-[var(--text-primary)]">
              Status: {analysis.regime}
            </div>
          </div>

          <PlainEnglishNote>
            A “natural hedge” is like built-in crash insurance: if the US dollar usually goes up
            whenever US stocks fall, owning US dollars softens your losses automatically. That&apos;s
            why locking in 100% of the exchange rate with a hedge can sometimes take away that cushion
            and leave your portfolio bumpier than hedging only partway—or not at all.
          </PlainEnglishNote>
        </div>

        {/* Charts A & B */}
        <div className="space-y-4 rounded-[12px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
          <div>
            <div className="mb-1 flex items-center justify-between gap-2">
              <h4 className="text-sm font-bold text-[var(--text-primary)]">
                Unhedged Base Volatility vs Correlation <Var sym="ρ" />
              </h4>
              <div className="flex gap-3 text-[11px] text-[var(--text-muted)] whitespace-nowrap">
                <span className="flex items-center gap-1">
                  <span
                    className="inline-block h-2 w-3"
                    style={{ backgroundColor: 'var(--accent-primary)' }}
                  />{' '}
                  Unhedged
                </span>
                <span className="flex items-center gap-1">
                  <span className="inline-block h-0.5 w-3 border-t-2 border-dashed border-[var(--text-muted)]" />{' '}
                  Full hedge
                </span>
              </div>
            </div>
            {chartA}
          </div>

          <hr className="border-[var(--border-hairline)]" />

          <div>
            <div className="mb-1 flex items-center justify-between gap-2">
              <h4 className="text-sm font-bold text-[var(--text-primary)]">
                Portfolio Volatility vs Hedge Ratio <Var sym="h" />
              </h4>
              <div className="flex gap-3 text-[11px] text-[var(--text-muted)] whitespace-nowrap">
                <span className="flex items-center gap-1">
                  <span
                    className="inline-block h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: 'var(--chart-positive)' }}
                  />{' '}
                  <Var sym="h" sub="MV" sup="∗" /> (
                  <span className="tabular-nums">{(analysis.hStarMv * 100).toFixed(0)}%</span>)
                </span>
                <span className="flex items-center gap-1">
                  <span
                    className="inline-block h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: 'var(--accent-primary)' }}
                  />{' '}
                  Current (
                  <span className="tabular-nums">{state.hedge_ratio.toFixed(0)}%</span>)
                </span>
              </div>
            </div>
            {chartB}
          </div>

          <PlainEnglishNote>
            In the top graph, anywhere the solid blue line dips below the dashed line, leaving your
            currency unhedged gives you a smoother ride than locking in 100%. In the bottom graph,
            the lowest point of the curve marks the exact hedge percentage that keeps your
            portfolio&apos;s ups and downs as small as possible.
          </PlainEnglishNote>
        </div>
      </div>

      {/* CIP / UIP / Carry Trade & Two-State Natural Hedge Simulator */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Expander
          title="Covered & Uncovered Interest Parity (CIP / UIP) & Carry Trade"
          defaultOpen={true}
        >
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                Spot <Var sym="S" sub="t" /> (CAD/USD)
              </label>
              <input
                type="number"
                step={0.01}
                min={0.1}
                value={spotRate}
                onChange={(e) => setSpotRate(Number(e.target.value))}
                className="tabular-nums h-9 w-full rounded-[7px] border border-[var(--border-input)] bg-[var(--bg-input)] px-2.5 text-sm text-[var(--text-primary)]"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                CAD <Var sym="r" sub="f" sup="CAD" /> (%)
              </label>
              <input
                type="number"
                step={0.25}
                value={state.cad_rf_pct}
                onChange={(e) => updateState({ cad_rf_pct: Number(e.target.value) })}
                className="tabular-nums h-9 w-full rounded-[7px] border border-[var(--border-input)] bg-[var(--bg-input)] px-2.5 text-sm text-[var(--text-primary)]"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                USD <Var sym="r" sub="f" sup="USD" /> (%)
              </label>
              <input
                type="number"
                step={0.25}
                value={state.usd_rf_pct}
                onChange={(e) => updateState({ usd_rf_pct: Number(e.target.value) })}
                className="tabular-nums h-9 w-full rounded-[7px] border border-[var(--border-input)] bg-[var(--bg-input)] px-2.5 text-sm text-[var(--text-primary)]"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                Fama slope <Var sym="β" hat />
              </label>
              <input
                type="number"
                step={0.05}
                value={state.uip_beta}
                onChange={(e) => updateState({ uip_beta: Number(e.target.value) })}
                className="tabular-nums h-9 w-full rounded-[7px] border border-[var(--border-input)] bg-[var(--bg-input)] px-2.5 text-sm text-[var(--text-primary)]"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <MetricCard
              label={
                <>
                  CIP Forward <Var sym="F" sub="t" />
                </>
              }
              value={parity.forwardRate.toFixed(4)}
            />
            <MetricCard
              label={
                <>
                  Forward Carry (<M><Var sym="F" sub="t" />/<Var sym="S" sub="t" /> − 1</M>)
                </>
              }
              value={`${(parity.forwardCarry * 100).toFixed(2)}%`}
            />
            <MetricCard
              label={
                <>
                  Empirical <Expect><Var sym="R" sub="FX" /></Expect>
                </>
              }
              value={`${(parity.empiricalExpectedFx * 100).toFixed(2)}%`}
            />
            <MetricCard
              label={
                <>
                  Carry <Expect><Var sym="R" sub="carry" /></Expect>
                </>
              }
              value={`${(parity.expectedCarryTrade * 100).toFixed(2)}%`}
            />
          </div>

          <p className="text-xs text-[var(--text-muted)]">
            Under strict UIP (<M><Var sym="β" /> = 1</M>), expected FX return is{' '}
            <strong className="tabular-nums">{(parity.uipExpectedFx * 100).toFixed(2)}%</strong> and
            carry payoff is <span className="tabular-nums">0%</span>. With empirical Canadian Fama
            slope <M><Var sym="β" hat /> = {state.uip_beta}</M>, the return-motive term adjusts the
            mean-variance hedge ratio by{' '}
            <strong className="tabular-nums">{(analysis.returnMotive * 100).toFixed(1)}%</strong>.
          </p>

          <PlainEnglishNote>
            Why not borrow money in a country with low interest rates and put it in a country paying
            higher rates? That strategy (a “carry trade”) isn&apos;t guaranteed free money because
            the exchange rate can move against you. If you lock in the future exchange rate ahead of
            time (Covered Interest Parity), banks price out that interest-rate gap so there&apos;s no
            free lunch.
          </PlainEnglishNote>
        </Expander>

        <Expander
          title="Two-State Natural Hedge Simulator (Recession vs Expansion)"
          defaultOpen={true}
        >
          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                Recession Prob (%)
              </label>
              <input
                type="number"
                min={0}
                max={100}
                value={recProb}
                onChange={(e) => setRecProb(Number(e.target.value))}
                className="tabular-nums h-8 w-full rounded border border-[var(--border-input)] bg-[var(--bg-input)] px-2 text-xs text-[var(--text-primary)]"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                Recession <Var sym="R" sub="USD" /> (%)
              </label>
              <input
                type="number"
                value={recLocal}
                onChange={(e) => setRecLocal(Number(e.target.value))}
                className="tabular-nums h-8 w-full rounded border border-[var(--border-input)] bg-[var(--bg-input)] px-2 text-xs text-[var(--text-primary)]"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                Recession <Var sym="R" sub="FX" /> (%)
              </label>
              <input
                type="number"
                value={recFx}
                onChange={(e) => setRecFx(Number(e.target.value))}
                className="tabular-nums h-8 w-full rounded border border-[var(--border-input)] bg-[var(--bg-input)] px-2 text-xs text-[var(--text-primary)]"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                Expansion Prob (%)
              </label>
              <input
                type="number"
                disabled
                value={100 - recProb}
                className="tabular-nums h-8 w-full rounded border border-[var(--border-input)] bg-[var(--bg-subtle)] px-2 text-xs text-[var(--text-muted)]"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                Expansion <Var sym="R" sub="USD" /> (%)
              </label>
              <input
                type="number"
                value={expLocalState}
                onChange={(e) => setExpLocalState(Number(e.target.value))}
                className="tabular-nums h-8 w-full rounded border border-[var(--border-input)] bg-[var(--bg-input)] px-2 text-xs text-[var(--text-primary)]"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--text-secondary)]">
                Expansion <Var sym="R" sub="FX" /> (%)
              </label>
              <input
                type="number"
                value={expFxState}
                onChange={(e) => setExpFxState(Number(e.target.value))}
                className="tabular-nums h-8 w-full rounded border border-[var(--border-input)] bg-[var(--bg-input)] px-2 text-xs text-[var(--text-primary)]"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <MetricCard
              label={
                <>
                  Recession <Var sym="R" sub="Base" />
                </>
              }
              value={`${(rRecCad * 100).toFixed(2)}%`}
            />
            <MetricCard
              label={
                <>
                  Expansion <Var sym="R" sub="Base" />
                </>
              }
              value={`${(rExpCad * 100).toFixed(2)}%`}
            />
            <MetricCard
              label={
                <>
                  <Var sym="σ" sub="USD" /> → <Var sym="σ" sub="Base" />
                </>
              }
              value={`${(Math.sqrt(varLocal2) * 100).toFixed(1)}% → ${(Math.sqrt(varCad2) * 100).toFixed(1)}%`}
            />
            <MetricCard
              label={
                <>
                  Exact <Expect><Var sym="R" sub="Base" /></Expect> (<Expect><Var sym="R" sub="FX" /></Expect>)
                </>
              }
              value={`${(meanCad2 * 100).toFixed(2)}% (${(meanFx2 * 100).toFixed(1)}%)`}
            />
          </div>

          <p className="text-xs text-[var(--text-muted)]">
            <M>
              Cov(<Var sym="R" sub="Local" />, <Var sym="R" sub="FX" />)
            </M>{' '}
            = <strong className="tabular-nums">{cov2.toFixed(4)}</strong>. When USD appreciates
            during recessions, currency gains offset equity drawdowns even with zero expected FX
            appreciation.
          </p>

          <PlainEnglishNote>
            This coin-flip “good times vs. bad times” example shows how natural insurance works: even
            if the US dollar averages 0% change over the long run, rising during recessions and
            dipping during booms shrinks your bad-year losses and makes your overall ride much
            calmer.
          </PlainEnglishNote>
        </Expander>
      </div>
    </div>
  );
};
