import type * as THREE from 'three';
import type { FilmLookConfig } from './volumetrics/types';
export type { FilmLookConfig } from './volumetrics/types';

// ============================================================================
// LONG-FORM DOCUMENTARY FILM ENGINE — CANONICAL TYPES & PURE DETERMINISTIC PRNG
// Pure function of (T, shotId, seed). ZERO Math.random() / Date.now() / performance.now().
// ============================================================================

export type FilmSetId =
  | 'set_a_desk'
  | 'set_b_pad_moon'
  | 'set_c_control_server'
  | 'set_d_chamber_hallway'
  | 'set_e_world_street'
  | 'set_f_deep_orbit'
  | 'set_g_volumetric_test';

export type FilmEra = '1969' | '1979' | '1986' | '1991' | '2010' | '2026';

export type FilmBlindsState = 'predawn' | 'dawn' | 'day' | 'golden' | 'night_rain';

export type FilmBadgeKind =
  | 'NONE'
  | 'FICTION'
  | 'CHEAT I'
  | 'CHEAT II'
  | 'CHEAT III'
  | 'OUR WORLD';

export type FilmTransitionKind = 'hard' | 'dissolve' | 'dip' | 'wipe' | 'split';

export type FilmRenderMode = 'scene3d' | 'screen2d' | 'split' | 'photo_wall';

export type FilmDebugMode = 'final' | 'albedoOnly' | 'depth' | 'coc';

export type FilmAudioBus = 'ambience' | 'foley' | 'sfx' | 'music' | 'vo';

export type FilmAudioFilter = 'none' | 'muffled_door' | 'dry_mic';

export interface FilmCameraSpec {
  posStart: [number, number, number];
  posEnd: [number, number, number];
  targetStart: [number, number, number];
  targetEnd: [number, number, number];
  fovStart?: number;
  fovEnd?: number;
  rollDegStart?: number;
  rollDegEnd?: number;
  easing?: 'linear' | 'easeInOut' | 'easeOut' | 'easeIn' | 'hold';
  /** Physical DoF focus distance in meters (optional override; defaults to camera->target dist). */
  focusDistanceM?: number;
  /** Physical lens f-stop (default 4.0). Higher = sharper background, lower = shallower bokeh. */
  fStop?: number;
  /** Focal length in mm (default 42mm documentary cinema prime). */
  focalLengthMm?: number;
  /** Subtle deterministic handheld/breathing micro-sway amplitude in meters. */
  breatheAmp?: number;
}

export interface FilmScreenSpec {
  kind:
    | 'world_map'
    | 'moon_map'
    | 'mars_map'
    | 'terminal_ledger'
    | 'stamp_quad'
    | 'calendar_flip'
    | 'crt_boot'
    | 'radar_telemetry';
  title?: string;
  subtitle?: string;
  yearLabel?: string;
  /** Active map pins or highlighted sites (e.g. 'baikonur', 'cape', 'moscow', 'aachen', 'zvezda'). */
  pins?: Array<{
    id: string;
    label: string;
    x: number; // normalized 0..1
    y: number; // normalized 0..1
    color?: 'red' | 'amber' | 'teal';
    pulse?: boolean;
  }>;
  /** Animated snapping thread routes between normalized points. */
  threads?: Array<{
    from: [number, number];
    to: [number, number];
    color?: 'red' | 'amber' | 'teal';
    snapAt?: number; // normalized local time 0..1
  }>;
  /** Terminal / ledger lines revealed deterministically via typewriter progression. */
  lines?: string[];
  /** Stamp overlays revealed sequentially (e.g. ['FAILED', 'CANCELLED', 'ARCHIVED 1991']). */
  stamps?: Array<{
    text: string;
    x: number;
    y: number;
    atProgress: number; // 0..1
    angleDeg?: number;
    color?: 'red' | 'amber';
  }>;
  /** Phosphor tint mode for CRT/terminal displays. */
  phosphor?: 'amber' | 'green' | 'teal';
  /** Radiation cloud overlay intensity (0..1) for Chernobyl/map beats. */
  radiationOverlay?: number;
  /** Optional scanline intensity (0..1). */
  scanlines?: number;
}

