import type {
  ActorPlacement,
  PropKind,
  PropPlacement,
  SpawnedInfrastructure,
  SurfaceLockType,
  UniversalBeat,
  WorldBuildingObstacle,
  WorldEntityKind,
  WorldEntityPlacement,
  WorldInfrastructureKind,
} from '../types/story3d';
import { mulberry32 } from '../ink_engine/prng';

// ============================================================================
// 1. DETERMINISTIC SEMANTIC ENTITY RULE REGISTRY (100% CODE-ONLY)
// ============================================================================

export interface WorldEntityRule {
  kind: WorldEntityKind;
  requires: WorldInfrastructureKind[];
  surfaceLock: SurfaceLockType;
  /** Full exclusion corridor width in meters (half-width = clearanceWidth / 2 on each side of spline). */
  clearanceWidth: number;
  isVehicle: boolean;
}

export const WORLD_ENTITY_RULES: Record<WorldEntityKind, WorldEntityRule> = {
  train: {
    kind: 'train',
    requires: ['rails', 'gravel_bed'],
    surfaceLock: 'rail_spline',
    clearanceWidth: 4.5,
    isVehicle: true,
  },
  car: {
    kind: 'car',
    requires: ['road_lane'],
    surfaceLock: 'road_spline',
    clearanceWidth: 3.6,
    isVehicle: true,
  },
  truck: {
    kind: 'truck',
    requires: ['road_lane'],
    surfaceLock: 'road_spline',
    clearanceWidth: 3.6,
    isVehicle: true,
  },
  boat: {
    kind: 'boat',
    requires: ['water_plane'],
    surfaceLock: 'water_surface',
    clearanceWidth: 4.0,
    isVehicle: true,
  },
  streetlamp: {
    kind: 'streetlamp',
    requires: ['sidewalk_edge'],
    surfaceLock: 'ground',
    clearanceWidth: 1.2,
    isVehicle: false,
  },
  bench: {
    kind: 'bench',
    requires: ['sidewalk_edge'],
    surfaceLock: 'ground',
    clearanceWidth: 1.2,
    isVehicle: false,
  },
};

export interface ExclusionCorridor {
  entityId: string;
  entityKind: WorldEntityKind;
  isVehicle: boolean;
  surfaceLock: SurfaceLockType;
  spline: Array<[number, number, number]>;
  clearanceWidth: number;
  halfWidth: number;
}

export interface WorldRulesAdjustment {
  targetType: 'infrastructure' | 'building' | 'prop' | 'actor';
  id: string;
  action: 'spawned_infrastructure' | 'pushed_outside_corridor';
  entityId: string;
  fromPos?: [number, number, number];
  toPos?: [number, number, number];
  reason: string;
}

export interface MissingInfrastructureIssue {
  beatId: string;
  entityId: string;
  entityKind: WorldEntityKind;
  missingKind: WorldInfrastructureKind;
  detail: string;
}

export interface CorridorIntersectionIssue {
  beatId: string;
  targetType: 'building' | 'prop' | 'actor';
  targetId: string;
  entityId: string;
  entityKind: WorldEntityKind;
  distanceMeters: number;
  requiredMinDistanceMeters: number;
  detail: string;
}

export interface WorldRulesAuditResult {
  passed: boolean;
  missingInfrastructure: MissingInfrastructureIssue[];
  corridorIntersections: CorridorIntersectionIssue[];
  corridors: ExclusionCorridor[];
}

export const DEFAULT_PROP_FOOTPRINT_RADIUS: Record<PropKind, number> = {
  crates: 0.95,
  streetlamp: 0.35,
  obelisk: 0.72,
  brazier: 0.45,
  bar_columns: 1.05,
  dispatch_desk: 0.85,
  arch_gate: 1.6,
  tagine: 0.16,
  tagine_cutaway: 0.16,
  skillet_pan: 0.18,
  stock_pot: 0.15,
  copper_pot: 0.12,
  ceramic_pot: 0.11,
  cutting_board: 0.24,
  whole_onion: 0.04,
  diced_onion: 0.06,
  whole_tomato: 0.04,
  diced_tomato: 0.06,
  whole_garlic: 0.035,
  diced_garlic: 0.045,
  kefta_meatballs: 0.11,
  glossy_eggs: 0.07,
  olive_oil_pour: 0.06,
  simmering_broth: 0.12,
  pasta_nest: 0.09,
  spice_garnish: 0.1,
  spice_pinch_bowl: 0.04,
  ceramic_spice_bowl: 0.044,
  organic_food_fallback: 0.055,
  parametric_moroccan_prop: 0.06,
};

