export type SaharaMoodId = 'night_campfire' | 'crimson_dusk' | 'ochre_heat' | 'cobalt_dawn';

export type SaharaCameraDriftMode = 'pan' | 'push-in';

export type SaharaMotionCadence = '12fps' | '24fps';

/**
 * Single source of truth for Sahara Nocturne (Nànnuflày aesthetic) duotone moods,
 * Campfire / Moon glow pool, starfield / dust-mote shimmer, 12fps stepped camera drift,
 * and fine 35mm film grain. Shared 1:1 between live preview and MP4 video export.
 */
export interface SaharaNocturneConfig {
  moodId: SaharaMoodId;

  // 3-stop Nànnuflày duotone palette
  shadowColor: string;
  midColor: string;
  highlightColor: string;
  horizonHazeColor: string;
  duotoneStrength: number; // 0..1.0

  // Localized Campfire / Moon Glow Pool (AdditiveBlending + soft cutout bounce tint)
  glowPoolEnabled: boolean;
  glowPoolColor: string;
  glowPoolX: number; // -1.0..1.0 normalized stage X
  glowPoolY: number; // -1.0..1.0 normalized stage Y
  glowPoolRadius: number; // 0.25..2.0
  glowPoolIntensity: number; // 0..1.5
  cutoutTintStrength: number; // 0..1.0 localized glow bounce onto nearby cutouts

  // Starfield / desert dust-mote shimmer & grounded contact shadow
  starShimmerIntensity: number; // 0..1.0
  dustMotesOpacity: number; // 0..1.0
  contactShadowOpacity: number; // 0..1.0
  contactShadowY: number; // -0.5..0.5 relative to hero_cutout height

  // Vast-scale 2.5D stepped camera drift & fine 35mm grain
  cameraDriftMode: SaharaCameraDriftMode;
  cameraDriftSpeed: number; // 0..0.4
  parallaxStrength: number; // 0..2.0
  filmGrain: number; // 0..0.4 fine 35mm film grain
  vignette: number; // 0..1.0
  motionCadence: SaharaMotionCadence;
}

export interface SaharaMoodPreset {
  id: SaharaMoodId;
  name: string;
  subtitle: string;
  swatches: [string, string, string];
  config: SaharaNocturneConfig;
}

const BASE_SHARED: Omit<
  SaharaNocturneConfig,
  | 'moodId'
  | 'shadowColor'
  | 'midColor'
  | 'highlightColor'
  | 'horizonHazeColor'
  | 'duotoneStrength'
  | 'glowPoolEnabled'
  | 'glowPoolColor'
  | 'glowPoolX'
  | 'glowPoolY'
  | 'glowPoolRadius'
  | 'glowPoolIntensity'
  | 'cutoutTintStrength'
  | 'starShimmerIntensity'
  | 'dustMotesOpacity'
  | 'vignette'
> = {
  contactShadowOpacity: 0.68,
  contactShadowY: -0.36,
  cameraDriftMode: 'pan',
  cameraDriftSpeed: 0.12,
  parallaxStrength: 1.0,
  filmGrain: 0.11,
  motionCadence: '12fps',
};

