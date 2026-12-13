import * as THREE from 'three';
import type {
  PropKind,
  PropPlacement,
  UniversalBeat,
  WorldBuildingObstacle,
} from '../types/story3d';
import { clamp, lerp, mulberry32 } from '../ink_engine/prng';
import { evaluateEasing } from '../scene3d/easing';
import { evaluateCoupledCameraPose } from '../animation/cameraCoupling';
import {
  buildExclusionCorridors,
  findCorridorCollision,
  getBuildingFootprintRadius,
  getPropFootprintRadius,
  type ExclusionCorridor,
} from './worldRules';

// ============================================================================
// SMART SIGHTLINE GUARD (ALLOW EDGE DEPTH, BAN FULL BLOCKING)
// 100% CODE-ONLY, DETERMINISTIC (ZERO Math.random())
// ============================================================================

export const SIGHTLINE_SAMPLE_TIMES = [0, 0.25, 0.5, 0.75, 1.0] as const;

/** Outer margin thresholds for permitted foreground DoF props. */
export const EDGE_DOF_MIN_ABS_NDC_X = 0.65;
export const EDGE_DOF_MAX_NDC_Y = -0.6;
export const EDGE_DOF_MAX_WIDTH_FRACTION = 0.22;

/** Central hero sightline cone half-width in NDC X around heroPos. */
export const HERO_SIGHTLINE_CONE_NDC_X = 0.55;

/** Accurate procedural half-extents [hx, hy, hz] (meters) matching propBuilder.ts. */
export const PROP_HALF_EXTENTS: Record<PropKind, [number, number, number]> = {
  crates: [0.95, 0.78, 0.62],
  streetlamp: [0.32, 1.85, 0.32],
  obelisk: [0.58, 2.2, 0.58],
  brazier: [0.42, 0.68, 0.42],
  bar_columns: [0.95, 1.45, 0.55],
  dispatch_desk: [0.85, 0.58, 0.52],
  arch_gate: [1.55, 2.15, 0.55],
  tagine: [0.16, 0.14, 0.16],
  tagine_cutaway: [0.16, 0.14, 0.16],
  skillet_pan: [0.18, 0.05, 0.16],
  stock_pot: [0.14, 0.12, 0.14],
  copper_pot: [0.12, 0.09, 0.12],
  ceramic_pot: [0.11, 0.13, 0.11],
  cutting_board: [0.22, 0.02, 0.15],
  whole_onion: [0.04, 0.045, 0.04],
  diced_onion: [0.06, 0.015, 0.05],
  whole_tomato: [0.04, 0.038, 0.04],
  diced_tomato: [0.06, 0.015, 0.05],
  whole_garlic: [0.034, 0.032, 0.034],
  diced_garlic: [0.045, 0.012, 0.04],
  kefta_meatballs: [0.09, 0.025, 0.12],
  glossy_eggs: [0.07, 0.015, 0.05],
  olive_oil_pour: [0.06, 0.12, 0.05],
  simmering_broth: [0.12, 0.015, 0.12],
  pasta_nest: [0.09, 0.03, 0.09],
  spice_garnish: [0.1, 0.01, 0.1],
  spice_pinch_bowl: [0.038, 0.022, 0.038],
  ceramic_spice_bowl: [0.042, 0.036, 0.042],
  organic_food_fallback: [0.055, 0.024, 0.05],
  parametric_moroccan_prop: [0.06, 0.032, 0.055],
};

export interface ObstacleProjectionMetrics {
  obstacleType: 'prop' | 'building';
  id: string;
  kind: string;
  minNdcX: number;
  maxNdcX: number;
  minNdcY: number;
  maxNdcY: number;
  centerNdcX: number;
  centerNdcY: number;
  frameWidthCoverage: number;
  minDepth: number;
  heroDepth: number;
  intersectsHeroRay: boolean;
  inOuterEdgeMargin: boolean;
  classification: 'behind_hero' | 'offscreen' | 'allowed_edge_dof' | 'blocking';
  reason: string;
}

