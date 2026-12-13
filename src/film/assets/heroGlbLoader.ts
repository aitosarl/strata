import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// ============================================================================
// HERO GLB BRIDGE & MULTI-PART PROCEDURAL FALLBACKS (`src/film/assets/heroGlbLoader.ts`)
// - Wraps Three.js GLTFLoader with per-session caching
// - Strips foreign lights, enforces y = 0 bottom-center grounding (Box3.min.y)
// - Enforces albedo/reflection separation (roughness >= 0.18, envMapIntensity tuned)
// - Provides composite 3–12 part procedural fallbacks so layout/blocking & master
//   renders never block when external Blender .glb files are not yet supplied
// ============================================================================

export type HeroPropKind =
  | 'n1_engine'
  | 't15_tokamak'
  | 'ekranoplan'
  | 'energia_buran'
  | 'rotary_phone'
  | 'geiger_counter';

export interface LoadedHeroAsset {
  group: THREE.Group;
  source: 'glb' | 'procedural';
  kind: HeroPropKind;
  dispose: () => void;
}

const glbLoader = new GLTFLoader();
const parsedGlbCache = new Map<string, THREE.Group>();

function groundGroupAtYZero(group: THREE.Group): void {
  group.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(group);
  if (!box.isEmpty()) {
    const center = box.getCenter(new THREE.Vector3());
    group.position.x -= center.x;
    group.position.z -= center.z;
    group.position.y -= box.min.y;
    group.updateMatrixWorld(true);
  }
}

function disposeObjectTree(root: THREE.Object3D): void {
  const seenGeo = new Set<THREE.BufferGeometry>();
  const seenMat = new Set<THREE.Material>();
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh) {
      if (mesh.geometry && !seenGeo.has(mesh.geometry)) {
        seenGeo.add(mesh.geometry);
        mesh.geometry.dispose();
      }
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        if (m && !seenMat.has(m)) {
          seenMat.add(m);
          const std = m as THREE.MeshStandardMaterial;
          std.map?.dispose();
          std.normalMap?.dispose();
          std.roughnessMap?.dispose();
          m.dispose();
        }
      }
    }
  });
}

function createSteelMat(color: number, roughness: number, metalness: number): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness,
    envMapIntensity: 0.75,
  });
}

