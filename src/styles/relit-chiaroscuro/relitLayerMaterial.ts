import * as THREE from 'three';
import type { FlowLayerRole } from '../../api/flowPackClient';
import { DEFAULT_RELIT_LOOK_CONFIG } from './lookDevConfig';

export interface RelitLayerUniforms {
  [uniform: string]: THREE.IUniform<unknown>;
  uColorMap: THREE.IUniform<THREE.Texture>;
  uNormalMap: THREE.IUniform<THREE.Texture>;
  uDepthMap: THREE.IUniform<THREE.Texture>;
  uHasColorMap: THREE.IUniform<number>;
  uHasNormalMap: THREE.IUniform<number>;
  uHasDepthMap: THREE.IUniform<number>;

  // Painted Graphic-Novel 2.5D Mode uniforms (auto-active when uHasNormalMap < 0.5)
  uGradeStrength: THREE.IUniform<number>;
  uCobaltGradeColor: THREE.IUniform<THREE.Color>;
  uTerracottaGradeColor: THREE.IUniform<THREE.Color>;
  uGrain: THREE.IUniform<number>;
  uDepthHaze: THREE.IUniform<number>;
  uDepthHazeColor: THREE.IUniform<THREE.Color>;

  // Normal-mapped 3D Chiaroscuro Relighting uniforms
  uKeyLightDir: THREE.IUniform<THREE.Vector3>;
  uKeyLightColor: THREE.IUniform<THREE.Color>;
  uKeyIntensity: THREE.IUniform<number>;
  uShadowTint: THREE.IUniform<THREE.Color>;
  uShadowTintStrength: THREE.IUniform<number>;
  uRimLightDir: THREE.IUniform<THREE.Vector3>;
  uRimLightColor: THREE.IUniform<THREE.Color>;
  uRimIntensity: THREE.IUniform<number>;
  uAmbientColor: THREE.IUniform<THREE.Color>;
  uAmbientIntensity: THREE.IUniform<number>;
  uHalationStrength: THREE.IUniform<number>;
  uHalationColor: THREE.IUniform<THREE.Color>;
  uLightWrapStrength: THREE.IUniform<number>;
  uContrast: THREE.IUniform<number>;
  uKeyScreenPos: THREE.IUniform<THREE.Vector2>;
  uTimeSec: THREE.IUniform<number>;
  uDepthFogColor: THREE.IUniform<THREE.Color>;
  uDepthFogStrength: THREE.IUniform<number>;
  uLayerDepthNorm: THREE.IUniform<number>;
  uOpacity: THREE.IUniform<number>;
}

export interface RelitFallbackTextures {
  color: THREE.DataTexture;
  normal: THREE.DataTexture;
  depth: THREE.DataTexture;
  dispose: () => void;
}

/**
 * Creates tiny 1x1 fallback DataTextures so GLSL sampler2D uniforms are always bound
 * to valid textures even when normal or depth maps are absent (zero WebGL warnings/errors).
 */
export function createRelitFallbackTextures(): RelitFallbackTextures {
  const colorData = new Uint8Array([16, 18, 24, 255]);
  const color = new THREE.DataTexture(colorData, 1, 1, THREE.RGBAFormat);
  color.colorSpace = THREE.SRGBColorSpace;
  color.minFilter = THREE.LinearFilter;
  color.magFilter = THREE.LinearFilter;
  color.generateMipmaps = false;
  color.needsUpdate = true;

  // Flat +Z normal encoded as (0.5, 0.5, 1.0) -> (128, 128, 255)
  const normalData = new Uint8Array([128, 128, 255, 255]);
  const normal = new THREE.DataTexture(normalData, 1, 1, THREE.RGBAFormat);
  normal.colorSpace = THREE.NoColorSpace;
  normal.minFilter = THREE.LinearFilter;
  normal.magFilter = THREE.LinearFilter;
  normal.generateMipmaps = false;
  normal.needsUpdate = true;

  // Mid-range neutral depth value
  const depthData = new Uint8Array([128, 128, 128, 255]);
  const depth = new THREE.DataTexture(depthData, 1, 1, THREE.RGBAFormat);
  depth.colorSpace = THREE.NoColorSpace;
  depth.minFilter = THREE.LinearFilter;
  depth.magFilter = THREE.LinearFilter;
  depth.generateMipmaps = false;
  depth.needsUpdate = true;

  return {
    color,
    normal,
    depth,
    dispose: () => {
      color.dispose();
      normal.dispose();
      depth.dispose();
    },
  };
}

