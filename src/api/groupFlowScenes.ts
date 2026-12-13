import { FLOW_ROLE_DEFAULTS, type FlowLayerRole } from './flowPackClient';
import {
  classifyFlowLayer,
  normalizeFlowAssetStem,
  sortFlowItemsStrictZOrder,
  type FlowClassifiedKind,
  type FlowLayerVisualHints,
} from './classifyFlowLayer';
import type { SaharaMoodId } from '../styles/sahara-nocturne/moodPresets';

export interface PaletteFingerprint {
  /** Normalized 8-bin HSL hue histogram (each bin covers 45 deg around the color wheel). */
  hueHistogram: number[];
  /** Combined 12-dim L2-normalized signature (8 hue bins + 3 luminance bands + saturation energy). */
  featureVector: number[];
  /** Dominant opaque-pixel RGB triple [0..255]. */
  dominantRgb: [number, number, number];
  /** Top 3 representative hex swatches extracted from opaque pixels. */
  swatches: [string, string, string];
  /** Warm (+1) vs Cool (-1) balance across opaque pixels. */
  warmCoolRatio: number;
  /** Mean perceived luminance [0..1] across opaque pixels. */
  avgLuminance: number;
  /** Mean HSL saturation [0..1] across opaque pixels. */
  avgSaturation: number;
  /** Mood detector sub-ratios (all 0..1). */
  ratios: {
    darkBlue: number;
    cyanHighlight: number;
    redVermilion: number;
    amberOchre: number;
    slateBlue: number;
    peachWarm: number;
  };
  /** Visual coverage metrics used for role classification. */
  visualHints: FlowLayerVisualHints;
  /** Aspect ratio inferred from natural image dimensions. */
  aspectRatioGuess: '9:16' | '16:9';
}

export interface DetectedSceneMood {
  moodId: SaharaMoodId;
  sceneName: string;
  label: string;
  badgeColor: string;
  confidence: number; // 0..1
}

export interface GroupedSceneItem {
  uid: string;
  /** Original uploaded file (never overwritten when stripping white BG). */
  rawFile: File;
  /** Resulting transparent PNG Blob after "Strip White BG" runs. */
  processedBlob?: Blob;
  /** Active display/upload file handle (always kept in sync with processedBlob ?? rawFile). */
  file: File;
  safeName: string;
  previewUrl: string;
  kind: FlowClassifiedKind;
  role: FlowLayerRole;
  zDepth: number;
  parallaxFactor: number;
  scale: number;
  offsetX: number;
  offsetY: number;
  depthFile: string;
  normalFile: string;
  fingerprint: PaletteFingerprint;
  similarityScore: number; // Cosine similarity to pack's background anchor (1.0 for anchor)
}

export interface AutoGroupedFlowPack {
  groupId: string;
  name: string;
  aspectRatio: '9:16' | '16:9';
  mood: DetectedSceneMood;
  swatches: [string, string, string];
  items: GroupedSceneItem[];
}

export const MOOD_SCENE_META: Record<
  SaharaMoodId,
  { sceneName: string; label: string; badgeColor: string; order: number }
> = {
  night_campfire: {
    sceneName: 'Night_Campfire_Scene',
    label: 'Night Campfire',
    badgeColor: '#4EE2FF',
    order: 0,
  },
  crimson_dusk: {
    sceneName: 'Crimson_Dusk_Scene',
    label: 'Crimson Dusk',
    badgeColor: '#D61A10',
    order: 1,
  },
  ochre_heat: {
    sceneName: 'Ochre_Warm_Scene',
    label: 'Ochre Heat',
    badgeColor: '#D99B52',
    order: 2,
  },
  cobalt_dawn: {
    sceneName: 'Cobalt_Horizon_Scene',
    label: 'Cobalt Dawn',
    badgeColor: '#F2B58D',
    order: 3,
  },
};

const PACK_MOOD_STORAGE_KEY = 'encre3d.flowPackMoods.v1';

