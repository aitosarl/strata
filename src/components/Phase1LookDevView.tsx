import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Camera,
  Check,
  CheckCircle2,
  Clapperboard,
  Code2,
  Copy,
  Download,
  Eye,
  FileText,
  Film,
  Flame,
  Frame,
  Landmark,
  Loader2,
  Monitor,
  Music,
  Pause,
  Play,
  RotateCcw,
  Sliders,
  Smartphone,
  Sparkles,
  Sun,
  Upload,
  User,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  DEFAULT_LIGNE_CLAIRE_CONFIG,
  type LigneClaireLookDevConfig,
} from '../ligneClaire/ligneClaireCelShader';
import {
  DEFAULT_FX_MULTIPLIERS,
  DEFAULT_STAGE_LIGHTING_CONTROLS,
  PHASE1_DURATION_SEC,
  PHASE1_FPS,
  PHASE1_TOTAL_FRAMES,
  Phase1LookDevStage,
  SIJILMASA_CH1_FPS,
  SIJILMASA_CH1_TOTAL_FRAMES,
  STAGE_LIGHTING_PRESETS,
  STUDY_ROOM_STILL_PRESETS,
  type CameraPresetMode,
  type DuotoneMoodSelection,
  type LightingPresetOption,
  type Phase1StepDiagnostics,
  type StageFxMultipliers,
  type StageLightingControls,
  type StagePlaybackMode,
} from '../ligneClaire/phase1LookDevStage';
import {
  REGISTERED_CHAPTERS,
  resolveChapterSceneIndex,
  SIJILMASA_CH1_AUDIO_URL,
  SIJILMASA_CH1_DURATION_SEC,
  SIJILMASA_CH1_ID,
  SIJILMASA_CH1_SHOTS,
} from '../three/chapters/sijilmasaCh1Controller';
import {
  NANNUFLAY_DUOTONE_LIST,
  NANNUFLAY_DUOTONE_PRESETS,
} from '../ligneClaire/sobelInkPass';
import {
  DEFAULT_SIJILMASA_CAMERA_DYNAMICS,
  evaluateSijilmasaDls60Frame,
  generateSijilmasaArabicSrt,
  resolveShotOverride,
  SHOT_CAMERA_MOVE_OPTIONS,
  SHOT_TRANSITION_OPTIONS,
  SIJILMASA_DLS60_DURATION_SEC,
  SIJILMASA_DLS60_SHOTS,
  SIJILMASA_DLS60_TOTAL_FRAMES,
  SIJILMASA_DLS60_TRANSPORT_FPS,
  type ShotCameraMoveType,
  type ShotCameraOverride,
  type ShotOverrideMap,
  type ShotTransitionInType,
  type SijilmasaCameraDynamics,
} from '../ligneClaire/scenes/sijilmasaDls60';
import { listFlowPacks, type FlowScenePack } from '../api/flowPackClient';
import {
  evaluatePuppet12fpsState,
  PUPPET_CAST_META,
  PUPPET_FPS,
  type PuppetCastId,
  type PuppetCastSelection,
} from '../ligneClaire/ligneClairePuppetRig';
import type { LoadedGlbSetInfo } from '../ligneClaire/glbSetLoader';
import {
  PHASE3_CHAPTER_LIST,
  type ChapterGroundingAudit,
  type ChapterSetId,
  type ZoomedStillPreset,
} from '../ligneClaire/chapterSets3d';
import {
  evaluatePhase4Frame,
  PHASE4_DURATION_SEC,
  PHASE4_FPS,
  PHASE4_SHORT_CLIPS,
  PHASE4_SHOTS,
  PHASE4_TIMELINE_CUES,
  PHASE4_TOTAL_FRAMES,
} from '../ligneClaire/phase4Timeline';
import {
  ASPECT_SAFE_ZONES,
  parseAudioDrivenEnvelopeJson,
  type AspectFormat,
  type AudioDrivenEnvelopeJson,
} from '../ligneClaire/cinemaFramingRig';
import { MAX_CHAPTER_SPLAT_BYTES, type ActiveSplatInfo } from '../ligneClaire/sparkSplatLayer';
import {
  BPY_ELEMENT_TEMPLATES,
  generateChapterBpyScript,
  generateElementBpyScript,
  getChapterBpyManifest,
  type BpyArchitecturalElementKind,
} from '../engine/blenderBridge';
import {
  buildCinemaMasterCliCommand,
  encodeStereoPcm16Wav,
  generatePhase5Subtitles,
  Phase5BrowserAudioPreview,
  synthesizePhase5AudioMix,
  type CinemaMasterPreset,
} from '../ligneClaire/phase5AudioEngine';
import {
  exportPhase5SequenceVideo,
  resolveLookDevExportDimensions,
  type LookDevExportResolution,
  type Phase5ExportProgress,
} from '../ligneClaire/phase5VideoExport';
import type { EngineAgentAPI } from '../api/engineAgentApi';

const DEBUG_MODES: Array<{ id: LigneClaireLookDevConfig['debugMode']; label: string }> = [
  { id: 'final', label: 'Final' },
  { id: 'cel_only', label: 'Cel' },
  { id: 'sobel_ink', label: 'Sobel Ink' },
  { id: 'velocity', label: 'Motion Vec' },
  { id: 'normals', label: 'Normals' },
  { id: 'depth', label: 'Depth' },
];

const BPY_TEMPLATE_KINDS: BpyArchitecturalElementKind[] = [
  'Arch',
  'Obelisk',
  'Dome',
  'Column',
  'Astrolabe',
];

export interface LookDevChapterBridge {
  loadChapter: EngineAgentAPI['loadChapter'];
  setTime: EngineAgentAPI['setTime'];
}

interface Phase1LookDevViewProps {
  activeFlowPack?: FlowScenePack | null;
  onRegisterExporter?: (fn: (() => Promise<void>) | null) => void;
  onRegisterChapterBridge?: (bridge: LookDevChapterBridge | null) => void;
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export const Phase1LookDevView: React.FC<Phase1LookDevViewProps> = ({
  activeFlowPack = null,
  onRegisterExporter,
  onRegisterChapterBridge,
}) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<Phase1LookDevStage | null>(null);
  const audioRef = useRef<Phase5BrowserAudioPreview | null>(null);
  const ch1AudioRef = useRef<HTMLAudioElement | null>(null);

  const [config, setConfig] = useState<LigneClaireLookDevConfig>(() => ({
    ...DEFAULT_LIGNE_CLAIRE_CONFIG,
  }));
  const [fxScale, setFxScale] = useState<StageFxMultipliers>(() => ({
    ...DEFAULT_FX_MULTIPLIERS,
  }));
  const [playbackMode, setPlaybackMode] = useState<StagePlaybackMode>('sijilmasa_ch1');
  const [chapterId, setChapterId] = useState<ChapterSetId>('rome_1582_piazza');
  const [cameraPreset, setCameraPreset] = useState<CameraPresetMode>('orbit');
  const [stillPresets, setStillPresets] = useState<ZoomedStillPreset[]>(STUDY_ROOM_STILL_PRESETS);
  const [chapterMeta, setChapterMeta] = useState({
    label: 'Rome 1582 Piazza',
    subtitle: 'Travertine Loggia · Tapered Obelisk · Grounded Market Stall',
    bpyScriptPath: 'blender_sets/build_rome_1582_piazza.py',
  });
  const [groundingAudit, setGroundingAudit] = useState<ChapterGroundingAudit | null>(null);

  const [selectedBpyKind, setSelectedBpyKind] = useState<BpyArchitecturalElementKind | 'Chapter'>(
    'Arch'
  );
  const [showBpyCode, setShowBpyCode] = useState<boolean>(false);
  const [copiedBpy, setCopiedBpy] = useState<boolean>(false);

  // Dual-Aspect Framing, Safe-Zone HUD, Spark Splat & Audio-Driven VO State
  const [aspectMode, setAspectMode] = useState<AspectFormat>('16:9');
  const [showSafeZones, setShowSafeZones] = useState<boolean>(true);
  const [webglContextLost, setWebglContextLost] = useState<boolean>(false);

  const [splatInfo, setSplatInfo] = useState<ActiveSplatInfo | null>(null);
  const [splatVisible, setSplatVisible] = useState<boolean>(true);
  const [splatScale, setSplatScale] = useState<number>(1.0);
  const [splatOffsetZ, setSplatOffsetZ] = useState<number>(0.0);
  const [lutStrength, setLutStrength] = useState<number>(0.52);
  const [duotoneSelection, setDuotoneSelection] = useState<DuotoneMoodSelection>('auto');
  const [duotoneStrength, setDuotoneStrength] = useState<number>(0.8);
  const [lightingControls, setLightingControls] = useState<StageLightingControls>(() => ({
    ...DEFAULT_STAGE_LIGHTING_CONTROLS,
  }));
  const [showLightControls, setShowLightControls] = useState<boolean>(true);
  const [savedFlowPacks, setSavedFlowPacks] = useState<FlowScenePack[]>([]);
  const [selectedFlowPackId, setSelectedFlowPackId] = useState<string>(
    activeFlowPack?.packId ?? 'procedural'
  );
  const [splatBusy, setSplatBusy] = useState<boolean>(false);
  const [splatError, setSplatError] = useState<string | null>(null);
  const splatInputRef = useRef<HTMLInputElement | null>(null);

  const [audioDrivenOn, setAudioDrivenOn] = useState<boolean>(false);
  const [audioEnvelopeLabel, setAudioEnvelopeLabel] = useState<string>(
    'Built-in Arabic VO Cadence (12fps)'
  );
  const [audioError, setAudioError] = useState<string | null>(null);
  const audioJsonInputRef = useRef<HTMLInputElement | null>(null);

  // Gate 2 Mastering CLI state
  const [soundEnabled, setSoundEnabled] = useState<boolean>(false);
  const [masterPreset, setMasterPreset] = useState<CinemaMasterPreset>('draft_540p');
  const [selectedClipId, setSelectedClipId] = useState<string>(
    PHASE4_SHORT_CLIPS[0]?.clipId ?? 'ch4_dinar'
  );
  const [workerCount, setWorkerCount] = useState<number>(4);
  const [copiedCli, setCopiedCli] = useState<boolean>(false);
  const [exportResolution, setExportResolution] = useState<LookDevExportResolution>('1080p');
  const [shotOverrides, setShotOverrides] = useState<ShotOverrideMap>({});
  const [cameraDynamics, setCameraDynamics] = useState<SijilmasaCameraDynamics>(() => ({
    ...DEFAULT_SIJILMASA_CAMERA_DYNAMICS,
  }));
  const [exportProg, setExportProg] = useState<Phase5ExportProgress | null>(null);
  const [exportStatus, setExportStatus] = useState<string | null>(null);

  // Direct WAV Voiceover / Music Upload State (live sync + 1080p MP4 AAC mux)
  const [uploadedWav, setUploadedWav] = useState<{
    fileName: string;
    durationSec: number;
    buffer: AudioBuffer;
  } | null>(null);
  const [wavError, setWavError] = useState<string | null>(null);
  const wavInputRef = useRef<HTMLInputElement | null>(null);
  const wavAudioCtxRef = useRef<AudioContext | null>(null);
  const wavSourceRef = useRef<AudioBufferSourceNode | null>(null);

  // Multi-Character Puppet Cast & Live Blender GLB Hot-Load state
  const [puppetCast, setPuppetCast] = useState<PuppetCastSelection>('auto');
  const [customGlbInfo, setCustomGlbInfo] = useState<LoadedGlbSetInfo | null>(null);
  const [glbBusy, setGlbBusy] = useState<boolean>(false);
  const [glbError, setGlbError] = useState<string | null>(null);
  const glbInputRef = useRef<HTMLInputElement | null>(null);

  const [frame, setFrame] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(true);
  const [freeLook, setFreeLook] = useState<boolean>(false);
  const [showPuppet, setShowPuppet] = useState<boolean>(true);
  const [diag, setDiag] = useState<Phase1StepDiagnostics | null>(null);

  const frameRef = useRef<number>(0);
  const playingRef = useRef<boolean>(true);
  const freeLookRef = useRef<boolean>(false);
  const cameraPresetRef = useRef<CameraPresetMode>('orbit');
  const playbackModeRef = useRef<StagePlaybackMode>('sijilmasa_ch1');

  useEffect(() => {
    playingRef.current = isPlaying;
  }, [isPlaying]);

  useEffect(() => {
    freeLookRef.current = freeLook;
    stageRef.current?.setFreeLook(freeLook);
  }, [freeLook]);

  useEffect(() => {
    cameraPresetRef.current = cameraPreset;
  }, [cameraPreset]);

  useEffect(() => {
    playbackModeRef.current = playbackMode;
  }, [playbackMode]);

  useEffect(() => {
    stageRef.current?.setShowPuppet(showPuppet);
  }, [showPuppet]);

  // Load saved FlowScenePacks for the Sijilmasa Flow Horizon Cyclorama
  useEffect(() => {
    let mounted = true;
    listFlowPacks()
      .then((packs) => {
        if (!mounted) return;
        setSavedFlowPacks(packs);
        if (!activeFlowPack && packs.length > 0) {
          const withBg = packs.find((p) => p.layers.some((l) => l.role === 'background')) ?? packs[0];
          setSelectedFlowPackId((prev) => (prev === 'procedural' ? withBg.packId : prev));
        }
      })
      .catch(() => {
        // Offline / no saved packs yet — procedural Saharan horizon fallback remains active
      });
    return () => {
      mounted = false;
    };
  }, [activeFlowPack]);

  useEffect(() => {
    if (activeFlowPack) {
      setSelectedFlowPackId(activeFlowPack.packId);
    }
  }, [activeFlowPack]);

  const resolvedHorizonPack = useMemo<FlowScenePack | null>(() => {
    if (selectedFlowPackId === 'procedural') return null;
    if (activeFlowPack && activeFlowPack.packId === selectedFlowPackId) return activeFlowPack;
    return savedFlowPacks.find((p) => p.packId === selectedFlowPackId) ?? null;
  }, [selectedFlowPackId, activeFlowPack, savedFlowPacks]);

