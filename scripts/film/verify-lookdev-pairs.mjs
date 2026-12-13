#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright-core';

const ROOT = process.cwd();
const SEG_PATH = path.join(ROOT, 'project/empire/segments/seg_00.json');
const OUT_DIR = path.join(ROOT, 'project/empire/renders/seg_00_master/lookdev_qa');
fs.mkdirSync(OUT_DIR, { recursive: true });

const seg = JSON.parse(fs.readFileSync(SEG_PATH, 'utf8'));
const shotsById = new Map(seg.shots.map((s) => [s.shotId, s]));

function findChromiumExecutable() {
  const candidates = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell',
    '/ms-playwright/chromium_headless_shell-1181/chrome-linux/headless_shell',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
  ].filter(Boolean);
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return undefined;
}

function makeSideBySide(leftPng, rightPng, outPng, leftLabel, rightLabel) {
  const filter = [
    `[0:v]scale=960:540,drawbox=x=0:y=0:w=960:h=44:color=black@0.78:t=fill,drawtext=text='${leftLabel}':x=20:y=12:fontsize=22:fontcolor=white[l]`,
    `[1:v]scale=960:540,drawbox=x=0:y=0:w=960:h=44:color=black@0.78:t=fill,drawtext=text='${rightLabel}':x=20:y=12:fontsize=22:fontcolor=#e6b450[r]`,
    `[l][r]hstack=inputs=2[out]`,
  ].join(';');
  execFileSync(
    'ffmpeg',
    ['-y', '-loglevel', 'error', '-i', leftPng, '-i', rightPng, '-filter_complex', filter, '-map', '[out]', '-frames:v', '1', outPng],
    { stdio: 'inherit' },
  );
}

