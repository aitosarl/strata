import * as THREE from 'three';
import { clamp, mulberry32 } from '../../ink_engine/prng';
import { computeStopMotionJitter } from '../../animation/stopMotionModifier';
import {
  clampXZToTagineDropRadius,
  tagineInnerFloorLocalY,
  type BuiltMoroccanFoodProps,
  type GarnishPoint,
} from './foodProps';
import type {
  BuiltCooktopBurnerRig,
  MoroccanCooktopHeatLevel,
} from './cooktopBurner';
import {
  sanitizeMoroccanStyleControls,
  type MoroccanStyleControls,
} from './controls';

export interface MoroccanTimelineEvalOptions {
  controls?: Partial<MoroccanStyleControls>;
  /** Steam particle intensity multiplier driven by existing Weather/Particles tab (0 = off, 1 = default). */
  steamIntensity?: number;
  /** Optional horizontal wind drift components driven by existing Weather tab. */
  windDriftX?: number;
  windDriftZ?: number;
}

/**
 * Deterministic 45-Second (30 fps Render / 12 fps Stepped Stop-Motion) Cooking Timeline
 * for `moroccan-kitchen-stopmo`.
 *
 * Strict constraints enforced:
 *  - 100% deterministic: `mulberry32` seeded PRNG only (zero `Math.random()`).
 *  - All prop/lid transforms quantized to 12 fps: `stepTime = Math.floor(t * 12) / 12`.
 *  - Subtle ±1.5mm (±0.0015m) position and ±0.02 rad rotation micro-jitter per 12 fps step
 *    applied ONLY to actively moving props (never on idle resting props or the camera).
 *  - Camera vFOV <= 45° on all 4 presets; camera moves are locked or smoothly damped (no jitter).
 */

export const MOROCCAN_TIMELINE_DURATION_SEC = 45;
export const MOROCCAN_RENDER_FPS = 30;
export const MOROCCAN_STOPMO_FPS = 12;
export const MOROCCAN_CORNER_BADGE_TEXT = 'Low heat + lid on = never dry.';

export type MoroccanCameraPresetId =
  | 'hero_counter'
  | 'overhead_board'
  | 'low_sizzle'
  | 'lid_cutaway';

export interface MoroccanCameraPresetConfig {
  readonly id: MoroccanCameraPresetId;
  readonly label: string;
  readonly shortLabel: string;
  readonly fovDeg: number; // Strictly <= 45 deg
  readonly position: readonly [number, number, number];
  readonly target: readonly [number, number, number];
  /** Subtle continuous damped camera drift vector over a shot (zero jitter). */
  readonly driftPos: readonly [number, number, number];
  readonly dofEnabled: boolean;
}

export const MOROCCAN_CAMERA_PRESETS: Record<
  MoroccanCameraPresetId,
  MoroccanCameraPresetConfig
> = {
  hero_counter: {
    id: 'hero_counter',
    label: 'Hero Counter (42°)',
    shortLabel: 'Hero 42°',
    fovDeg: 42,
    position: [0.03, 0.52, 1.02],
    target: [0.015, 0.135, -0.02],
    driftPos: [-0.012, -0.008, -0.025],
    dofEnabled: true,
  },
  overhead_board: {
    id: 'overhead_board',
    label: 'Overhead Board (38°)',
    shortLabel: 'Overhead 38°',
    fovDeg: 38,
    position: [0.0, 1.18, 0.14],
    target: [0.0, 0.03, -0.02],
    driftPos: [0.0, -0.035, 0.0],
    dofEnabled: false,
  },
  low_sizzle: {
    id: 'low_sizzle',
    label: 'Low Sizzle (45°)',
    shortLabel: 'Low Sizzle 45°',
    fovDeg: 45,
    position: [-0.03, 0.25, 0.78],
    target: [-0.01, 0.10, 0.0],
    driftPos: [0.022, 0.008, -0.02],
    dofEnabled: true,
  },
  lid_cutaway: {
    id: 'lid_cutaway',
    label: 'Lid Cutaway (40°)',
    shortLabel: 'Cutaway 40°',
    fovDeg: 40,
    position: [0.0, 0.48, 0.84],
    target: [0.0, 0.135, 0.0],
    driftPos: [0.0, -0.012, -0.024],
    dofEnabled: true,
  },
};

export interface MoroccanTimelineShot {
  readonly id: string;
  readonly startSec: number;
  readonly endSec: number;
  readonly jumpSec: number;
  readonly shortLabel: string;
  readonly description: string;
  readonly cameraPreset: MoroccanCameraPresetId;
}

export const MOROCCAN_TIMELINE_SHOTS: readonly MoroccanTimelineShot[] = [
  {
    id: 'shot_1_lid_pop',
    startSec: 0,
    endSec: 4,
    jumpSec: 1.75,
    shortLabel: '0–4s Open',
    description: 'Lid pops off in 4 stepped frames with 3 stepped clay steam puffs',
    cameraPreset: 'hero_counter',
  },
  {
    id: 'shot_2_prep_board',
    startSec: 4,
    endSec: 13,
    jumpSec: 11.8,
    shortLabel: '4–13s Prep',
    description: 'Whole onion pops into 12 diced cubes; 10 kefta meatballs snap into 2×5 grid',
    cameraPreset: 'overhead_board',
  },
  {
    id: 'shot_3_low_sizzle',
    startSec: 13,
    endSec: 24,
    jumpSec: 18.8,
    shortLabel: '13–24s Sizzle',
    description: 'Olive oil pours; diced onions & spices hop in; simmering broth scales up',
    cameraPreset: 'low_sizzle',
  },
  {
    id: 'shot_4_lid_cutaway',
    startSec: 24,
    endSec: 36,
    jumpSec: 32.5,
    shortLabel: '24–36s Simmer',
    description: 'Kefta ring & 2 eggs drop in; cutaway lid (0.35 opacity) seats while 8 bubbles rise',
    cameraPreset: 'lid_cutaway',
  },
  {
    id: 'shot_5_finish_garnish',
    startSec: 36,
    endSec: 45,
    jumpSec: 41.5,
    shortLabel: '36–45s Finish',
    description: 'Lid pops off, cilantro scatters in 2 stepped frames, corner tip badge appears',
    cameraPreset: 'hero_counter',
  },
];

export interface MoroccanTimelineTargets {
  readonly cedarBoard: THREE.Mesh;
  readonly cooktopRig: BuiltCooktopBurnerRig;
  readonly baseDish: THREE.Mesh;
  readonly conicalLid: THREE.Mesh;
  readonly lidMaterial: THREE.MeshStandardMaterial;
  readonly claySteamPuffs: readonly THREE.Group[];
  readonly foodProps: BuiltMoroccanFoodProps;
  readonly boardTopY: number;
  readonly burnerTopY: number;
}

export interface MoroccanTimelineFrameState {
  readonly timeSec: number;
  readonly frame30: number;
  readonly stepTime: number;
  readonly stepIndex: number;
  readonly shotId: string;
  readonly shotLabel: string;
  readonly shotDescription: string;
  readonly activeCamera: MoroccanCameraPresetId;
  readonly cameraPosition: readonly [number, number, number];
  readonly cameraTarget: readonly [number, number, number];
  readonly cameraFovDeg: number;
  readonly dofEnabledForShot: boolean;
  readonly lidOpacity: number;
  readonly heatLevel: MoroccanCooktopHeatLevel;
  readonly showCornerBadge: boolean;
  readonly cornerBadgeText: string;
}

// Pre-allocated scratch helpers (zero per-frame heap allocations)
const _dummy = new THREE.Object3D();
const _lidOffSidePos: readonly [number, number, number] = [0.235, 0.0, -0.29];
const _lidOffParkedPos: readonly [number, number, number] = [0.48, 0.0, -0.32];
const _baseDishCenterRotY = Math.PI * 0.85;

