import type {
  ActorMotionMode,
  ActorPlacement,
  BeatLightingConfig,
  BeatVfxConfig,
  BeatWeatherConfig,
  CameraPose,
  ChannelId,
  CharacterArchetype3D,
  CreativeIntentCategory,
  EasingName,
  EnvironmentArchetype,
  LearnedFixRule,
  LogicCheckerReport,
  ModularShellArchetype,
  PropKind,
  PropPlacement,
  SceneAssetManifest,
  StyleMode,
  UniversalBeat,
  UniversalTimeline,
} from '../types/story3d';
import { ENGINE_VERSION, TIMELINE_SCHEMA_VERSION } from '../types/story3d';
import { hashObjectDeterministic } from '../ink_engine/prng';
import {
  CHANNEL_PRESETS,
  createDefaultOverrideFromChannel,
} from '../scene3d/channelPresets';
import {
  getChannelDefaultLighting,
  getChannelDefaultWeather,
} from '../scene3d/sceneConfigResolvers';
import { listSceneAssets, saveSceneAsset } from '../vault/sceneAssetVault';
import { queryLearnedRules } from '../vault/learnedMemory';
import { listRegisteredGlbAssets } from '../assets/assetLoader';
import { runLogicChecker } from '../engine/logicChecker';
import { clampCaptionWords } from '../data/scriptLibrary';
import { resolveBeatCreativeIntent } from '../data/creativeIntentPresets';
import { MOROCCAN_CAMERA_PRESETS } from '../styles/moroccan-kitchen-stopmo/timeline';

const CULINARY_SCRIPT_REGEX =
  /(tagine|kefta|meatball|onion|dice|chop|olive oil|sizzle|simmer|broth|poach|egg|cilantro|paprika|cumin|spice|cedar|cutting board|moroccan|kitchen|recipe|cutaway|terracotta|saffron|couscous|copper pot|ceramic pot)/i;

function selectCulinaryCameraPreset(lower: string, beatIndex: number) {
  if (
    /(lid pops|lid opens|lid lifts|countertop hero|serve|garnish|finish|hero)/.test(lower) &&
    !/(overhead|dice|chop|simmer|cutaway|pour)/.test(lower)
  ) {
    return MOROCCAN_CAMERA_PRESETS.hero_counter;
  }
  if (/(overhead|dice|chop|prep|grid|slice)/.test(lower)) {
    return MOROCCAN_CAMERA_PRESETS.overhead_board;
  }
  if (/(cutaway|lid on|simmer|bubble|poach|egg)/.test(lower)) {
    return MOROCCAN_CAMERA_PRESETS.lid_cutaway;
  }
  if (/(oil|pour|sizzle|drizzle|hop|spice|broth|low)/.test(lower)) {
    return MOROCCAN_CAMERA_PRESETS.low_sizzle;
  }
  if (beatIndex === 0) return MOROCCAN_CAMERA_PRESETS.hero_counter;
  if (beatIndex === 1) return MOROCCAN_CAMERA_PRESETS.overhead_board;
  if (beatIndex === 2) return MOROCCAN_CAMERA_PRESETS.low_sizzle;
  if (beatIndex === 3) return MOROCCAN_CAMERA_PRESETS.lid_cutaway;
  return MOROCCAN_CAMERA_PRESETS.hero_counter;
}

function resolveCulinaryPropsForBeat(lower: string): Array<{
  kind: PropKind;
  pos: [number, number, number];
  rotY: number;
  scale: number;
}> {
  const out: Array<{ kind: PropKind; pos: [number, number, number]; rotY: number; scale: number }> = [];
  const add = (kind: PropKind, pos: [number, number, number], rotY = 0, scale = 1.0) => {
    if (!out.some((p) => p.kind === kind)) out.push({ kind, pos, rotY, scale });
  };

  if (/(cutaway|transparent lid|simmer under)/.test(lower)) {
    add('tagine_cutaway', [0.0, 0.03, 0.0], 0, 1.0);
  }
  if (/(dice|cube|chop)/.test(lower)) {
    add('diced_onion', [-0.115, 0.03, 0.01], 0.1, 1.0);
  } else if (/(whole onion|red onion|onion)/.test(lower)) {
    add('whole_onion', [-0.155, 0.03, 0.05], 0.3, 1.0);
  }
  if (/(kefta|meatball|beef|lamb|chicken|protein)/.test(lower)) {
    add('kefta_meatballs', [0.075, 0.03, 0.0], 0, 1.0);
  }
  if (/(oil|pour|drizzle|glug)/.test(lower)) {
    add('olive_oil_pour', [0.0, 0.043, 0.0], 0, 1.0);
  }
  if (/(broth|sauce|simmer|sizzle|stew|bubble|lemon)/.test(lower)) {
    add('simmering_broth', [0.0, 0.043, 0.0], 0, 1.0);
  }
  if (/(egg|poach|yolk)/.test(lower)) {
    add('glossy_eggs', [0.0, 0.057, 0.0], 0.25, 1.0);
  }
  if (/(spice|paprika|cumin|saffron|cilantro|herb|garnish|parsley|finish)/.test(lower)) {
    add('spice_garnish', [0.0, 0.06, 0.0], 0.3, 1.0);
  }
  if (/(copper pot|pan)/.test(lower)) {
    add('copper_pot', [-0.28, 0.0, -0.22], 0.4, 1.0);
  }
  if (/(ceramic|pitcher|jug)/.test(lower)) {
    add('ceramic_pot', [0.28, 0.0, -0.22], -0.4, 1.0);
  }
  if (out.length === 0) {
    add('whole_onion', [-0.155, 0.03, 0.05], 0.25, 1.0);
    add('spice_garnish', [0.0, 0.056, 0.0], 0, 1.0);
  }
  return out;
}

// ============================================================================
// 1. STRUCTURED SCENE SPEC & ANCHOR CONTRACTS
// ============================================================================

