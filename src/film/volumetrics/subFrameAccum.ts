import * as THREE from 'three';
import { resolveFloatRenderTargetType } from './depthAlpha';
import type { SubFrameAccumConfig } from './types';

// ============================================================================
// STEP 6: SUB-FRAME ACCUMULATION FOR MOTION BLUR & ANTI-ALIASING
// (`src/film/volumetrics/subFrameAccum.ts`)
// Technique studied from MIT-licensed crossps/tornado-3js (see THIRD-PARTY-NOTICES).
//
// Renders N jittered sub-frames per output frame (N in 1..16, default 1 = off)
// using a deterministic Halton(2, 3) sub-pixel projection jitter sequence across
// a centered temporal shutter window (`shutterAngle`, default 180 deg at output
// fps: 24, 30, or any positive fps). Accumulates in float ping-pong render
// targets (immune to WebGL2 EXT_float_blend quirks) and outputs the exact average.
//
// Properties:
// - 100% deterministic from frame time T (zero cross-frame state -> resume-safe)
// - Does not change output frame numbering
// - Works at 24fps, 30fps, and any resolution
// ============================================================================

/** Deterministic radical inverse (Halton sequence) for integer index >= 1. */
export function halton(index: number, base: number): number {
  let f = 1.0;
  let r = 0.0;
  let i = Math.max(1, Math.floor(index));
  while (i > 0) {
    f /= base;
    r += f * (i % base);
    i = Math.floor(i / base);
  }
  return r;
}

/**
 * Returns deterministic 2D sub-pixel jitter offset in `[-0.5, +0.5]` pixels
 * using Halton bases (2, 3) for 0-based `sampleIndex`.
 */
export function halton2D(sampleIndex: number): [number, number] {
  const idx = Math.max(0, Math.floor(sampleIndex)) + 1;
  return [halton(idx, 2) - 0.5, halton(idx, 3) - 0.5];
}

/**
 * Applies sub-pixel clip-space jitter to a PerspectiveCamera's projection matrix
 * and updates `projectionMatrixInverse` so downstream passes (DepthAlpha,
 * VolumetricLayerPass, StreakParticles) reconstruct exact jittered rays.
 */
export function applySubPixelProjectionJitter(
  camera: THREE.PerspectiveCamera,
  jitterPxX: number,
  jitterPxY: number,
  width: number,
  height: number
): void {
  const w = Math.max(1, width);
  const h = Math.max(1, height);
  camera.projectionMatrix.elements[8] += (2.0 * jitterPxX) / w;
  camera.projectionMatrix.elements[9] += (2.0 * jitterPxY) / h;
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
}

export interface SubFrameScheduleEntry {
  sampleIndex: number;
  subT: number;
  jitterPxX: number;
  jitterPxY: number;
}

/**
 * Builds the deterministic sub-frame schedule for output frame time `T`.
 * Supports 24fps, 30fps, or any positive fps without changing frame numbering.
 */
export function buildSubFrameSchedule(
  T: number,
  shotT0: number,
  shotT1: number,
  cfg?: SubFrameAccumConfig
): SubFrameScheduleEntry[] {
  const samples = Math.max(1, Math.min(16, Math.round(cfg?.samples ?? 1)));
  if (!cfg?.enabled || samples <= 1) {
    return [{ sampleIndex: 0, subT: T, jitterPxX: 0, jitterPxY: 0 }];
  }

  const fps = Math.max(1, cfg.fps ?? 24);
  const shutterAngle = Math.max(0, Math.min(360, cfg.shutterAngle ?? 180));
  const shutterDur = (shutterAngle / 360.0) / fps;

  const list: SubFrameScheduleEntry[] = [];
  for (let k = 0; k < samples; k++) {
    // Stratified centered window across [-0.5, +0.5) * shutterDur
    const frac = (k + 0.5) / samples - 0.5;
    const rawSubT = T + frac * shutterDur;
    const subT = Math.max(shotT0, Math.min(shotT1, rawSubT));
    const [jx, jy] = halton2D(k);
    list.push({ sampleIndex: k, subT, jitterPxX: jx, jitterPxY: jy });
  }
  return list;
}

