import type {
  CameraPose,
  PropKind,
  PropPlacement,
  RecipeBeatOverlay,
  RecipeHeatLevel,
  RecipeIngredientPill,
  UniversalBeat,
  UniversalTimeline,
} from '../types/story3d';
import { ENGINE_VERSION, TIMELINE_SCHEMA_VERSION } from '../types/story3d';
import { hashObjectDeterministic } from '../ink_engine/prng';
import { CHANNEL_PRESETS } from '../scene3d/channelPresets';
import { getChannelDefaultWeather } from '../scene3d/sceneConfigResolvers';
import { clampCaptionWords } from '../data/scriptLibrary';
import {
  MOROCCAN_CAMERA_PRESETS,
  type MoroccanCameraPresetId,
} from '../styles/moroccan-kitchen-stopmo/timeline';
import {
  clampXZToTagineDropRadius,
  PREP_SLOT_GRID,
  resolveIngredientTintHex,
  resolveSpiceTintHex,
  TAGINE_BROTH_FLOOR_OFFSET_Y,
  TAGINE_INNER_FLOOR_LOCAL_Y,
} from '../styles/moroccan-kitchen-stopmo/propEngine';
import { COOKTOP_DIFFUSER_TOP_Y } from '../styles/moroccan-kitchen-stopmo/cooktopBurner';
import {
  findSavedPropByKeyword,
  findSavedPropsInText,
  getDefaultMaterialParamsForPropKind,
  normalizePropKeyword,
  recordSavedPropReuse,
  upsertSavedProp,
  type SavedMoroccanPropSpec,
} from '../styles/moroccan-kitchen-stopmo/savedPropLibrary';

/**
 * Deterministic Recipe-to-Scene Compiler (`compileRecipeToScene`).
 *
 * Converts plain-text recipe lines into a ready-to-play & ready-to-export 9:16
 * `UniversalTimeline` capped to a 45-second Short (2–4s shots), binding:
 *  - Cookware keywords ("tagine", "pan/skillet", "pot") -> LatheGeometry cookware props
 *  - Ingredient keywords ("onion", "tomato", "garlic", "kefta/meatball", "egg",
 *    "olive oil", "pasta", "spices", "cilantro/parsley") -> state-transitioning food props
 *    (whole -> diced -> simmering)
 *  - Smart Fallback Rule: unrecognized ingredients -> tactile beveled organic clay/food
 *    meshes tinted deterministically by keyword (never plain untextured BoxGeometry)
 *  - Auto-Camera, Auto-12fps Motion & Auto-SFX stage tags (`prep`, `oil_base`,
 *    `cook_simmer`, `garnish_serve`) plus clean beginner rule overlay on Plate/Garnish.
 */

export type RecipeStage = 'prep' | 'oil_base' | 'cook_simmer' | 'garnish_serve';
export type RecipeCookwareKind = 'tagine' | 'skillet_pan' | 'stock_pot';

export interface RecipeQuickFillPreset {
  readonly id: string;
  readonly label: string;
  readonly title: string;
  readonly recipeText: string;
}

export interface RecipeIngredientPropSpec {
  readonly key: string;
  readonly label: string;
  readonly prepPropKind: PropKind;
  readonly cookPropKind: PropKind;
  readonly garnishPropKind?: PropKind;
  readonly keywords: readonly string[];
  readonly description: string;
}

/**
 * Canonical ingredient props registry consumed by `compileRecipeToScene`.
 * Each entry maps recipe ingredient keywords to procedural 3D culinary props across
 * Prep, Oil/Base, Cook/Simmer, and Garnish/Serve beats.
 */
export const RECIPE_INGREDIENT_PROPS: readonly RecipeIngredientPropSpec[] = [
  {
    key: 'onion',
    label: 'Red Onion',
    prepPropKind: 'whole_onion',
    cookPropKind: 'diced_onion',
    keywords: ['onion', 'onions'],
    description: 'Whole red onion bulb that snaps into diced ivory cubes on Prep/Sear beats',
  },
  {
    key: 'tomato',
    label: 'Ripe Tomatoes',
    prepPropKind: 'whole_tomato',
    cookPropKind: 'diced_tomato',
    keywords: ['tomato', 'tomatoes'],
    description: 'Glossy red tomatoes with green calyx stars that transition to diced cubes',
  },
  {
    key: 'garlic',
    label: 'Garlic Cloves',
    prepPropKind: 'whole_garlic',
    cookPropKind: 'diced_garlic',
    keywords: ['garlic'],
    description: 'Whole ivory garlic cloves that transition into minced aromatic pieces',
  },
  {
    key: 'kefta',
    label: 'Spiced Kefta',
    prepPropKind: 'kefta_meatballs',
    cookPropKind: 'kefta_meatballs',
    keywords: ['kefta', 'meatball', 'meatballs', 'beef', 'lamb'],
    description: 'Hand-rolled spiced meatballs arranged in a prep grid or simmering ring',
  },
  {
    key: 'egg',
    label: 'Glossy Eggs',
    prepPropKind: 'glossy_eggs',
    cookPropKind: 'glossy_eggs',
    keywords: ['egg', 'eggs', 'poach'],
    description: 'Clearcoat poached eggs nestled in simmering broth pockets',
  },
  {
    key: 'olive_oil',
    label: 'Olive Oil',
    prepPropKind: 'olive_oil_pour',
    cookPropKind: 'olive_oil_pour',
    keywords: ['olive oil', 'oil', 'drizzle', 'pour'],
    description: 'Golden olive oil ribbon pour with clearcoat sheen',
  },
  {
    key: 'pasta',
    label: 'Pasta Nest',
    prepPropKind: 'pasta_nest',
    cookPropKind: 'pasta_nest',
    keywords: ['pasta', 'spaghetti', 'linguine', 'penne', 'tagliatelle', 'noodle', 'noodles'],
    description: 'Swirled golden pasta nest coiled into cookware',
  },
  {
    key: 'ceramic_spice_bowl',
    label: 'Ceramic Spice Bowl',
    prepPropKind: 'ceramic_spice_bowl',
    cookPropKind: 'ceramic_spice_bowl',
    garnishPropKind: 'spice_garnish',
    keywords: [
      'spice',
      'spices',
      'cumin',
      'paprika',
      'turmeric',
      'saffron',
      'cinnamon',
      'coriander',
      'cayenne',
      'sumac',
      'curry',
      'ras el hanout',
      'ginger',
      'harissa',
      'chili',
      'pepper',
      'salt',
      'seasoning',
    ],
    description:
      'Procedural hand-thrown glazed ceramic spice bowl with textured conical spice mound and loose granules',
  },
  {
    key: 'herbs',
    label: 'Fresh Herbs',
    prepPropKind: 'organic_food_fallback',
    cookPropKind: 'spice_garnish',
    garnishPropKind: 'spice_garnish',
    keywords: ['cilantro', 'parsley', 'herb', 'herbs', 'basil'],
    description: 'Fresh chopped cilantro/parsley garnish scattered over finished cookware',
  },
];

export const RECIPE_QUICK_FILL_PRESETS: readonly RecipeQuickFillPreset[] = [
  {
    id: 'kefta_egg_tagine',
    label: 'Kefta & Egg Tagine',
    title: 'Kefta & Egg Tagine',
    recipeText: [
      'Pop the terracotta tagine lid open over the cast-iron burner and heat diffuser as warm clay steam rises.',
      'Prep 1 red onion and 2 ripe tomatoes on the cedar board, then dice into crisp cubes.',
      'Roll 300g spiced beef kefta meatballs with cumin into a neat prep grid on the board.',
      'Pour golden olive oil into the warm terracotta tagine over high heat and sear the diced onion and garlic.',
      'Nestle kefta meatballs into the rich tomato broth and cover with the lid to simmer 8 min.',
      'Crack 2 glossy eggs into pockets and keep simmering gently under the lid for 3 min.',
      'Pop the terracotta lid open and scatter fresh cilantro over the steaming tagine.',
      'Rule: Low heat + lid on = never dry.',
    ].join('\n'),
  },
  {
    id: 'garlic_butter_pasta',
    label: 'Garlic Butter Pasta',
    title: 'Garlic Butter Pasta',
    recipeText: [
      'Set the cast-iron skillet on the cooktop burner for a silky weeknight pasta.',
      'Smash 4 garlic cloves on the cedar board and prep 200g golden pasta nest.',
      'Slice 1 fresh zucchini into medallions and cube 2 tbsp butter beside the skillet.',
      'Drizzle olive oil and butter into the skillet pan and sizzle minced garlic until fragrant.',
      'Toss golden pasta into the skillet with broth and cover to simmer silky for 4 min.',
      'Swirl parmesan cheese and butter through the simmering pasta ribbons for 2 min.',
      'Plate hot from the skillet and garnish with fresh chopped parsley and cracked pepper.',
      'Rule: Save pasta water for glossy garlic butter.',
    ].join('\n'),
  },
];

export interface CompiledRecipeBeatSummary {
  readonly id: string;
  readonly index: number;
  readonly stage: RecipeStage;
  readonly startSec: number;
  readonly endSec: number;
  readonly durationSec: number;
  readonly cameraPreset: MoroccanCameraPresetId;
  readonly fovDeg: number;
  readonly cookware: PropKind;
  readonly ingredients: readonly string[];
  readonly fallbackIngredients: readonly string[];
  readonly sfxCues: readonly string[];
  readonly overlayKind: RecipeBeatOverlay['kind'];
  readonly overlayLabel: string;
  readonly rawLine: string;
}

