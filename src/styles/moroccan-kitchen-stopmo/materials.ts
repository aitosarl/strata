import * as THREE from 'three';
import {
  createBuiltStyleMaterials,
  type BuiltStyleMaterials,
  type StylePackPalette,
} from '../stylePack';
import {
  createCedarButcherBlockTextures,
  createFezCeramicPotTextures,
  createHammeredCopperTextures,
  createTadelaktCounterTextures,
  createTerracottaClayTextures,
  createZelligeTileTextures,
} from './textures';

/**
 * Canonical Moroccan Kitchen Stop-Motion Color Palette (`moroccan-kitchen-stopmo`).
 */
export const MOROCCAN_KITCHEN_PALETTE: StylePackPalette = {
  bg: 0x241d18,
  fog: 0x2b221c,
  ground: 0xc4b198,
  groundAccent: 0xa48e74,
  architecturePrimary: 0x1d4e78, // Fez zellige cobalt blue
  architectureSecondary: 0xd49234, // Moroccan saffron ochre
  roof: 0x8c582e, // Roasted cedar
  propPrimary: 0xb86b49, // Terracotta clay
  propAccent: 0xb9834e, // Honey cedar
  actorPrimary: 0x1f5380,
  actorSecondary: 0xb86b49,
  actorAccent: 0xd49234,
  actorSkin: 0xd8a882,
  actorHair: 0x2c1f1a,
  emissiveAccent: 0xffcf96,
  lineColor: 0x3b2418,
};

/**
 * Style-Native Material Factory for `moroccan-kitchen-stopmo`.
 *
 * Uses 100% procedural 512x512 CanvasTextures with exact PBR roughness targets:
 *  - Terracotta clay: albedo (#b86b49) + throwing-ring & diagonal notched bumpMap, roughness 0.85
 *  - Cedar butcher-block board: albedo (#b9834e -> #8c582e) + beveled plank seams bumpMap, roughness 0.52
 *  - Moroccan zellige wall: blue-and-ochre geometric star/cross tile + grout bumpMap, roughness 0.32
 */
