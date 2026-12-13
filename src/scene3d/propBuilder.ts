import * as THREE from 'three';
import type { PropKind } from '../types/story3d';
import type { ChannelMaterialSystem, MaterialSlot } from './celMaterials';
import {
  isCulinaryPropKind,
  spawnCulinaryPropByName,
  type CulinaryPropOptions,
  type CulinaryPropRig,
} from '../styles/moroccan-kitchen-stopmo/propEngine';

export interface PropRig3D {
  kind: PropKind;
  root: THREE.Group;
  animatedBars?: Array<{ mesh: THREE.Mesh; baseHeight: number; targetHeight: number }>;
  flameMesh?: THREE.Mesh;
  innerFlameMesh?: THREE.Mesh;
  culinaryRig?: CulinaryPropRig;
}

/** Helper to assemble a framed, cleated wooden shipping crate with recessed core, corner posts & diagonal brace. */
function buildFramedCrate(
  w: number,
  h: number,
  d: number,
  bodySlot: MaterialSlot,
  matSys: ChannelMaterialSystem
): THREE.Group {
  const g = new THREE.Group();

  // Recessed inner crate core
  const core = matSys.createStyledMesh(new THREE.BoxGeometry(w * 0.92, h * 0.92, d * 0.92), {
    slot: bodySlot,
    outlineScale: 0.7,
    edgeThresholdDeg: 28,
  });
  core.position.y = h * 0.5;
  g.add(core);

  // Top & bottom frame rims
  const rimH = Math.max(0.06, h * 0.11);
  for (const ry of [rimH * 0.5, h - rimH * 0.5]) {
    const rim = matSys.createStyledMesh(new THREE.BoxGeometry(w, rimH, d), {
      slot: bodySlot,
      outlineScale: 0.72,
      edgeThresholdDeg: 28,
    });
    rim.position.y = ry;
    g.add(rim);
  }

  // 4 Corner cleats
  const postW = Math.max(0.07, Math.min(w, d) * 0.12);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const cleat = matSys.createStyledMesh(new THREE.BoxGeometry(postW, h, postW), {
        slot: 'propMetal',
        outline: false,
      });
      cleat.position.set(sx * (w * 0.5 - postW * 0.45), h * 0.5, sz * (d * 0.5 - postW * 0.45));
      g.add(cleat);
    }
  }

  // Front & back diagonal timber cross-braces
  const diagLen = Math.hypot(w * 0.78, h * 0.74);
  const diagAngle = Math.atan2(h * 0.74, w * 0.78);
  for (const sz of [-1, 1]) {
    const brace = matSys.createStyledMesh(new THREE.BoxGeometry(diagLen, 0.065, 0.04), {
      slot: bodySlot,
      outline: false,
    });
    brace.position.set(0, h * 0.5, sz * (d * 0.48));
    brace.rotation.z = sz * diagAngle;
    g.add(brace);
  }

  // Iron reinforcing center strap
  const strap = matSys.createStyledMesh(new THREE.BoxGeometry(w + 0.04, 0.055, d + 0.04), {
    slot: 'propMetal',
    outline: false,
  });
  strap.position.y = h * 0.52;
  g.add(strap);

  return g;
}

/**
 * Composite Multi-Part Grounded 3D Prop Builder.
 * Every prop assembly's root pivot sits strictly at bottom-center `y = 0` with a grounded contact shadow disc.
 */