// Olive oil TubeGeometry has 64 tubular segments x 16 radial segments x 6 triangle indices
const OIL_TUBULAR_SEGS = 64;
const OIL_INDICES_PER_SEG = 16 * 6;
const OIL_TOTAL_INDICES = OIL_TUBULAR_SEGS * OIL_INDICES_PER_SEG;

// Precomputed 2x5 kefta meatball prep grid coordinates on the right half of the cedar board
// (left half x in [-0.16, -0.07] holds the 12 diced onion cubes; zero overlap!)
const KEFTA_PREP_GRID: readonly (readonly [number, number])[] = (() => {
  const cols = [0.038, 0.108];
  const rows = [-0.098, -0.049, 0.0, 0.049, 0.098];
  const out: Array<[number, number]> = [];
  for (let r = 0; r < rows.length; r++) {
    for (let c = 0; c < cols.length; c++) {
      out.push([cols[c], rows[r]]);
    }
  }
  return out;
})();

function smoothstep01(x: number): number {
  const t = clamp(x, 0, 1);
  return t * t * (3 - 2 * t);
}

// Active evaluation micro-jitter amplitudes (set synchronously at start of evaluateMoroccanTimeline)
let _activePosJitterM = 0.0015;
let _activeRotJitterRad = 0.02;

/**
 * Deterministic micro-jitter seeded per `(seed, stepIndex, propId)` using `mulberry32`.
 * Amplitude is controlled live by the Tactile Micro-Jitter toggle & 0.0–3.0 mm slider.
 * Applied ONLY when a prop is actively moving/stepping!
 */
function applyMovingMicroJitter(
  obj: THREE.Object3D,
  seed: number,
  stepIndex: number,
  propId: number,
  minY?: number
): void {
  if (_activePosJitterM <= 1e-6 && _activeRotJitterRad <= 1e-6) return;
  const j = computeStopMotionJitter(
    seed,
    stepIndex,
    propId,
    _activePosJitterM,
    _activeRotJitterRad
  );
  obj.position.x += j.dx;
  obj.position.y += j.dy;
  if (minY !== undefined && obj.position.y < minY) {
    obj.position.y = minY;
  }
  obj.position.z += j.dz;

  obj.rotation.x += j.rx;
  obj.rotation.y += j.ry;
  obj.rotation.z += j.rz;
}

function getShotForTime(tSec: number): MoroccanTimelineShot {
  for (let i = 0; i < MOROCCAN_TIMELINE_SHOTS.length; i++) {
    const s = MOROCCAN_TIMELINE_SHOTS[i];
    if (tSec < s.endSec || i === MOROCCAN_TIMELINE_SHOTS.length - 1) {
      return s;
    }
  }
  return MOROCCAN_TIMELINE_SHOTS[0];
}

function setLidCutawayOpacity(
  lidMaterial: THREE.MeshStandardMaterial,
  opacity: number
): void {
  const clamped = clamp(opacity, 0.05, 1.0);
  const wantTransparent = clamped < 0.99;
  const changedTransparent = lidMaterial.transparent !== wantTransparent;
  lidMaterial.opacity = clamped;
  lidMaterial.transparent = wantTransparent;
  // Keep depthWrite true while conicalLid renders last (renderOrder = 20) after broth & bubbles,
  // so the cutaway lid blends cleanly over the food while staying razor-sharp in the shallow-DoF pass!
  lidMaterial.depthWrite = true;
  if (changedTransparent) {
    lidMaterial.needsUpdate = true;
  }
}

/**
 * Evaluates a 4-stepped-frame stop-motion lid pop-off arc from seated on rim
 * `(0, boardTopY + 0.045, 0)` to resting flush on the stone counter at `_lidOffSidePos`.
 */
function applyLidPopOff4Steps(
  lid: THREE.Mesh,
  boardTopY: number,
  stepTime: number,
  popStart: number,
  popEnd: number,
  seed: number,
  stepIndex: number,
  propId: number
): void {
  const seatedY = boardTopY + 0.045;
  const [endX, endY, endZ] = _lidOffSidePos;

  if (stepTime < popStart) {
    lid.position.set(0, seatedY, 0);
    lid.rotation.set(0, _baseDishCenterRotY, 0);
    return;
  }

  if (stepTime >= popEnd) {
    lid.position.set(endX, endY, endZ);
    lid.rotation.set(0, _baseDishCenterRotY + 0.14, 0);
    return;
  }

  const u = clamp((stepTime - popStart) / Math.max(0.001, popEnd - popStart), 0, 0.9999);
  const frame4 = Math.floor(u * 4); // Exactly 4 stepped frames: 0, 1, 2, 3

  const poses: ReadonlyArray<{
    pos: readonly [number, number, number];
    rot: readonly [number, number, number];
  }> = [
    // Frame 1: Crisp vertical pop off the clay seating ledge
    { pos: [0.025, seatedY + 0.095, -0.03], rot: [-0.06, _baseDishCenterRotY + 0.03, -0.14] },
    // Frame 2: High apex tilt arcing sideways over the right rim
    { pos: [0.115, seatedY + 0.145, -0.135], rot: [-0.11, _baseDishCenterRotY + 0.07, -0.24] },
    // Frame 3: Descending toward stone counter behind right corner of cedar board
    { pos: [0.195, seatedY + 0.055, -0.235], rot: [-0.04, _baseDishCenterRotY + 0.11, -0.11] },
    // Frame 4: Seated cleanly on stone counter at y = 0.000
    { pos: [endX, endY, endZ], rot: [0.0, _baseDishCenterRotY + 0.14, 0.0] },
  ];

  const pose = poses[frame4];
  lid.position.set(pose.pos[0], pose.pos[1], pose.pos[2]);
  lid.rotation.set(pose.rot[0], pose.rot[1], pose.rot[2]);
  applyMovingMicroJitter(lid, seed, stepIndex, propId, 0.0);
}

/**
 * Evaluates the 4-stepped-frame stop-motion lid seating arc onto the tagine dish rim
 * at `29.8s – 30.8s` before entering cutaway simmer mode.
 */
function applyLidSeat4Steps(
  lid: THREE.Mesh,
  boardTopY: number,
  stepTime: number,
  seatStart: number,
  seatEnd: number,
  seed: number,
  stepIndex: number,
  propId: number
): void {
  const seatedY = boardTopY + 0.045;
  const [startX, startY, startZ] = _lidOffSidePos;

  if (stepTime < seatStart) {
    lid.position.set(startX, startY, startZ);
    lid.rotation.set(0, _baseDishCenterRotY + 0.14, 0);
    return;
  }

  if (stepTime >= seatEnd) {
    lid.position.set(0, seatedY, 0);
    lid.rotation.set(0, _baseDishCenterRotY, 0);
    return;
  }

  const u = clamp((stepTime - seatStart) / Math.max(0.001, seatEnd - seatStart), 0, 0.9999);
  const frame4 = Math.floor(u * 4);

  const poses: ReadonlyArray<{
    pos: readonly [number, number, number];
    rot: readonly [number, number, number];
  }> = [
    { pos: [0.185, seatedY + 0.075, -0.21], rot: [-0.05, _baseDishCenterRotY + 0.10, -0.13] },
    { pos: [0.095, seatedY + 0.15, -0.11], rot: [-0.09, _baseDishCenterRotY + 0.06, -0.20] },
    { pos: [0.018, seatedY + 0.085, -0.02], rot: [-0.03, _baseDishCenterRotY + 0.02, -0.08] },
    { pos: [0.0, seatedY, 0.0], rot: [0.0, _baseDishCenterRotY, 0.0] },
  ];

  const pose = poses[frame4];
  lid.position.set(pose.pos[0], pose.pos[1], pose.pos[2]);
  lid.rotation.set(pose.rot[0], pose.rot[1], pose.rot[2]);
  applyMovingMicroJitter(lid, seed, stepIndex, propId, seatedY);
}

