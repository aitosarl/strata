import * as THREE from 'three';
import type { EnvironmentArchetype } from '../../types/story3d';
import {
  getFlowAssetUrl,
  type FlowLayerAsset,
  type FlowLayerRole,
  type FlowScenePack,
} from '../../api/flowPackClient';
import {
  createBuiltStyleMaterials,
  createStyleContactShadow,
  disposeObjectTree,
  tagStyleOwnership,
  type BuiltStyleCharacter,
  type BuiltStyleEnvironment,
  type BuiltStyleLightingRig,
  type BuiltStyleMaterials,
  type StyleCharacterPoseState,
  type StyleLightingState,
  type StylePack,
  type StylePackPalette,
} from '../stylePack';
import {
  DEFAULT_SAHARA_CONFIG,
  applySaharaMoodOverride,
  sanitizeSaharaConfig,
  type FlowSceneSequenceItem,
  type SaharaNocturneConfig,
} from './moodPresets';
import {
  createSaharaFallbackTexture,
  createSaharaLayerMaterial,
  type SaharaFallbackTexture,
  type SaharaLayerUniforms,
} from './saharaLayerMaterial';

const STYLE_ID = 'sahara-nocturne' as const;

export const SAHARA_CAMERA_BASE_Z = 6.2;
export const SAHARA_CAMERA_FOV_DEG = 36;
export const SAHARA_CAMERA_TARGET_Z = -1.5;

const DEFAULT_PALETTE: StylePackPalette = {
  bg: 0x0b1226,
  fog: 0x0b1226,
  ground: 0x13233e,
  groundAccent: 0x1d3557,
  architecturePrimary: 0x1d3557,
  architectureSecondary: 0x2e476b,
  roof: 0x0b1226,
  propPrimary: 0x1d3557,
  propAccent: 0x4ee2ff,
  actorPrimary: 0x0b1226,
  actorSecondary: 0x1d3557,
  actorAccent: 0x4ee2ff,
  actorSkin: 0xd99b52,
  actorHair: 0x0b1226,
  emissiveAccent: 0x4ee2ff,
  lineColor: 0x0b1226,
};

export interface SaharaSequenceGroupEntry {
  entry: FlowSceneSequenceItem;
  pack: FlowScenePack | null;
  group: THREE.Group;
  materials: THREE.ShaderMaterial[];
  planes: BuiltSaharaPlane[];
  heroPlane: BuiltSaharaPlane | null;
  loadPromise: Promise<void>;
  dispose: () => void;
}

export interface SaharaSequenceEvalResult {
  activeIndex: number;
  activeEntry: FlowSceneSequenceItem;
  localT: number;
  effectiveConfig: SaharaNocturneConfig;
  camOffsetX: number;
  camOffsetY: number;
  camZ: number;
}

export interface SaharaNocturneController {
  setFlowPack: (pack: FlowScenePack | null, onTextureLoaded?: () => void) => void;
  setSceneSequence: (
    sceneSequence: FlowSceneSequenceItem[],
    savedFlowPacks: FlowScenePack[],
    onTextureLoaded?: () => void
  ) => Promise<void>;
  updateSequenceAtTime: (
    timeSec: number,
    baseConfig: SaharaNocturneConfig
  ) => SaharaSequenceEvalResult | null;
  preloadFlowPacks: (packs: FlowScenePack[], onAllLoaded?: () => void) => Promise<void>;
  getLoadedPackSignature: () => string;
  applyLighting: (state: StyleLightingState) => void;
  applySaharaConfig: (config: SaharaNocturneConfig, timeSec: number) => void;
  setPointerMotion: (
    uvX: number,
    uvY: number,
    velX: number,
    velY: number,
    accumX: number,
    accumY: number
  ) => void;
  updateParallax: (camOffsetX: number, camOffsetY: number, parallaxStrength?: number) => void;
  dispose: () => void;
}

interface BuiltSaharaPlane {
  layerId: string;
  role: FlowLayerRole;
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  uniforms: SaharaLayerUniforms;
  loadedTextures: THREE.Texture[];
  baseZ: number;
  baseWidth: number;
  baseHeight: number;
  overscan: number;
  layerScale: number;
  offsetX: number;
  offsetY: number;
  parallaxFactor: number;
}

