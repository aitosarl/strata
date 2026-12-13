#!/usr/bin/env node
/**
 * One-Command Long-Form Film Production Orchestrator
 * Usage:
 *   npx tsx scripts/film/build-film.mjs <projectDir> [--segments 0,1] [--draft | --master] \
 *     [--workers 4] [--recycle-every 300] [--engine auto|playwright|raster]
 *
 * Pipeline per segment:
 *   1. sync-vo.mjs      -> seg_XX_locked.json + .srt + .vtt (zero-code real VO override or placeholder)
 *   2. render-segment   -> frames/frame_%06d.png (resumable, per-shot hashed, page-recycled)
 *   3. compose-segment  -> seg_XX_video.mp4 (pure FFmpeg transitions & depthPost)
 *   4. mix-audio        -> seg_XX_audio.wav + seg_XX_final.mp4 (5-bus, -14 LUFS, A/V parity <=0.05s)
 *   5. qa-final-cut     -> contact_sheet.png + qa_report.json (motion, black/flash, loudness, parity)
 *
 * Final Assembly:
 *   FFmpeg concat demuxer -> final/<filmId>_{master_1080p|draft_360p}.mp4 + final/qa_report.json
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { probeMedia } from './compose-segment.mjs';

function parseArgs(argv) {
  const args = {
    projectDir: '',
    segments: null,
    draft: false,
    workers: 4,
    recycleEvery: 300,
    engine: '',
  };
  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i];
    if (!tok.startsWith('--') && !args.projectDir) args.projectDir = tok;
    else if (tok === '--segments') {
      args.segments = String(argv[++i])
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    } else if (tok === '--draft') args.draft = true;
    else if (tok === '--master') args.draft = false;
    else if (tok === '--workers') args.workers = Math.max(1, Number(argv[++i]) || 4);
    else if (tok === '--recycle-every') args.recycleEvery = Math.max(10, Number(argv[++i]) || 300);
    else if (tok === '--engine') args.engine = argv[++i] || '';
  }
  return args;
}

function runStep(label, script, stepArgs) {
  console.log(`\n[build-film] >>> ${label}`);
  const out = execFileSync('npx', ['tsx', script, ...stepArgs], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const lines = out.trim().split('\n');
  for (let i = lines.length - 1; i >= 0; i--) {
    const candidate = lines.slice(i).join('\n');
    try {
      return JSON.parse(candidate);
    } catch {
      // walk backwards to find JSON block start
    }
  }
  return { raw: out.trim() };
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.projectDir) {
    console.error('Usage: build-film.mjs <projectDir> [--segments 0,1] [--draft | --master]');
    process.exit(1);
  }

  const projectDir = path.resolve(args.projectDir);
  const segDir = path.join(projectDir, 'segments');
  if (!fs.existsSync(segDir)) {
    throw new Error(`Segments directory not found: ${segDir}`);
  }

  let segFiles = fs
    .readdirSync(segDir)
    .filter((f) => /^seg_\d+\.json$/i.test(f))
    .sort();

  if (args.segments && args.segments.length > 0) {
    const wanted = new Set(
      args.segments.map((s) => `seg_${String(Number(s)).padStart(2, '0')}.json`)
    );
    segFiles = segFiles.filter((f) => wanted.has(f));
  }

  if (segFiles.length === 0) {
    throw new Error(`No matching segment JSON files found in ${segDir}`);
  }

  const modeTag = args.draft ? 'draft' : 'master';
  if (!args.draft && args.engine === 'raster') {
    throw new Error('[build-film] --master mode forbids --engine raster; real Three.js WebGL via --engine playwright is mandatory.');
  }
  const effectiveEngine = args.draft ? (args.engine || 'auto') : 'playwright';
  const segmentReports = [];
  const finalSegmentVideos = [];
  let filmId = path.basename(projectDir);

  for (const file of segFiles) {
    const segPath = path.join(segDir, file);
    const rawSeg = JSON.parse(fs.readFileSync(segPath, 'utf8'));
    filmId = rawSeg.filmId || filmId;
    const segId = rawSeg.segmentId || path.basename(file, '.json');

    const renderDir = path.join(projectDir, 'renders', `${segId}_${modeTag}`);
    fs.mkdirSync(renderDir, { recursive: true });

    const lockedPath = path.join(renderDir, `${segId}_locked.json`);
    const srtPath = path.join(renderDir, `${segId}.srt`);
    const vttPath = path.join(renderDir, `${segId}.vtt`);
    const videoOnlyPath = path.join(renderDir, `${segId}_video.mp4`);
    const audioWavPath = path.join(renderDir, `${segId}_audio.wav`);
    const finalSegPath = path.join(renderDir, `${segId}_final.mp4`);
    const qaReportPath = path.join(renderDir, 'qa_report.json');
    const contactSheetPath = path.join(renderDir, 'contact_sheet.png');

    // 1. Sync VO
    const voRes = runStep(`${segId}: sync-vo`, 'scripts/film/sync-vo.mjs', [
      segPath,
      '--project', projectDir,
      '--out', lockedPath,
      '--srt', srtPath,
      '--vtt', vttPath,
    ]);

    // 2. Render frames (resumable, page-recycled)
    const renderArgs = [
      lockedPath,
      '--out', renderDir,
      '--resume',
      '--workers', String(args.workers),
      '--recycle-every', String(args.recycleEvery),
      '--engine', effectiveEngine,
    ];
    if (args.draft) {
      renderArgs.push('--draft');
    } else {
      renderArgs.push('--master', '--width', String(rawSeg.width || 1920), '--height', String(rawSeg.height || 1080), '--fps', String(rawSeg.fps || 24));
    }
    const renderRes = runStep(`${segId}: render-segment (${modeTag} / ${effectiveEngine})`, 'scripts/film/render-segment.mjs', renderArgs);

    // 3. Compose video transitions via pure FFmpeg
    const composeArgs = [lockedPath, '--in', renderDir, '--out', videoOnlyPath];
    if (args.draft) composeArgs.push('--draft');
    const composeRes = runStep(`${segId}: compose-segment`, 'scripts/film/compose-segment.mjs', composeArgs);

    // 4. Mix 5-bus audio & mux final segment MP4
    const mixRes = runStep(`${segId}: mix-audio`, 'scripts/film/mix-audio.mjs', [
      lockedPath,
      '--project', projectDir,
      '--video', videoOnlyPath,
      '--out-audio', audioWavPath,
      '--out-final', finalSegPath,
    ]);

    // 5. Automated final-cut QA & contact sheet
    const qaRes = runStep(`${segId}: qa-final-cut`, 'scripts/film/qa-final-cut.mjs', [
      lockedPath,
      '--video', finalSegPath,
      '--render-dir', renderDir,
      '--mode', modeTag,
      '--out-report', qaReportPath,
      '--out-sheet', contactSheetPath,
    ]);

    finalSegmentVideos.push(finalSegPath);
    segmentReports.push({
      segmentId: segId,
      mode: modeTag,
      vo: voRes,
      render: renderRes,
      compose: composeRes,
      mix: mixRes,
      qa: qaRes,
    });
  }

  // Final Assembly via FFmpeg concat demuxer
  const finalDir = path.join(projectDir, 'final');
  fs.mkdirSync(finalDir, { recursive: true });
  const masterName = args.draft ? `${filmId}_draft_360p.mp4` : `${filmId}_master_1080p.mp4`;
  const masterPath = path.join(finalDir, masterName);

  if (finalSegmentVideos.length === 1) {
    fs.copyFileSync(finalSegmentVideos[0], masterPath);
  } else {
    const concatList = path.join(finalDir, `concat_${modeTag}.txt`);
    const lines = finalSegmentVideos.map((p) => `file '${path.resolve(p).replace(/'/g, "'\\''")}'`);
    fs.writeFileSync(concatList, `${lines.join('\n')}\n`);
    execFileSync(
      'ffmpeg',
      [
        '-y', '-loglevel', 'error',
        '-f', 'concat',
        '-safe', '0',
        '-i', concatList,
        '-c', 'copy',
        '-movflags', '+faststart',
        masterPath,
      ],
      { stdio: 'inherit' }
    );
  }

  const finalProbe = probeMedia(masterPath);
  const vStream = (finalProbe.streams ?? []).find((s) => s.codec_type === 'video');
  const aStream = (finalProbe.streams ?? []).find((s) => s.codec_type === 'audio');
  const vDur = Number(vStream?.duration ?? finalProbe.format?.duration ?? 0);
  const aDur = Number(aStream?.duration ?? 0);
  const avParityDiffSec = Math.abs(vDur - aDur);

  const resolvedEngine = segmentReports[0]?.render?.engine ?? segmentReports[0]?.qa?.engine ?? 'unknown';
  const allMasterPlaywright = args.draft || segmentReports.every((r) => r.render?.engine === 'playwright');
  const passed = segmentReports.every((r) => r.qa?.passed) && avParityDiffSec <= 0.05 && allMasterPlaywright;

  const summary = {
    ok: passed,
    passed,
    engine: resolvedEngine,
    filmId,
    mode: modeTag,
    masterVideoPath: masterPath,
    resolution: vStream ? `${vStream.width}x${vStream.height}` : 'unknown',
    videoDurationSec: Number(vDur.toFixed(4)),
    audioDurationSec: Number(aDur.toFixed(4)),
    avParityDiffSec: Number(avParityDiffSec.toFixed(4)),
    segments: segmentReports,
  };

  const finalQaPath = path.join(finalDir, `qa_report_${modeTag}.json`);
  fs.writeFileSync(finalQaPath, JSON.stringify(summary, null, 2));
  console.log('\n[build-film] COMPLETE:');
  console.log(JSON.stringify({
    ok: summary.ok,
    passed: summary.passed,
    engine: summary.engine,
    masterVideoPath: summary.masterVideoPath,
    resolution: summary.resolution,
    videoDurationSec: summary.videoDurationSec,
    audioDurationSec: summary.audioDurationSec,
    avParityDiffSec: summary.avParityDiffSec,
    qaReportPath: finalQaPath,
    contactSheets: segmentReports.map((s) => s.qa?.contactSheetPath),
  }, null, 2));

  if (!summary.ok) process.exit(1);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}
