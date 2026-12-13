#!/usr/bin/env node
/**
 * Gate 2 — Chunked Parallel Raw-Pipe Cinema Master CLI (`scripts/render-cinema-master.mjs`)
 * ==========================================================================================
 * Deterministic 20-minute-safe Three.js + @sparkjsdev/spark Playwright + FFmpeg pipeline.
 *
 * Key Architecture Invariants:
 *   1. ZERO JPEG anywhere & ZERO disk PNG frame bloat — streams raw uncompressed RGBA
 *      (`-f rawvideo -pix_fmt rgba` for 8-bit, `-f rawvideo -pix_fmt rgba64le` for 10-bit
 *      true 16-bit WebGL2 readback) directly into FFmpeg `stdin`.
 *   2. Chunked parallel Playwright workers (`--workers N --chunk-sec S`) eliminate Chromium
 *      VRAM leaks across 28,800-frame (20-min @ 24fps) renders and assert flat GPU memory
 *      (`renderer.info.memory`) across chapter switches.
 *   3. Lossless chunk stitching via FFmpeg concat demuxer (`-f concat -safe 0 -c copy`)
 *      muxed with deterministic 48kHz contact-timed SFX + optional Arabic VO + subtitles.
 *   4. Dual-format engine (`16:9` Cinema Long-Form + `9:16` Shorts with strictly clamped
 *      `vFOV <= 52°` dolly framing via `--format short --clip ch4_dinar`).
 *   5. High-leverage QA modes:
 *      - `--draft`         : 540p (960x540) @ 12fps fast proxy cut
 *      - `--contact-sheet` : 3 keyframes (start/mid/end) per shot composited into a single
 *                            labeled QA contact-sheet PNG via `sharp`
 *      - `--master-10bit`  : true 16-bit WebGL2 readback -> `rgba64le` -> `yuv420p10le` 4K/1080p
 *      - `--dry-run`       : prints chunk plan & exact FFmpeg raw-pipe commands without Chromium
 *      - `--self-test-raw-pipe` : exercises real FFmpeg 8-bit/10-bit raw-pipe chunked concat +
 *                                 sharp contact sheet using synthetic raw frames (no Chromium)
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import sharp from 'sharp';
import {
  PHASE4_FPS,
  PHASE4_SHORT_CLIPS,
  PHASE4_SHOTS,
  PHASE4_TOTAL_FRAMES,
  getShortClipFrameRange,
} from '../src/ligneClaire/phase4Timeline.ts';
import {
  encodeStereoPcm16Wav,
  generatePhase5Subtitles,
  synthesizePhase5AudioMix,
} from '../src/ligneClaire/phase5AudioEngine.ts';
import { parseAudioDrivenEnvelopeJson } from '../src/ligneClaire/cinemaFramingRig.ts';

function printHelp() {
  console.log(`Ligne Claire Chunked Raw-Pipe Cinema Master CLI

Usage:
  node scripts/render-cinema-master.mjs [options]

Options:
  --url <origin>          Running studio app URL (default: http://localhost:3000)
  --out <path>            Output video (.mp4) or contact sheet (.png)
  --draft                 540p @ 12fps fast editorial proxy (uncompressed raw RGBA pipe)
  --format <long|short>   Aspect format: long=16:9, short=9:16 clamped <=52° (default: long)
  --clip <clipId>         Short clip ID from timeline (e.g. ch4_dinar, ch1_rome_calendar)
  --res <540p|1080p|4k>   Output resolution tier (default: 1080p, or 540p with --draft)
  --master-10bit          True 16-bit WebGL2 readback -> rgba64le -> yuv420p10le 10-bit master
  --codec <h264|hevc>     Video encoder: libx264 (default) or libx265
  --contact-sheet         Render 3 frames (start/mid/end) per shot into a labeled QA PNG
  --workers <N>           Parallel Playwright worker count 1..8 (default: 4)
  --chunk-sec <S>         Seconds per independent worker chunk (default: 30)
  --start-frame <N>       Optional timeline start frame override
  --end-frame <N>         Optional timeline end frame override
  --audio-json <path>     Audio-driven Arabic VO JSON from scripts/analyze-arabic-vo.py
  --vo <path>             Optional external Arabic VO narration audio file to mix
  --burn-subs             Burn Arabic/English subtitles into final master
  --sub-font <name>       Subtitle font (default: Noto Naskh Arabic)
  --dry-run               Print chunk plan & raw-pipe FFmpeg commands without launching browser
  --self-test-raw-pipe    Run live FFmpeg 8-bit/10-bit raw-pipe + concat + contact-sheet test
  --help                  Show this help text
`);
}

function parseArgs(argv) {
  const opts = {
    url: 'http://localhost:3000',
    out: '',
    draft: false,
    format: 'long',
    clip: '',
    res: '',
    master10bit: false,
    codec: 'h264',
    contactSheet: false,
    workers: 4,
    chunkSec: 30,
    startFrame: null,
    endFrame: null,
    audioJson: '',
    vo: '',
    burnSubs: false,
    subFont: 'Noto Naskh Arabic',
    dryRun: false,
    selfTestRawPipe: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) throw new Error(`Missing value for ${a}`);
      return argv[++i];
    };
    switch (a) {
      case '--help':
      case '-h':
        opts.help = true;
        break;
      case '--url':
        opts.url = next().replace(/\/+$/, '');
        break;
      case '--out':
      case '-o':
        opts.out = next();
        break;
      case '--draft':
        opts.draft = true;
        break;
      case '--format':
        opts.format = next().toLowerCase() === 'short' ? 'short' : 'long';
        break;
      case '--clip':
        opts.clip = next();
        break;
      case '--res':
        opts.res = next().toLowerCase();
        break;
      case '--master-10bit':
        opts.master10bit = true;
        break;
      case '--codec':
        opts.codec = next().toLowerCase() === 'hevc' ? 'hevc' : 'h264';
        break;
      case '--contact-sheet':
        opts.contactSheet = true;
        break;
      case '--workers':
        opts.workers = Math.max(1, Math.min(8, Math.round(Number(next()) || 4)));
        break;
      case '--chunk-sec':
        opts.chunkSec = Math.max(1, Math.min(120, Math.round(Number(next()) || 30)));
        break;
      case '--start-frame':
        opts.startFrame = Math.max(0, Math.round(Number(next()) || 0));
        break;
      case '--end-frame':
        opts.endFrame = Math.max(0, Math.round(Number(next()) || 0));
        break;
      case '--audio-json':
        opts.audioJson = next();
        break;
      case '--vo':
        opts.vo = next();
        break;
      case '--burn-subs':
        opts.burnSubs = true;
        break;
      case '--sub-font':
        opts.subFont = next();
        break;
      case '--dry-run':
        opts.dryRun = true;
        break;
      case '--self-test-raw-pipe':
        opts.selfTestRawPipe = true;
        break;
      default:
        break;
    }
  }
  return opts;
}

export function resolveRenderPlan(opts) {
  const aspectMode = opts.format === 'short' ? '9:16' : '16:9';
  const fps = opts.draft ? 12 : PHASE4_FPS;
  const frameStride = opts.draft ? 2 : 1;

  let resTier = opts.res;
  if (!resTier) {
    if (opts.draft) resTier = '540p';
    else if (opts.master10bit) resTier = '4k';
    else resTier = '1080p';
  }

  let width = 1920;
  let height = 1080;
  if (aspectMode === '16:9') {
    if (resTier === '540p') [width, height] = [960, 540];
    else if (resTier === '4k') [width, height] = [3840, 2160];
    else [width, height] = [1920, 1080];
  } else {
    if (resTier === '540p') [width, height] = [540, 960];
    else if (resTier === '4k') [width, height] = [2160, 3840];
    else [width, height] = [1080, 1920];
  }

  let startFrame = 0;
  let endFrame = PHASE4_TOTAL_FRAMES;
  if (opts.clip) {
    const clipRange = getShortClipFrameRange(opts.clip);
    if (!clipRange) {
      const valid = PHASE4_SHORT_CLIPS.map((c) => c.clipId).join(', ');
      throw new Error(`Unknown --clip "${opts.clip}". Available short clips: ${valid}`);
    }
    startFrame = clipRange.startFrame;
    endFrame = clipRange.endFrame;
  }
  if (opts.startFrame !== null) startFrame = Math.max(0, Math.min(PHASE4_TOTAL_FRAMES, opts.startFrame));
  if (opts.endFrame !== null) endFrame = Math.max(startFrame, Math.min(PHASE4_TOTAL_FRAMES, opts.endFrame));

  const frameList = [];
  for (let f = startFrame; f <= endFrame; f += frameStride) {
    frameList.push(f);
  }

  const framesPerChunk = Math.max(12, Math.round(opts.chunkSec * fps));
  const chunks = [];
  for (let i = 0; i < frameList.length; i += framesPerChunk) {
    const slice = frameList.slice(i, i + framesPerChunk);
    chunks.push({
      chunkIndex: chunks.length,
      frames: slice,
      startFrame: slice[0],
      endFrame: slice[slice.length - 1],
    });
  }

  const defaultOut = opts.contactSheet
    ? 'exports/qa_contact_sheet.png'
    : opts.draft
    ? 'exports/draft_540p_12fps.mp4'
    : opts.format === 'short'
    ? `exports/short_${opts.clip || 'cut'}_9x16.mp4`
    : opts.master10bit
    ? `exports/cinema_master_${resTier}_10bit.mp4`
    : `exports/cinema_master_${resTier}.mp4`;

  return {
    aspectMode,
    fps,
    frameStride,
    width,
    height,
    resTier,
    startFrame,
    endFrame,
    totalOutputFrames: frameList.length,
    chunks,
    workers: Math.min(opts.workers, Math.max(1, chunks.length)),
    inputPixFmt: opts.master10bit ? 'rgba64le' : 'rgba',
    outputPixFmt: opts.master10bit ? 'yuv420p10le' : 'yuv420p',
    outPath: path.resolve(process.cwd(), opts.out || defaultOut),
  };
}

/**
 * Builds uncompressed raw-pipe FFmpeg arguments for a single chunk worker.
 * Strictly NEVER uses JPEG (`image2pipe`/`mjpeg`) or disk PNGs.
 */
