import * as THREE from 'three';
import type { CharacterPaletteRole } from '../types/story3d';
import {
  createCoralClothTicksTexture,
  createCoralFaceStubbleTexture,
  createDenseInkHatchTexture,
  createGradientRampTexture,
  createNoirCrossHatchTexture,
  createPaperFiberTexture,
} from '../styles/materialFactory';
import {
  resolveCharacterStyle,
  type CharacterStyle,
} from './characterStyleProfiles';
import { applyPixelQuantizedShading } from './pixelShadingUpgrade';

export interface StyleMaterialParams {
  /** Overrides resolved palette hex if explicitly specified. */
  colorOverrideHex?: number;
  /** 0..1 surface wetness (drives wet sheen in rain_noir_iso when > 0.5). */
  wetness?: number;
  /** Daytime flag (switches rain_noir_iso to warm key / cool shadow / dry sheen). */
  isDaytime?: boolean;
  /** Emissive intensity override for glowing props/cigarette ember/visor. */
  emissiveIntensity?: number;
  /** Seeded subtle per-actor tint variance (deterministic). */
  seed?: number;
}

interface SharedCharacterTextures {
  celRamp: THREE.DataTexture;
  noirRamp: THREE.DataTexture;
  coralRamp: THREE.DataTexture;
  inkRamp: THREE.DataTexture;
  noirHatch: THREE.CanvasTexture | null;
  coralCloth: THREE.CanvasTexture | null;
  coralSkin: THREE.CanvasTexture | null;
  denseInk: THREE.CanvasTexture | null;
  paperFiber: THREE.CanvasTexture | null;
}

let _sharedTex: SharedCharacterTextures | null = null;

function canUseDomCanvas(): boolean {
  return typeof document !== 'undefined' && typeof document.createElement === 'function';
}

function getSharedTextures(): SharedCharacterTextures {
  if (_sharedTex) return _sharedTex;
  const hasDom = canUseDomCanvas();
  _sharedTex = {
    celRamp: createGradientRampTexture([
      [68, 74, 88],
      [154, 158, 166],
      [255, 252, 246],
    ]),
    noirRamp: createGradientRampTexture([
      [11, 15, 23],
      [11, 15, 23],
      [255, 224, 178],
      [255, 236, 204],
    ]),
    coralRamp: createGradientRampTexture([
      [23, 50, 94],
      [244, 140, 106],
      [255, 224, 206],
    ]),
    inkRamp: createGradientRampTexture([
      [34, 36, 44],
      [146, 142, 134],
      [246, 240, 226],
    ]),
    noirHatch: hasDom ? createNoirCrossHatchTexture() : null,
    coralCloth: hasDom ? createCoralClothTicksTexture() : null,
    coralSkin: hasDom ? createCoralFaceStubbleTexture() : null,
    denseInk: hasDom ? createDenseInkHatchTexture() : null,
    paperFiber: hasDom ? createPaperFiberTexture() : null,
  };
  return _sharedTex;
}

export function disposeSharedCharacterMaterialTextures(): void {
  if (!_sharedTex) return;
  _sharedTex.celRamp.dispose();
  _sharedTex.noirRamp.dispose();
  _sharedTex.coralRamp.dispose();
  _sharedTex.inkRamp.dispose();
  _sharedTex.noirHatch?.dispose();
  _sharedTex.coralCloth?.dispose();
  _sharedTex.coralSkin?.dispose();
  _sharedTex.denseInk?.dispose();
  _sharedTex.paperFiber?.dispose();
  _sharedTex = null;
}

function attachToonRimShader(
  mat: THREE.MeshToonMaterial,
  cacheKey: string,
  rimColorHex: number,
  rimStrength: number
): void {
  const rimColor = new THREE.Color(rimColorHex);
  mat.customProgramCacheKey = () => cacheKey;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uCharRimColor = { value: rimColor };
    shader.uniforms.uCharRimStrength = { value: rimStrength };
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform vec3 uCharRimColor;
uniform float uCharRimStrength;`
      )
      .replace(
        '#include <dithering_fragment>',
        `vec3 cNormV = normalize( vNormal );
vec3 cViewV = normalize( vViewPosition );
float cRimRaw = 1.0 - clamp( abs( dot( cNormV, cViewV ) ), 0.0, 1.0 );
gl_FragColor.rgb += uCharRimColor * smoothstep( 0.56, 0.7, cRimRaw ) * uCharRimStrength;
#include <dithering_fragment>`
      );
  };
}

/**
 * Injects soft 4x4 ordered Bayer dither + directional neon-pink rim (#ff2d95)
 * + amber top lamp light (#ffb040) + cool teal fill + wet sheen into rain_noir_iso character materials.
 */
