import type { AudioCueType, TimelineManifest } from '../types/engine';
import { mulberry32 } from '../ink_engine/prng';

function createNoiseBuffer(ctx: BaseAudioContext, durationSec: number, seed: number): AudioBuffer {
  const sampleRate = ctx.sampleRate;
  const length = Math.max(1, Math.floor(sampleRate * durationSec));
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  const rand = mulberry32(seed);
  // Pink-ish noise filter for organic European noir rain texture
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  for (let i = 0; i < length; i++) {
    const white = rand() * 2 - 1;
    b0 = 0.997 * b0 + white * 0.029;
    b1 = 0.985 * b1 + white * 0.032;
    b2 = 0.95 * b2 + white * 0.048;
    data[i] = (b0 + b1 + b2 + white * 0.14) * 0.55;
  }
  return buffer;
}

function createWhiteNoiseBuffer(
  ctx: BaseAudioContext,
  durationSec: number,
  seed: number
): AudioBuffer {
  const sampleRate = ctx.sampleRate;
  const length = Math.max(1, Math.floor(sampleRate * durationSec));
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);
  const rand = mulberry32(seed);
  for (let i = 0; i < length; i++) {
    data[i] = rand() * 2 - 1;
  }
  return buffer;
}

export interface ScheduledCueOptions {
  durationSec?: number;
  duckAtSec?: number;
  duckDb?: number;
  gain?: number;
  pan?: number;
}