const RELIT_VERTEX_SHADER = /* glsl */ `
varying vec2 vUv;

void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const RELIT_FRAGMENT_SHADER = /* glsl */ `
uniform sampler2D uColorMap;
uniform sampler2D uNormalMap;
uniform sampler2D uDepthMap;
uniform float uHasColorMap;
uniform float uHasNormalMap;
uniform float uHasDepthMap;

uniform float uGradeStrength;
uniform vec3 uCobaltGradeColor;
uniform vec3 uTerracottaGradeColor;
uniform float uGrain;
uniform float uDepthHaze;
uniform vec3 uDepthHazeColor;

uniform vec3 uKeyLightDir;
uniform vec3 uKeyLightColor;
uniform float uKeyIntensity;
uniform vec3 uShadowTint;
uniform float uShadowTintStrength;
uniform vec3 uRimLightDir;
uniform vec3 uRimLightColor;
uniform float uRimIntensity;
uniform vec3 uAmbientColor;
uniform float uAmbientIntensity;
uniform float uHalationStrength;
uniform vec3 uHalationColor;
uniform float uLightWrapStrength;
uniform float uContrast;
uniform vec2 uKeyScreenPos;
uniform float uTimeSec;
uniform vec3 uDepthFogColor;
uniform float uDepthFogStrength;
uniform float uLayerDepthNorm;
uniform float uOpacity;

varying vec2 vUv;

vec3 applySCurveContrast(vec3 col, float contrastVal) {
  vec3 c = max(col, vec3(0.0));
  vec3 pivoted = clamp((c - 0.18) * contrastVal + 0.18, 0.0, 2.5);
  vec3 clampedUnit = clamp(pivoted, 0.0, 1.0);
  vec3 smoothCurve = clampedUnit * clampedUnit * (3.0 - 2.0 * clampedUnit);
  float sWeight = clamp((contrastVal - 0.9) * 0.55, 0.0, 0.72);
  vec3 highPart = max(pivoted - 1.0, vec3(0.0));
  return mix(pivoted, smoothCurve + highPart, sWeight);
}

// Unified 12fps archival paper grain in screen space so bg/mid/hero share identical paper tooth
vec3 applyArchivalPaperGrain(vec3 col, float lum, float grainAmt, float timeSec) {
  if (grainAmt <= 0.001) {
    return col;
  }
  float t12 = floor(timeSec * 12.0);
  vec2 gCoord = floor(gl_FragCoord.xy * 0.75);
  float n1 = fract(sin(dot(gCoord + vec2(t12 * 13.7, t12 * 7.3), vec2(12.9898, 78.233))) * 43758.5453);
  float n2 = fract(sin(dot(gCoord * 0.5 + vec2(t12 * 3.1, 19.4), vec2(39.346, 11.135))) * 24634.6345);
  float tooth = ((n1 * 0.65 + n2 * 0.35) - 0.5) * 2.0;
  float midWeight = 0.55 + 0.45 * (1.0 - abs(clamp(lum, 0.0, 1.0) * 2.0 - 1.0));
  vec3 warmPaper = vec3(1.0, 0.965, 0.90);
  return max(col + warmPaper * tooth * grainAmt * 0.42 * midWeight, vec3(0.0));
}

