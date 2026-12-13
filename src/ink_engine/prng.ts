/**
 * Deterministic PRNG & value noise primitives for 100% reproducible
 * European comic ink wobble, hatching placement, weather particles, and paper grain.
 */

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashInt(n: number): number {
  let x = (n | 0) ^ 0x9e3779b9;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

export function hash2D(ix: number, iy: number, seed = 0): number {
  return hashInt((ix * 374761393) ^ (iy * 668265263) ^ (seed * 1442695041));
}

export function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

/** Smooth 1D deterministic value noise in [-1, 1]. */
export function valueNoise1D(x: number, seed = 1337): number {
  const i0 = Math.floor(x);
  const f = x - i0;
  const u = smoothstep(f);
  const v0 = hashInt(i0 * 1973 + seed * 9277) * 2 - 1;
  const v1 = hashInt((i0 + 1) * 1973 + seed * 9277) * 2 - 1;
  return lerp(v0, v1, u);
}

/** Multi-octave 1D fBM noise for natural camera shake and hand-ink wobble. */
export function fbm1D(x: number, seed = 1337, octaves = 3): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1.0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise1D(x * freq, seed + i * 7919) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.07;
  }
  return sum / norm;
}

/** Quantize time to discrete "boil" frames (e.g. 12fps) for authentic hand-drawn comic ink jitter. */
export function getBoilFrameSeed(timeSec: number, boilFps: number, baseSeed: number, enableBoil: boolean): number {
  if (!enableBoil || boilFps <= 0) return baseSeed;
  const boilIdx = Math.floor(timeSec * boilFps);
  return (baseSeed ^ Math.imul(boilIdx + 1, 2654435761)) >>> 0;
}

/** Deterministic 32-bit FNV-1a string hash for named PRNG sub-streams and cache keys. */
export function fnv1a32(input: string, seedOffset = 0x811c9dc5): number {
  let h = seedOffset >>> 0;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** Canonical stable JSON stringifier (sorted keys) for deterministic hashing across sessions. */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return '[' + value.map(stableStringify).join(',') + ']';
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  const pairs: string[] = [];
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    if (obj[k] === undefined) continue;
    pairs.push(JSON.stringify(k) + ':' + stableStringify(obj[k]));
  }
  return '{' + pairs.join(',') + '}';
}

/** Returns an 8-hex-char deterministic hash of any JSON-serializable object. */
export function hashObjectDeterministic(value: unknown, salt = ''): string {
  const s = salt ? `${salt}|${stableStringify(value)}` : stableStringify(value);
  const h1 = fnv1a32(s, 0x811c9dc5);
  const h2 = fnv1a32(s, 0x9e3779b9 ^ h1);
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

/**
 * Single-seed PRNG sub-stream factory.
 * Every module derives an isolated deterministic RNG stream from `(baseSeed, streamName)`.
 */
export function createSeededRng(baseSeed: number, streamName: string): () => number {
  const streamSeed = (fnv1a32(streamName, (baseSeed >>> 0) ^ 0x811c9dc5) ^ Math.imul(baseSeed | 0, 2654435761)) >>> 0;
  return mulberry32(streamSeed || 1);
}

/** Frame-clock-only time computation (`t = frame / fps`) for 100% deterministic rendering. */
export function frameClockSec(frameIndex: number, fps: number): number {
  const safeFps = Math.max(1, fps);
  return Math.max(0, Math.floor(frameIndex)) / safeFps;
}

