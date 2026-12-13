import * as THREE from 'three';
import type { DofDebugViewMode, PhysicalCameraConfig } from '../types/story3d';
import { clamp } from '../ink_engine/prng';
import { DEFAULT_PHYSICAL_CAMERA, DEFAULT_SENSOR_WIDTH_MM } from './focusTracker';

// ============================================================================
// PHYSICAL DEPTH-OF-FIELD & POST-PROCESSING PASS (`src/scene3d/dofPass.ts`)
// Pass Order:
//   1. Scene + Toon Shading + Surface Hatching + Outlines -> Color+Depth RT
//   2. Linear Depth & Signed Thin-Lens CoC -> Half-Res Near/Far CoC Pre-Pass
//   3. Deterministic Golden-Angle Disc Gather (32 fixed taps, zero randomness)
//      with foreground bleed protection & bokeh highlight weighting
//   4. Edge-Aware Composite -> Subtle Bloom -> Grade -> Frame-Seeded Grain
// ============================================================================

const FULLSCREEN_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

// Pass 1: Downsample color + compute exact thin-lens signed CoC (in pixels)
const COC_DOWNSAMPLE_FRAG = /* glsl */ `
precision highp float;

uniform sampler2D tColor;
uniform sampler2D tDepth;
uniform vec2 uTexelSize;
uniform float uNear;
uniform float uFar;
uniform float uFocalLengthMm;
uniform float uSensorWidthMm;
uniform float uFStop;
uniform float uFocusDistanceM;
uniform float uViewportWidthPx;
uniform float uMaxCoCPx;

varying vec2 vUv;

float linearizeDepth(float rawDepth) {
  float zNdc = rawDepth * 2.0 - 1.0;
  return (2.0 * uNear * uFar) / max(0.0001, (uFar + uNear - zNdc * (uFar - uNear)));
}

float computeSignedCoCPx(float depthM) {
  float f = max(0.01, uFocalLengthMm * 0.001);
  float A = f / max(1.0, uFStop);
  float S1 = max(f + 0.05, uFocusDistanceM);
  float S2 = max(0.05, depthM);
  float cocM = (A * f * (S2 - S1)) / (S2 * (S1 - f));
  float cocPx = (cocM / max(0.005, uSensorWidthMm * 0.001)) * uViewportWidthPx;
  return clamp(cocPx, -uMaxCoCPx, uMaxCoCPx);
}

void main() {
  // 2x2 tent downsample preserving closest near-field CoC cleanly
  vec2 o = uTexelSize * 0.5;
  vec2 uv0 = vUv + vec2(-o.x, -o.y);
  vec2 uv1 = vUv + vec2( o.x, -o.y);
  vec2 uv2 = vUv + vec2(-o.x,  o.y);
  vec2 uv3 = vUv + vec2( o.x,  o.y);

  vec3 c0 = texture2D(tColor, uv0).rgb;
  vec3 c1 = texture2D(tColor, uv1).rgb;
  vec3 c2 = texture2D(tColor, uv2).rgb;
  vec3 c3 = texture2D(tColor, uv3).rgb;

  float d0 = linearizeDepth(texture2D(tDepth, uv0).r);
  float d1 = linearizeDepth(texture2D(tDepth, uv1).r);
  float d2 = linearizeDepth(texture2D(tDepth, uv2).r);
  float d3 = linearizeDepth(texture2D(tDepth, uv3).r);

  float coc0 = computeSignedCoCPx(d0);
  float coc1 = computeSignedCoCPx(d1);
  float coc2 = computeSignedCoCPx(d2);
  float coc3 = computeSignedCoCPx(d3);

  // Average color, preserve signed CoC with largest magnitude for smooth near/far bokeh
  vec3 avgColor = (c0 + c1 + c2 + c3) * 0.25;
  float bestCoc = coc0;
  if (abs(coc1) > abs(bestCoc)) bestCoc = coc1;
  if (abs(coc2) > abs(bestCoc)) bestCoc = coc2;
  if (abs(coc3) > abs(bestCoc)) bestCoc = coc3;

  // Encode signed CoC into [0, 1] alpha channel (0.5 = 0 px in-focus)
  float encodedCoc = clamp(0.5 + (bestCoc / max(1.0, uMaxCoCPx)) * 0.5, 0.0, 1.0);
  gl_FragColor = vec4(avgColor, encodedCoc);
}
`;

