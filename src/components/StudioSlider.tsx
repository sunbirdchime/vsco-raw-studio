import React from 'react';

interface StudioSliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  defaultValue?: number;
  onChange: (value: number) => void;
  onCommit?: () => void;
  formatValue?: (v: number) => string;
  trackGradient?: string;
  accentColor?: string;
  compact?: boolean;
}

export const StudioSlider: React.FC<StudioSliderProps> = ({
  label,
  value,
  min,
  max,
  step = 1,
  defaultValue = 0,
  onChange,
  onCommit,
  formatValue,
  trackGradient,
  accentColor = '#e5a95e',
  compact = false,
}) => {
  const isModified = Math.abs(value - defaultValue) > 1e-4;
  const pct = ((value - min) / (max - min)) * 100;
  const zeroPct = ((defaultValue - min) / (max - min)) * 100;
  const fillLeft = Math.min(pct, zeroPct);
  const fillWidth = Math.abs(pct - zeroPct);

  const display = formatValue
    ? formatValue(value)
    : step < 1
    ? `${value > 0 && min < 0 ? '+' : ''}${value.toFixed(2)}`
    : `${value > 0 && min < 0 ? '+' : ''}${Math.round(value)}`;

  const handleReset = () => {
    if (isModified) {
      onChange(defaultValue);
      onCommit?.();
    }
  };

  return (
    <div className={`group ${compact ? 'py-1' : 'py-1.5'}`}>
      <div className="flex items-center justify-between mb-1">
        <button
          type="button"
          onDoubleClick={handleReset}
          onClick={(e) => {
            if (e.altKey) handleReset();
          }}
          title="Double-click to reset"
          className="flex items-center gap-1.5 text-[11px] font-medium tracking-wide text-zinc-300 group-hover:text-white transition-colors cursor-pointer"
        >
          <span>{label}</span>
          {isModified && (
            <span
              className="w-1.5 h-1.5 rounded-full inline-block"
              style={{ backgroundColor: accentColor }}
            />
          )}
        </button>
        <span
          onDoubleClick={handleReset}
          title="Double-click to reset"
          className={`font-mono text-[11px] tabular-nums cursor-pointer transition-colors ${
            isModified ? 'text-white' : 'text-zinc-500'
          }`}
        >
          {display}
        </span>
      </div>

      <div className="relative h-5 flex items-center">
        {/* Track background */}
        <div
          className="absolute inset-x-0 h-[3px] rounded-full overflow-hidden pointer-events-none"
          style={{
            background: trackGradient || 'rgba(255,255,255,0.12)',
          }}
        >
          {!trackGradient && (
            <div
              className="absolute top-0 bottom-0 rounded-full"
              style={{
                left: `${fillLeft}%`,
                width: `${fillWidth}%`,
                backgroundColor: isModified ? accentColor : 'rgba(255,255,255,0.4)',
              }}
            />
          )}
        </div>

        {/* Center notch for bipolar sliders */}
        {min < 0 && max > 0 && (
          <div
            className="absolute w-[1px] h-2.5 bg-white/30 pointer-events-none"
            style={{ left: `${zeroPct}%` }}
          />
        )}

        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => onChange(parseFloat(e.target.value))}
          onMouseUp={() => onCommit?.()}
          onTouchEnd={() => onCommit?.()}
          onKeyUp={() => onCommit?.()}
          onDoubleClick={handleReset}
          className="studio-slider relative z-10"
        />
      </div>
    </div>
  );
};
