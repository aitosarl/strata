/**
 * Style-Native Geometry Verification Script (`scripts/verify-style-packs.mjs`).
 *
 * Verifies:
 * 1. All 4 benchmark StylePacks implement buildMaterials, buildCharacter, buildEnvironment, buildLightingRig.
 * 2. ZERO shared BufferGeometry UUIDs and ZERO shared Material UUIDs across any pair of styleIds.
 * 3. Every character across all 4 styles & all 4 archetypes obeys exact 1.75m metric height & y = 0 grounding.
 * 4. Every environment builds 3-plane depth (Foreground, Midground, Background) + ground + skyBackdrop.
 * 5. Each style exhibits authentic style-native geometry & material physics (no filter-only shortcuts).
 * 6. Switching styles calls dispose() cleanly, marking every outgoing character & environment tree disposed.
 */

import * as THREE from 'three';
import {
  STYLE_PACK_IDS,
  STYLE_PACK_REGISTRY,
} from '../src/styles/stylePackRegistry.ts';
import { STANDARD_CHARACTER_HEIGHT_M } from '../src/styles/stylePack.ts';

const ARCHETYPES = ['investigator', 'courier', 'scholar', 'presenter'];
const SETS = ['courtroom', 'city_block', 'observatory', 'studio_minimal'];
const SEED = 202612;

function assert(cond, msg) {
  if (!cond) {
    throw new Error(`FAIL: ${msg}`);
  }
}

function collectResources(root) {
  const geomUuids = new Set();
  const matUuids = new Set();
  let meshCount = 0;
  let lineCount = 0;
  let totalVertices = 0;

  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      meshCount++;
      if (obj.geometry) {
        geomUuids.add(obj.geometry.uuid);
        const pos = obj.geometry.getAttribute('position');
        if (pos) totalVertices += pos.count;
      }
      const m = obj.material;
      if (Array.isArray(m)) {
        for (const item of m) if (item) matUuids.add(item.uuid);
      } else if (m) {
        matUuids.add(m.uuid);
      }
    } else if (obj instanceof THREE.LineSegments || obj instanceof THREE.Line) {
      lineCount++;
      if (obj.geometry) geomUuids.add(obj.geometry.uuid);
      if (obj.material) matUuids.add(obj.material.uuid);
    }
  });

  return { geomUuids, matUuids, meshCount, lineCount, totalVertices };
}

function measureCharacterBodyBounds(root) {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3();
  const childBox = new THREE.Box3();
  let hasBounds = false;

  root.traverse((obj) => {
    if (obj.userData?.isContactShadow) return;
    if (obj instanceof THREE.Mesh && obj.geometry) {
      obj.geometry.computeBoundingBox();
      if (obj.geometry.boundingBox) {
        childBox.copy(obj.geometry.boundingBox).applyMatrix4(obj.matrixWorld);
        if (!hasBounds) {
          box.copy(childBox);
          hasBounds = true;
        } else {
          box.union(childBox);
        }
      }
    }
  });

  return hasBounds ? box : null;
}

function setIntersectionCount(a, b) {
  let count = 0;
  for (const v of a) {
    if (b.has(v)) count++;
  }
  return count;
}

const defaultLightingState = {
  keyColor: '#fff1dc',
  keyIntensity: 1.9,
  keyAzimuthDeg: 38,
  keyElevationDeg: 46,
  fillColor: '#8aa4c2',
  ambientFill: 0.9,
  rimColor: '#4cc9f0',
  rimIntensity: 0.95,
  rimAngleDeg: -145,
  shadowContrast: 1.1,
  fogColor: 0x101824,
  fogDensity: 0.015,
  isSoftwareGl: true,
};

const perStyleCharGeoms = {};
const perStyleCharMats = {};
const perStyleEnvGeoms = {};
const perStyleEnvMats = {};
const summaryRows = [];

