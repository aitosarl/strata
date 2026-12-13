import type {
  ChannelPreset,
  SceneInspectorOverrides,
  StyleOverrideState,
  UniversalTimeline,
  ViewportOptions,
} from '../types/story3d';
import { resolveEffectiveChannelConfig } from './channelPresets';
import { resolveBeatVfx } from './sceneConfigResolvers';
import { drawVfxOverlayOnCanvas } from './vfxOverlayRenderer';
import { findBeatIndexAtTime, getTimelineDurationSec } from '../data/scriptLibrary';
import type { StoryStage3D } from './StoryStage3D';
import { renderOfflineAudioTrack } from '../engine/audioSynth';
import type { BeatSpec, TimelineManifest } from '../types/engine';
import { clamp } from '../ink_engine/prng';
import { isCulinaryPropKind } from '../styles/moroccan-kitchen-stopmo/propEngine';
import { drawRecipeShortsOverlayOnCanvas } from '../styles/moroccan-kitchen-stopmo/recipeOverlayHud';
import { sanitizeMoroccanStyleControls } from '../styles/moroccan-kitchen-stopmo/controls';
import {
  createMidaOutroRenderer,
  MIDA_OUTRO_DURATION_SEC,
  MIDA_OUTRO_LOGO_SNAP_SEC,
} from '../styles/moroccan-kitchen-stopmo/midaOutro';
import {
  buildCaptionCuesFromTimeline,
  sanitizeCaptionStyle,
} from '../captions/captionStyle';
import { renderCaptions2d } from '../captions/renderCaptions2d';
import { sanitizeRelitLookConfig } from '../styles/relit-chiaroscuro/lookDevConfig';
import {
  applySaharaMoodOverride,
  getFlowSequenceDurationSec,
  resolveFlowSequenceAtTime,
  sanitizeSaharaConfig,
} from '../styles/sahara-nocturne/moodPresets';

export interface Export3DProgress {
  phase: 'audio' | 'encoding' | 'muxing' | 'done';
  frame: number;
  totalFrames: number;
  percent: number;
}

/** Burns the clean beginner cooking rule corner badge onto the 2D export composite canvas. */
function drawBeginnerRuleOverlayOnCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  ruleText: string
): void {
  const trimmed = ruleText.trim();
  if (!trimmed) return;
  const isVertical = height > width;
  const fontSize = Math.round(isVertical ? width * 0.03 : height * 0.028);
  const padX = Math.round(fontSize * 0.85);
  const padY = Math.round(fontSize * 0.52);

  ctx.save();
  ctx.font = `600 ${fontSize}px Inter, system-ui, -apple-system, sans-serif`;
  const textW = ctx.measureText(trimmed).width;
  const boxW = Math.min(width * 0.88, textW + padX * 2);
  const boxH = fontSize + padY * 2;
  const boxX = Math.round(width * 0.06);
  const boxY = Math.round(height * 0.055);

  ctx.fillStyle = 'rgba(20, 15, 11, 0.88)';
  ctx.strokeStyle = 'rgba(232, 155, 60, 0.55)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(boxX, boxY, boxW, boxH, 10);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#F7EFE2';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText(trimmed, boxX + padX, boxY + boxH * 0.52, boxW - padX * 2);
  ctx.restore();
}

