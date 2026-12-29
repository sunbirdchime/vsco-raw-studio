import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Aperture,
  Check,
  Columns2,
  Copy,
  ClipboardPaste,
  Crop,
  Download,
  Eye,
  Film,
  FlipHorizontal2,
  FlipVertical2,
  Image as ImageIcon,
  Layers,
  Loader2,
  Palette,
  Redo2,
  RotateCcw,
  RotateCw,
  Sliders,
  Sparkles,
  Sun,
  Undo2,
  Upload,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  AspectRatioKey,
  BorderStyle,
  createDefaultEditState,
  EditState,
  LoadedPhoto,
  SavedRecipe,
} from './types/editor';
import { VSCO_PRESETS, VSCO_PRESET_MAP } from './data/vscoPresets';
import { SAMPLE_PHOTOS } from './data/samplePhotos';
import {
  generatePresetThumbnails,
  HistogramData,
  WebGLPhotoEngine,
} from './engine/webglEngine';
import {
  ACCEPTED_FILE_TYPES,
  decodeImageFile,
  loadImageFromUrl,
} from './engine/imageDecoder';
import { StudioSlider } from './components/StudioSlider';
import { HistogramView } from './components/HistogramView';
import { ToneCurveEditor } from './components/ToneCurveEditor';
import { PresetBrowser } from './components/PresetBrowser';
import { HSLSplitTonePanel } from './components/HSLSplitTonePanel';
import { ExportModal } from './components/ExportModal';

type InspectorTab = 'presets' | 'light' | 'color' | 'film' | 'crop';

const FAVORITES_KEY = 'vsco_raw_favorites_v1';
const RECIPES_KEY = 'vsco_raw_recipes_v1';

const ASPECT_RATIOS: { key: AspectRatioKey; label: string; ratio: number | null }[] = [
  { key: 'original', label: 'Original', ratio: null },
  { key: '1:1', label: '1:1', ratio: 1 },
  { key: '4:5', label: '4:5', ratio: 4 / 5 },
  { key: '3:4', label: '3:4', ratio: 3 / 4 },
  { key: '2:3', label: '2:3', ratio: 2 / 3 },
  { key: '16:9', label: '16:9', ratio: 16 / 9 },
  { key: '9:16', label: '9:16', ratio: 9 / 16 },
];

const BORDER_OPTIONS: { key: BorderStyle; label: string; swatch: string }[] = [
  { key: 'none', label: 'None', swatch: 'transparent' },
  { key: 'white', label: 'White', swatch: '#fafafa' },
  { key: 'cream', label: 'Cream', swatch: '#f3ede2' },
  { key: 'black', label: 'Black', swatch: '#0b0b0c' },
  { key: 'polaroid', label: 'Instant', swatch: '#f5f5f5' },
];

function computeAspectCrop(
  srcW: number,
  srcH: number,
  rotate90: number,
  aspectKey: AspectRatioKey
) {
  const swapped = Math.abs(rotate90) % 180 === 90;
  const baseW = swapped ? srcH : srcW;
  const baseH = swapped ? srcW : srcH;
  const curRatio = baseW / Math.max(1, baseH);
  const found = ASPECT_RATIOS.find((a) => a.key === aspectKey);
  if (!found || !found.ratio) {
    return { x: 0, y: 0, width: 1, height: 1 };
  }
  const targetRatio = found.ratio;
  if (curRatio > targetRatio) {
    const newW = targetRatio / curRatio;
    return { x: (1 - newW) / 2, y: 0, width: newW, height: 1 };
  } else {
    const newH = curRatio / targetRatio;
    return { x: 0, y: (1 - newH) / 2, width: 1, height: newH };
  }
}

