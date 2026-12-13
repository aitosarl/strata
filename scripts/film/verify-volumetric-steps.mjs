#!/usr/bin/env node
/**
 * Deterministic step-by-step verification harness for strata-native volumetric upgrades.
 * Uses Playwright WebGL2 Chromium against `http://127.0.0.1:3000/film.html`.
 *
 * Usage:
 *   node scripts/film/verify-volumetric-steps.mjs --step baseline
 *   node scripts/film/verify-volumetric-steps.mjs --step 1
 *   ...
 *   node scripts/film/verify-volumetric-steps.mjs --step 8
 *   node scripts/film/verify-volumetric-steps.mjs --step benchmark
 */

import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import sharp from 'sharp';

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, 'test_outputs', 'volumetrics');
fs.mkdirSync(OUT_DIR, { recursive: true });

const CHROME_PATH =
  process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ||
  '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell';

const BASE_URL = process.env.FILM_BASE_URL || 'http://127.0.0.1:3000';

// Existing scene: Shot 0.9 from Segment 0 (Baikonur Pad 110 — N1-L3 Wide)
const EXISTING_SHOT_09 = {
  shotId: '0.9',
  title: 'Baikonur Pad 110 — Full-Height N1-L3 Held Wide in Haze',
  t0: 26.8,
  t1: 30.0,
  absorbSlack: true,
  depthPost: true,
  renderMode: 'scene3d',
  setId: 'set_b_pad_moon',
  setParams: {
    era: '1969',
    variant: 'baikonur_n1_wide',
    blindsState: 'predawn',
    props: ['n1_engine'],
  },
  camera: {
    posStart: [-6.4, 3.6, 22.8],
    posEnd: [-4.8, 4.2, 20.6],
    targetStart: [0.0, 7.0, 0.0],
    targetEnd: [0.0, 7.2, 0.0],
    fovStart: 44,
    fovEnd: 40,
    easing: 'easeIn',
    fStop: 4.5,
    focalLengthMm: 38,
  },
  transitionIn: { kind: 'dissolve', durationFrames: 4 },
  gradeWarmth: 0.06,
};

const TEST_TIME_T = 28.4;
const TEST_W = 640;
const TEST_H = 360;

function parseArgs() {
  const args = process.argv.slice(2);
  let step = 'baseline';
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--step' && args[i + 1]) {
      step = args[++i];
    }
  }
  return { step };
}

