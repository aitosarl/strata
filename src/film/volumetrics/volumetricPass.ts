import * as THREE from 'three';
import { DEPTH_ALPHA_GLSL3_HELPERS, resolveFloatRenderTargetType } from './depthAlpha';
import type {
  VolumetricLayerConfig,
  VolumetricPresetName,
  WindFieldConfig,
} from './types';

// ============================================================================
// STEP 2: VOLUMETRIC LAYER PASS (`src/film/volumetrics/volumetricPass.ts`)
// Techniques studied from MIT-licensed crossps/tornado-3js (see THIRD-PARTY-NOTICES).
//
// Full-screen GLSL3 ray-marched atmospheric volume composited front-to-back
// over the Step 1 float solid scene using `readSceneDepthAlpha()` so the volume
// stops cleanly at solid geometry and hazes surfaces by exact eye-space distance.
//
// Features:
// - Empty-space skipping via world-space AABB slab intersection
// - Configurable maxSteps (default 64)
// - Henyey-Greenstein single scattering + 5-tap sun shadow march
// - 4 built-in presets: underwater_silt, dry_dust, morning_mist, smoke
// - 100% deterministic from frame time & seed (zero wall-clock, zero Math.random)
// ============================================================================

export interface ResolvedVolumetricPreset {
  density: number;
  color: string;
  scattering: number;
  heightFalloff: number;
  baseHeight: number;
  noiseScale: number;
  windDirection: [number, number, number];
  windSpeed: number;
  ambientColor: string;
  sunColor: string;
  sunDirection: [number, number, number];
}

export const VOLUMETRIC_PRESETS: Record<
  Exclude<VolumetricPresetName, 'custom'>,
  ResolvedVolumetricPreset
> = {
  underwater_silt: {
    density: 0.23,
    color: '#6fbdb8',
    scattering: 0.7,
    heightFalloff: 0.035,
    baseHeight: 0.0,
    noiseScale: 0.22,
    windDirection: [0.92, -0.1, 0.36],
    windSpeed: 0.65,
    ambientColor: '#2c6870',
    sunColor: '#a8f0ea',
    sunDirection: [0.25, 0.92, -0.28],
  },
  dry_dust: {
    density: 0.25,
    color: '#cfa370',
    scattering: 0.56,
    heightFalloff: 0.14,
    baseHeight: 0.0,
    noiseScale: 0.24,
    windDirection: [0.96, 0.04, 0.26],
    windSpeed: 2.8,
    ambientColor: '#4c3824',
    sunColor: '#ffd494',
    sunDirection: [0.55, 0.42, -0.72],
  },
  morning_mist: {
    density: 0.26,
    color: '#a3c8dc',
    scattering: 0.62,
    heightFalloff: 0.19,
    baseHeight: 0.0,
    noiseScale: 0.16,
    windDirection: [0.86, 0.0, 0.5],
    windSpeed: 0.9,
    ambientColor: '#2c4759',
    sunColor: '#ffe3b3',
    sunDirection: [0.46, 0.34, -0.82],
  },
  smoke: {
    density: 0.32,
    color: '#9e978d',
    scattering: 0.44,
    heightFalloff: 0.055,
    baseHeight: 0.0,
    noiseScale: 0.26,
    windDirection: [0.35, 0.85, 0.22],
    windSpeed: 1.9,
    ambientColor: '#48443f',
    sunColor: '#f7c78f',
    sunDirection: [0.5, 0.55, -0.66],
  },
};

const FULLSCREEN_VERT_GLSL3 = /* glsl */ `
out vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

export function buildVolumetricFragmentShader(extraSnippets?: {
  windGlsl?: string;
  helicalGlsl?: string;
}): string {
  const windGlsl = extraSnippets?.windGlsl ?? '';
  const helicalGlsl = extraSnippets?.helicalGlsl ?? '';

  return /* glsl */ `
precision highp float;
precision highp sampler3D;

uniform sampler2D tSolidDepthAlpha;
uniform sampler3D uNoiseVolume;
uniform float uUseNoiseVolume;

