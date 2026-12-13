import * as THREE from 'three';
import {
  createBuiltStyleMaterials,
  type BuiltStyleMaterials,
  type StylePackPalette,
} from '../stylePack';

export const BLUEPRINT_CAD_PALETTE: StylePackPalette = {
  bg: 0x061221,
  fog: 0x071526,
  ground: 0x071424,
  groundAccent: 0x102a47,
  architecturePrimary: 0x14385c,
  architectureSecondary: 0x0e2a45,
  roof: 0x1a4873,
  propPrimary: 0x1e4f7a,
  propAccent: 0xffb43a,
  actorPrimary: 0x15436e,
  actorSecondary: 0x265985,
  actorAccent: 0xffb43a,
  actorSkin: 0x1d4f7c,
  actorHair: 0x0f2d4d,
  emissiveAccent: 0x2cecff,
  lineColor: 0x35e8ff,
};

/**
 * Generates a crisp deterministic CAD drafting floor grid DataTexture
 * with major meter subdivisions, minor 0.25m ticks, and crosshair intersections.
 */
function createCadGridTexture(): THREE.DataTexture {
  const size = 128;
  const data = new Uint8Array(size * size * 4);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const major = x === 0 || y === 0 || x === 1 || y === 1;
      const minor = x % 32 === 0 || y % 32 === 0;
      const sub = x % 8 === 0 || y % 8 === 0;

      // Deep Prussian blueprint base #071424
      let r = 7;
      let g = 20;
      let b = 36;

      if (major) {
        r = 46;
        g = 216;
        b = 245;
      } else if (minor) {
        r = 22;
        g = 112;
        b = 152;
      } else if (sub) {
        r = 12;
        g = 44;
        b = 72;
      }

      const idx = (y * size + x) * 4;
      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = b;
      data[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(48, 48);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function buildBlueprintCadMaterials(
  paletteOverrides?: Partial<StylePackPalette>
): BuiltStyleMaterials {
  const p: StylePackPalette = { ...BLUEPRINT_CAD_PALETTE, ...(paletteOverrides ?? {}) };
  const gridTex = createCadGridTexture();

  const slots: Record<string, THREE.Material> = {
    ground: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: gridTex,
      roughness: 0.72,
      metalness: 0.14,
    }),
    // Semi-translucent cutaway technical shell revealing internal mechanical cores
    shellTranslucent: new THREE.MeshStandardMaterial({
      color: p.architecturePrimary,
      roughness: 0.32,
      metalness: 0.2,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    actorShell: new THREE.MeshStandardMaterial({
      color: p.actorPrimary,
      roughness: 0.34,
      metalness: 0.25,
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    // Solid machined internal skeleton & structural I-beam cores
    internalSteel: new THREE.MeshStandardMaterial({
      color: 0x3b638a,
      roughness: 0.3,
      metalness: 0.78,
    }),
    internalBrass: new THREE.MeshStandardMaterial({
      color: p.propAccent,
      emissive: 0x804b08,
      emissiveIntensity: 0.55,
      roughness: 0.26,
      metalness: 0.84,
    }),
    cyanGlow: new THREE.MeshStandardMaterial({
      color: p.emissiveAccent,
      emissive: p.emissiveAccent,
      emissiveIntensity: 1.6,
      roughness: 0.2,
      metalness: 0.1,
    }),
    amberGlow: new THREE.MeshStandardMaterial({
      color: p.propAccent,
      emissive: p.propAccent,
      emissiveIntensity: 1.45,
      roughness: 0.22,
      metalness: 0.15,
    }),
    // Crisp CAD technical EdgesGeometry line overlays
    cyanEdge: new THREE.LineBasicMaterial({
      color: p.lineColor,
      transparent: true,
      opacity: 0.92,
    }),
    amberEdge: new THREE.LineBasicMaterial({
      color: p.propAccent,
      transparent: true,
      opacity: 0.9,
    }),
    dimEdge: new THREE.LineBasicMaterial({
      color: 0x2a8fb8,
      transparent: true,
      opacity: 0.5,
    }),
  };

  return createBuiltStyleMaterials('blueprint_cad', slots, [gridTex]);
}