/** Deterministic PRNG for starfield & desert dust motes (identical in live preview and MP4 export). */
function seededRand(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Uniform 1.18x overscan across all perspective Z-layers so edges never appear during push-in/pan. */
const SAHARA_LAYER_OVERSCAN = 1.18;

function getSaharaOverscanForRole(_role: FlowLayerRole): number {
  return SAHARA_LAYER_OVERSCAN;
}

/**
 * Deterministic role -> Z-depth mapping (never re-sorted or overwritten):
 * - background: z = -14
 * - midground: z = -5
 * - hero_cutout: z = 0
 * - foreground: z = +1.5
 */
function resolveSaharaZDepth(layer: FlowLayerAsset): number {
  switch (layer.role) {
    case 'background':
      return -14.0;
    case 'midground':
      return -5.0;
    case 'foreground':
      return 1.5;
    case 'hero_cutout':
    default:
      return 0.0;
  }
}

/**
 * Deterministic role -> renderOrder mapping:
 * - background: 0
 * - midground: 1
 * - hero_cutout: 2
 * - foreground: 3
 */
function resolveSaharaRenderOrder(role: FlowLayerRole): number {
  switch (role) {
    case 'background':
      return 0;
    case 'midground':
      return 1;
    case 'hero_cutout':
      return 2;
    case 'foreground':
      return 3;
    default:
      return 2;
  }
}

function resolveSaharaParallaxFactor(layer: FlowLayerAsset): number {
  switch (layer.role) {
    case 'background':
      return 0.08;
    case 'midground':
      return 0.45;
    case 'hero_cutout':
    case 'foreground':
    default:
      return 1.0;
  }
}

/** Z-distance atmospheric haze strength: -14 (1.0) and -5 (0.45) get aerial depth veil; 0 & +1.5 stay crisp. */
function getSaharaDepthNorm(role: FlowLayerRole): number {
  switch (role) {
    case 'background':
      return 1.0;
    case 'midground':
      return 0.45;
    case 'hero_cutout':
    case 'foreground':
    default:
      return 0.0;
  }
}

/** Perspective frustum scale at layerZ relative to z = 0: `(cameraZ - layerZ) / cameraZ`. */
function computeFrustumScaleAtZ(layerZ: number): number {
  return Math.max(0.15, (SAHARA_CAMERA_BASE_Z - layerZ) / SAHARA_CAMERA_BASE_Z);
}

function computeFrustumHeightAtZ(layerZ: number): number {
  const heightAtZero =
    2 * SAHARA_CAMERA_BASE_Z * Math.tan(THREE.MathUtils.degToRad(SAHARA_CAMERA_FOV_DEG * 0.5));
  return heightAtZero * computeFrustumScaleAtZ(layerZ);
}

/**
 * Signature for texture/geometry lifecycle only (intentionally excludes scale/offsetX/offsetY
 * so dragging Hero Size / X / Y sliders updates meshes live in O(1) with zero texture reload).
 */
function computePackSignature(pack: FlowScenePack | null): string {
  if (!pack) return 'procedural_sahara_diorama';
  const layerSig = pack.layers
    .map((l, idx) => `${idx}:${l.id}:${l.role}:${l.file}`)
    .join('|');
  return `${pack.packId}@${pack.createdAt}@${pack.aspectRatio}@${layerSig}`;
}

/** Applies base frustum dimensions, user scale (0.2–2.5), and normalized XY offsets (-1..1) onto a layer mesh. */
function applyPlaneTransform(plane: BuiltSaharaPlane): { posX: number; posY: number; width: number; height: number } {
  const safeScale = THREE.MathUtils.clamp(
    Number.isFinite(plane.layerScale) ? plane.layerScale : 1.0,
    0.2,
    2.5
  );
  const safeOffX = THREE.MathUtils.clamp(
    Number.isFinite(plane.offsetX) ? plane.offsetX : 0,
    -1,
    1
  );
  const safeOffY = THREE.MathUtils.clamp(
    Number.isFinite(plane.offsetY) ? plane.offsetY : 0,
    -1,
    1
  );

  const width = plane.baseWidth * safeScale;
  const height = plane.baseHeight * safeScale;
  const frustumH = computeFrustumHeightAtZ(plane.baseZ);
  const frustumW = frustumH * (16 / 9);
  const posX = safeOffX * frustumW * 0.5;
  const posY = safeOffY * frustumH * 0.5;

  plane.mesh.scale.set(width, height, 1);
  plane.mesh.position.set(posX, posY, plane.baseZ);
  return { posX, posY, width, height };
}

/** Converts normalized Glow Pool coordinates (-1..1) into hero-plane world XY coordinates. */
function computeGlowPoolWorldXY(cfg: SaharaNocturneConfig): [number, number] {
  const heroH = computeFrustumHeightAtZ(0);
  const heroW = heroH * (16 / 9);
  return [cfg.glowPoolX * heroW * 0.44, cfg.glowPoolY * heroH * 0.46];
}

/** Soft grounded elliptical contact shadow directly beneath hero_cutout feet. */
interface SaharaContactShadowHandle {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  setGeometryMetrics: (heroWidth: number, heroHeight: number, heroZ: number) => void;
  updateConfig: (cfg: SaharaNocturneConfig, hasHero: boolean) => void;
  setParallaxOffset: (ox: number, oy: number) => void;
  dispose: () => void;
}

function createSaharaContactShadow(): SaharaContactShadowHandle {
  const geo = new THREE.PlaneGeometry(1, 1);
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uOpacity: { value: DEFAULT_SAHARA_CONFIG.contactShadowOpacity },
      uShadowColor: { value: new THREE.Color(DEFAULT_SAHARA_CONFIG.shadowColor) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform float uOpacity;
      uniform vec3 uShadowColor;
      varying vec2 vUv;
      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float r2 = dot(p, p);
        if (r2 >= 1.0) discard;
        float core = exp(-r2 * 4.6);
        float penumbra = pow(clamp(1.0 - r2, 0.0, 1.0), 2.0);
        float alpha = clamp((core * 0.68 + penumbra * 0.42) * uOpacity, 0.0, 0.94);
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(uShadowColor, alpha);
      }
    `,
    transparent: true,
    depthTest: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const mesh = new THREE.Mesh(geo, material);
  mesh.name = 'sahara_hero_contact_shadow';
  mesh.visible = false;
  mesh.renderOrder = 1;
  mesh.frustumCulled = false;

  let cachedHeroW = 2.6;
  let cachedHeroH = 4.0;
  let cachedHeroZ = 0;
  let cachedOffsetY = DEFAULT_SAHARA_CONFIG.contactShadowY;
  let parallaxX = 0;
  let parallaxY = 0;

  const syncTransform = () => {
    const shadowW = cachedHeroW * 0.42;
    const shadowH = cachedHeroH * 0.088;
    mesh.scale.set(shadowW, shadowH, 1);
    mesh.position.set(
      parallaxX,
      parallaxY + cachedOffsetY * cachedHeroH,
      cachedHeroZ - 0.05
    );
  };

  return {
    mesh,
    material,
    setGeometryMetrics: (heroWidth, heroHeight, heroZ) => {
      cachedHeroW = Math.max(0.5, heroWidth);
      cachedHeroH = Math.max(0.5, heroHeight);
      cachedHeroZ = heroZ;
      syncTransform();
    },
    updateConfig: (cfg, hasHero) => {
      const opacity = THREE.MathUtils.clamp(cfg.contactShadowOpacity, 0, 1);
      cachedOffsetY = THREE.MathUtils.clamp(cfg.contactShadowY, -0.5, 0.5);
      material.uniforms.uOpacity.value = opacity;
      material.uniforms.uShadowColor.value.set(cfg.shadowColor).multiplyScalar(0.42);
      mesh.visible = hasHero && opacity > 0.008;
      syncTransform();
    },
    setParallaxOffset: (ox, oy) => {
      parallaxX = ox;
      parallaxY = oy;
      syncTransform();
    },
    dispose: () => {
      geo.dispose();
      material.dispose();
    },
  };
}

/**
 * Optional Campfire / Moon Glow Pool (`AdditiveBlending` radial ShaderMaterial plane).
 * Anchored at configurable (x, y) in stage space with smooth exponential + quadratic falloff
 * and subtle deterministic atmospheric breath.
 */
interface SaharaGlowPoolHandle {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  updateConfig: (cfg: SaharaNocturneConfig, evalTimeSec: number) => void;
  setParallaxOffset: (ox: number, oy: number) => void;
  dispose: () => void;
}

function createSaharaGlowPool(): SaharaGlowPoolHandle {
  const geo = new THREE.PlaneGeometry(1, 1);
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(DEFAULT_SAHARA_CONFIG.glowPoolColor) },
      uIntensity: { value: DEFAULT_SAHARA_CONFIG.glowPoolIntensity },
      uTime: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform vec3 uColor;
      uniform float uIntensity;
      uniform float uTime;
      varying vec2 vUv;

      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        if (r >= 1.0) discard;

        // Gentle multi-harmonic campfire flickering pulse driven by uTime
        // Combines a calm ember swell, phase-modulated flame breathing, and soft micro-flicker
        float slowBreath = 0.5 + 0.5 * sin(uTime * 1.85);
        float midPulse = 0.5 + 0.5 * sin(uTime * 4.35 + 0.85 * sin(uTime * 1.25));
        float microFlicker = 0.5 + 0.5 * sin(uTime * 8.9 + 1.35 * cos(uTime * 3.1));
        float pulseNorm = slowBreath * 0.48 + midPulse * 0.34 + microFlicker * 0.18;
        float pulseGain = mix(0.86, 1.12, pulseNorm);

        // Subtle organic radial breathing + whisper-soft angular firelight shimmer
        float angle = atan(p.y, p.x);
        float angularShimmer =
          sin(angle * 3.0 - uTime * 3.2) * 0.016 +
          cos(angle * 5.0 + uTime * 5.1) * 0.008;
        float radiusBreath = 1.0 + (pulseNorm - 0.5) * 0.09 + angularShimmer * r * (1.0 - r) * 2.4;
        float rEff = clamp(r / max(0.75, radiusBreath), 0.0, 1.0);

        // Smooth inner core + wide atmospheric scatter halo (zero hard cone/disc edges)
        float innerCore = exp(-rEff * rEff * 11.2);
        float midHalo = exp(-rEff * rEff * 3.35);
        float outerMist = pow(clamp(1.0 - rEff, 0.0, 1.0), 2.35);

        // Subtle traveling radial ripple so the outer scatter breathes smoothly outward
        float ripple = 0.965 + 0.035 * sin(uTime * 3.6 - r * 3.2);
        float energy =
          (innerCore * 0.72 + midHalo * 0.37 + outerMist * 0.16) *
          uIntensity *
          pulseGain *
          ripple;
        energy = clamp(energy, 0.0, 0.90);

        if (energy < 0.003) discard;

        // Hot white-tinted center gently warms and brightens on pulse crests
        vec3 coreColor = mix(
          uColor,
          vec3(1.0, 0.975, 0.94),
          clamp(innerCore * (0.56 + 0.14 * pulseNorm), 0.0, 0.85)
        );
        gl_FragColor = vec4(coreColor * energy, energy);
      }
    `,
    transparent: true,
    depthTest: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });

  const mesh = new THREE.Mesh(geo, material);
  mesh.name = 'sahara_campfire_moon_glow_pool';
  mesh.renderOrder = 4;
  mesh.frustumCulled = false;

  let baseX = 0;
  let baseY = 0;
  let parallaxX = 0;
  let parallaxY = 0;

  const syncPos = () => {
    mesh.position.set(baseX + parallaxX, baseY + parallaxY, 0.14);
  };

  return {
    mesh,
    material,
    updateConfig: (cfg, evalTimeSec) => {
      const enabled = cfg.glowPoolEnabled && cfg.glowPoolIntensity > 0.01;
      mesh.visible = enabled;
      if (!enabled) return;

      const [wx, wy] = computeGlowPoolWorldXY(cfg);
      baseX = wx;
      baseY = wy;

      const dia = Math.max(1.2, cfg.glowPoolRadius * 4.4);
      mesh.scale.set(dia, dia * 0.88, 1);

      material.uniforms.uColor.value.set(cfg.glowPoolColor);
      material.uniforms.uIntensity.value = THREE.MathUtils.clamp(cfg.glowPoolIntensity, 0, 1.5);
      material.uniforms.uTime.value = evalTimeSec;
      syncPos();
    },
    setParallaxOffset: (ox, oy) => {
      parallaxX = ox;
      parallaxY = oy;
      syncPos();
    },
    dispose: () => {
      geo.dispose();
      material.dispose();
    },
  };
}

/** Deterministic Saharan starfield (z = -11.4, 0.08 parallax) + pointer-reactive drifting desert dust-motes. */
interface SaharaAtmosphereParticlesHandle {
  starPoints: THREE.Points;
  dustPoints: THREE.Points;
  updateConfig: (cfg: SaharaNocturneConfig, evalTimeSec: number) => void;
  setPointerMotion: (
    uvX: number,
    uvY: number,
    velX: number,
    velY: number,
    accumX: number,
    accumY: number
  ) => void;
  setParallax: (bgX: number, bgY: number, midX: number, midY: number) => void;
  dispose: () => void;
}