export interface SightlineSampleReport {
  t: number;
  cameraPos: [number, number, number];
  cameraTarget: [number, number, number];
  heroPos: [number, number, number];
  heroNdcX: number;
  heroNdcY: number;
  blocked: boolean;
  blockingObstacles: ObstacleProjectionMetrics[];
  allowedEdgeDofProps: ObstacleProjectionMetrics[];
}

export interface SightlineAuditReport {
  beatId: string;
  heroSightlineBlocked: boolean;
  samples: SightlineSampleReport[];
  blockingObstacleIds: string[];
  allowedEdgeDofPropIds: string[];
}

export interface SightlineAdjustmentLog {
  obstacleType: 'prop' | 'building';
  id: string;
  kind: string;
  action: 'pushed_lateral' | 'reanchored_behind_hero' | 'hidden';
  fromPos: [number, number, number];
  toPos: [number, number, number];
  blockedAtTimestamps: number[];
  reason: string;
}

export interface SightlineGuardOptions {
  /** Viewport aspect ratio (width / height). Defaults to coupling aspect or 9/16 (0.5625) / 16/9. */
  aspect?: number;
  seed?: number;
}

interface AABB3 {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

function round2(n: number): number {
  return Number(n.toFixed(2));
}

function round3(n: number): number {
  return Number(n.toFixed(3));
}

function getPropAABB(prop: PropPlacement): AABB3 {
  const sc = prop.scale ?? 1;
  const base = prop.boundsHalfExtents ?? PROP_HALF_EXTENTS[prop.kind] ?? [0.6, 0.9, 0.6];
  const hx = base[0] * sc;
  const hy = base[1] * sc;
  const hz = base[2] * sc;
  const [x, y, z] = prop.pos;
  return {
    minX: x - hx,
    maxX: x + hx,
    minY: y,
    maxY: y + hy * 2,
    minZ: z - hz,
    maxZ: z + hz,
  };
}

function getBuildingAABB(bldg: WorldBuildingObstacle): AABB3 {
  const [w, h, d] = bldg.size;
  const [x, y, z] = bldg.pos;
  return {
    minX: x - w * 0.5,
    maxX: x + w * 0.5,
    minY: y,
    maxY: y + h,
    minZ: z - d * 0.5,
    maxZ: z + d * 0.5,
  };
}

/**
 * Analytical slab test for segment `origin -> end` against an axis-aligned 3D bounding box.
 */
function segmentIntersectsAABB(
  origin: THREE.Vector3,
  end: THREE.Vector3,
  box: AABB3
): boolean {
  const dx = end.x - origin.x;
  const dy = end.y - origin.y;
  const dz = end.z - origin.z;

  let tMin = 0.02;
  let tMax = 0.96;

  const checkAxis = (o: number, d: number, minB: number, maxB: number): boolean => {
    if (Math.abs(d) < 1e-8) {
      return o >= minB && o <= maxB;
    }
    let t1 = (minB - o) / d;
    let t2 = (maxB - o) / d;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    return tMin <= tMax;
  };

  if (!checkAxis(origin.x, dx, box.minX, box.maxX)) return false;
  if (!checkAxis(origin.y, dy, box.minY, box.maxY)) return false;
  if (!checkAxis(origin.z, dz, box.minZ, box.maxZ)) return false;
  return tMax >= tMin;
}

/**
 * Evaluates deterministic camera pose and hero position at normalized timestamp `t ∈ [0, 1]`.
 */
function evaluateBeatCameraAndHeroAt(
  beat: UniversalBeat,
  t: number,
  seed: number
): {
  camPos: [number, number, number];
  camTarget: [number, number, number];
  fov: number;
  heroPos: [number, number, number];
} {
  const u = clamp(t, 0, 1);

  let camPos: [number, number, number];
  let camTarget: [number, number, number];
  if (beat.cameraCoupling) {
    const coupled = evaluateCoupledCameraPose(beat, u, seed);
    if (coupled) {
      camPos = coupled.pos;
      camTarget = coupled.target;
    } else {
      const e = evaluateEasing(beat.easing || 'easeInOutCubic', u);
      camPos = [
        lerp(beat.cameraStart.pos[0], beat.cameraEnd.pos[0], e),
        lerp(beat.cameraStart.pos[1], beat.cameraEnd.pos[1], e),
        lerp(beat.cameraStart.pos[2], beat.cameraEnd.pos[2], e),
      ];
      camTarget = [
        lerp(beat.cameraStart.target[0], beat.cameraEnd.target[0], e),
        lerp(beat.cameraStart.target[1], beat.cameraEnd.target[1], e),
        lerp(beat.cameraStart.target[2], beat.cameraEnd.target[2], e),
      ];
    }
  } else {
    const e = evaluateEasing(beat.easing || 'easeInOutCubic', u);
    camPos = [
      lerp(beat.cameraStart.pos[0], beat.cameraEnd.pos[0], e),
      lerp(beat.cameraStart.pos[1], beat.cameraEnd.pos[1], e),
      lerp(beat.cameraStart.pos[2], beat.cameraEnd.pos[2], e),
    ];
    camTarget = [
      lerp(beat.cameraStart.target[0], beat.cameraEnd.target[0], e),
      lerp(beat.cameraStart.target[1], beat.cameraEnd.target[1], e),
      lerp(beat.cameraStart.target[2], beat.cameraEnd.target[2], e),
    ];
  }

  const eFov = evaluateEasing(beat.easing || 'easeInOutCubic', u);
  const fov = clamp(lerp(beat.fov, beat.fovEnd ?? beat.fov, eFov), 22, 74);

  const heroActor =
    (beat.cameraCoupling?.actorId
      ? beat.actors.find((a) => a.id === beat.cameraCoupling?.actorId)
      : undefined) ?? beat.actors[0];

  const heroPos: [number, number, number] = heroActor
    ? [
        lerp(heroActor.startPos[0], heroActor.endPos[0], u),
        lerp(heroActor.startPos[1], heroActor.endPos[1], u) + 1.15, // Hero torso/head center
        lerp(heroActor.startPos[2], heroActor.endPos[2], u),
      ]
    : [camTarget[0], camTarget[1], camTarget[2]];

  return { camPos, camTarget, fov, heroPos };
}

/**
 * Projects a single 3D AABB obstacle into camera NDC space and classifies whether it is:
 * - `behind_hero` or `offscreen` (ignored)
 * - `allowed_edge_dof` (`|ndcX| > 0.65` or `ndcY < -0.60`, and frame width coverage `< 22%`)
 * - `blocking` (enters central hero sightline cone `|ndcX| <= 0.55` around `heroPos`, hits hero ray, or covers >= 22% width)
 */
function classifyObstacleAtSample(
  obstacleType: 'prop' | 'building',
  id: string,
  kind: string,
  box: AABB3,
  camera: THREE.PerspectiveCamera,
  camPosVec: THREE.Vector3,
  heroPosVec: THREE.Vector3,
  heroNdcX: number,
  heroDepth: number
): ObstacleProjectionMetrics {
  const corners = [
    new THREE.Vector3(box.minX, box.minY, box.minZ),
    new THREE.Vector3(box.maxX, box.minY, box.minZ),
    new THREE.Vector3(box.minX, box.maxY, box.minZ),
    new THREE.Vector3(box.maxX, box.maxY, box.minZ),
    new THREE.Vector3(box.minX, box.minY, box.maxZ),
    new THREE.Vector3(box.maxX, box.minY, box.maxZ),
    new THREE.Vector3(box.minX, box.maxY, box.maxZ),
    new THREE.Vector3(box.maxX, box.maxY, box.maxZ),
  ];

  // Camera forward vector for exact depth along sightline
  const camForward = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion).normalize();
  let minDepth = Infinity;
  let maxDepth = -Infinity;
  let minNdcX = Infinity;
  let maxNdcX = -Infinity;
  let minNdcY = Infinity;
  let maxNdcY = -Infinity;

