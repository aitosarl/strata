import * as THREE from 'three';
import type { ChannelPreset, EasingName, UniversalBeat } from '../types/story3d';
import { clamp, fbm1D, lerp } from '../ink_engine/prng';
import { evaluateCoupledCameraPose } from '../animation/cameraCoupling';

export function evaluateEasing(name: EasingName, rawT: number): number {
  const t = clamp(rawT, 0, 1);
  switch (name) {
    case 'linear':
      return t;
    case 'easeOutExpo':
      return t === 1 ? 1 : 1 - Math.pow(2, -10 * t);
    case 'easeInOutQuart':
      return t < 0.5 ? 8 * t * t * t * t : 1 - Math.pow(-2 * t + 2, 4) / 2;
    case 'easeOutBack': {
      const c1 = 1.45;
      const c3 = c1 + 1;
      return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
    }
    case 'easeInOutCubic':
    default:
      return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }
}

/**
 * Evaluates deterministic 3D camera position, lookAt target, and FOV
 * for a UniversalBeat modulated by the active ChannelPreset camera defaults.
 */
export function evaluateUniversalCameraInto(
  beat: UniversalBeat,
  timeSec: number,
  seed: number,
  channel: ChannelPreset,
  outPos: THREE.Vector3,
  outTarget: THREE.Vector3,
  shakeIntensityOverride?: number
): number {
  const duration = Math.max(0.001, beat.endSec - beat.startSec);
  const u = clamp((timeSec - beat.startSec) / duration, 0, 1);
  const e = evaluateEasing(beat.easing || channel.cameraDefaults.defaultEasing, u);

  if (beat.cameraCoupling) {
    const coupled = evaluateCoupledCameraPose(beat, u, seed);
    if (coupled) {
      outPos.set(coupled.pos[0], coupled.pos[1], coupled.pos[2]);
      outTarget.set(coupled.target[0], coupled.target[1], coupled.target[2]);
    } else {
      outPos.set(
        lerp(beat.cameraStart.pos[0], beat.cameraEnd.pos[0], e),
        lerp(beat.cameraStart.pos[1], beat.cameraEnd.pos[1], e),
        lerp(beat.cameraStart.pos[2], beat.cameraEnd.pos[2], e)
      );
      outTarget.set(
        lerp(beat.cameraStart.target[0], beat.cameraEnd.target[0], e),
        lerp(beat.cameraStart.target[1], beat.cameraEnd.target[1], e),
        lerp(beat.cameraStart.target[2], beat.cameraEnd.target[2], e)
      );
    }
  } else {
    outPos.set(
      lerp(beat.cameraStart.pos[0], beat.cameraEnd.pos[0], e),
      lerp(beat.cameraStart.pos[1], beat.cameraEnd.pos[1], e),
      lerp(beat.cameraStart.pos[2], beat.cameraEnd.pos[2], e)
    );

    outTarget.set(
      lerp(beat.cameraStart.target[0], beat.cameraEnd.target[0], e),
      lerp(beat.cameraStart.target[1], beat.cameraEnd.target[1], e),
      lerp(beat.cameraStart.target[2], beat.cameraEnd.target[2], e)
    );
  }

  const baseShake =
    typeof shakeIntensityOverride === 'number' ? shakeIntensityOverride : beat.shake;
  const effectiveShake = baseShake * channel.cameraDefaults.shakeMultiplier;
  if (effectiveShake > 0.005) {
    const amp = effectiveShake * 0.085;
    const sx = fbm1D(timeSec * 2.1, seed + 17, 3) * amp;
    const sy = fbm1D(timeSec * 2.4 + 9.2, seed + 53, 3) * amp * 0.75;
    const sz = fbm1D(timeSec * 1.9 + 4.7, seed + 89, 2) * amp * 0.45;
    outPos.x += sx;
    outPos.y += sy;
    outPos.z += sz;
    outTarget.x += sx * 0.35;
    outTarget.y += sy * 0.35;
  }

  const startFov = beat.fov + channel.cameraDefaults.fovBias;
  const endFov = (beat.fovEnd ?? beat.fov) + channel.cameraDefaults.fovBias;
  return clamp(lerp(startFov, endFov, e), 22, 74);
}

