export type RelitMotionCadence = '24fps' | '12fps';

export type RelitPushInEasing =
  | 'easeInOutSine'
  | 'easeOutCubic'
  | 'easeInOutCubic'
  | 'easeOutExpo'
  | 'bounce'
  | 'linear'
  | 'customBezier';

export type RelitBezierPoints = [number, number, number, number];

export const DEFAULT_PUSH_IN_BEZIER: RelitBezierPoints = [0.42, 0.0, 0.58, 1.0];

export const PRESET_TO_BEZIER_POINTS: Record<
  Exclude<RelitPushInEasing, 'customBezier' | 'bounce'>,
  RelitBezierPoints
> = {
  easeInOutSine: [0.37, 0.0, 0.63, 1.0],
  easeInOutCubic: [0.65, 0.0, 0.35, 1.0],
  easeOutExpo: [0.16, 1.0, 0.3, 1.0],
  easeOutCubic: [0.33, 1.0, 0.68, 1.0],
  linear: [0.25, 0.25, 0.75, 0.75],
};

export const RELIT_PUSH_IN_EASING_OPTIONS: Array<{
  id: RelitPushInEasing;
  label: string;
}> = [
  { id: 'easeInOutSine', label: 'Smooth Sine' },
  { id: 'easeInOutCubic', label: 'Ease-In-Out Cubic' },
  { id: 'easeOutExpo', label: 'Exponential Snap' },
  { id: 'bounce', label: 'Bounce' },
  { id: 'easeOutCubic', label: 'Ease Out Cubic' },
  { id: 'linear', label: 'Linear Constant' },
  { id: 'customBezier', label: 'Custom Bézier' },
];

export const RELIT_PUSH_IN_EASING_PRESETS: Array<{
  id: RelitPushInEasing;
  label: string;
  shortLabel: string;
}> = [
  { id: 'easeInOutCubic', label: 'Ease-In-Out Cubic', shortLabel: 'In-Out Cubic' },
  { id: 'easeOutExpo', label: 'Exponential Snap', shortLabel: 'Expo Snap' },
  { id: 'bounce', label: 'Bounce', shortLabel: 'Bounce' },
];

/** Exact 1D cubic Bézier evaluator for P0=(0,0), P1=(x1,y1), P2=(x2,y2), P3=(1,1). */
export function evaluateCubicBezier(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  rawT: number
): number {
  const t = Math.max(0, Math.min(1, Number.isFinite(rawT) ? rawT : 0));
  if (t <= 0) return 0;
  if (t >= 1) return 1;

  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;

  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;

  const sampleX = (u: number) => ((ax * u + bx) * u + cx) * u;
  const sampleDX = (u: number) => (3 * ax * u + 2 * bx) * u + cx;
  const sampleY = (u: number) => ((ay * u + by) * u + cy) * u;

  // Newton-Raphson solve for u where sampleX(u) === t
  let u = t;
  for (let i = 0; i < 6; i++) {
    const err = sampleX(u) - t;
    if (Math.abs(err) < 1e-5) return sampleY(u);
    const d = sampleDX(u);
    if (Math.abs(d) < 1e-6) break;
    u -= err / d;
  }

  // Fallback bisection guarantee
  let lo = 0;
  let hi = 1;
  u = t;
  for (let i = 0; i < 12; i++) {
    const x = sampleX(u);
    if (Math.abs(x - t) < 1e-5) break;
    if (x < t) lo = u;
    else hi = u;
    u = 0.5 * (lo + hi);
  }
  return sampleY(u);
}

