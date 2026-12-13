import * as THREE from 'three';
import {
  DEFAULT_LIGNE_CLAIRE_CONFIG,
  type LigneClaireLookDevConfig,
} from './ligneClaireCelShader';

export interface PuppetLayerMaterialBundle {
  colorMaterial: THREE.ShaderMaterial;
  customDepthMaterial: THREE.MeshDepthMaterial;
  normalPassMaterial: THREE.ShaderMaterial;
  dispose(): void;
}

const PUPPET_COLOR_VERT = /* glsl */ `
#include <common>
#include <shadowmap_pars_vertex>

varying vec2 vUv;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying vec3 vWorldTangent;

void main() {
  vUv = uv;

  vec3 objectNormal = vec3( normal );
  vec3 transformedNormal = normalMatrix * objectNormal;
  vec3 transformed = vec3( position );

  vec4 worldPosition = modelMatrix * vec4( transformed, 1.0 );
  vWorldPos = worldPosition.xyz;
  vWorldNormal = normalize( mat3( modelMatrix ) * objectNormal );
  vWorldTangent = normalize( mat3( modelMatrix ) * vec3( 1.0, 0.0, 0.0 ) );

  vec4 mvPosition = viewMatrix * worldPosition;
  gl_Position = projectionMatrix * mvPosition;

  #include <shadowmap_vertex>
}
`;

const PUPPET_COLOR_FRAG = /* glsl */ `
#include <common>
#include <packing>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>

uniform sampler2D uLayerMap;
uniform float uAlphaTest;
uniform float uCurvature;
uniform float uRimBoost;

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

varying vec2 vUv;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
varying vec3 vWorldTangent;

float computePuppetShadowFactor() {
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
  vec4 texel = texture2D( uLayerMap, vUv );
  if ( texel.a < uAlphaTest ) discard;

  // Cylindrical normal rounding across the 2D cutout plane eliminates the flat "sticker" look!
  vec3 baseN = normalize( vWorldNormal );
  if ( !gl_FrontFacing ) baseN = -baseN;
  vec3 baseT = normalize( vWorldTangent );
  float bendX = ( vUv.x - 0.5 ) * 2.0 * uCurvature;
  float bendY = ( vUv.y - 0.5 ) * 0.45 * uCurvature;
  vec3 bitangent = normalize( cross( baseN, baseT ) );
  vec3 N = normalize( baseN + baseT * bendX + bitangent * bendY );

  vec3 L = normalize( uKeyDir );
  vec3 V = normalize( cameraPosition - vWorldPos );

  // Detect bold black SVG ink contours so ink stays crisp charcoal-black instead of washing out
  float luma = dot( texel.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
  float isInkLine = 1.0 - smoothstep( 0.08, 0.20, luma );

  // Real 3D shadow-map reception from the arched window mullions & room geometry
  float shadowVis = smoothstep( 0.28, 0.62, computePuppetShadowFactor() );
  float ndotl = dot( N, L );
  float celBand = smoothstep(
    uShadowCutoff - uCutoffSoftness,
    uShadowCutoff + uCutoffSoftness,
    ndotl + 0.08
  ) * shadowVis;

  // 2-Band Warm Amber/Terracotta Key vs Cool Indigo/Slate Shadow matching the 3D room shader
  vec3 warmLit = texel.rgb * mix( vec3( 1.0 ), uKeyColor * 1.15, 0.58 ) * uKeyIntensity;
  vec3 coolShadow = texel.rgb * mix( vec3( 1.0 ), uShadowTint * 1.48, uShadowStrength * 0.92 );
  vec3 shaded = mix( coolShadow, warmLit, celBand );

  // Alpha-edge silhouette rim detection + grazing Fresnel -> authentic Golden Rim Bloom (> 0.85 HDR!)
  vec2 pxOffset = vec2( 0.012, 0.010 );
  float aLeft  = texture2D( uLayerMap, clamp( vUv + vec2( -pxOffset.x, 0.0 ), vec2( 0.0 ), vec2( 1.0 ) ) ).a;
  float aRight = texture2D( uLayerMap, clamp( vUv + vec2(  pxOffset.x, 0.0 ), vec2( 0.0 ), vec2( 1.0 ) ) ).a;
  float aUp    = texture2D( uLayerMap, clamp( vUv + vec2(  0.0, pxOffset.y ), vec2( 0.0 ), vec2( 1.0 ) ) ).a;

  // Left + top silhouette edge faces the sunlit arched window (-X, +Y)!
  float sunEdgeMask = clamp( ( 1.0 - aLeft ) * 0.95 + ( 1.0 - aUp ) * 0.75 + ( 1.0 - aRight ) * 0.12, 0.0, 1.0 );
  float silhouetteRim = smoothstep( 0.12, 0.55, sunEdgeMask ) * shadowVis;
  float fresnelRim = smoothstep( 0.35, 0.65, pow( 1.0 - max( dot( N, V ), 0.0 ), 2.2 ) ) * shadowVis * 0.5;
  float totalRim = clamp( silhouetteRim + fresnelRim, 0.0, 1.35 );

  vec3 goldenRim = uRimColor * totalRim * uRimIntensity * uRimBoost;

  // Keep SVG black ink lines razor-sharp while letting golden rim halation kiss the outer edge
  vec3 inkPreserve = mix( shaded, texel.rgb * 0.85, isInkLine * 0.75 );
  vec3 finalRgb = inkPreserve + goldenRim * ( 1.0 - isInkLine * 0.35 );

  gl_FragColor = vec4( max( finalRgb, vec3( 0.0 ) ), 1.0 );
}
`;

