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
import { buildLowPolyEditorialMaterials } from './materials';

/**
 * Style-Native Faceted Editorial Character Builder (`low_poly_editorial`).
 *
 * Proportions: Sleek angular 1:6.3 head-to-body editorial magazine figurine.
 * Geometry: Low-segment pentagonal/hexagonal tapered prisms, octahedral joint knuckles,
 * chiseled angular brow/nose planes, sharp triangular lapel wings, flared 6-sided trench coat,
 * crisp crease EdgesGeometry overlays. Zero shared geometry with any other StylePack.
 */
export function buildLowPolyEditorialCharacter(
  poseState: StyleCharacterPoseState,
  seed: number,
  providedMaterials?: BuiltStyleMaterials
): BuiltStyleCharacter {
  const ownsMaterials = !providedMaterials;
  const mats = providedMaterials ?? buildLowPolyEditorialMaterials();
  const rng = mulberry32((seed ^ 0x51a7c3) >>> 0);

  const root = new THREE.Group();
  root.name = `low_poly_editorial_char_${poseState.id}`;

  const body = new THREE.Group();
  body.name = 'body_assembly';
  root.add(body);

  const addFacetMesh = (
    name: string,
    geometry: THREE.BufferGeometry,
    slot: string,
    parent: THREE.Object3D,
    withCrease = true
  ): THREE.Mesh => {
    const nonIndexed = geometry.index ? geometry.toNonIndexed() : geometry;
    if (nonIndexed !== geometry) geometry.dispose();
    nonIndexed.computeVertexNormals();
    const mesh = new THREE.Mesh(nonIndexed, mats.slots[slot] ?? mats.slots.actorPrimary);
    mesh.name = name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    if (withCrease) {
      const edgeGeo = new THREE.EdgesGeometry(nonIndexed, 28);
      const lines = new THREE.LineSegments(edgeGeo, mats.slots.creaseLine);
      lines.name = `${name}_crease`;
      mesh.add(lines);
    }
    parent.add(mesh);
    return mesh;
  };

  // --- PELVIS & HIP ANCHOR (angular hexagonal wedge) ---
  const hipPivot = new THREE.Group();
  hipPivot.position.y = 0.84;
  body.add(hipPivot);

  addFacetMesh('pelvis_hex', new THREE.CylinderGeometry(0.15, 0.13, 0.14, 6), 'actorSecondary', hipPivot);

  // --- TORSO (chiseled inverted pentagonal prism + sharp editorial shoulders) ---
  const torsoPivot = new THREE.Group();
  torsoPivot.position.y = 0.08;
  hipPivot.add(torsoPivot);

  const chest = addFacetMesh(
    'chest_prism',
    new THREE.CylinderGeometry(0.23, 0.145, 0.48, 5),
    'actorPrimary',
    torsoPivot
  );
  chest.position.y = 0.24;
  chest.scale.set(1.12, 1.0, 0.72);

  // Angular flared hexagonal trench-coat skirt
  const coatSkirt = addFacetMesh(
    'coat_skirt_hex',
    new THREE.CylinderGeometry(0.155, 0.25, 0.38, 6),
    'actorPrimary',
    hipPivot
  );
  coatSkirt.position.y = -0.14;
  coatSkirt.scale.set(1.06, 1.0, 0.76);

  // Geometric triangular lapel collar wings (ExtrudeGeometry)
  const lapelShape = new THREE.Shape();
  lapelShape.moveTo(0, 0);
  lapelShape.lineTo(0.11, 0.17);
  lapelShape.lineTo(0.03, 0.21);
  lapelShape.lineTo(-0.02, 0.04);
  lapelShape.closePath();

  for (const side of [-1, 1]) {
    const lapelGeo = new THREE.ExtrudeGeometry(lapelShape, {
      depth: 0.028,
      bevelEnabled: false,
    });
    const lapel = addFacetMesh(
      `lapel_${side < 0 ? 'L' : 'R'}`,
      lapelGeo,
      'actorSecondary',
      torsoPivot
    );
    lapel.position.set(side * 0.03, 0.27, 0.11);
    lapel.scale.x = side;
    lapel.rotation.y = side * -0.18;
  }

  // Faceted metallic belt clasp
  const belt = addFacetMesh('belt_band', new THREE.CylinderGeometry(0.158, 0.158, 0.045, 6), 'actorHair', torsoPivot, false);
  belt.position.y = 0.03;
  belt.scale.set(1.06, 1, 0.76);
  const clasp = addFacetMesh('belt_clasp', new THREE.OctahedronGeometry(0.034, 0), 'actorAccent', torsoPivot, false);
  clasp.position.set(0, 0.03, 0.125);

  // --- NECK & ANGULAR FACETED HEAD (1:6.3 ratio) ---
  const headPivot = new THREE.Group();
  headPivot.position.y = 0.5;
  torsoPivot.add(headPivot);

  const neck = addFacetMesh('neck_prism', new THREE.CylinderGeometry(0.055, 0.068, 0.08, 6), 'actorSkin', headPivot, false);
  neck.position.y = 0.03;

  // Chiseled hexagonal skull + tapered jaw
  const cranium = addFacetMesh('head_cranium', new THREE.IcosahedronGeometry(0.125, 0), 'actorSkin', headPivot);
  cranium.position.y = 0.18;
  cranium.scale.set(0.88, 1.12, 0.94);

  const jaw = addFacetMesh('head_jaw', new THREE.ConeGeometry(0.095, 0.11, 5), 'actorSkin', headPivot, false);
  jaw.rotation.x = Math.PI;
  jaw.position.set(0, 0.095, 0.015);

  // Angular nose wedge + sharp brow ridge + faceted diamond eyes
  const nose = addFacetMesh('nose_wedge', new THREE.TetrahedronGeometry(0.028, 0), 'actorSkin', headPivot, false);
  nose.position.set(0, 0.165, 0.118);
  nose.rotation.set(0.3, Math.PI / 4, 0);

  const brow = addFacetMesh('brow_ridge', new THREE.CylinderGeometry(0.014, 0.014, 0.15, 4), 'actorHair', headPivot, false);
  brow.rotation.z = Math.PI / 2;
  brow.position.set(0, 0.21, 0.102);

  for (const side of [-1, 1]) {
    const eye = addFacetMesh(`eye_facet_${side < 0 ? 'L' : 'R'}`, new THREE.OctahedronGeometry(0.015, 0), 'actorHair', headPivot, false);
    eye.position.set(side * 0.042, 0.185, 0.104);
    eye.scale.set(1.2, 0.7, 0.5);
  }

  // Archetype-specific faceted editorial headwear
  if (poseState.archetype === 'investigator') {
    const brim = addFacetMesh('fedora_brim_hex', new THREE.CylinderGeometry(0.21, 0.22, 0.018, 7), 'actorHair', headPivot);
    brim.position.y = 0.27;
    brim.rotation.z = -0.05;
    const crown = addFacetMesh('fedora_crown_hex', new THREE.CylinderGeometry(0.11, 0.13, 0.12, 6), 'actorHair', headPivot);
    crown.position.y = 0.33;
    const band = addFacetMesh('fedora_band', new THREE.CylinderGeometry(0.132, 0.132, 0.022, 6), 'actorAccent', headPivot, false);
    band.position.y = 0.285;
  } else if (poseState.archetype === 'scholar') {
    const hood = addFacetMesh('scholar_hood_facet', new THREE.ConeGeometry(0.19, 0.26, 6), 'actorSecondary', headPivot);
    hood.position.set(0, 0.28, -0.03);
    hood.rotation.x = -0.22;
  } else {
    // Swept geometric angular hair crest
    const hair = addFacetMesh('hair_crest', new THREE.DodecahedronGeometry(0.135, 0), 'actorHair', headPivot);
    hair.position.set(0, 0.24, -0.025);
    hair.scale.set(0.95, 0.72, 1.08);
  }

  // --- ARTICULATED FACETED ARMS (pentagonal tubes + octahedral shoulder/elbow joints) ---
  const buildArm = (side: -1 | 1) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.255, 0.43, 0);
    torsoPivot.add(shoulder);

    addFacetMesh(`shoulder_joint_${side}`, new THREE.OctahedronGeometry(0.056, 0), 'actorSecondary', shoulder, false);
    const upper = addFacetMesh(`upper_arm_${side}`, new THREE.CylinderGeometry(0.048, 0.04, 0.27, 5), 'actorPrimary', shoulder);
    upper.position.y = -0.14;

    const elbow = new THREE.Group();
    elbow.position.y = -0.28;
    shoulder.add(elbow);

    addFacetMesh(`elbow_joint_${side}`, new THREE.OctahedronGeometry(0.04, 0), 'actorSecondary', elbow, false);
    const forearm = addFacetMesh(`forearm_${side}`, new THREE.CylinderGeometry(0.04, 0.032, 0.25, 5), 'actorPrimary', elbow);
    forearm.position.y = -0.125;

    const hand = addFacetMesh(`hand_${side}`, new THREE.DodecahedronGeometry(0.038, 0), 'actorSkin', elbow, false);
    hand.position.y = -0.27;
    hand.scale.set(0.85, 1.15, 0.7);

    return { shoulder, elbow };
  };

  const leftArm = buildArm(-1);
  const rightArm = buildArm(1);

  // Faceted held prop on right hand
  if (poseState.prop && poseState.prop !== 'none') {
    const propAnchor = new THREE.Group();
    propAnchor.position.set(0, -0.3, 0.06);
    rightArm.elbow.add(propAnchor);
    if (poseState.prop === 'lantern') {
      addFacetMesh('lantern_cage', new THREE.OctahedronGeometry(0.09, 0), 'emissive', propAnchor);
      const cap = addFacetMesh('lantern_cap', new THREE.ConeGeometry(0.095, 0.06, 5), 'metal', propAnchor);
      cap.position.y = 0.095;
    } else if (poseState.prop === 'briefcase') {
      const caseGeo = new THREE.BoxGeometry(0.07, 0.24, 0.34);
      const briefcase = addFacetMesh('faceted_briefcase', caseGeo, 'actorSecondary', propAnchor);
      briefcase.position.y = -0.11;
    } else if (poseState.prop === 'umbrella') {
      const shaft = addFacetMesh('umb_shaft', new THREE.CylinderGeometry(0.012, 0.012, 0.92, 5), 'metal', propAnchor, false);
      shaft.position.y = 0.36;
      const canopy = addFacetMesh('umb_canopy', new THREE.ConeGeometry(0.42, 0.18, 6), 'actorSecondary', propAnchor);
      canopy.position.y = 0.84;
    } else if (poseState.prop === 'scroll') {
      const roll = addFacetMesh('scroll_cyl', new THREE.CylinderGeometry(0.028, 0.028, 0.3, 6), 'archPrimary', propAnchor);
      roll.rotation.z = Math.PI / 2;
    }
  }

  // --- ARTICULATED FACETED LEGS (5-sided tapered prisms + angular boots) ---
  const buildLeg = (side: -1 | 1) => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.095, -0.04, 0);
    hipPivot.add(hip);

    const thigh = addFacetMesh(`thigh_${side}`, new THREE.CylinderGeometry(0.064, 0.05, 0.39, 5), 'actorHair', hip);
    thigh.position.y = -0.2;

    const knee = new THREE.Group();
    knee.position.y = -0.4;
    hip.add(knee);

    addFacetMesh(`knee_${side}`, new THREE.OctahedronGeometry(0.045, 0), 'actorSecondary', knee, false);
    const shin = addFacetMesh(`shin_${side}`, new THREE.CylinderGeometry(0.048, 0.038, 0.36, 5), 'actorHair', knee);
    shin.position.y = -0.18;

    // Angular chiseled boot wedge
    const boot = addFacetMesh(`boot_${side}`, new THREE.CylinderGeometry(0.042, 0.056, 0.08, 5), 'actorSecondary', knee);
    boot.position.set(0, -0.38, 0.032);
    boot.scale.set(0.95, 1, 1.65);

    return { hip, knee };
  };

  const leftLeg = buildLeg(-1);
  const rightLeg = buildLeg(1);

  // Subtle deterministic editorial stance variation from seed
  const stanceBias = (rng() - 0.5) * 0.06;
  torsoPivot.rotation.y = stanceBias;

  // Enforce strict 1.75m height & y = 0 grounding contract
  const heightM = normalizeCharacterHeightAndGround(body, STANDARD_CHARACTER_HEIGHT_M);

  const contactShadow = createStyleContactShadow('low_poly_editorial', 0.42, 0.42, 0x0b1624);
  root.add(contactShadow);

  tagStyleOwnership(root, 'low_poly_editorial', 'character');

  const updatePose = (pose: StyleCharacterPoseState): void => {
    const t = pose.timeSec;
    const isWalk = pose.motion === 'walk';
    const isSprint = pose.motion === 'sprint';
    const strideFreq = isSprint ? 7.6 : isWalk ? 4.8 : 1.5;
    const strideAmp = isSprint ? 0.62 : isWalk ? 0.36 : 0.0;

    const swing = Math.sin(t * strideFreq) * strideAmp;
    leftLeg.hip.rotation.x = swing;
    rightLeg.hip.rotation.x = -swing;
    leftLeg.knee.rotation.x = Math.max(0, -swing * 0.72);
    rightLeg.knee.rotation.x = Math.max(0, swing * 0.72);

    leftArm.shoulder.rotation.x = -swing * 0.75;
    rightArm.shoulder.rotation.x = pose.motion === 'raise_prop' ? -0.95 : swing * 0.75;
    leftArm.elbow.rotation.x = -0.18 - Math.max(0, swing * 0.35);
    rightArm.elbow.rotation.x = pose.motion === 'raise_prop' ? -0.45 : -0.18;

    torsoPivot.rotation.z = Math.cos(t * strideFreq) * (strideAmp * 0.08);
    headPivot.rotation.y =
      pose.motion === 'turn_watch'
        ? Math.sin(t * 1.4) * 0.42
        : Math.sin(t * 0.9) * 0.08;
    hipPivot.position.y = 0.84 + Math.abs(Math.sin(t * strideFreq)) * (strideAmp * 0.06);
  };

  updatePose(poseState);

  return {
    styleId: 'low_poly_editorial',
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
