import * as THREE from 'three';
import { SparkRenderer, SplatMesh, type PackedSplats } from '@sparkjsdev/spark';
import type { ChapterSetId } from './chapterSets3d';
import { mulberry32 } from './cinemaFramingRig';

/** Strict 8 MB per-chapter `.spz` / `.splat` / `.ply` streaming memory budget. */
export const MAX_CHAPTER_SPLAT_BYTES = 8 * 1024 * 1024;

export interface ActiveSplatInfo {
  sourceKind: 'demo_relic' | 'uploaded_file';
  chapterId: ChapterSetId;
  fileName: string;
  byteLength: number;
  withinBudget: boolean;
  splatCount: number;
  visible: boolean;
  scale: number;
  anchor: [number, number, number];
  residentChapters: ChapterSetId[];
}

interface ResidentChapterSplat {
  chapterId: ChapterSetId;
  mesh: SplatMesh;
  byteLength: number;
  splatCount: number;
  fileName: string;
  baseAnchor: THREE.Vector3;
  baseScale: number;
}

const CHAPTER_DEMO_RELIC_SPECS: Record<
  ChapterSetId,
  {
    name: string;
    seed: number;
    anchor: [number, number, number];
    scale: number;
    primaryHex: number;
    secondaryHex: number;
    accentHex: number;
  }
> = {
  rome_1582_piazza: {
    name: 'rome_gregorian_medallion.spz (Demo)',
    seed: 158211,
    anchor: [-0.15, 0.24, 1.12],
    scale: 0.92,
    primaryHex: 0xd9a13b,
    secondaryHex: 0x8f6b47,
    accentHex: 0x4b9384,
  },
  aachen_cutaway: {
    name: 'aachen_carolingian_reliquary.spz (Demo)',
    seed: 80011,
    anchor: [0.42, 0.0, -0.25],
    scale: 0.88,
    primaryHex: 0xe6b852,
    secondaryHex: 0x6c7a96,
    accentHex: 0xc94f3d,
  },
  baghdad_observatory: {
    name: 'baghdad_abbasid_dinar_astrolabe.spz (Demo)',
    seed: 83011,
    anchor: [0.95, 0.0, 0.62],
    scale: 0.9,
    primaryHex: 0xf2bf49,
    secondaryHex: 0x3b7a8c,
    accentHex: 0xd1783c,
  },
  study_room: {
    name: 'scholar_gold_dinar_proof.spz (Demo)',
    seed: 158291,
    anchor: [0.35, 0.915, -0.22],
    scale: 0.52,
    primaryHex: 0xf0be4d,
    secondaryHex: 0x8c5b38,
    accentHex: 0x428f85,
  },
};

/**
 * Deterministically populates a volumetric historical relic `PackedSplats` buffer via Spark's
 * native `constructSplats` callback (16 bytes/splat, zero `Math.random()`).
 *
 * Geometry consists of:
 *  - A carved travertine plinth seated strictly at local `y = 0`
 *  - An engraved golden Abbasid Dinar / Astrolabe medallion resting upright above the plinth
 *  - Verdigris bronze patina rings & relief calligraphy dots that contrast crisply against
 *    the surrounding ink-outlined Ligne Claire 3D architecture with zero Sobel halos.
 */
