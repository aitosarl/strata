import * as THREE from 'three';
import type { EnvironmentArchetype } from '../../types/story3d';
import { lerp, mulberry32 } from '../../ink_engine/prng';
import {
  disposeObjectTree,
  tagStyleOwnership,
  type BuiltStyleEnvironment,
  type BuiltStyleMaterials,
} from '../stylePack';
import { buildClayStopmotionMaterials } from './materials';

function sculptOrganicClay(
  geom: THREE.BufferGeometry,
  amp: number,
  seed: number
): THREE.BufferGeometry {
  const rng = mulberry32(seed);
  const p = geom.attributes.position;
  const ox = rng() * 10;
  const oy = rng() * 10;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const n =
      Math.sin(x * 3.1 + ox) * Math.cos(z * 2.7 + oy) * 0.6 +
      Math.sin(y * 4.5 + ox) * 0.4;
    p.setXYZ(i, x + n * amp, y + n * amp * 0.65, z + n * amp);
  }
  p.needsUpdate = true;
  geom.computeVertexNormals();
  return geom;
}

/**
 * Style-Native Miniature Clay Tabletop Environment Builder (`clay_stopmotion`).
 *
 * Constructs an undulating thumb-pressed clay floor, organic sculpted clay cottages/arches,
 * plump clay bushes, coiled wire-and-clay lampposts, puffball chimney smoke, and miniature
 * studio cyclorama hills across Foreground / Midground / Background depth planes.
 */