export interface CompiledRecipeSummary {
  readonly title: string;
  readonly cookware: RecipeCookwareKind;
  readonly totalDurationSec: number;
  readonly beatCount: number;
  readonly beginnerRule: string;
  readonly detectedIngredients: readonly string[];
  readonly fallbackIngredients: readonly string[];
  readonly reusedSavedProps: readonly string[];
  readonly newlySavedProps: readonly string[];
  readonly beats: readonly CompiledRecipeBeatSummary[];
}

export interface CompileRecipeOptions {
  readonly title?: string;
  readonly seed?: number;
  readonly maxDurationSec?: number;
  readonly fps?: number;
  /** When true, persists newly generated procedural props to `moroccan_saved_props_v1` and increments reuse counts. */
  readonly persistGeneratedProps?: boolean;
}

export interface CompileRecipeResult {
  readonly timeline: UniversalTimeline;
  readonly summary: CompiledRecipeSummary;
}

const KNOWN_INGREDIENT_STOPWORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'in', 'on', 'to', 'of', 'for', 'with', 'into', 'over', 'from',
  'by', 'at', 'as', 'up', 'out', 'off', 'then', 'until', 'while', 'beside', 'under', 'through',
  'warm', 'hot', 'cold', 'fresh', 'ripe', 'crisp', 'neat', 'rich', 'golden', 'glossy', 'silky',
  'fine', 'gently', 'softly', 'steaming', 'fragrant', 'two', 'three', 'four', 'one', 'splash',
  'pinch', 'handful', 'some', 'more', 'all', 'its', 'keep', 'make', 'let', 'cook', 'prep',
  'chop', 'dice', 'diced', 'mince', 'minced', 'slice', 'sliced', 'smash', 'roll', 'pour',
  'drizzle', 'sizzle', 'sear', 'saute', 'simmer', 'simmering', 'boil', 'cover', 'covered',
  'crack', 'drop', 'nestle', 'toss', 'swirl', 'stir', 'mix', 'scatter', 'garnish', 'plate',
  'serve', 'pop', 'open', 'close', 'heat', 'low', 'medium', 'high', 'lid', 'rim', 'base',
  'board', 'cedar', 'cutting', 'counter', 'terracotta', 'cast', 'iron', 'copper', 'ceramic',
  'tagine', 'pan', 'skillet', 'pot', 'saucepan', 'dutch', 'oven', 'bowl', 'dish', 'plate',
  'grid', 'pockets', 'cubes', 'cloves', 'bulb', 'nest', 'ribbons', 'medallions', 'water',
  'broth', 'sauce', 'stock', 'juice', 'rule', 'tip', 'step', 'beat', 'never', 'dry', 'save',
  'onion', 'onions', 'red', 'white', 'tomato', 'tomatoes', 'garlic', 'kefta', 'meatball',
  'meatballs', 'beef', 'lamb', 'egg', 'eggs', 'olive', 'oil', 'pasta', 'spaghetti', 'linguine',
  'penne', 'tagliatelle', 'noodle', 'noodles', 'spice', 'spices', 'paprika', 'cumin', 'saffron',
  'turmeric', 'cinnamon', 'coriander', 'cayenne', 'sumac', 'curry', 'hanout', 'ginger', 'harissa',
  'pepper', 'chili', 'salt', 'seasoning', 'cilantro', 'parsley', 'herb', 'herbs', 'cracked',
  'chopped', 'spiced', 'whole', 'ivory', 'meat', 'pockets', 'strands', 'every', 'strand', 'heat',
]);

const KNOWN_FALLBACK_FOOD_NOUNS = [
  'butter', 'parmesan', 'cheese', 'zucchini', 'courgette', 'mushroom', 'mushrooms',
  'spinach', 'basil', 'lemon', 'lime', 'chickpea', 'chickpeas', 'shrimp', 'prawn',
  'prawns', 'salmon', 'chicken', 'tofu', 'eggplant', 'aubergine', 'carrot', 'carrots',
  'potato', 'potatoes', 'avocado', 'broccoli', 'cauliflower', 'corn', 'peas',
  'apricot', 'apricots', 'almond', 'almonds', 'walnut', 'walnuts',
  'olives', 'feta', 'ricotta', 'cream', 'yogurt', 'couscous', 'rice', 'lentils',
  'truffle', 'artichoke', 'pistachio', 'chorizo', 'bacon', 'sausage', 'squash', 'pumpkin',
  'honey', 'mint', 'jalapeno', 'scallion', 'shallot', 'cabbage', 'radish', 'fig', 'dates',
];

function detectCookwareFromText(fullText: string): RecipeCookwareKind {
  // Query Saved Prop Library + 50-Prop Catalog aliases FIRST (e.g. "pan" -> skillet, "marmite" -> pot, "tajine" -> tagine)
  const matched = findSavedPropsInText(fullText);
  const cookwareMatch = matched.find(
    (m) => m.archetype === 'tagine' || m.archetype === 'skillet' || m.archetype === 'pot'
  );
  if (cookwareMatch) {
    if (cookwareMatch.archetype === 'skillet') return 'skillet_pan';
    if (cookwareMatch.archetype === 'pot') return 'stock_pot';
    if (cookwareMatch.archetype === 'tagine') return 'tagine';
  }

  const lower = fullText.toLowerCase();
  if (/(skillet|frying pan|\bpan\b|sauté pan|saute pan)/.test(lower) && !/tagine/.test(lower)) {
    return 'skillet_pan';
  }
  if (/(stock pot|dutch oven|saucepan|\bpot\b)/.test(lower) && !/tagine/.test(lower)) {
    return 'stock_pot';
  }
  return 'tagine';
}

function classifyRecipeStage(
  lineLower: string,
  index: number,
  totalLines: number
): RecipeStage {
  // Opening hook line ("Pop the tagine lid open...", "Warm the skillet...") stays prep/hero, never garnish_serve
  if (
    index > 0 &&
    /(plate|serve|garnish|scatter|cilantro|parsley|finish|pop.*lid.*open|lid opens|ready)/.test(lineLower)
  ) {
    return 'garnish_serve';
  }
  if (/(simmer|cover|lid on|cutaway|poach|crack.*egg|broth|boil|bubble|braise|stew|toss.*pasta|swirl)/.test(lineLower)) {
    return 'cook_simmer';
  }
  if (/(oil|drizzle|pour|sizzle|sear|saute|sauté|butter.*pan|butter.*skillet|warm.*pan|fragrant)/.test(lineLower)) {
    return 'oil_base';
  }
  if (/(prep|chop|dice|mince|slice|smash|roll|board|whole|grid|peel|cut)/.test(lineLower)) {
    return 'prep';
  }

  // Deterministic progression fallback across the 4 stages
  const ratio = totalLines <= 1 ? 0 : index / Math.max(1, totalLines - 1);
  if (ratio < 0.28) return 'prep';
  if (ratio < 0.52) return 'oil_base';
  if (ratio < 0.82) return 'cook_simmer';
  return 'garnish_serve';
}

/** Extracts any unrecognized ingredient keywords for the Smart Organic Clay Fallback rule. */
function extractFallbackIngredients(lineLower: string): string[] {
  const found: string[] = [];

  // 1. Direct culinary noun dictionary pass (high precision)
  for (const noun of KNOWN_FALLBACK_FOOD_NOUNS) {
    const re = new RegExp(`\\b${noun}\\b`, 'i');
    if (re.test(lineLower)) {
      const singular = noun.endsWith('s') && noun.length > 4 && !noun.endsWith('us') ? noun.slice(0, -1) : noun;
      if (!found.includes(singular)) found.push(singular);
    }
  }
  if (found.length > 0) return found.slice(0, 2);

  // 2. General noun fallback if NO known built-in ingredient matched the line
  const hasBuiltInIngredient =
    /(onion|tomato|garlic|kefta|meatball|beef|lamb|egg|oil|pasta|spaghetti|linguine|penne|tagliatelle|noodle|spice|paprika|cumin|saffron|turmeric|cinnamon|coriander|cayenne|sumac|curry|ras[\s-]el[\s-]hanout|ginger|harissa|pepper|chili|salt|seasoning|cilantro|parsley|herb)/.test(
      lineLower
    );
  if (!hasBuiltInIngredient) {
    const words = lineLower
      .replace(/[^a-z\s-]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 4 && !KNOWN_INGREDIENT_STOPWORDS.has(w));
    if (words.length > 0) {
      found.push(words[0]);
    }
  }
  return found.slice(0, 2);
}

const SPICE_KEYWORD_REGEX =
  /\b(spices?|paprika|cumin|saffron|turmeric|cinnamon|coriander|cayenne|sumac|curry|ras[\s-]el[\s-]hanout|ginger|harissa|chili|pepper|salt|seasoning)\b/i;