/**
 * Animates the 3 sculpted clay steam puffs rising in stepped 12 fps frames after a lid pop-off.
 */
function updateClaySteamPuffs(
  puffs: readonly THREE.Group[],
  boardTopY: number,
  stepTime: number,
  burstStart: number,
  seed: number,
  stepIndex: number,
  steamIntensity = 1.0,
  windDriftX = 0,
  windDriftZ = 0
): void {
  if (steamIntensity <= 0.01) {
    for (let i = 0; i < puffs.length; i++) {
      puffs[i].visible = false;
    }
    return;
  }

  const puffOffsets: ReadonlyArray<{ delay: number; dur: number; x0: number; z0: number; x1: number; z1: number; maxScale: number }> = [
    { delay: 0.0, dur: 1.95, x0: -0.048, z0: 0.016, x1: -0.072, z1: -0.012, maxScale: 1.05 },
    { delay: 0.20, dur: 2.05, x0: 0.042, z0: -0.014, x1: 0.058, z1: 0.010, maxScale: 1.15 },
    { delay: 0.42, dur: 1.95, x0: -0.002, z0: -0.020, x1: -0.008, z1: 0.015, maxScale: 0.98 },
  ];

  for (let i = 0; i < puffs.length; i++) {
    const puff = puffs[i];
    const cfg = puffOffsets[i % puffOffsets.length];
    const localT = stepTime - (burstStart + cfg.delay);

    if (localT < 0 || localT >= cfg.dur) {
      puff.visible = false;
      continue;
    }

    const u = clamp(localT / cfg.dur, 0, 1);
    puff.visible = true;

    const y = boardTopY + 0.085 + u * 0.225;
    const x =
      cfg.x0 +
      (cfg.x1 - cfg.x0) * u +
      Math.sin(u * Math.PI * 2 + i * 1.4) * 0.012 +
      windDriftX * u * 0.11;
    const z = cfg.z0 + (cfg.z1 - cfg.z0) * u + windDriftZ * u * 0.11;

    // Tactile clay pop-in -> billow -> shrink-away envelope scaled by existing Weather particle intensity
    let s = cfg.maxScale * steamIntensity;
    if (u < 0.2) {
      s = cfg.maxScale * steamIntensity * (0.35 + (u / 0.2) * 0.65);
    } else if (u > 0.72) {
      s = cfg.maxScale * steamIntensity * Math.max(0.18, 1.0 - ((u - 0.72) / 0.28) * 0.85);
    }

    puff.position.set(x, y, z);
    puff.rotation.set(u * 0.9 + i, u * 1.8 + i * 1.1, u * 0.6);
    puff.scale.setScalar(s);
    applyMovingMicroJitter(puff, seed, stepIndex, 700 + i);
  }
}

/**
 * Updates InstancedMesh paprika or cumin spice granules:
 *  - Before `hopStart`: seated neatly as a little mound on the left cedar board (`boardStartX/Z`).
 *  - During `hopStart..hopEnd`: hopping in staggered 12 fps parabolic arcs over the tagine rim.
 *  - During `brothLift`: rising cleanly with the simmering broth level (zero floating!).
 *  - After meatballs/eggs land (`29.6s+`): resting at final surface coordinates (`pt.y`).
 */
function updateSpiceInstancedMesh(
  inst: THREE.InstancedMesh,
  points: readonly GarnishPoint[],
  vesselBaseY: number,
  brothSurfaceY: number,
  stepTime: number,
  hopStart: number,
  hopEnd: number,
  brothProg: number,
  finalSurfaceBlend: number,
  isCumin: boolean,
  seed: number,
  stepIndex: number,
  propBaseId: number
): void {
  const count = points.length;
  const span = Math.max(0.1, hopEnd - hopStart);
  const flightDur = 0.45;
  const staggerSpan = Math.max(0.1, span - flightDur);

  for (let i = 0; i < count; i++) {
    const pt = points[i];
    const frac = i / Math.max(1, count - 1);
    const t0 = hopStart + frac * staggerSpan;
    const t1 = t0 + flightDur;

    // Strictly clamp landing point to <= 65% of tagine inner radius
    const [clampedX, clampedZ] = clampXZToTagineDropRadius(pt.x, pt.z, 0.002);
    const r = Math.hypot(clampedX, clampedZ);
    const dishFloorY = vesselBaseY + tagineInnerFloorLocalY(r) + 0.0014;
    const brothLevelY = dishFloorY + (brothSurfaceY + 0.0005 - dishFloorY) * brothProg;
    const restY = brothLevelY + (pt.y - brothLevelY) * finalSurfaceBlend;

    let x = clampedX;
    let y = restY;
    let z = clampedZ;
    let rotX = pt.tiltX;
    let rotY = pt.rotY;
    let rotZ = pt.tiltZ;
    let sMult = 1.0;

    if (stepTime < t0) {
      // Hidden until released from above the tagine center (never sitting on counter next to open flame)
      sMult = 0.0;
      y = vesselBaseY + 0.22;
    } else if (stepTime < t1) {
      // Vertical pinched spice sprinkle falling cleanly inside <= 65% inner radius (zero rim clipping)
      const u = clamp((stepTime - t0) / flightDur, 0, 1);
      const easeDrop = u * u;
      x = clampedX * (0.45 + 0.55 * u);
      z = clampedZ * (0.45 + 0.55 * u);
      const dropStartY = vesselBaseY + 0.165 + (i % 5) * 0.008;
      y = dropStartY * (1 - easeDrop) + restY * easeDrop;
      rotX += u * Math.PI * 2.5;
      rotZ += u * Math.PI * 1.8;

      if (_activePosJitterM > 1e-6 || _activeRotJitterRad > 1e-6) {
        const mixed =
          (seed ^ Math.imul(stepIndex + 1, 0x9e3779b1) ^ Math.imul(propBaseId + i, 0x85ebca6b)) >>> 0;
        const rand = mulberry32(mixed);
        x += (rand() * 2 - 1) * _activePosJitterM;
        y += (rand() * 2 - 1) * _activePosJitterM;
        z += (rand() * 2 - 1) * _activePosJitterM;
        [x, z] = clampXZToTagineDropRadius(x, z, 0.002);
        rotX += (rand() * 2 - 1) * _activeRotJitterRad;
        rotY += (rand() * 2 - 1) * _activeRotJitterRad;
        rotZ += (rand() * 2 - 1) * _activeRotJitterRad;
      }
    }

    _dummy.position.set(x, y, z);
    _dummy.rotation.set(rotX, rotY, rotZ);
    if (isCumin) {
      _dummy.scale.set(pt.scale * 1.15 * sMult, pt.scale * 0.5 * sMult, pt.scale * 0.85 * sMult);
    } else {
      _dummy.scale.set(pt.scale * sMult, pt.scale * 0.55 * sMult, pt.scale * sMult);
    }
    _dummy.updateMatrix();
    inst.setMatrixAt(i, _dummy.matrix);
  }
  inst.instanceMatrix.needsUpdate = true;
}

/**
 * Evaluates the 2-stepped-frame fresh cilantro scatter (`37.8s – 38.8s`):
 *  - Before `37.8s`: hidden
 *  - Stepped Frame 1 (`37.8s – 38.3s`): mid-air scatter burst directly above the open tagine
 *  - Stepped Frame 2 (`38.3s+`): landed flush on meatball tops, egg whites, and broth
 */