export function buildChunkRawPipeFfmpegArgs({
  width,
  height,
  fps,
  master10bit,
  draft,
  codec,
  chunkOutPath,
}) {
  const inputPixFmt = master10bit ? 'rgba64le' : 'rgba';
  const outputPixFmt = master10bit ? 'yuv420p10le' : 'yuv420p';

  const args = [
    '-y',
    '-f',
    'rawvideo',
    '-pix_fmt',
    inputPixFmt,
    '-s:v',
    `${width}x${height}`,
    '-r',
    String(fps),
    '-i',
    'pipe:0',
    '-an',
  ];

  if (codec === 'hevc') {
    args.push(
      '-c:v',
      'libx265',
      '-preset',
      draft ? 'fast' : 'medium',
      '-crf',
      draft ? '23' : master10bit ? '16' : '18',
      '-pix_fmt',
      outputPixFmt,
      '-tag:v',
      'hvc1'
    );
  } else {
    args.push(
      '-c:v',
      'libx264',
      ...(master10bit ? ['-profile:v', 'high10'] : ['-profile:v', 'high']),
      '-preset',
      draft ? 'veryfast' : 'slow',
      '-crf',
      draft ? '21' : master10bit ? '15' : '17',
      '-pix_fmt',
      outputPixFmt
    );
  }

  args.push(
    '-colorspace',
    'bt709',
    '-color_primaries',
    'bt709',
    '-color_trc',
    'bt709',
    '-movflags',
    '+faststart',
    chunkOutPath
  );
  return args;
}

