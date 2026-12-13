import * as THREE from 'three';
import { mulberry32 } from '../ink_engine/prng';

export interface PixelQuantizedShadingOptions {
  /** Number of discrete diffuse NdotL bands (3 or 4 recommended). Default: 4. */
  diffuseSteps?: number;
  /** Intensity multiplier for sharp stepped specular pixel glints. Default: 1.0. */
  specGlintStrength?: number;
  /** Thresholds [lowBand, highBand] in [0..1] for stepped specular glints. */
  specThresholds?: [number, number];
  /** Optional neon rim color hex for stylized pixel edge highlight. */
  rimColorHex?: number;
  /** Strength of stepped neon rim highlight (0 = off). */
  rimStrength?: number;
  /** Optional warm top lamp tint hex (e.g. streetlamp amber #ffb040). */
  topTintHex?: number;
  /** Strength of top tint (0 = off). */
  topTintStrength?: number;
  /** Optional subtle 4x4 ordered Bayer dither strength (0 = off). */
  ditherStrength?: number;
  /** Attach a procedural low-res chunky normal map if material has none. Default: true. */
  attachFacetNormalMap?: boolean;
  /** Normal map scale when attaching procedural chunky facets. Default: 0.55. */
  normalScale?: number;
  /** Unique shader program cache key suffix. */
  cacheKeySuffix?: string;
}

let _sharedFacetNormalMap: THREE.DataTexture | null = null;
let _sharedAsphaltNormalMap: THREE.DataTexture | null = null;

/**
 * Generates a deterministic low-res `NearestFilter` normal map (`DataTexture`, linear `NoColorSpace`)
 * with chunky pixel facets so directional key/rim/neon lights catch crisp, stepped pixel edges.
 */
export function createChunkyFacetNormalMap(size = 32, seed = 918273): THREE.DataTexture {
  const rng = mulberry32(seed);
  const heights = new Float32Array(size * size);
  const blockSize = 4;
  const gridW = Math.max(1, Math.floor(size / blockSize));

  // Build chunky masonry/fabric pixel blocks with subtle bevel steps
  for (let by = 0; by < gridW; by++) {
    for (let bx = 0; bx < gridW; bx++) {
      const baseH = 0.35 + rng() * 0.55;
      const tiltX = (rng() - 0.5) * 0.28;
      const tiltY = (rng() - 0.5) * 0.28;
      for (let ly = 0; ly < blockSize; ly++) {
        for (let lx = 0; lx < blockSize; lx++) {
          const x = bx * blockSize + lx;
          const y = by * blockSize + ly;
          if (x >= size || y >= size) continue;
          const isSeam = lx === 0 || ly === 0;
          const h = isSeam
            ? baseH * 0.42
            : baseH + (lx - 1.5) * tiltX * 0.25 + (ly - 1.5) * tiltY * 0.25;
          heights[y * size + x] = Math.max(0, Math.min(1, h));
        }
      }
    }
  }

  return heightFieldToNormalDataTexture(heights, size, 2.4, 3, 3);
}

/**
 * Generates a deterministic low-res `NearestFilter` wet-asphalt / cobbled puddle normal map
 * (`DataTexture`, linear `NoColorSpace`) for pixelated street lighting & planar water distortion.
 */
export function createAsphaltNormalMap(size = 64, seed = 447191): THREE.DataTexture {
  const rng = mulberry32(seed);
  const heights = new Float32Array(size * size);

  // Coarse asphalt aggregate + subtle transverse pavement seams
  for (let y = 0; y < size; y++) {
    const seamY = y % 16 === 0 ? -0.22 : 0;
    for (let x = 0; x < size; x++) {
      const seamX = (x + ((y >> 4) % 2) * 8) % 16 === 0 ? -0.14 : 0;
      const grain = (rng() - 0.5) * 0.46;
      const wave = Math.sin((x / size) * Math.PI * 4) * Math.cos((y / size) * Math.PI * 4) * 0.12;
      heights[y * size + x] = Math.max(0, Math.min(1, 0.55 + grain + wave + seamX + seamY));
    }
  }

  return heightFieldToNormalDataTexture(heights, size, 2.8, 18, 18);
}

