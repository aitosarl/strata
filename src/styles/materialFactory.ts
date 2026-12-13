import * as THREE from 'three';
import type { StyleMode } from '../types/story3d';
import { STYLE_REGISTRY } from './styleRegistry';
import { applyPixelQuantizedShading } from '../scene3d/pixelShadingUpgrade';
import {
  createCedarButcherBlockTextures,
  createFezCeramicPotTextures,
  createHammeredCopperTextures,
  createTerracottaClayTextures,
  createZelligeTileTextures,
} from './moroccan-kitchen-stopmo/textures';
import { createKeftaTextures } from './moroccan-kitchen-stopmo/foodProps';

export interface MaterialFactoryResources {
  cel3ToneRamp: THREE.DataTexture;
  noirShadowRamp: THREE.DataTexture;
  noirHatchTex: THREE.CanvasTexture;
  coralCelRamp: THREE.DataTexture;
  coralClothTicksTex: THREE.CanvasTexture;
  coralFaceStubbleTex: THREE.CanvasTexture;
  coralSkyBackdropTex: THREE.CanvasTexture;
  inkHatchRamp: THREE.DataTexture;
  denseInkHatchTex: THREE.CanvasTexture;
  paperFiberTex: THREE.CanvasTexture;
}

/**
 * Builds an exact NearestFilter THREE.DataTexture gradientMap from RGB band stops.
 * - `cel-comic`: 3-tone stepped DataTexture (`NearestFilter`)
 * - `high-contrast-noir`: deep `#0b0f17` shadow bands with warm highlight tint
 */
export function createGradientRampTexture(
  bandsRgb: Array<[number, number, number]>
): THREE.DataTexture {
  const data = new Uint8Array(bandsRgb.length * 4);
  for (let i = 0; i < bandsRgb.length; i++) {
    const [r, g, b] = bandsRgb[i];
    data[i * 4 + 0] = Math.max(0, Math.min(255, Math.round(r)));
    data[i * 4 + 1] = Math.max(0, Math.min(255, Math.round(g)));
    data[i * 4 + 2] = Math.max(0, Math.min(255, Math.round(b)));
    data[i * 4 + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, bandsRgb.length, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/** Procedural tileable diagonal cross-hatch ink texture for high-contrast-noir surfaces. */
export function createNoirCrossHatchTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, size, size);

    ctx.strokeStyle = 'rgba(11, 15, 23, 0.28)';
    ctx.lineWidth = 1.4;
    for (let i = -size; i < size * 2; i += 8) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i - size, size);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Procedural tileable short parallel ink tick marks for coral_comic cloth & architectural panels. */
export function createCoralClothTicksTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, size, size);

    ctx.strokeStyle = 'rgba(10, 10, 12, 0.36)';
    ctx.lineWidth = 1.5;
    ctx.lineCap = 'round';

    // Short parallel comic ink tick clusters (never noisy cross-hatching)
    const clusters: Array<[number, number, number, number]> = [
      [14, 18, 4, 11],
      [74, 24, 3, 10],
      [38, 62, 4, 12],
      [96, 78, 3, 10],
      [20, 102, 4, 9],
      [66, 108, 3, 10],
    ];
    for (const [cx, cy, count, len] of clusters) {
      for (let k = 0; k < count; k++) {
        const ox = cx + k * 4.2;
        const oy = cy + k * 1.4;
        ctx.beginPath();
        ctx.moveTo(ox, oy);
        ctx.lineTo(ox - len * 0.45, oy + len);
        ctx.stroke();
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2.5, 2.5);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Procedural tileable subtle ink stubble dots and micro-ticks for coral_comic faces/skin. */
export function createCoralFaceStubbleTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, size, size);

    // Subtle graphic comic stubble stipple dots & micro ink ticks
    ctx.fillStyle = 'rgba(10, 10, 12, 0.34)';
    const dots: Array<[number, number, number]> = [
      [18, 26, 1.2],
      [25, 30, 1.05],
      [32, 24, 1.15],
      [22, 36, 1.0],
      [84, 34, 1.15],
      [91, 38, 1.05],
      [88, 44, 1.1],
      [48, 76, 1.2],
      [55, 80, 1.05],
      [61, 74, 1.1],
      [52, 86, 1.0],
      [102, 96, 1.15],
      [109, 101, 1.0],
      [96, 104, 1.1],
      [26, 98, 1.1],
      [33, 103, 1.05],
    ];
    for (const [x, y, r] of dots) {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.strokeStyle = 'rgba(10, 10, 12, 0.28)';
    ctx.lineWidth = 1.2;
    ctx.lineCap = 'round';
    const ticks: Array<[number, number]> = [
      [62, 20],
      [66, 21],
      [16, 66],
      [20, 67],
      [78, 86],
      [82, 87],
    ];
    for (const [tx, ty] of ticks) {
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(tx - 2.5, ty + 6);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Procedural coral-pink to cobalt-blue comic sky gradient backdrop for `coral_comic`. */
export function createCoralSkyBackdropTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 0, 512);
    grad.addColorStop(0.0, '#1B3673'); // Deep cobalt zenith
    grad.addColorStop(0.28, '#345CA3'); // Rich cobalt-blue upper sky
    grad.addColorStop(0.52, '#7D7BB8'); // Slate-indigo transition band
    grad.addColorStop(0.74, '#E88B83'); // Salmon coral-pink mid sky
    grad.addColorStop(1.0, '#FBBBA0'); // Warm coral-peach horizon glow
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 512);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Procedural pen-and-ink cross-hatching tile for `ink_hatching` engraving mode. */
export function createDenseInkHatchTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#FAF6EE';
    ctx.fillRect(0, 0, size, size);

    ctx.strokeStyle = 'rgba(10, 10, 12, 0.34)';
    ctx.lineWidth = 1.25;
    for (let i = -size; i < size * 2; i += 6) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i - size, size);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(10, 10, 12, 0.16)';
    ctx.lineWidth = 1.0;
    for (let i = -size; i < size * 2; i += 12) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + size * 0.45, size);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3.2, 3.2);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Procedural tactile matte cardstock paper fiber tile for `paper_cutout` mode. */
