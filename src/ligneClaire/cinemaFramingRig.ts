import * as THREE from 'three';
import type { PuppetMouthShape } from './svgPuppetParts';

export type AspectFormat = '16:9' | '9:16';

export interface AspectSafeZoneSpec {
  format: AspectFormat;
  aspect: number;
  widthHint: number;
  heightHint: number;
  /** Percentage of frame height reserved at bottom (22% for 9:16 Shorts UI, 12% for 16:9 captions). */
  bottomSafePct: number;
  /** Percentage of frame height reserved at top. */
  topSafePct: number;
  /** Percentage of frame width reserved on left/right edges. */
  sideSafePct: number;
  label: string;
}

export const ASPECT_SAFE_ZONES: Record<AspectFormat, AspectSafeZoneSpec> = {
  '16:9': {
    format: '16:9',
    aspect: 16 / 9,
    widthHint: 1920,
    heightHint: 1080,
    bottomSafePct: 12,
    topSafePct: 6,
    sideSafePct: 5,
    label: '16:9 Cinema Long-Form (12% Bottom Caption Safe)',
  },
  '9:16': {
    format: '9:16',
    aspect: 9 / 16,
    widthHint: 1080,
    heightHint: 1920,
    bottomSafePct: 22,
    topSafePct: 10,
    sideSafePct: 8,
    label: '9:16 Vertical Shorts (22% Bottom UI Safe)',
  },
};

/** Hard cinema lens ceiling for 9:16 portrait mode so vertical FOV never blows out to 90°+. */
export const MAX_PORTRAIT_VFOV_DEG = 52;

export interface DualAspectFramingInput {
  basePos: [number, number, number];
  baseTarget: [number, number, number];
  /** Base 16:9 vertical FOV in degrees. */
  baseVFovDeg: number;
  /** Primary subject world-space anchor to keep framed cleanly in both 16:9 and 9:16. */
  subjectTarget: [number, number, number];
  /** Subject bounding sphere radius in meters. */
  subjectRadius: number;
  aspectMode: AspectFormat;
  maxPortraitVFovDeg?: number;
  /** Maximum extra dolly pullback in meters to avoid clipping behind closed interior walls. */
  maxExtraDollyM?: number;
}

export interface DualAspectFramingSolution {
  pos: [number, number, number];
  target: [number, number, number];
  vFovDeg: number;
  hFovDeg: number;
  rawPortraitVFovDeg: number;
  vFovClamped: boolean;
  dollyOffsetM: number;
  verticalTrackBiasM: number;
}

/**
 * Anchor-based dual-aspect framing rig (`16:9` Cinema <-> `9:16` Shorts).
 *
 * - In `16:9`, preserves the authored camera path and FOV directly.
 * - In `9:16`, computes the optical vertical FOV equivalent of the shot's horizontal FOV
 *   (`vFOV = 2 * atan(tan(hFOV / 2) / aspect)`), strictly clamps `vFOV <= 52°` so wide
 *   shots never suffer fisheye blow-out, and solves full uncropped framing by dollying back
 *   along the camera-to-subject ray using `subjectTarget` and `subjectRadius` while shifting
 *   vertical lookAt cleanly above the `bottom 22%` Shorts UI safe band.
 */