const ACTOR_FOOTPRINT_RADIUS = 0.42;
const CORRIDOR_PUSH_MARGIN = 0.25;

function round2(n: number): number {
  return Number(n.toFixed(2));
}

function surfaceElevationForLock(lock: SurfaceLockType): number {
  switch (lock) {
    case 'rail_spline':
    case 'road_spline':
    case 'water_surface':
    case 'ground':
    default:
      return 0;
  }
}

/**
 * Computes exact closest point on a 2D XZ polyline spline to point (px, pz),
 * returning distance, closest point, and unit perpendicular normal pointing away from the spline.
 */
export function distanceToSplineXZ(
  px: number,
  pz: number,
  spline: Array<[number, number, number]>
): {
  dist: number;
  closestX: number;
  closestZ: number;
  normalX: number;
  normalZ: number;
  segDirX: number;
  segDirZ: number;
} {
  if (spline.length === 0) {
    return {
      dist: Infinity,
      closestX: 0,
      closestZ: 0,
      normalX: 0,
      normalZ: 1,
      segDirX: 1,
      segDirZ: 0,
    };
  }
  if (spline.length === 1) {
    const [ax, , az] = spline[0];
    const dx = px - ax;
    const dz = pz - az;
    const dist = Math.hypot(dx, dz);
    return {
      dist,
      closestX: ax,
      closestZ: az,
      normalX: dist > 1e-5 ? dx / dist : 0,
      normalZ: dist > 1e-5 ? dz / dist : 1,
      segDirX: 1,
      segDirZ: 0,
    };
  }

  let bestDist = Infinity;
  let bestCx = spline[0][0];
  let bestCz = spline[0][2];
  let bestDirX = 1;
  let bestDirZ = 0;

  for (let i = 0; i < spline.length - 1; i++) {
    const [ax, , az] = spline[i];
    const [bx, , bz] = spline[i + 1];
    const vx = bx - ax;
    const vz = bz - az;
    const lenSq = vx * vx + vz * vz;
    const len = Math.sqrt(lenSq);
    const t = lenSq > 1e-8 ? Math.max(0, Math.min(1, ((px - ax) * vx + (pz - az) * vz) / lenSq)) : 0;
    const cx = ax + t * vx;
    const cz = az + t * vz;
    const d = Math.hypot(px - cx, pz - cz);
    if (d < bestDist) {
      bestDist = d;
      bestCx = cx;
      bestCz = cz;
      bestDirX = len > 1e-5 ? vx / len : 1;
      bestDirZ = len > 1e-5 ? vz / len : 0;
    }
  }

  // Right-hand perpendicular to segment direction in XZ
  const perpX = -bestDirZ;
  const perpZ = bestDirX;
  const dx = px - bestCx;
  const dz = pz - bestCz;
  const sideDot = dx * perpX + dz * perpZ;

  let normalX: number;
  let normalZ: number;
  if (bestDist > 1e-4) {
    normalX = dx / bestDist;
    normalZ = dz / bestDist;
  } else {
    const sign = sideDot < 0 ? -1 : 1;
    normalX = perpX * sign;
    normalZ = perpZ * sign;
  }

  return {
    dist: bestDist,
    closestX: bestCx,
    closestZ: bestCz,
    normalX,
    normalZ,
    segDirX: bestDirX,
    segDirZ: bestDirZ,
  };
}

/**
 * Extracts all hard exclusion corridors from a beat's `worldEntities`.
 */
export function buildExclusionCorridors(beat: UniversalBeat): ExclusionCorridor[] {
  const entities = beat.worldEntities ?? [];
  return entities.map((entity) => {
    const rule = WORLD_ENTITY_RULES[entity.kind];
    const surfaceLock = entity.surfaceLock ?? rule.surfaceLock;
    const clearanceWidth = entity.clearanceWidth ?? rule.clearanceWidth;
    const lockedY = surfaceElevationForLock(surfaceLock);
    const lockedSpline: Array<[number, number, number]> = entity.spline.map(([x, , z]) => [
      round2(x),
      lockedY,
      round2(z),
    ]);
    return {
      entityId: entity.id,
      entityKind: entity.kind,
      isVehicle: rule.isVehicle,
      surfaceLock,
      spline: lockedSpline,
      clearanceWidth,
      halfWidth: clearanceWidth * 0.5,
    };
  });
}

