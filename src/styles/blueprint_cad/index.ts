import type { StylePack } from '../stylePack';
import {
  BLUEPRINT_CAD_PALETTE,
  buildBlueprintCadMaterials,
} from './materials';
import { buildBlueprintCadCharacter } from './character';
import { buildBlueprintCadEnvironment } from './environment';
import { buildBlueprintCadLightingRig } from './lighting';

export const blueprintCadPack: StylePack = {
  id: 'blueprint_cad',
  label: 'Blueprint CAD',
  version: '1.0.0',
  summary:
    'Translucent technical cutaway geometry, crisp cyan/amber EdgesGeometry linework, internal hydraulic/gear mechanics, etched dark CAD grid floor',
  defaultPalette: BLUEPRINT_CAD_PALETTE,
  buildMaterials: buildBlueprintCadMaterials,
  buildCharacter: buildBlueprintCadCharacter,
  buildEnvironment: buildBlueprintCadEnvironment,
  buildLightingRig: buildBlueprintCadLightingRig,
};
