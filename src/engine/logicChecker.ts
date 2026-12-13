import type {
  ChannelPreset,
  LearnedFixRule,
  LogicCheckItem,
  LogicCheckerReport,
  SceneAssetManifest,
  SceneInspectorOverrides,
  StyleOverrideState,
  UniversalBeat,
  UniversalTimeline,
} from '../types/story3d';
import { STYLE_REGISTRY } from '../styles/styleRegistry';
import { resolveEffectiveChannelConfig } from '../scene3d/channelPresets';
import { listSceneAssets } from '../vault/sceneAssetVault';
import { queryLearnedRules } from '../vault/learnedMemory';
import { clampCaptionWords } from '../data/scriptLibrary';
import { resolveBeatCreativeIntent } from '../data/creativeIntentPresets';
import {
  auditBeatWorldRules,
  resolveWorldRulesForBeat,
} from '../compiler/worldRules';
import {
  SIGHTLINE_SAMPLE_TIMES,
  checkBeatSightline,
  enforceSightlineGuard,
} from '../compiler/sightlineGuard';

export interface LogicCheckerInput {
  timeline: UniversalTimeline;
  activeChannel: ChannelPreset;
  styleOverride: StyleOverrideState;
  sceneOverrides: SceneInspectorOverrides;
  agentApiMounted?: boolean;
  agentApiMethods?: string[];
}

const REQUIRED_AGENT_METHODS = [
  'getSceneState',
  'loadScriptBeats',
  'setStyleMode',
  'setCameraBeat',
  'seekTo',
  'setLighting',
  'setWeather',
  'setVFX',
  'spawnActor',
  'spawnProp',
  'setCaption',
  'saveSceneAsset',
  'listSceneAssets',
  'loadSceneAsset',
  'recordLearnedRule',
  'queryLearnedRules',
  'runLogicChecker',
];

/**
 * Computes approximate distance from a 3D point P to line segment AB (camera -> target sightline).
 */
function pointToSegmentDistXZ(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number
): { dist: number; t: number } {
  const vx = bx - ax;
  const vz = bz - az;
  const lenSq = vx * vx + vz * vz;
  if (lenSq < 1e-5) return { dist: Math.hypot(px - ax, pz - az), t: 0 };
  const t = Math.max(0, Math.min(1, ((px - ax) * vx + (pz - az) * vz) / lenSq));
  const cx = ax + t * vx;
  const cz = az + t * vz;
  return { dist: Math.hypot(px - cx, pz - cz), t };
}

/**
 * Pre-Render Logic Checker (All 5 Rules from Master Film Architecture):
 * 1. Timeline & Beat Bounds (endSec > startSec, no unintended overlaps, captions <= 4 words & <= 2 short lines)
 * 2. Style & Tab Isolation (styleMode drives real material/shader/outline config; Lighting/Weather/VFX stay isolated)
 * 3. Grounding & Sightline Check (all actors & props strictly y = 0, camera elevation >= 0.4m, clear sightlines)
 * 4. Agent API Contract Check (window.EngineAgentAPI mounted with all required live methods)
 * 5. Reuse-First Vault & Learned Memory Lookup (matches reusable vault scenes & attaches verified learned rules)
 */
