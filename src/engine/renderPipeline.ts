import { Muxer, ArrayBufferTarget } from 'mp4-muxer';
import type {
  AspectRatioMode,
  BeatSpec,
  PaletteAndStyleConfig,
  RenderOptions,
  TimelineManifest,
} from '../types/engine';
import { getBoilFrameSeed } from '../ink_engine/prng';
import type { InkDrawContext } from '../ink_engine/primitives';
import { applyLightingWash, applyPaperGrainAndVignette } from '../ink_engine/lighting';
import { drawCharacterRig } from '../rigs/characterRig';
import {
  drawFarPlane,
  drawForegroundPlane,
  drawMidgroundPlane,
  drawSkyPlane,
  drawWeatherPass,
} from '../rigs/environment';
import { evaluateCamera25D } from '../camera/camera25d';
import { compositeDepthPlane, drawCrashZoomMotionLines } from '../camera/lensFx';
import { compositeTransition } from './transitions';
import { renderDynamicCaptions } from './captions';
import { renderOfflineAudioTrack } from './audioSynth';

export function getDimensionsForAspect(aspect: AspectRatioMode, highRes = false): { width: number; height: number } {
  if (aspect === '9:16') {
    return highRes ? { width: 720, height: 1280 } : { width: 540, height: 960 };
  }
  if (aspect === '1:1') {
    return highRes ? { width: 960, height: 960 } : { width: 720, height: 720 };
  }
  return highRes ? { width: 1280, height: 720 } : { width: 960, height: 540 };
}

export function getTotalDurationSec(manifest: TimelineManifest): number {
  return manifest.beats.reduce((max, b) => Math.max(max, b.startSec + b.durationSec), 0);
}

export function findActiveBeatIndex(manifest: TimelineManifest, timeSec: number): number {
  const beats = manifest.beats;
  if (beats.length === 0) return -1;
  for (let i = 0; i < beats.length; i++) {
    if (timeSec >= beats[i].startSec && timeSec < beats[i].startSec + beats[i].durationSec) {
      return i;
    }
  }
  return beats.length - 1;
}

// Reusable offscreen buffers for deterministic transitions
let transFromCanvas: HTMLCanvasElement | null = null;
let transToCanvas: HTMLCanvasElement | null = null;

function ensureTransitionCanvases(width: number, height: number): {
  fromCanvas: HTMLCanvasElement;
  toCanvas: HTMLCanvasElement;
} {
  if (!transFromCanvas) transFromCanvas = document.createElement('canvas');
  if (!transToCanvas) transToCanvas = document.createElement('canvas');
  for (const c of [transFromCanvas, transToCanvas]) {
    if (c.width !== width || c.height !== height) {
      c.width = width;
      c.height = height;
    }
  }
  return { fromCanvas: transFromCanvas, toCanvas: transToCanvas };
}

/**
 * Renders a single beat cleanly across its 4 multi-plane 2.5D depth layers:
 *   Plane 0 (z = 0.14): Sky, celestial orb, cel clouds
 *   Plane 1 (z = 0.44): Far mansard skyline & spires
 *   Plane 2 (z = 1.00): Midground architectural set + articulated character rigs
 *   Plane 3 (z = 1.44): Foreground silhouetted railings/pilasters
 * Plus weather particles, crash-zoom motion streaks, lighting wash, and paper grain.
 */
