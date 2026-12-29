import React, { useMemo, useState } from 'react';
import { Search, Star, Sparkles, SlidersHorizontal, BookmarkPlus, Trash2 } from 'lucide-react';
import { VSCO_PRESETS, VSCO_PRESET_MAP } from '../data/vscoPresets';
import { EditState, PresetCategory, SavedRecipe } from '../types/editor';
import { StudioSlider } from './StudioSlider';

interface PresetBrowserProps {
  state: EditState;
  thumbnails: Record<string, string>;
  favorites: string[];
  recipes: SavedRecipe[];
  onToggleFavorite: (id: string) => void;
  onSelectPreset: (id: string | null) => void;
  onUpdateState: (patch: Partial<EditState>, commit?: boolean) => void;
  onSaveRecipe: (name: string) => void;
  onApplyRecipe: (recipe: SavedRecipe) => void;
  onDeleteRecipe: (id: string) => void;
}

const CATEGORIES: (PresetCategory | 'Popular')[] = [
  'All',
  'Popular',
  'Favorites',
  'Analog',
  'Film Stocks',
  'Vibrant',
  'Moody',
  'Portrait',
  'Clean',
  'B&W',
];

export const PresetBrowser: React.FC<PresetBrowserProps> = ({
  state,
  thumbnails,
  favorites,
  recipes,
  onToggleFavorite,
  onSelectPreset,
  onUpdateState,
  onSaveRecipe,
  onApplyRecipe,
  onDeleteRecipe,
}) => {
  const [category, setCategory] = useState<PresetCategory | 'Popular'>('All');
  const [query, setQuery] = useState('');
  const [recipeName, setRecipeName] = useState('');
  const [showRecipeInput, setShowRecipeInput] = useState(false);

  const activePreset = state.presetId ? VSCO_PRESET_MAP.get(state.presetId) : null;

  const filteredPresets = useMemo(() => {
    const q = query.trim().toLowerCase();
    return VSCO_PRESETS.filter((p) => {
      if (category === 'Popular' && !p.popular) return false;
      if (category === 'Favorites' && !favorites.includes(p.id)) return false;
      if (
        category !== 'All' &&
        category !== 'Popular' &&
        category !== 'Favorites' &&
        p.category !== category
      ) {
        return false;
      }
      if (!q) return true;
      return (
        p.code.toLowerCase().includes(q) ||
        p.name.toLowerCase().includes(q) ||
        p.filmStock.toLowerCase().includes(q) ||
        p.series.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
      );
    });
  }, [category, query, favorites]);

  const handleCreateRecipe = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = recipeName.trim();
    if (!trimmed) return;
    onSaveRecipe(trimmed);
    setRecipeName('');
    setShowRecipeInput(false);
  };

  return (
    <div className="space-y-4">
      {/* Active Preset Controls — VSCO Signature 0..12 Strength */}
      {activePreset ? (
        <div className="rounded-xl bg-[#151519] border border-white/[0.09] p-3 space-y-2.5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <span
                  className="px-1.5 py-0.5 rounded text-[11px] font-bold tracking-wider text-black"
                  style={{ backgroundColor: activePreset.badgeColor }}
                >
                  {activePreset.code}
                </span>
                <span className="text-xs font-semibold text-white">
                  {activePreset.name}
                </span>
              </div>
              <p className="text-[10px] font-mono text-[#e5a95e] mt-1">
                {activePreset.filmStock}
              </p>
            </div>

            <button
              type="button"
              onClick={() => onToggleFavorite(activePreset.id)}
              className="p-1 rounded-md hover:bg-white/[0.07] text-zinc-400 hover:text-amber-400 transition-colors cursor-pointer"
              title="Toggle favorite"
            >
              <Star
                className={`w-3.5 h-3.5 ${
                  favorites.includes(activePreset.id)
                    ? 'fill-amber-400 text-amber-400'
                    : ''
                }`}
              />
            </button>
          </div>

          <p className="text-[11px] leading-relaxed text-zinc-400">
            {activePreset.description}
          </p>

          <div className="pt-1 border-t border-white/[0.06] space-y-0.5">
            <StudioSlider
              label="Strength"
              value={state.presetStrength}
              min={0}
              max={12}
              step={0.1}
              defaultValue={12}
              formatValue={(v) => v.toFixed(1)}
              accentColor={activePreset.badgeColor}
              onChange={(v) => onUpdateState({ presetStrength: v })}
              onCommit={() => onUpdateState({}, true)}
              compact
            />
            <StudioSlider
              label="Character"
              value={state.presetCharacter}
              min={-6}
              max={6}
              step={0.2}
              defaultValue={0}
              formatValue={(v) => `${v > 0 ? '+' : ''}${v.toFixed(1)}`}
              onChange={(v) => onUpdateState({ presetCharacter: v })}
              onCommit={() => onUpdateState({}, true)}
              compact
            />
            <StudioSlider
              label="Warmth"
              value={state.presetWarmth}
              min={-6}
              max={6}
              step={0.2}
              defaultValue={0}
              formatValue={(v) => `${v > 0 ? '+' : ''}${v.toFixed(1)}`}
              trackGradient="linear-gradient(to right, #3b82f6, #888888, #f59e0b)"
              onChange={(v) => onUpdateState({ presetWarmth: v })}
              onCommit={() => onUpdateState({}, true)}
              compact
            />
          </div>
        </div>
      ) : (
        <div className="rounded-xl bg-white/[0.02] border border-dashed border-white/[0.1] p-3 flex items-center gap-2.5 text-zinc-400">
          <Sparkles className="w-4 h-4 text-[#e5a95e] shrink-0" />
          <p className="text-[11px] leading-snug">
            Select any of the <span className="text-white font-medium">36 VSCO film presets</span> below to emulate analog film stocks with 0–12 strength control.
          </p>
        </div>
      )}

      {/* Search & Category Pills */}
      <div className="space-y-2">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search A6, HB2, Portra, M5, B5..."
            className="w-full bg-[#0b0b0d] border border-white/[0.08] focus:border-white/25 rounded-lg pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-zinc-600 outline-none transition-colors"
          />
        </div>

        <div className="flex flex-wrap gap-1">
          {CATEGORIES.map((cat) => {
            const active = category === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`px-2 py-1 rounded-md text-[10px] font-medium tracking-wide transition-all cursor-pointer ${
                  active
                    ? 'bg-white text-black font-semibold'
                    : 'bg-white/[0.04] text-zinc-400 hover:bg-white/[0.08] hover:text-zinc-200'
                }`}
              >
                {cat}
                {cat === 'Favorites' && favorites.length > 0 && (
                  <span className="ml-1 opacity-70">{favorites.length}</span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* VSCO Preset Thumbnail Grid */}
      <div className="grid grid-cols-3 gap-2">
        {/* Original / None Card */}
        {!query && (category === 'All' || category === 'Popular') && (
          <button
            type="button"
            onClick={() => onSelectPreset(null)}
            className={`group relative rounded-lg overflow-hidden border transition-all text-left cursor-pointer ${
              state.presetId === null
                ? 'border-white ring-1 ring-white/50'
                : 'border-white/[0.08] hover:border-white/25'
            }`}
          >
            <div className="aspect-square bg-zinc-900 relative overflow-hidden">
              {thumbnails.original && (
                <img
                  src={thumbnails.original}
                  alt="Original"
                  className="w-full h-full object-cover"
                />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-transparent" />
              <div className="absolute bottom-1 left-1.5 right-1.5 flex items-center justify-between">
                <span className="text-[10px] font-bold tracking-wider text-white">
                  RAW
                </span>
              </div>
            </div>
            <div className="px-1.5 py-1 bg-[#121215] flex items-center justify-between">
              <span className="text-[10px] text-zinc-300 truncate">Original</span>
            </div>
          </button>
        )}

        {filteredPresets.map((preset) => {
          const isActive = state.presetId === preset.id;
          const isFav = favorites.includes(preset.id);
          const thumb = thumbnails[preset.id];
          return (
            <div
              key={preset.id}
              onClick={() => onSelectPreset(preset.id)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectPreset(preset.id);
                }
              }}
              className={`group relative rounded-lg overflow-hidden border transition-all cursor-pointer ${
                isActive
                  ? 'border-white ring-1 ring-white/60 scale-[1.01]'
                  : 'border-white/[0.08] hover:border-white/25'
              }`}
            >
              <div className="aspect-square bg-zinc-900 relative overflow-hidden">
                {thumb ? (
                  <img
                    src={thumb}
                    alt={preset.code}
                    loading="lazy"
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                  />
                ) : (
                  <div className="w-full h-full animate-pulse bg-zinc-800" />
                )}

                {/* Top favorite button */}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleFavorite(preset.id);
                  }}
                  className={`absolute top-1 right-1 p-1 rounded-full bg-black/50 backdrop-blur-sm transition-opacity cursor-pointer ${
                    isFav ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                  }`}
                  title="Favorite preset"
                >
                  <Star
                    className={`w-2.5 h-2.5 ${
                      isFav ? 'fill-amber-400 text-amber-400' : 'text-white/80'
                    }`}
                  />
                </button>

                {/* Signature VSCO color strip & code */}
                <div
                  className="absolute bottom-0 inset-x-0 px-1.5 py-1 flex items-center justify-between"
                  style={{
                    backgroundColor: isActive
                      ? preset.badgeColor
                      : 'rgba(12,12,14,0.82)',
                  }}
                >
                  <span
                    className={`text-[11px] font-bold tracking-wider ${
                      isActive ? 'text-black' : 'text-white'
                    }`}
                  >
                    {preset.code}
                  </span>
                  <span
                    className="w-2 h-2 rounded-full"
                    style={{
                      backgroundColor: isActive ? '#000000' : preset.badgeColor,
                      opacity: isActive ? 0.45 : 0.9,
                    }}
                  />
                </div>
              </div>
              <div className="px-1.5 py-1 bg-[#121215]">
                <div className="text-[9px] text-zinc-400 truncate">
                  {preset.name}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Saved VSCO Recipes */}
      <div className="pt-3 border-t border-white/[0.07] space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[10px] uppercase tracking-[0.16em] text-zinc-400 font-semibold flex items-center gap-1.5">
            <SlidersHorizontal className="w-3 h-3" />
            Saved Recipes
          </span>
          <button
            type="button"
            onClick={() => setShowRecipeInput((s) => !s)}
            className="text-[10px] text-[#e5a95e] hover:text-amber-300 flex items-center gap-1 font-medium cursor-pointer"
          >
            <BookmarkPlus className="w-3 h-3" />
            Save Current
          </button>
        </div>

        {showRecipeInput && (
          <form onSubmit={handleCreateRecipe} className="flex gap-1.5">
            <input
              type="text"
              value={recipeName}
              onChange={(e) => setRecipeName(e.target.value)}
              placeholder="Recipe name (e.g. Golden A6)"
              autoFocus
              className="flex-1 bg-[#0b0b0d] border border-white/15 rounded-md px-2 py-1 text-[11px] text-white outline-none"
            />
            <button
              type="submit"
              className="px-2.5 py-1 rounded-md bg-white text-black text-[11px] font-semibold hover:bg-zinc-200 cursor-pointer"
            >
              Save
            </button>
          </form>
        )}

        {recipes.length === 0 ? (
          <p className="text-[10px] text-zinc-600">
            Save your favorite preset + curve + HSL combo as a reusable VSCO Recipe.
          </p>
        ) : (
          <div className="space-y-1">
            {recipes.map((r) => (
              <div
                key={r.id}
                className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-white/[0.03] border border-white/[0.06] hover:border-white/15 transition-colors"
              >
                <button
                  type="button"
                  onClick={() => onApplyRecipe(r)}
                  className="text-left flex-1 min-w-0 cursor-pointer"
                >
                  <div className="text-[11px] font-medium text-zinc-200 truncate">
                    {r.name}
                  </div>
                  <div className="text-[9px] font-mono text-zinc-500">
                    {r.state.presetId
                      ? `${VSCO_PRESET_MAP.get(r.state.presetId)?.code ?? ''} · ${r.state.presetStrength.toFixed(1)}`
                      : 'Custom Edit'}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteRecipe(r.id)}
                  className="p-1 text-zinc-500 hover:text-red-400 cursor-pointer"
                  title="Delete recipe"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
