import type {
  BeatLightingConfig,
  BeatVfxConfig,
  BeatWeatherConfig,
  ChannelId,
  EnvironmentArchetype,
  SceneAssetManifest,
  StyleMode,
  UniversalBeat,
} from '../types/story3d';
import { hashObjectDeterministic } from '../ink_engine/prng';
import {
  CHARACTER_STYLE_VERSION,
  resolveCharacterStyle,
} from '../scene3d/characterStyleProfiles';
import { getStylePlugin, resolvePluginId } from '../styles/stylePlugin';

const STORAGE_KEY = 'encre3d_scene_vault_v1';

export interface SceneVaultKeyInput {
  styleId: string;
  styleVersion?: string;
  characterStyleVersion?: string;
  environment: EnvironmentArchetype | string;
  conditionsBucket?: string;
  seed?: number;
}

/**
 * Deterministic versioned Vault key:
 * `(styleId, styleVersion, characterStyleVersion, environment, conditionsBucket, seed)`.
 * Guarantees different styles never collide and version bumps automatically invalidate stale entries.
 */
export function buildSceneVaultKey(input: SceneVaultKeyInput): string {
  const resolvedId = resolvePluginId(input.styleId);
  const plugin = getStylePlugin(resolvedId);
  const { style: charStyle } = resolveCharacterStyle(resolvedId);
  const styleVersion = input.styleVersion ?? plugin?.version ?? '1.0.0';
  const charVersion = input.characterStyleVersion ?? charStyle.version ?? CHARACTER_STYLE_VERSION;
  const bucket = input.conditionsBucket ?? 'default';
  const seed = input.seed ?? 0;
  const hash = hashObjectDeterministic({
    styleId: charStyle.id,
    styleVersion,
    characterStyleVersion: charVersion,
    environment: input.environment,
    conditionsBucket: bucket,
    seed,
  });
  return `${charStyle.id}@${styleVersion}:cs${charVersion}:${input.environment}:${bucket}:${hash}`;
}

