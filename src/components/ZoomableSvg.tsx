import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';

interface ViewBoxState {
  vx: number;
  vy: number;
  vw: number;
  vh: number;
}

interface ZoomableSvgProps {
  width: number;
  height: number;
  maxZoom?: number;
  className?: string;
  children: (ctx: { zoom: number }) => React.ReactNode;
}

export const ZoomableSvg: React.FC<ZoomableSvgProps> = ({
  width,
  height,
  maxZoom = 8,
  className = '',
  children,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [vb, setVb] = useState<ViewBoxState>({ vx: 0, vy: 0, vw: width, vh: height });
  const [dragging, setDragging] = useState(false);
  const dragOriginRef = useRef<{
    clientX: number;
    clientY: number;
    vx: number;
    vy: number;
  } | null>(null);

  const zoom = width / vb.vw;

  const clampView = useCallback(
    (vx: number, vy: number, vw: number, vh: number): ViewBoxState => {
      const clampedVw = Math.min(width, Math.max(width / maxZoom, vw));
      const clampedVh = clampedVw * (height / width);
      const maxX = Math.max(0, width - clampedVw);
      const maxY = Math.max(0, height - clampedVh);
      return {
        vx: Math.min(maxX, Math.max(0, vx)),
        vy: Math.min(maxY, Math.max(0, vy)),
        vw: clampedVw,
        vh: clampedVh,
      };
    },
    [width, height, maxZoom]
  );

  const zoomAt = useCallback(
    (factor: number, relX = 0.5, relY = 0.5) => {
      setVb((prev) => {
        const nextVw = Math.min(width, Math.max(width / maxZoom, prev.vw * factor));
        const nextVh = nextVw * (height / width);
        const anchorX = prev.vx + relX * prev.vw;
        const anchorY = prev.vy + relY * prev.vh;
        return clampView(anchorX - relX * nextVw, anchorY - relY * nextVh, nextVw, nextVh);
      });
    },
    [width, height, maxZoom, clampView]
  );

  const resetView = useCallback(() => {
    setVb({ vx: 0, vy: 0, vw: width, vh: height });
  }, [width, height]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const svg = svgRef.current;
      let relX = 0.5;
      let relY = 0.5;
      if (svg) {
        const rect = svg.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          relX = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
          relY = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
        }
      }
      const factor = e.deltaY < 0 ? 1 / 1.2 : 1.2;
      zoomAt(factor, relX, relY);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomAt]);

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    dragOriginRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      vx: vb.vx,
      vy: vb.vy,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const origin = dragOriginRef.current;
    const svg = svgRef.current;
    if (!origin || !svg) return;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const dx = (e.clientX - origin.clientX) * (vb.vw / rect.width);
    const dy = (e.clientY - origin.clientY) * (vb.vh / rect.height);
    setVb((prev) => clampView(origin.vx - dx, origin.vy - dy, prev.vw, prev.vh));
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (dragOriginRef.current) {
      dragOriginRef.current = null;
      setDragging(false);
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    }
  };

  return (
    <div className={`space-y-1.5 ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
        <span>Scroll or +/− to zoom · Drag to pan</span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => zoomAt(1 / 1.35)}
            disabled={zoom >= maxZoom - 0.05}
            title="Zoom in"
            aria-label="Zoom in chart"
            className="inline-flex h-6 w-6 items-center justify-center rounded border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-40"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => zoomAt(1.35)}
            disabled={zoom <= 1.02}
            title="Zoom out"
            aria-label="Zoom out chart"
            className="inline-flex h-6 w-6 items-center justify-center rounded border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] disabled:opacity-40"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <span className="tabular-nums min-w-[36px] text-center font-medium text-[var(--text-secondary)]">
            {zoom.toFixed(1)}×
          </span>
          {zoom > 1.02 && (
            <button
              type="button"
              onClick={resetView}
              title="Reset zoom and pan"
              className="inline-flex h-6 items-center gap-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-1.5 text-[10px] font-semibold text-[var(--text-accent)] hover:bg-[var(--bg-hover)]"
            >
              <RotateCcw className="h-3 w-3" /> Reset
            </button>
          )}
        </div>
      </div>
      <div
        ref={containerRef}
        className="overflow-hidden rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/40"
      >
        <svg
          ref={svgRef}
          viewBox={`${vb.vx} ${vb.vy} ${vb.vw} ${vb.vh}`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onDoubleClick={resetView}
          className={`w-full select-none touch-none ${
            dragging ? 'cursor-grabbing' : zoom > 1.02 ? 'cursor-grab' : 'cursor-zoom-in'
          }`}
        >
          {children({ zoom })}
        </svg>
      </div>
    </div>
  );
};
