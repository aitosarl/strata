import * as THREE from 'three';
import { mulberry32 } from '../ink_engine/prng';

export interface ProceduralGouacheTextureSet {
  plasterWall: THREE.Texture;
  tiledFloor: THREE.Texture;
  agedWood: THREE.Texture;
  parchment: THREE.Texture;
  dispose(): void;
}

function makeCanvasOrFallback(
  size: number,
  drawCanvas: (ctx: CanvasRenderingContext2D, size: number) => void,
  drawFallback: (data: Uint8Array, size: number) => void,
  repeatX = 1,
  repeatY = 1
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
      tex.wrapT = THREE.RepeatWrapping;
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
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Procedural Canvas2D Gouache Texture Generator (Phase 1).
 *
 * Generates painted gouache plaster walls, hand-inked terracotta/slate floor tiles,
 * matte painted oak wood grain, and stippled parchment at runtime with zero external assets.
 * 100% deterministic via seeded PRNG (`mulberry32`).
 */
export function createProceduralGouacheTextureSet(
  seed = 158201
): ProceduralGouacheTextureSet {
  const rng = mulberry32(seed);

  // 1) Painted Gouache Plaster Wall (warm mottled brush washes + subtle cold-press tooth)
  const plasterWall = makeCanvasOrFallback(
    512,
    (ctx, s) => {
      ctx.fillStyle = '#e8dcc8';
      ctx.fillRect(0, 0, s, s);

      // Broad flat-bristle gouache washes
      for (let i = 0; i < 240; i++) {
        const x = rng() * s;
        const y = rng() * s;
        const w = 36 + rng() * 110;
        const h = 14 + rng() * 44;
        const angle = (rng() - 0.5) * 0.45;
        const shade = Math.round(212 + (rng() - 0.5) * 34);
        const warmR = Math.min(255, shade + 18);
        const warmG = Math.min(255, shade + 6);
        const warmB = Math.max(0, shade - 14);
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(angle);
        ctx.fillStyle = `rgba(${warmR}, ${warmG}, ${warmB}, ${(0.12 + rng() * 0.16).toFixed(3)})`;
        ctx.fillRect(-w * 0.5, -h * 0.5, w, h);
        ctx.restore();
      }

      // Fine mineral plaster tooth & stippled ink speckles
      for (let i = 0; i < 1600; i++) {
        const x = rng() * s;
        const y = rng() * s;
        const r = 0.6 + rng() * 1.4;
        const dark = rng() > 0.45;
        ctx.fillStyle = dark
          ? `rgba(82, 66, 56, ${(0.05 + rng() * 0.08).toFixed(3)})`
          : `rgba(255, 248, 234, ${(0.08 + rng() * 0.1).toFixed(3)})`;
        ctx.fillRect(x, y, r, r);
      }
    },
    (data, s) => {
      for (let i = 0; i < s * s; i++) {
        const n = Math.round((rng() - 0.5) * 20);
        data[i * 4 + 0] = Math.min(255, Math.max(0, 232 + n));
        data[i * 4 + 1] = Math.min(255, Math.max(0, 220 + n));
        data[i * 4 + 2] = Math.min(255, Math.max(0, 200 + n));
        data[i * 4 + 3] = 255;
      }
    },
    2,
    2
  );

  // 2) Painted Terracotta & Warm Sandstone Tiled Floor with subtle ink grout seams
  const tiledFloor = makeCanvasOrFallback(
    512,
    (ctx, s) => {
      const cells = 4;
      const tile = s / cells;
      ctx.fillStyle = '#332928';
      ctx.fillRect(0, 0, s, s);

      for (let gy = 0; gy < cells; gy++) {
        for (let gx = 0; gx < cells; gx++) {
          const isAlt = (gx + gy) % 2 === 0;
          const jitter = Math.round((rng() - 0.5) * 18);
          const r = isAlt ? 204 + jitter : 168 + jitter;
          const g = isAlt ? 160 + jitter : 144 + jitter;
          const b = isAlt ? 124 + jitter : 124 + jitter;
          const x0 = gx * tile + 3;
          const y0 = gy * tile + 3;
          const tw = tile - 6;

          ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
          ctx.fillRect(x0, y0, tw, tw);

          // Hand-painted gouache brush strokes inside each tile
          for (let k = 0; k < 18; k++) {
            const bx = x0 + rng() * tw;
            const by = y0 + rng() * tw;
            const bw = 16 + rng() * 40;
            const bh = 6 + rng() * 14;
            const delta = Math.round((rng() - 0.5) * 24);
            ctx.fillStyle = `rgba(${Math.min(255, Math.max(0, r + delta))}, ${Math.min(
              255,
              Math.max(0, g + delta)
            )}, ${Math.min(255, Math.max(0, b + delta))}, 0.24)`;
            ctx.fillRect(bx - bw * 0.5, by - bh * 0.5, bw, bh);
          }

          // Subtle hand-inked tile border bevel
          ctx.strokeStyle = 'rgba(42, 30, 28, 0.42)';
          ctx.lineWidth = 2;
          ctx.strokeRect(x0 + 1, y0 + 1, tw - 2, tw - 2);
        }
      }
    },
    (data, s) => {
      for (let y = 0; y < s; y++) {
        for (let x = 0; x < s; x++) {
          const alt = (((x >> 7) + (y >> 7)) & 1) === 0;
          const idx = (y * s + x) * 4;
          data[idx + 0] = alt ? 204 : 168;
          data[idx + 1] = alt ? 160 : 144;
          data[idx + 2] = 124;
          data[idx + 3] = 255;
        }
      }
    },
    3,
    3
  );

  // 3) Painted Walnut / Oak Wood Grain (horizontal gouache strokes + ink grain lines)
  const agedWood = makeCanvasOrFallback(
    512,
    (ctx, s) => {
      ctx.fillStyle = '#9c6b49';
      ctx.fillRect(0, 0, s, s);

      for (let i = 0; i < 140; i++) {
        const y = rng() * s;
        const h = 4 + rng() * 16;
        const d = Math.round((rng() - 0.5) * 32);
        ctx.fillStyle = `rgba(${156 + d}, ${107 + d}, ${73 + d}, 0.28)`;
        ctx.fillRect(0, y, s, h);
      }

      // Ligne Claire hand-drawn wood grain ink fibers
      ctx.strokeStyle = 'rgba(48, 28, 20, 0.36)';
      ctx.lineWidth = 1.4;
      for (let i = 0; i < 42; i++) {
        const yBase = (i / 42) * s + (rng() - 0.5) * 6;
        const amp = 1.5 + rng() * 4.5;
        const phase = rng() * Math.PI * 2;
        ctx.beginPath();
        for (let x = 0; x <= s; x += 16) {
          const y = yBase + Math.sin((x / s) * Math.PI * 4 + phase) * amp;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    },
    (data, s) => {
      for (let i = 0; i < s * s; i++) {
        data[i * 4 + 0] = 156;
        data[i * 4 + 1] = 107;
        data[i * 4 + 2] = 73;
        data[i * 4 + 3] = 255;
      }
    },
    1,
    1
  );

  // 4) Stippled Parchment & Manuscript Ink Lines
  const parchment = makeCanvasOrFallback(
    256,
    (ctx, s) => {
      ctx.fillStyle = '#f2e5c6';
      ctx.fillRect(0, 0, s, s);

      for (let i = 0; i < 650; i++) {
        const x = rng() * s;
        const y = rng() * s;
        ctx.fillStyle = `rgba(148, 118, 82, ${(0.06 + rng() * 0.1).toFixed(3)})`;
        ctx.fillRect(x, y, 2, 2);
      }

      // Delicate sepia script lines + geometric astrolabe sketch diagram on folio
      ctx.strokeStyle = 'rgba(56, 40, 32, 0.58)';
      ctx.lineWidth = 1.5;
      for (let row = 0; row < 10; row++) {
        const y = 26 + row * 12;
        ctx.beginPath();
        ctx.moveTo(20, y);
        ctx.lineTo(s - 28 - rng() * 40, y);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(s * 0.52, s * 0.74, 34, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(s * 0.52, s * 0.74, 22, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(s * 0.52 - 42, s * 0.74);
      ctx.lineTo(s * 0.52 + 42, s * 0.74);
      ctx.moveTo(s * 0.52, s * 0.74 - 42);
      ctx.lineTo(s * 0.52, s * 0.74 + 42);
      ctx.stroke();
    },
    (data, s) => {
      for (let i = 0; i < s * s; i++) {
        data[i * 4 + 0] = 242;
        data[i * 4 + 1] = 229;
        data[i * 4 + 2] = 198;
        data[i * 4 + 3] = 255;
      }
    },
    1,
    1
  );

  return {
    plasterWall,
    tiledFloor,
    agedWood,
    parchment,
    dispose() {
      plasterWall.dispose();
      tiledFloor.dispose();
      agedWood.dispose();
      parchment.dispose();
    },
  };
}