// Pass 2: Deterministic 32-tap Golden-Angle Disc Gather + Near/Far Separation + Bloom + Grade + Grain + Debug Views
const DOF_COMPOSITE_FRAG = /* glsl */ `
precision highp float;

uniform sampler2D tColor;
uniform sampler2D tDepth;
uniform sampler2D tHalfCoc;
uniform vec2 uResolution;
uniform float uNear;
uniform float uFar;
uniform float uFocalLengthMm;
uniform float uSensorWidthMm;
uniform float uFStop;
uniform float uFocusDistanceM;
uniform float uMaxCoCPx;
uniform float uBloomStrength;
uniform float uGrainAmount;
uniform float uFrameSeed;
uniform float uWarmFgBias;
uniform float uCoolBgBias;
uniform float uCameraSpeedMps;
uniform float uApplyAcesSrgb;
uniform float uExposure;
uniform int uDebugMode; // 0=final, 1=depth, 2=coc, 3=layerMask, 4=parallax
uniform int uTapCount;

varying vec2 vUv;

const int MAX_TAPS = 32;
const float GOLDEN_ANGLE = 2.399963229728653;

float linearizeDepth(float rawDepth) {
  float zNdc = rawDepth * 2.0 - 1.0;
  return (2.0 * uNear * uFar) / max(0.0001, (uFar + uNear - zNdc * (uFar - uNear)));
}

float computeSignedCoCPx(float depthM) {
  float f = max(0.01, uFocalLengthMm * 0.001);
  float A = f / max(1.0, uFStop);
  float S1 = max(f + 0.05, uFocusDistanceM);
  float S2 = max(0.05, depthM);
  float cocM = (A * f * (S2 - S1)) / (S2 * (S1 - f));
  float cocPx = (cocM / max(0.005, uSensorWidthMm * 0.001)) * uResolution.x;
  return clamp(cocPx, -uMaxCoCPx, uMaxCoCPx);
}

float hashGrain(vec2 p, float seed) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031 + seed * 0.0137);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z) - 0.5;
}

vec3 acesToneMapDof(vec3 x, float exposure) {
  x *= exposure;
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

vec3 linearToSrgbDof(vec3 c) {
  vec3 low = c * 12.92;
  vec3 high = 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
  return mix(low, high, step(vec3(0.0031308), c));
}

void main() {
  vec3 sharpColor = texture2D(tColor, vUv).rgb;
  float rawDepth = texture2D(tDepth, vUv).r;
  float centerDepth = linearizeDepth(rawDepth);
  float centerCoC = computeSignedCoCPx(centerDepth);
  float absCenterCoC = abs(centerCoC);

  // Debug View 1: Linear Depth Map
  if (uDebugMode == 1) {
    float normD = clamp((centerDepth - uNear) / max(0.1, uFar - uNear), 0.0, 1.0);
    vec3 col = mix(vec3(0.98, 0.96, 0.90), vec3(0.06, 0.14, 0.34), pow(normD, 0.55));
    gl_FragColor = vec4(col, 1.0);
    return;
  }

  // Debug View 2: Signed CoC Map (Near=Red/Amber, Focus=Green, Far=Cyan/Blue)
  if (uDebugMode == 2) {
    float n = clamp(absCenterCoC / max(1.0, uMaxCoCPx), 0.0, 1.0);
    vec3 col = absCenterCoC < 1.2
      ? vec3(0.15, 0.88, 0.36)
      : (centerCoC < 0.0
          ? mix(vec3(0.95, 0.72, 0.2), vec3(0.95, 0.18, 0.14), n)
          : mix(vec3(0.2, 0.76, 0.95), vec3(0.1, 0.24, 0.88), n));
    gl_FragColor = vec4(col, 1.0);
    return;
  }

  // Debug View 3: 3-Layer Depth Band Mask (FG 0-15%=Red, MG Hero=Green, BG=Blue)
  if (uDebugMode == 3) {
    float fgCut = uFocusDistanceM * 0.62;
    float bgCut = uFocusDistanceM * 1.42;
    vec3 col = centerDepth < fgCut
      ? vec3(0.92, 0.28, 0.22)
      : (centerDepth <= bgCut ? vec3(0.22, 0.86, 0.42) : vec3(0.2, 0.48, 0.92));
    gl_FragColor = vec4(col, 1.0);
    return;
  }

  // Debug View 4: Analytical Screen-Space Parallax Velocity Map
  if (uDebugMode == 4) {
    float vel = clamp((uCameraSpeedMps / max(0.35, centerDepth)) * 1.8, 0.0, 1.0);
    vec3 col = mix(vec3(0.08, 0.12, 0.28), vec3(1.0, 0.65, 0.18), vel);
    gl_FragColor = vec4(col, 1.0);
    return;
  }

  // Deterministic 32-tap Golden-Angle Disc Gather with separate Near / Far weights
  vec2 texel = 1.0 / max(vec2(1.0), uResolution);
  vec3 farAccum = vec3(0.0);
  float farWeightSum = 0.0;
  vec3 nearAccum = vec3(0.0);
  float nearWeightSum = 0.0;
  vec3 bloomAccum = vec3(0.0);

  // Max gather radius adapts to local CoC + neighbor near-field CoC bleed
  float halfCoC = (texture2D(tHalfCoc, vUv).a - 0.5) * 2.0 * uMaxCoCPx;
  float gatherRadiusPx = max(absCenterCoC, max(0.0, -halfCoC));

  int activeTaps = clamp(uTapCount, 4, MAX_TAPS);
  float activeTapsF = float(activeTaps);

  if (gatherRadiusPx > 0.65) {
    for (int i = 0; i < MAX_TAPS; i++) {
      if (i >= activeTaps) break;
      vec2 discOffset;
      float rNorm;
      if (activeTaps <= 8) {
        if (i == 0)      { discOffset = vec2( 0.2500,  0.0000); rNorm = 0.250; }
        else if (i == 1) { discOffset = vec2(-0.3193,  0.2924); rNorm = 0.433; }
        else if (i == 2) { discOffset = vec2( 0.0490, -0.5568); rNorm = 0.559; }
        else if (i == 3) { discOffset = vec2( 0.4316,  0.5015); rNorm = 0.661; }
        else if (i == 4) { discOffset = vec2(-0.7429, -0.1045); rNorm = 0.750; }
        else if (i == 5) { discOffset = vec2( 0.5488, -0.6216); rNorm = 0.829; }
        else if (i == 6) { discOffset = vec2(-0.0885,  0.8972); rNorm = 0.901; }
        else             { discOffset = vec2(-0.6249, -0.7399); rNorm = 0.968; }
      } else {
        float fi = float(i);
        rNorm = sqrt((fi + 0.5) / activeTapsF);
        float angle = fi * GOLDEN_ANGLE;
        discOffset = vec2(cos(angle), sin(angle)) * rNorm;
      }
      vec2 offsetPx = discOffset * gatherRadiusPx;
      vec2 sampleUv = clamp(vUv + offsetPx * texel, vec2(0.001), vec2(0.999));

      vec4 halfTap = texture2D(tHalfCoc, sampleUv);
      float sampleCoC = (halfTap.a - 0.5) * 2.0 * uMaxCoCPx;
      vec3 sampleCol = halfTap.rgb;

      // Bokeh highlight weighting (emphasizes speculars & warm lamps in bokeh discs)
      float luma = dot(sampleCol, vec3(0.2126, 0.7152, 0.0722));
      float hi = max(0.0, luma - 0.58);
      float bokehWeight = 1.0 + hi * hi * 3.2;

      if (sampleCoC < -0.5) {
        // Near-field layer: allow soft foreground edge blur over background, never corrupt sharp center unfairly
        float nearR = abs(sampleCoC);
        float w = smoothstep(rNorm * gatherRadiusPx - 0.5, rNorm * gatherRadiusPx + 1.5, nearR) * bokehWeight;
        nearAccum += sampleCol * w;
        nearWeightSum += w;
      } else {
        // Far-field layer: reject foreground/in-focus taps from leaking onto far background
        float farR = max(0.0, sampleCoC);
        float depthOk = step(0.4, farR) * smoothstep(rNorm * gatherRadiusPx - 0.5, rNorm * gatherRadiusPx + 1.5, max(farR, absCenterCoC));
        float w = depthOk * bokehWeight;
        farAccum += sampleCol * w;
        farWeightSum += w;
      }

      if (luma > 0.74) {
        bloomAccum += sampleCol * (luma - 0.74);
      }
    }
  }

  vec3 farColor = farWeightSum > 0.001 ? (farAccum / farWeightSum) : sharpColor;
  vec3 nearColor = nearWeightSum > 0.001 ? (nearAccum / nearWeightSum) : sharpColor;

  // Edge-aware full-res upsample: keep hero crisp where |centerCoC| <= 1.2px
  float farBlend = smoothstep(1.0, 4.2, max(0.0, centerCoC));
  vec3 composited = mix(sharpColor, farColor, farBlend);

  float nearAlpha = clamp(nearWeightSum / activeTapsF * 1.45, 0.0, 1.0);
  // Protect sharp in-focus hero from foreground bleed except genuine close near-field blur
  float heroProtect = 1.0 - smoothstep(0.0, 2.2, absCenterCoC);
  float nearBlend = centerCoC < -0.8
    ? smoothstep(0.8, 3.8, -centerCoC)
    : nearAlpha * (1.0 - heroProtect * 0.72);
  composited = mix(composited, nearColor, clamp(nearBlend, 0.0, 1.0));

  // Layer Value / Hue Separation (warm darker foreground, cooler lighter background)
  float fgFactor = clamp(1.0 - centerDepth / max(1.0, uFocusDistanceM * 0.85), 0.0, 1.0);
  float bgFactor = clamp((centerDepth - uFocusDistanceM * 1.15) / max(4.0, uFar * 0.45), 0.0, 1.0);
  composited = mix(composited, composited * vec3(1.04, 0.96, 0.88) * 0.90, fgFactor * uWarmFgBias);
  composited = mix(composited, composited * vec3(0.88, 0.96, 1.10) + vec3(0.03, 0.05, 0.09), bgFactor * uCoolBgBias);

  // Subtle deterministic bokeh highlight bloom
  if (uBloomStrength > 0.001) {
    composited += (bloomAccum / activeTapsF) * uBloomStrength * 1.4;
  }

  // Deterministic frame-seeded subtle film grain (post-DoF)
  if (uGrainAmount > 0.001) {
    float g = hashGrain(gl_FragCoord.xy, uFrameSeed) * uGrainAmount * 0.14;
    composited += vec3(g);
  }

  if (uApplyAcesSrgb > 0.5) {
    vec3 mapped = acesToneMapDof(max(composited, vec3(0.0)), max(0.1, uExposure));
    gl_FragColor = vec4(linearToSrgbDof(mapped), 1.0);
  } else {
    gl_FragColor = vec4(clamp(composited, 0.0, 1.0), 1.0);
  }
}
`;