/** Schedules a single beat-locked procedural Foley / noir score cue onto any WebAudio context. */
export function scheduleCue(
  ctx: BaseAudioContext,
  dest: AudioNode,
  cueType: AudioCueType,
  atTime: number,
  gainScale: number,
  noiseBuf: AudioBuffer,
  options: ScheduledCueOptions = {},
  whiteNoiseBuf?: AudioBuffer
): void {
  if (atTime < 0) return;
  const effectiveGain = gainScale * (options.gain ?? 1.0);
  let targetDest: AudioNode = dest;
  if (typeof options.pan === 'number' && Math.abs(options.pan) > 0.001 && typeof ctx.createStereoPanner === 'function') {
    const panner = ctx.createStereoPanner();
    panner.pan.setValueAtTime(Math.max(-1, Math.min(1, options.pan)), atTime);
    panner.connect(dest);
    targetDest = panner;
  }

  if (cueType === 'bass_pulse') {
    // Deep noir upright bass pluck (D1 / A1)
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(73.42, atTime);
    osc.frequency.exponentialRampToValueAtTime(55.0, atTime + 0.55);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(240, atTime);
    gain.gain.setValueAtTime(0.001, atTime);
    gain.gain.linearRampToValueAtTime(0.42 * gainScale, atTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, atTime + 0.85);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(dest);
    osc.start(atTime);
    osc.stop(atTime + 0.9);
  } else if (cueType === 'chord_sting') {
    // Muted noir minor-9th electric piano / muted brass stab (Dm9)
    const freqs = [146.83, 174.61, 220.0, 261.63, 329.63];
    for (const f of freqs) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const filter = ctx.createBiquadFilter();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f, atTime);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(780, atTime);
      filter.frequency.exponentialRampToValueAtTime(280, atTime + 1.4);
      gain.gain.setValueAtTime(0.001, atTime);
      gain.gain.linearRampToValueAtTime(0.065 * gainScale, atTime + 0.06);
      gain.gain.exponentialRampToValueAtTime(0.001, atTime + 1.7);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(dest);
      osc.start(atTime);
      osc.stop(atTime + 1.8);
    }
  } else if (cueType === 'whip_whoosh') {
    // Bandpass swept air whoosh for whip-pan transitions
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.setValueAtTime(2.6, atTime);
    filter.frequency.setValueAtTime(180, atTime);
    filter.frequency.exponentialRampToValueAtTime(1900, atTime + 0.14);
    filter.frequency.exponentialRampToValueAtTime(220, atTime + 0.34);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, atTime);
    gain.gain.linearRampToValueAtTime(0.55 * gainScale, atTime + 0.11);
    gain.gain.exponentialRampToValueAtTime(0.001, atTime + 0.36);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(dest);
    src.start(atTime);
    src.stop(atTime + 0.38);
  } else if (cueType === 'footsteps') {
    // Wet cobblestone two-step heel-toe cadence
    for (let s = 0; s < 2; s++) {
      const t = atTime + s * 0.44;
      const src = ctx.createBufferSource();
      src.buffer = noiseBuf;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(640 + s * 110, t);
      filter.Q.setValueAtTime(3.2, t);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.32 * gainScale, t + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.095);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(dest);
      src.start(t);
      src.stop(t + 0.12);
    }
  } else if (cueType === 'thunder_crack') {
    // Low rolling rain-alley thunder crack
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(420, atTime);
    filter.frequency.exponentialRampToValueAtTime(68, atTime + 1.5);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, atTime);
    gain.gain.linearRampToValueAtTime(0.68 * gainScale, atTime + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, atTime + 1.7);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(dest);
    src.start(atTime);
    src.stop(atTime + 1.8);
  } else if (cueType === 'lighter_click') {
    // Crisp metallic brass lighter flip & spark
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(2400, atTime);
    osc.frequency.exponentialRampToValueAtTime(920, atTime + 0.045);
    gain.gain.setValueAtTime(0.18 * gainScale, atTime);
    gain.gain.exponentialRampToValueAtTime(0.001, atTime + 0.06);
    osc.connect(gain);
    gain.connect(dest);
    osc.start(atTime);
    osc.stop(atTime + 0.07);
  } else if (cueType === 'tram_bell') {
    // European vintage streetcar twin brass bell strike
    for (let ring = 0; ring < 2; ring++) {
      const t = atTime + ring * 0.18;
      for (const freq of [1046, 2110, 3190]) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, t);
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime((freq > 1500 ? 0.07 : 0.16) * gainScale, t + 0.005);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
        osc.connect(gain);
        gain.connect(dest);
        osc.start(t);
        osc.stop(t + 0.48);
      }
    }
  } else if (cueType === 'clay_clink') {
    // Dry terracotta contact: two short bandpass-filtered sine/triangle pings (780Hz + 1420Hz, 65ms decay)
    const partials: Array<{ freq: number; type: OscillatorType; amp: number; q: number }> = [
      { freq: 780, type: 'sine', amp: 0.48, q: 4.5 },
      { freq: 1420, type: 'triangle', amp: 0.34, q: 5.5 },
    ];
    for (const p of partials) {
      const osc = ctx.createOscillator();
      const bp = ctx.createBiquadFilter();
      const g = ctx.createGain();
      osc.type = p.type;
      osc.frequency.setValueAtTime(p.freq, atTime);
      osc.frequency.exponentialRampToValueAtTime(p.freq * 0.95, atTime + 0.065);
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(p.freq, atTime);
      bp.Q.setValueAtTime(p.q, atTime);
      g.gain.setValueAtTime(0.0001, atTime);
      g.gain.linearRampToValueAtTime(p.amp * effectiveGain, atTime + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0001, atTime + 0.068);
      osc.connect(bp);
      bp.connect(g);
      g.connect(targetDest);
      osc.start(atTime);
      osc.stop(atTime + 0.075);
    }
  } else if (cueType === 'wood_pop') {
    // Hollow cedar wood-block pitch drop (420Hz -> 190Hz, 35ms)
    const osc = ctx.createOscillator();
    const bp = ctx.createBiquadFilter();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(420, atTime);
    osc.frequency.exponentialRampToValueAtTime(190, atTime + 0.035);
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(340, atTime);
    bp.Q.setValueAtTime(3.0, atTime);
    g.gain.setValueAtTime(0.0001, atTime);
    g.gain.linearRampToValueAtTime(0.46 * effectiveGain, atTime + 0.0025);
    g.gain.exponentialRampToValueAtTime(0.0001, atTime + 0.038);
    osc.connect(bp);
    bp.connect(g);
    g.connect(targetDest);
    osc.start(atTime);
    osc.stop(atTime + 0.045);
  } else if (cueType === 'oil_glug') {
    // Warm low-pass resonant sweep (180Hz -> 340Hz) pulsing on every 3rd 12fps step (0.25s)
    const dur = Math.max(0.25, options.durationSec ?? 0.25);
    const pulseStep = 0.25;
    const count = Math.max(1, Math.floor(dur / pulseStep));
    for (let i = 0; i < count; i++) {
      const t = atTime + i * pulseStep;
      const osc = ctx.createOscillator();
      const lp = ctx.createBiquadFilter();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(180, t);
      osc.frequency.exponentialRampToValueAtTime(340, t + 0.14);
      osc.frequency.exponentialRampToValueAtTime(205, t + 0.22);
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(260, t);
      lp.frequency.exponentialRampToValueAtTime(540, t + 0.14);
      lp.Q.setValueAtTime(5.2, t);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.32 * effectiveGain, t + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.23);
      osc.connect(lp);
      lp.connect(g);
      g.connect(targetDest);
      osc.start(t);
      osc.stop(t + 0.24);
    }
  } else if (cueType === 'sizzle_bed') {
    // High-pass filtered noise (>2.5kHz) at -18dB (~0.126), ducked by -8dB when lid closes
    const dur = Math.max(0.4, options.durationSec ?? 6.0);
    const src = ctx.createBufferSource();
    src.buffer = whiteNoiseBuf ?? noiseBuf;
    src.loop = true;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(2600, atTime);
    hp.Q.setValueAtTime(0.85, atTime);
    const shelf = ctx.createBiquadFilter();
    shelf.type = 'lowpass';
    shelf.frequency.setValueAtTime(9200, atTime);
    const g = ctx.createGain();
    const baseAmp = Math.pow(10, -18 / 20) * effectiveGain; // -18 dB
    const duckDb = options.duckDb ?? -8;
    const duckAmp = baseAmp * Math.pow(10, duckDb / 20);
    g.gain.setValueAtTime(0.0001, atTime);
    g.gain.linearRampToValueAtTime(baseAmp, atTime + 0.22);
    if (typeof options.duckAtSec === 'number' && options.duckAtSec > 0.05 && options.duckAtSec < dur - 0.05) {
      const duckTime = atTime + options.duckAtSec;
      g.gain.setValueAtTime(baseAmp, Math.max(atTime + 0.23, duckTime - 0.04));
      g.gain.linearRampToValueAtTime(duckAmp, duckTime + 0.08);
      shelf.frequency.setValueAtTime(9200, Math.max(atTime + 0.23, duckTime - 0.04));
      shelf.frequency.linearRampToValueAtTime(4200, duckTime + 0.08);
      g.gain.setValueAtTime(duckAmp, Math.max(duckTime + 0.09, atTime + dur - 0.18));
    } else {
      g.gain.setValueAtTime(baseAmp, Math.max(atTime + 0.23, atTime + dur - 0.18));
    }
    g.gain.linearRampToValueAtTime(0.0001, atTime + dur);
    src.connect(hp);
    hp.connect(shelf);
    shelf.connect(g);
    g.connect(targetDest);
    src.start(atTime);
    src.stop(atTime + dur + 0.05);
  } else if (cueType === 'bubble_pop') {
    // Quiet dampened sine pop (320Hz -> 600Hz, 30ms) synced to simmering bubbles
    const osc = ctx.createOscillator();
    const lp = ctx.createBiquadFilter();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(320, atTime);
    osc.frequency.exponentialRampToValueAtTime(600, atTime + 0.028);
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(950, atTime);
    g.gain.setValueAtTime(0.0001, atTime);
    g.gain.linearRampToValueAtTime(0.16 * effectiveGain, atTime + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, atTime + 0.032);
    osc.connect(lp);
    lp.connect(g);
    g.connect(targetDest);
    osc.start(atTime);
    osc.stop(atTime + 0.04);
  } else if (cueType === 'herb_chime') {
    // Crisp finishing harmonic chime + airy cilantro scatter rustle
    for (const [freq, amp] of [
      [1174.66, 0.13],
      [1760.0, 0.09],
      [2349.32, 0.05],
    ] as const) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, atTime);
      g.gain.setValueAtTime(0.0001, atTime);
      g.gain.linearRampToValueAtTime(amp * effectiveGain, atTime + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, atTime + 0.38);
      osc.connect(g);
      g.connect(targetDest);
      osc.start(atTime);
      osc.stop(atTime + 0.42);
    }
    const src = ctx.createBufferSource();
    src.buffer = whiteNoiseBuf ?? noiseBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(4800, atTime);
    bp.Q.setValueAtTime(1.6, atTime);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, atTime);
    ng.gain.linearRampToValueAtTime(0.14 * effectiveGain, atTime + 0.02);
    ng.gain.exponentialRampToValueAtTime(0.0001, atTime + 0.22);
    src.connect(bp);
    bp.connect(ng);
    ng.connect(targetDest);
    src.start(atTime);
    src.stop(atTime + 0.25);
  }
}

