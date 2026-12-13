import type {
  BeatRoleTag,
  CameraFeelPreset,
  ShotSize,
  UniversalBeat,
  UniversalTimeline,
} from '../types/story3d';
import { createSeededRng } from '../ink_engine/prng';

export interface BeatClassification {
  role: BeatRoleTag;
  recommendedShotSize: ShotSize;
  recommendedCameraFeel: CameraFeelPreset;
  targetDurationSec: number;
}

const SHOT_SIZE_ORDER: ShotSize[] = ['ECU', 'CU', 'MCU', 'MS', 'MWS', 'WS', 'EWS', 'INSERT'];

/**
 * Deterministic rule-based beat classifier mapping any script line into one of the 8 narrative roles
 * (`hook`, `claim`, `example`, `contrast`, `payoff`, `transition`, `question`, `list-item`)
 * with recommended ShotSize, camera feel, and pacing curve.
 */
export function classifyBeatRole(
  text: string,
  beatIndex: number,
  totalBeats: number
): BeatClassification {
  const lower = text.toLowerCase().trim();

  if (beatIndex === 0) {
    return {
      role: 'hook',
      recommendedShotSize: 'MCU',
      recommendedCameraFeel: 'dolly_push_settle',
      targetDurationSec: 2.6,
    };
  }
  if (beatIndex === totalBeats - 1) {
    return {
      role: 'payoff',
      recommendedShotSize: 'CU',
      recommendedCameraFeel: 'parallax_orbit',
      targetDurationSec: 3.4,
    };
  }
  if (/\?/.test(lower) || /^(why|what|how|who|where|when|could|did)\b/.test(lower)) {
    return {
      role: 'question',
      recommendedShotSize: 'CU',
      recommendedCameraFeel: 'dolly_zoom',
      targetDurationSec: 2.8,
    };
  }
  if (/\b(but|however|yet|instead|nevertheless|unlike|versus|wrong|trap|secret)\b/.test(lower)) {
    return {
      role: 'contrast',
      recommendedShotSize: 'MCU',
      recommendedCameraFeel: 'whip_pan_blur',
      targetDurationSec: 2.9,
    };
  }
  if (/\b(first|second|third|number|step|one|two|three|#\d)\b/.test(lower)) {
    return {
      role: 'list-item',
      recommendedShotSize: 'MS',
      recommendedCameraFeel: 'truck_lateral',
      targetDurationSec: 3.1,
    };
  }
  if (/\b(meanwhile|later|suddenly|then|next|across|enter|cut to|miles away)\b/.test(lower)) {
    return {
      role: 'transition',
      recommendedShotSize: 'WS',
      recommendedCameraFeel: 'crane_rise',
      targetDurationSec: 3.2,
    };
  }
  if (/\b(for example|imagine|picture|case|proof|like|evidence|dossier|map)\b/.test(lower)) {
    return {
      role: 'example',
      recommendedShotSize: 'MWS',
      recommendedCameraFeel: 'parallax_orbit',
      targetDurationSec: 3.5,
    };
  }
  return {
    role: 'claim',
    recommendedShotSize: 'MS',
    recommendedCameraFeel: 'truck_lateral',
    targetDurationSec: 3.2,
  };
}

export interface ShotGrammarReport {
  violationsFixed: number;
  lineOfActionFlipsFixed: number;
  consecutiveDuplicatesFixed: number;
  retentionInterruptsAdded: number;
  stasisStretchesFixed: number;
  chaptersAssigned: number;
  hookOptimized: boolean;
  loopBridged: boolean;
}

/**
 * Computes the horizontal side (+1 or -1) of the camera relative to the hero's facing axis
 * to enforce the cinematic 180-degree rule across cuts in the same scene.
 */
function computeLineOfActionSide(beat: UniversalBeat): number {
  const hero = beat.actors[0];
  if (!hero) return 1;
  const fwdX = Math.sin(hero.facingRad);
  const fwdZ = Math.cos(hero.facingRad);
  const toCamX = beat.cameraStart.pos[0] - hero.startPos[0];
  const toCamZ = beat.cameraStart.pos[2] - hero.startPos[2];
  // 2D cross product (fwd x toCam) determines camera side of the 180-degree axis
  const cross = fwdX * toCamZ - fwdZ * toCamX;
  return cross >= 0 ? 1 : -1;
}

/**
 * Applies full Director Shot Grammar, Hook Optimizer, Retention Interrupts (every 30-45s),
 * Long-Form Pacing Guard (breaks any 20+s static visual stretch), and optional Loop-Friendly Shorts mode.
 */
export function applyShotGrammarAndRetention(
  timeline: UniversalTimeline,
  opts: {
    loopFriendlyShorts?: boolean;
    retentionIntervalSec?: number;
  } = {}
): { timeline: UniversalTimeline; report: ShotGrammarReport } {
  const rng = createSeededRng(timeline.seed, 'shotGrammar');
  const retentionInterval = opts.retentionIntervalSec ?? 36;
  const beats: UniversalBeat[] = timeline.timeline.map((b) => ({
    ...b,
    cameraStart: { pos: [...b.cameraStart.pos], target: [...b.cameraStart.target] },
    cameraEnd: { pos: [...b.cameraEnd.pos], target: [...b.cameraEnd.target] },
  }));

  let lineOfActionFlipsFixed = 0;
  let consecutiveDuplicatesFixed = 0;
  let retentionInterruptsAdded = 0;
  let stasisStretchesFixed = 0;
  let chaptersAssigned = 0;
  let hookOptimized = false;
  let loopBridged = false;

  let lastInterruptSec = 0;
  let lastVisualChangeSec = 0;
  let chapterIdx = 1;

  for (let i = 0; i < beats.length; i++) {
    const b = beats[i];
    const captionText = b.caption.join(' ');
    const cls = classifyBeatRole(captionText || b.title, i, beats.length);
    b.beatRole = b.beatRole ?? cls.role;
    b.shotSize = b.shotSize ?? cls.recommendedShotSize;
    b.cameraFeelPreset = b.cameraFeelPreset ?? cls.recommendedCameraFeel;

    // 1. Hook Optimizer: first 3 seconds use max-motion, tightest hero framing (MCU/CU) + pattern interrupt
    if (b.startSec < 3.0) {
      b.beatRole = 'hook';
      if (b.shotSize !== 'CU' && b.shotSize !== 'MCU') {
        b.shotSize = 'MCU';
      }
      b.cameraFeelPreset = 'dolly_push_settle';
      b.retentionInterrupt = true;
      b.vfx = {
        ...(b.vfx ?? {}),
        beatBurst: b.vfx?.beatBurst && b.vfx.beatBurst !== 'none' ? b.vfx.beatBurst : 'speed_lines',
        burstIntensity: Math.max(b.vfx?.burstIntensity ?? 0, 0.45),
      };
      hookOptimized = true;
    }

    // 2. Enforce max 2 consecutive identical ShotSizes (actually force contrast after 2)
    if (i >= 2 && beats[i - 1].shotSize === b.shotSize && beats[i - 2].shotSize === b.shotSize) {
      const idx = SHOT_SIZE_ORDER.indexOf(b.shotSize);
      b.shotSize = SHOT_SIZE_ORDER[(idx + 2) % (SHOT_SIZE_ORDER.length - 1)];
      consecutiveDuplicatesFixed++;
    }

    // 3. Enforce 180-degree rule within the same environment
    if (i > 0 && beats[i - 1].environment === b.environment && b.actors[0] && beats[i - 1].actors[0]) {
      const prevSide = computeLineOfActionSide(beats[i - 1]);
      const currSide = computeLineOfActionSide(b);
      if (prevSide !== currSide) {
        // Mirror camera X/Z across hero's facing axis so eyeline & motion direction remain continuous
        const hero = b.actors[0];
        const mirrorPose = (p: [number, number, number]): [number, number, number] => [
          Number((2 * hero.startPos[0] - p[0]).toFixed(2)),
          p[1],
          p[2],
        ];
        b.cameraStart.pos = mirrorPose(b.cameraStart.pos);
        b.cameraEnd.pos = mirrorPose(b.cameraEnd.pos);
        lineOfActionFlipsFixed++;
      }
    }

    // 4. Retention Structure: pattern interrupt + auto chapter marker every 30-45s
    if (i === 0 || b.startSec - lastInterruptSec >= retentionInterval) {
      b.retentionInterrupt = true;
      b.chapterTitle = b.chapterTitle ?? `Chapter ${chapterIdx}: ${b.title}`;
      chapterIdx++;
      chaptersAssigned++;
      if (i > 0) {
        retentionInterruptsAdded++;
        b.cameraFeelPreset = rng() > 0.5 ? 'whip_pan_blur' : 'crane_rise';
      }
      lastInterruptSec = b.startSec;
    }

    // 5. Long-form pacing guard: detect & fix 20+s stretches with no environment or camera energy change
    const envChanged = i > 0 && beats[i - 1].environment !== b.environment;
    const feelChanged = i > 0 && beats[i - 1].cameraFeelPreset !== b.cameraFeelPreset;
    if (envChanged || feelChanged || b.retentionInterrupt) {
      lastVisualChangeSec = b.startSec;
    } else if (b.endSec - lastVisualChangeSec >= 20.0) {
      b.retentionInterrupt = true;
      b.shotSize = b.shotSize === 'WS' ? 'MCU' : 'WS';
      b.cameraFeelPreset = 'parallax_orbit';
      b.vfx = { ...(b.vfx ?? {}), beatBurst: 'radial_pulse', burstIntensity: 0.4 };
      stasisStretchesFixed++;
      lastVisualChangeSec = b.startSec;
    }
  }

  // 6. Loop-friendly Shorts mode: align final beat exit seamlessly to beat 0 entry
  if (opts.loopFriendlyShorts && beats.length >= 2) {
    const first = beats[0];
    const last = beats[beats.length - 1];
    last.cameraEnd = {
      pos: [...first.cameraStart.pos],
      target: [...first.cameraStart.target],
    };
    last.fovEnd = first.fov;
    last.transitionType = 'match-cut';
    loopBridged = true;
  }

  return {
    timeline: { ...timeline, timeline: beats },
    report: {
      violationsFixed:
        lineOfActionFlipsFixed + consecutiveDuplicatesFixed + stasisStretchesFixed,
      lineOfActionFlipsFixed,
      consecutiveDuplicatesFixed,
      retentionInterruptsAdded,
      stasisStretchesFixed,
      chaptersAssigned,
      hookOptimized,
      loopBridged,
    },
  };
}