export function buildMoroccanKitchenMaterials(
  paletteOverride?: Partial<StylePackPalette>,
  seed = 104729
): BuiltStyleMaterials {
  const palette: StylePackPalette = {
    ...MOROCCAN_KITCHEN_PALETTE,
    ...(paletteOverride ?? {}),
  };

  const terracottaTex = createTerracottaClayTextures(seed);
  const cedarTex = createCedarButcherBlockTextures(seed + 1000);
  const zelligeTex = createZelligeTileTextures(seed + 2000);
  const copperTex = createHammeredCopperTextures(seed + 3000);
  const ceramicTex = createFezCeramicPotTextures(seed + 4000);
  const counterTex = createTadelaktCounterTextures(seed + 5000);

  // Tile the zellige wall across the 2.8m x 2.2m background wall (~20cm star rosette pitch)
  zelligeTex.albedo.repeat.set(6.5, 5.2);
  zelligeTex.bump.repeat.set(6.5, 5.2);

  // Hero Terracotta Clay (exact #b86b49 base, roughness 0.85)
  const terracottaClay = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: terracottaTex.albedo,
    bumpMap: terracottaTex.bump,
    bumpScale: 0.015,
    roughness: 0.85,
    metalness: 0.0,
  });

  // Slightly toasted interior terracotta glaze/burnished clay inside the base dish
  const terracottaInterior = new THREE.MeshStandardMaterial({
    color: 0xe6d4c8,
    map: terracottaTex.albedo,
    bumpMap: terracottaTex.bump,
    bumpScale: 0.009,
    roughness: 0.72,
    metalness: 0.0,
  });

  // Cedar Butcher-Block Cutting Board (#b9834e to #8c582e, roughness 0.52)
  const cedarBoard = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: cedarTex.albedo,
    bumpMap: cedarTex.bump,
    bumpScale: 0.013,
    roughness: 0.52,
    metalness: 0.0,
  });

  // Blue-and-Ochre Moroccan Zellige Geometric Tile Wall
  const zelligeWall = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: zelligeTex.albedo,
    bumpMap: zelligeTex.bump,
    bumpScale: 0.011,
    roughness: 0.32,
    metalness: 0.04,
  });

  // Warm Tadelakt Limestone Countertop
  const counterStone = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: counterTex.albedo,
    bumpMap: counterTex.bump,
    bumpScale: 0.008,
    roughness: 0.72,
    metalness: 0.0,
  });

  // Back Counter Accent Trim / Dark Cedar Wainscoting
  const darkCedarTrim = new THREE.MeshStandardMaterial({
    color: 0x6f4324,
    map: cedarTex.albedo,
    bumpMap: cedarTex.bump,
    bumpScale: 0.008,
    roughness: 0.62,
    metalness: 0.0,
  });

  // Midground Hammered Copper Pot
  const copperPot = new THREE.MeshStandardMaterial({
    color: 0xf4c7a4,
    map: copperTex.albedo,
    bumpMap: copperTex.bump,
    bumpScale: 0.012,
    roughness: 0.30,
    metalness: 0.84,
  });

  // Midground Glazed Fez Ceramic Pot
  const ceramicPot = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: ceramicTex.albedo,
    bumpMap: ceramicTex.bump,
    bumpScale: 0.008,
    roughness: 0.28,
    metalness: 0.04,
  });

  // Standard StylePack slots (so moroccan-kitchen-stopmo works anywhere a StylePack is mounted)
  const actorPrimary = new THREE.MeshStandardMaterial({
    color: palette.actorPrimary,
    bumpMap: terracottaTex.bump,
    bumpScale: 0.006,
    roughness: 0.84,
    metalness: 0.0,
  });
  const actorSecondary = new THREE.MeshStandardMaterial({
    color: palette.actorSecondary,
    bumpMap: terracottaTex.bump,
    bumpScale: 0.006,
    roughness: 0.85,
    metalness: 0.0,
  });
  const actorAccent = new THREE.MeshStandardMaterial({
    color: palette.actorAccent,
    bumpMap: terracottaTex.bump,
    bumpScale: 0.005,
    roughness: 0.72,
    metalness: 0.05,
  });
  const actorSkin = new THREE.MeshStandardMaterial({
    color: palette.actorSkin,
    bumpMap: terracottaTex.bump,
    bumpScale: 0.004,
    roughness: 0.82,
    metalness: 0.0,
  });
  const actorHair = new THREE.MeshStandardMaterial({
    color: palette.actorHair,
    bumpMap: terracottaTex.bump,
    bumpScale: 0.006,
    roughness: 0.88,
    metalness: 0.0,
  });
  const emissive = new THREE.MeshStandardMaterial({
    color: palette.emissiveAccent,
    emissive: new THREE.Color(palette.emissiveAccent),
    emissiveIntensity: 1.4,
    roughness: 0.4,
    metalness: 0.0,
  });

  const slots: Record<string, THREE.Material> = {
    terracottaClay,
    terracottaInterior,
    cedarBoard,
    zelligeWall,
    counterStone,
    darkCedarTrim,
    copperPot,
    ceramicPot,
    // Standard StylePack contract aliases
    ground: counterStone,
    groundAccent: darkCedarTrim,
    archPrimary: zelligeWall,
    archSecondary: terracottaClay,
    roof: darkCedarTrim,
    foliage: ceramicPot,
    wood: cedarBoard,
    metal: copperPot,
    emissive,
    actorPrimary,
    actorSecondary,
    actorAccent,
    actorSkin,
    actorHair,
  };

  const textures: THREE.Texture[] = [
    terracottaTex.albedo,
    terracottaTex.bump,
    cedarTex.albedo,
    cedarTex.bump,
    zelligeTex.albedo,
    zelligeTex.bump,
    copperTex.albedo,
    copperTex.bump,
    ceramicTex.albedo,
    ceramicTex.bump,
    counterTex.albedo,
    counterTex.bump,
  ];

  return createBuiltStyleMaterials('moroccan-kitchen-stopmo', slots, textures);
}
