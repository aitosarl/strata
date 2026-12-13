import type * as THREE from 'three';
import type {
  ChannelId,
  ChannelPreset,
  StyleMode,
  UniversalBeat,
  UniversalTimeline,
} from '../types/story3d';
import type { SceneSpec } from '../compiler/sceneAssembler';
import {
  CHANNEL_LIST,
  CHANNEL_PRESETS,
} from '../scene3d/channelPresets';
import {
  CHARACTER_STYLE_VERSION,
  resolveCharacterStyle,
  type CharacterStyle,
} from '../scene3d/characterStyleProfiles';
import { validateTimelineSchema } from '../engine/timelineSchema';

export type TimeOfDayBucket = 'dawn' | 'day' | 'dusk' | 'night' | 'midnight';
export type WeatherBucket = 'clear' | 'overcast' | 'rain' | 'storm' | 'fog' | 'snow';

export interface Conditions {
  timeOfDay: TimeOfDayBucket;
  weather: WeatherBucket;
  intensity: number; // 0..1
  wetness: number; // 0..1
  mood: string;
  lightningEnabled: boolean;
}

export interface ConditionsBeatEntry {
  beatId: string;
  startSec: number;
  endSec: number;
  conditions: Conditions;
  transitionFrames: number;
  autoDetected: boolean;
}

export interface ConditionsTrack {
  defaultConditions: Conditions;
  beats: ConditionsBeatEntry[];
}

export interface EnvironmentKit {
  id: string;
  label: string;
  mappedShells: string[];
  groundType: 'asphalt' | 'cobble' | 'concrete' | 'wet_tile' | 'default';
}

export interface SceneRecipePiece {
  type: string;
  pos: [number, number, number];
  rot: [number, number, number];
  scale: [number, number, number];
  variant: string;
}

export interface SceneRecipe {
  styleId: string;
  styleVersion: string;
  environment: string;
  pieces: SceneRecipePiece[];
  hero: {
    id: string;
    pos: [number, number, number];
    facingRad: number;
  };
  movers: Array<{
    type: string;
    path: Array<[number, number, number]>;
    speed: number;
  }>;
  lights: Array<{
    kind: 'spot' | 'neon' | 'ambient' | 'key';
    color: string;
    intensity: number;
    pos: [number, number, number];
  }>;
}

export type ShotType = 'establish' | 'medium' | 'close' | 'insert' | 'reaction';
export type AspectMode = '9:16' | '16:9';

export interface CameraKeys {
  projection: 'ortho' | 'perspective';
  ortho?: {
    start: { target: [number, number, number]; zoom: number; yaw: number; elev: number };
    end: { target: [number, number, number]; zoom: number; yaw: number; elev: number };
  };
  perspective?: {
    startPos: [number, number, number];
    startTarget: [number, number, number];
    endPos: [number, number, number];
    endTarget: [number, number, number];
    fov: number;
    fovEnd: number;
  };
}

export interface HostRenderCtx {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.Camera;
  width: number;
  height: number;
  frame: number;
  fps: number;
  seed: number;
}

export interface StyleParams {
  rainDensity?: number;
  rainSpeed?: number;
  windSlant?: number;
  wetness?: number;
  neonColor?: string;
  neonFlicker?: number;
  lampIntensity?: number;
  reflectionSmear?: number;
  pixelScale?: number;
  ditherStrength?: number;
  grainStrength?: number;
  bloomStrength?: number;
  exposure?: number;
}

export interface StyleQaGateResult {
  metric: string;
  value: number;
  threshold: number;
  paramToChange: string;
  pass: boolean;
  detail: string;
}

export interface Gate {
  id: string;
  metric: string;
  threshold: number;
  paramToChange: string;
  evaluate?: (ctx: Record<string, unknown>) => StyleQaGateResult;
}

export interface TimelineSchemaValidator {
  safeParse: (input: unknown) => ReturnType<typeof validateTimelineSchema>;
}

/**
 * Canonical Style Plug-In Contract (`src/styles/stylePlugin.ts`).
 * Every selectable render style (all 11+2 wrapped legacy styles plus `rain_noir_iso`)
 * conforms to this contract and renders through the single HOST `WebGLRenderer`.
 */
