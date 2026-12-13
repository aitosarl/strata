import type {
  ActorPlacement,
  CameraCouplingConfig,
  CameraCouplingMode,
  CameraPose,
  UniversalBeat,
} from '../types/story3d';
import { clamp, lerp, valueNoise1D } from '../ink_engine/prng';

// ============================================================================
// CHARACTER-CAMERA SPEED MATCHING (100% CODE-ONLY, DETERMINISTIC SEEDED PRNG)
// ============================================================================

export interface CharacterKinematics {
  actorId: string;
  pos: [number, number, number];
  /** Exact world velocity vector [vx, vy, vz] in meters/second. */
  velocity: [number, number, number];
  /** Scalar world speed in meters/second (`distance / beatDuration`). */
  speed: number;
  /** Total travel distance across the beat in meters. */
  distance: number;
  /** Unit forward travel vector in XZ. */
  forward: [number, number, number];
  /** Unit right-hand lateral vector perpendicular to forward in XZ. */
  right: [number, number, number];
  /** Stride cycles per second synced directly to world speed. */
  strideHz: number;
  /** Continuous stride phase angle (radians) at timestamp localU. */
  stridePhase: number;
}

export interface CoupledCameraSample {
  mode: CameraCouplingMode;
  localU: number;
  pos: [number, number, number];
  target: [number, number, number];
  charPos: [number, number, number];
  charVelocity: [number, number, number];
  charSpeed: number;
  camVelocity: [number, number, number];
  camSpeed: number;
  /** Speed difference |camSpeed - charSpeed| in m/s. */
  speedDelta: number;
  /** Vector velocity error ||camVelocity - charVelocity|| in m/s. */
  velocityError: number;
  stridePhase: number;
}

interface ModeDefaults {
  /** [lateral (right), height (up), longitudinal (forward)] in meters. */
  offset: [number, number, number];
  leadAmount: number;
  driftAmplitude: number;
  damping: number;
  targetHeightOffset: number;
}

const MODE_DEFAULTS: Record<CameraCouplingMode, ModeDefaults> = {
  parallel_track: {
    offset: [4.2, 1.65, 0.35],
    leadAmount: 0.45,
    driftAmplitude: 0.06,
    damping: 0,
    targetHeightOffset: 1.35,
  },
  chase_follow: {
    offset: [0.65, 1.85, -4.4],
    leadAmount: 0.55,
    driftAmplitude: 0.05,
    damping: 4.2,
    targetHeightOffset: 1.38,
  },
  lead_backtrack: {
    offset: [0.55, 1.58, 4.6],
    leadAmount: -0.25,
    driftAmplitude: 0.05,
    damping: 0,
    targetHeightOffset: 1.35,
  },
};

function round3(n: number): number {
  return Number(n.toFixed(3));
}

function resolveCoupledActor(
  beat: UniversalBeat,
  config?: CameraCouplingConfig
): ActorPlacement | null {
  if (!beat.actors || beat.actors.length === 0) return null;
  if (config?.actorId) {
    const found = beat.actors.find((a) => a.id === config.actorId);
    if (found) return found;
  }
  return beat.actors[0];
}

function getStrideLengthMeters(motion: ActorPlacement['motion']): number {
  switch (motion) {
    case 'sprint':
      return 2.15;
    case 'walk':
      return 1.35;
    default:
      return 1.5;
  }
}

/**
 * Computes the character's exact world position, world velocity vector (`startPos -> endPos`
 * over `beatDuration`), scalar speed (`distance / beatDuration`), orthonormal travel frame,
 * and speed-synced stride phase.
 */
