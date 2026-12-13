import type { PaletteAndStyleConfig, RenderPassMode } from '../types/engine';
import { valueNoise1D } from './prng';

export interface Vec2 {
  x: number;
  y: number;
}

export interface InkDrawContext {
  ctx: CanvasRenderingContext2D;
  style: PaletteAndStyleConfig;
  passMode: RenderPassMode;
  boilSeed: number;
  scaleFactor: number;
}

/**
 * Subdivides a line segment and displaces points along its normal using
 * deterministic 1D noise to emulate a hand-inked European dip-pen / brush nib.
 */
export function traceWobblySegment(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  wobbleAmp: number,
  wobbleFreq: number,
  seed: number,
  moveToFirst: boolean,
  overshoot = 0
): void {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy);
  if (len < 0.001) return;

  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;

  const sx = x0 - ux * overshoot;
  const sy = y0 - uy * overshoot;
  const ex = x1 + ux * overshoot;
  const ey = y1 + uy * overshoot;
  const totalLen = len + overshoot * 2;

  const stepPx = Math.max(5, Math.min(14, totalLen / 4));
  const steps = Math.max(2, Math.min(40, Math.ceil(totalLen / stepPx)));

  if (moveToFirst) {
    ctx.moveTo(sx, sy);
  }

  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const bx = sx + (ex - sx) * t;
    const by = sy + (ey - sy) * t;
    // Pin endpoints slightly so joins stay tight
    const envelope = Math.sin(t * Math.PI);
    const n = valueNoise1D(t * totalLen * wobbleFreq + seed * 0.0013, seed);
    const disp = n * wobbleAmp * (0.25 + 0.75 * envelope);
    ctx.lineTo(bx + nx * disp, by + ny * disp);
  }
}

/** Draws a hand-inked open or closed polyline with organic dip-pen wobble. */
export function inkPolyline(
  dc: InkDrawContext,
  points: Vec2[],
  opts: {
    closed?: boolean;
    lineWidth?: number;
    color?: string;
    wobbleScale?: number;
    seedOffset?: number;
    overshoot?: number;
  } = {}
): void {
  if (points.length < 2) return;
  const { ctx, style, boilSeed, scaleFactor } = dc;
  const closed = opts.closed ?? false;
  const lineWidth = (opts.lineWidth ?? style.ink.outlinePrimary) * scaleFactor;
  const color = opts.color ?? style.ink.color;
  const wobbleAmp = style.ink.wobbleAmplitude * (opts.wobbleScale ?? 1) * scaleFactor;
  const wobbleFreq = style.ink.wobbleFrequency;
  const seed = (boilSeed + (opts.seedOffset ?? 0) * 1013) >>> 0;
  const overshoot = (opts.overshoot ?? 0) * scaleFactor;

  ctx.save();
  ctx.beginPath();
  for (let i = 0; i < points.length - 1; i++) {
    traceWobblySegment(
      ctx,
      points[i].x,
      points[i].y,
      points[i + 1].x,
      points[i + 1].y,
      wobbleAmp,
      wobbleFreq,
      seed + i * 31,
      i === 0,
      overshoot
    );
  }
  if (closed && points.length > 2) {
    traceWobblySegment(
      ctx,
      points[points.length - 1].x,
      points[points.length - 1].y,
      points[0].x,
      points[0].y,
      wobbleAmp,
      wobbleFreq,
      seed + points.length * 31,
      false,
      overshoot
    );
    ctx.closePath();
  }
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.restore();
}

/** Draws a cubic Bezier stroke subdivided with hand-inked wobble & optional nib weight taper. */
export function inkBezier(
  dc: InkDrawContext,
  p0: Vec2,
  p1: Vec2,
  p2: Vec2,
  p3: Vec2,
  opts: {
    lineWidth?: number;
    color?: string;
    wobbleScale?: number;
    seedOffset?: number;
    segments?: number;
  } = {}
): void {
  const segments = opts.segments ?? 14;
  const pts: Vec2[] = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const mt = 1 - t;
    const x =
      mt * mt * mt * p0.x +
      3 * mt * mt * t * p1.x +
      3 * mt * t * t * p2.x +
      t * t * t * p3.x;
    const y =
      mt * mt * mt * p0.y +
      3 * mt * mt * t * p1.y +
      3 * mt * t * t * p2.y +
      t * t * t * p3.y;
    pts.push({ x, y });
  }
  inkPolyline(dc, pts, {
    closed: false,
    lineWidth: opts.lineWidth,
    color: opts.color,
    wobbleScale: opts.wobbleScale,
    seedOffset: opts.seedOffset,
  });
}

/**
 * Core Bande Dessinée cel-shaded polygon primitive:
 * 1. Flat cel fill (skipped in `ink_only` and `hatching` passes)
 * 2. Hard shadow clip-mask offset along `shadowAngleDeg`
 * 3. Sharp rim-light strip on the opposing lit edge
 * 4. Optional inner hatch callback clipped to the shadow zone
 * 5. Bold hand-inked wobbly black outline
 */
