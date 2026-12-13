import * as THREE from 'three';
import { DEFAULT_RELIT_LOOK_CONFIG, type RelitLookDevConfig } from './lookDevConfig';

export interface LightShaftsUniforms {
  [uniform: string]: THREE.IUniform<unknown>;
  uLightColor: THREE.IUniform<THREE.Color>;
  uLightShaftIntensity: THREE.IUniform<number>;
  uShaftAngleRad: THREE.IUniform<number>;
  uMaxBrightness: THREE.IUniform<number>;
  uPlaneAspect: THREE.IUniform<number>;
  uTimeSec: THREE.IUniform<number>;
}

export interface LightShaftsPlaneHandle {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  uniforms: LightShaftsUniforms;
  setPlacement: (zDepth: number, width: number, height: number, renderOrder: number) => void;
  update: (look: RelitLookDevConfig, timeSec: number) => void;
  dispose: () => void;
}

const LIGHT_SHAFTS_VERT = /* glsl */ `
varying vec2 vUv;

void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const LIGHT_SHAFTS_FRAG = /* glsl */ `
precision highp float;

uniform vec3 uLightColor;
uniform float uLightShaftIntensity;
uniform float uShaftAngleRad;
uniform float uMaxBrightness;
uniform float uPlaneAspect;
uniform float uTimeSec;

varying vec2 vUv;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float valueNoise(vec2 st) {
  vec2 i = floor(st);
  vec2 f = fract(st);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(a, b, u.x) + (c - a) * u.y * (1.0 - u.x) + (d - b) * u.x * u.y;
}