uniform vec3 uCameraPos;
uniform mat4 uInvProjection;
uniform mat4 uCameraMatrixWorld;
uniform mat4 uViewProj;
uniform float uNear;
uniform float uFar;

uniform vec3 uBoundsMin;
uniform vec3 uBoundsMax;
uniform int uMaxSteps;
uniform float uTime;
uniform float uFrameSeed;

uniform float uDensity;
uniform vec3 uColor;
uniform vec3 uAmbientColor;
uniform float uScatteringG;
uniform float uHeightFalloff;
uniform float uBaseHeight;
uniform float uNoiseScale;
uniform vec3 uWindDir;
uniform float uWindSpeed;
uniform float uWindTurbulence;
uniform float uWindHeightGrad;
uniform float uWindGustFreq;
uniform float uUseUnifiedWind;

uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uGodRaysEnabled;
uniform float uShaftStrength;
uniform float uShadowDecay;

// Step 3: Helical wound column uniforms (active when uHelicalEnabled > 0.5)
uniform float uHelicalEnabled;
uniform vec3 uHelicalCenter;
uniform float uHelicalHeight;
uniform float uHelicalWaistRadius;
uniform float uHelicalFlareRadius;
uniform float uHelicalWaistRatio;
uniform float uHelicalSpinSpeed;
uniform float uHelicalTwistPerMeter;
uniform float uHelicalWallNoise;
uniform float uHelicalSpiralGrooves;

in vec2 vUv;
out vec4 fragColor;

${DEPTH_ALPHA_GLSL3_HELPERS}
${windGlsl}

// Deterministic 3D hash / value fBm fallback when 128^3 3D noise texture is OFF
float hash31(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.x + p.y) * p.z);
}

float valueNoise3D(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  vec3 u = f * f * (3.0 - 2.0 * f);

  float n000 = hash31(i + vec3(0.0, 0.0, 0.0));
  float n100 = hash31(i + vec3(1.0, 0.0, 0.0));
  float n010 = hash31(i + vec3(0.0, 1.0, 0.0));
  float n110 = hash31(i + vec3(1.0, 1.0, 0.0));
  float n001 = hash31(i + vec3(0.0, 0.0, 1.0));
  float n101 = hash31(i + vec3(1.0, 0.0, 1.0));
  float n011 = hash31(i + vec3(0.0, 1.0, 1.0));
  float n111 = hash31(i + vec3(1.0, 1.0, 1.0));

  float nx00 = mix(n000, n100, u.x);
  float nx10 = mix(n010, n110, u.x);
  float nx01 = mix(n001, n101, u.x);
  float nx11 = mix(n011, n111, u.x);
  float nxy0 = mix(nx00, nx10, u.y);
  float nxy1 = mix(nx01, nx11, u.y);
  return mix(nxy0, nxy1, u.z);
}

vec4 sampleNoiseField(vec3 uvw) {
  if (uUseNoiseVolume > 0.5) {
    // Step 4: Tileable 128^3 4-channel 3D texture (R=base, G=erosion, B=detail, A=swirl)
    return texture(uNoiseVolume, uvw);
  }
  // Procedural 4-channel fallback (deterministic value fBm)
  vec3 p = uvw * 4.0;
  float baseShape = valueNoise3D(p) * 0.65 + valueNoise3D(p * 2.07 + 3.1) * 0.35;
  float erosion   = valueNoise3D(p * 2.4 + vec3(7.2, 1.9, 4.4));
  float detail    = valueNoise3D(p * 4.8 + vec3(2.3, 8.7, 5.1));
  float swirl     = valueNoise3D(p * 1.8 + vec3(5.6, 3.2, 9.4));
  return vec4(baseShape, erosion, detail, swirl);
}

${helicalGlsl}

// Deterministic Interleaved Gradient Noise jitter for banding-free ray start
float interleavedGradientNoise(vec2 px, float seed) {
  vec2 p = px + vec2(fract(seed * 0.317) * 97.0, fract(seed * 0.619) * 113.0);
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}

