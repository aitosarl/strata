/**
 * Typed browser client for the 100% offline Google Flow Scene Pack disk store
 * (`/api/flow-packs/*`).
 *
 * Image bytes are stored on disk under `.cache/flow-packs/<packId>/` (never in
 * `localStorage`) and served back as immutable binary PNG/SVG URLs.
 */

export type FlowLayerRole = 'background' | 'midground' | 'foreground' | 'hero_cutout';

export interface FlowLayerAsset {
  id: string;
  role: FlowLayerRole;
  file: string;
  depthFile?: string;
  normalFile?: string;
  zDepth: number;
  parallaxFactor: number;
  /** Uniform layer scale multiplier (default 1.0, range 0.2–2.5). */
  scale?: number;
  /** Normalized horizontal offset (-1..1, default 0). */
  offsetX?: number;
  /** Normalized vertical offset (-1..1, default 0). */
  offsetY?: number;
}

export interface FlowScenePack {
  packId: string;
  name: string;
  aspectRatio: '9:16' | '16:9';
  createdAt: string;
  layers: FlowLayerAsset[];
}

export const FLOW_ROLE_DEFAULTS: Record<
  FlowLayerRole,
  {
    zDepth: number;
    parallaxFactor: number;
    label: string;
    scale: number;
    offsetX: number;
    offsetY: number;
  }
> = {
  background: { zDepth: -14, parallaxFactor: 0.08, label: 'Background', scale: 1.0, offsetX: 0, offsetY: 0 },
  midground: { zDepth: -5, parallaxFactor: 0.45, label: 'Midground', scale: 1.0, offsetX: 0, offsetY: 0 },
  foreground: { zDepth: 1.5, parallaxFactor: 1.0, label: 'Foreground', scale: 1.0, offsetX: 0, offsetY: 0 },
  hero_cutout: { zDepth: 0, parallaxFactor: 1.0, label: 'Hero Cutout', scale: 1.0, offsetX: 0, offsetY: 0 },
};

export class FlowPackClientError extends Error {
  public readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'FlowPackClientError';
    this.status = status;
  }
}

/** Sanitizes a user-provided filename into a safe disk filename (`.svg` kept, raster formats normalized to `.png`). */
export function sanitizeFlowFilename(rawName: string): string {
  const trimmed = rawName.trim();
  const isSvg = /\.svg$/i.test(trimmed);
  const ext = isSvg ? '.svg' : '.png';
  const stem = trimmed
    .replace(/\.(png|webp|jpe?g|svg)$/i, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/\.{2,}/g, '.')
    .replace(/^[-._]+|[-._]+$/g, '')
    .slice(0, 120);
  return `${stem || 'layer'}${ext}`;
}

/** Converts a display name into a valid lowercase packId slug (`[a-z0-9][a-z0-9_-]{0,63}`). */
export function slugifyFlowPackId(name: string): string {
  const slug = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^[^a-z0-9]+|[-_]+$/g, '')
    .slice(0, 64);
  return slug || `flow-pack-${Date.now().toString(36)}`;
}

/** Returns the server URL for an asset stored in `.cache/flow-packs/<packId>/<filename>`. */
export function getFlowAssetUrl(packId: string, filename: string, cacheBust?: string): string {
  const base = `/api/flow-packs/${encodeURIComponent(packId)}/${encodeURIComponent(filename)}`;
  return cacheBust ? `${base}?v=${encodeURIComponent(cacheBust)}` : base;
}

async function hasValidPngHeader(file: File): Promise<boolean> {
  if (file.size < 8) return false;
  const header = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  return (
    header[0] === 0x89 &&
    header[1] === 0x50 &&
    header[2] === 0x4e &&
    header[3] === 0x47 &&
    header[4] === 0x0d &&
    header[5] === 0x0a &&
    header[6] === 0x1a &&
    header[7] === 0x0a
  );
}

async function reencodeRasterFileToPng(file: File, targetFilename: string): Promise<File> {
  let width = 0;
  let height = 0;
  let drawSource: CanvasImageSource;
  let cleanup: () => void = () => {};

  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(file);
    width = bitmap.width;
    height = bitmap.height;
    drawSource = bitmap;
    cleanup = () => bitmap.close();
  } else {
    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error(`Could not decode image "${file.name}".`));
        el.src = objectUrl;
      });
      width = img.naturalWidth || img.width;
      height = img.naturalHeight || img.height;
      drawSource = img;
      cleanup = () => URL.revokeObjectURL(objectUrl);
    } catch (err) {
      URL.revokeObjectURL(objectUrl);
      throw err;
    }
  }

  try {
    if (width <= 0 || height <= 0) {
      throw new Error(`Decoded image "${file.name}" has invalid dimensions.`);
    }
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) {
      throw new Error('Could not initialize offscreen 2D canvas for PNG normalization.');
    }
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(drawSource, 0, 0, width, height);

    const pngBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error(`Failed to re-encode "${file.name}" as PNG.`));
      }, 'image/png');
    });

    return new File([pngBlob], targetFilename, { type: 'image/png' });
  } finally {
    cleanup();
  }
}