export type SpatialAnchorName =
  | 'hero_start'
  | 'hero_end'
  | 'secondary_mark'
  | 'focal_prop'
  | 'accent_prop'
  | 'flank_left'
  | 'flank_right'
  | 'camera_start'
  | 'camera_end'
  | 'camera_target';

export interface NamedSpatialAnchor {
  name: SpatialAnchorName;
  pos: [number, number, number];
  rotY: number;
  clearSightline: boolean;
}

export type AssetResolutionSource =
  | 'scene_vault'
  | 'local_glb'
  | 'poly_pizza'
  | 'composite_rig';

export interface ResolvedAssetRef {
  id: string;
  source: AssetResolutionSource;
  url?: string;
  polyPizzaSlug?: string;
  label: string;
}

export interface SceneSpec {
  beatId: string;
  title: string;
  shotLabel: string;
  startSec: number;
  endSec: number;
  archetype: ModularShellArchetype;
  resolvedEnvironment: EnvironmentArchetype;
  dimensions: { width: number; height: number; depth: number };
  anchors: Record<SpatialAnchorName, NamedSpatialAnchor>;
  props: Array<PropPlacement & { anchorName: SpatialAnchorName; assetRef: ResolvedAssetRef }>;
  actors: Array<ActorPlacement & { anchorName: SpatialAnchorName; assetRef: ResolvedAssetRef }>;
  cameraStart: CameraPose;
  cameraEnd: CameraPose;
  fov: number;
  fovEnd: number;
  easing: EasingName;
  channelId: ChannelId;
  styleMode: StyleMode;
  lighting: BeatLightingConfig;
  weather: BeatWeatherConfig;
  vfx: BeatVfxConfig;
  caption: string[];
  highlightWords: string[];
  creativeIntent: string;
  intentCategory: CreativeIntentCategory;
  reusedVaultSceneId: string | null;
  appliedLearnedRuleIds: string[];
}

export interface RawScriptBeatInput {
  id?: string;
  title?: string;
  text: string;
  durationSec?: number;
  archetypeHint?: ModularShellArchetype;
  styleMode?: StyleMode;
  channelId?: ChannelId;
}

export interface AssembleScriptOptions {
  title?: string;
  subtitle?: string;
  channelId?: ChannelId;
  styleMode?: StyleMode;
  fps?: number;
  autoVaultOnPass?: boolean;
}

export interface AssembleScriptResult {
  timeline: UniversalTimeline;
  specs: SceneSpec[];
  logicReport: LogicCheckerReport;
  reusedVaultScenes: string[];
  autoVaultedScenes: SceneAssetManifest[];
  appliedLearnedRules: LearnedFixRule[];
  assetLookupLog: Array<{ beatId: string; item: string; source: AssetResolutionSource; detail: string }>;
}

// ============================================================================
// 2. CURATED POLY.PIZZA + LOCAL GLB CATALOG (ASSET-FIRST LOOKUP)
// ============================================================================

interface PolyPizzaCatalogEntry {
  slug: string;
  keywords: string[];
  propKind: PropKind;
  label: string;
  catalogUrl: string;
}

const POLY_PIZZA_CATALOG: PolyPizzaCatalogEntry[] = [
  {
    slug: 'vintage-streetlamp',
    keywords: ['lamp', 'streetlamp', 'lantern', 'alley', 'night', 'street'],
    propKind: 'streetlamp',
    label: 'Poly.Pizza Cast-Iron Streetlamp',
    catalogUrl: 'https://poly.pizza/m/vintage-streetlamp',
  },
  {
    slug: 'wooden-cargo-crates',
    keywords: ['crate', 'cargo', 'dock', 'warehouse', 'box', 'smuggle', 'supply'],
    propKind: 'crates',
    label: 'Poly.Pizza Framed Cargo Crates',
    catalogUrl: 'https://poly.pizza/m/wooden-cargo-crates',
  },
  {
    slug: 'executive-office-desk',
    keywords: ['desk', 'office', 'room', 'briefing', 'dossier', 'file', 'boardroom', 'table'],
    propKind: 'dispatch_desk',
    label: 'Poly.Pizza Executive Dispatch Desk',
    catalogUrl: 'https://poly.pizza/m/executive-office-desk',
  },
  {
    slug: 'stone-archway-gate',
    keywords: ['arch', 'gate', 'portal', 'corridor', 'entrance', 'hallway', 'vault'],
    propKind: 'arch_gate',
    label: 'Poly.Pizza Stone Arch Gate',
    catalogUrl: 'https://poly.pizza/m/stone-archway-gate',
  },
  {
    slug: 'sandstone-obelisk',
    keywords: ['obelisk', 'monument', 'temple', 'ruin', 'ancient', 'statue', 'plaza'],
    propKind: 'obelisk',
    label: 'Poly.Pizza Monument Obelisk',
    catalogUrl: 'https://poly.pizza/m/sandstone-obelisk',
  },
  {
    slug: 'iron-fire-brazier',
    keywords: ['fire', 'brazier', 'torch', 'flame', 'ember', 'ritual', 'camp'],
    propKind: 'brazier',
    label: 'Poly.Pizza Iron Fire Brazier',
    catalogUrl: 'https://poly.pizza/m/iron-fire-brazier',
  },
  {
    slug: 'data-bar-columns',
    keywords: ['chart', 'graph', 'data', 'finance', 'market', 'growth', 'index', 'percent', 'money'],
    propKind: 'bar_columns',
    label: 'Poly.Pizza Data Bar Columns',
    catalogUrl: 'https://poly.pizza/m/data-bar-columns',
  },
];

// ============================================================================
// 3. DETERMINISTIC GROUND HEIGHT & ARCHETYPE SHELL BLUEPRINTS
// ============================================================================

/**
 * Deterministic `y = groundHeight(x, z)` evaluator for every modular shell & environment.
 * Guarantees every actor foot and prop root snaps flush to the playable floor (`y = 0.00`)
 * with zero floating geometry.
 */
export function groundHeight(
  _archetype: EnvironmentArchetype,
  _x: number,
  _z: number
): number {
  return 0.0;
}