async function main() {
  const executablePath = findChromiumExecutable();
  const browser = await chromium.launch({
    headless: true,
    executablePath,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-webgl',
      '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist',
      '--window-size=1920,1080',
    ],
  });

  const consoleErrors = [];
  try {
    const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    page.on('pageerror', (err) => consoleErrors.push(`pageerror: ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(`console.error: ${msg.text()}`);
    });

    const url = 'http://127.0.0.1:3000/film.html?width=1920&height=1080&seed=19690720&texRes=4096';
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForFunction(() => Boolean(window.__FILM__), { timeout: 20000 });

    const initStart = Date.now();
    const initRes = await page.evaluate(async () => {
      return await window.__FILM__.init({
        width: 1920,
        height: 1080,
        seed: 19690720,
        textureResolution: 4096,
        pixelRatio: 1,
      });
    });
    const initMs = Date.now() - initStart;
    console.log('[lookdev-qa] init:', JSON.stringify(initRes), `(${initMs}ms)`);

    const captureFrame = async (shotId, T, mode, fileName) => {
      const shot = shotsById.get(shotId);
      if (!shot) throw new Error(`Missing shot ${shotId}`);
      const t0 = Date.now();
      const report = await page.evaluate(
        async ({ tSec, shotSpec, debugMode }) => {
          window.__FILM__.setDebugMode(debugMode);
          return await window.__FILM__.renderAt(tSec, shotSpec);
        },
        { tSec: T, shotSpec: shot, debugMode: mode },
      );
      const outPath = path.join(OUT_DIR, fileName);
      await page.screenshot({ path: outPath, type: 'png', animations: 'disabled' });
      const elapsedMs = Date.now() - t0;
      const mem = await page.evaluate(() => window.__FILM__.getMemoryStats());
      console.log(
        `[lookdev-qa] ${fileName} (${shotId} @ ${T}s, mode=${mode}) ${elapsedMs}ms | geo=${mem.geometries} tex=${mem.textures} calls=${report.drawCalls}`,
      );
      return { shotId, T, mode, fileName, elapsedMs, memory: mem, drawCalls: report.drawCalls, triangles: report.triangles };
    };

    const frames = [];
    // Shot 0.1: Set A Desk (Albedo-Only vs Lit+Graded)
    frames.push(await captureFrame('0.1', 2.0, 'albedoOnly', 'shot_01_albedo.png'));
    frames.push(await captureFrame('0.1', 2.0, 'final', 'shot_01_lit.png'));
    makeSideBySide(
      path.join(OUT_DIR, 'shot_01_albedo.png'),
      path.join(OUT_DIR, 'shot_01_lit.png'),
      path.join(OUT_DIR, 'shot_01_albedo_vs_lit.png'),
      'SHOT 0.1 SET A DESK - ALBEDO ONLY (4K PBR)',
      'SHOT 0.1 SET A DESK - LIT + GRADED (3200K / 6500K)',
    );

    // Shot 0.2: Close-up desk lamp + clock + rotary phone
    frames.push(await captureFrame('0.2', 5.4, 'final', 'shot_02_lit.png'));

    // Shot 0.8: Baikonur perimeter fence + N1 floodlights
    frames.push(await captureFrame('0.8', 24.4, 'final', 'shot_08_lit.png'));

    // Shot 0.9: Set B Baikonur N1 Pad (Albedo-Only vs Lit+Graded)
    frames.push(await captureFrame('0.9', 28.4, 'albedoOnly', 'shot_09_albedo.png'));
    frames.push(await captureFrame('0.9', 28.4, 'final', 'shot_09_lit.png'));
    makeSideBySide(
      path.join(OUT_DIR, 'shot_09_albedo.png'),
      path.join(OUT_DIR, 'shot_09_lit.png'),
      path.join(OUT_DIR, 'shot_09_albedo_vs_lit.png'),
      'SHOT 0.9 SET B N1 PAD - ALBEDO ONLY (4K PBR)',
      'SHOT 0.9 SET B N1 PAD - LIT + GRADED (FLOODLIGHTS)',
    );

    // Memory flatness audit across repeated set switches: A -> B -> A -> B
    const memTrace = [];
    const switchSeq = [
      { shotId: '0.1', T: 1.5, label: 'set_a_pass_1' },
      { shotId: '0.9', T: 28.0, label: 'set_b_pass_1' },
      { shotId: '0.1', T: 2.2, label: 'set_a_pass_2' },
      { shotId: '0.9', T: 28.6, label: 'set_b_pass_2' },
    ];
    for (const step of switchSeq) {
      const shot = shotsById.get(step.shotId);
      await page.evaluate(
        async ({ tSec, shotSpec }) => {
          window.__FILM__.setDebugMode('final');
          await window.__FILM__.renderAt(tSec, shotSpec);
        },
        { tSec: step.T, shotSpec: shot },
      );
      const mem = await page.evaluate(() => window.__FILM__.getMemoryStats());
      memTrace.push({ label: step.label, set: shot.setId, ...mem });
    }

    const setADeltaGeo = memTrace[2].geometries - memTrace[0].geometries;
    const setADeltaTex = memTrace[2].textures - memTrace[0].textures;
    const setBDeltaGeo = memTrace[3].geometries - memTrace[1].geometries;
    const setBDeltaTex = memTrace[3].textures - memTrace[1].textures;
    const memoryFlat = setADeltaGeo === 0 && setADeltaTex === 0 && setBDeltaGeo === 0 && setBDeltaTex === 0;

    const summary = {
      timestamp: new Date().toISOString(),
      textureResolution: 4096,
      resolution: '1920x1080',
      initMs,
      frames,
      memoryTrace: memTrace,
      memoryDeltas: { setADeltaGeo, setADeltaTex, setBDeltaGeo, setBDeltaTex },
      memoryFlat,
      consoleErrors,
      outputs: {
        shot01Pair: 'project/empire/renders/seg_00_master/lookdev_qa/shot_01_albedo_vs_lit.png',
        shot09Pair: 'project/empire/renders/seg_00_master/lookdev_qa/shot_09_albedo_vs_lit.png',
      },
    };
    const reportPath = path.join(OUT_DIR, 'lookdev_verification.json');
    fs.writeFileSync(reportPath, JSON.stringify(summary, null, 2));
    console.log('[lookdev-qa] memoryFlat:', memoryFlat, 'deltas:', JSON.stringify(summary.memoryDeltas));
    console.log('[lookdev-qa] consoleErrors:', consoleErrors.length);
    if (consoleErrors.length > 0) {
      console.error(consoleErrors.join('\n'));
    }
    if (!memoryFlat) {
      process.exitCode = 1;
    }
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
