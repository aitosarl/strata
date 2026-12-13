import * as THREE from 'three';
import type { ModularShellArchetype } from '../types/story3d';
import type { ChannelMaterialSystem } from './celMaterials';

/**
 * Modular Reusable Archetype Shell Builder (`corridor`, `room`, `street`, `outdoor_ground`).
 * Every shell is strictly grounded on `y = 0`, divided into explicit `foreground`, `midground`,
 * and `background` depth layers, and bound to ChannelMaterialSystem slots so all 7 styleModes
 * hot-swap materials and ink edges live with zero floating geometry.
 */
export function buildModularShells3D(
  matSys: ChannelMaterialSystem
): Record<ModularShellArchetype, THREE.Group> {
  // =========================================================================
  // 1. CORRIDOR SHELL (Vaulted Hallway, Structural Ribs, Recessed Alcoves, Bulkhead)
  // =========================================================================
  const corridor = new THREE.Group();
  corridor.name = 'env_shell_corridor';

  const corrFG = new THREE.Group();
  corrFG.name = 'foreground';
  const corrMG = new THREE.Group();
  corrMG.name = 'midground';
  const corrBG = new THREE.Group();
  corrBG.name = 'background';
  corridor.add(corrFG, corrMG, corrBG);

  // Tiled floor runner strictly flush at y = 0..0.02
  const runner = matSys.createStyledMesh(new THREE.BoxGeometry(4.2, 0.02, 26), {
    slot: 'sidewalk',
    outline: false,
    castShadow: false,
  });
  runner.position.set(0, 0.01, -4);
  corrMG.add(runner);

  // Flanking paneled corridor walls (x = -3.4 and +3.4) leaving wide 6.8m camera corridor
  for (const side of [-1, 1]) {
    const wall = matSys.createStyledMesh(new THREE.BoxGeometry(0.42, 4.6, 26), {
      slot: 'architectureA',
      outlineScale: 0.32,
      edgeThresholdDeg: 26,
    });
    wall.position.set(side * 3.55, 2.3, -4);
    corrMG.add(wall);

    // Lower baseboard wainscoting trim
    const trim = matSys.createStyledMesh(new THREE.BoxGeometry(0.52, 0.9, 26), {
      slot: 'architectureB',
      outlineScale: 0.34,
      edgeThresholdDeg: 26,
    });
    trim.position.set(side * 3.48, 0.45, -4);
    corrMG.add(trim);
  }

  // Structural portal ribs + overhead beams + glowing wall sconces at regular 4.2m bays
  for (let z = 4.5; z >= -14.5; z -= 4.2) {
    const targetLayer = z > 2 ? corrFG : z < -10 ? corrBG : corrMG;

    for (const side of [-1, 1]) {
      const pilaster = matSys.createStyledMesh(new THREE.BoxGeometry(0.46, 4.6, 0.48), {
        slot: 'propMetal',
        outlineScale: 0.42,
        edgeThresholdDeg: 26,
      });
      pilaster.position.set(side * 3.22, 2.3, z);
      targetLayer.add(pilaster);

      const sconce = matSys.createStyledMesh(new THREE.BoxGeometry(0.14, 0.72, 0.24), {
        slot: 'windowGlow',
        outline: false,
        castShadow: false,
      });
      sconce.position.set(side * 3.02, 2.75, z - 2.1);
      targetLayer.add(sconce);
    }

    const crossBeam = matSys.createStyledMesh(new THREE.BoxGeometry(7.2, 0.38, 0.46), {
      slot: 'roof',
      outlineScale: 0.38,
      edgeThresholdDeg: 26,
    });
    crossBeam.position.set(0, 4.55, z);
    targetLayer.add(crossBeam);
  }

  // Rear corridor bulkhead door & transom light in background plane
  const bulkhead = matSys.createStyledMesh(new THREE.BoxGeometry(7.2, 4.8, 0.5), {
    slot: 'architectureB',
    outlineScale: 0.32,
    edgeThresholdDeg: 26,
  });
  bulkhead.position.set(0, 2.4, -17.0);
  corrBG.add(bulkhead);

  const doorFrame = matSys.createStyledMesh(new THREE.BoxGeometry(2.3, 3.1, 0.62), {
    slot: 'propMetal',
    outlineScale: 0.48,
    edgeThresholdDeg: 26,
  });
  doorFrame.position.set(0, 1.55, -16.85);
  corrBG.add(doorFrame);

  const doorGlow = matSys.createStyledMesh(new THREE.BoxGeometry(1.85, 0.45, 0.16), {
    slot: 'windowGlow',
    outline: false,
    castShadow: false,
  });
  doorGlow.position.set(0, 3.45, -16.65);
  corrBG.add(doorGlow);

  // =========================================================================
  // 2. ROOM SHELL (Three-Wall Interior Stage, Tall Rear Window, Ceiling Beams)
  // =========================================================================
  const room = new THREE.Group();
  room.name = 'env_shell_room';

  const roomFG = new THREE.Group();
  roomFG.name = 'foreground';
  const roomMG = new THREE.Group();
  roomMG.name = 'midground';
  const roomBG = new THREE.Group();
  roomBG.name = 'background';
  room.add(roomFG, roomMG, roomBG);

  // Interior hardwood/slate floor inset at y = 0..0.02
  const roomFloor = matSys.createStyledMesh(new THREE.BoxGeometry(12.4, 0.02, 11.4), {
    slot: 'sidewalk',
    outline: false,
    castShadow: false,
  });
  roomFloor.position.set(0, 0.01, -1.6);
  roomMG.add(roomFloor);

  // Area rug centered under hero mark at y = 0.025
  const rug = matSys.createStyledMesh(new THREE.BoxGeometry(5.6, 0.02, 3.8), {
    slot: 'accent',
    outline: false,
    castShadow: false,
  });
  rug.position.set(0, 0.025, -1.2);
  roomMG.add(rug);

  // Left & Right interior walls (open front wall at +Z for clear camera sightline)
  for (const side of [-1, 1]) {
    const sWall = matSys.createStyledMesh(new THREE.BoxGeometry(0.4, 5.2, 12.2), {
      slot: 'architectureA',
      outlineScale: 0.32,
      edgeThresholdDeg: 26,
    });
    sWall.position.set(side * 6.2, 2.6, -1.6);
    roomMG.add(sWall);

    const dado = matSys.createStyledMesh(new THREE.BoxGeometry(0.48, 1.15, 12.2), {
      slot: 'propWood',
      outlineScale: 0.36,
      edgeThresholdDeg: 26,
    });
    dado.position.set(side * 6.14, 0.575, -1.6);
    roomMG.add(dado);

    // Subtle foreground framing corner columns (well outside central sightline)
    const fgCol = matSys.createStyledMesh(new THREE.BoxGeometry(0.54, 5.2, 0.54), {
      slot: 'architectureB',
      outlineScale: 0.42,
      edgeThresholdDeg: 26,
    });
    fgCol.position.set(side * 5.95, 2.6, 4.2);
    roomFG.add(fgCol);
  }

  // Rear feature wall with tall multi-pane architectural window
  for (const sx of [-4.1, 4.1]) {
    const backPier = matSys.createStyledMesh(new THREE.BoxGeometry(4.2, 5.2, 0.42), {
      slot: 'architectureA',
      outlineScale: 0.32,
      edgeThresholdDeg: 26,
    });
    backPier.position.set(sx, 2.6, -7.5);
    roomBG.add(backPier);
  }
  const backHeader = matSys.createStyledMesh(new THREE.BoxGeometry(4.4, 1.1, 0.42), {
    slot: 'architectureA',
    outlineScale: 0.32,
  });
  backHeader.position.set(0, 4.65, -7.5);
  roomBG.add(backHeader);

  const backSillWall = matSys.createStyledMesh(new THREE.BoxGeometry(4.4, 1.05, 0.42), {
    slot: 'propWood',
    outlineScale: 0.36,
  });
  backSillWall.position.set(0, 0.525, -7.5);
  roomBG.add(backSillWall);

  // Backlit window glass & mullions
  const winPane = matSys.createStyledMesh(new THREE.BoxGeometry(3.9, 3.05, 0.1), {
    slot: 'windowGlow',
    outlineScale: 0.5,
    castShadow: false,
  });
  winPane.position.set(0, 2.58, -7.62);
  roomBG.add(winPane);

  for (const mx of [-1.25, 0, 1.25]) {
    const mullion = matSys.createStyledMesh(new THREE.BoxGeometry(0.12, 3.1, 0.24), {
      slot: 'propMetal',
      outline: false,
    });
    mullion.position.set(mx, 2.58, -7.5);
    roomBG.add(mullion);
  }
  const transom = matSys.createStyledMesh(new THREE.BoxGeometry(4.0, 0.12, 0.24), {
    slot: 'propMetal',
    outline: false,
  });
  transom.position.set(0, 2.85, -7.5);
  roomBG.add(transom);

  // Exposed overhead timber beams
  for (const bz of [-5.2, -1.8, 1.6]) {
    const beam = matSys.createStyledMesh(new THREE.BoxGeometry(12.2, 0.34, 0.38), {
      slot: 'roof',
      outlineScale: 0.36,
    });
    beam.position.set(0, 5.05, bz);
    roomMG.add(beam);
  }

  // =========================================================================
  // 3. STREET SHELL (Asphalt Roadway, Flanking Sidewalks, Modular Facades, Horizon)
  // =========================================================================
  const street = new THREE.Group();
  street.name = 'env_shell_street';

  const stFG = new THREE.Group();
  stFG.name = 'foreground';
  const stMG = new THREE.Group();
  stMG.name = 'midground';
  const stBG = new THREE.Group();
  stBG.name = 'background';
  street.add(stFG, stMG, stBG);

  // Center crosswalk stripes flush on roadway y = 0.015
  for (let cx = -3.2; cx <= 3.2; cx += 1.28) {
    const stripe = matSys.createStyledMesh(new THREE.BoxGeometry(0.62, 0.02, 2.2), {
      slot: 'sidewalk',
      outline: false,
      castShadow: false,
    });
    stripe.position.set(cx, 0.01, 1.8);
    stFG.add(stripe);
  }

  // Raised flanking sidewalks outside central 8.8m roadway
  for (const side of [-1, 1]) {
    const walk = matSys.createStyledMesh(new THREE.BoxGeometry(4.2, 0.18, 34), {
      slot: 'sidewalk',
      outlineScale: 0.35,
      edgeThresholdDeg: 26,
      castShadow: false,
    });
    walk.position.set(side * 6.5, 0.09, -6);
    stMG.add(walk);

    // Modular city facades lining left & right street walls
    const bays = [
      { z: 2.2, h: 7.4, w: 4.4, slot: 'architectureA' as const },
      { z: -3.2, h: 9.2, w: 4.8, slot: 'architectureB' as const },
      { z: -8.8, h: 8.0, w: 4.6, slot: 'architectureA' as const },
      { z: -14.4, h: 10.6, w: 5.0, slot: 'roof' as const },
    ];
    for (const bay of bays) {
      const targetLayer = bay.z < -11 ? stBG : stMG;
      const bldg = matSys.createStyledMesh(new THREE.BoxGeometry(4.2, bay.h, bay.w), {
        slot: bay.slot,
        outlineScale: 0.32,
        edgeThresholdDeg: 26,
      });
      bldg.position.set(side * 9.8, 0.18 + bay.h * 0.5, bay.z);
      targetLayer.add(bldg);

      const cornice = matSys.createStyledMesh(new THREE.BoxGeometry(4.55, 0.28, bay.w + 0.2), {
        slot: 'sidewalk',
        outlineScale: 0.36,
      });
      cornice.position.set(side * 9.7, 0.18 + bay.h, bay.z);
      targetLayer.add(cornice);

      // Street-facing glowing windows
      const faceX = side * 7.66;
      for (const wy of [2.9, 5.2]) {
        if (wy + 1.0 > bay.h) continue;
        const win = matSys.createStyledMesh(new THREE.BoxGeometry(0.1, 1.25, 1.3), {
          slot: 'windowGlow',
          outline: false,
          castShadow: false,
        });
        win.position.set(faceX, wy, bay.z);
        targetLayer.add(win);
      }
    }
  }

  // Distant downtown avenue skyline blocks closing the horizon
  for (const [bx, bh, bw] of [
    [-6.5, 12.5, 5.2],
    [0.2, 15.8, 5.8],
    [6.8, 11.4, 5.0],
  ] as Array<[number, number, number]>) {
    const tower = matSys.createStyledMesh(new THREE.BoxGeometry(bw, bh, 4.6), {
      slot: 'roof',
      outlineScale: 0.25,
      castShadow: false,
    });
    tower.position.set(bx, bh * 0.5, -26.5);
    stBG.add(tower);
  }

  // =========================================================================
  // 4. OUTDOOR GROUND SHELL (Open Terrace Plaza, Perimeter Stone Walls, Horizon Ridge)
  // =========================================================================
  const outdoor = new THREE.Group();
  outdoor.name = 'env_shell_outdoor_ground';

  const outFG = new THREE.Group();
  outFG.name = 'foreground';
  const outMG = new THREE.Group();
  outMG.name = 'midground';
  const outBG = new THREE.Group();
  outBG.name = 'background';
  outdoor.add(outFG, outMG, outBG);

  // Foreground low stone framing boulders outside central sightline
  for (const [rx, rz, rs] of [
    [-6.6, 4.4, 0.9],
    [6.8, 4.2, 1.05],
  ] as Array<[number, number, number]>) {
    const rock = matSys.createStyledMesh(new THREE.DodecahedronGeometry(rs, 0), {
      slot: 'architectureB',
      outlineScale: 0.55,
      edgeThresholdDeg: 24,
    });
    rock.scale.set(1.3, 0.72, 1.0);
    rock.position.set(rx, rs * 0.55, rz);
    outFG.add(rock);
  }

  // Midground circular paved plaza ring strictly at y = 0..0.02
  const plazaPad = matSys.createStyledMesh(new THREE.CylinderGeometry(7.4, 7.6, 0.02, 24), {
    slot: 'sidewalk',
    outline: false,
    castShadow: false,
  });
  plazaPad.position.set(0, 0.01, -1.4);
  outMG.add(plazaPad);

  // Low curved stone perimeter parapets & stylized cypress/monolith boundary markers
  for (const side of [-1, 1]) {
    const wall = matSys.createStyledMesh(new THREE.BoxGeometry(6.8, 0.85, 0.65), {
      slot: 'architectureA',
      outlineScale: 0.45,
      edgeThresholdDeg: 25,
    });
    wall.position.set(side * 6.8, 0.425, -6.4);
    wall.rotation.y = side * -0.24;
    outMG.add(wall);

    // Stylized sculpted tree / sentinel pillar seated flush on y = 0
    const trunk = matSys.createStyledMesh(new THREE.CylinderGeometry(0.18, 0.24, 1.8, 7), {
      slot: 'propWood',
      outlineScale: 0.6,
    });
    trunk.position.set(side * 8.8, 0.9, -4.6);
    const canopy = matSys.createStyledMesh(new THREE.ConeGeometry(1.15, 3.4, 7), {
      slot: 'actorTertiary',
      outlineScale: 0.55,
      edgeThresholdDeg: 24,
    });
    canopy.position.set(side * 8.8, 3.2, -4.6);
    outMG.add(trunk, canopy);
  }

  // Far background mountain / mesa ridge receding into atmospheric depth fog
  const ridgeSpecs: Array<[number, number, number, number]> = [
    [-19, 9.5, 11.5, -28],
    [-6.5, 12.0, 12.5, -31],
    [7.5, 10.2, 11.8, -30],
    [20, 8.8, 10.5, -28],
  ];
  for (const [rx, rh, rr, rz] of ridgeSpecs) {
    const peak = matSys.createStyledMesh(new THREE.ConeGeometry(rr, rh, 5), {
      slot: 'roof',
      outlineScale: 0.24,
      castShadow: false,
    });
    peak.rotation.y = 0.4;
    peak.position.set(rx, rh * 0.5, rz);
    outBG.add(peak);
  }

  return {
    corridor,
    room,
    street,
    outdoor_ground: outdoor,
  };
}
