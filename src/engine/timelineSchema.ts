import {
  ENGINE_VERSION,
  TIMELINE_SCHEMA_VERSION,
  type ChannelPreset,
  type StructuredValidationError,
  type UniversalBeat,
  type UniversalTimeline,
} from '../types/story3d';
import { hashObjectDeterministic } from '../ink_engine/prng';

export interface TimelineSchemaResult {
  ok: boolean;
  schemaVersion: number;
  engineVersion: string;
  hash: string;
  errors: StructuredValidationError[];
  data: UniversalTimeline | null;
}

function isFiniteVec3(v: unknown): v is [number, number, number] {
  return (
    Array.isArray(v) &&
    v.length === 3 &&
    typeof v[0] === 'number' &&
    typeof v[1] === 'number' &&
    typeof v[2] === 'number' &&
    Number.isFinite(v[0]) &&
    Number.isFinite(v[1]) &&
    Number.isFinite(v[2])
  );
}

/**
 * Deterministic runtime schema validator (Zod-style structured errors)
 * for UniversalTimeline and every UniversalBeat.
 */
export function validateTimelineSchema(raw: unknown): TimelineSchemaResult {
  const errors: StructuredValidationError[] = [];

  if (!raw || typeof raw !== 'object') {
    errors.push({
      code: 'SCHEMA_ROOT_INVALID',
      shotId: 'timeline',
      severity: 'error',
      message: 'Timeline payload must be a non-null JSON object.',
      suggestedFix: 'Pass a valid UniversalTimeline object.',
    });
    return {
      ok: false,
      schemaVersion: 0,
      engineVersion: ENGINE_VERSION,
      hash: '0000000000000000',
      errors,
      data: null,
    };
  }

  const tl = raw as Partial<UniversalTimeline>;
  if (!tl.id || typeof tl.id !== 'string') {
    errors.push({
      code: 'SCHEMA_MISSING_ID',
      shotId: 'timeline',
      severity: 'error',
      message: 'Timeline id is required and must be a string.',
      suggestedFix: 'Set timeline.id to a deterministic slug.',
    });
  }
  if (typeof tl.fps !== 'number' || !Number.isFinite(tl.fps) || tl.fps < 12 || tl.fps > 120) {
    errors.push({
      code: 'SCHEMA_INVALID_FPS',
      shotId: 'timeline',
      severity: 'error',
      message: `Timeline fps (${String(tl.fps)}) must be between 12 and 120.`,
      suggestedFix: 'Set timeline.fps to 24 or 30.',
    });
  }
  if (typeof tl.seed !== 'number' || !Number.isFinite(tl.seed)) {
    errors.push({
      code: 'SCHEMA_INVALID_SEED',
      shotId: 'timeline',
      severity: 'error',
      message: 'Timeline seed must be a finite integer.',
      suggestedFix: 'Set timeline.seed = 202612.',
    });
  }
  if (!Array.isArray(tl.timeline) || tl.timeline.length === 0) {
    errors.push({
      code: 'SCHEMA_EMPTY_BEATS',
      shotId: 'timeline',
      severity: 'error',
      message: 'Timeline must contain at least one beat.',
      suggestedFix: 'Compile script beats with assembleScript() or autoDirect().',
    });
  } else {
    for (let i = 0; i < tl.timeline.length; i++) {
      const b = tl.timeline[i] as Partial<UniversalBeat>;
      const sid = b?.id || `beat_${i}`;
      if (typeof b.startSec !== 'number' || typeof b.endSec !== 'number' || !(b.endSec > b.startSec)) {
        errors.push({
          code: 'BEAT_INVALID_BOUNDS',
          shotId: sid,
          severity: 'error',
          message: `Invalid beat timing [${String(b.startSec)}, ${String(b.endSec)}].`,
          suggestedFix: 'Ensure endSec > startSec with positive duration >= 0.4s.',
        });
      }
      if (!b.cameraStart || !isFiniteVec3(b.cameraStart.pos) || !isFiniteVec3(b.cameraStart.target)) {
        errors.push({
          code: 'BEAT_INVALID_CAM_START',
          shotId: sid,
          severity: 'error',
          message: 'cameraStart must contain finite 3D pos and target vectors.',
          suggestedFix: 'Supply finite [x, y, z] vectors for cameraStart.pos and cameraStart.target.',
        });
      }
      if (!b.cameraEnd || !isFiniteVec3(b.cameraEnd.pos) || !isFiniteVec3(b.cameraEnd.target)) {
        errors.push({
          code: 'BEAT_INVALID_CAM_END',
          shotId: sid,
          severity: 'error',
          message: 'cameraEnd must contain finite 3D pos and target vectors.',
          suggestedFix: 'Supply finite [x, y, z] vectors for cameraEnd.pos and cameraEnd.target.',
        });
      }
      if (typeof b.fov !== 'number' || b.fov < 15 || b.fov > 95) {
        errors.push({
          code: 'BEAT_INVALID_FOV',
          shotId: sid,
          severity: 'warn',
          message: `Beat fov (${String(b.fov)}) outside cinematic range [15, 95].`,
          suggestedFix: 'Use a 24–50mm equivalent FOV (~36–74 deg).',
        });
      }
      if (b.physicalCamera) {
        const pc = b.physicalCamera;
        if (pc.focalLengthMm < 12 || pc.focalLengthMm > 200 || pc.fStop < 1.0 || pc.fStop > 22) {
          errors.push({
            code: 'BEAT_INVALID_PHYSICAL_CAM',
            shotId: sid,
            severity: 'error',
            message: `Physical camera focalLength=${pc.focalLengthMm}mm fStop=${pc.fStop} out of bounds.`,
            suggestedFix: 'Set focalLengthMm in [24, 50] and fStop in [1.4, 16].',
          });
        }
      }
    }
  }

  const hasBlocking = errors.some((e) => e.severity === 'error');
  const migrated = hasBlocking ? null : migrateTimeline(tl as UniversalTimeline);
  return {
    ok: !hasBlocking,
    schemaVersion: migrated?.schemaVersion ?? (tl.schemaVersion ?? 1),
    engineVersion: migrated?.engineVersion ?? ENGINE_VERSION,
    hash: migrated ? computeTimelineHash(migrated) : '0000000000000000',
    errors,
    data: migrated,
  };
}