// Ray-AABB slab intersection for empty-space skipping
vec2 intersectBox(vec3 ro, vec3 rd, vec3 bMin, vec3 bMax) {
  vec3 invDir = 1.0 / max(abs(rd), vec3(1e-6)) * sign(rd + vec3(1e-12));
  vec3 t0 = (bMin - ro) * invDir;
  vec3 t1 = (bMax - ro) * invDir;
  vec3 tSmall = min(t0, t1);
  vec3 tBig   = max(t0, t1);
  float tEnter = max(max(tSmall.x, tSmall.y), tSmall.z);
  float tExit  = min(min(tBig.x, tBig.y), tBig.z);
  return vec2(tEnter, tExit);
}

// Henyey-Greenstein single-scattering phase function
float henyeyGreenstein(float cosTheta, float g) {
  float g2 = g * g;
  float denom = max(0.001, 1.0 + g2 - 2.0 * g * cosTheta);
  return (1.0 - g2) / (12.5663706 * pow(denom, 1.5));
}

float evalVolumeDensity(vec3 p) {
  // Soft AABB edge feathering so volume never hard-clips against bounding walls
  vec3 boxSize = max(vec3(0.5), uBoundsMax - uBoundsMin);
  vec3 relMin = (p - uBoundsMin) / (boxSize * 0.14);
  vec3 relMax = (uBoundsMax - p) / (boxSize * 0.14);
  vec3 edge = clamp(min(relMin, relMax), 0.0, 1.0);
  float boxFade = edge.x * edge.y * edge.z;
  if (boxFade <= 0.001) return 0.0;

  // Height falloff above reference baseHeight
  float h = max(0.0, p.y - uBaseHeight);
  float heightAtten = exp(-h * uHeightFalloff);

  // Advection displacement from unified wind field (Step 8) or local wind
  vec3 windVel = uWindDir * uWindSpeed;
  ${
    windGlsl
      ? `if (uUseUnifiedWind > 0.5) {
    windVel = evaluateWindField(p, uTime, uWindDir, uWindSpeed, uWindTurbulence, uWindHeightGrad, uWindGustFreq);
  }`
      : ''
  }

  ${
    helicalGlsl
      ? `if (uHelicalEnabled > 0.5) {
    return sampleHelicalWoundVolume(p, windVel, boxFade);
  }`
      : ''
  }

  vec3 advected = p - windVel * uTime * 0.45;
  vec3 uvw = advected * (uNoiseScale * 0.12);
  vec4 n4 = sampleNoiseField(uvw);

  // Combine 4 channels: R=base macro shape, G=erosion, B=fine detail, A=swirl warp
  vec3 swirlOffset = vec3(n4.a - 0.5, (n4.a - 0.5) * 0.5, 0.5 - n4.a) * 0.08;
  vec4 nWarped = sampleNoiseField(uvw * 1.15 + swirlOffset);
  float base = nWarped.r;
  float eroded = clamp(base - (1.0 - n4.g) * 0.32 - (1.0 - n4.b) * 0.14, 0.0, 1.0);
  float shaped = smoothstep(0.18, 0.78, eroded);

  // Retain subtle continuous atmospheric floor + billowy clouds
  float combined = mix(0.24, 1.0, shaped);
  return uDensity * heightAtten * boxFade * combined;
}

// Step 5: Geometry shadow occlusion probe against Step 1 depth-in-alpha.
// Tests whether a sun-shadow march tap passes behind solid scene geometry within
// a finite occluder thickness shell so objects carve crisp volumetric light & shadow shafts.
float probeGeometryOcclusion(vec3 worldPos) {
  vec4 clip = uViewProj * vec4(worldPos, 1.0);
  if (clip.w <= 0.001) return 1.0;
  vec2 uv = (clip.xy / clip.w) * 0.5 + 0.5;
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return 1.0;
  float rawD = texture(tSolidDepthAlpha, uv).a;
  if (rawD <= 0.0) return 1.0; // Unoccluded sky sentinel
  float sampleDist = length(worldPos - uCameraPos);
  float behind = sampleDist - rawD;
  if (behind > 0.12 && behind < 10.5) {
    float edgeIn = smoothstep(0.12, 0.75, behind);
    float edgeOut = 1.0 - smoothstep(7.5, 10.5, behind);
    return 1.0 - 0.95 * edgeIn * edgeOut;
  }
  return 1.0;
}