/** Auditions a single procedural kitchen Foley cue live in the browser AudioContext. */
export async function auditionKitchenFoleyCue(
  cueType: Extract<
    AudioCueType,
    'clay_clink' | 'wood_pop' | 'oil_glug' | 'sizzle_bed' | 'bubble_pop' | 'herb_chime'
  >,
  seed = 104729
): Promise<void> {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;
  const ctx = new AudioCtx();
  if (ctx.state === 'suspended') {
    await ctx.resume();
  }
  const pink = createNoiseBuffer(ctx, 2.0, seed);
  const white = createWhiteNoiseBuffer(ctx, 2.0, seed ^ 0x55aa33);
  const dur = cueType === 'sizzle_bed' ? 1.6 : cueType === 'oil_glug' ? 0.75 : 0.45;
  scheduleCue(
    ctx,
    ctx.destination,
    cueType,
    ctx.currentTime + 0.02,
    0.9,
    pink,
    cueType === 'sizzle_bed' ? { durationSec: dur, duckAtSec: 0.85, duckDb: -8 } : { durationSec: dur },
    white
  );
  setTimeout(() => {
    void ctx.close().catch(() => {});
  }, Math.round((dur + 0.35) * 1000));
}

/**
 * Renders the entire deterministic beat-locked soundtrack (rain bed + noir score + Foley cues)
 * into a lossless stereo `AudioBuffer` completely offline via `OfflineAudioContext`.
 */