export function saveFlowPackMoodTag(packId: string, moodId: SaharaMoodId): void {
  if (typeof window === 'undefined') return;
  try {
    const raw = window.localStorage.getItem(PACK_MOOD_STORAGE_KEY);
    const map: Record<string, SaharaMoodId> = raw ? (JSON.parse(raw) as Record<string, SaharaMoodId>) : {};
    map[packId] = moodId;
    window.localStorage.setItem(PACK_MOOD_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadFlowPackMoodMap(): Record<string, SaharaMoodId> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(PACK_MOOD_STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as Record<string, SaharaMoodId>;
  } catch {
    return {};
  }
}

function rgbToHex(r: number, g: number, b: number): string {
  const clampByte = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    '#' +
    [clampByte(r), clampByte(g), clampByte(b)]
      .map((c) => c.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

/** Converts RGB [0..255] to HSL: h in [0..360), s in [0..1], l in [0..1]. */
function rgbToHsl(r255: number, g255: number, b255: number): [number, number, number] {
  const r = r255 / 255;
  const g = g255 / 255;
  const b = b255 / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) * 0.5;
  const d = max - min;
  if (d < 1e-5) {
    return [0, 0, l];
  }
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === r) {
    h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
  } else if (max === g) {
    h = ((b - r) / d + 2) * 60;
  } else {
    h = ((r - g) / d + 4) * 60;
  }
  return [h % 360, s, l];
}

function normalizeVector(vec: number[]): number[] {
  let normSq = 0;
  for (let i = 0; i < vec.length; i++) normSq += vec[i] * vec[i];
  const norm = Math.sqrt(normSq);
  if (norm < 1e-7) return vec.map(() => 0);
  return vec.map((v) => v / norm);
}

/** Cosine similarity [0..1] between two non-negative normalized vectors. */
export function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    magA += a[i] * a[i];
    magB += b[i] * b[i];
  }
  const denom = Math.sqrt(magA) * Math.sqrt(magB);
  if (denom < 1e-7) return 0;
  return Math.max(0, Math.min(1, dot / denom));
}

function createNeutralFingerprint(aspectRatioGuess: '9:16' | '16:9' = '9:16'): PaletteFingerprint {
  return {
    hueHistogram: [0.125, 0.125, 0.125, 0.125, 0.125, 0.125, 0.125, 0.125],
    featureVector: normalizeVector([0.125, 0.125, 0.125, 0.125, 0.125, 0.125, 0.125, 0.125, 0.3, 0.4, 0.3, 0.2]),
    dominantRgb: [29, 53, 87],
    swatches: ['#0B1226', '#1D3557', '#4EE2FF'],
    warmCoolRatio: -0.2,
    avgLuminance: 0.3,
    avgSaturation: 0.25,
    ratios: {
      darkBlue: 0.3,
      cyanHighlight: 0.05,
      redVermilion: 0,
      amberOchre: 0,
      slateBlue: 0.3,
      peachWarm: 0,
    },
    visualHints: {
      opaqueRatio: 1,
      widthCoverage: 1,
      heightCoverage: 1,
      bottomHeavyScore: 0.5,
      avgSaturation: 0.25,
      lumStdDev: 0.15,
      normalBlueRatio: 0,
    },
    aspectRatioGuess,
  };
}

/**
 * Samples an image File onto a 32x32 offscreen `<canvas>` and extracts its opaque-pixel
 * 8-bin HSL histogram, dominant RGB swatches, warm-vs-cool balance, luminance, saturation,
 * and visual coverage hints.
 */