  useEffect(() => {
    stageRef.current?.setFlowBackgroundPack(resolvedHorizonPack);
  }, [resolvedHorizonPack]);

  const stopUploadedWav = useCallback(() => {
    const src = wavSourceRef.current;
    if (src) {
      try {
        src.stop();
      } catch {
        // Already stopped
      }
      src.disconnect();
      wavSourceRef.current = null;
    }
  }, []);

  const playUploadedWavFrom = useCallback(
    async (offsetSec: number) => {
      stopUploadedWav();
      if (!uploadedWav) return;
      const clampedOffset = Math.max(0, Math.min(uploadedWav.durationSec, offsetSec));
      if (clampedOffset >= uploadedWav.durationSec - 0.02) return;
      if (!wavAudioCtxRef.current) {
        wavAudioCtxRef.current = new AudioContext();
      }
      const ctx = wavAudioCtxRef.current;
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
      const src = ctx.createBufferSource();
      src.buffer = uploadedWav.buffer;
      src.connect(ctx.destination);
      src.start(0, clampedOffset);
      wavSourceRef.current = src;
    },
    [uploadedWav, stopUploadedWav]
  );

  const handleLoadWavFile = useCallback(
    async (file: File | null | undefined) => {
      if (!file) return;
      setWavError(null);
      try {
        stopUploadedWav();
        const arrayBuf = await file.arrayBuffer();
        if (!wavAudioCtxRef.current) {
          wavAudioCtxRef.current = new AudioContext();
        }
        const decoded = await wavAudioCtxRef.current.decodeAudioData(arrayBuf.slice(0));
        setUploadedWav({
          fileName: file.name,
          durationSec: decoded.duration,
          buffer: decoded,
        });
        setSoundEnabled(true);
      } catch (err) {
        setWavError(
          err instanceof Error ? `WAV decode failed: ${err.message}` : 'Could not decode WAV audio.'
        );
      }
    },
    [stopUploadedWav]
  );

  const handleClearUploadedWav = useCallback(() => {
    stopUploadedWav();
    setUploadedWav(null);
    setWavError(null);
  }, [stopUploadedWav]);

  // Sync Phase 5 browser contact-timed SFX, uploaded WAV, or Chapter 1 master VO audio with playback state
  useEffect(() => {
    if (!audioRef.current) {
      audioRef.current = new Phase5BrowserAudioPreview();
    }
    const audio = audioRef.current;
    if (soundEnabled && isPlaying && !freeLook && playbackMode === 'sijilmasa_ch1') {
      audio.stop();
      stopUploadedWav();
      if (!ch1AudioRef.current) {
        const el = new Audio(SIJILMASA_CH1_AUDIO_URL);
        el.preload = 'auto';
        ch1AudioRef.current = el;
      }
      const el = ch1AudioRef.current;
      const targetSec = frameRef.current / SIJILMASA_CH1_FPS;
      if (Math.abs(el.currentTime - targetSec) > 0.25) {
        el.currentTime = Math.max(0, targetSec);
      }
      void el.play().catch(() => {});
    } else if (soundEnabled && isPlaying && !freeLook && playbackMode === 'sequence') {
      ch1AudioRef.current?.pause();
      stopUploadedWav();
      void audio.playFrom(frameRef.current / PHASE4_FPS);
    } else if (
      soundEnabled &&
      isPlaying &&
      !freeLook &&
      playbackMode === 'sijilmasa_dls60' &&
      uploadedWav
    ) {
      ch1AudioRef.current?.pause();
      audio.stop();
      void playUploadedWavFrom(frameRef.current / SIJILMASA_DLS60_TRANSPORT_FPS);
    } else {
      ch1AudioRef.current?.pause();
      audio.stop();
      stopUploadedWav();
    }
  }, [
    soundEnabled,
    isPlaying,
    freeLook,
    playbackMode,
    uploadedWav,
    playUploadedWavFrom,
    stopUploadedWav,
  ]);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;

    const stage = new Phase1LookDevStage(
      el,
      DEFAULT_LIGNE_CLAIRE_CONFIG,
      'rome_1582_piazza',
      'sijilmasa_ch1',
      (lost) => setWebglContextLost(lost)
    );
    stageRef.current = stage;
    setDiag(stage.stepFrame(0));
    setStillPresets(stage.getActiveStillPresets());
    setChapterMeta(stage.getActiveChapterMeta());
    setGroundingAudit(stage.getChapterGroundingAudit());
    setSplatInfo(stage.getSplatInfo());

    let rafId = 0;
    let alive = true;
    let lastTs = 0;
    let accumSec = 0;

    const scheduleNext = () => {
      if (!alive) return;
      if (stage.isSoftwareWebGL) {
        stage.afterDraw(() => {
          if (alive) loop(performance.now());
        });
      } else {
        rafId = requestAnimationFrame(loop);
      }
    };

    const loop = (ts: number) => {
      if (!alive) return;
      if (lastTs === 0) lastTs = ts;
      const dt = Math.min(0.1, (ts - lastTs) / 1000);
      lastTs = ts;

      const mode = playbackModeRef.current;
      const frameStepSec = mode === 'sijilmasa_ch1' ? 1 / SIJILMASA_CH1_FPS : 1 / PHASE4_FPS;

      if (freeLookRef.current) {
        stage.renderCurrentFrame();
      } else if (
        playingRef.current &&
        (mode === 'sequence' ||
          mode === 'sijilmasa_dls60' ||
          mode === 'sijilmasa_ch1' ||
          cameraPresetRef.current === 'orbit')
      ) {
        accumSec += dt;
        if (accumSec >= frameStepSec) {
          const steps = Math.floor(accumSec / frameStepSec);
          accumSec -= steps * frameStepSec;
          const totalF =
            mode === 'sijilmasa_ch1'
              ? SIJILMASA_CH1_TOTAL_FRAMES
              : mode === 'sijilmasa_dls60'
                ? SIJILMASA_DLS60_TOTAL_FRAMES
                : mode === 'sequence'
                  ? PHASE4_TOTAL_FRAMES
                  : PHASE1_TOTAL_FRAMES;
          const nextFrame = (frameRef.current + steps) % (totalF + 1);
          frameRef.current = nextFrame;
          const res = stage.stepFrame(nextFrame);
          setFrame(nextFrame);
          setDiag(res);
          if (mode === 'sequence') {
            setChapterId(res.chapterId);
            setGroundingAudit(stage.getChapterGroundingAudit());
            setChapterMeta(stage.getActiveChapterMeta());
            setSplatInfo(stage.getSplatInfo());
          }
        }
      }

      scheduleNext();
    };

    rafId = requestAnimationFrame(loop);