function attachRainNoirIsoShader(
  mat: THREE.MeshStandardMaterial,
  style: CharacterStyle,
  isDaytime: boolean,
  wetness: number
): void {
  const rimHex = isDaytime ? 0xffd7a6 : style.rimLightResponse.colorHex;
  const topHex = isDaytime ? 0xffe4b5 : style.rimLightResponse.topLightHex ?? 0xffb040;
  const rimStrength = isDaytime ? 0.22 : style.rimLightResponse.strength;
  const topStrength = isDaytime ? 0.24 : style.rimLightResponse.topLightStrength ?? 0.3;
  const wetBoost = isDaytime ? 0.0 : wetness > 0.5 ? (wetness - 0.5) * 1.1 : 0.0;

  applyPixelQuantizedShading(mat, {
    diffuseSteps: 4,
    specGlintStrength: 0.92 + wetBoost * 0.45,
    specThresholds: [0.52, 0.78],
    rimColorHex: rimHex,
    rimStrength: rimStrength + wetBoost * 0.3,
    topTintHex: topHex,
    topTintStrength: topStrength + wetBoost * 0.16,
    ditherStrength: 0.035,
    attachFacetNormalMap: true,
    normalScale: 0.46,
    cacheKeySuffix: `rain-noir-char-${isDaytime ? 'day' : 'night'}-${wetness > 0.5 ? 'wet' : 'dry'}`,
  });
}

/**
 * SOLE AUTHORIZED CHARACTER MATERIAL FACTORY (`styleMaterial(role, styleId, params)`).
 * Every character mesh material MUST come from here; direct `new THREE.*Material`
 * inside character builders is banned by `scripts/check-determinism.mjs`.
 * Always creates a fresh style-owned material tagged with `userData.styleId` (zero sharing across styles).
 */