export function buildClayStopmotionEnvironment(
  setId: EnvironmentArchetype,
  seed: number,
  providedMaterials?: BuiltStyleMaterials
): BuiltStyleEnvironment {
  const ownsMaterials = !providedMaterials;
  const mats = providedMaterials ?? buildClayStopmotionMaterials();
  const baseSeed = (seed ^ 0x45c11a) >>> 0;

  const root = new THREE.Group();
  root.name = `clay_stopmotion_env_${setId}`;

  const foregroundGroup = new THREE.Group();
  foregroundGroup.name = 'foreground';
  const midgroundGroup = new THREE.Group();
  midgroundGroup.name = 'midground';
  const backgroundGroup = new THREE.Group();
  backgroundGroup.name = 'background';
  root.add(foregroundGroup, midgroundGroup, backgroundGroup);

  let idx = 0;
  const addClay = (
    name: string,
    geom: THREE.BufferGeometry,
    slot: string,
    parent: THREE.Object3D,
    amp = 0.045
  ): THREE.Mesh => {
    idx++;
    if (amp > 0) sculptOrganicClay(geom, amp, baseSeed + idx * 53);
    const mesh = new THREE.Mesh(geom, mats.slots[slot] ?? mats.slots.archPrimary);
    mesh.name = name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };

  // --- GROUND PLANE: Thumb-pressed clay diorama base (strictly flat y = 0 in hero zone) ---
  const floorGeo = new THREE.PlaneGeometry(140, 140, 32, 32);
  floorGeo.rotateX(-Math.PI / 2);
  const fPos = floorGeo.attributes.position;
  for (let i = 0; i < fPos.count; i++) {
    const x = fPos.getX(i);
    const z = fPos.getZ(i);
    const d = Math.hypot(x, z);
    if (d > 9.5) {
      const hill = (Math.sin(x * 0.22) * Math.cos(z * 0.2) + 0.65) * Math.min(2.2, (d - 9.5) * 0.06);
      fPos.setY(i, Math.max(0, hill));
    }
  }
  floorGeo.computeVertexNormals();
  const groundMesh = new THREE.Mesh(floorGeo, mats.slots.ground);
  groundMesh.name = 'clay_tabletop_ground';
  groundMesh.receiveShadow = true;
  root.add(groundMesh);

  // Hand-pressed clay cobblestone stepping pads
  for (let i = -5; i <= 5; i++) {
    const pad = addClay(
      `clay_cobble_${i}`,
      new THREE.CylinderGeometry(0.62, 0.7, 0.05, 14),
      'groundAccent',
      midgroundGroup,
      0.015
    );
    pad.position.set(i * 1.9, 0.02, (i % 2) * 0.55);
  }

  // --- FOREGROUND DEPTH PLANE: Plump clay toadstool bushes & curved clay lampposts ---
  const buildClayBush = (x: number, z: number, scale: number, tag: number) => {
    const bush = new THREE.Group();
    bush.position.set(x, 0, z);
    const blobs: Array<[number, number, number, number]> = [
      [0, 0.55, 0, 0.65],
      [-0.48, 0.42, 0.16, 0.48],
      [0.48, 0.44, -0.12, 0.52],
      [0.1, 0.92, -0.05, 0.44],
    ];
    blobs.forEach(([bx, by, bz, br], bIdx) => {
      const m = addClay(`clay_bush_${tag}_${bIdx}`, new THREE.SphereGeometry(br * scale, 16, 12), 'foliage', bush, 0.04);
      m.position.set(bx * scale, by * scale, bz * scale);
    });
    foregroundGroup.add(bush);
  };

  buildClayBush(-6.4, 4.9, 1.0, 0);
  buildClayBush(6.8, 4.6, 0.92, 1);

  for (const sx of [-4.2, 4.4]) {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sx, 0, 3.8),
      new THREE.Vector3(sx + (sx < 0 ? 0.12 : -0.12), 1.8, 3.8),
      new THREE.Vector3(sx + (sx < 0 ? 0.35 : -0.35), 3.35, 3.8),
      new THREE.Vector3(sx + (sx < 0 ? 0.72 : -0.72), 3.25, 3.8),
    ]);
    addClay(`clay_lamp_pole_${sx}`, new THREE.TubeGeometry(curve, 16, 0.08, 10, false), 'wood', foregroundGroup, 0.008);
    const bulb = addClay(`clay_lamp_bulb_${sx}`, new THREE.SphereGeometry(0.24, 14, 12), 'emissive', foregroundGroup, 0.01);
    bulb.position.set(sx + (sx < 0 ? 0.72 : -0.72), 3.05, 3.8);
  }

  // --- MIDGROUND DEPTH PLANE: Hand-pinched clay cottages / curved arches / plump clay tram ---
  const buildClayCottage = (x: number, z: number, w: number, h: number, tag: number) => {
    const house = new THREE.Group();
    house.position.set(x, 0, z);
    const bodyProf = [
      new THREE.Vector2(0.01, 0),
      new THREE.Vector2(w * 0.56, 0),
      new THREE.Vector2(w * 0.62, h * 0.45),
      new THREE.Vector2(w * 0.52, h),
      new THREE.Vector2(0.01, h),
    ];
    addClay(
      `clay_house_wall_${tag}`,
      new THREE.LatheGeometry(bodyProf, 16),
      tag % 2 === 0 ? 'archPrimary' : 'archSecondary',
      house,
      0.08
    );

    const roof = addClay(
      `clay_house_roof_${tag}`,
      new THREE.ConeGeometry(w * 0.72, h * 0.45, 16, 4),
      'roof',
      house,
      0.075
    );
    roof.position.y = h + h * 0.16;

    // Warm recessed rounded doorway & glowing circular windows
    const door = addClay(`clay_door_${tag}`, new THREE.CapsuleGeometry(0.42, 0.72, 8, 12), 'wood', house, 0.015);
    door.position.set(0, 0.72, w * 0.52);

    for (const wx of [-0.75, 0.75]) {
      const frame = addClay(`clay_win_ring_${tag}_${wx}`, new THREE.TorusGeometry(0.32, 0.06, 10, 16), 'wood', house, 0.008);
      frame.position.set(wx, h * 0.62, w * 0.53);
      const glow = addClay(`clay_win_glow_${tag}_${wx}`, new THREE.SphereGeometry(0.28, 12, 10), 'emissive', house, 0.006);
      glow.scale.set(1, 1, 0.35);
      glow.position.set(wx, h * 0.62, w * 0.51);
    }

    // Little puffball clay smoke rising from chimney
    const chimney = addClay(`clay_chimney_${tag}`, new THREE.CylinderGeometry(0.22, 0.28, 1.1, 12), 'roof', house, 0.02);
    chimney.position.set(w * 0.28, h + h * 0.25, -0.2);
    const puff = addClay(`clay_smoke_${tag}`, new THREE.SphereGeometry(0.32, 12, 10), 'cloud', house, 0.03);
    puff.position.set(w * 0.34, h + h * 0.48, -0.2);

    midgroundGroup.add(house);
  };

  if (setId === 'desert_ruins') {
    for (let i = -2; i <= 2; i++) {
      const arch = addClay(
        `clay_ruin_arch_${i}`,
        new THREE.TorusGeometry(2.1, 0.52, 12, 20, Math.PI),
        i % 2 === 0 ? 'archPrimary' : 'archSecondary',
        midgroundGroup,
        0.09
      );
      arch.position.set(i * 4.5, 0.0, -7.2 - Math.abs(i) * 0.8);
    }
  } else {
    buildClayCottage(-8.8, -7.8, 3.6, 5.2, 0);
    buildClayCottage(-3.0, -8.8, 4.0, 6.2, 1);
    buildClayCottage(3.2, -8.4, 3.8, 5.6, 2);
    buildClayCottage(9.0, -7.6, 3.4, 4.8, 3);
  }

  // Plump rounded stop-motion miniature tramcar
  const clayTram = new THREE.Group();
  clayTram.name = 'clay_stopmotion_tram';
  clayTram.position.set(-10, 0, -4.4);
  const tramBody = addClay('clay_tram_body', new THREE.CapsuleGeometry(1.05, 3.2, 10, 18), 'roof', clayTram, 0.05);
  tramBody.rotation.z = Math.PI / 2;
  tramBody.position.y = 1.38;
  const tramLamp = addClay('clay_tram_lamp', new THREE.SphereGeometry(0.26, 12, 10), 'emissive', clayTram, 0.008);
  tramLamp.position.set(2.55, 1.35, 0);
  for (const wx of [-1.4, 0, 1.4]) {
    const wheel = addClay(`clay_tram_wheel_${wx}`, new THREE.TorusGeometry(0.34, 0.14, 10, 16), 'wood', clayTram, 0.01);
    wheel.position.set(wx, 0.44, 0.88);
  }
  midgroundGroup.add(clayTram);

  // --- BACKGROUND DEPTH PLANE: Rolling clay tabletop hills + fluffy clay clouds + studio cyclorama ---
  const clouds: THREE.Mesh[] = [];
  for (let i = -3; i <= 3; i++) {
    const hill = addClay(
      `clay_bg_hill_${i}`,
      new THREE.SphereGeometry(6.5 + (i % 2) * 1.8, 18, 12),
      i % 2 === 0 ? 'groundAccent' : 'foliage',
      backgroundGroup,
      0.24
    );
    hill.scale.set(1.5, 0.72, 0.85);
    hill.position.set(i * 8.5, 0.2, -24 - Math.abs(i) * 2.2);

    const cloud = addClay(
      `clay_cloud_${i}`,
      new THREE.SphereGeometry(1.6 + (Math.abs(i) % 2) * 0.5, 14, 12),
      'cloud',
      backgroundGroup,
      0.14
    );
    cloud.scale.set(1.65, 0.82, 0.9);
    cloud.position.set(i * 7.2, 10.5 + (i % 2) * 1.6, -21);
    clouds.push(cloud);
  }

  const skyGeo = new THREE.SphereGeometry(68, 24, 16);
  const skyMat = new THREE.MeshBasicMaterial({
    color: 0x4b4254,
    side: THREE.BackSide,
    fog: false,
  });
  skyMat.userData.stylePackId = 'clay_stopmotion';
  const skyBackdrop = new THREE.Mesh(skyGeo, skyMat);
  skyBackdrop.name = 'clay_studio_cyclorama';
  backgroundGroup.add(skyBackdrop);

  tagStyleOwnership(root, 'clay_stopmotion', 'environment');

  return {
    styleId: 'clay_stopmotion',
    setId,
    root,
    groundMesh,
    foregroundGroup,
    midgroundGroup,
    backgroundGroup,
    skyBackdrop,
    update(setPieceProgress: number, timeSec: number) {
      // Classic 12fps stop-motion stepped environment motion
      const steppedT = Math.floor(timeSec * 12) / 12;
      const steppedProg = Math.round(setPieceProgress * 36) / 36;
      clayTram.position.x = lerp(-13.5, 13.5, steppedProg);
      clayTram.rotation.z = Math.sin(steppedT * 5.0) * 0.025;
      for (let i = 0; i < clouds.length; i++) {
        clouds[i].position.y = 10.5 + (i % 2) * 1.6 + Math.sin(steppedT * 0.6 + i) * 0.18;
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
