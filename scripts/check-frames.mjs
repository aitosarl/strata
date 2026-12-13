#!/usr/bin/env node
/**
 * Cross-platform Frame Integrity & Black-Frame Checker (`scripts/check-frames.mjs`).
 * Checks:
 *  (a) expected frame count vs actual PNG files on disk
 *  (b) 0-byte or truncated PNGs (verifies exact PNG 8-byte signature + IEND footer chunk)
 *  (c) near-black frames (YAVG < 8 via sharp pixel luma sampling)
 *  (d) sudden brightness jumps (|deltaYAVG| > 45) on non-cut frames
 * Exits non-zero and prints exact failing frame numbers on any failure.
 */
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PNG_IEND = Buffer.from([0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]);

function parseArgs(argv) {
  const args = { dir: '', expected: null, cutFrames: new Set(), blackThreshold: 8, jumpThreshold: 45 };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--expected' && argv[i + 1]) args.expected = Number(argv[++i]);
    else if (a === '--cuts' && argv[i + 1]) {
      for (const c of argv[++i].split(',')) args.cutFrames.add(Number(c.trim()));
    } else if (!a.startsWith('--') && !args.dir) args.dir = a;
  }
  return args;
}

function isValidPngBuffer(buf) {
  if (!buf || buf.length < 32) return false;
  if (!buf.subarray(0, 8).equals(PNG_SIG)) return false;
  return buf.subarray(buf.length - 8).equals(PNG_IEND);
}

async function computeMeanLuma(filePath) {
  const { data } = await sharp(filePath)
    .resize(64, 64, { fit: 'inside' })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  let sum = 0;
  const pxCount = data.length / 3;
  for (let i = 0; i < data.length; i += 3) {
    sum += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
  }
  return pxCount > 0 ? sum / pxCount : 0;
}

async function main() {
  const args = parseArgs(process.argv);
  if (!args.dir || !fs.existsSync(args.dir)) {
    console.error('Usage: node scripts/check-frames.mjs <frameDir> [--expected N] [--cuts 30,60]');
    process.exit(2);
  }

  const files = fs
    .readdirSync(args.dir)
    .filter((f) => f.toLowerCase().endsWith('.png'))
    .sort();

  const failures = [];
  if (args.expected !== null && files.length !== args.expected) {
    failures.push({ frame: -1, reason: `Expected ${args.expected} PNGs, found ${files.length}` });
  }

  let prevY = null;
  for (let i = 0; i < files.length; i++) {
    const fullPath = path.join(args.dir, files[i]);
    const stat = fs.statSync(fullPath);
    if (stat.size === 0) {
      failures.push({ frame: i, file: files[i], reason: '0-byte PNG file' });
      continue;
    }
    const buf = fs.readFileSync(fullPath);
    if (!isValidPngBuffer(buf)) {
      failures.push({ frame: i, file: files[i], reason: 'Truncated or corrupt PNG (invalid header or missing IEND)' });
      continue;
    }
    const yAvg = await computeMeanLuma(fullPath);
    if (yAvg < args.blackThreshold) {
      failures.push({ frame: i, file: files[i], reason: `Near-black frame (YAVG=${yAvg.toFixed(2)} < ${args.blackThreshold})` });
    }
    if (prevY !== null && !args.cutFrames.has(i)) {
      const delta = Math.abs(yAvg - prevY);
      if (delta > args.jumpThreshold) {
        failures.push({ frame: i, file: files[i], reason: `Sudden brightness jump (|deltaYAVG|=${delta.toFixed(2)} > ${args.jumpThreshold})` });
      }
    }
    prevY = yAvg;
  }

  if (failures.length > 0) {
    console.error(`[check-frames] FAIL (${failures.length} issue(s) in ${files.length} frames):`);
    for (const f of failures) {
      console.error(`  frame=${f.frame} ${f.file ?? ''} -> ${f.reason}`);
    }
    process.exit(1);
  }

  console.log(`[check-frames] PASS — ${files.length} valid PNG frames, 0 corrupt, 0 black frames, 0 flash jumps.`);
}

main().catch((err) => {
  console.error('[check-frames] ERROR:', err);
  process.exit(1);
});
