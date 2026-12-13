#!/usr/bin/env node
/**
 * 1. Resumable Render & Shot/Beat Driver (`scripts/render-driver.mjs`)
 *
 * Cross-platform Node.js driver for beat-by-beat resumable frame rendering + FFmpeg encoding:
 * - Before resuming a beat/shot, scans its frame folder and deletes any 0-byte PNGs.
 * - Skips any frame PNG that already exists with size > 0, UNLESS the beat's config hash changed
 *   (in which case stale frames for that beat ONLY are wiped before re-rendering).
 * - Loops through all beats/shots in the timeline, skips beats whose final `.mp4` already exists
 *   and is non-empty (and matches the beat hash), writes live progress to `render_status.json`
 *   (`{ done, total, secPerFrame, currentBeat }`), and encodes each finished beat with `ffmpeg`.
 *
 * Usage:
 *   node scripts/render-driver.mjs
 *   node scripts/render-driver.mjs --out-dir ./renders --fps 24 --style cel-comic --concat
 *   node scripts/render-driver.mjs --timeline ./my-timeline.json --width 1080 --height 1920 --dpr 1.25
 *   node scripts/render-driver.mjs --script-file ./script.txt --style coral_comic --qa
 */

import fs from 'fs/promises';
import path from 'path';
import { performance } from 'perf_hooks';
import {
  cleanZeroBytePngs,
  computeBeatHash,
  concatBeatMp4s,
  encodeBeatFramesToMp4,
  getFileSize,
  hasFfmpeg,
  openAppRenderSession,
  readJsonIfExists,
  sanitizeBeatId,
  writeJsonAtomic,
} from './render-utils.mjs';

function printHelp() {
  console.log(`Resumable Render & Shot/Beat Driver (scripts/render-driver.mjs)

Options:
  --url <origin>          App server URL (default: http://127.0.0.1:3000)
  --out-dir <dir>         Output root directory (default: ./renders)
  --status-file <path>    Progress JSON path (default: ./render_status.json)
  --timeline <path>       Optional timeline JSON file to load via EngineAgentAPI
  --script <text>         Optional raw script text to assemble deterministically first
  --script-file <path>    Optional UTF-8 script file to assemble deterministically first
  --style <styleMode>     Optional styleMode override (e.g. cel-comic, coral_comic, flat-lowpoly)
  --fps <number>          Frames per second (default: timeline.fps or 24)
  --width <px>            Viewport width (default: 720)
  --height <px>           Viewport height (default: 1280)
  --dpr <number>          Device pixel ratio (default: 1.25)
  --crf <number>          FFmpeg H.264 CRF quality (default: 18)
  --concat                Also stitch all beat MP4s into <out-dir>/final.mp4
  --strict-resume         Also remove truncated PNGs missing IEND before resuming
  --force-beat <beatId>   Force re-render of a specific beat ID
  --help                  Show this help message
`);
}

