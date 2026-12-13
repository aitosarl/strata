import type {
  BeatLightingConfig,
  BeatVfxConfig,
  BeatWeatherConfig,
  ChannelPreset,
  SceneInspectorOverrides,
  UniversalBeat,
} from '../types/story3d';

export function hexNumberToCss(hex: number): string {
  return `#${(hex & 0xffffff).toString(16).padStart(6, '0')}`;
}

export function cssHexToNumber(css: string, fallback = 0xffffff): number {
  const cleaned = css.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(cleaned)) return fallback;
  return parseInt(cleaned, 16);
}

/** Derives baseline Lighting settings from the active ChannelPreset. */
export function getChannelDefaultLighting(channel: ChannelPreset): BeatLightingConfig {
  if (channel.id === 'moroccan-kitchen-stopmo') {
    return {
      keyColor: '#ffd199', // 3200K warm tungsten key
      keyIntensity: 2.55,
      keyAzimuthDeg: -45,
      keyElevationDeg: 45,
      fillColor: '#dceaff', // 6500K cool daylight fill
      ambientFill: 0.78,
      rimColor: '#ffb866', // Warm amber rim behind tagine
      rimAngleDeg: 170,
      rimIntensity: 1.45,
      shadowContrast: 0.85,
    };
  }
  return {
    keyColor: hexNumberToCss(channel.palette.keyColor),
    keyIntensity: Number(channel.palette.keyIntensity.toFixed(2)),
    keyAzimuthDeg: 38,
    keyElevationDeg: 48,
    fillColor: hexNumberToCss(channel.palette.hemiSky),
    ambientFill: Number(channel.palette.hemiIntensity.toFixed(2)),
    rimColor: hexNumberToCss(channel.palette.rimColor),
    rimAngleDeg: -135,
    rimIntensity: Number(channel.palette.rimIntensity.toFixed(2)),
    shadowContrast: 1.0,
  };
}

/** Derives baseline Weather settings from the active ChannelPreset. */
export function getChannelDefaultWeather(channel: ChannelPreset): BeatWeatherConfig {
  const darkNoir =
    channel.id === 'night_noir' ||
    channel.id === 'true_crime' ||
    channel.id === 'mystery_urban';
  const dusty = channel.id === 'myth_lore' || channel.id === 'historical_doc';

  return {
    particleType: darkNoir ? 'rain' : dusty ? 'dust' : 'none',
    particleIntensity: darkNoir ? 0.55 : dusty ? 0.42 : 0.0,
    fogDensity: channel.palette.fogDensity,
    fogColor: hexNumberToCss(channel.palette.fogColor),
    windSpeed: darkNoir ? 1.15 : 0.45,
    windAngleDeg: darkNoir ? -14 : 6,
    atmosphereMood: darkNoir ? 'noir_storm' : dusty ? 'amber_dust' : 'clear',
  };
}

/** Derives baseline VFX settings for a beat. */
export function getDefaultBeatVfx(beat?: UniversalBeat): BeatVfxConfig {
  return {
    shakeIntensity: beat ? Number(beat.shake.toFixed(2)) : 0.25,
    whipPanBlur: 0.0,
    dofBlur: 0.75,
    filmGrain: false,
    grainAmount: 0.22,
    halftonePrint: false,
    vignette: true,
    beatBurst: 'none',
    burstIntensity: 0.55,
  };
}

/** Creates decoupled initial inspector overrides (all disabled by default). */
export function createDefaultSceneOverrides(
  channel: ChannelPreset,
  beat?: UniversalBeat
): SceneInspectorOverrides {
  return {
    lighting: {
      enabled: false,
      config: getChannelDefaultLighting(channel),
    },
    weather: {
      enabled: false,
      config: getChannelDefaultWeather(channel),
    },
    vfx: {
      enabled: false,
      config: getDefaultBeatVfx(beat),
    },
  };
}

/** Resolves effective Lighting for a beat without touching Weather, VFX, or styleMode. */
export function resolveBeatLighting(
  channel: ChannelPreset,
  beat: UniversalBeat | undefined,
  overrides: SceneInspectorOverrides
): BeatLightingConfig {
  if (overrides.lighting.enabled) {
    return overrides.lighting.config;
  }
  const base = getChannelDefaultLighting(channel);
  return beat?.lighting ? { ...base, ...beat.lighting } : base;
}

/** Resolves effective Weather for a beat without touching Lighting, VFX, or styleMode. */
export function resolveBeatWeather(
  channel: ChannelPreset,
  beat: UniversalBeat | undefined,
  overrides: SceneInspectorOverrides
): BeatWeatherConfig {
  if (overrides.weather.enabled) {
    return overrides.weather.config;
  }
  const base = getChannelDefaultWeather(channel);
  return beat?.weather ? { ...base, ...beat.weather } : base;
}

/** Resolves effective VFX for a beat without touching Lighting, Weather, or styleMode. */
export function resolveBeatVfx(
  beat: UniversalBeat | undefined,
  overrides: SceneInspectorOverrides
): BeatVfxConfig {
  if (overrides.vfx.enabled) {
    return overrides.vfx.config;
  }
  const base = getDefaultBeatVfx(beat);
  return beat?.vfx ? { ...base, ...beat.vfx } : base;
}