function populateDemoRelicSplats(
  splats: PackedSplats,
  spec: (typeof CHAPTER_DEMO_RELIC_SPECS)[ChapterSetId]
): number {
  const rng = mulberry32(spec.seed);
  const center = new THREE.Vector3();
  const scales = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const color = new THREE.Color();
  const primary = new THREE.Color(spec.primaryHex);
  const secondary = new THREE.Color(spec.secondaryHex);
  const accent = new THREE.Color(spec.accentHex);
  const plinthStone = new THREE.Color(0xcab69b);
  const plinthDark = new THREE.Color(0x8e7c66);

  let count = 0;

  // 1) Carved stone display plinth (local y in [0.02 .. 0.34])
  for (let i = 0; i < 650; i++) {
    const u = rng();
    const y = 0.02 + u * 0.31;
    const taper = 1.0 - u * 0.14;
    const angle = rng() * Math.PI * 2;
    const isSurface = rng() > 0.25;
    const rad = isSurface ? (0.24 + (rng() - 0.5) * 0.02) * taper : Math.sqrt(rng()) * 0.22 * taper;
    center.set(Math.cos(angle) * rad, y, Math.sin(angle) * rad);
    scales.set(0.022 + rng() * 0.012, 0.018 + rng() * 0.01, 0.022 + rng() * 0.012);
    quat.setFromEuler(new THREE.Euler(rng() * 0.3, angle, rng() * 0.3));
    const shade = 0.78 + (y / 0.34) * 0.22 + (rng() - 0.5) * 0.1;
    color.copy(plinthStone).lerp(plinthDark, (1 - shade) * 0.65);
    splats.pushSplat(center, scales, quat, 0.96, color);
    count++;
  }

  // 2) Engraved upright golden coin / astrolabe disc (centered at y = 0.74, radius = 0.34m)
  const discCy = 0.74;
  const discR = 0.33;
  for (let i = 0; i < 1250; i++) {
    const theta = rng() * Math.PI * 2;
    const r = Math.sqrt(rng()) * discR;
    const zThickness = (rng() - 0.5) * 0.065 * (1 - (r / discR) * 0.25);
    // Raised rim + concentric calligraphy relief rings
    const isRim = r > discR * 0.84;
    const isRing = Math.abs(r - discR * 0.52) < 0.028;
    const reliefZ = (isRim || isRing ? 0.018 : 0) * (zThickness >= 0 ? 1 : -1);

    center.set(Math.cos(theta) * r, discCy + Math.sin(theta) * r, zThickness + reliefZ);
    const sBase = isRim ? 0.019 : 0.016;
    scales.set(sBase, sBase, 0.014);
    quat.setFromEuler(new THREE.Euler(0, 0, theta));

    if (isRing) {
      color.copy(accent).multiplyScalar(0.95 + rng() * 0.2);
    } else if (isRim) {
      color.copy(primary).multiplyScalar(1.05 + Math.sin(theta * 8) * 0.1);
    } else {
      const patina = rng() * 0.35;
      color.copy(primary).lerp(secondary, patina);
    }
    splats.pushSplat(center, scales, quat, 0.95, color);
    count++;
  }

  // 3) Outer braided bronze astrolabe meridian & verdigris gemstone inlay (gives rich 3D depth)
  for (let i = 0; i < 520; i++) {
    const a = (i / 520) * Math.PI * 2;
    const ringKind = i % 2;
    const R = ringKind === 0 ? 0.39 : 0.28;
    const x = Math.cos(a) * R;
    const y = discCy + Math.sin(a) * R * (ringKind === 0 ? 1.0 : 0.78);
    const z = Math.sin(a * 2) * (ringKind === 0 ? 0.14 : -0.18);
    center.set(x, y, z);
    scales.set(0.015, 0.015, 0.015);
    quat.identity();
    color.copy(ringKind === 0 ? accent : primary).multiplyScalar(0.9 + rng() * 0.22);
    splats.pushSplat(center, scales, quat, 0.92, color);
    count++;
  }

  return count;
}

/**
 * Pass B Depth-Tested Gaussian Splat Layer powered by `@sparkjsdev/spark` (`SparkRenderer` + `SplatMesh`).
 *
 * - Zero hand-rolled `.spz` binary parser or splat sorter: delegates `.spz`, `.splat`, `.ply`
 *   decoding and WASM/WebGL2 depth-sorting directly to Spark.
 * - Renders inside an isolated `splatScene` bound against Pass A's `RenderTarget A` with
 *   `depthTest: true, depthWrite: false` so foreground cel-shaded arches/columns/puppets
 *   occlude splats cleanly while completely bypassing Sobel ink outlines (zero black halos!).
 * - Enforces `< 8 MB` per-chapter streaming budget and strict `[currentChapter, nextChapter]`
 *   sliding-window GPU disposal.
 */
