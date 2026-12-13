import {
  ENGINE_VERSION,
  TIMELINE_SCHEMA_VERSION,
  type CameraFeelPreset,
  type ChannelId,
  type ChannelPreset,
  type EngineFeatureFlags,
  type UniversalBeat,
  type UniversalTimeline,
} from '../types/story3d';
import { clamp, createSeededRng } from '../ink_engine/prng';
import {
  CHANNEL_PRESETS,
  DEFAULT_QA_THRESHOLDS,
  V2_FEATURE_FLAGS_ON,
} from '../scene3d/channelPresets';
import {
  assembleScriptToTimeline,
  type RawScriptBeatInput,
} from '../compiler/sceneAssembler';
import { enforceThreeLayerStaging } from '../compiler/frustumStager';
import { applyCameraFeelToBeat } from '../animation/cameraFeel';
import { applyShotGrammarAndRetention } from '../compiler/shotGrammar';
import { resolveWorldRulesForBeat } from '../compiler/worldRules';
import { enforceSightlineGuard } from '../compiler/sightlineGuard';
import { computeTimelineHash, validateTimelineSchema } from './timelineSchema';
import { evaluateShotFlatness, runFullQASuite, type ShotFlatnessMetrics } from './qaSuite';

export interface AutoDirectOptions {
  seed?: number;
  fps?: number;
  maxTriesPerShot?: number;
  minScore?: number;
  aspectMode?: '9:16' | '16:9';
  loopFriendlyShorts?: boolean;
  featureFlags?: Partial<EngineFeatureFlags>;
  title?: string;
}

export interface NeedsHumanEntry {
  shotId: string;
  failedMetric: string;
  value: number;
  threshold: number;
  bestAttemptSeed: number;
}

export interface AutoDirectCompactReport {
  timelineHash: string;
  profile: ChannelId;
  shots: number;
  passed: number;
  autoFixed: number;
  overallScore: number;
  needsHuman: NeedsHumanEntry[];
}

export interface AutoDirectResult {
  report: AutoDirectCompactReport;
  timeline: UniversalTimeline;
  mutationLog: Array<{ shotId: string; attempt: number; mutation: string; score: number }>;
}

const MUTATION_FEELS: CameraFeelPreset[] = [
  'parallax_orbit',
  'truck_lateral',
  'dolly_push_settle',
  'crane_rise',
  'handheld_doc',
  'dolly_zoom',
  'whip_pan_blur',
];

function mutateBeatCandidate(
  beat: UniversalBeat,
  attempt: number,
  baseSeed: number,
  aspect: number
): { candidate: UniversalBeat; label: string } {
  const mutationSeed = (baseSeed + attempt * 7919) >>> 0;
  const rng = createSeededRng(mutationSeed, `autoDirect:${beat.id}:${attempt}`);
  const preset = MUTATION_FEELS[(attempt - 1) % MUTATION_FEELS.length];
  const fStopChoices = [2.0, 2.2, 2.4, 2.8, 1.8];
  const focalChoices = [35, 40, 28, 45, 32];
  const nextFStop = fStopChoices[(attempt - 1) % fStopChoices.length];
  const nextFocal = focalChoices[(attempt - 1) % focalChoices.length];

  // Deep-clone mutable beat fields
  let cand: UniversalBeat = {
    ...beat,
    mutationSeed,
    actors: beat.actors.map((a) => ({
      ...a,
      startPos: [...a.startPos] as [number, number, number],
      endPos: [...a.endPos] as [number, number, number],
    })),
    props: beat.props.map((p) => ({
      ...p,
      pos: [...p.pos] as [number, number, number],
    })),
    cameraStart: {
      pos: [...beat.cameraStart.pos] as [number, number, number],
      target: [...beat.cameraStart.target] as [number, number, number],
    },
    cameraEnd: {
      pos: [...beat.cameraEnd.pos] as [number, number, number],
      target: [...beat.cameraEnd.target] as [number, number, number],
    },
    physicalCamera: {
      focalLengthMm: nextFocal,
      sensorWidthMm: 36,
      fStop: nextFStop,
      maxCoCPx: 18,
    },
    lighting: {
      ...(beat.lighting ?? {}),
      keyIntensity: Number((2.55 + rng() * 0.45).toFixed(2)),
      ambientFill: Number((0.72 + rng() * 0.16).toFixed(2)),
      rimIntensity: Number((1.75 + rng() * 0.55).toFixed(2)),
    },
  };

  // Re-solve 3-layer staging, camera translation, world rules, and sightline guard
  cand = enforceThreeLayerStaging(cand, mutationSeed).beat;
  cand = applyCameraFeelToBeat(cand, mutationSeed, {
    aspect,
    presetOverride: preset,
  }).beat;
  cand = resolveWorldRulesForBeat(cand, mutationSeed).beat;
  cand = enforceSightlineGuard(cand, { aspect, seed: mutationSeed }).beat;

  return {
    candidate: cand,
    label: `${preset}/${nextFocal}mm/f${nextFStop}`,
  };
}

