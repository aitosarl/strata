export type AspectRatioMode = '9:16' | '16:9' | '1:1';

export type LightingPresetKey =
  | 'amber_sunset'
  | 'navy_night'
  | 'sodium_rain'
  | 'overcast_slate';

export type EnvironmentKey =
  | 'canal_bridge'
  | 'rain_alley'
  | 'metro_overpass'
  | 'rooftop_chase'
  | 'cafe_noir';

export type CameraMoveType =
  | 'ease_pan'
  | 'crash_zoom'
  | 'dolly_push'
  | 'dutch_rise'
  | 'parallax_orbit';

export type TransitionType =
  | 'none'
  | 'whip_pan_left'
  | 'whip_pan_right'
  | 'match_cut_iris'
  | 'ink_wipe'
  | 'cross_dissolve';

export type CharacterArchetype = 'inspector' | 'courier' | 'informant';
export type HeadAngle = 'three_quarter' | 'profile' | 'front';
export type CharacterPose =
  | 'waiting'
  | 'walking'
  | 'running'
  | 'coat_turn'
  | 'pointing'
  | 'looking_up';
export type CharacterExpression = 'stoic' | 'suspicious' | 'alarmed' | 'grim';
export type CharacterProp = 'cigarette' | 'briefcase' | 'lantern' | 'umbrella' | 'none';
export type MouthViseme = 'closed' | 'A' | 'E' | 'O' | 'M' | 'F';

export type AudioCueType =
  | 'bass_pulse'
  | 'lighter_click'
  | 'chord_sting'
  | 'whip_whoosh'
  | 'footsteps'
  | 'thunder_crack'
  | 'tram_bell'
  | 'clay_clink'
  | 'wood_pop'
  | 'oil_glug'
  | 'sizzle_bed'
  | 'bubble_pop'
  | 'herb_chime';

export type RenderPassMode =
  | 'final'
  | 'ink_only'
  | 'cel_flat'
  | 'hatching'
  | 'depth_planes';

export type CaptionStyleMode = 'comic_kinetic' | 'narration_box' | 'off';

export interface LightingPalette {
  label: string;
  skyTop: string;
  skyMid: string;
  skyHorizon: string;
  farSilhouette: string;
  midArchitecture: string;
  midShadow: string;
  groundBase: string;
  waterBase: string;
  washTop: string;
  washBottom: string;
  rimColor: string;
  lampGlow: string;
  windowGlow: string;
  rainTint: string;
}

export interface PaletteAndStyleConfig {
  name: string;
  version: string;
  seed: number;
  canvas: {
    defaultAspect: AspectRatioMode;
    fps: number;
    boilFps: number;
  };
  ink: {
    color: string;
    outlinePrimary: number;
    outlineCharacter: number;
    outlineDetail: number;
    hatchStroke: number;
    wobbleAmplitude: number;
    wobbleFrequency: number;
    nibOvershoot: number;
    registrationOffsetPx: number;
  };
  shading: {
    hardShadowRatio: number;
    shadowAngleDeg: number;
    rimLightIntensity: number;
    hatchDensity: number;
    paperGrainOpacity: number;
    vignetteStrength: number;
  };
  characters: {
    inspector: {
      coatBase: string;
      coatShadow: string;
      coatHighlight: string;
      hatBase: string;
      hatBand: string;
      skinBase: string;
      skinShadow: string;
      shirtBase: string;
      tieColor: string;
    };
    courier: {
      coatBase: string;
      coatShadow: string;
      coatHighlight: string;
      scarfBase: string;
      scarfShadow: string;
      skinBase: string;
      skinShadow: string;
      hairColor: string;
      bagBase: string;
    };
    informant: {
      coatBase: string;
      coatShadow: string;
      coatHighlight: string;
      skinBase: string;
      skinShadow: string;
      glassesGlare: string;
      umbrellaColor: string;
    };
  };
  lightingPresets: Record<LightingPresetKey, LightingPalette>;
  captions: {
    style: CaptionStyleMode;
    fontFamily: string;
    textColor: string;
    highlightColor: string;
    strokeColor: string;
    boxFill: string;
    boxTextColor: string;
  };
}

export interface CharacterKeyframe {
  id: string;
  archetype: CharacterArchetype;
  x: number;
  y: number;
  zPlane: number;
  scale: number;
  facing: 1 | -1;
  headAngle: HeadAngle;
  pose: CharacterPose;
  expression: CharacterExpression;
  prop: CharacterProp;
  talking: boolean;
}

export interface CameraSpec {
  move: CameraMoveType;
  startX: number;
  endX: number;
  startY: number;
  endY: number;
  startZoom: number;
  endZoom: number;
  tiltDeg: number;
  shakeIntensity: number;
  focalPlane: number;
  dofBlurPx: number;
}

export interface BeatSpec {
  id: string;
  title: string;
  startSec: number;
  durationSec: number;
  environment: EnvironmentKey;
  lightingPreset: LightingPresetKey;
  weather: {
    rainIntensity: number;
    windAngleDeg: number;
    fogDensity: number;
  };
  camera: CameraSpec;
  transitionIn: {
    type: TransitionType;
    durationSec: number;
  };
  characters: CharacterKeyframe[];
  caption: {
    text: string;
    emphasis: string[];
  };
  audioCues: Array<{
    offsetSec: number;
    type: AudioCueType;
    durationSec?: number;
    duckAtSec?: number;
    duckDb?: number;
    gain?: number;
    pan?: number;
  }>;
}

export interface TimelineManifest {
  title: string;
  subtitle: string;
  fps: number;
  aspectRatio: AspectRatioMode;
  audio: {
    bpm: number;
    masterGain: number;
    rainLevel: number;
    scoreLevel: number;
    foleyLevel: number;
  };
  beats: BeatSpec[];
}

export interface RenderOptions {
  passMode: RenderPassMode;
  captionStyle: CaptionStyleMode;
  enableDof: boolean;
  enableGrain: boolean;
  enableBoil: boolean;
  enableCaptions: boolean;
}
