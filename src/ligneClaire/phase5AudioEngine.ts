import { mulberry32 } from '../ink_engine/prng';
import { encodeStereoPcm16Wav } from '../core/wavEncoder';
import {
  PHASE4_DURATION_SEC,
  PHASE4_FPS,
  PHASE4_SHOTS,
  PHASE4_TIMELINE_CUES,
} from './phase4Timeline';

export { encodeStereoPcm16Wav };

export interface Phase5StereoPcmMix {
  sampleRate: number;
  durationSec: number;
  numSamples: number;
  left: Float32Array<ArrayBuffer>;
  right: Float32Array<ArrayBuffer>;
  peakAmplitude: number;
  cueTriggerCount: number;
}

export interface Phase5RenderCliOptions {
  preset: '1080p' | '4k';
  url?: string;
  outputMp4?: string;
  arabicVoPath?: string;
  burnSubtitles?: boolean;
  subtitleFont?: string;
}

/**
 * Phase 5 — Deterministic Contact-Timed SFX Mix Synthesizer.
 *
 * Generates a 48kHz stereo PCM soundtrack aligned to the exact 24fps frame numbers of
 * `PHASE4_SHOTS` and `PHASE4_TIMELINE_CUES` (rain beds, Aachen stone resonance, Baghdad
 * brass astrolabe chimes, wooden desk taps, impact spark crackles, and shot-cut page swells).
 * 100% deterministic via `mulberry32` — works identically in Node.js (FFmpeg) and Browser.
 */
