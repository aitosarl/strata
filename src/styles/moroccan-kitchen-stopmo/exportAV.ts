import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import type { MoroccanHeroStageHandle } from './heroStage';
import {
  renderMidaOutroFoleyWav,
  renderMoroccanFoleyWav,
  type RenderedMoroccanAudio,
} from './proceduralAudio';
import {
  MOROCCAN_RENDER_FPS,
  MOROCCAN_TIMELINE_DURATION_SEC,
  type MoroccanCameraPresetId,
} from './timeline';
import {
  drawRecipeShortsOverlayOnCanvas,
  resolveDemo45sRecipeOverlay,
} from './recipeOverlayHud';
import {
  sanitizeMoroccanStyleControls,
  type MoroccanStyleControls,
} from './controls';
import {
  createMidaOutroRenderer,
  MIDA_OUTRO_DURATION_SEC,
} from './midaOutro';
import type { SceneInspectorOverrides } from '../../types/story3d';
import {
  CHANNEL_PRESETS,
  createDefaultOverrideFromChannel,
  resolveEffectiveChannelConfig,
} from '../../scene3d/channelPresets';
import { drawVfxOverlayOnCanvas } from '../../scene3d/vfxOverlayRenderer';

export interface MoroccanExportProgress {
  phase: 'audio' | 'video' | 'muxing' | 'done';
  percent: number;
  label: string;
}

export interface MoroccanExportOptions {
  seed?: number;
  durationSec?: number;
  fps?: number;
  cameraOverride?: MoroccanCameraPresetId | 'auto';
  moroccanControls?: MoroccanStyleControls;
  sceneOverrides?: SceneInspectorOverrides;
  masterVolume?: number;
  audioMuted?: boolean;
  /** When true, renders ONLY the 4-second MIDA express Outro (watermark-free). */
  outroOnly?: boolean;
  signal?: AbortSignal;
  onProgress?: (progress: MoroccanExportProgress) => void;
}

export interface MoroccanExportResult {
  mp4Blob: Blob;
  wavBlob: Blob;
  renderedAudio: RenderedMoroccanAudio;
  muxedViaFfmpeg: boolean;
  frameCount: number;
  durationSec: number;
}

/**
 * Exports a deterministic 30 fps H.264 video + 48 kHz OfflineAudioContext Foley WAV,
 * muxed cleanly via the server's FFmpeg endpoint (`/api/moroccan-kitchen/mux-ffmpeg`).
 *
 * Supports:
 *  - Full 45s kitchen timeline + auto-appended 4s MIDA express Outro (49s total, default ON)
 *  - Full 45s kitchen timeline without outro (when Auto-Append Outro is OFF)
 *  - Standalone 4s MIDA express Outro (`outroOnly: true`)
 * 100% watermark-free.
 */