function getStepConfigs(step) {
  switch (step) {
    case '1':
      return {
        label: 'Step 1: Depth in Alpha (Eye-Space Distance Float RT)',
        offLook: { depthAlpha: false },
        onLook: { depthAlpha: true, depthAlphaDebug: true },
        extraCheckLook: { depthAlpha: true, depthAlphaDebug: false },
      };
    case '2':
      return {
        label: 'Step 2: Volumetric Layer Pass (Morning Mist + H-G Scattering + 5-Tap Sun Shadow)',
        offLook: { depthAlpha: false, volumetric: { enabled: false } },
        onLook: {
          depthAlpha: true,
          volumetric: {
            enabled: true,
            preset: 'morning_mist',
            maxSteps: 64,
            density: 0.24,
            color: '#9ec5d8',
            scattering: 0.62,
            heightFalloff: 0.14,
            baseHeight: 0.0,
            noiseScale: 0.18,
            windDirection: [1, 0, 0.25],
            windSpeed: 1.8,
            boundsMin: [-18, -0.5, -18],
            boundsMax: [18, 16, 18],
            useNoiseVolume: false,
          },
        },
        presets: ['underwater_silt', 'dry_dust', 'morning_mist', 'smoke'],
      };
    case '3':
      return {
        label: 'Step 3: Helical Wound Noise (Cylindrical Vortex Column)',
        offLook: {
          depthAlpha: false,
          volumetric: { enabled: false, helical: { enabled: false } },
        },
        onLook: {
          depthAlpha: true,
          volumetric: {
            enabled: true,
            preset: 'dry_dust',
            maxSteps: 64,
            density: 0.52,
            color: '#d9b583',
            scattering: 0.55,
            heightFalloff: 0.03,
            baseHeight: 0.0,
            noiseScale: 0.35,
            windDirection: [1, 0, 0.2],
            windSpeed: 1.6,
            boundsMin: [-14, 0, -14],
            boundsMax: [14, 16, 14],
            useNoiseVolume: false,
            helical: {
              enabled: true,
              center: [5.4, 0.0, 2.5],
              height: 15.0,
              waistRadius: 1.4,
              flareRadius: 4.8,
              waistHeightRatio: 0.24,
              spinSpeed: 1.65,
              twistPerMeter: 0.68,
              wallNoise: 0.38,
              spiralGrooves: 5.0,
            },
          },
        },
      };
    case '4':
      return {
        label: 'Step 4: Tileable 128^3 4-Channel 3D Noise Volume Asset',
        offLook: {
          depthAlpha: false,
          volumetric: { enabled: false, useNoiseVolume: false },
        },
        onLook: {
          depthAlpha: true,
          volumetric: {
            enabled: true,
            preset: 'smoke',
            maxSteps: 64,
            density: 0.48,
            color: '#c8bfa8',
            scattering: 0.52,
            heightFalloff: 0.05,
            baseHeight: 0.0,
            noiseScale: 0.24,
            windDirection: [1, 0.15, 0.2],
            windSpeed: 1.4,
            boundsMin: [-14, 0, -14],
            boundsMax: [14, 16, 14],
            useNoiseVolume: true,
            noiseVolumeUrl: '/assets/volumetrics/noise_128_rgba.bin',
            helical: {
              enabled: true,
              center: [5.0, 0.0, 2.2],
              height: 15.0,
              waistRadius: 1.5,
              flareRadius: 4.6,
              waistHeightRatio: 0.26,
              spinSpeed: 1.5,
              twistPerMeter: 0.62,
              wallNoise: 0.42,
              spiralGrooves: 4.0,
            },
          },
        },
      };
    case '5':
      return {
        label: 'Step 5: In-Volume God Rays (Geometry-Occluded Sun Shadow March)',
        offLook: {
          depthAlpha: false,
          volumetric: { enabled: false, godRays: { enabled: false } },
        },
        onLook: {
          depthAlpha: true,
          volumetric: {
            enabled: true,
            preset: 'morning_mist',
            maxSteps: 64,
            density: 0.19,
            color: '#88a8ba',
            scattering: 0.72,
            heightFalloff: 0.08,
            baseHeight: 0.0,
            noiseScale: 0.16,
            windDirection: [0.8, 0, 0.4],
            windSpeed: 1.1,
            boundsMin: [-18, 0, -18],
            boundsMax: [18, 17, 18],
            useNoiseVolume: true,
            noiseVolumeUrl: '/assets/volumetrics/noise_128_rgba.bin',
            godRays: {
              enabled: true,
              shaftStrength: 2.1,
              sunDirection: [0.42, 0.36, -0.83],
              sunColor: '#ffca78',
              decay: 0.85,
            },
          },
        },
      };
    case '6':
      return {
        label: 'Step 6: Halton Sub-Frame Accumulation (8x Motion Blur + AA)',
        offLook: {
          subFrameAccum: { enabled: false, samples: 1, shutterAngle: 180, fps: 24 },
        },
        onLook: {
          subFrameAccum: { enabled: true, samples: 8, shutterAngle: 180, fps: 24 },
        },
        // Dramatic fast-pan variant to make motion blur clearly legible in Step 6 visual test
        fastMotionCamera: {
          posStart: [-11.5, 3.4, 22.8],
          posEnd: [4.5, 4.8, 19.2],
          targetStart: [0.0, 7.0, 0.0],
          targetEnd: [0.0, 7.2, 0.0],
          fovStart: 44,
          fovEnd: 40,
          easing: 'linear',
          fStop: 5.6,
          focalLengthMm: 38,
        },
      };
    case '7':
      return {
        label: 'Step 7: Instanced Streak Particles (Depth-Alpha Occluded, >=1px Width)',
        offLook: {
          depthAlpha: false,
          streakParticles: { enabled: false },
        },
        onLook: {
          depthAlpha: true,
          streakParticles: {
            enabled: true,
            preset: 'rain',
            count: 1400,
            color: '#d8eeff',
            opacity: 0.72,
            streakLength: 0.14,
            minWidthPx: 1.25,
            boundsMin: [-14, 0, -10],
            boundsMax: [14, 16, 18],
            fallSpeed: -11.5,
            seed: 4242,
          },
        },
      };
    case '8':
      return {
        label: 'Step 8: One Unified Deterministic Wind Field (Volume + Particles + Foliage/Cloth)',
        offLook: {
          depthAlpha: false,
          wind: { enabled: false },
          volumetric: { enabled: false },
          streakParticles: { enabled: false },
        },
        onLook: {
          depthAlpha: true,
          wind: {
            enabled: true,
            direction: [0.94, 0.0, 0.34],
            speed: 7.5,
            turbulence: 0.45,
            heightGradient: 0.10,
            gustFreq: 0.35,
          },
          volumetric: {
            enabled: true,
            preset: 'dry_dust',
            maxSteps: 64,
            density: 0.22,
            color: '#cfa97a',
            scattering: 0.62,
            heightFalloff: 0.11,
            baseHeight: 0.0,
            noiseScale: 0.2,
            boundsMin: [-18, 0, -18],
            boundsMax: [18, 16, 18],
            useNoiseVolume: true,
            noiseVolumeUrl: '/assets/volumetrics/noise_128_rgba.bin',
            godRays: {
              enabled: true,
              shaftStrength: 1.4,
              sunDirection: [0.42, 0.36, -0.83],
              sunColor: '#ffcb80',
            },
          },
          streakParticles: {
            enabled: true,
            preset: 'blown_dust',
            count: 1200,
            color: '#f2d3a8',
            opacity: 0.78,
            streakLength: 0.13,
            minWidthPx: 1.2,
            boundsMin: [-14, 0.2, -10],
            boundsMax: [14, 14, 18],
            fallSpeed: -1.6,
            seed: 9001,
          },
        },
      };
    default:
      return null;
  }
}