export async function extractImagePaletteFingerprint(file: File): Promise<PaletteFingerprint> {
  if (typeof document === 'undefined') {
    return createNeutralFingerprint();
  }

  let drawSource: CanvasImageSource | null = null;
  let naturalW = 0;
  let naturalH = 0;
  let cleanup = () => {};

  try {
    if (typeof createImageBitmap === 'function' && !/\.svg$/i.test(file.name)) {
      const bitmap = await createImageBitmap(file);
      naturalW = bitmap.width;
      naturalH = bitmap.height;
      drawSource = bitmap;
      cleanup = () => bitmap.close();
    } else {
      const url = URL.createObjectURL(file);
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Image decode failed'));
        el.src = url;
      });
      naturalW = img.naturalWidth || img.width || 512;
      naturalH = img.naturalHeight || img.height || 512;
      drawSource = img;
      cleanup = () => URL.revokeObjectURL(url);
    }
  } catch {
    return createNeutralFingerprint();
  }

  const aspectRatioGuess: '9:16' | '16:9' = naturalW > naturalH ? '16:9' : '9:16';
  const SIZE = 32;

  try {
    const canvas = document.createElement('canvas');
    canvas.width = SIZE;
    canvas.height = SIZE;
    const ctx = canvas.getContext('2d', { alpha: true, willReadFrequently: true });
    if (!ctx || !drawSource) {
      return createNeutralFingerprint(aspectRatioGuess);
    }

    ctx.clearRect(0, 0, SIZE, SIZE);
    ctx.drawImage(drawSource, 0, 0, SIZE, SIZE);
    const { data } = ctx.getImageData(0, 0, SIZE, SIZE);

    const totalPixels = SIZE * SIZE;
    let opaqueCount = 0;
    let bottomOpaqueCount = 0;
    let minX = SIZE;
    let maxX = -1;
    let minY = SIZE;
    let maxY = -1;

    const hueBins = new Array<number>(8).fill(0);
    const binRgbSum: Array<[number, number, number, number]> = Array.from({ length: 8 }, () => [0, 0, 0, 0]);

    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    let sumLum = 0;
    let sumLumSq = 0;
    let sumSat = 0;
    let warmWeight = 0;
    let coolWeight = 0;

    let lumLow = 0;
    let lumMid = 0;
    let lumHigh = 0;

    let darkBlueCount = 0;
    let cyanHighlightCount = 0;
    let redVermilionCount = 0;
    let amberOchreCount = 0;
    let slateBlueCount = 0;
    let peachWarmCount = 0;
    let normalBlueCount = 0;

    // Track darkest, mid, and brightest chromatic swatches
    let darkRgb = [11, 18, 38];
    let darkLum = 10;
    let brightRgb = [78, 226, 255];
    let brightScore = -1;

    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        const idx = (y * SIZE + x) * 4;
        const a = data[idx + 3];
        if (a < 40) continue;

        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];

        opaqueCount += 1;
        if (y >= Math.floor(SIZE * 0.45)) bottomOpaqueCount += 1;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;

        sumR += r;
        sumG += g;
        sumB += b;

        const [h, s, l] = rgbToHsl(r, g, b);
        const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;

        sumLum += lum;
        sumLumSq += lum * lum;
        sumSat += s;

        if (lum < 0.32) lumLow += 1;
        else if (lum < 0.68) lumMid += 1;
        else lumHigh += 1;

        // 8-bin hue histogram (weighted slightly toward saturated colors so silhouettes still carry palette tint)
        const bin = Math.min(7, Math.floor(((h + 22.5) % 360) / 45));
        const hueWeight = 0.22 + s * 1.15;
        hueBins[bin] += hueWeight;
        binRgbSum[bin][0] += r * hueWeight;
        binRgbSum[bin][1] += g * hueWeight;
        binRgbSum[bin][2] += b * hueWeight;
        binRgbSum[bin][3] += hueWeight;

        // Warm (red/orange/yellow/peach: 325..75 deg) vs Cool (cyan/blue/indigo: 165..285 deg)
        const chromaW = 0.15 + s;
        if (h <= 75 || h >= 325) {
          warmWeight += chromaW;
        } else if (h >= 165 && h <= 285) {
          coolWeight += chromaW;
        }

        // Tangent-space normal map check
        if (b >= 175 && b > r + 24 && b > g + 24 && Math.abs(r - 128) < 95 && Math.abs(g - 128) < 95) {
          normalBlueCount += 1;
        }

        // Mood spectral indicators
        if (h >= 198 && h <= 255 && l < 0.34 && s >= 0.16) {
          darkBlueCount += 1;
        }
        if (h >= 172 && h <= 212 && l >= 0.42 && s >= 0.35) {
          cyanHighlightCount += 1;
        }
        if ((h <= 22 || h >= 342) && s >= 0.42 && l >= 0.14 && l <= 0.68) {
          redVermilionCount += 1;
        }
        if (h > 20 && h <= 54 && s >= 0.28 && l >= 0.18 && l <= 0.78) {
          amberOchreCount += 1;
        }
        if (h >= 195 && h <= 245 && l >= 0.22 && l <= 0.62 && s >= 0.12 && s <= 0.52) {
          slateBlueCount += 1;
        }
        if (h >= 14 && h <= 46 && l >= 0.56 && s >= 0.22 && s <= 0.85) {
          peachWarmCount += 1;
        }

        if (lum < darkLum) {
          darkLum = lum;
          darkRgb = [r, g, b];
        }
        const popScore = lum * 0.6 + s * 0.7;
        if (popScore > brightScore) {
          brightScore = popScore;
          brightRgb = [r, g, b];
        }
      }
    }

    if (opaqueCount === 0) {
      return createNeutralFingerprint(aspectRatioGuess);
    }

    const avgR = sumR / opaqueCount;
    const avgG = sumG / opaqueCount;
    const avgB = sumB / opaqueCount;
    const avgLuminance = sumLum / opaqueCount;
    const avgSaturation = sumSat / opaqueCount;
    const variance = Math.max(0, sumLumSq / opaqueCount - avgLuminance * avgLuminance);
    const lumStdDev = Math.sqrt(variance);

    // Pick top dominant hue bin RGB for mid swatch
    let topBin = 0;
    for (let i = 1; i < 8; i++) {
      if (hueBins[i] > hueBins[topBin]) topBin = i;
    }
    const domBinW = binRgbSum[topBin][3];
    const midRgb: [number, number, number] =
      domBinW > 1e-4
        ? [
            binRgbSum[topBin][0] / domBinW,
            binRgbSum[topBin][1] / domBinW,
            binRgbSum[topBin][2] / domBinW,
          ]
        : [avgR, avgG, avgB];

    const normHueBins = normalizeVector(hueBins);
    const warmCoolDenom = warmWeight + coolWeight;
    const warmCoolRatio = warmCoolDenom > 1e-4 ? (warmWeight - coolWeight) / warmCoolDenom : 0;

    // 12-dim normalized feature vector: 8 hue bins (weight 1.0) + 3 lum bins (0.45) + saturation (0.35)
    const rawFeature = [
      ...normHueBins,
      (lumLow / opaqueCount) * 0.45,
      (lumMid / opaqueCount) * 0.45,
      (lumHigh / opaqueCount) * 0.45,
      avgSaturation * 0.35,
    ];

    const widthCoverage = maxX >= minX ? (maxX - minX + 1) / SIZE : 0;
    const heightCoverage = maxY >= minY ? (maxY - minY + 1) / SIZE : 0;

    return {
      hueHistogram: normHueBins,
      featureVector: normalizeVector(rawFeature),
      dominantRgb: [Math.round(avgR), Math.round(avgG), Math.round(avgB)],
      swatches: [
        rgbToHex(darkRgb[0], darkRgb[1], darkRgb[2]),
        rgbToHex(midRgb[0], midRgb[1], midRgb[2]),
        rgbToHex(brightRgb[0], brightRgb[1], brightRgb[2]),
      ],
      warmCoolRatio,
      avgLuminance,
      avgSaturation,
      ratios: {
        darkBlue: darkBlueCount / opaqueCount,
        cyanHighlight: cyanHighlightCount / opaqueCount,
        redVermilion: redVermilionCount / opaqueCount,
        amberOchre: amberOchreCount / opaqueCount,
        slateBlue: slateBlueCount / opaqueCount,
        peachWarm: peachWarmCount / opaqueCount,
      },
      visualHints: {
        opaqueRatio: opaqueCount / totalPixels,
        widthCoverage,
        heightCoverage,
        bottomHeavyScore: bottomOpaqueCount / opaqueCount,
        avgSaturation,
        lumStdDev,
        normalBlueRatio: normalBlueCount / opaqueCount,
      },
      aspectRatioGuess,
    };
  } finally {
    cleanup();
  }
}

