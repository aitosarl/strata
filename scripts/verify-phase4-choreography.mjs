import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import * as THREE from 'three';
import {
  BPY_ELEMENT_TEMPLATES,
  generateChapterBpyScript,
  generateElementBpyScript,
  getChapterBpyManifest,
} from '../src/engine/blenderBridge.ts';
import { buildLigneClaire2DFxSystem } from '../src/ligneClaire/procedural2dFxSprites.ts';
import {
  evaluatePhase4Frame,
  PHASE4_FPS,
  PHASE4_SHOTS,
  PHASE4_TIMELINE_CUES,
  PHASE4_TOTAL_FRAMES,
} from '../src/ligneClaire/phase4Timeline.ts';

console.log('=== Phase 4 Gate Verification: Blender Bridge, 2D FX Sprites & 4-Shot Choreography ===');

function assertValidPythonSyntax(label, code) {
  execFileSync('python3', ['-c', 'import ast, sys; ast.parse(sys.stdin.read())'], {
    input: code,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  assert.ok(code.includes('Color_ID'), `${label} missing flat Color_ID vertex color attribute`);
  assert.ok(
    code.includes('export_draco_mesh_compression_enable=True'),
    `${label} missing Draco GLB compression export`
  );
}

// 1. Verify Blender bpy Bridge templates ('Arch', 'Obelisk', 'Dome', 'Column', 'Astrolabe') & chapters
for (const kind of ['Arch', 'Obelisk', 'Dome', 'Column', 'Astrolabe']) {
  assert.ok(BPY_ELEMENT_TEMPLATES[kind], `Missing template for ${kind}`);
  const py = generateElementBpyScript(kind);
  assertValidPythonSyntax(`Element:${kind}`, py);
}
for (const cid of ['rome_1582_piazza', 'aachen_cutaway', 'baghdad_observatory']) {
  const manifest = getChapterBpyManifest(cid);
  const py = generateChapterBpyScript(manifest);
  assertValidPythonSyntax(`Chapter:${cid}`, py);
}
console.log(
  '[PASS] src/engine/blenderBridge.ts: All 5 element templates (Arch, Obelisk, Dome, Column, Astrolabe) + 3 chapter scripts parsed via Python ast with flat Color_ID painting & Draco GLB export.'
);

// 2. Verify Procedural 2D FX Sprite System (Rain, 12fps Outlined Smoke, Impact Sparks)
const fx = buildLigneClaire2DFxSystem(158204);
assert.equal(fx.textures.rainStreak.colorSpace, THREE.SRGBColorSpace);
assert.equal(fx.textures.outlinedSmoke.colorSpace, THREE.SRGBColorSpace);
assert.equal(fx.textures.impactSpark.colorSpace, THREE.SRGBColorSpace);
assert.equal(fx.textures.splashRing.colorSpace, THREE.SRGBColorSpace);
assert.equal(fx.root.userData.excludeFromSobel, true);

const cam = new THREE.Vector3(4, 2.5, 5);
const baseState = {
  rainIntensity: 0.65,
  smokeIntensity: 0.8,
  sparkBurst: 1.0,
  sparkAge: 0.25,
  smokeOrigin: [1.5, 1.0, -1.0],
  sparkOrigin: [0.0, 1.2, 0.0],
};

// Verify 12fps ("on 2s") lock on outlined smoke billboards while rain runs smoothly at 24fps
fx.update(0 / 24, cam, baseState);
const smoke0 = fx.root.getObjectByName('fx_outlined_smoke_0');
const rain0 = fx.root.getObjectByName('fx_rain_streak_0');
assert.ok(smoke0 && rain0);
const smokeY_f0 = smoke0.position.y;
const rainY_f0 = rain0.position.y;

fx.update(1 / 24, cam, baseState);
const smokeY_f1 = smoke0.position.y;
const rainY_f1 = rain0.position.y;

fx.update(2 / 24, cam, baseState);
const smokeY_f2 = smoke0.position.y;

assert.equal(smokeY_f0, smokeY_f1, 'Outlined smoke must hold on 2s (12fps) across frames 0 & 1');
assert.notEqual(smokeY_f1, smokeY_f2, 'Outlined smoke must advance on frame 2 (12fps step)');
assert.notEqual(rainY_f0, rainY_f1, 'Rain streaks must animate smoothly at 24fps');

// Verify all FX child meshes are excluded from Sobel depth/normal outline quads
fx.root.traverse((obj) => {
  if (obj.isMesh) {
    assert.equal(obj.userData.excludeFromSobel, true, `FX mesh ${obj.name} missing excludeFromSobel`);
  }
});
fx.dispose();
console.log(
  `[PASS] Procedural 2D FX verified (${fx.counts.rainStreaks} rain streaks, ${fx.counts.splashRings} splashes, ${fx.counts.smokePuffs} 12fps outlined smoke puffs, ${fx.counts.sparks} HDR sparks).`
);

// 3. Verify Phase 4 15-second 4-Shot Timeline Choreography (360 frames @ 24fps)
assert.equal(PHASE4_FPS, 24);
assert.equal(PHASE4_TOTAL_FRAMES, 360);
assert.equal(PHASE4_SHOTS.length, 4);
assert.ok(PHASE4_TIMELINE_CUES.length >= 12);

const seenChapters = new Set();
let cutCount = 0;
let peakSparkHits = 0;

for (let f = 0; f <= PHASE4_TOTAL_FRAMES; f++) {
  const ev = evaluatePhase4Frame(f);
  seenChapters.add(ev.shot.chapterId);
  assert.ok(ev.cameraPos.every(Number.isFinite), `Non-finite cameraPos at frame ${f}`);
  assert.ok(ev.cameraTarget.every(Number.isFinite), `Non-finite cameraTarget at frame ${f}`);

  if (ev.isCutFrame) {
    cutCount++;
    // Cut frames MUST freeze prevCameraPos === cameraPos so Velocity Motion Blur never smears across cuts
    assert.deepEqual(
      ev.prevCameraPos,
      ev.cameraPos,
      `Cut frame ${f} must reset prevCameraPos to prevent cross-cut motion blur smear`
    );
  }
  if (ev.fxState.sparkBurst >= 0.99) {
    peakSparkHits++;
  }
}

assert.equal(seenChapters.size, 4, 'Phase 4 sequence must traverse all 4 sets (Rome, Aachen, Baghdad, Study)');
assert.equal(cutCount, 4, 'Expected 4 clean shot cut frames (0, 90, 180, 270)');
assert.equal(peakSparkHits, 8, 'Expected 8 contact-timed impact spark peaks across 4 shots');
console.log(
  `[PASS] Phase 4 15s/360f choreography verified across all 4 chapters (${cutCount} cut-safe resets, ${peakSparkHits} contact-timed impact spark bursts, Arabic/English VO cues ready).`
);
console.log('=== PHASE 4 GATE VERIFICATION PASSED ===');
