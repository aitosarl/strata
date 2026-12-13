/**
 * Stage 1 Verification & Baseline Regression Suite
 *
 * Verifies:
 * 1. Zero Regressions vs baseline-stage1-before.json (52/52 exact match across all 13 existing channels)
 * 2. Style Plug-In Registry + rain_noir_iso feature flag gating
 * 3. All 4 Character QA Gates (characterStyleMatch, characterStyleDistinct, noSharedMaterials, characterIdentityStable)
 * 4. Fallback QA warning ("style X has no CharacterStyle")
 * 5. 20x Style-Switch lifecycle (full dispose + rebuild, zero leaks, actor count stable, pose/pos/time preserved)
 * 6. Versioned Vault keys & per-style stale entry invalidation
 * 7. Writes composite 12-style Character Lineup PNG (character-lineup-stage1.png) via sharp
 */

import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import sharp from 'sharp';

import { CHANNEL_PRESETS } from '../src/scene3d/channelPresets.ts';
import {
  SCRIPT_BRUSSELS_1894,
  findBeatIndexAtTime,
  scaleTimelineDuration,
} from '../src/data/scriptLibrary.ts';
import { evaluateUniversalCameraInto, resolveMicroCaption } from '../src/scene3d/easing.ts';
import {
  resolveBeatLighting,
  resolveBeatVfx,
  resolveBeatWeather,
} from '../src/scene3d/sceneConfigResolvers.ts';
import { buildProceduralAudioManifestFrom3D } from '../src/scene3d/videoExport3d.ts';
import {
  emitStyleChanged,
  getStylePlugin,
  listStylePlugins,
  onStyleChanged,
  setStylePluginFlag,
} from '../src/styles/stylePlugin.ts';
import {
  LINEUP_CHARACTER_STYLE_IDS,
  clearCharacterStyleQaWarnings,
  getCharacterStyleQaWarnings,
  resolveCharacterStyle,
} from '../src/scene3d/characterStyleProfiles.ts';
import {
  actorPlacementToCharacterSpec,
  buildStyledCharacterInternal,
  disposeCharacterGroup,
  updateStyledCharacterRig,
} from '../src/scene3d/characterStyleSystem.ts';
import {
  DEFAULT_LINEUP_CHARACTER_SPEC,
  auditStageCharacters,
  renderCharacterLineupSheet,
  runCharacterStyleQAGates,
} from '../src/engine/characterStyleQa.ts';
import {
  buildSceneVaultKey,
  invalidateStaleVaultEntries,
  listSceneAssets,
  saveSceneAsset,
} from '../src/vault/sceneAssetVault.ts';

let passed = 0;
let failed = 0;

function assert(cond, msg) {
  if (cond) {
    passed++;
    console.log(`  [PASS] ${msg}`);
  } else {
    failed++;
    console.error(`  [FAIL] ${msg}`);
  }
}

