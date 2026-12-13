import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type {
  BeatLightingConfig,
  BeatWeatherConfig,
  CameraPose,
  ChannelPreset,
  DofDebugViewMode,
  EngineFeatureFlags,
  EnvironmentArchetype,
  HeadTreatment,
  PointCloudConfig,
  SceneInspectorOverrides,
  StyleMode,
  StyleOverrideState,
  UniversalBeat,
  UniversalTimeline,
} from '../types/story3d';
import {
  resolveEffectiveChannelConfig,
  resolveEngineFeatureFlags,
} from './channelPresets';
import {
  cssHexToNumber,
  resolveBeatLighting,
  resolveBeatVfx,
  resolveBeatWeather,
} from './sceneConfigResolvers';
import {
  ChannelMaterialSystem,
  type MaterialSystemDebugStats,
} from './celMaterials';
import {
  buildEnvironmentSet3D,
  setActiveEnvironment,
  updateEnvironment3D,
  type EnvironmentSet3D,
} from './environmentBuilder';
import {
  setCharacterHeadTreatment,
  type CharacterRig3D,
} from './characterBuilder';
import {
  actorPlacementToCharacterSpec,
  buildStyledCharacterInternal,
  disposeCharacterGroup,
  updateStyledCharacterRig,
} from './characterStyleSystem';
import { resolveCharacterStyle } from './characterStyleProfiles';
import {
  emitStyleChanged,
  getStylePlugin,
  resolvePluginId,
} from '../styles/stylePlugin';
import {
  auditStageCharacters,
  type CharacterStyleAuditReport,
} from '../engine/characterStyleQa';
import {
  type BuiltStyleCharacter,
  type BuiltStyleEnvironment,
  type BuiltStyleLightingRig,
  type BuiltStyleMaterials,
  type StyleCharacterPoseState,
  type StyleLightingState,
  type StylePack,
  type StylePackId,
} from '../styles/stylePack';
import { resolveStylePack } from '../styles/stylePackRegistry';
import type { FlowScenePack } from '../api/flowPackClient';
import {
  RELIT_CAMERA_BASE_Z,
  RELIT_CAMERA_FOV_DEG,
  RELIT_CAMERA_TARGET_Z,
  type RelitChiaroscuroController,
} from '../styles/relit-chiaroscuro';
import {
  sanitizeRelitLookConfig,
  type RelitLookConfig,
} from '../styles/relit-chiaroscuro/lookDevConfig';
import {
  SAHARA_CAMERA_BASE_Z,
  SAHARA_CAMERA_FOV_DEG,
  SAHARA_CAMERA_TARGET_Z,
  type SaharaNocturneController,
  type SaharaSequenceEvalResult,
} from '../styles/sahara-nocturne';
import {
  applySaharaMoodOverride,
  resolveFlowSequenceAtTime,
  sanitizeSaharaConfig,
  type FlowSceneSequenceItem,
  type SaharaNocturneConfig,
} from '../styles/sahara-nocturne/moodPresets';
import { buildProp3D, updateProp3D, type PropRig3D } from './propBuilder';
import {
  applyStopMotionTransformModifier,
  clampStopMotionCameraFov,
  resolveStopMotionConfig,
  stepTime,
} from '../animation/stopMotionModifier';
import {
  sanitizeMoroccanStyleControls,
  type MoroccanStyleControls,
} from '../styles/moroccan-kitchen-stopmo/controls';
import { attachGlbAssetIfPresent } from '../assets/assetLoader';
import { CameraPathVisualizer3D } from './cameraPathVisualizer';
import { WeatherSystem3D } from './weatherSystem3d';
import {
  DEFAULT_POINT_CLOUD_CONFIG,
  PointCloudRenderer,
  type PointCloudStats,
} from './PointCloudRenderer';
import { PhysicalDofPass } from './dofPass';
import { PixelArtRenderPass } from './pixelRenderPipeline';
import { PixelCameraSnapper, type CameraSnapResult } from './pixelCameraSnap';
import { PlanarWetReflectionSystem } from './planarWetReflection';
import {
  disposeSharedPixelNormalMaps,
  upgradeSceneMaterialsToPixelArt,
} from './pixelShadingUpgrade';
import {
  HeroFocusTracker,
  computeTightCameraNearFar,
  resolveBeatPhysicalCamera,
} from './focusTracker';
import { DepthAtmosphereLayer3D } from './depthAtmosphereLayer';
import { evaluateUniversalCameraInto } from './easing';
import { findBeatIndexAtTime } from '../data/scriptLibrary';
import { clamp, lerp } from '../ink_engine/prng';
import { detectSoftwareWebGL, scheduleAfterDrawFence } from '../core/webglGuards';

const _camPos = new THREE.Vector3();
const _camTarget = new THREE.Vector3();
const _tmpColorA = new THREE.Color();
const _tmpColorB = new THREE.Color();
const _tmpFogColor = new THREE.Color();
const _warmTint = new THREE.Color(0xffb44c);
const _coolTint = new THREE.Color(0x3a70b8);
const _moodMist = new THREE.Color(0x88a4bd);
const _moodStorm = new THREE.Color(0x0b1626);
const _moodGolden = new THREE.Color(0xd99b4e);
const _moodAmberDust = new THREE.Color(0xb8763b);
const _black = new THREE.Color(0x05070c);

function disposeObjectGeometries(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.LineSegments) {
      obj.geometry?.dispose();
    }
  });
}

/**
 * Multi-Channel 3D Shorts Stage Engine.
 * Drives any UniversalTimeline script through any of the 10 ChannelPresets with:
 * - Decoupled base `styleMode` (shader, outlines, head treatment)
 * - Per-beat Lighting, Weather, and VFX (with independent live preview overrides)
 * - Procedural 3D Camera Path Visualizer (auto-hidden during MP4 export)
 * - Procedural 3D Weather Particles (rain streaks, snow, dust)
 */
export class StoryStage3D {
  public readonly isSoftwareGl: boolean;
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly controls: OrbitControls;

  private readonly container: HTMLElement;
  private readonly matSys: ChannelMaterialSystem;
  private readonly envSet: EnvironmentSet3D;
  private readonly dynamicActorsGroup: THREE.Group;
  private readonly dynamicPropsGroup: THREE.Group;
  private readonly stylePackRoot: THREE.Group;
  private readonly stylePackActorsGroup: THREE.Group;
  private activeStylePackSession: {
    styleId: StylePackId;
    pack: StylePack;
    setId: EnvironmentArchetype;
    seed: number;
    materials: BuiltStyleMaterials;
    environment: BuiltStyleEnvironment;
    lightingRig: BuiltStyleLightingRig;
    actors: Array<{ id: string; built: BuiltStyleCharacter }>;
    actorSignature: string;
  } | null = null;
  private readonly cameraPathViz: CameraPathVisualizer3D;
  private readonly weatherSys: WeatherSystem3D;
  private readonly pointCloud: PointCloudRenderer;
  private readonly dofPass: PhysicalDofPass;
  private readonly pixelPass: PixelArtRenderPass;
  private readonly pixelCameraSnapper: PixelCameraSnapper;
  private readonly wetReflection: PlanarWetReflectionSystem;
  private readonly focusTracker: HeroFocusTracker;
  private readonly depthAtmosphere: DepthAtmosphereLayer3D;
  private readonly _renderSize = new THREE.Vector2();
  private lastFocusDistanceM = 8.0;
  private wetGroundActive = false;
  private pixelPipelineActive = false;

  private readonly keyLight: THREE.DirectionalLight;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly rimLight: THREE.DirectionalLight;
  private readonly fog: THREE.FogExp2;
  private readonly envRT: THREE.WebGLRenderTarget;
  private readonly defaultToneMapping: THREE.ToneMapping = THREE.ACESFilmicToneMapping;
  private readonly defaultToneMappingExposure = 1.06;

  private activeActors: Array<{ id: string; rig: CharacterRig3D }> = [];
  private activeProps: Array<{ id: string; rig: PropRig3D }> = [];
  private lastActorSignature = '';
  private lastPropSignature = '';
  private lastEnvironment: EnvironmentArchetype | null = null;
  private lastMaterialStyleKey = '';
  private currentStyleMode: StyleMode = 'cel-comic';
  private currentHeadTreatment: HeadTreatment = 'stylized_eyes';
  private activeCharacterStyleId = 'cel_comic';
  private readonly solidBgColor = new THREE.Color();

  private resizeObserver: ResizeObserver;
  private pendingTextureRepaintRaf = 0;
  private pointerUvX = 0.5;
  private pointerUvY = 0.5;
  private pointerVelX = 0.0;
  private pointerVelY = 0.0;
  private pointerAccumX = 0.0;
  private pointerAccumY = 0.0;
  private disposed = false;

  /** Updates interactive mouse pointer velocity for Sahara Nocturne background dust-mote drifting. */
  public setSaharaPointerMotion(
    uvX: number,
    uvY: number,
    velX: number,
    velY: number,
    accumX: number,
    accumY: number,
    repaint = true
  ): void {
    if (this.disposed) return;
    this.pointerUvX = uvX;
    this.pointerUvY = uvY;
    this.pointerVelX = velX;
    this.pointerVelY = velY;
    this.pointerAccumX = accumX;
    this.pointerAccumY = accumY;

    if (this.activeStylePackSession?.styleId === 'sahara-nocturne') {
      const saharaController = this.activeStylePackSession.environment.root.userData
        .saharaController as SaharaNocturneController | undefined;
      if (saharaController) {
        saharaController.setPointerMotion(uvX, uvY, velX, velY, accumX, accumY);
        if (repaint) {
          this.scheduleTextureRepaint();
        }
      }
    }
  }

  /** Preloads all textures for every FlowScenePack in a sequence so live scrub and MP4 export switch with zero hitch. */
  public async preloadFlowPacksForExport(packs: FlowScenePack[]): Promise<void> {
    if (this.disposed || packs.length === 0) return;
    const saharaController = this.activeStylePackSession?.environment.root.userData
      .saharaController as SaharaNocturneController | undefined;
    if (saharaController) {
      await saharaController.preloadFlowPacks(packs);
    }
  }

