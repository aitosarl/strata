import * as THREE from 'three';
import type { CharacterSpec } from '../types/story3d';
import {
  buildStyledCharacterInternal,
  disposeCharacterGroup,
} from '../scene3d/characterStyleSystem';
import {
  LINEUP_CHARACTER_STYLE_IDS,
  getCharacterStyleQaWarnings,
  resolveCharacterStyle,
  type CharacterStyle,
} from '../scene3d/characterStyleProfiles';
import type { StyleQaGateResult } from '../styles/stylePlugin';

export interface CharacterMeshAuditRow {
  actorId: string;
  meshName: string;
  styleId: string;
  expectedStyleId: string;
  matchesStyle: boolean;
  materialType: string;
  materialUuid: string;
  paletteRole: string;
  geometryHash: string;
}

export interface CharacterStyleAuditReport {
  expectedStyleId: string;
  totalActors: number;
  totalMeshes: number;
  mismatchedMeshes: number;
  matchRatio: number;
  qaWarnings: string[];
  rows: CharacterMeshAuditRow[];
}

export interface PairwiseDistinctionResult {
  styleA: string;
  styleB: string;
  silhouetteEdgeDiff: number;
  colorHistDiff: number;
  ssimDiff: number;
  combinedScore: number;
}

export interface CharacterQaSuiteReport {
  passed: boolean;
  gates: StyleQaGateResult[];
  closestPair: PairwiseDistinctionResult | null;
  minPairwiseDistinction: number;
  warnings: string[];
}

/** Default canonical investigator spec used for Character Lineup & QA checks. */
export const DEFAULT_LINEUP_CHARACTER_SPEC: CharacterSpec = {
  id: 'lineup-investigator',
  role: 'investigator',
  outfitPieces: ['trench_coat', 'storm_lapels', 'waist_belt', 'trousers', 'boots'],
  headwear: 'fedora',
  heldProps: ['lantern'],
  build: 'broad',
  poseSet: 'standing',
  paletteRoles: {
    primary: 'primary',
    secondary: 'secondary',
    accent: 'accent',
    skin: 'skin',
    hair: 'hair',
  },
  seed: 202612,
};

/**
 * Audits every live mesh under `actorsRoot`, listing styleId, material type, palette role,
 * and geometry hash, and flagging any mismatch against `expectedStyleId`.
 */
export function auditStageCharacters(
  actorsRoot: THREE.Object3D,
  expectedStyleId: string
): CharacterStyleAuditReport {
  const { style: resolvedExpected } = resolveCharacterStyle(expectedStyleId);
  const rows: CharacterMeshAuditRow[] = [];
  const actorIds = new Set<string>();
  let mismatchedMeshes = 0;

  actorsRoot.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh) && !(obj instanceof THREE.LineSegments)) return;
    const actorId = String(obj.userData?.characterSpecId ?? 'unknown');
    if (actorId !== 'unknown') actorIds.add(actorId);
    const meshStyleId = String(obj.userData?.styleId ?? 'MISSING');
    const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
    const matStyleId = String(mat?.userData?.styleId ?? 'MISSING');
    const matches =
      meshStyleId === resolvedExpected.id &&
      (matStyleId === resolvedExpected.id || obj.userData?.paletteRole === 'shadow');
    if (!matches) mismatchedMeshes++;

    // Walk up for geometryHash stamped on actor root
    let p: THREE.Object3D | null = obj;
    let geometryHash = 'n/a';
    while (p) {
      if (p.userData?.geometryHash) {
        geometryHash = String(p.userData.geometryHash);
        break;
      }
      p = p.parent;
    }

    rows.push({
      actorId,
      meshName: obj.name || obj.type,
      styleId: meshStyleId,
      expectedStyleId: resolvedExpected.id,
      matchesStyle: matches,
      materialType: mat?.type ?? 'none',
      materialUuid: mat?.uuid ?? 'none',
      paletteRole: String(obj.userData?.paletteRole ?? 'unknown'),
      geometryHash,
    });
  });

  const totalMeshes = rows.length;
  const matchRatio =
    totalMeshes === 0 ? 1.0 : Number(((totalMeshes - mismatchedMeshes) / totalMeshes).toFixed(4));

  return {
    expectedStyleId: resolvedExpected.id,
    totalActors: actorIds.size,
    totalMeshes,
    mismatchedMeshes,
    matchRatio,
    qaWarnings: getCharacterStyleQaWarnings(),
    rows,
  };
}

interface SyntheticCharacterRaster {
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
  edgeMap: Float32Array;
  luma: Float32Array;
  colorHist: Float32Array;
}

