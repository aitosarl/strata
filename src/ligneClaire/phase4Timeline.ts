import * as THREE from 'three';
import type { ChapterSetId } from './chapterSets3d';
import type { LigneClaire2DFxState } from './procedural2dFxSprites';
import {
  evaluateAudioEnvelopeAtFrame,
  evaluateCubicBezier,
  mulberry32,
  solveDualAspectFraming,
  type AspectFormat,
  type AudioDrivenEnvelopeJson,
  type AudioDrivenFrameSample,
  type DualAspectFramingSolution,
} from './cinemaFramingRig';

export const PHASE4_FPS = 24;
export const PHASE4_DURATION_SEC = 15.0;
export const PHASE4_TOTAL_FRAMES = PHASE4_FPS * PHASE4_DURATION_SEC; // 360 frames

export interface Phase4ShotSpec {
  id: 'shot1_rome' | 'shot2_aachen' | 'shot3_baghdad' | 'shot4_study';
  label: string;
  chapterId: ChapterSetId;
  startFrame: number;
  endFrame: number;
  startPos: [number, number, number];
  endPos: [number, number, number];
  arcLiftY: number;
  startTarget: [number, number, number];
  endTarget: [number, number, number];
  startFov: number;
  endFov: number;
  /** Dual-Spline Cinema Camera: CatmullRomCurve3 control points for camera.position. */
  positionWaypoints: Array<[number, number, number]>;
  /** Dual-Spline Cinema Camera: separate CatmullRomCurve3 control points for camera.lookAt. */
  lookAtWaypoints: Array<[number, number, number]>;
  /** Cubic-bezier speed ramp `[x1, y1, x2, y2]` controlling camera inertia along splines. */
  speedRamp: [number, number, number, number];
  /** Anchor-based framing target for automatic 16:9 <-> 9:16 dolly reframing. */
  subjectTarget: [number, number, number];
  /** Subject bounding sphere radius (m) kept inside safe zones in 9:16 with vFOV <= 52°. */
  subjectRadius: number;
  /** Maximum extra pullback distance (m) permitted for 9:16 dolly solver inside this set. */
  maxPortraitDollyM: number;
  /** Flags shots eligible for vertical Shorts extraction (`--format short --clip <clipId>`). */
  shortClip: boolean;
  /** Stable clip identifier for Shorts CLI extraction (e.g. `ch4_dinar`). */
  clipId: string;
  /** World-space grounded anchor for this chapter's Pass B `@sparkjsdev/spark` SplatMesh relic. */
  splatAnchor: [number, number, number];
  splatScale: number;
  baseRain: number;
  baseSmoke: number;
  smokeOrigin: [number, number, number];
  sparkOrigin: [number, number, number];
  /** Deterministic contact-timed frame numbers within this shot that fire impact sparks + micro camera punch. */
  impactFrames: number[];
  /** Arabic VO cue text aligned to this shot (ready for Phase 5 Playwright + FFmpeg muxing). */
  voCueArabic: string;
  voCueEnglish: string;
  sfxTag: string;
}

export interface Phase4CueEvent {
  frame: number;
  timeSec: number;
  shotId: Phase4ShotSpec['id'];
  kind: 'camera_cut' | 'impact_spark' | 'vo_cue';
  label: string;
  sfxTag: string;
}

export interface Phase4FrameEvaluation {
  frame: number;
  timeSec: number;
  shot: Phase4ShotSpec;
  shotIndex: number;
  shotProgress: number;
  easedProgress: number;
  isCutFrame: boolean;
  cameraPos: [number, number, number];
  cameraTarget: [number, number, number];
  cameraFov: number;
  prevCameraPos: [number, number, number];
  prevCameraTarget: [number, number, number];
  prevCameraFov: number;
  framing: DualAspectFramingSolution;
  audioSample: AudioDrivenFrameSample | null;
  fxState: LigneClaire2DFxState;
  activeImpactStrength: number;
}

