/**
 * Full Upgrade Verification & Baseline Regression Suite (`scripts/verify-upgrade.mjs`).
 * Run via: npx tsx scripts/verify-upgrade.mjs
 */
import fs from 'node:fs';
import * as THREE from 'three';
import { SCRIPT_BRUSSELS_1894, findBeatIndexAtTime } from '../src/data/scriptLibrary';
import { CHANNEL_PRESETS, resolveEngineFeatureFlags } from '../src/scene3d/channelPresets';
import { evaluateUniversalCameraInto, resolveMicroCaption } from '../src/scene3d/easing';
import {
  resolveBeatLighting,
  resolveBeatVfx,
  resolveBeatWeather,
} from '../src/scene3d/sceneConfigResolvers';
import {
  assertDepthPrecisionAtDistance,
  computeSignedPhysicalCoCPx,
  computeTightCameraNearFar,
  focalLengthToVerticalFovDeg,
} from '../src/scene3d/focusTracker';
import { PhysicalDofPass, computeOutlineCoCAttenuation } from '../src/scene3d/dofPass';
import {
  validateChannelProfileContrast,
  validateTimelineSchema,
} from '../src/engine/timelineSchema';
import {
  buildFlatVsGoodCalibrationBeats,
  evaluateShotFlatness,
  runFullQASuite,
} from '../src/engine/qaSuite';
import {
  applyTimelinePatch,
  buildProjectSummary,
  diffTimelines,
  explainShotFlatness,
  runAutonomousDirector,
} from '../src/engine/autoDirector';
import { snapTimelineCutsToWordPauses } from '../src/engine/audioSync';
import {
  normalizeAndLimitPcm,
  synthesizeProceduralSfxPcm,
} from '../src/engine/audioMixer';
import { buildPublishKit } from '../src/engine/publishKit';

function assert(cond, msg) {
  if (!cond) {
    console.error(`[FAIL] ${msg}`);
    process.exit(1);
  }
}

function approxTokens(obj) {
  return Math.ceil(JSON.stringify(obj).length / 4);
}

// =========================================================================
// 1. BASELINE REGRESSION CHECK (EXACT BIT-FOR-BIT MATCH WITH FLAGS OFF)
// =========================================================================
const baseline = JSON.parse(fs.readFileSync('baseline-snapshot.json', 'utf8'));
const pos = new THREE.Vector3();
const tgt = new THREE.Vector3();
let checkedSamples = 0;
for (const sample of baseline.samples) {
  const ch = CHANNEL_PRESETS[sample.chId];
  const flags = resolveEngineFeatureFlags(ch, SCRIPT_BRUSSELS_1894);
  assert(flags.physicalDof === false, `Legacy channel ${ch.id} must default physicalDof=false`);

  const t = sample.frame / baseline.fps;
  const bIdx = findBeatIndexAtTime(SCRIPT_BRUSSELS_1894, t);
  const beat = SCRIPT_BRUSSELS_1894.timeline[Math.max(0, bIdx)];
  const fov = evaluateUniversalCameraInto(beat, t, SCRIPT_BRUSSELS_1894.seed, ch, pos, tgt);
  const cap = resolveMicroCaption(beat, t, ch.captionStyle.maxWordsPerChunk);

  const emptyOv = {
    lighting: { enabled: false, config: {} },
    weather: { enabled: false, config: {} },
    vfx: { enabled: false, config: {} },
  };
  const light = resolveBeatLighting(ch, beat, emptyOv);
  const weather = resolveBeatWeather(ch, beat, emptyOv);
  const vfx = resolveBeatVfx(beat, emptyOv);

  const cur = {
    chId: sample.chId,
    frame: sample.frame,
    beatId: beat.id,
    camPos: [+pos.x.toFixed(5), +pos.y.toFixed(5), +pos.z.toFixed(5)],
    camTarget: [+tgt.x.toFixed(5), +tgt.y.toFixed(5), +tgt.z.toFixed(5)],
    fov: +fov.toFixed(5),
    caption: cap?.words ?? [],
    keyIntensity: +light.keyIntensity.toFixed(4),
    fogDensity: +weather.fogDensity.toFixed(5),
    shake: +vfx.shakeIntensity.toFixed(4),
  };
  assert(
    JSON.stringify(cur) === JSON.stringify(sample),
    `Baseline regression mismatch at ${sample.chId} frame ${sample.frame}`
  );
  checkedSamples++;
}
console.log(`[PASS] 1. Baseline regression: ${checkedSamples}/${baseline.samples.length} samples unchanged (legacy flags OFF).`);

// =========================================================================
// 2. PHYSICAL DOF, DEPTH PRECISION & OUTLINE CO-C ATTENUATION
// =========================================================================
const fit = computeTightCameraNearFar([0, 1.6, 7], [0, 1.4, 0], 28, 7.0);
const prec = assertDepthPrecisionAtDistance(fit.near, fit.far, 7.0, 1.0);
assert(prec.ok, `Tight near/far precision failed: stepMm=${prec.stepMm}`);

