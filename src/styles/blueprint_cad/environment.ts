import * as THREE from 'three';
import type { EnvironmentArchetype } from '../../types/story3d';
import { lerp } from '../../ink_engine/prng';
import {
  disposeObjectTree,
  tagStyleOwnership,
  type BuiltStyleEnvironment,
  type BuiltStyleMaterials,
} from '../stylePack';
import { buildBlueprintCadMaterials } from './materials';

/**
 * Style-Native Technical Blueprint CAD & Cutaway Schematic Environment (`blueprint_cad`).
 *
 * Constructs an etched dark CAD grid drafting floor with origin datum rings,
 * Foreground structural truss dimensioning gantries, Midground translucent cutaway buildings
 * revealing internal diagonal steel cross-bracing & mechanical flywheel cutaway tram,
 * and Background isometric elevation drafting grid walls.
 */
export function buildBlueprintCadEnvironment(
  setId: EnvironmentArchetype,
  _seed: number,
  providedMaterials?: BuiltStyleMaterials
): BuiltStyleEnvironment {
  const ownsMaterials = !providedMaterials;
  const mats = providedMaterials ?? buildBlueprintCadMaterials();

  const root = new THREE.Group();
  root.name = `blueprint_cad_env_${setId}`;

  const foregroundGroup = new THREE.Group();
  foregroundGroup.name = 'foreground';
  const midgroundGroup = new THREE.Group();
  midgroundGroup.name = 'midground';
  const backgroundGroup = new THREE.Group();
  backgroundGroup.name = 'background';
  root.add(foregroundGroup, midgroundGroup, backgroundGroup);

  const addCadVolume = (
    name: string,
    geom: THREE.BufferGeometry,
    parent: THREE.Object3D,
    edgeSlot: 'cyanEdge' | 'amberEdge' | 'dimEdge' = 'cyanEdge',
    thresholdDeg = 15
  ): THREE.Mesh => {
    const mesh = new THREE.Mesh(geom, mats.slots.shellTranslucent);
    mesh.name = name;
    mesh.renderOrder = 2;
    const edgeGeo = new THREE.EdgesGeometry(geom, thresholdDeg);
    const lines = new THREE.LineSegments(edgeGeo, mats.slots[edgeSlot]);
    lines.name = `${name}_edges`;
    mesh.add(lines);
    parent.add(mesh);
    return mesh;
  };

  // --- GROUND PLANE: Etched dark Prussian blueprint drafting grid floor ---
  const groundGeo = new THREE.PlaneGeometry(180, 180);
  groundGeo.rotateX(-Math.PI / 2);
  const groundMesh = new THREE.Mesh(groundGeo, mats.slots.ground);
  groundMesh.name = 'blueprint_cad_grid_floor';
  groundMesh.receiveShadow = true;
  root.add(groundMesh);

  // Glowing concentric CAD coordinate origin rings on floor
  for (const r of [2.5, 5.5, 9.5]) {
    const ringGeo = new THREE.RingGeometry(r - 0.025, r + 0.025, 48).rotateX(-Math.PI / 2);
    const ring = new THREE.Mesh(ringGeo, r === 5.5 ? mats.slots.amberGlow : mats.slots.cyanGlow);
    ring.name = `cad_floor_ring_${r}`;
    ring.position.y = 0.012;
    midgroundGroup.add(ring);
  }

  // --- FOREGROUND DEPTH PLANE: Structural truss dimensioning pylons & amber datum beacons ---
  for (const fx of [-5.8, 5.8]) {
    const pylon = new THREE.Group();
    pylon.position.set(fx, 0, 4.4);
    const outer = addCadVolume(`fg_truss_frame_${fx}`, new THREE.BoxGeometry(0.9, 4.4, 0.9), pylon, 'cyanEdge', 10);
    outer.position.y = 2.2;

    // Internal diagonal X-brace struts inside translucent pylon
    for (let seg = 0; seg < 4; seg++) {
      const diag = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 1.35, 6), mats.slots.internalSteel);
      diag.position.set(0, 0.6 + seg * 1.05, 0);
      diag.rotation.z = seg % 2 === 0 ? 0.68 : -0.68;
      pylon.add(diag);
    }

    const beacon = new THREE.Mesh(new THREE.OctahedronGeometry(0.18, 0), mats.slots.amberGlow);
    beacon.position.y = 4.65;
    pylon.add(beacon);

    foregroundGroup.add(pylon);
  }

  // --- MIDGROUND DEPTH PLANE: Cutaway technical structures exposing internal trusses & flywheels ---
  const buildCutawayBuilding = (x: number, z: number, w: number, h: number, d: number, idx: number) => {
    const g = new THREE.Group();
    g.position.set(x, 0, z);

    // Translucent outer shell + glowing cyan CAD edges
    const hull = addCadVolume(`cad_bldg_shell_${idx}`, new THREE.BoxGeometry(w, h, d), g, 'cyanEdge', 12);
    hull.position.y = h * 0.5;

    // Internal steel floor slabs & vertical core columns visible through cutaway shell
    const floors = Math.max(2, Math.floor(h / 2.2));
    for (let fl = 1; fl <= floors; fl++) {
      const slabGeo = new THREE.BoxGeometry(w * 0.88, 0.08, d * 0.88);
      const slab = new THREE.Mesh(slabGeo, mats.slots.internalSteel);
      slab.position.y = fl * (h / (floors + 0.5));
      const slabLines = new THREE.LineSegments(new THREE.EdgesGeometry(slabGeo, 20), mats.slots.dimEdge);
      slab.add(slabLines);
      g.add(slab);
    }

    // Internal elevator / structural steel core shaft + amber datum ring
    const core = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, h * 0.94, 8), mats.slots.internalSteel);
    core.position.y = h * 0.47;
    g.add(core);

    const roofBeacon = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.04, 8, 20), mats.slots.amberGlow);
    roofBeacon.rotation.x = Math.PI / 2;
    roofBeacon.position.y = h + 0.15;
    g.add(roofBeacon);

    midgroundGroup.add(g);
  };

  if (setId === 'desert_ruins') {
    for (let i = -2; i <= 2; i++) {
      const tower = addCadVolume(
        `cad_monolith_${i}`,
        new THREE.CylinderGeometry(0.55, 0.95, 5.8 + Math.abs(i) * 0.8, 6),
        midgroundGroup,
        i % 2 === 0 ? 'cyanEdge' : 'amberEdge',
        12
      );
      tower.position.set(i * 4.4, (5.8 + Math.abs(i) * 0.8) * 0.5, -7.2);
    }
  } else {
    buildCutawayBuilding(-10.2, -8.2, 4.2, 7.6, 3.6, 0);
    buildCutawayBuilding(-4.8, -8.8, 4.4, 9.4, 3.8, 1);
    buildCutawayBuilding(0.8, -9.2, 4.8, 11.0, 4.0, 2);
    buildCutawayBuilding(6.4, -8.4, 4.2, 8.2, 3.6, 3);
    buildCutawayBuilding(11.4, -7.8, 3.8, 6.6, 3.4, 4);
  }

  // Cutaway schematic rail vehicle exposing twin rotating brass flywheel gears!
  const cadTram = new THREE.Group();
  cadTram.name = 'blueprint_cutaway_tram';
  cadTram.position.set(-10, 0, -4.4);
  const tramShell = addCadVolume('cad_tram_shell', new THREE.BoxGeometry(5.6, 2.2, 1.9), cadTram, 'cyanEdge', 12);
  tramShell.position.y = 1.48;

  const flywheels: THREE.Mesh[] = [];
  for (const gx of [-1.5, 0, 1.5]) {
    const gear = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.08, 8, 18), mats.slots.internalBrass);
    gear.position.set(gx, 1.12, 0);
    cadTram.add(gear);
    flywheels.push(gear);
  }
  const driveShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 4.8, 10), mats.slots.internalSteel);
  driveShaft.rotation.z = Math.PI / 2;
  driveShaft.position.y = 1.12;
  cadTram.add(driveShaft);
  midgroundGroup.add(cadTram);

  // --- BACKGROUND DEPTH PLANE: Vertical CAD elevation drafting grid wall & horizon callouts ---
  const gridPoints: number[] = [];
  for (let x = -34; x <= 34; x += 2) {
    gridPoints.push(x, 0, -24, x, 18, -24);
  }
  for (let y = 0; y <= 18; y += 2) {
    gridPoints.push(-34, y, -24, 34, y, -24);
  }
  const elevationGridGeo = new THREE.BufferGeometry();
  elevationGridGeo.setAttribute('position', new THREE.Float32BufferAttribute(gridPoints, 3));
  const elevationWall = new THREE.LineSegments(elevationGridGeo, mats.slots.dimEdge);
  elevationWall.name = 'cad_bg_elevation_grid';
  backgroundGroup.add(elevationWall);

  // Glowing cyan horizon datum line
  const horizonGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(-42, 0.05, -23.9),
    new THREE.Vector3(42, 0.05, -23.9),
  ]);
  const horizonLine = new THREE.Line(horizonGeo, mats.slots.cyanEdge);
  horizonLine.name = 'cad_horizon_datum_line';
  backgroundGroup.add(horizonLine);

  const skyGeo = new THREE.SphereGeometry(80, 16, 12);
  const skyMat = new THREE.MeshBasicMaterial({
    color: 0x061221,
    side: THREE.BackSide,
    fog: false,
  });
  skyMat.userData.stylePackId = 'blueprint_cad';
  const skyBackdrop = new THREE.Mesh(skyGeo, skyMat);
  skyBackdrop.name = 'blueprint_cad_sky_void';
  backgroundGroup.add(skyBackdrop);

  tagStyleOwnership(root, 'blueprint_cad', 'environment');

  return {
    styleId: 'blueprint_cad',
    setId,
    root,
    groundMesh,
    foregroundGroup,
    midgroundGroup,
    backgroundGroup,
    skyBackdrop,
    update(setPieceProgress: number, timeSec: number) {
      cadTram.position.x = lerp(-14, 14, setPieceProgress);
      for (let i = 0; i < flywheels.length; i++) {
        flywheels[i].rotation.z = -timeSec * (2.6 + i * 0.4);
      }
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