async function computePixelDiff(bufA, bufB) {
  const a = await sharp(bufA).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const b = await sharp(bufB).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  if (a.info.width !== b.info.width || a.info.height !== b.info.height) {
    return { widthMatch: false, meanAbsDiff: 255, maxDiff: 255, diffPixelsPct: 100 };
  }
  const n = a.info.width * a.info.height;
  let sumAbs = 0;
  let maxDiff = 0;
  let diffPixels = 0;
  for (let i = 0; i < n; i++) {
    const idx = i * 4;
    const dr = Math.abs(a.data[idx] - b.data[idx]);
    const dg = Math.abs(a.data[idx + 1] - b.data[idx + 1]);
    const db = Math.abs(a.data[idx + 2] - b.data[idx + 2]);
    const m = Math.max(dr, dg, db);
    if (m > maxDiff) maxDiff = m;
    if (m > 0) diffPixels++;
    sumAbs += (dr + dg + db) / 3;
  }
  return {
    widthMatch: true,
    meanAbsDiff: Number((sumAbs / n).toFixed(4)),
    maxDiff,
    diffPixelsPct: Number(((diffPixels / n) * 100).toFixed(3)),
  };
}

async function composeComparisonPng(leftBuf, rightBuf, outPath, headerText, leftLabel, rightLabel) {
  const pad = 16;
  const headerH = 54;
  const labelH = 26;
  const totalW = TEST_W * 2 + pad * 3;
  const totalH = headerH + labelH + TEST_H + pad * 2;

  const esc = (s) =>
    String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  const svg = Buffer.from(`<svg width="${totalW}" height="${totalH}" xmlns="http://www.w3.org/2000/svg">
    <rect width="100%" height="100%" fill="#081014"/>
    <rect x="0" y="0" width="${totalW}" height="${headerH}" fill="#0f2127"/>
    <text x="${pad}" y="33" fill="#f2a700" font-family="monospace" font-size="16" font-weight="bold">${esc(headerText)}</text>
    <text x="${pad}" y="${headerH + 18}" fill="#9ab8bd" font-family="monospace" font-size="13">${esc(leftLabel)}</text>
    <text x="${pad * 2 + TEST_W}" y="${headerH + 18}" fill="#e6f0ef" font-family="monospace" font-size="13" font-weight="bold">${esc(rightLabel)}</text>
  </svg>`);

  await sharp(svg)
    .composite([
      { input: leftBuf, left: pad, top: headerH + labelH },
      { input: rightBuf, left: pad * 2 + TEST_W, top: headerH + labelH },
    ])
    .png()
    .toFile(outPath);
}

