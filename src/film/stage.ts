import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { PhysicalDofPass } from '../scene3d/dofPass';
import { DEFAULT_PHYSICAL_CAMERA } from '../scene3d/focusTracker';
import { FilmGradePass } from './gradePass';
import { SplitScreenCompositor } from './compositor/multiPass';
import { FILM_SET_REGISTRY } from './sets/setRegistry';
import { renderDeterministicScreen, renderPhotoWallCanvas } from './ui/screenEngine';
import { DepthAlphaSolidPass } from './volumetrics/depthAlpha';
import { VolumetricLayerPass } from './volumetrics/volumetricPass';
import { HELICAL_NOISE_GLSL } from './volumetrics/helicalNoise';
import {
  DEFAULT_NOISE_VOLUME_URL,
  loadNoiseVolumeTexture,
} from './volumetrics/noiseVolumeLoader';
import {
  SubFrameAccumulator,
  applySubPixelProjectionJitter,
  buildSubFrameSchedule,
} from './volumetrics/subFrameAccum';
import { StreakParticlePass } from './volumetrics/streakParticles';
import {
  WIND_FIELD_GLSL,
  applyUnifiedWindToScene,
} from './volumetrics/windField';
import {
  clamp,
  evalCameraEase,
  frameSeedHash,
  lerp,
  type FilmCameraSpec,
  type FilmDebugMode,
  type FilmFrameReport,
  type FilmLookConfig,
  type FilmMemoryStats,
  type FilmSetId,
  type FilmSetInstance,
  type FilmSetParams,
  type FilmShotSpec,
  type FilmStageContext,
  type FilmStageInitOptions,
  type FilmTextureResolution,
} from './types';

// ============================================================================
// DETERMINISTIC 16:9 LONG-FORM FILM STAGE (`src/film/stage.ts`)
// - Exposes init({ width, height, aspect, textureResolution }) and renderAt(T, shotSpec)
// - Locked Post-Pass Order (Guardrail 3):
//     3D Render -> PhysicalDofPass -> FilmGradePass -> 2D Badges Composite (LAST)
// - Guardrail 2: Caps RoomEnvironment scene.environmentIntensity strictly to
//     0.08..0.15 on dark interiors and 0.0 in set_f_deep_orbit
// - Disposes all GPU resources cleanly on set/param switches (flat memory)
// ============================================================================

const _posTmp = new THREE.Vector3();
const _targetTmp = new THREE.Vector3();

function detectSoftwareWebGL(): boolean {
  if (typeof document === 'undefined') return true;
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) return true;
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
  const gpu = String(gl.getParameter(param));
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
}

/** Deterministic canonical key for caching/rebuilding a parameterized set cleanly. */
function buildSetParamKey(
  setId: FilmSetId,
  textureResolution: FilmTextureResolution,
  params?: FilmSetParams
): string {
  const p = params ?? {};
  return JSON.stringify({
    setId,
    textureResolution,
    era: p.era ?? '1969',
    variant: p.variant ?? '',
    lampOn: p.lampOn !== false,
    lampIntensity: p.lampIntensity ?? null,
    blindsState: p.blindsState ?? 'predawn',
    monitorType: p.monitorType ?? null,
    wallPhotoCount: p.wallPhotoCount ?? null,
    props: [...(p.props ?? [])].sort(),
    lightingState: p.lightingState ?? null,
    glbAssets: p.glbAssets ?? null,
  });
}

export class FilmStage {
  private readonly container: HTMLElement;
  public readonly renderer: THREE.WebGLRenderer;
  public readonly isSoftwareGl: boolean;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly envTexture: THREE.Texture;

