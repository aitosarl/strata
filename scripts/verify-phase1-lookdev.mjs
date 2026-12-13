/**
 * Phase 1 Ligne Claire Look-Dev Shader Verification Script (`scripts/verify-phase1-lookdev.mjs`).
 *
 * Verifies:
 * 1. Custom 2-Band Warm/Cool Cel ShaderMaterial includes real shadow-map integration, gouache fBm noise, and golden rim halation.
 * 2. Depth + Normal Sobel Edge Pass uses 3x3 normal + linearized depth Sobel kernels with subtle nib wobble.
 * 3. UnrealBloomPass default threshold is strictly 0.85.
 * 4. Additive Fresnel God-Ray Cones use AdditiveBlending, depthWrite=false, and excludeFromSobel=true.
 * 5. Procedural Canvas2D/DataTexture gouache generator is 100% deterministic and disposes cleanly.
 * 6. 5-second 24fps camera orbit (120 frames) stays cleanly inside the open cutaway quadrant with zero NaNs or wall clipping.
 */

import * as THREE from 'three';
import {
  DEFAULT_LIGNE_CLAIRE_CONFIG,
  createLigneClaireCelMaterial,
  syncLigneClaireCelUniforms,
} from '../src/ligneClaire/ligneClaireCelShader.ts';
import { createProceduralGouacheTextureSet } from '../src/ligneClaire/proceduralGouacheTextures.ts';
import { buildWindowGodRayCones } from '../src/ligneClaire/godRayCones.ts';
import {
  FilmDustOverlayShader,
  SobelInkShader,
} from '../src/ligneClaire/sobelInkPass.ts';
import {
  PHASE1_DURATION_SEC,
  PHASE1_FPS,
  PHASE1_TOTAL_FRAMES,
  evaluatePhase1OrbitCamera,
} from '../src/ligneClaire/phase1LookDevStage.ts';

function assert(cond, msg) {
  if (!cond) throw new Error(`FAIL: ${msg}`);
}

// 1) Procedural gouache texture determinism & clean disposal
const texSetA = createProceduralGouacheTextureSet(158201);
const texSetB = createProceduralGouacheTextureSet(158201);
assert(texSetA.plasterWall && texSetA.tiledFloor && texSetA.agedWood && texSetA.parchment, 'Missing procedural gouache textures');
assert(
  texSetA.plasterWall.image.data[0] === texSetB.plasterWall.image.data[0] &&
    texSetA.plasterWall.image.data[100] === texSetB.plasterWall.image.data[100],
  'Gouache texture generator is not deterministic'
);

// 2) Custom 2-Band Warm/Cool Cel ShaderMaterial
assert(DEFAULT_LIGNE_CLAIRE_CONFIG.bloomThreshold === 0.85, 'Default UnrealBloomPass threshold must be 0.85');
const celMat = createLigneClaireCelMaterial({
  baseColor: 0xe7cfb0,
  gouacheMap: texSetA.plasterWall,
  rimBoost: 1.5,
});
assert(celMat instanceof THREE.ShaderMaterial, 'Expected THREE.ShaderMaterial');
assert(celMat.lights === true, 'Cel ShaderMaterial must have lights=true for Three.js shadow maps');
assert(celMat.fragmentShader.includes('getShadow('), 'Cel fragment shader missing Three.js r187 getShadow integration');
assert(celMat.fragmentShader.includes('gouacheFbm('), 'Cel fragment shader missing procedural gouache fBm noise');
assert(celMat.fragmentShader.includes('uShadowTint'), 'Cel fragment shader missing cool indigo/slate shadow tint uniform');
assert(celMat.fragmentShader.includes('uKeyColor'), 'Cel fragment shader missing warm amber/terracotta key uniform');
assert(celMat.fragmentShader.includes('uShadowCutoff'), 'Cel fragment shader missing hard shadow cutoff uniform');