export function createPaperFiberTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#FDFBF7';
    ctx.fillRect(0, 0, size, size);
    // Deterministic tactile paper flecks & short cellulose fibers
    for (let i = 0; i < 160; i++) {
      const px = (i * 47 + 13) % size;
      const py = (i * 83 + 29) % size;
      const len = 3 + (i % 5);
      const ang = ((i * 37) % 180) * (Math.PI / 180);
      ctx.strokeStyle = i % 2 === 0 ? 'rgba(84, 72, 58, 0.09)' : 'rgba(255, 255, 255, 0.25)';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px + Math.cos(ang) * len, py + Math.sin(ang) * len);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2.5, 2.5);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Allocates shared GPU textures used by createStyleMaterial across all scene meshes. */
export function createMaterialFactoryResources(): MaterialFactoryResources {
  const celBands = STYLE_REGISTRY['cel-comic'].toonBandsRgb ?? [
    [68, 74, 88],
    [154, 158, 166],
    [255, 252, 246],
  ];
  const noirBands = STYLE_REGISTRY['high-contrast-noir'].toonBandsRgb ?? [
    [11, 15, 23],
    [11, 15, 23],
    [255, 224, 178],
    [255, 236, 204],
  ];
  const coralBands = STYLE_REGISTRY.coral_comic.toonBandsRgb ?? [
    [44, 68, 138],
    [255, 220, 202],
    [255, 232, 214],
  ];
  const inkBands = STYLE_REGISTRY.ink_hatching.toonBandsRgb ?? [
    [34, 36, 44],
    [146, 142, 134],
    [246, 240, 226],
  ];

  return {
    cel3ToneRamp: createGradientRampTexture(celBands),
    noirShadowRamp: createGradientRampTexture(noirBands),
    noirHatchTex: createNoirCrossHatchTexture(),
    coralCelRamp: createGradientRampTexture(coralBands),
    coralClothTicksTex: createCoralClothTicksTexture(),
    coralFaceStubbleTex: createCoralFaceStubbleTexture(),
    coralSkyBackdropTex: createCoralSkyBackdropTexture(),
    inkHatchRamp: createGradientRampTexture(inkBands),
    denseInkHatchTex: createDenseInkHatchTexture(),
    paperFiberTex: createPaperFiberTexture(),
  };
}

export function disposeMaterialFactoryResources(res: MaterialFactoryResources): void {
  res.cel3ToneRamp.dispose();
  res.noirShadowRamp.dispose();
  res.noirHatchTex.dispose();
  res.coralCelRamp.dispose();
  res.coralClothTicksTex.dispose();
  res.coralFaceStubbleTex.dispose();
  res.coralSkyBackdropTex.dispose();
  res.inkHatchRamp.dispose();
  res.denseInkHatchTex.dispose();
  res.paperFiberTex.dispose();
}