/**
 * Returns the exact footprint radius in XZ for a prop placement.
 */
export function getPropFootprintRadius(prop: PropPlacement): number {
  const sc = prop.scale ?? 1;
  if (prop.boundsHalfExtents) {
    return Math.hypot(prop.boundsHalfExtents[0], prop.boundsHalfExtents[2]) * sc;
  }
  return (DEFAULT_PROP_FOOTPRINT_RADIUS[prop.kind] ?? 0.7) * sc;
}

/**
 * Returns the XZ footprint radius for a building obstacle.
 */
export function getBuildingFootprintRadius(bldg: WorldBuildingObstacle): number {
  return Math.max(bldg.size[0], bldg.size[2]) * 0.5;
}

/**
 * Checks whether an XZ point + radius intersects any vehicle exclusion corridor.
 */
export function findCorridorCollision(
  x: number,
  z: number,
  radius: number,
  corridors: ExclusionCorridor[],
  vehiclesOnly = true
): {
  corridor: ExclusionCorridor;
  dist: number;
  requiredDist: number;
  normalX: number;
  normalZ: number;
  closestX: number;
  closestZ: number;
} | null {
  for (const corridor of corridors) {
    if (vehiclesOnly && !corridor.isVehicle) continue;
    const sample = distanceToSplineXZ(x, z, corridor.spline);
    const requiredDist = corridor.halfWidth + radius;
    if (sample.dist < requiredDist - 1e-3) {
      return {
        corridor,
        dist: sample.dist,
        requiredDist,
        normalX: sample.normalX,
        normalZ: sample.normalZ,
        closestX: sample.closestX,
        closestZ: sample.closestZ,
      };
    }
  }
  return null;
}

function pushPointOutsideCorridors(
  pos: [number, number, number],
  radius: number,
  corridors: ExclusionCorridor[],
  rng: () => number,
  vehiclesOnly = false
): {
  pos: [number, number, number];
  pushed: boolean;
  triggerEntityId: string | null;
} {
  let x = pos[0];
  let z = pos[2];
  let pushed = false;
  let triggerEntityId: string | null = null;

  for (let pass = 0; pass < 6; pass++) {
    let hitAny = false;
    for (const corridor of corridors) {
      if (vehiclesOnly && !corridor.isVehicle) continue;
      const sample = distanceToSplineXZ(x, z, corridor.spline);
      const minSafeDist = corridor.halfWidth + radius + CORRIDOR_PUSH_MARGIN;
      if (sample.dist < corridor.halfWidth + radius - 1e-3) {
        hitAny = true;
        pushed = true;
        triggerEntityId = triggerEntityId ?? corridor.entityId;

        let nx = sample.normalX;
        let nz = sample.normalZ;
        if (sample.dist < 1e-3) {
          // Deterministic seeded PRNG tie-breaker when dead-center on spline
          const side = rng() >= 0.5 ? 1 : -1;
          nx = -sample.segDirZ * side;
          nz = sample.segDirX * side;
        }

        x = sample.closestX + nx * minSafeDist;
        z = sample.closestZ + nz * minSafeDist;
      }
    }
    if (!hitAny) break;
  }

  return {
    pos: [round2(x), 0, round2(z)],
    pushed,
    triggerEntityId,
  };
}

/**
 * Stage 1 & 2 Semantic Dependency + Hard Exclusion Corridor Solver:
 * 1. Auto-spawns ALL `requires` infrastructure along each entity's exact spline BEFORE buildings, props, or characters.
 * 2. Locks entity splines to their semantic `surfaceLock`.
 * 3. Carves hard `clearanceWidth` exclusion corridors along every spline and pushes colliding buildings,
 *    props, and character paths strictly outside the corridor so nothing can ever clip through a train, car, or track.
 */
