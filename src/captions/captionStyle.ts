import type { UniversalTimeline } from '../types/story3d';

export type CaptionTextTransform = 'none' | 'uppercase' | 'lowercase';
export type CaptionAnchor = 'top' | 'center' | 'bottom';
export type CaptionTextAlign = 'left' | 'center' | 'right';
export type CaptionAnimation =
  | 'none'
  | 'word-highlight'
  | 'word-pop'
  | 'mask-reveal'
  | 'slide-up';
export type CaptionCadence = 'smooth' | '12fps-stepped';

export interface CaptionWordTiming {
  text: string;
  startSec: number;
  endSec: number;
}

export interface CaptionCue {
  id: string;
  text: string;
  startSec: number;
  endSec: number;
  words?: CaptionWordTiming[];
}

export interface CaptionStyleConfig {
  // Typography
  fontFamily: string;
  fontSize: number; // px at 1080p reference height
  fontWeight: number; // 400..900
  letterSpacing: number; // em (-0.05..0.35)
  lineHeight: number; // multiplier (0.95..1.8)
  textTransform: CaptionTextTransform;

  // Colors & Readability
  textColor: string;
  activeWordColor: string;
  strokeColor: string;
  strokeWidth: number; // px at 1080p reference
  shadowBlur: number; // px at 1080p reference
  shadowColor: string;
  shadowOffsetY: number; // px at 1080p reference

  // Backing Box / Pill
  boxEnabled: boolean;
  boxColor: string;
  boxOpacity: number; // 0..1
  boxPaddingX: number; // px at 1080p reference
  boxPaddingY: number; // px at 1080p reference
  boxRadius: number; // px at 1080p reference

  // Placement & Wrapping
  anchor: CaptionAnchor;
  offsetYPercent: number; // -45..45
  maxWidthPercent: number; // 40..95
  maxWordsPerLine: number; // 2..10
  textAlign: CaptionTextAlign;

  // Animation & Cadence
  animation: CaptionAnimation;
  cadence: CaptionCadence;
  enabled: boolean;
}

export interface CaptionFontOption {
  id: string;
  label: string;
  value: string;
}

export const CAPTION_FONT_OPTIONS: CaptionFontOption[] = [
  {
    id: 'editorial-serif',
    label: 'Editorial Serif (Playfair Display)',
    value: "'Playfair Display', Georgia, 'Times New Roman', serif",
  },
  {
    id: 'condensed-sans',
    label: 'Condensed Sans (Antonio)',
    value: "'Antonio', 'Arial Narrow', Impact, sans-serif",
  },
  {
    id: 'display-condensed',
    label: 'Display Poster (Bebas Neue)',
    value: "'Bebas Neue', 'Antonio', sans-serif",
  },
  {
    id: 'studio-sans',
    label: 'Studio Sans (Plus Jakarta)',
    value: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
  },
  {
    id: 'mono',
    label: 'Monospace (IBM Plex Mono)',
    value: "'IBM Plex Mono', ui-monospace, monospace",
  },
  {
    id: 'system-serif',
    label: 'Classic Serif (Georgia)',
    value: "Georgia, 'Times New Roman', serif",
  },
];

export type BuiltInCaptionPresetId =
  | 'editorial-serif'
  | 'cinema-subtitle'
  | 'kinetic-punch'
  | 'minimal-lower-third'
  | 'off';

export interface CaptionStylePreset {
  id: string;
  name: string;
  builtIn?: boolean;
  config: CaptionStyleConfig;
}

export const DEFAULT_CAPTION_STYLE: CaptionStyleConfig = {
  fontFamily: "'Playfair Display', Georgia, 'Times New Roman', serif",
  fontSize: 54,
  fontWeight: 700,
  letterSpacing: 0.02,
  lineHeight: 1.22,
  textTransform: 'none',

  textColor: '#F5EFE6',
  activeWordColor: '#F2B14B',
  strokeColor: '#0A0D14',
  strokeWidth: 3,
  shadowBlur: 14,
  shadowColor: '#000000',
  shadowOffsetY: 4,

  boxEnabled: false,
  boxColor: '#0B0F17',
  boxOpacity: 0.72,
  boxPaddingX: 24,
  boxPaddingY: 14,
  boxRadius: 10,

  anchor: 'bottom',
  offsetYPercent: 0,
  maxWidthPercent: 84,
  maxWordsPerLine: 5,
  textAlign: 'center',

  animation: 'word-highlight',
  cadence: 'smooth',
  enabled: true,
};

