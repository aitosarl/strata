import * as THREE from 'three';
import { mulberry32 } from '../../ink_engine/prng';
import {
  createBuiltStyleMaterials,
  type BuiltStyleMaterials,
  type StylePackPalette,
} from '../stylePack';

export const PAPER_DIORAMA_PALETTE: StylePackPalette = {
  bg: 0x262938,
  fog: 0x323548,
  ground: 0xd9cbb5,
  groundAccent: 0xc2ad8f,
  architecturePrimary: 0xf0e5d1,
  architectureSecondary: 0xdecbb0,
  roof: 0xb85640,
  propPrimary: 0x4b7064,
  propAccent: 0xd99b45,
  actorPrimary: 0x2f485e,
  actorSecondary: 0xc45d44,
  actorAccent: 0xe3b259,
  actorSkin: 0xf4dec6,
  actorHair: 0x2c2420,
  emissiveAccent: 0xffe6a8,
  lineColor: 0x3b3026,
};

/**
 * Generates a deterministic matte cotton-paper fiber albedo + bump DataTexture.
 * Subtle woven pulp fibers and kraft flecks give cardstock layers authentic tactile grain.
 */
function createCardstockFiberTextures(seed = 6211): {
  albedo: THREE.DataTexture;
  bump: THREE.DataTexture;
} {
  const size = 96;
  const rng = mulberry32(seed);
  const albedoData = new Uint8Array(size * size * 4);
  const bumpData = new Uint8Array(size * size * 4);

  // Pre-seed short deterministic pulp fibers
  const fiberField = new Float32Array(size * size);
  for (let f = 0; f < 140; f++) {
    const fx = rng() * size;
    const fy = rng() * size;
    const ang = rng() * Math.PI * 2;
    const len = 4 + rng() * 10;
    const sign = rng() > 0.5 ? 1 : -1;
    for (let s = 0; s < len; s++) {
      const px = Math.floor((fx + Math.cos(ang) * s + size) % size);
      const py = Math.floor((fy + Math.sin(ang) * s + size) % size);
      fiberField[py * size + px] += sign * 0.45;
    }
  }

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const tooth = (rng() - 0.5) * 14 + fiberField[i] * 14;
      const aVal = Math.max(210, Math.min(255, Math.round(244 + tooth * 0.65)));
      const bVal = Math.max(0, Math.min(255, Math.round(128 + tooth * 3.2)));
      const idx = i * 4;
      albedoData[idx] = aVal;
      albedoData[idx + 1] = Math.max(204, aVal - 3);
      albedoData[idx + 2] = Math.max(195, aVal - 8);
      albedoData[idx + 3] = 255;

      bumpData[idx] = bVal;
      bumpData[idx + 1] = bVal;
      bumpData[idx + 2] = bVal;
      bumpData[idx + 3] = 255;
    }
  }

  const albedo = new THREE.DataTexture(albedoData, size, size, THREE.RGBAFormat);
  albedo.wrapS = THREE.RepeatWrapping;
  albedo.wrapT = THREE.RepeatWrapping;
  albedo.repeat.set(4, 4);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.needsUpdate = true;

  const bump = new THREE.DataTexture(bumpData, size, size, THREE.RGBAFormat);
  bump.wrapS = THREE.RepeatWrapping;
  bump.wrapT = THREE.RepeatWrapping;
  bump.repeat.set(4, 4);
  bump.colorSpace = THREE.NoColorSpace;
  bump.needsUpdate = true;

  return { albedo, bump };
}

export function buildPaperDioramaMaterials(
  paletteOverrides?: Partial<StylePackPalette>
): BuiltStyleMaterials {
  const p: StylePackPalette = { ...PAPER_DIORAMA_PALETTE, ...(paletteOverrides ?? {}) };
  const { albedo, bump } = createCardstockFiberTextures(6217);

  const makeCardstock = (color: number, bumpScale = 0.018) =>
    new THREE.MeshStandardMaterial({
      color,
      flatShading: true,
      roughness: 0.96,
      metalness: 0.0,
      map: albedo,
      bumpMap: bump,
      bumpScale,
      side: THREE.DoubleSide,
    });

  const slots: Record<string, THREE.Material> = {
    ground: makeCardstock(p.ground, 0.022),
    groundAccent: makeCardstock(p.groundAccent, 0.024),
    archPrimary: makeCardstock(p.architecturePrimary, 0.018),
    archSecondary: makeCardstock(p.architectureSecondary, 0.02),
    roof: makeCardstock(p.roof, 0.02),
    foliage: makeCardstock(p.propPrimary, 0.022),
    skyRear: makeCardstock(0x3a435e, 0.014),
    skyMid: makeCardstock(0x525d7a, 0.014),
    brassPin: new THREE.MeshStandardMaterial({
      color: p.actorAccent,
      roughness: 0.28,
      metalness: 0.82,
    }),
    emissive: new THREE.MeshStandardMaterial({
      color: p.emissiveAccent,
      emissive: p.emissiveAccent,
      emissiveIntensity: 1.4,
      roughness: 0.9,
      metalness: 0.0,
      side: THREE.DoubleSide,
    }),
    actorPrimary: makeCardstock(p.actorPrimary, 0.018),
    actorSecondary: makeCardstock(p.actorSecondary, 0.018),
    actorAccent: makeCardstock(p.actorAccent, 0.016),
    actorSkin: makeCardstock(p.actorSkin, 0.015),
    actorHair: makeCardstock(p.actorHair, 0.02),
    cutEdge: new THREE.LineBasicMaterial({
      color: p.lineColor,
      transparent: true,
      opacity: 0.52,
    }),
  };

  return createBuiltStyleMaterials('paper_diorama', slots, [albedo, bump]);
}