export interface FilmSetParams {
  era?: FilmEra;
  variant?: string;
  lampOn?: boolean;
  lampIntensity?: number;
  blindsState?: FilmBlindsState;
  monitorType?: 'crt' | 'slim' | 'off';
  wallPhotoCount?: number;
  /** Card flip states for Cards I, II, III on the desk (0 = face-down, 1 = face-up). */
  cardsFlipped?: [number, number, number];
  /** Optional hero props enabled in the set (e.g., 'moon_rock_case', 'second_phone', 'dosimeter', 'child_drawing', 'tea_glass'). */
  props?: string[];
  /** Clock hour/minute for Set A desk clock (default 3:00). */
  clockHour?: number;
  clockMinute?: number;
  /** Optional GLB hero asset overrides keyed by slot name (e.g. { n1_engine: 'n1_engine.glb' }). */
  glbAssets?: Record<string, string>;
  /** Custom hero prop accent color or state progress (0..1). */
  progressOverride?: number;
  /** Atmospheric haze density (0..1; automatically forced 0 in set_f_deep_orbit). */
  haze?: number;
  /** Lighting state for dual-lighting sets like Set D hallway ('rain_night' | 'sun_morning'). */
  lightingState?: 'rain_night' | 'sun_morning' | 'predawn' | 'red_alert' | 'cold_sodium';
  /** Photo-border pullback caption or card title when rendering a desk photo pullback beat. */
  pullbackCaption?: string;
}

export interface FilmSplitSideSpec {
  setId?: FilmSetId;
  setParams?: FilmSetParams;
  camera?: FilmCameraSpec;
  screenSpec?: FilmScreenSpec;
  renderMode?: 'scene3d' | 'screen2d';
  label?: string;
}

export interface FilmSplitSpec {
  left: FilmSplitSideSpec;
  right: FilmSplitSideSpec;
  /** Normalized seam X position (default 0.5). */
  seamX?: number;
  /** Seam pillar width in pixels (default 8px archival matte pillar). */
  pillarWidthPx?: number;
}

export interface FilmPhotoWallSpec {
  /** Accelerating blackout cadence (e.g. 0.45s -> 0.25s). */
  startIntervalSec: number;
  endIntervalSec: number;
  blackoutFraction: number;
  titles: string[];
}

export interface FilmTransitionSpec {
  kind: FilmTransitionKind;
  /** Transition duration in frames (default 4 frames for dissolve, 6 for dip). */
  durationFrames?: number;
}

export interface FilmBadgeSpec {
  kind: FilmBadgeKind;
  sublabel?: string;
  corner?: 'top-left' | 'top-right';
}

export interface FilmShotSpec {
  shotId: string;
  title: string;
  t0: number;
  t1: number;
  /** If true, sync-vo.mjs can stretch/compress this shot's tail to align VO cues deterministically. */
  absorbSlack?: boolean;
  /** If true, QA motion gate exempts this shot from still-frame failures (e.g. 5.06, 7.09). */
  allowFreeze?: boolean;
  renderMode: FilmRenderMode;
  setId: FilmSetId;
  setParams?: FilmSetParams;
  camera: FilmCameraSpec;
  screenSpec?: FilmScreenSpec;
  splitSpec?: FilmSplitSpec;
  photoWallSpec?: FilmPhotoWallSpec;
  badge?: FilmBadgeSpec;
  transitionIn?: FilmTransitionSpec;
  /** Optional Python/FFmpeg depth post-processing hook tag. */
  depthPost?: boolean;
  /** Voiceover cue IDs anchored to this shot (e.g. ['V0.01']). */
  voCueIds?: string[];
  /** Optional photo-border pullback source shot ID (captures end-frame onto desk card). */
  pullbackFromShotId?: string;
  /** Per-shot deterministic seed offset. */
  seedOffset?: number;
  /** Grade tint bias override (-1 cool teal .. +1 warm tungsten). */
  gradeWarmth?: number;
  /** Optional strata-native volumetric / atmospheric look flags (ALL OFF by default). */
  look?: FilmLookConfig;
}

export interface FilmAudioCueSpec {
  cueId: string;
  bus: FilmAudioBus;
  /** Optional relative audio file stem path (defaults to sfx_library/<cueId>.wav or vo/<seg>.wav). */
  file?: string;
  tStart: number;
  tEnd: number;
  gainDb: number;
  fadeIn?: number;
  fadeOut?: number;
  /** Pre-lap seconds for J-cuts (starts audio before visual cut). */
  jCutPre?: number;
  /** Post-lap seconds for L-cuts. */
  lCutPost?: number;
  /** Stereo pan: -1.0 hard left, 0.0 center, +1.0 hard right. */
  pan?: number;
  filter?: FilmAudioFilter;
  /** When true on a cue window, hard-mutes all non-room-tone buses during [tStart, tEnd]. */
  silenceKill?: boolean;
}

export interface FilmVoCueSpec {
  cueId: string;
  text: string;
  shotId: string;
  targetStart: number;
  targetEnd: number;
}

export interface FilmSegmentSpec {
  version: 1;
  filmId: string;
  filmTitle: string;
  segmentId: string;
  segmentTitle: string;
  fps: number;
  width: number;
  height: number;
  seed: number;
  durationSec: number;
  /** Optional relative path to real VO WAV (zero-code drop-in override). */
  voAudioPath?: string;
  /** Optional relative path to standard word alignment JSON (zero-code drop-in override). */
  voAlignPath?: string;
  voCues?: FilmVoCueSpec[];
  shots: FilmShotSpec[];
  audioCues: FilmAudioCueSpec[];
  /** Optional segment-wide default look flags (ALL OFF by default). */
  look?: FilmLookConfig;
}