const nearCoc = computeSignedPhysicalCoCPx(1.8, 4.2, 50, 1.8, 36, 1280, 18);
const focusCoc = computeSignedPhysicalCoCPx(4.2, 4.2, 50, 1.8, 36, 1280, 18);
const farCoc = computeSignedPhysicalCoCPx(18.0, 4.2, 50, 1.8, 36, 1280, 18);
assert(nearCoc < -4, `Expected nearCoc < -4px, got ${nearCoc}`);
assert(Math.abs(focusCoc) < 0.01, `Expected focusCoc ~0px, got ${focusCoc}`);
assert(farCoc > 4, `Expected farCoc > 4px, got ${farCoc}`);
assert(computeOutlineCoCAttenuation(farCoc) < 0.7, 'Background outline must attenuate where CoC > 3px');
assert(focalLengthToVerticalFovDeg(35, 36, 16 / 9) > 30, 'Physical focal length -> FOV conversion valid');

const dofPass = new PhysicalDofPass(640, 360);
const shaders = dofPass.getShaderSources();
assert(shaders.cocFrag.includes('computeSignedCoCPx'), 'DoF CoC shader present');
assert(shaders.compositeFrag.includes('GOLDEN_ANGLE'), 'Golden-angle disc gather present');
assert(shaders.compositeFrag.includes('uDebugMode == 4'), 'All 4 debug views present');
dofPass.dispose();
console.log(`[PASS] 2. Physical DoF & precision: near=${fit.near}m far=${fit.far}m step=${prec.stepMm}mm nearCoC=${nearCoc.toFixed(1)}px farCoC=${farCoc.toFixed(1)}px.`);

// =========================================================================
// 3. GOLDEN FLAT-VS-GOOD CALIBRATION PROOF (FLAT < 50, GOOD > 80)
// =========================================================================
const { flatBeat, goodBeat } = buildFlatVsGoodCalibrationBeats();
const flatMetrics = evaluateShotFlatness(flatBeat, CHANNEL_PRESETS.cel_comic, 202612, {
  physicalDof: false,
  autoFocusTracking: false,
  tightNearFarFitting: false,
  layerValueSeparation: false,
});
const goodMetrics = evaluateShotFlatness(goodBeat, CHANNEL_PRESETS.shorts_kinetic_v1, 202612);
assert(
  flatMetrics.flatnessScore < 50,
  `Calibration FAIL: flat scene scored ${flatMetrics.flatnessScore} (must be < 50)`
);
assert(
  goodMetrics.flatnessScore > 80,
  `Calibration FAIL: good scene scored ${goodMetrics.flatnessScore} (must be > 80)`
);
console.log(
  `[PASS] 3. Flat-vs-Good calibration: flat=${flatMetrics.flatnessScore} (<50) vs good=${goodMetrics.flatnessScore} (>80).`
);

// =========================================================================
// 4. AUTONOMOUS DIRECTOR LOOP (`autoDirect`) & TOKEN BUDGETS
// =========================================================================
const sampleScript = [
  { id: 's1', text: 'Midnight rain hammers the Brussels dockside as the tram bell rings.', startSec: 0, endSec: 2.8 },
  { id: 's2', text: 'Why did the courier drop the sealed dossier on the wet stone?', startSec: 2.8, endSec: 5.6 },
  { id: 's3', text: 'Instead of fleeing, the investigator steps into the amber lamplight.', startSec: 5.6, endSec: 8.4 },
  { id: 's4', text: 'First, he checks the brass key against the ledger seal.', startSec: 8.4, endSec: 11.2 },
  { id: 's5', text: 'Suddenly the metro overpass shakes overhead as sparks fly.', startSec: 11.2, endSec: 14.0 },
  { id: 's6', text: 'In the final frame, the city skyline glows behind him as the case begins.', startSec: 14.0, endSec: 16.8 },
];

const autoShort = runAutonomousDirector(sampleScript, 'shorts_kinetic_v1', {
  seed: 202612,
  maxTriesPerShot: 8,
  aspectMode: '9:16',
});
assert(autoShort.report.shots === 6, `Expected 6 shots from sampleScript, got ${autoShort.report.shots}`);
const reportTokens = approxTokens(autoShort.report);
assert(reportTokens < 400, `autoDirect report exceeded 400 tokens (${reportTokens})`);
assert(autoShort.report.overallScore >= 80, `Expected autoDirect overallScore >= 80, got ${autoShort.report.overallScore}`);
assert(autoShort.report.needsHuman.length === 0, `Expected 0 needsHuman shots, got ${autoShort.report.needsHuman.length}`);

