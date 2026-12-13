import * as THREE from 'three';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

/**
 * Pass A — Per-Pixel Screen-Space Motion Vector Buffer Generator (`MotionVectorShader`).
 *
 * Reconstructs world-space position for every pixel from the hardware DepthTexture
 * (`tDepth`) using `uCurrInvViewProj`, reprojects it into the previous frame via
 * `uPrevViewProj`, and writes exact screen-space 2D velocity `(vx, vy)` into a
 * `HalfFloatType` motion-vector render target (`RG` channels, `B` = speed magnitude).
 */
export const MotionVectorShader = {
  uniforms: {
    tDepth: { value: null as THREE.Texture | null },
    uCurrInvViewProj: { value: new THREE.Matrix4() },
    uPrevViewProj: { value: new THREE.Matrix4() },
    uVelocityScale: { value: 1.0 },
    uMaxVelocity: { value: 0.045 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = vec4( position.xy, 0.0, 1.0 );
    }
  `,
  fragmentShader: /* glsl */ `
    precision highp float;

    uniform sampler2D tDepth;
    uniform mat4 uCurrInvViewProj;
    uniform mat4 uPrevViewProj;
    uniform float uVelocityScale;
    uniform float uMaxVelocity;

    varying vec2 vUv;

    void main() {
      float depth = texture2D( tDepth, vUv ).x;

      // Sky/far-plane background carries gentle reduced velocity so background never smears harshly
      float skyAtten = depth >= 0.9999 ? 0.35 : 1.0;

      // Current NDC [-1..1] -> World Position
      vec4 currClip = vec4( vUv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0 );
      vec4 worldPos = uCurrInvViewProj * currClip;
      worldPos /= max( 0.00001, abs( worldPos.w ) ) * sign( worldPos.w );

      // Reproject World Position into Previous Frame NDC
      vec4 prevClip = uPrevViewProj * worldPos;
      vec2 prevNdc = prevClip.xy / max( 0.00001, abs( prevClip.w ) ) * sign( prevClip.w );
      vec2 prevUv = prevNdc * 0.5 + 0.5;

      // Screen-space velocity vector (current UV minus previous UV)
      vec2 vel = ( vUv - prevUv ) * uVelocityScale * skyAtten;

      // Clamp maximum blur radius to prevent stretching artifacts on fast cuts/whips
      float speed = length( vel );
      if ( speed > uMaxVelocity ) {
        vel = ( vel / speed ) * uMaxVelocity;
        speed = uMaxVelocity;
      }

      // Store signed velocity in RG (HalfFloatType target preserves negative components natively)
      gl_FragColor = vec4( vel.x, vel.y, speed, 1.0 );
    }
  `,
};

/**
 * Pass B — Depth-Aware Velocity Motion Blur Shader (`VelocityMotionBlurShader`).
 *
 * Samples the dedicated motion-vector buffer (`tVelocity`) and performs a centered
 * 9-tap directional gather blur (180-degree cinema shutter feel at 24fps) with
 * depth-aware edge protection so moving camera motion softens background/midground
 * naturally without smearing across sharp foreground silhouettes.
 */
export const VelocityMotionBlurShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    tVelocity: { value: null as THREE.Texture | null },
    tDepth: { value: null as THREE.Texture | null },
    uStrength: { value: 0.55 },
    uDebugVelocity: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
    }
  `,
  fragmentShader: /* glsl */ `
    precision highp float;

    uniform sampler2D tDiffuse;
    uniform sampler2D tVelocity;
    uniform sampler2D tDepth;
    uniform float uStrength;
    uniform int uDebugVelocity;

    varying vec2 vUv;

    void main() {
      vec4 velSample = texture2D( tVelocity, vUv );
      vec2 vel = velSample.xy * uStrength;

      if ( uDebugVelocity == 1 ) {
        // High-contrast diagnostic visualization of signed screen-space motion vectors
        vec2 vis = clamp( velSample.xy * 36.0 + 0.5, 0.0, 1.0 );
        float mag = clamp( velSample.z * 55.0, 0.0, 1.0 );
        gl_FragColor = vec4( vis.x, vis.y, mag, 1.0 );
        return;
      }

      vec4 centerColor = texture2D( tDiffuse, vUv );
      float speed = length( vel );
      if ( uStrength <= 0.001 || speed < 0.00035 ) {
        gl_FragColor = centerColor;
        return;
      }

      float centerDepth = texture2D( tDepth, vUv ).x;

      // Centered 9-tap directional gather along per-pixel velocity vector (180° shutter)
      vec3 accum = centerColor.rgb * 1.4;
      float totalWeight = 1.4;

      for ( int i = -4; i <= 4; i++ ) {
        if ( i == 0 ) continue;
        float t = float( i ) / 4.0;
        vec2 sampleUv = clamp( vUv + vel * t * 0.5, vec2( 0.001 ), vec2( 0.999 ) );
        float sampleDepth = texture2D( tDepth, sampleUv ).x;

        // Depth-aware silhouette guard: reject background samples bleeding across foreground edges
        float depthDiff = sampleDepth - centerDepth;
        float depthWeight = depthDiff > 0.012 ? 0.25 : 1.0;

        // Soft tent kernel peaking at center pixel
        float kernelWeight = ( 1.0 - abs( t ) * 0.45 ) * depthWeight;
        accum += texture2D( tDiffuse, sampleUv ).rgb * kernelWeight;
        totalWeight += kernelWeight;
      }

      gl_FragColor = vec4( accum / max( 0.0001, totalWeight ), centerColor.a );
    }
  `,
};

/**
 * Self-contained Motion Vector Buffer Renderer + Velocity Motion Blur Pass (`MotionVectorBlurSystem`).
 *
 * Uses a dedicated `HalfFloatType` motion-vector buffer (`velocityTarget`) populated from the
 * camera's exact `currInvViewProj` & `prevViewProj` matrices + hardware depth texture, followed
 * by a `VelocityMotionBlurShader` `ShaderPass` inside `EffectComposer`.
 */
export class MotionVectorBlurSystem {
  public readonly velocityTarget: THREE.WebGLRenderTarget;
  public readonly blurPass: ShaderPass;

  private readonly mvScene: THREE.Scene;
  private readonly mvCamera: THREE.OrthographicCamera;
  private readonly mvMaterial: THREE.ShaderMaterial;
  private readonly mvQuad: THREE.Mesh;

  private readonly currViewProj = new THREE.Matrix4();
  private readonly currInvViewProj = new THREE.Matrix4();
  private readonly prevViewProj = new THREE.Matrix4();
  private hasPrevMatrix = false;
  private width: number;
  private height: number;
  private disposed = false;

  constructor(width: number, height: number) {
    this.width = Math.max(64, Math.round(width));
    this.height = Math.max(64, Math.round(height));

    // HalfFloatType preserves signed negative/positive sub-pixel velocity vectors accurately
    this.velocityTarget = new THREE.WebGLRenderTarget(this.width, this.height, {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      stencilBuffer: false,
    });

    this.mvCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.mvScene = new THREE.Scene();
    this.mvMaterial = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.clone(MotionVectorShader.uniforms),
      vertexShader: MotionVectorShader.vertexShader,
      fragmentShader: MotionVectorShader.fragmentShader,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    this.mvQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mvMaterial);
    this.mvQuad.frustumCulled = false;
    this.mvScene.add(this.mvQuad);

    this.blurPass = new ShaderPass(VelocityMotionBlurShader);
    this.blurPass.uniforms.tVelocity.value = this.velocityTarget.texture;
  }

  public setSize(width: number, height: number): void {
    if (this.disposed) return;
    const w = Math.max(64, Math.round(width));
    const h = Math.max(64, Math.round(height));
    if (w === this.width && h === this.height) return;
    this.width = w;
    this.height = h;
    this.velocityTarget.setSize(w, h);
  }

  /**
   * Renders the screen-space motion-vector buffer into `velocityTarget`.
   * Pass an explicit `overridePrevViewProj` when stepping deterministically (e.g. `window.__STEP__(frame)`)
   * so motion blur is 100% frame-reproducible regardless of scrub direction or playback order!
   */
  public renderVelocityBuffer(
    renderer: THREE.WebGLRenderer,
    camera: THREE.Camera,
    depthTexture: THREE.Texture,
    strength: number,
    debugVelocity: boolean,
    overridePrevViewProj?: THREE.Matrix4 | null
  ): void {
    if (this.disposed) return;

    camera.updateMatrixWorld(true);
    this.currViewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.currInvViewProj.copy(this.currViewProj).invert();

    if (overridePrevViewProj) {
      this.prevViewProj.copy(overridePrevViewProj);
      this.hasPrevMatrix = true;
    } else if (!this.hasPrevMatrix) {
      this.prevViewProj.copy(this.currViewProj);
      this.hasPrevMatrix = true;
    }

    const mvU = this.mvMaterial.uniforms;
    mvU.tDepth.value = depthTexture;
    mvU.uCurrInvViewProj.value.copy(this.currInvViewProj);
    mvU.uPrevViewProj.value.copy(this.prevViewProj);
    mvU.uVelocityScale.value = 1.0;

    const prevTarget = renderer.getRenderTarget();
    renderer.setRenderTarget(this.velocityTarget);
    renderer.clear(true, false, false);
    renderer.render(this.mvScene, this.mvCamera);
    renderer.setRenderTarget(prevTarget);

    // Update blur ShaderPass uniforms
    this.blurPass.uniforms.tVelocity.value = this.velocityTarget.texture;
    this.blurPass.uniforms.tDepth.value = depthTexture;
    this.blurPass.uniforms.uStrength.value = Math.max(0, strength);
    this.blurPass.uniforms.uDebugVelocity.value = debugVelocity ? 1 : 0;
    this.blurPass.enabled = debugVelocity || strength > 0.005;

    // Store current matrix as next frame's previous matrix (for interactive Free-Look mode)
    this.prevViewProj.copy(this.currViewProj);
  }

  public resetHistory(): void {
    this.hasPrevMatrix = false;
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.velocityTarget.dispose();
    this.mvQuad.geometry.dispose();
    this.mvMaterial.dispose();
  }
}