/** Derives deterministic, event-driven kitchen Foley cues for a culinary timeline beat. */
function buildCulinaryAudioCuesForBeat(
  beat: UniversalTimeline['timeline'][number],
  beatIndex: number,
  totalBeats: number
): BeatSpec['audioCues'] {
  const dur = Math.max(0.5, beat.endSec - beat.startSec);
  const propKinds = new Set(beat.props.map((p) => p.kind));
  const text = `${beat.title} ${beat.shotLabel} ${beat.caption.join(' ')}`.toLowerCase();
  const cues: BeatSpec['audioCues'] = [];

  // Explicit Recipe-to-Video stage binding takes top priority for deterministic Auto-SFX
  if (beat.recipeStage === 'prep') {
    const startT = Math.min(0.25, dur * 0.1);
    const endT = Math.max(startT + 0.4, dur - 0.35);
    const step = Math.max(0.32, (endT - startT) / 7);
    let idx = 0;
    for (let t = startT; t <= endT && idx < 10; t += step, idx++) {
      cues.push({
        offsetSec: Number((Math.floor(t * 12) / 12).toFixed(3)),
        type: 'wood_pop',
        pan: idx % 2 === 0 ? -0.18 : 0.18,
        gain: 0.86,
      });
    }
    return cues;
  }

  if (beat.recipeStage === 'oil_base') {
    cues.push({
      offsetSec: Math.min(0.2, dur * 0.08),
      type: 'oil_glug',
      durationSec: Math.min(2.2, Math.max(0.75, dur * 0.5)),
      gain: 0.92,
    });
    cues.push({
      offsetSec: Math.min(0.45, dur * 0.2),
      type: 'sizzle_bed',
      durationSec: Math.max(0.7, dur - 0.45),
      gain: 1.0,
    });
    return cues;
  }

  if (beat.recipeStage === 'cook_simmer') {
    cues.push({ offsetSec: Math.min(0.15, dur * 0.08), type: 'clay_clink', gain: 0.9 });
    cues.push({
      offsetSec: Math.min(0.18, dur * 0.1),
      type: 'sizzle_bed',
      durationSec: Math.max(0.8, dur - 0.25),
      duckAtSec: Math.min(0.4, dur * 0.18),
      duckDb: -8,
      gain: 1.0,
    });
    const startT = Math.min(0.5, dur * 0.18);
    const endT = Math.max(startT + 0.4, dur - 0.35);
    const step = Math.max(0.48, (endT - startT) / 6);
    let idx = 0;
    for (let t = startT; t <= endT && idx < 8; t += step, idx++) {
      cues.push({
        offsetSec: Number((Math.floor(t * 12) / 12).toFixed(3)),
        type: 'bubble_pop',
        pan: ((idx % 3) - 1) * 0.15,
        gain: 0.88,
      });
    }
    return cues;
  }

  if (beat.recipeStage === 'garnish_serve') {
    cues.push({ offsetSec: Math.min(0.18, dur * 0.1), type: 'clay_clink', gain: 0.95 });
    cues.push({ offsetSec: Math.min(0.75, dur * 0.32), type: 'herb_chime', gain: 0.92 });
    return cues;
  }

  // Fallback inference for general culinary timelines without explicit recipeStage
  // 1. Terracotta clay_clink on lid pop / lid seat / ceramic spice bowl placement / opening or closing beats
  if (
    beatIndex === 0 ||
    beatIndex === totalBeats - 1 ||
    propKinds.has('tagine') ||
    propKinds.has('tagine_cutaway') ||
    propKinds.has('ceramic_spice_bowl') ||
    propKinds.has('spice_pinch_bowl') ||
    /(lid|tagine|pop|seat|open|close|bowl)/.test(text)
  ) {
    cues.push({ offsetSec: Math.min(0.2, dur * 0.15), type: 'clay_clink', gain: 0.95 });
  }

  // 2. Stepped 12fps wood_pop on board prep / diced onion / meatball / spice bowl snaps
  if (
    propKinds.has('diced_onion') ||
    propKinds.has('diced_tomato') ||
    propKinds.has('diced_garlic') ||
    propKinds.has('kefta_meatballs') ||
    propKinds.has('ceramic_spice_bowl') ||
    propKinds.has('spice_pinch_bowl') ||
    propKinds.has('cutting_board') ||
    propKinds.has('whole_onion') ||
    /(dice|chop|board|prep|onion|kefta|meatball|grid|spice|cumin|paprika)/.test(text)
  ) {
    const startT = Math.min(0.45, dur * 0.12);
    const endT = Math.max(startT + 0.5, dur - 0.45);
    const step = Math.max(0.42, (endT - startT) / 10);
    let idx = 0;
    for (let t = startT; t <= endT && idx < 12; t += step, idx++) {
      cues.push({
        offsetSec: Number((Math.floor(t * 12) / 12).toFixed(3)),
        type: 'wood_pop',
        pan: idx % 2 === 0 ? -0.18 : 0.18,
        gain: 0.82,
      });
    }
  }

  // 3. Resonant oil_glug sweep when pouring oil
  if (propKinds.has('olive_oil_pour') || /(oil|pour|drizzle|glug)/.test(text)) {
    cues.push({
      offsetSec: Math.min(0.45, dur * 0.12),
      type: 'oil_glug',
      durationSec: Math.min(2.5, Math.max(0.75, dur * 0.35)),
      gain: 0.9,
    });
  }

  // 4. High-pass sizzle_bed (>2.5kHz at -18dB), ducked -8dB on lid cutaway close
  if (
    propKinds.has('simmering_broth') ||
    propKinds.has('tagine_cutaway') ||
    propKinds.has('olive_oil_pour') ||
    propKinds.has('glossy_eggs') ||
    /(sizzle|simmer|broth|cutaway|boil|cook|egg)/.test(text)
  ) {
    const isLidClosed = propKinds.has('tagine_cutaway') || /(cutaway|lid|simmer)/.test(text);
    cues.push({
      offsetSec: Math.min(0.25, dur * 0.08),
      type: 'sizzle_bed',
      durationSec: Math.max(0.8, dur - 0.3),
      ...(isLidClosed ? { duckAtSec: Math.min(0.8, dur * 0.2), duckDb: -8 } : {}),
      gain: 1.0,
    });
  }

  // 5. Dampened bubble_pop pulses during simmer / broth beats
  if (
    propKinds.has('simmering_broth') ||
    propKinds.has('tagine_cutaway') ||
    /(simmer|bubble|broth|poach)/.test(text)
  ) {
    const startT = Math.min(0.9, dur * 0.2);
    const endT = Math.max(startT + 0.5, dur - 0.6);
    const step = Math.max(0.75, (endT - startT) / 8);
    let idx = 0;
    for (let t = startT; t <= endT && idx < 10; t += step, idx++) {
      cues.push({
        offsetSec: Number((Math.floor(t * 12) / 12).toFixed(3)),
        type: 'bubble_pop',
        pan: ((idx % 3) - 1) * 0.14,
        gain: 0.85,
      });
    }
  }

  // 6. Finishing herb_chime & scatter rustle on garnish / finale beats
  if (
    propKinds.has('spice_garnish') ||
    beatIndex === totalBeats - 1 ||
    /(cilantro|herb|garnish|spice|finish|serve)/.test(text)
  ) {
    cues.push({
      offsetSec: Math.min(1.0, dur * 0.25),
      type: 'herb_chime',
      gain: 0.88,
    });
  }

  return cues;
}

