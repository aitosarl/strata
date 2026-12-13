import * as THREE from 'three';
import type { ChannelPalette } from '../types/story3d';
import { createSeededRng } from '../ink_engine/prng';

/**
 * Flag-gated Midground Volumetric Atmosphere (seeded light shafts + drifting dust motes)
 * and 3-Plane Parallax Background Skyline Cards at distinct Z depths.
 * Zero per-frame allocations, 100% procedural, full GPU disposal.
 */
export class DepthAtmosphereLayer3D {
  public readonly root: THREE.Group;
  private readonly atmosphereGroup: THREE.Group;
  private readonly parallaxGroup: THREE.Group;

  private readonly shaftMat: THREE.MeshBasicMaterial;
  private readonly moteGeo: THREE.BufferGeometry;
  private readonly moteMat: THREE.PointsMaterial;
  private readonly moteBasePos: Float32Array;
  private readonly motePositions: Float32Array;
  private readonly motePhases: Float32Array;

  private readonly parallaxCards: Array<{
    mesh: THREE.Mesh;
    baseZ: number;
    parallaxFactor: number;
    material: THREE.MeshBasicMaterial;
  }> = [];

  private readonly geometries: THREE.BufferGeometry[] = [];
  private disposed = false;

  constructor(seed = 202612) {
    this.root = new THREE.Group();
    this.root.name = 'DepthAtmosphereAndParallaxLayer';
    this.atmosphereGroup = new THREE.Group();
    this.parallaxGroup = new THREE.Group();
    this.root.add(this.atmosphereGroup, this.parallaxGroup);

    const rng = createSeededRng(seed, 'depthAtmosphere');

    // 1. Midground Volumetric Light Shafts (3 tilted additive translucent planes)
    this.shaftMat = new THREE.MeshBasicMaterial({
      color: 0xffd79a,
      transparent: true,
      opacity: 0.075,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    const shaftGeo = new THREE.PlaneGeometry(3.2, 13.5);
    this.geometries.push(shaftGeo);
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(shaftGeo, this.shaftMat);
      m.position.set(-4.5 + i * 4.5, 5.2, -3.5 - i * 2.2);
      m.rotation.z = -0.24;
      m.rotation.y = (i - 1) * 0.16;
      this.atmosphereGroup.add(m);
    }

    // 2. Seeded Midground Dust Motes (240 lightweight points)
    const moteCount = 240;
    const posAttr = new THREE.Float32BufferAttribute(new Float32Array(moteCount * 3), 3);
    this.motePositions = posAttr.array as Float32Array;
    this.moteBasePos = new Float32Array(moteCount * 3);
    this.motePhases = new Float32Array(moteCount);

    for (let i = 0; i < moteCount; i++) {
      const x = (rng() - 0.5) * 18;
      const y = 0.45 + rng() * 6.5;
      const z = -10 + rng() * 14;
      this.moteBasePos[i * 3] = x;
      this.moteBasePos[i * 3 + 1] = y;
      this.moteBasePos[i * 3 + 2] = z;
      this.motePositions[i * 3] = x;
      this.motePositions[i * 3 + 1] = y;
      this.motePositions[i * 3 + 2] = z;
      this.motePhases[i] = rng() * Math.PI * 2;
    }
    this.moteGeo = new THREE.BufferGeometry();
    this.moteGeo.setAttribute('position', posAttr);
    this.moteMat = new THREE.PointsMaterial({
      color: 0xffe4b5,
      size: 0.08,
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const motes = new THREE.Points(this.moteGeo, this.moteMat);
    motes.frustumCulled = false;
    this.atmosphereGroup.add(motes);

    // 3. 3-Layer Parallax Skyline Silhouette Cards at distinct Z depths (-20m, -30m, -42m)
    const cardSpecs = [
      { z: -20, width: 46, height: 11, factor: 0.14, opacity: 0.62, seedOffset: 11 },
      { z: -30, width: 64, height: 16, factor: 0.07, opacity: 0.46, seedOffset: 23 },
      { z: -42, width: 84, height: 22, factor: 0.03, opacity: 0.32, seedOffset: 37 },
    ];

    for (const spec of cardSpecs) {
      const shape = new THREE.Shape();
      const halfW = spec.width * 0.5;
      shape.moveTo(-halfW, 0);
      const segs = 18;
      const cRng = createSeededRng(seed + spec.seedOffset, `parallaxCard:${spec.z}`);
      for (let s = 0; s <= segs; s++) {
        const x = -halfW + (s / segs) * spec.width;
        const h = spec.height * (0.28 + cRng() * 0.72);
        shape.lineTo(x, h);
      }
      shape.lineTo(halfW, 0);
      shape.closePath();

      const geo = new THREE.ShapeGeometry(shape);
      this.geometries.push(geo);
      const mat = new THREE.MeshBasicMaterial({
        color: 0x1b2b44,
        transparent: true,
        opacity: spec.opacity,
        depthWrite: false,
        fog: true,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(0, -0.05, spec.z);
      this.parallaxGroup.add(mesh);
      this.parallaxCards.push({
        mesh,
        baseZ: spec.z,
        parallaxFactor: spec.factor,
        material: mat,
      });
    }

    this.atmosphereGroup.visible = false;
    this.parallaxGroup.visible = false;
  }

  public update(params: {
    showAtmosphere: boolean;
    showParallaxCards: boolean;
    timeSec: number;
    cameraPos: THREE.Vector3;
    palette: ChannelPalette;
  }): void {
    if (this.disposed) return;

    this.atmosphereGroup.visible = params.showAtmosphere;
    this.parallaxGroup.visible = params.showParallaxCards;

    if (params.showAtmosphere) {
      this.shaftMat.color.setHex(params.palette.keyColor);
      this.moteMat.color.setHex(params.palette.windowGlow);
      const t = params.timeSec;
      const count = this.motePhases.length;
      for (let i = 0; i < count; i++) {
        const ph = this.motePhases[i];
        const i3 = i * 3;
        this.motePositions[i3] = this.moteBasePos[i3] + Math.sin(t * 0.45 + ph) * 0.35;
        this.motePositions[i3 + 1] = this.moteBasePos[i3 + 1] + Math.cos(t * 0.32 + ph * 1.3) * 0.25;
        this.motePositions[i3 + 2] = this.moteBasePos[i3 + 2] + Math.sin(t * 0.28 + ph * 0.7) * 0.25;
      }
      (this.moteGeo.attributes.position as THREE.Float32BufferAttribute).needsUpdate = true;
    }

    if (params.showParallaxCards) {
      for (let i = 0; i < this.parallaxCards.length; i++) {
        const card = this.parallaxCards[i];
        // Distinct parallax shift proportional to camera lateral translation
        card.mesh.position.x = params.cameraPos.x * (1 - card.parallaxFactor) * 0.35;
        card.material.color.setHex(params.palette.fogColor);
        card.material.color.offsetHSL(0.01 * i, -0.04 * i, 0.04 * (i + 1));
      }
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const g of this.geometries) g.dispose();
    this.moteGeo.dispose();
    this.shaftMat.dispose();
    this.moteMat.dispose();
    for (const c of this.parallaxCards) c.material.dispose();
    this.root.clear();
  }
}