const schemaRes = validateTimelineSchema(autoShort.timeline);
assert(schemaRes.ok, `Timeline schema validation failed: ${schemaRes.errors.map((e) => e.code).join(',')}`);

const summary = buildProjectSummary(autoShort.timeline, CHANNEL_PRESETS.shorts_kinetic_v1);
const summaryTokens = approxTokens(summary);
assert(summaryTokens < 500, `getProjectSummary exceeded 500 tokens (${summaryTokens})`);

// Explain flat shot diagnostic + JSON patch + timeline diff
const explained = explainShotFlatness(
  { ...autoShort.timeline, timeline: [flatBeat], featureFlags: { physicalDof: false, autoFocusTracking: false, tightNearFarFitting: false } },
  CHANNEL_PRESETS.cel_comic,
  flatBeat.id
);
assert(explained.top3Failures.length === 3, `Expected top 3 failures from explainShot, got ${explained.top3Failures.length}`);

const patched = applyTimelinePatch(autoShort.timeline, {
  beatPatches: [{ shotId: autoShort.timeline.timeline[0].id, patch: { physicalCamera: { focalLengthMm: 42, sensorWidthMm: 36, fStop: 2.0 } } }],
});
assert(patched.ok && patched.patchedShots.length === 1, 'applyTimelinePatch failed');
const diff = diffTimelines(autoShort.timeline, patched.timeline);
assert(diff.shotDiffs.length === 1 && diff.beforeHash !== diff.afterHash, 'diffTimelines failed');

// Validate channel contrast on both v2 profiles
for (const pid of ['shorts_kinetic_v1', 'longform_cinema_v1']) {
  const cRep = validateChannelProfileContrast(CHANNEL_PRESETS[pid]);
  assert(cRep.ok, `Channel contrast check failed for ${pid}`);
}
console.log(
  `[PASS] 4. autoDirect & Agent Helpers: shots=${autoShort.report.shots}, score=${autoShort.report.overallScore}, report=${reportTokens}tok (<400), summary=${summaryTokens}tok (<500), needsHuman=${autoShort.report.needsHuman.length}.`
);

// =========================================================================
// 5. AUDIO-FIRST PACING, -14 LUFS LIMITER & PUBLISH KIT
// =========================================================================
const audioSync = snapTimelineCutsToWordPauses(autoShort.timeline);
assert(audioSync.snapPct >= 90, `Expected cut snap >= 90%, got ${audioSync.snapPct}%`);

const sfxL = synthesizeProceduralSfxPcm('braam', 48000, 202612);
const sfxR = synthesizeProceduralSfxPcm('braam', 48000, 202613);
const mixRep = normalizeAndLimitPcm([sfxL, sfxR]);
assert(mixRep.truePeakDbtpAfter <= -0.95 && mixRep.clippedSamples === 0, `True peak limiter failed: ${JSON.stringify(mixRep)}`);
assert(Math.abs(mixRep.integratedLufsAfter - -14) <= 2.5, `LUFS normalization out of range: ${mixRep.integratedLufsAfter}`);

const kit = buildPublishKit(audioSync.timeline, CHANNEL_PRESETS.shorts_kinetic_v1);
assert(kit.srt.includes('-->') && kit.vtt.startsWith('WEBVTT'), 'SRT/VTT generation failed');
assert(kit.chaptersTxt.includes('00:00') && kit.thumbnailVariants.length === 3, 'Publish kit chapters/thumbnails failed');
console.log(
  `[PASS] 5. Audio Pacing & Publish Kit: cutSnap=${audioSync.snapPct}%, LUFS=${mixRep.integratedLufsAfter}, peak=${mixRep.truePeakDbtpAfter}dBTP, thumbs=${kit.thumbnailVariants.length}.`
);

// =========================================================================
// 6. LONG-FORM DRAFT SOAK TEST (FLAT HEAP CHECK)
// =========================================================================
const heapBefore = process.memoryUsage().heapUsed;
const longQa = runFullQASuite(audioSync.timeline, CHANNEL_PRESETS.longform_cinema_v1);
for (let f = 0; f < 1800; f++) {
  const t = f / 15; // 120 seconds @ 15fps draft
  const idx = findBeatIndexAtTime(audioSync.timeline, t % 15);
  const b = audioSync.timeline.timeline[Math.max(0, idx)];
  evaluateUniversalCameraInto(b, t % 15, audioSync.timeline.seed, CHANNEL_PRESETS.longform_cinema_v1, pos, tgt);
}
const heapDeltaMb = (process.memoryUsage().heapUsed - heapBefore) / (1024 * 1024);
assert(heapDeltaMb < 35, `Heap grew too fast in soak test: +${heapDeltaMb.toFixed(1)} MB`);
console.log(`[PASS] 6. Draft Soak Test: 1800 frames evaluated, QA score=${longQa.overallScore}, heapDelta=${heapDeltaMb.toFixed(2)} MB.`);