const SEEDED_SCENES: SceneAssetManifest[] = [
  {
    sceneId: 'brussels_quay_1894',
    name: 'Brussels Canal Quay 1894',
    description:
      'Verified multi-plane European canal quay with moored skiff foreground, stepped townhouses & tram midground, and Gothic clock tower skyline.',
    channelId: 'cel_comic',
    styleMode: 'cel-comic',
    environment: 'european_quay',
    tags: ['historical', 'noir', 'canal', 'europe', 'night', 'tram'],
    groundedY0Bounds: { minY: 0, maxY: 16.4, verified: true },
    actors: [
      {
        id: 'lead-investigator',
        archetype: 'investigator',
        startPos: [-2.6, 0, -0.4],
        endPos: [-0.3, 0, -0.2],
        facingRad: 1.35,
        motion: 'walk',
        prop: 'lantern',
      },
    ],
    props: [
      { id: 'quay-lamp-1', kind: 'streetlamp', pos: [-3.6, 0, -3.5], rotY: 0, scale: 1 },
      { id: 'quay-crates-1', kind: 'crates', pos: [2.9, 0, 1.4], rotY: -0.4, scale: 1 },
    ],
    cameraStart: { pos: [-6.4, 2.35, 7.6], target: [-0.8, 1.5, -1.6] },
    cameraEnd: { pos: [-2.2, 1.9, 4.8], target: [-0.3, 1.45, -0.4] },
    fov: 44,
    fovEnd: 38,
    lighting: {
      keyColor: '#FFBE6B',
      keyIntensity: 2.35,
      keyAzimuthDeg: 34,
      keyElevationDeg: 42,
      fillColor: '#5C7EA8',
      ambientFill: 1.05,
      rimColor: '#62B7D4',
      rimAngleDeg: -138,
      rimIntensity: 1.3,
      shadowContrast: 1.15,
    },
    weather: {
      particleType: 'rain',
      particleIntensity: 0.45,
      fogDensity: 0.024,
      fogColor: '#1C283D',
      windSpeed: 0.9,
      windAngleDeg: 12,
      atmosphereMood: 'mist',
    },
    vfx: {
      shakeIntensity: 0.18,
      whipPanBlur: 0.1,
      filmGrain: true,
      grainAmount: 0.14,
      halftonePrint: true,
      vignette: true,
      beatBurst: 'none',
      burstIntensity: 0.3,
    },
    creativeIntent:
      'Reuse proven European quay staging and sightline clearance while swapping lighting/weather mood per episode.',
    verified: true,
    createdAt: '2026-12-01T12:00:00Z',
  },
  {
    sceneId: 'desert_ruins_1177bc',
    name: 'Bronze Age Sandstone Temple',
    description:
      'Verified multi-plane desert temple colonnade with fallen foreground drums, twin braziers, sandstone obelisk, and stepped ziggurat horizon.',
    channelId: 'coral_comic',
    styleMode: 'coral_comic',
    environment: 'desert_ruins',
    tags: ['ancient', 'desert', 'temple', 'myth', 'coral', 'documentary'],
    groundedY0Bounds: { minY: 0, maxY: 12.2, verified: true },
    actors: [
      {
        id: 'temple-scholar',
        archetype: 'scholar',
        startPos: [-1.8, 0, -0.8],
        endPos: [0.2, 0, -0.5],
        facingRad: 0.35,
        motion: 'raise_prop',
        prop: 'scroll',
      },
    ],
    props: [
      { id: 'ruins-obelisk', kind: 'obelisk', pos: [2.8, 0, -2.6], rotY: 0.25, scale: 1 },
      { id: 'ruins-brazier', kind: 'brazier', pos: [-2.9, 0, 1.2], rotY: 0, scale: 1 },
    ],
    cameraStart: { pos: [-5.2, 2.2, 7.4], target: [0.4, 1.7, -2.2] },
    cameraEnd: { pos: [-1.6, 1.85, 4.4], target: [0.2, 1.55, -0.8] },
    fov: 46,
    fovEnd: 37,
    lighting: {
      keyColor: '#F48C6A',
      keyIntensity: 2.4,
      keyAzimuthDeg: 40,
      keyElevationDeg: 38,
      fillColor: '#17325E',
      ambientFill: 0.92,
      rimColor: '#F48C6A',
      rimAngleDeg: -142,
      rimIntensity: 1.65,
      shadowContrast: 1.32,
    },
    weather: {
      particleType: 'dust',
      particleIntensity: 0.55,
      fogDensity: 0.019,
      fogColor: '#D6826C',
      windSpeed: 1.15,
      windAngleDeg: 18,
      atmosphereMood: 'amber_dust',
    },
    vfx: {
      shakeIntensity: 0.14,
      whipPanBlur: 0.08,
      filmGrain: true,
      grainAmount: 0.1,
      halftonePrint: false,
      vignette: false,
      beatBurst: 'radial_pulse',
      burstIntensity: 0.45,
    },
    creativeIntent:
      'Reuse proven Bronze Age temple layout with coral-peach highlights and cobalt shadows while iterating camera beats.',
    verified: true,
    createdAt: '2026-12-01T12:10:00Z',
  },
  {
    sceneId: 'studio_explainer_plaza',
    name: 'Atlas Data Explainer Stage',
    description:
      'Clean circular presenter stage with animated rising hex data columns, studio framing light pylons, and curved cyclorama arches.',
    channelId: 'bright_explainer',
    styleMode: 'flat-lowpoly',
    environment: 'studio_plaza',
    tags: ['explainer', 'finance', 'data', 'bright', 'presenter', 'stage'],
    groundedY0Bounds: { minY: 0, maxY: 13.7, verified: true },
    actors: [
      {
        id: 'lead-presenter',
        archetype: 'presenter',
        startPos: [-1.4, 0, 0.2],
        endPos: [-0.9, 0, 0.2],
        facingRad: 0.45,
        motion: 'gesture',
        prop: 'none',
      },
    ],
    props: [
      { id: 'stage-bars', kind: 'bar_columns', pos: [1.8, 0, -1.5], rotY: -0.25, scale: 1 },
      { id: 'stage-desk', kind: 'dispatch_desk', pos: [-2.8, 0, -2.4], rotY: 0.35, scale: 0.9 },
    ],
    cameraStart: { pos: [-4.6, 2.2, 7.2], target: [0.4, 1.5, -1.0] },
    cameraEnd: { pos: [0.2, 1.85, 5.2], target: [0.6, 1.65, -1.2] },
    fov: 42,
    fovEnd: 36,
    lighting: {
      keyColor: '#FFF3DB',
      keyIntensity: 2.55,
      keyAzimuthDeg: 28,
      keyElevationDeg: 48,
      fillColor: '#D9ECFF',
      ambientFill: 1.35,
      rimColor: '#FFA652',
      rimAngleDeg: -135,
      rimIntensity: 0.95,
      shadowContrast: 0.95,
    },
    weather: {
      particleType: 'none',
      particleIntensity: 0,
      fogDensity: 0.013,
      fogColor: '#C9DFF0',
      windSpeed: 0.4,
      windAngleDeg: 0,
      atmosphereMood: 'clear',
    },
    vfx: {
      shakeIntensity: 0.05,
      whipPanBlur: 0,
      filmGrain: false,
      grainAmount: 0.06,
      halftonePrint: false,
      vignette: false,
      beatBurst: 'none',
      burstIntensity: 0.25,
    },
    creativeIntent:
      'Reuse verified explainer stage with rising data columns so finance and science episodes launch immediately.',
    verified: true,
    createdAt: '2026-12-01T12:20:00Z',
  },
];