  const tmp = new THREE.Vector3();
  for (const c of corners) {
    const depth = tmp.subVectors(c, camPosVec).dot(camForward);
    if (depth < minDepth) minDepth = depth;
    if (depth > maxDepth) maxDepth = depth;

    const proj = c.clone().project(camera);
    // If a corner is behind the camera plane, clamp NDC outward so huge close objects aren't inverted
    if (depth <= 0.05) {
      const local = c.clone().applyMatrix4(camera.matrixWorldInverse);
      const sx = local.x >= 0 ? 1.5 : -1.5;
      const sy = local.y >= 0 ? 1.5 : -1.5;
      minNdcX = Math.min(minNdcX, sx);
      maxNdcX = Math.max(maxNdcX, sx);
      minNdcY = Math.min(minNdcY, sy);
      maxNdcY = Math.max(maxNdcY, sy);
    } else {
      minNdcX = Math.min(minNdcX, proj.x);
      maxNdcX = Math.max(maxNdcX, proj.x);
      minNdcY = Math.min(minNdcY, proj.y);
      maxNdcY = Math.max(maxNdcY, proj.y);
    }
  }

  const centerNdcX = (minNdcX + maxNdcX) * 0.5;
  const centerNdcY = (minNdcY + maxNdcY) * 0.5;
  const clampedMinX = clamp(minNdcX, -1, 1);
  const clampedMaxX = clamp(maxNdcX, -1, 1);
  const frameWidthCoverage = Math.max(0, (clampedMaxX - clampedMinX) / 2);

