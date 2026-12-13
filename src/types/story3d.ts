import type { MoroccanStyleControls } from '../styles/moroccan-kitchen-stopmo/controls';
import type { FlowScenePack } from '../api/flowPackClient';
import type { CaptionCue, CaptionStyleConfig } from '../captions/captionStyle';
import type { RelitLookConfig } from '../styles/relit-chiaroscuro/lookDevConfig';
import type {
  FlowSceneSequenceItem,
  SaharaNocturneConfig,
} from '../styles/sahara-nocturne/moodPresets';

export type EasingName =
  | 'linear'
  | 'easeInOutCubic'
  | 'easeOutExpo'
  | 'easeInOutQuart'
  | 'easeOutBack';

export type StyleMode =
  | 'cel-comic'
  | 'flat-lowpoly'
  | 'stylized-3d'
  | 'high-contrast-noir'
  | 'coral_comic'
  | 'ink_hatching'
  | 'paper_cutout'
  | 'rain_noir_iso'
  | 'low_poly_editorial'
  | 'clay_stopmotion'
  | 'paper_diorama'
  | 'blueprint_cad'
  | 'moroccan-kitchen-stopmo'
  | 'relit-chiaroscuro'
  | 'sahara-nocturne';

export type CreativeIntentCategory =
  | 'establish_hook'
  | 'escalation_tension'
  | 'turn_reveal'
  | 'payoff_close'
  | 'reuse_evolution';

export type HeadTreatment =
  | 'stylized_eyes'
  | 'noir_shadow'
  | 'clean_mask'
  | 'glow_visor';

export type ModularShellArchetype =
  | 'corridor'
  | 'room'
  | 'street'
  | 'outdoor_ground';

export type EnvironmentArchetype =
  | 'european_quay'
  | 'metro_overpass'
  | 'desert_ruins'
  | 'studio_plaza'
  | ModularShellArchetype;

export type CharacterArchetype3D =
  | 'investigator'
  | 'courier'
  | 'scholar'
  | 'presenter';

export type ActorMotionMode =
  | 'idle'
  | 'walk'
  | 'sprint'
  | 'raise_prop'
  | 'gesture'
  | 'turn_watch'
  | 'seated';

export type PropKind =
  | 'crates'
  | 'streetlamp'
  | 'obelisk'
  | 'brazier'
  | 'bar_columns'
  | 'dispatch_desk'
  | 'arch_gate'
  | 'tagine'
  | 'tagine_cutaway'
  | 'skillet_pan'
  | 'stock_pot'
  | 'copper_pot'
  | 'ceramic_pot'
  | 'cutting_board'
  | 'whole_onion'
  | 'diced_onion'
  | 'whole_tomato'
  | 'diced_tomato'
  | 'whole_garlic'
  | 'diced_garlic'
  | 'kefta_meatballs'
  | 'glossy_eggs'
  | 'olive_oil_pour'
  | 'simmering_broth'
  | 'pasta_nest'
  | 'spice_garnish'
  | 'spice_pinch_bowl'
  | 'ceramic_spice_bowl'
  | 'organic_food_fallback'
  | 'parametric_moroccan_prop';

export type FrameGuideMode = 'full' | '9:16' | '16:9';

export type ChannelId =
  | 'cel_comic'
  | 'night_noir'
  | 'bright_explainer'
  | 'historical_doc'
  | 'blocky_voxel'
  | 'scifi_signal'
  | 'true_crime'
  | 'finance_brief'
  | 'myth_lore'
  | 'mystery_urban'
  | 'coral_comic'
  | 'rain_noir_iso'
  | 'shorts_kinetic_v1'
  | 'longform_cinema_v1'
  | 'low_poly_editorial'
  | 'clay_stopmotion'
  | 'paper_diorama'
  | 'blueprint_cad'
  | 'moroccan-kitchen-stopmo'
  | 'relit-chiaroscuro'
  | 'sahara-nocturne';