const PUPPET_NORMAL_VERT = /* glsl */ `
varying vec2 vUv;
varying vec3 vViewNormal;

void main() {
  vUv = uv;
  vViewNormal = normalize( normalMatrix * normal );
  gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}
`;

const PUPPET_NORMAL_FRAG = /* glsl */ `
precision highp float;

uniform sampler2D uLayerMap;
uniform float uAlphaTest;
uniform float uCurvature;

varying vec2 vUv;
varying vec3 vViewNormal;

void main() {
  float alpha = texture2D( uLayerMap, vUv ).a;
  if ( alpha < uAlphaTest ) discard;

  vec3 n = normalize( vViewNormal );
  if ( !gl_FrontFacing ) n = -n;
  n = normalize( n + vec3( ( vUv.x - 0.5 ) * uCurvature * 0.55, 0.0, 0.0 ) );
  gl_FragColor = vec4( n * 0.5 + 0.5, 1.0 );
}
`;

/**
 * Builds the complete alpha-tested 2D puppet plane material bundle:
 *  1. `colorMaterial`: 2-band warm/cool cel shading + real 3D shadow reception + cylindrical normal volume + golden rim bloom.
 *  2. `customDepthMaterial`: alpha-tested `MeshDepthMaterial` so directional lights cast the EXACT inked puppet silhouette shadow!
 *  3. `normalPassMaterial`: alpha-tested normal-pass override so Depth+Normal Sobel & Velocity Motion Blur see the exact cutout silhouette (never a rectangular sticker quad!).
 */
export function createPuppetLayerMaterialBundle(
  texture: THREE.Texture,
  opts: {
    curvature?: number;
    rimBoost?: number;
    alphaTest?: number;
  } = {},
  config: LigneClaireLookDevConfig = DEFAULT_LIGNE_CLAIRE_CONFIG,
  sunDirection = new THREE.Vector3(-0.78, 0.50, -0.37).normalize()
): PuppetLayerMaterialBundle {
  const alphaTest = opts.alphaTest ?? 0.45;
  const curvature = opts.curvature ?? 0.68;
  const rimBoost = opts.rimBoost ?? 1.45;

  const customUniforms = {
    uLayerMap: { value: texture },
    uAlphaTest: { value: alphaTest },
    uCurvature: { value: curvature },
    uRimBoost: { value: rimBoost },

    uKeyDir: { value: sunDirection.clone().normalize() },
    uKeyColor: { value: new THREE.Color(config.keyColor) },
    uKeyIntensity: { value: config.keyIntensity },
    uShadowTint: { value: new THREE.Color(config.shadowTint) },
    uShadowStrength: { value: config.shadowStrength },
    uShadowCutoff: { value: config.shadowCutoff },
    uCutoffSoftness: { value: config.cutoffSoftness },
    uGouacheNoiseStrength: { value: config.gouacheNoiseStrength },
    uRimColor: { value: new THREE.Color(0xffd27a) },
    uRimIntensity: { value: config.rimIntensity },
  };

  const mergedUniforms = THREE.UniformsUtils.merge([
    THREE.UniformsLib.lights,
    customUniforms,
  ]);
  mergedUniforms.uLayerMap.value = texture;

  const colorMaterial = new THREE.ShaderMaterial({
    uniforms: mergedUniforms,
    vertexShader: PUPPET_COLOR_VERT,
    fragmentShader: PUPPET_COLOR_FRAG,
    lights: true,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  colorMaterial.userData.isLigneClairePuppet = true;

  // Alpha-tested depth material for REAL 3D silhouette shadow casting
  const customDepthMaterial = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
    map: texture,
    alphaTest,
    side: THREE.DoubleSide,
  });

  // Alpha-tested view-normal material for Sobel Ink + Motion Vector depth buffer pre-pass
  const normalPassMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uLayerMap: { value: texture },
      uAlphaTest: { value: alphaTest },
      uCurvature: { value: curvature },
    },
    vertexShader: PUPPET_NORMAL_VERT,
    fragmentShader: PUPPET_NORMAL_FRAG,
    side: THREE.DoubleSide,
  });

  return {
    colorMaterial,
    customDepthMaterial,
    normalPassMaterial,
    dispose() {
      colorMaterial.dispose();
      customDepthMaterial.dispose();
      normalPassMaterial.dispose();
    },
  };
}