export async function renderOfflineAudioTrack(
  manifest: TimelineManifest,
  seed: number,
  sampleRate = 48000
): Promise<AudioBuffer> {
  const totalDuration = manifest.beats.reduce((acc, b) => Math.max(acc, b.startSec + b.durationSec), 1);
  const length = Math.ceil(totalDuration * sampleRate);
  const offline = new OfflineAudioContext(2, length, sampleRate);

  const master = offline.createGain();
  master.gain.value = manifest.audio.masterGain;
  master.connect(offline.destination);

  const noiseBuf = createNoiseBuffer(offline, Math.min(8, totalDuration + 1), seed ^ 0x918273);
  const whiteNoiseBuf = createWhiteNoiseBuffer(offline, Math.min(6, totalDuration + 1), seed ^ 0x51a7c3);

  // Continuous filtered rain ambience (omitted cleanly when rainLevel <= 0.001, e.g. dry kitchen stop-mo)
  if (manifest.audio.rainLevel > 0.001) {
    const rainSrc = offline.createBufferSource();
    rainSrc.buffer = noiseBuf;
    rainSrc.loop = true;
    const rainFilter = offline.createBiquadFilter();
    rainFilter.type = 'bandpass';
    rainFilter.frequency.value = 1350;
    rainFilter.Q.value = 0.7;
    const rainGain = offline.createGain();
    rainGain.gain.setValueAtTime(0.05, 0);

    for (const beat of manifest.beats) {
      const lvl = Math.max(0.02, beat.weather.rainIntensity * manifest.audio.rainLevel * 0.24);
      rainGain.gain.linearRampToValueAtTime(lvl, beat.startSec + 0.15);
    }
    rainSrc.connect(rainFilter);
    rainFilter.connect(rainGain);
    rainGain.connect(master);
    rainSrc.start(0);
    rainSrc.stop(totalDuration);
  }

  // Schedule all beat-locked Foley & score cues
  for (const beat of manifest.beats) {
    for (const cue of beat.audioCues) {
      const cueTime = beat.startSec + cue.offsetSec;
      const isScore = cue.type === 'bass_pulse' || cue.type === 'chord_sting';
      const scale = isScore ? manifest.audio.scoreLevel : manifest.audio.foleyLevel;
      scheduleCue(
        offline,
        master,
        cue.type,
        cueTime,
        scale,
        noiseBuf,
        {
          durationSec: cue.durationSec,
          duckAtSec: cue.duckAtSec,
          duckDb: cue.duckDb,
          gain: cue.gain,
          pan: cue.pan,
        },
        whiteNoiseBuf
      );
    }
  }

  return offline.startRendering();
}

