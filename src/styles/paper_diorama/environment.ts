import * as THREE from 'three';
import type { EnvironmentArchetype } from '../../types/story3d';
import { lerp } from '../../ink_engine/prng';
import {
  disposeObjectTree,
  tagStyleOwnership,
  type BuiltStyleEnvironment,
  type BuiltStyleMaterials,
} from '../stylePack';
import { buildPaperDioramaMaterials } from './materials';

function makeFlatCut(shape: THREE.Shape, depth: number): THREE.ExtrudeGeometry {
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: false,
    curveSegments: 10,
  });
  geo.translate(0, 0, -depth * 0.5);
  return geo;
}

/**
 * Style-Native Multi-Layer Paper Shadowbox Environment Builder (`paper_diorama`).
 *
 * Constructs layered thin extruded cardstock flats (`depth: 0.03–0.06`) staggered along Z
 * with real punched-out window holes (`Shape.holes`), scalloped paper theatre proscenium wings,
 * stepped cardstock ground sheets, and backlit paper skyline planes across 3 depth planes.
 */
export function buildPaperDioramaEnvironment(
  setId: EnvironmentArchetype,
  _seed: number,
  providedMaterials?: BuiltStyleMaterials
): BuiltStyleEnvironment {
  const ownsMaterials = !providedMaterials;
  const mats = providedMaterials ?? buildPaperDioramaMaterials();

  const root = new THREE.Group();
  root.name = `paper_diorama_env_${setId}`;

  const foregroundGroup = new THREE.Group();
  foregroundGroup.name = 'foreground';
  const midgroundGroup = new THREE.Group();
  midgroundGroup.name = 'midground';
  const backgroundGroup = new THREE.Group();
  backgroundGroup.name = 'background';
  root.add(foregroundGroup, midgroundGroup, backgroundGroup);

  const addCutLayer = (
    name: string,
    shape: THREE.Shape,
    depth: number,
    slot: string,
    parent: THREE.Object3D
  ): THREE.Mesh => {
    const geo = makeFlatCut(shape, depth);
    const mesh = new THREE.Mesh(geo, mats.slots[slot] ?? mats.slots.archPrimary);
    mesh.name = name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const edgeGeo = new THREE.EdgesGeometry(geo, 30);
    const lines = new THREE.LineSegments(edgeGeo, mats.slots.cutEdge);
    lines.name = `${name}_cut_outline`;
    mesh.add(lines);
    parent.add(mesh);
    return mesh;
  };

  // --- GROUND PLANE: Layered kraft cardstock floor deck at y = 0 ---
  const groundGeo = new THREE.PlaneGeometry(160, 160);
  groundGeo.rotateX(-Math.PI / 2);
  const groundMesh = new THREE.Mesh(groundGeo, mats.slots.ground);
  groundMesh.name = 'paper_cardstock_floor';
  groundMesh.receiveShadow = true;
  root.add(groundMesh);

  // Stacked paper deck strips showing layered cardstock cut steps
  for (let i = 0; i < 3; i++) {
    const stripGeo = new THREE.BoxGeometry(36, 0.025, 3.2 - i * 0.4);
    const strip = new THREE.Mesh(stripGeo, mats.slots.groundAccent);
    strip.name = `paper_deck_step_${i}`;
    strip.position.set(0, 0.0125, -4.5 - i * 3.8);
    strip.receiveShadow = true;
    midgroundGroup.add(strip);
  }

  // --- FOREGROUND Z-LAYER (+4.6m): Scalloped cut-paper theatre foliage & wing arches ---
  for (const side of [-1, 1]) {
    const wing = new THREE.Shape();
    wing.moveTo(0, 0);
    wing.lineTo(side * 4.5, 0);
    wing.lineTo(side * 4.5, 7.2);
    wing.quadraticCurveTo(side * 2.2, 6.2, side * 1.4, 4.4);
    wing.quadraticCurveTo(side * 0.4, 3.0, side * 1.1, 1.5);
    wing.lineTo(0, 0);
    const wingMesh = addCutLayer(`paper_fg_wing_${side}`, wing, 0.042, 'foliage', foregroundGroup);
    wingMesh.position.set(side * 5.2, 0, 4.8);
  }

  // Flat-cut paper lamp cutouts framing foreground
  for (const lx of [-4.4, 4.4]) {
    const lampShape = new THREE.Shape();
    lampShape.moveTo(-0.08, 0);
    lampShape.lineTo(0.08, 0);
    lampShape.lineTo(0.06, 3.1);
    lampShape.lineTo(0.28, 3.35);
    lampShape.lineTo(0.18, 3.72);
    lampShape.lineTo(-0.18, 3.72);
    lampShape.lineTo(-0.28, 3.35);
    lampShape.lineTo(-0.06, 3.1);
    lampShape.closePath();
    // Punched-out lantern window hole!
    const hole = new THREE.Path();
    hole.moveTo(-0.14, 3.38);
    hole.lineTo(0.14, 3.38);
    hole.lineTo(0.1, 3.6);
    hole.lineTo(-0.1, 3.6);
    hole.closePath();
    lampShape.holes.push(hole);
    const lamp = addCutLayer(`paper_fg_lamp_${lx}`, lampShape, 0.036, 'actorHair', foregroundGroup);
    lamp.position.set(lx, 0, 4.1);

    // Warm translucent vellum pane tucked behind the punched lantern cutout
    const glowPane = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.28), mats.slots.emissive);
    glowPane.position.set(lx, 3.49, 4.06);
    foregroundGroup.add(glowPane);
  }

  // --- MIDGROUND STAGGERED PAPER FLATS (Z = -6.8m, -8.8m, -10.8m) WITH PUNCHED WINDOWS ---
  const buildPaperFacadeFlat = (
    name: string,
    zPos: number,
    width: number,
    heights: number[],
    slot: string,
    depth: number
  ) => {
    const shape = new THREE.Shape();
    const startX = -width * 0.5;
    const segW = width / heights.length;
    shape.moveTo(startX, 0);
    for (let i = 0; i < heights.length; i++) {
      const x0 = startX + i * segW;
      const xMid = x0 + segW * 0.5;
      const x1 = x0 + segW;
      const h = heights[i];
      shape.lineTo(x0, h * 0.85);
      shape.lineTo(xMid, h);
      shape.lineTo(x1, h * 0.85);

      // Punch 2 real window holes per building segment so shadowbox backlight shines through
      for (let row = 0; row < 2; row++) {
        const wy = 1.6 + row * 1.9;
        if (wy + 0.9 < h * 0.82) {
          const wh = new THREE.Path();
          wh.moveTo(xMid - 0.42, wy);
          wh.lineTo(xMid + 0.42, wy);
          wh.lineTo(xMid + 0.42, wy + 0.95);
          wh.lineTo(xMid - 0.42, wy + 0.95);
          wh.closePath();
          shape.holes.push(wh);
        }
      }
    }
    shape.lineTo(width * 0.5, 0);
    shape.closePath();

    const flat = addCutLayer(name, shape, depth, slot, midgroundGroup);
    flat.position.set(0, 0, zPos);

    // Warm vellum window-glow strip mounted 0.14m behind the punched facade
    const vellum = new THREE.Mesh(new THREE.PlaneGeometry(width * 0.92, 4.8), mats.slots.emissive);
    vellum.name = `${name}_vellum_backlight`;
    vellum.position.set(0, 3.2, zPos - 0.14);
    midgroundGroup.add(vellum);
  };

  if (setId === 'desert_ruins') {
    buildPaperFacadeFlat('paper_ruins_tier1', -6.8, 22, [3.8, 5.4, 2.9, 6.1, 4.2], 'archPrimary', 0.05);
    buildPaperFacadeFlat('paper_ruins_tier2', -9.4, 26, [5.6, 4.0, 7.2, 4.8, 6.2], 'archSecondary', 0.045);
  } else {
    buildPaperFacadeFlat('paper_street_tier1', -6.8, 24, [5.4, 7.2, 6.1, 7.8, 5.8], 'archPrimary', 0.052);
    buildPaperFacadeFlat('paper_street_tier2', -9.2, 28, [7.6, 9.2, 8.0, 9.8, 7.4, 8.2], 'archSecondary', 0.046);
    buildPaperFacadeFlat('paper_roofline_tier3', -11.6, 30, [9.0, 10.6, 9.5, 11.2, 8.8], 'roof', 0.04);
  }

  // Flat-cut moving cardboard tram riding along a slotted track at Z = -4.2m
  const paperTramGroup = new THREE.Group();
  paperTramGroup.name = 'paper_cardboard_tram';
  paperTramGroup.position.set(-10, 0, -4.2);

  const tramShape = new THREE.Shape();
  tramShape.moveTo(-2.6, 0.3);
  tramShape.lineTo(2.6, 0.3);
  tramShape.lineTo(2.7, 2.45);
  tramShape.lineTo(2.0, 2.85);
  tramShape.lineTo(-2.0, 2.85);
  tramShape.lineTo(-2.7, 2.45);
  tramShape.closePath();
  for (let w = -1.6; w <= 1.61; w += 0.8) {
    const winHole = new THREE.Path();
    winHole.moveTo(w - 0.28, 1.35);
    winHole.lineTo(w + 0.28, 1.35);
    winHole.lineTo(w + 0.28, 2.15);
    winHole.lineTo(w - 0.28, 2.15);
    winHole.closePath();
    tramShape.holes.push(winHole);
  }
  addCutLayer('paper_tram_cutout', tramShape, 0.055, 'roof', paperTramGroup);
  const tramGlow = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 1.05), mats.slots.emissive);
  tramGlow.position.set(0, 1.75, -0.05);
  paperTramGroup.add(tramGlow);
  midgroundGroup.add(paperTramGroup);

  // --- BACKGROUND HORIZON Z-LAYERS (-18m, -23m): Layered cut-paper hills, moon & shadowbox scrim ---
  const buildHillCutout = (name: string, zPos: number, amp: number, baseH: number, slot: string) => {
    const hill = new THREE.Shape();
    hill.moveTo(-36, 0);
    for (let x = -36; x <= 36; x += 6) {
      const y = baseH + Math.sin(x * 0.14 + zPos) * amp + Math.cos(x * 0.26) * (amp * 0.45);
      hill.lineTo(x, Math.max(2, y));
    }
    hill.lineTo(36, 0);
    hill.closePath();
    const mesh = addCutLayer(name, hill, 0.04, slot, backgroundGroup);
    mesh.position.set(0, 0, zPos);
  };

  buildHillCutout('paper_bg_hills_near', -17.5, 2.4, 7.8, 'skyMid');
  buildHillCutout('paper_bg_hills_far', -22.5, 3.2, 11.4, 'skyRear');

  // Suspended cut-paper moon disc
  const moonShape = new THREE.Shape();
  moonShape.absarc(0, 0, 2.2, 0, Math.PI * 2, false);
  const moon = addCutLayer('paper_moon_cutout', moonShape, 0.035, 'emissive', backgroundGroup);
  moon.position.set(8.5, 13.5, -20.5);

  const skyGeo = new THREE.PlaneGeometry(120, 64);
  const skyMat = new THREE.MeshBasicMaterial({
    color: 0x2a2f42,
    side: THREE.DoubleSide,
    fog: false,
  });
  skyMat.userData.stylePackId = 'paper_diorama';
  const skyBackdrop = new THREE.Mesh(skyGeo, skyMat);
  skyBackdrop.name = 'paper_shadowbox_backscrim';
  skyBackdrop.position.set(0, 18, -32);
  backgroundGroup.add(skyBackdrop);

  tagStyleOwnership(root, 'paper_diorama', 'environment');

  return {
    styleId: 'paper_diorama',
    setId,
    root,
    groundMesh,
    foregroundGroup,
    midgroundGroup,
    backgroundGroup,
    skyBackdrop,
    update(setPieceProgress: number, timeSec: number) {
      paperTramGroup.position.x = lerp(-14, 14, setPieceProgress);
      paperTramGroup.rotation.z = Math.sin(timeSec * 3.0) * 0.015;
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
