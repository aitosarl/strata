import * as THREE from 'three';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

/**
 * Depth + Normal Sobel Edge Pass (`SobelInkShader`) for Ligne Claire Comic Outlines.
 * Runs in Pass A strictly on opaque 3D cel architecture & alpha-tested 2D puppets,
 * BEFORE Pass B composites depth-tested `@sparkjsdev/spark` Gaussian Splats (zero halos!).
 */
export const SobelInkShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    tNormal: { value: null as THREE.Texture | null },
    tDepth: { value: null as THREE.Texture | null },
    uResolution: { value: new THREE.Vector2(1280, 720) },
    uCameraNear: { value: 0.1 },
    uCameraFar: { value: 60.0 },
    uInkColor: { value: new THREE.Color(0x161219) },
    uInkThickness: { value: 1.15 },
    uInkWobble: { value: 0.85 },
    uInkOpacity: { value: 0.88 },
    uNormalThreshold: { value: 0.28 },
    uDepthThreshold: { value: 0.12 },
    uDebugMode: { value: 0 }, // 0=final, 1=cel_only, 2=sobel_ink, 3=normals, 4=depth
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
    }
  `,
  fragmentShader: /* glsl */ `
    #include <packing>

    uniform sampler2D tDiffuse;
    uniform sampler2D tNormal;
    uniform sampler2D tDepth;
    uniform vec2 uResolution;
    uniform float uCameraNear;
    uniform float uCameraFar;
    uniform vec3 uInkColor;
    uniform float uInkThickness;
    uniform float uInkWobble;
    uniform float uInkOpacity;
    uniform float uNormalThreshold;
    uniform float uDepthThreshold;
    uniform int uDebugMode;

    varying vec2 vUv;

    float readLinearDepth( vec2 uv ) {
      float fragCoordZ = texture2D( tDepth, clamp( uv, vec2( 0.001 ), vec2( 0.999 ) ) ).x;
      float viewZ = perspectiveDepthToViewZ( fragCoordZ, uCameraNear, uCameraFar );
      return -viewZ;
    }

    vec3 readNormal( vec2 uv ) {
      return texture2D( tNormal, clamp( uv, vec2( 0.001 ), vec2( 0.999 ) ) ).xyz * 2.0 - 1.0;
    }

    // Subtle deterministic hand-inked nib wobble anchored in paper/screen coordinates
    vec2 computeInkWobbleOffset( vec2 uv, vec2 texel ) {
      if ( uInkWobble <= 0.001 ) return vec2( 0.0 );
      vec2 px = uv * uResolution;
      float wx = sin( px.y * 0.085 + cos( px.x * 0.042 ) * 1.4 )
               + 0.45 * sin( px.y * 0.21 + px.x * 0.13 );
      float wy = cos( px.x * 0.078 + sin( px.y * 0.047 ) * 1.4 )
               + 0.45 * cos( px.x * 0.19 - px.y * 0.11 );
      return vec2( wx, wy ) * texel * ( 0.42 * uInkWobble );
    }

    void main() {
      vec4 baseColor = texture2D( tDiffuse, vUv );

      if ( uDebugMode == 1 ) {
        gl_FragColor = baseColor;
        return;
      }

      vec2 texel = ( 1.0 / max( uResolution, vec2( 1.0 ) ) );
      vec2 stepUv = texel * max( 0.5, uInkThickness );
      vec2 sampleUv = vUv + computeInkWobbleOffset( vUv, texel );

      if ( uDebugMode == 3 ) {
        vec3 nVis = texture2D( tNormal, vUv ).xyz;
        gl_FragColor = vec4( nVis, 1.0 );
        return;
      }

      float dCenter = readLinearDepth( sampleUv );
      if ( uDebugMode == 4 ) {
        float dVis = clamp( 1.0 - ( dCenter - uCameraNear ) / 18.0, 0.0, 1.0 );
        gl_FragColor = vec4( vec3( dVis ), 1.0 );
        return;
      }

      // 3x3 Sobel kernels on View-Space Normals
      vec3 nTL = readNormal( sampleUv + vec2( -stepUv.x,  stepUv.y ) );
      vec3 nTC = readNormal( sampleUv + vec2(  0.0,       stepUv.y ) );
      vec3 nTR = readNormal( sampleUv + vec2(  stepUv.x,  stepUv.y ) );
      vec3 nML = readNormal( sampleUv + vec2( -stepUv.x,  0.0      ) );
      vec3 nMR = readNormal( sampleUv + vec2(  stepUv.x,  0.0      ) );
      vec3 nBL = readNormal( sampleUv + vec2( -stepUv.x, -stepUv.y ) );
      vec3 nBC = readNormal( sampleUv + vec2(  0.0,      -stepUv.y ) );
      vec3 nBR = readNormal( sampleUv + vec2(  stepUv.x, -stepUv.y ) );

      vec3 nGx = -nTL - 2.0 * nML - nBL + nTR + 2.0 * nMR + nBR;
      vec3 nGy = -nTL - 2.0 * nTC - nTR + nBL + 2.0 * nBC + nBR;
      float normalGrad = length( nGx ) + length( nGy );
      float normalEdge = smoothstep( uNormalThreshold, uNormalThreshold + 0.24, normalGrad );

      // 3x3 Sobel kernels on Linear Depth (normalized by center depth so far/near edges stay balanced)
      float dTL = readLinearDepth( sampleUv + vec2( -stepUv.x,  stepUv.y ) );
      float dTC = readLinearDepth( sampleUv + vec2(  0.0,       stepUv.y ) );
      float dTR = readLinearDepth( sampleUv + vec2(  stepUv.x,  stepUv.y ) );
      float dML = readLinearDepth( sampleUv + vec2( -stepUv.x,  0.0      ) );
      float dMR = readLinearDepth( sampleUv + vec2(  stepUv.x,  0.0      ) );
      float dBL = readLinearDepth( sampleUv + vec2( -stepUv.x, -stepUv.y ) );
      float dBC = readLinearDepth( sampleUv + vec2(  0.0,      -stepUv.y ) );
      float dBR = readLinearDepth( sampleUv + vec2(  stepUv.x, -stepUv.y ) );

      float dGx = -dTL - 2.0 * dML - dBL + dTR + 2.0 * dMR + dBR;
      float dGy = -dTL - 2.0 * dTC - dTR + dBL + 2.0 * dBC + dBR;
      float depthGrad = sqrt( dGx * dGx + dGy * dGy ) / max( 1.2, dCenter * 0.65 );
      float depthEdge = smoothstep( uDepthThreshold, uDepthThreshold + 0.16, depthGrad );

      // Suppress spurious outlines on sky background (far plane)
      float geomMask = 1.0 - smoothstep( uCameraFar * 0.72, uCameraFar * 0.92, dCenter );
      float edge = clamp( max( normalEdge * 0.92, depthEdge * 1.15 ), 0.0, 1.0 ) * geomMask;

      // Subtle nib pressure modulation along screen stroke so ink thickness breathes organically
      float pressure = 0.86 + 0.14 * sin( vUv.x * 95.0 + vUv.y * 63.0 );
      float inkMask = clamp( edge * pressure * uInkOpacity, 0.0, 1.0 );

      if ( uDebugMode == 2 ) {
        // Pure comic ink sheet preview on warm cream paper
        vec3 paper = vec3( 0.94, 0.90, 0.82 );
        gl_FragColor = vec4( mix( paper, uInkColor, inkMask ), 1.0 );
        return;
      }

      // Preserve HDR sunlit portal highlights (>1.1) softly so ink doesn't slice through pure sun bloom
      float luma = dot( baseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
      float hdrSoften = 1.0 - smoothstep( 1.05, 1.65, luma ) * 0.55;

      vec3 inked = mix( baseColor.rgb, uInkColor, inkMask * hdrSoften );
      gl_FragColor = vec4( inked, baseColor.a );
    }
  `,
};

export type NannuflayDuotoneMoodId =
  | 'none'
  | 'cobalt_dawn'
  | 'ochre_heat'
  | 'crimson_dusk'
  | 'night_campfire';

export interface NannuflayDuotonePreset {
  id: Exclude<NannuflayDuotoneMoodId, 'none'>;
  label: string;
  shadowHex: string;
  midHex: string;
  highlightHex: string;
  sunHex: string;
  skyHex: string;
  defaultStrength: number;
}

export const NANNUFLAY_DUOTONE_PRESETS: Record<
  Exclude<NannuflayDuotoneMoodId, 'none'>,
  NannuflayDuotonePreset
> = {
  cobalt_dawn: {
    id: 'cobalt_dawn',
    label: 'Cobalt Dawn',
    shadowHex: '#2E476B',
    midHex: '#7A7385',
    highlightHex: '#F2B58D',
    sunHex: '#F2B58D',
    skyHex: '#2E476B',
    defaultStrength: 0.78,
  },
  ochre_heat: {
    id: 'ochre_heat',
    label: 'Ochre Heat',
    shadowHex: '#3B1F14',
    midHex: '#8E5225',
    highlightHex: '#D99B52',
    sunHex: '#F5BC68',
    skyHex: '#592E18',
    defaultStrength: 0.8,
  },
  crimson_dusk: {
    id: 'crimson_dusk',
    label: 'Crimson Dusk',
    shadowHex: '#2B0608',
    midHex: '#7D1010',
    highlightHex: '#D61A10',
    sunHex: '#F24D2E',
    skyHex: '#630E0E',
    defaultStrength: 0.84,
  },
  night_campfire: {
    id: 'night_campfire',
    label: 'Night Campfire',
    shadowHex: '#0B1226',
    midHex: '#1D3557',
    highlightHex: '#4EE2FF',
    sunHex: '#63E8FF',
    skyHex: '#0B1226',
    defaultStrength: 0.82,
  },
};

export const NANNUFLAY_DUOTONE_LIST: NannuflayDuotonePreset[] = [
  NANNUFLAY_DUOTONE_PRESETS.cobalt_dawn,
  NANNUFLAY_DUOTONE_PRESETS.ochre_heat,
  NANNUFLAY_DUOTONE_PRESETS.crimson_dusk,
  NANNUFLAY_DUOTONE_PRESETS.night_campfire,
];

/**
 * Pass C — Unified Cinema Color-Grading, Warm/Cool Split-Tone LUT, Nànnuflày Duotone LUT,
 * Cold-Press Paper Grain, Archival Dust & GPU Blue-Noise Dithering Pass.
 *
 * Applies one cohesive filmic finish across ALL visual mediums simultaneously:
 *  1) Opaque 3D Ligne Claire cel architecture (Pass A)
 *  2) 12fps Layered SVG Puppets (Pass A)
 *  3) Flow Horizon Cyclorama (Pass A, Sobel Ink skipped)
 *  4) Depth-tested `@sparkjsdev/spark` Gaussian Splats (Pass B)
 *
 * Includes ACES Filmic tone mapping, warm amber/cool indigo editorial LUT, switchable
 * Nànnuflày duotone grade presets, deterministic 12fps cold-press paper grain, and
 * triangular-PDF blue-noise dithering calibrated to 8-bit or 10-bit mastering bit depth.
 */
export const UnifiedCinemaGradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uResolution: { value: new THREE.Vector2(1280, 720) },
    uFrameIndex: { value: 0.0 },
    uDustIntensity: { value: 0.45 },
    uVignetteStrength: { value: 0.22 },
    uExposure: { value: 1.04 },
    /** Warm/Cool LUT strength in [0..1] unifying 3D cel, SVG puppets, and Gaussian Splats. */
    uLutStrength: { value: 0.52 },
    /** Warm highlight tint (golden ochre) & cool shadow tint (indigo slate) for the shared LUT. */
    uWarmTint: { value: new THREE.Color(0xffd6a3) },
    uCoolTint: { value: new THREE.Color(0x6d84b8) },
    /** Nànnuflày duotone LUT strength [0..1] (0 = off / classic Ligne Claire). */
    uDuotoneStrength: { value: 0.0 },
    uDuotoneShadow: { value: new THREE.Color('#2E476B') },
    uDuotoneMid: { value: new THREE.Color('#7A7385') },
    uDuotoneHighlight: { value: new THREE.Color('#F2B58D') },
    /** Lantern / VO warmth modulation driven by audio-envelope JSON. */
    uLanternWarmth: { value: 0.0 },
    /** Quantization bit depth for GPU blue-noise dithering (255.0 for 8-bit, 1023.0 for 10-bit). */
    uDitherSteps: { value: 255.0 },
    /** Pass-through flag for raw debug buffers (normals/depth/sobel_ink/velocity). */
    uBypassGrade: { value: 0 },
    /** Deterministic shot transition uniforms (0=none, 1=whip_pan, 2=cross_dissolve, 3=flash_cut). */
    tTransitionFrom: { value: null as THREE.Texture | null },
    uTransitionMode: { value: 0 },
    uTransitionProgress: { value: 1.0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
    }
  `,
  fragmentShader: /* glsl */ `
    precision highp float;

    uniform sampler2D tDiffuse;
    uniform vec2 uResolution;
    uniform float uFrameIndex;
    uniform float uDustIntensity;
    uniform float uVignetteStrength;
    uniform float uExposure;
    uniform float uLutStrength;
    uniform vec3 uWarmTint;
    uniform vec3 uCoolTint;
    uniform float uDuotoneStrength;
    uniform vec3 uDuotoneShadow;
    uniform vec3 uDuotoneMid;
    uniform vec3 uDuotoneHighlight;
    uniform float uLanternWarmth;
    uniform float uDitherSteps;
    uniform int uBypassGrade;
    uniform sampler2D tTransitionFrom;
    uniform int uTransitionMode;
    uniform float uTransitionProgress;

    varying vec2 vUv;

    float hash12( vec2 p ) {
      vec3 p3 = fract( vec3( p.xyx ) * 0.1031 );
      p3 += dot( p3, p3.yzx + 33.33 );
      return fract( ( p3.x + p3.y ) * p3.z );
    }

    // High-frequency triangular-PDF blue-noise approximation (Interleaved Gradient Noise + R2 quasirandom)
    // Eliminates low-frequency luminance banding in dark indigo shadows on YouTube 8-bit/10-bit encodes.
    float interleavedGradientNoise( vec2 px ) {
      vec3 magic = vec3( 0.06711056, 0.00583715, 52.9829189 );
      return fract( magic.z * fract( dot( px, magic.xy ) ) );
    }

    vec3 blueNoiseDitherTriangular( vec2 px, float frameIdx ) {
      float f = mod( frameIdx, 64.0 );
      vec2 jitter = vec2( f * 5.588238, f * 7.123456 );
      float n0 = interleavedGradientNoise( px + jitter );
      float n1 = interleavedGradientNoise( px + jitter + vec2( 19.0, 37.0 ) );
      float n2 = interleavedGradientNoise( px + jitter + vec2( 43.0, 11.0 ) );
      // Convert uniform [0,1] pair into triangular [-1, +1] blue-noise PDF per RGB channel
      vec3 tri = vec3( n0 + n1 - 1.0, n1 + n2 - 1.0, n2 + n0 - 1.0 );
      return tri / max( 64.0, uDitherSteps );
    }

    // ACES Filmic Narkowicz approximation in linear HDR space
    vec3 acesFilmicToneMap( vec3 x ) {
      const float a = 2.51;
      const float b = 0.03;
      const float c = 2.43;
      const float d = 0.59;
      const float e = 0.14;
      return clamp( ( x * ( a * x + b ) ) / ( x * ( c * x + d ) + e ), 0.0, 1.0 );
    }

    // Exact linear-to-sRGB transfer function
    vec3 linearToSrgbExact( vec3 lin ) {
      vec3 lo = lin * 12.92;
      vec3 hi = 1.055 * pow( max( lin, vec3( 0.0 ) ), vec3( 1.0 / 2.4 ) ) - 0.055;
      return mix( lo, hi, step( vec3( 0.0031308 ), lin ) );
    }

    void main() {
      vec4 src = texture2D( tDiffuse, vUv );
      if ( uBypassGrade == 1 ) {
        gl_FragColor = vec4( clamp( src.rgb, 0.0, 1.0 ), 1.0 );
        return;
      }

      // Optional horizontal directional motion smear during Whip Pan transition
      vec3 baseRgb = src.rgb;
      if ( uTransitionMode == 1 && uTransitionProgress < 0.999 ) {
        float whipAmt = pow( 1.0 - clamp( uTransitionProgress, 0.0, 1.0 ), 1.7 );
        float blurSpan = whipAmt * 0.065;
        vec3 acc = baseRgb * 0.28;
        acc += texture2D( tDiffuse, vec2( clamp( vUv.x - blurSpan * 0.5, 0.001, 0.999 ), vUv.y ) ).rgb * 0.22;
        acc += texture2D( tDiffuse, vec2( clamp( vUv.x + blurSpan * 0.5, 0.001, 0.999 ), vUv.y ) ).rgb * 0.22;
        acc += texture2D( tDiffuse, vec2( clamp( vUv.x - blurSpan, 0.001, 0.999 ), vUv.y ) ).rgb * 0.14;
        acc += texture2D( tDiffuse, vec2( clamp( vUv.x + blurSpan, 0.001, 0.999 ), vUv.y ) ).rgb * 0.14;
        baseRgb = acc;
      }

      vec3 col = max( baseRgb, vec3( 0.0 ) ) * ( uExposure + uLanternWarmth * 0.06 );

      // 1) Shared Warm/Cool Editorial Split-Tone LUT (unifies 3D Cel, 2D SVG Puppets & Gaussian Splats)
      if ( uLutStrength > 0.001 ) {
        float luma = dot( col, vec3( 0.2126, 0.7152, 0.0722 ) );
        float shadowMask = 1.0 - smoothstep( 0.04, 0.42, luma );
        float highMask = smoothstep( 0.32, 1.15, luma );
        vec3 graded = col;
        // Cool indigo lift in deep shadows + warm amber/ochre golden roll in mid-highlights
        graded *= mix( vec3( 1.0 ), uCoolTint * 1.18, shadowMask * 0.26 * uLutStrength );
        graded *= mix( vec3( 1.0 ), uWarmTint * 1.04, highMask * ( 0.22 + uLanternWarmth * 0.12 ) * uLutStrength );
        // Gentle S-curve film contrast in linear space before ACES
        graded = mix( col, graded, clamp( uLutStrength, 0.0, 1.0 ) );
        col = max( graded, vec3( 0.0 ) );
      }

      // 2) ACES Filmic Tone Mapping (linear HDR -> [0..1] display-referred linear)
      col = acesFilmicToneMap( col );

      // 2b) Optional Nànnuflày Duotone Grade LUT (applied uniformly across 3D sets + Flow horizon)
      if ( uDuotoneStrength > 0.001 ) {
        float rawLuma = clamp( dot( col, vec3( 0.2126, 0.7152, 0.0722 ) ), 0.0, 1.0 );
        // Expressive graphic-novel tonal curve: rich crushed dark silhouettes + luminous highlights
        float t = smoothstep( 0.02, 0.96, pow( rawLuma, 0.82 ) );
        vec3 lowBand = mix( uDuotoneShadow * 0.65, uDuotoneMid, smoothstep( 0.0, 0.52, t ) );
        vec3 duo = mix( lowBand, uDuotoneHighlight * 1.18, smoothstep( 0.42, 1.0, t ) );
        // Preserve crisp emissive gold / cyan sparkle accents at high luminance while keeping duotone cohesion
        float emissivePreserve = smoothstep( 0.76, 0.98, rawLuma ) * 0.42;
        float effStrength = clamp( uDuotoneStrength, 0.0, 1.0 ) * ( 1.0 - emissivePreserve );
        // Preserve deep ink blacks cleanly so Sobel linework never washes out
        float inkProtect = smoothstep( 0.015, 0.09, rawLuma );
        vec3 tintedInk = mix( uDuotoneShadow * 0.18, duo, inkProtect );
        col = mix( col, tintedInk, effStrength );
      }

      // 3) Subtle deterministic 12fps cold-press paper grain & archival film dust
      if ( uDustIntensity > 0.001 ) {
        float steppedT = floor( uFrameIndex * 0.5 );
        vec2 grainCoord = floor( vUv * uResolution * 0.5 );
        float grain = ( hash12( grainCoord + steppedT * 17.3 ) - 0.5 ) * 0.038 * uDustIntensity;
        col += vec3( grain * 1.05, grain * 0.98, grain * 0.88 );

        vec2 speckCell = floor( vUv * vec2( 78.0, 44.0 ) );
        vec2 speckLocal = fract( vUv * vec2( 78.0, 44.0 ) ) - 0.5;
        float cellRand = hash12( speckCell + vec2( steppedT * 11.7, steppedT * 5.3 ) );
        if ( cellRand > 0.9955 ) {
          float dist = length( speckLocal );
          float dotMask = smoothstep( 0.22, 0.04, dist ) * uDustIntensity;
          if ( fract( cellRand * 91.3 ) > 0.42 ) {
            col += vec3( 0.28, 0.22, 0.15 ) * dotMask * 0.5;
          } else {
            col *= ( 1.0 - dotMask * 0.32 );
          }
        }
      }

      // 4) Soft cinematic edge framing vignette
      vec2 centered = vUv - 0.5;
      float vig = 1.0 - dot( centered, centered ) * uVignetteStrength * 1.55;
      col *= clamp( vig, 0.74, 1.0 );

      // 5) Convert linear -> sRGB and apply GPU Blue-Noise Triangular Dithering (anti-banding!)
      vec3 srgb = linearToSrgbExact( clamp( col, 0.0, 1.0 ) );

      // 5b) Deterministic Cross-Dissolve (0.3s) & Flash Cut final composite
      if ( uTransitionMode == 2 && uTransitionProgress < 0.999 ) {
        vec3 prevSrgb = texture2D( tTransitionFrom, vUv ).rgb;
        float mixT = smoothstep( 0.0, 1.0, clamp( uTransitionProgress, 0.0, 1.0 ) );
        srgb = mix( prevSrgb, srgb, mixT );
      } else if ( uTransitionMode == 3 && uTransitionProgress < 0.999 ) {
        float flash = pow( 1.0 - clamp( uTransitionProgress, 0.0, 1.0 ), 2.1 );
        vec3 flashCol = mix( vec3( 1.0, 0.96, 0.86 ), vec3( 1.0 ), 0.45 );
        srgb = mix( srgb, flashCol, clamp( flash * 0.92, 0.0, 1.0 ) );
      }

      vec2 px = vUv * uResolution;
      srgb = clamp( srgb + blueNoiseDitherTriangular( px, uFrameIndex ), 0.0, 1.0 );

      gl_FragColor = vec4( srgb, 1.0 );
    }
  `,
};

/** Alias preserved for backward compatibility with earlier Phase 1–5 callers. */
export const FilmDustOverlayShader = UnifiedCinemaGradeShader;

export function createSobelInkPass(width: number, height: number): ShaderPass {
  const pass = new ShaderPass(SobelInkShader);
  pass.uniforms.uResolution.value.set(width, height);
  return pass;
}

export function createFilmDustOverlayPass(width: number, height: number): ShaderPass {
  const pass = new ShaderPass(UnifiedCinemaGradeShader);
  pass.uniforms.uResolution.value.set(width, height);
  return pass;
}