  // Check if obstacle is completely behind the hero or behind the camera
  if (maxDepth <= 0.12 || minDepth >= heroDepth - 0.22) {
    return {
      obstacleType,
      id,
      kind,
      minNdcX: round3(minNdcX),
      maxNdcX: round3(maxNdcX),
      minNdcY: round3(minNdcY),
      maxNdcY: round3(maxNdcY),
      centerNdcX: round3(centerNdcX),
      centerNdcY: round3(centerNdcY),
      frameWidthCoverage: round3(frameWidthCoverage),
      minDepth: round3(minDepth),
      heroDepth: round3(heroDepth),
      intersectsHeroRay: false,
      inOuterEdgeMargin: false,
      classification: 'behind_hero',
      reason: 'Obstacle sits behind the hero or behind camera plane.',
    };
  }

  // Off-screen horizontally or vertically
  if (maxNdcX < -1.0 || minNdcX > 1.0 || maxNdcY < -1.0 || minNdcY > 1.0) {
    return {
      obstacleType,
      id,
      kind,
      minNdcX: round3(minNdcX),
      maxNdcX: round3(maxNdcX),
      minNdcY: round3(minNdcY),
      maxNdcY: round3(maxNdcY),
      centerNdcX: round3(centerNdcX),
      centerNdcY: round3(centerNdcY),
      frameWidthCoverage: 0,
      minDepth: round3(minDepth),
      heroDepth: round3(heroDepth),
      intersectsHeroRay: false,
      inOuterEdgeMargin: true,
      classification: 'offscreen',
      reason: 'Obstacle lies outside the camera frustum.',
    };
  }

  // Ray-AABB check along sightline cone from camera to hero torso & head
  const heroHeadVec = new THREE.Vector3(heroPosVec.x, heroPosVec.y + 0.45, heroPosVec.z);
  const heroWaistVec = new THREE.Vector3(heroPosVec.x, Math.max(0.45, heroPosVec.y - 0.35), heroPosVec.z);
  const intersectsHeroRay =
    segmentIntersectsAABB(camPosVec, heroPosVec, box) ||
    segmentIntersectsAABB(camPosVec, heroHeadVec, box) ||
    segmentIntersectsAABB(camPosVec, heroWaistVec, box);

  // Outer-margin DoF check:
  // Entire visible horizontal span is strictly in outer margin (|ndcX| > 0.65)
  // OR entire vertical top stays below lower frame margin (ndcY < -0.60).
  const strictlyOuterX = minNdcX > EDGE_DOF_MIN_ABS_NDC_X || maxNdcX < -EDGE_DOF_MIN_ABS_NDC_X;
  const strictlyBottomMarginY = maxNdcY < EDGE_DOF_MAX_NDC_Y;
  const inOuterEdgeMargin = strictlyOuterX || strictlyBottomMarginY;

