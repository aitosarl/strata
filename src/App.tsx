import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CHANNEL_PRESETS,
  createDefaultOverrideFromChannel,
  resolveEffectiveChannelConfig,
} from './scene3d/channelPresets';
import {
  getChannelDefaultLighting,
  getChannelDefaultWeather,
  getDefaultBeatVfx,
  resolveBeatLighting,
  resolveBeatVfx,
  resolveBeatWeather,
} from './scene3d/sceneConfigResolvers';
import {
  SCRIPT_BRUSSELS_1894,
  SCRIPT_LIBRARY,
  clampCaptionWords,
  findBeatIndexAtTime,
  getTimelineDurationSec,
  scaleTimelineDuration,
} from './data/scriptLibrary';
import { REGISTERED_CHAPTERS } from './three/chapters/sijilmasaCh1Controller';
import type {
  BeatLightingConfig,
  BeatVfxConfig,
  BeatWeatherConfig,
  ChannelId,
  SceneInspectorOverrides,
  StyleMode,
  StyleOverrideState,
  UniversalBeat,
  UniversalTimeline,
  ViewportOptions,
} from './types/story3d';
import type { StoryStage3D } from './scene3d/StoryStage3D';
import { DEFAULT_POINT_CLOUD_CONFIG } from './scene3d/PointCloudRenderer';
import {
  buildProceduralAudioManifestFrom3D,
  export3DStoryVideo,
  type Export3DProgress,
} from './scene3d/videoExport3d';
import { LiveNoirAudioEngine } from './engine/audioSynth';
import { TopBar3D, type WorkspaceTab3D } from './components/TopBar3D';
import { Phase1LookDevView, type LookDevChapterBridge } from './components/Phase1LookDevView';
import { GoogleDriveDrawer } from './components/GoogleDriveDrawer';
import { FlowPackImporterModal } from './components/FlowPackImporterModal';
import {
  listFlowPacks,
  updateFlowPackLayers,
  type FlowLayerAsset,
  type FlowScenePack,
} from './api/flowPackClient';
import type { InspectorSubTab } from './components/SceneInspectorPanels';
import {
  DEFAULT_MOROCCAN_STYLE_CONTROLS,
  sanitizeMoroccanStyleControls,
  type MoroccanStyleControls,
} from './styles/moroccan-kitchen-stopmo/controls';
import {
  buildCaptionCuesFromTimeline,
  loadSavedCaptionStyle,
  loadUserCaptionPresets,
  sanitizeCaptionStyle,
  saveCaptionStyle,
  saveUserCaptionPresets,
  type CaptionCue,
  type CaptionStyleConfig,
  type CaptionStylePreset,
} from './captions/captionStyle';
import {
  loadRelitLookForPreset,
  loadSavedRelitLookConfig,
  resetRelitLookPreset,
  sanitizeRelitLookConfig,
  saveRelitLookConfig,
  type RelitLookConfig,
} from './styles/relit-chiaroscuro/lookDevConfig';
import {
  getFlowSequenceDurationSec,
  loadSaharaConfigForMood,
  loadSavedFlowSequence,
  loadSavedSaharaConfig,
  resetSaharaMoodConfig,
  sanitizeFlowSceneSequence,
  sanitizeSaharaConfig,
  saveFlowSequence,
  saveSaharaConfig,
  type FlowSceneSequenceItem,
  type SaharaMoodId,
  type SaharaNocturneConfig,
} from './styles/sahara-nocturne/moodPresets';

const Stage3DViewport = lazy(() =>
  import('./components/Stage3DViewport').then((m) => ({ default: m.Stage3DViewport }))
);
const BeatSheet3DView = lazy(() =>
  import('./components/BeatSheet3DView').then((m) => ({ default: m.BeatSheet3DView }))
);
const JsonSpec3DView = lazy(() =>
  import('./components/JsonSpec3DView').then((m) => ({ default: m.JsonSpec3DView }))
);
const VaultAndQcView = lazy(() =>
  import('./components/VaultAndQcView').then((m) => ({ default: m.VaultAndQcView }))
);
const FilmStudioView = lazy(() =>
  import('./components/FilmStudioView').then((m) => ({ default: m.FilmStudioView }))
);
const MoroccanKitchenTabView = lazy(() =>
  import('./components/MoroccanKitchenTabView').then((m) => ({
    default: m.MoroccanKitchenTabView,
  }))
);
import {
  generateCameraTransitionPair,
  type CameraTransitionKind,
} from './scene3d/easing';
import { STYLE_REGISTRY } from './styles/styleRegistry';
import {
  autoFixTimelineIssues,
  runLogicChecker,
} from './engine/logicChecker';
import {
  listSceneAssets,
  loadSceneAsset,
  saveSceneAsset,
} from './vault/sceneAssetVault';
import {
  queryLearnedRules,
  recordLearnedRule,
} from './vault/learnedMemory';
import {
  listRegisteredGlbAssets,
  registerGlbAsset,
} from './assets/assetLoader';
import {
  mountEngineAgentAPI,
  type EngineAgentAPI,
} from './api/engineAgentApi';
import {
  assembleScriptToTimeline,
  type AssembleScriptResult,
} from './compiler/sceneAssembler';
import {
  applyTimelinePatch,
  buildProjectSummary,
  explainShotFlatness,
  getWorstShotsReport,
  runAutonomousDirector,
} from './engine/autoDirector';
import { runFullQASuite } from './engine/qaSuite';
import { snapTimelineCutsToWordPauses } from './engine/audioSync';
import { buildPublishKit } from './engine/publishKit';
import { computeTimelineHash } from './engine/timelineSchema';
import {
  getStylePlugin,
  listStylePlugins,
  resolvePluginId,
  stampTimelineStyleMetadata,
} from './styles/stylePlugin';
import {
  DEFAULT_LINEUP_CHARACTER_SPEC,
  renderCharacterLineupSheet,
  runCharacterStyleQAGates,
} from './engine/characterStyleQa';
import { actorPlacementToCharacterSpec } from './scene3d/characterStyleSystem';
import { resolveCharacterStyle } from './scene3d/characterStyleProfiles';

