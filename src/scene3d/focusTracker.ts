import * as THREE from 'three';
import type { PhysicalCameraConfig, ShotSize, UniversalBeat } from '../types/story3d';
import { clamp, lerp } from '../ink_engine/prng';
import { DEFAULT_DOF_BY_SHOT_SIZE } from './channelPresets';

/** Enforced metric scale across the entire 3D engine: 1 Three.js world unit = 1.0 meter. */
export const SCENE_UNIT_METERS = 1.0;

/** Standard full-frame 35mm sensor width in millimeters. */
export const DEFAULT_SENSOR_WIDTH_MM = 36.0;

export const DEFAULT_PHYSICAL_CAMERA: PhysicalCameraConfig = {
  focalLengthMm: 35,
  sensorWidthMm: DEFAULT_SENSOR_WIDTH_MM,
  fStop: 2.8,
  maxCoCPx: 18,
};

/**
 * Converts physical focal length (mm) and sensor width (mm) to vertical FOV (degrees)
 * for a given viewport aspect ratio (width / height).
 */
export function focalLengthToVerticalFovDeg(
  focalLengthMm: number,
  sensorWidthMm = DEFAULT_SENSOR_WIDTH_MM,
  aspect = 16 / 9
): number {
  const safeFocal = Math.max(10, focalLengthMm);
  const safeAspect = Math.max(0.25, aspect);
  const sensorHeightMm = sensorWidthMm / safeAspect;
  const fovRad = 2 * Math.atan(sensorHeightMm / (2 * safeFocal));
  return clamp((fovRad * 180) / Math.PI, 16, 88);
}

/** Inverse helper: derives equivalent 35mm focal length (mm) from vertical FOV and aspect ratio. */
export function verticalFovDegToFocalLengthMm(
  fovDeg: number,
  sensorWidthMm = DEFAULT_SENSOR_WIDTH_MM,
  aspect = 16 / 9
): number {
  const safeFovRad = (clamp(fovDeg, 14, 95) * Math.PI) / 180;
  const sensorHeightMm = sensorWidthMm / Math.max(0.25, aspect);
  return sensorHeightMm / (2 * Math.tan(safeFovRad * 0.5));
}

/**
 * Physical thin-lens signed Circle of Confusion (CoC) in pixels.
 * Formula: CoC_m = (A * f * |S2 - S1|) / (S2 * (S1 - f))
 * where A = f / fStop (aperture diameter in meters), f = focalLength in meters,
 * S1 = focusDistanceM, S2 = pixel depthM.
 * Positive = far field (S2 > S1), Negative = near field (S2 < S1).
 */
export function computeSignedPhysicalCoCPx(
  depthM: number,
  focusDistanceM: number,
  focalLengthMm: number,
  fStop: number,
  sensorWidthMm = DEFAULT_SENSOR_WIDTH_MM,
  viewportWidthPx = 1280,
  maxCoCPx = 18
): number {
  const f = Math.max(0.01, focalLengthMm / 1000); // meters
  const S1 = Math.max(f + 0.05, focusDistanceM * SCENE_UNIT_METERS);
  const S2 = Math.max(0.05, depthM * SCENE_UNIT_METERS);
  const A = f / Math.max(1.0, fStop);
  const cocMeters = (A * f * (S2 - S1)) / (S2 * (S1 - f));
  const sensorWidthM = Math.max(0.005, sensorWidthMm / 1000);
  const cocPx = (cocMeters / sensorWidthM) * viewportWidthPx;
  return clamp(cocPx, -maxCoCPx, maxCoCPx);
}

export interface NearFarFitResult {
  near: number;
  far: number;
  depthBitsStepAtHeroMm: number;
}

/**
 * Fits tight per-shot camera.near and camera.far planes around actual scene & actor bounds
 * to maximize 24-bit depth buffer precision and eliminate z-fighting / depth quantization.
 */
export function computeTightCameraNearFar(
  cameraPos: readonly [number, number, number],
  targetPos: readonly [number, number, number],
  sceneRadiusM = 28,
  heroDistanceM?: number
): NearFarFitResult {
  const distToTarget = Math.hypot(
    targetPos[0] - cameraPos[0],
    targetPos[1] - cameraPos[1],
    targetPos[2] - cameraPos[2]
  );
  const heroDist = Math.max(0.8, heroDistanceM ?? distToTarget);
  // Keep near plane as large as safely possible without clipping foreground DoF props
  const near = clamp(Math.min(0.45, heroDist * 0.14), 0.18, 0.85);
  const far = clamp(Math.max(heroDist + sceneRadiusM, distToTarget + 32), near + 12, 95);
  const depthBitsStepAtHeroMm = estimateDepthQuantizationMm(near, far, heroDist, 24);
  return {
    near: Number(near.toFixed(3)),
    far: Number(far.toFixed(2)),
    depthBitsStepAtHeroMm,
  };
}

/**
 * Estimates depth-buffer quantization step (in millimeters) at a given view-space distance
 * for a standard perspective depth buffer with `depthBits` precision.
 */
export function estimateDepthQuantizationMm(
  near: number,
  far: number,
  distanceM: number,
  depthBits = 24
): number {
  const z = clamp(distanceM, near, far);
  const levels = Math.pow(2, depthBits) - 1;
  // dz/d(depthNDC) = z^2 * (far - near) / (near * far)
  const dzPerStepM = ((z * z) * (far - near)) / (Math.max(1e-4, near * far) * levels);
  return Number((dzPerStepM * 1000).toFixed(4));
}

