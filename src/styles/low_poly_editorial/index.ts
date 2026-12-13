import type { StylePack } from '../stylePack';
import {
  LOW_POLY_EDITORIAL_PALETTE,
  buildLowPolyEditorialMaterials,
} from './materials';
import { buildLowPolyEditorialCharacter } from './character';
import { buildLowPolyEditorialEnvironment } from './environment';
import { buildLowPolyEditorialLightingRig } from './lighting';

export const lowPolyEditorialPack: StylePack = {
  id: 'low_poly_editorial',
  label: 'Low-Poly Editorial',
  version: '1.0.0',
  summary:
    'Faceted flat-shaded angular geometry, chamfered architectural gables, crisp directional shadows, warm/cool rim contrast',
  defaultPalette: LOW_POLY_EDITORIAL_PALETTE,
  buildMaterials: buildLowPolyEditorialMaterials,
  buildCharacter: buildLowPolyEditorialCharacter,
  buildEnvironment: buildLowPolyEditorialEnvironment,
  buildLightingRig: buildLowPolyEditorialLightingRig,
};
