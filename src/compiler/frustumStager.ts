import type {
  EnvironmentArchetype,
  PropKind,
  PropPlacement,
  UniversalBeat,
} from '../types/story3d';
import { clamp, createSeededRng } from '../ink_engine/prng';

export interface ThreeLayerAudit {
  shotId: string;
  hasForeground: boolean;
  hasMidground: boolean;
  hasBackground: boolean;
  layerCount: number;
  heroThreeQuarterDeg: number;
  addedPropIds: string[];
}

const THEME_FG_PROPS: Record<string, PropKind[]> = {
  european_quay: ['streetlamp', 'crates'],
  metro_overpass: ['streetlamp', 'crates'],
  desert_ruins: ['obelisk', 'brazier'],
  studio_plaza: ['bar_columns', 'dispatch_desk'],
  corridor: ['brazier', 'crates'],
  room: ['dispatch_desk', 'crates'],
  street: ['streetlamp', 'crates'],
  outdoor_ground: ['brazier', 'streetlamp'],
};

const THEME_BG_PROPS: Record<string, PropKind[]> = {
  european_quay: ['arch_gate', 'streetlamp'],
  metro_overpass: ['arch_gate', 'obelisk'],
  desert_ruins: ['arch_gate', 'obelisk'],
  studio_plaza: ['arch_gate', 'bar_columns'],
  corridor: ['arch_gate', 'brazier'],
  room: ['arch_gate', 'bar_columns'],
  street: ['arch_gate', 'streetlamp'],
  outdoor_ground: ['arch_gate', 'obelisk'],
};

function round2(n: number): number {
  return Number(n.toFixed(2));
}

function getThemeProp(
  table: Record<string, PropKind[]>,
  env: EnvironmentArchetype,
  rng: () => number
): PropKind {
  const list = table[env] ?? ['streetlamp', 'crates'];
  return list[Math.floor(rng() * list.length) % list.length];
}

/**
 * Computes the acute angle (0..90 deg) between the actor's facing vector and
 * the vector from actor toward camera. Ideal cinematic three-quarter angle is 25..45 deg.
 */
export function computeHeroCameraAngleDeg(beat: UniversalBeat): number {
  const hero = beat.actors[0];
  if (!hero) return 35;
  const toCamX = beat.cameraStart.pos[0] - hero.startPos[0];
  const toCamZ = beat.cameraStart.pos[2] - hero.startPos[2];
  const camAngle = Math.atan2(toCamX, toCamZ);
  let diff = Math.abs(hero.facingRad - camAngle) % (Math.PI * 2);
  if (diff > Math.PI) diff = Math.PI * 2 - diff;
  return Number(((diff * 180) / Math.PI).toFixed(1));
}

/**
 * Enforces 3-layer spatial depth staging on any non-INSERT shot:
 * - FOREGROUND (0-15% of depth range, placed in outer 15% horizontal margin, `isForegroundDof: true`)
 * - MIDGROUND (hero staged at 25-45 deg three-quarter angle off camera axis)
 * - BACKGROUND (landmarks / silhouette architecture behind hero at 1.6x..2.3x hero distance)
 * Never overlaps the central hero sightline. 100% deterministic via named PRNG sub-stream.
 */
