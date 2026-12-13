#!/usr/bin/env node
/**
 * Gate 1 Verification Harness:
 * 1. Renders a 30.00s (720 frames @ 24fps) test segment with --recycle-every 200
 * 2. Simulates mid-run kill + corrupt trailing PNG at frame 249, resumes with --resume
 *    and verifies zero duplicate work on valid frames + clean repair of corrupt frame
 * 3. Renders frame 100 at 1920x1080 twice in separate runs -> asserts pixel diff === 0
 * 4. Composes via compose-segment.mjs (dissolve + dip + hard) -> asserts ffprobe duration === 30.00s
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import sharp from 'sharp';
import { isValidPngFile } from './render-segment.mjs';
import { probeMedia } from './compose-segment.mjs';

function runTsx(script, args) {
  const out = execFileSync('npx', ['tsx', script, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  return JSON.parse(out.trim().split('\n').pop());
}

async function main() {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'strata-gate1-'));
  try {
    const segSpec = {
      version: 1,
      filmId: 'gate1_test',
      filmTitle: 'Gate 1 Test',
      segmentId: 'seg_gate1',
      segmentTitle: 'Gate 1 30s Determinism & Resume',
      fps: 24,
      width: 640,
      height: 360,
      seed: 19690720,
      durationSec: 30,
      shots: [
        {
          shotId: 'g1_01',
          title: 'Desk Push',
          t0: 0,
          t1: 10,
          renderMode: 'scene3d',
          setId: 'set_a_desk',
          setParams: { era: '1969', lampOn: true, blindsState: 'predawn' },
          camera: { posStart: [0, 1.45, 2.4], posEnd: [0.25, 1.35, 1.9], targetStart: [0, 1.0, 0], targetEnd: [0.1, 1.0, 0], fovStart: 42, fovEnd: 36 },
          badge: { kind: 'FICTION', corner: 'top-right' },
        },
        {
          shotId: 'g1_02',
          title: 'Map Telemetry',
          t0: 10,
          t1: 20,
          renderMode: 'screen2d',
          setId: 'set_a_desk',
          camera: { posStart: [0, 1.4, 2.2], posEnd: [0, 1.4, 2.2], targetStart: [0, 1.0, 0], targetEnd: [0, 1.0, 0] },
          screenSpec: {
            kind: 'world_map',
            title: 'BAIKONUR TELEMETRY',
            yearLabel: '1969',
            pins: [{ id: 'baikonur', label: 'BAIKONUR', x: 0.62, y: 0.41, color: 'red', pulse: true }],
            threads: [{ from: [0.51, 0.32], to: [0.62, 0.41], color: 'amber', snapAt: 0.25 }],
          },
          transitionIn: { kind: 'dissolve', durationFrames: 4 },
          badge: { kind: 'CHEAT I', corner: 'top-right' },
        },
        {
          shotId: 'g1_03',
          title: 'Deep Orbit',
          t0: 20,
          t1: 30,
          renderMode: 'scene3d',
          setId: 'set_f_deep_orbit',
          setParams: { era: '1991' },
          camera: { posStart: [-0.8, 0.5, 4.0], posEnd: [0.6, 0.2, 3.1], targetStart: [0, 0, 0], targetEnd: [0, 0, 0] },
          transitionIn: { kind: 'dip', durationFrames: 6 },
          depthPost: true,
          badge: { kind: 'OUR WORLD', corner: 'top-right' },
        },
      ],
      audioCues: [],
    };

    const segFile = path.join(tmpRoot, 'seg_gate1.json');
    fs.writeFileSync(segFile, JSON.stringify(segSpec, null, 2));

    const outDir = path.join(tmpRoot, 'render');
    // Phase A: Simulate crash after 250 frames
    const pass1 = runTsx('scripts/film/render-segment.mjs', [
      segFile,
      '--out', outDir,
      '--width', '640',
      '--height', '360',
      '--fps', '24',
      '--recycle-every', '200',
      '--workers', '4',
      '--max-frames', '250',
    ]);
    if (pass1.renderedNow !== 250 || pass1.pageRecycles < 1) {
      throw new Error(`Expected 250 rendered frames & >=1 recycle, got ${JSON.stringify(pass1)}`);
    }

    // Corrupt frame 249 (simulate partial write on SIGKILL)
    const corruptFrame = path.join(outDir, 'frames', 'frame_000249.png');
    fs.writeFileSync(corruptFrame, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01]));
    if (isValidPngFile(corruptFrame)) {
      throw new Error('Corrupt PNG validation failed to reject truncated PNG!');
    }

    // Phase B: Resume render cleanly
    const pass2 = runTsx('scripts/film/render-segment.mjs', [
      segFile,
      '--out', outDir,
      '--width', '640',
      '--height', '360',
      '--fps', '24',
      '--recycle-every', '200',
      '--workers', '4',
      '--resume',
    ]);
    if (pass2.skippedResume !== 249 || pass2.renderedNow !== 471) {
      throw new Error(`Resume check failed: expected skippedResume=249 & renderedNow=471, got ${JSON.stringify(pass2)}`);
    }
    if (!isValidPngFile(corruptFrame)) {
      throw new Error('Resume failed to repair truncated frame 249!');
    }

    // Verify all 720 PNGs valid
    for (let i = 0; i < 720; i++) {
      const p = path.join(outDir, 'frames', `frame_${String(i).padStart(6, '0')}.png`);
      if (!isValidPngFile(p)) throw new Error(`Invalid PNG at frame ${i}`);
    }

    // Phase C: 1920x1080 Determinism check — render frame 100 twice independently, pixel diff === 0
    const detA = path.join(tmpRoot, 'detA');
    const detB = path.join(tmpRoot, 'detB');
    runTsx('scripts/film/render-segment.mjs', [segFile, '--out', detA, '--width', '1920', '--height', '1080', '--fps', '24', '--only-frames', '100']);
    runTsx('scripts/film/render-segment.mjs', [segFile, '--out', detB, '--width', '1920', '--height', '1080', '--fps', '24', '--only-frames', '100']);

    const rawA = await sharp(path.join(detA, 'frames', 'frame_000100.png')).raw().toBuffer();
    const rawB = await sharp(path.join(detB, 'frames', 'frame_000100.png')).raw().toBuffer();
    let maxDiff = 0;
    for (let i = 0; i < rawA.length; i++) {
      const d = Math.abs(rawA[i] - rawB[i]);
      if (d > maxDiff) maxDiff = d;
    }
    if (maxDiff !== 0) {
      throw new Error(`Determinism check failed: pixel maxDiff=${maxDiff} (expected 0)`);
    }

    // Phase D: Pure FFmpeg compose & verify exact 30.00s duration via ffprobe
    const outVideo = path.join(tmpRoot, 'seg_gate1_video.mp4');
    const comp = runTsx('scripts/film/compose-segment.mjs', [segFile, '--in', outDir, '--out', outVideo, '--draft']);
    const probe = probeMedia(outVideo);
    const dur = Number(probe.format?.duration ?? 0);
    if (Math.abs(dur - 30.0) > 0.05) {
      throw new Error(`Composed duration mismatch: expected 30.00s, got ${dur.toFixed(4)}s`);
    }

    console.log(
      JSON.stringify({
        gate: 'GATE_1_PASS',
        framesVerified: 720,
        resumeSkipped: pass2.skippedResume,
        corruptRepaired: true,
        determinism1080pPixelDiff: maxDiff,
        composedDurationSec: dur,
        composeReport: comp,
      }, null, 2)
    );
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('[verify-gate1] FAILED:', err);
  process.exit(1);
});
