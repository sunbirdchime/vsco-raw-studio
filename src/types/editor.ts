export type CurveChannel = 'rgb' | 'r' | 'g' | 'b';

export interface CurvePoint {
  x: number; // 0..1
  y: number; // 0..1
}

export interface ToneCurves {
  rgb: CurvePoint[];
  r: CurvePoint[];
  g: CurvePoint[];
  b: CurvePoint[];
}

export type HSLColorKey =
  | 'red'
  | 'orange'
  | 'yellow'
  | 'green'
  | 'aqua'
  | 'blue'
  | 'purple'
  | 'magenta';

export interface HSLAdjustment {
  h: number; // -100..100
  s: number; // -100..100
  l: number; // -100..100
}

export type HSLState = Record<HSLColorKey, HSLAdjustment>;

export interface SplitToneState {
  shadowHue: number; // 0..360
  shadowSat: number; // 0..100
  highlightHue: number; // 0..360
  highlightSat: number; // 0..100
  balance: number; // -100..100
}

export type AspectRatioKey =
  | 'original'
  | '1:1'
  | '4:5'
  | '3:4'
  | '2:3'
  | '16:9'
  | '9:16'
  | 'free';

export interface CropState {
  aspect: AspectRatioKey;
  rotate90: number; // 0, 90, 180, 270
  straighten: number; // -45..45 degrees
  flipH: boolean;
  flipV: boolean;
  // Normalized crop rectangle in rotated image space (0..1)
  x: number;
  y: number;
  width: number;
  height: number;
}

export type BorderStyle = 'none' | 'white' | 'cream' | 'black' | 'polaroid';

export interface EditState {
  // Primary VSCO Preset
  presetId: string | null;
  presetStrength: number; // 0..12 (VSCO exact scale!)
  presetCharacter: number; // -6..+6 (scales preset contrast/fade character)
  presetWarmth: number; // -6..+6 (fine tunes preset warmth)

  // Light & RAW Tone
  exposure: number; // -5..5 EV
  contrast: number; // -100..100
  highlights: number; // -100..100
  shadows: number; // -100..100
  whites: number; // -100..100
  blacks: number; // -100..100

  // Color & White Balance
  temperature: number; // -100..100
  tint: number; // -100..100
  vibrance: number; // -100..100
  saturation: number; // -100..100
  skinTone: number; // -6..6 (VSCO signature skin tone wheel)

  // Presence & Detail
  clarity: number; // -100..100
  dehaze: number; // -100..100
  sharpen: number; // 0..100

  // Tone Curves
  curves: ToneCurves;

  // 8-Channel HSL
  hsl: HSLState;

  // Split Toning
  splitTone: SplitToneState;

  // Analog Film Finishing
  fade: number; // 0..100
  grainAmount: number; // 0..100
  grainSize: number; // 0..100
  grainRoughness: number; // 0..100
  halation: number; // 0..100
  vignetteAmount: number; // -100..100 (negative darkens edges, positive brightens)
  vignetteMidpoint: number; // 0..100
  vignetteFeather: number; // 0..100

  // Geometry & Frame
  crop: CropState;
  border: BorderStyle;
}

export type PresetCategory =
  | 'All'
  | 'Favorites'
  | 'Analog'
  | 'Vibrant'
  | 'Moody'
  | 'Portrait'
  | 'Clean'
  | 'Film Stocks'
  | 'B&W';

export interface VSCOPreset {
  id: string;
  code: string; // e.g., "A6", "HB2", "KP4"
  name: string;
  series: string;
  category: Exclude<PresetCategory, 'All' | 'Favorites'>;
  filmStock: string;
  description: string;
  badgeColor: string;
  popular?: boolean;

  // Core film look math (applied at strength = 12)
  exposure?: number;
  contrast?: number;
  highlights?: number;
  shadows?: number;
  whites?: number;
  blacks?: number;
  temperature?: number;
  tint?: number;
  saturation?: number;
  vibrance?: number;
  clarity?: number;
  fade?: number;
  grain?: number;
  vignette?: number;
  halation?: number;

