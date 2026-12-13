import type { TransitionType } from '../types/engine';
import { clamp } from '../ink_engine/prng';

function easeInOutQuart(t: number): number {
  return t < 0.5 ? 8 * t * t * t * t : 1 - Math.pow(-2 * t + 2, 4) / 2;
}

/**
 * Deterministic transition compositor blending outgoing beat canvas A and incoming beat canvas B.
 * Implements whip_pan_left, whip_pan_right (with directional motion blur streaks),
 * match_cut_iris, jagged dry-brush ink_wipe, and smooth cross_dissolve.
 */
export function compositeTransition(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  fromCanvas: HTMLCanvasElement,
  toCanvas: HTMLCanvasElement,
  type: TransitionType,
  progress: number
): void {
  const p = clamp(progress, 0, 1);
  const ep = easeInOutQuart(p);

  ctx.save();
  ctx.clearRect(0, 0, width, height);

  if (type === 'whip_pan_right' || type === 'whip_pan_left') {
    const dir = type === 'whip_pan_right' ? -1 : 1;
    const offset = dir * ep * width;
    const smearPower = Math.sin(p * Math.PI);

    // Multi-tap horizontal motion smear during whip velocity peak
    const taps = smearPower > 0.15 ? 5 : 1;
    for (let i = 0; i < taps; i++) {
      const jitter = (i - (taps - 1) * 0.5) * smearPower * 18 * dir;
      ctx.globalAlpha = i === 0 ? 1 : 0.34 / taps;
      ctx.drawImage(fromCanvas, offset + jitter, 0);
      ctx.drawImage(toCanvas, offset - dir * width + jitter, 0);
    }

    // Inked horizontal speed streaks across frame
    if (smearPower > 0.12) {
      ctx.globalAlpha = smearPower * 0.55;
      ctx.strokeStyle = '#0D0E11';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      for (let s = 0; s < 16; s++) {
        const y = ((s + 0.5) / 16) * height;
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
      }
      ctx.stroke();
    }
  } else if (type === 'match_cut_iris') {
    // High-contrast graphic-novel iris snap closing on beat A, opening onto beat B
    const cx = width * 0.5;
    const cy = height * 0.44;
    const maxR = Math.hypot(width, height) * 0.72;

    if (p < 0.5) {
      const u = easeInOutQuart(p * 2);
      const r = Math.max(0, maxR * (1 - u));
      ctx.fillStyle = '#0B0C0F';
      ctx.fillRect(0, 0, width, height);
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(fromCanvas, 0, 0);
    } else {
      const u = easeInOutQuart((p - 0.5) * 2);
      const r = Math.max(0, maxR * u);
      ctx.fillStyle = '#0B0C0F';
      ctx.fillRect(0, 0, width, height);
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(toCanvas, 0, 0);
    }
  } else if (type === 'ink_wipe') {
    // Jagged dry-brush black ink swipe across frame
    ctx.drawImage(fromCanvas, 0, 0);
    const edgeX = (ep * 1.25 - 0.12) * width;

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(-40, -40);
    for (let i = 0; i <= 18; i++) {
      const y = (i / 18) * (height + 80) - 40;
      const tooth = Math.sin(i * 2.7) * 28 + Math.cos(i * 4.3) * 14;
      ctx.lineTo(edgeX + tooth, y);
    }
    ctx.lineTo(-40, height + 40);
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(toCanvas, 0, 0);
    ctx.restore();

    // Thick ink brush border along the wipe seam
    ctx.strokeStyle = '#0B0C0F';
    ctx.lineWidth = 22;
    ctx.beginPath();
    for (let i = 0; i <= 18; i++) {
      const y = (i / 18) * (height + 80) - 40;
      const tooth = Math.sin(i * 2.7) * 28 + Math.cos(i * 4.3) * 14;
      if (i === 0) ctx.moveTo(edgeX + tooth, y);
      else ctx.lineTo(edgeX + tooth, y);
    }
    ctx.stroke();
  } else {
    // cross_dissolve (or default)
    ctx.drawImage(fromCanvas, 0, 0);
    ctx.globalAlpha = ep;
    ctx.drawImage(toCanvas, 0, 0);
  }

  ctx.restore();
}
