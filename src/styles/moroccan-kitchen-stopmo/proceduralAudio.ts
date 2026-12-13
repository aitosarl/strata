import { clamp, mulberry32 } from '../../ink_engine/prng';
import {
  MOROCCAN_STOPMO_FPS,
  MOROCCAN_TIMELINE_DURATION_SEC,
} from './timeline';
import { MIDA_OUTRO_DURATION_SEC, MIDA_OUTRO_LOGO_SNAP_SEC } from './midaOutro';

/**
 * 100% Procedural Code-Only Web Audio API / OfflineAudioContext Foley Engine
 * for `moroccan-kitchen-stopmo` (45 seconds, 48 kHz stereo).
 *
 * Strict constraints:
 *  - Zero external audio URLs, zero MP3/WAV imports.
 *  - 100% deterministic: all noise buffers and organic micro-variations use `mulberry32`.
 *  - Renders a deterministic 45-second 48 kHz `AudioBuffer` via `OfflineAudioContext`,
 *    used both for sample-accurate real-time scrubber playback and PCM16 WAV export.
 *
 * 5 Dry, Tactile Stop-Motion SFX Cues:
 *  1. `clay_clink`  (0.2s lid pop, 24.0s lid seat, 36.0s lid pop):
 *     Two short bandpass-filtered sine/triangle pings (780 Hz + 1420 Hz, 65 ms decay).
 *  2. `wood_pop`    (12 fps onion-cube & meatball snaps between 4.5s and 12.5s):
 *     Short hollow wood-block pitch drop (420 Hz -> 190 Hz, 35 ms).
 *  3. `oil_glug`    (13.5s–16.0s):
 *     Warm low-pass resonant sweep (180 Hz -> 340 Hz) pulsing on every 3rd stepped frame (0.25s).
 *  4. `sizzle_bed`  (16.0s–36.0s):
 *     High-pass filtered noise (>2.5 kHz) at -18 dB, automatically ducked by -8 dB
 *     when the cutaway lid closes at 24.0s.
 *  5. `bubble_pop`  (25.0s–35.0s) + herb-scatter chime/rustle (37.0s):
 *     Quiet dampened sine pops (320 Hz -> 600 Hz, 30 ms) synced to the rising broth bubbles,
 *     plus a crisp chime and dry herb-scatter rustle at 37.0s.
 */

export const MOROCCAN_AUDIO_SAMPLE_RATE = 48000;
export const MOROCCAN_AUDIO_CHANNELS = 2;
export const MOROCCAN_AUDIO_DURATION_SEC = MOROCCAN_TIMELINE_DURATION_SEC;

export type MoroccanSfxCueType =
  | 'clay_clink'
  | 'wood_pop'
  | 'oil_glug'
  | 'sizzle_bed'
  | 'bubble_pop'
  | 'herb_chime';

export interface MoroccanAudioCueEvent {
  readonly type: MoroccanSfxCueType;
  readonly timeSec: number;
  readonly durationSec: number;
  readonly gainDb: number;
  readonly pan: number;
  readonly label: string;
}

export interface RenderedMoroccanAudio {
  readonly buffer: AudioBuffer;
  readonly sampleRate: number;
  readonly durationSec: number;
  readonly channels: number;
  readonly cues: readonly MoroccanAudioCueEvent[];
  readonly peakLinear: number;
  readonly rmsDb: number;
}

function dbToLinear(db: number): number {
  return Math.pow(10, db / 20);
}

function quantize12Fps(t: number): number {
  return Math.floor(t * MOROCCAN_STOPMO_FPS) / MOROCCAN_STOPMO_FPS;
}

/**
 * Generates a deterministic white-noise AudioBuffer using `mulberry32`.
 * When `crackleDensity > 0`, weaves subtle high-frequency oil-sizzle crackle impulses
 * so the high-pass sizzle bed reads as organic hot olive oil rather than flat static.
 */
function createDeterministicNoiseBuffer(
  ctx: BaseAudioContext,
  durationSec: number,
  seed: number,
  crackleDensity = 0
): AudioBuffer {
  const length = Math.max(1, Math.ceil(durationSec * ctx.sampleRate));
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  const randL = mulberry32(seed ^ 0x4a19b213);
  const randR = mulberry32(seed ^ 0x7c3e89f1);

  const chL = buffer.getChannelData(0);
  const chR = buffer.getChannelData(1);

  for (let i = 0; i < length; i++) {
    let l = randL() * 2 - 1;
    let r = randR() * 2 - 1;

    if (crackleDensity > 0) {
      // Sparse tactile olive-oil crackle pops baked deterministically into the sizzle stream
      const pL = randL();
      const pR = randR();
      if (pL < crackleDensity) {
        l = clamp(l * 0.4 + (randL() * 2 - 1) * 2.2, -1, 1);
      } else {
        l *= 0.48;
      }
      if (pR < crackleDensity) {
        r = clamp(r * 0.4 + (randR() * 2 - 1) * 2.2, -1, 1);
      } else {
        r *= 0.48;
      }
    }

    chL[i] = l;
    chR[i] = r;
  }
  return buffer;
}

