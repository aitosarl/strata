import * as THREE from 'three';
import type { FilmBadgeSpec } from './types';

// ============================================================================
// DETERMINISTIC DOCUMENTARY GRADE PASS + POST-GRADE 2D BADGE COMPOSITOR
// Guardrail 3: Strictly runs AFTER physicalDof -> gradePass -> 2D Badges LAST
// Preserves user palette anchors: #071109, #002F35, #225B62, #383E30,
// #784319, #F2A700, and saturated crimson red (#D92B2B) without washout.
// ============================================================================

const FULLSCREEN_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const DOCUMENTARY_GRADE_AND_BADGE_FRAG = /* glsl */ `
precision highp float;

uniform sampler2D tInput;
uniform sampler2D tBadgeOverlay;
uniform float uBadgeEnabled;
uniform float uWarmth;
uniform float uGrainAmount;
uniform float uVignetteStrength;
uniform float uFrameSeed;
uniform float uBypassGrade;

varying vec2 vUv;

// Anchored archival documentary palette tones (linear approximation)
const vec3 ANCHOR_SHADOW_PINE = vec3(0.008, 0.022, 0.012); // #071109
const vec3 ANCHOR_DEEP_TEAL   = vec3(0.000, 0.036, 0.044); // #002F35
const vec3 ANCHOR_SLATE_TEAL  = vec3(0.026, 0.118, 0.135); // #225B62
const vec3 ANCHOR_WALNUT      = vec3(0.185, 0.062, 0.016); // #784319
const vec3 ANCHOR_AMBER       = vec3(0.949, 0.655, 0.000); // #F2A700

float hashFilmGrain(vec2 p, float seed) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031 + seed * 0.0173);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z) - 0.5;
}

vec3 acesFilmicSoft(vec3 x) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

void main() {
  vec3 src = texture2D(tInput, vUv).rgb;
  vec3 graded = src;

  if (uBypassGrade < 0.5) {
    // Measure saturated red isolation before grading so Soviet/archival reds stay vivid
    float redExcess = clamp((src.r - max(src.g, src.b)) * 2.2, 0.0, 1.0);
    float luma = dot(src, vec3(0.2126, 0.7152, 0.0722));

    // Toe lift into #071109 / #002F35 deep teal shadows without crushing dark detail
    float shadowMask = 1.0 - smoothstep(0.02, 0.36, luma);
    float midMask = smoothstep(0.14, 0.52, luma) * (1.0 - smoothstep(0.55, 0.92, luma));
    float hiMask = smoothstep(0.52, 0.96, luma);

    vec3 shadowTarget = mix(ANCHOR_SHADOW_PINE, ANCHOR_DEEP_TEAL, 0.45);
    vec3 midCoolWarm = mix(ANCHOR_SLATE_TEAL * 1.35, ANCHOR_WALNUT * 1.45, clamp(0.5 + uWarmth * 0.45, 0.0, 1.0));
    vec3 hiWarm = mix(vec3(1.0, 0.96, 0.88), ANCHOR_AMBER, 0.24 + max(0.0, uWarmth) * 0.18);

    // Controlled documentary split-tone preserving real light contrast
    vec3 toned = src;
    toned = mix(toned, max(toned, shadowTarget), shadowMask * 0.32);
    toned = mix(toned, toned * (vec3(0.92) + midCoolWarm * 0.55), midMask * 0.30);
    toned = mix(toned, toned * hiWarm, hiMask * 0.28);

    // Gentle S-curve contrast + ACES rolloff
    toned = acesFilmicSoft(toned * 1.08);

    // Preserve saturated crimson reds against ACES orange-shift
    vec3 redPreserved = vec3(
      max(toned.r, src.r * 1.04),
      toned.g * mix(1.0, 0.86, redExcess),
      toned.b * mix(1.0, 0.84, redExcess)
    );
    graded = mix(toned, redPreserved, redExcess * 0.82);

    // Measured documentary optical vignette (anchors corners toward #071109)
    vec2 centered = (vUv - 0.5) * vec2(1.18, 1.0);
    float distSq = dot(centered, centered);
    float vig = 1.0 - smoothstep(0.24, 0.88, distSq) * uVignetteStrength;
    graded = mix(ANCHOR_SHADOW_PINE * 0.75, graded, clamp(vig, 0.35, 1.0));

    // Deterministic frame-seeded 35mm fine grain (zero Math.random)
    if (uGrainAmount > 0.001) {
      float g = hashFilmGrain(gl_FragCoord.xy, uFrameSeed) * uGrainAmount;
      graded += vec3(g);
    }
  }

  graded = clamp(graded, 0.0, 1.0);

  // GUARDRAIL 3: Composite 2D Badges STRICTLY LAST (after DoF & gradePass)
  // so FICTION / CHEAT / OUR WORLD typography stays razor-sharp and never blurs.
  if (uBadgeEnabled > 0.5) {
    vec4 badge = texture2D(tBadgeOverlay, vUv);
    graded = mix(graded, badge.rgb, badge.a);
  }

  gl_FragColor = vec4(graded, 1.0);
}
`;

