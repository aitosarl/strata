import * as THREE from 'three';
import type {
  ChannelPalette,
  PointCloudBlendMode,
  PointCloudConfig,
  PointCloudFormation,
} from '../types/story3d';
import { clamp, mulberry32 } from '../ink_engine/prng';

// ============================================================================
// GPU-ACCELERATED VOLUMETRIC PARTICLE / POINT CLOUD PIPELINE (THREE.Points + GLSL)
// Standalone visual engine module — zero MeshStandardMaterial, zero PointsMaterial,
// zero Math.random(), zero per-frame allocations.
// ============================================================================

export const DEFAULT_POINT_CLOUD_CONFIG: PointCloudConfig = {
  mode: 'off',
  formation: 'scene_lidar',
  pointCount: 200000,
  pointSize: 0.42,
  turbulence: 0.35,
  noiseSpeed: 0.35,
  noiseScale: 0.22,
  softness: 0.65,
  opacity: 0.85,
  focusDistance: 9.5,
  blendMode: 'additive',
};

const _scratchColorA = new THREE.Color();
const _scratchColorB = new THREE.Color();
const _scratchColorC = new THREE.Color();
const _scratchColorD = new THREE.Color();
const _scratchMatColor = new THREE.Color();
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vC = new THREE.Vector3();
const _edge1 = new THREE.Vector3();
const _edge2 = new THREE.Vector3();
const _cross = new THREE.Vector3();

