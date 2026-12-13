import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  DEFAULT_LIGNE_CLAIRE_CONFIG,
  createLigneClaireCelMaterial,
  syncLigneClaireCelUniforms,
  type LigneClaireLookDevConfig,
} from './ligneClaireCelShader';
import {
  createProceduralGouacheTextureSet,
  type ProceduralGouacheTextureSet,
} from './proceduralGouacheTextures';
import { buildWindowGodRayCones, type GodRaySystem } from './godRayCones';
import { LigneClaireComposer } from './ligneClaireComposer';
import {
  buildLigneClairePuppetRig,
  PUPPET_FPS,
  resolvePuppetCastForChapter,
  type LigneClairePuppetRig,
  type PuppetCastId,
  type PuppetCastSelection,
  type PuppetPoseSnapshot12fps,
} from './ligneClairePuppetRig';
import {
  auditChapterSetGrounding,
  buildPhase3ChapterSet,
  type BuiltChapterSet3D,
  type ChapterGroundingAudit,
  type ChapterOrbitConfig,
  type ChapterSetId,
  type GroundedPropRecord,
  type ZoomedStillPreset,
} from './chapterSets3d';
import {
  buildLigneClaire2DFxSystem,
  type LigneClaire2DFxState,
  type LigneClaire2DFxSystem,
} from './procedural2dFxSprites';
import {
  evaluatePhase4Frame,
  getNextChapterInTimeline,
  PHASE4_DURATION_SEC,
  PHASE4_FPS,
  PHASE4_SHORT_CLIPS,
  PHASE4_SHOTS,
  PHASE4_TOTAL_FRAMES,
  type Phase4ShotSpec,
} from './phase4Timeline';
import { detectSoftwareWebGL, scheduleAfterDrawFence } from '../core/webglGuards';
import {
  loadBlenderGlbAsLigneClaireSet,
  type LoadedGlbChapterSet,
  type LoadedGlbSetInfo,
} from './glbSetLoader';
import {
  buildSyntheticVoEnvelope,
  evaluateAudioEnvelopeAtFrame,
  solveDualAspectFraming,
  type AspectFormat,
  type AudioDrivenEnvelopeJson,
  type DualAspectFramingSolution,
} from './cinemaFramingRig';
import { SparkSplatLayer, type ActiveSplatInfo } from './sparkSplatLayer';
import { snapDirectionalShadowFrustum } from './texelShadowSnap';
import { buildWorldDetailTiers, type WorldDetailTierBundle } from './worldDetailTiers';
import type { NannuflayDuotoneMoodId } from './sobelInkPass';
import type { FlowScenePack } from '../api/flowPackClient';
import {
  DEFAULT_SIJILMASA_CAMERA_DYNAMICS,
  evaluateSijilmasaDls60Frame,
  SIJILMASA_DLS60_ANIM_FPS,
  SIJILMASA_DLS60_TOTAL_FRAMES,
  SIJILMASA_DLS60_TRANSPORT_FPS,
  SijilmasaDls60Scene,
  type ShotCameraOverride,
  type ShotOverrideMap,
  type SijilmasaCameraDynamics,
  type SijilmasaSetId,
} from './scenes/sijilmasaDls60';

import {
  ChapterSceneController,
  DEFAULT_STAGE_LIGHTING_CONTROLS,
  REGISTERED_CHAPTERS,
  SIJILMASA_CH1_DURATION_SEC,
  SIJILMASA_CH1_ID,
  STAGE_LIGHTING_PRESETS,
  type ChapterFrameTelemetry,
  type LightingPresetId,
  type LightingPresetOption,
  type StageLightingControls,
} from '../three/chapters/sijilmasaCh1Controller';

export {
  DEFAULT_STAGE_LIGHTING_CONTROLS,
  STAGE_LIGHTING_PRESETS,
  type LightingPresetId,
  type LightingPresetOption,
  type StageLightingControls,
};

export type CameraPresetMode = 'orbit' | ZoomedStillPreset['id'];
export type StagePlaybackMode = 'sequence' | 'single_set' | 'sijilmasa_dls60' | 'sijilmasa_ch1';
export type DuotoneMoodSelection = 'auto' | NannuflayDuotoneMoodId;

export interface StageFxMultipliers {
  rainScale: number;
  smokeScale: number;
  sparkScale: number;
}

export const DEFAULT_FX_MULTIPLIERS: StageFxMultipliers = {
  rainScale: 1.0,
  smokeScale: 1.0,
  sparkScale: 1.0,
};

export const PHASE1_FPS = 24;
export const PHASE1_DURATION_SEC = 5.0;
export const PHASE1_TOTAL_FRAMES = Math.round(PHASE1_FPS * PHASE1_DURATION_SEC); // 120 frames
export const SIJILMASA_CH1_FPS = 30;
export const SIJILMASA_CH1_TOTAL_FRAMES = Math.round(SIJILMASA_CH1_DURATION_SEC * SIJILMASA_CH1_FPS); // 3588 frames

export const STUDY_ROOM_STILL_PRESETS: ZoomedStillPreset[] = [
  {
    id: 'wide',
    label: '1: Study Wide',
    pos: [3.75, 2.35, 3.65],
    target: [-0.35, 1.38, -0.45],
    fov: 40,
    focusNote: 'Establishing shot across desk, arched window god-ray shaft & 12fps puppet.',
  },
  {
    id: 'landmark',
    label: '2: Window & Astrolabe',
    pos: [1.45, 1.75, 1.45],
    target: [-1.15, 1.55, -0.45],
    fov: 32,
    focusNote: 'Zoomed check on wrought-iron window shadows & brass armillary rim bloom.',
  },
  {
    id: 'sightline',
    label: '3: Puppet Sightline',
    pos: [1.65, 1.68, 1.95],
    target: [-0.25, 1.28, -0.95],
    fov: 34,
    focusNote: 'Mid-shot verifying 2D SVG puppet depth shadows behind the walnut desk.',
  },
  {
    id: 'detail',
    label: '4: Floor Grounding',
    pos: [2.25, 0.95, 2.55],
    target: [-0.35, 0.45, 0.15],
    fov: 34,
    focusNote: 'Low grounding check verifying chair, desk legs, stool & urn sit flush at y = 0.',
  },
];

export interface Phase1StepDiagnostics {
  phase: 'phase4_choreographed_timeline';
  playbackMode: StagePlaybackMode;
  chapterId: ChapterSetId;
  shotId: Phase4ShotSpec['id'] | 'single_set';
  shotLabel: string;
  isCutFrame: boolean;
  cameraPreset: CameraPresetMode;
  groundingPassed: boolean;
  floatingPropCount: number;
  frame: number;
  totalFrames: number;
  fps: number;
  puppetFps: number;
  puppetCastId: PuppetCastId;
  puppetFrame12: number;
  puppetEyeState: PuppetPoseSnapshot12fps['eyeState'];
  puppetMouthShape: PuppetPoseSnapshot12fps['mouthShape'];
  puppetArmTapImpact: number;
  fxRain: number;
  fxSmoke: number;
  fxSparks: number;
  voCueArabic: string;
  voCueEnglish: string;
  timeSec: number;
  cameraPos: [number, number, number];
  cameraTarget: [number, number, number];
  bloomThreshold: number;
  motionBlurStrength: number;
  /** Cinema Pipeline Diagnostics */
  aspectMode: AspectFormat;
  cameraVFovDeg: number;
  cameraHFovDeg: number;
  portraitVFovClamped: boolean;
  portraitDollyOffsetM: number;
  shadowWorldUnitsPerTexel: number;
  splatVisible: boolean;
  splatCount: number;
  splatByteLength: number;
  drawCalls: number;
  memoryGeometries: number;
  memoryTextures: number;
  residentChapters: ChapterSetId[];
  audioAmplitude: number;
  audioSpeechOnset: boolean;
  duotoneMood: NannuflayDuotoneMoodId;
  sijilmasaSetId?: SijilmasaSetId;
  sijilmasaShotIndex?: number;
  chapter1Id?: string | null;
  chapter1SceneId?: string | null;
  chapter1SceneIndex?: number;
  chapter1MeshCount?: number;
}

export interface CinemaMemorySnapshot {
  geometries: number;
  textures: number;
  drawCalls: number;
  residentChapters: ChapterSetId[];
  evictionsCount: number;
}

export interface CinemaAutomationApi {
  stepFrame: (frame: number) => Phase1StepDiagnostics;
  stepFrameAsync: (frame: number) => Promise<Phase1StepDiagnostics>;
  setAspectMode: (mode: AspectFormat) => void;
  setPlaybackMode: (mode: StagePlaybackMode) => void;
  setChapterSet: (chapterId: ChapterSetId) => ChapterGroundingAudit;
  setCameraPreset: (preset: CameraPresetMode) => void;
  setSplatVisible: (visible: boolean) => void;
  setDebugMode: (mode: LigneClaireLookDevConfig['debugMode']) => void;
  setCapture16BitMode: (enabled: boolean) => void;
  setAudioEnvelope: (envelope: AudioDrivenEnvelopeJson | null) => void;
  setRenderResolution: (width: number, height: number) => void;
  getRenderResolution: () => { width: number; height: number };
  readPixelsRGBA8: () => Uint8Array;
  readPixelsRGBA16: () => Uint16Array;
  getMemoryStats: () => CinemaMemorySnapshot;
  getSplatInfo: () => ActiveSplatInfo;
  getShortClips: () => typeof PHASE4_SHORT_CLIPS;
}

declare global {
  interface Window {
    __STEP__?: (frame: number) => Phase1StepDiagnostics;
    __CINEMA_API__?: CinemaAutomationApi;
  }
}

/**
 * Pure deterministic 5-second camera orbit evaluator (24fps, frames 0..120)
 * around the lit Ligne Claire study room and its diagonal arched-window light shaft.
 */
export function evaluatePhase1OrbitCamera(
  timeSec: number,
  outPos: THREE.Vector3,
  outTarget: THREE.Vector3
): void {
  const u = Math.max(0, Math.min(1, timeSec / PHASE1_DURATION_SEC));
  // Smooth S-curve ease-in-out with gentle continuous velocity through the sun shaft
  const eased = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
  const blend = u * 0.45 + eased * 0.55;

  // Sweep inside the open cutaway quadrant (+X, +Z) so walls never occlude sightlines
  const azStart = THREE.MathUtils.degToRad(16);
  const azEnd = THREE.MathUtils.degToRad(74);
  const az = THREE.MathUtils.lerp(azStart, azEnd, blend);

  const radius = 5.35 - Math.sin(blend * Math.PI) * 0.65;
  const height = 2.15 + Math.sin(blend * Math.PI * 1.15) * 0.42;

  outTarget.set(-0.45 + Math.sin(blend * Math.PI) * 0.18, 1.38, -0.45);
  outPos.set(
    outTarget.x + Math.sin(az) * radius,
    height,
    outTarget.z + Math.cos(az) * radius
  );
}

/** Deterministic 5-second orbit evaluator parameterized per Phase 3 architectural chapter set. */
export function evaluateChapterOrbitCamera(
  orbit: ChapterOrbitConfig,
  timeSec: number,
  outPos: THREE.Vector3,
  outTarget: THREE.Vector3
): void {
  const u = Math.max(0, Math.min(1, timeSec / PHASE1_DURATION_SEC));
  const eased = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
  const blend = u * 0.45 + eased * 0.55;

  const azStart = THREE.MathUtils.degToRad(orbit.azStartDeg);
  const azEnd = THREE.MathUtils.degToRad(orbit.azEndDeg);
  const az = THREE.MathUtils.lerp(azStart, azEnd, blend);

  const radius = orbit.radius - Math.sin(blend * Math.PI) * orbit.radiusSwing;
  const height = orbit.height + Math.sin(blend * Math.PI * 1.15) * orbit.heightSwing;

  outTarget.set(
    orbit.target[0] + Math.sin(blend * Math.PI) * 0.22,
    orbit.target[1],
    orbit.target[2]
  );
  outPos.set(
    outTarget.x + Math.sin(az) * radius,
    height,
    outTarget.z + Math.cos(az) * radius
  );
}

/**
 * Phase 1 Look-Dev Stage Engine (`Phase1LookDevStage`).
 *
 * Renders the Gate scene: a 5-second camera orbit at 24fps around one sunlit Renaissance
 * Ligne Claire study room featuring:
 *  - Custom 2-Band Warm/Cool Cel ShaderMaterial (amber/terracotta key + indigo shadow + gouache noise)
 *  - Real 3D cast shadows streaming through a punched arched window & wrought-iron mullions
 *  - Depth + Normal Sobel Edge Pass (EffectComposer) with thin, slightly wobbled comic ink outlines
 *  - Additive Fresnel God-Ray Cones + floating sunlit dust motes
 *  - UnrealBloomPass (threshold: 0.85) for golden window & brass rim halation
 *  - Subtle film-dust & cold-press paper overlay
 *  - Deterministic `window.__STEP__(frame)` hook
 */
export class Phase1LookDevStage {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly controls: OrbitControls;
  public readonly composer: LigneClaireComposer;
  public readonly isSoftwareWebGL: boolean;