export function solveDualAspectFraming(
  input: DualAspectFramingInput
): DualAspectFramingSolution {
  const baseAspect = 16 / 9;
  const baseVFovRad = THREE.MathUtils.degToRad(Math.max(12, Math.min(85, input.baseVFovDeg)));
  const baseHFovRad = 2 * Math.atan(Math.tan(baseVFovRad * 0.5) * baseAspect);

  if (input.aspectMode === '16:9') {
    return {
      pos: [...input.basePos],
      target: [...input.baseTarget],
      vFovDeg: Number(input.baseVFovDeg.toFixed(2)),
      hFovDeg: Number(THREE.MathUtils.radToDeg(baseHFovRad).toFixed(2)),
      rawPortraitVFovDeg: Number(input.baseVFovDeg.toFixed(2)),
      vFovClamped: false,
      dollyOffsetM: 0,
      verticalTrackBiasM: 0,
    };
  }

  const portraitAspect = 9 / 16;
  const maxVFovDeg =
    input.maxPortraitVFovDeg !== undefined
      ? THREE.MathUtils.clamp(input.maxPortraitVFovDeg, 24, 72)
      : MAX_PORTRAIT_VFOV_DEG;

  // Unclamped optical vertical FOV for the same horizontal framing at 9:16
  const rawPortraitVFovRad = 2 * Math.atan(Math.tan(baseHFovRad * 0.5) / portraitAspect);
  const rawPortraitVFovDeg = THREE.MathUtils.radToDeg(rawPortraitVFovRad);

  // Clamp portrait vFOV to preserve cinema optics while respecting authored wide/telephoto contrast
  const clampedVFovDeg = Math.min(rawPortraitVFovDeg, maxVFovDeg);
  const vFovClamped = rawPortraitVFovDeg > maxVFovDeg + 0.01;
  const effVFovRad = THREE.MathUtils.degToRad(clampedVFovDeg);
  const effHFovRad = 2 * Math.atan(Math.tan(effVFovRad * 0.5) * portraitAspect);

  // Track blend toward subjectTarget so hero character/relic stays centered in narrow 9:16 frame
  const basePosV = new THREE.Vector3(...input.basePos);
  const baseTargetV = new THREE.Vector3(...input.baseTarget);
  const subjectV = new THREE.Vector3(...input.subjectTarget);

  const trackedTarget = baseTargetV.clone().lerp(subjectV, 0.72);
  const viewRay = basePosV.clone().sub(trackedTarget);
  const baseDist = Math.max(0.85, viewRay.length());
  const viewDir = viewRay.multiplyScalar(1 / baseDist);

  // Solve required distance so `subjectRadius` fits cleanly inside both horizontal (84% usable)
  // and vertical (68% usable: 100% - 22% bottom Shorts UI - 10% top header) safe frustum cones.
  const radius = Math.max(0.35, input.subjectRadius);
  const usableHalfHFov = Math.max(0.12, effHFovRad * 0.5 * 0.86);
  const usableHalfVFov = Math.max(0.18, effVFovRad * 0.5 * 0.68);
  const reqDistH = (radius * 1.08) / Math.tan(usableHalfHFov);
  const reqDistV = (radius * 1.04) / Math.tan(usableHalfVFov);

  const maxExtraDolly = input.maxExtraDollyM ?? 4.6;
  const desiredDist = Math.max(baseDist, reqDistH, reqDistV);
  const solvedDist = Math.min(baseDist + maxExtraDolly, desiredDist);
  const dollyOffsetM = Math.max(0, solvedDist - baseDist);

  // Shift lookAt slightly down so subject sits cleanly above the bottom 22% Shorts UI safe zone
  const verticalTrackBiasM = -Math.tan(effVFovRad * 0.5) * solvedDist * 0.135;
  const finalTarget = trackedTarget.clone();
  finalTarget.y = Math.max(0.28, finalTarget.y + verticalTrackBiasM);

  const finalPos = trackedTarget.clone().addScaledVector(viewDir, solvedDist);
  const minFloorY = Math.min(0.65, Math.max(0.32, input.basePos[1] - 0.1));
  finalPos.y = Math.max(minFloorY, finalPos.y);

  return {
    pos: [finalPos.x, finalPos.y, finalPos.z],
    target: [finalTarget.x, finalTarget.y, finalTarget.z],
    vFovDeg: Number(clampedVFovDeg.toFixed(2)),
    hFovDeg: Number(THREE.MathUtils.radToDeg(effHFovRad).toFixed(2)),
    rawPortraitVFovDeg: Number(rawPortraitVFovDeg.toFixed(2)),
    vFovClamped,
    dollyOffsetM: Number(dollyOffsetM.toFixed(3)),
    verticalTrackBiasM: Number(verticalTrackBiasM.toFixed(3)),
  };
}