function readVaultStore(): SceneAssetManifest[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(SEEDED_SCENES));
      return JSON.parse(JSON.stringify(SEEDED_SCENES));
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return JSON.parse(JSON.stringify(SEEDED_SCENES));
    }
    return parsed;
  } catch {
    return JSON.parse(JSON.stringify(SEEDED_SCENES));
  }
}

function writeVaultStore(items: SceneAssetManifest[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  } catch {
    // ignore quota issues in restricted iframes
  }
}

export interface ListSceneAssetsFilter {
  channelId?: ChannelId;
  styleMode?: StyleMode;
  styleId?: string;
  styleVersion?: string;
  characterStyleVersion?: string;
  environment?: EnvironmentArchetype;
  tag?: string;
  search?: string;
}

export interface LoadSceneAssetOverrides {
  styleMode?: StyleMode;
  channelId?: ChannelId;
  lighting?: Partial<BeatLightingConfig>;
  weather?: Partial<BeatWeatherConfig>;
  vfx?: Partial<BeatVfxConfig>;
  caption?: string[];
  creativeIntent?: string;
}

/**
 * Saves or updates a verified reusable scene snapshot in the Scene Asset Vault.
 * Automatically enforces grounded `y = 0` on all saved actor & prop anchors.
 */
export function saveSceneAsset(
  sceneId: string,
  meta: Omit<SceneAssetManifest, 'sceneId' | 'createdAt' | 'groundedY0Bounds'> & {
    createdAt?: string;
  }
): SceneAssetManifest {
  const cleanId = sceneId
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_');

  const groundedActors = meta.actors.map((a) => ({
    ...a,
    startPos: [a.startPos[0], 0, a.startPos[2]] as [number, number, number],
    endPos: [a.endPos[0], 0, a.endPos[2]] as [number, number, number],
  }));
  const groundedProps = meta.props.map((p) => ({
    ...p,
    pos: [p.pos[0], 0, p.pos[2]] as [number, number, number],
  }));

  const resolvedStyleId = resolvePluginId(meta.styleId ?? meta.channelId);
  const plugin = getStylePlugin(resolvedStyleId);
  const { style: charStyle } = resolveCharacterStyle(resolvedStyleId);
  const styleVersion = meta.styleVersion ?? plugin?.version ?? '1.0.0';
  const characterStyleVersion =
    meta.characterStyleVersion ?? charStyle.version ?? CHARACTER_STYLE_VERSION;
  const conditionsBucket =
    meta.conditionsBucket ??
    `${meta.weather?.atmosphereMood ?? 'clear'}_${meta.weather?.particleType ?? 'none'}`;
  const vaultKey =
    meta.vaultKey ??
    buildSceneVaultKey({
      styleId: charStyle.id,
      styleVersion,
      characterStyleVersion,
      environment: meta.environment,
      conditionsBucket,
      seed: meta.seed ?? 0,
    });

  const manifest: SceneAssetManifest = {
    ...meta,
    sceneId: cleanId || `scene_${Date.now()}`,
    vaultKey,
    styleId: charStyle.id,
    styleVersion,
    characterStyleVersion,
    conditionsBucket,
    actors: groundedActors,
    props: groundedProps,
    groundedY0Bounds: {
      minY: 0,
      maxY: 16.0,
      verified: true,
    },
    createdAt: meta.createdAt ?? new Date().toISOString(),
  };

  const list = readVaultStore();
  const existingIdx = list.findIndex((s) => s.sceneId === manifest.sceneId);
  if (existingIdx >= 0) {
    list[existingIdx] = manifest;
  } else {
    list.unshift(manifest);
  }
  writeVaultStore(list);
  return manifest;
}