  private readonly dofPass: PhysicalDofPass;
  private readonly gradePass: FilmGradePass;
  private readonly splitCompositor: SplitScreenCompositor;
  private readonly dofOutRT: THREE.WebGLRenderTarget;
  private depthAlphaPass: DepthAlphaSolidPass | null = null;
  private volumetricPass: VolumetricLayerPass | null = null;
  private streakParticlePass: StreakParticlePass | null = null;
  private subFrameAccum: SubFrameAccumulator | null = null;
  private noiseVolumeTex: THREE.Data3DTexture | null = null;
  private noiseVolumeUrlLoaded = '';
  private hasAppliedWind = false;
  private rtWidth = 1280;
  private rtHeight = 720;
  private readonly screen2dCanvas: HTMLCanvasElement;
  private readonly screen2dTexture: THREE.CanvasTexture;
  private readonly pullbackRT: THREE.WebGLRenderTarget;
  private hasPullbackCapture = false;

  private activeSet: FilmSetInstance | null = null;
  private activeSetKey = '';
  private setSwitches = 0;

  private width = 1920;
  private height = 1080;
  private baseSeed = 19690720;
  private textureResolution: FilmTextureResolution = 1024;
  private glbBaseUrl = '/project/empire/assets/glb/';
  private debugMode: FilmDebugMode = 'final';
  private contextLost = false;
  private disposed = false;

  private readonly onContextLostChange?: (lost: boolean) => void;
  private readonly handleLostBound: (e: Event) => void;
  private readonly handleRestoredBound: () => void;

