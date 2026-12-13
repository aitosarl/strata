#!/usr/bin/env node
/**
 * Step 4: Plain Node.js (zero Python) generator for a tileable 128^3 4-channel
 * volumetric 3D noise asset (`public/assets/volumetrics/noise_128_rgba.bin`).
 *
 * Techniques studied from MIT-licensed crossps/tornado-3js (see THIRD-PARTY-NOTICES).
 *
 * Output layout: raw unsigned 8-bit RGBA voxels (128 * 128 * 128 * 4 = 8,388,608 bytes),
 * strictly periodic (tileable) along X, Y, and Z axes, 100% deterministic from seed:
 *   R = Base shape   (tileable Perlin-Worley macro cloud/plume envelope)
 *   G = Erosion      (tileable multi-octave Worley cellular erosion mask)
 *   B = Fine detail  (tileable high-frequency Perlin + Worley micro-detail)
 *   A = Swirl        (tileable domain-warped rotational turbulence mask)
 */

import fs from 'node:fs';
import path from 'node:path';

const SIZE = 128;
const SEED = 19690720;
const OUT_DIR = path.join(process.cwd(), 'public', 'assets', 'volumetrics');
const OUT_BIN = path.join(OUT_DIR, 'noise_128_rgba.bin');
const OUT_META = path.join(OUT_DIR, 'noise_128_rgba.json');

// Deterministic Mulberry32 PRNG (zero Math.random)
function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 12 canonical 3D Perlin gradient directions
const GRADS = new Float32Array([
   1,  1,  0,  -1,  1,  0,   1, -1,  0,  -1, -1,  0,
   1,  0,  1,  -1,  0,  1,   1,  0, -1,  -1,  0, -1,
   0,  1,  1,   0, -1,  1,   0,  1, -1,   0, -1, -1,
]);

function fade(t) {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

/** Builds a periodic gradient index lattice of size `period^3` (power of 2). */
function makePeriodicPerlinGrid(period, rng) {
  const count = period * period * period;
  const idx = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    idx[i] = Math.floor(rng() * 12) * 3;
  }
  return { period, mask: period - 1, idx };
}

function samplePeriodicPerlin(grid, u, v, w) {
  const { period, mask, idx } = grid;
  const px = u * period;
  const py = v * period;
  const pz = w * period;

  const x0 = Math.floor(px);
  const y0 = Math.floor(py);
  const z0 = Math.floor(pz);
  const fx = px - x0;
  const fy = py - y0;
  const fz = pz - z0;

  const ux = fade(fx);
  const uy = fade(fy);
  const uz = fade(fz);

  const ix0 = x0 & mask;
  const iy0 = y0 & mask;
  const iz0 = z0 & mask;
  const ix1 = (x0 + 1) & mask;
  const iy1 = (y0 + 1) & mask;
  const iz1 = (z0 + 1) & mask;

  const p2 = period * period;

  const dotG = (ix, iy, iz, dx, dy, dz) => {
    const g = idx[iz * p2 + iy * period + ix];
    return GRADS[g] * dx + GRADS[g + 1] * dy + GRADS[g + 2] * dz;
  };

  const n000 = dotG(ix0, iy0, iz0, fx,     fy,     fz);
  const n100 = dotG(ix1, iy0, iz0, fx - 1, fy,     fz);
  const n010 = dotG(ix0, iy1, iz0, fx,     fy - 1, fz);
  const n110 = dotG(ix1, iy1, iz0, fx - 1, fy - 1, fz);
  const n001 = dotG(ix0, iy0, iz1, fx,     fy,     fz - 1);
  const n101 = dotG(ix1, iy0, iz1, fx - 1, fy,     fz - 1);
  const n011 = dotG(ix0, iy1, iz1, fx,     fy - 1, fz - 1);
  const n111 = dotG(ix1, iy1, iz1, fx - 1, fy - 1, fz - 1);

  const nx00 = n000 + (n100 - n000) * ux;
  const nx10 = n010 + (n110 - n010) * ux;
  const nx01 = n001 + (n101 - n001) * ux;
  const nx11 = n011 + (n111 - n011) * ux;

  const nxy0 = nx00 + (nx10 - nx00) * uy;
  const nxy1 = nx01 + (nx11 - nx01) * uy;

  // Map [-0.85..+0.85] smoothly to [0..1]
  return Math.max(0, Math.min(1, (nxy0 + (nxy1 - nxy0) * uz) * 0.62 + 0.5));
}