async function launchFilmPage(width = TEST_W, height = TEST_H) {
  const browser = await chromium.launch({
    headless: true,
    executablePath: CHROME_PATH,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist',
    ],
  });
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
  });

  await page.goto(`${BASE_URL}/film.html?width=${width}&height=${height}&texRes=1024`, {
    waitUntil: 'networkidle',
    timeout: 30000,
  });
  await page.waitForFunction(() => Boolean(window.__FILM__), { timeout: 15000 });
  await page.evaluate(async ({ w, h }) => {
    await window.__FILM__.init({ width: w, height: h, textureResolution: 1024, pixelRatio: 1 });
  }, { w: width, h: height });

  return { browser, page, errors };
}

async function renderShotPng(page, T, shot) {
  const t0 = performance.now();
  const report = await page.evaluate(async ({ t, s }) => {
    return await window.__FILM__.renderAt(t, s);
  }, { t: T, s: shot });
  const renderMs = performance.now() - t0;
  const pngBuf = await page.screenshot({ type: 'png' });
  return { pngBuf, report, renderMs };
}

async function runBenchmark270x480() {
  const W = 270;
  const H = 480;
  const combinedShot = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'config', 'look_examples', 'combined_test_270x480.json'), 'utf8')
  );
  const { browser, page, errors } = await launchFilmPage(W, H);
  try {
    const baseShot = { ...combinedShot, look: {} };
    const cases = [
      { id: '0_baseline', label: 'Baseline (All OFF)', look: {} },
      { id: '1_depth_alpha', label: '1. Depth in Alpha (float RT)', look: { depthAlpha: true } },
      {
        id: '2_volumetric_proc',
        label: '2. Volumetric Layer Pass (64 steps, procedural)',
        look: {
          depthAlpha: true,
          volumetric: {
            enabled: true,
            preset: 'morning_mist',
            maxSteps: 64,
            boundsMin: [-12, 0, -12],
            boundsMax: [12, 13, 10],
            useNoiseVolume: false,
          },
        },
      },
      {
        id: '3_helical',
        label: '3. Helical Wound Noise Column (64 steps)',
        look: {
          depthAlpha: true,
          volumetric: {
            ...combinedShot.look.volumetric,
            useNoiseVolume: false,
            godRays: { enabled: false },
          },
        },
      },
      {
        id: '4_noise_128',
        label: '4. 128^3 4-Ch Noise Volume Asset (64 steps)',
        look: {
          depthAlpha: true,
          volumetric: {
            enabled: true,
            preset: 'morning_mist',
            maxSteps: 64,
            boundsMin: [-12, 0, -12],
            boundsMax: [12, 13, 10],
            useNoiseVolume: true,
            noiseVolumeUrl: '/assets/volumetrics/noise_128_rgba.bin',
          },
        },
      },
      {
        id: '5_god_rays',
        label: '5. In-Volume God Rays (5-tap geom shadow)',
        look: {
          depthAlpha: true,
          volumetric: {
            enabled: true,
            preset: 'morning_mist',
            maxSteps: 64,
            boundsMin: [-12, 0, -12],
            boundsMax: [12, 13, 10],
            useNoiseVolume: true,
            noiseVolumeUrl: '/assets/volumetrics/noise_128_rgba.bin',
            godRays: combinedShot.look.volumetric.godRays,
          },
        },
      },
      {
        id: '6a_subframe_4x',
        label: '6a. Sub-Frame Accumulation (4x Halton, 24fps)',
        look: { subFrameAccum: { enabled: true, samples: 4, shutterAngle: 180, fps: 24 } },
      },
      {
        id: '6b_subframe_8x',
        label: '6b. Sub-Frame Accumulation (8x Halton, 24fps)',
        look: { subFrameAccum: { enabled: true, samples: 8, shutterAngle: 180, fps: 24 } },
      },
      {
        id: '7_streaks',
        label: '7. Streak Particles (900 inst, >=1px, depth)',
        look: { depthAlpha: true, streakParticles: combinedShot.look.streakParticles },
      },
      {
        id: '8_unified_wind',
        label: '8. Unified Wind (Vol + Streaks + Foliage/Cloth)',
        look: {
          depthAlpha: true,
          wind: combinedShot.look.wind,
          volumetric: {
            enabled: true,
            preset: 'dry_dust',
            maxSteps: 64,
            boundsMin: [-12, 0, -12],
            boundsMax: [12, 13, 10],
            useNoiseVolume: true,
            noiseVolumeUrl: '/assets/volumetrics/noise_128_rgba.bin',
          },
          streakParticles: combinedShot.look.streakParticles,
        },
      },
      {
        id: 'all_combined_1x',
        label: 'ALL 8 COMBINED (1x, 64 steps, 270x480)',
        look: { ...combinedShot.look, subFrameAccum: { enabled: false, samples: 1, fps: 24 } },
      },
      {
        id: 'all_combined_4x',
        label: 'ALL 8 COMBINED (4x Halton, 64 steps, 270x480)',
        look: combinedShot.look,
      },
    ];

    // Mount set & preload 128^3 3D texture once before timing
    await page.evaluate(async (s) => {
      await window.__FILM__.renderAt(1.5, s);
      const canvas = document.querySelector('canvas');
      const gl = canvas && canvas.getContext('webgl2');
      if (gl) gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    }, baseShot);

    const timings = [];
    const SAMPLES_PER_CASE = 2;

    for (const c of cases) {
      const shot = { ...combinedShot, look: c.look };
      // 1-frame warm-up per pass variant (ensures shader link + 3D tex upload excluded from per-frame timing)
      await page.evaluate(async (s) => {
        await window.__FILM__.renderAt(1.2, s);
        const canvas = document.querySelector('canvas');
        const gl = canvas && canvas.getContext('webgl2');
        if (gl) gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
      }, shot);

      const perFrameMs = await page.evaluate(async ({ s, count }) => {
        const canvas = document.querySelector('canvas');
        const gl = canvas && canvas.getContext('webgl2');
        const px = new Uint8Array(4);
        const times = [];
        for (let i = 0; i < count; i++) {
          const t = 1.4 + i * (1 / 24);
          const t0 = performance.now();
          await window.__FILM__.renderAt(t, s);
          // True synchronous GPU-completion barrier in Chromium multi-process WebGL2
          if (gl) gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
          times.push(performance.now() - t0);
        }
        return times;
      }, { s: shot, count: SAMPLES_PER_CASE });

      const meanMs = perFrameMs.reduce((a, b) => a + b, 0) / perFrameMs.length;
      const minMs = Math.min(...perFrameMs);
      const maxMs = Math.max(...perFrameMs);
      const row = {
        id: c.id,
        label: c.label,
        meanMs: Number(meanMs.toFixed(1)),
        minMs: Number(minMs.toFixed(1)),
        maxMs: Number(maxMs.toFixed(1)),
      };
      timings.push(row);
      process.stderr.write(`[bench 270x480 sync] ${row.label}: ${row.meanMs} ms/frame\n`);
    }

    const baseMean = timings[0].meanMs;
    for (const row of timings) {
      row.deltaOverBaselineMs = Number((row.meanMs - baseMean).toFixed(1));
    }

    // Capture OFF vs ALL-8-COMBINED frames directly from WebGL canvas at exact 270x480
    const captureCanvasPng = async (T, shot) => {
      const dataUrl = await page.evaluate(async ({ t, s }) => {
        await window.__FILM__.renderAt(t, s);
        const canvas = document.querySelector('canvas');
        const gl = canvas && canvas.getContext('webgl2');
        if (gl) gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
        return canvas.toDataURL('image/png');
      }, { t: T, s: shot });
      return Buffer.from(dataUrl.replace(/^data:image\/png;base64,/, ''), 'base64');
    };

    const offBuf = await captureCanvasPng(1.8, baseShot);
    const onBuf = await captureCanvasPng(1.8, combinedShot);
    const rawCombinedPath = path.join(OUT_DIR, 'combined_test_270x480.png');
    fs.writeFileSync(rawCombinedPath, onBuf);

    // Compose vertical side-by-side comparison for 270x480
    const pad = 16;
    const headerH = 54;
    const labelH = 26;
    const totalW = W * 2 + pad * 3;
    const totalH = headerH + labelH + H + pad * 2;
    const esc = (s) =>
      String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const svg = Buffer.from(`<svg width="${totalW}" height="${totalH}" xmlns="http://www.w3.org/2000/svg">
      <rect width="100%" height="100%" fill="#081014"/>
      <rect x="0" y="0" width="${totalW}" height="${headerH}" fill="#0f2127"/>
      <text x="${pad}" y="33" fill="#f2a700" font-family="monospace" font-size="14" font-weight="bold">${esc('270x480 Combined Test Scene — All 8 Features Together')}</text>
      <text x="${pad}" y="${headerH + 18}" fill="#9ab8bd" font-family="monospace" font-size="12">ALL OFF (${timings[0].meanMs}ms/f)</text>
      <text x="${pad * 2 + W}" y="${headerH + 18}" fill="#e6f0ef" font-family="monospace" font-size="12" font-weight="bold">ALL 8 ON (${timings[timings.length - 1].meanMs}ms/f)</text>
    </svg>`);
    const comparePath = path.join(OUT_DIR, 'combined_test_270x480_compare.png');
    await sharp(svg)
      .composite([
        { input: offBuf, left: pad, top: headerH + labelH },
        { input: onBuf, left: pad * 2 + W, top: headerH + labelH },
      ])
      .png()
      .toFile(comparePath);

    const benchOut = {
      ok: errors.length === 0,
      resolution: `${W}x${H}`,
      renderer: 'Headless Chromium WebGL2 (SwiftShader software GL)',
      samplesPerCase: SAMPLES_PER_CASE,
      timings,
      rawCombinedPath,
      comparePath,
      errors,
    };
    const jsonPath = path.join(OUT_DIR, 'benchmark_270x480.json');
    fs.writeFileSync(jsonPath, JSON.stringify(benchOut, null, 2));
    console.log(JSON.stringify(benchOut, null, 2));
    if (!benchOut.ok) process.exit(1);
  } finally {
    await browser.close();
  }
}

