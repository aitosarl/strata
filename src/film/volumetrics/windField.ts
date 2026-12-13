import * as THREE from 'three';
import type { WindFieldConfig } from './types';

// ============================================================================
// STEP 8: ONE UNIFIED DETERMINISTIC WIND FIELD (`src/film/volumetrics/windField.ts`)
// Technique studied from MIT-licensed crossps/tornado-3js (see THIRD-PARTY-NOTICES).
//
// Single deterministic wind function (direction, speed, height gradient, traveling
// gusts, and 3D harmonic turbulence) shared identically across:
//   1. VolumetricLayerPass (GLSL3 — mist/dust/silt/smoke advection & helical bend)
//   2. StreakParticlePass  (GLSL1 — rain/ash/spray/blown_dust advection & alignment)
//   3. Scene foliage / cloth / banners (CPU TypeScript mirror evaluated from frame number)
//
// Pure function of `(worldPos, frameIndex, fps, config)` — zero wall-clock time,
// zero Math.random, 100% identical across GPU and CPU.
// ============================================================================

/**
 * Shared GLSL snippet (valid in both GLSL1 and GLSL3) injected into
 * `VolumetricLayerPass` and `StreakParticlePass`.
 */
export const WIND_FIELD_GLSL = /* glsl */ `
vec3 evaluateWindField(
  vec3 worldPos,
  float timeSec,
  vec3 baseDir,
  float baseSpeed,
  float turbulence,
  float heightGradient,
  float gustFreq
) {
  float dirLen = length(baseDir);
  vec3 dir = dirLen > 1e-4 ? (baseDir / dirLen) : vec3(1.0, 0.0, 0.0);

  // Altitude wind shear: wind intensifies smoothly with height above ground
  float heightFactor = 1.0 + max(0.0, worldPos.y) * heightGradient;

  // Traveling deterministic gust wave evaluated purely from timeSec (= frameIndex / fps)
  float phase = dot(worldPos, dir) * 0.14 - timeSec * gustFreq * 6.2831853;
  float gust = 1.0 + 0.34 * sin(phase) + 0.16 * sin(phase * 2.13 + 1.1);

  // 3D harmonic turbulence scaled by turbulence strength & base speed
  float t = timeSec * (0.85 + gustFreq * 1.4);
  vec3 turbVec = vec3(
    sin(worldPos.y * 0.42 + worldPos.z * 0.27 + t * 1.3),
    cos(worldPos.x * 0.35 + worldPos.z * 0.31 - t * 1.1) * 0.45,
    cos(worldPos.x * 0.38 - worldPos.y * 0.29 + t * 1.2)
  ) * (turbulence * max(0.5, baseSpeed) * 0.55);

  return dir * (baseSpeed * heightFactor * gust) + turbVec;
}
`;

export interface ResolvedWindField {
  dirX: number;
  dirY: number;
  dirZ: number;
  speed: number;
  turbulence: number;
  heightGradient: number;
  gustFreq: number;
}

export function resolveWindConfig(cfg?: WindFieldConfig): ResolvedWindField {
  const raw = cfg?.direction ?? [1, 0, 0.25];
  const len = Math.hypot(raw[0], raw[1], raw[2]);
  const inv = len > 1e-4 ? 1 / len : 1;
  return {
    dirX: len > 1e-4 ? raw[0] * inv : 1,
    dirY: len > 1e-4 ? raw[1] * inv : 0,
    dirZ: len > 1e-4 ? raw[2] * inv : 0,
    speed: cfg?.speed ?? 3.5,
    turbulence: cfg?.turbulence ?? 0.35,
    heightGradient: cfg?.heightGradient ?? 0.08,
    gustFreq: cfg?.gustFreq ?? 0.22,
  };
}

/**
 * Exact CPU TypeScript mirror of `evaluateWindField` evaluated at `timeSec`.
 * Writes the resulting 3D wind velocity (m/s) into `out`.
 */