export class SparkSplatLayer {
  public readonly splatScene: THREE.Scene;
  public readonly sparkRenderer: SparkRenderer;

  private readonly chapterSplats = new Map<ChapterSetId, ResidentChapterSplat>();
  private uploadedSplat: {
    mesh: SplatMesh;
    fileName: string;
    byteLength: number;
    splatCount: number;
  } | null = null;

  private activeChapterId: ChapterSetId = 'rome_1582_piazza';
  private visible = true;
  private userScaleMultiplier = 1.0;
  private userOffset = new THREE.Vector3(0, 0, 0);
  private disposed = false;

  constructor(renderer: THREE.WebGLRenderer, onDirty?: () => void) {
    this.splatScene = new THREE.Scene();
    this.splatScene.name = 'pass_b_spark_splat_scene';

    this.sparkRenderer = new SparkRenderer({
      renderer,
      depthTest: true,
      depthWrite: false,
      transparent: true,
      premultipliedAlpha: true,
      autoUpdate: true,
      preUpdate: true,
      sortRadial: true,
      minSortIntervalMs: 0,
      onDirty,
    });
    this.sparkRenderer.name = 'spark_depth_tested_renderer';
    this.splatScene.add(this.sparkRenderer);
  }

  private createChapterDemoSplat(chapterId: ChapterSetId): ResidentChapterSplat {
    const spec = CHAPTER_DEMO_RELIC_SPECS[chapterId];
    let splatCount = 0;
    const mesh = new SplatMesh({
      maxSplats: 2600,
      constructSplats: (splats) => {
        splatCount = populateDemoRelicSplats(splats, spec);
      },
    });
    mesh.name = `spark_demo_relic_${chapterId}`;
    mesh.position.set(spec.anchor[0], spec.anchor[1], spec.anchor[2]);
    mesh.scale.setScalar(spec.scale);
    mesh.visible = false;
    this.splatScene.add(mesh);

    return {
      chapterId,
      mesh,
      byteLength: splatCount * 16, // Spark PackedSplats = exact 16 bytes/splat
      splatCount,
      fileName: spec.name,
      baseAnchor: new THREE.Vector3(...spec.anchor),
      baseScale: spec.scale,
    };
  }

  /**
   * Sliding-window chapter residency: keeps ONLY `[currentChapter, nextChapter]` resident in VRAM
   * and explicitly calls `.dispose()` on any evicted chapter `SplatMesh`.
   */
  public syncChapterWindow(
    currentChapter: ChapterSetId,
    nextChapter: ChapterSetId | null
  ): void {
    if (this.disposed) return;
    this.activeChapterId = currentChapter;

    const keepSet = new Set<ChapterSetId>([currentChapter]);
    if (nextChapter) keepSet.add(nextChapter);

    // 1) Evict & dispose any chapter splat outside [currentChapter, nextChapter]
    for (const [cid, entry] of this.chapterSplats) {
      if (!keepSet.has(cid)) {
        this.splatScene.remove(entry.mesh);
        entry.mesh.dispose();
        this.chapterSplats.delete(cid);
      }
    }

    // 2) Ensure currentChapter (and optional nextChapter preload) are built
    if (!this.chapterSplats.has(currentChapter)) {
      this.chapterSplats.set(currentChapter, this.createChapterDemoSplat(currentChapter));
    }
    if (nextChapter && !this.chapterSplats.has(nextChapter)) {
      this.chapterSplats.set(nextChapter, this.createChapterDemoSplat(nextChapter));
    }

    // 3) Toggle visibility & apply active chapter anchor transform
    this.applyActiveTransforms();
  }