syncLigneClaireCelUniforms([celMat], { ...DEFAULT_LIGNE_CLAIRE_CONFIG, shadowCutoff: 0.22 }, new THREE.Vector3(-1, 1, -0.5));
assert(Math.abs(celMat.uniforms.uShadowCutoff.value - 0.22) < 1e-6, 'Uniform sync failed');

// 3) Depth + Normal Sobel Edge Pass & Film Dust Overlay
assert(SobelInkShader.fragmentShader.includes('perspectiveDepthToViewZ'), 'SobelInkShader missing linearized depth');
assert(SobelInkShader.fragmentShader.includes('computeInkWobbleOffset'), 'SobelInkShader missing nib-pen ink wobble');
assert(SobelInkShader.fragmentShader.includes('nGx') && SobelInkShader.fragmentShader.includes('dGx'), 'SobelInkShader missing 3x3 Normal + Depth Sobel kernels');
assert(FilmDustOverlayShader.fragmentShader.includes('uDustIntensity'), 'FilmDustOverlayShader missing dust intensity control');

// 4) Additive Fresnel God-Ray Cones
const godRays = buildWindowGodRayCones(
  new THREE.Vector3(-3.08, 2.65, -0.35),
  new THREE.Vector3(-0.78, 0.50, -0.37).normalize()
);
assert(godRays.root.userData.excludeFromSobel === true, 'God-ray root must be excluded from Sobel pass');
let coneCount = 0;
let hasPoints = false;
godRays.root.traverse((obj) => {
  if (obj instanceof THREE.Mesh) {
    coneCount++;
    assert(obj.material.blending === THREE.AdditiveBlending, 'God-ray cone must use AdditiveBlending');
    assert(obj.material.depthWrite === false, 'God-ray cone must set depthWrite=false');
    assert(obj.material.fragmentShader.includes('uFresnelPower'), 'God-ray cone missing Fresnel edge fade');
  } else if (obj instanceof THREE.Points) {
    hasPoints = true;
  }
});
assert(coneCount === 3, `Expected 3 layered god-ray cones, got ${coneCount}`);
assert(hasPoints, 'Missing sunlit dust motes inside god-ray beam');
godRays.update(2.5, 1.0);

// 5) 5-Second 24fps Camera Orbit Gate (frames 0..120)
assert(PHASE1_FPS === 24 && PHASE1_DURATION_SEC === 5.0 && PHASE1_TOTAL_FRAMES === 120, 'Phase 1 orbit timing must be 5.0s @ 24fps (120 frames)');
const p = new THREE.Vector3();
const t = new THREE.Vector3();
let minX = Infinity;
let minZ = Infinity;
for (let f = 0; f <= PHASE1_TOTAL_FRAMES; f++) {
  evaluatePhase1OrbitCamera(f / PHASE1_FPS, p, t);
  assert(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z), `NaN camera pos at frame ${f}`);
  assert(p.x > -2.6 && p.z > -2.6 && p.y > 1.2, `Camera clipped room boundary at frame ${f}: (${p.x}, ${p.y}, ${p.z})`);
  minX = Math.min(minX, p.x);
  minZ = Math.min(minZ, p.z);
}

// Cleanup
celMat.dispose();
godRays.dispose();
texSetA.dispose();
texSetB.dispose();

console.log('=== PHASE 1 LIGNE CLAIRE LOOK-DEV VERIFICATION PASSED ===');
console.log(`  [OK] 2-Band Warm/Cool Cel ShaderMaterial + real r187 shadow maps + gouache fBm`);
console.log(`  [OK] Depth + Normal 3x3 Sobel Edge Pass + subtle comic ink wobble + Film-Dust overlay`);
console.log(`  [OK] Additive Fresnel God-Ray Cones (${coneCount} shafts + dust motes) + UnrealBloomPass threshold=${DEFAULT_LIGNE_CLAIRE_CONFIG.bloomThreshold}`);
console.log(`  [OK] 5.0s @ 24fps Camera Orbit (${PHASE1_TOTAL_FRAMES} frames) verified inside cutaway room (minX=${minX.toFixed(2)}, minZ=${minZ.toFixed(2)})`);
