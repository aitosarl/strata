#!/usr/bin/env node
import fs from 'fs';
import path from 'path';
import { chromium } from 'playwright-core';

const BASE_URL = process.env.BASE_URL ?? 'http://127.0.0.1:3000';
const WIDTH = Number(process.env.HERO_WIDTH ?? 720);
const HEIGHT = Number(process.env.HERO_HEIGHT ?? 1280);
const LID_POSE = process.env.LID_POSE ?? 'offset';
const OUT_DIR = path.resolve(process.cwd(), 'test_outputs');
const OUT_PATH = path.join(OUT_DIR, `moroccan_kitchen_stopmo_hero_${LID_POSE}.png`);

const CHROME_PATH = '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell';

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const browser = await chromium.launch({
    executablePath: fs.existsSync(CHROME_PATH) ? CHROME_PATH : undefined,
    headless: true,
    args: [
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist',
      '--no-sandbox',
    ],
  });

  const consoleErrors = [];
  const pageErrors = [];

  try {
    const context = await browser.newContext({
      viewport: { width: WIDTH, height: HEIGHT },
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();

    page.on('console', (msg) => {
      if (msg.type() === 'error' || msg.type() === 'warning') {
        consoleErrors.push(`[${msg.type()}] ${msg.text()}`);
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(String(err));
    });

    const url = `${BASE_URL}/moroccan-kitchen-hero.html?width=${WIDTH}&height=${HEIGHT}&lid=${LID_POSE}`;
    await page.goto(url, { waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForFunction(
      () => document.documentElement.dataset.moroccanHeroReady === 'true',
      { timeout: 20000 }
    );

    const report = await page.evaluate(() => window.__MOROCCAN_HERO_REPORT__);
    const canvas = page.locator('canvas').first();
    await canvas.screenshot({ path: OUT_PATH });

    console.log('RENDER_OK', OUT_PATH);
    console.log('METRICS', JSON.stringify(report, null, 2));
    if (consoleErrors.length > 0) {
      console.log('CONSOLE_MESSAGES', JSON.stringify(consoleErrors, null, 2));
    }
    if (pageErrors.length > 0) {
      console.error('PAGE_ERRORS', JSON.stringify(pageErrors, null, 2));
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