  private applyActiveTransforms(): void {
    const spec = CHAPTER_DEMO_RELIC_SPECS[this.activeChapterId];
    for (const [cid, entry] of this.chapterSplats) {
      const showDemo = this.visible && !this.uploadedSplat && cid === this.activeChapterId;
      entry.mesh.visible = showDemo;
      if (showDemo) {
        entry.mesh.position.copy(entry.baseAnchor).add(this.userOffset);
        entry.mesh.scale.setScalar(entry.baseScale * this.userScaleMultiplier);
      }
    }

    if (this.uploadedSplat) {
      this.uploadedSplat.mesh.visible = this.visible;
      this.uploadedSplat.mesh.position
        .set(spec.anchor[0], spec.anchor[1], spec.anchor[2])
        .add(this.userOffset);
      this.uploadedSplat.mesh.scale.setScalar(spec.scale * this.userScaleMultiplier);
    }
  }

  /**
   * Loads a user `.spz`, `.splat`, or `.ply` file natively through `@sparkjsdev/spark`'s `SplatMesh`,
   * enforcing the `< 8 MB` chapter budget and grounding the loaded splat onto the active chapter anchor.
   */
  public async loadSplatFile(file: File): Promise<ActiveSplatInfo> {
    if (this.disposed) throw new Error('Splat layer disposed.');
    if (!/\.(spz|splat|ply|ksplat|sog)$/i.test(file.name)) {
      throw new Error('Unsupported format. Please load a .spz, .splat, or .ply Gaussian Splat file.');
    }
    if (file.size > MAX_CHAPTER_SPLAT_BYTES) {
      const mb = (file.size / (1024 * 1024)).toFixed(2);
      throw new Error(
        `Splat file (${mb} MB) exceeds the 8.00 MB chapter streaming budget. Compress to .spz first.`
      );
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    const mesh = new SplatMesh({
      fileBytes: bytes,
      fileName: file.name,
    });
    await mesh.initialized;

    if (this.disposed) {
      mesh.dispose();
      throw new Error('Splat layer disposed during load.');
    }

    // Normalize bounding box to ~0.9m hero relic scale and ground cleanly at local y = 0
    const box = mesh.getBoundingBox(true);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);
    const maxDim = Math.max(size.x, size.y, size.z, 0.001);
    const normScale = 0.95 / maxDim;
    const wrapperScale = Number.isFinite(normScale) ? THREE.MathUtils.clamp(normScale, 0.05, 8.0) : 1.0;

    // Dispose any prior uploaded SplatMesh immediately (strict VRAM gate)
    if (this.uploadedSplat) {
      this.splatScene.remove(this.uploadedSplat.mesh);
      this.uploadedSplat.mesh.dispose();
      this.uploadedSplat = null;
    }

    const splatCount = mesh.packedSplats?.getNumSplats() ?? mesh.splats?.getNumSplats() ?? 0;
    mesh.name = `spark_uploaded_${file.name}`;
    this.splatScene.add(mesh);

    this.uploadedSplat = {
      mesh,
      fileName: file.name,
      byteLength: file.size,
      splatCount,
    };
    this.userScaleMultiplier = wrapperScale;
    this.applyActiveTransforms();
    this.sparkRenderer.setDirty();
    return this.getInfo();
  }

  public clearUploadedSplat(): ActiveSplatInfo {
    if (this.uploadedSplat) {
      this.splatScene.remove(this.uploadedSplat.mesh);
      this.uploadedSplat.mesh.dispose();
      this.uploadedSplat = null;
    }
    this.userScaleMultiplier = 1.0;
    this.userOffset.set(0, 0, 0);
    this.applyActiveTransforms();
    this.sparkRenderer.setDirty();
    return this.getInfo();
  }

  public setVisible(visible: boolean): void {
    this.visible = visible;
    this.applyActiveTransforms();
  }

  public isVisible(): boolean {
    return this.visible;
  }

