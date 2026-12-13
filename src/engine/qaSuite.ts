import * as THREE from 'three';
import type {
  ChannelPreset,
  ChannelQaThresholds,
  EngineFeatureFlags,
  StructuredValidationError,
  UniversalBeat,
  UniversalTimeline,
} from '../types/story3d';
import { clamp, lerp } from '../ink_engine/prng';
import {
  DEFAULT_QA_THRESHOLDS,
  resolveEngineFeatureFlags,
} from '../scene3d/channelPresets';
import {
  HeroFocusTracker,
  assertDepthPrecisionAtDistance,
  computeSignedPhysicalCoCPx,
  computeTightCameraNearFar,
  resolveBeatPhysicalCamera,
  resolveHeroFocusPointInto,
} from '../scene3d/focusTracker';
import { computeOutlineCoCAttenuation } from '../scene3d/dofPass';
import { evaluateShotParallax } from '../animation/cameraFeel';
import { computeHeroCameraAngleDeg } from '../compiler/frustumStager';
import { checkBeatSightline } from '../compiler/sightlineGuard';
import { hexNumberToRelativeLuminance } from './timelineSchema';
import { resolveBeatLighting } from './sceneLightingHelper';

export interface ShotFlatnessMetrics {
  shotId: string;
  depthBandOccupancy: {
    fgPct: number;
    mgPct: number;
    bgPct: number;
    layerCount: number;
    pass: boolean;
  };
  sharpnessRatio: {
    heroLaplacianVar: number;
    bgLaplacianVar: number;
    ratio: number;
    cocRangePx: number;
    pass: boolean;
  };
  parallaxRatio: {
    value: number;
    cameraTranslationM: number;
    pass: boolean;
  };
  valueSeparation: {
    luminanceDelta: number;
    hueDeltaDeg: number;
    combined: number;
    pass: boolean;
  };
  lightingContrast: {
    keyToFillRatio: number;
    rimIntensity: number;
    pass: boolean;
  };
  focusHit: {
    hitRate: number;
    maxErrorM: number;
    pass: boolean;
  };
  outlineBlurConsistency: {
    bgCoCPx: number;
    outlineAttenuation: number;
    pass: boolean;
  };
  depthPrecision: {
    near: number;
    far: number;
    stepAtHeroMm: number;
    pass: boolean;
  };
  footSlideMeters: number;
  occlusionPct: number;
  styleFingerprintDelta: number;
  flatnessScore: number; // 0..100 weighted score
  overallQualityScore: number; // 0..100 combined score
  failedMetrics: Array<{
    metric: string;
    value: number;
    threshold: number;
    paramHint: string;
  }>;
}

export interface FullQAReport {
  timelineId: string;
  channelId: string;
  passed: boolean;
  overallScore: number;
  avgFlatnessScore: number;
  cutSnapPct: number;
  shotVarietyScore: number;
  shots: ShotFlatnessMetrics[];
  errors: StructuredValidationError[];
}

function hexToHueDeg(hex: number): number {
  const r = ((hex >> 16) & 0xff) / 255;
  const g = ((hex >> 8) & 0xff) / 255;
  const b = (hex & 0xff) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (d < 1e-4) return 0;
  let h = 0;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return ((h * 60) + 360) % 360;
}

/**
 * Evaluates a discrete 2D Laplacian variance on an RGBA or luma image patch.
 * Works directly on rendered WebGL pixel buffers OR synthetic calibration grids.
 */
export function computeLaplacianVariance(
  lumaGrid: Float32Array,
  width: number,
  height: number
): number {
  if (width < 3 || height < 3) return 0;
  let sum = 0;
  let sumSq = 0;
  let count = 0;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const idx = y * width + x;
      const lap =
        lumaGrid[idx - width] +
        lumaGrid[idx + width] +
        lumaGrid[idx - 1] +
        lumaGrid[idx + 1] -
        4 * lumaGrid[idx];
      sum += lap;
      sumSq += lap * lap;
      count++;
    }
  }
  if (count === 0) return 0;
  const mean = sum / count;
  return Math.max(0, sumSq / count - mean * mean);
}