export const ENGINE_VERSION = '2.0.0' as const;
export const TIMELINE_SCHEMA_VERSION = 2 as const;

export type ShotSize = 'ECU' | 'CU' | 'MCU' | 'MS' | 'MWS' | 'WS' | 'EWS' | 'INSERT';

export type BeatRoleTag =
  | 'hook'
  | 'claim'
  | 'example'
  | 'contrast'
  | 'payoff'
  | 'transition'
  | 'question'
  | 'list-item';

export type DofDebugViewMode = 'final' | 'depth' | 'coc' | 'layerMask' | 'parallax';

export type CameraFeelPreset =
  | 'dolly_push_settle'
  | 'parallax_orbit'
  | 'truck_lateral'
  | 'crane_rise'
  | 'handheld_doc'
  | 'whip_pan_blur'
  | 'dolly_zoom';

export interface RackFocusKeyframe {
  targetPos: [number, number, number];
  startU: number;
  endU: number;
}

/** Physical thin-lens camera parameters in metric units (1 scene unit = 1 meter). */
export interface PhysicalCameraConfig {
  focalLengthMm: number; // Preferred 24-50mm for hero shots
  sensorWidthMm: number; // Default 36mm full-frame
  fStop: number; // e.g. 1.8 (close), 4.0 (medium), 8.0 (wide)
  focusDistanceM?: number; // Explicit override; otherwise auto-tracked to hero
  maxCoCPx?: number; // Max blur disc radius in pixels (default 18)
  rackFocusTo?: RackFocusKeyframe;
}

export interface EngineFeatureFlags {
  physicalDof: boolean;
  autoFocusTracking: boolean;
  tightNearFarFitting: boolean;
  threeLayerStaging: boolean;
  cameraFeel: boolean;
  depthVariableOutlines: boolean;
  layerValueSeparation: boolean;
  midgroundAtmosphere: boolean;
  parallaxBackgroundCards: boolean;
  shotGrammar: boolean;
  audioFirstPacing: boolean;
  loopFriendlyShorts: boolean;
  reducedFlash: boolean;
  /** Feature flag gating the rain_noir_iso orthographic painterly noir style plug-in. */
  rainNoirIsoStyle?: boolean;
  /** Feature flag gating the Authentic 2.5D Pixel Rendering Engine (low-res NearestFilter RT, stepped shading, sub-pixel camera snap, planar wet reflections). */
  pixelArt25D?: boolean;
  /** Internal low-res render target base resolution (384 or 480). Default: 384. */
  pixelArtResolution?: number;
}

export interface ChannelQaThresholds {
  minFlatnessScore: number;
  minDepthBandPct: number;
  minSharpnessRatio: number;
  minParallaxRatio: number;
  minValueSeparation: number;
  minKeyFillRatio: number;
  minFocusHitRate: number;
}

export interface ChannelDnaProfile {
  profileVersion: string;
  features: EngineFeatureFlags;
  dofByShotSize: Record<ShotSize, { focalLengthMm: number; fStop: number }>;
  qaThresholds: ChannelQaThresholds;
  styleFingerprint: {
    targetContrastRatio: number;
    lineWeightPx: number;
    grainLevel: number;
    warmForegroundBias: number;
    coolBackgroundBias: number;
  };
}

export interface StructuredValidationError {
  code: string;
  shotId: string;
  severity: 'error' | 'warn' | 'info';
  message: string;
  suggestedFix: string;
}

export interface CameraPose {
  pos: [number, number, number];
  target: [number, number, number];
}

export type CharacterPaletteRole =
  | 'primary'
  | 'secondary'
  | 'accent'
  | 'skin'
  | 'hair'
  | 'trim'
  | 'boot'
  | 'metal'
  | 'emissive';

export type CharacterBuildKind = 'lean' | 'average' | 'broad' | 'compact';

export type CharacterPoseSet = 'standing' | 'seated' | 'walking' | 'running';

