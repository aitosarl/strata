/**
 * Pure `<canvas>` Edge-Safe White Background Remover for Google Flow cutouts.
 *
 * - **Edge Flood-Fill (BFS from all 4 image borders):** Only strips connected near-white
 *   pixels (`R,G,B > 238` and low saturation) reachable from the outer borders, leaving
 *   interior whites (eyes, parchment paper, specular glints) 100% intact.
 * - **Optional Inner Holes (`clearInnerHoles`):** Removes enclosed near-white archway /
 *   window openings inside silhouettes while skipping tiny eye-catchlight clusters.
 * - **Soft 1.5px Edge Feather + Color Decontamination:** Smoothly tapers alpha across the
 *   boundary and un-premultiplies white matting from semi-transparent rim pixels so dark
 *   indigo/crimson Sahara scenes show zero white halo fringes.
 */

export interface RemoveWhiteBgOptions {
  /** Also remove enclosed near-white interior holes (e.g. archways, windows, gaps under arms). */
  clearInnerHoles?: boolean;
  /** Minimum per-channel brightness [0..255] to qualify as near-white background (default 238). */
  whiteThreshold?: number;
  /** Maximum HSV saturation [0..1] for near-white background pixels (default 0.12). */
  maxSaturation?: number;
  /** Edge feather width in pixels (default 1.5). */
  featherRadiusPx?: number;
}

export interface WhiteCornerCheckResult {
  hasWhiteCorners: boolean;
  whiteCornerCount: number;
}

async function decodeFileToCanvas(file: File): Promise<{
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
}> {
  let drawSource: CanvasImageSource;
  let width = 0;
  let height = 0;
  let cleanup = () => {};

  if (typeof createImageBitmap === 'function' && !/\.svg$/i.test(file.name)) {
    const bitmap = await createImageBitmap(file);
    width = bitmap.width;
    height = bitmap.height;
    drawSource = bitmap;
    cleanup = () => bitmap.close();
  } else {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error(`Could not decode "${file.name}".`));
        el.src = url;
      });
      width = img.naturalWidth || img.width || 512;
      height = img.naturalHeight || img.height || 512;
      drawSource = img;
      cleanup = () => URL.revokeObjectURL(url);
    } catch (err) {
      URL.revokeObjectURL(url);
      throw err;
    }
  }

  try {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, width);
    canvas.height = Math.max(1, height);
    const ctx = canvas.getContext('2d', { alpha: true, willReadFrequently: true });
    if (!ctx) {
      throw new Error('Could not initialize 2D canvas context for white background removal.');
    }
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(drawSource, 0, 0, canvas.width, canvas.height);
    return { canvas, ctx, width: canvas.width, height: canvas.height };
  } finally {
    cleanup();
  }
}

/**
 * Checks whether an image has solid white corners (`alpha > 250` and `R,G,B > 240`),
 * indicating an un-matted white studio backdrop on a `midground` or `hero_cutout` export.
 */
export async function detectFileHasWhiteCorners(file: File): Promise<WhiteCornerCheckResult> {
  if (typeof document === 'undefined') {
    return { hasWhiteCorners: false, whiteCornerCount: 0 };
  }

  try {
    let drawSource: CanvasImageSource;
    let cleanup = () => {};

    if (typeof createImageBitmap === 'function' && !/\.svg$/i.test(file.name)) {
      const bitmap = await createImageBitmap(file);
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
      drawSource = img;
      cleanup = () => URL.revokeObjectURL(url);
    }

    try {
      // Sample into a crisp 64x64 grid so border corners read accurately and fast
      const S = 64;
      const canvas = document.createElement('canvas');
      canvas.width = S;
      canvas.height = S;
      const ctx = canvas.getContext('2d', { alpha: true, willReadFrequently: true });
      if (!ctx) return { hasWhiteCorners: false, whiteCornerCount: 0 };

      ctx.clearRect(0, 0, S, S);
      ctx.drawImage(drawSource, 0, 0, S, S);
      const { data } = ctx.getImageData(0, 0, S, S);

      const corners: Array<[number, number]> = [
        [0, 0],
        [S - 1, 0],
        [0, S - 1],
        [S - 1, S - 1],
      ];

      let whiteCornerCount = 0;
      for (const [cx, cy] of corners) {
        const idx = (cy * S + cx) * 4;
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        const a = data[idx + 3];
        if (a > 250 && r > 240 && g > 240 && b > 240) {
          whiteCornerCount += 1;
        }
      }

      // Trigger if at least 2 corners are solid pure white (e.g. top-left + top-right sky above a wide dune)
      return {
        hasWhiteCorners: whiteCornerCount >= 2,
        whiteCornerCount,
      };
    } finally {
      cleanup();
    }
  } catch {
    return { hasWhiteCorners: false, whiteCornerCount: 0 };
  }
}

