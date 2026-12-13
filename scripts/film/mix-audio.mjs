#!/usr/bin/env node
/**
 * Deterministic FFmpeg 5-Bus Audio Stem Mixer & EBU R128 Loudness Master
 * Buses: ambience, foley, sfx, music, vo
 * Supports:
 *  - VO sidechain ducking (-4 to -6 dB on beds under VO)
 *  - True-silence kill switches (silenceKill: true hard-mutes non-room-tone buses)
 *  - Worldized acoustic filters (muffled_door lowpass @ 600Hz + reverb, dry_mic EQ)
 *  - Hard stereo panning (pan: -1.0..+1.0)
 *  - J/L cut offsets (jCutPre, lCutPost)
 *  - 2-pass EBU R128 loudness mastering (-14 LUFS, TP <= -1.0 dBTP, LRA 9)
 *  - Muxes video + mastered audio into seg_XX_final.mp4 and verifies A/V parity <= 0.05s via ffprobe.
 *
 * Usage:
 *   npx tsx scripts/film/mix-audio.mjs <segLockedJson> --project <projectDir> \
 *     --video <seg_XX_video.mp4> --out-audio <seg_XX_audio.wav> --out-final <seg_XX_final.mp4>
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { clamp, hashString32, mulberry32 } from '../../src/film/types.ts';
import { writePcm16Wav } from './sync-vo.mjs';
import { probeMedia } from './compose-segment.mjs';

function parseArgs(argv) {
  const args = {
    segPath: '',
    projectDir: '',
    videoPath: '',
    outAudio: '',
    outFinal: '',
  };
  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i];
    if (!tok.startsWith('--') && !args.segPath) args.segPath = tok;
    else if (tok === '--project') args.projectDir = argv[++i];
    else if (tok === '--video') args.videoPath = argv[++i];
    else if (tok === '--out-audio') args.outAudio = argv[++i];
    else if (tok === '--out-final') args.outFinal = argv[++i];
  }
  return args;
}

/** Synthesize deterministic PCM16 48kHz Foley/Ambience/SFX stem when real WAV is absent. */
function synthesizeDeterministicStem(cue, durationSec, outPath, seed) {
  const sr = 48000;
  const dur = Math.max(0.25, durationSec);
  const n = Math.round(dur * sr);
  const L = new Float32Array(n);
  const R = new Float32Array(n);
  const rng = mulberry32(hashString32(cue.cueId, seed));
  const id = cue.cueId.toUpperCase();

  let lpState = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const u = i / n;
    let s = 0;

    if (id.includes('CLOCK')) {
      // Heavy mechanical archive clock tick once per second
      const frac = t % 1.0;
      const tick = Math.exp(-frac * 65) * Math.sin(2 * Math.PI * 1450 * frac);
      const tock = frac > 0.5 ? Math.exp(-(frac - 0.5) * 75) * Math.sin(2 * Math.PI * 1120 * (frac - 0.5)) : 0;
      s = (tick + tock * 0.72) * 0.65;
    } else if (id.includes('CRT')) {
      // Power-on degauss thump + 15.7kHz/120Hz warm cathode hum
      const thump = Math.exp(-t * 14) * Math.sin(2 * Math.PI * 62 * t) * 0.75;
      const hum = (0.14 * Math.sin(2 * Math.PI * 120 * t) + 0.06 * Math.sin(2 * Math.PI * 3120 * t)) * clamp(t * 3, 0, 1);
      s = thump + hum;
    } else if (id.includes('PHOTO') || id.includes('SLAP') || id.includes('STAMP')) {
      // Crisp percussive paper/rubber slap transient
      const noise = rng() * 2 - 1;
      const snap = Math.exp(-t * 48) * (0.65 * noise + 0.35 * Math.sin(2 * Math.PI * 190 * t));
      s = snap * 0.82;
    } else if (id.includes('ROCKET') || id.includes('RUMBLE')) {
      // Rising sub-bass cryogenic ignition rumble
      const white = rng() * 2 - 1;
      lpState = lpState * 0.965 + white * 0.035;
      const swell = clamp(0.25 + 0.75 * u, 0, 1);
      s = (lpState * 2.8 + 0.25 * Math.sin(2 * Math.PI * (38 + u * 24) * t)) * swell * 0.72;
    } else if (id.includes('RAIN')) {
      const white = rng() * 2 - 1;
      lpState = lpState * 0.82 + white * 0.18;
      s = lpState * 0.28;
    } else if (cue.bus === 'music') {
      // Dark archival cello/synth drone (D minor pedal: D2 73.4Hz + A2 110Hz)
      const swell = Math.sin(Math.PI * clamp(u, 0, 1));
      s = (0.28 * Math.sin(2 * Math.PI * 73.42 * t) + 0.16 * Math.sin(2 * Math.PI * 110.0 * t) + 0.08 * Math.sin(2 * Math.PI * 174.61 * t)) * (0.35 + 0.65 * swell);
    } else {
      // Warm predawn room tone (filtered pink-ish noise + subtle 60Hz HVAC bed)
      const white = rng() * 2 - 1;
      lpState = lpState * 0.94 + white * 0.06;
      s = lpState * 0.22 + 0.035 * Math.sin(2 * Math.PI * 60 * t);
    }

    // Gentle edge de-click envelope
    const edge = Math.min(1, i / 480, (n - 1 - i) / 480);
    L[i] = s * edge;
    R[i] = s * edge;
  }

  writePcm16Wav(outPath, sr, L, R);
  return outPath;
}