export function computeCharacterKinematics(
  actor: ActorPlacement,
  beatDurationSec: number,
  localU: number
): CharacterKinematics {
  const duration = Math.max(0.001, beatDurationSec);
  const u = clamp(localU, 0, 1);

  const dx = actor.endPos[0] - actor.startPos[0];
  const dy = actor.endPos[1] - actor.startPos[1];
  const dz = actor.endPos[2] - actor.startPos[2];
  const distance = Math.hypot(dx, dy, dz);
  const speed = distance / duration;

  const vx = dx / duration;
  const vy = dy / duration;
  const vz = dz / duration;

  const pos: [number, number, number] = [
    lerp(actor.startPos[0], actor.endPos[0], u),
    lerp(actor.startPos[1], actor.endPos[1], u),
    lerp(actor.startPos[2], actor.endPos[2], u),
  ];

  // Forward travel direction in XZ; fall back to actor.facingRad when stationary
  const horizLen = Math.hypot(dx, dz);
  let fx: number;
  let fz: number;
  if (horizLen > 1e-4) {
    fx = dx / horizLen;
    fz = dz / horizLen;
  } else {
    fx = Math.sin(actor.facingRad || 0);
    fz = Math.cos(actor.facingRad || 0);
  }

  // Right-hand lateral vector perpendicular to forward in XZ
  const rx = -fz;
  const rz = fx;

  const strideLen = getStrideLengthMeters(actor.motion);
  const strideHz = speed > 0.05 ? speed / strideLen : 0;
  const elapsedSec = u * duration;
  const stridePhase = elapsedSec * strideHz * Math.PI * 2;

  return {
    actorId: actor.id,
    pos,
    velocity: [vx, vy, vz],
    speed,
    distance,
    forward: [fx, 0, fz],
    right: [rx, 0, rz],
    strideHz,
    stridePhase,
  };
}

/**
 * Evaluates raw coupled camera position & target at normalized beat time `localU ∈ [0, 1]`.
 * Formula: `camPos(t) = charPos(t) + cameraOffset + subtleLeadOrDrift(t)`
 * so the camera's base velocity matches the character's exact world velocity vector.
 */
function evaluateRawCoupledPose(
  actor: ActorPlacement,
  beatDurationSec: number,
  config: CameraCouplingConfig,
  localU: number,
  seed: number
): {
  pos: [number, number, number];
  target: [number, number, number];
  kinematics: CharacterKinematics;
} {
  const mode = config.mode;
  const defaults = MODE_DEFAULTS[mode];
  const offset = config.offset ?? defaults.offset;
  const leadAmount = config.leadAmount ?? defaults.leadAmount;
  const driftAmp = config.driftAmplitude ?? defaults.driftAmplitude;
  const damping = config.damping ?? defaults.damping;
  const targetHeight = config.targetHeightOffset ?? defaults.targetHeightOffset;

  const u = clamp(localU, 0, 1);
  const kin = computeCharacterKinematics(actor, beatDurationSec, u);
  const [fx, , fz] = kin.forward;
  const [rx, , rz] = kin.right;
  const elapsedSec = u * Math.max(0.001, beatDurationSec);

  // Transform actor-relative [lateral, height, longitudinal] offset into world space
  const baseOffX = rx * offset[0] + fx * offset[2];
  const baseOffY = Math.max(0.65, offset[1]);
  const baseOffZ = rz * offset[0] + fz * offset[2];

  // Subtle deterministic lead/drift synced to stride phase & seeded PRNG (zero Math.random())
  const strideBobY = kin.speed > 0.05 ? Math.sin(kin.stridePhase) * (driftAmp * 0.45) : 0;
  const driftLat = valueNoise1D(elapsedSec * 0.85, seed + 41) * driftAmp;
  const driftLong = valueNoise1D(elapsedSec * 0.65 + 7.3, seed + 97) * (driftAmp * 0.5);

  let modeLongAdjust = 0;
  let modeLatAdjust = 0;

  if (mode === 'parallel_track') {
    // Side speed match: subtle forward lead keeps breathing room ahead of runner
    modeLongAdjust = leadAmount * 0.25 + driftLong;
    modeLatAdjust = driftLat;
  } else if (mode === 'chase_follow') {
    // Behind with soft exponential damping settle (bounded so camera never loses character)
    const settle = damping > 0 ? 1 - Math.exp(-damping * elapsedSec) : 1;
    // Starts slightly closer (-0.28m lag delta) and eases smoothly into locked chase velocity
    modeLongAdjust = -0.28 * (1 - settle) + driftLong;
    modeLatAdjust = driftLat * 0.8;
  } else {
    // lead_backtrack: in front moving backward at exact character speed
    modeLongAdjust = driftLong * 0.4;
    modeLatAdjust = driftLat * 0.65;
  }

  const camX = kin.pos[0] + baseOffX + rx * modeLatAdjust + fx * modeLongAdjust;
  const camY = Math.max(0.65, kin.pos[1] + baseOffY + strideBobY);
  const camZ = kin.pos[2] + baseOffZ + rz * modeLatAdjust + fz * modeLongAdjust;

  // Target stays locked onto the character's chest/head with gentle forward lead
  const targetX = kin.pos[0] + fx * leadAmount;
  const targetY = Math.max(0.6, kin.pos[1] + targetHeight + strideBobY * 0.35);
  const targetZ = kin.pos[2] + fz * leadAmount;

  return {
    pos: [camX, camY, camZ],
    target: [targetX, targetY, targetZ],
    kinematics: kin,
  };
}