export const SAHARA_MOOD_PRESETS: Record<SaharaMoodId, SaharaMoodPreset> = {
  night_campfire: {
    id: 'night_campfire',
    name: 'Night Campfire',
    subtitle: 'Deep indigo shadows, mid slate dunes, localized cyan-white campfire glow',
    swatches: ['#0B1226', '#1D3557', '#4EE2FF'],
    config: {
      ...BASE_SHARED,
      moodId: 'night_campfire',
      shadowColor: '#0B1226',
      midColor: '#1D3557',
      highlightColor: '#4EE2FF',
      horizonHazeColor: '#13233E',
      duotoneStrength: 0.78,
      glowPoolEnabled: true,
      glowPoolColor: '#4EE2FF',
      glowPoolX: 0.08,
      glowPoolY: -0.32,
      glowPoolRadius: 0.88,
      glowPoolIntensity: 0.92,
      cutoutTintStrength: 0.62,
      starShimmerIntensity: 0.76,
      dustMotesOpacity: 0.48,
      vignette: 0.44,
    },
  },
  crimson_dusk: {
    id: 'crimson_dusk',
    name: 'Crimson Dusk',
    subtitle: 'Flooded vermilion sky & desert floor with deep burgundy-black silhouettes',
    swatches: ['#2B0608', '#8C1110', '#D61A10'],
    config: {
      ...BASE_SHARED,
      moodId: 'crimson_dusk',
      shadowColor: '#2B0608',
      midColor: '#8A1210',
      highlightColor: '#D61A10',
      horizonHazeColor: '#B81911',
      duotoneStrength: 0.84,
      glowPoolEnabled: true,
      glowPoolColor: '#FF4B2B',
      glowPoolX: -0.22,
      glowPoolY: 0.24,
      glowPoolRadius: 1.15,
      glowPoolIntensity: 0.68,
      cutoutTintStrength: 0.52,
      starShimmerIntensity: 0.24,
      dustMotesOpacity: 0.36,
      vignette: 0.42,
    },
  },
  ochre_heat: {
    id: 'ochre_heat',
    name: 'Ochre Heat',
    subtitle: 'Sun-bleached Saharan sand & burnt umber shadows',
    swatches: ['#3B1F14', '#8F572D', '#D99B52'],
    config: {
      ...BASE_SHARED,
      moodId: 'ochre_heat',
      shadowColor: '#3B1F14',
      midColor: '#8A542B',
      highlightColor: '#D99B52',
      horizonHazeColor: '#C98A45',
      duotoneStrength: 0.76,
      glowPoolEnabled: true,
      glowPoolColor: '#FFE1A6',
      glowPoolX: 0.34,
      glowPoolY: 0.38,
      glowPoolRadius: 1.2,
      glowPoolIntensity: 0.56,
      cutoutTintStrength: 0.44,
      starShimmerIntensity: 0.14,
      dustMotesOpacity: 0.54,
      vignette: 0.34,
    },
  },
  cobalt_dawn: {
    id: 'cobalt_dawn',
    name: 'Cobalt Dawn',
    subtitle: 'Dusty slate blue dunes against a pale peach Saharan horizon',
    swatches: ['#2E476B', '#7C7D8D', '#F2B58D'],
    config: {
      ...BASE_SHARED,
      moodId: 'cobalt_dawn',
      shadowColor: '#2E476B',
      midColor: '#5B6F8C',
      highlightColor: '#F2B58D',
      horizonHazeColor: '#D9A68B',
      duotoneStrength: 0.72,
      glowPoolEnabled: true,
      glowPoolColor: '#F2B58D',
      glowPoolX: -0.12,
      glowPoolY: 0.18,
      glowPoolRadius: 1.28,
      glowPoolIntensity: 0.64,
      cutoutTintStrength: 0.48,
      starShimmerIntensity: 0.42,
      dustMotesOpacity: 0.34,
      vignette: 0.3,
    },
  },
};

export const SAHARA_MOOD_LIST: SaharaMoodPreset[] = [
  SAHARA_MOOD_PRESETS.night_campfire,
  SAHARA_MOOD_PRESETS.crimson_dusk,
  SAHARA_MOOD_PRESETS.ochre_heat,
  SAHARA_MOOD_PRESETS.cobalt_dawn,
];

export const DEFAULT_SAHARA_CONFIG: SaharaNocturneConfig = {
  ...SAHARA_MOOD_PRESETS.night_campfire.config,
};

const ACTIVE_STORAGE_KEY = 'encre3d.saharaNocturne.active.v1';
const PER_MOOD_STORAGE_KEY = 'encre3d.saharaNocturne.perMood.v1';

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

export function isSaharaMoodId(val: unknown): val is SaharaMoodId {
  return (
    val === 'night_campfire' ||
    val === 'crimson_dusk' ||
    val === 'ochre_heat' ||
    val === 'cobalt_dawn'
  );
}