// ----------------------------------------------------------------------------
// CUSTOM GLSL VERTEX SHADER
// - 3D Simplex Noise + Divergence-Free Curl Noise Field driven on GPU
// - Exact Camera-Distance Attenuation: gl_PointSize = uPointSize * aSize * (350.0 / -mvPosition.z)
// - Depth-of-Field circle-of-confusion sizing & phase-offset via randomSeed
// ----------------------------------------------------------------------------
const POINT_CLOUD_VERTEX_SHADER = /* glsl */ `
precision highp float;

#ifndef USE_COLOR
attribute vec3 color;
#endif
attribute float size;
attribute float randomSeed;

uniform float uTime;
uniform float uPointSize;
uniform float uPixelRatio;
uniform float uTurbulence;
uniform float uNoiseSpeed;
uniform float uNoiseScale;
uniform float uFocusDistance;
uniform float uFocusRange;

varying vec3 vColor;
varying float vSeed;
varying float vDepth;
varying float vFocusBlur;
varying float vEnergy;

// Ashima 3D Simplex Noise (GPU-native, branch-free)
vec4 permute(vec4 x) {
  return mod(((x * 34.0) + 1.0) * x, 289.0);
}
vec4 taylorInvSqrt(vec4 r) {
  return 1.79284291400159 - 0.85373472095314 * r;
}

float snoise(vec3 v) {
  const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
  const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);

  vec3 i  = floor(v + dot(v, C.yyy));
  vec3 x0 = v - i + dot(i, C.xxx);

  vec3 g = step(x0.yzx, x0.xyz);
  vec3 l = 1.0 - g;
  vec3 i1 = min(g.xyz, l.zxy);
  vec3 i2 = max(g.xyz, l.zxy);

  vec3 x1 = x0 - i1 + C.xxx;
  vec3 x2 = x0 - i2 + C.yyy;
  vec3 x3 = x0 - D.yyy;

  i = mod(i, 289.0);
  vec4 p = permute(
    permute(
      permute(i.z + vec4(0.0, i1.z, i2.z, 1.0))
      + i.y + vec4(0.0, i1.y, i2.y, 1.0)
    )
    + i.x + vec4(0.0, i1.x, i2.x, 1.0)
  );

  float n_ = 1.0 / 7.0;
  vec3 ns = n_ * D.wyz - D.xzx;

  vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
  vec4 x_ = floor(j * ns.z);
  vec4 y_ = floor(j - 7.0 * x_);

  vec4 x = x_ * ns.x + ns.yyyy;
  vec4 y = y_ * ns.x + ns.yyyy;
  vec4 h = 1.0 - abs(x) - abs(y);

  vec4 b0 = vec4(x.xy, y.xy);
  vec4 b1 = vec4(x.zw, y.zw);

  vec4 s0 = floor(b0) * 2.0 + 1.0;
  vec4 s1 = floor(b1) * 2.0 + 1.0;
  vec4 sh = -step(h, vec4(0.0));

  vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
  vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;

  vec3 p0 = vec3(a0.xy, h.x);
  vec3 p1 = vec3(a0.zw, h.y);
  vec3 p2 = vec3(a1.xy, h.z);
  vec3 p3 = vec3(a1.zw, h.w);

  vec4 norm = taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
  p0 *= norm.x;
  p1 *= norm.y;
  p2 *= norm.z;
  p3 *= norm.w;

  vec4 m = max(0.6 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
  m = m * m;
  return 42.0 * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
}

// Fast GPU pseudo-curl displacement field phase-offset by per-particle randomSeed
vec3 curlField(vec3 p, float phase) {
  float e = 0.12;
  vec3 pShift = p + vec3(phase * 1.7, phase * 0.9, -phase * 1.3);
  float nx1 = snoise(pShift + vec3(0.0, e, 0.0));
  float nx2 = snoise(pShift - vec3(0.0, e, 0.0));
  float ny1 = snoise(pShift + vec3(0.0, 0.0, e));
  float ny2 = snoise(pShift - vec3(0.0, 0.0, e));
  float nz1 = snoise(pShift + vec3(e, 0.0, 0.0));
  float nz2 = snoise(pShift - vec3(e, 0.0, 0.0));

  float cx = (nx1 - nx2) - (ny1 - ny2);
  float cy = (ny1 - ny2) - (nz1 - nz2);
  float cz = (nz1 - nz2) - (nx1 - nx2);
  return vec3(cx, cy, cz) * (0.5 / e);
}

void main() {
  float aSize = size;
  float phase = randomSeed * 6.2831853;
  float t = uTime * uNoiseSpeed;

  vec3 sampleCoord = position * uNoiseScale + vec3(t * 0.45, t * 0.25, -t * 0.35);
  vec3 flow = curlField(sampleCoord, randomSeed * 3.5);
  vec3 microDrift = vec3(
    sin(t * 1.3 + phase) * 0.08,
    cos(t * 1.1 + phase * 1.4) * 0.09,
    sin(t * 0.9 + phase * 0.7) * 0.08
  );

  // Scale turbulence smoothly so static grounding still reads clearly when turbulence is low
  vec3 displacement = (flow * 0.48 + microDrift) * uTurbulence;
  vec3 transformedPos = position + displacement;

  vec4 mvPosition = modelViewMatrix * vec4(transformedPos, 1.0);
  gl_Position = projectionMatrix * mvPosition;

  float viewDepth = max(0.25, -mvPosition.z);
  float focusBlur = clamp(abs(viewDepth - uFocusDistance) / max(1.5, uFocusRange), 0.0, 1.0);

  // Camera-distance attenuation formula with DoF bokeh expansion and safe GPU size clamping
  float dofExpand = 1.0 + focusBlur * 0.55;
  float basePointSize = uPointSize * aSize * (350.0 / viewDepth);
  gl_PointSize = clamp(basePointSize * uPixelRatio * dofExpand, 1.0, 64.0);

  vColor = color;
  vSeed = randomSeed;
  vDepth = viewDepth;
  vFocusBlur = focusBlur;
  vEnergy = clamp(length(flow) * 0.35 * uTurbulence, 0.0, 1.0);
}
`;

