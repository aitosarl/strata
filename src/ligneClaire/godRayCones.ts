import * as THREE from 'three';
import { mulberry32 } from '../ink_engine/prng';

export interface GodRaySystem {
  root: THREE.Group;
  update(timeSec: number, intensity: number): void;
  dispose(): void;
}

const GOD_RAY_VERT = /* glsl */ `
varying vec2 vUv;
varying vec3 vViewNormal;
varying vec3 vViewPos;
varying vec3 vWorldPos;

void main() {
  vUv = uv;
  vViewNormal = normalize( normalMatrix * normal );
  vec4 worldPosition = modelMatrix * vec4( position, 1.0 );
  vWorldPos = worldPosition.xyz;
  vec4 mvPosition = viewMatrix * worldPosition;
  vViewPos = -mvPosition.xyz;
  gl_Position = projectionMatrix * mvPosition;
}
`;

const GOD_RAY_FRAG = /* glsl */ `
precision highp float;

uniform vec3 uColor;
uniform float uOpacity;
uniform float uTime;
uniform float uFresnelPower;
uniform float uBeamSeed;

varying vec2 vUv;
varying vec3 vViewNormal;
varying vec3 vViewPos;
varying vec3 vWorldPos;

void main() {
  vec3 N = normalize( vViewNormal );
  vec3 V = normalize( vViewPos );

  // Smooth view-angle Fresnel edge fade so cone sides never show hard polygon silhouettes
  float fresnelEdge = pow( abs( dot( N, V ) ), uFresnelPower );

  // Longitudinal fade: brightest near the arched window aperture (vUv.y = 1), softly dissolving toward floor (vUv.y = 0)
  float topFade = smoothstep( 1.0, 0.84, vUv.y );
  float bottomFade = smoothstep( 0.0, 0.42, vUv.y );
  float lengthFalloff = pow( vUv.y, 0.72 ) * topFade * bottomFade;

  // Subtle volumetric shaft striations + drifting sunlit dust bands
  float rayStripes = 0.78 + 0.22 * sin( vUv.x * 31.4159 + uBeamSeed + sin( vUv.y * 5.0 - uTime * 0.45 ) * 0.4 );
  float dustShimmer = 0.88 + 0.12 * sin( vWorldPos.y * 5.2 + vWorldPos.x * 3.7 - uTime * 0.9 + uBeamSeed );

  float alpha = fresnelEdge * lengthFalloff * rayStripes * dustShimmer * uOpacity;
  // Slightly super-linear warmth near window mouth to gently kiss UnrealBloomPass threshold (0.85)
  vec3 col = uColor * ( 1.0 + 0.45 * smoothstep( 0.55, 0.95, vUv.y ) );

  gl_FragColor = vec4( col * alpha, alpha );
}
`;

const DUST_MOTE_VERT = /* glsl */ `
attribute float aSeed;
attribute float aSize;

uniform float uTime;
uniform float uPixelRatio;

varying float vAlpha;

void main() {
  vec3 pos = position;
  // Slow deterministic convection drift inside the sunlit window beam
  pos.x += sin( uTime * 0.42 + aSeed * 19.3 ) * 0.14;
  pos.y += mod( uTime * ( 0.06 + fract( aSeed * 7.1 ) * 0.07 ) + aSeed * 5.0, 2.8 ) - 1.4;
  pos.z += cos( uTime * 0.36 + aSeed * 13.7 ) * 0.14;

  vec4 mvPosition = modelViewMatrix * vec4( pos, 1.0 );
  gl_Position = projectionMatrix * mvPosition;
  gl_PointSize = aSize * uPixelRatio * ( 18.0 / max( 1.5, -mvPosition.z ) );

  float twinkle = 0.45 + 0.55 * sin( uTime * 1.8 + aSeed * 37.0 );
  vAlpha = twinkle;
}
`;

const DUST_MOTE_FRAG = /* glsl */ `
precision highp float;

uniform vec3 uColor;
uniform float uIntensity;

varying float vAlpha;

void main() {
  vec2 d = gl_PointCoord - vec2( 0.5 );
  float r = length( d ) * 2.0;
  float softDisc = smoothstep( 1.0, 0.18, r );
  float a = softDisc * vAlpha * uIntensity;
  if ( a < 0.01 ) discard;
  gl_FragColor = vec4( uColor * a, a );
}
`;

/**
 * Builds layered Additive Fresnel God-Ray Cones + floating sunlit dust motes
 * aligned cleanly with the diagonal window shaft direction.
 * Tagged with `userData.excludeFromSobel = true` so the Depth+Normal Sobel pass
 * never draws ink borders around volumetric light shafts.
 */