function resolveSpiceDetails(text: string): {
  name: string;
  defaultPillLabel: string;
  tintHex: string;
} {
  const lower = text.toLowerCase();
  if (/\bpaprika\b/.test(lower)) {
    return { name: 'paprika', defaultPillLabel: '1 tsp Paprika', tintHex: resolveSpiceTintHex('paprika') };
  }
  if (/\bharissa\b/.test(lower)) {
    return { name: 'harissa', defaultPillLabel: '1 tsp Harissa', tintHex: resolveSpiceTintHex('harissa') };
  }
  if (/\b(cayenne|chili)\b/.test(lower)) {
    return { name: 'chili', defaultPillLabel: '1 tsp Chili', tintHex: resolveSpiceTintHex('chili') };
  }
  if (/\bturmeric\b/.test(lower)) {
    return { name: 'turmeric', defaultPillLabel: '1 tsp Turmeric', tintHex: resolveSpiceTintHex('turmeric') };
  }
  if (/\bcurry\b/.test(lower)) {
    return { name: 'curry', defaultPillLabel: '1 tsp Curry', tintHex: resolveSpiceTintHex('curry') };
  }
  if (/\bsaffron\b/.test(lower)) {
    return { name: 'saffron', defaultPillLabel: 'Pinch Saffron', tintHex: resolveSpiceTintHex('saffron') };
  }
  if (/\bsumac\b/.test(lower)) {
    return { name: 'sumac', defaultPillLabel: '1 tsp Sumac', tintHex: resolveSpiceTintHex('sumac') };
  }
  if (/\bcinnamon\b/.test(lower)) {
    return { name: 'cinnamon', defaultPillLabel: '1 tsp Cinnamon', tintHex: resolveSpiceTintHex('cinnamon') };
  }
  if (/\bcoriander\b/.test(lower)) {
    return { name: 'coriander', defaultPillLabel: '1 tsp Coriander', tintHex: resolveSpiceTintHex('coriander') };
  }
  if (/ras[\s-]el[\s-]hanout/.test(lower)) {
    return { name: 'ras el hanout', defaultPillLabel: '1 tsp Ras El Hanout', tintHex: resolveSpiceTintHex('ras el hanout') };
  }
  if (/\bginger\b/.test(lower)) {
    return { name: 'ginger', defaultPillLabel: '1 tsp Ginger', tintHex: resolveSpiceTintHex('ginger') };
  }
  if (/\bpepper\b/.test(lower)) {
    return { name: 'pepper', defaultPillLabel: 'Cracked Pepper', tintHex: resolveSpiceTintHex('pepper') };
  }
  if (/\bsalt\b/.test(lower)) {
    return { name: 'sea salt', defaultPillLabel: 'Pinch Salt', tintHex: resolveSpiceTintHex('salt') };
  }
  return { name: 'cumin', defaultPillLabel: '1 tsp Cumin', tintHex: resolveSpiceTintHex('cumin') };
}

interface IngredientMemory {
  onion: boolean;
  tomato: boolean;
  garlic: boolean;
  kefta: boolean;
  egg: boolean;
  pasta: boolean;
  spices: boolean;
  spiceLabel: string;
  spiceTintHex: string;
  herbs: boolean;
  libraryProps: SavedMoroccanPropSpec[];
  fallbacks: string[];
}

function resolveStageCamera(stage: RecipeStage): {
  presetId: MoroccanCameraPresetId;
  fov: number;
  start: CameraPose;
  end: CameraPose;
} {
  const presetId: MoroccanCameraPresetId =
    stage === 'prep'
      ? 'overhead_board'
      : stage === 'oil_base'
      ? 'low_sizzle'
      : stage === 'cook_simmer'
      ? 'lid_cutaway'
      : 'hero_counter';

  const cfg = MOROCCAN_CAMERA_PRESETS[presetId];
  // Smooth continuous micro-drift (never jittered, vFOV strictly <= 45 deg)
  const driftX = stage === 'prep' ? 0.018 : stage === 'oil_base' ? -0.025 : 0.022;
  const driftZ = stage === 'garnish_serve' ? -0.03 : -0.018;
  return {
    presetId,
    fov: Math.min(45, cfg.fovDeg),
    start: { pos: [...cfg.position], target: [...cfg.target] },
    end: {
      pos: [
        Number((cfg.position[0] + driftX).toFixed(4)),
        cfg.position[1],
        Number((cfg.position[2] + driftZ).toFixed(4)),
      ],
      target: [...cfg.target],
    },
  };
}

function stageSfxLabels(stage: RecipeStage): string[] {
  switch (stage) {
    case 'prep':
      return ['wood_pop (12fps)'];
    case 'oil_base':
      return ['oil_glug', 'sizzle_bed'];
    case 'cook_simmer':
      return ['clay_clink', 'bubble_pop', 'sizzle_bed (-8dB duck)'];
    case 'garnish_serve':
      return ['clay_clink', 'herb_chime'];
  }
}

function inferBeginnerRule(
  extractedRule: string | null,
  cookware: RecipeCookwareKind,
  fullLower: string
): string {
  if (extractedRule) return extractedRule;
  if (/(pasta|spaghetti|linguine|penne|tagliatelle|noodle)/.test(fullLower)) {
    return 'Save pasta water for glossy garlic butter.';
  }
  if (cookware === 'tagine') {
    return 'Low heat + lid on = never dry.';
  }
  if (cookware === 'skillet_pan') {
    return 'Medium heat + gentle sizzle = golden sear.';
  }
  return 'Gentle simmer + covered lid = deep flavor.';
}

function buildCaptionFromLine(rawLine: string, stage: RecipeStage): string[] {
  const cleaned = rawLine
    .replace(/^(step\s*\d+|beat\s*\d+|\d+[\.\):\-])\s*/i, '')
    .replace(/[^\w\s&+'-]/g, ' ')
    .trim();
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length <= 4) {
    return [clampCaptionWords(words.join(' ') || stage.replace('_', ' '), 4)];
  }
  const chunk1 = clampCaptionWords(words.slice(0, 4).join(' '), 4);
  const chunk2 = clampCaptionWords(words.slice(4, 8).join(' '), 4);
  return chunk2 && chunk2 !== chunk1 ? [chunk1, chunk2] : [chunk1];
}

function pickHighlightWords(caption: string[]): string[] {
  const joined = caption.join(' ').split(/\s+/).filter((w) => w.length >= 4);
  const priority = joined.find((w) =>
    /^(tagine|skillet|pan|pot|kefta|pasta|garlic|onion|tomato|olive|oil|eggs?|butter|cilantro|parsley|simmer|sizzle|dice|pour|lid|golden|glossy)$/i.test(
      w
    )
  );
  return [(priority ?? joined[0] ?? 'TAGINE').toUpperCase()];
}

const INGREDIENT_PILL_SPECS: ReadonlyArray<{
  key: string;
  match: RegExp;
  qtyPattern: RegExp;
  defaultLabel: string;
  dotColor: string;
}> = [
  {
    key: 'onion',
    match: /\bonions?\b/i,
    qtyPattern: /(\d+(?:\.\d+)?\s*(?:g|kg|tbsp|tsp|cup|cups)?)\s+(?:red\s+|white\s+|yellow\s+)?onions?\b/i,
    defaultLabel: '1 Red Onion',
    dotColor: '#c85a7c',
  },
  {
    key: 'tomato',
    match: /\btomato(?:es)?\b/i,
    qtyPattern: /(\d+(?:\.\d+)?\s*(?:g|kg|can|cans)?)\s+(?:ripe\s+|fresh\s+)?tomato(?:es)?\b/i,
    defaultLabel: '2 Tomatoes',
    dotColor: '#d63826',
  },
  {
    key: 'kefta',
    match: /\b(kefta|meatballs?|beef|lamb)\b/i,
    qtyPattern: /(\d+(?:\.\d+)?\s*(?:g|kg|lb|oz)?)\s+(?:spiced\s+)?(?:beef\s+|lamb\s+)?(?:kefta|meatballs?)\b/i,
    defaultLabel: '300g Kefta',
    dotColor: '#8d5336',
  },
  {
    key: 'garlic',
    match: /\bgarlic\b/i,
    qtyPattern: /(\d+\s*(?:cloves?|bulbs?|tsp)?)\s+(?:minced\s+|whole\s+)?garlic(?:\s+cloves?)?\b/i,
    defaultLabel: '4 Garlic Cloves',
    dotColor: '#e8dfc9',
  },
  {
    key: 'pasta',
    match: /\b(pasta|spaghetti|linguine|penne|tagliatelle|noodles?)\b/i,
    qtyPattern: /(\d+(?:\.\d+)?\s*(?:g|oz|lb)?)\s+(?:golden\s+|fresh\s+)?(?:pasta|spaghetti|linguine|penne|tagliatelle|noodles?)\b/i,
    defaultLabel: '200g Pasta',
    dotColor: '#e4b85b',
  },
  {
    key: 'egg',
    match: /\beggs?\b/i,
    qtyPattern: /(\d+|two|three|four)\s+(?:glossy\s+|fresh\s+)?eggs?\b/i,
    defaultLabel: '2 Eggs',
    dotColor: '#f5a623',
  },
  {
    key: 'spices',
    match: SPICE_KEYWORD_REGEX,
    qtyPattern:
      /(\d+(?:\.\d+)?\s*(?:tsp|tbsp|pinch))\s+(?:cumin|paprika|saffron|turmeric|cinnamon|coriander|cayenne|sumac|curry|ginger|harissa|chili|pepper|salt|spices?|seasoning)\b/i,
    defaultLabel: '1 tsp Cumin',
    dotColor: '#b88a28',
  },
  {
    key: 'olive oil',
    match: /\b(olive oil|oil)\b/i,
    qtyPattern: /(\d+(?:\.\d+)?\s*(?:tbsp|tsp|ml))\s+(?:golden\s+)?(?:olive\s+)?oil\b/i,
    defaultLabel: '2 tbsp Olive Oil',
    dotColor: '#c7a436',
  },
  {
    key: 'cilantro/parsley',
    match: /\b(cilantro|parsley|herbs?|basil)\b/i,
    qtyPattern: /(\d+\s*(?:tbsp|handful|bunch))\s+(?:fresh\s+|chopped\s+)?(?:cilantro|parsley|herbs?)\b/i,
    defaultLabel: 'Fresh Herbs',
    dotColor: '#3f7d3a',
  },
];

