import type { FlowLayerRole } from './flowPackClient';

export type FlowClassifiedKind = 'layer' | 'depth' | 'normal';

export interface FlowLayerVisualHints {
  opaqueRatio: number; // 0..1 fraction of pixels with alpha >= 40
  widthCoverage: number; // 0..1 horizontal bounding span of opaque pixels
  heightCoverage: number; // 0..1 vertical bounding span of opaque pixels
  bottomHeavyScore: number; // 0..1 fraction of opaque pixels in lower 55% of frame
  avgSaturation: number; // 0..1
  lumStdDev: number; // 0..0.5
  normalBlueRatio: number; // 0..1 fraction of opaque pixels matching tangent-space normal map signature
}

export interface FlowLayerClassification {
  kind: FlowClassifiedKind;
  role: FlowLayerRole;
  reason: 'filename' | 'pixels' | 'fallback';
}

/**
 * Strict Z-order rank enforced inside every Flow Pack:
 * background -> midground -> foreground -> hero_cutout -> depth -> normal
 */
export const STRICT_FLOW_Z_ORDER: Record<FlowLayerRole | 'depth' | 'normal', number> = {
  background: 0,
  midground: 1,
  foreground: 2,
  hero_cutout: 3,
  depth: 4,
  normal: 5,
};

export function getFlowItemZOrderRank(kind: FlowClassifiedKind, role: FlowLayerRole): number {
  if (kind === 'depth') return STRICT_FLOW_Z_ORDER.depth;
  if (kind === 'normal') return STRICT_FLOW_Z_ORDER.normal;
  return STRICT_FLOW_Z_ORDER[role] ?? 1;
}

/**
 * Sorts pack items in strict Z-order:
 * `background -> midground -> foreground -> hero_cutout -> depth -> normal`
 * preserving relative order for ties.
 */
export function sortFlowItemsStrictZOrder<
  T extends { kind: FlowClassifiedKind; role: FlowLayerRole; safeName?: string }
>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    const rankDiff = getFlowItemZOrderRank(a.kind, a.role) - getFlowItemZOrderRank(b.kind, b.role);
    if (rankDiff !== 0) return rankDiff;
    return (a.safeName ?? '').localeCompare(b.safeName ?? '');
  });
}

const FALLBACK_ROLE_CYCLE: FlowLayerRole[] = [
  'background',
  'midground',
  'foreground',
  'hero_cutout',
];

/**
 * Classifies a Google Flow image export into `(kind, role)` using filename tokens first,
 * then `<canvas>` pixel/alpha-coverage analysis when filenames are generic (e.g. `export_01.png`).
 */
export function classifyFlowLayer(
  filename: string,
  visualHints?: FlowLayerVisualHints | null,
  fallbackIndex = 0
): FlowLayerClassification {
  const lower = filename.toLowerCase();

  // 1. Explicit filename token detection (highest confidence)
  if (/(^|[^a-z])(depth|zdepth|z_map|zmap|disp|disparity)([^a-z]|$)/.test(lower)) {
    return { kind: 'depth', role: 'background', reason: 'filename' };
  }
  if (/(^|[^a-z])(normals?|nrm|norm)([^a-z]|$)/.test(lower)) {
    return { kind: 'normal', role: 'background', reason: 'filename' };
  }
  if (/(^|[^a-z])(hero|cutout|subject|character|char|nomad|figure|actor|person)([^a-z]|$)/.test(lower)) {
    return { kind: 'layer', role: 'hero_cutout', reason: 'filename' };
  }
  if (/(^|[^a-z])(fg|fore|foreground|front|overlay|frame)([^a-z]|$)/.test(lower)) {
    return { kind: 'layer', role: 'foreground', reason: 'filename' };
  }
  if (/(^|[^a-z])(mid|midground|middle|dune|dunes|rocks?|arch|wall)([^a-z]|$)/.test(lower)) {
    return { kind: 'layer', role: 'midground', reason: 'filename' };
  }
  if (/(^|[^a-z])(bg|back|background|backdrop|sky|horizon|layer[-_]?0)([^a-z]|$)/.test(lower)) {
    return { kind: 'layer', role: 'background', reason: 'filename' };
  }

  // 2. Pixel/alpha heuristic classification for generic filenames
  if (visualHints) {
    // Tangent-space normal map (blue-violet dominant, opaque full-frame)
    if (visualHints.opaqueRatio > 0.85 && visualHints.normalBlueRatio > 0.72) {
      return { kind: 'normal', role: 'background', reason: 'pixels' };
    }
    // Grayscale depth map (very low saturation, opaque full-frame, broad tonal gradient)
    if (
      visualHints.opaqueRatio > 0.9 &&
      visualHints.avgSaturation < 0.045 &&
      visualHints.lumStdDev > 0.12
    ) {
      return { kind: 'depth', role: 'background', reason: 'pixels' };
    }
    // Full-frame opaque plate -> background
    if (visualHints.opaqueRatio >= 0.86) {
      return { kind: 'layer', role: 'background', reason: 'pixels' };
    }
    // Transparent cutout layers:
    // Compact subject silhouette -> hero_cutout; wide horizon/dune band -> midground
    if (visualHints.opaqueRatio < 0.45 && visualHints.widthCoverage < 0.76) {
      return { kind: 'layer', role: 'hero_cutout', reason: 'pixels' };
    }
    if (visualHints.widthCoverage >= 0.76 || visualHints.bottomHeavyScore >= 0.62) {
      return { kind: 'layer', role: 'midground', reason: 'pixels' };
    }
    return { kind: 'layer', role: 'hero_cutout', reason: 'pixels' };
  }

  // 3. Deterministic fallback cycle
  return {
    kind: 'layer',
    role: FALLBACK_ROLE_CYCLE[fallbackIndex % FALLBACK_ROLE_CYCLE.length],
    reason: 'fallback',
  };
}

/** Extracts normalized scene stem for auxiliary depth/normal matching. */
export function normalizeFlowAssetStem(filename: string): string {
  return filename
    .toLowerCase()
    .replace(/\.(png|webp|jpe?g|svg)$/i, '')
    .replace(
      /(^|[-_.\s])(depth|zdepth|z_map|zmap|normals?|nrm|norm|bg|back|background|mid|midground|fg|foreground|hero|cutout)([-_.\s]|$)/g,
      '$1'
    )
    .replace(/[^a-z0-9]+/g, '');
}
