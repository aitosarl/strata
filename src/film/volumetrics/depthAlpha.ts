import * as THREE from 'three';

// ============================================================================
// STEP 1: DEPTH IN ALPHA (`src/film/volumetrics/depthAlpha.ts`)
// Technique studied from MIT-licensed crossps/tornado-3js (see THIRD-PARTY-NOTICES).
//
// Renders the solid 3D scene pass and writes exact eye-space Euclidean distance
// (in meters) into the alpha channel of a float RGBA WebGLRenderTarget.
// Sky / background pixels store `0.0` as an unambiguous sentinel so any later
// pass (volumetrics, god rays, streak particles) can reconstruct exact solid
// occlusion via the shared `readSceneDepthAlpha()` helper below.
// ============================================================================

/**
 * Shared GLSL3 helper snippet for reading eye-space distance from the alpha
 * channel of the float solid scene render target.
 * Returns `farDist` when `alpha <= 0.0` (unoccluded sky/far background).
 */
export const DEPTH_ALPHA_GLSL3_HELPERS = /* glsl */ `
float readSceneDepthAlpha(sampler2D tSceneDepthAlpha, vec2 uv, float farDist) {
  float d = texture(tSceneDepthAlpha, uv).a;
  return (d <= 0.0) ? farDist : d;
}

bool isSceneDepthSolid(sampler2D tSceneDepthAlpha, vec2 uv) {
  return texture(tSceneDepthAlpha, uv).a > 0.0;
}
`;

/**
 * Shared GLSL1 helper snippet (for WebGL1/GLSL1 ShaderMaterials such as
 * particles or post-passes that use texture2D).
 */
export const DEPTH_ALPHA_GLSL1_HELPERS = /* glsl */ `
float readSceneDepthAlpha(sampler2D tSceneDepthAlpha, vec2 uv, float farDist) {
  float d = texture2D(tSceneDepthAlpha, uv).a;
  return (d <= 0.0) ? farDist : d;
}

bool isSceneDepthSolid(sampler2D tSceneDepthAlpha, vec2 uv) {
  return texture2D(tSceneDepthAlpha, uv).a > 0.0;
}
`;

const FULLSCREEN_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

/**
 * Packs RGB color from the solid pass together with exact eye-space Euclidean
 * distance (in meters) into the float render target's alpha channel.
 * Reconstructs exact view-space position from `uInvProjection * ndcPos` so
 * distance matches `length(viewPos)` even at wide FOV corners (critical for
 * accurate ray-march stopping distance in Step 2 & particle occlusion in Step 7).
 */
const PACK_DEPTH_ALPHA_FRAG = /* glsl */ `
precision highp float;

uniform sampler2D tColor;
uniform sampler2D tDepth;
uniform mat4 uInvProjection;
uniform float uNear;
uniform float uFar;

varying vec2 vUv;

void main() {
  vec3 color = texture2D(tColor, vUv).rgb;
  float rawDepth = texture2D(tDepth, vUv).r;

  // Sky / far clear value: store 0.0 sentinel in alpha so downstream passes treat as unoccluded.
  if (rawDepth >= 0.99999) {
    gl_FragColor = vec4(color, 0.0);
    return;
  }

  vec4 ndc = vec4(vUv * 2.0 - 1.0, rawDepth * 2.0 - 1.0, 1.0);
  vec4 viewPos = uInvProjection * ndc;
  vec3 eyePos = viewPos.xyz / max(1e-6, viewPos.w);
  float eyeDist = clamp(length(eyePos), uNear, uFar);

  gl_FragColor = vec4(color, eyeDist);
}
`;

/**
 * Diagnostic visualizer proving the alpha channel contains continuous eye-space
 * distance (warm close -> deep slate mid -> crisp obsidian sky sentinel).
 */
const DEBUG_DEPTH_ALPHA_FRAG = /* glsl */ `
precision highp float;

uniform sampler2D tSceneDepthAlpha;
uniform float uNear;
uniform float uFar;

varying vec2 vUv;

${DEPTH_ALPHA_GLSL1_HELPERS}

void main() {
  vec4 sampleVal = texture2D(tSceneDepthAlpha, vUv);
  float eyeDist = readSceneDepthAlpha(tSceneDepthAlpha, vUv, uFar);
  if (sampleVal.a <= 0.0) {
    // Sky / unoccluded sentinel shown in deep archival indigo-slate
    gl_FragColor = vec4(0.03, 0.06, 0.11, 1.0);
    return;
  }
  // Log-perceptual eye-space distance ramp (bright warm amber near -> cool teal far)
  float normD = clamp(log(1.0 + max(0.0, eyeDist - uNear)) / log(1.0 + max(1.0, uFar * 0.45)), 0.0, 1.0);
  vec3 nearCol = vec3(0.98, 0.84, 0.48);
  vec3 midCol  = vec3(0.16, 0.62, 0.68);
  vec3 farCol  = vec3(0.05, 0.14, 0.26);
  vec3 col = normD < 0.5
    ? mix(nearCol, midCol, normD * 2.0)
    : mix(midCol, farCol, (normD - 0.5) * 2.0);
  // Subtle contour rings every 4 meters so eye-space distance accuracy is visibly verifiable
  float ring = smoothstep(0.92, 0.99, abs(sin(eyeDist * 0.78539816)));
  col = mix(col, vec3(1.0), ring * 0.18);
  gl_FragColor = vec4(col, 1.0);
}
`;