export function measureLoudnorm(audioPath) {
  const res = spawnSync(
    'ffmpeg',
    [
      '-i', audioPath,
      '-af', 'loudnorm=I=-14:TP=-1.0:LRA=9:print_format=json',
      '-f', 'null',
      '-',
    ],
    { encoding: 'utf8' }
  );
  const stderr = res.stderr || '';
  const jsonStart = stderr.lastIndexOf('{');
  const jsonEnd = stderr.lastIndexOf('}');
  if (jsonStart === -1 || jsonEnd === -1) {
    throw new Error(`Failed to parse FFmpeg loudnorm stats from:\n${stderr}`);
  }
  return JSON.parse(stderr.slice(jsonStart, jsonEnd + 1));
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.segPath || !args.outAudio) {
    console.error('Usage: mix-audio.mjs <segLockedJson> --project <dir> [--video seg_video.mp4] --out-audio seg_audio.wav [--out-final seg_final.mp4]');
    process.exit(1);
  }

  const seg = JSON.parse(fs.readFileSync(args.segPath, 'utf8'));
  const projectDir = args.projectDir || path.resolve(path.dirname(args.segPath), '..');
  let totalDur = Math.max(1, seg.durationSec || 30);
  if (args.videoPath && fs.existsSync(args.videoPath)) {
    const vp = probeMedia(args.videoPath);
    const vs = (vp.streams ?? []).find((s) => s.codec_type === 'video');
    const vDur = Number(vs?.duration ?? vp.format?.duration ?? 0);
    if (vDur > 0.5) totalDur = vDur;
  }
  const seed = seg.seed ?? 19690720;
  const synthDir = path.join(path.dirname(args.outAudio), '_synth_stems');
  fs.mkdirSync(synthDir, { recursive: true });
  fs.mkdirSync(path.dirname(args.outAudio), { recursive: true });

  const cues = [...(seg.audioCues ?? [])];
  // Collect true-silence kill windows (hard-mute all non-room-tone buses during [tStart, tEnd])
  const silenceWindows = cues
    .filter((c) => c.silenceKill)
    .map((c) => ({ tStart: c.tStart, tEnd: c.tEnd }));

  const activeCues = cues.filter((c) => !c.silenceKill);

  // Ensure VO bus is included automatically if seg.voAudioPath exists and not explicitly listed
  const hasVoCue = activeCues.some((c) => c.bus === 'vo');
  if (!hasVoCue && seg.voAudioPath) {
    const voAbs = path.resolve(projectDir, seg.voAudioPath);
    if (fs.existsSync(voAbs)) {
      activeCues.push({
        cueId: `VO_${seg.segmentId}`,
        bus: 'vo',
        file: seg.voAudioPath,
        tStart: 0,
        tEnd: totalDur,
        gainDb: 0,
        fadeIn: 0.02,
        fadeOut: 0.05,
        filter: 'dry_mic',
      });
    }
  }

  // Ensure at least a subtle room tone bed exists so audio is never completely empty
  if (activeCues.length === 0) {
    activeCues.push({
      cueId: 'AMB_ROOM_PREDAWN_01',
      bus: 'ambience',
      tStart: 0,
      tEnd: totalDur,
      gainDb: -18,
      fadeIn: 0.4,
      fadeOut: 0.4,
    });
  }

  // Resolve or synthesize every cue stem file
  const resolved = activeCues.map((cue, idx) => {
    const start = Math.max(0, cue.tStart - (cue.jCutPre ?? 0));
    const end = Math.min(totalDur, cue.tEnd + (cue.lCutPost ?? 0));
    const span = Math.max(0.1, end - start);

    const candidates = [
      cue.file ? path.resolve(projectDir, cue.file) : null,
      cue.bus === 'vo' && seg.voAudioPath ? path.resolve(projectDir, seg.voAudioPath) : null,
      path.join(projectDir, 'sfx_library', `${cue.cueId}.wav`),
    ].filter(Boolean);

    let filePath = candidates.find((p) => fs.existsSync(p)) ?? null;
    let synthesized = false;
    if (!filePath) {
      filePath = path.join(synthDir, `${String(idx).padStart(2, '0')}_${cue.cueId}.wav`);
      synthesizeDeterministicStem(cue, span, filePath, seed + idx * 31);
      synthesized = true;
    }

    return { cue, filePath, start, end, span, synthesized };
  });

  // Build deterministic FFmpeg filter_complex with 5-bus routing, worldized filters, stereo pan,
  // true-silence kill switches, and VO sidechain ducking on ambience/music beds.
  const inputs = [];
  // Input 0: exact-duration 48kHz stereo silence reference bed
  inputs.push('-f', 'lavfi', '-t', totalDur.toFixed(4), '-i', 'anullsrc=r=48000:cl=stereo');
  for (const r of resolved) {
    inputs.push('-i', r.filePath);
  }

  const filterLines = [];
  const voLabels = [];
  const duckableBedLabels = []; // ambience + music (ducked under VO)
  const roomToneLabels = []; // room tone stays alive during silenceKill windows
  const fxLabels = []; // foley + sfx

  for (let i = 0; i < resolved.length; i++) {
    const { cue, start, span } = resolved[i];
    const inIdx = i + 1;
    const chain = [];

    // Trim / normalize sample rate & stereo layout
    chain.push(`aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo`);
    chain.push(`atrim=0:${span.toFixed(4)},asetpts=PTS-STARTPTS`);

    // Worldized acoustic filter
    if (cue.filter === 'muffled_door') {
      chain.push('lowpass=f=600,aecho=0.8:0.75:45:0.35');
    } else if (cue.filter === 'dry_mic') {
      chain.push('highpass=f=85,equalizer=f=2800:t=q:w=1.2:g=2.5');
    }

    // Fades
    const fi = Math.min(cue.fadeIn ?? 0.02, span * 0.4);
    const fo = Math.min(cue.fadeOut ?? 0.04, span * 0.4);
    if (fi > 0.005) chain.push(`afade=t=in:st=0:d=${fi.toFixed(4)}`);
    if (fo > 0.005) chain.push(`afade=t=out:st=${Math.max(0, span - fo).toFixed(4)}:d=${fo.toFixed(4)}`);

    // Gain in dB
    chain.push(`volume=${Number(cue.gainDb ?? 0).toFixed(2)}dB`);

    // Hard / proportional stereo panning (-1.0 left .. +1.0 right)
    if (typeof cue.pan === 'number' && Math.abs(cue.pan) > 0.01) {
      const p = clamp(cue.pan, -1, 1);
      const lGain = clamp(1 - Math.max(0, p), 0, 1).toFixed(3);
      const rGain = clamp(1 + Math.min(0, p), 0, 1).toFixed(3);
      chain.push(`pan=stereo|c0=${lGain}*c0|c1=${rGain}*c1`);
    }

    // Timeline placement via adelay (in milliseconds)
    const delayMs = Math.max(0, Math.round(start * 1000));
    if (delayMs > 0) {
      chain.push(`adelay=${delayMs}|${delayMs}`);
    }
    chain.push(`apad=whole_dur=${totalDur.toFixed(4)},atrim=0:${totalDur.toFixed(4)}`);

    // True-silence kill switch: hard-mute non-room-tone cues during silenceKill windows
    const isRoomTone = cue.bus === 'ambience' && cue.cueId.toUpperCase().includes('ROOM');
    if (!isRoomTone && silenceWindows.length > 0) {
      for (const sw of silenceWindows) {
        chain.push(`volume=enable='between(t,${sw.tStart.toFixed(3)},${sw.tEnd.toFixed(3)})':volume=0`);
      }
    }

    const label = `c${i}`;
    filterLines.push(`[${inIdx}:a]${chain.join(',')}[${label}]`);

    if (cue.bus === 'vo') voLabels.push(`[${label}]`);
    else if (isRoomTone) roomToneLabels.push(`[${label}]`);
    else if (cue.bus === 'music' || cue.bus === 'ambience') duckableBedLabels.push(`[${label}]`);
    else fxLabels.push(`[${label}]`);
  }

  // Mix buses + apply VO sidechain ducking (-4 to -6 dB) to duckable beds
  const mixInputs = ['[0:a]'];

  if (voLabels.length > 0) {
    filterLines.push(
      `${voLabels.join('')}amix=inputs=${voLabels.length}:normalize=0:duration=first,asplit=2[vo_out][vo_sc]`
    );
    mixInputs.push('[vo_out]');
  }

  if (duckableBedLabels.length > 0) {
    filterLines.push(
      `${duckableBedLabels.join('')}amix=inputs=${duckableBedLabels.length}:normalize=0:duration=first[beds_raw]`
    );
    if (voLabels.length > 0) {
      // Sidechain compress duckable beds (-4 to -6 dB under VO)
      filterLines.push(
        `[beds_raw][vo_sc]sidechaincompress=threshold=0.025:ratio=4.5:attack=15:release=240:knee=4[beds_ducked]`
      );
      mixInputs.push('[beds_ducked]');
    } else {
      mixInputs.push('[beds_raw]');
    }
  } else if (voLabels.length > 0) {
    // Sink unused sidechain split cleanly
    filterLines.push(`[vo_sc]anullsink`);
  }

  if (roomToneLabels.length > 0) {
    filterLines.push(
      `${roomToneLabels.join('')}amix=inputs=${roomToneLabels.length}:normalize=0:duration=first[room_out]`
    );
    mixInputs.push('[room_out]');
  }

  if (fxLabels.length > 0) {
    filterLines.push(
      `${fxLabels.join('')}amix=inputs=${fxLabels.length}:normalize=0:duration=first[fx_out]`
    );
    mixInputs.push('[fx_out]');
  }

  filterLines.push(
    `${mixInputs.join('')}amix=inputs=${mixInputs.length}:normalize=0:duration=first,volume=-6dB,atrim=0:${totalDur.toFixed(4)},asetpts=PTS-STARTPTS[premaster]`
  );

  // Render pre-master WAV first (with 6dB headroom so loudnorm measurement never sees clipped samples)
  const premasterWav = path.join(synthDir, '_premaster.wav');
  execFileSync(
    'ffmpeg',
    [
      '-y', '-loglevel', 'error',
      ...inputs,
      '-filter_complex', filterLines.join(';'),
      '-map', '[premaster]',
      '-ar', '48000',
      '-ac', '2',
      '-c:a', 'pcm_s16le',
      premasterWav,
    ],
    { stdio: 'inherit' }
  );

  // 2-Pass EBU R128 Loudness Mastering: Target -14.0 LUFS, TP <= -1.5 dBTP
  const measured = measureLoudnorm(premasterWav);
  const lnFilter = [
    'loudnorm=I=-14.0:TP=-1.5:LRA=9.0',
    `measured_I=${measured.input_i}`,
    `measured_LRA=${measured.input_lra}`,
    `measured_TP=${measured.input_tp}`,
    `measured_thresh=${measured.input_thresh}`,
    `offset=${measured.target_offset}`,
    'linear=true',
  ].join(':');

  const targetSamples = Math.round(totalDur * 48000);
  execFileSync(
    'ffmpeg',
    [
      '-y', '-loglevel', 'error',
      '-i', premasterWav,
      '-af', `${lnFilter},alimiter=limit=0.84:level=disabled:attack=1.5:release=35,aresample=48000,asetpts=PTS-STARTPTS,apad=whole_len=${targetSamples}`,
      '-t', totalDur.toFixed(6),
      '-ar', '48000',
      '-ac', '2',
      '-c:a', 'pcm_s16le',
      args.outAudio,
    ],
    { stdio: 'inherit' }
  );

  // Verify final mastered loudness
  const finalLoud = measureLoudnorm(args.outAudio);
  const integratedLufs = Number(finalLoud.input_i);
  const truePeakDbtp = Number(finalLoud.input_tp);

  let muxInfo = null;
  if (args.videoPath && args.outFinal) {
    fs.mkdirSync(path.dirname(args.outFinal), { recursive: true });
    execFileSync(
      'ffmpeg',
      [
        '-y', '-loglevel', 'error',
        '-i', args.videoPath,
        '-i', args.outAudio,
        '-map', '0:v:0',
        '-map', '1:a:0',
        '-c:v', 'copy',
        '-c:a', 'aac',
        '-b:a', '256k',
        '-ar', '48000',
        '-movflags', '+faststart',
        '-t', totalDur.toFixed(6),
        args.outFinal,
      ],
      { stdio: 'inherit' }
    );

    const probe = probeMedia(args.outFinal);
    const vStream = (probe.streams ?? []).find((s) => s.codec_type === 'video');
    const aStream = (probe.streams ?? []).find((s) => s.codec_type === 'audio');
    const vDur = Number(vStream?.duration ?? probe.format?.duration ?? 0);
    const aDur = Number(aStream?.duration ?? probe.format?.duration ?? 0);
    const parityDiff = Math.abs(vDur - aDur);
    if (!vStream || !aStream || parityDiff > 0.05) {
      throw new Error(
        `A/V stream parity failed: video=${vDur.toFixed(4)}s, audio=${aDur.toFixed(4)}s, diff=${parityDiff.toFixed(4)}s (>0.05s)`
      );
    }
    muxInfo = {
      outFinal: args.outFinal,
      videoDurationSec: Number(vDur.toFixed(4)),
      audioDurationSec: Number(aDur.toFixed(4)),
      avParityDiffSec: Number(parityDiff.toFixed(4)),
    };
  }

  console.log(
    JSON.stringify({
      ok: true,
      outAudio: args.outAudio,
      integratedLufs,
      truePeakDbtp,
      silenceKillWindows: silenceWindows.length,
      synthesizedStemCount: resolved.filter((r) => r.synthesized).length,
      mux: muxInfo,
    })
  );
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}