/**
 * Auto-identifies the matching Sahara Nocturne mood and readable scene name
 * from a pack's combined palette signature.
 */
export function detectSaharaMoodFromItems(items: GroupedSceneItem[]): DetectedSceneMood {
  const colorLayers = items.filter((i) => i.kind === 'layer');
  const pool = colorLayers.length > 0 ? colorLayers : items;

  if (pool.length === 0) {
    const fallback = MOOD_SCENE_META.night_campfire;
    return {
      moodId: 'night_campfire',
      sceneName: fallback.sceneName,
      label: fallback.label,
      badgeColor: fallback.badgeColor,
      confidence: 0.5,
    };
  }

  // Weight background 2.4x so sky/atmosphere leads, while hero/midground campfire accents still register strongly
  let totalW = 0;
  let warmCool = 0;
  let avgLum = 0;
  let avgSat = 0;
  let darkBlue = 0;
  let cyanHighlight = 0;
  let redVermilion = 0;
  let amberOchre = 0;
  let slateBlue = 0;
  let peachWarm = 0;
  let maxCyan = 0;

  for (const item of pool) {
    const w = item.role === 'background' ? 2.4 : item.role === 'midground' ? 1.2 : 1.0;
    const fp = item.fingerprint;
    totalW += w;
    warmCool += fp.warmCoolRatio * w;
    avgLum += fp.avgLuminance * w;
    avgSat += fp.avgSaturation * w;
    darkBlue += fp.ratios.darkBlue * w;
    cyanHighlight += fp.ratios.cyanHighlight * w;
    redVermilion += fp.ratios.redVermilion * w;
    amberOchre += fp.ratios.amberOchre * w;
    slateBlue += fp.ratios.slateBlue * w;
    peachWarm += fp.ratios.peachWarm * w;
    maxCyan = Math.max(maxCyan, fp.ratios.cyanHighlight);
  }

  warmCool /= totalW;
  avgLum /= totalW;
  avgSat /= totalW;
  darkBlue /= totalW;
  cyanHighlight /= totalW;
  redVermilion /= totalW;
  amberOchre /= totalW;
  slateBlue /= totalW;
  peachWarm /= totalW;

  // Score each of the 4 canonical Sahara Nocturne moods
  const scores: Record<SaharaMoodId, number> = {
    // Deep dark blue + cyan highlight -> night_campfire
    night_campfire:
      darkBlue * 2.2 +
      (cyanHighlight * 2.6 + maxCyan * 1.4) +
      Math.max(0, 0.42 - avgLum) * 1.35 +
      Math.max(0, -warmCool) * 0.75,

    // High red/vermilion saturation -> crimson_dusk
    crimson_dusk:
      redVermilion * 3.4 +
      Math.max(0, warmCool) * 0.65 +
      (redVermilion > 0.14 ? avgSat * 0.9 : 0),

    // Warm amber/gold/ochre -> ochre_heat
    ochre_heat:
      amberOchre * 3.0 +
      Math.max(0, warmCool) * 0.95 +
      Math.max(0, avgLum - 0.25) * 0.45 -
      redVermilion * 0.9,

    // Dusty slate blue + warm peach -> cobalt_dawn
    cobalt_dawn:
      slateBlue * 2.1 +
      peachWarm * 2.7 +
      (slateBlue > 0.08 && peachWarm > 0.05 ? 0.65 : 0) +
      Math.max(0, 0.65 - avgSat) * 0.35 +
      Math.max(0, avgLum - 0.32) * 0.55 -
      darkBlue * 0.55,
  };

  let bestMood: SaharaMoodId = 'night_campfire';
  let bestScore = -Infinity;
  let secondScore = -Infinity;

  for (const moodId of Object.keys(scores) as SaharaMoodId[]) {
    const s = scores[moodId];
    if (s > bestScore) {
      secondScore = bestScore;
      bestScore = s;
      bestMood = moodId;
    } else if (s > secondScore) {
      secondScore = s;
    }
  }

  const margin = Math.max(0, bestScore - Math.max(0, secondScore));
  const confidence = Math.max(0.45, Math.min(0.99, 0.55 + margin * 0.45));
  const meta = MOOD_SCENE_META[bestMood];

  return {
    moodId: bestMood,
    sceneName: meta.sceneName,
    label: meta.label,
    badgeColor: meta.badgeColor,
    confidence,
  };
}