  /** Builds and preloads isolated sequenceGroups (one THREE.Group per entry) before offline MP4 export. */
  public async preloadSceneSequenceForExport(
    sceneSequence: FlowSceneSequenceItem[],
    savedFlowPacks: FlowScenePack[],
    fallbackPack?: FlowScenePack | null
  ): Promise<void> {
    if (this.disposed) return;
    const saharaController = this.activeStylePackSession?.environment.root.userData
      .saharaController as SaharaNocturneController | undefined;
    if (!saharaController) return;

    if (sceneSequence.length > 0) {
      await saharaController.setSceneSequence(sceneSequence, savedFlowPacks);
    } else if (fallbackPack) {
      await saharaController.preloadFlowPacks([fallbackPack]);
    }
  }

  private scheduleTextureRepaint(): void {
    if (this.disposed || typeof window === 'undefined') return;
    if (this.pendingTextureRepaintRaf) {
      cancelAnimationFrame(this.pendingTextureRepaintRaf);
    }
    this.pendingTextureRepaintRaf = requestAnimationFrame(() => {
      this.pendingTextureRepaintRaf = 0;
      if (this.disposed) return;
      this.renderer.render(this.scene, this.camera);
    });
  }

  constructor(container: HTMLElement, initialChannel: ChannelPreset) {
    this.container = container;
    this.isSoftwareGl = detectSoftwareWebGL();

    const width = Math.max(320, container.clientWidth || 960);
    const height = Math.max(240, container.clientHeight || 540);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      alpha: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    });
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2)
    );
    this.renderer.setSize(width, height, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    const canvas = this.renderer.domElement;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    container.appendChild(canvas);

    this.scene = new THREE.Scene();
    this.solidBgColor.setHex(initialChannel.palette.bg);
    this.scene.background = this.solidBgColor;
    this.currentStyleMode = initialChannel.styleMode;
    this.activeCharacterStyleId = initialChannel.id;
    this.fog = new THREE.FogExp2(
      initialChannel.palette.fogColor,
      initialChannel.palette.fogDensity
    );
    this.scene.fog = this.fog;

    // RoomEnvironment IBL populated unconditionally on every device
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = this.envRT.texture;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(44, width / height, 0.1, 140);
    this.camera.position.set(-7.5, 2.5, 8.8);
    this.camera.lookAt(0, 1.6, -1.5);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.maxPolarAngle = Math.PI * 0.485;
    this.controls.minDistance = 1.6;
    this.controls.maxDistance = 36;
    this.controls.enabled = false;

    // 3-Point Stylized Contrast Lighting Rig (driven by Lighting Tab + Channel defaults)
    this.hemiLight = new THREE.HemisphereLight(
      initialChannel.palette.hemiSky,
      initialChannel.palette.hemiGround,
      initialChannel.palette.hemiIntensity
    );
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(
      initialChannel.palette.keyColor,
      initialChannel.palette.keyIntensity
    );
    this.keyLight.position.set(11, 16, 9);
    this.keyLight.castShadow = !this.isSoftwareGl;
    this.keyLight.shadow.mapSize.set(1024, 1024);
    this.keyLight.shadow.camera.near = 1;
    this.keyLight.shadow.camera.far = 48;
    const d = 16;
    this.keyLight.shadow.camera.left = -d;
    this.keyLight.shadow.camera.right = d;
    this.keyLight.shadow.camera.top = d;
    this.keyLight.shadow.camera.bottom = -d;
    this.keyLight.shadow.bias = -0.0008;
    this.scene.add(this.keyLight);

    this.rimLight = new THREE.DirectionalLight(
      initialChannel.palette.rimColor,
      initialChannel.palette.rimIntensity
    );
    this.rimLight.position.set(-12, 8, -11);
    this.scene.add(this.rimLight);

    // Modular channel-reactive material system + 4 grounded environments
    this.matSys = new ChannelMaterialSystem(
      initialChannel.palette,
      initialChannel.styleMode
    );
    this.envSet = buildEnvironmentSet3D(this.matSys);
    this.scene.add(this.envSet.root);

    this.dynamicActorsGroup = new THREE.Group();
    this.dynamicPropsGroup = new THREE.Group();
    this.stylePackRoot = new THREE.Group();
    this.stylePackRoot.name = 'style_pack_native_root';
    this.stylePackRoot.visible = false;
    this.stylePackActorsGroup = new THREE.Group();
    this.stylePackActorsGroup.name = 'style_pack_native_actors';
    this.stylePackRoot.add(this.stylePackActorsGroup);

    this.cameraPathViz = new CameraPathVisualizer3D();
    this.weatherSys = new WeatherSystem3D(189411);
    this.pointCloud = new PointCloudRenderer(
      initialChannel.palette,
      DEFAULT_POINT_CLOUD_CONFIG
    );
    this.dofPass = new PhysicalDofPass(width, height);
    this.pixelPass = new PixelArtRenderPass(width, height, { baseResolution: 384 });
    this.pixelCameraSnapper = new PixelCameraSnapper(width / height);
    const initLow = this.pixelPass.getLowResSize();
    this.wetReflection = new PlanarWetReflectionSystem(
      Math.round(initLow.width * 0.75),
      Math.round(initLow.height * 0.75),
      0
    );
    this.focusTracker = new HeroFocusTracker();
    this.depthAtmosphere = new DepthAtmosphereLayer3D(202612);

    this.scene.add(
      this.dynamicActorsGroup,
      this.dynamicPropsGroup,
      this.stylePackRoot,
      this.weatherSys.root,
      this.depthAtmosphere.root,
      this.pointCloud.root,
      this.cameraPathViz.root
    );

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);
  }

  public handleResize(): void {
    if (this.disposed) return;
    const width = Math.max(320, this.container.clientWidth || 960);
    const height = Math.max(240, this.container.clientHeight || 540);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
    const dpr = this.renderer.getPixelRatio();
    this.dofPass.setSize(Math.round(width * dpr), Math.round(height * dpr));
    this.pixelPass.setSize(width, height);
    const low = this.pixelPass.getLowResSize();
    this.wetReflection.setSize(Math.round(low.width * 0.75), Math.round(low.height * 0.75));
  }

  /** Software-WebGL fence pacing helper so frames never queue ahead on SwiftShader/llvmpipe. */
  public afterDraw(callback: () => void): void {
    scheduleAfterDrawFence(this.renderer, () => this.disposed, callback, true);
  }

  /** Resolves the active character style ID from channel + style override. */
  private resolveEffectiveCharacterStyleId(
    channel: ChannelPreset,
    override: StyleOverrideState
  ): string {
    return override.enabled ? resolvePluginId(override.styleMode) : channel.id;
  }

  /** Syncs ONLY base art style (`styleMode`, outlines, edge contours, head treatment, exposure). */
  private syncMaterialStyle(
    channel: ChannelPreset,
    override: StyleOverrideState
  ): void {
    const eff = resolveEffectiveChannelConfig(channel, override);
    const nextCharStyleId = this.resolveEffectiveCharacterStyleId(channel, override);
    const styleKey = [
      channel.id,
      eff.styleMode,
      nextCharStyleId,
      eff.outlineThickness.toFixed(4),
      eff.showEdgeContours ? '1' : '0',
      eff.headTreatment,
      eff.exposure.toFixed(2),
    ].join('|');

    if (styleKey === this.lastMaterialStyleKey) return;
    const prevStyleId = this.activeCharacterStyleId;
    this.lastMaterialStyleKey = styleKey;
    this.currentStyleMode = eff.styleMode;
    this.currentHeadTreatment = eff.headTreatment;
    this.activeCharacterStyleId = nextCharStyleId;

    this.renderer.toneMapping =
      eff.styleMode === 'flat-lowpoly'
        ? THREE.LinearToneMapping
        : THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = eff.exposure;

    this.matSys.applyChannelStyle(
      channel.palette,
      eff.styleMode,
      eff.outlineThickness,
      eff.showEdgeContours,
      channel.outlines.inkColor
    );

    if (prevStyleId !== nextCharStyleId) {
      const plugin = getStylePlugin(nextCharStyleId);
      const { style: charStyle } = resolveCharacterStyle(nextCharStyleId);
      emitStyleChanged({
        prevStyleId,
        nextStyleId: charStyle.id,
        styleVersion: plugin?.version ?? '1.0.0',
        characterStyleVersion: charStyle.version,
        projection: plugin?.projection ?? 'perspective',
      });
    }

    for (let i = 0; i < this.activeActors.length; i++) {
      setCharacterHeadTreatment(this.activeActors[i].rig, eff.headTreatment);
    }
  }

  /** Applies independent Lighting Tab state (colors, angles, intensity, ambient fill, shadow contrast). */
  private applyBeatLighting(
    lighting: BeatLightingConfig,
    channel: ChannelPreset,
    styleOverride: StyleOverrideState
  ): void {
    const effStyle = resolveEffectiveChannelConfig(channel, styleOverride);

    // Key directional spherical placement
    const azRad = (lighting.keyAzimuthDeg * Math.PI) / 180;
    const elRad = (clamp(lighting.keyElevationDeg, 10, 85) * Math.PI) / 180;
    const radius = 21;
    this.keyLight.position.set(
      Math.cos(elRad) * Math.sin(azRad) * radius,
      Math.sin(elRad) * radius,
      Math.cos(elRad) * Math.cos(azRad) * radius
    );

    _tmpColorA.setHex(cssHexToNumber(lighting.keyColor, channel.palette.keyColor));
    const warmDelta = clamp(effStyle.keyWarmth - 1.0, -0.5, 0.6);
    if (warmDelta > 0) {
      _tmpColorA.lerp(_warmTint, warmDelta * 0.5);
    } else if (warmDelta < 0) {
      _tmpColorA.lerp(_coolTint, -warmDelta * 0.4);
    }
    this.keyLight.color.copy(_tmpColorA);
    this.keyLight.intensity = lighting.keyIntensity * (0.78 + lighting.shadowContrast * 0.22);

    // Ambient Fill / Hemisphere with shadow contrast control
    _tmpColorB.setHex(cssHexToNumber(lighting.fillColor, channel.palette.hemiSky));
    const coolDelta = clamp(effStyle.shadowCoolness - 1.0, -0.5, 0.6);
    if (coolDelta > 0) {
      _tmpColorB.lerp(_coolTint, coolDelta * 0.45);
    }
    this.hemiLight.color.copy(_tmpColorB);

    // Higher shadow contrast deepens ground bounce and lowers flat fill slightly
    const contrastNorm = clamp(lighting.shadowContrast, 0.4, 2.0);
    _tmpColorA.setHex(channel.palette.hemiGround);
    if (contrastNorm > 1.0) {
      _tmpColorA.lerp(_black, clamp((contrastNorm - 1.0) * 0.62, 0, 0.65));
    } else {
      _tmpColorA.lerp(_tmpColorB, clamp((1.0 - contrastNorm) * 0.42, 0, 0.4));
    }
    this.hemiLight.groundColor.copy(_tmpColorA);
    this.hemiLight.intensity = clamp(
      lighting.ambientFill * (1.28 - contrastNorm * 0.28),
      0.08,
      2.6
    );

    // Rim directional angle & color
    const rimRad = (lighting.rimAngleDeg * Math.PI) / 180;
    this.rimLight.position.set(
      Math.sin(rimRad) * 18,
      8.5,
      Math.cos(rimRad) * 18
    );
    this.rimLight.color.setHex(cssHexToNumber(lighting.rimColor, channel.palette.rimColor));
    this.rimLight.intensity = lighting.rimIntensity;
  }

  /** Applies independent Weather Tab state (fog density/color, atmospheric mood, 3D particles). */
  private applyBeatWeather(
    weather: BeatWeatherConfig,
    channel: ChannelPreset,
    timeSec: number
  ): void {
    _tmpFogColor.setHex(cssHexToNumber(weather.fogColor, channel.palette.fogColor));
    let densityMul = 1.0;

    switch (weather.atmosphereMood) {
      case 'mist':
        _tmpFogColor.lerp(_moodMist, 0.32);
        densityMul = 1.28;
        break;
      case 'noir_storm':
        _tmpFogColor.lerp(_moodStorm, 0.42);
        densityMul = 1.35;
        break;
      case 'golden_haze':
        _tmpFogColor.lerp(_moodGolden, 0.34);
        densityMul = 1.15;
        break;
      case 'amber_dust':
        _tmpFogColor.lerp(_moodAmberDust, 0.38);
        densityMul = 1.22;
        break;
      case 'clear':
      default:
        break;
    }

    if (this.currentStyleMode === 'coral_comic') {
      this.scene.background = this.matSys.getCoralSkyTexture();
    } else {
      this.solidBgColor.copy(_tmpFogColor);
      this.scene.background = this.solidBgColor;
    }
    this.fog.color.copy(_tmpFogColor);
    this.fog.density = clamp(weather.fogDensity * densityMul, 0, 0.085);

    this.weatherSys.update(weather, timeSec);
  }

  /** Reconciles beat actors & props cleanly when roster OR active CharacterStyle changes. */
  private syncBeatCastAndProps(
    beat: UniversalBeat,
    effectiveStyleId: string,
    timelineSeed: number,
    resolvedWeather: BeatWeatherConfig,
    resolvedLighting: BeatLightingConfig
  ): void {
    const { style: charStyle } = resolveCharacterStyle(effectiveStyleId);
    const plugin = getStylePlugin(effectiveStyleId);
    const isRainNoir = charStyle.id === 'rain_noir_iso';
    const wetness =
      isRainNoir && resolvedWeather.particleType === 'rain'
        ? clamp(0.35 + resolvedWeather.particleIntensity * 0.65, 0, 1)
        : 0;
    const wetBucket = isRainNoir ? Math.round(wetness * 4) : 0;
    const isDaytime =
      isRainNoir &&
      resolvedLighting.ambientFill >= 1.18 &&
      resolvedLighting.keyElevationDeg >= 44;

    const actorSig = [
      charStyle.id,
      charStyle.version,
      `w${wetBucket}`,
      `d${isDaytime ? 1 : 0}`,
      ...beat.actors.map(
        (a) =>
          `${a.id}:${a.archetype}:${a.prop ?? 'none'}:${a.glbAssetUrl ?? ''}:${
            a.characterSpec?.seed ?? ''
          }`
      ),
    ].join('|');

    if (actorSig !== this.lastActorSignature) {
      this.lastActorSignature = actorSig;
      this.matSys.untrackSubtree(this.dynamicActorsGroup);
      disposeCharacterGroup(this.dynamicActorsGroup);
      this.dynamicActorsGroup.clear();
      this.activeActors = [];

      for (const placement of beat.actors) {
        const spec = actorPlacementToCharacterSpec(placement, timelineSeed);
        const built = buildStyledCharacterInternal(spec, charStyle.id, timelineSeed, {
          projection: plugin?.projection ?? 'perspective',
          wetness,
          isDaytime,
        });
        setCharacterHeadTreatment(built.rig, this.currentHeadTreatment);
        if (placement.glbAssetUrl) {
          attachGlbAssetIfPresent(built.rig.root, placement.glbAssetUrl, {
            targetHeight: 1.78,
            matSys: this.matSys,
            addContactShadow: true,
            contactShadowRadius: 0.48,
          });
        }
        this.dynamicActorsGroup.add(built.rig.root);
        this.activeActors.push({ id: placement.id, rig: built.rig });
      }
    }

    const propSig = beat.props
      .map((p) => `${p.id}:${p.kind}:${p.glbAssetUrl ?? ''}`)
      .join('|');
    if (propSig !== this.lastPropSignature) {
      this.lastPropSignature = propSig;
      for (const oldProp of this.activeProps) {
        oldProp.rig.culinaryRig?.dispose();
      }
      this.matSys.untrackSubtree(this.dynamicPropsGroup);
      disposeObjectGeometries(this.dynamicPropsGroup);
      this.dynamicPropsGroup.clear();
      this.activeProps = [];

      for (const propSpec of beat.props) {
        const rig = buildProp3D(propSpec.kind, this.matSys);
        if (propSpec.glbAssetUrl) {
          attachGlbAssetIfPresent(rig.root, propSpec.glbAssetUrl, {
            matSys: this.matSys,
            addContactShadow: true,
          });
        }
        this.dynamicPropsGroup.add(rig.root);
        this.activeProps.push({ id: propSpec.id, rig });
      }
    }
  }

  /** Cleanly unmounts and disposes the active native StylePack (zero GPU/geometry leaks on style switch). */
  private disposeStylePackSession(): void {
    const session = this.activeStylePackSession;
    if (!session) return;

    for (const actor of session.actors) {
      actor.built.dispose();
    }
    this.stylePackActorsGroup.clear();

    this.stylePackRoot.remove(session.environment.root);
    session.environment.dispose();

    this.stylePackRoot.remove(session.lightingRig.root);
    session.lightingRig.dispose();

    session.materials.dispose();
    this.activeStylePackSession = null;
    this.stylePackRoot.visible = false;
  }

  private buildStyleLightingState(
    lighting: BeatLightingConfig,
    weather: BeatWeatherConfig,
    channel: ChannelPreset
  ): StyleLightingState {
    return {
      keyColor: lighting.keyColor,
      keyIntensity: lighting.keyIntensity,
      keyAzimuthDeg: lighting.keyAzimuthDeg,
      keyElevationDeg: lighting.keyElevationDeg,
      fillColor: lighting.fillColor,
      ambientFill: lighting.ambientFill,
      rimColor: lighting.rimColor,
      rimIntensity: lighting.rimIntensity,
      rimAngleDeg: lighting.rimAngleDeg,
      shadowContrast: lighting.shadowContrast,
      fogColor: cssHexToNumber(weather.fogColor, channel.palette.fogColor),
      fogDensity: weather.fogDensity,
      isSoftwareGl: this.isSoftwareGl,
    };
  }

  /** Evaluates deterministic world state + camera + lighting + weather + path visualizer and renders one frame. */
  public renderFrame(
    timeSec: number,
    timeline: UniversalTimeline,
    channel: ChannelPreset,
    styleOverride: StyleOverrideState,
    sceneOverrides: SceneInspectorOverrides,
    freeLookOrbit: boolean,
    showCameraPath: boolean,
    pointCloudConfig?: PointCloudConfig,
    dofDebugView: DofDebugViewMode = 'final',
    featureFlagOverrides?: Partial<EngineFeatureFlags>,
    moroccanControls?: MoroccanStyleControls,
    activeFlowPack?: FlowScenePack | null,
    relitLook?: RelitLookConfig | null,
    saharaConfig?: SaharaNocturneConfig | null,
    flowSceneSequence?: FlowSceneSequenceItem[],
    savedFlowPacks?: FlowScenePack[]
  ): void {
    if (this.disposed) return;

    const effStyle = resolveEffectiveChannelConfig(channel, styleOverride);
    const activePack = resolveStylePack(effStyle.styleMode, channel.id);
    const isMoroccanPack = activePack?.id === 'moroccan-kitchen-stopmo';
    const isRelitPack = activePack?.id === 'relit-chiaroscuro';
    const isSaharaPack = activePack?.id === 'sahara-nocturne';
    const mCtrl = isMoroccanPack ? sanitizeMoroccanStyleControls(moroccanControls) : null;
    const resolvedRelitLook = isRelitPack ? sanitizeRelitLookConfig(relitLook) : null;

    // Sort Multi-Scene Flow Pack Sequencer strictly by startSec ascending without mutating caller state
    const orderedSequence =
      flowSceneSequence && flowSceneSequence.length > 0
        ? [...flowSceneSequence].sort((a, b) => a.startSec - b.startSec)
        : [];
    const seqSlice =
      (isSaharaPack || isRelitPack) && orderedSequence.length > 0
        ? resolveFlowSequenceAtTime(orderedSequence, timeSec)
        : null;
    const effectiveFlowPack: FlowScenePack | null =
      seqSlice && savedFlowPacks && savedFlowPacks.length > 0
        ? savedFlowPacks.find((p) => p.packId === seqSlice.item.packId) ?? activeFlowPack ?? null
        : activeFlowPack ?? null;

    const baseSaharaConfig = isSaharaPack ? sanitizeSaharaConfig(saharaConfig) : null;
    const resolvedSaharaConfig =
      baseSaharaConfig && seqSlice
        ? applySaharaMoodOverride(baseSaharaConfig, seqSlice.item.mood)
        : baseSaharaConfig;
    const relitTimeSec =
      resolvedRelitLook && resolvedRelitLook.motionCadence === '12fps'
        ? Math.floor(timeSec * 12) / 12
        : timeSec;
    const saharaTimeSec =
      resolvedSaharaConfig && resolvedSaharaConfig.motionCadence === '12fps'
        ? Math.floor(timeSec * 12) / 12
        : timeSec;
    let saharaSeqEval: SaharaSequenceEvalResult | null = null;

    this.syncMaterialStyle(channel, styleOverride);

    const beatIdx = findBeatIndexAtTime(timeline, timeSec);
    if (beatIdx < 0) return;
    const beat = timeline.timeline[beatIdx];

    // Apply independent per-beat Lighting, Weather, and VFX
    const resolvedLighting = resolveBeatLighting(channel, beat, sceneOverrides);
    const resolvedWeather = resolveBeatWeather(channel, beat, sceneOverrides);
    const resolvedVfx = resolveBeatVfx(beat, sceneOverrides);

    const stopMo = resolveStopMotionConfig(effStyle.styleMode);
    const effectiveStopMoEnabled = stopMo.enabled && (mCtrl ? mCtrl.stepSnapEnabled : true);
    const effectiveStopMoFps = mCtrl ? mCtrl.stepSnapFps : stopMo.fps;
    const applyJitter = mCtrl
      ? mCtrl.microJitterEnabled && mCtrl.microJitterMm > 0.001
      : stopMo.enabled;
    const jitterPosAmp = mCtrl ? mCtrl.microJitterMm * 0.001 : stopMo.posJitterMeters;
    const jitterRotAmp = mCtrl ? (mCtrl.microJitterMm / 1.5) * 0.02 : stopMo.rotJitterRad;

    const animTimeSec = effectiveStopMoEnabled ? stepTime(timeSec, effectiveStopMoFps) : timeSec;

    const dur = Math.max(0.001, beat.endSec - beat.startSec);
    const localU = clamp((timeSec - beat.startSec) / dur, 0, 1);
    const animLocalU = effectiveStopMoEnabled
      ? clamp((animTimeSec - beat.startSec) / dur, 0, 1)
      : localU;

    const spRange = beat.setPieceProgress ?? [0.1, 0.9];
    const setPieceProg = lerp(spRange[0], spRange[1], animLocalU);

    if (activePack) {
      // STYLE-NATIVE GEOMETRY PATH:
      // Zero shared meshes, zero shared materials, zero legacy lights — full StylePack factory isolation.
      const styleLightingState = this.buildStyleLightingState(
        resolvedLighting,
        resolvedWeather,
        channel
      );

      const envChanged =
        activePack.id !== 'relit-chiaroscuro' &&
        activePack.id !== 'sahara-nocturne' &&
        this.activeStylePackSession?.setId !== beat.environment;

      if (
        !this.activeStylePackSession ||
        this.activeStylePackSession.styleId !== activePack.id ||
        envChanged ||
        this.activeStylePackSession.seed !== timeline.seed
      ) {
        this.disposeStylePackSession();
        const materials = activePack.buildMaterials();
        const environment = activePack.buildEnvironment(
          beat.environment,
          timeline.seed,
          materials
        );
        const lightingRig = activePack.buildLightingRig(styleLightingState);

        this.stylePackRoot.add(environment.root);
        this.stylePackRoot.add(lightingRig.root);
        this.activeStylePackSession = {
          styleId: activePack.id,
          pack: activePack,
          setId: beat.environment,
          seed: timeline.seed,
          materials,
          environment,
          lightingRig,
          actors: [],
          actorSignature: '',
        };
      }

      const session = this.activeStylePackSession;
      const packActorSig = beat.actors
        .map(
          (a) =>
            `${a.id}:${a.archetype}:${a.prop ?? 'none'}:${a.characterSpec?.seed ?? ''}`
        )
        .join('|');

      if (session.actorSignature !== packActorSig) {
        for (const oldActor of session.actors) {
          oldActor.built.dispose();
        }
        this.stylePackActorsGroup.clear();
        session.actors = [];
        session.actorSignature = packActorSig;

        for (let i = 0; i < beat.actors.length; i++) {
          const a = beat.actors[i];
          const actorSeed = ((timeline.seed ^ ((i + 1) * 7919)) >>> 0) + (a.characterSpec?.seed ?? 0);
          const initPose: StyleCharacterPoseState = {
            id: a.id,
            archetype: a.archetype,
            motion: a.motion,
            prop: a.prop,
            facingRad: a.facingRad,
            phase: localU,
            timeSec,
          };
          const built = activePack.buildCharacter(initPose, actorSeed, session.materials);
          this.stylePackActorsGroup.add(built.root);
          session.actors.push({ id: a.id, built });
        }
      }

      // Apply style-native lighting rig, tone mapping, fog, and backdrop
      session.lightingRig.applyState(styleLightingState);
      this.renderer.toneMapping = session.lightingRig.toneMapping;
      this.renderer.toneMappingExposure = session.lightingRig.toneMappingExposure;
      this.scene.environmentIntensity = activePack.id === 'moroccan-kitchen-stopmo' ? 0.14 : 1.0;
      this.scene.fog = session.lightingRig.fog;
      this.scene.background = session.lightingRig.backgroundColor;
      this.weatherSys.update(resolvedWeather, timeSec);

      // Disable legacy shared lights & meshes completely while StylePack is mounted
      // (Exception: moroccan-kitchen-stopmo allows recipe-spawned dynamic culinary props on stage)
      const showDynamicPackProps =
        activePack.id === 'moroccan-kitchen-stopmo' && beat.props.length > 0;
      this.keyLight.visible = false;
      this.hemiLight.visible = false;
      this.rimLight.visible = false;
      this.envSet.root.visible = false;
      this.dynamicActorsGroup.visible = false;
      this.dynamicPropsGroup.visible = showDynamicPackProps;
      this.stylePackRoot.visible = true;

      this.dynamicPropsGroup.position.y = 0;
      let dropCookwareToCounter = false;
      let burnerTopY = 0.028;

      if (activePack.id === 'moroccan-kitchen-stopmo') {
        const defaultFood = session.environment.root.getObjectByName('moroccan_kitchen_food_props');
        if (defaultFood) {
          defaultFood.visible = !showDynamicPackProps;
        }

        // Strict Prep Station vs. Cook Station separation:
        //  - Prep beats (overhead_board): show cedar cutting board in center frame; hide cooktop burner & tagine.
        //  - Cook/Simmer/Serve/Hook beats: hide wooden cutting board; seat cookware flush on cast-iron burner + heat diffuser (or counter y = 0 when burner rig is toggled OFF).
        const isPrepStation =
          beat.recipeStage === 'prep'
            ? beat.recipeOverlay?.kind !== 'hook_title'
            : /\b(overhead|prep)\b/i.test(`${beat.shotLabel ?? ''} ${beat.title ?? ''}`);

        const cedarBoardObj =
          (session.environment.root.userData.cedarBoard as THREE.Object3D | undefined) ??
          session.environment.root.getObjectByName('moroccan_cedar_cutting_board');
        if (cedarBoardObj) {
          cedarBoardObj.visible = isPrepStation;
        }

        const showCooktop = !isPrepStation && (mCtrl ? mCtrl.showBurnerRig : true);
        burnerTopY =
          (session.environment.root.userData.burnerTopY as number | undefined) ?? 0.028;
        dropCookwareToCounter = !isPrepStation && !showCooktop;

        const cooktopRig = session.environment.root.userData.cooktopRig as
          | {
              root: THREE.Group;
              setHeatLevel: (
                level: 'off' | 'low' | 'medium' | 'high',
                stepIndex?: number,
                seed?: number
              ) => void;
            }
          | undefined;
        if (cooktopRig) {
          cooktopRig.root.visible = showCooktop;
          let heatLevel: 'off' | 'low' | 'medium' | 'high' = 'off';
          if (showCooktop) {
            if (beat.recipeOverlay?.kind === 'heat_timer') {
              heatLevel = beat.recipeOverlay.heat;
            } else {
              const hint = `${beat.creativeIntent ?? ''} ${beat.caption ?? ''}`.toLowerCase();
              if (/\b(high\s+heat|roar|blister|hard\s+sear)\b/.test(hint)) {
                heatLevel = 'high';
              } else if (beat.recipeStage === 'oil_base') {
                heatLevel = /\blow\s+heat\b/.test(hint)
                  ? 'low'
                  : /\b(sizzle|sear|crisp)\b/.test(hint)
                  ? 'high'
                  : 'medium';
              } else if (beat.recipeStage === 'cook_simmer') {
                heatLevel = /\bmedium\s+heat\b/.test(hint) ? 'medium' : 'low';
              } else {
                heatLevel = 'low';
              }
            }
          }
          const flameStep = Math.floor(animTimeSec * effectiveStopMoFps);
          cooktopRig.setHeatLevel(heatLevel, flameStep, timeline.seed);
        }

        // Seat default hero tagine & dynamic cook-station props flush on y = 0 when burner is OFF
        const baseDishObj = session.environment.root.userData.baseDish as
          | THREE.Object3D
          | undefined;
        const conicalLidObj = session.environment.root.userData.conicalLid as
          | THREE.Object3D
          | undefined;
        const activeBaseY = showCooktop ? burnerTopY : 0;
        if (baseDishObj) {
          baseDishObj.position.y = activeBaseY;
        }
        if (conicalLidObj) {
          conicalLidObj.position.y = activeBaseY + 0.05;
        }
        // Keep dynamicPropsGroup grounded at y = 0 so counter-seated props (e.g. ceramic_spice_bowl)
        // never sink below the stone counter when the burner rig is toggled OFF.
        this.dynamicPropsGroup.position.y = 0;

        const defaultTagine = session.environment.root.getObjectByName('moroccan_hero_tagine');
        if (defaultTagine) {
          const hasExplicitCookware =
            showDynamicPackProps &&
            beat.props.some(
              (p) =>
                p.kind === 'tagine' ||
                p.kind === 'tagine_cutaway' ||
                p.kind === 'skillet_pan' ||
                p.kind === 'stock_pot'
            );
          defaultTagine.visible = !hasExplicitCookware && !isPrepStation;
        }

        // Drive Moroccan clay steam puffs directly from the app's existing Weather/Particles tab
        const steamPuffs = session.environment.root.userData.claySteamPuffs as
          | THREE.Group[]
          | undefined;
        if (steamPuffs && steamPuffs.length > 0) {
          const steamPower =
            resolvedWeather.particleType === 'none'
              ? 0
              : clamp(resolvedWeather.particleIntensity * 1.5, 0, 2.0);
          const isHotBeat =
            !isPrepStation &&
            (beat.recipeStage === 'cook_simmer' ||
              beat.recipeStage === 'garnish_serve' ||
              beat.recipeStage === 'oil_base');
          if (isHotBeat && steamPower > 0.01) {
            const windRad = (resolvedWeather.windAngleDeg * Math.PI) / 180;
            const driftX = Math.sin(windRad) * resolvedWeather.windSpeed * 0.04;
            const driftZ = Math.cos(windRad) * resolvedWeather.windSpeed * 0.02;
            const scaleBoost = 0.5 + steamPower * 0.55;
            for (let i = 0; i < steamPuffs.length; i++) {
              const puff = steamPuffs[i];
              const cycle = (animTimeSec * 0.48 + i * 0.33) % 1;
              const fade = Math.sin(cycle * Math.PI);
              if (fade <= 0.08) {
                puff.visible = false;
                continue;
              }
              puff.visible = true;
              const sx = (i - 1) * 0.036 + Math.sin(cycle * 4.2 + i) * 0.012 + driftX * cycle;
              const sy = activeBaseY + 0.095 + cycle * 0.16;
              const sz = Math.cos(cycle * 3.1 + i * 1.3) * 0.018 + driftZ * cycle;
              puff.position.set(sx, sy, sz);
              const s = (0.45 + fade * 0.65) * scaleBoost;
              puff.scale.set(s, s * 0.92, s);
            }
          } else {
            for (const puff of steamPuffs) {
              puff.visible = false;
            }
          }
        }
      }

      if (showDynamicPackProps) {
        const propSig = beat.props
          .map(
            (p) =>
              `${p.id}:${p.kind}:${p.catalogArchetype ?? ''}:${p.foodState ?? ''}:${p.lidPose ?? ''}:${p.tintHex ?? ''}:${p.secondaryTintHex ?? ''}:${p.ingredientLabel ?? ''}:${p.glbAssetUrl ?? ''}:${p.materialParams?.roughness ?? ''}:${p.materialParams?.clearcoat ?? ''}:${p.materialParams?.bumpScale ?? ''}:${p.materialParams?.bumpSeed ?? ''}`
          )
          .join('|');
        if (propSig !== this.lastPropSignature) {
          this.lastPropSignature = propSig;
          for (const oldProp of this.activeProps) {
            oldProp.rig.culinaryRig?.dispose();
          }
          this.matSys.untrackSubtree(this.dynamicPropsGroup);
          disposeObjectGeometries(this.dynamicPropsGroup);
          this.dynamicPropsGroup.clear();
          this.activeProps = [];
          for (let pIdx = 0; pIdx < beat.props.length; pIdx++) {
            const propSpec = beat.props[pIdx];
            const rig = buildProp3D(propSpec.kind, this.matSys, {
              seed: propSpec.materialParams?.bumpSeed ?? timeline.seed + pIdx * 97,
              lidPose: propSpec.lidPose,
              ingredientLabel: propSpec.ingredientLabel,
              tintHex: propSpec.tintHex,
              secondaryTintHex: propSpec.secondaryTintHex,
              catalogArchetype: propSpec.catalogArchetype,
              foodState: propSpec.foodState,
              layout: propSpec.foodState === 'simmering' ? 'ring' : 'grid',
              materialParams: propSpec.materialParams,
            });
            this.dynamicPropsGroup.add(rig.root);
            this.activeProps.push({ id: propSpec.id, rig });
          }
        }
        for (let i = 0; i < beat.props.length && i < this.activeProps.length; i++) {
          const pSpec = beat.props[i];
          const rig = this.activeProps[i].rig;
          rig.root.visible = !pSpec.hidden;
          const propY =
            dropCookwareToCounter && pSpec.pos[1] >= burnerTopY - 0.002
              ? Math.max(0, pSpec.pos[1] - burnerTopY)
              : pSpec.pos[1];
          rig.root.position.set(pSpec.pos[0], propY, pSpec.pos[2]);
          rig.root.rotation.set(0, pSpec.rotY ?? 0, 0);
          const sc = pSpec.scale ?? 1;
          rig.root.scale.set(sc, sc, sc);
          updateProp3D(rig, setPieceProg, animTimeSec);

          // Control 7: Tagine Lid Cutaway Transparency toggle for dynamic tagine_cutaway props
          if (mCtrl && pSpec.kind === 'tagine_cutaway') {
            rig.root.traverse((node) => {
              if (
                node instanceof THREE.Mesh &&
                node.name === 'moroccan_tagine_conical_lid'
              ) {
                const mat = node.material as THREE.MeshStandardMaterial;
                const wantCutaway = mCtrl.lidCutawayEnabled;
                const targetOpacity = wantCutaway ? 0.35 : 1.0;
                if (mat.opacity !== targetOpacity || mat.transparent !== wantCutaway) {
                  mat.opacity = targetOpacity;
                  mat.transparent = wantCutaway;
                  mat.depthWrite = !wantCutaway;
                  mat.needsUpdate = true;
                }
              }
            });
          }

          if (applyJitter) {
            const isMovingProp =
              pSpec.kind === 'olive_oil_pour' ||
              pSpec.kind === 'whole_onion' ||
              pSpec.kind === 'diced_onion' ||
              pSpec.kind === 'whole_tomato' ||
              pSpec.kind === 'diced_tomato' ||
              pSpec.kind === 'whole_garlic' ||
              pSpec.kind === 'diced_garlic' ||
              pSpec.kind === 'kefta_meatballs' ||
              pSpec.kind === 'glossy_eggs' ||
              pSpec.kind === 'pasta_nest' ||
              pSpec.kind === 'ceramic_spice_bowl' ||
              pSpec.kind === 'spice_pinch_bowl' ||
              pSpec.kind === 'spice_garnish' ||
              pSpec.kind === 'organic_food_fallback';
            applyStopMotionTransformModifier(rig.root, {
              seed: timeline.seed,
              timeSec: animTimeSec,
              propId: pSpec.id,
              isMoving: isMovingProp,
              minY: propY,
              fps: effectiveStopMoFps,
              posAmp: jitterPosAmp,
              rotAmp: jitterRotAmp,
            });
          }
        }
      }

      if (isRelitPack) {
        const relitController = session.environment.root.userData.relitController as
          | RelitChiaroscuroController
          | undefined;
        if (relitController) {
          relitController.setFlowPack(effectiveFlowPack, () => {
            this.scheduleTextureRepaint();
          });
          relitController.applyLighting(styleLightingState);
          if (resolvedRelitLook) {
            relitController.applyLookConfig(resolvedRelitLook, relitTimeSec);
          }
        }
      }

      if (isSaharaPack) {
        const saharaController = session.environment.root.userData.saharaController as
          | SaharaNocturneController
          | undefined;
        if (saharaController) {
          // Pass the FULL ordered sceneSequence into sahara-nocturne (rebuilds isolated sequenceGroups whenever changed/reordered)
          void saharaController.setSceneSequence(
            orderedSequence,
            savedFlowPacks ?? [],
            () => {
              this.scheduleTextureRepaint();
            }
          );

          saharaController.setPointerMotion(
            this.pointerUvX,
            this.pointerUvY,
            this.pointerVelX,
            this.pointerVelY,
            this.pointerAccumX,
            this.pointerAccumY
          );
          saharaController.applyLighting(styleLightingState);

          if (orderedSequence.length > 0 && baseSaharaConfig) {
            saharaSeqEval = saharaController.updateSequenceAtTime(timeSec, baseSaharaConfig);
            if (saharaSeqEval) {
              session.lightingRig.backgroundColor.set(saharaSeqEval.effectiveConfig.shadowColor);
              this.scene.background = session.lightingRig.backgroundColor;
            }
          } else {
            saharaController.setFlowPack(activeFlowPack ?? null, () => {
              this.scheduleTextureRepaint();
            });
            if (baseSaharaConfig) {
              session.lightingRig.backgroundColor.set(baseSaharaConfig.shadowColor);
              this.scene.background = session.lightingRig.backgroundColor;
              saharaController.applySaharaConfig(baseSaharaConfig, saharaTimeSec);
            }
          }
        }
      }

      // Update native environment & strictly grounded 1.75m characters (quantized when stop-motion active)
      session.environment.update(setPieceProg, animTimeSec);
      for (let i = 0; i < beat.actors.length && i < session.actors.length; i++) {
        const a = beat.actors[i];
        const built = session.actors[i].built;
        const px = lerp(a.startPos[0], a.endPos[0], animLocalU);
        const pz = lerp(a.startPos[2], a.endPos[2], animLocalU);
        const isActorMoving =
          Math.hypot(a.endPos[0] - a.startPos[0], a.endPos[2] - a.startPos[2]) > 0.01 ||
          a.motion !== 'idle';
        built.root.position.set(px, 0, pz);
        built.root.rotation.set(0, a.facingRad, 0);
        if (applyJitter) {
          applyStopMotionTransformModifier(built.root, {
            seed: timeline.seed,
            timeSec: animTimeSec,
            propId: a.id,
            isMoving: isActorMoving,
            minY: 0,
            fps: effectiveStopMoFps,
            posAmp: jitterPosAmp,
            rotAmp: jitterRotAmp,
          });
        }
        built.updatePose({
          id: a.id,
          archetype: a.archetype,
          motion: a.motion,
          prop: a.prop,
          facingRad: a.facingRad,
          phase: animLocalU,
          timeSec: animTimeSec,
        });
      }
    } else {
      // LEGACY PIPELINE PATH (unchanged for all 14 existing baseline channels)
      this.dynamicPropsGroup.position.y = 0;
      if (this.activeStylePackSession) {
        this.disposeStylePackSession();
        this.scene.fog = this.fog;
        this.scene.environmentIntensity = 1.0;
        this.renderer.toneMapping = this.defaultToneMapping;
        this.renderer.toneMappingExposure = this.defaultToneMappingExposure;
        this.keyLight.visible = true;
        this.hemiLight.visible = true;
        this.rimLight.visible = true;
      }

      if (beat.environment !== this.lastEnvironment) {
        this.lastEnvironment = beat.environment;
        setActiveEnvironment(this.envSet, beat.environment);
      }

      this.syncBeatCastAndProps(
        beat,
        this.activeCharacterStyleId,
        timeline.seed,
        resolvedWeather,
        resolvedLighting
      );

      this.applyBeatLighting(resolvedLighting, channel, styleOverride);
      this.applyBeatWeather(resolvedWeather, channel, timeSec);

      updateEnvironment3D(this.envSet, setPieceProg, timeSec);

      // Update grounded actor poses (preserves exact position, facing, pose & time across style switches)
      for (let i = 0; i < beat.actors.length && i < this.activeActors.length; i++) {
        updateStyledCharacterRig(this.activeActors[i].rig, beat.actors[i], localU, timeSec);
      }

      // Update grounded prop transforms & deterministic animations
      for (let i = 0; i < beat.props.length && i < this.activeProps.length; i++) {
        const pSpec = beat.props[i];
        const rig = this.activeProps[i].rig;
        rig.root.visible = !pSpec.hidden;
        rig.root.position.set(pSpec.pos[0], pSpec.pos[1], pSpec.pos[2]);
        rig.root.rotation.y = pSpec.rotY ?? 0;
        const sc = pSpec.scale ?? 1;
        rig.root.scale.set(sc, sc, sc);
        updateProp3D(rig, setPieceProg, timeSec);
      }
    }

    // Update procedural 3D Camera Path Visualizer
    this.cameraPathViz.setVisible(showCameraPath);
    if (showCameraPath) {
      this.cameraPathViz.update(beat, timeSec, channel);
    }

    // Camera control: deterministic beat interpolation vs Free-Look Orbit scouting
    // Stop-Motion styles ALWAYS keep camera moves smooth (zero camera jitter) and clamp vFOV <= 45 deg
    this.controls.enabled = freeLookOrbit;
    if (freeLookOrbit) {
      this.controls.update();
    } else if (isRelitPack) {
      // Dedicated 2.5D chiaroscuro parallax camera squarely framing layers z=-6..+0.5 facing +Z
      const parallaxAmp = resolvedRelitLook?.depthParallaxStrength ?? 1.0;
      const camOffsetX = Math.sin(relitTimeSec * 0.65) * 0.32 * parallaxAmp;
      const camOffsetY = Math.cos(relitTimeSec * 0.42) * 0.14 * parallaxAmp;
      const camZ =
        RELIT_CAMERA_BASE_Z -
        Math.sin(relitTimeSec * 0.3) * 0.24 * Math.min(1.5, parallaxAmp);
      this.camera.position.set(camOffsetX, camOffsetY, camZ);
      this.camera.lookAt(camOffsetX * 0.18, camOffsetY * 0.18, RELIT_CAMERA_TARGET_Z);
      this.controls.target.set(camOffsetX * 0.18, camOffsetY * 0.18, RELIT_CAMERA_TARGET_Z);
      if (Math.abs(this.camera.fov - RELIT_CAMERA_FOV_DEG) > 0.05) {
        this.camera.fov = RELIT_CAMERA_FOV_DEG;
        this.camera.updateProjectionMatrix();
      }
      const relitController = this.activeStylePackSession?.environment.root.userData
        .relitController as RelitChiaroscuroController | undefined;
      relitController?.updateParallax(camOffsetX, camOffsetY, parallaxAmp);
    } else if (isSaharaPack && resolvedSaharaConfig) {
      // Real 2.5D perspective parallax: animate ONLY the PerspectiveCamera with smooth,
      // strictly one-way 12fps-stepped push-in / gentle drift (zero sin(time) swinging).
      const activeCfg = saharaSeqEval ? saharaSeqEval.effectiveConfig : resolvedSaharaConfig;
      const parallaxAmp = clamp(activeCfg.parallaxStrength, 0, 2.0);
      const moveAmp = Math.max(0.35, Math.min(1.4, parallaxAmp));
      const driftSpeed = activeCfg.cameraDriftSpeed;
      let camOffsetX = 0;
      let camOffsetY = 0;
      let camZ = SAHARA_CAMERA_BASE_Z;

      if (saharaSeqEval) {
        camOffsetX = saharaSeqEval.camOffsetX;
        camOffsetY = saharaSeqEval.camOffsetY;
        camZ = saharaSeqEval.camZ;
      } else {
        const lastBeat = timeline.timeline[timeline.timeline.length - 1];
        const totalDur = Math.max(4, lastBeat ? lastBeat.endSec : 12);
        const rawProgress = clamp(
          (saharaTimeSec / totalDur) * Math.max(0.35, driftSpeed * 6.0),
          0,
          1
        );
        const easedProgress =
          rawProgress < 0.5
            ? 4 * rawProgress * rawProgress * rawProgress
            : 1 - Math.pow(-2 * rawProgress + 2, 3) / 2;

        if (activeCfg.cameraDriftMode === 'push-in') {
          camOffsetX = THREE.MathUtils.lerp(-0.14, 0.14, easedProgress) * moveAmp;
          camOffsetY = THREE.MathUtils.lerp(-0.03, 0.04, easedProgress) * moveAmp;
          camZ = SAHARA_CAMERA_BASE_Z - easedProgress * 1.35 * moveAmp;
        } else {
          // Smooth one-way horizontal horizon drift + gentle forward push-in
          camOffsetX = THREE.MathUtils.lerp(-0.42, 0.42, easedProgress) * moveAmp;
          camOffsetY = THREE.MathUtils.lerp(-0.02, 0.03, easedProgress) * moveAmp;
          camZ = SAHARA_CAMERA_BASE_Z - easedProgress * 0.55 * moveAmp;
        }
      }

      if (this.activeStylePackSession?.lightingRig.fog) {
        this.activeStylePackSession.lightingRig.fog.color.set(activeCfg.horizonHazeColor);
      }

      this.camera.position.set(camOffsetX, camOffsetY, camZ);
      this.camera.lookAt(camOffsetX * 0.25, camOffsetY * 0.25, SAHARA_CAMERA_TARGET_Z);
      this.controls.target.set(camOffsetX * 0.25, camOffsetY * 0.25, SAHARA_CAMERA_TARGET_Z);
      if (Math.abs(this.camera.fov - SAHARA_CAMERA_FOV_DEG) > 0.05) {
        this.camera.fov = SAHARA_CAMERA_FOV_DEG;
        this.camera.updateProjectionMatrix();
      }
      const saharaController = this.activeStylePackSession?.environment.root.userData
        .saharaController as SaharaNocturneController | undefined;
      saharaController?.updateParallax(camOffsetX, camOffsetY, parallaxAmp);
    } else {
      const rawFov = evaluateUniversalCameraInto(
        beat,
        timeSec,
        timeline.seed,
        channel,
        _camPos,
        _camTarget,
        stopMo.enabled ? 0 : resolvedVfx.shakeIntensity
      );
      const fov = stopMo.enabled ? clampStopMotionCameraFov(rawFov) : rawFov;
      this.camera.position.copy(_camPos);
      this.camera.lookAt(_camTarget);
      if (Math.abs(this.camera.fov - fov) > 0.05) {
        this.camera.fov = fov;
        this.camera.updateProjectionMatrix();
      }
      this.controls.target.copy(_camTarget);
    }

    // Sync standalone GPU volumetric point-cloud layer (keep active mesh roots visible during sampling)
    const resolvedPointCloud = pointCloudConfig ?? DEFAULT_POINT_CLOUD_CONFIG;
    const showPackProps =
      activePack?.id === 'moroccan-kitchen-stopmo' && beat.props.length > 0;
    if (activePack) {
      this.stylePackRoot.visible = true;
      this.envSet.root.visible = false;
      this.dynamicActorsGroup.visible = false;
      this.dynamicPropsGroup.visible = showPackProps;
    } else {
      this.envSet.root.visible = true;
      this.dynamicActorsGroup.visible = true;
      this.dynamicPropsGroup.visible = true;
    }

    const activeFogColor =
      this.activeStylePackSession?.lightingRig.fog.color ?? this.fog.color;
    const activeFogDensity =
      this.activeStylePackSession?.lightingRig.fog instanceof THREE.FogExp2
        ? this.activeStylePackSession.lightingRig.fog.density
        : this.fog.density;

    this.pointCloud.update({
      timeSec,
      pixelRatio: this.renderer.getPixelRatio(),
      config: resolvedPointCloud,
      palette: channel.palette,
      fogColor: activeFogColor,
      fogDensity: activeFogDensity,
      sceneSignature: activePack
        ? `pack:${activePack.id}|${beat.environment}|${this.activeStylePackSession?.actorSignature ?? ''}`
        : `${channel.id}|${beat.environment}|${this.lastActorSignature}|${this.lastPropSignature}`,
      sourceRoots: activePack
        ? [this.stylePackRoot]
        : [this.envSet.root, this.dynamicActorsGroup, this.dynamicPropsGroup],
    });

    const isSoloPointCloud = resolvedPointCloud.mode === 'solo';
    if (activePack) {
      this.stylePackRoot.visible = !isSoloPointCloud;
    } else {
      this.envSet.root.visible = !isSoloPointCloud;
      this.dynamicActorsGroup.visible = !isSoloPointCloud;
      this.dynamicPropsGroup.visible = !isSoloPointCloud;
    }

    // Resolve v2 EngineFeatureFlags (all default OFF on legacy channels so existing output is bit-for-bit unchanged)
    const flags = resolveEngineFeatureFlags(channel, timeline, featureFlagOverrides);
    const physCam = resolveBeatPhysicalCamera(beat, channel.channelDna?.dofByShotSize);

    // Tight per-shot near/far fitting for 24-bit depth buffer precision (gated behind tightNearFarFitting)
    if (isRelitPack) {
      if (this.camera.near !== 0.1 || this.camera.far !== 80) {
        this.camera.near = 0.1;
        this.camera.far = 80;
        this.camera.updateProjectionMatrix();
      }
    } else if (flags.tightNearFarFitting) {
      const fit = computeTightCameraNearFar(
        [this.camera.position.x, this.camera.position.y, this.camera.position.z],
        [this.controls.target.x, this.controls.target.y, this.controls.target.z]
      );
      if (Math.abs(this.camera.near - fit.near) > 0.005 || Math.abs(this.camera.far - fit.far) > 0.25) {
        this.camera.near = fit.near;
        this.camera.far = fit.far;
        this.camera.updateProjectionMatrix();
      }
    } else if (this.camera.near !== 0.1 || this.camera.far !== 140) {
      this.camera.near = 0.1;
      this.camera.far = 140;
      this.camera.updateProjectionMatrix();
    }

    // Critically damped auto-focus tracking (gated behind autoFocusTracking)
    if (flags.autoFocusTracking) {
      const focusEval = this.focusTracker.evaluate(beat, timeSec, this.camera.position, physCam);
      this.lastFocusDistanceM = focusEval.focusDistanceM;
    } else {
      this.lastFocusDistanceM = this.camera.position.distanceTo(this.controls.target);
    }

    // Depth-variable outline weight (gated behind depthVariableOutlines)
    this.matSys.updateDepthVariableOutlines(
      this.camera.position,
      this.lastFocusDistanceM,
      flags.depthVariableOutlines
    );

    // Midground volumetric atmosphere + parallax skyline cards (gated behind flags)
    this.depthAtmosphere.update({
      showAtmosphere: !activePack && flags.midgroundAtmosphere && !isSoloPointCloud,
      showParallaxCards: !activePack && flags.parallaxBackgroundCards && !isSoloPointCloud,
      timeSec,
      cameraPos: this.camera.position,
      palette: channel.palette,
    });

    // Resolve Authentic 2.5D Pixel Rendering Engine gate (active on rain_noir_iso or explicit pixelArt25D flag; never overrides native StylePacks)
    const usePixel25D = Boolean(
      !activePack &&
        (flags.pixelArt25D || effStyle.styleMode === 'rain_noir_iso') &&
        dofDebugView === 'final'
    );
    this.pixelPipelineActive = usePixel25D;

    if (usePixel25D) {
      // Idempotently upgrade any remaining smooth Standard/Lambert actor/prop materials in place
      upgradeSceneMaterialsToPixelArt(this.dynamicActorsGroup, {
        diffuseSteps: 4,
        specGlintStrength: 0.9,
        ditherStrength: 0.035,
        attachFacetNormalMap: true,
        normalScale: 0.48,
      });
      upgradeSceneMaterialsToPixelArt(this.dynamicPropsGroup, {
        diffuseSteps: 4,
        specGlintStrength: 1.05,
        ditherStrength: 0.03,
        attachFacetNormalMap: true,
        normalScale: 0.52,
      });

      this.renderer.getSize(this._renderSize);
      const targetBaseRes = flags.pixelArtResolution ?? 384;
      this.pixelPass.setSize(this._renderSize.x, this._renderSize.y, targetBaseRes);
      const lowSize = this.pixelPass.getLowResSize();
      this.wetReflection.setSize(
        Math.round(lowSize.width * 0.75),
        Math.round(lowSize.height * 0.75)
      );

      // Keep PerspectiveCamera & OrbitControls untouched; project via parallel isometric OrthoCam on isometric styles
      const activePlugin = getStylePlugin(this.activeCharacterStyleId);
      const useIsoOrtho =
        effStyle.styleMode === 'rain_noir_iso' || activePlugin?.projection === 'ortho';
      const renderCam: THREE.PerspectiveCamera | THREE.OrthographicCamera = useIsoOrtho
        ? this.pixelCameraSnapper.syncIsometricCameraFromPerspective(
            this.camera,
            this.controls.target,
            this.camera.aspect
          )
        : this.camera;

      // Final pre-render sub-pixel snapping onto discrete world-pixel boundaries
      this.pixelCameraSnapper.beginSnap(renderCam, this.controls.target, lowSize.height);

      // Planar Wet-Street Reflection Pass (inverted camera + low-res NearestFilter RT + concentric raindrop ripples)
      if (!isSoloPointCloud) {
        this.envSet.groundMesh.material = this.wetReflection.material;
        this.wetGroundActive = true;
        const wetness =
          resolvedWeather.particleType === 'rain'
            ? clamp(Math.max(0.58, resolvedWeather.particleIntensity), 0, 1)
            : resolvedWeather.atmosphereMood === 'mist' ||
                resolvedWeather.atmosphereMood === 'noir_storm'
              ? 0.58
              : effStyle.styleMode === 'rain_noir_iso'
                ? 0.78
                : 0.35;
        const rainIntensity =
          resolvedWeather.particleType === 'rain'
            ? clamp(resolvedWeather.particleIntensity, 0, 1)
            : 0;

        this.wetReflection.renderReflectionPass(
          this.renderer,
          this.scene,
          renderCam,
          this.controls.target,
          [this.envSet.groundMesh, this.envSet.groundGridGroup],
          {
            timeSec,
            wetness,
            rainIntensity,
            groundColorHex: channel.palette.ground,
            fogColor: this.fog.color,
            fogDensity: this.fog.density,
            neonAccentHex: channel.palette.accent,
            keyColorHex: cssHexToNumber(resolvedLighting.keyColor, channel.palette.keyColor),
          }
        );
      }

      // Low-Res NearestFilter Render Target Pass + zero-blur texel blit to primary viewport
      this.pixelPass.render(this.renderer, this.scene, renderCam);

      // Restore exact un-snapped camera transform immediately after render so controllers never drift
      this.pixelCameraSnapper.endSnap(renderCam);
    } else {
      if (this.wetGroundActive) {
        this.envSet.groundMesh.material = this.matSys.getMaterial('ground');
        this.wetGroundActive = false;
      }

      // Pass Order: when physicalDof, VFX dofBlur override, Moroccan default bokeh, or debugView is active, render Color+Depth RT -> Physical DoF Pass
      const vfxDofOverrideActive = sceneOverrides.vfx.enabled && resolvedVfx.dofBlur !== undefined;
      const vfxDofBlurNorm = clamp(
        resolvedVfx.dofBlur ?? (isMoroccanPack ? 0.75 : 0.65),
        0,
        1
      );
      const isMoroccanPrepOverhead =
        isMoroccanPack &&
        (beat.recipeStage === 'prep'
          ? beat.recipeOverlay?.kind !== 'hook_title'
          : /\b(overhead|prep)\b/i.test(`${beat.shotLabel ?? ''} ${beat.title ?? ''}`));
      const moroccanAutoDof = isMoroccanPack && !isMoroccanPrepOverhead && vfxDofBlurNorm > 0.01;
      const shouldUseDofPass = vfxDofOverrideActive
        ? vfxDofBlurNorm > 0.01 || dofDebugView !== 'final'
        : moroccanAutoDof || flags.physicalDof || dofDebugView !== 'final';

      if (shouldUseDofPass) {
        const camSpeed =
          Math.hypot(
            beat.cameraEnd.pos[0] - beat.cameraStart.pos[0],
            beat.cameraEnd.pos[1] - beat.cameraStart.pos[1],
            beat.cameraEnd.pos[2] - beat.cameraStart.pos[2]
          ) / dur;
        const effectivePhysCam =
          vfxDofOverrideActive || isMoroccanPack
            ? {
                ...physCam,
                fStop: isMoroccanPack ? 3.2 : physCam.fStop,
                maxCoCPx: Math.max(0, vfxDofBlurNorm * (isMoroccanPack ? 15.5 : 20)),
              }
            : physCam;
        this.dofPass.render(this.renderer, this.scene, this.camera, {
          focusDistanceM: this.lastFocusDistanceM,
          physicalCamera: effectivePhysCam,
          debugView: dofDebugView,
          bloomStrength: isMoroccanPack ? 0.04 : 0.16,
          grainAmount: isMoroccanPack
            ? 0.0
            : flags.reducedFlash
            ? 0.03
            : (channel.channelDna?.styleFingerprint.grainLevel ?? 0.08),
          frameSeed: timeline.seed + Math.floor(timeSec * Math.max(1, timeline.fps)),
          warmFgBias: isMoroccanPack
            ? 0
            : flags.layerValueSeparation
            ? (channel.channelDna?.styleFingerprint.warmForegroundBias ?? 0.12)
            : 0,
          coolBgBias: isMoroccanPack
            ? 0
            : flags.layerValueSeparation
            ? (channel.channelDna?.styleFingerprint.coolBackgroundBias ?? 0.18)
            : 0,
          cameraSpeedMps: camSpeed,
          applyAcesSrgb: isMoroccanPack,
          exposure: isMoroccanPack ? this.renderer.toneMappingExposure : 1.0,
        });
      } else {
        this.renderer.render(this.scene, this.camera);
      }
    }
  }

  public getLastFocusDistanceM(): number {
    return this.lastFocusDistanceM;
  }

  /** Exposes active 2.5D Pixel Rendering Engine telemetry (low-res target size, NearestFilter, snap delta, wet reflection). */
  public getPixelPipelineStats(): {
    active: boolean;
    lowResWidth: number;
    lowResHeight: number;
    minFilter: number;
    magFilter: number;
    wetReflectionActive: boolean;
    lastCameraSnap: CameraSnapResult;
  } {
    const low = this.pixelPass.getLowResSize();
    return {
      active: this.pixelPipelineActive,
      lowResWidth: low.width,
      lowResHeight: low.height,
      minFilter: this.pixelPass.renderTarget.texture.minFilter,
      magFilter: this.pixelPass.renderTarget.texture.magFilter,
      wetReflectionActive: this.wetGroundActive,
      lastCameraSnap: this.pixelCameraSnapper.getLastSnap(),
    };
  }

  /** Exposes active styleMode, Three.js material class, and live visible mesh count. */
  public getRenderDebugStats(): MaterialSystemDebugStats {
    return this.matSys.getDebugStats();
  }

  /** Exposes active GPU point-cloud stats (point count, formation, render mode, blend mode). */
  public getPointCloudStats(): PointCloudStats {
    return this.pointCloud.getStats();
  }

  /** Returns live Character Style Audit table for every actor mesh currently in the 3D stage. */
  public getCharacterStyleAudit(): CharacterStyleAuditReport {
    if (this.activeStylePackSession) {
      return auditStageCharacters(
        this.stylePackActorsGroup,
        this.activeStylePackSession.styleId
      );
    }
    return auditStageCharacters(this.dynamicActorsGroup, this.activeCharacterStyleId);
  }

  /** Exposes active native StylePack mount diagnostics for QA & Agent APIs. */
  public getActiveStylePackInfo(): {
    active: boolean;
    styleId: StylePackId | null;
    setId: EnvironmentArchetype | null;
    actorCount: number;
    actorHeightsM: number[];
  } {
    const s = this.activeStylePackSession;
    if (!s) {
      return {
        active: false,
        styleId: null,
        setId: null,
        actorCount: 0,
        actorHeightsM: [],
      };
    }
    return {
      active: true,
      styleId: s.styleId,
      setId: s.setId,
      actorCount: s.actors.length,
      actorHeightsM: s.actors.map((a) => a.built.heightM),
    };
  }

  /** Returns the active resolved character style ID. */
  public getActiveCharacterStyleId(): string {
    return this.activeStylePackSession?.styleId ?? this.activeCharacterStyleId;
  }

  /** Captures current OrbitControls camera pose so users can keyframe Start/End camera directly. */
  public captureCameraPose(): CameraPose {
    const r = (n: number) => Number(n.toFixed(2));
    return {
      pos: [r(this.camera.position.x), r(this.camera.position.y), r(this.camera.position.z)],
      target: [r(this.controls.target.x), r(this.controls.target.y), r(this.controls.target.z)],
    };
  }

  /** Pulls the Free-Look Orbit camera to an elevated 3/4 overview framing the full beat camera arc. */
  public frameCameraPathOverview(beat: UniversalBeat): void {
    const midX = (beat.cameraStart.pos[0] + beat.cameraEnd.pos[0] + beat.cameraStart.target[0]) / 3;
    const midY = (beat.cameraStart.pos[1] + beat.cameraEnd.pos[1] + beat.cameraStart.target[1]) / 3;
    const midZ = (beat.cameraStart.pos[2] + beat.cameraEnd.pos[2] + beat.cameraStart.target[2]) / 3;

    this.controls.target.set(midX, Math.max(1.2, midY), midZ);
    this.camera.position.set(midX + 6.5, Math.max(5.8, midY + 5.2), midZ + 11.5);
    this.camera.fov = 46;
    this.camera.updateProjectionMatrix();
    this.controls.update();
  }

  /** Renders an exact-resolution frame synchronously for offline MP4 export (camera path always hidden). */
  public renderImmediateForExport(
    timeSec: number,
    timeline: UniversalTimeline,
    channel: ChannelPreset,
    styleOverride: StyleOverrideState,
    sceneOverrides: SceneInspectorOverrides,
    exportWidth: number,
    exportHeight: number,
    pointCloudConfig?: PointCloudConfig,
    moroccanControls?: MoroccanStyleControls,
    activeFlowPack?: FlowScenePack | null,
    relitLook?: RelitLookConfig | null,
    saharaConfig?: SaharaNocturneConfig | null,
    flowSceneSequence?: FlowSceneSequenceItem[],
    savedFlowPacks?: FlowScenePack[]
  ): HTMLCanvasElement & { __restoreAfterCopy?: () => void } {
    const prevWidth = Math.max(320, this.container.clientWidth || 960);
    const prevHeight = Math.max(240, this.container.clientHeight || 540);
    const prevPixelRatio = this.renderer.getPixelRatio();
    const prevVelX = this.pointerVelX;
    const prevVelY = this.pointerVelY;
    const prevAccumX = this.pointerAccumX;
    const prevAccumY = this.pointerAccumY;

    // Keep MP4 export frames 100% deterministic (zero live mouse pointer perturbation)
    this.pointerVelX = 0;
    this.pointerVelY = 0;
    this.pointerAccumX = 0;
    this.pointerAccumY = 0;

    this.renderer.setPixelRatio(1);
    this.renderer.setSize(exportWidth, exportHeight, false);
    this.dofPass.setSize(exportWidth, exportHeight);
    this.pixelPass.setSize(exportWidth, exportHeight);
    const expLow = this.pixelPass.getLowResSize();
    this.wetReflection.setSize(Math.round(expLow.width * 0.75), Math.round(expLow.height * 0.75));
    this.camera.aspect = exportWidth / exportHeight;
    this.camera.updateProjectionMatrix();

    this.renderFrame(
      timeSec,
      timeline,
      channel,
      styleOverride,
      sceneOverrides,
      false,
      false, // Never show 3D camera path visualizer gizmo in final exported video
      pointCloudConfig,
      'final',
      undefined,
      moroccanControls,
      activeFlowPack,
      relitLook,
      saharaConfig,
      flowSceneSequence,
      savedFlowPacks
    );

    const canvas = this.renderer.domElement as HTMLCanvasElement & {
      __restoreAfterCopy?: () => void;
    };
    canvas.__restoreAfterCopy = () => {
      if (this.disposed) return;
      this.pointerVelX = prevVelX;
      this.pointerVelY = prevVelY;
      this.pointerAccumX = prevAccumX;
      this.pointerAccumY = prevAccumY;
      this.renderer.setPixelRatio(prevPixelRatio);
      this.camera.aspect = prevWidth / prevHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(prevWidth, prevHeight, false);
      this.dofPass.setSize(
        Math.round(prevWidth * prevPixelRatio),
        Math.round(prevHeight * prevPixelRatio)
      );
      this.pixelPass.setSize(prevWidth, prevHeight);
      const restLow = this.pixelPass.getLowResSize();
      this.wetReflection.setSize(
        Math.round(restLow.width * 0.75),
        Math.round(restLow.height * 0.75)
      );
    };
    return canvas;
  }

  private readonly _projScratch = new THREE.Vector3();
  private readonly _worldScratch = new THREE.Vector3();

  /** Projects a 3D world position onto normalized [0..1] screen fractions of the current WebGL canvas. */
  public projectWorldToScreenFrac(
    worldPos: readonly [number, number, number]
  ): { nx: number; ny: number } | null {
    this.camera.updateMatrixWorld(true);
    this._projScratch.set(worldPos[0], worldPos[1], worldPos[2]).project(this.camera);
    if (
      !Number.isFinite(this._projScratch.x) ||
      !Number.isFinite(this._projScratch.y) ||
      this._projScratch.z > 1
    ) {
      return null;
    }
    return {
      nx: this._projScratch.x * 0.5 + 0.5,
      ny: 0.5 - this._projScratch.y * 0.5,
    };
  }

  /**
   * Strict Mesh-Locked Callout Projection:
   * Returns normalized [0..1] screen anchors keyed by spawned prop `id` ONLY for active
   * Three.js props whose Object3D hierarchy is currently visible (`visible === true`),
   * projected live from `targetMesh.getWorldPosition()`. Never falls back to `(0, 0, 0)`.
   */
  public getVisiblePropScreenAnchors(): Record<string, { nx: number; ny: number }> {
    const out: Record<string, { nx: number; ny: number }> = {};
    this.scene.updateMatrixWorld(true);
    this.camera.updateMatrixWorld(true);

    const isWorldVisible = (obj: THREE.Object3D): boolean => {
      let cur: THREE.Object3D | null = obj;
      while (cur) {
        if (!cur.visible) return false;
        if (cur.scale.x <= 0.01 || cur.scale.y <= 0.01 || cur.scale.z <= 0.01) return false;
        cur = cur.parent;
      }
      return true;
    };

    for (let i = 0; i < this.activeProps.length; i++) {
      const entry = this.activeProps[i];
      const root = entry.rig.root;
      if (!isWorldVisible(root)) continue;

      // Aggregate world positions strictly from live visible Mesh children via getWorldPosition()
      let sx = 0;
      let sy = 0;
      let sz = 0;
      let visibleMeshes = 0;
      root.traverse((child) => {
        if (child instanceof THREE.Mesh && isWorldVisible(child)) {
          child.getWorldPosition(this._worldScratch);
          sx += this._worldScratch.x;
          sy += this._worldScratch.y;
          sz += this._worldScratch.z;
          visibleMeshes++;
        }
      });
      if (visibleMeshes === 0) continue;

      const cx = sx / visibleMeshes;
      const cy = sy / visibleMeshes + 0.016;
      const cz = sz / visibleMeshes;

      this._projScratch.set(cx, cy, cz).project(this.camera);
      if (
        !Number.isFinite(this._projScratch.x) ||
        !Number.isFinite(this._projScratch.y) ||
        this._projScratch.z > 1
      ) {
        continue;
      }
      out[entry.id] = {
        nx: this._projScratch.x * 0.5 + 0.5,
        ny: 0.5 - this._projScratch.y * 0.5,
      };
    }

    return out;
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.pendingTextureRepaintRaf) {
      cancelAnimationFrame(this.pendingTextureRepaintRaf);
      this.pendingTextureRepaintRaf = 0;
    }
    this.resizeObserver.disconnect();
    this.controls.dispose();
    this.cameraPathViz.dispose();
    this.weatherSys.dispose();
    this.depthAtmosphere.dispose();
    this.pointCloud.dispose();
    this.dofPass.dispose();
    this.pixelPass.dispose();
    this.wetReflection.dispose();
    this.disposeStylePackSession();
    disposeObjectGeometries(this.envSet.root);
    disposeCharacterGroup(this.dynamicActorsGroup);
    disposeObjectGeometries(this.dynamicPropsGroup);
    this.matSys.dispose();
    disposeSharedPixelNormalMaps();
    this.envRT.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