export function buildProp3D(
  kind: PropKind,
  matSys: ChannelMaterialSystem,
  culinaryOptions?: CulinaryPropOptions
): PropRig3D {
  const root = new THREE.Group();
  const rig: PropRig3D = { kind, root };

  // Delegate Moroccan cookware & food props to the registered Cookware & Food Prop Engine
  if (isCulinaryPropKind(kind)) {
    const culinary = spawnCulinaryPropByName(kind, culinaryOptions);
    root.add(culinary.root);
    rig.culinaryRig = culinary;
    return rig;
  }

  switch (kind) {
    case 'crates': {
      const mainCrate = buildFramedCrate(1.14, 0.96, 1.04, 'propWood', matSys);
      root.add(mainCrate);

      const sideCrate = buildFramedCrate(0.84, 0.74, 0.84, 'propWood', matSys);
      sideCrate.position.set(0.96, 0, 0.22);
      sideCrate.rotation.y = 0.26;
      root.add(sideCrate);

      // Accent supply chest seated cleanly atop mainCrate at y = 0.96
      const topChest = buildFramedCrate(0.7, 0.56, 0.66, 'accent', matSys);
      topChest.position.set(0.06, 0.96, -0.04);
      topChest.rotation.y = -0.18;
      root.add(topChest);

      // Small iron padlock clasp on top chest
      const lock = matSys.createStyledMesh(new THREE.BoxGeometry(0.11, 0.14, 0.05), {
        slot: 'propMetal',
        outline: false,
      });
      lock.position.set(0.06, 0.96 + 0.32, 0.3);
      lock.rotation.y = -0.18;
      root.add(lock);

      root.add(matSys.createContactShadow(1.42, 0.98));
      break;
    }

    case 'streetlamp': {
      // Stepped octagonal cast-iron pedestal plinth
      const baseFoot = matSys.createStyledMesh(new THREE.CylinderGeometry(0.26, 0.34, 0.16, 8), {
        slot: 'propMetal',
        outlineScale: 0.78,
        edgeThresholdDeg: 26,
      });
      baseFoot.position.y = 0.08;
      root.add(baseFoot);

      const flutedBase = matSys.createStyledMesh(
        new THREE.CylinderGeometry(0.15, 0.24, 0.66, 8),
        {
          slot: 'propMetal',
          outlineScale: 0.78,
          edgeThresholdDeg: 26,
        }
      );
      flutedBase.position.y = 0.16 + 0.33;
      root.add(flutedBase);

      const collarRing = matSys.createStyledMesh(
        new THREE.CylinderGeometry(0.19, 0.17, 0.1, 8),
        { slot: 'accent', outline: false }
      );
      collarRing.position.y = 0.86;
      root.add(collarRing);

      // Tapered lamp column
      const post = matSys.createStyledMesh(new THREE.CylinderGeometry(0.062, 0.11, 3.2, 8), {
        slot: 'propMetal',
        outlineScale: 0.78,
      });
      post.position.y = 0.86 + 1.6;
      root.add(post);

      // Ornamental ladder rest bar & neck molding
      const crossBar = matSys.createStyledMesh(new THREE.BoxGeometry(0.64, 0.055, 0.055), {
        slot: 'propMetal',
        outline: false,
      });
      crossBar.position.y = 3.74;
      root.add(crossBar);

      for (const sx of [-0.32, 0.32]) {
        const knob = matSys.createStyledMesh(new THREE.SphereGeometry(0.045, 6, 6), {
          slot: 'accent',
          outline: false,
        });
        knob.position.set(sx, 3.74, 0);
        root.add(knob);
      }

      // Caged hexagonal glass lantern housing with vertical mullions
      const gallery = matSys.createStyledMesh(new THREE.CylinderGeometry(0.24, 0.11, 0.16, 6), {
        slot: 'propMetal',
        outlineScale: 0.8,
      });
      gallery.position.y = 4.14;
      root.add(gallery);

      const glass = matSys.createStyledMesh(new THREE.CylinderGeometry(0.24, 0.15, 0.54, 6), {
        slot: 'windowGlow',
        outlineScale: 0.84,
        edgeThresholdDeg: 26,
        castShadow: false,
      });
      glass.position.y = 4.49;
      root.add(glass);

      for (let i = 0; i < 6; i++) {
        const ang = (i / 6) * Math.PI * 2;
        const mullion = matSys.createStyledMesh(
          new THREE.CylinderGeometry(0.014, 0.014, 0.58, 5),
          { slot: 'propMetal', outline: false }
        );
        mullion.position.set(Math.cos(ang) * 0.21, 4.49, Math.sin(ang) * 0.21);
        mullion.rotation.z = -Math.cos(ang) * 0.14;
        mullion.rotation.x = Math.sin(ang) * 0.14;
        root.add(mullion);
      }

      const cap = matSys.createStyledMesh(new THREE.ConeGeometry(0.34, 0.28, 6), {
        slot: 'propMetal',
        outlineScale: 0.8,
        edgeThresholdDeg: 26,
      });
      cap.position.y = 4.88;
      root.add(cap);

      const finial = matSys.createStyledMesh(new THREE.ConeGeometry(0.055, 0.22, 6), {
        slot: 'accent',
        outline: false,
      });
      finial.position.y = 5.1;
      root.add(finial);

      root.add(matSys.createContactShadow(0.46, 0.46));
      break;
    }

    case 'obelisk': {
      // 3-tier stepped monumental plinth
      const step1 = matSys.createStyledMesh(new THREE.BoxGeometry(2.25, 0.3, 2.25), {
        slot: 'sidewalk',
        outlineScale: 0.62,
        edgeThresholdDeg: 25,
      });
      step1.position.y = 0.15;
      root.add(step1);

      const step2 = matSys.createStyledMesh(new THREE.BoxGeometry(1.72, 0.28, 1.72), {
        slot: 'architectureB',
        outlineScale: 0.64,
        edgeThresholdDeg: 25,
      });
      step2.position.y = 0.3 + 0.14;
      root.add(step2);

      const plinth = matSys.createStyledMesh(new THREE.BoxGeometry(1.26, 0.34, 1.26), {
        slot: 'architectureA',
        outlineScale: 0.64,
        edgeThresholdDeg: 25,
      });
      plinth.position.y = 0.58 + 0.17;
      root.add(plinth);

      // Tapered 4-sided shaft
      const shaft = matSys.createStyledMesh(new THREE.CylinderGeometry(0.32, 0.54, 4.25, 4), {
        slot: 'architectureA',
        outlineScale: 0.68,
        edgeThresholdDeg: 22,
      });
      shaft.rotation.y = Math.PI / 4;
      shaft.position.y = 0.92 + 2.125;
      root.add(shaft);

      // Carved bronze inscription bands
      for (const [by, bw] of [
        [2.2, 0.78],
        [3.4, 0.68],
      ] as Array<[number, number]>) {
        const band = matSys.createStyledMesh(new THREE.BoxGeometry(bw, 0.2, bw), {
          slot: 'accent',
          outlineScale: 0.7,
          edgeThresholdDeg: 25,
        });
        band.position.y = by;
        root.add(band);
      }

      const pyramidion = matSys.createStyledMesh(new THREE.ConeGeometry(0.32, 0.72, 4), {
        slot: 'windowGlow',
        outlineScale: 0.72,
        edgeThresholdDeg: 22,
      });
      pyramidion.rotation.y = Math.PI / 4;
      pyramidion.position.y = 0.92 + 4.25 + 0.36;
      root.add(pyramidion);

      root.add(matSys.createContactShadow(1.52, 1.52));
      break;
    }

    case 'brazier': {
      // Stepped base ring + 3 splayed iron tripod legs
      const baseRing = matSys.createStyledMesh(new THREE.CylinderGeometry(0.5, 0.58, 0.14, 10), {
        slot: 'propMetal',
        outlineScale: 0.75,
        edgeThresholdDeg: 26,
      });
      baseRing.position.y = 0.07;
      root.add(baseRing);

      for (let i = 0; i < 3; i++) {
        const ang = (i / 3) * Math.PI * 2;
        const leg = matSys.createStyledMesh(new THREE.BoxGeometry(0.1, 0.98, 0.12), {
          slot: 'propMetal',
          outlineScale: 0.75,
          edgeThresholdDeg: 26,
        });
        leg.position.set(Math.cos(ang) * 0.26, 0.56, Math.sin(ang) * 0.26);
        leg.rotation.y = -ang;
        leg.rotation.z = 0.2;
        root.add(leg);
      }

      const collar = matSys.createStyledMesh(new THREE.CylinderGeometry(0.28, 0.28, 0.12, 8), {
        slot: 'accent',
        outline: false,
      });
      collar.position.y = 0.54;
      root.add(collar);

      // Hammered fire bowl with rim studs
      const bowl = matSys.createStyledMesh(new THREE.CylinderGeometry(0.58, 0.28, 0.36, 8), {
        slot: 'architectureB',
        outlineScale: 0.78,
        edgeThresholdDeg: 26,
      });
      bowl.position.y = 1.12;
      root.add(bowl);

      const bowlRim = matSys.createStyledMesh(new THREE.TorusGeometry(0.56, 0.048, 6, 12), {
        slot: 'propMetal',
        outlineScale: 0.76,
      });
      bowlRim.rotation.x = Math.PI / 2;
      bowlRim.position.y = 1.3;
      root.add(bowlRim);

      // Dual-core stylized flame
      const flame = matSys.createStyledMesh(new THREE.OctahedronGeometry(0.34, 0), {
        slot: 'accent',
        outlineScale: 0.85,
        castShadow: false,
      });
      flame.scale.set(0.88, 1.5, 0.88);
      flame.position.y = 1.56;
      root.add(flame);
      rig.flameMesh = flame;

      const innerFlame = matSys.createStyledMesh(new THREE.OctahedronGeometry(0.2, 0), {
        slot: 'windowGlow',
        outline: false,
        castShadow: false,
      });
      innerFlame.scale.set(0.75, 1.3, 0.75);
      innerFlame.position.y = 1.52;
      root.add(innerFlame);
      rig.innerFlameMesh = innerFlame;

      root.add(matSys.createContactShadow(0.74, 0.74));
      break;
    }

    case 'bar_columns': {
      // Stepped display plinth + trim rail
      const plinth = matSys.createStyledMesh(new THREE.BoxGeometry(4.0, 0.22, 1.32), {
        slot: 'sidewalk',
        outlineScale: 0.6,
        edgeThresholdDeg: 26,
      });
      plinth.position.y = 0.11;
      root.add(plinth);

      const trimRail = matSys.createStyledMesh(new THREE.BoxGeometry(4.06, 0.06, 1.38), {
        slot: 'accent',
        outline: false,
      });
      trimRail.position.y = 0.22;
      root.add(trimRail);

      const barDefs: Array<{
        x: number;
        targetH: number;
        slot: 'actorPrimary' | 'actorSecondary' | 'accent' | 'windowGlow';
      }> = [
        { x: -1.28, targetH: 1.05, slot: 'actorPrimary' },
        { x: -0.43, targetH: 1.65, slot: 'actorPrimary' },
        { x: 0.43, targetH: 2.45, slot: 'actorSecondary' },
        { x: 1.28, targetH: 3.45, slot: 'accent' },
      ];

      const animatedBars: Array<{ mesh: THREE.Mesh; baseHeight: number; targetHeight: number }> = [];
      const unitGeo = new THREE.CylinderGeometry(0.34, 0.38, 1.0, 6);
      unitGeo.translate(0, 0.5, 0); // strictly bottom-anchored pivot

      for (const def of barDefs) {
        const socket = matSys.createStyledMesh(new THREE.CylinderGeometry(0.42, 0.44, 0.1, 6), {
          slot: 'propMetal',
          outline: false,
        });
        socket.position.set(def.x, 0.27, 0);
        root.add(socket);

        const bar = matSys.createStyledMesh(unitGeo, {
          slot: def.slot,
          outlineScale: 0.72,
          edgeThresholdDeg: 24,
        });
        bar.position.set(def.x, 0.28, 0);
        bar.scale.y = def.targetH;
        root.add(bar);
        animatedBars.push({
          mesh: bar,
          baseHeight: 0.42,
          targetHeight: def.targetH,
        });
      }

      rig.animatedBars = animatedBars;
      root.add(matSys.createContactShadow(2.25, 0.88));
      break;
    }

    case 'dispatch_desk': {
      // Twin side drawer pedestals seated cleanly on y = 0
      for (const sx of [-0.62, 0.62]) {
        const ped = matSys.createStyledMesh(new THREE.BoxGeometry(0.46, 0.86, 0.8), {
          slot: 'propWood',
          outlineScale: 0.72,
          edgeThresholdDeg: 26,
        });
        ped.position.set(sx, 0.43, 0);
        root.add(ped);

        for (const dy of [0.24, 0.56]) {
          const pull = matSys.createStyledMesh(new THREE.BoxGeometry(0.14, 0.035, 0.04), {
            slot: 'accent',
            outline: false,
          });
          pull.position.set(sx, dy, 0.415);
          root.add(pull);
        }
      }

      // Recessed modesty front panel
      const frontPanel = matSys.createStyledMesh(new THREE.BoxGeometry(0.84, 0.72, 0.08), {
        slot: 'propMetal',
        outline: false,
      });
      frontPanel.position.set(0, 0.42, -0.28);
      root.add(frontPanel);

      // Overhanging beveled tabletop
      const top = matSys.createStyledMesh(new THREE.BoxGeometry(1.92, 0.12, 0.98), {
        slot: 'propWood',
        outlineScale: 0.72,
        edgeThresholdDeg: 26,
      });
      top.position.y = 0.92;
      root.add(top);

      // Stacked bound dossiers + inkwell seated flush on tabletop (y = 0.98)
      const dossier1 = matSys.createStyledMesh(new THREE.BoxGeometry(0.48, 0.07, 0.36), {
        slot: 'architectureA',
        outlineScale: 0.74,
        edgeThresholdDeg: 26,
      });
      dossier1.position.set(-0.36, 0.98 + 0.035, 0.06);
      dossier1.rotation.y = 0.16;
      root.add(dossier1);

      const dossier2 = matSys.createStyledMesh(new THREE.BoxGeometry(0.42, 0.06, 0.32), {
        slot: 'accent',
        outlineScale: 0.74,
        edgeThresholdDeg: 26,
      });
      dossier2.position.set(-0.34, 0.98 + 0.1, 0.04);
      dossier2.rotation.y = -0.14;
      root.add(dossier2);

      // Articulated brass banker's lamp
      const lampBase = matSys.createStyledMesh(new THREE.CylinderGeometry(0.12, 0.16, 0.07, 8), {
        slot: 'propMetal',
        outline: false,
      });
      lampBase.position.set(0.54, 0.98 + 0.035, -0.14);
      root.add(lampBase);

      const lampArm = matSys.createStyledMesh(new THREE.CylinderGeometry(0.022, 0.026, 0.32, 6), {
        slot: 'propMetal',
        outline: false,
      });
      lampArm.position.set(0.52, 0.98 + 0.2, -0.14);
      lampArm.rotation.z = 0.22;
      root.add(lampArm);

      const lampShade = matSys.createStyledMesh(new THREE.ConeGeometry(0.21, 0.2, 8), {
        slot: 'windowGlow',
        outlineScale: 0.8,
        castShadow: false,
      });
      lampShade.position.set(0.46, 0.98 + 0.36, -0.14);
      lampShade.rotation.z = 0.18;
      root.add(lampShade);

      root.add(matSys.createContactShadow(1.22, 0.74));
      break;
    }

    case 'arch_gate': {
      // Twin molded stone piers with stepped bases and capitals
      for (const sx of [-1.4, 1.4]) {
        const plinth = matSys.createStyledMesh(new THREE.BoxGeometry(0.84, 0.34, 0.88), {
          slot: 'architectureB',
          outlineScale: 0.62,
          edgeThresholdDeg: 25,
        });
        plinth.position.set(sx, 0.17, 0);
        root.add(plinth);

        const pier = matSys.createStyledMesh(new THREE.BoxGeometry(0.62, 2.7, 0.66), {
          slot: 'architectureA',
          outlineScale: 0.62,
          edgeThresholdDeg: 25,
        });
        pier.position.set(sx, 0.34 + 1.35, 0);
        root.add(pier);

        const capital = matSys.createStyledMesh(new THREE.BoxGeometry(0.86, 0.26, 0.86), {
          slot: 'architectureB',
          outlineScale: 0.62,
          edgeThresholdDeg: 25,
        });
        capital.position.set(sx, 3.04 + 0.13, 0);
        root.add(capital);
      }

      // Segmented radial voussoir arch ring spanning the opening
      const archCount = 7;
      const archRadius = 1.28;
      for (let i = 0; i < archCount; i++) {
        const t = i / (archCount - 1);
        const theta = Math.PI - t * Math.PI;
        const isKeystone = i === 3;
        const stone = matSys.createStyledMesh(
          new THREE.BoxGeometry(
            isKeystone ? 0.54 : 0.44,
            isKeystone ? 0.64 : 0.48,
            isKeystone ? 0.78 : 0.68
          ),
          {
            slot: isKeystone ? 'accent' : 'architectureA',
            outlineScale: 0.66,
            edgeThresholdDeg: 25,
          }
        );
        stone.position.set(
          Math.cos(theta) * archRadius,
          3.18 + Math.sin(theta) * (archRadius * 0.72),
          0
        );
        stone.rotation.z = theta - Math.PI / 2;
        root.add(stone);
      }

      // Crowned cornice entablature
      const cornice = matSys.createStyledMesh(new THREE.BoxGeometry(3.86, 0.34, 0.88), {
        slot: 'architectureB',
        outlineScale: 0.6,
        edgeThresholdDeg: 25,
      });
      cornice.position.set(0, 4.38, 0);
      root.add(cornice);

      root.add(matSys.createContactShadow(1.95, 0.62));
      break;
    }
  }

  return rig;
}