/**
 * Resolves the active 2-5 word micro-caption chunk synced cleanly to beat timing,
 * automatically enforcing the active channel's maxWordsPerChunk limit.
 */
export function resolveMicroCaption(
  beat: UniversalBeat,
  timeSec: number,
  maxWords: number
): { words: string[]; highlightSet: Set<string>; chunkIndex: number } | null {
  const rawChunks = Array.isArray(beat.caption) ? beat.caption : [String(beat.caption || '')];
  const validChunks = rawChunks.map((c) => c.trim()).filter(Boolean);
  if (validChunks.length === 0) return null;

  // Split any overly long chunk deterministically into concise 2-4 word chunks
  const normalized: string[] = [];
  const cap = Math.max(2, Math.min(4, maxWords));
  for (const ch of validChunks) {
    const tokens = ch.split(/\s+/).filter(Boolean);
    if (tokens.length <= cap) {
      normalized.push(tokens.join(' '));
    } else {
      for (let i = 0; i < tokens.length; i += cap) {
        normalized.push(tokens.slice(i, i + cap).join(' '));
      }
    }
  }

  const duration = Math.max(0.001, beat.endSec - beat.startSec);
  const u = clamp((timeSec - beat.startSec) / duration, 0, 0.9999);
  const idx = Math.min(normalized.length - 1, Math.floor(u * normalized.length));
  const words = normalized[idx].split(/\s+/).filter(Boolean);
  const highlightSet = new Set((beat.highlightWords ?? []).map((w) => w.toUpperCase()));

  return { words, highlightSet, chunkIndex: idx };
}

export type CameraTransitionKind = 'whip-pan' | 'match-cut';

function round2(n: number): number {
  return Number(n.toFixed(2));
}

/**
 * Automatically calculates and applies a deterministic 3D 'whip-pan' or 'match-cut'
 * camera path bridging `currentBeat.cameraEnd` and `nextBeat.cameraStart`.
 * Preserves grounded camera clearance (y >= 0.85) and leaves lighting, weather, and styleMode untouched.
 */