export function evaluateRelitPushInEase(
  easing: RelitPushInEasing,
  rawT: number,
  bezier: RelitBezierPoints = DEFAULT_PUSH_IN_BEZIER
): number {
  const t = Math.max(0, Math.min(1, Number.isFinite(rawT) ? rawT : 0));
  switch (easing) {
    case 'customBezier':
      return evaluateCubicBezier(bezier[0], bezier[1], bezier[2], bezier[3], t);
    case 'linear':
      return t;
    case 'easeOutCubic':
      return 1 - Math.pow(1 - t, 3);
    case 'easeInOutCubic':
      return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    case 'easeOutExpo':
      return t >= 1 ? 1 : 1 - Math.pow(2, -10 * t);
    case 'bounce': {
      const n1 = 7.5625;
      const d1 = 2.75;
      if (t < 1 / d1) {
        return n1 * t * t;
      } else if (t < 2 / d1) {
        const u = t - 1.5 / d1;
        return n1 * u * u + 0.75;
      } else if (t < 2.5 / d1) {
        const u = t - 2.25 / d1;
        return n1 * u * u + 0.9375;
      } else {
        const u = t - 2.625 / d1;
        return n1 * u * u + 0.984375;
      }
    }
    case 'easeInOutSine':
    default:
      return -(Math.cos(Math.PI * t) - 1) / 2;
  }
}

/**
 * Single source of truth for all `relit-chiaroscuro` look-development defaults:
 * Painted Graphic-Novel 2.5D mode (grade, 12fps archival paper grain, depth haze,
 * grounded hero contact shadow, 12fps stepped push-in, doorway dust motes) AND
 * full 3D normal-map chiaroscuro relighting (lighting, shadows, halation, light-wrap,
 * fog, light shafts, contrast, parallax, vignette, cadence).
 */
export interface RelitLookDevConfig {
  presetId: string;

  // Painted Graphic-Novel 2.5D Mode (auto-active when no normal map is attached)
  gradeStrength: number; // 0..1.0 Cobalt/Terracotta unifying split-tone grade (default 0.15)
  cobaltGradeColor: string; // Shadow-side cobalt tint
  terracottaGradeColor: string; // Highlight-side terracotta tint
  paperGrain: number; // 0..0.35 12fps archival paper grain across all layers (default 0.06)
  depthHaze: number; // 0..0.75 atmospheric haze between background (-8) and midground (-2) (default 0.18)
  depthHazeColor: string; // Warm-cobalt horizon mist color
  contactShadowOpacity: number; // 0..1.0 grounded contact shadow under hero_cutout feet (default 0.58)
  contactShadowY: number; // -0.5..0.5 vertical offset relative to hero_cutout height (default -0.36)
  pushInSpeed: number; // 0..0.35 steady 2.5D camera push-in units/sec (default 0.09)
  pushInEasing: RelitPushInEasing; // 2.5D push-in camera easing curve
  pushInBezier: RelitBezierPoints; // [x1, y1, x2, y2] custom cubic-bezier control points
  dustMotesEnabled: boolean; // subtle drifting dust motes inside doorway light (default true)
  dustMotesOpacity: number; // 0..1.0 dust mote brightness (default 0.42)

  // Key, Rim & Ambient Lighting (used when normal map is attached + light shafts tint)
  keyLightColor: string;
  keyLightIntensity: number; // 0.2..3.0
  lightOrbitSpeed: number; // 0..2.5
  rimColor: string;
  rimIntensity: number; // 0..2.0
  ambientColor: string;
  ambientIntensity: number; // 0.1..1.5

  // Chiaroscuro Shadows
  shadowTint: string;
  shadowTintStrength: number; // 0..1.0

  // Film Halation & Light-Wrap
  halationStrength: number; // 0..0.6
  halationColor: string;
  lightWrapStrength: number; // 0..0.8

  // Atmospheric Depth Fog (normal-mapped relighting path)
  fogColor: string;
  fogStrength: number; // 0..0.6

  // Fixed-Angle Volumetric Light Shafts
  lightShaftIntensity: number; // 0..1.5
  lightShaftAngle: number; // -75..75 deg (negative = top-left, positive = top-right)
  lightShaftMaxBrightness: number; // 0.1..0.55 additive ceiling clamp