export async function exportMoroccanKitchenAudioVideo(
  stage: MoroccanHeroStageHandle,
  options?: MoroccanExportOptions
): Promise<MoroccanExportResult> {
  const seed = options?.seed ?? 104729;
  const outroOnly = Boolean(options?.outroOnly);
  const fps = options?.fps ?? MOROCCAN_RENDER_FPS;
  const cameraOverride = options?.cameraOverride ?? 'auto';
  const signal = options?.signal;

  const checkAbort = () => {
    if (signal?.aborted) {
      throw new DOMException('Export cancelled', 'AbortError');
    }
  };

  const activeControls = sanitizeMoroccanStyleControls(
    options?.moroccanControls ?? stage.getMoroccanControls()
  );
  if (options?.moroccanControls) {
    stage.setMoroccanControls(activeControls);
  }
  if (options?.sceneOverrides) {
    stage.setSceneOverrides(options.sceneOverrides);
  }
  const effectiveAudioVol = options?.audioMuted
    ? 0
    : Math.max(0, Math.min(1.5, options?.masterVolume ?? 1.0));

  const mainDurationSec = outroOnly ? 0 : (options?.durationSec ?? MOROCCAN_TIMELINE_DURATION_SEC);
  const includeOutro = outroOnly || activeControls.autoAppendMidaOutro;
  const totalDurationSec = outroOnly
    ? MIDA_OUTRO_DURATION_SEC
    : mainDurationSec + (includeOutro ? MIDA_OUTRO_DURATION_SEC : 0);
  const totalFrames = Math.max(1, Math.round(totalDurationSec * fps));

  // Phase 1: Render deterministic 48 kHz OfflineAudioContext Foley WAV
  options?.onProgress?.({
    phase: 'audio',
    percent: 4,
    label: outroOnly
      ? 'Synthesizing 4s 48 kHz MIDA Outro Foley WAV...'
      : `Synthesizing ${Math.round(totalDurationSec)}s 48 kHz procedural Foley WAV...`,
  });
  const { wavBuffer, wavBlob, rendered } = outroOnly
    ? await renderMidaOutroFoleyWav(seed, effectiveAudioVol)
    : await renderMoroccanFoleyWav(
        seed,
        totalDurationSec,
        effectiveAudioVol,
        includeOutro ? mainDurationSec : undefined
      );
  checkAbort();

  // Check WebCodecs VideoEncoder support for frame-exact 30 fps encoding
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') {
    throw new Error(
      'WebCodecs VideoEncoder is unavailable in this browser. Use the WAV export or run `npm run render:agent -- --moroccan-kitchen`.'
    );
  }

  const srcCanvas = stage.renderer.domElement;
  const width = srcCanvas.width % 2 === 0 ? srcCanvas.width : srcCanvas.width - 1;
  const height = srcCanvas.height % 2 === 0 ? srcCanvas.height : srcCanvas.height - 1;

  const compositeCanvas = document.createElement('canvas');
  compositeCanvas.width = width;
  compositeCanvas.height = height;
  const ctx2d = compositeCanvas.getContext('2d');
  if (!ctx2d) {
    throw new Error('2D export composite canvas unavailable.');
  }

  // Snapshot canvas holding the final Moroccan kitchen counter frame for the 0.0s–1.2s tagine-lid corner wipe
  const wipeSourceCanvas = document.createElement('canvas');
  wipeSourceCanvas.width = width;
  wipeSourceCanvas.height = height;
  const wipeSourceCtx = wipeSourceCanvas.getContext('2d');

  // Initialize MIDA express 4s Outro renderer when needed
  const outroRenderer = includeOutro
    ? createMidaOutroRenderer({
        width,
        height,
        seed,
        logoDataUrl: activeControls.midaOutroLogoDataUrl ?? null,
      })
    : null;
  if (outroRenderer && activeControls.midaOutroLogoDataUrl) {
    await outroRenderer.setCustomLogoDataUrl(activeControls.midaOutroLogoDataUrl);
  }

  // Pick a supported H.264 AVC profile
  const candidateCodecs = ['avc1.640028', 'avc1.4d0028', 'avc1.42001f'];
  let chosenCodec = candidateCodecs[0];
  for (const codec of candidateCodecs) {
    const support = await VideoEncoder.isConfigSupported({
      codec,
      width,
      height,
      bitrate: 5_500_000,
      framerate: fps,
    });
    if (support.supported) {
      chosenCodec = codec;
      break;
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
    fastStart: 'in-memory',
  });

  let encodeError: Error | null = null;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => {
      muxer.addVideoChunk(chunk, meta);
    },
    error: (err) => {
      encodeError = err instanceof Error ? err : new Error(String(err));
    },
  });

  encoder.configure({
    codec: chosenCodec,
    width,
    height,
    bitrate: 5_500_000,
    framerate: fps,
    latencyMode: 'quality',
  });

  const prevTime = stage.getTimelineState()?.timeSec ?? 0;

  const moroccanChannel = CHANNEL_PRESETS['moroccan-kitchen-stopmo'];
  const moroccanEff = resolveEffectiveChannelConfig(
    moroccanChannel,
    createDefaultOverrideFromChannel(moroccanChannel)
  );
  const vfxOverride = options?.sceneOverrides?.vfx;

  const renderKitchenFrameToCanvas = (tSec: number, targetCtx: CanvasRenderingContext2D) => {
    stage.setTime(tSec, cameraOverride);
    targetCtx.drawImage(srcCanvas, 0, 0, width, height);

    const hud = resolveDemo45sRecipeOverlay(tSec);
    if (vfxOverride?.enabled) {
      drawVfxOverlayOnCanvas(
        targetCtx,
        width,
        height,
        vfxOverride.config,
        moroccanEff,
        hud.localProgress,
        tSec,
        seed,
        moroccanChannel,
        false
      );
    }

    drawRecipeShortsOverlayOnCanvas(
      targetCtx,
      { x: 0, y: 0, w: width, h: height },
      hud.overlay,
      hud.localTimeSec,
      hud.localProgress,
      {
        propAnchors: stage.getProjectedPropAnchors(),
        beatDurationSec: hud.beatDurationSec,
        showLeaderCallouts: activeControls.showLeaderCallouts,
        showHookAndTakeawayText: activeControls.showHookAndTakeawayText,
        showHeatTimerRing: activeControls.showHeatTimerRing,
        stepSnapFps: activeControls.stepSnapEnabled ? activeControls.stepSnapFps : fps,
      }
    );
  };

  try {
    // For standalone 4s Outro export, capture a clean sunlit Moroccan kitchen hero counter frame
    // so the 0.0s–1.2s tagine lid diagonal wipe visibly transitions from kitchen counter -> warm cream studio.
    if (outroOnly && wipeSourceCtx) {
      stage.setTime(41.5, 'hero_counter');
      wipeSourceCtx.drawImage(srcCanvas, 0, 0, width, height);
    }

    const mainFrameCount = outroOnly ? 0 : Math.round(mainDurationSec * fps);
    const frameDurUs = Math.round(1_000_000 / fps);

    for (let f = 0; f < totalFrames; f++) {
      checkAbort();
      if (encodeError) throw encodeError;

      const tSec = f / fps;

      if (!outroOnly && f < mainFrameCount) {
        renderKitchenFrameToCanvas(tSec, ctx2d);
        if (includeOutro && f === mainFrameCount - 1 && wipeSourceCtx) {
          wipeSourceCtx.drawImage(compositeCanvas, 0, 0, width, height);
        }
      } else if (outroRenderer) {
        const outroT = outroOnly ? tSec : Math.max(0, tSec - mainDurationSec);
        ctx2d.clearRect(0, 0, width, height);
        outroRenderer.compositeFrame(ctx2d, wipeSourceCanvas, outroT, {
          stepSnapEnabled: activeControls.stepSnapEnabled,
          stepSnapFps: activeControls.stepSnapFps,
          microJitterEnabled: activeControls.microJitterEnabled,
          microJitterMm: activeControls.microJitterMm,
        });
      }

      const vFrame = new VideoFrame(compositeCanvas, {
        timestamp: f * frameDurUs,
        duration: frameDurUs,
      });
      encoder.encode(vFrame, { keyFrame: f % (fps * 2) === 0 });
      vFrame.close();

      // Backpressure + UI yield every 6 frames
      if (encoder.encodeQueueSize > 8 || f % 6 === 0) {
        await new Promise((r) => setTimeout(r, 0));
      }

      if (f % 10 === 0 || f === totalFrames - 1) {
        const pct = 8 + Math.round(((f + 1) / totalFrames) * 78);
        options?.onProgress?.({
          phase: 'video',
          percent: pct,
          label: outroOnly
            ? `Rendering 4s MIDA Outro frame ${f + 1}/${totalFrames}...`
            : `Rendering 30 fps frame ${f + 1}/${totalFrames}...`,
        });
      }
    }

    await encoder.flush();
    if (encodeError) throw encodeError;
    muxer.finalize();
  } finally {
    try {
      encoder.close();
    } catch {
      // Ignore already closed
    }
    outroRenderer?.dispose();
    stage.setTime(prevTime, cameraOverride);
  }

  checkAbort();

  const videoBytes = new Uint8Array(target.buffer);
  const wavBytes = new Uint8Array(wavBuffer);

  // Phase 3: Mux 30 fps H.264 MP4 + 48 kHz procedural WAV via server FFmpeg endpoint
  options?.onProgress?.({
    phase: 'muxing',
    percent: 90,
    label: outroOnly
      ? 'Muxing 4s MIDA express Outro MP4 via FFmpeg...'
      : 'Muxing 30 fps video + 48 kHz WAV via FFmpeg...',
  });

  // Pack length-prefixed binary envelope: [uint32LE videoByteLen][videoBytes][wavBytes]
  const payload = new Uint8Array(4 + videoBytes.byteLength + wavBytes.byteLength);
  new DataView(payload.buffer).setUint32(0, videoBytes.byteLength, true);
  payload.set(videoBytes, 4);
  payload.set(wavBytes, 4 + videoBytes.byteLength);

  const response = await fetch('/api/moroccan-kitchen/mux-ffmpeg', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/octet-stream',
      'X-Requested-With': 'moroccan-kitchen-stopmo',
    },
    body: payload,
    signal,
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => 'FFmpeg mux failed');
    throw new Error(`FFmpeg mux error (${response.status}): ${errText}`);
  }

  const mp4Blob = await response.blob();
  options?.onProgress?.({
    phase: 'done',
    percent: 100,
    label: outroOnly
      ? 'Exported 4s MIDA express Outro MP4'
      : `Exported ${Math.round(totalDurationSec)}s Audio + Video MP4`,
  });

  return {
    mp4Blob,
    wavBlob,
    renderedAudio: rendered,
    muxedViaFfmpeg: true,
    frameCount: totalFrames,
    durationSec: totalDurationSec,
  };
}
