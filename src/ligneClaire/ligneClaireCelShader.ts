import * as THREE from 'three';

export interface LigneClaireLookDevConfig {
  /** Warm amber/terracotta directional sun key color. */
  keyColor: string;
  /** Intensity of the sunlit band. */
  keyIntensity: number;
  /** Cool indigo/slate tint applied inside the shadow band. */
  shadowTint: string;
  /** Strength of cool shadow tinting [0..1]. */
  shadowStrength: number;
  /** Hard NdotL shadow cutoff threshold [-0.3..0.6]. */
  shadowCutoff: number;
  /** Crispness / transition width of the cel band cutoff. */
  cutoffSoftness: number;
  /** Procedural gouache brushstroke & paper grain intensity [0..0.35]. */
  gouacheNoiseStrength: number;
  /** Warm golden rim halation intensity [0..2.0]. */
  rimIntensity: number;
  /** Depth+Normal Sobel ink outline thickness [0.5..2.5]. */
  inkThickness: number;
  /** Subtle hand-inked line wobble amplitude [0..2.0]. */
  inkWobble: number;
  /** Ink line opacity [0..1]. */
  inkOpacity: number;
  /** UnrealBloomPass brightness threshold (default 0.85). */
  bloomThreshold: number;
  /** UnrealBloomPass strength [0..1.5]. */
  bloomStrength: number;
  /** UnrealBloomPass radius [0..1.2]. */
  bloomRadius: number;
  /** Additive volumetric light shafts opacity/intensity [0..1.6]. */
  lightShaftIntensity: number;
  /** Subtle film-dust & archival paper overlay strength [0..1]. */
  filmDustIntensity: number;
  /** Velocity-based 24fps camera motion blur shutter strength [0..1.5]. */
  motionBlurStrength: number;
  /** Debug buffer inspection mode. */
  debugMode: 'final' | 'cel_only' | 'sobel_ink' | 'normals' | 'depth' | 'velocity';
}

export const DEFAULT_LIGNE_CLAIRE_CONFIG: LigneClaireLookDevConfig = {
  keyColor: '#ffb56b',
  keyIntensity: 1.18,
  shadowTint: '#253352',
  shadowStrength: 0.72,
  shadowCutoff: 0.14,
  cutoffSoftness: 0.032,
  gouacheNoiseStrength: 0.14,
  rimIntensity: 0.92,
  inkThickness: 1.15,
  inkWobble: 0.85,
  inkOpacity: 0.88,
  bloomThreshold: 0.85,
  bloomStrength: 0.42,
  bloomRadius: 0.55,
  lightShaftIntensity: 1.0,
  filmDustIntensity: 0.45,
  motionBlurStrength: 0.6,
  debugMode: 'final',
};

export interface LigneClaireCelMaterialOptions {
  baseColor: number;
  gouacheMap?: THREE.Texture | null;
  uvScale?: [number, number];
  /** Per-material warm rim boost (e.g. >1.2 on brass astrolabe to trigger >0.85 bloom halation). */
  rimBoost?: number;
  /** Optional HDR emissive color/intensity for sunlit window portal or candle flame. */
  emissiveColor?: number;
  emissiveIntensity?: number;
  /** Slight shadow darkening offset for deep architectural interiors. */
  shadowBias?: number;
  /** Multiply albedo by geometry `color` attribute (for Blender Color_ID vertex-painted GLBs). */
  useVertexColors?: boolean;
  side?: THREE.Side;
}

const CEL_VERT = /* glsl */ `
#include <common>
#include <shadowmap_pars_vertex>

varying vec2 vUv;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying vec3 vViewPos;
#ifdef USE_COLOR
  varying vec3 vVertexColor;
#endif

void main() {
  vUv = uv;
  #ifdef USE_COLOR
    vVertexColor = color.rgb;
  #endif

  vec3 objectNormal = vec3( normal );
  vec3 transformedNormal = normalMatrix * objectNormal;
  vec3 transformed = vec3( position );

  vec4 worldPosition = modelMatrix * vec4( transformed, 1.0 );
  vWorldPos = worldPosition.xyz;
  vWorldNormal = normalize( mat3( modelMatrix ) * objectNormal );

  vec4 mvPosition = viewMatrix * worldPosition;
  vViewPos = -mvPosition.xyz;
  gl_Position = projectionMatrix * mvPosition;

  #include <shadowmap_vertex>
}
`;