function createStereoDestination(
  ctx: BaseAudioContext,
  master: AudioNode,
  pan: number
): AudioNode {
  if (typeof ctx.createStereoPanner === 'function') {
    const panner = ctx.createStereoPanner();
    panner.pan.value = clamp(pan, -0.85, 0.85);
    panner.connect(master);
    return panner;
  }
  return master;
}

/**
 * 1. `clay_clink`: Two short bandpass-filtered sine/triangle pings (780 Hz + 1420 Hz, 65 ms decay)
 *    for dry, crisp terracotta pottery contact.
 */
function scheduleClayClink(
  ctx: BaseAudioContext,
  master: AudioNode,
  timeSec: number,
  gainDb: number,
  pan: number,
  seed: number
): void {
  const rand = mulberry32(seed);
  const pitchJitter = 1 + (rand() - 0.5) * 0.025;
  const f1 = 780 * pitchJitter;
  const f2 = 1420 * pitchJitter;
  const decaySec = 0.065;
  const gainLinear = dbToLinear(gainDb);

  const dest = createStereoDestination(ctx, master, pan);

  // Ping A: Fundamental hollow terracotta resonance (780 Hz sine through tight bandpass)
  const osc1 = ctx.createOscillator();
  osc1.type = 'sine';
  osc1.frequency.setValueAtTime(f1, timeSec);
  osc1.frequency.exponentialRampToValueAtTime(f1 * 0.96, timeSec + decaySec);

  const bp1 = ctx.createBiquadFilter();
  bp1.type = 'bandpass';
  bp1.frequency.setValueAtTime(f1, timeSec);
  bp1.Q.setValueAtTime(6.5, timeSec);

  const env1 = ctx.createGain();
  env1.gain.setValueAtTime(0.0001, timeSec);
  env1.gain.linearRampToValueAtTime(gainLinear * 0.82, timeSec + 0.0018);
  env1.gain.exponentialRampToValueAtTime(0.0004, timeSec + decaySec);

  osc1.connect(bp1);
  bp1.connect(env1);
  env1.connect(dest);
  osc1.start(timeSec);
  osc1.stop(timeSec + decaySec + 0.015);

  // Ping B: Crisp ceramic rim overtone (1420 Hz triangle through resonant bandpass)
  const osc2 = ctx.createOscillator();
  osc2.type = 'triangle';
  osc2.frequency.setValueAtTime(f2, timeSec);
  osc2.frequency.exponentialRampToValueAtTime(f2 * 0.94, timeSec + decaySec);

  const bp2 = ctx.createBiquadFilter();
  bp2.type = 'bandpass';
  bp2.frequency.setValueAtTime(f2, timeSec);
  bp2.Q.setValueAtTime(8.5, timeSec);

  const env2 = ctx.createGain();
  env2.gain.setValueAtTime(0.0001, timeSec);
  env2.gain.linearRampToValueAtTime(gainLinear * 0.58, timeSec + 0.0012);
  env2.gain.exponentialRampToValueAtTime(0.0003, timeSec + decaySec * 0.92);

  osc2.connect(bp2);
  bp2.connect(env2);
  env2.connect(dest);
  osc2.start(timeSec);
  osc2.stop(timeSec + decaySec + 0.015);

  // Dry micro-impulse ceramic tap transient (6 ms bandpass click)
  const clickBuf = createDeterministicNoiseBuffer(ctx, 0.012, seed + 17);
  const clickSrc = ctx.createBufferSource();
  clickSrc.buffer = clickBuf;
  const clickBp = ctx.createBiquadFilter();
  clickBp.type = 'bandpass';
  clickBp.frequency.setValueAtTime(2200, timeSec);
  clickBp.Q.setValueAtTime(3.2, timeSec);
  const clickEnv = ctx.createGain();
  clickEnv.gain.setValueAtTime(0.0001, timeSec);
  clickEnv.gain.linearRampToValueAtTime(gainLinear * 0.28, timeSec + 0.0008);
  clickEnv.gain.exponentialRampToValueAtTime(0.0002, timeSec + 0.009);
  clickSrc.connect(clickBp);
  clickBp.connect(clickEnv);
  clickEnv.connect(dest);
  clickSrc.start(timeSec);
  clickSrc.stop(timeSec + 0.012);
}

/**
 * 2. `wood_pop`: Short hollow wood-block pitch drop (420 Hz -> 190 Hz, 35 ms)
 *    for tactile 12 fps onion-cube and kefta meatball snaps on the cedar cutting board.
 */