export function sanitizeSaharaConfig(
  input?: Partial<SaharaNocturneConfig> | null
): SaharaNocturneConfig {
  const src = input ?? {};
  const moodId: SaharaMoodId = isSaharaMoodId(src.moodId)
    ? src.moodId
    : DEFAULT_SAHARA_CONFIG.moodId;
  const preset = SAHARA_MOOD_PRESETS[moodId].config;

  const driftMode: SaharaCameraDriftMode =
    src.cameraDriftMode === 'pan' || src.cameraDriftMode === 'push-in'
      ? src.cameraDriftMode
      : preset.cameraDriftMode;

  const cadence: SaharaMotionCadence =
    src.motionCadence === '12fps' || src.motionCadence === '24fps'
      ? src.motionCadence
      : preset.motionCadence;

  return {
    moodId,
    shadowColor: safeHex(src.shadowColor, preset.shadowColor),
    midColor: safeHex(src.midColor, preset.midColor),
    highlightColor: safeHex(src.highlightColor, preset.highlightColor),
    horizonHazeColor: safeHex(src.horizonHazeColor, preset.horizonHazeColor),
    duotoneStrength: clampNum(src.duotoneStrength, 0, 1, preset.duotoneStrength),

    glowPoolEnabled:
      typeof src.glowPoolEnabled === 'boolean' ? src.glowPoolEnabled : preset.glowPoolEnabled,
    glowPoolColor: safeHex(src.glowPoolColor, preset.glowPoolColor),
    glowPoolX: clampNum(src.glowPoolX, -1, 1, preset.glowPoolX),
    glowPoolY: clampNum(src.glowPoolY, -1, 1, preset.glowPoolY),
    glowPoolRadius: clampNum(src.glowPoolRadius, 0.25, 2.0, preset.glowPoolRadius),
    glowPoolIntensity: clampNum(src.glowPoolIntensity, 0, 1.5, preset.glowPoolIntensity),
    cutoutTintStrength: clampNum(src.cutoutTintStrength, 0, 1, preset.cutoutTintStrength),

    starShimmerIntensity: clampNum(src.starShimmerIntensity, 0, 1, preset.starShimmerIntensity),
    dustMotesOpacity: clampNum(src.dustMotesOpacity, 0, 1, preset.dustMotesOpacity),
    contactShadowOpacity: clampNum(src.contactShadowOpacity, 0, 1, preset.contactShadowOpacity),
    contactShadowY: clampNum(src.contactShadowY, -0.5, 0.5, preset.contactShadowY),

    cameraDriftMode: driftMode,
    cameraDriftSpeed: clampNum(src.cameraDriftSpeed, 0, 0.4, preset.cameraDriftSpeed),
    parallaxStrength: clampNum(src.parallaxStrength, 0, 2.0, preset.parallaxStrength),
    filmGrain: clampNum(src.filmGrain, 0, 0.4, preset.filmGrain),
    vignette: clampNum(src.vignette, 0, 1, preset.vignette),
    motionCadence: cadence,
  };
}

