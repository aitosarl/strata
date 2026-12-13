import {
  SIJILMASA_CH1_FPS,
  SIJILMASA_CH1_TOTAL_FRAMES,
  type Phase1LookDevStage,
  type StagePlaybackMode,
} from './phase1LookDevStage';
import { PHASE4_FPS, PHASE4_TOTAL_FRAMES } from './phase4Timeline';
import {
  SIJILMASA_DLS60_TOTAL_FRAMES,
  SIJILMASA_DLS60_TRANSPORT_FPS,
  type SijilmasaCameraDynamics,
} from './scenes/sijilmasaDls60';
import { SIJILMASA_CH1_AUDIO_URL } from '../three/chapters/sijilmasaCh1Controller';
import { synthesizePhase5AudioMix } from './phase5AudioEngine';
import type { AspectFormat } from './cinemaFramingRig';

export type LookDevExportResolution = '720p' | '1080p';

export interface Phase5ExportOptions {
  resolution?: LookDevExportResolution;
  aspectMode?: AspectFormat;
  playbackMode?: StagePlaybackMode;
  /** Optional user-uploaded WAV/audio track decoded via AudioContext to mux directly into the MP4. */
  uploadedAudioBuffer?: AudioBuffer | null;
  /** Camera punch (0..2) and impact shake intensity (0..2) synced identically to 1080p MP4 render. */
  cameraDynamics?: Partial<SijilmasaCameraDynamics>;
}

export interface Phase5ExportProgress {
  phase: 'encoding_video' | 'encoding_audio' | 'muxing' | 'done';
  frame: number;
  totalFrames: number;
  percent: number;
}

export interface Phase5ExportResult {
  blob: Blob;
  filename: string;
  mimeType: string;
  width: number;
  height: number;
  totalFrames: number;
}

export function resolveLookDevExportDimensions(
  resolution: LookDevExportResolution,
  aspectMode: AspectFormat
): { width: number; height: number } {
  const is1080p = resolution === '1080p';
  if (aspectMode === '9:16') {
    return is1080p ? { width: 1080, height: 1920 } : { width: 720, height: 1280 };
  }
  return is1080p ? { width: 1920, height: 1080 } : { width: 1280, height: 720 };
}

/**
 * Resamples any uploaded AudioBuffer (mono/stereo, 44.1kHz/48kHz/etc.) into an exact
 * 48kHz stereo PCM pair padded or trimmed cleanly to `targetDurationSec`.
 */
async function normalizeAudioBufferToStereo48k(
  src: AudioBuffer,
  targetDurationSec: number
): Promise<{ left: Float32Array; right: Float32Array; sampleRate: number; numSamples: number }> {
  const targetRate = 48000;
  const numSamples = Math.max(targetRate, Math.ceil(targetDurationSec * targetRate));
  const offline = new OfflineAudioContext(2, numSamples, targetRate);
  const srcNode = offline.createBufferSource();
  srcNode.buffer = src;
  srcNode.connect(offline.destination);
  srcNode.start(0);
  const rendered = await offline.startRendering();
  const left = rendered.getChannelData(0);
  const right = rendered.numberOfChannels > 1 ? rendered.getChannelData(1) : left;
  return { left, right, sampleRate: targetRate, numSamples: rendered.length };
}

/**
 * Phase 5 & Sijilmasa 83s Deterministic In-Browser H.264 MP4 Exporter
 * (WebCodecs `avc1.640032` Level 5.0 + `mp4-muxer`).
 *
 * - Supports `720p` (`1280×720` / `720×1280`) and `1080p Full HD` (`1920×1080` / `1080×1920`).
 * - Muxes direct uploaded WAV audio (or synthesized Phase 5 SFX) as 48kHz stereo AAC (`mp4a.40.2`).
 * - Honors all active per-shot camera moves, move speeds, and transitions.
 */
