import * as THREE from 'three';
import type { FlowLayerRole } from '../../api/flowPackClient';
import { DEFAULT_SAHARA_CONFIG } from './moodPresets';

export interface SaharaLayerUniforms {
  [uniform: string]: THREE.IUniform<unknown>;
  uColorMap: THREE.IUniform<THREE.Texture>;
  uHasColorMap: THREE.IUniform<number>;

  // 3-stop Nànnuflày duotone grading
  uShadowColor: THREE.IUniform<THREE.Color>;
  uMidColor: THREE.IUniform<THREE.Color>;
  uHighlightColor: THREE.IUniform<THREE.Color>;
  uHorizonHazeColor: THREE.IUniform<THREE.Color>;
  uDuotoneStrength: THREE.IUniform<number>;
  uLayerDepthNorm: THREE.IUniform<number>;
  uIsCutoutLayer: THREE.IUniform<number>;

  // Localized Campfire / Moon Glow Pool bounce onto nearby cutouts
  uGlowPoolEnabled: THREE.IUniform<number>;
  uGlowPoolWorldPos: THREE.IUniform<THREE.Vector2>;
  uGlowPoolColor: THREE.IUniform<THREE.Color>;
  uGlowPoolRadius: THREE.IUniform<number>;
  uGlowPoolIntensity: THREE.IUniform<number>;
  uCutoutTintStrength: THREE.IUniform<number>;

  // Deterministic 35mm fine film grain & cadence
  uFilmGrain: THREE.IUniform<number>;
  uTimeSec: THREE.IUniform<number>;
  uGrainFps: THREE.IUniform<number>;
  uOpacity: THREE.IUniform<number>;
  uAlphaTest: THREE.IUniform<number>;

  // Interactive pointer-velocity-driven Saharan dust-mote drifting (background flow layer)
  uPointerUv: THREE.IUniform<THREE.Vector2>;
  uPointerVelocity: THREE.IUniform<THREE.Vector2>;
  uPointerDriftAccum: THREE.IUniform<THREE.Vector2>;
  uDustMotesOpacity: THREE.IUniform<number>;
}

export interface SaharaFallbackTexture {
  color: THREE.DataTexture;
  dispose: () => void;
}

export function createSaharaFallbackTexture(): SaharaFallbackTexture {
  const data = new Uint8Array([11, 18, 38, 255]);
  const color = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
  color.colorSpace = THREE.SRGBColorSpace;
  color.minFilter = THREE.LinearFilter;
  color.magFilter = THREE.LinearFilter;
  color.generateMipmaps = false;
  color.needsUpdate = true;
  return {
    color,
    dispose: () => color.dispose(),
  };
}

const SAHARA_VERTEX_SHADER = /* glsl */ `
varying vec2 vUv;
varying vec3 vWorldPos;

void main() {
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const SAHARA_FRAGMENT_SHADER = /* glsl */ `
precision highp float;

uniform sampler2D uColorMap;
uniform float uHasColorMap;

uniform vec3 uShadowColor;
uniform vec3 uMidColor;
uniform vec3 uHighlightColor;
uniform vec3 uHorizonHazeColor;
uniform float uDuotoneStrength;
uniform float uLayerDepthNorm;
uniform float uIsCutoutLayer;

uniform float uGlowPoolEnabled;
uniform vec2 uGlowPoolWorldPos;
uniform vec3 uGlowPoolColor;
uniform float uGlowPoolRadius;
uniform float uGlowPoolIntensity;
uniform float uCutoutTintStrength;

uniform float uFilmGrain;
uniform float uTimeSec;
uniform float uGrainFps;
uniform float uOpacity;
uniform float uAlphaTest;

uniform vec2 uPointerUv;
uniform vec2 uPointerVelocity;
uniform vec2 uPointerDriftAccum;
uniform float uDustMotesOpacity;

varying vec2 vUv;
varying vec3 vWorldPos;

float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