export interface CreateStyleMaterialOptions {
  colorHex: number;
  emissive?: boolean;
  allowNoirHatch?: boolean;
  coralSurfaceKind?: 'cloth' | 'skin' | 'none';
}

/**
 * Injects a crisp stepped Fresnel rim highlight into `THREE.MeshToonMaterial`
 * so stylized comic silhouettes separate sharply against dark shadows & fog.
 */
function attachSteppedRimLight(
  mat: THREE.MeshToonMaterial,
  cacheKey: string,
  rimColorHex: number,
  rimStrength: number
): void {
  const rimColor = new THREE.Color(rimColorHex);
  mat.customProgramCacheKey = () => cacheKey;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uRimColor = { value: rimColor };
    shader.uniforms.uRimStrength = { value: rimStrength };
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform vec3 uRimColor;
uniform float uRimStrength;`
      )
      .replace(
        '#include <dithering_fragment>',
        `vec3 comicNormalV = normalize( vNormal );
vec3 comicViewV = normalize( vViewPosition );
float comicRimRaw = 1.0 - clamp( abs( dot( comicNormalV, comicViewV ) ), 0.0, 1.0 );
float comicRimBand = smoothstep( 0.56, 0.68, comicRimRaw ) * uRimStrength;
gl_FragColor.rgb += uRimColor * comicRimBand;
#include <dithering_fragment>`
      );
  };
}

/**
 * Exact Three.js Material Factory (`src/styles/materialFactory.ts`).
 * Instantiates the exact material class & shading parameters for each `styleMode`:
 * 1. `cel-comic`: `THREE.MeshToonMaterial` with 3-tone `NearestFilter` `DataTexture` + stepped golden rim
 * 2. `flat-lowpoly`: `THREE.MeshStandardMaterial({ flatShading: true, roughness: 0.85, metalness: 0.05 })`
 * 3. `stylized-3d`: `THREE.MeshStandardMaterial({ flatShading: false, roughness: 0.38, metalness: 0.1 })`
 * 4. `high-contrast-noir`: `THREE.MeshToonMaterial` with `#0b0f17` shadow bands + crisp silver rim
 * 5. `coral_comic`: `THREE.MeshToonMaterial` with `#F48C6A` coral-peach highlights, `#17325E` cobalt shadows, cloth ticks/stubble & coral rim
 */