/** Synthesizes a matching procedural audio manifest from any UniversalTimeline. */
export function buildProceduralAudioManifestFrom3D(
  timeline: UniversalTimeline,
  appendMidaOutro = false
): TimelineManifest {
  const isCulinaryTimeline =
    timeline.recommendedChannel === 'moroccan-kitchen-stopmo' ||
    timeline.styleId === 'moroccan-kitchen-stopmo' ||
    timeline.timeline.some((b) => b.props.some((p) => isCulinaryPropKind(p.kind)));

  const beats: BeatSpec[] = timeline.timeline.map((b, idx) => ({
    id: b.id,
    title: b.title,
    startSec: b.startSec,
    durationSec: Math.max(0.5, b.endSec - b.startSec),
    environment: 'canal_bridge',
    lightingPreset: 'navy_night',
    weather: {
      rainIntensity: isCulinaryTimeline ? 0.0 : 0.3,
      windAngleDeg: -10,
      fogDensity: isCulinaryTimeline ? 0.0 : 0.35,
    },
    camera: {
      move: 'ease_pan',
      startX: 0,
      endX: 0,
      startY: 0,
      endY: 0,
      startZoom: 1,
      endZoom: 1,
      tiltDeg: 0,
      shakeIntensity: 0,
      focalPlane: 1,
      dofBlurPx: 0,
    },
    transitionIn: { type: 'none', durationSec: 0 },
    characters: [],
    caption: { text: b.caption[0] ?? '', emphasis: b.highlightWords ?? [] },
    audioCues: isCulinaryTimeline
      ? buildCulinaryAudioCuesForBeat(b, idx, timeline.timeline.length)
      : idx === 0
      ? [
          { offsetSec: 0.05, type: 'chord_sting' },
          { offsetSec: 0.95, type: 'bass_pulse' },
        ]
      : idx === 1
      ? [
          { offsetSec: 0.05, type: 'whip_whoosh' },
          { offsetSec: 0.5, type: 'footsteps' },
        ]
      : idx === 2
      ? [
          { offsetSec: 0.05, type: 'bass_pulse' },
          { offsetSec: 0.55, type: 'lighter_click' },
        ]
      : idx === 3
      ? [
          { offsetSec: 0.05, type: 'tram_bell' },
          { offsetSec: 0.6, type: 'footsteps' },
        ]
      : [
          { offsetSec: 0.08, type: 'chord_sting' },
          { offsetSec: 1.0, type: 'bass_pulse' },
        ],
  }));

  if (appendMidaOutro) {
    beats.push({
      id: 'mida-express-outro',
      title: 'MIDA express Outro',
      startSec: getTimelineDurationSec(timeline),
      durationSec: MIDA_OUTRO_DURATION_SEC,
      environment: 'canal_bridge',
      lightingPreset: 'navy_night',
      weather: { rainIntensity: 0, windAngleDeg: 0, fogDensity: 0 },
      camera: {
        move: 'ease_pan',
        startX: 0,
        endX: 0,
        startY: 0,
        endY: 0,
        startZoom: 1,
        endZoom: 1,
        tiltDeg: 0,
        shakeIntensity: 0,
        focalPlane: 1,
        dofBlurPx: 0,
      },
      transitionIn: { type: 'none', durationSec: 0 },
      characters: [],
      caption: { text: '', emphasis: [] },
      audioCues: [
        {
          offsetSec: MIDA_OUTRO_LOGO_SNAP_SEC,
          type: 'clay_clink',
          pan: 0,
          gain: 1.0,
        },
      ],
    });
  }

  return {
    title: timeline.title,
    subtitle: timeline.subtitle,
    fps: timeline.fps,
    aspectRatio: isCulinaryTimeline ? '9:16' : '16:9',
    audio: isCulinaryTimeline
      ? {
          bpm: 90,
          masterGain: 0.9,
          rainLevel: 0.0,
          scoreLevel: 0.0,
          foleyLevel: 0.92,
        }
      : {
          bpm: 94,
          masterGain: 0.78,
          rainLevel: timeline.recommendedChannel === 'bright_explainer' ? 0.08 : 0.3,
          scoreLevel: 0.54,
          foleyLevel: 0.68,
        },
    beats,
  };
}