export function synthesizePhase5AudioMix(
  sampleRate = 48000,
  seed = 158205
): Phase5StereoPcmMix {
  const durationSec = PHASE4_DURATION_SEC;
  const numSamples = Math.round(durationSec * sampleRate);
  const left = new Float32Array(numSamples);
  const right = new Float32Array(numSamples);
  const rng = mulberry32(seed);

  // Simple 1-pole low-pass noise state for rain & room ambience
  let lpL = 0;
  let lpR = 0;

  // 1) Continuous per-shot ambient beds (rain drizzle, Aachen stone choir drone, Baghdad storm, Study room tone)
  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const frame = t * PHASE4_FPS;
    const shotIdx =
      frame < 90 ? 0 : frame < 180 ? 1 : frame < 270 ? 2 : 3;
    const shot = PHASE4_SHOTS[shotIdx];

    // Smooth 60ms fade at boundaries to avoid clicks
    const shotStartSec = shot.startFrame / PHASE4_FPS;
    const shotEndSec = (shot.endFrame + 1) / PHASE4_FPS;
    const fadeIn = Math.min(1, Math.max(0, (t - shotStartSec) / 0.06));
    const fadeOut = Math.min(1, Math.max(0, (shotEndSec - t) / 0.06));
    const env = fadeIn * fadeOut;

    const wL = rng() * 2 - 1;
    const wR = rng() * 2 - 1;

    // Rain / wind filtered noise
    const cutoff = shot.baseRain > 0.4 ? 0.16 : 0.09;
    lpL += (wL - lpL) * cutoff;
    lpR += (wR - lpR) * cutoff;
    const rainBedL = lpL * shot.baseRain * 0.22;
    const rainBedR = lpR * shot.baseRain * 0.22;

    // Subtle harmonic tonal bed tailored to each historical location
    let toneL = 0;
    let toneR = 0;
    if (shotIdx === 0) {
      // Rome afternoon warmth (gentle low fifth)
      toneL = Math.sin(2 * Math.PI * 110 * t) * 0.035 + Math.sin(2 * Math.PI * 165 * t) * 0.018;
      toneR = Math.sin(2 * Math.PI * 110 * t + 0.2) * 0.035 + Math.sin(2 * Math.PI * 165 * t) * 0.018;
    } else if (shotIdx === 1) {
      // Aachen Palatine stone cathedral resonance (D2 + A2 + F#3 soft organ shimmer)
      toneL =
        Math.sin(2 * Math.PI * 73.42 * t) * 0.07 +
        Math.sin(2 * Math.PI * 110.0 * t) * 0.045 +
        Math.sin(2 * Math.PI * 185.0 * t) * 0.02;
      toneR =
        Math.sin(2 * Math.PI * 73.42 * t + 0.4) * 0.07 +
        Math.sin(2 * Math.PI * 110.0 * t + 0.15) * 0.045 +
        Math.sin(2 * Math.PI * 185.0 * t + 0.6) * 0.02;
    } else if (shotIdx === 2) {
      // Baghdad observatory brass harmonic shimmer
      toneL = Math.sin(2 * Math.PI * 146.83 * t) * 0.04 + Math.sin(2 * Math.PI * 220.0 * t) * 0.025;
      toneR = Math.sin(2 * Math.PI * 146.83 * t + 0.3) * 0.04 + Math.sin(2 * Math.PI * 220.0 * t + 0.2) * 0.025;
    } else {
      // Study room warm candlelight quietude
      toneL = Math.sin(2 * Math.PI * 98.0 * t) * 0.028;
      toneR = Math.sin(2 * Math.PI * 98.0 * t + 0.1) * 0.028;
    }

    left[i] = (rainBedL + toneL) * env;
    right[i] = (rainBedR + toneR) * env;
  }

  // 2) Stamp Contact-Timed SFX Transients on every Timeline Cue (impact sparks & shot cuts)
  let cueTriggerCount = 0;
  for (const cue of PHASE4_TIMELINE_CUES) {
    const startSample = Math.floor(cue.timeSec * sampleRate);
    if (startSample >= numSamples) continue;

    if (cue.kind === 'impact_spark') {
      cueTriggerCount++;
      const isBaghdad = cue.shotId === 'shot3_baghdad';
      const isAachen = cue.shotId === 'shot2_aachen';
      const durSamples = Math.min(numSamples - startSample, Math.floor(0.55 * sampleRate));

      for (let k = 0; k < durSamples; k++) {
        const dt = k / sampleRate;
        const idx = startSample + k;

        // Crisp physical contact thud (wood desk / stone plinth)
        const bodyFreq = isAachen ? 96 : isBaghdad ? 240 : 148;
        const bodyEnv = Math.exp(-dt * (isAachen ? 9.5 : 18.0));
        const thud = Math.sin(2 * Math.PI * bodyFreq * dt * (1 - dt * 0.35)) * bodyEnv * 0.36;

        // Metallic brass astrolabe ping / golden spark crackle
        const chimeFreq = isBaghdad ? 880 : isAachen ? 587.3 : 660;
        const chimeEnv = Math.exp(-dt * (isBaghdad ? 5.2 : 11.0));
        const chime =
          (Math.sin(2 * Math.PI * chimeFreq * dt) * 0.6 +
            Math.sin(2 * Math.PI * chimeFreq * 1.503 * dt) * 0.3 +
            Math.sin(2 * Math.PI * chimeFreq * 2.76 * dt) * 0.15) *
          chimeEnv *
          (isBaghdad ? 0.24 : 0.12);

        // High-frequency spark sizzle burst (first 160ms)
        const sparkEnv = Math.exp(-dt * 24.0);
        const crackleL = (rng() * 2 - 1) * sparkEnv * 0.18;
        const crackleR = (rng() * 2 - 1) * sparkEnv * 0.18;

        left[idx] += thud + chime * 0.92 + crackleL;
        right[idx] += thud + chime * 1.08 + crackleR;
      }
    } else if (cue.kind === 'camera_cut' && cue.frame > 0) {
      cueTriggerCount++;
      // Subtle Ligne Claire folio page-turn / air-whoosh transition accent (180ms)
      const durSamples = Math.min(numSamples - startSample, Math.floor(0.18 * sampleRate));
      let filt = 0;
      for (let k = 0; k < durSamples; k++) {
        const dt = k / sampleRate;
        const u = dt / 0.18;
        const env = Math.sin(u * Math.PI) * 0.14;
        filt += (rng() * 2 - 1 - filt) * (0.05 + u * 0.18);
        left[startSample + k] += filt * env;
        right[startSample + k] += filt * env * 0.95;
      }
    }
  }

  // 3) Soft tanh limiter to guarantee crisp broadcast headroom (no clipping)
  let peakAmplitude = 0;
  for (let i = 0; i < numSamples; i++) {
    left[i] = Math.tanh(left[i] * 1.15) * 0.92;
    right[i] = Math.tanh(right[i] * 1.15) * 0.92;
    const p = Math.max(Math.abs(left[i]), Math.abs(right[i]));
    if (p > peakAmplitude) peakAmplitude = p;
  }

  return {
    sampleRate,
    durationSec,
    numSamples,
    left,
    right,
    peakAmplitude: Number(peakAmplitude.toFixed(4)),
    cueTriggerCount,
  };
}