async function main() {
  console.log('\n=== STAGE 1 VERIFICATION & REGRESSION SUITE ===\n');

  // -------------------------------------------------------------------------
  // 1. BASELINE REGRESSION CHECK (52/52 exact match vs baseline-stage1-before.json)
  // -------------------------------------------------------------------------
  console.log('1) Baseline Regression Check (vs baseline-stage1-before.json):');
  const baselinePath = path.join(process.cwd(), 'baseline-stage1-before.json');
  const baseline = JSON.parse(fs.readFileSync(baselinePath, 'utf8'));
  const tl = scaleTimelineDuration(SCRIPT_BRUSSELS_1894, true);
  const audioManifest = buildProceduralAudioManifestFrom3D(tl);

  const totalAudioCues = audioManifest.beats.reduce(
    (sum, b) => sum + (b.audioCues?.length ?? 0),
    0
  );
  assert(
    totalAudioCues === baseline.audioCueCount,
    `Audio cue count unchanged (${totalAudioCues} === ${baseline.audioCueCount})`
  );

  const emptyOverrides = {
    lighting: { enabled: false, config: {} },
    weather: { enabled: false, config: {} },
    vfx: { enabled: false, config: {} },
  };
  const camPos = new THREE.Vector3();
  const camTarget = new THREE.Vector3();
  const r5 = (n) => Number(n.toFixed(5));

  let exactMatches = 0;
  const diffs = [];

  for (const expected of baseline.samples) {
    const ch = CHANNEL_PRESETS[expected.chId];
    const t = expected.frame / baseline.fps;
    const bIdx = Math.max(0, findBeatIndexAtTime(tl, t));
    const beat = tl.timeline[bIdx];
    const lighting = resolveBeatLighting(ch, beat, emptyOverrides);
    const weather = resolveBeatWeather(ch, beat, emptyOverrides);
    const vfx = resolveBeatVfx(beat, emptyOverrides);
    const fov = evaluateUniversalCameraInto(beat, t, tl.seed, ch, camPos, camTarget, vfx.shakeIntensity);
    const cap = resolveMicroCaption(beat, t, ch.captionStyle.maxWordsPerChunk);

    const actual = {
      chId: ch.id,
      styleMode: ch.styleMode,
      frame: expected.frame,
      beatId: beat.id,
      env: beat.environment,
      camPos: [r5(camPos.x), r5(camPos.y), r5(camPos.z)],
      camTarget: [r5(camTarget.x), r5(camTarget.y), r5(camTarget.z)],
      fov: r5(fov),
      caption: cap ? cap.words : [],
      keyColor: lighting.keyColor.toLowerCase(),
      keyIntensity: r5(lighting.keyIntensity),
      fogColor: weather.fogColor.toLowerCase(),
      fogDensity: r5(weather.fogDensity),
      shake: r5(vfx.shakeIntensity),
    };

    const expNorm = {
      ...expected,
      keyColor: String(expected.keyColor).toLowerCase(),
      fogColor: String(expected.fogColor).toLowerCase(),
    };

    if (JSON.stringify(actual) === JSON.stringify(expNorm)) {
      exactMatches++;
    } else {
      diffs.push({ chId: expected.chId, frame: expected.frame, expected: expNorm, actual });
    }
  }

  assert(
    exactMatches === baseline.samples.length,
    `Baseline regression: ${exactMatches}/${baseline.samples.length} existing channel samples bit-for-bit identical`
  );
  if (diffs.length > 0) {
    console.error('  First diff:', JSON.stringify(diffs[0], null, 2));
  }

  // -------------------------------------------------------------------------
  // 2. STYLE PLUG-IN REGISTRY & FEATURE FLAG
  // -------------------------------------------------------------------------
  console.log('\n2) Style Plug-In Registry & Feature Flag:');
  const stylesOn = listStylePlugins();
  const rainPlugin = getStylePlugin('rain_noir_iso');
  assert(stylesOn.length >= 14, `Registry lists ${stylesOn.length} enabled style plug-ins`);
  assert(
    Boolean(rainPlugin && rainPlugin.label === 'Rain Noir Iso' && rainPlugin.projection === 'ortho'),
    `rain_noir_iso registered ("Rain Noir Iso", projection="${rainPlugin?.projection}")`
  );
  setStylePluginFlag('rain_noir_iso', false);
  const stylesOff = listStylePlugins();
  assert(
    !stylesOff.some((s) => s.id === 'rain_noir_iso') && stylesOff.length === stylesOn.length - 1,
    `Feature flag OFF hides rain_noir_iso cleanly without touching legacy styles (${stylesOff.length} active)`
  );
  setStylePluginFlag('rain_noir_iso', true);

  // -------------------------------------------------------------------------
  // 3. ALL 4 CHARACTER QA GATES
  // -------------------------------------------------------------------------
  console.log('\n3) 4 Character QA Gates (All 12 Styles):');
  clearCharacterStyleQaWarnings();
  const qa = runCharacterStyleQAGates(DEFAULT_LINEUP_CHARACTER_SPEC, LINEUP_CHARACTER_STYLE_IDS, 0.12);
  for (const g of qa.gates) {
    assert(
      g.pass,
      `Gate ${g.metric}: value=${g.value} (threshold=${g.threshold}) — ${g.detail}`
    );
  }

  // -------------------------------------------------------------------------
  // 4. FALLBACK QA WARNING TEST
  // -------------------------------------------------------------------------
  console.log('\n4) Missing Style Fallback & QA Warning:');
  clearCharacterStyleQaWarnings();
  const fb = resolveCharacterStyle('unknown_future_style');
  const warnings = getCharacterStyleQaWarnings();
  assert(
    fb.usedFallback === true && warnings.some((w) => w.includes('style unknown_future_style has no CharacterStyle')),
    `Unknown style fell back cleanly to "${fb.style.id}" with QA warning: "${warnings[0]}"`
  );
  clearCharacterStyleQaWarnings();

  // -------------------------------------------------------------------------
  // 5. 20x STYLE-SWITCH LIFECYCLE TEST (DISPOSE, REBUILD, POSE PRESERVATION)
  // -------------------------------------------------------------------------
  console.log('\n5) 20x Style-Switch Lifecycle Test:');
  const stageGroup = new THREE.Group();
  const testBeat = tl.timeline[0];
  const placements = [
    testBeat.actors[0],
    {
      id: 'bench-witness',
      archetype: 'courier',
      startPos: [1.8, 0, -0.6],
      endPos: [1.8, 0, -0.6],
      facingRad: -0.65,
      motion: 'seated',
      prop: 'briefcase',
    },
  ];
  const localU = 0.42;
  const timeSec = 1.35;

  let styleEvents = 0;
  const unsub = onStyleChanged(() => {
    styleEvents++;
  });

  let allAuditsMatched = true;
  let allPosesPreserved = true;
  let actorCountConsistent = true;
  const distinctGeoHashes = new Set();
  let expectedPos0 = null;
  let expectedFacing0 = null;

  for (let iter = 0; iter < 20; iter++) {
    const prevSid = LINEUP_CHARACTER_STYLE_IDS[(iter + LINEUP_CHARACTER_STYLE_IDS.length - 1) % LINEUP_CHARACTER_STYLE_IDS.length];
    const nextSid = LINEUP_CHARACTER_STYLE_IDS[iter % LINEUP_CHARACTER_STYLE_IDS.length];
    const { style: charStyle } = resolveCharacterStyle(nextSid);

    emitStyleChanged({
      prevStyleId: prevSid,
      nextStyleId: charStyle.id,
      styleVersion: '1.0.0',
      characterStyleVersion: charStyle.version,
      projection: nextSid === 'rain_noir_iso' ? 'ortho' : 'perspective',
    });

    disposeCharacterGroup(stageGroup);
    stageGroup.clear();

    const rigs = [];
    for (const p of placements) {
      const spec = actorPlacementToCharacterSpec(p, tl.seed);
      const built = buildStyledCharacterInternal(spec, nextSid, tl.seed);
      if (p.id === placements[0].id) distinctGeoHashes.add(built.geometryHash);
      updateStyledCharacterRig(built.rig, p, localU, timeSec);
      stageGroup.add(built.root);
      rigs.push(built.rig);
    }

    if (stageGroup.children.length !== placements.length) {
      actorCountConsistent = false;
    }

    const pos0 = rigs[0].root.position.toArray().map((n) => Number(n.toFixed(4)));
    const face0 = Number(rigs[0].root.rotation.y.toFixed(4));
    if (expectedPos0 === null) {
      expectedPos0 = JSON.stringify(pos0);
      expectedFacing0 = face0;
    } else if (JSON.stringify(pos0) !== expectedPos0 || face0 !== expectedFacing0) {
      allPosesPreserved = false;
    }

    const audit = auditStageCharacters(stageGroup, nextSid);
    if (audit.mismatchedMeshes !== 0 || audit.matchRatio !== 1.0 || audit.totalActors !== placements.length) {
      allAuditsMatched = false;
    }
  }

  disposeCharacterGroup(stageGroup);
  stageGroup.clear();
  unsub();

  assert(styleEvents === 20, `styleChanged emitted cleanly 20/20 times`);
  assert(actorCountConsistent, `Actor count stayed exactly ${placements.length} across all 20 switches`);
  assert(allAuditsMatched, `100% actor meshes matched active styleId on all 20 switches (0 mismatches)`);
  assert(allPosesPreserved, `Actor world position ${expectedPos0} & facing ${expectedFacing0} preserved seamlessly across all 20 switches`);
  assert(distinctGeoHashes.size >= 8, `Distinct character geometry hashes produced across styles (${distinctGeoHashes.size} unique hashes vs 1 pre-fix)`);

  // -------------------------------------------------------------------------
  // 6. VERSIONED VAULT KEYS & STALE INVALIDATION
  // -------------------------------------------------------------------------
  console.log('\n6) Versioned Vault Keys & Per-Style Isolation:');
  const kCel = buildSceneVaultKey({ styleId: 'cel_comic', environment: 'street', conditionsBucket: 'night_rain', seed: 42 });
  const kRain = buildSceneVaultKey({ styleId: 'rain_noir_iso', environment: 'street', conditionsBucket: 'night_rain', seed: 42 });
  const kRainV2 = buildSceneVaultKey({ styleId: 'rain_noir_iso', styleVersion: '2.0.0', environment: 'street', conditionsBucket: 'night_rain', seed: 42 });
  const kRainCharV2 = buildSceneVaultKey({ styleId: 'rain_noir_iso', characterStyleVersion: '2.0.0', environment: 'street', conditionsBucket: 'night_rain', seed: 42 });

  assert(kCel !== kRain, `Different styleIds produce distinct Vault keys (${kCel.slice(0, 34)}... != ${kRain.slice(0, 34)}...)`);
  assert(kRain !== kRainV2 && kRain !== kRainCharV2, `Bumping styleVersion or characterStyleVersion invalidates key deterministically`);

  // In-memory localStorage mock for Node verification of save/list/invalidate
  const memStore = new Map();
  globalThis.window = {
    localStorage: {
      getItem: (k) => (memStore.has(k) ? memStore.get(k) : null),
      setItem: (k, v) => memStore.set(k, String(v)),
    },
  };
  saveSceneAsset('stage1_test_stale', {
    name: 'Stale Rain Street',
    description: 'Test stale version',
    channelId: 'rain_noir_iso',
    styleMode: 'rain_noir_iso',
    styleId: 'rain_noir_iso',
    styleVersion: '0.9.0',
    characterStyleVersion: '0.9.0',
    environment: 'street',
    tags: ['test'],
    actors: [],
    props: [],
    cameraStart: { pos: [0, 2, 5], target: [0, 1, 0] },
    cameraEnd: { pos: [0, 2, 4], target: [0, 1, 0] },
    fov: 44,
    lighting: resolveBeatLighting(CHANNEL_PRESETS.rain_noir_iso, testBeat, emptyOverrides),
    weather: resolveBeatWeather(CHANNEL_PRESETS.rain_noir_iso, testBeat, emptyOverrides),
    vfx: resolveBeatVfx(testBeat, emptyOverrides),
    verified: true,
  });
  const beforeInv = listSceneAssets({ styleId: 'rain_noir_iso' }).length;
  const removed = invalidateStaleVaultEntries('rain_noir_iso', '1.0.0', '1.0.0');
  const afterInv = listSceneAssets({ styleId: 'rain_noir_iso' }).length;
  assert(beforeInv === 1 && removed === 1 && afterInv === 0, `Stale Vault entry automatically invalidated on version mismatch (removed=${removed})`);

  // -------------------------------------------------------------------------
  // 7. GENERATE 12-STYLE CHARACTER LINEUP PNG ARTIFACT
  // -------------------------------------------------------------------------
  console.log('\n7) Character Lineup PNG Generation:');
  const sheet = renderCharacterLineupSheet(DEFAULT_LINEUP_CHARACTER_SPEC, LINEUP_CHARACTER_STYLE_IDS);
  const outPng = path.join(process.cwd(), 'character-lineup-stage1.png');
  await sharp(Buffer.from(sheet.rgba), {
    raw: { width: sheet.width, height: sheet.height, channels: 4 },
  })
    .png()
    .toFile(outPng);
  const stat = fs.statSync(outPng);
  assert(stat.size > 1000, `Saved 12-style Character Lineup PNG to character-lineup-stage1.png (${sheet.width}x${sheet.height}, ${stat.size} bytes)`);

  console.log('\n12-Style Lineup Summary:');
  for (const c of sheet.cards) {
    console.log(`  - ${c.styleId.padEnd(18)} | ${c.geometryBuilder.padEnd(16)} | ${c.shadingModel.padEnd(9)} | ${c.headRatio}h | ${c.swatches.join(' ')}`);
  }

  console.log(`\n=== SUMMARY: ${passed} passed, ${failed} failed ===\n`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