export function resolveWorldRulesForBeat(
  beat: UniversalBeat,
  seed = 202612
): {
  beat: UniversalBeat;
  infrastructure: SpawnedInfrastructure[];
  corridors: ExclusionCorridor[];
  adjustments: WorldRulesAdjustment[];
} {
  const rng = mulberry32(seed);
  const adjustments: WorldRulesAdjustment[] = [];
  const rawEntities: WorldEntityPlacement[] = beat.worldEntities ?? [];

  // -------------------------------------------------------------------------
  // PHASE A: AUTO-SPAWN ALL REQUIRED INFRASTRUCTURE FIRST (spawnOrder 0..N-1)
  // -------------------------------------------------------------------------
  const normalizedEntities: WorldEntityPlacement[] = [];
  const existingInfra = [...(beat.infrastructure ?? [])];
  const spawnedInfra: SpawnedInfrastructure[] = [];
  let spawnOrderCursor = 0;

  for (const entity of rawEntities) {
    const rule = WORLD_ENTITY_RULES[entity.kind];
    const surfaceLock = entity.surfaceLock ?? rule.surfaceLock;
    const clearanceWidth = entity.clearanceWidth ?? rule.clearanceWidth;
    const lockedY = surfaceElevationForLock(surfaceLock);
    const lockedSpline: Array<[number, number, number]> = entity.spline.map(([x, , z]) => [
      round2(x),
      lockedY,
      round2(z),
    ]);

    normalizedEntities.push({
      ...entity,
      surfaceLock,
      clearanceWidth,
      spline: lockedSpline,
    });

    for (const reqKind of rule.requires) {
      const infraId = `infra-${entity.id}-${reqKind}`;
      const already = existingInfra.find(
        (inf) => inf.forEntityId === entity.id && inf.kind === reqKind
      );
      const width =
        reqKind === 'gravel_bed'
          ? round2(clearanceWidth * 1.12)
          : reqKind === 'rails'
          ? 1.435 // Standard gauge rails
          : round2(clearanceWidth);

      const entry: SpawnedInfrastructure = already
        ? {
            ...already,
            surfaceLock,
            spline: lockedSpline,
            width: already.width > 0 ? already.width : width,
            spawnOrder: spawnOrderCursor++,
          }
        : {
            id: infraId,
            kind: reqKind,
            forEntityId: entity.id,
            surfaceLock,
            spline: lockedSpline,
            width,
            spawnOrder: spawnOrderCursor++,
          };

      spawnedInfra.push(entry);
      if (!already) {
        adjustments.push({
          targetType: 'infrastructure',
          id: entry.id,
          action: 'spawned_infrastructure',
          entityId: entity.id,
          reason: `Auto-spawned required "${reqKind}" along ${entity.kind} spline (${surfaceLock}, width ${entry.width}m) before buildings/props/characters.`,
        });
      }
    }
  }

  // Keep any extra manually provided infrastructure items not tied to a normalized entity
  for (const inf of existingInfra) {
    if (!spawnedInfra.some((s) => s.id === inf.id)) {
      spawnedInfra.push({ ...inf, spawnOrder: spawnOrderCursor++ });
    }
  }

  const normalizedBeatWithInfra: UniversalBeat = {
    ...beat,
    worldEntities: normalizedEntities,
    infrastructure: spawnedInfra,
  };
  const corridors = buildExclusionCorridors(normalizedBeatWithInfra);

  if (corridors.length === 0) {
    return {
      beat: normalizedBeatWithInfra,
      infrastructure: spawnedInfra,
      corridors,
      adjustments,
    };
  }

  // -------------------------------------------------------------------------
  // PHASE B: PUSH BUILDINGS OUTSIDE HARD EXCLUSION CORRIDORS
  // -------------------------------------------------------------------------
  const resolvedBuildings: WorldBuildingObstacle[] | undefined = beat.buildings
    ? beat.buildings.map((bldg) => {
        const radius = getBuildingFootprintRadius(bldg);
        const res = pushPointOutsideCorridors(bldg.pos, radius, corridors, rng, false);
        if (res.pushed) {
          adjustments.push({
            targetType: 'building',
            id: bldg.id,
            action: 'pushed_outside_corridor',
            entityId: res.triggerEntityId ?? 'corridor',
            fromPos: [...bldg.pos],
            toPos: [...res.pos],
            reason: `Building "${bldg.id}" intersected ${res.triggerEntityId} exclusion corridor; pushed laterally outside clearanceWidth.`,
          });
        }
        return {
          ...bldg,
          pos: res.pos,
        };
      })
    : undefined;

  // -------------------------------------------------------------------------
  // PHASE C: PUSH PROPS OUTSIDE HARD EXCLUSION CORRIDORS
  // -------------------------------------------------------------------------
  const resolvedProps: PropPlacement[] = beat.props.map((prop) => {
    // Exclude a prop from its own streetlamp/bench entity corridor if IDs match
    const applicableCorridors = corridors.filter((c) => c.entityId !== prop.id);
    const radius = getPropFootprintRadius(prop);
    const res = pushPointOutsideCorridors(prop.pos, radius, applicableCorridors, rng, false);
    if (res.pushed) {
      adjustments.push({
        targetType: 'prop',
        id: prop.id,
        action: 'pushed_outside_corridor',
        entityId: res.triggerEntityId ?? 'corridor',
        fromPos: [...prop.pos],
        toPos: [...res.pos],
        reason: `Prop "${prop.id}" (${prop.kind}) intersected ${res.triggerEntityId} exclusion corridor; pushed outside clearanceWidth.`,
      });
    }
    return {
      ...prop,
      pos: res.pos,
    };
  });

  // -------------------------------------------------------------------------
  // PHASE D: PUSH CHARACTERS (START, END, AND FULL TRAJECTORY) OUTSIDE CORRIDORS
  // -------------------------------------------------------------------------
  const resolvedActors: ActorPlacement[] = beat.actors.map((actor) => {
    const startRes = pushPointOutsideCorridors(
      actor.startPos,
      ACTOR_FOOTPRINT_RADIUS,
      corridors,
      rng,
      false
    );
    const endRes = pushPointOutsideCorridors(
      actor.endPos,
      ACTOR_FOOTPRINT_RADIUS,
      corridors,
      rng,
      false
    );

    let nextStart = startRes.pos;
    let nextEnd = endRes.pos;
    let pushed = startRes.pushed || endRes.pushed;
    let triggerId = startRes.triggerEntityId ?? endRes.triggerEntityId;

    // Also ensure the character's linear movement path does not slice across a vehicle corridor
    const sampleTs = [0.25, 0.5, 0.75];
    for (const corridor of corridors) {
      if (!corridor.isVehicle) continue;
      let pathCrosses = false;
      for (const t of sampleTs) {
        const mx = nextStart[0] + (nextEnd[0] - nextStart[0]) * t;
        const mz = nextStart[2] + (nextEnd[2] - nextStart[2]) * t;
        const check = distanceToSplineXZ(mx, mz, corridor.spline);
        if (check.dist < corridor.halfWidth + ACTOR_FOOTPRINT_RADIUS - 1e-3) {
          pathCrosses = true;
          break;
        }
      }
      if (pathCrosses) {
        // Keep actor strictly on the same side as startPos
        const startSample = distanceToSplineXZ(nextStart[0], nextStart[2], corridor.spline);
        const minSafe = corridor.halfWidth + ACTOR_FOOTPRINT_RADIUS + CORRIDOR_PUSH_MARGIN;
        const sideSign =
          (nextStart[0] - startSample.closestX) * (-startSample.segDirZ) +
            (nextStart[2] - startSample.closestZ) * startSample.segDirX >=
          0
            ? 1
            : -1;
        const endSample = distanceToSplineXZ(nextEnd[0], nextEnd[2], corridor.spline);
        nextEnd = [
          round2(endSample.closestX + -endSample.segDirZ * sideSign * minSafe),
          0,
          round2(endSample.closestZ + endSample.segDirX * sideSign * minSafe),
        ];
        pushed = true;
        triggerId = triggerId ?? corridor.entityId;
      }
    }

    if (pushed) {
      adjustments.push({
        targetType: 'actor',
        id: actor.id,
        action: 'pushed_outside_corridor',
        entityId: triggerId ?? 'corridor',
        fromPos: [...actor.startPos],
        toPos: [...nextStart],
        reason: `Character "${actor.id}" intersected ${triggerId} exclusion corridor; relocated outside clearanceWidth.`,
      });
    }

    return {
      ...actor,
      startPos: nextStart,
      endPos: nextEnd,
    };
  });

  return {
    beat: {
      ...normalizedBeatWithInfra,
      ...(resolvedBuildings ? { buildings: resolvedBuildings } : {}),
      props: resolvedProps,
      actors: resolvedActors,
    },
    infrastructure: spawnedInfra,
    corridors,
    adjustments,
  };
}

