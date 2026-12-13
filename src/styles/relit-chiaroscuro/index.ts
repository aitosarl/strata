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
  createRelitFallbackTextures,
  createRelitLayerMaterial,
  type RelitFallbackTextures,
  type RelitLayerUniforms,
} from './relitLayerMaterial';
import {
  DEFAULT_RELIT_LOOK_CONFIG,
  evaluateRelitPushInEase,
  sanitizeRelitLookConfig,
  type RelitLookDevConfig,
} from './lookDevConfig';
import { createLightShaftsPlane } from './lightShaftsPlane';

const STYLE_ID = 'relit-chiaroscuro' as const;

export const RELIT_CAMERA_BASE_Z = 6.0;
export const RELIT_CAMERA_FOV_DEG = 38;
export const RELIT_CAMERA_TARGET_Z = -1.2;

const DEFAULT_PALETTE: StylePackPalette = {
  bg: 0x090c14,
  fog: 0x0c111d,
  ground: 0x111520,
  groundAccent: 0x1a2233,
  architecturePrimary: 0x1d2536,
  architectureSecondary: 0x263147,
  roof: 0x121722,
  propPrimary: 0x5c3e2a,
  propAccent: 0x69778c,
  actorPrimary: 0x252d3e,
  actorSecondary: 0x3b4a66,
  actorAccent: 0xe89b3c,
  actorSkin: 0xd9b394,
  actorHair: 0x181c24,
  emissiveAccent: 0xe89b3c,
  lineColor: 0x090c14,
};

export interface RelitChiaroscuroController {
  setFlowPack: (pack: FlowScenePack | null, onTextureLoaded?: () => void) => void;
  getLoadedPackSignature: () => string;
  applyLighting: (state: StyleLightingState) => void;
  applyLookConfig: (look: RelitLookDevConfig, timeSec: number) => void;
  updateParallax: (camOffsetX: number, camOffsetY: number, parallaxStrength?: number) => void;
  dispose: () => void;
}

interface BuiltFlowPlane {
  layer: FlowLayerAsset;
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  uniforms: RelitLayerUniforms;
  loadedTextures: THREE.Texture[];
  baseZ: number;
  baseWidth: number;
  baseHeight: number;
  overscan: number;
  parallaxFactor: number;
}

