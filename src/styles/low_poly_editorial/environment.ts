import * as THREE from 'three';
import type { EnvironmentArchetype } from '../../types/story3d';
import { lerp, mulberry32 } from '../../ink_engine/prng';
import {
  disposeObjectTree,
  tagStyleOwnership,
  type BuiltStyleEnvironment,
  type BuiltStyleMaterials,
} from '../stylePack';
import { buildLowPolyEditorialMaterials } from './materials';

/**
 * Style-Native Low-Poly Editorial Environment Builder (`low_poly_editorial`).
 *
 * Constructs triangulated faceted terrain, chamfered beveled architectural blocks,
 * low-segment faceted cypress/pine occluders, faceted centerpiece vehicle/monolith,
 * and faceted mountain/skyline backdrop across 3 explicit depth planes (FG / MG / BG).
 */
export function buildLowPolyEditorialEnvironment(
  setId: EnvironmentArchetype,
  seed: number,
  providedMaterials?: BuiltStyleMaterials
): BuiltStyleEnvironment {
  const ownsMaterials = !providedMaterials;
  const mats = providedMaterials ?? buildLowPolyEditorialMaterials();
  const rng = mulberry32((seed ^ 0x19e377) >>> 0);

  const root = new THREE.Group();
  root.name = `low_poly_editorial_env_${setId}`;

  const foregroundGroup = new THREE.Group();
  foregroundGroup.name = 'foreground';
  const midgroundGroup = new THREE.Group();
  midgroundGroup.name = 'midground';
  const backgroundGroup = new THREE.Group();
  backgroundGroup.name = 'background';
  root.add(foregroundGroup, midgroundGroup, backgroundGroup);

  const addFaceted = (
    name: string,
    geom: THREE.BufferGeometry,
    slot: string,
    parent: THREE.Object3D,
    withCrease = true
  ): THREE.Mesh => {
    const g = geom.index ? geom.toNonIndexed() : geom;
    if (g !== geom) geom.dispose();
    g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, mats.slots[slot] ?? mats.slots.archPrimary);
    mesh.name = name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    if (withCrease) {
      const edges = new THREE.EdgesGeometry(g, 28);
      const segs = new THREE.LineSegments(edges, mats.slots.creaseLine);
      segs.name = `${name}_crease`;
      mesh.add(segs);
    }
    parent.add(mesh);
    return mesh;
  };

  // --- GROUND PLANE: Triangulated low-poly plaza (flat center walkway at y = 0, gentle faceted edges) ---
  const groundPlane = new THREE.PlaneGeometry(160, 160, 28, 28);
  groundPlane.rotateX(-Math.PI / 2);
  const posAttr = groundPlane.attributes.position;
  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    const distFromCenter = Math.hypot(x, z);
    // Keep hero stage zone strictly flush at y = 0 so actors/props never float or clip
    if (distFromCenter > 10.5) {
      const jitter = (rng() - 0.5) * Math.min(0.65, (distFromCenter - 10.5) * 0.035);
      posAttr.setY(i, Math.max(0, jitter));
    }
  }
  const groundNonIdx = groundPlane.toNonIndexed();
  groundPlane.dispose();
  groundNonIdx.computeVertexNormals();
  const groundMesh = new THREE.Mesh(groundNonIdx, mats.slots.ground);
  groundMesh.name = 'low_poly_faceted_ground';
  groundMesh.receiveShadow = true;
  root.add(groundMesh);

  // Chamfered central editorial plinth strips
  for (let z = -6; z <= 6; z += 4) {
    const strip = addFaceted(
      `chamfer_curb_${z}`,
      new THREE.BoxGeometry(28, 0.04, 0.26),
      'groundAccent',
      midgroundGroup,
      false
    );
    strip.position.set(0, 0.02, z);
  }

  // --- FOREGROUND DEPTH PLANE: Faceted editorial pine trees & chamfered lamp bollards ---
  const buildFacetedPine = (x: number, z: number, scale: number, idx: number) => {
    const tree = new THREE.Group();
    tree.position.set(x, 0, z);
    const trunk = addFaceted(`pine_trunk_${idx}`, new THREE.CylinderGeometry(0.12 * scale, 0.18 * scale, 1.1 * scale, 5), 'archSecondary', tree, false);
    trunk.position.y = 0.55 * scale;
    for (let tier = 0; tier < 3; tier++) {
      const r = (0.95 - tier * 0.24) * scale;
      const h = (1.15 - tier * 0.14) * scale;
      const cone = addFaceted(`pine_tier_${idx}_${tier}`, new THREE.ConeGeometry(r, h, 5), 'foliage', tree);
      cone.position.y = (1.35 + tier * 0.72) * scale;
      cone.rotation.y = tier * 0.45 + rng() * 0.3;
    }
    foregroundGroup.add(tree);
  };

  buildFacetedPine(-7.2, 5.4, 1.05, 0);
  buildFacetedPine(7.8, 5.1, 0.92, 1);

  for (const bx of [-4.6, 4.6]) {
    const post = addFaceted(`fg_lamp_post_${bx}`, new THREE.CylinderGeometry(0.06, 0.09, 3.2, 5), 'metal', foregroundGroup);
    post.position.set(bx, 1.6, 4.2);
    const lampHead = addFaceted(`fg_lamp_head_${bx}`, new THREE.OctahedronGeometry(0.24, 0), 'emissive', foregroundGroup);
    lampHead.position.set(bx, 3.35, 4.2);
  }

  // --- MIDGROUND DEPTH PLANE: Chamfered beveled architectural blocks (adapts per setId) ---
  const buildChamferBlock = (x: number, z: number, w: number, h: number, d: number, idx: number) => {
    const bShape = new THREE.Shape();
    const hw = w * 0.5;
    bShape.moveTo(-hw, 0);
    bShape.lineTo(hw, 0);
    bShape.lineTo(hw, h * 0.8);
    bShape.lineTo(0, h);
    bShape.lineTo(-hw, h * 0.8);
    bShape.closePath();

    const bGeo = new THREE.ExtrudeGeometry(bShape, {
      depth: d,
      bevelEnabled: true,
      bevelThickness: 0.12,
      bevelSize: 0.1,
      bevelSegments: 1,
    });
    bGeo.translate(0, 0, -d * 0.5);

    const slot = idx % 2 === 0 ? 'archPrimary' : 'archSecondary';
    const bMesh = addFaceted(`chamfer_building_${idx}`, bGeo, slot, midgroundGroup);
    bMesh.position.set(x, 0, z);

    // Glowing geometric recessed window panels
    const cols = Math.max(1, Math.floor(w / 1.4));
    const rows = Math.max(2, Math.floor(h / 2.2));
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const win = addFaceted(
          `bldg_win_${idx}_${r}_${c}`,
          new THREE.BoxGeometry(0.48, 0.68, 0.12),
          (r + c + idx) % 3 === 0 ? 'emissive' : 'groundAccent',
          midgroundGroup,
          false
        );
        win.position.set(
          x - ((cols - 1) * 0.9) * 0.5 + c * 0.9,
          1.4 + r * 1.65,
          z + d * 0.5 + 0.08
        );
      }
    }
  };

  if (setId === 'desert_ruins') {
    for (let i = -2; i <= 2; i++) {
      const obelisk = addFaceted(
        `desert_faceted_obelisk_${i}`,
        new THREE.CylinderGeometry(0.22, 0.72, 4.4 + (i % 2) * 1.6, 5),
        i % 2 === 0 ? 'archPrimary' : 'roof',
        midgroundGroup
      );
      obelisk.position.set(i * 4.2, (4.4 + (i % 2) * 1.6) * 0.5, -6.5 - Math.abs(i) * 1.1);
    }
  } else {
    const facadePositions: Array<[number, number, number, number, number]> = [
      [-10.5, -7.8, 4.4, 7.6, 3.6],
      [-5.2, -8.4, 4.2, 9.2, 3.8],
      [0.4, -9.0, 4.8, 10.6, 4.0],
      [6.0, -8.2, 4.4, 8.4, 3.8],
      [11.2, -7.5, 4.2, 6.8, 3.4],
    ];
    facadePositions.forEach(([x, z, w, h, d], idx) => buildChamferBlock(x, z, w, h, d, idx));
  }

  // Animated faceted centerpiece tram / editorial kinetic rail car
  const moverGroup = new THREE.Group();
  moverGroup.name = 'low_poly_editorial_mover';
  moverGroup.position.set(-10, 0, -4.4);
  const hull = addFaceted('mover_hull', new THREE.CylinderGeometry(1.15, 1.35, 5.4, 6), 'roof', moverGroup);
  hull.rotation.z = Math.PI / 2;
  hull.position.y = 1.25;
  hull.scale.set(0.85, 1, 0.78);
  const lamp = addFaceted('mover_headlamp', new THREE.OctahedronGeometry(0.24, 0), 'emissive', moverGroup);
  lamp.position.set(2.72, 1.05, 0);
  midgroundGroup.add(moverGroup);

  // --- BACKGROUND DEPTH PLANE: Faceted low-poly mountain ridge & geometric sky backdrop ---
  for (let i = -5; i <= 5; i++) {
    const h = 9 + (Math.abs((i * 7) % 5) + 1) * 2.8;
    const peak = addFaceted(
      `bg_peak_${i}`,
      new THREE.ConeGeometry(5.5 + (i % 2) * 1.4, h, 5),
      i % 2 === 0 ? 'groundAccent' : 'ground',
      backgroundGroup
    );
    peak.position.set(i * 6.4, h * 0.5 - 0.5, -26 - (i % 3) * 3.5);
    peak.rotation.y = i * 0.55;
  }

  const skyGeo = new THREE.IcosahedronGeometry(72, 1);
  const skyMat = new THREE.MeshBasicMaterial({
    color: 0x1d2d44,
    side: THREE.BackSide,
    fog: false,
  });
  skyMat.userData.stylePackId = 'low_poly_editorial';
  const skyBackdrop = new THREE.Mesh(skyGeo, skyMat);
  skyBackdrop.name = 'low_poly_sky_dome';
  backgroundGroup.add(skyBackdrop);

  tagStyleOwnership(root, 'low_poly_editorial', 'environment');

  return {
    styleId: 'low_poly_editorial',
    setId,
    root,
    groundMesh,
    foregroundGroup,
    midgroundGroup,
    backgroundGroup,
    skyBackdrop,
    update(setPieceProgress: number, timeSec: number) {
      moverGroup.position.x = lerp(-14, 14, setPieceProgress);
      moverGroup.position.y = Math.abs(Math.sin(timeSec * 3.2)) * 0.03;
    },
    dispose() {
      disposeObjectTree(root, ownsMaterials);
      skyMat.dispose();
      if (ownsMaterials) {
        mats.dispose();
      }
    },
  };
}
