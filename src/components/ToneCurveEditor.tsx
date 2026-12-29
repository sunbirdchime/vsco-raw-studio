import React, { useMemo, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { CurveChannel, CurvePoint, ToneCurves } from '../types/editor';
import { evaluateMonotoneSpline } from '../engine/spline';
import { HistogramData } from '../engine/webglEngine';

interface ToneCurveEditorProps {
  curves: ToneCurves;
  histogram: HistogramData | null;
  onChange: (next: ToneCurves) => void;
  onCommit?: () => void;
}

const CHANNELS: { key: CurveChannel; label: string; stroke: string; dot: string }[] = [
  { key: 'rgb', label: 'RGB', stroke: '#f4f4f2', dot: '#ffffff' },
  { key: 'r', label: 'Red', stroke: '#f87171', dot: '#ef4444' },
  { key: 'g', label: 'Green', stroke: '#4ade80', dot: '#22c55e' },
  { key: 'b', label: 'Blue', stroke: '#60a5fa', dot: '#3b82f6' },
];

const CURVE_PRESETS: { name: string; points: CurvePoint[] }[] = [
  {
    name: 'Linear',
    points: [
      { x: 0, y: 0 },
      { x: 1, y: 1 },
    ],
  },
  {
    name: 'Matte Film',
    points: [
      { x: 0, y: 0.09 },
      { x: 0.25, y: 0.23 },
      { x: 0.55, y: 0.58 },
      { x: 0.85, y: 0.87 },
      { x: 1, y: 0.96 },
    ],
  },
  {
    name: 'Soft S',
    points: [
      { x: 0, y: 0.02 },
      { x: 0.24, y: 0.19 },
      { x: 0.5, y: 0.5 },
      { x: 0.76, y: 0.81 },
      { x: 1, y: 0.98 },
    ],
  },
  {
    name: 'Hard Punch',
    points: [
      { x: 0, y: 0.0 },
      { x: 0.22, y: 0.13 },
      { x: 0.5, y: 0.5 },
      { x: 0.78, y: 0.87 },
      { x: 1, y: 1.0 },
    ],
  },
  {
    name: 'Fade Lift',
    points: [
      { x: 0, y: 0.14 },
      { x: 0.35, y: 0.34 },
      { x: 0.75, y: 0.74 },
      { x: 1, y: 0.91 },
    ],
  },
];

export const ToneCurveEditor: React.FC<ToneCurveEditorProps> = ({
  curves,
  histogram,
  onChange,
  onCommit,
}) => {
  const [channel, setChannel] = useState<CurveChannel>('rgb');
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const points = curves[channel];
  const chMeta = CHANNELS.find((c) => c.key === channel)!;

  const lut = useMemo(() => evaluateMonotoneSpline(points, 128), [points]);

  const pathD = useMemo(() => {
    let d = '';
    for (let i = 0; i < lut.length; i++) {
      const x = (i / (lut.length - 1)) * 200;
      const y = (1 - lut[i]) * 200;
      d += i === 0 ? `M ${x.toFixed(1)} ${y.toFixed(1)}` : ` L ${x.toFixed(1)} ${y.toFixed(1)}`;
    }
    return d;
  }, [lut]);

  const histPath = useMemo(() => {
    if (!histogram) return '';
    const arr =
      channel === 'r'
        ? histogram.r
        : channel === 'g'
        ? histogram.g
        : channel === 'b'
        ? histogram.b
        : histogram.l;
    let d = 'M 0 200';
    for (let i = 0; i < 256; i += 4) {
      const x = (i / 255) * 200;
      const norm = Math.min(1, arr[i] / Math.max(1, histogram.max));
      const y = 200 - Math.pow(norm, 0.8) * 140;
      d += ` L ${x.toFixed(1)} ${y.toFixed(1)}`;
    }
    d += ' L 200 200 Z';
    return d;
  }, [histogram, channel]);

  const getRelativePoint = (clientX: number, clientY: number): CurvePoint => {
    const rect = svgRef.current!.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, 1 - (clientY - rect.top) / rect.height));
    return { x, y };
  };

  const updateChannelPoints = (nextPts: CurvePoint[]) => {
    onChange({
      ...curves,
      [channel]: nextPts,
    });
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = getRelativePoint(e.clientX, e.clientY);

    // Check if near an existing point
    let nearestIdx = -1;
    let minDist = 0.065;
    points.forEach((p, idx) => {
      const d = Math.hypot(p.x - pt.x, p.y - pt.y);
      if (d < minDist) {
        minDist = d;
        nearestIdx = idx;
      }
    });

    if (nearestIdx >= 0) {
      setDragIdx(nearestIdx);
    } else if (points.length < 10) {
      // Insert new control node sorted by x
      const next = [...points, pt].sort((a, b) => a.x - b.x);
      const insertedIdx = next.indexOf(pt);
      updateChannelPoints(next);
      setDragIdx(insertedIdx);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (dragIdx === null) return;
    const pt = getRelativePoint(e.clientX, e.clientY);
    const next = [...points];
    const isFirst = dragIdx === 0;
    const isLast = dragIdx === points.length - 1;

    if (isFirst) {
      next[0] = { x: 0, y: pt.y };
    } else if (isLast) {
      next[next.length - 1] = { x: 1, y: pt.y };
    } else {
      const minX = next[dragIdx - 1].x + 0.025;
      const maxX = next[dragIdx + 1].x - 0.025;
      next[dragIdx] = {
        x: Math.max(minX, Math.min(maxX, pt.x)),
        y: pt.y,
      };
    }
    updateChannelPoints(next);
  };

  const handlePointerUp = () => {
    if (dragIdx !== null) {
      setDragIdx(null);
      onCommit?.();
    }
  };

  const handleRemovePoint = (idx: number, e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    if (idx === 0 || idx === points.length - 1) return;
    const next = points.filter((_, i) => i !== idx);
    updateChannelPoints(next);
    onCommit?.();
  };

  const resetChannel = () => {
    updateChannelPoints([
      { x: 0, y: 0 },
      { x: 1, y: 1 },
    ]);
    onCommit?.();
  };

  const isModified =
    points.length !== 2 ||
    Math.abs(points[0].y) > 1e-3 ||
    Math.abs(points[1].y - 1) > 1e-3;

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1 bg-black/40 p-0.5 rounded-md border border-white/[0.06]">
          {CHANNELS.map((c) => {
            const active = channel === c.key;
            const pts = curves[c.key];
            const chChanged =
              pts.length !== 2 || Math.abs(pts[0].y) > 1e-3 || Math.abs(pts[1].y - 1) > 1e-3;
            return (
              <button
                key={c.key}
                type="button"
                onClick={() => setChannel(c.key)}
                className={`px-2 py-1 rounded text-[10px] font-semibold tracking-wider uppercase transition-all flex items-center gap-1 cursor-pointer ${
                  active
                    ? 'bg-white/12 text-white shadow-sm'
                    : 'text-zinc-500 hover:text-zinc-300'
                }`}
              >
                <span
                  className="w-1.5 h-1.5 rounded-full"
                  style={{
                    backgroundColor: c.dot,
                    opacity: active || chChanged ? 1 : 0.45,
                  }}
                />
                {c.label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={resetChannel}
          disabled={!isModified}
          title="Reset active curve channel"
          className="text-[10px] text-zinc-400 hover:text-white disabled:opacity-30 flex items-center gap-1 cursor-pointer"
        >
          <RotateCcw className="w-3 h-3" />
          Reset
        </button>
      </div>

      {/* Interactive SVG Spline Canvas */}
      <div className="relative rounded-lg bg-[#0a0a0c] border border-white/[0.08] p-2">
        <svg
          ref={svgRef}
          viewBox="0 0 200 200"
          className="w-full aspect-square touch-none cursor-crosshair overflow-visible"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
        >
          {/* 4x4 darkroom grid */}
          {[50, 100, 150].map((pos) => (
            <React.Fragment key={pos}>
              <line
                x1={pos}
                y1={0}
                x2={pos}
                y2={200}
                stroke="rgba(255,255,255,0.06)"
                strokeWidth="1"
              />
              <line
                x1={0}
                y1={pos}
                x2={200}
                y2={pos}
                stroke="rgba(255,255,255,0.06)"
                strokeWidth="1"
              />
            </React.Fragment>
          ))}

          {/* Identity diagonal baseline */}
          <line
            x1={0}
            y1={200}
            x2={200}
            y2={0}
            stroke="rgba(255,255,255,0.14)"
            strokeDasharray="3 3"
            strokeWidth="1"
          />

          {/* Background Histogram */}
          {histPath && (
            <path d={histPath} fill={chMeta.stroke} fillOpacity="0.1" />
          )}

          {/* Monotone Cubic Spline Curve */}
          <path
            d={pathD}
            fill="none"
            stroke={chMeta.stroke}
            strokeWidth="2"
            strokeLinecap="round"
          />

          {/* Draggable Control Points */}
          {points.map((pt, idx) => {
            const cx = pt.x * 200;
            const cy = (1 - pt.y) * 200;
            const isDragging = dragIdx === idx;
            return (
              <circle
                key={`${idx}-${pt.x.toFixed(3)}`}
                cx={cx}
                cy={cy}
                r={isDragging ? 6 : 4.5}
                fill="#0a0a0c"
                stroke={chMeta.stroke}
                strokeWidth={isDragging ? 2.5 : 2}
                className="cursor-grab active:cursor-grabbing"
                onDoubleClick={(e) => handleRemovePoint(idx, e)}
                onContextMenu={(e) => handleRemovePoint(idx, e)}
              />
            );
          })}
        </svg>

        <div className="mt-1.5 flex items-center justify-between text-[9px] text-zinc-500">
          <span>Click curve to add node · Double-click node to remove</span>
          {dragIdx !== null && points[dragIdx] && (
            <span className="font-mono text-zinc-300">
              {Math.round(points[dragIdx].x * 255)} → {Math.round(points[dragIdx].y * 255)}
            </span>
          )}
        </div>
      </div>

      {/* Quick Film Curve Presets */}
      <div className="flex flex-wrap gap-1">
        {CURVE_PRESETS.map((preset) => (
          <button
            key={preset.name}
            type="button"
            onClick={() => {
              updateChannelPoints(preset.points.map((p) => ({ ...p })));
              onCommit?.();
            }}
            className="px-2 py-1 rounded text-[10px] font-medium bg-white/[0.04] hover:bg-white/[0.1] border border-white/[0.06] text-zinc-300 hover:text-white transition-colors cursor-pointer"
          >
            {preset.name}
          </button>
        ))}
      </div>
    </div>
  );
};