function loadPerMoodMap(): Partial<Record<SaharaMoodId, SaharaNocturneConfig>> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(PER_MOOD_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, Partial<SaharaNocturneConfig>>;
    const out: Partial<Record<SaharaMoodId, SaharaNocturneConfig>> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (isSaharaMoodId(k) && v && typeof v === 'object') {
        out[k] = sanitizeSaharaConfig({ ...v, moodId: k });
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function loadSavedSaharaConfig(): SaharaNocturneConfig {
  if (typeof window === 'undefined') return { ...DEFAULT_SAHARA_CONFIG };
  try {
    const raw = window.localStorage.getItem(ACTIVE_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SAHARA_CONFIG };
    return sanitizeSaharaConfig(JSON.parse(raw) as Partial<SaharaNocturneConfig>);
  } catch {
    return { ...DEFAULT_SAHARA_CONFIG };
  }
}

export function saveSaharaConfig(config: SaharaNocturneConfig): void {
  if (typeof window === 'undefined') return;
  const clean = sanitizeSaharaConfig(config);
  try {
    window.localStorage.setItem(ACTIVE_STORAGE_KEY, JSON.stringify(clean));
    const map = loadPerMoodMap();
    map[clean.moodId] = clean;
    window.localStorage.setItem(PER_MOOD_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadSaharaConfigForMood(moodId: SaharaMoodId): SaharaNocturneConfig {
  const saved = loadPerMoodMap()[moodId];
  if (saved) return sanitizeSaharaConfig(saved);
  return { ...SAHARA_MOOD_PRESETS[moodId].config };
}

export function resetSaharaMoodConfig(moodId: SaharaMoodId): SaharaNocturneConfig {
  const fresh = { ...SAHARA_MOOD_PRESETS[moodId].config };
  saveSaharaConfig(fresh);
  return fresh;
}

export type FlowSequenceCameraMove = 'push_in' | 'pan_left' | 'pan_right' | 'drift';

export interface FlowSceneSequenceItem {
  id: string;
  packId: string;
  startSec: number;
  endSec: number;
  mood: SaharaMoodId;
  cameraMove: FlowSequenceCameraMove;
}

export interface ResolvedFlowSequenceSlice {
  item: FlowSceneSequenceItem;
  index: number;
  localTimeSec: number;
  localProgress: number;
}

const SEQUENCE_STORAGE_KEY = 'encre3d.flowSceneSequence.v1';

export function isFlowSequenceCameraMove(val: unknown): val is FlowSequenceCameraMove {
  return val === 'push_in' || val === 'pan_left' || val === 'pan_right' || val === 'drift';
}

export function sanitizeFlowSceneSequence(
  input?: Array<Partial<FlowSceneSequenceItem>> | null
): FlowSceneSequenceItem[] {
  if (!Array.isArray(input)) return [];
  const out: FlowSceneSequenceItem[] = [];
  for (let i = 0; i < input.length; i++) {
    const raw = input[i];
    if (!raw || typeof raw.packId !== 'string' || !raw.packId.trim()) continue;
    const startSec = Math.max(0, Number.isFinite(Number(raw.startSec)) ? Number(raw.startSec) : 0);
    const rawEnd = Number.isFinite(Number(raw.endSec)) ? Number(raw.endSec) : startSec + 12;
    const endSec = Math.max(startSec + 0.5, Math.min(300, rawEnd));
    out.push({
      id: typeof raw.id === 'string' && raw.id.trim() ? raw.id : `seq-${i + 1}-${raw.packId}`,
      packId: raw.packId.trim(),
      startSec: Number(startSec.toFixed(2)),
      endSec: Number(endSec.toFixed(2)),
      mood: isSaharaMoodId(raw.mood) ? raw.mood : 'night_campfire',
      cameraMove: isFlowSequenceCameraMove(raw.cameraMove) ? raw.cameraMove : 'drift',
    });
  }
  return out;
}

export function loadSavedFlowSequence(): FlowSceneSequenceItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(SEQUENCE_STORAGE_KEY);
    if (!raw) return [];
    return sanitizeFlowSceneSequence(JSON.parse(raw) as Array<Partial<FlowSceneSequenceItem>>);
  } catch {
    return [];
  }
}

export function saveFlowSequence(sequence: FlowSceneSequenceItem[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      SEQUENCE_STORAGE_KEY,
      JSON.stringify(sanitizeFlowSceneSequence(sequence))
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function getFlowSequenceDurationSec(sequence?: FlowSceneSequenceItem[] | null): number {
  if (!sequence || sequence.length === 0) return 0;
  let maxEnd = 0;
  for (let i = 0; i < sequence.length; i++) {
    if (sequence[i].endSec > maxEnd) maxEnd = sequence[i].endSec;
  }
  return maxEnd;
}

/**
 * Deterministically resolves the active Flow Scene Sequence entry at any playback timestamp `timeSec`.
 */
export function resolveFlowSequenceAtTime(
  sequence: FlowSceneSequenceItem[] | undefined | null,
  timeSec: number
): ResolvedFlowSequenceSlice | null {
  if (!sequence || sequence.length === 0) return null;

  for (let i = 0; i < sequence.length; i++) {
    const item = sequence[i];
    if (timeSec >= item.startSec && timeSec < item.endSec) {
      const dur = Math.max(0.001, item.endSec - item.startSec);
      const localTimeSec = Math.max(0, timeSec - item.startSec);
      return {
        item,
        index: i,
        localTimeSec,
        localProgress: Math.max(0, Math.min(1, localTimeSec / dur)),
      };
    }
  }

  // If before first segment, clamp to first; if at/after last segment, hold last cleanly
  const sorted = [...sequence].sort((a, b) => a.startSec - b.startSec);
  const chosen = timeSec < sorted[0].startSec ? sorted[0] : sorted[sorted.length - 1];
  const origIdx = sequence.findIndex((s) => s.id === chosen.id);
  const dur = Math.max(0.001, chosen.endSec - chosen.startSec);
  const localTimeSec = Math.max(0, Math.min(dur, timeSec - chosen.startSec));
  return {
    item: chosen,
    index: origIdx >= 0 ? origIdx : 0,
    localTimeSec,
    localProgress: Math.max(0, Math.min(1, localTimeSec / dur)),
  };
}

/**
 * Merges a sequence segment's SaharaMoodId palette & glow colors onto a base SaharaNocturneConfig
 * without clobbering user cadence, grain, or contact-shadow tuning.
 */
export function applySaharaMoodOverride(
  base: SaharaNocturneConfig,
  moodId: SaharaMoodId
): SaharaNocturneConfig {
  if (base.moodId === moodId) return base;
  const preset = SAHARA_MOOD_PRESETS[moodId].config;
  return {
    ...base,
    moodId,
    shadowColor: preset.shadowColor,
    midColor: preset.midColor,
    highlightColor: preset.highlightColor,
    horizonHazeColor: preset.horizonHazeColor,
    glowPoolColor: preset.glowPoolColor,
    glowPoolX: preset.glowPoolX,
    glowPoolY: preset.glowPoolY,
    glowPoolRadius: preset.glowPoolRadius,
    glowPoolIntensity: preset.glowPoolIntensity,
    starShimmerIntensity: preset.starShimmerIntensity,
    vignette: preset.vignette,
  };
}