export function createStyleMaterial(
  mode: StyleMode,
  resources: MaterialFactoryResources,
  opts: CreateStyleMaterialOptions
): THREE.MeshToonMaterial | THREE.MeshStandardMaterial {
  const {
    colorHex,
    emissive = false,
    allowNoirHatch = false,
    coralSurfaceKind = 'none',
  } = opts;

  switch (mode) {
    case 'cel-comic': {
      const mat = new THREE.MeshToonMaterial({
        color: colorHex,
        gradientMap: resources.cel3ToneRamp,
        emissive: emissive ? colorHex : 0x000000,
        emissiveIntensity: emissive ? 0.7 : 0,
      });
      if (!emissive) {
        attachSteppedRimLight(mat, 'cel-comic-rim-v1', 0xffc978, 0.3);
      }
      return mat;
    }

    case 'flat-lowpoly':
      return new THREE.MeshStandardMaterial({
        color: colorHex,
        flatShading: true,
        roughness: 0.85,
        metalness: 0.05,
        emissive: emissive ? colorHex : 0x000000,
        emissiveIntensity: emissive ? 0.65 : 0,
      });

    case 'stylized-3d':
      return new THREE.MeshStandardMaterial({
        color: colorHex,
        flatShading: false,
        roughness: 0.38,
        metalness: 0.1,
        envMapIntensity: 0.95,
        emissive: emissive ? colorHex : 0x000000,
        emissiveIntensity: emissive ? 0.85 : 0,
      });

    case 'high-contrast-noir': {
      const mat = new THREE.MeshToonMaterial({
        color: colorHex,
        gradientMap: resources.noirShadowRamp,
        map: allowNoirHatch ? resources.noirHatchTex : null,
        emissive: emissive ? colorHex : 0x000000,
        emissiveIntensity: emissive ? 0.95 : 0,
      });
      if (!emissive) {
        attachSteppedRimLight(mat, 'noir-comic-rim-v1', 0xdce6f5, 0.36);
      }
      return mat;
    }

    case 'coral_comic': {
      const mat = new THREE.MeshToonMaterial({
        color: colorHex,
        gradientMap: resources.coralCelRamp,
        map:
          coralSurfaceKind === 'cloth'
            ? resources.coralClothTicksTex
            : coralSurfaceKind === 'skin'
            ? resources.coralFaceStubbleTex
            : null,
        emissive: emissive ? colorHex : 0x000000,
        emissiveIntensity: emissive ? 0.72 : 0,
      });
      if (!emissive) {
        attachSteppedRimLight(mat, 'coral-comic-rim-v1', 0xf48c6a, 0.44);
      }
      return mat;
    }

    case 'ink_hatching': {
      const mat = new THREE.MeshToonMaterial({
        color: colorHex,
        gradientMap: resources.inkHatchRamp,
        map: emissive ? null : resources.denseInkHatchTex,
        emissive: emissive ? colorHex : 0x000000,
        emissiveIntensity: emissive ? 0.75 : 0,
      });
      if (!emissive) {
        attachSteppedRimLight(mat, 'ink-hatching-rim-v1', 0xf5eedb, 0.28);
      }
      return mat;
    }

    case 'paper_cutout':
      return new THREE.MeshStandardMaterial({
        color: colorHex,
        flatShading: true,
        roughness: 0.96,
        metalness: 0.0,
        map: emissive ? null : resources.paperFiberTex,
        emissive: emissive ? colorHex : 0x000000,
        emissiveIntensity: emissive ? 0.65 : 0,
      });

    case 'rain_noir_iso': {
      const mat = new THREE.MeshStandardMaterial({
        color: colorHex,
        flatShading: false,
        roughness: 0.54,
        metalness: 0.08,
        envMapIntensity: 0.72,
        emissive: emissive ? colorHex : 0x000000,
        emissiveIntensity: emissive ? 1.15 : 0,
      });
      if (!emissive) {
        applyPixelQuantizedShading(mat, {
          diffuseSteps: 4,
          specGlintStrength: 1.05,
          rimColorHex: 0xff2d95,
          rimStrength: 0.36,
          topTintHex: 0xffb040,
          topTintStrength: 0.16,
          ditherStrength: 0.032,
          attachFacetNormalMap: true,
          normalScale: 0.54,
          cacheKeySuffix: 'rain-noir-env',
        });
      } else {
        mat.userData.pixelQuantized25D = true;
      }
      return mat;
    }

    case 'low_poly_editorial':
      return new THREE.MeshStandardMaterial({
        color: colorHex,
        flatShading: true,
        roughness: 0.82,
        metalness: 0.06,
        emissive: emissive ? colorHex : 0x000000,
        emissiveIntensity: emissive ? 0.9 : 0,
      });

    case 'clay_stopmotion':
      return new THREE.MeshStandardMaterial({
        color: colorHex,
        flatShading: false,
        roughness: 0.88,
        metalness: 0.0,
        emissive: emissive ? colorHex : 0x000000,
        emissiveIntensity: emissive ? 0.8 : 0,
      });

    case 'paper_diorama':
      return new THREE.MeshStandardMaterial({
        color: colorHex,
        flatShading: true,
        roughness: 0.96,
        metalness: 0.0,
        side: THREE.DoubleSide,
        emissive: emissive ? colorHex : 0x000000,
        emissiveIntensity: emissive ? 1.0 : 0,
      });

    case 'blueprint_cad':
      return new THREE.MeshStandardMaterial({
        color: colorHex,
        flatShading: false,
        roughness: 0.34,
        metalness: 0.45,
        emissive: emissive ? colorHex : 0x000000,
        emissiveIntensity: emissive ? 1.4 : 0,
      });

    case 'moroccan-kitchen-stopmo':
      return new THREE.MeshStandardMaterial({
        color: colorHex,
        flatShading: false,
        roughness: 0.85,
        metalness: 0.02,
        emissive: emissive ? colorHex : 0x000000,
        emissiveIntensity: emissive ? 0.75 : 0,
      });

    case 'relit-chiaroscuro':
      return new THREE.MeshStandardMaterial({
        color: colorHex,
        flatShading: false,
        roughness: 0.72,
        metalness: 0.08,
        emissive: emissive ? colorHex : 0x000000,
        emissiveIntensity: emissive ? 0.8 : 0,
      });

    case 'sahara-nocturne':
      return new THREE.MeshStandardMaterial({
        color: colorHex,
        flatShading: false,
        roughness: 0.86,
        metalness: 0.02,
        emissive: emissive ? colorHex : 0x000000,
        emissiveIntensity: emissive ? 0.85 : 0,
      });
  }
}