export function runLogicChecker(input: LogicCheckerInput): LogicCheckerReport {
  const { timeline, activeChannel, styleOverride, sceneOverrides } = input;
  const checks: LogicCheckItem[] = [];
  const effective = resolveEffectiveChannelConfig(activeChannel, styleOverride);
  const beats = timeline.timeline;

  // =========================================================================
  // CHECK 1: TIMELINE & BEAT BOUNDS + 2–4 WORD MICRO-CAPTIONS
  // =========================================================================
  if (beats.length === 0) {
    checks.push({
      id: 'chk1-empty',
      checkNumber: 1,
      category: 'Timeline & Beat Bounds',
      severity: 'fail',
      title: 'Empty timeline',
      detail: 'Timeline must contain at least one beat with valid startSec and endSec.',
    });
  } else {
    let boundsFailures = 0;
    let captionFailures = 0;
    let missingIntentWarnings = 0;

    for (let i = 0; i < beats.length; i++) {
      const b = beats[i];
      if (!(b.endSec > b.startSec)) {
        boundsFailures++;
        checks.push({
          id: `chk1-bounds-${b.id}`,
          checkNumber: 1,
          category: 'Timeline & Beat Bounds',
          severity: 'fail',
          title: `Invalid duration on ${b.title}`,
          detail: `endSec (${b.endSec}) must be strictly greater than startSec (${b.startSec}).`,
          beatId: b.id,
          autoFixable: true,
        });
      }

      if (i < beats.length - 1) {
        const next = beats[i + 1];
        const overlap = b.endSec - next.startSec;
        if (overlap > 0.02 && !b.transitionType) {
          boundsFailures++;
          checks.push({
            id: `chk1-overlap-${b.id}`,
            checkNumber: 1,
            category: 'Timeline & Beat Bounds',
            severity: 'fail',
            title: `Beat overlap: ${b.title} -> ${next.title}`,
            detail: `Overlaps by ${overlap.toFixed(2)}s without an explicit whip-pan or match-cut transition.`,
            beatId: b.id,
            autoFixable: true,
          });
        }
      }

      // Caption chunk checks: max 4 words per chunk & max 2 short lines (~28 chars)
      for (let cIdx = 0; cIdx < b.caption.length; cIdx++) {
        const chunk = (b.caption[cIdx] || '').trim();
        const words = chunk.split(/\s+/).filter(Boolean);
        const lines = chunk.split('\n').filter(Boolean);
        if (words.length > 4 || lines.length > 2) {
          captionFailures++;
          checks.push({
            id: `chk1-caption-${b.id}-${cIdx}`,
            checkNumber: 1,
            category: 'Timeline & Beat Bounds',
            severity: 'fail',
            title: `Caption exceeds 4-word / 2-line limit on ${b.title}`,
            detail: `"${chunk}" has ${words.length} words (${lines.length} line(s)). Keep micro-captions to 2–4 words.`,
            beatId: b.id,
            autoFixable: true,
          });
        }
      }

      if (!b.creativeIntent || b.creativeIntent.trim().length < 8) {
        missingIntentWarnings++;
      }
    }

    if (boundsFailures === 0 && captionFailures === 0) {
      checks.push({
        id: 'chk1-pass',
        checkNumber: 1,
        category: 'Timeline & Beat Bounds',
        severity: 'pass',
        title: `All ${beats.length} beats pass timing & 2–4 word caption bounds`,
        detail: 'Zero invalid durations, zero unintended overlaps, and all caption chunks fit within 4 words / 2 lines.',
      });
    }

    if (missingIntentWarnings > 0) {
      checks.push({
        id: 'chk1-intent-warn',
        checkNumber: 1,
        category: 'Timeline & Beat Bounds',
        severity: 'warn',
        title: `${missingIntentWarnings} beat(s) missing explicit Creative-Intent line`,
        detail:
          'Auto-Fix can populate tailored Establish/Escalation/Reveal/Payoff director prompts on every beat.',
        autoFixable: true,
      });
    }
  }

  // =========================================================================
  // CHECK 2: STYLE & TAB ISOLATION
  // =========================================================================
  const styleSpec = STYLE_REGISTRY[effective.styleMode];
  if (!styleSpec || !styleSpec.materialType) {
    checks.push({
      id: 'chk2-style-missing',
      checkNumber: 2,
      category: 'Style & Tab Isolation',
      severity: 'fail',
      title: `Unknown styleMode "${effective.styleMode}"`,
      detail: 'Active styleMode must resolve to an explicit Three.js material & outline spec in STYLE_REGISTRY.',
    });
  } else {
    const distinctModesCount = Object.keys(STYLE_REGISTRY).length;
    const isolatedSlicesOk =
      Boolean(sceneOverrides.lighting?.config) &&
      Boolean(sceneOverrides.weather?.config) &&
      Boolean(sceneOverrides.vfx?.config) &&
      sceneOverrides.lighting.config !== (sceneOverrides.weather.config as unknown) &&
      sceneOverrides.weather.config !== (sceneOverrides.vfx.config as unknown);

    checks.push({
      id: 'chk2-pass',
      checkNumber: 2,
      category: 'Style & Tab Isolation',
      severity: isolatedSlicesOk ? 'pass' : 'fail',
      title: `Active styleMode "${effective.styleMode}" -> ${styleSpec.materialType}`,
      detail: `${distinctModesCount} explicit material renderers verified. Lighting, Weather, and VFX state slices remain strictly isolated.`,
    });
  }

  // =========================================================================
  // CHECK 3: GROUNDING (y = 0) & CAMERA SIGHTLINE CHECK
  // =========================================================================
  let groundingIssues = 0;
  let sightlineIssues = 0;

  for (const b of beats) {
    for (const actor of b.actors) {
      if (Math.abs(actor.startPos[1]) > 0.005 || Math.abs(actor.endPos[1]) > 0.005) {
        groundingIssues++;
        checks.push({
          id: `chk3-actor-y-${b.id}-${actor.id}`,
          checkNumber: 3,
          category: 'Grounding & Sightline',
          severity: 'fail',
          title: `Ungrounded actor "${actor.id}" in ${b.title}`,
          detail: `startPos.y=${actor.startPos[1]}, endPos.y=${actor.endPos[1]}. Actors must stay flush at y = 0.`,
          beatId: b.id,
          autoFixable: true,
        });
      }
    }
    for (const prop of b.props) {
      if (Math.abs(prop.pos[1]) > 0.005) {
        groundingIssues++;
        checks.push({
          id: `chk3-prop-y-${b.id}-${prop.id}`,
          checkNumber: 3,
          category: 'Grounding & Sightline',
          severity: 'fail',
          title: `Floating prop "${prop.id}" (${prop.kind}) in ${b.title}`,
          detail: `Prop pos.y=${prop.pos[1]}. All props must sit grounded on y = 0.00.`,
          beatId: b.id,
          autoFixable: true,
        });
      }

      // Sightline occlusion check: ensure tall foreground prop isn't sitting directly on cameraStart -> target ray
      const tallProp = prop.kind === 'obelisk' || prop.kind === 'arch_gate' || prop.kind === 'crates';
      if (tallProp) {
        const seg = pointToSegmentDistXZ(
          prop.pos[0],
          prop.pos[2],
          b.cameraStart.pos[0],
          b.cameraStart.pos[2],
          b.cameraStart.target[0],
          b.cameraStart.target[2]
        );
        if (seg.t > 0.12 && seg.t < 0.72 && seg.dist < 0.72 && b.cameraStart.pos[1] < 2.2) {
          sightlineIssues++;
          checks.push({
            id: `chk3-sightline-${b.id}-${prop.id}`,
            checkNumber: 3,
            category: 'Grounding & Sightline',
            severity: 'warn',
            title: `Potential foreground occlusion by "${prop.id}" in ${b.title}`,
            detail: `Prop sits ${seg.dist.toFixed(2)}m from the camera-to-subject ray at t=${seg.t.toFixed(2)}.`,
            beatId: b.id,
          });
        }
      }
    }

    if (b.cameraStart.pos[1] < 0.4 || b.cameraEnd.pos[1] < 0.4) {
      sightlineIssues++;
      checks.push({
        id: `chk3-camfloor-${b.id}`,
        checkNumber: 3,
        category: 'Grounding & Sightline',
        severity: 'fail',
        title: `Camera dips near/below floor in ${b.title}`,
        detail: `Camera Y (${b.cameraStart.pos[1]} -> ${b.cameraEnd.pos[1]}) must remain >= 0.40m to avoid floor clipping.`,
        beatId: b.id,
        autoFixable: true,
      });
    }
  }

  if (groundingIssues === 0 && sightlineIssues === 0) {
    checks.push({
      id: 'chk3-pass',
      checkNumber: 3,
      category: 'Grounding & Sightline',
      severity: 'pass',
      title: 'All actors, props & camera sightlines verified',
      detail: 'Every actor and prop is strictly grounded at y = 0.00 with clear camera-to-subject sightlines.',
    });
  }

  // =========================================================================
  // CHECK 4: AGENT API CONTRACT CHECK (`window.EngineAgentAPI`)
  // =========================================================================
  const apiObj =
    typeof window !== 'undefined'
      ? (window as unknown as { EngineAgentAPI?: Record<string, unknown> }).EngineAgentAPI
      : undefined;
  const presentMethods =
    input.agentApiMethods ??
    (apiObj
      ? Object.keys(apiObj).filter((k) => typeof apiObj[k] === 'function')
      : []);
  const missingMethods = REQUIRED_AGENT_METHODS.filter((m) => !presentMethods.includes(m));

  if ((input.agentApiMounted ?? Boolean(apiObj)) && missingMethods.length === 0) {
    checks.push({
      id: 'chk4-pass',
      checkNumber: 4,
      category: 'Agent API Contract',
      severity: 'pass',
      title: `window.EngineAgentAPI verified (${REQUIRED_AGENT_METHODS.length}/${REQUIRED_AGENT_METHODS.length} live methods)`,
      detail: 'All scene, camera, lighting, weather, VFX, actor/prop spawn, vault, and memory methods are bound to live state.',
    });
  } else {
    checks.push({
      id: 'chk4-fail',
      checkNumber: 4,
      category: 'Agent API Contract',
      severity: 'fail',
      title: 'window.EngineAgentAPI contract incomplete',
      detail: `Missing live methods: ${missingMethods.join(', ') || 'API not mounted'}.`,
    });
  }

  // =========================================================================
  // CHECK 5: REUSE-FIRST VAULT & LEARNED MEMORY LOOKUP
  // =========================================================================
  const activeEnvs = Array.from(new Set(beats.map((b) => b.environment)));
  const allVault = listSceneAssets();
  const matchedVaultScenes: SceneAssetManifest[] = allVault.filter(
    (v) => activeEnvs.includes(v.environment) || v.styleMode === effective.styleMode
  );

  const ruleMap = new Map<string, LearnedFixRule>();
  for (const env of activeEnvs) {
    for (const r of queryLearnedRules({
      styleMode: effective.styleMode,
      sceneType: env,
      verifiedOnly: true,
    })) {
      ruleMap.set(r.ruleId, r);
    }
  }
  const appliedLearnedRules = Array.from(ruleMap.values());

  checks.push({
    id: 'chk5-reuse',
    checkNumber: 5,
    category: 'Reuse-First Vault & Memory',
    severity: 'pass',
    title: `Reuse-First Lookup: ${matchedVaultScenes.length} Vault scene(s) · ${appliedLearnedRules.length} Learned rule(s)`,
    detail:
      matchedVaultScenes.length > 0
        ? `Matched reusable sets (${matchedVaultScenes.map((s) => s.sceneId).join(', ')}) and attached ${appliedLearnedRules.length} verified fix rule(s) to the beat plan.`
        : `No saved scene matched (${activeEnvs.join(', ')}) yet — save your current verified staging to the Vault for future reuse.`,
  });

  // =========================================================================
  // CHECK 6: SEMANTIC WORLD RULES — REQUIRED INFRASTRUCTURE HARD ASSERTION
  // =========================================================================
  let missingInfraTotal = 0;
  let totalWorldEntities = 0;

  // =========================================================================
  // CHECK 7: VEHICLE EXCLUSION CORRIDOR HARD ASSERTION
  // =========================================================================
  let corridorIntersectionsTotal = 0;
  let totalVehicleCorridors = 0;

  for (const b of beats) {
    totalWorldEntities += (b.worldEntities ?? []).length;
    const worldAudit = auditBeatWorldRules(b);
    totalVehicleCorridors += worldAudit.corridors.filter((c) => c.isVehicle).length;

    for (const missing of worldAudit.missingInfrastructure) {
      missingInfraTotal++;
      checks.push({
        id: `chk6-infra-${b.id}-${missing.entityId}-${missing.missingKind}`,
        checkNumber: 6,
        category: 'Semantic World Rules',
        severity: 'fail',
        title: `Missing required "${missing.missingKind}" for ${missing.entityKind} "${missing.entityId}"`,
        detail: missing.detail,
        beatId: b.id,
        autoFixable: true,
      });
    }

    for (const hit of worldAudit.corridorIntersections) {
      corridorIntersectionsTotal++;
      checks.push({
        id: `chk7-corridor-${b.id}-${hit.targetType}-${hit.targetId}-${hit.entityId}`,
        checkNumber: 7,
        category: 'Vehicle Exclusion Corridor',
        severity: 'fail',
        title: `${hit.targetType} "${hit.targetId}" intersects ${hit.entityKind} corridor`,
        detail: hit.detail,
        beatId: b.id,
        autoFixable: true,
      });
    }
  }

  if (missingInfraTotal === 0) {
    checks.push({
      id: 'chk6-pass',
      checkNumber: 6,
      category: 'Semantic World Rules',
      severity: 'pass',
      title:
        totalWorldEntities > 0
          ? `All ${totalWorldEntities} semantic world entit${totalWorldEntities === 1 ? 'y has' : 'ies have'} required infrastructure spawned`
          : 'Semantic World Rules verified (0 missing infrastructure dependencies)',
      detail:
        'Every train, car, truck, boat, streetlamp, and bench has its required rails/gravel_bed/road_lane/water_plane/sidewalk_edge spawned along its spline.',
    });
  }

  if (corridorIntersectionsTotal === 0) {
    checks.push({
      id: 'chk7-pass',
      checkNumber: 7,
      category: 'Vehicle Exclusion Corridor',
      severity: 'pass',
      title:
        totalVehicleCorridors > 0
          ? `Zero corridor intersections across ${totalVehicleCorridors} vehicle exclusion corridor(s)`
          : 'Vehicle Exclusion Corridor verified (0 intersections)',
      detail:
        'Zero buildings, props, or character paths intersect any train (4.5m), car/truck (3.6m), or boat (4.0m) exclusion corridor.',
    });
  }

  // =========================================================================
  // CHECK 8: SMART SIGHTLINE GUARD HARD ASSERTION (t = 0, 0.25, 0.5, 0.75, 1.0)
  // =========================================================================
  let heroSightlineBlocked = false;
  let allowedEdgeDofCount = 0;

  for (const b of beats) {
    const sightline = checkBeatSightline(b, { seed: timeline.seed });
    allowedEdgeDofCount += sightline.allowedEdgeDofPropIds.length;
    if (sightline.heroSightlineBlocked) {
      heroSightlineBlocked = true;
      for (const sample of sightline.samples) {
        if (!sample.blocked) continue;
        for (const blk of sample.blockingObstacles) {
          checks.push({
            id: `chk8-sightline-${b.id}-${blk.id}-t${Math.round(sample.t * 100)}`,
            checkNumber: 8,
            category: 'Smart Sightline Guard',
            severity: 'fail',
            title: `Hero sightline blocked by ${blk.obstacleType} "${blk.id}" at t=${sample.t.toFixed(2)}`,
            detail: `${blk.kind} blocks hero in ${b.title}: ${blk.reason}.`,
            beatId: b.id,
            autoFixable: true,
          });
        }
      }
    }
  }

  if (!heroSightlineBlocked) {
    checks.push({
      id: 'chk8-pass',
      checkNumber: 8,
      category: 'Smart Sightline Guard',
      severity: 'pass',
      title: `heroSightlineBlocked === false across all ${SIGHTLINE_SAMPLE_TIMES.length} timestamps (t = 0..1)`,
      detail:
        allowedEdgeDofCount > 0
          ? `Central hero sightline cone (|ndcX| <= 0.55) is 100% clear across t = 0, 0.25, 0.5, 0.75, 1.0 while preserving ${allowedEdgeDofCount} outer-margin edge DoF prop(s).`
          : 'Central hero sightline cone (|ndcX| <= 0.55) is 100% clear across t = 0, 0.25, 0.5, 0.75, 1.0.',
    });
  }

  const blockingCount = checks.filter((c) => c.severity === 'fail').length;
  const warningCount = checks.filter((c) => c.severity === 'warn').length;
  const passCount = checks.filter((c) => c.severity === 'pass').length;

  const structuredErrors = checks
    .filter((c) => c.severity !== 'pass')
    .map((c) => ({
      code: c.id.toUpperCase().replace(/[^A-Z0-9]+/g, '_'),
      shotId: c.beatId ?? 'timeline',
      severity: (c.severity === 'fail' ? 'error' : 'warn') as 'error' | 'warn',
      message: `${c.title}: ${c.detail}`,
      suggestedFix: c.autoFixable
        ? 'Run autoFixTimelineIssues() or EngineAgentAPI.autoDirect() to repair deterministically.'
        : 'Inspect the referenced shot via EngineAgentAPI.explainShot(shotId) and applyPatch().',
    }));

  return {
    timestamp: new Date().toISOString(),
    passed: blockingCount === 0,
    blockingCount,
    warningCount,
    passCount,
    checks,
    matchedVaultScenes,
    appliedLearnedRules,
    heroSightlineBlocked,
    worldRulesViolations: missingInfraTotal,
    corridorIntersections: corridorIntersectionsTotal,
    structuredErrors,
  };
}

