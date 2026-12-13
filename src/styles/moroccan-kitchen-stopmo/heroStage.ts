import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  buildMoroccanKitchenEnvironment,
  type MoroccanKitchenSetMetrics,
  type TagineLidPose,
} from './environment';
import {
  buildMoroccanKitchenLightingRig,
  createDefaultMoroccanKitchenLightingState,
  MOROCCAN_KITCHEN_CAMERA_PRESET,
} from './lighting';
import { buildMoroccanKitchenMaterials } from './materials';
import {
  evaluateMoroccanTimeline,
  type MoroccanCameraPresetId,
  type MoroccanTimelineFrameState,
} from './timeline';
import {
  DEFAULT_MOROCCAN_STYLE_CONTROLS,
  sanitizeMoroccanStyleControls,
  type MoroccanStyleControls,
} from './controls';
import type { SceneInspectorOverrides } from '../../types/story3d';
import type { StyleLightingState } from '../stylePack';
import { cssHexToNumber } from '../../scene3d/sceneConfigResolvers';

/**
 * Standalone 9:16 Vertical Hero Preview, 45s Stop-Motion Timeline & HDR Shallow-DoF Renderer
 * for `moroccan-kitchen-stopmo`.
 *
 * Keeps foreground tagine + cedar cutting board razor-sharp while smoothly blurring
 * objects behind z = -0.5m (midground copper/ceramic pots at z = -0.7m & zellige tile wall at z = -1.4m)
 * using a deterministic 32-tap golden-angle HDR bokeh disc gather + ACESFilmic tone mapping + sRGB output.
 */

const HERO_QUAD_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const HERO_DOF_TONEMAP_FRAG = /* glsl */ `
precision highp float;

uniform sampler2D tColor;
uniform sampler2D tDepth;
uniform vec2 uResolution;
uniform float uNear;
uniform float uFar;
uniform float uBlurStartDist;   // Eye-space distance corresponding to z = -0.5m
uniform float uBlurFullDist;    // Eye-space distance corresponding to z = -1.4m (zellige wall)
uniform float uMaxBlurPx;
uniform float uExposure;
uniform float uVignetteEnabled;

varying vec2 vUv;

const int TAPS = 32;
const float GOLDEN_ANGLE = 2.399963229728653;

float linearizeDepth(float rawDepth) {
  float zNdc = rawDepth * 2.0 - 1.0;
  return (2.0 * uNear * uFar) / max(0.0001, (uFar + uNear - zNdc * (uFar - uNear)));
}

// Compute subtle shallow-DoF blur radius in pixels: 0 for z >= -0.5m,
// ramping smoothly across midground pots (z = -0.7m) and background zellige wall (z = -1.4m).
float computeBlurPx(float eyeDepth) {
  float t = clamp((eyeDepth - uBlurStartDist) / max(0.05, uBlurFullDist - uBlurStartDist), 0.0, 1.0);
  // Concave physical thin-lens CoC ramp so midground pots at z = -0.7m (~22% depth span) get ~45% bokeh blur
  return pow(t, 0.52) * uMaxBlurPx;
}

// Filmic ACES approximation matching Three.js ACESFilmicToneMapping
vec3 acesToneMap(vec3 x) {
  x *= uExposure;
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

vec3 linearToSrgb(vec3 c) {
  vec3 low = c * 12.92;
  vec3 high = 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
  return mix(low, high, step(vec3(0.0031308), c));
}

void main() {
  vec3 centerHdr = texture2D(tColor, vUv).rgb;
  float centerDepth = linearizeDepth(texture2D(tDepth, vUv).r);
  float centerBlur = computeBlurPx(centerDepth);

  vec3 finalHdr = centerHdr;

  if (centerBlur > 0.35) {
    vec2 texel = 1.0 / max(vec2(1.0), uResolution);
    vec3 accum = centerHdr * 1.0;
    float weightSum = 1.0;

    for (int i = 0; i < TAPS; i++) {
      float fi = float(i);
      float rNorm = sqrt((fi + 0.5) / float(TAPS));
      float angle = fi * GOLDEN_ANGLE;
      vec2 offsetPx = vec2(cos(angle), sin(angle)) * (rNorm * centerBlur);
      vec2 sampleUv = clamp(vUv + offsetPx * texel, vec2(0.001), vec2(0.999));

      float sampleDepth = linearizeDepth(texture2D(tDepth, sampleUv).r);
      float sampleBlur = computeBlurPx(sampleDepth);

      // Foreground bleed protection: reject crisp foreground samples (z > -0.5m) from bleeding into blurred background
      float fgReject = smoothstep(0.15, 1.8, sampleBlur);
      // Soft depth similarity weight so midground pots don't halo harshly onto the zellige wall
      float depthMatch = smoothstep(rNorm * centerBlur - 1.0, rNorm * centerBlur + 2.0, max(sampleBlur, centerBlur * 0.65));
      vec3 sampleHdr = texture2D(tColor, sampleUv).rgb;

      // Highlight bokeh energy boost for glazed tiles & hammered copper speculars
      float luma = dot(sampleHdr, vec3(0.2126, 0.7152, 0.0722));
      float bokehBoost = 1.0 + max(0.0, luma - 0.75) * 1.4;

      float w = fgReject * depthMatch * bokehBoost;
      accum += sampleHdr * w;
      weightSum += w;
    }

    vec3 blurredHdr = accum / max(0.0001, weightSum);
    float blend = smoothstep(0.35, 2.0, centerBlur);
    finalHdr = mix(centerHdr, blurredHdr, blend);
  }

  // Subtle stop-motion optical vignette (controlled by existing VFX tab Vignette toggle)
  if (uVignetteEnabled > 0.5) {
    vec2 centered = vUv * 2.0 - 1.0;
    float vig = 1.0 - dot(centered * vec2(0.65, 0.55), centered * vec2(0.65, 0.55)) * 0.22;
    finalHdr *= clamp(vig, 0.78, 1.0);
  }

  vec3 mapped = acesToneMap(finalHdr);
  vec3 srgb = linearToSrgb(mapped);
  gl_FragColor = vec4(srgb, 1.0);
}
`;