/**
 * Autonomous In-App Director Loop (zero LLM calls).
 * Compiles any script into a depth-rich, DoF-enabled, shot-grammar-compliant timeline,
 * runs bounded deterministic mutation retries (default maxTriesPerShot=8) on any shot
 * scoring below threshold, and returns a compact <400-token report with `needsHuman` only.
 */
export function runAutonomousDirector(
  scriptInput: string | RawScriptBeatInput[],
  profileId: ChannelId = 'shorts_kinetic_v1',
  opts: AutoDirectOptions = {}
): AutoDirectResult {
  const channel: ChannelPreset = CHANNEL_PRESETS[profileId] ?? CHANNEL_PRESETS.shorts_kinetic_v1;
  const seed = opts.seed ?? 202612;
  const maxTries = clamp(opts.maxTriesPerShot ?? 8, 1, 12);
  const minScore = opts.minScore ?? channel.channelDna?.qaThresholds.minFlatnessScore ?? DEFAULT_QA_THRESHOLDS.minFlatnessScore;
  const aspectMode = opts.aspectMode ?? (profileId === 'longform_cinema_v1' ? '16:9' : '9:16');
  const aspect = aspectMode === '16:9' ? 16 / 9 : 9 / 16;

  const features: EngineFeatureFlags = {
    ...V2_FEATURE_FLAGS_ON,
    ...(channel.channelDna?.features ?? {}),
    ...(opts.featureFlags ?? {}),
    loopFriendlyShorts: opts.loopFriendlyShorts ?? (profileId === 'shorts_kinetic_v1'),
  };

  // 1. Deterministic script assembly
  const assembled = assembleScriptToTimeline(scriptInput, {
    channelId: channel.id,
    styleMode: channel.styleMode,
    fps: opts.fps ?? 24,
    title: opts.title,
    autoVaultOnPass: false,
  });

  // 2. Apply Shot Grammar, Hook Optimizer, Retention Interrupts & Long-Form Pacing Guard
  const grammarPass = applyShotGrammarAndRetention(
    {
      ...assembled.timeline,
      seed,
      engineVersion: ENGINE_VERSION,
      schemaVersion: TIMELINE_SCHEMA_VERSION,
      aspectMode,
      featureFlags: features,
    },
    { loopFriendlyShorts: features.loopFriendlyShorts }
  );

  const mutationLog: AutoDirectResult['mutationLog'] = [];
  const finalBeats: UniversalBeat[] = [];
  const needsHuman: NeedsHumanEntry[] = [];
  let passedCount = 0;
  let autoFixedCount = 0;
  let totalScore = 0;

  // 3. Per-shot bounded deterministic solve -> score -> mutate -> keep best loop
  for (let i = 0; i < grammarPass.timeline.timeline.length; i++) {
    const rawBeat = grammarPass.timeline.timeline[i];
    const shotSeed = (seed + i * 1009) >>> 0;

    // Initial v2 solve (3-layer staging + cameraFeel + worldRules + sightlineGuard)
    let bestBeat = enforceThreeLayerStaging(rawBeat, shotSeed).beat;
    bestBeat = applyCameraFeelToBeat(bestBeat, shotSeed, { aspect }).beat;
    bestBeat = resolveWorldRulesForBeat(bestBeat, shotSeed).beat;
    bestBeat = enforceSightlineGuard(bestBeat, { aspect, seed: shotSeed }).beat;

    let bestMetrics = evaluateShotFlatness(bestBeat, channel, seed, features);
    let bestSeed = shotSeed;
    let wasAutoFixed = false;

    if (bestMetrics.flatnessScore < minScore) {
      for (let attempt = 1; attempt <= maxTries; attempt++) {
        const { candidate, label } = mutateBeatCandidate(rawBeat, attempt, shotSeed, aspect);
        const m = evaluateShotFlatness(candidate, channel, seed, features);
        mutationLog.push({
          shotId: rawBeat.id,
          attempt,
          mutation: label,
          score: m.flatnessScore,
        });
        if (m.flatnessScore > bestMetrics.flatnessScore) {
          bestBeat = candidate;
          bestMetrics = m;
          bestSeed = candidate.mutationSeed ?? shotSeed;
        }
        if (bestMetrics.flatnessScore >= minScore) {
          wasAutoFixed = true;
          break;
        }
      }
    }

    finalBeats.push(bestBeat);
    totalScore += bestMetrics.flatnessScore;

    if (bestMetrics.flatnessScore >= minScore) {
      passedCount++;
      if (wasAutoFixed) autoFixedCount++;
    } else {
      const topFail = bestMetrics.failedMetrics[0] ?? {
        metric: 'flatnessScore',
        value: bestMetrics.flatnessScore,
        threshold: minScore,
      };
      needsHuman.push({
        shotId: bestBeat.id,
        failedMetric: topFail.metric,
        value: topFail.value,
        threshold: topFail.threshold,
        bestAttemptSeed: bestSeed,
      });
    }
  }

  const finalTimeline: UniversalTimeline = {
    ...grammarPass.timeline,
    timeline: finalBeats,
  };
  const timelineHash = computeTimelineHash(finalTimeline);
  const overallScore = finalBeats.length
    ? Number((totalScore / finalBeats.length).toFixed(1))
    : 0;

  return {
    report: {
      timelineHash,
      profile: channel.id,
      shots: finalBeats.length,
      passed: passedCount,
      autoFixed: autoFixedCount,
      overallScore,
      needsHuman,
    },
    timeline: finalTimeline,
    mutationLog,
  };
}