export async function exportPhase5SequenceVideo(
  stage: Phase1LookDevStage,
  onProgress?: (p: Phase5ExportProgress) => void,
  options?: Phase5ExportOptions
): Promise<Phase5ExportResult> {
  const prevMode = stage.getPlaybackMode();
  const prevAspect = stage.getAspectMode();
  const targetMode: StagePlaybackMode =
    options?.playbackMode ??
    (prevMode === 'sijilmasa_ch1'
      ? 'sijilmasa_ch1'
      : prevMode === 'sijilmasa_dls60'
        ? 'sijilmasa_dls60'
        : 'sequence');
  const targetAspect: AspectFormat = options?.aspectMode ?? prevAspect;
  const resolution: LookDevExportResolution = options?.resolution ?? '1080p';
  const uploadedAudioBuffer = options?.uploadedAudioBuffer ?? null;
  const is1080p = resolution === '1080p';
  const { width, height } = resolveLookDevExportDimensions(resolution, targetAspect);

  const isSijilmasaDls = targetMode === 'sijilmasa_dls60';
  const isSijilmasaCh1 = targetMode === 'sijilmasa_ch1';
  const fps = isSijilmasaCh1
    ? SIJILMASA_CH1_FPS
    : isSijilmasaDls
      ? SIJILMASA_DLS60_TRANSPORT_FPS
      : PHASE4_FPS;
  const totalFrames =
    (isSijilmasaCh1
      ? SIJILMASA_CH1_TOTAL_FRAMES
      : isSijilmasaDls
        ? SIJILMASA_DLS60_TOTAL_FRAMES
        : PHASE4_TOTAL_FRAMES) + 1;
  const durationSec = totalFrames / fps;
  const fileStem = isSijilmasaCh1
    ? 'sijilmasa_ch1_sc01_sc05'
    : isSijilmasaDls
      ? 'sijilmasa_83s'
      : 'ligne_claire_phase5';

  stage.setAspectMode(targetAspect);
  stage.setPlaybackMode(targetMode);
  if (options?.cameraDynamics) {
    stage.setSijilmasaCameraDynamics(options.cameraDynamics);
  }
  stage.setExplicitRenderResolution(width, height);

  const srcCanvas = stage.renderer.domElement;
  const copyCanvas = document.createElement('canvas');
  copyCanvas.width = width;
  copyCanvas.height = height;
  const copyCtx = copyCanvas.getContext('2d');
  if (!copyCtx) {
    stage.handleResize();
    stage.setAspectMode(prevAspect);
    stage.setPlaybackMode(prevMode);
    throw new Error('Could not initialize 2D capture context for MP4 export.');
  }

  const restoreStage = () => {
    stage.setAspectMode(prevAspect);
    stage.setPlaybackMode(prevMode);
    stage.handleResize();
  };

  const hasWebCodecs =
    typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined';

  if (hasWebCodecs) {
    try {
      const { ArrayBufferTarget, Muxer } = await import('mp4-muxer');
      const target = new ArrayBufferTarget();
      const wantsAudio = uploadedAudioBuffer != null || !isSijilmasaDls;
      const canEncodeAudio =
        wantsAudio && typeof AudioEncoder !== 'undefined' && typeof AudioData !== 'undefined';

      const muxer = new Muxer({
        target,
        video: {
          codec: 'avc',
          width,
          height,
        },
        ...(canEncodeAudio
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
        codec: 'avc1.640032', // H.264 High Profile Level 5.0 (supports 1080x1920 & 1920x1080 cleanly)
        width,
        height,
        bitrate: is1080p ? 12_000_000 : 7_000_000,
        framerate: fps,
      });

      const frameDurationUs = Math.round(1_000_000 / fps);
      for (let f = 0; f < totalFrames; f++) {
        if (encodeError) throw encodeError;
        stage.stepFrame(f);
        copyCtx.drawImage(srcCanvas, 0, 0, width, height);
        const vf = new VideoFrame(copyCanvas, {
          timestamp: f * frameDurationUs,
          duration: frameDurationUs,
        });
        videoEncoder.encode(vf, { keyFrame: f % (fps * 2) === 0 });
        vf.close();

        if (f % 4 === 0 || f === totalFrames - 1) {
          onProgress?.({
            phase: 'encoding_video',
            frame: f + 1,
            totalFrames,
            percent: Math.round(((f + 1) / totalFrames) * (canEncodeAudio ? 88 : 96)),
          });
          await new Promise<void>((r) => setTimeout(r, 0));
        }
      }

      await videoEncoder.flush();
      videoEncoder.close();

      if (canEncodeAudio) {
        onProgress?.({
          phase: 'encoding_audio',
          frame: totalFrames,
          totalFrames,
          percent: 92,
        });
        let mix: { left: Float32Array; right: Float32Array; sampleRate: number; numSamples: number };
        if (uploadedAudioBuffer) {
          mix = await normalizeAudioBufferToStereo48k(uploadedAudioBuffer, durationSec);
        } else if (isSijilmasaCh1) {
          const resp = await fetch(SIJILMASA_CH1_AUDIO_URL);
          if (resp.ok) {
            const rawBytes = await resp.arrayBuffer();
            const decodeCtx = new OfflineAudioContext(2, 48000, 48000);
            const decoded = await decodeCtx.decodeAudioData(rawBytes);
            mix = await normalizeAudioBufferToStereo48k(decoded, durationSec);
          } else {
            mix = synthesizePhase5AudioMix(48000, 158205);
          }
        } else {
          mix = synthesizePhase5AudioMix(48000, 158205);
        }

        const audioEncoder = new AudioEncoder({
          output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
          error: (err) => {
            encodeError = err instanceof Error ? err : new Error(String(err));
          },
        });
        audioEncoder.configure({
          codec: 'mp4a.40.2',
          numberOfChannels: 2,
          sampleRate: mix.sampleRate,
          bitrate: 192_000,
        });

        const chunkSamples = 4096;
        for (let offset = 0; offset < mix.numSamples; offset += chunkSamples) {
          const count = Math.min(chunkSamples, mix.numSamples - offset);
          const planar = new Float32Array(count * 2);
          planar.set(mix.left.subarray(offset, offset + count), 0);
          planar.set(mix.right.subarray(offset, offset + count), count);
          const ad = new AudioData({
            format: 'f32-planar',
            sampleRate: mix.sampleRate,
            numberOfFrames: count,
            numberOfChannels: 2,
            timestamp: Math.round((offset / mix.sampleRate) * 1_000_000),
            data: planar,
          });
          audioEncoder.encode(ad);
          ad.close();
        }
        await audioEncoder.flush();
        audioEncoder.close();
      }

      onProgress?.({ phase: 'muxing', frame: totalFrames, totalFrames, percent: 98 });
      muxer.finalize();
      restoreStage();

      const blob = new Blob([target.buffer], { type: 'video/mp4' });
      onProgress?.({ phase: 'done', frame: totalFrames, totalFrames, percent: 100 });
      return {
        blob,
        filename: `${fileStem}_${width}x${height}_${resolution}_${fps}fps.mp4`,
        mimeType: 'video/mp4',
        width,
        height,
        totalFrames,
      };
    } catch {
      // Fall through cleanly to MediaRecorder fallback if WebCodecs profile unsupported
    }
  }

  // Fallback: CanvasCapture MediaRecorder WebM
  const stream = copyCanvas.captureStream(fps);
  const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
    ? 'video/webm;codecs=vp9'
    : 'video/webm';
  const recorder = new MediaRecorder(stream, {
    mimeType,
    videoBitsPerSecond: is1080p ? 12_000_000 : 7_000_000,
  });
  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data.size > 0) chunks.push(ev.data);
  };
  const stopped = new Promise<void>((resolve) => {
    recorder.onstop = () => resolve();
  });
  recorder.start();

  try {
    for (let f = 0; f < totalFrames; f++) {
      stage.stepFrame(f);
      copyCtx.drawImage(srcCanvas, 0, 0, width, height);
      onProgress?.({
        phase: 'encoding_video',
        frame: f + 1,
        totalFrames,
        percent: Math.round(((f + 1) / totalFrames) * 95),
      });
      await new Promise<void>((r) => setTimeout(r, Math.round(1000 / fps)));
    }
  } finally {
    recorder.stop();
    await stopped;
    restoreStage();
  }

  onProgress?.({ phase: 'done', frame: totalFrames, totalFrames, percent: 100 });
  return {
    blob: new Blob(chunks, { type: mimeType }),
    filename: `${fileStem}_${width}x${height}_${resolution}_${fps}fps.webm`,
    mimeType,
    width,
    height,
    totalFrames,
  };
}
