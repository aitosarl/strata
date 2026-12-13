import * as THREE from 'three';

export interface PixelArtRenderPassOptions {
  /** Target internal low-res short-edge or height resolution (e.g. 384 or 480). Default: 384. */
  baseResolution?: number;
  /** Maintain square internal target (e.g. 480x480) or aspect-matched low-res target. Default: false (aspect-matched). */
  forceSquare?: boolean;
}

const BLIT_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const BLIT_FRAG = /* glsl */ `
precision highp float;

uniform sampler2D tLowRes;
uniform vec2 uLowResSize;

varying vec2 vUv;

void main() {
  // Sample exact texel center on the low-res NearestFilter render target — zero bilinear blurring
  vec2 snappedUv = (floor(vUv * uLowResSize) + 0.5) / uLowResSize;
  gl_FragColor = texture2D(tLowRes, snappedUv);
}
`;

/**
 * Low-Res Nearest-Filtered Render Target Pass (`PixelArtRenderPass`).
 *
 * Routes existing Three.js scene rendering into an internal crisp low-resolution
 * `WebGLRenderTarget` (`minFilter: NearestFilter`, `magFilter: NearestFilter`, `samples: 0`),
 * then upscales directly to the primary viewport with zero bilinear filtering so raw
 * isometric pixel edges stay razor-sharp in both live preview and MP4 export.
 */
export class PixelArtRenderPass {
  public readonly renderTarget: THREE.WebGLRenderTarget;
  private readonly blitScene: THREE.Scene;
  private readonly blitCamera: THREE.OrthographicCamera;
  private readonly blitMaterial: THREE.ShaderMaterial;
  private readonly blitQuad: THREE.Mesh;

  private lowWidth = 384;
  private lowHeight = 384;
  private baseResolution: number;
  private forceSquare: boolean;
  private disposed = false;

  constructor(
    viewportWidth: number,
    viewportHeight: number,
    opts: PixelArtRenderPassOptions = {}
  ) {
    this.baseResolution = Math.max(160, Math.min(640, Math.round(opts.baseResolution ?? 384)));
    this.forceSquare = Boolean(opts.forceSquare);

    const dims = this.computeLowResDimensions(viewportWidth, viewportHeight);
    this.lowWidth = dims.width;
    this.lowHeight = dims.height;

    this.renderTarget = new THREE.WebGLRenderTarget(this.lowWidth, this.lowHeight, {
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      format: THREE.RGBAFormat,
      type: THREE.UnsignedByteType,
      generateMipmaps: false,
      depthBuffer: true,
      stencilBuffer: false,
      samples: 0, // Strictly 0 MSAA so low-res geometry edges stay razor-crisp
    });
    this.renderTarget.texture.minFilter = THREE.NearestFilter;
    this.renderTarget.texture.magFilter = THREE.NearestFilter;
    this.renderTarget.texture.generateMipmaps = false;

    this.blitCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.blitScene = new THREE.Scene();

    this.blitMaterial = new THREE.ShaderMaterial({
      uniforms: {
        tLowRes: { value: this.renderTarget.texture },
        uLowResSize: { value: new THREE.Vector2(this.lowWidth, this.lowHeight) },
      },
      vertexShader: BLIT_VERT,
      fragmentShader: BLIT_FRAG,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });

    this.blitQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.blitMaterial);
    this.blitQuad.frustumCulled = false;
    this.blitScene.add(this.blitQuad);
  }

  private computeLowResDimensions(
    viewportWidth: number,
    viewportHeight: number
  ): { width: number; height: number } {
    if (this.forceSquare) {
      return { width: this.baseResolution, height: this.baseResolution };
    }
    const safeW = Math.max(1, viewportWidth);
    const safeH = Math.max(1, viewportHeight);
    const aspect = safeW / safeH;

    if (aspect >= 1) {
      const h = this.baseResolution;
      const w = Math.max(160, Math.round(h * aspect));
      return { width: w, height: h };
    } else {
      const w = this.baseResolution;
      const h = Math.max(160, Math.round(w / Math.max(0.25, aspect)));
      return { width: w, height: h };
    }
  }

  /** Resizes the low-res render target cleanly without reallocating GPU buffers unless dimensions changed. */
  public setSize(
    viewportWidth: number,
    viewportHeight: number,
    baseResolution?: number
  ): void {
    if (this.disposed) return;
    if (typeof baseResolution === 'number' && baseResolution > 0) {
      this.baseResolution = Math.max(160, Math.min(640, Math.round(baseResolution)));
    }
    const { width, height } = this.computeLowResDimensions(viewportWidth, viewportHeight);
    if (width === this.lowWidth && height === this.lowHeight) return;

    this.lowWidth = width;
    this.lowHeight = height;
    this.renderTarget.setSize(width, height);
    this.blitMaterial.uniforms.uLowResSize.value.set(width, height);
  }

  public getLowResSize(): { width: number; height: number } {
    return { width: this.lowWidth, height: this.lowHeight };
  }

  /**
   * Renders `scene` from `camera` into the crisp low-res NearestFilter target,
   * then blits to the primary screen buffer with raw texel preservation.
   */
  public render(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera
  ): void {
    if (this.disposed) return;

    const prevTarget = renderer.getRenderTarget();
    const prevAutoClear = renderer.autoClear;
    renderer.autoClear = true;

    // Pass 1: Render 3D scene natively at low internal pixel resolution (no MSAA, NearestFilter)
    renderer.setRenderTarget(this.renderTarget);
    renderer.clear(true, true, false);
    renderer.render(scene, camera);

    // Pass 2: Nearest-neighbor blit directly to primary viewport (preserving crisp texels)
    renderer.setRenderTarget(prevTarget);
    renderer.clear(true, true, false);
    renderer.render(this.blitScene, this.blitCamera);

    renderer.autoClear = prevAutoClear;
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.renderTarget.dispose();
    this.blitQuad.geometry.dispose();
    this.blitMaterial.dispose();
  }
}