export function styleMaterial(
  role: CharacterPaletteRole,
  styleId: string,
  params: StyleMaterialParams = {}
): THREE.Material {
  const { style } = resolveCharacterStyle(styleId);
  const tex = getSharedTextures();
  const isDay = Boolean(params.isDaytime);
  const wetness = params.wetness ?? (style.id === 'rain_noir_iso' && !isDay ? 0.75 : 0.0);

  const baseHex =
    params.colorOverrideHex ??
    (isDay && style.dayPaletteMap?.[role] !== undefined
      ? (style.dayPaletteMap[role] as number)
      : style.paletteMap[role]);

  const isEmissive = role === 'emissive';
  const emissiveInt = params.emissiveIntensity ?? (isEmissive ? 1.35 : 0);

  let mat: THREE.Material;

  switch (style.materialModel) {
    case 'toon': {
      const ramp =
        style.id === 'coral_comic' || style.id === 'shorts_kinetic_v1'
          ? tex.coralRamp
          : style.id === 'night_noir' || style.id === 'true_crime'
          ? tex.noirRamp
          : style.id === 'myth_lore'
          ? tex.inkRamp
          : tex.celRamp;

      let mapTex: THREE.Texture | null = null;
      if (!isEmissive) {
        if (style.signatureExtras?.denseHatching) {
          mapTex = tex.denseInk;
        } else if (style.signatureExtras?.clothTicks && (role === 'primary' || role === 'secondary' || role === 'trim')) {
          mapTex = tex.coralCloth;
        } else if (style.signatureExtras?.faceStubble && role === 'skin') {
          mapTex = tex.coralSkin;
        } else if ((style.id === 'night_noir' || style.id === 'true_crime') && (role === 'primary' || role === 'secondary')) {
          mapTex = tex.noirHatch;
        }
      }

      const toon = new THREE.MeshToonMaterial({
        color: baseHex,
        gradientMap: ramp,
        map: mapTex,
        emissive: isEmissive ? baseHex : 0x000000,
        emissiveIntensity: emissiveInt,
      });
      if (!isEmissive && style.rimLightResponse.strength > 0.05) {
        attachToonRimShader(
          toon,
          `char-toon-${style.id}-${role}-v1`,
          style.rimLightResponse.colorHex,
          style.rimLightResponse.strength
        );
      }
      mat = toon;
      break;
    }

    case 'flat_pbr':
      mat = new THREE.MeshStandardMaterial({
        color: baseHex,
        flatShading: true,
        roughness: role === 'metal' ? 0.42 : 0.84,
        metalness: role === 'metal' ? 0.35 : 0.05,
        emissive: isEmissive ? baseHex : 0x000000,
        emissiveIntensity: emissiveInt,
      });
      break;

    case 'voxel_matte':
      mat = new THREE.MeshStandardMaterial({
        color: baseHex,
        flatShading: true,
        roughness: 0.92,
        metalness: 0.02,
        emissive: isEmissive ? baseHex : 0x000000,
        emissiveIntensity: emissiveInt,
      });
      break;

    case 'matte_paper':
      mat = new THREE.MeshStandardMaterial({
        color: baseHex,
        flatShading: true,
        roughness: 0.96,
        metalness: 0.0,
        map: isEmissive ? null : tex.paperFiber,
        emissive: isEmissive ? baseHex : 0x000000,
        emissiveIntensity: emissiveInt,
      });
      break;

    case 'smooth_pbr':
      mat = new THREE.MeshStandardMaterial({
        color: baseHex,
        flatShading: false,
        roughness: role === 'metal' ? 0.24 : role === 'boot' ? 0.42 : 0.48,
        metalness:
          style.id === 'scifi_signal' && (role === 'primary' || role === 'metal' || role === 'trim')
            ? 0.55
            : role === 'metal'
            ? 0.45
            : 0.08,
        envMapIntensity: style.id === 'scifi_signal' ? 1.25 : 0.9,
        emissive: isEmissive ? baseHex : 0x000000,
        emissiveIntensity: isEmissive ? Math.max(1.4, emissiveInt) : 0,
      });
      break;

    case 'soft_dither_iso':
    default: {
      // Wet sheen when wetness > 0.5 at night; dry soft painterly sheen in daytime
      const wetDrop = !isDay && wetness > 0.5 ? (wetness - 0.5) * 0.65 * style.rimLightResponse.wetSheenResponse : 0;
      const baseRough = role === 'metal' ? 0.35 : role === 'boot' ? 0.48 : 0.72;
      const std = new THREE.MeshStandardMaterial({
        color: baseHex,
        flatShading: false,
        roughness: Math.max(0.22, baseRough - wetDrop),
        metalness: role === 'metal' ? 0.35 : !isDay && wetness > 0.5 ? 0.14 : 0.04,
        envMapIntensity: !isDay && wetness > 0.5 ? 1.05 : 0.65,
        emissive: isEmissive ? baseHex : 0x000000,
        emissiveIntensity: isEmissive ? Math.max(1.8, emissiveInt) : 0,
      });
      if (!isEmissive) {
        attachRainNoirIsoShader(std, style, isDay, wetness);
      }
      mat = std;
      break;
    }
  }

  mat.userData.styleId = style.id;
  mat.userData.requestedStyleId = styleId;
  mat.userData.characterStyleVersion = style.version;
  mat.userData.paletteRole = role;
  mat.userData.materialModel = style.materialModel;
  mat.userData.shadingModel = style.shadingModel;
  mat.userData.ownedByCharacter = true;
  return mat;
}

/** Creates a style-owned inverted-hull ink outline material (never shared across styles). */
export function createCharacterOutlineMaterial(
  styleId: string,
  colorHex: number
): THREE.MeshBasicMaterial {
  const { style } = resolveCharacterStyle(styleId);
  const mat = new THREE.MeshBasicMaterial({
    color: colorHex,
    side: THREE.BackSide,
  });
  mat.userData.styleId = style.id;
  mat.userData.characterStyleVersion = style.version;
  mat.userData.paletteRole = 'outline';
  mat.userData.ownedByCharacter = true;
  return mat;
}

/** Creates a style-owned EdgesGeometry line material (never shared across styles). */
export function createCharacterEdgeMaterial(
  styleId: string,
  colorHex: number,
  opacity: number
): THREE.LineBasicMaterial {
  const { style } = resolveCharacterStyle(styleId);
  const mat = new THREE.LineBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity,
  });
  mat.userData.styleId = style.id;
  mat.userData.characterStyleVersion = style.version;
  mat.userData.paletteRole = 'edge';
  mat.userData.ownedByCharacter = true;
  return mat;
}

/** Creates a style-owned contact shadow material at y = 0.009. */
export function createCharacterShadowMaterial(styleId: string): THREE.MeshBasicMaterial {
  const { style } = resolveCharacterStyle(styleId);
  const mat = new THREE.MeshBasicMaterial({
    color: style.id === 'rain_noir_iso' ? 0x070d16 : 0x070a10,
    transparent: true,
    opacity: style.id === 'night_noir' || style.id === 'true_crime' ? 0.66 : 0.44,
    depthWrite: false,
  });
  mat.userData.styleId = style.id;
  mat.userData.characterStyleVersion = style.version;
  mat.userData.paletteRole = 'shadow';
  mat.userData.ownedByCharacter = true;
  return mat;
}