export interface MoroccanHeroStageOptions {
  width?: number;
  height?: number;
  seed?: number;
  lidPose?: TagineLidPose;
  dofEnabled?: boolean;
  fitContainer?: boolean;
  initialTimeSec?: number;
  cameraOverride?: MoroccanCameraPresetId | 'auto';
}

export interface MoroccanHeroStageReport {
  width: number;
  height: number;
  lidPose: TagineLidPose;
  metrics: MoroccanKitchenSetMetrics;
  cameraPosition: readonly [number, number, number];
  cameraTarget: readonly [number, number, number];
  fovDeg: number;
  timelineState?: MoroccanTimelineFrameState;
}

export interface MoroccanTexturePreviewItem {
  id: string;
  label: string;
  spec: string;
  dataUrl: string;
}

export interface MoroccanHeroStageHandle {
  readonly renderer: THREE.WebGLRenderer;
  readonly report: MoroccanHeroStageReport;
  readonly isSoftwareWebGL: boolean;
  render(): void;
  setDofEnabled(enabled: boolean): void;
  setMoroccanControls(patch: Partial<MoroccanStyleControls>): void;
  getMoroccanControls(): MoroccanStyleControls;
  setSceneOverrides(overrides: SceneInspectorOverrides): void;
  setLidPose(pose: TagineLidPose): void;
  setTime(
    tSec: number,
    cameraOverride?: MoroccanCameraPresetId | 'auto'
  ): MoroccanTimelineFrameState | null;
  getTimelineState(): MoroccanTimelineFrameState | null;
  getProjectedPropAnchors(): Record<string, { nx: number; ny: number }>;
  afterDraw(cb: () => void): () => void;
  getTexturePreviews(): MoroccanTexturePreviewItem[];
  dispose(): void;
}

function detectSoftwareWebGL(renderer: THREE.WebGLRenderer): boolean {
  try {
    const gl = renderer.getContext();
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const str = String(
      dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)
    );
    return /SwiftShader|llvmpipe|Software|Mesa/i.test(str);
  } catch {
    return false;
  }
}

