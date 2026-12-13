import * as THREE from 'three';
import { clamp, mulberry32 } from '../../ink_engine/prng';
import type { RecipeHeatLevel } from '../../types/story3d';

/**
 * Procedural 3D Cast-Iron Cooktop Burner, Perforated Metal Heat Diffuser &
 * Heat-Reactive Flame/Ember Ring for `moroccan-kitchen-stopmo`.
 *
 * 100% code-only Three.js (zero .glb/.gltf, zero external texture URLs).
 * Grounded cleanly at `y = 0.000` with its top diffuser seating surface at
 * `COOKTOP_DIFFUSER_TOP_Y = 0.030m` so the terracotta tagine base dish rests
 * flush on the perforated heat diffuser during every cook/simmer/serve beat.
 */

export type MoroccanCooktopHeatLevel = 'off' | RecipeHeatLevel;

/** Top seating surface of the perforated metal heat diffuser disc (meters above counter y = 0). */
export const COOKTOP_DIFFUSER_TOP_Y = 0.030;

export interface CooktopFlameConeHandle {
  readonly mesh: THREE.Mesh;
  readonly baseAngle: number;
  readonly baseRadius: number;
  readonly baseY: number;
  readonly tiltOutRad: number;
  readonly ringLayer: 'inner' | 'outer';
  readonly phase: number;
}

export interface BuiltCooktopBurnerRig {
  readonly root: THREE.Group;
  readonly grateGroup: THREE.Group;
  readonly diffuserMesh: THREE.Mesh;
  readonly flameGroup: THREE.Group;
  readonly heatBounceLight: THREE.PointLight;
  readonly diffuserTopY: number;
  setHeatLevel(level: MoroccanCooktopHeatLevel, stepIndex?: number, seed?: number): void;
  getHeatLevel(): MoroccanCooktopHeatLevel;
  dispose(): void;
}

function createOffscreenCanvas(size: number): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
} {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('2D canvas context unavailable for cooktop burner texture generation');
  }
  return { canvas, ctx };
}

/**
 * Generates a subtle 256x256 cast-iron sand-cast pebble bump texture for matte dark iron (#1f1f22).
 */