  // Central hero sightline cone check: |ndcX - heroNdcX| <= 0.55
  const coneMinX = heroNdcX - HERO_SIGHTLINE_CONE_NDC_X;
  const coneMaxX = heroNdcX + HERO_SIGHTLINE_CONE_NDC_X;
  const overlapsCentralConeX = maxNdcX >= coneMinX && minNdcX <= coneMaxX;
  const verticallyOverlapsHero = maxNdcY >= EDGE_DOF_MAX_NDC_Y && minNdcY <= 0.9;

  // Allow ONLY if strictly in outer frame margins AND covering < 22% frame width AND not intersecting hero ray
  if (
    inOuterEdgeMargin &&
    frameWidthCoverage < EDGE_DOF_MAX_WIDTH_FRACTION &&
    !intersectsHeroRay &&
    !(overlapsCentralConeX && verticallyOverlapsHero)
  ) {
    return {
      obstacleType,
      id,
      kind,
      minNdcX: round3(minNdcX),
      maxNdcX: round3(maxNdcX),
      minNdcY: round3(minNdcY),
      maxNdcY: round3(maxNdcY),
      centerNdcX: round3(centerNdcX),
      centerNdcY: round3(centerNdcY),
      frameWidthCoverage: round3(frameWidthCoverage),
      minDepth: round3(minDepth),
      heroDepth: round3(heroDepth),
      intersectsHeroRay: false,
      inOuterEdgeMargin: true,
      classification: 'allowed_edge_dof',
      reason: `Allowed edge DoF prop (margin ${strictlyOuterX ? '|ndcX|>0.65' : 'ndcY<-0.60'}, width ${(frameWidthCoverage * 100).toFixed(1)}% < 22%).`,
    };
  }

  // Otherwise, if it enters the central cone or exceeds 22% width or intersects hero ray, BAN IT
  if (intersectsHeroRay || (overlapsCentralConeX && verticallyOverlapsHero) || frameWidthCoverage >= EDGE_DOF_MAX_WIDTH_FRACTION) {
    const reasons: string[] = [];
    if (intersectsHeroRay) reasons.push('intersects hero sightline ray');
    if (overlapsCentralConeX && verticallyOverlapsHero) {
      reasons.push(`enters central hero cone (|ndcX|<=0.55, span [${minNdcX.toFixed(2)}, ${maxNdcX.toFixed(2)}])`);
    }
    if (frameWidthCoverage >= EDGE_DOF_MAX_WIDTH_FRACTION) {
      reasons.push(`covers ${(frameWidthCoverage * 100).toFixed(1)}% frame width (>= 22%)`);
    }
    return {
      obstacleType,
      id,
      kind,
      minNdcX: round3(minNdcX),
      maxNdcX: round3(maxNdcX),
      minNdcY: round3(minNdcY),
      maxNdcY: round3(maxNdcY),
      centerNdcX: round3(centerNdcX),
      centerNdcY: round3(centerNdcY),
      frameWidthCoverage: round3(frameWidthCoverage),
      minDepth: round3(minDepth),
      heroDepth: round3(heroDepth),
      intersectsHeroRay,
      inOuterEdgeMargin,
      classification: 'blocking',
      reason: reasons.join('; '),
    };
  }

  // Edge case: between 0.55 and 0.65 NDC X with small coverage — still disallow blocking inner-margin intrusion
  return {
    obstacleType,
    id,
    kind,
    minNdcX: round3(minNdcX),
    maxNdcX: round3(maxNdcX),
    minNdcY: round3(minNdcY),
    maxNdcY: round3(maxNdcY),
    centerNdcX: round3(centerNdcX),
    centerNdcY: round3(centerNdcY),
    frameWidthCoverage: round3(frameWidthCoverage),
    minDepth: round3(minDepth),
    heroDepth: round3(heroDepth),
    intersectsHeroRay: false,
    inOuterEdgeMargin: false,
    classification: 'blocking',
    reason: `Foreground obstacle sits inside inner margin (|ndcX| <= 0.65, span [${minNdcX.toFixed(2)}, ${maxNdcX.toFixed(2)}]).`,
  };
}

/**
 * Checks hero sightline across all 5 deterministic sample timestamps `t = 0, 0.25, 0.5, 0.75, 1.0`.
 */
