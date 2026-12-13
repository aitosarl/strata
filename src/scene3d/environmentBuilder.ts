import * as THREE from 'three';
import type { EnvironmentArchetype } from '../types/story3d';
import type { ChannelMaterialSystem, MaterialSlot } from './celMaterials';
import { lerp } from '../ink_engine/prng';
import { buildModularShells3D } from './modularShellBuilder';

export interface EnvironmentSet3D {
  root: THREE.Group;
  groundMesh: THREE.Mesh;
  groundGridGroup: THREE.Group;
  sets: Record<EnvironmentArchetype, THREE.Group>;
  tramGroup: THREE.Group;
  tramOverpassGroup: THREE.Group;
  quayBoatGroup: THREE.Group;
  clockMinuteHand: THREE.Mesh;
  clockHourHand: THREE.Mesh;
  desertMonolithRings: THREE.Mesh[];
  studioAccentPanels: THREE.Mesh[];
}

/** Builds a detailed multi-part vintage European tram (chassis, cowcatcher, clerestory roof, pantograph, headlamp, 4 grounded wheels). */
function buildCompositeTram(matSys: ChannelMaterialSystem): THREE.Group {
  const tram = new THREE.Group();

  // Undercarriage chassis frame
  const chassis = matSys.createStyledMesh(new THREE.BoxGeometry(6.9, 0.38, 2.08), {
    slot: 'propMetal',
    outlineScale: 0.48,
    edgeThresholdDeg: 28,
  });
  chassis.position.y = 0.46;
  tram.add(chassis);

  // Front & rear angled steel cowcatchers
  for (const sx of [-1, 1]) {
    const guard = matSys.createStyledMesh(new THREE.BoxGeometry(0.45, 0.24, 1.85), {
      slot: 'inkFeature',
      outline: false,
    });
    guard.position.set(sx * 3.55, 0.26, 0);
    guard.rotation.z = sx * -0.25;
    tram.add(guard);

    // Brass headlamp housing + glowing lens
    const lamp = matSys.createStyledMesh(new THREE.CylinderGeometry(0.16, 0.16, 0.14, 8), {
      slot: 'windowGlow',
      outlineScale: 0.75,
      castShadow: false,
    });
    lamp.rotation.z = Math.PI / 2;
    lamp.position.set(sx * 3.32, 1.05, 0);
    tram.add(lamp);
  }

  // Lower apron & upper passenger carriage body
  const lowerBody = matSys.createStyledMesh(new THREE.BoxGeometry(6.5, 0.92, 2.0), {
    slot: 'accent',
    outlineScale: 0.44,
    edgeThresholdDeg: 26,
  });
  lowerBody.position.y = 1.1;
  tram.add(lowerBody);

  const upperBody = matSys.createStyledMesh(new THREE.BoxGeometry(6.35, 1.08, 1.92), {
    slot: 'architectureA',
    outlineScale: 0.44,
    edgeThresholdDeg: 26,
  });
  upperBody.position.y = 2.08;
  tram.add(upperBody);

  // Main overhanging roof + raised clerestory monitor roof
  const mainRoof = matSys.createStyledMesh(new THREE.BoxGeometry(6.75, 0.2, 2.16), {
    slot: 'roof',
    outlineScale: 0.48,
    edgeThresholdDeg: 26,
  });
  mainRoof.position.y = 2.72;
  tram.add(mainRoof);

  const clerestory = matSys.createStyledMesh(new THREE.BoxGeometry(4.8, 0.26, 1.25), {
    slot: 'roof',
    outlineScale: 0.48,
    edgeThresholdDeg: 26,
  });
  clerestory.position.y = 2.94;
  tram.add(clerestory);

  // Rooftop diamond pantograph assembly
  const pantoBase = matSys.createStyledMesh(new THREE.BoxGeometry(0.75, 0.1, 0.9), {
    slot: 'propMetal',
    outline: false,
  });
  pantoBase.position.y = 3.12;
  tram.add(pantoBase);

  for (const sx of [-1, 1]) {
    const arm = matSys.createStyledMesh(new THREE.BoxGeometry(0.055, 0.95, 0.055), {
      slot: 'propMetal',
      outline: false,
    });
    arm.position.set(sx * 0.24, 3.52, 0);
    arm.rotation.z = sx * 0.42;
    tram.add(arm);
  }
  const collectorBar = matSys.createStyledMesh(new THREE.BoxGeometry(0.1, 0.06, 1.45), {
    slot: 'accent',
    outline: false,
  });
  collectorBar.position.y = 3.94;
  tram.add(collectorBar);

  // Warm illuminated side passenger windows
  for (let i = -2; i <= 2; i++) {
    const win = matSys.createStyledMesh(new THREE.BoxGeometry(0.84, 0.76, 1.98), {
      slot: 'windowGlow',
      outline: false,
      castShadow: false,
    });
    win.position.set(i * 1.12, 2.04, 0);
    tram.add(win);
  }

  // 4 Grounded steel wheel axles flush at local y = 0.00
  const wheelGeo = new THREE.CylinderGeometry(0.32, 0.32, 2.16, 12);
  wheelGeo.rotateX(Math.PI / 2);
  for (const wx of [-2.25, -0.95, 0.95, 2.25]) {
    const wheel = matSys.createStyledMesh(wheelGeo, {
      slot: 'inkFeature',
      outline: false,
    });
    wheel.position.set(wx, 0.32, 0);
    tram.add(wheel);
  }

  return tram;
}