export interface GradePassOptions {
  warmth?: number;
  grainAmount?: number;
  vignetteStrength?: number;
  frameSeed?: number;
  bypassGrade?: boolean;
  badge?: FilmBadgeSpec;
}

/**
 * Renders period-consistent crisp documentary corner badges (`FICTION`, `CHEAT I/II/III`,
 * `OUR WORLD`) onto a transparent 2D canvas. Composited LAST in `FilmGradePass` so DoF
 * and color grading never blur or tint the typography.
 */
export function renderBadgeOverlayCanvas(
  canvas: HTMLCanvasElement,
  badge?: FilmBadgeSpec
): boolean {
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  if (!badge || badge.kind === 'NONE') {
    return false;
  }

  const scale = h / 1080;
  const marginX = Math.round(52 * scale);
  const marginY = Math.round(44 * scale);
  const padX = Math.round(18 * scale);
  const boxH = Math.round(42 * scale);
  const fontSize = Math.max(12, Math.round(18 * scale));
  const subFontSize = Math.max(10, Math.round(12 * scale));

  const isCheat = badge.kind.startsWith('CHEAT');
  const isOurWorld = badge.kind === 'OUR WORLD';

  const bgFill = isCheat
    ? 'rgba(138, 22, 22, 0.92)'
    : isOurWorld
    ? 'rgba(7, 17, 9, 0.90)'
    : 'rgba(0, 47, 53, 0.90)';
  const strokeColor = isCheat ? '#D92B2B' : isOurWorld ? '#F2A700' : '#225B62';
  const textColor = isCheat ? '#FFF5F5' : isOurWorld ? '#F2A700' : '#ECE7DC';

  ctx.save();
  ctx.font = `700 ${fontSize}px "JetBrains Mono", "IBM Plex Mono", monospace`;
  const mainText = badge.kind;
  const mainWidth = ctx.measureText(mainText).width;

  let subWidth = 0;
  const subText = badge.sublabel ? badge.sublabel.toUpperCase() : '';
  if (subText) {
    ctx.font = `500 ${subFontSize}px "JetBrains Mono", "IBM Plex Mono", monospace`;
    subWidth = ctx.measureText(subText).width + Math.round(14 * scale);
  }

  const totalW = Math.round(mainWidth + subWidth + padX * 2);
  const x = badge.corner === 'top-left' ? marginX : w - marginX - totalW;
  const y = marginY;

  // Crisp archival rectangular stamp plate (no pill capsules)
  ctx.fillStyle = bgFill;
  ctx.fillRect(x, y, totalW, boxH);

  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = Math.max(1, Math.round(2 * scale));
  ctx.strokeRect(x + 0.5, y + 0.5, totalW - 1, boxH - 1);

  // Subtle top registration rule inside plate
  ctx.fillStyle = strokeColor;
  ctx.fillRect(x, y, totalW, Math.max(2, Math.round(3 * scale)));

  ctx.textBaseline = 'middle';
  ctx.fillStyle = textColor;
  ctx.font = `700 ${fontSize}px "JetBrains Mono", "IBM Plex Mono", monospace`;
  ctx.fillText(mainText, x + padX, y + boxH * 0.53);

  if (subText) {
    ctx.fillStyle = 'rgba(236, 231, 220, 0.72)';
    ctx.font = `500 ${subFontSize}px "JetBrains Mono", "IBM Plex Mono", monospace`;
    ctx.fillText(`· ${subText}`, x + padX + mainWidth + Math.round(6 * scale), y + boxH * 0.53);
  }
  ctx.restore();
  return true;
}