function scheduleWoodPop(
  ctx: BaseAudioContext,
  master: AudioNode,
  timeSec: number,
  gainDb: number,
  pan: number,
  seed: number
): void {
  const rand = mulberry32(seed);
  const startHz = 420 + (rand() - 0.5) * 26;
  const endHz = 190 + (rand() - 0.5) * 14;
  const durSec = 0.035;
  const gainLinear = dbToLinear(gainDb);

  const dest = createStereoDestination(ctx, master, pan);

  const osc = ctx.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(startHz, timeSec);
  osc.frequency.exponentialRampToValueAtTime(endHz, timeSec + durSec);

  // Subtle hollow wooden body formant
  const oscHarm = ctx.createOscillator();
  oscHarm.type = 'triangle';
  oscHarm.frequency.setValueAtTime(startHz * 1.62, timeSec);
  oscHarm.frequency.exponentialRampToValueAtTime(endHz * 1.48, timeSec + durSec);

  const harmGain = ctx.createGain();
  harmGain.gain.setValueAtTime(0.22, timeSec);

  const bodyFilter = ctx.createBiquadFilter();
  bodyFilter.type = 'bandpass';
  bodyFilter.frequency.setValueAtTime(340, timeSec);
  bodyFilter.Q.setValueAtTime(1.8, timeSec);

  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, timeSec);
  env.gain.linearRampToValueAtTime(gainLinear, timeSec + 0.0014);
  env.gain.exponentialRampToValueAtTime(0.0003, timeSec + durSec);

  osc.connect(bodyFilter);
  oscHarm.connect(harmGain);
  harmGain.connect(bodyFilter);
  bodyFilter.connect(env);
  env.connect(dest);

  osc.start(timeSec);
  oscHarm.start(timeSec);
  osc.stop(timeSec + durSec + 0.01);
  oscHarm.stop(timeSec + durSec + 0.01);
}

/**
 * 3. `oil_glug`: Warm low-pass resonant sweep (180 Hz -> 340 Hz) pulsing on every 3rd
 *    stepped frame (0.25s interval) across 13.5s–16.0s.
 */
function scheduleOilGlugPulse(
  ctx: BaseAudioContext,
  master: AudioNode,
  timeSec: number,
  gainDb: number,
  pan: number,
  seed: number
): void {
  const rand = mulberry32(seed);
  const pulseDur = 0.21;
  const fLow = 180 + (rand() - 0.5) * 14;
  const fHigh = 340 + (rand() - 0.5) * 22;
  const gainLinear = dbToLinear(gainDb);

  const dest = createStereoDestination(ctx, master, pan);

  // Warm viscous fundamental body + filtered breath noise swept through resonant LPF
  const osc = ctx.createOscillator();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(fLow * 0.62, timeSec);
  osc.frequency.exponentialRampToValueAtTime(fHigh * 0.62, timeSec + pulseDur * 0.58);
  osc.frequency.exponentialRampToValueAtTime(fLow * 0.72, timeSec + pulseDur);

  const noiseBuf = createDeterministicNoiseBuffer(ctx, pulseDur + 0.02, seed + 53);
  const noiseSrc = ctx.createBufferSource();
  noiseSrc.buffer = noiseBuf;
  const noiseGain = ctx.createGain();
  noiseGain.gain.setValueAtTime(0.35, timeSec);

  const lpf = ctx.createBiquadFilter();
  lpf.type = 'lowpass';
  lpf.Q.setValueAtTime(7.2, timeSec);
  lpf.frequency.setValueAtTime(fLow, timeSec);
  lpf.frequency.exponentialRampToValueAtTime(fHigh, timeSec + pulseDur * 0.56);
  lpf.frequency.exponentialRampToValueAtTime(fLow * 1.08, timeSec + pulseDur);

  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, timeSec);
  env.gain.linearRampToValueAtTime(gainLinear, timeSec + 0.032);
  env.gain.exponentialRampToValueAtTime(gainLinear * 0.55, timeSec + pulseDur * 0.7);
  env.gain.exponentialRampToValueAtTime(0.0003, timeSec + pulseDur);

  osc.connect(lpf);
  noiseSrc.connect(noiseGain);
  noiseGain.connect(lpf);
  lpf.connect(env);
  env.connect(dest);

  osc.start(timeSec);
  noiseSrc.start(timeSec);
  osc.stop(timeSec + pulseDur + 0.015);
  noiseSrc.stop(timeSec + pulseDur + 0.015);
}

/**
 * 4. `sizzle_bed` (16.0s–36.0s): High-pass filtered noise (>2.5 kHz) at -18 dB,
 *    automatically ducked by -8 dB (to -26 dB) when the cutaway lid closes at 24.0s.
 */
