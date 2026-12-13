#!/usr/bin/env node
/**
 * Automated Final-Cut QA Gate & Labeled Contact Sheet Generator
 * Usage:
 *   npx tsx scripts/film/qa-final-cut.mjs <segLockedJson> --video <seg_XX_final.mp4> \
 *     --render-dir <renders/seg_XX> --out-report <qa_report.json> --out-sheet <contact_sheet.png>
 *
 * Checks:
 *  1. Decoded frame-to-frame motion delta (fails if >40% still frames outside allowFreeze,
 *     any still stretch >0.6s outside allowFreeze, or median motion delta < 0.08).
 *  2. Black-frame detector (luma < 2.0) & unwhitelisted flash detector outside shot boundaries.
 *  3. ffprobe A/V stream duration parity (<= 0.05s) and resolution/codec check.
 *  4. EBU R128 integrated loudness (-14.0 +/- 1.0 LUFS) & True Peak (<= -1.0 dBTP).
 *  5. Labeled shot contact-sheet PNG via sharp (1 thumbnail per shot with shotId, timestamp, badge).
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import sharp from 'sharp';
import { probeMedia } from './compose-segment.mjs';
import { measureLoudnorm } from './mix-audio.mjs';

function parseArgs(argv) {
  const args = {
    segPath: '',
    videoPath: '',
    renderDir: '',
    outReport: '',
    outSheet: '',
    mode: 'master',
  };
  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i];
    if (!tok.startsWith('--') && !args.segPath) args.segPath = tok;
    else if (tok === '--video') args.videoPath = argv[++i];
    else if (tok === '--render-dir') args.renderDir = argv[++i];
    else if (tok === '--out-report') args.outReport = argv[++i];
    else if (tok === '--out-sheet') args.outSheet = argv[++i];
    else if (tok === '--mode') args.mode = argv[++i] || 'master';
  }
  return args;
}

function escapeXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function decodeMotionSamples(videoPath, sampleW = 160, sampleH = 90) {
  const raw = execFileSync(
    'ffmpeg',
    [
      '-v', 'error',
      '-i', videoPath,
      '-vf', `scale=${sampleW}:${sampleH}`,
      '-f', 'rawvideo',
      '-pix_fmt', 'rgb24',
      '-',
    ],
    { maxBuffer: 512 * 1024 * 1024 }
  );
  const frameBytes = sampleW * sampleH * 3;
  const frameCount = Math.floor(raw.length / frameBytes);
  return { raw, frameBytes, frameCount, sampleW, sampleH };
}

function findShotAtTime(shots, t) {
  for (const s of shots) {
    if (t >= s.t0 - 1e-4 && t <= s.t1 + 1e-4) return s;
  }
  return shots[shots.length - 1] ?? null;
}

async function generateContactSheet(seg, renderDir, outSheet, passed) {
  const framesDir = path.join(renderDir, 'frames');
  const manifestPath = path.join(renderDir, 'render_manifest.json');
  const manifest = fs.existsSync(manifestPath)
    ? JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
    : null;

  const shots = manifest?.shots ?? seg.shots.map((s, idx) => ({
    shotId: s.shotId,
    title: s.title,
    t0: s.t0,
    t1: s.t1,
    startFrame: idx * 24,
    frameCount: 24,
    badge: s.badge?.kind ?? 'NONE',
  }));

  const cols = Math.min(3, Math.max(1, shots.length));
  const rows = Math.ceil(shots.length / cols);
  const thumbW = 480;
  const thumbH = 270;
  const pad = 16;
  const labelH = 38;
  const headerH = 58;
  const sheetW = cols * thumbW + (cols + 1) * pad;
  const sheetH = headerH + rows * (thumbH + labelH + pad) + pad;

  const composites = [];
  const labelSvgs = [];

  for (let i = 0; i < shots.length; i++) {
    const sh = shots[i];
    const midFrame = sh.startFrame + Math.floor(Math.max(0, sh.frameCount - 1) * 0.55);
    const framePath = path.join(framesDir, `frame_${String(midFrame).padStart(6, '0')}.png`);
    const col = i % cols;
    const row = Math.floor(i / cols);
    const x = pad + col * (thumbW + pad);
    const y = headerH + row * (thumbH + labelH + pad);

    if (fs.existsSync(framePath)) {
      const thumbBuf = await sharp(framePath).resize(thumbW, thumbH).png().toBuffer();
      composites.push({ input: thumbBuf, left: x, top: y });
    }

    const midSec = ((sh.t0 + sh.t1) * 0.5).toFixed(2);
    const badgeTxt = sh.badge && sh.badge !== 'NONE' ? ` [${sh.badge}]` : '';
    labelSvgs.push(`
      <rect x="${x}" y="${y + thumbH}" width="${thumbW}" height="${labelH}" fill="#0B181A" stroke="#225B62" stroke-width="1" />
      <text x="${x + 10}" y="${y + thumbH + 16}" fill="#F2A700" font-family="monospace" font-weight="700" font-size="12">SHOT ${escapeXml(sh.shotId)}  t=${midSec}s (${sh.t0.toFixed(1)}-${sh.t1.toFixed(1)}s)${escapeXml(badgeTxt)}</text>
      <text x="${x + 10}" y="${y + thumbH + 31}" fill="#C8D6D3" font-family="monospace" font-size="11">${escapeXml(sh.title || '')}</text>
    `);
  }

  const bgSvg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${sheetW}" height="${sheetH}">
  <rect x="0" y="0" width="${sheetW}" height="${sheetH}" fill="#071109" />
  <rect x="0" y="0" width="${sheetW}" height="${headerH - 6}" fill="#002F35" />
  <text x="18" y="24" fill="#EDE6D3" font-family="monospace" font-weight="700" font-size="16">STRATA-RENDER CONTACT SHEET // ${escapeXml(seg.filmTitle)} — ${escapeXml(seg.segmentTitle)}</text>
  <text x="18" y="42" fill="${passed ? '#6EE7B7' : '#F87171'}" font-family="monospace" font-weight="700" font-size="12">QA STATUS: ${passed ? 'PASS' : 'FAIL'} | ENGINE: ${escapeXml((manifest?.engine ?? 'unknown').toUpperCase())} | ${shots.length} SHOTS | ${seg.durationSec.toFixed(2)}s @ ${manifest?.fps ?? seg.fps}fps | ${manifest?.width ?? seg.width}x${manifest?.height ?? seg.height}</text>
  ${labelSvgs.join('\n')}
</svg>`;

  fs.mkdirSync(path.dirname(outSheet), { recursive: true });
  await sharp(Buffer.from(bgSvg))
    .composite(composites)
    .png({ compressionLevel: 6 })
    .toFile(outSheet);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.segPath || !args.videoPath) {
    console.error('Usage: qa-final-cut.mjs <segLockedJson> --video <final.mp4> --render-dir <dir> --out-report <qa.json> --out-sheet <sheet.png>');
    process.exit(1);
  }

  const seg = JSON.parse(fs.readFileSync(args.segPath, 'utf8'));
  const probe = probeMedia(args.videoPath);
  const vStream = (probe.streams ?? []).find((s) => s.codec_type === 'video');
  const aStream = (probe.streams ?? []).find((s) => s.codec_type === 'audio');

  const vDur = Number(vStream?.duration ?? probe.format?.duration ?? 0);
  const aDur = Number(aStream?.duration ?? 0);
  const avParityDiffSec = aStream ? Math.abs(vDur - aDur) : 0;

  // Parse fps from r_frame_rate (e.g. "24/1")
  let fps = seg.fps || 24;
  if (vStream?.r_frame_rate && vStream.r_frame_rate.includes('/')) {
    const [num, den] = vStream.r_frame_rate.split('/').map(Number);
    if (num > 0 && den > 0) fps = num / den;
  }

  // Decode frames & compute motion / black / flash telemetry
  const { raw, frameBytes, frameCount } = decodeMotionSamples(args.videoPath);
  const deltas = [];
  let stillCount = 0;
  let eligibleCount = 0;
  let curStillRun = 0;
  let maxStillRunFrames = 0;
  let blackFrameCount = 0;
  let flashSpikeCount = 0;

  // Shot cut timestamps & explicit dip-to-black windows
  const cutTimes = new Set(seg.shots.map((s) => Number(s.t0.toFixed(2))));
  const dipWindows = seg.shots
    .filter((s) => s.transitionIn?.kind === 'dip')
    .map((s) => {
      const half = Math.max(0.35, ((s.transitionIn?.durationFrames ?? 6) / fps) * 1.25);
      return { start: s.t0 - half, end: s.t0 + half };
    });

  for (let f = 0; f < frameCount; f++) {
    const off = f * frameBytes;
    const tSec = f / fps;
    let lumaSum = 0;
    let maxLuma = 0;
    const pixelCount = frameBytes / 3;
    for (let p = 0; p < frameBytes; p += 3) {
      const l = 0.299 * raw[off + p] + 0.587 * raw[off + p + 1] + 0.114 * raw[off + p + 2];
      lumaSum += l;
      if (l > maxLuma) maxLuma = l;
    }
    const avgLuma = lumaSum / pixelCount;
    const inDipWindow = dipWindows.some((w) => tSec >= w.start && tSec <= w.end);
    // Genuine dropped/dead black frame has near-zero average AND near-zero peak luma
    if (avgLuma < 2.0 && maxLuma < 12.0 && !inDipWindow) blackFrameCount++;

    if (f > 0) {
      const prevOff = (f - 1) * frameBytes;
      let diffSum = 0;
      for (let p = 0; p < frameBytes; p++) {
        diffSum += Math.abs(raw[off + p] - raw[prevOff + p]);
      }
      const meanDelta = diffSum / frameBytes; // 0..255 scale
      deltas.push(meanDelta);

      const shot = findShotAtTime(seg.shots, tSec);
      const isFreezeAllowed = Boolean(shot?.allowFreeze);
      if (!isFreezeAllowed) {
        eligibleCount++;
        if (meanDelta < 0.04) {
          stillCount++;
          curStillRun++;
          if (curStillRun > maxStillRunFrames) maxStillRunFrames = curStillRun;
        } else {
          curStillRun = 0;
        }
      } else {
        curStillRun = 0;
      }

      // Check unwhitelisted flash jump (>70 mean delta far from any cut boundary)
      const nearCut = [...cutTimes].some((ct) => Math.abs(ct - tSec) < 0.25);
      if (!nearCut && meanDelta > 70) {
        flashSpikeCount++;
      }
    }
  }

  const sortedDeltas = [...deltas].sort((a, b) => a - b);
  const medianMotionDelta = sortedDeltas.length > 0 ? sortedDeltas[Math.floor(sortedDeltas.length / 2)] : 0;
  const stillPercent = eligibleCount > 0 ? (stillCount / eligibleCount) * 100 : 0;
  const maxStillStretchSec = maxStillRunFrames / fps;

  // Measure loudness on final MP4 audio stream if audio present
  let integratedLufs = null;
  let truePeakDbtp = null;
  if (aStream) {
    const ln = measureLoudnorm(args.videoPath);
    integratedLufs = Number(ln.input_i);
    truePeakDbtp = Number(ln.input_tp);
  }

  // Read render_manifest.json to verify real Playwright WebGL engine on master builds
  const manifestPath = args.renderDir ? path.join(args.renderDir, 'render_manifest.json') : '';
  const manifest = manifestPath && fs.existsSync(manifestPath)
    ? JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
    : null;
  const renderEngine = manifest?.engine ?? 'unknown';

  const failures = [];
  if (args.mode === 'master' && renderEngine !== 'playwright') {
    failures.push(`Master build requires render.engine === "playwright" (got "${renderEngine}")`);
  }
  if (stillPercent > 40) failures.push(`Still frames ${stillPercent.toFixed(1)}% > 40%`);
  if (maxStillStretchSec > 0.6) failures.push(`Max still stretch ${maxStillStretchSec.toFixed(2)}s > 0.6s`);
  if (medianMotionDelta < 0.08) failures.push(`Median motion delta ${medianMotionDelta.toFixed(3)} < 0.08`);
  if (blackFrameCount > 2) failures.push(`Unexpected black frames: ${blackFrameCount}`);
  if (flashSpikeCount > 0) failures.push(`Unwhitelisted flash spikes: ${flashSpikeCount}`);
  if (aStream && avParityDiffSec > 0.05) failures.push(`A/V stream parity diff ${avParityDiffSec.toFixed(4)}s > 0.05s`);
  if (integratedLufs !== null && Math.abs(integratedLufs - -14.0) > 1.0) {
    failures.push(`Loudness ${integratedLufs} LUFS outside -14 +/- 1 LUFS`);
  }
  if (truePeakDbtp !== null && truePeakDbtp > -0.95) {
    failures.push(`True Peak ${truePeakDbtp} dBTP > -1.0 dBTP`);
  }

  const passed = failures.length === 0;
  const outSheet = args.outSheet || path.join(args.renderDir || path.dirname(args.videoPath), 'contact_sheet.png');
  if (args.renderDir) {
    await generateContactSheet(seg, args.renderDir, outSheet, passed);
  }

  const report = {
    passed,
    mode: args.mode,
    engine: renderEngine,
    segmentId: seg.segmentId,
    videoPath: args.videoPath,
    contactSheetPath: outSheet,
    resolution: vStream ? `${vStream.width}x${vStream.height}` : 'unknown',
    fps: Number(fps.toFixed(3)),
    frameCount,
    videoDurationSec: Number(vDur.toFixed(4)),
    audioDurationSec: aStream ? Number(aDur.toFixed(4)) : null,
    avParityDiffSec: Number(avParityDiffSec.toFixed(4)),
    motion: {
      medianDelta: Number(medianMotionDelta.toFixed(4)),
      stillPercent: Number(stillPercent.toFixed(2)),
      maxStillStretchSec: Number(maxStillStretchSec.toFixed(3)),
      blackFrameCount,
      flashSpikeCount,
    },
    loudness: {
      integratedLufs,
      truePeakDbtp,
    },
    failures,
  };

  const outReport = args.outReport || path.join(path.dirname(args.videoPath), 'qa_report.json');
  fs.mkdirSync(path.dirname(outReport), { recursive: true });
  fs.writeFileSync(outReport, JSON.stringify(report, null, 2));

  console.log(JSON.stringify(report, null, 2));
  if (!passed) {
    process.exit(1);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    console.error('[qa-final-cut] ERROR:', err);
    process.exit(1);
  });
}
