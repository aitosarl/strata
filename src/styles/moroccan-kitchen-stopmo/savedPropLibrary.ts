import type { PropKind } from '../../types/story3d';
import { mulberry32 } from '../../ink_engine/prng';
import { resolveIngredientTintHex } from './propEngine';
import {
  MOROCCAN_PROP_CATALOG_50,
  type MoroccanCatalog50Entry,
  type MoroccanPropCategory,
  type ParametricPropArchetype,
} from './propCatalog50';

/**
 * Persistent Saved Prop Library for `moroccan-kitchen-stopmo` (`moroccan_saved_props_v1`).
 *
 * Pre-seeded with all 50 parametric Moroccan props (`MOROCCAN_PROP_CATALOG_50`) plus
 * synonym alias resolution ("aubergine" -> "eggplant", "coriander" -> "cilantro",
 * "ground beef" -> "kefta_meatball", "maticha" -> "tomato", "pan" -> "skillet", etc.).
 * Persists user customizations and newly generated procedural props in `localStorage`
 * (mirrored asynchronously to IndexedDB) so future recipe compiles always query and
 * reuse this library FIRST.
 */

export const MOROCCAN_SAVED_PROPS_STORAGE_KEY = 'moroccan_saved_props_v1';
const SEED_VERSION_KEY = 'moroccan_saved_props_seed_v2';
const IDB_NAME = 'moroccan_saved_props_v1';
const IDB_STORE = 'props';

export interface SavedPropMaterialParams {
  roughness?: number;
  clearcoat?: number;
  bumpScale?: number;
  bumpSeed?: number;
}

