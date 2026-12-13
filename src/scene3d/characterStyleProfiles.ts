import type {
  CharacterPaletteRole,
  HeadTreatment,
  StyleMode,
} from '../types/story3d';

export type CharacterGeometryBuilderId =
  | 'comic_sculpted'
  | 'noir_angular'
  | 'lowpoly_editorial'
  | 'voxel_blocky'
  | 'scifi_armored'
  | 'archival_smooth'
  | 'engraved_draped'
  | 'paper_cutout'
  | 'rain_noir_iso';

export type CharacterFaceTreatmentId =
  | 'comic_eyes'
  | 'noir_shadow'
  | 'clean_mask'
  | 'glow_visor'
  | 'voxel_face'
  | 'engraved_ink'
  | 'paper_cutout'
  | 'minimal_iso';

export type CharacterMaterialModelId =
  | 'toon'
  | 'flat_pbr'
  | 'smooth_pbr'
  | 'matte_paper'
  | 'voxel_matte'
  | 'soft_dither_iso';

export type CharacterShadingModelId = 'flat' | 'cel' | 'toon-ramp' | 'dither';

export interface CharacterStyleProportions {
  /** Realistic ~6.75, comic ~6.0, editorial ~5.2, voxel ~4.8. */
  headToBodyRatio: number;
  /** Multiplier on arm/leg cylinder radius. */
  limbThickness: number;
  /** Multiplier on shoulder & chest breadth. */
  shoulderWidthScale: number;
  /** Depth (Z) compression (1.0 = full 3D, 0.64 = paper cutout). */
  depthScaleZ: number;
  /** Silhouette detail level: 0 = simplified iso/voxel, 1 = standard, 2 = ornate comic/armored. */
  silhouetteComplexity: 0 | 1 | 2;
  /** Target total standing height in meters. */
  heightMeters: number;
}

export interface CharacterStyleOutlineRule {
  enabled: boolean;
  width: number;
  color: number | null;
  edgeContours: boolean;
  edgeThresholdDeg: number;
  edgeOpacity: number;
}

export interface CharacterStyleAnimationFeel {
  strideFreqScale: number;
  bobScale: number;
  swayScale: number;
  breathingAmp: number;
  headTurnAmp: number;
  poseCrispness: number;
}

export interface CharacterStyleRimResponse {
  colorHex: number;
  strength: number;
  secondaryRimHex?: number;
  secondaryRimStrength?: number;
  topLightHex?: number;
  topLightStrength?: number;
  fillHex?: number;
  wetSheenResponse: number;
}

export interface CharacterStyle {
  id: string;
  label: string;
  version: string;
  geometryBuilder: CharacterGeometryBuilderId;
  proportions: CharacterStyleProportions;
  faceTreatment: CharacterFaceTreatmentId;
  legacyHeadTreatment: HeadTreatment;
  materialModel: CharacterMaterialModelId;
  shadingModel: CharacterShadingModelId;
  outlineRule: CharacterStyleOutlineRule;
  paletteMap: Record<CharacterPaletteRole, number>;
  dayPaletteMap?: Partial<Record<CharacterPaletteRole, number>>;
  animationFeel: CharacterStyleAnimationFeel;
  rimLightResponse: CharacterStyleRimResponse;
  lod: {
    orthoRadialSegments: number;
    perspectiveRadialSegments: number;
  };
  /** Optional style signature extras (e.g. cigarette ember glow for rain_noir_iso). */
  signatureExtras?: {
    cigaretteEmber?: boolean;
    clothTicks?: boolean;
    faceStubble?: boolean;
    denseHatching?: boolean;
    paperFiber?: boolean;
    armoredPauldrons?: boolean;
  };
}

export const CHARACTER_STYLE_VERSION = '1.0.0' as const;

const missingCharacterStyleWarnings: string[] = [];

export function getCharacterStyleQaWarnings(): string[] {
  return [...missingCharacterStyleWarnings];
}

export function clearCharacterStyleQaWarnings(): void {
  missingCharacterStyleWarnings.length = 0;
}

/**
 * Canonical per-style CharacterStyle registry covering ALL 11 existing styles,
 * the 2 v2 profiles, and the new `rain_noir_iso` style plug-in.
 */