const CEL_FRAG = /* glsl */ `
#include <common>
#include <packing>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>

uniform vec3 uBaseColor;
uniform sampler2D uGouacheMap;
uniform float uUseMap;
uniform vec2 uUvScale;

uniform vec3 uKeyDir;
uniform vec3 uKeyColor;
uniform float uKeyIntensity;
uniform vec3 uShadowTint;
uniform float uShadowStrength;
uniform float uShadowCutoff;
uniform float uCutoffSoftness;
uniform float uGouacheNoiseStrength;

uniform vec3 uRimColor;
uniform float uRimIntensity;
uniform float uRimBoost;
uniform vec3 uEmissiveColor;
uniform float uEmissiveIntensity;
uniform float uShadowBias;

varying vec2 vUv;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying vec3 vViewPos;
#ifdef USE_COLOR
  varying vec3 vVertexColor;
#endif

// Deterministic procedural gouache brushstroke + cold-press paper noise
float hash21( vec2 p ) {
  p = fract( p * vec2( 234.34, 435.345 ) );
  p += dot( p, p + 34.23 );
  return fract( p.x * p.y );
}

float valueNoise2D( vec2 p ) {
  vec2 i = floor( p );
  vec2 f = fract( p );
  vec2 u = f * f * ( 3.0 - 2.0 * f );
  float a = hash21( i );
  float b = hash21( i + vec2( 1.0, 0.0 ) );
  float c = hash21( i + vec2( 0.0, 1.0 ) );
  float d = hash21( i + vec2( 1.0, 1.0 ) );
  return mix( mix( a, b, u.x ), mix( c, d, u.x ), u.y );
}

float gouacheFbm( vec2 p ) {
  // Anisotropic brushstroke stretch + fine paper tooth
  float broad = valueNoise2D( p * vec2( 1.6, 4.2 ) );
  float mid   = valueNoise2D( p * vec2( 4.8, 9.6 ) + vec2( 7.3, 2.1 ) );
  float tooth = valueNoise2D( p * 26.0 );
  return broad * 0.52 + mid * 0.30 + tooth * 0.18;
}

float computeDirectionalShadowFactor() {
  float shadow = 1.0;
  #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
    DirectionalLightShadow dirShadow = directionalLightShadows[ 0 ];
    shadow = getShadow(
      directionalShadowMap[ 0 ],
      dirShadow.shadowMapSize,
      dirShadow.shadowIntensity,
      dirShadow.shadowBias,
      dirShadow.shadowRadius,
      vDirectionalShadowCoord[ 0 ]
    );
  #endif
  return shadow;
}

void main() {
  vec3 N = normalize( vWorldNormal );
  if ( !gl_FrontFacing ) {
    N = -N;
  }
  vec3 L = normalize( uKeyDir );
  vec3 V = normalize( cameraPosition - vWorldPos );

  // World-triplanar + UV procedural gouache brush pigment variation
  vec2 triCoord = ( vWorldPos.xz + vWorldPos.xy * 0.65 + vWorldPos.zy * 0.45 ) * 0.85;
  float brushNoise = gouacheFbm( triCoord ) - 0.5;
  float paperGrain = valueNoise2D( vWorldPos.xy * 18.0 + vWorldPos.zy * 14.0 ) - 0.5;

  // Base pigment multiplied by optional Blender Color_ID vertex color & Canvas2D gouache texture
  vec3 albedo = uBaseColor;
  #ifdef USE_COLOR
    albedo *= vVertexColor;
  #endif
  if ( uUseMap > 0.5 ) {
    vec3 texPigment = texture2D( uGouacheMap, vUv * uUvScale ).rgb;
    albedo *= mix( vec3( 1.0 ), texPigment, 0.82 );
  }
  // Subtle painterly pigment dry-brush modulation
  albedo *= ( 1.0 + brushNoise * uGouacheNoiseStrength * 1.15 + paperGrain * uGouacheNoiseStrength * 0.45 );

  // 2-Band Warm/Cool Cel Lighting with Real 3D Shadow Map Cutoff
  float ndotl = dot( N, L );
  float shadowMapVis = computeDirectionalShadowFactor();
  // Harden real cast shadows so window mullion shafts read like crisp Franco-Belgian cel art
  float crispCastShadow = smoothstep( 0.32, 0.62, shadowMapVis );

  // Slightly break terminator with gouache brush texture so shadow edges feel hand-painted
  float litSignal = ( ndotl + brushNoise * uGouacheNoiseStrength * 0.22 + uShadowBias );
  float celBand = smoothstep(
    uShadowCutoff - uCutoffSoftness,
    uShadowCutoff + uCutoffSoftness,
    litSignal
  ) * crispCastShadow;

  // Warm sunlit amber/terracotta key band vs cool indigo/slate shadow band
  vec3 warmLitColor = albedo * mix( vec3( 1.0 ), uKeyColor * 1.16, 0.68 ) * uKeyIntensity;
  // Subtle warm bounce inside the lit band so shadows never look flat
  vec3 coolShadowBase = albedo * mix( vec3( 1.0 ), uShadowTint * 1.45, uShadowStrength );
  // Cool sky/floor ambient lift based on normal Y so shaded faces keep clear readable planes
  float skyLift = mix( 0.82, 1.08, N.y * 0.5 + 0.5 );
  vec3 coolShadowColor = mix( coolShadowBase * skyLift, uShadowTint * 0.72, uShadowStrength * 0.28 );

  vec3 celColor = mix( coolShadowColor, warmLitColor, celBand );

  // Crisp golden sunlit rim halation (pushes sunlit grazing edges > 0.85 for UnrealBloomPass)
  float fresnel = pow( 1.0 - max( dot( N, V ), 0.0 ), 3.2 );
  float sunGrazing = smoothstep( -0.15, 0.55, ndotl ) * crispCastShadow;
  float rimStep = smoothstep( 0.38, 0.56, fresnel ) * sunGrazing;
  vec3 rimGlow = uRimColor * rimStep * uRimIntensity * uRimBoost;

  vec3 finalRgb = celColor + rimGlow + uEmissiveColor * uEmissiveIntensity;

  gl_FragColor = vec4( max( finalRgb, vec3( 0.0 ) ), 1.0 );
}
`;