export function checkBeatSightline(
  beat: UniversalBeat,
  options: SightlineGuardOptions = {}
): SightlineAuditReport {
  const aspect = options.aspect ?? beat.cameraCoupling?.aspect ?? 16 / 9;
  const seed = options.seed ?? 202612;
  const samples: SightlineSampleReport[] = [];
  const blockingIdSet = new Set<string>();
  const allowedEdgeIdSet = new Set<string>();

  const camera = new THREE.PerspectiveCamera(45, aspect, 0.1, 140);

  for (const t of SIGHTLINE_SAMPLE_TIMES) {
    const { camPos, camTarget, fov, heroPos } = evaluateBeatCameraAndHeroAt(beat, t, seed);
    camera.fov = fov;
    camera.aspect = aspect;
    camera.position.set(camPos[0], camPos[1], camPos[2]);
    camera.lookAt(camTarget[0], camTarget[1], camTarget[2]);
    camera.updateMatrixWorld(true);
    camera.updateProjectionMatrix();

    const camPosVec = new THREE.Vector3(camPos[0], camPos[1], camPos[2]);
    const heroPosVec = new THREE.Vector3(heroPos[0], heroPos[1], heroPos[2]);
    const camForward = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion).normalize();
    const heroDepth = new THREE.Vector3().subVectors(heroPosVec, camPosVec).dot(camForward);
    const heroProj = heroPosVec.clone().project(camera);

    const blockingObstacles: ObstacleProjectionMetrics[] = [];
    const allowedEdgeDofProps: ObstacleProjectionMetrics[] = [];

    for (const prop of beat.props) {
      if (prop.hidden) continue;
      const metrics = classifyObstacleAtSample(
        'prop',
        prop.id,
        prop.kind,
        getPropAABB(prop),
        camera,
        camPosVec,
        heroPosVec,
        heroProj.x,
        heroDepth
      );
      if (metrics.classification === 'blocking') {
        blockingObstacles.push(metrics);
        blockingIdSet.add(prop.id);
      } else if (metrics.classification === 'allowed_edge_dof') {
        allowedEdgeDofProps.push(metrics);
        allowedEdgeIdSet.add(prop.id);
      }
    }

    for (const bldg of beat.buildings ?? []) {
      if (bldg.hidden) continue;
      const metrics = classifyObstacleAtSample(
        'building',
        bldg.id,
        bldg.label ?? 'building',
        getBuildingAABB(bldg),
        camera,
        camPosVec,
        heroPosVec,
        heroProj.x,
        heroDepth
      );
      if (metrics.classification === 'blocking') {
        blockingObstacles.push(metrics);
        blockingIdSet.add(bldg.id);
      } else if (metrics.classification === 'allowed_edge_dof') {
        allowedEdgeDofProps.push(metrics);
        allowedEdgeIdSet.add(bldg.id);
      }
    }

    samples.push({
      t,
      cameraPos: [round2(camPos[0]), round2(camPos[1]), round2(camPos[2])],
      cameraTarget: [round2(camTarget[0]), round2(camTarget[1]), round2(camTarget[2])],
      heroPos: [round2(heroPos[0]), round2(heroPos[1]), round2(heroPos[2])],
      heroNdcX: round3(heroProj.x),
      heroNdcY: round3(heroProj.y),
      blocked: blockingObstacles.length > 0,
      blockingObstacles,
      allowedEdgeDofProps,
    });
  }

  // Remove any ID from allowedEdge if it blocked at another timestamp
  for (const bid of blockingIdSet) {
    allowedEdgeIdSet.delete(bid);
  }

  return {
    beatId: beat.id,
    heroSightlineBlocked: blockingIdSet.size > 0,
    samples,
    blockingObstacleIds: Array.from(blockingIdSet),
    allowedEdgeDofPropIds: Array.from(allowedEdgeIdSet),
  };
}

/**
 * Checks if a single obstacle is unblocked across all 5 timestamps AND outside all vehicle corridors.
 */