/** Deterministic PRNG for doorway dust motes (identical across live preview and MP4 export). */
function seededRand(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Real 2.5D depth layout: background (-8, 1.25x), midground (-2, 1.15x), hero_cutout (0, 1.0x). */
function getOverscanForRole(role: FlowLayerRole): number {
  switch (role) {
    case 'background':
      return 1.25;
    case 'midground':
      return 1.15;
    case 'foreground':
      return 1.08;
    case 'hero_cutout':
    default:
      return 1.0;
  }
}

function resolveRoleZDepth(layer: FlowLayerAsset): number {
  const raw = layer.zDepth;
  const isValid = Number.isFinite(raw);
  switch (layer.role) {
    case 'background':
      // Upgrade legacy default -6 to -8 for deeper 2.5D city expansion behind archway
      if (!isValid || Math.abs(raw - -6) < 0.01) return -8.0;
      return raw;
    case 'midground':
      // Upgrade legacy default -2.5 to -2.0 for crisp archway framing
      if (!isValid || Math.abs(raw - -2.5) < 0.01) return -2.0;
      return raw;
    case 'hero_cutout':
      return isValid ? raw : 0.0;
    case 'foreground':
      return isValid ? raw : 0.6;
    default:
      return isValid ? raw : 0.0;
  }
}

function getDepthNormForRole(role: FlowLayerRole, zDepth: number, minZ: number, maxZ: number): number {
  if (role === 'background') return 1.0;
  if (role === 'midground') return 0.24;
  if (role === 'hero_cutout' || role === 'foreground') return 0.0;
  const span = Math.max(0.001, maxZ - minZ);
  return THREE.MathUtils.clamp((maxZ - zDepth) / span, 0, 1);
}

function computeFrustumHeightAtZ(zDepth: number): number {
  const dist = Math.max(0.75, RELIT_CAMERA_BASE_Z - zDepth);
  return 2 * dist * Math.tan(THREE.MathUtils.degToRad(RELIT_CAMERA_FOV_DEG * 0.5));
}

function computePackSignature(pack: FlowScenePack | null): string {
  if (!pack) return 'none';
  const layerSig = pack.layers
    .map(
      (l) =>
        `${l.id}:${l.role}:${l.file}:${l.depthFile ?? ''}:${l.normalFile ?? ''}:${l.zDepth}:${l.parallaxFactor}`
    )
    .join('|');
  return `${pack.packId}@${pack.createdAt}@${pack.aspectRatio}@${layerSig}`;
}

/** Soft elliptical grounded contact shadow plane placed directly beneath hero_cutout's feet. */
interface HeroContactShadowHandle {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  setGeometryMetrics: (heroWidth: number, heroHeight: number, heroZ: number) => void;
  updateLook: (look: RelitLookDevConfig, hasHero: boolean) => void;
  setParallaxOffset: (offsetX: number, offsetY: number) => void;
  dispose: () => void;
}

function createHeroContactShadow(): HeroContactShadowHandle {
  const geo = new THREE.PlaneGeometry(1, 1);
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uOpacity: { value: DEFAULT_RELIT_LOOK_CONFIG.contactShadowOpacity },
      uShadowColor: { value: new THREE.Color('#090C14') },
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
        // Dense contact core right under the soles + soft feathered penumbra
        float core = exp(-r2 * 4.8);
        float penumbra = pow(clamp(1.0 - r2, 0.0, 1.0), 2.1);
        float alpha = clamp((core * 0.65 + penumbra * 0.45) * uOpacity, 0.0, 0.92);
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
  mesh.name = 'relit_hero_contact_shadow';
  mesh.visible = false;
  mesh.renderOrder = 19;
  mesh.frustumCulled = false;

  let cachedHeroW = 2.4;
  let cachedHeroH = 4.2;
  let cachedHeroZ = 0;
  let cachedOffsetY = DEFAULT_RELIT_LOOK_CONFIG.contactShadowY;
  let parallaxX = 0;
  let parallaxY = 0;

  const syncTransform = () => {
    const shadowW = cachedHeroW * 0.44;
    const shadowH = cachedHeroH * 0.095;
    mesh.scale.set(shadowW, shadowH, 1);
    mesh.position.set(
      parallaxX,
      parallaxY + cachedOffsetY * cachedHeroH,
      cachedHeroZ - 0.04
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
    updateLook: (look, hasHero) => {
      const opacity = THREE.MathUtils.clamp(look.contactShadowOpacity, 0, 1);
      cachedOffsetY = THREE.MathUtils.clamp(look.contactShadowY, -0.5, 0.5);
      material.uniforms.uOpacity.value = opacity;
      material.uniforms.uShadowColor.value.set(look.shadowTint).multiplyScalar(0.32);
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

/** Atmospheric haze veil between background (-8) and midground (-2). */
interface DepthHazePlaneHandle {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  setPlacement: (zDepth: number, width: number, height: number, renderOrder: number) => void;
  updateLook: (look: RelitLookDevConfig) => void;
  dispose: () => void;
}

function createDepthHazePlane(): DepthHazePlaneHandle {
  const geo = new THREE.PlaneGeometry(1, 1);
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uDepthHaze: { value: DEFAULT_RELIT_LOOK_CONFIG.depthHaze },
      uHazeColor: { value: new THREE.Color(DEFAULT_RELIT_LOOK_CONFIG.depthHazeColor) },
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
      uniform float uDepthHaze;
      uniform vec3 uHazeColor;
      varying vec2 vUv;
      void main() {
        float haze = clamp(uDepthHaze, 0.0, 0.75);
        if (haze <= 0.004) discard;
        // Soft atmospheric mist concentrated toward horizon & lower distant street, fading cleanly into upper sky
        float verticalBand = smoothstep(0.02, 0.28, vUv.y) * smoothstep(1.0, 0.25, vUv.y);
        float mistProfile = 0.55 + 0.45 * verticalBand;
        float alpha = clamp(haze * 0.48 * mistProfile, 0.0, 0.42);
        gl_FragColor = vec4(uHazeColor, alpha);
      }
    `,
    transparent: true,
    depthTest: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const mesh = new THREE.Mesh(geo, material);
  mesh.name = 'relit_atmospheric_depth_haze_plane';
  mesh.renderOrder = 14;
  mesh.frustumCulled = false;

  return {
    mesh,
    material,
    setPlacement: (zDepth, width, height, renderOrder) => {
      mesh.position.set(0, 0, zDepth);
      mesh.scale.set(Math.max(1, width), Math.max(1, height), 1);
      mesh.renderOrder = renderOrder;
    },
    updateLook: (look) => {
      const h = THREE.MathUtils.clamp(look.depthHaze, 0, 0.75);
      material.uniforms.uDepthHaze.value = h;
      material.uniforms.uHazeColor.value.set(look.depthHazeColor);
      mesh.visible = h > 0.004;
    },
    dispose: () => {
      geo.dispose();
      material.dispose();
    },
  };
}

/** Subtle drifting dust motes suspended inside the doorway light corridor. */
interface DoorwayDustMotesHandle {
  points: THREE.Points;
  updateLook: (look: RelitLookDevConfig, evalTimeSec: number) => void;
  setDepthRange: (minZ: number, maxZ: number) => void;
  dispose: () => void;
}

function createDoorwayDustMotes(seed = 202612): DoorwayDustMotesHandle {
  const rng = seededRand(seed);
  const count = 56;
  const positions = new Float32Array(count * 3);
  const seeds = new Float32Array(count);
  const sizes = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    positions[i * 3 + 0] = (rng() - 0.5) * 3.8;
    positions[i * 3 + 1] = (rng() - 0.5) * 3.6;
    positions[i * 3 + 2] = -1.7 + rng() * 1.55;
    seeds[i] = rng();
    sizes[i] = 1.6 + rng() * 2.4;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
  geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));

  const material = new THREE.ShaderMaterial({
    uniforms: {
      uTimeSec: { value: 0.0 },
      uOpacity: { value: DEFAULT_RELIT_LOOK_CONFIG.dustMotesOpacity },
      uColor: { value: new THREE.Color(DEFAULT_RELIT_LOOK_CONFIG.keyLightColor) },
      uShaftAngleRad: {
        value: THREE.MathUtils.degToRad(DEFAULT_RELIT_LOOK_CONFIG.lightShaftAngle),
      },
      uPixelRatio: {
        value: typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1,
      },
    },
    vertexShader: /* glsl */ `
      attribute float aSeed;
      attribute float aSize;
      uniform float uTimeSec;
      uniform float uShaftAngleRad;
      uniform float uPixelRatio;
      varying float vAlpha;

      void main() {
        vec3 pos = position;
        // Slow convection drift along the doorway shaft
        float driftX = sin(uTimeSec * 0.28 + aSeed * 19.7) * 0.14 - sin(uShaftAngleRad) * mod(uTimeSec * 0.04 + aSeed * 2.0, 0.65);
        float driftY = mod(uTimeSec * (0.045 + fract(aSeed * 7.3) * 0.04) + aSeed * 3.6, 3.6) - 1.8;
        float driftZ = cos(uTimeSec * 0.22 + aSeed * 13.1) * 0.08;
        pos.x += driftX;
        pos.y = driftY;
        pos.z += driftZ;

        vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
        gl_Position = projectionMatrix * mvPos;
        gl_PointSize = aSize * uPixelRatio * (14.0 / max(1.6, -mvPos.z));

        // Gentle doorway corridor mask + slow twinkle
        float centerMask = smoothstep(2.1, 0.25, abs(pos.x)) * smoothstep(1.9, 0.2, abs(pos.y));
        float twinkle = 0.42 + 0.58 * sin(uTimeSec * 1.15 + aSeed * 31.4);
        vAlpha = centerMask * twinkle;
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
        float softDisc = smoothstep(1.0, 0.15, r);
        float a = clamp(softDisc * vAlpha * uOpacity * 0.52, 0.0, 0.45);
        if (a < 0.005) discard;
        gl_FragColor = vec4(uColor * a, a);
      }
    `,
    transparent: true,
    depthTest: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const points = new THREE.Points(geo, material);
  points.name = 'relit_doorway_dust_motes';
  points.renderOrder = 27;
  points.frustumCulled = false;

  return {
    points,
    updateLook: (look, evalTimeSec) => {
      const enabled = look.dustMotesEnabled && look.dustMotesOpacity > 0.01;
      points.visible = enabled;
      if (!enabled) return;
      material.uniforms.uTimeSec.value = evalTimeSec;
      material.uniforms.uOpacity.value = THREE.MathUtils.clamp(look.dustMotesOpacity, 0, 1);
      material.uniforms.uColor.value.set(look.keyLightColor);
      material.uniforms.uShaftAngleRad.value = THREE.MathUtils.degToRad(
        THREE.MathUtils.clamp(look.lightShaftAngle, -75, 75)
      );
    },
    setDepthRange: (minZ, maxZ) => {
      const posAttr = geo.getAttribute('position') as THREE.BufferAttribute;
      const span = Math.max(0.2, maxZ - minZ);
      const localRng = seededRand(seed + 7);
      for (let i = 0; i < count; i++) {
        posAttr.setZ(i, minZ + localRng() * span);
      }
      posAttr.needsUpdate = true;
    },
    dispose: () => {
      geo.dispose();
      material.dispose();
    },
  };
}

function createPlaceholderStage(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'relit_chiaroscuro_empty_placeholder';

  const bgGeo = new THREE.PlaneGeometry(22, 14);
  const bgMat = new THREE.MeshBasicMaterial({
    color: 0x0d111a,
    side: THREE.DoubleSide,
  });
  const bgMesh = new THREE.Mesh(bgGeo, bgMat);
  bgMesh.position.set(0, 0, -8.0);
  bgMesh.frustumCulled = false;
  bgMesh.renderOrder = 1;
  group.add(bgMesh);

  // Subtle warm chiaroscuro studio guide card shown only when no Flow Pack is selected yet
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 512, 512);
    const grad = ctx.createRadialGradient(256, 224, 18, 256, 256, 230);
    grad.addColorStop(0, 'rgba(217, 119, 70, 0.34)');
    grad.addColorStop(0.45, 'rgba(30, 60, 114, 0.18)');
    grad.addColorStop(1, 'rgba(10, 14, 22, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);

    ctx.strokeStyle = 'rgba(232, 166, 86, 0.28)';
    ctx.lineWidth = 2;
    ctx.strokeRect(56, 56, 400, 400);

    ctx.fillStyle = 'rgba(243, 240, 232, 0.78)';
    ctx.font = '600 21px ui-sans-serif, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('PAINTED 2.5D / CHIAROSCURO', 256, 236);
    ctx.fillStyle = 'rgba(169, 181, 204, 0.78)';
    ctx.font = '500 14px ui-sans-serif, system-ui, sans-serif';
    ctx.fillText('Open Flow Packs to load your layered scene', 256, 268);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;

  const cardGeo = new THREE.PlaneGeometry(3.4, 3.4);
  const cardMat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const cardMesh = new THREE.Mesh(cardGeo, cardMat);
  cardMesh.position.set(0, 0, 0);
  cardMesh.frustumCulled = false;
  cardMesh.renderOrder = 5;
  group.add(cardMesh);

  return group;
}

function buildMaterials(_palette?: Partial<StylePackPalette>): BuiltStyleMaterials {
  const backdropMat = new THREE.MeshBasicMaterial({ color: 0x090c14 });
  return createBuiltStyleMaterials(STYLE_ID, { backdrop: backdropMat }, []);
}

function buildLightingRig(initialState: StyleLightingState): BuiltStyleLightingRig {
  const root = new THREE.Group();
  root.name = 'relit_chiaroscuro_lighting_rig';

  const keyLight = new THREE.DirectionalLight(0xffdfa8, 1.38);
  keyLight.position.set(-4, 5, 6);
  const fillLight = new THREE.HemisphereLight(0x3b4d70, 0x151924, 0.85);
  const rimLight = new THREE.DirectionalLight(0x6da8ff, 0.95);
  rimLight.position.set(5, 3, -4);

  root.add(keyLight, fillLight, rimLight);

  const fog = new THREE.FogExp2(0x090c14, 0.015);
  const backgroundColor = new THREE.Color(0x090c14);
  const darkBase = new THREE.Color(0x090c14);

  const applyState = (state: StyleLightingState) => {
    keyLight.color.set(state.keyColor);
    keyLight.intensity = state.keyIntensity;
    fillLight.color.set(state.fillColor);
    fillLight.intensity = state.ambientFill;
    rimLight.color.set(state.rimColor);
    rimLight.intensity = state.rimIntensity;

    fog.color.setHex(state.fogColor).lerp(darkBase, 0.65);
    fog.density = Math.max(0.004, Math.min(0.04, state.fogDensity * 0.55));
    backgroundColor.copy(darkBase);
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
    toneMappingExposure: 1.05,
    shadowMapType: THREE.PCFSoftShadowMap,
    applyState,
    dispose: () => {
      disposeObjectTree(root);
    },
  };
}

function buildEnvironment(
  setId: EnvironmentArchetype,
  _seed: number,
  _materials?: BuiltStyleMaterials
): BuiltStyleEnvironment {
  const root = new THREE.Group();
  root.name = `relit_chiaroscuro_env_${setId}`;

  const backgroundGroup = new THREE.Group();
  backgroundGroup.name = 'relit_chiaroscuro_bg_group';
  const midgroundGroup = new THREE.Group();
  midgroundGroup.name = 'relit_chiaroscuro_mid_group';
  const foregroundGroup = new THREE.Group();
  foregroundGroup.name = 'relit_chiaroscuro_fg_group';

  // Atmospheric haze veil sitting between background (-8) and midground (-2)
  const depthHazePlane = createDepthHazePlane();
  const initialHazeZ = -5.0;
  const initialHazeH = computeFrustumHeightAtZ(initialHazeZ) * 1.4;
  depthHazePlane.setPlacement(initialHazeZ, initialHazeH * 2.2, initialHazeH, 14);

  // Soft grounded contact shadow mounted in midgroundGroup directly beneath hero_cutout feet
  const heroContactShadow = createHeroContactShadow();
  midgroundGroup.add(heroContactShadow.mesh);

  // Full-frame fixed-angle Light Shafts plane mounted between midgroundGroup and foregroundGroup
  const lightShaftsPlane = createLightShaftsPlane();
  const initialShaftZ = -0.35;
  const initialShaftH = computeFrustumHeightAtZ(initialShaftZ) * 1.42;
  lightShaftsPlane.setPlacement(initialShaftZ, initialShaftH * 2.1, initialShaftH, 26);

  // Subtle drifting doorway dust motes inside the light corridor
  const doorwayDustMotes = createDoorwayDustMotes(202612);

  const placeholderGroup = createPlaceholderStage();

  // Hidden lightweight ground & sky anchors to satisfy BuiltStyleEnvironment contract
  const groundMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ color: 0x090c14, visible: false })
  );
  groundMesh.visible = false;
  groundMesh.name = 'relit_chiaroscuro_hidden_ground';

  const skyBackdrop = new THREE.Object3D();
  skyBackdrop.name = 'relit_chiaroscuro_sky_anchor';

  root.add(
    backgroundGroup,
    depthHazePlane.mesh,
    midgroundGroup,
    lightShaftsPlane.mesh,
    doorwayDustMotes.points,
    foregroundGroup,
    placeholderGroup,
    groundMesh,
    skyBackdrop
  );

  const fallbacks: RelitFallbackTextures = createRelitFallbackTextures();
  const textureLoader = new THREE.TextureLoader();
  textureLoader.setCrossOrigin('anonymous');

  let activePlanes: BuiltFlowPlane[] = [];
  let heroPlaneRef: BuiltFlowPlane | null = null;
  let loadedPackSignature = '';
  let loadGeneration = 0;
  let lastLightingState: StyleLightingState | null = null;
  let lastLookConfig: RelitLookDevConfig = { ...DEFAULT_RELIT_LOOK_CONFIG };
  let lastLookTimeSec = 0;
  let disposed = false;

  const _keyDir = new THREE.Vector3();
  const _rimDir = new THREE.Vector3();
  const _keyColor = new THREE.Color();
  const _shadowTint = new THREE.Color();
  const _rimColor = new THREE.Color();
  const _ambColor = new THREE.Color();
  const _halationColor = new THREE.Color();
  const _fogColor = new THREE.Color();
  const _cobaltColor = new THREE.Color();
  const _terracottaColor = new THREE.Color();
  const _hazeColor = new THREE.Color();
  const _noirBase = new THREE.Color(0x090c14);

  const clearPlanes = () => {
    for (const plane of activePlanes) {
      plane.mesh.parent?.remove(plane.mesh);
      plane.mesh.geometry.dispose();
      plane.material.dispose();
      for (const tex of plane.loadedTextures) {
        tex.dispose();
      }
    }
    activePlanes = [];
    heroPlaneRef = null;
    heroContactShadow.updateLook(lastLookConfig, false);
  };

  const applyLightingToPlane = (plane: BuiltFlowPlane, state: StyleLightingState) => {
    const azRad = THREE.MathUtils.degToRad(state.keyAzimuthDeg);
    const elRad = THREE.MathUtils.degToRad(state.keyElevationDeg);
    const cosEl = Math.cos(elRad);
    _keyDir
      .set(
        Math.sin(azRad) * cosEl,
        Math.sin(elRad),
        Math.max(0.32, Math.cos(azRad) * cosEl)
      )
      .normalize();

    const rimRad = THREE.MathUtils.degToRad(state.rimAngleDeg);
    _rimDir.set(Math.sin(rimRad), 0.34, Math.max(0.28, Math.cos(rimRad))).normalize();

    _keyColor.set(state.keyColor);
    _rimColor.set(state.rimColor);
    _ambColor.set(state.fillColor);
    _fogColor.setHex(state.fogColor).lerp(_noirBase, 0.55);

    const u = plane.uniforms;
    u.uKeyLightDir.value.copy(_keyDir);
    u.uKeyLightColor.value.copy(_keyColor);
    u.uKeyIntensity.value = state.keyIntensity;
    u.uRimLightDir.value.copy(_rimDir);
    u.uRimLightColor.value.copy(_rimColor);
    u.uRimIntensity.value = state.rimIntensity;
    u.uAmbientColor.value.copy(_ambColor);
    u.uAmbientIntensity.value = state.ambientFill;
    u.uContrast.value = state.shadowContrast;
    u.uDepthFogColor.value.copy(_fogColor);
    u.uDepthFogStrength.value = THREE.MathUtils.clamp(
      state.fogDensity * 12.0 + 0.14,
      0.08,
      0.45
    );
  };

  const applyLookToPlane = (
    plane: BuiltFlowPlane,
    look: RelitLookDevConfig,
    evalTime: number
  ) => {
    const orbitAngle = -0.65 + evalTime * look.lightOrbitSpeed;
    const keyX = Math.sin(orbitAngle) * 0.72;
    const keyY = 0.42 + Math.cos(orbitAngle * 0.5) * 0.22;
    const keyZ = Math.max(0.35, 0.68 + Math.cos(orbitAngle) * 0.18);

    _keyDir.set(keyX, keyY, keyZ).normalize();
    _rimDir.set(-keyX * 0.9, 0.36, 0.62).normalize();

    _keyColor.set(look.keyLightColor);
    _shadowTint.set(look.shadowTint);
    _rimColor.set(look.rimColor);
    _ambColor.set(look.ambientColor);
    _halationColor.set(look.halationColor);
    _fogColor.set(look.fogColor);
    _cobaltColor.set(look.cobaltGradeColor);
    _terracottaColor.set(look.terracottaGradeColor);
    _hazeColor.set(look.depthHazeColor);

    const u = plane.uniforms;
    // Painted Graphic-Novel 2.5D uniforms
    u.uGradeStrength.value = look.gradeStrength;
    u.uCobaltGradeColor.value.copy(_cobaltColor);
    u.uTerracottaGradeColor.value.copy(_terracottaColor);
    u.uGrain.value = look.paperGrain;
    u.uDepthHaze.value = look.depthHaze;
    u.uDepthHazeColor.value.copy(_hazeColor);

    // Normal-mapped 3D relighting uniforms
    u.uKeyLightDir.value.copy(_keyDir);
    u.uKeyLightColor.value.copy(_keyColor);
    u.uKeyIntensity.value = look.keyLightIntensity;
    u.uShadowTint.value.copy(_shadowTint);
    u.uShadowTintStrength.value = look.shadowTintStrength;
    u.uRimLightDir.value.copy(_rimDir);
    u.uRimLightColor.value.copy(_rimColor);
    u.uRimIntensity.value = look.rimIntensity;
    u.uAmbientColor.value.copy(_ambColor);
    u.uAmbientIntensity.value = look.ambientIntensity;
    u.uHalationStrength.value = look.halationStrength;
    u.uHalationColor.value.copy(_halationColor);
    u.uLightWrapStrength.value = look.lightWrapStrength;
    u.uDepthFogColor.value.copy(_fogColor);
    u.uDepthFogStrength.value = look.fogStrength;
    u.uContrast.value = look.contrast;
    u.uKeyScreenPos.value.set(
      THREE.MathUtils.clamp(0.5 + keyX * 0.55, 0.05, 0.95),
      THREE.MathUtils.clamp(0.64 + keyY * 0.35, 0.12, 0.96)
    );
    u.uTimeSec.value = evalTime;
  };

  const controller: RelitChiaroscuroController = {
    getLoadedPackSignature: () => loadedPackSignature,

    setFlowPack: (pack: FlowScenePack | null, onTextureLoaded?: () => void) => {
      if (disposed) return;
      const nextSig = computePackSignature(pack);
      if (nextSig === loadedPackSignature) {
        return;
      }

      loadedPackSignature = nextSig;
      loadGeneration += 1;
      const gen = loadGeneration;

      clearPlanes();

      if (!pack || pack.layers.length === 0) {
        placeholderGroup.visible = true;
        depthHazePlane.updateLook(lastLookConfig);
        lightShaftsPlane.update(lastLookConfig, lastLookTimeSec);
        doorwayDustMotes.updateLook(lastLookConfig, lastLookTimeSec);
        onTextureLoaded?.();
        return;
      }

      placeholderGroup.visible = false;

      // Resolve real 2.5D Z depths (bg=-8, mid=-2, hero=0, fg=0.6) and sort back-to-front
      const layersWithZ = pack.layers
        .map((layer) => ({ layer, resolvedZ: resolveRoleZDepth(layer) }))
        .sort((a, b) => a.resolvedZ - b.resolvedZ);

      const minZ = layersWithZ[0]?.resolvedZ ?? -8.0;
      const maxZ = layersWithZ[layersWithZ.length - 1]?.resolvedZ ?? 0.6;
      const defaultAspect = pack.aspectRatio === '9:16' ? 9 / 16 : 16 / 9;

      let bgMaxZ = -Infinity;
      let midMinZ = Infinity;
      let maxMidOrBgZ = -Infinity;
      let minFgZ = Infinity;

      const initEvalTime =
        lastLookConfig.motionCadence === '12fps'
          ? Math.floor(lastLookTimeSec * 12) / 12
          : lastLookTimeSec;

      layersWithZ.forEach(({ layer, resolvedZ: zDepth }, idx) => {
        const parallaxFactor = Number.isFinite(layer.parallaxFactor) ? layer.parallaxFactor : 0.5;
        const overscan = getOverscanForRole(layer.role);

        if (layer.role === 'background') {
          bgMaxZ = Math.max(bgMaxZ, zDepth);
          maxMidOrBgZ = Math.max(maxMidOrBgZ, zDepth);
        } else if (layer.role === 'foreground') {
          minFgZ = Math.min(minFgZ, zDepth);
        } else {
          midMinZ = Math.min(midMinZ, zDepth);
          maxMidOrBgZ = Math.max(maxMidOrBgZ, zDepth);
        }

        const layerDepthNorm = getDepthNormForRole(layer.role, zDepth, minZ, maxZ);

        const frustumH = computeFrustumHeightAtZ(zDepth);
        const planeH = frustumH * overscan;
        const planeW = planeH * defaultAspect;

        // Unit PlaneGeometry facing +Z scaled via mesh.scale so aspect updates on load require zero rebuilds
        const geo = new THREE.PlaneGeometry(1, 1);
        const material = createRelitLayerMaterial({
          role: layer.role,
          layerDepthNorm,
          fallbacks,
        });
        const uniforms = material.uniforms as RelitLayerUniforms;

        const mesh = new THREE.Mesh(geo, material);
        mesh.name = `flow_layer_${idx}_${layer.role}`;
        mesh.position.set(0, 0, zDepth);
        mesh.scale.set(planeW, planeH, 1);
        mesh.frustumCulled = false;

        if (layer.role === 'background') {
          mesh.renderOrder = 10 + idx;
          backgroundGroup.add(mesh);
        } else if (layer.role === 'foreground') {
          mesh.renderOrder = 30 + idx;
          foregroundGroup.add(mesh);
        } else if (layer.role === 'hero_cutout') {
          // Place hero_cutout strictly after its contact shadow (renderOrder 19)
          mesh.renderOrder = 20 + idx;
          midgroundGroup.add(mesh);
        } else {
          mesh.renderOrder = 16 + idx;
          midgroundGroup.add(mesh);
        }

        const builtPlane: BuiltFlowPlane = {
          layer,
          mesh,
          material,
          uniforms,
          loadedTextures: [],
          baseZ: zDepth,
          baseWidth: planeW,
          baseHeight: planeH,
          overscan,
          parallaxFactor,
        };

        if (layer.role === 'hero_cutout') {
          heroPlaneRef = builtPlane;
          heroContactShadow.setGeometryMetrics(planeW, planeH, zDepth);
        }

        if (lastLightingState) {
          applyLightingToPlane(builtPlane, lastLightingState);
        }
        applyLookToPlane(builtPlane, lastLookConfig, initEvalTime);

        activePlanes.push(builtPlane);

        // 1. Load primary RGBA color map (SRGBColorSpace + needsUpdate = true)
        const colorUrl = getFlowAssetUrl(pack.packId, layer.file);
        textureLoader.load(
          colorUrl,
          (tex) => {
            if (disposed || gen !== loadGeneration) {
              tex.dispose();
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
              builtPlane.mesh.scale.set(nextW, nextH, 1);

              if (builtPlane === heroPlaneRef) {
                heroContactShadow.setGeometryMetrics(nextW, nextH, builtPlane.baseZ);
              }
            }

            builtPlane.loadedTextures.push(tex);
            builtPlane.uniforms.uColorMap.value = tex;
            builtPlane.uniforms.uHasColorMap.value = 1.0;
            builtPlane.material.needsUpdate = true;
            onTextureLoaded?.();
          },
          undefined,
          (err) => {
            console.warn(`[relit-chiaroscuro] failed to load color texture ${colorUrl}:`, err);
          }
        );

        // 2. Load optional RGB normal map (linear NoColorSpace — activates 3D relighting path)
        if (layer.normalFile) {
          const normalUrl = getFlowAssetUrl(pack.packId, layer.normalFile);
          textureLoader.load(
            normalUrl,
            (tex) => {
              if (disposed || gen !== loadGeneration) {
                tex.dispose();
                return;
              }
              tex.colorSpace = THREE.NoColorSpace;
              tex.minFilter = THREE.LinearFilter;
              tex.magFilter = THREE.LinearFilter;
              tex.generateMipmaps = false;
              tex.wrapS = THREE.ClampToEdgeWrapping;
              tex.wrapT = THREE.ClampToEdgeWrapping;
              tex.needsUpdate = true;

              builtPlane.loadedTextures.push(tex);
              builtPlane.uniforms.uNormalMap.value = tex;
              builtPlane.uniforms.uHasNormalMap.value = 1.0;
              onTextureLoaded?.();
            },
            undefined,
            (err) => {
              console.warn(`[relit-chiaroscuro] failed to load normal map ${normalUrl}:`, err);
            }
          );
        }

        // 3. Load optional grayscale depth map (linear NoColorSpace)
        if (layer.depthFile) {
          const depthUrl = getFlowAssetUrl(pack.packId, layer.depthFile);
          textureLoader.load(
            depthUrl,
            (tex) => {
              if (disposed || gen !== loadGeneration) {
                tex.dispose();
                return;
              }
              tex.colorSpace = THREE.NoColorSpace;
              tex.minFilter = THREE.LinearFilter;
              tex.magFilter = THREE.LinearFilter;
              tex.generateMipmaps = false;
              tex.wrapS = THREE.ClampToEdgeWrapping;
              tex.wrapT = THREE.ClampToEdgeWrapping;
              tex.needsUpdate = true;

              builtPlane.loadedTextures.push(tex);
              builtPlane.uniforms.uDepthMap.value = tex;
              builtPlane.uniforms.uHasDepthMap.value = 1.0;
              onTextureLoaded?.();
            },
            undefined,
            (err) => {
              console.warn(`[relit-chiaroscuro] failed to load depth map ${depthUrl}:`, err);
            }
          );
        }
      });

      // Position atmospheric haze plane cleanly between background (-8) and midground (-2)
      const safeBgZ = Number.isFinite(bgMaxZ) ? bgMaxZ : -8.0;
      const safeMidFrontZ = Number.isFinite(midMinZ) ? midMinZ : -2.0;
      const hazeZ = (safeBgZ + safeMidFrontZ) * 0.5;
      const hazeH = computeFrustumHeightAtZ(hazeZ) * 1.42;
      const hazeW = hazeH * Math.max(2.1, defaultAspect * 1.45);
      depthHazePlane.setPlacement(hazeZ, hazeW, hazeH, 14);
      depthHazePlane.updateLook(lastLookConfig);

      // Update hero grounded contact shadow visibility & position
      heroContactShadow.updateLook(lastLookConfig, Boolean(heroPlaneRef));

      // Position full-frame Light Shafts plane strictly between midgroundGroup and foregroundGroup
      const safeMidZ = Number.isFinite(maxMidOrBgZ) ? maxMidOrBgZ : -0.5;
      const shaftZ = Number.isFinite(minFgZ)
        ? (safeMidZ + minFgZ) * 0.5
        : Math.min(safeMidZ + 0.18, 0.35);
      const shaftH = computeFrustumHeightAtZ(shaftZ) * 1.42;
      const shaftW = shaftH * Math.max(2.0, defaultAspect * 1.42);
      lightShaftsPlane.setPlacement(shaftZ, shaftW, shaftH, 26);
      lightShaftsPlane.update(lastLookConfig, lastLookTimeSec);

      // Position subtle doorway dust motes inside the archway light corridor
      doorwayDustMotes.setDepthRange(Math.min(safeMidFrontZ + 0.15, -0.25), shaftZ + 0.08);
      doorwayDustMotes.updateLook(lastLookConfig, initEvalTime);

      tagStyleOwnership(backgroundGroup, STYLE_ID, 'environment');
      tagStyleOwnership(midgroundGroup, STYLE_ID, 'environment');
      tagStyleOwnership(foregroundGroup, STYLE_ID, 'environment');
      console.log(
        `[relit-chiaroscuro] loaded pack ${pack.packId} with ${pack.layers.length} layers (bg=${safeBgZ}, mid=${safeMidFrontZ}, hero=${heroPlaneRef?.baseZ ?? 'none'})`
      );
      onTextureLoaded?.();
    },

    applyLighting: (state: StyleLightingState) => {
      lastLightingState = state;
      for (const plane of activePlanes) {
        applyLightingToPlane(plane, state);
      }
    },

    applyLookConfig: (look: RelitLookDevConfig, timeSec: number) => {
      const clean = sanitizeRelitLookConfig(look);
      lastLookConfig = clean;
      lastLookTimeSec = timeSec;

      // Snap motion to 12fps (default) or smooth 24fps cadence
      const evalTime =
        clean.motionCadence === '12fps' ? Math.floor(timeSec * 12) / 12 : timeSec;

      // Slow, eased 2.5D push-in snapped to cadence: cancels any oscillating Z-bob from StoryStage3D
      // so the distant city (z=-8) expands naturally behind the midground archway (z=-2).
      const parallaxAmp = clean.depthParallaxStrength;
      const cancelStageZBob = -Math.sin(evalTime * 0.3) * 0.24 * Math.min(1.5, parallaxAmp);
      const rawPushProgress =
        clean.pushInSpeed > 0.0001
          ? Math.min(1, (Math.max(0, evalTime) * clean.pushInSpeed) / 1.5)
          : 0;
      const easedProgress = evaluateRelitPushInEase(
        clean.pushInEasing,
        rawPushProgress,
        clean.pushInBezier
      );
      const maxPushTravel = 1.5 * Math.max(0.25, Math.min(1.6, parallaxAmp));
      const steadyPushInZ = Math.min(1.65, easedProgress * maxPushTravel);
      root.position.z = cancelStageZBob + steadyPushInZ;

      for (const plane of activePlanes) {
        applyLookToPlane(plane, clean, evalTime);
      }
      depthHazePlane.updateLook(clean);
      heroContactShadow.updateLook(clean, Boolean(heroPlaneRef));
      lightShaftsPlane.update(clean, timeSec);
      doorwayDustMotes.updateLook(clean, evalTime);
    },

    updateParallax: (camOffsetX: number, camOffsetY: number, parallaxStrength = 1.0) => {
      const strength = THREE.MathUtils.clamp(parallaxStrength, 0, 2.5);
      for (const plane of activePlanes) {
        const shiftWeight = (plane.parallaxFactor - 0.5) * 0.42 * strength;
        const px = -camOffsetX * shiftWeight;
        const py = -camOffsetY * shiftWeight * 0.72;
        plane.mesh.position.set(px, py, plane.baseZ);
        if (plane === heroPlaneRef) {
          heroContactShadow.setParallaxOffset(px, py);
        }
      }
    },

    dispose: () => {
      disposed = true;
      loadGeneration += 1;
      clearPlanes();
      heroContactShadow.dispose();
      depthHazePlane.dispose();
      lightShaftsPlane.dispose();
      doorwayDustMotes.dispose();
      fallbacks.dispose();
      disposeObjectTree(placeholderGroup);
    },
  };

  root.userData.relitController = controller;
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
      // Layer parallax, 12fps push-in, & lighting are driven deterministically by StoryStage3D each frame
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
  // Relit Chiaroscuro renders imported Google Flow scene layers cleanly without procedural 3D characters blocking them
  const root = new THREE.Group();
  root.name = 'relit_chiaroscuro_hidden_actor_anchor';
  const contactShadow = createStyleContactShadow(STYLE_ID, 0.35, 0.0, 0x05080f);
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

export const relitChiaroscuroPack: StylePack = {
  id: STYLE_ID,
  label: 'Relit Chiaroscuro',
  version: '1.1.0',
  summary:
    'Painted Graphic-Novel 2.5D & Chiaroscuro multi-plane Google Flow stage (bg=-8, mid=-2, hero=0) with grounded hero shadow, atmospheric haze, 12fps push-in, and doorway dust motes.',
  defaultPalette: DEFAULT_PALETTE,
  buildMaterials,
  buildEnvironment,
  buildCharacter,
  buildLightingRig,
};