/**
 * Deterministic Offline Multi-Channel 3D-to-MP4 Video Exporter.
 * Renders every frame synchronously from Three.js, applies deterministic VFX overlays,
 * burns in the active channel's 2-5 word micro-caption style, and muxes procedural WebAudio.
 */
export async function export3DStoryVideo(
  stage: StoryStage3D,
  timeline: UniversalTimeline,
  channel: ChannelPreset,
  styleOverride: StyleOverrideState,
  sceneOverrides: SceneInspectorOverrides,
  viewportOptions: ViewportOptions,
  onProgress: (p: Export3DProgress) => void
): Promise<{ blob: Blob; filename: string }> {
  const fps = timeline.fps || 24;
  const activeSequence = [...(viewportOptions.flowSceneSequence ?? [])].sort(
    (a, b) => a.startSec - b.startSec
  );
  const savedPacks = viewportOptions.savedFlowPacks ?? [];
  const seqDurationSec = getFlowSequenceDurationSec(activeSequence);
  const mainSec = Math.max(getTimelineDurationSec(timeline), seqDurationSec);
  const mCtrl = sanitizeMoroccanStyleControls(viewportOptions.moroccanControls);
  const isMoroccanExport =
    channel.id === 'moroccan-kitchen-stopmo' || timeline.styleId === 'moroccan-kitchen-stopmo';
  const appendMidaOutro = isMoroccanExport && mCtrl.autoAppendMidaOutro;
  const totalSec = mainSec + (appendMidaOutro ? MIDA_OUTRO_DURATION_SEC : 0);
  const mainFrames = Math.max(1, Math.ceil(mainSec * fps));
  const totalFrames = Math.max(1, Math.ceil(totalSec * fps));
  const isVertical = viewportOptions.frameGuide === '9:16';
  const resolution = viewportOptions.exportResolution ?? '1080p';
  const is1080p = resolution === '1080p';
  const width = isVertical ? (is1080p ? 1080 : 720) : is1080p ? 1920 : 1280;
  const height = isVertical ? (is1080p ? 1920 : 1280) : is1080p ? 1080 : 720;

  const eff = resolveEffectiveChannelConfig(channel, styleOverride);

  // Build and preload every isolated THREE.Group in sequenceGroups BEFORE frame 0 so
  // scene cuts at 12s, 22s, 48s switch cleanly with zero frame hitch during MP4 export.
  if (eff.styleMode === 'sahara-nocturne') {
    await stage.preloadSceneSequenceForExport(
      activeSequence,
      savedPacks,
      viewportOptions.activeFlowPack
    );
  }

  const compCanvas = document.createElement('canvas');
  compCanvas.width = width;
  compCanvas.height = height;
  const ctx = compCanvas.getContext('2d');
  if (!ctx) throw new Error('Could not create 2D composite export canvas.');

  const lastKitchenCanvas = appendMidaOutro ? document.createElement('canvas') : null;
  if (lastKitchenCanvas) {
    lastKitchenCanvas.width = width;
    lastKitchenCanvas.height = height;
  }
  const lastKitchenCtx = lastKitchenCanvas?.getContext('2d') ?? null;

  const outroRenderer = appendMidaOutro
    ? createMidaOutroRenderer({
        width,
        height,
        seed: timeline.seed,
        logoDataUrl: mCtrl.midaOutroLogoDataUrl ?? null,
      })
    : null;
  if (outroRenderer && mCtrl.midaOutroLogoDataUrl) {
    await outroRenderer.setCustomLogoDataUrl(mCtrl.midaOutroLogoDataUrl);
  }

  const slug =
    `${channel.id}-${timeline.id}`
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'short-3d';

  const resolvedCaptionStyle = sanitizeCaptionStyle(viewportOptions.captionStyle);
  const effectiveCaptionStyle = {
    ...resolvedCaptionStyle,
    enabled: resolvedCaptionStyle.enabled && viewportOptions.showCaptions,
  };
  const resolvedCaptionCues =
    viewportOptions.captionCues && viewportOptions.captionCues.length > 0
      ? viewportOptions.captionCues
      : buildCaptionCuesFromTimeline(timeline);
  const resolvedRelitLook =
    eff.styleMode === 'relit-chiaroscuro'
      ? sanitizeRelitLookConfig(viewportOptions.relitLook)
      : null;
  const resolvedSaharaConfig =
    eff.styleMode === 'sahara-nocturne'
      ? sanitizeSaharaConfig(viewportOptions.saharaConfig)
      : null;

  const compositeFrame = (webglCanvas: HTMLCanvasElement, tSec: number) => {
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(webglCanvas, 0, 0, width, height);

    const bIdx = findBeatIndexAtTime(timeline, tSec);
    if (bIdx >= 0) {
      const beat = timeline.timeline[bIdx];
      const dur = Math.max(0.001, beat.endSec - beat.startSec);
      const localU = clamp((tSec - beat.startSec) / dur, 0, 1);
      const resolvedVfx = resolveBeatVfx(beat, sceneOverrides);
      const seqSlice =
        activeSequence.length > 0 ? resolveFlowSequenceAtTime(activeSequence, tSec) : null;
      const frameSaharaConfig =
        resolvedSaharaConfig && seqSlice
          ? applySaharaMoodOverride(resolvedSaharaConfig, seqSlice.item.mood)
          : resolvedSaharaConfig;

      drawVfxOverlayOnCanvas(
        ctx,
        width,
        height,
        resolvedVfx,
        eff,
        localU,
        tSec,
        timeline.seed,
        channel,
        false,
        resolvedRelitLook,
        frameSaharaConfig
      );

      if (beat.recipeOverlay) {
        const propAnchors =
          beat.recipeOverlay.kind === 'ingredient_pills'
            ? stage.getVisiblePropScreenAnchors()
            : {};
        drawRecipeShortsOverlayOnCanvas(
          ctx,
          { x: 0, y: 0, w: width, h: height },
          beat.recipeOverlay,
          tSec - beat.startSec,
          localU,
          {
            propAnchors,
            beatDurationSec: dur,
            showLeaderCallouts: mCtrl.showLeaderCallouts,
            showHookAndTakeawayText: mCtrl.showHookAndTakeawayText,
            showHeatTimerRing: mCtrl.showHeatTimerRing,
            stepSnapFps: mCtrl.stepSnapEnabled ? mCtrl.stepSnapFps : fps,
          }
        );
      } else {
        if (effectiveCaptionStyle.enabled) {
          renderCaptions2d(ctx, width, height, tSec, resolvedCaptionCues, effectiveCaptionStyle);
        }

        if (beat.beginnerRule) {
          drawBeginnerRuleOverlayOnCanvas(ctx, width, height, beat.beginnerRule);
        }
      }
    }
  };

  const supportsWebCodecs =
    typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined';

  if (supportsWebCodecs) {
    onProgress({ phase: 'audio', frame: 0, totalFrames, percent: 4 });
    let audioBuffer: AudioBuffer | null = null;
    try {
      if (viewportOptions.uploadedAudioBuffer) {
        const targetSamples = Math.max(48000, Math.ceil(totalSec * 48000));
        const offline = new OfflineAudioContext(2, targetSamples, 48000);
        const srcNode = offline.createBufferSource();
        srcNode.buffer = viewportOptions.uploadedAudioBuffer;
        srcNode.connect(offline.destination);
        srcNode.start(0);
        audioBuffer = await offline.startRendering();
      } else {
        const audioManifest = buildProceduralAudioManifestFrom3D(timeline, appendMidaOutro);
        const effectiveVol = viewportOptions.audioMuted
          ? 0
          : clamp(viewportOptions.masterVolume ?? 1.0, 0, 1.5);
        audioManifest.audio.masterGain = Number(
          (audioManifest.audio.masterGain * effectiveVol).toFixed(4)
        );
        audioBuffer = await renderOfflineAudioTrack(audioManifest, timeline.seed, 48000);
      }
    } catch {
      audioBuffer = null;
    }

    let useAudioTrack = false;
    if (audioBuffer && typeof AudioEncoder !== 'undefined' && typeof AudioData !== 'undefined') {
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

    const { Muxer, ArrayBufferTarget } = await import('mp4-muxer');
    const target = new ArrayBufferTarget();
    const muxer = new Muxer({
      target,
      video: { codec: 'avc', width, height },
      ...(useAudioTrack
        ? { audio: { codec: 'aac', numberOfChannels: 2, sampleRate: 48000 } }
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
      codec: 'avc1.640032',
      width,
      height,
      bitrate: is1080p ? 12_000_000 : 7_000_000,
      framerate: fps,
    });

    let restoreFn: (() => void) | null = null;

    try {
      for (let f = 0; f < totalFrames; f++) {
        if (encodeError) throw encodeError;
        const tSec = f / fps;
        if (f < mainFrames) {
          const webglCanvas = stage.renderImmediateForExport(
            tSec,
            timeline,
            channel,
            styleOverride,
            sceneOverrides,
            width,
            height,
            viewportOptions.pointCloud,
            viewportOptions.moroccanControls,
            viewportOptions.activeFlowPack,
            resolvedRelitLook,
            resolvedSaharaConfig,
            activeSequence,
            savedPacks
          );
          if (webglCanvas.__restoreAfterCopy) {
            restoreFn = webglCanvas.__restoreAfterCopy;
          }

          compositeFrame(webglCanvas, tSec);
          if (appendMidaOutro && f === mainFrames - 1 && lastKitchenCtx) {
            lastKitchenCtx.drawImage(compCanvas, 0, 0, width, height);
          }
        } else if (outroRenderer) {
          const outroT = Math.max(0, tSec - mainSec);
          ctx.clearRect(0, 0, width, height);
          outroRenderer.compositeFrame(ctx, lastKitchenCanvas, outroT, {
            stepSnapEnabled: mCtrl.stepSnapEnabled,
            stepSnapFps: mCtrl.stepSnapFps,
            microJitterEnabled: mCtrl.microJitterEnabled,
            microJitterMm: mCtrl.microJitterMm,
          });
        }

        const frame = new VideoFrame(compCanvas, {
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
          await new Promise((r) => setTimeout(r, 0));
        }
      }
    } finally {
      outroRenderer?.dispose();
      restoreFn?.();
    }

    await videoEncoder.flush();
    videoEncoder.close();

    if (useAudioTrack && audioBuffer) {
      onProgress({ phase: 'muxing', frame: totalFrames, totalFrames, percent: 94 });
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
      filename: `${slug}-${isVertical ? '9x16' : '16x9'}-${resolution}.mp4`,
    };
  }

  // Fallback WebM capture
  const stream = compCanvas.captureStream(fps);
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
  let restoreFn: (() => void) | null = null;
  try {
    for (let f = 0; f < totalFrames; f++) {
      const tSec = f / fps;
      if (f < mainFrames) {
        const webglCanvas = stage.renderImmediateForExport(
          tSec,
          timeline,
          channel,
          styleOverride,
          sceneOverrides,
          width,
          height,
          viewportOptions.pointCloud,
          viewportOptions.moroccanControls,
          viewportOptions.activeFlowPack,
          resolvedRelitLook,
          resolvedSaharaConfig,
          activeSequence,
          savedPacks
        );
        if (webglCanvas.__restoreAfterCopy) restoreFn = webglCanvas.__restoreAfterCopy;
        compositeFrame(webglCanvas, tSec);
        if (appendMidaOutro && f === mainFrames - 1 && lastKitchenCtx) {
          lastKitchenCtx.drawImage(compCanvas, 0, 0, width, height);
        }
      } else if (outroRenderer) {
        const outroT = Math.max(0, tSec - mainSec);
        ctx.clearRect(0, 0, width, height);
        outroRenderer.compositeFrame(ctx, lastKitchenCanvas, outroT, {
          stepSnapEnabled: mCtrl.stepSnapEnabled,
          stepSnapFps: mCtrl.stepSnapFps,
          microJitterEnabled: mCtrl.microJitterEnabled,
          microJitterMm: mCtrl.microJitterMm,
        });
      }
      onProgress({
        phase: 'encoding',
        frame: f + 1,
        totalFrames,
        percent: Math.round(((f + 1) / totalFrames) * 98),
      });
      await new Promise((r) => setTimeout(r, 1000 / fps));
    }
  } finally {
    outroRenderer?.dispose();
    restoreFn?.();
  }
  recorder.stop();
  const blob = await donePromise;
  onProgress({ phase: 'done', frame: totalFrames, totalFrames, percent: 100 });
  return { blob, filename: `${slug}.webm` };
}
