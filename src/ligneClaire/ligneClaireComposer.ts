import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import type { LigneClaireLookDevConfig } from './ligneClaireCelShader';
import {
  createFilmDustOverlayPass,
  createSobelInkPass,
  NANNUFLAY_DUOTONE_PRESETS,
  SobelInkShader,
  type NannuflayDuotoneMoodId,
} from './sobelInkPass';
import { MotionVectorBlurSystem } from './motionBlurPass';
import type { SparkSplatLayer } from './sparkSplatLayer';

const DEBUG_MODE_INDEX: Record<LigneClaireLookDevConfig['debugMode'], number> = {
  final: 0,
  cel_only: 1,
  sobel_ink: 2,
  normals: 3,
  depth: 4,
  velocity: 0,
};

const TextureFeedShader = {
  uniforms: {
    tInput: { value: null as THREE.Texture | null },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tInput;
    varying vec2 vUv;
    void main() {
      gl_FragColor = texture2D( tInput, vUv );
    }
  `,
};

export interface CinemaRenderExtras {
  splatLayer?: SparkSplatLayer | null;
  lanternWarmth?: number;
  lutStrength?: number;
  duotoneMood?: NannuflayDuotoneMoodId;
  duotoneStrength?: number;
  /** Shot transition mode: 0=hard_cut, 1=whip_pan, 2=cross_dissolve, 3=flash_cut */
  transitionMode?: 0 | 1 | 2 | 3;
  transitionProgress?: number;
  /** When true, writes final graded sRGB frame into internal transitionFromTarget instead of screen. */
  captureTransitionSource?: boolean;
  ditherBitDepth?: 8 | 10;
  /** When true, also writes final Pass C output into the 16-bit half-float capture target for 10-bit mastering. */
  capture16Bit?: boolean;
}

/**
 * Two-Pass Depth-Aware Ligne Claire + `@sparkjsdev/spark` Compositing Pipeline (`LigneClaireComposer`).
 *
 * Pass Architecture:
 *  0a. Normal+Depth Pre-pass: View-space normals + hardware `DepthTexture` for opaque 3D sets & alpha-tested puppets.
 *  0b. Motion Vector Pre-pass: Screen-space velocity buffer (`HalfFloatType`) from opaque depth + `prevViewProj`.
 *  Pass A (RenderTarget A = `passATarget`, HalfFloat RGBA + Hardware Depth Buffer):
 *      1. Render opaque 3D cel sets + 12fps SVG puppets + additive god-rays into `passATarget`
 *         (populating BOTH linear HDR scene RGB and exact hardware Z-depth!).
 *      2. Run `SobelInkPass` reading `passATarget.texture` + `normalDepthTarget` into `sobelOutTarget`.
 *      3. Blit `sobelOutTarget.texture` back into `passATarget` with `depthTest: false, depthWrite: false`
 *         so `passATarget` holds inked RGB while its hardware Z-depth buffer stays 100% intact.
 *  Pass B (`@sparkjsdev/spark` Depth-Tested Compositing — ZERO Sobel Halo):
 *      - Keeping `passATarget` bound (`autoClear = false`), render `splatLayer.splatScene`
 *        (`SparkRenderer` with `depthTest: true, depthWrite: false` + `SplatMesh`) directly over
 *        `passATarget`. Splats hardware-depth-occlude cleanly behind foreground arches/columns/puppets
 *        and completely skip Sobel edge detection!
 *  Pass C (Unified Grading & 8-bit/16-bit Capture):
 *      - `UnrealBloomPass` -> `VelocityMotionBlurPass` -> `UnifiedCinemaGradePass`
 *        (ACES Filmic + warm/cool editorial LUT + paper grain + GPU blue-noise dithering + sRGB).
 *      - Supports zero-JPEG uncompressed raw RGBA8 readback (`Uint8Array`) AND true 16-bit per channel
 *        WebGL2 `RGBA16F` -> `Uint16Array` (`rgba64le`) readback for 10-bit `yuv420p10le` mastering!
 */
export class LigneClaireComposer {
  public readonly composer: EffectComposer;
  public readonly bloomPass: UnrealBloomPass;
  public readonly sobelPass: ShaderPass;
  public readonly motionBlur: MotionVectorBlurSystem;
  public readonly filmDustPass: ShaderPass;

  private readonly normalDepthTarget: THREE.WebGLRenderTarget;
  private readonly normalOverrideMaterial: THREE.MeshNormalMaterial;

  /** Pass A/B shared HDR color + hardware depth target (opaque + Sobel + depth-tested Spark splats). */
  private readonly passATarget: THREE.WebGLRenderTarget;
  /** Intermediate Sobel output buffer blitted back onto passATarget without disturbing passATarget's Z-buffer. */
  private readonly sobelOutTarget: THREE.WebGLRenderTarget;
  private readonly sobelMaterial: THREE.ShaderMaterial;
  private readonly sobelQuad: FullScreenQuad;
  private readonly blitMaterial: THREE.ShaderMaterial;
  private readonly blitQuad: FullScreenQuad;

  /** Pass C EffectComposer buffer + optional 16-bit half-float capture target for 10-bit masters. */
  private readonly composerTarget: THREE.WebGLRenderTarget;
  private readonly feedPass: ShaderPass;
  private readonly capture16Target: THREE.WebGLRenderTarget;
  private readonly transitionFromTarget: THREE.WebGLRenderTarget;
  private readonly captureCopyQuad: FullScreenQuad;
  private readonly captureCopyMat: THREE.ShaderMaterial;

  private readonly normalBgColor = new THREE.Color(0x8080ff);
  private width: number;
  private height: number;
  private disposed = false;

  constructor(
    renderer: THREE.WebGLRenderer,
    _scene: THREE.Scene,
    _camera: THREE.PerspectiveCamera,
    width: number,
    height: number,
    config: LigneClaireLookDevConfig
  ) {
    this.width = Math.max(64, Math.round(width));
    this.height = Math.max(64, Math.round(height));

    // Pre-pass 0a: Normal + Depth target for Sobel outlines & motion vectors
    const depthTex = new THREE.DepthTexture(this.width, this.height);
    depthTex.type = THREE.UnsignedIntType;
    depthTex.minFilter = THREE.NearestFilter;
    depthTex.magFilter = THREE.NearestFilter;

    this.normalDepthTarget = new THREE.WebGLRenderTarget(this.width, this.height, {
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      format: THREE.RGBAFormat,
      type: THREE.UnsignedByteType,
      depthTexture: depthTex,
      depthBuffer: true,
      stencilBuffer: false,
    });

    this.normalOverrideMaterial = new THREE.MeshNormalMaterial({
      side: THREE.DoubleSide,
    });

    // Pass A/B RenderTarget A: Linear HDR HalfFloat color + Hardware Depth Buffer
    this.passATarget = new THREE.WebGLRenderTarget(this.width, this.height, {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      stencilBuffer: false,
    });

    this.sobelOutTarget = new THREE.WebGLRenderTarget(this.width, this.height, {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      stencilBuffer: false,
    });

    // Standalone Sobel pass for Pass A (also exposed via sobelPass wrapper for uniform access)
    this.sobelPass = createSobelInkPass(this.width, this.height);
    this.sobelMaterial = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.clone(SobelInkShader.uniforms),
      vertexShader: SobelInkShader.vertexShader,
      fragmentShader: SobelInkShader.fragmentShader,
      depthTest: false,
      depthWrite: false,
    });
    this.sobelMaterial.uniforms.uResolution.value.set(this.width, this.height);
    this.sobelMaterial.uniforms.tNormal.value = this.normalDepthTarget.texture;
    this.sobelMaterial.uniforms.tDepth.value = this.normalDepthTarget.depthTexture;
    this.sobelQuad = new FullScreenQuad(this.sobelMaterial);

    // Color-only blit back into passATarget (preserves hardware Z-buffer for Pass B Spark depth testing!)
    this.blitMaterial = new THREE.ShaderMaterial({
      uniforms: {
        tInput: { value: this.sobelOutTarget.texture },
      },
      vertexShader: TextureFeedShader.vertexShader,
      fragmentShader: TextureFeedShader.fragmentShader,
      depthTest: false,
      depthWrite: false,
    });
    this.blitQuad = new FullScreenQuad(this.blitMaterial);

    // Pass C: Unified Post-Composite EffectComposer (feeds passATarget.texture -> Bloom -> MotionBlur -> Unified Grade)
    this.composerTarget = new THREE.WebGLRenderTarget(this.width, this.height, {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      stencilBuffer: false,
    });

    this.composer = new EffectComposer(renderer, this.composerTarget);
    this.composer.setPixelRatio(1);
    this.composer.setSize(this.width, this.height);

    this.feedPass = new ShaderPass(TextureFeedShader);
    this.feedPass.uniforms.tInput.value = this.passATarget.texture;
    this.composer.addPass(this.feedPass);

    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(this.width, this.height),
      config.bloomStrength,
      config.bloomRadius,
      config.bloomThreshold
    );
    this.composer.addPass(this.bloomPass);

    this.motionBlur = new MotionVectorBlurSystem(this.width, this.height);
    this.composer.addPass(this.motionBlur.blurPass);

    // Unified ACES Filmic + Warm/Cool LUT + Paper Grain + Archival Dust + GPU Blue-Noise Dithering + sRGB
    this.filmDustPass = createFilmDustOverlayPass(this.width, this.height);
    this.filmDustPass.renderToScreen = true;
    this.composer.addPass(this.filmDustPass);

    // True 16-bit HalfFloat capture target for 10-bit mastering readback (zero 8-bit truncation!)
    this.capture16Target = new THREE.WebGLRenderTarget(this.width, this.height, {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthBuffer: false,
      stencilBuffer: false,
    });
    this.transitionFromTarget = new THREE.WebGLRenderTarget(this.width, this.height, {
      type: THREE.UnsignedByteType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      stencilBuffer: false,
    });
    this.captureCopyMat = new THREE.ShaderMaterial({
      uniforms: { tInput: { value: this.capture16Target.texture } },
      vertexShader: TextureFeedShader.vertexShader,
      fragmentShader: TextureFeedShader.fragmentShader,
      depthTest: false,
      depthWrite: false,
    });
    this.captureCopyQuad = new FullScreenQuad(this.captureCopyMat);
  }

  public getSize(): { width: number; height: number } {
    return { width: this.width, height: this.height };
  }

  public setSize(width: number, height: number): void {
    if (this.disposed) return;
    const w = Math.max(64, Math.round(width));
    const h = Math.max(64, Math.round(height));
    if (w === this.width && h === this.height) return;

    this.width = w;
    this.height = h;
    this.normalDepthTarget.setSize(w, h);
    this.passATarget.setSize(w, h);
    this.sobelOutTarget.setSize(w, h);
    this.capture16Target.setSize(w, h);
    this.transitionFromTarget.setSize(w, h);
    this.motionBlur.setSize(w, h);
    this.composer.setSize(w, h);
    this.bloomPass.resolution.set(w, h);
    this.sobelMaterial.uniforms.uResolution.value.set(w, h);
    this.sobelPass.uniforms.uResolution.value.set(w, h);
    this.filmDustPass.uniforms.uResolution.value.set(w, h);
  }

  public render(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    config: LigneClaireLookDevConfig,
    frameIndex: number,
    overridePrevViewProj?: THREE.Matrix4 | null,
    extras?: CinemaRenderExtras
  ): void {
    if (this.disposed) return;

    const prevTarget = renderer.getRenderTarget();
    const prevAutoClear = renderer.autoClear;
    const prevToneMapping = renderer.toneMapping;

    // ------------------------------------------------------------------------
    // Pre-pass 0a: Opaque View-Space Normals + Hardware Depth (NO Splats!)
    // ------------------------------------------------------------------------
    const hiddenForNormalPass: Array<{ obj: THREE.Object3D; prevVisible: boolean }> = [];
    const swappedMaterials: Array<{ mesh: THREE.Mesh; prevMat: THREE.Material | THREE.Material[] }> = [];

    scene.traverse((obj) => {
      if (obj.userData?.excludeFromSobel || obj.userData?.skipSobelInk) {
        hiddenForNormalPass.push({ obj, prevVisible: obj.visible });
        obj.visible = false;
        return;
      }
      if (obj instanceof THREE.Mesh && obj.visible) {
        const customNormalMat = obj.userData?.puppetNormalMaterial as THREE.Material | undefined;
        swappedMaterials.push({ mesh: obj, prevMat: obj.material });
        obj.material = customNormalMat ?? this.normalOverrideMaterial;
      }
    });

    const prevBg = scene.background;
    scene.background = this.normalBgColor;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.autoClear = true;
    renderer.setRenderTarget(this.normalDepthTarget);
    renderer.clear(true, true, false);
    renderer.render(scene, camera);

    scene.background = prevBg;
    for (const entry of swappedMaterials) {
      entry.mesh.material = entry.prevMat;
    }
    for (const entry of hiddenForNormalPass) {
      entry.obj.visible = entry.prevVisible;
    }

    // ------------------------------------------------------------------------
    // Pre-pass 0b: Per-Pixel Screen-Space Motion Vector Buffer
    // ------------------------------------------------------------------------
    const isVelocityDebug = config.debugMode === 'velocity';
    const isPureDebugBuffer =
      config.debugMode === 'sobel_ink' ||
      config.debugMode === 'normals' ||
      config.debugMode === 'depth' ||
      isVelocityDebug;

    if (this.normalDepthTarget.depthTexture) {
      this.motionBlur.renderVelocityBuffer(
        renderer,
        camera,
        this.normalDepthTarget.depthTexture,
        isPureDebugBuffer && !isVelocityDebug ? 0 : config.motionBlurStrength,
        isVelocityDebug,
        overridePrevViewProj
      );
    }

    // ------------------------------------------------------------------------
    // Pass A: Render Opaque 3D Cel Sets + 12fps SVG Puppets -> RenderTarget A
    //         then Sobel Ink -> Blit RGB back (leaving Hardware Z-Buffer intact!)
    // ------------------------------------------------------------------------
    renderer.autoClear = true;
    renderer.setRenderTarget(this.passATarget);
    renderer.clear(true, true, false);
    renderer.render(scene, camera);

    const su = this.sobelMaterial.uniforms;
    su.tDiffuse.value = this.passATarget.texture;
    su.tNormal.value = this.normalDepthTarget.texture;
    su.tDepth.value = this.normalDepthTarget.depthTexture;
    su.uCameraNear.value = camera.near;
    su.uCameraFar.value = camera.far;
    su.uInkThickness.value = config.inkThickness;
    su.uInkWobble.value = config.inkWobble;
    su.uInkOpacity.value = config.inkOpacity;
    su.uDebugMode.value = DEBUG_MODE_INDEX[config.debugMode] ?? 0;

    renderer.setRenderTarget(this.sobelOutTarget);
    renderer.clear(true, false, false);
    this.sobelQuad.render(renderer);

    // Blit inked RGB back onto passATarget WITHOUT clearing or writing depth!
    this.blitMaterial.uniforms.tInput.value = this.sobelOutTarget.texture;
    renderer.autoClear = false;
    renderer.setRenderTarget(this.passATarget);
    this.blitQuad.render(renderer);

    // ------------------------------------------------------------------------
    // Pass B: Composite `@sparkjsdev/spark` Gaussian Splats against Pass A's
    //         Hardware Depth Buffer (Skipping Sobel Ink — ZERO Black Halos!)
    // ------------------------------------------------------------------------
    const splatLayer = extras?.splatLayer ?? null;
    if (splatLayer && splatLayer.isVisible() && !isPureDebugBuffer) {
      renderer.autoClear = false;
      renderer.setRenderTarget(this.passATarget);
      renderer.render(splatLayer.splatScene, camera);
    }

    // ------------------------------------------------------------------------
    // Pass C: Unified Bloom + Motion Blur + Shared ACES / Warm-Cool LUT /
    //         Paper Grain / Archival Dust / GPU Blue-Noise Dithering + sRGB
    // ------------------------------------------------------------------------
    renderer.autoClear = true;
    this.feedPass.uniforms.tInput.value = this.passATarget.texture;

    this.bloomPass.enabled = !isPureDebugBuffer && config.bloomStrength > 0.005;
    this.bloomPass.threshold = config.bloomThreshold;
    this.bloomPass.strength = config.bloomStrength;
    this.bloomPass.radius = config.bloomRadius;

    const fu = this.filmDustPass.uniforms;
    fu.uFrameIndex.value = frameIndex;
    fu.uDustIntensity.value = config.filmDustIntensity;
    fu.uExposure.value = renderer.toneMappingExposure || 1.08;
    fu.uLutStrength.value = extras?.lutStrength ?? 0.52;
    fu.uLanternWarmth.value = extras?.lanternWarmth ?? 0.0;
    fu.uDitherSteps.value = extras?.ditherBitDepth === 10 ? 1023.0 : 255.0;
    fu.uBypassGrade.value = isPureDebugBuffer ? 1 : 0;

    const duoMood = extras?.duotoneMood ?? 'none';
    if (duoMood !== 'none') {
      const preset = NANNUFLAY_DUOTONE_PRESETS[duoMood];
      fu.uDuotoneStrength.value =
        extras?.duotoneStrength !== undefined ? extras.duotoneStrength : preset.defaultStrength;
      fu.uDuotoneShadow.value.set(preset.shadowHex);
      fu.uDuotoneMid.value.set(preset.midHex);
      fu.uDuotoneHighlight.value.set(preset.highlightHex);
    } else {
      fu.uDuotoneStrength.value = 0.0;
    }

    fu.tTransitionFrom.value = this.transitionFromTarget.texture;
    fu.uTransitionMode.value = extras?.captureTransitionSource ? 0 : (extras?.transitionMode ?? 0);
    fu.uTransitionProgress.value = extras?.captureTransitionSource
      ? 1.0
      : (extras?.transitionProgress ?? 1.0);

    if (extras?.captureTransitionSource) {
      this.filmDustPass.renderToScreen = false;
      this.composer.render();
      const finalTex = this.composer.readBuffer.texture;
      this.captureCopyMat.uniforms.tInput.value = finalTex;
      renderer.setRenderTarget(this.transitionFromTarget);
      renderer.clear(true, false, false);
      this.captureCopyQuad.render(renderer);
    } else if (extras?.capture16Bit) {
      // Render Pass C into the 16-bit HalfFloat capture target first so 10-bit readback has >8-bit precision
      this.filmDustPass.renderToScreen = false;
      this.composer.render();
      const finalTex = this.composer.readBuffer.texture;
      this.captureCopyMat.uniforms.tInput.value = finalTex;
      renderer.setRenderTarget(this.capture16Target);
      renderer.clear(true, false, false);
      this.captureCopyQuad.render(renderer);

      // Present cleanly to screen canvas as well
      renderer.setRenderTarget(null);
      this.captureCopyMat.uniforms.tInput.value = this.capture16Target.texture;
      this.captureCopyQuad.render(renderer);
    } else {
      this.filmDustPass.renderToScreen = true;
      this.composer.render();
    }

    renderer.toneMapping = prevToneMapping;
    renderer.autoClear = prevAutoClear;
    renderer.setRenderTarget(prevTarget);
  }

  /**
   * Uncompressed 8-bit raw RGBA framebuffer readback (top-to-bottom row order)
   * ready to pipe directly into FFmpeg `-f rawvideo -pix_fmt rgba` (zero JPEG!).
   */
  public readPixelsRGBA8(renderer: THREE.WebGLRenderer): Uint8Array {
    const gl = renderer.getContext();
    const w = this.width;
    const h = this.height;
    const raw = new Uint8Array(w * h * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, raw);

    // Flip vertically from WebGL bottom-up origin to standard video top-down origin
    const flipped = new Uint8Array(w * h * 4);
    const rowBytes = w * 4;
    for (let y = 0; y < h; y++) {
      const srcOffset = (h - 1 - y) * rowBytes;
      flipped.set(raw.subarray(srcOffset, srcOffset + rowBytes), y * rowBytes);
    }
    return flipped;
  }

  /**
   * True 16-bit per channel WebGL2 readback from `capture16Target` (`RGBA16F`),
   * quantized to unsigned 16-bit little-endian RGBA (`rgba64le`) in top-to-bottom order
   * ready to pipe directly into FFmpeg `-f rawvideo -pix_fmt rgba64le` -> `yuv420p10le`.
   */
  public readPixelsRGBA16(renderer: THREE.WebGLRenderer): Uint16Array {
    const w = this.width;
    const h = this.height;
    const halfBuf = new Uint16Array(w * h * 4);
    renderer.readRenderTargetPixels(this.capture16Target, 0, 0, w, h, halfBuf);

    const out = new Uint16Array(w * h * 4);
    const rowLen = w * 4;
    for (let y = 0; y < h; y++) {
      const srcRow = (h - 1 - y) * rowLen;
      const dstRow = y * rowLen;
      for (let i = 0; i < rowLen; i++) {
        const f = THREE.DataUtils.fromHalfFloat(halfBuf[srcRow + i]);
        const clamped = f < 0 ? 0 : f > 1 ? 1 : f;
        out[dstRow + i] = Math.round(clamped * 65535);
      }
    }
    return out;
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.normalDepthTarget.depthTexture?.dispose();
    this.normalDepthTarget.dispose();
    this.normalOverrideMaterial.dispose();
    this.passATarget.dispose();
    this.sobelOutTarget.dispose();
    this.sobelMaterial.dispose();
    this.sobelQuad.dispose();
    this.blitMaterial.dispose();
    this.blitQuad.dispose();
    this.capture16Target.dispose();
    this.transitionFromTarget.dispose();
    this.captureCopyMat.dispose();
    this.captureCopyQuad.dispose();
    this.motionBlur.dispose();
    this.composerTarget.dispose();
    this.bloomPass.dispose();
    this.composer.dispose();
  }
}
