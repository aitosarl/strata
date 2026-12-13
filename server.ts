import crypto from 'crypto';
import express from 'express';
import fs from 'fs/promises';
import http from 'http';
import os from 'os';
import path from 'path';
import { execFile, spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const APP_ROOT = path.resolve(__dirname);
const FLOW_PACKS_DIR = path.resolve(APP_ROOT, '.cache', 'flow-packs');

const PORT = Number(process.env.PORT) || 3000;

type FlowLayerRole = 'background' | 'midground' | 'foreground' | 'hero_cutout';

interface FlowLayerAsset {
  id: string;
  role: FlowLayerRole;
  file: string;
  depthFile?: string;
  normalFile?: string;
  zDepth: number;
  parallaxFactor: number;
  scale?: number;
  offsetX?: number;
  offsetY?: number;
}

interface FlowScenePack {
  packId: string;
  name: string;
  aspectRatio: '9:16' | '16:9';
  createdAt: string;
  layers: FlowLayerAsset[];
}

const FLOW_ROLE_DEFAULTS: Record<FlowLayerRole, { zDepth: number; parallaxFactor: number }> = {
  background: { zDepth: -14, parallaxFactor: 0.08 },
  midground: { zDepth: -5, parallaxFactor: 0.45 },
  foreground: { zDepth: 1.5, parallaxFactor: 1.0 },
  hero_cutout: { zDepth: 0, parallaxFactor: 1.0 },
};

const VALID_FLOW_ROLES = new Set<string>(['background', 'midground', 'foreground', 'hero_cutout']);
const FLOW_PACK_ID_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const FLOW_ASSET_FILE_RE = /^[a-zA-Z0-9._-]+\.(png|svg)$/i;
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const MAX_FLOW_FILES_PER_PACK = 48;
const MAX_FLOW_SINGLE_FILE_BYTES = 35 * 1024 * 1024;

function isValidFlowFilename(filename: string): boolean {
  if (!filename || filename.length > 160) return false;
  if (filename.includes('..') || filename.includes('/') || filename.includes('\\')) return false;
  return FLOW_ASSET_FILE_RE.test(filename);
}

function resolveFlowPackDir(packId: string): string | null {
  if (!FLOW_PACK_ID_RE.test(packId)) return null;
  const dir = path.resolve(FLOW_PACKS_DIR, packId);
  if (!dir.startsWith(FLOW_PACKS_DIR + path.sep)) return null;
  return dir;
}

function resolveFlowAssetPath(packId: string, filename: string, allowManifest = false): string | null {
  if (!FLOW_PACK_ID_RE.test(packId)) return null;
  const okName = allowManifest && filename === 'manifest.json' ? true : isValidFlowFilename(filename);
  if (!okName) return null;
  const fullPath = path.resolve(FLOW_PACKS_DIR, packId, filename);
  if (!fullPath.startsWith(FLOW_PACKS_DIR + path.sep)) return null;
  return fullPath;
}

async function readConfinedFlowFile(filePath: string): Promise<Buffer | null> {
  try {
    await fs.mkdir(FLOW_PACKS_DIR, { recursive: true });
    const realRoot = await fs.realpath(FLOW_PACKS_DIR);
    const realFile = await fs.realpath(filePath);
    if (!realFile.startsWith(realRoot + path.sep)) return null;
    const st = await fs.stat(realFile);
    if (!st.isFile()) return null;
    return await fs.readFile(realFile);
  } catch {
    return null;
  }
}

async function writeAtomicFile(targetPath: string, data: Buffer | string): Promise<void> {
  const tmpPath = `${targetPath}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  await fs.writeFile(tmpPath, data);
  await fs.rename(tmpPath, targetPath);
}

function detectFlowBufferFormat(bytes: Buffer): string {
  if (bytes.byteLength >= 8 && bytes.subarray(0, 8).equals(PNG_MAGIC)) {
    return 'PNG';
  }
  if (
    bytes.byteLength >= 12 &&
    bytes.toString('ascii', 0, 4) === 'RIFF' &&
    bytes.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return 'WebP';
  }
  if (bytes.byteLength >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'JPEG';
  }
  if (bytes.byteLength >= 4 && bytes.toString('ascii', 0, 4) === 'GIF8') {
    return 'GIF';
  }
  if (bytes.byteLength >= 2 && bytes[0] === 0x42 && bytes[1] === 0x4d) {
    return 'BMP';
  }
  if (bytes.byteLength >= 12 && bytes.toString('ascii', 4, 8) === 'ftyp') {
    const brand = bytes.toString('ascii', 8, 12).trim();
    return brand ? `ISO BMFF (${brand})` : 'AVIF/HEIF';
  }
  const headText = bytes.subarray(0, Math.min(bytes.byteLength, 512)).toString('utf8');
  if (/<svg[\s>]/i.test(headText)) {
    return 'SVG';
  }
  const hexSig = bytes
    .subarray(0, Math.min(bytes.byteLength, 4))
    .toString('hex')
    .toUpperCase();
  return hexSig ? `unknown format (header 0x${hexSig})` : 'empty/unknown format';
}

function validateFlowFileContent(filename: string, bytes: Buffer): string | null {
  if (bytes.byteLength === 0) return `File "${filename}" is empty.`;
  if (bytes.byteLength > MAX_FLOW_SINGLE_FILE_BYTES) {
    return `File "${filename}" exceeds the 35 MB single-file limit.`;
  }
  const lower = filename.toLowerCase();
  const detected = detectFlowBufferFormat(bytes);

  if (lower.endsWith('.png')) {
    if (
      bytes.byteLength < 4 ||
      bytes[0] !== 0x89 ||
      bytes[1] !== 0x50 ||
      bytes[2] !== 0x4e ||
      bytes[3] !== 0x47
    ) {
      return `File "${filename}" is not a valid PNG image (detected ${detected}).`;
    }
    return null;
  }
  if (lower.endsWith('.svg')) {
    const text = bytes.toString('utf8');
    if (!/<svg[\s>]/i.test(text)) {
      return `File "${filename}" is not a valid SVG document (detected ${detected}).`;
    }
    if (/<script[\s>]/i.test(text) || /\son[a-z]+\s*=/i.test(text) || /javascript:/i.test(text)) {
      return `SVG file "${filename}" contains disallowed script content.`;
    }
    return null;
  }
  return `Unsupported file extension for "${filename}" (detected ${detected}). Only PNG and SVG are allowed.`;
}

function verifySameOriginRequest(req: express.Request, res: express.Response): boolean {
  const originHeader = req.headers.origin;
  const hostHeader = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0]
    .trim();
  if (originHeader && hostHeader) {
    try {
      const parsedOrigin = new URL(originHeader);
      if (parsedOrigin.host !== hostHeader) {
        res.status(403).json({
          error: 'Cross-origin request rejected.',
          code: 'FLOW_FORBIDDEN_ORIGIN',
        });
        return false;
      }
    } catch {
      res.status(400).json({ error: 'Malformed Origin header.', code: 'FLOW_INVALID_ORIGIN' });
      return false;
    }
  }
  return true;
}

function sanitizeFlowLayers(
  rawLayers: unknown,
  uploadedFileSet: Set<string>
): { layers: FlowLayerAsset[] } | { error: string } {
  if (!Array.isArray(rawLayers) || rawLayers.length === 0) {
    return { error: 'At least one layer definition is required.' };
  }
  if (rawLayers.length > MAX_FLOW_FILES_PER_PACK) {
    return { error: `Too many layers (max ${MAX_FLOW_FILES_PER_PACK}).` };
  }

  const layers: FlowLayerAsset[] = [];
  const usedIds = new Set<string>();

  for (let i = 0; i < rawLayers.length; i++) {
    const raw = rawLayers[i];
    if (!raw || typeof raw !== 'object') {
      return { error: `Layer ${i} is malformed.` };
    }
    const item = raw as Record<string, unknown>;
    const roleRaw = typeof item.role === 'string' ? item.role : '';
    if (!VALID_FLOW_ROLES.has(roleRaw)) {
      return { error: `Layer ${i} has invalid role "${roleRaw}".` };
    }
    const role = roleRaw as FlowLayerRole;
    const defaults = FLOW_ROLE_DEFAULTS[role];

    const file = typeof item.file === 'string' ? item.file.trim() : '';
    if (!isValidFlowFilename(file) || !uploadedFileSet.has(file)) {
      return { error: `Layer ${i} references missing or invalid file "${file}".` };
    }

    let depthFile: string | undefined;
    if (typeof item.depthFile === 'string' && item.depthFile.trim().length > 0) {
      const df = item.depthFile.trim();
      if (!isValidFlowFilename(df) || !uploadedFileSet.has(df)) {
        return { error: `Layer ${i} references missing or invalid depthFile "${df}".` };
      }
      depthFile = df;
    }

    let normalFile: string | undefined;
    if (typeof item.normalFile === 'string' && item.normalFile.trim().length > 0) {
      const nf = item.normalFile.trim();
      if (!isValidFlowFilename(nf) || !uploadedFileSet.has(nf)) {
        return { error: `Layer ${i} references missing or invalid normalFile "${nf}".` };
      }
      normalFile = nf;
    }

    const baseId =
      typeof item.id === 'string' && item.id.trim().length > 0
        ? item.id.trim().slice(0, 64)
        : `layer-${i}`;
    let id = baseId;
    let suffix = 1;
    while (usedIds.has(id)) {
      id = `${baseId}-${suffix++}`;
    }
    usedIds.add(id);

    const zDepth =
      typeof item.zDepth === 'number' && Number.isFinite(item.zDepth)
        ? Math.max(-50, Math.min(50, item.zDepth))
        : defaults.zDepth;

    const parallaxFactor =
      typeof item.parallaxFactor === 'number' && Number.isFinite(item.parallaxFactor)
        ? Math.max(0, Math.min(3, item.parallaxFactor))
        : defaults.parallaxFactor;

    const scale =
      typeof item.scale === 'number' && Number.isFinite(item.scale)
        ? Math.max(0.2, Math.min(2.5, item.scale))
        : 1.0;

    const offsetX =
      typeof item.offsetX === 'number' && Number.isFinite(item.offsetX)
        ? Math.max(-1, Math.min(1, item.offsetX))
        : 0;

    const offsetY =
      typeof item.offsetY === 'number' && Number.isFinite(item.offsetY)
        ? Math.max(-1, Math.min(1, item.offsetY))
        : 0;

    const layer: FlowLayerAsset = {
      id,
      role,
      file,
      zDepth,
      parallaxFactor,
      scale,
      offsetX,
      offsetY,
    };
    if (depthFile) layer.depthFile = depthFile;
    if (normalFile) layer.normalFile = normalFile;
    layers.push(layer);
  }

  return { layers };
}

const ZIP_STREAM_SCRIPT = `
import os, sys, zipfile

root = os.path.realpath(sys.argv[1])
include_renders = sys.argv[2] == '1'

SKIP_DIRS = {
    'node_modules', 'dist', '.git', '.aistudio', '__pycache__', '.cache'
}
SKIP_PREFIXES = (
    'project/empire/renders/',
    'project/empire/renders',
)
if not include_renders:
    SKIP_PREFIXES = SKIP_PREFIXES + (
        'project/empire/final/',
        'project/empire/final',
    )

def should_skip_file(rel_posix, filename):
    if filename == '.env' or (filename.startswith('.env.') and filename != '.env.example'):
        return True
    if filename.endswith('.log'):
        return True
    for pref in SKIP_PREFIXES:
        if rel_posix == pref or rel_posix.startswith(pref.rstrip('/') + '/'):
            return True
    return False

with zipfile.ZipFile(sys.stdout.buffer, mode='w', compression=zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
    for dirpath, dirnames, filenames in os.walk(root, followlinks=False):
        rel_dir = os.path.relpath(dirpath, root)
        rel_dir_posix = '' if rel_dir == '.' else rel_dir.replace(os.sep, '/')
        pruned = []
        for d in sorted(dirnames):
            full_d = os.path.join(dirpath, d)
            if os.path.islink(full_d):
                continue
            if d in SKIP_DIRS:
                continue
            child_rel = d if not rel_dir_posix else f'{rel_dir_posix}/{d}'
            if any(child_rel == p.rstrip('/') or child_rel.startswith(p.rstrip('/') + '/') for p in SKIP_PREFIXES):
                continue
            pruned.append(d)
        dirnames[:] = pruned

        for fn in sorted(filenames):
            full_path = os.path.join(dirpath, fn)
            if os.path.islink(full_path):
                continue
            real_path = os.path.realpath(full_path)
            if not real_path.startswith(root + os.sep):
                continue
            rel_posix = fn if not rel_dir_posix else f'{rel_dir_posix}/{fn}'
            if should_skip_file(rel_posix, fn):
                continue
            try:
                zf.write(real_path, arcname=rel_posix)
            except OSError:
                continue
`;

async function verifyGoogleDriveBearer(authHeader: string | undefined): Promise<boolean> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return false;
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token || token.length < 20 || token.length > 4096) return false;
  try {
    const res = await fetch(
      'https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)',
      {
        headers: { Authorization: `Bearer ${token}` },
      }
    );
    return res.ok;
  } catch {
    return false;
  }
}

async function startServer() {
  const app = express();
  const defaultJsonParser = express.json({ limit: '1mb' });
  app.use((req, res, next) => {
    if (req.method === 'POST' && /^\/api\/flow-packs\/[^/]+\/upload$/.test(req.path)) {
      next();
      return;
    }
    defaultJsonParser(req, res, next);
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      engine: 'encre-2d-comic-engine',
      offlineCapable: true,
      generativeAiApis: false,
    });
  });

  // Offline Google Flow Scene Pack Asset Store (`.cache/flow-packs/<packId>/`)
  app.get('/api/flow-packs', async (_req, res) => {
    try {
      await fs.mkdir(FLOW_PACKS_DIR, { recursive: true });
      const entries = await fs.readdir(FLOW_PACKS_DIR, { withFileTypes: true });
      const packs: FlowScenePack[] = [];

      for (const entry of entries) {
        if (!entry.isDirectory() || !FLOW_PACK_ID_RE.test(entry.name)) continue;
        const manifestPath = resolveFlowAssetPath(entry.name, 'manifest.json', true);
        if (!manifestPath) continue;
        const buf = await readConfinedFlowFile(manifestPath);
        if (!buf) continue;
        try {
          const parsed = JSON.parse(buf.toString('utf8')) as FlowScenePack;
          if (
            parsed &&
            typeof parsed.packId === 'string' &&
            typeof parsed.name === 'string' &&
            (parsed.aspectRatio === '9:16' || parsed.aspectRatio === '16:9') &&
            Array.isArray(parsed.layers)
          ) {
            packs.push(parsed);
          }
        } catch {
          // Skip malformed manifest entries cleanly
        }
      }

      packs.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
      res.json({ packs });
    } catch (err) {
      console.error('[FlowPacks] List error:', err instanceof Error ? err.message : err);
      res.status(500).json({ error: 'Failed to list Flow scene packs.' });
    }
  });

  app.post(
    '/api/flow-packs/:packId/upload',
    express.json({ limit: '150mb' }),
    async (req, res) => {
      if (!verifySameOriginRequest(req, res)) return;

      const packId = String(req.params.packId || '').trim().toLowerCase();
      const packDir = resolveFlowPackDir(packId);
      if (!packDir) {
        res.status(400).json({
          error: 'Invalid packId. Use lowercase letters, numbers, hyphens, or underscores (1–64 chars).',
        });
        return;
      }

      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
        string,
        unknown
      >;
      const name = typeof body.name === 'string' ? body.name.trim().slice(0, 120) : '';
      if (!name) {
        res.status(400).json({ error: 'Pack name is required.' });
        return;
      }

      const aspectRatio = body.aspectRatio === '16:9' ? '16:9' : body.aspectRatio === '9:16' ? '9:16' : null;
      if (!aspectRatio) {
        res.status(400).json({ error: 'aspectRatio must be "9:16" or "16:9".' });
        return;
      }

      const rawFiles = body.files;
      if (!Array.isArray(rawFiles) || rawFiles.length === 0) {
        res.status(400).json({ error: 'At least one PNG or SVG file is required.' });
        return;
      }
      if (rawFiles.length > MAX_FLOW_FILES_PER_PACK) {
        res.status(400).json({ error: `Too many files (max ${MAX_FLOW_FILES_PER_PACK}).` });
        return;
      }

      const decodedFiles: Array<{ filename: string; bytes: Buffer }> = [];
      const uploadedFileSet = new Set<string>();

      for (let i = 0; i < rawFiles.length; i++) {
        const entry = rawFiles[i];
        if (!entry || typeof entry !== 'object') {
          res.status(400).json({ error: `Uploaded file entry ${i} is malformed.` });
          return;
        }
        const rec = entry as Record<string, unknown>;
        const filename = typeof rec.filename === 'string' ? rec.filename.trim() : '';
        const dataBase64 = typeof rec.dataBase64 === 'string' ? rec.dataBase64 : '';

        if (!isValidFlowFilename(filename)) {
          res.status(400).json({
            error: `Invalid filename "${filename}". Use safe characters ending in .png or .svg.`,
          });
          return;
        }
        if (uploadedFileSet.has(filename)) {
          res.status(400).json({ error: `Duplicate filename "${filename}" in pack upload.` });
          return;
        }
        if (!dataBase64) {
          res.status(400).json({ error: `Missing base64 file data for "${filename}".` });
          return;
        }

        const bytes = Buffer.from(dataBase64, 'base64');
        const contentErr = validateFlowFileContent(filename, bytes);
        if (contentErr) {
          res.status(400).json({ error: contentErr });
          return;
        }

        uploadedFileSet.add(filename);
        decodedFiles.push({ filename, bytes });
      }

      const sanitized = sanitizeFlowLayers(body.layers, uploadedFileSet);
      if ('error' in sanitized) {
        res.status(400).json({ error: sanitized.error });
        return;
      }

      const manifest: FlowScenePack = {
        packId,
        name,
        aspectRatio,
        createdAt: new Date().toISOString(),
        layers: sanitized.layers,
      };

      try {
        await fs.mkdir(FLOW_PACKS_DIR, { recursive: true });
        // Replace existing pack folder cleanly so stale files are removed
        await fs.rm(packDir, { recursive: true, force: true });
        await fs.mkdir(packDir, { recursive: true });

        for (const item of decodedFiles) {
          const destPath = resolveFlowAssetPath(packId, item.filename, false);
          if (!destPath) throw new Error('Invalid destination asset path.');
          await writeAtomicFile(destPath, item.bytes);
        }

        const manifestPath = resolveFlowAssetPath(packId, 'manifest.json', true);
        if (!manifestPath) throw new Error('Invalid manifest destination path.');
        await writeAtomicFile(manifestPath, JSON.stringify(manifest, null, 2));

        res.status(201).json(manifest);
      } catch (err) {
        console.error('[FlowPacks] Upload error:', err instanceof Error ? err.message : err);
        res.status(500).json({ error: 'Failed to save Flow scene pack to disk.' });
      }
    }
  );

  app.patch('/api/flow-packs/:packId/manifest', express.json({ limit: '2mb' }), async (req, res) => {
    if (!verifySameOriginRequest(req, res)) return;

    const packId = String(req.params.packId || '').trim().toLowerCase();
    const packDir = resolveFlowPackDir(packId);
    const manifestPath = resolveFlowAssetPath(packId, 'manifest.json', true);
    if (!packDir || !manifestPath) {
      res.status(400).json({ error: 'Invalid packId.' });
      return;
    }

    const existingBuf = await readConfinedFlowFile(manifestPath);
    if (!existingBuf) {
      res.status(404).json({ error: 'Flow scene pack not found.' });
      return;
    }

    try {
      const existing = JSON.parse(existingBuf.toString('utf8')) as FlowScenePack;
      const diskFiles = await fs.readdir(packDir);
      const fileSet = new Set(diskFiles.filter((f) => isValidFlowFilename(f)));

      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
        string,
        unknown
      >;
      const sanitized = sanitizeFlowLayers(body.layers, fileSet);
      if ('error' in sanitized) {
        res.status(400).json({ error: sanitized.error });
        return;
      }

      const updated: FlowScenePack = {
        ...existing,
        layers: sanitized.layers,
      };
      await writeAtomicFile(manifestPath, JSON.stringify(updated, null, 2));
      res.json(updated);
    } catch (err) {
      console.error('[FlowPacks] Manifest update error:', err instanceof Error ? err.message : err);
      res.status(500).json({ error: 'Failed to update Flow scene pack manifest.' });
    }
  });

  app.get('/api/flow-packs/:packId/:filename', async (req, res) => {
    const packId = String(req.params.packId || '').trim().toLowerCase();
    const filename = String(req.params.filename || '').trim();
    const filePath = resolveFlowAssetPath(packId, filename, false);
    if (!filePath) {
      res.status(400).json({ error: 'Invalid packId or asset filename.' });
      return;
    }

    const bytes = await readConfinedFlowFile(filePath);
    if (!bytes) {
      res.status(404).json({ error: 'Flow asset not found.' });
      return;
    }

    const isSvg = filename.toLowerCase().endsWith('.svg');
    res.setHeader('Content-Type', isSvg ? 'image/svg+xml' : 'image/png');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (isSvg) {
      res.setHeader(
        'Content-Security-Policy',
        "sandbox; default-src 'none'; style-src 'unsafe-inline'"
      );
    }
    res.send(bytes);
  });

  app.delete('/api/flow-packs/:packId', async (req, res) => {
    if (!verifySameOriginRequest(req, res)) return;

    const packId = String(req.params.packId || '').trim().toLowerCase();
    const packDir = resolveFlowPackDir(packId);
    if (!packDir) {
      res.status(400).json({ error: 'Invalid packId.' });
      return;
    }

    try {
      await fs.mkdir(FLOW_PACKS_DIR, { recursive: true });
      const realRoot = await fs.realpath(FLOW_PACKS_DIR);
      let realDir: string;
      try {
        realDir = await fs.realpath(packDir);
      } catch {
        res.status(404).json({ error: 'Flow scene pack not found.' });
        return;
      }
      if (!realDir.startsWith(realRoot + path.sep)) {
        res.status(400).json({ error: 'Invalid pack path.' });
        return;
      }
      await fs.rm(realDir, { recursive: true, force: true });
      res.json({ deleted: true, packId });
    } catch (err) {
      console.error('[FlowPacks] Delete error:', err instanceof Error ? err.message : err);
      res.status(500).json({ error: 'Failed to delete Flow scene pack.' });
    }
  });

  app.get('/api/export/app-zip', async (req, res) => {
    const authorized = await verifyGoogleDriveBearer(req.headers.authorization);
    if (!authorized) {
      res.status(401).json({ error: 'Sign in with Google Drive before exporting the app ZIP.' });
      return;
    }

    const includeRenders = req.query.includeRenders === '1';
    const stamp = new Date().toISOString().slice(0, 10);
    const filename = includeRenders
      ? `encre-3d-studio-full-${stamp}.zip`
      : `encre-3d-studio-app-${stamp}.zip`;

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Cache-Control', 'no-store');

    const child = spawn(
      'python3',
      ['-c', ZIP_STREAM_SCRIPT, APP_ROOT, includeRenders ? '1' : '0'],
      {
        cwd: APP_ROOT,
        shell: false,
        stdio: ['ignore', 'pipe', 'pipe'],
      }
    );

    let stderrBuf = '';
    child.stderr.on('data', (chunk: Buffer) => {
      if (stderrBuf.length < 2048) stderrBuf += chunk.toString('utf8');
    });

    req.on('close', () => {
      if (!child.killed) child.kill('SIGTERM');
    });

    child.stdout.pipe(res);

    child.on('error', (err) => {
      console.error('App ZIP export error:', err.message);
      if (!res.headersSent) {
        res.status(500).json({ error: 'Failed to create app archive.' });
      } else {
        res.end();
      }
    });

    child.on('close', (code) => {
      if (code !== 0 && stderrBuf) {
        console.error('App ZIP python exited with code', code, stderrBuf);
      }
    });
  });

  // Deterministic Moroccan Kitchen Stop-Mo Audio + Video FFmpeg Mux Endpoint
  app.post(
    '/api/moroccan-kitchen/mux-ffmpeg',
    express.raw({ type: 'application/octet-stream', limit: '85mb' }),
    async (req, res) => {
      if (req.headers['x-requested-with'] !== 'moroccan-kitchen-stopmo') {
        res.status(403).json({ error: 'Invalid request origin header.' });
        return;
      }

      const originHeader = req.headers.origin;
      const hostHeader = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
      if (originHeader && hostHeader) {
        try {
          const parsedOrigin = new URL(originHeader);
          if (parsedOrigin.host !== hostHeader) {
            res.status(403).json({ error: 'Cross-origin mux request rejected.' });
            return;
          }
        } catch {
          res.status(400).json({ error: 'Malformed Origin header.' });
          return;
        }
      }

      const body = req.body;
      if (!Buffer.isBuffer(body) || body.byteLength < 64) {
        res.status(400).json({ error: 'Missing binary video + WAV payload.' });
        return;
      }

      const videoLen = body.readUInt32LE(0);
      const wavOffset = 4 + videoLen;
      const wavLen = body.byteLength - wavOffset;

      if (
        videoLen < 64 ||
        videoLen > 65 * 1024 * 1024 ||
        wavLen < 44 ||
        wavLen > 25 * 1024 * 1024
      ) {
        res.status(400).json({ error: 'Invalid video or WAV payload length.' });
        return;
      }

      const videoBuf = body.subarray(4, wavOffset);
      const wavBuf = body.subarray(wavOffset);

      // Verify RIFF / WAVE magic bytes before passing to FFmpeg
      if (
        wavBuf.toString('ascii', 0, 4) !== 'RIFF' ||
        wavBuf.toString('ascii', 8, 12) !== 'WAVE'
      ) {
        res.status(400).json({ error: 'Invalid WAV audio header.' });
        return;
      }

      const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'moroccan-mux-'));
      const videoPath = path.resolve(tmpDir, 'video.mp4');
      const wavPath = path.resolve(tmpDir, 'audio.wav');
      const outPath = path.resolve(tmpDir, 'muxed.mp4');

      try {
        if (
          !videoPath.startsWith(tmpDir + path.sep) ||
          !wavPath.startsWith(tmpDir + path.sep) ||
          !outPath.startsWith(tmpDir + path.sep)
        ) {
          throw new Error('Temp path confinement violation');
        }

        await fs.writeFile(videoPath, videoBuf);
        await fs.writeFile(wavPath, wavBuf);

        const copyArgs = [
          '-y',
          '-i',
          videoPath,
          '-i',
          wavPath,
          '-map',
          '0:v:0',
          '-map',
          '1:a:0',
          '-c:v',
          'copy',
          '-c:a',
          'aac',
          '-b:a',
          '192k',
          '-ar',
          '48000',
          '-shortest',
          '-movflags',
          '+faststart',
          outPath,
        ];

        try {
          await execFileAsync('ffmpeg', copyArgs, {
            shell: false,
            timeout: 120000,
            maxBuffer: 8 * 1024 * 1024,
          });
        } catch {
          const transcodeArgs = [
            '-y',
            '-i',
            videoPath,
            '-i',
            wavPath,
            '-map',
            '0:v:0',
            '-map',
            '1:a:0',
            '-c:v',
            'libx264',
            '-pix_fmt',
            'yuv420p',
            '-crf',
            '18',
            '-r',
            '30',
            '-c:a',
            'aac',
            '-b:a',
            '192k',
            '-ar',
            '48000',
            '-shortest',
            '-movflags',
            '+faststart',
            outPath,
          ];
          await execFileAsync('ffmpeg', transcodeArgs, {
            shell: false,
            timeout: 180000,
            maxBuffer: 8 * 1024 * 1024,
          });
        }

        const muxedBytes = await fs.readFile(outPath);
        res.setHeader('Content-Type', 'video/mp4');
        res.setHeader(
          'Content-Disposition',
          'attachment; filename="moroccan_kitchen_stopmo_45s_av.mp4"'
        );
        res.setHeader('Cache-Control', 'no-store');
        res.send(muxedBytes);
      } catch (err) {
        console.error('Moroccan Kitchen FFmpeg mux error:', err instanceof Error ? err.message : err);
        if (!res.headersSent) {
          res.status(500).json({ error: 'FFmpeg muxing failed on server.' });
        }
      } finally {
        await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
      }
    }
  );

  // Serve binary volumetric & static assets directly so Vite's disabled file watcher never misses newly generated files
  app.use('/assets', express.static(path.join(APP_ROOT, 'public', 'assets')));

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.use(
    (
      err: { type?: string; status?: number; message?: string },
      _req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (err?.type === 'entity.too.large' || err?.status === 413) {
        if (!res.headersSent) {
          res.status(413).json({
            error: 'Upload payload exceeds the 150 MB pack limit. Try uploading fewer or smaller PNGs.',
          });
        }
        return;
      }
      next(err);
    }
  );

  const server = http.createServer(app);
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Encre 2D Comic Engine server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
