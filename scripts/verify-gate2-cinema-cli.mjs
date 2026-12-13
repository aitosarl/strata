#!/usr/bin/env node
/**
 * Gate 2 Verification — Arabic VO Python Analyzer, Chunked Raw-Pipe CLI Dry-Runs
 * (540p draft, 9:16 short clip, contact sheet, 10-bit 4K), Zero-JPEG Enforcement,
 * and Live Multi-Chunk FFmpeg 8-bit/10-bit Raw-Pipe + Sharp Contact-Sheet Execution.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { parseAudioDrivenEnvelopeJson } from '../src/ligneClaire/cinemaFramingRig.ts';
import { buildCinemaMasterCliCommand } from '../src/ligneClaire/phase5AudioEngine.ts';

console.log('=== GATE 2 VERIFICATION: Arabic VO Analyzer + Chunked Raw-Pipe FFmpeg Cinema CLI ===');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'verify-gate2-'));
try {
  // -------------------------------------------------------------------------
  // 1. Arabic VO Python Analyzer (`scripts/analyze-arabic-vo.py`) End-to-End
  // -------------------------------------------------------------------------
  const testWav = path.join(tmpDir, 'synthetic_arabic_vo.wav');
  const outJsonA = path.join(tmpDir, 'vo_env_a.json');
  const outJsonB = path.join(tmpDir, 'vo_env_b.json');

  // Synthesize a 4-second speech-cadence WAV with modulated syllables + silent pause via FFmpeg
  execFileSync(
    'ffmpeg',
    [
      '-y',
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      "aevalsrc=if(lt(mod(t\\,1.2)\\,0.85)\\,0.45*sin(2*PI*240*t)*abs(sin(2*PI*4.5*t))+0.18*sin(2*PI*720*t)\\,0):d=4.0:s=16000",
      testWav,
    ],
    { stdio: 'pipe' }
  );

  execFileSync(
    'python3',
    ['scripts/analyze-arabic-vo.py', '--input', testWav, '--fps', '24', '--out', outJsonA],
    { encoding: 'utf8' }
  );
  execFileSync(
    'python3',
    ['scripts/analyze-arabic-vo.py', '--input', testWav, '--fps', '24', '--out', outJsonB],
    { encoding: 'utf8' }
  );

  const rawA = fs.readFileSync(outJsonA, 'utf8');
  const rawB = fs.readFileSync(outJsonB, 'utf8');
  assert.equal(rawA, rawB, 'analyze-arabic-vo.py output must be 100% deterministic');

  const env = parseAudioDrivenEnvelopeJson(JSON.parse(rawA));
  assert.equal(env.fps, 24);
  assert.equal(env.puppetFps, 12);
  assert.ok(env.frames.length >= 96, `Expected >= 96 frames for 4s @ 24fps, got ${env.frames.length}`);

  const onsetCount = env.frames.filter((f) => f.speechOnset).length;
  const mouthSet = new Set(env.frames.map((f) => f.mouthShape));
  assert.ok(onsetCount >= 2, `Expected >= 2 detected speech onsets, got ${onsetCount}`);
  assert.ok(mouthSet.has('closed'), 'Expected silent pause frames to map to closed mouthShape');
  assert.ok(mouthSet.size >= 3, `Expected varied puppet visemes, got ${[...mouthSet].join(', ')}`);

  // Verify strict 12fps quantization (even/odd pairs within each 12fps bucket share mouthShape)
  for (let f = 0; f + 1 < env.frames.length; f += 2) {
    assert.equal(
      env.frames[f].mouthShape,
      env.frames[f + 1].mouthShape,
      `12fps puppet lip-sync violated at frames ${f}/${f + 1}`
    );
  }
  console.log(
    `[PASS] scripts/analyze-arabic-vo.py verified (${env.frames.length} frames, ${onsetCount} speech onsets, 12fps visemes: ${[...mouthSet].join('/')}, deterministic JSON).`
  );

  // -------------------------------------------------------------------------
  // 2. Cinema Master CLI Dry-Run Matrix + Zero-JPEG Pipe Enforcement
  // -------------------------------------------------------------------------
  const runDry = (extraArgs) => {
    const out = execFileSync(
      'npx',
      ['tsx', 'scripts/render-cinema-master.mjs', '--dry-run', ...extraArgs],
      { encoding: 'utf8' }
    );
    const parsed = JSON.parse(out);
    assert.equal(parsed.zeroJpegPipe, true, 'zeroJpegPipe must be true');
    const cmdLower = String(parsed.sampleChunkFfmpegCmd || '').toLowerCase();
    assert.ok(
      !cmdLower.includes('mjpeg') && !cmdLower.includes('jpeg') && !cmdLower.includes('image2pipe'),
      `JPEG/MJPEG found in raw-pipe FFmpeg command: ${parsed.sampleChunkFfmpegCmd}`
    );
    return parsed;
  };

  const draftPlan = runDry(['--draft', '--workers', '4', '--chunk-sec', '5']);
  assert.equal(draftPlan.resolution, '960x540');
  assert.equal(draftPlan.fps, 12);
  assert.equal(draftPlan.rawPipePixFmt, 'rgba');
  assert.equal(draftPlan.outputPixFmt, 'yuv420p');
  assert.ok(draftPlan.sampleChunkFfmpegCmd.includes('-f rawvideo -pix_fmt rgba'));
  assert.ok(draftPlan.chunkCount >= 3, `Expected multiple chunks for 5s split, got ${draftPlan.chunkCount}`);

  const shortPlan = runDry(['--format', 'short', '--clip', 'ch4_dinar', '--workers', '2']);
  assert.equal(shortPlan.aspectMode, '9:16');
  assert.equal(shortPlan.resolution, '1080x1920');
  assert.equal(shortPlan.fps, 24);
  assert.deepEqual(shortPlan.frameRange, [270, 360]);

  const master10Plan = runDry(['--master-10bit', '--res', '4k', '--workers', '4', '--chunk-sec', '5']);
  assert.equal(master10Plan.resolution, '3840x2160');
  assert.equal(master10Plan.rawPipePixFmt, 'rgba64le');
  assert.equal(master10Plan.outputPixFmt, 'yuv420p10le');
  assert.ok(master10Plan.sampleChunkFfmpegCmd.includes('-f rawvideo -pix_fmt rgba64le'));
  assert.ok(master10Plan.sampleChunkFfmpegCmd.includes('-profile:v high10'));
  assert.ok(master10Plan.sampleChunkFfmpegCmd.includes('-pix_fmt yuv420p10le'));

  const sheetPlan = runDry(['--contact-sheet', '--out', 'exports/qa_contact_sheet.png']);
  assert.equal(sheetPlan.mode, 'contact_sheet');

  // Verify Studio UI CLI builder matches Gate 2 flags
  const uiCmd10 = buildCinemaMasterCliCommand({ preset: 'master_10bit_4k', workers: 4, chunkSec: 30 });
  assert.ok(uiCmd10.includes('--master-10bit') && uiCmd10.includes('--res 4k') && uiCmd10.includes('render-cinema-master.mjs'));
  console.log(
    '[PASS] All 4 CLI presets verified (540p/12fps draft, 9:16 ch4_dinar short, contact-sheet, 10-bit 4K rgba64le->yuv420p10le) with ZERO JPEG.'
  );

  // -------------------------------------------------------------------------
  // 3. Live FFmpeg Raw-Pipe Self-Test (8-bit + 10-bit Chunked Concat + Sharp)
  // -------------------------------------------------------------------------
  const selfOut = execFileSync(
    'npx',
    ['tsx', 'scripts/render-cinema-master.mjs', '--self-test-raw-pipe'],
    { encoding: 'utf8' }
  );
  assert.ok(selfOut.includes('8bit raw-pipe -> 2-chunk lossless concat verified'));
  assert.ok(selfOut.includes('10bit raw-pipe -> 2-chunk lossless concat verified'));
  assert.ok(selfOut.includes('yuv420p10le'));
  assert.ok(selfOut.includes('Contact sheet QA generator verified'));
  console.log(selfOut.trim());

  console.log('=== GATE 2 VERIFICATION PASSED (ALL CHECKS GREEN) ===');
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