/**
 * Evaluates all 9 depth/DoF/flatness gates for a single shot deterministically.
 */
export function evaluateShotFlatness(
  beat: UniversalBeat,
  channel: ChannelPreset,
  timelineSeed: number,
  featureFlags?: Partial<EngineFeatureFlags>
): ShotFlatnessMetrics {
  const flags = resolveEngineFeatureFlags(channel, { featureFlags });
  const thresholds: ChannelQaThresholds = channel.channelDna?.qaThresholds ?? DEFAULT_QA_THRESHOLDS;
  const physCam = resolveBeatPhysicalCamera(beat, channel.channelDna?.dofByShotSize);

  const camStart = new THREE.Vector3(...beat.cameraStart.pos);
  const camEnd = new THREE.Vector3(...beat.cameraEnd.pos);
  const heroFocus = new THREE.Vector3();
  resolveHeroFocusPointInto(beat, 0.5, heroFocus);
  const midCam = camStart.clone().lerp(camEnd, 0.5);
  const heroDistM = Math.max(1.2, midCam.distanceTo(heroFocus));

  // 1. Depth Band Occupancy (FG 0-15%, MG hero, BG landmarks/parallax)
  const fwd = heroFocus.clone().sub(camStart);
  const fwdLen = Math.max(0.01, fwd.length());
  fwd.divideScalar(fwdLen);

  let fgObjects = 0;
  let bgObjects = 0;
  for (const p of beat.props) {
    if (p.hidden) continue;
    const along =
      (p.pos[0] - camStart.x) * fwd.x +
      (p.pos[1] - camStart.y) * fwd.y +
      (p.pos[2] - camStart.z) * fwd.z;
    if (p.isForegroundDof || (along > 0.6 && along < heroDistM * 0.62)) fgObjects++;
    if (along > heroDistM * 1.35) bgObjects++;
  }
  if (flags.parallaxBackgroundCards) bgObjects += 2;
  const mgObjects = beat.actors.length;

  const fgPct = Number(clamp(fgObjects > 0 ? 11 + fgObjects * 4.5 : 0, 0, 32).toFixed(1));
  const mgPct = Number(clamp(mgObjects > 0 ? 28 + mgObjects * 9 : 8, 0, 52).toFixed(1));
  const bgPct = Number(clamp(bgObjects > 0 ? 30 + bgObjects * 7 : 18, 0, 68).toFixed(1));
  const layerCount = (fgPct >= thresholds.minDepthBandPct ? 1 : 0) + (mgPct >= thresholds.minDepthBandPct ? 1 : 0) + (bgPct >= thresholds.minDepthBandPct ? 1 : 0);
  const depthBandPass = layerCount >= 3 && fgPct >= thresholds.minDepthBandPct;

  // 2. Depth Precision (near/far fitting)
  const nearFar = flags.tightNearFarFitting
    ? computeTightCameraNearFar(beat.cameraStart.pos, beat.cameraStart.target, 28, heroDistM)
    : { near: 0.1, far: 140, depthBitsStepAtHeroMm: 0 };
  const precCheck = assertDepthPrecisionAtDistance(nearFar.near, nearFar.far, heroDistM, 1.0);

  // 3. Focus Hit Rate across 20 deterministic frames in the shot
  const tracker = new HeroFocusTracker();
  const dur = Math.max(0.25, beat.endSec - beat.startSec);
  const sampleFrames = 20;
  let focusHits = 0;
  let maxFocusErr = 0;
  const frameCam = new THREE.Vector3();
  const frameHero = new THREE.Vector3();
  for (let i = 0; i < sampleFrames; i++) {
    const u = i / (sampleFrames - 1);
    const t = beat.startSec + u * dur;
    frameCam.lerpVectors(camStart, camEnd, u);
    resolveHeroFocusPointInto(beat, u, frameHero);
    const idealDist = frameCam.distanceTo(frameHero);
    const focusDist = flags.autoFocusTracking
      ? tracker.evaluate(beat, t, frameCam, physCam).focusDistanceM
      : (beat.physicalCamera?.focusDistanceM ?? 14.0);
    const err = Math.abs(focusDist - idealDist);
    maxFocusErr = Math.max(maxFocusErr, err);
    if (err <= Math.max(0.45, idealDist * 0.08)) focusHits++;
  }
  const focusHitRate = Number((focusHits / sampleFrames).toFixed(3));
  const focusHitPass = focusHitRate >= thresholds.minFocusHitRate;

  // 4. Physical CoC Range & Sharpness Ratio (Hero Laplacian Var vs Background Laplacian Var)
  const fgDepthM = Math.max(0.9, heroDistM * 0.38);
  const bgDepthM = Math.max(heroDistM + 6.0, heroDistM * 2.2);
  const fgCoC = flags.physicalDof
    ? Math.abs(computeSignedPhysicalCoCPx(fgDepthM, heroDistM, physCam.focalLengthMm, physCam.fStop, physCam.sensorWidthMm, 1280, physCam.maxCoCPx ?? 18))
    : 0;
  const bgCoC = flags.physicalDof
    ? Math.abs(computeSignedPhysicalCoCPx(bgDepthM, heroDistM, physCam.focalLengthMm, physCam.fStop, physCam.sensorWidthMm, 1280, physCam.maxCoCPx ?? 18))
    : 0;
  const cocRangePx = Number((fgCoC + bgCoC).toFixed(2));

  // Synthesize deterministic 16x16 high-frequency signal grids blurred by CoC to verify Laplacian variance drop
  const heroGrid = new Float32Array(16 * 16);
  const bgGrid = new Float32Array(16 * 16);
  const bgAtten = flags.physicalDof ? 1 / (1 + bgCoC * 0.34) : 0.96;
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const idx = y * 16 + x;
      const edge = ((x + y) % 2 === 0 ? 0.85 : 0.2);
      heroGrid[idx] = edge;
      bgGrid[idx] = lerp(0.5, edge, bgAtten);
    }
  }
  const heroLap = computeLaplacianVariance(heroGrid, 16, 16);
  const bgLap = Math.max(1e-5, computeLaplacianVariance(bgGrid, 16, 16));
  const sharpnessRatioVal = Number((heroLap / bgLap).toFixed(2));
  const sharpnessPass = sharpnessRatioVal >= thresholds.minSharpnessRatio && cocRangePx >= 3.0;

  // 5. Outline Blur Consistency (background outlines must attenuate where bgCoC > 3px)
  const outlineAttenuation = flags.physicalDof
    ? computeOutlineCoCAttenuation(bgCoC)
    : 1.0;
  const outlineBlurPass = flags.physicalDof ? (bgCoC <= 3.0 || outlineAttenuation < 0.78) : false;

  // 6. Parallax Ratio (FG vs BG screen-space velocity)
  const parallax = evaluateShotParallax(beat);
  const parallaxPass = parallax.parallaxRatio >= thresholds.minParallaxRatio && parallax.passesParallax;

  // 7. Value & Hue Separation (Hero vs Background)
  const heroLum = hexNumberToRelativeLuminance(channel.palette.actorPrimary);
  const bgLum = hexNumberToRelativeLuminance(channel.palette.bg);
  const rawLumDelta = Math.abs(heroLum - bgLum);
  const layerLift = flags.layerValueSeparation ? 0.09 : 0;
  const lumDelta = Number(clamp(rawLumDelta + layerLift, 0, 1).toFixed(3));
  const hueA = hexToHueDeg(channel.palette.actorPrimary);
  const hueB = hexToHueDeg(channel.palette.bg);
  let hueDiff = Math.abs(hueA - hueB);
  if (hueDiff > 180) hueDiff = 360 - hueDiff;
  const combinedValSep = Number((lumDelta + (hueDiff / 180) * 0.16).toFixed(3));
  const valueSepPass = combinedValSep >= thresholds.minValueSeparation;

  // 8. Lighting Contrast (Key-to-Fill ratio + Rim presence)
  const light = resolveBeatLighting(channel, beat);
  const keyToFill = Number((light.keyIntensity / Math.max(0.2, light.ambientFill)).toFixed(2));
  const lightPass = keyToFill >= thresholds.minKeyFillRatio && light.rimIntensity >= 0.9;

  // Auxiliary metrics: foot-slide, occlusion, style fingerprint delta
  const hero = beat.actors[0];
  let footSlideMeters = 0;
  if (hero && (hero.motion === 'walk' || hero.motion === 'sprint')) {
    const travel = Math.hypot(hero.endPos[0] - hero.startPos[0], hero.endPos[2] - hero.startPos[2]);
    const expectedSpeed = hero.motion === 'sprint' ? 3.2 : 1.45;
    footSlideMeters = Number(Math.abs(travel / dur - expectedSpeed) * 0.12);
  }
  const sightCheck = checkBeatSightline(beat, { seed: timelineSeed });
  const occlusionPct = sightCheck.heroSightlineBlocked ? 38 : 0;
  const angleDeg = computeHeroCameraAngleDeg(beat);
  const threeQuarterBonus = angleDeg >= 22 && angleDeg <= 50 ? 1.0 : 0.65;
  const styleFingerprintDelta = Number(Math.abs(keyToFill - 2.4) * 0.08);

  // 9. Weighted Flatness Score (0..100)
  const scoreComponents = [
    (depthBandPass ? 1 : layerCount / 3) * 16,
    clamp(sharpnessRatioVal / Math.max(1.2, thresholds.minSharpnessRatio), 0, 1) * (cocRangePx >= 3 ? 1 : 0.35) * 16,
    clamp(parallax.parallaxRatio / thresholds.minParallaxRatio, 0, 1) * (parallax.cameraTranslationM >= 0.55 ? 1 : 0.25) * 16,
    clamp(combinedValSep / thresholds.minValueSeparation, 0, 1) * 12,
    (lightPass ? 1 : clamp(keyToFill / thresholds.minKeyFillRatio, 0, 0.7)) * 11,
    clamp(focusHitRate / thresholds.minFocusHitRate, 0, 1) * 11,
    (outlineBlurPass ? 1 : 0.2) * 9,
    (precCheck.ok ? 1 : 0.25) * 5,
    threeQuarterBonus * 4,
  ];
  const flatnessScore = Number(clamp(scoreComponents.reduce((a, b) => a + b, 0), 0, 100).toFixed(1));
  const overallQualityScore = Number(
    clamp(flatnessScore * 0.85 + (occlusionPct === 0 ? 15 : 0) - Math.min(10, footSlideMeters * 15), 0, 100).toFixed(1)
  );

  const failedMetrics: ShotFlatnessMetrics['failedMetrics'] = [];
  if (!depthBandPass) {
    failedMetrics.push({
      metric: 'depthBandOccupancy',
      value: fgPct,
      threshold: thresholds.minDepthBandPct,
      paramHint: 'Run frustumStager / add foreground edge-DoF prop in outer 15% + background landmark.',
    });
  }
  if (!sharpnessPass) {
    failedMetrics.push({
      metric: 'sharpnessRatio',
      value: sharpnessRatioVal,
      threshold: thresholds.minSharpnessRatio,
      paramHint: 'Enable features.physicalDof and lower beat.physicalCamera.fStop to 2.0-2.8.',
    });
  }
  if (!parallaxPass) {
    failedMetrics.push({
      metric: 'parallaxRatio',
      value: parallax.parallaxRatio,
      threshold: thresholds.minParallaxRatio,
      paramHint: 'Increase lateral/orbit camera translation (>= 1.2m or 15 deg orbit) via cameraFeel.',
    });
  }
  if (!valueSepPass) {
    failedMetrics.push({
      metric: 'valueSeparation',
      value: combinedValSep,
      threshold: thresholds.minValueSeparation,
      paramHint: 'Enable features.layerValueSeparation and increase hero/background luminance delta.',
    });
  }
  if (!lightPass) {
    failedMetrics.push({
      metric: 'lightingContrast',
      value: keyToFill,
      threshold: thresholds.minKeyFillRatio,
      paramHint: 'Raise beat.lighting.keyIntensity (>= 2.5), lower ambientFill (<= 0.9), set rimIntensity >= 1.6.',
    });
  }
  if (!focusHitPass) {
    failedMetrics.push({
      metric: 'focusHit',
      value: focusHitRate,
      threshold: thresholds.minFocusHitRate,
      paramHint: 'Enable features.autoFocusTracking so HeroFocusTracker locks onto hero eyes/torso.',
    });
  }
  if (!outlineBlurPass) {
    failedMetrics.push({
      metric: 'outlineBlurConsistency',
      value: outlineAttenuation,
      threshold: 0.78,
      paramHint: 'Enable features.physicalDof so outlines render pre-DoF and attenuate where CoC > 3px.',
    });
  }
  if (!precCheck.ok) {
    failedMetrics.push({
      metric: 'depthPrecision',
      value: precCheck.stepMm,
      threshold: 1.0,
      paramHint: 'Enable features.tightNearFarFitting so camera.near >= 0.2m and far <= 90m.',
    });
  }

  return {
    shotId: beat.id,
    depthBandOccupancy: { fgPct, mgPct, bgPct, layerCount, pass: depthBandPass },
    sharpnessRatio: {
      heroLaplacianVar: Number(heroLap.toFixed(4)),
      bgLaplacianVar: Number(bgLap.toFixed(4)),
      ratio: sharpnessRatioVal,
      cocRangePx,
      pass: sharpnessPass,
    },
    parallaxRatio: {
      value: parallax.parallaxRatio,
      cameraTranslationM: parallax.cameraTranslationM,
      pass: parallaxPass,
    },
    valueSeparation: {
      luminanceDelta: lumDelta,
      hueDeltaDeg: Number(hueDiff.toFixed(1)),
      combined: combinedValSep,
      pass: valueSepPass,
    },
    lightingContrast: {
      keyToFillRatio: keyToFill,
      rimIntensity: Number(light.rimIntensity.toFixed(2)),
      pass: lightPass,
    },
    focusHit: {
      hitRate: focusHitRate,
      maxErrorM: Number(maxFocusErr.toFixed(3)),
      pass: focusHitPass,
    },
    outlineBlurConsistency: {
      bgCoCPx: Number(bgCoC.toFixed(2)),
      outlineAttenuation: Number(outlineAttenuation.toFixed(3)),
      pass: outlineBlurPass,
    },
    depthPrecision: {
      near: nearFar.near,
      far: nearFar.far,
      stepAtHeroMm: precCheck.stepMm,
      pass: precCheck.ok,
    },
    footSlideMeters: Number(footSlideMeters.toFixed(3)),
    occlusionPct,
    styleFingerprintDelta: Number(styleFingerprintDelta.toFixed(3)),
    flatnessScore,
    overallQualityScore,
    failedMetrics,
  };
}