interface ShellBlueprint {
  dimensions: { width: number; height: number; depth: number };
  anchors: Record<SpatialAnchorName, { pos: [number, number, number]; rotY: number }>;
  defaultProps: PropKind[];
  fov: number;
  fovEnd: number;
}

const SHELL_BLUEPRINTS: Record<ModularShellArchetype, ShellBlueprint> = {
  corridor: {
    dimensions: { width: 6.8, height: 4.6, depth: 26.0 },
    anchors: {
      hero_start: { pos: [-0.45, 0, -4.4], rotY: 0.05 },
      hero_end: { pos: [-0.2, 0, -0.6], rotY: 0.05 },
      secondary_mark: { pos: [1.35, 0, -5.2], rotY: -0.25 },
      focal_prop: { pos: [-2.15, 0, -3.2], rotY: 0.45 },
      accent_prop: { pos: [2.1, 0, -7.8], rotY: -0.35 },
      flank_left: { pos: [-2.35, 0, -6.2], rotY: 0.2 },
      flank_right: { pos: [2.35, 0, -2.4], rotY: -0.2 },
      camera_start: { pos: [0.35, 1.72, 4.9], rotY: 0 },
      camera_end: { pos: [0.1, 1.62, 2.3], rotY: 0 },
      camera_target: { pos: [-0.2, 1.48, -2.8], rotY: 0 },
    },
    defaultProps: ['crates', 'arch_gate'],
    fov: 46,
    fovEnd: 38,
  },
  room: {
    dimensions: { width: 12.4, height: 5.2, depth: 11.4 },
    anchors: {
      hero_start: { pos: [-1.4, 0, -0.8], rotY: 0.35 },
      hero_end: { pos: [-0.75, 0, -0.55], rotY: 0.25 },
      secondary_mark: { pos: [2.1, 0, -1.6], rotY: -0.45 },
      focal_prop: { pos: [1.45, 0, -2.45], rotY: -0.25 },
      accent_prop: { pos: [-3.6, 0, -3.4], rotY: 0.45 },
      flank_left: { pos: [-4.1, 0, -1.2], rotY: 0.5 },
      flank_right: { pos: [4.0, 0, -2.1], rotY: -0.5 },
      camera_start: { pos: [-3.4, 1.95, 5.2], rotY: 0 },
      camera_end: { pos: [-0.8, 1.75, 3.6], rotY: 0 },
      camera_target: { pos: [0.1, 1.45, -1.6], rotY: 0 },
    },
    defaultProps: ['dispatch_desk', 'crates'],
    fov: 43,
    fovEnd: 36,
  },
  street: {
    dimensions: { width: 14.0, height: 10.6, depth: 34.0 },
    anchors: {
      hero_start: { pos: [-1.6, 0, -2.2], rotY: 0.22 },
      hero_end: { pos: [-0.4, 0, 0.3], rotY: 0.12 },
      secondary_mark: { pos: [1.9, 0, -3.6], rotY: -0.3 },
      focal_prop: { pos: [-3.9, 0, -3.8], rotY: 0.15 },
      accent_prop: { pos: [3.6, 0, -1.4], rotY: -0.35 },
      flank_left: { pos: [-4.2, 0, 0.5], rotY: 0.2 },
      flank_right: { pos: [4.2, 0, -5.8], rotY: -0.2 },
      camera_start: { pos: [2.4, 2.15, 6.8], rotY: 0 },
      camera_end: { pos: [0.6, 1.82, 4.1], rotY: 0 },
      camera_target: { pos: [-0.4, 1.5, -1.8], rotY: 0 },
    },
    defaultProps: ['streetlamp', 'crates'],
    fov: 45,
    fovEnd: 37,
  },
  outdoor_ground: {
    dimensions: { width: 24.0, height: 12.0, depth: 36.0 },
    anchors: {
      hero_start: { pos: [-1.8, 0, -1.0], rotY: 0.35 },
      hero_end: { pos: [0.1, 0, -0.4], rotY: 0.2 },
      secondary_mark: { pos: [2.4, 0, -1.8], rotY: -0.45 },
      focal_prop: { pos: [2.9, 0, -3.2], rotY: -0.2 },
      accent_prop: { pos: [-3.4, 0, -2.8], rotY: 0.3 },
      flank_left: { pos: [-4.8, 0, -1.2], rotY: 0.4 },
      flank_right: { pos: [4.8, 0, -1.6], rotY: -0.4 },
      camera_start: { pos: [-4.8, 2.35, 7.6], rotY: 0 },
      camera_end: { pos: [-1.2, 1.9, 4.7], rotY: 0 },
      camera_target: { pos: [0.2, 1.55, -1.4], rotY: 0 },
    },
    defaultProps: ['obelisk', 'brazier'],
    fov: 46,
    fovEnd: 38,
  },
};

// ============================================================================
// 4. DETERMINISTIC TEXT PARSER & SPEC EXTRACTORS
// ============================================================================

/** Parses a plain multi-line script into structured beat inputs deterministically. */
export function parseRawScriptToBeats(rawScript: string): RawScriptBeatInput[] {
  const lines = rawScript
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length === 0) {
    return [
      {
        title: '01. Establish',
        text: 'Night rain falls on the quiet street as the investigator approaches.',
        durationSec: 2.5,
      },
    ];
  }

  return lines.map((line, idx) => {
    const colonIdx = line.indexOf(':');
    const hasPrefix = colonIdx > 0 && colonIdx <= 26;
    const title = hasPrefix
      ? line.slice(0, colonIdx).trim()
      : `${String(idx + 1).padStart(2, '0')}. Beat ${idx + 1}`;
    const text = hasPrefix ? line.slice(colonIdx + 1).trim() : line;
    return {
      id: `assembled-beat-${idx + 1}`,
      title,
      text: text || line,
      durationSec: 2.5,
    };
  });
}

