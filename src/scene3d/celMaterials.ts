import * as THREE from 'three';
import type { ChannelPalette, StyleMode } from '../types/story3d';
import { STYLE_REGISTRY } from '../styles/styleRegistry';
import {
  configureInkEdgeMaterial,
  createInkEdgeSegments,
  createMaterialFactoryResources,
  createStyleMaterial,
  disposeMaterialFactoryResources,
  type MaterialFactoryResources,
} from '../styles/materialFactory';

export type MaterialSlot =
  | 'ground'
  | 'sidewalk'
  | 'architectureA'
  | 'architectureB'
  | 'roof'
  | 'accent'
  | 'windowGlow'
  | 'water'
  | 'propWood'
  | 'propMetal'
  | 'actorPrimary'
  | 'actorSecondary'
  | 'actorTertiary'
  | 'actorSkin'
  | 'actorTrim'
  | 'inkFeature'
  | 'visorGlow';

const ALL_SLOTS: MaterialSlot[] = [
  'ground',
  'sidewalk',
  'architectureA',
  'architectureB',
  'roof',
  'accent',
  'windowGlow',
  'water',
  'propWood',
  'propMetal',
  'actorPrimary',
  'actorSecondary',
  'actorTertiary',
  'actorSkin',
  'actorTrim',
  'inkFeature',
  'visorGlow',
];

const ALL_MODES: StyleMode[] = [
  'cel-comic',
  'flat-lowpoly',
  'stylized-3d',
  'high-contrast-noir',
  'coral_comic',
  'ink_hatching',
  'paper_cutout',
  'rain_noir_iso',
];

const EMISSIVE_SLOTS = new Set<MaterialSlot>(['windowGlow', 'visorGlow']);
const HATCHED_SURFACE_SLOTS = new Set<MaterialSlot>([
  'ground',
  'sidewalk',
  'architectureA',
  'architectureB',
  'roof',
  'propWood',
  'actorPrimary',
  'actorSecondary',
  'actorTertiary',
]);
const CORAL_CLOTH_SLOTS = new Set<MaterialSlot>([
  'actorPrimary',
  'actorSecondary',
  'actorTertiary',
  'actorTrim',
  'architectureA',
  'architectureB',
]);
const CORAL_SKIN_SLOTS = new Set<MaterialSlot>(['actorSkin']);

export interface StyledMeshOptions {
  slot: MaterialSlot;
  outline?: boolean;
  outlineScale?: number;
  edgeThresholdDeg?: number;
  castShadow?: boolean;
  receiveShadow?: boolean;
}

interface TrackedHull {
  mesh: THREE.Mesh;
  baseScale: number;
}

interface TrackedSlotMesh {
  mesh: THREE.Mesh;
  slot: MaterialSlot;
}

export interface MaterialSystemDebugStats {
  styleMode: StyleMode;
  materialType: string;
  meshCount: number;
  edgeLineCount: number;
  hullOutlineCount: number;
}

/**
 * Channel Material & Outline Manager backed by `src/styles/styleRegistry.ts`
 * and `src/styles/materialFactory.ts`.
 * Switches actual Three.js material instances (`MeshToonMaterial` vs `MeshStandardMaterial`)
 * and `EdgesGeometry(geom, 28)` dark ink `LineSegments` live across all tracked meshes.
 */
export class ChannelMaterialSystem {
  private readonly factoryResources: MaterialFactoryResources;
  private readonly materialsByMode: Record<
    StyleMode,
    Record<MaterialSlot, THREE.MeshToonMaterial | THREE.MeshStandardMaterial>
  >;

  public readonly hullInkMaterial: THREE.MeshBasicMaterial;
  public readonly edgeLineMaterial: THREE.LineBasicMaterial;
  public readonly shadowDiscMaterial: THREE.MeshBasicMaterial;

  private currentMode: StyleMode = 'cel-comic';
  private currentOutlineThickness = 0.028;
  private currentShowEdges = true;

  private readonly trackedMeshes: TrackedSlotMesh[] = [];
  private readonly trackedHulls: TrackedHull[] = [];
  private readonly trackedEdges: THREE.LineSegments[] = [];