export const CHARACTER_STYLES: Record<string, CharacterStyle> = {
  cel_comic: {
    id: 'cel_comic',
    label: 'Ligne Claire Chronicles',
    version: CHARACTER_STYLE_VERSION,
    geometryBuilder: 'comic_sculpted',
    proportions: {
      headToBodyRatio: 6.1,
      limbThickness: 1.0,
      shoulderWidthScale: 1.02,
      depthScaleZ: 1.0,
      silhouetteComplexity: 2,
      heightMeters: 1.78,
    },
    faceTreatment: 'comic_eyes',
    legacyHeadTreatment: 'stylized_eyes',
    materialModel: 'toon',
    shadingModel: 'toon-ramp',
    outlineRule: {
      enabled: true,
      width: 0.028,
      color: 0x0a0a0c,
      edgeContours: true,
      edgeThresholdDeg: 28,
      edgeOpacity: 0.88,
    },
    paletteMap: {
      primary: 0x485b73,
      secondary: 0x964c34,
      accent: 0xc93b2d,
      skin: 0xe6be9e,
      hair: 0x29384d,
      trim: 0xe89b3c,
      boot: 0x171d29,
      metal: 0x2a3547,
      emissive: 0xffd178,
    },
    animationFeel: {
      strideFreqScale: 1.0,
      bobScale: 1.0,
      swayScale: 1.0,
      breathingAmp: 0.012,
      headTurnAmp: 0.12,
      poseCrispness: 1.0,
    },
    rimLightResponse: {
      colorHex: 0xffc978,
      strength: 0.34,
      wetSheenResponse: 0.15,
    },
    lod: { orthoRadialSegments: 8, perspectiveRadialSegments: 10 },
  },

  night_noir: {
    id: 'night_noir',
    label: 'Midnight Dossier',
    version: CHARACTER_STYLE_VERSION,
    geometryBuilder: 'noir_angular',
    proportions: {
      headToBodyRatio: 6.85,
      limbThickness: 0.88,
      shoulderWidthScale: 1.24,
      depthScaleZ: 0.94,
      silhouetteComplexity: 2,
      heightMeters: 1.88,
    },
    faceTreatment: 'noir_shadow',
    legacyHeadTreatment: 'noir_shadow',
    materialModel: 'toon',
    shadingModel: 'cel',
    outlineRule: {
      enabled: true,
      width: 0.042,
      color: 0x0a0a0c,
      edgeContours: true,
      edgeThresholdDeg: 26,
      edgeOpacity: 0.96,
    },
    paletteMap: {
      primary: 0x1b2230,
      secondary: 0x4f2c26,
      accent: 0xff9e3d,
      skin: 0xcba68e,
      hair: 0x0d121d,
      trim: 0xd4462c,
      boot: 0x090d14,
      metal: 0x151c29,
      emissive: 0xffb44c,
    },
    animationFeel: {
      strideFreqScale: 0.92,
      bobScale: 0.72,
      swayScale: 0.85,
      breathingAmp: 0.01,
      headTurnAmp: 0.15,
      poseCrispness: 1.15,
    },
    rimLightResponse: {
      colorHex: 0xdce6f5,
      strength: 0.42,
      wetSheenResponse: 0.25,
    },
    lod: { orthoRadialSegments: 6, perspectiveRadialSegments: 8 },
  },

  bright_explainer: {
    id: 'bright_explainer',
    label: 'Atlas Explainer',
    version: CHARACTER_STYLE_VERSION,
    geometryBuilder: 'lowpoly_editorial',
    proportions: {
      headToBodyRatio: 5.15,
      limbThickness: 1.08,
      shoulderWidthScale: 0.92,
      depthScaleZ: 1.0,
      silhouetteComplexity: 1,
      heightMeters: 1.66,
    },
    faceTreatment: 'clean_mask',
    legacyHeadTreatment: 'clean_mask',
    materialModel: 'flat_pbr',
    shadingModel: 'flat',
    outlineRule: {
      enabled: false,
      width: 0,
      color: null,
      edgeContours: true,
      edgeThresholdDeg: 28,
      edgeOpacity: 0.3,
    },
    paletteMap: {
      primary: 0x2b8fa3,
      secondary: 0xe86a33,
      accent: 0xf2b138,
      skin: 0xf4d2b8,
      hair: 0x264860,
      trim: 0xf0ece1,
      boot: 0x223042,
      metal: 0x48627a,
      emissive: 0x86d0e3,
    },
    animationFeel: {
      strideFreqScale: 1.08,
      bobScale: 1.25,
      swayScale: 1.15,
      breathingAmp: 0.015,
      headTurnAmp: 0.14,
      poseCrispness: 1.25,
    },
    rimLightResponse: {
      colorHex: 0xffc27a,
      strength: 0.14,
      wetSheenResponse: 0.05,
    },
    lod: { orthoRadialSegments: 6, perspectiveRadialSegments: 6 },
  },

  historical_doc: {
    id: 'historical_doc',
    label: 'Chronicle Archive',
    version: CHARACTER_STYLE_VERSION,
    geometryBuilder: 'archival_smooth',
    proportions: {
      headToBodyRatio: 6.6,
      limbThickness: 0.96,
      shoulderWidthScale: 1.0,
      depthScaleZ: 1.02,
      silhouetteComplexity: 1,
      heightMeters: 1.8,
    },
    faceTreatment: 'comic_eyes',
    legacyHeadTreatment: 'stylized_eyes',
    materialModel: 'smooth_pbr',
    shadingModel: 'flat',
    outlineRule: {
      enabled: false,
      width: 0,
      color: null,
      edgeContours: false,
      edgeThresholdDeg: 0,
      edgeOpacity: 0,
    },
    paletteMap: {
      primary: 0x5c4c3b,
      secondary: 0x87543a,
      accent: 0xb58641,
      skin: 0xdcb694,
      hair: 0x352c24,
      trim: 0xc99e5c,
      boot: 0x26201a,
      metal: 0x463d33,
      emissive: 0xf5c470,
    },
    animationFeel: {
      strideFreqScale: 0.88,
      bobScale: 0.78,
      swayScale: 0.8,
      breathingAmp: 0.011,
      headTurnAmp: 0.09,
      poseCrispness: 0.88,
    },
    rimLightResponse: {
      colorHex: 0xe6c18a,
      strength: 0.22,
      wetSheenResponse: 0.18,
    },
    lod: { orthoRadialSegments: 12, perspectiveRadialSegments: 14 },
  },

  blocky_voxel: {
    id: 'blocky_voxel',
    label: 'Voxel Sandbox',
    version: CHARACTER_STYLE_VERSION,
    geometryBuilder: 'voxel_blocky',
    proportions: {
      headToBodyRatio: 4.5,
      limbThickness: 1.38,
      shoulderWidthScale: 1.18,
      depthScaleZ: 1.12,
      silhouetteComplexity: 0,
      heightMeters: 1.62,
    },
    faceTreatment: 'voxel_face',
    legacyHeadTreatment: 'clean_mask',
    materialModel: 'voxel_matte',
    shadingModel: 'flat',
    outlineRule: {
      enabled: false,
      width: 0,
      color: null,
      edgeContours: true,
      edgeThresholdDeg: 35,
      edgeOpacity: 0.45,
    },
    paletteMap: {
      primary: 0x2f8a57,
      secondary: 0x4996d6,
      accent: 0xf2b73b,
      skin: 0xf0c29e,
      hair: 0x3b2a1e,
      trim: 0xe35444,
      boot: 0x252830,
      metal: 0x5f6b78,
      emissive: 0xffe478,
    },
    animationFeel: {
      strideFreqScale: 1.18,
      bobScale: 1.35,
      swayScale: 0.65,
      breathingAmp: 0.008,
      headTurnAmp: 0.16,
      poseCrispness: 1.4,
    },
    rimLightResponse: {
      colorHex: 0xffffff,
      strength: 0.12,
      wetSheenResponse: 0.0,
    },
    lod: { orthoRadialSegments: 4, perspectiveRadialSegments: 4 },
  },

  scifi_signal: {
    id: 'scifi_signal',
    label: 'Orbital Telemetry',
    version: CHARACTER_STYLE_VERSION,
    geometryBuilder: 'scifi_armored',
    proportions: {
      headToBodyRatio: 6.45,
      limbThickness: 1.06,
      shoulderWidthScale: 1.28,
      depthScaleZ: 1.04,
      silhouetteComplexity: 2,
      heightMeters: 1.84,
    },
    faceTreatment: 'glow_visor',
    legacyHeadTreatment: 'glow_visor',
    materialModel: 'smooth_pbr',
    shadingModel: 'flat',
    outlineRule: {
      enabled: false,
      width: 0,
      color: null,
      edgeContours: false,
      edgeThresholdDeg: 0,
      edgeOpacity: 0,
    },
    paletteMap: {
      primary: 0x1c2b3d,
      secondary: 0x284b63,
      accent: 0x2ef2e8,
      skin: 0xb8cbd9,
      hair: 0x101824,
      trim: 0x38d9f5,
      boot: 0x0d1520,
      metal: 0x52738c,
      emissive: 0x2ef2e8,
    },
    animationFeel: {
      strideFreqScale: 0.96,
      bobScale: 0.65,
      swayScale: 0.6,
      breathingAmp: 0.009,
      headTurnAmp: 0.1,
      poseCrispness: 1.25,
    },
    rimLightResponse: {
      colorHex: 0x2ef2e8,
      strength: 0.55,
      wetSheenResponse: 0.45,
    },
    lod: { orthoRadialSegments: 10, perspectiveRadialSegments: 12 },
    signatureExtras: { armoredPauldrons: true },
  },

  true_crime: {
    id: 'true_crime',
    label: 'Casefile Evidence',
    version: CHARACTER_STYLE_VERSION,
    geometryBuilder: 'noir_angular',
    proportions: {
      headToBodyRatio: 6.7,
      limbThickness: 0.92,
      shoulderWidthScale: 1.12,
      depthScaleZ: 0.96,
      silhouetteComplexity: 1,
      heightMeters: 1.84,
    },
    faceTreatment: 'noir_shadow',
    legacyHeadTreatment: 'noir_shadow',
    materialModel: 'toon',
    shadingModel: 'cel',
    outlineRule: {
      enabled: true,
      width: 0.036,
      color: 0x0a0a0c,
      edgeContours: true,
      edgeThresholdDeg: 28,
      edgeOpacity: 0.95,
    },
    paletteMap: {
      primary: 0x2c3038,
      secondary: 0x454a54,
      accent: 0xc92a35,
      skin: 0xc9b5a6,
      hair: 0x15171c,
      trim: 0xd93644,
      boot: 0x111216,
      metal: 0x3b404a,
      emissive: 0xe63946,
    },
    animationFeel: {
      strideFreqScale: 0.9,
      bobScale: 0.7,
      swayScale: 0.75,
      breathingAmp: 0.01,
      headTurnAmp: 0.13,
      poseCrispness: 1.1,
    },
    rimLightResponse: {
      colorHex: 0xe63946,
      strength: 0.36,
      wetSheenResponse: 0.2,
    },
    lod: { orthoRadialSegments: 6, perspectiveRadialSegments: 8 },
  },

  finance_brief: {
    id: 'finance_brief',
    label: 'Macro Ledger',
    version: CHARACTER_STYLE_VERSION,
    geometryBuilder: 'lowpoly_editorial',
    proportions: {
      headToBodyRatio: 5.65,
      limbThickness: 0.96,
      shoulderWidthScale: 1.04,
      depthScaleZ: 0.96,
      silhouetteComplexity: 1,
      heightMeters: 1.74,
    },
    faceTreatment: 'clean_mask',
    legacyHeadTreatment: 'clean_mask',
    materialModel: 'flat_pbr',
    shadingModel: 'flat',
    outlineRule: {
      enabled: false,
      width: 0,
      color: null,
      edgeContours: true,
      edgeThresholdDeg: 28,
      edgeOpacity: 0.28,
    },
    paletteMap: {
      primary: 0x18304a,
      secondary: 0x1e6b58,
      accent: 0x2ebd85,
      skin: 0xe8c4a6,
      hair: 0x112033,
      trim: 0xd4e2f0,
      boot: 0x101c2b,
      metal: 0x445e78,
      emissive: 0x2ebd85,
    },
    animationFeel: {
      strideFreqScale: 1.0,
      bobScale: 0.85,
      swayScale: 0.8,
      breathingAmp: 0.01,
      headTurnAmp: 0.1,
      poseCrispness: 1.15,
    },
    rimLightResponse: {
      colorHex: 0x5ee0a8,
      strength: 0.2,
      wetSheenResponse: 0.05,
    },
    lod: { orthoRadialSegments: 6, perspectiveRadialSegments: 6 },
  },

  myth_lore: {
    id: 'myth_lore',
    label: 'Ink Engraving Codex',
    version: CHARACTER_STYLE_VERSION,
    geometryBuilder: 'engraved_draped',
    proportions: {
      headToBodyRatio: 6.4,
      limbThickness: 0.98,
      shoulderWidthScale: 1.14,
      depthScaleZ: 1.0,
      silhouetteComplexity: 2,
      heightMeters: 1.82,
    },
    faceTreatment: 'engraved_ink',
    legacyHeadTreatment: 'stylized_eyes',
    materialModel: 'toon',
    shadingModel: 'toon-ramp',
    outlineRule: {
      enabled: true,
      width: 0.034,
      color: 0x0a0a0c,
      edgeContours: true,
      edgeThresholdDeg: 24,
      edgeOpacity: 0.96,
    },
    paletteMap: {
      primary: 0x705d47,
      secondary: 0x997952,
      accent: 0xc9963b,
      skin: 0xe6d4b8,
      hair: 0x2b241c,
      trim: 0xd9b87a,
      boot: 0x261f18,
      metal: 0x4f4437,
      emissive: 0xffd573,
    },
    animationFeel: {
      strideFreqScale: 0.85,
      bobScale: 0.75,
      swayScale: 1.1,
      breathingAmp: 0.014,
      headTurnAmp: 0.1,
      poseCrispness: 0.9,
    },
    rimLightResponse: {
      colorHex: 0xf5eedb,
      strength: 0.3,
      wetSheenResponse: 0.05,
    },
    lod: { orthoRadialSegments: 8, perspectiveRadialSegments: 10 },
    signatureExtras: { denseHatching: true },
  },

  mystery_urban: {
    id: 'mystery_urban',
    label: 'Paper Cutout Mystery',
    version: CHARACTER_STYLE_VERSION,
    geometryBuilder: 'paper_cutout',
    proportions: {
      headToBodyRatio: 5.8,
      limbThickness: 1.04,
      shoulderWidthScale: 1.08,
      depthScaleZ: 0.62,
      silhouetteComplexity: 1,
      heightMeters: 1.72,
    },
    faceTreatment: 'paper_cutout',
    legacyHeadTreatment: 'clean_mask',
    materialModel: 'matte_paper',
    shadingModel: 'flat',
    outlineRule: {
      enabled: false,
      width: 0,
      color: null,
      edgeContours: true,
      edgeThresholdDeg: 26,
      edgeOpacity: 0.48,
    },
    paletteMap: {
      primary: 0x5c476e,
      secondary: 0x8c5661,
      accent: 0xe8a85a,
      skin: 0xf2dac4,
      hair: 0x2d2138,
      trim: 0xf7eee0,
      boot: 0x2b242c,
      metal: 0x625a6e,
      emissive: 0xffcb78,
    },
    animationFeel: {
      strideFreqScale: 1.04,
      bobScale: 1.15,
      swayScale: 1.2,
      breathingAmp: 0.014,
      headTurnAmp: 0.15,
      poseCrispness: 1.3,
    },
    rimLightResponse: {
      colorHex: 0xfff0d4,
      strength: 0.16,
      wetSheenResponse: 0.0,
    },
    lod: { orthoRadialSegments: 6, perspectiveRadialSegments: 8 },
    signatureExtras: { paperFiber: true },
  },

  coral_comic: {
    id: 'coral_comic',
    label: 'Coral Cobalt Graphic',
    version: CHARACTER_STYLE_VERSION,
    geometryBuilder: 'comic_sculpted',
    proportions: {
      headToBodyRatio: 5.95,
      limbThickness: 1.06,
      shoulderWidthScale: 1.16,
      depthScaleZ: 1.0,
      silhouetteComplexity: 2,
      heightMeters: 1.8,
    },
    faceTreatment: 'comic_eyes',
    legacyHeadTreatment: 'stylized_eyes',
    materialModel: 'toon',
    shadingModel: 'cel',
    outlineRule: {
      enabled: true,
      width: 0.032,
      color: 0x0a0a0c,
      edgeContours: true,
      edgeThresholdDeg: 28,
      edgeOpacity: 0.94,
    },
    paletteMap: {
      primary: 0xf48c6a,
      secondary: 0x17325e,
      accent: 0xffe2cc,
      skin: 0xffc6ad,
      hair: 0x102242,
      trim: 0x25539c,
      boot: 0x0e1d38,
      metal: 0x1f3d70,
      emissive: 0xffd2a8,
    },
    animationFeel: {
      strideFreqScale: 1.05,
      bobScale: 1.1,
      swayScale: 1.1,
      breathingAmp: 0.013,
      headTurnAmp: 0.14,
      poseCrispness: 1.15,
    },
    rimLightResponse: {
      colorHex: 0xf48c6a,
      strength: 0.46,
      wetSheenResponse: 0.12,
    },
    lod: { orthoRadialSegments: 8, perspectiveRadialSegments: 10 },
    signatureExtras: { clothTicks: true, faceStubble: true },
  },

  rain_noir_iso: {
    id: 'rain_noir_iso',
    label: 'Rain Noir Iso',
    version: CHARACTER_STYLE_VERSION,
    geometryBuilder: 'rain_noir_iso',
    proportions: {
      headToBodyRatio: 6.75,
      limbThickness: 0.92,
      shoulderWidthScale: 1.04,
      depthScaleZ: 0.98,
      silhouetteComplexity: 0,
      heightMeters: 1.76,
    },
    faceTreatment: 'minimal_iso',
    legacyHeadTreatment: 'noir_shadow',
    materialModel: 'soft_dither_iso',
    shadingModel: 'dither',
    outlineRule: {
      enabled: false,
      width: 0,
      color: null,
      edgeContours: false,
      edgeThresholdDeg: 0,
      edgeOpacity: 0,
    },
    paletteMap: {
      primary: 0x2a3146, // wet violet-slate coat
      secondary: 0x4b3b54, // muted plum-grey jacket / scarf
      accent: 0xff2d95, // hot pink neon spill accent
      skin: 0xd9b29a,
      hair: 0x141826,
      trim: 0xffb040, // warm amber under-lamp catch
      boot: 0x0e1622,
      metal: 0x35485c,
      emissive: 0xff5a20, // cigarette ember glow
    },
    dayPaletteMap: {
      primary: 0x42526b,
      secondary: 0x73636e,
      accent: 0xc97b42,
      skin: 0xe3be9f,
      hair: 0x242630,
      trim: 0xd9a85b,
      boot: 0x212833,
      metal: 0x586b7d,
      emissive: 0xff8040,
    },
    animationFeel: {
      strideFreqScale: 0.94,
      bobScale: 0.62,
      swayScale: 0.65,
      breathingAmp: 0.014,
      headTurnAmp: 0.18,
      poseCrispness: 0.92,
    },
    rimLightResponse: {
      colorHex: 0xff2d95, // neon-pink rim facing sign
      strength: 0.56,
      topLightHex: 0xffb040, // amber top light under streetlamp
      topLightStrength: 0.34,
      fillHex: 0x225e73, // cool teal fill
      wetSheenResponse: 0.85,
    },
    lod: { orthoRadialSegments: 10, perspectiveRadialSegments: 12 },
    signatureExtras: { cigaretteEmber: true },
  },

  shorts_kinetic_v1: {
    id: 'shorts_kinetic_v1',
    label: 'Shorts Kinetic V1',
    version: CHARACTER_STYLE_VERSION,
    geometryBuilder: 'comic_sculpted',
    proportions: {
      headToBodyRatio: 5.85,
      limbThickness: 1.08,
      shoulderWidthScale: 1.18,
      depthScaleZ: 1.0,
      silhouetteComplexity: 2,
      heightMeters: 1.8,
    },
    faceTreatment: 'comic_eyes',
    legacyHeadTreatment: 'stylized_eyes',
    materialModel: 'toon',
    shadingModel: 'cel',
    outlineRule: {
      enabled: true,
      width: 0.032,
      color: 0x0a0a0c,
      edgeContours: true,
      edgeThresholdDeg: 28,
      edgeOpacity: 0.94,
    },
    paletteMap: {
      primary: 0xf0855f,
      secondary: 0x1f3659,
      accent: 0xffe27a,
      skin: 0xf2c2a2,
      hair: 0x16243d,
      trim: 0x3b8f9c,
      boot: 0x121c30,
      metal: 0x2a4569,
      emissive: 0xffe27a,
    },
    animationFeel: {
      strideFreqScale: 1.14,
      bobScale: 1.15,
      swayScale: 1.15,
      breathingAmp: 0.015,
      headTurnAmp: 0.16,
      poseCrispness: 1.25,
    },
    rimLightResponse: {
      colorHex: 0x6ce0f5,
      strength: 0.44,
      wetSheenResponse: 0.15,
    },
    lod: { orthoRadialSegments: 8, perspectiveRadialSegments: 10 },
    signatureExtras: { clothTicks: true },
  },

  longform_cinema_v1: {
    id: 'longform_cinema_v1',
    label: 'Longform Cinema V1',
    version: CHARACTER_STYLE_VERSION,
    geometryBuilder: 'archival_smooth',
    proportions: {
      headToBodyRatio: 6.5,
      limbThickness: 0.98,
      shoulderWidthScale: 1.06,
      depthScaleZ: 1.0,
      silhouetteComplexity: 2,
      heightMeters: 1.82,
    },
    faceTreatment: 'comic_eyes',
    legacyHeadTreatment: 'stylized_eyes',
    materialModel: 'toon',
    shadingModel: 'toon-ramp',
    outlineRule: {
      enabled: true,
      width: 0.024,
      color: 0x0a0a0c,
      edgeContours: true,
      edgeThresholdDeg: 28,
      edgeOpacity: 0.84,
    },
    paletteMap: {
      primary: 0x3d5169,
      secondary: 0x8f4c36,
      accent: 0xe8a44c,
      skin: 0xe6be9e,
      hair: 0x1d2633,
      trim: 0x4ca6bf,
      boot: 0x141b26,
      metal: 0x2c3c52,
      emissive: 0xffd584,
    },
    animationFeel: {
      strideFreqScale: 0.92,
      bobScale: 0.85,
      swayScale: 0.9,
      breathingAmp: 0.011,
      headTurnAmp: 0.1,
      poseCrispness: 0.95,
    },
    rimLightResponse: {
      colorHex: 0x5ec0db,
      strength: 0.36,
      wetSheenResponse: 0.2,
    },
    lod: { orthoRadialSegments: 10, perspectiveRadialSegments: 12 },
  },
};

