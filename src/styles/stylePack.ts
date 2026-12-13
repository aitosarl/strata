import * as THREE from 'three';
import type {
  ActorMotionMode,
  ActorPlacement,
  CharacterArchetype3D,
  EnvironmentArchetype,
} from '../types/story3d';

/**
 * Canonical native StylePack identifiers.
 * Every StylePack lives in `src/styles/<styleId>/` and implements its own
 * independent Character, Environment, Material Physics, and Lighting Rig builders.
 */
export type StylePackId =
  | 'low_poly_editorial'
  | 'clay_stopmotion'
  | 'paper_diorama'
  | 'blueprint_cad'
  | 'moroccan-kitchen-stopmo'
  | 'relit-chiaroscuro'
  | 'sahara-nocturne';

export interface StylePackPalette {
  bg: number;
  fog: number;
  ground: number;
  groundAccent: number;
  architecturePrimary: number;
  architectureSecondary: number;
  roof: number;
  propPrimary: number;
  propAccent: number;
  actorPrimary: number;
  actorSecondary: number;
  actorAccent: number;
  actorSkin: number;
  actorHair: number;
  emissiveAccent: number;
  lineColor: number;
}

export interface StyleCharacterPoseState {
  id: string;
  archetype: CharacterArchetype3D;
  motion: ActorMotionMode;
  prop?: ActorPlacement['prop'];
  facingRad: number;
  /** Beat-local progress [0..1]. */
  phase: number;
  /** Timeline clock in seconds. */
  timeSec: number;
}

export interface StyleLightingState {
  keyColor: string;
  keyIntensity: number;
  keyAzimuthDeg: number;
  keyElevationDeg: number;
  fillColor: string;
  ambientFill: number;
  rimColor: string;
  rimIntensity: number;
  rimAngleDeg: number;
  shadowContrast: number;
  fogColor: number;
  fogDensity: number;
  isSoftwareGl: boolean;
}

export interface BuiltStyleMaterials {
  readonly styleId: StylePackId;
  readonly slots: Record<string, THREE.Material>;
  readonly textures: THREE.Texture[];
  dispose(): void;
}

export interface BuiltStyleCharacter {
  readonly styleId: StylePackId;
  readonly root: THREE.Group;
  /** Exact normalized metric character height (guaranteed 1.75m). */
  readonly heightM: number;
  readonly contactShadow: THREE.Mesh;
  updatePose(pose: StyleCharacterPoseState): void;
  dispose(): void;
}

export interface BuiltStyleEnvironment {
  readonly styleId: StylePackId;
  readonly setId: EnvironmentArchetype;
  readonly root: THREE.Group;
  readonly groundMesh: THREE.Mesh;
  readonly foregroundGroup: THREE.Group;
  readonly midgroundGroup: THREE.Group;
  readonly backgroundGroup: THREE.Group;
  readonly skyBackdrop: THREE.Object3D;
  update(setPieceProgress: number, timeSec: number): void;
  dispose(): void;
}

export interface BuiltStyleLightingRig {
  readonly styleId: StylePackId;
  readonly root: THREE.Group;
  readonly keyLight: THREE.DirectionalLight;
  readonly fillLight: THREE.HemisphereLight;
  readonly rimLight: THREE.DirectionalLight;
  readonly accentLights: THREE.Light[];
  readonly fog: THREE.Fog | THREE.FogExp2;
  readonly backgroundColor: THREE.Color;
  readonly toneMapping: THREE.ToneMapping;
  readonly toneMappingExposure: number;
  readonly shadowMapType: THREE.ShadowMapType;
  applyState(state: StyleLightingState): void;
  dispose(): void;
}

/**
 * STRICT STYLE-NATIVE GEOMETRY CONTRACT (`StylePack`).
 *
 * Switching `styleId` MUST NEVER act as a color swap, shader overlay, or post-process filter
 * on shared meshes. Every registered style constructs its own independent Character, Environment,
 * Material Physics, and Lighting Rig from scratch and disposes cleanly on unmount.
 */
