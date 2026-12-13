import type { StylePack } from '../stylePack';
import { buildMoroccanKitchenCharacter } from './character';
import { buildMoroccanKitchenEnvironment } from './environment';
import { buildMoroccanKitchenLightingRig } from './lighting';
import { buildMoroccanKitchenMaterials, MOROCCAN_KITCHEN_PALETTE } from './materials';

/**
 * Native StylePack: Moroccan Kitchen Stop-Motion (`moroccan-kitchen-stopmo`).
 *
 * 100% procedural code-only Three.js studio tabletop set featuring:
 *  - 512x512 procedural CanvasTextures (terracotta clay with throwing rings & diagonal notched band,
 *    cedar butcher-block board with beveled plank seams, blue-and-ochre Moroccan zellige tile wall)
 *  - 3-plane studio set: foreground (y = 0) beveled cedar board + separate LatheGeometry tagine base & lid,
 *    midground (z = -0.7m) hammered copper & glazed Fez ceramic pots, background (z = -1.4m) zellige tile wall
 *  - 9:16 vertical 40-degree vFOV framing with shallow DoF on z < -0.5m and 3-point warm/cool studio lighting
 */
export const moroccanKitchenStopmoPack: StylePack = {
  id: 'moroccan-kitchen-stopmo',
  label: 'Moroccan Kitchen Stop-Motion',
  version: '1.0.0',
  summary:
    'Tactile stop-motion Moroccan kitchen tabletop: procedural terracotta tagine (separate LatheGeometry base & conical lid) on a beveled cedar butcher-block board, blurred midground ceramic & copper pots, and blue-and-ochre zellige tile wall.',
  defaultPalette: MOROCCAN_KITCHEN_PALETTE,
  buildMaterials: buildMoroccanKitchenMaterials,
  buildCharacter: buildMoroccanKitchenCharacter,
  buildEnvironment: buildMoroccanKitchenEnvironment,
  buildLightingRig: buildMoroccanKitchenLightingRig,
};

export {
  buildMoroccanKitchenMaterials,
  buildMoroccanKitchenEnvironment,
  buildMoroccanKitchenLightingRig,
  buildMoroccanKitchenCharacter,
  MOROCCAN_KITCHEN_PALETTE,
};
export {
  MOROCCAN_KITCHEN_CAMERA_PRESET,
  createDefaultMoroccanKitchenLightingState,
} from './lighting';
export {
  createTerracottaClayTextures,
  createCedarButcherBlockTextures,
  createZelligeTileTextures,
  createHammeredCopperTextures,
  createFezCeramicPotTextures,
  createTadelaktCounterTextures,
} from './textures';
export {
  buildMoroccanFoodProps,
  clampXZToTagineDropRadius,
  TAGINE_INNER_RADIUS,
  TAGINE_MAX_DROP_RADIUS,
  tagineInnerFloorLocalY,
} from './foodProps';
export type { BuiltMoroccanFoodProps } from './foodProps';
export {
  buildCooktopBurnerRig,
  COOKTOP_DIFFUSER_TOP_Y,
} from './cooktopBurner';
export type {
  BuiltCooktopBurnerRig,
  CooktopFlameConeHandle,
  MoroccanCooktopHeatLevel,
} from './cooktopBurner';
export type {
  MoroccanKitchenEnvironmentOptions,
  MoroccanKitchenSetMetrics,
  TagineLidPose,
} from './environment';
export {
  evaluateMoroccanTimeline,
  MOROCCAN_CAMERA_PRESETS,
  MOROCCAN_CORNER_BADGE_TEXT,
  MOROCCAN_RENDER_FPS,
  MOROCCAN_STOPMO_FPS,
  MOROCCAN_TIMELINE_DURATION_SEC,
  MOROCCAN_TIMELINE_SHOTS,
} from './timeline';
export type {
  MoroccanCameraPresetConfig,
  MoroccanCameraPresetId,
  MoroccanTimelineFrameState,
  MoroccanTimelineShot,
  MoroccanTimelineTargets,
} from './timeline';
export {
  buildMoroccanFoleyCueManifest,
  encodeAudioBufferToWav,
  MOROCCAN_AUDIO_CHANNELS,
  MOROCCAN_AUDIO_DURATION_SEC,
  MOROCCAN_AUDIO_SAMPLE_RATE,
  MoroccanFoleyPlayer,
  renderMoroccanFoleyAudioBuffer,
  renderMoroccanFoleyWav,
} from './proceduralAudio';
export type {
  MoroccanAudioCueEvent,
  MoroccanSfxCueType,
  RenderedMoroccanAudio,
} from './proceduralAudio';
export { exportMoroccanKitchenAudioVideo } from './exportAV';
export type {
  MoroccanExportOptions,
  MoroccanExportProgress,
  MoroccanExportResult,
} from './exportAV';
export {
  CULINARY_PROP_CATALOG,
  isCulinaryPropKind,
  resolveIngredientTintHex,
  spawnCulinaryPropByName,
} from './propEngine';
export type {
  CulinaryPropKind,
  CulinaryPropOptions,
  CulinaryPropRig,
  CulinaryPropSpec,
} from './propEngine';
export {
  computeStopMoPopScale,
  drawRecipeShortsOverlayOnCanvas,
  RECIPE_OVERLAY_PALETTE,
  resolveDemo45sRecipeOverlay,
  SHORTS_SAFE_MARGINS,
} from './recipeOverlayHud';
export type {
  HudCanvasRect,
  ProjectedAnchor,
  RecipeHudDrawOptions,
} from './recipeOverlayHud';