/** Auto-pairs depth and normal maps inside a single grouped scene pack. */
export function autoPairAuxMapsInPack(
  items: GroupedSceneItem[],
  preserveOrder = false
): GroupedSceneItem[] {
  const next = items.map((item) => ({ ...item, depthFile: '', normalFile: '' }));
  const layers = next.filter((i) => i.kind === 'layer');
  if (layers.length === 0) return preserveOrder ? next : sortFlowItemsStrictZOrder(next);

  const findTarget = (auxName: string, field: 'depthFile' | 'normalFile'): GroupedSceneItem | null => {
    const auxStem = normalizeFlowAssetStem(auxName);
    if (auxStem.length > 0) {
      const stemMatch = layers.find((l) => {
        if (l[field]) return false;
        const lStem = normalizeFlowAssetStem(l.safeName);
        return lStem.length > 0 && (lStem === auxStem || lStem.includes(auxStem) || auxStem.includes(lStem));
      });
      if (stemMatch) return stemMatch;
    }
    return layers.find((l) => !l[field]) ?? null;
  };

  for (const item of next) {
    if (item.kind === 'depth') {
      const target = findTarget(item.safeName, 'depthFile');
      if (target) target.depthFile = item.safeName;
    } else if (item.kind === 'normal') {
      const target = findTarget(item.safeName, 'normalFile');
      if (target) target.normalFile = item.safeName;
    }
  }

  return preserveOrder ? next : sortFlowItemsStrictZOrder(next);
}

