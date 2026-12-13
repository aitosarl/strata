import type {
  CameraFeelPreset,
  CameraPose,
  EasingName,
  PhysicalCameraConfig,
  ShotSize,
  UniversalBeat,
} from '../types/story3d';
import { clamp, createSeededRng, lerp } from '../ink_engine/prng';
import { DEFAULT_DOF_BY_SHOT_SIZE } from '../scene3d/channelPresets';
import {
  DEFAULT_SENSOR_WIDTH_MM,
  focalLengthToVerticalFovDeg,
} from '../scene3d/focusTracker';

const PREFERRED_HERO_FOCAL_MIN_MM = 24;
const PREFERRED_HERO_FOCAL_MAX_MM = 50;

export const EASING_BY_SHOT_SIZE: Record<ShotSize, EasingName> = {
  ECU: 'easeInOutCubic',
  CU: 'easeInOutCubic',
  MCU: 'easeOutExpo',
  MS: 'easeInOutCubic',
  MWS: 'easeInOutQuart',
  WS: 'easeInOutCubic',
  EWS: 'linear',
  INSERT: 'easeOutBack',
};

export interface ParallaxMetrics {
  cameraTranslationM: number;
  orbitAngleDeg: number;
  fgVelocityRel: number;
  bgVelocityRel: number;
  parallaxRatio: number;
  passesParallax: boolean;
}

function round2(n: number): number {
  return Number(n.toFixed(2));
}

/**
 * Computes analytical camera translation, orbit arc, and FG-to-BG screen-space velocity ratio
 * from camera path and hero depth. Static or zoom/pan-only shots yield parallaxRatio < 1.5 and fail.
 */
export function evaluateShotParallax(beat: UniversalBeat): ParallaxMetrics {
  const s = beat.cameraStart.pos;
  const e = beat.cameraEnd.pos;
  const t0 = beat.cameraStart.target;
  const t1 = beat.cameraEnd.target;
  const hero = beat.actors[0];
  const heroPos = hero ? hero.startPos : t0;

  const dx = e[0] - s[0];
  const dy = e[1] - s[1];
  const dz = e[2] - s[2];
  const cameraTranslationM = Math.hypot(dx, dy, dz);

  // Compute lateral (perpendicular to viewing axis) translation — drives true depth parallax
  const viewX = heroPos[0] - s[0];
  const viewZ = heroPos[2] - s[2];
  const heroDist = Math.max(1.8, Math.hypot(viewX, viewZ));
  const fwdX = viewX / heroDist;
  const fwdZ = viewZ / heroDist;
  const rightX = -fwdZ;
  const rightZ = fwdX;

  const lateralMove = Math.abs(dx * rightX + dz * rightZ);
  const dollyMove = Math.abs(dx * fwdX + dz * fwdZ);
  const craneMove = Math.abs(dy);

  // Orbit angle between start->hero and end->hero vectors
  const a0 = Math.atan2(s[0] - heroPos[0], s[2] - heroPos[2]);
  const a1 = Math.atan2(e[0] - heroPos[0], e[2] - heroPos[2]);
  let orbitDiff = Math.abs(a1 - a0);
  if (orbitDiff > Math.PI) orbitDiff = Math.PI * 2 - orbitDiff;
  const orbitAngleDeg = (orbitDiff * 180) / Math.PI;

  const dur = Math.max(0.25, beat.endSec - beat.startSec);
  // Screen-space projected velocity from lateral/crane translation scales as v / Z,
  // while pure dolly scales as (v * r_off) / Z^2. Foreground sits at ~0.35 * heroDist, BG at ~2.1 * heroDist.
  const fgDepth = Math.max(0.9, heroDist * 0.35);
  const bgDepth = Math.max(heroDist + 4.5, heroDist * 2.15);
  const effectiveParallaxSpeed = (lateralMove * 1.15 + craneMove * 0.8 + dollyMove * 0.42) / dur;

  const fgVelocityRel = effectiveParallaxSpeed / fgDepth;
  const bgVelocityRel = effectiveParallaxSpeed / bgDepth;

  // If translation is negligible (< 0.55m), zoom/pan-only -> parallax ratio collapses to ~1.0
  const rawRatio =
    cameraTranslationM < 0.55 || effectiveParallaxSpeed < 0.08
      ? 1.0
      : fgVelocityRel / Math.max(1e-4, bgVelocityRel);

  // Weight down pure axial dolly slightly unless accompanied by lateral/orbit/crane translation
  const lateralBonus = lateralMove + craneMove >= 0.45 || orbitAngleDeg >= 8 ? 1.0 : 0.72;
  const parallaxRatio = Number((rawRatio * lateralBonus).toFixed(2));

  // Verify camera didn't stay stuck on identical target/pos
  const targetShift = Math.hypot(t1[0] - t0[0], t1[1] - t0[1], t1[2] - t0[2]);
  const passesParallax =
    cameraTranslationM >= 0.65 && parallaxRatio >= 1.5 && (lateralMove + dollyMove + craneMove + targetShift) > 0.5;

  return {
    cameraTranslationM: Number(cameraTranslationM.toFixed(2)),
    orbitAngleDeg: Number(orbitAngleDeg.toFixed(1)),
    fgVelocityRel: Number(fgVelocityRel.toFixed(3)),
    bgVelocityRel: Number(bgVelocityRel.toFixed(3)),
    parallaxRatio,
    passesParallax,
  };
}

