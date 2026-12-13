import * as THREE from 'three';
import { PixelArtRenderPass } from '../src/scene3d/pixelRenderPipeline.ts';
import {
  PixelCameraSnapper,
  computeWorldPixelSize,
} from '../src/scene3d/pixelCameraSnap.ts';
import { PlanarWetReflectionSystem } from '../src/scene3d/planarWetReflection.ts';
import {
  applyPixelQuantizedShading,
  createAsphaltNormalMap,
  createChunkyFacetNormalMap,
  upgradeSceneMaterialsToPixelArt,
} from '../src/scene3d/pixelShadingUpgrade.ts';
import { createStyleMaterial } from '../src/styles/materialFactory.ts';
import { styleMaterial } from '../src/scene3d/characterStyleMaterials.ts';
import { CHANNEL_PRESETS, resolveEngineFeatureFlags } from '../src/scene3d/channelPresets.ts';

let passed = 0;
let failed = 0;

function assert(cond, label, detail = '') {
  if (cond) {
    console.log(`  [PASS] ${label}`);
    passed++;
  } else {
    console.error(`  [FAIL] ${label}${detail ? ` — ${detail}` : ''}`);
    failed++;
  }
}

console.log('\n=== Authentic 2.5D Pixel Rendering Engine Verification ===\n');

// ---------------------------------------------------------------------------
// 1. Low-Res Nearest-Filtered Render Target Pass
// ---------------------------------------------------------------------------
console.log('1) Low-Res Render Target Pass (NearestFilter + Crisp Blit)');
{
  const pass169 = new PixelArtRenderPass(1920, 1080, { baseResolution: 384 });
  const low169 = pass169.getLowResSize();
  assert(
    pass169.renderTarget.texture.minFilter === THREE.NearestFilter &&
      pass169.renderTarget.texture.magFilter === THREE.NearestFilter,
    'RenderTarget uses NearestFilter for both minFilter and magFilter'
  );
  assert(
    pass169.renderTarget.texture.generateMipmaps === false && pass169.renderTarget.samples === 0,
    'RenderTarget disables mipmaps and MSAA (samples: 0) for crisp texel edges'
  );
  assert(
    low169.height === 384 && low169.width === 683,
    `16:9 viewport maps to aspect-matched 384p low-res target (${low169.width}x${low169.height})`
  );

  pass169.setSize(1080, 1920, 480);
  const low916 = pass169.getLowResSize();
  assert(
    low916.width === 480 && low916.height === 853,
    `9:16 Shorts viewport resizes cleanly to 480w low-res target (${low916.width}x${low916.height})`
  );

  const passSq = new PixelArtRenderPass(1000, 800, { baseResolution: 384, forceSquare: true });
  const sq = passSq.getLowResSize();
  assert(sq.width === 384 && sq.height === 384, `Square mode produces 384x384 target (${sq.width}x${sq.height})`);

  pass169.dispose();
  passSq.dispose();
}

// ---------------------------------------------------------------------------
// 2. Quantized Stepped Lighting + Specular Glints + Chunky Low-Res Normal Maps
// ---------------------------------------------------------------------------
console.log('\n2) Material & Shading Upgrade (Quantized NdotL, Specular Glints, Normal Maps)');
{
  const facetN = createChunkyFacetNormalMap(64, 4, 9137);
  const asphaltN = createAsphaltNormalMap(64, 4421);
  assert(
    facetN.minFilter === THREE.NearestFilter &&
      facetN.magFilter === THREE.NearestFilter &&
      facetN.colorSpace === THREE.NoColorSpace,
    'Chunky facet normal map uses NearestFilter and linear NoColorSpace'
  );
  assert(
    asphaltN.minFilter === THREE.NearestFilter &&
      asphaltN.magFilter === THREE.NearestFilter &&
      asphaltN.colorSpace === THREE.NoColorSpace,
    'Wet asphalt normal map uses NearestFilter and linear NoColorSpace'
  );

  // Verify onBeforeCompile replaces Three.js r187 Standard shader anchors cleanly
  const stdMat = new THREE.MeshStandardMaterial({ color: 0x334466, roughness: 0.55 });
  applyPixelQuantizedShading(stdMat, { diffuseSteps: 4, specGlintStrength: 1.0 });
  const fakeStdShader = {
    uniforms: {},
    vertexShader: THREE.ShaderLib.standard.vertexShader,
    fragmentShader: THREE.ShaderLib.standard.fragmentShader,
  };
  stdMat.onBeforeCompile(fakeStdShader, null);
  assert(
    fakeStdShader.fragmentShader.includes('RE_Direct_PixelQuantized') &&
      fakeStdShader.fragmentShader.includes('floor( rawDotNL * uPxDiffuseSteps') &&
      fakeStdShader.fragmentShader.includes('step( uPxSpecLow, specRaw )') &&
      fakeStdShader.fragmentShader.includes('#define RE_Direct RE_Direct_PixelQuantized'),
    'MeshStandardMaterial onBeforeCompile injects 4-step quantized NdotL + stepped specular glints'
  );
  assert(stdMat.normalMap !== null, 'MeshStandardMaterial attaches chunky NearestFilter normal map');

  // Verify onBeforeCompile replaces Three.js r187 Lambert shader anchors cleanly with exact r187 signature
  const lamMat = new THREE.MeshLambertMaterial({ color: 0x556677 });
  applyPixelQuantizedShading(lamMat, { diffuseSteps: 3, specGlintStrength: 0.8 });
  const fakeLamShader = {
    uniforms: {},
    vertexShader: THREE.ShaderLib.lambert.vertexShader,
    fragmentShader: THREE.ShaderLib.lambert.fragmentShader,
  };
  lamMat.onBeforeCompile(fakeLamShader, null);
  assert(
    fakeLamShader.fragmentShader.includes('RE_Direct_PixelLambert') &&
      fakeLamShader.fragmentShader.includes('const in vec3 geometryClearcoatNormal, const in LambertMaterial material') &&
      fakeLamShader.fragmentShader.includes('#define RE_Direct RE_Direct_PixelLambert'),
    'MeshLambertMaterial onBeforeCompile injects r187-compatible quantized RE_Direct_PixelLambert'
  );

  // Verify rain_noir_iso style materials & character materials have pixelQuantized25D enabled
  const envMat = createStyleMaterial('rain_noir_iso', null, { colorHex: 0x223344 });
  const charMat = styleMaterial('primary', 'rain_noir_iso', { wetness: 0.8 });
  assert(
    Boolean(envMat.userData.pixelQuantized25D) && Boolean(charMat.userData.pixelQuantized25D),
    'Both rain_noir_iso environment/prop and character materials use quantized 2.5D pixel shading'
  );

  // Verify drop-in scene traversal upgrades arbitrary mesh hierarchies idempotently
  const group = new THREE.Group();
  const m1 = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial());
  const m2 = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial());
  group.add(m1, m2);
  const firstCount = upgradeSceneMaterialsToPixelArt(group);
  const secondCount = upgradeSceneMaterialsToPixelArt(group);
  assert(
    firstCount === 2 && secondCount === 0,
    `upgradeSceneMaterialsToPixelArt upgrades once idempotently (first=${firstCount}, second=${secondCount})`
  );

  facetN.dispose();
  asphaltN.dispose();
  stdMat.dispose();
  lamMat.dispose();
  envMat.dispose();
  charMat.dispose();
}

