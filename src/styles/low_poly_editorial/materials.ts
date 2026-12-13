import * as THREE from 'three';
import { mulberry32 } from '../../ink_engine/prng';
import {
  createBuiltStyleMaterials,
  type BuiltStyleMaterials,
  type StylePackPalette,
} from '../stylePack';

export const LOW_POLY_EDITORIAL_PALETTE: StylePackPalette = {
  bg: 0x1d2d44,
  fog: 0x243852,
  ground: 0x2f435a,
  groundAccent: 0x455f7a,
  architecturePrimary: 0xd9cbb8,
  architectureSecondary: 0xb59f88,
  roof: 0xc95b3c,
  propPrimary: 0x3b6978,
  propAccent: 0xe8a838,
  actorPrimary: 0x264653,
  actorSecondary: 0xe76f51,
  actorAccent: 0xf4a261,
  actorSkin: 0xe6be9e,
  actorHair: 0x1f242d,
  emissiveAccent: 0xffd166,
  lineColor: 0x162230,
};

/** Deterministic angular facet bump/grain DataTexture (linear space). */
function createFacetGrainBumpTexture(seed = 4101): THREE.DataTexture {
  const size = 64;
  const rng = mulberry32(seed);
  const data = new Uint8Array(size * size * 4);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Crisp diagonal editorial grain
      const tri = ((x + y) % 8 < 4 ? 132 : 118) + Math.floor((rng() - 0.5) * 18);
      const v = Math.max(0, Math.min(255, tri));
      const idx = (y * size + x) * 4;
      data[idx] = v;
      data[idx + 1] = v;
      data[idx + 2] = v;
      data[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function buildLowPolyEditorialMaterials(
  paletteOverrides?: Partial<StylePackPalette>
): BuiltStyleMaterials {
  const p: StylePackPalette = { ...LOW_POLY_EDITORIAL_PALETTE, ...(paletteOverrides ?? {}) };
  const facetBump = createFacetGrainBumpTexture(4109);

  const slots: Record<string, THREE.Material> = {
    ground: new THREE.MeshStandardMaterial({
      color: p.ground,
      flatShading: true,
      roughness: 0.9,
      metalness: 0.04,
      bumpMap: facetBump,
      bumpScale: 0.015,
    }),
    groundAccent: new THREE.MeshStandardMaterial({
      color: p.groundAccent,
      flatShading: true,
      roughness: 0.84,
      metalness: 0.06,
    }),
    archPrimary: new THREE.MeshStandardMaterial({
      color: p.architecturePrimary,
      flatShading: true,
      roughness: 0.82,
      metalness: 0.04,
      bumpMap: facetBump,
      bumpScale: 0.012,
    }),
    archSecondary: new THREE.MeshStandardMaterial({
      color: p.architectureSecondary,
      flatShading: true,
      roughness: 0.78,
      metalness: 0.06,
    }),
    roof: new THREE.MeshStandardMaterial({
      color: p.roof,
      flatShading: true,
      roughness: 0.72,
      metalness: 0.08,
    }),
    foliage: new THREE.MeshStandardMaterial({
      color: p.propPrimary,
      flatShading: true,
      roughness: 0.86,
      metalness: 0.02,
    }),
    metal: new THREE.MeshStandardMaterial({
      color: p.propAccent,
      flatShading: true,
      roughness: 0.28,
      metalness: 0.76,
    }),
    emissive: new THREE.MeshStandardMaterial({
      color: p.emissiveAccent,
      emissive: p.emissiveAccent,
      emissiveIntensity: 1.35,
      flatShading: true,
      roughness: 0.35,
      metalness: 0.1,
    }),
    actorPrimary: new THREE.MeshStandardMaterial({
      color: p.actorPrimary,
      flatShading: true,
      roughness: 0.68,
      metalness: 0.06,
    }),
    actorSecondary: new THREE.MeshStandardMaterial({
      color: p.actorSecondary,
      flatShading: true,
      roughness: 0.62,
      metalness: 0.08,
    }),
    actorAccent: new THREE.MeshStandardMaterial({
      color: p.actorAccent,
      flatShading: true,
      roughness: 0.34,
      metalness: 0.55,
    }),
    actorSkin: new THREE.MeshStandardMaterial({
      color: p.actorSkin,
      flatShading: true,
      roughness: 0.76,
      metalness: 0.02,
    }),
    actorHair: new THREE.MeshStandardMaterial({
      color: p.actorHair,
      flatShading: true,
      roughness: 0.82,
      metalness: 0.04,
    }),
    creaseLine: new THREE.LineBasicMaterial({
      color: p.lineColor,
      transparent: true,
      opacity: 0.36,
    }),
  };

  return createBuiltStyleMaterials('low_poly_editorial', slots, [facetBump]);
}
