#!/usr/bin/env node
/**
 * Banned Nondeterministic API Linter (`scripts/check-determinism.mjs`).
 * Fails with non-zero exit code if Math.random(), Date.now(), performance.now(), or new Date()
 * appear inside deterministic rendering, compiler, animation, or QA modules.
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const TARGET_DIRS = [
  'src/ink_engine',
  'src/compiler',
  'src/animation',
  'src/scene3d',
  'src/styles',
  'src/camera',
  'src/engine',
];

const BANNED_PATTERNS = [
  { name: 'Math.random', regex: /\bMath\.random\s*\(/ },
  { name: 'Date.now', regex: /\bDate\.now\s*\(/ },
  { name: 'performance.now', regex: /\bperformance\.now\s*\(/ },
  { name: 'new Date()', regex: /\bnew\s+Date\s*\(\s*\)/ },
];

// Explicit allowlist for wall-clock telemetry / browser preview / legacy timestamps only
const ALLOWED_FILES = new Set([
  path.normalize('src/engine/logicChecker.ts'), // legacy report timestamp fallback (deterministic mode supported)
  path.normalize('src/scene3d/videoExport3d.ts'), // WebCodecs export progress/UI timer only
]);

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(ts|tsx|js|mjs)$/.test(entry.name)) out.push(full);
  }
  return out;
}

const violations = [];

for (const relDir of TARGET_DIRS) {
  const files = walk(path.join(ROOT, relDir));
  for (const absFile of files) {
    const relFile = path.normalize(path.relative(ROOT, absFile));
    if (ALLOWED_FILES.has(relFile)) continue;
    const lines = fs.readFileSync(absFile, 'utf8').split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const trimmed = line.trim();
      if (trimmed.startsWith('//') || trimmed.startsWith('*')) continue;
      for (const pat of BANNED_PATTERNS) {
        if (pat.regex.test(line)) {
          violations.push({ file: relFile, line: i + 1, api: pat.name, code: trimmed });
        }
      }
    }
  }
}

// Ban direct `new THREE.*Material(` inside character builder files — ALL character materials MUST come from styleMaterial()
const CHARACTER_BUILDER_FILES = [
  path.normalize('src/scene3d/characterBuilder.ts'),
  path.normalize('src/scene3d/characterStyleSystem.ts'),
];
const DIRECT_MAT_REGEX = /\bnew\s+THREE\.\w*Material\s*\(/;

for (const relFile of CHARACTER_BUILDER_FILES) {
  const absFile = path.join(ROOT, relFile);
  if (!fs.existsSync(absFile)) continue;
  const lines = fs.readFileSync(absFile, 'utf8').split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (trimmed.startsWith('//') || trimmed.startsWith('*')) continue;
    if (DIRECT_MAT_REGEX.test(lines[i])) {
      violations.push({
        file: relFile,
        line: i + 1,
        api: 'Direct THREE.*Material in character builder (use styleMaterial)',
        code: trimmed,
      });
    }
  }
}

if (violations.length > 0) {
  console.error(`[check-determinism] FAIL — ${violations.length} banned API/material violation(s) found:`);
  for (const v of violations) {
    console.error(`  ${v.file}:${v.line} [${v.api}] ${v.code}`);
  }
  process.exit(1);
}

console.log(`[check-determinism] PASS — 0 banned nondeterministic APIs across ${TARGET_DIRS.length} core engine directories & 0 direct THREE.*Material calls in character builders.`);