  public setTransform(opts: { scale?: number; offsetY?: number; offsetZ?: number }): void {
    if (typeof opts.scale === 'number') {
      this.userScaleMultiplier = THREE.MathUtils.clamp(opts.scale, 0.2, 3.0);
    }
    if (typeof opts.offsetY === 'number') {
      this.userOffset.y = THREE.MathUtils.clamp(opts.offsetY, -1.5, 2.5);
    }
    if (typeof opts.offsetZ === 'number') {
      this.userOffset.z = THREE.MathUtils.clamp(opts.offsetZ, -3.5, 3.5);
    }
    this.applyActiveTransforms();
  }

  /** Gentle deterministic relic turntable rotation synced strictly to frame timeSec. */
  public updateForFrame(timeSec: number): void {
    if (this.disposed || !this.visible) return;
    const yaw = timeSec * 0.42;
    if (this.uploadedSplat) {
      this.uploadedSplat.mesh.rotation.y = yaw;
    } else {
      const active = this.chapterSplats.get(this.activeChapterId);
      if (active) {
        active.mesh.rotation.y = yaw;
      }
    }
  }

  /** Forces Spark to flush any pending sort/accumulation before deterministic Playwright capture. */
  public async waitForDeterministicSort(camera: THREE.Camera): Promise<void> {
    if (this.disposed || !this.visible) return;
    const active = this.uploadedSplat?.mesh ?? this.chapterSplats.get(this.activeChapterId)?.mesh;
    if (active && !active.isInitialized) {
      await active.initialized;
    }
    await this.sparkRenderer.update({ scene: this.splatScene, camera });
  }

  public getInfo(): ActiveSplatInfo {
    const spec = CHAPTER_DEMO_RELIC_SPECS[this.activeChapterId];
    const residentChapters = Array.from(this.chapterSplats.keys());
    if (this.uploadedSplat) {
      return {
        sourceKind: 'uploaded_file',
        chapterId: this.activeChapterId,
        fileName: this.uploadedSplat.fileName,
        byteLength: this.uploadedSplat.byteLength,
        withinBudget: this.uploadedSplat.byteLength <= MAX_CHAPTER_SPLAT_BYTES,
        splatCount: this.uploadedSplat.splatCount,
        visible: this.visible,
        scale: Number(this.userScaleMultiplier.toFixed(2)),
        anchor: [
          Number((spec.anchor[0] + this.userOffset.x).toFixed(2)),
          Number((spec.anchor[1] + this.userOffset.y).toFixed(2)),
          Number((spec.anchor[2] + this.userOffset.z).toFixed(2)),
        ],
        residentChapters,
      };
    }
    const active = this.chapterSplats.get(this.activeChapterId);
    return {
      sourceKind: 'demo_relic',
      chapterId: this.activeChapterId,
      fileName: active?.fileName ?? spec.name,
      byteLength: active?.byteLength ?? 0,
      withinBudget: (active?.byteLength ?? 0) <= MAX_CHAPTER_SPLAT_BYTES,
      splatCount: active?.splatCount ?? 0,
      visible: this.visible,
      scale: Number(this.userScaleMultiplier.toFixed(2)),
      anchor: [
        Number((spec.anchor[0] + this.userOffset.x).toFixed(2)),
        Number((spec.anchor[1] + this.userOffset.y).toFixed(2)),
        Number((spec.anchor[2] + this.userOffset.z).toFixed(2)),
      ],
      residentChapters,
    };
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const entry of this.chapterSplats.values()) {
      this.splatScene.remove(entry.mesh);
      entry.mesh.dispose();
    }
    this.chapterSplats.clear();
    if (this.uploadedSplat) {
      this.splatScene.remove(this.uploadedSplat.mesh);
      this.uploadedSplat.mesh.dispose();
      this.uploadedSplat = null;
    }
    this.splatScene.remove(this.sparkRenderer);
    this.sparkRenderer.dispose();
  }
}