  constructor(
    container: HTMLElement,
    opts?: Partial<FilmStageInitOptions> & { onContextLostChange?: (lost: boolean) => void }
  ) {
    this.container = container;
    this.width = Math.max(160, Math.floor(opts?.width ?? 1920));
    this.height = Math.max(90, Math.floor(opts?.height ?? 1080));
    this.baseSeed = opts?.seed ?? 19690720;
    this.textureResolution = opts?.textureResolution ?? (this.width >= 1920 ? 4096 : 1024);
    this.glbBaseUrl = opts?.glbBaseUrl ?? '/project/empire/assets/glb/';
    this.debugMode = opts?.debugMode ?? 'final';
    this.onContextLostChange = opts?.onContextLostChange;
    this.isSoftwareGl = detectSoftwareWebGL();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping; // FilmGradePass performs controlled ACES + red-protection
    this.renderer.setPixelRatio(opts?.pixelRatio ?? 1);
    this.renderer.setSize(this.width, this.height, false);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.display = 'block';
    this.container.appendChild(this.renderer.domElement);

    this.handleLostBound = (e: Event) => {
      e.preventDefault();
      this.contextLost = true;
      this.onContextLostChange?.(true);
    };
    this.handleRestoredBound = () => {
      this.contextLost = false;
      this.onContextLostChange?.(false);
    };
    this.renderer.domElement.addEventListener('webglcontextlost', this.handleLostBound);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.handleRestoredBound);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x071109);

    // Mandatory studio environment map, strictly capped per set by Guardrail 2 (0.08..0.15 dark, 0.0 orbit)
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    this.scene.environment = this.envTexture;
    this.scene.environmentIntensity = 0.11;

    this.camera = new THREE.PerspectiveCamera(40, this.width / this.height, 0.1, 140);

    // Offscreen 2D Canvas shared between live CRT texture and full-frame flat graphic shots
    this.screen2dCanvas = document.createElement('canvas');
    this.screen2dCanvas.width = 1280;
    this.screen2dCanvas.height = 720;
    this.screen2dTexture = new THREE.CanvasTexture(this.screen2dCanvas);
    this.screen2dTexture.colorSpace = THREE.SRGBColorSpace;
    this.screen2dTexture.minFilter = THREE.LinearFilter;
    this.screen2dTexture.magFilter = THREE.LinearFilter;
    this.screen2dTexture.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());

    // Post-processing targets & passes (Guardrail 3 locked order)
    // In 4K-texture master mode (>=1920), render internal 3D target at 1280x720 on SwiftShader
    // (or native on GPU) to preserve crisp 4K bevel/texture readability without stalling CPU frames.
    const rtW = this.isSoftwareGl ? Math.min(this.width, this.textureResolution >= 4096 ? 1280 : 960) : this.width;
    const rtH = this.isSoftwareGl ? Math.min(this.height, this.textureResolution >= 4096 ? 720 : 540) : this.height;
    this.rtWidth = rtW;
    this.rtHeight = rtH;
    this.dofPass = new PhysicalDofPass(rtW, rtH);
    this.gradePass = new FilmGradePass(this.width, this.height);
    this.splitCompositor = new SplitScreenCompositor(rtW, rtH);
    this.dofOutRT = new THREE.WebGLRenderTarget(rtW, rtH, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      depthBuffer: false,
      stencilBuffer: false,
    });
    this.pullbackRT = new THREE.WebGLRenderTarget(512, 288, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      depthBuffer: false,
      stencilBuffer: false,
    });
  }

  public async init(opts: FilmStageInitOptions): Promise<{ width: number; height: number; isSoftwareGl: boolean }> {
    this.width = Math.max(160, Math.floor(opts.width));
    this.height = Math.max(90, Math.floor(opts.height));
    if (typeof opts.seed === 'number') this.baseSeed = opts.seed;
    if (opts.textureResolution) {
      this.textureResolution = opts.textureResolution;
    } else {
      this.textureResolution = this.width >= 1920 ? 4096 : 1024;
    }
    if (opts.debugMode) this.debugMode = opts.debugMode;
    if (opts.glbBaseUrl) this.glbBaseUrl = opts.glbBaseUrl;

    const aspect = opts.aspect ?? this.width / this.height;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();

    const rtW = this.isSoftwareGl ? Math.min(this.width, this.textureResolution >= 4096 ? 1280 : 960) : this.width;
    const rtH = this.isSoftwareGl ? Math.min(this.height, this.textureResolution >= 4096 ? 720 : 540) : this.height;
    this.rtWidth = rtW;
    this.rtHeight = rtH;
    this.renderer.setPixelRatio(opts.pixelRatio ?? 1);
    this.renderer.setSize(this.width, this.height, false);
    this.dofPass.setSize(rtW, rtH);
    this.gradePass.setSize(this.width, this.height);
    this.splitCompositor.setSize(rtW, rtH);
    this.dofOutRT.setSize(rtW, rtH);
    this.depthAlphaPass?.setSize(rtW, rtH);
    this.volumetricPass?.setSize(rtW, rtH);
    this.streakParticlePass?.setSize(rtW, rtH);
    this.subFrameAccum?.setSize(rtW, rtH);

    return { width: this.width, height: this.height, isSoftwareGl: this.isSoftwareGl };
  }

  public setDebugMode(mode: FilmDebugMode): void {
    this.debugMode = mode;
  }

  public afterDraw(callback: () => void): void {
    if (this.disposed) return;
    if (!this.isSoftwareGl) {
      requestAnimationFrame(callback);
      return;
    }
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
      if (state === gl.UNSIGNALED) {
        window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        window.setTimeout(callback, 60);
      }
    };
    window.setTimeout(poll, 5);
  }

  private async ensureSetMounted(setId: FilmSetId, params?: FilmSetParams): Promise<FilmSetInstance> {
    const key = buildSetParamKey(setId, this.textureResolution, params);
    if (this.activeSet && this.activeSetKey === key) {
      return this.activeSet;
    }

    if (this.activeSet) {
      this.scene.remove(this.activeSet.root);
      this.activeSet.dispose();
      this.activeSet = null;
    }

    const builder = FILM_SET_REGISTRY[setId] ?? FILM_SET_REGISTRY.set_a_desk;
    const ctx: FilmStageContext = {
      renderer: this.renderer,
      scene: this.scene,
      camera: this.camera,
      seed: this.baseSeed,
      isSoftwareGl: this.isSoftwareGl,
      textureResolution: this.textureResolution,
      glbBaseUrl: this.glbBaseUrl,
      screenTexture: this.screen2dTexture,
      pullbackTexture: this.hasPullbackCapture ? this.pullbackRT.texture : null,
    };

    const instance = await builder.build(params ?? {}, ctx);
    this.scene.add(instance.root);

    // Guardrail 2: Enforce strict RoomEnvironment intensity cap per set
    this.scene.environmentIntensity =
      setId === 'set_f_deep_orbit'
        ? 0.0
        : clamp(instance.environmentIntensity, 0.0, 0.15);

    this.scene.background = new THREE.Color(instance.backgroundHex);
    this.scene.fog =
      instance.fogColorHex !== null && instance.fogDensity > 0
        ? new THREE.FogExp2(instance.fogColorHex, instance.fogDensity)
        : null;

    this.activeSet = instance;
    this.activeSetKey = key;
    this.setSwitches++;
    this.renderer.shadowMap.needsUpdate = true;
    return instance;
  }

  private applyCamera(cam: FilmCameraSpec, progress: number, globalT: number): number {
    const u = evalCameraEase(progress, cam.easing ?? 'easeInOut');
    _posTmp.set(
      lerp(cam.posStart[0], cam.posEnd[0], u),
      lerp(cam.posStart[1], cam.posEnd[1], u),
      lerp(cam.posStart[2], cam.posEnd[2], u)
    );
    _targetTmp.set(
      lerp(cam.targetStart[0], cam.targetEnd[0], u),
      lerp(cam.targetStart[1], cam.targetEnd[1], u),
      lerp(cam.targetStart[2], cam.targetEnd[2], u)
    );

    // Subtle deterministic optical breathing (zero Math.random)
    const breathe = cam.breatheAmp ?? 0.008;
    if (breathe > 0) {
      _posTmp.x += Math.sin(globalT * 0.82) * breathe;
      _posTmp.y += Math.cos(globalT * 0.61) * breathe * 0.7;
    }

    const fov = lerp(cam.fovStart ?? 40, cam.fovEnd ?? cam.fovStart ?? 40, u);
    const rollRad = (lerp(cam.rollDegStart ?? 0, cam.rollDegEnd ?? 0, u) * Math.PI) / 180;

    this.camera.fov = fov;
    this.camera.position.copy(_posTmp);
    this.camera.lookAt(_targetTmp);
    if (Math.abs(rollRad) > 1e-5) {
      this.camera.rotateZ(rollRad);
    }
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();

    return cam.focusDistanceM ?? Math.max(0.5, _posTmp.distanceTo(_targetTmp));
  }

  private ensureDepthAlphaPass(): DepthAlphaSolidPass {
    if (!this.depthAlphaPass) {
      this.depthAlphaPass = new DepthAlphaSolidPass(this.renderer, this.rtWidth, this.rtHeight);
    }
    return this.depthAlphaPass;
  }

  private ensureVolumetricPass(): VolumetricLayerPass {
    if (!this.volumetricPass) {
      this.volumetricPass = new VolumetricLayerPass(this.renderer, this.rtWidth, this.rtHeight, {
        windGlsl: WIND_FIELD_GLSL,
        helicalGlsl: HELICAL_NOISE_GLSL,
      });
    }
    return this.volumetricPass;
  }

  private ensureStreakParticlePass(): StreakParticlePass {
    if (!this.streakParticlePass) {
      this.streakParticlePass = new StreakParticlePass(
        this.renderer,
        this.rtWidth,
        this.rtHeight,
        WIND_FIELD_GLSL
      );
    }
    return this.streakParticlePass;
  }

  private ensureSubFrameAccum(): SubFrameAccumulator {
    if (!this.subFrameAccum) {
      this.subFrameAccum = new SubFrameAccumulator(this.renderer, this.rtWidth, this.rtHeight);
    }
    return this.subFrameAccum;
  }

  /** Renders a 3D scene pass into `destTarget` through PhysicalDofPass (or Albedo-Only inspection). */
  private render3DIntoTarget(
    destTarget: THREE.WebGLRenderTarget,
    cam: FilmCameraSpec,
    focusDist: number,
    frameSeed: number,
    globalT: number,
    look?: FilmLookConfig
  ): void {
    if (this.debugMode === 'albedoOnly') {
      // Albedo/reflection separation check (QA_RULES.md rule 11):
      // Hide volumetric FX & fog, replace materials with raw unlit albedo maps only.
      const saved = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
      const hiddenFx: THREE.Object3D[] = [];
      const temps: THREE.Material[] = [];
      const prevFog = this.scene.fog;
      const prevBg = this.scene.background;
      this.scene.fog = null;
      this.scene.background = new THREE.Color(0x161c1a);

      this.scene.traverse((obj) => {
        if (obj.userData?.isVolumetricFx && obj.visible) {
          obj.visible = false;
          hiddenFx.push(obj);
          return;
        }
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh) return;
        saved.set(mesh, mesh.material);
        const makeBasic = (m: THREE.Material): THREE.MeshBasicMaterial => {
          const std = m as THREE.MeshStandardMaterial;
          const basic = new THREE.MeshBasicMaterial({
            color: std && std.color ? std.color.clone() : new THREE.Color(0xffffff),
            map: std && std.map ? std.map : null,
            side: m.side,
            transparent: m.transparent,
            opacity: m.opacity,
          });
          temps.push(basic);
          return basic;
        };
        mesh.material = Array.isArray(mesh.material)
          ? mesh.material.map(makeBasic)
          : makeBasic(mesh.material);
      });

      this.renderer.setRenderTarget(destTarget);
      this.renderer.clear();
      this.renderer.render(this.scene, this.camera);
      this.renderer.setRenderTarget(null);

      for (const [mesh, mat] of saved) mesh.material = mat;
      for (const fx of hiddenFx) fx.visible = true;
      for (const tm of temps) tm.dispose();
      this.scene.fog = prevFog;
      this.scene.background = prevBg;
      return;
    }

    const useDepthAlpha = Boolean(
      look?.depthAlpha || look?.volumetric?.enabled || look?.streakParticles?.enabled
    );

    const dofDebug =
      this.debugMode === 'depth' ? 'depth' : this.debugMode === 'coc' ? 'coc' : 'final';
    const dofOpts = {
      focusDistanceM: focusDist,
      physicalCamera: {
        ...DEFAULT_PHYSICAL_CAMERA,
        focalLengthMm: cam.focalLengthMm ?? 42,
        fStop: cam.fStop ?? 4.2,
        maxCoCPx: this.isSoftwareGl ? 4 : 12,
      },
      debugView: dofDebug as 'final' | 'depth' | 'coc',
      bloomStrength: 0.14,
      grainAmount: 0.0, // FilmGradePass handles unified archival grain cleanly
      frameSeed,
      warmFgBias: 0.04,
      coolBgBias: 0.06,
      tapCount: this.isSoftwareGl ? 4 : 32,
    };

    // Step 8: Apply unified deterministic wind field to any wind-swayable foliage/cloth in scene
    if (look?.wind?.enabled) {
      applyUnifiedWindToScene(this.scene, globalT, look.wind);
      this.hasAppliedWind = true;
    } else if (this.hasAppliedWind) {
      applyUnifiedWindToScene(this.scene, globalT, undefined);
      this.hasAppliedWind = false;
    }

    if (useDepthAlpha) {
      // Step 1: Solid pass writing exact eye-space distance into float RT alpha channel
      const daPass = this.ensureDepthAlphaPass();
      const solidRT = daPass.renderSolid(this.renderer, this.scene, this.camera);

      if (look?.depthAlphaDebug) {
        daPass.renderDebug(this.renderer, this.camera, destTarget);
        return;
      }

      let activeColorTex: THREE.Texture = daPass.rawSolidRT.texture;

      // Step 2–5: Ray-marched volumetric layer pass composited over solid using Step 1 depth-in-alpha
      if (look?.volumetric?.enabled) {
        const volPass = this.ensureVolumetricPass();
        const volRT = volPass.render(this.renderer, solidRT.texture, this.camera, {
          timeSec: globalT,
          frameSeed,
          config: look.volumetric,
          wind: look.wind,
          noiseVolumeTexture: look.volumetric.useNoiseVolume ? this.noiseVolumeTex : null,
        });
        activeColorTex = volRT.texture;
      }

      // Step 7: Instanced camera-facing streak particles occluded by Step 1 depth-in-alpha
      if (look?.streakParticles?.enabled) {
        const streakPass = this.ensureStreakParticlePass();
        const streakRT = streakPass.render(
          this.renderer,
          activeColorTex,
          solidRT.texture,
          this.camera,
          {
            timeSec: globalT,
            config: look.streakParticles,
            wind: look.wind,
            fallbackWindDirection: look.volumetric?.windDirection,
            fallbackWindSpeed: look.volumetric?.windSpeed,
          }
        );
        activeColorTex = streakRT.texture;
      }

      const depthTex = daPass.rawSolidRT.depthTexture;
      if (depthTex) {
        this.renderer.setRenderTarget(destTarget);
        this.dofPass.renderFromPrepass(
          this.renderer,
          activeColorTex,
          depthTex,
          this.camera,
          dofOpts
        );
        this.renderer.setRenderTarget(null);
        return;
      }
    }

    // Standard physical DoF path (untouched when look flags are OFF)
    this.renderer.setRenderTarget(destTarget);
    this.dofPass.render(this.renderer, this.scene, this.camera, dofOpts);
    this.renderer.setRenderTarget(null);
  }

  /** Captures an end-frame of a world shot into `pullbackRT` for Photo-Border Pullback shots (`1.14`, `4.23`, `7.20`). */
  public async capturePullbackFrom(T: number, shotSpec: FilmShotSpec): Promise<void> {
    await this.renderAt(T, shotSpec);
    this.splitCompositor.blitTextureToTarget(this.renderer, this.dofOutRT.texture, this.pullbackRT);
    this.hasPullbackCapture = true;
  }

  /**
   * Pure deterministic frame renderer: `renderAt(T, shotSpec)`.
   * Enforces Guardrail 3: 3D Render -> physicalDof -> gradePass -> 2D Badges Composite (LAST).
   */
  public async renderAt(T: number, shotSpec: FilmShotSpec): Promise<FilmFrameReport> {
    const dur = Math.max(0.04, shotSpec.t1 - shotSpec.t0);
    const localT = clamp(T - shotSpec.t0, 0, dur);
    const progress = clamp(localT / dur, 0, 1);
    const seed = frameSeedHash(T, shotSpec.shotId, this.baseSeed + (shotSpec.seedOffset ?? 0));
    const grainSeed = (seed % 100000) / 100.0;

    // Update live 2D screen canvas whenever shot includes a screenSpec or photoWallSpec
    const ctx2d = this.screen2dCanvas.getContext('2d');
    if (ctx2d) {
      if (shotSpec.renderMode === 'photo_wall' && shotSpec.photoWallSpec) {
        renderPhotoWallCanvas(
          ctx2d,
          this.screen2dCanvas.width,
          this.screen2dCanvas.height,
          localT,
          dur,
          shotSpec.photoWallSpec,
          seed
        );
        this.screen2dTexture.needsUpdate = true;
      } else if (shotSpec.screenSpec) {
        renderDeterministicScreen(
          ctx2d,
          this.screen2dCanvas.width,
          this.screen2dCanvas.height,
          T,
          progress,
          shotSpec.screenSpec,
          seed
        );
        this.screen2dTexture.needsUpdate = true;
      }
    }

    if (this.contextLost) {
      return this.buildFrameReport(T, localT, shotSpec);
    }

    // Step 4: Lazily load tileable 128^3 4-channel 3D noise volume asset only when requested
    if (shotSpec.look?.volumetric?.enabled && shotSpec.look?.volumetric?.useNoiseVolume) {
      const targetUrl = shotSpec.look.volumetric.noiseVolumeUrl ?? DEFAULT_NOISE_VOLUME_URL;
      if (!this.noiseVolumeTex || this.noiseVolumeUrlLoaded !== targetUrl) {
        this.noiseVolumeTex = await loadNoiseVolumeTexture(targetUrl);
        this.noiseVolumeUrlLoaded = targetUrl;
      }
    }

    if (shotSpec.renderMode === 'screen2d' || shotSpec.renderMode === 'photo_wall') {
      // Full-frame 2D graphic -> FilmGradePass (vignette + subtle grain + 2D Badges LAST)
      this.gradePass.render(this.renderer, this.screen2dTexture, null, {
        warmth: shotSpec.gradeWarmth ?? 0.0,
        grainAmount: 0.022,
        vignetteStrength: 0.24,
        frameSeed: grainSeed,
        bypassGrade: this.debugMode === 'albedoOnly',
        badge: shotSpec.badge,
      });
    } else if (shotSpec.renderMode === 'split' && shotSpec.splitSpec) {
      // Multi-pass Split-Screen: Left pass + Right pass -> Matte Pillar Composite -> Grade + 2D Badges LAST
      const sp = shotSpec.splitSpec;
      const renderSide = async (
        side: typeof sp.left,
        destRT: THREE.WebGLRenderTarget
      ) => {
        if (side.renderMode === 'screen2d' && side.screenSpec && ctx2d) {
          renderDeterministicScreen(
            ctx2d,
            this.screen2dCanvas.width,
            this.screen2dCanvas.height,
            T,
            progress,
            side.screenSpec,
            seed
          );
          this.screen2dTexture.needsUpdate = true;
          this.splitCompositor.blitTextureToTarget(this.renderer, this.screen2dTexture, destRT);
        } else {
          const setInst = await this.ensureSetMounted(
            side.setId ?? shotSpec.setId,
            side.setParams ?? shotSpec.setParams
          );
          const cam = side.camera ?? shotSpec.camera;
          const focusDist = this.applyCamera(cam, progress, T);
          setInst.update(localT, T, shotSpec);
          this.render3DIntoTarget(destRT, cam, focusDist, grainSeed, T, shotSpec.look);
        }
      };

      await renderSide(sp.left, this.splitCompositor.leftRT);
      await renderSide(sp.right, this.splitCompositor.rightRT);
      const splitTex = this.splitCompositor.composite(
        this.renderer,
        sp.seamX ?? 0.5,
        sp.pillarWidthPx ?? 8
      );
      this.splitCompositor.blitTextureToTarget(this.renderer, splitTex, this.dofOutRT);
      this.gradePass.render(this.renderer, splitTex, null, {
        warmth: shotSpec.gradeWarmth ?? 0.0,
        grainAmount: 0.028,
        vignetteStrength: 0.30,
        frameSeed: grainSeed,
        bypassGrade: this.debugMode !== 'final' || Boolean(shotSpec.look?.depthAlphaDebug),
        badge: shotSpec.badge,
      });
    } else {
      // Standard 3D Scene Pass: 3D Render -> physicalDof -> FilmGradePass -> 2D Badges Composite (LAST)
      const setInst = await this.ensureSetMounted(shotSpec.setId, shotSpec.setParams);
      const accumCfg = shotSpec.look?.subFrameAccum;
      const useSubFrameAccum = Boolean(accumCfg?.enabled && (accumCfg.samples ?? 1) > 1);

      let final3dTex: THREE.Texture = this.dofOutRT.texture;

      if (useSubFrameAccum && accumCfg) {
        // Step 6: Halton sub-pixel jitter + temporal shutter window in float accumulator
        const accum = this.ensureSubFrameAccum();
        const schedule = buildSubFrameSchedule(T, shotSpec.t0, shotSpec.t1, accumCfg);
        const totalN = schedule.length;

        for (let k = 0; k < totalN; k++) {
          const entry = schedule[k];
          const subLocalT = clamp(entry.subT - shotSpec.t0, 0, dur);
          const subProgress = clamp(subLocalT / dur, 0, 1);
          const subFocusDist = this.applyCamera(shotSpec.camera, subProgress, entry.subT);
          applySubPixelProjectionJitter(
            this.camera,
            entry.jitterPxX,
            entry.jitterPxY,
            this.rtWidth,
            this.rtHeight
          );
          setInst.update(subLocalT, entry.subT, shotSpec);
          const subSeed = frameSeedHash(
            entry.subT,
            shotSpec.shotId,
            this.baseSeed + (shotSpec.seedOffset ?? 0) + k * 7919
          );
          const subGrainSeed = (subSeed % 100000) / 100.0;
          this.render3DIntoTarget(
            accum.subFrameRT,
            shotSpec.camera,
            subFocusDist,
            subGrainSeed,
            entry.subT,
            shotSpec.look
          );
          accum.accumulate(this.renderer, k, totalN);
        }

        // Restore unjittered canonical camera state for telemetry/report consistency
        this.applyCamera(shotSpec.camera, progress, T);
        final3dTex = accum.getResultTexture();
      } else {
        const focusDist = this.applyCamera(shotSpec.camera, progress, T);
        setInst.update(localT, T, shotSpec);
        this.render3DIntoTarget(this.dofOutRT, shotSpec.camera, focusDist, grainSeed, T, shotSpec.look);
        final3dTex = this.dofOutRT.texture;
      }

      this.gradePass.render(this.renderer, final3dTex, null, {
        warmth: shotSpec.gradeWarmth ?? 0.0,
        grainAmount: shotSpec.setId === 'set_f_deep_orbit' ? 0.018 : 0.032,
        vignetteStrength: shotSpec.setId === 'set_f_deep_orbit' ? 0.16 : 0.36,
        frameSeed: grainSeed,
        bypassGrade: this.debugMode !== 'final' || Boolean(shotSpec.look?.depthAlphaDebug),
        badge: shotSpec.badge,
      });
    }

    return this.buildFrameReport(T, localT, shotSpec);
  }

  private buildFrameReport(T: number, localT: number, shotSpec: FilmShotSpec): FilmFrameReport {
    return {
      T: Number(T.toFixed(4)),
      localT: Number(localT.toFixed(4)),
      shotId: shotSpec.shotId,
      setId: shotSpec.setId,
      renderMode: shotSpec.renderMode,
      badge: shotSpec.badge?.kind ?? 'NONE',
      width: this.width,
      height: this.height,
      debugMode: this.debugMode,
      environmentIntensity: Number(this.scene.environmentIntensity.toFixed(3)),
      cameraPos: [
        Number(this.camera.position.x.toFixed(3)),
        Number(this.camera.position.y.toFixed(3)),
        Number(this.camera.position.z.toFixed(3)),
      ],
      cameraTarget: [
        Number(_targetTmp.x.toFixed(3)),
        Number(_targetTmp.y.toFixed(3)),
        Number(_targetTmp.z.toFixed(3)),
      ],
      fovDeg: Number(this.camera.fov.toFixed(2)),
      memory: this.getMemoryStats(),
    };
  }

  public getMemoryStats(): FilmMemoryStats {
    return {
      geometries: this.renderer.info.memory.geometries,
      textures: this.renderer.info.memory.textures,
      drawCalls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
      activeSetId: this.activeSet?.id ?? null,
      setSwitches: this.setSwitches,
      environmentIntensity: Number(this.scene.environmentIntensity.toFixed(3)),
    };
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleLostBound);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.handleRestoredBound);
    if (this.activeSet) {
      this.scene.remove(this.activeSet.root);
      this.activeSet.dispose();
      this.activeSet = null;
    }
    this.dofPass.dispose();
    this.gradePass.dispose();
    this.splitCompositor.dispose();
    this.dofOutRT.dispose();
    this.depthAlphaPass?.dispose();
    this.volumetricPass?.dispose();
    this.streakParticlePass?.dispose();
    this.subFrameAccum?.dispose();
    this.pullbackRT.dispose();
    this.screen2dTexture.dispose();
    this.envTexture.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