/** Maps Render Style Mode aliases (StyleMode) cleanly to canonical CharacterStyle IDs. */
const STYLE_MODE_TO_CHARACTER_STYLE_ID: Record<StyleMode, string> = {
  'cel-comic': 'cel_comic',
  'high-contrast-noir': 'night_noir',
  'flat-lowpoly': 'bright_explainer',
  'stylized-3d': 'historical_doc',
  coral_comic: 'coral_comic',
  ink_hatching: 'myth_lore',
  paper_cutout: 'mystery_urban',
  rain_noir_iso: 'rain_noir_iso',
  low_poly_editorial: 'bright_explainer',
  clay_stopmotion: 'historical_doc',
  paper_diorama: 'mystery_urban',
  blueprint_cad: 'scifi_signal',
  'moroccan-kitchen-stopmo': 'historical_doc',
  'relit-chiaroscuro': 'night_noir',
  'sahara-nocturne': 'night_noir',
};

/**
 * Resolves the registered CharacterStyle for any channelId or styleMode.
 * Falls back cleanly to `cel_comic` and records a QA warning if an unregistered style is requested.
 */
export function resolveCharacterStyle(styleId: string): {
  style: CharacterStyle;
  usedFallback: boolean;
  warning: string | null;
} {
  if (CHARACTER_STYLES[styleId]) {
    return { style: CHARACTER_STYLES[styleId], usedFallback: false, warning: null };
  }
  const alias = STYLE_MODE_TO_CHARACTER_STYLE_ID[styleId as StyleMode];
  if (alias && CHARACTER_STYLES[alias]) {
    return { style: CHARACTER_STYLES[alias], usedFallback: false, warning: null };
  }
  const warning = `style ${styleId} has no CharacterStyle`;
  if (!missingCharacterStyleWarnings.includes(warning)) {
    missingCharacterStyleWarnings.push(warning);
  }
  return { style: CHARACTER_STYLES.cel_comic, usedFallback: true, warning };
}

/** Canonical ordered list of the 12 core visual styles (11 existing + rain_noir_iso) for Lineup & QA. */
export const LINEUP_CHARACTER_STYLE_IDS: string[] = [
  'cel_comic',
  'night_noir',
  'bright_explainer',
  'historical_doc',
  'blocky_voxel',
  'scifi_signal',
  'true_crime',
  'finance_brief',
  'myth_lore',
  'mystery_urban',
  'coral_comic',
  'rain_noir_iso',
];