function scheduleSizzleBed(
  ctx: BaseAudioContext,
  master: AudioNode,
  startSec: number,
  duckSec: number,
  endSec: number,
  seed: number
): void {
  const durSec = Math.max(0.1, endSec - startSec);
  const noiseBuf = createDeterministicNoiseBuffer(ctx, durSec + 0.05, seed + 409, 0.0045);
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;

  // Dual high-pass cascade strictly above 2.5 kHz for crisp oil sizzle without low rumble
  const hp1 = ctx.createBiquadFilter();
  hp1.type = 'highpass';
  hp1.frequency.setValueAtTime(2650, startSec);
  hp1.Q.setValueAtTime(0.85, startSec);

  const hp2 = ctx.createBiquadFilter();
  hp2.type = 'highpass';
  hp2.frequency.setValueAtTime(2550, startSec);
  hp2.Q.setValueAtTime(0.707, startSec);

  // Subtle terracotta lid muffle when lid closes at 24.0s
  const coverLp = ctx.createBiquadFilter();
  coverLp.type = 'lowpass';
  coverLp.frequency.setValueAtTime(14500, startSec);
  coverLp.frequency.setValueAtTime(14500, duckSec);
  coverLp.frequency.exponentialRampToValueAtTime(6800, duckSec + 0.18);

  const baseGain = dbToLinear(-18); // -18 dB nominal sizzle bed
  const duckedGain = dbToLinear(-26); // -8 dB lid ducking at 24.0s

  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, startSec);
  env.gain.linearRampToValueAtTime(baseGain, startSec + 0.25);
  env.gain.setValueAtTime(baseGain, duckSec);
  env.gain.exponentialRampToValueAtTime(duckedGain, duckSec + 0.16);
  env.gain.setValueAtTime(duckedGain, endSec - 0.38);
  env.gain.exponentialRampToValueAtTime(0.0001, endSec);

  src.connect(hp1);
  hp1.connect(hp2);
  hp2.connect(coverLp);
  coverLp.connect(env);
  env.connect(master);

  src.start(startSec);
  src.stop(endSec + 0.02);
}

/**
 * 5A. `bubble_pop`: Quiet dampened sine pop (320 Hz -> 600 Hz, 30 ms)
 *     synced to the rising simmering broth bubbles (25.0s–35.0s).
 */
function scheduleBubblePop(
  ctx: BaseAudioContext,
  master: AudioNode,
  timeSec: number,
  gainDb: number,
  pan: number,
  seed: number
): void {
  const rand = mulberry32(seed);
  const startHz = 320 + (rand() - 0.5) * 44;
  const endHz = 600 + (rand() - 0.5) * 76;
  const durSec = 0.03;
  const gainLinear = dbToLinear(gainDb);

  const dest = createStereoDestination(ctx, master, pan);

  const osc = ctx.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(startHz, timeSec);
  osc.frequency.exponentialRampToValueAtTime(endHz, timeSec + durSec);

  // Dampened under-lid softening
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(1600, timeSec);
  lp.Q.setValueAtTime(1.1, timeSec);

  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, timeSec);
  env.gain.linearRampToValueAtTime(gainLinear, timeSec + 0.0022);
  env.gain.exponentialRampToValueAtTime(0.0003, timeSec + durSec);

  osc.connect(lp);
  lp.connect(env);
  env.connect(dest);

  osc.start(timeSec);
  osc.stop(timeSec + durSec + 0.008);
}

/**
 * 5B. Crisp chime & dry fresh cilantro herb-scatter rustle at 37.0s.
 */
function scheduleHerbScatterAndChime(
  ctx: BaseAudioContext,
  master: AudioNode,
  timeSec: number,
  seed: number
): void {
  // Dry chopped-cilantro flutter rustle (bandpass granular noise burst)
  const rustleDur = 0.24;
  const rustleBuf = createDeterministicNoiseBuffer(ctx, rustleDur + 0.02, seed + 811, 0.012);
  const rustleSrc = ctx.createBufferSource();
  rustleSrc.buffer = rustleBuf;

  const rustleBp = ctx.createBiquadFilter();
  rustleBp.type = 'bandpass';
  rustleBp.frequency.setValueAtTime(4200, timeSec);
  rustleBp.Q.setValueAtTime(2.0, timeSec);

  const rustleEnv = ctx.createGain();
  const rustleGain = dbToLinear(-15);
  rustleEnv.gain.setValueAtTime(0.0001, timeSec);
  rustleEnv.gain.linearRampToValueAtTime(rustleGain, timeSec + 0.018);
  rustleEnv.gain.exponentialRampToValueAtTime(rustleGain * 0.45, timeSec + 0.11);
  rustleEnv.gain.exponentialRampToValueAtTime(0.0002, timeSec + rustleDur);

  rustleSrc.connect(rustleBp);
  rustleBp.connect(rustleEnv);
  rustleEnv.connect(master);
  rustleSrc.start(timeSec);
  rustleSrc.stop(timeSec + rustleDur + 0.015);

  // Delicate crisp two-tone culinary finish chime (C6 1046.5 Hz + G6 1568 Hz)
  const chimeNotes: ReadonlyArray<{ hz: number; delay: number; gainDb: number; pan: number }> = [
    { hz: 1046.5, delay: 0.0, gainDb: -16, pan: -0.14 },
    { hz: 1567.98, delay: 0.055, gainDb: -19, pan: 0.14 },
  ];

  for (const n of chimeNotes) {
    const t0 = timeSec + n.delay;
    const dest = createStereoDestination(ctx, master, n.pan);
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(n.hz, t0);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.linearRampToValueAtTime(dbToLinear(n.gainDb), t0 + 0.004);
    env.gain.exponentialRampToValueAtTime(0.0002, t0 + 0.44);

    osc.connect(env);
    env.connect(dest);
    osc.start(t0);
    osc.stop(t0 + 0.46);
  }
}

