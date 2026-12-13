import * as THREE from 'three';
import { clamp, mulberry32 } from '../../ink_engine/prng';

/**
 * Deterministic 512x512 Procedural CanvasTexture Generators for `moroccan-kitchen-stopmo`.
 *
 * 100% code-only HTML5 2D Canvas synthesis — zero external image/texture URLs,
 * zero unseeded Math.random() calls. Every texture is deterministic for a given seed.
 */

const TEX_SIZE = 512;

export interface ProceduralTexturePair {
  albedo: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
}

function createCanvas(size = TEX_SIZE): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
} {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('2D canvas context unavailable for moroccan-kitchen-stopmo texture synthesis');
  }
  return { canvas, ctx };
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  isAlbedo: boolean,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = isAlbedo ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

/** Deterministic 2D tileable value noise on periodic integer lattice. */
function makePeriodicNoise2D(seed: number, gridSize: number): (u: number, v: number) => number {
  const rand = mulberry32(seed);
  const grid = new Float32Array(gridSize * gridSize);
  for (let i = 0; i < grid.length; i++) {
    grid[i] = rand();
  }
  return (u: number, v: number): number => {
    const gx = ((u % 1) + 1) % 1 * gridSize;
    const gy = ((v % 1) + 1) % 1 * gridSize;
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
    const nx0 = n00 + (n10 - n00) * sx;
    const nx1 = n01 + (n11 - n01) * sx;
    return nx0 + (nx1 - nx0) * sy;
  };
}

/**
 * 1. Terracotta Clay Albedo (#b86b49) + BumpMap (512x512).
 *    - Authentic hand-thrown earthenware with concentric horizontal wheel-throwing rings.
 *    - Carved diagonal notched decorative band wrapping seamlessly around u in [0, 1].
 *    - Fine kiln-fired clay grog/mineral speckles and subtle firing warmth variation.
 */