const FULLSCREEN_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const ACCUM_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D tPrev;
uniform sampler2D tSub;
uniform float uPrevWeight;
uniform float uSubWeight;
varying vec2 vUv;
void main() {
  vec3 prev = texture2D(tPrev, vUv).rgb * uPrevWeight;
  vec3 sub  = texture2D(tSub, vUv).rgb * uSubWeight;
  gl_FragColor = vec4(prev + sub, 1.0);
}
`;

/**
 * Float-precision ping-pong sub-frame accumulator.
 * Avoids relying on `EXT_float_blend` so float accumulation is 100% consistent
 * across hardware GPUs and software WebGL2 (SwiftShader) at any resolution.
 */
export class SubFrameAccumulator {
  public readonly subFrameRT: THREE.WebGLRenderTarget;
  private readonly pingRT: THREE.WebGLRenderTarget;
  private readonly pongRT: THREE.WebGLRenderTarget;

  private readonly quadScene: THREE.Scene;
  private readonly quadCamera: THREE.OrthographicCamera;
  private readonly quadGeo: THREE.PlaneGeometry;
  private readonly accumMat: THREE.ShaderMaterial;
  private readonly quadMesh: THREE.Mesh;

  private width: number;
  private height: number;
  private lastWriteTarget: THREE.WebGLRenderTarget;
  private disposed = false;

  constructor(renderer: THREE.WebGLRenderer, width: number, height: number) {
    this.width = Math.max(64, Math.floor(width));
    this.height = Math.max(64, Math.floor(height));
    const floatType = resolveFloatRenderTargetType(renderer);

    const rtOpts: THREE.RenderTargetOptions = {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      type: floatType,
      depthBuffer: false,
      stencilBuffer: false,
    };

    this.subFrameRT = new THREE.WebGLRenderTarget(this.width, this.height, rtOpts);
    this.pingRT = new THREE.WebGLRenderTarget(this.width, this.height, rtOpts);
    this.pongRT = new THREE.WebGLRenderTarget(this.width, this.height, rtOpts);
    this.lastWriteTarget = this.pingRT;

    this.quadScene = new THREE.Scene();
    this.quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quadGeo = new THREE.PlaneGeometry(2, 2);

    this.accumMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: ACCUM_FRAG,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tPrev: { value: this.pingRT.texture },
        tSub: { value: this.subFrameRT.texture },
        uPrevWeight: { value: 0.0 },
        uSubWeight: { value: 1.0 },
      },
    });

    this.quadMesh = new THREE.Mesh(this.quadGeo, this.accumMat);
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
    this.subFrameRT.setSize(w, h);
    this.pingRT.setSize(w, h);
    this.pongRT.setSize(w, h);
  }

  /**
   * Accumulates `this.subFrameRT` as sample `sampleIndex` out of `totalSamples`.
   * On `sampleIndex === 0`, initializes the float accumulator cleanly with `1 / N * subFrame`.
   * On `sampleIndex > 0`, adds `1 / N * subFrame` to the previous float accumulator.
   */
  public accumulate(
    renderer: THREE.WebGLRenderer,
    sampleIndex: number,
    totalSamples: number
  ): void {
    if (this.disposed) return;
    const prevTarget = renderer.getRenderTarget();
    const readRT = sampleIndex % 2 === 0 ? this.pongRT : this.pingRT;
    const writeRT = sampleIndex % 2 === 0 ? this.pingRT : this.pongRT;

    this.accumMat.uniforms.tPrev.value = readRT.texture;
    this.accumMat.uniforms.tSub.value = this.subFrameRT.texture;
    this.accumMat.uniforms.uPrevWeight.value = sampleIndex === 0 ? 0.0 : 1.0;
    this.accumMat.uniforms.uSubWeight.value = 1.0 / Math.max(1, totalSamples);

    renderer.setRenderTarget(writeRT);
    renderer.render(this.quadScene, this.quadCamera);
    renderer.setRenderTarget(prevTarget);
    this.lastWriteTarget = writeRT;
  }

  public getResultTexture(): THREE.Texture {
    return this.lastWriteTarget.texture;
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.subFrameRT.dispose();
    this.pingRT.dispose();
    this.pongRT.dispose();
    this.quadGeo.dispose();
    this.accumMat.dispose();
    this.quadScene.clear();
  }
}
