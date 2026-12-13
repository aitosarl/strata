import * as THREE from 'three';
import type { LigneClaireLookDevConfig } from '../ligneClaireCelShader';
import { createChapterPainterlyAoPack } from '../painterlyAoMaps';
import {
  buildAmphoraGeometry,
  buildArchedBayGeometry,
  buildClassicalColumnGeometry,
  buildObeliskShaftGeometry,
  buildPyramidionGeometry,
  createBuilderCtx,
  seatGeometryAtMinY,
  type BuiltChapterSet3D,
} from './shared';

// ============================================================================
// CHAPTER 1 — ROME 1582 PIAZZA (Arched Travertine Loggia + Obelisk + Market)
// ============================================================================
export function buildRome1582PiazzaSet(
  config: LigneClaireLookDevConfig,
  seed = 158201
): BuiltChapterSet3D {
  const sunDirection = new THREE.Vector3(-0.74, 0.56, 0.37).normalize();
  const textures = createChapterPainterlyAoPack('rome_1582_piazza', seed);
  const ctx = createBuilderCtx(config, sunDirection);

  const root = new THREE.Group();
  root.name = 'chapter_rome_1582_piazza';

  const matTravertine = ctx.makeMat(0xebd8be, {
    gouacheMap: textures.wallAoMap,
    uvScale: [1, 1],
    rimBoost: 0.45,
  });
  const matStoneTrim = ctx.makeMat(0xd6c0a2, {
    gouacheMap: textures.wallAoMap,
    uvScale: [1.2, 1.2],
    rimBoost: 0.55,
  });
  const matCobble = ctx.makeMat(0xd5b79c, {
    gouacheMap: textures.floorAoMap,
    uvScale: [3.6, 3.6],
    rimBoost: 0.25,
  });
  const matTerracotta = ctx.makeMat(0xc86442, {
    gouacheMap: textures.accentAoMap,
    uvScale: [1.2, 1.2],
    rimBoost: 0.78,
  });
  const matObeliskGranite = ctx.makeMat(0x9b5a46, {
    gouacheMap: textures.accentAoMap,
    uvScale: [1.0, 2.2],
    rimBoost: 0.85,
  });
  const matGoldApex = ctx.makeMat(0xf5c352, {
    gouacheMap: textures.metallicWashMap,
    rimBoost: 2.0,
    emissiveColor: 0x6b3e0d,
    emissiveIntensity: 0.32,
  });
  const matTimber = ctx.makeMat(0x7c4e32, { rimBoost: 0.5 });
  const matCanopy = ctx.makeMat(0xb54434, { rimBoost: 0.65, side: THREE.DoubleSide });
  const matWater = ctx.makeMat(0x4b879e, {
    rimBoost: 1.25,
    emissiveColor: 0x1a4658,
    emissiveIntensity: 0.25,
  });

  // 1) Cobblestone Piazza Pavement (top strictly at y = 0.0)
  const floorGeo = new THREE.CylinderGeometry(8.8, 9.0, 0.32, 32);
  floorGeo.translate(0, -0.16, 0);
  const floor = ctx.addMesh('rome_piazza_cobblestones', floorGeo, matCobble, root, false, true);
  ctx.registerGrounded('rome_piazza_cobblestones_base', floor, -0.32);

  // Subtle recessed radial curb ring around the central obelisk plaza
  const curbGeo = seatGeometryAtMinY(new THREE.RingGeometry(1.72, 2.02, 24), 0);
  curbGeo.rotateX(-Math.PI / 2);
  const curb = ctx.addMesh('rome_obelisk_plaza_ring', curbGeo, matStoneTrim, root, false, true);
  curb.position.set(0, 0.012, -0.4);
  matStoneTrim.polygonOffset = true;
  matStoneTrim.polygonOffsetFactor = -1;

  // 2) North Renaissance Arched Loggia (3 continuous walk-through round arches)
  const bayGeo = buildArchedBayGeometry(3.0, 4.5, 0.56, 2.05, 2.35, false);
  ctx.geometries.push(bayGeo);
  const colGeo = buildClassicalColumnGeometry(0.18, 4.15);
  ctx.geometries.push(colGeo);

  for (let i = 0; i < 3; i++) {
    const bx = -3.0 + i * 3.0;
    const bay = new THREE.Mesh(bayGeo, matTravertine);
    bay.name = `rome_north_loggia_bay_${i}`;
    bay.position.set(bx, 0, -4.25);
    bay.castShadow = true;
    bay.receiveShadow = true;
    root.add(bay);
    ctx.registerGrounded(bay.name, bay, 0);

    const col = new THREE.Mesh(colGeo, matStoneTrim);
    col.name = `rome_north_column_${i}`;
    col.position.set(bx - 1.48, 0, -3.88);
    col.castShadow = true;
    col.receiveShadow = true;
    root.add(col);
    ctx.registerGrounded(col.name, col, 0);
  }
  const endCol = new THREE.Mesh(colGeo, matStoneTrim);
  endCol.name = 'rome_north_column_end';
  endCol.position.set(4.48, 0, -3.88);
  endCol.castShadow = true;
  endCol.receiveShadow = true;
  root.add(endCol);
  ctx.registerGrounded(endCol.name, endCol, 0);

  // Molded cornice & terracotta roof pediment along North Loggia
  const northCornice = ctx.addMesh(
    'rome_north_entablature',
    seatGeometryAtMinY(new THREE.BoxGeometry(9.45, 0.34, 0.94), 0),
    matStoneTrim,
    root
  );
  northCornice.position.set(0, 4.48, -4.16);
  ctx.registerGrounded('rome_north_entablature', northCornice, 4.48);

  const northRoofShape = new THREE.Shape();
  northRoofShape.moveTo(-0.56, 0);
  northRoofShape.lineTo(0.56, 0);
  northRoofShape.lineTo(0.0, 0.72);
  northRoofShape.closePath();
  const northRoofGeo = new THREE.ExtrudeGeometry(northRoofShape, {
    depth: 9.4,
    bevelEnabled: false,
  });
  northRoofGeo.rotateY(Math.PI / 2);
  northRoofGeo.translate(-4.7, 0, 0);
  seatGeometryAtMinY(northRoofGeo, 0);
  const northRoof = ctx.addMesh('rome_north_terracotta_roof', northRoofGeo, matTerracotta, root);
  northRoof.position.set(0, 4.82, -4.16);
  ctx.registerGrounded('rome_north_terracotta_roof', northRoof, 4.82);

  // 3) West Flanking Arcade (2 arches at x = -4.55)
  for (let i = 0; i < 2; i++) {
    const bz = -2.45 + i * 3.0;
    const bay = new THREE.Mesh(bayGeo, matTravertine);
    bay.name = `rome_west_arcade_bay_${i}`;
    bay.rotation.y = Math.PI / 2;
    bay.position.set(-4.55, 0, bz);
    bay.castShadow = true;
    bay.receiveShadow = true;
    root.add(bay);
    ctx.registerGrounded(bay.name, bay, 0);

    const col = new THREE.Mesh(colGeo, matStoneTrim);
    col.name = `rome_west_column_${i}`;
    col.position.set(-4.18, 0, bz + 1.48);
    col.castShadow = true;
    col.receiveShadow = true;
    root.add(col);
    ctx.registerGrounded(col.name, col, 0);
  }
  const westCornice = ctx.addMesh(
    'rome_west_entablature',
    seatGeometryAtMinY(new THREE.BoxGeometry(0.94, 0.34, 6.4), 0),
    matStoneTrim,
    root
  );
  westCornice.position.set(-4.46, 4.48, -0.95);
  ctx.registerGrounded('rome_west_entablature', westCornice, 4.48);

  // 4) Hero Centerpiece: Monumental Roman Egyptian Obelisk on 3-Tier Stepped Pedestal
  const obeliskGroup = new THREE.Group();
  obeliskGroup.name = 'rome_hero_obelisk_assembly';
  obeliskGroup.position.set(-0.15, 0, -0.45);
  root.add(obeliskGroup);

  const step1 = ctx.addMesh(
    'obelisk_step_1',
    seatGeometryAtMinY(new THREE.BoxGeometry(2.15, 0.24, 2.15), 0),
    matStoneTrim,
    obeliskGroup
  );
  step1.position.set(0, 0, 0);
  const step2 = ctx.addMesh(
    'obelisk_step_2',
    seatGeometryAtMinY(new THREE.BoxGeometry(1.62, 0.28, 1.62), 0),
    matStoneTrim,
    obeliskGroup
  );
  step2.position.set(0, 0.24, 0);
  const plinth = ctx.addMesh(
    'obelisk_plinth_die',
    seatGeometryAtMinY(new THREE.BoxGeometry(1.12, 0.92, 1.12), 0),
    matTravertine,
    obeliskGroup
  );
  plinth.position.set(0, 0.52, 0);
  const plinthCap = ctx.addMesh(
    'obelisk_plinth_cap',
    seatGeometryAtMinY(new THREE.BoxGeometry(1.26, 0.14, 1.26), 0),
    matStoneTrim,
    obeliskGroup
  );
  plinthCap.position.set(0, 1.44, 0);

  const shaft = ctx.addMesh(
    'obelisk_granite_shaft',
    buildObeliskShaftGeometry(0.36, 0.21, 3.65),
    matObeliskGranite,
    obeliskGroup
  );
  shaft.position.set(0, 1.58, 0);

  const apex = ctx.addMesh(
    'obelisk_gilded_pyramidion',
    buildPyramidionGeometry(0.21, 0.52),
    matGoldApex,
    obeliskGroup
  );
  apex.position.set(0, 5.23, 0);
  ctx.registerGrounded('rome_hero_obelisk_assembly', obeliskGroup, 0);

  // 5) Grounded Renaissance Market Stall with Pitched Awning + Terracotta Amphorae
  const stall = new THREE.Group();
  stall.name = 'rome_market_stall';
  stall.position.set(2.45, 0, -1.65);
  stall.rotation.y = -0.34;
  root.add(stall);

  const counterBase = ctx.addMesh(
    'stall_counter_body',
    seatGeometryAtMinY(new THREE.BoxGeometry(1.88, 0.88, 0.86), 0),
    matTimber,
    stall
  );
  counterBase.position.set(0, 0, 0);
  const counterTop = ctx.addMesh(
    'stall_counter_slab',
    seatGeometryAtMinY(new THREE.BoxGeometry(2.04, 0.08, 0.98), 0),
    matStoneTrim,
    stall
  );
  counterTop.position.set(0, 0.88, 0);

  for (const [px, pz, h] of [
    [-0.92, -0.4, 2.38],
    [0.92, -0.4, 2.38],
    [-0.92, 0.4, 2.06],
    [0.92, 0.4, 2.06],
  ]) {
    const post = ctx.addMesh(
      `stall_post_${px}_${pz}`,
      seatGeometryAtMinY(new THREE.CylinderGeometry(0.045, 0.05, h, 8), 0),
      matTimber,
      stall
    );
    post.position.set(px, 0, pz);
  }
  const awningGeo = new THREE.BoxGeometry(2.22, 0.05, 1.24);
  const awning = ctx.addMesh('stall_fabric_awning', awningGeo, matCanopy, stall);
  awning.position.set(0, 2.24, 0.02);
  awning.rotation.x = 0.34;
  ctx.registerGrounded('rome_market_stall', stall, 0);

  const amphoraGeo = buildAmphoraGeometry(0.82);
  ctx.geometries.push(amphoraGeo);
  const jar1 = new THREE.Mesh(amphoraGeo, matTerracotta);
  jar1.name = 'stall_counter_amphora_a';
  jar1.position.set(-0.55, 0.96, 0.05);
  jar1.castShadow = true;
  jar1.receiveShadow = true;
  stall.add(jar1);
  ctx.registerGrounded('stall_counter_amphora_a', jar1, 0.96);

  const jar2 = new THREE.Mesh(amphoraGeo, matTerracotta);
  jar2.name = 'stall_ground_amphora_b';
  jar2.scale.setScalar(1.22);
  jar2.position.set(1.42, 0, -0.78);
  jar2.castShadow = true;
  jar2.receiveShadow = true;
  root.add(jar2);
  ctx.registerGrounded('stall_ground_amphora_b', jar2, 0);

  // 6) Octagonal Stone Piazza Fountain Basin (grounded cleanly at y = 0)
  const fountain = new THREE.Group();
  fountain.name = 'rome_stone_fountain';
  fountain.position.set(-2.55, 0, 1.25);
  root.add(fountain);
  const basinWall = ctx.addMesh(
    'fountain_outer_basin',
    seatGeometryAtMinY(new THREE.CylinderGeometry(0.95, 1.05, 0.62, 8), 0),
    matStoneTrim,
    fountain
  );
  basinWall.position.set(0, 0, 0);
  const waterDisc = ctx.addMesh(
    'fountain_water_surface',
    seatGeometryAtMinY(new THREE.CylinderGeometry(0.8, 0.8, 0.06, 8), 0),
    matWater,
    fountain,
    false,
    true
  );
  waterDisc.position.set(0, 0.58, 0);
  const fountainSpire = ctx.addMesh(
    'fountain_center_urn',
    buildAmphoraGeometry(1.1),
    matTravertine,
    fountain
  );
  fountainSpire.position.set(0, 0.58, 0);
  ctx.registerGrounded('rome_stone_fountain', fountain, 0);

  return {
    id: 'rome_1582_piazza',
    label: 'Rome 1582 Piazza',
    shortLabel: 'Rome 1582',
    subtitle: 'Travertine Loggia · Tapered Obelisk · Grounded Market Stall',
    bpyScriptPath: 'blender_sets/build_rome_1582_piazza.py',
    root,
    celMaterials: ctx.celMaterials,
    geometries: ctx.geometries,
    textures,
    sunDirection,
    godRayOrigin: new THREE.Vector3(-4.2, 3.6, -1.2),
    puppetAnchor: [1.15, 0, 0.85],
    puppetYaw: -0.35,
    backgroundHex: 0x222c44,
    themePatch: {
      keyColor: '#ffb566',
      shadowTint: '#263455',
      shadowStrength: 0.7,
    },
    orbitConfig: {
      target: [-0.2, 1.9, -0.8],
      radius: 8.6,
      radiusSwing: 0.7,
      height: 3.1,
      heightSwing: 0.55,
      azStartDeg: 18,
      azEndDeg: 68,
      fov: 42,
    },
    stillPresets: [
      {
        id: 'wide',
        label: '1: Wide Piazza',
        pos: [5.4, 3.15, 6.2],
        target: [-0.4, 1.95, -0.9],
        fov: 42,
        focusNote: 'Establishing sightline framing loggia arcade, obelisk, stall & puppet.',
      },
      {
        id: 'landmark',
        label: '2: Obelisk Zoom',
        pos: [2.85, 2.85, 3.05],
        target: [-0.15, 2.65, -0.45],
        fov: 34,
        focusNote: 'Zoomed landmark check on 3-tier plinth seams & gilded pyramidion Sobel edges.',
      },
      {
        id: 'sightline',
        label: '3: Arcade Sightline',
        pos: [3.65, 1.55, -2.1],
        target: [-3.8, 1.85, -3.6],
        fov: 38,
        focusNote: 'Low sightline through fluted columns and punched Roman round arches.',
      },
      {
        id: 'detail',
        label: '4: Stall Grounding',
        pos: [3.95, 1.25, 1.45],
        target: [2.1, 0.75, -1.25],
        fov: 32,
        focusNote: 'Close-up grounding inspection verifying zero floating stall posts & amphorae.',
      },
    ],
    groundingRecords: ctx.groundingRecords,
    dispose() {
      textures.dispose();
      for (const g of ctx.geometries) g.dispose();
      for (const m of ctx.celMaterials) m.dispose();
    },
  };
}