export const PHASE4_SHOTS: Phase4ShotSpec[] = [
  {
    id: 'shot1_rome',
    label: '01 · Rome 1582 Piazza',
    chapterId: 'rome_1582_piazza',
    startFrame: 0,
    endFrame: 89,
    startPos: [6.4, 3.25, 6.6],
    endPos: [2.85, 2.05, 3.45],
    arcLiftY: 0.45,
    startTarget: [-0.3, 2.05, -0.8],
    endTarget: [0.45, 1.45, 0.25],
    startFov: 44,
    endFov: 36,
    positionWaypoints: [
      [6.4, 3.25, 6.6],
      [5.15, 3.48, 5.4],
      [3.95, 2.72, 4.35],
      [2.85, 2.05, 3.45],
    ],
    lookAtWaypoints: [
      [-0.3, 2.05, -0.8],
      [-0.08, 1.88, -0.42],
      [0.24, 1.62, -0.04],
      [0.45, 1.45, 0.25],
    ],
    speedRamp: [0.22, 0.05, 0.25, 1.0],
    subjectTarget: [0.55, 1.35, 0.35],
    subjectRadius: 1.55,
    maxPortraitDollyM: 4.4,
    shortClip: true,
    clipId: 'ch1_rome_calendar',
    splatAnchor: [-0.15, 0.24, 1.12],
    splatScale: 0.92,
    baseRain: 0.28,
    baseSmoke: 0.78,
    smokeOrigin: [2.25, 1.05, -1.55],
    sparkOrigin: [1.15, 1.18, 0.85],
    impactFrames: [36, 72],
    voCueArabic: 'في روما عام ١٥٨٢، حُذفت عشرة أيام من التقويم بضربة قلم...',
    voCueEnglish: 'In Rome 1582, ten days vanished from the calendar at a stroke...',
    sfxTag: 'piazza_bell_rain_tap',
  },
  {
    id: 'shot2_aachen',
    label: '02 · Aachen Palatine Dome',
    chapterId: 'aachen_cutaway',
    startFrame: 90,
    endFrame: 179,
    startPos: [5.8, 2.25, 6.8],
    endPos: [2.45, 3.1, 3.85],
    arcLiftY: 0.35,
    startTarget: [-0.25, 1.55, -1.2],
    endTarget: [-0.45, 5.15, -1.35],
    startFov: 46,
    endFov: 42,
    positionWaypoints: [
      [5.8, 2.25, 6.8],
      [4.75, 2.68, 5.7],
      [3.55, 3.05, 4.75],
      [2.45, 3.1, 3.85],
    ],
    lookAtWaypoints: [
      [-0.25, 1.55, -1.2],
      [-0.3, 2.42, -1.25],
      [-0.38, 3.85, -1.3],
      [-0.45, 5.15, -1.35],
    ],
    speedRamp: [0.35, 0.0, 0.2, 1.0],
    subjectTarget: [-0.35, 2.65, -0.95],
    subjectRadius: 1.85,
    maxPortraitDollyM: 4.8,
    shortClip: false,
    clipId: 'ch2_aachen_dome',
    splatAnchor: [0.42, 0.0, -0.25],
    splatScale: 0.88,
    baseRain: 0.0,
    baseSmoke: 0.85,
    smokeOrigin: [0.35, 1.38, 0.18],
    sparkOrigin: [-1.45, 1.15, 0.45],
    impactFrames: [126, 162],
    voCueArabic: 'تحت قبة آخن المثمّنة، أضاءت الشمس حجر الإمبراطورية...',
    voCueEnglish: 'Beneath Aachen’s octagonal dome, clerestory shafts carved the stone...',
    sfxTag: 'cathedral_censer_echo',
  },
  {
    id: 'shot3_baghdad',
    label: '03 · Baghdad Observatory',
    chapterId: 'baghdad_observatory',
    startFrame: 180,
    endFrame: 269,
    startPos: [5.9, 3.15, 5.4],
    endPos: [1.75, 2.45, 3.25],
    arcLiftY: 0.38,
    startTarget: [-0.35, 2.1, -0.65],
    endTarget: [-0.35, 2.35, -0.55],
    startFov: 42,
    endFov: 33,
    positionWaypoints: [
      [5.9, 3.15, 5.4],
      [4.55, 3.35, 4.75],
      [3.05, 2.88, 3.92],
      [1.75, 2.45, 3.25],
    ],
    lookAtWaypoints: [
      [-0.35, 2.1, -0.65],
      [-0.32, 2.18, -0.62],
      [-0.34, 2.28, -0.58],
      [-0.35, 2.35, -0.55],
    ],
    speedRamp: [0.18, 0.02, 0.22, 1.0],
    subjectTarget: [-0.25, 1.95, -0.45],
    subjectRadius: 1.5,
    maxPortraitDollyM: 4.5,
    shortClip: true,
    clipId: 'ch3_baghdad_astrolabe',
    splatAnchor: [0.95, 0.0, 0.62],
    splatScale: 0.9,
    baseRain: 0.62,
    baseSmoke: 0.72,
    smokeOrigin: [2.05, 1.2, -1.45],
    sparkOrigin: [-0.35, 2.52, -0.55],
    impactFrames: [212, 248],
    voCueArabic: 'وفي بيت الحكمة ببغداد، دار الإسطرلاب النحاسي نحو النجوم...',
    voCueEnglish: 'At Baghdad’s House of Wisdom, the brass astrolabe tracked the heavens...',
    sfxTag: 'astrolabe_brass_chime_rain',
  },
  {
    id: 'shot4_study',
    label: '04 · Scholar Study Finale',
    chapterId: 'study_room',
    startFrame: 270,
    endFrame: 360,
    startPos: [4.25, 2.45, 3.95],
    endPos: [1.85, 1.62, 1.95],
    arcLiftY: 0.22,
    startTarget: [-0.4, 1.38, -0.45],
    endTarget: [-0.25, 1.22, -0.82],
    startFov: 42,
    endFov: 34,
    positionWaypoints: [
      [4.25, 2.45, 3.95],
      [3.52, 2.28, 3.35],
      [2.62, 1.92, 2.58],
      [1.85, 1.62, 1.95],
    ],
    lookAtWaypoints: [
      [-0.4, 1.38, -0.45],
      [-0.35, 1.34, -0.58],
      [-0.28, 1.28, -0.71],
      [-0.25, 1.22, -0.82],
    ],
    speedRamp: [0.26, 0.04, 0.28, 1.0],
    subjectTarget: [-0.25, 1.28, -0.62],
    subjectRadius: 1.25,
    maxPortraitDollyM: 2.35,
    shortClip: true,
    clipId: 'ch4_dinar',
    splatAnchor: [0.35, 0.915, -0.22],
    splatScale: 0.52,
    baseRain: 0.18,
    baseSmoke: 0.65,
    smokeOrigin: [-2.32, 0.75, 1.15],
    sparkOrigin: [-0.22, 1.04, -0.65],
    impactFrames: [306, 342],
    voCueArabic: 'هكذا اجتمعت العصور الثلاثة على مكتبٍ واحد تحت شعاع الشمس.',
    voCueEnglish: 'Thus three eras converged upon one sunlit scholar’s desk.',
    sfxTag: 'desk_tap_quill_scratch',
  },
];