function heightFieldToNormalDataTexture(
  heights: Float32Array,
  size: number,
  strength: number,
  repeatX: number,
  repeatY: number
): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  const sample = (x: number, y: number): number => {
    const wx = ((x % size) + size) % size;
    const wy = ((y % size) + size) % size;
    return heights[wy * size + wx];
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const hL = sample(x - 1, y);
      const hR = sample(x + 1, y);
      const hD = sample(x, y - 1);
      const hU = sample(x, y + 1);

      let nx = (hL - hR) * strength;
      let ny = (hD - hU) * strength;
      let nz = 1.0;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len;
      ny /= len;
      nz /= len;

      const idx = (y * size + x) * 4;
      data[idx + 0] = Math.max(0, Math.min(255, Math.round((nx * 0.5 + 0.5) * 255)));
      data[idx + 1] = Math.max(0, Math.min(255, Math.round((ny * 0.5 + 0.5) * 255)));
      data[idx + 2] = Math.max(0, Math.min(255, Math.round((nz * 0.5 + 0.5) * 255)));
      data[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function getSharedChunkyFacetNormalMap(): THREE.DataTexture {
  if (!_sharedFacetNormalMap) {
    _sharedFacetNormalMap = createChunkyFacetNormalMap(32, 918273);
  }
  return _sharedFacetNormalMap;
}

export function getSharedAsphaltNormalMap(): THREE.DataTexture {
  if (!_sharedAsphaltNormalMap) {
    _sharedAsphaltNormalMap = createAsphaltNormalMap(64, 447191);
  }
  return _sharedAsphaltNormalMap;
}

export function disposeSharedPixelNormalMaps(): void {
  _sharedFacetNormalMap?.dispose();
  _sharedFacetNormalMap = null;
  _sharedAsphaltNormalMap?.dispose();
  _sharedAsphaltNormalMap = null;
}

/**
 * In-place Material & Shading Upgrade (`onBeforeCompile` hook) for Authentic 2.5D Pixel Rendering.
 *
 * Replaces smooth PBR/Lambert direct lighting on `MeshStandardMaterial`, `MeshPhysicalMaterial`,
 * and `MeshLambertMaterial` while preserving full Three.js lights, shadow maps, normal maps,
 * emissives, and `FogExp2`:
 *  - Diffuse Banding: `floor(NdotL * diffuseSteps) / diffuseSteps` (3–4 discrete steps)
 *  - Specular Banding: sharp, stepped pixel glints from neon signs, streetlamps & headlights
 *  - Normal-Map Integration: attaches low-res `NearestFilter` chunky facet normal map
 */
export function applyPixelQuantizedShading(
  mat: THREE.MeshStandardMaterial | THREE.MeshLambertMaterial,
  opts: PixelQuantizedShadingOptions = {}
): THREE.MeshStandardMaterial | THREE.MeshLambertMaterial {
  const diffuseSteps = Math.max(2, Math.min(6, Math.round(opts.diffuseSteps ?? 4)));
  const specGlintStrength = opts.specGlintStrength ?? 1.05;
  const [specLow, specHigh] = opts.specThresholds ?? [0.48, 0.78];
  const rimStrength = opts.rimStrength ?? 0.0;
  const rimColor = new THREE.Color(opts.rimColorHex ?? 0xff2d95);
  const topTintStrength = opts.topTintStrength ?? 0.0;
  const topTintColor = new THREE.Color(opts.topTintHex ?? 0xffb040);
  const ditherStrength = opts.ditherStrength ?? 0.0;

  if (opts.attachFacetNormalMap !== false && !mat.normalMap) {
    mat.normalMap = getSharedChunkyFacetNormalMap();
    const ns = opts.normalScale ?? 0.55;
    if (mat.normalScale) {
      mat.normalScale.set(ns, ns);
    }
  }

  const isStandard = mat instanceof THREE.MeshStandardMaterial;
  const cacheKey = `pixel-quantized-25d-v1-${isStandard ? 'std' : 'lam'}-s${diffuseSteps}-${
    opts.cacheKeySuffix ?? 'base'
  }`;

  mat.customProgramCacheKey = () => cacheKey;
  mat.userData.pixelQuantized25D = true;
  mat.userData.pixelDiffuseSteps = diffuseSteps;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uPxDiffuseSteps = { value: diffuseSteps };
    shader.uniforms.uPxSpecStrength = { value: specGlintStrength };
    shader.uniforms.uPxSpecLow = { value: specLow };
    shader.uniforms.uPxSpecHigh = { value: specHigh };
    shader.uniforms.uPxRimColor = { value: rimColor };
    shader.uniforms.uPxRimStrength = { value: rimStrength };
    shader.uniforms.uPxTopColor = { value: topTintColor };
    shader.uniforms.uPxTopStrength = { value: topTintStrength };
    shader.uniforms.uPxDitherStrength = { value: ditherStrength };

    mat.userData.pixelShader = shader;

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <common>',
      `#include <common>
uniform float uPxDiffuseSteps;
uniform float uPxSpecStrength;
uniform float uPxSpecLow;
uniform float uPxSpecHigh;
uniform vec3 uPxRimColor;
uniform float uPxRimStrength;
uniform vec3 uPxTopColor;
uniform float uPxTopStrength;
uniform float uPxDitherStrength;
float pxBayer4x4( vec2 p ) {
  int x = int( mod( p.x, 4.0 ) );
  int y = int( mod( p.y, 4.0 ) );
  int idx = y * 4 + x;
  float m = 0.0;
  if (idx == 0) m = 0.0; else if (idx == 1) m = 8.0; else if (idx == 2) m = 2.0; else if (idx == 3) m = 10.0;
  else if (idx == 4) m = 12.0; else if (idx == 5) m = 4.0; else if (idx == 6) m = 14.0; else if (idx == 7) m = 6.0;
  else if (idx == 8) m = 3.0; else if (idx == 9) m = 11.0; else if (idx == 10) m = 1.0; else if (idx == 11) m = 9.0;
  else if (idx == 12) m = 15.0; else if (idx == 13) m = 7.0; else if (idx == 14) m = 13.0; else m = 5.0;
  return ( m + 0.5 ) / 16.0 - 0.5;
}`
    );

    if (isStandard) {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <lights_physical_pars_fragment>',
        `#include <lights_physical_pars_fragment>
void RE_Direct_PixelQuantized( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
  float rawDotNL = saturate( dot( geometryNormal, directLight.direction ) );
  float qDotNL = floor( rawDotNL * uPxDiffuseSteps + 0.001 ) / uPxDiffuseSteps;
  vec3 qIrradiance = qDotNL * directLight.color;
  reflectedLight.directDiffuse += qIrradiance * BRDF_Lambert( material.diffuseContribution );

  // Stepped pixel specular glints (snaps neon & headlight highlights instead of smooth GGX)
  vec3 halfDir = normalize( directLight.direction + geometryViewDir );
  float dotNH = saturate( dot( geometryNormal, halfDir ) );
  float shininess = mix( 88.0, 14.0, clamp( material.roughness, 0.0, 1.0 ) );
  float specRaw = pow( dotNH, shininess );
  float specStep = step( uPxSpecLow, specRaw ) * 0.45 + step( uPxSpecHigh, specRaw ) * 0.90;
  float litMask = step( 0.04, rawDotNL );
  vec3 glintTint = mix( vec3( 0.35 ), material.specularColor + vec3( 0.25 ), 0.65 );
  reflectedLight.directSpecular += directLight.color * glintTint * specStep * litMask * uPxSpecStrength;
}
#undef RE_Direct
#define RE_Direct RE_Direct_PixelQuantized`
      );
    } else {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <lights_lambert_pars_fragment>',
        `#include <lights_lambert_pars_fragment>
void RE_Direct_PixelLambert( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight ) {
  float rawDotNL = saturate( dot( geometryNormal, directLight.direction ) );
  float qDotNL = floor( rawDotNL * uPxDiffuseSteps + 0.001 ) / uPxDiffuseSteps;
  reflectedLight.directDiffuse += ( qDotNL * directLight.color ) * BRDF_Lambert( material.diffuseColor );

  vec3 halfDir = normalize( directLight.direction + geometryViewDir );
  float dotNH = saturate( dot( geometryNormal, halfDir ) );
  float specRaw = pow( dotNH, 36.0 );
  float specStep = step( uPxSpecLow, specRaw ) * 0.40 + step( uPxSpecHigh, specRaw ) * 0.80;
  reflectedLight.directSpecular += directLight.color * specStep * step( 0.04, rawDotNL ) * uPxSpecStrength * 0.55;
}
#undef RE_Direct
#define RE_Direct RE_Direct_PixelLambert`
      );
    }

    // Stepped neon rim + amber top light + optional crisp 4x4 ordered Bayer quantization
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <dithering_fragment>',
      `if ( uPxRimStrength > 0.001 || uPxTopStrength > 0.001 ) {
  vec3 pxN = normalize( normal );
  vec3 pxV = normalize( vViewPosition );
  float pxRimRaw = 1.0 - clamp( abs( dot( pxN, pxV ) ), 0.0, 1.0 );
  float pxRimStep = step( 0.52, pxRimRaw ) * 0.55 + step( 0.72, pxRimRaw ) * 0.65;
  float pxNeonSide = step( -0.1, pxN.x );
  float pxTopBand = step( 0.48, pxN.y );
  gl_FragColor.rgb += uPxRimColor * pxRimStep * pxNeonSide * uPxRimStrength;
  gl_FragColor.rgb += uPxTopColor * pxTopBand * uPxTopStrength;
}
if ( uPxDitherStrength > 0.001 ) {
  float dVal = pxBayer4x4( floor( gl_FragCoord.xy ) ) * uPxDitherStrength;
  gl_FragColor.rgb = clamp( floor( ( gl_FragColor.rgb + dVal ) * 36.0 ) / 36.0, 0.0, 1.0 );
}
#include <dithering_fragment>`
    );
  };

  mat.needsUpdate = true;
  return mat;
}

/**
 * Drop-in scene traversal helper: upgrades all smooth Standard/Lambert materials on characters,
 * props, or vehicles inside `root` to quantized stepped 2.5D pixel shading in place.
 */
export function upgradeSceneMaterialsToPixelArt(
  root: THREE.Object3D,
  opts: PixelQuantizedShadingOptions = {}
): number {
  const visited = new Set<THREE.Material>();
  let upgraded = 0;

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const m of mats) {
      if (!m || visited.has(m)) continue;
      visited.add(m);
      if (m.userData?.pixelQuantized25D) continue;
      if (m instanceof THREE.MeshStandardMaterial || m instanceof THREE.MeshLambertMaterial) {
        applyPixelQuantizedShading(m, opts);
        upgraded++;
      }
    }
  });

  return upgraded;
}