function isCandidatePositionClear(
  obstacleType: 'prop' | 'building',
  candidate: PropPlacement | WorldBuildingObstacle,
  beat: UniversalBeat,
  corridors: ExclusionCorridor[],
  aspect: number,
  seed: number
): boolean {
  const radius =
    obstacleType === 'prop'
      ? getPropFootprintRadius(candidate as PropPlacement)
      : getBuildingFootprintRadius(candidate as WorldBuildingObstacle);
  const pos = candidate.pos;

  // Never push a prop or building into a vehicle exclusion corridor!
  if (findCorridorCollision(pos[0], pos[2], radius, corridors, true)) {
    return false;
  }

  const box =
    obstacleType === 'prop'
      ? getPropAABB(candidate as PropPlacement)
      : getBuildingAABB(candidate as WorldBuildingObstacle);

  const camera = new THREE.PerspectiveCamera(45, aspect, 0.1, 140);
  for (const t of SIGHTLINE_SAMPLE_TIMES) {
    const { camPos, camTarget, fov, heroPos } = evaluateBeatCameraAndHeroAt(beat, t, seed);
    camera.fov = fov;
    camera.aspect = aspect;
    camera.position.set(camPos[0], camPos[1], camPos[2]);
    camera.lookAt(camTarget[0], camTarget[1], camTarget[2]);
    camera.updateMatrixWorld(true);
    camera.updateProjectionMatrix();

    const camPosVec = new THREE.Vector3(camPos[0], camPos[1], camPos[2]);
    const heroPosVec = new THREE.Vector3(heroPos[0], heroPos[1], heroPos[2]);
    const camForward = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion).normalize();
    const heroDepth = new THREE.Vector3().subVectors(heroPosVec, camPosVec).dot(camForward);
    const heroProj = heroPosVec.clone().project(camera);

    const metrics = classifyObstacleAtSample(
      obstacleType,
      candidate.id,
      obstacleType === 'prop' ? (candidate as PropPlacement).kind : 'building',
      box,
      camera,
      camPosVec,
      heroPosVec,
      heroProj.x,
      heroDepth
    );
    if (metrics.classification === 'blocking') {
      return false;
    }
  }
  return true;
}

/**
 * Smart Sightline Guard Enforcement:
 * - Preserves valid outer-margin foreground DoF props (`|ndcX| > 0.65` or `ndcY < -0.60`, width `< 22%`).
 * - Automatically pushes blocking props/buildings laterally outside the central hero sightline cone
 *   across all 5 timestamps (`t = 0, 0.25, 0.5, 0.75, 1.0`), respecting vehicle exclusion corridors.
 * - Falls back to re-anchoring behind the hero or hiding the obstacle if lateral space is unavailable.
 * - Logs every adjustment deterministically.
 */