  constructor(initialPalette: ChannelPalette, initialMode: StyleMode = 'cel-comic') {
    this.factoryResources = createMaterialFactoryResources();

    this.hullInkMaterial = new THREE.MeshBasicMaterial({
      color: 0x0a0a0c,
      side: THREE.BackSide,
    });

    this.edgeLineMaterial = new THREE.LineBasicMaterial({
      color: 0x0a0a0c,
      transparent: true,
      opacity: 0.88,
    });
    configureInkEdgeMaterial(this.edgeLineMaterial, initialMode);

    this.shadowDiscMaterial = new THREE.MeshBasicMaterial({
      color: 0x070a10,
      transparent: true,
      opacity: 0.44,
      depthWrite: false,
    });

    this.materialsByMode = {
      'cel-comic': this.buildSlotMap('cel-comic', initialPalette),
      'flat-lowpoly': this.buildSlotMap('flat-lowpoly', initialPalette),
      'stylized-3d': this.buildSlotMap('stylized-3d', initialPalette),
      'high-contrast-noir': this.buildSlotMap('high-contrast-noir', initialPalette),
      coral_comic: this.buildSlotMap('coral_comic', initialPalette),
      ink_hatching: this.buildSlotMap('ink_hatching', initialPalette),
      paper_cutout: this.buildSlotMap('paper_cutout', initialPalette),
      rain_noir_iso: this.buildSlotMap('rain_noir_iso', initialPalette),
      low_poly_editorial: this.buildSlotMap('low_poly_editorial', initialPalette),
      clay_stopmotion: this.buildSlotMap('clay_stopmotion', initialPalette),
      paper_diorama: this.buildSlotMap('paper_diorama', initialPalette),
      blueprint_cad: this.buildSlotMap('blueprint_cad', initialPalette),
      'moroccan-kitchen-stopmo': this.buildSlotMap('moroccan-kitchen-stopmo', initialPalette),
      'relit-chiaroscuro': this.buildSlotMap('relit-chiaroscuro', initialPalette),
      'sahara-nocturne': this.buildSlotMap('sahara-nocturne', initialPalette),
    };

    this.currentMode = initialMode;
  }

  private getSlotColorHex(palette: ChannelPalette, slot: MaterialSlot, inkColor: number): number {
    switch (slot) {
      case 'inkFeature':
        return inkColor;
      case 'visorGlow':
        return palette.accent;
      default:
        return palette[slot];
    }
  }

  private buildSlotMap(
    mode: StyleMode,
    palette: ChannelPalette
  ): Record<MaterialSlot, THREE.MeshToonMaterial | THREE.MeshStandardMaterial> {
    const map = {} as Record<MaterialSlot, THREE.MeshToonMaterial | THREE.MeshStandardMaterial>;
    for (const slot of ALL_SLOTS) {
      const colorHex = this.getSlotColorHex(palette, slot, 0x0a0a0c);
      map[slot] = createStyleMaterial(mode, this.factoryResources, {
        colorHex,
        emissive: EMISSIVE_SLOTS.has(slot),
        allowNoirHatch: HATCHED_SURFACE_SLOTS.has(slot),
        coralSurfaceKind: CORAL_SKIN_SLOTS.has(slot)
          ? 'skin'
          : CORAL_CLOTH_SLOTS.has(slot)
          ? 'cloth'
          : 'none',
      });
    }
    return map;
  }

  public getCoralSkyTexture(): THREE.CanvasTexture {
    return this.factoryResources.coralSkyBackdropTex;
  }

  public getMaterial(slot: MaterialSlot): THREE.Material {
    return this.materialsByMode[this.currentMode][slot];
  }