export interface StylePack {
  readonly id: StylePackId;
  readonly label: string;
  readonly version: string;
  readonly summary: string;
  readonly defaultPalette: StylePackPalette;
  buildMaterials(palette?: Partial<StylePackPalette>): BuiltStyleMaterials;
  buildCharacter(
    poseState: StyleCharacterPoseState,
    seed: number,
    materials?: BuiltStyleMaterials
  ): BuiltStyleCharacter;
  buildEnvironment(
    setId: EnvironmentArchetype,
    seed: number,
    materials?: BuiltStyleMaterials
  ): BuiltStyleEnvironment;
  buildLightingRig(lightingState: StyleLightingState): BuiltStyleLightingRig;
}

/** Canonical character height in meters preserved across every StylePack. */
export const STANDARD_CHARACTER_HEIGHT_M = 1.75;

/**
 * Deeply disposes every BufferGeometry, Material, and owned Texture under `root`.
 * Marks `root.userData.disposed = true` for deterministic lifecycle verification.
 */
export function disposeObjectTree(root: THREE.Object3D, disposeMaterials = true): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();

  root.traverse((obj) => {
    const geom = (obj as THREE.Mesh).geometry;
    if (geom && typeof geom.dispose === 'function') {
      geometries.add(geom);
    }
    if (disposeMaterials) {
      const mat = (obj as THREE.Mesh).material;
      if (Array.isArray(mat)) {
        for (const m of mat) {
          if (m) materials.add(m);
        }
      } else if (mat) {
        materials.add(mat);
      }
    }
  });

  if (disposeMaterials) {
    for (const m of materials) {
      const rec = m as unknown as Record<string, unknown>;
      for (const key of [
        'map',
        'normalMap',
        'bumpMap',
        'roughnessMap',
        'metalnessMap',
        'emissiveMap',
        'alphaMap',
        'gradientMap',
      ]) {
        const tex = rec[key];
        if (tex && typeof (tex as THREE.Texture).dispose === 'function') {
          textures.add(tex as THREE.Texture);
        }
      }
      m.dispose();
    }
    for (const t of textures) {
      t.dispose();
    }
  }

  for (const g of geometries) {
    g.dispose();
  }

  root.userData.disposed = true;
}

/**
 * Stamps style ownership metadata onto every mesh and line inside `root`
 * so QA & isolation tests can assert zero geometry/material reuse across StylePacks.
 */
export function tagStyleOwnership(
  root: THREE.Object3D,
  styleId: StylePackId,
  moduleKind: 'character' | 'environment' | 'prop'
): void {
  root.userData.stylePackId = styleId;
  root.userData.styleId = styleId;
  root.userData.nativeModuleKind = moduleKind;

  root.traverse((obj) => {
    obj.userData.stylePackId = styleId;
    obj.userData.styleId = styleId;
    obj.userData.nativeModuleKind = moduleKind;
    const geom = (obj as THREE.Mesh).geometry;
    if (geom) {
      geom.userData = {
        ...(geom.userData ?? {}),
        stylePackId: styleId,
        nativeModuleKind: moduleKind,
      };
    }
    const mat = (obj as THREE.Mesh).material;
    if (Array.isArray(mat)) {
      for (const m of mat) {
        if (m) m.userData.stylePackId = styleId;
      }
    } else if (mat) {
      mat.userData.stylePackId = styleId;
    }
  });
}

/**
 * Creates a soft procedural radial contact shadow disk seated flush at `y = 0.004`.
 * Each StylePack gets its own private geometry + material + DataTexture (zero sharing).
 */