/**
 * "Why is this shot flat?" diagnostic returning the top 3 failing depth/DoF metrics
 * with current value, threshold, and exact JSON parameter to mutate.
 */
export function explainShotFlatness(
  timeline: UniversalTimeline,
  channel: ChannelPreset,
  shotId: string
): {
  shotId: string;
  found: boolean;
  flatnessScore: number;
  top3Failures: Array<{ metric: string; value: number; threshold: number; paramHint: string }>;
  metrics?: ShotFlatnessMetrics;
} {
  const beat = timeline.timeline.find((b) => b.id === shotId);
  if (!beat) {
    return { shotId, found: false, flatnessScore: 0, top3Failures: [] };
  }
  const metrics = evaluateShotFlatness(beat, channel, timeline.seed, timeline.featureFlags);
  return {
    shotId,
    found: true,
    flatnessScore: metrics.flatnessScore,
    top3Failures: metrics.failedMetrics.slice(0, 3),
    metrics,
  };
}

/** Token-minimizing summary (<500 tokens) for AI Supervisor agents. */
export function buildProjectSummary(
  timeline: UniversalTimeline,
  channel: ChannelPreset
): {
  engineVersion: string;
  schemaVersion: number;
  timelineHash: string;
  id: string;
  profile: ChannelId;
  fps: number;
  seed: number;
  durationSec: number;
  shotCount: number;
  overallScore: number;
  worstShots: Array<{ shotId: string; score: number; topIssue: string }>;
} {
  const qa = runFullQASuite(timeline, channel);
  const durationSec = timeline.timeline.reduce((m, b) => Math.max(m, b.endSec), 0);
  const worst = [...qa.shots]
    .sort((a, b) => a.flatnessScore - b.flatnessScore)
    .slice(0, 3)
    .map((s) => ({
      shotId: s.shotId,
      score: s.flatnessScore,
      topIssue: s.failedMetrics[0]?.metric ?? 'none',
    }));

  return {
    engineVersion: timeline.engineVersion ?? ENGINE_VERSION,
    schemaVersion: timeline.schemaVersion ?? TIMELINE_SCHEMA_VERSION,
    timelineHash: computeTimelineHash(timeline),
    id: timeline.id,
    profile: channel.id,
    fps: timeline.fps,
    seed: timeline.seed,
    durationSec: Number(durationSec.toFixed(2)),
    shotCount: timeline.timeline.length,
    overallScore: qa.overallScore,
    worstShots: worst,
  };
}

/** Returns bottom `n` shots ranked by flatness/quality score so agent regenerates only the worst slice. */
export function getWorstShotsReport(
  timeline: UniversalTimeline,
  channel: ChannelPreset,
  n = 3
): Array<{
  shotId: string;
  flatnessScore: number;
  overallQualityScore: number;
  topFailure: string | null;
  paramHint: string | null;
}> {
  const qa = runFullQASuite(timeline, channel);
  return [...qa.shots]
    .sort((a, b) => a.overallQualityScore - b.overallQualityScore)
    .slice(0, Math.max(1, n))
    .map((s) => ({
      shotId: s.shotId,
      flatnessScore: s.flatnessScore,
      overallQualityScore: s.overallQualityScore,
      topFailure: s.failedMetrics[0]?.metric ?? null,
      paramHint: s.failedMetrics[0]?.paramHint ?? null,
    }));
}