export function evaluateWindFieldAtTime(
  worldPos: THREE.Vector3,
  timeSec: number,
  cfg?: WindFieldConfig,
  out: THREE.Vector3 = new THREE.Vector3()
): THREE.Vector3 {
  if (!cfg?.enabled) {
    return out.set(0, 0, 0);
  }
  const w = resolveWindConfig(cfg);
  const heightFactor = 1.0 + Math.max(0.0, worldPos.y) * w.heightGradient;
  const dotPosDir = worldPos.x * w.dirX + worldPos.y * w.dirY + worldPos.z * w.dirZ;
  const phase = dotPosDir * 0.14 - timeSec * w.gustFreq * 6.2831853;
  const gust = 1.0 + 0.34 * Math.sin(phase) + 0.16 * Math.sin(phase * 2.13 + 1.1);

  const t = timeSec * (0.85 + w.gustFreq * 1.4);
  const turbScale = w.turbulence * Math.max(0.5, w.speed) * 0.55;
  const tx = Math.sin(worldPos.y * 0.42 + worldPos.z * 0.27 + t * 1.3) * turbScale;
  const ty = Math.cos(worldPos.x * 0.35 + worldPos.z * 0.31 - t * 1.1) * 0.45 * turbScale;
  const tz = Math.cos(worldPos.x * 0.38 - worldPos.y * 0.29 + t * 1.2) * turbScale;

  const mag = w.speed * heightFactor * gust;
  return out.set(w.dirX * mag + tx, w.dirY * mag + ty, w.dirZ * mag + tz);
}

/**
 * Exact frame-number entrypoint for deterministic foliage/cloth/simulation queries:
 * `timeSec = frameIndex / fps`.
 */
export function evaluateWindFieldAtFrame(
  worldPos: THREE.Vector3,
  frameIndex: number,
  fps: number,
  cfg?: WindFieldConfig,
  out: THREE.Vector3 = new THREE.Vector3()
): THREE.Vector3 {
  const safeFps = Math.max(1, fps);
  return evaluateWindFieldAtTime(worldPos, frameIndex / safeFps, cfg, out);
}

const _worldPosTmp = new THREE.Vector3();
const _windTmp = new THREE.Vector3();

/**
 * Applies the unified deterministic wind field to any foliage, cloth, banner, or
 * flexible prop in `scene` tagged with `obj.userData.isWindSwayable = true`.
 *
 * Optional per-object tuning via `obj.userData`:
 *   - `windStiffness?: number` (default 1.0; lower bends more)
 *   - `windPhase?: number`     (deterministic phase offset)
 *   - `isClothStrip?: boolean` (adds gentle high-frequency ripple twist)
 */
export function applyUnifiedWindToScene(
  scene: THREE.Scene,
  timeSec: number,
  cfg?: WindFieldConfig
): void {
  const active = Boolean(cfg?.enabled);

  scene.traverse((obj) => {
    if (!obj.userData?.isWindSwayable) return;

    if (!obj.userData._windBaseRot) {
      obj.userData._windBaseRot = [obj.rotation.x, obj.rotation.y, obj.rotation.z];
    }
    const base = obj.userData._windBaseRot as [number, number, number];

    if (!active) {
      obj.rotation.set(base[0], base[1], base[2]);
      return;
    }

    obj.getWorldPosition(_worldPosTmp);
    evaluateWindFieldAtTime(_worldPosTmp, timeSec, cfg, _windTmp);

    const stiffness = Math.max(0.15, Number(obj.userData.windStiffness ?? 1.0));
    const phase = Number(obj.userData.windPhase ?? 0.0);
    const swayScale = 0.045 / stiffness;

    // Bend along wind X/Z vector (wind +X tilts around -Z, wind +Z tilts around +X)
    const bendZ = -_windTmp.x * swayScale;
    const bendX = _windTmp.z * swayScale;
    const flutter = obj.userData.isClothStrip
      ? Math.sin(timeSec * 6.5 + phase + _worldPosTmp.y * 1.4) * 0.06 * Math.min(2.0, _windTmp.length() * 0.2)
      : Math.sin(timeSec * 3.2 + phase) * 0.025;

    obj.rotation.set(
      base[0] + Math.max(-0.75, Math.min(0.75, bendX + flutter * 0.5)),
      base[1] + flutter,
      base[2] + Math.max(-0.75, Math.min(0.75, bendZ))
    );
  });
}
