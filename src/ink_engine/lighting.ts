import type { LightingPalette, PaletteAndStyleConfig, RenderPassMode } from '../types/engine';
import { mulberry32 } from './prng';

let cachedPaperCanvas: HTMLCanvasElement | null = null;
let cachedPaperSeed = -1;

/**
 * Procedurally synthesizes a tileable cold-press comic paper texture
 * (fiber flecks + subtle tooth grain) with zero external image assets.
 */
function getPaperGrainCanvas(seed: number): HTMLCanvasElement {
  if (cachedPaperCanvas && cachedPaperSeed === seed) {
    return cachedPaperCanvas;
  }
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const img = ctx.createImageData(size, size);
  const rand = mulberry32((seed ^ 0x51a9c3) >>> 0);

  for (let i = 0; i < img.data.length; i += 4) {
    const v = 112 + Math.floor((rand() - 0.5) * 62);
    img.data[i] = v + 4;
    img.data[i + 1] = v + 1;
    img.data[i + 2] = v - 5;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);

  // Add fine horizontal & diagonal paper fibers
  ctx.strokeStyle = 'rgba(28, 24, 20, 0.16)';
  ctx.lineWidth = 0.7;
  for (let f = 0; f < 110; f++) {
    const x = rand() * size;
    const y = rand() * size;
    const len = 6 + rand() * 18;
    const ang = (rand() - 0.5) * 0.9;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    ctx.stroke();
  }

  cachedPaperCanvas = canvas;
  cachedPaperSeed = seed;
  return canvas;
}

/** Draws a volumetric sodium streetlamp or headlight cone with hatched atmospheric motes. */
export function drawVolumetricLightCone(
  ctx: CanvasRenderingContext2D,
  originX: number,
  originY: number,
  targetX: number,
  targetY: number,
  spreadRadius: number,
  lampGlowHex: string,
  intensity = 0.32
): void {
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  const grad = ctx.createRadialGradient(
    originX,
    originY,
    4,
    (originX + targetX) * 0.5,
    (originY + targetY) * 0.5,
    Math.hypot(targetX - originX, targetY - originY) * 0.85
  );
  grad.addColorStop(0, lampGlowHex);
  grad.addColorStop(0.45, `${lampGlowHex}55`);
  grad.addColorStop(1, 'rgba(0,0,0,0)');

  ctx.globalAlpha = intensity;
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(originX - 8, originY);
  ctx.lineTo(originX + 8, originY);
  ctx.lineTo(targetX + spreadRadius, targetY);
  ctx.lineTo(targetX - spreadRadius, targetY);
  ctx.closePath();
  ctx.fill();

  // Warm lamp bulb halo
  const halo = ctx.createRadialGradient(originX, originY, 2, originX, originY, spreadRadius * 0.42);
  halo.addColorStop(0, '#FFF6DC');
  halo.addColorStop(0.28, `${lampGlowHex}BB`);
  halo.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.globalAlpha = intensity * 1.4;
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(originX, originY, spreadRadius * 0.42, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

/** Applies the scene lighting wash (amber sunset, deep navy night, sodium rain, overcast slate). */
export function applyLightingWash(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  palette: LightingPalette,
  passMode: RenderPassMode
): void {
  if (passMode !== 'final') return;

  ctx.save();
  // Atmospheric top-down color wash
  const washGrad = ctx.createLinearGradient(0, 0, 0, height);
  washGrad.addColorStop(0, palette.washTop);
  washGrad.addColorStop(0.55, 'rgba(0,0,0,0)');
  washGrad.addColorStop(1, palette.washBottom);

  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = washGrad;
  ctx.fillRect(0, 0, width, height);

  // Subtle high-contrast comic dramatic print-grade S-curve overlay
  ctx.globalCompositeOperation = 'soft-light';
  const contrastGrad = ctx.createLinearGradient(0, 0, width, height);
  contrastGrad.addColorStop(0, 'rgba(255, 240, 215, 0.16)');
  contrastGrad.addColorStop(0.6, 'rgba(20, 24, 34, 0.08)');
  contrastGrad.addColorStop(1, 'rgba(10, 12, 18, 0.28)');
  ctx.fillStyle = contrastGrad;
  ctx.fillRect(0, 0, width, height);

  ctx.restore();
}

/** Applies procedural cold-press paper texture grain, comic frame border, and dark cinema vignette. */
export function applyPaperGrainAndVignette(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  style: PaletteAndStyleConfig,
  enableGrain: boolean,
  passMode: RenderPassMode
): void {
  if (passMode !== 'final') return;

  ctx.save();
  if (enableGrain && style.shading.paperGrainOpacity > 0.005) {
    const paper = getPaperGrainCanvas(style.seed);
    const pattern = ctx.createPattern(paper, 'repeat');
    if (pattern) {
      ctx.globalCompositeOperation = 'overlay';
      ctx.globalAlpha = style.shading.paperGrainOpacity;
      ctx.fillStyle = pattern;
      ctx.fillRect(0, 0, width, height);
    }
  }

  // Lens vignette
  if (style.shading.vignetteStrength > 0.01) {
    const cx = width * 0.5;
    const cy = height * 0.48;
    const outerR = Math.hypot(width, height) * 0.62;
    const vig = ctx.createRadialGradient(cx, cy, outerR * 0.42, cx, cy, outerR);
    vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vig.addColorStop(1, `rgba(7, 8, 12, ${style.shading.vignetteStrength.toFixed(3)})`);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, width, height);
  }

  // Subtle European graphic-novel inner ink frame hairline
  ctx.globalCompositeOperation = 'source-over';
  ctx.strokeStyle = style.ink.color;
  ctx.lineWidth = Math.max(4, Math.round(Math.min(width, height) * 0.01));
  ctx.strokeRect(0, 0, width, height);

  ctx.restore();
}