async function main() {
  const { step } = parseArgs();
  if (step === 'benchmark') {
    await runBenchmark270x480();
    return;
  }

  const baselinePath = path.join(OUT_DIR, 'baseline_shot09_original.png');

  const { browser, page, errors } = await launchFilmPage(TEST_W, TEST_H);
  try {
    if (step === 'baseline') {
      const { pngBuf, report, renderMs } = await renderShotPng(page, TEST_TIME_T, EXISTING_SHOT_09);
      fs.writeFileSync(baselinePath, pngBuf);
      console.log(JSON.stringify({
        ok: errors.length === 0,
        step: 'baseline',
        path: baselinePath,
        renderMs: Number(renderMs.toFixed(1)),
        report,
        errors,
      }, null, 2));
      if (errors.length > 0) process.exit(1);
      return;
    }

    const cfg = getStepConfigs(step);
    if (!cfg) {
      throw new Error(`Unknown step: ${step}`);
    }

    const baselineBuf = fs.readFileSync(baselinePath);
    const offShot = { ...EXISTING_SHOT_09, look: cfg.offLook };
    const onShot = { ...EXISTING_SHOT_09, look: cfg.onLook };

    // 1. Render flag OFF and verify exact parity against original baseline
    const offRes = await renderShotPng(page, TEST_TIME_T, offShot);
    const offPath = path.join(OUT_DIR, `step_${step.padStart(2, '0')}_off.png`);
    fs.writeFileSync(offPath, offRes.pngBuf);
    const offDiff = await computePixelDiff(baselineBuf, offRes.pngBuf);

    // 2. Render flag ON
    const onRes = await renderShotPng(page, TEST_TIME_T, onShot);
    const onPath = path.join(OUT_DIR, `step_${step.padStart(2, '0')}_on.png`);
    fs.writeFileSync(onPath, onRes.pngBuf);
    const onVsOffDiff = await computePixelDiff(offRes.pngBuf, onRes.pngBuf);

    const comparePath = path.join(OUT_DIR, `step_${step.padStart(2, '0')}_compare.png`);
    await composeComparisonPng(
      offRes.pngBuf,
      onRes.pngBuf,
      comparePath,
      `${cfg.label} | OFF vs Baseline maxDiff=${offDiff.maxDiff} mean=${offDiff.meanAbsDiff}`,
      `FLAG OFF (${offRes.renderMs.toFixed(0)}ms) — Baseline match: ${offDiff.maxDiff === 0 ? 'EXACT 0' : `max=${offDiff.maxDiff}`}`,
      `FLAG ON (${onRes.renderMs.toFixed(0)}ms) — Visual delta: mean=${onVsOffDiff.meanAbsDiff}, max=${onVsOffDiff.maxDiff}`
    );

    const extra = {};

    // Step 1 extra check: depthAlpha ON (non-debug) must also match baseline within float precision
    if (step === '1' && cfg.extraCheckLook) {
      const normalOn = await renderShotPng(page, TEST_TIME_T, { ...EXISTING_SHOT_09, look: cfg.extraCheckLook });
      extra.depthAlphaNonDebugVsBaseline = await computePixelDiff(baselineBuf, normalOn.pngBuf);
    }

    // Step 2 extra check: render all 4 presets contact strip
    if (step === '2' && cfg.presets) {
      const presetBufs = [];
      for (const presetName of cfg.presets) {
        const pRes = await renderShotPng(page, TEST_TIME_T, {
          ...EXISTING_SHOT_09,
          look: {
            depthAlpha: true,
            volumetric: {
              enabled: true,
              preset: presetName,
              maxSteps: 64,
              boundsMin: [-18, -0.5, -18],
              boundsMax: [18, 16, 18],
            },
          },
        });
        presetBufs.push({ name: presetName, buf: pRes.pngBuf, ms: pRes.renderMs });
      }
      const gridW = TEST_W * 2 + 48;
      const gridH = TEST_H * 2 + 120;
      const svg = Buffer.from(`<svg width="${gridW}" height="${gridH}" xmlns="http://www.w3.org/2000/svg">
        <rect width="100%" height="100%" fill="#081014"/>
        <text x="16" y="28" fill="#f2a700" font-family="monospace" font-size="16" font-weight="bold">Step 2 Volumetric Presets (Shot 0.9, 64 steps, Depth-Alpha Occluded)</text>
        <text x="16" y="54" fill="#d9e8e8" font-family="monospace" font-size="13">1) underwater_silt (${presetBufs[0].ms.toFixed(0)}ms)</text>
        <text x="${TEST_W + 32}" y="54" fill="#d9e8e8" font-family="monospace" font-size="13">2) dry_dust (${presetBufs[1].ms.toFixed(0)}ms)</text>
        <text x="16" y="${TEST_H + 92}" fill="#d9e8e8" font-family="monospace" font-size="13">3) morning_mist (${presetBufs[2].ms.toFixed(0)}ms)</text>
        <text x="${TEST_W + 32}" y="${TEST_H + 92}" fill="#d9e8e8" font-family="monospace" font-size="13">4) smoke (${presetBufs[3].ms.toFixed(0)}ms)</text>
      </svg>`);
      const presetsPath = path.join(OUT_DIR, 'step_02_presets.png');
      await sharp(svg)
        .composite([
          { input: presetBufs[0].buf, left: 16, top: 64 },
          { input: presetBufs[1].buf, left: TEST_W + 32, top: 64 },
          { input: presetBufs[2].buf, left: 16, top: TEST_H + 102 },
          { input: presetBufs[3].buf, left: TEST_W + 32, top: TEST_H + 102 },
        ])
        .png()
        .toFile(presetsPath);
      extra.presetsSheetPath = presetsPath;
    }

    // Step 6 extra check: verify 24fps AND 30fps + fast camera pan motion blur comparison
    if (step === '6' && cfg.fastMotionCamera) {
      const fastBaseShot = { ...EXISTING_SHOT_09, camera: cfg.fastMotionCamera, look: { subFrameAccum: { enabled: false, samples: 1, fps: 24 } } };
      const fastBlur24Shot = { ...EXISTING_SHOT_09, camera: cfg.fastMotionCamera, look: { subFrameAccum: { enabled: true, samples: 8, shutterAngle: 180, fps: 24 } } };
      const fastBlur30Shot = { ...EXISTING_SHOT_09, camera: cfg.fastMotionCamera, look: { subFrameAccum: { enabled: true, samples: 8, shutterAngle: 180, fps: 30 } } };
      const rOff = await renderShotPng(page, TEST_TIME_T, fastBaseShot);
      const r24 = await renderShotPng(page, TEST_TIME_T, fastBlur24Shot);
      const r30 = await renderShotPng(page, TEST_TIME_T, fastBlur30Shot);
      const blurDiff24 = await computePixelDiff(rOff.pngBuf, r24.pngBuf);
      const blurDiff24vs30 = await computePixelDiff(r24.pngBuf, r30.pngBuf);
      const blurComparePath = path.join(OUT_DIR, 'step_06_motionblur_compare.png');
      await composeComparisonPng(
        rOff.pngBuf,
        r24.pngBuf,
        blurComparePath,
        `Step 6 Fast-Pan Motion Blur (180 deg shutter, 8 Halton samples) | 24fps vs 30fps delta=${blurDiff24vs30.meanAbsDiff}`,
        `1 sample / OFF (${rOff.renderMs.toFixed(0)}ms)`,
        `8 Halton samples / 24fps (${r24.renderMs.toFixed(0)}ms) — diff mean=${blurDiff24.meanAbsDiff}`
      );
      extra.fastPanMotionBlurCompare = blurComparePath;
      extra.blurDiff24 = blurDiff24;
      extra.blurDiff24vs30 = blurDiff24vs30;
    }

    const result = {
      ok: errors.length === 0 && offDiff.maxDiff <= 1,
      step,
      label: cfg.label,
      offVsBaseline: offDiff,
      onVsOff: onVsOffDiff,
      offMs: Number(offRes.renderMs.toFixed(1)),
      onMs: Number(onRes.renderMs.toFixed(1)),
      comparePath,
      extra,
      errors,
    };
    console.log(JSON.stringify(result, null, 2));
    if (!result.ok) process.exit(1);
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