void main() {
  float intensity = clamp(uLightShaftIntensity, 0.0, 1.5);
  if (intensity <= 0.004) {
    discard;
  }

  // Fixed cinema key angle (negative = top-left entering down-right; positive = top-right entering down-left)
  // Origin and beam angle remain 100% anchored — zero back-and-forth movement.
  float s = sin(uShaftAngleRad);
  float c = cos(uShaftAngleRad);

  // Isotropic plane coordinates centered at (0, 0), y in [-0.5, 0.5], x scaled by plane aspect
  float aspectScale = clamp(uPlaneAspect, 0.5, 2.5);
  vec2 pos = vec2((vUv.x - 0.5) * aspectScale, vUv.y - 0.5);

  // Fixed window/lantern aperture origin just above top edge along the chosen angle
  vec2 origin = vec2(s * 0.58 * min(aspectScale, 1.35), 0.62 + (1.0 - c) * 0.14);

  // Unit direction along shaft travel (downward & diagonally across frame)
  vec2 beamDir = normalize(vec2(-s, -c));
  vec2 beamPerp = vec2(-beamDir.y, beamDir.x);

  vec2 rel = pos - origin;
  float along = dot(rel, beamDir);
  float perp = dot(rel, beamPerp);

  // Smooth natural beam fan divergence from the anchored aperture
  float spread = 0.24 + max(0.0, along) * 0.44;
  float fanCoord = perp / max(spread, 0.001);

  // Smooth quadratic radial/lateral falloff (hits 0 with zero slope — eliminates any hard cone edges)
  float radialNorm = clamp(abs(fanCoord) / 1.55, 0.0, 1.0);
  float radialFalloff = 1.0 - radialNorm * radialNorm;
  radialFalloff *= radialFalloff;

  // Smooth quadratic distance falloff from source into room
  float distNorm = clamp(along / 1.55, 0.0, 1.0);
  float entryFade = smoothstep(-0.06, 0.18, along);
  float distFalloff = (1.0 - distNorm) * (1.0 - distNorm);

  // Soft plane border fade so full-frame quad edges can never be seen
  float edgeFade =
    smoothstep(0.0, 0.10, vUv.x) *
    smoothstep(1.0, 0.90, vUv.x) *
    smoothstep(0.0, 0.12, vUv.y) *
    smoothstep(1.0, 0.94, vUv.y);

  // Static layered window/lantern shaft lobes (locked strictly to fanCoord — never swung by uTime)
  float shaftA = exp(-pow((fanCoord + 0.52) * 3.0, 2.0)) * 0.85;
  float shaftB = exp(-pow((fanCoord + 0.06) * 2.4, 2.0)) * 1.05;
  float shaftC = exp(-pow((fanCoord - 0.42) * 3.1, 2.0)) * 0.82;
  float shaftD = exp(-pow((fanCoord - 0.84) * 3.6, 2.0)) * 0.45;
  float softFill = exp(-pow(fanCoord * 1.25, 2.0)) * 0.34;
  float shaftProfile = clamp((shaftA + shaftB + shaftC + shaftD) * 0.58 + softFill, 0.0, 1.05);

  // Subtle, slow internal atmospheric dust & convection haze drifting inside the anchored shafts
  float slowDrift = uTimeSec * 0.085;
  float haze1 = valueNoise(vec2(fanCoord * 3.4, along * 4.2 - slowDrift));
  float haze2 = valueNoise(vec2(fanCoord * 6.8 + 2.3, along * 7.6 - slowDrift * 0.62));
  float moteLayer = valueNoise(vec2(fanCoord * 14.0 - uTimeSec * 0.025, along * 14.0 - slowDrift * 0.45));
  float dustShimmer = 0.88 + 0.16 * (haze1 * 0.65 + haze2 * 0.35) + 0.06 * smoothstep(0.72, 0.95, moteLayer);

  float rawStrength =
    shaftProfile *
    radialFalloff *
    distFalloff *
    entryFade *
    edgeFade *
    dustShimmer *
    intensity *
    0.32;

  // Hard ceiling clamp so AdditiveBlending never blows out highlights
  float ceiling = clamp(uMaxBrightness, 0.1, 0.55);
  float clampedStrength = clamp(rawStrength, 0.0, ceiling);
  vec3 finalRgb = min(uLightColor * clampedStrength, vec3(ceiling));

  gl_FragColor = vec4(finalRgb, clampedStrength);
}
`;

/**
 * Full-frame Three.js ShaderMaterial Light Shafts plane mounted between midgroundGroup
 * and foregroundGroup. Anchored to a fixed cinema key angle with smooth quadratic
 * radial/distance falloff, slow internal dust shimmer, AdditiveBlending, depthWrite: false,
 * and clamped peak brightness to prevent highlight blowout.
 */
export function createLightShaftsPlane(): LightShaftsPlaneHandle {
  const defaults = DEFAULT_RELIT_LOOK_CONFIG;
  const geometry = new THREE.PlaneGeometry(1, 1);
  const uniforms: LightShaftsUniforms = {
    uLightColor: { value: new THREE.Color(defaults.keyLightColor) },
    uLightShaftIntensity: { value: defaults.lightShaftIntensity },
    uShaftAngleRad: { value: THREE.MathUtils.degToRad(defaults.lightShaftAngle) },
    uMaxBrightness: { value: defaults.lightShaftMaxBrightness },
    uPlaneAspect: { value: 1.4 },
    uTimeSec: { value: 0.0 },
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: LIGHT_SHAFTS_VERT,
    fragmentShader: LIGHT_SHAFTS_FRAG,
    transparent: true,
    depthTest: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    toneMapped: true,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'relit_chiaroscuro_light_shafts_plane';
  mesh.position.set(0, 0, -0.35);
  mesh.scale.set(10, 6, 1);
  mesh.renderOrder = 25;
  mesh.frustumCulled = false;
  mesh.userData.excludeFromSobel = true;

  const _color = new THREE.Color();

  return {
    mesh,
    material,
    uniforms,

    setPlacement: (zDepth: number, width: number, height: number, renderOrder: number) => {
      const safeW = Math.max(0.5, width);
      const safeH = Math.max(0.5, height);
      mesh.position.set(0, 0, zDepth);
      mesh.scale.set(safeW, safeH, 1);
      mesh.renderOrder = renderOrder;
      uniforms.uPlaneAspect.value = safeW / safeH;
    },

    update: (look: RelitLookDevConfig, timeSec: number) => {
      const evalTime =
        look.motionCadence === '12fps' ? Math.floor(timeSec * 12) / 12 : timeSec;
      const intensity = THREE.MathUtils.clamp(look.lightShaftIntensity, 0, 1.5);
      mesh.visible = intensity > 0.004;
      _color.set(look.keyLightColor);
      uniforms.uLightColor.value.copy(_color);
      uniforms.uLightShaftIntensity.value = intensity;
      uniforms.uShaftAngleRad.value = THREE.MathUtils.degToRad(
        THREE.MathUtils.clamp(look.lightShaftAngle, -75, 75)
      );
      uniforms.uMaxBrightness.value = THREE.MathUtils.clamp(
        look.lightShaftMaxBrightness,
        0.1,
        0.55
      );
      uniforms.uTimeSec.value = evalTime;
    },

    dispose: () => {
      geometry.dispose();
      material.dispose();
    },
  };
}