function isNearWhitePixel(
  r: number,
  g: number,
  b: number,
  a: number,
  whiteThreshold: number,
  maxSaturation: number
): boolean {
  if (a < 18) return true;
  if (r <= whiteThreshold || g <= whiteThreshold || b <= whiteThreshold) return false;
  const maxC = Math.max(r, g, b);
  const minC = Math.min(r, g, b);
  const sat = maxC > 0 ? (maxC - minC) / maxC : 0;
  return sat <= maxSaturation;
}

function isAntiAliasedLightFringe(
  r: number,
  g: number,
  b: number,
  a: number,
  whiteThreshold: number
): boolean {
  if (a < 18) return false;
  const softFloor = Math.max(195, whiteThreshold - 38);
  if (r < softFloor || g < softFloor || b < softFloor) return false;
  const maxC = Math.max(r, g, b);
  const minC = Math.min(r, g, b);
  const sat = maxC > 0 ? (maxC - minC) / maxC : 0;
  return sat <= 0.16;
}

/**
 * Strips connected edge white background from an image File via 4-border BFS flood-fill,
 * optional interior archway/window hole clearing, 1.5px soft edge feathering, and white-halo
 * color decontamination. Returns a lossless RGBA PNG File.
 */
export async function removeWhiteBackground(
  file: File,
  options?: RemoveWhiteBgOptions
): Promise<File> {
  const clearInnerHoles = Boolean(options?.clearInnerHoles);
  const whiteThreshold = options?.whiteThreshold ?? 238;
  const maxSaturation = options?.maxSaturation ?? 0.12;
  const featherRadius = Math.max(0.5, options?.featherRadiusPx ?? 1.5);

  const { canvas, ctx, width, height } = await decodeFileToCanvas(file);
  const imgData = ctx.getImageData(0, 0, width, height);
  const data = imgData.data;
  const totalPixels = width * height;

  // bgMask: 0 = foreground, 1 = removed background
  const bgMask = new Uint8Array(totalPixels);
  const queue = new Int32Array(totalPixels);
  let qHead = 0;
  let qTail = 0;

  const enqueueIfBorderWhite = (x: number, y: number) => {
    const pIdx = y * width + x;
    if (bgMask[pIdx] !== 0) return;
    const o = pIdx * 4;
    if (
      isNearWhitePixel(
        data[o],
        data[o + 1],
        data[o + 2],
        data[o + 3],
        whiteThreshold,
        maxSaturation
      )
    ) {
      bgMask[pIdx] = 1;
      queue[qTail++] = pIdx;
    }
  };

  // 1. Seed BFS along all 4 outer image borders
  for (let x = 0; x < width; x++) {
    enqueueIfBorderWhite(x, 0);
    enqueueIfBorderWhite(x, height - 1);
  }
  for (let y = 1; y < height - 1; y++) {
    enqueueIfBorderWhite(0, y);
    enqueueIfBorderWhite(width - 1, y);
  }

  // 2. 4-connected BFS flood-fill from outer borders
  while (qHead < qTail) {
    const cur = queue[qHead++];
    const cx = cur % width;
    const cy = (cur - cx) / width;

    // Left
    if (cx > 0) {
      const nIdx = cur - 1;
      if (bgMask[nIdx] === 0) {
        const o = nIdx * 4;
        if (
          isNearWhitePixel(
            data[o],
            data[o + 1],
            data[o + 2],
            data[o + 3],
            whiteThreshold,
            maxSaturation
          )
        ) {
          bgMask[nIdx] = 1;
          queue[qTail++] = nIdx;
        }
      }
    }
    // Right
    if (cx + 1 < width) {
      const nIdx = cur + 1;
      if (bgMask[nIdx] === 0) {
        const o = nIdx * 4;
        if (
          isNearWhitePixel(
            data[o],
            data[o + 1],
            data[o + 2],
            data[o + 3],
            whiteThreshold,
            maxSaturation
          )
        ) {
          bgMask[nIdx] = 1;
          queue[qTail++] = nIdx;
        }
      }
    }
    // Up
    if (cy > 0) {
      const nIdx = cur - width;
      if (bgMask[nIdx] === 0) {
        const o = nIdx * 4;
        if (
          isNearWhitePixel(
            data[o],
            data[o + 1],
            data[o + 2],
            data[o + 3],
            whiteThreshold,
            maxSaturation
          )
        ) {
          bgMask[nIdx] = 1;
          queue[qTail++] = nIdx;
        }
      }
    }
    // Down
    if (cy + 1 < height) {
      const nIdx = cur + width;
      if (bgMask[nIdx] === 0) {
        const o = nIdx * 4;
        if (
          isNearWhitePixel(
            data[o],
            data[o + 1],
            data[o + 2],
            data[o + 3],
            whiteThreshold,
            maxSaturation
          )
        ) {
          bgMask[nIdx] = 1;
          queue[qTail++] = nIdx;
        }
      }
    }
  }

  // 3. Optional: Clear enclosed inner near-white holes (archways, windows, gaps under arms)
  //    Uses a minimum area floor so tiny eye specular dots stay intact.
  if (clearInnerHoles) {
    const visitedHole = new Uint8Array(totalPixels);
    const compBuf = new Int32Array(totalPixels);
    const minHolePixels = Math.max(36, Math.floor(totalPixels * 0.00035));

    for (let i = 0; i < totalPixels; i++) {
      if (bgMask[i] !== 0 || visitedHole[i] !== 0) continue;
      const o = i * 4;
      if (
        !isNearWhitePixel(
          data[o],
          data[o + 1],
          data[o + 2],
          data[o + 3],
          whiteThreshold,
          maxSaturation
        )
      ) {
        continue;
      }

      // BFS this interior near-white component
      let hHead = 0;
      let hTail = 0;
      visitedHole[i] = 1;
      compBuf[hTail++] = i;

      while (hHead < hTail) {
        const cur = compBuf[hHead++];
        const cx = cur % width;
        const cy = (cur - cx) / width;

        const tryNeighbor = (nIdx: number) => {
          if (bgMask[nIdx] !== 0 || visitedHole[nIdx] !== 0) return;
          const no = nIdx * 4;
          if (
            isNearWhitePixel(
              data[no],
              data[no + 1],
              data[no + 2],
              data[no + 3],
              whiteThreshold,
              maxSaturation
            )
          ) {
            visitedHole[nIdx] = 1;
            compBuf[hTail++] = nIdx;
          }
        };

        if (cx > 0) tryNeighbor(cur - 1);
        if (cx + 1 < width) tryNeighbor(cur + 1);
        if (cy > 0) tryNeighbor(cur - width);
        if (cy + 1 < height) tryNeighbor(cur + width);
      }

      if (hTail >= minHolePixels) {
        for (let k = 0; k < hTail; k++) {
          bgMask[compBuf[k]] = 1;
        }
      }
    }
  }

  // 4. Compute Euclidean distance (up to 3px) from every foreground pixel to the nearest removed bgMask pixel
  //    using a fast multi-source BFS ring so we only touch the boundary band (~1-3px wide).
  const INF = 99;
  const distPx = new Float32Array(totalPixels);
  distPx.fill(INF);

  // First zero-out removed background pixels
  for (let i = 0; i < totalPixels; i++) {
    if (bgMask[i] === 1) {
      distPx[i] = 0;
      data[i * 4 + 3] = 0;
    }
  }

  // Evaluate exact local Euclidean distance within radius 2 around background boundary
  const maxCheckR = Math.ceil(featherRadius) + 1;
  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    for (let x = 0; x < width; x++) {
      const pIdx = rowOff + x;
      if (bgMask[pIdx] === 1) continue;

      // Quick reject: only pixels near a background pixel need distance computation
      let touchesBg = false;
      const yMin = Math.max(0, y - maxCheckR);
      const yMax = Math.min(height - 1, y + maxCheckR);
      const xMin = Math.max(0, x - maxCheckR);
      const xMax = Math.min(width - 1, x + maxCheckR);

      let minD2 = maxCheckR * maxCheckR + 1;
      for (let ny = yMin; ny <= yMax; ny++) {
        const nRow = ny * width;
        const dy = ny - y;
        const dy2 = dy * dy;
        for (let nx = xMin; nx <= xMax; nx++) {
          if (bgMask[nRow + nx] === 1) {
            const dx = nx - x;
            const d2 = dx * dx + dy2;
            if (d2 < minD2) {
              minD2 = d2;
              touchesBg = true;
            }
          }
        }
      }

      if (touchesBg) {
        distPx[pIdx] = Math.sqrt(minD2);
      }
    }
  }

  // 5. Soft 1.5px edge feather + white-halo color decontamination
  //    Copy original RGB before decontaminating so neighbor interior lookups remain clean
  const origRgb = new Uint8ClampedArray(data);

  for (let y = 0; y < height; y++) {
    const rowOff = y * width;
    for (let x = 0; x < width; x++) {
      const pIdx = rowOff + x;
      const d = distPx[pIdx];
      if (d <= 0 || d > featherRadius + 1.0) continue;

      const o = pIdx * 4;
      const origA = origRgb[o + 3];
      if (origA === 0) continue;

      const r = origRgb[o];
      const g = origRgb[o + 1];
      const b = origRgb[o + 2];

      // Smooth 1.5px boundary alpha taper:
      // Pixels at d = 1.0 (immediate 4-neighbor to bg) receive soft taper;
      // anti-aliased bright white fringe pixels fade even more cleanly.
      const t = Math.max(0, Math.min(1, (d - 0.35) / featherRadius));
      const smoothFeather = t * t * (3 - 2 * t);

      let alphaFactor = smoothFeather;
      if (isAntiAliasedLightFringe(r, g, b, origA, whiteThreshold)) {
        const avgLum = (r + g + b) / (3 * 255);
        // Stronger suppression on bright white anti-aliased halo pixels right on the border
        const whiteness = Math.max(0, Math.min(1, (avgLum - 0.74) / 0.24));
        alphaFactor *= 1.0 - whiteness * 0.72;
      }

      const nextAlpha = Math.max(0, Math.min(255, Math.round(origA * alphaFactor)));
      data[o + 3] = nextAlpha;

      if (nextAlpha <= 2) {
        data[o + 3] = 0;
        continue;
      }

      // Color Decontamination:
      // Pull RGB away from white background matte by sampling solid interior foreground neighbors (d >= featherRadius + 0.5)
      if (nextAlpha < 248) {
        let sumR = 0;
        let sumG = 0;
        let sumB = 0;
        let sumW = 0;

        const rScan = 3;
        const y0 = Math.max(0, y - rScan);
        const y1 = Math.min(height - 1, y + rScan);
        const x0 = Math.max(0, x - rScan);
        const x1 = Math.min(width - 1, x + rScan);

        for (let ny = y0; ny <= y1; ny++) {
          const nRow = ny * width;
          for (let nx = x0; nx <= x1; nx++) {
            const nIdx = nRow + nx;
            const nd = distPx[nIdx];
            if (nd < featherRadius + 0.5) continue;
            const no = nIdx * 4;
            if (origRgb[no + 3] < 200) continue;
            const w = 1 / (1 + Math.hypot(nx - x, ny - y));
            sumR += origRgb[no] * w;
            sumG += origRgb[no + 1] * w;
            sumB += origRgb[no + 2] * w;
            sumW += w;
          }
        }

        const aNorm = nextAlpha / 255;
        // Analytical un-premultiply assuming white (255) background contribution
        const unpremR = Math.max(0, Math.min(255, (r - (1 - aNorm) * 255) / Math.max(0.25, aNorm)));
        const unpremG = Math.max(0, Math.min(255, (g - (1 - aNorm) * 255) / Math.max(0.25, aNorm)));
        const unpremB = Math.max(0, Math.min(255, (b - (1 - aNorm) * 255) / Math.max(0.25, aNorm)));

        if (sumW > 0.001) {
          const avgFgR = sumR / sumW;
          const avgFgG = sumG / sumW;
          const avgFgB = sumB / sumW;
          // Blend toward interior foreground pigment stronger as alpha drops toward 0
          const bleedPull = Math.max(0.35, 1.0 - aNorm * 0.72);
          data[o] = Math.round(unpremR * (1 - bleedPull) + avgFgR * bleedPull);
          data[o + 1] = Math.round(unpremG * (1 - bleedPull) + avgFgG * bleedPull);
          data[o + 2] = Math.round(unpremB * (1 - bleedPull) + avgFgB * bleedPull);
        } else {
          data[o] = Math.round(unpremR);
          data[o + 1] = Math.round(unpremG);
          data[o + 2] = Math.round(unpremB);
        }
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);

  const pngBlob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error(`Failed to encode cleaned PNG for "${file.name}".`));
    }, 'image/png');
  });

  const targetName = /\.png$/i.test(file.name)
    ? file.name
    : `${file.name.replace(/\.[^.]+$/, '')}.png`;
  return new File([pngBlob], targetName, { type: 'image/png' });
}
