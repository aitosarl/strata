import * as THREE from 'three';
import {
  createLigneClaireCelMaterial,
  type LigneClaireLookDevConfig,
} from '../ligneClaireCelShader';
import type { ChapterPainterlyAoPack, ChapterSetId } from '../painterlyAoMaps';

export type { ChapterSetId };

export interface ZoomedStillPreset {
  id: 'wide' | 'landmark' | 'sightline' | 'detail';
  label: string;
  pos: [number, number, number];
  target: [number, number, number];
  fov: number;
  focusNote: string;
}

export interface GroundedPropRecord {
  name: string;
  object: THREE.Object3D;
  expectedMinY: number;
}

export interface GroundingViolation {
  name: string;
  expectedMinY: number;
  actualMinY: number;
  errorM: number;
}

export interface ChapterGroundingAudit {
  chapterId: ChapterSetId;
  passed: boolean;
  checkedCount: number;
  maxErrorM: number;
  floatingProps: GroundingViolation[];
}

export interface ChapterOrbitConfig {
  target: [number, number, number];
  radius: number;
  radiusSwing: number;
  height: number;
  heightSwing: number;
  azStartDeg: number;
  azEndDeg: number;
  fov: number;
}

export interface BuiltChapterSet3D {
  id: ChapterSetId;
  label: string;
  shortLabel: string;
  subtitle: string;
  bpyScriptPath: string;
  root: THREE.Group;
  celMaterials: THREE.ShaderMaterial[];
  geometries: THREE.BufferGeometry[];
  textures: ChapterPainterlyAoPack;
  sunDirection: THREE.Vector3;
  godRayOrigin: THREE.Vector3;
  puppetAnchor: [number, number, number];
  puppetYaw: number;
  backgroundHex: number;
  themePatch: Partial<LigneClaireLookDevConfig>;
  orbitConfig: ChapterOrbitConfig;
  stillPresets: ZoomedStillPreset[];
  groundingRecords: GroundedPropRecord[];
  dispose(): void;
}

/** Shifts a BufferGeometry vertically so its exact local boundingBox.min.y equals targetMinY. */
export function seatGeometryAtMinY(
  geo: THREE.BufferGeometry,
  targetMinY = 0
): THREE.BufferGeometry {
  geo.computeBoundingBox();
  if (geo.boundingBox) {
    const dy = targetMinY - geo.boundingBox.min.y;
    if (Math.abs(dy) > 1e-6) {
      geo.translate(0, dy, 0);
      geo.computeBoundingBox();
    }
  }
  return geo;
}

/**
 * Normalizes planar UVs on extruded architectural walls so U spans [0..1] across width
 * and V spans [0..1] from y=0 (ground AO seam) to y=height (top cornice AO).
 */
export function normalizeWallPlanarUvs(
  geo: THREE.BufferGeometry,
  width: number,
  height: number
): THREE.BufferGeometry {
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  if (!pos || !uv) return geo;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const u = (x + z * 0.4 + width * 0.5) / Math.max(0.001, width);
    const v = Math.max(0, Math.min(1, y / Math.max(0.001, height)));
    uv.setXY(i, u, v);
  }
  uv.needsUpdate = true;
  return geo;
}

/**
 * Clean procedural arched architectural bay (ZERO box-stacking):
 * - Manifold extruded wall profile with an open walk-through Roman semicircular arch
 *   OR Islamic pointed horseshoe arch (`pointed: true`), seated cleanly at y = 0.0.
 */
export function buildArchedBayGeometry(
  width: number,
  height: number,
  thickness: number,
  archWidth: number,
  springHeight: number,
  pointed: boolean
): THREE.BufferGeometry {
  const hw = width * 0.5;
  const aw = archWidth * 0.5;
  const shape = new THREE.Shape();

  shape.moveTo(-hw, 0);
  shape.lineTo(-aw, 0);

  if (!pointed) {
    shape.lineTo(-aw, springHeight);
    shape.absarc(0, springHeight, aw, Math.PI, 0, true);
    shape.lineTo(aw, 0);
  } else {
    const neckY = springHeight - 0.14;
    const apexY = springHeight + aw * 1.18;
    shape.lineTo(-aw * 0.94, neckY);
    shape.quadraticCurveTo(-aw * 1.08, springHeight + aw * 0.35, 0, apexY);
    shape.quadraticCurveTo(aw * 1.08, springHeight + aw * 0.35, aw * 0.94, neckY);
    shape.lineTo(aw, 0);
  }

  shape.lineTo(hw, 0);
  shape.lineTo(hw, height);
  shape.lineTo(-hw, height);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: 0.02,
    bevelSize: 0.018,
    bevelSegments: 2,
    curveSegments: 20,
  });
  geo.translate(0, 0, -thickness * 0.5);
  seatGeometryAtMinY(geo, 0);
  normalizeWallPlanarUvs(geo, width, height);
  return geo;
}

/** Classical LatheGeometry column with attic base, entasis shaft, astragal, bell capital & abacus. */
export function buildClassicalColumnGeometry(
  radius: number,
  height: number
): THREE.BufferGeometry {
  const pts = [
    new THREE.Vector2(0.001, 0.0),
    new THREE.Vector2(radius * 1.48, 0.0),
    new THREE.Vector2(radius * 1.48, height * 0.045),
    new THREE.Vector2(radius * 1.28, height * 0.075),
    new THREE.Vector2(radius * 1.05, height * 0.105),
    new THREE.Vector2(radius * 1.0, height * 0.35),
    new THREE.Vector2(radius * 0.9, height * 0.84),
    new THREE.Vector2(radius * 1.04, height * 0.865),
    new THREE.Vector2(radius * 0.92, height * 0.885),
    new THREE.Vector2(radius * 1.28, height * 0.945),
    new THREE.Vector2(radius * 1.46, height * 0.96),
    new THREE.Vector2(radius * 1.46, height),
    new THREE.Vector2(0.001, height),
  ];
  const geo = new THREE.LatheGeometry(pts, 14);
  return seatGeometryAtMinY(geo, 0);
}

