import React from 'react';

export const M: React.FC<{ children: React.ReactNode; className?: string }> = ({
  children,
  className = '',
}) => <span className={`math-expr ${className}`}>{children}</span>;

export const Var: React.FC<{
  sym: React.ReactNode;
  sub?: React.ReactNode;
  sup?: React.ReactNode;
  italic?: boolean;
  hat?: boolean;
}> = ({ sym, sub, sup, italic = true, hat = false }) => (
  <span className="math-expr inline-flex items-baseline leading-none">
    <span className={`relative inline-block ${italic ? 'italic' : 'not-italic'}`}>
      {hat && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -top-[0.42em] left-1/2 -translate-x-1/2 text-[0.72em] not-italic leading-none"
        >
          ^
        </span>
      )}
      {sym}
    </span>
    {(sub !== undefined || sup !== undefined) && (
      <span className="inline-flex flex-col justify-center leading-none ml-[0.06em]">
        {sup !== undefined && (
          <sup className="text-[0.68em] not-italic leading-none -translate-y-[0.28em]">{sup}</sup>
        )}
        {sub !== undefined && (
          <sub className="text-[0.68em] not-italic leading-none translate-y-[0.16em]">{sub}</sub>
        )}
      </span>
    )}
  </span>
);

export const Frac: React.FC<{
  num: React.ReactNode;
  den: React.ReactNode;
}> = ({ num, den }) => (
  <span className="math-expr inline-flex flex-col items-center align-middle mx-[0.15em] leading-[1.05] text-[0.86em]">
    <span className="px-[0.2em] pb-[0.08em] border-b border-current">{num}</span>
    <span className="px-[0.2em] pt-[0.08em]">{den}</span>
  </span>
);

export const Expect: React.FC<{
  children: React.ReactNode;
  sub?: React.ReactNode;
}> = ({ children, sub }) => (
  <span className="math-expr inline-flex items-baseline">
    <span className="not-italic font-medium">E</span>
    {sub !== undefined && (
      <sub className="text-[0.68em] not-italic leading-none ml-[0.03em]">{sub}</sub>
    )}
    <span className="not-italic">[</span>
    {children}
    <span className="not-italic">]</span>
  </span>
);
