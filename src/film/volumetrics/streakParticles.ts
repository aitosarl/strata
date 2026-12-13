import * as THREE from 'three';
import { DEPTH_ALPHA_GLSL1_HELPERS, resolveFloatRenderTargetType } from './depthAlpha';
import type {
  StreakParticlePresetName,
  StreakParticlesConfig,
  WindFieldConfig,
} from './types';

// ============================================================================
// STEP 7: STREAK PARTICLES (`src/film/volumetrics/streakParticles.ts`)
// Technique studied from MIT-licensed crossps/tornado-3js (see THIRD-PARTY-NOTICES).
//
// Instanced camera-facing velocity streak particle layer for rain, ash, spray,
// and blown dust:
// - Enforces a minimum 1-pixel screen-space width in clip space so streaks never
//   drop out or shimmer at distance
// - Samples Step 1 depth-in-alpha via `readSceneDepthAlpha()` to discard pixels
//   behind solid geometry
// - 100% seeded & deterministic from frame time (zero Math.random, stateless wrap)
// - Driven by the same wind field as the volumetric pass (Step 8)
// ============================================================================

export interface ResolvedStreakPreset {
  color: string;
  opacity: number;
  streakLength: number;
  minWidthPx: number;
  fallSpeed: number;
  count: number;
  turbulenceFlutter: number;
}

export const STREAK_PARTICLE_PRESETS: Record<StreakParticlePresetName, ResolvedStreakPreset> = {
  rain: {
    color: '#d8eeff',
    opacity: 0.72,
    streakLength: 0.14,
    minWidthPx: 1.25,
    fallSpeed: -11.5,
    count: 1400,
    turbulenceFlutter: 0.18,
  },
  ash: {
    color: '#d4c3b0',
    opacity: 0.68,
    streakLength: 0.085,
    minWidthPx: 1.85,
    fallSpeed: -1.4,
    count: 1100,
    turbulenceFlutter: 0.95,
  },
  spray: {
    color: '#e2f6f8',
    opacity: 0.76,
    streakLength: 0.11,
    minWidthPx: 1.45,
    fallSpeed: -3.6,
    count: 1300,
    turbulenceFlutter: 0.55,
  },
  blown_dust: {
    color: '#f2d3a8',
    opacity: 0.75,
    streakLength: 0.13,
    minWidthPx: 1.2,
    fallSpeed: -1.6,
    count: 1200,
    turbulenceFlutter: 0.65,
  },
};

/** Deterministic Mulberry32 PRNG for seeded instance buffers (zero Math.random). */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const COPY_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const COPY_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D tBase;
varying vec2 vUv;
void main() {
  gl_FragColor = vec4(texture2D(tBase, vUv).rgb, 1.0);
}
`;

function buildStreakVertexShader(windGlsl?: string): string {
  return /* glsl */ `
precision highp float;

attribute vec3 aBasePos;
attribute vec4 aMeta; // x=speedScale, y=lengthScale, z=phase, w=alphaScale

uniform float uTime;
uniform vec3 uBoundsMin;
uniform vec3 uBoundsMax;
uniform vec3 uWindDir;
uniform float uWindSpeed;
uniform float uWindTurbulence;
uniform float uWindHeightGrad;
uniform float uWindGustFreq;
uniform float uUseUnifiedWind;
uniform float uFallSpeed;
uniform float uStreakLength;
uniform float uMinWidthPx;
uniform float uFlutter;
uniform vec2 uResolution;
uniform vec3 uCameraPos;

varying vec2 vLocalUv;
varying float vEyeDist;
varying float vAlphaScale;
varying float vEdgeFade;

${windGlsl ?? ''}

