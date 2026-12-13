/**
 * Shared Cross-Platform Render & QA Harness Utilities (Windows / Linux / macOS)
 *
 * Pure Node.js helpers using `path.join` and `child_process` (`shell: false`):
 * - Deterministic beat configuration hashing
 * - Binary PNG header + IEND footer verification
 * - Zero-byte PNG cleanup before resuming a beat
 * - Per-frame YAVG luma measurement (FFmpeg `signalstats` + `sharp` fallback)
 * - Atomic JSON / PNG / MP4 file writes
 * - Local dev-server + Playwright session helpers targeting `window.EngineAgentAPI`
 */

import { execFile, spawn } from 'child_process';
import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const PROJECT_ROOT = path.resolve(__dirname, '..');

// Exact 8-byte PNG file signature: \x89PNG\r\n\x1a\n
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
// Standard 12-byte PNG IEND chunk: length(0) + "IEND" + CRC32(AE 42 60 82)
const PNG_IEND_CHUNK = Buffer.from([
  0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
]);

/**
 * Recursively sorts object keys so JSON serialization is 100% deterministic.
 */
export function canonicalize(value) {
  if (Array.isArray(value)) {
    return value.map(canonicalize);
  }
  if (value && typeof value === 'object') {
    const sorted = {};
    for (const key of Object.keys(value).sort()) {
      if (value[key] !== undefined) {
        sorted[key] = canonicalize(value[key]);
      }
    }
    return sorted;
  }
  return value;
}

/**
 * Computes a deterministic SHA-256 config hash for a single beat + render params.
 * Changing timing, camera, styleMode, lighting/weather/vfx, resolution, or fps
 * changes this hash so stale frames for that beat (and only that beat) are wiped.
 */
export function computeBeatHash(beat, renderOpts = {}) {
  const payload = canonicalize({
    beat,
    renderOpts: {
      styleMode: renderOpts.styleMode ?? null,
      fps: renderOpts.fps ?? 24,
      width: renderOpts.width ?? 1080,
      height: renderOpts.height ?? 1920,
      dpr: renderOpts.dpr ?? 1,
      preset: renderOpts.preset ?? 'balanced',
    },
  });
  return crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex').slice(0, 16);
}

/**
 * Sanitizes a beat/shot ID into a safe cross-platform directory/filename stem.
 */
export function sanitizeBeatId(rawId, fallbackIndex = 0) {
  const cleaned = String(rawId || `beat_${String(fallbackIndex + 1).padStart(3, '0')}`)
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || `beat_${String(fallbackIndex + 1).padStart(3, '0')}`;
}

/**
 * Atomic JSON writer (writes to a sibling `.tmp` file then renames) so readers
 * like `render_status.json` never observe partial/corrupted JSON.
 */
export async function writeJsonAtomic(filePath, data) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmpPath, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
  await fs.rename(tmpPath, filePath);
}

/**
 * Reads JSON if present, returning null if missing or unreadable.
 */