/** Style-independent specification of WHAT a character is (never how it is drawn). */
export interface CharacterSpec {
  id: string;
  role: CharacterArchetype3D;
  outfitPieces: string[];
  headwear: 'fedora' | 'newsboy_cap' | 'hood' | 'hair_quiff' | 'none';
  heldProps: Array<'lantern' | 'briefcase' | 'scroll' | 'umbrella' | 'cigarette' | 'none'>;
  build: CharacterBuildKind;
  poseSet: CharacterPoseSet;
  paletteRoles: {
    primary: CharacterPaletteRole;
    secondary: CharacterPaletteRole;
    accent: CharacterPaletteRole;
    skin: CharacterPaletteRole;
    hair: CharacterPaletteRole;
  };
  seed: number;
}

export interface ActorPlacement {
  id: string;
  archetype: CharacterArchetype3D;
  startPos: [number, number, number];
  endPos: [number, number, number];
  facingRad: number;
  motion: ActorMotionMode;
  prop?: 'lantern' | 'briefcase' | 'scroll' | 'umbrella' | 'none';
  /** Optional style-independent CharacterSpec preserved identically across style switches. */
  characterSpec?: CharacterSpec;
  /** Optional real .glb / pre-built 3D asset URL or registered assetId loaded first before procedural fallback. */
  glbAssetUrl?: string;
}

export type WorldEntityKind =
  | 'train'
  | 'car'
  | 'truck'
  | 'boat'
  | 'streetlamp'
  | 'bench';

export type WorldInfrastructureKind =
  | 'rails'
  | 'gravel_bed'
  | 'road_lane'
  | 'water_plane'
  | 'sidewalk_edge';

export type SurfaceLockType =
  | 'rail_spline'
  | 'road_spline'
  | 'water_surface'
  | 'ground';

export interface WorldEntityPlacement {
  id: string;
  kind: WorldEntityKind;
  /** Ordered 3D control points defining the entity's spline/path (min 2 points, or 1 point for static ground entities). */
  spline: Array<[number, number, number]>;
  /** Override clearance width in meters; defaults to WORLD_ENTITY_RULES[kind].clearanceWidth. */
  clearanceWidth?: number;
  surfaceLock?: SurfaceLockType;
}

export interface SpawnedInfrastructure {
  id: string;
  kind: WorldInfrastructureKind;
  forEntityId: string;
  surfaceLock: SurfaceLockType;
  spline: Array<[number, number, number]>;
  width: number;
  /** Deterministic spawn order strictly preceding buildings, props, and characters. */
  spawnOrder: number;
}

export interface WorldBuildingObstacle {
  id: string;
  label?: string;
  pos: [number, number, number];
  /** [width, height, depth] in meters, bottom grounded at y = 0. */
  size: [number, number, number];
  rotY?: number;
  hidden?: boolean;
}

export type CameraCouplingMode =
  | 'parallel_track'
  | 'chase_follow'
  | 'lead_backtrack';

export interface CameraCouplingConfig {
  mode: CameraCouplingMode;
  /** Optional actor ID to couple to; defaults to beat.actors[0]. */
  actorId?: string;
  /** Optional custom [lateral/x, height/y, longitudinal/z] camera offset in actor-relative frame. */
  offset?: [number, number, number];
  /** Subtle look-ahead distance along the character's velocity direction (meters). */
  leadAmount?: number;
  /** Subtle seeded lateral/vertical drift amplitude (meters). */
  driftAmplitude?: number;
  /** Damping factor for chase_follow mode (higher = tighter follow). */
  damping?: number;
  /** Vertical target height offset above character root y (default 1.35m chest/head). */
  targetHeightOffset?: number;
  /** Viewport aspect ratio used for sightline/framing math (default 9/16 or 16/9). */
  aspect?: number;
}