  /**
   * Creates a tracked 3D mesh bound to a channel semantic slot, attaching both an
   * optional inverted-hull silhouette and `THREE.EdgesGeometry(geom, 28)` dark ink `LineSegments`.
   */
  public createStyledMesh(
    geometry: THREE.BufferGeometry,
    opts: StyledMeshOptions
  ): THREE.Mesh {
    const mesh = new THREE.Mesh(geometry, this.getMaterial(opts.slot));
    mesh.castShadow = opts.castShadow ?? true;
    mesh.receiveShadow = opts.receiveShadow ?? true;

    this.trackedMeshes.push({ mesh, slot: opts.slot });

    if (opts.outline !== false) {
      const baseScale = opts.outlineScale ?? 1.0;
      const hull = new THREE.Mesh(geometry, this.hullInkMaterial);
      const factor = 1 + this.currentOutlineThickness * baseScale;
      hull.scale.set(factor, factor, factor);
      hull.visible = this.currentOutlineThickness > 0.002;
      hull.castShadow = false;
      hull.receiveShadow = false;
      mesh.add(hull);
      this.trackedHulls.push({ mesh: hull, baseScale });
    }

    // Attach crisp EdgesGeometry(geom, 28) ink LineSegments to all stylized architectural, prop, and actor geometry
    const threshold =
      opts.edgeThresholdDeg !== undefined
        ? opts.edgeThresholdDeg
        : opts.outline !== false
        ? 28
        : 0;
    if (threshold > 0) {
      const line = createInkEdgeSegments(geometry, this.edgeLineMaterial, threshold);
      line.visible = this.currentShowEdges;
      mesh.add(line);
      this.trackedEdges.push(line);
    }

    return mesh;
  }

  /** Grounded contact shadow disc placed at y = 0.009 so every actor/prop reads firmly seated. */
  public createContactShadow(radiusX: number, radiusZ = radiusX): THREE.Mesh {
    const geo = new THREE.CircleGeometry(1, 20);
    geo.rotateX(-Math.PI / 2);
    const disc = new THREE.Mesh(geo, this.shadowDiscMaterial);
    disc.scale.set(radiusX, 1, radiusZ);
    disc.position.y = 0.009;
    disc.receiveShadow = false;
    disc.castShadow = false;
    return disc;
  }

  /** Unregisters dynamic meshes inside a disposed subtree so tracked counts stay exact. */
  public untrackSubtree(root: THREE.Object3D): void {
    const removed = new Set<THREE.Object3D>();
    root.traverse((obj) => removed.add(obj));

    for (let i = this.trackedMeshes.length - 1; i >= 0; i--) {
      if (removed.has(this.trackedMeshes[i].mesh)) {
        this.trackedMeshes.splice(i, 1);
      }
    }
    for (let i = this.trackedHulls.length - 1; i >= 0; i--) {
      if (removed.has(this.trackedHulls[i].mesh)) {
        this.trackedHulls.splice(i, 1);
      }
    }
    for (let i = this.trackedEdges.length - 1; i >= 0; i--) {
      if (removed.has(this.trackedEdges[i])) {
        this.trackedEdges.splice(i, 1);
      }
    }
  }

  /** Hot-swaps channel palette, actual `styleMode` material class, ink hulls, and EdgesGeometry(28°) lines. */
  public applyChannelStyle(
    palette: ChannelPalette,
    mode: StyleMode,
    outlineThickness: number,
    showEdgeContours: boolean,
    inkColor: number
  ): void {
    this.currentMode = mode;
    this.currentOutlineThickness = outlineThickness;
    this.currentShowEdges = showEdgeContours;

    this.hullInkMaterial.color.setHex(
      mode === 'cel-comic' ||
        mode === 'high-contrast-noir' ||
        mode === 'coral_comic' ||
        mode === 'ink_hatching'
        ? 0x0a0a0c
        : inkColor
    );
    configureInkEdgeMaterial(this.edgeLineMaterial, mode);

    this.shadowDiscMaterial.opacity =
      mode === 'high-contrast-noir' ? 0.68 : mode === 'flat-lowpoly' ? 0.28 : 0.44;

    // Update palette colors across all 4 styleMode material maps
    for (const m of ALL_MODES) {
      const slotMap = this.materialsByMode[m];
      for (const slot of ALL_SLOTS) {
        const mat = slotMap[slot];
        const hex = this.getSlotColorHex(palette, slot, 0x0a0a0c);
        mat.color.setHex(hex);
        const isEmissive = EMISSIVE_SLOTS.has(slot);
        mat.emissive.setHex(isEmissive ? hex : 0x000000);
        mat.emissiveIntensity = isEmissive
          ? m === 'high-contrast-noir'
            ? 0.95
            : m === 'stylized-3d'
            ? 0.85
            : 0.7
          : 0;
      }
    }

    // Rebind active Three.js material class onto every tracked mesh
    const activeMap = this.materialsByMode[mode];
    for (let i = 0; i < this.trackedMeshes.length; i++) {
      const item = this.trackedMeshes[i];
      item.mesh.material = activeMap[item.slot];
    }

    // Toggle/scale inverted-hull outlines
    const showHull = outlineThickness > 0.002;
    for (let i = 0; i < this.trackedHulls.length; i++) {
      const item = this.trackedHulls[i];
      item.mesh.visible = showHull;
      if (showHull) {
        const s = 1 + outlineThickness * item.baseScale;
        item.mesh.scale.set(s, s, s);
      }
    }

    // Toggle crisp EdgesGeometry(28°) ink LineSegments
    for (let i = 0; i < this.trackedEdges.length; i++) {
      this.trackedEdges[i].visible = showEdgeContours;
    }
  }