export function celPolygon(
  dc: InkDrawContext,
  points: Vec2[],
  opts: {
    fill: string;
    shadowFill?: string;
    rimColor?: string;
    rimWidth?: number;
    shadowShift?: Vec2;
    lineWidth?: number;
    seedOffset?: number;
    wobbleScale?: number;
    noOutline?: boolean;
    onShadowClip?: (ctx: CanvasRenderingContext2D) => void;
    onFillClip?: (ctx: CanvasRenderingContext2D) => void;
  }
): void {
  if (points.length < 3) return;
  const { ctx, style, passMode, scaleFactor } = dc;

  const traceBasePath = () => {
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i++) {
      ctx.lineTo(points[i].x, points[i].y);
    }
    ctx.closePath();
  };

  if (passMode === 'final' || passMode === 'cel_flat') {
    ctx.save();
    traceBasePath();
    ctx.fillStyle = opts.fill;
    ctx.fill();

    // Clip to polygon interior for hard cel shadow, rim light, and clipped detail passes
    ctx.clip();

    if (opts.onFillClip && passMode === 'final') {
      opts.onFillClip(ctx);
    }

    if (opts.shadowFill) {
      const angleRad = (style.shading.shadowAngleDeg * Math.PI) / 180;
      const defaultShift = 18 * scaleFactor * style.shading.hardShadowRatio;
      const sx = opts.shadowShift?.x ?? Math.cos(angleRad) * defaultShift;
      const sy = opts.shadowShift?.y ?? Math.sin(angleRad) * defaultShift;

      ctx.save();
      ctx.beginPath();
      // Paint entire clipped region in shadow, then punch out the lit offset interior using evenodd
      const xs = points.map((p) => p.x);
      const ys = points.map((p) => p.y);
      const minX = Math.min(...xs) - 40;
      const maxX = Math.max(...xs) + 40;
      const minY = Math.min(...ys) - 40;
      const maxY = Math.max(...ys) + 40;
      ctx.rect(minX, minY, maxX - minX, maxY - minY);
      ctx.moveTo(points[0].x - sx, points[0].y - sy);
      for (let i = 1; i < points.length; i++) {
        ctx.lineTo(points[i].x - sx, points[i].y - sy);
      }
      ctx.closePath();
      ctx.fillStyle = opts.shadowFill;
      ctx.fill('evenodd');

      if (opts.onShadowClip && passMode === 'final') {
        ctx.clip('evenodd');
        opts.onShadowClip(ctx);
      }
      ctx.restore();
    }

    if (opts.rimColor && style.shading.rimLightIntensity > 0.02) {
      const angleRad = (style.shading.shadowAngleDeg * Math.PI) / 180;
      const rimShift = (opts.rimWidth ?? 3.2) * scaleFactor;
      const rx = Math.cos(angleRad) * rimShift;
      const ry = Math.sin(angleRad) * rimShift;
      ctx.save();
      ctx.globalAlpha = style.shading.rimLightIntensity * 0.85;
      ctx.beginPath();
      const xs = points.map((p) => p.x);
      const ys = points.map((p) => p.y);
      ctx.rect(
        Math.min(...xs) - 20,
        Math.min(...ys) - 20,
        Math.max(...xs) - Math.min(...xs) + 40,
        Math.max(...ys) - Math.min(...ys) + 40
      );
      ctx.moveTo(points[0].x + rx, points[0].y + ry);
      for (let i = 1; i < points.length; i++) {
        ctx.lineTo(points[i].x + rx, points[i].y + ry);
      }
      ctx.closePath();
      ctx.fillStyle = opts.rimColor;
      ctx.fill('evenodd');
      ctx.restore();
    }

    ctx.restore();
  } else if (passMode === 'hatching') {
    ctx.save();
    traceBasePath();
    ctx.clip();
    if (opts.onFillClip) opts.onFillClip(ctx);
    if (opts.onShadowClip) opts.onShadowClip(ctx);
    ctx.restore();
  }

  if (!opts.noOutline && (passMode === 'final' || passMode === 'ink_only')) {
    inkPolyline(dc, points, {
      closed: true,
      lineWidth: opts.lineWidth ?? style.ink.outlinePrimary,
      seedOffset: opts.seedOffset,
      wobbleScale: opts.wobbleScale,
    });
  }
}

/** Draws a hand-inked cel-shaded ellipse/circle with optional shadow crescent. */
export function celEllipse(
  dc: InkDrawContext,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  opts: {
    fill: string;
    shadowFill?: string;
    rimColor?: string;
    lineWidth?: number;
    seedOffset?: number;
    rotation?: number;
    segments?: number;
    onShadowClip?: (ctx: CanvasRenderingContext2D) => void;
  }
): void {
  const segs = opts.segments ?? 18;
  const rot = opts.rotation ?? 0;
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);
  const pts: Vec2[] = [];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const lx = Math.cos(a) * rx;
    const ly = Math.sin(a) * ry;
    pts.push({
      x: cx + lx * cos - ly * sin,
      y: cy + lx * sin + ly * cos,
    });
  }
  celPolygon(dc, pts, {
    fill: opts.fill,
    shadowFill: opts.shadowFill,
    rimColor: opts.rimColor,
    lineWidth: opts.lineWidth,
    seedOffset: opts.seedOffset,
    onShadowClip: opts.onShadowClip,
  });
}

/** Draws a hand-inked architectural rectangle with classic nib corner overshoot. */
export function celRect(
  dc: InkDrawContext,
  x: number,
  y: number,
  w: number,
  h: number,
  opts: {
    fill: string;
    shadowFill?: string;
    rimColor?: string;
    lineWidth?: number;
    seedOffset?: number;
    noOutline?: boolean;
    onFillClip?: (ctx: CanvasRenderingContext2D) => void;
    onShadowClip?: (ctx: CanvasRenderingContext2D) => void;
  }
): void {
  const pts: Vec2[] = [
    { x, y },
    { x: x + w, y },
    { x: x + w, y: y + h },
    { x, y: y + h },
  ];
  celPolygon(dc, pts, opts);
}