export interface SavedMoroccanPropSpec {
  id: string;
  /** Canonical normalized lookup keyword (e.g. "eggplant", "butter", "pasta_spaghetti"). */
  keyword: string;
  /** Human-readable display label (e.g. "Eggplant (Aubergine)", "Melting Butter Pat"). */
  label: string;
  /** Category bucket for the 50-prop library browser. */
  category?: MoroccanPropCategory;
  /** Parametric 3D builder archetype when sourced from MOROCCAN_PROP_CATALOG_50. */
  archetype?: ParametricPropArchetype;
  /** Synonym aliases (e.g. "aubergine", "maticha", "coriander", "ground beef"). */
  aliases?: string[];
  /** Registered Three.js procedural prop geometry kind. */
  geometryType: PropKind;
  /** Primary albedo/tint hex color (e.g. "#4a1c40"). */
  primaryColor: string;
  /** Optional accent/secondary hex color (e.g. flesh interior, herb flecks, glaze rim). */
  secondaryColor?: string;
  /** PBR surface roughness (0.05..1.0). */
  roughness: number;
  /** PBR clearcoat sheen (0.0..1.0). */
  clearcoat: number;
  /** Procedural organic clay bump intensity (0.0..0.01). */
  bumpScale: number;
  /** Deterministic procedural bump/geometry seed. */
  bumpSeed: number;
  /** Saved default scale multiplier (0.5..1.5). */
  defaultScale: number;
  /** Preferred ingredient state. */
  foodState: 'whole' | 'diced' | 'simmering';
  /** Supported food states for interactive previewing. */
  supportsStates?: ('whole' | 'diced' | 'simmering')[];
  /** Where clicking the prop previews it live on the 3D Moroccan kitchen stage. */
  previewSurface?: 'board' | 'burner';
  /** Short technical summary of its parametric Three.js geometry. */
  geometrySummary?: string;
  /** Origin of this saved prop spec. */
  source: 'catalog50' | 'compiler' | 'procedural' | 'custom';
  /** Number of times this saved prop has been reused across recipe compiles. */
  reuseCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface UpsertSavedPropInput {
  keyword: string;
  label?: string;
  category?: MoroccanPropCategory;
  archetype?: ParametricPropArchetype;
  aliases?: string[];
  geometryType: PropKind;
  primaryColor?: string;
  secondaryColor?: string;
  roughness?: number;
  clearcoat?: number;
  bumpScale?: number;
  bumpSeed?: number;
  defaultScale?: number;
  foodState?: 'whole' | 'diced' | 'simmering';
  supportsStates?: ('whole' | 'diced' | 'simmering')[];
  previewSurface?: 'board' | 'burner';
  geometrySummary?: string;
  source?: 'catalog50' | 'compiler' | 'procedural' | 'custom';
}

const SEED_ISO = '2026-01-01T00:00:00.000Z';

function catalogEntryToSavedSpec(entry: MoroccanCatalog50Entry): SavedMoroccanPropSpec {
  return {
    id: entry.id,
    keyword: entry.keyword,
    label: entry.label,
    category: entry.category,
    archetype: entry.archetype,
    aliases: [...entry.aliases],
    geometryType: entry.geometryType,
    primaryColor: entry.primaryColor,
    secondaryColor: entry.secondaryColor,
    roughness: entry.roughness,
    clearcoat: entry.clearcoat,
    bumpScale: entry.bumpScale,
    bumpSeed: entry.bumpSeed,
    defaultScale: entry.defaultScale,
    foodState: entry.defaultFoodState,
    supportsStates: [...entry.supportsStates],
    previewSurface: entry.previewSurface,
    geometrySummary: entry.geometrySummary,
    source: 'catalog50',
    reuseCount: 0,
    createdAt: SEED_ISO,
    updatedAt: SEED_ISO,
  };
}

/** Pre-built list of all 50 seeded SavedMoroccanPropSpec records. */
export const SEEDED_MOROCCAN_PROPS_50: readonly SavedMoroccanPropSpec[] =
  MOROCCAN_PROP_CATALOG_50.map(catalogEntryToSavedSpec);

/** Normalizes ingredient keywords so singular/plural/underscore variants match deterministically. */
export function normalizePropKeyword(raw: string): string {
  let k = raw
    .toLowerCase()
    .trim()
    .replace(/_/g, ' ')
    .replace(/[^a-z0-9\s-]/g, ' ')
    .replace(/\s+/g, ' ');
  if (k.endsWith('oes') && k.length > 4) {
    k = k.slice(0, -2); // tomatoes -> tomato, potatoes -> potato
  } else if (k.endsWith('ies') && k.length > 4) {
    k = `${k.slice(0, -3)}y`; // berries -> berry
  } else if (
    k.endsWith('s') &&
    !k.endsWith('ss') &&
    !k.endsWith('us') &&
    !k.endsWith('as') &&
    !k.endsWith('is') &&
    k.length > 3
  ) {
    k = k.slice(0, -1); // eggplants -> eggplant, onions -> onion, olives -> olive
  }
  return k;
}

function toDisplayLabel(raw: string): string {
  return raw
    .trim()
    .replace(/_/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function hashKeywordSeed(keyword: string): number {
  let h = 2166136261;
  for (let i = 0; i < keyword.length; i++) {
    h ^= keyword.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (Math.abs(h) % 99991) + 101;
}

/** Returns canonical PBR surface defaults for any culinary PropKind. */
export function getDefaultMaterialParamsForPropKind(
  kind: PropKind,
  keyword: string,
  foodState: 'whole' | 'diced' | 'simmering' = 'whole'
): {
  primaryColor: string;
  secondaryColor?: string;
  roughness: number;
  clearcoat: number;
  bumpScale: number;
} {
  const catalogMatch = matchSpecInList(SEEDED_MOROCCAN_PROPS_50, keyword);
  if (catalogMatch) {
    return {
      primaryColor: catalogMatch.primaryColor,
      secondaryColor: catalogMatch.secondaryColor,
      roughness: catalogMatch.roughness,
      clearcoat: catalogMatch.clearcoat,
      bumpScale: catalogMatch.bumpScale,
    };
  }

  switch (kind) {
    case 'whole_onion':
      return { primaryColor: '#a83c63', secondaryColor: '#f7f2e0', roughness: 0.42, clearcoat: 0.25, bumpScale: 0.0022 };
    case 'diced_onion':
      return { primaryColor: '#f7f2e0', secondaryColor: '#e4d5c6', roughness: 0.35, clearcoat: 0.32, bumpScale: 0.0018 };
    case 'whole_tomato':
      return { primaryColor: '#d63826', secondaryColor: '#3d7231', roughness: 0.22, clearcoat: 0.62, bumpScale: 0.0014 };
    case 'diced_tomato':
      return { primaryColor: '#cf3020', secondaryColor: '#f0866e', roughness: 0.22, clearcoat: 0.68, bumpScale: 0.0016 };
    case 'whole_garlic':
      return { primaryColor: '#f3ecda', secondaryColor: '#d9ccb2', roughness: 0.6, clearcoat: 0.1, bumpScale: 0.0025 };
    case 'diced_garlic':
      return { primaryColor: '#f6efdb', secondaryColor: '#e8dcbf', roughness: 0.34, clearcoat: 0.35, bumpScale: 0.0015 };
    case 'kefta_meatballs':
      return { primaryColor: '#6b3e26', secondaryColor: '#3f6e2d', roughness: 0.45, clearcoat: 0.14, bumpScale: 0.0038 };
    case 'glossy_eggs':
      return { primaryColor: '#f4a31e', secondaryColor: '#fbf7ee', roughness: 0.08, clearcoat: 0.96, bumpScale: 0.0005 };
    case 'olive_oil_pour':
      return { primaryColor: '#d6a429', secondaryColor: '#f2cc5c', roughness: 0.06, clearcoat: 1.0, bumpScale: 0.0004 };
    case 'pasta_nest':
      return { primaryColor: '#e6c166', secondaryColor: '#f4dc95', roughness: 0.34, clearcoat: 0.44, bumpScale: 0.0018 };
    case 'ceramic_spice_bowl':
    case 'spice_pinch_bowl':
      return { primaryColor: resolveIngredientTintHex(keyword), secondaryColor: '#254c82', roughness: 0.72, clearcoat: 0.28, bumpScale: 0.0034 };
    case 'spice_garnish':
      return { primaryColor: '#2e7d32', secondaryColor: '#c94a1a', roughness: 0.68, clearcoat: 0.08, bumpScale: 0.0028 };
    case 'simmering_broth':
      return { primaryColor: '#c7481c', secondaryColor: '#e37e34', roughness: 0.14, clearcoat: 0.88, bumpScale: 0.0012 };
    default:
      return {
        primaryColor: resolveIngredientTintHex(keyword),
        roughness: foodState === 'simmering' ? 0.22 : 0.62,
        clearcoat: foodState === 'simmering' ? 0.78 : 0.12,
        bumpScale: 0.0032,
      };
  }
}

function mirrorToIndexedDB(props: SavedMoroccanPropSpec[]): void {
  if (typeof window === 'undefined' || typeof window.indexedDB === 'undefined') return;
  try {
    const req = window.indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => {
      try {
        const db = req.result;
        const tx = db.transaction(IDB_STORE, 'readwrite');
        const store = tx.objectStore(IDB_STORE);
        store.clear();
        for (const item of props) {
          store.put(item);
        }
        tx.oncomplete = () => db.close();
        tx.onerror = () => db.close();
      } catch {
        // Ignore IDB transaction errors; localStorage remains primary
      }
    };
  } catch {
    // Ignore IDB errors in restricted iframe/private modes
  }
}

function writeSavedProps(props: SavedMoroccanPropSpec[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(MOROCCAN_SAVED_PROPS_STORAGE_KEY, JSON.stringify(props));
    window.localStorage.setItem(SEED_VERSION_KEY, '50_v1');
  } catch {
    // Ignore storage quota errors gracefully
  }
  mirrorToIndexedDB(props);
}

/**
 * Ensures all 50 pre-seeded props from `MOROCCAN_PROP_CATALOG_50` are initialized inside
 * `moroccan_saved_props_v1` without overwriting any user-saved custom props.
 */
function ensureSeededProps(): SavedMoroccanPropSpec[] {
  if (typeof window === 'undefined') {
    return [...SEEDED_MOROCCAN_PROPS_50];
  }
  try {
    const raw = window.localStorage.getItem(MOROCCAN_SAVED_PROPS_STORAGE_KEY);
    const seedFlag = window.localStorage.getItem(SEED_VERSION_KEY);

    if (!raw) {
      const seeded = [...SEEDED_MOROCCAN_PROPS_50];
      writeSavedProps(seeded);
      return seeded;
    }

    const parsed = JSON.parse(raw);
    const validExisting: SavedMoroccanPropSpec[] = Array.isArray(parsed)
      ? parsed.filter(
          (item): item is SavedMoroccanPropSpec =>
            Boolean(
              item &&
                typeof item === 'object' &&
                typeof item.id === 'string' &&
                typeof item.keyword === 'string' &&
                typeof item.geometryType === 'string' &&
                typeof item.primaryColor === 'string'
            )
        )
      : [];

    // First-time upgrade to the 50-prop pre-seeded library: merge missing catalog50 entries
    // while keeping user-customized or previously saved props on top.
    if (seedFlag !== '50_v1') {
      const existingByKeyword = new Map<string, SavedMoroccanPropSpec>();
      const customExtras: SavedMoroccanPropSpec[] = [];

      for (const item of validExisting) {
        const norm = normalizePropKeyword(item.keyword);
        existingByKeyword.set(norm, item);
        const matchesSeed = SEEDED_MOROCCAN_PROPS_50.some(
          (s) =>
            normalizePropKeyword(s.keyword) === norm ||
            (s.aliases ?? []).some((a) => normalizePropKeyword(a) === norm)
        );
        if (!matchesSeed) {
          customExtras.push(item);
        }
      }

      const mergedCatalog = SEEDED_MOROCCAN_PROPS_50.map((seedItem) => {
        const normSeed = normalizePropKeyword(seedItem.keyword);
        const prev = existingByKeyword.get(normSeed);
        if (!prev) return seedItem;
        return {
          ...seedItem,
          // Preserve user-adjusted scale/color/reuseCount if they customized it previously
          defaultScale: prev.defaultScale ?? seedItem.defaultScale,
          reuseCount: Math.max(prev.reuseCount ?? 0, seedItem.reuseCount),
          updatedAt: prev.updatedAt || seedItem.updatedAt,
        };
      });

      const merged = [...customExtras, ...mergedCatalog];
      writeSavedProps(merged);
      return merged;
    }

    return validExisting;
  } catch {
    return [...SEEDED_MOROCCAN_PROPS_50];
  }
}

/** Reads all saved + pre-seeded 50 Moroccan props from `moroccan_saved_props_v1`. */
export function loadSavedProps(): SavedMoroccanPropSpec[] {
  return ensureSeededProps();
}

/** Restores all 50 pre-seeded catalog props while keeping any custom user-added props. */
export function restoreSeededCatalog50(): SavedMoroccanPropSpec[] {
  const current = loadSavedProps();
  const customOnly = current.filter((p) => p.source !== 'catalog50');
  const existingCatalogById = new Map(
    current.filter((p) => p.source === 'catalog50').map((p) => [p.id, p])
  );
  const restored50 = SEEDED_MOROCCAN_PROPS_50.map((seed) => {
    const prev = existingCatalogById.get(seed.id);
    return prev ? { ...seed, reuseCount: prev.reuseCount } : seed;
  });
  const next = [...customOnly, ...restored50];
  writeSavedProps(next);
  return next;
}

function matchSpecInList(
  list: readonly SavedMoroccanPropSpec[],
  rawKeyword: string
): SavedMoroccanPropSpec | null {
  const rawLower = rawKeyword.toLowerCase().trim();
  const norm = normalizePropKeyword(rawKeyword);
  if (!norm && !rawLower) return null;

  // 1. Exact canonical keyword or raw alias match (prioritize custom user props first if present)
  for (const p of list) {
    if (p.keyword === rawLower || normalizePropKeyword(p.keyword) === norm) {
      return p;
    }
  }
  // 2. Exact alias match (e.g. "aubergine" -> "eggplant", "maticha" -> "tomato", "pan" -> "skillet")
  for (const p of list) {
    if (p.aliases && p.aliases.length > 0) {
      for (const alias of p.aliases) {
        const aLower = alias.toLowerCase().trim();
        if (aLower === rawLower || normalizePropKeyword(aLower) === norm) {
          return p;
        }
      }
    }
  }
  // 3. Label match
  for (const p of list) {
    if (normalizePropKeyword(p.label) === norm) {
      return p;
    }
  }
  return null;
}

/**
 * Queries the Saved Prop Library (user-saved props + 50 pre-seeded Moroccan props)
 * by canonical keyword, label, or synonym alias (e.g. "aubergine" -> "eggplant",
 * "coriander" -> "cilantro", "ground beef" -> "kefta_meatball", "maticha" -> "tomato", "pan" -> "skillet").
 */
export function findSavedPropByKeyword(rawKeyword: string): SavedMoroccanPropSpec | null {
  const all = loadSavedProps();
  return matchSpecInList(all, rawKeyword);
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Scans a full recipe line against the Saved Prop Library + 50-Prop Catalog aliases
 * using longest-phrase-first word-boundary matching so multi-word culinary phrases
 * ("ground beef", "preserved lemon", "bell pepper", "tomato sauce", "olive oil",
 * "green olives", "black olives", "red onion", "white onion", "feta cheese",
 * "chicken thigh", "beef chunk", "mint leaves", "tea glass", "wooden spoon")
 * resolve cleanly before single-word fallbacks.
 */
export function findSavedPropsInText(
  recipeLine: string,
  options?: { excludeCategories?: MoroccanPropCategory[] }
): SavedMoroccanPropSpec[] {
  const lower = recipeLine.toLowerCase();
  const all = loadSavedProps();
  const excluded = new Set(options?.excludeCategories ?? []);

  // Build candidate phrase table sorted longest-phrase-first so specific multi-word
  // aliases win over generic single words (e.g. "preserved lemon" before "lemon",
  // "bell pepper" before "pepper", "ground beef" before "beef", "red onion" before "onion").
  const candidates: Array<{ phrase: string; spec: SavedMoroccanPropSpec; isCustom: boolean }> = [];
  for (const spec of all) {
    if (spec.category && excluded.has(spec.category)) continue;
    const isCustom = spec.source !== 'catalog50';
    const phrases = new Set<string>();
    phrases.add(spec.keyword.replace(/_/g, ' ').toLowerCase());
    if (spec.aliases) {
      for (const a of spec.aliases) {
        const trimmed = a.toLowerCase().trim();
        if (trimmed.length >= 2) phrases.add(trimmed);
      }
    }
    for (const phrase of phrases) {
      candidates.push({ phrase, spec, isCustom });
    }
  }

  candidates.sort((a, b) => {
    if (b.phrase.length !== a.phrase.length) return b.phrase.length - a.phrase.length;
    if (a.isCustom !== b.isCustom) return a.isCustom ? -1 : 1;
    return 0;
  });

  // Track character spans already matched so "preserved lemon" does not also trigger "lemon"
  // and "red onion" does not also trigger "white onion" or duplicate "onion".
  const claimedSpans: Array<[number, number]> = [];
  const matchedSpecs: SavedMoroccanPropSpec[] = [];
  const matchedIds = new Set<string>();

  for (const cand of candidates) {
    if (matchedIds.has(cand.spec.id)) continue;
    const re = new RegExp(`\\b${escapeRegExp(cand.phrase)}\\b`, 'i');
    const m = re.exec(lower);
    if (!m) continue;
    const start = m.index;
    const end = start + m[0].length;
    const overlaps = claimedSpans.some(([s, e]) => start < e && end > s);
    if (overlaps) continue;

    claimedSpans.push([start, end]);
    matchedIds.add(cand.spec.id);
    matchedSpecs.push(cand.spec);
  }

  return matchedSpecs;
}

/** Saves or updates a procedural prop spec in `moroccan_saved_props_v1`. */
export function upsertSavedProp(input: UpsertSavedPropInput): SavedMoroccanPropSpec {
  const keyword = normalizePropKeyword(input.keyword);
  const foodState = input.foodState ?? 'whole';
  const defaults = getDefaultMaterialParamsForPropKind(input.geometryType, keyword, foodState);
  const all = loadSavedProps();
  const existingIdx = all.findIndex(
    (p) =>
      p.keyword === keyword ||
      normalizePropKeyword(p.keyword) === keyword ||
      (p.aliases ?? []).some((a) => normalizePropKeyword(a) === keyword)
  );
  const now = new Date().toISOString();

  if (existingIdx >= 0) {
    const existing = all[existingIdx];
    const updated: SavedMoroccanPropSpec = {
      ...existing,
      label: input.label?.trim() || existing.label,
      category: input.category ?? existing.category,
      archetype: input.archetype ?? existing.archetype,
      aliases: input.aliases ?? existing.aliases,
      geometryType: input.geometryType,
      primaryColor: input.primaryColor ?? existing.primaryColor,
      secondaryColor: input.secondaryColor ?? existing.secondaryColor,
      roughness: input.roughness ?? existing.roughness,
      clearcoat: input.clearcoat ?? existing.clearcoat,
      bumpScale: input.bumpScale ?? existing.bumpScale,
      bumpSeed: input.bumpSeed ?? existing.bumpSeed,
      defaultScale: Math.max(0.5, Math.min(1.5, input.defaultScale ?? existing.defaultScale)),
      foodState: input.foodState ?? existing.foodState,
      supportsStates: input.supportsStates ?? existing.supportsStates,
      previewSurface: input.previewSurface ?? existing.previewSurface,
      geometrySummary: input.geometrySummary ?? existing.geometrySummary,
      source: input.source ?? existing.source,
      updatedAt: now,
    };
    const next = [...all];
    next[existingIdx] = updated;
    writeSavedProps(next);
    return updated;
  }

  const created: SavedMoroccanPropSpec = {
    id: `mprop_${keyword.replace(/[^a-z0-9]+/g, '_')}_${Date.now().toString(36)}`,
    keyword,
    label: input.label?.trim() || toDisplayLabel(keyword),
    category: input.category ?? 'vegetables_aromatics',
    archetype: input.archetype,
    aliases: input.aliases ?? [keyword],
    geometryType: input.geometryType,
    primaryColor: input.primaryColor ?? defaults.primaryColor,
    secondaryColor: input.secondaryColor ?? defaults.secondaryColor,
    roughness: input.roughness ?? defaults.roughness,
    clearcoat: input.clearcoat ?? defaults.clearcoat,
    bumpScale: input.bumpScale ?? defaults.bumpScale,
    bumpSeed: input.bumpSeed ?? hashKeywordSeed(keyword),
    defaultScale: Math.max(0.5, Math.min(1.5, input.defaultScale ?? 1.0)),
    foodState,
    supportsStates: input.supportsStates ?? ['whole', 'diced', 'simmering'],
    previewSurface: input.previewSurface ?? 'board',
    geometrySummary: input.geometrySummary ?? 'Parametric beveled organic stop-motion mesh',
    source: input.source ?? 'compiler',
    reuseCount: 0,
    createdAt: now,
    updatedAt: now,
  };

  writeSavedProps([created, ...all]);
  return created;
}

/** Increments reuse counter when an existing saved or catalog prop is automatically reused on compile. */
export function recordSavedPropReuse(rawKeyword: string): SavedMoroccanPropSpec | null {
  const norm = normalizePropKeyword(rawKeyword);
  if (!norm) return null;
  const all = loadSavedProps();
  const matched = matchSpecInList(all, rawKeyword);
  if (!matched) return null;
  const idx = all.findIndex((p) => p.id === matched.id);
  if (idx < 0) return null;
  const next = [...all];
  next[idx] = {
    ...next[idx],
    reuseCount: (next[idx].reuseCount ?? 0) + 1,
    updatedAt: new Date().toISOString(),
  };
  writeSavedProps(next);
  return next[idx];
}

/** Deletes a saved prop by ID from `moroccan_saved_props_v1` and returns the remaining list. */
export function deleteSavedProp(id: string): SavedMoroccanPropSpec[] {
  const next = loadSavedProps().filter((p) => p.id !== id);
  writeSavedProps(next);
  return next;
}

/** Clears custom props or resets all props in `moroccan_saved_props_v1`. */
export function clearSavedProps(): void {
  writeSavedProps([]);
}

/**
 * Generates a deterministic 96×96 tactile preview swatch data URL illustrating
 * the saved prop's silhouette archetype, colors, clay bump grain, and clearcoat glint.
 */
export function renderSavedPropPreviewDataUrl(spec: SavedMoroccanPropSpec): string {
  if (typeof document === 'undefined') return '';
  const size = 96;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const bg = ctx.createRadialGradient(
    size * 0.42,
    size * 0.36,
    6,
    size * 0.5,
    size * 0.5,
    size * 0.68
  );
  bg.addColorStop(0, spec.previewSurface === 'burner' ? '#2c1f17' : '#2c2219');
  bg.addColorStop(1, '#110d0a');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);

  // Contact shadow
  ctx.save();
  ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
  ctx.beginPath();
  ctx.ellipse(size * 0.5, size * 0.76, size * 0.32, size * 0.09, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  const rand = mulberry32(spec.bumpSeed || 409);

  const drawLobe = (cx: number, cy: number, rx: number, ry: number, color = spec.primaryColor) => {
    ctx.save();
    ctx.beginPath();
    const pts = 20;
    for (let i = 0; i <= pts; i++) {
      const a = (i / pts) * Math.PI * 2;
      const wobble = 1 + 0.08 * Math.sin(a * 3 + spec.bumpSeed) + 0.04 * Math.cos(a * 5);
      const px = cx + Math.cos(a) * rx * wobble;
      const py = cy + Math.sin(a) * ry * wobble;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();

    const grad = ctx.createRadialGradient(
      cx - rx * 0.3,
      cy - ry * 0.3,
      rx * 0.08,
      cx,
      cy,
      Math.max(rx, ry) * 1.18
    );
    grad.addColorStop(0, color);
    grad.addColorStop(0.76, color);
    grad.addColorStop(1, '#1c120d');
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.clip();
    const grainCount = Math.round(14 + spec.bumpScale * 6500);
    for (let g = 0; g < grainCount; g++) {
      const gx = cx + (rand() - 0.5) * rx * 2.1;
      const gy = cy + (rand() - 0.5) * ry * 2.1;
      const gr = 0.7 + rand() * 1.6;
      ctx.fillStyle =
        g % 4 === 0 && spec.secondaryColor
          ? `${spec.secondaryColor}bb`
          : rand() > 0.5
          ? 'rgba(255, 234, 204, 0.14)'
          : 'rgba(22, 12, 8, 0.18)';
      ctx.beginPath();
      ctx.arc(gx, gy, gr, 0, Math.PI * 2);
      ctx.fill();
    }

    const gloss = Math.min(1, spec.clearcoat * 0.78 + (1 - spec.roughness) * 0.42);
    if (gloss > 0.12) {
      ctx.fillStyle = `rgba(255, 240, 215, ${(gloss * 0.56).toFixed(2)})`;
      ctx.beginPath();
      ctx.ellipse(
        cx - rx * 0.28,
        cy - ry * 0.28,
        rx * 0.34,
        ry * 0.16,
        -0.55,
        0,
        Math.PI * 2
      );
      ctx.fill();
    }
    ctx.restore();
  };

  const arch = spec.archetype;
  if (arch === 'tagine') {
    // Conical terracotta tagine silhouette
    ctx.fillStyle = spec.primaryColor;
    ctx.beginPath();
    ctx.moveTo(48, 16);
    ctx.quadraticCurveTo(64, 42, 76, 62);
    ctx.lineTo(20, 62);
    ctx.quadraticCurveTo(32, 42, 48, 16);
    ctx.closePath();
    ctx.fill();
    drawLobe(48, 66, 30, 10, spec.secondaryColor ?? spec.primaryColor);
  } else if (arch === 'tea_glass') {
    // Moroccan ribbed tea glass with amber tea & gold filigree band
    ctx.fillStyle = 'rgba(235, 245, 255, 0.22)';
    ctx.strokeStyle = 'rgba(245, 210, 120, 0.78)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(31, 20);
    ctx.lineTo(65, 20);
    ctx.lineTo(59, 74);
    ctx.lineTo(37, 74);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = spec.primaryColor;
    ctx.beginPath();
    ctx.moveTo(34, 38);
    ctx.lineTo(62, 38);
    ctx.lineTo(58, 72);
    ctx.lineTo(38, 72);
    ctx.closePath();
    ctx.fill();
  } else if (
    arch === 'cumin' ||
    arch === 'paprika' ||
    arch === 'turmeric' ||
    arch === 'cinnamon' ||
    arch === 'ginger_powder' ||
    arch === 'couscous_mound'
  ) {
    // Conical mound + bowl rim
    ctx.fillStyle = spec.primaryColor;
    ctx.beginPath();
    ctx.moveTo(48, 22);
    ctx.quadraticCurveTo(68, 48, 74, 62);
    ctx.lineTo(22, 62);
    ctx.quadraticCurveTo(28, 48, 48, 22);
    ctx.closePath();
    ctx.fill();
    drawLobe(48, 64, 28, 9, arch === 'couscous_mound' ? spec.secondaryColor ?? '#d9ad4e' : '#e8dec8');
  } else if (arch === 'olive_oil' || arch === 'honey') {
    // Glossy amber pour stream + pool
    drawLobe(48, 66, 26, 9, spec.primaryColor);
    ctx.strokeStyle = spec.primaryColor;
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(36, 16);
    ctx.quadraticCurveTo(54, 34, 48, 64);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,244,210,0.55)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(38, 18);
    ctx.quadraticCurveTo(52, 35, 47, 60);
    ctx.stroke();
  } else if (arch === 'egg') {
    drawLobe(48, 56, 28, 18, spec.secondaryColor ?? '#fbf7ee');
    drawLobe(48, 53, 13, 11, spec.primaryColor);
  } else if (arch === 'shrimp') {
    ctx.strokeStyle = spec.primaryColor;
    ctx.lineWidth = 14;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(48, 52, 20, Math.PI * 0.15, Math.PI * 1.45);
    ctx.stroke();
  } else if (arch === 'olives_green' || arch === 'olives_black' || arch === 'chickpeas' || arch === 'lentils' || arch === 'rice_grains') {
    const coords = [
      [-14, -8, 10, 8],
      [10, -10, 10, 8],
      [-4, 4, 11, 8],
      [16, 4, 10, 8],
      [-14, 12, 9, 7],
      [6, 14, 10, 7],
    ];
    for (const [ox, oy, rx, ry] of coords) {
      drawLobe(48 + ox, 50 + oy, rx, ry);
    }
  } else if (spec.foodState === 'diced') {
    const offsets = [
      [-14, -6, 13, 11],
      [12, -8, 12, 11],
      [0, 8, 14, 11],
      [-12, 12, 10, 9],
      [14, 10, 11, 9],
    ];
    for (const [ox, oy, rx, ry] of offsets) {
      drawLobe(size * 0.5 + ox, size * 0.52 + oy, rx, ry);
    }
  } else {
    drawLobe(size * 0.46, size * 0.52, 24, 20);
    if (spec.secondaryColor) {
      drawLobe(size * 0.65, size * 0.58, 13, 11, spec.secondaryColor);
    }
  }

  return canvas.toDataURL('image/png');
}