/**
 * Lightweight live playback audio engine synced to the studio playhead.
 */
export class LiveNoirAudioEngine {
  private ctx: AudioContext | null = null;
  private gainNode: GainNode | null = null;
  private source: AudioBufferSourceNode | null = null;
  private cachedBuffer: AudioBuffer | null = null;
  private cachedKey = '';
  private muted = false;
  private volume = 1.0;

  public setMuted(mute: boolean): void {
    this.muted = mute;
    if (this.gainNode && this.ctx) {
      this.gainNode.gain.setTargetAtTime(mute ? 0 : this.volume, this.ctx.currentTime, 0.015);
    }
    if (mute) this.stop();
  }

  public setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1.5, Number.isFinite(vol) ? vol : 1.0));
    if (this.gainNode && this.ctx) {
      this.gainNode.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.015);
    }
  }

  public async playFrom(manifest: TimelineManifest, seed: number, offsetSec: number): Promise<void> {
    if (this.muted) return;
    this.stop();

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.gainNode = this.ctx.createGain();
      this.gainNode.gain.value = this.muted ? 0 : this.volume;
      this.gainNode.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }

    const key = JSON.stringify({
      seed,
      audio: manifest.audio,
      beats: manifest.beats.map((b) => ({
        s: b.startSec,
        d: b.durationSec,
        r: b.weather.rainIntensity,
        c: b.audioCues,
      })),
    });

    if (!this.cachedBuffer || this.cachedKey !== key) {
      this.cachedBuffer = await renderOfflineAudioTrack(manifest, seed, this.ctx.sampleRate);
      this.cachedKey = key;
    }

    if (this.muted || !this.ctx || !this.cachedBuffer) return;

    const src = this.ctx.createBufferSource();
    src.buffer = this.cachedBuffer;
    if (this.gainNode) {
      this.gainNode.gain.setValueAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime);
      src.connect(this.gainNode);
    } else {
      src.connect(this.ctx.destination);
    }
    const safeOffset = Math.max(0, Math.min(this.cachedBuffer.duration - 0.05, offsetSec));
    src.start(0, safeOffset);
    this.source = src;
  }

  public stop(): void {
    if (this.source) {
      try {
        this.source.stop();
        this.source.disconnect();
      } catch {
        // already stopped
      }
      this.source = null;
    }
  }
}