export function createTerracottaClayTextures(seed = 104729): ProceduralTexturePair {
  const { canvas: albedoCanvas, ctx: aCtx } = createCanvas(TEX_SIZE);
  const { canvas: bumpCanvas, ctx: bCtx } = createCanvas(TEX_SIZE);

  const aImg = aCtx.createImageData(TEX_SIZE, TEX_SIZE);
  const bImg = bCtx.createImageData(TEX_SIZE, TEX_SIZE);
  const aData = aImg.data;
  const bData = bImg.data;

  const rand = mulberry32(seed ^ 0x517cc1b7);
  const lowNoise = makePeriodicNoise2D(seed + 11, 8);
  const midNoise = makePeriodicNoise2D(seed + 29, 24);
  const fineNoise = makePeriodicNoise2D(seed + 53, 96);

  // Base terracotta #b86b49 -> (184, 107, 73)
  const baseR = 184;
  const baseG = 107;
  const baseB = 73;

  // Pre-compute irregular throwing ring profile along v so rings feel hand-thrown, not digital
  const ringProfile = new Float32Array(TEX_SIZE);
  const ringTint = new Float32Array(TEX_SIZE);
  for (let y = 0; y < TEX_SIZE; y++) {
    const v = y / TEX_SIZE;
    const coarse = Math.sin(v * Math.PI * 2 * 26) * 0.42;
    const medium = Math.sin(v * Math.PI * 2 * 58 + 1.3) * 0.34;
    const fine = Math.sin(v * Math.PI * 2 * 118 + 2.7) * 0.24;
    const jitter = (rand() - 0.5) * 0.16;
    ringProfile[y] = coarse + medium + fine + jitter;
    ringTint[y] = Math.sin(v * Math.PI * 2 * 14 + 0.5) * 0.5 + (rand() - 0.5) * 0.25;
  }

  // Diagonal notched band centered around v in [0.30, 0.45] (maps cleanly onto lid belly & base side)
  // Note: Canvas y = 0 is top (v = 1 in Three.js with flipY=true), so v = 1 - y / TEX_SIZE
  const notchCount = 36; // Integer so diagonal notches tile seamlessly at u = 0 / u = 1
  const bandMinV = 0.28;
  const bandMaxV = 0.42;
  const bandMidV = (bandMinV + bandMaxV) * 0.5;
  const bandHalfH = (bandMaxV - bandMinV) * 0.5;

  for (let y = 0; y < TEX_SIZE; y++) {
    const v = 1.0 - y / (TEX_SIZE - 1);
    const ringVal = ringProfile[y];
    const tintVal = ringTint[y];

    // Kiln firing gradient: subtly deeper roasted terracotta near bottom foot & top finial
    const kilnWarmth = Math.sin(v * Math.PI) * 10 - 4;

    // Band border grooves framing the diagonal notched strip
    const distLowerBorder = Math.abs(v - bandMinV);
    const distUpperBorder = Math.abs(v - bandMaxV);
    const borderGroove =
      Math.exp(-Math.pow(distLowerBorder / 0.0075, 2)) +
      Math.exp(-Math.pow(distUpperBorder / 0.0075, 2));

    // Soft mask for inside the notched decorative band
    const distBand = Math.abs(v - bandMidV);
    const insideBand = clamp(1.0 - Math.max(0, distBand - (bandHalfH - 0.012)) / 0.012, 0, 1);

    for (let x = 0; x < TEX_SIZE; x++) {
      const u = x / TEX_SIZE;
      const idx = (y * TEX_SIZE + x) * 4;

      const nLow = lowNoise(u, v) - 0.5;
      const nMid = midNoise(u, v) - 0.5;
      const nFine = fineNoise(u, v) - 0.5;

      // Subtle hand-wobble in horizontal throwing rings
      const wobble = Math.sin(u * Math.PI * 2 * 3 + v * 12.0) * 0.0025;
      const wIdx = clamp(Math.round(((1 - (v + wobble)) * (TEX_SIZE - 1))), 0, TEX_SIZE - 1);
      const localRing = ringProfile[wIdx];

      // Carved diagonal notches (45-degree slanted chisel marks) inside the decorative band
      let notchCarve = 0;
      let notchLip = 0;
      if (insideBand > 0.001) {
        const slantPhase = (u * notchCount + (v - bandMinV) * notchCount * 0.62) % 1;
        const frac = slantPhase < 0 ? slantPhase + 1 : slantPhase;
        // Sharp V-chisel gouge around frac = 0.5 with raised displaced clay lips at edges
        const dFromNotch = Math.abs(frac - 0.5);
        const gouge = Math.exp(-Math.pow(dFromNotch / 0.14, 2));
        const lip =
          Math.exp(-Math.pow((dFromNotch - 0.21) / 0.08, 2)) * 0.55;
        notchCarve = gouge * insideBand;
        notchLip = lip * insideBand;
      }

      // Fine mineral grog specks (occasional tiny dark iron flecks & warm sand grains)
      const speckRaw = fineNoise(u * 2.3 + 0.17, v * 2.3 + 0.41);
      const darkSpeck = speckRaw > 0.93 ? -(speckRaw - 0.93) * 260 : 0;
      const lightSpeck = speckRaw < 0.05 ? (0.05 - speckRaw) * 190 : 0;

      // Combine albedo perturbations (keeps average centered right on #b86b49)
      const grooveDarken = (borderGroove * 26 + notchCarve * 34) - notchLip * 12;
      const ringShade = localRing * 8.5 + tintVal * 4.0;
      const mottle = nLow * 18 + nMid * 10 + nFine * 6;

      const r = clamp(Math.round(baseR + mottle + ringShade + kilnWarmth - grooveDarken + darkSpeck + lightSpeck), 0, 255);
      const g = clamp(Math.round(baseG + mottle * 0.72 + ringShade * 0.72 + kilnWarmth * 0.65 - grooveDarken * 0.85 + darkSpeck * 0.85 + lightSpeck * 0.85), 0, 255);
      const b = clamp(Math.round(baseB + mottle * 0.55 + ringShade * 0.52 + kilnWarmth * 0.42 - grooveDarken * 0.72 + darkSpeck * 0.72 + lightSpeck * 0.65), 0, 255);

      aData[idx] = r;
      aData[idx + 1] = g;
      aData[idx + 2] = b;
      aData[idx + 3] = 255;

      // Height / Bump value: mid-gray 138 base + throwing rings + strong diagonal carved notches + clay grit
      const heightVal =
        138 +
        localRing * 28 +
        ringVal * 6 +
        nMid * 14 +
        nFine * 18 -
        borderGroove * 58 -
        notchCarve * 78 +
        notchLip * 26 +
        darkSpeck * 0.25;
      const bByte = clamp(Math.round(heightVal), 0, 255);
      bData[idx] = bByte;
      bData[idx + 1] = bByte;
      bData[idx + 2] = bByte;
      bData[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  return {
    albedo: finalizeTexture(albedoCanvas, true, 1, 1),
    bump: finalizeTexture(bumpCanvas, false, 1, 1),
  };
}

/**
 * 2. Cedar Butcher-Block Board Albedo (#b9834e to #8c582e) + BumpMap (512x512).
 *    - 8 laminated Moroccan cedar staves with warm honey-to-walnut tonal range.
 *    - Fine longitudinal wood grain fibers, growth ring cathedral waves, subtle knots.
 *    - Deep chamfered / beveled plank seams in both albedo and bumpMap.
 */
export function createCedarButcherBlockTextures(seed = 204833): ProceduralTexturePair {
  const { canvas: albedoCanvas, ctx: aCtx } = createCanvas(TEX_SIZE);
  const { canvas: bumpCanvas, ctx: bCtx } = createCanvas(TEX_SIZE);

  const aImg = aCtx.createImageData(TEX_SIZE, TEX_SIZE);
  const bImg = bCtx.createImageData(TEX_SIZE, TEX_SIZE);
  const aData = aImg.data;
  const bData = bImg.data;

  const rand = mulberry32(seed ^ 0x3b8c29d1);
  const grainNoise = makePeriodicNoise2D(seed + 7, 16);
  const poreNoise = makePeriodicNoise2D(seed + 41, 64);

  // Palette endpoints: #b9834e (185, 131, 78) to #8c582e (140, 88, 46)
  const lightCedar = [185, 131, 78] as const;
  const darkCedar = [140, 88, 46] as const;

  const plankCount = 8;
  const plankMix = new Float32Array(plankCount);
  const plankPhase = new Float32Array(plankCount);
  const plankFreq = new Float32Array(plankCount);
  const plankButtU = new Float32Array(plankCount);
  for (let p = 0; p < plankCount; p++) {
    // Deliberate alternating light/dark butcher-block stave rhythm
    const baseTone = p % 2 === 0 ? 0.16 + rand() * 0.28 : 0.56 + rand() * 0.36;
    plankMix[p] = clamp(baseTone, 0, 1);
    plankPhase[p] = rand() * Math.PI * 2;
    plankFreq[p] = 14 + rand() * 14;
    // Staggered end-joint seam per stave (classic butcher block)
    plankButtU[p] = ((p * 0.37 + 0.19 + (rand() - 0.5) * 0.1) % 1 + 1) % 1;
  }

  for (let y = 0; y < TEX_SIZE; y++) {
    const v = y / TEX_SIZE;
    const plankFloat = v * plankCount;
    const pIdx = Math.min(plankCount - 1, Math.floor(plankFloat));
    const localV = plankFloat - pIdx; // [0..1) within stave

    // Distance to nearest horizontal plank seam
    const distSeam = Math.min(localV, 1 - localV);
    // Beveled V-groove seam: deep center (< 0.028), angled bevel shoulder (0.028..0.085)
    const seamGroove = distSeam < 0.03 ? 1.0 - distSeam / 0.03 : 0.0;
    const bevelRamp = clamp((distSeam - 0.03) / 0.065, 0, 1);
    const bevelProfile = bevelRamp * bevelRamp * (3 - 2 * bevelRamp);
    const bevelHighlight =
      distSeam >= 0.03 && distSeam <= 0.11
        ? Math.sin(((distSeam - 0.03) / 0.08) * Math.PI) * 0.35
        : 0;

    const pMix = plankMix[pIdx];
    const pPhase = plankPhase[pIdx];
    const pFreq = plankFreq[pIdx];
    const buttU = plankButtU[pIdx];

    const plankR = lightCedar[0] + (darkCedar[0] - lightCedar[0]) * pMix;
    const plankG = lightCedar[1] + (darkCedar[1] - lightCedar[1]) * pMix;
    const plankB = lightCedar[2] + (darkCedar[2] - lightCedar[2]) * pMix;

    for (let x = 0; x < TEX_SIZE; x++) {
      const u = x / TEX_SIZE;
      const idx = (y * TEX_SIZE + x) * 4;

      // Staggered cross-joint seam on each stave
      const rawButtDist = Math.abs(u - buttU);
      const buttDist = Math.min(rawButtDist, 1 - rawButtDist);
      const buttGroove = buttDist < 0.0055 ? 1.0 - buttDist / 0.0055 : 0.0;
      const buttToneShift = u > buttU ? 0.08 : -0.06;

      // Longitudinal cedar grain + subtle cathedral growth rings
      const warp = (grainNoise(u * 0.8 + pIdx * 0.31, localV * 0.45 + pIdx * 0.17) - 0.5) * 0.55;
      const ringSignal = Math.sin((localV * pFreq + warp * 5.2 + u * 2.2 + pPhase) * Math.PI);
      const lateWood = Math.pow(0.5 + 0.5 * ringSignal, 2.2); // crisp cedar growth lines
      const fiberStreak = (poreNoise(u * 1.6, v * 14.0 + pIdx * 0.23) - 0.5) * 2.0;

      // Subtle knife-cut wear marks across the middle of the cutting board
      const centerWeight = Math.exp(-Math.pow((u - 0.5) / 0.34, 2) - Math.pow((v - 0.5) / 0.32, 2));
      const microScratch =
        centerWeight *
        Math.max(0, Math.sin(u * 95 + v * 38) * Math.sin(u * 41 - v * 72) - 0.86) *
        2.5;

      const totalGroove = clamp(Math.max(seamGroove, buttGroove * 0.8), 0, 1);
      const grainDelta = (lateWood - 0.45) * -26 + fiberStreak * 7 + buttToneShift * 24;
      const seamDarken = totalGroove * 56 + (1 - bevelProfile) * 16;

      const r = clamp(Math.round(plankR + grainDelta - seamDarken + bevelHighlight * 10), 0, 255);
      const g = clamp(Math.round(plankG + grainDelta * 0.78 - seamDarken * 0.84 + bevelHighlight * 8), 0, 255);
      const b = clamp(Math.round(plankB + grainDelta * 0.56 - seamDarken * 0.68 + bevelHighlight * 5), 0, 255);

      aData[idx] = r;
      aData[idx + 1] = g;
      aData[idx + 2] = b;
      aData[idx + 3] = 255;

      // Bump height: flat oiled plank top ~192, beveled shoulders sloping into deep dark seam ~28
      const plankHeight = 128 + bevelProfile * 68;
      const bumpHeight =
        plankHeight -
        totalGroove * 102 +
        (lateWood - 0.5) * 10 +
        fiberStreak * 9 -
        microScratch * 14;
      const bByte = clamp(Math.round(bumpHeight), 0, 255);
      bData[idx] = bByte;
      bData[idx + 1] = bByte;
      bData[idx + 2] = bByte;
      bData[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  return {
    albedo: finalizeTexture(albedoCanvas, true, 1, 1),
    bump: finalizeTexture(bumpCanvas, false, 1, 1),
  };
}

/**
 * 3. Blue-and-Ochre Moroccan Zellige Geometric Tile Pattern (512x512).
 *    - Classic Fez geometric star-and-cross zellige mosaic (2x2 seamless repeat).
 *    - Hand-cut cobalt/Fez blue, warm saffron ochre, deep indigo accents, antique cream spacers.
 *    - Individual tessera tonal glaze jitter + recessed lime grout lines in bumpMap.
 */
export function createZelligeTileTextures(seed = 309127): ProceduralTexturePair {
  const { canvas: albedoCanvas, ctx: aCtx } = createCanvas(TEX_SIZE);
  const { canvas: bumpCanvas, ctx: bCtx } = createCanvas(TEX_SIZE);
  const rand = mulberry32(seed ^ 0x6a09e667);

  // Fill recessed warm-gray lime mortar grout background
  aCtx.fillStyle = '#c8bfb0';
  aCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  bCtx.fillStyle = '#2a2a2a';
  bCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  // Helper to jitter a hex color slightly for authentic hand-cut zellige kiln variation
  const jitterColor = (r: number, g: number, b: number, spread = 14): string => {
    const dr = (rand() - 0.5) * spread * 2;
    const dg = (rand() - 0.5) * spread * 1.6;
    const db = (rand() - 0.5) * spread * 2;
    return `rgb(${clamp(Math.round(r + dr), 0, 255)}, ${clamp(Math.round(g + dg), 0, 255)}, ${clamp(Math.round(b + db), 0, 255)})`;
  };

  // Draw one glazed hand-cut tessera onto both albedo and bump canvases
  const drawTessera = (
    pts: Array<[number, number]>,
    baseRgb: readonly [number, number, number],
    spread = 14
  ): void => {
    // Compute centroid for subtle hand-glazed specular pillow gradient
    let cx = 0;
    let cy = 0;
    for (const [px, py] of pts) {
      cx += px;
      cy += py;
    }
    cx /= pts.length;
    cy /= pts.length;

    const fillPath = (ctx: CanvasRenderingContext2D) => {
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(pts[i][0], pts[i][1]);
      }
      ctx.closePath();
    };

    // Albedo fill with subtle glaze sheen gradient
    fillPath(aCtx);
    const colA = jitterColor(baseRgb[0], baseRgb[1], baseRgb[2], spread);
    const colB = jitterColor(baseRgb[0] - 14, baseRgb[1] - 12, baseRgb[2] - 10, spread * 0.6);
    const grad = aCtx.createLinearGradient(cx - 26, cy - 26, cx + 26, cy + 26);
    grad.addColorStop(0, colA);
    grad.addColorStop(1, colB);
    aCtx.fillStyle = grad;
    aCtx.fill();
    aCtx.lineWidth = 2.6;
    aCtx.strokeStyle = '#bfb4a2';
    aCtx.stroke();

    // Bump fill: raised glazed tile with slight per-tile hand-set tilt variation
    const tileBase = Math.round(175 + (rand() - 0.5) * 32);
    const tileTilt = Math.round(tileBase + (rand() - 0.5) * 28);
    fillPath(bCtx);
    const bGrad = bCtx.createLinearGradient(cx - 24, cy - 24, cx + 24, cy + 24);
    bGrad.addColorStop(0, `rgb(${clamp(tileBase + 18, 80, 248)},${clamp(tileBase + 18, 80, 248)},${clamp(tileBase + 18, 80, 248)})`);
    bGrad.addColorStop(1, `rgb(${clamp(tileTilt - 14, 70, 238)},${clamp(tileTilt - 14, 70, 238)},${clamp(tileTilt - 14, 70, 238)})`);
    bCtx.fillStyle = bGrad;
    bCtx.fill();
    bCtx.lineWidth = 3.2;
    bCtx.strokeStyle = '#242424';
    bCtx.stroke();
  };

  // Authentic Fez zellige palette (rich cobalt & warm saffron ochre so tiles hold jewel depth under bokeh)
  const cobaltBlue = [22, 72, 124] as const;      // Deep Fez blue
  const royalBlue = [36, 102, 158] as const;      // Cerulean glazed blue
  const deepIndigo = [14, 44, 82] as const;       // Star core indigo
  const saffronOchre = [204, 134, 42] as const;   // Warm Moroccan ochre
  const honeyOchre = [176, 106, 28] as const;     // Burnished amber ochre
  const boneCream = [222, 209, 184] as const;     // Hand-glazed antique cream

  // 2x2 repeating geometric star-and-cross lattice (each cell = 256x256 px)
  const cells = 2;
  const cell = TEX_SIZE / cells; // 256

  const drawStarCell = (ox: number, oy: number) => {
    const half = cell * 0.5;
    const cx = ox + half;
    const cy = oy + half;

    // 1. Background cream octagonal field panels around the central star
    const rField = half * 0.96;
    for (let k = 0; k < 8; k++) {
      const a0 = (k * Math.PI) / 4 - Math.PI / 8;
      const a1 = a0 + Math.PI / 4;
      const rIn = half * 0.48;
      const rOut = rField;
      drawTessera(
        [
          [cx + Math.cos(a0) * rIn, cy + Math.sin(a0) * rIn],
          [cx + Math.cos(a0) * rOut, cy + Math.sin(a0) * rOut],
          [cx + Math.cos(a1) * rOut, cy + Math.sin(a1) * rOut],
          [cx + Math.cos(a1) * rIn, cy + Math.sin(a1) * rIn],
        ],
        k % 2 === 0 ? boneCream : [228, 214, 188],
        10
      );
    }

    // 2. Interlocking ochre & cobalt petal lozenges radiating from the 8 star points
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4;
      const r0 = half * 0.34;
      const rMid = half * 0.62;
      const rTip = half * 0.90;
      const dA = 0.21;
      const isCardinal = k % 2 === 0;
      drawTessera(
        [
          [cx + Math.cos(a) * r0, cy + Math.sin(a) * r0],
          [cx + Math.cos(a - dA) * rMid, cy + Math.sin(a - dA) * rMid],
          [cx + Math.cos(a) * rTip, cy + Math.sin(a) * rTip],
          [cx + Math.cos(a + dA) * rMid, cy + Math.sin(a + dA) * rMid],
        ],
        isCardinal ? saffronOchre : cobaltBlue,
        15
      );
    }

    // 3. Secondary cobalt & ochre kite accents tucked between petals
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4 + Math.PI / 8;
      const r0 = half * 0.50;
      const rMid = half * 0.72;
      const rTip = half * 0.94;
      const dA = 0.14;
      drawTessera(
        [
          [cx + Math.cos(a) * r0, cy + Math.sin(a) * r0],
          [cx + Math.cos(a - dA) * rMid, cy + Math.sin(a - dA) * rMid],
          [cx + Math.cos(a) * rTip, cy + Math.sin(a) * rTip],
          [cx + Math.cos(a + dA) * rMid, cy + Math.sin(a + dA) * rMid],
        ],
        k % 2 === 0 ? royalBlue : honeyOchre,
        14
      );
    }

    // 4. Central 8-pointed Moroccan Khatam star (cobalt ring + ochre inner rosette + deep indigo heart)
    const outerStarPts: Array<[number, number]> = [];
    for (let i = 0; i < 16; i++) {
      const a = (i * Math.PI) / 8;
      const r = i % 2 === 0 ? half * 0.44 : half * 0.28;
      outerStarPts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
    }
    drawTessera(outerStarPts, cobaltBlue, 12);

    const innerStarPts: Array<[number, number]> = [];
    for (let i = 0; i < 16; i++) {
      const a = (i * Math.PI) / 8 + Math.PI / 8;
      const r = i % 2 === 0 ? half * 0.25 : half * 0.16;
      innerStarPts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
    }
    drawTessera(innerStarPts, saffronOchre, 10);

    const coreOctPts: Array<[number, number]> = [];
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4 + Math.PI / 8;
      const r = half * 0.11;
      coreOctPts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
    }
    drawTessera(coreOctPts, deepIndigo, 8);
  };

  // Draw main 2x2 star cells
  for (let row = 0; row < cells; row++) {
    for (let col = 0; col < cells; col++) {
      drawStarCell(col * cell, row * cell);
    }
  }

  // Draw interlocking cross-star junctions at cell corners (wrapping seamlessly across edges)
  const drawCornerCross = (vx: number, vy: number) => {
    const rOuter = cell * 0.26;
    const rInner = cell * 0.12;
    const crossPts: Array<[number, number]> = [];
    for (let i = 0; i < 16; i++) {
      const a = (i * Math.PI) / 8;
      const r = i % 2 === 0 ? rOuter : rInner;
      crossPts.push([vx + Math.cos(a) * r, vy + Math.sin(a) * r]);
    }
    drawTessera(crossPts, deepIndigo, 12);

    const diamondPts: Array<[number, number]> = [
      [vx, vy - cell * 0.11],
      [vx + cell * 0.11, vy],
      [vx, vy + cell * 0.11],
      [vx - cell * 0.11, vy],
    ];
    drawTessera(diamondPts, saffronOchre, 10);
  };

  for (let row = 0; row <= cells; row++) {
    for (let col = 0; col <= cells; col++) {
      drawCornerCross(col * cell, row * cell);
    }
  }

  // Subtle glaze craquelure & artisanal specular micro-variation
  aCtx.strokeStyle = 'rgba(255, 248, 232, 0.08)';
  aCtx.lineWidth = 1;
  for (let i = 0; i < 90; i++) {
    const sx = rand() * TEX_SIZE;
    const sy = rand() * TEX_SIZE;
    aCtx.beginPath();
    aCtx.moveTo(sx, sy);
    aCtx.lineTo(sx + (rand() - 0.5) * 44, sy + (rand() - 0.5) * 44);
    aCtx.stroke();
  }

  return {
    albedo: finalizeTexture(albedoCanvas, true, 1, 1),
    bump: finalizeTexture(bumpCanvas, false, 1, 1),
  };
}

/**
 * 4. Supporting 512x512 Procedural Textures for Midground Pots & Tadelakt Countertop.
 *    (100% code-only CanvasTextures so every prop has tactile miniature finish.)
 */
export function createHammeredCopperTextures(seed = 412991): ProceduralTexturePair {
  const { canvas: albedoCanvas, ctx: aCtx } = createCanvas(TEX_SIZE);
  const { canvas: bumpCanvas, ctx: bCtx } = createCanvas(TEX_SIZE);
  const rand = mulberry32(seed ^ 0x9e3779b9);

  aCtx.fillStyle = '#bd7044';
  aCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  bCtx.fillStyle = '#909090';
  bCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  // Hand-hammered circular planishing dimples wrapped seamlessly across edges
  for (let i = 0; i < 380; i++) {
    const cx = rand() * TEX_SIZE;
    const cy = rand() * TEX_SIZE;
    const rad = 10 + rand() * 14;
    const shade = Math.round((rand() - 0.5) * 24);

    for (const ox of [-TEX_SIZE, 0, TEX_SIZE]) {
      for (const oy of [-TEX_SIZE, 0, TEX_SIZE]) {
        const px = cx + ox;
        const py = cy + oy;
        if (px + rad < 0 || px - rad > TEX_SIZE || py + rad < 0 || py - rad > TEX_SIZE) continue;

        const aGrad = aCtx.createRadialGradient(px - rad * 0.2, py - rad * 0.2, 1, px, py, rad);
        aGrad.addColorStop(0, `rgb(${clamp(212 + shade, 150, 240)}, ${clamp(132 + shade, 85, 175)}, ${clamp(84 + shade, 50, 125)})`);
        aGrad.addColorStop(0.75, `rgb(${clamp(178 + shade, 120, 210)}, ${clamp(104 + shade, 65, 140)}, ${clamp(62 + shade, 35, 95)})`);
        aGrad.addColorStop(1, 'rgba(165, 92, 52, 0)');
        aCtx.fillStyle = aGrad;
        aCtx.beginPath();
        aCtx.arc(px, py, rad, 0, Math.PI * 2);
        aCtx.fill();

        const bGrad = bCtx.createRadialGradient(px, py, 1, px, py, rad);
        bGrad.addColorStop(0, 'rgba(72, 72, 72, 0.85)');
        bGrad.addColorStop(0.7, 'rgba(182, 182, 182, 0.7)');
        bGrad.addColorStop(1, 'rgba(144, 144, 144, 0)');
        bCtx.fillStyle = bGrad;
        bCtx.beginPath();
        bCtx.arc(px, py, rad, 0, Math.PI * 2);
        bCtx.fill();
      }
    }
  }

  return {
    albedo: finalizeTexture(albedoCanvas, true, 2, 1),
    bump: finalizeTexture(bumpCanvas, false, 2, 1),
  };
}

export function createFezCeramicPotTextures(seed = 519283): ProceduralTexturePair {
  const { canvas: albedoCanvas, ctx: aCtx } = createCanvas(TEX_SIZE);
  const { canvas: bumpCanvas, ctx: bCtx } = createCanvas(TEX_SIZE);
  const rand = mulberry32(seed ^ 0x85ebca6b);

  // Cream slip base glaze
  aCtx.fillStyle = '#e2d4bc';
  aCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  bCtx.fillStyle = '#8a8a8a';
  bCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  // Hand-painted Fez cobalt & saffron bands
  const bands: Array<[number, number, string]> = [
    [0.0, 0.24, '#1f4e79'],
    [0.24, 0.27, '#d08b32'],
    [0.42, 0.45, '#1f4e79'],
    [0.64, 0.68, '#d08b32'],
    [0.72, 0.84, '#245d8f'],
    [0.88, 1.0, '#193d60'],
  ];
  for (const [v0, v1, col] of bands) {
    aCtx.fillStyle = col;
    aCtx.fillRect(0, Math.round(v0 * TEX_SIZE), TEX_SIZE, Math.round((v1 - v0) * TEX_SIZE));
  }

  // Painted geometric scallop motif around center cream band
  const scallops = 16;
  const step = TEX_SIZE / scallops;
  aCtx.strokeStyle = '#1e507c';
  aCtx.lineWidth = 5;
  for (let i = 0; i < scallops; i++) {
    const cx = (i + 0.5) * step;
    aCtx.beginPath();
    aCtx.arc(cx, TEX_SIZE * 0.54, step * 0.42, 0, Math.PI * 2);
    aCtx.stroke();
    aCtx.fillStyle = '#d38f34';
    aCtx.beginPath();
    aCtx.arc(cx, TEX_SIZE * 0.54, step * 0.16, 0, Math.PI * 2);
    aCtx.fill();
  }

  // Subtle wheel-turned horizontal ripples in bump
  for (let y = 0; y < TEX_SIZE; y++) {
    const v = y / TEX_SIZE;
    const ripple = Math.round(132 + Math.sin(v * Math.PI * 2 * 36) * 14 + (rand() - 0.5) * 6);
    bCtx.fillStyle = `rgb(${ripple},${ripple},${ripple})`;
    bCtx.fillRect(0, y, TEX_SIZE, 1);
  }

  return {
    albedo: finalizeTexture(albedoCanvas, true, 1, 1),
    bump: finalizeTexture(bumpCanvas, false, 1, 1),
  };
}

export function createTadelaktCounterTextures(seed = 618447): ProceduralTexturePair {
  const { canvas: albedoCanvas, ctx: aCtx } = createCanvas(TEX_SIZE);
  const { canvas: bumpCanvas, ctx: bCtx } = createCanvas(TEX_SIZE);

  const aImg = aCtx.createImageData(TEX_SIZE, TEX_SIZE);
  const bImg = bCtx.createImageData(TEX_SIZE, TEX_SIZE);
  const aData = aImg.data;
  const bData = bImg.data;

  const low = makePeriodicNoise2D(seed + 3, 6);
  const mid = makePeriodicNoise2D(seed + 19, 20);
  const fine = makePeriodicNoise2D(seed + 47, 72);

  // Warm Moroccan limestone / tadelakt plaster countertop (#a89278)
  for (let y = 0; y < TEX_SIZE; y++) {
    const v = y / TEX_SIZE;
    for (let x = 0; x < TEX_SIZE; x++) {
      const u = x / TEX_SIZE;
      const idx = (y * TEX_SIZE + x) * 4;
      const n0 = low(u, v) - 0.5;
      const n1 = mid(u, v) - 0.5;
      const n2 = fine(u, v) - 0.5;
      const trowel = Math.sin((u * 3.0 + n0 * 1.4) * Math.PI * 2) * 6;
      const delta = n0 * 28 + n1 * 15 + n2 * 9 + trowel;

      aData[idx] = clamp(Math.round(166 + delta), 0, 255);
      aData[idx + 1] = clamp(Math.round(147 + delta * 0.90), 0, 255);
      aData[idx + 2] = clamp(Math.round(124 + delta * 0.80), 0, 255);
      aData[idx + 3] = 255;

      const bByte = clamp(Math.round(128 + n1 * 32 + n2 * 28 + trowel * 1.8), 0, 255);
      bData[idx] = bByte;
      bData[idx + 1] = bByte;
      bData[idx + 2] = bByte;
      bData[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  return {
    albedo: finalizeTexture(albedoCanvas, true, 3, 2),
    bump: finalizeTexture(bumpCanvas, false, 3, 2),
  };
}