export interface FilmWordAlignment {
  word: string;
  start: number;
  end: number;
  cueId?: string;
}

export type FilmTextureResolution = 1024 | 2048 | 4096;

export interface FilmStageInitOptions {
  width: number;
  height: number;
  aspect?: number;
  seed?: number;
  debugMode?: FilmDebugMode;
  pixelRatio?: number;
  /** Procedural PBR texture resolution tier: 4096 in --master mode, 1024 in --draft/--inspect. */
  textureResolution?: FilmTextureResolution;
  /** Optional project base URL for loading real GLB hero models (e.g. '/project/empire/assets/glb/'). */
  glbBaseUrl?: string;
}

export interface FilmStageContext {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  seed: number;
  isSoftwareGl: boolean;
  /** Active procedural PBR texture resolution tier (4096 master, 1024 draft/inspect). */
  textureResolution: FilmTextureResolution;
  glbBaseUrl: string;
  /** Live deterministic 2D screen canvas texture updated before each 3D render pass. */
  screenTexture: THREE.CanvasTexture;
  /** Optional captured end-frame texture used for photo-border pullback cards. */
  pullbackTexture: THREE.Texture | null;
}

export interface FilmSetInstance {
  id: FilmSetId;
  root: THREE.Group;
  /** Strict environmentIntensity cap per Guardrail 2 (0.08–0.15 dark interiors, 0.0 Deep Orbit). */
  environmentIntensity: number;
  backgroundHex: number;
  fogColorHex: number | null;
  fogDensity: number;
  update: (localT: number, globalT: number, shot: FilmShotSpec) => void;
  dispose: () => void;
}

export interface FilmSetBuilder {
  id: FilmSetId;
  label: string;
  defaultEnvIntensity: number;
  build: (params: FilmSetParams, ctx: FilmStageContext) => Promise<FilmSetInstance>;
}

export interface FilmMemoryStats {
  geometries: number;
  textures: number;
  drawCalls: number;
  triangles: number;
  activeSetId: FilmSetId | null;
  setSwitches: number;
  environmentIntensity: number;
}

export interface FilmFrameReport {
  T: number;
  localT: number;
  shotId: string;
  setId: FilmSetId;
  renderMode: FilmRenderMode;
  badge: FilmBadgeKind;
  width: number;
  height: number;
  debugMode: FilmDebugMode;
  environmentIntensity: number;
  cameraPos: [number, number, number];
  cameraTarget: [number, number, number];
  fovDeg: number;
  memory: FilmMemoryStats;
}

export interface WindowFilmAPI {
  init: (opts: FilmStageInitOptions) => Promise<{ width: number; height: number; isSoftwareGl: boolean }>;
  renderAt: (T: number, shotSpec: FilmShotSpec) => Promise<FilmFrameReport>;
  capturePullbackFrom: (T: number, shotSpec: FilmShotSpec) => Promise<void>;
  setDebugMode: (mode: FilmDebugMode) => void;
  getMemoryStats: () => FilmMemoryStats;
  dispose: () => void;
}

declare global {
  interface Window {
    __FILM__?: WindowFilmAPI;
  }
}

// ============================================================================
// PURE DETERMINISTIC MATH & SEEDED PRNG HELPERS (ZERO Math.random())
// ============================================================================

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashString32(str: string, seed = 2166136261): number {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

export function frameSeedHash(T: number, shotId: string, baseSeed: number): number {
  const quantT = Math.round(T * 1000);
  const hShot = hashString32(shotId, baseSeed);
  return (hShot ^ Math.imul(quantT + 1, 2654435761)) >>> 0;
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / Math.max(1e-6, edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function evalCameraEase(
  u: number,
  easing: FilmCameraSpec['easing'] = 'easeInOut'
): number {
  const t = clamp(u, 0, 1);
  switch (easing) {
    case 'linear':
      return t;
    case 'hold':
      return 0;
    case 'easeIn':
      return t * t * t;
    case 'easeOut': {
      const inv = 1 - t;
      return 1 - inv * inv * inv;
    }
    case 'easeInOut':
    default:
      return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }
}

/** Documentary color grade anchor hex palette (Standing Visual Craft Rule #3). */
export const FILM_PALETTE_ANCHORS = {
  obsidianShadow: '#071109',
  deepTeal: '#002F35',
  slateTeal: '#225B62',
  oliveDrab: '#383E30',
  agedWalnut: '#784319',
  tungstenAmber: '#F2A700',
  saturatedRed: '#D92B2B',
} as const;