/** Composite 3–12 part procedural hero fallbacks (ZERO bare boxes, varied roughness/metalness). */
export function buildProceduralHeroFallback(kind: HeroPropKind): THREE.Group {
  const g = new THREE.Group();
  g.name = `hero_procedural_${kind}`;

  if (kind === 'n1_engine') {
    // Soviet N1 Block-A 30-nozzle rocket cluster silhouette
    const hullMat = createSteelMat(0x3a463c, 0.58, 0.42);
    const bellMat = createSteelMat(0x23292d, 0.28, 0.86);
    const collarMat = createSteelMat(0x784319, 0.48, 0.62);
    const accentRed = createSteelMat(0xb82424, 0.52, 0.18);

    const skirt = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 2.75, 2.8, 24), hullMat);
    skirt.position.y = 2.05;
    skirt.castShadow = true;
    skirt.receiveShadow = true;
    g.add(skirt);

    const upperStage = new THREE.Mesh(new THREE.CylinderGeometry(1.55, 2.08, 3.6, 24), hullMat);
    upperStage.position.y = 5.2;
    upperStage.castShadow = true;
    g.add(upperStage);

    const band = new THREE.Mesh(new THREE.TorusGeometry(2.08, 0.12, 10, 28), accentRed);
    band.rotation.x = Math.PI / 2;
    band.position.y = 3.45;
    g.add(band);

    const manifold = new THREE.Mesh(new THREE.TorusGeometry(2.38, 0.16, 10, 28), collarMat);
    manifold.rotation.x = Math.PI / 2;
    manifold.position.y = 0.82;
    g.add(manifold);

    // Outer 12-bell engine ring + inner 6-bell core (instanced for clean draw calls)
    const bellGeo = new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.11, 0.72),
        new THREE.Vector2(0.14, 0.52),
        new THREE.Vector2(0.24, 0.22),
        new THREE.Vector2(0.29, 0.0),
      ],
      14
    );
    const bells = new THREE.InstancedMesh(bellGeo, bellMat, 18);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      dummy.position.set(Math.cos(a) * 2.15, 0.0, Math.sin(a) * 2.15);
      dummy.scale.setScalar(1.0);
      dummy.updateMatrix();
      bells.setMatrixAt(i, dummy.matrix);
    }
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.25;
      dummy.position.set(Math.cos(a) * 0.95, 0.0, Math.sin(a) * 0.95);
      dummy.scale.setScalar(0.92);
      dummy.updateMatrix();
      bells.setMatrixAt(12 + i, dummy.matrix);
    }
    bells.instanceMatrix.needsUpdate = true;
    bells.computeBoundingSphere();
    bells.castShadow = true;
    g.add(bells);
  } else if (kind === 't15_tokamak') {
    // T-15 Superconducting Tokamak Fusion Torus + 12 Toroidal Field Coils
    const cryoMat = createSteelMat(0x225b62, 0.34, 0.72);
    const copperMat = createSteelMat(0x8e4c1d, 0.26, 0.85);
    const baseMat = createSteelMat(0x1f2622, 0.76, 0.28);
    const plasmaMat = new THREE.MeshStandardMaterial({
      color: 0xf2a700,
      emissive: 0xf2a700,
      emissiveIntensity: 1.35,
      roughness: 0.2,
      metalness: 0.1,
    });

    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.9, 0.5, 24), baseMat);
    plinth.position.y = 0.25;
    plinth.receiveShadow = true;
    g.add(plinth);

    const centralColumn = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.78, 3.2, 18), cryoMat);
    centralColumn.position.y = 2.0;
    centralColumn.castShadow = true;
    g.add(centralColumn);

    const torus = new THREE.Mesh(new THREE.TorusGeometry(1.72, 0.56, 18, 36), cryoMat);
    torus.rotation.x = Math.PI / 2;
    torus.position.y = 1.95;
    torus.castShadow = true;
    g.add(torus);

    const plasmaRing = new THREE.Mesh(new THREE.TorusGeometry(1.72, 0.14, 10, 36), plasmaMat);
    plasmaRing.rotation.x = Math.PI / 2;
    plasmaRing.position.y = 1.95;
    g.add(plasmaRing);

    const coilGeo = new THREE.TorusGeometry(0.76, 0.11, 10, 20);
    const coils = new THREE.InstancedMesh(coilGeo, copperMat, 12);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      dummy.position.set(Math.cos(a) * 1.72, 1.95, Math.sin(a) * 1.72);
      dummy.rotation.set(0, -a, 0);
      dummy.updateMatrix();
      coils.setMatrixAt(i, dummy.matrix);
    }
    coils.instanceMatrix.needsUpdate = true;
    coils.computeBoundingSphere();
    coils.castShadow = true;
    g.add(coils);
  } else if (kind === 'ekranoplan') {
    // Caspian Sea Monster / Lun-Class Ground-Effect Craft
    const hullMat = createSteelMat(0x2b3e3d, 0.44, 0.52);
    const darkMat = createSteelMat(0x161d1c, 0.30, 0.78);
    const redFin = createSteelMat(0xc42828, 0.48, 0.22);

    const fuselage = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.58, 7.6, 16), hullMat);
    fuselage.rotation.x = Math.PI / 2;
    fuselage.position.y = 0.72;
    fuselage.castShadow = true;
    g.add(fuselage);

    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.46, 1.35, 16), hullMat);
    nose.rotation.x = -Math.PI / 2;
    nose.position.set(0, 0.72, -4.45);
    g.add(nose);

    const wingShape = new THREE.Shape();
    wingShape.moveTo(-3.4, -0.9);
    wingShape.lineTo(3.4, -0.9);
    wingShape.lineTo(2.9, 1.0);
    wingShape.lineTo(-2.9, 1.0);
    wingShape.closePath();
    const wings = new THREE.Mesh(
      new THREE.ExtrudeGeometry(wingShape, { depth: 0.16, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03 }),
      hullMat
    );
    wings.rotation.x = Math.PI / 2;
    wings.position.set(0, 0.74, 0.3);
    wings.castShadow = true;
    g.add(wings);

    // 4 nose-mounted turbofan pods
    for (const sx of [-1.45, -0.82, 0.82, 1.45]) {
      const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.21, 1.25, 12), darkMat);
      pod.rotation.x = Math.PI / 2;
      pod.position.set(sx, 1.12, -2.55);
      g.add(pod);
    }

    const tailFin = new THREE.Mesh(new THREE.ExtrudeGeometry(
      new THREE.Shape([
        new THREE.Vector2(0, 0),
        new THREE.Vector2(1.4, 0),
        new THREE.Vector2(0.85, 2.05),
        new THREE.Vector2(0.15, 2.05),
      ]),
      { depth: 0.14, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02 }
    ), redFin);
    tailFin.rotation.y = Math.PI / 2;
    tailFin.position.set(-0.07, 0.9, 3.65);
    g.add(tailFin);

    const tTail = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 3.2, 10), hullMat);
    tTail.rotation.z = Math.PI / 2;
    tTail.position.set(0, 2.85, 3.0);
    g.add(tTail);
  } else if (kind === 'energia_buran') {
    const coreMat = createSteelMat(0xd4cfc2, 0.62, 0.18);
    const tileMat = createSteelMat(0x161a18, 0.45, 0.32);
    const boostMat = createSteelMat(0x383e30, 0.56, 0.42);
    const accentRed = createSteelMat(0xc92a2a, 0.48, 0.2);

    const coreTank = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.74, 6.2, 20), coreMat);
    coreTank.position.y = 3.2;
    coreTank.castShadow = true;
    g.add(coreTank);

    const coreCap = new THREE.Mesh(new THREE.SphereGeometry(0.72, 18, 12), accentRed);
    coreCap.position.y = 6.3;
    g.add(coreCap);

    for (const bx of [-1.08, 1.08]) {
      const booster = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.34, 4.4, 14), boostMat);
      booster.position.set(bx, 2.25, 0);
      booster.castShadow = true;
      g.add(booster);
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.75, 14), boostMat);
      cone.position.set(bx, 4.82, 0);
      g.add(cone);
    }

    const orbiterBody = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.46, 3.8, 14), coreMat);
    orbiterBody.position.set(0, 2.7, 0.95);
    orbiterBody.castShadow = true;
    g.add(orbiterBody);

    const heatShield = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.48, 3.6, 14, 1, false, -0.7, 1.4), tileMat);
    heatShield.position.set(0, 2.7, 0.99);
    g.add(heatShield);
  } else if (kind === 'rotary_phone') {
    // Bakelite Cold War rotary desk telephone (6 distinct parts)
    const bakelite = createSteelMat(0x141918, 0.24, 0.14);
    const brassDial = createSteelMat(0xc9963b, 0.32, 0.84);
    const dialPlate = createSteelMat(0xdad2be, 0.72, 0.05);

    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.145, 0.095, 16), bakelite);
    base.position.y = 0.048;
    base.castShadow = true;
    g.add(base);

    const cradleL = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.02, 0.045, 10), brassDial);
    cradleL.position.set(-0.055, 0.11, -0.02);
    const cradleR = cradleL.clone();
    cradleR.position.x = 0.055;
    g.add(cradleL, cradleR);

    const dialDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.012, 20), dialPlate);
    dialDisc.rotation.x = Math.PI * 0.28;
    dialDisc.position.set(0, 0.068, 0.088);
    g.add(dialDisc);

    const fingerWheel = new THREE.Mesh(new THREE.TorusGeometry(0.044, 0.008, 8, 20), brassDial);
    fingerWheel.rotation.x = Math.PI * 0.28;
    fingerWheel.position.set(0, 0.072, 0.094);
    g.add(fingerWheel);

    const handsetCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.11, 0.125, -0.015),
      new THREE.Vector3(-0.05, 0.155, -0.02),
      new THREE.Vector3(0.05, 0.155, -0.02),
      new THREE.Vector3(0.11, 0.125, -0.015),
    ]);
    const handset = new THREE.Mesh(new THREE.TubeGeometry(handsetCurve, 16, 0.018, 10, false), bakelite);
    handset.castShadow = true;
    g.add(handset);

    for (const ex of [-0.115, 0.115]) {
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.024, 0.025, 14), bakelite);
      cap.position.set(ex, 0.112, -0.012);
      g.add(cap);
    }
  } else {
    // Geiger-Muller Dosimeter / Survey Meter (5 distinct parts)
    const oliveMetal = createSteelMat(0x383e30, 0.52, 0.45);
    const darkGrip = createSteelMat(0x161a18, 0.78, 0.12);
    const dialFace = new THREE.MeshStandardMaterial({
      color: 0xe9e1cb,
      emissive: 0xf2a700,
      emissiveIntensity: 0.22,
      roughness: 0.35,
      metalness: 0.05,
    });
    const probeSteel = createSteelMat(0x7c8684, 0.24, 0.88);

    const chassisShape = new THREE.Shape();
    chassisShape.moveTo(-0.09, -0.055);
    chassisShape.lineTo(0.09, -0.055);
    chassisShape.lineTo(0.09, 0.055);
    chassisShape.lineTo(-0.09, 0.055);
    chassisShape.closePath();
    const chassis = new THREE.Mesh(
      new THREE.ExtrudeGeometry(chassisShape, {
        depth: 0.07,
        bevelEnabled: true,
        bevelThickness: 0.008,
        bevelSize: 0.008,
      }),
      oliveMetal
    );
    chassis.rotation.x = -Math.PI / 2;
    chassis.position.y = 0.008;
    chassis.castShadow = true;
    g.add(chassis);

    const gauge = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.038, 0.014, 18), dialFace);
    gauge.position.set(-0.025, 0.085, 0);
    g.add(gauge);

    const dialKnob = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.018, 0.022, 12), darkGrip);
    dialKnob.position.set(0.052, 0.09, 0.012);
    g.add(dialKnob);

    const probe = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.22, 12), probeSteel);
    probe.rotation.z = Math.PI / 2;
    probe.position.set(0.02, 0.032, 0.095);
    g.add(probe);

    const wire = new THREE.Mesh(
      new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3([
          new THREE.Vector3(0.08, 0.05, 0.04),
          new THREE.Vector3(0.13, 0.05, 0.08),
          new THREE.Vector3(0.12, 0.032, 0.095),
        ]),
        12,
        0.004,
        6,
        false
      ),
      darkGrip
    );
    g.add(wire);
  }

  groundGroupAtYZero(g);
  return g;
}