/** Builds a periodic Worley feature-point lattice of size `cells^3` (power of 2). */
function makePeriodicWorleyGrid(cells, rng) {
  const count = cells * cells * cells;
  const pts = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    pts[i * 3] = rng();
    pts[i * 3 + 1] = rng();
    pts[i * 3 + 2] = rng();
  }
  return { cells, mask: cells - 1, pts };
}

/** Returns inverted billowy cellular Worley F1 in [0, 1] (1 at cell centers, 0 at cell walls). */
function samplePeriodicWorley(grid, u, v, w) {
  const { cells, mask, pts } = grid;
  const px = u * cells;
  const py = v * cells;
  const pz = w * cells;

  const cx = Math.floor(px);
  const cy = Math.floor(py);
  const cz = Math.floor(pz);
  const fx = px - cx;
  const fy = py - cy;
  const fz = pz - cz;

  const c2 = cells * cells;
  let minD2 = 9.0;

  for (let dz = -1; dz <= 1; dz++) {
    const iz = (cz + dz) & mask;
    const zBase = iz * c2;
    for (let dy = -1; dy <= 1; dy++) {
      const iy = (cy + dy) & mask;
      const yzBase = zBase + iy * cells;
      for (let dx = -1; dx <= 1; dx++) {
        const ix = (cx + dx) & mask;
        const idx = (yzBase + ix) * 3;
        const rx = dx + pts[idx] - fx;
        const ry = dy + pts[idx + 1] - fy;
        const rz = dz + pts[idx + 2] - fz;
        const d2 = rx * rx + ry * ry + rz * rz;
        if (d2 < minD2) minD2 = d2;
      }
    }
  }

  const d = Math.sqrt(minD2);
  return Math.max(0, Math.min(1, 1.0 - d * 1.05));
}

