import type { CameraSpec } from '../types/engine';
import { clamp, fbm1D, lerp } from '../ink_engine/prng';

export interface CameraState {
  x: number;
  y: number;
  zoom: number;
  tiltDeg: number;
  focalPlane: number;
  dofBlurPx: number;
  velocityX: number;
  velocityZoom: number;
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function easeOutExpo(t: number): number {
  return t === 1 ? 1 : 1 - Math.pow(2, -10 * t);
}

/**
 * Evaluates the deterministic 2.5D camera state at normalized beat progress `u ∈ [0, 1]`.
 * Supports ease_pan, crash_zoom, dolly_push, dutch_rise, and parallax_orbit curves
 * plus deterministic handheld breathing micro-shake.
 */
export function evaluateCamera25D(
  cam: CameraSpec,
  localBeatSec: number,
  beatDurationSec: number,
  globalTimeSec: number,
  seed: number
): CameraState {
  const u = clamp(localBeatSec / Math.max(0.001, beatDurationSec), 0, 1);

  let easedMove = easeInOutCubic(u);
  let easedZoom = easeInOutCubic(u);
  let extraTilt = 0;

  if (cam.move === 'crash_zoom') {
    // Rapid explosive punch-in during the first 35% of the beat, then taut hold
    const crashU = clamp(u / 0.36, 0, 1);
    easedZoom = easeOutExpo(crashU);
    easedMove = easeOutExpo(crashU);
    extraTilt = Math.sin(crashU * Math.PI) * 1.6;
  } else if (cam.move === 'dolly_push') {
    easedMove = u * 0.3 + easeInOutCubic(u) * 0.7;
    easedZoom = Math.pow(u, 0.88);
  } else if (cam.move === 'dutch_rise') {
    easedMove = easeInOutCubic(u);
    easedZoom = easeInOutCubic(u);
    extraTilt = Math.sin(u * Math.PI) * 2.2;
  } else if (cam.move === 'parallax_orbit') {
    easedMove = Math.sin(u * Math.PI * 0.5);
    easedZoom = easeInOutCubic(u);
  }

  // Deterministic handheld breathing + micro-tremor shake
  const shakeAmt = cam.shakeIntensity * 7.5;
  const shakeX = fbm1D(globalTimeSec * 2.3, seed + 101, 3) * shakeAmt;
  const shakeY = fbm1D(globalTimeSec * 2.6 + 17.3, seed + 211, 3) * shakeAmt * 0.85;
  const shakeTilt = fbm1D(globalTimeSec * 1.4 + 4.1, seed + 307, 2) * cam.shakeIntensity * 0.55;

  const x = lerp(cam.startX, cam.endX, easedMove) + shakeX;
  const y = lerp(cam.startY, cam.endY, easedMove) + shakeY;
  const zoom = lerp(cam.startZoom, cam.endZoom, easedZoom);
  const tiltDeg = cam.tiltDeg * (0.35 + 0.65 * easedMove) + extraTilt + shakeTilt;

  // Estimate instantaneous velocity for optional lens motion streaks
  const velocityX = (cam.endX - cam.startX) / Math.max(0.25, beatDurationSec);
  const velocityZoom =
    cam.move === 'crash_zoom' && u < 0.36
      ? (cam.endZoom - cam.startZoom) * 3.2
      : (cam.endZoom - cam.startZoom) / Math.max(0.25, beatDurationSec);

  return {
    x,
    y,
    zoom,
    tiltDeg,
    focalPlane: cam.focalPlane,
    dofBlurPx: cam.dofBlurPx,
    velocityX,
    velocityZoom,
  };
}

/**
 * Applies the 2.5D multi-plane camera transform for a specific depth plane `zPlane`:
 * - zPlane = 0.12 (Sky): subtle drift, minimal zoom amplification
 * - zPlane = 0.42 (Far Horizon): moderate parallax
 * - zPlane = 1.00 (Midground / Hero Subject): 1:1 camera lock
 * - zPlane = 1.44 (Foreground Silhouette): exaggerated parallax sweep
 */
export function applyPlaneCameraTransform(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  cam: CameraState,
  zPlane: number
): void {
  const cx = width * 0.5;
  const cy = height * 0.5;
  const planeScale = 1 + (cam.zoom - 1) * (0.28 + 0.72 * zPlane);
  const parallaxX = -cam.x * zPlane;
  const parallaxY = -cam.y * zPlane;

  ctx.translate(cx, cy);
  ctx.rotate((cam.tiltDeg * Math.PI) / 180);
  ctx.scale(planeScale, planeScale);
  ctx.translate(-cx + parallaxX, -cy + parallaxY);
}