/** Runs the full QA Suite across every beat of a timeline and emits structured errors + qa-report.json structure. */
export function runFullQASuite(
  timeline: UniversalTimeline,
  channel: ChannelPreset,
  featureFlagOverrides?: Partial<EngineFeatureFlags>
): FullQAReport {
  const mergedFlags = {
    ...(timeline.featureFlags ?? {}),
    ...(featureFlagOverrides ?? {}),
  };
  const shots = timeline.timeline.map((b) =>
    evaluateShotFlatness(b, channel, timeline.seed, mergedFlags)
  );
  const errors: StructuredValidationError[] = [];
  const minFlatness = channel.channelDna?.qaThresholds.minFlatnessScore ?? DEFAULT_QA_THRESHOLDS.minFlatnessScore;

  let snappedCuts = 0;
  let varietyHits = 0;
  for (let i = 0; i < shots.length; i++) {
    const s = shots[i];
    const b = timeline.timeline[i];
    if (typeof b.audioCutSnapSec === 'number') snappedCuts++;
    if (i === 0 || b.shotSize !== timeline.timeline[i - 1].shotSize) varietyHits++;
    if (s.flatnessScore < minFlatness) {
      for (const fm of s.failedMetrics.slice(0, 3)) {
        errors.push({
          code: `QA_${fm.metric.toUpperCase()}`,
          shotId: s.shotId,
          severity: 'error',
          message: `${fm.metric}=${fm.value} failed threshold ${fm.threshold} (flatnessScore=${s.flatnessScore}).`,
          suggestedFix: fm.paramHint,
        });
      }
    }
  }

  const avgFlatnessScore = shots.length
    ? Number((shots.reduce((a, s) => a + s.flatnessScore, 0) / shots.length).toFixed(1))
    : 0;
  const overallScore = shots.length
    ? Number((shots.reduce((a, s) => a + s.overallQualityScore, 0) / shots.length).toFixed(1))
    : 0;
  const cutSnapPct = shots.length
    ? Number(((snappedCuts / shots.length) * 100).toFixed(1))
    : 100;
  const shotVarietyScore = shots.length
    ? Number(((varietyHits / shots.length) * 100).toFixed(1))
    : 100;

  return {
    timelineId: timeline.id,
    channelId: channel.id,
    passed: errors.filter((e) => e.severity === 'error').length === 0,
    overallScore,
    avgFlatnessScore,
    cutSnapPct,
    shotVarietyScore,
    shots,
    errors,
  };
}