export async function readJsonIfExists(filePath) {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/**
 * Returns file size in bytes, or -1 if the file does not exist.
 */
export async function getFileSize(filePath) {
  try {
    const st = await fs.stat(filePath);
    return st.isFile() ? st.size : -1;
  } catch {
    return -1;
  }
}

/**
 * Extracts a numeric frame index from filenames like `frame_00012.png`, `0012.png`, `shot1_f005.png`.
 */
export function extractFrameNumber(filename, fallbackIndex = 0) {
  const matches = path.basename(filename, path.extname(filename)).match(/(\d+)(?!.*\d)/);
  return matches ? Number.parseInt(matches[1], 10) : fallbackIndex;
}

/**
 * Lists all `.png` files in a directory sorted naturally by frame number then filename.
 */
export async function listPngFiles(dirPath) {
  let entries;
  try {
    entries = await fs.readdir(dirPath, { withFileTypes: true });
  } catch {
    return [];
  }
  const pngs = entries
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.png'))
    .map((entry) => entry.name);

  pngs.sort((a, b) => {
    const na = extractFrameNumber(a, Number.MAX_SAFE_INTEGER);
    const nb = extractFrameNumber(b, Number.MAX_SAFE_INTEGER);
    if (na !== nb) return na - nb;
    return a.localeCompare(b);
  });

  return pngs.map((name) => ({
    name,
    path: path.join(dirPath, name),
    frameNumber: extractFrameNumber(name, 0),
  }));
}

/**
 * Inspects a PNG file on disk for integrity:
 * - Non-zero byte length
 * - Valid 8-byte PNG header signature
 * - Valid IEND chunk footer (detects truncated PNGs from crashed writes)
 * - Optional IHDR width & height parsing
 */
export async function inspectPngFile(filePath) {
  let stat;
  try {
    stat = await fs.stat(filePath);
  } catch (err) {
    return {
      ok: false,
      size: 0,
      reason: `missing: ${err instanceof Error ? err.message : String(err)}`,
      width: 0,
      height: 0,
    };
  }

  if (!stat.isFile()) {
    return { ok: false, size: 0, reason: 'not-a-file', width: 0, height: 0 };
  }
  if (stat.size === 0) {
    return { ok: false, size: 0, reason: 'zero-byte', width: 0, height: 0 };
  }
  // Minimum valid PNG size: 8 (sig) + 25 (IHDR) + 12 (IEND) = 45 bytes
  if (stat.size < 45) {
    return { ok: false, size: stat.size, reason: 'truncated-too-small', width: 0, height: 0 };
  }

  const fh = await fs.open(filePath, 'r');
  try {
    const headerBuf = Buffer.alloc(24);
    await fh.read(headerBuf, 0, 24, 0);

    if (!headerBuf.subarray(0, 8).equals(PNG_SIGNATURE)) {
      return { ok: false, size: stat.size, reason: 'invalid-png-header', width: 0, height: 0 };
    }

    const ihdrTag = headerBuf.subarray(12, 16).toString('ascii');
    if (ihdrTag !== 'IHDR') {
      return { ok: false, size: stat.size, reason: 'missing-ihdr-chunk', width: 0, height: 0 };
    }
    const width = headerBuf.readUInt32BE(16);
    const height = headerBuf.readUInt32BE(20);
    if (width === 0 || height === 0) {
      return { ok: false, size: stat.size, reason: 'zero-dimensions', width, height };
    }

    // Read last 32 bytes to check for the canonical 12-byte IEND chunk at end of stream
    const tailLen = Math.min(32, stat.size);
    const tailBuf = Buffer.alloc(tailLen);
    await fh.read(tailBuf, 0, tailLen, stat.size - tailLen);

    const hasExactEndIend = tailBuf.subarray(tailLen - 12).equals(PNG_IEND_CHUNK);
    const hasTrailingIend = hasExactEndIend || tailBuf.indexOf(PNG_IEND_CHUNK) !== -1;

    if (!hasTrailingIend) {
      return {
        ok: false,
        size: stat.size,
        reason: 'truncated-missing-IEND',
        width,
        height,
      };
    }

    return { ok: true, size: stat.size, reason: null, width, height };
  } finally {
    await fh.close();
  }
}

/**
 * Scans a beat frame directory and deletes any 0-byte `.png` files (plus optional
 * truncated PNGs when `removeTruncated: true`) before resuming rendering.
 */
export async function cleanZeroBytePngs(dirPath, { removeTruncated = false } = {}) {
  const deleted = [];
  const files = await listPngFiles(dirPath);
  for (const file of files) {
    const size = await getFileSize(file.path);
    if (size === 0) {
      await fs.rm(file.path, { force: true });
      deleted.push({ name: file.name, reason: 'zero-byte' });
      continue;
    }
    if (removeTruncated) {
      const check = await inspectPngFile(file.path);
      if (!check.ok) {
        await fs.rm(file.path, { force: true });
        deleted.push({ name: file.name, reason: check.reason });
      }
    }
  }
  return deleted;
}

/**
 * Checks if `ffmpeg` is available on PATH.
 */
export async function hasFfmpeg() {
  try {
    await execFileAsync('ffmpeg', ['-version'], { shell: false, timeout: 4000 });
    return true;
  } catch {
    return false;
  }
}

/**
 * Measures average frame luma (`YAVG`, 0..255) using FFmpeg `signalstats`.
 */
export async function measureYavgWithFfmpeg(filePath) {
  const args = [
    '-v',
    'error',
    '-i',
    filePath,
    '-vf',
    'signalstats,metadata=print:file=-',
    '-f',
    'null',
    '-',
  ];
  const { stdout, stderr } = await execFileAsync('ffmpeg', args, {
    shell: false,
    timeout: 15000,
    maxBuffer: 4 * 1024 * 1024,
  });
  const combined = `${stdout}\n${stderr}`;
  const match = combined.match(/lavfi\.signalstats\.YAVG=([0-9]+(?:\.[0-9]+)?)/);
  if (!match) {
    throw new Error(`Could not parse FFmpeg signalstats YAVG for ${path.basename(filePath)}`);
  }
  return Number.parseFloat(match[1]);
}

/**
 * Lightweight pixel luma (`YAVG`, 0..255 Rec.601) using `sharp` (pure local fallback
 * if FFmpeg is absent or `--engine sharp` is requested). Downscales large frames to
 * 160px wide for fast, deterministic sampling.
 */
let cachedSharp = null;
async function getSharp() {
  if (!cachedSharp) {
    const mod = await import('sharp');
    cachedSharp = mod.default ?? mod;
  }
  return cachedSharp;
}

export async function measureYavgWithSharp(filePath) {
  const sharp = await getSharp();
  const { data, info } = await sharp(filePath)
    .resize({ width: 160, withoutEnlargement: true })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const channels = info.channels;
  const pixelCount = info.width * info.height;
  if (pixelCount === 0) return 0;

  let lumaSum = 0;
  for (let i = 0; i < data.length; i += channels) {
    const r = data[i];
    const g = channels > 1 ? data[i + 1] : r;
    const b = channels > 2 ? data[i + 2] : r;
    // BT.601 luma matching FFmpeg signalstats Y plane (studio range 16..235 approx, full 0..255)
    lumaSum += 0.299 * r + 0.587 * g + 0.114 * b;
  }
  return Number((lumaSum / pixelCount).toFixed(3));
}

/**
 * Measures YAVG for a single PNG using the chosen engine (`auto` -> FFmpeg if available, else sharp).
 */
export async function measureFrameYavg(filePath, { engine = 'auto', ffmpegAvailable = null } = {}) {
  const useFfmpeg =
    engine === 'ffmpeg' || (engine === 'auto' && (ffmpegAvailable ?? (await hasFfmpeg())));
  if (useFfmpeg) {
    try {
      const yavg = await measureYavgWithFfmpeg(filePath);
      return { yavg, engine: 'ffmpeg' };
    } catch {
      if (engine === 'ffmpeg') throw new Error(`FFmpeg signalstats failed for ${filePath}`);
    }
  }
  const yavg = await measureYavgWithSharp(filePath);
  return { yavg, engine: 'sharp' };
}

/**
 * Encodes a numbered sequence of PNG frames (`frame_%05d.png`) into an H.264 MP4
 * via FFmpeg, writing to a temporary file first and atomically renaming on success.
 */
export async function encodeBeatFramesToMp4({
  framesDir,
  outputMp4Path,
  fps = 24,
  crf = 18,
  preset = 'medium',
  pattern = 'frame_%05d.png',
}) {
  await fs.mkdir(path.dirname(outputMp4Path), { recursive: true });
  const inputPattern = path.join(framesDir, pattern);
  const tmpMp4Path = `${outputMp4Path}.${process.pid}.tmp.mp4`;

  const args = [
    '-y',
    '-v',
    'error',
    '-framerate',
    String(fps),
    '-start_number',
    '0',
    '-i',
    inputPattern,
    '-vf',
    'scale=trunc(iw/2)*2:trunc(ih/2)*2',
    '-c:v',
    'libx264',
    '-preset',
    preset,
    '-crf',
    String(crf),
    '-pix_fmt',
    'yuv420p',
    '-movflags',
    '+faststart',
    tmpMp4Path,
  ];

  try {
    await execFileAsync('ffmpeg', args, {
      shell: false,
      timeout: 300000,
      maxBuffer: 16 * 1024 * 1024,
    });
    const size = await getFileSize(tmpMp4Path);
    if (size <= 0) {
      throw new Error('FFmpeg produced an empty MP4 file.');
    }
    await fs.rename(tmpMp4Path, outputMp4Path);
    return { outputMp4Path, bytes: size };
  } catch (err) {
    await fs.rm(tmpMp4Path, { force: true }).catch(() => {});
    throw err;
  }
}

/**
 * Concatenates multiple beat MP4s in sequence using FFmpeg's concat demuxer.
 */
export async function concatBeatMp4s(mp4Paths, finalOutputPath) {
  if (!mp4Paths.length) {
    throw new Error('No beat MP4 files supplied for concatenation.');
  }
  await fs.mkdir(path.dirname(finalOutputPath), { recursive: true });
  const listPath = `${finalOutputPath}.${process.pid}.concat.txt`;
  const tmpOut = `${finalOutputPath}.${process.pid}.tmp.mp4`;

  const lines = mp4Paths.map((p) => {
    const normalized = path.resolve(p).replace(/\\/g, '/').replace(/'/g, "'\\''");
    return `file '${normalized}'`;
  });
  await fs.writeFile(listPath, `${lines.join('\n')}\n`, 'utf8');

  try {
    await execFileAsync(
      'ffmpeg',
      [
        '-y',
        '-v',
        'error',
        '-f',
        'concat',
        '-safe',
        '0',
        '-i',
        listPath,
        '-c',
        'copy',
        '-movflags',
        '+faststart',
        tmpOut,
      ],
      { shell: false, timeout: 300000, maxBuffer: 16 * 1024 * 1024 }
    );
    await fs.rename(tmpOut, finalOutputPath);
    const bytes = await getFileSize(finalOutputPath);
    return { finalOutputPath, bytes };
  } finally {
    await fs.rm(listPath, { force: true }).catch(() => {});
    await fs.rm(tmpOut, { force: true }).catch(() => {});
  }
}

/**
 * Checks whether the local app server is responding on `baseUrl`.
 */
export async function isServerHealthy(baseUrl) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2000);
  try {
    const res = await fetch(baseUrl, { signal: controller.signal });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Ensures the app server is running locally (spawns `tsx server.ts` cross-platform if needed).
 */
export async function ensureLocalServer(baseUrl) {
  if (await isServerHealthy(baseUrl)) {
    return { child: null };
  }

  const parsed = new URL(baseUrl);
  const isLocal = parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost';
  if (!isLocal) {
    throw new Error(`Remote app server at ${baseUrl} is unreachable.`);
  }

  const port = parsed.port || '3000';
  const npxBin = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  const child = spawn(npxBin, ['tsx', 'server.ts'], {
    cwd: PROJECT_ROOT,
    env: { ...process.env, PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: false,
  });

  const deadline = Date.now() + 25000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Dev server exited early with code ${child.exitCode}.`);
    }
    if (await isServerHealthy(baseUrl)) {
      return { child };
    }
    await new Promise((r) => setTimeout(r, 400));
  }

  child.kill('SIGTERM');
  throw new Error(`Timed out waiting for local dev server at ${baseUrl}.`);
}

/**
 * Loads Playwright dynamically with a clear installation hint if absent.
 */
export async function loadPlaywright() {
  try {
    const modName = 'playwright';
    return await import(modName);
  } catch {
    throw new Error(
      'Playwright is required for headless browser rendering. Install with: npm i -D playwright && npx playwright install chromium'
    );
  }
}

/**
 * Opens a headless Chromium page connected to the app's live `window.EngineAgentAPI`
 * without modifying any app source code.
 */
export async function openAppRenderSession({
  url = 'http://127.0.0.1:3000',
  width = 1080,
  height = 1920,
  dpr = 1,
  shadowMapSize = null,
}) {
  const playwright = await loadPlaywright();
  const { child } = await ensureLocalServer(url);

  const browser = await playwright.chromium.launch({
    headless: true,
    args: [
      '--enable-webgl',
      '--ignore-gpu-blocklist',
      '--use-gl=angle',
      '--autoplay-policy=no-user-gesture-required',
    ],
  });

  try {
    const context = await browser.newContext({
      viewport: { width, height },
      deviceScaleFactor: dpr,
    });

    // Optional non-invasive shadow map size clamp for benchmark presets (zero src/ edits)
    if (typeof shadowMapSize === 'number' && shadowMapSize > 0) {
      await context.addInitScript((maxShadow) => {
        window.__BENCHMARK_SHADOW_MAP_SIZE__ = maxShadow;
        const origTexImage2D = WebGL2RenderingContext.prototype.texImage2D;
        WebGL2RenderingContext.prototype.texImage2D = function (...args) {
          // Clamp square depth shadow textures to the requested benchmark budget
          if (args.length >= 6 && typeof args[3] === 'number' && typeof args[4] === 'number') {
            const w = args[3];
            const h = args[4];
            if (w === h && (w === 1024 || w === 2048 || w === 4096) && w > maxShadow) {
              args[3] = maxShadow;
              args[4] = maxShadow;
            }
          }
          return origTexImage2D.apply(this, args);
        };
      }, shadowMapSize);
    }

    const page = await context.newPage();
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForFunction(() => Boolean(window.EngineAgentAPI), { timeout: 25000 });

    // Pause automatic playback loop so `seekTo(t)` is 100% frame-accurate
    const playing = await page.evaluate(() => Boolean(window.EngineAgentAPI.getSceneState().isPlaying));
    if (playing) {
      await page.keyboard.press('Space');
      await page.waitForTimeout(80);
    }

    /**
     * Seeks the live 3D stage to `timeSec`, waits 2 animation frames for Three.js + VFX paint,
     * and captures the stage viewport to a PNG buffer.
     */
    async function captureFrameBuffer(timeSec) {
      await page.evaluate(async (t) => {
        window.EngineAgentAPI.seekTo(t);
        await new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve))
        );
      }, timeSec);

      // Capture the stage canvas container (Three.js WebGL + VFX + Captions)
      const stageLocator = page.locator('canvas').first().locator('..');
      const count = await stageLocator.count();
      if (count > 0) {
        return await stageLocator.screenshot({ type: 'png' });
      }
      return await page.screenshot({ type: 'png' });
    }

    async function close() {
      await context.close().catch(() => {});
      await browser.close().catch(() => {});
      if (child && child.exitCode === null) {
        child.kill('SIGTERM');
      }
    }

    return { browser, context, page, captureFrameBuffer, close };
  } catch (err) {
    await browser.close().catch(() => {});
    if (child && child.exitCode === null) {
      child.kill('SIGTERM');
    }
    throw err;
  }
}