  private readonly _tmpWorldPos = new THREE.Vector3();

  /**
   * Scales inverted-hull outline thickness by distance from camera (thick foreground & hero silhouettes,
   * thin distant background) and attenuates background contour opacity when `enabled` is true.
   * Restores uniform base thickness when disabled so legacy renders stay identical.
   */
  public updateDepthVariableOutlines(
    cameraPos: THREE.Vector3,
    focusDistanceM: number,
    enabled: boolean
  ): void {
    const showHull = this.currentOutlineThickness > 0.002;
    if (!showHull) return;

    if (!enabled) {
      for (let i = 0; i < this.trackedHulls.length; i++) {
        const item = this.trackedHulls[i];
        const s = 1 + this.currentOutlineThickness * item.baseScale;
        item.mesh.scale.set(s, s, s);
      }
      return;
    }

    const refDist = Math.max(2.0, focusDistanceM);
    for (let i = 0; i < this.trackedHulls.length; i++) {
      const item = this.trackedHulls[i];
      const parent = item.mesh.parent;
      if (!parent) continue;
      parent.getWorldPosition(this._tmpWorldPos);
      const dist = cameraPos.distanceTo(this._tmpWorldPos);
      // Near/foreground & hero silhouettes stay bold (1.28x..1.0x), background thins smoothly down to 0.35x
      const ratio = dist / refDist;
      const depthWeight =
        ratio < 0.7
          ? 1.26
          : ratio <= 1.25
          ? 1.05
          : Math.max(0.35, 1.0 - (ratio - 1.25) * 0.42);
      const s = 1 + this.currentOutlineThickness * item.baseScale * depthWeight;
      item.mesh.scale.set(s, s, s);
    }
  }

  /** Returns live debug metrics for the studio readout (styleMode, material type, visible mesh count). */
  public getDebugStats(): MaterialSystemDebugStats {
    let visibleMeshes = 0;
    for (let i = 0; i < this.trackedMeshes.length; i++) {
      let obj: THREE.Object3D | null = this.trackedMeshes[i].mesh;
      let vis = true;
      while (obj) {
        if (!obj.visible) {
          vis = false;
          break;
        }
        obj = obj.parent;
      }
      if (vis) visibleMeshes++;
    }

    return {
      styleMode: this.currentMode,
      materialType: STYLE_REGISTRY[this.currentMode].materialType,
      meshCount: visibleMeshes,
      edgeLineCount: this.currentShowEdges ? this.trackedEdges.length : 0,
      hullOutlineCount: this.currentOutlineThickness > 0.002 ? this.trackedHulls.length : 0,
    };
  }

  public dispose(): void {
    disposeMaterialFactoryResources(this.factoryResources);
    this.hullInkMaterial.dispose();
    this.edgeLineMaterial.dispose();
    this.shadowDiscMaterial.dispose();
    for (const m of ALL_MODES) {
      for (const slot of ALL_SLOTS) {
        this.materialsByMode[m][slot].dispose();
      }
    }
    this.trackedMeshes.length = 0;
    this.trackedHulls.length = 0;
    this.trackedEdges.length = 0;
  }
}