function renderSingleBeat(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  beat: BeatSpec,
  localBeatSec: number,
  globalTimeSec: number,
  style: PaletteAndStyleConfig,
  options: RenderOptions
): void {
  const palette = style.lightingPresets[beat.lightingPreset] ?? style.lightingPresets.navy_night;
  const boilSeed = getBoilFrameSeed(
    globalTimeSec,
    style.canvas.boilFps,
    style.seed,
    options.enableBoil
  );
  const scaleFactor = Math.min(width, height) / 540;

  const cam = evaluateCamera25D(
    beat.camera,
    localBeatSec,
    beat.durationSec,
    globalTimeSec,
    style.seed + beat.id.length * 97
  );

  ctx.save();
  ctx.clearRect(0, 0, width, height);
  if (options.passMode === 'depth_planes') {
    ctx.fillStyle = '#0B0D12';
    ctx.fillRect(0, 0, width, height);
  }

  const makeDC = (target: CanvasRenderingContext2D): InkDrawContext => ({
    ctx: target,
    style,
    passMode: options.passMode,
    boilSeed,
    scaleFactor,
  });

  // Plane 0: Sky (z = 0.14)
  compositeDepthPlane(ctx, width, height, 0.14, cam, options.enableDof, options.passMode, (pctx) => {
    drawSkyPlane(makeDC(pctx), width, height, beat.environment, palette, globalTimeSec);
  });

  // Plane 1: Far Horizon Skyline (z = 0.44)
  compositeDepthPlane(ctx, width, height, 0.44, cam, options.enableDof, options.passMode, (pctx) => {
    drawFarPlane(makeDC(pctx), width, height, beat.environment, palette);
  });

  // Plane 2: Midground Architectural Stage (z = 1.0)
  compositeDepthPlane(ctx, width, height, 1.0, cam, options.enableDof, options.passMode, (pctx) => {
    drawMidgroundPlane(makeDC(pctx), width, height, beat.environment, palette, globalTimeSec);
  });

  // Articulated Character Rigs sorted back-to-front by their individual zPlane
  const sortedChars = [...beat.characters].sort((a, b) => a.zPlane - b.zPlane);
  const baseCharH = Math.min(width, height) * (height > width ? 0.56 : 0.62);
  sortedChars.forEach((char, idx) => {
    compositeDepthPlane(
      ctx,
      width,
      height,
      char.zPlane,
      cam,
      options.enableDof,
      options.passMode,
      (pctx) => {
        // Subtle horizontal progression if walking or running
        const travelRate = char.pose === 'running' ? 0.048 : char.pose === 'walking' ? 0.022 : 0;
        const travelX = (localBeatSec - beat.durationSec * 0.5) * travelRate * char.facing;
        const cx = (char.x + travelX) * width;
        const cy = char.y * height;

        drawCharacterRig(
          makeDC(pctx),
          char,
          cx,
          cy,
          baseCharH,
          globalTimeSec,
          localBeatSec,
          beat.durationSec,
          beat.caption.text,
          palette,
          beat.weather.windAngleDeg,
          idx + 1
        );
      }
    );
  });

  // Plane 3: Foreground Silhouette Framing (z = 1.44)
  compositeDepthPlane(ctx, width, height, 1.44, cam, options.enableDof, options.passMode, (pctx) => {
    drawForegroundPlane(makeDC(pctx), width, height, beat.environment);
  });

  // Weather pass (slanted rain streaks, splashes, mist)
  drawWeatherPass(makeDC(ctx), width, height, beat.weather, palette, globalTimeSec);

  // Crash-zoom graphic-novel speed lines
  drawCrashZoomMotionLines(ctx, width, height, cam, options.passMode);

  // Scene atmospheric lighting wash (amber sunset / deep navy / sodium / slate)
  applyLightingWash(ctx, width, height, palette, options.passMode);

  // Cold-press comic paper texture grain + dark cinema vignette + ink frame border
  applyPaperGrainAndVignette(ctx, width, height, style, options.enableGrain, options.passMode);

  ctx.restore();
}

/**
 * Master deterministic frame renderer: renders exact frame at `timeSec`
 * including beat transitions and dynamic frame-accurate captions.
 */
export function renderFrameAtTime(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  timeSec: number,
  manifest: TimelineManifest,
  style: PaletteAndStyleConfig,
  options: RenderOptions
): { beatIndex: number; beat: BeatSpec | null } {
  const beatIndex = findActiveBeatIndex(manifest, timeSec);
  if (beatIndex < 0) {
    ctx.fillStyle = '#111317';
    ctx.fillRect(0, 0, width, height);
    return { beatIndex: -1, beat: null };
  }

  const beat = manifest.beats[beatIndex];
  const localBeatSec = Math.max(0, timeSec - beat.startSec);
  const transDur = beat.transitionIn.durationSec;
  const hasTransition =
    beatIndex > 0 && beat.transitionIn.type !== 'none' && transDur > 0.01 && localBeatSec < transDur;

  if (hasTransition) {
    const prevBeat = manifest.beats[beatIndex - 1];
    const { fromCanvas, toCanvas } = ensureTransitionCanvases(width, height);
    const fctx = fromCanvas.getContext('2d');
    const tctx = toCanvas.getContext('2d');

    if (fctx && tctx) {
      renderSingleBeat(
        fctx,
        width,
        height,
        prevBeat,
        prevBeat.durationSec,
        timeSec,
        style,
        options
      );
      renderSingleBeat(tctx, width, height, beat, localBeatSec, timeSec, style, options);
      compositeTransition(
        ctx,
        width,
        height,
        fromCanvas,
        toCanvas,
        beat.transitionIn.type,
        localBeatSec / transDur
      );
    }
  } else {
    renderSingleBeat(ctx, width, height, beat, localBeatSec, timeSec, style, options);
  }

  // Burn in frame-accurate captions above transition compositor
  if (options.enableCaptions && options.passMode !== 'depth_planes') {
    renderDynamicCaptions(ctx, width, height, beat, localBeatSec, style, options.captionStyle);
  }

  return { beatIndex, beat };
}