// ----------------------------------------------------------------------------
// CUSTOM GLSL FRAGMENT SHADER
// - Circular soft volumetric splats (discards square corners > 0.5 radius)
// - Gaussian core + bokeh halo modulated by uSoftness & vFocusBlur
// - Exponential atmospheric depth fog matching the 3D stage
// ----------------------------------------------------------------------------
const POINT_CLOUD_FRAGMENT_SHADER = /* glsl */ `
precision highp float;

uniform float uTime;
uniform float uSoftness;
uniform float uOpacity;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uAdditiveBoost;

varying vec3 vColor;
varying float vSeed;
varying float vDepth;
varying float vFocusBlur;
varying float vEnergy;

void main() {
  vec2 centered = gl_PointCoord - vec2(0.5);
  float dist = length(centered);
  if (dist > 0.5) {
    discard;
  }

  // Softness widens the feathered edge; out-of-focus particles get dreamy volumetric bokeh falloff
  float soft = clamp(uSoftness + vFocusBlur * 0.32, 0.12, 0.98);
  float innerCore = smoothstep(0.5, 0.5 * (1.0 - soft), dist);
  float gaussianHalo = exp(-dist * dist * mix(16.0, 5.2, soft));
  float alphaShape = mix(innerCore, gaussianHalo, 0.55);

  // Subtle deterministic shimmer phase-offset per particle
  float shimmer = 0.88 + 0.12 * sin(uTime * 2.4 + vSeed * 43.9822);

  // Energy highlight warms core centers slightly under curl turbulence
  vec3 coreGlow = vColor + vec3(0.18, 0.16, 0.14) * (innerCore * (0.45 + vEnergy * 0.55));
  vec3 litColor = coreGlow * shimmer * mix(1.0, 1.28, uAdditiveBoost);

  // Match Three.js FogExp2 horizon fade
  float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * vDepth * vDepth);
  fogFactor = clamp(fogFactor, 0.0, 0.96);

  // Near-camera fade prevents giant blinding splats right on the lens
  float nearFade = smoothstep(0.35, 1.6, vDepth);
  float dofOpacityAtten = mix(1.0, 0.52, vFocusBlur);
  float finalAlpha = alphaShape * uOpacity * nearFade * dofOpacityAtten * (1.0 - fogFactor * 0.78);

  if (finalAlpha < 0.008) {
    discard;
  }

  // In additive blending, attenuate RGB by fog so distant particles melt into background smoothly
  vec3 finalColor = mix(litColor, uFogColor, fogFactor * (1.0 - uAdditiveBoost));
  finalColor *= mix(1.0, 1.0 - fogFactor * 0.65, uAdditiveBoost);

  gl_FragColor = vec4(finalColor, finalAlpha);
}
`;

export interface PointCloudStats {
  pointCount: number;
  formation: PointCloudFormation;
  mode: PointCloudConfig['mode'];
  blendMode: PointCloudBlendMode;
}

/**
 * Standalone GPU-Accelerated Volumetric Point Cloud Renderer (`THREE.Points` + `THREE.ShaderMaterial`).
 * Mount `pointCloud.root` directly into any Three.js scene and call `pointCloud.update(...)`
 * without altering timeline playback, audio sync, or standard mesh rendering lifecycles.
 */
export class PointCloudRenderer {
  public readonly root: THREE.Group;
  public readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  public readonly geometry: THREE.BufferGeometry;
  public readonly material: THREE.ShaderMaterial;

  private config: PointCloudConfig;
  private pointCount: number;
  private positions: Float32Array;
  private colors: Float32Array;
  private sizes: Float32Array;
  private randomSeeds: Float32Array;

  private lastBuildSignature = '';
  private seed: number;
  private disposed = false;