  private readonly container: HTMLElement;
  private readonly textures: ProceduralGouacheTextureSet;
  private readonly celMaterials: THREE.ShaderMaterial[] = [];
  private readonly ownedGeometries: THREE.BufferGeometry[] = [];
  private readonly studyRoomGroundingRecords: GroundedPropRecord[] = [];
  private readonly chapterCache = new Map<Exclude<ChapterSetId, 'study_room'>, BuiltChapterSet3D>();
  private readonly worldTierCache = new Map<ChapterSetId, WorldDetailTierBundle>();
  private readonly chapterAuditCache = new Map<ChapterSetId, ChapterGroundingAudit>();
  private readonly godRayCache = new Map<ChapterSetId, GodRaySystem>();
  private readonly puppetCache = new Map<PuppetCastId, LigneClairePuppetRig>();

  private studyRoomGroup: THREE.Group | null = null;
  private activeChapterSet: BuiltChapterSet3D | null = null;
  private activeWorldTiers: WorldDetailTierBundle | null = null;
  private customGlbSet: LoadedGlbChapterSet | null = null;
  private activeChapterId: ChapterSetId = 'rome_1582_piazza';
  private activeCameraPreset: CameraPresetMode = 'orbit';
  private playbackMode: StagePlaybackMode = 'sequence';
  private aspectMode: AspectFormat = '16:9';
  private puppetCastSelection: PuppetCastSelection = 'auto';
  private fxMultipliers: StageFxMultipliers = { ...DEFAULT_FX_MULTIPLIERS };
  private groundingAudit: ChapterGroundingAudit = {
    chapterId: 'rome_1582_piazza',
    passed: true,
    checkedCount: 0,
    maxErrorM: 0,
    floatingProps: [],
  };
  private godRays!: GodRaySystem;
  private readonly fxSystem: LigneClaire2DFxSystem;
  private readonly splatLayer: SparkSplatLayer;
  private puppetRig!: LigneClairePuppetRig;
  private readonly sunLight: THREE.DirectionalLight;
  private readonly sunDirection = new THREE.Vector3(-0.78, 0.5, -0.37).normalize();
  private readonly effectiveSunDirectionTmp = new THREE.Vector3(-0.78, 0.5, -0.37).normalize();
  private readonly sunSphericalTmp = new THREE.Spherical();
  private lightingControls: StageLightingControls = { ...DEFAULT_STAGE_LIGHTING_CONTROLS };
  private readonly camPosTmp = new THREE.Vector3();
  private readonly camTargetTmp = new THREE.Vector3();
  private readonly shadowFocusTmp = new THREE.Vector3();
  private readonly prevCamProbe: THREE.PerspectiveCamera;
  private readonly prevViewProjTmp = new THREE.Matrix4();
  private readonly resizeObserver: ResizeObserver;

  private audioEnvelope: AudioDrivenEnvelopeJson | null = buildSyntheticVoEnvelope(
    PHASE4_TOTAL_FRAMES,
    PHASE4_FPS
  );
  private audioDrivenEnabled = false;
  private capture16BitMode = false;
  private lutStrength = 0.52;
  private duotoneSelection: DuotoneMoodSelection = 'auto';
  private duotoneStrength = 0.8;
  private flowBackgroundPack: FlowScenePack | null = null;
  private sijilmasaScene: SijilmasaDls60Scene | null = null;
  private readonly chapter1Controller: ChapterSceneController;
  private activeRegisteredChapterId: string = SIJILMASA_CH1_ID;
  private chapter1TimeSec = 0;
  private shotOverrides: ShotOverrideMap = {};
  private sijilmasaCameraDynamics: SijilmasaCameraDynamics = {
    ...DEFAULT_SIJILMASA_CAMERA_DYNAMICS,
  };
  private prevSplatVisibleBeforeSijilmasa = true;
  private chapterEvictionsCount = 0;
  private contextLost = false;
  private onContextLostChange?: (lost: boolean) => void;
  private readonly handleContextLostBound: (e: Event) => void;
  private readonly handleContextRestoredBound: () => void;

  private config: LigneClaireLookDevConfig;
  private freeLook = false;
  private showPuppet = true;
  private currentFrame = 0;
  private disposed = false;
  private prevStepFn: ((frame: number) => Phase1StepDiagnostics) | undefined;
  private prevCinemaApi: CinemaAutomationApi | undefined;

