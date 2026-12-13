import * as THREE from 'three';
import {
  ChapterDisposer,
  mulberry32,
  addChiaroscuroRig,
  createContactShadow,
  createFacelessHoodedFigure,
  createSakkTexture,
} from './chapterDisposer';

export interface ChapterSceneHandle {
  sceneId: string;
  label: string;
  startSec: number;
  endSec: number;
  root: THREE.Group;
  update: (globalTimeSec: number, camera: THREE.PerspectiveCamera) => void;
  dispose: () => void;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * Math.max(0, Math.min(1, t));
const smooth = (t: number) => {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
};

function flatMat(
  color: number,
  roughness = 0.85,
  metalness = 0.08,
  emissive = 0x000000,
  emissiveIntensity = 0
) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness,
    emissive,
    emissiveIntensity,
    flatShading: true,
  });
}

function makeShot(
  parentScene: THREE.Scene,
  sceneId: string,
  label: string,
  startSec: number,
  endSec: number,
  buildFn: (
    root: THREE.Group,
    disposer: ChapterDisposer
  ) => (p: number, t: number, camera: THREE.PerspectiveCamera) => void
): ChapterSceneHandle {
  const disposer = new ChapterDisposer();
  const root = new THREE.Group();
  root.name = sceneId;
  const updater = buildFn(root, disposer);
  disposer.track(root);
  parentScene.add(root);
  const dur = Math.max(0.01, endSec - startSec);
  return {
    sceneId,
    label,
    startSec,
    endSec,
    root,
    update(t, camera) {
      const p = smooth((t - startSec) / dur);
      updater(p, t, camera);
    },
    dispose() {
      disposer.dispose(root);
    },
  };
}

/**
 * 24-SHOT HIGH-RETENTION CHAPTER 1 (00:00.00 -> 01:59.60 | 4.0s–6.0s per shot, ZERO static holds)
 */