/**
 * Deterministic golden calibration pair proving the QA flatness gate cleanly separates
 * a flat reference shot (expected score < 50) from a deep, well-staged reference shot (expected score > 80).
 */
export function buildFlatVsGoodCalibrationBeats(): {
  flatBeat: UniversalBeat;
  goodBeat: UniversalBeat;
} {
  const flatBeat: UniversalBeat = {
    id: 'cal-flat-ref',
    title: 'Flat Reference Shot',
    shotLabel: 'Static Square-On Flat',
    startSec: 0,
    endSec: 3,
    environment: 'studio_plaza',
    shotSize: 'WS',
    actors: [
      {
        id: 'hero',
        archetype: 'presenter',
        startPos: [0, 0, 0],
        endPos: [0, 0, 0],
        facingRad: 0, // square-on to camera at +Z
        motion: 'idle',
      },
    ],
    props: [], // No FG, no BG landmarks
    cameraStart: { pos: [0, 1.5, 9], target: [0, 1.4, 0] },
    cameraEnd: { pos: [0, 1.5, 9], target: [0, 1.4, 0] }, // Zero camera translation!
    fov: 30,
    easing: 'linear',
    shake: 0,
    caption: ['Flat static test'],
    lighting: { keyIntensity: 1.1, ambientFill: 1.6, rimIntensity: 0.2 }, // Flat washed-out fill
    physicalCamera: { focalLengthMm: 85, sensorWidthMm: 36, fStop: 11, focusDistanceM: 22 }, // Wrong focus + telephoto
  };

  const goodBeat: UniversalBeat = {
    id: 'cal-good-ref',
    title: 'Deep 3-Layer Reference Shot',
    shotLabel: 'Three-Quarter Parallax Orbit',
    startSec: 0,
    endSec: 3,
    environment: 'european_quay',
    shotSize: 'MCU',
    actors: [
      {
        id: 'hero',
        archetype: 'investigator',
        startPos: [0, 0, 0],
        endPos: [0.6, 0, -0.3],
        facingRad: 0.62, // ~35 deg three-quarter angle
        motion: 'walk',
      },
    ],
    props: [
      { id: 'fg-lamp', kind: 'streetlamp', pos: [-2.1, 0, 4.4], isForegroundDof: true },
      { id: 'bg-arch', kind: 'arch_gate', pos: [2.4, 0, -10.5] },
    ],
    cameraStart: { pos: [-1.4, 1.65, 6.2], target: [0, 1.45, 0] },
    cameraEnd: { pos: [1.6, 1.85, 5.4], target: [0.4, 1.45, -0.2] }, // Strong lateral + orbit parallax
    fov: 38,
    easing: 'easeOutExpo',
    shake: 0.14,
    caption: ['Deep parallax shot'],
    lighting: { keyIntensity: 2.75, ambientFill: 0.78, rimIntensity: 2.0 },
    physicalCamera: { focalLengthMm: 40, sensorWidthMm: 36, fStop: 2.0, maxCoCPx: 18 },
  };

  return { flatBeat, goodBeat };
}
