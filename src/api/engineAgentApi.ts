import type {
  ActorPlacement,
  BeatLightingConfig,
  BeatVfxConfig,
  BeatWeatherConfig,
  CameraPose,
  ChannelId,
  DofDebugViewMode,
  EasingName,
  EngineFeatureFlags,
  LearnedFixRule,
  LogicCheckerReport,
  PropPlacement,
  SceneAssetManifest,
  SceneInspectorOverrides,
  StyleMode,
  StyleOverrideState,
  UniversalBeat,
  UniversalTimeline,
} from '../types/story3d';
import type {
  ListSceneAssetsFilter,
  LoadSceneAssetOverrides,
} from '../vault/sceneAssetVault';
import type { QueryLearnedRulesFilter } from '../vault/learnedMemory';
import type { RegisteredGlbAsset } from '../assets/assetLoader';
import type {
  AssembleScriptOptions,
  AssembleScriptResult,
  RawScriptBeatInput,
} from '../compiler/sceneAssembler';
import type {
  AutoDirectCompactReport,
  AutoDirectOptions,
  TimelinePatch,
} from '../engine/autoDirector';
import type { FullQAReport } from '../engine/qaSuite';
import type { AudioSyncResult, VoiceAlignmentManifest } from '../engine/audioSync';
import type { PublishKitBundle } from '../engine/publishKit';
import type {
  CharacterQaSuiteReport,
  CharacterStyleAuditReport,
} from '../engine/characterStyleQa';
import type { StylePlugin } from '../styles/stylePlugin';

export interface EngineAgentStateSnapshot {
  channelId: ChannelId;
  styleMode: StyleMode;
  currentTime: number;
  activeBeatIndex: number;
  activeBeatId: string | null;
  totalDurationSec: number;
  isPlaying: boolean;
  timeline: UniversalTimeline;
  styleOverride: StyleOverrideState;
  lightingState: SceneInspectorOverrides['lighting'];
  weatherState: SceneInspectorOverrides['weather'];
  vfxState: SceneInspectorOverrides['vfx'];
  registeredGlbAssets: RegisteredGlbAsset[];
}

export interface EngineAgentActionResult<T = unknown> {
  ok: boolean;
  message: string;
  data?: T;
}

/**
 * Live Programmatic Studio & Antigravity Automation Contract (`window.EngineAgentAPI`).
 * Every method reads/writes live React + Three.js scene state with isolated Lighting/Weather/VFX slices
 * and deterministic status returns (zero silent no-ops).
 */