void main() {
  vec3 boxSize = max(vec3(0.5), uBoundsMax - uBoundsMin);
  float speedScale = aMeta.x;
  float lengthScale = aMeta.y;
  float phase = aMeta.z;
  vAlphaScale = aMeta.w;
  vLocalUv = uv;

  // Base world position before advection
  vec3 startPos = uBoundsMin + aBasePos * boxSize;

  // Evaluate wind velocity from the shared deterministic wind field (Step 8) or fallback wind
  vec3 baseWind = uWindDir * uWindSpeed;
  ${
    windGlsl
      ? `if (uUseUnifiedWind > 0.5) {
    baseWind = evaluateWindField(
      startPos,
      uTime,
      uWindDir,
      uWindSpeed,
      uWindTurbulence,
      uWindHeightGrad,
      uWindGustFreq
    );
  }`
      : ''
  }

  // Deterministic harmonic flutter for organic ash / spray / dust trajectories
  vec3 flutterVel = vec3(
    sin(uTime * 2.1 + phase),
    cos(uTime * 1.7 + phase * 1.37) * 0.45,
    cos(uTime * 1.9 + phase * 0.83)
  ) * uFlutter;

  vec3 vel = (baseWind + vec3(0.0, uFallSpeed, 0.0)) * speedScale + flutterVel;

  // Stateless modular wrapping inside [boundsMin, boundsMax] -> 100% deterministic & resume-safe
  vec3 rawOffset = aBasePos * boxSize + vel * uTime;
  vec3 wrapped = mod(mod(rawOffset, boxSize) + boxSize, boxSize);
  vec3 pHead = uBoundsMin + wrapped;

  // Re-evaluate local instantaneous velocity at wrapped world position so streaks align cleanly with height gradient
  vec3 localWind = uWindDir * uWindSpeed;
  ${
    windGlsl
      ? `if (uUseUnifiedWind > 0.5) {
    localWind = evaluateWindField(
      pHead,
      uTime,
      uWindDir,
      uWindSpeed,
      uWindTurbulence,
      uWindHeightGrad,
      uWindGustFreq
    );
  }`
      : ''
  }
  vec3 instVel = (localWind + vec3(0.0, uFallSpeed, 0.0)) * speedScale + flutterVel;
  vec3 pTail = pHead - instVel * (uStreakLength * lengthScale);

  // Smooth fade near bounding box edges so wrapping is invisible
  vec3 normInBox = wrapped / boxSize;
  vec3 edgeDist = min(normInBox, 1.0 - normInBox);
  vEdgeFade = smoothstep(0.0, 0.06, min(edgeDist.x, min(edgeDist.y, edgeDist.z)));

  // Project head and tail into clip space to build a camera-facing screen-aligned streak quad
  vec4 clipHead = projectionMatrix * viewMatrix * vec4(pHead, 1.0);
  vec4 clipTail = projectionMatrix * viewMatrix * vec4(pTail, 1.0);

  // Cull streaks behind near plane
  if (clipHead.w <= 0.15 || clipTail.w <= 0.15) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    vEyeDist = 99999.0;
    return;
  }

  vec2 ndcHead = clipHead.xy / clipHead.w;
  vec2 ndcTail = clipTail.xy / clipTail.w;
  vec2 deltaPx = (ndcHead - ndcTail) * uResolution * 0.5;
  float lenPx = length(deltaPx);
  vec2 dirPx = lenPx > 1e-3 ? (deltaPx / lenPx) : vec2(0.0, -1.0);
  vec2 perpPx = vec2(-dirPx.y, dirPx.x);

  // Enforce minimum 1.0 pixel streak width and >= 1.5 pixel streak length in screen space
  float widthPx = max(1.0, uMinWidthPx);
  float clampedLenPx = max(1.5, lenPx);

  // Interpolate clip position along streak (uv.y = 0 tail -> 1 head)
  vec4 clipMid = mix(clipTail, clipHead, uv.y);
  vec3 worldPos = mix(pTail, pHead, uv.y);
  vEyeDist = length(worldPos - uCameraPos);

  // Expand slightly if projected length collapsed under 1.5px
  vec2 stretchPx = (lenPx < 1.5) ? dirPx * ((uv.y - 0.5) * clampedLenPx) : vec2(0.0);
  // Camera-facing width expansion in NDC (exact pixel width regardless of distance/resolution)
  vec2 sideOffsetPx = perpPx * (position.x * widthPx) + stretchPx;
  vec2 sideOffsetNdc = (sideOffsetPx * 2.0) / max(vec2(1.0), uResolution);

  clipMid.xy += sideOffsetNdc * clipMid.w;
  gl_Position = clipMid;
}
`;
}

const STREAK_FRAG = /* glsl */ `
precision highp float;

