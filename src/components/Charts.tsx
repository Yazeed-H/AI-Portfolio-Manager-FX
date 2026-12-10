import React, { useState } from 'react';
import { M, Var } from './MathText';

const PALETTE = [
  'var(--chart-c1, #075dff)',
  'var(--chart-c2, #4d94ff)',
  'var(--chart-c3, #8ac4ff)',
  'var(--chart-c4, #173d85)',
  'var(--chart-c5, #0ca678)',
  'var(--chart-c6, #b2bfff)',
];

export interface ChartRow {
  ticker: string;
  weight: number;
}

interface ChartsProps {
  rows: ChartRow[];
  title: string;
}

export const Charts: React.FC<ChartsProps> = ({ rows, title }) => {
  const [hovered, setHovered] = useState<string | null>(null);

  if (!rows || rows.length === 0) {
    return (
      <div className="rounded-[9px] border border-[var(--border-info)] bg-[var(--bg-info)] px-4 py-3 text-sm text-[var(--text-primary)]">
        No positions in this asset class.
      </div>
    );
  }

  const absRows = rows.map((r) => ({ ...r, abs: Math.abs(r.weight) }));
  const totalAbs = absRows.reduce((acc, r) => acc + r.abs, 0);
  if (totalAbs === 0) {
    return (
      <div className="rounded-[9px] border border-[var(--border-info)] bg-[var(--bg-info)] px-4 py-3 text-sm text-[var(--text-primary)]">
        No exposure.
      </div>
    );
  }

  const hasShort = rows.some((r) => r.weight < 0);
  const fullTitle = title + (hasShort ? ' · absolute exposure' : '');

  // Build SVG donut arcs (hole = 0.62)
  const cx = 110;
  const cy = 110;
  const rOuter = 88;
  const rInner = 88 * 0.62;
  let angle = -Math.PI / 2;

  const slices = absRows
    .filter((r) => r.abs > 0)
    .map((r, idx) => {
      const frac = r.abs / totalAbs;
      const startAngle = angle;
      const sweep = frac * Math.PI * 2;
      const endAngle = startAngle + sweep;
      angle = endAngle;

      if (frac >= 0.9999) {
        return {
          ticker: r.ticker,
          weight: r.weight,
          abs: r.abs,
          frac,
          color: PALETTE[idx % PALETTE.length],
          isFull: true,
          d: '',
        };
      }

      const x1o = cx + rOuter * Math.cos(startAngle);
      const y1o = cy + rOuter * Math.sin(startAngle);
      const x2o = cx + rOuter * Math.cos(endAngle);
      const y2o = cy + rOuter * Math.sin(endAngle);
      const x1i = cx + rInner * Math.cos(endAngle);
      const y1i = cy + rInner * Math.sin(endAngle);
      const x2i = cx + rInner * Math.cos(startAngle);
      const y2i = cy + rInner * Math.sin(startAngle);
      const largeArc = sweep > Math.PI ? 1 : 0;

      const d = [
        `M ${x1o} ${y1o}`,
        `A ${rOuter} ${rOuter} 0 ${largeArc} 1 ${x2o} ${y2o}`,
        `L ${x1i} ${y1i}`,
        `A ${rInner} ${rInner} 0 ${largeArc} 0 ${x2i} ${y2i}`,
        'Z',
      ].join(' ');

      return {
        ticker: r.ticker,
        weight: r.weight,
        abs: r.abs,
        frac,
        color: PALETTE[idx % PALETTE.length],
        isFull: false,
        d,
      };
    });

  const hoveredSlice = slices.find((s) => s.ticker === hovered);

  return (
    <div className="space-y-3">
      <div className="text-[0.98rem] font-bold text-[var(--text-primary)]">{fullTitle}</div>
      <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-center">
        <div className="relative shrink-0">
          <svg width={220} height={220} viewBox="0 0 220 220">
            {slices.map((s) =>
              s.isFull ? (
                <circle
                  key={s.ticker}
                  cx={cx}
                  cy={cy}
                  r={(rOuter + rInner) / 2}
                  fill="none"
                  stroke={s.color}
                  strokeWidth={rOuter - rInner}
                  onMouseEnter={() => setHovered(s.ticker)}
                  onMouseLeave={() => setHovered(null)}
                  className="cursor-pointer transition-opacity hover:opacity-85"
                />
              ) : (
                <path
                  key={s.ticker}
                  d={s.d}
                  fill={s.color}
                  stroke="var(--chart-stroke)"
                  strokeWidth={1.5}
                  onMouseEnter={() => setHovered(s.ticker)}
                  onMouseLeave={() => setHovered(null)}
                  className="cursor-pointer transition-opacity hover:opacity-85"
                />
              )
            )}
          </svg>
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
            {hoveredSlice ? (
              <>
                <span className="text-xs font-bold text-[var(--text-primary)]">
                  {hoveredSlice.ticker}
                </span>
                <span className="tabular-nums text-sm font-bold text-[var(--text-accent)]">
                  {(hoveredSlice.frac * 100).toFixed(1)}%
                </span>
              </>
            ) : (
              <span className="text-xs text-[var(--text-muted)]">{slices.length} items</span>
            )}
          </div>
        </div>

        <div className="flex flex-1 flex-col gap-1.5 text-sm">
          {slices.map((s) => (
            <div
              key={s.ticker}
              onMouseEnter={() => setHovered(s.ticker)}
              onMouseLeave={() => setHovered(null)}
              className="flex cursor-pointer items-center justify-between rounded px-2 py-1 hover:bg-[var(--bg-subtle)]"
            >
              <div className="flex items-center gap-2">
                <span
                  className="inline-block h-3 w-3 rounded-sm"
                  style={{ backgroundColor: s.color }}
                />
                <span className="font-medium text-[var(--text-primary)]">{s.ticker}</span>
              </div>
              <span className="tabular-nums font-semibold text-[var(--text-secondary)]">
                {(s.frac * 100).toFixed(1)}%
              </span>
            </div>
          ))}
        </div>
      </div>

      {hasShort && (
        <div className="space-y-2 pt-2">
          <p className="text-xs text-[var(--text-muted)]">
            Pie slices represent{' '}
            <M>
              |<Var sym="w" sub="i" />| / ∑|<Var sym="w" sub="j" />|
            </M>
            , not signed allocation.
          </p>
          <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-3">
            <div className="mb-2 text-sm font-bold text-[var(--text-primary)]">
              Signed portfolio weights
            </div>
            <div className="space-y-1.5">
              {rows.map((r) => {
                const maxAbs = Math.max(...rows.map((x) => Math.abs(x.weight)), 0.01);
                const pct = Math.min(100, (Math.abs(r.weight) / maxAbs) * 100);
                const isNeg = r.weight < 0;
                return (
                  <div
                    key={r.ticker}
                    className="grid grid-cols-[90px_1fr_65px] items-center gap-2 text-xs"
                  >
                    <span className="truncate font-semibold text-[var(--text-primary)]">
                      {r.ticker}
                    </span>
                    <div className="h-4 w-full overflow-hidden rounded bg-[var(--bg-subtle)]">
                      <div
                        className="h-full rounded"
                        style={{
                          width: `${pct}%`,
                          backgroundColor: isNeg ? 'var(--chart-negative)' : 'var(--accent-primary)',
                        }}
                      />
                    </div>
                    <span className="tabular-nums text-right font-mono font-semibold text-[var(--text-primary)]">
                      {(r.weight * 100).toFixed(1)}%
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