export interface DofPassRenderOptions {
  focusDistanceM: number;
  physicalCamera: PhysicalCameraConfig;
  debugView: DofDebugViewMode;
  bloomStrength?: number;
  grainAmount?: number;
  frameSeed?: number;
  warmFgBias?: number;
  coolBgBias?: number;
  cameraSpeedMps?: number;
  tapCount?: number;
  applyAcesSrgb?: boolean;
  exposure?: number;
}

const DEBUG_MODE_INT: Record<DofDebugViewMode, number> = {
  final: 0,
  depth: 1,
  coc: 2,
  layerMask: 3,
  parallax: 4,
};

/**
 * Computes outline opacity/weight attenuation factor [0.15..1.0] for a given CoC (px)
 * so out-of-focus regions lose crisp lines smoothly (preventing razor-sharp lines where CoC > 3px).
 */
export function computeOutlineCoCAttenuation(absCoCPx: number): number {
  if (absCoCPx <= 1.2) return 1.0;
  return clamp(1.0 - ((absCoCPx - 1.2) / 5.5) * 0.85, 0.15, 1.0);
}

/**
 * Zero-allocation Physical DoF & Post-Processing Pipeline.
 * Owns pre-allocated full-res Color+Depth WebGLRenderTarget and half-res CoC target,
 * resized in-place and disposed cleanly on teardown.
 */