/**
 * Multi-Plane 4-Environment Stage Builder.
 * Organizes every location into explicit `foreground`, `midground`, and `background` depth layers
 * seated cleanly on a shared `y = 0` ground plane so depth fog, parallax camera dollies,
 * and Weather-tab particles create cinematic comic depth across all 11 channels.
 */
export function buildEnvironmentSet3D(matSys: ChannelMaterialSystem): EnvironmentSet3D {
  const root = new THREE.Group();

  // Shared Extended Ground Plane (strictly y = 0, merges seamlessly into horizon FogExp2)
  const ground = matSys.createStyledMesh(new THREE.PlaneGeometry(200, 200), {
    slot: 'ground',
    outline: false,
    castShadow: false,
    receiveShadow: true,
  });
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = 0;
  root.add(ground);

  // Subtle architectural cobblestone / perspective grid strips for camera motion clarity
  const gridGroup = new THREE.Group();
  gridGroup.name = 'ground_grid';
  const stripGeoX = new THREE.BoxGeometry(40, 0.012, 0.06);
  const stripGeoZ = new THREE.BoxGeometry(0.06, 0.012, 28);
  for (let z = -10; z <= 10; z += 4) {
    const s = matSys.createStyledMesh(stripGeoX, {
      slot: 'sidewalk',
      outline: false,
      castShadow: false,
      receiveShadow: true,
    });
    s.position.set(0, 0.006, z);
    gridGroup.add(s);
  }
  for (let x = -16; x <= 16; x += 4) {
    const s = matSys.createStyledMesh(stripGeoZ, {
      slot: 'sidewalk',
      outline: false,
      castShadow: false,
      receiveShadow: true,
    });
    s.position.set(x, 0.006, 0);
    gridGroup.add(s);
  }
  root.add(gridGroup);

  // =========================================================================
  // 1. EUROPEAN QUAY (Foreground Canal/Skiff · Midground Quay/Tram/Townhouses · Background Clock Tower/Skyline)
  // =========================================================================
  const quaySet = new THREE.Group();
  quaySet.name = 'env_european_quay';
  root.add(quaySet);

  const quayFG = new THREE.Group();
  quayFG.name = 'foreground';
  const quayMG = new THREE.Group();
  quayMG.name = 'midground';
  const quayBG = new THREE.Group();
  quayBG.name = 'background';
  quaySet.add(quayFG, quayMG, quayBG);

  // -- FOREGROUND PLANE: Canal water, stone parapet, bollards with chains, wooden wharf posts & moored skiff --
  const canalWater = matSys.createStyledMesh(new THREE.BoxGeometry(44, 0.04, 16), {
    slot: 'water',
    outline: false,
    castShadow: false,
  });
  canalWater.position.set(0, 0.015, 12.2);
  quayFG.add(canalWater);

  const quayEdge = matSys.createStyledMesh(new THREE.BoxGeometry(42, 0.44, 0.62), {
    slot: 'sidewalk',
    outlineScale: 0.42,
    edgeThresholdDeg: 25,
  });
  quayEdge.position.set(0, 0.22, 4.65);
  quayFG.add(quayEdge);

  // Coping capstones + mooring bollards + hanging iron chain rails
  for (let x = -12; x <= 12; x += 4.8) {
    const bollardBase = matSys.createStyledMesh(
      new THREE.CylinderGeometry(0.18, 0.22, 0.12, 8),
      { slot: 'propMetal', outlineScale: 0.72 }
    );
    bollardBase.position.set(x, 0.44 + 0.06, 4.65);
    quayFG.add(bollardBase);

    const bollard = matSys.createStyledMesh(
      new THREE.CylinderGeometry(0.13, 0.16, 0.46, 8),
      {
        slot: 'propMetal',
        outlineScale: 0.78,
        edgeThresholdDeg: 26,
      }
    );
    bollard.position.set(x, 0.56 + 0.23, 4.65);
    quayFG.add(bollard);

    const capKnob = matSys.createStyledMesh(new THREE.SphereGeometry(0.14, 8, 6), {
      slot: 'accent',
      outlineScale: 0.78,
    });
    capKnob.position.set(x, 1.04, 4.65);
    quayFG.add(capKnob);

    if (x + 4.8 <= 12.1) {
      const chain = matSys.createStyledMesh(new THREE.BoxGeometry(4.65, 0.045, 0.045), {
        slot: 'inkFeature',
        outline: false,
      });
      chain.position.set(x + 2.4, 0.84, 4.65);
      quayFG.add(chain);
    }
  }

  // Foreground moored wooden canal skiff bobbing gently in canal foreground
  const quayBoatGroup = new THREE.Group();
  quayBoatGroup.position.set(5.6, 0.05, 6.8);
  quayBoatGroup.rotation.y = -0.18;
  const hullBase = matSys.createStyledMesh(new THREE.BoxGeometry(3.2, 0.36, 1.15), {
    slot: 'propWood',
    outlineScale: 0.65,
    edgeThresholdDeg: 26,
  });
  hullBase.position.y = 0.18;
  const bowPro = matSys.createStyledMesh(new THREE.ConeGeometry(0.62, 0.9, 4), {
    slot: 'propWood',
    outlineScale: 0.65,
    edgeThresholdDeg: 26,
  });
  bowPro.rotation.z = -Math.PI / 2;
  bowPro.rotation.x = Math.PI / 4;
  bowPro.position.set(2.02, 0.22, 0);
  const bench1 = matSys.createStyledMesh(new THREE.BoxGeometry(0.32, 0.08, 1.05), {
    slot: 'sidewalk',
    outline: false,
  });
  bench1.position.set(-0.5, 0.36, 0);
  const bench2 = matSys.createStyledMesh(new THREE.BoxGeometry(0.32, 0.08, 1.05), {
    slot: 'sidewalk',
    outline: false,
  });
  bench2.position.set(0.6, 0.36, 0);
  quayBoatGroup.add(hullBase, bowPro, bench1, bench2);
  quayFG.add(quayBoatGroup);

  // Foreground weathered timber wharf mooring pilings on far-left & far-right
  for (const [px, pz, ph] of [
    [-7.8, 5.7, 1.35],
    [-7.1, 5.95, 1.05],
    [8.8, 5.85, 1.25],
  ] as Array<[number, number, number]>) {
    const piling = matSys.createStyledMesh(
      new THREE.CylinderGeometry(0.14, 0.17, ph, 7),
      { slot: 'propWood', outlineScale: 0.72, edgeThresholdDeg: 28 }
    );
    piling.position.set(px, ph * 0.5, pz);
    quayFG.add(piling);
  }

  // -- MIDGROUND PLANE: Raised sidewalk curb, steel tram rails, vintage tram, detailed Belgian stepped-gable townhouses --
  const quaySidewalk = matSys.createStyledMesh(new THREE.BoxGeometry(40, 0.22, 4.6), {
    slot: 'sidewalk',
    outlineScale: 0.34,
    edgeThresholdDeg: 28,
    castShadow: false,
  });
  quaySidewalk.position.set(0, 0.11, -5.2);
  quayMG.add(quaySidewalk);

  // Twin steel tram tracks seated flush at y = 0.025
  for (const rz of [-3.15, -1.85]) {
    const rail = matSys.createStyledMesh(new THREE.BoxGeometry(44, 0.04, 0.08), {
      slot: 'propMetal',
      outline: false,
      castShadow: false,
    });
    rail.position.set(0, 0.02, rz);
    quayMG.add(rail);
  }

  const houseSpecs: Array<{ x: number; w: number; h: number; d: number; slot: MaterialSlot }> = [
    { x: -13.2, w: 4.1, h: 6.5, d: 4.0, slot: 'architectureA' },
    { x: -8.6, w: 4.3, h: 7.6, d: 4.2, slot: 'architectureB' },
    { x: -3.8, w: 4.2, h: 6.2, d: 4.0, slot: 'architectureA' },
    { x: 0.9, w: 4.3, h: 8.0, d: 4.2, slot: 'architectureB' },
    { x: 5.7, w: 4.3, h: 6.9, d: 4.0, slot: 'architectureA' },
    { x: 10.6, w: 4.5, h: 7.4, d: 4.2, slot: 'architectureB' },
  ];

  for (const spec of houseSpecs) {
    const body = matSys.createStyledMesh(new THREE.BoxGeometry(spec.w, spec.h, spec.d), {
      slot: spec.slot,
      outlineScale: 0.34,
      edgeThresholdDeg: 28,
    });
    body.position.set(spec.x, 0.22 + spec.h * 0.5, -8.8);
    quayMG.add(body);

    // Cornice ledge + Belgian stepped gable front parapet
    const cornice = matSys.createStyledMesh(
      new THREE.BoxGeometry(spec.w + 0.22, 0.24, spec.d + 0.2),
      { slot: 'sidewalk', outlineScale: 0.38, edgeThresholdDeg: 26 }
    );
    cornice.position.set(spec.x, 0.22 + spec.h, -8.8);
    quayMG.add(cornice);

    const roof = matSys.createStyledMesh(new THREE.ConeGeometry(spec.w * 0.74, 2.35, 4), {
      slot: 'roof',
      outlineScale: 0.4,
      edgeThresholdDeg: 26,
    });
    roof.rotation.y = Math.PI / 4;
    roof.position.set(spec.x, 0.22 + spec.h + 1.18, -8.8);
    quayMG.add(roof);

    // Stepped Flemish gable tiers on front roofline
    const frontZ = -8.8 + spec.d * 0.5 + 0.04;
    for (let step = 0; step < 3; step++) {
      const sw = spec.w * (0.72 - step * 0.22);
      const gableStep = matSys.createStyledMesh(new THREE.BoxGeometry(sw, 0.52, 0.26), {
        slot: spec.slot,
        outlineScale: 0.42,
        edgeThresholdDeg: 26,
      });
      gableStep.position.set(spec.x, 0.22 + spec.h + 0.32 + step * 0.48, frontZ - 0.08);
      quayMG.add(gableStep);
    }

    // Ground-floor striped shop awning
    const awning = matSys.createStyledMesh(new THREE.BoxGeometry(spec.w * 0.84, 0.14, 0.95), {
      slot: 'accent',
      outlineScale: 0.5,
      edgeThresholdDeg: 26,
    });
    awning.position.set(spec.x, 2.15, frontZ + 0.36);
    awning.rotation.x = 0.24;
    quayMG.add(awning);

    // Warm lit mullioned window grid + window sills
    for (let row = 0; row < 2; row++) {
      for (let col = -1; col <= 1; col += 2) {
        const wx = spec.x + col * (spec.w * 0.24);
        const wy = 3.25 + row * 2.05;
        const win = matSys.createStyledMesh(new THREE.BoxGeometry(0.76, 1.18, 0.08), {
          slot: 'windowGlow',
          outlineScale: 0.65,
          castShadow: false,
        });
        win.position.set(wx, wy, frontZ);
        quayMG.add(win);

        const sill = matSys.createStyledMesh(new THREE.BoxGeometry(0.92, 0.12, 0.2), {
          slot: 'sidewalk',
          outline: false,
        });
        sill.position.set(wx, wy - 0.62, frontZ + 0.05);
        quayMG.add(sill);
      }
    }
  }

  const tramGroup = buildCompositeTram(matSys);
  tramGroup.position.set(-14, 0, -2.5);
  tramGroup.scale.set(0.92, 0.92, 0.92);
  quayMG.add(tramGroup);

  // -- BACKGROUND PLANE: Hero Gothic Clock Tower, Distant Cathedral Spire & Multi-Depth Fogged Skyline --
  const towerBody = matSys.createStyledMesh(new THREE.BoxGeometry(3.5, 13.8, 3.5), {
    slot: 'architectureA',
    outlineScale: 0.32,
    edgeThresholdDeg: 26,
  });
  towerBody.position.set(-0.6, 6.9, -15.2);
  quayBG.add(towerBody);

  const belfryCap = matSys.createStyledMesh(new THREE.BoxGeometry(4.0, 0.45, 4.0), {
    slot: 'sidewalk',
    outlineScale: 0.36,
    edgeThresholdDeg: 26,
  });
  belfryCap.position.set(-0.6, 13.8, -15.2);
  quayBG.add(belfryCap);

  const towerSpire = matSys.createStyledMesh(new THREE.ConeGeometry(2.55, 4.8, 4), {
    slot: 'roof',
    outlineScale: 0.38,
    edgeThresholdDeg: 24,
  });
  towerSpire.rotation.y = Math.PI / 4;
  towerSpire.position.set(-0.6, 14.0 + 2.4, -15.2);
  quayBG.add(towerSpire);

  const clockFace = matSys.createStyledMesh(new THREE.CylinderGeometry(1.08, 1.08, 0.14, 16), {
    slot: 'windowGlow',
    outlineScale: 0.6,
    castShadow: false,
  });
  clockFace.rotation.x = Math.PI / 2;
  clockFace.position.set(-0.6, 10.9, -13.42);
  quayBG.add(clockFace);

  const clockMinuteHand = matSys.createStyledMesh(new THREE.BoxGeometry(0.1, 0.8, 0.08), {
    slot: 'inkFeature',
    outline: false,
    castShadow: false,
  });
  clockMinuteHand.position.set(-0.6, 10.9, -13.3);
  quayBG.add(clockMinuteHand);

  const clockHourHand = matSys.createStyledMesh(new THREE.BoxGeometry(0.12, 0.54, 0.08), {
    slot: 'inkFeature',
    outline: false,
    castShadow: false,
  });
  clockHourHand.position.set(-0.6, 10.9, -13.29);
  quayBG.add(clockHourHand);

  // Far background city skyline silhouettes receding into depth fog (z = -24..-32)
  const bgSkyline: Array<[number, number, number, number, boolean]> = [
    [-20, 11.5, 5.5, -24, false],
    [-13.5, 14.2, 4.6, -26, true],
    [-6.5, 10.4, 5.2, -25, false],
    [6.8, 13.5, 4.8, -26, true],
    [13.8, 11.2, 5.4, -24, false],
    [20.5, 9.6, 5.0, -25, false],
  ];
  for (const [bx, bh, bw, bz, hasSpire] of bgSkyline) {
    const sil = matSys.createStyledMesh(new THREE.BoxGeometry(bw, bh, 4.2), {
      slot: 'roof',
      outlineScale: 0.25,
      edgeThresholdDeg: 28,
      castShadow: false,
    });
    sil.position.set(bx, bh * 0.5, bz);
    quayBG.add(sil);

    if (hasSpire) {
      const sp = matSys.createStyledMesh(new THREE.ConeGeometry(bw * 0.42, 4.6, 4), {
        slot: 'roof',
        outlineScale: 0.28,
        castShadow: false,
      });
      sp.rotation.y = Math.PI / 4;
      sp.position.set(bx, bh + 2.3, bz);
      quayBG.add(sp);
    }
  }

  // =========================================================================
  // 2. METRO OVERPASS (Foreground Safety Rail/Signal · Midground Truss Viaduct/Tram · Background Industrial Skyline)
  // =========================================================================
  const overpassSet = new THREE.Group();
  overpassSet.name = 'env_metro_overpass';
  root.add(overpassSet);

  const overFG = new THREE.Group();
  overFG.name = 'foreground';
  const overMG = new THREE.Group();
  overMG.name = 'midground';
  const overBG = new THREE.Group();
  overBG.name = 'background';
  overpassSet.add(overFG, overMG, overBG);

  // -- FOREGROUND PLANE: Concrete barriers, steel guardrails, signal post --
  for (const bx of [-7.5, 7.5]) {
    const barrier = matSys.createStyledMesh(new THREE.BoxGeometry(4.4, 0.72, 0.54), {
      slot: 'sidewalk',
      outlineScale: 0.45,
      edgeThresholdDeg: 26,
    });
    barrier.position.set(bx, 0.36, 4.8);
    overFG.add(barrier);
  }
  const signalPost = matSys.createStyledMesh(new THREE.CylinderGeometry(0.08, 0.1, 3.6, 8), {
    slot: 'propMetal',
    outlineScale: 0.7,
  });
  signalPost.position.set(6.8, 1.8, 4.4);
  const signalBox = matSys.createStyledMesh(new THREE.BoxGeometry(0.42, 0.92, 0.34), {
    slot: 'inkFeature',
    outlineScale: 0.75,
    edgeThresholdDeg: 26,
  });
  signalBox.position.set(6.8, 3.25, 4.4);
  const signalLens = matSys.createStyledMesh(new THREE.CylinderGeometry(0.11, 0.11, 0.08, 8), {
    slot: 'windowGlow',
    outline: false,
    castShadow: false,
  });
  signalLens.rotation.x = Math.PI / 2;
  signalLens.position.set(6.8, 3.42, 4.22);
  overFG.add(signalPost, signalBox, signalLens);

  // -- MIDGROUND PLANE: Tiled platform, riveted truss viaduct, elevated tram --
  const platform = matSys.createStyledMesh(new THREE.BoxGeometry(38, 0.22, 4.2), {
    slot: 'sidewalk',
    outlineScale: 0.35,
    edgeThresholdDeg: 28,
    castShadow: false,
  });
  platform.position.set(0, 0.11, -4.4);
  overMG.add(platform);

  const safetyStrip = matSys.createStyledMesh(new THREE.BoxGeometry(38, 0.02, 0.24), {
    slot: 'accent',
    outline: false,
    castShadow: false,
  });
  safetyStrip.position.set(0, 0.23, -2.5);
  overMG.add(safetyStrip);

  const deck = matSys.createStyledMesh(new THREE.BoxGeometry(46, 0.95, 3.7), {
    slot: 'architectureB',
    outlineScale: 0.35,
    edgeThresholdDeg: 26,
  });
  deck.position.set(0, 4.15, -7.2);
  overMG.add(deck);

  // Riveted girder piers + diagonal steel knee braces
  for (let x = -14; x <= 14; x += 7) {
    const colBase = matSys.createStyledMesh(new THREE.BoxGeometry(1.55, 0.45, 1.85), {
      slot: 'sidewalk',
      outlineScale: 0.42,
      edgeThresholdDeg: 25,
    });
    colBase.position.set(x, 0.225, -7.2);
    overMG.add(colBase);

    const col = matSys.createStyledMesh(new THREE.BoxGeometry(1.15, 3.25, 1.45), {
      slot: 'architectureA',
      outlineScale: 0.42,
      edgeThresholdDeg: 25,
    });
    col.position.set(x, 0.45 + 1.625, -7.2);
    overMG.add(col);

    for (const sx of [-1, 1]) {
      const strut = matSys.createStyledMesh(new THREE.BoxGeometry(1.5, 0.24, 0.34), {
        slot: 'propMetal',
        outline: false,
      });
      strut.position.set(x + sx * 0.95, 3.35, -7.2);
      strut.rotation.z = sx * 0.58;
      overMG.add(strut);
    }
  }

  const tramOverpassGroup = buildCompositeTram(matSys);
  tramOverpassGroup.position.set(-12, 4.62, -7.2);
  overMG.add(tramOverpassGroup);

  // -- BACKGROUND PLANE: Industrial skyline towers, rooftop water tanks & distant factory stacks --
  for (let i = -3; i <= 3; i++) {
    const h = 8.2 + ((Math.abs(i * 3) + 1) % 3) * 2.8;
    const block = matSys.createStyledMesh(new THREE.BoxGeometry(4.8, h, 4.4), {
      slot: i % 2 === 0 ? 'roof' : 'architectureB',
      outlineScale: 0.3,
      edgeThresholdDeg: 28,
      castShadow: false,
    });
    block.position.set(i * 5.8, h * 0.5, -16.8);
    overBG.add(block);

    if (i % 2 !== 0) {
      // Rooftop cylindrical water tank on stilts
      const tank = matSys.createStyledMesh(new THREE.CylinderGeometry(0.95, 0.95, 1.5, 8), {
        slot: 'propWood',
        outlineScale: 0.45,
        castShadow: false,
      });
      tank.position.set(i * 5.8, h + 1.25, -16.8);
      overBG.add(tank);
    }
  }

  // Far horizon silhouette stacks receding into atmospheric fog (z = -28)
  for (const sx of [-15, -4, 9, 18]) {
    const farTower = matSys.createStyledMesh(new THREE.BoxGeometry(6.2, 14.5, 4.5), {
      slot: 'roof',
      outline: false,
      castShadow: false,
    });
    farTower.position.set(sx, 7.25, -28);
    overBG.add(farTower);
  }

  // =========================================================================
  // 3. DESERT RUINS (Foreground Fallen Drums/Dunes · Midground Temple Colonnade · Background Ziggurat & Mesas)
  // =========================================================================
  const desertSet = new THREE.Group();
  desertSet.name = 'env_desert_ruins';
  root.add(desertSet);

  const desertFG = new THREE.Group();
  desertFG.name = 'foreground';
  const desertMG = new THREE.Group();
  desertMG.name = 'midground';
  const desertBG = new THREE.Group();
  desertBG.name = 'background';
  desertSet.add(desertFG, desertMG, desertBG);

  // -- FOREGROUND PLANE: Fallen fluted sandstone column drums & flanking dune ridges --
  const fallenDrum = matSys.createStyledMesh(
    new THREE.CylinderGeometry(0.46, 0.48, 1.4, 10),
    { slot: 'architectureA', outlineScale: 0.55, edgeThresholdDeg: 26 }
  );
  fallenDrum.rotation.z = Math.PI / 2;
  fallenDrum.rotation.y = 0.42;
  fallenDrum.position.set(-5.8, 0.46, 4.6);
  desertFG.add(fallenDrum);

  const wayMarker = matSys.createStyledMesh(new THREE.BoxGeometry(0.7, 1.65, 0.45), {
    slot: 'architectureB',
    outlineScale: 0.55,
    edgeThresholdDeg: 25,
  });
  wayMarker.position.set(6.4, 0.825, 4.2);
  wayMarker.rotation.y = -0.35;
  desertFG.add(wayMarker);

  // -- MIDGROUND PLANE: Stepped temple dais with central stair flight, fluted colonnade & monolith pylons --
  const dais1 = matSys.createStyledMesh(new THREE.BoxGeometry(16.2, 0.32, 9.8), {
    slot: 'sidewalk',
    outlineScale: 0.35,
    edgeThresholdDeg: 25,
    castShadow: false,
  });
  dais1.position.set(0, 0.16, -6.2);
  desertMG.add(dais1);

  const dais2 = matSys.createStyledMesh(new THREE.BoxGeometry(13.6, 0.28, 7.6), {
    slot: 'architectureB',
    outlineScale: 0.35,
    edgeThresholdDeg: 25,
    castShadow: false,
  });
  dais2.position.set(0, 0.46, -6.8);
  desertMG.add(dais2);

  for (let i = -2; i <= 2; i++) {
    if (i === 0) continue;
    const x = i * 3.1;
    const broken = i === 2;
    const colH = broken ? 2.95 : 5.3;

    const plinth = matSys.createStyledMesh(new THREE.BoxGeometry(1.1, 0.36, 1.1), {
      slot: 'architectureB',
      outlineScale: 0.5,
      edgeThresholdDeg: 25,
    });
    plinth.position.set(x, 0.6 + 0.18, -7.4);
    desertMG.add(plinth);

    const col = matSys.createStyledMesh(new THREE.CylinderGeometry(0.36, 0.45, colH, 10), {
      slot: 'architectureA',
      outlineScale: 0.48,
      edgeThresholdDeg: 26,
    });
    col.position.set(x, 0.96 + colH * 0.5, -7.4);
    desertMG.add(col);

    if (!broken) {
      const cap = matSys.createStyledMesh(new THREE.BoxGeometry(1.18, 0.34, 1.18), {
        slot: 'architectureB',
        outlineScale: 0.5,
        edgeThresholdDeg: 25,
      });
      cap.position.set(x, 0.96 + colH + 0.17, -7.4);
      desertMG.add(cap);
    }
  }

  // Span architrave stone beam across intact left colonnade pair
  const leftArchitrave = matSys.createStyledMesh(new THREE.BoxGeometry(4.4, 0.48, 1.05), {
    slot: 'architectureB',
    outlineScale: 0.45,
    edgeThresholdDeg: 25,
  });
  leftArchitrave.position.set(-4.65, 6.84, -7.4);
  desertMG.add(leftArchitrave);

  // Midground flanking monolith pylons with rotating bronze octahedron crests
  const desertMonolithRings: THREE.Mesh[] = [];
  for (const side of [-1, 1]) {
    const pillar = matSys.createStyledMesh(new THREE.CylinderGeometry(0.62, 0.88, 3.8, 4), {
      slot: 'architectureA',
      outlineScale: 0.45,
      edgeThresholdDeg: 26,
    });
    pillar.rotation.y = Math.PI / 4;
    pillar.position.set(side * 8.2, 1.9, -4.0);
    desertMG.add(pillar);

    const crest = matSys.createStyledMesh(new THREE.OctahedronGeometry(0.54, 0), {
      slot: 'accent',
      outlineScale: 0.72,
      edgeThresholdDeg: 26,
    });
    crest.position.set(side * 8.2, 4.4, -4.0);
    desertMG.add(crest);
    desertMonolithRings.push(crest);
  }

  // -- BACKGROUND PLANE: Monumental stepped ziggurat citadel + distant twin desert mesas/pyramids --
  const zigTiers = [
    { w: 18.5, h: 2.6, d: 10.5, y: 1.3 },
    { w: 13.0, h: 2.4, d: 7.6, y: 3.8 },
    { w: 7.8, h: 2.2, d: 5.0, y: 6.1 },
    { w: 3.8, h: 1.8, d: 3.0, y: 8.1 },
  ];
  for (const tier of zigTiers) {
    const m = matSys.createStyledMesh(new THREE.BoxGeometry(tier.w, tier.h, tier.d), {
      slot: 'architectureB',
      outlineScale: 0.3,
      edgeThresholdDeg: 25,
      castShadow: false,
    });
    m.position.set(0, tier.y, -19.0);
    desertBG.add(m);
  }

  // Far horizon sandstone pyramids / mesas fading into desert atmosphere
  for (const [mx, mh, mr, mz] of [
    [-19, 10.5, 9.5, -30],
    [18.5, 12.2, 10.5, -32],
  ] as Array<[number, number, number, number]>) {
    const pyr = matSys.createStyledMesh(new THREE.ConeGeometry(mr, mh, 4), {
      slot: 'roof',
      outlineScale: 0.25,
      castShadow: false,
    });
    pyr.rotation.y = Math.PI / 4;
    pyr.position.set(mx, mh * 0.5, mz);
    desertBG.add(pyr);
  }

  // =========================================================================
  // 4. STUDIO PLAZA (Foreground Framing Light Pylons · Midground Plinth & Panels · Background Exhibition Arches)
  // =========================================================================
  const studioSet = new THREE.Group();
  studioSet.name = 'env_studio_plaza';
  root.add(studioSet);

  const studioFG = new THREE.Group();
  studioFG.name = 'foreground';
  const studioMG = new THREE.Group();
  studioMG.name = 'midground';
  const studioBG = new THREE.Group();
  studioBG.name = 'background';
  studioSet.add(studioFG, studioMG, studioBG);

  // -- FOREGROUND PLANE: Low angled framing studio floor rails & side light-pylons --
  for (const side of [-1, 1]) {
    const pylon = matSys.createStyledMesh(new THREE.BoxGeometry(0.42, 2.2, 0.42), {
      slot: 'propMetal',
      outlineScale: 0.65,
      edgeThresholdDeg: 26,
    });
    pylon.position.set(side * 6.8, 1.1, 4.4);
    studioFG.add(pylon);

    const lightBar = matSys.createStyledMesh(new THREE.BoxGeometry(0.14, 1.5, 0.14), {
      slot: 'windowGlow',
      outline: false,
      castShadow: false,
    });
    lightBar.position.set(side * 6.62, 1.2, 4.28);
    studioFG.add(lightBar);
  }

  // -- MIDGROUND PLANE: Multi-tiered circular studio plinth + curved architectural backdrop monoliths --
  const stageRingOuter = matSys.createStyledMesh(new THREE.CylinderGeometry(7.6, 7.9, 0.14, 32), {
    slot: 'sidewalk',
    outlineScale: 0.25,
    edgeThresholdDeg: 26,
    castShadow: false,
  });
  stageRingOuter.position.set(0, 0.07, -1.2);
  studioMG.add(stageRingOuter);

  const stageRingInner = matSys.createStyledMesh(
    new THREE.CylinderGeometry(5.6, 5.75, 0.05, 32),
    {
      slot: 'accent',
      outline: false,
      castShadow: false,
    }
  );
  stageRingInner.position.set(0, 0.155, -1.2);
  studioMG.add(stageRingInner);

  const studioAccentPanels: THREE.Mesh[] = [];
  const panelCoords: Array<{ x: number; z: number; h: number; rotY: number; slot: MaterialSlot }> = [
    { x: -6.8, z: -6.4, h: 5.2, rotY: 0.35, slot: 'architectureA' },
    { x: -3.2, z: -7.8, h: 6.6, rotY: 0.14, slot: 'architectureB' },
    { x: 0.0, z: -8.4, h: 7.4, rotY: 0.0, slot: 'architectureA' },
    { x: 3.4, z: -7.8, h: 6.2, rotY: -0.14, slot: 'architectureB' },
    { x: 6.8, z: -6.4, h: 5.0, rotY: -0.35, slot: 'architectureA' },
  ];

  for (const p of panelCoords) {
    const wall = matSys.createStyledMesh(new THREE.BoxGeometry(2.6, p.h, 0.55), {
      slot: p.slot,
      outlineScale: 0.36,
      edgeThresholdDeg: 25,
    });
    wall.position.set(p.x, p.h * 0.5, p.z);
    wall.rotation.y = p.rotY;
    studioMG.add(wall);

    const stripe = matSys.createStyledMesh(new THREE.BoxGeometry(2.64, 0.26, 0.62), {
      slot: 'accent',
      outline: false,
      castShadow: false,
    });
    stripe.position.set(p.x, p.h - 0.55, p.z);
    stripe.rotation.y = p.rotY;
    studioMG.add(stripe);
    studioAccentPanels.push(stripe);
  }

  // -- BACKGROUND PLANE: Sweeping outer cyclorama skyline arches fading into depth fog --
  for (let i = -3; i <= 3; i++) {
    const archH = 9.5 + (3 - Math.abs(i)) * 1.4;
    const rib = matSys.createStyledMesh(new THREE.BoxGeometry(1.6, archH, 1.2), {
      slot: 'roof',
      outlineScale: 0.26,
      castShadow: false,
    });
    rib.position.set(i * 4.8, archH * 0.5, -18.5 - Math.abs(i) * 1.4);
    studioBG.add(rib);
  }

  // Modular Reusable Archetype Shells (corridor, room, street, outdoor_ground)
  const modularShells = buildModularShells3D(matSys);
  root.add(
    modularShells.corridor,
    modularShells.room,
    modularShells.street,
    modularShells.outdoor_ground
  );

  const sets: Record<EnvironmentArchetype, THREE.Group> = {
    european_quay: quaySet,
    metro_overpass: overpassSet,
    desert_ruins: desertSet,
    studio_plaza: studioSet,
    ...modularShells,
  };

  const envRig: EnvironmentSet3D = {
    root,
    groundMesh: ground,
    groundGridGroup: gridGroup,
    sets,
    tramGroup,
    tramOverpassGroup,
    quayBoatGroup,
    clockMinuteHand,
    clockHourHand,
    desertMonolithRings,
    studioAccentPanels,
  };

  setActiveEnvironment(envRig, 'european_quay');
  return envRig;
}

