import * as THREE from 'three';

/**
 * UP01: Strict Shot/Chapter WebGL Disposer (zero VRAM leaks across 24+ rapid cuts)
 */
export class ChapterDisposer {
  private geometries = new Set<THREE.BufferGeometry>();
  private materials = new Set<THREE.Material>();
  private textures = new Set<THREE.Texture>();

  track<T extends THREE.Object3D>(obj: T): T {
    obj.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (mesh.geometry) this.geometries.add(mesh.geometry);
      if (mesh.material) {
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) {
          this.materials.add(m);
          for (const val of Object.values(m)) {
            if (val instanceof THREE.Texture) this.textures.add(val);
          }
        }
      }
    });
    return obj;
  }

  trackTexture<T extends THREE.Texture>(tex: T): T {
    this.textures.add(tex);
    return tex;
  }

  dispose(root?: THREE.Object3D): void {
    if (root && root.parent) root.parent.remove(root);
    this.textures.forEach((t) => t.dispose());
    this.materials.forEach((m) => m.dispose());
    this.geometries.forEach((g) => g.dispose());
    this.textures.clear();
    this.materials.clear();
    this.geometries.clear();
  }
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Cinematic 3-point chiaroscuro lighting rig (low ambient, crisp raking key + rim) */
export function addChiaroscuroRig(
  root: THREE.Group,
  opts: {
    keyColor?: number;
    keyInt?: number;
    keyPos?: [number, number, number];
    rimColor?: number;
    rimInt?: number;
    rimPos?: [number, number, number];
    ambColor?: number;
    ambInt?: number;
  } = {}
): void {
  const key = new THREE.DirectionalLight(opts.keyColor ?? 0xffb44c, opts.keyInt ?? 3.2);
  key.position.set(...(opts.keyPos ?? [8, 10, 6]));
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.03;
  root.add(key);

  const rim = new THREE.DirectionalLight(opts.rimColor ?? 0x4576a8, opts.rimInt ?? 1.6);
  rim.position.set(...(opts.rimPos ?? [-7, 5, -8]));
  rim.userData.lightRole = 'rim';
  root.add(rim);

  root.add(new THREE.AmbientLight(opts.ambColor ?? 0x132033, opts.ambInt ?? 0.24));
}

export function createContactShadow(
  radius: number,
  disposer: ChapterDisposer,
  opacity = 0.52
): THREE.Mesh {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
  grad.addColorStop(0, `rgba(5, 8, 14, ${opacity})`);
  grad.addColorStop(0.65, `rgba(5, 8, 14, ${opacity * 0.35})`);
  grad.addColorStop(1, 'rgba(5, 8, 14, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);

  const tex = disposer.trackTexture(new THREE.CanvasTexture(canvas));
  tex.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(radius * 2, radius * 2),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false })
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.01;
  mesh.userData.excludeFromSobel = true;
  return disposer.track(mesh);
}

/** Kawalis 1.75m faceless hooded figure (matte charcoal mask, flat-shaded facets) */
export function createFacelessHoodedFigure(
  robeHex: number,
  disposer: ChapterDisposer
): THREE.Group {
  const g = new THREE.Group();
  const robeMat = new THREE.MeshStandardMaterial({
    color: robeHex,
    roughness: 0.86,
    metalness: 0.05,
    flatShading: true,
  });
  const maskMat = new THREE.MeshStandardMaterial({
    color: 0x12151b,
    roughness: 0.94,
    flatShading: true,
  });

  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.36, 1.38, 7), robeMat);
  body.position.y = 0.69;
  body.castShadow = true;
  g.add(body);

  const mantle = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.38, 0.32, 7), robeMat);
  mantle.position.y = 1.24;
  g.add(mantle);

  const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.145, 0), maskMat);
  head.position.set(0, 1.54, 0.03);
  g.add(head);

  const hood = new THREE.Mesh(new THREE.ConeGeometry(0.23, 0.38, 6), robeMat);
  hood.position.set(0, 1.58, -0.04);
  hood.rotation.x = -0.22;
  g.add(hood);

  g.add(createContactShadow(0.46, disposer, 0.56));
  return disposer.track(g);
}

export function createSakkTexture(disposer: ChapterDisposer, zoomSeal = false): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 320;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#EFE1C1';
  ctx.fillRect(0, 0, 512, 320);

  const rng = mulberry32(951);
  for (let i = 0; i < 600; i++) {
    ctx.fillStyle = rng() > 0.5 ? 'rgba(130,96,58,0.09)' : 'rgba(255,250,240,0.12)';
    ctx.fillRect(rng() * 512, rng() * 320, rng() * 14 + 2, 1.5);
  }
  ctx.strokeStyle = '#4A311D';
  ctx.lineWidth = 4;
  ctx.strokeRect(16, 16, 480, 288);

  ctx.textAlign = 'center';
  ctx.direction = 'rtl';
  if (zoomSeal) {
    ctx.fillStyle = '#7A1F14';
    ctx.font = 'bold 68px serif';
    ctx.fillText('42,000 دينار', 256, 155);
    ctx.beginPath();
    ctx.arc(256, 238, 42, 0, Math.PI * 2);
    ctx.fillStyle = '#9E311E';
    ctx.fill();
  } else {
    ctx.fillStyle = '#2B1B10';
    ctx.font = 'bold 34px serif';
    ctx.fillText('صك موثّق — سجلماسة', 256, 86);
    ctx.font = 'bold 46px serif';
    ctx.fillStyle = '#7A1F14';
    ctx.fillText('42,000 دينار ذهب', 256, 162);
    ctx.fillStyle = '#2B1B10';
    ctx.font = '24px serif';
    ctx.fillText('أوداغست — 951 م', 256, 224);
    ctx.beginPath();
    ctx.arc(92, 236, 28, 0, Math.PI * 2);
    ctx.fillStyle = '#9E311E';
    ctx.fill();
  }
  const tex = disposer.trackTexture(new THREE.CanvasTexture(c));
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Counts procedural Mesh objects under a shot root for HUD budget diagnostics. */
export function countProceduralMeshes(root: THREE.Object3D): number {
  let meshes = 0;
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) meshes++;
  });
  return meshes;
}