/**
 * Deterministic v1 -> v2 schema migrator.
 * Preserves legacy behavior identically by NOT enabling any new featureFlags unless explicitly present.
 */
export function migrateTimeline(input: UniversalTimeline): UniversalTimeline {
  const srcVersion = input.schemaVersion ?? 1;
  if (srcVersion >= TIMELINE_SCHEMA_VERSION && input.engineVersion) {
    return input;
  }
  return {
    ...input,
    engineVersion: input.engineVersion ?? ENGINE_VERSION,
    schemaVersion: TIMELINE_SCHEMA_VERSION,
  };
}

export function computeTimelineHash(timeline: UniversalTimeline): string {
  return hashObjectDeterministic(timeline, `tl:${ENGINE_VERSION}`);
}

export function computeBeatHash(beat: UniversalBeat, seed: number): string {
  return hashObjectDeterministic({ beat, seed }, `beat:${ENGINE_VERSION}`);
}

// ---------------------------------------------------------------------------
// WCAG Palette & Channel Profile Contrast Validator
// ---------------------------------------------------------------------------

function srgbChannelToLinear(c8: number): number {
  const s = c8 / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

export function hexNumberToRelativeLuminance(hex: number): number {
  const r = (hex >> 16) & 0xff;
  const g = (hex >> 8) & 0xff;
  const b = hex & 0xff;
  return (
    0.2126 * srgbChannelToLinear(r) +
    0.7152 * srgbChannelToLinear(g) +
    0.0722 * srgbChannelToLinear(b)
  );
}

export function cssHexToRelativeLuminance(cssHex: string): number {
  const clean = cssHex.replace('#', '').trim();
  const parsed = parseInt(clean.length === 3 ? clean.replace(/(.)/g, '$1$1') : clean, 16);
  return Number.isFinite(parsed) ? hexNumberToRelativeLuminance(parsed) : 0.5;
}

export function contrastRatioFromLuminance(l1: number, l2: number): number {
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

export interface ChannelProfileValidationReport {
  channelId: string;
  ok: boolean;
  captionContrastRatio: number;
  heroBgContrastRatio: number;
  errors: StructuredValidationError[];
}

export function validateChannelProfileContrast(
  preset: ChannelPreset
): ChannelProfileValidationReport {
  const errors: StructuredValidationError[] = [];
  const bgLum = hexNumberToRelativeLuminance(preset.palette.bg);
  const heroLum = hexNumberToRelativeLuminance(preset.palette.actorPrimary);
  const capTextLum = cssHexToRelativeLuminance(preset.captionStyle.textColor);
  const capStrokeLum = cssHexToRelativeLuminance(preset.captionStyle.strokeColor);

  const captionContrastRatio = contrastRatioFromLuminance(capTextLum, capStrokeLum);
  const heroBgContrastRatio = contrastRatioFromLuminance(heroLum, bgLum);

  if (captionContrastRatio < 4.5) {
    errors.push({
      code: 'PROFILE_CAPTION_LOW_CONTRAST',
      shotId: preset.id,
      severity: 'error',
      message: `Caption contrast ${captionContrastRatio.toFixed(2)}:1 is below 4.5:1 WCAG AA.`,
      suggestedFix: 'Darken caption strokeColor or lighten textColor for readable subtitles.',
    });
  }
  if (heroBgContrastRatio < 1.35) {
    errors.push({
      code: 'PROFILE_HERO_BG_LOW_SEPARATION',
      shotId: preset.id,
      severity: 'warn',
      message: `Hero/background luminance ratio ${heroBgContrastRatio.toFixed(2)}:1 risks figure-ground blending.`,
      suggestedFix: 'Enable layerValueSeparation or shift actorPrimary luminance away from palette.bg.',
    });
  }

  return {
    channelId: preset.id,
    ok: !errors.some((e) => e.severity === 'error'),
    captionContrastRatio: Number(captionContrastRatio.toFixed(2)),
    heroBgContrastRatio: Number(heroBgContrastRatio.toFixed(2)),
    errors,
  };
}

// ---------------------------------------------------------------------------
// Hash-Keyed Determinism Asset Cache (invalidates automatically on ENGINE_VERSION change)
// ---------------------------------------------------------------------------

export class DeterministicAssetCache<T> {
  private readonly entries = new Map<string, { version: string; value: T }>();
  private readonly maxEntries: number;
  private readonly onEvict?: (value: T) => void;

  constructor(maxEntries = 128, onEvict?: (value: T) => void) {
    this.maxEntries = Math.max(8, maxEntries);
    this.onEvict = onEvict;
  }

  public getOrCreate(keySpec: unknown, builder: () => T): T {
    const key = hashObjectDeterministic(keySpec, `asset:${ENGINE_VERSION}`);
    const existing = this.entries.get(key);
    if (existing && existing.version === ENGINE_VERSION) {
      return existing.value;
    }
    const created = builder();
    if (this.entries.size >= this.maxEntries) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey !== undefined) {
        const evicted = this.entries.get(oldestKey);
        this.entries.delete(oldestKey);
        if (evicted && this.onEvict) this.onEvict(evicted.value);
      }
    }
    this.entries.set(key, { version: ENGINE_VERSION, value: created });
    return created;
  }

  public size(): number {
    return this.entries.size;
  }

  public clear(): void {
    if (this.onEvict) {
      for (const entry of this.entries.values()) {
        this.onEvict(entry.value);
      }
    }
    this.entries.clear();
  }
}