/** Recomputes mood & swatches after a user edits a pack, optionally preserving exact layer order. */
export function refreshPackMetadata(
  pack: AutoGroupedFlowPack,
  preserveCustomName = false,
  preserveOrder = true
): AutoGroupedFlowPack {
  const pairedAndSorted = autoPairAuxMapsInPack(pack.items, preserveOrder);
  const mood = detectSaharaMoodFromItems(pairedAndSorted);
  const anchor = pairedAndSorted.find((i) => i.role === 'background' && i.kind === 'layer') ?? pairedAndSorted[0];
  const swatches: [string, string, string] = anchor
    ? anchor.fingerprint.swatches
    : pack.swatches;

  return {
    ...pack,
    items: pairedAndSorted,
    mood,
    swatches,
    name: preserveCustomName && pack.name.trim() ? pack.name : mood.sceneName,
  };
}

/**
 * Clusters a batch of analyzed Flow PNGs into distinct scene packs by matching each
 * `midground` / `foreground` / `hero_cutout` / auxiliary map to the `background` anchor
 * with the highest color-histogram cosine similarity.
 *
 * Also auto-tags each pack's Sahara Nocturne Mood + readable name and sorts layers in strict
 * Z-order (`background -> midground -> foreground -> hero_cutout -> depth -> normal`).
 */
