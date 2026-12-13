#!/usr/bin/env node
/**
 * Deterministic VO-Locked Timing & Subtitle Generator (Zero-Code Drop-In Swap)
 * Usage:
 *   npx tsx scripts/film/sync-vo.mjs <segJson> --project <projectDir> --out <seg_XX_locked.json> [--srt <out.srt>] [--vtt <out.vtt>]
 *
 * Guardrail 4 (Zero-Code VO Swap):
 *   If `<projectDir>/vo/<segmentId>.wav` and `<projectDir>/vo/<segmentId>_align.json` (or `seg.voAudioPath`/`seg.voAlignPath`)
 *   exist, they are loaded directly with ZERO code changes. Otherwise deterministic placeholder VO + word alignment
 *   are synthesized into `<projectDir>/vo/_placeholder/` so Segment 0 runs immediately.
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { clamp, hashString32, mulberry32 } from '../../src/film/types.ts';

function parseArgs(argv) {
  const args = {
    segPath: '',
    projectDir: '',
    outLocked: '',
    outSrt: '',
    outVtt: '',
  };
  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i];
    if (!tok.startsWith('--') && !args.segPath) args.segPath = tok;
    else if (tok === '--project') args.projectDir = argv[++i];
    else if (tok === '--out') args.outLocked = argv[++i];
    else if (tok === '--srt') args.outSrt = argv[++i];
    else if (tok === '--vtt') args.outVtt = argv[++i];
  }
  return args;
}

/** Write deterministic 48kHz stereo 16-bit PCM WAV buffer cleanly without external audio deps. */
export function writePcm16Wav(filePath, sampleRate, samplesL, samplesR) {
  const numFrames = samplesL.length;
  const numChannels = 2;
  const bytesPerSample = 2;
  const dataSize = numFrames * numChannels * bytesPerSample;
  const buf = Buffer.alloc(44 + dataSize);

  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16); // PCM chunk size
  buf.writeUInt16LE(1, 20); // PCM format
  buf.writeUInt16LE(numChannels, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * numChannels * bytesPerSample, 28);
  buf.writeUInt16LE(numChannels * bytesPerSample, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataSize, 40);

  let off = 44;
  for (let i = 0; i < numFrames; i++) {
    const l = Math.round(clamp(samplesL[i], -1, 1) * 32767);
    const r = Math.round(clamp(samplesR[i], -1, 1) * 32767);
    buf.writeInt16LE(l, off);
    buf.writeInt16LE(r, off + 2);
    off += 4;
  }

  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, buf);
}

function synthesizePlaceholderVo(seg, outWavPath, outAlignPath) {
  const sr = 48000;
  const totalDur = Math.max(1, seg.durationSec || 30);
  const totalSamples = Math.round(totalDur * sr);
  const L = new Float32Array(totalSamples);
  const R = new Float32Array(totalSamples);
  const words = [];

  const cues = seg.voCues && seg.voCues.length > 0
    ? seg.voCues
    : [
        {
          cueId: 'V0.01',
          text: 'Three AM in the archive. The empire never fell.',
          shotId: seg.shots[0]?.shotId ?? '0.1',
          targetStart: 0.8,
          targetEnd: Math.min(totalDur - 0.5, 4.8),
        },
      ];

  for (const cue of cues) {
    const tokens = String(cue.text || '').trim().split(/\s+/).filter(Boolean);
    if (tokens.length === 0) continue;
    const span = Math.max(0.4, cue.targetEnd - cue.targetStart);
    const step = span / tokens.length;
    const rng = mulberry32(hashString32(cue.cueId, seg.seed ?? 19690720));

    for (let wi = 0; wi < tokens.length; wi++) {
      const ws = cue.targetStart + wi * step;
      const we = Math.min(cue.targetEnd, ws + step * 0.86);
      words.push({
        word: tokens[wi],
        start: Number(ws.toFixed(3)),
        end: Number(we.toFixed(3)),
        cueId: cue.cueId,
      });

      // Synthesize warm documentary baritone formant cadence (115-155 Hz fundamental + formants)
      const f0 = 118 + rng() * 34;
      const s0 = Math.max(0, Math.floor(ws * sr));
      const s1 = Math.min(totalSamples, Math.floor(we * sr));
      const len = Math.max(1, s1 - s0);
      for (let i = s0; i < s1; i++) {
        const u = (i - s0) / len;
        const env = Math.sin(Math.PI * clamp(u, 0, 1)) * Math.pow(Math.sin(Math.PI * clamp(u * 1.4, 0, 1)), 0.4);
        const t = i / sr;
        const v =
          0.32 * Math.sin(2 * Math.PI * f0 * t) +
          0.18 * Math.sin(2 * Math.PI * (f0 * 2.02) * t) +
          0.11 * Math.sin(2 * Math.PI * (f0 * 3.9) * t) +
          0.05 * Math.sin(2 * Math.PI * 680 * t);
        const sample = v * env * 0.42;
        L[i] += sample;
        R[i] += sample;
      }
    }
  }

  writePcm16Wav(outWavPath, sr, L, R);
  fs.mkdirSync(path.dirname(outAlignPath), { recursive: true });
  fs.writeFileSync(outAlignPath, JSON.stringify(words, null, 2));
  return words;
}

