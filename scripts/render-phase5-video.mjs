#!/usr/bin/env node
/**
 * Phase 5 — Deterministic Playwright + FFmpeg 1080p/4K H.264 Render Pipeline
 * ===========================================================================
 * Steps `window.__STEP__(frame)` across frames 0..360 (15.0s @ 24fps), writes
 * lossless PNG frames, synthesizes the exact 48kHz contact-timed SFX `.wav`
 * and bilingual Arabic/English `.srt` cues, and muxes a crisp H.264 `.mp4`
 * via FFmpeg (with optional external Arabic VO track mixing & subtitle burn-in).
 *
 * Usage:
 *   node scripts/render-phase5-video.mjs --preset 1080p --url http://localhost:3000 --out exports/ligne_claire_1080p.mp4
 *   node scripts/render-phase5-video.mjs --preset 4k --vo audio/arabic_vo.wav --burn-subs
 *   node scripts/render-phase5-video.mjs --dry-run
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  encodeStereoPcm16Wav,
  generatePhase5Subtitles,
  synthesizePhase5AudioMix,
} from '../src/ligneClaire/phase5AudioEngine.ts';
import { PHASE4_FPS, PHASE4_TOTAL_FRAMES } from '../src/ligneClaire/phase4Timeline.ts';

function parseArgs(argv) {
  const args = {
    preset: '1080p',
    url: 'http://localhost:3000',
    out: 'exports/ligne_claire_1080p.mp4',
    vo: '',
    burnSubs: false,
    subFont: 'Noto Naskh Arabic',
    dryRun: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--preset' && argv[i + 1]) args.preset = argv[++i];
    else if (a === '--url' && argv[i + 1]) args.url = argv[++i];
    else if (a === '--out' && argv[i + 1]) args.out = argv[++i];
    else if (a === '--vo' && argv[i + 1]) args.vo = argv[++i];
    else if (a === '--sub-font' && argv[i + 1]) args.subFont = argv[++i];
    else if (a === '--burn-subs') args.burnSubs = true;
    else if (a === '--dry-run') args.dryRun = true;
  }
  return args;
}

function buildFfmpegArgs({ framesDir, sfxWavPath, srtPath, voPath, outPath, burnSubs, subFont }) {
  const args = [
    '-y',
    '-framerate',
    String(PHASE4_FPS),
    '-i',
    path.join(framesDir, 'frame_%04d.png'),
    '-i',
    sfxWavPath,
  ];

  const hasVo = Boolean(voPath && fs.existsSync(voPath));
  if (hasVo) {
    args.push('-i', voPath);
  }

  const filterParts = [];
  if (burnSubs) {
    const safeFont = (subFont || 'Noto Naskh Arabic').replace(/[':,]/g, '');
    const escapedSrt = srtPath.replace(/\\/g, '/').replace(/:/g, '\\:');
    const style = `FontName=${safeFont},FontSize=24,PrimaryColour=&H0099D3F2,OutlineColour=&H00191115,BackColour=&H7810141D,Outline=2,Shadow=1,Alignment=2,MarginV=34`;
    filterParts.push(`subtitles='${escapedSrt}':force_style='${style}'`);
  }

  if (hasVo) {
    // Duck contact-timed SFX bed cleanly under Arabic VO track
    args.push(
      '-filter_complex',
      '[1:a]volume=0.72[sfx];[2:a]volume=1.05[vo];[sfx][vo]amix=inputs=2:duration=first:dropout_transition=2[aout]'
    );
    args.push('-map', '0:v:0', '-map', '[aout]');
  } else {
    args.push('-map', '0:v:0', '-map', '1:a:0');
  }

  if (filterParts.length > 0) {
    args.push('-vf', filterParts.join(','));
  }

  args.push(
    '-c:v',
    'libx264',
    '-preset',
    'slow',
    '-crf',
    '16',
    '-pix_fmt',
    'yuv420p',
    '-movflags',
    '+faststart',
    '-c:a',
    'aac',
    '-b:a',
    '192k',
    outPath
  );
  return args;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const width = opts.preset === '4k' ? 3840 : 1920;
  const height = opts.preset === '4k' ? 2160 : 1080;

  const outPath = path.resolve(process.cwd(), opts.out);
  const workDir = path.resolve(process.cwd(), 'exports', `_phase5_work_${opts.preset}`);
  const framesDir = path.join(workDir, 'frames');
  const sfxWavPath = path.join(workDir, 'contact_sfx_48k.wav');
  const srtPath = path.join(workDir, 'arabic_vo_cues.srt');

  fs.mkdirSync(framesDir, { recursive: true });
  fs.mkdirSync(path.dirname(outPath), { recursive: true });

  // 1) Synthesize deterministic 48kHz contact-timed SFX WAV & Arabic/English SRT cues
  const mix = synthesizePhase5AudioMix(48000, 158205);
  const wavBytes = encodeStereoPcm16Wav(mix);
  fs.writeFileSync(sfxWavPath, wavBytes);
  fs.writeFileSync(srtPath, generatePhase5Subtitles('srt', 'bilingual'), 'utf8');

  const ffmpegArgs = buildFfmpegArgs({
    framesDir,
    sfxWavPath,
    srtPath,
    voPath: opts.vo,
    outPath,
    burnSubs: opts.burnSubs,
    subFont: opts.subFont,
  });

  console.log(`[Phase 5] Synthesized contact-timed SFX WAV (${(wavBytes.length / 1024).toFixed(1)} KB) -> ${sfxWavPath}`);
  console.log(`[Phase 5] Generated Arabic/English VO SRT -> ${srtPath}`);

  if (opts.dryRun) {
    console.log(`[Phase 5 DRY-RUN] Viewport: ${width}x${height} @ ${PHASE4_FPS}fps (${PHASE4_TOTAL_FRAMES + 1} frames)`);
    console.log(`[Phase 5 DRY-RUN] FFmpeg command:\n  ffmpeg ${ffmpegArgs.join(' ')}`);
    return;
  }

  // 2) Step deterministic window.__STEP__(frame) via Playwright Chromium
  let playwright;
  try {
    playwright = await import('playwright');
  } catch {
    console.error('[Phase 5] Playwright is not installed. Run: npm i -D playwright && npx playwright install chromium');
    process.exit(1);
  }

  const browser = await playwright.chromium.launch({
    headless: true,
    args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist'],
  });
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  await page.goto(opts.url, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => typeof window.__STEP__ === 'function', { timeout: 20000 });

  for (let f = 0; f <= PHASE4_TOTAL_FRAMES; f++) {
    await page.evaluate((frameIdx) => window.__STEP__(frameIdx), f);
    const canvas = page.locator('canvas').first();
    await canvas.screenshot({ path: path.join(framesDir, `frame_${String(f).padStart(4, '0')}.png`) });
    if (f % 24 === 0) {
      console.log(`[Phase 5] Captured frame ${f}/${PHASE4_TOTAL_FRAMES}`);
    }
  }
  await browser.close();

  // 3) Encode lossless PNGs + 48kHz contact-timed SFX (+ optional Arabic VO) via FFmpeg
  const res = spawnSync('ffmpeg', ffmpegArgs, { stdio: 'inherit' });
  if (res.status !== 0) {
    console.error('[Phase 5] FFmpeg encoding failed. Ensure ffmpeg is on PATH.');
    process.exit(res.status ?? 1);
  }
  console.log(`[Phase 5] Render complete -> ${outPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