export const PHASE4_SHORT_CLIPS = PHASE4_SHOTS.filter((s) => s.shortClip).map((s) => ({
  clipId: s.clipId,
  shotId: s.id,
  label: s.label,
  chapterId: s.chapterId,
  startFrame: s.startFrame,
  endFrame: s.endFrame,
  durationSec: Number(((s.endFrame - s.startFrame + 1) / PHASE4_FPS).toFixed(2)),
}));

export function getShortClipFrameRange(
  clipId: string
): { shot: Phase4ShotSpec; startFrame: number; endFrame: number } | null {
  const match = PHASE4_SHOTS.find((s) => s.clipId === clipId || s.id === clipId);
  if (!match) return null;
  return {
    shot: match,
    startFrame: match.startFrame,
    endFrame: match.endFrame,
  };
}

/** Pre-built dual CatmullRomCurve3 spline cache per shot (zero per-frame allocations). */
interface ShotSplinePair {
  posCurve: THREE.CatmullRomCurve3;
  lookAtCurve: THREE.CatmullRomCurve3;
}

const SHOT_SPLINES = new Map<Phase4ShotSpec['id'], ShotSplinePair>();
for (const shot of PHASE4_SHOTS) {
  SHOT_SPLINES.set(shot.id, {
    posCurve: new THREE.CatmullRomCurve3(
      shot.positionWaypoints.map((p) => new THREE.Vector3(p[0], p[1], p[2])),
      false,
      'centripetal',
      0.5
    ),
    lookAtCurve: new THREE.CatmullRomCurve3(
      shot.lookAtWaypoints.map((p) => new THREE.Vector3(p[0], p[1], p[2])),
      false,
      'centripetal',
      0.5
    ),
  });
}

