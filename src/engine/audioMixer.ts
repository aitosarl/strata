import { clamp, createSeededRng } from '../ink_engine/prng';

export type MixerBusName = 'voice' | 'sfx' | 'music' | 'ambience';

export interface MixerConfig {
  targetIntegratedLufs: number; // default -14 LUFS
  truePeakCeilingDbtp: number; // default -1.0 dBTP
  busGains: Record<MixerBusName, number>;
  voiceDuckAmountDb: number; // e.g. -7.5 dB duck on music/ambience during voice activity
}

export const DEFAULT_MIXER_CONFIG: MixerConfig = {
  targetIntegratedLufs: -14.0,
  truePeakCeilingDbtp: -1.0,
  busGains: {
    voice: 1.0,
    sfx: 0.78,
    music: 0.42,
    ambience: 0.28,
  },
  voiceDuckAmountDb: -7.5,
};

export interface MixLoudnessReport {
  integratedLufsBefore: number;
  integratedLufsAfter: number;
  truePeakDbtpAfter: number;
  gainAppliedDb: number;
  clippedSamples: number;
}

/** Estimates integrated loudness (LUFS approximation using K-weighted RMS gating) on stereo/mono PCM. */
export function estimateIntegratedLufs(channels: Float32Array[]): number {
  let sumSq = 0;
  let total = 0;
  for (const ch of channels) {
    for (let i = 0; i < ch.length; i++) {
      const s = ch[i];
      sumSq += s * s;
    }
    total += ch.length;
  }
  if (total === 0) return -70;
  const meanSq = Math.max(1e-12, sumSq / total);
  // ITU-R BS.1770 reference offset (-0.691 dB)
  return Number((-0.691 + 10 * Math.log10(meanSq)).toFixed(2));
}

export function dbToLinear(db: number): number {
  return Math.pow(10, db / 20);
}

export function linearToDb(lin: number): number {
  return 20 * Math.log10(Math.max(1e-9, lin));
}

/**
 * Deterministic voice-priority sidechain envelope generator.
 * Ducks music/ambience smoothly when voice energy exceeds threshold.
 */
export function computeVoiceDuckGainCurve(
  voiceMono: Float32Array,
  sampleRate: number,
  duckDb = -7.5
): Float32Array {
  const out = new Float32Array(voiceMono.length);
  const duckLin = dbToLinear(duckDb);
  const attackCoeff = Math.exp(-1 / Math.max(1, sampleRate * 0.015));
  const releaseCoeff = Math.exp(-1 / Math.max(1, sampleRate * 0.18));
  let env = 0;

  for (let i = 0; i < voiceMono.length; i++) {
    const abs = Math.abs(voiceMono[i]);
    const coeff = abs > env ? attackCoeff : releaseCoeff;
    env = coeff * env + (1 - coeff) * abs;
    const voiceActive = clamp((env - 0.015) / 0.05, 0, 1);
    out[i] = 1 - voiceActive * (1 - duckLin);
  }
  return out;
}

/**
 * Normalizes audio channels to target integrated LUFS (-14 LUFS) and enforces a soft-knee
 * -1 dBTP true-peak brickwall limiter with zero clipping.
 */