void main() {
  if (uHasColorMap < 0.5) {
    discard;
  }

  vec4 texColor = texture2D(uColorMap, vUv);
  if (texColor.a < 0.015) {
    discard;
  }

  vec3 albedo = texColor.rgb;

  float localDepth = uLayerDepthNorm;
  if (uHasDepthMap > 0.5) {
    float depthSample = texture2D(uDepthMap, vUv).r;
    localDepth = clamp(mix(uLayerDepthNorm, 1.0 - depthSample, 0.45), 0.0, 1.0);
  }

  // =========================================================================
  // PAINTED GRAPHIC-NOVEL 2.5D MODE (default ON when uHasNormalMap == false)
  // Bypasses synthetic 3D point-light shading so Flow's hand-painted lighting
  // stays crisp and true to its colors, unifying layers via subtle Cobalt /
  // Terracotta split-tone grading, atmospheric depth haze, and 12fps grain.
  // =========================================================================
  if (uHasNormalMap < 0.5) {
    vec3 painted = albedo;
    float lum = dot(painted, vec3(0.2126, 0.7152, 0.0722));

    // 1. Subtle Cobalt (shadow) / Terracotta (highlight) graphic-novel grade
    float gradeAmt = clamp(uGradeStrength, 0.0, 1.0);
    if (gradeAmt > 0.002) {
      float shadowW = 1.0 - smoothstep(0.06, 0.54, lum);
      float highW = smoothstep(0.42, 0.92, lum);
      vec3 cobaltTarget = painted * mix(vec3(1.0), uCobaltGradeColor * 1.45, 0.55) + uCobaltGradeColor * 0.07;
      vec3 terraTarget = painted * mix(vec3(1.0), uTerracottaGradeColor * 1.18, 0.45) + uTerracottaGradeColor * 0.04;
      painted = mix(painted, cobaltTarget, shadowW * gradeAmt);
      painted = mix(painted, terraTarget, highW * gradeAmt);
    }

    // 2. Subtle atmospheric haze separating distant background (-8) behind midground (-2)
    float hazeWeight = smoothstep(0.18, 1.0, localDepth) * clamp(uDepthHaze, 0.0, 0.75) * 0.55;
    painted = mix(painted, uDepthHazeColor, hazeWeight);

    // 3. 12fps archival paper grain across all layers so bg/mid/hero unify
    vec3 finalPainted = applyArchivalPaperGrain(painted, lum, uGrain, uTimeSec);

    gl_FragColor = vec4(clamp(finalPainted, 0.0, 1.0), texColor.a * uOpacity);
    #include <colorspace_fragment>
    return;
  }

  // =========================================================================
  // NORMAL-MAPPED 3D CHIAROSCURO RELIGHTING PATH (when uHasNormalMap == true)
  // =========================================================================
  vec3 N = vec3(0.0, 0.0, 1.0);
  vec3 nRaw = texture2D(uNormalMap, vUv).rgb * 2.0 - 1.0;
  float nLen = length(nRaw);
  if (nLen > 0.001) {
    N = normalize(vec3(nRaw.x, nRaw.y, max(0.12, nRaw.z)));
  }

  vec3 Lkey = normalize(uKeyLightDir);
  vec3 Lrim = normalize(uRimLightDir);
  vec3 V = vec3(0.0, 0.0, 1.0);

  vec2 toLight2D = vUv - uKeyScreenPos;
  float radialKeyFalloff = clamp(1.12 - length(toLight2D) * 0.72, 0.25, 1.15);

  float rawNdl = max(dot(N, Lkey), 0.0);
  float contrastExp = mix(0.85, 1.65, clamp((uContrast - 0.6) * 0.65, 0.0, 1.0));
  float keyFactor = pow(clamp(rawNdl * 0.92 + 0.08, 0.0, 1.0), contrastExp) * radialKeyFalloff;

  float fresnel = pow(1.0 - max(dot(N, V), 0.0), 2.1);
  float rimAlign = max(dot(N, Lrim), 0.0);
  float rimFactor = fresnel * (0.35 + 0.65 * rimAlign) * uRimIntensity * 0.62;

  float depthAtten = mix(1.0, 0.82, localDepth);

  vec3 shadowBase = mix(uAmbientColor, uShadowTint, 0.72);
  vec3 ambientTerm = shadowBase * clamp(uAmbientIntensity * 0.46, 0.14, 0.88);
  vec3 keyTerm = uKeyLightColor * (keyFactor * clamp(uKeyIntensity * 0.68, 0.14, 2.2));
  vec3 rimTerm = uRimLightColor * rimFactor;

  vec3 litColor = albedo * (ambientTerm + keyTerm) * depthAtten + albedo * rimTerm;

  if (uLightWrapStrength > 0.004) {
    float alphaFringe = clamp(1.0 - smoothstep(0.15, 0.95, texColor.a), 0.0, 1.0);
    float wrapMask = clamp(max(alphaFringe * 0.85, fresnel * 0.65), 0.0, 1.0);
    vec3 wrapColor = mix(uKeyLightColor, uRimLightColor, 0.45);
    litColor += wrapColor * wrapMask * radialKeyFalloff * uLightWrapStrength * 0.24;
  }

  float lum = dot(litColor, vec3(0.2126, 0.7152, 0.0722));
  float shadowMask = clamp(1.0 - smoothstep(0.02, 0.36, lum), 0.0, 1.0);
  litColor = mix(litColor, litColor + uShadowTint * 0.16, shadowMask * clamp(uShadowTintStrength, 0.0, 1.0));

  if (uHalationStrength > 0.004) {
    float hiMask = smoothstep(0.58, 1.15, lum);
    litColor += uHalationColor * hiMask * uHalationStrength * 0.28;
  }

  float fogMix = clamp(localDepth * max(uDepthFogStrength, uDepthHaze * 0.55), 0.0, 0.55);
  vec3 fogTarget = mix(uDepthFogColor, uShadowTint, 0.55);
  vec3 graded = mix(litColor, fogTarget, fogMix);

  vec3 finalRgb = applySCurveContrast(graded, uContrast);
  finalRgb = applyArchivalPaperGrain(finalRgb, lum, uGrain, uTimeSec);

  gl_FragColor = vec4(finalRgb, texColor.a * uOpacity);

  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export interface CreateRelitLayerMaterialOptions {
  role: FlowLayerRole;
  layerDepthNorm: number;
  fallbacks: RelitFallbackTextures;
}

export function createRelitLayerMaterial(
  options: CreateRelitLayerMaterialOptions
): THREE.ShaderMaterial {
  const { role, layerDepthNorm, fallbacks } = options;
  const defaults = DEFAULT_RELIT_LOOK_CONFIG;

  const uniforms: RelitLayerUniforms = {
    uColorMap: { value: fallbacks.color },
    uNormalMap: { value: fallbacks.normal },
    uDepthMap: { value: fallbacks.depth },
    uHasColorMap: { value: 0.0 },
    uHasNormalMap: { value: 0.0 },
    uHasDepthMap: { value: 0.0 },

    uGradeStrength: { value: defaults.gradeStrength },
    uCobaltGradeColor: { value: new THREE.Color(defaults.cobaltGradeColor) },
    uTerracottaGradeColor: { value: new THREE.Color(defaults.terracottaGradeColor) },
    uGrain: { value: defaults.paperGrain },
    uDepthHaze: { value: defaults.depthHaze },
    uDepthHazeColor: { value: new THREE.Color(defaults.depthHazeColor) },

    uKeyLightDir: { value: new THREE.Vector3(-0.45, 0.52, 0.72).normalize() },
    uKeyLightColor: { value: new THREE.Color(defaults.keyLightColor) },
    uKeyIntensity: { value: defaults.keyLightIntensity },
    uShadowTint: { value: new THREE.Color(defaults.shadowTint) },
    uShadowTintStrength: { value: defaults.shadowTintStrength },
    uRimLightDir: { value: new THREE.Vector3(0.58, 0.36, 0.73).normalize() },
    uRimLightColor: { value: new THREE.Color(defaults.rimColor) },
    uRimIntensity: { value: defaults.rimIntensity },
    uAmbientColor: { value: new THREE.Color(defaults.ambientColor) },
    uAmbientIntensity: { value: defaults.ambientIntensity },
    uHalationStrength: { value: defaults.halationStrength },
    uHalationColor: { value: new THREE.Color(defaults.halationColor) },
    uLightWrapStrength: { value: defaults.lightWrapStrength },
    uContrast: { value: defaults.contrast },
    uKeyScreenPos: { value: new THREE.Vector2(0.26, 0.82) },
    uTimeSec: { value: 0.0 },
    uDepthFogColor: { value: new THREE.Color(defaults.fogColor) },
    uDepthFogStrength: { value: defaults.fogStrength },
    uLayerDepthNorm: { value: THREE.MathUtils.clamp(layerDepthNorm, 0, 1) },
    uOpacity: { value: 1.0 },
  };

  return new THREE.ShaderMaterial({
    uniforms,
    vertexShader: RELIT_VERTEX_SHADER,
    fragmentShader: RELIT_FRAGMENT_SHADER,
    transparent: true,
    side: THREE.DoubleSide,
    depthTest: true,
    depthWrite: role === 'background',
    toneMapped: true,
  });
}