  // Grade, Parallax, Post & Cadence
  contrast: number; // 0.5..2.2 (S-curve strength for normal-mapped path)
  depthParallaxStrength: number; // 0..2.5
  filmGrain: number; // 0..1.0 2D overlay grain
  vignette: number; // 0..1.0
  motionCadence: RelitMotionCadence;
}

/** Backwards-compatible alias used across generic stage/export pass-through types. */
export type RelitLookConfig = RelitLookDevConfig;

export interface RelitLookPreset {
  id: string;
  name: string;
  config: RelitLookDevConfig;
}

export const DEFAULT_RELIT_LOOK_CONFIG: RelitLookDevConfig = {
  presetId: 'painted-graphic-novel',

  gradeStrength: 0.15,
  cobaltGradeColor: '#1E3C72',
  terracottaGradeColor: '#D97746',
  paperGrain: 0.06,
  depthHaze: 0.18,
  depthHazeColor: '#2A3B59',
  contactShadowOpacity: 0.58,
  contactShadowY: -0.36,
  pushInSpeed: 0.09,
  pushInEasing: 'easeInOutSine',
  pushInBezier: [...PRESET_TO_BEZIER_POINTS.easeInOutSine] as RelitBezierPoints,
  dustMotesEnabled: true,
  dustMotesOpacity: 0.42,

  keyLightColor: '#FFDFA8',
  keyLightIntensity: 1.45,
  lightOrbitSpeed: 0.45,
  rimColor: '#6DA8FF',
  rimIntensity: 0.95,
  ambientColor: '#2D3A54',
  ambientIntensity: 0.85,

  shadowTint: '#142038',
  shadowTintStrength: 0.65,

  halationStrength: 0.18,
  halationColor: '#FF6B3D',
  lightWrapStrength: 0.24,

  fogColor: '#0B0F18',
  fogStrength: 0.24,

  lightShaftIntensity: 0.34,
  lightShaftAngle: -35,
  lightShaftMaxBrightness: 0.36,

  contrast: 1.25,
  depthParallaxStrength: 1.0,
  filmGrain: 0.06,
  vignette: 0.36,
  motionCadence: '12fps',
};

