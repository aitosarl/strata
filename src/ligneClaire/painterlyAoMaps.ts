import * as THREE from 'three';
import { mulberry32 } from '../ink_engine/prng';

export type ChapterSetId =
  | 'rome_1582_piazza'
  | 'aachen_cutaway'
  | 'baghdad_observatory'
  | 'study_room';

export interface ChapterPainterlyAoPack {
  chapterId: ChapterSetId;
  wallAoMap: THREE.Texture;
  floorAoMap: THREE.Texture;
  accentAoMap: THREE.Texture;
  metallicWashMap: THREE.Texture;
  dispose(): void;
}

function clamp255(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)));
}

function createDeterministicTexture(
  size: number,
  drawCanvas: (ctx: CanvasRenderingContext2D, size: number) => void,
  drawFallback: (data: Uint8Array, size: number) => void,
  repeatX = 1,
  repeatY = 1,
  wrapT: THREE.Wrapping = THREE.RepeatWrapping
): THREE.Texture {
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      drawCanvas(ctx, size);
      const tex = new THREE.CanvasTexture(canvas);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = wrapT;
      tex.repeat.set(repeatX, repeatY);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.needsUpdate = true;
      return tex;
    }
  }

  const data = new Uint8Array(size * size * 4);
  drawFallback(data, size);
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = wrapT;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function paintGouacheStrokes(
  ctx: CanvasRenderingContext2D,
  size: number,
  rng: () => number,
  baseRgb: [number, number, number],
  count: number,
  variance: number
): void {
  for (let i = 0; i < count; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const w = 28 + rng() * 96;
    const h = 10 + rng() * 34;
    const angle = (rng() - 0.5) * 0.35;
    const delta = (rng() - 0.5) * variance;
    const r = clamp255(baseRgb[0] + delta * 1.05);
    const g = clamp255(baseRgb[1] + delta * 0.95);
    const b = clamp255(baseRgb[2] + delta * 0.85);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${(0.12 + rng() * 0.16).toFixed(3)})`;
    ctx.fillRect(-w * 0.5, -h * 0.5, w, h);
    ctx.restore();
  }
}

function paintBakedVerticalWallAo(
  ctx: CanvasRenderingContext2D,
  size: number,
  bottomStrength: number,
  topStrength: number
): void {
  // Bottom ground-contact ambient occlusion seam (prevents CG floating feel)
  const bottomGrad = ctx.createLinearGradient(0, size, 0, size * 0.68);
  bottomGrad.addColorStop(0, `rgba(26, 22, 34, ${bottomStrength.toFixed(3)})`);
  bottomGrad.addColorStop(0.35, `rgba(34, 28, 42, ${(bottomStrength * 0.45).toFixed(3)})`);
  bottomGrad.addColorStop(1, 'rgba(34, 28, 42, 0)');
  ctx.fillStyle = bottomGrad;
  ctx.fillRect(0, size * 0.68, size, size * 0.32);

  // Top cornice / arch-soffit crevice AO
  const topGrad = ctx.createLinearGradient(0, 0, 0, size * 0.22);
  topGrad.addColorStop(0, `rgba(28, 24, 38, ${topStrength.toFixed(3)})`);
  topGrad.addColorStop(1, 'rgba(28, 24, 38, 0)');
  ctx.fillStyle = topGrad;
  ctx.fillRect(0, 0, size, size * 0.22);
}

function paintInkStipple(
  ctx: CanvasRenderingContext2D,
  size: number,
  rng: () => number,
  count: number,
  inkColor = 'rgba(42, 32, 36, 0.14)'
): void {
  ctx.fillStyle = inkColor;
  for (let i = 0; i < count; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const r = 0.8 + rng() * 1.4;
    ctx.fillRect(x, y, r, r);
  }
}

/**
 * Phase 3 — Baked Ambient-Occlusion + Painterly Brushstroke Map Generator.
 *
 * Produces deterministic hand-painted Canvas2D textures (with Node DataTexture fallback)
 * for Rome 1582 Piazza, Aachen Palatine Cutaway, Baghdad Observatory, and the Study Room.
 * Walls carry baked bottom-contact & cornice AO plus gouache bristle washes so architectural
 * volumes read as hand-painted Franco-Belgian backgrounds rather than CG plastic.
 */
export function createChapterPainterlyAoPack(
  chapterId: ChapterSetId,
  seed = 158203
): ChapterPainterlyAoPack {
  const chapterSalt =
    chapterId === 'rome_1582_piazza'
      ? 101
      : chapterId === 'aachen_cutaway'
        ? 202
        : chapterId === 'baghdad_observatory'
          ? 303
          : 404;
  const rng = mulberry32(seed + chapterSalt * 997);

  // Palette presets per chapter
  const wallBase: [number, number, number] =
    chapterId === 'rome_1582_piazza'
      ? [232, 211, 180] // Roman travertine plaster
      : chapterId === 'aachen_cutaway'
        ? [196, 198, 206] // Carolingian cool ashlar limestone
        : chapterId === 'baghdad_observatory'
          ? [230, 196, 150] // Baghdad sun-baked sandstone
          : [232, 216, 192]; // Renaissance study plaster

  // 1) Wall Map: Ashlar masonry / gouache plaster + baked crevice & ground-seam AO
  const wallAoMap = createDeterministicTexture(
    512,
    (ctx, s) => {
      ctx.fillStyle = `rgb(${wallBase[0]}, ${wallBase[1]}, ${wallBase[2]})`;
      ctx.fillRect(0, 0, s, s);

      // Subtle architectural ashlar stone courses with hand-inked joints
      const rows = chapterId === 'aachen_cutaway' ? 8 : 6;
      const rowH = s / rows;
      for (let r = 0; r < rows; r++) {
        const y0 = r * rowH;
        const cols = 4;
        const colW = s / cols;
        const offset = (r % 2) * (colW * 0.5);
        for (let c = -1; c <= cols; c++) {
          const x0 = c * colW + offset;
          const tint = (rng() - 0.5) * 18;
          ctx.fillStyle = `rgba(${clamp255(wallBase[0] + tint)}, ${clamp255(
            wallBase[1] + tint
          )}, ${clamp255(wallBase[2] + tint)}, 0.42)`;
          ctx.fillRect(x0 + 2, y0 + 2, colW - 4, rowH - 4);
        }
        // Horizontal course mortar AO line
        ctx.strokeStyle = 'rgba(48, 38, 42, 0.22)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(0, y0);
        ctx.lineTo(s, y0);
        ctx.stroke();
      }

      paintGouacheStrokes(ctx, s, rng, wallBase, 220, 36);
      paintInkStipple(ctx, s, rng, 1100);
      paintBakedVerticalWallAo(ctx, s, 0.34, 0.22);
    },
    (data, s) => {
      for (let y = 0; y < s; y++) {
        // Baked vertical AO factor (bottom ground seam + top cornice)
        const v = y / (s - 1);
        const bottomAo = v > 0.72 ? 1 - ((v - 0.72) / 0.28) * 0.3 : 1;
        const topAo = v < 0.18 ? 1 - ((0.18 - v) / 0.18) * 0.18 : 1;
        const ao = bottomAo * topAo;
        for (let x = 0; x < s; x++) {
          const n = (rng() - 0.5) * 18;
          const idx = (y * s + x) * 4;
          data[idx + 0] = clamp255((wallBase[0] + n) * ao);
          data[idx + 1] = clamp255((wallBase[1] + n) * ao);
          data[idx + 2] = clamp255((wallBase[2] + n) * ao);
          data[idx + 3] = 255;
        }
      }
    },
    1,
    1,
    THREE.ClampToEdgeWrapping
  );

  // 2) Floor Map: Chapter-specific historic paving + crevice grout AO
  const floorAoMap = createDeterministicTexture(
    512,
    (ctx, s) => {
      if (chapterId === 'rome_1582_piazza') {
        // Roman cobbled porphyry & sandstone piazza blocks
        ctx.fillStyle = '#5c4b44';
        ctx.fillRect(0, 0, s, s);
        const rows = 8;
        const rowH = s / rows;
        for (let r = 0; r < rows; r++) {
          const cols = 6;
          const colW = s / cols;
          const shift = (r % 2) * (colW * 0.45);
          for (let c = -1; c <= cols; c++) {
            const x0 = c * colW + shift + 3;
            const y0 = r * rowH + 3;
            const isWarm = (r + c) % 3 !== 0;
            const j = (rng() - 0.5) * 20;
            const rr = clamp255((isWarm ? 196 : 164) + j);
            const gg = clamp255((isWarm ? 168 : 144) + j);
            const bb = clamp255((isWarm ? 136 : 126) + j);
            ctx.fillStyle = `rgb(${rr}, ${gg}, ${bb})`;
            ctx.fillRect(x0, y0, colW - 6, rowH - 6);
            ctx.strokeStyle = 'rgba(42, 30, 28, 0.38)';
            ctx.lineWidth = 1.8;
            ctx.strokeRect(x0, y0, colW - 6, rowH - 6);
          }
        }
        paintGouacheStrokes(ctx, s, rng, [190, 162, 134], 120, 28);
      } else if (chapterId === 'aachen_cutaway') {
        // Aachen Palatine Chapel octagonal marble & slate checkered sanctuary paving
        ctx.fillStyle = '#2d3240';
        ctx.fillRect(0, 0, s, s);
        const cells = 4;
        const cell = s / cells;
        for (let gy = 0; gy < cells; gy++) {
          for (let gx = 0; gx < cells; gx++) {
            const light = (gx + gy) % 2 === 0;
            const j = (rng() - 0.5) * 14;
            const r = clamp255((light ? 194 : 110) + j);
            const g = clamp255((light ? 190 : 118) + j);
            const b = clamp255((light ? 182 : 134) + j);
            ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
            ctx.fillRect(gx * cell + 3, gy * cell + 3, cell - 6, cell - 6);
            ctx.strokeStyle = 'rgba(24, 28, 38, 0.45)';
            ctx.lineWidth = 2;
            ctx.strokeRect(gx * cell + 3, gy * cell + 3, cell - 6, cell - 6);
          }
        }
        paintGouacheStrokes(ctx, s, rng, [156, 160, 170], 110, 24);
      } else if (chapterId === 'baghdad_observatory') {
        // Baghdad House of Wisdom lapis, turquoise & warm sandstone zellige star tiles
        ctx.fillStyle = '#273c56';
        ctx.fillRect(0, 0, s, s);
        const cells = 4;
        const cell = s / cells;
        for (let gy = 0; gy < cells; gy++) {
          for (let gx = 0; gx < cells; gx++) {
            const cx = (gx + 0.5) * cell;
            const cy = (gy + 0.5) * cell;
            // Base sandstone tile
            ctx.fillStyle = (gx + gy) % 2 === 0 ? '#d8b786' : '#2a5f7e';
            ctx.fillRect(gx * cell + 2, gy * cell + 2, cell - 4, cell - 4);
            // 8-point star inlay (two rotated squares)
            ctx.save();
            ctx.translate(cx, cy);
            ctx.fillStyle = (gx + gy) % 2 === 0 ? '#1f4d6e' : '#e0b764';
            const rad = cell * 0.28;
            ctx.fillRect(-rad, -rad, rad * 2, rad * 2);
            ctx.rotate(Math.PI / 4);
            ctx.fillRect(-rad, -rad, rad * 2, rad * 2);
            ctx.strokeStyle = 'rgba(26, 22, 32, 0.48)';
            ctx.lineWidth = 2;
            ctx.strokeRect(-rad, -rad, rad * 2, rad * 2);
            ctx.restore();
          }
        }
        paintGouacheStrokes(ctx, s, rng, [110, 145, 165], 110, 26);
      } else {
        // Study room terracotta tiles
        ctx.fillStyle = '#332928';
        ctx.fillRect(0, 0, s, s);
        const cells = 4;
        const tile = s / cells;
        for (let gy = 0; gy < cells; gy++) {
          for (let gx = 0; gx < cells; gx++) {
            const alt = (gx + gy) % 2 === 0;
            ctx.fillStyle = alt ? '#cca07c' : '#a8907c';
            ctx.fillRect(gx * tile + 3, gy * tile + 3, tile - 6, tile - 6);
          }
        }
      }
      paintInkStipple(ctx, s, rng, 900, 'rgba(34, 28, 32, 0.14)');
    },
    (data, s) => {
      const aRgb: [number, number, number] =
        chapterId === 'baghdad_observatory'
          ? [216, 183, 134]
          : chapterId === 'aachen_cutaway'
            ? [194, 190, 182]
            : [196, 168, 136];
      const bRgb: [number, number, number] =
        chapterId === 'baghdad_observatory'
          ? [42, 95, 126]
          : chapterId === 'aachen_cutaway'
            ? [110, 118, 134]
            : [164, 144, 126];
      for (let y = 0; y < s; y++) {
        for (let x = 0; x < s; x++) {
          const alt = (((x >> 6) + (y >> 6)) & 1) === 0;
          const c = alt ? aRgb : bRgb;
          const idx = (y * s + x) * 4;
          data[idx + 0] = c[0];
          data[idx + 1] = c[1];
          data[idx + 2] = c[2];
          data[idx + 3] = 255;
        }
      }
    },
    2,
    2
  );

  // 3) Accent Map: Striped Aachen voussoirs / Roman terracotta / Baghdad carved stucco
  const accentAoMap = createDeterministicTexture(
    512,
    (ctx, s) => {
      if (chapterId === 'aachen_cutaway') {
        // Iconic Carolingian alternating light/dark banded stone masonry (Aachen Palatine Chapel!)
        const bands = 8;
        const bh = s / bands;
        for (let i = 0; i < bands; i++) {
          ctx.fillStyle = i % 2 === 0 ? '#d8d2c6' : '#646c7d';
          ctx.fillRect(0, i * bh, s, bh);
          ctx.strokeStyle = 'rgba(28, 28, 38, 0.35)';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(0, i * bh);
          ctx.lineTo(s, i * bh);
          ctx.stroke();
        }
        paintGouacheStrokes(ctx, s, rng, [160, 164, 174], 120, 26);
        paintBakedVerticalWallAo(ctx, s, 0.28, 0.2);
      } else if (chapterId === 'rome_1582_piazza') {
        // Roman terracotta & ochre plaster trim with baked AO
        ctx.fillStyle = '#c96b47';
        ctx.fillRect(0, 0, s, s);
        paintGouacheStrokes(ctx, s, rng, [201, 107, 71], 190, 34);
        paintInkStipple(ctx, s, rng, 800, 'rgba(60, 26, 18, 0.16)');
        paintBakedVerticalWallAo(ctx, s, 0.32, 0.18);
      } else if (chapterId === 'baghdad_observatory') {
        // Carved Abbasid stucco & glazed turquoise bandwork
        ctx.fillStyle = '#c87344';
        ctx.fillRect(0, 0, s, s);
        ctx.fillStyle = '#256c84';
        ctx.fillRect(0, 0, s, s * 0.16);
        ctx.fillRect(0, s * 0.84, s, s * 0.16);
        paintGouacheStrokes(ctx, s, rng, [200, 115, 68], 160, 32);
        paintInkStipple(ctx, s, rng, 900, 'rgba(44, 24, 18, 0.16)');
        paintBakedVerticalWallAo(ctx, s, 0.3, 0.22);
      } else {
        ctx.fillStyle = '#9b643d';
        ctx.fillRect(0, 0, s, s);
        paintGouacheStrokes(ctx, s, rng, [155, 100, 61], 150, 28);
      }
    },
    (data, s) => {
      for (let y = 0; y < s; y++) {
        const band = ((y >> 6) & 1) === 0;
        for (let x = 0; x < s; x++) {
          const idx = (y * s + x) * 4;
          if (chapterId === 'aachen_cutaway') {
            data[idx + 0] = band ? 216 : 100;
            data[idx + 1] = band ? 210 : 108;
            data[idx + 2] = band ? 198 : 125;
          } else {
            data[idx + 0] = 200;
            data[idx + 1] = 112;
            data[idx + 2] = 70;
          }
          data[idx + 3] = 255;
        }
      }
    },
    1,
    1
  );

  // 4) Hammered Gold / Astrolabe Brass Gouache Wash
  const metallicWashMap = createDeterministicTexture(
    256,
    (ctx, s) => {
      ctx.fillStyle = '#e5b855';
      ctx.fillRect(0, 0, s, s);
      paintGouacheStrokes(ctx, s, rng, [229, 184, 85], 120, 42);
      // Engraved astrolabe/mosaic graduation lines
      ctx.strokeStyle = 'rgba(72, 46, 16, 0.36)';
      ctx.lineWidth = 1.4;
      for (let i = 0; i < 16; i++) {
        const p = (i / 16) * s;
        ctx.beginPath();
        ctx.moveTo(p, 0);
        ctx.lineTo(p, s);
        ctx.stroke();
      }
      paintInkStipple(ctx, s, rng, 420, 'rgba(72, 46, 16, 0.16)');
    },
    (data, s) => {
      for (let i = 0; i < s * s; i++) {
        data[i * 4 + 0] = 229;
        data[i * 4 + 1] = 184;
        data[i * 4 + 2] = 85;
        data[i * 4 + 3] = 255;
      }
    },
    1,
    1
  );

  return {
    chapterId,
    wallAoMap,
    floorAoMap,
    accentAoMap,
    metallicWashMap,
    dispose() {
      wallAoMap.dispose();
      floorAoMap.dispose();
      accentAoMap.dispose();
      metallicWashMap.dispose();
    },
  };
}