function updateCilantro2Steps(
  inst: THREE.InstancedMesh,
  points: readonly GarnishPoint[],
  stepTime: number,
  scatterStart: number,
  landTime: number,
  seed: number,
  stepIndex: number
): void {
  if (stepTime < scatterStart) {
    inst.visible = false;
    return;
  }

  inst.visible = true;
  const isMidAirStep = stepTime < landTime;

  for (let i = 0; i < points.length; i++) {
    const pt = points[i];
    if (isMidAirStep) {
      const mixed =
        (seed ^ Math.imul(stepIndex + 1, 0x9e3779b1) ^ Math.imul(900 + i, 0x85ebca6b)) >>> 0;
      const rand = mulberry32(mixed);
      const airHeight = 0.068 + ((i * 37) % 100) / 100 * 0.055;
      _dummy.position.set(
        pt.x * 0.78 + (rand() * 2 - 1) * _activePosJitterM,
        pt.y + airHeight + (rand() * 2 - 1) * _activePosJitterM,
        pt.z * 0.78 + (rand() * 2 - 1) * _activePosJitterM
      );
      _dummy.rotation.set(
        pt.tiltX + 0.65 + (i % 5) * 0.25 + (rand() * 2 - 1) * _activeRotJitterRad,
        pt.rotY + 0.8 + (rand() * 2 - 1) * _activeRotJitterRad,
        pt.tiltZ - 0.5 + (i % 3) * 0.3 + (rand() * 2 - 1) * _activeRotJitterRad
      );
      _dummy.scale.set(pt.scale * 1.05, 1.0, pt.scale * 0.95);
    } else {
      _dummy.position.set(pt.x, pt.y, pt.z);
      _dummy.rotation.set(pt.tiltX, pt.rotY, pt.tiltZ);
      _dummy.scale.set(pt.scale, 1.0, pt.scale * 0.95);
    }
    _dummy.updateMatrix();
    inst.setMatrixAt(i, _dummy.matrix);
  }
  inst.instanceMatrix.needsUpdate = true;
}

/**
 * Pure deterministic evaluator for the 45-second `moroccan-kitchen-stopmo` stop-motion timeline.
 *
 * Every output frame is a pure function of `(tSec, seed, cameraOverride)`.
 */