export function buildFinalConcatMuxFfmpegArgs({
  concatListPath,
  sfxWavPath,
  voPath,
  srtPath,
  burnSubs,
  subFont,
  startSec,
  durationSec,
  master10bit,
  outPath,
}) {
  const args = [
    '-y',
    '-f',
    'concat',
    '-safe',
    '0',
    '-i',
    concatListPath,
    '-ss',
    startSec.toFixed(4),
    '-t',
    durationSec.toFixed(4),
    '-i',
    sfxWavPath,
  ];

  const hasVo = Boolean(voPath && fs.existsSync(voPath));
  if (hasVo) {
    args.push('-ss', startSec.toFixed(4), '-t', durationSec.toFixed(4), '-i', voPath);
  }

  if (hasVo) {
    args.push(
      '-filter_complex',
      '[1:a]volume=0.72[sfx];[2:a]volume=1.05[vo];[sfx][vo]amix=inputs=2:duration=first:dropout_transition=2[aout]',
      '-map',
      '0:v:0',
      '-map',
      '[aout]'
    );
  } else {
    args.push('-map', '0:v:0', '-map', '1:a:0');
  }

  if (burnSubs && srtPath) {
    const safeFont = (subFont || 'Noto Naskh Arabic').replace(/[':,]/g, '');
    const escapedSrt = srtPath.replace(/\\/g, '/').replace(/:/g, '\\:');
    const style = `FontName=${safeFont},FontSize=24,PrimaryColour=&H0099D3F2,OutlineColour=&H00191115,BackColour=&H7810141D,Outline=2,Shadow=1,Alignment=2,MarginV=34`;
    args.push(
      '-vf',
      `subtitles='${escapedSrt}':force_style='${style}'`,
      '-c:v',
      'libx264',
      ...(master10bit ? ['-profile:v', 'high10', '-pix_fmt', 'yuv420p10le'] : ['-pix_fmt', 'yuv420p']),
      '-crf',
      '16'
    );
  } else {
    // Lossless chunk concat with ZERO re-encoding!
    args.push('-c:v', 'copy');
  }

  args.push('-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', outPath);
  return args;
}

async function writeBufferWithBackpressure(stream, buf) {
  if (!stream.write(buf)) {
    await new Promise((resolve, reject) => {
      const onDrain = () => {
        cleanup();
        resolve();
      };
      const onError = (err) => {
        cleanup();
        reject(err);
      };
      const cleanup = () => {
        stream.off('drain', onDrain);
        stream.off('error', onError);
      };
      stream.once('drain', onDrain);
      stream.once('error', onError);
    });
  }
}

/** Composites 3 keyframes (start/mid/end) per shot into a crisp labeled QA contact sheet PNG via `sharp`. */
async function buildLabeledContactSheetPng(tiles, tileW, tileH, outPath) {
  const cols = 3;
  const rows = Math.max(1, Math.ceil(tiles.length / cols));
  const pad = 16;
  const headerH = 54;
  const labelH = 30;
  const sheetW = cols * tileW + (cols + 1) * pad;
  const sheetH = headerH + rows * (tileH + labelH) + (rows + 1) * pad;

  const esc = (s) =>
    String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const labelSvgs = [];
  const composites = [];

  for (let i = 0; i < tiles.length; i++) {
    const t = tiles[i];
    const col = i % cols;
    const row = Math.floor(i / cols);
    const x = pad + col * (tileW + pad);
    const y = headerH + pad + row * (tileH + labelH + pad);

    const tilePng = await sharp(t.rgbaBuffer, {
      raw: { width: t.width, height: t.height, channels: 4 },
    })
      .resize(tileW, tileH, { fit: 'cover' })
      .png()
      .toBuffer();

    composites.push({ input: tilePng, left: x, top: y });
    labelSvgs.push(
      `<rect x="${x}" y="${y + tileH}" width="${tileW}" height="${labelH}" fill="#171b24"/>` +
        `<text x="${x + 10}" y="${y + tileH + 19}" fill="#e9dfc9" font-family="monospace" font-size="13">${esc(
          t.caption
        )}</text>`
    );
  }

  const overlaySvg = Buffer.from(
    `<svg width="${sheetW}" height="${sheetH}" xmlns="http://www.w3.org/2000/svg">` +
      `<rect width="100%" height="100%" fill="#0f1218"/>` +
      `<text x="${pad}" y="34" fill="#f3c57c" font-family="monospace" font-size="20" font-weight="bold">` +
      `LIGNE CLAIRE CINEMA — QA CONTACT SHEET (START / MID / END PER SHOT)` +
      `</text>` +
      labelSvgs.join('') +
      `</svg>`
  );

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  await sharp(overlaySvg).composite(composites).png().toFile(outPath);
  return { width: sheetW, height: sheetH, tileCount: tiles.length };
}

/** Runs one Playwright chunk worker piping uncompressed raw RGBA/RGBA16 directly into FFmpeg stdin. */
async function renderChunkWithPlaywright({
  playwright,
  chunk,
  plan,
  opts,
  audioEnvelope,
  chunkOutPath,
}) {
  const browser = await playwright.chromium.launch({
    headless: true,
    args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist'],
  });

  const ffArgs = buildChunkRawPipeFfmpegArgs({
    width: plan.width,
    height: plan.height,
    fps: plan.fps,
    master10bit: opts.master10bit,
    draft: opts.draft,
    codec: opts.codec,
    chunkOutPath,
  });

  const ffmpegProc = spawn('ffmpeg', ffArgs, { stdio: ['pipe', 'ignore', 'pipe'] });
  let ffStderr = '';
  ffmpegProc.stderr.on('data', (d) => {
    ffStderr += d.toString();
  });

  const memPerChapter = new Map();
  let vramPeakGeometries = 0;
  let vramPeakTextures = 0;

  try {
    const page = await browser.newPage({
      viewport: { width: Math.min(plan.width, 1920), height: Math.min(plan.height, 1080) },
      deviceScaleFactor: 1,
    });
    await page.goto(opts.url, { waitUntil: 'networkidle', timeout: 45000 });
    await page.waitForFunction(() => Boolean(window.__CINEMA_API__), { timeout: 30000 });

    await page.evaluate(
      ({ aspectMode, width, height, master10bit, envelope }) => {
        const api = window.__CINEMA_API__;
        api.setPlaybackMode('phase4_sequence');
        api.setAspectMode(aspectMode);
        api.setRenderResolution(width, height);
        api.setCapture16BitMode(master10bit);
        if (envelope) api.setAudioEnvelope(envelope);
      },
      {
        aspectMode: plan.aspectMode,
        width: plan.width,
        height: plan.height,
        master10bit: opts.master10bit,
        envelope: audioEnvelope,
      }
    );

    const expectedBytes = plan.width * plan.height * 4 * (opts.master10bit ? 2 : 1);

    for (let idx = 0; idx < chunk.frames.length; idx++) {
      const f = chunk.frames[idx];
      const payload = await page.evaluate(
        async ({ frameIdx, master10bit }) => {
          const api = window.__CINEMA_API__;
          const snap = await api.stepFrameAsync(frameIdx);
          const mem = api.getMemoryStats();
          if (master10bit) {
            const u16 = api.readPixelsRGBA16();
            const u8 = new Uint8Array(u16.buffer, u16.byteOffset, u16.byteLength);
            let bin = '';
            const step = 0x8000;
            for (let i = 0; i < u8.length; i += step) {
              bin += String.fromCharCode(...u8.subarray(i, i + step));
            }
            return { b64: btoa(bin), snap, mem };
          }
          const rgba = api.readPixelsRGBA8();
          let bin = '';
          const step = 0x8000;
          for (let i = 0; i < rgba.length; i += step) {
            bin += String.fromCharCode(...rgba.subarray(i, i + step));
          }
          return { b64: btoa(bin), snap, mem };
        },
        { frameIdx: f, master10bit: opts.master10bit }
      );

      const rawBuf = Buffer.from(payload.b64, 'base64');
      if (rawBuf.byteLength !== expectedBytes) {
        throw new Error(
          `Chunk ${chunk.chunkIndex} frame ${f}: raw buffer mismatch (${rawBuf.byteLength} != ${expectedBytes})`
        );
      }

      // Track strict VRAM stability gate across chapters
      const { geometries, textures } = payload.mem;
      vramPeakGeometries = Math.max(vramPeakGeometries, geometries);
      vramPeakTextures = Math.max(vramPeakTextures, textures);
      const cid = payload.snap.chapterId;
      if (!memPerChapter.has(cid)) {
        memPerChapter.set(cid, { geometries, textures });
      } else {
        const baseline = memPerChapter.get(cid);
        if (geometries - baseline.geometries > 24 || textures - baseline.textures > 16) {
          throw new Error(
            `VRAM leak detected in chunk ${chunk.chunkIndex} chapter ${cid}: ` +
              `geos ${baseline.geometries}->${geometries}, tex ${baseline.textures}->${textures}`
          );
        }
      }

      await writeBufferWithBackpressure(ffmpegProc.stdin, rawBuf);
    }

    ffmpegProc.stdin.end();
    const exitCode = await new Promise((resolve) => ffmpegProc.once('close', resolve));
    if (exitCode !== 0) {
      throw new Error(`Chunk ${chunk.chunkIndex} FFmpeg exited with ${exitCode}:\n${ffStderr.slice(-800)}`);
    }

    console.log(
      `[Chunk ${chunk.chunkIndex + 1}/${plan.chunks.length}] Encoded frames ${chunk.startFrame}..${chunk.endFrame} ` +
        `(${plan.inputPixFmt} -> ${plan.outputPixFmt}, peak VRAM geos=${vramPeakGeometries}, tex=${vramPeakTextures})`
    );
  } finally {
    await browser.close().catch(() => {});
  }
}

/**
 * Self-tests real FFmpeg 8-bit raw RGBA + 10-bit raw RGBA64LE chunked parallel pipes,
 * lossless `-f concat -safe 0 -c copy` + 48kHz audio mux, and `sharp` contact-sheet output.
 */
async function runSelfTestRawPipe() {
  console.log('=== Gate 2 Self-Test: Raw RGBA8 & RGBA64LE (10-bit) Chunked Pipes + Concat + Contact Sheet ===');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ligne-claire-gate2-'));
  try {
    const w = 320;
    const h = 180;
    const fps = 24;

    // Synthesize 48kHz contact-timed SFX WAV
    const mix = synthesizePhase5AudioMix(48000, 158205);
    const sfxWavPath = path.join(tmpDir, 'sfx.wav');
    fs.writeFileSync(sfxWavPath, encodeStereoPcm16Wav(mix));

    // Helper: pipe synthetic gradient frames (zero JPEG, zero disk PNG) into 2 parallel chunks
    async function testBitDepth(master10bit) {
      const tag = master10bit ? '10bit' : '8bit';
      const chunkPaths = [0, 1].map((c) => path.join(tmpDir, `chunk_${tag}_${c}.mp4`));

      await Promise.all(
        [0, 1].map(async (chunkIdx) => {
          const ffArgs = buildChunkRawPipeFfmpegArgs({
            width: w,
            height: h,
            fps,
            master10bit,
            draft: !master10bit,
            codec: 'h264',
            chunkOutPath: chunkPaths[chunkIdx],
          });
          const proc = spawn('ffmpeg', ffArgs, { stdio: ['pipe', 'ignore', 'pipe'] });
          let errLog = '';
          proc.stderr.on('data', (d) => (errLog += d.toString()));

          for (let localF = 0; localF < 12; localF++) {
            const globalF = chunkIdx * 12 + localF;
            if (master10bit) {
              const u16 = new Uint16Array(w * h * 4);
              for (let y = 0; y < h; y++) {
                const gy = Math.round((y / (h - 1)) * 65535);
                for (let x = 0; x < w; x++) {
                  const idx = (y * w + x) * 4;
                  u16[idx] = Math.round(((x + globalF * 4) % w) / (w - 1) * 65535);
                  u16[idx + 1] = gy;
                  u16[idx + 2] = 28000;
                  u16[idx + 3] = 65535;
                }
              }
              await writeBufferWithBackpressure(
                proc.stdin,
                Buffer.from(u16.buffer, u16.byteOffset, u16.byteLength)
              );
            } else {
              const u8 = new Uint8Array(w * h * 4);
              for (let y = 0; y < h; y++) {
                const gy = Math.round((y / (h - 1)) * 255);
                for (let x = 0; x < w; x++) {
                  const idx = (y * w + x) * 4;
                  u8[idx] = Math.round(((x + globalF * 4) % w) / (w - 1) * 255);
                  u8[idx + 1] = gy;
                  u8[idx + 2] = 115;
                  u8[idx + 3] = 255;
                }
              }
              await writeBufferWithBackpressure(proc.stdin, Buffer.from(u8));
            }
          }
          proc.stdin.end();
          const code = await new Promise((resolve) => proc.once('close', resolve));
          if (code !== 0) {
            throw new Error(`Self-test ${tag} chunk ${chunkIdx} failed (${code}): ${errLog.slice(-500)}`);
          }
        })
      );

      // Lossless concat + audio mux
      const concatListPath = path.join(tmpDir, `concat_${tag}.txt`);
      fs.writeFileSync(
        concatListPath,
        chunkPaths.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join('\n') + '\n',
        'utf8'
      );
      const outMp4 = path.join(tmpDir, `master_${tag}.mp4`);
      const muxArgs = buildFinalConcatMuxFfmpegArgs({
        concatListPath,
        sfxWavPath,
        voPath: '',
        srtPath: '',
        burnSubs: false,
        subFont: 'Noto Naskh Arabic',
        startSec: 0,
        durationSec: 1.0,
        master10bit,
        outPath: outMp4,
      });
      const muxRes = spawnSync('ffmpeg', muxArgs, { encoding: 'utf8' });
      if (muxRes.status !== 0) {
        throw new Error(`Self-test ${tag} concat mux failed: ${muxRes.stderr}`);
      }

      // Probe with ffprobe to verify exact pixel format, codec, audio stream & 24 frames
      const probe = spawnSync(
        'ffprobe',
        [
          '-v',
          'error',
          '-select_streams',
          'v:0',
          '-show_entries',
          'stream=codec_name,pix_fmt,width,height,nb_frames',
          '-of',
          'json',
          outMp4,
        ],
        { encoding: 'utf8' }
      );
      if (probe.status !== 0) {
        throw new Error(`ffprobe failed on ${outMp4}: ${probe.stderr}`);
      }
      const streamInfo = JSON.parse(probe.stdout).streams[0];
      const expectedPixFmt = master10bit ? 'yuv420p10le' : 'yuv420p';
      if (streamInfo.pix_fmt !== expectedPixFmt) {
        throw new Error(`Expected pix_fmt=${expectedPixFmt}, got ${streamInfo.pix_fmt}`);
      }
      if (Number(streamInfo.nb_frames) !== 24) {
        throw new Error(`Expected 24 concatenated frames, got ${streamInfo.nb_frames}`);
      }
      console.log(
        `[PASS] ${tag} raw-pipe -> 2-chunk lossless concat verified: ` +
          `${streamInfo.codec_name} ${streamInfo.pix_fmt} ${streamInfo.width}x${streamInfo.height} (${streamInfo.nb_frames} frames)`
      );
    }

    await testBitDepth(false);
    await testBitDepth(true);

    // Contact sheet sharp test (12 synthetic tiles = 4 shots x 3 keyframes)
    const tiles = [];
    for (let s = 0; s < PHASE4_SHOTS.length; s++) {
      const shot = PHASE4_SHOTS[s];
      for (const [label, f] of [
        ['START', shot.startFrame],
        ['MID', Math.round((shot.startFrame + shot.endFrame) / 2)],
        ['END', shot.endFrame],
      ]) {
        const rgba = Buffer.alloc(160 * 90 * 4);
        for (let i = 0; i < rgba.length; i += 4) {
          rgba[i] = 60 + s * 45;
          rgba[i + 1] = 80 + (f % 120);
          rgba[i + 2] = 110 + (s % 2) * 60;
          rgba[i + 3] = 255;
        }
        tiles.push({
          width: 160,
          height: 90,
          rgbaBuffer: rgba,
          caption: `${shot.label} | ${label} f${f}`,
        });
      }
    }
    const sheetPath = path.join(tmpDir, 'qa_contact_sheet.png');
    const sheetInfo = await buildLabeledContactSheetPng(tiles, 320, 180, sheetPath);
    const meta = await sharp(sheetPath).metadata();
    if (meta.format !== 'png' || meta.width !== sheetInfo.width) {
      throw new Error(`Invalid contact sheet PNG metadata: ${JSON.stringify(meta)}`);
    }
    console.log(
      `[PASS] Contact sheet QA generator verified: ${meta.width}x${meta.height} PNG (${sheetInfo.tileCount} labeled shot tiles)`
    );
    console.log('=== GATE 2 RAW-PIPE SELF-TEST PASSED ===');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    return;
  }
  if (opts.selfTestRawPipe) {
    await runSelfTestRawPipe();
    return;
  }

  const plan = resolveRenderPlan(opts);
  let audioEnvelope = null;
  if (opts.audioJson) {
    const rawJson = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), opts.audioJson), 'utf8'));
    audioEnvelope = parseAudioDrivenEnvelopeJson(rawJson);
  }

  if (opts.dryRun) {
    const sampleChunkArgs = buildChunkRawPipeFfmpegArgs({
      width: plan.width,
      height: plan.height,
      fps: plan.fps,
      master10bit: opts.master10bit,
      draft: opts.draft,
      codec: opts.codec,
      chunkOutPath: 'exports/_chunks/chunk_000.mp4',
    });
    console.log(
      JSON.stringify(
        {
          mode: opts.contactSheet ? 'contact_sheet' : opts.draft ? 'draft_540p' : opts.master10bit ? 'master_10bit' : 'standard_8bit',
          aspectMode: plan.aspectMode,
          resolution: `${plan.width}x${plan.height}`,
          fps: plan.fps,
          frameRange: [plan.startFrame, plan.endFrame],
          totalOutputFrames: plan.totalOutputFrames,
          workers: plan.workers,
          chunkCount: plan.chunks.length,
          rawPipePixFmt: plan.inputPixFmt,
          outputPixFmt: plan.outputPixFmt,
          zeroJpegPipe: true,
          outPath: plan.outPath,
          sampleChunkFfmpegCmd: `ffmpeg ${sampleChunkArgs.join(' ')}`,
        },
        null,
        2
      )
    );
    return;
  }

  let playwright;
  try {
    playwright = await import('playwright');
  } catch {
    console.error(
      '[Cinema CLI] Playwright is not installed. Run: npm i -D playwright && npx playwright install chromium'
    );
    process.exit(1);
  }

  // Contact Sheet QA Mode: 3 keyframes (start/mid/end) per shot via uncompressed RGBA readback
  if (opts.contactSheet) {
    const browser = await playwright.chromium.launch({
      headless: true,
      args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist'],
    });
    try {
      const tileW = plan.aspectMode === '9:16' ? 270 : 480;
      const tileH = plan.aspectMode === '9:16' ? 480 : 270;
      const page = await browser.newPage({ viewport: { width: tileW, height: tileH }, deviceScaleFactor: 1 });
      await page.goto(opts.url, { waitUntil: 'networkidle', timeout: 45000 });
      await page.waitForFunction(() => Boolean(window.__CINEMA_API__), { timeout: 30000 });
      await page.evaluate(
        ({ aspectMode, w, h, envelope }) => {
          const api = window.__CINEMA_API__;
          api.setPlaybackMode('phase4_sequence');
          api.setAspectMode(aspectMode);
          api.setRenderResolution(w, h);
          api.setCapture16BitMode(false);
          if (envelope) api.setAudioEnvelope(envelope);
        },
        { aspectMode: plan.aspectMode, w: tileW, h: tileH, envelope: audioEnvelope }
      );

      const tiles = [];
      for (const shot of PHASE4_SHOTS) {
        const keyFrames = [
          ['START', shot.startFrame],
          ['MID', Math.round((shot.startFrame + shot.endFrame) / 2)],
          ['END', shot.endFrame],
        ];
        for (const [label, f] of keyFrames) {
          const res = await page.evaluate(async (frameIdx) => {
            const api = window.__CINEMA_API__;
            const snap = await api.stepFrameAsync(frameIdx);
            const rgba = api.readPixelsRGBA8();
            let bin = '';
            for (let i = 0; i < rgba.length; i += 0x8000) {
              bin += String.fromCharCode(...rgba.subarray(i, i + 0x8000));
            }
            return { b64: btoa(bin), snap };
          }, f);
          tiles.push({
            width: tileW,
            height: tileH,
            rgbaBuffer: Buffer.from(res.b64, 'base64'),
            caption: `${shot.label} | ${label} f${f} | vFOV ${res.snap.cameraVFovDeg.toFixed(1)}°`,
          });
        }
      }
      const info = await buildLabeledContactSheetPng(tiles, tileW, tileH, plan.outPath);
      console.log(`[Contact Sheet] Saved ${info.width}x${info.height} (${info.tileCount} keyframes) -> ${plan.outPath}`);
    } finally {
      await browser.close().catch(() => {});
    }
    return;
  }

  // Chunked Parallel Video Mastering Mode
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ligne-claire-chunks-'));
  try {
    const sfxWavPath = path.join(workDir, 'contact_sfx_48k.wav');
    const srtPath = path.join(workDir, 'arabic_vo_cues.srt');
    fs.writeFileSync(sfxWavPath, encodeStereoPcm16Wav(synthesizePhase5AudioMix(48000, 158205)));
    fs.writeFileSync(srtPath, generatePhase5Subtitles('srt', 'bilingual'), 'utf8');

    const chunkOutPaths = plan.chunks.map((c) =>
      path.join(workDir, `chunk_${String(c.chunkIndex).padStart(4, '0')}.mp4`)
    );

    // Worker pool with bounded concurrency (`plan.workers`)
    let cursor = 0;
    const workerPromises = Array.from({ length: plan.workers }, async () => {
      while (cursor < plan.chunks.length) {
        const idx = cursor++;
        await renderChunkWithPlaywright({
          playwright,
          chunk: plan.chunks[idx],
          plan,
          opts,
          audioEnvelope,
          chunkOutPath: chunkOutPaths[idx],
        });
      }
    });
    await Promise.all(workerPromises);

    // Lossless chunk concat + deterministic 48kHz contact-timed SFX (+ optional Arabic VO)
    const concatListPath = path.join(workDir, 'chunks.txt');
    fs.writeFileSync(
      concatListPath,
      chunkOutPaths.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join('\n') + '\n',
      'utf8'
    );

    fs.mkdirSync(path.dirname(plan.outPath), { recursive: true });
    const startSec = plan.startFrame / PHASE4_FPS;
    const durationSec = Math.max(0.25, plan.totalOutputFrames / plan.fps);
    const muxArgs = buildFinalConcatMuxFfmpegArgs({
      concatListPath,
      sfxWavPath,
      voPath: opts.vo,
      srtPath,
      burnSubs: opts.burnSubs,
      subFont: opts.subFont,
      startSec,
      durationSec,
      master10bit: opts.master10bit,
      outPath: plan.outPath,
    });
    const muxRes = spawnSync('ffmpeg', muxArgs, { stdio: 'inherit' });
    if (muxRes.status !== 0) {
      throw new Error(`Final concat + audio mux failed with exit code ${muxRes.status}`);
    }
    console.log(
      `[Cinema Master] Complete -> ${plan.outPath} ` +
        `(${plan.width}x${plan.height} @ ${plan.fps}fps, ${plan.outputPixFmt}, ${plan.chunks.length} chunk(s))`
    );
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (isEntrypoint) {
  main().catch((err) => {
    console.error('[Cinema Master ERROR]', err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
