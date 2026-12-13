import * as THREE from 'three';
import {
  createLigneClaireCelMaterial,
  type LigneClaireLookDevConfig,
} from './ligneClaireCelShader';

export interface LoadedGlbSetInfo {
  fileName: string;
  meshCount: number;
  vertexColorMeshCount: number;
  sizeMeters: [number, number, number];
}

export interface LoadedGlbChapterSet {
  info: LoadedGlbSetInfo;
  root: THREE.Group;
  celMaterials: THREE.ShaderMaterial[];
  dispose(): void;
}

/**
 * Loads a Blender-exported `.glb` / `.gltf` (including Draco-compressed meshes from
 * `blender_sets/*.py` / `src/engine/blenderBridge.ts`), normalizes grounding to `y = 0`,
 * and automatically binds `createLigneClaireCelMaterial` reading Blender `Color_ID`
 * vertex colors whenever present so imported architectural sets inherit full 2-band
 * cel shading, real cast shadows, and Depth+Normal Sobel ink outlines.
 */
export async function loadBlenderGlbAsLigneClaireSet(
  source: File | ArrayBuffer,
  fileName: string,
  config: LigneClaireLookDevConfig,
  sunDirection: THREE.Vector3
): Promise<LoadedGlbChapterSet> {
  const [{ GLTFLoader }, { DRACOLoader }] = await Promise.all([
    import('three/examples/jsm/loaders/GLTFLoader.js'),
    import('three/examples/jsm/loaders/DRACOLoader.js'),
  ]);

  const buffer = source instanceof File ? await source.arrayBuffer() : source;
  const loader = new GLTFLoader();
  const draco = new DRACOLoader();
  draco.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.7/');
  loader.setDRACOLoader(draco);

  const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => {
    loader.parse(
      buffer,
      '',
      (parsed) => resolve(parsed),
      (err) => reject(err instanceof Error ? err : new Error(String(err)))
    );
  });

  draco.dispose();

  const root = new THREE.Group();
  root.name = `custom_blender_glb_${fileName.replace(/[^a-z0-9_.-]/gi, '_')}`;
  const modelRoot = gltf.scene;
  root.add(modelRoot);

  // Measure bounds and normalize extreme scales while preserving 1:1 Blender meter sets
  modelRoot.updateMatrixWorld(true);
  const rawBox = new THREE.Box3().setFromObject(modelRoot);
  const rawSize = new THREE.Vector3();
  const rawCenter = new THREE.Vector3();
  rawBox.getSize(rawSize);
  rawBox.getCenter(rawCenter);

  const maxDim = Math.max(rawSize.x, rawSize.y, rawSize.z);
  let scaleFactor = 1.0;
  if (Number.isFinite(maxDim) && maxDim > 0) {
    if (maxDim > 32) scaleFactor = 12 / maxDim;
    else if (maxDim < 0.75) scaleFactor = 6 / maxDim;
  }
  modelRoot.scale.setScalar(scaleFactor);
  modelRoot.position.set(
    -rawCenter.x * scaleFactor,
    -rawBox.min.y * scaleFactor,
    -rawCenter.z * scaleFactor
  );
  modelRoot.updateMatrixWorld(true);

  const finalBox = new THREE.Box3().setFromObject(modelRoot);
  const finalSize = new THREE.Vector3();
  finalBox.getSize(finalSize);

  const celMaterials: THREE.ShaderMaterial[] = [];
  const geometriesToDispose: THREE.BufferGeometry[] = [];
  const texturesToDispose: THREE.Texture[] = [];

  let meshCount = 0;
  let vertexColorMeshCount = 0;

  modelRoot.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    meshCount++;
    const geo = obj.geometry as THREE.BufferGeometry;
    geometriesToDispose.push(geo);

    if (!geo.attributes.normal) {
      geo.computeVertexNormals();
    }

    // Detect Blender `Color_ID` / standard `COLOR_0` vertex attribute
    const hasVertexColor = Boolean(geo.attributes.color);
    if (hasVertexColor) vertexColorMeshCount++;

    const prevMat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
    let baseHex = hasVertexColor ? 0xffffff : 0xdfd1bb;
    let mapTex: THREE.Texture | null = null;
    let rimBoost = 0.65;

    if (prevMat && 'color' in prevMat && prevMat.color instanceof THREE.Color && !hasVertexColor) {
      baseHex = prevMat.color.getHex();
    }
    if (prevMat && 'map' in prevMat && prevMat.map instanceof THREE.Texture) {
      const tex = prevMat.map;
      mapTex = tex;
      texturesToDispose.push(tex);
    }
    if (prevMat && 'metalness' in prevMat && typeof prevMat.metalness === 'number') {
      if (prevMat.metalness > 0.5) rimBoost = 1.65;
    }

    const celMat = createLigneClaireCelMaterial(
      {
        baseColor: baseHex,
        gouacheMap: mapTex,
        rimBoost,
        useVertexColors: hasVertexColor,
        side: THREE.DoubleSide,
      },
      config,
      sunDirection
    );
    celMaterials.push(celMat);

    // Dispose original glTF material(s) cleanly
    if (Array.isArray(obj.material)) {
      for (const m of obj.material) m.dispose();
    } else if (obj.material) {
      obj.material.dispose();
    }

    obj.material = celMat;
    obj.castShadow = true;
    obj.receiveShadow = true;
  });

  return {
    info: {
      fileName,
      meshCount,
      vertexColorMeshCount,
      sizeMeters: [
        Number(finalSize.x.toFixed(2)),
        Number(finalSize.y.toFixed(2)),
        Number(finalSize.z.toFixed(2)),
      ],
    },
    root,
    celMaterials,
    dispose() {
      for (const g of geometriesToDispose) g.dispose();
      for (const m of celMaterials) m.dispose();
      for (const t of texturesToDispose) t.dispose();
    },
  };
}