export function assertDepthPrecisionAtDistance(
  near: number,
  far: number,
  heroDistM: number,
  maxAllowedStepMm = 1.0
): { ok: boolean; stepMm: number; near: number; far: number } {
  const stepMm = estimateDepthQuantizationMm(near, far, heroDistM, 24);
  return {
    ok: stepMm <= maxAllowedStepMm && near >= 0.15 && far / near <= 600,
    stepMm,
    near,
    far,
  };
}

/** Computes the hero focus point in world meters: eye height (1.62m) for close shots, torso (1.28m) for wider shots. */
export function resolveHeroFocusPointInto(
  beat: UniversalBeat,
  localU: number,
  outPoint: THREE.Vector3
): boolean {
  const hero = beat.actors[0];
  if (!hero) {
    outPoint.set(
      lerp(beat.cameraStart.target[0], beat.cameraEnd.target[0], localU),
      lerp(beat.cameraStart.target[1], beat.cameraEnd.target[1], localU),
      lerp(beat.cameraStart.target[2], beat.cameraEnd.target[2], localU)
    );
    return false;
  }

  const shotSize: ShotSize = beat.shotSize ?? 'MS';
  const isClose = shotSize === 'ECU' || shotSize === 'CU' || shotSize === 'MCU';
  const focusYOffset = isClose ? 1.62 : 1.28;

  const hx = lerp(hero.startPos[0], hero.endPos[0], localU);
  const hy = lerp(hero.startPos[1], hero.endPos[1], localU) + focusYOffset;
  const hz = lerp(hero.startPos[2], hero.endPos[2], localU);
  outPoint.set(hx, hy, hz);
  return true;
}

/** Resolves effective PhysicalCameraConfig from beat override + shotSize intent. */
export function resolveBeatPhysicalCamera(
  beat: UniversalBeat,
  dofByShotSize: Record<ShotSize, { focalLengthMm: number; fStop: number }> = DEFAULT_DOF_BY_SHOT_SIZE
): PhysicalCameraConfig {
  const shotSize: ShotSize = beat.shotSize ?? 'MS';
  const preset = dofByShotSize[shotSize] ?? DEFAULT_DOF_BY_SHOT_SIZE.MS;
  return {
    focalLengthMm: beat.physicalCamera?.focalLengthMm ?? preset.focalLengthMm,
    sensorWidthMm: beat.physicalCamera?.sensorWidthMm ?? DEFAULT_SENSOR_WIDTH_MM,
    fStop: beat.physicalCamera?.fStop ?? preset.fStop,
    focusDistanceM: beat.physicalCamera?.focusDistanceM,
    maxCoCPx: beat.physicalCamera?.maxCoCPx ?? 18,
    rackFocusTo: beat.physicalCamera?.rackFocusTo,
  };
}

const _focusTarget = new THREE.Vector3();
const _rackTarget = new THREE.Vector3();

/**
 * Deterministic critically damped spring focus tracker.
 * Evaluates smoothly along a beat's frame-clock timeline so focus pulls feel organic
 * and produce identical focusDistanceM regardless of seek order.
 */
export class HeroFocusTracker {
  private lastBeatId = '';
  private currentFocusM = 8.0;
  private velocity = 0.0;
  private lastTimeSec = -1;

  public reset(initialFocusM: number): void {
    this.currentFocusM = clamp(initialFocusM, 0.5, 80);
    this.velocity = 0;
  }

  /**
   * Evaluates target focus distance (with optional rack-focus keyframe interpolation)
   * and critically damped spring follow. Purely deterministic on frame seek or sequential stepping.
   */
  public evaluate(
    beat: UniversalBeat,
    timeSec: number,
    cameraPos: THREE.Vector3,
    physCam: PhysicalCameraConfig
  ): { focusDistanceM: number; targetDistanceM: number; errorM: number } {
    const dur = Math.max(0.001, beat.endSec - beat.startSec);
    const localU = clamp((timeSec - beat.startSec) / dur, 0, 1);

    resolveHeroFocusPointInto(beat, localU, _focusTarget);
    let desiredDist =
      typeof physCam.focusDistanceM === 'number'
        ? physCam.focusDistanceM
        : cameraPos.distanceTo(_focusTarget);

    // Optional beat/word-timed rack-focus pull between hero and secondary prop target
    if (physCam.rackFocusTo) {
      const rf = physCam.rackFocusTo;
      _rackTarget.set(rf.targetPos[0], rf.targetPos[1], rf.targetPos[2]);
      const rackDist = cameraPos.distanceTo(_rackTarget);
      const span = Math.max(0.001, rf.endU - rf.startU);
      const pullT = clamp((localU - rf.startU) / span, 0, 1);
      // Smooth S-curve rack pull
      const smooth = pullT * pullT * (3 - 2 * pullT);
      desiredDist = lerp(desiredDist, rackDist, smooth);
    }

    desiredDist = clamp(desiredDist, 0.5, 80);

    const dt = timeSec - this.lastTimeSec;
    const isCutOrSeek = beat.id !== this.lastBeatId || dt <= 0 || dt > 0.25;
    if (isCutOrSeek) {
      this.lastBeatId = beat.id;
      this.currentFocusM = desiredDist;
      this.velocity = 0;
    } else {
      // Exact analytical critically damped spring (omega = 14 rad/s -> crisp ~0.2s pull settle)
      const omega = 14.0;
      const expTerm = Math.exp(-omega * dt);
      const delta = this.currentFocusM - desiredDist;
      const temp = (this.velocity + omega * delta) * dt;
      this.velocity = (this.velocity - omega * temp) * expTerm;
      this.currentFocusM = clamp(desiredDist + (delta + temp) * expTerm, 0.5, 80);
    }

    this.lastTimeSec = timeSec;
    return {
      focusDistanceM: this.currentFocusM,
      targetDistanceM: desiredDist,
      errorM: Math.abs(this.currentFocusM - desiredDist),
    };
  }
}