function hexToRgb(hex: number): [number, number, number] {
  return [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
}

/**
 * Deterministic 96x128 orthographic software rasterizer of a built Three.js character Group.
 * Projects every mesh bounding box + shading/outline/palette signature into an RGBA buffer
 * so pairwise silhouette edge-map, color-histogram, SSIM, and headless PNG lineups work
 * identically in both Node CI and Browser UI without needing a second WebGLRenderer.
 */
export function rasterizeStyledCharacterCard(
  spec: CharacterSpec,
  styleId: string,
  width = 96,
  height = 128
): SyntheticCharacterRaster {
  const built = buildStyledCharacterInternal(spec, styleId, spec.seed, {
    projection: 'ortho',
  });
  built.root.updateMatrixWorld(true);

  const style: CharacterStyle = built.style;
  const rgba = new Uint8ClampedArray(width * height * 4);
  const depthBuf = new Float32Array(width * height).fill(-1e9);

  // Neutral dark studio backdrop for fair fixed-lighting lineup comparison
  for (let i = 0; i < width * height; i++) {
    rgba[i * 4 + 0] = 20;
    rgba[i * 4 + 1] = 24;
    rgba[i * 4 + 2] = 34;
    rgba[i * 4 + 3] = 255;
  }

  const box = new THREE.Box3();
  const minY = -0.05;
  const maxY = 2.15;
  const halfX = 0.85;

  const projectX = (wx: number) => Math.round(((wx + halfX) / (2 * halfX)) * (width - 1));
  const projectY = (wy: number) => Math.round((1 - (wy - minY) / (maxY - minY)) * (height - 1));

  const meshList: THREE.Mesh[] = [];
  built.root.traverse((obj) => {
    if (
      obj instanceof THREE.Mesh &&
      obj.visible &&
      obj.userData?.paletteRole !== 'shadow' &&
      obj.userData?.paletteRole !== 'outline'
    ) {
      meshList.push(obj);
    }
  });

  const rimRgb = hexToRgb(style.rimLightResponse.colorHex);
  const rimStr = style.rimLightResponse.strength;
  const hasOutline = style.outlineRule.enabled;
  const outlinePx = hasOutline ? Math.max(1, Math.round(style.outlineRule.width * 55)) : 0;
  const outlineRgb = hexToRgb(style.outlineRule.color ?? 0x0a0a0c);

  for (const m of meshList) {
    box.setFromObject(m);
    if (box.isEmpty()) continue;

    // 3/4 view slight yaw projection so Z depth (like paper_cutout flatness) reads visually
    const x0 = Math.max(0, Math.min(width - 1, projectX(box.min.x * 0.94 + box.min.z * 0.28)));
    const x1 = Math.max(0, Math.min(width - 1, projectX(box.max.x * 0.94 + box.max.z * 0.28)));
    const y0 = Math.max(0, Math.min(height - 1, projectY(box.max.y)));
    const y1 = Math.max(0, Math.min(height - 1, projectY(box.min.y)));
    const zCenter = (box.min.z + box.max.z) * 0.5;

    const mat = m.material as THREE.MeshStandardMaterial | THREE.MeshToonMaterial;
    const baseHex = mat?.color ? mat.color.getHex() : style.paletteMap.primary;
    const [br, bg, bb] = hexToRgb(baseHex);
    const isEmissive = m.userData?.paletteRole === 'emissive';

    for (let py = y0; py <= y1; py++) {
      const vFrac = y1 > y0 ? (py - y0) / (y1 - y0) : 0.5;
      for (let px = x0; px <= x1; px++) {
        const uFrac = x1 > x0 ? (px - x0) / (x1 - x0) : 0.5;
        const idx = py * width + px;
        if (zCenter < depthBuf[idx]) continue;

        // Cylindrical rounding mask for non-voxel/non-paper curved silhouettes
        const isBorder = px - x0 < outlinePx || x1 - px < outlinePx || py - y0 < outlinePx || y1 - py < outlinePx;
        if (style.geometryBuilder !== 'voxel_blocky' && style.geometryBuilder !== 'paper_cutout') {
          const nx = (uFrac - 0.5) * 2;
          const ny = (vFrac - 0.5) * 2;
          if (nx * nx * 0.45 + ny * ny * 0.25 > 0.72) continue;
        }

        depthBuf[idx] = zCenter;
        if (hasOutline && isBorder) {
          rgba[idx * 4 + 0] = outlineRgb[0];
          rgba[idx * 4 + 1] = outlineRgb[1];
          rgba[idx * 4 + 2] = outlineRgb[2];
          continue;
        }

        // Shading model: cel / toon-ramp / flat / dither
        let shade = 0.62 + (1 - uFrac) * 0.32 + (1 - vFrac) * 0.14;
        if (style.shadingModel === 'cel') {
          shade = shade > 0.8 ? 1.12 : 0.48;
        } else if (style.shadingModel === 'toon-ramp') {
          shade = shade > 0.88 ? 1.1 : shade > 0.68 ? 0.82 : 0.52;
        } else if (style.shadingModel === 'dither') {
          const bayer = (((px & 3) * 3 + (py & 3) * 5) & 15) / 16 - 0.5;
          shade = Math.round((shade + bayer * 0.1) * 10) / 10;
        }

        if (style.signatureExtras?.denseHatching && (px + py) % 4 === 0 && shade < 0.85) {
          shade *= 0.62;
        } else if (style.signatureExtras?.clothTicks && px % 6 === 0 && py % 5 < 2) {
          shade *= 0.74;
        }

        const rimEdge = uFrac > 0.78 ? (uFrac - 0.78) / 0.22 : 0;
        const r = isEmissive ? Math.min(255, br * 1.2) : Math.min(255, br * shade + rimRgb[0] * rimEdge * rimStr);
        const g = isEmissive ? Math.min(255, bg * 1.2) : Math.min(255, bg * shade + rimRgb[1] * rimEdge * rimStr);
        const b = isEmissive ? Math.min(255, bb * 1.2) : Math.min(255, bb * shade + rimRgb[2] * rimEdge * rimStr);

        rgba[idx * 4 + 0] = Math.max(0, Math.min(255, Math.round(r)));
        rgba[idx * 4 + 1] = Math.max(0, Math.min(255, Math.round(g)));
        rgba[idx * 4 + 2] = Math.max(0, Math.min(255, Math.round(b)));
      }
    }
  }

  disposeCharacterGroup(built.root);

  // Extract luma, silhouette edge map, and 24-bin RGB color histogram
  const luma = new Float32Array(width * height);
  const edgeMap = new Float32Array(width * height);
  const colorHist = new Float32Array(24);
  let fgCount = 0;

  for (let i = 0; i < width * height; i++) {
    const r = rgba[i * 4 + 0];
    const g = rgba[i * 4 + 1];
    const b = rgba[i * 4 + 2];
    luma[i] = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    if (depthBuf[i] > -1e8) {
      fgCount++;
      colorHist[Math.min(7, r >> 5)]++;
      colorHist[8 + Math.min(7, g >> 5)]++;
      colorHist[16 + Math.min(7, b >> 5)]++;
    }
  }
  if (fgCount > 0) {
    for (let i = 0; i < 24; i++) colorHist[i] /= fgCount;
  }

  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const idx = y * width + x;
      const gx = luma[idx + 1] - luma[idx - 1];
      const gy = luma[idx + width] - luma[idx - width];
      edgeMap[idx] = Math.min(1, Math.hypot(gx, gy) * 2.5);
    }
  }

  return { width, height, rgba, edgeMap, luma, colorHist };
}