/**
 * Deterministic cubic-bezier speed ramp evaluator (`[x1, y1, x2, y2]` CSS/cinema curve)
 * mapping normalized linear time `u in [0, 1]` to eased curve progress `t in [0, 1]`.
 */
export function evaluateCubicBezier(
  uInput: number,
  ramp: [number, number, number, number]
): number {
  const u = Math.max(0, Math.min(1, uInput));
  if (u <= 0) return 0;
  if (u >= 1) return 1;

  const [x1, y1, x2, y2] = ramp;
  const sampleX = (t: number) => {
    const inv = 1 - t;
    return 3 * inv * inv * t * x1 + 3 * inv * t * t * x2 + t * t * t;
  };
  const sampleDX = (t: number) => {
    const inv = 1 - t;
    return 3 * inv * inv * x1 + 6 * inv * t * (x2 - x1) + 3 * t * t * (1 - x2);
  };
  const sampleY = (t: number) => {
    const inv = 1 - t;
    return 3 * inv * inv * t * y1 + 3 * inv * t * t * y2 + t * t * t;
  };

  // Newton-Raphson with bounded bisection fallback
  let t = u;
  for (let i = 0; i < 6; i++) {
    const err = sampleX(t) - u;
    if (Math.abs(err) < 1e-5) break;
    const dx = sampleDX(t);
    if (Math.abs(dx) < 1e-5) break;
    t = Math.max(0, Math.min(1, t - err / dx));
  }
  if (Math.abs(sampleX(t) - u) > 1e-4) {
    let lo = 0;
    let hi = 1;
    t = u;
    for (let i = 0; i < 12; i++) {
      const x = sampleX(t);
      if (x < u) lo = t;
      else hi = t;
      t = (lo + hi) * 0.5;
    }
  }
  return Math.max(0, Math.min(1, sampleY(t)));
}

/** Deterministic Mulberry32 PRNG keyed by frame/seed (zero Math.random() anywhere in cinema pipeline). */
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

export interface AudioDrivenFrameSample {
  frame: number;
  /** Normalized RMS loudness in [0..1]. */
  amplitude: number;
  /** True on sharp Arabic syllable / consonant speech-onset transients. */
  speechOnset: boolean;
  /** Quantized 12fps ("on 2s") puppet mouth viseme. */
  mouthShape: PuppetMouthShape;
  /** Subtle warm lantern/key light flicker boost in [0..1]. */
  lanternBoost: number;
  /** Subtle micro camera impulse in [0..1] triggered by strong onsets. */
  microPunch: number;
}

export interface AudioDrivenEnvelopeJson {
  version: 1;
  sourceLabel: string;
  fps: number;
  puppetFps: number;
  totalFrames: number;
  frames: AudioDrivenFrameSample[];
}

export function amplitudeToMouthShape(amp: number, frame12: number): PuppetMouthShape {
  if (amp < 0.14) return 'closed';
  if (amp < 0.36) return 'small_o';
  if (amp < 0.68) return 'mid_ah';
  return frame12 % 3 === 0 ? 'wide_ee' : 'mid_ah';
}

/**
 * Generates a deterministic Arabic VO cadence envelope (`mulberry32`) for live Studio preview
 * when no external WAV/MP3 analysis JSON has been loaded yet.
 */