function classifyArchetype(text: string, hint?: ModularShellArchetype): ModularShellArchetype {
  if (hint) return hint;
  const lower = text.toLowerCase();
  if (/(corridor|hallway|tunnel|vault|passage|subway|bunker|aisle|doorway)/.test(lower)) {
    return 'corridor';
  }
  if (/(room|office|desk|boardroom|library|lab|study|interrogation|chamber|studio|inside|indoor)/.test(lower)) {
    return 'room';
  }
  if (/(street|alley|city|avenue|road|rain|canal|quay|bridge|tram|midnight|downtown|chase)/.test(lower)) {
    return 'street';
  }
  return 'outdoor_ground';
}

function classifyActorArchetype(text: string): {
  archetype: CharacterArchetype3D;
  motion: ActorMotionMode;
  prop: ActorPlacement['prop'];
} {
  const lower = text.toLowerCase();
  let archetype: CharacterArchetype3D = 'investigator';
  let prop: ActorPlacement['prop'] = 'lantern';
  if (/(finance|market|chart|explain|data|present|host|ceo|index|speaker)/.test(lower)) {
    archetype = 'presenter';
    prop = 'none';
  } else if (/(ancient|temple|scroll|ruin|empire|scholar|oracle|historian|myth)/.test(lower)) {
    archetype = 'scholar';
    prop = 'scroll';
  } else if (/(run|sprint|chase|escape|courier|deliver|briefcase|package|rush)/.test(lower)) {
    archetype = 'courier';
    prop = 'briefcase';
  } else if (/(rain|storm|umbrella)/.test(lower)) {
    archetype = 'investigator';
    prop = 'umbrella';
  }

  let motion: ActorMotionMode = 'walk';
  if (/(sprint|run|chase|escape|flee|rush)/.test(lower)) motion = 'sprint';
  else if (/(reveal|raise|lift|hold|inspect|discover|glow)/.test(lower)) motion = 'raise_prop';
  else if (/(explain|speak|gesture|argue|present|point)/.test(lower)) motion = 'gesture';
  else if (/(turn|watch|wait|look|shadow|freeze)/.test(lower)) motion = 'turn_watch';

  return { archetype, motion, prop };
}