/**
 * Evaluates a coupled camera sample at `localU ∈ [0, 1]`, including exact camera world velocity
 * via symmetric finite difference and speed-match error vs. the character.
 */
export function evaluateCoupledCameraPose(
  beat: UniversalBeat,
  localU: number,
  seed = 202612,
  configOverride?: CameraCouplingConfig
): CoupledCameraSample | null {
  const config = configOverride ?? beat.cameraCoupling;
  if (!config) return null;
  const actor = resolveCoupledActor(beat, config);
  if (!actor) return null;

  const duration = Math.max(0.001, beat.endSec - beat.startSec);
  const u = clamp(localU, 0, 1);
  const curr = evaluateRawCoupledPose(actor, duration, config, u, seed);

  // Finite-difference camera velocity in m/s
  const epsU = 0.005;
  const uA = clamp(u - epsU, 0, 1);
  const uB = clamp(u + epsU, 0, 1);
  const dt = Math.max(1e-5, (uB - uA) * duration);
  const pA = evaluateRawCoupledPose(actor, duration, config, uA, seed).pos;
  const pB = evaluateRawCoupledPose(actor, duration, config, uB, seed).pos;

  const camVx = (pB[0] - pA[0]) / dt;
  const camVy = (pB[1] - pA[1]) / dt;
  const camVz = (pB[2] - pA[2]) / dt;
  const camSpeed = Math.hypot(camVx, camVy, camVz);

  const [charVx, charVy, charVz] = curr.kinematics.velocity;
  const charSpeed = curr.kinematics.speed;
  const velocityError = Math.hypot(camVx - charVx, camVy - charVy, camVz - charVz);
  const speedDelta = Math.abs(camSpeed - charSpeed);

  return {
    mode: config.mode,
    localU: u,
    pos: [round3(curr.pos[0]), round3(curr.pos[1]), round3(curr.pos[2])],
    target: [round3(curr.target[0]), round3(curr.target[1]), round3(curr.target[2])],
    charPos: [round3(curr.kinematics.pos[0]), round3(curr.kinematics.pos[1]), round3(curr.kinematics.pos[2])],
    charVelocity: [round3(charVx), round3(charVy), round3(charVz)],
    charSpeed: round3(charSpeed),
    camVelocity: [round3(camVx), round3(camVy), round3(camVz)],
    camSpeed: round3(camSpeed),
    speedDelta: round3(speedDelta),
    velocityError: round3(velocityError),
    stridePhase: round3(curr.kinematics.stridePhase),
  };
}

/**
 * Applies character-camera speed-matching coupling directly to a beat:
 * - Attaches `beat.cameraCoupling`
 * - Computes exact coupled `cameraStart` (t=0) and `cameraEnd` (t=1) poses
 * - Sets `easing: 'linear'` so linear camera paths match constant character speed 1:1
 */
export function applyCameraCouplingToBeat(
  beat: UniversalBeat,
  config: CameraCouplingConfig,
  seed = 202612
): {
  beat: UniversalBeat;
  startSample: CoupledCameraSample | null;
  endSample: CoupledCameraSample | null;
} {
  const startSample = evaluateCoupledCameraPose(beat, 0, seed, config);
  const endSample = evaluateCoupledCameraPose(beat, 1, seed, config);

  if (!startSample || !endSample) {
    return { beat, startSample: null, endSample: null };
  }

  const cameraStart: CameraPose = {
    pos: [...startSample.pos],
    target: [...startSample.target],
  };
  const cameraEnd: CameraPose = {
    pos: [...endSample.pos],
    target: [...endSample.target],
  };

  return {
    beat: {
      ...beat,
      cameraCoupling: { ...config },
      cameraStart,
      cameraEnd,
      easing: 'linear',
    },
    startSample,
    endSample,
  };
}