// Responsive Saharan dust-mote particle layer directly inside the background flow shader.
// Combines ambient desert wind, cumulative pointer drift momentum, and velocity-sheared cursor wake.
float sampleBackgroundDustLayer(
  vec2 uv,
  float scale,
  float timeSec,
  vec2 driftAccum,
  vec2 pointerUv,
  vec2 pointerVel,
  float speedMag,
  float layerSeed
) {
  // Localized radial wake near the pointer that nudges dust motes in the direction of pointer motion
  vec2 toCursor = uv - pointerUv;
  float wakeFalloff = exp(-dot(toCursor, toCursor) * 9.5);
  vec2 swirlDir = vec2(-pointerVel.y, pointerVel.x) * 0.045;
  vec2 wakeOffset = (pointerVel * 0.085 + swirlDir * sin(timeSec * 2.2 + layerSeed)) * wakeFalloff;

  // Advect grid coordinates smoothly with ambient Saharan breeze + accumulated pointer velocity drift
  vec2 ambientDrift = vec2(timeSec * (0.018 + layerSeed * 0.009), timeSec * (0.007 + layerSeed * 0.004));
  vec2 advUv = uv * scale - ambientDrift * scale - driftAccum * (scale * (0.14 + layerSeed * 0.08)) - wakeOffset * scale;

  vec2 cellId = floor(advUv);
  vec2 cellUv = fract(advUv) - 0.5;

  float rnd = hash21(cellId + vec2(layerSeed * 19.3, layerSeed * 7.1));
  // Sparse organic density so the night sky stays atmospheric and uncluttered
  if (rnd < 0.62) return 0.0;

  float rndX = hash21(cellId + vec2(3.7, 11.2 + layerSeed));
  float rndY = hash21(cellId + vec2(17.9, 5.4 + layerSeed));
  vec2 jitter = vec2(
    (rndX - 0.5) * 0.62 + sin(timeSec * (0.8 + rnd * 1.4) + rndX * 6.2831) * 0.08,
    (rndY - 0.5) * 0.62 + cos(timeSec * (0.65 + rndY * 1.1) + rndY * 6.2831) * 0.07
  );

  vec2 d = cellUv - jitter;

  // Stretch motes slightly along the active pointer velocity vector for tactile wind-gust response
  float streakBoost = clamp(speedMag * (0.45 + wakeFalloff * 1.35), 0.0, 1.4);
  if (streakBoost > 0.015) {
    vec2 vDir = normalize(pointerVel + vec2(1e-5, 0.0));
    float along = dot(d, vDir);
    vec2 perp = d - vDir * along;
    d = perp + vDir * (along / (1.0 + streakBoost * 1.6));
  }

  float r = length(d);
  float moteRadius = mix(0.032, 0.078, fract(rnd * 13.7));
  float core = smoothstep(moteRadius, moteRadius * 0.14, r);
  float shimmer = 0.45 + 0.55 * sin(timeSec * (1.3 + rnd * 2.1) + rnd * 31.4);
  float wakeLift = 1.0 + wakeFalloff * clamp(speedMag * 0.85, 0.0, 1.1);

  return core * shimmer * wakeLift;
}

// Fine 35mm film grain locked to deterministic stepped cadence (12fps or 24fps)
vec3 apply35mmFilmGrain(vec3 col, float lum, float grainAmt, float timeSec, float fps) {
  if (grainAmt <= 0.001) {
    return col;
  }
  float tStep = floor(timeSec * max(1.0, fps));
  vec2 px = floor(gl_FragCoord.xy);
  float h1 = fract(sin(dot(px + vec2(tStep * 17.31, tStep * 9.17), vec2(12.9898, 78.233))) * 43758.5453);
  float h2 = fract(sin(dot(px * 0.5 + vec2(tStep * 5.43, 27.91), vec2(39.346, 11.135))) * 24634.6345);
  float grain = ((h1 * 0.7 + h2 * 0.3) - 0.5) * 2.0;
  // Finer response in shadows/midtones, slightly softer in clipped highlights like real 35mm emulsion
  float filmCurve = 0.6 + 0.4 * (1.0 - smoothstep(0.55, 1.0, lum));
  return max(col + vec3(grain) * grainAmt * 0.34 * filmCurve, vec3(0.0));
}