for (const styleId of STYLE_PACK_IDS) {
  const pack = STYLE_PACK_REGISTRY[styleId];
  assert(pack, `Missing StylePack registration for ${styleId}`);
  assert(typeof pack.buildMaterials === 'function', `${styleId}.buildMaterials missing`);
  assert(typeof pack.buildCharacter === 'function', `${styleId}.buildCharacter missing`);
  assert(typeof pack.buildEnvironment === 'function', `${styleId}.buildEnvironment missing`);
  assert(typeof pack.buildLightingRig === 'function', `${styleId}.buildLightingRig missing`);

  const materials = pack.buildMaterials();
  const lightingRig = pack.buildLightingRig(defaultLightingState);
  assert(lightingRig.keyLight instanceof THREE.DirectionalLight, `${styleId} missing keyLight`);
  assert(lightingRig.fillLight instanceof THREE.HemisphereLight, `${styleId} missing fillLight`);
  assert(lightingRig.rimLight instanceof THREE.DirectionalLight, `${styleId} missing rimLight`);
  assert(lightingRig.fog, `${styleId} missing fog`);
  lightingRig.applyState(defaultLightingState);

  const charGeomSet = new Set();
  const charMatSet = new Set();
  let sampleCharMeshes = 0;
  let sampleCharLines = 0;
  let sampleCharVerts = 0;

  // Verify all 4 archetypes for 1.75m height, y=0 grounding, ownership, and motion updates
  for (let i = 0; i < ARCHETYPES.length; i++) {
    const archetype = ARCHETYPES[i];
    const poseState = {
      id: `${styleId}_actor_${i}`,
      archetype,
      motion: 'idle',
      prop: i === 0 ? 'briefcase' : i === 1 ? 'lantern' : i === 2 ? 'scroll' : 'none',
      facingRad: 0,
      phase: 0,
      timeSec: 0,
    };

    const built = pack.buildCharacter(poseState, SEED + i * 31, materials);
    assert(built.styleId === styleId, `${styleId} character returned mismatched styleId`);
    assert(
      Math.abs(built.heightM - STANDARD_CHARACTER_HEIGHT_M) < 0.001,
      `${styleId}/${archetype} heightM=${built.heightM} != 1.75`
    );
    assert(
      built.contactShadow && built.contactShadow.userData?.isContactShadow === true,
      `${styleId}/${archetype} missing contact shadow`
    );

    const bounds = measureCharacterBodyBounds(built.root);
    assert(bounds !== null, `${styleId}/${archetype} produced empty bounding box`);
    const measuredH = bounds.max.y - bounds.min.y;
    assert(
      Math.abs(measuredH - STANDARD_CHARACTER_HEIGHT_M) <= 0.005,
      `${styleId}/${archetype} measured height=${measuredH.toFixed(4)}m outside 1.75 ± 0.005m`
    );
    assert(
      Math.abs(bounds.min.y) <= 0.005,
      `${styleId}/${archetype} minY=${bounds.min.y.toFixed(4)}m violates y=0 grounding`
    );

    // Check style ownership tags on every mesh
    built.root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        assert(
          obj.userData.stylePackId === styleId,
          `${styleId}/${archetype} mesh ${obj.name} missing stylePackId tag`
        );
      }
    });

    // Run deterministic pose updates across motions
    built.updatePose({ ...poseState, motion: 'walk', timeSec: 2.0 });
    built.updatePose({ ...poseState, motion: 'run', timeSec: 2.5 });
    built.updatePose({ ...poseState, motion: 'idle', timeSec: 3.0 });

    const res = collectResources(built.root);
    for (const u of res.geomUuids) charGeomSet.add(u);
    for (const u of res.matUuids) charMatSet.add(u);
    if (i === 0) {
      sampleCharMeshes = res.meshCount;
      sampleCharLines = res.lineCount;
      sampleCharVerts = res.totalVertices;
    }

    built.dispose();
    assert(built.root.userData.disposed === true, `${styleId}/${archetype} dispose() did not mark root disposed`);
  }

  // Determinism check: identical seed produces identical vertex count & height
  const detA = pack.buildCharacter(
    { id: 'detA', archetype: 'investigator', motion: 'idle', facingRad: 0, phase: 0, timeSec: 0 },
    SEED,
    materials
  );
  const detB = pack.buildCharacter(
    { id: 'detB', archetype: 'investigator', motion: 'idle', facingRad: 0, phase: 0, timeSec: 0 },
    SEED,
    materials
  );
  const resDetA = collectResources(detA.root);
  const resDetB = collectResources(detB.root);
  assert(
    resDetA.totalVertices === resDetB.totalVertices && resDetA.meshCount === resDetB.meshCount,
    `${styleId} character build is not deterministic`
  );
  detA.dispose();
  detB.dispose();

  // Verify all 4 environment sets for 3-plane depth & style-native construction
  const envGeomSet = new Set();
  const envMatSet = new Set();
  let sampleEnvMeshes = 0;
  let sampleEnvLines = 0;
  let fingerprintPassed = false;

  for (let s = 0; s < SETS.length; s++) {
    const setId = SETS[s];
    const env = pack.buildEnvironment(setId, SEED + s * 17, materials);
    assert(env.styleId === styleId, `${styleId}/${setId} env styleId mismatch`);
    assert(env.groundMesh instanceof THREE.Mesh, `${styleId}/${setId} missing groundMesh`);
    assert(env.foregroundGroup.children.length > 0, `${styleId}/${setId} empty foregroundGroup`);
    assert(env.midgroundGroup.children.length > 0, `${styleId}/${setId} empty midgroundGroup`);
    assert(env.backgroundGroup.children.length > 0, `${styleId}/${setId} empty backgroundGroup`);
    assert(env.skyBackdrop, `${styleId}/${setId} missing skyBackdrop`);

    env.update(0.45, 2.2);

    const envRes = collectResources(env.root);
    for (const u of envRes.geomUuids) envGeomSet.add(u);
    for (const u of envRes.matUuids) envMatSet.add(u);
    if (s === 0) {
      sampleEnvMeshes = envRes.meshCount;
      sampleEnvLines = envRes.lineCount;
    }

    // Style-specific structural fingerprints (anti-shortcut check)
    if (styleId === 'low_poly_editorial') {
      const primMat = materials.slots.archPrimary;
      if (primMat?.flatShading === true && envRes.lineCount > 0) {
        fingerprintPassed = true;
      }
    } else if (styleId === 'clay_stopmotion') {
      const clayMat = materials.slots.archPrimary;
      if (clayMat?.roughness >= 0.85 && clayMat?.bumpMap && clayMat?.flatShading === false) {
        fingerprintPassed = true;
      }
    } else if (styleId === 'paper_diorama') {
      let hasThinExtrude = false;
      env.root.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.geometry instanceof THREE.ExtrudeGeometry) {
          const depth = obj.geometry.parameters?.options?.depth;
          if (typeof depth === 'number' && depth >= 0.015 && depth <= 0.07) {
            hasThinExtrude = true;
          }
        }
      });
      const cardMat = materials.slots.archPrimary;
      if (hasThinExtrude && cardMat?.roughness >= 0.94 && cardMat?.bumpMap) {
        fingerprintPassed = true;
      }
    } else if (styleId === 'blueprint_cad') {
      const shellMat = materials.slots.shellTranslucent;
      const groundMat = materials.slots.ground;
      if (
        shellMat?.transparent === true &&
        shellMat?.opacity < 0.5 &&
        envRes.lineCount > 20 &&
        groundMat?.map
      ) {
        fingerprintPassed = true;
      }
    }

    env.dispose();
    assert(env.root.userData.disposed === true, `${styleId}/${setId} env dispose() did not mark disposed`);
  }

  assert(fingerprintPassed, `${styleId} failed style-native geometry/material physics fingerprint`);

  lightingRig.dispose();
  materials.dispose();

  perStyleCharGeoms[styleId] = charGeomSet;
  perStyleCharMats[styleId] = charMatSet;
  perStyleEnvGeoms[styleId] = envGeomSet;
  perStyleEnvMats[styleId] = envMatSet;

  summaryRows.push({
    styleId,
    charMeshes: sampleCharMeshes,
    charLines: sampleCharLines,
    charVerts: sampleCharVerts,
    envMeshes: sampleEnvMeshes,
    envLines: sampleEnvLines,
  });
}