export type MoroccanMaterialPresetId =
  | 'terracotta'
  | 'cedar_board'
  | 'zellige_wall'
  | 'kefta_meat'
  | 'egg_white_clearcoat'
  | 'egg_yolk_clearcoat'
  | 'olive_oil_clearcoat'
  | 'simmer_broth_clearcoat'
  | 'hammered_copper'
  | 'fez_ceramic';

export interface MoroccanMaterialPresetSpec {
  readonly id: MoroccanMaterialPresetId;
  readonly label: string;
  readonly finish: 'matte' | 'satin' | 'clearcoat' | 'metallic';
  readonly roughness: number;
  readonly clearcoat?: number;
  readonly swatchHex: string;
  readonly summary: string;
}

/** Registered matte-vs-clearcoat PBR presets for the Moroccan Kitchen Material & Texture Engine. */
export const MOROCCAN_MATERIAL_PRESETS: readonly MoroccanMaterialPresetSpec[] = [
  {
    id: 'terracotta',
    label: 'Terracotta Clay',
    finish: 'matte',
    roughness: 0.85,
    swatchHex: '#b86b49',
    summary: '512×512 throwing rings + diagonal notched band bumpMap',
  },
  {
    id: 'cedar_board',
    label: 'Cedar Butcher-Block',
    finish: 'satin',
    roughness: 0.52,
    swatchHex: '#b9834e',
    summary: '512×512 oiled cedar planks (#b9834e–#8c582e) + beveled seams',
  },
  {
    id: 'zellige_wall',
    label: 'Zellige Tile Wall',
    finish: 'satin',
    roughness: 0.28,
    swatchHex: '#254c82',
    summary: '512×512 blue-and-ochre Moroccan geometric star tilework',
  },
  {
    id: 'kefta_meat',
    label: 'Spiced Kefta + Parsley',
    finish: 'satin',
    roughness: 0.45,
    swatchHex: '#6b3e26',
    summary: '512×512 seared beef (#6b3e26) + parsley flecks (#3f6e2d)',
  },
  {
    id: 'egg_white_clearcoat',
    label: 'Glossy Egg White',
    finish: 'clearcoat',
    roughness: 0.12,
    clearcoat: 0.9,
    swatchHex: '#fcfaf5',
    summary: 'MeshPhysicalMaterial clearcoat 0.90, roughness 0.12',
  },
  {
    id: 'egg_yolk_clearcoat',
    label: 'Amber Egg Yolk',
    finish: 'clearcoat',
    roughness: 0.05,
    clearcoat: 1.0,
    swatchHex: '#f5a623',
    summary: 'MeshPhysicalMaterial clearcoat 1.00, roughness 0.05',
  },
  {
    id: 'olive_oil_clearcoat',
    label: 'Olive Oil Pour',
    finish: 'clearcoat',
    roughness: 0.06,
    clearcoat: 1.0,
    swatchHex: '#d49b1a',
    summary: 'Translucent golden amber liquid (opacity 0.85, clearcoat 1.0)',
  },
  {
    id: 'simmer_broth_clearcoat',
    label: 'Tomato-Amber Broth',
    finish: 'clearcoat',
    roughness: 0.08,
    clearcoat: 1.0,
    swatchHex: '#c76818',
    summary: 'Simmering tagine sauce glaze (opacity 0.82, clearcoat 1.0)',
  },
  {
    id: 'hammered_copper',
    label: 'Hammered Copper',
    finish: 'metallic',
    roughness: 0.34,
    swatchHex: '#c4733b',
    summary: '512×512 dimpled copper cookware metalness 0.86',
  },
  {
    id: 'fez_ceramic',
    label: 'Fez Glazed Ceramic',
    finish: 'satin',
    roughness: 0.24,
    swatchHex: '#2f5d8a',
    summary: '512×512 hand-painted cobalt & ochre Fez vessel',
  },
];

/**
 * Instantiates a procedural Moroccan Kitchen PBR material (`MeshStandardMaterial` or
 * `MeshPhysicalMaterial`) along with any owned `CanvasTexture`s for clean disposal.
 */
