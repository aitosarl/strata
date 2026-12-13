import * as THREE from 'three';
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
import { buildMoroccanKitchenMaterials } from './materials';

/**
 * Style-Native Stop-Motion Clay Artisan Puppet (`moroccan-kitchen-stopmo`).
 *
 * Implements the full `StylePack.buildCharacter` contract with 100% procedural
 * stop-motion clay geometry (djellaba tunic, apron, sculpted head & scarf/chechia,
 * articulated arms) normalized to exact `1.75m` height and grounded at `y = 0`.
 */
export function buildMoroccanKitchenCharacter(
  poseState: StyleCharacterPoseState,
  seed: number,
  sharedMaterials?: BuiltStyleMaterials
): BuiltStyleCharacter {
  const ownsMaterials = !sharedMaterials;
  const mats = sharedMaterials ?? buildMoroccanKitchenMaterials(undefined, seed);

  const root = new THREE.Group();
  root.name = `moroccan_kitchen_stopmo_char_${poseState.id}`;

  const body = new THREE.Group();
  body.name = 'moroccan_artisan_body';

  // Boots / babouche slippers grounded at y = 0
  const leftFoot = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.08, 0.14, 6, 12),
    mats.slots.darkCedarTrim
  );
  leftFoot.rotation.x = Math.PI / 2;
  leftFoot.position.set(-0.14, 0.08, 0.04);
  leftFoot.castShadow = true;
  leftFoot.receiveShadow = true;

  const rightFoot = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.08, 0.14, 6, 12),
    mats.slots.darkCedarTrim
  );
  rightFoot.rotation.x = Math.PI / 2;
  rightFoot.position.set(0.14, 0.08, 0.04);
  rightFoot.castShadow = true;
  rightFoot.receiveShadow = true;
  body.add(leftFoot, rightFoot);

  // LatheGeometry stop-motion djellaba robe body
  const robeProfile = [
    new THREE.Vector2(0.01, 0.10),
    new THREE.Vector2(0.30, 0.12),
    new THREE.Vector2(0.28, 0.58),
    new THREE.Vector2(0.24, 0.96),
    new THREE.Vector2(0.27, 1.24),
    new THREE.Vector2(0.14, 1.32),
    new THREE.Vector2(0.01, 1.32),
  ];
  const robeGeo = new THREE.LatheGeometry(robeProfile, 24);
  const robeMesh = new THREE.Mesh(robeGeo, mats.slots.actorPrimary);
  robeMesh.castShadow = true;
  robeMesh.receiveShadow = true;
  body.add(robeMesh);

  // Terracotta artisan kitchen apron front panel
  const apronMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.34, 0.68, 0.06),
    mats.slots.actorSecondary
  );
  apronMesh.position.set(0, 0.72, 0.24);
  apronMesh.castShadow = true;
  apronMesh.receiveShadow = true;
  body.add(apronMesh);

  // Articulated arms
  const leftArmPivot = new THREE.Group();
  leftArmPivot.position.set(-0.29, 1.20, 0);
  const leftArm = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.075, 0.44, 6, 12),
    mats.slots.actorPrimary
  );
  leftArm.position.set(0, -0.22, 0.04);
  leftArm.castShadow = true;
  leftArm.receiveShadow = true;
  leftArmPivot.add(leftArm);
  body.add(leftArmPivot);

  const rightArmPivot = new THREE.Group();
  rightArmPivot.position.set(0.29, 1.20, 0);
  const rightArm = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.075, 0.44, 6, 12),
    mats.slots.actorPrimary
  );
  rightArm.position.set(0, -0.22, 0.04);
  rightArm.castShadow = true;
  rightArm.receiveShadow = true;
  rightArmPivot.add(rightArm);
  body.add(rightArmPivot);

  // Sculpted clay head + saffron turban/cap
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 1.48, 0);
  const headMesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.17, 18, 16),
    mats.slots.actorSkin
  );
  headMesh.castShadow = true;
  headMesh.receiveShadow = true;
  headPivot.add(headMesh);

  const capMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.15, 0.175, 0.14, 18),
    mats.slots.actorAccent
  );
  capMesh.position.set(0, 0.12, 0);
  capMesh.castShadow = true;
  capMesh.receiveShadow = true;
  headPivot.add(capMesh);
  body.add(headPivot);

  root.add(body);
  const heightM = normalizeCharacterHeightAndGround(body, STANDARD_CHARACTER_HEIGHT_M);
  const contactShadow = createStyleContactShadow('moroccan-kitchen-stopmo', 0.44, 0.42, 0x24160d);
  root.add(contactShadow);

  tagStyleOwnership(root, 'moroccan-kitchen-stopmo', 'character');

  const updatePose = (pose: StyleCharacterPoseState): void => {
    root.rotation.y = pose.facingRad;
    // Quantize stop-motion animation at 12 fps (animated on twos)
    const steppedT = Math.floor(pose.timeSec * 12) / 12;
    const sway = Math.sin(steppedT * 2.2) * 0.08;
    leftArmPivot.rotation.x = -0.25 + sway;
    rightArmPivot.rotation.x = -0.35 - sway;
    headPivot.rotation.y = Math.sin(steppedT * 1.4) * 0.12;
  };

  updatePose(poseState);

  return {
    styleId: 'moroccan-kitchen-stopmo',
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