export interface StylePlugin {
  id: string;
  label: string;
  version: string;
  projection: 'ortho' | 'perspective';
  usesCustomAssembler: boolean;
  parseConditions(script: string, beats: UniversalBeat[]): ConditionsTrack;
  environments: EnvironmentKit[];
  characterStyle: CharacterStyle;
  assembleScene(spec: SceneSpec, cond: Conditions, seed: number): SceneRecipe;
  cameraPresets(shot: ShotType, recipe: SceneRecipe, aspect: AspectMode): CameraKeys;
  applyLook(ctx: HostRenderCtx, cond: Conditions, params: StyleParams): void;
  qaGates(): Gate[];
  timelineSchema: TimelineSchemaValidator;
}

export interface StyleChangedEvent {
  prevStyleId: string;
  nextStyleId: string;
  styleVersion: string;
  characterStyleVersion: string;
  projection: 'ortho' | 'perspective';
}

export type StyleChangedListener = (event: StyleChangedEvent) => void;

/** Feature flags gating newly added style plug-ins without affecting legacy styles. */
export const STYLE_PLUGIN_FEATURE_FLAGS: Record<string, boolean> = {
  rain_noir_iso: true,
};

export const DEFAULT_NIGHT_CLEAR_CONDITIONS: Conditions = {
  timeOfDay: 'night',
  weather: 'clear',
  intensity: 0.25,
  wetness: 0.15,
  mood: 'noir',
  lightningEnabled: false,
};

const timelineSchemaAdapter: TimelineSchemaValidator = {
  safeParse: (input: unknown) => validateTimelineSchema(input),
};

const styleRegistryMap = new Map<string, StylePlugin>();
const styleChangedListeners = new Set<StyleChangedListener>();

export function onStyleChanged(listener: StyleChangedListener): () => void {
  styleChangedListeners.add(listener);
  return () => {
    styleChangedListeners.delete(listener);
  };
}

export function emitStyleChanged(event: StyleChangedEvent): void {
  for (const fn of styleChangedListeners) {
    fn(event);
  }
}

/**
 * Wraps any existing ChannelPreset / StyleMode with zero behavior change to environment,
 * camera, lighting, weather, audio, captions, or export — while providing its dedicated CharacterStyle.
 */
export function createLegacyStylePluginAdapter(preset: ChannelPreset): StylePlugin {
  const { style: characterStyle } = resolveCharacterStyle(preset.id);
  return {
    id: preset.id,
    label: preset.name,
    version: preset.channelDna?.profileVersion ?? '1.0.0',
    projection: 'perspective',
    usesCustomAssembler: false,
    parseConditions: (_script, beats) => ({
      defaultConditions: DEFAULT_NIGHT_CLEAR_CONDITIONS,
      beats: beats.map((b) => ({
        beatId: b.id,
        startSec: b.startSec,
        endSec: b.endSec,
        conditions: { ...DEFAULT_NIGHT_CLEAR_CONDITIONS },
        transitionFrames: 12,
        autoDetected: false,
      })),
    }),
    environments: [
      { id: 'european_quay', label: 'European Quay', mappedShells: ['street'], groundType: 'cobble' },
      { id: 'metro_overpass', label: 'Metro Overpass', mappedShells: ['corridor'], groundType: 'asphalt' },
      { id: 'desert_ruins', label: 'Desert Ruins', mappedShells: ['outdoor_ground'], groundType: 'default' },
      { id: 'studio_plaza', label: 'Studio Plaza', mappedShells: ['room'], groundType: 'concrete' },
    ],
    characterStyle,
    assembleScene: (spec) => ({
      styleId: preset.id,
      styleVersion: preset.channelDna?.profileVersion ?? '1.0.0',
      environment: spec.resolvedEnvironment,
      pieces: spec.props.map((p) => ({
        type: p.kind,
        pos: p.pos,
        rot: [0, p.rotY ?? 0, 0],
        scale: [p.scale ?? 1, p.scale ?? 1, p.scale ?? 1],
        variant: 'default',
      })),
      hero: {
        id: spec.actors[0]?.id ?? 'hero',
        pos: spec.actors[0]?.startPos ?? [0, 0, 0],
        facingRad: spec.actors[0]?.facingRad ?? 0,
      },
      movers: [],
      lights: [],
    }),
    cameraPresets: (_shot, recipe) => ({
      projection: 'perspective',
      perspective: {
        startPos: [-5.4, 2.2, 7.2],
        startTarget: [recipe.hero.pos[0], 1.45, recipe.hero.pos[2]],
        endPos: [-2.2, 1.85, 4.6],
        endTarget: [recipe.hero.pos[0], 1.45, recipe.hero.pos[2]],
        fov: 44,
        fovEnd: 38,
      },
    }),
    applyLook: () => {
      // Legacy styles use existing StoryStage3D forward/DoF pipeline unchanged.
    },
    qaGates: () => [
      {
        id: 'characterStyleMatch',
        metric: 'characterStyleMatch',
        threshold: 1.0,
        paramToChange: 'actor.userData.styleId',
      },
      {
        id: 'noSharedMaterials',
        metric: 'noSharedMaterials',
        threshold: 1.0,
        paramToChange: 'characterStyleMaterials.styleMaterial',
      },
    ],
    timelineSchema: timelineSchemaAdapter,
  };
}

