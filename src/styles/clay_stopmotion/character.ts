import * as THREE from 'three';
import { mulberry32 } from '../../ink_engine/prng';
import {
  STANDARD_CHARACTER_HEIGHT_M,
  createStyleContactShadow,
  disposeObjectTree,
  normalizeCharacterHeightAndGround,
  tagStyleOwnership,
  type BuiltStyleCharacter,
  type BuiltStyleMaterials,
  type StyleCharacterPoseState,
} from '../stylePack';
import { buildClayStopmotionMaterials } from './materials';

/**
 * Deterministic vertex displacement that adds handmade organic clay lumpiness
 * and thumb-pressed surface asymmetry to any subdivided BufferGeometry.
 */
function displaceClayVertices(
  geometry: THREE.BufferGeometry,
  amplitude: number,
  seed: number
): THREE.BufferGeometry {
  const rng = mulberry32(seed);
  const pos = geometry.attributes.position;
  const phaseX = rng() * Math.PI * 2;
  const phaseY = rng() * Math.PI * 2;
  const phaseZ = rng() * Math.PI * 2;
  const v = new THREE.Vector3();

  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const wave =
      Math.sin(v.x * 11.3 + phaseX) * 0.45 +
      Math.cos(v.y * 9.7 + phaseY) * 0.35 +
      Math.sin(v.z * 13.1 + phaseZ) * 0.2;
    const len = Math.max(0.0001, v.length());
    const scale = 1 + (wave * amplitude) / Math.max(0.18, len);
    pos.setXYZ(i, v.x * scale, v.y * scale, v.z * scale);
  }
  pos.needsUpdate = true;
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * Style-Native Stop-Motion Clay Puppet Builder (`clay_stopmotion`).
 *
 * Proportions: Chunky 1:4 head-to-body miniature stop-motion character (oversized sculpted head,
 * pear-shaped lumpy LatheGeometry body, chubby sausage limbs, glossy plasticine bead eyes,
 * sculpted raised clay brows, rolled clay collar torus, oversized clay boots).
 * Animated at classic 12fps stop-motion cadence while staying strictly 1.75m grounded at y = 0.
 */