export const BUILT_IN_CAPTION_PRESETS: Record<BuiltInCaptionPresetId, CaptionStylePreset> = {
  'editorial-serif': {
    id: 'editorial-serif',
    name: 'Editorial Serif',
    builtIn: true,
    config: { ...DEFAULT_CAPTION_STYLE },
  },
  'cinema-subtitle': {
    id: 'cinema-subtitle',
    name: 'Cinema Subtitle',
    builtIn: true,
    config: {
      ...DEFAULT_CAPTION_STYLE,
      fontFamily: "'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
      fontSize: 42,
      fontWeight: 600,
      letterSpacing: 0.015,
      lineHeight: 1.28,
      textTransform: 'none',
      textColor: '#F7F4EC',
      activeWordColor: '#FFF3CC',
      strokeColor: '#080A0F',
      strokeWidth: 0,
      shadowBlur: 6,
      shadowColor: '#000000',
      shadowOffsetY: 2,
      boxEnabled: true,
      boxColor: '#07090E',
      boxOpacity: 0.74,
      boxPaddingX: 22,
      boxPaddingY: 11,
      boxRadius: 6,
      anchor: 'bottom',
      offsetYPercent: 4,
      maxWidthPercent: 86,
      maxWordsPerLine: 7,
      textAlign: 'center',
      animation: 'mask-reveal',
      cadence: 'smooth',
      enabled: true,
    },
  },
  'kinetic-punch': {
    id: 'kinetic-punch',
    name: 'Kinetic Punch',
    builtIn: true,
    config: {
      ...DEFAULT_CAPTION_STYLE,
      fontFamily: "'Antonio', 'Arial Narrow', Impact, sans-serif",
      fontSize: 66,
      fontWeight: 700,
      letterSpacing: 0.04,
      lineHeight: 1.08,
      textTransform: 'uppercase',
      textColor: '#FFFFFF',
      activeWordColor: '#F5A623',
      strokeColor: '#0A0D14',
      strokeWidth: 7,
      shadowBlur: 0,
      shadowColor: '#090C14',
      shadowOffsetY: 6,
      boxEnabled: false,
      boxColor: '#0A0D14',
      boxOpacity: 0.8,
      boxPaddingX: 20,
      boxPaddingY: 10,
      boxRadius: 8,
      anchor: 'center',
      offsetYPercent: 22,
      maxWidthPercent: 82,
      maxWordsPerLine: 3,
      textAlign: 'center',
      animation: 'word-pop',
      cadence: '12fps-stepped',
      enabled: true,
    },
  },
  'minimal-lower-third': {
    id: 'minimal-lower-third',
    name: 'Minimal Lower-Third',
    builtIn: true,
    config: {
      ...DEFAULT_CAPTION_STYLE,
      fontFamily: "'IBM Plex Mono', ui-monospace, monospace",
      fontSize: 34,
      fontWeight: 500,
      letterSpacing: 0.05,
      lineHeight: 1.32,
      textTransform: 'uppercase',
      textColor: '#E9EEF7',
      activeWordColor: '#E89B3C',
      strokeColor: '#000000',
      strokeWidth: 0,
      shadowBlur: 0,
      shadowColor: '#000000',
      shadowOffsetY: 0,
      boxEnabled: true,
      boxColor: '#0E131E',
      boxOpacity: 0.84,
      boxPaddingX: 20,
      boxPaddingY: 12,
      boxRadius: 4,
      anchor: 'bottom',
      offsetYPercent: 3,
      maxWidthPercent: 84,
      maxWordsPerLine: 6,
      textAlign: 'left',
      animation: 'slide-up',
      cadence: 'smooth',
      enabled: true,
    },
  },
  off: {
    id: 'off',
    name: 'Off',
    builtIn: true,
    config: {
      ...DEFAULT_CAPTION_STYLE,
      enabled: false,
    },
  },
};