export interface PropPlacement {
  id: string;
  kind: PropKind;
  pos: [number, number, number];
  rotY?: number;
  scale?: number;
  /** Optional real .glb / pre-built 3D asset URL or registered assetId loaded first before procedural fallback. */
  glbAssetUrl?: string;
  /** Optional explicit half-extents [hx, hy, hz] in meters for custom procedural obstacles. */
  boundsHalfExtents?: [number, number, number];
  /** Optional flag marking a prop intended as an edge foreground DoF framing element. */
  isForegroundDof?: boolean;
  /** Hidden by Smart Sightline Guard if lateral push-out could not clear the hero sightline cone. */
  hidden?: boolean;
  /** Optional culinary ingredient label (used for deterministic smart-fallback tint & seeding). */
  ingredientLabel?: string;
  /** Optional explicit hex tint color (e.g. '#d97724') for organic food fallback or custom sauce/broth hue. */
  tintHex?: string;
  /** Optional ingredient state transition for Recipe-to-Video timelines. */
  foodState?: 'whole' | 'diced' | 'simmering';
  /** Optional cookware lid pose override for tagine/pot props. */
  lidPose?: 'closed' | 'offset' | 'open';
  /** Optional Saved Prop Library ID when reused from `moroccan_saved_props_v1`. */
  savedPropId?: string;
  /** Optional parametric 50-prop catalog archetype (e.g. 'eggplant', 'tea_glass', 'shrimp'). */
  catalogArchetype?: string;
  /** Optional secondary/accent hex color for 2-tone props (e.g. eggplant flesh, lemon pith). */
  secondaryTintHex?: string;
  /** Optional saved PBR material & bump parameters persisted in the Saved Prop Library. */
  materialParams?: {
    roughness?: number;
    clearcoat?: number;
    bumpScale?: number;
    bumpSeed?: number;
  };
}

export type WeatherParticleType = 'none' | 'rain' | 'snow' | 'dust';

export type AtmosphereMood =
  | 'clear'
  | 'mist'
  | 'noir_storm'
  | 'golden_haze'
  | 'amber_dust';

export type BeatBurstEffect =
  | 'none'
  | 'impact_flash'
  | 'speed_lines'
  | 'radial_pulse'
  | 'chromatic_hit';

export interface BeatLightingConfig {
  keyColor: string;
  keyIntensity: number;
  keyAzimuthDeg: number; // -180..180
  keyElevationDeg: number; // 10..85
  fillColor: string;
  ambientFill: number; // 0..2.5
  rimColor: string;
  rimAngleDeg: number; // -180..180
  rimIntensity: number; // 0..3.0
  shadowContrast: number; // 0.4..2.0
}

export interface BeatWeatherConfig {
  particleType: WeatherParticleType;
  particleIntensity: number; // 0..1
  fogDensity: number; // 0..0.07
  fogColor: string;
  windSpeed: number; // 0..2.5
  windAngleDeg: number; // -45..45
  atmosphereMood: AtmosphereMood;
}

export interface BeatVfxConfig {
  shakeIntensity: number; // 0..1.5
  whipPanBlur: number; // 0..1
  dofBlur?: number; // 0..1 shallow depth-of-field / background bokeh strength
  filmGrain: boolean;
  grainAmount: number; // 0..1
  halftonePrint: boolean;
  vignette: boolean;
  beatBurst: BeatBurstEffect;
  burstIntensity: number; // 0..1
}

export interface SceneInspectorOverrides {
  lighting: {
    enabled: boolean;
    config: BeatLightingConfig;
  };
  weather: {
    enabled: boolean;
    config: BeatWeatherConfig;
  };
  vfx: {
    enabled: boolean;
    config: BeatVfxConfig;
  };
}