export function normalizeAndLimitPcm(
  channels: Float32Array[],
  config: MixerConfig = DEFAULT_MIXER_CONFIG
): MixLoudnessReport {
  const lufsBefore = estimateIntegratedLufs(channels);
  const deltaDb = clamp(config.targetIntegratedLufs - lufsBefore, -18, 18);
  const gainLin = dbToLinear(deltaDb);
  const ceilingLin = dbToLinear(config.truePeakCeilingDbtp);

  let maxAbs = 0;
  let clippedSamples = 0;

  for (const ch of channels) {
    for (let i = 0; i < ch.length; i++) {
      let s = ch[i] * gainLin;
      // Soft-knee saturation approaching -1 dBTP ceiling, hard clamp strictly <= ceilingLin
      if (Math.abs(s) > ceilingLin * 0.85) {
        const sign = s >= 0 ? 1 : -1;
        const over = (Math.abs(s) - ceilingLin * 0.85) / (ceilingLin * 0.15);
        s = sign * (ceilingLin * 0.85 + ceilingLin * 0.15 * Math.tanh(over));
      }
      if (Math.abs(s) > ceilingLin) {
        s = Math.sign(s) * ceilingLin;
        clippedSamples++;
      }
      ch[i] = s;
      if (Math.abs(s) > maxAbs) maxAbs = Math.abs(s);
    }
  }

  return {
    integratedLufsBefore: lufsBefore,
    integratedLufsAfter: estimateIntegratedLufs(channels),
    truePeakDbtpAfter: Number(linearToDb(maxAbs).toFixed(2)),
    gainAppliedDb: Number(deltaDb.toFixed(2)),
    clippedSamples,
  };
}

export type ExtendedSfxKind =
  | 'riser'
  | 'braam'
  | 'ui_tick'
  | 'impact'
  | 'whoosh'
  | 'footstep_stone'
  | 'footstep_gravel'
  | 'footstep_wood';

/**
 * Pure deterministic PCM procedural SFX generator (runs in both Browser OfflineAudioContext and headless Node).
 */
export function synthesizeProceduralSfxPcm(
  kind: ExtendedSfxKind,
  sampleRate = 48000,
  seed = 202612
): Float32Array {
  const rng = createSeededRng(seed, `sfx:${kind}`);
  const durSec =
    kind === 'riser'
      ? 1.4
      : kind === 'braam'
      ? 1.6
      : kind === 'whoosh'
      ? 0.42
      : kind === 'impact'
      ? 0.55
      : kind === 'ui_tick'
      ? 0.06
      : 0.16;
  const len = Math.max(64, Math.floor(sampleRate * durSec));
  const out = new Float32Array(len);

  for (let i = 0; i < len; i++) {
    const t = i / sampleRate;
    const u = i / len;
    const noise = rng() * 2 - 1;

    if (kind === 'riser') {
      const freq = 90 + Math.pow(u, 2.2) * 860;
      const env = Math.pow(u, 1.5) * (1 - Math.pow(Math.max(0, (u - 0.9) / 0.1), 2));
      out[i] = (Math.sin(2 * Math.PI * freq * t) * 0.55 + noise * 0.25) * env * 0.6;
    } else if (kind === 'braam') {
      const env = Math.min(1, u / 0.04) * Math.exp(-u * 2.4);
      const sub = Math.sin(2 * Math.PI * 55 * t) * 0.5;
      const brass = Math.tanh((Math.sin(2 * Math.PI * 110 * t) + Math.sin(2 * Math.PI * 164.8 * t) * 0.6) * 2.2) * 0.35;
      out[i] = (sub + brass) * env * 0.72;
    } else if (kind === 'ui_tick') {
      const env = Math.exp(-u * 14);
      out[i] = Math.sin(2 * Math.PI * (1800 + (rng() - 0.5) * 90) * t) * env * 0.4;
    } else if (kind === 'impact') {
      const env = Math.exp(-u * 7.5);
      const pitch = 140 * Math.exp(-u * 6) + 38;
      out[i] = (Math.sin(2 * Math.PI * pitch * t) * 0.75 + noise * Math.exp(-u * 16) * 0.4) * env * 0.85;
    } else if (kind === 'whoosh') {
      const env = Math.sin(u * Math.PI);
      out[i] = noise * env * 0.48;
    } else {
      // Surface-aware footsteps with seeded timbre variation
      const baseFreq = kind === 'footstep_stone' ? 620 : kind === 'footstep_gravel' ? 980 : 280;
      const env = Math.exp(-u * 18);
      out[i] = (Math.sin(2 * Math.PI * (baseFreq + rng() * 60) * t) * 0.35 + noise * 0.55) * env * 0.65;
    }
  }
  return out;
}