export function createStyleContactShadow(
  styleId: StylePackId,
  radius = 0.42,
  opacity = 0.44,
  tintHex = 0x05080f
): THREE.Mesh {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  const c = new THREE.Color(tintHex);
  const rByte = Math.round(c.r * 255);
  const gByte = Math.round(c.g * 255);
  const bByte = Math.round(c.b * 255);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x / (size - 1)) * 2 - 1;
      const dy = (y / (size - 1)) * 2 - 1;
      const d = Math.hypot(dx, dy);
      const falloff = Math.max(0, 1 - d);
      const alpha = Math.round(falloff * falloff * 255);
      const idx = (y * size + x) * 4;
      data[idx] = rByte;
      data[idx + 1] = gByte;
      data[idx + 2] = bByte;
      data[idx + 3] = alpha;
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;

  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    opacity,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  mat.userData.stylePackId = styleId;

  const geo = new THREE.PlaneGeometry(radius * 2, radius * 2);
  geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = `${styleId}_contact_shadow`;
  mesh.position.y = 0.004;
  mesh.userData.isContactShadow = true;
  mesh.userData.stylePackId = styleId;
  return mesh;
}

/**
 * Normalizes a freshly constructed character assembly so its feet sit at exact `y = 0.000`
 * and its crown sits at exact `targetHeightM` (`1.75m`), preserving all camera framing timelines.
 */
export function normalizeCharacterHeightAndGround(
  bodyGroup: THREE.Group,
  targetHeightM = STANDARD_CHARACTER_HEIGHT_M
): number {
  bodyGroup.updateMatrixWorld(true);
  const box = new THREE.Box3();
  const childBox = new THREE.Box3();
  let hasBounds = false;

  bodyGroup.traverse((obj) => {
    if (obj.userData?.isContactShadow) return;
    if (obj instanceof THREE.Mesh && obj.geometry) {
      obj.geometry.computeBoundingBox();
      if (obj.geometry.boundingBox) {
        childBox.copy(obj.geometry.boundingBox).applyMatrix4(obj.matrixWorld);
        if (!hasBounds) {
          box.copy(childBox);
          hasBounds = true;
        } else {
          box.union(childBox);
        }
      }
    }
  });

  if (!hasBounds) return targetHeightM;
  const rawHeight = Math.max(0.001, box.max.y - box.min.y);
  const scaleFactor = targetHeightM / rawHeight;
  bodyGroup.scale.multiplyScalar(scaleFactor);
  bodyGroup.updateMatrixWorld(true);

  // Re-measure minY across meshes (excluding contact shadow) after uniform scale and ground cleanly at y = 0
  const postBox = new THREE.Box3();
  let hasPost = false;
  bodyGroup.traverse((obj) => {
    if (obj.userData?.isContactShadow) return;
    if (obj instanceof THREE.Mesh && obj.geometry && obj.geometry.boundingBox) {
      childBox.copy(obj.geometry.boundingBox).applyMatrix4(obj.matrixWorld);
      if (!hasPost) {
        postBox.copy(childBox);
        hasPost = true;
      } else {
        postBox.union(childBox);
      }
    }
  });
  if (hasPost) {
    bodyGroup.position.y -= postBox.min.y;
    bodyGroup.updateMatrixWorld(true);
  }
  return targetHeightM;
}

/**
 * Helper to create a clean `BuiltStyleMaterials` wrapper with guaranteed `dispose()`.
 */
export function createBuiltStyleMaterials(
  styleId: StylePackId,
  slots: Record<string, THREE.Material>,
  textures: THREE.Texture[]
): BuiltStyleMaterials {
  for (const [slotName, mat] of Object.entries(slots)) {
    mat.userData.stylePackId = styleId;
    mat.userData.styleSlot = slotName;
  }
  return {
    styleId,
    slots,
    textures,
    dispose() {
      const disposedMats = new Set<THREE.Material>();
      for (const m of Object.values(slots)) {
        if (!disposedMats.has(m)) {
          disposedMats.add(m);
          m.dispose();
        }
      }
      for (const t of textures) {
        t.dispose();
      }
    },
  };
}
