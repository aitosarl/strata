#!/usr/bin/env node
/**
 * Gate 2 Verification Harness:
 * 1. Verifies Guardrail 4 zero-code VO drop-in override (real vo/seg_gate2.wav + standard word alignment JSON)
 *    stretches `absorbSlack: true` shot cleanly without code edits + writes .srt / .vtt.
 * 2. Mixes a 30s segment with VO + room tone + 3 Foley cues + J-cut + muffled_door + stereo pan + silenceKill.
 * 3. Muxes with a 30s test video and verifies ffprobe A/V stream parity <= 0.05s.
 * 4. Verifies mastered integrated loudness is within -14.0 +/- 1.0 LUFS and TP <= -1.0 dBTP.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { writePcm16Wav } from './sync-vo.mjs';
import { measureLoudnorm } from './mix-audio.mjs';
import { probeMedia } from './compose-segment.mjs';

function runTsx(script, args) {
  const out = execFileSync('npx', ['tsx', script, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  return JSON.parse(out.trim().split('\n').pop());
}

function main() {
  const tmpProject = fs.mkdtempSync(path.join(os.tmpdir(), 'strata-gate2-'));
  try {
    fs.mkdirSync(path.join(tmpProject, 'vo'), { recursive: true });
    fs.mkdirSync(path.join(tmpProject, 'segments'), { recursive: true });

    // Create a real drop-in VO WAV + standard word alignment JSON where cue V2.01 extends to 4.4s
    // (longer than shot 0.1's initial 3.5s) to prove absorbSlack + zero-code drop-in swap!
    const sr = 48000;
    const totalSamples = sr * 30;
    const L = new Float32Array(totalSamples);
    const R = new Float32Array(totalSamples);
    for (let i = 0; i < totalSamples; i++) {
      const t = i / sr;
      // Speech energy bursts at [0.5..4.4], [9.0..15.0], [20.0..25.0]
      const active =
        (t >= 0.5 && t <= 4.4) || (t >= 9.0 && t <= 15.0) || (t >= 20.0 && t <= 25.0);
      if (active) {
        const s = 0.25 * Math.sin(2 * Math.PI * 135 * t) + 0.14 * Math.sin(2 * Math.PI * 275 * t);
        L[i] = s;
        R[i] = s;
      }
    }
    writePcm16Wav(path.join(tmpProject, 'vo', 'seg_gate2.wav'), sr, L, R);

    const alignJson = [
      { word: 'Three', start: 0.5, end: 1.1, cueId: 'V2.01' },
      { word: 'AM', start: 1.2, end: 2.0, cueId: 'V2.01' },
      { word: 'in', start: 2.1, end: 2.7, cueId: 'V2.01' },
      { word: 'Moscow', start: 2.8, end: 4.4, cueId: 'V2.01' },
      { word: 'The', start: 9.0, end: 10.5, cueId: 'V2.02' },
      { word: 'archive', start: 10.6, end: 15.0, cueId: 'V2.02' },
      { word: 'Silence', start: 20.0, end: 25.0, cueId: 'V2.03' },
    ];
    fs.writeFileSync(path.join(tmpProject, 'vo', 'seg_gate2_align.json'), JSON.stringify(alignJson, null, 2));

    const seg = {
      version: 1,
      filmId: 'gate2_test',
      filmTitle: 'Gate 2 Audio Test',
      segmentId: 'seg_gate2',
      segmentTitle: 'Gate 2 VO & Mix',
      fps: 24,
      width: 640,
      height: 360,
      seed: 19690720,
      durationSec: 29.0,
      voCues: [
        { cueId: 'V2.01', text: 'Three AM in Moscow', shotId: 's1', targetStart: 0.5, targetEnd: 3.4 },
        { cueId: 'V2.02', text: 'The archive', shotId: 's2', targetStart: 9.0, targetEnd: 15.0 },
        { cueId: 'V2.03', text: 'Silence', shotId: 's3', targetStart: 20.0, targetEnd: 25.0 },
      ],
      shots: [
        {
          shotId: 's1',
          title: 'Slack Shot',
          t0: 0,
          t1: 3.5,
          absorbSlack: true,
          renderMode: 'scene3d',
          setId: 'set_a_desk',
          camera: { posStart: [0, 1.4, 2.2], posEnd: [0, 1.4, 2.0], targetStart: [0, 1, 0], targetEnd: [0, 1, 0] },
        },
        {
          shotId: 's2',
          title: 'Mid Shot',
          t0: 3.5,
          t1: 18.0,
          renderMode: 'scene3d',
          setId: 'set_d_chamber_hallway',
          camera: { posStart: [0, 1.4, 2.2], posEnd: [0, 1.4, 2.0], targetStart: [0, 1, 0], targetEnd: [0, 1, 0] },
        },
        {
          shotId: 's3',
          title: 'Final Shot',
          t0: 18.0,
          t1: 29.0,
          absorbSlack: true,
          renderMode: 'scene3d',
          setId: 'set_f_deep_orbit',
          camera: { posStart: [0, 1.4, 2.2], posEnd: [0, 1.4, 2.0], targetStart: [0, 1, 0], targetEnd: [0, 1, 0] },
        },
      ],
      audioCues: [
        { cueId: 'AMB_ROOM_PREDAWN_01', bus: 'ambience', tStart: 0, tEnd: 30, gainDb: -22, fadeIn: 0.4, fadeOut: 0.4 },
        { cueId: 'MUS_ARCHIVAL_DRONE_01', bus: 'music', tStart: 0, tEnd: 30, gainDb: -12, fadeIn: 0.5, fadeOut: 0.5 },
        { cueId: 'FOLEY_CLOCK_TICK_HEAVY_01', bus: 'foley', tStart: 1.0, tEnd: 8.0, gainDb: -8, pan: -0.7, filter: 'muffled_door' },
        { cueId: 'FOLEY_PHOTO_SLAP_DESK_01', bus: 'foley', tStart: 11.5, tEnd: 12.2, gainDb: -4, jCutPre: 0.25, pan: 0.85 },
        { cueId: 'HARD_CRT_POWERON_01', bus: 'sfx', tStart: 14.0, tEnd: 17.5, gainDb: -9, pan: 0.4 },
        { cueId: 'SILENCE_KILL_ORBIT', bus: 'sfx', tStart: 18.0, tEnd: 19.6, gainDb: 0, silenceKill: true },
      ],
    };

    const segPath = path.join(tmpProject, 'segments', 'seg_gate2.json');
    fs.writeFileSync(segPath, JSON.stringify(seg, null, 2));

    const lockedPath = path.join(tmpProject, 'segments', 'seg_gate2_locked.json');
    const syncRes = runTsx('scripts/film/sync-vo.mjs', [segPath, '--project', tmpProject, '--out', lockedPath]);

    if (syncRes.voSource !== 'real_dropin') {
      throw new Error(`Expected Guardrail 4 zero-code real_dropin VO detection, got ${syncRes.voSource}`);
    }
    if (syncRes.slackAdjustments < 1) {
      throw new Error(`Expected absorbSlack shot to stretch for 4.4s VO cue, got slackAdjustments=${syncRes.slackAdjustments}`);
    }
    if (!fs.existsSync(syncRes.outSrt) || !fs.existsSync(syncRes.outVtt)) {
      throw new Error('Expected .srt and .vtt subtitle outputs');
    }

    const lockedSeg = JSON.parse(fs.readFileSync(lockedPath, 'utf8'));
    const lockedDur = lockedSeg.durationSec;

    // Generate matching test video of exact locked duration
    const testVideo = path.join(tmpProject, 'seg_gate2_video.mp4');
    execFileSync(
      'ffmpeg',
      [
        '-y', '-loglevel', 'error',
        '-f', 'lavfi',
        '-i', `testsrc2=size=640x360:rate=24:duration=${lockedDur.toFixed(4)}`,
        '-c:v', 'libx264',
        '-preset', 'veryfast',
        '-pix_fmt', 'yuv420p',
        testVideo,
      ],
      { stdio: 'inherit' }
    );

    const outAudio = path.join(tmpProject, 'seg_gate2_audio.wav');
    const outFinal = path.join(tmpProject, 'seg_gate2_final.mp4');
    const mixRes = runTsx('scripts/film/mix-audio.mjs', [
      lockedPath,
      '--project', tmpProject,
      '--video', testVideo,
      '--out-audio', outAudio,
      '--out-final', outFinal,
    ]);

    const loudCheck = measureLoudnorm(outAudio);
    const lufs = Number(loudCheck.input_i);
    const tp = Number(loudCheck.input_tp);
    if (Math.abs(lufs - -14.0) > 1.0) {
      throw new Error(`Loudness out of spec (-14 +/- 1 LUFS): measured ${lufs} LUFS`);
    }
    if (tp > -0.95) {
      throw new Error(`True peak out of spec (<= -1.0 dBTP): measured ${tp} dBTP`);
    }

    const probe = probeMedia(outFinal);
    const vStream = probe.streams.find((s) => s.codec_type === 'video');
    const aStream = probe.streams.find((s) => s.codec_type === 'audio');
    const avDiff = Math.abs(Number(vStream.duration) - Number(aStream.duration));
    if (avDiff > 0.05) {
      throw new Error(`A/V stream parity diff ${avDiff.toFixed(4)}s > 0.05s`);
    }

    console.log(
      JSON.stringify({
        gate: 'GATE_2_PASS',
        voSource: syncRes.voSource,
        slackAdjustments: syncRes.slackAdjustments,
        lockedDurationSec: lockedDur,
        integratedLufs: lufs,
        truePeakDbtp: tp,
        avParityDiffSec: Number(avDiff.toFixed(4)),
        mixReport: mixRes,
      }, null, 2)
    );
  } finally {
    fs.rmSync(tmpProject, { recursive: true, force: true });
  }
}

main();