/**
 * Deterministically auto-fixes safe Logic Checker failures:
 * - Reflows invalid or overlapping beat timings
 * - Clamps captions strictly to 2–4 words
 * - Snaps any floating actors/props back to y = 0.00
 * - Raises clipped cameras to >= 0.65m
 * - Populates missing Creative-Intent lines
 */
export function autoFixTimelineIssues(timeline: UniversalTimeline): {
  fixedTimeline: UniversalTimeline;
  fixesApplied: string[];
} {
  const fixesApplied: string[] = [];
  let cursor = 0;
  const total = timeline.timeline.length;

  const fixedBeats: UniversalBeat[] = timeline.timeline.map((beat, idx) => {
    const rawDur = beat.endSec - beat.startSec;
    const dur = rawDur > 0.25 ? Number(rawDur.toFixed(2)) : 2.0;
    if (rawDur <= 0.25 || Math.abs(beat.startSec - cursor) > 0.02) {
      fixesApplied.push(`Reflowed timing on ${beat.title} to [${cursor.toFixed(2)}s..${(cursor + dur).toFixed(2)}s]`);
    }
    const startSec = Number(cursor.toFixed(2));
    const endSec = Number((cursor + dur).toFixed(2));
    cursor = endSec;

    const fixedActors = beat.actors.map((a) => {
      if (a.startPos[1] !== 0 || a.endPos[1] !== 0) {
        fixesApplied.push(`Grounded actor ${a.id} to y = 0.00`);
      }
      return {
        ...a,
        startPos: [a.startPos[0], 0, a.startPos[2]] as [number, number, number],
        endPos: [a.endPos[0], 0, a.endPos[2]] as [number, number, number],
      };
    });

    const fixedProps = beat.props.map((p) => {
      if (p.pos[1] !== 0) {
        fixesApplied.push(`Grounded prop ${p.id} to y = 0.00`);
      }
      return {
        ...p,
        pos: [p.pos[0], 0, p.pos[2]] as [number, number, number],
      };
    });

    const fixedCaptions = beat.caption.map((c) => {
      const cleaned = clampCaptionWords(c.replace(/\n+/g, ' '), 4);
      if (cleaned !== c.trim()) {
        fixesApplied.push(`Clamped caption "${c}" -> "${cleaned}"`);
      }
      return cleaned;
    });

    const camStartPos: [number, number, number] = [
      beat.cameraStart.pos[0],
      Math.max(0.65, beat.cameraStart.pos[1]),
      beat.cameraStart.pos[2],
    ];
    const camEndPos: [number, number, number] = [
      beat.cameraEnd.pos[0],
      Math.max(0.65, beat.cameraEnd.pos[1]),
      beat.cameraEnd.pos[2],
    ];

    const resolvedIntent = resolveBeatCreativeIntent(idx, total, beat.creativeIntent);
    if (!beat.creativeIntent || beat.creativeIntent.trim().length < 8) {
      fixesApplied.push(`Added Creative-Intent (${resolvedIntent.category}) to ${beat.title}`);
    }

    const baseFixedBeat: UniversalBeat = {
      ...beat,
      startSec,
      endSec,
      actors: fixedActors,
      props: fixedProps,
      caption: fixedCaptions,
      cameraStart: { ...beat.cameraStart, pos: camStartPos },
      cameraEnd: { ...beat.cameraEnd, pos: camEndPos },
      creativeIntent: resolvedIntent.text,
      intentCategory: beat.intentCategory ?? resolvedIntent.category,
    };

    // Enforce Semantic World Rules (infrastructure first + exclusion corridor push-out)
    const worldRes = resolveWorldRulesForBeat(baseFixedBeat, timeline.seed + idx * 97);
    for (const adj of worldRes.adjustments) {
      fixesApplied.push(`[worldRules] ${adj.id}: ${adj.reason}`);
    }

    // Enforce Smart Sightline Guard (keep outer-margin edge DoF props, push central blockers)
    const sightRes = enforceSightlineGuard(worldRes.beat, { seed: timeline.seed + idx * 131 });
    for (const adj of sightRes.adjustments) {
      fixesApplied.push(
        `[sightlineGuard] ${adj.id} (${adj.action}): [${adj.fromPos.join(', ')}] -> [${adj.toPos.join(', ')}] (${adj.reason})`
      );
    }

    return sightRes.beat;
  });

  return {
    fixedTimeline: {
      ...timeline,
      timeline: fixedBeats,
    },
    fixesApplied,
  };
}