export const BUILT_IN_CAPTION_PRESET_LIST: CaptionStylePreset[] = [
  BUILT_IN_CAPTION_PRESETS['editorial-serif'],
  BUILT_IN_CAPTION_PRESETS['cinema-subtitle'],
  BUILT_IN_CAPTION_PRESETS['kinetic-punch'],
  BUILT_IN_CAPTION_PRESETS['minimal-lower-third'],
  BUILT_IN_CAPTION_PRESETS.off,
];

const ACTIVE_STYLE_STORAGE_KEY = 'encre3d.captionStyle.v1';
const USER_PRESETS_STORAGE_KEY = 'encre3d.captionUserPresets.v1';

function clampNum(val: unknown, min: number, max: number, fallback: number): number {
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function safeColor(val: unknown, fallback: string): string {
  if (typeof val === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(val.trim())) {
    return val.trim();
  }
  return fallback;
}

export function sanitizeCaptionStyle(
  input?: Partial<CaptionStyleConfig> | null
): CaptionStyleConfig {
  const src = input ?? {};
  const textTransform: CaptionTextTransform =
    src.textTransform === 'uppercase' || src.textTransform === 'lowercase' || src.textTransform === 'none'
      ? src.textTransform
      : DEFAULT_CAPTION_STYLE.textTransform;
  const anchor: CaptionAnchor =
    src.anchor === 'top' || src.anchor === 'center' || src.anchor === 'bottom'
      ? src.anchor
      : DEFAULT_CAPTION_STYLE.anchor;
  const textAlign: CaptionTextAlign =
    src.textAlign === 'left' || src.textAlign === 'center' || src.textAlign === 'right'
      ? src.textAlign
      : DEFAULT_CAPTION_STYLE.textAlign;
  const animation: CaptionAnimation =
    src.animation === 'none' ||
    src.animation === 'word-highlight' ||
    src.animation === 'word-pop' ||
    src.animation === 'mask-reveal' ||
    src.animation === 'slide-up'
      ? src.animation
      : DEFAULT_CAPTION_STYLE.animation;
  const cadence: CaptionCadence =
    src.cadence === '12fps-stepped' || src.cadence === 'smooth'
      ? src.cadence
      : DEFAULT_CAPTION_STYLE.cadence;

  return {
    fontFamily:
      typeof src.fontFamily === 'string' && src.fontFamily.trim().length > 0
        ? src.fontFamily.trim()
        : DEFAULT_CAPTION_STYLE.fontFamily,
    fontSize: clampNum(src.fontSize, 18, 120, DEFAULT_CAPTION_STYLE.fontSize),
    fontWeight: Math.round(clampNum(src.fontWeight, 300, 900, DEFAULT_CAPTION_STYLE.fontWeight) / 100) * 100,
    letterSpacing: clampNum(src.letterSpacing, -0.05, 0.35, DEFAULT_CAPTION_STYLE.letterSpacing),
    lineHeight: clampNum(src.lineHeight, 0.9, 2.0, DEFAULT_CAPTION_STYLE.lineHeight),
    textTransform,

    textColor: safeColor(src.textColor, DEFAULT_CAPTION_STYLE.textColor),
    activeWordColor: safeColor(src.activeWordColor, DEFAULT_CAPTION_STYLE.activeWordColor),
    strokeColor: safeColor(src.strokeColor, DEFAULT_CAPTION_STYLE.strokeColor),
    strokeWidth: clampNum(src.strokeWidth, 0, 18, DEFAULT_CAPTION_STYLE.strokeWidth),
    shadowBlur: clampNum(src.shadowBlur, 0, 40, DEFAULT_CAPTION_STYLE.shadowBlur),
    shadowColor: safeColor(src.shadowColor, DEFAULT_CAPTION_STYLE.shadowColor),
    shadowOffsetY: clampNum(src.shadowOffsetY, -20, 24, DEFAULT_CAPTION_STYLE.shadowOffsetY),

    boxEnabled:
      typeof src.boxEnabled === 'boolean' ? src.boxEnabled : DEFAULT_CAPTION_STYLE.boxEnabled,
    boxColor: safeColor(src.boxColor, DEFAULT_CAPTION_STYLE.boxColor),
    boxOpacity: clampNum(src.boxOpacity, 0, 1, DEFAULT_CAPTION_STYLE.boxOpacity),
    boxPaddingX: clampNum(src.boxPaddingX, 0, 64, DEFAULT_CAPTION_STYLE.boxPaddingX),
    boxPaddingY: clampNum(src.boxPaddingY, 0, 44, DEFAULT_CAPTION_STYLE.boxPaddingY),
    boxRadius: clampNum(src.boxRadius, 0, 48, DEFAULT_CAPTION_STYLE.boxRadius),

    anchor,
    offsetYPercent: clampNum(src.offsetYPercent, -45, 45, DEFAULT_CAPTION_STYLE.offsetYPercent),
    maxWidthPercent: clampNum(src.maxWidthPercent, 40, 95, DEFAULT_CAPTION_STYLE.maxWidthPercent),
    maxWordsPerLine: Math.round(clampNum(src.maxWordsPerLine, 2, 10, DEFAULT_CAPTION_STYLE.maxWordsPerLine)),
    textAlign,

    animation,
    cadence,
    enabled: typeof src.enabled === 'boolean' ? src.enabled : DEFAULT_CAPTION_STYLE.enabled,
  };
}

export function loadSavedCaptionStyle(): CaptionStyleConfig {
  if (typeof window === 'undefined') return { ...DEFAULT_CAPTION_STYLE };
  try {
    const raw = window.localStorage.getItem(ACTIVE_STYLE_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_CAPTION_STYLE };
    return sanitizeCaptionStyle(JSON.parse(raw) as Partial<CaptionStyleConfig>);
  } catch {
    return { ...DEFAULT_CAPTION_STYLE };
  }
}

export function saveCaptionStyle(config: CaptionStyleConfig): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(ACTIVE_STYLE_STORAGE_KEY, JSON.stringify(sanitizeCaptionStyle(config)));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadUserCaptionPresets(): CaptionStylePreset[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(USER_PRESETS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is CaptionStylePreset => Boolean(item && typeof item === 'object'))
      .map((item, idx) => ({
        id: typeof item.id === 'string' && item.id ? item.id : `user-preset-${idx}`,
        name: typeof item.name === 'string' && item.name.trim() ? item.name.trim() : `Preset ${idx + 1}`,
        builtIn: false,
        config: sanitizeCaptionStyle(item.config),
      }));
  } catch {
    return [];
  }
}