export interface UniversalBeat {
  id: string;
  title: string;
  shotLabel: string;
  startSec: number;
  endSec: number;
  environment: EnvironmentArchetype;
  actors: ActorPlacement[];
  props: PropPlacement[];
  cameraStart: CameraPose;
  cameraEnd: CameraPose;
  fov: number;
  fovEnd?: number;
  easing: EasingName;
  shake: number; // 0..1 deterministic handheld micro-shake
  caption: string[]; // array of 2-4 word micro-chunks synced across beat duration
  highlightWords?: string[];
  setPieceProgress?: [number, number]; // e.g., tram travel or monument rise
  creativeIntent?: string; // concise director prompt preserving dramatic purpose across camera moves
  intentCategory?: CreativeIntentCategory;
  transitionType?: 'cut' | 'whip-pan' | 'match-cut';
  vaultSceneId?: string;
  /** Semantic world entities (train, car, truck, boat, streetlamp, bench) governed by worldRules.ts. */
  worldEntities?: WorldEntityPlacement[];
  /** Auto-spawned semantic infrastructure (rails, gravel_bed, road_lane, water_plane, sidewalk_edge). */
  infrastructure?: SpawnedInfrastructure[];
  /** Explicit world building footprints checked against vehicle exclusion corridors and sightline cones. */
  buildings?: WorldBuildingObstacle[];
  /** Character-camera speed-matching coupling configuration. */
  cameraCoupling?: CameraCouplingConfig;
  lighting?: Partial<BeatLightingConfig>;
  weather?: Partial<BeatWeatherConfig>;
  vfx?: Partial<BeatVfxConfig>;
  /** V2 Director, Physical Camera & Pacing metadata (all optional for full v1 backwards compatibility). */
  shotSize?: ShotSize;
  beatRole?: BeatRoleTag;
  physicalCamera?: PhysicalCameraConfig;
  cameraFeelPreset?: CameraFeelPreset;
  chapterTitle?: string;
  retentionInterrupt?: boolean;
  audioCutSnapSec?: number;
  jlCutFrames?: number;
  emphasisPunchPct?: number;
  mutationSeed?: number;
  /** Optional Recipe-to-Video stage classification for auto-SFX & motion binding. */
  recipeStage?: 'prep' | 'oil_base' | 'cook_simmer' | 'garnish_serve';
  /** Optional clean beginner cooking rule overlay shown on Plate/Garnish beats in Stage & MP4 export. */
  beginnerRule?: string;
  /** Structured YouTube Shorts safe-zone recipe text overlay (max 1 headline or 2 pills at a time). */
  recipeOverlay?: RecipeBeatOverlay;
}

export type RecipeHeatLevel = 'low' | 'medium' | 'high';

export interface RecipeIngredientPill {
  /** Short ratio label, e.g. "1 Onion", "2 Tomatoes", "300g Kefta". */
  label: string;
  /** Optional deterministic swatch dot tint (e.g. "#c85a7c"). */
  dotColor?: string;
  /** Beat-relative spawn delay in seconds for 12fps kinetic pop. */
  spawnOffsetSec: number;
  /** Exact spawned prop placement ID (strictly binds callout to a live visible Three.js Object3D). */
  targetPropId?: string;
  /** Optional semantic 3D prop key (e.g. 'onion', 'kefta', 'tomato', 'egg', 'spices') for live projection. */
  anchorKey?: string;
}

export type RecipeBeatOverlay =
  | {
      kind: 'hook_title';
      title: string;
      subtitle: string;
      /** Beat duration in seconds (default 4.0) used to time clean 12fps slide-out at duration - 0.2s. */
      durationSec?: number;
    }
  | {
      kind: 'ingredient_pills';
      /** Strictly capped to max 2 callouts on screen simultaneously. */
      pills: RecipeIngredientPill[];
    }
  | {
      kind: 'heat_timer';
      heat: RecipeHeatLevel;
      label: string;
      /** Optional progress range [start, end] across this beat (defaults to [0, 1]). */
      progressRange?: [number, number];
    }
  | {
      kind: 'takeaway_rule';
      text: string;
    };

export interface UniversalTimeline {
  id: string;
  title: string;
  subtitle: string;
  fps: number;
  seed: number;
  recommendedChannel: ChannelId;
  timeline: UniversalBeat[];
  engineVersion?: string;
  schemaVersion?: number;
  featureFlags?: Partial<EngineFeatureFlags>;
  aspectMode?: '9:16' | '16:9';
  /** Persisted active style plug-in ID and version for project JSON round-trips. */
  styleId?: string;
  styleVersion?: string;
  characterStyleVersion?: string;
  projection?: 'ortho' | 'perspective';
}