/**
 * Deterministic Logic Checker Audit for Semantic World Rules:
 * (a) Every entity in `beat.worldEntities` has ALL required infrastructure spawned along its spline.
 * (b) Zero buildings, props, or characters intersect any vehicle exclusion corridor (`train`, `car`, `truck`, `boat`).
 */
export function auditBeatWorldRules(beat: UniversalBeat): WorldRulesAuditResult {
  const missingInfrastructure: MissingInfrastructureIssue[] = [];
  const corridorIntersections: CorridorIntersectionIssue[] = [];
  const entities = beat.worldEntities ?? [];
  const infraList = beat.infrastructure ?? [];
  const corridors = buildExclusionCorridors(beat);

  // Assertion (a): Required infrastructure spawned for every semantic world entity
  for (const entity of entities) {
    const rule = WORLD_ENTITY_RULES[entity.kind];
    if (!rule) continue;
    for (const reqKind of rule.requires) {
      const matched = infraList.find(
        (inf) =>
          inf.forEntityId === entity.id &&
          inf.kind === reqKind &&
          Array.isArray(inf.spline) &&
          inf.spline.length >= Math.min(2, entity.spline.length)
      );
      if (!matched) {
        missingInfrastructure.push({
          beatId: beat.id,
          entityId: entity.id,
          entityKind: entity.kind,
          missingKind: reqKind,
          detail: `Entity "${entity.id}" (${entity.kind}) requires "${reqKind}" (${rule.surfaceLock}) spawned along its spline.`,
        });
      }
    }
  }

  // Assertion (b): Zero buildings, props, or characters intersect any vehicle exclusion corridor
  const vehicleCorridors = corridors.filter((c) => c.isVehicle);
  if (vehicleCorridors.length > 0) {
    for (const bldg of beat.buildings ?? []) {
      if (bldg.hidden) continue;
      const radius = getBuildingFootprintRadius(bldg);
      const hit = findCorridorCollision(bldg.pos[0], bldg.pos[2], radius, vehicleCorridors, true);
      if (hit) {
        corridorIntersections.push({
          beatId: beat.id,
          targetType: 'building',
          targetId: bldg.id,
          entityId: hit.corridor.entityId,
          entityKind: hit.corridor.entityKind,
          distanceMeters: round2(hit.dist),
          requiredMinDistanceMeters: round2(hit.requiredDist),
          detail: `Building "${bldg.id}" is ${hit.dist.toFixed(2)}m from ${hit.corridor.entityKind} "${hit.corridor.entityId}" spline (needs >= ${hit.requiredDist.toFixed(2)}m for ${hit.corridor.clearanceWidth}m corridor).`,
        });
      }
    }

    for (const prop of beat.props) {
      if (prop.hidden) continue;
      const radius = getPropFootprintRadius(prop);
      const hit = findCorridorCollision(prop.pos[0], prop.pos[2], radius, vehicleCorridors, true);
      if (hit) {
        corridorIntersections.push({
          beatId: beat.id,
          targetType: 'prop',
          targetId: prop.id,
          entityId: hit.corridor.entityId,
          entityKind: hit.corridor.entityKind,
          distanceMeters: round2(hit.dist),
          requiredMinDistanceMeters: round2(hit.requiredDist),
          detail: `Prop "${prop.id}" (${prop.kind}) is ${hit.dist.toFixed(2)}m from ${hit.corridor.entityKind} "${hit.corridor.entityId}" spline (needs >= ${hit.requiredDist.toFixed(2)}m).`,
        });
      }
    }

    const trajectorySamples = [0, 0.25, 0.5, 0.75, 1.0];
    for (const actor of beat.actors) {
      for (const t of trajectorySamples) {
        const ax = actor.startPos[0] + (actor.endPos[0] - actor.startPos[0]) * t;
        const az = actor.startPos[2] + (actor.endPos[2] - actor.startPos[2]) * t;
        const hit = findCorridorCollision(ax, az, ACTOR_FOOTPRINT_RADIUS, vehicleCorridors, true);
        if (hit) {
          corridorIntersections.push({
            beatId: beat.id,
            targetType: 'actor',
            targetId: actor.id,
            entityId: hit.corridor.entityId,
            entityKind: hit.corridor.entityKind,
            distanceMeters: round2(hit.dist),
            requiredMinDistanceMeters: round2(hit.requiredDist),
            detail: `Character "${actor.id}" at t=${t.toFixed(2)} is ${hit.dist.toFixed(2)}m from ${hit.corridor.entityKind} "${hit.corridor.entityId}" spline (needs >= ${hit.requiredDist.toFixed(2)}m).`,
          });
          break;
        }
      }
    }
  }

  return {
    passed: missingInfrastructure.length === 0 && corridorIntersections.length === 0,
    missingInfrastructure,
    corridorIntersections,
    corridors,
  };
}
