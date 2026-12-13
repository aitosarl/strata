import type { RenderPassMode } from '../types/engine';
import { applyPlaneCameraTransform, type CameraState } from './camera25d';

let scratchPlaneCanvas: HTMLCanvasElement | null = null;

function ensureScratchCanvas(width: number, height: number): HTMLCanvasElement {
  if (!scratchPlaneCanvas) {
    scratchPlaneCanvas = document.createElement('canvas');
  }
  if (scratchPlaneCanvas.width !== width || scratchPlaneCanvas.height !== height) {
    scratchPlaneCanvas.width = width;
    scratchPlaneCanvas.height = height;
  }
  return scratchPlaneCanvas;
}

/**
 * Computes long-lens shallow Depth-of-Field blur radius in pixels
 * based on distance between `planeZ` and the camera's `focalPlane`.
 */
export function computePlaneDofBlurPx(
  planeZ: number,
  cam: CameraState,
  enableDof: boolean,
  passMode: RenderPassMode
): number {
  if (!enableDof || passMode !== 'final') return 0;
  const dist = Math.abs(planeZ - cam.focalPlane);
  if (dist < 0.08) return 0;
  // Close-up zoom amplifies shallow DOF bokeh naturally
  const zoomBoost = Math.max(1, cam.zoom * 1.15);
  return Math.min(12, dist * cam.dofBlurPx * zoomBoost);
}

/**
 * Renders a depth plane through the 2.5D camera and optional offscreen shallow-DOF
 * lens blur compositor (or false-color depth plane visualization when inspecting `depth_planes`).
 */
export function compositeDepthPlane(
  targetCtx: CanvasRenderingContext2D,
  width: number,
  height: number,
  planeZ: number,
  cam: CameraState,
  enableDof: boolean,
  passMode: RenderPassMode,
  drawPlaneFn: (ctx: CanvasRenderingContext2D) => void
): void {
  const blurPx = computePlaneDofBlurPx(planeZ, cam, enableDof, passMode);

  if (passMode === 'depth_planes') {
    const scratch = ensureScratchCanvas(width, height);
    const sctx = scratch.getContext('2d');
    if (!sctx) return;
    sctx.clearRect(0, 0, width, height);
    sctx.save();
    applyPlaneCameraTransform(sctx, width, height, cam, planeZ);
    drawPlaneFn(sctx);
    sctx.restore();

    // Map Z-plane depth to crisp technical color bands for inspection
    sctx.save();
    sctx.globalCompositeOperation = 'source-atop';
    const depthColor =
      planeZ < 0.25
        ? 'rgba(52, 92, 168, 0.72)'
        : planeZ < 0.65
        ? 'rgba(72, 148, 164, 0.72)'
        : planeZ < 1.2
        ? 'rgba(226, 152, 62, 0.72)'
        : 'rgba(217, 74, 56, 0.78)';
    sctx.fillStyle = depthColor;
    sctx.fillRect(0, 0, width, height);
    sctx.restore();

    targetCtx.drawImage(scratch, 0, 0);
    return;
  }

  if (blurPx >= 0.45) {
    const scratch = ensureScratchCanvas(width, height);
    const sctx = scratch.getContext('2d');
    if (!sctx) return;
    sctx.clearRect(0, 0, width, height);
    sctx.save();
    applyPlaneCameraTransform(sctx, width, height, cam, planeZ);
    drawPlaneFn(sctx);
    sctx.restore();

    targetCtx.save();
    targetCtx.filter = `blur(${blurPx.toFixed(2)}px)`;
    targetCtx.drawImage(scratch, 0, 0);
    targetCtx.filter = 'none';
    targetCtx.restore();
  } else {
    targetCtx.save();
    applyPlaneCameraTransform(targetCtx, width, height, cam, planeZ);
    drawPlaneFn(targetCtx);
    targetCtx.restore();
  }
}

/**
 * Draws dramatic European comic radial speed/motion lines during rapid crash zooms.
 */
export function drawCrashZoomMotionLines(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  cam: CameraState,
  passMode: RenderPassMode
): void {
  if (passMode === 'cel_flat' || passMode === 'depth_planes') return;
  const speed = Math.abs(cam.velocityZoom);
  if (speed < 1.1) return;

  const intensity = Math.min(1, (speed - 1.1) / 1.4);
  const cx = width * 0.5;
  const cy = height * 0.44;
  const maxR = Math.hypot(width, height) * 0.65;

  ctx.save();
  ctx.strokeStyle = `rgba(11, 12, 16, ${(intensity * 0.42).toFixed(3)})`;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  const rays = 36;
  for (let i = 0; i < rays; i++) {
    const ang = (i / rays) * Math.PI * 2;
    const innerR = maxR * (0.48 + ((i * 19) % 10) * 0.025);
    ctx.moveTo(cx + Math.cos(ang) * innerR, cy + Math.sin(ang) * innerR);
    ctx.lineTo(cx + Math.cos(ang) * maxR, cy + Math.sin(ang) * maxR);
  }
  ctx.stroke();
  ctx.restore();
}