    return () => {
      alive = false;
      cancelAnimationFrame(rafId);
      audioRef.current?.dispose();
      audioRef.current = null;
      if (ch1AudioRef.current) {
        ch1AudioRef.current.pause();
        ch1AudioRef.current = null;
      }
      stopUploadedWav();
      if (wavAudioCtxRef.current) {
        void wavAudioCtxRef.current.close();
        wavAudioCtxRef.current = null;
      }
      stage.dispose();
      stageRef.current = null;
    };
  }, [stopUploadedWav]);

  const handleExportPhase5Mp4 = useCallback(async () => {
    const stage = stageRef.current;
    if (!stage) return;
    setIsPlaying(false);
    audioRef.current?.stop();
    stopUploadedWav();
    const dims = resolveLookDevExportDimensions(exportResolution, aspectMode);
    const exportFps = playbackMode === 'sijilmasa_ch1' ? SIJILMASA_CH1_FPS : PHASE4_FPS;
    const totalF =
      playbackMode === 'sijilmasa_ch1'
        ? SIJILMASA_CH1_TOTAL_FRAMES + 1
        : playbackMode === 'sijilmasa_dls60'
          ? SIJILMASA_DLS60_TOTAL_FRAMES + 1
          : PHASE4_TOTAL_FRAMES + 1;
    setExportStatus(
      `Rendering ${totalF} deterministic ${exportFps}fps frames at ${dims.width}×${dims.height} (${exportResolution})${uploadedWav ? ` + ${uploadedWav.fileName}` : playbackMode === 'sijilmasa_ch1' ? ' + Sijilmasa Ch.1 VO' : ''}...`
    );
    try {
      const res = await exportPhase5SequenceVideo(stage, (p) => setExportProg(p), {
        resolution: exportResolution,
        aspectMode,
        playbackMode,
        uploadedAudioBuffer: uploadedWav?.buffer ?? null,
        cameraDynamics,
      });
      triggerBlobDownload(res.blob, res.filename);
      setExportStatus(
        `Exported ${res.filename} (${res.width}×${res.height} · ${(res.blob.size / (1024 * 1024)).toFixed(2)} MB)`
      );
      window.setTimeout(() => {
        setExportProg(null);
      }, 2500);
    } catch (err) {
      setExportProg(null);
      setExportStatus(err instanceof Error ? `Export error: ${err.message}` : 'Export failed.');
    }
  }, [aspectMode, cameraDynamics, exportResolution, playbackMode, uploadedWav, stopUploadedWav]);

  useEffect(() => {
    onRegisterExporter?.(handleExportPhase5Mp4);
    return () => onRegisterExporter?.(null);
  }, [onRegisterExporter, handleExportPhase5Mp4]);

  // Register deterministic EngineAgentAPI bridge targeting the Look-Dev Ph viewport
  useEffect(() => {
    if (!onRegisterChapterBridge) return;
    const bridge: LookDevChapterBridge = {
      loadChapter: (targetChapterId: string) => {
        const reg = REGISTERED_CHAPTERS[targetChapterId];
        if (!reg) {
          return {
            ok: false,
            message: `Unknown chapter "${targetChapterId}". Registered chapters: ${Object.keys(REGISTERED_CHAPTERS).join(', ')}.`,
          };
        }
        setIsPlaying(false);
        playingRef.current = false;
        setFreeLook(false);
        freeLookRef.current = false;
        setPlaybackMode('sijilmasa_ch1');
        playbackModeRef.current = 'sijilmasa_ch1';
        setAspectMode('16:9');
        frameRef.current = 0;
        setFrame(0);
        ch1AudioRef.current?.pause();
        if (ch1AudioRef.current) ch1AudioRef.current.currentTime = 0;

        const stage = stageRef.current;
        if (stage) {
          stage.setAspectMode('16:9');
          const res = stage.loadRegisteredChapter(reg.chapterId);
          setDiag(res);
        }

        return {
          ok: true,
          message: `Loaded chapter "${reg.chapterId}" into Look-Dev Ph (${reg.specs.length} scenes, 0.00s–${reg.durationSec.toFixed(2)}s).`,
          data: {
            chapterId: reg.chapterId,
            durationSec: reg.durationSec,
            sceneIds: reg.specs.map((sc) => sc.sceneId),
            audioUrl: reg.audioUrl,
            keyframes: reg.keyframes,
            viewport: 'lookdev',
          },
        };
      },
      setTime: (targetSec: number) => {
        const stage = stageRef.current;
        const safeSec = Math.max(
          0,
          Math.min(SIJILMASA_CH1_DURATION_SEC, Number.isFinite(targetSec) ? targetSec : 0)
        );
        setIsPlaying(false);
        playingRef.current = false;
        setFreeLook(false);
        freeLookRef.current = false;

        if (playbackModeRef.current === 'sijilmasa_ch1' || stage?.getPlaybackMode() === 'sijilmasa_ch1') {
          const targetFrame = Math.max(
            0,
            Math.min(SIJILMASA_CH1_TOTAL_FRAMES, Math.round(safeSec * SIJILMASA_CH1_FPS))
          );
          frameRef.current = targetFrame;
          setFrame(targetFrame);
          if (ch1AudioRef.current) {
            ch1AudioRef.current.pause();
            ch1AudioRef.current.currentTime = safeSec;
          }
          const res = stage ? stage.stepChapterTime(safeSec) : null;
          if (res) setDiag(res);
          const telemetry = stage?.getChapter1Telemetry() ?? null;
          const mem = stage?.getMemoryStats() ?? null;
          return {
            ok: true,
            message: `Set Look-Dev Ph time to ${safeSec.toFixed(2)}s${telemetry?.sceneId ? ` (${telemetry.sceneId})` : ''}.`,
            data: {
              currentTime: safeSec,
              chapterId: telemetry?.chapterId ?? SIJILMASA_CH1_ID,
              sceneId: telemetry?.sceneId ?? null,
              meshCount: telemetry?.meshCount ?? 0,
              cameraFov: stage ? Number(stage.camera.fov.toFixed(2)) : null,
              memory: mem ? { geometries: mem.geometries, textures: mem.textures } : null,
              viewport: 'lookdev',
            },
          };
        }

        const fps = PHASE4_FPS;
        const f = Math.round(safeSec * fps);
        frameRef.current = f;
        setFrame(f);
        const res = stage ? stage.stepFrame(f) : null;
        if (res) setDiag(res);
        const mem = stage?.getMemoryStats() ?? null;
        return {
          ok: true,
          message: `Set Look-Dev Ph time to ${safeSec.toFixed(2)}s.`,
          data: {
            currentTime: safeSec,
            chapterId: null,
            sceneId: res?.shotId ?? null,
            meshCount: 0,
            cameraFov: stage ? Number(stage.camera.fov.toFixed(2)) : null,
            memory: mem ? { geometries: mem.geometries, textures: mem.textures } : null,
            viewport: 'lookdev',
          },
        };
      },
    };
    onRegisterChapterBridge(bridge);
    return () => onRegisterChapterBridge(null);
  }, [onRegisterChapterBridge]);

  const handleDownloadSfxWav = useCallback(() => {
    const mix = synthesizePhase5AudioMix(48000, 158205);
    const wavBytes = encodeStereoPcm16Wav(mix);
    const blob = new Blob([wavBytes.buffer as ArrayBuffer], { type: 'audio/wav' });
    triggerBlobDownload(blob, 'ligne_claire_contact_sfx_48k.wav');
  }, []);

  const handleDownloadArabicSrt = useCallback(() => {
    if (playbackMode === 'sijilmasa_dls60') {
      const srt = generateSijilmasaArabicSrt(false);
      const blob = new Blob([srt], { type: 'text/plain;charset=utf-8' });
      triggerBlobDownload(blob, 'sijilmasa_19shots_arabic_vo.srt');
      return;
    }
    const srt = generatePhase5Subtitles('srt', 'bilingual');
    const blob = new Blob([srt], { type: 'text/plain;charset=utf-8' });
    triggerBlobDownload(blob, 'ligne_claire_arabic_vo_cues.srt');
  }, [playbackMode]);

  const cliCommand = useMemo(
    () =>
      buildCinemaMasterCliCommand({
        preset: masterPreset,
        clipId: selectedClipId,
        workers: workerCount,
        chunkSec: 30,
        url: 'http://localhost:3000',
        audioJsonPath: audioDrivenOn ? 'exports/arabic_vo_envelope.json' : undefined,
      }),
    [masterPreset, selectedClipId, workerCount, audioDrivenOn]
  );

  const handleToggleAspectMode = useCallback((next: AspectFormat) => {
    setAspectMode(next);
    const stage = stageRef.current;
    if (stage) {
      stage.setAspectMode(next);
      // Let CSS matte container settle, then snap resize + refresh telemetry
      requestAnimationFrame(() => {
        stage.handleResize();
        setDiag(stage.stepFrame(frameRef.current));
      });
    }
  }, []);

  const handleToggleSplatVisible = useCallback((nextVisible: boolean) => {
    setSplatVisible(nextVisible);
    const stage = stageRef.current;
    if (stage) {
      stage.setSplatVisible(nextVisible);
      setSplatInfo(stage.getSplatInfo());
    }
  }, []);

  const handleLoadSplatFile = useCallback(async (file: File | null | undefined) => {
    const stage = stageRef.current;
    if (!file || !stage) return;
    setSplatBusy(true);
    setSplatError(null);
    try {
      const info = await stage.loadSplatFile(file);
      setSplatInfo(info);
      setSplatVisible(true);
      setSplatScale(info.scale);
      setSplatOffsetZ(0);
    } catch (err) {
      setSplatError(err instanceof Error ? err.message : 'Failed to load Gaussian Splat file.');
    } finally {
      setSplatBusy(false);
    }
  }, []);

  const handleClearUploadedSplat = useCallback(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const info = stage.clearUploadedSplat();
    setSplatInfo(info);
    setSplatScale(1.0);
    setSplatOffsetZ(0);
    setSplatError(null);
  }, []);

  const handleToggleAudioDriven = useCallback((next: boolean) => {
    setAudioDrivenOn(next);
    stageRef.current?.setAudioDrivenEnabled(next);
  }, []);

  const handleLoadAudioJson = useCallback(async (file: File | null | undefined) => {
    const stage = stageRef.current;
    if (!file || !stage) return;
    setAudioError(null);
    try {
      const raw = JSON.parse(await file.text()) as unknown;
      const parsed: AudioDrivenEnvelopeJson = parseAudioDrivenEnvelopeJson(raw);
      stage.setAudioEnvelope(parsed);
      stage.setAudioDrivenEnabled(true);
      setAudioDrivenOn(true);
      setAudioEnvelopeLabel(`${parsed.sourceLabel} (${parsed.frames.length}f)`);
    } catch (err) {
      setAudioError(err instanceof Error ? err.message : 'Invalid audio envelope JSON.');
    }
  }, []);

  const handleSelectPuppetCast = useCallback((next: PuppetCastSelection) => {
    setPuppetCast(next);
    stageRef.current?.setPuppetCast(next);
  }, []);

  const handleLoadBlenderGlbFile = useCallback(async (file: File | null | undefined) => {
    const stage = stageRef.current;
    if (!file || !stage) return;
    setGlbBusy(true);
    setGlbError(null);
    try {
      const info = await stage.loadBlenderGlbSet(file);
      setCustomGlbInfo(info);
    } catch (err) {
      setGlbError(err instanceof Error ? err.message : 'Failed to parse Blender .glb set.');
    } finally {
      setGlbBusy(false);
    }
  }, []);

  const handleClearCustomGlb = useCallback(() => {
    stageRef.current?.clearCustomGlbSet();
    setCustomGlbInfo(null);
    setGlbError(null);
  }, []);

  const handleCopyCli = useCallback(() => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(cliCommand);
      setCopiedCli(true);
      window.setTimeout(() => setCopiedCli(false), 1600);
    }
  }, [cliCommand]);

  const updateConfig = useCallback((patch: Partial<LigneClaireLookDevConfig>) => {
    setConfig((prev) => {
      const next = { ...prev, ...patch };
      stageRef.current?.updateConfig(next);
      return next;
    });
  }, []);

  const updateFx = useCallback((patch: Partial<StageFxMultipliers>) => {
    setFxScale((prev) => {
      const next = { ...prev, ...patch };
      stageRef.current?.updateFxMultipliers(next);
      return next;
    });
  }, []);

  const updateLighting = useCallback((patch: Partial<StageLightingControls>) => {
    setLightingControls((prev) => {
      const next: StageLightingControls = { ...prev, ...patch };
      stageRef.current?.updateLightingControls(next);
      return next;
    });
  }, []);

  const applyLightingPreset = useCallback((preset: LightingPresetOption) => {
    const next: StageLightingControls = { ...preset.values };
    setLightingControls(next);
    stageRef.current?.updateLightingControls(next);
  }, []);

  const handleResetLighting = useCallback(() => {
    const fresh: StageLightingControls = { ...DEFAULT_STAGE_LIGHTING_CONTROLS };
    setLightingControls(fresh);
    stageRef.current?.resetLightingControls();
  }, []);

  const handleSwitchMode = useCallback(
    (nextMode: StagePlaybackMode) => {
      setPlaybackMode(nextMode);
      playbackModeRef.current = nextMode;
      setCameraPreset('orbit');
      cameraPresetRef.current = 'orbit';
      setFreeLook(false);
      frameRef.current = 0;
      setFrame(0);
      const stage = stageRef.current;
      if (stage) {
        if (nextMode === 'sijilmasa_dls60') {
          stage.setFlowBackgroundPack(resolvedHorizonPack);
        }
        stage.setPlaybackMode(nextMode);
        const res = stage.stepFrame(0);
        setDiag(res);
        setChapterId(res.chapterId);
        setStillPresets(stage.getActiveStillPresets());
        setChapterMeta(stage.getActiveChapterMeta());
        setGroundingAudit(stage.getChapterGroundingAudit());
      }
    },
    [resolvedHorizonPack]
  );

  const handleSelectChapter = useCallback(
    (nextId: ChapterSetId) => {
      const stage = stageRef.current;
      if (playbackMode === 'sijilmasa_ch1' || playbackMode === 'sijilmasa_dls60') {
        setPlaybackMode('single_set');
        playbackModeRef.current = 'single_set';
        ch1AudioRef.current?.pause();
        frameRef.current = 0;
        setFrame(0);
        stage?.setPlaybackMode('single_set');
      } else if (playbackMode === 'sequence') {
        const targetShot = PHASE4_SHOTS.find((s) => s.chapterId === nextId);
        if (targetShot && stage) {
          frameRef.current = targetShot.startFrame;
          setFrame(targetShot.startFrame);
          setChapterId(nextId);
          const res = stage.stepFrame(targetShot.startFrame);
          setDiag(res);
          setGroundingAudit(stage.getChapterGroundingAudit());
          setChapterMeta(stage.getActiveChapterMeta());
          if (soundEnabled && isPlaying) {
            void audioRef.current?.playFrom(targetShot.startFrame / PHASE4_FPS);
          }
          return;
        }
      }
      setChapterId(nextId);
      setCameraPreset('orbit');
      cameraPresetRef.current = 'orbit';
      setFreeLook(false);
      if (stage) {
        const audit = stage.setChapterSet(nextId);
        setGroundingAudit(audit);
        setStillPresets(stage.getActiveStillPresets());
        setChapterMeta(stage.getActiveChapterMeta());
      }
    },
    [playbackMode, soundEnabled, isPlaying]
  );

  const handleSelectCameraPreset = useCallback((preset: CameraPresetMode) => {
    setCameraPreset(preset);
    cameraPresetRef.current = preset;
    if (preset !== 'orbit') {
      setFreeLook(false);
      setIsPlaying(false);
    }
    stageRef.current?.setCameraPreset(preset);
  }, []);

  const handleScrubFrame = useCallback(
    (nextFrame: number) => {
      const mode = playbackModeRef.current;
      const maxF =
        mode === 'sijilmasa_ch1'
          ? SIJILMASA_CH1_TOTAL_FRAMES
          : mode === 'sijilmasa_dls60'
            ? SIJILMASA_DLS60_TOTAL_FRAMES
            : mode === 'sequence'
              ? PHASE4_TOTAL_FRAMES
              : PHASE1_TOTAL_FRAMES;
      const clamped = Math.max(0, Math.min(maxF, Math.round(nextFrame)));
      frameRef.current = clamped;
      setFrame(clamped);
      setFreeLook(false);
      stageRef.current?.setFreeLook(false);
      const res = stageRef.current?.stepFrame(clamped);
      if (res) {
        setDiag(res);
        setChapterId(res.chapterId);
        if (stageRef.current) {
          setGroundingAudit(stageRef.current.getChapterGroundingAudit());
          setChapterMeta(stageRef.current.getActiveChapterMeta());
        }
      }
      if (mode === 'sijilmasa_ch1') {
        if (ch1AudioRef.current) {
          ch1AudioRef.current.currentTime = clamped / SIJILMASA_CH1_FPS;
        }
      } else if (soundEnabled && isPlaying && mode === 'sequence') {
        void audioRef.current?.playFrom(clamped / PHASE4_FPS);
      } else if (soundEnabled && isPlaying && mode === 'sijilmasa_dls60' && uploadedWav) {
        void playUploadedWavFrom(clamped / SIJILMASA_DLS60_TRANSPORT_FPS);
      }
    },
    [soundEnabled, isPlaying, uploadedWav, playUploadedWavFrom]
  );

  const handleUpdateShotOverride = useCallback(
    (shotId: string, patch: Partial<ShotCameraOverride>) => {
      setShotOverrides((prev) => ({
        ...prev,
        [shotId]: { ...(prev[shotId] ?? {}), ...patch },
      }));
      stageRef.current?.setShotOverride(shotId, patch);
    },
    []
  );

  const handleUpdateCameraDynamics = useCallback((patch: Partial<SijilmasaCameraDynamics>) => {
    setCameraDynamics((prev) => ({ ...prev, ...patch }));
    stageRef.current?.setSijilmasaCameraDynamics(patch);
  }, []);

  const handleReset = useCallback(() => {
    const fresh = { ...DEFAULT_LIGNE_CLAIRE_CONFIG };
    const freshFx = { ...DEFAULT_FX_MULTIPLIERS };
    const freshLight = { ...DEFAULT_STAGE_LIGHTING_CONTROLS };
    setConfig(fresh);
    setFxScale(freshFx);
    setLightingControls(freshLight);
    setShotOverrides({});
    setCameraDynamics({ ...DEFAULT_SIJILMASA_CAMERA_DYNAMICS });
    setFreeLook(false);
    setCameraPreset('orbit');
    cameraPresetRef.current = 'orbit';
    frameRef.current = 0;
    setFrame(0);
    stageRef.current?.resetShotOverrides();
    stageRef.current?.resetLightingControls();
    stageRef.current?.setFreeLook(false);
    stageRef.current?.setCameraPreset('orbit');
    stageRef.current?.updateFxMultipliers(freshFx);
    stageRef.current?.updateConfig(fresh);
    const resetDiag = stageRef.current?.stepFrame(0);
    if (resetDiag) setDiag(resetDiag);
  }, []);

  const activeBpyScript = useMemo(() => {
    if (selectedBpyKind === 'Chapter') {
      const cid = chapterId === 'study_room' ? 'rome_1582_piazza' : chapterId;
      return generateChapterBpyScript(getChapterBpyManifest(cid));
    }
    return generateElementBpyScript(selectedBpyKind);
  }, [selectedBpyKind, chapterId]);

  const handleCopyBpy = useCallback(() => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(activeBpyScript);
      setCopiedBpy(true);
      window.setTimeout(() => setCopiedBpy(false), 1600);
    }
  }, [activeBpyScript]);

  const maxFrames =
    playbackMode === 'sijilmasa_ch1'
      ? SIJILMASA_CH1_TOTAL_FRAMES
      : playbackMode === 'sijilmasa_dls60'
        ? SIJILMASA_DLS60_TOTAL_FRAMES
        : playbackMode === 'sequence'
          ? PHASE4_TOTAL_FRAMES
          : PHASE1_TOTAL_FRAMES;
  const durationSec =
    playbackMode === 'sijilmasa_ch1'
      ? SIJILMASA_CH1_DURATION_SEC
      : playbackMode === 'sijilmasa_dls60'
        ? SIJILMASA_DLS60_DURATION_SEC
        : playbackMode === 'sequence'
          ? PHASE4_DURATION_SEC
          : PHASE1_DURATION_SEC;
  const activeFps = playbackMode === 'sijilmasa_ch1' ? SIJILMASA_CH1_FPS : PHASE1_FPS;
  const timeSecNum = frame / activeFps;
  const timeSec = timeSecNum.toFixed(2);
  const activeCh1Index =
    playbackMode === 'sijilmasa_ch1'
      ? resolveChapterSceneIndex(SIJILMASA_CH1_SHOTS, timeSecNum)
      : -1;
  const activeCh1Shot = activeCh1Index >= 0 ? SIJILMASA_CH1_SHOTS[activeCh1Index] : null;
  const puppetSnap = evaluatePuppet12fpsState(frame / PHASE1_FPS);
  const activeStillObj = stillPresets.find((p) => p.id === cameraPreset);
  const seqEval =
    playbackMode === 'sequence' ? evaluatePhase4Frame(frame, { aspectMode }) : null;
  const sijilmasaEval =
    playbackMode === 'sijilmasa_dls60'
      ? evaluateSijilmasaDls60Frame(frame, aspectMode, shotOverrides, cameraDynamics)
      : null;
  const activeEditableShot = sijilmasaEval?.shot ?? SIJILMASA_DLS60_SHOTS[0];
  const activeShotOverride = resolveShotOverride(activeEditableShot, shotOverrides);
  const exportDims = resolveLookDevExportDimensions(exportResolution, aspectMode);
  const isExporting = exportProg !== null && exportProg.phase !== 'done';
  const safeZone = ASPECT_SAFE_ZONES[aspectMode];

  return (
    <div className="flex-1 min-h-0 flex bg-[#0A0B0E] text-[#F4F4F5] overflow-hidden">
      {/* Main Dual-Aspect Cinema Stage Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Cinema Mode + Aspect Ratio + Chapter Switcher + Buffer Inspector Bar */}
        <div className="h-11 px-3 border-b border-white/10 bg-[#11131A] flex items-center justify-between gap-2 shrink-0 overflow-x-auto">
          <div className="flex items-center gap-2 min-w-0">
            {/* Explicit Look-Dev Ph Scene / Project Selector Dropdown */}
            <label className="inline-flex items-center gap-1.5 bg-[#090B10] px-2 py-0.5 rounded border border-[#E5A93B]/45 shrink-0">
              <span className="text-[10px] uppercase tracking-wider text-[#94A3B8] font-mono-data">
                Project
              </span>
              <select
                aria-label="Look-Dev Scene Project"
                value={playbackMode}
                onChange={(e) => handleSwitchMode(e.target.value as StagePlaybackMode)}
                className="bg-transparent text-[11px] font-semibold text-[#FFF1D4] outline-none cursor-pointer pr-1"
              >
                <option value="sijilmasa_ch1" className="bg-[#0D1017] text-[#FFF1D4]">
                  Sijilmasa Ch1 (01:59)
                </option>
                <option value="sijilmasa_dls60" className="bg-[#0D1017] text-[#F4F4F5]">
                  Sijilmasa Short (83s)
                </option>
                <option value="sequence" className="bg-[#0D1017] text-[#F4F4F5]">
                  Ligne Claire Sequence (15s)
                </option>
                <option value="single_set" className="bg-[#0D1017] text-[#F4F4F5]">
                  Architectural Set Gate (5s)
                </option>
              </select>
            </label>

            <div className="flex items-center gap-0.5 bg-[#090B10] p-0.5 rounded border border-white/10">
              <button
                type="button"
                onClick={() => handleSwitchMode('sijilmasa_ch1')}
                className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  playbackMode === 'sijilmasa_ch1'
                    ? 'bg-[#E5A93B] text-[#0D0F14] font-semibold'
                    : 'text-[#F2D399] hover:text-white'
                }`}
              >
                <Film className="w-3 h-3" />
                Ch1 01:59
              </button>
              <button
                type="button"
                onClick={() => handleSwitchMode('sijilmasa_dls60')}
                className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  playbackMode === 'sijilmasa_dls60'
                    ? 'bg-[#D61A10] text-white font-semibold'
                    : 'text-[#94A3B8] hover:text-[#F4F4F5]'
                }`}
              >
                <Sparkles className="w-3 h-3" />
                Short 83s
              </button>
              <button
                type="button"
                onClick={() => handleSwitchMode('sequence')}
                className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  playbackMode === 'sequence'
                    ? 'bg-[#253047] text-[#F4F4F5] font-semibold'
                    : 'text-[#94A3B8] hover:text-[#F4F4F5]'
                }`}
              >
                <Film className="w-3 h-3" />
                15s Seq
              </button>
              <button
                type="button"
                onClick={() => handleSwitchMode('single_set')}
                className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  playbackMode === 'single_set'
                    ? 'bg-[#253047] text-[#F4F4F5] font-semibold'
                    : 'text-[#94A3B8] hover:text-[#F4F4F5]'
                }`}
              >
                <Landmark className="w-3 h-3" />
                Set Gate
              </button>
            </div>

            {/* Live 16:9 / 9:16 Dual-Aspect Toggle + Safe-Zone Guide Toggle */}
            <div className="flex items-center gap-0.5 bg-[#090B10] p-0.5 rounded border border-white/10">
              <button
                type="button"
                onClick={() => handleToggleAspectMode('16:9')}
                className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-mono-data rounded transition-colors cursor-pointer whitespace-nowrap ${
                  aspectMode === '16:9'
                    ? 'bg-[#1F2D45] text-[#F4F4F5] font-semibold border border-[#38BDF8]/50'
                    : 'text-[#94A3B8] hover:text-[#F4F4F5]'
                }`}
              >
                <Monitor className="w-3 h-3" />
                16:9
              </button>
              <button
                type="button"
                onClick={() => handleToggleAspectMode('9:16')}
                className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-mono-data rounded transition-colors cursor-pointer whitespace-nowrap ${
                  aspectMode === '9:16'
                    ? 'bg-[#1F2D45] text-[#F4F4F5] font-semibold border border-[#38BDF8]/50'
                    : 'text-[#94A3B8] hover:text-[#F4F4F5]'
                }`}
              >
                <Smartphone className="w-3 h-3" />
                9:16
              </button>
              <button
                type="button"
                onClick={() => setShowSafeZones((v) => !v)}
                title={safeZone.label}
                className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded transition-colors cursor-pointer whitespace-nowrap ${
                  showSafeZones
                    ? 'bg-[#162733] text-[#38BDF8] font-medium'
                    : 'text-[#64748B] hover:text-[#CBD5E1]'
                }`}
              >
                <Frame className="w-3 h-3" />
                Safe
              </button>
            </div>

            {playbackMode === 'sijilmasa_dls60' ? (
              <div className="flex items-center gap-0.5 bg-[#090B10] p-0.5 rounded border border-white/10">
                {(
                  [
                    { id: 'set1_desert', label: 'Set 1 · Dunes', startSec: 0 },
                    { id: 'set2_mint', label: 'Set 2 · Mint', startSec: 18.5 },
                    { id: 'set3_gate', label: 'Set 3 · Gate', startSec: 32.5 },
                    { id: 'set4_trench', label: 'Set 4 · Trench', startSec: 65.0 },
                  ] as const
                ).map((s) => {
                  const active = sijilmasaEval?.setId === s.id;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() =>
                        handleScrubFrame(Math.round(s.startSec * SIJILMASA_DLS60_TRANSPORT_FPS))
                      }
                      className={`px-2 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-[#2E1919] text-[#FDE1DB] font-semibold border border-[#D61A10]/60'
                          : 'text-[#94A3B8] hover:text-[#F4F4F5]'
                      }`}
                    >
                      {s.label}
                    </button>
                  );
                })}
              </div>
            ) : playbackMode !== 'sijilmasa_ch1' ? (
              <div className="flex items-center gap-0.5 bg-[#090B10] p-0.5 rounded border border-white/10">
                {PHASE3_CHAPTER_LIST.map((ch) => {
                  const active = chapterId === ch.id;
                  return (
                    <button
                      key={ch.id}
                      type="button"
                      onClick={() => handleSelectChapter(ch.id)}
                      className={`px-2 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-[#253047] text-[#F4F4F5] font-semibold'
                          : 'text-[#94A3B8] hover:text-[#F4F4F5]'
                      }`}
                    >
                      {ch.shortLabel}
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>

          <div className="flex items-center gap-0.5 bg-[#090B10] p-0.5 rounded border border-white/10 shrink-0">
            {DEBUG_MODES.map((m) => {
              const active = config.debugMode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => updateConfig({ debugMode: m.id })}
                  className={`px-2 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-[#253047] text-[#F4F4F5] font-semibold'
                      : 'text-[#94A3B8] hover:text-[#F4F4F5]'
                  }`}
                >
                  {m.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Sub-Bar: Active Shot & Arabic/English VO Cue OR Phase 3 Gate Angles */}
        <div className="h-9 px-4 border-b border-white/8 bg-[#0D1017] flex items-center justify-between gap-3 shrink-0">
          {playbackMode === 'sijilmasa_ch1' && activeCh1Shot ? (
            <>
              <div className="flex items-center gap-1.5 min-w-0 overflow-x-auto">
                <button
                  type="button"
                  disabled={activeCh1Shot.shotIndex <= 0}
                  onClick={() => {
                    const prev = SIJILMASA_CH1_SHOTS[Math.max(0, activeCh1Shot.shotIndex - 1)];
                    if (prev) handleScrubFrame(Math.round(prev.startSec * SIJILMASA_CH1_FPS));
                  }}
                  title="Previous Shot"
                  className="px-1.5 py-0.5 text-[10px] font-mono-data rounded border border-white/10 bg-[#141923] text-[#CBD5E1] hover:text-white disabled:opacity-35 cursor-pointer shrink-0"
                >
                  ‹
                </button>
                <span className="px-2 py-0.5 rounded bg-[#262014] border border-[#E5A93B] text-[#FFF1D4] font-mono-data text-[10px] font-semibold whitespace-nowrap shrink-0">
                  {activeCh1Shot.shotIndex + 1}/{SIJILMASA_CH1_SHOTS.length} · {activeCh1Shot.label}
                </span>
                <button
                  type="button"
                  disabled={activeCh1Shot.shotIndex >= SIJILMASA_CH1_SHOTS.length - 1}
                  onClick={() => {
                    const next =
                      SIJILMASA_CH1_SHOTS[
                        Math.min(SIJILMASA_CH1_SHOTS.length - 1, activeCh1Shot.shotIndex + 1)
                      ];
                    if (next) handleScrubFrame(Math.round(next.startSec * SIJILMASA_CH1_FPS));
                  }}
                  title="Next Shot"
                  className="px-1.5 py-0.5 text-[10px] font-mono-data rounded border border-white/10 bg-[#141923] text-[#CBD5E1] hover:text-white disabled:opacity-35 cursor-pointer shrink-0"
                >
                  ›
                </button>
                <div className="flex items-center gap-1 overflow-x-auto">
                  {SIJILMASA_CH1_SHOTS.map((shot) => {
                    const active = activeCh1Shot.sceneId === shot.sceneId;
                    return (
                      <button
                        key={shot.sceneId}
                        type="button"
                        title={`${shot.label} (${shot.startSec.toFixed(2)}s–${shot.endSec.toFixed(2)}s · ${shot.sceneId})`}
                        onClick={() => handleScrubFrame(Math.round(shot.startSec * SIJILMASA_CH1_FPS))}
                        className={`px-1.5 py-0.5 text-[10px] font-mono-data rounded border transition-colors cursor-pointer whitespace-nowrap ${
                          active
                            ? 'bg-[#262014] border-[#E5A93B] text-[#F5D093] font-semibold'
                            : 'bg-[#141923] border-white/10 text-[#94A3B8] hover:text-white'
                        }`}
                      >
                        SH{String(shot.shotIndex + 1).padStart(2, '0')}
                      </button>
                    );
                  })}
                </div>
              </div>
              <span className="px-2 py-0.5 rounded bg-[#111A29] border border-white/10 font-mono-data text-[10px] text-[#9EB0CC] whitespace-nowrap shrink-0">
                {activeCh1Shot.startSec.toFixed(2)}s–{activeCh1Shot.endSec.toFixed(2)}s · {diag?.chapter1MeshCount ?? 0} meshes
              </span>
            </>
          ) : playbackMode === 'sijilmasa_dls60' && sijilmasaEval ? (
            <>
              <div className="flex items-center gap-2 min-w-0">
                <span className="px-2 py-0.5 rounded bg-[#261414] border border-[#D61A10]/70 text-[#F8D0C8] text-[11px] font-semibold whitespace-nowrap">
                  {sijilmasaEval.shot.label}
                </span>
                <span
                  className="inline-flex items-center gap-1.5 px-1.5 py-0.5 rounded border border-white/15 font-mono-data text-[10px] whitespace-nowrap"
                  style={{
                    backgroundColor: NANNUFLAY_DUOTONE_PRESETS[sijilmasaEval.mood].shadowHex,
                    color: NANNUFLAY_DUOTONE_PRESETS[sijilmasaEval.mood].highlightHex,
                  }}
                >
                  {NANNUFLAY_DUOTONE_PRESETS[sijilmasaEval.mood].label.toUpperCase()} · 12FPS
                </span>
                <span className="text-[11px] text-[#CBD5E1] truncate">
                  {sijilmasaEval.shot.voCueEnglish}
                </span>
              </div>
              <span
                dir="rtl"
                className="text-xs text-[#F2D399] font-medium whitespace-nowrap shrink-0"
              >
                {sijilmasaEval.shot.voCueArabic}
              </span>
            </>
          ) : playbackMode === 'sequence' && seqEval ? (
            <>
              <div className="flex items-center gap-2 min-w-0">
                <span className="px-2 py-0.5 rounded bg-[#262014] border border-[#E5A93B]/60 text-[#F5D093] text-[11px] font-semibold whitespace-nowrap">
                  {seqEval.shot.label}
                </span>
                {seqEval.shot.shortClip && (
                  <span className="px-1.5 py-0.5 rounded bg-[#0E2433] border border-[#38BDF8]/40 text-[#38BDF8] font-mono-data text-[10px] whitespace-nowrap">
                    SHORT · {seqEval.shot.clipId}
                  </span>
                )}
                <span className="text-[11px] text-[#CBD5E1] truncate">
                  {seqEval.shot.voCueEnglish}
                </span>
              </div>
              <span
                dir="rtl"
                className="text-xs text-[#F2D399] font-medium whitespace-nowrap shrink-0"
              >
                {seqEval.shot.voCueArabic}
              </span>
            </>
          ) : (
            <>
              <div className="flex items-center gap-1.5 min-w-0">
                <Camera className="w-3.5 h-3.5 text-[#94A3B8] shrink-0" />
                <span className="text-[11px] text-[#94A3B8] mr-1 whitespace-nowrap">
                  Gate Angles:
                </span>
                <button
                  type="button"
                  onClick={() => handleSelectCameraPreset('orbit')}
                  className={`px-2 py-0.5 text-[11px] rounded border transition-colors cursor-pointer whitespace-nowrap ${
                    cameraPreset === 'orbit' && !freeLook
                      ? 'bg-[#262014] border-[#E5A93B] text-[#F5D093] font-semibold'
                      : 'bg-[#141923] border-white/10 text-[#94A3B8] hover:text-white'
                  }`}
                >
                  5s Orbit
                </button>
                {stillPresets.map((preset) => {
                  const active = cameraPreset === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => handleSelectCameraPreset(preset.id)}
                      title={preset.focusNote}
                      className={`px-2 py-0.5 text-[11px] rounded border transition-colors cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-[#262014] border-[#E5A93B] text-[#F5D093] font-semibold'
                          : 'bg-[#141923] border-white/10 text-[#94A3B8] hover:text-white'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>

              {groundingAudit && (
                <div
                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded border text-[11px] font-mono-data shrink-0 ${
                    groundingAudit.passed
                      ? 'bg-[#10241C] border-[#285E45] text-[#7BE0AE]'
                      : 'bg-[#2B1719] border-[#753036] text-[#F59A9E]'
                  }`}
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>
                    {groundingAudit.floatingProps.length} Floating · {groundingAudit.checkedCount}/
                    {groundingAudit.checkedCount} Grounded
                  </span>
                </div>
              )}
            </>
          )}
        </div>

        {/* Full-Viewport Cinema Matte Stage (16:9 Long-Form or 9:16 Vertical Shorts) */}
        <div
          className="flex-1 min-h-0 relative bg-[#07080B] flex items-center justify-center p-2 overflow-hidden"
          onDragOver={(e) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'copy';
          }}
          onDrop={(e) => {
            e.preventDefault();
            const dropped = e.dataTransfer.files?.[0];
            if (!dropped) return;
            if (/\.(spz|splat|ply|ksplat|sog)$/i.test(dropped.name)) {
              void handleLoadSplatFile(dropped);
            } else if (/\.(glb|gltf)$/i.test(dropped.name)) {
              void handleLoadBlenderGlbFile(dropped);
            } else if (/\.json$/i.test(dropped.name)) {
              void handleLoadAudioJson(dropped);
            } else if (/\.(wav|mp3|m4a|ogg)$/i.test(dropped.name)) {
              void handleLoadWavFile(dropped);
            }
          }}
        >
          {/* Exact Aspect-Locked Cinema Viewport Frame */}
          <div
            className={`relative overflow-hidden bg-[#0E1119] border border-white/15 shadow-2xl transition-[width,height] duration-200 ${
              aspectMode === '9:16'
                ? 'h-full aspect-[9/16] max-w-full'
                : 'w-full h-full max-w-full max-h-full'
            }`}
          >
            <div ref={hostRef} className="w-full h-full" />

            {/* WebGL Context Lost Recovery Overlay */}
            {webglContextLost && (
              <div className="absolute inset-0 z-30 bg-[#0A0B0E]/90 backdrop-blur-sm flex flex-col items-center justify-center gap-2 text-center p-6">
                <AlertTriangle className="w-6 h-6 text-[#E5A93B]" />
                <p className="text-sm font-semibold text-[#F4F4F5]">
                  WebGL2 Context Interrupted
                </p>
                <p className="text-xs text-[#94A3B8] max-w-xs">
                  Waiting for GPU context restoration. Your active frame and chapter state are preserved.
                </p>
              </div>
            )}

            {/* Aspect-Aware Safe-Zone Overlay (Bottom 22% Shorts UI / Bottom 12% 16:9 Captions) */}
            {showSafeZones && (
              <div className="pointer-events-none absolute inset-0 z-10">
                {/* Action/Title Safe Inner Frame */}
                <div
                  className="absolute border border-dashed border-[#38BDF8]/45"
                  style={{
                    top: `${safeZone.topSafePct}%`,
                    bottom: `${safeZone.bottomSafePct}%`,
                    left: `${safeZone.sideSafePct}%`,
                    right: `${safeZone.sideSafePct}%`,
                  }}
                />
                {/* Bottom Reserved Caption / Shorts UI Band */}
                <div
                  className="absolute left-0 right-0 bottom-0 bg-[#38BDF8]/10 border-t border-[#38BDF8]/65 flex flex-col items-center justify-start pt-1.5 px-3"
                  style={{ height: `${safeZone.bottomSafePct}%` }}
                >
                  <span className="font-mono-data text-[9px] tracking-wider uppercase text-[#38BDF8]/90">
                    {aspectMode === '9:16'
                      ? '9:16 SHORTS UI SAFE ZONE (BOTTOM 22% RESERVED)'
                      : '16:9 ARABIC CAPTION SAFE ZONE (BOTTOM 12% RESERVED)'}
                  </span>
                  {(playbackMode === 'sequence' && seqEval) ||
                  (playbackMode === 'sijilmasa_dls60' && sijilmasaEval) ||
                  (playbackMode === 'sijilmasa_ch1' && activeCh1Shot) ? (
                    <span
                      dir={playbackMode === 'sijilmasa_ch1' ? 'ltr' : 'rtl'}
                      className="mt-1 text-center text-xs sm:text-sm font-medium text-[#FFF6E5] drop-shadow-[0_1px_3px_rgba(0,0,0,0.95)] line-clamp-1"
                    >
                      {playbackMode === 'sijilmasa_ch1' && activeCh1Shot
                        ? `${activeCh1Shot.label} · ${activeCh1Shot.startSec.toFixed(2)}s–${activeCh1Shot.endSec.toFixed(2)}s`
                        : playbackMode === 'sijilmasa_dls60'
                          ? sijilmasaEval?.shot.voCueArabic
                          : seqEval?.shot.voCueArabic}
                    </span>
                  ) : null}
                </div>
              </div>
            )}

            {/* Minimal Frosted Corner Readout (Zero Obstruction of Subject) */}
            <div className="pointer-events-none absolute top-2.5 left-3 right-3 z-20 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                {playbackMode === 'sijilmasa_ch1' && (
                  <div
                    data-active-scene-id={diag?.chapter1SceneId ?? activeCh1Shot?.sceneId ?? ''}
                    className="bg-[#1B160C]/85 backdrop-blur-sm border border-[#E5A93B]/55 rounded px-2.5 py-1 text-[10px] font-mono-data text-[#FFF1D4] whitespace-nowrap font-semibold"
                  >
                    SHOT {activeCh1Shot ? `${activeCh1Shot.shotIndex + 1}/${SIJILMASA_CH1_SHOTS.length}` : `1/${SIJILMASA_CH1_SHOTS.length}`} ·{' '}
                    {diag?.chapter1SceneId ?? activeCh1Shot?.sceneId ?? SIJILMASA_CH1_SHOTS[0]?.sceneId ?? 'SH01_sahara_horizon_951'} · {timeSec}s/{SIJILMASA_CH1_DURATION_SEC.toFixed(2)}s
                  </div>
                )}
                <div className="bg-black/50 backdrop-blur-sm border border-white/10 rounded px-2.5 py-1 text-[10px] font-mono-data text-[#E2E8F0] whitespace-nowrap">
                  {aspectMode} · vFOV {(diag?.cameraVFovDeg ?? 40).toFixed(1)}°
                  {diag?.portraitVFovClamped ? ' (≤52° CLAMP)' : ''}
                  {diag && diag.portraitDollyOffsetM > 0.01
                    ? ` · DOLLY +${diag.portraitDollyOffsetM.toFixed(2)}m`
                    : ''}
                </div>
              </div>

              {diag && (
                <div className="bg-black/50 backdrop-blur-sm border border-white/10 rounded px-2.5 py-1 text-[10px] font-mono-data text-[#94A3B8] whitespace-nowrap">
                  {playbackMode === 'sijilmasa_ch1'
                    ? `MESH ${diag.chapter1MeshCount ?? 0} · DC ${diag.drawCalls} · GEO ${diag.memoryGeometries} · TEX ${diag.memoryTextures}`
                    : `DC ${diag.drawCalls} · GEO ${diag.memoryGeometries} · TEX ${diag.memoryTextures} · TEXEL ${diag.shadowWorldUnitsPerTexel.toFixed(3)}m`}
                </div>
              )}
            </div>

            {!showSafeZones && (
              <div className="pointer-events-none absolute bottom-2.5 left-3 z-20 flex flex-wrap items-center gap-2">
                <div className="bg-black/50 backdrop-blur-sm border border-white/10 rounded px-2.5 py-1 text-[10px] font-mono-data text-[#E2E8F0]">
                  {playbackMode === 'single_set' && activeStillObj
                    ? `STILL · ${activeStillObj.label.toUpperCase()} · FOV ${activeStillObj.fov}°`
                    : `CAM ${activeFps} FPS · F${String(frame).padStart(3, '0')}/${maxFrames} (${timeSec}s/${durationSec.toFixed(1)}s)`}
                </div>
                {showPuppet && (
                  <div className="bg-black/50 backdrop-blur-sm border border-[#E5A93B]/30 rounded px-2.5 py-1 text-[10px] font-mono-data text-[#F2C783]">
                    PUPPET {PUPPET_FPS} FPS · {diag?.puppetMouthShape ?? puppetSnap.mouthShape}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Sijilmasa Ch.1 Dynamic 24-Shot Track (SH01–SH24 from CHAPTER_1_BUILDERS · 0.00s–119.60s) */}
        {playbackMode === 'sijilmasa_ch1' && (
          <div className="px-4 py-2 border-t border-white/10 bg-[#0D1017] shrink-0">
            <div className="relative h-8 rounded bg-[#07080B] border border-white/10 overflow-hidden flex">
              {SIJILMASA_CH1_SHOTS.map((shot) => {
                const spanPct = ((shot.endSec - shot.startSec) / SIJILMASA_CH1_DURATION_SEC) * 100;
                const isCurrent = activeCh1Shot?.sceneId === shot.sceneId;
                return (
                  <button
                    key={shot.sceneId}
                    type="button"
                    title={`${shot.label} (${shot.startSec.toFixed(2)}s–${shot.endSec.toFixed(2)}s · ${shot.sceneId})`}
                    onClick={() => handleScrubFrame(Math.round(shot.startSec * SIJILMASA_CH1_FPS))}
                    style={{ width: `${spanPct}%` }}
                    className={`relative h-full px-1 text-left text-[9px] font-mono-data border-r border-white/10 border-t-2 last:border-r-0 truncate transition-colors cursor-pointer ${
                      isCurrent
                        ? 'bg-[#262014] border-t-[#E5A93B] text-[#FFF1D4] font-semibold'
                        : 'bg-[#10131C] border-t-[#E5A93B]/45 text-[#808A9D] hover:bg-[#181E2C] hover:text-[#E2E8F0]'
                    }`}
                  >
                    {shot.label}
                  </button>
                );
              })}
              <div
                style={{ left: `${(frame / SIJILMASA_CH1_TOTAL_FRAMES) * 100}%` }}
                className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-[#FFF0D4]"
              />
            </div>
          </div>
        )}

        {/* Sijilmasa DLS-60 14-Shot Rapid Cut Track (0–60s, 12fps Stepped) */}
        {playbackMode === 'sijilmasa_dls60' && (
          <div className="px-4 py-2 border-t border-white/10 bg-[#0D1017] shrink-0">
            <div className="relative h-8 rounded bg-[#07080B] border border-white/10 overflow-hidden flex">
              {SIJILMASA_DLS60_SHOTS.map((shot) => {
                const spanPct =
                  ((shot.endSec - shot.startSec) / SIJILMASA_DLS60_DURATION_SEC) * 100;
                const isCurrent = sijilmasaEval?.shot.id === shot.id;
                const moodPreset = NANNUFLAY_DUOTONE_PRESETS[shot.mood];
                return (
                  <button
                    key={shot.id}
                    type="button"
                    title={`${shot.label} (${shot.startSec}–${shot.endSec}s · ${moodPreset.label})`}
                    onClick={() =>
                      handleScrubFrame(Math.round(shot.startSec * SIJILMASA_DLS60_TRANSPORT_FPS))
                    }
                    style={{
                      width: `${spanPct}%`,
                      borderTopColor: moodPreset.highlightHex,
                    }}
                    className={`relative h-full px-1 text-left text-[9px] font-mono-data border-r border-white/10 border-t-2 last:border-r-0 truncate transition-colors cursor-pointer ${
                      isCurrent
                        ? 'bg-[#262014] text-[#FFF1D4] font-semibold'
                        : 'bg-[#10131C] text-[#808A9D] hover:bg-[#181E2C] hover:text-[#E2E8F0]'
                    }`}
                  >
                    #{shot.index}
                  </button>
                );
              })}
              <div
                style={{ left: `${(frame / SIJILMASA_DLS60_TOTAL_FRAMES) * 100}%` }}
                className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-[#FFF0D4]"
              />
            </div>
          </div>
        )}

        {/* Phase 4/5 Visual 4-Shot Timeline Track (with Short-Clip Brackets) */}
        {playbackMode === 'sequence' && (
          <div className="px-4 py-2 border-t border-white/10 bg-[#0D1017] shrink-0">
            <div className="relative h-7 rounded bg-[#07080B] border border-white/10 overflow-hidden flex">
              {PHASE4_SHOTS.map((shot) => {
                const spanPct =
                  ((shot.endFrame - shot.startFrame + 1) / (PHASE4_TOTAL_FRAMES + 1)) * 100;
                const isCurrent = seqEval?.shot.id === shot.id;
                return (
                  <button
                    key={shot.id}
                    type="button"
                    onClick={() => handleScrubFrame(shot.startFrame)}
                    style={{ width: `${spanPct}%` }}
                    className={`relative h-full px-2 text-left text-[10px] font-mono-data border-r border-white/10 last:border-r-0 truncate transition-colors cursor-pointer ${
                      isCurrent
                        ? 'bg-[#262014] text-[#F5D093] font-semibold'
                        : 'bg-[#10131C] text-[#808A9D] hover:bg-[#181E2C] hover:text-[#E2E8F0]'
                    }`}
                  >
                    {shot.shortClip && (
                      <span className="absolute top-0 left-0 right-0 h-0.5 bg-[#38BDF8]" />
                    )}
                    {shot.label}
                  </button>
                );
              })}

              {PHASE4_TIMELINE_CUES.filter((c) => c.kind === 'impact_spark').map((cue) => (
                <div
                  key={cue.frame}
                  title={cue.label}
                  style={{ left: `${(cue.frame / PHASE4_TOTAL_FRAMES) * 100}%` }}
                  className="pointer-events-none absolute bottom-0 w-1 h-2.5 bg-[#E5A93B]"
                />
              ))}

              <div
                style={{ left: `${(frame / PHASE4_TOTAL_FRAMES) * 100}%` }}
                className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-[#FFF0D4]"
              />
            </div>
          </div>
        )}

        {/* Bottom Transport Bar */}
        <div className="h-14 px-5 border-t border-[#252B36] bg-[#131822] flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => {
              if (freeLook) setFreeLook(false);
              if (playbackMode === 'single_set' && cameraPreset !== 'orbit') {
                handleSelectCameraPreset('orbit');
              }
              setIsPlaying((p) => !p);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded bg-[#E89B3C] hover:bg-[#F3AA4B] text-[#11141B] transition-colors cursor-pointer shrink-0"
          >
            {isPlaying &&
            !freeLook &&
            (playbackMode === 'sequence' ||
              playbackMode === 'sijilmasa_dls60' ||
              playbackMode === 'sijilmasa_ch1' ||
              cameraPreset === 'orbit') ? (
              <>
                <Pause className="w-3.5 h-3.5" />
                <span>Pause</span>
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5" />
                <span>
                  {playbackMode === 'sijilmasa_ch1'
                    ? 'Play 120s'
                    : playbackMode === 'sijilmasa_dls60'
                      ? 'Play 83s'
                      : playbackMode === 'sequence'
                        ? 'Play 15s'
                        : 'Play 5s'}
                </span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => handleScrubFrame(frame - 1)}
            className="px-2 py-1 text-xs font-mono-data bg-[#1C2230] hover:bg-[#262E40] border border-[#2C3546] rounded text-[#D8DFEC] cursor-pointer"
          >
            -1f
          </button>
          <button
            type="button"
            onClick={() => handleScrubFrame(frame + 1)}
            className="px-2 py-1 text-xs font-mono-data bg-[#1C2230] hover:bg-[#262E40] border border-[#2C3546] rounded text-[#D8DFEC] cursor-pointer"
          >
            +1f
          </button>

          <input
            type="range"
            min={0}
            max={maxFrames}
            step={1}
            value={Math.min(frame, maxFrames)}
            onChange={(e) => {
              setIsPlaying(false);
              handleScrubFrame(Number(e.target.value));
            }}
            aria-label="Timeline frame scrubber"
            className="flex-1 accent-[#E89B3C] cursor-pointer"
          />

          <button
            type="button"
            onClick={() => setSoundEnabled((s) => !s)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded border transition-colors cursor-pointer shrink-0 ${
              soundEnabled
                ? 'bg-[#172A24] border-[#38A879] text-[#8CE8BE]'
                : 'bg-[#1A202D] border-[#2C3546] text-[#A8B2C4] hover:text-white'
            }`}
          >
            {soundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            <span>{soundEnabled ? 'SFX On' : 'SFX Muted'}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowPuppet((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded border transition-colors cursor-pointer shrink-0 ${
              showPuppet
                ? 'bg-[#2B241A] border-[#E89B3C] text-[#F5D093]'
                : 'bg-[#1A202D] border-[#2C3546] text-[#A8B2C4] hover:text-white'
            }`}
          >
            <User className="w-3.5 h-3.5" />
            <span>{showPuppet ? 'Puppet On' : 'Hidden'}</span>
          </button>

          <button
            type="button"
            onClick={() => setFreeLook((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded border transition-colors cursor-pointer shrink-0 ${
              freeLook
                ? 'bg-[#26334D] border-[#6B9BF2] text-[#E6F0FF]'
                : 'bg-[#1A202D] border-[#2C3546] text-[#A8B2C4] hover:text-white'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            <span>{freeLook ? 'Free-Look' : 'Orbit'}</span>
          </button>
        </div>
      </div>

      {/* Right Director, Phase 5 Render, 2D FX & Shader Rail */}
      <aside className="w-80 shrink-0 border-l border-[#252B36] bg-[#131720] flex flex-col overflow-y-auto">
        <div className="px-4 py-3 border-b border-[#252B36] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Sliders className="w-3.5 h-3.5 text-[#E89B3C]" />
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[#F3F0E8]">
              Director & Render Rail
            </h2>
          </div>
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1 text-[11px] text-[#8C96A8] hover:text-[#F3F0E8] cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            Reset
          </button>
        </div>

        <div className="p-4 space-y-5 text-xs">
          {/* Studio Light Controls (Exposure, 3-Point Key/Rim/Fill Rig, Angle, Tint, Fog & Shadows) */}
          <section className="space-y-3 pb-4 border-b border-[#222834]">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setShowLightControls((v) => !v)}
                className="flex items-center gap-1.5 text-left cursor-pointer group"
              >
                <Sun className="w-3.5 h-3.5 text-[#E89B3C]" />
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#E89B3C] group-hover:text-[#FFD28A]">
                  Light Controls
                </h3>
                <span className="text-[10px] text-[#7D899E] font-mono-data">
                  {showLightControls ? '▾' : '▸'}
                </span>
              </button>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    updateLighting({ shadowsEnabled: !lightingControls.shadowsEnabled })
                  }
                  className={`px-2 py-0.5 text-[10px] font-mono-data rounded border transition-colors cursor-pointer ${
                    lightingControls.shadowsEnabled
                      ? 'bg-[#1D2A1F] border-[#38A879]/70 text-[#8CE8BE]'
                      : 'bg-[#1A1F2B] border-white/10 text-[#8B95A8] hover:text-white'
                  }`}
                >
                  {lightingControls.shadowsEnabled ? 'Shadows On' : 'Shadows Off'}
                </button>
                <button
                  type="button"
                  onClick={handleResetLighting}
                  title="Reset lighting to shot default"
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] rounded bg-[#181E2B] hover:bg-[#232C3F] border border-white/10 text-[#9BA5B7] hover:text-white cursor-pointer"
                >
                  <RotateCcw className="w-2.5 h-2.5" />
                </button>
              </div>
            </div>

            {showLightControls && (
              <div className="space-y-3">
                {/* Lighting Mood Presets */}
                <div className="grid grid-cols-2 gap-1.5">
                  {STAGE_LIGHTING_PRESETS.map((preset) => {
                    const active = lightingControls.presetId === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => applyLightingPreset(preset)}
                        className={`flex items-center gap-1.5 px-2 py-1 text-[10px] rounded border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#262014] border-[#E89B3C] text-[#FFF1D4] font-semibold'
                            : 'bg-[#151B26] border-white/10 text-[#9BA5B7] hover:text-white hover:border-white/20'
                        }`}
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-sm shrink-0 border border-white/20"
                          style={{
                            background: `linear-gradient(135deg, ${preset.swatch[0]} 50%, ${preset.swatch[1]} 50%)`,
                          }}
                        />
                        <span className="truncate">{preset.label}</span>
                      </button>
                    );
                  })}
                </div>

                {/* ACES Filmic Exposure & Core 3-Point Intensities */}
                <div className="space-y-2.5">
                  <SliderField
                    label="Exposure (ACES)"
                    value={lightingControls.exposure}
                    min={0.5}
                    max={2.2}
                    step={0.02}
                    onChange={(v) => updateLighting({ exposure: v })}
                  />
                  <SliderField
                    label="Key Light Intensity"
                    value={lightingControls.keyIntensity}
                    min={0}
                    max={2.5}
                    step={0.05}
                    formatValue={(v) => `${v.toFixed(2)}×`}
                    onChange={(v) => updateLighting({ keyIntensity: v })}
                  />
                  <SliderField
                    label="Key Azimuth Angle"
                    value={lightingControls.keyAzimuthDeg}
                    min={-180}
                    max={180}
                    step={2}
                    formatValue={(v) => `${v > 0 ? '+' : ''}${Math.round(v)}°`}
                    onChange={(v) => updateLighting({ keyAzimuthDeg: v })}
                  />
                  <SliderField
                    label="Key Elevation"
                    value={lightingControls.keyElevationDeg}
                    min={-45}
                    max={60}
                    step={1}
                    formatValue={(v) => `${v > 0 ? '+' : ''}${Math.round(v)}°`}
                    onChange={(v) => updateLighting({ keyElevationDeg: v })}
                  />
                  <SliderField
                    label="Rim Light Intensity"
                    value={lightingControls.rimIntensity}
                    min={0}
                    max={2.5}
                    step={0.05}
                    formatValue={(v) => `${v.toFixed(2)}×`}
                    onChange={(v) => updateLighting({ rimIntensity: v })}
                  />
                  <SliderField
                    label="Ambient / Fill"
                    value={lightingControls.ambientIntensity}
                    min={0}
                    max={2.5}
                    step={0.05}
                    formatValue={(v) => `${v.toFixed(2)}×`}
                    onChange={(v) => updateLighting({ ambientIntensity: v })}
                  />
                  <SliderField
                    label="Atmospheric Fog"
                    value={lightingControls.fogMultiplier}
                    min={0}
                    max={2.5}
                    step={0.05}
                    formatValue={(v) => `${v.toFixed(2)}×`}
                    onChange={(v) => updateLighting({ fogMultiplier: v })}
                  />
                </div>

                {/* Key & Rim Color Tint Overrides */}
                <div className="grid grid-cols-2 gap-2.5 pt-1">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[10px]">
                      <span className="text-[#9BA5B7]">Key Tint</span>
                      {lightingControls.keyColorOverride ? (
                        <button
                          type="button"
                          onClick={() => updateLighting({ keyColorOverride: null })}
                          className="text-[#E89B3C] hover:underline cursor-pointer"
                        >
                          Shot
                        </button>
                      ) : (
                        <span className="text-[#64748B] font-mono-data">Auto</span>
                      )}
                    </div>
                    <input
                      type="color"
                      aria-label="Key light tint color"
                      value={lightingControls.keyColorOverride ?? '#ffb44c'}
                      onChange={(e) => updateLighting({ keyColorOverride: e.target.value })}
                      className="w-full h-7 rounded bg-[#1B2230] border border-[#2D3648] cursor-pointer"
                    />
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[10px]">
                      <span className="text-[#9BA5B7]">Rim Tint</span>
                      {lightingControls.rimColorOverride ? (
                        <button
                          type="button"
                          onClick={() => updateLighting({ rimColorOverride: null })}
                          className="text-[#E89B3C] hover:underline cursor-pointer"
                        >
                          Shot
                        </button>
                      ) : (
                        <span className="text-[#64748B] font-mono-data">Auto</span>
                      )}
                    </div>
                    <input
                      type="color"
                      aria-label="Rim light tint color"
                      value={lightingControls.rimColorOverride ?? '#4576a8'}
                      onChange={(e) => updateLighting({ rimColorOverride: e.target.value })}
                      className="w-full h-7 rounded bg-[#1B2230] border border-[#2D3648] cursor-pointer"
                    />
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* Nànnuflày Duotone Moods (Pass C) & Flow Horizon Cyclorama */}
          <section className="space-y-2.5 pb-4 border-b border-[#222834]">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-[#F2B58D]" />
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#F2B58D]">
                  Nànnuflày Duotone &amp; Horizon
                </h3>
              </div>
              <button
                type="button"
                onClick={() =>
                  handleSwitchMode(
                    playbackMode === 'sijilmasa_ch1' ? 'sijilmasa_dls60' : 'sijilmasa_ch1'
                  )
                }
                className={`px-2 py-0.5 text-[10px] rounded border cursor-pointer ${
                  playbackMode === 'sijilmasa_ch1'
                    ? 'bg-[#262014] border-[#E5A93B] text-[#FFF1D4] font-semibold'
                    : playbackMode === 'sijilmasa_dls60'
                      ? 'bg-[#D61A10] border-[#F26658] text-white font-semibold'
                      : 'bg-[#1A2130] border-white/15 text-[#CBD5E1] hover:text-white'
                }`}
              >
                {playbackMode === 'sijilmasa_ch1'
                  ? 'Ch1 01:59 Live'
                  : playbackMode === 'sijilmasa_dls60'
                    ? '83s Short Live'
                    : 'Load Ch1'}
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  { id: 'auto', label: 'Auto (By Set)', s: '#2E476B', h: '#D99B52' },
                  { id: 'none', label: 'Off (Classic)', s: '#253352', h: '#FFB56B' },
                  ...NANNUFLAY_DUOTONE_LIST.map((p) => ({
                    id: p.id as DuotoneMoodSelection,
                    label: p.label,
                    s: p.shadowHex,
                    h: p.highlightHex,
                  })),
                ] as Array<{ id: DuotoneMoodSelection; label: string; s: string; h: string }>
              ).map((opt) => {
                const active = duotoneSelection === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setDuotoneSelection(opt.id);
                      stageRef.current?.setDuotoneMood(opt.id);
                    }}
                    className={`flex items-center justify-between gap-1.5 px-2 py-1 text-[10px] rounded border cursor-pointer transition-colors ${
                      active
                        ? 'bg-[#262014] border-[#E5A93B] text-[#FFF1D4] font-semibold'
                        : 'bg-[#141923] border-white/10 text-[#94A3B8] hover:text-white'
                    }`}
                  >
                    <span className="truncate">{opt.label}</span>
                    <span className="inline-flex items-center gap-0.5 shrink-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full border border-white/25"
                        style={{ backgroundColor: opt.s }}
                      />
                      <span
                        className="w-2.5 h-2.5 rounded-full border border-white/25"
                        style={{ backgroundColor: opt.h }}
                      />
                    </span>
                  </button>
                );
              })}
            </div>

            <SliderField
              label="Pass C Duotone Grade"
              value={duotoneStrength}
              min={0}
              max={1.0}
              step={0.02}
              onChange={(v) => {
                setDuotoneStrength(v);
                stageRef.current?.setDuotoneStrength(v);
              }}
            />

            <label className="block space-y-1">
              <span className="text-[10px] uppercase tracking-wider text-[#94A3B8]">
                Flow Horizon Cyclorama (r=55, Ink-Skip)
              </span>
              <select
                value={selectedFlowPackId}
                onChange={(e) => setSelectedFlowPackId(e.target.value)}
                className="w-full px-2 py-1.5 rounded bg-[#0E131D] border border-white/15 text-[11px] text-[#E2E8F0] outline-none"
              >
                <option value="procedural">Procedural Saharan Horizon (Fallback)</option>
                {savedFlowPacks.map((p) => (
                  <option key={p.packId} value={p.packId}>
                    Flow Pack: {p.name}
                  </option>
                ))}
              </select>
            </label>
          </section>

          {/* Active Shot Camera & Transition Controls (83s Short only) */}
          {playbackMode === 'sijilmasa_dls60' && (
          <section className="space-y-2.5 pb-4 border-b border-[#222834]">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <Camera className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#38BDF8] truncate">
                  Active Shot Camera &amp; Transition
                </h3>
              </div>
              <span className="font-mono-data text-[10px] text-[#CBD5E1] shrink-0">
                #{activeEditableShot.index}/{SIJILMASA_DLS60_SHOTS.length}
              </span>
            </div>

            <div className="flex items-center justify-between gap-2 px-2 py-1 rounded bg-[#0C1018] border border-white/10">
              <span className="text-[11px] text-[#F3F0E8] font-medium truncate">
                {activeEditableShot.label}
              </span>
              {playbackMode !== 'sijilmasa_dls60' && (
                <button
                  type="button"
                  onClick={() => handleSwitchMode('sijilmasa_dls60')}
                  className="px-1.5 py-0.5 text-[9px] rounded bg-[#D61A10] text-white font-semibold cursor-pointer shrink-0"
                >
                  Open 83s
                </button>
              )}
            </div>

            <div className="space-y-1">
              <span className="text-[10px] uppercase tracking-wider text-[#94A3B8] block">
                Camera Move
              </span>
              <div className="grid grid-cols-3 gap-1">
                {SHOT_CAMERA_MOVE_OPTIONS.map((opt) => {
                  const active = activeShotOverride.cameraMove === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() =>
                        handleUpdateShotOverride(activeEditableShot.id, {
                          cameraMove: opt.id as ShotCameraMoveType,
                        })
                      }
                      className={`px-1.5 py-1 text-[10px] rounded border cursor-pointer transition-colors truncate ${
                        active
                          ? 'bg-[#0E2433] border-[#38BDF8] text-[#E0F2FE] font-semibold'
                          : 'bg-[#141923] border-white/10 text-[#94A3B8] hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <SliderField
              label="Move Speed"
              value={activeShotOverride.moveSpeed}
              min={0.0}
              max={2.0}
              step={0.05}
              onChange={(v) =>
                handleUpdateShotOverride(activeEditableShot.id, { moveSpeed: v })
              }
            />

            <SliderField
              label="Camera Punch"
              value={cameraDynamics.cameraPunch}
              min={0.0}
              max={2.0}
              step={0.05}
              onChange={(v) => handleUpdateCameraDynamics({ cameraPunch: v })}
            />

            <SliderField
              label="Impact Shake"
              value={cameraDynamics.shakeIntensity}
              min={0.0}
              max={2.0}
              step={0.05}
              onChange={(v) => handleUpdateCameraDynamics({ shakeIntensity: v })}
            />

            <div className="space-y-1">
              <span className="text-[10px] uppercase tracking-wider text-[#94A3B8] block">
                Transition In
              </span>
              <div className="grid grid-cols-2 gap-1">
                {SHOT_TRANSITION_OPTIONS.map((opt) => {
                  const active = activeShotOverride.transitionIn === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() =>
                        handleUpdateShotOverride(activeEditableShot.id, {
                          transitionIn: opt.id as ShotTransitionInType,
                        })
                      }
                      className={`px-2 py-1 text-[10px] rounded border cursor-pointer transition-colors truncate ${
                        active
                          ? 'bg-[#262014] border-[#E5A93B] text-[#FFF1D4] font-semibold'
                          : 'bg-[#141923] border-white/10 text-[#94A3B8] hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </section>
          )}

          {/* Phase 5: Deterministic Render, Contact SFX & Arabic VO Export */}
          <section className="space-y-2.5 pb-4 border-b border-[#222834]">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Clapperboard className="w-3.5 h-3.5 text-[#E89B3C]" />
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#E89B3C]">
                  Phase 5 · Render & Audio Mux
                </h3>
              </div>
              <span className="font-mono-data text-[10px] text-[#94A3B8]">
                {exportDims.width}×{exportDims.height}
              </span>
            </div>

            {/* Resolution Selector (720p vs 1080p Full HD, H.264 High L5.0 avc1.640032) */}
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  { id: '720p', label: '720p HD' },
                  { id: '1080p', label: '1080p Full HD' },
                ] as Array<{ id: LookDevExportResolution; label: string }>
              ).map((resOpt) => {
                const active = exportResolution === resOpt.id;
                const d = resolveLookDevExportDimensions(resOpt.id, aspectMode);
                return (
                  <button
                    key={resOpt.id}
                    type="button"
                    onClick={() => setExportResolution(resOpt.id)}
                    className={`px-2 py-1.5 rounded border text-left transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#262014] border-[#E5A93B] text-[#FFF1D4]'
                        : 'bg-[#141923] border-white/10 text-[#94A3B8] hover:text-white'
                    }`}
                  >
                    <div className="text-[11px] font-semibold leading-tight">{resOpt.label}</div>
                    <div className="font-mono-data text-[9px] opacity-80">
                      {d.width}×{d.height} · {resOpt.id === '1080p' ? '12 Mbps' : '7 Mbps'}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Direct WAV Voiceover Upload for Live Sync & 1080p MP4 AAC Mux */}
            <div className="space-y-1.5">
              <input
                ref={wavInputRef}
                type="file"
                accept=".wav,audio/wav,audio/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  void handleLoadWavFile(f);
                  e.target.value = '';
                }}
              />
              {uploadedWav ? (
                <div className="p-2 rounded bg-[#10241C] border border-[#285E45] flex items-center justify-between gap-2 text-[10px]">
                  <div className="min-w-0">
                    <div className="text-[#8CE6BC] font-semibold truncate">
                      WAV Mux: {uploadedWav.fileName}
                    </div>
                    <div className="font-mono-data text-[#A8C9BC]">
                      {uploadedWav.durationSec.toFixed(1)}s · 48kHz AAC ready
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleClearUploadedWav}
                    title="Remove uploaded WAV track"
                    className="p-1 rounded bg-[#1B332C] hover:bg-[#26463D] text-[#D7F5E8] cursor-pointer shrink-0"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => wavInputRef.current?.click()}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium rounded bg-[#152030] hover:bg-[#1D2B40] border border-[#38BDF8]/40 text-[#BDE5FE] transition-colors cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5 text-[#38BDF8]" />
                  <span>Upload Voiceover .WAV (Mux into MP4)</span>
                </button>
              )}
              {wavError && <p className="text-[10px] text-[#F28B82] leading-snug">{wavError}</p>}
            </div>

            <button
              type="button"
              onClick={handleExportPhase5Mp4}
              disabled={isExporting}
              className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold rounded bg-[#E89B3C] hover:bg-[#F3AA4B] disabled:opacity-60 text-[#11141B] transition-colors cursor-pointer"
            >
              {isExporting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>
                    Rendering {exportProg.percent}% ({exportProg.frame}/{exportProg.totalFrames})
                  </span>
                </>
              ) : (
                <>
                  <Download className="w-3.5 h-3.5" />
                  <span>
                    Render{' '}
                    {playbackMode === 'sijilmasa_ch1'
                      ? '01:59 (119.6s)'
                      : playbackMode === 'sijilmasa_dls60'
                        ? '83s'
                        : '15s'}{' '}
                    {exportResolution === '1080p' ? '1080p Full HD' : '720p'} MP4
                    {uploadedWav
                      ? ' + WAV'
                      : playbackMode === 'sijilmasa_ch1'
                        ? ' + VO'
                        : ''}
                  </span>
                </>
              )}
            </button>

            {exportStatus && (
              <p className="text-[11px] text-[#9AC6F5] leading-snug">{exportStatus}</p>
            )}

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleDownloadSfxWav}
                className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-[11px] rounded bg-[#1A2130] hover:bg-[#232D42] border border-[#2A3448] text-[#D8DFEC] cursor-pointer"
              >
                <Music className="w-3 h-3 text-[#E89B3C]" />
                <span>SFX .wav</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadArabicSrt}
                className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-[11px] rounded bg-[#1A2130] hover:bg-[#232D42] border border-[#2A3448] text-[#D8DFEC] cursor-pointer"
              >
                <FileText className="w-3 h-3 text-[#E89B3C]" />
                <span>
                  {playbackMode === 'sijilmasa_dls60' ? '19-Cue Arabic .srt' : 'Arabic VO .srt'}
                </span>
              </button>
            </div>

            {/* Gate 2 Chunked Raw-Pipe CLI Mastering Presets */}
            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between">
                <span className="text-[10px] uppercase tracking-wider text-[#94A3B8]">
                  Chunked Raw-Pipe CLI (No JPEG)
                </span>
                <button
                  type="button"
                  onClick={handleCopyCli}
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] rounded bg-[#1B2230] border border-white/15 text-[#E2E8F0] cursor-pointer"
                >
                  {copiedCli ? (
                    <Check className="w-2.5 h-2.5 text-[#7BE0AE]" />
                  ) : (
                    <Copy className="w-2.5 h-2.5" />
                  )}
                  <span>{copiedCli ? 'Copied' : 'Copy CLI'}</span>
                </button>
              </div>
              <div className="grid grid-cols-2 gap-1">
                {(
                  [
                    { id: 'draft_540p', label: '540p / 12fps Draft' },
                    { id: 'short_9x16', label: '9:16 Short Cut' },
                    { id: 'contact_sheet', label: 'Contact-Sheet QA' },
                    { id: 'master_10bit_4k', label: '10-Bit 4K Master' },
                  ] as Array<{ id: CinemaMasterPreset; label: string }>
                ).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setMasterPreset(p.id)}
                    className={`px-2 py-1 text-[10px] rounded border cursor-pointer transition-colors ${
                      masterPreset === p.id
                        ? 'bg-[#262014] border-[#E5A93B] text-[#F5D093] font-semibold'
                        : 'bg-[#141923] border-white/10 text-[#94A3B8] hover:text-white'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              {masterPreset === 'short_9x16' && (
                <div className="flex items-center gap-1">
                  {PHASE4_SHORT_CLIPS.map((c) => (
                    <button
                      key={c.clipId}
                      type="button"
                      onClick={() => setSelectedClipId(c.clipId)}
                      className={`flex-1 px-1.5 py-0.5 text-[10px] font-mono-data rounded border cursor-pointer truncate ${
                        selectedClipId === c.clipId
                          ? 'bg-[#0E2433] border-[#38BDF8] text-[#38BDF8]'
                          : 'bg-[#141923] border-white/10 text-[#94A3B8]'
                      }`}
                    >
                      {c.clipId}
                    </button>
                  ))}
                </div>
              )}
              {(masterPreset === 'draft_540p' || masterPreset === 'master_10bit_4k') && (
                <div className="flex items-center justify-between text-[10px] text-[#94A3B8]">
                  <span>Parallel Playwright Workers</span>
                  <div className="flex items-center gap-1">
                    {[2, 4, 6].map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setWorkerCount(n)}
                        className={`px-1.5 py-0.5 rounded border font-mono-data cursor-pointer ${
                          workerCount === n
                            ? 'bg-[#262014] border-[#E5A93B] text-[#F5D093]'
                            : 'bg-[#141923] border-white/10 text-[#94A3B8]'
                        }`}
                      >
                        {n}x
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <div className="bg-[#07080B] border border-white/10 rounded px-2 py-1.5 font-mono-data text-[10px] text-[#9EB0CC] break-all">
                {cliCommand}
              </div>
            </div>
          </section>

          {/* Pass B: @sparkjsdev/spark Depth-Tested Gaussian Splat Inspector */}
          <section className="space-y-2.5 pb-4 border-b border-[#222834]">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-[#38BDF8]" />
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#38BDF8]">
                  Pass B · Spark Splat (.spz)
                </h3>
              </div>
              <div className="flex items-center gap-1">
                <input
                  ref={splatInputRef}
                  type="file"
                  accept=".spz,.splat,.ply,.ksplat,.sog"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    void handleLoadSplatFile(f);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  disabled={splatBusy}
                  onClick={() => splatInputRef.current?.click()}
                  className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] rounded bg-[#0E2433] hover:bg-[#143347] border border-[#38BDF8]/60 text-[#93D5FB] cursor-pointer"
                >
                  <Upload className="w-3 h-3" />
                  <span>{splatBusy ? 'Decoding...' : 'Load .spz'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleToggleSplatVisible(!splatVisible)}
                  className={`px-2 py-0.5 text-[10px] rounded border cursor-pointer ${
                    splatVisible
                      ? 'bg-[#142420] border-[#2B6E57] text-[#8CE6BC]'
                      : 'bg-[#171D28] border-white/10 text-[#94A3B8]'
                  }`}
                >
                  {splatVisible ? 'On' : 'Off'}
                </button>
              </div>
            </div>

            {splatInfo && (
              <div className="p-2 rounded bg-[#0B1018] border border-white/10 space-y-1 text-[10px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#E2E8F0] font-medium truncate">{splatInfo.fileName}</span>
                  {splatInfo.sourceKind === 'uploaded_file' && (
                    <button
                      type="button"
                      onClick={handleClearUploadedSplat}
                      title="Restore chapter demo relic splat"
                      className="p-0.5 rounded bg-[#1B2230] text-[#CBD5E1] cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
                <div className="font-mono-data text-[#94A3B8] flex items-center justify-between">
                  <span>{splatInfo.splatCount.toLocaleString()} splats</span>
                  <span>
                    {(splatInfo.byteLength / 1024).toFixed(1)} KB /{' '}
                    {(MAX_CHAPTER_SPLAT_BYTES / (1024 * 1024)).toFixed(0)} MB
                  </span>
                </div>
                <div className="font-mono-data text-[9px] text-[#7BE0AE]">
                  Pass B Hardware Depth-Tested · Sobel Skipped (Zero Halo)
                </div>
              </div>
            )}

            {splatError && (
              <p className="text-[10px] text-[#F28B82] leading-snug">{splatError}</p>
            )}

            <SliderField
              label="Splat Scale"
              value={splatScale}
              min={0.3}
              max={2.2}
              step={0.05}
              onChange={(v) => {
                setSplatScale(v);
                stageRef.current?.setSplatTransform({ scale: v });
                if (stageRef.current) setSplatInfo(stageRef.current.getSplatInfo());
              }}
            />
            <SliderField
              label="Occlusion Z-Depth Test"
              value={splatOffsetZ}
              min={-3.0}
              max={2.0}
              step={0.05}
              onChange={(v) => {
                setSplatOffsetZ(v);
                stageRef.current?.setSplatTransform({ offsetZ: v });
                if (stageRef.current) setSplatInfo(stageRef.current.getSplatInfo());
              }}
            />
            <SliderField
              label="Shared ACES + Warm/Cool LUT"
              value={lutStrength}
              min={0}
              max={1.0}
              step={0.02}
              onChange={(v) => {
                setLutStrength(v);
                stageRef.current?.setLutStrength(v);
              }}
            />
          </section>

          {/* Audio-Driven Arabic VO JSON Envelope Preview & Loader */}
          <section className="space-y-2.5 pb-4 border-b border-[#222834]">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-[#E5A93B]" />
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#E5A93B]">
                  Audio-Driven VO Envelope
                </h3>
              </div>
              <div className="flex items-center gap-1">
                <input
                  ref={audioJsonInputRef}
                  type="file"
                  accept=".json"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    void handleLoadAudioJson(f);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  onClick={() => audioJsonInputRef.current?.click()}
                  className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] rounded bg-[#1B2230] border border-white/15 text-[#E2E8F0] cursor-pointer"
                >
                  <Upload className="w-2.5 h-2.5" />
                  <span>JSON</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleToggleAudioDriven(!audioDrivenOn)}
                  className={`px-2 py-0.5 text-[10px] rounded border cursor-pointer ${
                    audioDrivenOn
                      ? 'bg-[#262014] border-[#E5A93B] text-[#F5D093] font-semibold'
                      : 'bg-[#171D28] border-white/10 text-[#94A3B8]'
                  }`}
                >
                  {audioDrivenOn ? 'Active' : 'Off'}
                </button>
              </div>
            </div>
            <div className="text-[10px] text-[#94A3B8] truncate">{audioEnvelopeLabel}</div>
            <div className="h-1.5 rounded bg-[#07080B] border border-white/10 overflow-hidden">
              <div
                className={`h-full transition-[width] duration-75 ${
                  diag?.audioSpeechOnset ? 'bg-[#38BDF8]' : 'bg-[#E5A93B]'
                }`}
                style={{ width: `${Math.round((diag?.audioAmplitude ?? 0) * 100)}%` }}
              />
            </div>
            {audioError && <p className="text-[10px] text-[#F28B82]">{audioError}</p>}
          </section>

          {/* Phase 4 Procedural 2D FX Controls */}
          <section className="space-y-3 pb-4 border-b border-[#222834]">
            <div className="flex items-center gap-1.5">
              <Flame className="w-3.5 h-3.5 text-[#E89B3C]" />
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#E89B3C]">
                Phase 4 · Procedural 2D FX
              </h3>
            </div>
            <SliderField
              label="Slanted Rain Streaks"
              value={fxScale.rainScale}
              min={0}
              max={2.0}
              step={0.05}
              onChange={(v) => updateFx({ rainScale: v })}
            />
            <SliderField
              label="Outlined Smoke (12fps)"
              value={fxScale.smokeScale}
              min={0}
              max={2.0}
              step={0.05}
              onChange={(v) => updateFx({ smokeScale: v })}
            />
            <SliderField
              label="Contact Impact Sparks"
              value={fxScale.sparkScale}
              min={0}
              max={2.0}
              step={0.05}
              onChange={(v) => updateFx({ sparkScale: v })}
            />
          </section>

          {/* Phase 2+ Multi-Character Historical Puppet Cast Selector */}
          <section className="space-y-2.5 pb-4 border-b border-[#222834]">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-[#E89B3C]" />
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#E89B3C]">
                  2D SVG Puppet Cast (12fps)
                </h3>
              </div>
              <span className="text-[10px] font-mono-data text-[#9EB0CC]">
                {diag ? PUPPET_CAST_META[diag.puppetCastId].shortLabel : 'Auto'}
              </span>
            </div>
            <div className="grid grid-cols-4 gap-1">
              {(
                [
                  { id: 'auto', label: 'Auto' },
                  { id: 'shopkeeper', label: 'Rome' },
                  { id: 'monk', label: 'Monk' },
                  { id: 'astronomer', label: 'Baghdad' },
                ] as Array<{ id: PuppetCastSelection; label: string }>
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleSelectPuppetCast(opt.id)}
                  className={`px-1.5 py-1 text-[10px] rounded border cursor-pointer transition-colors ${
                    puppetCast === opt.id
                      ? 'bg-[#2B241A] border-[#E89B3C] text-[#F5D093] font-semibold'
                      : 'bg-[#171D28] border-[#262E3D] text-[#9BA5B7] hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-[#9BA5B7] leading-snug">
              {puppetCast === 'auto'
                ? 'Auto-casts Roman Shopkeeper, Carolingian Monk & Baghdad Astronomer per shot cut.'
                : PUPPET_CAST_META[puppetCast as PuppetCastId].eraNote}
            </p>
          </section>

          {/* Blender bpy Bridge (`src/engine/blenderBridge.ts`) + Live Draco .glb Hot-Loader */}
          <section className="space-y-2.5 pb-4 border-b border-[#222834]">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <Code2 className="w-3.5 h-3.5 text-[#E89B3C]" />
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#E89B3C]">
                  Blender bpy &amp; .GLB Loader
                </h3>
              </div>
              <div className="flex items-center gap-1">
                <input
                  ref={glbInputRef}
                  type="file"
                  accept=".glb,.gltf"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    void handleLoadBlenderGlbFile(f);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  disabled={glbBusy}
                  onClick={() => glbInputRef.current?.click()}
                  className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] rounded bg-[#2B241A] hover:bg-[#3A3022] border border-[#E89B3C]/70 text-[#F5D093] cursor-pointer"
                >
                  <Upload className="w-3 h-3" />
                  <span>{glbBusy ? 'Loading...' : 'Load .glb'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleCopyBpy}
                  className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] rounded bg-[#1B2230] hover:bg-[#263044] border border-[#2D3648] text-[#D8DFEC] cursor-pointer"
                >
                  {copiedBpy ? (
                    <Check className="w-3 h-3 text-[#7BE0AE]" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                  <span>{copiedBpy ? 'Copied' : '.py'}</span>
                </button>
              </div>
            </div>

            {customGlbInfo && (
              <div className="p-2 rounded bg-[#142420] border border-[#2B6E57] flex items-center justify-between gap-2 text-[10px]">
                <div className="min-w-0">
                  <div className="text-[#8CE6BC] font-semibold truncate">
                    Live GLB: {customGlbInfo.fileName}
                  </div>
                  <div className="text-[#A8C9BC]">
                    {customGlbInfo.meshCount} meshes · {customGlbInfo.vertexColorMeshCount} Color_ID cel-bound
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleClearCustomGlb}
                  title="Return to procedural architectural set"
                  className="p-1 rounded bg-[#1B332C] hover:bg-[#26463D] text-[#D7F5E8] cursor-pointer shrink-0"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            )}

            {glbError && (
              <p className="text-[10px] text-[#F28B82] leading-snug">{glbError}</p>
            )}

            <div className="flex flex-wrap gap-1">
              {BPY_TEMPLATE_KINDS.map((kind) => (
                <button
                  key={kind}
                  type="button"
                  onClick={() => setSelectedBpyKind(kind)}
                  className={`px-2 py-0.5 text-[10px] rounded border cursor-pointer transition-colors ${
                    selectedBpyKind === kind
                      ? 'bg-[#2B241A] border-[#E89B3C] text-[#F5D093] font-semibold'
                      : 'bg-[#171D28] border-[#262E3D] text-[#9BA5B7] hover:text-white'
                  }`}
                >
                  {kind}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setSelectedBpyKind('Chapter')}
                className={`px-2 py-0.5 text-[10px] rounded border cursor-pointer transition-colors ${
                  selectedBpyKind === 'Chapter'
                    ? 'bg-[#2B241A] border-[#E89B3C] text-[#F5D093] font-semibold'
                    : 'bg-[#171D28] border-[#262E3D] text-[#9BA5B7] hover:text-white'
                }`}
              >
                Full Set
              </button>
            </div>

            <p className="text-[11px] text-[#9BA5B7] leading-snug">
              {selectedBpyKind === 'Chapter'
                ? `${chapterMeta.label} · Flat Color_ID vertex painting + Draco GLB`
                : BPY_ELEMENT_TEMPLATES[selectedBpyKind].summary}
            </p>

            <button
              type="button"
              onClick={() => setShowBpyCode((v) => !v)}
              className="text-[11px] text-[#8AB4F8] hover:text-[#B4D0FF] cursor-pointer"
            >
              {showBpyCode ? 'Hide Python Preview' : 'Preview Generated bpy Script'}
            </button>

            {showBpyCode && (
              <pre className="max-h-44 overflow-auto p-2 rounded bg-[#0A0D14] border border-[#232A38] font-mono-data text-[10px] text-[#B8C4D9] whitespace-pre">
                {activeBpyScript}
              </pre>
            )}
          </section>

          {/* Section 1: 2-Band Warm/Cool Cel Shader */}
          <section className="space-y-3">
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#E89B3C]">
              1. 2-Band Warm / Cool Cel
            </h3>

            <div className="grid grid-cols-2 gap-3">
              <label className="space-y-1">
                <span className="text-[#9BA5B7] block">Sun Key (Warm)</span>
                <input
                  type="color"
                  value={config.keyColor}
                  onChange={(e) => updateConfig({ keyColor: e.target.value })}
                  className="w-full h-7 rounded bg-[#1B2230] border border-[#2D3648] cursor-pointer"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[#9BA5B7] block">Shadow Tint (Cool)</span>
                <input
                  type="color"
                  value={config.shadowTint}
                  onChange={(e) => updateConfig({ shadowTint: e.target.value })}
                  className="w-full h-7 rounded bg-[#1B2230] border border-[#2D3648] cursor-pointer"
                />
              </label>
            </div>

            <SliderField
              label="Hard Shadow Cutoff"
              value={config.shadowCutoff}
              min={-0.25}
              max={0.55}
              step={0.01}
              onChange={(v) => updateConfig({ shadowCutoff: v })}
            />
            <SliderField
              label="Shadow Indigo Strength"
              value={config.shadowStrength}
              min={0.2}
              max={1.0}
              step={0.02}
              onChange={(v) => updateConfig({ shadowStrength: v })}
            />
            <SliderField
              label="Painterly AO & Gouache"
              value={config.gouacheNoiseStrength}
              min={0}
              max={0.32}
              step={0.01}
              onChange={(v) => updateConfig({ gouacheNoiseStrength: v })}
            />
            <SliderField
              label="Golden Rim Intensity"
              value={config.rimIntensity}
              min={0}
              max={1.8}
              step={0.05}
              onChange={(v) => updateConfig({ rimIntensity: v })}
            />
          </section>

          {/* Section 2: Depth + Normal Sobel Ink Pass */}
          <section className="space-y-3 pt-4 border-t border-[#222834]">
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#E89B3C]">
              2. Depth + Normal Sobel Ink
            </h3>

            <SliderField
              label="Ink Thickness"
              value={config.inkThickness}
              min={0.5}
              max={2.2}
              step={0.05}
              onChange={(v) => updateConfig({ inkThickness: v })}
            />
            <SliderField
              label="Hand-Inked Wobble"
              value={config.inkWobble}
              min={0}
              max={2.0}
              step={0.05}
              onChange={(v) => updateConfig({ inkWobble: v })}
            />
            <SliderField
              label="Ink Opacity"
              value={config.inkOpacity}
              min={0}
              max={1.0}
              step={0.02}
              onChange={(v) => updateConfig({ inkOpacity: v })}
            />
          </section>

          {/* Section 3: God-Rays, Bloom, Velocity Motion Blur & Film Dust */}
          <section className="space-y-3 pt-4 border-t border-[#222834]">
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#E89B3C]">
              3. Motion Blur, Light Shafts &amp; Bloom
            </h3>

            <SliderField
              label="24fps Velocity Motion Blur"
              value={config.motionBlurStrength}
              min={0}
              max={1.5}
              step={0.05}
              onChange={(v) => updateConfig({ motionBlurStrength: v })}
            />
            <SliderField
              label="Light Shafts"
              value={config.lightShaftIntensity}
              min={0}
              max={1.6}
              step={0.05}
              onChange={(v) => updateConfig({ lightShaftIntensity: v })}
            />
            <SliderField
              label="Bloom Threshold"
              value={config.bloomThreshold}
              min={0.5}
              max={1.2}
              step={0.01}
              onChange={(v) => updateConfig({ bloomThreshold: v })}
            />
            <SliderField
              label="Bloom Strength"
              value={config.bloomStrength}
              min={0}
              max={1.2}
              step={0.02}
              onChange={(v) => updateConfig({ bloomStrength: v })}
            />
            <SliderField
              label="Film-Dust & Paper Grain"
              value={config.filmDustIntensity}
              min={0}
              max={1.0}
              step={0.05}
              onChange={(v) => updateConfig({ filmDustIntensity: v })}
            />
          </section>
        </div>
      </aside>
    </div>
  );
};

interface SliderFieldProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  formatValue?: (value: number) => string;
  onChange: (value: number) => void;
}

const SliderField: React.FC<SliderFieldProps> = ({
  label,
  value,
  min,
  max,
  step,
  formatValue,
  onChange,
}) => (
  <label className="block space-y-1">
    <div className="flex items-center justify-between text-[#A8B2C4]">
      <span>{label}</span>
      <span className="font-mono-data text-[#E6EBF3]">
        {formatValue ? formatValue(value) : value.toFixed(2)}
      </span>
    </div>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      className="w-full accent-[#E89B3C] cursor-pointer"
    />
  </label>
);