function splitCaptionChunks(text: string): { caption: string[]; highlightWords: string[] } {
  const cleaned = text.replace(/[^\w\s'.!?-]/g, ' ').trim();
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length === 0) {
    return { caption: ['SCENE READY.'], highlightWords: ['READY.'] };
  }

  // Produce 2 concise 2-4 word punchy chunks per beat
  const chunk1 = clampCaptionWords(words.slice(0, 4).join(' '), 4);
  const rest = words.slice(4, 8);
  const caption = rest.length >= 2 ? [chunk1, clampCaptionWords(rest.join(' '), 4)] : [chunk1];
  const highlightCandidate =
    words.find((w) => w.length >= 5) ?? words[words.length - 1] ?? 'NOW';
  return {
    caption: caption.map((c) => c.toUpperCase()),
    highlightWords: [highlightCandidate.toUpperCase()],
  };
}

/** Checks if a prop sits on the camera -> target ray; if so, relocates to a guaranteed clear flank anchor. */
function ensureClearSightlineAnchor(
  propPos: [number, number, number],
  camPos: [number, number, number],
  camTarget: [number, number, number],
  fallbackAnchor: NamedSpatialAnchor
): { pos: [number, number, number]; relocated: boolean } {
  const vx = camTarget[0] - camPos[0];
  const vz = camTarget[2] - camPos[2];
  const lenSq = vx * vx + vz * vz;
  if (lenSq < 1e-4) return { pos: propPos, relocated: false };
  const t = Math.max(
    0,
    Math.min(1, ((propPos[0] - camPos[0]) * vx + (propPos[2] - camPos[2]) * vz) / lenSq)
  );
  const cx = camPos[0] + t * vx;
  const cz = camPos[2] + t * vz;
  const dist = Math.hypot(propPos[0] - cx, propPos[2] - cz);

  if (t > 0.1 && t < 0.78 && dist < 0.85) {
    return { pos: [...fallbackAnchor.pos], relocated: true };
  }
  return { pos: propPos, relocated: false };
}

/** Resolves a prop or actor asset via Asset-First Lookup: local `.glb` -> `poly.pizza` -> composite rig. */
function resolvePropAssetFirst(
  propKind: PropKind,
  beatText: string
): { assetRef: ResolvedAssetRef; glbAssetUrl?: string } {
  const lower = beatText.toLowerCase();

  // 1. Check registered local .glb assets first
  const localGlbs = listRegisteredGlbAssets();
  const matchedGlb = localGlbs.find(
    (g) =>
      g.kind === 'prop' &&
      (g.assetId.toLowerCase().includes(propKind) ||
        lower.includes(g.assetId.toLowerCase()))
  );
  if (matchedGlb) {
    return {
      glbAssetUrl: matchedGlb.assetId,
      assetRef: {
        id: matchedGlb.assetId,
        source: 'local_glb',
        url: matchedGlb.url,
        label: matchedGlb.label,
      },
    };
  }

  // 2. Check curated poly.pizza catalog match
  const polyMatch =
    POLY_PIZZA_CATALOG.find(
      (entry) =>
        entry.propKind === propKind ||
        entry.keywords.some((kw) => lower.includes(kw))
    ) ?? POLY_PIZZA_CATALOG.find((e) => e.propKind === propKind);

  if (polyMatch) {
    return {
      assetRef: {
        id: polyMatch.slug,
        source: 'poly_pizza',
        polyPizzaSlug: polyMatch.slug,
        url: polyMatch.catalogUrl,
        label: `${polyMatch.label} (grounded composite fallback)`,
      },
    };
  }

  // 3. Deterministic composite articulated prop rig
  return {
    assetRef: {
      id: `composite_${propKind}`,
      source: 'composite_rig',
      label: `Composite 3D ${propKind}`,
    },
  };
}

/**
 * Stage 1–3: Extracts a structured `SceneSpec` for a single script beat using:
 * - Vault-first lookup (`listSceneAssets`)
 * - Local `.glb` & `poly.pizza` asset lookup
 * - Learned Fix Memory rule injection (`queryLearnedRules`)
 * - Modular shell anchor placement snapped strictly to `y = groundHeight(x, z)`
 */
export function extractSceneSpecFromBeat(
  input: RawScriptBeatInput,
  beatIndex: number,
  totalBeats: number,
  startSec: number,
  defaultChannelId: ChannelId,
  defaultStyleMode?: StyleMode
): {
  spec: SceneSpec;
  matchedVaultScene: SceneAssetManifest | null;
  appliedRules: LearnedFixRule[];
  logs: Array<{ beatId: string; item: string; source: AssetResolutionSource; detail: string }>;
} {
  const beatId = input.id ?? `assembled-beat-${beatIndex + 1}`;
  const title = input.title ?? `${String(beatIndex + 1).padStart(2, '0')}. Scene ${beatIndex + 1}`;
  const duration = Math.max(1.2, input.durationSec ?? 2.5);
  const endSec = Number((startSec + duration).toFixed(2));
  const lower = input.text.toLowerCase();
  const logs: Array<{ beatId: string; item: string; source: AssetResolutionSource; detail: string }> = [];

  const archetype = classifyArchetype(input.text, input.archetypeHint);
  const blueprint = SHELL_BLUEPRINTS[archetype];
  const isCulinaryBeat =
    input.channelId === 'moroccan-kitchen-stopmo' ||
    defaultChannelId === 'moroccan-kitchen-stopmo' ||
    input.styleMode === 'moroccan-kitchen-stopmo' ||
    defaultStyleMode === 'moroccan-kitchen-stopmo' ||
    CULINARY_SCRIPT_REGEX.test(lower);
  const channelId: ChannelId =
    input.channelId ?? (isCulinaryBeat ? 'moroccan-kitchen-stopmo' : defaultChannelId);
  const channel = CHANNEL_PRESETS[channelId];
  const styleMode: StyleMode =
    input.styleMode ??
    (isCulinaryBeat ? 'moroccan-kitchen-stopmo' : defaultStyleMode ?? channel.styleMode);

  // -- CULINARY / MOROCCAN KITCHEN STOP-MOTION FAST PATH --
  if (isCulinaryBeat && styleMode === 'moroccan-kitchen-stopmo') {
    const camPreset = selectCulinaryCameraPreset(lower, beatIndex);
    const culinaryProps = resolveCulinaryPropsForBeat(lower);
    const camStartPos: [number, number, number] = [
      camPreset.position[0],
      camPreset.position[1],
      camPreset.position[2],
    ];
    const camEndPos: [number, number, number] = [
      Number((camPreset.position[0] + camPreset.driftPos[0]).toFixed(4)),
      Number((camPreset.position[1] + camPreset.driftPos[1]).toFixed(4)),
      Number((camPreset.position[2] + camPreset.driftPos[2]).toFixed(4)),
    ];
    const camTarget: [number, number, number] = [
      camPreset.target[0],
      camPreset.target[1],
      camPreset.target[2],
    ];

    const anchors = {} as Record<SpatialAnchorName, NamedSpatialAnchor>;
    (Object.keys(blueprint.anchors) as SpatialAnchorName[]).forEach((name) => {
      anchors[name] = {
        name,
        pos:
          name === 'camera_start'
            ? [...camStartPos]
            : name === 'camera_end'
            ? [...camEndPos]
            : name === 'camera_target'
            ? [...camTarget]
            : [0, 0, 0],
        rotY: 0,
        clearSightline: true,
      };
    });

    const props: SceneSpec['props'] = culinaryProps.map((p, idx) => {
      logs.push({
        beatId,
        item: p.kind,
        source: 'composite_rig',
        detail: `Moroccan Cookware/Food Prop Engine "${p.kind}" grounded at y=${p.pos[1].toFixed(3)}`,
      });
      return {
        id: `${beatId}-culinary-${idx + 1}`,
        kind: p.kind,
        pos: p.pos,
        rotY: p.rotY,
        scale: p.scale,
        anchorName: idx === 0 ? 'focal_prop' : 'accent_prop',
        assetRef: {
          id: `moroccan_prop_${p.kind}`,
          source: 'composite_rig',
          label: `Moroccan Prop Engine (${p.kind})`,
        },
      };
    });

    const { caption, highlightWords } = splitCaptionChunks(input.text);
    const intent = resolveBeatCreativeIntent(beatIndex, totalBeats);
    const spec: SceneSpec = {
      beatId,
      title,
      shotLabel: camPreset.label,
      startSec: Number(startSec.toFixed(2)),
      endSec,
      archetype: 'room',
      resolvedEnvironment: 'studio_plaza',
      dimensions: { width: 1.8, height: 1.4, depth: 1.6 },
      anchors,
      props,
      actors: [],
      cameraStart: { pos: camStartPos, target: camTarget },
      cameraEnd: { pos: camEndPos, target: [...camTarget] },
      fov: Math.min(45, camPreset.fovDeg),
      fovEnd: Math.min(45, camPreset.fovDeg),
      easing: 'easeInOutCubic',
      channelId: 'moroccan-kitchen-stopmo',
      styleMode: 'moroccan-kitchen-stopmo',
      lighting: getChannelDefaultLighting(channel),
      weather: {
        ...getChannelDefaultWeather(channel),
        particleType: 'none',
        particleIntensity: 0,
        fogDensity: 0,
        windSpeed: 0,
        windAngleDeg: 0,
        atmosphereMood: 'clear',
      },
      vfx: {
        shakeIntensity: 0,
        whipPanBlur: 0,
        filmGrain: false,
        grainAmount: 0,
        halftonePrint: false,
        vignette: false,
        beatBurst: 'none',
        burstIntensity: 0,
      },
      caption,
      highlightWords,
      creativeIntent: intent.text,
      intentCategory: intent.category,
      reusedVaultSceneId: null,
      appliedLearnedRuleIds: [],
    };
    return { spec, matchedVaultScene: null, appliedRules: [], logs };
  }

  // -- STEP 2A: VAULT-FIRST LOOKUP --
  const vaultCandidates = listSceneAssets();
  const matchedVaultScene =
    vaultCandidates.find((v) => {
      if (v.environment === archetype) return true;
      const tagHit = v.tags.some((t) => lower.includes(t.toLowerCase()));
      if (tagHit && (v.styleMode === styleMode || v.channelId === channelId)) return true;
      if (archetype === 'street' && v.environment === 'european_quay' && /(canal|quay|brussels|europe|tram)/.test(lower)) {
        return true;
      }
      if (archetype === 'outdoor_ground' && v.environment === 'desert_ruins' && /(desert|temple|bronze|sand|ruin|ancient)/.test(lower)) {
        return true;
      }
      return false;
    }) ?? null;

  const resolvedEnvironment: EnvironmentArchetype = matchedVaultScene
    ? matchedVaultScene.environment
    : archetype;

  if (matchedVaultScene) {
    logs.push({
      beatId,
      item: matchedVaultScene.sceneId,
      source: 'scene_vault',
      detail: `Reused verified Vault set "${matchedVaultScene.name}" (${matchedVaultScene.environment})`,
    });
  }

  // -- STEP 2B: LEARNED FIX MEMORY LOOKUP --
  const appliedRules = queryLearnedRules({
    styleMode,
    sceneType: resolvedEnvironment,
    verifiedOnly: true,
  });

  // Build named spatial anchors strictly snapped to y = groundHeight(x, z)
  const anchors = {} as Record<SpatialAnchorName, NamedSpatialAnchor>;
  (Object.keys(blueprint.anchors) as SpatialAnchorName[]).forEach((name) => {
    const raw = blueprint.anchors[name];
    const isCameraAnchor =
      name === 'camera_start' || name === 'camera_end' || name === 'camera_target';
    const snappedY = isCameraAnchor
      ? Math.max(1.45, raw.pos[1]) // Learned rule: keep sightlines clear above foreground obstacles
      : groundHeight(resolvedEnvironment, raw.pos[0], raw.pos[2]);
    anchors[name] = {
      name,
      pos: [raw.pos[0], snappedY, raw.pos[2]],
      rotY: raw.rotY,
      clearSightline: true,
    };
  });

  // Camera path (reuse Vault camera if matched, else modular shell anchor path)
  const cameraStart: CameraPose = matchedVaultScene
    ? JSON.parse(JSON.stringify(matchedVaultScene.cameraStart))
    : { pos: [...anchors.camera_start.pos], target: [...anchors.camera_target.pos] };
  const cameraEnd: CameraPose = matchedVaultScene
    ? JSON.parse(JSON.stringify(matchedVaultScene.cameraEnd))
    : { pos: [...anchors.camera_end.pos], target: [...anchors.camera_target.pos] };

  // Enforce learned camera elevation clearance >= 1.45m
  cameraStart.pos[1] = Math.max(1.45, cameraStart.pos[1]);
  cameraEnd.pos[1] = Math.max(1.45, cameraEnd.pos[1]);

  // -- ACTORS PLACED AT GROUNDED SPATIAL ANCHORS --
  const actorDef = classifyActorArchetype(input.text);
  const localActorGlb = listRegisteredGlbAssets().find((g) => g.kind === 'actor');
  const actors: SceneSpec['actors'] = matchedVaultScene && matchedVaultScene.actors.length > 0
    ? matchedVaultScene.actors.map((a, idx) => ({
        ...a,
        startPos: [a.startPos[0], groundHeight(resolvedEnvironment, a.startPos[0], a.startPos[2]), a.startPos[2]],
        endPos: [a.endPos[0], groundHeight(resolvedEnvironment, a.endPos[0], a.endPos[2]), a.endPos[2]],
        motion: idx === 0 ? actorDef.motion : a.motion,
        anchorName: idx === 0 ? 'hero_start' : 'secondary_mark',
        assetRef: {
          id: matchedVaultScene.sceneId,
          source: 'scene_vault',
          label: `Vault Actor (${a.archetype})`,
        },
      }))
    : [
        {
          id: `${beatId}-hero`,
          archetype: actorDef.archetype,
          startPos: [...anchors.hero_start.pos],
          endPos: [...anchors.hero_end.pos],
          facingRad: anchors.hero_start.rotY,
          motion: actorDef.motion,
          prop: actorDef.prop,
          ...(localActorGlb ? { glbAssetUrl: localActorGlb.assetId } : {}),
          anchorName: 'hero_start',
          assetRef: localActorGlb
            ? {
                id: localActorGlb.assetId,
                source: 'local_glb',
                url: localActorGlb.url,
                label: localActorGlb.label,
              }
            : {
                id: `composite_${actorDef.archetype}`,
                source: 'composite_rig',
                label: `Articulated ${actorDef.archetype} Rig`,
              },
        },
      ];

  // -- PROPS PLACED AT GROUNDED ANCHORS WITH SIGHTLINE CLEARANCE --
  const props: SceneSpec['props'] = [];
  if (matchedVaultScene && matchedVaultScene.props.length > 0) {
    matchedVaultScene.props.forEach((p, idx) => {
      const snapped: [number, number, number] = [
        p.pos[0],
        groundHeight(resolvedEnvironment, p.pos[0], p.pos[2]),
        p.pos[2],
      ];
      const clear = ensureClearSightlineAnchor(
        snapped,
        cameraStart.pos,
        cameraStart.target,
        idx % 2 === 0 ? anchors.flank_left : anchors.flank_right
      );
      props.push({
        ...p,
        pos: clear.pos,
        anchorName: idx === 0 ? 'focal_prop' : 'accent_prop',
        assetRef: {
          id: matchedVaultScene.sceneId,
          source: 'scene_vault',
          label: `Vault Prop (${p.kind})`,
        },
      });
    });
  } else {
    // Keyword-matched prop first, then shell defaults
    const kwMatched = POLY_PIZZA_CATALOG.find((c) =>
      c.keywords.some((kw) => lower.includes(kw))
    );
    const chosenKinds: PropKind[] = kwMatched
      ? [kwMatched.propKind, blueprint.defaultProps.find((k) => k !== kwMatched.propKind) ?? 'crates']
      : blueprint.defaultProps;

    const propAnchors: SpatialAnchorName[] = ['focal_prop', 'accent_prop'];
    chosenKinds.slice(0, 2).forEach((kind, idx) => {
      const anchor = anchors[propAnchors[idx]];
      const clear = ensureClearSightlineAnchor(
        anchor.pos,
        cameraStart.pos,
        cameraStart.target,
        idx === 0 ? anchors.flank_left : anchors.flank_right
      );
      const resolved = resolvePropAssetFirst(kind, input.text);
      logs.push({
        beatId,
        item: kind,
        source: resolved.assetRef.source,
        detail: `${resolved.assetRef.label} at anchor "${anchor.name}" (y=${clear.pos[1].toFixed(2)})`,
      });
      props.push({
        id: `${beatId}-prop-${idx + 1}`,
        kind,
        pos: clear.pos,
        rotY: anchor.rotY,
        scale: 1,
        ...(resolved.glbAssetUrl ? { glbAssetUrl: resolved.glbAssetUrl } : {}),
        anchorName: anchor.name,
        assetRef: resolved.assetRef,
      });
    });
  }

  // Lighting, Weather, VFX (reused from Vault or derived deterministically from channel + text cues)
  const lighting: BeatLightingConfig = matchedVaultScene
    ? { ...matchedVaultScene.lighting }
    : getChannelDefaultLighting(channel);
  const weather: BeatWeatherConfig = matchedVaultScene
    ? { ...matchedVaultScene.weather }
    : getChannelDefaultWeather(channel);

  if (!matchedVaultScene) {
    if (/(rain|storm|wet|pour)/.test(lower)) {
      weather.particleType = 'rain';
      weather.particleIntensity = 0.55;
      weather.atmosphereMood = 'noir_storm';
    } else if (/(snow|winter|frost|cold)/.test(lower)) {
      weather.particleType = 'snow';
      weather.particleIntensity = 0.5;
      weather.atmosphereMood = 'mist';
    } else if (/(dust|desert|sand|ruin|amber)/.test(lower)) {
      weather.particleType = 'dust';
      weather.particleIntensity = 0.5;
      weather.atmosphereMood = 'amber_dust';
    }
  }

  const vfx: BeatVfxConfig = matchedVaultScene
    ? { ...matchedVaultScene.vfx }
    : {
        shakeIntensity: actorDef.motion === 'sprint' ? 0.35 : 0.14,
        whipPanBlur: actorDef.motion === 'sprint' ? 0.25 : 0.06,
        filmGrain: styleMode !== 'flat-lowpoly',
        grainAmount: styleMode === 'high-contrast-noir' ? 0.28 : 0.12,
        halftonePrint: styleMode === 'cel-comic',
        vignette: styleMode === 'high-contrast-noir' || archetype === 'corridor',
        beatBurst: beatIndex === 0 ? 'none' : beatIndex === totalBeats - 1 ? 'radial_pulse' : 'none',
        burstIntensity: 0.4,
      };

  const { caption, highlightWords } = splitCaptionChunks(input.text);
  const intent = resolveBeatCreativeIntent(
    beatIndex,
    totalBeats,
    matchedVaultScene
      ? `Reused verified Vault set "${matchedVaultScene.sceneId}" — ${resolveBeatCreativeIntent(beatIndex, totalBeats).text}`
      : undefined
  );

  const spec: SceneSpec = {
    beatId,
    title,
    shotLabel: `${archetype.replace('_', ' ')} · ${actorDef.motion}`,
    startSec: Number(startSec.toFixed(2)),
    endSec,
    archetype,
    resolvedEnvironment,
    dimensions: { ...blueprint.dimensions },
    anchors,
    props,
    actors,
    cameraStart,
    cameraEnd,
    fov: matchedVaultScene?.fov ?? blueprint.fov,
    fovEnd: matchedVaultScene?.fovEnd ?? blueprint.fovEnd,
    easing: beatIndex === totalBeats - 1 ? 'easeOutExpo' : 'easeInOutCubic',
    channelId,
    styleMode,
    lighting,
    weather,
    vfx,
    caption,
    highlightWords,
    creativeIntent: intent.text,
    intentCategory: matchedVaultScene ? 'reuse_evolution' : intent.category,
    reusedVaultSceneId: matchedVaultScene?.sceneId ?? null,
    appliedLearnedRuleIds: appliedRules.map((r) => r.ruleId),
  };

  return { spec, matchedVaultScene, appliedRules, logs };
}

/** Converts a verified `SceneSpec` into a runtime `UniversalBeat` for `StoryStage3D`. */
export function compileSceneSpecToBeat(spec: SceneSpec): UniversalBeat {
  return {
    id: spec.beatId,
    title: spec.title,
    shotLabel: spec.shotLabel,
    startSec: spec.startSec,
    endSec: spec.endSec,
    environment: spec.resolvedEnvironment,
    actors: spec.actors.map(({ anchorName: _a, assetRef: _r, ...placement }) => placement),
    props: spec.props.map(({ anchorName: _a, assetRef: _r, ...placement }) => placement),
    cameraStart: spec.cameraStart,
    cameraEnd: spec.cameraEnd,
    fov: spec.fov,
    fovEnd: spec.fovEnd,
    easing: spec.easing,
    shake: spec.vfx.shakeIntensity,
    caption: spec.caption,
    highlightWords: spec.highlightWords,
    setPieceProgress: [0.1, 0.9],
    creativeIntent: spec.creativeIntent,
    intentCategory: spec.intentCategory,
    ...(spec.reusedVaultSceneId ? { vaultSceneId: spec.reusedVaultSceneId } : {}),
    lighting: spec.lighting,
    weather: spec.weather,
    vfx: spec.vfx,
  };
}

/**
 * Full 4-Stage Deterministic Script-to-Scene Assembler:
 * 1. Extracts structured `SceneSpec` per beat
 * 2. Vault-first, `.glb`/`poly.pizza` asset-first, and `learned_memory` lookup
 * 3. Modular shell & grounded spatial anchor placement (`y = groundHeight(x, z)`) with clear sightlines
 * 4. Runs the 5-rule Logic Checker and Auto-Vaults newly verified scenes on pass
 */
export function assembleScriptToTimeline(
  scriptInput: string | RawScriptBeatInput[],
  options: AssembleScriptOptions = {}
): AssembleScriptResult {
  const rawBeats =
    typeof scriptInput === 'string' ? parseRawScriptToBeats(scriptInput) : scriptInput;
  const scriptLooksCulinary =
    options.channelId === 'moroccan-kitchen-stopmo' ||
    options.styleMode === 'moroccan-kitchen-stopmo' ||
    rawBeats.some((b) => CULINARY_SCRIPT_REGEX.test(b.text));
  const channelId: ChannelId =
    options.channelId ?? (scriptLooksCulinary ? 'moroccan-kitchen-stopmo' : 'cel_comic');
  const channel = CHANNEL_PRESETS[channelId];
  const styleMode: StyleMode =
    options.styleMode ?? (scriptLooksCulinary ? 'moroccan-kitchen-stopmo' : channel.styleMode);

  const specs: SceneSpec[] = [];
  const reusedVaultScenes = new Set<string>();
  const appliedRulesMap = new Map<string, LearnedFixRule>();
  const assetLookupLog: AssembleScriptResult['assetLookupLog'] = [];

  let cursorSec = 0;
  for (let i = 0; i < rawBeats.length; i++) {
    const { spec, matchedVaultScene, appliedRules, logs } = extractSceneSpecFromBeat(
      rawBeats[i],
      i,
      rawBeats.length,
      cursorSec,
      channelId,
      styleMode
    );
    cursorSec = spec.endSec;
    specs.push(spec);
    if (matchedVaultScene) reusedVaultScenes.add(matchedVaultScene.sceneId);
    for (const r of appliedRules) appliedRulesMap.set(r.ruleId, r);
    assetLookupLog.push(...logs);
  }

  const deterministicId = `assembled-${hashObjectDeterministic(
    { title: options.title ?? '', channelId, styleMode, count: specs.length, captions: specs.map((s) => s.caption) },
    'assemble'
  ).slice(0, 8)}`;

  const timeline: UniversalTimeline = {
    id: deterministicId,
    title: options.title?.trim() || (scriptLooksCulinary ? 'Moroccan Kitchen Recipe' : 'Assembled 3D Script'),
    subtitle:
      options.subtitle?.trim() ||
      `Compiled deterministically (${specs.length} grounded beat${specs.length === 1 ? '' : 's'})`,
    fps: options.fps ?? (scriptLooksCulinary ? 30 : 24),
    seed: scriptLooksCulinary ? 104729 : 202612,
    recommendedChannel: channelId,
    ...(scriptLooksCulinary ? { styleId: 'moroccan-kitchen-stopmo' } : {}),
    engineVersion: ENGINE_VERSION,
    schemaVersion: TIMELINE_SCHEMA_VERSION,
    timeline: specs.map(compileSceneSpecToBeat),
  };

  // Run Pre-Render Logic Checker before Auto-Vaulting
  const defaultOverride = {
    ...createDefaultOverrideFromChannel(channel),
    enabled: styleMode !== channel.styleMode,
    styleMode,
  };
  const logicReport = runLogicChecker({
    timeline,
    activeChannel: channel,
    styleOverride: defaultOverride,
    sceneOverrides: {
      lighting: { enabled: false, config: getChannelDefaultLighting(channel) },
      weather: { enabled: false, config: getChannelDefaultWeather(channel) },
      vfx: {
        enabled: false,
        config: {
          shakeIntensity: 0.15,
          whipPanBlur: 0.08,
          filmGrain: true,
          grainAmount: 0.12,
          halftonePrint: false,
          vignette: false,
          beatBurst: 'none',
          burstIntensity: 0.3,
        },
      },
    },
    agentApiMounted: true,
  });

  // Stage 4: Auto-Vault on Pass — register newly verified modular scenes into scene_vault
  const autoVaultedScenes: SceneAssetManifest[] = [];
  if ((options.autoVaultOnPass ?? true) && logicReport.passed) {
    const vaultedArchetypes = new Set<string>();
    for (const spec of specs) {
      if (spec.reusedVaultSceneId) continue;
      const dedupeKey = `${spec.archetype}_${spec.styleMode}`;
      if (vaultedArchetypes.has(dedupeKey)) continue;
      vaultedArchetypes.add(dedupeKey);

      const newSceneId = `${spec.archetype}_${spec.styleMode.replace(/[^a-z0-9]+/gi, '_')}`;
      const saved = saveSceneAsset(newSceneId, {
        name: `Verified ${spec.archetype.replace('_', ' ')} (${spec.styleMode})`,
        description: `Auto-vaulted grounded modular ${spec.archetype} shell assembled from "${timeline.title}".`,
        channelId: spec.channelId,
        styleMode: spec.styleMode,
        environment: spec.resolvedEnvironment,
        tags: [spec.archetype, spec.styleMode, 'auto-vaulted', 'grounded'],
        actors: spec.actors.map(({ anchorName: _a, assetRef: _r, ...p }) => p),
        props: spec.props.map(({ anchorName: _a, assetRef: _r, ...p }) => p),
        cameraStart: spec.cameraStart,
        cameraEnd: spec.cameraEnd,
        fov: spec.fov,
        fovEnd: spec.fovEnd,
        lighting: spec.lighting,
        weather: spec.weather,
        vfx: spec.vfx,
        creativeIntent: spec.creativeIntent,
        verified: true,
      });
      autoVaultedScenes.push(saved);
    }
  }

  return {
    timeline,
    specs,
    logicReport,
    reusedVaultScenes: Array.from(reusedVaultScenes),
    autoVaultedScenes,
    appliedLearnedRules: Array.from(appliedRulesMap.values()),
    assetLookupLog,
  };
}
