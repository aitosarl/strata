#!/usr/bin/env node
/**
 * Gate 3 Verification Harness (6 Persistent Sets, Guardrail 2, Hero GLB Fallbacks, Zero Nondeterminism):
 * 1. Scans ALL files in `src/film/` for forbidden `Math.random(`, `Date.now(`, or `performance.now(`.
 * 2. Builds all 6 sets in `FILM_SET_REGISTRY`, checking Guardrail 2 `environmentIntensity` caps:
 *      - dark interiors (`set_a_desk`, `set_c_control_server`, `set_d_chamber_hallway`): strictly in [0.08, 0.15]
 *      - `set_f_deep_orbit`: strictly 0.0 and fogColorHex === null
 * 3. Builds `set_a_desk` across 3 distinct eras (1969, 1991, 2026) purely from JSON params.
 * 4. Verifies all 6 procedural hero fallbacks (`n1_engine`, `t15_tokamak`, `ekranoplan`,
 *    `energia_buran`, `rotary_phone`, `geiger_counter`) are grounded at y=0 (|Box3.min.y| < 0.02)
 *    and composed of >= 3 distinct mesh parts (no bare boxes).
 * 5. Runs 10 consecutive set build -> update -> dispose switches cleanly.
 */

import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { FILM_SET_REGISTRY } from '../../src/film/sets/setRegistry.ts';
import { buildProceduralHeroFallback } from '../../src/film/assets/heroGlbLoader.ts';

function collectTsFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...collectTsFiles(full));
    else if (/\.(ts|tsx|js|mjs)$/.test(entry.name)) out.push(full);
  }
  return out;
}

function countMeshes(root) {
  let count = 0;
  root.traverse((o) => {
    if (o.isMesh) count++;
  });
  return count;
}