export function evaluateMoroccanTimeline(
  tSec: number,
  targets: MoroccanTimelineTargets,
  seed: number,
  cameraOverride: MoroccanCameraPresetId | 'auto' = 'auto',
  evalOptions?: MoroccanTimelineEvalOptions
): MoroccanTimelineFrameState {
  const ctrl = sanitizeMoroccanStyleControls(evalOptions?.controls);
  const steamIntensity = clamp(evalOptions?.steamIntensity ?? 1.0, 0, 2.5);
  const windDriftX = evalOptions?.windDriftX ?? 0;
  const windDriftZ = evalOptions?.windDriftZ ?? 0;

  _activePosJitterM = ctrl.microJitterEnabled ? ctrl.microJitterMm * 0.001 : 0;
  _activeRotJitterRad = ctrl.microJitterEnabled ? (ctrl.microJitterMm / 1.5) * 0.02 : 0;

  const t = clamp(tSec, 0, MOROCCAN_TIMELINE_DURATION_SEC);
  const frame30 = Math.floor(t * MOROCCAN_RENDER_FPS);
  const effectiveStepFps = ctrl.stepSnapEnabled ? ctrl.stepSnapFps : MOROCCAN_RENDER_FPS;
  const stepIndex = Math.floor(t * effectiveStepFps);
  const stepTime = ctrl.stepSnapEnabled ? stepIndex / effectiveStepFps : t;

  const shot = getShotForTime(t);
  const activeCameraId: MoroccanCameraPresetId =
    cameraOverride === 'auto' ? shot.cameraPreset : cameraOverride;
  const camCfg = MOROCCAN_CAMERA_PRESETS[activeCameraId];

  // Smooth continuous damped camera drift within the current shot (ZERO camera jitter!)
  const shotSpan = Math.max(0.001, shot.endSec - shot.startSec);
  const shotU = smoothstep01((t - shot.startSec) / shotSpan);
  const camPos: [number, number, number] = [
    camCfg.position[0] + camCfg.driftPos[0] * shotU,
    camCfg.position[1] + camCfg.driftPos[1] * shotU,
    camCfg.position[2] + camCfg.driftPos[2] * shotU,
  ];
  const camTarget: [number, number, number] = [
    camCfg.target[0],
    camCfg.target[1],
    camCfg.target[2],
  ];

  const {
    cedarBoard,
    cooktopRig,
    baseDish,
    conicalLid,
    lidMaterial,
    claySteamPuffs,
    foodProps,
    boardTopY,
    burnerTopY,
  } = targets;
  const { brothSurfaceY } = foodProps;
  const activeCookBaseY = ctrl.showBurnerRig ? burnerTopY : 0.0;
  const cookOffsetY = activeCookBaseY - burnerTopY;

  // Defaults for all animatable groups before applying causal beat state
  let lidOpacity = 1.0;
  let showCornerBadge = false;
  let heatLevel: MoroccanCooktopHeatLevel = 'low';

  // Hide steam puffs by default (activated selectively in Beat 1 and Beat 5)
  for (let i = 0; i < claySteamPuffs.length; i++) {
    claySteamPuffs[i].visible = false;
  }

  // Reset foodProps vertical offset & oil stream draw range by default
  foodProps.root.position.set(0, 0, 0);
  foodProps.oilStreamMesh.visible = false;
  foodProps.oilStreamMesh.position.set(0, 0, 0);
  foodProps.oilStreamMesh.rotation.set(0, 0, 0);
  foodProps.oilStreamMesh.geometry.setDrawRange(0, OIL_TOTAL_INDICES);
  foodProps.splashPoolMesh.visible = false;
  foodProps.splashPoolMesh.scale.set(1, 1, 1);
  foodProps.prepTomatoesGroup.visible = false;
  foodProps.spicePinchBowlGroup.visible = false;

  // =========================================================================
  // BEAT 1 (0s – 4s · hero_counter · COOK STATION):
  // Tagine sits flush on cast-iron burner grate + perforated heat diffuser (or y = 0 if burner toggled OFF);
  // Lid pops off to side in 4 stepped frames + 3 clay steam puffs.
  // =========================================================================
  if (t < 4.0) {
    cedarBoard.visible = false;
    cooktopRig.root.visible = ctrl.showBurnerRig;
    heatLevel = ctrl.showBurnerRig ? 'low' : 'off';
    foodProps.root.position.set(0, cookOffsetY, 0);

    baseDish.visible = true;
    baseDish.position.set(0, activeCookBaseY, 0);
    baseDish.rotation.set(0, _baseDishCenterRotY, 0);

    conicalLid.visible = true;
    applyLidPopOff4Steps(conicalLid, activeCookBaseY, stepTime, 1.0, 2.0, seed, stepIndex, 10);
    updateClaySteamPuffs(
      claySteamPuffs,
      activeCookBaseY,
      stepTime,
      1.15,
      seed,
      stepIndex,
      steamIntensity,
      windDriftX,
      windDriftZ
    );

    // Whole onion sits grounded cleanly on the stone counter beside the burner (world y = 0.000)
    foodProps.wholeOnionMesh.visible = true;
    foodProps.wholeOnionMesh.position.set(-0.205, -cookOffsetY, 0.088);
    foodProps.wholeOnionMesh.rotation.set(0, 0.6, 0);
    foodProps.wholeOnionMesh.scale.set(1, 1, 1);

    foodProps.brothMesh.visible = false;
    foodProps.underBedMesh.visible = false;
    foodProps.paprikaInst.visible = false;
    foodProps.cuminInst.visible = false;
    foodProps.cilantroInst.visible = false;

    for (const mb of foodProps.meatballs) mb.mesh.visible = false;
    for (const dc of foodProps.dicedCubes) dc.mesh.visible = false;
    for (const eg of foodProps.eggs) eg.group.visible = false;
    for (const bb of foodProps.bubbles) bb.mesh.visible = false;
  }
  // =========================================================================
  // BEAT 2 (4s – 13s · overhead_board · PREP STATION):
  // Cedar cutting board owns center frame with all prep ingredients;
  // cooktop burner & tagine are cleanly out of frame / hidden during Prep.
  // =========================================================================
  else if (t < 13.0) {
    cedarBoard.visible = true;
    cooktopRig.root.visible = false;
    heatLevel = 'off';

    // Keep tagine & lid off the prep board / out of frame during Prep Station
    baseDish.visible = false;
    baseDish.position.set(0, 0.0, -0.55);
    baseDish.rotation.set(0, _baseDishCenterRotY, 0);

    conicalLid.visible = false;
    conicalLid.position.set(_lidOffParkedPos[0], _lidOffParkedPos[1], -0.55);
    conicalLid.rotation.set(0, _baseDishCenterRotY + 0.14, 0);

    foodProps.brothMesh.visible = false;
    foodProps.underBedMesh.visible = false;
    foodProps.paprikaInst.visible = false;
    foodProps.cuminInst.visible = false;
    foodProps.cilantroInst.visible = false;
    for (const eg of foodProps.eggs) eg.group.visible = false;
    for (const bb of foodProps.bubbles) bb.mesh.visible = false;

    // --- 2 Glossy Red Tomatoes with green calyx stars grounded on front-left board slot (4.0s – 13.0s) ---
    foodProps.prepTomatoesGroup.visible = true;
    foodProps.prepTomatoesGroup.position.set(-0.112, boardTopY, 0.088);
    foodProps.prepTomatoesGroup.rotation.set(0, 0.25, 0);
    if (stepTime < 4.25) {
      const popScale = stepTime < 4.12 ? 0.72 : 1.08;
      foodProps.prepTomatoesGroup.scale.setScalar(popScale);
      applyMovingMicroJitter(foodProps.prepTomatoesGroup, seed, stepIndex, 160, boardTopY);
    } else {
      foodProps.prepTomatoesGroup.scale.set(1, 1, 1);
    }

    // --- Ceramic Pinch Bowl with conical cumin mound grounded on back-left board slot (4.16s – 13.0s) ---
    if (stepTime >= 4.16) {
      foodProps.spicePinchBowlGroup.visible = true;
      foodProps.spicePinchBowlGroup.position.set(-0.102, boardTopY, -0.096);
      foodProps.spicePinchBowlGroup.rotation.set(0, -0.35, 0);
      if (stepTime < 4.42) {
        const popScale = stepTime < 4.28 ? 0.72 : 1.08;
        foodProps.spicePinchBowlGroup.scale.setScalar(popScale);
        applyMovingMicroJitter(foodProps.spicePinchBowlGroup, seed, stepIndex, 175, boardTopY);
      } else {
        foodProps.spicePinchBowlGroup.scale.set(1, 1, 1);
      }
    }

    // --- Whole onion -> 12 diced cubes in 3 stepped frames (4.75s – 6.25s) ---
    const onionX = -0.112;
    const onionZ = -0.015;
    if (stepTime < 4.75) {
      foodProps.wholeOnionMesh.visible = true;
      foodProps.wholeOnionMesh.position.set(onionX, boardTopY, onionZ);
      foodProps.wholeOnionMesh.rotation.set(0, 0.55, 0);
      foodProps.wholeOnionMesh.scale.set(1, 1, 1);
      for (const dc of foodProps.dicedCubes) dc.mesh.visible = false;
    } else if (stepTime < 5.25) {
      // Stepped Frame 1: Whole onion squashes & anticipates pop
      foodProps.wholeOnionMesh.visible = true;
      foodProps.wholeOnionMesh.position.set(onionX, boardTopY, onionZ);
      foodProps.wholeOnionMesh.rotation.set(0, 0.55, 0);
      foodProps.wholeOnionMesh.scale.set(1.16, 0.78, 1.16);
      applyMovingMicroJitter(foodProps.wholeOnionMesh, seed, stepIndex, 20, boardTopY);
      for (const dc of foodProps.dicedCubes) dc.mesh.visible = false;
    } else if (stepTime < 5.75) {
      // Stepped Frame 2: Whole onion pops -> 12 beveled cubes mid-burst above board
      foodProps.wholeOnionMesh.visible = false;
      for (let i = 0; i < foodProps.dicedCubes.length; i++) {
        const dc = foodProps.dicedCubes[i];
        dc.mesh.visible = true;
        const bx = onionX + (dc.prepPos.x - onionX) * 0.62;
        const bz = onionZ + (dc.prepPos.z - onionZ) * 0.62;
        const burstY = boardTopY + 0.026 + (i % 3) * 0.008;
        dc.mesh.position.set(bx, burstY, bz);
        dc.mesh.rotation.set(0.55 + (i % 4) * 0.25, dc.baseRotY + 0.9, -0.45 + (i % 3) * 0.2);
        applyMovingMicroJitter(dc.mesh, seed, stepIndex, 100 + i, boardTopY);
      }
    } else {
      // Stepped Frame 3 (5.75s – 6.25s settle) & resting (6.25s – 13.0s)
      foodProps.wholeOnionMesh.visible = false;
      const isSettling = stepTime < 6.25;
      for (let i = 0; i < foodProps.dicedCubes.length; i++) {
        const dc = foodProps.dicedCubes[i];
        dc.mesh.visible = true;
        dc.mesh.position.set(dc.prepPos.x, boardTopY, dc.prepPos.z);
        dc.mesh.rotation.set(0, dc.baseRotY, 0);
        if (isSettling) {
          applyMovingMicroJitter(dc.mesh, seed, stepIndex, 100 + i, boardTopY);
        }
      }
    }

    // --- 10 Kefta meatballs snap sequentially into a crisp 2×5 prep grid (6.5s – 11.9s) ---
    for (let i = 0; i < foodProps.meatballs.length; i++) {
      const mb = foodProps.meatballs[i];
      const [gx, gz] = KEFTA_PREP_GRID[i];
      const restY = boardTopY - mb.localMinY;
      const startT = 6.5 + i * 0.48;
      const dur = 0.42;
      const endT = startT + dur;

      if (stepTime < startT) {
        // Parked cleanly off right counter edge outside overhead crop
        mb.mesh.visible = false;
      } else if (stepTime < endT) {
        mb.mesh.visible = true;
        const u = clamp((stepTime - startT) / dur, 0, 1);
        const startX = 0.255;
        const x = startX + (gx - startX) * u;
        const arc = 4 * u * (1 - u) * 0.036;
        mb.mesh.position.set(x, restY + arc, gz);
        mb.mesh.rotation.set((1 - u) * 0.8, i * 0.72 + u * 1.4, (1 - u) * -0.9);
        applyMovingMicroJitter(mb.mesh, seed, stepIndex, 200 + i, restY);
      } else {
        mb.mesh.visible = true;
        mb.mesh.position.set(gx, restY, gz);
        mb.mesh.rotation.set(0.15 * ((i % 3) - 1), i * 0.72 + 1.4, 0.12 * ((i % 2) * 2 - 1));
      }
    }
  }
  // =========================================================================
  // BEAT 3 (13s – 24s · low_sizzle · COOK STATION):
  // Cedar board hidden; tagine seated flush on cast-iron burner grate + heat diffuser.
  // Flame ramps MEDIUM (oil warm-up) -> HIGH (sizzling onions & spices + orange bounce light).
  // All falling onions & spices stay strictly inside <= 65% of tagine inner radius.
  // =========================================================================
  else if (t < 24.0) {
    cedarBoard.visible = false;
    cooktopRig.root.visible = ctrl.showBurnerRig;
    heatLevel = ctrl.showBurnerRig ? (stepTime < 16.4 ? 'medium' : 'high') : 'off';
    foodProps.root.position.set(0, cookOffsetY, 0);

    baseDish.visible = true;
    baseDish.position.set(0, activeCookBaseY, 0);
    baseDish.rotation.set(0, _baseDishCenterRotY, 0);

    conicalLid.visible = true;
    conicalLid.position.set(_lidOffParkedPos[0], _lidOffParkedPos[1], _lidOffParkedPos[2]);
    conicalLid.rotation.set(0, _baseDishCenterRotY + 0.14, 0);

    foodProps.wholeOnionMesh.visible = false;
    foodProps.cilantroInst.visible = false;
    for (const mb of foodProps.meatballs) mb.mesh.visible = false;
    for (const eg of foodProps.eggs) eg.group.visible = false;
    for (const bb of foodProps.bubbles) bb.mesh.visible = false;

    // --- 3A: Olive oil TubeGeometry progressive pour (13.3s – 16.9s) ---
    const oilStart = 13.3;
    const oilReach = 14.25;
    const oilDrainStart = 16.1;
    const oilEnd = 16.85;
    // Lower the oil stream slightly so its tip lands right on the empty tagine dish floor!
    const emptyFloorY = burnerTopY + tagineInnerFloorLocalY(0.012);
    const oilDropOffsetY = emptyFloorY - brothSurfaceY + 0.004;

    if (stepTime >= oilStart && stepTime < oilEnd) {
      foodProps.oilStreamMesh.visible = true;
      foodProps.oilStreamMesh.position.set(0, oilDropOffsetY, 0);

      let startSeg = 0;
      let endSeg = OIL_TUBULAR_SEGS;
      if (stepTime < oilReach) {
        const p = clamp((stepTime - oilStart) / (oilReach - oilStart), 0.05, 1);
        endSeg = Math.max(2, Math.floor(p * OIL_TUBULAR_SEGS));
      } else if (stepTime >= oilDrainStart) {
        const q = clamp((stepTime - oilDrainStart) / (oilEnd - oilDrainStart), 0, 0.98);
        startSeg = Math.min(OIL_TUBULAR_SEGS - 2, Math.floor(q * OIL_TUBULAR_SEGS));
      }
      foodProps.oilStreamMesh.geometry.setDrawRange(
        startSeg * OIL_INDICES_PER_SEG,
        Math.max(0, (endSeg - startSeg) * OIL_INDICES_PER_SEG)
      );
      applyMovingMicroJitter(foodProps.oilStreamMesh, seed, stepIndex, 300);
    }

    // Golden olive oil puddle spreading on the empty dish floor before broth rises
    const brothStart = 20.4;
    const brothEnd = 23.6;
    const brothProg = smoothstep01((stepTime - brothStart) / (brothEnd - brothStart));

    if (stepTime >= oilReach - 0.1 && brothProg < 0.85) {
      const poolGrow = clamp((stepTime - (oilReach - 0.1)) / 2.2, 0.15, 1.0);
      const poolRadiusScale = 0.7 + poolGrow * 3.4;
      foodProps.splashPoolMesh.visible = true;
      foodProps.splashPoolMesh.position.set(0, emptyFloorY + 0.0012, 0.012);
      foodProps.splashPoolMesh.scale.set(poolRadiusScale, 1.0, poolRadiusScale);
    }

    // --- 3B: Simmering broth disc + under-bed scale up (20.4s – 23.6s) ---
    // Always strictly horizontal (rotation.x = -Math.PI / 2, zero X/Z tilt), clamped inside <= 82% inner rim
    if (stepTime >= brothStart) {
      const sRadial = 0.16 + brothProg * 0.84;
      const startBrothY = foodProps.tagineInnerFloorY + 0.003;
      const curBrothY = startBrothY + (brothSurfaceY - startBrothY) * brothProg;

      foodProps.underBedMesh.visible = true;
      foodProps.underBedMesh.position.set(0, curBrothY - 0.0022, 0);
      foodProps.underBedMesh.rotation.set(-Math.PI / 2, 0, 0);
      foodProps.underBedMesh.scale.set(sRadial, sRadial, 1.0);

      foodProps.brothMesh.visible = true;
      foodProps.brothMesh.position.set(0, curBrothY, 0);
      foodProps.brothMesh.rotation.set(-Math.PI / 2, 0, 0);
      foodProps.brothMesh.scale.set(sRadial, sRadial, 1.0);
    } else {
      foodProps.brothMesh.visible = false;
      foodProps.underBedMesh.visible = false;
    }

    // --- 3C: 12 diced onion cubes drop cleanly inside <= 65% of tagine inner radius (16.6s – 20.3s) ---
    for (let i = 0; i < foodProps.dicedCubes.length; i++) {
      const dc = foodProps.dicedCubes[i];
      const hopStart = 16.6 + i * 0.24;
      const hopDur = 0.52;
      const hopEnd = hopStart + hopDur;

      const [clampedX, clampedZ] = clampXZToTagineDropRadius(
        dc.taginePos.x,
        dc.taginePos.z,
        dc.size * 0.55
      );
      const rad = Math.hypot(clampedX, clampedZ);
      const panFloorY = burnerTopY + tagineInnerFloorLocalY(rad) + 0.0015;
      const targetY = panFloorY + (dc.taginePos.y - panFloorY) * brothProg;

      if (stepTime < hopStart) {
        // Hidden until released cleanly from above the open tagine (never floating on absent cutting board)
        dc.mesh.visible = false;
      } else if (stepTime < hopEnd) {
        dc.mesh.visible = true;
        const u = clamp((stepTime - hopStart) / hopDur, 0, 1);
        const easeDrop = u * u;
        const startX = clampedX * 0.55;
        const startZ = clampedZ * 0.55;
        const x = startX + (clampedX - startX) * u;
        const z = startZ + (clampedZ - startZ) * u;
        const dropStartY = burnerTopY + 0.175 + (i % 3) * 0.012;
        const y = dropStartY * (1 - easeDrop) + targetY * easeDrop;
        dc.mesh.position.set(x, y, z);
        dc.mesh.rotation.set((1 - u) * Math.PI * 1.4, dc.baseRotY + u * 1.6, (1 - u) * Math.PI * 0.9);
        applyMovingMicroJitter(dc.mesh, seed, stepIndex, 120 + i, panFloorY);
        const [jx, jz] = clampXZToTagineDropRadius(
          dc.mesh.position.x,
          dc.mesh.position.z,
          dc.size * 0.55
        );
        dc.mesh.position.x = jx;
        dc.mesh.position.z = jz;
      } else {
        dc.mesh.visible = true;
        dc.mesh.position.set(clampedX, targetY, clampedZ);
        dc.mesh.rotation.set(0.08 * ((i % 3) - 1), dc.baseRotY, 0.08 * ((i % 2) * 2 - 1));
        if (brothProg > 0 && brothProg < 0.99) {
          applyMovingMicroJitter(dc.mesh, seed, stepIndex, 120 + i, panFloorY);
        }
      }
    }

    // --- 3D: Paprika & cumin spice granules drop inside <= 65% of tagine inner radius (18.2s – 20.6s) ---
    foodProps.paprikaInst.visible = true;
    foodProps.cuminInst.visible = true;
    updateSpiceInstancedMesh(
      foodProps.paprikaInst,
      foodProps.paprikaPoints,
      burnerTopY,
      brothSurfaceY,
      stepTime,
      18.2,
      20.2,
      brothProg,
      0.0, // Keep spices grounded on pan floor/broth until meatballs & eggs arrive
      false,
      seed,
      stepIndex,
      400
    );
    updateSpiceInstancedMesh(
      foodProps.cuminInst,
      foodProps.cuminPoints,
      burnerTopY,
      brothSurfaceY,
      stepTime,
      18.6,
      20.6,
      brothProg,
      0.0,
      true,
      seed,
      stepIndex,
      500
    );
  }
  // =========================================================================
  // BEAT 4 (24s – 36s · lid_cutaway · COOK STATION):
  // Cedar board hidden; tagine seated flush on burner + heat diffuser.
  // 10 kefta meatballs drop inside <= 65% inner radius; 2 eggs drop into pockets;
  // flame lowers MED -> LOW as cutaway lid (opacity 0.35) seats while 8 bubbles rise.
  // =========================================================================
  else if (t < 36.0) {
    cedarBoard.visible = false;
    cooktopRig.root.visible = ctrl.showBurnerRig;
    heatLevel = ctrl.showBurnerRig ? 'low' : 'off';
    foodProps.root.position.set(0, cookOffsetY, 0);

    baseDish.visible = true;
    baseDish.position.set(0, activeCookBaseY, 0);
    baseDish.rotation.set(0, _baseDishCenterRotY, 0);

    foodProps.wholeOnionMesh.visible = false;
    foodProps.cilantroInst.visible = false;

    // Full simmering broth active: strictly flat horizontal at y = tagineInnerFloorY + 0.015 (zero X/Z tilt)
    foodProps.underBedMesh.visible = true;
    foodProps.underBedMesh.position.set(0, brothSurfaceY - 0.0022, 0);
    foodProps.underBedMesh.rotation.set(-Math.PI / 2, 0, 0);
    foodProps.underBedMesh.scale.set(1, 1, 1);
    foodProps.brothMesh.visible = true;
    foodProps.brothMesh.position.set(0, brothSurfaceY, 0);
    foodProps.brothMesh.rotation.set(-Math.PI / 2, 0, 0);
    foodProps.brothMesh.scale.set(1, 1, 1);

    // 12 diced onions resting cleanly inside simmering broth (clamped <= 65% inner radius)
    for (let i = 0; i < foodProps.dicedCubes.length; i++) {
      const dc = foodProps.dicedCubes[i];
      dc.mesh.visible = true;
      const [clampedX, clampedZ] = clampXZToTagineDropRadius(
        dc.taginePos.x,
        dc.taginePos.z,
        dc.size * 0.55
      );
      dc.mesh.position.set(clampedX, dc.taginePos.y, clampedZ);
      dc.mesh.rotation.set(0.08 * ((i % 3) - 1), dc.baseRotY, 0.08 * ((i % 2) * 2 - 1));
    }

    // --- 4A: 10 Kefta meatballs drop vertically inside <= 65% inner radius (24.2s – 27.6s) ---
    for (let i = 0; i < foodProps.meatballs.length; i++) {
      const mb = foodProps.meatballs[i];
      const hopStart = 24.2 + i * 0.28;
      const hopDur = 0.44;
      const hopEnd = hopStart + hopDur;

      const [clampedX, clampedZ] = clampXZToTagineDropRadius(mb.taginePos.x, mb.taginePos.z);

      if (stepTime < hopStart) {
        mb.mesh.visible = false;
      } else if (stepTime < hopEnd) {
        mb.mesh.visible = true;
        const u = clamp((stepTime - hopStart) / hopDur, 0, 1);
        const easeDrop = u * u;
        // Start slightly inward & well above the rim so the meatball drops cleanly inside <= 65% radius (zero rim clipping!)
        const startX = clampedX * 0.82;
        const startZ = clampedZ * 0.82;
        const x = startX + (clampedX - startX) * u;
        const z = startZ + (clampedZ - startZ) * u;
        const startY = burnerTopY + 0.165;
        const y = startY * (1 - easeDrop) + mb.taginePos.y * easeDrop;
        mb.mesh.position.set(x, y, z);
        mb.mesh.rotation.set(0.4 * (1 - u), i * 0.72 + u * 1.2, -0.35 * (1 - u));
        applyMovingMicroJitter(mb.mesh, seed, stepIndex, 240 + i, mb.taginePos.y);
        const [jx, jz] = clampXZToTagineDropRadius(mb.mesh.position.x, mb.mesh.position.z);
        mb.mesh.position.x = jx;
        mb.mesh.position.z = jz;
      } else {
        mb.mesh.visible = true;
        mb.mesh.position.set(clampedX, mb.taginePos.y, clampedZ);
        mb.mesh.rotation.set(0.15 * ((i % 3) - 1), i * 0.72 + 1.2, 0.12 * ((i % 2) * 2 - 1));
      }
    }

    // --- 4B: 2 Glossy eggs drop cleanly into central broth pockets (27.8s – 29.6s) ---
    for (let i = 0; i < foodProps.eggs.length; i++) {
      const eg = foodProps.eggs[i];
      const dropStart = 27.8 + i * 0.85;
      const dropDur = 0.65;
      const dropEnd = dropStart + dropDur;

      if (stepTime < dropStart) {
        eg.group.visible = false;
      } else if (stepTime < dropEnd) {
        eg.group.visible = true;
        const u = clamp((stepTime - dropStart) / dropDur, 0, 1);
        const easeDrop = u * u;
        const y = eg.taginePos.y + (1 - easeDrop) * 0.14;
        eg.group.position.set(eg.taginePos.x, y, eg.taginePos.z);
        eg.group.rotation.set(0, eg.rotY, 0);
        // Subtle tactile squash on touchdown
        const impactSquash = u > 0.8 ? 1.0 + (1.0 - (u - 0.8) / 0.2) * 0.06 : 1.0;
        eg.group.scale.set(impactSquash, 1.0 / impactSquash, impactSquash);
        applyMovingMicroJitter(eg.group, seed, stepIndex, 280 + i, eg.taginePos.y);
      } else {
        eg.group.visible = true;
        eg.group.position.copy(eg.taginePos);
        eg.group.rotation.set(0, eg.rotY, 0);
        eg.group.scale.set(1, 1, 1);
      }
    }

    // Spice granules stay cleanly seated on broth/meatballs/eggs
    const surfaceBlend = smoothstep01((stepTime - 28.8) / 0.8);
    foodProps.paprikaInst.visible = true;
    foodProps.cuminInst.visible = true;
    updateSpiceInstancedMesh(
      foodProps.paprikaInst,
      foodProps.paprikaPoints,
      burnerTopY,
      brothSurfaceY,
      stepTime,
      18.2,
      20.2,
      1.0,
      surfaceBlend,
      false,
      seed,
      stepIndex,
      400
    );
    updateSpiceInstancedMesh(
      foodProps.cuminInst,
      foodProps.cuminPoints,
      burnerTopY,
      brothSurfaceY,
      stepTime,
      18.6,
      20.6,
      1.0,
      surfaceBlend,
      true,
      seed,
      stepIndex,
      500
    );

    // --- 4C: Conical lid seats cleanly on rim (29.8s – 30.8s) -> cutaway opacity = 0.35 (when enabled) ---
    conicalLid.visible = true;
    applyLidSeat4Steps(conicalLid, activeCookBaseY, stepTime, 29.8, 30.8, seed, stepIndex, 15);
    if (!ctrl.lidCutawayEnabled) {
      lidOpacity = 1.0;
    } else if (stepTime >= 30.8) {
      lidOpacity = 0.35;
    } else if (stepTime >= 30.3) {
      // One smooth step transition into 0.35 cutaway right as lid lands
      lidOpacity = 0.65;
    } else {
      lidOpacity = 1.0;
    }

    // --- 4D: 8 Simmering bubbles rise in stepped 12 fps frames during simmer (30.6s – 36.0s) ---
    foodProps.brothMesh.renderOrder = 1;
    if (stepTime >= 30.6) {
      for (let i = 0; i < foodProps.bubbles.length; i++) {
        const bb = foodProps.bubbles[i];
        bb.mesh.visible = true;
        bb.mesh.renderOrder = 2;
        const cycle = ((stepTime - 30.6) * 0.72 + bb.phaseOffset) % 1;
        // Swell from beneath broth surface -> peak glossy dome -> pop!
        const grow =
          cycle < 0.78
            ? 0.42 + (cycle / 0.78) * 1.12
            : Math.max(0.12, 1.54 * (1 - (cycle - 0.78) / 0.22));
        const riseY = brothSurfaceY + 0.001 + cycle * bb.radius * 1.45;
        bb.mesh.position.set(bb.baseX, riseY, bb.baseZ);
        bb.mesh.scale.set(bb.radius * grow, bb.radius * grow * 0.88, bb.radius * grow);
        applyMovingMicroJitter(bb.mesh, seed, stepIndex, 600 + i, brothSurfaceY - 0.001);
      }
    } else {
      for (const bb of foodProps.bubbles) bb.mesh.visible = false;
    }
  }
  // =========================================================================
  // BEAT 5 (36s – 45s · hero_counter · COOK STATION SERVE):
  // Cedar board hidden; tagine seated flush on burner + heat diffuser (low residual glow).
  // Lid pops off to side in 4 stepped frames, fresh cilantro flakes scatter
  // in 2 stepped frames, and minimal corner badge appears:
  // "Low heat + lid on = never dry."
  // =========================================================================
  else {
    cedarBoard.visible = false;
    cooktopRig.root.visible = ctrl.showBurnerRig;
    heatLevel = ctrl.showBurnerRig ? 'low' : 'off';
    foodProps.root.position.set(0, cookOffsetY, 0);

    baseDish.visible = true;
    baseDish.position.set(0, activeCookBaseY, 0);
    baseDish.rotation.set(0, _baseDishCenterRotY, 0);

    foodProps.wholeOnionMesh.visible = false;

    // Full simmering broth + 12 diced onions + 10 meatballs + 2 glossy eggs + spices
    foodProps.underBedMesh.visible = true;
    foodProps.underBedMesh.position.set(0, brothSurfaceY - 0.0022, 0);
    foodProps.underBedMesh.rotation.set(-Math.PI / 2, 0, 0);
    foodProps.underBedMesh.scale.set(1, 1, 1);
    foodProps.brothMesh.visible = true;
    foodProps.brothMesh.position.set(0, brothSurfaceY, 0);
    foodProps.brothMesh.rotation.set(-Math.PI / 2, 0, 0);
    foodProps.brothMesh.scale.set(1, 1, 1);

    for (let i = 0; i < foodProps.dicedCubes.length; i++) {
      const dc = foodProps.dicedCubes[i];
      dc.mesh.visible = true;
      dc.mesh.position.copy(dc.taginePos);
      dc.mesh.rotation.set(0.08 * ((i % 3) - 1), dc.baseRotY, 0.08 * ((i % 2) * 2 - 1));
    }

    for (let i = 0; i < foodProps.meatballs.length; i++) {
      const mb = foodProps.meatballs[i];
      mb.mesh.visible = true;
      mb.mesh.position.copy(mb.taginePos);
      mb.mesh.rotation.set(0.15 * ((i % 3) - 1), i * 0.72 + 1.2, 0.12 * ((i % 2) * 2 - 1));
    }

    for (let i = 0; i < foodProps.eggs.length; i++) {
      const eg = foodProps.eggs[i];
      eg.group.visible = true;
      eg.group.position.copy(eg.taginePos);
      eg.group.rotation.set(0, eg.rotY, 0);
      eg.group.scale.set(1, 1, 1);
    }

    foodProps.paprikaInst.visible = true;
    foodProps.cuminInst.visible = true;
    updateSpiceInstancedMesh(
      foodProps.paprikaInst,
      foodProps.paprikaPoints,
      burnerTopY,
      brothSurfaceY,
      stepTime,
      18.2,
      20.2,
      1.0,
      1.0,
      false,
      seed,
      stepIndex,
      400
    );
    updateSpiceInstancedMesh(
      foodProps.cuminInst,
      foodProps.cuminPoints,
      burnerTopY,
      brothSurfaceY,
      stepTime,
      18.6,
      20.6,
      1.0,
      1.0,
      true,
      seed,
      stepIndex,
      500
    );

    // Gentle residual stepped simmer bubbles on the finished dish
    for (let i = 0; i < foodProps.bubbles.length; i++) {
      const bb = foodProps.bubbles[i];
      bb.mesh.visible = true;
      const cycle = ((stepTime - 30.6) * 0.55 + bb.phaseOffset) % 1;
      const grow = cycle < 0.8 ? 0.35 + (cycle / 0.8) * 0.72 : 0.25;
      const riseY = brothSurfaceY + cycle * bb.radius * 0.68;
      bb.mesh.position.set(bb.baseX, riseY, bb.baseZ);
      bb.mesh.scale.set(bb.radius * grow, bb.radius * grow * 0.82, bb.radius * grow);
    }

    // --- 5A: Solid lid pops off to the side in 4 stepped frames (36.4s – 37.4s) + steam puffs ---
    lidOpacity = 1.0;
    conicalLid.visible = true;
    applyLidPopOff4Steps(conicalLid, activeCookBaseY, stepTime, 36.4, 37.4, seed, stepIndex, 18);
    updateClaySteamPuffs(
      claySteamPuffs,
      activeCookBaseY,
      stepTime,
      36.6,
      seed,
      stepIndex,
      steamIntensity,
      windDriftX,
      windDriftZ
    );

    // --- 5B: Fresh cilantro flakes scatter in 2 stepped frames (37.8s – 38.4s) ---
    updateCilantro2Steps(
      foodProps.cilantroInst,
      foodProps.cilantroPoints,
      stepTime,
      37.8,
      38.4,
      seed,
      stepIndex
    );

    // --- 5C: Clean minimal corner badge appears once garnish lands (39.0s – 45.0s) ---
    showCornerBadge = t >= 39.0 && ctrl.showHookAndTakeawayText;
  }

  // Update heat-reactive emissive flame ring + warm PointLight bounce
  cooktopRig.setHeatLevel(heatLevel, stepIndex, seed);

  // If user manually switches to `lid_cutaway` preset override while lid is seated, honor 0.35 cutaway preview when enabled
  if (
    ctrl.lidCutawayEnabled &&
    cameraOverride === 'lid_cutaway' &&
    conicalLid.visible &&
    conicalLid.position.x < 0.05
  ) {
    lidOpacity = 0.35;
  }
  setLidCutawayOpacity(lidMaterial, lidOpacity);

  return {
    timeSec: t,
    frame30,
    stepTime,
    stepIndex,
    shotId: shot.id,
    shotLabel: shot.shortLabel,
    shotDescription: shot.description,
    activeCamera: activeCameraId,
    cameraPosition: camPos,
    cameraTarget: camTarget,
    cameraFovDeg: camCfg.fovDeg,
    dofEnabledForShot: camCfg.dofEnabled,
    lidOpacity,
    heatLevel,
    showCornerBadge,
    cornerBadgeText: MOROCCAN_CORNER_BADGE_TEXT,
  };
}