function formatSubtitleTime(sec: number, sep: ',' | '.'): string {
  const totalMs = Math.max(0, Math.round(sec * 1000));
  const hrs = Math.floor(totalMs / 3600000);
  const mins = Math.floor((totalMs % 3600000) / 60000);
  const secs = Math.floor((totalMs % 60000) / 1000);
  const ms = totalMs % 1000;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(
    2,
    '0'
  )}${sep}${String(ms).padStart(3, '0')}`;
}

/** Wraps Arabic text with Unicode RLE/PDF directional markers for broadcast-safe RTL shaping. */
function wrapArabicRtl(text: string): string {
  return `\u202B${text}\u202C`;
}

/** Generates frame-exact Arabic / Bilingual VO subtitle files (`.srt` or `.vtt`) with RTL markers. */
export function generatePhase5Subtitles(
  format: 'srt' | 'vtt' = 'srt',
  lang: 'ar' | 'en' | 'bilingual' = 'bilingual'
): string {
  const sep = format === 'srt' ? ',' : '.';
  const lines: string[] = [];
  if (format === 'vtt') {
    lines.push('WEBVTT', '');
  }

  PHASE4_SHOTS.forEach((shot, idx) => {
    const t0 = shot.startFrame / PHASE4_FPS;
    const t1 = (shot.endFrame + 1) / PHASE4_FPS;
    if (format === 'srt') lines.push(String(idx + 1));
    lines.push(`${formatSubtitleTime(t0, sep)} --> ${formatSubtitleTime(t1, sep)}`);
    if (lang === 'ar') {
      lines.push(wrapArabicRtl(shot.voCueArabic));
    } else if (lang === 'en') {
      lines.push(shot.voCueEnglish);
    } else {
      lines.push(wrapArabicRtl(shot.voCueArabic));
      lines.push(shot.voCueEnglish);
    }
    lines.push('');
  });

  return lines.join('\n');
}

/** Builds the deterministic Playwright + FFmpeg CLI command for 1080p or 4K H.264 mastering. */
export function buildPhase5RenderCommand(opts: Phase5RenderCliOptions): string {
  const parts = [
    'node scripts/render-phase5-video.mjs',
    `--preset ${opts.preset}`,
    `--url ${opts.url ?? 'http://localhost:3000'}`,
    `--out ${opts.outputMp4 ?? `exports/ligne_claire_${opts.preset}.mp4`}`,
  ];
  if (opts.arabicVoPath) {
    parts.push(`--vo ${opts.arabicVoPath}`);
  }
  if (opts.burnSubtitles) {
    parts.push('--burn-subs');
    if (opts.subtitleFont) {
      parts.push(`--sub-font "${opts.subtitleFont}"`);
    }
  }
  return parts.join(' ');
}

export type CinemaMasterPreset = 'draft_540p' | 'short_9x16' | 'contact_sheet' | 'master_10bit_4k';

export interface CinemaMasterCliOptions {
  preset: CinemaMasterPreset;
  clipId?: string;
  workers?: number;
  chunkSec?: number;
  url?: string;
  audioJsonPath?: string;
}

/**
 * Generates the exact runnable Gate 2 Chunked Raw-Pipe Cinema CLI command
 * (`scripts/render-cinema-master.mjs` using uncompressed raw RGBA / 16-bit readback pipes).
 */
export function buildCinemaMasterCliCommand(opts: CinemaMasterCliOptions): string {
  const url = opts.url ?? 'http://localhost:3000';
  const workers = Math.max(1, Math.min(8, Math.round(opts.workers ?? 4)));
  const chunkSec = Math.max(4, Math.min(60, Math.round(opts.chunkSec ?? 30)));
  const parts = ['npx tsx scripts/render-cinema-master.mjs', `--url ${url}`];

  if (opts.preset === 'draft_540p') {
    parts.push('--draft', `--workers ${workers}`, `--chunk-sec ${chunkSec}`, '--out exports/draft_540p_12fps.mp4');
  } else if (opts.preset === 'short_9x16') {
    const clip = opts.clipId || 'ch4_dinar';
    parts.push('--format short', `--clip ${clip}`, `--workers ${Math.min(workers, 2)}`, `--out exports/short_${clip}_9x16.mp4`);
  } else if (opts.preset === 'contact_sheet') {
    parts.push('--contact-sheet', '--out exports/qa_contact_sheet.png');
  } else {
    parts.push(
      '--master-10bit',
      '--res 4k',
      `--workers ${workers}`,
      `--chunk-sec ${chunkSec}`,
      '--out exports/cinema_master_4k_10bit.mp4'
    );
  }

  if (opts.audioJsonPath) {
    parts.push(`--audio-json ${opts.audioJsonPath}`);
  }
  return parts.join(' ');
}

/** Lightweight browser Web Audio previewer synced to the Phase 4/5 24fps scrubber. */
export class Phase5BrowserAudioPreview {
  private ctx: AudioContext | null = null;
  private buffer: AudioBuffer | null = null;
  private source: AudioBufferSourceNode | null = null;
  private gainNode: GainNode | null = null;
  private mix: Phase5StereoPcmMix | null = null;

  public ensureMix(): Phase5StereoPcmMix {
    if (!this.mix) {
      this.mix = synthesizePhase5AudioMix(48000, 158205);
    }
    return this.mix;
  }

  public async playFrom(offsetSec: number): Promise<void> {
    if (typeof window === 'undefined') return;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    if (!this.ctx) {
      this.ctx = new AudioCtx({ sampleRate: 48000 });
      this.gainNode = this.ctx.createGain();
      this.gainNode.gain.value = 0.85;
      this.gainNode.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }

    const mix = this.ensureMix();
    if (!this.buffer) {
      this.buffer = this.ctx.createBuffer(2, mix.numSamples, mix.sampleRate);
      this.buffer.copyToChannel(mix.left, 0);
      this.buffer.copyToChannel(mix.right, 1);
    }

    this.stop();
    const src = this.ctx.createBufferSource();
    src.buffer = this.buffer;
    src.loop = true;
    src.connect(this.gainNode!);
    const safeOffset = ((offsetSec % mix.durationSec) + mix.durationSec) % mix.durationSec;
    src.start(0, safeOffset);
    this.source = src;
  }

  public stop(): void {
    if (this.source) {
      try {
        this.source.stop();
      } catch {
        // already stopped
      }
      this.source.disconnect();
      this.source = null;
    }
  }

  public dispose(): void {
    this.stop();
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.buffer = null;
    this.gainNode = null;
  }
}