export interface ChannelPalette {
  bg: number;
  fogColor: number;
  fogDensity: number;
  keyColor: number;
  keyIntensity: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  rimColor: number;
  rimIntensity: number;
  ground: number;
  sidewalk: number;
  architectureA: number;
  architectureB: number;
  roof: number;
  accent: number;
  windowGlow: number;
  water: number;
  propWood: number;
  propMetal: number;
  actorPrimary: number;
  actorSecondary: number;
  actorTertiary: number;
  actorSkin: number;
  actorTrim: number;
}

export interface StyleModeProfile {
  id: StyleMode;
  label: string;
  shortTag: string;
  shadingSummary: string;
  outlinePass: boolean;
  hullScaleMultiplier: number;
  edgeContoursPass: boolean;
  edgeOpacity: number;
  hatchPass: boolean;
  hatchStrength: number;
  halftonePass: boolean;
  grainPass: boolean;
  grainStrength: number;
  noirVignette: boolean;
  exposure: number;
}

export interface ChannelPreset {
  id: ChannelId;
  number: string;
  name: string;
  category: string;
  featuredSlice: boolean;
  swatchHex: [string, string, string];
  palette: ChannelPalette;
  styleMode: StyleMode;
  outlines: {
    hullThickness: number;
    showEdgeContours: boolean;
    inkColor: number;
  };
  headTreatment: HeadTreatment;
  cameraDefaults: {
    paceMultiplier: number;
    defaultEasing: EasingName;
    shakeMultiplier: number;
    fovBias: number;
  };
  captionStyle: {
    fontFamily: string;
    uppercase: boolean;
    maxWordsPerChunk: number;
    textColor: string;
    highlightColor: string;
    strokeColor: string;
    plateBg: string | null;
  };
  /** Optional v2 Channel DNA feature flags, DoF defaults by shot size, and QA thresholds. */
  channelDna?: ChannelDnaProfile;
}

export interface StyleOverrideState {
  enabled: boolean;
  styleMode: StyleMode;
  outlinePass: boolean;
  outlineThickness: number;
  showEdgeContours: boolean;
  hatchPass: boolean;
  grainPass: boolean;
  headTreatment: HeadTreatment;
  keyWarmth: number;
  shadowCoolness: number;
  maxWordsPerChunk: number;
}

export type CaptionAlign = 'left' | 'center' | 'right';

export type PointCloudMode = 'off' | 'overlay' | 'solo';

export type PointCloudFormation =
  | 'scene_lidar'
  | 'nebula_vortex'
  | 'curl_ribbon'
  | 'depth_strata';

export type PointCloudBlendMode = 'additive' | 'normal';

export interface PointCloudConfig {
  mode: PointCloudMode;
  formation: PointCloudFormation;
  /** 150,000 to 300,000 GPU points. */
  pointCount: number;
  /** Base world scale fed into gl_PointSize = uPointSize * aSize * (350.0 / -mvPosition.z). */
  pointSize: number;
  /** GPU 3D curl-noise displacement amplitude. */
  turbulence: number;
  /** GPU noise field animation speed. */
  noiseSpeed: number;
  /** Spatial frequency of the 3D curl noise field. */
  noiseScale: number;
  /** Fragment radial falloff softness (0.1..1.0). */
  softness: number;
  /** Master volumetric opacity (0.05..1.0). */
  opacity: number;
  /** View-space focal distance for subtle DoF bokeh softening. */
  focusDistance: number;
  /** Additive volumetric glow vs depth-sorted normal splats. */
  blendMode: PointCloudBlendMode;
}

export type ExportResolutionPreset = '720p' | '1080p';