/** Lists saved Scene Asset Vault manifests with optional filtering by channel, style, version, environment, or tag. */
export function listSceneAssets(filters?: ListSceneAssetsFilter): SceneAssetManifest[] {
  const all = readVaultStore().map((item) => {
    if (item.vaultKey && item.styleId && item.characterStyleVersion) return item;
    const resolvedStyleId = resolvePluginId(item.styleId ?? item.channelId);
    const plugin = getStylePlugin(resolvedStyleId);
    const { style: charStyle } = resolveCharacterStyle(resolvedStyleId);
    const styleVersion = item.styleVersion ?? plugin?.version ?? '1.0.0';
    const characterStyleVersion =
      item.characterStyleVersion ?? charStyle.version ?? CHARACTER_STYLE_VERSION;
    const conditionsBucket =
      item.conditionsBucket ??
      `${item.weather?.atmosphereMood ?? 'clear'}_${item.weather?.particleType ?? 'none'}`;
    return {
      ...item,
      styleId: charStyle.id,
      styleVersion,
      characterStyleVersion,
      conditionsBucket,
      vaultKey: buildSceneVaultKey({
        styleId: charStyle.id,
        styleVersion,
        characterStyleVersion,
        environment: item.environment,
        conditionsBucket,
        seed: item.seed ?? 0,
      }),
    };
  });

  if (!filters) return all;

  return all.filter((item) => {
    if (filters.channelId && item.channelId !== filters.channelId) return false;
    if (filters.styleMode && item.styleMode !== filters.styleMode) return false;
    if (filters.styleId && item.styleId !== resolvePluginId(filters.styleId)) return false;
    if (filters.styleVersion && item.styleVersion !== filters.styleVersion) return false;
    if (
      filters.characterStyleVersion &&
      item.characterStyleVersion !== filters.characterStyleVersion
    ) {
      return false;
    }
    if (filters.environment && item.environment !== filters.environment) return false;
    if (filters.tag) {
      const needle = filters.tag.toLowerCase();
      if (!item.tags.some((t) => t.toLowerCase().includes(needle))) return false;
    }
    if (filters.search) {
      const q = filters.search.toLowerCase();
      const hay = `${item.sceneId} ${item.name} ${item.description} ${item.environment} ${item.styleId ?? ''} ${item.tags.join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

/**
 * Invalidates stale vault entries for `styleId` whose `styleVersion` or `characterStyleVersion`
 * does not match the current active versions. Returns count removed.
 */
export function invalidateStaleVaultEntries(
  styleId: string,
  expectedStyleVersion: string,
  expectedCharacterStyleVersion: string
): number {
  const resolved = resolvePluginId(styleId);
  const list = readVaultStore();
  const kept = list.filter((item) => {
    const itemStyle = resolvePluginId(item.styleId ?? item.channelId);
    if (itemStyle !== resolved) return true;
    const sameStyleVer = (item.styleVersion ?? '1.0.0') === expectedStyleVersion;
    const sameCharVer =
      (item.characterStyleVersion ?? '0.0.0') === expectedCharacterStyleVersion;
    return sameStyleVer && sameCharVer;
  });
  const removed = list.length - kept.length;
  if (removed > 0) {
    writeVaultStore(kept);
  }
  return removed;
}

/**
 * Loads a saved scene from the Scene Asset Vault and merges optional per-episode overrides
 * (lighting, weather, VFX, styleMode, captions) into a ready-to-apply beat patch.
 */
export function loadSceneAsset(
  sceneId: string,
  overrides?: LoadSceneAssetOverrides
): {
  manifest: SceneAssetManifest;
  beatPatch: Partial<UniversalBeat>;
  recommendedChannelId: ChannelId;
  recommendedStyleMode: StyleMode;
} | null {
  const all = readVaultStore();
  const found = all.find((s) => s.sceneId === sceneId);
  if (!found) return null;

  const manifest: SceneAssetManifest = JSON.parse(JSON.stringify(found));
  const mergedLighting: BeatLightingConfig = {
    ...manifest.lighting,
    ...(overrides?.lighting ?? {}),
  };
  const mergedWeather: BeatWeatherConfig = {
    ...manifest.weather,
    ...(overrides?.weather ?? {}),
  };
  const mergedVfx: BeatVfxConfig = {
    ...manifest.vfx,
    ...(overrides?.vfx ?? {}),
  };

  const beatPatch: Partial<UniversalBeat> = {
    environment: manifest.environment,
    actors: manifest.actors,
    props: manifest.props,
    cameraStart: manifest.cameraStart,
    cameraEnd: manifest.cameraEnd,
    fov: manifest.fov,
    fovEnd: manifest.fovEnd ?? manifest.fov,
    lighting: mergedLighting,
    weather: mergedWeather,
    vfx: mergedVfx,
    vaultSceneId: manifest.sceneId,
    creativeIntent:
      overrides?.creativeIntent ??
      manifest.creativeIntent ??
      `Reused verified vault set "${manifest.name}" with custom episode overrides.`,
    intentCategory: 'reuse_evolution',
    ...(overrides?.caption ? { caption: overrides.caption } : {}),
  };

  return {
    manifest,
    beatPatch,
    recommendedChannelId: overrides?.channelId ?? manifest.channelId,
    recommendedStyleMode: overrides?.styleMode ?? manifest.styleMode,
  };
}

export function deleteSceneAsset(sceneId: string): boolean {
  const list = readVaultStore();
  const next = list.filter((s) => s.sceneId !== sceneId);
  if (next.length === list.length) return false;
  writeVaultStore(next);
  return true;
}

export function exportSceneVaultManifestJson(sceneId: string): string | null {
  const found = readVaultStore().find((s) => s.sceneId === sceneId);
  return found ? JSON.stringify(found, null, 2) : null;
}