/**
 * Ensures every uploaded raster file is a true RGBA PNG (`89 50 4E 47` header),
 * auto-converting WebP, JPEG, or misnamed `.png` exports via `createImageBitmap` + offscreen canvas.
 * Leaves valid PNGs and `.svg` files untouched.
 */
export async function normalizeFlowUploadFile(file: File): Promise<File> {
  if (/\.svg$/i.test(file.name) || file.type === 'image/svg+xml') {
    return file;
  }

  const targetFilename = /\.png$/i.test(file.name)
    ? file.name
    : sanitizeFlowFilename(file.name);

  if (await hasValidPngHeader(file)) {
    return file.name === targetFilename
      ? file
      : new File([file], targetFilename, { type: 'image/png' });
  }

  return reencodeRasterFileToPng(file, targetFilename);
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error(`Failed to read file "${file.name}".`));
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      if (commaIdx < 0) {
        reject(new Error(`Failed to encode file "${file.name}".`));
        return;
      }
      resolve(result.slice(commaIdx + 1));
    };
    reader.readAsDataURL(file);
  });
}

async function parseResponseOrThrow<T>(response: Response): Promise<T> {
  const text = await response.text();
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
  }
  if (!response.ok) {
    const msg =
      parsed && typeof parsed === 'object' && typeof (parsed as { error?: unknown }).error === 'string'
        ? (parsed as { error: string }).error
        : `Flow Pack request failed (${response.status})`;
    throw new FlowPackClientError(msg, response.status);
  }
  return parsed as T;
}

/** Lists all saved `FlowScenePack` manifests from local disk. */
export async function listFlowPacks(signal?: AbortSignal): Promise<FlowScenePack[]> {
  const response = await fetch('/api/flow-packs', {
    method: 'GET',
    signal,
  });
  const data = await parseResponseOrThrow<{ packs: FlowScenePack[] }>(response);
  return Array.isArray(data.packs) ? data.packs : [];
}

/**
 * Uploads PNG/SVG files and manifest layer metadata to `.cache/flow-packs/<packId>/`.
 * Automatically normalizes WebP/JPEG or misnamed `.png` rasters to true RGBA PNGs before upload.
 */
export async function uploadFlowPack(
  packId: string,
  name: string,
  aspectRatio: '9:16' | '16:9',
  files: File[],
  layers: FlowLayerAsset[],
  signal?: AbortSignal
): Promise<FlowScenePack> {
  const normalizedFiles = await Promise.all(files.map((file) => normalizeFlowUploadFile(file)));
  const encodedFiles = await Promise.all(
    normalizedFiles.map(async (file) => ({
      filename: file.name,
      dataBase64: await fileToBase64(file),
    }))
  );

  const response = await fetch(`/api/flow-packs/${encodeURIComponent(packId)}/upload`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name,
      aspectRatio,
      layers,
      files: encodedFiles,
    }),
    signal,
  });

  return parseResponseOrThrow<FlowScenePack>(response);
}

/** Updates a saved Flow pack's manifest layers (e.g., scale, offsetX, offsetY, role, order) on disk without re-uploading images. */
export async function updateFlowPackLayers(
  packId: string,
  layers: FlowLayerAsset[],
  signal?: AbortSignal
): Promise<FlowScenePack> {
  const response = await fetch(`/api/flow-packs/${encodeURIComponent(packId)}/manifest`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ layers }),
    signal,
  });
  return parseResponseOrThrow<FlowScenePack>(response);
}

/** Removes a saved Flow scene pack from disk cleanly. */
export async function deleteFlowPack(
  packId: string,
  signal?: AbortSignal
): Promise<{ deleted: boolean; packId: string }> {
  const response = await fetch(`/api/flow-packs/${encodeURIComponent(packId)}`, {
    method: 'DELETE',
    signal,
  });
  return parseResponseOrThrow<{ deleted: boolean; packId: string }>(response);
}
