import React, { useEffect, useState } from 'react';

interface NumericInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'> {
  value: number;
  onChange: (val: number) => void;
  min?: number;
  max?: number;
  integer?: boolean;
}

/**
 * Number input that preserves intermediate editing states (including empty string ""
 * or "-" / "." while deleting or retyping) and only commits valid numeric values,
 * clamping to [min, max] on blur.
 */
export const NumericInput: React.FC<NumericInputProps> = ({
  value,
  onChange,
  min,
  max,
  integer = false,
  onFocus,
  onBlur,
  ...rest
}) => {
  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState<string>(() => (Number.isFinite(value) ? String(value) : ''));

  useEffect(() => {
    if (!focused) {
      setDraft(Number.isFinite(value) ? String(value) : '');
    }
  }, [value, focused]);

  const clampAndRound = (n: number): number => {
    let out = integer ? Math.round(n) : n;
    if (min !== undefined && out < min) out = min;
    if (max !== undefined && out > max) out = max;
    return out;
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    // Allow empty, minus sign, trailing decimal point, or numeric input while typing
    if (raw === '' || raw === '-' || raw === '.' || raw === '-.') {
      setDraft(raw);
      return;
    }
    const cleaned = raw.replace(/,/g, '');
    if (!/^-?\d*\.?\d*$/.test(cleaned)) {
      return;
    }
    setDraft(raw);
    const parsed = Number(cleaned);
    if (!Number.isFinite(parsed)) return;
    if (cleaned.endsWith('.')) return;

    const formatted = integer ? Math.round(parsed) : parsed;
    if (min !== undefined && formatted < min) return;
    if (max !== undefined && formatted > max) return;
    onChange(formatted);
  };

  return (
    <input
      {...rest}
      type="text"
      inputMode="decimal"
      value={draft}
      onFocus={(e) => {
        setFocused(true);
        setDraft(Number.isFinite(value) ? String(value) : '');
        onFocus?.(e);
      }}
      onBlur={(e) => {
        setFocused(false);
        const trimmed = draft.trim().replace(/,/g, '');
        const parsed = Number(trimmed);
        if (trimmed === '' || !Number.isFinite(parsed)) {
          setDraft(Number.isFinite(value) ? String(value) : '');
        } else {
          const finalVal = clampAndRound(parsed);
          setDraft(String(finalVal));
          if (finalVal !== value) {
            onChange(finalVal);
          }
        }
        onBlur?.(e);
      }}
      onChange={handleChange}
    />
  );
};