  constructor(
    initialPalette: ChannelPalette,
    initialConfig: Partial<PointCloudConfig> = {},
    seed = 202612
  ) {
    this.seed = seed;
    this.config = { ...DEFAULT_POINT_CLOUD_CONFIG, ...initialConfig };
    this.pointCount = clamp(Math.round(this.config.pointCount), 150000, 300000);
    this.config.pointCount = this.pointCount;

    this.root = new THREE.Group();
    this.root.name = 'VolumetricPointCloudLayer';

    const posAttr = new THREE.Float32BufferAttribute(new Float32Array(this.pointCount * 3), 3);
    const colAttr = new THREE.Float32BufferAttribute(new Float32Array(this.pointCount * 3), 3);
    const sizeAttr = new THREE.Float32BufferAttribute(new Float32Array(this.pointCount), 1);
    const seedAttr = new THREE.Float32BufferAttribute(new Float32Array(this.pointCount), 1);

    this.positions = posAttr.array as Float32Array;
    this.colors = colAttr.array as Float32Array;
    this.sizes = sizeAttr.array as Float32Array;
    this.randomSeeds = seedAttr.array as Float32Array;

    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', posAttr);
    this.geometry.setAttribute('color', colAttr);
    this.geometry.setAttribute('size', sizeAttr);
    this.geometry.setAttribute('randomSeed', seedAttr);

    this.material = new THREE.ShaderMaterial({
      vertexShader: POINT_CLOUD_VERTEX_SHADER,
      fragmentShader: POINT_CLOUD_FRAGMENT_SHADER,
      vertexColors: true,
      transparent: true,
      depthTest: true,
      depthWrite: this.config.blendMode !== 'additive',
      blending:
        this.config.blendMode === 'additive' ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: {
        uTime: { value: 0 },
        uPointSize: { value: this.config.pointSize },
        uPixelRatio: { value: 1 },
        uTurbulence: { value: this.config.turbulence },
        uNoiseSpeed: { value: this.config.noiseSpeed },
        uNoiseScale: { value: this.config.noiseScale },
        uFocusDistance: { value: this.config.focusDistance },
        uFocusRange: { value: 14.0 },
        uSoftness: { value: this.config.softness },
        uOpacity: { value: this.config.opacity },
        uFogColor: { value: new THREE.Color(initialPalette.fogColor) },
        uFogDensity: { value: initialPalette.fogDensity },
        uAdditiveBoost: { value: this.config.blendMode === 'additive' ? 1.0 : 0.0 },
      },
    });

    this.points = new THREE.Points(this.geometry, this.material);
    this.points.name = 'GPUVolumetricPointCloud';
    this.points.frustumCulled = false; // GPU curl displacement moves points beyond static bounds
    this.points.renderOrder = 10;
    this.root.add(this.points);
    this.root.visible = this.config.mode !== 'off';

    // Populate deterministic initial procedural volumetric field
    this.populateProceduralFormation(this.config.formation, initialPalette);
  }

  /** Reallocates typed GPU attributes only when `pointCount` changes (clamped to 150K–300K). */
  private ensureCapacity(requestedCount: number): boolean {
    const nextCount = clamp(Math.round(requestedCount), 150000, 300000);
    if (nextCount === this.pointCount) return false;

    this.pointCount = nextCount;
    const posAttr = new THREE.Float32BufferAttribute(new Float32Array(this.pointCount * 3), 3);
    const colAttr = new THREE.Float32BufferAttribute(new Float32Array(this.pointCount * 3), 3);
    const sizeAttr = new THREE.Float32BufferAttribute(new Float32Array(this.pointCount), 1);
    const seedAttr = new THREE.Float32BufferAttribute(new Float32Array(this.pointCount), 1);

    this.positions = posAttr.array as Float32Array;
    this.colors = colAttr.array as Float32Array;
    this.sizes = sizeAttr.array as Float32Array;
    this.randomSeeds = seedAttr.array as Float32Array;

    this.geometry.setAttribute('position', posAttr);
    this.geometry.setAttribute('color', colAttr);
    this.geometry.setAttribute('size', sizeAttr);
    this.geometry.setAttribute('randomSeed', seedAttr);
    return true;
  }

  /** Marks all 4 GPU attributes dirty after refilling the typed arrays. */
  private commitBufferAttributes(): void {
    (this.geometry.attributes.position as THREE.Float32BufferAttribute).needsUpdate = true;
    (this.geometry.attributes.color as THREE.Float32BufferAttribute).needsUpdate = true;
    (this.geometry.attributes.size as THREE.Float32BufferAttribute).needsUpdate = true;
    (this.geometry.attributes.randomSeed as THREE.Float32BufferAttribute).needsUpdate = true;
    this.geometry.computeBoundingSphere();
  }