export interface TimelinePatch {
  seed?: number;
  recommendedChannel?: ChannelId;
  aspectMode?: '9:16' | '16:9';
  featureFlags?: Partial<EngineFeatureFlags>;
  beatPatches?: Array<{
    shotId: string;
    patch: Partial<UniversalBeat>;
  }>;
}

/** Applies a compact JSON patch to a UniversalTimeline, validates schema, and returns updated hash. */
export function applyTimelinePatch(
  timeline: UniversalTimeline,
  patch: TimelinePatch
): { ok: boolean; timeline: UniversalTimeline; hash: string; patchedShots: string[]; errors: string[] } {
  const patchedShots: string[] = [];
  const nextBeats = timeline.timeline.map((b) => {
    const bp = patch.beatPatches?.find((p) => p.shotId === b.id);
    if (!bp) return b;
    patchedShots.push(b.id);
    return {
      ...b,
      ...bp.patch,
      physicalCamera: bp.patch.physicalCamera
        ? { ...(b.physicalCamera ?? { focalLengthMm: 35, sensorWidthMm: 36, fStop: 2.8 }), ...bp.patch.physicalCamera }
        : b.physicalCamera,
      lighting: bp.patch.lighting ? { ...(b.lighting ?? {}), ...bp.patch.lighting } : b.lighting,
      weather: bp.patch.weather ? { ...(b.weather ?? {}), ...bp.patch.weather } : b.weather,
      vfx: bp.patch.vfx ? { ...(b.vfx ?? {}), ...bp.patch.vfx } : b.vfx,
    };
  });

  const nextTimeline: UniversalTimeline = {
    ...timeline,
    seed: patch.seed ?? timeline.seed,
    recommendedChannel: patch.recommendedChannel ?? timeline.recommendedChannel,
    aspectMode: patch.aspectMode ?? timeline.aspectMode,
    featureFlags: patch.featureFlags
      ? { ...(timeline.featureFlags ?? {}), ...patch.featureFlags }
      : timeline.featureFlags,
    timeline: nextBeats,
  };

  const validation = validateTimelineSchema(nextTimeline);
  return {
    ok: validation.ok,
    timeline: validation.data ?? nextTimeline,
    hash: computeTimelineHash(validation.data ?? nextTimeline),
    patchedShots,
    errors: validation.errors.map((e) => `${e.code}:${e.shotId}`),
  };
}

/** Deterministic diff between two timelines for agent review & autosave comparisons. */
export function diffTimelines(
  before: UniversalTimeline,
  after: UniversalTimeline
): {
  beforeHash: string;
  afterHash: string;
  changedFields: string[];
  shotDiffs: Array<{ shotId: string; changedKeys: string[] }>;
} {
  const changedFields: string[] = [];
  if (before.seed !== after.seed) changedFields.push('seed');
  if (before.recommendedChannel !== after.recommendedChannel) changedFields.push('recommendedChannel');
  if (JSON.stringify(before.featureFlags ?? {}) !== JSON.stringify(after.featureFlags ?? {})) {
    changedFields.push('featureFlags');
  }

  const shotDiffs: Array<{ shotId: string; changedKeys: string[] }> = [];
  const beforeMap = new Map(before.timeline.map((b) => [b.id, b]));
  for (const bAfter of after.timeline) {
    const bBefore = beforeMap.get(bAfter.id);
    if (!bBefore) {
      shotDiffs.push({ shotId: bAfter.id, changedKeys: ['ADDED'] });
      continue;
    }
    const keys = new Set([...Object.keys(bBefore), ...Object.keys(bAfter)]);
    const changed: string[] = [];
    for (const k of keys) {
      if (JSON.stringify((bBefore as unknown as Record<string, unknown>)[k]) !== JSON.stringify((bAfter as unknown as Record<string, unknown>)[k])) {
        changed.push(k);
      }
    }
    if (changed.length > 0) shotDiffs.push({ shotId: bAfter.id, changedKeys: changed });
  }

  return {
    beforeHash: computeTimelineHash(before),
    afterHash: computeTimelineHash(after),
    changedFields,
    shotDiffs,
  };
}
