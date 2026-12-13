import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { DEFAULT_LIGNE_CLAIRE_CONFIG } from '../src/ligneClaire/ligneClaireCelShader.ts';
import { createChapterPainterlyAoPack } from '../src/ligneClaire/painterlyAoMaps.ts';
import {
  auditChapterSetGrounding,
  buildPhase3ChapterSet,
} from '../src/ligneClaire/chapterSets3d.ts';

console.log('=== Phase 3 Gate Verification: Procedural 3D Sets, Baked AO & Zero Floating Props ===');

// 1. Verify Blender bpy scripts exist
const bpyFiles = [
  'blender_sets/common_ligne_claire.py',
  'blender_sets/build_rome_1582_piazza.py',
  'blender_sets/build_aachen_cutaway.py',
  'blender_sets/build_baghdad_observatory.py',
  'blender_sets/build_all_sets.py',
];
for (const rel of bpyFiles) {
  const full = path.resolve(process.cwd(), rel);
  assert.ok(fs.existsSync(full), `Missing Blender script: ${rel}`);
  const stat = fs.statSync(full);
  assert.ok(stat.size > 300, `Blender script unexpectedly empty: ${rel}`);
}
console.log(`[PASS] All ${bpyFiles.length} reusable Blender bpy scripts verified on disk.`);

// 2. Verify baked AO + painterly brushstroke maps (determinism & baked crevice AO darkening)
const chapterIds = ['rome_1582_piazza', 'aachen_cutaway', 'baghdad_observatory'];
for (const cid of chapterIds) {
  const packA = createChapterPainterlyAoPack(cid, 158203);
  const packB = createChapterPainterlyAoPack(cid, 158203);
  assert.equal(packA.wallAoMap.colorSpace, THREE.SRGBColorSpace);
  assert.equal(packA.floorAoMap.colorSpace, THREE.SRGBColorSpace);

  const imgA = packA.wallAoMap.image;
  const imgB = packB.wallAoMap.image;
  assert.ok(imgA && imgA.data && imgB && imgB.data, 'Fallback DataTexture pixels missing');
  // Deterministic check across first 256 bytes
  for (let i = 0; i < 256; i++) {
    assert.equal(imgA.data[i], imgB.data[i], `Non-deterministic painterly AO pixel at ${i} for ${cid}`);
  }
  // Check baked vertical AO: bottom seam row (y = size - 1) must be darker than mid-wall row (y = size / 2)
  const s = imgA.width;
  let midLuma = 0;
  let botLuma = 0;
  for (let x = 0; x < s; x++) {
    const midIdx = (Math.floor(s * 0.5) * s + x) * 4;
    const botIdx = ((s - 1) * s + x) * 4;
    midLuma += imgA.data[midIdx];
    botLuma += imgA.data[botIdx];
  }
  assert.ok(
    botLuma < midLuma * 0.85,
    `Baked ground-seam AO expected darker bottom row for ${cid} (bot=${botLuma}, mid=${midLuma})`
  );
  packA.dispose();
  packB.dispose();
}
console.log('[PASS] Deterministic painterly AO & brushstroke maps verified (baked ground-seam AO active).');

// 3. Instantiate all 3 Phase 3 architectural sets and audit zero floating props + sightlines
for (const cid of chapterIds) {
  const set = buildPhase3ChapterSet(cid, DEFAULT_LIGNE_CLAIRE_CONFIG, 158203);
  assert.equal(set.id, cid);
  assert.ok(set.celMaterials.length >= 5, `${cid} should have multi-material Color-ID cel zones`);
  assert.ok(set.geometries.length >= 10, `${cid} should have rich procedural geometry`);

  // Verify non-box architectural primitives exist (ExtrudeGeometry arches / LatheGeometry columns or dome)
  const geoTypes = new Set(set.geometries.map((g) => g.type));
  assert.ok(
    geoTypes.has('ExtrudeGeometry'),
    `${cid} must include ExtrudeGeometry arched architecture`
  );
  assert.ok(
    geoTypes.has('LatheGeometry'),
    `${cid} must include LatheGeometry columns, dome, or amphorae`
  );

  // Zero-floating prop mathematical audit
  const audit = auditChapterSetGrounding(cid, set.root, set.groundingRecords, 0.008);
  assert.ok(audit.checkedCount >= 8, `${cid} grounding audit checked too few items (${audit.checkedCount})`);
  assert.equal(
    audit.floatingProps.length,
    0,
    `${cid} has floating props: ${JSON.stringify(audit.floatingProps)}`
  );
  assert.ok(audit.passed, `${cid} failed grounding audit`);

  // Verify all 4 zoomed still camera presets have valid sightlines & finite coordinates
  assert.equal(set.stillPresets.length, 4, `${cid} must provide 4 zoomed still gate angles`);
  for (const preset of set.stillPresets) {
    const p = new THREE.Vector3(...preset.pos);
    const t = new THREE.Vector3(...preset.target);
    assert.ok(Number.isFinite(p.length()) && Number.isFinite(t.length()), `Non-finite camera in ${cid}:${preset.id}`);
    const dist = p.distanceTo(t);
    assert.ok(dist >= 1.8 && dist <= 15.0, `Sightline distance out of range (${dist.toFixed(2)}m) in ${cid}:${preset.id}`);
    assert.ok(preset.fov >= 24 && preset.fov <= 55, `Invalid FOV ${preset.fov} in ${cid}:${preset.id}`);
  }

  console.log(
    `[PASS] ${set.label}: ${audit.checkedCount}/${audit.checkedCount} props grounded (max err ${(
      audit.maxErrorM * 1000
    ).toFixed(2)}mm) · 4 zoomed stills verified · ${set.geometries.length} clean geometries.`
  );
  set.dispose();
}

console.log('=== PHASE 3 GATE VERIFICATION PASSED (0 FLOATING PROPS) ===');
