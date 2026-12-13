import * as THREE from 'three';
import { clamp, mulberry32 } from '../../ink_engine/prng';
import {
  buildCeramicSpicePinchBowl,
  buildTomatoPairGroup,
  clampXZToTagineDropRadius,
  TAGINE_BROTH_FLOOR_OFFSET_Y,
  TAGINE_BROTH_LOCAL_Y,
  TAGINE_BROTH_RADIUS,
  TAGINE_BROTH_UNDERBED_RADIUS,
  TAGINE_INNER_FLOOR_LOCAL_Y,
  TAGINE_INNER_RADIUS,
  TAGINE_MAX_BROTH_RADIUS,
  TAGINE_MAX_DROP_RADIUS,
} from './propEngine';

export {
  clampXZToTagineDropRadius,
  TAGINE_BROTH_FLOOR_OFFSET_Y,
  TAGINE_BROTH_LOCAL_Y,
  TAGINE_BROTH_RADIUS,
  TAGINE_BROTH_UNDERBED_RADIUS,
  TAGINE_INNER_FLOOR_LOCAL_Y,
  TAGINE_INNER_RADIUS,
  TAGINE_MAX_BROTH_RADIUS,
  TAGINE_MAX_DROP_RADIUS,
};

/**
 * 100% Procedural Code-Only Food Props for `moroccan-kitchen-stopmo`.
 *
 * Zero .glb/.gltf files, zero external image/texture URLs, deterministic PRNG (`mulberry32`).
 * All props are grounded cleanly onto either:
 *   - the cedar cutting board top surface (`y = boardTopY`), or
 *   - the tagine inner floor / simmering broth surface inside the open tagine dish.
 *
 * Includes 5 culinary props with strong specular/roughness contrast against the matte 0.85 terracotta:
 *   1. Kefta Meatballs (10 hand-rolled irregular spheres, CanvasTexture #6b3e26 + parsley #3f6e2d, roughness 0.45)
 *   2. Onion (Whole purple-red LatheGeometry bulb #c85a7c + 12 beveled ExtrudeGeometry diced cubes #f7f2e0, roughness 0.35)
 *   3. Glossy Fried/Poached Eggs (2 eggs: ExtrudeGeometry white #fcfaf5 cc 0.9 r 0.12 + flattened dome yolk #f5a623 cc 1.0 r 0.05)
 *   4. Olive Oil & Simmering Broth (amber TubeGeometry pour stream #d49b1a cc 1.0 r 0.06 op 0.85 + tomato-amber broth #c76818 + 8 rising bubbles)
 *   5. Spice & Garnish Granules (InstancedMesh paprika #c94a1a, cumin #b88a28, and fresh cilantro flakes #2e7d32)
 */

const FOOD_TEX_SIZE = 512;

export interface MeatballAnimHandle {
  mesh: THREE.Mesh;
  taginePos: THREE.Vector3;
  radius: number;
  localMinY: number;
}

export interface DicedCubeAnimHandle {
  mesh: THREE.Mesh;
  size: number;
  taginePos: THREE.Vector3;
  boardWaitPos: THREE.Vector3;
  prepPos: THREE.Vector3;
  baseRotY: number;
}

export interface EggAnimHandle {
  group: THREE.Group;
  taginePos: THREE.Vector3;
  rotY: number;
}

export interface BubbleAnimHandle {
  mesh: THREE.Mesh;
  baseX: number;
  baseZ: number;
  radius: number;
  phaseOffset: number;
}

export interface GarnishPoint {
  x: number;
  y: number;
  z: number;
  tiltX: number;
  tiltZ: number;
  rotY: number;
  scale: number;
  boardStartX: number;
  boardStartZ: number;
}

export interface BuiltMoroccanFoodProps {
  readonly root: THREE.Group;
  readonly oilStreamMesh: THREE.Mesh;
  readonly splashPoolMesh: THREE.Mesh;
  readonly brothMesh: THREE.Mesh;
  readonly underBedMesh: THREE.Mesh;
  readonly wholeOnionMesh: THREE.Mesh;
  readonly prepTomatoesGroup: THREE.Group;
  readonly spicePinchBowlGroup: THREE.Group;
  readonly meatballs: readonly MeatballAnimHandle[];
  readonly dicedCubes: readonly DicedCubeAnimHandle[];
  readonly eggs: readonly EggAnimHandle[];
  readonly bubbles: readonly BubbleAnimHandle[];
  readonly paprikaInst: THREE.InstancedMesh;
  readonly cuminInst: THREE.InstancedMesh;
  readonly cilantroInst: THREE.InstancedMesh;
  readonly paprikaPoints: readonly GarnishPoint[];
  readonly cuminPoints: readonly GarnishPoint[];
  readonly cilantroPoints: readonly GarnishPoint[];
  readonly boardTopY: number;
  readonly tagineInnerFloorY: number;
  readonly brothSurfaceY: number;
  readonly textures: THREE.Texture[];
  readonly metrics: {
    wholeOnionMinY: number;
    boardDicedMinY: number;
    meatballMinY: number;
    brothSurfaceY: number;
    eggCount: number;
    meatballCount: number;
    dicedCubeCount: number;
    bubbleCount: number;
  };
  setOpenState(isOpen: boolean): void;
  dispose(): void;
}

/**
 * Exact piecewise-linear interpolation of the tagine base dish's inner floor height
 * (in local coordinates relative to `boardTopY`) matching `buildTagineBaseDish` in `environment.ts`.
 */
export function tagineInnerFloorLocalY(r: number): number {
  const absR = Math.abs(r);
  const stops: Array<[number, number]> = [
    [0.000, 0.013],
    [0.024, 0.013],
    [0.062, 0.015],
    [0.095, 0.021],
    [0.113, 0.034],
    [0.120, 0.045],
    [0.128, 0.048],
  ];
  if (absR <= stops[0][0]) return stops[0][1];
  for (let i = 1; i < stops.length; i++) {
    const [r0, y0] = stops[i - 1];
    const [r1, y1] = stops[i];
    if (absR <= r1) {
      const t = (absR - r0) / Math.max(0.0001, r1 - r0);
      return y0 + (y1 - y0) * t;
    }
  }
  return stops[stops.length - 1][1];
}

function createCanvas(size = FOOD_TEX_SIZE): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
} {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('2D canvas context unavailable for moroccan food texture synthesis');
  }
  return { canvas, ctx };
}

function makePeriodicNoise(seed: number, gridSize: number): (u: number, v: number) => number {
  const rand = mulberry32(seed);
  const grid = new Float32Array(gridSize * gridSize);
  for (let i = 0; i < grid.length; i++) grid[i] = rand();
  return (u: number, v: number): number => {
    const gx = (((u % 1) + 1) % 1) * gridSize;
    const gy = (((v % 1) + 1) % 1) * gridSize;
    const x0 = Math.floor(gx) % gridSize;
    const y0 = Math.floor(gy) % gridSize;
    const x1 = (x0 + 1) % gridSize;
    const y1 = (y0 + 1) % gridSize;
    const fx = gx - Math.floor(gx);
    const fy = gy - Math.floor(gy);
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const n00 = grid[y0 * gridSize + x0];
    const n10 = grid[y0 * gridSize + x1];
    const n01 = grid[y1 * gridSize + x0];
    const n11 = grid[y1 * gridSize + x1];
    return n00 + (n10 - n00) * sx + ((n01 + (n11 - n01) * sx) - (n00 + (n10 - n00) * sx)) * sy;
  };
}