function compareRasters(
  a: SyntheticCharacterRaster,
  b: SyntheticCharacterRaster,
  styleA: string,
  styleB: string
): PairwiseDistinctionResult {
  const n = a.luma.length;
  let edgeSum = 0;
  let meanA = 0;
  let meanB = 0;
  for (let i = 0; i < n; i++) {
    edgeSum += Math.abs(a.edgeMap[i] - b.edgeMap[i]);
    meanA += a.luma[i];
    meanB += b.luma[i];
  }
  meanA /= n;
  meanB /= n;

  let varA = 0;
  let varB = 0;
  let cov = 0;
  for (let i = 0; i < n; i++) {
    const da = a.luma[i] - meanA;
    const db = b.luma[i] - meanB;
    varA += da * da;
    varB += db * db;
    cov += da * db;
  }
  varA /= n;
  varB /= n;
  cov /= n;

  const c1 = 0.0001;
  const c2 = 0.0009;
  const ssim =
    ((2 * meanA * meanB + c1) * (2 * cov + c2)) /
    ((meanA * meanA + meanB * meanB + c1) * (varA + varB + c2));
  const ssimDiff = Math.max(0, Math.min(1, 1 - ssim));

  let histSum = 0;
  for (let i = 0; i < 24; i++) {
    histSum += Math.abs(a.colorHist[i] - b.colorHist[i]);
  }
  const colorHistDiff = Math.min(1, histSum / 6);
  const silhouetteEdgeDiff = Math.min(1, (edgeSum / n) * 4.2);
  const combinedScore = Number(
    (silhouetteEdgeDiff * 0.35 + colorHistDiff * 0.45 + ssimDiff * 0.2).toFixed(4)
  );

  return {
    styleA,
    styleB,
    silhouetteEdgeDiff: Number(silhouetteEdgeDiff.toFixed(4)),
    colorHistDiff: Number(colorHistDiff.toFixed(4)),
    ssimDiff: Number(ssimDiff.toFixed(4)),
    combinedScore,
  };
}