void main() {
  if (uHasColorMap < 0.5) {
    discard;
  }

  vec4 texColor = texture2D(uColorMap, vUv);
  if (texColor.a < uAlphaTest) {
    discard;
  }

  vec3 baseRgb = texColor.rgb;
  float lum = clamp(dot(baseRgb, vec3(0.2126, 0.7152, 0.0722)), 0.0, 1.0);

  // 1. Nànnuflày 3-stop Duotone Palette Remap (Shadow -> Mid -> Highlight)
  // Smooth graphic S-shaped luminance curve preserves crisp silhouettes & hand-drawn ink contrast
  float shapedLum = smoothstep(0.04, 0.96, lum);
  vec3 lowBand = mix(uShadowColor, uMidColor, smoothstep(0.0, 0.54, shapedLum));
  vec3 duotoneRgb = mix(lowBand, uHighlightColor, smoothstep(0.46, 1.0, shapedLum));

  // Cutout layers (midground/hero) lean slightly deeper into silhouette shadows for vast desert contrast
  vec3 silhouetteTuned = mix(
    duotoneRgb,
    mix(uShadowColor * 0.88, duotoneRgb, smoothstep(0.06, 0.72, shapedLum)),
    uIsCutoutLayer * 0.38
  );

  vec3 graded = mix(baseRgb, silhouetteTuned, clamp(uDuotoneStrength, 0.0, 1.0));

  // 2. Z-distance atmospheric aerial-perspective haze on far background (z=-14) & midground (z=-5)
  // Hero (z=0) and Foreground (z=+1.5) have uLayerDepthNorm = 0.0 so they stay crisp and un-hazed.
  float depthHazeWeight = smoothstep(0.05, 1.0, uLayerDepthNorm);
  float horizonVeil = mix(0.42, 1.0, 1.0 - smoothstep(0.15, 0.88, vUv.y));
  float hazeFactor = depthHazeWeight * horizonVeil * 0.36;
  graded = mix(graded, uHorizonHazeColor, hazeFactor * clamp(uDuotoneStrength, 0.35, 1.0));

  // 2b. Interactive pointer-velocity-driven dust-mote drifting on the background flow layer
  if (uIsCutoutLayer < 0.5 && uDustMotesOpacity > 0.005) {
    float speedMag = length(uPointerVelocity);
    float farMotes = sampleBackgroundDustLayer(
      vUv,
      14.0,
      uTimeSec,
      uPointerDriftAccum,
      uPointerUv,
      uPointerVelocity,
      speedMag,
      1.0
    );
    float nearMotes = sampleBackgroundDustLayer(
      vUv,
      9.0,
      uTimeSec,
      uPointerDriftAccum * 1.45,
      uPointerUv,
      uPointerVelocity,
      speedMag,
      2.3
    );
    float dustMask = clamp(farMotes * 0.52 + nearMotes * 0.76, 0.0, 1.0);
    vec3 dustTint = mix(uHighlightColor, uGlowPoolColor, uGlowPoolEnabled * 0.65);
    dustTint = mix(dustTint, vec3(1.0, 0.98, 0.95), 0.28);
    graded += dustTint * dustMask * uDustMotesOpacity * (0.42 + min(0.32, speedMag * 0.25));
  }

  // 3. Localized Campfire / Moon Glow Pool bounce tint cast onto nearby cutouts
  if (uGlowPoolEnabled > 0.5 && uGlowPoolIntensity > 0.005 && uCutoutTintStrength > 0.005) {
    float slowBreath = 0.5 + 0.5 * sin(uTimeSec * 1.85);
    float midPulse = 0.5 + 0.5 * sin(uTimeSec * 4.35 + 0.85 * sin(uTimeSec * 1.25));
    float microFlicker = 0.5 + 0.5 * sin(uTimeSec * 8.9 + 1.35 * cos(uTimeSec * 3.1));
    float pulseNorm = slowBreath * 0.48 + midPulse * 0.34 + microFlicker * 0.18;

    float radiusWorld = max(0.45, uGlowPoolRadius * 2.4 * (1.0 + (pulseNorm - 0.5) * 0.08));
    float dist = length(vWorldPos.xy - uGlowPoolWorldPos);
    float falloff = exp(-pow(dist / radiusWorld, 1.75));
    // Gentle campfire flickering pulse synced with the glow pool shader
    float breath = mix(0.88, 1.11, pulseNorm);
    float layerBounce = mix(0.22, 1.0, uIsCutoutLayer);
    // Edge alpha rim wrap catches campfire glow cleanly along cutout silhouettes
    float edgeWrap = clamp(1.0 - smoothstep(0.18, 0.96, texColor.a), 0.0, 1.0);
    float bounceStrength = falloff * breath * uGlowPoolIntensity * uCutoutTintStrength * layerBounce;

    // Warm/cyan localized bounce lifts shadowed surfaces near the campfire without clipping
    vec3 lifted = graded + uGlowPoolColor * (0.28 + 0.52 * edgeWrap) * bounceStrength * (0.45 + 0.55 * (1.0 - lum));
    graded = mix(graded, min(lifted, vec3(1.18)), clamp(bounceStrength, 0.0, 0.88));
  }

  // 4. Unified fine 35mm film grain
  float finalLum = dot(graded, vec3(0.2126, 0.7152, 0.0722));
  vec3 finalRgb = apply35mmFilmGrain(graded, finalLum, uFilmGrain, uTimeSec, uGrainFps);

  gl_FragColor = vec4(clamp(finalRgb, 0.0, 1.0), texColor.a * uOpacity);
  #include <colorspace_fragment>
}
`;

export interface CreateSaharaLayerMaterialOptions {
  role: FlowLayerRole;
  layerDepthNorm: number;
  fallback: SaharaFallbackTexture;
}

export function createSaharaLayerMaterial(
  options: CreateSaharaLayerMaterialOptions
): THREE.ShaderMaterial {
  const { role, layerDepthNorm, fallback } = options;
  const d = DEFAULT_SAHARA_CONFIG;
  const isCutout = role === 'hero_cutout' || role === 'midground' || role === 'foreground' ? 1.0 : 0.0;

  const uniforms: SaharaLayerUniforms = {
    uColorMap: { value: fallback.color },
    uHasColorMap: { value: 0.0 },

    uShadowColor: { value: new THREE.Color(d.shadowColor) },
    uMidColor: { value: new THREE.Color(d.midColor) },
    uHighlightColor: { value: new THREE.Color(d.highlightColor) },
    uHorizonHazeColor: { value: new THREE.Color(d.horizonHazeColor) },
    uDuotoneStrength: { value: d.duotoneStrength },
    uLayerDepthNorm: { value: THREE.MathUtils.clamp(layerDepthNorm, 0, 1) },
    uIsCutoutLayer: { value: isCutout },

    uGlowPoolEnabled: { value: d.glowPoolEnabled ? 1.0 : 0.0 },
    uGlowPoolWorldPos: { value: new THREE.Vector2(d.glowPoolX * 2.6, d.glowPoolY * 1.9) },
    uGlowPoolColor: { value: new THREE.Color(d.glowPoolColor) },
    uGlowPoolRadius: { value: d.glowPoolRadius },
    uGlowPoolIntensity: { value: d.glowPoolIntensity },
    uCutoutTintStrength: { value: d.cutoutTintStrength },

    uFilmGrain: { value: d.filmGrain },
    uTimeSec: { value: 0.0 },
    uGrainFps: { value: d.motionCadence === '12fps' ? 12.0 : 24.0 },
    uOpacity: { value: 1.0 },
    uAlphaTest: { value: role === 'hero_cutout' ? 0.05 : 0.015 },

    uPointerUv: { value: new THREE.Vector2(0.5, 0.5) },
    uPointerVelocity: { value: new THREE.Vector2(0.0, 0.0) },
    uPointerDriftAccum: { value: new THREE.Vector2(0.0, 0.0) },
    uDustMotesOpacity: { value: d.dustMotesOpacity },
  };

  const isHeroCutout = role === 'hero_cutout';

  return new THREE.ShaderMaterial({
    uniforms,
    vertexShader: SAHARA_VERTEX_SHADER,
    fragmentShader: SAHARA_FRAGMENT_SHADER,
    transparent: true,
    alphaTest: isHeroCutout ? 0.05 : 0,
    side: THREE.DoubleSide,
    depthTest: true,
    depthWrite: role === 'background' || isHeroCutout,
    toneMapped: false,
  });
}