/**
 * Builds the deterministic 45-second cue manifest synced to the 12 fps stop-motion timeline.
 */
export function buildMoroccanFoleyCueManifest(
  seed = 104729,
  appendOutroAtSec?: number
): readonly MoroccanAudioCueEvent[] {
  const rand = mulberry32(seed ^ 0x51a7c9e3);
  const cues: MoroccanAudioCueEvent[] = [];

  // 1. clay_clink — exact requested triggers at 0.2s (lid pop), 24.0s (lid seat), 36.0s (lid pop)
  //    plus subtle terracotta settle contacts synced with visual stepped lid motion.
  cues.push(
    { type: 'clay_clink', timeSec: 0.2, durationSec: 0.065, gainDb: -8, pan: 0.05, label: 'Lid pop clay clink' },
    { type: 'clay_clink', timeSec: quantize12Fps(1.95), durationSec: 0.065, gainDb: -13, pan: 0.28, label: 'Lid settle on counter' },
    { type: 'clay_clink', timeSec: 24.0, durationSec: 0.065, gainDb: -8.5, pan: 0.0, label: 'Cutaway lid seat clink' },
    { type: 'clay_clink', timeSec: 36.0, durationSec: 0.065, gainDb: -7.5, pan: 0.06, label: 'Final lid pop clay clink' },
    { type: 'clay_clink', timeSec: quantize12Fps(37.35), durationSec: 0.065, gainDb: -13, pan: 0.28, label: 'Final lid rest on counter' }
  );

  // 2. wood_pop — 12 fps stepped onion-cube pops and 10 kefta meatball grid snaps (4.5s – 12.5s)
  const onionPopTimes = [4.75, 5.25, 5.4167, 5.5833, 5.75, 5.9167, 6.0833];
  for (let i = 0; i < onionPopTimes.length; i++) {
    const t = clamp(quantize12Fps(onionPopTimes[i]), 4.5, 12.5);
    cues.push({
      type: 'wood_pop',
      timeSec: t,
      durationSec: 0.035,
      gainDb: i < 2 ? -10.5 : -13.5,
      pan: -0.24 + (rand() - 0.5) * 0.1,
      label: `Onion dice pop ${i + 1}`,
    });
  }

  for (let i = 0; i < 10; i++) {
    // Synced to the 10 kefta meatball snaps onto the 2x5 cedar board grid
    const snapT = clamp(quantize12Fps(6.5 + i * 0.48 + 0.42), 4.5, 12.5);
    const colPan = i % 2 === 0 ? 0.10 : 0.24;
    cues.push({
      type: 'wood_pop',
      timeSec: snapT,
      durationSec: 0.035,
      gainDb: -9.5,
      pan: colPan,
      label: `Kefta snap ${i + 1}/10`,
    });
  }

  // 3. oil_glug — pulsing on every 3rd stepped frame (0.25s) across 13.5s – 16.0s
  for (let step3 = 0; step3 <= 10; step3++) {
    const t = Number((13.5 + step3 * (3 / MOROCCAN_STOPMO_FPS)).toFixed(4));
    if (t > 16.0001) break;
    cues.push({
      type: 'oil_glug',
      timeSec: t,
      durationSec: 0.21,
      gainDb: -11.5 - (step3 === 10 ? 2.5 : 0),
      pan: 0.08,
      label: `Olive oil glug ${step3 + 1}`,
    });
  }

  // 4. sizzle_bed — continuous high-pass (>2.5 kHz) oil/broth sizzle (16.0s – 36.0s, ducked -8 dB at 24.0s)
  cues.push({
    type: 'sizzle_bed',
    timeSec: 16.0,
    durationSec: 20.0,
    gainDb: -18,
    pan: 0.0,
    label: 'Sizzle bed (-18 dB, -8 dB duck at 24s)',
  });

  // 5A. bubble_pop — quiet dampened sine pops synced to the 8 rising broth bubbles (25.0s – 35.0s)
  const bubblePhases = [0.06, 0.19, 0.34, 0.48, 0.61, 0.74, 0.87, 0.95];
  const bubblePans = [-0.22, -0.02, 0.18, 0.26, 0.16, -0.03, -0.20, 0.04];
  const cyclePeriodSec = 1 / 0.72; // Matches timeline.ts simmer bubble rate

  for (let b = 0; b < bubblePhases.length; b++) {
    // Bubble pops right around cycle = 0.80 of each rise cycle
    let popT = 25.0 + ((0.8 - bubblePhases[b] + 1) % 1) * cyclePeriodSec;
    while (popT <= 35.0) {
      const qT = quantize12Fps(popT);
      if (qT >= 25.0 && qT <= 35.0) {
        cues.push({
          type: 'bubble_pop',
          timeSec: qT,
          durationSec: 0.03,
          gainDb: -19.5 + (rand() - 0.5) * 3.0,
          pan: bubblePans[b],
          label: `Broth bubble ${b + 1} pop`,
        });
      }
      popT += cyclePeriodSec;
    }
  }

  // 5B. Crisp chime & herb-scatter rustle at 37.0s (plus subtle scatter settle at 38.33s)
  cues.push({
    type: 'herb_chime',
    timeSec: 37.0,
    durationSec: 0.46,
    gainDb: -15,
    pan: 0.0,
    label: 'Herb scatter rustle + crisp finish chime',
  });

  if (typeof appendOutroAtSec === 'number' && Number.isFinite(appendOutroAtSec) && appendOutroAtSec >= 0) {
    cues.push({
      type: 'clay_clink',
      timeSec: Number((appendOutroAtSec + MIDA_OUTRO_LOGO_SNAP_SEC).toFixed(3)),
      durationSec: 0.065,
      gainDb: -6.5,
      pan: 0.0,
      label: 'MIDA express ceramic plate logo snap clink',
    });
  }

  cues.sort((a, b) => a.timeSec - b.timeSec);
  return cues;
}