export const RELIT_LOOK_PRESETS: RelitLookPreset[] = [
  {
    id: 'painted-graphic-novel',
    name: 'Painted 2.5D (12fps)',
    config: { ...DEFAULT_RELIT_LOOK_CONFIG },
  },
  {
    id: 'neo-noir-amber',
    name: 'Neo-Noir Amber',
    config: {
      ...DEFAULT_RELIT_LOOK_CONFIG,
      presetId: 'neo-noir-amber',
      gradeStrength: 0.18,
      cobaltGradeColor: '#16294D',
      terracottaGradeColor: '#E59445',
      paperGrain: 0.07,
      depthHaze: 0.2,
      depthHazeColor: '#1D2940',
      lightShaftIntensity: 0.38,
      lightShaftAngle: -35,
      filmGrain: 0.1,
      vignette: 0.44,
      motionCadence: '24fps',
    },
  },
  {
    id: 'moonlit-silver',
    name: 'Moonlit Silver',
    config: {
      ...DEFAULT_RELIT_LOOK_CONFIG,
      presetId: 'moonlit-silver',
      gradeStrength: 0.2,
      cobaltGradeColor: '#163161',
      terracottaGradeColor: '#A8C8EB',
      paperGrain: 0.06,
      depthHaze: 0.24,
      depthHazeColor: '#1A2D4F',
      keyLightColor: '#CBE0FF',
      shadowTint: '#0D172E',
      shadowTintStrength: 0.72,
      rimColor: '#9ED8FF',
      rimIntensity: 1.1,
      ambientColor: '#22314C',
      ambientIntensity: 0.78,
      halationStrength: 0.14,
      halationColor: '#7CB8FF',
      lightWrapStrength: 0.28,
      fogColor: '#09101E',
      fogStrength: 0.28,
      keyLightIntensity: 1.35,
      lightOrbitSpeed: 0.35,
      contrast: 1.32,
      depthParallaxStrength: 1.15,
      lightShaftIntensity: 0.46,
      lightShaftAngle: -30,
      filmGrain: 0.08,
      vignette: 0.5,
      motionCadence: '12fps',
    },
  },
  {
    id: 'caravaggio-gold',
    name: 'Caravaggio 12fps',
    config: {
      ...DEFAULT_RELIT_LOOK_CONFIG,
      presetId: 'caravaggio-gold',
      gradeStrength: 0.22,
      cobaltGradeColor: '#1F2436',
      terracottaGradeColor: '#E88B44',
      paperGrain: 0.08,
      depthHaze: 0.16,
      depthHazeColor: '#262028',
      keyLightColor: '#FFC978',
      shadowTint: '#1F1410',
      shadowTintStrength: 0.78,
      rimColor: '#E59445',
      rimIntensity: 0.85,
      ambientColor: '#2C211A',
      ambientIntensity: 0.62,
      halationStrength: 0.26,
      halationColor: '#FF7A33',
      lightWrapStrength: 0.22,
      fogColor: '#120C09',
      fogStrength: 0.22,
      keyLightIntensity: 1.65,
      lightOrbitSpeed: 0.28,
      contrast: 1.55,
      depthParallaxStrength: 0.9,
      lightShaftIntensity: 0.44,
      lightShaftAngle: -38,
      filmGrain: 0.1,
      vignette: 0.58,
      motionCadence: '12fps',
    },
  },
];

const ACTIVE_LOOK_STORAGE_KEY = 'encre3d.relitLook.active.v2';
const PER_PRESET_LOOK_STORAGE_KEY = 'encre3d.relitLook.perPreset.v2';