function createSaharaAtmosphereParticles(seed = 202612): SaharaAtmosphereParticlesHandle {
  // 1. Starfield across upper desert sky at z = -13.4 (in front of background -14, behind midground -5)
  const starRng = seededRand(seed + 101);
  const starCount = 180;
  const starPos = new Float32Array(starCount * 3);
  const starSeeds = new Float32Array(starCount);
  const starSizes = new Float32Array(starCount);

  const bgH = computeFrustumHeightAtZ(-13.4) * 1.18;
  const bgW = bgH * 2.1;

  for (let i = 0; i < starCount; i++) {
    starPos[i * 3 + 0] = (starRng() - 0.5) * bgW;
    // Concentrate stars across upper 68% of sky vault
    starPos[i * 3 + 1] = -bgH * 0.08 + Math.pow(starRng(), 0.72) * bgH * 0.56;
    starPos[i * 3 + 2] = -13.4 + starRng() * 0.4;
    starSeeds[i] = starRng();
    starSizes[i] = 1.1 + Math.pow(starRng(), 2.2) * 2.8;
  }

  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  starGeo.setAttribute('aSeed', new THREE.BufferAttribute(starSeeds, 1));
  starGeo.setAttribute('aSize', new THREE.BufferAttribute(starSizes, 1));

  const starMat = new THREE.ShaderMaterial({
    uniforms: {
      uTimeSec: { value: 0.0 },
      uIntensity: { value: DEFAULT_SAHARA_CONFIG.starShimmerIntensity },
      uColor: { value: new THREE.Color(DEFAULT_SAHARA_CONFIG.highlightColor) },
      uPixelRatio: {
        value: typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1,
      },
    },
    vertexShader: /* glsl */ `
      attribute float aSeed;
      attribute float aSize;
      uniform float uTimeSec;
      uniform float uPixelRatio;
      varying float vTwinkle;

      void main() {
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPos;
        float speed = 0.8 + fract(aSeed * 13.7) * 2.2;
        float twinkle = 0.38 + 0.62 * (0.5 + 0.5 * sin(uTimeSec * speed + aSeed * 43.9));
        vTwinkle = twinkle;
        gl_PointSize = aSize * uPixelRatio * (0.85 + 0.25 * twinkle);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform vec3 uColor;
      uniform float uIntensity;
      varying float vTwinkle;

      void main() {
        vec2 d = gl_PointCoord - vec2(0.5);
        float r = length(d) * 2.0;
        if (r > 1.0) discard;
        float core = exp(-r * r * 7.5);
        float halo = smoothstep(1.0, 0.0, r) * 0.35;
        float a = clamp((core + halo) * vTwinkle * uIntensity * 0.88, 0.0, 0.9);
        if (a < 0.005) discard;
        vec3 col = mix(uColor, vec3(0.95, 0.98, 1.0), 0.62);
        gl_FragColor = vec4(col * a, a);
      }
    `,
    transparent: true,
    depthTest: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const starPoints = new THREE.Points(starGeo, starMat);
  starPoints.name = 'sahara_starfield_shimmer';
  starPoints.renderOrder = 0;
  starPoints.frustumCulled = false;

  // 2. Drifting desert dust motes & campfire embers between dunes (-3.4) and hero (0.2)
  const dustRng = seededRand(seed + 409);
  const dustCount = 72;
  const dustPos = new Float32Array(dustCount * 3);
  const dustSeeds = new Float32Array(dustCount);
  const dustSizes = new Float32Array(dustCount);

  for (let i = 0; i < dustCount; i++) {
    dustPos[i * 3 + 0] = (dustRng() - 0.5) * 6.4;
    dustPos[i * 3 + 1] = (dustRng() - 0.5) * 3.8;
    dustPos[i * 3 + 2] = -3.4 + dustRng() * 3.6;
    dustSeeds[i] = dustRng();
    dustSizes[i] = 1.4 + dustRng() * 2.4;
  }

  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  dustGeo.setAttribute('aSeed', new THREE.BufferAttribute(dustSeeds, 1));
  dustGeo.setAttribute('aSize', new THREE.BufferAttribute(dustSizes, 1));

  const dustMat = new THREE.ShaderMaterial({
    uniforms: {
      uTimeSec: { value: 0.0 },
      uOpacity: { value: DEFAULT_SAHARA_CONFIG.dustMotesOpacity },
      uColor: { value: new THREE.Color(DEFAULT_SAHARA_CONFIG.glowPoolColor) },
      uPointerUv: { value: new THREE.Vector2(0.5, 0.5) },
      uPointerVelocity: { value: new THREE.Vector2(0.0, 0.0) },
      uPointerDriftAccum: { value: new THREE.Vector2(0.0, 0.0) },
      uPixelRatio: {
        value: typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1,
      },
    },
    vertexShader: /* glsl */ `
      attribute float aSeed;
      attribute float aSize;
      uniform float uTimeSec;
      uniform float uPixelRatio;
      uniform vec2 uPointerUv;
      uniform vec2 uPointerVelocity;
      uniform vec2 uPointerDriftAccum;
      varying float vAlpha;

      void main() {
        vec3 pos = position;
        // Desert wind breeze across X + gentle thermal rise along Y + interactive pointer velocity drift
        float speedX = 0.09 + fract(aSeed * 11.3) * 0.11;
        float driftScale = 0.7 + fract(aSeed * 7.9) * 0.85;
        vec2 pointerWorld = vec2((uPointerUv.x - 0.5) * 6.4, (uPointerUv.y - 0.5) * 3.8);
        vec2 toPointer = pos.xy - pointerWorld;
        float pointerWake = exp(-dot(toPointer, toPointer) * 0.35);

        float advX = pos.x + uTimeSec * speedX + uPointerDriftAccum.x * 0.9 * driftScale + uPointerVelocity.x * 0.24 * pointerWake;
        float advY = pos.y + uTimeSec * (0.035 + fract(aSeed * 5.7) * 0.04) + sin(uTimeSec * 0.7 + aSeed * 19.0) * 0.08 + uPointerDriftAccum.y * 0.65 * driftScale + uPointerVelocity.y * 0.2 * pointerWake;

        pos.x = mod(advX + 3.4, 6.8) - 3.4;
        pos.y = mod(advY + 1.9, 3.8) - 1.9;
        pos.z += cos(uTimeSec * 0.25 + aSeed * 17.3) * 0.08;

        vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
        gl_Position = projectionMatrix * mvPos;
        float velBoost = 1.0 + clamp(length(uPointerVelocity) * 0.28 * (0.4 + pointerWake), 0.0, 0.75);
        gl_PointSize = aSize * uPixelRatio * velBoost * (11.5 / max(1.6, -mvPos.z));

        float shimmer = 0.35 + 0.65 * sin(uTimeSec * 1.45 + aSeed * 29.7);
        float edgeFade = smoothstep(3.4, 1.8, abs(pos.x)) * smoothstep(1.9, 0.9, abs(pos.y));
        vAlpha = shimmer * edgeFade * (1.0 + pointerWake * min(0.6, length(uPointerVelocity) * 0.35));
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform vec3 uColor;
      uniform float uOpacity;
      varying float vAlpha;

      void main() {
        vec2 d = gl_PointCoord - vec2(0.5);
        float r = length(d) * 2.0;
        if (r > 1.0) discard;
        float disc = smoothstep(1.0, 0.12, r);
        float a = clamp(disc * vAlpha * uOpacity * 0.58, 0.0, 0.55);
        if (a < 0.004) discard;
        gl_FragColor = vec4(uColor * a, a);
      }
    `,
    transparent: true,
    depthTest: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const dustPoints = new THREE.Points(dustGeo, dustMat);
  dustPoints.name = 'sahara_desert_dust_motes';
  dustPoints.renderOrder = 5;
  dustPoints.frustumCulled = false;

  return {
    starPoints,
    dustPoints,
    updateConfig: (cfg, evalTimeSec) => {
      const starOn = cfg.starShimmerIntensity > 0.01;
      starPoints.visible = starOn;
      if (starOn) {
        starMat.uniforms.uTimeSec.value = evalTimeSec;
        starMat.uniforms.uIntensity.value = THREE.MathUtils.clamp(cfg.starShimmerIntensity, 0, 1);
        starMat.uniforms.uColor.value.set(cfg.highlightColor);
      }

      const dustOn = cfg.dustMotesOpacity > 0.01;
      dustPoints.visible = dustOn;
      if (dustOn) {
        dustMat.uniforms.uTimeSec.value = evalTimeSec;
        dustMat.uniforms.uOpacity.value = THREE.MathUtils.clamp(cfg.dustMotesOpacity, 0, 1);
        dustMat.uniforms.uColor.value.set(
          cfg.glowPoolEnabled ? cfg.glowPoolColor : cfg.highlightColor
        );
      }
    },
    setPointerMotion: (uvX, uvY, velX, velY, accumX, accumY) => {
      dustMat.uniforms.uPointerUv.value.set(uvX, uvY);
      dustMat.uniforms.uPointerVelocity.value.set(velX, velY);
      dustMat.uniforms.uPointerDriftAccum.value.set(accumX, accumY);
    },
    setParallax: (bgX, bgY, midX, midY) => {
      starPoints.position.set(bgX, bgY, 0);
      dustPoints.position.set(midX, midY, 0);
    },
    dispose: () => {
      starGeo.dispose();
      starMat.dispose();
      dustGeo.dispose();
      dustMat.dispose();
    },
  };
}

/**
 * Generates procedural grayscale/luminance-encoded CanvasTextures for the default
 * Nànnuflày 3-layer Sahara diorama (used automatically when no FlowScenePack is loaded).
 * Because they pass through `saharaLayerMaterial`, switching any of the 4 duotone moods
 * or dragging the Campfire / Moon Glow Pool transforms the entire scene immediately.
 */
function createProceduralSaharaLayerTextures(): {
  background: THREE.CanvasTexture;
  midground: THREE.CanvasTexture;
  hero: THREE.CanvasTexture;
} {
  // 1. Background sky + vast far Sahara ridge (z = -12)
  const bgCanvas = document.createElement('canvas');
  bgCanvas.width = 1024;
  bgCanvas.height = 576;
  const bgCtx = bgCanvas.getContext('2d');
  if (bgCtx) {
    const skyGrad = bgCtx.createLinearGradient(0, 0, 0, 576);
    skyGrad.addColorStop(0.0, '#18181c');
    skyGrad.addColorStop(0.45, '#52525a');
    skyGrad.addColorStop(0.72, '#d8d8dc');
    skyGrad.addColorStop(0.78, '#8a8a90');
    skyGrad.addColorStop(1.0, '#36363c');
    bgCtx.fillStyle = skyGrad;
    bgCtx.fillRect(0, 0, 1024, 576);

    // Subtle crescent moon / sun halo on the vast sky vault
    const moonGrad = bgCtx.createRadialGradient(710, 152, 8, 710, 152, 118);
    moonGrad.addColorStop(0, 'rgba(255,255,255,0.92)');
    moonGrad.addColorStop(0.24, 'rgba(240,240,245,0.42)');
    moonGrad.addColorStop(1, 'rgba(255,255,255,0)');
    bgCtx.fillStyle = moonGrad;
    bgCtx.fillRect(580, 30, 260, 260);

    // Distant flat-topped Saharan mesa & low erg horizon silhouette
    bgCtx.fillStyle = '#484850';
    bgCtx.beginPath();
    bgCtx.moveTo(0, 420);
    bgCtx.quadraticCurveTo(180, 365, 360, 398);
    bgCtx.lineTo(420, 355);
    bgCtx.lineTo(540, 355);
    bgCtx.lineTo(590, 396);
    bgCtx.quadraticCurveTo(800, 360, 1024, 412);
    bgCtx.lineTo(1024, 576);
    bgCtx.lineTo(0, 576);
    bgCtx.closePath();
    bgCtx.fill();
  }
  const background = new THREE.CanvasTexture(bgCanvas);
  background.colorSpace = THREE.SRGBColorSpace;
  background.minFilter = THREE.LinearFilter;
  background.magFilter = THREE.LinearFilter;
  background.generateMipmaps = false;
  background.needsUpdate = true;

  // 2. Midground sweeping dunes + rocky outcrop silhouette (z = -4, transparent upper sky)
  const midCanvas = document.createElement('canvas');
  midCanvas.width = 1024;
  midCanvas.height = 576;
  const midCtx = midCanvas.getContext('2d');
  if (midCtx) {
    midCtx.clearRect(0, 0, 1024, 576);

    // Secondary sweeping dune crest (lit face)
    const duneGrad1 = midCtx.createLinearGradient(0, 340, 0, 576);
    duneGrad1.addColorStop(0, '#9e9ea6');
    duneGrad1.addColorStop(0.45, '#54545c');
    duneGrad1.addColorStop(1, '#26262c');
    midCtx.fillStyle = duneGrad1;
    midCtx.beginPath();
    midCtx.moveTo(0, 430);
    midCtx.bezierCurveTo(220, 330, 480, 370, 740, 415);
    midCtx.bezierCurveTo(860, 434, 960, 392, 1024, 378);
    midCtx.lineTo(1024, 576);
    midCtx.lineTo(0, 576);
    midCtx.closePath();
    midCtx.fill();

    // Graphic shadow-side slip face of sweeping dune (signature Nànnuflày sharp dune ridge)
    midCtx.fillStyle = '#1c1c22';
    midCtx.beginPath();
    midCtx.moveTo(0, 448);
    midCtx.bezierCurveTo(185, 365, 390, 412, 620, 456);
    midCtx.bezierCurveTo(790, 486, 930, 445, 1024, 430);
    midCtx.lineTo(1024, 576);
    midCtx.lineTo(0, 576);
    midCtx.closePath();
    midCtx.fill();

    // Wind-carved rock spire on left flank
    midCtx.fillStyle = '#15151a';
    midCtx.beginPath();
    midCtx.moveTo(64, 468);
    midCtx.lineTo(106, 356);
    midCtx.lineTo(148, 374);
    midCtx.lineTo(176, 336);
    midCtx.lineTo(224, 452);
    midCtx.closePath();
    midCtx.fill();
  }
  const midground = new THREE.CanvasTexture(midCanvas);
  midground.colorSpace = THREE.SRGBColorSpace;
  midground.minFilter = THREE.LinearFilter;
  midground.magFilter = THREE.LinearFilter;
  midground.generateMipmaps = false;
  midground.needsUpdate = true;

  // 3. Hero cutout: robed desert traveler seated beside a small hearth (z = 0, transparent bg)
  const heroCanvas = document.createElement('canvas');
  heroCanvas.width = 768;
  heroCanvas.height = 768;
  const hCtx = heroCanvas.getContext('2d');
  if (hCtx) {
    hCtx.clearRect(0, 0, 768, 768);

    // Cloaked Saharan nomad silhouette standing/kneeling slightly left of the campfire pool
    const bodyGrad = hCtx.createLinearGradient(255, 290, 415, 635);
    bodyGrad.addColorStop(0, '#464652');
    bodyGrad.addColorStop(0.55, '#1d1d24');
    bodyGrad.addColorStop(1, '#101016');
    hCtx.fillStyle = bodyGrad;

    // Flowing desert cloak / burnous
    hCtx.beginPath();
    hCtx.moveTo(334, 316);
    hCtx.quadraticCurveTo(286, 375, 260, 492);
    hCtx.quadraticCurveTo(246, 565, 258, 632);
    hCtx.lineTo(392, 632);
    hCtx.quadraticCurveTo(404, 545, 388, 450);
    hCtx.quadraticCurveTo(378, 375, 358, 320);
    hCtx.closePath();
    hCtx.fill();

    // Head & desert turban / tagelmust
    hCtx.fillStyle = '#24242e';
    hCtx.beginPath();
    hCtx.ellipse(342, 292, 30, 34, -0.06, 0, Math.PI * 2);
    hCtx.fill();

    // Scarf tail catching desert wind
    hCtx.fillStyle = '#2e2e38';
    hCtx.beginPath();
    hCtx.moveTo(318, 312);
    hCtx.quadraticCurveTo(266, 326, 212, 360);
    hCtx.quadraticCurveTo(254, 354, 308, 342);
    hCtx.closePath();
    hCtx.fill();

    // Tall walking staff planted into the dune
    hCtx.strokeStyle = '#383844';
    hCtx.lineWidth = 7;
    hCtx.lineCap = 'round';
    hCtx.beginPath();
    hCtx.moveTo(418, 256);
    hCtx.lineTo(396, 634);
    hCtx.stroke();

    // Rim-lit edge highlight along the campfire-facing cloak fold
    hCtx.strokeStyle = '#d4d4de';
    hCtx.lineWidth = 4;
    hCtx.beginPath();
    hCtx.moveTo(360, 326);
    hCtx.quadraticCurveTo(384, 412, 390, 524);
    hCtx.quadraticCurveTo(393, 582, 388, 628);
    hCtx.stroke();

    // Small campfire stones & crossed twigs on right of figure (near glowPoolX = +0.08, y = -0.32)
    hCtx.fillStyle = '#181820';
    hCtx.beginPath();
    hCtx.ellipse(472, 628, 36, 11, 0, 0, Math.PI * 2);
    hCtx.fill();

    // Stylized Nànnuflày flame silhouette at the heart of the glow pool
    const flameGrad = hCtx.createLinearGradient(472, 578, 472, 628);
    flameGrad.addColorStop(0, '#ffffff');
    flameGrad.addColorStop(0.55, '#dcdce6');
    flameGrad.addColorStop(1, '#7a7a88');
    hCtx.fillStyle = flameGrad;
    hCtx.beginPath();
    hCtx.moveTo(454, 624);
    hCtx.quadraticCurveTo(452, 594, 472, 568);
    hCtx.quadraticCurveTo(492, 596, 488, 624);
    hCtx.closePath();
    hCtx.fill();
  }
  const hero = new THREE.CanvasTexture(heroCanvas);
  hero.colorSpace = THREE.SRGBColorSpace;
  hero.minFilter = THREE.LinearFilter;
  hero.magFilter = THREE.LinearFilter;
  hero.generateMipmaps = false;
  hero.needsUpdate = true;

  return { background, midground, hero };
}

function buildMaterials(_palette?: Partial<StylePackPalette>): BuiltStyleMaterials {
  const backdropMat = new THREE.MeshBasicMaterial({ color: 0x0b1226 });
  return createBuiltStyleMaterials(STYLE_ID, { backdrop: backdropMat }, []);
}

function buildLightingRig(initialState: StyleLightingState): BuiltStyleLightingRig {
  const root = new THREE.Group();
  root.name = 'sahara_nocturne_lighting_rig';

  const keyLight = new THREE.DirectionalLight(0x4ee2ff, 1.25);
  keyLight.position.set(2, 3, 5);
  const fillLight = new THREE.HemisphereLight(0x1d3557, 0x0b1226, 0.72);
  const rimLight = new THREE.DirectionalLight(0x4ee2ff, 0.95);
  rimLight.position.set(-4, 3, -3);

  root.add(keyLight, fillLight, rimLight);

  const fog = new THREE.FogExp2(0x0b1226, 0.012);
  const backgroundColor = new THREE.Color(0x0b1226);

  const applyState = (state: StyleLightingState) => {
    keyLight.color.set(state.keyColor);
    keyLight.intensity = state.keyIntensity;
    fillLight.color.set(state.fillColor);
    fillLight.intensity = state.ambientFill;
    rimLight.color.set(state.rimColor);
    rimLight.intensity = state.rimIntensity;
    fog.density = Math.max(0.004, Math.min(0.03, state.fogDensity * 0.45));
  };

  applyState(initialState);
  tagStyleOwnership(root, STYLE_ID, 'environment');

  return {
    styleId: STYLE_ID,
    root,
    keyLight,
    fillLight,
    rimLight,
    accentLights: [],
    fog,
    backgroundColor,
    toneMapping: THREE.ACESFilmicToneMapping,
    toneMappingExposure: 1.0,
    shadowMapType: THREE.PCFSoftShadowMap,
    applyState,
    dispose: () => {
      disposeObjectTree(root);
    },
  };
}

function buildEnvironment(
  setId: EnvironmentArchetype,
  seed: number,
  _materials?: BuiltStyleMaterials
): BuiltStyleEnvironment {
  const root = new THREE.Group();
  root.name = `sahara_nocturne_env_${setId}`;

  const backgroundGroup = new THREE.Group();
  backgroundGroup.name = 'sahara_nocturne_bg_group';
  const midgroundGroup = new THREE.Group();
  midgroundGroup.name = 'sahara_nocturne_mid_group';
  const foregroundGroup = new THREE.Group();
  foregroundGroup.name = 'sahara_nocturne_fg_group';

  const heroContactShadow = createSaharaContactShadow();
  midgroundGroup.add(heroContactShadow.mesh);

  const glowPool = createSaharaGlowPool();
  const atmosphereParticles = createSaharaAtmosphereParticles(seed || 202612);

  // Hidden lightweight ground & sky anchors to satisfy BuiltStyleEnvironment contract
  const groundMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ color: 0x0b1226, visible: false })
  );
  groundMesh.visible = false;
  groundMesh.name = 'sahara_nocturne_hidden_ground';

  const skyBackdrop = new THREE.Object3D();
  skyBackdrop.name = 'sahara_nocturne_sky_anchor';

  root.add(
    backgroundGroup,
    atmosphereParticles.starPoints,
    midgroundGroup,
    glowPool.mesh,
    atmosphereParticles.dustPoints,
    foregroundGroup,
    groundMesh,
    skyBackdrop
  );

  const sequenceRootGroup = new THREE.Group();
  sequenceRootGroup.name = 'sahara_nocturne_sequence_groups';
  root.add(sequenceRootGroup);

  const fallback: SaharaFallbackTexture = createSaharaFallbackTexture();
  const textureLoader = new THREE.TextureLoader();
  textureLoader.setCrossOrigin('anonymous');

  interface CachedSaharaPack {
    signature: string;
    bgGroup: THREE.Group;
    midGroup: THREE.Group;
    fgGroup: THREE.Group;
    planes: BuiltSaharaPlane[];
    heroPlane: BuiltSaharaPlane | null;
    loadPromise: Promise<void>;
  }

  const packCache = new Map<string, CachedSaharaPack>();
  let activeCachedPack: CachedSaharaPack | null = null;
  let sequenceGroups: SaharaSequenceGroupEntry[] = [];
  let lastSequenceSignature = '';
  let sequenceLoadPromise: Promise<void> = Promise.resolve();
  let activeSequenceIndex = -1;
  let lastLoggedCutKey = '';
  let activePlanes: BuiltSaharaPlane[] = [];
  let heroPlaneRef: BuiltSaharaPlane | null = null;
  let loadedPackSignature = '';
  let lastConfig: SaharaNocturneConfig = { ...DEFAULT_SAHARA_CONFIG };
  let lastTimeSec = 0;
  let lastPointerUvX = 0.5;
  let lastPointerUvY = 0.5;
  let lastPointerVelX = 0.0;
  let lastPointerVelY = 0.0;
  let lastPointerAccumX = 0.0;
  let lastPointerAccumY = 0.0;
  let disposed = false;

  const _shadowCol = new THREE.Color();
  const _midCol = new THREE.Color();
  const _hiCol = new THREE.Color();
  const _hazeCol = new THREE.Color();
  const _glowCol = new THREE.Color();

  const disposeCachedPack = (entry: CachedSaharaPack) => {
    entry.bgGroup.parent?.remove(entry.bgGroup);
    entry.midGroup.parent?.remove(entry.midGroup);
    entry.fgGroup.parent?.remove(entry.fgGroup);
    for (const plane of entry.planes) {
      plane.mesh.geometry.dispose();
      plane.material.dispose();
      for (const tex of plane.loadedTextures) {
        tex.dispose();
      }
    }
  };

  const applyConfigToPlane = (
    plane: BuiltSaharaPlane,
    cfg: SaharaNocturneConfig,
    evalTimeSec: number
  ) => {
    _shadowCol.set(cfg.shadowColor);
    _midCol.set(cfg.midColor);
    _hiCol.set(cfg.highlightColor);
    _hazeCol.set(cfg.horizonHazeColor);
    _glowCol.set(cfg.glowPoolColor);
    const [gx, gy] = computeGlowPoolWorldXY(cfg);

    const u = plane.uniforms;
    u.uShadowColor.value.copy(_shadowCol);
    u.uMidColor.value.copy(_midCol);
    u.uHighlightColor.value.copy(_hiCol);
    u.uHorizonHazeColor.value.copy(_hazeCol);
    u.uDuotoneStrength.value = cfg.duotoneStrength;

    u.uGlowPoolEnabled.value = cfg.glowPoolEnabled ? 1.0 : 0.0;
    u.uGlowPoolWorldPos.value.set(gx, gy);
    u.uGlowPoolColor.value.copy(_glowCol);
    u.uGlowPoolRadius.value = cfg.glowPoolRadius;
    u.uGlowPoolIntensity.value = cfg.glowPoolIntensity;
    u.uCutoutTintStrength.value = cfg.cutoutTintStrength;

    u.uFilmGrain.value = cfg.filmGrain;
    u.uTimeSec.value = evalTimeSec;
    u.uGrainFps.value = cfg.motionCadence === '12fps' ? 12.0 : 24.0;

    u.uPointerUv.value.set(lastPointerUvX, lastPointerUvY);
    u.uPointerVelocity.value.set(lastPointerVelX, lastPointerVelY);
    u.uPointerDriftAccum.value.set(lastPointerAccumX, lastPointerAccumY);
    u.uDustMotesOpacity.value = cfg.dustMotesOpacity;
  };

  const syncHeroContactShadow = (hero: BuiltSaharaPlane | null) => {
    if (!hero) return;
    const { posX, posY, width, height } = applyPlaneTransform(hero);
    heroContactShadow.setGeometryMetrics(width, height, hero.baseZ);
    heroContactShadow.setParallaxOffset(posX, posY);
  };

  /** Applies updated scale / offsetX / offsetY from a FlowScenePack onto already-built planes in O(1) without texture reloads. */
  const syncPackTransformsInPlace = (planes: BuiltSaharaPlane[], pack: FlowScenePack | null) => {
    if (!pack || planes.length === 0) return;
    for (let i = 0; i < planes.length; i++) {
      const plane = planes[i];
      const layer = pack.layers.find((l) => l.id === plane.layerId) ?? pack.layers[i];
      if (!layer) continue;
      plane.layerScale = Number.isFinite(layer.scale) ? (layer.scale as number) : 1.0;
      plane.offsetX = Number.isFinite(layer.offsetX) ? (layer.offsetX as number) : 0;
      plane.offsetY = Number.isFinite(layer.offsetY) ? (layer.offsetY as number) : 0;
      applyPlaneTransform(plane);
      if (plane === heroPlaneRef) {
        syncHeroContactShadow(plane);
      }
    }
  };

  const buildProceduralDioramaEntry = (evalTimeSec: number): CachedSaharaPack => {
    const bgG = new THREE.Group();
    const midG = new THREE.Group();
    const fgG = new THREE.Group();
    bgG.visible = false;
    midG.visible = false;
    fgG.visible = false;

    const texSet = createProceduralSaharaLayerTextures();
    const specs: Array<{
      id: string;
      role: FlowLayerRole;
      z: number;
      overscan: number;
      parallax: number;
      aspect: number;
      tex: THREE.CanvasTexture;
      renderOrder: number;
    }> = [
      {
        id: 'procedural-bg',
        role: 'background',
        z: -14.0,
        overscan: SAHARA_LAYER_OVERSCAN,
        parallax: 0.08,
        aspect: 16 / 9,
        tex: texSet.background,
        renderOrder: 0,
      },
      {
        id: 'procedural-mid',
        role: 'midground',
        z: -5.0,
        overscan: SAHARA_LAYER_OVERSCAN,
        parallax: 0.45,
        aspect: 16 / 9,
        tex: texSet.midground,
        renderOrder: 1,
      },
      {
        id: 'procedural-hero',
        role: 'hero_cutout',
        z: 0.0,
        overscan: SAHARA_LAYER_OVERSCAN,
        parallax: 1.0,
        aspect: 1.0,
        tex: texSet.hero,
        renderOrder: 2,
      },
    ];

    const planes: BuiltSaharaPlane[] = [];
    let heroPlane: BuiltSaharaPlane | null = null;

    for (const spec of specs) {
      const planeH = computeFrustumHeightAtZ(spec.z) * spec.overscan;
      const planeW = planeH * spec.aspect;
      const geo = new THREE.PlaneGeometry(1, 1);
      const material = createSaharaLayerMaterial({
        role: spec.role,
        layerDepthNorm: getSaharaDepthNorm(spec.role),
        fallback,
      });
      const uniforms = material.uniforms as SaharaLayerUniforms;
      uniforms.uColorMap.value = spec.tex;
      uniforms.uHasColorMap.value = 1.0;

      const mesh = new THREE.Mesh(geo, material);
      mesh.name = `sahara_diorama_${spec.role}`;
      mesh.frustumCulled = false;
      mesh.renderOrder = spec.renderOrder;

      if (spec.role === 'background') {
        bgG.add(mesh);
      } else {
        midG.add(mesh);
      }

      const built: BuiltSaharaPlane = {
        layerId: spec.id,
        role: spec.role,
        mesh,
        material,
        uniforms,
        loadedTextures: [spec.tex],
        baseZ: spec.z,
        baseWidth: planeW,
        baseHeight: planeH,
        overscan: spec.overscan,
        layerScale: 1.0,
        offsetX: 0,
        offsetY: 0,
        parallaxFactor: spec.parallax,
      };
      applyPlaneTransform(built);
      applyConfigToPlane(built, lastConfig, evalTimeSec);
      planes.push(built);
      if (spec.role === 'hero_cutout') {
        heroPlane = built;
      }
    }

    backgroundGroup.add(bgG);
    midgroundGroup.add(midG);
    foregroundGroup.add(fgG);

    const entry: CachedSaharaPack = {
      signature: 'procedural_sahara_diorama',
      bgGroup: bgG,
      midGroup: midG,
      fgGroup: fgG,
      planes,
      heroPlane,
      loadPromise: Promise.resolve(),
    };
    packCache.set(entry.signature, entry);
    return entry;
  };

  /**
   * Builds and preloads a FlowScenePack into the GPU texture cache (`packCache`) without
   * disturbing whichever pack is currently visible on stage. Switching later is O(1).
   * Preserves exact layer order and deterministic role Z / renderOrder mapping.
   */
  const getOrCreateCachedFlowPack = (
    pack: FlowScenePack | null,
    onTextureLoaded?: () => void
  ): CachedSaharaPack => {
    const evalTime =
      lastConfig.motionCadence === '12fps'
        ? Math.floor(lastTimeSec * 12) / 12
        : lastTimeSec;

    if (!pack || pack.layers.length === 0) {
      const existing = packCache.get('procedural_sahara_diorama');
      if (existing) return existing;
      return buildProceduralDioramaEntry(evalTime);
    }

    const sig = computePackSignature(pack);
    const existing = packCache.get(sig);
    if (existing) {
      syncPackTransformsInPlace(existing.planes, pack);
      return existing;
    }

    const bgG = new THREE.Group();
    bgG.name = `sahara_cached_bg_${pack.packId}`;
    const midG = new THREE.Group();
    midG.name = `sahara_cached_mid_${pack.packId}`;
    const fgG = new THREE.Group();
    fgG.name = `sahara_cached_fg_${pack.packId}`;
    bgG.visible = false;
    midG.visible = false;
    fgG.visible = false;

    const defaultAspect = pack.aspectRatio === '9:16' ? 9 / 16 : 16 / 9;
    const planes: BuiltSaharaPlane[] = [];
    let heroPlane: BuiltSaharaPlane | null = null;
    const texturePromises: Array<Promise<void>> = [];

    // Preserve exact manifest layer order and roles — NEVER re-sort or overwrite roles
    pack.layers.forEach((layer, idx) => {
      const zDepth = resolveSaharaZDepth(layer);
      const overscan = getSaharaOverscanForRole(layer.role);
      const parallaxFactor = resolveSaharaParallaxFactor(layer);
      const layerDepthNorm = getSaharaDepthNorm(layer.role);

      const planeH = computeFrustumHeightAtZ(zDepth) * overscan;
      const planeW = planeH * defaultAspect;

      const geo = new THREE.PlaneGeometry(1, 1);
      const material = createSaharaLayerMaterial({
        role: layer.role,
        layerDepthNorm,
        fallback,
      });
      const uniforms = material.uniforms as SaharaLayerUniforms;

      const mesh = new THREE.Mesh(geo, material);
      mesh.name = `sahara_flow_layer_${pack.packId}_${idx}_${layer.role}`;
      mesh.renderOrder = resolveSaharaRenderOrder(layer.role);
      mesh.frustumCulled = false;

      if (layer.role === 'background') {
        bgG.add(mesh);
      } else if (layer.role === 'foreground') {
        fgG.add(mesh);
      } else {
        midG.add(mesh);
      }

      const builtPlane: BuiltSaharaPlane = {
        layerId: layer.id,
        role: layer.role,
        mesh,
        material,
        uniforms,
        loadedTextures: [],
        baseZ: zDepth,
        baseWidth: planeW,
        baseHeight: planeH,
        overscan,
        layerScale: Number.isFinite(layer.scale) ? (layer.scale as number) : 1.0,
        offsetX: Number.isFinite(layer.offsetX) ? (layer.offsetX as number) : 0,
        offsetY: Number.isFinite(layer.offsetY) ? (layer.offsetY as number) : 0,
        parallaxFactor,
      };
      applyPlaneTransform(builtPlane);

      if (layer.role === 'hero_cutout') {
        heroPlane = builtPlane;
      }

      applyConfigToPlane(builtPlane, lastConfig, evalTime);
      planes.push(builtPlane);

      const colorUrl = getFlowAssetUrl(pack.packId, layer.file, pack.createdAt);
      const p = new Promise<void>((resolve) => {
        textureLoader.load(
          colorUrl,
          (tex) => {
            if (disposed) {
              tex.dispose();
              resolve();
              return;
            }
            tex.colorSpace = THREE.SRGBColorSpace;
            tex.minFilter = THREE.LinearFilter;
            tex.magFilter = THREE.LinearFilter;
            tex.generateMipmaps = false;
            tex.wrapS = THREE.ClampToEdgeWrapping;
            tex.wrapT = THREE.ClampToEdgeWrapping;
            tex.needsUpdate = true;

            const img = tex.image as { width?: number; height?: number } | undefined;
            if (img && img.width && img.height && img.width > 0 && img.height > 0) {
              const imgAspect = img.width / img.height;
              const nextH = computeFrustumHeightAtZ(builtPlane.baseZ) * builtPlane.overscan;
              const nextW = nextH * imgAspect;
              builtPlane.baseHeight = nextH;
              builtPlane.baseWidth = nextW;
              applyPlaneTransform(builtPlane);

              if (builtPlane === heroPlaneRef) {
                syncHeroContactShadow(builtPlane);
              }
            }

            builtPlane.loadedTextures.push(tex);
            builtPlane.uniforms.uColorMap.value = tex;
            builtPlane.uniforms.uHasColorMap.value = 1.0;
            builtPlane.material.needsUpdate = true;
            onTextureLoaded?.();
            resolve();
          },
          undefined,
          (err) => {
            console.warn(`[sahara-nocturne] failed to load color texture ${colorUrl}:`, err);
            resolve();
          }
        );
      });
      texturePromises.push(p);
    });

    backgroundGroup.add(bgG);
    midgroundGroup.add(midG);
    foregroundGroup.add(fgG);
    tagStyleOwnership(bgG, STYLE_ID, 'environment');
    tagStyleOwnership(midG, STYLE_ID, 'environment');
    tagStyleOwnership(fgG, STYLE_ID, 'environment');

    const entry: CachedSaharaPack = {
      signature: sig,
      bgGroup: bgG,
      midGroup: midG,
      fgGroup: fgG,
      planes,
      heroPlane,
      loadPromise: Promise.all(texturePromises).then(() => undefined),
    };
    packCache.set(sig, entry);
    return entry;
  };

  const activateCachedPack = (entry: CachedSaharaPack, evalTimeSec: number) => {
    if (activeCachedPack && activeCachedPack !== entry) {
      activeCachedPack.bgGroup.visible = false;
      activeCachedPack.midGroup.visible = false;
      activeCachedPack.fgGroup.visible = false;
    }

    activeCachedPack = entry;
    loadedPackSignature = entry.signature;
    entry.bgGroup.visible = true;
    entry.midGroup.visible = true;
    entry.fgGroup.visible = true;
    activePlanes = entry.planes;
    heroPlaneRef = entry.heroPlane;

    for (const plane of activePlanes) {
      applyPlaneTransform(plane);
      applyConfigToPlane(plane, lastConfig, evalTimeSec);
    }
    if (heroPlaneRef) {
      syncHeroContactShadow(heroPlaneRef);
    }
    heroContactShadow.updateConfig(lastConfig, Boolean(heroPlaneRef));
    glowPool.updateConfig(lastConfig, evalTimeSec);
    atmosphereParticles.updateConfig(lastConfig, evalTimeSec);
  };

  const setSinglePackGroupsVisible = (visible: boolean) => {
    if (!activeCachedPack) return;
    activeCachedPack.bgGroup.visible = visible;
    activeCachedPack.midGroup.visible = visible;
    activeCachedPack.fgGroup.visible = visible;
  };

  const disposeSequenceGroups = () => {
    for (const seqGroup of sequenceGroups) {
      seqGroup.dispose();
    }
    sequenceGroups = [];
    activeSequenceIndex = -1;
    lastLoggedCutKey = '';
    sequenceLoadPromise = Promise.resolve();
  };

  /**
   * Builds ONE fully isolated THREE.Group + dedicated ShaderMaterials + freshly loaded
   * THREE.Textures for a single sequence entry (zero shared/mutated texture refs across entries).
   */
  const buildIsolatedSequenceGroup = (
    entry: FlowSceneSequenceItem,
    entryIndex: number,
    pack: FlowScenePack | null,
    onTextureLoaded?: () => void
  ): SaharaSequenceGroupEntry => {
    const group = new THREE.Group();
    group.name = `sahara_seq_${entryIndex}_${entry.packId}`;
    group.visible = false;

    const planes: BuiltSaharaPlane[] = [];
    const materials: THREE.ShaderMaterial[] = [];
    let heroPlane: BuiltSaharaPlane | null = null;
    let entryDisposed = false;
    const texturePromises: Array<Promise<void>> = [];

    const entryConfig = sanitizeSaharaConfig(applySaharaMoodOverride(lastConfig, entry.mood));
    const evalTime =
      entryConfig.motionCadence === '12fps'
        ? Math.floor(lastTimeSec * 12) / 12
        : lastTimeSec;

    if (!pack || pack.layers.length === 0) {
      // Isolated procedural fallback diorama if a sequence pack is missing on disk
      const texSet = createProceduralSaharaLayerTextures();
      const specs: Array<{
        id: string;
        role: FlowLayerRole;
        z: number;
        overscan: number;
        parallax: number;
        aspect: number;
        tex: THREE.CanvasTexture;
        renderOrder: number;
      }> = [
        {
          id: 'fallback-bg',
          role: 'background',
          z: -14.0,
          overscan: SAHARA_LAYER_OVERSCAN,
          parallax: 0.08,
          aspect: 16 / 9,
          tex: texSet.background,
          renderOrder: 0,
        },
        {
          id: 'fallback-mid',
          role: 'midground',
          z: -5.0,
          overscan: SAHARA_LAYER_OVERSCAN,
          parallax: 0.45,
          aspect: 16 / 9,
          tex: texSet.midground,
          renderOrder: 1,
        },
        {
          id: 'fallback-hero',
          role: 'hero_cutout',
          z: 0.0,
          overscan: SAHARA_LAYER_OVERSCAN,
          parallax: 1.0,
          aspect: 1.0,
          tex: texSet.hero,
          renderOrder: 2,
        },
      ];

      for (const spec of specs) {
        const planeH = computeFrustumHeightAtZ(spec.z) * spec.overscan;
        const planeW = planeH * spec.aspect;
        const geo = new THREE.PlaneGeometry(1, 1);
        const material = createSaharaLayerMaterial({
          role: spec.role,
          layerDepthNorm: getSaharaDepthNorm(spec.role),
          fallback,
        });
        const uniforms = material.uniforms as SaharaLayerUniforms;
        uniforms.uColorMap.value = spec.tex;
        uniforms.uHasColorMap.value = 1.0;

        const mesh = new THREE.Mesh(geo, material);
        mesh.name = `sahara_seq_${entryIndex}_fallback_${spec.role}`;
        mesh.frustumCulled = false;
        mesh.renderOrder = spec.renderOrder;
        group.add(mesh);

        const built: BuiltSaharaPlane = {
          layerId: spec.id,
          role: spec.role,
          mesh,
          material,
          uniforms,
          loadedTextures: [spec.tex],
          baseZ: spec.z,
          baseWidth: planeW,
          baseHeight: planeH,
          overscan: spec.overscan,
          layerScale: 1.0,
          offsetX: 0,
          offsetY: 0,
          parallaxFactor: spec.parallax,
        };
        applyPlaneTransform(built);
        applyConfigToPlane(built, entryConfig, evalTime);
        planes.push(built);
        materials.push(material);
        if (spec.role === 'hero_cutout') {
          heroPlane = built;
        }
      }
    } else {
      const defaultAspect = pack.aspectRatio === '9:16' ? 9 / 16 : 16 / 9;

      // Preserve exact manifest layer order and deterministic role Z / renderOrder mapping
      pack.layers.forEach((layer, idx) => {
        const zDepth = resolveSaharaZDepth(layer);
        const overscan = getSaharaOverscanForRole(layer.role);
        const parallaxFactor = resolveSaharaParallaxFactor(layer);
        const layerDepthNorm = getSaharaDepthNorm(layer.role);

        const planeH = computeFrustumHeightAtZ(zDepth) * overscan;
        const planeW = planeH * defaultAspect;

        const geo = new THREE.PlaneGeometry(1, 1);
        const material = createSaharaLayerMaterial({
          role: layer.role,
          layerDepthNorm,
          fallback,
        });
        const uniforms = material.uniforms as SaharaLayerUniforms;

        const mesh = new THREE.Mesh(geo, material);
        mesh.name = `sahara_seq_${entryIndex}_${pack.packId}_${idx}_${layer.role}`;
        mesh.renderOrder = resolveSaharaRenderOrder(layer.role);
        mesh.frustumCulled = false;
        group.add(mesh);

        const builtPlane: BuiltSaharaPlane = {
          layerId: layer.id,
          role: layer.role,
          mesh,
          material,
          uniforms,
          loadedTextures: [],
          baseZ: zDepth,
          baseWidth: planeW,
          baseHeight: planeH,
          overscan,
          layerScale: Number.isFinite(layer.scale) ? (layer.scale as number) : 1.0,
          offsetX: Number.isFinite(layer.offsetX) ? (layer.offsetX as number) : 0,
          offsetY: Number.isFinite(layer.offsetY) ? (layer.offsetY as number) : 0,
          parallaxFactor,
        };
        applyPlaneTransform(builtPlane);
        if (layer.role === 'hero_cutout') {
          heroPlane = builtPlane;
        }

        applyConfigToPlane(builtPlane, entryConfig, evalTime);
        planes.push(builtPlane);
        materials.push(material);

        // Fresh isolated TextureLoader instance per entry so textures are never mutated or shared across sequence items
        const entryLoader = new THREE.TextureLoader();
        entryLoader.setCrossOrigin('anonymous');
        const colorUrl = getFlowAssetUrl(pack.packId, layer.file, pack.createdAt);
        const p = new Promise<void>((resolve) => {
          entryLoader.load(
            colorUrl,
            (tex) => {
              if (disposed || entryDisposed) {
                tex.dispose();
                resolve();
                return;
              }
              tex.colorSpace = THREE.SRGBColorSpace;
              tex.minFilter = THREE.LinearFilter;
              tex.magFilter = THREE.LinearFilter;
              tex.generateMipmaps = false;
              tex.wrapS = THREE.ClampToEdgeWrapping;
              tex.wrapT = THREE.ClampToEdgeWrapping;
              tex.needsUpdate = true;

              const img = tex.image as { width?: number; height?: number } | undefined;
              if (img && img.width && img.height && img.width > 0 && img.height > 0) {
                const imgAspect = img.width / img.height;
                const nextH = computeFrustumHeightAtZ(builtPlane.baseZ) * builtPlane.overscan;
                const nextW = nextH * imgAspect;
                builtPlane.baseHeight = nextH;
                builtPlane.baseWidth = nextW;
                applyPlaneTransform(builtPlane);

                if (builtPlane === heroPlaneRef) {
                  syncHeroContactShadow(builtPlane);
                }
              }

              builtPlane.loadedTextures.push(tex);
              builtPlane.uniforms.uColorMap.value = tex;
              builtPlane.uniforms.uHasColorMap.value = 1.0;
              builtPlane.material.needsUpdate = true;
              onTextureLoaded?.();
              resolve();
            },
            undefined,
            (err) => {
              console.warn(`[sahara-nocturne] failed to load sequence texture ${colorUrl}:`, err);
              resolve();
            }
          );
        });
        texturePromises.push(p);
      });
    }

    sequenceRootGroup.add(group);
    tagStyleOwnership(group, STYLE_ID, 'environment');

    return {
      entry,
      pack,
      group,
      materials,
      planes,
      heroPlane,
      loadPromise: Promise.all(texturePromises).then(() => undefined),
      dispose: () => {
        entryDisposed = true;
        group.parent?.remove(group);
        for (const plane of planes) {
          plane.mesh.geometry.dispose();
          plane.material.dispose();
          for (const tex of plane.loadedTextures) {
            tex.dispose();
          }
          plane.loadedTextures.length = 0;
        }
      },
    };
  };

  // Boot directly into the procedural Sahara 2.5D diorama until a FlowScenePack or sequence is provided
  activateCachedPack(buildProceduralDioramaEntry(0), 0);

  const controller: SaharaNocturneController = {
    getLoadedPackSignature: () =>
      sequenceGroups.length > 0 ? lastSequenceSignature : loadedPackSignature,

    setSceneSequence: async (
      sceneSequence: FlowSceneSequenceItem[],
      savedFlowPacks: FlowScenePack[],
      onTextureLoaded?: () => void
    ) => {
      if (disposed) return;

      // Sort strictly by startSec ascending without mutating caller's array
      const sorted = [...sceneSequence].sort((a, b) => a.startSec - b.startSec);

      const nextSig = sorted
        .map((item, idx) => {
          const foundPack = savedFlowPacks.find((p) => p.packId === item.packId) ?? null;
          const packSig = foundPack ? computePackSignature(foundPack) : 'missing';
          return `${idx}:${item.id}:${item.packId}:${item.startSec}:${item.endSec}:${item.mood}:${item.cameraMove}:${packSig}`;
        })
        .join('||');

      if (nextSig === lastSequenceSignature) {
        // Live-sync any Hero Size / X / Y transform updates without reloading textures
        for (let i = 0; i < sequenceGroups.length; i++) {
          const seqGroup = sequenceGroups[i];
          const foundPack =
            savedFlowPacks.find((p) => p.packId === seqGroup.entry.packId) ?? seqGroup.pack;
          seqGroup.pack = foundPack;
          syncPackTransformsInPlace(seqGroup.planes, foundPack);
        }
        return sequenceLoadPromise;
      }

      lastSequenceSignature = nextSig;
      disposeSequenceGroups();

      if (sorted.length === 0) {
        // Restore single-pack mode visibility cleanly
        setSinglePackGroupsVisible(true);
        if (activeCachedPack) {
          activePlanes = activeCachedPack.planes;
          heroPlaneRef = activeCachedPack.heroPlane;
        }
        return;
      }

      // Hide single-pack groups while sequenceGroups own the stage
      setSinglePackGroupsVisible(false);

      const builtGroups = sorted.map((entry, idx) => {
        const pack = savedFlowPacks.find((p) => p.packId === entry.packId) ?? null;
        return buildIsolatedSequenceGroup(entry, idx, pack, onTextureLoaded);
      });

      sequenceGroups = builtGroups;
      sequenceLoadPromise = Promise.all(builtGroups.map((g) => g.loadPromise)).then(() => {
        if (!disposed) {
          onTextureLoaded?.();
        }
      });

      return sequenceLoadPromise;
    },

    updateSequenceAtTime: (
      timeSec: number,
      baseConfig: SaharaNocturneConfig
    ): SaharaSequenceEvalResult | null => {
      if (disposed || sequenceGroups.length === 0) return null;

      // Deterministically find active entry: timeSec >= startSec && timeSec < endSec,
      // fallback to first if before start, or last entry if timeSec >= last.endSec.
      let activeIndex = -1;
      for (let i = 0; i < sequenceGroups.length; i++) {
        const { entry } = sequenceGroups[i];
        if (timeSec >= entry.startSec && timeSec < entry.endSec) {
          activeIndex = i;
          break;
        }
      }
      if (activeIndex < 0) {
        if (timeSec < sequenceGroups[0].entry.startSec) {
          activeIndex = 0;
        } else if (timeSec >= sequenceGroups[sequenceGroups.length - 1].entry.endSec) {
          activeIndex = sequenceGroups.length - 1;
        } else {
          // If inside a gap between entries, hold the most recent started entry
          activeIndex = 0;
          for (let i = 0; i < sequenceGroups.length; i++) {
            if (timeSec >= sequenceGroups[i].entry.startSec) {
              activeIndex = i;
            }
          }
        }
      }

      // Enforce exclusive visibility across every isolated THREE.Group
      setSinglePackGroupsVisible(false);
      for (let i = 0; i < sequenceGroups.length; i++) {
        sequenceGroups[i].group.visible = i === activeIndex;
      }

      const activeGroup = sequenceGroups[activeIndex];
      activePlanes = activeGroup.planes;
      heroPlaneRef = activeGroup.heroPlane;

      const cutKey = `${activeIndex}:${activeGroup.entry.id}:${activeGroup.entry.packId}:${activeGroup.entry.mood}`;
      if (cutKey !== lastLoggedCutKey) {
        lastLoggedCutKey = cutKey;
        console.log(
          `[sahara-nocturne] cut @ ${timeSec.toFixed(2)}s -> pack=${activeGroup.entry.packId} (${activeGroup.entry.mood})`
        );
      }
      activeSequenceIndex = activeIndex;

      const effectiveConfig = sanitizeSaharaConfig(
        applySaharaMoodOverride(sanitizeSaharaConfig(baseConfig), activeGroup.entry.mood)
      );
      lastConfig = effectiveConfig;
      lastTimeSec = timeSec;

      const evalTime =
        effectiveConfig.motionCadence === '12fps'
          ? Math.floor(timeSec * 12) / 12
          : timeSec;

      for (const plane of activeGroup.planes) {
        applyConfigToPlane(plane, effectiveConfig, evalTime);
      }
      if (heroPlaneRef) {
        syncHeroContactShadow(heroPlaneRef);
      }
      heroContactShadow.updateConfig(effectiveConfig, Boolean(heroPlaneRef));
      glowPool.updateConfig(effectiveConfig, evalTime);
      atmosphereParticles.updateConfig(effectiveConfig, evalTime);

      const segDur = Math.max(0.001, activeGroup.entry.endSec - activeGroup.entry.startSec);
      const rawLocalSec = THREE.MathUtils.clamp(timeSec - activeGroup.entry.startSec, 0, segDur);
      const steppedLocalSec =
        effectiveConfig.motionCadence === '12fps'
          ? Math.floor(rawLocalSec * 12) / 12
          : rawLocalSec;
      const localT = THREE.MathUtils.clamp(steppedLocalSec / segDur, 0, 1);
      // Smooth, strictly one-way cubic ease-in-out (zero sin(time) swinging/oscillation)
      const smoothT =
        localT < 0.5
          ? 4 * localT * localT * localT
          : 1 - Math.pow(-2 * localT + 2, 3) / 2;

      const parallaxAmp = THREE.MathUtils.clamp(effectiveConfig.parallaxStrength, 0, 2.0);
      const moveAmp = Math.max(0.35, Math.min(1.4, parallaxAmp));
      let camOffsetX = 0;
      let camOffsetY = 0;
      let camZ = SAHARA_CAMERA_BASE_Z;

      // Animate ONLY the PerspectiveCamera along one-way eased paths so real perspective
      // geometry separates background (-14), midground (-5), hero (0), and foreground (+1.5).
      switch (activeGroup.entry.cameraMove) {
        case 'push_in':
          camOffsetX = THREE.MathUtils.lerp(-0.14, 0.14, smoothT) * moveAmp;
          camOffsetY = THREE.MathUtils.lerp(-0.03, 0.04, smoothT) * moveAmp;
          camZ = SAHARA_CAMERA_BASE_Z - smoothT * 1.35 * moveAmp;
          break;
        case 'pan_left':
          camOffsetX = THREE.MathUtils.lerp(0.52, -0.52, smoothT) * moveAmp;
          camOffsetY = THREE.MathUtils.lerp(-0.02, 0.03, smoothT) * moveAmp;
          camZ = SAHARA_CAMERA_BASE_Z - smoothT * 0.36 * moveAmp;
          break;
        case 'pan_right':
          camOffsetX = THREE.MathUtils.lerp(-0.52, 0.52, smoothT) * moveAmp;
          camOffsetY = THREE.MathUtils.lerp(-0.02, 0.03, smoothT) * moveAmp;
          camZ = SAHARA_CAMERA_BASE_Z - smoothT * 0.36 * moveAmp;
          break;
        case 'drift':
        default:
          camOffsetX = THREE.MathUtils.lerp(-0.28, 0.28, smoothT) * moveAmp;
          camOffsetY = THREE.MathUtils.lerp(-0.03, 0.04, smoothT) * moveAmp;
          camZ = SAHARA_CAMERA_BASE_Z - smoothT * 0.72 * moveAmp;
          break;
      }

      return {
        activeIndex,
        activeEntry: activeGroup.entry,
        localT,
        effectiveConfig,
        camOffsetX,
        camOffsetY,
        camZ,
      };
    },

    preloadFlowPacks: async (packs: FlowScenePack[], onAllLoaded?: () => void) => {
      if (disposed || packs.length === 0) return;
      const promises: Array<Promise<void>> = [];
      for (const p of packs) {
        const entry = getOrCreateCachedFlowPack(p, onAllLoaded);
        promises.push(entry.loadPromise);
      }
      await Promise.all(promises);
      if (!disposed) {
        onAllLoaded?.();
      }
    },

    setFlowPack: (pack: FlowScenePack | null, onTextureLoaded?: () => void) => {
      if (disposed) return;
      // Do not clobber sequenceGroups when a multi-scene sequence is active
      if (sequenceGroups.length > 0) return;

      const nextSig = computePackSignature(pack);
      if (nextSig === loadedPackSignature) {
        // Same pack files/order/roles: update Hero Size / X / Y transforms live in O(1)
        syncPackTransformsInPlace(activePlanes, pack);
        return;
      }

      const evalTime =
        lastConfig.motionCadence === '12fps'
          ? Math.floor(lastTimeSec * 12) / 12
          : lastTimeSec;

      const entry = getOrCreateCachedFlowPack(pack, onTextureLoaded);
      activateCachedPack(entry, evalTime);
      onTextureLoaded?.();
    },

    applyLighting: (_state: StyleLightingState) => {
      // Sahara Nocturne mood colors & glow pool are driven deterministically via SaharaNocturneConfig
    },

    applySaharaConfig: (config: SaharaNocturneConfig, timeSec: number) => {
      const clean = sanitizeSaharaConfig(config);
      lastConfig = clean;
      lastTimeSec = timeSec;

      const evalTime =
        clean.motionCadence === '12fps' ? Math.floor(timeSec * 12) / 12 : timeSec;

      for (const plane of activePlanes) {
        applyConfigToPlane(plane, clean, evalTime);
      }
      heroContactShadow.updateConfig(clean, Boolean(heroPlaneRef));
      glowPool.updateConfig(clean, evalTime);
      atmosphereParticles.updateConfig(clean, evalTime);
    },

    setPointerMotion: (uvX, uvY, velX, velY, accumX, accumY) => {
      lastPointerUvX = uvX;
      lastPointerUvY = uvY;
      lastPointerVelX = velX;
      lastPointerVelY = velY;
      lastPointerAccumX = accumX;
      lastPointerAccumY = accumY;

      for (const plane of activePlanes) {
        plane.uniforms.uPointerUv.value.set(uvX, uvY);
        plane.uniforms.uPointerVelocity.value.set(velX, velY);
        plane.uniforms.uPointerDriftAccum.value.set(accumX, accumY);
      }
      atmosphereParticles.setPointerMotion(uvX, uvY, velX, velY, accumX, accumY);
    },

    updateParallax: (_camOffsetX: number, _camOffsetY: number, _parallaxStrength = 1.0) => {
      // Real 2.5D perspective parallax is driven EXCLUSIVELY by PerspectiveCamera motion
      // across Z-depths (-14, -5, 0, +1.5). Never swing or shift foreground/hero meshes!
      atmosphereParticles.setParallax(0, 0, 0, 0);
    },

    dispose: () => {
      disposed = true;
      disposeSequenceGroups();
      for (const entry of packCache.values()) {
        disposeCachedPack(entry);
      }
      packCache.clear();
      activeCachedPack = null;
      activePlanes = [];
      heroPlaneRef = null;
      heroContactShadow.dispose();
      glowPool.dispose();
      atmosphereParticles.dispose();
      fallback.dispose();
    },
  };

  root.userData.saharaController = controller;
  tagStyleOwnership(root, STYLE_ID, 'environment');

  return {
    styleId: STYLE_ID,
    setId,
    root,
    groundMesh,
    foregroundGroup,
    midgroundGroup,
    backgroundGroup,
    skyBackdrop,
    update: () => {
      // Driven deterministically each frame by StoryStage3D for 1:1 preview & MP4 export parity
    },
    dispose: () => {
      controller.dispose();
      disposeObjectTree(root);
    },
  };
}

function buildCharacter(
  _pose: StyleCharacterPoseState,
  _seed: number,
  _materials?: BuiltStyleMaterials
): BuiltStyleCharacter {
  // Sahara Nocturne renders 2.5D Flow cutouts cleanly without legacy 3D mannequins blocking them
  const root = new THREE.Group();
  root.name = 'sahara_nocturne_hidden_actor_anchor';
  const contactShadow = createStyleContactShadow(STYLE_ID, 0.35, 0.0, 0x0b1226);
  contactShadow.visible = false;
  root.add(contactShadow);
  root.visible = false;
  tagStyleOwnership(root, STYLE_ID, 'character');
  return {
    styleId: STYLE_ID,
    root,
    heightM: 1.75,
    contactShadow,
    updatePose: () => {
      root.visible = false;
    },
    dispose: () => {
      disposeObjectTree(root);
    },
  };
}

export const saharaNocturnePack: StylePack = {
  id: STYLE_ID,
  label: 'Sahara Nocturne',
  version: '1.0.0',
  summary:
    'Nànnuflày-inspired vast-scale 2.5D duotone Saharan stage (bg=-12, mid=-4, hero=0) with 4 moods, Campfire/Moon glow pool, starfield shimmer, 12fps drift, and fine 35mm film grain.',
  defaultPalette: DEFAULT_PALETTE,
  buildMaterials,
  buildEnvironment,
  buildCharacter,
  buildLightingRig,
};