export class PhysicalDofPass {
  private sceneRT: THREE.WebGLRenderTarget;
  private halfCocRT: THREE.WebGLRenderTarget;
  private readonly quadScene: THREE.Scene;
  private readonly quadCamera: THREE.OrthographicCamera;
  private readonly quadGeo: THREE.PlaneGeometry;
  private readonly cocMaterial: THREE.ShaderMaterial;
  private readonly compositeMaterial: THREE.ShaderMaterial;
  private readonly quadMesh: THREE.Mesh;

  private width: number;
  private height: number;
  private disposed = false;

  constructor(width: number, height: number) {
    this.width = Math.max(64, Math.floor(width));
    this.height = Math.max(64, Math.floor(height));

    const depthTex = new THREE.DepthTexture(this.width, this.height);
    depthTex.type = THREE.UnsignedIntType;
    depthTex.minFilter = THREE.NearestFilter;
    depthTex.magFilter = THREE.NearestFilter;

    this.sceneRT = new THREE.WebGLRenderTarget(this.width, this.height, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      depthBuffer: true,
      stencilBuffer: false,
      depthTexture: depthTex,
    });

    this.halfCocRT = new THREE.WebGLRenderTarget(
      Math.max(32, Math.floor(this.width * 0.5)),
      Math.max(32, Math.floor(this.height * 0.5)),
      {
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        format: THREE.RGBAFormat,
        depthBuffer: false,
        stencilBuffer: false,
      }
    );