export interface EngineAgentAPI {
  getSceneState: () => EngineAgentStateSnapshot;
  loadScriptBeats: (
    beats: UniversalBeat[],
    meta?: Partial<Pick<UniversalTimeline, 'id' | 'title' | 'subtitle' | 'fps' | 'seed' | 'recommendedChannel'>>
  ) => EngineAgentActionResult<{ beatCount: number }>;
  setStyleMode: (styleMode: StyleMode) => EngineAgentActionResult<{ styleMode: StyleMode }>;
  setCameraBeat: (
    beatIndex: number,
    cameraStart: CameraPose,
    cameraEnd: CameraPose,
    opts?: { fov?: number; fovEnd?: number; easing?: EasingName }
  ) => EngineAgentActionResult<{ beatIndex: number }>;
  seekTo: (timeSec: number) => EngineAgentActionResult<{ currentTime: number }>;
  /** Loads a registered procedural chapter (e.g. 'sijilmasa-ch1') into the Look-Dev Ph viewport without rebuilding core architecture. */
  loadChapter: (chapterId: string) => EngineAgentActionResult<{
    chapterId: string;
    durationSec: number;
    sceneIds: string[];
    audioUrl: string;
    keyframes: readonly number[];
    viewport?: string;
  }>;
  /** Deterministically seeks and immediately renders the active Look-Dev Ph frame at `timeSec` (disposing/swapping chapter scenes on cut). */
  setTime: (timeSec: number) => EngineAgentActionResult<{
    currentTime: number;
    chapterId: string | null;
    sceneId: string | null;
    meshCount: number;
    cameraFov: number | null;
    memory: { geometries: number; textures: number } | null;
    viewport?: string;
  }>;
  /** Mutates ONLY the isolated lighting state slice (or beat.lighting if target === 'beat'). */
  setLighting: (
    patch: Partial<BeatLightingConfig>,
    opts?: { target?: 'override' | 'beat'; beatIndex?: number }
  ) => EngineAgentActionResult<{ lighting: Partial<BeatLightingConfig> }>;
  /** Mutates ONLY the isolated weather state slice (or beat.weather if target === 'beat'). */
  setWeather: (
    patch: Partial<BeatWeatherConfig>,
    opts?: { target?: 'override' | 'beat'; beatIndex?: number }
  ) => EngineAgentActionResult<{ weather: Partial<BeatWeatherConfig> }>;
  /** Mutates ONLY the isolated VFX state slice (or beat.vfx if target === 'beat'). */
  setVFX: (
    patch: Partial<BeatVfxConfig>,
    opts?: { target?: 'override' | 'beat'; beatIndex?: number }
  ) => EngineAgentActionResult<{ vfx: Partial<BeatVfxConfig> }>;
  /** Spawns or updates a grounded (y = 0) actor on the active or specified beat. */
  spawnActor: (
    actor: ActorPlacement,
    beatIndex?: number
  ) => EngineAgentActionResult<{ actor: ActorPlacement; beatIndex: number }>;
  /** Spawns or updates a grounded (y = 0) prop on the active or specified beat. */
  spawnProp: (
    prop: PropPlacement,
    beatIndex?: number
  ) => EngineAgentActionResult<{ prop: PropPlacement; beatIndex: number }>;
  /** Sets concise 2–4 word caption chunks on the active or specified beat. */
  setCaption: (
    chunks: string[],
    beatIndex?: number
  ) => EngineAgentActionResult<{ caption: string[]; beatIndex: number }>;
  /** Scene Asset Vault: save current active beat/scene snapshot for reuse across videos. */
  saveSceneAsset: (
    sceneId: string,
    meta?: Partial<{ name: string; description: string; tags: string[]; creativeIntent: string }>
  ) => EngineAgentActionResult<SceneAssetManifest>;
  /** Scene Asset Vault: list verified saved scenes matching optional filters. */
  listSceneAssets: (filters?: ListSceneAssetsFilter) => SceneAssetManifest[];
  /** Scene Asset Vault: load a saved scene into the active beat with optional overrides. */
  loadSceneAsset: (
    sceneId: string,
    overrides?: LoadSceneAssetOverrides & { beatIndex?: number }
  ) => EngineAgentActionResult<SceneAssetManifest>;
  /** Learned Fix Memory: record a verified QC/Antigravity fix rule. */
  recordLearnedRule: (
    rule: Omit<LearnedFixRule, 'ruleId' | 'createdAt'> & { ruleId?: string }
  ) => EngineAgentActionResult<LearnedFixRule>;
  /** Learned Fix Memory: query matching verified rules before generation. */
  queryLearnedRules: (filter?: QueryLearnedRulesFilter) => LearnedFixRule[];
  /** Runs all 5 Master Film Architecture Logic Checker validations live. */
  runLogicChecker: () => LogicCheckerReport;
  /** Registers a real .glb asset URL/ObjectURL in the Asset Loader library. */
  registerGlbAsset: (
    assetId: string,
    url: string,
    kind?: 'actor' | 'prop' | 'environment',
    targetHeight?: number
  ) => EngineAgentActionResult<RegisteredGlbAsset>;
  /** Deterministically compiles a raw script or beat list into grounded 3D modular scenes, checking Vault/GLB/Learned Memory first and auto-vaulting on pass. */
  assembleScript: (
    scriptInput: string | RawScriptBeatInput[],
    options?: AssembleScriptOptions
  ) => EngineAgentActionResult<AssembleScriptResult>;

  // =========================================================================
  // V2 AUTONOMOUS DIRECTOR & TOKEN-MINIMIZING SUPERVISOR API
  // =========================================================================

  /** Runs bounded in-app autonomous solve -> score -> mutate loop (zero LLM calls). Returns compact <400-token report with needsHuman exceptions only. */
  autoDirect: (
    scriptInput: string | RawScriptBeatInput[],
    profile?: ChannelId,
    opts?: AutoDirectOptions
  ) => AutoDirectCompactReport;

  /** Returns compact <500-token project summary so the agent never needs to dump the full timeline JSON. */
  getProjectSummary: () => ReturnType<typeof import('../engine/autoDirector').buildProjectSummary>;

  /** Ranks shots by flatness/quality ascending and returns bottom n shots with exact parameter hints. */
  getWorstShots: (n?: number) => ReturnType<typeof import('../engine/autoDirector').getWorstShotsReport>;

  /** "Why is this shot flat?" diagnostic returning top 3 failing depth/DoF metrics and exact param hints. */
  explainShot: (shotId: string) => ReturnType<typeof import('../engine/autoDirector').explainShotFlatness>;

