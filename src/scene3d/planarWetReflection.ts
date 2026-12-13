import * as THREE from 'three';
import { getSharedAsphaltNormalMap } from './pixelShadingUpgrade';

export interface WetReflectionUpdateParams {
  timeSec: number;
  wetness: number;
  rainIntensity: number;
  groundColorHex: number;
  fogColor: THREE.Color;
  fogDensity: number;
  neonAccentHex?: number;
  keyColorHex?: number;
}

const WET_REFLECTION_VERT = /* glsl */ `
uniform mat4 uReflectMatrix;
varying vec2 vUv;
varying vec3 vWorldPos;
varying vec4 vReflectClip;

void main() {
  vUv = uv;
  vec4 worldPosition = modelMatrix * vec4(position, 1.0);
  vWorldPos = worldPosition.xyz;
  vReflectClip = uReflectMatrix * worldPosition;
  gl_Position = projectionMatrix * viewMatrix * worldPosition;
}
`;

const WET_REFLECTION_FRAG = /* glsl */ `
precision highp float;

uniform sampler2D tReflection;
uniform sampler2D tAsphaltNormal;
uniform vec2 uReflectRes;
uniform float uTime;
uniform float uWetness;
uniform float uRainIntensity;
uniform vec3 uBaseColor;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform vec3 uNeonColor;
uniform vec3 uKeyColor;

varying vec2 vUv;
varying vec3 vWorldPos;
varying vec4 vReflectClip;

float hash21( vec2 p ) {
  p = fract( p * vec2( 123.34, 456.21 ) );
  p += dot( p, p + 45.32 );
  return fract( p.x * p.y );
}

// Expanding concentric raindrop ripple rings: sin(dist * freq - time)
vec2 computeRippleNormal( vec2 wp, float t, float rainAmt ) {
  if ( rainAmt <= 0.02 ) return vec2( 0.0 );
  vec2 accum = vec2( 0.0 );
  // 2 overlapping world-space puddle cells for varied concentric rain rings
  for ( int layer = 0; layer < 2; layer++ ) {
    float scale = layer == 0 ? 0.42 : 0.78;
    vec2 cell = floor( wp * scale );
    vec2 local = fract( wp * scale ) - 0.5;
    float seed = hash21( cell + float( layer ) * 19.7 );
    vec2 center = vec2( hash21( cell + 3.1 ) - 0.5, hash21( cell + 7.9 ) - 0.5 ) * 0.45;
    vec2 dVec = local - center;
    float dist = length( dVec );
    float phase = fract( t * ( 0.65 + seed * 0.55 ) + seed );
    float radius = phase * 0.52;
    float ringBand = exp( -abs( dist - radius ) * 22.0 ) * ( 1.0 - phase );
    float wave = sin( dist * 34.0 - t * 9.5 + seed * 6.2831 );
    accum += normalize( dVec + vec2( 0.0001 ) ) * wave * ringBand;
  }
  return accum * clamp( rainAmt, 0.0, 1.0 );
}

void main() {
  // Projective reflection UV from inverted planar camera
  vec2 reflUv = ( vReflectClip.xy / max( 0.0001, vReflectClip.w ) ) * 0.5 + 0.5;
  // Flip X if needed? No — inverted Y view matrix already mirrors vertically onto ground plane

  // Sample procedural low-res NearestFilter asphalt normal map in world-space tiling
  vec2 asphaltUv = vWorldPos.xz * 0.34;
  vec3 asphaltN = texture2D( tAsphaltNormal, asphaltUv ).xyz * 2.0 - 1.0;

  // Deterministic puddle coverage mask (chunky quantized wet patches)
  vec2 puddleCell = floor( vWorldPos.xz * 1.4 ) * 0.18;
  float puddleNoise = sin( puddleCell.x * 3.1 + cos( puddleCell.y * 2.7 ) ) * 0.5 + 0.5;
  float puddleMask = step( 0.28, clamp( puddleNoise + uWetness * 0.48, 0.0, 1.0 ) );
  float wetAmount = clamp( uWetness * ( 0.48 + 0.52 * puddleMask ), 0.0, 1.0 );

  // Concentric raindrop ripple normal perturbation
  vec2 rippleN = computeRippleNormal( vWorldPos.xz, uTime, uRainIntensity * wetAmount );

  // Quantize reflection UV distortion onto discrete low-res texel steps so mirrored neon signs
  // and headlights break up into sharp pixelated streaks instead of blurry smears
  vec2 rawDistort = asphaltN.xy * ( 0.022 + 0.018 * ( 1.0 - puddleMask ) ) + rippleN * 0.032;
  vec2 snappedUv = ( floor( ( reflUv + rawDistort ) * uReflectRes ) + 0.5 ) / uReflectRes;
  snappedUv = clamp( snappedUv, vec2( 0.002 ), vec2( 0.998 ) );

  vec3 reflColor = texture2D( tReflection, snappedUv ).rgb;

  // Boost bright mirrored emissives (neon signs, glowing windows, tram/car headlights)
  float reflLuma = dot( reflColor, vec3( 0.2126, 0.7152, 0.0722 ) );
  float emissiveGlint = step( 0.55, reflLuma ) * 0.45 + step( 0.78, reflLuma ) * 0.55;
  reflColor += reflColor * emissiveGlint;

  // Quantized base wet asphalt surface + stepped puddle rim sparkle
  vec3 viewDir = normalize( cameraPosition - vWorldPos );
  float ndotv = clamp( viewDir.y, 0.0, 1.0 );
  float fresnel = clamp( 0.24 + 0.76 * pow( 1.0 - ndotv, 2.4 ), 0.0, 1.0 );
  float qFresnel = floor( fresnel * 4.0 + 0.5 ) / 4.0;

  // Subtle stepped asphalt aggregate tonal variation
  float asphaltStep = floor( ( asphaltN.z * 0.5 + 0.5 ) * 3.0 ) / 3.0;
  vec3 darkAsphalt = uBaseColor * mix( 0.55, 0.88, asphaltStep ) * mix( 1.0, 0.58, wetAmount );

  // Concentric ripple highlight ring catching neon/streetlamp color
  float rippleHighlight = step( 0.34, length( rippleN ) ) * 0.38 * wetAmount;
  vec3 rippleTint = mix( uKeyColor, uNeonColor, step( 0.0, sin( vWorldPos.x * 0.45 ) ) );

  float reflStrength = clamp( wetAmount * ( 0.38 + 0.58 * qFresnel ), 0.0, 0.92 );
  vec3 col = mix( darkAsphalt, reflColor, reflStrength );
  col += rippleTint * rippleHighlight;

  // Quantize final wet street color slightly for authentic 2.5D pixel look
  col = floor( col * 42.0 + 0.5 ) / 42.0;

  // Match Three.js FogExp2 seamlessly into the horizon
  float camDist = length( cameraPosition - vWorldPos );
  float fogFactor = 1.0 - exp( -uFogDensity * uFogDensity * camDist * camDist );
  col = mix( col, uFogColor, clamp( fogFactor, 0.0, 1.0 ) );

  gl_FragColor = vec4( col, 1.0 );
}
`;

