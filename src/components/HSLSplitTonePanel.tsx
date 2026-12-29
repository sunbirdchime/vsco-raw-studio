import React, { useState } from 'react';
import { RotateCcw } from 'lucide-react';
import {
  createDefaultHSL,
  HSL_CHANNELS,
  HSLColorKey,
  HSLState,
  SplitToneState,
} from '../types/editor';
import { StudioSlider } from './StudioSlider';

interface HSLSplitTonePanelProps {
  hsl: HSLState;
  splitTone: SplitToneState;
  onChangeHSL: (next: HSLState, commit?: boolean) => void;
  onChangeSplitTone: (next: SplitToneState, commit?: boolean) => void;
}

const VSCO_TINT_SWATCHES = [
  { label: 'Rose', hue: 345, hex: '#e15b7c' },
  { label: 'Amber', hue: 32, hex: '#e59a4a' },
  { label: 'Gold', hue: 48, hex: '#e8c456' },
  { label: 'Sage', hue: 140, hex: '#5da678' },
  { label: 'Teal', hue: 185, hex: '#48a4b0' },
  { label: 'Slate', hue: 215, hex: '#5a88c4' },
  { label: 'Violet', hue: 265, hex: '#8b6cc9' },
  { label: 'Plum', hue: 305, hex: '#b868a6' },
];

