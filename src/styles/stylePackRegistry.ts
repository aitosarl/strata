import type { StyleMode } from '../types/story3d';
import type { StylePack, StylePackId } from './stylePack';
import { lowPolyEditorialPack } from './low_poly_editorial';
import { clayStopmotionPack } from './clay_stopmotion';
import { paperDioramaPack } from './paper_diorama';
import { blueprintCadPack } from './blueprint_cad';
import { moroccanKitchenStopmoPack } from './moroccan-kitchen-stopmo';
import { relitChiaroscuroPack } from './relit-chiaroscuro';
import { saharaNocturnePack } from './sahara-nocturne';

/**
 * Canonical Registry of Style-Native Geometry Packs (`src/styles/stylePackRegistry.ts`).
 * Every entry constructs its own independent Character, Environment, Materials, and Lighting Rig
 * from its dedicated `src/styles/<styleId>/` directory — zero shared geometry across styles.
 */
export const STYLE_PACK_REGISTRY: Record<StylePackId, StylePack> = {
  low_poly_editorial: lowPolyEditorialPack,
  clay_stopmotion: clayStopmotionPack,
  paper_diorama: paperDioramaPack,
  blueprint_cad: blueprintCadPack,
  'moroccan-kitchen-stopmo': moroccanKitchenStopmoPack,
  'relit-chiaroscuro': relitChiaroscuroPack,
  'sahara-nocturne': saharaNocturnePack,
};

export const STYLE_PACK_IDS: readonly StylePackId[] = [
  'low_poly_editorial',
  'clay_stopmotion',
  'paper_diorama',
  'blueprint_cad',
  'moroccan-kitchen-stopmo',
  'relit-chiaroscuro',
  'sahara-nocturne',
] as const;

export const STYLE_PACK_LIST: readonly StylePack[] = STYLE_PACK_IDS.map(
  (id) => STYLE_PACK_REGISTRY[id]
);

export function isStylePackId(id: string): id is StylePackId {
  return id in STYLE_PACK_REGISTRY;
}

export function getStylePack(id: StylePackId): StylePack {
  return STYLE_PACK_REGISTRY[id];
}

/**
 * Resolves a native `StylePack` whenever the active `styleMode` or `channelId`
 * targets one of the style-native geometry packs.
 */
export function resolveStylePack(
  styleMode: StyleMode | string,
  channelId?: string
): StylePack | null {
  if (isStylePackId(styleMode)) {
    return STYLE_PACK_REGISTRY[styleMode];
  }
  if (channelId && isStylePackId(channelId)) {
    return STYLE_PACK_REGISTRY[channelId];
  }
  return null;
}