export default function App() {
  const [photo, setPhoto] = useState<LoadedPhoto | null>(null);
  const [activeSampleId, setActiveSampleId] = useState<string>('portrait');
  const [loadingMsg, setLoadingMsg] = useState<string | null>('Loading darkroom...');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const [state, setState] = useState<EditState>(() => ({
    ...createDefaultEditState(),
    presetId: 'a6',
    presetStrength: 10.5,
  }));
  const [history, setHistory] = useState<EditState[]>([]);
  const [future, setFuture] = useState<EditState[]>([]);
  const [clipboardEdit, setClipboardEdit] = useState<Omit<EditState, 'crop'> | null>(null);

  const [activeTab, setActiveTab] = useState<InspectorTab>('presets');
  const [thumbnails, setThumbnails] = useState<Record<string, string>>({});
  const [histogram, setHistogram] = useState<HistogramData | null>(null);

  const [compareMode, setCompareMode] = useState<'none' | 'split' | 'hold'>('none');
  const [splitPos, setSplitPos] = useState(0.5);
  const [isDraggingSplit, setIsDraggingSplit] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const [showFilmstrip, setShowFilmstrip] = useState(true);

  const [favorites, setFavorites] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(FAVORITES_KEY);
      return raw ? JSON.parse(raw) : ['a6', 'a4', 'hb2', 'kp4', 'm5', 'c1', 'b5'];
    } catch {
      return ['a6', 'a4', 'hb2', 'kp4', 'm5', 'c1', 'b5'];
    }
  });

  const [recipes, setRecipes] = useState<SavedRecipe[]>(() => {
    try {
      const raw = localStorage.getItem(RECIPES_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<WebGLPhotoEngine | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const viewportBoxRef = useRef<HTMLDivElement | null>(null);
  const stateRef = useRef<EditState>(state);
  stateRef.current = state;

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.clearTimeout((showToast as any)._t);
    (showToast as any)._t = window.setTimeout(() => setToastMsg(null), 2600);
  }, []);

  // Initialize WebGL2 photo engine once
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      const engine = new WebGLPhotoEngine(canvas);
      engineRef.current = engine;
      return () => {
        engine.destroy();
        engineRef.current = null;
      };
    } catch (err: any) {
      setErrorMsg(err?.message || 'WebGL2 failed to initialize.');
    }
  }, []);

  // Load initial sample photo
  const loadSample = useCallback(async (sampleId: string) => {
    const sample = SAMPLE_PHOTOS.find((s) => s.id === sampleId) ?? SAMPLE_PHOTOS[0];
    setLoadingMsg(`Loading ${sample.label}...`);
    setErrorMsg(null);
    try {
      const loaded = await loadImageFromUrl(sample.url, {
        fileName: sample.fileName,
        format: sample.format,
        camera: sample.camera,
        lens: sample.lens,
        iso: sample.iso,
        aperture: sample.aperture,
        shutter: sample.shutter,
        focalLength: sample.focalLength,
      });
      setActiveSampleId(sample.id);
      setPhoto(loaded);
      const nextState: EditState = {
        ...createDefaultEditState(),
        presetId: sample.recommendedPreset,
        presetStrength: 10.5,
      };
      setState(nextState);
      setHistory([]);
      setFuture([]);
      setZoom(1);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to load sample photo.');
    } finally {
      setLoadingMsg(null);
    }
  }, []);

  useEffect(() => {
    loadSample('portrait');
  }, [loadSample]);

  // Upload image to WebGL engine + generate all 36 live VSCO thumbnails when photo changes
  useEffect(() => {
    if (!photo || !engineRef.current) return;
    engineRef.current.setImage(photo.source);

    const timer = window.setTimeout(() => {
      try {
        const ids: (string | null)[] = [null, ...VSCO_PRESETS.map((p) => p.id)];
        const thumbs = generatePresetThumbnails(
          photo.source,
          ids,
          createDefaultEditState()
        );
        setThumbnails(thumbs);
      } catch (err) {
        console.error('Thumbnail generation failed:', err);
      }
    }, 30);

    return () => window.clearTimeout(timer);
  }, [photo]);

  // Render live WebGL canvas whenever state or comparison changes
  useEffect(() => {
    if (!photo || !engineRef.current) return;
    const raf = requestAnimationFrame(() => {
      const engine = engineRef.current;
      if (!engine) return;
      engine.render(state, {
        maxDim: 1800,
        showOriginal: compareMode === 'hold',
        compareSplit: compareMode === 'split' ? splitPos : -1,
      });
      setHistogram(engine.computeHistogram());
    });
    return () => cancelAnimationFrame(raf);
  }, [photo, state, compareMode, splitPos]);

  // Push edit state with undo history support
  const commitHistory = useCallback((prev: EditState) => {
    setHistory((h) => [...h.slice(-39), prev]);
    setFuture([]);
  }, []);

  const updateState = useCallback(
    (patch: Partial<EditState>, commit = false) => {
      setState((prev) => {
        if (commit) {
          setHistory((h) => [...h.slice(-39), prev]);
          setFuture([]);
        }
        return { ...prev, ...patch };
      });
    },
    []
  );

  const handleSelectPreset = useCallback(
    (id: string | null) => {
      commitHistory(stateRef.current);
      setState((prev) => ({
        ...prev,
        presetId: id,
        presetStrength: id === prev.presetId ? prev.presetStrength : 12,
        presetCharacter: 0,
        presetWarmth: 0,
      }));
    },
    [commitHistory]
  );

  const handleUndo = useCallback(() => {
    setHistory((h) => {
      if (h.length === 0) return h;
      const previous = h[h.length - 1];
      setFuture((f) => [stateRef.current, ...f.slice(0, 39)]);
      setState(previous);
      return h.slice(0, -1);
    });
  }, []);

  const handleRedo = useCallback(() => {
    setFuture((f) => {
      if (f.length === 0) return f;
      const next = f[0];
      setHistory((h) => [...h.slice(-39), stateRef.current]);
      setState(next);
      return f.slice(1);
    });
  }, []);

  const handleResetAll = useCallback(() => {
    commitHistory(stateRef.current);
    setState(createDefaultEditState());
    setZoom(1);
    showToast('All adjustments reset');
  }, [commitHistory, showToast]);

  // Keyboard shortcuts: Cmd+Z, Cmd+Shift+Z, Hold '\' to compare original
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        document.activeElement?.tagName === 'INPUT' ||
        document.activeElement?.tagName === 'TEXTAREA'
      ) {
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if (e.key === '\\') {
        setCompareMode('hold');
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === '\\') {
        setCompareMode((m) => (m === 'hold' ? 'none' : m));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [handleUndo, handleRedo]);

  // Handle file upload (JPEG, PNG, WebP, HEIC, HEIF, DNG, TIFF, RAW)
  const handleFileUpload = useCallback(
    async (file: File) => {
      setErrorMsg(null);
      const ext = file.name.split('.').pop()?.toUpperCase() ?? 'IMAGE';
      setLoadingMsg(`Decoding ${ext} (${(file.size / 1024 / 1024).toFixed(1)} MB)...`);
      try {
        const loaded = await decodeImageFile(file);
        setActiveSampleId('');
        setPhoto(loaded);
        setState((prev) => ({
          ...createDefaultEditState(),
          presetId: prev.presetId,
          presetStrength: prev.presetStrength,
        }));
        setHistory([]);
        setFuture([]);
        setZoom(1);
        showToast(
          loaded.metadata.decodeNote ||
            `Loaded ${loaded.metadata.format} · ${loaded.metadata.width}×${loaded.metadata.height}`
        );
      } catch (err: any) {
        setErrorMsg(err?.message || 'Unable to decode this image file.');
      } finally {
        setLoadingMsg(null);
      }
    },
    [showToast]
  );

  // Favorites & Recipes persistence
  const toggleFavorite = useCallback((id: string) => {
    setFavorites((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [id, ...prev];
      try {
        localStorage.setItem(FAVORITES_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  }, []);

  const saveRecipe = useCallback(
    (name: string) => {
      const { crop: _crop, ...rest } = stateRef.current;
      const recipe: SavedRecipe = {
        id: `rec-${Date.now()}`,
        name,
        createdAt: Date.now(),
        state: structuredClone(rest),
      };
      setRecipes((prev) => {
        const next = [recipe, ...prev];
        try {
          localStorage.setItem(RECIPES_KEY, JSON.stringify(next));
        } catch {}
        return next;
      });
      showToast(`Saved recipe "${name}"`);
    },
    [showToast]
  );

  const applyRecipe = useCallback(
    (recipe: SavedRecipe) => {
      commitHistory(stateRef.current);
      setState((prev) => ({
        ...structuredClone(recipe.state),
        crop: prev.crop,
      }));
      showToast(`Applied recipe "${recipe.name}"`);
    },
    [commitHistory, showToast]
  );

  const deleteRecipe = useCallback((id: string) => {
    setRecipes((prev) => {
      const next = prev.filter((r) => r.id !== id);
      try {
        localStorage.setItem(RECIPES_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  }, []);

  const handleCopyEdits = () => {
    const { crop: _c, ...rest } = state;
    setClipboardEdit(structuredClone(rest));
    showToast('Copied edit recipe to clipboard');
  };

  const handlePasteEdits = () => {
    if (!clipboardEdit) return;
    commitHistory(state);
    setState((prev) => ({
      ...structuredClone(clipboardEdit),
      crop: prev.crop,
    }));
    showToast('Pasted edit recipe');
  };

  // Full-resolution WebGL export
  const handleExport = async (opts: {
    format: 'image/jpeg' | 'image/png' | 'image/webp';
    quality: number;
    maxDim?: number;
    border: BorderStyle;
    fileName: string;
  }) => {
    const engine = engineRef.current;
    if (!engine) return;
    const blob = await engine.exportImage(
      state,
      opts.format,
      opts.quality,
      opts.maxDim,
      opts.border
    );
    // Restore live viewport resolution immediately
    engine.render(state, {
      maxDim: 1800,
      showOriginal: compareMode === 'hold',
      compareSplit: compareMode === 'split' ? splitPos : -1,
    });

    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = opts.fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast(`Exported ${opts.fileName}`);
  };

  // Crop helper
  const updateCropAspect = (aspect: AspectRatioKey) => {
    if (!photo) return;
    commitHistory(state);
    const rect = computeAspectCrop(
      photo.metadata.width,
      photo.metadata.height,
      state.crop.rotate90,
      aspect
    );
    setState((prev) => ({
      ...prev,
      crop: {
        ...prev.crop,
        aspect,
        ...rect,
      },
    }));
  };

  const activePreset = state.presetId ? VSCO_PRESET_MAP.get(state.presetId) : null;

  // Border frame visual wrapper classes on viewport canvas
  const borderFrameStyle = useMemo(() => {
    if (state.border === 'none') return {};
    const bg =
      state.border === 'black'
        ? '#0b0b0c'
        : state.border === 'cream'
        ? '#f3ede2'
        : '#fafafa';
    return {
      backgroundColor: bg,
      padding: state.border === 'polaroid' ? '18px 18px 56px 18px' : '18px',
      boxShadow: '0 24px 70px rgba(0,0,0,0.65)',
    };
  }, [state.border]);

  return (
    <div
      className="h-screen w-screen flex flex-col bg-[#09090b] text-[#f4f4f2] overflow-hidden"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDraggingFile(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDraggingFile(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setIsDraggingFile(false);
        const file = e.dataTransfer.files?.[0];
        if (file) handleFileUpload(file);
      }}
    >
      {/* Hidden File Input */}
      <input
        ref={fileInputRef}
        type="file"
        accept={ACCEPTED_FILE_TYPES}
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) handleFileUpload(file);
          e.target.value = '';
        }}
      />

      {/* ==================== TOP STUDIO HEADER ==================== */}
      <header className="h-12 shrink-0 px-3.5 bg-[#101013] border-b border-white/[0.08] flex items-center justify-between gap-3 z-20">
        {/* Left: Brand + Upload + Samples */}
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex items-center gap-2 shrink-0">
            <div className="w-7 h-7 rounded-full border border-white/25 flex items-center justify-center bg-gradient-to-br from-white/10 to-transparent">
              <Aperture className="w-4 h-4 text-[#e5a95e]" />
            </div>
            <div className="leading-none">
              <span className="text-xs font-bold tracking-[0.22em] text-white uppercase">
                VSCO·RAW
              </span>
              <span className="block text-[9px] tracking-[0.16em] text-zinc-500 uppercase mt-0.5">
                Film & RAW Studio
              </span>
            </div>
          </div>

          <div className="h-5 w-[1px] bg-white/[0.08] hidden sm:block" />

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="px-2.5 py-1.5 rounded-lg bg-white/[0.07] hover:bg-white/[0.14] border border-white/[0.1] text-xs font-medium text-white flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
            title="Upload JPEG, PNG, WebP, HEIC, HEIF, DNG, TIFF, or Camera RAW"
          >
            <Upload className="w-3.5 h-3.5 text-[#e5a95e]" />
            <span>Open Photo</span>
            <span className="hidden xl:inline text-[9px] font-mono text-zinc-400 bg-black/40 px-1.5 py-0.5 rounded">
              JPG·HEIC·HEIF·DNG
            </span>
          </button>

          {/* Sample Switcher */}
          <div className="hidden lg:flex items-center gap-1 bg-black/35 p-0.5 rounded-lg border border-white/[0.06] shrink-0">
            {SAMPLE_PHOTOS.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => loadSample(s.id)}
                className={`px-2 py-1 rounded-md text-[10px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  activeSampleId === s.id
                    ? 'bg-white/14 text-white'
                    : 'text-zinc-500 hover:text-zinc-200'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>

        {/* Center: Active File & EXIF HUD */}
        {photo && (
          <div className="hidden md:flex items-center gap-2 px-3 py-1 rounded-full bg-black/40 border border-white/[0.06] text-[10px] font-mono text-zinc-400 min-w-0 truncate">
            <span
              className={`px-1.5 py-0.5 rounded text-[9px] font-bold tracking-wider ${
                photo.metadata.isRaw || photo.metadata.format === 'DNG'
                  ? 'bg-[#e5a95e]/20 text-[#e5a95e]'
                  : photo.metadata.format === 'HEIC' || photo.metadata.format === 'HEIF'
                  ? 'bg-sky-500/20 text-sky-300'
                  : 'bg-white/10 text-zinc-200'
              }`}
            >
              {photo.metadata.format}
            </span>
            <span className="text-zinc-200 truncate max-w-[140px]">
              {photo.metadata.fileName}
            </span>
            <span className="text-zinc-600">·</span>
            <span>
              {photo.metadata.width}×{photo.metadata.height}
            </span>
            {photo.metadata.camera && (
              <>
                <span className="text-zinc-600 hidden xl:inline">·</span>
                <span className="hidden xl:inline text-zinc-400 truncate max-w-[140px]">
                  {photo.metadata.camera}
                </span>
              </>
            )}
            {(photo.metadata.aperture || photo.metadata.iso) && (
              <>
                <span className="text-zinc-600 hidden 2xl:inline">·</span>
                <span className="hidden 2xl:inline text-zinc-500">
                  {[
                    photo.metadata.focalLength,
                    photo.metadata.aperture,
                    photo.metadata.shutter,
                    photo.metadata.iso ? `ISO ${photo.metadata.iso}` : null,
                  ]
                    .filter(Boolean)
                    .join(' ')}
                </span>
              </>
            )}
          </div>
        )}

        {/* Right: History, Compare, Copy/Paste, Reset, Export */}
        <div className="flex items-center gap-1.5 shrink-0">
          <div className="flex items-center bg-black/35 rounded-lg border border-white/[0.06] p-0.5">
            <button
              type="button"
              onClick={handleUndo}
              disabled={history.length === 0}
              title="Undo (⌘Z)"
              className="p-1.5 rounded-md text-zinc-300 hover:bg-white/[0.08] disabled:opacity-25 cursor-pointer"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleRedo}
              disabled={future.length === 0}
              title="Redo (⌘⇧Z)"
              className="p-1.5 rounded-md text-zinc-300 hover:bg-white/[0.08] disabled:opacity-25 cursor-pointer"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex items-center bg-black/35 rounded-lg border border-white/[0.06] p-0.5">
            <button
              type="button"
              onClick={() =>
                setCompareMode((m) => (m === 'split' ? 'none' : 'split'))
              }
              title="Split-Screen Before / After"
              className={`px-2 py-1 rounded-md text-[11px] font-medium flex items-center gap-1 transition-colors cursor-pointer ${
                compareMode === 'split'
                  ? 'bg-[#e5a95e] text-black font-semibold'
                  : 'text-zinc-300 hover:bg-white/[0.08]'
              }`}
            >
              <Columns2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Split</span>
            </button>
            <button
              type="button"
              onMouseDown={() => setCompareMode('hold')}
              onMouseUp={() => setCompareMode((m) => (m === 'hold' ? 'none' : m))}
              onMouseLeave={() => setCompareMode((m) => (m === 'hold' ? 'none' : m))}
              onTouchStart={() => setCompareMode('hold')}
              onTouchEnd={() => setCompareMode((m) => (m === 'hold' ? 'none' : m))}
              title="Hold to view Original (or hold \ key)"
              className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                compareMode === 'hold'
                  ? 'bg-white text-black'
                  : 'text-zinc-300 hover:bg-white/[0.08]'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="hidden sm:flex items-center bg-black/35 rounded-lg border border-white/[0.06] p-0.5">
            <button
              type="button"
              onClick={handleCopyEdits}
              title="Copy Edit Settings"
              className="p-1.5 rounded-md text-zinc-400 hover:text-white hover:bg-white/[0.08] cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handlePasteEdits}
              disabled={!clipboardEdit}
              title="Paste Edit Settings"
              className="p-1.5 rounded-md text-zinc-400 hover:text-white hover:bg-white/[0.08] disabled:opacity-25 cursor-pointer"
            >
              <ClipboardPaste className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleResetAll}
              title="Reset All Edits"
              className="p-1.5 rounded-md text-zinc-400 hover:text-red-400 hover:bg-white/[0.08] cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            disabled={!photo}
            onClick={() => setShowExportModal(true)}
            className="px-3 py-1.5 rounded-lg bg-white text-black hover:bg-zinc-200 text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-40 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export</span>
          </button>
        </div>
      </header>

      {/* ==================== MAIN STUDIO WORKSPACE ==================== */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* CENTER: Darkroom Viewport + Bottom VSCO Filmstrip */}
        <main className="flex-1 flex flex-col min-w-0 bg-[#08080a] relative">
          {/* Error Banner */}
          {errorMsg && (
            <div className="mx-4 mt-3 px-3.5 py-2 rounded-lg bg-red-500/15 border border-red-500/30 text-xs text-red-200 flex items-center justify-between z-20">
              <span>{errorMsg}</span>
              <button
                type="button"
                onClick={() => setErrorMsg(null)}
                className="text-red-300 hover:text-white font-semibold ml-3 cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Canvas Darkroom Area */}
          <div
            ref={viewportBoxRef}
            className="flex-1 relative flex items-center justify-center p-5 overflow-hidden select-none"
            onPointerMove={(e) => {
              if (!isDraggingSplit || !canvasRef.current) return;
              const rect = canvasRef.current.getBoundingClientRect();
              const next = (e.clientX - rect.left) / Math.max(1, rect.width);
              setSplitPos(Math.max(0.02, Math.min(0.98, next)));
            }}
            onPointerUp={() => setIsDraggingSplit(false)}
          >
            {/* Subtle radial ambient glow behind photo */}
            <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(255,255,255,0.03),transparent_68%)]" />

            {/* Live WebGL Canvas Wrapper */}
            <div
              className="relative flex items-center justify-center transition-transform duration-150"
              style={{
                transform: `scale(${zoom})`,
                maxWidth: '100%',
                maxHeight: '100%',
                ...borderFrameStyle,
              }}
            >
              <canvas
                ref={canvasRef}
                className="block max-w-full max-h-[calc(100vh-195px)] w-auto h-auto shadow-[0_18px_60px_rgba(0,0,0,0.85)] rounded-[2px]"
              />

              {/* Rule of Thirds Crop Grid Overlay when in Crop tab */}
              {activeTab === 'crop' && photo && (
                <div className="pointer-events-none absolute inset-0 border border-white/60">
                  <div className="absolute inset-y-0 left-1/3 w-[1px] bg-white/30" />
                  <div className="absolute inset-y-0 left-2/3 w-[1px] bg-white/30" />
                  <div className="absolute inset-x-0 top-1/3 h-[1px] bg-white/30" />
                  <div className="absolute inset-x-0 top-2/3 h-[1px] bg-white/30" />
                </div>
              )}

              {/* Split-Screen Draggable Divider */}
              {compareMode === 'split' && photo && (
                <div
                  className="absolute inset-y-0 z-10 cursor-ew-resize group"
                  style={{ left: `${splitPos * 100}%` }}
                  onPointerDown={(e) => {
                    e.currentTarget.setPointerCapture(e.pointerId);
                    setIsDraggingSplit(true);
                  }}
                >
                  <div className="w-[2px] h-full bg-white shadow-[0_0_12px_rgba(0,0,0,0.9)] -translate-x-1/2" />
                  <div className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-7 h-7 rounded-full bg-white text-black shadow-xl flex items-center justify-center font-bold text-[10px]">
                    ↔
                  </div>
                </div>
              )}
            </div>

            {/* Floating Active Preset / Compare Badge (top-left of canvas) */}
            {photo && (
              <div className="absolute top-3 left-4 flex items-center gap-2 pointer-events-none">
                {compareMode === 'hold' ? (
                  <span className="px-2.5 py-1 rounded-full bg-black/75 backdrop-blur-md border border-white/15 text-[10px] font-mono uppercase tracking-widest text-zinc-200">
                    Original
                  </span>
                ) : compareMode === 'split' ? (
                  <span className="px-2.5 py-1 rounded-full bg-black/75 backdrop-blur-md border border-white/15 text-[10px] font-mono uppercase tracking-widest text-zinc-200">
                    Original | {activePreset ? `${activePreset.code} (${state.presetStrength.toFixed(1)})` : 'Edited'}
                  </span>
                ) : activePreset ? (
                  <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/70 backdrop-blur-md border border-white/12">
                    <span
                      className="w-2 h-2 rounded-full"
                      style={{ backgroundColor: activePreset.badgeColor }}
                    />
                    <span className="text-[11px] font-bold tracking-wider text-white">
                      {activePreset.code}
                    </span>
                    <span className="text-[10px] font-mono text-zinc-400">
                      {state.presetStrength.toFixed(1)}
                    </span>
                  </div>
                ) : null}
              </div>
            )}

            {/* Floating Zoom & Filmstrip Toggle (bottom-right of canvas) */}
            <div className="absolute bottom-3 right-4 flex items-center gap-1.5 bg-[#121216]/90 backdrop-blur-md border border-white/[0.08] rounded-lg p-1 z-10">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(0.5, +(z - 0.25).toFixed(2)))}
                className="p-1 rounded hover:bg-white/10 text-zinc-400 hover:text-white cursor-pointer"
                title="Zoom Out"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setZoom(1)}
                className="px-1.5 text-[10px] font-mono text-zinc-300 hover:text-white cursor-pointer"
                title="Reset Zoom to Fit"
              >
                {Math.round(zoom * 100)}%
              </button>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(3, +(z + 0.25).toFixed(2)))}
                className="p-1 rounded hover:bg-white/10 text-zinc-400 hover:text-white cursor-pointer"
                title="Zoom In"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <div className="w-[1px] h-3.5 bg-white/10 mx-0.5" />
              <button
                type="button"
                onClick={() => setShowFilmstrip((v) => !v)}
                className={`px-2 py-0.5 rounded text-[10px] font-medium transition-colors cursor-pointer ${
                  showFilmstrip
                    ? 'bg-white/15 text-white'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                Filmstrip
              </button>
            </div>

            {/* Loading Overlay */}
            {loadingMsg && (
              <div className="absolute inset-0 z-30 bg-black/70 backdrop-blur-sm flex flex-col items-center justify-center gap-3">
                <Loader2 className="w-7 h-7 text-[#e5a95e] animate-spin" />
                <span className="text-xs font-mono tracking-wider text-zinc-200">
                  {loadingMsg}
                </span>
              </div>
            )}
          </div>

          {/* BOTTOM VSCO QUICK PRESET FILMSTRIP (Always 1 click away!) */}
          {showFilmstrip && (
            <div className="h-[106px] shrink-0 bg-[#0e0e11] border-t border-white/[0.08] px-3 py-2 flex items-center gap-2 overflow-x-auto">
              {/* Original Tile */}
              <button
                type="button"
                onClick={() => handleSelectPreset(null)}
                className={`shrink-0 w-[68px] rounded-lg overflow-hidden border transition-all cursor-pointer ${
                  state.presetId === null
                    ? 'border-white ring-1 ring-white/50'
                    : 'border-white/[0.08] hover:border-white/25 opacity-80 hover:opacity-100'
                }`}
              >
                <div className="h-[58px] bg-zinc-900 relative overflow-hidden">
                  {thumbnails.original && (
                    <img
                      src={thumbnails.original}
                      alt="Original"
                      className="w-full h-full object-cover"
                    />
                  )}
                </div>
                <div className="py-1 text-center bg-[#151519] text-[10px] font-semibold tracking-wider text-zinc-200">
                  RAW
                </div>
              </button>

              {VSCO_PRESETS.map((preset) => {
                const isActive = state.presetId === preset.id;
                const thumb = thumbnails[preset.id];
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleSelectPreset(preset.id)}
                    title={`${preset.code} — ${preset.name} (${preset.filmStock})`}
                    className={`shrink-0 w-[68px] rounded-lg overflow-hidden border transition-all cursor-pointer ${
                      isActive
                        ? 'border-white ring-1 ring-white/60 -translate-y-0.5'
                        : 'border-white/[0.08] hover:border-white/25 opacity-85 hover:opacity-100'
                    }`}
                  >
                    <div className="h-[58px] bg-zinc-900 relative overflow-hidden">
                      {thumb ? (
                        <img
                          src={thumb}
                          alt={preset.code}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full bg-zinc-800 animate-pulse" />
                      )}
                    </div>
                    <div
                      className="py-1 text-center text-[10px] font-bold tracking-wider transition-colors"
                      style={{
                        backgroundColor: isActive ? preset.badgeColor : '#151519',
                        color: isActive ? '#09090b' : '#f4f4f2',
                      }}
                    >
                      {preset.code}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </main>

        {/* ==================== RIGHT PRECISION INSPECTOR ==================== */}
        <aside className="w-[336px] shrink-0 bg-[#111114] border-l border-white/[0.08] flex flex-col min-h-0">
          {/* Top Live RGB Histogram */}
          <div className="p-3 pb-2 shrink-0">
            <HistogramView data={histogram} height={60} />
          </div>

          {/* Inspector Tool Tabs */}
          <nav className="px-3 pb-2 shrink-0">
            <div className="grid grid-cols-5 gap-1 p-1 rounded-xl bg-[#0a0a0c] border border-white/[0.06]">
              {[
                { id: 'presets' as const, label: 'VSCO', icon: Sparkles },
                { id: 'light' as const, label: 'Light', icon: Sun },
                { id: 'color' as const, label: 'Color', icon: Palette },
                { id: 'film' as const, label: 'Film', icon: Film },
                { id: 'crop' as const, label: 'Crop', icon: Crop },
              ].map((t) => {
                const Icon = t.icon;
                const active = activeTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setActiveTab(t.id)}
                    className={`py-1.5 rounded-lg flex flex-col items-center justify-center gap-0.5 transition-all cursor-pointer ${
                      active
                        ? 'bg-white text-black font-semibold shadow-sm'
                        : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.05]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span className="text-[9px] uppercase tracking-wider">
                      {t.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </nav>

          {/* Scrollable Tool Content */}
          <div className="flex-1 overflow-y-auto px-3.5 pb-6 pt-1 space-y-4">
            {/* 1. VSCO PRESETS TAB */}
            {activeTab === 'presets' && (
              <PresetBrowser
                state={state}
                thumbnails={thumbnails}
                favorites={favorites}
                recipes={recipes}
                onToggleFavorite={toggleFavorite}
                onSelectPreset={handleSelectPreset}
                onUpdateState={updateState}
                onSaveRecipe={saveRecipe}
                onApplyRecipe={applyRecipe}
                onDeleteRecipe={deleteRecipe}
              />
            )}

            {/* 2. LIGHT & TONE CURVE TAB */}
            {activeTab === 'light' && (
              <div className="space-y-4">
                <div className="space-y-0.5">
                  <div className="text-[10px] uppercase tracking-[0.16em] text-zinc-400 font-semibold mb-1.5 flex items-center gap-1.5">
                    <Sliders className="w-3 h-3" />
                    RAW Tone & Exposure
                  </div>
                  <StudioSlider
                    label="Exposure"
                    value={state.exposure}
                    min={-4}
                    max={4}
                    step={0.05}
                    defaultValue={0}
                    formatValue={(v) => `${v > 0 ? '+' : ''}${v.toFixed(2)} EV`}
                    onChange={(v) => updateState({ exposure: v })}
                    onCommit={() => updateState({}, true)}
                  />
                  <StudioSlider
                    label="Contrast"
                    value={state.contrast}
                    min={-100}
                    max={100}
                    onChange={(v) => updateState({ contrast: v })}
                    onCommit={() => updateState({}, true)}
                  />
                  <StudioSlider
                    label="Highlights"
                    value={state.highlights}
                    min={-100}
                    max={100}
                    onChange={(v) => updateState({ highlights: v })}
                    onCommit={() => updateState({}, true)}
                  />
                  <StudioSlider
                    label="Shadows"
                    value={state.shadows}
                    min={-100}
                    max={100}
                    onChange={(v) => updateState({ shadows: v })}
                    onCommit={() => updateState({}, true)}
                  />
                  <StudioSlider
                    label="Whites"
                    value={state.whites}
                    min={-100}
                    max={100}
                    onChange={(v) => updateState({ whites: v })}
                    onCommit={() => updateState({}, true)}
                  />
                  <StudioSlider
                    label="Blacks"
                    value={state.blacks}
                    min={-100}
                    max={100}
                    onChange={(v) => updateState({ blacks: v })}
                    onCommit={() => updateState({}, true)}
                  />
                </div>

                <div className="pt-3 border-t border-white/[0.07]">
                  <div className="text-[10px] uppercase tracking-[0.16em] text-zinc-400 font-semibold mb-2">
                    Tone Curve (RGB / Channels)
                  </div>
                  <ToneCurveEditor
                    curves={state.curves}
                    histogram={histogram}
                    onChange={(curves) => updateState({ curves })}
                    onCommit={() => updateState({}, true)}
                  />
                </div>
              </div>
            )}

            {/* 3. COLOR, VIBRANCE, SKIN TONE, 8-CH HSL & SPLIT TONING TAB */}
            {activeTab === 'color' && (
              <div className="space-y-4">
                <div className="space-y-0.5">
                  <div className="text-[10px] uppercase tracking-[0.16em] text-zinc-400 font-semibold mb-1.5">
                    White Balance & Color
                  </div>
                  <StudioSlider
                    label="Temperature"
                    value={state.temperature}
                    min={-100}
                    max={100}
                    trackGradient="linear-gradient(to right, #3b82f6, #7a7a7e, #f59e0b)"
                    onChange={(v) => updateState({ temperature: v })}
                    onCommit={() => updateState({}, true)}
                  />
                  <StudioSlider
                    label="Tint"
                    value={state.tint}
                    min={-100}
                    max={100}
                    trackGradient="linear-gradient(to right, #22c55e, #7a7a7e, #ec4899)"
                    onChange={(v) => updateState({ tint: v })}
                    onCommit={() => updateState({}, true)}
                  />
                  <StudioSlider
                    label="Vibrance"
                    value={state.vibrance}
                    min={-100}
                    max={100}
                    onChange={(v) => updateState({ vibrance: v })}
                    onCommit={() => updateState({}, true)}
                  />
                  <StudioSlider
                    label="Saturation"
                    value={state.saturation}
                    min={-100}
                    max={100}
                    onChange={(v) => updateState({ saturation: v })}
                    onCommit={() => updateState({}, true)}
                  />
                  <StudioSlider
                    label="VSCO Skin Tone"
                    value={state.skinTone}
                    min={-6}
                    max={6}
                    step={0.1}
                    formatValue={(v) => `${v > 0 ? '+' : ''}${v.toFixed(1)}`}
                    trackGradient="linear-gradient(to right, #d9668c, #c99476, #d9b45b)"
                    onChange={(v) => updateState({ skinTone: v })}
                    onCommit={() => updateState({}, true)}
                  />
                </div>

                <div className="pt-3 border-t border-white/[0.07]">
                  <HSLSplitTonePanel
                    hsl={state.hsl}
                    splitTone={state.splitTone}
                    onChangeHSL={(hsl, commit) => updateState({ hsl }, commit)}
                    onChangeSplitTone={(splitTone, commit) =>
                      updateState({ splitTone }, commit)
                    }
                  />
                </div>
              </div>
            )}

            {/* 4. DETAIL, FILM GRAIN, HALATION, FADE, VIGNETTE & BORDERS TAB */}
            {activeTab === 'film' && (
              <div className="space-y-4">
                <div className="space-y-0.5">
                  <div className="text-[10px] uppercase tracking-[0.16em] text-zinc-400 font-semibold mb-1.5 flex items-center gap-1.5">
                    <Layers className="w-3 h-3" />
                    Presence & Detail
                  </div>
                  <StudioSlider
                    label="Clarity"
                    value={state.clarity}
                    min={-100}
                    max={100}
                    onChange={(v) => updateState({ clarity: v })}
                    onCommit={() => updateState({}, true)}
                  />
                  <StudioSlider
                    label="Dehaze"
                    value={state.dehaze}
                    min={-100}
                    max={100}
                    onChange={(v) => updateState({ dehaze: v })}
                    onCommit={() => updateState({}, true)}
                  />
                  <StudioSlider
                    label="Sharpen"
                    value={state.sharpen}
                    min={0}
                    max={100}
                    onChange={(v) => updateState({ sharpen: v })}
                    onCommit={() => updateState({}, true)}
                  />
                </div>

                <div className="pt-3 border-t border-white/[0.07] space-y-0.5">
                  <div className="text-[10px] uppercase tracking-[0.16em] text-zinc-400 font-semibold mb-1.5">
                    Analog Emulsion & Grain
                  </div>
                  <StudioSlider
                    label="Fade"
                    value={state.fade}
                    min={0}
                    max={100}
                    onChange={(v) => updateState({ fade: v })}
                    onCommit={() => updateState({}, true)}
                  />
                  <StudioSlider
                    label="Grain Amount"
                    value={state.grainAmount}
                    min={0}
                    max={100}
                    onChange={(v) => updateState({ grainAmount: v })}
                    onCommit={() => updateState({}, true)}
                  />
                  <StudioSlider
                    label="Grain Size"
                    value={state.grainSize}
                    min={0}
                    max={100}
                    defaultValue={35}
                    onChange={(v) => updateState({ grainSize: v })}
                    onCommit={() => updateState({}, true)}
                  />
                  <StudioSlider
                    label="Grain Roughness"
                    value={state.grainRoughness}
                    min={0}
                    max={100}
                    defaultValue={45}
                    onChange={(v) => updateState({ grainRoughness: v })}
                    onCommit={() => updateState({}, true)}
                  />
                  <StudioSlider
                    label="35mm Halation"
                    value={state.halation}
                    min={0}
                    max={100}
                    accentColor="#ef4444"
                    onChange={(v) => updateState({ halation: v })}
                    onCommit={() => updateState({}, true)}
                  />
                </div>

                <div className="pt-3 border-t border-white/[0.07] space-y-0.5">
                  <div className="text-[10px] uppercase tracking-[0.16em] text-zinc-400 font-semibold mb-1.5">
                    Lens Vignette
                  </div>
                  <StudioSlider
                    label="Amount"
                    value={state.vignetteAmount}
                    min={-100}
                    max={100}
                    onChange={(v) => updateState({ vignetteAmount: v })}
                    onCommit={() => updateState({}, true)}
                  />
                  <StudioSlider
                    label="Midpoint"
                    value={state.vignetteMidpoint}
                    min={0}
                    max={100}
                    defaultValue={50}
                    onChange={(v) => updateState({ vignetteMidpoint: v })}
                    onCommit={() => updateState({}, true)}
                  />
                  <StudioSlider
                    label="Feather"
                    value={state.vignetteFeather}
                    min={0}
                    max={100}
                    defaultValue={65}
                    onChange={(v) => updateState({ vignetteFeather: v })}
                    onCommit={() => updateState({}, true)}
                  />
                </div>

                <div className="pt-3 border-t border-white/[0.07] space-y-2">
                  <div className="text-[10px] uppercase tracking-[0.16em] text-zinc-400 font-semibold">
                    VSCO Gallery Frame
                  </div>
                  <div className="grid grid-cols-5 gap-1.5">
                    {BORDER_OPTIONS.map((b) => (
                      <button
                        key={b.key}
                        type="button"
                        onClick={() => updateState({ border: b.key }, true)}
                        className={`py-1.5 px-1 rounded-lg border text-[10px] flex flex-col items-center gap-1 transition-all cursor-pointer ${
                          state.border === b.key
                            ? 'bg-white/12 border-white text-white font-semibold'
                            : 'bg-[#0b0b0d] border-white/[0.08] text-zinc-400 hover:border-white/20'
                        }`}
                      >
                        <span
                          className="w-3.5 h-3.5 rounded-sm border border-white/25"
                          style={{ backgroundColor: b.swatch }}
                        />
                        {b.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* 5. CROP, ASPECT RATIO & GEOMETRY TAB */}
            {activeTab === 'crop' && (
              <div className="space-y-4">
                <div className="space-y-2">
                  <div className="text-[10px] uppercase tracking-[0.16em] text-zinc-400 font-semibold">
                    Aspect Ratio
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {ASPECT_RATIOS.map((ar) => (
                      <button
                        key={ar.key}
                        type="button"
                        onClick={() => updateCropAspect(ar.key)}
                        className={`py-2 rounded-lg border text-[11px] font-medium transition-all cursor-pointer ${
                          state.crop.aspect === ar.key
                            ? 'bg-white text-black border-white font-semibold'
                            : 'bg-[#0b0b0d] border-white/[0.08] text-zinc-300 hover:border-white/25'
                        }`}
                      >
                        {ar.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="pt-3 border-t border-white/[0.07] space-y-2.5">
                  <div className="text-[10px] uppercase tracking-[0.16em] text-zinc-400 font-semibold">
                    Orientation & Straighten
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        updateState(
                          {
                            crop: {
                              ...state.crop,
                              rotate90: (state.crop.rotate90 + 270) % 360,
                            },
                          },
                          true
                        )
                      }
                      className="py-2 rounded-lg bg-[#0b0b0d] border border-white/[0.08] hover:border-white/25 flex flex-col items-center gap-1 text-[10px] text-zinc-300 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      -90°
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateState(
                          {
                            crop: {
                              ...state.crop,
                              rotate90: (state.crop.rotate90 + 90) % 360,
                            },
                          },
                          true
                        )
                      }
                      className="py-2 rounded-lg bg-[#0b0b0d] border border-white/[0.08] hover:border-white/25 flex flex-col items-center gap-1 text-[10px] text-zinc-300 cursor-pointer"
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                      +90°
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateState(
                          {
                            crop: { ...state.crop, flipH: !state.crop.flipH },
                          },
                          true
                        )
                      }
                      className={`py-2 rounded-lg border flex flex-col items-center gap-1 text-[10px] cursor-pointer ${
                        state.crop.flipH
                          ? 'bg-white/15 border-white text-white'
                          : 'bg-[#0b0b0d] border-white/[0.08] text-zinc-300 hover:border-white/25'
                      }`}
                    >
                      <FlipHorizontal2 className="w-3.5 h-3.5" />
                      Flip H
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateState(
                          {
                            crop: { ...state.crop, flipV: !state.crop.flipV },
                          },
                          true
                        )
                      }
                      className={`py-2 rounded-lg border flex flex-col items-center gap-1 text-[10px] cursor-pointer ${
                        state.crop.flipV
                          ? 'bg-white/15 border-white text-white'
                          : 'bg-[#0b0b0d] border-white/[0.08] text-zinc-300 hover:border-white/25'
                      }`}
                    >
                      <FlipVertical2 className="w-3.5 h-3.5" />
                      Flip V
                    </button>
                  </div>

                  <StudioSlider
                    label="Straighten"
                    value={state.crop.straighten}
                    min={-45}
                    max={45}
                    step={0.5}
                    formatValue={(v) => `${v > 0 ? '+' : ''}${v.toFixed(1)}°`}
                    onChange={(v) =>
                      updateState({ crop: { ...state.crop, straighten: v } })
                    }
                    onCommit={() => updateState({}, true)}
                  />

                  <button
                    type="button"
                    onClick={() =>
                      updateState(
                        {
                          crop: {
                            aspect: 'original',
                            rotate90: 0,
                            straighten: 0,
                            flipH: false,
                            flipV: false,
                            x: 0,
                            y: 0,
                            width: 1,
                            height: 1,
                          },
                        },
                        true
                      )
                    }
                    className="w-full py-2 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-[11px] font-medium text-zinc-300 cursor-pointer"
                  >
                    Reset Crop & Transform
                  </button>
                </div>

                {/* File Metadata Card */}
                {photo && (
                  <div className="pt-3 border-t border-white/[0.07] space-y-1.5">
                    <div className="text-[10px] uppercase tracking-[0.16em] text-zinc-400 font-semibold flex items-center gap-1.5">
                      <ImageIcon className="w-3 h-3" />
                      File & RAW Telemetry
                    </div>
                    <div className="rounded-lg bg-[#0b0b0d] border border-white/[0.06] p-2.5 space-y-1 text-[11px] font-mono">
                      <div className="flex justify-between">
                        <span className="text-zinc-500">Format</span>
                        <span className="text-zinc-200">{photo.metadata.format}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-zinc-500">Dimensions</span>
                        <span className="text-zinc-200">
                          {photo.metadata.width} × {photo.metadata.height}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-zinc-500">Size</span>
                        <span className="text-zinc-200">
                          {(photo.metadata.fileSize / 1024 / 1024).toFixed(2)} MB
                        </span>
                      </div>
                      {photo.metadata.camera && (
                        <div className="flex justify-between gap-2">
                          <span className="text-zinc-500">Camera</span>
                          <span className="text-zinc-200 truncate">
                            {photo.metadata.camera}
                          </span>
                        </div>
                      )}
                      {photo.metadata.decodeNote && (
                        <div className="pt-1.5 mt-1 border-t border-white/[0.06] text-[10px] text-[#e5a95e]">
                          {photo.metadata.decodeNote}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* Drag & Drop Global Upload Overlay */}
      {isDraggingFile && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-6 pointer-events-none">
          <div className="w-full max-w-md rounded-2xl border-2 border-dashed border-[#e5a95e] bg-[#121216]/95 p-10 text-center space-y-3">
            <Upload className="w-10 h-10 text-[#e5a95e] mx-auto" />
            <h3 className="text-base font-semibold text-white">
              Drop photo to open in Darkroom
            </h3>
            <p className="text-xs font-mono text-zinc-400">
              Supports JPEG · PNG · WebP · HEIC · HEIF · DNG · TIFF · CR2 · NEF · ARW
            </p>
          </div>
        </div>
      )}

      {/* Toast Notification */}
      {toastMsg && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 px-3.5 py-2 rounded-full bg-[#18181d] border border-white/15 shadow-2xl text-xs text-white flex items-center gap-2">
          <Check className="w-3.5 h-3.5 text-[#e5a95e]" />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* Export Modal */}
      {showExportModal && photo && (
        <ExportModal
          photo={photo}
          state={state}
          onClose={() => setShowExportModal(false)}
          onExport={handleExport}
        />
      )}
    </div>
  );
}