  /** Applies a compact JSON TimelinePatch (beat patches, lens, lighting, feature flags) and validates schema. */
  applyPatch: (patch: TimelinePatch) => EngineAgentActionResult<{ hash: string; patchedShots: string[]; errors: string[] }>;

  /** Switches active channel profile (e.g. 'shorts_kinetic_v1' or 'longform_cinema_v1'). */
  setProfile: (profileId: ChannelId) => EngineAgentActionResult<{ profileId: ChannelId }>;

  /** Sets deterministic timeline seed. */
  setSeed: (seed: number) => EngineAgentActionResult<{ seed: number }>;

  /** Switches live 3D debug view: 'final' | 'depth' | 'coc' | 'layerMask' | 'parallax'. */
  setDebugView: (mode: DofDebugViewMode) => EngineAgentActionResult<{ debugView: DofDebugViewMode }>;

  /** Toggles v2 feature flags at runtime (e.g. physicalDof, autoFocusTracking, tightNearFarFitting). */
  setFeatureFlags: (flags: Partial<EngineFeatureFlags>) => EngineAgentActionResult<{ featureFlags: Partial<EngineFeatureFlags> }>;

  /** Runs full 9-gate flatness + DoF + QA suite across the active timeline. */
  runQA: () => FullQAReport;

  /** Snaps hard cuts to word-level pauses (>=90% target), applies J/L cuts and emphasis FOV punch-ins. */
  snapAudioCuts: (alignment?: VoiceAlignmentManifest) => Omit<AudioSyncResult, 'timeline' | 'alignment'>;

  /** Builds versioned publish kit (.srt, .vtt, chapters.txt, 3 seeded thumbnail variants, manifest.json). */
  exportPublishKit: (opts?: { rtl?: boolean; reducedFlash?: boolean }) => PublishKitBundle;

  /** One-call render trigger returning preset configuration & QA preflight readiness. */
  renderAll: (preset?: 'draft' | 'fast' | 'balanced' | 'pro') => EngineAgentActionResult<{
    preset: string;
    timelineHash: string;
    qaPassed: boolean;
    overallScore: number;
    shotCount: number;
  }>;

  // =========================================================================
  // STYLE PLUG-IN REGISTRY & CHARACTER STYLE LINEUP API (STAGE 1)
  // =========================================================================

  /** Lists all enabled style plug-ins (11 legacy + v2 profiles + rain_noir_iso). */
  listStyles: () => Array<{
    id: string;
    label: string;
    version: string;
    characterStyleVersion: string;
    projection: 'ortho' | 'perspective';
    enabled: boolean;
  }>;

  /**
   * Switches active style plug-in by channelId or styleMode, persisting styleId/styleVersion
   * on the timeline while keeping script, beats, and captions intact.
   */
  setStyle: (styleId: string) => EngineAgentActionResult<{
    styleId: string;
    styleVersion: string;
    characterStyleVersion: string;
    projection: StylePlugin['projection'];
  }>;

  /** Renders one CharacterSpec across all 12 styles side-by-side and returns composite PNG DataURL + metadata. */
  renderCharacterLineup: (specId?: string) => {
    specId: string;
    width: number;
    height: number;
    dataUrl: string | null;
    cards: Array<{
      styleId: string;
      label: string;
      geometryBuilder: string;
      shadingModel: string;
      headRatio: number;
      swatches: string[];
    }>;
  };

  /** Audits every live actor mesh in the 3D stage for styleId match, material type, palette role & geometry hash. */
  getCharacterStyleAudit: () => CharacterStyleAuditReport;

  /** Compact (<400 token) style & character QA report for agent supervision. */
  getStyleReport: () => {
    activeStyleId: string;
    styleVersion: string;
    characterStyleVersion: string;
    projection: 'ortho' | 'perspective';
    characterQaPassed: boolean;
    gates: CharacterQaSuiteReport['gates'];
    closestPair: CharacterQaSuiteReport['closestPair'];
    liveActorAudit: {
      totalActors: number;
      totalMeshes: number;
      mismatchedMeshes: number;
      matchRatio: number;
    };
  };
}

declare global {
  interface Window {
    EngineAgentAPI?: EngineAgentAPI;
  }
}

export function mountEngineAgentAPI(api: EngineAgentAPI): () => void {
  if (typeof window !== 'undefined') {
    window.EngineAgentAPI = api;
  }
  return () => {
    if (typeof window !== 'undefined' && window.EngineAgentAPI === api) {
      delete window.EngineAgentAPI;
    }
  };
}