/**
 * Loads a hero `.glb` model from `glbUrl` (if provided and reachable) or seamlessly
 * returns a grounded, PBR-compliant multi-part procedural fallback.
 */
export async function loadHeroGlbOrFallback(
  kind: HeroPropKind,
  glbUrl?: string
): Promise<LoadedHeroAsset> {
  if (glbUrl && typeof fetch === 'function') {
    try {
      let cached = parsedGlbCache.get(glbUrl);
      if (!cached) {
        const res = await fetch(glbUrl);
        if (res.ok) {
          const buf = await res.arrayBuffer();
          const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => {
            glbLoader.parse(buf, '', resolve, reject);
          });
          // Strip foreign baked lights & enforce albedo/reflection PBR discipline
          const toRemove: THREE.Object3D[] = [];
          gltf.scene.traverse((obj) => {
            if ((obj as THREE.Light).isLight) {
              toRemove.push(obj);
            } else if ((obj as THREE.Mesh).isMesh) {
              const mesh = obj as THREE.Mesh;
              mesh.castShadow = true;
              mesh.receiveShadow = true;
              const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
              for (const m of mats) {
                if (m && 'roughness' in m) {
                  const std = m as THREE.MeshStandardMaterial;
                  std.roughness = Math.max(0.18, std.roughness ?? 0.5);
                  std.envMapIntensity = Math.min(0.85, std.envMapIntensity ?? 0.65);
                }
              }
            }
          });
          for (const rem of toRemove) rem.parent?.remove(rem);
          groundGroupAtYZero(gltf.scene);
          parsedGlbCache.set(glbUrl, gltf.scene);
          cached = gltf.scene;
        }
      }
      if (cached) {
        const clone = cached.clone(true);
        return {
          group: clone,
          source: 'glb',
          kind,
          dispose: () => {
            // Cached base scene owns shared geometries; clone holds no exclusive allocations
            clone.clear();
          },
        };
      }
    } catch {
      // Graceful fallback to procedural multi-part hero below
    }
  }

  const procedural = buildProceduralHeroFallback(kind);
  return {
    group: procedural,
    source: 'procedural',
    kind,
    dispose: () => disposeObjectTree(procedural),
  };
}

export function clearHeroGlbCache(): void {
  for (const scene of parsedGlbCache.values()) {
    disposeObjectTree(scene);
  }
  parsedGlbCache.clear();
}