/**
 * Renders the complete deterministic 45-second (48 kHz stereo) Foley soundtrack
 * using `OfflineAudioContext`.
 */
export async function renderMoroccanFoleyAudioBuffer(
  seed = 104729,
  durationSec = MOROCCAN_AUDIO_DURATION_SEC,
  masterVolume = 1.0,
  appendOutroAtSec?: number
): Promise<RenderedMoroccanAudio> {
  const OfflineCtx =
    window.OfflineAudioContext ||
    (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext })
      .webkitOfflineAudioContext;
  if (!OfflineCtx) {
    throw new Error('OfflineAudioContext is not supported in this browser.');
  }

  const totalSamples = Math.ceil(durationSec * MOROCCAN_AUDIO_SAMPLE_RATE);
  const ctx = new OfflineCtx(MOROCCAN_AUDIO_CHANNELS, totalSamples, MOROCCAN_AUDIO_SAMPLE_RATE);

  // Subtle master soft-limiter / bus gain scaled by app's master audio volume
  const clampedVol = clamp(masterVolume, 0, 1.5);
  const master = ctx.createGain();
  master.gain.setValueAtTime(0.92 * clampedVol, 0);
  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.setValueAtTime(-6, 0);
  compressor.knee.setValueAtTime(10, 0);
  compressor.ratio.setValueAtTime(4, 0);
  compressor.attack.setValueAtTime(0.003, 0);
  compressor.release.setValueAtTime(0.12, 0);

  master.connect(compressor);
  compressor.connect(ctx.destination);

  const cues = buildMoroccanFoleyCueManifest(seed, appendOutroAtSec);
  for (let i = 0; i < cues.length; i++) {
    const cue = cues[i];
    if (cue.timeSec >= durationSec) continue;
    const cueSeed = (seed ^ Math.imul(i + 1, 0x9e3779b1)) >>> 0;

    switch (cue.type) {
      case 'clay_clink':
        scheduleClayClink(ctx, master, cue.timeSec, cue.gainDb, cue.pan, cueSeed);
        break;
      case 'wood_pop':
        scheduleWoodPop(ctx, master, cue.timeSec, cue.gainDb, cue.pan, cueSeed);
        break;
      case 'oil_glug':
        scheduleOilGlugPulse(ctx, master, cue.timeSec, cue.gainDb, cue.pan, cueSeed);
        break;
      case 'sizzle_bed':
        scheduleSizzleBed(
          ctx,
          master,
          cue.timeSec,
          Math.min(24.0, durationSec),
          Math.min(cue.timeSec + cue.durationSec, durationSec),
          cueSeed
        );
        break;
      case 'bubble_pop':
        scheduleBubblePop(ctx, master, cue.timeSec, cue.gainDb, cue.pan, cueSeed);
        break;
      case 'herb_chime':
        scheduleHerbScatterAndChime(ctx, master, cue.timeSec, cueSeed);
        break;
    }
  }

  const buffer = await ctx.startRendering();

  // Compute deterministic peak & RMS telemetry for QA verification
  let peak = 0;
  let sumSq = 0;
  let totalCount = 0;
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < data.length; i++) {
      const v = Math.abs(data[i]);
      if (v > peak) peak = v;
      sumSq += data[i] * data[i];
    }
    totalCount += data.length;
  }
  const rms = Math.sqrt(sumSq / Math.max(1, totalCount));
  const rmsDb = rms > 1e-8 ? 20 * Math.log10(rms) : -96;

  return {
    buffer,
    sampleRate: buffer.sampleRate,
    durationSec: buffer.duration,
    channels: buffer.numberOfChannels,
    cues,
    peakLinear: Number(peak.toFixed(4)),
    rmsDb: Number(rmsDb.toFixed(2)),
  };
}

/**
 * Encodes an `AudioBuffer` into a standard RIFF PCM 16-bit WAV `ArrayBuffer` (48 kHz).
 */