async function main() {
  // 1. Determinism static scan across src/film/
  const filmFiles = collectTsFiles(path.resolve('src/film'));
  const forbidden = /\b(Math\.random|Date\.now|performance\.now)\s*\(/;
  for (const file of filmFiles) {
    const src = fs.readFileSync(file, 'utf8');
    // Strip single-line comments before checking
    const codeOnly = src.replace(/\/\/.*$/gm, '');
    if (forbidden.test(codeOnly)) {
      throw new Error(`Determinism violation in ${file}: forbidden nondeterministic call detected!`);
    }
  }

  // Lightweight mock FilmStageContext for headless Node Three.js verification
  const dummyTex = new THREE.DataTexture(new Uint8Array([10, 20, 30, 255]), 1, 1);
  const ctx = {
    renderer: {},
    scene: new THREE.Scene(),
    camera: new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 140),
    seed: 19690720,
    isSoftwareGl: true,
    glbBaseUrl: '',
    screenTexture: dummyTex,
    pullbackTexture: null,
  };

  const dummyShot = {
    shotId: 'gate3_probe',
    title: 'Probe',
    t0: 0,
    t1: 4,
    renderMode: 'scene3d',
    setId: 'set_a_desk',
    camera: { posStart: [0, 1.5, 2.5], posEnd: [0, 1.5, 2.2], targetStart: [0, 1, 0], targetEnd: [0, 1, 0] },
  };

  // 2. Verify all 6 persistent sets & Guardrail 2 environmentIntensity caps
  const requiredSets = [
    'set_a_desk',
    'set_b_pad_moon',
    'set_c_control_server',
    'set_d_chamber_hallway',
    'set_e_world_street',
    'set_f_deep_orbit',
  ];
  const darkInteriors = new Set(['set_a_desk', 'set_c_control_server', 'set_d_chamber_hallway']);
  const setSummaries = {};

  for (const setId of requiredSets) {
    const builder = FILM_SET_REGISTRY[setId];
    if (!builder) throw new Error(`Missing required set builder: ${setId}`);
    const inst = await builder.build({ era: '1969', lampOn: true, blindsState: 'predawn' }, ctx);
    inst.update(1.2, 1.2, { ...dummyShot, setId });
    const meshCount = countMeshes(inst.root);
    if (meshCount < 4) {
      throw new Error(`Set ${setId} has too few meshes (${meshCount} < 4)`);
    }

    if (darkInteriors.has(setId)) {
      if (inst.environmentIntensity < 0.08 || inst.environmentIntensity > 0.15) {
        throw new Error(
          `Guardrail 2 violation on dark interior ${setId}: environmentIntensity=${inst.environmentIntensity} (must be in [0.08, 0.15])`
        );
      }
    }
    if (setId === 'set_f_deep_orbit') {
      if (inst.environmentIntensity !== 0.0) {
        throw new Error(`Guardrail 2 violation on set_f_deep_orbit: environmentIntensity=${inst.environmentIntensity} (must be 0.0)`);
      }
      if (inst.fogColorHex !== null) {
        throw new Error(`set_f_deep_orbit must have zero fog (fogColorHex === null), got ${inst.fogColorHex}`);
      }
    }

    setSummaries[setId] = {
      meshCount,
      environmentIntensity: inst.environmentIntensity,
      fogColorHex: inst.fogColorHex,
    };
    inst.dispose();
  }

  // 3. Verify Set A renders 3 distinct eras purely from JSON params
  const eraMeshCounts = {};
  for (const era of ['1969', '1991', '2026']) {
    const inst = await FILM_SET_REGISTRY.set_a_desk.build(
      { era, wallPhotoCount: era === '1969' ? 3 : era === '1991' ? 6 : 9, monitorType: era === '2026' ? 'slim' : 'crt' },
      ctx
    );
    eraMeshCounts[era] = countMeshes(inst.root);
    inst.dispose();
  }
  if (eraMeshCounts['1969'] === eraMeshCounts['2026']) {
    throw new Error(`Set A eras 1969 and 2026 produced identical mesh counts (${eraMeshCounts['1969']}); expected era differentiation`);
  }

  // 4. Verify all 6 composite multi-part hero GLB procedural fallbacks
  const heroKinds = ['n1_engine', 't15_tokamak', 'ekranoplan', 'energia_buran', 'rotary_phone', 'geiger_counter'];
  const heroSummaries = {};
  for (const kind of heroKinds) {
    const grp = buildProceduralHeroFallback(kind);
    grp.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(grp);
    const parts = countMeshes(grp);
    if (parts < 3) {
      throw new Error(`Hero fallback ${kind} has only ${parts} parts (must be >= 3 composite parts, no bare boxes)`);
    }
    if (Math.abs(box.min.y) > 0.02) {
      throw new Error(`Hero fallback ${kind} not grounded at y=0 (Box3.min.y=${box.min.y.toFixed(4)})`);
    }
    heroSummaries[kind] = { parts, minY: Number(box.min.y.toFixed(4)), height: Number((box.max.y - box.min.y).toFixed(3)) };
  }

  // 5. 10 consecutive set switches with strict disposal
  for (let i = 0; i < 10; i++) {
    const id = requiredSets[i % requiredSets.length];
    const inst = await FILM_SET_REGISTRY[id].build({ era: i % 2 === 0 ? '1969' : '1991' }, ctx);
    inst.update(i * 0.4, i * 0.4, { ...dummyShot, setId: id });
    inst.dispose();
  }

  dummyTex.dispose();

  console.log(
    JSON.stringify({
      gate: 'GATE_3_PASS',
      filesScannedForDeterminism: filmFiles.length,
      setsVerified: setSummaries,
      setAEraMeshCounts: eraMeshCounts,
      heroFallbacksVerified: heroSummaries,
      consecutiveSetSwitchesDisposed: 10,
    }, null, 2)
  );
}

main().catch((err) => {
  console.error('[verify-gate3] FAILED:', err);
  process.exit(1);
});