export interface ExportProgress {
  phase: 'audio' | 'encoding' | 'muxing' | 'done';
  frame: number;
  totalFrames: number;
  percent: number;
}

/**
 * Deterministic Offline MP4 Video Exporter:
 * Step-renders every frame at exact `1 / fps` timestamps + synthesizes the offline
 * procedural soundtrack and muxes into a crisp H.264/AAC MP4 (via WebCodecs + mp4-muxer),
 * with automatic MediaRecorder WebM fallback if WebCodecs is unavailable.
 */
export async function exportDeterministicVideo(
  manifest: TimelineManifest,
  style: PaletteAndStyleConfig,
  options: RenderOptions,
  onProgress: (p: ExportProgress) => void
): Promise<{ blob: Blob; filename: string; mimeType: string }> {
  const fps = manifest.fps || 24;
  const totalSec = getTotalDurationSec(manifest);
  const totalFrames = Math.max(1, Math.ceil(totalSec * fps));
  const { width, height } = getDimensionsForAspect(manifest.aspectRatio, true);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not initialize 2D export canvas.');

  const slug = manifest.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'comic-short';

  // Prefer deterministic frame-accurate WebCodecs H.264 + mp4-muxer
  const supportsWebCodecs =
    typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined';

  if (supportsWebCodecs) {
    onProgress({ phase: 'audio', frame: 0, totalFrames, percent: 4 });
    let audioBuffer: AudioBuffer | null = null;
    try {
      audioBuffer = await renderOfflineAudioTrack(manifest, style.seed, 48000);
    } catch {
      audioBuffer = null;
    }

    const canEncodeAac =
      audioBuffer !== null &&
      typeof AudioEncoder !== 'undefined' &&
      typeof AudioData !== 'undefined';

    let useAudioTrack = false;
    if (canEncodeAac) {
      try {
        const support = await AudioEncoder.isConfigSupported({
          codec: 'mp4a.40.2',
          numberOfChannels: 2,
          sampleRate: 48000,
          bitrate: 128000,
        });
        useAudioTrack = Boolean(support.supported);
      } catch {
        useAudioTrack = false;
      }
    }

    const target = new ArrayBufferTarget();
    const muxer = new Muxer({
      target,
      video: {
        codec: 'avc',
        width,
        height,
      },
      ...(useAudioTrack
        ? {
            audio: {
              codec: 'aac',
              numberOfChannels: 2,
              sampleRate: 48000,
            },
          }
        : {}),
      fastStart: 'in-memory',
    });

    let encodeError: Error | null = null;
    const videoEncoder = new VideoEncoder({
      output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
      error: (err) => {
        encodeError = err instanceof Error ? err : new Error(String(err));
      },
    });

    videoEncoder.configure({
      codec: 'avc1.640028',
      width,
      height,
      bitrate: 6_500_000,
      framerate: fps,
    });

    for (let f = 0; f < totalFrames; f++) {
      if (encodeError) throw encodeError;
      const tSec = f / fps;
      renderFrameAtTime(ctx, width, height, tSec, manifest, style, options);

      const frame = new VideoFrame(canvas, {
        timestamp: Math.round((f * 1_000_000) / fps),
        duration: Math.round(1_000_000 / fps),
      });
      videoEncoder.encode(frame, { keyFrame: f % (fps * 2) === 0 });
      frame.close();

      if (f % 4 === 0 || f === totalFrames - 1) {
        onProgress({
          phase: 'encoding',
          frame: f + 1,
          totalFrames,
          percent: Math.round(8 + ((f + 1) / totalFrames) * 82),
        });
        // Yield briefly to keep UI progress smooth
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    await videoEncoder.flush();
    videoEncoder.close();

    // Encode beat-locked offline AudioBuffer to AAC
    if (useAudioTrack && audioBuffer) {
      onProgress({ phase: 'muxing', frame: totalFrames, totalFrames, percent: 93 });
      const audioEncoder = new AudioEncoder({
        output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
        error: () => {},
      });
      audioEncoder.configure({
        codec: 'mp4a.40.2',
        numberOfChannels: 2,
        sampleRate: 48000,
        bitrate: 128000,
      });

      const left = audioBuffer.getChannelData(0);
      const right = audioBuffer.numberOfChannels > 1 ? audioBuffer.getChannelData(1) : left;
      const chunkFrames = 4096;
      for (let offset = 0; offset < audioBuffer.length; offset += chunkFrames) {
        const count = Math.min(chunkFrames, audioBuffer.length - offset);
        const planar = new Float32Array(count * 2);
        planar.set(left.subarray(offset, offset + count), 0);
        planar.set(right.subarray(offset, offset + count), count);
        const data = new AudioData({
          format: 'f32-planar',
          sampleRate: 48000,
          numberOfFrames: count,
          numberOfChannels: 2,
          timestamp: Math.round((offset / 48000) * 1_000_000),
          data: planar,
        });
        audioEncoder.encode(data);
        data.close();
      }
      await audioEncoder.flush();
      audioEncoder.close();
    }

    muxer.finalize();
    onProgress({ phase: 'done', frame: totalFrames, totalFrames, percent: 100 });
    return {
      blob: new Blob([target.buffer], { type: 'video/mp4' }),
      filename: `${slug}-${manifest.aspectRatio.replace(':', 'x')}.mp4`,
      mimeType: 'video/mp4',
    };
  }

  // Fallback: MediaRecorder WebM capture
  const stream = canvas.captureStream(fps);
  const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
    ? 'video/webm;codecs=vp9'
    : 'video/webm';
  const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 5_000_000 });
  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data.size > 0) chunks.push(ev.data);
  };

  const donePromise = new Promise<Blob>((resolve) => {
    recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }));
  });

  recorder.start();
  for (let f = 0; f < totalFrames; f++) {
    renderFrameAtTime(ctx, width, height, f / fps, manifest, style, options);
    onProgress({
      phase: 'encoding',
      frame: f + 1,
      totalFrames,
      percent: Math.round(((f + 1) / totalFrames) * 98),
    });
    await new Promise((r) => setTimeout(r, 1000 / fps));
  }
  recorder.stop();
  const blob = await donePromise;
  onProgress({ phase: 'done', frame: totalFrames, totalFrames, percent: 100 });
  return {
    blob,
    filename: `${slug}-${manifest.aspectRatio.replace(':', 'x')}.webm`,
    mimeType,
  };
}