/**
 * Enforces physical lens discipline (24-50mm equivalent for hero shots, rejecting telephoto flattening)
 * and mandatory camera translation (parallax orbit 10-30 deg, lateral truck, crane rise, dolly push-settle, or dolly-zoom).
 */
export function applyCameraFeelToBeat(
  beat: UniversalBeat,
  seed: number,
  opts: {
    aspect?: number;
    allowTelephoto?: boolean;
    presetOverride?: CameraFeelPreset;
  } = {}
): { beat: UniversalBeat; parallax: ParallaxMetrics } {
  const rng = createSeededRng(seed, `cameraFeel:${beat.id}`);
  const aspect = opts.aspect ?? 9 / 16;
  const shotSize: ShotSize = beat.shotSize ?? 'MS';
  const defaultLens = DEFAULT_DOF_BY_SHOT_SIZE[shotSize] ?? DEFAULT_DOF_BY_SHOT_SIZE.MS;

  // 1. Enforce 24-50mm physical lens range unless profile explicitly permits telephoto
  let focalLengthMm = beat.physicalCamera?.focalLengthMm ?? defaultLens.focalLengthMm;
  if (!opts.allowTelephoto) {
    focalLengthMm = clamp(focalLengthMm, PREFERRED_HERO_FOCAL_MIN_MM, PREFERRED_HERO_FOCAL_MAX_MM);
  }
  const sensorWidthMm = beat.physicalCamera?.sensorWidthMm ?? DEFAULT_SENSOR_WIDTH_MM;
  const fStop = beat.physicalCamera?.fStop ?? defaultLens.fStop;
  const physicalCamera: PhysicalCameraConfig = {
    ...(beat.physicalCamera ?? {}),
    focalLengthMm: round2(focalLengthMm),
    sensorWidthMm,
    fStop: round2(fStop),
    maxCoCPx: beat.physicalCamera?.maxCoCPx ?? 18,
  };

  // Derive vertical FOV from physical focal length
  const derivedFov = round2(focalLengthToVerticalFovDeg(focalLengthMm, sensorWidthMm, Math.max(aspect, 1.0)));

  // 2. Choose deterministic camera feel preset
  const presets: CameraFeelPreset[] = [
    'parallax_orbit',
    'truck_lateral',
    'dolly_push_settle',
    'crane_rise',
    'handheld_doc',
  ];
  const preset: CameraFeelPreset =
    opts.presetOverride ??
    beat.cameraFeelPreset ??
    presets[Math.floor(rng() * presets.length) % presets.length];

  let cameraStart: CameraPose = {
    pos: [...beat.cameraStart.pos] as [number, number, number],
    target: [...beat.cameraStart.target] as [number, number, number],
  };
  let cameraEnd: CameraPose = {
    pos: [...beat.cameraEnd.pos] as [number, number, number],
    target: [...beat.cameraEnd.target] as [number, number, number],
  };

  let fovStart = derivedFov;
  let fovEnd = beat.fovEnd ?? derivedFov;
  let easing: EasingName = EASING_BY_SHOT_SIZE[shotSize] ?? beat.easing;
  let shake = beat.shake;

  // Check if current camera path already has sufficient parallax; if not, upgrade with real translation!
  const initialParallax = evaluateShotParallax(beat);
  if (!initialParallax.passesParallax || opts.presetOverride) {
    const hero = beat.actors[0];
    const focus: [number, number, number] = hero
      ? [hero.startPos[0], Math.max(1.25, hero.startPos[1] + 1.35), hero.startPos[2]]
      : cameraStart.target;
    const relX = cameraStart.pos[0] - focus[0];
    const relZ = cameraStart.pos[2] - focus[2];
    const radius = clamp(Math.hypot(relX, relZ), 2.8, 12.0);
    const baseAngle = Math.atan2(relX, relZ);
    const dirSign = rng() > 0.5 ? 1 : -1;

    if (preset === 'parallax_orbit') {
      // 14-26 deg orbital arc around hero for unmistakable FG/BG parallax separation
      const arcRad = ((14 + rng() * 12) * Math.PI) / 180 * dirSign;
      const endAngle = baseAngle + arcRad;
      cameraEnd = {
        pos: [
          round2(focus[0] + Math.sin(endAngle) * radius * 0.94),
          round2(Math.max(0.95, cameraStart.pos[1] + (rng() - 0.4) * 0.35)),
          round2(focus[2] + Math.cos(endAngle) * radius * 0.94),
        ],
        target: [
          round2(lerp(cameraStart.target[0], focus[0], 0.8)),
          round2(focus[1]),
          round2(lerp(cameraStart.target[2], focus[2], 0.8)),
        ],
      };
      easing = 'easeInOutCubic';
    } else if (preset === 'truck_lateral') {
      const rightX = Math.cos(baseAngle);
      const rightZ = -Math.sin(baseAngle);
      const span = (1.6 + rng() * 1.4) * dirSign;
      cameraEnd = {
        pos: [
          round2(cameraStart.pos[0] + rightX * span),
          round2(Math.max(0.95, cameraStart.pos[1])),
          round2(cameraStart.pos[2] + rightZ * span),
        ],
        target: [round2(focus[0]), round2(focus[1]), round2(focus[2])],
      };
      easing = 'easeInOutQuart';
    } else if (preset === 'crane_rise') {
      const arcRad = (10 * Math.PI) / 180 * dirSign;
      cameraEnd = {
        pos: [
          round2(focus[0] + Math.sin(baseAngle + arcRad) * radius * 0.92),
          round2(clamp(cameraStart.pos[1] + 1.35, 1.4, 5.2)),
          round2(focus[2] + Math.cos(baseAngle + arcRad) * radius * 0.92),
        ],
        target: [round2(focus[0]), round2(focus[1] + 0.15), round2(focus[2])],
      };
      easing = 'easeInOutCubic';
    } else if (preset === 'dolly_zoom') {
      // Classic Hitchcock vertigo dolly-zoom: pull camera back while narrowing FOV (or vice versa)
      const pullRadius = radius * 1.32;
      cameraEnd = {
        pos: [
          round2(focus[0] + Math.sin(baseAngle + 0.08 * dirSign) * pullRadius),
          round2(Math.max(0.95, cameraStart.pos[1])),
          round2(focus[2] + Math.cos(baseAngle + 0.08 * dirSign) * pullRadius),
        ],
        target: [round2(focus[0]), round2(focus[1]), round2(focus[2])],
      };
      fovStart = round2(clamp(derivedFov + 8, 28, 66));
      fovEnd = round2(clamp(derivedFov - 8, 22, 54));
      easing = 'easeOutExpo';
    } else if (preset === 'whip_pan_blur') {
      const arcRad = (24 * Math.PI) / 180 * dirSign;
      cameraEnd = {
        pos: [
          round2(focus[0] + Math.sin(baseAngle + arcRad) * radius * 0.9),
          round2(Math.max(0.95, cameraStart.pos[1])),
          round2(focus[2] + Math.cos(baseAngle + arcRad) * radius * 0.9),
        ],
        target: [round2(focus[0]), round2(focus[1]), round2(focus[2])],
      };
      easing = 'easeOutExpo';
    } else {
      // dolly_push_settle or handheld_doc: slow push-in + subtle lateral arc that settles cleanly
      const arcRad = (11 * Math.PI) / 180 * dirSign;
      const endRadius = Math.max(2.1, radius * 0.78);
      cameraEnd = {
        pos: [
          round2(focus[0] + Math.sin(baseAngle + arcRad) * endRadius),
          round2(Math.max(0.95, cameraStart.pos[1] - 0.12)),
          round2(focus[2] + Math.cos(baseAngle + arcRad) * endRadius),
        ],
        target: [round2(focus[0]), round2(focus[1]), round2(focus[2])],
      };
      easing = 'easeOutExpo';
      if (preset === 'handheld_doc') {
        shake = Math.max(shake, 0.28);
      }
    }
  }

  const updatedBeat: UniversalBeat = {
    ...beat,
    cameraStart,
    cameraEnd,
    fov: fovStart,
    fovEnd,
    easing,
    shake: round2(clamp(shake, 0, 1)),
    physicalCamera,
    cameraFeelPreset: preset,
    vfx:
      preset === 'whip_pan_blur'
        ? { ...(beat.vfx ?? {}), whipPanBlur: Math.max(beat.vfx?.whipPanBlur ?? 0, 0.62) }
        : beat.vfx,
  };

  return {
    beat: updatedBeat,
    parallax: evaluateShotParallax(updatedBeat),
  };
}