/** Switches active environment instantaneously with zero geometry reconstruction. */
export function setActiveEnvironment(
  envRig: EnvironmentSet3D,
  archetype: EnvironmentArchetype
): void {
  (Object.keys(envRig.sets) as EnvironmentArchetype[]).forEach((k) => {
    envRig.sets[k].visible = k === archetype;
  });
}

/** Deterministic per-frame environment animation synced to beat progress. */
export function updateEnvironment3D(
  envRig: EnvironmentSet3D,
  setPieceProgress: number,
  timeSec: number
): void {
  // Composite vintage tram gliding cleanly along quay & viaduct rails
  envRig.tramGroup.position.x = lerp(-15.5, 16.5, setPieceProgress);
  envRig.tramOverpassGroup.position.x = lerp(-14.5, 16.5, setPieceProgress);

  // Foreground canal skiff gentle deterministic bob
  envRig.quayBoatGroup.position.y = 0.05 + Math.sin(timeSec * 1.8) * 0.035;
  envRig.quayBoatGroup.rotation.z = Math.sin(timeSec * 1.35) * 0.03;

  // Clock hands sweeping steadily toward midnight
  envRig.clockMinuteHand.rotation.z = -timeSec * 0.14;
  envRig.clockHourHand.rotation.z = -0.52 - timeSec * 0.025;

  // Desert monolith crests rotating slowly
  for (let i = 0; i < envRig.desertMonolithRings.length; i++) {
    envRig.desertMonolithRings[i].rotation.y = timeSec * (i === 0 ? 0.55 : -0.55);
  }
}