function capitalizeFirst(text: string): string {
  return text.length > 0 ? text[0].toUpperCase() + text.slice(1) : text;
}

function normalizeWordQty(qty: string): string {
  const lower = qty.trim().toLowerCase();
  if (lower === 'one') return '1';
  if (lower === 'two') return '2';
  if (lower === 'three') return '3';
  if (lower === 'four') return '4';
  return qty.trim();
}

/**
 * Extracts up to 2 compact beginner ingredient callouts strictly mesh-locked to a real
 * spawned prop's `id` (`targetPropId`). Never falls back to `(0,0,0)` or empty tagine.
 */
function buildIngredientRatioPills(
  rawLine: string,
  lineFallbacks: readonly string[],
  props: readonly PropPlacement[]
): RecipeIngredientPill[] {
  const pills: RecipeIngredientPill[] = [];

  const findSpawnedPropId = (key: string): string | undefined => {
    const match = props.find((p) => {
      if (key === 'onion') return p.kind === 'whole_onion' || p.kind === 'diced_onion';
      if (key === 'tomato') return p.kind === 'whole_tomato' || p.kind === 'diced_tomato';
      if (key === 'kefta') return p.kind === 'kefta_meatballs';
      if (key === 'garlic') return p.kind === 'whole_garlic' || p.kind === 'diced_garlic';
      if (key === 'pasta') return p.kind === 'pasta_nest';
      if (key === 'egg') return p.kind === 'glossy_eggs';
      if (key === 'spices') {
        return (
          p.kind === 'ceramic_spice_bowl' ||
          p.kind === 'spice_pinch_bowl' ||
          p.kind === 'spice_garnish'
        );
      }
      if (key === 'cilantro/parsley') {
        return (
          p.kind === 'spice_garnish' ||
          (p.kind === 'organic_food_fallback' && p.ingredientLabel?.toLowerCase() === 'fresh herbs')
        );
      }
      if (key === 'olive oil') return p.kind === 'olive_oil_pour';
      return p.ingredientLabel?.toLowerCase() === key.toLowerCase();
    });
    return match?.id;
  };

  for (const spec of INGREDIENT_PILL_SPECS) {
    if (pills.length >= 2) break;
    if (!spec.match.test(rawLine)) continue;
    const targetPropId = findSpawnedPropId(spec.key);
    // Strict Mesh-Locked Callout Rule: never create a callout without a real spawned mesh
    if (!targetPropId) continue;

    const spiceInfo = spec.key === 'spices' ? resolveSpiceDetails(rawLine) : null;
    const qtyMatch = rawLine.match(spec.qtyPattern);
    let label = spiceInfo ? spiceInfo.defaultPillLabel : spec.defaultLabel;
    if (qtyMatch && qtyMatch[1]) {
      const qty = normalizeWordQty(qtyMatch[1]);
      if (spec.key === 'onion') label = `${qty} Onion`;
      else if (spec.key === 'tomato') label = `${qty} ${qty === '1' ? 'Tomato' : 'Tomatoes'}`;
      else if (spec.key === 'kefta') label = `${qty} Kefta`;
      else if (spec.key === 'garlic') {
        label = /clove|bulb|tsp/i.test(qty) ? `${qty} Garlic` : `${qty} Garlic Cloves`;
      } else if (spec.key === 'pasta') label = `${qty} Pasta`;
      else if (spec.key === 'egg') label = `${qty} ${qty === '1' ? 'Egg' : 'Eggs'}`;
      else if (spec.key === 'spices') {
        label = `${qty} ${capitalizeFirst(spiceInfo?.name ?? 'Spices')}`;
      } else if (spec.key === 'olive oil') label = `${qty} Olive Oil`;
      else label = `${qty} Herbs`;
    }
    pills.push({
      label,
      dotColor: spiceInfo ? spiceInfo.tintHex : spec.dotColor,
      spawnOffsetSec: pills.length === 0 ? 0.22 : 0.85,
      targetPropId,
      anchorKey: spec.key,
    });
  }

  for (const fb of lineFallbacks) {
    if (pills.length >= 2) break;
    const targetPropId = findSpawnedPropId(fb);
    if (!targetPropId) continue;

    const qtyRe = new RegExp(`(\\d+(?:\\.\\d+)?\\s*(?:g|kg|tbsp|tsp|cup|cups)?)\\s+(?:fresh\\s+|sliced\\s+|cubed\\s+)?${fb}s?\\b`, 'i');
    const qtyMatch = rawLine.match(qtyRe);
    const defaultQty =
      fb === 'butter' ? '2 tbsp' : fb === 'parmesan' || fb === 'cheese' ? '40g' : '1';
    const qty = qtyMatch && qtyMatch[1] ? normalizeWordQty(qtyMatch[1]) : defaultQty;
    pills.push({
      label: `${qty} ${capitalizeFirst(fb)}`,
      dotColor: resolveIngredientTintHex(fb),
      spawnOffsetSec: pills.length === 0 ? 0.22 : 0.85,
      targetPropId,
      anchorKey: fb,
    });
  }

  return pills.slice(0, 2);
}

function buildHookSubtitle(
  cookware: RecipeCookwareKind,
  fullLower: string
): string {
  if (/(kefta|meatball)/.test(fullLower) && /egg/.test(fullLower)) {
    return '3 ingredients, zero guessing';
  }
  if (/(pasta|spaghetti|linguine|penne|noodle)/.test(fullLower)) {
    return '4 ingredients, silky finish';
  }
  if (cookware === 'tagine') {
    return 'One pot, zero guessing';
  }
  if (cookware === 'skillet_pan') {
    return 'One pan, weeknight fast';
  }
  return 'Simple ratios, bold flavor';
}

function buildHeatTimerOverlay(
  rawLine: string,
  stage: 'oil_base' | 'cook_simmer',
  cookware: RecipeCookwareKind
): Extract<RecipeBeatOverlay, { kind: 'heat_timer' }> {
  const lower = rawLine.toLowerCase();
  const minMatch = rawLine.match(/(\d+)\s*(?:min|mins|minute|minutes)\b/i);
  const mins = minMatch ? `${minMatch[1]} MIN` : null;

  if (stage === 'oil_base') {
    const heat: RecipeHeatLevel = /\b(high\s+heat|hard\s+sear|roar)\b/.test(lower)
      ? 'high'
      : /\blow\s+heat\b/.test(lower)
      ? 'low'
      : /\b(sear|sizzle)\b/.test(lower) && !/\bmedium\s+heat\b/.test(lower)
      ? 'high'
      : 'medium';
    const heatWord = heat === 'high' ? 'HIGH HEAT' : heat === 'low' ? 'LOW HEAT' : 'MEDIUM HEAT';
    const action = /\bsizzle\b/.test(lower)
      ? 'SIZZLE'
      : /\bdrizzle|pour\b/.test(lower) && !/\bsear\b/.test(lower)
      ? 'WARM OIL'
      : 'SEAR';
    return {
      kind: 'heat_timer',
      heat,
      label: mins ? `${heatWord} • ${action} • ${mins}` : `${heatWord} • ${action}`,
      progressRange: [0.06, 0.96],
    };
  }

  const heat: RecipeHeatLevel = /\bmedium\s+heat\b/.test(lower)
    ? 'medium'
    : /\bhigh\s+heat\b/.test(lower)
    ? 'high'
    : 'low';
  const heatWord = heat === 'high' ? 'HIGH HEAT' : heat === 'medium' ? 'MEDIUM HEAT' : 'LOW HEAT';
  const hasLid = cookware === 'tagine' || /\b(lid|cover|covered)\b/.test(lower);
  const isPoach = /\b(egg|poach|crack)\b/.test(lower);
  const isSwirl = /\b(swirl|parmesan|glossy)\b/.test(lower);

  const actionPart = isPoach
    ? hasLid
      ? 'LID ON'
      : 'POACH'
    : isSwirl
    ? 'SWIRL'
    : hasLid
    ? 'LID ON'
    : 'SIMMER';
  const defaultMin = isPoach ? '3 MIN' : isSwirl ? '2 MIN' : cookware === 'tagine' ? '8 MIN' : '4 MIN';

  return {
    kind: 'heat_timer',
    heat,
    label: `${heatWord} • ${actionPart} • ${mins ?? defaultMin}`,
    progressRange: [0.06, 0.98],
  };
}

