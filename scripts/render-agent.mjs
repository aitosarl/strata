#!/usr/bin/env node
/**
 * Strata 3D — 1-Command Headless Render Agent CLI (Playwright + WebCodecs + FFmpeg)
 *
 * Usage:
 *   node scripts/render-agent.mjs --script "Your voiceover script..." --out output.mp4
 *   node scripts/render-agent.mjs --script-file script.txt --aspect 9:16 --fps 30 --voice Kore --captions kinetic --out reel.mp4
 *
 * Prerequisites on local PC:
 *   npm i -D playwright && npx playwright install chromium
 *   (Optional) ffmpeg on PATH for .webm -> .mp4 transcode, faststart remux, or external --bgm-file mixing
 *   (Optional) ENABLE_LOCAL_REMBG=true and ENABLE_ARKIVISM_PLAYWRIGHT=true in .env
 */

import { execFile, spawn } from 'child_process';
import crypto from 'crypto';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');

function printHelp() {
  console.log(`Strata 3D Headless Render Agent CLI

Options:
  --script <text>         Voiceover script text to direct and render
  --script-file <path>    Path to a UTF-8 text file containing the script
  --pacing <mode>         snappy | editorial | contemplative (default: editorial)
  --aspect <ratio>        16:9 | 9:16 | 1:1 (default: 16:9)
  --fps <number>          12..60 (default: 30)
  --voice <name>          Kore | Zephyr | Puck | Charon | Fenrir (default: Kore)
  --captions <style>      editorial | kinetic | off (default: editorial)
  --no-audio              Render silent video without TTS/SFX/BGM
  --no-voiceover          Disable Gemini TTS voiceover (keep SFX + BGM)
  --no-sfx                Disable beat contact SFX
  --no-bgm                Disable ducked editorial BGM
  --no-scout              Skip automatic Archive Scout museum asset discovery
  --bgm-file <path>       Optional local audio file to mix under narration via FFmpeg
  --ffmpeg-remux          Force FFmpeg faststart H.264/AAC remux on final output
  --url <origin>          Existing Strata 3D server URL (default: http://127.0.0.1:3000)
  --out <path>            Output video file path (default: ./strata-render.mp4)
  --moroccan-kitchen      Render moroccan-kitchen-stopmo 45s 30fps frames + 48kHz Foley WAV muxed via FFmpeg
  --width <px>            Width for --moroccan-kitchen (default: 720)
  --height <px>           Height for --moroccan-kitchen (default: 1280)
  --duration <sec>        Duration in seconds for --moroccan-kitchen (default: 45)
  --wav-out <path>        Optional path to also save the rendered 48kHz procedural WAV
  --help                  Show this help text
`);
}

function parseArgs(argv) {
  const opts = {
    script: '',
    scriptFile: '',
    pacing: 'editorial',
    aspect: '16:9',
    fps: 30,
    voice: 'Kore',
    captions: 'editorial',
    includeAudio: true,
    includeVoiceover: true,
    includeSfx: true,
    includeBgm: true,
    autoScoutAssets: true,
    bgmFile: '',
    ffmpegRemux: false,
    url: 'http://127.0.0.1:3000',
    out: path.resolve(process.cwd(), 'strata-render.mp4'),
    moroccanKitchen: false,
    width: 720,
    height: 1280,
    duration: 45,
    wavOut: '',
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) throw new Error(`Missing value for ${arg}`);
      return argv[++i];
    };
    switch (arg) {
      case '--help':
      case '-h':
        opts.help = true;
        break;
      case '--script':
        opts.script = next();
        break;
      case '--script-file':
        opts.scriptFile = next();
        break;
      case '--pacing':
        opts.pacing = next();
        break;
      case '--aspect':
      case '--aspect-ratio':
        opts.aspect = next();
        break;
      case '--fps':
        opts.fps = Math.max(12, Math.min(60, Math.round(Number(next()) || 30)));
        break;
      case '--voice':
        opts.voice = next();
        break;
      case '--captions':
        opts.captions = next();
        break;
      case '--no-captions':
        opts.captions = 'off';
        break;
      case '--no-audio':
        opts.includeAudio = false;
        break;
      case '--no-voiceover':
        opts.includeVoiceover = false;
        break;
      case '--no-sfx':
        opts.includeSfx = false;
        break;
      case '--no-bgm':
        opts.includeBgm = false;
        break;
      case '--no-scout':
        opts.autoScoutAssets = false;
        break;
      case '--bgm-file':
        opts.bgmFile = next();
        break;
      case '--ffmpeg-remux':
        opts.ffmpegRemux = true;
        break;
      case '--url':
        opts.url = next().replace(/\/+$/, '');
        break;
      case '--out':
      case '-o':
        opts.out = path.resolve(process.cwd(), next());
        break;
      case '--moroccan-kitchen':
        opts.moroccanKitchen = true;
        break;
      case '--width':
        opts.width = Math.max(180, Math.round(Number(next()) || 720));
        break;
      case '--height':
        opts.height = Math.max(320, Math.round(Number(next()) || 1280));
        break;
      case '--duration':
        opts.duration = Math.max(0.5, Math.min(45, Number(next()) || 45));
        break;
      case '--wav-out':
        opts.wavOut = path.resolve(process.cwd(), next());
        break;
      default:
        if (!arg.startsWith('-') && !opts.script) {
          opts.script = arg;
        }
        break;
    }
  }
  return opts;
}