/** Deterministic per-frame prop animation (bar column rise, dual-core brazier flame flicker). */
export function updateProp3D(rig: PropRig3D, setPieceProgress: number, timeSec: number): void {
  if (rig.animatedBars) {
    for (let i = 0; i < rig.animatedBars.length; i++) {
      const b = rig.animatedBars[i];
      const stagger = Math.max(0, Math.min(1, setPieceProgress * 1.25 - i * 0.1));
      const h = b.baseHeight + (b.targetHeight - b.baseHeight) * stagger;
      b.mesh.scale.y = Math.max(0.25, h);
    }
  }

  if (rig.flameMesh) {
    const pulse = 1 + Math.sin(timeSec * 8.5) * 0.12 + Math.cos(timeSec * 13.0) * 0.06;
    rig.flameMesh.scale.set(0.88 * pulse, 1.5 * pulse, 0.88 * pulse);
    rig.flameMesh.rotation.y = timeSec * 1.9;
  }
  if (rig.innerFlameMesh) {
    const pulse2 = 1 + Math.cos(timeSec * 11.2) * 0.14;
    rig.innerFlameMesh.scale.set(0.75 * pulse2, 1.3 * pulse2, 0.75 * pulse2);
    rig.innerFlameMesh.rotation.y = -timeSec * 2.6;
  }
  if (rig.culinaryRig) {
    rig.culinaryRig.update(setPieceProgress, timeSec);
  }
}