function parseArgs(argv) {
  const opts = {
    url: 'http://127.0.0.1:3000',
    outDir: path.resolve(process.cwd(), 'renders'),
    statusFile: path.resolve(process.cwd(), 'render_status.json'),
    timelinePath: '',
    script: '',
    scriptFile: '',
    styleMode: '',
    fps: 0,
    width: 720,
    height: 1280,
    dpr: 1.25,
    crf: 18,
    concat: false,
    strictResume: false,
    forceBeat: '',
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
      case '--url':
        opts.url = next().replace(/\/+$/, '');
        break;
      case '--out-dir':
        opts.outDir = path.resolve(process.cwd(), next());
        break;
      case '--status-file':
        opts.statusFile = path.resolve(process.cwd(), next());
        break;
      case '--timeline':
        opts.timelinePath = path.resolve(process.cwd(), next());
        break;
      case '--script':
        opts.script = next();
        break;
      case '--script-file':
        opts.scriptFile = path.resolve(process.cwd(), next());
        break;
      case '--style':
        opts.styleMode = next();
        break;
      case '--fps':
        opts.fps = Math.max(1, Math.min(60, Math.round(Number(next()) || 24)));
        break;
      case '--width':
        opts.width = Math.max(256, Math.round(Number(next()) || 720));
        break;
      case '--height':
        opts.height = Math.max(256, Math.round(Number(next()) || 1280));
        break;
      case '--dpr':
        opts.dpr = Math.max(0.5, Math.min(3, Number(next()) || 1.25));
        break;
      case '--crf':
        opts.crf = Math.max(10, Math.min(35, Math.round(Number(next()) || 18)));
        break;
      case '--concat':
        opts.concat = true;
        break;
      case '--strict-resume':
        opts.strictResume = true;
        break;
      case '--force-beat':
        opts.forceBeat = next();
        break;
      default:
        throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return opts;
}

/**
 * Removes all `.png` frames inside a single beat's directory without touching other beats.
 */
async function wipeBeatFrames(beatFramesDir) {
  let entries = [];
  try {
    entries = await fs.readdir(beatFramesDir, { withFileTypes: true });
  } catch {
    return 0;
  }
  let removed = 0;
  for (const entry of entries) {
    if (entry.isFile() && (entry.name.toLowerCase().endsWith('.png') || entry.name.endsWith('.tmp'))) {
      await fs.rm(path.join(beatFramesDir, entry.name), { force: true });
      removed++;
    }
  }
  return removed;
}

/**
 * Writes a frame buffer atomically via `.tmp` rename so interrupted writes never leave partial PNGs.
 */
async function writePngAtomic(filePath, buffer) {
  const tmpPath = `${filePath}.${process.pid}.tmp`;
  await fs.writeFile(tmpPath, buffer);
  await fs.rename(tmpPath, filePath);
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    process.exit(0);
  }

  if (!(await hasFfmpeg())) {
    throw new Error('FFmpeg is required on PATH to encode finished beats to .mp4.');
  }

  const framesRoot = path.join(opts.outDir, 'frames');
  const beatsOutRoot = path.join(opts.outDir, 'beats');
  await fs.mkdir(framesRoot, { recursive: true });
  await fs.mkdir(beatsOutRoot, { recursive: true });

  const session = await openAppRenderSession({
    url: opts.url,
    width: opts.width,
    height: opts.height,
    dpr: opts.dpr,
  });

  try {
    // Load optional script or timeline JSON into live EngineAgentAPI
    let scriptText = opts.script.trim();
    if (!scriptText && opts.scriptFile) {
      scriptText = (await fs.readFile(opts.scriptFile, 'utf8')).trim();
    }

    if (opts.timelinePath) {
      const timelineJson = JSON.parse(await fs.readFile(opts.timelinePath, 'utf8'));
      const beats = Array.isArray(timelineJson) ? timelineJson : timelineJson.timeline;
      if (!Array.isArray(beats) || beats.length === 0) {
        throw new Error(`No beats array found in timeline file: ${opts.timelinePath}`);
      }
      await session.page.evaluate(
        ({ beatsArg, metaArg }) => {
          const res = window.EngineAgentAPI.loadScriptBeats(beatsArg, metaArg);
          if (!res.ok) throw new Error(res.message);
        },
        {
          beatsArg: beats,
          metaArg: Array.isArray(timelineJson)
            ? undefined
            : {
                id: timelineJson.id,
                title: timelineJson.title,
                subtitle: timelineJson.subtitle,
                fps: timelineJson.fps,
                seed: timelineJson.seed,
                recommendedChannel: timelineJson.recommendedChannel,
              },
        }
      );
    } else if (scriptText) {
      await session.page.evaluate(
        ({ text, style }) => {
          const res = window.EngineAgentAPI.assembleScript(text, {
            ...(style ? { styleMode: style } : {}),
            autoVaultOnPass: true,
          });
          if (!res.ok) throw new Error(res.message);
        },
        { text: scriptText, style: opts.styleMode || undefined }
      );
    }

    if (opts.styleMode) {
      await session.page.evaluate((mode) => {
        const res = window.EngineAgentAPI.setStyleMode(mode);
        if (!res.ok) throw new Error(res.message);
      }, opts.styleMode);
    }

    const sceneState = await session.page.evaluate(() => window.EngineAgentAPI.getSceneState());
    const timeline = sceneState.timeline;
    const activeStyleMode = opts.styleMode || sceneState.styleMode;
    const fps = opts.fps || timeline.fps || 24;
    const beats = timeline.timeline || [];

    if (beats.length === 0) {
      throw new Error('Timeline contains zero beats to render.');
    }

    // Pre-compute exact per-beat frame counts and total frame budget
    const beatPlans = beats.map((beat, idx) => {
      const durationSec = Math.max(1 / fps, Number(beat.endSec) - Number(beat.startSec));
      const frameCount = Math.max(1, Math.round(durationSec * fps));
      const safeId = sanitizeBeatId(beat.id, idx);
      const hash = computeBeatHash(beat, {
        styleMode: activeStyleMode,
        fps,
        width: opts.width,
        height: opts.height,
        dpr: opts.dpr,
      });
      return {
        index: idx,
        beat,
        beatId: safeId,
        frameCount,
        hash,
        framesDir: path.join(framesRoot, safeId),
        hashFile: path.join(framesRoot, safeId, '.beat-hash.json'),
        mp4Path: path.join(beatsOutRoot, `${safeId}.mp4`),
      };
    });

    const totalFrames = beatPlans.reduce((sum, p) => sum + p.frameCount, 0);
    let doneFrames = 0;
    let renderedFramesCount = 0;
    let renderedFramesTotalSec = 0;

    const writeStatus = async (currentBeat) => {
      const secPerFrame =
        renderedFramesCount > 0
          ? Number((renderedFramesTotalSec / renderedFramesCount).toFixed(4))
          : 0;
      await writeJsonAtomic(opts.statusFile, {
        done: doneFrames,
        total: totalFrames,
        secPerFrame,
        currentBeat,
      });
    };

    await writeStatus(beatPlans[0].beatId);
    console.log(
      `[render-driver] Starting resumable render: ${beatPlans.length} beat(s), ${totalFrames} total frame(s) @ ${fps} fps (${activeStyleMode})`
    );

    const finishedMp4s = [];

    for (const plan of beatPlans) {
      await fs.mkdir(plan.framesDir, { recursive: true });
      const prevHashRecord = await readJsonIfExists(plan.hashFile);
      const forced = Boolean(opts.forceBeat && (opts.forceBeat === plan.beatId || opts.forceBeat === plan.beat.id));
      const hashChanged = Boolean(prevHashRecord && prevHashRecord.hash !== plan.hash);
      const mp4Size = await getFileSize(plan.mp4Path);

      // 1. Skip beat entirely if final `.mp4` already exists, is non-empty, and config hash didn't change
      if (!forced && !hashChanged && mp4Size > 0) {
        doneFrames += plan.frameCount;
        finishedMp4s.push(plan.mp4Path);
        await writeStatus(plan.beatId);
        console.log(
          `[render-driver] SKIP beat "${plan.beatId}" — existing MP4 (${(mp4Size / 1024).toFixed(1)} KB) up to date.`
        );
        continue;
      }

      // 2. Wipe stale frames for THIS beat only if its config hash changed or forced
      if (hashChanged || forced) {
        const wiped = await wipeBeatFrames(plan.framesDir);
        if (mp4Size >= 0) {
          await fs.rm(plan.mp4Path, { force: true });
        }
        console.log(
          `[render-driver] Beat "${plan.beatId}" ${forced ? 'forced' : 'config hash changed'} — wiped ${wiped} stale frame(s).`
        );
      }

      // Persist active beat config hash
      await writeJsonAtomic(plan.hashFile, {
        beatId: plan.beatId,
        hash: plan.hash,
        fps,
        frameCount: plan.frameCount,
        styleMode: activeStyleMode,
        updatedAt: new Date().toISOString(),
      });

      // 3. Before resuming beat, scan frame folder and delete any 0-byte PNGs
      const deletedBad = await cleanZeroBytePngs(plan.framesDir, {
        removeTruncated: opts.strictResume,
      });
      if (deletedBad.length > 0) {
        console.log(
          `[render-driver] Cleaned ${deletedBad.length} corrupt/0-byte PNG(s) in "${plan.beatId}" before resuming.`
        );
      }

      // 4. Render missing frames, skipping any existing frame PNG with size > 0
      let skippedCount = 0;
      let newlyRendered = 0;

      for (let f = 0; f < plan.frameCount; f++) {
        const frameName = `frame_${String(f).padStart(5, '0')}.png`;
        const framePath = path.join(plan.framesDir, frameName);
        const existingSize = await getFileSize(framePath);

        if (existingSize > 0) {
          skippedCount++;
          doneFrames++;
          if (f === plan.frameCount - 1 || f % 10 === 0) {
            await writeStatus(plan.beatId);
          }
          continue;
        }

        const tStart = performance.now();
        // Clamp timestamp slightly inside beat end so frame never spills into next beat
        const frameTime = Math.min(
          Number(plan.beat.endSec) - 1e-4,
          Number(plan.beat.startSec) + f / fps
        );
        const pngBuffer = await session.captureFrameBuffer(frameTime);
        if (!pngBuffer || pngBuffer.length === 0) {
          throw new Error(`Captured 0-byte frame buffer on beat "${plan.beatId}" frame ${f}`);
        }
        await writePngAtomic(framePath, pngBuffer);

        const elapsedSec = (performance.now() - tStart) / 1000;
        renderedFramesCount++;
        renderedFramesTotalSec += elapsedSec;
        newlyRendered++;
        doneFrames++;
        await writeStatus(plan.beatId);
      }

      console.log(
        `[render-driver] Beat "${plan.beatId}" frames ready (${newlyRendered} rendered, ${skippedCount} resumed). Encoding MP4...`
      );

      // 5. Encode finished beat with ffmpeg
      const encoded = await encodeBeatFramesToMp4({
        framesDir: plan.framesDir,
        outputMp4Path: plan.mp4Path,
        fps,
        crf: opts.crf,
      });
      finishedMp4s.push(encoded.outputMp4Path);
      console.log(
        `[render-driver] Encoded "${plan.beatId}.mp4" (${(encoded.bytes / 1024).toFixed(1)} KB).`
      );
    }

    await writeStatus('done');

    let finalPath = null;
    if (opts.concat && finishedMp4s.length > 0) {
      finalPath = path.join(opts.outDir, 'final.mp4');
      const stitched = await concatBeatMp4s(finishedMp4s, finalPath);
      console.log(
        `[render-driver] Concatenated ${finishedMp4s.length} beat(s) -> ${stitched.finalOutputPath} (${(stitched.bytes / 1024).toFixed(1)} KB)`
      );
    }

    console.log(
      JSON.stringify({
        ok: true,
        beats: beatPlans.length,
        totalFrames,
        newlyRenderedFrames: renderedFramesCount,
        secPerFrame:
          renderedFramesCount > 0
            ? Number((renderedFramesTotalSec / renderedFramesCount).toFixed(4))
            : 0,
        statusFile: opts.statusFile,
        beatsDir: beatsOutRoot,
        finalMp4: finalPath,
      })
    );
  } finally {
    await session.close();
  }
}

main().catch((err) => {
  console.error(`[render-driver] ERROR: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