export function groupFlowItemsIntoScenePacks(
  rawItems: Array<Omit<GroupedSceneItem, 'kind' | 'role' | 'similarityScore'>>
): AutoGroupedFlowPack[] {
  if (rawItems.length === 0) return [];

  // 1. Classify every dropped item using filename tokens + 32x32 pixel visual hints
  const classified: GroupedSceneItem[] = rawItems.map((item, idx) => {
    const cls = classifyFlowLayer(item.safeName, item.fingerprint.visualHints, idx);
    const defaults = FLOW_ROLE_DEFAULTS[cls.role];
    return {
      ...item,
      kind: cls.kind,
      role: cls.role,
      zDepth: defaults.zDepth,
      parallaxFactor: defaults.parallaxFactor,
      similarityScore: 1,
    };
  });

  // 2. Identify background anchors (each distinct background starts a scene pack)
  let anchors = classified.filter((i) => i.kind === 'layer' && i.role === 'background');

  // If no explicit/full-frame background exists, pick cluster seeds by distinct palette cosine distance
  if (anchors.length === 0) {
    const colorLayers = classified.filter((i) => i.kind === 'layer');
    const sortedByOpacity = [...(colorLayers.length > 0 ? colorLayers : classified)].sort(
      (a, b) => b.fingerprint.visualHints.opaqueRatio - a.fingerprint.visualHints.opaqueRatio
    );
    const paletteSeeds: GroupedSceneItem[] = [];
    for (const cand of sortedByOpacity) {
      const fitsExisting = paletteSeeds.some(
        (seed) =>
          cosineSimilarity(cand.fingerprint.featureVector, seed.fingerprint.featureVector) >= 0.76
      );
      if (!fitsExisting) {
        cand.role = 'background';
        cand.zDepth = FLOW_ROLE_DEFAULTS.background.zDepth;
        cand.parallaxFactor = FLOW_ROLE_DEFAULTS.background.parallaxFactor;
        paletteSeeds.push(cand);
      }
    }
    anchors = paletteSeeds.length > 0 ? paletteSeeds : [classified[0]];
  }

  // 3. Assign every non-anchor item to the background anchor with the highest color-histogram cosine similarity
  const buckets = new Map<string, GroupedSceneItem[]>();
  for (const anchor of anchors) {
    anchor.similarityScore = 1.0;
    buckets.set(anchor.uid, [anchor]);
  }

  const anchorSet = new Set(anchors.map((a) => a.uid));

  for (const item of classified) {
    if (anchorSet.has(item.uid)) continue;

    let bestAnchor = anchors[0];
    let bestScore = -1;
    const itemStem = normalizeFlowAssetStem(item.safeName);

    for (const anchor of anchors) {
      // Combine 8-bin hue cosine similarity (65%) + 12-dim full palette cosine similarity (35%)
      const hueCos = cosineSimilarity(
        item.fingerprint.hueHistogram,
        anchor.fingerprint.hueHistogram
      );
      const fullCos = cosineSimilarity(
        item.fingerprint.featureVector,
        anchor.fingerprint.featureVector
      );
      let score = hueCos * 0.65 + fullCos * 0.35;

      // For grayscale depth/normal maps (or matching scene prefixes like `s2_hero.png` & `s2_bg.png`),
      // boost matching filename stems cleanly
      const anchorStem = normalizeFlowAssetStem(anchor.safeName);
      if (
        itemStem.length >= 2 &&
        anchorStem.length >= 2 &&
        (itemStem === anchorStem ||
          itemStem.startsWith(anchorStem) ||
          anchorStem.startsWith(itemStem))
      ) {
        score += item.kind !== 'layer' ? 0.85 : 0.22;
      }

      if (score > bestScore) {
        bestScore = score;
        bestAnchor = anchor;
      }
    }

    item.similarityScore = Math.max(0, Math.min(1, bestScore));
    buckets.get(bestAnchor.uid)?.push(item);
  }

  // 4. Assemble packs, enforce strict Z-order, detect Sahara Nocturne mood & assign clean names
  const rawPacks: AutoGroupedFlowPack[] = anchors.map((anchor, idx) => {
    const members = buckets.get(anchor.uid) ?? [anchor];
    const pairedAndSorted = autoPairAuxMapsInPack(members);
    const mood = detectSaharaMoodFromItems(pairedAndSorted);
    return {
      groupId: `group-${Date.now().toString(36)}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      name: mood.sceneName,
      aspectRatio: anchor.fingerprint.aspectRatioGuess,
      mood,
      swatches: anchor.fingerprint.swatches,
      items: pairedAndSorted,
    };
  });

  // Sort packs in canonical narrative mood progression (night_campfire -> crimson_dusk -> ochre_heat -> cobalt_dawn)
  rawPacks.sort((a, b) => {
    const orderDiff = MOOD_SCENE_META[a.mood.moodId].order - MOOD_SCENE_META[b.mood.moodId].order;
    if (orderDiff !== 0) return orderDiff;
    return a.items[0]?.safeName.localeCompare(b.items[0]?.safeName ?? '') ?? 0;
  });

  // Deduplicate scene names cleanly when multiple packs share a mood (e.g., Night_Campfire_Scene_2)
  const nameCounts = new Map<string, number>();
  return rawPacks.map((pack) => {
    const base = pack.name;
    const count = (nameCounts.get(base) ?? 0) + 1;
    nameCounts.set(base, count);
    return {
      ...pack,
      name: count === 1 ? base : `${base}_${count}`,
    };
  });
}
