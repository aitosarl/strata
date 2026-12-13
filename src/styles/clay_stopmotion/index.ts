import type { StylePack } from '../stylePack';
import {
  CLAY_STOPMOTION_PALETTE,
  buildClayStopmotionMaterials,
} from './materials';
import { buildClayStopmotionCharacter } from './character';
import { buildClayStopmotionEnvironment } from './environment';
import { buildClayStopmotionLightingRig } from './lighting';

export const clayStopmotionPack: StylePack = {
  id: 'clay_stopmotion',
  label: 'Clay Stop-Motion',
  version: '1.0.0',
  summary:
    'Subdivided vertex-displaced organic clay, matte 0.88 roughness thumbprint texture, chunky 1:4 puppet, 12fps cadence, soft miniature studio lighting',
  defaultPalette: CLAY_STOPMOTION_PALETTE,
  buildMaterials: buildClayStopmotionMaterials,
  buildCharacter: buildClayStopmotionCharacter,
  buildEnvironment: buildClayStopmotionEnvironment,
  buildLightingRig: buildClayStopmotionLightingRig,
};