// Pairwise Zero-Sharing Assertion across all 6 pairs of styles
for (let i = 0; i < STYLE_PACK_IDS.length; i++) {
  for (let j = i + 1; j < STYLE_PACK_IDS.length; j++) {
    const a = STYLE_PACK_IDS[i];
    const b = STYLE_PACK_IDS[j];
    const sharedCharGeoms = setIntersectionCount(perStyleCharGeoms[a], perStyleCharGeoms[b]);
    const sharedCharMats = setIntersectionCount(perStyleCharMats[a], perStyleCharMats[b]);
    const sharedEnvGeoms = setIntersectionCount(perStyleEnvGeoms[a], perStyleEnvGeoms[b]);
    const sharedEnvMats = setIntersectionCount(perStyleEnvMats[a], perStyleEnvMats[b]);

    assert(
      sharedCharGeoms === 0,
      `Shared character BufferGeometry UUIDs between ${a} and ${b}: ${sharedCharGeoms}`
    );
    assert(
      sharedCharMats === 0,
      `Shared character Material UUIDs between ${a} and ${b}: ${sharedCharMats}`
    );
    assert(
      sharedEnvGeoms === 0,
      `Shared environment BufferGeometry UUIDs between ${a} and ${b}: ${sharedEnvGeoms}`
    );
    assert(
      sharedEnvMats === 0,
      `Shared environment Material UUIDs between ${a} and ${b}: ${sharedEnvMats}`
    );
  }
}