export function saveUserCaptionPresets(presets: CaptionStylePreset[]): void {
  if (typeof window === 'undefined') return;
  try {
    const clean = presets
      .filter((p) => !p.builtIn)
      .slice(0, 24)
      .map((p) => ({
        id: p.id,
        name: p.name.trim() || 'Custom Preset',
        builtIn: false,
        config: sanitizeCaptionStyle(p.config),
      }));
    window.localStorage.setItem(USER_PRESETS_STORAGE_KEY, JSON.stringify(clean));
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Generates deterministic editable CaptionCue[] entries from any UniversalTimeline's beats.
 * Each beat's caption chunks are subdivided evenly across the beat's startSec..endSec window.
 */
export function buildCaptionCuesFromTimeline(timeline: UniversalTimeline): CaptionCue[] {
  const cues: CaptionCue[] = [];
  let seq = 0;
  for (const beat of timeline.timeline) {
    const chunks = beat.caption.map((c) => c.trim()).filter(Boolean);
    if (chunks.length === 0) continue;
    const dur = Math.max(0.05, beat.endSec - beat.startSec);
    const sliceDur = dur / chunks.length;
    chunks.forEach((chunk, i) => {
      const startSec = Number((beat.startSec + i * sliceDur).toFixed(2));
      const endSec = Number((beat.startSec + (i + 1) * sliceDur).toFixed(2));
      cues.push({
        id: `cue-${beat.id}-${i}-${seq++}`,
        text: chunk,
        startSec,
        endSec,
      });
    });
  }
  return cues;
}
