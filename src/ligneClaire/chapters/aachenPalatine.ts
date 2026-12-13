import * as THREE from 'three';
import type { LigneClaireLookDevConfig } from '../ligneClaireCelShader';
import { createChapterPainterlyAoPack } from '../painterlyAoMaps';
import {
  buildArchedBayGeometry,
  buildClassicalColumnGeometry,
  createBuilderCtx,
  seatGeometryAtMinY,
  type BuiltChapterSet3D,
} from './shared';

// ============================================================================
// CHAPTER 2 — AACHEN PALATINE CUTAWAY (Octagonal Arcade + Ribbed Dome + Throne)
// ============================================================================
export function buildAachenCutawaySet(
  config: LigneClaireLookDevConfig,
  seed = 80002
): BuiltChapterSet3D {
  const sunDirection = new THREE.Vector3(-0.66, 0.68, -0.32).normalize();
  const textures = createChapterPainterlyAoPack('aachen_cutaway', seed);
  const ctx = createBuilderCtx(config, sunDirection);

  const root = new THREE.Group();
  root.name = 'chapter_aachen_cutaway';

  const matAshlar = ctx.makeMat(0xd4d4dc, {
    gouacheMap: textures.wallAoMap,
    uvScale: [1, 1],
    rimBoost: 0.45,
  });
  const matBandedStone = ctx.makeMat(0xd8d6d2, {
    gouacheMap: textures.accentAoMap,
    uvScale: [1, 1.15],
    rimBoost: 0.55,
  });
  const matSanctuaryFloor = ctx.makeMat(0xc8ccd6, {
    gouacheMap: textures.floorAoMap,
    uvScale: [3.4, 3.4],
    rimBoost: 0.3,
  });
  const matMarbleShaft = ctx.makeMat(0x88645a, { rimBoost: 0.75 });
  const matGoldMosaic = ctx.makeMat(0xefc058, {
    gouacheMap: textures.metallicWashMap,
    rimBoost: 1.75,
    emissiveColor: 0x5c3c0e,
    emissiveIntensity: 0.24,
  });
  const matClerestoryGlow = ctx.makeMat(0xfff1c4, {
    emissiveColor: 0xffd584,
    emissiveIntensity: 1.45,
    rimBoost: 0,
    side: THREE.DoubleSide,
  });

  // 1) Octagonal Carolingian Sanctuary Floor (top strictly at y = 0.0)
  const floorGeo = new THREE.CylinderGeometry(6.6, 6.8, 0.3, 8);
  floorGeo.rotateY(Math.PI / 8);
  floorGeo.translate(0, -0.15, 0);
  const floor = ctx.addMesh('aachen_octagonal_floor', floorGeo, matSanctuaryFloor, root, false, true);
  ctx.registerGrounded('aachen_octagonal_floor_base', floor, -0.3);

  // 2) 5 Closed Octagonal Arcade Sides (3 front sides cut away toward +X/+Z for clean camera sightlines)
  const octRadius = 4.35;
  const sideWidth = 2 * octRadius * Math.tan(Math.PI / 8);
  const lowerBayGeo = buildArchedBayGeometry(sideWidth, 3.45, 0.54, 2.2, 1.75, false);
  const upperBayGeo = buildArchedBayGeometry(sideWidth, 2.85, 0.46, 2.15, 1.35, false);
  const shaftGeo = buildClassicalColumnGeometry(0.11, 2.25);
  const pierGeo = buildClassicalColumnGeometry(0.24, 3.45);
  ctx.geometries.push(lowerBayGeo, upperBayGeo, shaftGeo, pierGeo);

  const closedSideAngles = [
    Math.PI * 0.5,
    Math.PI * 0.75,
    Math.PI,
    Math.PI * 1.25,
    Math.PI * 1.5,
  ];
  for (let i = 0; i < closedSideAngles.length; i++) {
    const theta = closedSideAngles[i];
    const cx = Math.sin(theta) * octRadius;
    const cz = Math.cos(theta) * octRadius;

    const lowerBay = new THREE.Mesh(lowerBayGeo, matBandedStone);
    lowerBay.name = `aachen_lower_arch_${i}`;
    lowerBay.position.set(cx, 0, cz);
    lowerBay.rotation.y = theta + Math.PI;
    lowerBay.castShadow = true;
    lowerBay.receiveShadow = true;
    root.add(lowerBay);
    ctx.registerGrounded(lowerBay.name, lowerBay, 0);

    const upperBay = new THREE.Mesh(upperBayGeo, matAshlar);
    upperBay.name = `aachen_upper_tribune_${i}`;
    upperBay.position.set(cx, 3.45, cz);
    upperBay.rotation.y = theta + Math.PI;
    upperBay.castShadow = true;
    upperBay.receiveShadow = true;
    root.add(upperBay);
    ctx.registerGrounded(upperBay.name, upperBay, 3.45);

    for (const offset of [-0.46, 0.46]) {
      const col = new THREE.Mesh(shaftGeo, matMarbleShaft);
      col.name = `aachen_tribune_shaft_${i}_${offset > 0 ? 'r' : 'l'}`;
      const tx = Math.cos(theta) * offset;
      const tz = -Math.sin(theta) * offset;
      col.position.set(cx + tx, 3.45, cz + tz);
      col.castShadow = true;
      col.receiveShadow = true;
      root.add(col);
      ctx.registerGrounded(col.name, col, 3.45);
    }

    const cornerAngle = theta - Math.PI / 8;
    const cornerR = octRadius / Math.cos(Math.PI / 8);
    const pier = new THREE.Mesh(pierGeo, matAshlar);
    pier.name = `aachen_corner_pier_${i}`;
    pier.position.set(Math.sin(cornerAngle) * cornerR, 0, Math.cos(cornerAngle) * cornerR);
    pier.castShadow = true;
    pier.receiveShadow = true;
    root.add(pier);
    ctx.registerGrounded(pier.name, pier, 0);
  }

  const finalCornerAngle = Math.PI * 1.625;
  const finalCornerR = octRadius / Math.cos(Math.PI / 8);
  const finalPier = new THREE.Mesh(pierGeo, matAshlar);
  finalPier.name = 'aachen_corner_pier_end';
  finalPier.position.set(
    Math.sin(finalCornerAngle) * finalCornerR,
    0,
    Math.cos(finalCornerAngle) * finalCornerR
  );
  finalPier.castShadow = true;
  finalPier.receiveShadow = true;
  root.add(finalPier);
  ctx.registerGrounded('aachen_corner_pier_end', finalPier, 0);

  // 3) Octagonal Ribbed Dome
  const domePts: THREE.Vector2[] = [];
  const domeBaseR = octRadius / Math.cos(Math.PI / 8);
  const domeH = 3.35;
  for (let i = 0; i <= 10; i++) {
    const t = i / 10;
    const ang = t * (Math.PI * 0.46);
    const r = Math.max(0.52, Math.cos(ang) * domeBaseR);
    const y = Math.sin(ang) * domeH;
    domePts.push(new THREE.Vector2(r, y));
  }
  const domeGeo = new THREE.LatheGeometry(domePts, 5, Math.PI * 0.375, Math.PI * 1.25);
  seatGeometryAtMinY(domeGeo, 0);
  const matDomeGoldDouble = ctx.makeMat(0xe8be5a, {
    gouacheMap: textures.metallicWashMap,
    rimBoost: 1.4,
    side: THREE.DoubleSide,
  });
  const domeShell = ctx.addMesh(
    'aachen_ribbed_octagonal_dome',
    domeGeo,
    matDomeGoldDouble,
    root,
    true,
    true
  );
  domeShell.position.set(0, 6.3, 0);
  ctx.registerGrounded('aachen_ribbed_octagonal_dome', domeShell, 6.3);

  for (let rIdx = 0; rIdx < 6; rIdx++) {
    const ang = Math.PI * 0.375 + (rIdx * Math.PI) / 4;
    const curvePts: THREE.Vector3[] = [];
    for (let s = 0; s <= 10; s++) {
      const t = s / 10;
      const a = t * Math.PI * 0.46;
      const rad = Math.max(0.52, Math.cos(a) * (domeBaseR - 0.08));
      const y = 6.3 + Math.sin(a) * domeH;
      curvePts.push(new THREE.Vector3(Math.sin(ang) * rad, y, Math.cos(ang) * rad));
    }
    const ribCurve = new THREE.CatmullRomCurve3(curvePts);
    const ribGeo = new THREE.TubeGeometry(ribCurve, 14, 0.11, 6, false);
    ctx.addMesh(`aachen_dome_rib_${rIdx}`, ribGeo, matAshlar, root, true, true);
  }

  const oculus = ctx.addMesh(
    'aachen_dome_oculus_glow',
    new THREE.CircleGeometry(0.95, 8),
    matClerestoryGlow,
    root,
    false,
    false
  );
  oculus.rotation.x = Math.PI / 2;
  oculus.position.set(0, 9.48, 0);
  oculus.userData.excludeFromSobel = true;

  // 4) Charlemagne's Stepped Marble Imperial Throne & Bronze Sanctuary Lectern (y = 0)
  const throneGroup = new THREE.Group();
  throneGroup.name = 'aachen_imperial_throne_dais';
  throneGroup.position.set(-0.25, 0, -2.05);
  root.add(throneGroup);

  for (let s = 0; s < 3; s++) {
    const sw = 2.4 - s * 0.44;
    const sd = 1.85 - s * 0.36;
    const step = ctx.addMesh(
      `throne_step_${s}`,
      seatGeometryAtMinY(new THREE.BoxGeometry(sw, 0.2, sd), 0),
      matAshlar,
      throneGroup
    );
    step.position.set(0, s * 0.2, -s * 0.14);
  }
  const seatSlab = ctx.addMesh(
    'throne_marble_seat',
    seatGeometryAtMinY(new THREE.BoxGeometry(0.96, 0.56, 0.74), 0),
    matBandedStone,
    throneGroup
  );
  seatSlab.position.set(0, 0.6, -0.36);

  const throneBack = ctx.addMesh(
    'throne_marble_backrest',
    seatGeometryAtMinY(new THREE.BoxGeometry(0.96, 1.38, 0.14), 0),
    matAshlar,
    throneGroup
  );
  throneBack.position.set(0, 0.6, -0.68);
  ctx.registerGrounded('aachen_imperial_throne_dais', throneGroup, 0);

  const lectern = new THREE.Group();
  lectern.name = 'aachen_sanctuary_lectern';
  lectern.position.set(0.35, 0, 0.15);
  root.add(lectern);
  const lecBase = ctx.addMesh(
    'aachen_lectern_plinth',
    seatGeometryAtMinY(new THREE.CylinderGeometry(0.28, 0.42, 0.24, 8), 0),
    matAshlar,
    lectern
  );
  lecBase.position.set(0, 0, 0);
  const lecShaft = ctx.addMesh(
    'aachen_lectern_shaft',
    seatGeometryAtMinY(new THREE.CylinderGeometry(0.08, 0.12, 1.04, 8), 0),
    matGoldMosaic,
    lectern
  );
  lecShaft.position.set(0, 0.24, 0);
  const lecDesk = ctx.addMesh(
    'aachen_lectern_desk',
    new THREE.BoxGeometry(0.72, 0.08, 0.52),
    matGoldMosaic,
    lectern
  );
  lecDesk.position.set(0, 1.34, 0.05);
  lecDesk.rotation.x = 0.36;
  ctx.registerGrounded('aachen_sanctuary_lectern', lectern, 0);

  return {
    id: 'aachen_cutaway',
    label: 'Aachen Palatine Cutaway',
    shortLabel: 'Aachen Dome',
    subtitle: 'Two-Tier Octagonal Arcade · Banded Voussoirs · Ribbed Gold Dome',
    bpyScriptPath: 'blender_sets/build_aachen_cutaway.py',
    root,
    celMaterials: ctx.celMaterials,
    geometries: ctx.geometries,
    textures,
    sunDirection,
    godRayOrigin: new THREE.Vector3(-2.6, 5.4, -1.8),
    puppetAnchor: [-1.45, 0, 0.45],
    puppetYaw: 0.45,
    backgroundHex: 0x151c2c,
    themePatch: {
      keyColor: '#ffd08a',
      shadowTint: '#1f2e4f',
      shadowStrength: 0.76,
    },
    orbitConfig: {
      target: [-0.2, 2.75, -0.7],
      radius: 9.2,
      radiusSwing: 0.8,
      height: 3.1,
      heightSwing: 0.65,
      azStartDeg: 8,
      azEndDeg: 62,
      fov: 44,
    },
    stillPresets: [
      {
        id: 'wide',
        label: '1: Cutaway Wide',
        pos: [5.4, 3.35, 6.9],
        target: [-0.25, 2.95, -0.9],
        fov: 45,
        focusNote: 'Full Palatine cutaway revealing octagonal two-tier arcade & ribbed dome.',
      },
      {
        id: 'landmark',
        label: '2: Ribbed Dome',
        pos: [2.8, 2.4, 3.6],
        target: [-0.6, 6.2, -1.4],
        fov: 42,
        focusNote: 'Upward zoom inspecting ribbed octagonal vault, groin ribs & clerestory bloom.',
      },
      {
        id: 'sightline',
        label: '3: Tribune Sightline',
        pos: [3.2, 2.25, 2.6],
        target: [-3.2, 3.25, -2.5],
        fov: 36,
        focusNote: 'Clean sightline across banded voussoirs and paired marble tribune columns.',
      },
      {
        id: 'detail',
        label: '4: Throne Grounding',
        pos: [2.15, 1.35, 1.65],
        target: [-0.05, 0.78, -1.35],
        fov: 32,
        focusNote: 'Zoomed grounding still verifying stepped imperial throne & bronze lectern seams.',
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