/** Resolves the highest-precision float render-target type supported by the active WebGL2 context. */
export function resolveFloatRenderTargetType(renderer: THREE.WebGLRenderer): THREE.TextureDataType {
  const gl = renderer.getContext();
  if (gl && gl.getExtension('EXT_color_buffer_float')) {
    return THREE.FloatType;
  }
  if (gl && gl.getExtension('EXT_color_buffer_half_float')) {
    return THREE.HalfFloatType;
  }
  return THREE.HalfFloatType;
}

export class DepthAlphaSolidPass {
  public readonly rawSolidRT: THREE.WebGLRenderTarget;
  public readonly depthAlphaRT: THREE.WebGLRenderTarget;
  public readonly floatType: THREE.TextureDataType;

  private readonly quadScene: THREE.Scene;
  private readonly quadCamera: THREE.OrthographicCamera;
  private readonly quadGeo: THREE.PlaneGeometry;
  private readonly packMat: THREE.ShaderMaterial;
  private readonly debugMat: THREE.ShaderMaterial;
  private readonly quadMesh: THREE.Mesh;

  private width: number;
  private height: number;
  private disposed = false;

  constructor(renderer: THREE.WebGLRenderer, width: number, height: number) {
    this.width = Math.max(64, Math.floor(width));
    this.height = Math.max(64, Math.floor(height));
    this.floatType = resolveFloatRenderTargetType(renderer);

    const depthTex = new THREE.DepthTexture(this.width, this.height);
    depthTex.type = THREE.UnsignedIntType;
    depthTex.minFilter = THREE.NearestFilter;
    depthTex.magFilter = THREE.NearestFilter;

    // Solid scene pass target (float color + hardware depth texture)
    this.rawSolidRT = new THREE.WebGLRenderTarget(this.width, this.height, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      type: this.floatType,
      depthBuffer: true,
      stencilBuffer: false,
      depthTexture: depthTex,
    });

    // Output float target: RGB = solid scene color, A = exact eye-space distance in meters (0 = sky)
    // NearestFilter is mandatory so thin geometry edges never blend solid depth with the 0.0 sky sentinel.
    this.depthAlphaRT = new THREE.WebGLRenderTarget(this.width, this.height, {
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      format: THREE.RGBAFormat,
      type: this.floatType,
      depthBuffer: false,
      stencilBuffer: false,
    });

    this.quadScene = new THREE.Scene();
    this.quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quadGeo = new THREE.PlaneGeometry(2, 2);

    this.packMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: PACK_DEPTH_ALPHA_FRAG,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tColor: { value: this.rawSolidRT.texture },
        tDepth: { value: this.rawSolidRT.depthTexture },
        uInvProjection: { value: new THREE.Matrix4() },
        uNear: { value: 0.1 },
        uFar: { value: 140.0 },
      },
    });

    this.debugMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: DEBUG_DEPTH_ALPHA_FRAG,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tSceneDepthAlpha: { value: this.depthAlphaRT.texture },
        uNear: { value: 0.1 },
        uFar: { value: 140.0 },
      },
    });

    this.quadMesh = new THREE.Mesh(this.quadGeo, this.packMat);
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
    this.rawSolidRT.setSize(w, h);
    this.depthAlphaRT.setSize(w, h);
  }

  /**
   * Renders the solid scene into `rawSolidRT` and packs eye-space distance into
   * the alpha channel of `depthAlphaRT`.
   */
  public renderSolid(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera
  ): THREE.WebGLRenderTarget {
    if (this.disposed) return this.depthAlphaRT;

    const prevTarget = renderer.getRenderTarget();

    // Pass 1a: Render opaque/solid scene into float target with hardware depth buffer
    renderer.setRenderTarget(this.rawSolidRT);
    renderer.clear();
    renderer.render(scene, camera);

    // Pass 1b: Pack solid RGB + exact eye-space distance into alpha of float target
    const u = this.packMat.uniforms;
    u.tColor.value = this.rawSolidRT.texture;
    u.tDepth.value = this.rawSolidRT.depthTexture;
    (u.uInvProjection.value as THREE.Matrix4).copy(camera.projectionMatrixInverse);
    u.uNear.value = camera.near;
    u.uFar.value = camera.far;

    this.quadMesh.material = this.packMat;
    renderer.setRenderTarget(this.depthAlphaRT);
    renderer.render(this.quadScene, this.quadCamera);

    renderer.setRenderTarget(prevTarget);
    return this.depthAlphaRT;
  }

  /** Renders the eye-space depth stored in `depthAlphaRT.texture.a` into `destTarget` for verification. */
  public renderDebug(
    renderer: THREE.WebGLRenderer,
    camera: THREE.PerspectiveCamera,
    destTarget: THREE.WebGLRenderTarget | null
  ): void {
    if (this.disposed) return;
    const prevTarget = renderer.getRenderTarget();
    this.debugMat.uniforms.tSceneDepthAlpha.value = this.depthAlphaRT.texture;
    this.debugMat.uniforms.uNear.value = camera.near;
    this.debugMat.uniforms.uFar.value = camera.far;

    this.quadMesh.material = this.debugMat;
    renderer.setRenderTarget(destTarget);
    renderer.render(this.quadScene, this.quadCamera);
    renderer.setRenderTarget(prevTarget);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.rawSolidRT.depthTexture?.dispose();
    this.rawSolidRT.dispose();
    this.depthAlphaRT.dispose();
    this.quadGeo.dispose();
    this.packMat.dispose();
    this.debugMat.dispose();
    this.quadScene.clear();
  }
}