/**
 * Rain Noir Iso Plug-in (`id: 'rain_noir_iso'`, `label: 'Rain Noir Iso'`, `projection: 'ortho'`).
 * Stage 1 wires the registry entry, feature flag, ortho metadata, and realistic simplified CharacterStyle.
 * Stages 2–5 will expand parseConditions, scene kit, ortho camera, and wet-ground/rain look passes cleanly in place.
 */
export function createRainNoirIsoPlugin(): StylePlugin {
  const { style: characterStyle } = resolveCharacterStyle('rain_noir_iso');
  return {
    id: 'rain_noir_iso',
    label: 'Rain Noir Iso',
    version: '1.0.0',
    projection: 'ortho',
    usesCustomAssembler: false, // Enabled in Stage 4 when procedural scene kit ships
    parseConditions: (_script, beats) => ({
      defaultConditions: {
        timeOfDay: 'night',
        weather: 'rain',
        intensity: 0.72,
        wetness: 0.82,
        mood: 'rain_noir',
        lightningEnabled: false,
      },
      beats: beats.map((b) => ({
        beatId: b.id,
        startSec: b.startSec,
        endSec: b.endSec,
        conditions: {
          timeOfDay: 'night',
          weather: 'rain',
          intensity: 0.72,
          wetness: 0.82,
          mood: 'rain_noir',
          lightningEnabled: false,
        },
        transitionFrames: 18,
        autoDetected: true,
      })),
    }),
    environments: [
      { id: 'city_street', label: 'City Street', mappedShells: ['street', 'outdoor_ground'], groundType: 'asphalt' },
      { id: 'alley', label: 'Back Alley', mappedShells: ['street', 'corridor'], groundType: 'cobble' },
      { id: 'rooftop', label: 'Rain Rooftop', mappedShells: ['outdoor_ground'], groundType: 'concrete' },
      { id: 'interior_room', label: 'Noir Room', mappedShells: ['room'], groundType: 'wet_tile' },
      { id: 'corridor', label: 'Metro Corridor', mappedShells: ['corridor'], groundType: 'wet_tile' },
      { id: 'train_platform', label: 'Train Platform', mappedShells: ['corridor', 'street'], groundType: 'concrete' },
    ],
    characterStyle,
    assembleScene: (spec) => ({
      styleId: 'rain_noir_iso',
      styleVersion: '1.0.0',
      environment: spec.resolvedEnvironment,
      pieces: spec.props.map((p) => ({
        type: p.kind,
        pos: p.pos,
        rot: [0, p.rotY ?? 0, 0],
        scale: [p.scale ?? 1, p.scale ?? 1, p.scale ?? 1],
        variant: 'rain_noir',
      })),
      hero: {
        id: spec.actors[0]?.id ?? 'hero',
        pos: spec.actors[0]?.startPos ?? [0, 0, 0],
        facingRad: spec.actors[0]?.facingRad ?? 0.45,
      },
      movers: [],
      lights: [
        { kind: 'spot', color: '#ffb040', intensity: 2.2, pos: [-2.4, 5.4, -1.8] },
        { kind: 'neon', color: '#ff2d95', intensity: 1.9, pos: [3.2, 3.2, -2.5] },
      ],
    }),
    cameraPresets: (shot, recipe, aspect) => {
      const baseZoom =
        shot === 'close' ? 5.2 : shot === 'insert' ? 4.4 : shot === 'medium' ? 7.6 : 10.4;
      const aspectZoom = aspect === '9:16' ? baseZoom * 1.12 : baseZoom;
      const tx = recipe.hero.pos[0];
      const tz = recipe.hero.pos[2];
      return {
        projection: 'ortho',
        ortho: {
          start: { target: [tx, 1.0, tz], zoom: aspectZoom, yaw: 45, elev: 30 },
          end: { target: [tx + 0.6, 1.0, tz - 0.4], zoom: aspectZoom * 0.92, yaw: 45, elev: 30 },
        },
      };
    },
    applyLook: () => {
      // Stage 5 attaches full ortho pixel-snap, 4x4 dither, rain layers, wet ground & reflections.
    },
    qaGates: () => [
      { id: 'characterStyleMatch', metric: 'characterStyleMatch', threshold: 1.0, paramToChange: 'actor.userData.styleId' },
      { id: 'characterStyleDistinct', metric: 'characterStyleDistinct', threshold: 0.14, paramToChange: 'characterStyle.proportions/paletteMap' },
      { id: 'noSharedMaterials', metric: 'noSharedMaterials', threshold: 1.0, paramToChange: 'characterStyleMaterials.styleMaterial' },
      { id: 'characterIdentityStable', metric: 'characterIdentityStable', threshold: 1.0, paramToChange: 'CharacterSpec' },
    ],
    timelineSchema: timelineSchemaAdapter,
  };
}