export function encodeAudioBufferToWav(buffer: AudioBuffer): ArrayBuffer {
  const numChannels = buffer.numberOfChannels;
  const sampleRate = buffer.sampleRate;
  const numFrames = buffer.length;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const dataBytes = numFrames * blockAlign;
  const arrayBuffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(arrayBuffer);

  const writeAscii = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // Format 1 = Linear PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true); // 16-bit samples
  writeAscii(36, 'data');
  view.setUint32(40, dataBytes, true);

  const channelData: Float32Array[] = [];
  for (let c = 0; c < numChannels; c++) {
    channelData.push(buffer.getChannelData(c));
  }

  let offset = 44;
  for (let i = 0; i < numFrames; i++) {
    for (let c = 0; c < numChannels; c++) {
      const sample = clamp(channelData[c][i], -1, 1);
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }

  return arrayBuffer;
}

/**
 * Renders the deterministic 45-second 48 kHz Foley WAV Blob ready for export or FFmpeg muxing.
 */
export async function renderMoroccanFoleyWav(
  seed = 104729,
  durationSec = MOROCCAN_AUDIO_DURATION_SEC,
  masterVolume = 1.0,
  appendOutroAtSec?: number
): Promise<{
  wavBuffer: ArrayBuffer;
  wavBlob: Blob;
  rendered: RenderedMoroccanAudio;
}> {
  const rendered = await renderMoroccanFoleyAudioBuffer(
    seed,
    durationSec,
    masterVolume,
    appendOutroAtSec
  );
  const wavBuffer = encodeAudioBufferToWav(rendered.buffer);
  const wavBlob = new Blob([wavBuffer], { type: 'audio/wav' });
  return { wavBuffer, wavBlob, rendered };
}

/**
 * Renders the deterministic 4-second (48 kHz stereo) MIDA express Outro Foley WAV
 * with the crisp `clay_clink` hit synced to the ceramic plate logo snap at 1.20s.
 */
export async function renderMidaOutroFoleyWav(
  seed = 104729,
  masterVolume = 1.0
): Promise<{
  wavBuffer: ArrayBuffer;
  wavBlob: Blob;
  rendered: RenderedMoroccanAudio;
}> {
  const OfflineCtx =
    window.OfflineAudioContext ||
    (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext })
      .webkitOfflineAudioContext;
  if (!OfflineCtx) {
    throw new Error('OfflineAudioContext is not supported in this browser.');
  }

  const durationSec = MIDA_OUTRO_DURATION_SEC;
  const totalSamples = Math.ceil(durationSec * MOROCCAN_AUDIO_SAMPLE_RATE);
  const ctx = new OfflineCtx(MOROCCAN_AUDIO_CHANNELS, totalSamples, MOROCCAN_AUDIO_SAMPLE_RATE);

  const clampedVol = clamp(masterVolume, 0, 1.5);
  const master = ctx.createGain();
  master.gain.setValueAtTime(0.92 * clampedVol, 0);
  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.setValueAtTime(-6, 0);
  compressor.knee.setValueAtTime(10, 0);
  compressor.ratio.setValueAtTime(4, 0);
  compressor.attack.setValueAtTime(0.003, 0);
  compressor.release.setValueAtTime(0.12, 0);
  master.connect(compressor);
  compressor.connect(ctx.destination);

  const clinkCue: MoroccanAudioCueEvent = {
    type: 'clay_clink',
    timeSec: MIDA_OUTRO_LOGO_SNAP_SEC,
    durationSec: 0.065,
    gainDb: -6.5,
    pan: 0.0,
    label: 'MIDA express ceramic plate logo snap clink',
  };
  scheduleClayClink(ctx, master, clinkCue.timeSec, clinkCue.gainDb, clinkCue.pan, (seed ^ 0x71e4b2a9) >>> 0);

  const buffer = await ctx.startRendering();
  let peak = 0;
  let sumSq = 0;
  let totalCount = 0;
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < data.length; i++) {
      const v = Math.abs(data[i]);
      if (v > peak) peak = v;
      sumSq += data[i] * data[i];
    }
    totalCount += data.length;
  }
  const rms = Math.sqrt(sumSq / Math.max(1, totalCount));
  const rmsDb = rms > 1e-8 ? 20 * Math.log10(rms) : -96;

  const rendered: RenderedMoroccanAudio = {
    buffer,
    sampleRate: buffer.sampleRate,
    durationSec: buffer.duration,
    channels: buffer.numberOfChannels,
    cues: [clinkCue],
    peakLinear: Number(peak.toFixed(4)),
    rmsDb: Number(rmsDb.toFixed(2)),
  };
  const wavBuffer = encodeAudioBufferToWav(buffer);
  const wavBlob = new Blob([wavBuffer], { type: 'audio/wav' });
  return { wavBuffer, wavBlob, rendered };
}

/**
 * Sample-accurate real-time Web Audio playback controller synced to the 45s (+ optional 4s Outro)
 * timeline scrubber. Plays back the exact pre-rendered 48 kHz `OfflineAudioContext` buffer so
 * preview audio matches exported WAV 1:1 with zero drift.
 */
