import * as THREE from 'three';

// ============================================================================
// MULTI-PASS SPLIT-SCREEN COMPOSITOR (`src/film/compositor/multiPass.ts`)
// Renders Left and Right sub-shots independently into offscreen targets and
// composites them with a crisp architectural matte seam pillar (6.14 Geiger A/B,
// 7.12 dual-lighting rain/sun hallway, 9.01 split pad).
// ============================================================================

const FULLSCREEN_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const SPLIT_COMPOSITE_FRAG = /* glsl */ `
precision highp float;

uniform sampler2D tLeft;
uniform sampler2D tRight;
uniform float uSeamX;
uniform float uPillarHalfUv;

varying vec2 vUv;

void main() {
  float dist = abs(vUv.x - uSeamX);
  if (dist < uPillarHalfUv) {
    // Crisp dark archival divider pillar with subtle brass hairline edge
    float edge = smoothstep(uPillarHalfUv * 0.72, uPillarHalfUv, dist);
    vec3 pillar = mix(vec3(0.027, 0.067, 0.035), vec3(0.133, 0.357, 0.384), edge * 0.45);
    gl_FragColor = vec4(pillar, 1.0);
    return;
  }
  vec3 col = vUv.x < uSeamX
    ? texture2D(tLeft, vUv).rgb
    : texture2D(tRight, vUv).rgb;
  gl_FragColor = vec4(col, 1.0);
}
`;

const BLIT_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D tSrc;
varying vec2 vUv;
void main() {
  gl_FragColor = texture2D(tSrc, vUv);
}
`;

export class SplitScreenCompositor {
  public readonly leftRT: THREE.WebGLRenderTarget;
  public readonly rightRT: THREE.WebGLRenderTarget;
  public readonly outputRT: THREE.WebGLRenderTarget;
  private readonly quadScene: THREE.Scene;
  private readonly quadCamera: THREE.OrthographicCamera;
  private readonly quadGeo: THREE.PlaneGeometry;
  private readonly splitMat: THREE.ShaderMaterial;
  private readonly blitMat: THREE.ShaderMaterial;
  private readonly quadMesh: THREE.Mesh;
  private width: number;
  private height: number;
  private disposed = false;

  constructor(width: number, height: number) {
    this.width = Math.max(64, Math.floor(width));
    this.height = Math.max(64, Math.floor(height));

    const rtOpts: THREE.RenderTargetOptions = {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      depthBuffer: false,
      stencilBuffer: false,
    };

    this.leftRT = new THREE.WebGLRenderTarget(this.width, this.height, rtOpts);
    this.rightRT = new THREE.WebGLRenderTarget(this.width, this.height, rtOpts);
    this.outputRT = new THREE.WebGLRenderTarget(this.width, this.height, rtOpts);

    this.quadScene = new THREE.Scene();
    this.quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quadGeo = new THREE.PlaneGeometry(2, 2);

    this.splitMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: SPLIT_COMPOSITE_FRAG,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tLeft: { value: this.leftRT.texture },
        tRight: { value: this.rightRT.texture },
        uSeamX: { value: 0.5 },
        uPillarHalfUv: { value: 4 / this.width },
      },
    });

    this.blitMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: BLIT_FRAG,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tSrc: { value: null },
      },
    });

    this.quadMesh = new THREE.Mesh(this.quadGeo, this.splitMat);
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
    this.leftRT.setSize(w, h);
    this.rightRT.setSize(w, h);
    this.outputRT.setSize(w, h);
  }

  public composite(
    renderer: THREE.WebGLRenderer,
    seamX = 0.5,
    pillarWidthPx = 8
  ): THREE.Texture {
    if (this.disposed) return this.outputRT.texture;
    this.splitMat.uniforms.tLeft.value = this.leftRT.texture;
    this.splitMat.uniforms.tRight.value = this.rightRT.texture;
    this.splitMat.uniforms.uSeamX.value = seamX;
    this.splitMat.uniforms.uPillarHalfUv.value = Math.max(1, pillarWidthPx * 0.5) / this.width;

    this.quadMesh.material = this.splitMat;
    renderer.setRenderTarget(this.outputRT);
    renderer.render(this.quadScene, this.quadCamera);
    renderer.setRenderTarget(null);
    return this.outputRT.texture;
  }

  public blitTextureToTarget(
    renderer: THREE.WebGLRenderer,
    srcTexture: THREE.Texture,
    destTarget: THREE.WebGLRenderTarget
  ): void {
    if (this.disposed) return;
    this.blitMat.uniforms.tSrc.value = srcTexture;
    this.quadMesh.material = this.blitMat;
    renderer.setRenderTarget(destTarget);
    renderer.render(this.quadScene, this.quadCamera);
    renderer.setRenderTarget(null);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.leftRT.dispose();
    this.rightRT.dispose();
    this.outputRT.dispose();
    this.quadGeo.dispose();
    this.splitMat.dispose();
    this.blitMat.dispose();
    this.quadScene.clear();
  }
}