  /**
   * Samples visible Three.js scene meshes (`envSet`, `actors`, `props`) directly into
   * the 150K–300K point cloud using area-weighted triangle barycentric sampling,
   * plus a 15% volumetric atmospheric dust/halo envelope around the stage.
   */
  public sampleSceneToPointCloud(
    sourceRoots: THREE.Object3D[],
    palette: ChannelPalette
  ): void {
    const rng = mulberry32(this.seed + 9173);

    interface MeshSurfaceEntry {
      mesh: THREE.Mesh;
      worldMatrix: THREE.Matrix4;
      colorR: number;
      colorG: number;
      colorB: number;
      triCount: number;
      cumulativeAreas: Float32Array;
      totalArea: number;
    }

    const entries: MeshSurfaceEntry[] = [];
    let grandTotalArea = 0;

    for (const root of sourceRoots) {
      root.updateWorldMatrix(true, true);
      root.traverseVisible((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        const geo = obj.geometry;
        if (!geo) return;
        const posAttr = geo.getAttribute('position');
        if (!posAttr || posAttr.count < 3) return;

        // Skip inverted-hull back-face outline shells so points sample clean front geometry
        const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
        if (mat && mat.side === THREE.BackSide) return;

        // Extract normalized RGB color from mesh material
        if (mat && 'color' in mat && (mat as THREE.MeshStandardMaterial).color instanceof THREE.Color) {
          _scratchMatColor.copy((mat as THREE.MeshStandardMaterial).color);
        } else {
          _scratchMatColor.setHex(palette.architectureA);
        }

        const indexAttr = geo.getIndex();
        const triCount = indexAttr ? Math.floor(indexAttr.count / 3) : Math.floor(posAttr.count / 3);
        if (triCount <= 0) return;

        const worldMatrix = obj.matrixWorld;
        const cumulativeAreas = new Float32Array(triCount);
        let meshArea = 0;

        for (let t = 0; t < triCount; t++) {
          const i0 = indexAttr ? indexAttr.getX(t * 3) : t * 3;
          const i1 = indexAttr ? indexAttr.getX(t * 3 + 1) : t * 3 + 1;
          const i2 = indexAttr ? indexAttr.getX(t * 3 + 2) : t * 3 + 2;

          _vA.fromBufferAttribute(posAttr, i0).applyMatrix4(worldMatrix);
          _vB.fromBufferAttribute(posAttr, i1).applyMatrix4(worldMatrix);
          _vC.fromBufferAttribute(posAttr, i2).applyMatrix4(worldMatrix);

          _edge1.subVectors(_vB, _vA);
          _edge2.subVectors(_vC, _vA);
          _cross.crossVectors(_edge1, _edge2);
          const area = 0.5 * _cross.length();
          meshArea += area;
          cumulativeAreas[t] = meshArea;
        }

        if (meshArea > 1e-4) {
          grandTotalArea += meshArea;
          entries.push({
            mesh: obj,
            worldMatrix,
            colorR: _scratchMatColor.r,
            colorG: _scratchMatColor.g,
            colorB: _scratchMatColor.b,
            triCount,
            cumulativeAreas,
            totalArea: meshArea,
          });
        }
      });
    }

    if (entries.length === 0 || grandTotalArea <= 1e-4) {
      this.populateProceduralFormation('nebula_vortex', palette);
      return;
    }

    // Reserve 86% of points for LiDAR scene surface reconstruction, 14% for atmospheric volumetric fill
    const surfaceCount = Math.floor(this.pointCount * 0.86);
    const ambientCount = this.pointCount - surfaceCount;

    _scratchColorA.setHex(palette.accent);
    _scratchColorB.setHex(palette.rimColor);
    _scratchColorC.setHex(palette.windowGlow);

    let cursor = 0;
    for (let eIdx = 0; eIdx < entries.length && cursor < surfaceCount; eIdx++) {
      const entry = entries[eIdx];
      const share =
        eIdx === entries.length - 1
          ? surfaceCount - cursor
          : Math.max(1, Math.round((entry.totalArea / grandTotalArea) * surfaceCount));
      const countForMesh = Math.min(share, surfaceCount - cursor);

      const geo = entry.mesh.geometry;
      const posAttr = geo.getAttribute('position');
      const indexAttr = geo.getIndex();
      const areas = entry.cumulativeAreas;
      const triMax = entry.triCount - 1;

      for (let k = 0; k < countForMesh; k++) {
        // Binary search cumulative triangle area for uniform surface density
        const targetArea = rng() * entry.totalArea;
        let lo = 0;
        let hi = triMax;
        while (lo < hi) {
          const mid = (lo + hi) >>> 1;
          if (areas[mid] < targetArea) lo = mid + 1;
          else hi = mid;
        }

        const i0 = indexAttr ? indexAttr.getX(lo * 3) : lo * 3;
        const i1 = indexAttr ? indexAttr.getX(lo * 3 + 1) : lo * 3 + 1;
        const i2 = indexAttr ? indexAttr.getX(lo * 3 + 2) : lo * 3 + 2;

        _vA.fromBufferAttribute(posAttr, i0).applyMatrix4(entry.worldMatrix);
        _vB.fromBufferAttribute(posAttr, i1).applyMatrix4(entry.worldMatrix);
        _vC.fromBufferAttribute(posAttr, i2).applyMatrix4(entry.worldMatrix);

        // Uniform barycentric coordinates inside triangle
        let u = rng();
        let v = rng();
        if (u + v > 1.0) {
          u = 1.0 - u;
          v = 1.0 - v;
        }
        const w = 1.0 - u - v;

        const px = _vA.x * w + _vB.x * u + _vC.x * v;
        const py = _vA.y * w + _vB.y * u + _vC.y * v;
        const pz = _vA.z * w + _vB.z * u + _vC.z * v;

        const p3 = cursor * 3;
        this.positions[p3] = px;
        this.positions[p3 + 1] = py;
        this.positions[p3 + 2] = pz;

        // Subtle elevation & rim tint lift for volumetric clarity
        const elevLift = clamp(py * 0.055, 0, 0.28);
        const jitter = (rng() - 0.5) * 0.08;
        this.colors[p3] = clamp(entry.colorR + elevLift * _scratchColorB.r + jitter, 0.02, 1.0);
        this.colors[p3 + 1] = clamp(entry.colorG + elevLift * _scratchColorB.g + jitter, 0.02, 1.0);
        this.colors[p3 + 2] = clamp(entry.colorB + elevLift * _scratchColorB.b + jitter, 0.02, 1.0);

        this.sizes[cursor] = 0.55 + rng() * 1.15;
        this.randomSeeds[cursor] = rng();
        cursor++;
      }
    }

    // Remaining 14%: volumetric atmospheric motes floating across the stage volume
    for (let i = 0; i < ambientCount && cursor < this.pointCount; i++) {
      const angle = rng() * Math.PI * 2;
      const radius = 2.0 + Math.pow(rng(), 0.7) * 18.0;
      const px = Math.cos(angle) * radius;
      const py = 0.15 + Math.pow(rng(), 1.25) * 9.5;
      const pz = Math.sin(angle) * radius - 2.0;

      const p3 = cursor * 3;
      this.positions[p3] = px;
      this.positions[p3 + 1] = py;
      this.positions[p3 + 2] = pz;

      const mixT = rng();
      const tint = mixT < 0.5 ? _scratchColorA : mixT < 0.8 ? _scratchColorB : _scratchColorC;
      this.colors[p3] = clamp(tint.r, 0.05, 1.0);
      this.colors[p3 + 1] = clamp(tint.g, 0.05, 1.0);
      this.colors[p3 + 2] = clamp(tint.b, 0.05, 1.0);

      this.sizes[cursor] = 0.65 + rng() * 1.65;
      this.randomSeeds[cursor] = rng();
      cursor++;
    }

    this.commitBufferAttributes();
  }