const DUMMY_TEX = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
DUMMY_TEX.needsUpdate = true;

/**
 * Creates a custom 2-Band Warm/Cool Ligne Claire Cel `ShaderMaterial` with:
 * - Warm amber/terracotta sun key band
 * - Cool indigo/slate shadow tint band
 * - Hard shadow cutoff integrated with Three.js real directional shadow maps
 * - Procedural gouache brushstroke & cold-press paper noise
 * - Golden sunlit rim halation (>0.85 HDR for UnrealBloomPass)
 */
export function createLigneClaireCelMaterial(
  opts: LigneClaireCelMaterialOptions,
  config: LigneClaireLookDevConfig = DEFAULT_LIGNE_CLAIRE_CONFIG,
  sunDirection = new THREE.Vector3(-0.72, 0.54, -0.43).normalize()
): THREE.ShaderMaterial {
  const customUniforms = {
    uBaseColor: { value: new THREE.Color(opts.baseColor) },
    uGouacheMap: { value: opts.gouacheMap ?? DUMMY_TEX },
    uUseMap: { value: opts.gouacheMap ? 1.0 : 0.0 },
    uUvScale: { value: new THREE.Vector2(opts.uvScale?.[0] ?? 1, opts.uvScale?.[1] ?? 1) },

    uKeyDir: { value: sunDirection.clone().normalize() },
    uKeyColor: { value: new THREE.Color(config.keyColor) },
    uKeyIntensity: { value: config.keyIntensity },
    uShadowTint: { value: new THREE.Color(config.shadowTint) },
    uShadowStrength: { value: config.shadowStrength },
    uShadowCutoff: { value: config.shadowCutoff },
    uCutoffSoftness: { value: config.cutoffSoftness },
    uGouacheNoiseStrength: { value: config.gouacheNoiseStrength },

    uRimColor: { value: new THREE.Color(0xffd280) },
    uRimIntensity: { value: config.rimIntensity },
    uRimBoost: { value: opts.rimBoost ?? 0.55 },
    uEmissiveColor: { value: new THREE.Color(opts.emissiveColor ?? 0x000000) },
    uEmissiveIntensity: { value: opts.emissiveIntensity ?? 0.0 },
    uShadowBias: { value: opts.shadowBias ?? 0.0 },
  };

  const mergedUniforms = THREE.UniformsUtils.merge([
    THREE.UniformsLib.lights,
    customUniforms,
  ]);

  // Preserve texture references after UniformsUtils.merge
  mergedUniforms.uGouacheMap.value = opts.gouacheMap ?? DUMMY_TEX;

  const mat = new THREE.ShaderMaterial({
    uniforms: mergedUniforms,
    vertexShader: CEL_VERT,
    fragmentShader: CEL_FRAG,
    lights: true,
    vertexColors: Boolean(opts.useVertexColors),
    side: opts.side ?? THREE.FrontSide,
    toneMapped: false, // Tone-mapping handled cleanly by OutputPass after UnrealBloomPass
  });

  mat.userData.isLigneClaireCel = true;
  return mat;
}

/** Updates all live Look-Dev uniforms across an array of Ligne Claire Cel ShaderMaterials. */
export function syncLigneClaireCelUniforms(
  materials: THREE.ShaderMaterial[],
  config: LigneClaireLookDevConfig,
  sunDirection: THREE.Vector3
): void {
  const keyCol = new THREE.Color(config.keyColor);
  const shadowCol = new THREE.Color(config.shadowTint);

  for (const mat of materials) {
    const u = mat.uniforms;
    if (!u || !u.uKeyColor) continue;
    u.uKeyDir.value.copy(sunDirection).normalize();
    u.uKeyColor.value.copy(keyCol);
    u.uKeyIntensity.value = config.keyIntensity;
    u.uShadowTint.value.copy(shadowCol);
    u.uShadowStrength.value = config.shadowStrength;
    u.uShadowCutoff.value = config.shadowCutoff;
    u.uCutoffSoftness.value = config.cutoffSoftness;
    u.uGouacheNoiseStrength.value = config.gouacheNoiseStrength;
    u.uRimIntensity.value = config.rimIntensity;
  }
}
