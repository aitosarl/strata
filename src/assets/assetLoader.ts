import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { ChannelMaterialSystem, MaterialSlot } from '../scene3d/celMaterials';

export interface RegisteredGlbAsset {
  assetId: string;
  url: string;
  kind: 'actor' | 'prop' | 'environment';
  label: string;
  targetHeight?: number;
  addedAt: string;
}

export interface LoadGlbOptions {
  targetHeight?: number;
  matSys?: ChannelMaterialSystem;
  restyleSlot?: MaterialSlot;
  addContactShadow?: boolean;
  contactShadowRadius?: number;
}

const loader = new GLTFLoader();
const registeredAssets = new Map<string, RegisteredGlbAsset>();
const loadedTemplateCache = new Map<string, THREE.Group>();
const inFlightLoads = new Map<string, Promise<THREE.Group | null>>();

/**
 * Registers a real `.glb` / `.gltf` asset URL (or local File ObjectURL) in the runtime Asset Library.
 * Registered assets take priority over composite procedural fallbacks when referenced by `glbAssetUrl`.
 */
export function registerGlbAsset(
  assetId: string,
  url: string,
  kind: 'actor' | 'prop' | 'environment' = 'prop',
  label?: string,
  targetHeight?: number
): RegisteredGlbAsset {
  const cleanId = assetId.trim();
  const entry: RegisteredGlbAsset = {
    assetId: cleanId,
    url: url.trim(),
    kind,
    label: label?.trim() || cleanId,
    targetHeight,
    addedAt: new Date().toISOString(),
  };
  registeredAssets.set(cleanId, entry);
  loadedTemplateCache.delete(cleanId);
  loadedTemplateCache.delete(entry.url);
  return entry;
}

export function listRegisteredGlbAssets(): RegisteredGlbAsset[] {
  return Array.from(registeredAssets.values());
}

export function resolveGlbUrl(assetIdOrUrl?: string): string | null {
  if (!assetIdOrUrl || !assetIdOrUrl.trim()) return null;
  const key = assetIdOrUrl.trim();
  const reg = registeredAssets.get(key);
  if (reg) return reg.url;
  if (
    key.startsWith('http://') ||
    key.startsWith('https://') ||
    key.startsWith('blob:') ||
    key.startsWith('/') ||
    key.endsWith('.glb') ||
    key.endsWith('.gltf')
  ) {
    return key;
  }
  return null;
}

/**
 * Enforces strict grounded `y = 0.00` alignment on any imported 3D asset via `THREE.Box3`
 * so zero floating props or ungrounded character feet ever enter the viewport.
 */
export function snapObjectToGroundY0(
  root: THREE.Object3D,
  targetHeight?: number
): { minY: number; height: number; radiusXZ: number } {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  if (box.isEmpty()) {
    return { minY: 0, height: 0, radiusXZ: 0.5 };
  }

  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  if (targetHeight && targetHeight > 0.05 && size.y > 0.001) {
    const scaleFactor = targetHeight / size.y;
    root.scale.multiplyScalar(scaleFactor);
    root.updateMatrixWorld(true);
    box.setFromObject(root);
    box.getSize(size);
    box.getCenter(center);
  }

  // Center X/Z around pivot and seat bottom-most vertex strictly flush on y = 0.00
  root.position.x -= center.x;
  root.position.z -= center.z;
  root.position.y -= box.min.y;
  root.updateMatrixWorld(true);

  const finalBox = new THREE.Box3().setFromObject(root);
  const finalSize = new THREE.Vector3();
  finalBox.getSize(finalSize);
  const radiusXZ = Math.max(0.28, Math.max(finalSize.x, finalSize.z) * 0.48);

  return {
    minY: Number(finalBox.min.y.toFixed(4)),
    height: Number(finalSize.y.toFixed(3)),
    radiusXZ: Number(radiusXZ.toFixed(3)),
  };
}

/**
 * Loads and caches a `.glb` / `.gltf` template asynchronously.
 * Returns a fresh cloned `THREE.Group` grounded strictly at `y = 0`, or `null` if unavailable.
 */
export async function loadGlbAssetInstance(
  assetIdOrUrl: string,
  opts: LoadGlbOptions = {}
): Promise<THREE.Group | null> {
  const url = resolveGlbUrl(assetIdOrUrl);
  if (!url) return null;

  let template = loadedTemplateCache.get(url) ?? null;
  if (!template) {
    let pending = inFlightLoads.get(url);
    if (!pending) {
      pending = new Promise<THREE.Group | null>((resolve) => {
        loader.load(
          url,
          (gltf) => {
            const scene = gltf.scene || new THREE.Group();
            scene.traverse((obj) => {
              if (obj instanceof THREE.Mesh) {
                obj.castShadow = true;
                obj.receiveShadow = true;
              }
            });
            loadedTemplateCache.set(url, scene);
            resolve(scene);
          },
          undefined,
          () => {
            resolve(null);
          }
        );
      });
      inFlightLoads.set(url, pending);
    }
    template = await pending;
    inFlightLoads.delete(url);
  }

  if (!template) return null;

  const wrapper = new THREE.Group();
  wrapper.name = `glb_${assetIdOrUrl}`;
  const clone = template.clone(true);

  if (opts.matSys && opts.restyleSlot) {
    const mat = opts.matSys.getMaterial(opts.restyleSlot);
    clone.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.material = mat;
      }
    });
  }

  const reg = registeredAssets.get(assetIdOrUrl.trim());
  const metrics = snapObjectToGroundY0(clone, opts.targetHeight ?? reg?.targetHeight);
  wrapper.add(clone);

  if (opts.addContactShadow && opts.matSys) {
    const r = opts.contactShadowRadius ?? metrics.radiusXZ;
    wrapper.add(opts.matSys.createContactShadow(r, r));
  }

  return wrapper;
}

/**
 * Helper to load a real `.glb` asset into an existing placeholder root if `glbAssetUrl` is set,
 * automatically replacing the procedural fallback once ready and snapping strictly to `y = 0`.
 */
export function attachGlbAssetIfPresent(
  targetRoot: THREE.Group,
  glbAssetUrl: string | undefined,
  opts: LoadGlbOptions = {},
  onLoaded?: (groundedRoot: THREE.Group) => void
): void {
  if (!glbAssetUrl) return;
  void loadGlbAssetInstance(glbAssetUrl, opts).then((instance) => {
    if (!instance) return;
    // Remove procedural children cleanly once real .glb asset succeeds
    for (let i = targetRoot.children.length - 1; i >= 0; i--) {
      targetRoot.remove(targetRoot.children[i]);
    }
    targetRoot.add(instance);
    onLoaded?.(instance);
  });
}