  /**
   * Populates 150K–300K deterministic procedural volumetric formations (`nebula_vortex`,
   * `curl_ribbon`, `depth_strata`) colored from the active `ChannelPalette`.
   */
  public populateProceduralFormation(
    formation: PointCloudFormation,
    palette: ChannelPalette
  ): void {
    const rng = mulberry32(this.seed + (formation === 'nebula_vortex' ? 101 : formation === 'curl_ribbon' ? 202 : 303));

    _scratchColorA.setHex(palette.accent);
    _scratchColorB.setHex(palette.rimColor);
    _scratchColorC.setHex(palette.windowGlow);
    _scratchColorD.setHex(palette.architectureA);

    const n = this.pointCount;

    if (formation === 'curl_ribbon') {
      // Sculpted volumetric multi-strand flow ribbons sweeping over the grounded y=0 plane
      const strands = 5;
      for (let i = 0; i < n; i++) {
        const strand = i % strands;
        const t = rng(); // 0..1 along ribbon length
        const u = (t - 0.5) * 24.0;
        const ribbonAngle = t * Math.PI * 3.4 + strand * 1.256;
        const spread = (rng() - 0.5) * (0.9 + strand * 0.22);
        const thickness = (rng() - 0.5) * 0.65;

        const px = u + Math.sin(ribbonAngle * 0.6) * 1.6 + thickness;
        const py = Math.max(0.15, 2.8 + Math.sin(ribbonAngle) * 1.9 + strand * 0.48 + spread * 0.7);
        const pz = -3.0 + Math.cos(ribbonAngle * 0.85) * 4.8 + spread * 1.4;

        const p3 = i * 3;
        this.positions[p3] = px;
        this.positions[p3 + 1] = py;
        this.positions[p3 + 2] = pz;

        const cA = strand % 2 === 0 ? _scratchColorA : _scratchColorB;
        const cB = strand % 3 === 0 ? _scratchColorC : _scratchColorD;
        this.colors[p3] = clamp(cA.r * (1 - t) + cB.r * t, 0.05, 1.0);
        this.colors[p3 + 1] = clamp(cA.g * (1 - t) + cB.g * t, 0.05, 1.0);
        this.colors[p3 + 2] = clamp(cA.b * (1 - t) + cB.b * t, 0.05, 1.0);

        this.sizes[i] = 0.5 + Math.pow(rng(), 1.4) * 1.7;
        this.randomSeeds[i] = rng();
      }
    } else if (formation === 'depth_strata') {
      // Architectural volumetric depth strata & topographical contour planes grounded at y >= 0
      const layers = 10;
      for (let i = 0; i < n; i++) {
        const layer = i % layers;
        const px = (rng() - 0.5) * 26.0;
        const pz = (rng() - 0.5) * 24.0 - 2.0;
        const ridge =
          Math.sin(px * 0.28 + layer * 0.4) * Math.cos(pz * 0.24 - layer * 0.3) * 1.15;
        const py = Math.max(0.05, layer * 0.75 + ridge + (rng() - 0.5) * 0.14);

        const p3 = i * 3;
        this.positions[p3] = px;
        this.positions[p3 + 1] = py;
        this.positions[p3 + 2] = pz;

        const hNorm = clamp(py / 8.0, 0, 1);
        this.colors[p3] = clamp(_scratchColorD.r * (1 - hNorm) + _scratchColorC.r * hNorm, 0.05, 1.0);
        this.colors[p3 + 1] = clamp(_scratchColorD.g * (1 - hNorm) + _scratchColorC.g * hNorm, 0.05, 1.0);
        this.colors[p3 + 2] = clamp(_scratchColorD.b * (1 - hNorm) + _scratchColorC.b * hNorm, 0.05, 1.0);

        this.sizes[i] = 0.45 + rng() * 1.35;
        this.randomSeeds[i] = rng();
      }
    } else {
      // Default `nebula_vortex` (also fallback): high-density spiral volumetric nebula centered over stage
      const arms = 4;
      for (let i = 0; i < n; i++) {
        const arm = i % arms;
        const r = Math.pow(rng(), 0.72) * 14.5;
        const spin = r * 0.46 + (arm * Math.PI * 2) / arms;
        const scatter = (0.35 + r * 0.14) * (rng() - 0.5) * 2.0;
        const px = Math.cos(spin) * r + scatter;
        const pz = Math.sin(spin) * r - 2.2 + (rng() - 0.5) * (0.4 + r * 0.16);
        const verticalBell = Math.exp(-r * 0.11) * 5.2;
        const py = Math.max(0.1, 2.4 + (rng() - 0.5) * verticalBell + Math.sin(spin * 2.0) * 0.55);

        const p3 = i * 3;
        this.positions[p3] = px;
        this.positions[p3 + 1] = py;
        this.positions[p3 + 2] = pz;

        const radialT = clamp(r / 14.5, 0, 1);
        const colInner = _scratchColorC;
        const colMid = _scratchColorA;
        const colOuter = _scratchColorB;
        const cr =
          radialT < 0.45
            ? colInner.r + (colMid.r - colInner.r) * (radialT / 0.45)
            : colMid.r + (colOuter.r - colMid.r) * ((radialT - 0.45) / 0.55);
        const cg =
          radialT < 0.45
            ? colInner.g + (colMid.g - colInner.g) * (radialT / 0.45)
            : colMid.g + (colOuter.g - colMid.g) * ((radialT - 0.45) / 0.55);
        const cb =
          radialT < 0.45
            ? colInner.b + (colMid.b - colInner.b) * (radialT / 0.45)
            : colMid.b + (colOuter.b - colMid.b) * ((radialT - 0.45) / 0.55);

        this.colors[p3] = clamp(cr, 0.05, 1.0);
        this.colors[p3 + 1] = clamp(cg, 0.05, 1.0);
        this.colors[p3 + 2] = clamp(cb, 0.05, 1.0);

        this.sizes[i] = 0.45 + Math.pow(rng(), 1.35) * 1.85;
        this.randomSeeds[i] = rng();
      }
    }

    this.commitBufferAttributes();
  }