/**
 * Runs ALL 4 Character QA gates:
 * 1. `characterStyleMatch` (100% actor meshes tagged with active styleId)
 * 2. `characterStyleDistinct` (pairwise edge + histogram + SSIM difference across all 12 styles)
 * 3. `noSharedMaterials` (zero THREE.Material uuid shared across different styles)
 * 4. `characterIdentityStable` (same CharacterSpec keeps outfit & palette roles across all styles)
 */
export function runCharacterStyleQAGates(
  spec: CharacterSpec = DEFAULT_LINEUP_CHARACTER_SPEC,
  styleIds: string[] = LINEUP_CHARACTER_STYLE_IDS,
  distinctThreshold = 0.1
): CharacterQaSuiteReport {
  const matOwners = new Map<string, string>();
  let sharedMatViolations = 0;
  let styleTagViolations = 0;
  let totalTaggedMeshes = 0;
  let identityViolations = 0;

  const rasters = new Map<string, SyntheticCharacterRaster>();

  for (const sid of styleIds) {
    const built = buildStyledCharacterInternal(spec, sid, spec.seed);
    const savedSpec = built.root.userData.characterSpec as CharacterSpec | undefined;
    if (
      !savedSpec ||
      JSON.stringify(savedSpec.outfitPieces) !== JSON.stringify(spec.outfitPieces) ||
      JSON.stringify(savedSpec.paletteRoles) !== JSON.stringify(spec.paletteRoles) ||
      savedSpec.headwear !== spec.headwear
    ) {
      identityViolations++;
    }

    built.root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) && !(obj instanceof THREE.LineSegments)) return;
      totalTaggedMeshes++;
      if (obj.userData?.styleId !== built.style.id) {
        styleTagViolations++;
      }
      const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
      if (mat) {
        const prevOwner = matOwners.get(mat.uuid);
        if (prevOwner && prevOwner !== built.style.id) {
          sharedMatViolations++;
        } else {
          matOwners.set(mat.uuid, built.style.id);
        }
      }
    });

    disposeCharacterGroup(built.root);
    rasters.set(sid, rasterizeStyledCharacterCard(spec, sid));
  }

  let closestPair: PairwiseDistinctionResult | null = null;
  for (let i = 0; i < styleIds.length; i++) {
    for (let j = i + 1; j < styleIds.length; j++) {
      const rA = rasters.get(styleIds[i])!;
      const rB = rasters.get(styleIds[j])!;
      const cmp = compareRasters(rA, rB, styleIds[i], styleIds[j]);
      if (!closestPair || cmp.combinedScore < closestPair.combinedScore) {
        closestPair = cmp;
      }
    }
  }

  const matchRate =
    totalTaggedMeshes > 0 ? Number(((totalTaggedMeshes - styleTagViolations) / totalTaggedMeshes).toFixed(4)) : 1;
  const minDist = closestPair?.combinedScore ?? 1;

  const gates: StyleQaGateResult[] = [
    {
      metric: 'characterStyleMatch',
      value: matchRate,
      threshold: 1.0,
      paramToChange: 'characterStyleSystem.userData.styleId',
      pass: matchRate === 1.0,
      detail: `${totalTaggedMeshes - styleTagViolations}/${totalTaggedMeshes} actor meshes match active styleId`,
    },
    {
      metric: 'characterStyleDistinct',
      value: minDist,
      threshold: distinctThreshold,
      paramToChange: closestPair
        ? `characterStyleProfiles.${closestPair.styleA}/${closestPair.styleB}`
        : 'characterStyleProfiles',
      pass: minDist >= distinctThreshold,
      detail: closestPair
        ? `Closest pair: ${closestPair.styleA} vs ${closestPair.styleB} (combined=${closestPair.combinedScore}, edge=${closestPair.silhouetteEdgeDiff}, hist=${closestPair.colorHistDiff}, ssimDiff=${closestPair.ssimDiff})`
        : 'Single style evaluated',
    },
    {
      metric: 'noSharedMaterials',
      value: sharedMatViolations === 0 ? 1.0 : 0.0,
      threshold: 1.0,
      paramToChange: 'characterStyleMaterials.styleMaterial',
      pass: sharedMatViolations === 0,
      detail: `${sharedMatViolations} shared material instances across ${styleIds.length} styles`,
    },
    {
      metric: 'characterIdentityStable',
      value: identityViolations === 0 ? 1.0 : 0.0,
      threshold: 1.0,
      paramToChange: 'CharacterSpec.outfitPieces/paletteRoles',
      pass: identityViolations === 0,
      detail: `Spec "${spec.id}" retained identical outfit/headwear/paletteRoles across ${styleIds.length - identityViolations}/${styleIds.length} styles`,
    },
  ];

  return {
    passed: gates.every((g) => g.pass),
    gates,
    closestPair,
    minPairwiseDistinction: minDist,
    warnings: getCharacterStyleQaWarnings(),
  };
}