function clampNum(val: unknown, min: number, max: number, fallback: number): number {
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function safeHex(val: unknown, fallback: string): string {
  if (typeof val === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(val.trim())) {
    return val.trim();
  }
  return fallback;
}

export function sanitizeRelitLookConfig(
  input?: Partial<RelitLookDevConfig> | null
): RelitLookDevConfig {
  const src = (input ?? {}) as Partial<RelitLookDevConfig> & { godRayIntensity?: number };
  const cadence: RelitMotionCadence =
    src.motionCadence === '12fps' || src.motionCadence === '24fps'
      ? src.motionCadence
      : DEFAULT_RELIT_LOOK_CONFIG.motionCadence;

  const validEasings: RelitPushInEasing[] = [
    'easeInOutSine',
    'easeOutCubic',
    'easeInOutCubic',
    'easeOutExpo',
    'bounce',
    'linear',
    'customBezier',
  ];
  const pushInEasing: RelitPushInEasing =
    typeof src.pushInEasing === 'string' &&
    validEasings.includes(src.pushInEasing as RelitPushInEasing)
      ? (src.pushInEasing as RelitPushInEasing)
      : DEFAULT_RELIT_LOOK_CONFIG.pushInEasing;

  const rawBez = Array.isArray(src.pushInBezier) ? src.pushInBezier : null;
  const pushInBezier: RelitBezierPoints = [
    clampNum(rawBez?.[0], 0, 1, DEFAULT_PUSH_IN_BEZIER[0]),
    clampNum(rawBez?.[1], -0.35, 1.35, DEFAULT_PUSH_IN_BEZIER[1]),
    clampNum(rawBez?.[2], 0, 1, DEFAULT_PUSH_IN_BEZIER[2]),
    clampNum(rawBez?.[3], -0.35, 1.35, DEFAULT_PUSH_IN_BEZIER[3]),
  ];

  const rawLightShaftIntensity =
    src.lightShaftIntensity !== undefined ? src.lightShaftIntensity : src.godRayIntensity;

  return {
    presetId:
      typeof src.presetId === 'string' && src.presetId.trim()
        ? src.presetId.trim()
        : DEFAULT_RELIT_LOOK_CONFIG.presetId,

    gradeStrength: clampNum(
      src.gradeStrength,
      0,
      1.0,
      DEFAULT_RELIT_LOOK_CONFIG.gradeStrength
    ),
    cobaltGradeColor: safeHex(
      src.cobaltGradeColor,
      DEFAULT_RELIT_LOOK_CONFIG.cobaltGradeColor
    ),
    terracottaGradeColor: safeHex(
      src.terracottaGradeColor,
      DEFAULT_RELIT_LOOK_CONFIG.terracottaGradeColor
    ),
    paperGrain: clampNum(src.paperGrain, 0, 0.35, DEFAULT_RELIT_LOOK_CONFIG.paperGrain),
    depthHaze: clampNum(src.depthHaze, 0, 0.75, DEFAULT_RELIT_LOOK_CONFIG.depthHaze),
    depthHazeColor: safeHex(src.depthHazeColor, DEFAULT_RELIT_LOOK_CONFIG.depthHazeColor),
    contactShadowOpacity: clampNum(
      src.contactShadowOpacity,
      0,
      1.0,
      DEFAULT_RELIT_LOOK_CONFIG.contactShadowOpacity
    ),
    contactShadowY: clampNum(
      src.contactShadowY,
      -0.5,
      0.5,
      DEFAULT_RELIT_LOOK_CONFIG.contactShadowY
    ),
    pushInSpeed: clampNum(src.pushInSpeed, 0, 0.35, DEFAULT_RELIT_LOOK_CONFIG.pushInSpeed),
    pushInEasing,
    pushInBezier,
    dustMotesEnabled:
      typeof src.dustMotesEnabled === 'boolean'
        ? src.dustMotesEnabled
        : DEFAULT_RELIT_LOOK_CONFIG.dustMotesEnabled,
    dustMotesOpacity: clampNum(
      src.dustMotesOpacity,
      0,
      1.0,
      DEFAULT_RELIT_LOOK_CONFIG.dustMotesOpacity
    ),

    keyLightColor: safeHex(src.keyLightColor, DEFAULT_RELIT_LOOK_CONFIG.keyLightColor),
    keyLightIntensity: clampNum(
      src.keyLightIntensity,
      0.2,
      3.0,
      DEFAULT_RELIT_LOOK_CONFIG.keyLightIntensity
    ),
    lightOrbitSpeed: clampNum(
      src.lightOrbitSpeed,
      0,
      2.5,
      DEFAULT_RELIT_LOOK_CONFIG.lightOrbitSpeed
    ),
    rimColor: safeHex(src.rimColor, DEFAULT_RELIT_LOOK_CONFIG.rimColor),
    rimIntensity: clampNum(src.rimIntensity, 0, 2.0, DEFAULT_RELIT_LOOK_CONFIG.rimIntensity),
    ambientColor: safeHex(src.ambientColor, DEFAULT_RELIT_LOOK_CONFIG.ambientColor),
    ambientIntensity: clampNum(
      src.ambientIntensity,
      0.1,
      1.5,
      DEFAULT_RELIT_LOOK_CONFIG.ambientIntensity
    ),

    shadowTint: safeHex(src.shadowTint, DEFAULT_RELIT_LOOK_CONFIG.shadowTint),
    shadowTintStrength: clampNum(
      src.shadowTintStrength,
      0,
      1.0,
      DEFAULT_RELIT_LOOK_CONFIG.shadowTintStrength
    ),

    halationStrength: clampNum(
      src.halationStrength,
      0,
      0.6,
      DEFAULT_RELIT_LOOK_CONFIG.halationStrength
    ),
    halationColor: safeHex(src.halationColor, DEFAULT_RELIT_LOOK_CONFIG.halationColor),
    lightWrapStrength: clampNum(
      src.lightWrapStrength,
      0,
      0.8,
      DEFAULT_RELIT_LOOK_CONFIG.lightWrapStrength
    ),

    fogColor: safeHex(src.fogColor, DEFAULT_RELIT_LOOK_CONFIG.fogColor),
    fogStrength: clampNum(src.fogStrength, 0, 0.6, DEFAULT_RELIT_LOOK_CONFIG.fogStrength),

    lightShaftIntensity: clampNum(
      rawLightShaftIntensity,
      0,
      1.5,
      DEFAULT_RELIT_LOOK_CONFIG.lightShaftIntensity
    ),
    lightShaftAngle: clampNum(
      src.lightShaftAngle,
      -75,
      75,
      DEFAULT_RELIT_LOOK_CONFIG.lightShaftAngle
    ),
    lightShaftMaxBrightness: clampNum(
      src.lightShaftMaxBrightness,
      0.1,
      0.55,
      DEFAULT_RELIT_LOOK_CONFIG.lightShaftMaxBrightness
    ),

    contrast: clampNum(src.contrast, 0.5, 2.2, DEFAULT_RELIT_LOOK_CONFIG.contrast),
    depthParallaxStrength: clampNum(
      src.depthParallaxStrength,
      0,
      2.5,
      DEFAULT_RELIT_LOOK_CONFIG.depthParallaxStrength
    ),
    filmGrain: clampNum(src.filmGrain, 0, 1.0, DEFAULT_RELIT_LOOK_CONFIG.filmGrain),
    vignette: clampNum(src.vignette, 0, 1.0, DEFAULT_RELIT_LOOK_CONFIG.vignette),
    motionCadence: cadence,
  };
}

function loadPerPresetMap(): Record<string, RelitLookDevConfig> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(PER_PRESET_LOOK_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, Partial<RelitLookDevConfig>>;
    const out: Record<string, RelitLookDevConfig> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (v && typeof v === 'object') {
        out[k] = sanitizeRelitLookConfig({ ...v, presetId: k });
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function loadSavedRelitLookConfig(): RelitLookDevConfig {
  if (typeof window === 'undefined') return { ...DEFAULT_RELIT_LOOK_CONFIG };
  try {
    const raw = window.localStorage.getItem(ACTIVE_LOOK_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_RELIT_LOOK_CONFIG };
    return sanitizeRelitLookConfig(JSON.parse(raw) as Partial<RelitLookDevConfig>);
  } catch {
    return { ...DEFAULT_RELIT_LOOK_CONFIG };
  }
}

export function saveRelitLookConfig(config: RelitLookDevConfig): void {
  if (typeof window === 'undefined') return;
  const clean = sanitizeRelitLookConfig(config);
  try {
    window.localStorage.setItem(ACTIVE_LOOK_STORAGE_KEY, JSON.stringify(clean));
    const map = loadPerPresetMap();
    map[clean.presetId] = clean;
    window.localStorage.setItem(PER_PRESET_LOOK_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadRelitLookForPreset(presetId: string): RelitLookDevConfig {
  const savedMap = loadPerPresetMap();
  if (savedMap[presetId]) {
    return sanitizeRelitLookConfig(savedMap[presetId]);
  }
  const builtIn = RELIT_LOOK_PRESETS.find((p) => p.id === presetId);
  return builtIn ? { ...builtIn.config } : { ...DEFAULT_RELIT_LOOK_CONFIG, presetId };
}

export function resetRelitLookPreset(presetId: string): RelitLookDevConfig {
  const builtIn = RELIT_LOOK_PRESETS.find((p) => p.id === presetId);
  const base = builtIn ? { ...builtIn.config } : { ...DEFAULT_RELIT_LOOK_CONFIG, presetId };
  saveRelitLookConfig(base);
  return base;
}