export interface ViewportOptions {
  showCaptions: boolean;
  frameGuide: FrameGuideMode;
  freeLookOrbit: boolean;
  showCameraPath: boolean;
  captionSize: number; // 0.6..1.8 scale multiplier (default 1.0)
  captionPositionY: number; // 10..92 vertical % from top (default 86)
  captionAlign: CaptionAlign;
  pointCloud?: PointCloudConfig;
  dofDebugView?: DofDebugViewMode;
  featureFlagOverrides?: Partial<EngineFeatureFlags>;
  moroccanControls?: MoroccanStyleControls;
  activeFlowPack?: FlowScenePack | null;
  savedFlowPacks?: FlowScenePack[];
  flowSceneSequence?: FlowSceneSequenceItem[];
  relitLook?: RelitLookConfig;
  saharaConfig?: SaharaNocturneConfig;
  captionStyle?: CaptionStyleConfig;
  captionCues?: CaptionCue[];
  masterVolume?: number; // 0..1 master audio gain shared across Stage & Moroccan Foley
  audioMuted?: boolean;
  exportResolution?: ExportResolutionPreset;
  /** Optional direct-uploaded WAV AudioBuffer preferred over procedural audio during MP4 muxing. */
  uploadedAudioBuffer?: AudioBuffer | null;
}

export type LearnedRuleScope =
  | 'camera'
  | 'grounding'
  | 'style'
  | 'caption'
  | 'scene';

export interface LearnedFixRule {
  ruleId: string;
  scope: LearnedRuleScope;
  condition: string;
  fixAction: string;
  sourceBeatOrVideo: string;
  verified: boolean;
  styleMode?: StyleMode | 'any';
  /** Per-style key for Learned Fix Memory isolation across style plug-ins. */
  styleId?: string;
  styleVersion?: string;
  sceneType?: EnvironmentArchetype | 'any';
  createdAt?: string;
}

export interface SceneAssetManifest {
  sceneId: string;
  /** Deterministic style-scoped key: hash(styleId, styleVersion, characterStyleVersion, environment, conditionsBucket, seed). */
  vaultKey?: string;
  styleId?: string;
  styleVersion?: string;
  characterStyleVersion?: string;
  conditionsBucket?: string;
  seed?: number;
  name: string;
  description: string;
  channelId: ChannelId;
  styleMode: StyleMode;
  environment: EnvironmentArchetype;
  tags: string[];
  groundedY0Bounds: {
    minY: number;
    maxY: number;
    verified: boolean;
  };
  actors: ActorPlacement[];
  props: PropPlacement[];
  cameraStart: CameraPose;
  cameraEnd: CameraPose;
  fov: number;
  fovEnd?: number;
  lighting: BeatLightingConfig;
  weather: BeatWeatherConfig;
  vfx: BeatVfxConfig;
  glbAssets?: Array<{ id: string; url: string; kind: 'actor' | 'prop' | 'environment' }>;
  creativeIntent?: string;
  verified: boolean;
  createdAt: string;
}

export type LogicCheckSeverity = 'pass' | 'warn' | 'fail';

export interface LogicCheckItem {
  id: string;
  checkNumber: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
  category:
    | 'Timeline & Beat Bounds'
    | 'Style & Tab Isolation'
    | 'Grounding & Sightline'
    | 'Agent API Contract'
    | 'Reuse-First Vault & Memory'
    | 'Semantic World Rules'
    | 'Vehicle Exclusion Corridor'
    | 'Smart Sightline Guard';
  severity: LogicCheckSeverity;
  title: string;
  detail: string;
  beatId?: string;
  autoFixable?: boolean;
}

export interface LogicCheckerReport {
  timestamp: string;
  passed: boolean;
  blockingCount: number;
  warningCount: number;
  passCount: number;
  checks: LogicCheckItem[];
  matchedVaultScenes: SceneAssetManifest[];
  appliedLearnedRules: LearnedFixRule[];
  heroSightlineBlocked?: boolean;
  worldRulesViolations?: number;
  corridorIntersections?: number;
  structuredErrors?: StructuredValidationError[];
}
