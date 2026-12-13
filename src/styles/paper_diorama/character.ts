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
import { buildPaperDioramaMaterials } from './materials';

/** Creates a thin extruded cardstock silhouette panel (`depth: 0.024–0.055`). */
function extrudeCardstock(shape: THREE.Shape, depth: number): THREE.ExtrudeGeometry {
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: false,
    curveSegments: 8,
  });
  geo.translate(0, 0, -depth * 0.5);
  return geo;
}

/**
 * Style-Native Layered Cut-Paper Shadowbox Character Builder (`paper_diorama`).
 *
 * Constructed exclusively from thin extruded cardstock layers (`depth: 0.024–0.052`),
 * V-folded coat wings, staggered Z-depth cutouts that cast crisp drop shadows between layers,
 * punched eye tabs, brass paper-fastener brads at every articulated joint, and a folded paper stand.
 * Strictly normalized to 1.75m grounded at y = 0.
 */
export function buildPaperDioramaCharacter(
  poseState: StyleCharacterPoseState,
  _seed: number,
  providedMaterials?: BuiltStyleMaterials
): BuiltStyleCharacter {
  const ownsMaterials = !providedMaterials;
  const mats = providedMaterials ?? buildPaperDioramaMaterials();

  const root = new THREE.Group();
  root.name = `paper_diorama_char_${poseState.id}`;

  const body = new THREE.Group();
  body.name = 'paper_puppet_assembly';
  root.add(body);

  const addPaperCut = (
    name: string,
    shape: THREE.Shape,
    depth: number,
    slot: string,
    parent: THREE.Object3D
  ): THREE.Mesh => {
    const geo = extrudeCardstock(shape, depth);
    const mesh = new THREE.Mesh(geo, mats.slots[slot] ?? mats.slots.actorPrimary);
    mesh.name = name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const edgeGeo = new THREE.EdgesGeometry(geo, 32);
    const edgeLines = new THREE.LineSegments(edgeGeo, mats.slots.cutEdge);
    edgeLines.name = `${name}_cut_edge`;
    mesh.add(edgeLines);
    parent.add(mesh);
    return mesh;
  };

  const addBrassBrad = (name: string, x: number, y: number, z: number, parent: THREE.Object3D) => {
    const bradGeo = new THREE.CylinderGeometry(0.018, 0.018, 0.065, 8);
    bradGeo.rotateX(Math.PI / 2);
    const brad = new THREE.Mesh(bradGeo, mats.slots.brassPin);
    brad.name = name;
    brad.position.set(x, y, z);
    parent.add(brad);
  };

  // --- FOLDED PAPER BASE STAND TAB AT Y = 0 ---
  const standShape = new THREE.Shape();
  standShape.moveTo(-0.24, 0);
  standShape.lineTo(0.24, 0);
  standShape.lineTo(0.2, 0.022);
  standShape.lineTo(-0.2, 0.022);
  standShape.closePath();
  const stand = addPaperCut('paper_stand_tab', standShape, 0.14, 'groundAccent', body);
  stand.position.y = 0;

  // --- HIP & LAYERED FOLDED COAT TORSO ---
  const hipPivot = new THREE.Group();
  hipPivot.position.y = 0.78;
  body.add(hipPivot);

  const torsoPivot = new THREE.Group();
  hipPivot.add(torsoPivot);

  // Back coat silhouette sheet (Z = -0.025)
  const backCoatShape = new THREE.Shape();
  backCoatShape.moveTo(-0.22, -0.34);
  backCoatShape.lineTo(0.22, -0.34);
  backCoatShape.lineTo(0.27, 0.48);
  backCoatShape.lineTo(0.14, 0.56);
  backCoatShape.lineTo(-0.14, 0.56);
  backCoatShape.lineTo(-0.27, 0.48);
  backCoatShape.closePath();
  const backCoat = addPaperCut('paper_coat_back', backCoatShape, 0.032, 'actorPrimary', torsoPivot);
  backCoat.position.z = -0.028;

  // V-folded left & right front coat flaps separated on Z for crisp inter-layer cast shadow!
  for (const side of [-1, 1]) {
    const flap = new THREE.Shape();
    flap.moveTo(0, -0.32);
    flap.lineTo(side * 0.23, -0.32);
    flap.lineTo(side * 0.25, 0.46);
    flap.lineTo(side * 0.08, 0.52);
    flap.lineTo(0, 0.24);
    flap.closePath();
    const flapMesh = addPaperCut(`paper_coat_flap_${side}`, flap, 0.026, 'actorPrimary', torsoPivot);
    flapMesh.position.z = 0.026;
    flapMesh.rotation.y = side * -0.16; // Origami folded V-angle
  }

  // Layered accordion scarf / vest accent strip (Z = +0.056)
  const vestShape = new THREE.Shape();
  vestShape.moveTo(-0.085, 0.04);
  vestShape.lineTo(0.085, 0.04);
  vestShape.lineTo(0.12, 0.46);
  vestShape.lineTo(-0.12, 0.46);
  vestShape.closePath();
  const vest = addPaperCut('paper_vest_layer', vestShape, 0.024, 'actorSecondary', torsoPivot);
  vest.position.z = 0.054;

  // Folded belt strip
  const beltShape = new THREE.Shape();
  beltShape.moveTo(-0.23, -0.025);
  beltShape.lineTo(0.23, -0.025);
  beltShape.lineTo(0.23, 0.025);
  beltShape.lineTo(-0.23, 0.025);
  beltShape.closePath();
  const belt = addPaperCut('paper_belt_strip', beltShape, 0.026, 'actorAccent', torsoPivot);
  belt.position.set(0, 0.08, 0.072);

  // --- LAYERED PAPER SILHOUETTE HEAD ---
  const headPivot = new THREE.Group();
  headPivot.position.y = 0.56;
  torsoPivot.add(headPivot);

  addBrassBrad('neck_brass_brad', 0, 0.02, 0.02, headPivot);

  // Main cardstock head oval cutout (`depth: 0.045`)
  const headShape = new THREE.Shape();
  headShape.absellipse(0, 0.2, 0.145, 0.175, 0, Math.PI * 2, false, 0);
  const headCut = addPaperCut('paper_head_disc', headShape, 0.045, 'actorSkin', headPivot);
  headCut.position.z = 0.0;

  // Folded triangular paper nose bridge raised on Z = +0.036
  const noseShape = new THREE.Shape();
  noseShape.moveTo(0, 0.24);
  noseShape.lineTo(0.032, 0.15);
  noseShape.lineTo(-0.032, 0.15);
  noseShape.closePath();
  const nose = addPaperCut('paper_nose_fold', noseShape, 0.024, 'actorSkin', headPivot);
  nose.position.z = 0.036;

  // Layered cut-paper eye tabs & brow strips (Z = +0.032)
  for (const side of [-1, 1]) {
    const eyeShape = new THREE.Shape();
    eyeShape.absellipse(side * 0.054, 0.22, 0.019, 0.022, 0, Math.PI * 2, false, 0);
    const eye = addPaperCut(`paper_eye_${side}`, eyeShape, 0.02, 'actorHair', headPivot);
    eye.position.z = 0.032;

    const browShape = new THREE.Shape();
    browShape.moveTo(side * 0.025, 0.258);
    browShape.lineTo(side * 0.088, 0.268);
    browShape.lineTo(side * 0.088, 0.282);
    browShape.lineTo(side * 0.025, 0.272);
    browShape.closePath();
    const brow = addPaperCut(`paper_brow_${side}`, browShape, 0.02, 'actorHair', headPivot);
    brow.position.z = 0.034;
  }

  // Layered paper hat / hair crown (separate front/back cardstock layers)
  if (poseState.archetype === 'investigator') {
    const hatShape = new THREE.Shape();
    hatShape.moveTo(-0.26, 0.31);
    hatShape.lineTo(0.26, 0.31);
    hatShape.lineTo(0.22, 0.35);
    hatShape.lineTo(0.14, 0.35);
    hatShape.lineTo(0.11, 0.48);
    hatShape.lineTo(-0.11, 0.48);
    hatShape.lineTo(-0.14, 0.35);
    hatShape.lineTo(-0.22, 0.35);
    hatShape.closePath();
    const hat = addPaperCut('paper_fedora_cutout', hatShape, 0.042, 'actorHair', headPivot);
    hat.position.z = 0.025;
  } else {
    const hairShape = new THREE.Shape();
    hairShape.moveTo(-0.16, 0.24);
    hairShape.lineTo(-0.14, 0.39);
    hairShape.lineTo(0.02, 0.44);
    hairShape.lineTo(0.17, 0.37);
    hairShape.lineTo(0.15, 0.23);
    hairShape.lineTo(0.08, 0.31);
    hairShape.lineTo(-0.08, 0.32);
    hairShape.closePath();
    const hair = addPaperCut('paper_hair_crest', hairShape, 0.038, 'actorHair', headPivot);
    hair.position.z = 0.024;
  }

  // --- ARTICULATED CARDSTOCK-STRIP ARMS WITH BRASS FASTENERS ---
  const buildPaperArm = (side: -1 | 1) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.25, 0.46, side > 0 ? 0.048 : -0.048);
    torsoPivot.add(shoulder);

    addBrassBrad(`shoulder_brad_${side}`, 0, 0, 0, shoulder);

    const armStrip = new THREE.Shape();
    armStrip.moveTo(-0.048, 0.04);
    armStrip.lineTo(0.048, 0.04);
    armStrip.lineTo(0.038, -0.44);
    armStrip.lineTo(-0.038, -0.44);
    armStrip.closePath();
    addPaperCut(`paper_arm_strip_${side}`, armStrip, 0.026, 'actorPrimary', shoulder);

    const handShape = new THREE.Shape();
    handShape.absellipse(0, -0.49, 0.042, 0.052, 0, Math.PI * 2, false, 0);
    addPaperCut(`paper_hand_${side}`, handShape, 0.024, 'actorSkin', shoulder);

    return { shoulder };
  };

  const leftArm = buildPaperArm(-1);
  const rightArm = buildPaperArm(1);

  if (poseState.prop && poseState.prop !== 'none') {
    const propHolder = new THREE.Group();
    propHolder.position.set(0, -0.52, 0.035);
    rightArm.shoulder.add(propHolder);
    const pShape = new THREE.Shape();
    if (poseState.prop === 'lantern') {
      pShape.moveTo(-0.08, 0.1);
      pShape.lineTo(0.08, 0.1);
      pShape.lineTo(0.11, -0.08);
      pShape.lineTo(-0.11, -0.08);
      pShape.closePath();
      addPaperCut('paper_lantern', pShape, 0.03, 'emissive', propHolder);
    } else if (poseState.prop === 'umbrella') {
      pShape.moveTo(-0.42, 0.62);
      pShape.quadraticCurveTo(0, 0.92, 0.42, 0.62);
      pShape.lineTo(0.02, 0.62);
      pShape.lineTo(0.02, 0.0);
      pShape.lineTo(-0.02, 0.0);
      pShape.lineTo(-0.02, 0.62);
      pShape.closePath();
      addPaperCut('paper_umbrella', pShape, 0.028, 'actorSecondary', propHolder);
    } else {
      pShape.moveTo(-0.14, 0.0);
      pShape.lineTo(0.14, 0.0);
      pShape.lineTo(0.14, -0.22);
      pShape.lineTo(-0.14, -0.22);
      pShape.closePath();
      addPaperCut('paper_briefcase', pShape, 0.034, 'actorSecondary', propHolder);
    }
  }

  // --- ARTICULATED CARDSTOCK-STRIP LEGS WITH BRASS PINS ---
  const buildPaperLeg = (side: -1 | 1) => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.11, -0.02, side > 0 ? 0.02 : -0.02);
    hipPivot.add(hip);

    addBrassBrad(`hip_brad_${side}`, 0, 0, 0, hip);

    const legShape = new THREE.Shape();
    legShape.moveTo(-0.056, 0.04);
    legShape.lineTo(0.056, 0.04);
    legShape.lineTo(0.046, -0.68);
    legShape.lineTo(0.11, -0.74);
    legShape.lineTo(-0.052, -0.74);
    legShape.closePath();
    addPaperCut(`paper_leg_strip_${side}`, legShape, 0.03, 'actorHair', hip);

    return { hip };
  };

  const leftLeg = buildPaperLeg(-1);
  const rightLeg = buildPaperLeg(1);

  // Enforce strict 1.75m height & y = 0 grounding contract
  const heightM = normalizeCharacterHeightAndGround(body, STANDARD_CHARACTER_HEIGHT_M);

  const contactShadow = createStyleContactShadow('paper_diorama', 0.42, 0.38, 0x241c15);
  root.add(contactShadow);

  tagStyleOwnership(root, 'paper_diorama', 'character');

  // Crisp paper-theatre puppet pivot motion
  const updatePose = (pose: StyleCharacterPoseState): void => {
    const t = pose.timeSec;
    const isWalk = pose.motion === 'walk';
    const isSprint = pose.motion === 'sprint';
    const freq = isSprint ? 7.4 : isWalk ? 4.8 : 1.5;
    const amp = isSprint ? 0.48 : isWalk ? 0.3 : 0.0;

    const swing = Math.sin(t * freq) * amp;
    leftLeg.hip.rotation.x = swing;
    rightLeg.hip.rotation.x = -swing;
    leftArm.shoulder.rotation.x = -swing * 0.8;
    rightArm.shoulder.rotation.x = pose.motion === 'raise_prop' ? -0.9 : swing * 0.8;

    torsoPivot.rotation.z = Math.sin(t * freq) * (amp * 0.14);
    headPivot.rotation.z = Math.sin(t * freq * 0.5) * 0.05;
    headPivot.rotation.y =
      pose.motion === 'turn_watch'
        ? Math.sin(t * 1.4) * 0.35
        : Math.sin(t * 0.8) * 0.06;
  };

  updatePose(poseState);

  return {
    styleId: 'paper_diorama',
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