export function buildSyntheticVoEnvelope(
  totalFrames = 360,
  fps = 24,
  seed = 158240
): AudioDrivenEnvelopeJson {
  const frames: AudioDrivenFrameSample[] = [];
  let prevAmp = 0;

  for (let f = 0; f <= totalFrames; f++) {
    const rng = mulberry32((seed ^ Math.imul(f + 1, 2654435761)) >>> 0);
    const t = f / fps;
    // Natural phrase rhythm: 2.8s spoken bursts separated by 0.65s dramatic narrator pauses
    const phraseCycle = (t % 3.75) / 3.75;
    const isPause = phraseCycle > 0.82 || (t > 3.55 && t < 3.85) || (t > 7.3 && t < 7.6);

    // Syllable modulation (~5.5 Hz Arabic narration cadence)
    const syllable = Math.max(
      0,
      Math.sin(t * 17.2) * 0.45 + Math.sin(t * 31.4 + 0.9) * 0.35 + 0.45
    );
    const jitter = (rng() - 0.5) * 0.14;
    const amp = isPause ? 0.04 + rng() * 0.05 : Math.max(0.08, Math.min(1, syllable * 0.86 + jitter));
    const speechOnset = !isPause && amp - prevAmp > 0.24 && amp > 0.48;
    const frame12 = Math.floor((f * 12) / fps);
    const mouthShape = amplitudeToMouthShape(amp, frame12);
    const lanternBoost = Math.max(0, Math.min(1, amp * 0.62 + (speechOnset ? 0.35 : 0)));
    const microPunch = speechOnset ? Math.min(1, (amp - 0.35) * 1.25) : 0;

    frames.push({
      frame: f,
      amplitude: Number(amp.toFixed(4)),
      speechOnset,
      mouthShape,
      lanternBoost: Number(lanternBoost.toFixed(4)),
      microPunch: Number(microPunch.toFixed(4)),
    });
    prevAmp = amp;
  }

  return {
    version: 1,
    sourceLabel: 'Deterministic Arabic VO Cadence (Built-in)',
    fps,
    puppetFps: 12,
    totalFrames,
    frames,
  };
}

/** Validates and normalizes an imported Audio-Driven JSON file from `scripts/analyze-arabic-vo.py`. */
export function parseAudioDrivenEnvelopeJson(raw: unknown): AudioDrivenEnvelopeJson {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Audio envelope JSON must be a valid object.');
  }
  const obj = raw as Record<string, unknown>;
  const rawFrames = obj.frames;
  if (!Array.isArray(rawFrames) || rawFrames.length === 0) {
    throw new Error('Audio envelope JSON must include a non-empty `frames` array.');
  }
  const fps = typeof obj.fps === 'number' && obj.fps > 0 ? obj.fps : 24;
  const puppetFps = typeof obj.puppetFps === 'number' && obj.puppetFps > 0 ? obj.puppetFps : 12;
  const sourceLabel =
    typeof obj.sourceLabel === 'string' && obj.sourceLabel.trim()
      ? obj.sourceLabel.trim()
      : 'Imported Arabic VO JSON';

  const validMouths = new Set<PuppetMouthShape>(['closed', 'small_o', 'mid_ah', 'wide_ee']);
  const frames: AudioDrivenFrameSample[] = rawFrames.map((item, idx) => {
    const rec = (item ?? {}) as Record<string, unknown>;
    const frame = typeof rec.frame === 'number' ? Math.round(rec.frame) : idx;
    const amplitude = Math.max(0, Math.min(1, Number(rec.amplitude ?? 0)));
    const speechOnset = Boolean(rec.speechOnset);
    const frame12 = Math.floor((frame * puppetFps) / fps);
    const mouthCandidate = rec.mouthShape as PuppetMouthShape | undefined;
    const mouthShape =
      mouthCandidate && validMouths.has(mouthCandidate)
        ? mouthCandidate
        : amplitudeToMouthShape(amplitude, frame12);
    const lanternBoost = Math.max(
      0,
      Math.min(1, Number(rec.lanternBoost ?? amplitude * 0.65 + (speechOnset ? 0.3 : 0)))
    );
    const microPunch = Math.max(
      0,
      Math.min(1, Number(rec.microPunch ?? (speechOnset ? amplitude * 0.85 : 0)))
    );
    return { frame, amplitude, speechOnset, mouthShape, lanternBoost, microPunch };
  });

  return {
    version: 1,
    sourceLabel,
    fps,
    puppetFps,
    totalFrames: frames.length - 1,
    frames,
  };
}

export function evaluateAudioEnvelopeAtFrame(
  envelope: AudioDrivenEnvelopeJson | null | undefined,
  frame: number
): AudioDrivenFrameSample | null {
  if (!envelope || envelope.frames.length === 0) return null;
  const idx = Math.max(0, Math.min(envelope.frames.length - 1, Math.round(frame)));
  return envelope.frames[idx] ?? null;
}