export function buildClayStopmotionCharacter(
  poseState: StyleCharacterPoseState,
  seed: number,
  providedMaterials?: BuiltStyleMaterials
): BuiltStyleCharacter {
  const ownsMaterials = !providedMaterials;
  const mats = providedMaterials ?? buildClayStopmotionMaterials();
  const baseSeed = (seed ^ 0x89c421) >>> 0;

  const root = new THREE.Group();
  root.name = `clay_stopmotion_char_${poseState.id}`;

  const body = new THREE.Group();
  body.name = 'clay_body_assembly';
  root.add(body);

  let partIdx = 0;
  const addClayPart = (
    name: string,
    geom: THREE.BufferGeometry,
    slot: string,
    parent: THREE.Object3D,
    lumpAmp = 0.012
  ): THREE.Mesh => {
    partIdx++;
    if (lumpAmp > 0) {
      displaceClayVertices(geom, lumpAmp, baseSeed + partIdx * 97);
    }
    const mesh = new THREE.Mesh(geom, mats.slots[slot] ?? mats.slots.actorPrimary);
    mesh.name = name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };

  // --- CHUNKY 1:4 PROPORTIONS ---
  // Total unnormalized assembly ~ 1.75m:
  // Legs: 0.00 -> 0.56 | Pear Torso: 0.50 -> 1.24 | Oversized 1:4 Head: 1.24 -> 1.72
  const hipPivot = new THREE.Group();
  hipPivot.position.y = 0.58;
  body.add(hipPivot);

  // Pear-shaped organic clay body via LatheGeometry
  const torsoProfile = [
    new THREE.Vector2(0.01, -0.06),
    new THREE.Vector2(0.24, 0.0),
    new THREE.Vector2(0.31, 0.14),
    new THREE.Vector2(0.29, 0.34),
    new THREE.Vector2(0.24, 0.52),
    new THREE.Vector2(0.18, 0.64),
    new THREE.Vector2(0.01, 0.68),
  ];
  const torsoPivot = new THREE.Group();
  hipPivot.add(torsoPivot);

  addClayPart('clay_pear_torso', new THREE.LatheGeometry(torsoProfile, 18), 'actorPrimary', torsoPivot, 0.016);

  // Rolled handmade clay scarf / collar torus
  const collar = addClayPart(
    'clay_collar_roll',
    new THREE.TorusGeometry(0.19, 0.058, 12, 22),
    'actorSecondary',
    torsoPivot,
    0.008
  );
  collar.rotation.x = Math.PI / 2;
  collar.position.y = 0.62;

  // 3 hand-pressed clay coat buttons down front
  for (let b = 0; b < 3; b++) {
    const btn = addClayPart(
      `clay_button_${b}`,
      new THREE.SphereGeometry(0.032, 12, 10),
      'actorAccent',
      torsoPivot,
      0.004
    );
    btn.scale.set(1, 1, 0.55);
    btn.position.set(0, 0.16 + b * 0.16, 0.285 - b * 0.02);
  }

  // --- OVERSIZED 1:4 SCULPTED CLAY HEAD ---
  const headPivot = new THREE.Group();
  headPivot.position.y = 0.68;
  torsoPivot.add(headPivot);

  const headSphere = addClayPart(
    'clay_head_sculpt',
    new THREE.SphereGeometry(0.245, 22, 18),
    'actorSkin',
    headPivot,
    0.015
  );
  headSphere.position.y = 0.23;
  headSphere.scale.set(1.04, 0.98, 1.0);

  // Rounded clay ears
  for (const side of [-1, 1]) {
    const ear = addClayPart(`clay_ear_${side}`, new THREE.SphereGeometry(0.058, 12, 10), 'actorSkin', headPivot, 0.006);
    ear.position.set(side * 0.245, 0.21, -0.01);
    ear.scale.set(0.65, 1.1, 0.85);
  }

  // Bulbous pinched clay nose
  const nose = addClayPart('clay_nose_bulb', new THREE.SphereGeometry(0.055, 14, 12), 'actorSkin', headPivot, 0.006);
  nose.position.set(0, 0.21, 0.245);
  nose.scale.set(0.95, 0.85, 1.25);

  // Glossy black plasticine bead eyes + tiny bright white catchlight spheres
  for (const side of [-1, 1]) {
    const eye = addClayPart(`clay_bead_eye_${side}`, new THREE.SphereGeometry(0.034, 14, 12), 'beadEye', headPivot, 0);
    eye.position.set(side * 0.088, 0.265, 0.215);

    const catchlight = addClayPart(
      `clay_eye_dot_${side}`,
      new THREE.SphereGeometry(0.011, 8, 8),
      'eyeCatchlight',
      headPivot,
      0
    );
    catchlight.position.set(side * 0.088 + 0.012, 0.277, 0.244);

    // Sculpted raised sausage eyebrow (TubeGeometry)
    const browCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.04, 0.325, 0.218),
      new THREE.Vector3(side * 0.095, 0.345, 0.224),
      new THREE.Vector3(side * 0.145, 0.318, 0.195),
    ]);
    addClayPart(
      `clay_brow_${side}`,
      new THREE.TubeGeometry(browCurve, 10, 0.018, 8, false),
      'actorHair',
      headPivot,
      0.003
    );

    // Rosy clay cheek blush pads
    const cheek = addClayPart(`clay_cheek_${side}`, new THREE.SphereGeometry(0.044, 10, 8), 'actorSecondary', headPivot, 0.004);
    cheek.position.set(side * 0.145, 0.18, 0.185);
    cheek.scale.set(1.1, 0.72, 0.45);
  }

  // Sculpted clay hair curls / clay hat depending on archetype
  if (poseState.archetype === 'investigator') {
    const brim = addClayPart('clay_hat_brim', new THREE.TorusGeometry(0.24, 0.05, 12, 24), 'actorHair', headPivot, 0.009);
    brim.rotation.x = Math.PI / 2;
    brim.position.y = 0.41;
    const crown = addClayPart('clay_hat_crown', new THREE.SphereGeometry(0.21, 18, 14), 'actorHair', headPivot, 0.014);
    crown.position.y = 0.48;
    crown.scale.set(1.0, 0.78, 1.05);
  } else {
    // Clustered hand-rolled clay curls across crown
    const curlOffsets: Array<[number, number, number, number]> = [
      [0, 0.44, -0.02, 0.14],
      [-0.14, 0.41, -0.03, 0.12],
      [0.14, 0.41, -0.03, 0.12],
      [-0.2, 0.33, -0.08, 0.1],
      [0.2, 0.33, -0.08, 0.1],
      [0, 0.36, -0.18, 0.14],
    ];
    curlOffsets.forEach(([cx, cy, cz, cr], idx) => {
      const curl = addClayPart(`clay_curl_${idx}`, new THREE.SphereGeometry(cr, 14, 12), 'actorHair', headPivot, 0.012);
      curl.position.set(cx, cy, cz);
    });
  }

  // --- CHUBBY SAUSAGE CLAY ARMS ---
  const buildClayArm = (side: -1 | 1) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.28, 0.54, 0);
    torsoPivot.add(shoulder);

    const upper = addClayPart(
      `clay_arm_${side}`,
      new THREE.CapsuleGeometry(0.068, 0.24, 8, 14),
      'actorPrimary',
      shoulder,
      0.01
    );
    upper.position.y = -0.17;

    const cuff = addClayPart(
      `clay_cuff_${side}`,
      new THREE.TorusGeometry(0.068, 0.024, 10, 16),
      'actorSecondary',
      shoulder,
      0.004
    );
    cuff.rotation.x = Math.PI / 2;
    cuff.position.y = -0.32;

    // Rounded clay mitten hand
    const mitten = addClayPart(
      `clay_mitten_${side}`,
      new THREE.SphereGeometry(0.068, 14, 12),
      'actorSkin',
      shoulder,
      0.007
    );
    mitten.position.y = -0.38;
    mitten.scale.set(0.95, 1.15, 0.85);

    return { shoulder };
  };

  const leftArm = buildClayArm(-1);
  const rightArm = buildClayArm(1);

  // Handmade clay prop on right mitten
  if (poseState.prop && poseState.prop !== 'none') {
    const propHolder = new THREE.Group();
    propHolder.position.set(0, -0.42, 0.08);
    rightArm.shoulder.add(propHolder);
    if (poseState.prop === 'lantern') {
      addClayPart('clay_lantern_glow', new THREE.SphereGeometry(0.095, 14, 12), 'emissive', propHolder, 0.006);
      const cap = addClayPart('clay_lantern_cap', new THREE.SphereGeometry(0.105, 14, 10), 'metal', propHolder, 0.008);
      cap.position.y = 0.085;
      cap.scale.set(1, 0.45, 1);
    } else if (poseState.prop === 'umbrella') {
      const stick = addClayPart('clay_umb_stick', new THREE.CylinderGeometry(0.018, 0.02, 0.88, 10), 'wood', propHolder, 0.003);
      stick.position.y = 0.36;
      const dome = addClayPart(
        'clay_umb_dome',
        new THREE.SphereGeometry(0.42, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.48),
        'actorSecondary',
        propHolder,
        0.016
      );
      dome.position.y = 0.65;
    } else {
      const satchel = addClayPart('clay_satchel', new THREE.SphereGeometry(0.14, 14, 12), 'actorSecondary', propHolder, 0.012);
      satchel.scale.set(0.6, 0.9, 1.25);
      satchel.position.y = -0.1;
    }
  }

  // --- CHUBBY CLAY LEGS & BIG ROUNDED BOOTS ---
  const buildClayLeg = (side: -1 | 1) => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.135, 0.0, 0);
    hipPivot.add(hip);

    const leg = addClayPart(
      `clay_leg_${side}`,
      new THREE.CapsuleGeometry(0.078, 0.28, 8, 14),
      'actorHair',
      hip,
      0.01
    );
    leg.position.y = -0.22;

    // Big bulbous handmade clay boot
    const boot = addClayPart(
      `clay_boot_${side}`,
      new THREE.SphereGeometry(0.115, 16, 12),
      'actorSecondary',
      hip,
      0.01
    );
    boot.position.set(0, -0.46, 0.055);
    boot.scale.set(0.95, 0.78, 1.42);

    return { hip };
  };

  const leftLeg = buildClayLeg(-1);
  const rightLeg = buildClayLeg(1);

  // Enforce strict 1.75m height & exact y = 0 grounding contract
  const heightM = normalizeCharacterHeightAndGround(body, STANDARD_CHARACTER_HEIGHT_M);

  const contactShadow = createStyleContactShadow('clay_stopmotion', 0.48, 0.46, 0x1b120e);
  root.add(contactShadow);

  tagStyleOwnership(root, 'clay_stopmotion', 'character');

  // Authentic 12fps stepped stop-motion animation cadence!
  const updatePose = (pose: StyleCharacterPoseState): void => {
    const steppedTime = Math.floor(pose.timeSec * 12) / 12;
    const isWalk = pose.motion === 'walk';
    const isSprint = pose.motion === 'sprint';
    const freq = isSprint ? 7.2 : isWalk ? 4.6 : 1.6;
    const amp = isSprint ? 0.56 : isWalk ? 0.34 : 0.0;

    const swing = Math.sin(steppedTime * freq) * amp;
    leftLeg.hip.rotation.x = swing;
    rightLeg.hip.rotation.x = -swing;
    leftArm.shoulder.rotation.x = -swing * 0.85;
    rightArm.shoulder.rotation.x = pose.motion === 'raise_prop' ? -0.92 : swing * 0.85;
    leftArm.shoulder.rotation.z = 0.12;
    rightArm.shoulder.rotation.z = -0.12;

    // Bouncy stop-motion waddle
    torsoPivot.rotation.z = Math.sin(steppedTime * freq) * (amp * 0.18);
    headPivot.rotation.z = -Math.sin(steppedTime * freq) * (amp * 0.14);
    headPivot.rotation.y =
      pose.motion === 'turn_watch'
        ? Math.sin(steppedTime * 1.5) * 0.38
        : Math.sin(steppedTime * 0.9) * 0.1;
    hipPivot.position.y = 0.58 + Math.abs(Math.sin(steppedTime * freq)) * (amp * 0.08);
  };

  updatePose(poseState);

  return {
    styleId: 'clay_stopmotion',
    root,
    heightM,
    contactShadow,
    updatePose,
    dispose() {
      disposeObjectTree(root, ownsMaterials);
      if (ownsMaterials) {
        mats.dispose();
      }
    },
  };
}
