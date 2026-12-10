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
    <div className="rounded-[10px] border border-[#d4e1f6] bg-white">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-sm font-semibold text-[#102447] hover:bg-[#f5f8ff]"
      >
        <span>{title}</span>
        {open ? <ChevronDown className="h-4 w-4 text-[#607492]" /> : <ChevronRight className="h-4 w-4 text-[#607492]" />}
      </button>
      {open && (
        <div className="border-t border-[#d4e1f6] p-3">
          <pre className="max-h-72 overflow-auto rounded bg-[#f5f8ff] p-2.5 text-xs text-[#102447]">
            {JSON.stringify(result, null, 2)}
          </pre>
        </div>
      )}
    </div>
  );
};

interface ExpanderProps {
  title: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}

export const Expander: React.FC<ExpanderProps> = ({ title, defaultOpen = false, children }) => {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="rounded-[10px] border border-[#d4e1f6] bg-white">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center justify-between px-4 py-3 text-left text-sm font-semibold text-[#102447] hover:bg-[#f5f8ff]"
      >
        <span>{title}</span>
        {open ? <ChevronDown className="h-4 w-4 text-[#607492]" /> : <ChevronRight className="h-4 w-4 text-[#607492]" />}
      </button>
      {open && <div className="space-y-3 border-t border-[#d4e1f6] p-4">{children}</div>}
    </div>
  );
};

export const MetricCard: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div className="universal-metric px-3.5 py-3">
    <div className="text-xs font-medium text-[#607492]">{label}</div>
    <div className="mt-0.5 text-[1.4rem] font-bold leading-tight text-[#075dff]">{value}</div>
  </div>
);

export const DataTable: React.FC<{
  rows: Array<Record<string, any>>;
  formatCell?: (col: string, val: any) => string;
}> = ({ rows, formatCell }) => {
  if (!rows || rows.length === 0) return null;
  const cols = Object.keys(rows[0]);

  const defaultFormat = (col: string, val: any): string => {
    if (val === null || val === undefined) return '—';
    if (typeof val === 'boolean') return val ? 'True' : 'False';
    if (typeof val === 'number') {
      if (col.includes('weight') || col.includes('share') || col.includes('return') || col.includes('alpha') || col === 'var' || col === 'es' || col.includes('volatility')) {
        return `${(val * 100).toFixed(2)}%`;
      }
      if (Number.isInteger(val) && col === 'year') return String(val);
      return val.toLocaleString(undefined, { maximumFractionDigits: 4 });
    }
    return String(val);
  };

  return (
    <div className="overflow-x-auto rounded-lg border border-[#d4e1f6]">
      <table className="min-w-full divide-y divide-[#d4e1f6] text-left text-xs">
        <thead className="bg-[#edf4ff] text-[#183257]">
          <tr>
            {cols.map((c) => (
              <th key={c} className="whitespace-nowrap px-3 py-2 font-semibold">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-[#e6eefb] bg-white">
          {rows.map((row, idx) => (
            <tr key={idx} className="hover:bg-[#f5f8ff]">
              {cols.map((c) => (
                <td key={c} className="whitespace-nowrap px-3 py-2 text-[#102447]">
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