export function generateCameraTransitionPair(
  currentBeat: UniversalBeat,
  nextBeat: UniversalBeat,
  kind: CameraTransitionKind
): { updatedCurrent: UniversalBeat; updatedNext: UniversalBeat } {
  const cStartPos = currentBeat.cameraStart.pos;
  const cEndPos = currentBeat.cameraEnd.pos;
  const cEndTarget = currentBeat.cameraEnd.target;

  const nStartPos = nextBeat.cameraStart.pos;
  const nEndPos = nextBeat.cameraEnd.pos;
  const nStartTarget = nextBeat.cameraStart.target;
  const nEndTarget = nextBeat.cameraEnd.target;

  if (kind === 'whip-pan') {
    // Direction vector from current shot toward next shot in XZ plane
    const dx = nEndPos[0] - cStartPos[0];
    const dz = nEndPos[2] - cStartPos[2];
    const horizLen = Math.hypot(dx, dz) || 1;
    const dirX = dx / horizLen;
    const dirZ = dz / horizLen;

    // Lateral right-hand perpendicular for energetic whip sweep
    const rightX = -dirZ;
    const rightZ = dirX;
    const panSign = dx >= 0 ? 1 : -1;

    // Current beat accelerates into a fast lateral whip-pan exit toward the next shot
    const whipExitPos: [number, number, number] = [
      round2(lerp(cEndPos[0], nStartPos[0], 0.32) + rightX * 1.45 * panSign),
      round2(Math.max(0.95, lerp(cEndPos[1], nStartPos[1], 0.25) + 0.18)),
      round2(lerp(cEndPos[2], nStartPos[2], 0.32) + rightZ * 1.45 * panSign),
    ];
    const whipExitTarget: [number, number, number] = [
      round2(cEndTarget[0] + (nStartTarget[0] - cEndTarget[0]) * 0.65 + rightX * 3.8 * panSign),
      round2(Math.max(0.8, lerp(cEndTarget[1], nStartTarget[1], 0.45))),
      round2(cEndTarget[2] + (nStartTarget[2] - cEndTarget[2]) * 0.65 + rightZ * 3.8 * panSign),
    ];

    // Next beat enters with matching directional momentum from opposite lateral lead-in
    const whipEntryPos: [number, number, number] = [
      round2(lerp(nEndPos[0], cEndPos[0], 0.26) - rightX * 1.65 * panSign),
      round2(Math.max(0.95, lerp(nStartPos[1], cEndPos[1], 0.2))),
      round2(lerp(nEndPos[2], cEndPos[2], 0.26) - rightZ * 1.65 * panSign),
    ];
    const whipEntryTarget: [number, number, number] = [
      round2(nEndTarget[0] - rightX * 3.6 * panSign),
      round2(Math.max(0.8, nStartTarget[1])),
      round2(nEndTarget[2] - rightZ * 3.6 * panSign),
    ];

    const exitFov = round2(clamp((currentBeat.fovEnd ?? currentBeat.fov) + 7, 26, 66));
    const entryFov = round2(clamp(nextBeat.fov + 6, 26, 66));

    return {
      updatedCurrent: {
        ...currentBeat,
        shotLabel: 'Whip-Pan Out',
        cameraEnd: { pos: whipExitPos, target: whipExitTarget },
        fovEnd: exitFov,
        easing: 'easeInOutQuart',
        vfx: {
          ...(currentBeat.vfx ?? {}),
          whipPanBlur: 0.68,
        },
      },
      updatedNext: {
        ...nextBeat,
        shotLabel: 'Whip-Pan In',
        cameraStart: { pos: whipEntryPos, target: whipEntryTarget },
        fov: entryFov,
        fovEnd: nextBeat.fovEnd ?? nextBeat.fov,
        easing: 'easeOutExpo',
        vfx: {
          ...(nextBeat.vfx ?? {}),
          whipPanBlur: 0.65,
          beatBurst: 'speed_lines',
          burstIntensity: 0.45,
        },
      },
    };
  }

  // 'match-cut': Seamless continuous 3D geometric bridge matching position, target, and FOV across the cut
  const bridgePos: [number, number, number] = [
    round2(lerp(cEndPos[0], nStartPos[0], 0.5)),
    round2(Math.max(0.95, lerp(cEndPos[1], nStartPos[1], 0.5))),
    round2(lerp(cEndPos[2], nStartPos[2], 0.5)),
  ];
  const bridgeTarget: [number, number, number] = [
    round2(lerp(cEndTarget[0], nStartTarget[0], 0.5)),
    round2(Math.max(0.8, lerp(cEndTarget[1], nStartTarget[1], 0.5))),
    round2(lerp(cEndTarget[2], nStartTarget[2], 0.5)),
  ];

  // Keep continuous forward motion across the match-cut bridge by matching FOV identically
  const matchedFov = round2(
    clamp(((currentBeat.fovEnd ?? currentBeat.fov) + nextBeat.fov) * 0.5, 24, 64)
  );

  return {
    updatedCurrent: {
      ...currentBeat,
      shotLabel: 'Match-Cut Bridge',
      cameraEnd: { pos: bridgePos, target: bridgeTarget },
      fovEnd: matchedFov,
      easing: 'easeInOutCubic',
      vfx: {
        ...(currentBeat.vfx ?? {}),
        whipPanBlur: 0,
      },
    },
    updatedNext: {
      ...nextBeat,
      shotLabel: 'Match-Cut Follow',
      cameraStart: { pos: [...bridgePos], target: [...bridgeTarget] },
      fov: matchedFov,
      fovEnd: nextBeat.fovEnd ?? nextBeat.fov,
      easing: 'easeInOutCubic',
      vfx: {
        ...(nextBeat.vfx ?? {}),
        whipPanBlur: 0,
        beatBurst: 'none',
      },
    },
  };
}