export const CHAPTER_1_BUILDERS: Array<(parentScene: THREE.Scene) => ChapterSceneHandle> = [
  // SH01 [0.00 -> 5.50]: 951 CE Vast Sahara Horizon + Lone Dust Plume
  (s) =>
    makeShot(s, 'SH01_sahara_horizon_951', '01 Horizon 951', 0.0, 5.5, (root, d) => {
      addChiaroscuroRig(root, {
        keyColor: 0xffa63b,
        keyInt: 3.6,
        keyPos: [14, 5, -6],
        rimColor: 0x2f5378,
        rimInt: 1.8,
      });
      const g = new THREE.PlaneGeometry(60, 40, 24, 16);
      const pos = g.attributes.position;
      for (let i = 0; i < pos.count; i++)
        pos.setZ(i, Math.sin(pos.getX(i) * 0.25) * 0.8 + Math.cos(pos.getY(i) * 0.2) * 0.5);
      g.computeVertexNormals();
      const dunes = new THREE.Mesh(g, flatMat(0xc4894d, 0.94));
      dunes.rotation.x = -Math.PI / 2;
      root.add(dunes);
      const fig = createFacelessHoodedFigure(0x8e3b24, d);
      fig.position.set(0, 0.2, -6);
      root.add(fig);
      return (p, _t, cam) => {
        cam.fov = 30;
        cam.updateProjectionMatrix();
        fig.position.z = lerp(-6, -3.5, p);
        cam.position.set(lerp(-2.5, 0.5, p), lerp(3.8, 1.9, p), lerp(8.0, 3.2, p));
        cam.lookAt(0, 1.1, fig.position.z);
      };
    }),

  // SH02 [5.50 -> 11.20]: Awdaghust Market Alley (Low Tracking)
  (s) =>
    makeShot(s, 'SH02_awdaghust_alley', '02 Awdaghust Alley', 5.5, 11.2, (root, d) => {
      addChiaroscuroRig(root, {
        keyColor: 0xffb347,
        keyInt: 3.4,
        keyPos: [10, 11, 5],
        rimColor: 0x3b638c,
        rimInt: 1.5,
      });
      const rng = mulberry32(202);
      const ground = new THREE.Mesh(new THREE.PlaneGeometry(30, 40), flatMat(0xc89258, 0.95));
      ground.rotation.x = -Math.PI / 2;
      root.add(ground);
      for (const side of [-1, 1]) {
        for (let z = -14; z <= 4; z += 4.5) {
          const wall = new THREE.Mesh(
            new THREE.BoxGeometry(3.2, 3.4 + rng() * 1.8, 3.8),
            flatMat(0xb27542)
          );
          wall.position.set(side * 4.2, wall.geometry.parameters.height / 2, z);
          root.add(wall);
          const awn = new THREE.Mesh(
            new THREE.BoxGeometry(2.4, 0.12, 3.4),
            flatMat(side > 0 ? 0x9c3b24 : 0x264157)
          );
          awn.position.set(side * 2.2, 2.5, z);
          awn.rotation.z = side * 0.25;
          root.add(awn);
        }
      }
      const traveler = createFacelessHoodedFigure(0x8e3b24, d);
      traveler.rotation.y = Math.PI;
      root.add(traveler);
      return (p, t, cam) => {
        cam.fov = 44;
        cam.updateProjectionMatrix();
        traveler.position.set(0.2, Math.abs(Math.sin(t * 5)) * 0.05, lerp(2.5, -4.5, p));
        cam.position.set(-0.3, 1.45, traveler.position.z + 3.6);
        cam.lookAt(0.2, 1.35, traveler.position.z - 3.5);
      };
    }),

  // SH03 [11.20 -> 16.58]: Salt Slabs & Leather Pouches Unloading (Macro Side Track)
  (s) =>
    makeShot(s, 'SH03_salt_slabs_macro', '03 Salt & Pouches', 11.2, 16.58, (root, d) => {
      addChiaroscuroRig(root, {
        keyColor: 0xffcf7a,
        keyInt: 3.8,
        keyPos: [-6, 8, 5],
        rimColor: 0x4b7aa6,
        rimInt: 1.6,
      });
      const ground = new THREE.Mesh(new THREE.PlaneGeometry(16, 16), flatMat(0x8f6742, 0.95));
      ground.rotation.x = -Math.PI / 2;
      root.add(ground);
      for (let i = 0; i < 6; i++) {
        const slab = new THREE.Mesh(
          new THREE.BoxGeometry(1.1, 0.22, 0.65),
          flatMat(0xe6dfd3, 0.75)
        );
        slab.position.set(-1.2 + (i % 3) * 1.2, 0.12 + Math.floor(i / 3) * 0.24, (i % 2) * 0.4);
        slab.rotation.y = (i - 2) * 0.12;
        root.add(slab);
        root.add(
          createContactShadow(0.7, d, 0.45).translateX(slab.position.x).translateZ(slab.position.z)
        );
      }
      const pouch = new THREE.Mesh(new THREE.DodecahedronGeometry(0.45, 0), flatMat(0x5c361e, 0.88));
      pouch.position.set(1.6, 0.42, 0.4);
      root.add(pouch);
      return (p, _t, cam) => {
        cam.fov = 34;
        cam.updateProjectionMatrix();
        cam.position.set(lerp(-2.2, 2.2, p), 1.35, 3.4);
        cam.lookAt(0.2, 0.35, 0.2);
      };
    }),

  // SH04 [16.58 -> 21.50]: Merchant Crowd Parting Silhouette
  (s) =>
    makeShot(s, 'SH04_merchant_crowd', '04 Crowd Parting', 16.58, 21.5, (root, d) => {
      addChiaroscuroRig(root, {
        keyColor: 0xffa838,
        keyInt: 3.5,
        keyPos: [0, 6, -10],
        rimColor: 0xffd070,
        rimInt: 2.4,
        rimPos: [0, 4, -9],
      });
      const floor = new THREE.Mesh(new THREE.PlaneGeometry(24, 24), flatMat(0x2d241d, 0.95));
      floor.rotation.x = -Math.PI / 2;
      root.add(floor);
      const colors = [0x6e3622, 0x263e52, 0x7d582e, 0x453548];
      for (let i = 0; i < 6; i++) {
        const fig = createFacelessHoodedFigure(colors[i % colors.length], d);
        const side = i % 2 === 0 ? -1 : 1;
        fig.position.set(side * (1.1 + Math.floor(i / 2) * 0.7), 0, -i * 1.1);
        root.add(fig);
      }
      return (p, _t, cam) => {
        cam.fov = 38;
        cam.updateProjectionMatrix();
        cam.position.set(0, 1.55, lerp(4.2, 0.5, p));
        cam.lookAt(0, 1.35, -8);
      };
    }),

  // SH05 [21.50 -> 26.20]: Not a Palace, Not an Army, Not an Iron Vault
  (s) =>
    makeShot(s, 'SH05_empty_iron_vault', '05 Empty Vault', 21.5, 26.2, (root, d) => {
      addChiaroscuroRig(root, {
        keyColor: 0x5c8ab8,
        keyInt: 2.4,
        keyPos: [-5, 9, 4],
        rimColor: 0xffaa44,
        rimInt: 1.2,
      });
      const floor = new THREE.Mesh(new THREE.PlaneGeometry(18, 18), flatMat(0x141b24, 0.9));
      floor.rotation.x = -Math.PI / 2;
      root.add(floor);
      const vault = new THREE.Mesh(
        new THREE.BoxGeometry(2.6, 2.2, 2.0),
        flatMat(0x28323e, 0.55, 0.7)
      );
      vault.position.set(0, 1.1, 0);
      root.add(vault);
      const door = new THREE.Mesh(
        new THREE.BoxGeometry(1.8, 1.8, 0.18),
        flatMat(0x3a4756, 0.45, 0.8)
      );
      door.position.set(1.2, 1.1, 1.3);
      door.rotation.y = 0.85;
      root.add(door);
      root.add(createContactShadow(2.2, d, 0.65));
      return (p, _t, cam) => {
        cam.fov = 36;
        cam.updateProjectionMatrix();
        door.rotation.y = lerp(0.1, 1.15, p);
        cam.position.set(lerp(-1.5, 1.2, p), 1.6, lerp(5.5, 4.2, p));
        cam.lookAt(0, 1.05, 0);
      };
    }),

  // SH06 [26.20 -> 30.80]: Tight Macro on Linen Sleeve Opening
  (s) =>
    makeShot(s, 'SH06_linen_sleeve_macro', '06 Sleeve Macro', 26.2, 30.8, (root) => {
      addChiaroscuroRig(root, {
        keyColor: 0xffd07a,
        keyInt: 4.5,
        keyPos: [-3, 5, 3],
        rimColor: 0x3b6591,
        rimInt: 1.5,
      });
      const sleeve = new THREE.Mesh(
        new THREE.CylinderGeometry(0.45, 0.62, 1.8, 7),
        flatMat(0x9c4829, 0.9)
      );
      sleeve.rotation.z = Math.PI / 2.2;
      sleeve.position.set(-0.7, 0.6, 0);
      root.add(sleeve);
      const slip = new THREE.Mesh(
        new THREE.BoxGeometry(0.65, 0.04, 0.42),
        flatMat(0xfff1cf, 0.8, 0, 0xffd26a, 0.4)
      );
      slip.position.set(0.25, 0.55, 0.05);
      root.add(slip);
      return (p, _t, cam) => {
        cam.fov = 26;
        cam.updateProjectionMatrix();
        slip.position.x = lerp(-0.15, 0.48, p);
        cam.position.set(0.1, 1.45, lerp(2.8, 1.9, p));
        cam.lookAt(0.15, 0.55, 0);
      };
    }),

  // SH07 [30.80 -> 35.00]: Unfolding Parchment Sakk
  (s) =>
    makeShot(s, 'SH07_unfolding_sakk', '07 Sakk Unfold', 30.8, 35.0, (root, d) => {
      addChiaroscuroRig(root, {
        keyColor: 0xffd584,
        keyInt: 4.6,
        keyPos: [0, 5, 2],
        rimColor: 0x3b638c,
        rimInt: 1.2,
      });
      const tex = createSakkTexture(d, false);
      const mat = new THREE.MeshStandardMaterial({
        map: tex,
        roughness: 0.84,
        emissive: 0x261a06,
        emissiveIntensity: 0.35,
        side: THREE.DoubleSide,
      });
      const left = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.65), mat);
      left.position.set(-0.475, 0.4, 0);
      left.rotation.x = -Math.PI / 2.5;
      root.add(left);
      const hinge = new THREE.Group();
      hinge.position.set(0, 0.4, 0);
      hinge.rotation.x = -Math.PI / 2.5;
      const right = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.65), mat);
      right.position.x = 0.475;
      hinge.add(right);
      root.add(hinge);
      return (p, _t, cam) => {
        cam.fov = 25;
        cam.updateProjectionMatrix();
        hinge.rotation.y = lerp(-Math.PI * 0.85, -0.05, p);
        cam.position.set(0, lerp(2.2, 1.5, p), lerp(2.6, 1.85, p));
        cam.lookAt(0, 0.38, 0);
      };
    }),

  // SH08 [35.00 -> 39.96]: Extreme Macro Punch-In on 42,000 Dinar Seal
  (s) =>
    makeShot(s, 'SH08_42000_seal_punch', '08 42,000 Seal', 35.0, 39.96, (root, d) => {
      addChiaroscuroRig(root, {
        keyColor: 0xffc75f,
        keyInt: 5.2,
        keyPos: [-2, 4, 3],
        rimColor: 0x8f2918,
        rimInt: 1.8,
      });
      const tex = createSakkTexture(d, true);
      const card = new THREE.Mesh(
        new THREE.PlaneGeometry(2.0, 1.25),
        new THREE.MeshStandardMaterial({
          map: tex,
          roughness: 0.8,
          emissive: 0x302006,
          emissiveIntensity: 0.4,
        })
      );
      card.position.y = 0.7;
      root.add(card);
      return (p, _t, cam) => {
        cam.fov = 24;
        cam.updateProjectionMatrix();
        cam.position.set(0, 0.72, lerp(2.8, 1.75, p));
        cam.lookAt(0, 0.7, 0);
      };
    }),

  // SH09 [39.96 -> 45.00]: Single 4.25g Gold Dinar Spinning on Obsidian Plinth
  (s) =>
    makeShot(s, 'SH09_single_dinar_spin', '09 Single Dinar', 39.96, 45.0, (root, d) => {
      addChiaroscuroRig(root, {
        keyColor: 0xffe07d,
        keyInt: 5.8,
        keyPos: [3, 6, 4],
        rimColor: 0x355e8a,
        rimInt: 2.2,
      });
      const plinth = new THREE.Mesh(
        new THREE.CylinderGeometry(1.5, 1.7, 0.4, 10),
        flatMat(0x0d141f, 0.8)
      );
      plinth.position.y = -0.2;
      root.add(plinth);
      const dinar = new THREE.Mesh(
        new THREE.CylinderGeometry(0.55, 0.55, 0.1, 10),
        flatMat(0xffd23f, 0.22, 0.92, 0x3b2800, 0.3)
      );
      dinar.rotation.z = Math.PI / 2;
      dinar.position.y = 0.65;
      root.add(dinar);
      root.add(createContactShadow(0.7, d, 0.6));
      return (p, t, cam) => {
        cam.fov = 28;
        cam.updateProjectionMatrix();
        dinar.rotation.y = t * 2.8;
        cam.position.set(lerp(-1.2, 1.2, p), 1.15, lerp(3.4, 2.5, p));
        cam.lookAt(0, 0.62, 0);
      };
    }),

  // SH10 [45.00 -> 50.00]: 180kg Gold Mountain Cascade
  (s) =>
    makeShot(s, 'SH10_180kg_gold_cascade', '10 180kg Gold', 45.0, 50.0, (root, d) => {
      addChiaroscuroRig(root, {
        keyColor: 0xffd15c,
        keyInt: 6.2,
        keyPos: [4, 9, 4],
        rimColor: 0x2c4e73,
        rimInt: 2.0,
      });
      const rng = mulberry32(1010);
      const coins = new THREE.InstancedMesh(
        new THREE.CylinderGeometry(0.11, 0.11, 0.03, 6),
        flatMat(0xffcf40, 0.24, 0.9),
        1200
      );
      const dummy = new THREE.Object3D();
      for (let i = 0; i < 1200; i++) {
        const r = Math.pow(rng(), 0.55) * 2.4;
        const a = rng() * Math.PI * 2;
        const h = Math.max(0, (1 - r / 2.5) * 1.9 * rng());
        dummy.position.set(Math.cos(a) * r, h + 0.02, Math.sin(a) * r);
        dummy.rotation.set(rng() * 0.7, rng() * Math.PI, rng() * 0.7);
        dummy.updateMatrix();
        coins.setMatrixAt(i, dummy.matrix);
      }
      root.add(coins);
      root.add(createContactShadow(2.7, d, 0.65));
      return (p, _t, cam) => {
        cam.fov = 36;
        cam.updateProjectionMatrix();
        const ang = lerp(-0.5, 0.5, p);
        cam.position.set(Math.sin(ang) * 5.2, lerp(3.2, 1.8, p), Math.cos(ang) * 5.2);
        cam.lookAt(0, 0.7, 0);
      };
    }),

  // SH11 [50.00 -> 55.20]: Brass Balance Scale Slamming Down for 4g Paper
  (s) =>
    makeShot(s, 'SH11_scale_paradox_slam', '11 Scale Paradox', 50.0, 55.2, (root, d) => {
      addChiaroscuroRig(root, {
        keyColor: 0xffd466,
        keyInt: 6.0,
        keyPos: [2, 8, 5],
        rimColor: 0x2a4f78,
        rimInt: 2.2,
      });
      const brass = flatMat(0xd9a441, 0.3, 0.85);
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.3, 3.0, 8), brass);
      pillar.position.y = 1.5;
      root.add(pillar);
      const beam = new THREE.Group();
      beam.position.y = 2.95;
      beam.add(new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.12, 0.14), brass));
      const leftPan = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.5, 0.12, 8), brass);
      leftPan.position.set(-1.65, -1.2, 0);
      beam.add(leftPan);
      const paper = new THREE.Mesh(
        new THREE.BoxGeometry(0.55, 0.03, 0.38),
        flatMat(0xfff4d6, 0.7, 0, 0xffd25a, 0.85)
      );
      paper.position.set(-1.65, -1.1, 0);
      beam.add(paper);
      const rightPan = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.65, 0.14, 8), brass);
      rightPan.position.set(1.65, -1.2, 0);
      beam.add(rightPan);
      const goldBlock = new THREE.Mesh(
        new THREE.ConeGeometry(0.8, 0.9, 6),
        flatMat(0xffcf40, 0.25, 0.9)
      );
      goldBlock.position.set(1.65, -0.7, 0);
      beam.add(goldBlock);
      root.add(beam);
      root.add(createContactShadow(1.4, d, 0.6));
      return (p, _t, cam) => {
        cam.fov = 34;
        cam.updateProjectionMatrix();
        beam.rotation.z = lerp(-0.22, 0.28, smooth(p * 1.25));
        cam.position.set(0, 2.2, lerp(6.2, 4.9, p));
        cam.lookAt(0, 1.75, 0);
      };
    }),

  // SH12 [55.20 -> 60.00]: Morocco-to-Iraq Silhouette Map Flash
  (s) =>
    makeShot(s, 'SH12_morocco_to_iraq_arc', '12 West-to-East Arc', 55.2, 60.0, (root) => {
      addChiaroscuroRig(root, {
        keyColor: 0xffbd66,
        keyInt: 2.5,
        keyPos: [0, 10, 4],
        rimColor: 0x2c5680,
        rimInt: 1.8,
      });
      const slab = new THREE.Mesh(new THREE.BoxGeometry(16, 0.3, 8), flatMat(0x162230, 0.9));
      root.add(slab);
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-5.5, 0.3, 0.8),
        new THREE.Vector3(0, 2.2, -0.5),
        new THREE.Vector3(5.5, 0.3, -0.6),
      ]);
      root.add(
        new THREE.Mesh(
          new THREE.TubeGeometry(curve, 36, 0.1, 6, false),
          flatMat(0xffd43b, 0.4, 0.5, 0xffaa00, 1.4)
        )
      );
      return (p, _t, cam) => {
        cam.fov = 40;
        cam.updateProjectionMatrix();
        cam.position.set(lerp(-4.5, 4.5, p), 5.5, 8.5);
        cam.lookAt(lerp(-2.5, 3.0, p), 0.6, 0);
      };
    }),

  // SH13 [60.00 -> 65.00]: Baghdad Abbasid Domes Skyline at Twilight
  (s) =>
    makeShot(s, 'SH13_baghdad_domes', '13 Baghdad Domes', 60.0, 65.0, (root) => {
      addChiaroscuroRig(root, {
        keyColor: 0x4b7aa8,
        keyInt: 2.2,
        keyPos: [-8, 10, -4],
        rimColor: 0xffa640,
        rimInt: 2.0,
        rimPos: [6, 3, -8],
      });
      const base = new THREE.Mesh(new THREE.PlaneGeometry(36, 24), flatMat(0x131d29, 0.95));
      base.rotation.x = -Math.PI / 2;
      root.add(base);
      for (let i = -2; i <= 2; i++) {
        const h = 2.6 + (2 - Math.abs(i)) * 1.1;
        const bld = new THREE.Mesh(new THREE.BoxGeometry(2.6, h, 2.6), flatMat(0x233344));
        bld.position.set(i * 3.2, h / 2, -4);
        root.add(bld);
        const dome = new THREE.Mesh(
          new THREE.SphereGeometry(1.1, 8, 6, 0, Math.PI * 2, 0, Math.PI / 2),
          flatMat(0x3a5a75, 0.5, 0.3)
        );
        dome.position.set(i * 3.2, h, -4);
        root.add(dome);
      }
      return (p, _t, cam) => {
        cam.fov = 38;
        cam.updateProjectionMatrix();
        cam.position.set(lerp(-3, 3, p), 2.2, 8.5);
        cam.lookAt(0, 2.5, -4);
      };
    }),

  // SH14 [65.00 -> 69.80]: Ibn Hawqal's Open Chronicle Page (OTS)
  (s) =>
    makeShot(s, 'SH14_ibn_hawqal_chronicle', '14 Chronicle OTS', 65.0, 69.8, (root, d) => {
      addChiaroscuroRig(root, {
        keyColor: 0xff9e3d,
        keyInt: 4.0,
        keyPos: [2, 4, 2],
        rimColor: 0x355c82,
        rimInt: 1.2,
      });
      const desk = new THREE.Mesh(new THREE.BoxGeometry(5, 0.2, 3), flatMat(0x2e1e14));
      desk.position.y = -0.1;
      root.add(desk);
      const bookL = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.08, 1.4), flatMat(0xebd9b7));
      bookL.position.set(-0.56, 0.06, 0);
      bookL.rotation.z = -0.06;
      root.add(bookL);
      const bookR = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.08, 1.4), flatMat(0xebd9b7));
      bookR.position.set(0.56, 0.06, 0);
      bookR.rotation.z = 0.06;
      root.add(bookR);
      const ink = new THREE.Mesh(
        new THREE.CylinderGeometry(0.12, 0.15, 0.22, 6),
        flatMat(0xc48b35, 0.35, 0.8)
      );
      ink.position.set(1.45, 0.11, -0.35);
      root.add(ink);
      root.add(createContactShadow(0.25, d, 0.5).translateX(1.45).translateZ(-0.35));
      return (p, _t, cam) => {
        cam.fov = 32;
        cam.updateProjectionMatrix();
        cam.position.set(lerp(-0.4, 0.3, p), lerp(2.1, 1.55, p), lerp(2.6, 1.9, p));
        cam.lookAt(0.1, 0.1, 0);
      };
    }),

  // SH15 [69.80 -> 74.00]: Three Faceless Baghdad Scholars in Disbelief
  (s) =>
    makeShot(s, 'SH15_baghdad_skeptics', '15 Skeptics', 69.8, 74.0, (root, d) => {
      addChiaroscuroRig(root, {
        keyColor: 0x3b6591,
        keyInt: 1.8,
        keyPos: [-6, 8, 4],
        rimColor: 0xff932e,
        rimInt: 2.8,
        rimPos: [0, 1.5, 1.5],
      });
      const lamp = new THREE.PointLight(0xff8c24, 6.0, 9, 2);
      lamp.position.set(0, 1.2, 0.2);
      lamp.userData.dynamicIntensity = true;
      lamp.userData.lightRole = 'rim';
      root.add(lamp);
      const floor = new THREE.Mesh(new THREE.PlaneGeometry(16, 16), flatMat(0x1a2530));
      floor.rotation.x = -Math.PI / 2;
      root.add(floor);
      [
        [-1.3, -0.4],
        [0, -1.2],
        [1.3, -0.4],
      ].forEach(([x, z], i) => {
        const f = createFacelessHoodedFigure(i === 1 ? 0x2b4961 : 0x47364f, d);
        f.position.set(x, 0, z);
        f.lookAt(0, 0, 1);
        root.add(f);
      });
      return (p, t, cam) => {
        cam.fov = 35;
        cam.updateProjectionMatrix();
        lamp.intensity = 5.6 + Math.sin(t * 9) * 0.6;
        cam.position.set(lerp(-1.4, 1.4, p), 1.55, 3.8);
        cam.lookAt(0, 1.25, -0.6);
      };
    }),

  // SH16 [74.00 -> 78.05]: Sijilmasa Three-Arched Gate Glowing Amber
  (s) =>
    makeShot(s, 'SH16_sijilmasa_gate_amber', '16 Sijilmasa Gate', 74.0, 78.05, (root) => {
      addChiaroscuroRig(root, {
        keyColor: 0xffae42,
        keyInt: 3.8,
        keyPos: [8, 7, 8],
        rimColor: 0x2b5078,
        rimInt: 1.8,
      });
      const ground = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), flatMat(0xb8844c, 0.95));
      ground.rotation.x = -Math.PI / 2;
      root.add(ground);
      const mat = flatMat(0xc48249, 0.9);
      [-3.2, -1.1, 1.1, 3.2].forEach((x) => {
        const pier = new THREE.Mesh(new THREE.BoxGeometry(0.9, 3.8, 1.2), mat);
        pier.position.set(x, 1.9, 0);
        root.add(pier);
      });
      const lintel = new THREE.Mesh(new THREE.BoxGeometry(7.8, 1.1, 1.3), mat);
      lintel.position.set(0, 4.2, 0);
      root.add(lintel);
      return (p, _t, cam) => {
        cam.fov = 36;
        cam.updateProjectionMatrix();
        cam.position.set(0, lerp(1.5, 2.2, p), lerp(10.5, 7.2, p));
        cam.lookAt(0, 2.3, 0);
      };
    }),

  // SH17 [78.05 -> 83.20]: Void Question — Glowing Paper Floating in Darkness
  (s) =>
    makeShot(s, 'SH17_void_paper_question', '17 Void Paper', 78.05, 83.2, (root) => {
      addChiaroscuroRig(root, {
        keyColor: 0xffd573,
        keyInt: 4.5,
        keyPos: [2, 4, 4],
        rimColor: 0x2d5885,
        rimInt: 1.8,
      });
      const paper = new THREE.Mesh(
        new THREE.PlaneGeometry(1.1, 1.5),
        flatMat(0xfff4d6, 0.75, 0, 0xffd066, 0.55)
      );
      paper.position.y = 1.2;
      root.add(paper);
      return (p, t, cam) => {
        cam.fov = 32;
        cam.updateProjectionMatrix();
        paper.rotation.y = Math.sin(t * 1.4) * 0.35;
        paper.position.y = 1.2 + Math.sin(t * 2.2) * 0.08;
        cam.position.set(0, 1.2, lerp(4.2, 2.9, p));
        cam.lookAt(0, 1.2, 0);
      };
    }),

  // SH18 [83.20 -> 88.40]: No Banks, No Police — Empty Stone Counter
  (s) =>
    makeShot(s, 'SH18_no_banks_counter', '18 No Banks', 83.2, 88.4, (root, d) => {
      addChiaroscuroRig(root, {
        keyColor: 0x5c8ab8,
        keyInt: 2.6,
        keyPos: [-6, 8, 5],
        rimColor: 0xffa640,
        rimInt: 1.0,
      });
      const counter = new THREE.Mesh(new THREE.BoxGeometry(5.5, 1.1, 1.2), flatMat(0x24303d));
      counter.position.y = 0.55;
      root.add(counter);
      const barMat = flatMat(0x141a22, 0.4, 0.85);
      for (let x = -2.2; x <= 2.2; x += 0.55) {
        const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.2, 6), barMat);
        bar.position.set(x, 2.1, 0);
        root.add(bar);
      }
      root.add(createContactShadow(3.0, d, 0.55));
      return (p, _t, cam) => {
        cam.fov = 36;
        cam.updateProjectionMatrix();
        cam.position.set(lerp(-2.4, 2.4, p), 1.65, 5.2);
        cam.lookAt(0, 1.4, 0);
      };
    }),

  // SH19 [88.40 -> 93.60]: Lawless Sahara Dusk Ridge
  (s) =>
    makeShot(s, 'SH19_lawless_ridge_dusk', '19 Lawless Ridge', 88.4, 93.6, (root) => {
      addChiaroscuroRig(root, {
        keyColor: 0x3b638f,
        keyInt: 2.2,
        keyPos: [-10, 6, -6],
        rimColor: 0xff8c38,
        rimInt: 2.2,
        rimPos: [8, 2, -10],
      });
      const g = new THREE.PlaneGeometry(40, 30, 18, 14);
      const pos = g.attributes.position;
      for (let i = 0; i < pos.count; i++) pos.setZ(i, Math.cos(pos.getX(i) * 0.22) * 1.1);
      g.computeVertexNormals();
      const sand = new THREE.Mesh(g, flatMat(0x524034, 0.95));
      sand.rotation.x = -Math.PI / 2;
      root.add(sand);
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.4, 0.18), flatMat(0x3b2a1e));
      post.position.set(0.5, 0.6, 0);
      post.rotation.z = 0.28;
      root.add(post);
      return (p, _t, cam) => {
        cam.fov = 42;
        cam.updateProjectionMatrix();
        cam.position.set(lerp(2.2, -1.8, p), 1.3, 5.6);
        cam.lookAt(0, 0.8, -3);
      };
    }),

  // SH20 [93.60 -> 98.80]: Raw Gold Nuggets vs. Glowing Paper Split
  (s) =>
    makeShot(s, 'SH20_gold_vs_paper_split', '20 Gold vs Paper', 93.6, 98.8, (root, d) => {
      addChiaroscuroRig(root, {
        keyColor: 0xffd25a,
        keyInt: 5.5,
        keyPos: [0, 7, 4],
        rimColor: 0x2c527a,
        rimInt: 1.8,
      });
      const rng = mulberry32(2020);
      for (let i = 0; i < 14; i++) {
        const nug = new THREE.Mesh(
          new THREE.DodecahedronGeometry(0.18 + rng() * 0.14, 0),
          flatMat(0xffcc33, 0.25, 0.9)
        );
        nug.position.set(-1.3 + (rng() - 0.5) * 0.9, 0.18 + rng() * 0.45, (rng() - 0.5) * 0.8);
        root.add(nug);
      }
      const paper = new THREE.Mesh(
        new THREE.BoxGeometry(0.85, 0.03, 0.55),
        flatMat(0xfff3d4, 0.7, 0, 0xffd26a, 0.75)
      );
      paper.position.set(1.25, 0.25, 0);
      paper.rotation.y = -0.22;
      root.add(paper);
      root.add(createContactShadow(1.1, d, 0.5).translateX(-1.3));
      root.add(createContactShadow(0.7, d, 0.45).translateX(1.25));
      return (p, _t, cam) => {
        cam.fov = 30;
        cam.updateProjectionMatrix();
        cam.position.set(lerp(-0.6, 0.6, p), 1.8, lerp(4.6, 3.6, p));
        cam.lookAt(0, 0.25, 0);
      };
    }),

  // SH21 [98.80 -> 104.00]: 1,600km Sahara Golden Route Flyover
  (s) =>
    makeShot(s, 'SH21_sahara_route_flyover', '21 1600km Route', 98.8, 104.0, (root) => {
      addChiaroscuroRig(root, {
        keyColor: 0xffaa44,
        keyInt: 2.4,
        keyPos: [-8, 8, 4],
        rimColor: 0x284d73,
        rimInt: 1.8,
      });
      const rng = mulberry32(2121);
      const g = new THREE.PlaneGeometry(24, 30, 22, 26);
      const pos = g.attributes.position;
      for (let i = 0; i < pos.count; i++)
        pos.setZ(i, Math.sin(pos.getX(i) * 0.4) * 0.5 + rng() * 0.22);
      g.computeVertexNormals();
      const map = new THREE.Mesh(g, flatMat(0x162230, 0.92));
      map.rotation.x = -Math.PI / 2;
      root.add(map);
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-3.5, 0.5, 9),
        new THREE.Vector3(0, 0.6, 0),
        new THREE.Vector3(3.2, 0.65, -9),
      ]);
      root.add(
        new THREE.Mesh(
          new THREE.TubeGeometry(curve, 36, 0.14, 6, false),
          flatMat(0xffd43b, 0.35, 0.5, 0xffaa00, 1.5)
        )
      );
      return (p, _t, cam) => {
        cam.fov = 44;
        cam.updateProjectionMatrix();
        const pt = curve.getPoint(p);
        cam.position.set(pt.x - 3.2, 5.2, pt.z + 6.5);
        cam.lookAt(pt.x, 0.4, pt.z - 2.0);
      };
    }),

  // SH22 [104.00 -> 109.20]: Rising Golden Citadel of Sijilmasa (Wadi Ziz)
  (s) =>
    makeShot(s, 'SH22_sijilmasa_citadel_rise', '22 Rising City', 104.0, 109.2, (root) => {
      addChiaroscuroRig(root, {
        keyColor: 0xffb84d,
        keyInt: 3.6,
        keyPos: [10, 9, 6],
        rimColor: 0x2f5a85,
        rimInt: 1.8,
      });
      const ground = new THREE.Mesh(new THREE.PlaneGeometry(32, 32), flatMat(0xba844b, 0.95));
      ground.rotation.x = -Math.PI / 2;
      root.add(ground);
      const city = new THREE.Group();
      for (let i = -3; i <= 3; i++) {
        const h = 2.0 + (3 - Math.abs(i)) * 0.85;
        const t = new THREE.Mesh(new THREE.BoxGeometry(1.5, h, 1.5), flatMat(0xc98349));
        t.position.set(i * 1.9, h / 2, -2);
        city.add(t);
      }
      root.add(city);
      return (p, _t, cam) => {
        cam.fov = 38;
        cam.updateProjectionMatrix();
        city.position.y = lerp(-0.6, 0, p);
        cam.position.set(0, lerp(1.2, 3.8, p), lerp(11.5, 8.8, p));
        cam.lookAt(0, 2.0, -2);
      };
    }),

  // SH23 [109.20 -> 114.20]: Medieval Ledger Eclipsing Europe
  (s) =>
    makeShot(s, 'SH23_before_europe_ledger', '23 Before Europe', 109.2, 114.2, (root, d) => {
      addChiaroscuroRig(root, {
        keyColor: 0xffd066,
        keyInt: 4.2,
        keyPos: [4, 7, 5],
        rimColor: 0x355e8a,
        rimInt: 2.0,
      });
      const dinar = new THREE.Mesh(
        new THREE.CylinderGeometry(1.4, 1.4, 0.16, 10),
        flatMat(0xffcf40, 0.25, 0.9, 0x3b2800, 0.35)
      );
      dinar.rotation.x = Math.PI / 2;
      dinar.position.set(0, 1.5, 0);
      root.add(dinar);
      const shadowDisc = new THREE.Mesh(
        new THREE.CylinderGeometry(1.1, 1.1, 0.12, 10),
        flatMat(0x1c2836, 0.8)
      );
      shadowDisc.rotation.x = Math.PI / 2;
      shadowDisc.position.set(0.8, 1.5, -0.8);
      root.add(shadowDisc);
      root.add(createContactShadow(1.6, d, 0.5));
      return (p, _t, cam) => {
        cam.fov = 32;
        cam.updateProjectionMatrix();
        dinar.rotation.z = lerp(-0.3, 0.4, p);
        shadowDisc.position.x = lerp(1.6, 0.4, p);
        cam.position.set(0, 1.5, lerp(5.4, 4.2, p));
        cam.lookAt(0, 1.5, 0);
      };
    }),

  // SH24 [114.20 -> 119.60]: Jarring Cut to 2025 Rubbish Mound -> Subterranean Gold Glint
  (s) =>
    makeShot(s, 'SH24_2025_rubbish_to_gold', '24 2025 Glint', 114.2, 119.6, (root) => {
      addChiaroscuroRig(root, {
        keyColor: 0xd9e2eb,
        keyInt: 2.6,
        keyPos: [2, 10, 4],
        rimColor: 0xffc83b,
        rimInt: 3.5,
        rimPos: [0, -2.5, 2],
      });
      // Bleached surface with trash silhouettes
      const surface = new THREE.Mesh(new THREE.BoxGeometry(14, 0.4, 8), flatMat(0x9e978b, 0.95));
      surface.position.y = 0;
      root.add(surface);
      for (let i = -2; i <= 2; i++) {
        const trash = new THREE.Mesh(
          new THREE.DodecahedronGeometry(0.32, 0),
          flatMat(i % 2 === 0 ? 0x6f7b85 : 0xc4c9cf, 0.9)
        );
        trash.position.set(i * 1.4, 0.35, 0.4);
        root.add(trash);
      }
      // Dark subterranean strata + buried glowing gold glint
      const earth = new THREE.Mesh(new THREE.BoxGeometry(14, 4.5, 6), flatMat(0x141210, 0.98));
      earth.position.set(0, -2.45, -1.2);
      root.add(earth);
      const mould = new THREE.Mesh(
        new THREE.CylinderGeometry(0.7, 0.7, 0.25, 8),
        flatMat(0x9e5232, 0.9)
      );
      mould.rotation.x = Math.PI / 2.2;
      mould.position.set(0, -2.8, 1.85);
      root.add(mould);
      const goldCore = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.22, 0),
        flatMat(0xffd43b, 0.15, 0.95, 0xffb800, 2.2)
      );
      goldCore.position.set(0, -2.8, 2.0);
      root.add(goldCore);
      return (p, _t, cam) => {
        cam.fov = 36;
        cam.updateProjectionMatrix();
        // Camera plunges from surface trash straight down into buried gold glint
        cam.position.set(0, lerp(1.1, -2.6, p), lerp(5.4, 4.0, p));
        cam.lookAt(0, lerp(0.2, -2.8, p), 1.5);
      };
    }),
];