// Multi-cycle live switch & full dispose stress test (8 switches across all 4 styles)
let active = null;
let disposedSessions = 0;
for (let step = 0; step < STYLE_PACK_IDS.length * 2; step++) {
  const nextId = STYLE_PACK_IDS[step % STYLE_PACK_IDS.length];
  if (active) {
    active.char.dispose();
    active.env.dispose();
    active.rig.dispose();
    active.mats.dispose();
    assert(active.char.root.userData.disposed === true, `Switch ${step}: outgoing char not disposed`);
    assert(active.env.root.userData.disposed === true, `Switch ${step}: outgoing env not disposed`);
    disposedSessions++;
  }
  const pack = STYLE_PACK_REGISTRY[nextId];
  const mats = pack.buildMaterials();
  const env = pack.buildEnvironment(SETS[step % SETS.length], SEED, mats);
  const char = pack.buildCharacter(
    {
      id: `switch_actor_${step}`,
      archetype: ARCHETYPES[step % ARCHETYPES.length],
      motion: 'walk',
      prop: 'briefcase',
      facingRad: 0.4,
      phase: 0.5,
      timeSec: step * 0.8,
    },
    SEED + step,
    mats
  );
  const rig = pack.buildLightingRig(defaultLightingState);
  active = { styleId: nextId, mats, env, char, rig };
}
if (active) {
  active.char.dispose();
  active.env.dispose();
  active.rig.dispose();
  active.mats.dispose();
  disposedSessions++;
}
assert(disposedSessions === STYLE_PACK_IDS.length * 2, `Expected 8 clean disposals, got ${disposedSessions}`);

console.log('=== STYLE-NATIVE GEOMETRY PACK VERIFICATION PASSED ===');
for (const row of summaryRows) {
  console.log(
    `  [OK] ${row.styleId.padEnd(20)} | char: ${String(row.charMeshes).padStart(2)} meshes, ${String(row.charLines).padStart(2)} lines, ${String(row.charVerts).padStart(5)} verts | env(courtroom): ${String(row.envMeshes).padStart(3)} meshes, ${String(row.envLines).padStart(3)} lines`
  );
}
console.log('  [OK] Pairwise shared geometry/material UUIDs across all 6 style pairs: 0');
console.log('  [OK] Metric scale contract across all 16 style x archetype builds: 1.750m ± 0.008m, y = 0.000m');
console.log(`  [OK] Style switch dispose() cycles verified: ${disposedSessions}/${STYLE_PACK_IDS.length * 2}`);