export class MoroccanFoleyPlayer {
  private ctx: AudioContext | null = null;
  private gainNode: GainNode | null = null;
  private source: AudioBufferSourceNode | null = null;
  private rendered: RenderedMoroccanAudio | null = null;
  private renderPromise: Promise<RenderedMoroccanAudio> | null = null;
  private readonly seed: number;
  private readonly totalDurationSec: number;
  private readonly appendOutroAtSec?: number;

  private muted = false;
  private volume = 1.0;
  private playing = false;
  private startAudioTime = 0;
  private startTimelineSec = 0;

  constructor(seed = 104729, includeOutroTail = true) {
    this.seed = seed;
    this.appendOutroAtSec = includeOutroTail ? MOROCCAN_AUDIO_DURATION_SEC : undefined;
    this.totalDurationSec = includeOutroTail
      ? MOROCCAN_AUDIO_DURATION_SEC + MIDA_OUTRO_DURATION_SEC
      : MOROCCAN_AUDIO_DURATION_SEC;
  }

  async ensureBuffer(): Promise<RenderedMoroccanAudio> {
    if (this.rendered) return this.rendered;
    if (!this.renderPromise) {
      this.renderPromise = renderMoroccanFoleyAudioBuffer(
        this.seed,
        this.totalDurationSec,
        1.0,
        this.appendOutroAtSec
      ).then((res) => {
        this.rendered = res;
        return res;
      });
    }
    return this.renderPromise;
  }

  private ensureAudioContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) {
        throw new Error('Web Audio API AudioContext is unavailable.');
      }
      this.ctx = new AudioCtx({ sampleRate: MOROCCAN_AUDIO_SAMPLE_RATE });
      this.gainNode = this.ctx.createGain();
      this.gainNode.gain.value = this.muted ? 0 : this.volume;
      this.gainNode.connect(this.ctx.destination);
    }
    return this.ctx;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.gainNode && this.ctx) {
      this.gainNode.gain.setTargetAtTime(muted ? 0 : this.volume, this.ctx.currentTime, 0.015);
    }
  }

  setVolume(volume: number): void {
    this.volume = clamp(volume, 0, 1.5);
    if (this.gainNode && this.ctx) {
      this.gainNode.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.015);
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  isPlaying(): boolean {
    return this.playing;
  }

  /** Returns the current exact playback clock position in seconds (when playing). */
  getCurrentTimeSec(): number | null {
    if (!this.playing || !this.ctx) return null;
    const elapsed = this.ctx.currentTime - this.startAudioTime;
    return clamp(this.startTimelineSec + elapsed, 0, this.totalDurationSec);
  }

  async startAt(timeSec: number): Promise<void> {
    const clamped = clamp(timeSec, 0, this.totalDurationSec - 0.01);
    const rendered = await this.ensureBuffer();
    const ctx = this.ensureAudioContext();
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    this.stopSource();

    const src = ctx.createBufferSource();
    src.buffer = rendered.buffer;
    if (this.gainNode) {
      src.connect(this.gainNode);
    } else {
      src.connect(ctx.destination);
    }

    const remaining = Math.max(0.01, rendered.durationSec - clamped);
    this.startAudioTime = ctx.currentTime;
    this.startTimelineSec = clamped;
    this.playing = true;

    src.onended = () => {
      if (this.source === src) {
        this.source = null;
        this.playing = false;
      }
    };

    src.start(0, clamped, remaining);
    this.source = src;
  }

  /** Plays a short 180 ms tactile audition slice at `timeSec` when jumping shots while paused. */
  async auditionAt(timeSec: number): Promise<void> {
    if (this.muted || this.playing) return;
    const clamped = clamp(timeSec, 0, this.totalDurationSec - 0.05);
    const rendered = await this.ensureBuffer();
    const ctx = this.ensureAudioContext();
    if (ctx.state === 'suspended') {
      await ctx.resume().catch(() => {});
    }
    const src = ctx.createBufferSource();
    src.buffer = rendered.buffer;
    const sliceGain = ctx.createGain();
    const t0 = ctx.currentTime;
    sliceGain.gain.setValueAtTime(0.0001, t0);
    sliceGain.gain.linearRampToValueAtTime(0.85, t0 + 0.01);
    sliceGain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.22);
    src.connect(sliceGain);
    if (this.gainNode) {
      sliceGain.connect(this.gainNode);
    } else {
      sliceGain.connect(ctx.destination);
    }
    src.start(t0, clamped, Math.min(0.24, rendered.durationSec - clamped));
  }

  stop(): void {
    this.stopSource();
    this.playing = false;
  }

  private stopSource(): void {
    if (this.source) {
      try {
        this.source.onended = null;
        this.source.stop();
        this.source.disconnect();
      } catch {
        // Already stopped
      }
      this.source = null;
    }
  }

  dispose(): void {
    this.stop();
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
      this.gainNode = null;
    }
    this.rendered = null;
    this.renderPromise = null;
  }
}