/** LatheGeometry Mediterranean amphora / ewer grounded cleanly at y = 0. */
export function buildAmphoraGeometry(scale = 1.0): THREE.BufferGeometry {
  const pts = [
    new THREE.Vector2(0.001, 0.0),
    new THREE.Vector2(0.11 * scale, 0.01 * scale),
    new THREE.Vector2(0.22 * scale, 0.24 * scale),
    new THREE.Vector2(0.19 * scale, 0.44 * scale),
    new THREE.Vector2(0.075 * scale, 0.56 * scale),
    new THREE.Vector2(0.115 * scale, 0.66 * scale),
    new THREE.Vector2(0.08 * scale, 0.68 * scale),
  ];
  const geo = new THREE.LatheGeometry(pts, 14);
  return seatGeometryAtMinY(geo, 0);
}

/** Tapered 4-sided Egyptian Obelisk shaft with crisp flat normals for Sobel ink edges. */
export function buildObeliskShaftGeometry(
  baseHalf: number,
  topHalf: number,
  shaftHeight: number
): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(
    topHalf * Math.SQRT2,
    baseHalf * Math.SQRT2,
    shaftHeight,
    4,
    1,
    false
  );
  geo.rotateY(Math.PI / 4);
  const flat = geo.toNonIndexed();
  geo.dispose();
  flat.computeVertexNormals();
  return seatGeometryAtMinY(flat, 0);
}

export function buildPyramidionGeometry(baseHalf: number, height: number): THREE.BufferGeometry {
  const geo = new THREE.ConeGeometry(baseHalf * Math.SQRT2, height, 4, 1, false);
  geo.rotateY(Math.PI / 4);
  const flat = geo.toNonIndexed();
  geo.dispose();
  flat.computeVertexNormals();
  return seatGeometryAtMinY(flat, 0);
}

/** Audits every registered prop & architectural volume in a chapter set for zero floating errors. */
export function auditChapterSetGrounding(
  chapterId: ChapterSetId,
  root: THREE.Object3D,
  records: GroundedPropRecord[],
  toleranceM = 0.008
): ChapterGroundingAudit {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3();
  const floatingProps: GroundingViolation[] = [];
  let maxErrorM = 0;

  for (const rec of records) {
    box.setFromObject(rec.object);
    const actualMinY = Number.isFinite(box.min.y) ? box.min.y : NaN;
    const errorM = Number.isFinite(actualMinY)
      ? Math.abs(actualMinY - rec.expectedMinY)
      : 999;
    if (errorM > maxErrorM) maxErrorM = errorM;
    if (errorM > toleranceM) {
      floatingProps.push({
        name: rec.name,
        expectedMinY: Number(rec.expectedMinY.toFixed(4)),
        actualMinY: Number(actualMinY.toFixed(4)),
        errorM: Number(errorM.toFixed(4)),
      });
    }
  }

  return {
    chapterId,
    passed: floatingProps.length === 0,
    checkedCount: records.length,
    maxErrorM: Number(maxErrorM.toFixed(5)),
    floatingProps,
  };
}

/** Shared builder helper context for each chapter set. */
export interface ChapterBuilderCtx {
  celMaterials: THREE.ShaderMaterial[];
  geometries: THREE.BufferGeometry[];
  groundingRecords: GroundedPropRecord[];
  makeMat: (
    baseColor: number,
    opts?: {
      gouacheMap?: THREE.Texture | null;
      uvScale?: [number, number];
      rimBoost?: number;
      emissiveColor?: number;
      emissiveIntensity?: number;
      shadowBias?: number;
      side?: THREE.Side;
    }
  ) => THREE.ShaderMaterial;
  addMesh: (
    name: string,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    parent: THREE.Object3D,
    castShadow?: boolean,
    receiveShadow?: boolean
  ) => THREE.Mesh;
  registerGrounded: (name: string, obj: THREE.Object3D, expectedMinY?: number) => void;
}

export function createBuilderCtx(
  config: LigneClaireLookDevConfig,
  sunDirection: THREE.Vector3
): ChapterBuilderCtx {
  const celMaterials: THREE.ShaderMaterial[] = [];
  const geometries: THREE.BufferGeometry[] = [];
  const groundingRecords: GroundedPropRecord[] = [];

  return {
    celMaterials,
    geometries,
    groundingRecords,
    makeMat(baseColor, opts) {
      const m = createLigneClaireCelMaterial(
        {
          baseColor,
          gouacheMap: opts?.gouacheMap ?? null,
          uvScale: opts?.uvScale,
          rimBoost: opts?.rimBoost,
          emissiveColor: opts?.emissiveColor,
          emissiveIntensity: opts?.emissiveIntensity,
          shadowBias: opts?.shadowBias,
          side: opts?.side,
        },
        config,
        sunDirection
      );
      celMaterials.push(m);
      return m;
    },
    addMesh(name, geo, mat, parent, castShadow = true, receiveShadow = true) {
      geometries.push(geo);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = name;
      mesh.castShadow = castShadow;
      mesh.receiveShadow = receiveShadow;
      parent.add(mesh);
      return mesh;
    },
    registerGrounded(name, obj, expectedMinY = 0) {
      groundingRecords.push({ name, object: obj, expectedMinY });
    },
  };
}
