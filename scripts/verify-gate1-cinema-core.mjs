#!/usr/bin/env node
/**
 * Gate 1 Verification — Dual-Aspect Clamped Rig, Two-Pass Sobel + @sparkjsdev/spark
 * Depth-Aware Compositing, Texel-Snapped Shadows, 3-Tier Draw-Call Budget (< 120),
 * Deterministic PRNG, and Audio-Driven Envelope.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { SparkRenderer, SplatMesh } from '@sparkjsdev/spark';

import {
  ASPECT_SAFE_ZONES,
  MAX_PORTRAIT_VFOV_DEG,
  buildSyntheticVoEnvelope,
  evaluateAudioEnvelopeAtFrame,
  evaluateCubicBezier,
  mulberry32,
  parseAudioDrivenEnvelopeJson,
  solveDualAspectFraming,
} from '../src/ligneClaire/cinemaFramingRig.ts';
import {
  PHASE4_FPS,
  PHASE4_SHORT_CLIPS,
  PHASE4_SHOTS,
  PHASE4_TOTAL_FRAMES,
  evaluatePhase4Frame,
  getNextChapterInTimeline,
  getShortClipFrameRange,
} from '../src/ligneClaire/phase4Timeline.ts';
import { MAX_CHAPTER_SPLAT_BYTES } from '../src/ligneClaire/sparkSplatLayer.ts';
import { snapDirectionalShadowFrustum } from '../src/ligneClaire/texelShadowSnap.ts';
import { buildWorldDetailTiers } from '../src/ligneClaire/worldDetailTiers.ts';
import { buildPhase3ChapterSet } from '../src/ligneClaire/chapterSets3d.ts';
import { DEFAULT_LIGNE_CLAIRE_CONFIG } from '../src/ligneClaire/ligneClaireCelShader.ts';
import { SobelInkShader, UnifiedCinemaGradeShader } from '../src/ligneClaire/sobelInkPass.ts';

console.log('=== GATE 1 VERIFICATION: Viewport Core, Spark Splat Occlusion, Clamped 9:16 & Texel Shadows ===');

// ---------------------------------------------------------------------------
// 1. Dual-Aspect Rig: Clamped 9:16 vFOV <= 52 deg + Dolly Pullback + Safe Zones
// ---------------------------------------------------------------------------
assert.equal(MAX_PORTRAIT_VFOV_DEG, 52, 'MAX_PORTRAIT_VFOV_DEG must be strictly 52');
assert.equal(ASPECT_SAFE_ZONES['9:16'].bottomSafePct, 22, '9:16 safe zone must lock bottom 22%');
assert.equal(ASPECT_SAFE_ZONES['16:9'].bottomSafePct, 12, '16:9 safe zone must lock bottom 12%');
assert.ok(PHASE4_SHORT_CLIPS.some((c) => c.clipId === 'ch4_dinar'), 'Timeline must tag ch4_dinar short clip');
const dinarRange = getShortClipFrameRange('ch4_dinar');
assert.ok(dinarRange && dinarRange.endFrame > dinarRange.startFrame, 'ch4_dinar short clip range invalid');

let clampedPortraitFrames = 0;
let maxObservedPortraitVFov = 0;
let maxPortraitDolly = 0;

const syntheticEnvelope = buildSyntheticVoEnvelope(PHASE4_TOTAL_FRAMES, PHASE4_FPS);
const parsedEnvelope = parseAudioDrivenEnvelopeJson(JSON.parse(JSON.stringify(syntheticEnvelope)));
assert.ok(parsedEnvelope && parsedEnvelope.frames.length === PHASE4_TOTAL_FRAMES + 1, 'Audio envelope JSON roundtrip failed');

for (let f = 0; f <= PHASE4_TOTAL_FRAMES; f++) {
  const ev16 = evaluatePhase4Frame(f, { aspectMode: '16:9', audioEnvelope: parsedEnvelope });
  const ev9 = evaluatePhase4Frame(f, { aspectMode: '9:16', audioEnvelope: parsedEnvelope });
  const ev9Repeat = evaluatePhase4Frame(f, { aspectMode: '9:16', audioEnvelope: parsedEnvelope });

  // Strict determinism check across repeated evaluations
  assert.deepEqual(ev9.cameraPos, ev9Repeat.cameraPos, `Non-deterministic 9:16 cameraPos at frame ${f}`);
  assert.deepEqual(ev9.cameraTarget, ev9Repeat.cameraTarget, `Non-deterministic 9:16 cameraTarget at frame ${f}`);
  assert.equal(ev9.cameraFov, ev9Repeat.cameraFov, `Non-deterministic vFOV at frame ${f}`);

  // Strict 9:16 vFOV clamp <= 52 degrees
  assert.ok(
    ev9.cameraFov <= MAX_PORTRAIT_VFOV_DEG + 1e-4,
    `9:16 vFOV blew past 52 deg at frame ${f}: ${ev9.cameraFov}`
  );
  maxObservedPortraitVFov = Math.max(maxObservedPortraitVFov, ev9.cameraFov);
  maxPortraitDolly = Math.max(maxPortraitDolly, ev9.framing.dollyOffsetM);
  if (ev9.framing.vFovClamped) clampedPortraitFrames++;

  // Cut frames must never smear across velocity motion blur
  if (ev16.isCutFrame) {
    assert.deepEqual(ev16.prevCameraPos, ev16.cameraPos, `16:9 cut frame ${f} must reset prevCameraPos`);
    assert.deepEqual(ev9.prevCameraPos, ev9.cameraPos, `9:16 cut frame ${f} must reset prevCameraPos`);
  }
}

assert.ok(clampedPortraitFrames > 100, `Expected wide shots to engage 52° portrait clamp + dolly, got ${clampedPortraitFrames}`);
assert.ok(maxPortraitDolly > 0.25, `Expected positive portrait dolly pullback, got ${maxPortraitDolly}`);

// Direct extreme wide-angle test: 48° 16:9 wide shot must clamp <= 52° in 9:16 and dolly back
const extremeSolve = solveDualAspectFraming({
  aspectMode: '9:16',
  basePos: [0, 2, 5],
  baseTarget: [0, 1.4, 0],
  baseVFovDeg: 48,
  subjectTarget: [0, 1.4, 0],
  subjectRadius: 1.8,
  maxExtraDollyM: 7.5,
});
assert.ok(extremeSolve.vFovDeg <= 52.0001, `Extreme 9:16 vFOV exceeded 52°: ${extremeSolve.vFovDeg}`);
assert.equal(extremeSolve.vFovClamped, true, 'Extreme 9:16 wide shot must report vFovClamped=true');
assert.ok(extremeSolve.dollyOffsetM > 1.0, `Expected significant dolly pullback, got ${extremeSolve.dollyOffsetM}`);
console.log(
  `[PASS] Dual-Aspect Clamped Rig verified: 9:16 max vFOV=${maxObservedPortraitVFov.toFixed(2)}° (<= 52°), ${clampedPortraitFrames} clamped frames, max dolly=+${maxPortraitDolly.toFixed(2)}m, safe zones 22%/12%.`
);

// ---------------------------------------------------------------------------
// 2. Deterministic PRNG & Cubic-Bezier Speed Ramps
// ---------------------------------------------------------------------------
const rngA = mulberry32(158242);
const rngB = mulberry32(158242);
for (let i = 0; i < 64; i++) {
  assert.equal(rngA(), rngB(), `mulberry32 diverged at sample ${i}`);
}
let prevEase = -1;
for (let i = 0; i <= 50; i++) {
  const e = evaluateCubicBezier(i / 50, [0.22, 0.05, 0.25, 1.0]);
  assert.ok(e >= prevEase - 1e-6, `Non-monotonic bezier easing at step ${i}`);
  prevEase = e;
}
const voAt40 = evaluateAudioEnvelopeAtFrame(parsedEnvelope, 40);
assert.ok(['closed', 'small_o', 'mid_ah', 'wide_ee'].includes(voAt40.mouthShape));
console.log('[PASS] Deterministic mulberry32 PRNG, cubic-bezier spline speed ramps, and Arabic VO envelope verified.');

// ---------------------------------------------------------------------------
// 3. @sparkjsdev/spark Integration & Two-Pass Depth-Aware Compositing Checks
// ---------------------------------------------------------------------------
assert.equal(typeof SparkRenderer, 'function', '@sparkjsdev/spark SparkRenderer export missing');
assert.equal(typeof SplatMesh, 'function', '@sparkjsdev/spark SplatMesh export missing');
assert.equal(MAX_CHAPTER_SPLAT_BYTES, 8 * 1024 * 1024, 'Chapter .spz budget must be capped at 8 MB');

const sparkSource = fs.readFileSync(path.resolve('src/ligneClaire/sparkSplatLayer.ts'), 'utf8');
assert.ok(sparkSource.includes("from '@sparkjsdev/spark'"), 'sparkSplatLayer must use @sparkjsdev/spark');
assert.ok(sparkSource.includes('depthTest: true'), 'SparkRenderer must enable depthTest: true');
assert.ok(sparkSource.includes('depthWrite: false'), 'SparkRenderer must set depthWrite: false');

const composerSource = fs.readFileSync(path.resolve('src/ligneClaire/ligneClaireComposer.ts'), 'utf8');
assert.ok(composerSource.includes('passATarget'), 'Composer missing Pass A RenderTarget');
assert.ok(composerSource.includes('sobelOutTarget'), 'Composer missing Sobel output target');
assert.ok(composerSource.includes('splatLayer.splatScene'), 'Composer missing Pass B Spark splat compositing');
assert.ok(composerSource.includes('readPixelsRGBA8'), 'Composer missing uncompressed 8-bit RGBA readback');
assert.ok(composerSource.includes('readPixelsRGBA16'), 'Composer missing true 16-bit RGBA readback');
assert.ok(!composerSource.includes('image/jpeg'), 'Composer must never encode JPEG');

assert.ok(SobelInkShader.fragmentShader.includes('perspectiveDepthToViewZ'), 'SobelInkShader missing depth linearization');
assert.ok(UnifiedCinemaGradeShader.fragmentShader.includes('acesFilmic'), 'Pass C missing shared ACES Filmic tone mapping');
assert.ok(UnifiedCinemaGradeShader.fragmentShader.includes('uLutStrength'), 'Pass C missing warm/cool LUT pass');
assert.ok(UnifiedCinemaGradeShader.fragmentShader.includes('uDitherSteps'), 'Pass C missing 8/10-bit blue-noise dithering');

// Sliding window next-chapter prefetch check
const nextAfterRome = getNextChapterInTimeline('rome_1582_piazza');
const nextAfterAachen = getNextChapterInTimeline('aachen_cutaway');
const nextAfterBaghdad = getNextChapterInTimeline('baghdad_observatory');
assert.equal(nextAfterRome, 'aachen_cutaway');
assert.equal(nextAfterAachen, 'baghdad_observatory');
assert.equal(nextAfterBaghdad, 'study_room');
console.log('[PASS] @sparkjsdev/spark Pass B depth-tested compositing, Pass C ACES+LUT+dither, and [current, next] sliding window verified.');

// ---------------------------------------------------------------------------
// 4. Texel-Snapped Directional Shadows across 60s Continuous Tracking Shot
// ---------------------------------------------------------------------------
const dirLight = new THREE.DirectionalLight(0xffcf92, 2.2);
dirLight.shadow.mapSize.set(2048, 2048);
dirLight.shadow.camera.left = -8.5;
dirLight.shadow.camera.right = 8.5;
dirLight.shadow.camera.top = 8.5;
dirLight.shadow.camera.bottom = -8.5;
dirLight.shadow.camera.near = 0.5;
dirLight.shadow.camera.far = 38;

const sunDir = new THREE.Vector3(-0.78, 0.50, -0.37).normalize();
const shadowSizes = new Set();
for (let f = 0; f < 1440; f += 12) {
  const focus = new THREE.Vector3(Math.sin(f * 0.01) * 18.0, 1.5, -f * 0.04);
  const snap = snapDirectionalShadowFrustum(dirLight, sunDir, focus, 8.5, 14);
  assert.ok(Number.isFinite(snap.worldUnitsPerTexel) && snap.worldUnitsPerTexel > 0);
  shadowSizes.add(snap.worldUnitsPerTexel.toFixed(6));

  // Verify snapped target aligns to exact texel grid in light space
  const zAxis = sunDir.clone().normalize();
  const upRef = Math.abs(zAxis.y) > 0.95 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0);
  const xAxis = new THREE.Vector3().crossVectors(upRef, zAxis).normalize();
  const yAxis = new THREE.Vector3().crossVectors(zAxis, xAxis).normalize();
  const exactTexel = (8.5 * 2) / 2048;
  const lx = dirLight.target.position.dot(xAxis) / exactTexel;
  const ly = dirLight.target.position.dot(yAxis) / exactTexel;
  assert.ok(Math.abs(lx - Math.round(lx)) < 1e-4, `Shadow X not snapped to texel grid at frame ${f}: ${lx}`);
  assert.ok(Math.abs(ly - Math.round(ly)) < 1e-4, `Shadow Y not snapped to texel grid at frame ${f}: ${ly}`);
}
assert.equal(shadowSizes.size, 1, 'Shadow worldUnitsPerTexel must stay strictly constant across tracking glide');
console.log(`[PASS] Texel-snapped directional shadows verified over 60s glide (texel=${[...shadowSizes][0]}m, zero swimming).`);

// ---------------------------------------------------------------------------
// 5. 3-Tier World Detail Budget (< 120 Draw Calls per Chapter) & Clean Disposal
// ---------------------------------------------------------------------------
const chapters = ['rome_1582_piazza', 'aachen_cutaway', 'baghdad_observatory'];
for (const chapterId of chapters) {
  const set = buildPhase3ChapterSet(chapterId, DEFAULT_LIGNE_CLAIRE_CONFIG, 158203);
  const tiers = buildWorldDetailTiers(chapterId, DEFAULT_LIGNE_CLAIRE_CONFIG);

  let meshDrawCalls = 0;
  set.root.traverse((obj) => {
    if (obj.isMesh || obj.isInstancedMesh || obj.isPoints) meshDrawCalls++;
  });
  tiers.root.traverse((obj) => {
    if (obj.isMesh || obj.isInstancedMesh || obj.isPoints) meshDrawCalls++;
  });

  // Add realistic overhead (+18 draw calls for 12fps puppet layers, god-rays, 2D FX, and Pass B splat)
  const projectedTotalDrawCalls = meshDrawCalls + 18;
  assert.ok(
    projectedTotalDrawCalls < 120,
    `Chapter ${chapterId} exceeded 120 draw-call budget: ${projectedTotalDrawCalls}`
  );
  let hasExcludedSkyCard = false;
  tiers.root.traverse((obj) => {
    if (obj.isMesh && !obj.isInstancedMesh && obj.userData.excludeFromSobel === true) {
      hasExcludedSkyCard = true;
    }
  });
  assert.equal(hasExcludedSkyCard, true, 'Tier 3 sky horizon card must skip Sobel ink');
  assert.equal(tiers.midgroundDrawCalls, 3, 'Tier 2 instanced midground must batch into 3 draw calls');
  assert.ok(tiers.midgroundInstanceCount >= 28, `Expected instanced midground architecture for ${chapterId}`);

  set.dispose();
  tiers.dispose();
  console.log(
    `[PASS] Chapter ${chapterId}: ${meshDrawCalls} set+tier draw calls (~${projectedTotalDrawCalls} total < 120 budget), ${tiers.midgroundInstanceCount} instanced midground silhouettes, clean disposal.`
  );
}

console.log('=== GATE 1 VERIFICATION PASSED (ALL CHECKS GREEN) ===');