async function isServerHealthy(baseUrl) {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2000);
    try {
      const res = await fetch(`${baseUrl}/api/health`, { signal: controller.signal });
      return res.ok;
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return false;
  }
}

async function ensureLocalServer(baseUrl) {
  if (await isServerHealthy(baseUrl)) {
    return { child: null };
  }

  const parsed = new URL(baseUrl);
  const isLocalHost = parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost';
  if (!isLocalHost) {
    throw new Error(`Remote Strata 3D server at ${baseUrl} is not reachable.`);
  }

  const port = parsed.port || '3000';
  const npxBin = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  const child = spawn(npxBin, ['tsx', 'server.ts'], {
    cwd: PROJECT_ROOT,
    env: { ...process.env, PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: false,
  });

  const deadline = Date.now() + 25000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Strata 3D dev server exited early with code ${child.exitCode}.`);
    }
    if (await isServerHealthy(baseUrl)) {
      return { child };
    }
    await new Promise((r) => setTimeout(r, 400));
  }

  child.kill('SIGTERM');
  throw new Error(`Timed out waiting for Strata 3D server on ${baseUrl}.`);
}

async function hasFfmpeg() {
  try {
    await execFileAsync('ffmpeg', ['-version'], { shell: false, timeout: 4000 });
    return true;
  } catch {
    return false;
  }
}

async function runFfmpegFinalize(rawPath, finalPath, options) {
  const args = ['-y', '-i', rawPath];

  if (options.bgmFile) {
    const resolvedBgm = path.resolve(process.cwd(), options.bgmFile);
    await fs.access(resolvedBgm);
    args.push('-stream_loop', '-1', '-i', resolvedBgm);
    if (options.hasAudio) {
      args.push(
        '-filter_complex',
        '[1:a]volume=0.18[bgm];[0:a][bgm]amix=inputs=2:duration=first:dropout_transition=2[aout]',
        '-map',
        '0:v:0',
        '-map',
        '[aout]'
      );
    } else {
      args.push('-map', '0:v:0', '-map', '1:a:0', '-shortest');
    }
    args.push(
      '-c:v',
      options.needsVideoTranscode ? 'libx264' : 'copy',
      ...(options.needsVideoTranscode ? ['-pix_fmt', 'yuv420p', '-crf', '18'] : []),
      '-c:a',
      'aac',
      '-b:a',
      '160k',
      '-movflags',
      '+faststart',
      finalPath
    );
  } else if (options.needsVideoTranscode) {
    args.push(
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-crf',
      '18',
      '-c:a',
      'aac',
      '-b:a',
      '160k',
      '-movflags',
      '+faststart',
      finalPath
    );
  } else {
    args.push('-c', 'copy', '-movflags', '+faststart', finalPath);
  }

  await execFileAsync('ffmpeg', args, {
    shell: false,
    timeout: 180000,
    maxBuffer: 16 * 1024 * 1024,
  });
}

async function loadPlaywright() {
  for (const modName of ['playwright-core', 'playwright']) {
    try {
      return await import(modName);
    } catch {
      // Try next package name
    }
  }
  throw new Error(
    'Playwright is not installed. Run `npm i -D playwright && npx playwright install chromium` first.'
  );
}

async function renderMoroccanKitchenAv(opts) {
  if (!(await hasFfmpeg())) {
    throw new Error('FFmpeg is required on PATH to mux 30fps frames with the 48kHz procedural WAV.');
  }

  const parsedUrl = new URL(opts.url);
  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    throw new Error('Only http:// or https:// server URLs are supported.');
  }

  const playwright = await loadPlaywright();
  const { child } = await ensureLocalServer(opts.url);
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'moroccan-av-'));
  const tmpWavPath = path.join(tmpDir, 'moroccan_foley_48khz.wav');
  let browser = null;

  const width = opts.width % 2 === 0 ? opts.width : opts.width - 1;
  const height = opts.height % 2 === 0 ? opts.height : opts.height - 1;
  const fps = opts.fps || 30;
  const durationSec = opts.duration || 45;
  const totalFrames = Math.max(1, Math.round(durationSec * fps));

  try {
    const chromePath = '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell';
    let executablePath;
    try {
      await fs.access(chromePath);
      executablePath = chromePath;
    } catch {
      executablePath = undefined;
    }

    browser = await playwright.chromium.launch({
      executablePath,
      headless: true,
      args: [
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--enable-unsafe-swiftshader',
        '--enable-webgl',
        '--ignore-gpu-blocklist',
        '--autoplay-policy=no-user-gesture-required',
        '--no-sandbox',
      ],
    });

    const context = await browser.newContext({
      viewport: { width, height },
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();

    await page.goto(
      `${opts.url}/moroccan-kitchen-hero.html?t=0&width=${width}&height=${height}`,
      { waitUntil: 'networkidle', timeout: 30000 }
    );
    await page.waitForSelector('html[data-moroccan-hero-ready="true"]', { timeout: 25000 });

    // 1. Render deterministic 48 kHz OfflineAudioContext WAV inside Chromium
    const audioResult = await page.evaluate(
      (dur) => window.__MOROCCAN_RENDER_WAV_BASE64__(dur),
      durationSec
    );
    const wavBytes = Buffer.from(audioResult.base64, 'base64');
    await fs.writeFile(tmpWavPath, wavBytes);
    if (opts.wavOut) {
      await fs.mkdir(path.dirname(opts.wavOut), { recursive: true });
      await fs.writeFile(opts.wavOut, wavBytes);
    }

    // 2. Pipe deterministic 30fps PNG frames directly to FFmpeg and mux cleanly with the 48kHz WAV
    await fs.mkdir(path.dirname(opts.out), { recursive: true });
    const ffmpegArgs = [
      '-y',
      '-f',
      'image2pipe',
      '-vcodec',
      'png',
      '-framerate',
      String(fps),
      '-i',
      'pipe:0',
      '-i',
      tmpWavPath,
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
      '-c:a',
      'aac',
      '-b:a',
      '192k',
      '-ar',
      '48000',
      '-shortest',
      '-movflags',
      '+faststart',
      opts.out,
    ];

    const ffmpeg = spawn('ffmpeg', ffmpegArgs, {
      shell: false,
      stdio: ['pipe', 'ignore', 'pipe'],
    });

    let stderrTail = '';
    ffmpeg.stderr.on('data', (chunk) => {
      stderrTail = (stderrTail + chunk.toString('utf8')).slice(-2048);
    });

    const ffmpegExit = new Promise((resolve, reject) => {
      ffmpeg.on('error', reject);
      ffmpeg.on('close', (code) => {
        if (code === 0) resolve();
        else reject(new Error(`FFmpeg exited with code ${code}: ${stderrTail}`));
      });
    });

    const stageEl = page.locator('#hero-stage');
    for (let f = 0; f < totalFrames; f++) {
      const tSec = f / fps;
      await page.evaluate((t) => window.__MOROCCAN_SET_TIME__(t, 'auto'), tSec);
      const pngBuf = await stageEl.screenshot({ type: 'png' });
      if (!ffmpeg.stdin.write(pngBuf)) {
        await new Promise((r) => ffmpeg.stdin.once('drain', r));
      }
    }
    ffmpeg.stdin.end();
    await ffmpegExit;

    const stat = await fs.stat(opts.out);
    console.log(
      JSON.stringify({
        ok: true,
        stylePack: 'moroccan-kitchen-stopmo',
        outPath: opts.out,
        wavOutPath: opts.wavOut || null,
        bytes: stat.size,
        width,
        height,
        fps,
        frameCount: totalFrames,
        durationSec,
        audioSampleRate: audioResult.sampleRate,
        audioChannels: audioResult.channels,
        audioCueCount: audioResult.cueCount,
        audioPeakLinear: audioResult.peakLinear,
        audioRmsDb: audioResult.rmsDb,
        ffmpegUsed: true,
      })
    );
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    if (browser) {
      await browser.close().catch(() => {});
    }
    if (child && child.exitCode === null) {
      child.kill('SIGTERM');
    }
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    process.exit(0);
  }

  if (opts.moroccanKitchen) {
    await renderMoroccanKitchenAv(opts);
    return;
  }

  let scriptText = opts.script.trim();
  if (!scriptText && opts.scriptFile) {
    const resolvedScriptFile = path.resolve(process.cwd(), opts.scriptFile);
    scriptText = (await fs.readFile(resolvedScriptFile, 'utf8')).trim();
  }
  if (scriptText.length < 4) {
    console.error('Error: Provide --script "<text>" or --script-file <path>. Use --help for usage.');
    process.exit(1);
  }

  const parsedUrl = new URL(opts.url);
  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    throw new Error('Only http:// or https:// server URLs are supported.');
  }

  let playwright;
  try {
    const modName = 'playwright';
    playwright = await import(modName);
  } catch {
    console.error(
      'Error: Playwright is not installed. Run `npm i -D playwright && npx playwright install chromium` first.'
    );
    process.exit(1);
  }

  const { child } = await ensureLocalServer(opts.url);
  const tempRawPath = path.resolve(
    os.tmpdir(),
    `strata-agent-${crypto.randomUUID()}.bin`
  );
  let browser = null;

  try {
    browser = await playwright.chromium.launch({
      headless: true,
      args: [
        '--enable-webgl',
        '--ignore-gpu-blocklist',
        '--use-gl=angle',
        '--autoplay-policy=no-user-gesture-required',
      ],
    });

    const context = await browser.newContext({
      viewport:
        opts.aspect === '9:16'
          ? { width: 720, height: 1280 }
          : opts.aspect === '1:1'
          ? { width: 720, height: 720 }
          : { width: 1280, height: 720 },
    });
    const page = await context.newPage();

    await page.goto(`${opts.url}/?agentMode=1`, {
      waitUntil: 'domcontentloaded',
      timeout: 30000,
    });

    await page.waitForFunction(() => Boolean(window.__STRATA_AGENT__), {
      timeout: 25000,
    });

    const includeCaptions = opts.captions !== 'off' && opts.captions !== 'false';
    const captionStyle = opts.captions === 'kinetic' ? 'kinetic' : 'editorial';

    const renderPayload = {
      script: scriptText,
      pacing: opts.pacing,
      aspectRatio: opts.aspect,
      fps: opts.fps,
      voice: opts.voice,
      includeAudio: opts.includeAudio,
      includeVoiceover: opts.includeVoiceover,
      includeSfx: opts.includeSfx,
      includeBgm: opts.bgmFile ? false : opts.includeBgm,
      includeCaptions,
      captionStyle,
      autoScoutAssets: opts.autoScoutAssets,
      hideChrome: true,
      download: false,
    };

    const result = await page.evaluate(async (payload) => {
      const res = await window.__STRATA_AGENT__.renderScript(payload);
      const buf = await res.blob.arrayBuffer();
      const bytes = new Uint8Array(buf);
      let binary = '';
      const chunkSize = 0x8000;
      for (let i = 0; i < bytes.length; i += chunkSize) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
      }
      return {
        base64: btoa(binary),
        mimeType: res.mimeType,
        extension: res.extension,
        codec: res.codec,
        audioCodec: res.audioCodec ?? null,
        hasAudio: Boolean(res.hasAudio),
        hasCaptions: Boolean(res.hasCaptions),
        width: res.width,
        height: res.height,
        fps: res.fps,
        frameCount: res.frameCount,
        durationSec: res.durationSec,
        beatCount: res.beats.length,
      };
    }, renderPayload);

    const rawBytes = Buffer.from(result.base64, 'base64');
    await fs.mkdir(path.dirname(opts.out), { recursive: true });

    const wantsMp4 = opts.out.toLowerCase().endsWith('.mp4');
    const needsVideoTranscode = wantsMp4 && result.extension !== 'mp4';
    const shouldUseFfmpeg = needsVideoTranscode || Boolean(opts.bgmFile) || opts.ffmpegRemux;

    let ffmpegUsed = false;
    if (shouldUseFfmpeg) {
      if (await hasFfmpeg()) {
        await fs.writeFile(tempRawPath, rawBytes);
        await runFfmpegFinalize(tempRawPath, opts.out, {
          bgmFile: opts.bgmFile,
          hasAudio: result.hasAudio,
          needsVideoTranscode,
        });
        ffmpegUsed = true;
      } else if (needsVideoTranscode || opts.bgmFile) {
        throw new Error(
          'FFmpeg is required on PATH to transcode WebM->MP4 or mix an external --bgm-file.'
        );
      } else {
        await fs.writeFile(opts.out, rawBytes);
      }
    } else {
      await fs.writeFile(opts.out, rawBytes);
    }

    const stat = await fs.stat(opts.out);
    console.log(
      JSON.stringify({
        ok: true,
        outPath: opts.out,
        bytes: stat.size,
        durationSec: result.durationSec,
        frameCount: result.frameCount,
        beatCount: result.beatCount,
        width: result.width,
        height: result.height,
        fps: result.fps,
        videoCodec: result.codec,
        audioCodec: result.audioCodec,
        hasAudio: result.hasAudio || Boolean(opts.bgmFile),
        hasCaptions: result.hasCaptions,
        ffmpegUsed,
      })
    );
  } finally {
    await fs.rm(tempRawPath, { force: true }).catch(() => {});
    if (browser) {
      await browser.close().catch(() => {});
    }
    if (child && child.exitCode === null) {
      child.kill('SIGTERM');
    }
  }
}

main().catch((err) => {
  console.error(JSON.stringify({ ok: false, error: err instanceof Error ? err.message : String(err) }));
  process.exit(1);
});