/**
 * Renders one CharacterSpec side-by-side across all 12 styles (fixed pose & lighting)
 * into a single composite RGBA buffer (and optional PNG DataURL in browser).
 */
export function renderCharacterLineupSheet(
  spec: CharacterSpec = DEFAULT_LINEUP_CHARACTER_SPEC,
  styleIds: string[] = LINEUP_CHARACTER_STYLE_IDS
): {
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
  dataUrl: string | null;
  cards: Array<{ styleId: string; label: string; geometryBuilder: string; shadingModel: string; headRatio: number; swatches: string[] }>;
} {
  const cols = 6;
  const rows = Math.ceil(styleIds.length / cols);
  const cardW = 128;
  const cardH = 168;
  const pad = 10;
  const width = cols * cardW + (cols + 1) * pad;
  const height = rows * cardH + (rows + 1) * pad;

  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    rgba[i * 4 + 0] = 12;
    rgba[i * 4 + 1] = 16;
    rgba[i * 4 + 2] = 24;
    rgba[i * 4 + 3] = 255;
  }

  const cards: Array<{
    styleId: string;
    label: string;
    geometryBuilder: string;
    shadingModel: string;
    headRatio: number;
    swatches: string[];
  }> = [];

  for (let idx = 0; idx < styleIds.length; idx++) {
    const sid = styleIds[idx];
    const { style } = resolveCharacterStyle(sid);
    const raster = rasterizeStyledCharacterCard(spec, sid, 96, 128);
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const ox = pad + col * (cardW + pad) + 16;
    const oy = pad + row * (cardH + pad) + 6;

    for (let y = 0; y < raster.height; y++) {
      for (let x = 0; x < raster.width; x++) {
        const src = (y * raster.width + x) * 4;
        const dst = ((oy + y) * width + (ox + x)) * 4;
        rgba[dst + 0] = raster.rgba[src + 0];
        rgba[dst + 1] = raster.rgba[src + 1];
        rgba[dst + 2] = raster.rgba[src + 2];
        rgba[dst + 3] = 255;
      }
    }

    cards.push({
      styleId: style.id,
      label: style.label,
      geometryBuilder: style.geometryBuilder,
      shadingModel: style.shadingModel,
      headRatio: style.proportions.headToBodyRatio,
      swatches: [
        `#${style.paletteMap.primary.toString(16).padStart(6, '0')}`,
        `#${style.paletteMap.secondary.toString(16).padStart(6, '0')}`,
        `#${style.paletteMap.accent.toString(16).padStart(6, '0')}`,
      ],
    });
  }

  let dataUrl: string | null = null;
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const imgData = new ImageData(new Uint8ClampedArray(rgba), width, height);
      ctx.putImageData(imgData, 0, 0);
      ctx.font = '600 10px monospace';
      ctx.textAlign = 'center';
      for (let idx = 0; idx < cards.length; idx++) {
        const c = cards[idx];
        const col = idx % cols;
        const row = Math.floor(idx / cols);
        const cx = pad + col * (cardW + pad) + cardW * 0.5;
        const baseY = pad + row * (cardH + pad) + 148;
        ctx.fillStyle = '#F3F0E8';
        ctx.fillText(c.styleId, cx, baseY);
        ctx.fillStyle = '#9AA5B8';
        ctx.fillText(`${c.shadingModel} · ${c.headRatio}h`, cx, baseY + 13);
      }
      dataUrl = canvas.toDataURL('image/png');
    }
  }

  return { width, height, rgba, dataUrl, cards };
}