export function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab3D>('lookdev');
  const [verticalSlice10s, setVerticalSlice10s] = useState<boolean>(true);
  const [channelId, setChannelId] = useState<ChannelId>('cel_comic');
  const [scriptId, setScriptId] = useState<string>(SCRIPT_BRUSSELS_1894.id);

  const [timeline, setTimeline] = useState<UniversalTimeline>(() =>
    scaleTimelineDuration(SCRIPT_BRUSSELS_1894, true)
  );
  const [styleOverride, setStyleOverride] = useState<StyleOverrideState>(() =>
    createDefaultOverrideFromChannel(CHANNEL_PRESETS.cel_comic)
  );
  // Three strictly separate state objects for Lighting, Weather, and VFX
  const [lightingState, setLightingState] = useState<{
    enabled: boolean;
    config: BeatLightingConfig;
  }>(() => ({
    enabled: false,
    config: getChannelDefaultLighting(CHANNEL_PRESETS.cel_comic),
  }));
  const [weatherState, setWeatherState] = useState<{
    enabled: boolean;
    config: BeatWeatherConfig;
  }>(() => ({
    enabled: false,
    config: getChannelDefaultWeather(CHANNEL_PRESETS.cel_comic),
  }));
  const [vfxState, setVfxState] = useState<{
    enabled: boolean;
    config: BeatVfxConfig;
  }>(() => ({
    enabled: false,
    config: getDefaultBeatVfx(SCRIPT_BRUSSELS_1894.timeline[0]),
  }));

  const sceneOverrides: SceneInspectorOverrides = useMemo(
    () => ({
      lighting: lightingState,
      weather: weatherState,
      vfx: vfxState,
    }),
    [lightingState, weatherState, vfxState]
  );
  const [viewportOptions, setViewportOptions] = useState<ViewportOptions>({
    showCaptions: true,
    frameGuide: '9:16',
    freeLookOrbit: false,
    showCameraPath: false,
    captionSize: 1.0,
    captionPositionY: 86,
    captionAlign: 'center',
    pointCloud: DEFAULT_POINT_CLOUD_CONFIG,
  });

  const [currentTime, setCurrentTime] = useState<number>(0.45);
  const [isPlaying, setIsPlaying] = useState<boolean>(true);
  const [isMuted, setIsMuted] = useState<boolean>(true);
  const [masterVolume, setMasterVolume] = useState<number>(1.0);
  const [moroccanControls, setMoroccanControls] = useState<MoroccanStyleControls>(() => ({
    ...DEFAULT_MOROCCAN_STYLE_CONTROLS,
  }));
  const [exportProgress, setExportProgress] = useState<Export3DProgress | null>(null);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [pendingAutoExport, setPendingAutoExport] = useState<boolean>(false);
  const [qcNonce, setQcNonce] = useState<number>(0);
  const [driveOpen, setDriveOpen] = useState<boolean>(false);
  const [flowPacksOpen, setFlowPacksOpen] = useState<boolean>(false);
  const [savedFlowPacks, setSavedFlowPacks] = useState<FlowScenePack[]>([]);
  const [activeFlowPack, setActiveFlowPack] = useState<FlowScenePack | null>(null);
  const [captionStyle, setCaptionStyle] = useState<CaptionStyleConfig>(() =>
    loadSavedCaptionStyle()
  );
  const [userCaptionPresets, setUserCaptionPresets] = useState<CaptionStylePreset[]>(() =>
    loadUserCaptionPresets()
  );
  const [captionCues, setCaptionCues] = useState<CaptionCue[]>(() =>
    buildCaptionCuesFromTimeline(scaleTimelineDuration(SCRIPT_BRUSSELS_1894, true))
  );
  const [relitLook, setRelitLook] = useState<RelitLookConfig>(() =>
    loadSavedRelitLookConfig()
  );
  const [saharaConfig, setSaharaConfig] = useState<SaharaNocturneConfig>(() =>
    loadSavedSaharaConfig()
  );
  const [flowSceneSequence, setFlowSceneSequence] = useState<FlowSceneSequenceItem[]>(() =>
    loadSavedFlowSequence()
  );
  const [moroccanCompiledTimeline, setMoroccanCompiledTimeline] =
    useState<UniversalTimeline | null>(null);

  // Auto-load saved Flow Packs from disk on startup so any previously saved pack is immediately ready
  useEffect(() => {
    let cancelled = false;
    void listFlowPacks()
      .then((packs) => {
        if (cancelled) return;
        setSavedFlowPacks(packs);
        if (packs.length > 0) {
          setActiveFlowPack((prev) => prev ?? packs[0]);
        }
      })
      .catch(() => {
        // Offline disk store might be empty; ignore startup fetch errors cleanly
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const effectiveViewportOptions: ViewportOptions = useMemo(
    () => ({
      ...viewportOptions,
      showCaptions: captionStyle.enabled,
      moroccanControls,
      activeFlowPack,
      savedFlowPacks,
      flowSceneSequence,
      relitLook,
      saharaConfig,
      captionStyle,
      captionCues,
      masterVolume,
      audioMuted: isMuted,
    }),
    [
      viewportOptions,
      moroccanControls,
      activeFlowPack,
      savedFlowPacks,
      flowSceneSequence,
      relitLook,
      saharaConfig,
      captionStyle,
      captionCues,
      masterVolume,
      isMuted,
    ]
  );

  const handleUpdateCaptionStyle = useCallback((patch: Partial<CaptionStyleConfig>) => {
    setCaptionStyle((prev) => {
      const next = sanitizeCaptionStyle({ ...prev, ...patch });
      saveCaptionStyle(next);
      return next;
    });
    if (typeof patch.enabled === 'boolean') {
      setViewportOptions((prev) => ({ ...prev, showCaptions: patch.enabled! }));
    }
  }, []);

  const handleApplyCaptionPreset = useCallback((config: CaptionStyleConfig) => {
    const clean = sanitizeCaptionStyle(config);
    setCaptionStyle(clean);
    saveCaptionStyle(clean);
    setViewportOptions((prev) => ({ ...prev, showCaptions: clean.enabled }));
  }, []);

  const handleSaveUserCaptionPreset = useCallback(
    (name: string) => {
      const newPreset: CaptionStylePreset = {
        id: `user-cap-${Date.now()}`,
        name: name.trim(),
        builtIn: false,
        config: sanitizeCaptionStyle(captionStyle),
      };
      setUserCaptionPresets((prev) => {
        const next = [...prev, newPreset];
        saveUserCaptionPresets(next);
        return next;
      });
    },
    [captionStyle]
  );

  const handleDeleteUserCaptionPreset = useCallback((id: string) => {
    setUserCaptionPresets((prev) => {
      const next = prev.filter((p) => p.id !== id);
      saveUserCaptionPresets(next);
      return next;
    });
  }, []);

  const handleUpdateRelitLook = useCallback((patch: Partial<RelitLookConfig>) => {
    setRelitLook((prev) => {
      const next = sanitizeRelitLookConfig({ ...prev, ...patch });
      saveRelitLookConfig(next);
      return next;
    });
  }, []);

  const handleSelectRelitLookPreset = useCallback((presetId: string) => {
    const loaded = loadRelitLookForPreset(presetId);
    setRelitLook(loaded);
    saveRelitLookConfig(loaded);
  }, []);

  const handleResetRelitLookPreset = useCallback(() => {
    setRelitLook((prev) => resetRelitLookPreset(prev.presetId));
  }, []);

  const handleUpdateSaharaConfig = useCallback((patch: Partial<SaharaNocturneConfig>) => {
    setSaharaConfig((prev) => {
      const next = sanitizeSaharaConfig({ ...prev, ...patch });
      saveSaharaConfig(next);
      return next;
    });
  }, []);

  const handleSelectSaharaMood = useCallback((moodId: SaharaMoodId) => {
    const loaded = loadSaharaConfigForMood(moodId);
    setSaharaConfig(loaded);
    saveSaharaConfig(loaded);
  }, []);

  const handleResetSaharaMood = useCallback(() => {
    setSaharaConfig((prev) => resetSaharaMoodConfig(prev.moodId));
  }, []);

  const handleChangeFlowSceneSequence = useCallback((next: FlowSceneSequenceItem[]) => {
    const clean = sanitizeFlowSceneSequence(next);
    setFlowSceneSequence(clean);
    saveFlowSequence(clean);
  }, []);

  const handleUpdateMoroccanControls = useCallback((patch: Partial<MoroccanStyleControls>) => {
    setMoroccanControls((prev) => sanitizeMoroccanStyleControls({ ...prev, ...patch }));
  }, []);

  const handleResetMoroccanControls = useCallback(() => {
    setMoroccanControls({ ...DEFAULT_MOROCCAN_STYLE_CONTROLS });
  }, []);

  const stageRef = useRef<StoryStage3D | null>(null);
  const lookDevExporterRef = useRef<(() => Promise<void>) | null>(null);
  const lookDevChapterBridgeRef = useRef<LookDevChapterBridge | null>(null);
  const pendingLookDevCommandRef = useRef<{ chapterId?: string; timeSec?: number } | null>(null);
  const audioEngineRef = useRef<LiveNoirAudioEngine | null>(null);
  if (!audioEngineRef.current) {
    audioEngineRef.current = new LiveNoirAudioEngine();
  }

  const activeChannel = CHANNEL_PRESETS[channelId];
  const effectiveConfig = useMemo(
    () => resolveEffectiveChannelConfig(activeChannel, styleOverride),
    [activeChannel, styleOverride]
  );

  const totalDuration = Math.max(
    getTimelineDurationSec(timeline),
    getFlowSequenceDurationSec(flowSceneSequence)
  );
  const currentTimeRef = useRef(currentTime);
  currentTimeRef.current = currentTime;

  const audioManifest = useMemo(
    () => buildProceduralAudioManifestFrom3D(timeline),
    [timeline]
  );

  // Deterministic playback clock paced safely for both GPU and software WebGL (paused while Stage tab is hidden)
  useEffect(() => {
    if (!isPlaying || activeTab !== 'stage') return;
    let cancelled = false;
    let rafId = 0;
    let lastPerf = performance.now();

    const stepClock = () => {
      if (cancelled) return;
      const now = performance.now();
      const dt = Math.min(0.12, (now - lastPerf) / 1000);
      lastPerf = now;

      const next = currentTimeRef.current + dt;
      if (next >= totalDuration) {
        if (!isMuted && audioEngineRef.current) {
          void audioEngineRef.current.playFrom(audioManifest, timeline.seed, 0);
        }
        currentTimeRef.current = 0;
        setCurrentTime(0);
      } else {
        currentTimeRef.current = next;
        setCurrentTime(next);
      }

      const stage = stageRef.current;
      if (stage && stage.isSoftwareGl) {
        stage.afterDraw(stepClock);
      } else {
        rafId = requestAnimationFrame(stepClock);
      }
    };

    rafId = requestAnimationFrame(stepClock);
    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
    };
  }, [isPlaying, activeTab, totalDuration, isMuted, audioManifest, timeline.seed]);

  // Sync procedural WebAudio soundtrack with Stage playback state
  useEffect(() => {
    const engine = audioEngineRef.current;
    if (!engine) return;
    engine.setMuted(isMuted);
    engine.setVolume(masterVolume);
    if (isPlaying && !isMuted && activeTab === 'stage') {
      void engine.playFrom(audioManifest, timeline.seed, currentTimeRef.current);
    } else {
      engine.stop();
    }
    return () => engine.stop();
  }, [isPlaying, isMuted, activeTab, audioManifest, timeline.seed, masterVolume]);

  useEffect(() => {
    audioEngineRef.current?.setVolume(masterVolume);
  }, [masterVolume]);

  const handleStageReady = useCallback((stage: StoryStage3D | null) => {
    stageRef.current = stage;
  }, []);

  const handleSelectChannel = useCallback((nextId: ChannelId) => {
    const nextChannel = CHANNEL_PRESETS[nextId];
    if (!nextChannel) return;
    setChannelId(nextId);
    setStyleOverride((prev) =>
      prev.enabled ? prev : createDefaultOverrideFromChannel(nextChannel)
    );
    // Persist styleId/styleVersion/characterStyleVersion on timeline while keeping script, beats & captions intact
    setTimeline((prev) => stampTimelineStyleMetadata(prev, nextId));
    // Keep any actively enabled scene inspector overrides intact; sync only disabled defaults
    setLightingState((prev) =>
      prev.enabled ? prev : { enabled: false, config: getChannelDefaultLighting(nextChannel) }
    );
    setWeatherState((prev) =>
      prev.enabled ? prev : { enabled: false, config: getChannelDefaultWeather(nextChannel) }
    );
    setQcNonce((n) => n + 1);
  }, []);

  const handleSelectFlowPack = useCallback((pack: FlowScenePack | null) => {
    setActiveFlowPack(pack);
    void listFlowPacks()
      .then((packs) => setSavedFlowPacks(packs))
      .catch(() => {});

    if (pack) {
      // Keep Sahara Nocturne active if already selected; otherwise route to Relit Chiaroscuro
      const targetStyleId: ChannelId =
        channelId === 'sahara-nocturne' || styleOverride.styleMode === 'sahara-nocturne'
          ? 'sahara-nocturne'
          : 'relit-chiaroscuro';
      const flowCh = CHANNEL_PRESETS[targetStyleId];
      if (flowCh) {
        setChannelId(targetStyleId);
        setStyleOverride(createDefaultOverrideFromChannel(flowCh));
        setTimeline((prev) => stampTimelineStyleMetadata(prev, targetStyleId));
        setLightingState((prev) =>
          prev.enabled ? prev : { enabled: false, config: getChannelDefaultLighting(flowCh) }
        );
        setWeatherState((prev) =>
          prev.enabled ? prev : { enabled: false, config: getChannelDefaultWeather(flowCh) }
        );
      }
      setViewportOptions((prev) => ({
        ...prev,
        frameGuide: pack.aspectRatio,
      }));
      setActiveTab('stage');
      setQcNonce((n) => n + 1);
    }
  }, []);

  const flowLayerPersistTimersRef = useRef<Map<string, number>>(new Map());

  const handleUpdateFlowPackLayerTransform = useCallback(
    (
      packId: string,
      layerId: string,
      patch: Partial<Pick<FlowLayerAsset, 'scale' | 'offsetX' | 'offsetY'>>
    ) => {
      let updatedLayersForDisk: FlowLayerAsset[] | null = null;

      const applyPatch = (pack: FlowScenePack): FlowScenePack => {
        if (pack.packId !== packId) return pack;
        const nextLayers = pack.layers.map((layer) => {
          if (layer.id !== layerId) return layer;
          return {
            ...layer,
            ...(patch.scale !== undefined
              ? { scale: Math.max(0.2, Math.min(2.5, patch.scale)) }
              : {}),
            ...(patch.offsetX !== undefined
              ? { offsetX: Math.max(-1, Math.min(1, patch.offsetX)) }
              : {}),
            ...(patch.offsetY !== undefined
              ? { offsetY: Math.max(-1, Math.min(1, patch.offsetY)) }
              : {}),
          };
        });
        updatedLayersForDisk = nextLayers;
        return { ...pack, layers: nextLayers };
      };

      setSavedFlowPacks((prev) => prev.map(applyPatch));
      setActiveFlowPack((prev) => (prev && prev.packId === packId ? applyPatch(prev) : prev));

      const prevTimer = flowLayerPersistTimersRef.current.get(packId);
      if (prevTimer !== undefined) {
        window.clearTimeout(prevTimer);
      }
      const nextTimer = window.setTimeout(() => {
        flowLayerPersistTimersRef.current.delete(packId);
        if (updatedLayersForDisk) {
          void updateFlowPackLayers(packId, updatedLayersForDisk).catch((err) => {
            console.warn(`[FlowPacks] Failed to persist layer transform for ${packId}:`, err);
          });
        }
      }, 260);
      flowLayerPersistTimersRef.current.set(packId, nextTimer);
    },
    []
  );

  const handleSelectScript = useCallback(
    (nextScriptId: string) => {
      const found = SCRIPT_LIBRARY.find((s) => s.id === nextScriptId);
      if (!found) return;
      const nextTl = scaleTimelineDuration(found, verticalSlice10s);
      setScriptId(found.id);
      setTimeline(nextTl);
      setCaptionCues(buildCaptionCuesFromTimeline(nextTl));
      currentTimeRef.current = 0;
      setCurrentTime(0);
    },
    [verticalSlice10s]
  );

  const handleSeek = useCallback(
    (timeSec: number) => {
      const clamped = Math.max(0, Math.min(totalDuration - 0.01, timeSec));
      currentTimeRef.current = clamped;
      setCurrentTime(clamped);
      if (isPlaying && !isMuted && audioEngineRef.current) {
        void audioEngineRef.current.playFrom(audioManifest, timeline.seed, clamped);
      }
    },
    [totalDuration, isPlaying, isMuted, audioManifest, timeline.seed]
  );

  const handleStepFrame = useCallback(
    (deltaFrames: number) => {
      setIsPlaying(false);
      const step = deltaFrames / (timeline.fps || 24);
      setCurrentTime((prev) => {
        const next = prev + step;
        if (next < 0) return Math.max(0, totalDuration - 1 / (timeline.fps || 24));
        if (next >= totalDuration) return 0;
        return next;
      });
    },
    [timeline.fps, totalDuration]
  );

  // Studio keyboard shortcuts (Space = Play/Pause, Left/Right = Step 1f)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')
      ) {
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        setIsPlaying((p) => !p);
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        handleStepFrame(-1);
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        handleStepFrame(1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleStepFrame]);

  const handleToggleSliceMode = useCallback((slice10s: boolean) => {
    setVerticalSlice10s(slice10s);
    setTimeline((prev) => {
      const scaled = scaleTimelineDuration(prev, slice10s);
      setCaptionCues(buildCaptionCuesFromTimeline(scaled));
      return scaled;
    });
    setCurrentTime(0);
  }, []);

  const handleUpdateStyleOverride = useCallback((patch: Partial<StyleOverrideState>) => {
    setStyleOverride((prev) => {
      const next = { ...prev, ...patch };
      if (next.enabled && patch.styleMode) {
        setTimeline((tl) => stampTimelineStyleMetadata(tl, resolvePluginId(patch.styleMode!)));
      }
      return next;
    });
  }, []);

  const handleResetOverrideToChannel = useCallback(() => {
    setStyleOverride(createDefaultOverrideFromChannel(CHANNEL_PRESETS[channelId]));
  }, [channelId]);

  const handleUpdateViewportOptions = useCallback((patch: Partial<ViewportOptions>) => {
    setViewportOptions((prev) => ({ ...prev, ...patch }));
    if (typeof patch.showCaptions === 'boolean') {
      setCaptionStyle((prev) => {
        const next = sanitizeCaptionStyle({ ...prev, enabled: patch.showCaptions! });
        saveCaptionStyle(next);
        return next;
      });
    }
  }, []);

  const handleUpdateBeat = useCallback(
    (beatIdx: number, updater: (beat: UniversalBeat) => UniversalBeat) => {
      setTimeline((prev) => ({
        ...prev,
        timeline: prev.timeline.map((b, i) => (i === beatIdx ? updater(b) : b)),
      }));
    },
    []
  );

  const handleGenerateTransition = useCallback(
    (beatIdx: number, kind: CameraTransitionKind) => {
      let previewSeekSec: number | null = null;
      setTimeline((prev) => {
        if (beatIdx < 0 || beatIdx >= prev.timeline.length - 1) return prev;
        const curr = prev.timeline[beatIdx];
        const next = prev.timeline[beatIdx + 1];
        const { updatedCurrent, updatedNext } = generateCameraTransitionPair(
          curr,
          next,
          kind
        );
        previewSeekSec = Math.max(curr.startSec, curr.endSec - 0.65);
        return {
          ...prev,
          timeline: prev.timeline.map((b, i) =>
            i === beatIdx
              ? { ...updatedCurrent, transitionType: kind }
              : i === beatIdx + 1
              ? updatedNext
              : b
          ),
        };
      });
      if (previewSeekSec !== null) {
        setCurrentTime(previewSeekSec);
      }
    },
    []
  );

  // Independent Lighting / Weather / VFX Live Preview Override handlers (mutating only their own state object)
  const handleToggleSectionOverride = useCallback(
    (section: InspectorSubTab, enabled: boolean) => {
      const bIdx = Math.max(0, findBeatIndexAtTime(timeline, currentTimeRef.current));
      const beat = timeline.timeline[bIdx];
      if (section === 'lighting') {
        setLightingState((prev) => ({
          enabled,
          config: enabled
            ? resolveBeatLighting(activeChannel, beat, {
                lighting: prev,
                weather: weatherState,
                vfx: vfxState,
              })
            : prev.config,
        }));
      } else if (section === 'weather') {
        setWeatherState((prev) => ({
          enabled,
          config: enabled
            ? resolveBeatWeather(activeChannel, beat, {
                lighting: lightingState,
                weather: prev,
                vfx: vfxState,
              })
            : prev.config,
        }));
      } else {
        setVfxState((prev) => ({
          enabled,
          config: enabled
            ? resolveBeatVfx(beat, {
                lighting: lightingState,
                weather: weatherState,
                vfx: prev,
              })
            : prev.config,
        }));
      }
    },
    [timeline, activeChannel, lightingState, weatherState, vfxState]
  );

  const handleUpdateSectionOverride = useCallback(
    (
      section: InspectorSubTab,
      patch: Partial<BeatLightingConfig> | Partial<BeatWeatherConfig> | Partial<BeatVfxConfig>
    ) => {
      if (section === 'lighting') {
        setLightingState((prev) => ({
          enabled: true,
          config: { ...prev.config, ...(patch as Partial<BeatLightingConfig>) },
        }));
      } else if (section === 'weather') {
        setWeatherState((prev) => ({
          enabled: true,
          config: { ...prev.config, ...(patch as Partial<BeatWeatherConfig>) },
        }));
      } else {
        setVfxState((prev) => ({
          enabled: true,
          config: { ...prev.config, ...(patch as Partial<BeatVfxConfig>) },
        }));
      }
    },
    []
  );

  const handleCommitOverrideToBeat = useCallback(
    (section: InspectorSubTab, beatIdx: number) => {
      setTimeline((prev) => ({
        ...prev,
        timeline: prev.timeline.map((b, i) => {
          if (i !== beatIdx) return b;
          if (section === 'lighting') {
            return { ...b, lighting: { ...lightingState.config } };
          }
          if (section === 'weather') {
            return { ...b, weather: { ...weatherState.config } };
          }
          return {
            ...b,
            vfx: { ...vfxState.config },
            shake: vfxState.config.shakeIntensity,
          };
        }),
      }));
      if (section === 'lighting') {
        setLightingState((prev) => ({ ...prev, enabled: false }));
      } else if (section === 'weather') {
        setWeatherState((prev) => ({ ...prev, enabled: false }));
      } else {
        setVfxState((prev) => ({ ...prev, enabled: false }));
      }
    },
    [lightingState, weatherState, vfxState]
  );

  const handleResetBeatSection = useCallback(
    (section: InspectorSubTab, beatIdx: number) => {
      if (section === 'lighting' && lightingState.enabled) {
        setLightingState({
          enabled: false,
          config: getChannelDefaultLighting(activeChannel),
        });
        return;
      }
      if (section === 'weather' && weatherState.enabled) {
        setWeatherState({
          enabled: false,
          config: getChannelDefaultWeather(activeChannel),
        });
        return;
      }
      if (section === 'vfx' && vfxState.enabled) {
        setVfxState({
          enabled: false,
          config: getDefaultBeatVfx(timeline.timeline[beatIdx]),
        });
        return;
      }

      // Reset ONLY the requested section on the active beat, leaving other sections & styleMode untouched
      setTimeline((prev) => ({
        ...prev,
        timeline: prev.timeline.map((b, i) => {
          if (i !== beatIdx) return b;
          const next = { ...b };
          if (section === 'lighting') delete next.lighting;
          if (section === 'weather') delete next.weather;
          if (section === 'vfx') delete next.vfx;
          return next;
        }),
      }));
    },
    [lightingState.enabled, weatherState.enabled, vfxState.enabled, activeChannel, timeline]
  );

  const handleResetTimeline = useCallback(() => {
    const base = SCRIPT_LIBRARY.find((s) => s.id === scriptId) ?? SCRIPT_BRUSSELS_1894;
    const resetTl = scaleTimelineDuration(base, verticalSlice10s);
    const ch = CHANNEL_PRESETS[channelId];
    setTimeline(resetTl);
    setStyleOverride(createDefaultOverrideFromChannel(ch));
    setLightingState({ enabled: false, config: getChannelDefaultLighting(ch) });
    setWeatherState({ enabled: false, config: getChannelDefaultWeather(ch) });
    setVfxState({ enabled: false, config: getDefaultBeatVfx(resetTl.timeline[0]) });
    setCurrentTime(0);
  }, [scriptId, verticalSlice10s, channelId]);

  const handleAutoFixTimeline = useCallback(() => {
    setTimeline((prev) => autoFixTimelineIssues(prev).fixedTimeline);
    setQcNonce((n) => n + 1);
  }, []);

  const handleLoadVaultScene = useCallback(
    (sceneId: string, preserveStyle: boolean) => {
      const loaded = loadSceneAsset(sceneId);
      if (!loaded) return;
      const targetIdx = Math.max(0, findBeatIndexAtTime(timeline, currentTimeRef.current));
      setTimeline((prev) => ({
        ...prev,
        timeline: prev.timeline.map((b, i) =>
          i === targetIdx ? { ...b, ...loaded.beatPatch } : b
        ),
      }));
      if (!preserveStyle) {
        const ch = CHANNEL_PRESETS[loaded.recommendedChannelId] ?? activeChannel;
        setChannelId(ch.id);
        const modeSpec = STYLE_REGISTRY[loaded.recommendedStyleMode];
        if (modeSpec) {
          setStyleOverride({
            ...createDefaultOverrideFromChannel(ch),
            enabled: loaded.recommendedStyleMode !== ch.styleMode,
            styleMode: loaded.recommendedStyleMode,
            outlinePass: modeSpec.outlinePass,
            showEdgeContours: modeSpec.edgeContoursPass,
            hatchPass: modeSpec.hatchPass,
            grainPass: modeSpec.grainPass,
          });
        }
      }
      setQcNonce((n) => n + 1);
    },
    [timeline, activeChannel]
  );

  const handleSpawnGlbProp = useCallback(
    (assetId: string) => {
      const targetIdx = Math.max(0, findBeatIndexAtTime(timeline, currentTimeRef.current));
      setTimeline((prev) => ({
        ...prev,
        timeline: prev.timeline.map((b, i) => {
          if (i !== targetIdx) return b;
          const nextProps = [
            ...b.props.filter((p) => p.id !== `glb-${assetId}`),
            {
              id: `glb-${assetId}`,
              kind: 'crates' as const,
              pos: [0.4, 0, -1.2] as [number, number, number],
              rotY: 0,
              scale: 1,
              glbAssetUrl: assetId,
            },
          ];
          return { ...b, props: nextProps };
        }),
      }));
    },
    [timeline]
  );

  const handleApplyAssembledResult = useCallback(
    (result: AssembleScriptResult, jumpToStage = true) => {
      const targetChannelId = result.timeline.recommendedChannel;
      const targetChannel = CHANNEL_PRESETS[targetChannelId] ?? activeChannel;
      const firstStyleMode = result.specs[0]?.styleMode ?? targetChannel.styleMode;
      const modeSpec = STYLE_REGISTRY[firstStyleMode];

      setChannelId(targetChannel.id);
      setScriptId(result.timeline.id);
      setTimeline(result.timeline);
      setCurrentTime(0);
      currentTimeRef.current = 0;

      if (modeSpec) {
        setStyleOverride({
          ...createDefaultOverrideFromChannel(targetChannel),
          enabled: firstStyleMode !== targetChannel.styleMode,
          styleMode: firstStyleMode,
          outlinePass: modeSpec.outlinePass,
          showEdgeContours: modeSpec.edgeContoursPass,
          hatchPass: modeSpec.hatchPass,
          grainPass: modeSpec.grainPass,
        });
      }
      setLightingState({ enabled: false, config: getChannelDefaultLighting(targetChannel) });
      setWeatherState({ enabled: false, config: getChannelDefaultWeather(targetChannel) });
      setVfxState({
        enabled: false,
        config: getDefaultBeatVfx(result.timeline.timeline[0]),
      });
      setQcNonce((n) => n + 1);
      if (jumpToStage) {
        setActiveTab('stage');
        setIsPlaying(true);
      }
    },
    [activeChannel]
  );

  // Live state ref bundle for window.EngineAgentAPI so zero stale closures occur
  const liveStateRef = useRef({
    channelId,
    activeChannel,
    effectiveConfig,
    timeline,
    styleOverride,
    sceneOverrides,
    viewportOptions: effectiveViewportOptions,
    isPlaying,
    totalDuration,
  });
  liveStateRef.current = {
    channelId,
    activeChannel,
    effectiveConfig,
    timeline,
    styleOverride,
    sceneOverrides,
    viewportOptions: effectiveViewportOptions,
    isPlaying,
    totalDuration,
  };

  // Mount live window.EngineAgentAPI contract
  useEffect(() => {
    const api: EngineAgentAPI = {
      getSceneState: () => {
        const s = liveStateRef.current;
        const bIdx = Math.max(0, findBeatIndexAtTime(s.timeline, currentTimeRef.current));
        return {
          channelId: s.channelId,
          styleMode: s.effectiveConfig.styleMode,
          currentTime: currentTimeRef.current,
          activeBeatIndex: bIdx,
          activeBeatId: s.timeline.timeline[bIdx]?.id ?? null,
          totalDurationSec: s.totalDuration,
          isPlaying: s.isPlaying,
          timeline: s.timeline,
          styleOverride: s.styleOverride,
          lightingState: s.sceneOverrides.lighting,
          weatherState: s.sceneOverrides.weather,
          vfxState: s.sceneOverrides.vfx,
          registeredGlbAssets: listRegisteredGlbAssets(),
        };
      },

      loadScriptBeats: (beats, meta) => {
        if (!Array.isArray(beats) || beats.length === 0) {
          return { ok: false, message: 'beats must be a non-empty array.' };
        }
        setTimeline((prev) => ({
          ...prev,
          ...(meta ?? {}),
          timeline: beats,
        }));
        setCurrentTime(0);
        setQcNonce((n) => n + 1);
        return {
          ok: true,
          message: `Loaded ${beats.length} beat(s) into live timeline.`,
          data: { beatCount: beats.length },
        };
      },

      setStyleMode: (styleMode: StyleMode) => {
        const spec = STYLE_REGISTRY[styleMode];
        if (!spec) {
          return { ok: false, message: `Unsupported styleMode "${String(styleMode)}".` };
        }
        setStyleOverride((prev) => ({
          ...prev,
          enabled: true,
          styleMode,
          outlinePass: spec.outlinePass,
          showEdgeContours: spec.edgeContoursPass,
          hatchPass: spec.hatchPass,
          grainPass: spec.grainPass,
        }));
        setQcNonce((n) => n + 1);
        return {
          ok: true,
          message: `Switched styleMode to ${styleMode} (${spec.materialType}).`,
          data: { styleMode },
        };
      },

      setCameraBeat: (beatIndex, cameraStart, cameraEnd, opts) => {
        const s = liveStateRef.current;
        if (beatIndex < 0 || beatIndex >= s.timeline.timeline.length) {
          return { ok: false, message: `beatIndex ${beatIndex} is out of range.` };
        }
        setTimeline((prev) => ({
          ...prev,
          timeline: prev.timeline.map((b, i) =>
            i === beatIndex
              ? {
                  ...b,
                  cameraStart,
                  cameraEnd,
                  ...(typeof opts?.fov === 'number' ? { fov: opts.fov } : {}),
                  ...(typeof opts?.fovEnd === 'number' ? { fovEnd: opts.fovEnd } : {}),
                  ...(opts?.easing ? { easing: opts.easing } : {}),
                }
              : b
          ),
        }));
        return {
          ok: true,
          message: `Updated cameraStart/cameraEnd on beat ${beatIndex}.`,
          data: { beatIndex },
        };
      },

      seekTo: (timeSec: number) => {
        const s = liveStateRef.current;
        const clamped = Math.max(0, Math.min(Math.max(0, s.totalDuration - 0.01), timeSec));
        currentTimeRef.current = clamped;
        setCurrentTime(clamped);
        return {
          ok: true,
          message: `Seeked playhead to ${clamped.toFixed(2)}s.`,
          data: { currentTime: clamped },
        };
      },

      loadChapter: (chapterId: string) => {
        const reg = REGISTERED_CHAPTERS[chapterId];
        if (!reg) {
          return {
            ok: false,
            message: `Unknown chapter "${chapterId}". Registered chapters: ${Object.keys(REGISTERED_CHAPTERS).join(', ')}.`,
          };
        }

        setActiveTab('lookdev');
        const bridge = lookDevChapterBridgeRef.current;
        if (bridge) {
          pendingLookDevCommandRef.current = null;
          return bridge.loadChapter(chapterId);
        }

        pendingLookDevCommandRef.current = { chapterId, timeSec: 0 };
        return {
          ok: true,
          message: `Switching to Look-Dev Ph and loading chapter "${reg.chapterId}" (${reg.specs.length} scenes, 0.00s–${reg.durationSec.toFixed(2)}s).`,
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

      setTime: (timeSec: number) => {
        setActiveTab('lookdev');
        const bridge = lookDevChapterBridgeRef.current;
        if (bridge) {
          return bridge.setTime(timeSec);
        }

        const safeSec = Math.max(0, Number.isFinite(timeSec) ? timeSec : 0);
        pendingLookDevCommandRef.current = {
          ...(pendingLookDevCommandRef.current ?? {}),
          timeSec: safeSec,
        };
        return {
          ok: true,
          message: `Queued Look-Dev Ph deterministic time ${safeSec.toFixed(2)}s.`,
          data: {
            currentTime: safeSec,
            chapterId: pendingLookDevCommandRef.current.chapterId ?? null,
            sceneId: null,
            meshCount: 0,
            cameraFov: null,
            memory: null,
            viewport: 'lookdev',
          },
        };
      },

      setLighting: (patch, opts) => {
        if (opts?.target === 'beat') {
          const s = liveStateRef.current;
          const idx =
            opts.beatIndex ?? Math.max(0, findBeatIndexAtTime(s.timeline, currentTimeRef.current));
          setTimeline((prev) => ({
            ...prev,
            timeline: prev.timeline.map((b, i) =>
              i === idx ? { ...b, lighting: { ...(b.lighting ?? {}), ...patch } } : b
            ),
          }));
        } else {
          setLightingState((prev) => ({
            enabled: true,
            config: { ...prev.config, ...patch },
          }));
        }
        return {
          ok: true,
          message: 'Updated isolated Lighting state slice.',
          data: { lighting: patch },
        };
      },

      setWeather: (patch, opts) => {
        if (opts?.target === 'beat') {
          const s = liveStateRef.current;
          const idx =
            opts.beatIndex ?? Math.max(0, findBeatIndexAtTime(s.timeline, currentTimeRef.current));
          setTimeline((prev) => ({
            ...prev,
            timeline: prev.timeline.map((b, i) =>
              i === idx ? { ...b, weather: { ...(b.weather ?? {}), ...patch } } : b
            ),
          }));
        } else {
          setWeatherState((prev) => ({
            enabled: true,
            config: { ...prev.config, ...patch },
          }));
        }
        return {
          ok: true,
          message: 'Updated isolated Weather state slice.',
          data: { weather: patch },
        };
      },

      setVFX: (patch, opts) => {
        if (opts?.target === 'beat') {
          const s = liveStateRef.current;
          const idx =
            opts.beatIndex ?? Math.max(0, findBeatIndexAtTime(s.timeline, currentTimeRef.current));
          setTimeline((prev) => ({
            ...prev,
            timeline: prev.timeline.map((b, i) =>
              i === idx
                ? {
                    ...b,
                    vfx: { ...(b.vfx ?? {}), ...patch },
                    ...(typeof patch.shakeIntensity === 'number'
                      ? { shake: patch.shakeIntensity }
                      : {}),
                  }
                : b
            ),
          }));
        } else {
          setVfxState((prev) => ({
            enabled: true,
            config: { ...prev.config, ...patch },
          }));
        }
        return {
          ok: true,
          message: 'Updated isolated VFX state slice.',
          data: { vfx: patch },
        };
      },

      spawnActor: (actor, beatIndex) => {
        const s = liveStateRef.current;
        const idx =
          beatIndex ?? Math.max(0, findBeatIndexAtTime(s.timeline, currentTimeRef.current));
        if (idx < 0 || idx >= s.timeline.timeline.length) {
          return { ok: false, message: `Invalid beatIndex ${idx}.` };
        }
        const groundedActor = {
          ...actor,
          startPos: [actor.startPos[0], 0, actor.startPos[2]] as [number, number, number],
          endPos: [actor.endPos[0], 0, actor.endPos[2]] as [number, number, number],
        };
        setTimeline((prev) => ({
          ...prev,
          timeline: prev.timeline.map((b, i) => {
            if (i !== idx) return b;
            const filtered = b.actors.filter((a) => a.id !== groundedActor.id);
            return { ...b, actors: [...filtered, groundedActor] };
          }),
        }));
        return {
          ok: true,
          message: `Spawned grounded actor "${groundedActor.id}" at y=0 on beat ${idx}.`,
          data: { actor: groundedActor, beatIndex: idx },
        };
      },

      spawnProp: (prop, beatIndex) => {
        const s = liveStateRef.current;
        const idx =
          beatIndex ?? Math.max(0, findBeatIndexAtTime(s.timeline, currentTimeRef.current));
        if (idx < 0 || idx >= s.timeline.timeline.length) {
          return { ok: false, message: `Invalid beatIndex ${idx}.` };
        }
        const groundedProp = {
          ...prop,
          pos: [prop.pos[0], 0, prop.pos[2]] as [number, number, number],
        };
        setTimeline((prev) => ({
          ...prev,
          timeline: prev.timeline.map((b, i) => {
            if (i !== idx) return b;
            const filtered = b.props.filter((p) => p.id !== groundedProp.id);
            return { ...b, props: [...filtered, groundedProp] };
          }),
        }));
        return {
          ok: true,
          message: `Spawned grounded prop "${groundedProp.id}" at y=0 on beat ${idx}.`,
          data: { prop: groundedProp, beatIndex: idx },
        };
      },

      setCaption: (chunks, beatIndex) => {
        const s = liveStateRef.current;
        const idx =
          beatIndex ?? Math.max(0, findBeatIndexAtTime(s.timeline, currentTimeRef.current));
        if (idx < 0 || idx >= s.timeline.timeline.length) {
          return { ok: false, message: `Invalid beatIndex ${idx}.` };
        }
        const clampedChunks = chunks
          .map((c) => clampCaptionWords(c, 4))
          .filter(Boolean);
        setTimeline((prev) => ({
          ...prev,
          timeline: prev.timeline.map((b, i) =>
            i === idx ? { ...b, caption: clampedChunks } : b
          ),
        }));
        return {
          ok: true,
          message: `Updated ${clampedChunks.length} micro-caption chunk(s) on beat ${idx}.`,
          data: { caption: clampedChunks, beatIndex: idx },
        };
      },

      saveSceneAsset: (sceneId, meta) => {
        const s = liveStateRef.current;
        const bIdx = Math.max(0, findBeatIndexAtTime(s.timeline, currentTimeRef.current));
        const beat = s.timeline.timeline[bIdx] ?? s.timeline.timeline[0];
        if (!beat) {
          return { ok: false, message: 'No active beat available to save.' };
        }
        const saved = saveSceneAsset(sceneId, {
          name: meta?.name ?? `${beat.title} (${beat.environment})`,
          description: meta?.description ?? beat.creativeIntent ?? 'Saved reusable scene snapshot.',
          channelId: s.channelId,
          styleMode: s.effectiveConfig.styleMode,
          environment: beat.environment,
          tags: meta?.tags ?? [beat.environment, s.effectiveConfig.styleMode],
          actors: JSON.parse(JSON.stringify(beat.actors)),
          props: JSON.parse(JSON.stringify(beat.props)),
          cameraStart: JSON.parse(JSON.stringify(beat.cameraStart)),
          cameraEnd: JSON.parse(JSON.stringify(beat.cameraEnd)),
          fov: beat.fov,
          fovEnd: beat.fovEnd ?? beat.fov,
          lighting: resolveBeatLighting(s.activeChannel, beat, s.sceneOverrides),
          weather: resolveBeatWeather(s.activeChannel, beat, s.sceneOverrides),
          vfx: resolveBeatVfx(beat, s.sceneOverrides),
          creativeIntent: meta?.creativeIntent ?? beat.creativeIntent,
          verified: true,
        });
        setQcNonce((n) => n + 1);
        return {
          ok: true,
          message: `Saved scene "${saved.sceneId}" to Scene Asset Vault.`,
          data: saved,
        };
      },

      listSceneAssets: (filters) => listSceneAssets(filters),

      loadSceneAsset: (sceneId, overrides) => {
        const loaded = loadSceneAsset(sceneId, overrides);
        if (!loaded) {
          return { ok: false, message: `Scene "${sceneId}" not found in Scene Asset Vault.` };
        }
        const s = liveStateRef.current;
        const idx =
          overrides?.beatIndex ??
          Math.max(0, findBeatIndexAtTime(s.timeline, currentTimeRef.current));
        setTimeline((prev) => ({
          ...prev,
          timeline: prev.timeline.map((b, i) =>
            i === idx ? { ...b, ...loaded.beatPatch } : b
          ),
        }));
        if (overrides?.styleMode) {
          const spec = STYLE_REGISTRY[overrides.styleMode];
          if (spec) {
            setStyleOverride((prev) => ({
              ...prev,
              enabled: true,
              styleMode: overrides.styleMode!,
              outlinePass: spec.outlinePass,
              showEdgeContours: spec.edgeContoursPass,
              hatchPass: spec.hatchPass,
              grainPass: spec.grainPass,
            }));
          }
        }
        setQcNonce((n) => n + 1);
        return {
          ok: true,
          message: `Loaded vault scene "${sceneId}" into beat ${idx}.`,
          data: loaded.manifest,
        };
      },

      recordLearnedRule: (rule) => {
        const saved = recordLearnedRule(rule);
        setQcNonce((n) => n + 1);
        return {
          ok: true,
          message: `Recorded learned rule "${saved.ruleId}" (${saved.scope}).`,
          data: saved,
        };
      },

      queryLearnedRules: (filter) => queryLearnedRules(filter),

      runLogicChecker: () => {
        const s = liveStateRef.current;
        return runLogicChecker({
          timeline: s.timeline,
          activeChannel: s.activeChannel,
          styleOverride: s.styleOverride,
          sceneOverrides: s.sceneOverrides,
          agentApiMounted: true,
        });
      },

      registerGlbAsset: (assetId, url, kind = 'prop', targetHeight) => {
        const entry = registerGlbAsset(assetId, url, kind, assetId, targetHeight);
        return {
          ok: true,
          message: `Registered .glb asset "${entry.assetId}".`,
          data: entry,
        };
      },

      assembleScript: (scriptInput, options) => {
        const s = liveStateRef.current;
        const result = assembleScriptToTimeline(scriptInput, {
          channelId: options?.channelId ?? s.channelId,
          styleMode: options?.styleMode ?? s.effectiveConfig.styleMode,
          ...options,
        });
        const targetChannel =
          CHANNEL_PRESETS[result.timeline.recommendedChannel] ?? s.activeChannel;
        const targetStyle = result.specs[0]?.styleMode ?? targetChannel.styleMode;
        const modeSpec = STYLE_REGISTRY[targetStyle];

        setChannelId(targetChannel.id);
        setScriptId(result.timeline.id);
        setTimeline(result.timeline);
        currentTimeRef.current = 0;
        setCurrentTime(0);
        if (modeSpec) {
          setStyleOverride({
            ...createDefaultOverrideFromChannel(targetChannel),
            enabled: targetStyle !== targetChannel.styleMode,
            styleMode: targetStyle,
            outlinePass: modeSpec.outlinePass,
            showEdgeContours: modeSpec.edgeContoursPass,
            hatchPass: modeSpec.hatchPass,
            grainPass: modeSpec.grainPass,
          });
        }
        setLightingState({ enabled: false, config: getChannelDefaultLighting(targetChannel) });
        setWeatherState({ enabled: false, config: getChannelDefaultWeather(targetChannel) });
        setVfxState({
          enabled: false,
          config: getDefaultBeatVfx(result.timeline.timeline[0]),
        });
        setQcNonce((n) => n + 1);
        return {
          ok: result.logicReport.passed,
          message: `Assembled ${result.specs.length} grounded beat(s) (${result.reusedVaultScenes.length} reused from vault, ${result.autoVaultedScenes.length} auto-vaulted).`,
          data: result,
        };
      },

      autoDirect: (scriptInput, profile, opts) => {
        const s = liveStateRef.current;
        const targetProfile = profile ?? 'shorts_kinetic_v1';
        const res = runAutonomousDirector(scriptInput, targetProfile, opts);
        const targetChannel = CHANNEL_PRESETS[targetProfile] ?? s.activeChannel;
        setChannelId(targetChannel.id);
        setScriptId(res.timeline.id);
        setTimeline(res.timeline);
        currentTimeRef.current = 0;
        setCurrentTime(0);
        setStyleOverride(createDefaultOverrideFromChannel(targetChannel));
        setLightingState({ enabled: false, config: getChannelDefaultLighting(targetChannel) });
        setWeatherState({ enabled: false, config: getChannelDefaultWeather(targetChannel) });
        setVfxState({ enabled: false, config: getDefaultBeatVfx(res.timeline.timeline[0]) });
        setQcNonce((n) => n + 1);
        return res.report;
      },

      getProjectSummary: () => {
        const s = liveStateRef.current;
        return buildProjectSummary(s.timeline, s.activeChannel);
      },

      getWorstShots: (n = 3) => {
        const s = liveStateRef.current;
        return getWorstShotsReport(s.timeline, s.activeChannel, n);
      },

      explainShot: (shotId) => {
        const s = liveStateRef.current;
        return explainShotFlatness(s.timeline, s.activeChannel, shotId);
      },

      applyPatch: (patch) => {
        const s = liveStateRef.current;
        const res = applyTimelinePatch(s.timeline, patch);
        if (res.ok) {
          setTimeline(res.timeline);
          if (patch.recommendedChannel && CHANNEL_PRESETS[patch.recommendedChannel]) {
            setChannelId(patch.recommendedChannel);
          }
          setQcNonce((n) => n + 1);
        }
        return {
          ok: res.ok,
          message: res.ok
            ? `Applied patch to ${res.patchedShots.length} shot(s) (hash=${res.hash}).`
            : `Patch rejected: ${res.errors.join(', ')}`,
          data: { hash: res.hash, patchedShots: res.patchedShots, errors: res.errors },
        };
      },

      setProfile: (profileId) => {
        const preset = CHANNEL_PRESETS[profileId];
        if (!preset) {
          return { ok: false, message: `Unknown profile "${profileId}".` };
        }
        setChannelId(preset.id);
        setStyleOverride(createDefaultOverrideFromChannel(preset));
        setLightingState({ enabled: false, config: getChannelDefaultLighting(preset) });
        setWeatherState({ enabled: false, config: getChannelDefaultWeather(preset) });
        setQcNonce((n) => n + 1);
        return { ok: true, message: `Switched profile to ${preset.id}.`, data: { profileId: preset.id } };
      },

      setSeed: (seed) => {
        const safeSeed = Math.floor(seed) >>> 0;
        setTimeline((prev) => ({ ...prev, seed: safeSeed }));
        setQcNonce((n) => n + 1);
        return { ok: true, message: `Timeline seed set to ${safeSeed}.`, data: { seed: safeSeed } };
      },

      setDebugView: (mode) => {
        setViewportOptions((prev) => ({ ...prev, dofDebugView: mode }));
        return { ok: true, message: `Debug view set to ${mode}.`, data: { debugView: mode } };
      },

      setFeatureFlags: (flags) => {
        setViewportOptions((prev) => ({
          ...prev,
          featureFlagOverrides: { ...(prev.featureFlagOverrides ?? {}), ...flags },
        }));
        setTimeline((prev) => ({
          ...prev,
          featureFlags: { ...(prev.featureFlags ?? {}), ...flags },
        }));
        setQcNonce((n) => n + 1);
        return { ok: true, message: 'Updated v2 feature flags.', data: { featureFlags: flags } };
      },

      runQA: () => {
        const s = liveStateRef.current;
        return runFullQASuite(s.timeline, s.activeChannel);
      },

      snapAudioCuts: (alignment) => {
        const s = liveStateRef.current;
        const synced = snapTimelineCutsToWordPauses(s.timeline, alignment);
        setTimeline(synced.timeline);
        setQcNonce((n) => n + 1);
        return {
          totalHardCuts: synced.totalHardCuts,
          snappedCuts: synced.snappedCuts,
          snapPct: synced.snapPct,
          jlCutsApplied: synced.jlCutsApplied,
          emphasisPunchesApplied: synced.emphasisPunchesApplied,
        };
      },

      exportPublishKit: (opts) => {
        const s = liveStateRef.current;
        return buildPublishKit(s.timeline, s.activeChannel, opts);
      },

      renderAll: (preset = 'balanced') => {
        const s = liveStateRef.current;
        const qa = runFullQASuite(s.timeline, s.activeChannel);
        const hash = computeTimelineHash(s.timeline);
        return {
          ok: qa.passed,
          message: qa.passed
            ? `Ready to render ${s.timeline.timeline.length} shot(s) at preset="${preset}" (score=${qa.overallScore}).`
            : `QA reported ${qa.errors.length} issue(s); inspect needsHuman or run autoDirect().`,
          data: {
            preset,
            timelineHash: hash,
            qaPassed: qa.passed,
            overallScore: qa.overallScore,
            shotCount: s.timeline.timeline.length,
          },
        };
      },

      listStyles: () => listStylePlugins(),

      setStyle: (styleId: string) => {
        const resolved = resolvePluginId(styleId);
        const plugin = getStylePlugin(resolved);
        const preset = CHANNEL_PRESETS[resolved as ChannelId];
        if (!plugin || !preset) {
          return {
            ok: false,
            message: `Style "${styleId}" is unknown or disabled by feature flag.`,
          };
        }
        setChannelId(preset.id);
        setStyleOverride(createDefaultOverrideFromChannel(preset));
        setTimeline((prev) => stampTimelineStyleMetadata(prev, preset.id));
        setLightingState((prev) =>
          prev.enabled ? prev : { enabled: false, config: getChannelDefaultLighting(preset) }
        );
        setWeatherState((prev) =>
          prev.enabled ? prev : { enabled: false, config: getChannelDefaultWeather(preset) }
        );
        setQcNonce((n) => n + 1);
        return {
          ok: true,
          message: `Switched style to "${plugin.label}" (${plugin.id} v${plugin.version}, projection=${plugin.projection}).`,
          data: {
            styleId: plugin.id,
            styleVersion: plugin.version,
            characterStyleVersion: plugin.characterStyle.version,
            projection: plugin.projection,
          },
        };
      },

      renderCharacterLineup: (specId?: string) => {
        const s = liveStateRef.current;
        let targetSpec = DEFAULT_LINEUP_CHARACTER_SPEC;
        if (specId) {
          for (const b of s.timeline.timeline) {
            const match = b.actors.find((a) => a.id === specId);
            if (match) {
              targetSpec = actorPlacementToCharacterSpec(match, s.timeline.seed);
              break;
            }
          }
        }
        const sheet = renderCharacterLineupSheet(targetSpec);
        return {
          specId: targetSpec.id,
          width: sheet.width,
          height: sheet.height,
          dataUrl: sheet.dataUrl,
          cards: sheet.cards,
        };
      },

      getCharacterStyleAudit: () => {
        const stage = stageRef.current;
        if (stage) {
          return stage.getCharacterStyleAudit();
        }
        const s = liveStateRef.current;
        const activeStyleId = s.styleOverride.enabled
          ? resolvePluginId(s.styleOverride.styleMode)
          : s.channelId;
        const { style } = resolveCharacterStyle(activeStyleId);
        return {
          expectedStyleId: style.id,
          totalActors: 0,
          totalMeshes: 0,
          mismatchedMeshes: 0,
          matchRatio: 1,
          qaWarnings: [],
          rows: [],
        };
      },

      getStyleReport: () => {
        const s = liveStateRef.current;
        const activeStyleId = s.styleOverride.enabled
          ? resolvePluginId(s.styleOverride.styleMode)
          : s.channelId;
        const plugin = getStylePlugin(activeStyleId);
        const { style } = resolveCharacterStyle(activeStyleId);
        const qa = runCharacterStyleQAGates();
        const audit = stageRef.current?.getCharacterStyleAudit() ?? {
          totalActors: 0,
          totalMeshes: 0,
          mismatchedMeshes: 0,
          matchRatio: 1,
        };
        return {
          activeStyleId: style.id,
          styleVersion: plugin?.version ?? '1.0.0',
          characterStyleVersion: style.version,
          projection: plugin?.projection ?? 'perspective',
          characterQaPassed: qa.passed,
          gates: qa.gates,
          closestPair: qa.closestPair,
          liveActorAudit: {
            totalActors: audit.totalActors,
            totalMeshes: audit.totalMeshes,
            mismatchedMeshes: audit.mismatchedMeshes,
            matchRatio: audit.matchRatio,
          },
        };
      },
    };

    const unmount = mountEngineAgentAPI(api);
    setQcNonce((n) => n + 1);
    return unmount;
  }, []);

  const logicReport = useMemo(
    () =>
      runLogicChecker({
        timeline,
        activeChannel,
        styleOverride,
        sceneOverrides,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [timeline, activeChannel, styleOverride, sceneOverrides, qcNonce]
  );

  const handleExportVideo = useCallback(async () => {
    if (activeTab === 'lookdev' && lookDevExporterRef.current) {
      await lookDevExporterRef.current();
      return;
    }
    if (exportProgress && exportProgress.phase !== 'done') return;

    // Pre-Render Logic Checker gate
    const check = runLogicChecker({
      timeline,
      activeChannel,
      styleOverride,
      sceneOverrides,
    });
    if (!check.passed) {
      setActiveTab('vault');
      setExportNotice(
        `Pre-Render Logic Checker blocked export (${check.blockingCount} issue(s)). Review or click Auto-Fix in Vault & QC.`
      );
      return;
    }

    if (activeTab !== 'stage') {
      setActiveTab('stage');
    }
    const stage = stageRef.current;
    if (!stage) {
      setExportNotice('Switch to the Stage tab first to initialize the 3D renderer.');
      return;
    }

    setIsPlaying(false);
    setExportNotice(null);
    try {
      const result = await export3DStoryVideo(
        stage,
        timeline,
        activeChannel,
        styleOverride,
        sceneOverrides,
        effectiveViewportOptions,
        (p) => setExportProgress(p)
      );
      const url = URL.createObjectURL(result.blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = result.filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      setExportNotice(
        `Exported ${result.filename} (${(result.blob.size / (1024 * 1024)).toFixed(2)} MB)`
      );
      setTimeout(() => {
        setExportProgress(null);
        setExportNotice(null);
      }, 4000);
    } catch (err) {
      setExportProgress(null);
      setExportNotice(
        err instanceof Error ? `Export failed: ${err.message}` : 'Video export failed.'
      );
    }
  }, [
    activeTab,
    exportProgress,
    timeline,
    activeChannel,
    styleOverride,
    sceneOverrides,
    effectiveViewportOptions,
  ]);

  // Auto-trigger existing Stage video export when "Compile & Render MP4" switches from Moroccan tab -> Stage
  useEffect(() => {
    if (!pendingAutoExport || activeTab !== 'stage') return;
    let cancelled = false;
    let attempts = 0;
    const poll = () => {
      if (cancelled) return;
      if (stageRef.current) {
        setPendingAutoExport(false);
        void handleExportVideo();
        return;
      }
      if (attempts++ < 40) {
        window.setTimeout(poll, 75);
      } else {
        setPendingAutoExport(false);
      }
    };
    const timer = window.setTimeout(poll, 120);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [pendingAutoExport, activeTab, handleExportVideo]);

  const handleCaptureCanvasPng = useCallback(async () => {
    const canvas: HTMLCanvasElement | null =
      stageRef.current?.renderer.domElement ??
      (document.querySelector('canvas') as HTMLCanvasElement | null);
    if (!canvas) return null;
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b: Blob | null) => resolve(b), 'image/png')
    );
    if (!blob) return null;
    const tag =
      activeTab === 'film'
        ? 'film_studio'
        : activeTab === 'moroccan'
          ? 'moroccan_kitchen_stopmo'
          : timeline.id || 'stage';
    return {
      blob,
      filename: `${tag}_frame_${currentTime.toFixed(2)}s.png`,
    };
  }, [activeTab, currentTime, timeline.id]);

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden bg-[#10141D] text-[#F3F0E8]">
      <TopBar3D
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onExportVideo={handleExportVideo}
        onOpenDrive={() => setDriveOpen(true)}
        onOpenFlowPacks={() => setFlowPacksOpen(true)}
        activeFlowPackName={activeFlowPack?.name ?? null}
        exportProgress={exportProgress}
      />

      {(exportProgress || exportNotice) && (
        <div className="px-6 py-2 border-b border-[#252B36] bg-[#161C27] flex items-center justify-between gap-4 text-xs z-20">
          <span className="text-[#E6EBF3]">
            {exportNotice ??
              (exportProgress
                ? `Rendering ${activeChannel.name} (${exportProgress.phase}): frame ${exportProgress.frame} of ${exportProgress.totalFrames}`
                : '')}
          </span>
          {exportProgress && exportProgress.phase !== 'done' && (
            <div className="w-52 h-1.5 bg-[#2A3242] rounded-full overflow-hidden">
              <div
                className="h-full bg-[#E89B3C] transition-all duration-150"
                style={{ width: `${exportProgress.percent}%` }}
              />
            </div>
          )}
        </div>
      )}

      {activeTab === 'lookdev' && (
        <Phase1LookDevView
          activeFlowPack={activeFlowPack}
          onRegisterExporter={(fn) => {
            lookDevExporterRef.current = fn;
          }}
          onRegisterChapterBridge={(bridge) => {
            lookDevChapterBridgeRef.current = bridge;
            if (bridge && pendingLookDevCommandRef.current) {
              const pending = pendingLookDevCommandRef.current;
              pendingLookDevCommandRef.current = null;
              if (pending.chapterId) {
                bridge.loadChapter(pending.chapterId);
              }
              if (typeof pending.timeSec === 'number') {
                bridge.setTime(pending.timeSec);
              }
            }
          }}
        />
      )}

      {/* Single active WebGL2 context guarantee: mount Stage3DViewport only on the Stage tab */}
      <Suspense
        fallback={
          <div className="flex-1 flex items-center justify-center text-xs text-[#8C96A8] bg-[#0E121A]">
            Loading workspace module...
          </div>
        }
      >
        {activeTab === 'stage' && (
          <div className="flex-1 min-h-0 flex flex-col">
            <Stage3DViewport
              timeline={timeline}
              activeScriptId={scriptId}
              activeChannel={activeChannel}
              styleOverride={styleOverride}
              sceneOverrides={sceneOverrides}
              viewportOptions={effectiveViewportOptions}
              currentTime={currentTime}
              isPlaying={isPlaying}
              isMuted={isMuted}
              masterVolume={masterVolume}
              verticalSlice10s={verticalSlice10s}
              onStageReady={handleStageReady}
              onSelectChannel={handleSelectChannel}
              onSelectScript={handleSelectScript}
              onUpdateStyleOverride={handleUpdateStyleOverride}
              onResetOverrideToChannel={handleResetOverrideToChannel}
              onUpdateViewportOptions={handleUpdateViewportOptions}
              onTogglePlay={() => setIsPlaying((p) => !p)}
              onSeek={handleSeek}
              onStepFrame={handleStepFrame}
              onToggleMute={() => setIsMuted((m) => !m)}
              onChangeMasterVolume={setMasterVolume}
              onToggleSliceMode={handleToggleSliceMode}
              onUpdateBeat={handleUpdateBeat}
              onGenerateTransition={handleGenerateTransition}
              onToggleSectionOverride={handleToggleSectionOverride}
              onUpdateSectionOverride={handleUpdateSectionOverride}
              onCommitOverrideToBeat={handleCommitOverrideToBeat}
              onResetBeatSection={handleResetBeatSection}
              savedFlowPacks={savedFlowPacks}
              onSelectFlowPack={handleSelectFlowPack}
              onUpdateFlowPackLayer={handleUpdateFlowPackLayerTransform}
              onOpenFlowPacks={() => setFlowPacksOpen(true)}
              flowSceneSequence={flowSceneSequence}
              onChangeFlowSceneSequence={handleChangeFlowSceneSequence}
              captionStyle={captionStyle}
              captionCues={captionCues}
              userCaptionPresets={userCaptionPresets}
              onUpdateCaptionStyle={handleUpdateCaptionStyle}
              onApplyCaptionPreset={handleApplyCaptionPreset}
              onSaveUserCaptionPreset={handleSaveUserCaptionPreset}
              onDeleteUserCaptionPreset={handleDeleteUserCaptionPreset}
              onChangeCaptionCues={setCaptionCues}
              onResetCaptionCues={() => setCaptionCues(buildCaptionCuesFromTimeline(timeline))}
              relitLook={relitLook}
              onUpdateRelitLook={handleUpdateRelitLook}
              onSelectRelitLookPreset={handleSelectRelitLookPreset}
              onResetRelitLookPreset={handleResetRelitLookPreset}
              saharaConfig={saharaConfig}
              onUpdateSaharaConfig={handleUpdateSaharaConfig}
              onSelectSaharaMood={handleSelectSaharaMood}
              onResetSaharaMood={handleResetSaharaMood}
            />
          </div>
        )}

        {activeTab === 'film' && <FilmStudioView />}

        {activeTab === 'moroccan' && (
          <MoroccanKitchenTabView
            sceneOverrides={sceneOverrides}
            moroccanControls={moroccanControls}
            onUpdateMoroccanControls={handleUpdateMoroccanControls}
            onResetMoroccanControls={handleResetMoroccanControls}
            isMuted={isMuted}
            masterVolume={masterVolume}
            onToggleMute={() => setIsMuted((m) => !m)}
            compiledTimeline={moroccanCompiledTimeline}
            onClearCompiledTimeline={() => setMoroccanCompiledTimeline(null)}
            onUpdateCompiledTimeline={(nextTimeline) => {
              setMoroccanCompiledTimeline(nextTimeline);
              setTimeline(nextTimeline);
            }}
            onUpdateLightingOverride={(patch) => {
              const moroccanCh = CHANNEL_PRESETS['moroccan-kitchen-stopmo'];
              setLightingState((prev) => ({
                enabled: true,
                config: {
                  ...(prev.enabled ? prev.config : getChannelDefaultLighting(moroccanCh)),
                  ...patch,
                },
              }));
            }}
            onUpdateVfxOverride={(patch) => {
              setVfxState((prev) => ({
                enabled: true,
                config: { ...prev.config, ...patch },
              }));
            }}
            onResetStudioLighting={() => {
              const moroccanCh = CHANNEL_PRESETS['moroccan-kitchen-stopmo'];
              setLightingState({
                enabled: false,
                config: getChannelDefaultLighting(moroccanCh),
              });
              setVfxState((prev) => ({
                enabled: false,
                config: { ...prev.config, dofBlur: 0.75 },
              }));
            }}
            onCompileTimelineInPlace={(nextTimeline) => {
              const moroccanCh = CHANNEL_PRESETS['moroccan-kitchen-stopmo'];
              const stamped = stampTimelineStyleMetadata(
                JSON.parse(JSON.stringify(nextTimeline)) as UniversalTimeline,
                'moroccan-kitchen-stopmo'
              );
              setChannelId('moroccan-kitchen-stopmo');
              setStyleOverride((prev) =>
                prev.enabled
                  ? { ...prev, styleMode: 'moroccan-kitchen-stopmo' }
                  : createDefaultOverrideFromChannel(moroccanCh)
              );
              setLightingState((prev) =>
                prev.enabled ? prev : { enabled: false, config: getChannelDefaultLighting(moroccanCh) }
              );
              setScriptId(stamped.id);
              setTimeline(stamped);
              setCaptionCues(buildCaptionCuesFromTimeline(stamped));
              setMoroccanCompiledTimeline(stamped);
              setCurrentTime(0);
              currentTimeRef.current = 0;
              setIsPlaying(false);
              setViewportOptions((prev) => ({ ...prev, frameGuide: '9:16', showCaptions: true }));
              setQcNonce((n) => n + 1);
            }}
            onOpenStageTab={() => setActiveTab('stage')}
            onApplyAssembledResult={(result) => {
              setViewportOptions((prev) => ({ ...prev, frameGuide: '9:16' }));
              handleApplyAssembledResult(result, true);
            }}
            onOpenTimelineInStage={(nextTimeline) => {
              const moroccanCh = CHANNEL_PRESETS['moroccan-kitchen-stopmo'];
              const stamped = stampTimelineStyleMetadata(
                JSON.parse(JSON.stringify(nextTimeline)) as UniversalTimeline,
                'moroccan-kitchen-stopmo'
              );
              setChannelId('moroccan-kitchen-stopmo');
              setStyleOverride((prev) =>
                prev.enabled
                  ? { ...prev, styleMode: 'moroccan-kitchen-stopmo' }
                  : createDefaultOverrideFromChannel(moroccanCh)
              );
              setScriptId(stamped.id);
              setTimeline(stamped);
              setCaptionCues(buildCaptionCuesFromTimeline(stamped));
              setCurrentTime(0);
              currentTimeRef.current = 0;
              setIsPlaying(true);
              setViewportOptions((prev) => ({ ...prev, frameGuide: '9:16', showCaptions: true }));
              setQcNonce((n) => n + 1);
              setActiveTab('stage');
            }}
            onCompileAndExportTimeline={(nextTimeline) => {
              const moroccanCh = CHANNEL_PRESETS['moroccan-kitchen-stopmo'];
              const stamped = stampTimelineStyleMetadata(
                JSON.parse(JSON.stringify(nextTimeline)) as UniversalTimeline,
                'moroccan-kitchen-stopmo'
              );
              setChannelId('moroccan-kitchen-stopmo');
              setStyleOverride((prev) =>
                prev.enabled
                  ? { ...prev, styleMode: 'moroccan-kitchen-stopmo' }
                  : createDefaultOverrideFromChannel(moroccanCh)
              );
              setScriptId(stamped.id);
              setTimeline(stamped);
              setCaptionCues(buildCaptionCuesFromTimeline(stamped));
              setMoroccanCompiledTimeline(stamped);
              setCurrentTime(0);
              currentTimeRef.current = 0;
              setIsPlaying(false);
              setViewportOptions((prev) => ({ ...prev, frameGuide: '9:16', showCaptions: true }));
              setQcNonce((n) => n + 1);
              setActiveTab('stage');
              setPendingAutoExport(true);
            }}
          />
        )}

        {activeTab === 'beats' && (
          <BeatSheet3DView
            timeline={timeline}
            currentTime={currentTime}
            maxWordsPerChunk={effectiveConfig.maxWordsPerChunk}
            onJumpToBeat={(t) => {
              handleSeek(t);
              setActiveTab('stage');
            }}
            onUpdateTimeline={setTimeline}
            onGenerateTransition={(idx, kind) => {
              handleGenerateTransition(idx, kind);
              setActiveTab('stage');
              setIsPlaying(true);
            }}
          />
        )}

        {activeTab === 'json' && (
          <JsonSpec3DView
            timeline={timeline}
            onApplyTimeline={(next) => {
              setTimeline(next);
              setCurrentTime(0);
              setActiveTab('stage');
            }}
            onLoadScriptPreset={handleSelectScript}
            onResetTimeline={handleResetTimeline}
          />
        )}

        {activeTab === 'vault' && (
          <VaultAndQcView
            timeline={timeline}
            currentTime={currentTime}
            activeChannel={activeChannel}
            styleOverride={styleOverride}
            sceneOverrides={sceneOverrides}
            logicReport={logicReport}
            getCharacterStyleAudit={() => stageRef.current?.getCharacterStyleAudit() ?? null}
            onSelectChannel={handleSelectChannel}
            onRefreshLogicCheck={() => setQcNonce((n) => n + 1)}
            onAutoFixTimeline={handleAutoFixTimeline}
            onLoadVaultScene={handleLoadVaultScene}
            onSpawnGlbProp={handleSpawnGlbProp}
            onApplyAssembledResult={handleApplyAssembledResult}
            onJumpToStage={() => setActiveTab('stage')}
          />
        )}
      </Suspense>

      <GoogleDriveDrawer
        open={driveOpen}
        onClose={() => setDriveOpen(false)}
        timeline={timeline}
        onApplyTimeline={(next) => {
          setTimeline(next);
          setCurrentTime(0);
          setActiveTab('stage');
        }}
        onCaptureCanvasPng={handleCaptureCanvasPng}
      />

      <FlowPackImporterModal
        open={flowPacksOpen}
        onClose={() => {
          setFlowPacksOpen(false);
          void listFlowPacks()
            .then((packs) => setSavedFlowPacks(packs))
            .catch(() => {});
        }}
        selectedPackId={activeFlowPack?.packId ?? null}
        onSelectPack={handleSelectFlowPack}
      />
    </div>
  );
}

export default App;