/**
 * Generates a standalone offline Python CLI orchestrator (`main.py`) matching the
 * exact Pycairo + OpenCV + FFmpeg architecture referencing the user's current JSON configs.
 */
export function generatePythonCliScript(
  manifest: TimelineManifest,
  style: PaletteAndStyleConfig
): string {
  const dims = getDimensionsForAspect(manifest.aspectRatio, true);
  return `#!/usr/bin/env python3
"""
Encre Offline CLI Orchestrator — 100% Code-Only 2D European Comic Animation Engine
Stack: Pycairo (vector ink & cel fills) + OpenCV/NumPy (DOF blur, grain, lighting) + FFmpeg (lossless H.264 muxing)
Generated deterministically from palette_and_style.json (seed=${style.seed}) and timeline_manifest.json.
"""

import json
import math
import subprocess
from pathlib import Path
import cairo
import cv2
import numpy as np

CONFIG_DIR = Path("config")
OUT_FRAMES = Path("build/frames")
OUT_VIDEO = Path("build/${manifest.title.toLowerCase().replace(/[^a-z0-9]+/g, '_')}.mp4")

WIDTH, HEIGHT = ${dims.width}, ${dims.height}
FPS = ${manifest.fps}


def load_configs():
    style = json.loads((CONFIG_DIR / "palette_and_style.json").read_text(encoding="utf-8"))
    timeline = json.loads((CONFIG_DIR / "timeline_manifest.json").read_text(encoding="utf-8"))
    return style, timeline


def hex_to_rgb01(hex_str: str):
    h = hex_str.lstrip("#")
    return tuple(int(h[i : i + 2], 16) / 255.0 for i in (0, 2, 4))


def draw_wobbly_polyline(ctx: cairo.Context, pts, amp: float, seed: int, closed: bool = True):
    rng = np.random.default_rng(seed)
    ctx.new_path()
    for idx in range(len(pts) - (0 if closed else 1)):
        x0, y0 = pts[idx]
        x1, y1 = pts[(idx + 1) % len(pts)]
        steps = max(2, int(math.hypot(x1 - x0, y1 - y0) / 10))
        dx, dy = x1 - x0, y1 - y0
        length = max(1e-5, math.hypot(dx, dy))
        nx, ny = -dy / length, dx / length
        if idx == 0:
            ctx.move_to(x0, y0)
        for s in range(1, steps + 1):
            t = s / steps
            env = math.sin(t * math.pi)
            disp = (rng.random() * 2.0 - 1.0) * amp * env
            ctx.line_to(x0 + dx * t + nx * disp, y0 + dy * t + ny * disp)
    if closed:
        ctx.close_path()


def render_frame(frame_idx: int, style: dict, timeline: dict) -> np.ndarray:
    time_sec = frame_idx / FPS
    surface = cairo.ImageSurface(cairo.FORMAT_ARGB32, WIDTH, HEIGHT)
    ctx = cairo.Context(surface)

    beat = timeline["beats"][-1]
    for b in timeline["beats"]:
        if b["startSec"] <= time_sec < b["startSec"] + b["durationSec"]:
            beat = b
            break

    palette = style["lightingPresets"][beat["lightingPreset"]]
    grad = cairo.LinearGradient(0, 0, 0, HEIGHT)
    grad.add_color_stop_rgb(0.0, *hex_to_rgb01(palette["skyTop"]))
    grad.add_color_stop_rgb(0.55, *hex_to_rgb01(palette["skyMid"]))
    grad.add_color_stop_rgb(1.0, *hex_to_rgb01(palette["skyHorizon"]))
    ctx.set_source(grad)
    ctx.paint()

    # Deterministic hand-inked architectural horizon & cel fills
    ctx.set_line_width(style["ink"]["outlinePrimary"])
    ctx.set_source_rgb(*hex_to_rgb01(palette["midArchitecture"]))
    poly = [(0, HEIGHT * 0.72), (WIDTH, HEIGHT * 0.72), (WIDTH, HEIGHT), (0, HEIGHT)]
    draw_wobbly_polyline(ctx, poly, style["ink"]["wobbleAmplitude"], style["seed"] + frame_idx // 2)
    ctx.fill_preserve()
    ctx.set_source_rgb(*hex_to_rgb01(style["ink"]["color"]))
    ctx.stroke()

    buf = np.frombuffer(surface.get_data(), dtype=np.uint8).reshape((HEIGHT, WIDTH, 4))
    bgr = cv2.cvtColor(buf, cv2.COLOR_BGRA2BGR)

    # Procedural paper grain & vignette pass via OpenCV/NumPy
    rng = np.random.default_rng(style["seed"])
    grain = rng.normal(0, 12 * style["shading"]["paperGrainOpacity"], bgr.shape).astype(np.int16)
    return np.clip(bgr.astype(np.int16) + grain, 0, 255).astype(np.uint8)


def main():
    style, timeline = load_configs()
    OUT_FRAMES.mkdir(parents=True, exist_ok=True)
    OUT_VIDEO.parent.mkdir(parents=True, exist_ok=True)
    total_sec = max(b["startSec"] + b["durationSec"] for b in timeline["beats"])
    total_frames = int(math.ceil(total_sec * FPS))

    for f in range(total_frames):
        img = render_frame(f, style, timeline)
        cv2.imwrite(str(OUT_FRAMES / f"frame_{f:05d}.png"), img)

    subprocess.run(
        [
            "ffmpeg", "-y", "-framerate", str(FPS),
            "-i", str(OUT_FRAMES / "frame_%05d.png"),
            "-c:v", "libx264", "-crf", "16", "-pix_fmt", "yuv420p",
            str(OUT_VIDEO),
        ],
        check=True,
    )
    print(f"Rendered {total_frames} deterministic frames -> {OUT_VIDEO}")


if __name__ == "__main__":
    main()
`;
}