export function createMoroccanSurfaceMaterial(
  preset: MoroccanMaterialPresetId,
  seed = 104729
): {
  material: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial;
  textures: THREE.Texture[];
} {
  switch (preset) {
    case 'terracotta': {
      const tex = createTerracottaClayTextures(seed);
      return {
        material: new THREE.MeshStandardMaterial({
          map: tex.albedo,
          bumpMap: tex.bump,
          bumpScale: 0.0085,
          roughness: 0.85,
          metalness: 0.02,
        }),
        textures: [tex.albedo, tex.bump],
      };
    }
    case 'cedar_board': {
      const tex = createCedarButcherBlockTextures(seed + 19);
      return {
        material: new THREE.MeshStandardMaterial({
          map: tex.albedo,
          bumpMap: tex.bump,
          bumpScale: 0.0055,
          roughness: 0.52,
          metalness: 0.03,
        }),
        textures: [tex.albedo, tex.bump],
      };
    }
    case 'zellige_wall': {
      const tex = createZelligeTileTextures(seed + 37);
      return {
        material: new THREE.MeshStandardMaterial({
          map: tex.albedo,
          bumpMap: tex.bump,
          bumpScale: 0.006,
          roughness: 0.28,
          metalness: 0.06,
        }),
        textures: [tex.albedo, tex.bump],
      };
    }
    case 'kefta_meat': {
      const tex = createKeftaTextures(seed + 53);
      return {
        material: new THREE.MeshStandardMaterial({
          map: tex.albedo,
          bumpMap: tex.bump,
          bumpScale: 0.0045,
          roughness: 0.45,
          metalness: 0.04,
        }),
        textures: [tex.albedo, tex.bump],
      };
    }
    case 'egg_white_clearcoat':
      return {
        material: new THREE.MeshPhysicalMaterial({
          color: 0xfcfaf5,
          roughness: 0.12,
          metalness: 0.0,
          clearcoat: 0.9,
          clearcoatRoughness: 0.1,
        }),
        textures: [],
      };
    case 'egg_yolk_clearcoat':
      return {
        material: new THREE.MeshPhysicalMaterial({
          color: 0xf5a623,
          roughness: 0.05,
          metalness: 0.0,
          clearcoat: 1.0,
          clearcoatRoughness: 0.04,
        }),
        textures: [],
      };
    case 'olive_oil_clearcoat':
      return {
        material: new THREE.MeshPhysicalMaterial({
          color: 0xd49b1a,
          roughness: 0.06,
          metalness: 0.0,
          clearcoat: 1.0,
          clearcoatRoughness: 0.05,
          transparent: true,
          opacity: 0.85,
        }),
        textures: [],
      };
    case 'simmer_broth_clearcoat':
      return {
        material: new THREE.MeshPhysicalMaterial({
          color: 0xc76818,
          roughness: 0.08,
          metalness: 0.0,
          clearcoat: 1.0,
          clearcoatRoughness: 0.06,
          transparent: true,
          opacity: 0.82,
        }),
        textures: [],
      };
    case 'hammered_copper': {
      const tex = createHammeredCopperTextures(seed + 71);
      return {
        material: new THREE.MeshStandardMaterial({
          map: tex.albedo,
          bumpMap: tex.bump,
          bumpScale: 0.004,
          roughness: 0.34,
          metalness: 0.86,
        }),
        textures: [tex.albedo, tex.bump],
      };
    }
    case 'fez_ceramic': {
      const tex = createFezCeramicPotTextures(seed + 89);
      return {
        material: new THREE.MeshStandardMaterial({
          map: tex.albedo,
          bumpMap: tex.bump,
          bumpScale: 0.003,
          roughness: 0.24,
          metalness: 0.06,
        }),
        textures: [tex.albedo, tex.bump],
      };
    }
  }
}

/**
 * Creates crisp `THREE.EdgesGeometry(geom, 28)` dark ink `LineSegments` (`#0a0a0c` default).
 * Toggled dynamically per `styleMode` (strong on `cel-comic` & `high-contrast-noir`,
 * optional subtle on `flat-lowpoly`, off on `stylized-3d`).
 */
export function createInkEdgeSegments(
  geom: THREE.BufferGeometry,
  lineMaterial: THREE.LineBasicMaterial,
  thresholdDeg = 28
): THREE.LineSegments {
  const edgesGeo = new THREE.EdgesGeometry(geom, thresholdDeg);
  return new THREE.LineSegments(edgesGeo, lineMaterial);
}

/** Updates the shared dark ink LineBasicMaterial to match the active `styleMode`. */
export function configureInkEdgeMaterial(
  lineMaterial: THREE.LineBasicMaterial,
  mode: StyleMode
): void {
  const spec = STYLE_REGISTRY[mode];
  lineMaterial.color.setHex(spec.edgeColorHex);
  lineMaterial.transparent = true;
  lineMaterial.opacity = spec.edgeOpacity > 0 ? spec.edgeOpacity : 0.4;
}