const _tmpSplinePos = new THREE.Vector3();
const _tmpSplineLook = new THREE.Vector3();

/** Returns the next chapter in timeline sequence for sliding-window `[current, next]` VRAM retention. */
export function getNextChapterInTimeline(currentChapterId: ChapterSetId): ChapterSetId | null {
  const idx = PHASE4_SHOTS.findIndex((s) => s.chapterId === currentChapterId);
  if (idx < 0) return PHASE4_SHOTS[0]?.chapterId ?? null;
  const next = PHASE4_SHOTS[idx + 1];
  return next ? next.chapterId : null;
}

/** Flat chronological list of Phase 4 timeline beat cues for scrubber markers & Phase 5 export. */
export const PHASE4_TIMELINE_CUES: Phase4CueEvent[] = (() => {
  const cues: Phase4CueEvent[] = [];
  for (const shot of PHASE4_SHOTS) {
    cues.push({
      frame: shot.startFrame,
      timeSec: Number((shot.startFrame / PHASE4_FPS).toFixed(3)),
      shotId: shot.id,
      kind: 'camera_cut',
      label: shot.label,
      sfxTag: shot.sfxTag,
    });
    for (const impF of shot.impactFrames) {
      cues.push({
        frame: impF,
        timeSec: Number((impF / PHASE4_FPS).toFixed(3)),
        shotId: shot.id,
        kind: 'impact_spark',
        label: `Impact Sparks (F${impF})`,
        sfxTag: 'wood_brass_impact_spark',
      });
    }
  }
  return cues.sort((a, b) => a.frame - b.frame);
})();

function evaluateShotCameraPose(
  shot: Phase4ShotSpec,
  frame: number,
  aspectMode: AspectFormat,
  audioSample: AudioDrivenFrameSample | null
): {
  pos: [number, number, number];
  target: [number, number, number];
  fov: number;
  framing: DualAspectFramingSolution;
  easedProgress: number;
  impactStrength: number;
  sparkAge: number;
} {
  const span = Math.max(1, shot.endFrame - shot.startFrame);
  const rawU = Math.max(0, Math.min(1, (frame - shot.startFrame) / span));
  const easedProgress = evaluateCubicBezier(rawU, shot.speedRamp);

  // Evaluate nearest active contact-timed impact beat (duration = 14 frames @ 24fps)
  let impactStrength = 0;
  let sparkAge = 0;
  const sparkWindow = 14;
  for (const impF of shot.impactFrames) {
    const df = frame - impF;
    if (df >= 0 && df <= sparkWindow) {
      const age = df / sparkWindow;
      const env = Math.pow(1 - age, 1.6);
      if (env > impactStrength) {
        impactStrength = env;
        sparkAge = age;
      }
    }
  }

  // Deterministic frame-seeded micro camera punch on contact-impact OR Arabic VO speech onsets
  const voPunch = audioSample?.microPunch ?? 0;
  const totalPunch = Math.min(1, impactStrength + voPunch * 0.35);
  let shakeX = 0;
  let shakeY = 0;
  if (totalPunch > 0.01) {
    const rng = mulberry32((0x9e3779b9 ^ Math.imul(frame + 17, 1664525)) >>> 0);
    shakeX = (rng() - 0.5) * 0.075 * totalPunch;
    shakeY = (rng() - 0.5) * 0.062 * totalPunch;
  }

  // Dual-Spline CatmullRomCurve3 evaluation (separate position and lookAt curves)
  const splines = SHOT_SPLINES.get(shot.id);
  if (splines) {
    splines.posCurve.getPoint(easedProgress, _tmpSplinePos);
    splines.lookAtCurve.getPoint(easedProgress, _tmpSplineLook);
  } else {
    _tmpSplinePos.set(
      THREE.MathUtils.lerp(shot.startPos[0], shot.endPos[0], easedProgress),
      THREE.MathUtils.lerp(shot.startPos[1], shot.endPos[1], easedProgress) +
        Math.sin(easedProgress * Math.PI) * shot.arcLiftY,
      THREE.MathUtils.lerp(shot.startPos[2], shot.endPos[2], easedProgress)
    );
    _tmpSplineLook.set(
      THREE.MathUtils.lerp(shot.startTarget[0], shot.endTarget[0], easedProgress),
      THREE.MathUtils.lerp(shot.startTarget[1], shot.endTarget[1], easedProgress),
      THREE.MathUtils.lerp(shot.startTarget[2], shot.endTarget[2], easedProgress)
    );
  }

  const basePos: [number, number, number] = [
    _tmpSplinePos.x + shakeX,
    _tmpSplinePos.y + shakeY,
    _tmpSplinePos.z,
  ];
  const baseTarget: [number, number, number] = [
    _tmpSplineLook.x,
    _tmpSplineLook.y,
    _tmpSplineLook.z,
  ];
  const baseFov = THREE.MathUtils.lerp(shot.startFov, shot.endFov, easedProgress);

  // Dual-Aspect Anchor Framing Rig (in 9:16: clamps vFOV <= 52° & dollys around subjectTarget)
  const framing = solveDualAspectFraming({
    basePos,
    baseTarget,
    baseVFovDeg: baseFov,
    subjectTarget: shot.subjectTarget,
    subjectRadius: shot.subjectRadius,
    aspectMode,
    maxExtraDollyM: shot.maxPortraitDollyM,
  });

  return {
    pos: framing.pos,
    target: framing.target,
    fov: framing.vFovDeg,
    framing,
    easedProgress,
    impactStrength,
    sparkAge,
  };
}

