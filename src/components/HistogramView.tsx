import React, { useEffect, useRef } from 'react';
import { HistogramData } from '../engine/webglEngine';

interface HistogramViewProps {
  data: HistogramData | null;
  height?: number;
}

export const HistogramView: React.FC<HistogramViewProps> = ({ data, height = 68 }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !data) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    // Subtle zone guides (Blacks, Shadows, Exposure, Highlights, Whites)
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1;
    for (let i = 1; i < 5; i++) {
      const x = Math.round((w * i) / 5) + 0.5;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }

    const drawChannel = (
      arr: Uint32Array,
      fill: string,
      stroke: string
    ) => {
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let i = 0; i < 256; i++) {
        const x = (i / 255) * w;
        const norm = Math.min(1, arr[i] / Math.max(1, data.max));
        // Slight gamma lift so subtle bins remain readable
        const y = h - Math.pow(norm, 0.78) * (h - 4);
        ctx.lineTo(x, y);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 1;
      ctx.stroke();
    };

    ctx.globalCompositeOperation = 'screen';
    drawChannel(data.r, 'rgba(239, 68, 68, 0.34)', 'rgba(248, 113, 113, 0.65)');
    drawChannel(data.g, 'rgba(34, 197, 94, 0.34)', 'rgba(74, 222, 128, 0.65)');
    drawChannel(data.b, 'rgba(59, 130, 246, 0.38)', 'rgba(96, 165, 250, 0.7)');
    ctx.globalCompositeOperation = 'source-over';
    drawChannel(data.l, 'rgba(255, 255, 255, 0.14)', 'rgba(255, 255, 255, 0.45)');
  }, [data]);

  const shadowClip = data ? data.l[0] + data.l[1] > 420 : false;
  const highClip = data ? data.l[254] + data.l[255] > 420 : false;

  return (
    <div className="relative rounded-lg bg-[#0b0b0d] border border-white/[0.07] px-2 pt-1.5 pb-1 overflow-hidden">
      <div className="flex items-center justify-between mb-1">
        <span className="text-[9px] uppercase tracking-[0.16em] text-zinc-500 font-medium">
          RGB Histogram
        </span>
        <div className="flex items-center gap-2 text-[9px] font-mono text-zinc-500">
          <span
            className={`w-1.5 h-1.5 rounded-full transition-colors ${
              shadowClip ? 'bg-blue-400' : 'bg-zinc-700'
            }`}
            title={shadowClip ? 'Shadow clipping detected' : 'Shadows clean'}
          />
          <span
            className={`w-1.5 h-1.5 rounded-full transition-colors ${
              highClip ? 'bg-red-400' : 'bg-zinc-700'
            }`}
            title={highClip ? 'Highlight clipping detected' : 'Highlights clean'}
          />
        </div>
      </div>
      <canvas
        ref={canvasRef}
        width={256}
        height={height}
        className="w-full block"
        style={{ height }}
      />
      <div className="flex justify-between text-[8px] font-mono text-zinc-600 mt-0.5 px-0.5">
        <span>BLK</span>
        <span>SHD</span>
        <span>MID</span>
        <span>HI</span>
        <span>WHT</span>
      </div>
    </div>
  );
};