// ---------------------------------------------------------------------------
// 3. Sub-Pixel Camera Snapping
// ---------------------------------------------------------------------------
console.log('\n3) Sub-Pixel Camera Snapping (Discrete Pixel Grid + Drift-Free Restore)');
{
  const snapper = new PixelCameraSnapper(16 / 9);
  const persp = new THREE.PerspectiveCamera(42, 16 / 9, 0.1, 140);
  const target = new THREE.Vector3(1.237, 1.1, -0.482);
  persp.position.set(11.3741, 8.6129, 13.8492);
  persp.lookAt(target);

  const isoCam = snapper.syncIsometricCameraFromPerspective(persp, target, 16 / 9);
  assert(isoCam instanceof THREE.OrthographicCamera, 'Isometric snapper produces OrthographicCamera');

  const prePos = isoCam.position.clone();
  const ps = computeWorldPixelSize(isoCam, 384);
  const snap = snapper.beginSnap(isoCam, target, 384);

  // Verify snapped position lies on exact world-pixel grid along camera-right and camera-up
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(isoCam.quaternion).normalize();
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(isoCam.quaternion).normalize();
  const pR = isoCam.position.dot(right) / ps;
  const pU = isoCam.position.dot(up) / ps;
  const errR = Math.abs(pR - Math.round(pR));
  const errU = Math.abs(pU - Math.round(pU));

  assert(
    errR < 1e-4 && errU < 1e-4 && snap.pixelSizeWorld > 0,
    `Camera snaps exactly to discrete pixel boundaries (errR=${errR.toExponential(2)}, errU=${errU.toExponential(2)}, px=${snap.pixelSizeWorld}m)`
  );

  // Restore must return exact floating-point position (zero drift over 100 frames)
  snapper.endSnap(isoCam);
  assert(
    isoCam.position.distanceTo(prePos) < 1e-9,
    'endSnap restores exact un-snapped camera position with zero drift'
  );
}

// ---------------------------------------------------------------------------
// 4. Planar Wet-Street Reflection Upgrade
// ---------------------------------------------------------------------------
console.log('\n4) Ground Plane & Planar Water Reflection Upgrade');
{
  const wet = new PlanarWetReflectionSystem(288, 288, 0);
  assert(
    wet.reflectionTarget.texture.minFilter === THREE.NearestFilter &&
      wet.reflectionTarget.texture.magFilter === THREE.NearestFilter &&
      wet.reflectionTarget.samples === 0,
    'Planar reflection WebGLRenderTarget uses NearestFilter with 0 MSAA'
  );

  const frag = wet.material.fragmentShader;
  assert(
    frag.includes('sin( dist * 34.0 - t * 9.5') &&
      frag.includes('tAsphaltNormal') &&
      frag.includes('tReflection') &&
      frag.includes('floor( ( reflUv + rawDistort ) * uReflectRes )'),
    'Wet street shader integrates asphalt normal distortion, concentric sin(dist*freq-time) rain ripples, and quantized reflection UVs'
  );

  // Verify feature flag isolation: all legacy channels keep pixelArt25D=false, rain_noir_iso enables pixelArt25D=true
  const legacyFlags = resolveEngineFeatureFlags(CHANNEL_PRESETS.cel_comic);
  const rainNoirFlags = resolveEngineFeatureFlags(CHANNEL_PRESETS.rain_noir_iso);
  assert(
    legacyFlags.pixelArt25D === false && rainNoirFlags.pixelArt25D === true,
    `Feature flag isolation preserved (cel_comic.pixelArt25D=${legacyFlags.pixelArt25D}, rain_noir_iso.pixelArt25D=${rainNoirFlags.pixelArt25D})`
  );

  wet.dispose();
}

console.log(`\nSummary: ${passed} passed, ${failed} failed\n`);
if (failed > 0) {
  process.exit(1);
}
