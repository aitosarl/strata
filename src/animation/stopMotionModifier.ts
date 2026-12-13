import * as THREE from 'three';
import { mulberry32 } from '../ink_engine/prng';
import type { StyleMode } from '../types/story3d';

/**
 * Deterministic 12fps Stop-Motion Transform Engine (`src/animation/stopMotionModifier.ts`).
 *
 * Plugs directly into the existing Stage animation loop (`StoryStage3D`) and StylePack
 * motion evaluators. Toggleable by the active `StylePack` (`moroccan-kitchen-stopmo`,
 * `clay_stopmotion`), while keeping camera transforms smooth and `vFOV <= 45°`.
 *
 * Guarantees:
 *  - 100% deterministic (`mulberry32` seeded PRNG, zero `Math.random()`, zero wall-clock time).
 *  - Quantizes prop/actor time to 12fps via `stepTime(t, 12) = Math.floor(t * 12) / 12`.
 *  - Applies subtle ±1.5mm (±0.0015m) position and ±0.02 rad rotation micro-jitter
 *    per 12fps step on moving props only (clamping `y >= minY` so nothing clips or floats).
 *  - Never jitters the camera and enforces `vFOV <= 45°`.
 */

export const STOPMO_DEFAULT_FPS = 12;
export const STOPMO_POS_JITTER_M = 0.0015; // ±1.5mm
export const STOPMO_ROT_JITTER_RAD = 0.02; // ±0.02 rad
export const STOPMO_MAX_CAMERA_VFOV_DEG = 45;

export interface StopMotionJitterSample {
  readonly dx: number;
  readonly dy: number;
  readonly dz: number;
  readonly rx: number;
  readonly ry: number;
  readonly rz: number;
}

export interface StopMotionModifierConfig {
  readonly enabled: boolean;
  readonly fps: number;
  readonly posJitterMeters: number;
  readonly rotJitterRad: number;
  readonly maxCameraFovDeg: number;
  readonly smoothCameraOnly: boolean;
}

/** Deterministic time quantizer: `Math.floor(t * fps) / fps` (default 12 fps). */
export function stepTime(t: number, fps = STOPMO_DEFAULT_FPS): number {
  const safeT = Math.max(0, Number.isFinite(t) ? t : 0);
  const safeFps = Math.max(1, fps);
  return Math.floor(safeT * safeFps) / safeFps;
}

/** Returns the discrete integer stop-motion step index for time `t`. */
export function stepIndexAt(t: number, fps = STOPMO_DEFAULT_FPS): number {
  const safeT = Math.max(0, Number.isFinite(t) ? t : 0);
  const safeFps = Math.max(1, fps);
  return Math.floor(safeT * safeFps);
}

/** Returns true if the active StyleMode / StylePack enables the 12fps stop-motion transform engine. */
export function isStopMotionStyleActive(styleMode: StyleMode | string): boolean {
  return styleMode === 'moroccan-kitchen-stopmo' || styleMode === 'clay_stopmotion';
}

/** Resolves the active StylePack's stop-motion modifier configuration. */
export function resolveStopMotionConfig(styleMode: StyleMode | string): StopMotionModifierConfig {
  const enabled = isStopMotionStyleActive(styleMode);
  return {
    enabled,
    fps: STOPMO_DEFAULT_FPS,
    posJitterMeters: STOPMO_POS_JITTER_M,
    rotJitterRad: STOPMO_ROT_JITTER_RAD,
    maxCameraFovDeg: STOPMO_MAX_CAMERA_VFOV_DEG,
    smoothCameraOnly: true,
  };
}

/** Clamps vertical camera FOV cleanly to `<= 45°` for tactile miniature stop-motion perspective. */
export function clampStopMotionCameraFov(fovDeg: number): number {
  return Math.min(STOPMO_MAX_CAMERA_VFOV_DEG, Math.max(18, fovDeg));
}

/** Deterministically hashes a string prop ID into a 32-bit integer salt. */
function hashPropSalt(propId: string | number): number {
  if (typeof propId === 'number') return propId | 0;
  let h = 2166136261;
  for (let i = 0; i < propId.length; i++) {
    h ^= propId.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Computes deterministic `mulberry32` per-step micro-jitter (±1.5mm pos, ±0.02 rad rot).
 * Pure function of `(seed, stepIndex, propId)` — identical across preview and offline export.
 */
export function computeStopMotionJitter(
  seed: number,
  stepIndex: number,
  propId: string | number,
  posAmp = STOPMO_POS_JITTER_M,
  rotAmp = STOPMO_ROT_JITTER_RAD
): StopMotionJitterSample {
  const salt = hashPropSalt(propId);
  const s = ((seed >>> 0) ^ Math.imul((stepIndex + 1) | 0, 2654435761) ^ Math.imul(salt + 17, 1597334677)) >>> 0;
  const rand = mulberry32(s);
  return {
    dx: (rand() * 2 - 1) * posAmp,
    dy: (rand() * 2 - 1) * posAmp,
    dz: (rand() * 2 - 1) * posAmp,
    rx: (rand() * 2 - 1) * rotAmp,
    ry: (rand() * 2 - 1) * rotAmp,
    rz: (rand() * 2 - 1) * rotAmp,
  };
}

/**
 * Applies deterministic 12fps micro-jitter onto a Three.js `Object3D` when moving.
 * Preserves grounding by clamping `position.y >= minY` when `minY` is provided.
 */
export function applyStopMotionTransformModifier(
  obj: THREE.Object3D,
  options: {
    seed: number;
    timeSec: number;
    propId: string | number;
    isMoving: boolean;
    minY?: number;
    fps?: number;
    posAmp?: number;
    rotAmp?: number;
  }
): StopMotionJitterSample | null {
  if (!options.isMoving) return null;
  const stepIdx = stepIndexAt(options.timeSec, options.fps ?? STOPMO_DEFAULT_FPS);
  const j = computeStopMotionJitter(
    options.seed,
    stepIdx,
    options.propId,
    options.posAmp ?? STOPMO_POS_JITTER_M,
    options.rotAmp ?? STOPMO_ROT_JITTER_RAD
  );
  obj.position.x += j.dx;
  obj.position.y += j.dy;
  if (typeof options.minY === 'number' && obj.position.y < options.minY) {
    obj.position.y = options.minY;
  }
  obj.position.z += j.dz;
  obj.rotation.x += j.rx;
  obj.rotation.y += j.ry;
  obj.rotation.z += j.rz;
  return j;
}
