import type { InkDrawContext } from './primitives';
import { mulberry32 } from './prng';

/**
 * Procedural parallel scratchy pen hatching for trench coat folds,
 * shadows under fedora brims, and architectural soffits.
 */
export function drawParallelHatch(
  dc: InkDrawContext,
  x: number,
  y: number,
  w: number,
  h: number,
  opts: {
    angleDeg?: number;
    spacing?: number;
    seedOffset?: number;
    color?: string;
    alpha?: number;
    jitter?: number;
    strokeScale?: number;
  } = {}
): void {
  const { ctx, style, passMode, scaleFactor, boilSeed } = dc;
  if (passMode === 'cel_flat' || passMode === 'ink_only') return;

  const density = Math.max(0.2, style.shading.hatchDensity);
  const spacing = ((opts.spacing ?? 7.5) / density) * scaleFactor;
  const angleRad = ((opts.angleDeg ?? -36) * Math.PI) / 180;
  const rand = mulberry32((boilSeed ^ ((opts.seedOffset ?? 17) * 7919)) >>> 0);
  const jitter = (opts.jitter ?? 1.8) * scaleFactor;

  const diag = Math.hypot(w, h);
  const cx = x + w * 0.5;
  const cy = y + h * 0.5;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angleRad);
  ctx.strokeStyle = opts.color ?? style.ink.color;
  ctx.globalAlpha = opts.alpha ?? 0.62;
  ctx.lineWidth = style.ink.hatchStroke * (opts.strokeScale ?? 1) * scaleFactor;
  ctx.lineCap = 'round';

  ctx.beginPath();
  for (let pos = -diag * 0.6; pos <= diag * 0.6; pos += spacing) {
    if (rand() < 0.08) continue; // organic missed tick
    const segLen = diag * (0.35 + rand() * 0.45);
    const startOff = (rand() - 0.5) * diag * 0.35;
    const jx = (rand() - 0.5) * jitter;
    const jy = (rand() - 0.5) * jitter;
    const bend = (rand() - 0.5) * jitter * 1.4;
    ctx.moveTo(startOff - segLen * 0.5 + jx, pos + jy);
    ctx.quadraticCurveTo(
      startOff + jx,
      pos + bend,
      startOff + segLen * 0.5 + jx,
      pos - jy * 0.5
    );
  }
  ctx.stroke();
  ctx.restore();
}

/** Layered cross-hatching for deep European noir shadows. */
export function drawCrossHatch(
  dc: InkDrawContext,
  x: number,
  y: number,
  w: number,
  h: number,
  opts: {
    spacing?: number;
    seedOffset?: number;
    alpha?: number;
  } = {}
): void {
  drawParallelHatch(dc, x, y, w, h, {
    angleDeg: -38,
    spacing: opts.spacing ?? 8.5,
    seedOffset: (opts.seedOffset ?? 11) + 1,
    alpha: opts.alpha ?? 0.52,
  });
  drawParallelHatch(dc, x, y, w, h, {
    angleDeg: 48,
    spacing: (opts.spacing ?? 8.5) * 1.25,
    seedOffset: (opts.seedOffset ?? 11) + 97,
    alpha: (opts.alpha ?? 0.52) * 0.72,
  });
}

/** Procedural European comic cloth-fold scratch ticks anchored at a joint/crease. */
export function drawClothFoldTicks(
  dc: InkDrawContext,
  anchorX: number,
  anchorY: number,
  dirAngleDeg: number,
  count: number,
  length: number,
  seedOffset = 31
): void {
  const { ctx, style, passMode, scaleFactor, boilSeed } = dc;
  if (passMode === 'cel_flat') return;

  const rand = mulberry32((boilSeed ^ (seedOffset * 3571)) >>> 0);
  const baseRad = (dirAngleDeg * Math.PI) / 180;

  ctx.save();
  ctx.strokeStyle = style.ink.color;
  ctx.lineWidth = style.ink.outlineDetail * 0.9 * scaleFactor;
  ctx.lineCap = 'round';
  ctx.globalAlpha = 0.85;

  ctx.beginPath();
  for (let i = 0; i < count; i++) {
    const spread = ((i - (count - 1) * 0.5) / Math.max(1, count)) * 0.62;
    const a = baseRad + spread + (rand() - 0.5) * 0.12;
    const len = length * (0.55 + rand() * 0.55) * scaleFactor;
    const sx = anchorX + (rand() - 0.5) * 3 * scaleFactor;
    const sy = anchorY + (rand() - 0.5) * 3 * scaleFactor;
    const mx = sx + Math.cos(a) * len * 0.5 + (rand() - 0.5) * 2.5 * scaleFactor;
    const my = sy + Math.sin(a) * len * 0.5 + (rand() - 0.5) * 2.5 * scaleFactor;
    const ex = sx + Math.cos(a) * len;
    const ey = sy + Math.sin(a) * len;
    ctx.moveTo(sx, sy);
    ctx.quadraticCurveTo(mx, my, ex, ey);
  }
  ctx.stroke();
  ctx.restore();
}