/**
 * Mounts and renders a deterministic 9:16 vertical studio stage for `moroccan-kitchen-stopmo`,
 * supporting both static hero inspection and the 45-second 12 fps stepped stop-motion timeline.
 */
export function createMoroccanKitchenHeroStage(
  container: HTMLElement,
  options?: MoroccanHeroStageOptions
): MoroccanHeroStageHandle {
  const width = Math.max(180, Math.round(options?.width ?? 720));
  const height = Math.max(320, Math.round(options?.height ?? 1280));
  const seed = options?.seed ?? 104729;
  const lidPose: TagineLidPose = options?.lidPose ?? 'offset';
  let userDofEnabled = options?.dofEnabled ?? true;
  const fitContainer = options?.fitContainer ?? false;

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: true,
  });
  renderer.setPixelRatio(1);
  renderer.setSize(width, height, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const isSoftwareWebGL = detectSoftwareWebGL(renderer);

  renderer.domElement.style.display = 'block';
  renderer.domElement.style.width = fitContainer ? '100%' : `${width}px`;
  renderer.domElement.style.height = fitContainer ? '100%' : `${height}px`;
  container.innerHTML = '';
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();

  // Procedural studio environment map (zero external HDRI files) so hammered copper & glazed zellige catch reflections
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;
  scene.environmentIntensity = 0.14;
  pmrem.dispose();

  // Build moroccan-kitchen-stopmo materials, 3-plane studio set, and 3-point lighting rig
  const materials = buildMoroccanKitchenMaterials(undefined, seed);
  const env = buildMoroccanKitchenEnvironment('studio_plaza', seed, materials, { lidPose });
  const lightState = createDefaultMoroccanKitchenLightingState(false);
  const lighting = buildMoroccanKitchenLightingRig(lightState, { forceShadows: true });

  scene.background = lighting.backgroundColor;
  scene.fog = lighting.fog;
  scene.add(env.root);
  scene.add(lighting.root);

  // 9:16 Vertical Camera (initial vFOV 40 deg, updated cleanly by timeline presets <= 45 deg)
  const preset = MOROCCAN_KITCHEN_CAMERA_PRESET;
  const camera = new THREE.PerspectiveCamera(
    preset.fovDeg,
    width / height,
    preset.near,
    preset.far
  );
  camera.position.set(preset.position[0], preset.position[1], preset.position[2]);
  const defaultTargetY = env.metrics.tagineCenter[1];
  camera.lookAt(0, defaultTargetY, 0);
  camera.updateMatrixWorld(true);

  // Pre-allocated scratch vectors for zero-allocation DoF & 3D->2D prop callout projection
  const _viewDir = new THREE.Vector3();
  const _ptBlurStart = new THREE.Vector3();
  const _ptWall = new THREE.Vector3();
  const _targetVec = new THREE.Vector3(0, defaultTargetY, 0);
  const _projVec = new THREE.Vector3();
  const _tmpWorld = new THREE.Vector3();

  let shotAllowsDof = true;
  let moroccanControls: MoroccanStyleControls = { ...DEFAULT_MOROCCAN_STYLE_CONTROLS };
  let steamIntensity = 1.0;
  let windDriftX = 0.0;
  let windDriftZ = 0.0;
  let dofBlurOverride: number | null = null;
  let currentTimeSec = options?.initialTimeSec ?? 0;

  // HDR Float RenderTarget + DepthTexture for shallow DoF + ACESFilmic composite
  const depthTex = new THREE.DepthTexture(width, height);
  depthTex.type = THREE.UnsignedIntType;
  depthTex.minFilter = THREE.NearestFilter;
  depthTex.magFilter = THREE.NearestFilter;

  const sceneRT = new THREE.WebGLRenderTarget(width, height, {
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: true,
    stencilBuffer: false,
    depthTexture: depthTex,
  });

  const quadScene = new THREE.Scene();
  const quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quadGeo = new THREE.PlaneGeometry(2, 2);
  const quadMat = new THREE.ShaderMaterial({
    vertexShader: HERO_QUAD_VERT,
    fragmentShader: HERO_DOF_TONEMAP_FRAG,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tColor: { value: sceneRT.texture },
      tDepth: { value: sceneRT.depthTexture },
      uResolution: { value: new THREE.Vector2(width, height) },
      uNear: { value: camera.near },
      uFar: { value: camera.far },
      uBlurStartDist: { value: 1.5 },
      uBlurFullDist: { value: 2.5 },
      uMaxBlurPx: { value: userDofEnabled ? (height / 1280) * 11.5 : 0.0 },
      uExposure: { value: 0.96 },
      uVignetteEnabled: { value: 1.0 },
    },
  });
  const quadMesh = new THREE.Mesh(quadGeo, quadMat);
  quadMesh.frustumCulled = false;
  quadScene.add(quadMesh);

  const syncDofUniforms = (): void => {
    _viewDir.copy(_targetVec).sub(camera.position).normalize();
    _ptBlurStart.set(0, _targetVec.y, -0.50);
    _ptWall.set(0, _targetVec.y, -1.40);
    const startDist = Math.max(0.2, _ptBlurStart.sub(camera.position).dot(_viewDir));
    const fullDist = Math.max(startDist + 0.15, _ptWall.sub(camera.position).dot(_viewDir));
    quadMat.uniforms.uBlurStartDist.value = startDist;
    quadMat.uniforms.uBlurFullDist.value = fullDist;
    const baseBlurPx = dofBlurOverride !== null ? dofBlurOverride * 18.0 : 11.5;
    quadMat.uniforms.uMaxBlurPx.value =
      userDofEnabled && shotAllowsDof ? (height / 1280) * baseBlurPx : 0.0;
  };
  syncDofUniforms();

  let currentTimelineState: MoroccanTimelineFrameState | null = null;
  let currentCameraOverride: MoroccanCameraPresetId | 'auto' = options?.cameraOverride ?? 'auto';

  const render = (): void => {
    renderer.setRenderTarget(sceneRT);
    renderer.clear();
    renderer.render(scene, camera);

    renderer.setRenderTarget(null);
    renderer.render(quadScene, quadCamera);
  };

  /**
   * Software-WebGL-safe frame-pacing helper: waits for the GPU/SwiftShader command queue
   * to complete before firing `cb`, keeping UI controls responsive during 30 fps playback.
   */
  const afterDraw = (cb: () => void): (() => void) => {
    let cancelled = false;
    const gl = renderer.getContext() as WebGL2RenderingContext;
    if (isSoftwareWebGL && typeof gl.fenceSync === 'function') {
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (cancelled) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        if (sync && gl.getSyncParameter(sync, gl.SYNC_STATUS) === gl.SIGNALED) {
          gl.deleteSync(sync);
          setTimeout(() => {
            if (!cancelled) cb();
          }, 16);
        } else {
          setTimeout(poll, 16);
        }
      };
      setTimeout(poll, 16);
      return () => {
        cancelled = true;
      };
    }

    const rafId = requestAnimationFrame(() => {
      if (!cancelled) cb();
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
    };
  };

  const setDofEnabled = (enabled: boolean): void => {
    userDofEnabled = enabled;
    syncDofUniforms();
    render();
  };

  const setLidPose = (pose: TagineLidPose): void => {
    const lidObj = env.conicalLid;
    const boardTopY = env.boardTopY;
    env.lidMaterial.opacity = 1.0;
    env.lidMaterial.transparent = false;
    env.lidMaterial.depthWrite = true;
    env.lidMaterial.needsUpdate = true;

    if (pose === 'closed') {
      lidObj.position.set(0, boardTopY + 0.045, 0);
      lidObj.rotation.set(0, Math.PI * 0.85, 0);
      lidObj.visible = true;
    } else if (pose === 'open') {
      lidObj.position.set(0, boardTopY + 0.045, 0);
      lidObj.rotation.set(0, Math.PI * 0.85, 0);
      lidObj.visible = false;
    } else {
      lidObj.position.set(0.011, boardTopY + 0.050, -0.004);
      lidObj.rotation.set(0.016, Math.PI * 0.85, -0.052);
      lidObj.visible = true;
    }
    lidObj.updateMatrixWorld(true);
    env.foodProps?.setOpenState(pose === 'open');
    report.lidPose = pose;
    render();
  };

  const report: MoroccanHeroStageReport = {
    width,
    height,
    lidPose,
    metrics: env.metrics,
    cameraPosition: [camera.position.x, camera.position.y, camera.position.z],
    cameraTarget: [0, defaultTargetY, 0],
    fovDeg: preset.fovDeg,
  };

  const setTime = (
    tSec: number,
    cameraOverride: MoroccanCameraPresetId | 'auto' = currentCameraOverride
  ): MoroccanTimelineFrameState | null => {
    if (!env.foodProps) return null;
    currentTimeSec = tSec;
    currentCameraOverride = cameraOverride;

    const frameState = evaluateMoroccanTimeline(
      tSec,
      {
        cedarBoard: env.cedarBoard,
        cooktopRig: env.cooktopRig,
        baseDish: env.baseDish,
        conicalLid: env.conicalLid,
        lidMaterial: env.lidMaterial,
        claySteamPuffs: env.claySteamPuffs,
        foodProps: env.foodProps,
        boardTopY: env.boardTopY,
        burnerTopY: env.burnerTopY,
      },
      seed,
      cameraOverride,
      {
        controls: moroccanControls,
        steamIntensity,
        windDriftX,
        windDriftZ,
      }
    );

    if (camera.fov !== frameState.cameraFovDeg) {
      camera.fov = frameState.cameraFovDeg;
      camera.updateProjectionMatrix();
    }
    camera.position.set(
      frameState.cameraPosition[0],
      frameState.cameraPosition[1],
      frameState.cameraPosition[2]
    );
    _targetVec.set(
      frameState.cameraTarget[0],
      frameState.cameraTarget[1],
      frameState.cameraTarget[2]
    );
    camera.lookAt(_targetVec);
    camera.updateMatrixWorld(true);

    shotAllowsDof = frameState.dofEnabledForShot;
    syncDofUniforms();

    currentTimelineState = frameState;
    report.cameraPosition = frameState.cameraPosition;
    report.cameraTarget = frameState.cameraTarget;
    report.fovDeg = frameState.cameraFovDeg;
    report.timelineState = frameState;

    render();
    return frameState;
  };

  const getTexturePreviews = (): MoroccanTexturePreviewItem[] => {
    const defs: Array<{ tex: THREE.Texture | undefined; id: string; label: string; spec: string }> = [
      { tex: materials.textures[0], id: 'terracotta-albedo', label: 'Terracotta Albedo', spec: '512×512 · #b86b49 · R 0.85' },
      { tex: materials.textures[1], id: 'terracotta-bump', label: 'Terracotta Bump', spec: 'Throwing rings + notched band' },
      { tex: materials.textures[2], id: 'cedar-albedo', label: 'Cedar Butcher-Block', spec: '512×512 · #b9834e→#8c582e · R 0.52' },
      { tex: materials.textures[4], id: 'zellige-albedo', label: 'Moroccan Zellige', spec: '512×512 · Blue & ochre star tile' },
      { tex: env.foodProps?.textures[0], id: 'kefta-albedo', label: 'Kefta + Parsley', spec: '512×512 · #6b3e26 + #3f6e2d · R 0.45' },
      { tex: env.foodProps?.textures[2], id: 'red-onion-albedo', label: 'Red Onion Skin', spec: '512×512 · #c85a7c vertical ridges' },
    ];
    const items: MoroccanTexturePreviewItem[] = [];
    for (const def of defs) {
      const img = def.tex?.image as HTMLCanvasElement | undefined;
      if (img && typeof img.toDataURL === 'function') {
        items.push({
          id: def.id,
          label: def.label,
          spec: def.spec,
          dataUrl: img.toDataURL('image/png'),
        });
      }
    }
    return items;
  };

  if (options?.initialTimeSec !== undefined) {
    setTime(options.initialTimeSec, currentCameraOverride);
  } else {
    render();
  }

  const projectWorldPt = (wx: number, wy: number, wz: number): { nx: number; ny: number } | null => {
    _projVec.set(wx, wy, wz).project(camera);
    if (!Number.isFinite(_projVec.x) || !Number.isFinite(_projVec.y) || _projVec.z > 1) {
      return null;
    }
    return {
      nx: _projVec.x * 0.5 + 0.5,
      ny: 0.5 - _projVec.y * 0.5,
    };
  };

  const isObjectWorldVisible = (obj: THREE.Object3D | null | undefined): boolean => {
    if (!obj) return false;
    if (obj.scale.x <= 0.05 || obj.scale.y <= 0.05 || obj.scale.z <= 0.05) return false;
    let cur: THREE.Object3D | null = obj;
    while (cur) {
      if (!cur.visible) return false;
      cur = cur.parent;
    }
    return true;
  };

  const getProjectedPropAnchors = (): Record<string, { nx: number; ny: number }> => {
    const out: Record<string, { nx: number; ny: number }> = {};
    scene.updateMatrixWorld(true);
    camera.updateMatrixWorld(true);
    const fp = env.foodProps;
    if (!fp) return out;

    // 1. Onion anchor: strictly bound to live visible whole onion OR visible diced onion cubes
    if (isObjectWorldVisible(fp.wholeOnionMesh)) {
      fp.wholeOnionMesh.getWorldPosition(_tmpWorld);
      const p = projectWorldPt(_tmpWorld.x, _tmpWorld.y + 0.025, _tmpWorld.z);
      if (p) out.onion = p;
    } else {
      let sx = 0;
      let sy = 0;
      let sz = 0;
      let count = 0;
      for (let i = 0; i < fp.dicedCubes.length; i++) {
        const cubeObj = fp.dicedCubes[i].mesh;
        if (isObjectWorldVisible(cubeObj)) {
          cubeObj.getWorldPosition(_tmpWorld);
          sx += _tmpWorld.x;
          sy += _tmpWorld.y;
          sz += _tmpWorld.z;
          count++;
        }
      }
      if (count > 0) {
        const p = projectWorldPt(sx / count, sy / count + 0.012, sz / count);
        if (p) out.onion = p;
      }
    }

    // 2. Tomatoes anchor: strictly bound to live visible 2-tomato prep group on the board
    if (isObjectWorldVisible(fp.prepTomatoesGroup)) {
      fp.prepTomatoesGroup.getWorldPosition(_tmpWorld);
      const p = projectWorldPt(_tmpWorld.x, _tmpWorld.y + 0.024, _tmpWorld.z);
      if (p) out.tomato = p;
    }

    // 3. Kefta meatballs anchor: strictly bound to centroid of visible meatballs
    {
      let sx = 0;
      let sy = 0;
      let sz = 0;
      let count = 0;
      for (let i = 0; i < fp.meatballs.length; i++) {
        const mbObj = fp.meatballs[i].mesh;
        if (isObjectWorldVisible(mbObj)) {
          mbObj.getWorldPosition(_tmpWorld);
          sx += _tmpWorld.x;
          sy += _tmpWorld.y;
          sz += _tmpWorld.z;
          count++;
        }
      }
      if (count > 0) {
        const p = projectWorldPt(sx / count, sy / count + 0.016, sz / count);
        if (p) out.kefta = p;
      }
    }

    // 4. Spices / Cumin anchor: strictly bound to live visible ceramic spice pinch bowl on the board
    if (isObjectWorldVisible(fp.spicePinchBowlGroup)) {
      fp.spicePinchBowlGroup.getWorldPosition(_tmpWorld);
      const p = projectWorldPt(_tmpWorld.x, _tmpWorld.y + 0.022, _tmpWorld.z);
      if (p) out.spices = p;
    }

    // 5. Eggs anchor: strictly bound to centroid of visible fried/poached eggs
    {
      let sx = 0;
      let sy = 0;
      let sz = 0;
      let count = 0;
      for (let i = 0; i < fp.eggs.length; i++) {
        const egObj = fp.eggs[i].group;
        if (isObjectWorldVisible(egObj)) {
          egObj.getWorldPosition(_tmpWorld);
          sx += _tmpWorld.x;
          sy += _tmpWorld.y;
          sz += _tmpWorld.z;
          count++;
        }
      }
      if (count > 0) {
        const p = projectWorldPt(sx / count, sy / count + 0.012, sz / count);
        if (p) out.egg = p;
      }
    }

    return out;
  };

  const setMoroccanControls = (patch: Partial<MoroccanStyleControls>): void => {
    moroccanControls = sanitizeMoroccanStyleControls({
      ...moroccanControls,
      ...patch,
    });
    if (env.foodProps) {
      setTime(currentTimeSec, currentCameraOverride);
    } else {
      render();
    }
  };

  const setSceneOverrides = (overrides: SceneInspectorOverrides): void => {
    const nextLightState: StyleLightingState = {
      ...createDefaultMoroccanKitchenLightingState(false),
    };

    if (overrides.lighting.enabled) {
      const l = overrides.lighting.config;
      nextLightState.keyColor = l.keyColor;
      nextLightState.keyIntensity = l.keyIntensity;
      nextLightState.keyAzimuthDeg = l.keyAzimuthDeg;
      nextLightState.keyElevationDeg = l.keyElevationDeg;
      nextLightState.fillColor = l.fillColor;
      nextLightState.ambientFill = l.ambientFill;
      nextLightState.rimColor = l.rimColor;
      nextLightState.rimIntensity = l.rimIntensity;
      nextLightState.rimAngleDeg = l.rimAngleDeg;
      nextLightState.shadowContrast = l.shadowContrast;
    }

    if (overrides.weather.enabled) {
      const w = overrides.weather.config;
      steamIntensity =
        w.particleType === 'none'
          ? 0
          : Math.min(2.0, Math.max(0, w.particleIntensity * 1.6));
      const rad = (w.windAngleDeg * Math.PI) / 180;
      windDriftX = Math.sin(rad) * w.windSpeed * 0.045;
      windDriftZ = Math.cos(rad) * w.windSpeed * 0.025;
      nextLightState.fogColor = cssHexToNumber(w.fogColor, nextLightState.fogColor);
      nextLightState.fogDensity = w.fogDensity;
    } else {
      steamIntensity = 1.0;
      windDriftX = 0.0;
      windDriftZ = 0.0;
    }

    lighting.applyState(nextLightState);
    scene.background = lighting.backgroundColor;
    scene.fog = lighting.fog;

    if (overrides.vfx.enabled) {
      const dofVal = Math.max(0, Math.min(1, overrides.vfx.config.dofBlur ?? 0.65));
      dofBlurOverride = dofVal;
      userDofEnabled = dofVal > 0.005;
      quadMat.uniforms.uVignetteEnabled.value = overrides.vfx.config.vignette ? 1.0 : 0.0;
    } else {
      dofBlurOverride = null;
      userDofEnabled = options?.dofEnabled ?? true;
      quadMat.uniforms.uVignetteEnabled.value = 1.0;
    }

    if (env.foodProps) {
      setTime(currentTimeSec, currentCameraOverride);
    } else {
      syncDofUniforms();
      render();
    }
  };

  return {
    renderer,
    report,
    isSoftwareWebGL,
    render,
    setDofEnabled,
    setMoroccanControls,
    getMoroccanControls: () => ({ ...moroccanControls }),
    setSceneOverrides,
    setLidPose,
    setTime,
    getTimelineState: () => currentTimelineState,
    getProjectedPropAnchors,
    afterDraw,
    getTexturePreviews,
    dispose() {
      sceneRT.depthTexture?.dispose();
      sceneRT.dispose();
      quadGeo.dispose();
      quadMat.dispose();
      envTex.dispose();
      lighting.dispose();
      env.dispose();
      materials.dispose();
      renderer.dispose();
    },
  };
}