void main() {
  ivec2 texSz = textureSize(tSolidDepthAlpha, 0);
  ivec2 pxCoord = clamp(ivec2(gl_FragCoord.xy), ivec2(0), texSz - ivec2(1));
  vec4 solidSample = texelFetch(tSolidDepthAlpha, pxCoord, 0);
  vec3 solidColor = solidSample.rgb;
  float sceneEyeDist = (solidSample.a <= 0.0) ? uFar : solidSample.a;

  // Reconstruct world-space ray through pixel
  vec4 ndcFar = vec4(vUv * 2.0 - 1.0, 1.0, 1.0);
  vec4 viewFar = uInvProjection * ndcFar;
  vec3 viewDir = normalize(viewFar.xyz / max(1e-6, viewFar.w));
  vec3 rd = normalize((uCameraMatrixWorld * vec4(viewDir, 0.0)).xyz);
  vec3 ro = uCameraPos;

  // Empty-space skipping via AABB slab intersection
  vec2 hit = intersectBox(ro, rd, uBoundsMin, uBoundsMax);
  float tStart = max(uNear, hit.x);
  float tEnd = min(hit.y, sceneEyeDist);

  if (tStart >= tEnd || uDensity <= 1e-5) {
    fragColor = vec4(solidColor, 1.0);
    return;
  }

  int steps = clamp(uMaxSteps, 8, 128);
  float fSteps = float(steps);
  float dt = (tEnd - tStart) / fSteps;
  float jitter = interleavedGradientNoise(gl_FragCoord.xy, uFrameSeed);
  float t = tStart + jitter * dt;

  vec3 sunDir = normalize(uSunDir);
  float cosTheta = dot(rd, sunDir);
  float phase = henyeyGreenstein(cosTheta, clamp(uScatteringG, -0.9, 0.95));
  float shaftPhase = henyeyGreenstein(cosTheta, 0.76);

  vec3 accumLight = vec3(0.0);
  float transmittance = 1.0;

  // Short 5-tap sun shadow march step length scaled to volume size
  float boxDiag = length(uBoundsMax - uBoundsMin);
  float shadowStep = clamp(boxDiag * 0.032, 0.35, 2.2);
  // Progressive tap distances catch both narrow trusses and broad hull shadow beams in 5 taps
  const float TAP_MULTS[5] = float[5](0.6, 1.35, 2.35, 3.65, 5.25);

  for (int i = 0; i < 128; i++) {
    if (i >= steps || transmittance < 0.015) break;

    vec3 p = ro + rd * t;
    float d = evalVolumeDensity(p);

    if (d > 0.0004) {
      // 5-tap sun shadow march (volume self-shadowing + Step 5 geometry-occluded god rays)
      float shadowOD = 0.0;
      float geomShadow = 1.0;
      float prevMult = 0.0;
      for (int s = 0; s < 5; s++) {
        float m = TAP_MULTS[s];
        float tapDs = (m - prevMult) * shadowStep;
        prevMult = m;
        vec3 sp = p + sunDir * (shadowStep * m);
        shadowOD += evalVolumeDensity(sp) * tapDs;
        if (uGodRaysEnabled > 0.5) {
          geomShadow = min(geomShadow, probeGeometryOcclusion(sp));
        }
      }
      float sunTrans = exp(-shadowOD * max(0.25, uShadowDecay));
      // Powder / multi-scatter soft boost so edges glow naturally
      float powder = 1.0 - exp(-d * dt * 2.2);
      float scatterEnergy = mix(0.45, 1.0, powder);

      float occFactor = (uGodRaysEnabled > 0.5) ? geomShadow : 1.0;
      vec3 directLight = uSunColor * sunTrans * occFactor * (0.28 + phase * 3.8) * scatterEnergy;
      vec3 ambientLight = uAmbientColor * (0.55 + 0.45 * clamp((p.y - uBaseHeight) / 10.0, 0.0, 1.0));

      vec3 shaftLight = vec3(0.0);
      if (uGodRaysEnabled > 0.5) {
        // Step 5: In-volume god rays from the exact same 5-tap sun shadow march.
        // Occluded by solid geometry (geomShadow) and naturally attenuated by volume density.
        float rayVisibility = sunTrans * geomShadow;
        float sunForward = 0.14 + shaftPhase * 1.45;
        shaftLight = uSunColor * rayVisibility * sunForward * uShaftStrength * 0.58;
      }

      vec3 stepRadiance = uColor * (directLight + ambientLight) + shaftLight;
      float stepTrans = exp(-d * dt * 1.15);
      accumLight += transmittance * stepRadiance * (1.0 - stepTrans);
      transmittance *= stepTrans;
    }

    t += dt;
  }

  vec3 finalRgb = solidColor * transmittance + accumLight;
  fragColor = vec4(finalRgb, 1.0);
}
`;
}

export interface VolumetricRenderParams {
  timeSec: number;
  frameSeed: number;
  config: VolumetricLayerConfig;
  wind?: WindFieldConfig;
  noiseVolumeTexture?: THREE.Data3DTexture | null;
}

const _tmpColor = new THREE.Color();
const _tmpAmbient = new THREE.Color();
const _tmpSunColor = new THREE.Color();
const _tmpVec = new THREE.Vector3();
const _tmpViewProj = new THREE.Matrix4();

export class VolumetricLayerPass {
  public readonly outputRT: THREE.WebGLRenderTarget;
  private readonly quadScene: THREE.Scene;
  private readonly quadCamera: THREE.OrthographicCamera;
  private readonly quadGeo: THREE.PlaneGeometry;
  private readonly material: THREE.ShaderMaterial;
  private readonly quadMesh: THREE.Mesh;
  private readonly dummy3D: THREE.Data3DTexture;

  private width: number;
  private height: number;
  private disposed = false;

  constructor(
    renderer: THREE.WebGLRenderer,
    width: number,
    height: number,
    extraSnippets?: { windGlsl?: string; helicalGlsl?: string }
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

    // 1x1x1 fallback Data3DTexture so sampler3D is always validly bound even when Step 4 is OFF
    const dummyData = new Uint8Array([128, 128, 128, 128]);
    this.dummy3D = new THREE.Data3DTexture(dummyData, 1, 1, 1);
    this.dummy3D.format = THREE.RGBAFormat;
    this.dummy3D.type = THREE.UnsignedByteType;
    this.dummy3D.minFilter = THREE.LinearFilter;
    this.dummy3D.magFilter = THREE.LinearFilter;
    this.dummy3D.wrapS = THREE.RepeatWrapping;
    this.dummy3D.wrapT = THREE.RepeatWrapping;
    this.dummy3D.wrapR = THREE.RepeatWrapping;
    this.dummy3D.needsUpdate = true;

    this.quadScene = new THREE.Scene();
    this.quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quadGeo = new THREE.PlaneGeometry(2, 2);

    this.material = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: FULLSCREEN_VERT_GLSL3,
      fragmentShader: buildVolumetricFragmentShader(extraSnippets),
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tSolidDepthAlpha: { value: null },
        uNoiseVolume: { value: this.dummy3D },
        uUseNoiseVolume: { value: 0.0 },
        uCameraPos: { value: new THREE.Vector3() },
        uInvProjection: { value: new THREE.Matrix4() },
        uCameraMatrixWorld: { value: new THREE.Matrix4() },
        uViewProj: { value: new THREE.Matrix4() },
        uNear: { value: 0.1 },
        uFar: { value: 140.0 },
        uBoundsMin: { value: new THREE.Vector3(-18, -0.5, -18) },
        uBoundsMax: { value: new THREE.Vector3(18, 16, 18) },
        uMaxSteps: { value: 64 },
        uTime: { value: 0.0 },
        uFrameSeed: { value: 1.0 },
        uDensity: { value: 0.25 },
        uColor: { value: new THREE.Color('#a3c8dc') },
        uAmbientColor: { value: new THREE.Color('#2c4759') },
        uScatteringG: { value: 0.6 },
        uHeightFalloff: { value: 0.16 },
        uBaseHeight: { value: 0.0 },
        uNoiseScale: { value: 0.18 },
        uWindDir: { value: new THREE.Vector3(1, 0, 0.25).normalize() },
        uWindSpeed: { value: 1.5 },
        uWindTurbulence: { value: 0.35 },
        uWindHeightGrad: { value: 0.08 },
        uWindGustFreq: { value: 0.22 },
        uUseUnifiedWind: { value: 0.0 },
        uSunDir: { value: new THREE.Vector3(0.46, 0.36, -0.81).normalize() },
        uSunColor: { value: new THREE.Color('#ffe0a8') },
        uGodRaysEnabled: { value: 0.0 },
        uShaftStrength: { value: 1.5 },
        uShadowDecay: { value: 0.85 },
        // Step 3 Helical uniforms
        uHelicalEnabled: { value: 0.0 },
        uHelicalCenter: { value: new THREE.Vector3(0, 0, 0) },
        uHelicalHeight: { value: 14.0 },
        uHelicalWaistRadius: { value: 1.4 },
        uHelicalFlareRadius: { value: 4.5 },
        uHelicalWaistRatio: { value: 0.25 },
        uHelicalSpinSpeed: { value: 1.4 },
        uHelicalTwistPerMeter: { value: 0.65 },
        uHelicalWallNoise: { value: 0.35 },
        uHelicalSpiralGrooves: { value: 4.0 },
      },
    });

    this.quadMesh = new THREE.Mesh(this.quadGeo, this.material);
    this.quadMesh.frustumCulled = false;
    this.quadScene.add(this.quadMesh);
  }

  public setSize(width: number, height: number): void {
    if (this.disposed) return;
    const w = Math.max(64, Math.floor(width));
    const h = Math.max(64, Math.floor(height));
    if (w === this.width && h === this.height) return;
    this.width = w;
    this.height = h;
    this.outputRT.setSize(w, h);
  }

  public render(
    renderer: THREE.WebGLRenderer,
    solidDepthAlphaTex: THREE.Texture,
    camera: THREE.PerspectiveCamera,
    params: VolumetricRenderParams
  ): THREE.WebGLRenderTarget {
    if (this.disposed) return this.outputRT;

    const cfg = params.config;
    const presetKey =
      cfg.preset && cfg.preset !== 'custom' && cfg.preset in VOLUMETRIC_PRESETS
        ? cfg.preset
        : 'morning_mist';
    const preset = VOLUMETRIC_PRESETS[presetKey];

    const u = this.material.uniforms;
    u.tSolidDepthAlpha.value = solidDepthAlphaTex;

    const has3DTex = Boolean(cfg.useNoiseVolume && params.noiseVolumeTexture);
    u.uNoiseVolume.value = has3DTex ? params.noiseVolumeTexture : this.dummy3D;
    u.uUseNoiseVolume.value = has3DTex ? 1.0 : 0.0;

    (u.uCameraPos.value as THREE.Vector3).copy(camera.position);
    (u.uInvProjection.value as THREE.Matrix4).copy(camera.projectionMatrixInverse);
    (u.uCameraMatrixWorld.value as THREE.Matrix4).copy(camera.matrixWorld);
    _tmpViewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    (u.uViewProj.value as THREE.Matrix4).copy(_tmpViewProj);
    u.uNear.value = camera.near;
    u.uFar.value = camera.far;

    const bMin = cfg.boundsMin ?? [-18, -0.5, -18];
    const bMax = cfg.boundsMax ?? [18, 16, 18];
    (u.uBoundsMin.value as THREE.Vector3).set(bMin[0], bMin[1], bMin[2]);
    (u.uBoundsMax.value as THREE.Vector3).set(bMax[0], bMax[1], bMax[2]);

    u.uMaxSteps.value = Math.max(8, Math.min(128, Math.round(cfg.maxSteps ?? 64)));
    u.uTime.value = params.timeSec;
    u.uFrameSeed.value = params.frameSeed;

    u.uDensity.value = cfg.density ?? preset.density;
    _tmpColor.set(cfg.color ?? preset.color);
    (u.uColor.value as THREE.Color).copy(_tmpColor);
    _tmpAmbient.set(preset.ambientColor);
    (u.uAmbientColor.value as THREE.Color).copy(_tmpAmbient);
    u.uScatteringG.value = cfg.scattering ?? preset.scattering;
    u.uHeightFalloff.value = cfg.heightFalloff ?? preset.heightFalloff;
    u.uBaseHeight.value = cfg.baseHeight ?? preset.baseHeight;
    u.uNoiseScale.value = cfg.noiseScale ?? preset.noiseScale;

    // Unified wind field (Step 8) overrides local wind when enabled
    const useUnified = Boolean(params.wind?.enabled);
    u.uUseUnifiedWind.value = useUnified ? 1.0 : 0.0;
    const rawWindDir = useUnified
      ? params.wind?.direction ?? [1, 0, 0.25]
      : cfg.windDirection ?? preset.windDirection;
    _tmpVec.set(rawWindDir[0], rawWindDir[1], rawWindDir[2]);
    if (_tmpVec.lengthSq() < 1e-6) _tmpVec.set(1, 0, 0);
    _tmpVec.normalize();
    (u.uWindDir.value as THREE.Vector3).copy(_tmpVec);
    u.uWindSpeed.value = useUnified
      ? params.wind?.speed ?? 3.5
      : cfg.windSpeed ?? preset.windSpeed;
    u.uWindTurbulence.value = params.wind?.turbulence ?? 0.35;
    u.uWindHeightGrad.value = params.wind?.heightGradient ?? 0.08;
    u.uWindGustFreq.value = params.wind?.gustFreq ?? 0.22;

    // Sun & Step 5 God Rays
    const rawSunDir = cfg.godRays?.sunDirection ?? preset.sunDirection;
    _tmpVec.set(rawSunDir[0], rawSunDir[1], rawSunDir[2]);
    if (_tmpVec.lengthSq() < 1e-6) _tmpVec.set(0.45, 0.4, -0.8);
    _tmpVec.normalize();
    (u.uSunDir.value as THREE.Vector3).copy(_tmpVec);
    _tmpSunColor.set(cfg.godRays?.sunColor ?? preset.sunColor);
    (u.uSunColor.value as THREE.Color).copy(_tmpSunColor);
    u.uGodRaysEnabled.value = cfg.godRays?.enabled ? 1.0 : 0.0;
    u.uShaftStrength.value = cfg.godRays?.shaftStrength ?? 1.5;
    u.uShadowDecay.value = cfg.godRays?.decay ?? 0.85;

    // Step 3 Helical Wound Column
    const hel = cfg.helical;
    u.uHelicalEnabled.value = hel?.enabled ? 1.0 : 0.0;
    if (hel?.enabled) {
      const c = hel.center ?? [0, 0, 0];
      (u.uHelicalCenter.value as THREE.Vector3).set(c[0], c[1], c[2]);
      u.uHelicalHeight.value = Math.max(1.0, hel.height ?? 14.0);
      u.uHelicalWaistRadius.value = Math.max(0.15, hel.waistRadius ?? 1.4);
      u.uHelicalFlareRadius.value = Math.max(0.25, hel.flareRadius ?? 4.5);
      u.uHelicalWaistRatio.value = Math.max(0.05, Math.min(0.95, hel.waistHeightRatio ?? 0.25));
      u.uHelicalSpinSpeed.value = hel.spinSpeed ?? 1.4;
      u.uHelicalTwistPerMeter.value = hel.twistPerMeter ?? 0.65;
      u.uHelicalWallNoise.value = hel.wallNoise ?? 0.35;
      u.uHelicalSpiralGrooves.value = hel.spiralGrooves ?? 4.0;
    }

    const prevTarget = renderer.getRenderTarget();
    renderer.setRenderTarget(this.outputRT);
    renderer.render(this.quadScene, this.quadCamera);
    renderer.setRenderTarget(prevTarget);
    return this.outputRT;
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.outputRT.dispose();
    this.dummy3D.dispose();
    this.quadGeo.dispose();
    this.material.dispose();
    this.quadScene.clear();
  }
}