/** Procedural woodgrain ink lines for shutters, bistro panels, and timber beams. */
export function drawWoodgrain(
  dc: InkDrawContext,
  x: number,
  y: number,
  w: number,
  h: number,
  vertical = true,
  seedOffset = 53
): void {
  const { ctx, style, passMode, scaleFactor } = dc;
  if (passMode === 'cel_flat' || passMode === 'ink_only') return;

  const rand = mulberry32((style.seed ^ (seedOffset * 4099)) >>> 0);
  const lines = Math.max(4, Math.floor((vertical ? w : h) / (7 * scaleFactor)));

  ctx.save();
  ctx.strokeStyle = style.ink.color;
  ctx.globalAlpha = 0.34;
  ctx.lineWidth = style.ink.hatchStroke * 0.85 * scaleFactor;
  ctx.lineCap = 'round';
  ctx.beginPath();

  for (let i = 0; i < lines; i++) {
    const frac = (i + 0.5) / lines;
    const knotT = 0.25 + rand() * 0.5;
    if (vertical) {
      const lx = x + frac * w + (rand() - 0.5) * 3 * scaleFactor;
      const wobble = (rand() - 0.5) * 5 * scaleFactor;
      ctx.moveTo(lx, y + 2);
      ctx.bezierCurveTo(
        lx + wobble,
        y + h * knotT * 0.6,
        lx - wobble * 0.7,
        y + h * knotT,
        lx + (rand() - 0.5) * 2 * scaleFactor,
        y + h - 2
      );
    } else {
      const ly = y + frac * h + (rand() - 0.5) * 3 * scaleFactor;
      const wobble = (rand() - 0.5) * 5 * scaleFactor;
      ctx.moveTo(x + 2, ly);
      ctx.bezierCurveTo(
        x + w * knotT * 0.6,
        ly + wobble,
        x + w * knotT,
        ly - wobble * 0.7,
        x + w - 2,
        ly + (rand() - 0.5) * 2 * scaleFactor
      );
    }
  }
  ctx.stroke();
  ctx.restore();
}

/** Procedural inked grass/weed tufts along cobblestone quays and brick foundations. */
export function drawGrassTufts(
  dc: InkDrawContext,
  baseX: number,
  baseY: number,
  bladeCount = 6,
  height = 14,
  seedOffset = 89
): void {
  const { ctx, style, passMode, scaleFactor } = dc;
  if (passMode === 'cel_flat') return;
  const rand = mulberry32((style.seed ^ (seedOffset * 6133)) >>> 0);

  ctx.save();
  ctx.strokeStyle = style.ink.color;
  ctx.lineWidth = style.ink.outlineDetail * scaleFactor;
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (let i = 0; i < bladeCount; i++) {
    const ox = baseX + (i - bladeCount * 0.5) * 2.6 * scaleFactor;
    const lean = (rand() - 0.5) * 14 * scaleFactor;
    const bh = height * (0.55 + rand() * 0.65) * scaleFactor;
    ctx.moveTo(ox, baseY);
    ctx.quadraticCurveTo(ox + lean * 0.4, baseY - bh * 0.55, ox + lean, baseY - bh);
  }
  ctx.stroke();
  ctx.restore();
}

/** Procedural masonry fracture cracks on weathered plaster & stone walls. */
export function drawMasonryCracks(
  dc: InkDrawContext,
  startX: number,
  startY: number,
  segments = 5,
  stepLen = 12,
  seedOffset = 131
): void {
  const { ctx, style, passMode, scaleFactor } = dc;
  if (passMode === 'cel_flat') return;
  const rand = mulberry32((style.seed ^ (seedOffset * 8191)) >>> 0);

  ctx.save();
  ctx.strokeStyle = style.ink.color;
  ctx.globalAlpha = 0.58;
  ctx.lineWidth = style.ink.hatchStroke * scaleFactor;
  ctx.beginPath();

  let cx = startX;
  let cy = startY;
  ctx.moveTo(cx, cy);
  for (let i = 0; i < segments; i++) {
    cx += (rand() - 0.38) * stepLen * scaleFactor;
    cy += (0.4 + rand() * 0.8) * stepLen * scaleFactor;
    ctx.lineTo(cx, cy);
    if (i === 2 && rand() > 0.35) {
      // small side fork
      ctx.moveTo(cx, cy);
      ctx.lineTo(
        cx + (rand() > 0.5 ? 1 : -1) * stepLen * 0.7 * scaleFactor,
        cy + stepLen * 0.45 * scaleFactor
      );
      ctx.moveTo(cx, cy);
    }
  }
  ctx.stroke();
  ctx.restore();
}