// Pre-allocated scratch helpers (zero per-frame GC)
const _reflectPos = new THREE.Vector3();
const _reflectTarget = new THREE.Vector3();
const _reflectMatrix = new THREE.Matrix4();
const _groundNormal = new THREE.Vector3(0, 1, 0);
const _viewDirTmp = new THREE.Vector3();

/**
 * Inverted-Camera Planar Wet-Street Reflection System (`PlanarWetReflectionSystem`).
 *
 * Renders the live Three.js scene from a vertically mirrored camera across `y = groundY`
 * into a low-res `NearestFilter` `WebGLRenderTarget`, then projects that reflection onto the
 * wet street ground plane with pixelated asphalt normal distortion and expanding concentric
 * raindrop ripple rings (`sin(dist * freq - time)`).
 */
export class PlanarWetReflectionSystem {
  public readonly reflectionTarget: THREE.WebGLRenderTarget;
  public readonly material: THREE.ShaderMaterial;

  private readonly reflectPerspCam: THREE.PerspectiveCamera;
  private readonly reflectOrthoCam: THREE.OrthographicCamera;
  private readonly groundY: number;
  private width: number;
  private height: number;
  private disposed = false;

  constructor(width = 256, height = 256, groundY = 0) {
    this.width = Math.max(96, Math.round(width));
    this.height = Math.max(96, Math.round(height));
    this.groundY = groundY;

    this.reflectionTarget = new THREE.WebGLRenderTarget(this.width, this.height, {
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      format: THREE.RGBAFormat,
      type: THREE.UnsignedByteType,
      generateMipmaps: false,
      depthBuffer: true,
      stencilBuffer: false,
      samples: 0,
    });
    this.reflectionTarget.texture.minFilter = THREE.NearestFilter;
    this.reflectionTarget.texture.magFilter = THREE.NearestFilter;
    this.reflectionTarget.texture.generateMipmaps = false;

    this.reflectPerspCam = new THREE.PerspectiveCamera(44, this.width / this.height, 0.1, 140);
    this.reflectOrthoCam = new THREE.OrthographicCamera(-6, 6, 6, -6, 0.1, 180);

    const asphaltNormal = getSharedAsphaltNormalMap();

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        tReflection: { value: this.reflectionTarget.texture },
        tAsphaltNormal: { value: asphaltNormal },
        uReflectMatrix: { value: new THREE.Matrix4() },
        uReflectRes: { value: new THREE.Vector2(this.width, this.height) },
        uTime: { value: 0 },
        uWetness: { value: 0.82 },
        uRainIntensity: { value: 0.72 },
        uBaseColor: { value: new THREE.Color(0x161c2b) },
        uFogColor: { value: new THREE.Color(0x0b101d) },
        uFogDensity: { value: 0.02 },
        uNeonColor: { value: new THREE.Color(0xff2d95) },
        uKeyColor: { value: new THREE.Color(0xffb040) },
      },
      vertexShader: WET_REFLECTION_VERT,
      fragmentShader: WET_REFLECTION_FRAG,
      toneMapped: false,
    });
    this.material.userData.isWetPlanarReflection = true;
  }

  public setSize(width: number, height: number): void {
    if (this.disposed) return;
    const w = Math.max(96, Math.round(width));
    const h = Math.max(96, Math.round(height));
    if (w === this.width && h === this.height) return;
    this.width = w;
    this.height = h;
    this.reflectionTarget.setSize(w, h);
    this.material.uniforms.uReflectRes.value.set(w, h);
  }

  /**
   * Computes the vertically mirrored reflection camera across `y = groundY` and renders
   * `scene` into `reflectionTarget` while temporarily hiding `groundObjectsToHide` so the
   * street never occludes its own planar reflection.
   */
  public renderReflectionPass(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    activeCamera: THREE.PerspectiveCamera | THREE.OrthographicCamera,
    cameraTarget: THREE.Vector3,
    groundObjectsToHide: THREE.Object3D[],
    params: WetReflectionUpdateParams
  ): void {
    if (this.disposed) return;

    // Update shader uniforms first
    const u = this.material.uniforms;
    u.uTime.value = params.timeSec;
    u.uWetness.value = Math.max(0, Math.min(1, params.wetness));
    u.uRainIntensity.value = Math.max(0, Math.min(1, params.rainIntensity));
    u.uBaseColor.value.setHex(params.groundColorHex);
    u.uFogColor.value.copy(params.fogColor);
    u.uFogDensity.value = params.fogDensity;
    if (params.neonAccentHex !== undefined) {
      u.uNeonColor.value.setHex(params.neonAccentHex);
    }
    if (params.keyColorHex !== undefined) {
      u.uKeyColor.value.setHex(params.keyColorHex);
    }

    // Mirror camera position & lookAt target across horizontal plane y = groundY
    _reflectPos.copy(activeCamera.position);
    _reflectPos.y = 2 * this.groundY - _reflectPos.y;

    _reflectTarget.copy(cameraTarget);
    _reflectTarget.y = 2 * this.groundY - _reflectTarget.y;

    // Guard against degenerate view when camera sits exactly on the plane
    _viewDirTmp.subVectors(_reflectTarget, _reflectPos);
    if (_viewDirTmp.lengthSq() < 1e-4) {
      _reflectTarget.set(_reflectPos.x, _reflectPos.y, _reflectPos.z - 5);
    }

    let reflCam: THREE.Camera;
    if (activeCamera instanceof THREE.OrthographicCamera) {
      this.reflectOrthoCam.left = activeCamera.left;
      this.reflectOrthoCam.right = activeCamera.right;
      this.reflectOrthoCam.top = activeCamera.top;
      this.reflectOrthoCam.bottom = activeCamera.bottom;
      this.reflectOrthoCam.near = activeCamera.near;
      this.reflectOrthoCam.far = activeCamera.far;
      this.reflectOrthoCam.zoom = activeCamera.zoom;
      this.reflectOrthoCam.position.copy(_reflectPos);
      this.reflectOrthoCam.up.copy(_groundNormal);
      this.reflectOrthoCam.lookAt(_reflectTarget);
      this.reflectOrthoCam.updateMatrixWorld(true);
      this.reflectOrthoCam.updateProjectionMatrix();
      reflCam = this.reflectOrthoCam;
    } else {
      this.reflectPerspCam.fov = activeCamera.fov;
      this.reflectPerspCam.aspect = activeCamera.aspect;
      this.reflectPerspCam.near = activeCamera.near;
      this.reflectPerspCam.far = activeCamera.far;
      this.reflectPerspCam.position.copy(_reflectPos);
      this.reflectPerspCam.up.copy(_groundNormal);
      this.reflectPerspCam.lookAt(_reflectTarget);
      this.reflectPerspCam.updateMatrixWorld(true);
      this.reflectPerspCam.updateProjectionMatrix();
      reflCam = this.reflectPerspCam;
    }

    // Compute exact world -> reflection-clip projection matrix
    _reflectMatrix.multiplyMatrices(reflCam.projectionMatrix, reflCam.matrixWorldInverse);
    u.uReflectMatrix.value.copy(_reflectMatrix);

    // Temporarily hide ground plane(s) so mirrored camera sees buildings, neon, tram & actors cleanly
    const prevVisibility: boolean[] = [];
    for (let i = 0; i < groundObjectsToHide.length; i++) {
      prevVisibility.push(groundObjectsToHide[i].visible);
      groundObjectsToHide[i].visible = false;
    }

    const prevTarget = renderer.getRenderTarget();
    const prevAutoClear = renderer.autoClear;
    renderer.autoClear = true;

    renderer.setRenderTarget(this.reflectionTarget);
    renderer.clear(true, true, false);
    renderer.render(scene, reflCam);

    renderer.setRenderTarget(prevTarget);
    renderer.autoClear = prevAutoClear;

    for (let i = 0; i < groundObjectsToHide.length; i++) {
      groundObjectsToHide[i].visible = prevVisibility[i];
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.reflectionTarget.dispose();
    this.material.dispose();
  }
}