function formatSrtTime(sec) {
  const ms = Math.max(0, Math.round(sec * 1000));
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const rem = ms % 1000;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(rem).padStart(3, '0')}`;
}

function formatVttTime(sec) {
  return formatSrtTime(sec).replace(',', '.');
}

function buildCaptions(words, voCues) {
  if (voCues && voCues.length > 0) {
    // Group word alignments by cueId if present, else slice by cue text word count
    const captions = [];
    let cursor = 0;
    for (const cue of voCues) {
      const byId = words.filter((w) => w.cueId === cue.cueId);
      let slice = byId;
      if (slice.length === 0) {
        const count = String(cue.text || '').trim().split(/\s+/).filter(Boolean).length;
        slice = words.slice(cursor, cursor + count);
        cursor += count;
      }
      const start = slice.length > 0 ? slice[0].start : cue.targetStart;
      const end = slice.length > 0 ? slice[slice.length - 1].end : cue.targetEnd;
      captions.push({ cueId: cue.cueId, shotId: cue.shotId, text: cue.text, start, end });
    }
    return captions;
  }

  // Fallback: chunk words into 7-word captions
  const captions = [];
  for (let i = 0; i < words.length; i += 7) {
    const chunk = words.slice(i, i + 7);
    if (chunk.length === 0) continue;
    captions.push({
      cueId: `CAP_${i}`,
      shotId: null,
      text: chunk.map((w) => w.word).join(' '),
      start: chunk[0].start,
      end: chunk[chunk.length - 1].end,
    });
  }
  return captions;
}

function probeAudioDuration(wavPath) {
  try {
    const out = execFileSync(
      'ffprobe',
      ['-v', 'quiet', '-print_format', 'json', '-show_format', wavPath],
      { encoding: 'utf8' }
    );
    const parsed = JSON.parse(out);
    return Number(parsed.format?.duration ?? 0);
  } catch {
    return 0;
  }
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.segPath || !args.outLocked) {
    console.error('Usage: sync-vo.mjs <segJson> --project <projectDir> --out <seg_XX_locked.json> [--srt out.srt] [--vtt out.vtt]');
    process.exit(1);
  }

  const seg = JSON.parse(fs.readFileSync(args.segPath, 'utf8'));
  const projectDir = args.projectDir || path.resolve(path.dirname(args.segPath), '..');
  const segId = seg.segmentId || 'seg_00';

  // Guardrail 4: Zero-code drop-in detection for real VO WAV + alignment JSON
  const realWavCandidates = [
    seg.voAudioPath ? path.resolve(projectDir, seg.voAudioPath) : null,
    path.join(projectDir, 'vo', `${segId}.wav`),
  ].filter(Boolean);

  const realAlignCandidates = [
    seg.voAlignPath ? path.resolve(projectDir, seg.voAlignPath) : null,
    path.join(projectDir, 'vo', `${segId}_align.json`),
    path.join(projectDir, 'vo', `${segId}.json`),
  ].filter(Boolean);

  let resolvedVoWav = realWavCandidates.find((p) => fs.existsSync(p)) ?? null;
  let resolvedAlignPath = realAlignCandidates.find((p) => fs.existsSync(p)) ?? null;
  let voSource = 'real_dropin';

  let words = [];
  if (resolvedVoWav && resolvedAlignPath) {
    const rawAlign = JSON.parse(fs.readFileSync(resolvedAlignPath, 'utf8'));
    words = Array.isArray(rawAlign) ? rawAlign : Array.isArray(rawAlign.words) ? rawAlign.words : [];
  } else {
    voSource = 'deterministic_placeholder';
    const phDir = path.join(projectDir, 'vo', '_placeholder');
    resolvedVoWav = path.join(phDir, `${segId}.wav`);
    resolvedAlignPath = path.join(phDir, `${segId}_align.json`);
    words = synthesizePlaceholderVo(seg, resolvedVoWav, resolvedAlignPath);
  }

  const captions = buildCaptions(words, seg.voCues);

  // Align shots to real/placeholder VO cue endpoints by flexing `absorbSlack: true` holds
  const lockedSeg = JSON.parse(JSON.stringify(seg));
  const shots = lockedSeg.shots;
  let slackAdjustments = 0;

  // Map shotId -> required latest VO end inside that shot
  const shotRequiredEnd = new Map();
  for (const cap of captions) {
    if (cap.shotId) {
      const prev = shotRequiredEnd.get(cap.shotId) ?? 0;
      shotRequiredEnd.set(cap.shotId, Math.max(prev, cap.end + 0.12));
    }
  }

  // Walk shots sequentially and adjust slack-absorbing shots if VO extends past shot boundary
  let shiftAccum = 0;
  const fps = lockedSeg.fps || 24;
  for (let i = 0; i < shots.length; i++) {
    const sh = shots[i];
    const baseDur = Math.max(0.25, sh.t1 - sh.t0);
    sh.t0 = Math.round((sh.t0 + shiftAccum) * fps) / fps;
    let nextT1 = Math.round((sh.t0 + baseDur) * fps) / fps;

    const reqEnd = shotRequiredEnd.get(sh.shotId);
    if (sh.absorbSlack && reqEnd && reqEnd > nextT1) {
      const extra = Math.ceil((reqEnd - nextT1) * fps) / fps;
      nextT1 = Math.round((nextT1 + extra) * fps) / fps;
      shiftAccum += extra;
      slackAdjustments++;
    }
    sh.t1 = nextT1;
  }

  // Ensure total duration matches last shot end (and at least VO audio duration)
  const lastShot = shots[shots.length - 1];
  const voDur = probeAudioDuration(resolvedVoWav);
  if (lastShot) {
    if (voDur > lastShot.t1 && lastShot.absorbSlack) {
      lastShot.t1 = Math.ceil(voDur * fps) / fps;
      slackAdjustments++;
    }
    lockedSeg.durationSec = Number(lastShot.t1.toFixed(4));
  }

  // Store resolved relative VO path for mix-audio.mjs (zero-code handoff)
  lockedSeg.voAudioPath = path.relative(projectDir, resolvedVoWav);
  lockedSeg.voAlignPath = path.relative(projectDir, resolvedAlignPath);

  fs.mkdirSync(path.dirname(args.outLocked), { recursive: true });
  fs.writeFileSync(args.outLocked, JSON.stringify(lockedSeg, null, 2));

  // Write SRT & VTT subtitles
  const outSrt = args.outSrt || args.outLocked.replace(/\.json$/i, '.srt');
  const outVtt = args.outVtt || args.outLocked.replace(/\.json$/i, '.vtt');

  const srtLines = captions.map(
    (c, idx) => `${idx + 1}\n${formatSrtTime(c.start)} --> ${formatSrtTime(c.end)}\n${c.text}\n`
  );
  const vttLines = [
    'WEBVTT\n',
    ...captions.map((c) => `${formatVttTime(c.start)} --> ${formatVttTime(c.end)}\n${c.text}\n`),
  ];

  fs.writeFileSync(outSrt, srtLines.join('\n'));
  fs.writeFileSync(outVtt, vttLines.join('\n'));

  console.log(
    JSON.stringify({
      ok: true,
      segmentId: segId,
      voSource,
      voAudioPath: lockedSeg.voAudioPath,
      wordCount: words.length,
      captionCount: captions.length,
      slackAdjustments,
      lockedDurationSec: lockedSeg.durationSec,
      outLocked: args.outLocked,
      outSrt,
      outVtt,
    })
  );
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}