function main() {
  const t0 = performance.now();
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const rng = mulberry32(SEED);

  // Precompute periodic lattices (all power-of-2 periods => guaranteed exact 3-axis tileability)
  const perlin4 = makePeriodicPerlinGrid(4, rng);
  const perlin8 = makePeriodicPerlinGrid(8, rng);
  const perlin16 = makePeriodicPerlinGrid(16, rng);
  const perlinSwirlA = makePeriodicPerlinGrid(8, rng);
  const perlinSwirlB = makePeriodicPerlinGrid(8, rng);

  const worley4 = makePeriodicWorleyGrid(4, rng);
  const worley8 = makePeriodicWorleyGrid(8, rng);
  const worley16 = makePeriodicWorleyGrid(16, rng);

  const voxelCount = SIZE * SIZE * SIZE;
  const out = new Uint8Array(voxelCount * 4);

  const invSize = 1.0 / SIZE;
  const stats = [
    { name: 'R_baseShape', min: 255, max: 0, sum: 0 },
    { name: 'G_erosion', min: 255, max: 0, sum: 0 },
    { name: 'B_fineDetail', min: 255, max: 0, sum: 0 },
    { name: 'A_swirl', min: 255, max: 0, sum: 0 },
  ];

  let ptr = 0;
  for (let z = 0; z < SIZE; z++) {
    const w = z * invSize;
    for (let y = 0; y < SIZE; y++) {
      const v = y * invSize;
      for (let x = 0; x < SIZE; x++) {
        const u = x * invSize;

        // Shared periodic octaves
        const p4 = samplePeriodicPerlin(perlin4, u, v, w);
        const p8 = samplePeriodicPerlin(perlin8, u, v, w);
        const p16 = samplePeriodicPerlin(perlin16, u, v, w);

        const w4 = samplePeriodicWorley(worley4, u, v, w);
        const w8 = samplePeriodicWorley(worley8, u, v, w);
        const w16 = samplePeriodicWorley(worley16, u, v, w);

        // Channel R: Base shape (billowy Perlin-Worley macro shape)
        const perlinMacro = p4 * 0.65 + p8 * 0.35;
        const worleyMacro = w4 * 0.62 + w8 * 0.38;
        const baseShape = Math.max(0, Math.min(1, perlinMacro * 0.52 + worleyMacro * 0.48));

        // Channel G: Erosion mask (multi-octave Worley billows)
        const erosion = Math.max(0, Math.min(1, w8 * 0.64 + w16 * 0.36));

        // Channel B: Fine detail (high-frequency Perlin + Worley micro-detail)
        const fineDetail = Math.max(0, Math.min(1, p16 * 0.56 + w16 * 0.44));

        // Channel A: Swirl mask (domain-warped periodic rotational turbulence)
        const warpU = (u + (p4 - 0.5) * 0.14 + 1.0) % 1.0;
        const warpV = (v + (w4 - 0.5) * 0.14 + 1.0) % 1.0;
        const warpW = (w + (p8 - 0.5) * 0.14 + 1.0) % 1.0;
        const sA = samplePeriodicPerlin(perlinSwirlA, warpU, warpV, warpW);
        const sB = samplePeriodicPerlin(perlinSwirlB, (warpV + 0.37) % 1.0, (warpW + 0.19) % 1.0, (warpU + 0.61) % 1.0);
        const swirl = Math.max(0, Math.min(1, sA * 0.58 + sB * 0.42));

        const rByte = Math.round(baseShape * 255);
        const gByte = Math.round(erosion * 255);
        const bByte = Math.round(fineDetail * 255);
        const aByte = Math.round(swirl * 255);

        out[ptr] = rByte;
        out[ptr + 1] = gByte;
        out[ptr + 2] = bByte;
        out[ptr + 3] = aByte;
        ptr += 4;

        const vals = [rByte, gByte, bByte, aByte];
        for (let c = 0; c < 4; c++) {
          const val = vals[c];
          if (val < stats[c].min) stats[c].min = val;
          if (val > stats[c].max) stats[c].max = val;
          stats[c].sum += val;
        }
      }
    }
  }

  // Tileability check: compare adjacent wrap boundary delta vs interior neighbor delta
  let seamX = 0;
  let seamY = 0;
  let seamZ = 0;
  let interiorX = 0;
  const sliceStride = SIZE * SIZE * 4;
  const rowStride = SIZE * 4;
  for (let z = 0; z < SIZE; z++) {
    for (let y = 0; y < SIZE; y++) {
      const a0 = z * sliceStride + y * rowStride;
      const aLast = a0 + (SIZE - 1) * 4;
      const aNext = a0 + 4;
      seamX += Math.abs(out[a0] - out[aLast]);
      interiorX += Math.abs(out[a0] - out[aNext]);
    }
  }
  for (let z = 0; z < SIZE; z++) {
    for (let x = 0; x < SIZE; x++) {
      const a0 = z * sliceStride + x * 4;
      const aLast = z * sliceStride + (SIZE - 1) * rowStride + x * 4;
      seamY += Math.abs(out[a0] - out[aLast]);
    }
  }
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const a0 = y * rowStride + x * 4;
      const aLast = (SIZE - 1) * sliceStride + y * rowStride + x * 4;
      seamZ += Math.abs(out[a0] - out[aLast]);
    }
  }
  const facePixels = SIZE * SIZE;

  fs.writeFileSync(OUT_BIN, Buffer.from(out.buffer, out.byteOffset, out.byteLength));
  const elapsedMs = performance.now() - t0;

  const meta = {
    size: SIZE,
    channels: 4,
    format: 'RGBA8_UINT',
    byteLength: out.byteLength,
    seed: SEED,
    tileable: true,
    channelLayout: {
      R: 'base_shape (Perlin-Worley macro)',
      G: 'erosion (multi-octave Worley)',
      B: 'fine_detail (high-freq Perlin + Worley)',
      A: 'swirl (domain-warped rotational turbulence)',
    },
    stats: stats.map((s) => ({
      name: s.name,
      min: s.min,
      max: s.max,
      mean: Number((s.sum / voxelCount).toFixed(2)),
    })),
    tileabilityMeanBoundaryDelta: {
      interiorStepMean: Number((interiorX / facePixels).toFixed(2)),
      seamXMean: Number((seamX / facePixels).toFixed(2)),
      seamYMean: Number((seamY / facePixels).toFixed(2)),
      seamZMean: Number((seamZ / facePixels).toFixed(2)),
    },
    elapsedMs: Number(elapsedMs.toFixed(1)),
  };

  fs.writeFileSync(OUT_META, JSON.stringify(meta, null, 2));
  console.log(JSON.stringify({ ok: true, output: OUT_BIN, meta }, null, 2));
}

main();
