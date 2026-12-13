import * as THREE from 'three';
import { mulberry32 } from '../../ink_engine/prng';
import {
  createBuiltStyleMaterials,
  type BuiltStyleMaterials,
  type StylePackPalette,
} from '../stylePack';

export const CLAY_STOPMOTION_PALETTE: StylePackPalette = {
  bg: 0x3b3545,
  fog: 0x4b4254,
  ground: 0x6b6054,
  groundAccent: 0x8f7e6c,
  architecturePrimary: 0xdfb992,
  architectureSecondary: 0xc98f70,
  roof: 0xa64b3c,
  propPrimary: 0x5c805c,
  propAccent: 0xe3a84f,
  actorPrimary: 0x4c7c7a,
  actorSecondary: 0xcf6a4c,
  actorAccent: 0xe8b85a,
  actorSkin: 0xf0c19d,
  actorHair: 0x472f24,
  emissiveAccent: 0xffe29c,
  lineColor: 0x2b201b,
};

/**
 * Generates a deterministic polymer-clay thumbprint / organic fingerprint bump DataTexture.
 * Gives every sculpted clay surface tactile handmade micro-ridges under soft studio lights.
 */
function createClayFingerprintBumpTexture(seed = 7731): THREE.DataTexture {
  const size = 96;
  const rng = mulberry32(seed);
  const data = new Uint8Array(size * size * 4);

  // 3 deterministic thumbprint whorl centers
  const whorls = [
    { cx: 0.28, cy: 0.32, freq: 34 },
    { cx: 0.72, cy: 0.64, freq: 29 },
    { cx: 0.45, cy: 0.82, freq: 38 },
  ];

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      let ridge = 0;
      for (const w of whorls) {
        const dx = u - w.cx;
        const dy = v - w.cy;
        const dist = Math.hypot(dx * 1.25, dy * 0.85);
        const mask = Math.exp(-dist * 4.2);
        ridge += Math.sin(dist * w.freq + Math.atan2(dy, dx) * 1.5) * mask;
      }
      const grain = (rng() - 0.5) * 0.32;
      const val = Math.max(0, Math.min(255, Math.round(128 + (ridge * 0.42 + grain) * 85)));
      const idx = (y * size + x) * 4;
      data[idx] = val;
      data[idx + 1] = val;
      data[idx + 2] = val;
      data[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function buildClayStopmotionMaterials(
  paletteOverrides?: Partial<StylePackPalette>
): BuiltStyleMaterials {
  const p: StylePackPalette = { ...CLAY_STOPMOTION_PALETTE, ...(paletteOverrides ?? {}) };
  const clayBump = createClayFingerprintBumpTexture(7741);

  const makeClay = (color: number, roughness = 0.88, bumpScale = 0.032) =>
    new THREE.MeshStandardMaterial({
      color,
      flatShading: false,
      roughness,
      metalness: 0.0,
      bumpMap: clayBump,
      bumpScale,
    });

  const slots: Record<string, THREE.Material> = {
    ground: makeClay(p.ground, 0.92, 0.042),
    groundAccent: makeClay(p.groundAccent, 0.89, 0.038),
    archPrimary: makeClay(p.architecturePrimary, 0.88, 0.034),
    archSecondary: makeClay(p.architectureSecondary, 0.88, 0.036),
    roof: makeClay(p.roof, 0.86, 0.032),
    foliage: makeClay(p.propPrimary, 0.9, 0.045),
    wood: makeClay(0x6e4f3a, 0.9, 0.038),
    cloud: makeClay(0xf2ebe1, 0.94, 0.028),
    metal: new THREE.MeshStandardMaterial({
      color: p.propAccent,
      roughness: 0.56,
      metalness: 0.25,
      bumpMap: clayBump,
      bumpScale: 0.018,
    }),
    emissive: new THREE.MeshStandardMaterial({
      color: p.emissiveAccent,
      emissive: p.emissiveAccent,
      emissiveIntensity: 1.25,
      roughness: 0.65,
      metalness: 0.0,
    }),
    actorPrimary: makeClay(p.actorPrimary, 0.88, 0.035),
    actorSecondary: makeClay(p.actorSecondary, 0.88, 0.035),
    actorAccent: makeClay(p.actorAccent, 0.84, 0.025),
    actorSkin: makeClay(p.actorSkin, 0.87, 0.028),
    actorHair: makeClay(p.actorHair, 0.9, 0.04),
    // Glossy plasticine bead eyes + crisp specular white catchlight
    beadEye: new THREE.MeshStandardMaterial({
      color: 0x121012,
      roughness: 0.14,
      metalness: 0.05,
    }),
    eyeCatchlight: new THREE.MeshBasicMaterial({
      color: 0xffffff,
    }),
  };

  return createBuiltStyleMaterials('clay_stopmotion', slots, [clayBump]);
}