export function buildWindowGodRayCones(
  windowOrigin: THREE.Vector3,
  sunDirectionToWindow: THREE.Vector3,
  seed = 158299
): GodRaySystem {
  const root = new THREE.Group();
  root.name = 'ligne_claire_god_rays';
  root.userData.excludeFromSobel = true;

  // Beam travels FROM window INTO room along -sunDirectionToWindow
  const beamDir = sunDirectionToWindow.clone().normalize().negate();
  const upAxis = new THREE.Vector3(0, 1, 0);
  const alignQuat = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, -1, 0),
    beamDir
  );

  // Build orthogonal basis for slight multi-pane offset shafts
  const rightAxis = new THREE.Vector3().crossVectors(beamDir, upAxis).normalize();
  const orthoUp = new THREE.Vector3().crossVectors(rightAxis, beamDir).normalize();

  const coneSpecs = [
    { topR: 0.62, botR: 1.52, length: 6.4, offsetR: 0.0, offsetU: 0.0, baseOpacity: 0.24, fresnel: 2.05, seed: 1.1 },
    { topR: 0.34, botR: 0.92, length: 6.1, offsetR: -0.26, offsetU: 0.16, baseOpacity: 0.20, fresnel: 2.35, seed: 2.7 },
    { topR: 0.32, botR: 0.88, length: 5.9, offsetR: 0.28, offsetU: -0.14, baseOpacity: 0.19, fresnel: 2.35, seed: 4.3 },
  ];

  const coneMaterials: Array<{ mat: THREE.ShaderMaterial; baseOpacity: number }> = [];
  const geometries: THREE.BufferGeometry[] = [];

  for (let i = 0; i < coneSpecs.length; i++) {
    const spec = coneSpecs[i];
    // Open-ended tapered cylinder (top = window aperture, bottom = floor scatter)
    const geo = new THREE.CylinderGeometry(spec.topR, spec.botR, spec.length, 32, 1, true);
    // Shift so local y = 0 sits at the window aperture and beam extends along -Y
    geo.translate(0, -spec.length * 0.5, 0);
    geometries.push(geo);

    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color(0xffd088) },
        uOpacity: { value: spec.baseOpacity },
        uTime: { value: 0 },
        uFresnelPower: { value: spec.fresnel },
        uBeamSeed: { value: spec.seed },
      },
      vertexShader: GOD_RAY_VERT,
      fragmentShader: GOD_RAY_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      toneMapped: false,
    });

    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = `god_ray_cone_${i}`;
    mesh.position
      .copy(windowOrigin)
      .addScaledVector(rightAxis, spec.offsetR)
      .addScaledVector(orthoUp, spec.offsetU);
    mesh.quaternion.copy(alignQuat);
    mesh.renderOrder = 10 + i;
    mesh.userData.excludeFromSobel = true;
    root.add(mesh);

    coneMaterials.push({ mat, baseOpacity: spec.baseOpacity });
  }

  // Sunlit dust motes suspended along the beam corridor
  const rng = mulberry32(seed);
  const moteCount = 96;
  const motePositions = new Float32Array(moteCount * 3);
  const moteSeeds = new Float32Array(moteCount);
  const moteSizes = new Float32Array(moteCount);

  const tmpPos = new THREE.Vector3();
  for (let i = 0; i < moteCount; i++) {
    const along = 0.6 + rng() * 4.8;
    const spread = 0.35 + (along / 5.4) * 0.95;
    const rx = (rng() - 0.5) * 2.0 * spread;
    const ry = (rng() - 0.5) * 2.0 * spread;
    tmpPos
      .copy(windowOrigin)
      .addScaledVector(beamDir, along)
      .addScaledVector(rightAxis, rx)
      .addScaledVector(orthoUp, ry);

    // Keep motes cleanly above the floor plane
    tmpPos.y = Math.max(0.25, tmpPos.y);

    motePositions[i * 3 + 0] = tmpPos.x;
    motePositions[i * 3 + 1] = tmpPos.y;
    motePositions[i * 3 + 2] = tmpPos.z;
    moteSeeds[i] = rng();
    moteSizes[i] = 1.6 + rng() * 2.6;
  }

  const moteGeo = new THREE.BufferGeometry();
  moteGeo.setAttribute('position', new THREE.BufferAttribute(motePositions, 3));
  moteGeo.setAttribute('aSeed', new THREE.BufferAttribute(moteSeeds, 1));
  moteGeo.setAttribute('aSize', new THREE.BufferAttribute(moteSizes, 1));
  geometries.push(moteGeo);

  const moteMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1 },
      uColor: { value: new THREE.Color(0xffe1a8) },
      uIntensity: { value: 0.72 },
    },
    vertexShader: DUST_MOTE_VERT,
    fragmentShader: DUST_MOTE_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });

  const motes = new THREE.Points(moteGeo, moteMat);
  motes.name = 'sunbeam_dust_motes';
  motes.renderOrder = 15;
  motes.userData.excludeFromSobel = true;
  root.add(motes);

  return {
    root,
    update(timeSec: number, intensity: number) {
      const clamped = Math.max(0, intensity);
      root.visible = clamped > 0.005;
      for (const entry of coneMaterials) {
        entry.mat.uniforms.uTime.value = timeSec;
        entry.mat.uniforms.uOpacity.value = entry.baseOpacity * clamped;
      }
      moteMat.uniforms.uTime.value = timeSec;
      moteMat.uniforms.uIntensity.value = 0.72 * clamped;
    },
    dispose() {
      for (const g of geometries) g.dispose();
      for (const entry of coneMaterials) entry.mat.dispose();
      moteMat.dispose();
    },
  };
}
