import * as THREE from 'three';
import type { LigneClaireLookDevConfig } from '../ligneClaireCelShader';
import { createChapterPainterlyAoPack } from '../painterlyAoMaps';
import {
  buildAmphoraGeometry,
  buildArchedBayGeometry,
  buildClassicalColumnGeometry,
  createBuilderCtx,
  seatGeometryAtMinY,
  type BuiltChapterSet3D,
} from './shared';

// ============================================================================
// CHAPTER 3 — BAGHDAD OBSERVATORY (Pointed Horseshoe Arches + Brass Astrolabe)
// ============================================================================
export function buildBaghdadObservatorySet(
  config: LigneClaireLookDevConfig,
  seed = 83003
): BuiltChapterSet3D {
  const sunDirection = new THREE.Vector3(-0.76, 0.52, -0.39).normalize();
  const textures = createChapterPainterlyAoPack('baghdad_observatory', seed);
  const ctx = createBuilderCtx(config, sunDirection);

  const root = new THREE.Group();
  root.name = 'chapter_baghdad_observatory';

  const matSandstone = ctx.makeMat(0xe5c291, {
    gouacheMap: textures.wallAoMap,
    uvScale: [1, 1],
    rimBoost: 0.48,
  });
  const matZelligeFloor = ctx.makeMat(0xd6d2c8, {
    gouacheMap: textures.floorAoMap,
    uvScale: [3.8, 3.8],
    rimBoost: 0.28,
  });
  const matStuccoFrieze = ctx.makeMat(0xc97446, {
    gouacheMap: textures.accentAoMap,
    uvScale: [1.5, 1.0],
    rimBoost: 0.72,
  });
  const matLapis = ctx.makeMat(0x28678a, { rimBoost: 0.8 });
  const matBrass = ctx.makeMat(0xf4c254, {
    gouacheMap: textures.metallicWashMap,
    rimBoost: 2.05,
    emissiveColor: 0x6b3f0c,
    emissiveIntensity: 0.28,
  });
  const matCedar = ctx.makeMat(0x74462c, { rimBoost: 0.55 });
  const matParchment = ctx.makeMat(0xf6e6c4, { rimBoost: 0.75 });

  // 1) Octagonal Star-Tiled Lapis & Sandstone Observatory Terrace (top strictly at y = 0.0)
  const terraceGeo = new THREE.CylinderGeometry(7.6, 7.9, 0.3, 8);
  terraceGeo.rotateY(Math.PI / 8);
  terraceGeo.translate(0, -0.15, 0);
  const terrace = ctx.addMesh(
    'baghdad_zellige_terrace',
    terraceGeo,
    matZelligeFloor,
    root,
    false,
    true
  );
  ctx.registerGrounded('baghdad_zellige_terrace_base', terrace, -0.3);

  // 2) Pointed Islamic Horseshoe Arch Arcade wrapping North & West Perimeters
  const pointedBayGeo = buildArchedBayGeometry(3.0, 4.65, 0.58, 2.05, 2.2, true);
  const colGeo = buildClassicalColumnGeometry(0.16, 4.35);
  ctx.geometries.push(pointedBayGeo, colGeo);

  for (let i = 0; i < 3; i++) {
    const bx = -3.0 + i * 3.0;
    const bay = new THREE.Mesh(pointedBayGeo, matSandstone);
    bay.name = `baghdad_pointed_arch_north_${i}`;
    bay.position.set(bx, 0, -4.3);
    bay.castShadow = true;
    bay.receiveShadow = true;
    root.add(bay);
    ctx.registerGrounded(bay.name, bay, 0);

    const col = new THREE.Mesh(colGeo, matStuccoFrieze);
    col.name = `baghdad_north_column_${i}`;
    col.position.set(bx - 1.48, 0, -3.95);
    col.castShadow = true;
    col.receiveShadow = true;
    root.add(col);
    ctx.registerGrounded(col.name, col, 0);
  }
  const endNorthCol = new THREE.Mesh(colGeo, matStuccoFrieze);
  endNorthCol.name = 'baghdad_north_column_end';
  endNorthCol.position.set(4.48, 0, -3.95);
  endNorthCol.castShadow = true;
  endNorthCol.receiveShadow = true;
  root.add(endNorthCol);
  ctx.registerGrounded(endNorthCol.name, endNorthCol, 0);

  const northFrieze = ctx.addMesh(
    'baghdad_north_glazed_frieze',
    seatGeometryAtMinY(new THREE.BoxGeometry(9.3, 0.42, 0.72), 0),
    matStuccoFrieze,
    root
  );
  northFrieze.position.set(0, 4.65, -4.28);
  ctx.registerGrounded('baghdad_north_glazed_frieze', northFrieze, 4.65);

  for (let m = 0; m < 7; m++) {
    const merlon = ctx.addMesh(
      `baghdad_north_merlon_${m}`,
      seatGeometryAtMinY(new THREE.CylinderGeometry(0.12, 0.34, 0.42, 4), 0),
      matLapis,
      root
    );
    merlon.rotation.y = Math.PI / 4;
    merlon.position.set(-3.9 + m * 1.3, 5.07, -4.28);
    ctx.registerGrounded(merlon.name, merlon, 5.07);
  }

  for (let i = 0; i < 2; i++) {
    const bz = -2.45 + i * 3.0;
    const bay = new THREE.Mesh(pointedBayGeo, matSandstone);
    bay.name = `baghdad_pointed_arch_west_${i}`;
    bay.rotation.y = Math.PI / 2;
    bay.position.set(-4.55, 0, bz);
    bay.castShadow = true;
    bay.receiveShadow = true;
    root.add(bay);
    ctx.registerGrounded(bay.name, bay, 0);

    const col = new THREE.Mesh(colGeo, matStuccoFrieze);
    col.name = `baghdad_west_column_${i}`;
    col.position.set(-4.2, 0, bz + 1.48);
    col.castShadow = true;
    col.receiveShadow = true;
    root.add(col);
    ctx.registerGrounded(col.name, col, 0);
  }

  const westFrieze = ctx.addMesh(
    'baghdad_west_glazed_frieze',
    seatGeometryAtMinY(new THREE.BoxGeometry(0.72, 0.42, 6.2), 0),
    matStuccoFrieze,
    root
  );
  westFrieze.position.set(-4.53, 4.65, -0.95);
  ctx.registerGrounded('baghdad_west_glazed_frieze', westFrieze, 4.65);

  // 3) Hero Centerpiece: Monumental Baghdad Sighting Brass Astrolabe & Armillary Sphere (y = 0)
  const astrolabe = new THREE.Group();
  astrolabe.name = 'baghdad_monumental_astrolabe';
  astrolabe.position.set(-0.35, 0, -0.55);
  root.add(astrolabe);

  const plinthStep1 = ctx.addMesh(
    'astrolabe_plinth_tier1',
    seatGeometryAtMinY(new THREE.CylinderGeometry(1.16, 1.24, 0.24, 8), 0),
    matSandstone,
    astrolabe
  );
  plinthStep1.position.set(0, 0, 0);

  const plinthStep2 = ctx.addMesh(
    'astrolabe_plinth_tier2',
    seatGeometryAtMinY(new THREE.CylinderGeometry(0.84, 0.92, 0.34, 8), 0),
    matLapis,
    astrolabe
  );
  plinthStep2.position.set(0, 0.24, 0);

  const plinthPedestal = ctx.addMesh(
    'astrolabe_plinth_tier3',
    seatGeometryAtMinY(new THREE.CylinderGeometry(0.46, 0.6, 0.62, 8), 0),
    matSandstone,
    astrolabe
  );
  plinthPedestal.position.set(0, 0.58, 0);

  const yokeStem = ctx.addMesh(
    'astrolabe_brass_stem',
    seatGeometryAtMinY(new THREE.CylinderGeometry(0.09, 0.14, 0.38, 12), 0),
    matBrass,
    astrolabe
  );
  yokeStem.position.set(0, 1.2, 0);

  const centerY = 2.52;
  const meridianRing = ctx.addMesh(
    'astrolabe_meridian_ring',
    new THREE.TorusGeometry(1.06, 0.068, 12, 36),
    matBrass,
    astrolabe
  );
  meridianRing.position.set(0, centerY, 0);
  meridianRing.rotation.y = 0.35;

  const equatorialRing = ctx.addMesh(
    'astrolabe_equatorial_ring',
    new THREE.TorusGeometry(0.92, 0.052, 10, 32),
    matBrass,
    astrolabe
  );
  equatorialRing.position.set(0, centerY, 0);
  equatorialRing.rotation.set(Math.PI * 0.32, 0.55, 0.24);

  const zodiacRete = ctx.addMesh(
    'astrolabe_zodiac_rete',
    new THREE.TorusGeometry(0.68, 0.04, 10, 28),
    matBrass,
    astrolabe
  );
  zodiacRete.position.set(0, centerY, 0);
  zodiacRete.rotation.set(-0.48, -0.35, 0.6);

  const alidadeBar = ctx.addMesh(
    'astrolabe_alidade_bar',
    new THREE.BoxGeometry(2.26, 0.065, 0.05),
    matBrass,
    astrolabe
  );
  alidadeBar.position.set(0, centerY, 0);
  alidadeBar.rotation.set(0, 0.35, 0.42);

  const polarOrb = ctx.addMesh(
    'astrolabe_polar_core',
    new THREE.IcosahedronGeometry(0.14, 2),
    matBrass,
    astrolabe
  );
  polarOrb.position.set(0, centerY, 0);
  ctx.registerGrounded('baghdad_monumental_astrolabe', astrolabe, 0);

  // 4) Grounded Astronomer's Cedarwood Lectern with Open Star Chart
  const lectern = new THREE.Group();
  lectern.name = 'baghdad_astronomer_lectern';
  lectern.position.set(2.05, 0, -1.45);
  lectern.rotation.y = -0.58;
  root.add(lectern);

  const lBase = ctx.addMesh(
    'baghdad_lectern_base',
    seatGeometryAtMinY(new THREE.BoxGeometry(0.86, 0.14, 0.68), 0),
    matCedar,
    lectern
  );
  lBase.position.set(0, 0, 0);
  const lColumn = ctx.addMesh(
    'baghdad_lectern_column',
    seatGeometryAtMinY(new THREE.CylinderGeometry(0.11, 0.16, 0.94, 8), 0),
    matCedar,
    lectern
  );
  lColumn.position.set(0, 0.14, 0);
  const lDesk = ctx.addMesh(
    'baghdad_lectern_sloped_desk',
    new THREE.BoxGeometry(0.92, 0.07, 0.64),
    matCedar,
    lectern
  );
  lDesk.position.set(0, 1.12, 0);
  lDesk.rotation.x = 0.32;
  const starChart = ctx.addMesh(
    'baghdad_star_chart_folio',
    new THREE.BoxGeometry(0.76, 0.025, 0.48),
    matParchment,
    lectern
  );
  starChart.position.set(0, 1.17, 0.01);
  starChart.rotation.x = 0.32;
  ctx.registerGrounded('baghdad_astronomer_lectern', lectern, 0);

  const ewer = ctx.addMesh(
    'baghdad_glazed_ewer',
    buildAmphoraGeometry(1.08),
    matLapis,
    root
  );
  ewer.position.set(-2.65, 0, 1.05);
  ctx.registerGrounded('baghdad_glazed_ewer', ewer, 0);

  return {
    id: 'baghdad_observatory',
    label: 'Baghdad Observatory',
    shortLabel: 'Baghdad Obs',
    subtitle: 'Pointed Horseshoe Arches · Star-Tiled Terrace · Brass Astrolabe',
    bpyScriptPath: 'blender_sets/build_baghdad_observatory.py',
    root,
    celMaterials: ctx.celMaterials,
    geometries: ctx.geometries,
    textures,
    sunDirection,
    godRayOrigin: new THREE.Vector3(-4.1, 3.7, -1.4),
    puppetAnchor: [1.45, 0, 0.65],
    puppetYaw: -0.42,
    backgroundHex: 0x162238,
    themePatch: {
      keyColor: '#ffbe63',
      shadowTint: '#1c3258',
      shadowStrength: 0.74,
    },
    orbitConfig: {
      target: [-0.25, 2.0, -0.8],
      radius: 8.2,
      radiusSwing: 0.7,
      height: 2.95,
      heightSwing: 0.5,
      azStartDeg: 14,
      azEndDeg: 68,
      fov: 42,
    },
    stillPresets: [
      {
        id: 'wide',
        label: '1: Terrace Wide',
        pos: [5.2, 3.05, 5.8],
        target: [-0.35, 1.9, -0.8],
        fov: 42,
        focusNote: 'Establishing shot of Baghdad pointed horseshoe arcade, zellige terrace & astrolabe.',
      },
      {
        id: 'landmark',
        label: '2: Astrolabe Zoom',
        pos: [2.15, 2.65, 2.35],
        target: [-0.35, 2.15, -0.55],
        fov: 32,
        focusNote: 'Hero close-up inspecting graduated brass rings, alidade & golden rim bloom.',
      },
      {
        id: 'sightline',
        label: '3: Pointed Arches',
        pos: [3.4, 1.65, -2.0],
        target: [-3.9, 2.1, -3.65],
        fov: 38,
        focusNote: 'Low arcade sightline verifying crisp pointed horseshoe arches & Sobel ink lines.',
      },
      {
        id: 'detail',
        label: '4: Plinth & Lectern',
        pos: [3.2, 1.15, 1.3],
        target: [0.85, 0.65, -0.95],
        fov: 33,
        focusNote: 'Zoomed grounding still verifying zero floating astrolabe plinth & cedar lectern.',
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