function summarizeOverlayLabel(overlay: RecipeBeatOverlay): string {
  switch (overlay.kind) {
    case 'hook_title':
      return `Hook: ${overlay.title}`;
    case 'ingredient_pills':
      return `Pills: ${overlay.pills.map((p) => p.label).join(' + ')}`;
    case 'heat_timer':
      return overlay.label;
    case 'takeaway_rule':
      return `Rule: ${overlay.text}`;
  }
}

/**
 * Compiles plain-text recipe instructions into a deterministic 9:16 Moroccan Kitchen
 * Stop-Motion `UniversalTimeline` capped at 45s (2–4s shots) ready for the existing
 * Stage player and MP4 exporter.
 */
export function compileRecipeToScene(
  recipeText: string,
  options: CompileRecipeOptions = {}
): CompileRecipeResult {
  const fps = options.fps ?? 30;
  const maxDurationSec = Math.min(45, Math.max(8, options.maxDurationSec ?? 45));
  const rawLines = recipeText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  // Extract optional explicit "Rule: ..." or "Tip: ..." line for the Plate/Garnish overlay
  let explicitRule: string | null = null;
  const stepLines: string[] = [];
  for (const line of rawLines) {
    const ruleMatch = line.match(/^(?:rule|tip|note|beginner rule)\s*:\s*(.+)$/i);
    if (ruleMatch && ruleMatch[1].trim().length > 0) {
      explicitRule = ruleMatch[1].trim();
    } else {
      stepLines.push(line.replace(/^(?:step\s*\d+|beat\s*\d+|\d+[\.\):\-]|[-•*])\s*/i, '').trim());
    }
  }

  // Fallback if user pasted a single paragraph with sentences
  const normalizedLines =
    stepLines.length === 1 && stepLines[0].includes('.')
      ? stepLines[0]
          .split(/\.\s+/)
          .map((s) => s.replace(/\.$/, '').trim())
          .filter(Boolean)
      : stepLines.length > 0
      ? stepLines
      : [
          'Dice fresh red onion on the cedar board.',
          'Pour golden olive oil into the warm tagine.',
          'Simmer spiced broth under the cutaway lid.',
          'Pop the lid open and garnish with fresh cilantro.',
        ];

  // Cap to max 12 shots (2–4s each <= 45s total)
  const mergedLines: string[] = [];
  if (normalizedLines.length <= 12) {
    mergedLines.push(...normalizedLines);
  } else {
    const stride = normalizedLines.length / 12;
    for (let i = 0; i < 12; i++) {
      const start = Math.floor(i * stride);
      const end = Math.max(start + 1, Math.floor((i + 1) * stride));
      mergedLines.push(normalizedLines.slice(start, end).join(' '));
    }
  }

  const fullText = mergedLines.join('\n');
  const fullLower = fullText.toLowerCase();
  const primaryCookware = detectCookwareFromText(fullText);
  const beginnerRule = inferBeginnerRule(explicitRule, primaryCookware, fullLower);
  const title =
    options.title?.trim() ||
    (primaryCookware === 'skillet_pan'
      ? 'Skillet Recipe Stop-Mo'
      : primaryCookware === 'stock_pot'
      ? 'Dutch Pot Recipe Stop-Mo'
      : 'Moroccan Tagine Recipe');

  const hashHex = hashObjectDeterministic({ title, fullText, primaryCookware });
  const seed =
    options.seed ?? ((parseInt(hashHex.slice(0, 8), 16) || 104729) % 900_000) + 100_000;

  // Deterministic 2–4s shot durations strictly capped at <= 45s
  const baseShotDur = Math.max(
    2.0,
    Math.min(4.0, Math.round((Math.min(maxDurationSec, mergedLines.length * 3.5) / mergedLines.length) * 4) / 4)
  );
  const rawDurations = mergedLines.map((line, i) => {
    const stage = classifyRecipeStage(line.toLowerCase(), i, mergedLines.length);
    const weight =
      stage === 'cook_simmer' ? 1.12 : stage === 'garnish_serve' ? 1.08 : stage === 'prep' ? 0.96 : 1.0;
    return Math.max(2.0, Math.min(4.0, Number((baseShotDur * weight).toFixed(2))));
  });
  const totalRaw = rawDurations.reduce((a, b) => a + b, 0);
  const scaleFactor = totalRaw > maxDurationSec ? maxDurationSec / totalRaw : 1.0;

  const channel = CHANNEL_PRESETS['moroccan-kitchen-stopmo'];
  const defaultWeather = getChannelDefaultWeather(channel);
  const persistProps = options?.persistGeneratedProps === true;
  const reusedSavedProps = new Set<string>();
  const newlySavedProps = new Set<string>();
  const recordedReuseThisCompile = new Set<string>();

  const COOKWARE_KINDS = new Set<PropKind>([
    'tagine',
    'tagine_cutaway',
    'skillet_pan',
    'stock_pot',
    'copper_pot',
    'ceramic_pot',
    'cutting_board',
    'simmering_broth',
  ]);

  const derivePropLookupKeyword = (p: PropPlacement): string => {
    if (p.ingredientLabel && p.ingredientLabel.trim()) {
      return normalizePropKeyword(p.ingredientLabel);
    }
    switch (p.kind) {
      case 'whole_onion':
      case 'diced_onion':
        return 'onion';
      case 'whole_tomato':
      case 'diced_tomato':
        return 'tomato';
      case 'whole_garlic':
      case 'diced_garlic':
        return 'garlic';
      case 'kefta_meatballs':
        return 'kefta';
      case 'glossy_eggs':
        return 'egg';
      case 'olive_oil_pour':
        return 'olive oil';
      case 'pasta_nest':
        return 'pasta';
      case 'spice_garnish':
        return 'fresh herbs';
      case 'ceramic_spice_bowl':
      case 'spice_pinch_bowl':
        return 'spice';
      default:
        return normalizePropKeyword(p.kind.replace(/_/g, ' '));
    }
  };

  const memory: IngredientMemory = {
    onion: false,
    tomato: false,
    garlic: false,
    kefta: false,
    egg: false,
    pasta: false,
    spices: false,
    spiceLabel: 'cumin',
    spiceTintHex: '#b88a28',
    herbs: false,
    libraryProps: [],
    fallbacks: [],
  };

  const allDetectedIngredients = new Set<string>();
  const allFallbackIngredients = new Set<string>();
  const beats: UniversalBeat[] = [];
  const beatSummaries: CompiledRecipeBeatSummary[] = [];

  // Cedar cutting board top is y = 0.030m (Prep Station only).
  // Cooktop perforated metal heat diffuser top is COOKTOP_DIFFUSER_TOP_Y = 0.030m (Cook/Simmer/Serve).
  const BOARD_Y = 0.03;
  const BURNER_TOP_Y = COOKTOP_DIFFUSER_TOP_Y;
  const VESSEL_FLOOR_Y =
    primaryCookware === 'stock_pot'
      ? BURNER_TOP_Y + 0.018
      : BURNER_TOP_Y + TAGINE_INNER_FLOOR_LOCAL_Y;

  let cursorSec = 0;

  for (let i = 0; i < mergedLines.length; i++) {
    const rawLine = mergedLines[i];
    const lower = rawLine.toLowerCase();
    const stage = classifyRecipeStage(lower, i, mergedLines.length);
    const dur = Math.max(2.0, Math.min(4.0, Number((rawDurations[i] * scaleFactor).toFixed(2))));
    const startSec = Number(cursorSec.toFixed(2));
    const endSec = Number(Math.min(maxDurationSec, startSec + dur).toFixed(2));
    cursorSec = endSec;

    const isOpeningHeroBeat =
      i === 0 &&
      stage === 'prep' &&
      !/(prep|board|dice|chop|mince|slice|smash|roll|grid|peel|cut)/.test(lower);

    const cam = isOpeningHeroBeat
      ? resolveStageCamera('garnish_serve') // Opening hero framing on Cook Station for Hook Title (0s–4s)
      : resolveStageCamera(stage);
    const beatId = `recipe-beat-${String(i + 1).padStart(2, '0')}`;
    const props: PropPlacement[] = [];
    const beatIngredients: string[] = [];
    const beatFallbacks: string[] = [];

    const addProp = (p: PropPlacement) => {
      if (props.some((existing) => existing.id === p.id)) return;

      if (!COOKWARE_KINDS.has(p.kind)) {
        const keyword = derivePropLookupKeyword(p);
        if (keyword) {
          const saved = findSavedPropByKeyword(keyword);
          if (saved) {
            reusedSavedProps.add(saved.label);
            if (persistProps && !recordedReuseThisCompile.has(saved.keyword)) {
              recordedReuseThisCompile.add(saved.keyword);
              recordSavedPropReuse(saved.keyword);
            }
            const resolvedKind: PropKind =
              p.kind === 'organic_food_fallback'
                ? saved.geometryType
                : p.kind === 'parametric_moroccan_prop'
                ? saved.geometryType
                : p.kind;
            const reusedProp: PropPlacement = {
              ...p,
              kind: resolvedKind,
              catalogArchetype: p.catalogArchetype ?? saved.archetype,
              ingredientLabel: p.ingredientLabel ?? saved.label,
              tintHex: saved.primaryColor,
              secondaryTintHex: p.secondaryTintHex ?? saved.secondaryColor,
              scale: Number(((p.scale ?? 1.0) * saved.defaultScale).toFixed(3)),
              savedPropId: saved.id,
              materialParams: {
                roughness: saved.roughness,
                clearcoat: saved.clearcoat,
                bumpScale: saved.bumpScale,
                bumpSeed: saved.bumpSeed,
              },
            };
            props.push(reusedProp);
            return;
          } else if (persistProps) {
            const defaults = getDefaultMaterialParamsForPropKind(p.kind, keyword, p.foodState ?? 'whole');
            const created = upsertSavedProp({
              keyword,
              label: p.ingredientLabel ?? keyword,
              geometryType: p.kind,
              primaryColor: p.tintHex ?? defaults.primaryColor,
              secondaryColor: defaults.secondaryColor,
              roughness: defaults.roughness,
              clearcoat: defaults.clearcoat,
              bumpScale: defaults.bumpScale,
              defaultScale: Math.max(0.5, Math.min(1.5, p.scale ?? 1.0)),
              foodState: p.foodState ?? 'whole',
              source: p.kind === 'organic_food_fallback' ? 'compiler' : 'procedural',
            });
            newlySavedProps.add(created.label);
            recordedReuseThisCompile.add(created.keyword);
            props.push({
              ...p,
              ingredientLabel: p.ingredientLabel ?? created.label,
              tintHex: p.tintHex ?? created.primaryColor,
              savedPropId: created.id,
              materialParams: {
                roughness: created.roughness,
                clearcoat: created.clearcoat,
                bumpScale: created.bumpScale,
                bumpSeed: created.bumpSeed,
              },
            });
            return;
          }
        }
      }

      props.push(p);
    };

    // 1. Cookware binding (strict Prep Station vs. Cook Station separation):
    //    - Prep beats (overhead_board): omit cookware so cedar board + ingredients own center frame cleanly.
    //    - Cook/Simmer/Serve/Hook beats: seat cookware flush on cast-iron burner grate + heat diffuser (NEVER on wood board).
    const cookwareKind: PropKind =
      primaryCookware === 'tagine' && stage === 'cook_simmer'
        ? 'tagine_cutaway'
        : primaryCookware;

    const isPrepStationBeat = stage === 'prep' && !isOpeningHeroBeat;
    if (!isPrepStationBeat) {
      addProp({
        id: `${beatId}-cookware`,
        kind: cookwareKind,
        pos: [0.0, BURNER_TOP_Y, 0.0],
        rotY: 0,
        scale: 1.0,
        foodState: stage === 'cook_simmer' ? 'simmering' : 'whole',
        lidPose:
          stage === 'oil_base' || stage === 'garnish_serve'
            ? 'open'
            : isOpeningHeroBeat
            ? 'offset'
            : 'closed',
      });
    }

    // 2. Query Saved Prop Library + MOROCCAN_PROP_CATALOG_50 FIRST (with multilingual synonym aliases)
    const lineLibraryMatches = findSavedPropsInText(rawLine).filter(
      (m) => m.archetype !== 'tagine' && m.archetype !== 'skillet' && m.archetype !== 'pot'
    );
    const matchedArchetypes = new Set(lineLibraryMatches.map((m) => m.archetype ?? m.keyword));

    const hasOnion = matchedArchetypes.has('red_onion') || /(onion|bsel|basla)/.test(lower);
    const hasTomato = matchedArchetypes.has('tomato') || /(tomato|maticha)/.test(lower);
    const hasGarlic = matchedArchetypes.has('garlic') || /(garlic|touma)/.test(lower);
    const hasKefta =
      matchedArchetypes.has('kefta_meatball') ||
      /(kefta|meatball|ground beef|minced beef|ground lamb|kofta)/.test(lower);
    const hasEgg = matchedArchetypes.has('egg') || /(egg|poach|beid)/.test(lower);
    const hasOil = matchedArchetypes.has('olive_oil') || /(olive oil|oil|drizzle|pour|butter)/.test(lower);
    const hasPasta =
      matchedArchetypes.has('pasta_spaghetti') ||
      /(pasta|spaghetti|linguine|penne|tagliatelle|noodle)/.test(lower);
    const hasSpices = SPICE_KEYWORD_REGEX.test(lower);
    const lineSpice = hasSpices ? resolveSpiceDetails(rawLine) : null;
    const hasHerbs =
      matchedArchetypes.has('cilantro') ||
      matchedArchetypes.has('parsley') ||
      matchedArchetypes.has('mint_leaves') ||
      /(cilantro|coriander|parsley|mint|herb|garnish|basil)/.test(lower);

    // Parametric catalog props matched directly by synonym/keyword that have dedicated 3D builders
    // (excludes the core built-ins already spawned by dedicated blocks below so nothing duplicates).
    const CORE_LEGACY_ARCHETYPES = new Set([
      'red_onion',
      'tomato',
      'garlic',
      'kefta_meatball',
      'egg',
      'olive_oil',
      'pasta_spaghetti',
      'tomato_sauce',
      'spice_bowl',
    ]);
    const lineParametricSpecs = lineLibraryMatches.filter(
      (spec) => !CORE_LEGACY_ARCHETYPES.has(spec.archetype ?? spec.keyword)
    );

    // Collect normalized tokens already covered by the 50-prop library so they don't fall back to generic clay
    const coveredByLibraryTokens = new Set<string>();
    for (const m of lineLibraryMatches) {
      coveredByLibraryTokens.add(normalizePropKeyword(m.keyword));
      coveredByLibraryTokens.add(normalizePropKeyword(m.label));
      for (const alias of m.aliases ?? []) {
        coveredByLibraryTokens.add(normalizePropKeyword(alias));
      }
    }
    const lineFallbacks = extractFallbackIngredients(lower).filter(
      (fb) => !coveredByLibraryTokens.has(normalizePropKeyword(fb))
    );

    if (hasOnion) {
      memory.onion = true;
      allDetectedIngredients.add('onion');
      beatIngredients.push('onion');
    }
    if (hasTomato) {
      memory.tomato = true;
      allDetectedIngredients.add('tomato');
      beatIngredients.push('tomato');
    }
    if (hasGarlic) {
      memory.garlic = true;
      allDetectedIngredients.add('garlic');
      beatIngredients.push('garlic');
    }
    if (hasKefta) {
      memory.kefta = true;
      allDetectedIngredients.add('kefta');
      beatIngredients.push('kefta');
    }
    if (hasEgg) {
      memory.egg = true;
      allDetectedIngredients.add('egg');
      beatIngredients.push('egg');
    }
    if (hasOil) {
      allDetectedIngredients.add('olive oil');
      beatIngredients.push('olive oil');
    }
    if (hasPasta) {
      memory.pasta = true;
      allDetectedIngredients.add('pasta');
      beatIngredients.push('pasta');
    }
    if (hasSpices && lineSpice) {
      memory.spices = true;
      memory.spiceLabel = lineSpice.name;
      memory.spiceTintHex = lineSpice.tintHex;
      allDetectedIngredients.add('ceramic spice bowl');
      beatIngredients.push(lineSpice.name);
    }
    if (hasHerbs) {
      memory.herbs = true;
      allDetectedIngredients.add('cilantro/parsley');
      beatIngredients.push('cilantro/parsley');
    }
    for (const spec of lineParametricSpecs) {
      if (!memory.libraryProps.some((existing) => existing.id === spec.id)) {
        memory.libraryProps.push(spec);
      }
      allDetectedIngredients.add(spec.label);
      beatIngredients.push(spec.label);
    }
    for (const fb of lineFallbacks) {
      if (!memory.fallbacks.includes(fb)) memory.fallbacks.push(fb);
      allDetectedIngredients.add(fb);
      allFallbackIngredients.add(fb);
      beatIngredients.push(fb);
      beatFallbacks.push(fb);
    }

    const wantsDiced = /(dice|chop|mince|slice|cube)/.test(lower) || stage !== 'prep';

    if (isPrepStationBeat) {
      // Non-overlapping 6-slot prep layout on the cedar cutting board & counter (Prep Station only).
      // Every ingredient parsed in this Prep beat is guaranteed to spawn visibly into an open slot.
      const usedSlots = new Set<number>();
      const claimSlot = (preferredIndex?: number): [number, number, number] => {
        if (
          preferredIndex !== undefined &&
          preferredIndex >= 0 &&
          preferredIndex < PREP_SLOT_GRID.length &&
          !usedSlots.has(preferredIndex)
        ) {
          usedSlots.add(preferredIndex);
          const s = PREP_SLOT_GRID[preferredIndex];
          return [s.x, s.surface === 'board' ? BOARD_Y : 0.0, s.z];
        }
        for (let sIdx = 0; sIdx < PREP_SLOT_GRID.length; sIdx++) {
          if (!usedSlots.has(sIdx)) {
            usedSlots.add(sIdx);
            const s = PREP_SLOT_GRID[sIdx];
            return [s.x, s.surface === 'board' ? BOARD_Y : 0.0, s.z];
          }
        }
        // Fallback ring if > 6 distinct ingredients appear in a single line
        const extra = usedSlots.size;
        usedSlots.add(extra);
        return [-0.12 + (extra % 3) * 0.12, 0.0, 0.195];
      };

      if (hasOnion) {
        addProp({
          id: `${beatId}-onion`,
          kind: wantsDiced ? 'diced_onion' : 'whole_onion',
          pos: claimSlot(0),
          rotY: 0.25,
          scale: 1.0,
          foodState: wantsDiced ? 'diced' : 'whole',
        });
      }
      if (hasTomato) {
        // Always show 2 glossy red tomatoes (#d9381e, roughness 0.25) with green calyx stars on the Prep board
        addProp({
          id: `${beatId}-tomato`,
          kind: 'whole_tomato',
          pos: claimSlot(1),
          rotY: 0.35,
          scale: 1.0,
          foodState: 'whole',
        });
      }
      if (hasKefta) {
        addProp({
          id: `${beatId}-kefta`,
          kind: 'kefta_meatballs',
          pos: claimSlot(2),
          rotY: 0,
          scale: 0.94,
          foodState: 'whole',
        });
      }
      if (hasSpices && lineSpice) {
        addProp({
          id: `${beatId}-ceramic-spice-bowl`,
          kind: 'ceramic_spice_bowl',
          pos: claimSlot(1),
          rotY: -0.3,
          scale: 1.0,
          ingredientLabel: lineSpice.name,
          tintHex: lineSpice.tintHex,
          foodState: 'whole',
        });
      }
      if (hasGarlic) {
        addProp({
          id: `${beatId}-garlic`,
          kind: wantsDiced ? 'diced_garlic' : 'whole_garlic',
          pos: claimSlot(0),
          rotY: 0.2,
          scale: 1.15,
          foodState: wantsDiced ? 'diced' : 'whole',
        });
      }
      if (hasPasta) {
        addProp({
          id: `${beatId}-pasta`,
          kind: 'pasta_nest',
          pos: claimSlot(2),
          rotY: 0.3,
          scale: 1.0,
          foodState: 'whole',
        });
      }
      if (hasEgg) {
        addProp({
          id: `${beatId}-egg`,
          kind: 'glossy_eggs',
          pos: claimSlot(4),
          rotY: 0.2,
          scale: 0.95,
          foodState: 'whole',
        });
      }
      if (hasHerbs && !lineParametricSpecs.some((s) => s.archetype === 'cilantro' || s.archetype === 'parsley' || s.archetype === 'mint_leaves')) {
        addProp({
          id: `${beatId}-herbs`,
          kind: 'parametric_moroccan_prop',
          catalogArchetype: 'cilantro',
          pos: claimSlot(4),
          rotY: 0.5,
          scale: 0.92,
          ingredientLabel: 'cilantro',
          tintHex: '#2e7d32',
          foodState: 'diced',
        });
      }
      // Spawn every matched 50-prop library asset cleanly onto the cedar prep board
      lineParametricSpecs.forEach((spec, sIdx) => {
        const isSpiceArchetype =
          spec.archetype === 'cumin' ||
          spec.archetype === 'paprika' ||
          spec.archetype === 'turmeric' ||
          spec.archetype === 'cinnamon' ||
          spec.archetype === 'saffron_threads' ||
          spec.archetype === 'ginger_powder' ||
          spec.archetype === 'harissa';
        if (isSpiceArchetype && hasSpices) {
          // Replace generic ceramic_spice_bowl with the exact parametric spice mound / sticks / threads / harissa
          const genericIdx = props.findIndex((p) => p.id === `${beatId}-ceramic-spice-bowl`);
          if (genericIdx >= 0) props.splice(genericIdx, 1);
        }
        addProp({
          id: `${beatId}-cat50-${spec.keyword}`,
          kind: spec.geometryType,
          catalogArchetype: spec.archetype,
          pos: claimSlot(),
          rotY: 0.25 + sIdx * 0.55,
          scale: spec.defaultScale,
          ingredientLabel: spec.label,
          tintHex: spec.primaryColor,
          secondaryTintHex: spec.secondaryColor,
          foodState: wantsDiced ? 'diced' : spec.foodState,
        });
      });
      lineFallbacks.forEach((fb, fIdx) => {
        addProp({
          id: `${beatId}-fallback-${fb}`,
          kind: 'organic_food_fallback',
          pos: claimSlot(),
          rotY: 0.35 + fIdx * 0.6,
          scale: 1.05,
          ingredientLabel: fb,
          tintHex: resolveIngredientTintHex(fb),
          foodState: wantsDiced ? 'diced' : 'whole',
        });
      });
    } else if (isOpeningHeroBeat) {
      // Opening hero beat on Cook Station: clean tagine seated flush on burner + heat diffuser (no floating board items)
    } else if (stage === 'oil_base') {
      // Oil/Sear low pan-rim shot: TubeGeometry oil pour + diced aromatics strictly clamped <= 65% inner radius
      addProp({
        id: `${beatId}-oil-pour`,
        kind: 'olive_oil_pour',
        pos: [0.0, VESSEL_FLOOR_Y, 0.0],
        rotY: 0,
        scale: 1.0,
        foodState: 'simmering',
      });
      if (hasOnion || memory.onion) {
        const [ox, oz] = clampXZToTagineDropRadius(-0.012, 0.008, 0.058);
        addProp({
          id: `${beatId}-diced-onion`,
          kind: 'diced_onion',
          pos: [ox, VESSEL_FLOOR_Y, oz],
          rotY: 0.2,
          scale: 0.85,
          foodState: 'simmering',
        });
      }
      if (hasGarlic || memory.garlic) {
        const [gx, gz] = clampXZToTagineDropRadius(0.012, -0.008, 0.052);
        addProp({
          id: `${beatId}-diced-garlic`,
          kind: 'diced_garlic',
          pos: [gx, VESSEL_FLOOR_Y, gz],
          rotY: 0.5,
          scale: 0.88,
          foodState: 'simmering',
        });
      }
      if (hasTomato || memory.tomato) {
        const [tx, tz] = clampXZToTagineDropRadius(0.0, 0.012, 0.058);
        addProp({
          id: `${beatId}-diced-tomato`,
          kind: 'diced_tomato',
          pos: [tx, VESSEL_FLOOR_Y, tz],
          rotY: 0.15,
          scale: 0.85,
          foodState: 'simmering',
        });
      }
      if (hasSpices || memory.spices) {
        addProp({
          id: `${beatId}-ceramic-spice-bowl`,
          kind: 'ceramic_spice_bowl',
          pos: [0.168, 0.0, 0.072],
          rotY: -0.35,
          scale: 1.0,
          ingredientLabel: lineSpice?.name ?? memory.spiceLabel,
          tintHex: lineSpice?.tintHex ?? memory.spiceTintHex,
          foodState: 'whole',
        });
        addProp({
          id: `${beatId}-spices`,
          kind: 'spice_garnish',
          pos: [0.0, VESSEL_FLOOR_Y + 0.008, 0.0],
          rotY: 0.3,
          scale: 0.9,
        });
      }
      if (lineFallbacks.length > 0) {
        const fb = lineFallbacks[0];
        const [fx, fz] = clampXZToTagineDropRadius(-0.012, -0.010, 0.056);
        addProp({
          id: `${beatId}-fallback-${fb}`,
          kind: 'organic_food_fallback',
          pos: [fx, VESSEL_FLOOR_Y + 0.003, fz],
          rotY: 0.4,
          scale: 0.85,
          ingredientLabel: fb,
          tintHex: resolveIngredientTintHex(fb),
          foodState: 'simmering',
        });
      }
    } else if (stage === 'cook_simmer') {
      // Cook/Simmer cutaway shot: bubbling broth + simmering proteins/pasta/eggs inside vessel
      if (cookwareKind !== 'tagine_cutaway') {
        addProp({
          id: `${beatId}-broth`,
          kind: 'simmering_broth',
          pos: [0.0, VESSEL_FLOOR_Y, 0.0],
          rotY: 0,
          scale: 1.0,
          foodState: 'simmering',
        });
      }
      if (hasKefta || memory.kefta) {
        addProp({
          id: `${beatId}-kefta-simmer`,
          kind: 'kefta_meatballs',
          pos: [0.0, VESSEL_FLOOR_Y + 0.004, 0.0],
          rotY: 0.2,
          scale: 0.88,
          foodState: 'simmering',
        });
      }
      if (hasPasta || memory.pasta) {
        addProp({
          id: `${beatId}-pasta-simmer`,
          kind: 'pasta_nest',
          pos: [0.0, VESSEL_FLOOR_Y + 0.004, 0.0],
          rotY: 0.4,
          scale: 1.0,
          foodState: 'simmering',
        });
      }
      if (hasEgg || (memory.egg && /(egg|poach|pocket|simmer)/.test(lower))) {
        addProp({
          id: `${beatId}-eggs-simmer`,
          kind: 'glossy_eggs',
          pos: [0.0, VESSEL_FLOOR_Y + TAGINE_BROTH_FLOOR_OFFSET_Y - 0.001, 0.0],
          rotY: 0.25,
          scale: 0.95,
          foodState: 'simmering',
        });
      }
      if (lineParametricSpecs.length > 0 || memory.libraryProps.length > 0) {
        const activeSpecs = (lineParametricSpecs.length > 0 ? lineParametricSpecs : memory.libraryProps)
          .filter(
            (s) =>
              s.category !== 'cookware_tools' &&
              s.archetype !== 'cumin' &&
              s.archetype !== 'paprika' &&
              s.archetype !== 'turmeric' &&
              s.archetype !== 'ginger_powder'
          )
          .slice(0, 2);
        activeSpecs.forEach((spec, sIdx) => {
          const [sx, sz] = clampXZToTagineDropRadius(
            sIdx === 0 ? -0.01 : 0.012,
            sIdx === 0 ? -0.008 : 0.01,
            0.052
          );
          addProp({
            id: `${beatId}-cat50-simmer-${spec.keyword}`,
            kind: spec.geometryType,
            catalogArchetype: spec.archetype,
            pos: [sx, VESSEL_FLOOR_Y + 0.008, sz],
            rotY: 0.3 + sIdx * 0.7,
            scale: 0.88,
            ingredientLabel: spec.label,
            tintHex: spec.primaryColor,
            secondaryTintHex: spec.secondaryColor,
            foodState: 'simmering',
          });
        });
      }
      if (memory.fallbacks.length > 0) {
        const fb = lineFallbacks[0] ?? memory.fallbacks[0];
        addProp({
          id: `${beatId}-fallback-${fb}`,
          kind: 'organic_food_fallback',
          pos: [0.0, VESSEL_FLOOR_Y + 0.008, 0.0],
          rotY: 0.3,
          scale: 0.85,
          ingredientLabel: fb,
          tintHex: resolveIngredientTintHex(fb),
          foodState: 'simmering',
        });
      }
    } else {
      // Plate/Garnish hero_counter finale shot: open dish, finished contents, fresh herb garnish + beginner rule overlay
      addProp({
        id: `${beatId}-broth-final`,
        kind: 'simmering_broth',
        pos: [0.0, VESSEL_FLOOR_Y, 0.0],
        rotY: 0,
        scale: 1.0,
        foodState: 'simmering',
      });
      if (memory.kefta) {
        addProp({
          id: `${beatId}-kefta-final`,
          kind: 'kefta_meatballs',
          pos: [0.0, VESSEL_FLOOR_Y + 0.004, 0.0],
          rotY: 0.2,
          scale: 0.88,
          foodState: 'simmering',
        });
      }
      if (memory.pasta) {
        addProp({
          id: `${beatId}-pasta-final`,
          kind: 'pasta_nest',
          pos: [0.0, VESSEL_FLOOR_Y + 0.005, 0.0],
          rotY: 0.4,
          scale: 1.02,
          foodState: 'simmering',
        });
      }
      if (memory.egg) {
        addProp({
          id: `${beatId}-eggs-final`,
          kind: 'glossy_eggs',
          pos: [0.0, VESSEL_FLOOR_Y + 0.014, 0.0],
          rotY: 0.25,
          scale: 0.96,
          foodState: 'simmering',
        });
      }
      if (memory.libraryProps.length > 0) {
        const finalSpecs = memory.libraryProps
          .filter((s) => s.category !== 'cookware_tools')
          .slice(0, 2);
        finalSpecs.forEach((spec, sIdx) => {
          const isSideBreadOrTea =
            spec.archetype === 'khobz_bread' ||
            spec.archetype === 'msemen_flatbread' ||
            spec.archetype === 'tea_glass' ||
            spec.archetype === 'wooden_spoon';
          addProp({
            id: `${beatId}-cat50-final-${spec.keyword}`,
            kind: spec.geometryType,
            catalogArchetype: spec.archetype,
            pos: isSideBreadOrTea
              ? [-0.155, 0.0, 0.095]
              : [sIdx === 0 ? 0.0 : 0.012, VESSEL_FLOOR_Y + 0.011, sIdx === 0 ? 0.0 : -0.01],
            rotY: 0.3 + sIdx * 0.5,
            scale: isSideBreadOrTea ? 0.95 : 0.88,
            ingredientLabel: spec.label,
            tintHex: spec.primaryColor,
            secondaryTintHex: spec.secondaryColor,
            foodState: isSideBreadOrTea ? 'whole' : 'simmering',
          });
        });
      }
      if (memory.fallbacks.length > 0) {
        const fb = memory.fallbacks[0];
        addProp({
          id: `${beatId}-fallback-final-${fb}`,
          kind: 'organic_food_fallback',
          pos: [0.0, VESSEL_FLOOR_Y + 0.01, 0.0],
          rotY: 0.3,
          scale: 0.86,
          ingredientLabel: fb,
          tintHex: resolveIngredientTintHex(fb),
          foodState: 'simmering',
        });
      }
      if (hasSpices || memory.spices) {
        addProp({
          id: `${beatId}-ceramic-spice-bowl-final`,
          kind: 'ceramic_spice_bowl',
          pos: [0.172, 0.0, 0.086],
          rotY: -0.4,
          scale: 1.0,
          ingredientLabel: lineSpice?.name ?? memory.spiceLabel,
          tintHex: lineSpice?.tintHex ?? memory.spiceTintHex,
          foodState: 'whole',
        });
      }
      addProp({
        id: `${beatId}-garnish`,
        kind: 'spice_garnish',
        pos: [0.0, VESSEL_FLOOR_Y + 0.018, 0.0],
        rotY: 0.45,
        scale: 1.0,
      });
    }

    const caption = buildCaptionFromLine(rawLine, stage);
    const stageTitlePrefix =
      stage === 'prep'
        ? 'Prep'
        : stage === 'oil_base'
        ? 'Oil & Sear'
        : stage === 'cook_simmer'
        ? 'Simmer'
        : 'Garnish & Serve';

    const showBeginnerRule = stage === 'garnish_serve' || i === mergedLines.length - 1;

    // 4. Auto-generated kinetic 12fps YouTube Shorts overlay (strict anti-clutter: 1 overlay per beat)
    let recipeOverlay: RecipeBeatOverlay;
    if (i === 0) {
      recipeOverlay = {
        kind: 'hook_title',
        title: title.toUpperCase(),
        subtitle: buildHookSubtitle(primaryCookware, fullLower),
        durationSec: Number((endSec - startSec).toFixed(2)),
      };
    } else if (showBeginnerRule) {
      recipeOverlay = {
        kind: 'takeaway_rule',
        text: beginnerRule.replace(/\.$/, ''),
      };
    } else if (stage === 'prep') {
      recipeOverlay = {
        kind: 'ingredient_pills',
        pills: buildIngredientRatioPills(rawLine, lineFallbacks, props),
      };
    } else {
      recipeOverlay = buildHeatTimerOverlay(rawLine, stage, primaryCookware);
    }

    beats.push({
      id: beatId,
      title: `${String(i + 1).padStart(2, '0')}. ${stageTitlePrefix}`,
      shotLabel: `${MOROCCAN_CAMERA_PRESETS[cam.presetId].label} · ${stageTitlePrefix}`,
      startSec,
      endSec,
      environment: 'studio_plaza',
      actors: [],
      props,
      cameraStart: cam.start,
      cameraEnd: cam.end,
      fov: cam.fov,
      fovEnd: cam.fov,
      easing: 'easeInOutCubic',
      shake: 0,
      caption,
      highlightWords: pickHighlightWords(caption),
      setPieceProgress: [0.05, 0.98],
      creativeIntent: rawLine,
      intentCategory:
        i === 0
          ? 'establish_hook'
          : stage === 'garnish_serve'
          ? 'payoff_close'
          : stage === 'cook_simmer'
          ? 'turn_reveal'
          : 'escalation_tension',
      transitionType: 'cut',
      weather: defaultWeather,
      shotSize: stage === 'prep' ? 'INSERT' : stage === 'oil_base' ? 'ECU' : 'CU',
      beatRole: i === 0 ? 'hook' : stage === 'garnish_serve' ? 'payoff' : 'example',
      recipeStage: stage,
      recipeOverlay,
      ...(showBeginnerRule ? { beginnerRule } : {}),
    });

    beatSummaries.push({
      id: beatId,
      index: i,
      stage,
      startSec,
      endSec,
      durationSec: Number((endSec - startSec).toFixed(2)),
      cameraPreset: cam.presetId,
      fovDeg: cam.fov,
      cookware: cookwareKind,
      ingredients: beatIngredients,
      fallbackIngredients: beatFallbacks,
      sfxCues: stageSfxLabels(stage),
      overlayKind: recipeOverlay.kind,
      overlayLabel: summarizeOverlayLabel(recipeOverlay),
      rawLine,
    });
  }

  const slug =
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '') || 'moroccan_recipe';

  const timeline: UniversalTimeline = {
    id: `recipe_${slug}_${seed % 10000}`,
    title,
    subtitle: `Recipe-to-Video · ${beats.length} shots · ${cursorSec.toFixed(1)}s · 12fps Stop-Motion`,
    fps,
    seed,
    recommendedChannel: 'moroccan-kitchen-stopmo',
    timeline: beats,
    engineVersion: ENGINE_VERSION,
    schemaVersion: TIMELINE_SCHEMA_VERSION,
    aspectMode: '9:16',
    styleId: 'moroccan-kitchen-stopmo',
    styleVersion: '1.0.0',
    projection: 'perspective',
  };

  return {
    timeline,
    summary: {
      title,
      cookware: primaryCookware,
      totalDurationSec: Number(cursorSec.toFixed(2)),
      beatCount: beats.length,
      beginnerRule,
      detectedIngredients: Array.from(allDetectedIngredients),
      fallbackIngredients: Array.from(allFallbackIngredients),
      reusedSavedProps: Array.from(reusedSavedProps),
      newlySavedProps: Array.from(newlySavedProps),
      beats: beatSummaries,
    },
  };
}