export interface EvaluatePhase4Options {
  aspectMode?: AspectFormat;
  audioEnvelope?: AudioDrivenEnvelopeJson | null;
}

/**
 * Pure deterministic evaluator for any frame [0..360] of the Phase 4 15s 24fps sequence.
 * Uses dual CatmullRomCurve3 splines with cubic-bezier speed ramps, clamped <=52° vFOV
 * 9:16 dolly reframing, optional Arabic VO audio envelopes, and cut-safe velocity history.
 */
export function evaluatePhase4Frame(
  frameInput: number,
  options?: EvaluatePhase4Options
): Phase4FrameEvaluation {
  const aspectMode: AspectFormat = options?.aspectMode ?? '16:9';
  const audioEnvelope = options?.audioEnvelope ?? null;
  const frame = Math.max(0, Math.min(PHASE4_TOTAL_FRAMES, Math.round(frameInput)));
  let shotIndex = PHASE4_SHOTS.findIndex((s) => frame >= s.startFrame && frame <= s.endFrame);
  if (shotIndex < 0) shotIndex = PHASE4_SHOTS.length - 1;
  const shot = PHASE4_SHOTS[shotIndex];
  const isCutFrame = frame === shot.startFrame;
  const prevFrame = isCutFrame ? frame : Math.max(shot.startFrame, frame - 1);

  const currAudio = evaluateAudioEnvelopeAtFrame(audioEnvelope, frame);
  const prevAudio = evaluateAudioEnvelopeAtFrame(audioEnvelope, prevFrame);

  const curr = evaluateShotCameraPose(shot, frame, aspectMode, currAudio);
  const prev = evaluateShotCameraPose(shot, prevFrame, aspectMode, prevAudio);

  const span = Math.max(1, shot.endFrame - shot.startFrame);
  const shotProgress = Math.max(0, Math.min(1, (frame - shot.startFrame) / span));

  const fxState: LigneClaire2DFxState = {
    rainIntensity: shot.baseRain,
    smokeIntensity: shot.baseSmoke,
    sparkBurst: curr.impactStrength,
    sparkAge: curr.sparkAge,
    smokeOrigin: shot.smokeOrigin,
    sparkOrigin: shot.sparkOrigin,
  };

  return {
    frame,
    timeSec: frame / PHASE4_FPS,
    shot,
    shotIndex,
    shotProgress,
    easedProgress: curr.easedProgress,
    isCutFrame,
    cameraPos: curr.pos,
    cameraTarget: curr.target,
    cameraFov: curr.fov,
    prevCameraPos: prev.pos,
    prevCameraTarget: prev.target,
    prevCameraFov: prev.fov,
    framing: curr.framing,
    audioSample: currAudio,
    fxState,
    activeImpactStrength: curr.impactStrength,
  };
}
