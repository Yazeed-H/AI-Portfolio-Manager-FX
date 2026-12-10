import React, { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { ModelResult } from '../models/types';

interface ResultExpanderProps {
  moduleName: string;
  result?: ModelResult;
}

export const ResultExpander: React.FC<ResultExpanderProps> = ({ moduleName, result }) => {
  const [open, setOpen] = useState(false);
  if (!result) return null;

  const title = `${moduleName.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())} · ${result.status}`;

  return (
    <div className="rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-sm font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
      >
        <span>{title}</span>
        {open ? (
          <ChevronDown className="h-4 w-4 text-[var(--text-muted)]" />
        ) : (
          <ChevronRight className="h-4 w-4 text-[var(--text-muted)]" />
        )}
      </button>
      {open && (
        <div className="border-t border-[var(--border-hairline)] p-3">
          <pre className="max-h-72 overflow-auto rounded bg-[var(--bg-subtle)] p-2.5 text-xs text-[var(--text-primary)]">
            {JSON.stringify(result, null, 2)}
          </pre>
        </div>
      )}
    </div>
  );
};

interface ExpanderProps {
  title: React.ReactNode;
  defaultOpen?: boolean;
  children: React.ReactNode;
}

export const Expander: React.FC<ExpanderProps> = ({ title, defaultOpen = false, children }) => {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="rounded-[10px] border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center justify-between px-4 py-3 text-left text-sm font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
      >
        <span>{title}</span>
        {open ? (
          <ChevronDown className="h-4 w-4 text-[var(--text-muted)]" />
        ) : (
          <ChevronRight className="h-4 w-4 text-[var(--text-muted)]" />
        )}
      </button>
      {open && (
        <div className="space-y-3 border-t border-[var(--border-hairline)] p-4">{children}</div>
      )}
    </div>
  );
};

export const MetricCard: React.FC<{ label: React.ReactNode; value: React.ReactNode }> = ({
  label,
  value,
}) => (
  <div className="universal-metric px-3.5 py-3">
    <div className="text-xs font-medium text-[var(--text-muted)]">{label}</div>
    <div className="tabular-nums mt-0.5 text-[1.4rem] font-bold leading-tight text-[var(--text-accent)]">
      {value}
    </div>
  </div>
);

export const DataTable: React.FC<{
  rows: Array<Record<string, any>>;
  formatCell?: (col: string, val: any) => React.ReactNode;
  formatHeader?: (col: string) => React.ReactNode;
}> = ({ rows, formatCell, formatHeader }) => {
  if (!rows || rows.length === 0) return null;
  const cols = Object.keys(rows[0]);

  const defaultFormat = (col: string, val: any): string => {
    if (val === null || val === undefined) return '—';
    if (typeof val === 'boolean') return val ? 'True' : 'False';
    if (typeof val === 'number') {
      if (
        col.includes('weight') ||
        col.includes('share') ||
        col.includes('return') ||
        col.includes('alpha') ||
        col === 'var' ||
        col === 'es' ||
        col.includes('volatility')
      ) {
        return `${(val * 100).toFixed(2)}%`;
      }
      if (Number.isInteger(val) && col === 'year') return String(val);
      return val.toLocaleString(undefined, { maximumFractionDigits: 4 });
    }
    return String(val);
  };

  return (
    <div className="overflow-x-auto rounded-lg border border-[var(--border-hairline)]">
      <table className="min-w-full divide-y divide-[var(--border-hairline)] text-left text-xs">
        <thead className="bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
          <tr>
            {cols.map((c) => (
              <th key={c} className="whitespace-nowrap px-3 py-2 font-semibold">
                {formatHeader ? formatHeader(c) : c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--border-row)] bg-[var(--bg-surface)]">
          {rows.map((row, idx) => (
            <tr key={idx} className="hover:bg-[var(--bg-hover)]">
              {cols.map((c) => (
                <td
                  key={c}
                  className={`whitespace-nowrap px-3 py-2 text-[var(--text-primary)] ${
                    typeof row[c] === 'number' ? 'tabular-nums' : ''
                  }`}
                >
                  {formatCell ? formatCell(c, row[c]) : defaultFormat(c, row[c])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

export const PlainEnglishNote: React.FC<{
  title?: string;
  children: React.ReactNode;
}> = ({ title = 'In plain English', children }) => (
  <div className="mt-2 rounded-[9px] border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3.5 py-2.5 text-xs leading-relaxed text-[var(--text-muted)]">
    <span className="font-semibold text-[var(--text-secondary)]">{title}: </span>
    <span>{children}</span>
  </div>
);

