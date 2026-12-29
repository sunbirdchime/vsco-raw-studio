import React, { useState } from 'react';
import { Download, X, Check } from 'lucide-react';
import { BorderStyle, EditState, LoadedPhoto } from '../types/editor';
import { VSCO_PRESET_MAP } from '../data/vscoPresets';

interface ExportModalProps {
  photo: LoadedPhoto;
  state: EditState;
  onClose: () => void;
  onExport: (opts: {
    format: 'image/jpeg' | 'image/png' | 'image/webp';
    quality: number;
    maxDim?: number;
    border: BorderStyle;
    fileName: string;
  }) => Promise<void>;
}

const BORDERS: { key: BorderStyle; label: string; swatch: string }[] = [
  { key: 'none', label: 'None', swatch: 'transparent' },
  { key: 'white', label: 'Gallery White', swatch: '#fafafa' },
  { key: 'cream', label: 'Archival Cream', swatch: '#f3ede2' },
  { key: 'black', label: 'Darkroom Black', swatch: '#0b0b0c' },
  { key: 'polaroid', label: 'Instant Frame', swatch: '#f5f5f5' },
];

export const ExportModal: React.FC<ExportModalProps> = ({
  photo,
  state,
  onClose,
  onExport,
}) => {
  const [format, setFormat] = useState<'image/jpeg' | 'image/png' | 'image/webp'>('image/jpeg');
  const [quality, setQuality] = useState(95);
  const [resolution, setResolution] = useState<'original' | '2048' | '1080'>('original');
  const [border, setBorder] = useState<BorderStyle>(state.border);
  const [exporting, setExporting] = useState(false);

  const presetCode = state.presetId
    ? VSCO_PRESET_MAP.get(state.presetId)?.code ?? 'EDIT'
    : 'RAW';
  const baseName = photo.metadata.fileName.replace(/\.[^.]+$/, '');
  const ext = format === 'image/png' ? 'png' : format === 'image/webp' ? 'webp' : 'jpg';
  const outName = `${baseName}_${presetCode}.${ext}`;

  const handleDownload = async () => {
    setExporting(true);
    try {
      await onExport({
        format,
        quality: quality / 100,
        maxDim: resolution === 'original' ? undefined : parseInt(resolution, 10),
        border,
        fileName: outName,
      });
      onClose();
    } finally {
      setExporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl bg-[#131317] border border-white/12 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-white tracking-wide">
              Export Photograph
            </h2>
            <p className="text-[11px] font-mono text-zinc-500 mt-0.5 truncate max-w-[300px]">
              {outName}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-white/[0.08] text-zinc-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Format */}
          <div className="space-y-1.5">
            <label className="text-[10px] uppercase tracking-[0.14em] text-zinc-400 font-semibold">
              File Format
            </label>
            <div className="grid grid-cols-3 gap-2">
              {[
                { id: 'image/jpeg' as const, label: 'JPEG', sub: 'Universal' },
                { id: 'image/png' as const, label: 'PNG', sub: 'Lossless' },
                { id: 'image/webp' as const, label: 'WebP', sub: 'Compact' },
              ].map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setFormat(item.id)}
                  className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                    format === item.id
                      ? 'bg-white/10 border-white text-white'
                      : 'bg-[#0b0b0d] border-white/[0.08] text-zinc-400 hover:border-white/20'
                  }`}
                >
                  <div className="text-xs font-semibold">{item.label}</div>
                  <div className="text-[10px] text-zinc-500">{item.sub}</div>
                </button>
              ))}
            </div>
          </div>

          {/* Quality */}
          {format !== 'image/png' && (
            <div className="space-y-1.5">
              <div className="flex justify-between text-[11px]">
                <span className="text-zinc-300 font-medium">Quality</span>
                <span className="font-mono text-white">{quality}%</span>
              </div>
              <input
                type="range"
                min={50}
                max={100}
                value={quality}
                onChange={(e) => setQuality(Number(e.target.value))}
                className="w-full accent-[#e5a95e] cursor-pointer"
              />
            </div>
          )}

          {/* Resolution */}
          <div className="space-y-1.5">
            <label className="text-[10px] uppercase tracking-[0.14em] text-zinc-400 font-semibold">
              Resolution
            </label>
            <div className="grid grid-cols-3 gap-2">
              {[
                { id: 'original' as const, label: 'Full Res', sub: `${photo.metadata.width}×${photo.metadata.height}` },
                { id: '2048' as const, label: '2048 px', sub: 'High Web' },
                { id: '1080' as const, label: '1080 px', sub: 'Instagram' },
              ].map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setResolution(item.id)}
                  className={`p-2 rounded-xl border text-left transition-all cursor-pointer ${
                    resolution === item.id
                      ? 'bg-white/10 border-white text-white'
                      : 'bg-[#0b0b0d] border-white/[0.08] text-zinc-400 hover:border-white/20'
                  }`}
                >
                  <div className="text-xs font-semibold">{item.label}</div>
                  <div className="text-[9px] font-mono text-zinc-500 truncate">{item.sub}</div>
                </button>
              ))}
            </div>
          </div>

          {/* VSCO Gallery Border */}
          <div className="space-y-1.5">
            <label className="text-[10px] uppercase tracking-[0.14em] text-zinc-400 font-semibold">
              VSCO Border Frame
            </label>
            <div className="flex flex-wrap gap-1.5">
              {BORDERS.map((b) => (
                <button
                  key={b.key}
                  type="button"
                  onClick={() => setBorder(b.key)}
                  className={`px-2.5 py-1.5 rounded-lg border text-[11px] flex items-center gap-1.5 transition-all cursor-pointer ${
                    border === b.key
                      ? 'bg-white/12 border-white text-white'
                      : 'bg-[#0b0b0d] border-white/[0.08] text-zinc-400 hover:border-white/20'
                  }`}
                >
                  {b.key !== 'none' && (
                    <span
                      className="w-3 h-3 rounded-sm border border-white/25"
                      style={{ backgroundColor: b.swatch }}
                    />
                  )}
                  {b.label}
                  {border === b.key && <Check className="w-3 h-3 text-[#e5a95e]" />}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="px-5 py-4 bg-[#0d0d10] border-t border-white/[0.08] flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 rounded-lg text-xs font-medium text-zinc-400 hover:text-white cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={exporting}
            onClick={handleDownload}
            className="px-4 py-2 rounded-lg bg-white text-black hover:bg-zinc-200 text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-50 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            {exporting ? 'Rendering GPU...' : 'Download Full-Res'}
          </button>
        </div>
      </div>
    </div>
  );
};
