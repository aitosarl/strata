import type { StylePack } from '../stylePack';
import {
  PAPER_DIORAMA_PALETTE,
  buildPaperDioramaMaterials,
} from './materials';
import { buildPaperDioramaCharacter } from './character';
import { buildPaperDioramaEnvironment } from './environment';
import { buildPaperDioramaLightingRig } from './lighting';

export const paperDioramaPack: StylePack = {
  id: 'paper_diorama',
  label: 'Paper Diorama',
  version: '1.0.0',
  summary:
    'Layered thin extruded cardstock planes (depth 0.02–0.06m), folded-edge silhouettes, punched window cutouts, fiber-textured matte paper, crisp Z-layer drop shadows',
  defaultPalette: PAPER_DIORAMA_PALETTE,
  buildMaterials: buildPaperDioramaMaterials,
  buildCharacter: buildPaperDioramaCharacter,
  buildEnvironment: buildPaperDioramaEnvironment,
  buildLightingRig: buildPaperDioramaLightingRig,
};