export const HSLSplitTonePanel: React.FC<HSLSplitTonePanelProps> = ({
  hsl,
  splitTone,
  onChangeHSL,
  onChangeSplitTone,
}) => {
  const [activeColor, setActiveColor] = useState<HSLColorKey>('orange');
  const currentChannel = HSL_CHANNELS.find((c) => c.key === activeColor)!;
  const adj = hsl[activeColor];

  const updateColor = (field: 'h' | 's' | 'l', val: number, commit = false) => {
    onChangeHSL(
      {
        ...hsl,
        [activeColor]: {
          ...hsl[activeColor],
          [field]: val,
        },
      },
      commit
    );
  };

  const resetAllHSL = () => {
    onChangeHSL(createDefaultHSL(), true);
  };

  const hasAnyHSL = HSL_CHANNELS.some((c) => {
    const v = hsl[c.key];
    return v.h !== 0 || v.s !== 0 || v.l !== 0;
  });

  return (
    <div className="space-y-5">
      {/* 8-Channel HSL Matrix */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-[10px] uppercase tracking-[0.16em] text-zinc-400 font-semibold">
            HSL Color Mixer
          </span>
          {hasAnyHSL && (
            <button
              type="button"
              onClick={resetAllHSL}
              className="text-[10px] text-zinc-400 hover:text-white flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              Reset HSL
            </button>
          )}
        </div>

        {/* 8 Color Swatch Buttons */}
        <div className="grid grid-cols-8 gap-1 p-1.5 rounded-lg bg-[#0b0b0d] border border-white/[0.06]">
          {HSL_CHANNELS.map((ch) => {
            const active = ch.key === activeColor;
            const v = hsl[ch.key];
            const edited = v.h !== 0 || v.s !== 0 || v.l !== 0;
            return (
              <button
                key={ch.key}
                type="button"
                onClick={() => setActiveColor(ch.key)}
                title={ch.label}
                className={`relative flex flex-col items-center justify-center py-1.5 rounded-md transition-all cursor-pointer ${
                  active
                    ? 'bg-white/14 ring-1 ring-white/40'
                    : 'hover:bg-white/[0.06]'
                }`}
              >
                <span
                  className="w-4 h-4 rounded-full shadow-inner"
                  style={{ backgroundColor: ch.color }}
                />
                {edited && (
                  <span className="w-1 h-1 rounded-full bg-white mt-1" />
                )}
              </button>
            );
          })}
        </div>

        <div className="rounded-lg bg-[#141418] border border-white/[0.06] p-2.5 space-y-0.5">
          <div className="flex items-center justify-between mb-1">
            <span className="text-[11px] font-semibold text-white flex items-center gap-1.5">
              <span
                className="w-2 h-2 rounded-full"
                style={{ backgroundColor: currentChannel.color }}
              />
              {currentChannel.label} Channel
            </span>
            {(adj.h !== 0 || adj.s !== 0 || adj.l !== 0) && (
              <button
                type="button"
                onClick={() =>
                  onChangeHSL(
                    { ...hsl, [activeColor]: { h: 0, s: 0, l: 0 } },
                    true
                  )
                }
                className="text-[10px] text-zinc-500 hover:text-white cursor-pointer"
              >
                Reset
              </button>
            )}
          </div>

          <StudioSlider
            label="Hue"
            value={adj.h}
            min={-100}
            max={100}
            accentColor={currentChannel.color}
            onChange={(v) => updateColor('h', v)}
            onCommit={() => onChangeHSL(hsl, true)}
            compact
          />
          <StudioSlider
            label="Saturation"
            value={adj.s}
            min={-100}
            max={100}
            accentColor={currentChannel.color}
            onChange={(v) => updateColor('s', v)}
            onCommit={() => onChangeHSL(hsl, true)}
            compact
          />
          <StudioSlider
            label="Luminance"
            value={adj.l}
            min={-100}
            max={100}
            accentColor={currentChannel.color}
            onChange={(v) => updateColor('l', v)}
            onCommit={() => onChangeHSL(hsl, true)}
            compact
          />
        </div>
      </div>

      {/* VSCO Split Toning (Shadows & Highlights Tint) */}
      <div className="pt-4 border-t border-white/[0.07] space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-[10px] uppercase tracking-[0.16em] text-zinc-400 font-semibold">
            Split Toning
          </span>
          {(splitTone.shadowSat > 0 || splitTone.highlightSat > 0) && (
            <button
              type="button"
              onClick={() =>
                onChangeSplitTone(
                  {
                    shadowHue: 210,
                    shadowSat: 0,
                    highlightHue: 40,
                    highlightSat: 0,
                    balance: 0,
                  },
                  true
                )
              }
              className="text-[10px] text-zinc-400 hover:text-white flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              Reset
            </button>
          )}
        </div>

        {/* Shadows Tint */}
        <div className="rounded-lg bg-[#141418] border border-white/[0.06] p-2.5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-zinc-200">
              Shadows Tint
            </span>
            <span
              className="w-3.5 h-3.5 rounded-full border border-white/25"
              style={{
                backgroundColor: `hsl(${splitTone.shadowHue}, ${Math.max(
                  20,
                  splitTone.shadowSat
                )}%, 52%)`,
                opacity: splitTone.shadowSat > 0 ? 1 : 0.25,
              }}
            />
          </div>

          <div className="flex items-center gap-1.5">
            {VSCO_TINT_SWATCHES.map((sw) => (
              <button
                key={sw.label}
                type="button"
                title={sw.label}
                onClick={() =>
                  onChangeSplitTone(
                    {
                      ...splitTone,
                      shadowHue: sw.hue,
                      shadowSat: splitTone.shadowSat > 0 ? splitTone.shadowSat : 24,
                    },
                    true
                  )
                }
                className={`w-5 h-5 rounded-full transition-transform hover:scale-110 cursor-pointer ${
                  Math.abs(splitTone.shadowHue - sw.hue) < 10 &&
                  splitTone.shadowSat > 0
                    ? 'ring-2 ring-white ring-offset-1 ring-offset-[#141418]'
                    : ''
                }`}
                style={{ backgroundColor: sw.hex }}
              />
            ))}
          </div>

          <StudioSlider
            label="Hue"
            value={splitTone.shadowHue}
            min={0}
            max={360}
            defaultValue={210}
            formatValue={(v) => `${Math.round(v)}°`}
            trackGradient="linear-gradient(to right, #ef4444, #eab308, #22c55e, #06b6d4, #3b82f6, #a855f7, #ef4444)"
            onChange={(v) => onChangeSplitTone({ ...splitTone, shadowHue: v })}
            onCommit={() => onChangeSplitTone(splitTone, true)}
            compact
          />
          <StudioSlider
            label="Saturation"
            value={splitTone.shadowSat}
            min={0}
            max={100}
            defaultValue={0}
            onChange={(v) => onChangeSplitTone({ ...splitTone, shadowSat: v })}
            onCommit={() => onChangeSplitTone(splitTone, true)}
            compact
          />
        </div>

        {/* Highlights Tint */}
        <div className="rounded-lg bg-[#141418] border border-white/[0.06] p-2.5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-zinc-200">
              Highlights Tint
            </span>
            <span
              className="w-3.5 h-3.5 rounded-full border border-white/25"
              style={{
                backgroundColor: `hsl(${splitTone.highlightHue}, ${Math.max(
                  20,
                  splitTone.highlightSat
                )}%, 58%)`,
                opacity: splitTone.highlightSat > 0 ? 1 : 0.25,
              }}
            />
          </div>

          <div className="flex items-center gap-1.5">
            {VSCO_TINT_SWATCHES.map((sw) => (
              <button
                key={sw.label}
                type="button"
                title={sw.label}
                onClick={() =>
                  onChangeSplitTone(
                    {
                      ...splitTone,
                      highlightHue: sw.hue,
                      highlightSat:
                        splitTone.highlightSat > 0 ? splitTone.highlightSat : 24,
                    },
                    true
                  )
                }
                className={`w-5 h-5 rounded-full transition-transform hover:scale-110 cursor-pointer ${
                  Math.abs(splitTone.highlightHue - sw.hue) < 10 &&
                  splitTone.highlightSat > 0
                    ? 'ring-2 ring-white ring-offset-1 ring-offset-[#141418]'
                    : ''
                }`}
                style={{ backgroundColor: sw.hex }}
              />
            ))}
          </div>

          <StudioSlider
            label="Hue"
            value={splitTone.highlightHue}
            min={0}
            max={360}
            defaultValue={40}
            formatValue={(v) => `${Math.round(v)}°`}
            trackGradient="linear-gradient(to right, #ef4444, #eab308, #22c55e, #06b6d4, #3b82f6, #a855f7, #ef4444)"
            onChange={(v) => onChangeSplitTone({ ...splitTone, highlightHue: v })}
            onCommit={() => onChangeSplitTone(splitTone, true)}
            compact
          />
          <StudioSlider
            label="Saturation"
            value={splitTone.highlightSat}
            min={0}
            max={100}
            defaultValue={0}
            onChange={(v) => onChangeSplitTone({ ...splitTone, highlightSat: v })}
            onCommit={() => onChangeSplitTone(splitTone, true)}
            compact
          />
        </div>

        <StudioSlider
          label="Tone Balance"
          value={splitTone.balance}
          min={-100}
          max={100}
          defaultValue={0}
          onChange={(v) => onChangeSplitTone({ ...splitTone, balance: v })}
          onCommit={() => onChangeSplitTone(splitTone, true)}
          compact
        />
      </div>
    </div>
  );
};
