// ============================================================================
// STRATA-NATIVE VOLUMETRICS & ATMOSPHERIC RENDERER CONFIG TYPES
// All features are strictly OFF by default so existing scenes & looks stay
// pixel-for-pixel identical when `look` flags are omitted or false.
// Pure deterministic frame evaluation — zero wall-clock time, zero Math.random.
// ============================================================================

export type VolumetricPresetName =
  | 'underwater_silt'
  | 'dry_dust'
  | 'morning_mist'
  | 'smoke'
  | 'custom';

export type StreakParticlePresetName = 'rain' | 'ash' | 'spray' | 'blown_dust';

/** Step 8: Unified deterministic wind field shared by volumetrics, particles, and foliage/cloth. */
export interface WindFieldConfig {
  enabled?: boolean;
  /** World-space wind direction vector (normalized internally). Default: [1, 0, 0.25]. */
  direction?: [number, number, number];
  /** Base horizontal wind speed in m/s. Default: 3.5. */
  speed?: number;
  /** Deterministic curl/harmonic turbulence strength (0..2). Default: 0.35. */
  turbulence?: number;
  /** Speed increase factor per meter of altitude above ground. Default: 0.08. */
  heightGradient?: number;
  /** Deterministic gust frequency in Hz. Default: 0.22. */
  gustFreq?: number;
}

/** Step 3: Helical wound noise column shape (visual approximation — NOT a fluid simulation). */
export interface HelicalVolumeConfig {
  enabled?: boolean;
  /** World-space base center [x, yBase, z] of the wound column. */
  center?: [number, number, number];
  /** Column height in meters. Default: 14.0. */
  height?: number;
  /** Minimum column radius at the waist in meters. Default: 1.4. */
  waistRadius?: number;
  /** Flared upper radius near top of column in meters. Default: 4.5. */
  flareRadius?: number;
  /** Normalized height [0..1] where the column reaches its narrowest waist. Default: 0.25. */
  waistHeightRatio?: number;
  /** Angular rotation speed in rad/s (driven deterministically by frame time). Default: 1.4. */
  spinSpeed?: number;
  /** Helical angle winding rate in rad per meter of height. Default: 0.65. */
  twistPerMeter?: number;
  /** Radial wall noise perturbation amplitude (0..1). Default: 0.35. */
  wallNoise?: number;
  /** Number of spiral grooves/flutes around the circumference. Default: 4.0. */
  spiralGrooves?: number;
}

/** Step 5: In-volume god rays evaluated inside the volumetric sun shadow march. */
export interface VolumetricGodRaysConfig {
  enabled?: boolean;
  /** Light shaft intensity multiplier (0..3). Default: 1.5. */
  shaftStrength?: number;
  /** World-space direction vector pointing TOWARD the sun. Default: [0.45, 0.4, -0.8]. */
  sunDirection?: [number, number, number];
  /** Hex sun/shaft tint color. Default: '#ffd18a'. */
  sunColor?: string;
  /** Shadow march extinction attenuation scale. Default: 0.85. */
  decay?: number;
}

/** Step 2 + 3 + 4 + 5: Full-screen ray-marched volumetric layer pass. */
export interface VolumetricLayerConfig {
  enabled?: boolean;
  preset?: VolumetricPresetName;
  /** Max front-to-back raymarch steps (default 64). */
  maxSteps?: number;
  /** Optical extinction density coefficient. */
  density?: number;
  /** Hex scattering albedo color. */
  color?: string;
  /** Henyey-Greenstein phase anisotropy g in [-0.9, 0.95]. */
  scattering?: number;
  /** Exponential vertical height falloff (1/m). */
  heightFalloff?: number;
  /** Reference Y altitude for height falloff (m). Default: 0.0. */
  baseHeight?: number;
  /** World-space 3D noise spatial frequency. */
  noiseScale?: number;
  /** Local fallback wind direction when unified WindFieldConfig is off. */
  windDirection?: [number, number, number];
  /** Local fallback wind speed (m/s) when unified WindFieldConfig is off. */
  windSpeed?: number;
  /** World-space AABB min [x, y, z] for empty-space ray skipping. */
  boundsMin?: [number, number, number];
  /** World-space AABB max [x, y, z] for empty-space ray skipping. */
  boundsMax?: [number, number, number];
  /** Step 4: Sample pre-baked 128^3 4-channel tileable 3D noise asset. Default: false. */
  useNoiseVolume?: boolean;
  /** URL of the 128^3 4-channel binary noise volume asset. */
  noiseVolumeUrl?: string;
  /** Step 3: Optional helical wound column shape mode. */
  helical?: HelicalVolumeConfig;
  /** Step 5: Optional in-volume geometry-occluded god rays. */
  godRays?: VolumetricGodRaysConfig;
}

/** Step 6: Halton jitter + shutter-window sub-frame accumulation in float target. */
export interface SubFrameAccumConfig {
  enabled?: boolean;
  /** Number of jittered sub-frames per output frame (1..16; default 1 = off). */
  samples?: number;
  /** Shutter angle in degrees (default 180 = half a frame duration). */
  shutterAngle?: number;
  /** Timeline frame rate (supports 24 and 30 fps cleanly). Default: 24. */
  fps?: number;
}

/** Step 7: Instanced camera-facing streak particles occluded by Step 1 depth-in-alpha. */
export interface StreakParticlesConfig {
  enabled?: boolean;
  preset?: StreakParticlePresetName;
  /** Deterministic instance count (default 1200). */
  count?: number;
  /** Hex streak color. */
  color?: string;
  /** Base opacity (0..1). */
  opacity?: number;
  /** Velocity-to-world-length multiplier (seconds). */
  streakLength?: number;
  /** Minimum screen-space streak width in pixels (default 1.0). */
  minWidthPx?: number;
  /** World-space wrapping volume min [x, y, z]. */
  boundsMin?: [number, number, number];
  /** World-space wrapping volume max [x, y, z]. */
  boundsMax?: [number, number, number];
  /** Base vertical fall/rise speed in m/s (negative = falling). */
  fallSpeed?: number;
  /** Deterministic PRNG seed. */
  seed?: number;
}

/** Master per-shot / per-segment look configuration block (all flags default OFF). */
export interface FilmLookConfig {
  /** Step 1: Write eye-space distance into alpha of float solid render target. Default: false. */
  depthAlpha?: boolean;
  /** Debug visualization for Step 1: display eye-space depth stored in alpha channel. Default: false. */
  depthAlphaDebug?: boolean;
  /** Step 2–5: Ray-marched volumetric pass (mist, dust, silt, smoke, helical, god rays). */
  volumetric?: VolumetricLayerConfig;
  /** Step 6: Sub-frame accumulation for motion blur and anti-aliasing. */
  subFrameAccum?: SubFrameAccumConfig;
  /** Step 7: Instanced camera-facing streak particles depth-occluded against solids. */
  streakParticles?: StreakParticlesConfig;
  /** Step 8: Unified deterministic wind field shared across volume, particles, and foliage/cloth. */
  wind?: WindFieldConfig;
}