  constructor(
    container: HTMLElement,
    initialConfig?: Partial<LigneClaireLookDevConfig>,
    initialChapter: ChapterSetId = 'rome_1582_piazza',
    initialPlaybackMode: StagePlaybackMode = 'sijilmasa_ch1',
    onContextLostChange?: (lost: boolean) => void
  ) {
    this.container = container;
    this.onContextLostChange = onContextLostChange;
    this.config = { ...DEFAULT_LIGNE_CLAIRE_CONFIG, ...(initialConfig ?? {}) };
    this.activeChapterId = initialChapter;
    this.playbackMode = initialPlaybackMode;
    this.isSoftwareWebGL = detectSoftwareWebGL();

    const width = Math.max(320, container.clientWidth || 1280);
    const height = Math.max(240, container.clientHeight || 720);

    this.renderer = new THREE.WebGLRenderer({
      antialias: false, // EffectComposer + Sobel + Spark handles crisp edges
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    });
    const maxDpr = this.isSoftwareWebGL ? 1 : 2;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
    this.renderer.setSize(width, height, false);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.display = 'block';
    container.appendChild(this.renderer.domElement);

    // WebGL context loss / restore safety guards
    this.handleContextLostBound = (e: Event) => {
      e.preventDefault();
      this.contextLost = true;
      this.onContextLostChange?.(true);
    };
    this.handleContextRestoredBound = () => {
      this.contextLost = false;
      this.onContextLostChange?.(false);
      this.composer.motionBlur.resetHistory();
      this.renderCurrentFrame();
    };
    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLostBound);
    this.renderer.domElement.addEventListener(
      'webglcontextrestored',
      this.handleContextRestoredBound
    );

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x161b29);
    this.chapter1Controller = new ChapterSceneController(this.scene);

    this.camera = new THREE.PerspectiveCamera(40, width / height, 0.15, 72);
    evaluatePhase1OrbitCamera(0, this.camPosTmp, this.camTargetTmp);
    this.camera.position.copy(this.camPosTmp);
    this.camera.lookAt(this.camTargetTmp);
    this.prevCamProbe = new THREE.PerspectiveCamera(40, width / height, 0.15, 72);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.target.copy(this.camTargetTmp);
    this.controls.minDistance = 2.0;
    this.controls.maxDistance = 14.0;
    this.controls.maxPolarAngle = Math.PI * 0.49;
    this.controls.enabled = false;

    // Directional sun light aligned precisely through the arched stone window (texel-snapped per frame)
    this.sunLight = new THREE.DirectionalLight(0xffbe73, 2.2);
    this.sunLight.position.copy(this.sunDirection).multiplyScalar(14);
    this.sunLight.target.position.set(0.2, 0.5, 0.2);
    this.sunLight.castShadow = true;
    const shadowSize = this.isSoftwareWebGL ? 1024 : 2048;
    this.sunLight.shadow.mapSize.set(shadowSize, shadowSize);
    this.sunLight.shadow.camera.near = 2.0;
    this.sunLight.shadow.camera.far = 32.0;
    const d = 6.2;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0006;
    this.sunLight.shadow.normalBias = 0.025;
    this.scene.add(this.sunLight, this.sunLight.target);

    // Procedural Canvas2D gouache texture pack (zero external files)
    this.textures = createProceduralGouacheTextureSet(158201);

    // Construct the Ligne Claire Lit Architectural Study Room
    this.buildLitStudyRoom();

    // Phase 2 + Multi-Cast: Mount cached 2D Layered SVG Puppet Rig (12fps on 2s)
    this.puppetRig = this.getOrCreatePuppetRig(resolvePuppetCastForChapter(initialChapter));
    this.puppetRig.root.position.set(-0.22, 0.0, -1.12);

    // Additive Fresnel God-Ray Cones (sliding-window managed per chapter)
    const studyGodRays = buildWindowGodRayCones(
      new THREE.Vector3(-3.08, 2.65, -0.35),
      this.sunDirection,
      158299
    );
    this.godRayCache.set('study_room', studyGodRays);
    this.godRays = studyGodRays;
    this.scene.add(studyGodRays.root);

    // Phase 4: Procedural Canvas2D 2D FX Sprites (Rain Streaks, 12fps Outlined Smoke, Impact Sparks)
    this.fxSystem = buildLigneClaire2DFxSystem(158204);
    this.scene.add(this.fxSystem.root);

    // Pass B: `@sparkjsdev/spark` Depth-Tested Gaussian Splat Layer (zero custom .spz parser/sorter)
    this.splatLayer = new SparkSplatLayer(this.renderer, () => {
      if (!this.disposed && !this.contextLost) {
        // Trigger clean repaint when Spark finishes async sort or file decode
        this.renderCurrentFrame();
      }
    });

    // Two-Pass Depth-Aware Composer: Pass A (Opaque + Sobel) -> Pass B (Spark Splats) -> Pass C (ACES+LUT+Dither)
    const dpr = this.renderer.getPixelRatio();
    this.composer = new LigneClaireComposer(
      this.renderer,
      this.scene,
      this.camera,
      Math.round(width * dpr),
      Math.round(height * dpr),
      this.config
    );

    // Register deterministic window.__STEP__(frame) and window.__CINEMA_API__ automation bridges
    if (typeof window !== 'undefined') {
      this.prevStepFn = window.__STEP__;
      this.prevCinemaApi = window.__CINEMA_API__;
      window.__STEP__ = (frame: number) => this.stepFrame(frame);
      window.__CINEMA_API__ = {
        stepFrame: (frame: number) => this.stepFrame(frame),
        stepFrameAsync: (frame: number) => this.stepFrameAsync(frame),
        setAspectMode: (mode: AspectFormat) => this.setAspectMode(mode),
        setPlaybackMode: (mode: StagePlaybackMode) => this.setPlaybackMode(mode),
        setChapterSet: (cid: ChapterSetId) => this.setChapterSet(cid),
        setCameraPreset: (preset: CameraPresetMode) => this.setCameraPreset(preset),
        setSplatVisible: (v: boolean) => this.setSplatVisible(v),
        setDebugMode: (m) => this.updateConfig({ debugMode: m }),
        setCapture16BitMode: (enabled: boolean) => this.setCapture16BitMode(enabled),
        setAudioEnvelope: (env) => {
          this.setAudioEnvelope(env);
          this.setAudioDrivenEnabled(env !== null);
        },
        setRenderResolution: (w: number, h: number) => this.setExplicitRenderResolution(w, h),
        getRenderResolution: () => this.composer.getSize(),
        readPixelsRGBA8: () => this.composer.readPixelsRGBA8(this.renderer),
        readPixelsRGBA16: () => this.composer.readPixelsRGBA16(this.renderer),
        getMemoryStats: () => this.getMemoryStats(),
        getSplatInfo: () => this.splatLayer.getInfo(),
        getShortClips: () => PHASE4_SHORT_CLIPS,
      };
    }

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    // Mount initial scene & render frame 0
    if (this.playbackMode === 'sijilmasa_ch1') {
      this.loadRegisteredChapter(SIJILMASA_CH1_ID);
    } else {
      this.mountChapterSetGeometry(initialChapter);
      this.stepFrame(0);
    }
  }

  /** Software-WebGL GPU fence pacing helper so SwiftShader/llvmpipe never stalls the UI thread. */
  public afterDraw(callback: () => void): void {
    scheduleAfterDrawFence(this.renderer, () => this.disposed, callback, this.isSoftwareWebGL);
  }

  private getOrCreatePuppetRig(castId: PuppetCastId): LigneClairePuppetRig {
    let rig = this.puppetCache.get(castId);
    if (!rig) {
      rig = buildLigneClairePuppetRig(
        this.config,
        this.sunDirection,
        () => {
          if (!this.disposed) this.renderCurrentFrame();
        },
        castId
      );
      rig.root.visible = false;
      this.scene.add(rig.root);
      this.puppetCache.set(castId, rig);
    }
    return rig;
  }

  private activatePuppetForChapter(chapterId: ChapterSetId): void {
    const targetCast: PuppetCastId =
      this.puppetCastSelection === 'auto'
        ? resolvePuppetCastForChapter(chapterId)
        : this.puppetCastSelection;
    const nextRig = this.getOrCreatePuppetRig(targetCast);
    for (const [id, rig] of this.puppetCache) {
      rig.root.visible = id === targetCast && this.showPuppet;
    }
    this.puppetRig = nextRig;
  }

  private trackGeo<T extends THREE.BufferGeometry>(geo: T): T {
    this.ownedGeometries.push(geo);
    return geo;
  }

  private makeCelMat(
    baseColor: number,
    opts?: {
      gouacheMap?: THREE.Texture | null;
      uvScale?: [number, number];
      rimBoost?: number;
      emissiveColor?: number;
      emissiveIntensity?: number;
      shadowBias?: number;
      side?: THREE.Side;
    }
  ): THREE.ShaderMaterial {
    const mat = createLigneClaireCelMaterial(
      {
        baseColor,
        gouacheMap: opts?.gouacheMap ?? null,
        uvScale: opts?.uvScale,
        rimBoost: opts?.rimBoost,
        emissiveColor: opts?.emissiveColor,
        emissiveIntensity: opts?.emissiveIntensity,
        shadowBias: opts?.shadowBias,
        side: opts?.side,
      },
      this.config,
      this.sunDirection
    );
    this.celMaterials.push(mat);
    return mat;
  }

  private addMesh(
    name: string,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    parent: THREE.Object3D,
    castShadow = true,
    receiveShadow = true
  ): THREE.Mesh {
    this.trackGeo(geo);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = name;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    parent.add(mesh);
    return mesh;
  }

  private buildLitStudyRoom(): void {
    const room = new THREE.Group();
    room.name = 'phase1_lit_study_room';
    this.studyRoomGroup = room;
    this.scene.add(room);

    // Style-calibrated Ligne Claire gouache material palette
    const matPlasterWall = this.makeCelMat(0xe7cfb0, {
      gouacheMap: this.textures.plasterWall,
      uvScale: [2.2, 1.5],
      rimBoost: 0.35,
    });
    const matStoneTrim = this.makeCelMat(0xd3c1a5, {
      gouacheMap: this.textures.plasterWall,
      uvScale: [1.4, 1.4],
      rimBoost: 0.55,
    });
    const matFloor = this.makeCelMat(0xd9baa0, {
      gouacheMap: this.textures.tiledFloor,
      uvScale: [3.2, 3.2],
      rimBoost: 0.25,
    });
    const matDarkOak = this.makeCelMat(0x7c4e32, {
      gouacheMap: this.textures.agedWood,
      uvScale: [1.5, 1.2],
      rimBoost: 0.58,
    });
    const matWarmWalnut = this.makeCelMat(0x9b643d, {
      gouacheMap: this.textures.agedWood,
      uvScale: [1.8, 1.2],
      rimBoost: 0.65,
    });
    const matWroughtIron = this.makeCelMat(0x2c3242, {
      rimBoost: 0.85,
      shadowBias: -0.04,
    });
    const matBrass = this.makeCelMat(0xf0b84b, {
      rimBoost: 1.95, // Catches crisp golden rim bloom > 0.85
      emissiveColor: 0x5c360c,
      emissiveIntensity: 0.22,
    });
    const matParchment = this.makeCelMat(0xf7ead0, {
      gouacheMap: this.textures.parchment,
      uvScale: [1, 1],
      rimBoost: 0.72,
    });
    const matTerracotta = this.makeCelMat(0xc86342, {
      gouacheMap: this.textures.plasterWall,
      uvScale: [1.2, 1.2],
      rimBoost: 0.78,
    });
    const matBookCrimson = this.makeCelMat(0x9c3230, { rimBoost: 0.55 });
    const matBookIndigo = this.makeCelMat(0x365278, { rimBoost: 0.55 });
    const matBookOlive = this.makeCelMat(0x556c42, { rimBoost: 0.55 });
    const matBookOchre = this.makeCelMat(0xc98b34, { rimBoost: 0.7 });
    const matSunPortal = this.makeCelMat(0xfff1c9, {
      emissiveColor: 0xffd584,
      emissiveIntensity: 1.48, // Triggers warm sunlit UnrealBloomPass (threshold: 0.85)
      rimBoost: 0.0,
      side: THREE.DoubleSide,
    });

    // --- 1. TILED FLOOR SLAB & ARCHITECTURAL PLINTH ---
    const floor = this.addMesh(
      'room_tiled_floor',
      new THREE.BoxGeometry(7.6, 0.24, 7.6),
      matFloor,
      room,
      false,
      true
    );
    floor.position.set(0.1, -0.12, 0.1);

    // --- 2. LEFT WALL WITH REAL PUNCHED ARCHED WINDOW OPENING (ExtrudeGeometry + Shape.holes) ---
    // Wall spans z = [-3.6 .. +3.6] (width 7.2), y = [0 .. 4.4] (height 4.4), thickness 0.42
    const wallW = 7.2;
    const wallH = 4.4;
    const leftWallShape = new THREE.Shape();
    leftWallShape.moveTo(-wallW * 0.5, 0);
    leftWallShape.lineTo(wallW * 0.5, 0);
    leftWallShape.lineTo(wallW * 0.5, wallH);
    leftWallShape.lineTo(-wallW * 0.5, wallH);
    leftWallShape.closePath();

    // Tall Renaissance arched window opening centered at local X = -0.35 (world z = -0.35)
    const winCx = 0.35; // After rotateY(+PI/2), local +X maps to world -Z! So +0.35 -> z = -0.35
    const winHalfW = 0.72;
    const winSillY = 1.25;
    const winSpringY = 3.05;
    const winHole = new THREE.Path();
    winHole.moveTo(winCx - winHalfW, winSillY);
    winHole.lineTo(winCx + winHalfW, winSillY);
    winHole.lineTo(winCx + winHalfW, winSpringY);
    winHole.absarc(winCx, winSpringY, winHalfW, 0, Math.PI, false);
    winHole.closePath();
    leftWallShape.holes.push(winHole);

    const leftWallGeo = new THREE.ExtrudeGeometry(leftWallShape, {
      depth: 0.44,
      bevelEnabled: true,
      bevelThickness: 0.03,
      bevelSize: 0.025,
      bevelSegments: 2,
      curveSegments: 20,
    });
    const leftWall = this.addMesh('left_arched_window_wall', leftWallGeo, matPlasterWall, room, true, true);
    leftWall.rotation.y = Math.PI / 2;
    leftWall.position.set(-3.55, 0, 0);

    // Stone window sill ledge & molded architrave surround
    const sill = this.addMesh(
      'window_stone_sill',
      new THREE.BoxGeometry(0.62, 0.14, winHalfW * 2 + 0.36),
      matStoneTrim,
      room
    );
    sill.position.set(-3.32, winSillY - 0.04, -0.35);

    // Wrought-iron arched window mullions (cast real crisp window bars onto the desk & floor!)
    const mullionV = this.addMesh(
      'window_mullion_vertical',
      new THREE.BoxGeometry(0.06, 2.52, 0.065),
      matWroughtIron,
      room
    );
    mullionV.position.set(-3.34, 2.52, -0.35);

    for (const barY of [1.85, 2.45, 3.05]) {
      const mullionH = this.addMesh(
        `window_mullion_h_${barY}`,
        new THREE.BoxGeometry(0.06, 0.06, winHalfW * 2 + 0.02),
        matWroughtIron,
        room
      );
      mullionH.position.set(-3.34, barY, -0.35);
    }

    // Glowing HDR sunlit window portal outside the window splay (haloed by UnrealBloomPass 0.85)
    const skyPortal = this.addMesh(
      'sunlit_window_sky_portal',
      new THREE.PlaneGeometry(2.6, 3.4),
      matSunPortal,
      room,
      false,
      false
    );
    skyPortal.rotation.y = Math.PI / 2;
    skyPortal.position.set(-3.88, 2.5, -0.35);
    skyPortal.userData.excludeFromSobel = true;

    // --- 3. BACK WALL WITH RECESSED ARCHED NICHE & TIMBER DOORWAY ---
    const backWall = this.addMesh(
      'back_plaster_wall',
      new THREE.BoxGeometry(7.6, wallH, 0.38),
      matPlasterWall,
      room,
      true,
      true
    );
    backWall.position.set(0.1, wallH * 0.5, -3.55);

    // Stone baseboard & upper cornice moldings along both walls
    const backBaseboard = this.addMesh(
      'back_baseboard',
      new THREE.BoxGeometry(7.2, 0.24, 0.09),
      matStoneTrim,
      room
    );
    backBaseboard.position.set(0.1, 0.12, -3.32);

    const leftBaseboard = this.addMesh(
      'left_baseboard',
      new THREE.BoxGeometry(0.09, 0.24, 7.2),
      matStoneTrim,
      room
    );
    leftBaseboard.position.set(-3.08, 0.12, 0);

    const backCornice = this.addMesh(
      'back_cornice',
      new THREE.BoxGeometry(7.3, 0.18, 0.22),
      matStoneTrim,
      room
    );
    backCornice.position.set(0.1, wallH - 0.12, -3.28);

    const leftCornice = this.addMesh(
      'left_cornice',
      new THREE.BoxGeometry(0.22, 0.18, 7.3),
      matStoneTrim,
      room
    );
    leftCornice.position.set(-3.06, wallH - 0.12, 0);

    // Exposed timber ceiling beams (catch sunlit top highlights and break upper silhouette)
    for (let i = 0; i < 4; i++) {
      const bz = -2.5 + i * 1.75;
      const beam = this.addMesh(
        `ceiling_timber_beam_${i}`,
        new THREE.BoxGeometry(7.1, 0.24, 0.22),
        matDarkOak,
        room
      );
      beam.position.set(0.15, wallH - 0.18, bz);
    }

    // Recessed arched bookshelf & stone pilaster frame on Back Wall (left-center)
    const shelfGroup = new THREE.Group();
    shelfGroup.position.set(-1.25, 0, -3.15);
    room.add(shelfGroup);

    for (const sx of [-0.95, 0.95]) {
      const pilaster = this.addMesh(
        `niche_pilaster_${sx}`,
        new THREE.BoxGeometry(0.22, 2.85, 0.34),
        matStoneTrim,
        shelfGroup
      );
      pilaster.position.set(sx, 1.425, 0);
    }
    const lintel = this.addMesh(
      'niche_lintel',
      new THREE.BoxGeometry(2.26, 0.22, 0.40),
      matStoneTrim,
      shelfGroup
    );
    lintel.position.set(0, 2.94, 0.02);

    const bookMats = [matBookCrimson, matBookIndigo, matBookOlive, matBookOchre];
    for (let sIdx = 0; sIdx < 3; sIdx++) {
      const sy = 0.72 + sIdx * 0.72;
      const plank = this.addMesh(
        `bookshelf_plank_${sIdx}`,
        new THREE.BoxGeometry(1.74, 0.07, 0.32),
        matDarkOak,
        shelfGroup
      );
      plank.position.set(0, sy, 0);

      // Books arranged organically along each shelf
      let bx = -0.72;
      for (let b = 0; b < 7; b++) {
        const bw = 0.09 + ((sIdx * 3 + b * 5) % 4) * 0.02;
        const bh = 0.32 + ((sIdx + b * 7) % 5) * 0.045;
        const book = this.addMesh(
          `shelf_book_${sIdx}_${b}`,
          new THREE.BoxGeometry(bw, bh, 0.22),
          bookMats[(sIdx + b) % bookMats.length],
          shelfGroup
        );
        const lean = b === 6 ? -0.22 : 0;
        book.position.set(bx + bw * 0.5, sy + 0.035 + bh * 0.5, 0.02);
        book.rotation.z = lean;
        bx += bw + 0.04;
      }
    }

    // Terracotta Amphora resting on top of the stone lintel
    const amphoraPts = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.11, 0.02),
      new THREE.Vector2(0.21, 0.24),
      new THREE.Vector2(0.19, 0.42),
      new THREE.Vector2(0.08, 0.54),
      new THREE.Vector2(0.11, 0.64),
      new THREE.Vector2(0.08, 0.66),
    ];
    const amphora = this.addMesh(
      'terracotta_amphora',
      new THREE.LatheGeometry(amphoraPts, 16),
      matTerracotta,
      shelfGroup
    );
    amphora.position.set(0.42, 3.05, 0.0);

    // Tall wooden study doorway on Back Wall right side
    const doorGroup = new THREE.Group();
    doorGroup.position.set(1.75, 0, -3.28);
    room.add(doorGroup);

    const doorFrameTop = this.addMesh(
      'door_frame_top',
      new THREE.BoxGeometry(1.56, 0.18, 0.24),
      matStoneTrim,
      doorGroup
    );
    doorFrameTop.position.set(0, 2.75, 0);
    for (const dx of [-0.69, 0.69]) {
      const jamb = this.addMesh(
        `door_jamb_${dx}`,
        new THREE.BoxGeometry(0.18, 2.75, 0.24),
        matStoneTrim,
        doorGroup
      );
      jamb.position.set(dx, 1.375, 0);
    }
    const doorLeaf = this.addMesh(
      'wooden_door_leaf',
      new THREE.BoxGeometry(1.22, 2.66, 0.10),
      matDarkOak,
      doorGroup
    );
    doorLeaf.position.set(0, 1.33, -0.02);

    for (const hy of [0.68, 2.02]) {
      const strap = this.addMesh(
        `door_iron_strap_${hy}`,
        new THREE.BoxGeometry(0.46, 0.06, 0.04),
        matWroughtIron,
        doorGroup
      );
      strap.position.set(-0.36, hy, 0.05);
    }
    const doorRing = this.addMesh(
      'door_brass_ring',
      new THREE.TorusGeometry(0.065, 0.015, 8, 16),
      matBrass,
      doorGroup
    );
    doorRing.position.set(0.42, 1.22, 0.07);

    // --- 4. HERO SCHOLAR'S DESK BATHED IN THE DIAGONAL SUNLIGHT SHAFT ---
    const deskGroup = new THREE.Group();
    deskGroup.name = 'hero_scholars_desk';
    deskGroup.position.set(-0.25, 0, -0.35);
    deskGroup.rotation.y = 0.14;
    room.add(deskGroup);

    const deskTop = this.addMesh(
      'desk_tabletop',
      new THREE.BoxGeometry(2.05, 0.11, 1.12),
      matWarmWalnut,
      deskGroup
    );
    deskTop.position.set(0, 0.86, 0);

    const deskApron = this.addMesh(
      'desk_apron',
      new THREE.BoxGeometry(1.78, 0.16, 0.90),
      matDarkOak,
      deskGroup
    );
    deskApron.position.set(0, 0.74, 0);

    for (const lx of [-0.84, 0.84]) {
      for (const lz of [-0.41, 0.41]) {
        const leg = this.addMesh(
          `desk_leg_${lx}_${lz}`,
          new THREE.BoxGeometry(0.11, 0.82, 0.11),
          matDarkOak,
          deskGroup
        );
        leg.position.set(lx, 0.41, lz);
      }
    }
    const stretcher = this.addMesh(
      'desk_stretcher',
      new THREE.BoxGeometry(1.68, 0.07, 0.08),
      matDarkOak,
      deskGroup
    );
    stretcher.position.set(0, 0.24, 0);

    // Open stitched parchment manuscript folio on the sunlit tabletop
    const folioLeft = this.addMesh(
      'parchment_folio_left',
      new THREE.BoxGeometry(0.36, 0.025, 0.46),
      matParchment,
      deskGroup
    );
    folioLeft.position.set(-0.28, 0.935, 0.08);
    folioLeft.rotation.z = 0.07;

    const folioRight = this.addMesh(
      'parchment_folio_right',
      new THREE.BoxGeometry(0.36, 0.025, 0.46),
      matParchment,
      deskGroup
    );
    folioRight.position.set(0.06, 0.935, 0.08);
    folioRight.rotation.z = -0.07;

    // Brass Inkwell + Quill Pen
    const inkwell = this.addMesh(
      'brass_inkwell',
      new THREE.CylinderGeometry(0.045, 0.058, 0.09, 10),
      matBrass,
      deskGroup
    );
    inkwell.position.set(0.36, 0.96, -0.18);

    const quill = this.addMesh(
      'parchment_quill',
      new THREE.ConeGeometry(0.024, 0.34, 6),
      matParchment,
      deskGroup
    );
    quill.position.set(0.41, 1.12, -0.18);
    quill.rotation.z = -0.34;

    // Hero Brass Armillary Sphere / Astrolabe (catches golden rim halation > 0.85 bloom!)
    const astrolabe = new THREE.Group();
    astrolabe.name = 'brass_armillary_sphere';
    astrolabe.position.set(-0.68, 0.915, -0.18);
    deskGroup.add(astrolabe);

    const basePedestal = this.addMesh(
      'astrolabe_pedestal',
      new THREE.CylinderGeometry(0.07, 0.14, 0.18, 12),
      matDarkOak,
      astrolabe
    );
    basePedestal.position.y = 0.09;

    const stem = this.addMesh(
      'astrolabe_stem',
      new THREE.CylinderGeometry(0.02, 0.03, 0.24, 10),
      matBrass,
      astrolabe
    );
    stem.position.y = 0.28;

    const ringCenterY = 0.62;
    const outerRing = this.addMesh(
      'astrolabe_ring_outer',
      new THREE.TorusGeometry(0.24, 0.018, 10, 28),
      matBrass,
      astrolabe
    );
    outerRing.position.y = ringCenterY;
    outerRing.rotation.y = 0.4;

    const eclipticRing = this.addMesh(
      'astrolabe_ring_ecliptic',
      new THREE.TorusGeometry(0.20, 0.015, 10, 24),
      matBrass,
      astrolabe
    );
    eclipticRing.position.y = ringCenterY;
    eclipticRing.rotation.set(Math.PI * 0.36, 0.75, 0.35);

    const innerRing = this.addMesh(
      'astrolabe_ring_inner',
      new THREE.TorusGeometry(0.15, 0.012, 8, 20),
      matBrass,
      astrolabe
    );
    innerRing.position.y = ringCenterY;
    innerRing.rotation.set(-0.52, -0.4, 0.2);

    const centerOrb = this.addMesh(
      'astrolabe_core_orb',
      new THREE.IcosahedronGeometry(0.055, 2),
      matBrass,
      astrolabe
    );
    centerOrb.position.y = ringCenterY;

    // Stacked leather volumes on the desk right corner
    const stackSpecs = [
      { w: 0.34, h: 0.07, d: 0.25, y: 0.95, rot: 0.08, mat: matBookCrimson },
      { w: 0.31, h: 0.065, d: 0.23, y: 1.018, rot: -0.14, mat: matBookIndigo },
      { w: 0.27, h: 0.06, d: 0.20, y: 1.08, rot: 0.22, mat: matBookOchre },
    ];
    for (let i = 0; i < stackSpecs.length; i++) {
      const s = stackSpecs[i];
      const book = this.addMesh(
        `desk_book_stack_${i}`,
        new THREE.BoxGeometry(s.w, s.h, s.d),
        s.mat,
        deskGroup
      );
      book.position.set(0.68, s.y, 0.22);
      book.rotation.y = s.rot;
    }

    // --- 5. SCHOLAR'S TURNED WOODEN CHAIR ---
    const chair = new THREE.Group();
    chair.name = 'scholars_wooden_chair';
    chair.position.set(0.12, 0, 0.85);
    chair.rotation.y = -0.42;
    room.add(chair);

    const seat = this.addMesh(
      'chair_seat',
      new THREE.BoxGeometry(0.56, 0.07, 0.54),
      matWarmWalnut,
      chair
    );
    seat.position.set(0, 0.50, 0);

    for (const cx of [-0.22, 0.22]) {
      for (const cz of [-0.21, 0.21]) {
        const cLeg = this.addMesh(
          `chair_leg_${cx}_${cz}`,
          new THREE.BoxGeometry(0.065, 0.50, 0.065),
          matDarkOak,
          chair
        );
        cLeg.position.set(cx, 0.25, cz);
      }
      const post = this.addMesh(
        `chair_back_post_${cx}`,
        new THREE.BoxGeometry(0.065, 0.66, 0.065),
        matDarkOak,
        chair
      );
      post.position.set(cx, 0.83, 0.21);
    }
    for (const ry of [0.76, 1.04]) {
      const rail = this.addMesh(
        `chair_back_rail_${ry}`,
        new THREE.BoxGeometry(0.46, 0.09, 0.05),
        matWarmWalnut,
        chair
      );
      rail.position.set(0, ry, 0.21);
    }

    // --- 6. TERRACOTTA FLOOR URN & ROLLED SCROLLS NEAR WINDOW ---
    const floorUrn = this.addMesh(
      'window_corner_urn',
      new THREE.LatheGeometry(amphoraPts, 16),
      matTerracotta,
      room
    );
    floorUrn.scale.setScalar(1.38);
    floorUrn.position.set(-2.45, 0, -2.35);

    const sideStool = this.addMesh(
      'window_reading_stool',
      new THREE.CylinderGeometry(0.32, 0.36, 0.52, 12),
      matDarkOak,
      room
    );
    sideStool.position.set(-2.32, 0.26, 1.15);

    const scrollRoll = this.addMesh(
      'stool_scroll',
      new THREE.CylinderGeometry(0.05, 0.05, 0.46, 10),
      matParchment,
      room
    );
    scrollRoll.rotation.set(0, 0.4, Math.PI / 2);
    scrollRoll.position.set(-2.32, 0.57, 1.15);

    this.studyRoomGroundingRecords.push(
      { name: 'hero_scholars_desk', object: deskGroup, expectedMinY: 0 },
      { name: 'scholars_wooden_chair', object: chair, expectedMinY: 0 },
      { name: 'window_corner_urn', object: floorUrn, expectedMinY: 0 },
      { name: 'window_reading_stool', object: sideStool, expectedMinY: 0 },
      { name: 'bookshelf_niche', object: shelfGroup, expectedMinY: 0 },
      { name: 'study_doorway', object: doorGroup, expectedMinY: 0 }
    );
  }

  /**
   * Strict Sliding-Window GPU Disposal Gate:
   * Retains ONLY `[currentChapter, nextChapter]` in VRAM—disposing evicted chapter geometries,
   * textures, materials, 3-tier instanced worlds, god-ray cones, and `@sparkjsdev/spark` SplatMesh
   * buffers so `renderer.info.memory` stays flat across 20-minute (28,800-frame) renders.
   */
  private enforceSlidingWindowDisposal(currentChapter: ChapterSetId): ChapterSetId | null {
    const nextChapter = getNextChapterInTimeline(currentChapter);
    const keepSet = new Set<ChapterSetId>([currentChapter]);
    if (nextChapter) keepSet.add(nextChapter);

    for (const [cid, built] of this.chapterCache) {
      if (!keepSet.has(cid)) {
        this.scene.remove(built.root);
        built.dispose();
        this.chapterCache.delete(cid);
        this.chapterEvictionsCount++;
      }
    }

    for (const [cid, tiers] of this.worldTierCache) {
      if (!keepSet.has(cid)) {
        this.scene.remove(tiers.root);
        tiers.dispose();
        this.worldTierCache.delete(cid);
      }
    }

    for (const [cid, rays] of this.godRayCache) {
      if (!keepSet.has(cid)) {
        this.scene.remove(rays.root);
        rays.dispose();
        this.godRayCache.delete(cid);
      }
    }

    this.splatLayer.syncChapterWindow(currentChapter, nextChapter);
    return nextChapter;
  }

  /** Swaps active chapter set, enforces `[current, next]` VRAM disposal, and binds 3-tier world + Spark splats. */
  private mountChapterSetGeometry(chapterId: ChapterSetId): ChapterGroundingAudit {
    this.activeChapterId = chapterId;
    this.enforceSlidingWindowDisposal(chapterId);

    for (const cached of this.chapterCache.values()) {
      cached.root.visible = false;
    }
    for (const tiers of this.worldTierCache.values()) {
      tiers.root.visible = false;
    }
    for (const rays of this.godRayCache.values()) {
      rays.root.visible = false;
    }

    this.activatePuppetForChapter(chapterId);
    const hasCustomGlb = this.customGlbSet !== null;

    if (chapterId === 'study_room') {
      this.activeChapterSet = null;
      if (this.studyRoomGroup) this.studyRoomGroup.visible = !hasCustomGlb;
      this.sunDirection.set(-0.78, 0.5, -0.37).normalize();
      this.scene.background = new THREE.Color(0x161b29);
      this.camera.fov = 40;
      this.camera.updateProjectionMatrix();
      this.controls.maxDistance = 12.0;

      this.puppetRig.root.position.set(-0.22, 0, -1.12);
      this.puppetRig.root.rotation.y = 0;

      let rays = this.godRayCache.get('study_room');
      if (!rays) {
        rays = buildWindowGodRayCones(
          new THREE.Vector3(-3.08, 2.65, -0.35),
          this.sunDirection,
          158299
        );
        this.scene.add(rays.root);
        this.godRayCache.set('study_room', rays);
      }
      rays.root.visible = true;
      this.godRays = rays;

      let audit = this.chapterAuditCache.get('study_room');
      if (!audit) {
        audit = this.studyRoomGroup
          ? auditChapterSetGrounding(
              'study_room',
              this.studyRoomGroup,
              this.studyRoomGroundingRecords
            )
          : {
              chapterId: 'study_room',
              passed: true,
              checkedCount: 0,
              maxErrorM: 0,
              floatingProps: [],
            };
        this.chapterAuditCache.set('study_room', audit);
      }
      this.groundingAudit = audit;
    } else {
      if (this.studyRoomGroup) this.studyRoomGroup.visible = false;
      let built = this.chapterCache.get(chapterId);
      if (!built) {
        built = buildPhase3ChapterSet(chapterId, this.config);
        this.scene.add(built.root);
        this.chapterCache.set(chapterId, built);
      }
      built.root.visible = !hasCustomGlb;
      this.activeChapterSet = built;

      this.sunDirection.copy(built.sunDirection).normalize();
      this.scene.background = new THREE.Color(built.backgroundHex);
      this.camera.fov = built.orbitConfig.fov;
      this.camera.updateProjectionMatrix();
      this.controls.maxDistance = 18.0;

      this.puppetRig.root.position.set(
        built.puppetAnchor[0],
        built.puppetAnchor[1],
        built.puppetAnchor[2]
      );
      this.puppetRig.root.rotation.y = built.puppetYaw;

      let rays = this.godRayCache.get(chapterId);
      if (!rays) {
        rays = buildWindowGodRayCones(built.godRayOrigin, this.sunDirection, 158303);
        this.scene.add(rays.root);
        this.godRayCache.set(chapterId, rays);
      }
      rays.root.visible = true;
      this.godRays = rays;

      let audit = this.chapterAuditCache.get(chapterId);
      if (!audit) {
        audit = auditChapterSetGrounding(chapterId, built.root, built.groundingRecords);
        this.chapterAuditCache.set(chapterId, audit);
      }
      this.groundingAudit = audit;
    }

    // Mount Tier 2 Midground (InstancedMesh < 120 DC) + Tier 3 Background (40m+ painted horizon card)
    let tiers = this.worldTierCache.get(chapterId);
    if (!tiers) {
      tiers = buildWorldDetailTiers(chapterId, this.config, this.sunDirection);
      this.scene.add(tiers.root);
      this.worldTierCache.set(chapterId, tiers);
    }
    tiers.root.visible = !hasCustomGlb;
    this.activeWorldTiers = tiers;

    this.syncAllCelMaterials();
    this.composer.motionBlur.resetHistory();
    if (this.playbackMode === 'sijilmasa_dls60' || this.playbackMode === 'sijilmasa_ch1') {
      this.applyModeSceneVisibility(this.playbackMode);
    }
    return this.groundingAudit;
  }

  private resolveEffectiveSunDirection(): THREE.Vector3 {
    const azRad = THREE.MathUtils.degToRad(this.lightingControls.keyAzimuthDeg);
    const elRad = THREE.MathUtils.degToRad(this.lightingControls.keyElevationDeg);
    if (Math.abs(azRad) <= 1e-4 && Math.abs(elRad) <= 1e-4) {
      return this.effectiveSunDirectionTmp.copy(this.sunDirection).normalize();
    }
    this.sunSphericalTmp.setFromVector3(this.sunDirection);
    this.sunSphericalTmp.theta += azRad;
    this.sunSphericalTmp.phi = THREE.MathUtils.clamp(
      this.sunSphericalTmp.phi - elRad,
      0.08,
      Math.PI * 0.49
    );
    return this.effectiveSunDirectionTmp.setFromSpherical(this.sunSphericalTmp).normalize();
  }

  private resolveEffectiveCelConfig(): LigneClaireLookDevConfig {
    const lc = this.lightingControls;
    return {
      ...this.config,
      keyColor: lc.keyColorOverride ?? this.config.keyColor,
      keyIntensity: THREE.MathUtils.clamp(this.config.keyIntensity * lc.keyIntensity, 0, 3.2),
      rimIntensity: THREE.MathUtils.clamp(this.config.rimIntensity * lc.rimIntensity, 0, 3.2),
      shadowStrength: THREE.MathUtils.clamp(
        this.config.shadowStrength + (1.0 - lc.ambientIntensity) * 0.25,
        0.1,
        1.0
      ),
    };
  }

  private applyRendererLightingState(): void {
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = this.lightingControls.exposure;
    this.renderer.shadowMap.enabled = this.lightingControls.shadowsEnabled;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.shadowMap.needsUpdate = true;

    const baseSunIntensity = this.playbackMode === 'sijilmasa_dls60' ? 2.6 : 2.2;
    this.sunLight.intensity = baseSunIntensity * this.lightingControls.keyIntensity;
    this.sunLight.castShadow = this.lightingControls.shadowsEnabled;
    if (this.lightingControls.keyColorOverride) {
      this.sunLight.color.set(this.lightingControls.keyColorOverride);
    } else {
      this.sunLight.color.setHex(0xffbe73);
    }
  }

  private syncAllCelMaterials(): void {
    const effSun = this.resolveEffectiveSunDirection();
    const effConfig = this.resolveEffectiveCelConfig();
    syncLigneClaireCelUniforms(this.celMaterials, effConfig, effSun);
    if (this.activeChapterSet) {
      syncLigneClaireCelUniforms(this.activeChapterSet.celMaterials, effConfig, effSun);
    }
    if (this.activeWorldTiers) {
      syncLigneClaireCelUniforms(this.activeWorldTiers.celMaterials, effConfig, effSun);
    }
    if (this.customGlbSet) {
      syncLigneClaireCelUniforms(this.customGlbSet.celMaterials, effConfig, effSun);
    }
    if (this.sijilmasaScene) {
      this.sijilmasaScene.syncLookDevConfig(effConfig, effSun);
    }
    this.puppetRig.syncLookDevConfig(effConfig, effSun);
  }

  /** Switches active Phase 3 procedural architectural chapter set and runs zero-floating audit. */
  public setChapterSet(chapterId: ChapterSetId): ChapterGroundingAudit {
    this.activeCameraPreset = 'orbit';
    this.freeLook = false;
    this.controls.enabled = false;
    const audit = this.mountChapterSetGeometry(chapterId);
    this.stepFrame(this.currentFrame);
    return audit;
  }

  /** Toggles between 16:9 Cinema Long-Form and 9:16 Vertical Shorts (clamped <=52° vFOV dolly rig). */
  public setAspectMode(mode: AspectFormat): void {
    if (this.aspectMode === mode) return;
    this.aspectMode = mode;
    this.composer.motionBlur.resetHistory();
    this.handleResize();
  }

  public getAspectMode(): AspectFormat {
    return this.aspectMode;
  }

  /** Explicitly sets pixel output resolution (used by Gate 2 headless Playwright CLI workers). */
  public setExplicitRenderResolution(width: number, height: number): void {
    if (this.disposed) return;
    const w = Math.max(64, Math.round(width));
    const h = Math.max(64, Math.round(height));
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.composer.setSize(w, h);
    this.composer.motionBlur.resetHistory();
    this.renderCurrentFrame();
  }

  public setCapture16BitMode(enabled: boolean): void {
    this.capture16BitMode = enabled;
    this.renderCurrentFrame();
  }

  public setLutStrength(strength: number): void {
    this.lutStrength = THREE.MathUtils.clamp(strength, 0, 1);
    this.renderCurrentFrame();
  }

  public getLutStrength(): number {
    return this.lutStrength;
  }

  public setDuotoneMood(selection: DuotoneMoodSelection): void {
    this.duotoneSelection = selection;
    this.renderCurrentFrame();
  }

  public getDuotoneMoodSelection(): DuotoneMoodSelection {
    return this.duotoneSelection;
  }

  public setDuotoneStrength(strength: number): void {
    this.duotoneStrength = THREE.MathUtils.clamp(strength, 0, 1);
    this.renderCurrentFrame();
  }

  public getDuotoneStrength(): number {
    return this.duotoneStrength;
  }

  public setFlowBackgroundPack(pack: FlowScenePack | null): void {
    this.flowBackgroundPack = pack;
    if (this.sijilmasaScene) {
      this.sijilmasaScene.setFlowBackgroundPack(pack);
      this.renderCurrentFrame();
    }
  }

  public setShotOverride(shotId: string, patch: Partial<ShotCameraOverride>): void {
    const prev = this.shotOverrides[shotId] ?? {};
    this.shotOverrides = {
      ...this.shotOverrides,
      [shotId]: { ...prev, ...patch },
    };
    this.composer.motionBlur.resetHistory();
    this.renderCurrentFrame();
  }

  public getShotOverrides(): ShotOverrideMap {
    return { ...this.shotOverrides };
  }

  public resetShotOverrides(): void {
    this.shotOverrides = {};
    this.sijilmasaCameraDynamics = { ...DEFAULT_SIJILMASA_CAMERA_DYNAMICS };
    this.composer.motionBlur.resetHistory();
    this.renderCurrentFrame();
  }

  public setSijilmasaCameraDynamics(patch: Partial<SijilmasaCameraDynamics>): void {
    this.sijilmasaCameraDynamics = {
      cameraPunch: THREE.MathUtils.clamp(
        patch.cameraPunch ?? this.sijilmasaCameraDynamics.cameraPunch,
        0,
        2
      ),
      shakeIntensity: THREE.MathUtils.clamp(
        patch.shakeIntensity ?? this.sijilmasaCameraDynamics.shakeIntensity,
        0,
        2
      ),
    };
    this.composer.motionBlur.resetHistory();
    this.renderCurrentFrame();
  }

  public getSijilmasaCameraDynamics(): SijilmasaCameraDynamics {
    return { ...this.sijilmasaCameraDynamics };
  }

  // --- Spark Gaussian Splat Layer Controls (Pass B) ---
  public setSplatVisible(visible: boolean): void {
    this.prevSplatVisibleBeforeSijilmasa = visible;
    if (this.playbackMode === 'sijilmasa_dls60' || this.playbackMode === 'sijilmasa_ch1') {
      this.splatLayer.setVisible(false);
      this.renderCurrentFrame();
      return;
    }
    this.splatLayer.setVisible(visible);
    this.renderCurrentFrame();
  }

  public setSplatTransform(opts: { scale?: number; offsetY?: number; offsetZ?: number }): void {
    this.splatLayer.setTransform(opts);
    this.renderCurrentFrame();
  }

  public async loadSplatFile(file: File): Promise<ActiveSplatInfo> {
    const info = await this.splatLayer.loadSplatFile(file);
    await this.splatLayer.waitForDeterministicSort(this.camera);
    this.renderCurrentFrame();
    return info;
  }

  public clearUploadedSplat(): ActiveSplatInfo {
    const info = this.splatLayer.clearUploadedSplat();
    this.renderCurrentFrame();
    return info;
  }

  public getSplatInfo(): ActiveSplatInfo {
    return this.splatLayer.getInfo();
  }

  // --- Audio-Driven Arabic VO Envelope Controls ---
  public setAudioEnvelope(envelope: AudioDrivenEnvelopeJson | null): void {
    this.audioEnvelope = envelope;
    this.renderCurrentFrame();
  }

  public setAudioDrivenEnabled(enabled: boolean): void {
    this.audioDrivenEnabled = enabled;
    this.renderCurrentFrame();
  }

  public getAudioEnvelope(): AudioDrivenEnvelopeJson | null {
    return this.audioEnvelope;
  }

  public getMemoryStats(): CinemaMemorySnapshot {
    const residentChapters: ChapterSetId[] = [
      ...Array.from(this.chapterCache.keys()),
      ...(this.activeChapterId === 'study_room' ? (['study_room'] as ChapterSetId[]) : []),
    ];
    return {
      geometries: this.renderer.info.memory.geometries,
      textures: this.renderer.info.memory.textures,
      drawCalls: this.renderer.info.render.calls,
      residentChapters,
      evictionsCount: this.chapterEvictionsCount,
    };
  }

  /** Switches between auto chapter-matched cast or a pinned historical SVG puppet character. */
  public setPuppetCast(selection: PuppetCastSelection): void {
    this.puppetCastSelection = selection;
    this.activatePuppetForChapter(this.activeChapterId);
    if (this.activeChapterSet) {
      this.puppetRig.root.position.set(
        this.activeChapterSet.puppetAnchor[0],
        this.activeChapterSet.puppetAnchor[1],
        this.activeChapterSet.puppetAnchor[2]
      );
      this.puppetRig.root.rotation.y = this.activeChapterSet.puppetYaw;
    } else {
      this.puppetRig.root.position.set(-0.22, 0, -1.12);
      this.puppetRig.root.rotation.y = 0;
    }
    this.puppetRig.syncLookDevConfig(this.config, this.sunDirection);
    this.renderCurrentFrame();
  }

  public getPuppetCastSelection(): PuppetCastSelection {
    return this.puppetCastSelection;
  }

  public getActivePuppetCastId(): PuppetCastId {
    return this.puppetRig.castId;
  }

  /** Hot-loads a Blender-exported `.glb` (including Draco + Color_ID vertex paint) onto the stage. */
  public async loadBlenderGlbSet(file: File): Promise<LoadedGlbSetInfo> {
    const loaded = await loadBlenderGlbAsLigneClaireSet(
      file,
      file.name,
      this.config,
      this.sunDirection
    );
    if (this.disposed) {
      loaded.dispose();
      return loaded.info;
    }
    if (this.customGlbSet) {
      this.scene.remove(this.customGlbSet.root);
      this.customGlbSet.dispose();
    }
    this.customGlbSet = loaded;
    this.scene.add(loaded.root);

    if (this.studyRoomGroup) this.studyRoomGroup.visible = false;
    for (const cached of this.chapterCache.values()) {
      cached.root.visible = false;
    }
    for (const tiers of this.worldTierCache.values()) {
      tiers.root.visible = false;
    }

    this.syncAllCelMaterials();
    this.composer.motionBlur.resetHistory();
    this.renderCurrentFrame();
    return loaded.info;
  }

  public clearCustomGlbSet(): void {
    if (!this.customGlbSet) return;
    this.scene.remove(this.customGlbSet.root);
    this.customGlbSet.dispose();
    this.customGlbSet = null;
    this.mountChapterSetGeometry(this.activeChapterId);
    this.renderCurrentFrame();
  }

  public getCustomGlbInfo(): LoadedGlbSetInfo | null {
    return this.customGlbSet?.info ?? null;
  }

  private ensureSijilmasaScene(): SijilmasaDls60Scene {
    if (!this.sijilmasaScene) {
      this.sijilmasaScene = new SijilmasaDls60Scene(this.config, this.sunDirection, () => {
        if (!this.disposed && !this.contextLost) {
          this.renderCurrentFrame();
        }
      });
      this.sijilmasaScene.root.visible = false;
      this.sijilmasaScene.setFlowBackgroundPack(this.flowBackgroundPack);
      this.scene.add(this.sijilmasaScene.root);
    }
    return this.sijilmasaScene;
  }

  private disposeSijilmasaShortScene(): void {
    if (!this.sijilmasaScene) return;
    this.scene.remove(this.sijilmasaScene.root);
    this.sijilmasaScene.dispose();
    this.sijilmasaScene = null;
  }

  private applyModeSceneVisibility(mode: StagePlaybackMode): void {
    const isSijilmasaDls = mode === 'sijilmasa_dls60';
    const isSijilmasaCh1 = mode === 'sijilmasa_ch1';

    if (!isSijilmasaCh1 && this.chapter1Controller.getTelemetry().active) {
      this.chapter1Controller.unload();
      this.scene.fog = null;
    }

    // Completely unmount and dispose the 83s Short scene group whenever not in sijilmasa_dls60
    if (!isSijilmasaDls && this.sijilmasaScene) {
      this.disposeSijilmasaShortScene();
    }

    if (isSijilmasaCh1) {
      if (this.studyRoomGroup) this.studyRoomGroup.visible = false;
      for (const cached of this.chapterCache.values()) cached.root.visible = false;
      for (const tiers of this.worldTierCache.values()) tiers.root.visible = false;
      for (const rays of this.godRayCache.values()) rays.root.visible = false;
      if (this.customGlbSet) this.customGlbSet.root.visible = false;
      for (const rig of this.puppetCache.values()) rig.root.visible = false;
      this.fxSystem.root.visible = false;
      if (this.splatLayer.getInfo().visible) {
        this.prevSplatVisibleBeforeSijilmasa = true;
        this.splatLayer.setVisible(false);
      }
      this.sunLight.visible = false;
      this.applyRendererLightingState();
      if (this.camera.near !== 0.08 || this.camera.far !== 160) {
        this.camera.near = 0.08;
        this.camera.far = 160;
        this.camera.updateProjectionMatrix();
      }
      this.controls.minDistance = 0.6;
      this.controls.maxDistance = 32.0;
    } else if (isSijilmasaDls) {
      const sScene = this.ensureSijilmasaScene();
      sScene.root.visible = true;
      if (this.studyRoomGroup) this.studyRoomGroup.visible = false;
      for (const cached of this.chapterCache.values()) cached.root.visible = false;
      for (const tiers of this.worldTierCache.values()) tiers.root.visible = false;
      for (const rays of this.godRayCache.values()) rays.root.visible = false;
      if (this.customGlbSet) this.customGlbSet.root.visible = false;
      for (const rig of this.puppetCache.values()) rig.root.visible = false;
      this.fxSystem.root.visible = false;
      if (this.splatLayer.getInfo().visible) {
        this.prevSplatVisibleBeforeSijilmasa = true;
        this.splatLayer.setVisible(false);
      }
      this.sunLight.visible = true;
      this.applyRendererLightingState();
      if (this.camera.near !== 0.15 || this.camera.far < 175) {
        this.camera.near = 0.15;
        this.camera.far = 180;
        this.camera.updateProjectionMatrix();
      }
      this.controls.minDistance = 2.0;
      this.controls.maxDistance = 28.0;
    } else {
      this.fxSystem.root.visible = true;
      this.sunLight.visible = true;
      this.applyRendererLightingState();
      this.splatLayer.setVisible(this.prevSplatVisibleBeforeSijilmasa);
      if (this.camera.near !== 0.15 || this.camera.far !== 72) {
        this.camera.near = 0.15;
        this.camera.far = 72;
        this.camera.updateProjectionMatrix();
      }
      this.controls.minDistance = 2.0;
      this.controls.maxDistance = 14.0;
      if (this.customGlbSet) {
        this.customGlbSet.root.visible = true;
      } else {
        this.mountChapterSetGeometry(this.activeChapterId);
      }
    }
  }

  public setPlaybackMode(mode: StagePlaybackMode): void {
    if (mode === 'sijilmasa_ch1') {
      this.loadRegisteredChapter(this.activeRegisteredChapterId);
      return;
    }
    this.playbackMode = mode;
    this.activeCameraPreset = 'orbit';
    this.freeLook = false;
    this.controls.enabled = false;
    this.applyModeSceneVisibility(mode);
    this.composer.motionBlur.resetHistory();
    const maxF =
      mode === 'sijilmasa_dls60'
        ? SIJILMASA_DLS60_TOTAL_FRAMES
        : mode === 'sequence'
          ? PHASE4_TOTAL_FRAMES
          : PHASE1_TOTAL_FRAMES;
    const clamped = Math.max(0, Math.min(maxF, this.currentFrame));
    this.stepFrame(clamped);
  }

  /** Loads a registered procedural chapter (e.g. 'sijilmasa-ch1') into the Look-Dev Ph viewport. */
  public loadRegisteredChapter(chapterId: string): Phase1StepDiagnostics {
    const resolvedId = REGISTERED_CHAPTERS[chapterId] ? chapterId : SIJILMASA_CH1_ID;
    this.activeRegisteredChapterId = resolvedId;
    this.playbackMode = 'sijilmasa_ch1';
    this.activeCameraPreset = 'orbit';
    this.freeLook = false;
    this.controls.enabled = false;
    this.chapter1TimeSec = 0;
    this.currentFrame = 0;
    this.applyModeSceneVisibility('sijilmasa_ch1');
    this.composer.motionBlur.resetHistory();
    return this.stepChapterTime(0);
  }

  /** Deterministically evaluates & renders the active Chapter 1 scene at exact `timeSec` through LigneClaireComposer. */
  public stepChapterTime(timeSec: number): Phase1StepDiagnostics {
    if (this.playbackMode !== 'sijilmasa_ch1') {
      this.playbackMode = 'sijilmasa_ch1';
      this.applyModeSceneVisibility('sijilmasa_ch1');
    } else if (
      this.sijilmasaScene !== null ||
      (this.studyRoomGroup && this.studyRoomGroup.visible) ||
      this.sunLight.visible
    ) {
      this.applyModeSceneVisibility('sijilmasa_ch1');
    }

    const reg = REGISTERED_CHAPTERS[this.activeRegisteredChapterId] ?? REGISTERED_CHAPTERS[SIJILMASA_CH1_ID];
    const clampedT = Math.max(0, Math.min(reg.durationSec, Number.isFinite(timeSec) ? timeSec : 0));
    this.chapter1TimeSec = clampedT;
    const safeFrame = Math.max(
      0,
      Math.min(SIJILMASA_CH1_TOTAL_FRAMES, Math.round(clampedT * SIJILMASA_CH1_FPS))
    );
    this.currentFrame = safeFrame;

    this.applyRendererLightingState();

    const { telemetry, isCutFrame } = this.chapter1Controller.syncAtTime(
      reg.chapterId,
      clampedT,
      this.camera,
      {
        freeLookOrbit: this.freeLook,
        keyIntensity: this.config.keyIntensity,
        shadowStrength: this.config.shadowStrength,
        rimIntensity: this.config.rimIntensity,
        lightShaftIntensity: this.config.lightShaftIntensity,
        lighting: this.lightingControls,
      }
    );

    if (isCutFrame) {
      this.composer.motionBlur.resetHistory();
    }

    if (this.freeLook) {
      this.controls.update();
    } else {
      // Keep OrbitControls target aligned with camera forward axis for seamless free-look takeover
      const forward = new THREE.Vector3(0, 0, -4).applyQuaternion(this.camera.quaternion);
      this.controls.target.copy(this.camera.position).add(forward);
    }

    const effectiveDuotone: NannuflayDuotoneMoodId =
      this.duotoneSelection === 'auto' ? 'none' : this.duotoneSelection;
    const lanternWarmth =
      telemetry.sceneId === 'SH15_baghdad_skeptics' || telemetry.sceneId === 'SH07_unfolding_sakk'
        ? 0.18
        : 0.0;

    if (!this.contextLost) {
      this.composer.render(
        this.renderer,
        this.scene,
        this.camera,
        this.config,
        safeFrame,
        null,
        {
          splatLayer: null,
          lanternWarmth,
          lutStrength: this.lutStrength,
          duotoneMood: effectiveDuotone,
          duotoneStrength: this.duotoneStrength,
          ditherBitDepth: this.capture16BitMode ? 10 : 8,
          capture16Bit: this.capture16BitMode,
        }
      );
    }

    const mem = this.getMemoryStats();
    const hFovDeg = THREE.MathUtils.radToDeg(
      2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(this.camera.fov) * 0.5) * this.camera.aspect)
    );

    return {
      phase: 'phase4_choreographed_timeline',
      playbackMode: this.playbackMode,
      chapterId: this.activeChapterId,
      shotId: 'single_set',
      shotLabel: telemetry.label || 'Sijilmasa Ch.1',
      isCutFrame,
      cameraPreset: 'orbit',
      groundingPassed: true,
      floatingPropCount: 0,
      frame: safeFrame,
      totalFrames: SIJILMASA_CH1_TOTAL_FRAMES,
      fps: SIJILMASA_CH1_FPS,
      puppetFps: SIJILMASA_CH1_FPS,
      puppetCastId: this.puppetRig.castId,
      puppetFrame12: safeFrame,
      puppetEyeState: 'open',
      puppetMouthShape: 'closed',
      puppetArmTapImpact: 0,
      fxRain: 0,
      fxSmoke: 0,
      fxSparks: 0,
      voCueArabic: '',
      voCueEnglish: `${telemetry.label} · ${telemetry.startSec.toFixed(2)}s–${telemetry.endSec.toFixed(2)}s · ${telemetry.meshCount} meshes`,
      timeSec: Number(clampedT.toFixed(4)),
      cameraPos: [
        Number(this.camera.position.x.toFixed(3)),
        Number(this.camera.position.y.toFixed(3)),
        Number(this.camera.position.z.toFixed(3)),
      ],
      cameraTarget: [
        Number(this.controls.target.x.toFixed(3)),
        Number(this.controls.target.y.toFixed(3)),
        Number(this.controls.target.z.toFixed(3)),
      ],
      bloomThreshold: this.config.bloomThreshold,
      motionBlurStrength: this.config.motionBlurStrength,
      aspectMode: this.aspectMode,
      cameraVFovDeg: Number(this.camera.fov.toFixed(2)),
      cameraHFovDeg: Number(hFovDeg.toFixed(2)),
      portraitVFovClamped: this.camera.fov <= 52,
      portraitDollyOffsetM: 0,
      shadowWorldUnitsPerTexel: 0.015,
      splatVisible: false,
      splatCount: 0,
      splatByteLength: 0,
      drawCalls: mem.drawCalls,
      memoryGeometries: mem.geometries,
      memoryTextures: mem.textures,
      residentChapters: mem.residentChapters,
      audioAmplitude: 0,
      audioSpeechOnset: false,
      duotoneMood: effectiveDuotone,
      chapter1Id: telemetry.chapterId,
      chapter1SceneId: telemetry.sceneId,
      chapter1SceneIndex: telemetry.sceneIndex,
      chapter1MeshCount: telemetry.meshCount,
    };
  }

  public getChapter1Telemetry(): ChapterFrameTelemetry {
    return this.chapter1Controller.getTelemetry();
  }

  public getPlaybackMode(): StagePlaybackMode {
    return this.playbackMode;
  }

  public updateFxMultipliers(next: Partial<StageFxMultipliers>): void {
    this.fxMultipliers = { ...this.fxMultipliers, ...next };
    this.renderCurrentFrame();
  }

  public getChapterSetId(): ChapterSetId {
    return this.activeChapterId;
  }

  public getActiveStillPresets(): ZoomedStillPreset[] {
    return this.activeChapterSet ? this.activeChapterSet.stillPresets : STUDY_ROOM_STILL_PRESETS;
  }

  public getCameraPreset(): CameraPresetMode {
    return this.activeCameraPreset;
  }

  public getChapterGroundingAudit(): ChapterGroundingAudit {
    return this.groundingAudit;
  }

  public getActiveChapterMeta(): {
    id: ChapterSetId;
    label: string;
    subtitle: string;
    bpyScriptPath: string;
  } {
    if (this.activeChapterSet) {
      return {
        id: this.activeChapterSet.id,
        label: this.activeChapterSet.label,
        subtitle: this.activeChapterSet.subtitle,
        bpyScriptPath: this.activeChapterSet.bpyScriptPath,
      };
    }
    return {
      id: 'study_room',
      label: 'Phase 1–2 Study Room',
      subtitle: 'Arched Window Shaft · Scholar Desk · 12fps Puppet',
      bpyScriptPath: 'Inline Phase 1–2 Look-Dev Room',
    };
  }

  /** Locks onto a zoomed still camera angle (or resumes 5s 24fps orbit) for Phase 3 Gate inspection. */
  public setCameraPreset(preset: CameraPresetMode): void {
    this.activeCameraPreset = preset;
    if (preset !== 'orbit') {
      this.freeLook = false;
      this.controls.enabled = false;
    } else {
      const fov = this.activeChapterSet ? this.activeChapterSet.orbitConfig.fov : 40;
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    this.composer.motionBlur.resetHistory();
    this.stepFrame(this.currentFrame);
  }

  public setFreeLook(enabled: boolean): void {
    this.freeLook = enabled;
    this.controls.enabled = enabled;
    if (enabled) {
      this.activeCameraPreset = 'orbit';
    }
    this.composer.motionBlur.resetHistory();
    if (!enabled) {
      this.stepFrame(this.currentFrame);
    }
  }

  public setShowPuppet(visible: boolean): void {
    this.showPuppet = visible;
    this.puppetRig.root.visible =
      visible && this.playbackMode !== 'sijilmasa_dls60' && this.playbackMode !== 'sijilmasa_ch1';
    this.renderCurrentFrame();
  }

  public updateConfig(next: Partial<LigneClaireLookDevConfig>): void {
    this.config = { ...this.config, ...next };
    this.syncAllCelMaterials();
    this.renderCurrentFrame();
  }

  public updateLightingControls(next: Partial<StageLightingControls>): StageLightingControls {
    this.lightingControls = { ...this.lightingControls, ...next };
    this.applyRendererLightingState();
    this.syncAllCelMaterials();
    this.renderCurrentFrame();
    return { ...this.lightingControls };
  }

  public getLightingControls(): StageLightingControls {
    return { ...this.lightingControls };
  }

  public resetLightingControls(): StageLightingControls {
    this.lightingControls = { ...DEFAULT_STAGE_LIGHTING_CONTROLS };
    this.applyRendererLightingState();
    this.syncAllCelMaterials();
    this.renderCurrentFrame();
    return { ...this.lightingControls };
  }

  /**
   * Async deterministic frame-step for Gate 1 & Gate 2 Playwright capture:
   * awaits Spark's Gaussian Splat sort/accumulation before rendering the final frame.
   */
  public async stepFrameAsync(frame: number): Promise<Phase1StepDiagnostics> {
    this.stepFrame(frame);
    await this.splatLayer.waitForDeterministicSort(this.camera);
    return this.stepFrame(frame);
  }

  /**
   * Deterministic frame stepping (`window.__STEP__(frame)`):
   * - Dual-Spline CatmullRomCurve3 camera + cubic-bezier speed ramps
   * - Clamped <=52° vFOV 9:16 dolly framing solver
   * - Texel-snapped directional shadows (zero shadow swimming)
   * - Two-pass Pass A (Opaque + Sobel) -> Pass B (`@sparkjsdev/spark` depth-tested splats) -> Pass C (Unified ACES/LUT/Blue-Noise)
   */
  public stepFrame(frame: number): Phase1StepDiagnostics {
    if (this.playbackMode === 'sijilmasa_ch1') {
      const safeCh1Frame = Math.max(
        0,
        Math.min(SIJILMASA_CH1_TOTAL_FRAMES, Math.round(Number.isFinite(frame) ? frame : 0))
      );
      return this.stepChapterTime(safeCh1Frame / SIJILMASA_CH1_FPS);
    }
    const isSijilmasa = this.playbackMode === 'sijilmasa_dls60';
    const isSequence = this.playbackMode === 'sequence';
    const maxFrames = isSijilmasa
      ? SIJILMASA_DLS60_TOTAL_FRAMES
      : isSequence
        ? PHASE4_TOTAL_FRAMES
        : PHASE1_TOTAL_FRAMES;
    const safeFrame = Math.max(
      0,
      Math.min(maxFrames, Math.round(Number.isFinite(frame) ? frame : 0))
    );
    this.currentFrame = safeFrame;
    const timeSec =
      safeFrame /
      (isSijilmasa
        ? SIJILMASA_DLS60_TRANSPORT_FPS
        : isSequence
          ? PHASE4_FPS
          : PHASE1_FPS);
    const activeAudioEnv = this.audioDrivenEnabled ? this.audioEnvelope : null;

    if (isSijilmasa) {
      const sScene = this.ensureSijilmasaScene();
      if (!sScene.root.visible || (this.studyRoomGroup && this.studyRoomGroup.visible)) {
        this.applyModeSceneVisibility('sijilmasa_dls60');
      }
      const ev = evaluateSijilmasaDls60Frame(
        safeFrame,
        this.aspectMode,
        this.shotOverrides,
        this.sijilmasaCameraDynamics
      );

      // Deterministic Cross-Dissolve (0.3s) source pre-render: capture outgoing shot into Pass C buffer
      if (ev.needsCrossDissolveSource && ev.prevShot && !this.freeLook && !this.contextLost) {
        const prevSrcFrame = Math.max(
          0,
          Math.min(
            SIJILMASA_DLS60_TOTAL_FRAMES,
            Math.round(ev.crossDissolveSourceTimeSec * SIJILMASA_DLS60_TRANSPORT_FPS)
          )
        );
        const prevEv = evaluateSijilmasaDls60Frame(
          prevSrcFrame,
          this.aspectMode,
          this.shotOverrides,
          this.sijilmasaCameraDynamics
        );
        const prevUpdate = sScene.update(prevEv.steppedTimeSec);
        this.sunDirection.copy(prevUpdate.sunDirection);
        this.scene.background = new THREE.Color(prevUpdate.skyHex);
        sScene.syncLookDevConfig(this.config, this.sunDirection);

        if (Math.abs(this.camera.fov - prevEv.cameraFov) > 0.01) {
          this.camera.fov = prevEv.cameraFov;
          this.camera.updateProjectionMatrix();
        }
        this.camera.position.set(prevEv.cameraPos[0], prevEv.cameraPos[1], prevEv.cameraPos[2]);
        this.camTargetTmp.set(
          prevEv.cameraTarget[0],
          prevEv.cameraTarget[1],
          prevEv.cameraTarget[2]
        );
        this.camera.lookAt(this.camTargetTmp);
        if (Math.abs(prevEv.cameraRollRad) > 1e-5) {
          this.camera.rotateZ(prevEv.cameraRollRad);
        }
        this.camera.updateMatrixWorld(true);

        const prevShadowHalf = prevUpdate.setId === 'set3_gate' ? 14.5 : 10.5;
        this.shadowFocusTmp.copy(this.camTargetTmp).multiplyScalar(0.45);
        snapDirectionalShadowFrustum(
          this.sunLight,
          this.sunDirection,
          this.shadowFocusTmp,
          prevShadowHalf,
          20.0
        );

        const prevDuotone: NannuflayDuotoneMoodId =
          this.duotoneSelection === 'auto' ? prevUpdate.mood : this.duotoneSelection;

        this.composer.render(
          this.renderer,
          this.scene,
          this.camera,
          this.config,
          Math.floor(prevEv.steppedTimeSec * SIJILMASA_DLS60_ANIM_FPS),
          null,
          {
            splatLayer: null,
            lanternWarmth: prevUpdate.setId === 'set2_mint' ? 0.45 : 0.0,
            lutStrength: this.lutStrength,
            duotoneMood: prevDuotone,
            duotoneStrength: this.duotoneStrength,
            ditherBitDepth: this.capture16BitMode ? 10 : 8,
            capture16Bit: false,
            captureTransitionSource: true,
          }
        );
      }

      const sUpdate = sScene.update(ev.steppedTimeSec);
      this.sunDirection.copy(sUpdate.sunDirection);
      this.scene.background = new THREE.Color(sUpdate.skyHex);
      this.applyRendererLightingState();
      const effSunDls = this.resolveEffectiveSunDirection();
      sScene.syncLookDevConfig(this.resolveEffectiveCelConfig(), effSunDls);

      let overridePrevVP: THREE.Matrix4 | null = null;
      if (!this.freeLook) {
        this.prevCamProbe.aspect = this.camera.aspect;
        this.prevCamProbe.fov = ev.prevCameraFov;
        this.prevCamProbe.near = this.camera.near;
        this.prevCamProbe.far = this.camera.far;
        this.prevCamProbe.position.set(
          ev.prevCameraPos[0],
          ev.prevCameraPos[1],
          ev.prevCameraPos[2]
        );
        this.camTargetTmp.set(
          ev.prevCameraTarget[0],
          ev.prevCameraTarget[1],
          ev.prevCameraTarget[2]
        );
        this.prevCamProbe.lookAt(this.camTargetTmp);
        if (Math.abs(ev.prevCameraRollRad) > 1e-5) {
          this.prevCamProbe.rotateZ(ev.prevCameraRollRad);
        }
        this.prevCamProbe.updateProjectionMatrix();
        this.prevCamProbe.updateMatrixWorld(true);
        this.prevViewProjTmp.multiplyMatrices(
          this.prevCamProbe.projectionMatrix,
          this.prevCamProbe.matrixWorldInverse
        );
        overridePrevVP = this.prevViewProjTmp;

        if (Math.abs(this.camera.fov - ev.cameraFov) > 0.01) {
          this.camera.fov = ev.cameraFov;
          this.camera.updateProjectionMatrix();
        }
        this.camera.position.set(ev.cameraPos[0], ev.cameraPos[1], ev.cameraPos[2]);
        this.camTargetTmp.set(ev.cameraTarget[0], ev.cameraTarget[1], ev.cameraTarget[2]);
        this.camera.lookAt(this.camTargetTmp);
        if (Math.abs(ev.cameraRollRad) > 1e-5) {
          this.camera.rotateZ(ev.cameraRollRad);
        }
        this.camera.updateMatrixWorld(true);
        this.controls.target.copy(this.camTargetTmp);
      } else {
        this.controls.update();
      }

      const shadowHalfSize = sUpdate.setId === 'set3_gate' ? 14.5 : 10.5;
      this.shadowFocusTmp.copy(this.controls.target).multiplyScalar(0.45);
      const shadowSnap = snapDirectionalShadowFrustum(
        this.sunLight,
        effSunDls,
        this.shadowFocusTmp,
        shadowHalfSize,
        20.0
      );

      const effectiveDuotone: NannuflayDuotoneMoodId =
        this.duotoneSelection === 'auto' ? sUpdate.mood : this.duotoneSelection;

      if (!this.contextLost) {
        this.composer.render(
          this.renderer,
          this.scene,
          this.camera,
          this.config,
          Math.floor(ev.steppedTimeSec * SIJILMASA_DLS60_ANIM_FPS),
          overridePrevVP,
          {
            splatLayer: null,
            lanternWarmth: sUpdate.setId === 'set2_mint' ? 0.45 : 0.0,
            lutStrength: this.lutStrength,
            duotoneMood: effectiveDuotone,
            duotoneStrength: this.duotoneStrength,
            ditherBitDepth: this.capture16BitMode ? 10 : 8,
            capture16Bit: this.capture16BitMode,
            transitionMode: this.freeLook ? 0 : ev.transitionMode,
            transitionProgress: this.freeLook ? 1.0 : ev.transitionProgress,
          }
        );
      }

      const mem = this.getMemoryStats();
      return {
        phase: 'phase4_choreographed_timeline',
        playbackMode: this.playbackMode,
        chapterId: this.activeChapterId,
        shotId: 'single_set',
        shotLabel: ev.shot.label,
        isCutFrame: ev.isCutFrame,
        cameraPreset: 'orbit',
        groundingPassed: true,
        floatingPropCount: 0,
        frame: safeFrame,
        totalFrames: maxFrames,
        fps: SIJILMASA_DLS60_TRANSPORT_FPS,
        puppetFps: SIJILMASA_DLS60_ANIM_FPS,
        puppetCastId: this.puppetRig.castId,
        puppetFrame12: Math.floor(ev.steppedTimeSec * SIJILMASA_DLS60_ANIM_FPS),
        puppetEyeState: 'open',
        puppetMouthShape: 'closed',
        puppetArmTapImpact: 0,
        fxRain: 0,
        fxSmoke: 0,
        fxSparks: 0,
        voCueArabic: ev.shot.voCueArabic,
        voCueEnglish: ev.shot.voCueEnglish,
        timeSec: Number(ev.steppedTimeSec.toFixed(4)),
        cameraPos: [
          Number(this.camera.position.x.toFixed(3)),
          Number(this.camera.position.y.toFixed(3)),
          Number(this.camera.position.z.toFixed(3)),
        ],
        cameraTarget: [
          Number(this.controls.target.x.toFixed(3)),
          Number(this.controls.target.y.toFixed(3)),
          Number(this.controls.target.z.toFixed(3)),
        ],
        bloomThreshold: this.config.bloomThreshold,
        motionBlurStrength: this.config.motionBlurStrength,
        aspectMode: this.aspectMode,
        cameraVFovDeg: ev.framing.vFovDeg,
        cameraHFovDeg: ev.framing.hFovDeg,
        portraitVFovClamped: ev.framing.vFovClamped,
        portraitDollyOffsetM: ev.framing.dollyOffsetM,
        shadowWorldUnitsPerTexel: shadowSnap.worldUnitsPerTexel,
        splatVisible: false,
        splatCount: 0,
        splatByteLength: 0,
        drawCalls: mem.drawCalls,
        memoryGeometries: mem.geometries,
        memoryTextures: mem.textures,
        residentChapters: mem.residentChapters,
        audioAmplitude: 0,
        audioSpeechOnset: false,
        duotoneMood: effectiveDuotone,
        sijilmasaSetId: sUpdate.setId,
        sijilmasaShotIndex: ev.shot.index,
      };
    }

    let overridePrevViewProj: THREE.Matrix4 | null = null;
    let shotId: Phase4ShotSpec['id'] | 'single_set' = 'single_set';
    let shotLabel = this.getActiveChapterMeta().label;
    let isCutFrame = false;
    let voCueArabic = '';
    let voCueEnglish = '';
    let fxState: LigneClaire2DFxState;
    let framingSol: DualAspectFramingSolution = {
      pos: [this.camera.position.x, this.camera.position.y, this.camera.position.z],
      target: [this.controls.target.x, this.controls.target.y, this.controls.target.z],
      vFovDeg: this.camera.fov,
      hFovDeg: THREE.MathUtils.radToDeg(
        2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(this.camera.fov) * 0.5) * this.camera.aspect)
      ),
      rawPortraitVFovDeg: this.camera.fov,
      vFovClamped: false,
      dollyOffsetM: 0,
      verticalTrackBiasM: 0,
    };
    let audioSample = evaluateAudioEnvelopeAtFrame(activeAudioEnv, safeFrame);

    if (isSequence) {
      const ev = evaluatePhase4Frame(safeFrame, {
        aspectMode: this.aspectMode,
        audioEnvelope: activeAudioEnv,
      });
      shotId = ev.shot.id;
      shotLabel = ev.shot.label;
      isCutFrame = ev.isCutFrame;
      voCueArabic = ev.shot.voCueArabic;
      voCueEnglish = ev.shot.voCueEnglish;
      framingSol = ev.framing;
      audioSample = ev.audioSample;

      if (ev.shot.chapterId !== this.activeChapterId) {
        this.mountChapterSetGeometry(ev.shot.chapterId);
      }

      if (!this.freeLook) {
        this.prevCamProbe.aspect = this.camera.aspect;
        this.prevCamProbe.fov = ev.prevCameraFov;
        this.prevCamProbe.near = this.camera.near;
        this.prevCamProbe.far = this.camera.far;
        this.prevCamProbe.position.set(
          ev.prevCameraPos[0],
          ev.prevCameraPos[1],
          ev.prevCameraPos[2]
        );
        this.camTargetTmp.set(
          ev.prevCameraTarget[0],
          ev.prevCameraTarget[1],
          ev.prevCameraTarget[2]
        );
        this.prevCamProbe.lookAt(this.camTargetTmp);
        this.prevCamProbe.updateProjectionMatrix();
        this.prevCamProbe.updateMatrixWorld(true);
        this.prevViewProjTmp.multiplyMatrices(
          this.prevCamProbe.projectionMatrix,
          this.prevCamProbe.matrixWorldInverse
        );
        overridePrevViewProj = this.prevViewProjTmp;

        if (Math.abs(this.camera.fov - ev.cameraFov) > 0.01) {
          this.camera.fov = ev.cameraFov;
          this.camera.updateProjectionMatrix();
        }
        this.camera.position.set(ev.cameraPos[0], ev.cameraPos[1], ev.cameraPos[2]);
        this.camTargetTmp.set(ev.cameraTarget[0], ev.cameraTarget[1], ev.cameraTarget[2]);
        this.camera.lookAt(this.camTargetTmp);
        this.controls.target.copy(this.camTargetTmp);
      } else {
        this.controls.update();
      }

      fxState = {
        ...ev.fxState,
        rainIntensity: Math.min(1, ev.fxState.rainIntensity * this.fxMultipliers.rainScale),
        smokeIntensity: Math.min(1, ev.fxState.smokeIntensity * this.fxMultipliers.smokeScale),
        sparkBurst: Math.min(1, ev.fxState.sparkBurst * this.fxMultipliers.sparkScale),
      };
    } else {
      const matchingShot =
        PHASE4_SHOTS.find((s) => s.chapterId === this.activeChapterId) ?? PHASE4_SHOTS[0];

      if (this.activeCameraPreset !== 'orbit' && !this.freeLook) {
        const presets = this.getActiveStillPresets();
        const chosen = presets.find((p) => p.id === this.activeCameraPreset) ?? presets[0];
        framingSol = solveDualAspectFraming({
          basePos: chosen.pos,
          baseTarget: chosen.target,
          baseVFovDeg: chosen.fov,
          subjectTarget: chosen.target,
          subjectRadius: matchingShot.subjectRadius * 0.85,
          aspectMode: this.aspectMode,
          maxExtraDollyM: matchingShot.maxPortraitDollyM,
        });
        if (Math.abs(this.camera.fov - framingSol.vFovDeg) > 0.01) {
          this.camera.fov = framingSol.vFovDeg;
          this.camera.updateProjectionMatrix();
        }
        this.camera.position.set(framingSol.pos[0], framingSol.pos[1], framingSol.pos[2]);
        this.camTargetTmp.set(framingSol.target[0], framingSol.target[1], framingSol.target[2]);
        this.camera.lookAt(this.camTargetTmp);
        this.controls.target.copy(this.camTargetTmp);
        this.camera.updateMatrixWorld(true);
        this.prevViewProjTmp.multiplyMatrices(
          this.camera.projectionMatrix,
          this.camera.matrixWorldInverse
        );
        overridePrevViewProj = this.prevViewProjTmp;
      } else if (!this.freeLook) {
        const evalCam = (tSec: number, pos: THREE.Vector3, tgt: THREE.Vector3) => {
          if (this.activeChapterSet) {
            evaluateChapterOrbitCamera(this.activeChapterSet.orbitConfig, tSec, pos, tgt);
          } else {
            evaluatePhase1OrbitCamera(tSec, pos, tgt);
          }
        };
        const baseOrbitFov = this.activeChapterSet ? this.activeChapterSet.orbitConfig.fov : 40;

        const prevTimeSec = Math.max(0, (safeFrame - 1) / PHASE1_FPS);
        evalCam(prevTimeSec, this.camPosTmp, this.camTargetTmp);
        const prevSol = solveDualAspectFraming({
          basePos: [this.camPosTmp.x, this.camPosTmp.y, this.camPosTmp.z],
          baseTarget: [this.camTargetTmp.x, this.camTargetTmp.y, this.camTargetTmp.z],
          baseVFovDeg: baseOrbitFov,
          subjectTarget: matchingShot.subjectTarget,
          subjectRadius: matchingShot.subjectRadius,
          aspectMode: this.aspectMode,
          maxExtraDollyM: matchingShot.maxPortraitDollyM,
        });
        this.prevCamProbe.aspect = this.camera.aspect;
        this.prevCamProbe.fov = prevSol.vFovDeg;
        this.prevCamProbe.near = this.camera.near;
        this.prevCamProbe.far = this.camera.far;
        this.prevCamProbe.position.set(prevSol.pos[0], prevSol.pos[1], prevSol.pos[2]);
        this.camTargetTmp.set(prevSol.target[0], prevSol.target[1], prevSol.target[2]);
        this.prevCamProbe.lookAt(this.camTargetTmp);
        this.prevCamProbe.updateProjectionMatrix();
        this.prevCamProbe.updateMatrixWorld(true);
        this.prevViewProjTmp.multiplyMatrices(
          this.prevCamProbe.projectionMatrix,
          this.prevCamProbe.matrixWorldInverse
        );
        overridePrevViewProj = this.prevViewProjTmp;

        evalCam(timeSec, this.camPosTmp, this.camTargetTmp);
        framingSol = solveDualAspectFraming({
          basePos: [this.camPosTmp.x, this.camPosTmp.y, this.camPosTmp.z],
          baseTarget: [this.camTargetTmp.x, this.camTargetTmp.y, this.camTargetTmp.z],
          baseVFovDeg: baseOrbitFov,
          subjectTarget: matchingShot.subjectTarget,
          subjectRadius: matchingShot.subjectRadius,
          aspectMode: this.aspectMode,
          maxExtraDollyM: matchingShot.maxPortraitDollyM,
        });
        if (Math.abs(this.camera.fov - framingSol.vFovDeg) > 0.01) {
          this.camera.fov = framingSol.vFovDeg;
          this.camera.updateProjectionMatrix();
        }
        this.camera.position.set(framingSol.pos[0], framingSol.pos[1], framingSol.pos[2]);
        this.camTargetTmp.set(framingSol.target[0], framingSol.target[1], framingSol.target[2]);
        this.camera.lookAt(this.camTargetTmp);
        this.controls.target.copy(this.camTargetTmp);
      } else {
        this.controls.update();
      }

      fxState = {
        rainIntensity: Math.min(1, matchingShot.baseRain * this.fxMultipliers.rainScale),
        smokeIntensity: Math.min(1, matchingShot.baseSmoke * this.fxMultipliers.smokeScale),
        sparkBurst: 0,
        sparkAge: 0,
        smokeOrigin: matchingShot.smokeOrigin,
        sparkOrigin: matchingShot.sparkOrigin,
      };
    }

    // Pillar 4: Texel-Snapped Directional Shadow Frustum (zero shadow swimming on tracking moves!)
    this.applyRendererLightingState();
    const effSunStage = this.resolveEffectiveSunDirection();
    const shadowHalfSize = this.activeChapterId === 'study_room' ? 6.2 : 10.5;
    this.shadowFocusTmp.copy(this.controls.target).multiplyScalar(0.35);
    this.shadowFocusTmp.y = Math.max(0.4, Math.min(2.2, this.shadowFocusTmp.y));
    const shadowSnap = snapDirectionalShadowFrustum(
      this.sunLight,
      effSunStage,
      this.shadowFocusTmp,
      shadowHalfSize,
      this.activeChapterId === 'study_room' ? 14.0 : 16.0
    );

    // Update 12fps-stepped Phase 2 Hero Puppet Rig (auto-driven by Arabic VO JSON when enabled)
    this.puppetRig.root.visible = this.showPuppet;
    const puppetSnap = this.puppetRig.update(
      timeSec,
      this.camera.position,
      audioSample ? audioSample.mouthShape : null
    );

    if (!isSequence && puppetSnap.armTapImpact > 0.15) {
      fxState.sparkBurst = Math.min(1, puppetSnap.armTapImpact * this.fxMultipliers.sparkScale);
      fxState.sparkAge = Math.max(0, Math.min(1, 1 - puppetSnap.armTapImpact));
    }

    this.fxSystem.update(timeSec, this.camera.position, fxState);
    this.godRays.update(timeSec, this.config.lightShaftIntensity);
    this.splatLayer.updateForFrame(timeSec);

    const effectiveDuotone: NannuflayDuotoneMoodId =
      this.duotoneSelection === 'auto' ? 'none' : this.duotoneSelection;

    if (!this.contextLost) {
      this.composer.render(
        this.renderer,
        this.scene,
        this.camera,
        this.config,
        safeFrame,
        overridePrevViewProj,
        {
          splatLayer: this.splatLayer,
          lanternWarmth: audioSample ? audioSample.lanternBoost : 0,
          lutStrength: this.lutStrength,
          duotoneMood: effectiveDuotone,
          duotoneStrength: this.duotoneStrength,
          ditherBitDepth: this.capture16BitMode ? 10 : 8,
          capture16Bit: this.capture16BitMode,
        }
      );
    }

    const splatInfo = this.splatLayer.getInfo();
    const mem = this.getMemoryStats();

    return {
      phase: 'phase4_choreographed_timeline',
      playbackMode: this.playbackMode,
      chapterId: this.activeChapterId,
      shotId,
      shotLabel,
      isCutFrame,
      cameraPreset: this.activeCameraPreset,
      groundingPassed: this.groundingAudit.passed,
      floatingPropCount: this.groundingAudit.floatingProps.length,
      frame: safeFrame,
      totalFrames: maxFrames,
      fps: PHASE4_FPS,
      puppetFps: PUPPET_FPS,
      puppetCastId: this.puppetRig.castId,
      puppetFrame12: puppetSnap.puppetFrame12,
      puppetEyeState: puppetSnap.eyeState,
      puppetMouthShape: puppetSnap.mouthShape,
      puppetArmTapImpact: Number(puppetSnap.armTapImpact.toFixed(3)),
      fxRain: Number(fxState.rainIntensity.toFixed(2)),
      fxSmoke: Number(fxState.smokeIntensity.toFixed(2)),
      fxSparks: Number(fxState.sparkBurst.toFixed(2)),
      voCueArabic,
      voCueEnglish,
      timeSec: Number(timeSec.toFixed(4)),
      cameraPos: [
        Number(this.camera.position.x.toFixed(3)),
        Number(this.camera.position.y.toFixed(3)),
        Number(this.camera.position.z.toFixed(3)),
      ],
      cameraTarget: [
        Number(this.controls.target.x.toFixed(3)),
        Number(this.controls.target.y.toFixed(3)),
        Number(this.controls.target.z.toFixed(3)),
      ],
      bloomThreshold: this.config.bloomThreshold,
      motionBlurStrength: this.config.motionBlurStrength,
      aspectMode: this.aspectMode,
      cameraVFovDeg: framingSol.vFovDeg,
      cameraHFovDeg: framingSol.hFovDeg,
      portraitVFovClamped: framingSol.vFovClamped,
      portraitDollyOffsetM: framingSol.dollyOffsetM,
      shadowWorldUnitsPerTexel: shadowSnap.worldUnitsPerTexel,
      splatVisible: splatInfo.visible,
      splatCount: splatInfo.splatCount,
      splatByteLength: splatInfo.byteLength,
      drawCalls: mem.drawCalls,
      memoryGeometries: mem.geometries,
      memoryTextures: mem.textures,
      residentChapters: mem.residentChapters,
      audioAmplitude: audioSample ? audioSample.amplitude : 0,
      audioSpeechOnset: audioSample ? audioSample.speechOnset : false,
      duotoneMood: effectiveDuotone,
    };
  }

  public renderCurrentFrame(): void {
    if (this.disposed || this.contextLost) return;
    if (this.playbackMode === 'sijilmasa_ch1') {
      this.stepChapterTime(this.chapter1TimeSec);
      return;
    }
    this.stepFrame(this.currentFrame);
  }

  public handleResize(): void {
    if (this.disposed) return;
    const width = Math.max(180, this.container.clientWidth || 1280);
    const height = Math.max(180, this.container.clientHeight || 720);
    const dpr = this.renderer.getPixelRatio();

    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
    this.composer.setSize(Math.round(width * dpr), Math.round(height * dpr));
    this.renderCurrentFrame();
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.resizeObserver.disconnect();
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLostBound);
    this.renderer.domElement.removeEventListener(
      'webglcontextrestored',
      this.handleContextRestoredBound
    );
    this.controls.dispose();
    this.splatLayer.dispose();
    this.composer.dispose();
    for (const rig of this.puppetCache.values()) {
      rig.dispose();
    }
    this.puppetCache.clear();
    this.fxSystem.dispose();
    for (const rays of this.godRayCache.values()) {
      rays.dispose();
    }
    this.godRayCache.clear();
    for (const tiers of this.worldTierCache.values()) {
      tiers.dispose();
    }
    this.worldTierCache.clear();
    this.activeWorldTiers = null;
    for (const cached of this.chapterCache.values()) {
      cached.dispose();
    }
    this.chapterCache.clear();
    this.activeChapterSet = null;
    if (this.customGlbSet) {
      this.customGlbSet.dispose();
      this.customGlbSet = null;
    }
    this.disposeSijilmasaShortScene();
    this.chapter1Controller.dispose();
    this.textures.dispose();
    for (const g of this.ownedGeometries) g.dispose();
    for (const m of this.celMaterials) m.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
    if (typeof window !== 'undefined') {
      if (this.prevStepFn) {
        window.__STEP__ = this.prevStepFn;
      } else {
        delete window.__STEP__;
      }
      if (this.prevCinemaApi) {
        window.__CINEMA_API__ = this.prevCinemaApi;
      } else {
        delete window.__CINEMA_API__;
      }
    }
  }
}