    this.quadScene = new THREE.Scene();
    this.quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quadGeo = new THREE.PlaneGeometry(2, 2);

    this.cocMaterial = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: COC_DOWNSAMPLE_FRAG,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tColor: { value: this.sceneRT.texture },
        tDepth: { value: this.sceneRT.depthTexture },
        uTexelSize: { value: new THREE.Vector2(1 / this.width, 1 / this.height) },
        uNear: { value: 0.3 },
        uFar: { value: 65.0 },
        uFocalLengthMm: { value: DEFAULT_PHYSICAL_CAMERA.focalLengthMm },
        uSensorWidthMm: { value: DEFAULT_SENSOR_WIDTH_MM },
        uFStop: { value: DEFAULT_PHYSICAL_CAMERA.fStop },
        uFocusDistanceM: { value: 8.0 },
        uViewportWidthPx: { value: this.width },
        uMaxCoCPx: { value: 18.0 },
      },
    });

    this.compositeMaterial = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: DOF_COMPOSITE_FRAG,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tColor: { value: this.sceneRT.texture },
        tDepth: { value: this.sceneRT.depthTexture },
        tHalfCoc: { value: this.halfCocRT.texture },
        uResolution: { value: new THREE.Vector2(this.width, this.height) },
        uNear: { value: 0.3 },
        uFar: { value: 65.0 },
        uFocalLengthMm: { value: DEFAULT_PHYSICAL_CAMERA.focalLengthMm },
        uSensorWidthMm: { value: DEFAULT_SENSOR_WIDTH_MM },
        uFStop: { value: DEFAULT_PHYSICAL_CAMERA.fStop },
        uFocusDistanceM: { value: 8.0 },
        uMaxCoCPx: { value: 18.0 },
        uBloomStrength: { value: 0.18 },
        uGrainAmount: { value: 0.08 },
        uFrameSeed: { value: 1.0 },
        uWarmFgBias: { value: 0.12 },
        uCoolBgBias: { value: 0.18 },
        uCameraSpeedMps: { value: 1.5 },
        uApplyAcesSrgb: { value: 0.0 },
        uExposure: { value: 0.96 },
        uDebugMode: { value: 0 },
        uTapCount: { value: 32 },
      },
    });

    this.quadMesh = new THREE.Mesh(this.quadGeo, this.compositeMaterial);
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
    this.sceneRT.setSize(w, h);
    this.halfCocRT.setSize(Math.max(32, Math.floor(w * 0.5)), Math.max(32, Math.floor(h * 0.5)));
    (this.cocMaterial.uniforms.uTexelSize.value as THREE.Vector2).set(1 / w, 1 / h);
    this.cocMaterial.uniforms.uViewportWidthPx.value = w;
    (this.compositeMaterial.uniforms.uResolution.value as THREE.Vector2).set(w, h);
  }

  /**
   * Executes the full physical pass order:
   * 1) Scene + toon shading + outlines -> Color+Depth RT
   * 2) Half-res signed CoC downsample
   * 3) Golden-angle DoF gather + bloom + layer grade + frame-seeded grain -> default framebuffer
   */
  public render(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    opts: DofPassRenderOptions
  ): void {
    if (this.disposed) return;

    const phys = opts.physicalCamera;
    const maxCoc = clamp(phys.maxCoCPx ?? 18, 4, 32);

    // 1. Render full 3D scene (toon + outlines + hatching + shadows) into Color+Depth RT
    const prevTarget = renderer.getRenderTarget();
    renderer.setRenderTarget(this.sceneRT);
    renderer.clear();
    renderer.render(scene, camera);

    // 2. Half-res signed thin-lens CoC pass
    const cu = this.cocMaterial.uniforms;
    cu.tColor.value = this.sceneRT.texture;
    cu.tDepth.value = this.sceneRT.depthTexture;
    cu.uNear.value = camera.near;
    cu.uFar.value = camera.far;
    cu.uFocalLengthMm.value = phys.focalLengthMm;
    cu.uSensorWidthMm.value = phys.sensorWidthMm;
    cu.uFStop.value = phys.fStop;
    cu.uFocusDistanceM.value = opts.focusDistanceM;
    cu.uMaxCoCPx.value = maxCoc;

    this.quadMesh.material = this.cocMaterial;
    renderer.setRenderTarget(this.halfCocRT);
    renderer.render(this.quadScene, this.quadCamera);

    // 3. Full-res golden-angle gather, near/far separation, bloom, layer grade, grain (or debug view)
    const mu = this.compositeMaterial.uniforms;
    mu.tColor.value = this.sceneRT.texture;
    mu.tDepth.value = this.sceneRT.depthTexture;
    mu.tHalfCoc.value = this.halfCocRT.texture;
    mu.uNear.value = camera.near;
    mu.uFar.value = camera.far;
    mu.uFocalLengthMm.value = phys.focalLengthMm;
    mu.uSensorWidthMm.value = phys.sensorWidthMm;
    mu.uFStop.value = phys.fStop;
    mu.uFocusDistanceM.value = opts.focusDistanceM;
    mu.uMaxCoCPx.value = maxCoc;
    mu.uBloomStrength.value = opts.bloomStrength ?? 0.16;
    mu.uGrainAmount.value = opts.grainAmount ?? 0.08;
    mu.uFrameSeed.value = opts.frameSeed ?? 1.0;
    mu.uWarmFgBias.value = opts.warmFgBias ?? 0.12;
    mu.uCoolBgBias.value = opts.coolBgBias ?? 0.18;
    mu.uCameraSpeedMps.value = opts.cameraSpeedMps ?? 1.5;
    mu.uApplyAcesSrgb.value = opts.applyAcesSrgb ? 1.0 : 0.0;
    mu.uExposure.value = opts.exposure ?? 0.96;
    mu.uDebugMode.value = DEBUG_MODE_INT[opts.debugView] ?? 0;
    mu.uTapCount.value = clamp(Math.round(opts.tapCount ?? 32), 4, 32);

    this.quadMesh.material = this.compositeMaterial;
    renderer.setRenderTarget(prevTarget);
    renderer.render(this.quadScene, this.quadCamera);
  }

  /**
   * Runs the half-res CoC + golden-angle DoF composite from a pre-rendered
   * `(colorTexture, depthTexture)` pair (e.g., after DepthAlpha + Volumetric +
   * StreakParticle passes) without re-rendering the 3D scene.
   */
  public renderFromPrepass(
    renderer: THREE.WebGLRenderer,
    colorTexture: THREE.Texture,
    depthTexture: THREE.Texture,
    camera: THREE.PerspectiveCamera,
    opts: DofPassRenderOptions
  ): void {
    if (this.disposed) return;

    const phys = opts.physicalCamera;
    const maxCoc = clamp(phys.maxCoCPx ?? 18, 4, 32);
    const prevTarget = renderer.getRenderTarget();

    // 1. Half-res signed thin-lens CoC pass
    const cu = this.cocMaterial.uniforms;
    cu.tColor.value = colorTexture;
    cu.tDepth.value = depthTexture;
    cu.uNear.value = camera.near;
    cu.uFar.value = camera.far;
    cu.uFocalLengthMm.value = phys.focalLengthMm;
    cu.uSensorWidthMm.value = phys.sensorWidthMm;
    cu.uFStop.value = phys.fStop;
    cu.uFocusDistanceM.value = opts.focusDistanceM;
    cu.uMaxCoCPx.value = maxCoc;

    this.quadMesh.material = this.cocMaterial;
    renderer.setRenderTarget(this.halfCocRT);
    renderer.render(this.quadScene, this.quadCamera);

    // 2. Full-res golden-angle gather, near/far separation, bloom, layer grade, grain
    const mu = this.compositeMaterial.uniforms;
    mu.tColor.value = colorTexture;
    mu.tDepth.value = depthTexture;
    mu.tHalfCoc.value = this.halfCocRT.texture;
    mu.uNear.value = camera.near;
    mu.uFar.value = camera.far;
    mu.uFocalLengthMm.value = phys.focalLengthMm;
    mu.uSensorWidthMm.value = phys.sensorWidthMm;
    mu.uFStop.value = phys.fStop;
    mu.uFocusDistanceM.value = opts.focusDistanceM;
    mu.uMaxCoCPx.value = maxCoc;
    mu.uBloomStrength.value = opts.bloomStrength ?? 0.16;
    mu.uGrainAmount.value = opts.grainAmount ?? 0.08;
    mu.uFrameSeed.value = opts.frameSeed ?? 1.0;
    mu.uWarmFgBias.value = opts.warmFgBias ?? 0.12;
    mu.uCoolBgBias.value = opts.coolBgBias ?? 0.18;
    mu.uCameraSpeedMps.value = opts.cameraSpeedMps ?? 1.5;
    mu.uApplyAcesSrgb.value = opts.applyAcesSrgb ? 1.0 : 0.0;
    mu.uExposure.value = opts.exposure ?? 0.96;
    mu.uDebugMode.value = DEBUG_MODE_INT[opts.debugView] ?? 0;
    mu.uTapCount.value = clamp(Math.round(opts.tapCount ?? 32), 4, 32);

    this.quadMesh.material = this.compositeMaterial;
    renderer.setRenderTarget(prevTarget);
    renderer.render(this.quadScene, this.quadCamera);
  }

  public getShaderSources(): { cocFrag: string; compositeFrag: string } {
    return { cocFrag: COC_DOWNSAMPLE_FRAG, compositeFrag: DOF_COMPOSITE_FRAG };
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.sceneRT.depthTexture?.dispose();
    this.sceneRT.dispose();
    this.halfCocRT.dispose();
    this.quadGeo.dispose();
    this.cocMaterial.dispose();
    this.compositeMaterial.dispose();
    this.quadScene.clear();
  }
}