export function registerStylePlugin(plugin: StylePlugin): void {
  styleRegistryMap.set(plugin.id, plugin);
}

/** Ensures all default legacy adapters + feature-flagged rain_noir_iso are registered. */
function ensureBuiltInPluginsRegistered(): void {
  if (styleRegistryMap.size > 0) return;
  for (const ch of CHANNEL_LIST) {
    if (ch.id === 'rain_noir_iso') {
      registerStylePlugin(createRainNoirIsoPlugin());
    } else {
      registerStylePlugin(createLegacyStylePluginAdapter(ch));
    }
  }
}

export function isStylePluginEnabled(styleId: string): boolean {
  if (styleId in STYLE_PLUGIN_FEATURE_FLAGS) {
    return STYLE_PLUGIN_FEATURE_FLAGS[styleId] === true;
  }
  return true;
}

export function setStylePluginFlag(styleId: string, enabled: boolean): void {
  STYLE_PLUGIN_FEATURE_FLAGS[styleId] = enabled;
}

const STYLE_MODE_TO_PLUGIN_ID: Record<StyleMode, ChannelId> = {
  'cel-comic': 'cel_comic',
  'high-contrast-noir': 'night_noir',
  'flat-lowpoly': 'bright_explainer',
  'stylized-3d': 'historical_doc',
  coral_comic: 'coral_comic',
  ink_hatching: 'myth_lore',
  paper_cutout: 'mystery_urban',
  rain_noir_iso: 'rain_noir_iso',
  low_poly_editorial: 'low_poly_editorial',
  clay_stopmotion: 'clay_stopmotion',
  paper_diorama: 'paper_diorama',
  blueprint_cad: 'blueprint_cad',
  'moroccan-kitchen-stopmo': 'moroccan-kitchen-stopmo',
  'relit-chiaroscuro': 'relit-chiaroscuro',
  'sahara-nocturne': 'sahara-nocturne',
};

export function resolvePluginId(styleOrChannelId: string): string {
  if (styleOrChannelId in CHANNEL_PRESETS) return styleOrChannelId;
  if (styleOrChannelId in STYLE_MODE_TO_PLUGIN_ID) {
    return STYLE_MODE_TO_PLUGIN_ID[styleOrChannelId as StyleMode];
  }
  return styleOrChannelId;
}

export function getStylePlugin(styleOrChannelId: string): StylePlugin | undefined {
  ensureBuiltInPluginsRegistered();
  const resolved = resolvePluginId(styleOrChannelId);
  if (!isStylePluginEnabled(resolved)) return undefined;
  return styleRegistryMap.get(resolved);
}

export function listStylePlugins(): Array<{
  id: string;
  label: string;
  version: string;
  characterStyleVersion: string;
  projection: 'ortho' | 'perspective';
  enabled: boolean;
}> {
  ensureBuiltInPluginsRegistered();
  return Array.from(styleRegistryMap.values())
    .filter((p) => isStylePluginEnabled(p.id))
    .map((p) => ({
      id: p.id,
      label: p.label,
      version: p.version,
      characterStyleVersion: p.characterStyle.version ?? CHARACTER_STYLE_VERSION,
      projection: p.projection,
      enabled: isStylePluginEnabled(p.id),
    }));
}

/** Attaches persisted style metadata to a timeline without breaking v1/v2 compatibility. */
export function stampTimelineStyleMetadata(
  timeline: UniversalTimeline,
  styleId: string
): UniversalTimeline {
  const plugin = getStylePlugin(styleId);
  const { style } = resolveCharacterStyle(styleId);
  return {
    ...timeline,
    styleId: plugin?.id ?? style.id,
    styleVersion: plugin?.version ?? '1.0.0',
    characterStyleVersion: style.version,
    projection: plugin?.projection ?? 'perspective',
  };
}