export function enforceThreeLayerStaging(
  beat: UniversalBeat,
  seed: number,
  opts: { allowSymmetry?: boolean } = {}
): { beat: UniversalBeat; audit: ThreeLayerAudit } {
  if (beat.shotSize === 'INSERT') {
    return {
      beat,
      audit: {
        shotId: beat.id,
        hasForeground: true,
        hasMidground: true,
        hasBackground: true,
        layerCount: 3,
        heroThreeQuarterDeg: computeHeroCameraAngleDeg(beat),
        addedPropIds: [],
      },
    };
  }

  const rng = createSeededRng(seed, `frustumStager:${beat.id}`);
  const cam = beat.cameraStart.pos;
  const hero = beat.actors[0];
  const focusPos: [number, number, number] = hero
    ? [hero.startPos[0], hero.startPos[1] + 1.3, hero.startPos[2]]
    : beat.cameraStart.target;

  const fx = focusPos[0] - cam[0];
  const fz = focusPos[2] - cam[2];
  const heroDist = Math.max(2.2, Math.hypot(fx, fz));
  const fwdX = fx / heroDist;
  const fwdZ = fz / heroDist;
  // Camera-right perpendicular in XZ plane
  const rightX = -fwdZ;
  const rightZ = fwdX;

  const props: PropPlacement[] = beat.props.map((p) => ({ ...p, pos: [...p.pos] as [number, number, number] }));
  const addedPropIds: string[] = [];

  // Classify existing visible props into FG / BG depth layers
  let hasFg = false;
  let hasBg = false;
  for (const p of props) {
    if (p.hidden) continue;
    const dx = p.pos[0] - cam[0];
    const dz = p.pos[2] - cam[2];
    const along = dx * fwdX + dz * fwdZ;
    if (along > 0.7 && along < heroDist * 0.58) hasFg = true;
    if (along > heroDist * 1.38) hasBg = true;
  }

  // 1. FOREGROUND edge-DoF framing prop in outer 15% horizontal margin (never blocking hero cone)
  if (!hasFg) {
    const fgDepth = clamp(heroDist * (0.28 + rng() * 0.14), 1.05, Math.max(1.2, heroDist - 1.4));
    const side = rng() > 0.5 ? 1 : -1;
    // Place well into outer 15% edge (lateral offset ~0.58..0.72 * fgDepth for 35mm-50mm lens)
    const halfSpan = fgDepth * Math.tan((clamp(beat.fov, 26, 65) * 0.5 * Math.PI) / 180) * 0.85;
    const lateral = Math.max(1.05, halfSpan * 0.92) * side;
    const fgProp: PropPlacement = {
      id: `${beat.id}-fg-frame`,
      kind: getThemeProp(THEME_FG_PROPS, beat.environment, rng),
      pos: [round2(cam[0] + fwdX * fgDepth + rightX * lateral), 0, round2(cam[2] + fwdZ * fgDepth + rightZ * lateral)],
      rotY: round2(rng() * Math.PI * 2),
      scale: round2(0.88 + rng() * 0.22),
      isForegroundDof: true,
    };
    props.push(fgProp);
    addedPropIds.push(fgProp.id);
    hasFg = true;
  }

  // 2. BACKGROUND architectural landmark behind hero (1.65x..2.25x heroDist)
  if (!hasBg) {
    const bgDepth = clamp(heroDist * (1.72 + rng() * 0.45), heroDist + 4.5, 34);
    const lateral = (rng() > 0.5 ? 1 : -1) * (1.8 + rng() * 3.2);
    const bgProp: PropPlacement = {
      id: `${beat.id}-bg-landmark`,
      kind: getThemeProp(THEME_BG_PROPS, beat.environment, rng),
      pos: [round2(cam[0] + fwdX * bgDepth + rightX * lateral), 0, round2(cam[2] + fwdZ * bgDepth + rightZ * lateral)],
      rotY: round2(Math.atan2(-fwdX, -fwdZ) + (rng() - 0.5) * 0.4),
      scale: round2(1.05 + rng() * 0.25),
    };
    props.push(bgProp);
    addedPropIds.push(bgProp.id);
    hasBg = true;
  }

  // 3. Enforce 25-45 deg three-quarter hero orientation off camera axis (unless symmetry requested)
  const actors = beat.actors.map((a, idx) => {
    if (idx !== 0 || opts.allowSymmetry) return a;
    const toCamX = cam[0] - a.startPos[0];
    const toCamZ = cam[2] - a.startPos[2];
    const camAngle = Math.atan2(toCamX, toCamZ);
    let diff = a.facingRad - camAngle;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    const absDeg = Math.abs((diff * 180) / Math.PI);
    if (absDeg < 24 || absDeg > 52) {
      const sign = diff >= 0 ? 1 : -1;
      const targetRad = camAngle + sign * ((32 + rng() * 10) * Math.PI) / 180;
      return { ...a, facingRad: round2(targetRad) };
    }
    return a;
  });

  const updatedBeat: UniversalBeat = {
    ...beat,
    actors,
    props,
  };

  return {
    beat: updatedBeat,
    audit: {
      shotId: beat.id,
      hasForeground: hasFg,
      hasMidground: actors.length > 0,
      hasBackground: hasBg,
      layerCount: (hasFg ? 1 : 0) + (actors.length > 0 ? 1 : 0) + (hasBg ? 1 : 0),
      heroThreeQuarterDeg: computeHeroCameraAngleDeg(updatedBeat),
      addedPropIds,
    },
  };
}