function finalizeFoodTex(canvas: HTMLCanvasElement, isAlbedo: boolean): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = isAlbedo ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

/**
 * 1. Kefta Meatball 512x512 CanvasTexture:
 *    - Albedo: rich spiced seared beef #6b3e26 with roasted crust variation & tiny green parsley flecks (#3f6e2d)
 *    - BumpMap: organic minced-meat granular texture + parsley flake relief
 */
export function createKeftaTextures(seed: number): {
  albedo: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
} {
  const { canvas: aCanvas, ctx: aCtx } = createCanvas(FOOD_TEX_SIZE);
  const { canvas: bCanvas, ctx: bCtx } = createCanvas(FOOD_TEX_SIZE);

  const aImg = aCtx.createImageData(FOOD_TEX_SIZE, FOOD_TEX_SIZE);
  const bImg = bCtx.createImageData(FOOD_TEX_SIZE, FOOD_TEX_SIZE);
  const aData = aImg.data;
  const bData = bImg.data;

  const low = makePeriodicNoise(seed + 13, 10);
  const mid = makePeriodicNoise(seed + 37, 28);
  const fine = makePeriodicNoise(seed + 71, 84);

  // Base #6b3e26 -> (107, 62, 38)
  for (let y = 0; y < FOOD_TEX_SIZE; y++) {
    const v = y / FOOD_TEX_SIZE;
    for (let x = 0; x < FOOD_TEX_SIZE; x++) {
      const u = x / FOOD_TEX_SIZE;
      const idx = (y * FOOD_TEX_SIZE + x) * 4;
      const n0 = low(u, v) - 0.5;
      const n1 = mid(u, v) - 0.5;
      const n2 = fine(u, v) - 0.5;

      // Savory Maillard sear patches + fine ground-meat granularity
      const crust = n0 * 32 + n1 * 24 + n2 * 18;
      // Subtle warm paprika/cumin undertone in crevices
      const spice = n1 < -0.22 ? 12 : 0;

      aData[idx] = clamp(Math.round(107 + crust + spice), 0, 255);
      aData[idx + 1] = clamp(Math.round(62 + crust * 0.68 + spice * 0.3), 0, 255);
      aData[idx + 2] = clamp(Math.round(38 + crust * 0.45), 0, 255);
      aData[idx + 3] = 255;

      const bVal = clamp(Math.round(128 + n0 * 34 + n1 * 56 + n2 * 62), 0, 255);
      bData[idx] = bVal;
      bData[idx + 1] = bVal;
      bData[idx + 2] = bVal;
      bData[idx + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  // Scatter crisp chopped fresh green parsley flecks (#3f6e2d) wrapped seamlessly across edges
  const rand = mulberry32(seed ^ 0x2f6e2d19);
  for (let i = 0; i < 360; i++) {
    const px = rand() * FOOD_TEX_SIZE;
    const py = rand() * FOOD_TEX_SIZE;
    const w = 3.5 + rand() * 6.5;
    const h = 1.8 + rand() * 3.8;
    const rot = rand() * Math.PI * 2;
    const bright = Math.round((rand() - 0.4) * 22);
    const col = `rgb(${clamp(63 + bright, 36, 92)}, ${clamp(110 + bright, 78, 146)}, ${clamp(45 + bright * 0.6, 26, 72)})`;

    for (const ox of [-FOOD_TEX_SIZE, 0, FOOD_TEX_SIZE]) {
      for (const oy of [-FOOD_TEX_SIZE, 0, FOOD_TEX_SIZE]) {
        const cx = px + ox;
        const cy = py + oy;
        if (cx < -16 || cx > FOOD_TEX_SIZE + 16 || cy < -16 || cy > FOOD_TEX_SIZE + 16) continue;

        aCtx.save();
        aCtx.translate(cx, cy);
        aCtx.rotate(rot);
        aCtx.fillStyle = col;
        aCtx.beginPath();
        aCtx.ellipse(0, 0, w * 0.5, h * 0.5, 0, 0, Math.PI * 2);
        aCtx.fill();
        aCtx.restore();

        bCtx.save();
        bCtx.translate(cx, cy);
        bCtx.rotate(rot);
        bCtx.fillStyle = '#cfcfcf';
        bCtx.beginPath();
        bCtx.ellipse(0, 0, w * 0.5, h * 0.5, 0, 0, Math.PI * 2);
        bCtx.fill();
        bCtx.restore();
      }
    }
  }

  return {
    albedo: finalizeFoodTex(aCanvas, true),
    bump: finalizeFoodTex(bCanvas, false),
  };
}

/**
 * 2. Whole Purple-Red Onion Skin 512x512 CanvasTexture (#c85a7c with vertical papery ridges).
 */
function createRedOnionSkinTextures(seed: number): {
  albedo: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
} {
  const { canvas: aCanvas, ctx: aCtx } = createCanvas(FOOD_TEX_SIZE);
  const { canvas: bCanvas, ctx: bCtx } = createCanvas(FOOD_TEX_SIZE);

  const aImg = aCtx.createImageData(FOOD_TEX_SIZE, FOOD_TEX_SIZE);
  const bImg = bCtx.createImageData(FOOD_TEX_SIZE, FOOD_TEX_SIZE);
  const aData = aImg.data;
  const bData = bImg.data;

  const noise = makePeriodicNoise(seed + 19, 16);
  const fine = makePeriodicNoise(seed + 59, 64);

  // Base purple-red #c85a7c -> (200, 90, 124) with deeper plum veins and golden-tan papery tips
  for (let y = 0; y < FOOD_TEX_SIZE; y++) {
    const v = 1.0 - y / (FOOD_TEX_SIZE - 1); // 0 = root bottom, 1 = stem neck top
    const tipBlend = clamp((v - 0.80) / 0.20, 0, 1);
    const rootBlend = clamp((0.14 - v) / 0.14, 0, 1);
    const dryBlend = Math.max(tipBlend, rootBlend * 0.85);

    for (let x = 0; x < FOOD_TEX_SIZE; x++) {
      const u = x / FOOD_TEX_SIZE;
      const idx = (y * FOOD_TEX_SIZE + x) * 4;

      const wobble = (noise(u, v) - 0.5) * 0.014;
      const ridgeCoarse = Math.sin((u + wobble) * Math.PI * 2 * 16);
      const ridgeFine = Math.sin((u + wobble * 0.6) * Math.PI * 2 * 48 + 0.8);
      const vein = Math.pow(0.5 - 0.5 * ridgeCoarse, 2.4);
      const sheenBand = 0.5 + 0.5 * ridgeCoarse;
      const nFine = fine(u, v) - 0.5;

      // Purple-red skin (#c85a7c) with natural papery burgundy veins & rose-plum highlights
      const skinR = 196 - vein * 36 + sheenBand * 12 + nFine * 10;
      const skinG = 86 - vein * 24 + sheenBand * 10 + nFine * 7;
      const skinB = 118 - vein * 24 + sheenBand * 12 + nFine * 9;

      // Dry papery golden-brown stem/root tip (#a87b50)
      const r = clamp(Math.round(skinR * (1 - dryBlend) + 162 * dryBlend), 0, 255);
      const g = clamp(Math.round(skinG * (1 - dryBlend) + 118 * dryBlend), 0, 255);
      const b = clamp(Math.round(skinB * (1 - dryBlend) + 78 * dryBlend), 0, 255);

      aData[idx] = r;
      aData[idx + 1] = g;
      aData[idx + 2] = b;
      aData[idx + 3] = 255;

      const bVal = clamp(Math.round(132 + ridgeCoarse * 36 + ridgeFine * 18 + nFine * 14), 0, 255);
      bData[idx] = bVal;
      bData[idx + 1] = bVal;
      bData[idx + 2] = bVal;
      bData[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  return {
    albedo: finalizeFoodTex(aCanvas, true),
    bump: finalizeFoodTex(bCanvas, false),
  };
}

/**
 * 3. Simmering Tomato-Amber Broth 512x512 CanvasTexture (#c76818 with slow-simmered tomato & oil swirls).
 */
function createSimmeringBrothTextures(seed: number): {
  albedo: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
} {
  const { canvas: aCanvas, ctx: aCtx } = createCanvas(FOOD_TEX_SIZE);
  const { canvas: bCanvas, ctx: bCtx } = createCanvas(FOOD_TEX_SIZE);

  const aImg = aCtx.createImageData(FOOD_TEX_SIZE, FOOD_TEX_SIZE);
  const bImg = bCtx.createImageData(FOOD_TEX_SIZE, FOOD_TEX_SIZE);
  const aData = aImg.data;
  const bData = bImg.data;

  const low = makePeriodicNoise(seed + 7, 8);
  const mid = makePeriodicNoise(seed + 31, 22);
  const fine = makePeriodicNoise(seed + 67, 56);

  // Tomato-amber #c76818 -> (199, 104, 24) with rich caramelized tomato reduction & golden oil sheen eddies
  for (let y = 0; y < FOOD_TEX_SIZE; y++) {
    const v = y / FOOD_TEX_SIZE;
    for (let x = 0; x < FOOD_TEX_SIZE; x++) {
      const u = x / FOOD_TEX_SIZE;
      const idx = (y * FOOD_TEX_SIZE + x) * 4;

      const dx = u - 0.5;
      const dy = v - 0.5;
      const rad = Math.hypot(dx, dy) * 2.0;

      const n0 = low(u, v) - 0.5;
      const n1 = mid(u, v) - 0.5;
      const n2 = fine(u, v) - 0.5;

      // Subtle concentric simmering ripples + caramelized rim darkening
      const ripple = Math.sin(rad * 16.0 + n0 * 5.0) * 0.5;
      const rimCaramel = clamp((rad - 0.72) / 0.28, 0, 1) * 28;
      const oilSwirl = n0 > 0.16 ? (n0 - 0.16) * 65 : 0;

      aData[idx] = clamp(Math.round(199 + n0 * 24 + n1 * 18 + oilSwirl * 0.55 - rimCaramel), 0, 255);
      aData[idx + 1] = clamp(Math.round(104 + n0 * 18 + n1 * 14 + oilSwirl * 0.85 - rimCaramel * 0.75), 0, 255);
      aData[idx + 2] = clamp(Math.round(24 + n1 * 10 + oilSwirl * 0.2 - rimCaramel * 0.3), 0, 255);
      aData[idx + 3] = 255;

      const bVal = clamp(Math.round(128 + ripple * 22 + n1 * 24 + n2 * 18), 0, 255);
      bData[idx] = bVal;
      bData[idx + 1] = bVal;
      bData[idx + 2] = bVal;
      bData[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  return {
    albedo: finalizeFoodTex(aCanvas, true),
    bump: finalizeFoodTex(bCanvas, false),
  };
}

/**
 * Builds a single hand-rolled irregular kefta meatball using deterministic continuous
 * 3D trigonometric displacement so the sphere seam remains 100% watertight.
 */
function createIrregularMeatballGeometry(radius: number, seed: number): THREE.SphereGeometry {
  const geo = new THREE.SphereGeometry(radius, 24, 18);
  const rand = mulberry32(seed);
  const p1 = rand() * Math.PI * 2;
  const p2 = rand() * Math.PI * 2;
  const p3 = rand() * Math.PI * 2;
  const squashY = 0.84 + rand() * 0.08; // Slight natural gravity settle on the dish floor

  const pos = geo.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const dir = v.clone().normalize();
    // Smooth low- and mid-frequency organic hand-rolled lumps (strictly function of 3D direction -> seamless!)
    const lump =
      Math.sin(dir.x * 3.4 + p1) * Math.cos(dir.y * 2.9 + p2) * 0.075 +
      Math.sin(dir.z * 4.7 + p3) * Math.sin(dir.x * 3.1 - p2) * 0.045 +
      Math.cos((dir.x + dir.y - dir.z) * 6.2 + p1) * 0.025;
    const scale = 1.0 + lump;
    pos.setXYZ(i, v.x * scale, v.y * scale * squashY, v.z * scale);
  }
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  return geo;
}

/**
 * Builds the whole purple-red onion (`LatheGeometry` with subtle vertical skin ridges).
 */
function buildWholeRedOnion(material: THREE.Material): THREE.Mesh {
  const profile: THREE.Vector2[] = [
    new THREE.Vector2(0.001, 0.000),
    new THREE.Vector2(0.011, 0.001),
    new THREE.Vector2(0.024, 0.008),
    new THREE.Vector2(0.032, 0.020),
    new THREE.Vector2(0.035, 0.032),
    new THREE.Vector2(0.032, 0.044),
    new THREE.Vector2(0.022, 0.054),
    new THREE.Vector2(0.011, 0.061),
    new THREE.Vector2(0.006, 0.069),
    new THREE.Vector2(0.007, 0.074),
    new THREE.Vector2(0.002, 0.075),
  ];

  const geo = new THREE.LatheGeometry(profile, 48);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  const maxY = 0.075;

  // Apply subtle vertical onion skin ridges & remap V linearly along height
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const r = Math.hypot(x, z);
    const phi = Math.atan2(z, x);
    // Ridge amplitude peaks around the equatorial bulb and fades cleanly at bottom/top poles
    const bellyMask = Math.sin(clamp(y / maxY, 0, 1) * Math.PI);
    const ridge = 1.0 + Math.sin(phi * 18) * 0.024 * bellyMask;
    pos.setXYZ(i, x * ridge, y, z * ridge);
    uv.setY(i, clamp(y / maxY, 0, 1));
  }
  geo.computeBoundingBox();
  if (geo.boundingBox) {
    geo.translate(0, -geo.boundingBox.min.y, 0);
  }
  geo.computeVertexNormals();
  uv.needsUpdate = true;

  const mesh = new THREE.Mesh(geo, material);
  mesh.name = 'moroccan_whole_red_onion';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Builds a small beveled `ExtrudeGeometry` diced onion cube.
 */
function createDicedOnionGeometry(size: number): THREE.ExtrudeGeometry {
  const half = size * 0.5;
  const r = size * 0.16;
  const shape = new THREE.Shape();
  shape.moveTo(-half + r, -half);
  shape.lineTo(half - r, -half);
  shape.quadraticCurveTo(half, -half, half, -half + r);
  shape.lineTo(half, half - r);
  shape.quadraticCurveTo(half, half, half - r, half);
  shape.lineTo(-half + r, half);
  shape.quadraticCurveTo(-half, half, -half, half - r);
  shape.lineTo(-half, -half + r);
  shape.quadraticCurveTo(-half, -half, -half + r, -half);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: size * 0.62,
    bevelEnabled: true,
    bevelThickness: size * 0.15,
    bevelSize: size * 0.14,
    bevelSegments: 2,
    curveSegments: 6,
  });
  geo.rotateX(-Math.PI / 2);
  geo.computeBoundingBox();
  if (geo.boundingBox) {
    // Ground bottom cleanly at local y = 0
    geo.translate(0, -geo.boundingBox.min.y, 0);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds one glossy fried/poached egg:
 *   - Irregular organic rounded `ExtrudeGeometry` egg white (`#fcfaf5`, clearcoat 0.9, roughness 0.12)
 *   - Smooth flattened `SphereGeometry` yolk dome (`#f5a623`, clearcoat 1.0, roughness 0.05)
 */
function buildGlossyEgg(
  whiteMat: THREE.Material,
  yolkMat: THREE.Material,
  seed: number,
  name: string
): { group: THREE.Group; whiteTopY: number; whiteRadius: number } {
  const rand = mulberry32(seed);
  const group = new THREE.Group();
  group.name = name;

  // Irregular multi-lobed organic fried/poached egg white contour (compact so 2 eggs sit cleanly inside 65% ring)
  const baseR = 0.031;
  const pA = rand() * Math.PI * 2;
  const pB = rand() * Math.PI * 2;
  const pts: THREE.Vector2[] = [];
  const count = 24;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const lobe =
      1.0 +
      Math.sin(a * 2 + pA) * 0.12 +
      Math.cos(a * 3 + pB) * 0.08 +
      Math.sin(a * 5 - pA) * 0.035;
    pts.push(new THREE.Vector2(Math.cos(a) * baseR * lobe, Math.sin(a) * baseR * lobe));
  }

  const shape = new THREE.Shape();
  for (let i = 0; i < pts.length; i++) {
    const prev = pts[(i - 1 + pts.length) % pts.length];
    const curr = pts[i];
    const next = pts[(i + 1) % pts.length];
    const midStart = prev.clone().add(curr).multiplyScalar(0.5);
    const midEnd = curr.clone().add(next).multiplyScalar(0.5);
    if (i === 0) shape.moveTo(midStart.x, midStart.y);
    shape.quadraticCurveTo(curr.x, curr.y, midEnd.x, midEnd.y);
  }
  shape.closePath();

  const whiteGeo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.0026,
    bevelEnabled: true,
    bevelThickness: 0.0028,
    bevelSize: 0.0036,
    bevelSegments: 4,
    curveSegments: 10,
  });
  whiteGeo.rotateX(-Math.PI / 2);
  whiteGeo.computeBoundingBox();
  if (whiteGeo.boundingBox) {
    whiteGeo.translate(0, -whiteGeo.boundingBox.min.y, 0);
  }
  whiteGeo.computeVertexNormals();
  whiteGeo.computeBoundingBox();
  const whiteTopY = whiteGeo.boundingBox ? whiteGeo.boundingBox.max.y : 0.008;

  const whiteMesh = new THREE.Mesh(whiteGeo, whiteMat);
  whiteMesh.name = `${name}_white`;
  whiteMesh.castShadow = true;
  whiteMesh.receiveShadow = true;
  group.add(whiteMesh);

  // Smooth flattened yolk dome nestled cleanly onto the egg white top
  const yolkR = 0.0155;
  const yolkGeo = new THREE.SphereGeometry(yolkR, 32, 20);
  yolkGeo.scale(1.0, 0.58, 1.0);
  yolkGeo.computeVertexNormals();
  const yolkMesh = new THREE.Mesh(yolkGeo, yolkMat);
  yolkMesh.name = `${name}_yolk`;
  // Seat yolk slightly off-center and cleanly embedded into the glossy egg white surface
  yolkMesh.position.set(
    (rand() - 0.5) * 0.007,
    whiteTopY + yolkR * 0.24,
    (rand() - 0.5) * 0.007
  );
  yolkMesh.castShadow = true;
  yolkMesh.receiveShadow = true;
  group.add(yolkMesh);

  return { group, whiteTopY, whiteRadius: baseR };
}

/**
 * Builds the glossy amber olive oil pour stream (`TubeGeometry` with natural downward taper)
 * curving cleanly into the simmering tagine broth.
 */
function buildOliveOilPourStream(
  material: THREE.Material,
  brothSurfaceY: number
): THREE.Mesh {
  // Natural parabolic gravity arc entering seamlessly from off-frame upper-right
  // and landing gently in the open center pocket of the simmering tagine broth.
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.240, brothSurfaceY + 0.520, -0.022),
    new THREE.Vector3(0.140, brothSurfaceY + 0.380, -0.014),
    new THREE.Vector3(0.068, brothSurfaceY + 0.230, -0.004),
    new THREE.Vector3(0.022, brothSurfaceY + 0.105, 0.004),
    new THREE.Vector3(0.004, brothSurfaceY + 0.032, 0.010),
    new THREE.Vector3(0.000, brothSurfaceY - 0.002, 0.012),
  ]);

  const tubularSegments = 64;
  const radialSegments = 16;
  const baseRadius = 0.0038;
  const geo = new THREE.TubeGeometry(curve, tubularSegments, baseRadius, radialSegments, false);

  // Subtle gravity necking & glossy ribbon ripple along the pour + soft impact flare
  const pos = geo.attributes.position;
  const ringStride = radialSegments + 1;
  const centerPt = new THREE.Vector3();
  const v = new THREE.Vector3();
  for (let i = 0; i <= tubularSegments; i++) {
    const t = i / tubularSegments;
    curve.getPointAt(t, centerPt);
    const ripple = 1.0 + Math.sin(t * Math.PI * 12) * 0.07;
    let scale = (1.15 - t * 0.52) * ripple;
    if (t > 0.91) {
      const splashT = (t - 0.91) / 0.09;
      scale += splashT * splashT * 1.1;
    }
    for (let j = 0; j < ringStride; j++) {
      const idx = i * ringStride + j;
      v.fromBufferAttribute(pos, idx);
      v.sub(centerPt).multiplyScalar(scale).add(centerPt);
      pos.setXYZ(idx, v.x, v.y, v.z);
    }
  }
  geo.computeVertexNormals();

  const mesh = new THREE.Mesh(geo, material);
  mesh.name = 'moroccan_olive_oil_pour_stream';
  mesh.castShadow = true;
  mesh.receiveShadow = false;
  return mesh;
}

/**
 * Builds a single fresh chopped cilantro leaf flake geometry for `InstancedMesh`.
 */
function createCilantroFlakeGeometry(): THREE.ExtrudeGeometry {
  const s = new THREE.Shape();
  s.moveTo(0, -0.0036);
  s.quadraticCurveTo(0.0032, -0.0016, 0.0028, 0.0018);
  s.quadraticCurveTo(0.0012, 0.0042, 0, 0.0036);
  s.quadraticCurveTo(-0.0022, 0.0038, -0.0030, 0.0010);
  s.quadraticCurveTo(-0.0028, -0.0020, 0, -0.0036);
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.0005,
    bevelEnabled: false,
    curveSegments: 5,
  });
  geo.rotateX(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds all 5 procedural food props grounded cleanly on the cedar board (`y = boardTopY`)
 * and inside the open Moroccan tagine dish.
 */
export function buildMoroccanFoodProps(
  boardTopY: number,
  seed = 773129,
  isOpenInitially = true
): BuiltMoroccanFoodProps {
  const rand = mulberry32(seed);
  const root = new THREE.Group();
  root.name = 'moroccan_kitchen_food_props';

  const keftaTex = createKeftaTextures(seed + 101);
  const onionTex = createRedOnionSkinTextures(seed + 202);
  const brothTex = createSimmeringBrothTextures(seed + 303);
  const textures: THREE.Texture[] = [
    keftaTex.albedo,
    keftaTex.bump,
    onionTex.albedo,
    onionTex.bump,
    brothTex.albedo,
    brothTex.bump,
  ];

  // ---- MATERIALS (explicit roughness & clearcoat contrast vs matte 0.85 terracotta) ----
  const keftaMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: keftaTex.albedo,
    bumpMap: keftaTex.bump,
    bumpScale: 0.007,
    roughness: 0.45,
    metalness: 0.02,
  });

  const wholeOnionMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: onionTex.albedo,
    bumpMap: onionTex.bump,
    bumpScale: 0.005,
    roughness: 0.42,
    metalness: 0.0,
  });

  const dicedOnionMat = new THREE.MeshPhysicalMaterial({
    color: 0xf7f2e0,
    roughness: 0.35,
    metalness: 0.0,
    clearcoat: 0.42,
    clearcoatRoughness: 0.24,
    sheen: 0.35,
    sheenColor: new THREE.Color(0xfffaf0),
    opacity: 0.90,
    transparent: true,
  });

  const eggWhiteMat = new THREE.MeshPhysicalMaterial({
    color: 0xfcfaf5,
    clearcoat: 0.9,
    clearcoatRoughness: 0.08,
    roughness: 0.12,
    metalness: 0.0,
  });

  const eggYolkMat = new THREE.MeshPhysicalMaterial({
    color: 0xf5a623,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    roughness: 0.05,
    metalness: 0.0,
    emissive: new THREE.Color(0x3a1800),
    emissiveIntensity: 0.10,
  });

  const oliveOilMat = new THREE.MeshPhysicalMaterial({
    color: 0xd49b1a,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    roughness: 0.06,
    metalness: 0.0,
    opacity: 0.85,
    transparent: true,
  });

  const brothMat = new THREE.MeshPhysicalMaterial({
    color: 0xc76818,
    map: brothTex.albedo,
    bumpMap: brothTex.bump,
    bumpScale: 0.0028,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    roughness: 0.08,
    metalness: 0.0,
    opacity: 0.82,
    transparent: true,
    emissive: new THREE.Color(0x3a1402),
    emissiveIntensity: 0.16,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  const brothUnderBedMat = new THREE.MeshStandardMaterial({
    color: 0x9c4512,
    map: brothTex.albedo,
    roughness: 0.38,
    metalness: 0.0,
  });

  const bubbleMat = new THREE.MeshPhysicalMaterial({
    color: 0xe8922f,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
    roughness: 0.04,
    metalness: 0.0,
    opacity: 0.78,
    transparent: true,
  });

  const paprikaMat = new THREE.MeshStandardMaterial({
    color: 0xc94a1a,
    roughness: 0.84,
    metalness: 0.0,
  });

  const cuminMat = new THREE.MeshStandardMaterial({
    color: 0xb88a28,
    roughness: 0.80,
    metalness: 0.0,
  });

  const cilantroMat = new THREE.MeshStandardMaterial({
    color: 0x2e7d32,
    roughness: 0.44,
    metalness: 0.0,
  });

  const allMaterials: THREE.Material[] = [
    keftaMat,
    wholeOnionMat,
    dicedOnionMat,
    eggWhiteMat,
    eggYolkMat,
    oliveOilMat,
    brothMat,
    brothUnderBedMat,
    bubbleMat,
    paprikaMat,
    cuminMat,
    cilantroMat,
  ];
  const ownedGeos: THREE.BufferGeometry[] = [];

  // Exact simmering broth level strictly inside the tagine inner floor:
  // tagineInnerFloorY = boardTopY + 0.013m -> brothSurfaceY = tagineInnerFloorY + 0.015m (= boardTopY + 0.028m)
  const tagineInnerFloorY = boardTopY + TAGINE_INNER_FLOOR_LOCAL_Y;
  const brothSurfaceY = tagineInnerFloorY + TAGINE_BROTH_FLOOR_OFFSET_Y;

  // =========================================================================
  // 4. TAGINE SIMMERING BROTH BASE + 8 RISING BUBBLES + OLIVE OIL POUR STREAM
  // =========================================================================
  const brothGroup = new THREE.Group();
  brothGroup.name = 'moroccan_broth_and_oil';

  // Rich spiced sauce under-bed disc: strictly horizontal (rotation.x = -Math.PI / 2) & <= 82% inner rim
  const underBedGeo = new THREE.CircleGeometry(TAGINE_BROTH_UNDERBED_RADIUS, 64);
  ownedGeos.push(underBedGeo);
  const underBedMesh = new THREE.Mesh(underBedGeo, brothUnderBedMat);
  underBedMesh.name = 'moroccan_broth_underbed';
  underBedMesh.rotation.set(-Math.PI / 2, 0, 0);
  underBedMesh.position.set(0, brothSurfaceY - 0.0022, 0);
  underBedMesh.receiveShadow = true;
  brothGroup.add(underBedMesh);

  // Translucent glossy tomato-amber simmering broth disc (#c76818, cc 1.0, r 0.08, op 0.82):
  // Always flat horizontal (rotation.x = -Math.PI / 2, zero X/Z tilt), y = tagineInnerFloorY + 0.015, radius <= 82% inner rim
  const brothGeo = new THREE.CircleGeometry(TAGINE_BROTH_RADIUS, 64);
  ownedGeos.push(brothGeo);
  const brothMesh = new THREE.Mesh(brothGeo, brothMat);
  brothMesh.name = 'moroccan_broth_surface';
  brothMesh.rotation.set(-Math.PI / 2, 0, 0);
  brothMesh.position.set(0, brothSurfaceY, 0);
  brothMesh.receiveShadow = true;
  brothGroup.add(brothMesh);

  // 8 small rising simmering bubble spheres clamped strictly inside <= 65% of tagine inner radius
  const bubbleCoords: Array<[number, number, number]> = [
    [-0.056, 0.022, 0.0062],
    [-0.004, 0.056, 0.0068],
    [0.052, 0.038, 0.0056],
    [0.068, 0.004, 0.0060],
    [0.048, -0.046, 0.0058],
    [-0.008, -0.058, 0.0066],
    [-0.054, -0.032, 0.0052],
    [0.012, 0.018, 0.0054],
  ];
  const bubbleSphereGeo = new THREE.SphereGeometry(1, 16, 12);
  ownedGeos.push(bubbleSphereGeo);
  const bubbles: BubbleAnimHandle[] = [];
  for (let i = 0; i < bubbleCoords.length; i++) {
    const [rawBx, rawBz, br] = bubbleCoords[i];
    const [bx, bz] = clampXZToTagineDropRadius(rawBx, rawBz, br);
    const bubble = new THREE.Mesh(bubbleSphereGeo, bubbleMat);
    bubble.name = `moroccan_broth_bubble_${i + 1}`;
    bubble.scale.set(br, br * 0.82, br);
    bubble.position.set(bx, brothSurfaceY + br * 0.28, bz);
    bubble.castShadow = false;
    bubble.receiveShadow = true;
    brothGroup.add(bubble);
    bubbles.push({
      mesh: bubble,
      baseX: bx,
      baseZ: bz,
      radius: br,
      phaseOffset: (i * 0.137 + rand() * 0.2) % 1,
    });
  }

  // Glossy golden olive oil pour stream curving neatly into the open tagine broth
  const oilStreamMesh = buildOliveOilPourStream(oliveOilMat, brothSurfaceY);
  ownedGeos.push(oilStreamMesh.geometry);
  oilStreamMesh.visible = isOpenInitially;
  brothGroup.add(oilStreamMesh);

  // Tiny glossy olive-oil splash pool ring where the pour stream meets the broth surface
  const splashPoolGeo = new THREE.CylinderGeometry(0.015, 0.017, 0.0016, 24);
  ownedGeos.push(splashPoolGeo);
  const splashPoolMesh = new THREE.Mesh(splashPoolGeo, oliveOilMat);
  splashPoolMesh.name = 'moroccan_olive_oil_splash_pool';
  splashPoolMesh.position.set(0.000, brothSurfaceY + 0.0006, 0.012);
  splashPoolMesh.visible = isOpenInitially;
  brothGroup.add(splashPoolMesh);

  root.add(brothGroup);

  // =========================================================================
  // 1. KEFTA MEATBALLS (10 slightly irregular hand-rolled spheres inside tagine)
  // =========================================================================
  const meatballGroup = new THREE.Group();
  meatballGroup.name = 'moroccan_kefta_meatballs';

  // 10 meatballs arranged neatly in a ring strictly <= 65% of tagine inner radius (r <= 0.072m <= 0.078m),
  // framing the 2 central poached eggs with zero clay-rim clipping.
  const meatballSpecs: Array<{ x: number; z: number; r: number }> = [
    { x: -0.070, z: 0.009, r: 0.0195 },
    { x: -0.056, z: 0.044, r: 0.0190 },
    { x: -0.022, z: 0.067, r: 0.0194 },
    { x: 0.022, z: 0.066, r: 0.0192 },
    { x: 0.057, z: 0.043, r: 0.0195 },
    { x: 0.070, z: 0.003, r: 0.0190 },
    { x: 0.057, z: -0.043, r: 0.0196 },
    { x: 0.020, z: -0.067, r: 0.0192 },
    { x: -0.025, z: -0.066, r: 0.0195 },
    { x: -0.058, z: -0.038, r: 0.0190 },
  ];

  const meatballTops: Array<{ x: number; y: number; z: number; r: number }> = [];
  const meatballs: MeatballAnimHandle[] = [];
  let minMeatballY = Infinity;

  for (let i = 0; i < meatballSpecs.length; i++) {
    const spec = meatballSpecs[i];
    const [cx, cz] = clampXZToTagineDropRadius(spec.x, spec.z);
    const geo = createIrregularMeatballGeometry(spec.r, seed + 500 + i * 37);
    ownedGeos.push(geo);
    const localMinY = geo.boundingBox ? geo.boundingBox.min.y : -spec.r;
    const localMaxY = geo.boundingBox ? geo.boundingBox.max.y : spec.r;

    const radialDist = Math.hypot(cx, cz);
    // Ground cleanly on the curved tagine inner floor (never floating, gently nestled in broth)
    const floorWorldY = boardTopY + tagineInnerFloorLocalY(radialDist);
    // Lift center slightly where the floor is deepest so seared tops rise ~1.5cm above simmering broth
    const restBaseY = Math.max(floorWorldY, brothSurfaceY - spec.r * 0.85);
    const centerY = restBaseY - localMinY;

    const mesh = new THREE.Mesh(geo, keftaMat);
    mesh.name = `moroccan_kefta_meatball_${i + 1}`;
    mesh.position.set(cx, centerY, cz);
    mesh.rotation.set(rand() * 0.6, rand() * Math.PI * 2, rand() * 0.6);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    meatballGroup.add(mesh);

    minMeatballY = Math.min(minMeatballY, centerY + localMinY);
    meatballTops.push({
      x: cx,
      y: centerY + localMaxY,
      z: cz,
      r: spec.r,
    });
    meatballs.push({
      mesh,
      taginePos: new THREE.Vector3(cx, centerY, cz),
      radius: spec.r,
      localMinY,
    });
  }
  root.add(meatballGroup);

  // =========================================================================
  // 3. GLOSSY FRIED/POACHED EGGS (2 eggs resting cleanly on the simmering broth)
  // =========================================================================
  const eggsGroup = new THREE.Group();
  eggsGroup.name = 'moroccan_poached_eggs';

  const eggPlacements: Array<{ x: number; z: number; rotY: number; name: string }> = [
    { x: -0.027, z: 0.013, rotY: 0.45, name: 'moroccan_egg_left' },
    { x: 0.029, z: -0.013, rotY: -1.15, name: 'moroccan_egg_right' },
  ];
  const eggZones: Array<{ x: number; y: number; z: number; r: number }> = [];
  const eggs: EggAnimHandle[] = [];

  for (let i = 0; i < eggPlacements.length; i++) {
    const ep = eggPlacements[i];
    const { group: egg, whiteTopY, whiteRadius } = buildGlossyEgg(
      eggWhiteMat,
      eggYolkMat,
      seed + 900 + i * 73,
      ep.name
    );
    egg.traverse((obj) => {
      if (obj instanceof THREE.Mesh && obj.geometry) {
        ownedGeos.push(obj.geometry);
      }
    });
    // Bottom of egg white rests flush in the top of the simmering broth surface (zero floating)
    const eggBaseY = brothSurfaceY - 0.0012;
    egg.position.set(ep.x, eggBaseY, ep.z);
    egg.rotation.y = ep.rotY;
    eggsGroup.add(egg);
    eggZones.push({
      x: ep.x,
      y: eggBaseY + whiteTopY,
      z: ep.z,
      r: whiteRadius,
    });
    eggs.push({
      group: egg,
      taginePos: new THREE.Vector3(ep.x, eggBaseY, ep.z),
      rotY: ep.rotY,
    });
  }
  root.add(eggsGroup);

  // =========================================================================
  // 2. ONION (WHOLE PURPLE-RED BULB ON CEDAR BOARD + 12 BEVELED DICED CUBES)
  // =========================================================================
  const onionGroup = new THREE.Group();
  onionGroup.name = 'moroccan_onions';

  // Whole purple-red onion grounded cleanly on the left-front corner of the cedar cutting board
  const wholeOnion = buildWholeRedOnion(wholeOnionMat);
  ownedGeos.push(wholeOnion.geometry);
  wholeOnion.position.set(-0.168, boardTopY, 0.064);
  wholeOnion.rotation.y = 0.6;
  onionGroup.add(wholeOnion);

  // 12 beveled ExtrudeGeometry diced onion cubes (strictly clamped <= 65% of tagine inner radius = 0.078m):
  const tagineDicedSpots: Array<[number, number, number]> = [
    [-0.056, 0.030, 0.0102],
    [-0.008, 0.052, 0.0096],
    [0.050, 0.028, 0.0100],
    [0.060, -0.020, 0.0094],
    [0.012, -0.052, 0.0102],
    [-0.048, -0.040, 0.0098],
    [0.002, -0.010, 0.0096],
    [0.024, 0.042, 0.0098],
  ];

  const boardDicedSpots: Array<[number, number, number]> = [
    [-0.126, 0.098, 0.0102],
    [-0.144, 0.114, 0.0092],
    [-0.104, 0.118, 0.0096],
    [-0.118, 0.084, 0.0088],
  ];

  // Extra pan landing spots for cubes 8..11 when all 12 drop into the pan (strictly <= 65% inner radius)
  const extraTagineSpots: Array<[number, number]> = [
    [-0.036, 0.056],
    [0.040, -0.044],
    [-0.062, -0.008],
    [0.032, 0.012],
  ];

  let boardDicedMinY = Infinity;
  const dicedCubes: DicedCubeAnimHandle[] = [];

  for (let i = 0; i < tagineDicedSpots.length; i++) {
    const [rawDx, rawDz, sz] = tagineDicedSpots[i];
    const [dx, dz] = clampXZToTagineDropRadius(rawDx, rawDz, sz * 0.55);
    const geo = createDicedOnionGeometry(sz);
    ownedGeos.push(geo);
    const cube = new THREE.Mesh(geo, dicedOnionMat);
    cube.name = `moroccan_diced_onion_tagine_${i + 1}`;
    const rotY = rand() * Math.PI * 2;
    const tagineY = brothSurfaceY - sz * 0.10;
    cube.position.set(dx, tagineY, dz);
    cube.rotation.set((rand() - 0.5) * 0.24, rotY, (rand() - 0.5) * 0.24);
    cube.castShadow = true;
    cube.receiveShadow = true;
    onionGroup.add(cube);

    // Deterministic neat prep cluster position on left side of cedar board (for 4-13s overhead macro)
    const row = Math.floor(i / 4);
    const col = i % 4;
    const prepX = -0.145 + col * 0.024 + (rand() - 0.5) * 0.006;
    const prepZ = -0.045 + row * 0.026 + (rand() - 0.5) * 0.006;
    const waitX = -0.186 + (i % 3) * 0.016;
    const waitZ = 0.025 + Math.floor(i / 3) * 0.024;

    dicedCubes.push({
      mesh: cube,
      size: sz,
      taginePos: new THREE.Vector3(dx, tagineY, dz),
      boardWaitPos: new THREE.Vector3(waitX, boardTopY, waitZ),
      prepPos: new THREE.Vector3(prepX, boardTopY, prepZ),
      baseRotY: rotY,
    });
  }

  for (let i = 0; i < boardDicedSpots.length; i++) {
    const [dx, dz, sz] = boardDicedSpots[i];
    const geo = createDicedOnionGeometry(sz);
    ownedGeos.push(geo);
    const cube = new THREE.Mesh(geo, dicedOnionMat);
    cube.name = `moroccan_diced_onion_board_${i + 1}`;
    const rotY = rand() * Math.PI * 2;
    cube.position.set(dx, boardTopY, dz);
    cube.rotation.set(0, rotY, 0);
    cube.castShadow = true;
    cube.receiveShadow = true;
    onionGroup.add(cube);
    boardDicedMinY = Math.min(boardDicedMinY, boardTopY);

    const [rawTx, rawTz] = extraTagineSpots[i];
    const [tx, tz] = clampXZToTagineDropRadius(rawTx, rawTz, sz * 0.55);
    const prepX = -0.145 + i * 0.024 + (rand() - 0.5) * 0.006;
    const prepZ = 0.012 + (rand() - 0.5) * 0.008;
    dicedCubes.push({
      mesh: cube,
      size: sz,
      taginePos: new THREE.Vector3(tx, brothSurfaceY - sz * 0.10, tz),
      boardWaitPos: new THREE.Vector3(dx, boardTopY, dz),
      prepPos: new THREE.Vector3(prepX, boardTopY, prepZ),
      baseRotY: rotY,
    });
  }
  root.add(onionGroup);

  // =========================================================================
  // 5. SPICE & GARNISH GRANULES (InstancedMesh: Paprika, Cumin, Fresh Cilantro)
  // =========================================================================
  const garnishGroup = new THREE.Group();
  garnishGroup.name = 'moroccan_spice_and_garnish';

  const spiceGeo = new THREE.IcosahedronGeometry(0.00135, 0);
  ownedGeos.push(spiceGeo);
  const cilantroGeo = createCilantroFlakeGeometry();
  ownedGeos.push(cilantroGeo);

  const paprikaCount = 85;
  const cuminCount = 75;
  const cilantroCount = 48;

  const paprikaInst = new THREE.InstancedMesh(spiceGeo, paprikaMat, paprikaCount);
  paprikaInst.name = 'moroccan_paprika_dust';
  const cuminInst = new THREE.InstancedMesh(spiceGeo, cuminMat, cuminCount);
  cuminInst.name = 'moroccan_cumin_dust';
  const cilantroInst = new THREE.InstancedMesh(cilantroGeo, cilantroMat, cilantroCount);
  cilantroInst.name = 'moroccan_cilantro_flakes';

  const dummy = new THREE.Object3D();
  const colorTmp = new THREE.Color();

  /** Computes exact resting surface point strictly clamped inside <= 65% of tagine inner radius. */
  const pickGarnishSurfacePoint = (
    preferEdges: boolean
  ): { x: number; y: number; z: number; tiltX: number; tiltZ: number } => {
    const roll = rand();
    if (roll < 0.44) {
      const mb = meatballTops[Math.floor(rand() * meatballTops.length)];
      const ang = rand() * Math.PI * 2;
      const dist = rand() * mb.r * 0.44;
      const drop = (dist * dist) / (2 * mb.r);
      const [gx, gz] = clampXZToTagineDropRadius(
        mb.x + Math.cos(ang) * dist,
        mb.z + Math.sin(ang) * dist,
        0.002
      );
      return {
        x: gx,
        y: mb.y - drop + 0.0005,
        z: gz,
        tiltX: Math.sin(ang) * 0.35,
        tiltZ: -Math.cos(ang) * 0.35,
      };
    } else if (roll < 0.74) {
      const ez = eggZones[Math.floor(rand() * eggZones.length)];
      const ang = rand() * Math.PI * 2;
      const dist = ez.r * (0.45 + rand() * 0.35);
      const [gx, gz] = clampXZToTagineDropRadius(
        ez.x + Math.cos(ang) * dist,
        ez.z + Math.sin(ang) * dist,
        0.002
      );
      return {
        x: gx,
        y: ez.y + 0.0004,
        z: gz,
        tiltX: (rand() - 0.5) * 0.14,
        tiltZ: (rand() - 0.5) * 0.14,
      };
    } else {
      const ang = rand() * Math.PI * 2;
      const rMax = preferEdges ? TAGINE_MAX_DROP_RADIUS - 0.004 : TAGINE_MAX_DROP_RADIUS - 0.006;
      const dist = Math.sqrt(rand()) * rMax;
      return {
        x: Math.cos(ang) * dist,
        y: brothSurfaceY + 0.0005,
        z: Math.sin(ang) * dist,
        tiltX: (rand() - 0.5) * 0.08,
        tiltZ: (rand() - 0.5) * 0.08,
      };
    }
  };

  const paprikaPoints: GarnishPoint[] = [];
  for (let i = 0; i < paprikaCount; i++) {
    const pt = pickGarnishSurfacePoint(false);
    const rotY = rand() * Math.PI * 2;
    const s = 0.65 + rand() * 0.85;
    paprikaPoints.push({
      ...pt,
      rotY,
      scale: s,
      boardStartX: -0.175 + (rand() - 0.5) * 0.032,
      boardStartZ: -0.025 + (rand() - 0.5) * 0.032,
    });
    dummy.position.set(pt.x, pt.y, pt.z);
    dummy.rotation.set(rand() * Math.PI, rotY, rand() * Math.PI);
    dummy.scale.set(s, s * 0.55, s);
    dummy.updateMatrix();
    paprikaInst.setMatrixAt(i, dummy.matrix);
  }
  paprikaInst.instanceMatrix.needsUpdate = true;
  paprikaInst.computeBoundingSphere();

  const cuminPoints: GarnishPoint[] = [];
  for (let i = 0; i < cuminCount; i++) {
    const pt = pickGarnishSurfacePoint(false);
    const rotY = rand() * Math.PI * 2;
    const s = 0.60 + rand() * 0.80;
    cuminPoints.push({
      ...pt,
      rotY,
      scale: s,
      boardStartX: -0.172 + (rand() - 0.5) * 0.032,
      boardStartZ: -0.068 + (rand() - 0.5) * 0.032,
    });
    dummy.position.set(pt.x, pt.y, pt.z);
    dummy.rotation.set(rand() * Math.PI, rotY, rand() * Math.PI);
    dummy.scale.set(s * 1.15, s * 0.50, s * 0.85);
    dummy.updateMatrix();
    cuminInst.setMatrixAt(i, dummy.matrix);
  }
  cuminInst.instanceMatrix.needsUpdate = true;
  cuminInst.computeBoundingSphere();

  const cilantroPoints: GarnishPoint[] = [];
  for (let i = 0; i < cilantroCount; i++) {
    const pt = pickGarnishSurfacePoint(true);
    const rotY = rand() * Math.PI * 2;
    const s = 0.82 + rand() * 0.65;
    cilantroPoints.push({
      ...pt,
      y: pt.y + 0.0004,
      rotY,
      scale: s,
      boardStartX: pt.x * 0.65,
      boardStartZ: pt.z * 0.65,
    });
    dummy.position.set(pt.x, pt.y + 0.0004, pt.z);
    dummy.rotation.set(pt.tiltX, rotY, pt.tiltZ);
    dummy.scale.set(s, 1.0, s * (0.85 + rand() * 0.3));
    dummy.updateMatrix();
    cilantroInst.setMatrixAt(i, dummy.matrix);

    colorTmp.setRGB(
      clamp(0.18 + (rand() - 0.5) * 0.06, 0.10, 0.28),
      clamp(0.49 + (rand() - 0.5) * 0.12, 0.34, 0.62),
      clamp(0.20 + (rand() - 0.5) * 0.05, 0.12, 0.28)
    );
    cilantroInst.setColorAt(i, colorTmp);
  }
  cilantroInst.instanceMatrix.needsUpdate = true;
  if (cilantroInst.instanceColor) cilantroInst.instanceColor.needsUpdate = true;
  cilantroInst.computeBoundingSphere();

  garnishGroup.add(paprikaInst, cuminInst, cilantroInst);
  root.add(garnishGroup);

  // =========================================================================
  // 6. PREP BOARD PROPS: 2 GLOSSY RED TOMATOES + CERAMIC CUMIN PINCH BOWL
  // =========================================================================
  const prepTomatoesGroup = buildTomatoPairGroup(seed + 411, 2);
  prepTomatoesGroup.position.set(-0.112, boardTopY, 0.088);
  prepTomatoesGroup.visible = false;
  root.add(prepTomatoesGroup);

  const spicePinchBowlGroup = buildCeramicSpicePinchBowl('#b88a28', seed + 517, textures);
  spicePinchBowlGroup.position.set(-0.102, boardTopY, -0.096);
  spicePinchBowlGroup.visible = false;
  root.add(spicePinchBowlGroup);

  const collectOwnedResources = (group: THREE.Object3D) => {
    group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        if (obj.geometry && !ownedGeos.includes(obj.geometry)) {
          ownedGeos.push(obj.geometry);
        }
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (m && !allMaterials.includes(m)) allMaterials.push(m);
        }
      }
    });
  };
  collectOwnedResources(prepTomatoesGroup);
  collectOwnedResources(spicePinchBowlGroup);

  root.updateMatrixWorld(true);
  const wholeOnionBox = new THREE.Box3().setFromObject(wholeOnion);

  return {
    root,
    oilStreamMesh,
    splashPoolMesh,
    brothMesh,
    underBedMesh,
    wholeOnionMesh: wholeOnion,
    prepTomatoesGroup,
    spicePinchBowlGroup,
    meatballs,
    dicedCubes,
    eggs,
    bubbles,
    paprikaInst,
    cuminInst,
    cilantroInst,
    paprikaPoints,
    cuminPoints,
    cilantroPoints,
    boardTopY,
    tagineInnerFloorY,
    brothSurfaceY,
    textures,
    metrics: {
      wholeOnionMinY: Number(wholeOnionBox.min.y.toFixed(5)),
      boardDicedMinY: Number(boardDicedMinY.toFixed(5)),
      meatballMinY: Number(minMeatballY.toFixed(5)),
      brothSurfaceY: Number(brothSurfaceY.toFixed(5)),
      eggCount: eggPlacements.length,
      meatballCount: meatballSpecs.length,
      dicedCubeCount: tagineDicedSpots.length + boardDicedSpots.length,
      bubbleCount: bubbleCoords.length,
    },
    setOpenState(isOpen: boolean) {
      oilStreamMesh.visible = isOpen;
      splashPoolMesh.visible = isOpen;
    },
    dispose() {
      for (const g of ownedGeos) g.dispose();
      for (const m of allMaterials) m.dispose();
      for (const t of textures) t.dispose();
    },
  };
}