  // 3x3 spectral color crosstalk matrix (row-major 9 floats)
  colorMatrix?: [
    number, number, number,
    number, number, number,
    number, number, number,
  ];

  // Film tone curves (normalized 0..1 control points)
  curves?: Partial<ToneCurves>;

  // Film HSL dye shifts
  hsl?: Partial<Record<HSLColorKey, Partial<HSLAdjustment>>>;

  // Film split toning
  splitTone?: Partial<SplitToneState>;

  // Monochrome B&W film emulsion weights (R, G, B sum ~1.0)
  monochrome?: {
    r: number;
    g: number;
    b: number;
    seleniumTint?: [number, number, number]; // subtle paper tone
  };
}

export interface PhotoMetadata {
  fileName: string;
  format: string; // JPEG, PNG, HEIC, HEIF, DNG, RAW, TIFF, WEBP
  isRaw: boolean;
  width: number;
  height: number;
  fileSize: number;
  camera?: string;
  lens?: string;
  iso?: number;
  aperture?: string;
  shutter?: string;
  focalLength?: string;
  dateTaken?: string;
  decodeNote?: string;
}

export interface LoadedPhoto {
  id: string;
  source: HTMLCanvasElement | ImageBitmap;
  previewUrl: string;
  metadata: PhotoMetadata;
}

export interface SavedRecipe {
  id: string;
  name: string;
  createdAt: number;
  state: Omit<EditState, 'crop'>;
}

export const HSL_CHANNELS: {
  key: HSLColorKey;
  label: string;
  color: string;
  centerHue: number;
}[] = [
  { key: 'red', label: 'Red', color: '#ef4444', centerHue: 0 },
  { key: 'orange', label: 'Orange', color: '#f97316', centerHue: 30 },
  { key: 'yellow', label: 'Yellow', color: '#eab308', centerHue: 60 },
  { key: 'green', label: 'Green', color: '#22c55e', centerHue: 120 },
  { key: 'aqua', label: 'Aqua', color: '#06b6d4', centerHue: 180 },
  { key: 'blue', label: 'Blue', color: '#3b82f6', centerHue: 230 },
  { key: 'purple', label: 'Purple', color: '#a855f7', centerHue: 275 },
  { key: 'magenta', label: 'Magenta', color: '#ec4899', centerHue: 320 },
];

export const DEFAULT_CURVE_POINTS: CurvePoint[] = [
  { x: 0, y: 0 },
  { x: 1, y: 1 },
];

export function createDefaultHSL(): HSLState {
  return {
    red: { h: 0, s: 0, l: 0 },
    orange: { h: 0, s: 0, l: 0 },
    yellow: { h: 0, s: 0, l: 0 },
    green: { h: 0, s: 0, l: 0 },
    aqua: { h: 0, s: 0, l: 0 },
    blue: { h: 0, s: 0, l: 0 },
    purple: { h: 0, s: 0, l: 0 },
    magenta: { h: 0, s: 0, l: 0 },
  };
}

export function createDefaultEditState(): EditState {
  return {
    presetId: null,
    presetStrength: 12,
    presetCharacter: 0,
    presetWarmth: 0,

    exposure: 0,
    contrast: 0,
    highlights: 0,
    shadows: 0,
    whites: 0,
    blacks: 0,

    temperature: 0,
    tint: 0,
    vibrance: 0,
    saturation: 0,
    skinTone: 0,

    clarity: 0,
    dehaze: 0,
    sharpen: 0,

    curves: {
      rgb: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
      r: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
      g: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
      b: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
    },

    hsl: createDefaultHSL(),

    splitTone: {
      shadowHue: 210,
      shadowSat: 0,
      highlightHue: 40,
      highlightSat: 0,
      balance: 0,
    },

    fade: 0,
    grainAmount: 0,
    grainSize: 35,
    grainRoughness: 45,
    halation: 0,
    vignetteAmount: 0,
    vignetteMidpoint: 50,
    vignetteFeather: 65,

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
    border: 'none',
  };
}