uniform sampler2D tSolidDepthAlpha;
uniform vec2 uResolution;
uniform float uFar;
uniform vec3 uColor;
uniform float uOpacity;

varying vec2 vLocalUv;
varying float vEyeDist;
varying float vAlphaScale;
varying float vEdgeFade;

${DEPTH_ALPHA_GLSL1_HELPERS}

void main() {
  vec2 screenUv = gl_FragCoord.xy / max(vec2(1.0), uResolution);
  float sceneDepth = readSceneDepthAlpha(tSolidDepthAlpha, screenUv, uFar);

  // Step 1 depth-in-alpha occlusion: discard particles behind solid geometry
  if (vEyeDist > sceneDepth + 0.04) {
    discard;
  }

  // Soft near-surface contact fade so streaks entering walls/ground do not pop
  float depthFade = smoothstep(0.0, 0.35, sceneDepth - vEyeDist);

  // Tapered motion-streak profile: bright leading core, soft trailing tail, crisp cross-section
  float across = 1.0 - abs(vLocalUv.x * 2.0 - 1.0);
  across = pow(clamp(across, 0.0, 1.0), 0.75);
  float along = smoothstep(0.0, 0.45, vLocalUv.y) * (1.0 - smoothstep(0.78, 1.0, vLocalUv.y));
  float headBoost = 0.75 + 0.45 * vLocalUv.y;

  float alpha = across * along * uOpacity * vAlphaScale * vEdgeFade * depthFade;
  if (alpha <= 0.004) discard;

  gl_FragColor = vec4(uColor * headBoost, clamp(alpha, 0.0, 1.0));
}
`;

export interface StreakRenderParams {
  timeSec: number;
  config: StreakParticlesConfig;
  wind?: WindFieldConfig;
  fallbackWindDirection?: [number, number, number];
  fallbackWindSpeed?: number;
}

const _tmpColor = new THREE.Color();
const _tmpWindDir = new THREE.Vector3();

export class StreakParticlePass {
  public readonly outputRT: THREE.WebGLRenderTarget;

  private readonly copyScene: THREE.Scene;
  private readonly copyCamera: THREE.OrthographicCamera;
  private readonly copyGeo: THREE.PlaneGeometry;
  private readonly copyMat: THREE.ShaderMaterial;

  private readonly particleScene: THREE.Scene;
  private readonly particleMat: THREE.ShaderMaterial;
  private particleGeo: THREE.InstancedBufferGeometry | null = null;
  private particleMesh: THREE.Mesh | null = null;
  private builtCount = 0;
  private builtSeed = -1;

  private width: number;
  private height: number;
  private disposed = false;

  constructor(
    renderer: THREE.WebGLRenderer,
    width: number,
    height: number,
    windGlsl?: string
  ) {
    this.width = Math.max(64, Math.floor(width));
    this.height = Math.max(64, Math.floor(height));
    const floatType = resolveFloatRenderTargetType(renderer);

    this.outputRT = new THREE.WebGLRenderTarget(this.width, this.height, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      type: floatType,
      depthBuffer: false,
      stencilBuffer: false,
    });

    // Base texture blit quad
    this.copyScene = new THREE.Scene();
    this.copyCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.copyGeo = new THREE.PlaneGeometry(2, 2);
    this.copyMat = new THREE.ShaderMaterial({
      vertexShader: COPY_VERT,
      fragmentShader: COPY_FRAG,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tBase: { value: null },
      },
    });
    const copyMesh = new THREE.Mesh(this.copyGeo, this.copyMat);
    copyMesh.frustumCulled = false;
    this.copyScene.add(copyMesh);

    // Instanced streak particle layer
    this.particleScene = new THREE.Scene();
    this.particleMat = new THREE.ShaderMaterial({
      vertexShader: buildStreakVertexShader(windGlsl),
      fragmentShader: STREAK_FRAG,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.NormalBlending,
      uniforms: {
        tSolidDepthAlpha: { value: null },
        uTime: { value: 0.0 },
        uBoundsMin: { value: new THREE.Vector3(-14, 0, -10) },
        uBoundsMax: { value: new THREE.Vector3(14, 16, 18) },
        uWindDir: { value: new THREE.Vector3(1, 0, 0.25).normalize() },
        uWindSpeed: { value: 2.5 },
        uWindTurbulence: { value: 0.35 },
        uWindHeightGrad: { value: 0.08 },
        uWindGustFreq: { value: 0.22 },
        uUseUnifiedWind: { value: 0.0 },
        uFallSpeed: { value: -10.0 },
        uStreakLength: { value: 0.14 },
        uMinWidthPx: { value: 1.25 },
        uFlutter: { value: 0.25 },
        uResolution: { value: new THREE.Vector2(this.width, this.height) },
        uCameraPos: { value: new THREE.Vector3() },
        uFar: { value: 140.0 },
        uColor: { value: new THREE.Color('#d8eeff') },
        uOpacity: { value: 0.72 },
      },
    });
  }

  private ensureInstances(count: number, seed: number): void {
    const safeCount = Math.max(16, Math.min(20000, Math.round(count)));
    const safeSeed = Math.floor(seed);
    if (this.particleGeo && this.builtCount === safeCount && this.builtSeed === safeSeed) {
      return;
    }

    if (this.particleMesh) {
      this.particleScene.remove(this.particleMesh);
      this.particleMesh = null;
    }
    if (this.particleGeo) {
      this.particleGeo.dispose();
      this.particleGeo = null;
    }

    const baseQuad = new THREE.PlaneGeometry(1, 1);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = baseQuad.index;
    geo.attributes.position = baseQuad.attributes.position;
    geo.attributes.uv = baseQuad.attributes.uv;
    geo.instanceCount = safeCount;

    const rng = mulberry32(safeSeed);
    const basePos = new Float32Array(safeCount * 3);
    const meta = new Float32Array(safeCount * 4);

    for (let i = 0; i < safeCount; i++) {
      basePos[i * 3] = rng();
      basePos[i * 3 + 1] = rng();
      basePos[i * 3 + 2] = rng();

      meta[i * 4] = 0.75 + rng() * 0.6; // speedScale
      meta[i * 4 + 1] = 0.7 + rng() * 0.75; // lengthScale
      meta[i * 4 + 2] = rng() * Math.PI * 2.0; // phase
      meta[i * 4 + 3] = 0.45 + rng() * 0.55; // alphaScale
    }

    geo.setAttribute('aBasePos', new THREE.InstancedBufferAttribute(basePos, 3));
    geo.setAttribute('aMeta', new THREE.InstancedBufferAttribute(meta, 4));

    const mesh = new THREE.Mesh(geo, this.particleMat);
    mesh.frustumCulled = false;
    this.particleScene.add(mesh);

    this.particleGeo = geo;
    this.particleMesh = mesh;
    this.builtCount = safeCount;
    this.builtSeed = safeSeed;
  }

  public setSize(width: number, height: number): void {
    if (this.disposed) return;
    const w = Math.max(64, Math.floor(width));
    const h = Math.max(64, Math.floor(height));
    if (w === this.width && h === this.height) return;
    this.width = w;
    this.height = h;
    this.outputRT.setSize(w, h);
    (this.particleMat.uniforms.uResolution.value as THREE.Vector2).set(w, h);
  }

  public render(
    renderer: THREE.WebGLRenderer,
    baseColorTex: THREE.Texture,
    solidDepthAlphaTex: THREE.Texture,
    camera: THREE.PerspectiveCamera,
    params: StreakRenderParams
  ): THREE.WebGLRenderTarget {
    if (this.disposed) return this.outputRT;

    const cfg = params.config;
    const presetKey: StreakParticlePresetName =
      cfg.preset && cfg.preset in STREAK_PARTICLE_PRESETS ? cfg.preset : 'rain';
    const preset = STREAK_PARTICLE_PRESETS[presetKey];

    const count = cfg.count ?? preset.count;
    const seed = cfg.seed ?? 4242;
    this.ensureInstances(count, seed);

    const u = this.particleMat.uniforms;
    u.tSolidDepthAlpha.value = solidDepthAlphaTex;
    u.uTime.value = params.timeSec;
    (u.uResolution.value as THREE.Vector2).set(this.width, this.height);
    (u.uCameraPos.value as THREE.Vector3).copy(camera.position);
    u.uFar.value = camera.far;

    const bMin = cfg.boundsMin ?? [-14, 0, -10];
    const bMax = cfg.boundsMax ?? [14, 16, 18];
    (u.uBoundsMin.value as THREE.Vector3).set(bMin[0], bMin[1], bMin[2]);
    (u.uBoundsMax.value as THREE.Vector3).set(bMax[0], bMax[1], bMax[2]);

    const useUnified = Boolean(params.wind?.enabled);
    u.uUseUnifiedWind.value = useUnified ? 1.0 : 0.0;
    const rawDir = useUnified
      ? params.wind?.direction ?? [1, 0, 0.25]
      : params.fallbackWindDirection ?? [0.85, 0, 0.25];
    _tmpWindDir.set(rawDir[0], rawDir[1], rawDir[2]);
    if (_tmpWindDir.lengthSq() < 1e-6) _tmpWindDir.set(1, 0, 0);
    _tmpWindDir.normalize();
    (u.uWindDir.value as THREE.Vector3).copy(_tmpWindDir);

    u.uWindSpeed.value = useUnified
      ? params.wind?.speed ?? 3.5
      : params.fallbackWindSpeed ?? 2.2;
    u.uWindTurbulence.value = params.wind?.turbulence ?? 0.35;
    u.uWindHeightGrad.value = params.wind?.heightGradient ?? 0.08;
    u.uWindGustFreq.value = params.wind?.gustFreq ?? 0.22;

    u.uFallSpeed.value = cfg.fallSpeed ?? preset.fallSpeed;
    u.uStreakLength.value = cfg.streakLength ?? preset.streakLength;
    u.uMinWidthPx.value = Math.max(1.0, cfg.minWidthPx ?? preset.minWidthPx);
    u.uFlutter.value = preset.turbulenceFlutter;

    _tmpColor.set(cfg.color ?? preset.color);
    (u.uColor.value as THREE.Color).copy(_tmpColor);
    u.uOpacity.value = cfg.opacity ?? preset.opacity;

    const prevTarget = renderer.getRenderTarget();
    const prevAutoClear = renderer.autoClear;

    // 1) Blit underlying solid/volumetric image into outputRT
    this.copyMat.uniforms.tBase.value = baseColorTex;
    renderer.setRenderTarget(this.outputRT);
    renderer.autoClear = true;
    renderer.render(this.copyScene, this.copyCamera);

    // 2) Draw depth-alpha-occluded instanced streak particles directly over base image
    renderer.autoClear = false;
    renderer.render(this.particleScene, camera);

    renderer.autoClear = prevAutoClear;
    renderer.setRenderTarget(prevTarget);
    return this.outputRT;
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.outputRT.dispose();
    this.copyGeo.dispose();
    this.copyMat.dispose();
    this.copyScene.clear();
    this.particleGeo?.dispose();
    this.particleMat.dispose();
    this.particleScene.clear();
  }
}