export function enforceSightlineGuard(
  beat: UniversalBeat,
  options: SightlineGuardOptions = {}
): {
  beat: UniversalBeat;
  adjustments: SightlineAdjustmentLog[];
  report: SightlineAuditReport;
} {
  const aspect = options.aspect ?? beat.cameraCoupling?.aspect ?? 16 / 9;
  const seed = options.seed ?? 202612;
  const rng = mulberry32(seed + 7919);
  const corridors = buildExclusionCorridors(beat);
  const adjustments: SightlineAdjustmentLog[] = [];

  const initialReport = checkBeatSightline(beat, { aspect, seed });
  if (!initialReport.heroSightlineBlocked) {
    return { beat, adjustments, report: initialReport };
  }

  // Compute representative camera right & forward vectors at t = 0.5 for lateral push-out
  const mid = evaluateBeatCameraAndHeroAt(beat, 0.5, seed);
  const forwardXZ = new THREE.Vector3(
    mid.camTarget[0] - mid.camPos[0],
    0,
    mid.camTarget[2] - mid.camPos[2]
  );
  if (forwardXZ.lengthSq() < 1e-5) {
    forwardXZ.set(0, 0, -1);
  } else {
    forwardXZ.normalize();
  }
  const rightXZ = new THREE.Vector3(-forwardXZ.z, 0, forwardXZ.x).normalize();

  const resolveObstacle = <T extends PropPlacement | WorldBuildingObstacle>(
    obstacleType: 'prop' | 'building',
    obs: T
  ): T => {
    const blockedSamples = initialReport.samples.filter((s) =>
      s.blockingObstacles.some((b) => b.id === obs.id && b.obstacleType === obstacleType)
    );
    if (blockedSamples.length === 0) return obs;

    const blockedAtTimestamps = blockedSamples.map((s) => s.t);
    const firstBlock = blockedSamples[0].blockingObstacles.find(
      (b) => b.id === obs.id && b.obstacleType === obstacleType
    )!;
    const fromPos: [number, number, number] = [...obs.pos];

    // Pick preferred lateral push side based on obstacle's current NDC X (or seeded PRNG if centered)
    const primarySign =
      Math.abs(firstBlock.centerNdcX) > 0.04
        ? firstBlock.centerNdcX >= 0
          ? 1
          : -1
        : rng() >= 0.5
        ? 1
        : -1;
    const sides = [primarySign, -primarySign];

    // Try progressive lateral push steps along camera right axis
    const lateralSteps = [1.2, 2.0, 2.8, 3.8, 5.0, 6.5, 8.5, 11.0];
    for (const step of lateralSteps) {
      for (const side of sides) {
        const candidatePos: [number, number, number] = [
          round2(fromPos[0] + rightXZ.x * side * step),
          0,
          round2(fromPos[2] + rightXZ.z * side * step),
        ];
        const candidate = { ...obs, pos: candidatePos };
        if (isCandidatePositionClear(obstacleType, candidate, beat, corridors, aspect, seed)) {
          adjustments.push({
            obstacleType,
            id: obs.id,
            kind: obstacleType === 'prop' ? (obs as PropPlacement).kind : (obs as WorldBuildingObstacle).label ?? 'building',
            action: 'pushed_lateral',
            fromPos,
            toPos: candidatePos,
            blockedAtTimestamps,
            reason: `Pushed laterally ${step.toFixed(1)}m out of central hero sightline cone (${firstBlock.reason}).`,
          });
          return candidate;
        }
      }
    }

    // Fallback 1: Re-anchor behind the hero along camera forward axis
    for (const backDist of [3.2, 5.0, 7.5]) {
      for (const side of sides) {
        const candidatePos: [number, number, number] = [
          round2(mid.heroPos[0] + forwardXZ.x * backDist + rightXZ.x * side * 2.4),
          0,
          round2(mid.heroPos[2] + forwardXZ.z * backDist + rightXZ.z * side * 2.4),
        ];
        const candidate = { ...obs, pos: candidatePos };
        if (isCandidatePositionClear(obstacleType, candidate, beat, corridors, aspect, seed)) {
          adjustments.push({
            obstacleType,
            id: obs.id,
            kind: obstacleType === 'prop' ? (obs as PropPlacement).kind : (obs as WorldBuildingObstacle).label ?? 'building',
            action: 'reanchored_behind_hero',
            fromPos,
            toPos: candidatePos,
            blockedAtTimestamps,
            reason: `Re-anchored behind hero sightline plane (${firstBlock.reason}).`,
          });
          return candidate;
        }
      }
    }

    // Fallback 2: Hide obstacle so hero sightline stays 100% unoccluded
    adjustments.push({
      obstacleType,
      id: obs.id,
      kind: obstacleType === 'prop' ? (obs as PropPlacement).kind : (obs as WorldBuildingObstacle).label ?? 'building',
      action: 'hidden',
      fromPos,
      toPos: fromPos,
      blockedAtTimestamps,
      reason: `Hidden because lateral push-out could not clear hero sightline without corridor overlap (${firstBlock.reason}).`,
    });
    return { ...obs, hidden: true };
  };

  const nextProps = beat.props.map((p) => resolveObstacle('prop', p));
  const nextBuildings = beat.buildings
    ? beat.buildings.map((b) => resolveObstacle('building', b))
    : undefined;

  const updatedBeat: UniversalBeat = {
    ...beat,
    props: nextProps,
    ...(nextBuildings ? { buildings: nextBuildings } : {}),
  };

  const finalReport = checkBeatSightline(updatedBeat, { aspect, seed });
  return {
    beat: updatedBeat,
    adjustments,
    report: finalReport,
  };
}