  /**
   * Synchronizes live configuration, GPU uniforms, blending mode, and scene/formation buffers
   * with zero per-frame allocations.
   */
  public update(params: {
    timeSec: number;
    pixelRatio: number;
    config: PointCloudConfig;
    palette: ChannelPalette;
    fogColor: THREE.Color;
    fogDensity: number;
    sceneSignature: string;
    sourceRoots: THREE.Object3D[];
  }): void {
    if (this.disposed) return;

    const {
      timeSec,
      pixelRatio,
      config,
      palette,
      fogColor,
      fogDensity,
      sceneSignature,
      sourceRoots,
    } = params;

    this.config = config;
    const active = config.mode !== 'off';
    this.root.visible = active;
    if (!active) return;

    const countChanged = this.ensureCapacity(config.pointCount);

    // Update blending mode without recompiling unless toggled
    const nextBlending =
      config.blendMode === 'additive' ? THREE.AdditiveBlending : THREE.NormalBlending;
    const nextDepthWrite = config.blendMode !== 'additive';
    if (this.material.blending !== nextBlending || this.material.depthWrite !== nextDepthWrite) {
      this.material.blending = nextBlending;
      this.material.depthWrite = nextDepthWrite;
      this.material.needsUpdate = true;
    }

    // Rebuild GPU point buffers ONLY when formation, point count, palette, or active scene geometry changes
    const buildSig = `${config.formation}|${this.pointCount}|${sceneSignature}`;
    if (countChanged || buildSig !== this.lastBuildSignature) {
      this.lastBuildSignature = buildSig;
      if (config.formation === 'scene_lidar') {
        this.sampleSceneToPointCloud(sourceRoots, palette);
      } else {
        this.populateProceduralFormation(config.formation, palette);
      }
    }

    // Zero-GC uniform updates
    const u = this.material.uniforms;
    u.uTime.value = timeSec;
    u.uPointSize.value = clamp(config.pointSize, 0.08, 3.0);
    u.uPixelRatio.value = clamp(pixelRatio, 1, 2);
    u.uTurbulence.value = clamp(config.turbulence, 0, 2.5);
    u.uNoiseSpeed.value = clamp(config.noiseSpeed, 0, 3.0);
    u.uNoiseScale.value = clamp(config.noiseScale, 0.04, 1.5);
    u.uFocusDistance.value = clamp(config.focusDistance, 1.5, 40.0);
    u.uSoftness.value = clamp(config.softness, 0.1, 1.0);
    u.uOpacity.value = clamp(config.opacity, 0.05, 1.0);
    (u.uFogColor.value as THREE.Color).copy(fogColor);
    u.uFogDensity.value = fogDensity;
    u.uAdditiveBoost.value = config.blendMode === 'additive' ? 1.0 : 0.0;
  }

  public getStats(): PointCloudStats {
    return {
      pointCount: this.pointCount,
      formation: this.config.formation,
      mode: this.config.mode,
      blendMode: this.config.blendMode,
    };
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.geometry.dispose();
    this.material.dispose();
    this.root.clear();
  }
}