/**
 * Post-DoF Documentary Grade + Razor-Sharp Post-Grade 2D Badge Composite Pass.
 */
export class FilmGradePass {
  private readonly quadScene: THREE.Scene;
  private readonly quadCamera: THREE.OrthographicCamera;
  private readonly quadGeo: THREE.PlaneGeometry;
  private readonly material: THREE.ShaderMaterial;
  private readonly quadMesh: THREE.Mesh;

  private readonly badgeCanvas: HTMLCanvasElement | null;
  private readonly badgeTexture: THREE.Texture;
  private lastBadgeKey = '';
  private badgeActive = false;
  private disposed = false;

  constructor(width: number, height: number) {
    const w = Math.max(64, Math.floor(width));
    const h = Math.max(64, Math.floor(height));

    if (typeof document !== 'undefined') {
      this.badgeCanvas = document.createElement('canvas');
      this.badgeCanvas.width = w;
      this.badgeCanvas.height = h;
      const tex = new THREE.CanvasTexture(this.badgeCanvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.minFilter = THREE.LinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.generateMipmaps = false;
      this.badgeTexture = tex;
    } else {
      this.badgeCanvas = null;
      const empty = new THREE.DataTexture(new Uint8Array(4), 1, 1, THREE.RGBAFormat);
      empty.needsUpdate = true;
      this.badgeTexture = empty;
    }

    this.quadScene = new THREE.Scene();
    this.quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quadGeo = new THREE.PlaneGeometry(2, 2);

    this.material = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: DOCUMENTARY_GRADE_AND_BADGE_FRAG,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tInput: { value: null },
        tBadgeOverlay: { value: this.badgeTexture },
        uBadgeEnabled: { value: 0.0 },
        uWarmth: { value: 0.0 },
        uGrainAmount: { value: 0.032 },
        uVignetteStrength: { value: 0.36 },
        uFrameSeed: { value: 1.0 },
        uBypassGrade: { value: 0.0 },
      },
    });

    this.quadMesh = new THREE.Mesh(this.quadGeo, this.material);
    this.quadMesh.frustumCulled = false;
    this.quadScene.add(this.quadMesh);
  }

  public setSize(width: number, height: number): void {
    if (this.disposed || !this.badgeCanvas) return;
    const w = Math.max(64, Math.floor(width));
    const h = Math.max(64, Math.floor(height));
    if (this.badgeCanvas.width !== w || this.badgeCanvas.height !== h) {
      this.badgeCanvas.width = w;
      this.badgeCanvas.height = h;
      this.lastBadgeKey = '';
    }
  }

  public render(
    renderer: THREE.WebGLRenderer,
    inputTexture: THREE.Texture,
    target: THREE.WebGLRenderTarget | null,
    opts: GradePassOptions
  ): void {
    if (this.disposed) return;

    const badgeKey = opts.badge
      ? `${opts.badge.kind}|${opts.badge.sublabel ?? ''}|${opts.badge.corner ?? 'top-right'}`
      : 'NONE';
    if (badgeKey !== this.lastBadgeKey && this.badgeCanvas) {
      this.badgeActive = renderBadgeOverlayCanvas(this.badgeCanvas, opts.badge);
      this.badgeTexture.needsUpdate = true;
      this.lastBadgeKey = badgeKey;
    }

    const u = this.material.uniforms;
    u.tInput.value = inputTexture;
    u.tBadgeOverlay.value = this.badgeTexture;
    u.uBadgeEnabled.value = this.badgeActive ? 1.0 : 0.0;
    u.uWarmth.value = opts.warmth ?? 0.0;
    u.uGrainAmount.value = opts.grainAmount ?? 0.032;
    u.uVignetteStrength.value = opts.vignetteStrength ?? 0.36;
    u.uFrameSeed.value = opts.frameSeed ?? 1.0;
    u.uBypassGrade.value = opts.bypassGrade ? 1.0 : 0.0;

    renderer.setRenderTarget(target);
    renderer.render(this.quadScene, this.quadCamera);
  }

  public getFragmentShaderSource(): string {
    return DOCUMENTARY_GRADE_AND_BADGE_FRAG;
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.badgeTexture.dispose();
    this.quadGeo.dispose();
    this.material.dispose();
    this.quadScene.clear();
  }
}