function createCastIronBumpTexture(seed: number): THREE.CanvasTexture {
  const size = 256;
  const { canvas, ctx } = createOffscreenCanvas(size);
  const img = ctx.createImageData(size, size);
  const data = img.data;
  const rand = mulberry32(seed ^ 0x51a7c3);

  for (let i = 0; i < size * size; i++) {
    const n = 104 + Math.round(rand() * 48);
    const idx = i * 4;
    data[idx] = n;
    data[idx + 1] = n;
    data[idx + 2] = n;
    data[idx + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates 512x512 procedural textures for the perforated metal heat diffuser disc
 * (essential for authentic terracotta tagines over gas flame):
 *  - Albedo: seasoned brushed steel with concentric heat-tempering rings & dark punched vent holes
 *  - Bump: punched dimple recesses & radial brushed lathe marks
 *  - Emissive: subtle heat-glowing perforation ring driven by active burner heat level
 */
function createHeatDiffuserTextures(seed: number): {
  albedo: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
  emissive: THREE.CanvasTexture;
} {
  const size = 512;
  const { canvas: aCanvas, ctx: aCtx } = createOffscreenCanvas(size);
  const { canvas: bCanvas, ctx: bCtx } = createOffscreenCanvas(size);
  const { canvas: eCanvas, ctx: eCtx } = createOffscreenCanvas(size);

  const cx = size * 0.5;
  const cy = size * 0.5;
  const rand = mulberry32(seed ^ 0x7d1ff05e);

  // Base brushed dark seasoned steel disc with warm heat-tempered center halo
  const bgGrad = aCtx.createRadialGradient(cx, cy, 8, cx, cy, size * 0.5);
  bgGrad.addColorStop(0.0, '#4f4c4a');
  bgGrad.addColorStop(0.32, '#443e3b');
  bgGrad.addColorStop(0.58, '#38363a');
  bgGrad.addColorStop(0.84, '#47474b');
  bgGrad.addColorStop(1.0, '#2e2f33');
  aCtx.fillStyle = bgGrad;
  aCtx.fillRect(0, 0, size, size);

  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, size, size);

  // Concentric brushed metal turning lines + subtle stamped ridges
  for (let r = 14; r < size * 0.49; r += 3) {
    const alpha = 0.05 + rand() * 0.07;
    aCtx.strokeStyle = rand() > 0.5 ? `rgba(210, 215, 225, ${alpha})` : `rgba(18, 18, 22, ${alpha})`;
    aCtx.lineWidth = 1.2;
    aCtx.beginPath();
    aCtx.arc(cx, cy, r, 0, Math.PI * 2);
    aCtx.stroke();

    bCtx.strokeStyle = rand() > 0.5 ? 'rgba(165, 165, 165, 0.25)' : 'rgba(95, 95, 95, 0.25)';
    bCtx.lineWidth = 1.0;
    bCtx.beginPath();
    bCtx.arc(cx, cy, r, 0, Math.PI * 2);
    bCtx.stroke();
  }

  // Concentric rings of stamped heat-diffuser perforation vents
  const holeRings: Array<{ rNorm: number; count: number; holePx: number; glowWeight: number }> = [
    { rNorm: 0.20, count: 10, holePx: 7.5, glowWeight: 0.95 },
    { rNorm: 0.34, count: 16, holePx: 8.5, glowWeight: 1.0 },
    { rNorm: 0.48, count: 22, holePx: 8.5, glowWeight: 0.92 },
    { rNorm: 0.64, count: 28, holePx: 8.0, glowWeight: 0.72 },
    { rNorm: 0.79, count: 32, holePx: 7.0, glowWeight: 0.45 },
  ];

  for (const ring of holeRings) {
    const rad = ring.rNorm * size * 0.48;
    for (let i = 0; i < ring.count; i++) {
      const ang = (i / ring.count) * Math.PI * 2 + ring.rNorm * 1.3;
      const hx = cx + Math.cos(ang) * rad;
      const hy = cy + Math.sin(ang) * rad;

      // Subtle raised stamped steel lip around each perforation
      aCtx.strokeStyle = 'rgba(150, 152, 160, 0.38)';
      aCtx.lineWidth = 1.8;
      aCtx.beginPath();
      aCtx.arc(hx, hy, ring.holePx + 1.2, 0, Math.PI * 2);
      aCtx.stroke();

      // Dark punched vent aperture
      aCtx.fillStyle = '#111012';
      aCtx.beginPath();
      aCtx.arc(hx, hy, ring.holePx, 0, Math.PI * 2);
      aCtx.fill();

      // Bump recess + raised punched rim
      bCtx.strokeStyle = '#d4d4d4';
      bCtx.lineWidth = 2.0;
      bCtx.beginPath();
      bCtx.arc(hx, hy, ring.holePx + 1.4, 0, Math.PI * 2);
      bCtx.stroke();
      bCtx.fillStyle = '#121212';
      bCtx.beginPath();
      bCtx.arc(hx, hy, ring.holePx, 0, Math.PI * 2);
      bCtx.fill();

      // Warm ember glow peeking upward through the punched vents
      const g = Math.round(255 * ring.glowWeight);
      const eGrad = eCtx.createRadialGradient(hx, hy, 1, hx, hy, ring.holePx * 1.45);
      eGrad.addColorStop(0.0, `rgb(${g}, ${Math.round(g * 0.56)}, ${Math.round(g * 0.14)})`);
      eGrad.addColorStop(0.65, `rgba(${g}, ${Math.round(g * 0.34)}, 0, 0.75)`);
      eGrad.addColorStop(1.0, 'rgba(0, 0, 0, 0)');
      eCtx.fillStyle = eGrad;
      eCtx.beginPath();
      eCtx.arc(hx, hy, ring.holePx * 1.45, 0, Math.PI * 2);
      eCtx.fill();
    }
  }

  // Subtle concentric corrugated steel ring ridges at r = 0.56 & 0.88
  for (const ridgeR of [0.56, 0.89]) {
    bCtx.strokeStyle = '#e0e0e0';
    bCtx.lineWidth = 4;
    bCtx.beginPath();
    bCtx.arc(cx, cy, ridgeR * size * 0.48, 0, Math.PI * 2);
    bCtx.stroke();
  }

  const finalize = (c: HTMLCanvasElement, isColor: boolean): THREE.CanvasTexture => {
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.anisotropy = 8;
    tex.needsUpdate = true;
    return tex;
  };

  return {
    albedo: finalize(aCanvas, true),
    bump: finalize(bCanvas, false),
    emissive: finalize(eCanvas, true),
  };
}

/**
 * Generates a soft radial ember/flame light pool texture for the recessed burner drip pan.
 */
function createEmberHaloTexture(): THREE.CanvasTexture {
  const size = 256;
  const { canvas, ctx } = createOffscreenCanvas(size);
  const cx = size * 0.5;
  const grad = ctx.createRadialGradient(cx, cx, size * 0.10, cx, cx, size * 0.5);
  grad.addColorStop(0.0, 'rgba(255, 195, 110, 0.45)');
  grad.addColorStop(0.32, 'rgba(255, 145, 48, 0.92)');
  grad.addColorStop(0.62, 'rgba(255, 92, 18, 0.55)');
  grad.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Builds one beveled cast-iron grate spoke arm arching cleanly from the outer ring
 * inward toward the central burner crown.
 */
function createGrateSpokeGeometry(): THREE.ExtrudeGeometry {
  // Side-profile in XY (X = radial distance 0.056..0.156, Y = height 0.002..0.0265)
  const s = new THREE.Shape();
  s.moveTo(0.054, 0.0175);
  s.lineTo(0.062, 0.0265); // Inner pot/diffuser support finger
  s.lineTo(0.146, 0.0265); // Top flat support ledge at y = 0.0265m
  s.lineTo(0.156, 0.0170); // Outer shoulder drop
  s.lineTo(0.156, 0.0010); // Outer foot grounding cleanly onto y = 0.000
  s.lineTo(0.145, 0.0010);
  s.lineTo(0.138, 0.0165);
  s.lineTo(0.062, 0.0165);
  s.lineTo(0.054, 0.0175);

  const thickness = 0.0072;
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: 0.0012,
    bevelSize: 0.0012,
    bevelSegments: 2,
  });
  // Center extruded thickness along Z
  geo.translate(0, 0, -thickness * 0.5);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds the complete procedural 3D Cooktop Burner & Perforated Metal Heat Diffuser Rig
 * grounded cleanly at `y = 0.000` with its diffuser seating top at `y = 0.030m`.
 */
export function buildCooktopBurnerRig(seed = 40911): BuiltCooktopBurnerRig {
  const root = new THREE.Group();
  root.name = 'moroccan_cooktop_burner_rig';

  const ownedGeos: THREE.BufferGeometry[] = [];
  const ownedMats: THREE.Material[] = [];
  const ownedTex: THREE.Texture[] = [];

  const ironBump = createCastIronBumpTexture(seed + 11);
  const diffuserTex = createHeatDiffuserTextures(seed + 37);
  const emberHaloTex = createEmberHaloTexture();
  ownedTex.push(ironBump, diffuserTex.albedo, diffuserTex.bump, diffuserTex.emissive, emberHaloTex);

  // ---- MATERIALS ----
  // Dark matte cast iron (#1f1f22, roughness 0.75)
  const castIronMat = new THREE.MeshStandardMaterial({
    color: 0x1f1f22,
    bumpMap: ironBump,
    bumpScale: 0.0022,
    roughness: 0.75,
    metalness: 0.42,
  });
  castIronMat.name = 'moroccan_cast_iron_grate_mat';

  // Slightly deeper matte stove drip-tray iron (#161619)
  const dripPanMat = new THREE.MeshStandardMaterial({
    color: 0x161619,
    bumpMap: ironBump,
    bumpScale: 0.0014,
    roughness: 0.68,
    metalness: 0.48,
  });

  // Aged brass/steel central gas burner crown
  const burnerCrownMat = new THREE.MeshStandardMaterial({
    color: 0x4b443b,
    roughness: 0.56,
    metalness: 0.62,
  });

  // Perforated metal heat diffuser disc (seasoned brushed steel + emissive vent glow)
  const diffuserTopMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: diffuserTex.albedo,
    bumpMap: diffuserTex.bump,
    bumpScale: 0.003,
    emissive: new THREE.Color(0xff6b1a),
    emissiveMap: diffuserTex.emissive,
    emissiveIntensity: 0.35,
    roughness: 0.46,
    metalness: 0.72,
  });
  diffuserTopMat.name = 'moroccan_heat_diffuser_mat';

  const diffuserRimMat = new THREE.MeshStandardMaterial({
    color: 0x43444a,
    roughness: 0.42,
    metalness: 0.78,
  });

  // Flame cone materials (inner core & outer reactive flame tips)
  const innerFlameMat = new THREE.MeshBasicMaterial({
    color: 0x52b6ff,
    transparent: true,
    opacity: 0.88,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const outerFlameMat = new THREE.MeshBasicMaterial({
    color: 0xff8b24,
    transparent: true,
    opacity: 0.82,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const emberHaloMat = new THREE.MeshBasicMaterial({
    color: 0xff7a1f,
    map: emberHaloTex,
    transparent: true,
    opacity: 0.5,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  ownedMats.push(
    castIronMat,
    dripPanMat,
    burnerCrownMat,
    diffuserTopMat,
    diffuserRimMat,
    innerFlameMat,
    outerFlameMat,
    emberHaloMat
  );

  // =========================================================================
  // 1. CAST-IRON COOKTOP BURNER BASE, DRIP TRAY & RADIAL GRATE (y = 0.000)
  // =========================================================================
  const grateGroup = new THREE.Group();
  grateGroup.name = 'moroccan_cast_iron_burner_grate';

  // Recessed circular stove burner base plate / drip tray seated flush on y = 0.000
  const basePlateProfile: THREE.Vector2[] = [
    new THREE.Vector2(0.001, 0.000),
    new THREE.Vector2(0.166, 0.000),
    new THREE.Vector2(0.172, 0.003),
    new THREE.Vector2(0.170, 0.0075),
    new THREE.Vector2(0.161, 0.0085),
    new THREE.Vector2(0.152, 0.0055),
    new THREE.Vector2(0.132, 0.0042),
    new THREE.Vector2(0.001, 0.0042),
  ];
  const basePlateGeo = new THREE.LatheGeometry(basePlateProfile, 56);
  basePlateGeo.computeVertexNormals();
  ownedGeos.push(basePlateGeo);

  const basePlateMesh = new THREE.Mesh(basePlateGeo, dripPanMat);
  basePlateMesh.name = 'moroccan_burner_drip_pan';
  basePlateMesh.castShadow = true;
  basePlateMesh.receiveShadow = true;
  grateGroup.add(basePlateMesh);

  // Central gas burner crown + flat cast-iron burner cap
  const crownGeo = new THREE.CylinderGeometry(0.048, 0.054, 0.013, 28);
  ownedGeos.push(crownGeo);
  const crownMesh = new THREE.Mesh(crownGeo, burnerCrownMat);
  crownMesh.position.y = 0.0105;
  crownMesh.castShadow = true;
  crownMesh.receiveShadow = true;
  grateGroup.add(crownMesh);

  const capGeo = new THREE.CylinderGeometry(0.052, 0.052, 0.0035, 32);
  ownedGeos.push(capGeo);
  const capMesh = new THREE.Mesh(capGeo, castIronMat);
  capMesh.position.y = 0.0185;
  capMesh.castShadow = true;
  capMesh.receiveShadow = true;
  grateGroup.add(capMesh);

  // Outer heavy cast-iron perimeter grate ring
  const outerRingGeo = new THREE.TorusGeometry(0.151, 0.0068, 12, 56);
  outerRingGeo.rotateX(Math.PI / 2);
  ownedGeos.push(outerRingGeo);
  const outerRingMesh = new THREE.Mesh(outerRingGeo, castIronMat);
  outerRingMesh.position.y = 0.0185;
  outerRingMesh.castShadow = true;
  outerRingMesh.receiveShadow = true;
  grateGroup.add(outerRingMesh);

  // Inner concentric cast-iron grate brace ring
  const innerRingGeo = new THREE.TorusGeometry(0.092, 0.0045, 10, 44);
  innerRingGeo.rotateX(Math.PI / 2);
  ownedGeos.push(innerRingGeo);
  const innerRingMesh = new THREE.Mesh(innerRingGeo, castIronMat);
  innerRingMesh.position.y = 0.0195;
  innerRingMesh.castShadow = true;
  innerRingMesh.receiveShadow = true;
  grateGroup.add(innerRingMesh);

  // 8 radial cast-iron grate spokes (reaching from outer ring inward to support the heat diffuser)
  const spokeGeo = createGrateSpokeGeometry();
  ownedGeos.push(spokeGeo);
  const spokeCount = 8;
  for (let i = 0; i < spokeCount; i++) {
    const spoke = new THREE.Mesh(spokeGeo, castIronMat);
    spoke.rotation.y = (i / spokeCount) * Math.PI * 2 + Math.PI / 8;
    spoke.castShadow = true;
    spoke.receiveShadow = true;
    grateGroup.add(spoke);
  }

  root.add(grateGroup);

  // =========================================================================
  // 2. PERFORATED METAL HEAT DIFFUSER DISC (top seated at exact y = 0.030m)
  // =========================================================================
  const diffuserRadius = 0.126;
  const diffuserThick = 0.0036;
  const diffuserGeo = new THREE.CylinderGeometry(diffuserRadius, diffuserRadius + 0.002, diffuserThick, 56);
  ownedGeos.push(diffuserGeo);

  // Material groups: [0] side rim, [1] top perforated face, [2] bottom face
  const diffuserMesh = new THREE.Mesh(diffuserGeo, [diffuserRimMat, diffuserTopMat, diffuserRimMat]);
  diffuserMesh.name = 'moroccan_heat_diffuser_disc';
  // Top face lands cleanly at COOKTOP_DIFFUSER_TOP_Y = 0.030m
  diffuserMesh.position.y = COOKTOP_DIFFUSER_TOP_Y - diffuserThick * 0.5;
  diffuserMesh.castShadow = true;
  diffuserMesh.receiveShadow = true;
  root.add(diffuserMesh);

  // Rolled protective steel lip ring around the heat diffuser perimeter
  const diffuserLipGeo = new THREE.TorusGeometry(diffuserRadius, 0.0022, 10, 56);
  diffuserLipGeo.rotateX(Math.PI / 2);
  ownedGeos.push(diffuserLipGeo);
  const diffuserLip = new THREE.Mesh(diffuserLipGeo, diffuserRimMat);
  diffuserLip.position.y = COOKTOP_DIFFUSER_TOP_Y - 0.0014;
  diffuserLip.castShadow = true;
  diffuserLip.receiveShadow = true;
  root.add(diffuserLip);

  // Authentic stamped metal diffuser side tab handle (angled back-left for crisp silhouette)
  const handleGeo = new THREE.BoxGeometry(0.044, 0.0026, 0.016);
  ownedGeos.push(handleGeo);
  const handleTab = new THREE.Mesh(handleGeo, diffuserRimMat);
  handleTab.position.set(-0.144, COOKTOP_DIFFUSER_TOP_Y - 0.0022, -0.022);
  handleTab.rotation.y = -0.15;
  handleTab.castShadow = true;
  handleTab.receiveShadow = true;
  root.add(handleTab);

  // =========================================================================
  // 3. HEAT-REACTIVE EMISSIVE FLAME / EMBER CONE RING + WARM BOUNCE POINTLIGHT
  // =========================================================================
  const flameGroup = new THREE.Group();
  flameGroup.name = 'moroccan_burner_flame_ring';

  // Soft fiery under-glow halo on the cast-iron drip pan
  const haloGeo = new THREE.PlaneGeometry(0.30, 0.30);
  haloGeo.rotateX(-Math.PI / 2);
  ownedGeos.push(haloGeo);
  const emberHaloMesh = new THREE.Mesh(haloGeo, emberHaloMat);
  emberHaloMesh.position.y = 0.0052;
  emberHaloMesh.renderOrder = 3;
  flameGroup.add(emberHaloMesh);

  // Flame cone geometry pivoted at bottom-center so scale grows cleanly outward/upward
  const innerConeGeo = new THREE.ConeGeometry(0.0068, 0.022, 8);
  innerConeGeo.translate(0, 0.011, 0);
  const outerConeGeo = new THREE.ConeGeometry(0.0086, 0.024, 8);
  outerConeGeo.translate(0, 0.012, 0);
  ownedGeos.push(innerConeGeo, outerConeGeo);

  const flameCones: CooktopFlameConeHandle[] = [];
  const rand = mulberry32(seed + 901);

  // Ring A: 20 inner gas-jet flames radiating outward from the central burner crown underneath diffuser
  const innerCount = 20;
  for (let i = 0; i < innerCount; i++) {
    const ang = (i / innerCount) * Math.PI * 2;
    const r = 0.062;
    const mesh = new THREE.Mesh(innerConeGeo, innerFlameMat);
    mesh.renderOrder = 4;
    flameGroup.add(mesh);
    flameCones.push({
      mesh,
      baseAngle: ang,
      baseRadius: r,
      baseY: 0.012,
      tiltOutRad: 0.92, // Angled strongly outward like a real gas ring jet under a diffuser
      ringLayer: 'inner',
      phase: rand(),
    });
  }

  // Ring B: 18 outer ember/flame licks visible right beneath the diffuser perimeter & cast-iron grate spokes
  const outerCount = 18;
  for (let i = 0; i < outerCount; i++) {
    const ang = (i / outerCount) * Math.PI * 2 + Math.PI / outerCount;
    const r = 0.114;
    const mesh = new THREE.Mesh(outerConeGeo, outerFlameMat);
    mesh.renderOrder = 5;
    flameGroup.add(mesh);
    flameCones.push({
      mesh,
      baseAngle: ang,
      baseRadius: r,
      baseY: 0.011,
      tiltOutRad: 0.54, // Licks gently outward and upward around the diffuser rim
      ringLayer: 'outer',
      phase: rand(),
    });
  }

  // Warm PointLight mounted right at the burner/diffuser rim casting rich orange bounce light
  // onto the curved matte terracotta underside of the tagine and the cast-iron grate.
  const heatBounceLight = new THREE.PointLight(0xff6b1a, 0.0, 0.85, 2.0);
  heatBounceLight.name = 'moroccan_burner_heat_bounce_light';
  heatBounceLight.position.set(0.0, 0.024, 0.095);
  heatBounceLight.castShadow = false;
  flameGroup.add(heatBounceLight);

  root.add(flameGroup);

  let currentHeat: MoroccanCooktopHeatLevel = 'low';

  const setHeatLevel = (
    level: MoroccanCooktopHeatLevel,
    stepIndex = 0,
    flickerSeed = seed
  ): void => {
    currentHeat = level;

    if (level === 'off') {
      flameGroup.visible = false;
      heatBounceLight.intensity = 0;
      diffuserTopMat.emissiveIntensity = 0.0;
      return;
    }

    flameGroup.visible = true;

    // Distinct heat profiles matching the exact spec:
    //  - LOW: subtle soft blue/amber glow (scale 0.6)
    //  - MEDIUM: bright orange-blue flame ring (scale 1.0)
    //  - HIGH: intense bright flame ring (scale 1.3) + strong warm orange bounce PointLight
    let baseScale = 1.0;
    let lightIntensity = 0.85;
    let lightDistance = 0.72;
    let haloOpacity = 0.48;
    let diffuserGlow = 0.45;

    if (level === 'low') {
      baseScale = 0.6;
      innerFlameMat.color.setHex(0x4baeff);
      innerFlameMat.opacity = 0.78;
      outerFlameMat.color.setHex(0xffa43c);
      outerFlameMat.opacity = 0.56;
      emberHaloMat.color.setHex(0xd98028);
      haloOpacity = 0.30;
      diffuserTopMat.emissive.setHex(0xd9681c);
      diffuserGlow = 0.24;
      heatBounceLight.color.setHex(0xff9238);
      lightIntensity = 0.34;
      lightDistance = 0.56;
    } else if (level === 'medium') {
      baseScale = 1.0;
      innerFlameMat.color.setHex(0x3a9cff);
      innerFlameMat.opacity = 0.90;
      outerFlameMat.color.setHex(0xff7818);
      outerFlameMat.opacity = 0.84;
      emberHaloMat.color.setHex(0xff7218);
      haloOpacity = 0.56;
      diffuserTopMat.emissive.setHex(0xff6814);
      diffuserGlow = 0.55;
      heatBounceLight.color.setHex(0xff6f1c);
      lightIntensity = 0.92;
      lightDistance = 0.76;
    } else {
      // HIGH heat: roaring bright flame ring (scale 1.3) + warm orange bounce light on tagine underside
      baseScale = 1.3;
      innerFlameMat.color.setHex(0x6cd4ff);
      innerFlameMat.opacity = 0.96;
      outerFlameMat.color.setHex(0xff5a0c);
      outerFlameMat.opacity = 0.95;
      emberHaloMat.color.setHex(0xff5c10);
      haloOpacity = 0.82;
      diffuserTopMat.emissive.setHex(0xff540c);
      diffuserGlow = 0.92;
      heatBounceLight.color.setHex(0xff5e12);
      lightIntensity = 1.75;
      lightDistance = 1.05;
    }

    // Deterministic 12fps stepped flame flicker (zero Math.random())
    const stepHash = ((flickerSeed ^ Math.imul(stepIndex + 1, 0x9e3779b1)) >>> 0);
    const stepRand = mulberry32(stepHash);
    const globalFlicker = 0.94 + stepRand() * 0.12;

    emberHaloMat.opacity = clamp(haloOpacity * globalFlicker, 0.1, 1.0);
    emberHaloMesh.scale.setScalar(0.82 + baseScale * 0.22);
    diffuserTopMat.emissiveIntensity = diffuserGlow * globalFlicker;
    heatBounceLight.intensity = lightIntensity * globalFlicker;
    heatBounceLight.distance = lightDistance;

    for (let i = 0; i < flameCones.length; i++) {
      const f = flameCones[i];
      const coneRand = stepRand();
      const flickerY = 0.86 + coneRand * 0.28;
      const flickerXZ = 0.90 + stepRand() * 0.20;
      const tiltJitter = (stepRand() - 0.5) * 0.12;

      const radialPush = f.ringLayer === 'outer' ? (baseScale - 0.6) * 0.011 : 0.0;
      const r = f.baseRadius + radialPush;
      f.mesh.position.set(Math.cos(f.baseAngle) * r, f.baseY, Math.sin(f.baseAngle) * r);

      // Rotate Y so local +Z points radially outward, then pitch outward by tiltOutRad
      f.mesh.rotation.order = 'YXZ';
      f.mesh.rotation.set(
        f.tiltOutRad + tiltJitter,
        Math.atan2(Math.cos(f.baseAngle), Math.sin(f.baseAngle)),
        0
      );

      const sXZ = baseScale * flickerXZ;
      const sY = baseScale * flickerY;
      f.mesh.scale.set(sXZ, sY, sXZ);
    }
  };

  setHeatLevel('low', 0, seed);

  return {
    root,
    grateGroup,
    diffuserMesh,
    flameGroup,
    heatBounceLight,
    diffuserTopY: COOKTOP_DIFFUSER_TOP_Y,
    setHeatLevel,
    getHeatLevel: () => currentHeat,
    dispose() {
      for (const g of ownedGeos) g.dispose();
      for (const m of ownedMats) m.dispose();
      for (const t of ownedTex) t.dispose();
    },
  };
}
