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
import { buildBlueprintCadMaterials } from './materials';

/**
 * Style-Native Technical Blueprint CAD Cutaway Mannequin Builder (`blueprint_cad`).
 *
 * Constructs semi-translucent ergonomic outer hulls wrapped in glowing cyan `EdgesGeometry`
 * technical linework, exposing internal cutaway mechanical hydraulics, rotating brass bearing
 * toroids at every joint, spine core cylinders, optical sensor gimbal head cage, and an etched
 * CAD datum origin crosshair at `y = 0`. Strictly normalized to `1.75m` height.
 */
export function buildBlueprintCadCharacter(
  poseState: StyleCharacterPoseState,
  _seed: number,
  providedMaterials?: BuiltStyleMaterials
): BuiltStyleCharacter {
  const ownsMaterials = !providedMaterials;
  const mats = providedMaterials ?? buildBlueprintCadMaterials();

  const root = new THREE.Group();
  root.name = `blueprint_cad_char_${poseState.id}`;

  const body = new THREE.Group();
  body.name = 'cad_mannequin_assembly';
  root.add(body);

  const addCutawayShell = (
    name: string,
    geom: THREE.BufferGeometry,
    parent: THREE.Object3D,
    edgeSlot: 'cyanEdge' | 'amberEdge' = 'cyanEdge',
    thresholdDeg = 16
  ): THREE.Mesh => {
    const mesh = new THREE.Mesh(geom, mats.slots.actorShell);
    mesh.name = name;
    mesh.renderOrder = 2;
    const edgeGeo = new THREE.EdgesGeometry(geom, thresholdDeg);
    const lines = new THREE.LineSegments(edgeGeo, mats.slots[edgeSlot]);
    lines.name = `${name}_cad_edges`;
    mesh.add(lines);
    parent.add(mesh);
    return mesh;
  };

  const addCoreMech = (
    name: string,
    geom: THREE.BufferGeometry,
    slot: 'internalSteel' | 'internalBrass' | 'cyanGlow' | 'amberGlow',
    parent: THREE.Object3D
  ): THREE.Mesh => {
    const mesh = new THREE.Mesh(geom, mats.slots[slot]);
    mesh.name = name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };

  // --- CAD ORIGIN DATUM RETICLE AT Y = 0 ---
  const datumRing = new THREE.Mesh(
    new THREE.RingGeometry(0.32, 0.35, 32).rotateX(-Math.PI / 2),
    mats.slots.cyanGlow
  );
  datumRing.name = 'cad_origin_datum_ring';
  datumRing.position.y = 0.008;
  datumRing.userData.isContactShadow = true;
  root.add(datumRing);

  // --- PELVIS BEARING ASSEMBLY ---
  const hipPivot = new THREE.Group();
  hipPivot.position.y = 0.85;
  body.add(hipPivot);

  addCoreMech('pelvis_core_block', new THREE.CylinderGeometry(0.11, 0.09, 0.13, 12), 'internalSteel', hipPivot);
  const pelvisRing = addCoreMech('pelvis_bearing', new THREE.TorusGeometry(0.15, 0.018, 8, 24), 'internalBrass', hipPivot);
  pelvisRing.rotation.x = Math.PI / 2;

  // --- TORSO: TRANSLUCENT CUTAWAY SHELL + INTERNAL HYDRAULIC SPINE & CORE GYRO ---
  const torsoPivot = new THREE.Group();
  torsoPivot.position.y = 0.08;
  hipPivot.add(torsoPivot);

  // Outer translucent ergonomic ribcage hull with cyan EdgesGeometry
  const ribHull = addCutawayShell(
    'torso_cutaway_hull',
    new THREE.CylinderGeometry(0.22, 0.15, 0.48, 8, 2),
    torsoPivot,
    'cyanEdge',
    14
  );
  ribHull.position.y = 0.25;
  ribHull.scale.set(1.08, 1, 0.72);

  // Internal spine shaft + 4 machined vertebrae rings + spinning power gyro ring
  const spine = addCoreMech('internal_spine', new THREE.CylinderGeometry(0.032, 0.036, 0.5, 10), 'internalSteel', torsoPivot);
  spine.position.y = 0.25;

  for (let v = 0; v < 4; v++) {
    const disc = addCoreMech(`vertebra_ring_${v}`, new THREE.TorusGeometry(0.068, 0.012, 8, 16), 'internalSteel', torsoPivot);
    disc.rotation.x = Math.PI / 2;
    disc.position.y = 0.1 + v * 0.11;
  }

  const chestGyro = addCoreMech('chest_power_gyro', new THREE.TorusGeometry(0.082, 0.015, 8, 20), 'amberGlow', torsoPivot);
  chestGyro.position.set(0, 0.31, 0.04);

  // Translucent trench-coat CAD boundary wireframe skirt
  const skirtShell = addCutawayShell(
    'coat_envelope_shell',
    new THREE.CylinderGeometry(0.16, 0.25, 0.4, 8, 1, true),
    hipPivot,
    'amberEdge',
    18
  );
  skirtShell.position.y = -0.15;
  skirtShell.scale.set(1.06, 1, 0.76);

  // --- GIMBAL OPTICAL HEAD CAGE ---
  const headPivot = new THREE.Group();
  headPivot.position.y = 0.52;
  torsoPivot.add(headPivot);

  const neckPiston = addCoreMech('neck_piston', new THREE.CylinderGeometry(0.028, 0.036, 0.1, 10), 'internalSteel', headPivot);
  neckPiston.position.y = 0.04;

  // Translucent faceted cranium shell + meridian wireframe rings
  const headHull = addCutawayShell('head_cad_shell', new THREE.OctahedronGeometry(0.135, 1), headPivot, 'cyanEdge', 14);
  headHull.position.y = 0.2;
  headHull.scale.set(0.92, 1.12, 0.96);

  const headInnerCore = addCoreMech('head_sensor_core', new THREE.OctahedronGeometry(0.068, 0), 'internalSteel', headPivot);
  headInnerCore.position.y = 0.2;

  const equatorRing = addCoreMech('head_equator_ring', new THREE.TorusGeometry(0.142, 0.008, 6, 24), 'amberGlow', headPivot);
  equatorRing.rotation.x = Math.PI / 2;
  equatorRing.position.y = 0.2;

  // Glowing cyan optical CAD visor bar
  const visor = addCoreMech('head_optical_visor', new THREE.BoxGeometry(0.16, 0.032, 0.04), 'cyanGlow', headPivot);
  visor.position.set(0, 0.21, 0.115);

  // Archetype technical headgear overlay
  if (poseState.archetype === 'investigator') {
    const hatWire = addCutawayShell(
      'cad_fedora_envelope',
      new THREE.CylinderGeometry(0.12, 0.22, 0.12, 12),
      headPivot,
      'amberEdge',
      16
    );
    hatWire.position.y = 0.34;
  }

  // --- ARTICULATED HYDRAULIC PISTON ARMS WITH BRASS BEARING JOINTS ---
  const buildCadArm = (side: -1 | 1) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.255, 0.44, 0);
    torsoPivot.add(shoulder);

    const shBearing = addCoreMech(`sh_bearing_${side}`, new THREE.TorusGeometry(0.052, 0.015, 8, 16), 'internalBrass', shoulder);
    shBearing.rotation.y = Math.PI / 2;

    const uPiston = addCoreMech(`u_piston_${side}`, new THREE.CylinderGeometry(0.018, 0.018, 0.28, 8), 'internalSteel', shoulder);
    uPiston.position.y = -0.14;
    const uShell = addCutawayShell(`u_shell_${side}`, new THREE.CylinderGeometry(0.048, 0.042, 0.26, 6), shoulder, 'cyanEdge', 16);
    uShell.position.y = -0.14;

    const elbow = new THREE.Group();
    elbow.position.y = -0.28;
    shoulder.add(elbow);

    const elBearing = addCoreMech(`el_bearing_${side}`, new THREE.TorusGeometry(0.038, 0.012, 8, 16), 'internalBrass', elbow);
    elBearing.rotation.y = Math.PI / 2;

    const fPiston = addCoreMech(`f_piston_${side}`, new THREE.CylinderGeometry(0.015, 0.015, 0.26, 8), 'internalSteel', elbow);
    fPiston.position.y = -0.13;
    const fShell = addCutawayShell(`f_shell_${side}`, new THREE.CylinderGeometry(0.04, 0.032, 0.24, 6), elbow, 'cyanEdge', 16);
    fShell.position.y = -0.13;

    const handCore = addCoreMech(`hand_claw_${side}`, new THREE.OctahedronGeometry(0.036, 0), 'cyanGlow', elbow);
    handCore.position.y = -0.27;

    return { shoulder, elbow };
  };

  const leftArm = buildCadArm(-1);
  const rightArm = buildCadArm(1);

  if (poseState.prop && poseState.prop !== 'none') {
    const propHolder = new THREE.Group();
    propHolder.position.set(0, -0.3, 0.06);
    rightArm.elbow.add(propHolder);
    if (poseState.prop === 'lantern') {
      addCutawayShell('cad_lantern_wire', new THREE.OctahedronGeometry(0.11, 0), propHolder, 'amberEdge', 14);
      addCoreMech('cad_lantern_emitter', new THREE.SphereGeometry(0.045, 10, 8), 'amberGlow', propHolder);
    } else if (poseState.prop === 'umbrella') {
      const pole = addCoreMech('cad_umb_pole', new THREE.CylinderGeometry(0.012, 0.012, 0.92, 8), 'internalSteel', propHolder);
      pole.position.y = 0.36;
      const dome = addCutawayShell('cad_umb_dome', new THREE.ConeGeometry(0.42, 0.2, 8, 1, true), propHolder, 'cyanEdge', 12);
      dome.position.y = 0.84;
    } else {
      const box = addCutawayShell('cad_case_shell', new THREE.BoxGeometry(0.08, 0.24, 0.34), propHolder, 'amberEdge', 12);
      box.position.y = -0.1;
    }
  }

  // --- ARTICULATED TWIN-PISTON CAD LEGS & MECHANICAL FOOT SKIDS ---
  const buildCadLeg = (side: -1 | 1) => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.1, -0.04, 0);
    hipPivot.add(hip);

    const thPiston = addCoreMech(`th_piston_${side}`, new THREE.CylinderGeometry(0.022, 0.02, 0.4, 8), 'internalSteel', hip);
    thPiston.position.y = -0.2;
    const thShell = addCutawayShell(`th_shell_${side}`, new THREE.CylinderGeometry(0.064, 0.052, 0.38, 6), hip, 'cyanEdge', 16);
    thShell.position.y = -0.2;

    const knee = new THREE.Group();
    knee.position.y = -0.4;
    hip.add(knee);

    const knBearing = addCoreMech(`kn_bearing_${side}`, new THREE.TorusGeometry(0.046, 0.014, 8, 16), 'internalBrass', knee);
    knBearing.rotation.y = Math.PI / 2;

    const shPiston = addCoreMech(`sh_piston_${side}`, new THREE.CylinderGeometry(0.018, 0.016, 0.36, 8), 'internalSteel', knee);
    shPiston.position.y = -0.18;
    const shShell = addCutawayShell(`sh_shell_${side}`, new THREE.CylinderGeometry(0.048, 0.038, 0.34, 6), knee, 'cyanEdge', 16);
    shShell.position.y = -0.18;

    const footPlate = addCoreMech(`foot_skid_${side}`, new THREE.BoxGeometry(0.09, 0.045, 0.2), 'internalSteel', knee);
    footPlate.position.set(0, -0.38, 0.04);
    const footEdge = new THREE.LineSegments(new THREE.EdgesGeometry(footPlate.geometry, 20), mats.slots.cyanEdge);
    footPlate.add(footEdge);

    return { hip, knee };
  };

  const leftLeg = buildCadLeg(-1);
  const rightLeg = buildCadLeg(1);

  // Enforce strict 1.75m height & y = 0 grounding contract
  const heightM = normalizeCharacterHeightAndGround(body, STANDARD_CHARACTER_HEIGHT_M);

  const contactShadow = createStyleContactShadow('blueprint_cad', 0.4, 0.32, 0x020812);
  root.add(contactShadow);

  tagStyleOwnership(root, 'blueprint_cad', 'character');

  const updatePose = (pose: StyleCharacterPoseState): void => {
    const t = pose.timeSec;
    const isWalk = pose.motion === 'walk';
    const isSprint = pose.motion === 'sprint';
    const freq = isSprint ? 7.6 : isWalk ? 4.8 : 1.5;
    const amp = isSprint ? 0.58 : isWalk ? 0.36 : 0.0;

    const swing = Math.sin(t * freq) * amp;
    leftLeg.hip.rotation.x = swing;
    rightLeg.hip.rotation.x = -swing;
    leftLeg.knee.rotation.x = Math.max(0, -swing * 0.72);
    rightLeg.knee.rotation.x = Math.max(0, swing * 0.72);

    leftArm.shoulder.rotation.x = -swing * 0.75;
    rightArm.shoulder.rotation.x = pose.motion === 'raise_prop' ? -0.95 : swing * 0.75;
    leftArm.elbow.rotation.x = -0.22;
    rightArm.elbow.rotation.x = pose.motion === 'raise_prop' ? -0.42 : -0.22;

    // Spin internal chest gyro + datum ring slowly for live CAD schematic feel
    chestGyro.rotation.z = t * 1.8;
    chestGyro.rotation.x = Math.sin(t * 1.1) * 0.35;
    datumRing.rotation.y = t * 0.4;
    headPivot.rotation.y =
      pose.motion === 'turn_watch'
        ? Math.sin(t * 1.4) * 0.4
        : Math.sin(t * 0.85) * 0.08;
  };

  updatePose(poseState);

  return {
    styleId: 'blueprint_cad',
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
