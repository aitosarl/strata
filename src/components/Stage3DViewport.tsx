import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Aperture,
  Camera,
  ChevronDown,
  ChevronUp,
  CloudRain,
  Eye,
  Film,
  GitBranch,
  Layers,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Sliders,
  Sparkles,
  Sun,
  Type,
  Volume2,
  VolumeX,
  Wand2,
} from 'lucide-react';
import type {
  BeatLightingConfig,
  BeatVfxConfig,
  BeatWeatherConfig,
  ChannelId,
  ChannelPreset,
  EasingName,
  EnvironmentArchetype,
  FrameGuideMode,
  HeadTreatment,
  PointCloudBlendMode,
  PointCloudConfig,
  PointCloudFormation,
  PointCloudMode,
  SceneInspectorOverrides,
  StyleMode,
  StyleOverrideState,
  UniversalBeat,
  UniversalTimeline,
  ViewportOptions,
} from '../types/story3d';
import {
  CHANNEL_LIST,
  STYLE_MODE_LIST,
  STYLE_MODE_PROFILES,
  resolveEffectiveChannelConfig,
} from '../scene3d/channelPresets';
import { isStylePluginEnabled, resolvePluginId } from '../styles/stylePlugin';
import { resolveBeatVfx } from '../scene3d/sceneConfigResolvers';
import { drawVfxOverlayOnCanvas } from '../scene3d/vfxOverlayRenderer';
import {
  SCRIPT_LIBRARY,
  clampCaptionWords,
  findBeatIndexAtTime,
  getTimelineDurationSec,
} from '../data/scriptLibrary';
import { CREATIVE_INTENT_LIST } from '../data/creativeIntentPresets';
import type { CameraTransitionKind } from '../scene3d/easing';
import { StoryStage3D } from '../scene3d/StoryStage3D';
import { DEFAULT_POINT_CLOUD_CONFIG } from '../scene3d/PointCloudRenderer';
import { drawRecipeShortsOverlayOnCanvas } from '../styles/moroccan-kitchen-stopmo/recipeOverlayHud';
import { sanitizeMoroccanStyleControls } from '../styles/moroccan-kitchen-stopmo/controls';
import type { MaterialSystemDebugStats } from '../scene3d/celMaterials';
import { clamp } from '../ink_engine/prng';
import {
  SceneInspectorPanels,
  type InspectorSubTab,
} from './SceneInspectorPanels';
import { CaptionControlPanel } from './CaptionControlPanel';
import { RelitLookLabPanel } from './RelitLookLabPanel';
import { SaharaNocturnePanel } from './SaharaNocturnePanel';
import { FlowSceneSequenceSidebar } from './FlowSceneSequenceSidebar';
import type { FlowScenePack } from '../api/flowPackClient';
import {
  DEFAULT_CAPTION_STYLE,
  buildCaptionCuesFromTimeline,
  type CaptionCue,
  type CaptionStyleConfig,
  type CaptionStylePreset,
} from '../captions/captionStyle';
import { renderCaptions2d } from '../captions/renderCaptions2d';
import {
  DEFAULT_RELIT_LOOK_CONFIG,
  type RelitLookConfig,
} from '../styles/relit-chiaroscuro/lookDevConfig';
import {
  DEFAULT_SAHARA_CONFIG,
  applySaharaMoodOverride,
  getFlowSequenceDurationSec,
  resolveFlowSequenceAtTime,
  type FlowSceneSequenceItem,
  type SaharaMoodId,
  type SaharaNocturneConfig,
} from '../styles/sahara-nocturne/moodPresets';

type DockDrawerTab =
  | 'none'
  | 'channels'
  | 'style'
  | 'beat'
  | 'lighting'
  | 'weather'
  | 'vfx'
  | 'captions'
  | 'looklab'
  | 'pointcloud';

interface Stage3DViewportProps {
  timeline: UniversalTimeline;
  activeScriptId: string;
  activeChannel: ChannelPreset;
  styleOverride: StyleOverrideState;
  sceneOverrides: SceneInspectorOverrides;
  viewportOptions: ViewportOptions;
  currentTime: number;
  isPlaying: boolean;
  isMuted: boolean;
  masterVolume: number;
  verticalSlice10s: boolean;
  onStageReady: (stage: StoryStage3D | null) => void;
  onSelectChannel: (id: ChannelId) => void;
  onSelectScript: (scriptId: string) => void;
  onUpdateStyleOverride: (patch: Partial<StyleOverrideState>) => void;
  onResetOverrideToChannel: () => void;
  onUpdateViewportOptions: (patch: Partial<ViewportOptions>) => void;
  onTogglePlay: () => void;
  onSeek: (timeSec: number) => void;
  onStepFrame: (deltaFrames: number) => void;
  onToggleMute: () => void;
  onChangeMasterVolume: (vol: number) => void;
  onToggleSliceMode: (slice10s: boolean) => void;
  onUpdateBeat: (beatIdx: number, updater: (b: UniversalBeat) => UniversalBeat) => void;
  onGenerateTransition: (beatIdx: number, kind: CameraTransitionKind) => void;
  onToggleSectionOverride: (section: InspectorSubTab, enabled: boolean) => void;
  onUpdateSectionOverride: (
    section: InspectorSubTab,
    patch: Partial<BeatLightingConfig> | Partial<BeatWeatherConfig> | Partial<BeatVfxConfig>
  ) => void;
  onCommitOverrideToBeat: (section: InspectorSubTab, beatIdx: number) => void;
  onResetBeatSection: (section: InspectorSubTab, beatIdx: number) => void;
  savedFlowPacks?: FlowScenePack[];
  onSelectFlowPack?: (pack: FlowScenePack | null) => void;
  onUpdateFlowPackLayer?: (
    packId: string,
    layerId: string,
    patch: { scale?: number; offsetX?: number; offsetY?: number }
  ) => void;
  onOpenFlowPacks?: () => void;
  flowSceneSequence?: FlowSceneSequenceItem[];
  onChangeFlowSceneSequence?: (next: FlowSceneSequenceItem[]) => void;
  captionStyle?: CaptionStyleConfig;
  captionCues?: CaptionCue[];
  userCaptionPresets?: CaptionStylePreset[];
  onUpdateCaptionStyle?: (patch: Partial<CaptionStyleConfig>) => void;
  onApplyCaptionPreset?: (config: CaptionStyleConfig) => void;
  onSaveUserCaptionPreset?: (name: string) => void;
  onDeleteUserCaptionPreset?: (id: string) => void;
  onChangeCaptionCues?: (cues: CaptionCue[]) => void;
  onResetCaptionCues?: () => void;
  relitLook?: RelitLookConfig;
  onUpdateRelitLook?: (patch: Partial<RelitLookConfig>) => void;
  onSelectRelitLookPreset?: (presetId: string) => void;
  onResetRelitLookPreset?: () => void;
  saharaConfig?: SaharaNocturneConfig;
  onUpdateSaharaConfig?: (patch: Partial<SaharaNocturneConfig>) => void;
  onSelectSaharaMood?: (moodId: SaharaMoodId) => void;
  onResetSaharaMood?: () => void;
}

const EASING_OPTIONS: Array<{ value: EasingName; label: string }> = [
  { value: 'easeInOutCubic', label: 'Ease In-Out Cubic' },
  { value: 'easeOutExpo', label: 'Ease Out Expo' },
  { value: 'easeInOutQuart', label: 'Ease In-Out Quart' },
  { value: 'easeOutBack', label: 'Ease Out Back' },
  { value: 'linear', label: 'Linear' },
];

const ENV_OPTIONS: Array<{ value: EnvironmentArchetype; label: string }> = [
  { value: 'european_quay', label: 'European Quay' },
  { value: 'metro_overpass', label: 'Metro Overpass' },
  { value: 'desert_ruins', label: 'Desert Ruins' },
  { value: 'studio_plaza', label: 'Studio Plaza' },
  { value: 'corridor', label: 'Shell: Corridor' },
  { value: 'room', label: 'Shell: Room' },
  { value: 'street', label: 'Shell: Street' },
  { value: 'outdoor_ground', label: 'Shell: Outdoor Ground' },
];

const HEAD_MODES: Array<{ value: HeadTreatment; label: string }> = [
  { value: 'stylized_eyes', label: 'Stylized Eyes' },
  { value: 'noir_shadow', label: 'Noir Shadow' },
  { value: 'clean_mask', label: 'Clean Mask' },
  { value: 'glow_visor', label: 'Glow Visor' },
];

const FRAME_GUIDES: Array<{ value: FrameGuideMode; label: string }> = [
  { value: 'full', label: 'Full' },
  { value: '9:16', label: '9:16' },
  { value: '16:9', label: '16:9' },
];

const ENABLED_CHANNELS = CHANNEL_LIST.filter((c) => isStylePluginEnabled(c.id));
const FEATURED_CHANNELS = ENABLED_CHANNELS.filter((c) => c.featuredSlice);
const ENABLED_STYLE_MODES = STYLE_MODE_LIST.filter((m) =>
  isStylePluginEnabled(resolvePluginId(m.id))
);

export const Stage3DViewport: React.FC<Stage3DViewportProps> = ({
  timeline,
  activeScriptId,
  activeChannel,
  styleOverride,
  sceneOverrides,
  viewportOptions,
  currentTime,
  isPlaying,
  isMuted,
  masterVolume,
  verticalSlice10s,
  onStageReady,
  onSelectChannel,
  onSelectScript,
  onUpdateStyleOverride,
  onResetOverrideToChannel,
  onUpdateViewportOptions,
  onTogglePlay,
  onSeek,
  onStepFrame,
  onToggleMute,
  onChangeMasterVolume,
  onToggleSliceMode,
  onUpdateBeat,
  onGenerateTransition,
  onToggleSectionOverride,
  onUpdateSectionOverride,
  onCommitOverrideToBeat,
  onResetBeatSection,
  savedFlowPacks = [],
  onSelectFlowPack,
  onUpdateFlowPackLayer,
  onOpenFlowPacks,
  flowSceneSequence = [],
  onChangeFlowSceneSequence,
  captionStyle,
  captionCues,
  userCaptionPresets = [],
  onUpdateCaptionStyle,
  onApplyCaptionPreset,
  onSaveUserCaptionPreset,
  onDeleteUserCaptionPreset,
  onChangeCaptionCues,
  onResetCaptionCues,
  relitLook,
  onUpdateRelitLook,
  onSelectRelitLookPreset,
  onResetRelitLookPreset,
  saharaConfig,
  onUpdateSaharaConfig,
  onSelectSaharaMood,
  onResetSaharaMood,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const vfxCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<StoryStage3D | null>(null);
  const scrubberRef = useRef<HTMLDivElement | null>(null);

  const [dockVisible, setDockVisible] = useState<boolean>(true);
  const [drawerTab, setDrawerTab] = useState<DockDrawerTab>('none');
  const [sequenceSidebarOpen, setSequenceSidebarOpen] = useState<boolean>(
    () => flowSceneSequence.length > 0
  );
  const [isScrubbing, setIsScrubbing] = useState<boolean>(false);
  const [poseNotice, setPoseNotice] = useState<string | null>(null);
  const [transitionKind, setTransitionKind] = useState<CameraTransitionKind>('whip-pan');
  const [renderDebug, setRenderDebug] = useState<MaterialSystemDebugStats | null>(null);
  const lastDebugRef = useRef<MaterialSystemDebugStats | null>(null);
  const isPlayingRef = useRef<boolean>(isPlaying);
  isPlayingRef.current = isPlaying;

  const pointerMotionRef = useRef({
    uvX: 0.5,
    uvY: 0.5,
    velX: 0,
    velY: 0,
    accumX: 0,
    accumY: 0,
    hasLast: false,
    lastUvX: 0.5,
    lastUvY: 0.5,
    lastEventMs: 0,
    lastTickMs: 0,
    rafId: 0,
  });

  const activeSequence = useMemo(
    () =>
      flowSceneSequence.length > 0
        ? flowSceneSequence
        : viewportOptions.flowSceneSequence ?? [],
    [flowSceneSequence, viewportOptions.flowSceneSequence]
  );
  const activeSavedFlowPacks = useMemo(
    () =>
      savedFlowPacks.length > 0
        ? savedFlowPacks
        : viewportOptions.savedFlowPacks ?? [],
    [savedFlowPacks, viewportOptions.savedFlowPacks]
  );

  const totalDuration = Math.max(
    getTimelineDurationSec(timeline),
    getFlowSequenceDurationSec(activeSequence)
  );
  const activeBeatIndex = Math.max(0, findBeatIndexAtTime(timeline, currentTime));
  const activeBeat = timeline.timeline[activeBeatIndex] ?? timeline.timeline[0];
  const activeSeqSlice = useMemo(
    () => resolveFlowSequenceAtTime(activeSequence, currentTime),
    [activeSequence, currentTime]
  );

  const effective = useMemo(
    () => resolveEffectiveChannelConfig(activeChannel, styleOverride),
    [activeChannel, styleOverride]
  );

  const activePointCloud: PointCloudConfig =
    viewportOptions.pointCloud ?? DEFAULT_POINT_CLOUD_CONFIG;
  const activeCaptionStyle: CaptionStyleConfig =
    captionStyle ?? viewportOptions.captionStyle ?? DEFAULT_CAPTION_STYLE;
  const activeCaptionCues: CaptionCue[] = useMemo(
    () =>
      captionCues ??
      viewportOptions.captionCues ??
      buildCaptionCuesFromTimeline(timeline),
    [captionCues, viewportOptions.captionCues, timeline]
  );
  const activeRelitLook: RelitLookConfig =
    relitLook ?? viewportOptions.relitLook ?? DEFAULT_RELIT_LOOK_CONFIG;
  const activeSaharaConfig: SaharaNocturneConfig =
    saharaConfig ?? viewportOptions.saharaConfig ?? DEFAULT_SAHARA_CONFIG;
  const isRelitChiaroscuroActive =
    effective.styleMode === 'relit-chiaroscuro' || activeChannel.id === 'relit-chiaroscuro';
  const isSaharaNocturneActive =
    effective.styleMode === 'sahara-nocturne' || activeChannel.id === 'sahara-nocturne';

  const updatePointCloud = (patch: Partial<PointCloudConfig>) => {
    onUpdateViewportOptions({
      pointCloud: { ...activePointCloud, ...patch },
    });
  };

  // Mount isolated Three.js WebGL stage once
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const stage = new StoryStage3D(container, activeChannel);
    stageRef.current = stage;
    onStageReady(stage);

    return () => {
      onStageReady(null);
      stageRef.current = null;
      stage.dispose();
    };
    // Intentionally mount WebGL context once; all updates happen live inside renderFrame
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onStageReady]);

  // Render deterministic 3D frame + live 2D VFX & shared Canvas 2D Captions overlay
  useEffect(() => {
    const stage = stageRef.current;
    if (stage) {
      stage.renderFrame(
        currentTime,
        timeline,
        activeChannel,
        styleOverride,
        sceneOverrides,
        viewportOptions.freeLookOrbit,
        viewportOptions.showCameraPath,
        viewportOptions.pointCloud,
        viewportOptions.dofDebugView ?? 'final',
        viewportOptions.featureFlagOverrides,
        viewportOptions.moroccanControls,
        viewportOptions.activeFlowPack,
        activeRelitLook,
        activeSaharaConfig,
        activeSequence,
        activeSavedFlowPacks
      );
      const stats = stage.getRenderDebugStats();
      const prev = lastDebugRef.current;
      if (
        !prev ||
        prev.styleMode !== stats.styleMode ||
        prev.materialType !== stats.materialType ||
        prev.meshCount !== stats.meshCount ||
        prev.edgeLineCount !== stats.edgeLineCount
      ) {
        lastDebugRef.current = stats;
        setRenderDebug(stats);
      }
    }

    const vfxCanvas = vfxCanvasRef.current;
    if (vfxCanvas && activeBeat) {
      const parent = vfxCanvas.parentElement;
      const w = Math.max(320, Math.round(parent?.clientWidth || 960));
      const h = Math.max(240, Math.round(parent?.clientHeight || 540));
      if (vfxCanvas.width !== w || vfxCanvas.height !== h) {
        vfxCanvas.width = w;
        vfxCanvas.height = h;
      }
      const ctx = vfxCanvas.getContext('2d');
      if (ctx) {
        const dur = Math.max(0.001, activeBeat.endSec - activeBeat.startSec);
        const localU = clamp((currentTime - activeBeat.startSec) / dur, 0, 1);
        const resolvedVfx = resolveBeatVfx(activeBeat, sceneOverrides);
        const effectiveSaharaForOverlay =
          isSaharaNocturneActive && activeSeqSlice
            ? applySaharaMoodOverride(activeSaharaConfig, activeSeqSlice.item.mood)
            : activeSaharaConfig;
        drawVfxOverlayOnCanvas(
          ctx,
          w,
          h,
          resolvedVfx,
          effective,
          localU,
          currentTime,
          timeline.seed,
          activeChannel,
          true,
          isRelitChiaroscuroActive ? activeRelitLook : null,
          isSaharaNocturneActive ? effectiveSaharaForOverlay : null
        );

        let hudRect = { x: 0, y: 0, w, h };
        if (viewportOptions.frameGuide === '9:16') {
          const guideH = h * 0.92;
          const guideW = Math.min(w * 0.96, guideH * (9 / 16));
          hudRect = {
            x: (w - guideW) * 0.5,
            y: (h - guideH) * 0.5,
            w: guideW,
            h: guideH,
          };
        } else if (viewportOptions.frameGuide === '16:9') {
          const guideW = Math.min(w * 0.9, h * 0.92 * (16 / 9));
          const guideH = guideW * (9 / 16);
          hudRect = {
            x: (w - guideW) * 0.5,
            y: (h - guideH) * 0.5,
            w: guideW,
            h: guideH,
          };
        }

        if (activeBeat.recipeOverlay) {
          const propAnchors: Record<string, { nx: number; ny: number }> = {};
          if (stage && activeBeat.recipeOverlay.kind === 'ingredient_pills') {
            const liveById = stage.getVisiblePropScreenAnchors();
            for (const [propId, projected] of Object.entries(liveById)) {
              const screenX = projected.nx * w;
              const screenY = projected.ny * h;
              propAnchors[propId] = {
                nx: (screenX - hudRect.x) / Math.max(1, hudRect.w),
                ny: (screenY - hudRect.y) / Math.max(1, hudRect.h),
              };
            }
          }

          const mCtrl = sanitizeMoroccanStyleControls(viewportOptions.moroccanControls);
          drawRecipeShortsOverlayOnCanvas(
            ctx,
            hudRect,
            activeBeat.recipeOverlay,
            currentTime - activeBeat.startSec,
            localU,
            {
              propAnchors,
              beatDurationSec: dur,
              showLeaderCallouts: mCtrl.showLeaderCallouts,
              showHookAndTakeawayText: mCtrl.showHookAndTakeawayText,
              showHeatTimerRing: mCtrl.showHeatTimerRing,
              stepSnapFps: mCtrl.stepSnapEnabled ? mCtrl.stepSnapFps : timeline.fps || 30,
            }
          );
        } else if (viewportOptions.showCaptions && activeCaptionStyle.enabled) {
          renderCaptions2d(
            ctx,
            w,
            h,
            currentTime,
            activeCaptionCues,
            activeCaptionStyle,
            hudRect
          );
        }
      }
    }
  }, [
    currentTime,
    timeline,
    activeBeat,
    activeChannel,
    effective,
    styleOverride,
    sceneOverrides,
    viewportOptions.frameGuide,
    viewportOptions.freeLookOrbit,
    viewportOptions.showCameraPath,
    viewportOptions.showCaptions,
    viewportOptions.pointCloud,
    viewportOptions.dofDebugView,
    viewportOptions.featureFlagOverrides,
    viewportOptions.moroccanControls,
    viewportOptions.activeFlowPack,
    activeCaptionStyle,
    activeCaptionCues,
    activeRelitLook,
    isRelitChiaroscuroActive,
    activeSaharaConfig,
    isSaharaNocturneActive,
    activeSequence,
    activeSavedFlowPacks,
    activeSeqSlice,
  ]);

  // Stop interactive dust-mote decay rAF cleanly when leaving Sahara Nocturne or unmounting
  useEffect(() => {
    const pm = pointerMotionRef.current;
    if (!isSaharaNocturneActive && pm.rafId) {
      cancelAnimationFrame(pm.rafId);
      pm.rafId = 0;
      pm.velX = 0;
      pm.velY = 0;
      pm.hasLast = false;
      stageRef.current?.setSaharaPointerMotion(0.5, 0.5, 0, 0, 0, 0, false);
    }
    return () => {
      if (pm.rafId) {
        cancelAnimationFrame(pm.rafId);
        pm.rafId = 0;
      }
    };
  }, [isSaharaNocturneActive]);

  const startPointerDecayLoop = () => {
    const pm = pointerMotionRef.current;
    if (pm.rafId) return;
    pm.lastTickMs = performance.now();

    const tick = (now: number) => {
      const dt = Math.max(0.004, Math.min(0.05, (now - pm.lastTickMs) / 1000));
      pm.lastTickMs = now;

      pm.accumX += pm.velX * dt * 0.42;
      pm.accumY += pm.velY * dt * 0.42;
      if (pm.accumX > 18) pm.accumX -= 36;
      if (pm.accumX < -18) pm.accumX += 36;
      if (pm.accumY > 18) pm.accumY -= 36;
      if (pm.accumY < -18) pm.accumY += 36;

      const damping = Math.exp(-5.6 * dt);
      pm.velX *= damping;
      pm.velY *= damping;

      const speed = Math.hypot(pm.velX, pm.velY);
      if (speed < 0.004) {
        pm.velX = 0;
        pm.velY = 0;
        pm.rafId = 0;
        stageRef.current?.setSaharaPointerMotion(
          pm.uvX,
          pm.uvY,
          0,
          0,
          pm.accumX,
          pm.accumY,
          !isPlayingRef.current
        );
        return;
      }

      stageRef.current?.setSaharaPointerMotion(
        pm.uvX,
        pm.uvY,
        pm.velX,
        pm.velY,
        pm.accumX,
        pm.accumY,
        !isPlayingRef.current
      );
      pm.rafId = requestAnimationFrame(tick);
    };

    pm.rafId = requestAnimationFrame(tick);
  };

  const handleViewportPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isSaharaNocturneActive) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const uvX = clamp((e.clientX - rect.left) / rect.width, 0, 1);
    const uvY = clamp(1 - (e.clientY - rect.top) / rect.height, 0, 1);
    const now = performance.now();
    const pm = pointerMotionRef.current;

    if (pm.hasLast) {
      const dt = Math.max(0.008, Math.min(0.1, (now - pm.lastEventMs) / 1000));
      const instVx = clamp((uvX - pm.lastUvX) / dt, -3.5, 3.5);
      const instVy = clamp((uvY - pm.lastUvY) / dt, -3.5, 3.5);
      pm.velX = clamp(pm.velX * 0.5 + instVx * 0.5, -3.5, 3.5);
      pm.velY = clamp(pm.velY * 0.5 + instVy * 0.5, -3.5, 3.5);
    }

    pm.uvX = uvX;
    pm.uvY = uvY;
    pm.lastUvX = uvX;
    pm.lastUvY = uvY;
    pm.lastEventMs = now;
    pm.hasLast = true;

    stageRef.current?.setSaharaPointerMotion(
      pm.uvX,
      pm.uvY,
      pm.velX,
      pm.velY,
      pm.accumX,
      pm.accumY,
      !isPlayingRef.current
    );
    startPointerDecayLoop();
  };

  const handleViewportPointerLeave = () => {
    pointerMotionRef.current.hasLast = false;
  };

  // OrbitControls smooth drag loop when Free-Look Orbit is enabled while paused
  useEffect(() => {
    if (!viewportOptions.freeLookOrbit || isPlaying) return;
    let rafId = 0;
    const tickOrbit = () => {
      stageRef.current?.renderFrame(
        currentTime,
        timeline,
        activeChannel,
        styleOverride,
        sceneOverrides,
        true,
        viewportOptions.showCameraPath,
        viewportOptions.pointCloud,
        viewportOptions.dofDebugView ?? 'final',
        viewportOptions.featureFlagOverrides,
        viewportOptions.moroccanControls,
        viewportOptions.activeFlowPack,
        activeRelitLook,
        activeSaharaConfig,
        activeSequence,
        activeSavedFlowPacks
      );
      rafId = requestAnimationFrame(tickOrbit);
    };
    rafId = requestAnimationFrame(tickOrbit);
    return () => cancelAnimationFrame(rafId);
  }, [
    viewportOptions.freeLookOrbit,
    viewportOptions.showCameraPath,
    viewportOptions.pointCloud,
    viewportOptions.dofDebugView,
    viewportOptions.featureFlagOverrides,
    viewportOptions.moroccanControls,
    viewportOptions.activeFlowPack,
    activeRelitLook,
    activeSaharaConfig,
    activeSequence,
    activeSavedFlowPacks,
    isPlaying,
    currentTime,
    timeline,
    activeChannel,
    styleOverride,
    sceneOverrides,
  ]);

  // Keyboard shortcut: H toggles bottom control dock visibility
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')
      ) {
        return;
      }
      if (e.key === 'h' || e.key === 'H') {
        setDockVisible((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Scrubber pointer interaction
  const scrubFromClientX = (clientX: number) => {
    const rect = scrubberRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    onSeek(ratio * totalDuration);
  };

  useEffect(() => {
    if (!isScrubbing) return;
    const onMove = (e: PointerEvent) => scrubFromClientX(e.clientX);
    const onUp = () => setIsScrubbing(false);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isScrubbing, totalDuration]);

  const handleSnapshotPng = () => {
    const stage = stageRef.current;
    if (!stage) return;
    stage.renderFrame(
      currentTime,
      timeline,
      activeChannel,
      styleOverride,
      sceneOverrides,
      viewportOptions.freeLookOrbit,
      viewportOptions.showCameraPath,
      viewportOptions.pointCloud,
      viewportOptions.dofDebugView ?? 'final',
      viewportOptions.featureFlagOverrides,
      viewportOptions.moroccanControls,
      viewportOptions.activeFlowPack,
      activeRelitLook,
      activeSaharaConfig,
      activeSequence,
      activeSavedFlowPacks
    );
    const glCanvas = stage.renderer.domElement;
    const vfxCanvas = vfxCanvasRef.current;
    const outCanvas = document.createElement('canvas');
    outCanvas.width = glCanvas.width;
    outCanvas.height = glCanvas.height;
    const outCtx = outCanvas.getContext('2d');
    if (outCtx) {
      outCtx.drawImage(glCanvas, 0, 0, outCanvas.width, outCanvas.height);
      if (vfxCanvas) {
        outCtx.drawImage(vfxCanvas, 0, 0, outCanvas.width, outCanvas.height);
      }
    }
    const dataUrl = outCanvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `${activeChannel.id}-${timeline.id}-${currentTime.toFixed(2)}s.png`;
    a.click();
  };

  const handleCapturePose = (which: 'start' | 'end') => {
    const stage = stageRef.current;
    if (!stage || !activeBeat) return;
    const pose = stage.captureCameraPose();
    onUpdateBeat(activeBeatIndex, (b) =>
      which === 'start' ? { ...b, cameraStart: pose } : { ...b, cameraEnd: pose }
    );
    setPoseNotice(which === 'start' ? 'Start camera updated' : 'End camera updated');
    setTimeout(() => setPoseNotice(null), 1800);
  };

  const handleToggleCameraPath = () => {
    const nextShow = !viewportOptions.showCameraPath;
    if (nextShow && activeBeat) {
      stageRef.current?.frameCameraPathOverview(activeBeat);
    }
    onUpdateViewportOptions({
      showCameraPath: nextShow,
      freeLookOrbit: nextShow ? true : false,
    });
  };

  const toggleDrawerTab = (tab: DockDrawerTab) => {
    setDrawerTab((prev) => (prev === tab ? 'none' : tab));
  };

  const playheadPct = totalDuration > 0 ? Math.min(100, (currentTime / totalDuration) * 100) : 0;

  return (
    <div className="relative flex-1 min-h-0 flex flex-col bg-[#0C1018] overflow-hidden select-none">
      {/* Unobstructed 3D WebGL Stage + Optional Collapsible Scene Sequence Sidebar */}
      <div className="relative flex-1 min-h-0 flex flex-row overflow-hidden">
        <div
          className="relative flex-1 min-w-0 min-h-0 overflow-hidden"
          onPointerMove={handleViewportPointerMove}
          onPointerLeave={handleViewportPointerLeave}
        >
          {/* Isolated empty mount node for Three.js canvas */}
          <div ref={mountRef} className="absolute inset-0 w-full h-full" />

          {/* Deterministic 2D VFX Overlay (film grain, comic halftone, whip-pan blur, beat bursts) */}
          <canvas
            ref={vfxCanvasRef}
            className="pointer-events-none absolute inset-0 w-full h-full"
          />

          {/* Optional 9:16 or 16:9 Safe-Zone Frame Guide */}
          {viewportOptions.frameGuide !== 'full' && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div
                className="relative border border-white/45 shadow-[0_0_0_9999px_rgba(8,11,17,0.58)]"
                style={
                  viewportOptions.frameGuide === '9:16'
                    ? { height: '92%', aspectRatio: '9 / 16' }
                    : { width: '90%', maxHeight: '92%', aspectRatio: '16 / 9' }
                }
              >
                {activeBeat?.beginnerRule && !activeBeat?.recipeOverlay && (
                  <div
                    data-testid="stage-beginner-rule-badge"
                    className="absolute top-3.5 left-3 right-3 z-10 px-3 py-1.5 rounded-md bg-[#140F0B]/88 border border-[#E89B3C]/55 shadow-lg"
                  >
                    <span className="text-[11px] font-semibold tracking-wide text-[#F7EFE2]">
                      {activeBeat.beginnerRule}
                    </span>
                  </div>
                )}
              </div>
            </div>
          )}

          {viewportOptions.frameGuide === 'full' && activeBeat?.beginnerRule && !activeBeat?.recipeOverlay && (
            <div
              data-testid="stage-beginner-rule-badge"
              className="pointer-events-none absolute top-4 left-5 z-10 px-3 py-1.5 rounded-md bg-[#140F0B]/88 border border-[#E89B3C]/55 shadow-lg"
            >
              <span className="text-xs font-semibold tracking-wide text-[#F7EFE2]">
                {activeBeat.beginnerRule}
              </span>
            </div>
          )}

          {/* Captions are rendered deterministically via renderCaptions2d onto vfxCanvasRef for 1-to-1 MP4 export parity */}

          {/* Minimal corner button to restore dock when hidden */}
          {!dockVisible && (
            <button
              type="button"
              onClick={() => setDockVisible(true)}
              className="absolute bottom-4 right-5 px-3 py-1.5 text-xs font-medium bg-[#131822] text-[#E6EBF3] border border-[#2B3342] hover:border-[#E89B3C] rounded-md flex items-center gap-1.5 cursor-pointer"
            >
              <ChevronUp className="w-3.5 h-3.5" />
              <span>Show Controls (H)</span>
            </button>
          )}
        </div>

        {sequenceSidebarOpen && (
          <FlowSceneSequenceSidebar
            sequence={activeSequence}
            savedFlowPacks={activeSavedFlowPacks}
            activeFlowPack={viewportOptions.activeFlowPack ?? null}
            currentTime={currentTime}
            onChangeSequence={(next) => onChangeFlowSceneSequence?.(next)}
            onUpdatePackLayer={onUpdateFlowPackLayer}
            onSeek={onSeek}
            onOpenFlowPacks={onOpenFlowPacks}
            onClose={() => setSequenceSidebarOpen(false)}
          />
        )}
      </div>

      {/* Collapsible Bottom Studio Control Dock */}
      {dockVisible && (
        <section className="shrink-0 border-t border-[#252C38] bg-[#131822] text-[#E6EBF3] z-10">
          {/* Expandable Inspector Drawer */}
          {drawerTab !== 'none' && (
            <div className="border-b border-[#252C38] bg-[#0F141D] px-5 py-3.5 max-h-[340px] overflow-y-auto">
              {/* TAB: ALL 10 CHANNELS */}
              {drawerTab === 'channels' && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between text-xs text-[#9AA5B8]">
                    <span className="font-semibold text-[#F3F0E8]">
                      {ENABLED_CHANNELS.length}-Channel Visual Style Registry
                    </span>
                    <span>
                      Hot-swaps base art style, palette, shader mode, outlines, head style & captions
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                    {ENABLED_CHANNELS.map((ch) => {
                      const isActive = ch.id === activeChannel.id;
                      return (
                        <button
                          key={ch.id}
                          type="button"
                          onClick={() => onSelectChannel(ch.id)}
                          className={`text-left p-2.5 rounded-md border transition-colors cursor-pointer ${
                            isActive
                              ? 'bg-[#1D2534] border-[#E89B3C]'
                              : 'bg-[#141A25] border-[#252C38] hover:border-[#3E495D]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <span className="font-mono-data text-[11px] text-[#9AA5B8]">
                              {ch.number}
                            </span>
                            <div className="flex items-center gap-0.5">
                              {ch.swatchHex.map((hex, i) => (
                                <span
                                  key={i}
                                  className="w-3 h-2 rounded-[1px]"
                                  style={{ backgroundColor: hex }}
                                />
                              ))}
                            </div>
                          </div>
                          <div className="text-xs font-semibold text-[#F3F0E8] truncate">
                            {ch.name}
                          </div>
                          <div className="text-[11px] font-mono-data text-[#9EB0CA] truncate mt-0.5">
                            {ch.styleMode}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* TAB: ART STYLE (styleMode kept cleanly in Style selector) */}
              {drawerTab === 'style' && (
                <div className="space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateStyleOverride({ enabled: !styleOverride.enabled })
                        }
                        className={`px-3 py-1 rounded-md font-semibold border transition-colors cursor-pointer ${
                          styleOverride.enabled
                            ? 'bg-[#E89B3C] text-[#10141D] border-[#E89B3C]'
                            : 'bg-[#161C27] text-[#C5CEDE] border-[#2A3242] hover:border-[#45526B]'
                        }`}
                      >
                        {styleOverride.enabled
                          ? `styleMode Override: ${effective.styleMode}`
                          : `Channel styleMode: ${effective.styleMode}`}
                      </button>
                      <span className="font-mono-data text-[11px] text-[#C5CEDE]">
                        {renderDebug
                          ? `${renderDebug.materialType} · ${renderDebug.meshCount} meshes · ${renderDebug.edgeLineCount} edge lines`
                          : effective.profile.materialType}
                      </span>
                      <button
                        type="button"
                        onClick={onResetOverrideToChannel}
                        className="text-xs text-[#9AA5B8] hover:text-[#F3F0E8] underline cursor-pointer"
                      >
                        Sync to Channel Defaults
                      </button>
                    </div>

                    <div className="flex items-center gap-3">
                      <div className="flex items-center gap-1">
                        <span className="text-[#8C96A8] mr-1">Guide:</span>
                        {FRAME_GUIDES.map((g) => (
                          <button
                            key={g.value}
                            type="button"
                            onClick={() => onUpdateViewportOptions({ frameGuide: g.value })}
                            className={`px-2 py-1 rounded border text-xs cursor-pointer ${
                              viewportOptions.frameGuide === g.value
                                ? 'bg-[#E89B3C] text-[#10141D] border-[#E89B3C] font-semibold'
                                : 'bg-[#161C27] text-[#B8C2D4] border-[#2A3242]'
                            }`}
                          >
                            {g.label}
                          </button>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateViewportOptions({
                            showCaptions: !viewportOptions.showCaptions,
                          })
                        }
                        className={`px-2.5 py-1 rounded border text-xs cursor-pointer ${
                          viewportOptions.showCaptions
                            ? 'bg-[#1D283A] text-[#F3F0E8] border-[#3C4B66]'
                            : 'bg-[#141922] text-[#8C96A8] border-[#252C38]'
                        }`}
                      >
                        Captions: {viewportOptions.showCaptions ? 'ON' : 'OFF'}
                      </button>
                    </div>
                  </div>

                  {(isRelitChiaroscuroActive || isSaharaNocturneActive) && (
                    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-md bg-[#141A25] border border-[#2C374B]">
                      <div className="flex items-center gap-2">
                        <Layers className="w-3.5 h-3.5 text-[#E89B3C]" />
                        <span className="font-semibold text-[#F3F0E8]">
                          Active Flow Scene Pack:
                        </span>
                        <select
                          value={viewportOptions.activeFlowPack?.packId ?? ''}
                          onChange={(e) => {
                            const nextId = e.target.value;
                            const found =
                              savedFlowPacks.find((p) => p.packId === nextId) ?? null;
                            onSelectFlowPack?.(found);
                          }}
                          className="bg-[#0E131B] border border-[#2B3547] rounded px-2 py-1 text-xs text-[#E6EBF3]"
                        >
                          <option value="">
                            {savedFlowPacks.length > 0
                              ? 'Select a saved Flow Pack...'
                              : 'No saved Flow Packs yet'}
                          </option>
                          {savedFlowPacks.map((p) => (
                            <option key={p.packId} value={p.packId}>
                              {p.name} ({p.layers.length} layers · {p.aspectRatio})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setSequenceSidebarOpen((v) => !v)}
                          className={`px-2.5 py-1 rounded border text-xs font-semibold cursor-pointer ${
                            sequenceSidebarOpen || activeSequence.length > 0
                              ? 'border-[#4EE2FF]/60 bg-[#4EE2FF]/15 text-[#9CEEFF]'
                              : 'border-[#3E4E6B] bg-[#182132] text-[#E6EBF3] hover:border-[#E89B3C]'
                          }`}
                        >
                          Scene Sequence{activeSequence.length > 0 ? ` (${activeSequence.length})` : ''}
                        </button>
                        <button
                          type="button"
                          onClick={() => setDrawerTab('looklab')}
                          className="px-2.5 py-1 rounded border border-[#3E4E6B] bg-[#182132] text-[#E6EBF3] hover:border-[#E89B3C] text-xs font-semibold cursor-pointer"
                        >
                          Open Look Lab
                        </button>
                        {onOpenFlowPacks && (
                          <button
                            type="button"
                            onClick={onOpenFlowPacks}
                            className="px-2.5 py-1 rounded border border-[#E89B3C]/60 bg-[#E89B3C]/15 text-[#F6C47B] hover:bg-[#E89B3C]/25 text-xs font-semibold cursor-pointer"
                          >
                            Import / Manage Flow Packs
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                    {/* Distinct styleMode Renderer Selector */}
                    <div className="bg-[#141A25] border border-[#232A37] rounded-md p-2.5 space-y-1.5">
                      <div className="text-[#8C96A8]">Renderer styleMode</div>
                      <div className="grid grid-cols-2 gap-1.5">
                        {ENABLED_STYLE_MODES.map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => {
                              const p = STYLE_MODE_PROFILES[m.id as StyleMode];
                              onUpdateStyleOverride({
                                enabled: true,
                                styleMode: m.id,
                                outlinePass: p.outlinePass,
                                showEdgeContours: p.edgeContoursPass,
                                hatchPass: p.hatchPass,
                                grainPass: p.grainPass,
                              });
                            }}
                            className={`px-2 py-1 rounded border text-[11px] font-mono-data truncate cursor-pointer ${
                              effective.styleMode === m.id
                                ? 'bg-[#E89B3C] text-[#10141D] border-[#E89B3C] font-semibold'
                                : 'bg-[#0E131B] text-[#C5CEDE] border-[#28303F] hover:border-[#44516A]'
                            }`}
                          >
                            {m.shortTag}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Per-Mode Render Passes: Outlines, Creases, Hatch, Grain */}
                    <div className="bg-[#141A25] border border-[#232A37] rounded-md p-2.5 space-y-2">
                      <div className="text-[#8C96A8]">Mode Render Passes</div>
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateStyleOverride({
                              enabled: true,
                              outlinePass: !effective.outlinePass,
                            })
                          }
                          className={`px-2 py-1 rounded border text-[11px] cursor-pointer ${
                            effective.outlinePass
                              ? 'bg-[#1D283A] text-[#F3F0E8] border-[#E89B3C]'
                              : 'bg-[#0E131B] text-[#8C96A8] border-[#28303F]'
                          }`}
                        >
                          Outline: {effective.outlinePass ? 'ON' : 'OFF'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateStyleOverride({
                              enabled: true,
                              showEdgeContours: !effective.showEdgeContours,
                            })
                          }
                          className={`px-2 py-1 rounded border text-[11px] cursor-pointer ${
                            effective.showEdgeContours
                              ? 'bg-[#1D283A] text-[#F3F0E8] border-[#E89B3C]'
                              : 'bg-[#0E131B] text-[#8C96A8] border-[#28303F]'
                          }`}
                        >
                          Creases: {effective.showEdgeContours ? 'ON' : 'OFF'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateStyleOverride({
                              enabled: true,
                              hatchPass: !effective.hatchPass,
                            })
                          }
                          className={`px-2 py-1 rounded border text-[11px] cursor-pointer ${
                            effective.hatchPass
                              ? 'bg-[#1D283A] text-[#F3F0E8] border-[#E89B3C]'
                              : 'bg-[#0E131B] text-[#8C96A8] border-[#28303F]'
                          }`}
                        >
                          Hatch: {effective.hatchPass ? 'ON' : 'OFF'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateStyleOverride({
                              enabled: true,
                              grainPass: !effective.grainPass,
                            })
                          }
                          className={`px-2 py-1 rounded border text-[11px] cursor-pointer ${
                            effective.grainPass
                              ? 'bg-[#1D283A] text-[#F3F0E8] border-[#E89B3C]'
                              : 'bg-[#0E131B] text-[#8C96A8] border-[#28303F]'
                          }`}
                        >
                          Grain: {effective.grainPass ? 'ON' : 'OFF'}
                        </button>
                      </div>
                      {effective.outlinePass && (
                        <label className="block space-y-0.5">
                          <div className="flex justify-between text-[#8C96A8]">
                            <span>Ink Weight</span>
                            <span className="font-mono-data text-[#F3F0E8]">
                              {effective.outlineThickness.toFixed(3)}
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0.008}
                            max={0.055}
                            step={0.002}
                            value={Math.max(0.008, styleOverride.outlineThickness)}
                            onChange={(e) =>
                              onUpdateStyleOverride({
                                enabled: true,
                                outlinePass: true,
                                outlineThickness: Number(e.target.value),
                              })
                            }
                            className="studio-slider w-full"
                          />
                        </label>
                      )}
                    </div>

                    {/* Head / Face Treatment */}
                    <div className="bg-[#141A25] border border-[#232A37] rounded-md p-2.5 space-y-1.5">
                      <div className="text-[#8C96A8]">Character Head Treatment</div>
                      <div className="grid grid-cols-2 gap-1.5">
                        {HEAD_MODES.map((h) => (
                          <button
                            key={h.value}
                            type="button"
                            onClick={() =>
                              onUpdateStyleOverride({ enabled: true, headTreatment: h.value })
                            }
                            className={`px-2 py-1 rounded border text-[11px] cursor-pointer ${
                              effective.headTreatment === h.value
                                ? 'bg-[#E89B3C] text-[#10141D] border-[#E89B3C] font-semibold'
                                : 'bg-[#0E131B] text-[#C5CEDE] border-[#28303F]'
                            }`}
                          >
                            {h.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Caption Max Words (strictly 2-4 word chunks) */}
                    <div className="bg-[#141A25] border border-[#232A37] rounded-md p-2.5 space-y-2">
                      <div className="text-[#8C96A8]">Micro-Caption Chunk Limit (2–4w)</div>
                      <div className="flex items-center gap-1.5">
                        {[2, 3, 4].map((n) => (
                          <button
                            key={n}
                            type="button"
                            onClick={() =>
                              onUpdateStyleOverride({ enabled: true, maxWordsPerChunk: n })
                            }
                            className={`flex-1 py-1 rounded text-xs font-mono-data border cursor-pointer ${
                              Math.min(4, effective.maxWordsPerChunk) === n
                                ? 'bg-[#E89B3C] text-[#10141D] border-[#E89B3C] font-semibold'
                                : 'bg-[#0E131B] text-[#C5CEDE] border-[#28303F]'
                            }`}
                          >
                            {n}w
                          </button>
                        ))}
                      </div>
                      <div className="text-[11px] text-[#7F8B9F]">
                        Changing Lighting, Weather, or VFX tabs never alters your active styleMode.
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB: BEAT & CAMERA + 3D CAMERA PATH VISUALIZER */}
              {drawerTab === 'beat' && activeBeat && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {timeline.timeline.map((b, idx) => (
                        <button
                          key={b.id}
                          type="button"
                          onClick={() => onSeek(b.startSec + 0.02)}
                          className={`px-2.5 py-1 text-xs rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                            idx === activeBeatIndex
                              ? 'bg-[#E89B3C] text-[#10141D] border-[#E89B3C] font-semibold'
                              : 'bg-[#161C27] text-[#B8C2D4] border-[#28303F] hover:border-[#414D63]'
                          }`}
                        >
                          {b.title}
                        </button>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handleToggleCameraPath}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                          viewportOptions.showCameraPath
                            ? 'bg-[#E89B3C] text-[#10141D] border-[#E89B3C] font-semibold'
                            : 'bg-[#161C27] text-[#C5CEDE] border-[#28303F] hover:border-[#E89B3C]'
                        }`}
                      >
                        <GitBranch className="w-3.5 h-3.5" />
                        <span>
                          {viewportOptions.showCameraPath ? 'Cam Path: ON' : 'Show Cam Path'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          onUpdateViewportOptions({
                            freeLookOrbit: !viewportOptions.freeLookOrbit,
                          })
                        }
                        className={`px-2.5 py-1 text-xs rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                          viewportOptions.freeLookOrbit
                            ? 'bg-[#2B8FA3] text-white border-[#38A8BF] font-semibold'
                            : 'bg-[#161C27] text-[#C5CEDE] border-[#28303F] hover:border-[#414D63]'
                        }`}
                      >
                        {viewportOptions.freeLookOrbit ? 'Free-Look Orbit: ON' : 'Free-Look Orbit'}
                      </button>

                      <button
                        type="button"
                        onClick={() => handleCapturePose('start')}
                        className="px-2.5 py-1 text-xs rounded-md bg-[#161C27] text-[#E6EBF3] border border-[#28303F] hover:border-[#E89B3C] whitespace-nowrap cursor-pointer"
                      >
                        Set Start Pose
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCapturePose('end')}
                        className="px-2.5 py-1 text-xs rounded-md bg-[#161C27] text-[#E6EBF3] border border-[#28303F] hover:border-[#E89B3C] whitespace-nowrap cursor-pointer"
                      >
                        Set End Pose
                      </button>

                      {/* Generate Whip-Pan / Match-Cut Transition to Next Beat */}
                      <div className="inline-flex items-center rounded-md border border-[#344056] bg-[#141B27] overflow-hidden">
                        <select
                          aria-label="Camera Transition Type"
                          value={transitionKind}
                          onChange={(e) =>
                            setTransitionKind(e.target.value as CameraTransitionKind)
                          }
                          className="bg-transparent px-2 py-1 text-xs text-[#E6EBF3] focus:outline-none cursor-pointer"
                        >
                          <option value="whip-pan" className="bg-[#131822]">
                            Whip-Pan
                          </option>
                          <option value="match-cut" className="bg-[#131822]">
                            Match-Cut
                          </option>
                        </select>
                        <button
                          type="button"
                          disabled={activeBeatIndex >= timeline.timeline.length - 1}
                          onClick={() => {
                            const nextBeat = timeline.timeline[activeBeatIndex + 1];
                            if (!nextBeat) return;
                            onGenerateTransition(activeBeatIndex, transitionKind);
                            setPoseNotice(
                              `Applied ${transitionKind} → ${nextBeat.title}`
                            );
                            setTimeout(() => setPoseNotice(null), 2400);
                          }}
                          title={
                            activeBeatIndex >= timeline.timeline.length - 1
                              ? 'Select any beat before the last beat to transition into the next beat'
                              : `Calculate & apply smooth ${transitionKind} camera path into ${
                                  timeline.timeline[activeBeatIndex + 1]?.title
                                }`
                          }
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold bg-[#E89B3C] hover:bg-[#F3AA4B] disabled:opacity-40 disabled:cursor-not-allowed text-[#10141D] border-l border-[#344056] whitespace-nowrap cursor-pointer"
                        >
                          <Wand2 className="w-3.5 h-3.5" />
                          <span>Generate Transition</span>
                        </button>
                      </div>

                      {poseNotice && (
                        <span className="text-xs text-[#E89B3C] font-medium">{poseNotice}</span>
                      )}
                    </div>
                  </div>

                  {viewportOptions.showCameraPath && (
                    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 rounded bg-[#141B27] border border-[#273245] text-[11px] text-[#A8B4C7]">
                      <span>
                        3D Path Visualizer active — drag viewport to orbit around the camera rail (hidden automatically during MP4 export)
                      </span>
                      <span className="font-mono-data text-[#D6DFEE]">
                        Start: Green · Arc/Playhead: Gold · End: Red · Target: Cyan
                      </span>
                    </div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
                    {/* Environment & Motion */}
                    <div className="space-y-2 bg-[#141A25] border border-[#232A37] rounded-md p-2.5">
                      <label className="block space-y-1">
                        <span className="text-[#8C96A8]">Environment Set</span>
                        <select
                          value={activeBeat.environment}
                          onChange={(e) =>
                            onUpdateBeat(activeBeatIndex, (b) => ({
                              ...b,
                              environment: e.target.value as EnvironmentArchetype,
                            }))
                          }
                          className="w-full bg-[#0E131B] border border-[#2A3242] rounded px-2 py-1 text-xs text-[#F3F0E8]"
                        >
                          {ENV_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="block space-y-1">
                        <span className="text-[#8C96A8]">Camera Easing</span>
                        <select
                          value={activeBeat.easing}
                          onChange={(e) =>
                            onUpdateBeat(activeBeatIndex, (b) => ({
                              ...b,
                              easing: e.target.value as EasingName,
                            }))
                          }
                          className="w-full bg-[#0E131B] border border-[#2A3242] rounded px-2 py-1 text-xs text-[#F3F0E8]"
                        >
                          {EASING_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>

                    {/* FOV Start/End */}
                    <div className="space-y-2 bg-[#141A25] border border-[#232A37] rounded-md p-2.5">
                      <div className="grid grid-cols-2 gap-2">
                        <label className="space-y-1">
                          <span className="text-[#8C96A8]">FOV Start</span>
                          <input
                            type="number"
                            min={22}
                            max={72}
                            value={activeBeat.fov}
                            onChange={(e) =>
                              onUpdateBeat(activeBeatIndex, (b) => ({
                                ...b,
                                fov: Number(e.target.value) || 40,
                              }))
                            }
                            className="w-full bg-[#0E131B] border border-[#2A3242] rounded px-2 py-1 font-mono-data text-xs"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="text-[#8C96A8]">FOV End</span>
                          <input
                            type="number"
                            min={22}
                            max={72}
                            value={activeBeat.fovEnd ?? activeBeat.fov}
                            onChange={(e) =>
                              onUpdateBeat(activeBeatIndex, (b) => ({
                                ...b,
                                fovEnd: Number(e.target.value) || b.fov,
                              }))
                            }
                            className="w-full bg-[#0E131B] border border-[#2A3242] rounded px-2 py-1 font-mono-data text-xs"
                          />
                        </label>
                      </div>
                      <div className="text-[11px] text-[#7F8B9F] pt-1">
                        Adjust shake & whip-pan blur inside the dedicated VFX tab.
                      </div>
                    </div>

                    {/* Camera Pos Start / End */}
                    <div className="space-y-2 bg-[#141A25] border border-[#232A37] rounded-md p-2.5">
                      <div className="text-[#8C96A8]">Camera Start XYZ</div>
                      <div className="grid grid-cols-3 gap-1.5">
                        {[0, 1, 2].map((axis) => (
                          <input
                            key={`cs-${axis}`}
                            type="number"
                            step={0.2}
                            value={activeBeat.cameraStart.pos[axis]}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              if (Number.isNaN(val)) return;
                              onUpdateBeat(activeBeatIndex, (b) => {
                                const nextPos: [number, number, number] = [...b.cameraStart.pos];
                                nextPos[axis] = val;
                                return {
                                  ...b,
                                  cameraStart: { ...b.cameraStart, pos: nextPos },
                                };
                              });
                            }}
                            className="w-full bg-[#0E131B] border border-[#2A3242] rounded px-1.5 py-1 font-mono-data text-xs"
                          />
                        ))}
                      </div>
                      <div className="text-[#8C96A8]">Camera End XYZ</div>
                      <div className="grid grid-cols-3 gap-1.5">
                        {[0, 1, 2].map((axis) => (
                          <input
                            key={`ce-${axis}`}
                            type="number"
                            step={0.2}
                            value={activeBeat.cameraEnd.pos[axis]}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              if (Number.isNaN(val)) return;
                              onUpdateBeat(activeBeatIndex, (b) => {
                                const nextPos: [number, number, number] = [...b.cameraEnd.pos];
                                nextPos[axis] = val;
                                return {
                                  ...b,
                                  cameraEnd: { ...b.cameraEnd, pos: nextPos },
                                };
                              });
                            }}
                            className="w-full bg-[#0E131B] border border-[#2A3242] rounded px-1.5 py-1 font-mono-data text-xs"
                          />
                        ))}
                      </div>
                    </div>

                    {/* 2-5 Word Micro-Captions */}
                    <div className="space-y-2 bg-[#141A25] border border-[#232A37] rounded-md p-2.5">
                      <div className="text-[#8C96A8]">
                        Micro-Captions (2–{effective.maxWordsPerChunk} words/chunk)
                      </div>
                      {[0, 1].map((cIdx) => (
                        <input
                          key={`cap-${cIdx}`}
                          type="text"
                          value={activeBeat.caption[cIdx] ?? ''}
                          placeholder={`Chunk ${cIdx + 1}`}
                          onChange={(e) => {
                            const nextText = clampCaptionWords(
                              e.target.value,
                              effective.maxWordsPerChunk
                            );
                            onUpdateBeat(activeBeatIndex, (b) => {
                              const nextCaps = [...b.caption];
                              nextCaps[cIdx] = nextText;
                              return { ...b, caption: nextCaps };
                            });
                          }}
                          className="w-full bg-[#0E131B] border border-[#2A3242] rounded px-2 py-1 text-xs text-[#F3F0E8]"
                        />
                      ))}
                    </div>
                  </div>

                  {/* Per-Beat Director Creative-Intent Line */}
                  <div className="bg-[#141A25] border border-[#232A37] rounded-md p-2.5 space-y-1.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[#8C96A8] font-medium">
                        Creative-Intent Director Line
                      </span>
                      <div className="flex flex-wrap items-center gap-1">
                        {CREATIVE_INTENT_LIST.map((preset) => (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() =>
                              onUpdateBeat(activeBeatIndex, (b) => ({
                                ...b,
                                intentCategory: preset.id,
                                creativeIntent: preset.prompt,
                              }))
                            }
                            className={`px-2 py-0.5 rounded border text-[10px] cursor-pointer ${
                              activeBeat.intentCategory === preset.id
                                ? 'bg-[#E89B3C] text-[#10141D] border-[#E89B3C] font-semibold'
                                : 'bg-[#0E131B] text-[#B8C2D4] border-[#28303F] hover:border-[#46536C]'
                            }`}
                          >
                            {preset.label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <input
                      type="text"
                      value={activeBeat.creativeIntent ?? ''}
                      placeholder="Describe dramatic framing/contrast intent for this beat..."
                      onChange={(e) =>
                        onUpdateBeat(activeBeatIndex, (b) => ({
                          ...b,
                          creativeIntent: e.target.value,
                        }))
                      }
                      className="w-full bg-[#0E131B] border border-[#2A3242] rounded px-2.5 py-1 text-xs text-[#F3F0E8]"
                    />
                  </div>
                </div>
              )}

              {/* THREE DEDICATED SCENE INSPECTOR TABS: LIGHTING / WEATHER / VFX */}
              {(drawerTab === 'lighting' ||
                drawerTab === 'weather' ||
                drawerTab === 'vfx') &&
                activeBeat && (
                  <SceneInspectorPanels
                    activeSubTab={drawerTab}
                    activeBeat={activeBeat}
                    activeChannel={activeChannel}
                    sceneOverrides={sceneOverrides}
                    onChangeBeatLighting={(patch) =>
                      onUpdateBeat(activeBeatIndex, (b) => ({
                        ...b,
                        lighting: { ...(b.lighting ?? {}), ...patch },
                      }))
                    }
                    onChangeBeatWeather={(patch) =>
                      onUpdateBeat(activeBeatIndex, (b) => ({
                        ...b,
                        weather: { ...(b.weather ?? {}), ...patch },
                      }))
                    }
                    onChangeBeatVfx={(patch) =>
                      onUpdateBeat(activeBeatIndex, (b) => ({
                        ...b,
                        vfx: { ...(b.vfx ?? {}), ...patch },
                        ...(typeof patch.shakeIntensity === 'number'
                          ? { shake: patch.shakeIntensity }
                          : {}),
                      }))
                    }
                    onResetBeatSection={(section) =>
                      onResetBeatSection(section, activeBeatIndex)
                    }
                    onToggleSectionOverride={onToggleSectionOverride}
                    onUpdateSectionOverride={onUpdateSectionOverride}
                    onCommitOverrideToBeat={(section) =>
                      onCommitOverrideToBeat(section, activeBeatIndex)
                    }
                  />
                )}

              {/* FULL CAPTIONS STUDIO + CUE EDITOR (1:1 Canvas 2D) */}
              {drawerTab === 'captions' && (
                <CaptionControlPanel
                  style={activeCaptionStyle}
                  cues={activeCaptionCues}
                  userPresets={userCaptionPresets}
                  currentTime={currentTime}
                  totalDuration={totalDuration}
                  onChangeStyle={(patch) => onUpdateCaptionStyle?.(patch)}
                  onApplyPreset={(cfg) => onApplyCaptionPreset?.(cfg)}
                  onSaveUserPreset={(name) => onSaveUserCaptionPreset?.(name)}
                  onDeleteUserPreset={(id) => onDeleteUserCaptionPreset?.(id)}
                  onChangeCues={(nextCues) => onChangeCaptionCues?.(nextCues)}
                  onResetCuesFromTimeline={() => onResetCaptionCues?.()}
                  onSeek={onSeek}
                  onClose={() => setDrawerTab('none')}
                />
              )}

              {/* SIGNATURE LOOK LAB (Relit Chiaroscuro OR Sahara Nocturne Duotone Lab) */}
              {drawerTab === 'looklab' &&
                (isSaharaNocturneActive ? (
                  <SaharaNocturnePanel
                    config={activeSaharaConfig}
                    isSaharaActive={isSaharaNocturneActive}
                    activeFlowPack={
                      activeSequence.length > 0
                        ? activeSavedFlowPacks.find(
                            (p) =>
                              p.packId ===
                              (activeSequence.find(
                                (s) => currentTime >= s.startSec && currentTime < s.endSec
                              )?.packId ??
                                activeSequence[activeSequence.length - 1]?.packId)
                          ) ??
                          viewportOptions.activeFlowPack ??
                          null
                        : viewportOptions.activeFlowPack ?? null
                    }
                    onUpdatePackLayer={onUpdateFlowPackLayer}
                    onChangeConfig={(patch) => onUpdateSaharaConfig?.(patch)}
                    onSelectMood={(moodId) => onSelectSaharaMood?.(moodId)}
                    onResetMood={() => onResetSaharaMood?.()}
                    onActivateSaharaStyle={() => onSelectChannel('sahara-nocturne')}
                    onClose={() => setDrawerTab('none')}
                  />
                ) : (
                  <RelitLookLabPanel
                    look={activeRelitLook}
                    isRelitActive={isRelitChiaroscuroActive}
                    onChangeLook={(patch) => onUpdateRelitLook?.(patch)}
                    onSelectPreset={(presetId) => onSelectRelitLookPreset?.(presetId)}
                    onResetPreset={() => onResetRelitLookPreset?.()}
                    onActivateRelitStyle={() => onSelectChannel('relit-chiaroscuro')}
                    onClose={() => setDrawerTab('none')}
                  />
                ))}

              {/* GPU Volumetric Point Cloud Controls */}
              {drawerTab === 'pointcloud' && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold uppercase tracking-wider text-[#9AA5B8]">
                        GPU Volumetric Point Cloud (THREE.Points + GLSL)
                      </span>
                      <span className="text-[11px] font-mono-data px-2 py-0.5 rounded bg-[#182030] border border-[#2A3548] text-[#E89B3C]">
                        {(activePointCloud.pointCount / 1000).toFixed(0)}K pts · {activePointCloud.mode}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateViewportOptions({
                            pointCloud: {
                              ...DEFAULT_POINT_CLOUD_CONFIG,
                              mode: activePointCloud.mode === 'off' ? 'overlay' : activePointCloud.mode,
                            },
                          })
                        }
                        className="px-2.5 py-1 rounded border text-[11px] bg-[#161C27] text-[#9AA5B8] border-[#2A3344] hover:text-[#F3F0E8] cursor-pointer"
                      >
                        Reset Uniforms
                      </button>
                      <button
                        type="button"
                        onClick={() => setDrawerTab('none')}
                        className="text-xs text-[#9AA5B8] hover:text-[#F3F0E8] cursor-pointer"
                      >
                        Close
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
                    {/* Render Mode + Blend Mode */}
                    <div className="bg-[#141A25] border border-[#232A37] rounded-md p-2.5 space-y-2.5">
                      <div className="space-y-1.5">
                        <div className="text-[#8C96A8]">Render Mode</div>
                        <div className="grid grid-cols-3 gap-1">
                          {(
                            [
                              { id: 'off', label: 'Off' },
                              { id: 'overlay', label: 'Overlay' },
                              { id: 'solo', label: 'Solo' },
                            ] as Array<{ id: PointCloudMode; label: string }>
                          ).map((m) => (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => updatePointCloud({ mode: m.id })}
                              className={`py-1.5 rounded border text-[11px] cursor-pointer ${
                                activePointCloud.mode === m.id
                                  ? 'bg-[#E89B3C] text-[#10141D] border-[#E89B3C] font-semibold'
                                  : 'bg-[#0E131B] text-[#C5CEDE] border-[#28303F]'
                              }`}
                            >
                              {m.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <div className="text-[#8C96A8]">Blend Mode</div>
                        <div className="grid grid-cols-2 gap-1.5">
                          {(
                            [
                              { id: 'additive', label: 'Additive' },
                              { id: 'normal', label: 'Normal' },
                            ] as Array<{ id: PointCloudBlendMode; label: string }>
                          ).map((b) => (
                            <button
                              key={b.id}
                              type="button"
                              onClick={() => updatePointCloud({ blendMode: b.id })}
                              className={`py-1 rounded border text-[11px] cursor-pointer ${
                                activePointCloud.blendMode === b.id
                                  ? 'bg-[#E89B3C] text-[#10141D] border-[#E89B3C] font-semibold'
                                  : 'bg-[#0E131B] text-[#C5CEDE] border-[#28303F]'
                              }`}
                            >
                              {b.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* Formation & Point Density */}
                    <div className="bg-[#141A25] border border-[#232A37] rounded-md p-2.5 space-y-2.5">
                      <div className="space-y-1.5">
                        <div className="text-[#8C96A8]">Volumetric Formation</div>
                        <div className="grid grid-cols-2 gap-1">
                          {(
                            [
                              { id: 'scene_lidar', label: 'Scene LiDAR' },
                              { id: 'nebula_vortex', label: 'Nebula Vortex' },
                              { id: 'curl_ribbon', label: 'Curl Ribbon' },
                              { id: 'depth_strata', label: 'Depth Strata' },
                            ] as Array<{ id: PointCloudFormation; label: string }>
                          ).map((f) => (
                            <button
                              key={f.id}
                              type="button"
                              onClick={() =>
                                updatePointCloud({
                                  formation: f.id,
                                  mode: activePointCloud.mode === 'off' ? 'solo' : activePointCloud.mode,
                                })
                              }
                              className={`py-1 px-1.5 rounded border text-[11px] truncate cursor-pointer ${
                                activePointCloud.formation === f.id
                                  ? 'bg-[#E89B3C] text-[#10141D] border-[#E89B3C] font-semibold'
                                  : 'bg-[#0E131B] text-[#C5CEDE] border-[#28303F]'
                              }`}
                            >
                              {f.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <div className="text-[#8C96A8]">Buffer Density (150K–300K)</div>
                        <div className="grid grid-cols-4 gap-1">
                          {[150000, 200000, 250000, 300000].map((cnt) => (
                            <button
                              key={cnt}
                              type="button"
                              onClick={() => updatePointCloud({ pointCount: cnt })}
                              className={`py-1 rounded border text-[10px] font-mono-data cursor-pointer ${
                                activePointCloud.pointCount === cnt
                                  ? 'bg-[#E89B3C] text-[#10141D] border-[#E89B3C] font-semibold'
                                  : 'bg-[#0E131B] text-[#C5CEDE] border-[#28303F]'
                              }`}
                            >
                              {cnt / 1000}K
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* Vertex Shader Dynamics */}
                    <div className="bg-[#141A25] border border-[#232A37] rounded-md p-2.5 space-y-2">
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[#8C96A8]">
                          <span>Point Size (uPointSize)</span>
                          <span className="font-mono-data text-[#F3F0E8]">
                            {activePointCloud.pointSize.toFixed(2)}
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0.12}
                          max={1.6}
                          step={0.02}
                          value={activePointCloud.pointSize}
                          onChange={(e) =>
                            updatePointCloud({ pointSize: Number(e.target.value) })
                          }
                          className="w-full accent-[#E89B3C]"
                        />
                      </div>

                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[#8C96A8]">
                          <span>Curl Turbulence</span>
                          <span className="font-mono-data text-[#F3F0E8]">
                            {activePointCloud.turbulence.toFixed(2)}
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={1.8}
                          step={0.05}
                          value={activePointCloud.turbulence}
                          onChange={(e) =>
                            updatePointCloud({ turbulence: Number(e.target.value) })
                          }
                          className="w-full accent-[#E89B3C]"
                        />
                      </div>

                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[#8C96A8]">
                          <span>Noise Speed</span>
                          <span className="font-mono-data text-[#F3F0E8]">
                            {activePointCloud.noiseSpeed.toFixed(2)}
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={2.0}
                          step={0.05}
                          value={activePointCloud.noiseSpeed}
                          onChange={(e) =>
                            updatePointCloud({ noiseSpeed: Number(e.target.value) })
                          }
                          className="w-full accent-[#E89B3C]"
                        />
                      </div>
                    </div>

                    {/* Fragment Splat & DoF Uniforms */}
                    <div className="bg-[#141A25] border border-[#232A37] rounded-md p-2.5 space-y-2">
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[#8C96A8]">
                          <span>Radial Softness</span>
                          <span className="font-mono-data text-[#F3F0E8]">
                            {Math.round(activePointCloud.softness * 100)}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0.15}
                          max={1.0}
                          step={0.05}
                          value={activePointCloud.softness}
                          onChange={(e) =>
                            updatePointCloud({ softness: Number(e.target.value) })
                          }
                          className="w-full accent-[#E89B3C]"
                        />
                      </div>

                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[#8C96A8]">
                          <span>Splat Opacity</span>
                          <span className="font-mono-data text-[#F3F0E8]">
                            {Math.round(activePointCloud.opacity * 100)}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0.1}
                          max={1.0}
                          step={0.05}
                          value={activePointCloud.opacity}
                          onChange={(e) =>
                            updatePointCloud({ opacity: Number(e.target.value) })
                          }
                          className="w-full accent-[#E89B3C]"
                        />
                      </div>

                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[#8C96A8]">
                          <span>DoF Focus Depth</span>
                          <span className="font-mono-data text-[#F3F0E8]">
                            {activePointCloud.focusDistance.toFixed(1)}m
                          </span>
                        </div>
                        <input
                          type="range"
                          min={2.0}
                          max={28.0}
                          step={0.5}
                          value={activePointCloud.focusDistance}
                          onChange={(e) =>
                            updatePointCloud({ focusDistance: Number(e.target.value) })
                          }
                          className="w-full accent-[#E89B3C]"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Primary Studio Control Bar: Channel Selector + Script Switcher + Cam Path + Slice */}
          <div className="px-5 py-2 border-b border-[#202632] flex flex-wrap items-center justify-between gap-2.5">
            {/* Left: Featured 3 Vertical-Slice Channels + All 10 Selector */}
            <div className="flex flex-wrap items-center gap-1.5">
              {FEATURED_CHANNELS.map((ch) => {
                const isActive = ch.id === activeChannel.id;
                return (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => onSelectChannel(ch.id)}
                    className={`inline-flex items-center gap-2 px-2.5 py-1.5 rounded-md border text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      isActive
                        ? 'bg-[#1F2736] text-[#F3F0E8] border-[#E89B3C] font-semibold'
                        : 'bg-[#161C27] text-[#A4B0C4] border-[#262E3D] hover:text-[#F3F0E8] hover:border-[#3D485E]'
                    }`}
                  >
                    <span className="flex items-center gap-0.5">
                      {ch.swatchHex.map((hex, i) => (
                        <span
                          key={i}
                          className="w-2 h-2 rounded-[1px]"
                          style={{ backgroundColor: hex }}
                        />
                      ))}
                    </span>
                    <span>
                      {ch.number} {ch.category}
                    </span>
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => toggleDrawerTab('channels')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  drawerTab === 'channels' || !activeChannel.featuredSlice
                    ? 'bg-[#1F2736] text-[#F3F0E8] border-[#E89B3C] font-medium'
                    : 'bg-[#161C27] text-[#A4B0C4] border-[#262E3D] hover:text-[#F3F0E8]'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>
                  {activeChannel.featuredSlice
                    ? `All ${CHANNEL_LIST.length}`
                    : `${activeChannel.number} ${activeChannel.name}`}
                </span>
              </button>

              <button
                type="button"
                onClick={() => toggleDrawerTab('style')}
                title={`Active rendering styleMode: ${effective.styleMode}`}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  drawerTab === 'style' || styleOverride.enabled
                    ? 'bg-[#1F2736] text-[#F3F0E8] border-[#E89B3C]'
                    : 'bg-[#161C27] text-[#C5CEDE] border-[#262E3D] hover:text-[#F3F0E8]'
                }`}
              >
                <Sliders className="w-3.5 h-3.5 text-[#E89B3C]" />
                <span className="font-mono-data">{effective.styleMode}</span>
              </button>
            </div>

            {/* Right: Script Switcher + Cam Path Toggle + 10s Slice */}
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Active Script Timeline"
                value={activeScriptId}
                onChange={(e) => onSelectScript(e.target.value)}
                className="bg-[#161C27] border border-[#283142] hover:border-[#435068] rounded-md px-2.5 py-1.5 text-xs text-[#F3F0E8] cursor-pointer focus:outline-none focus:border-[#E89B3C]"
              >
                {SCRIPT_LIBRARY.map((sc) => (
                  <option key={sc.id} value={sc.id}>
                    Script: {sc.title}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={handleToggleCameraPath}
                title="Visualize 3D camera trajectory arc between cameraStart and cameraEnd"
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  viewportOptions.showCameraPath
                    ? 'bg-[#E89B3C] text-[#10141D] border-[#E89B3C] font-semibold'
                    : 'bg-[#161C27] text-[#C5CEDE] border-[#283142] hover:border-[#E89B3C]'
                }`}
              >
                <GitBranch className="w-3.5 h-3.5" />
                <span>{viewportOptions.showCameraPath ? 'Cam Path ON' : 'Cam Path'}</span>
              </button>

              <button
                type="button"
                onClick={() => onToggleSliceMode(!verticalSlice10s)}
                className={`px-2.5 py-1.5 rounded-md border text-xs font-mono-data transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  verticalSlice10s
                    ? 'bg-[#1E2736] text-[#F5B449] border-[#42506A]'
                    : 'bg-[#161C27] text-[#9AA5B8] border-[#283142] hover:text-[#F3F0E8]'
                }`}
              >
                {verticalSlice10s ? '10s Slice' : 'Full Cut'}
              </button>
            </div>
          </div>

          {/* Transport, Beat Scrubber & Scene Inspector Tabs (Beat/Cam | Lighting | Weather | VFX) */}
          <div className="px-5 py-2.5 flex flex-wrap lg:flex-nowrap items-center gap-3.5">
            {/* Transport Buttons */}
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => onStepFrame(-1)}
                title="Previous frame (Left Arrow)"
                className="p-1.5 rounded-md bg-[#181F2C] hover:bg-[#232C3D] text-[#C5CEDE] border border-[#262E3D] cursor-pointer"
              >
                <SkipBack className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={onTogglePlay}
                title="Play / Pause (Space)"
                className="px-3 py-1.5 rounded-md bg-[#E89B3C] hover:bg-[#F3AA4B] text-[#10141D] font-semibold text-xs inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                <span>{isPlaying ? 'Pause' : 'Play'}</span>
              </button>
              <button
                type="button"
                onClick={() => onStepFrame(1)}
                title="Next frame (Right Arrow)"
                className="p-1.5 rounded-md bg-[#181F2C] hover:bg-[#232C3D] text-[#C5CEDE] border border-[#262E3D] cursor-pointer"
              >
                <SkipForward className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Interactive Multi-Beat Scrubber */}
            <div className="flex-1 min-w-[180px] space-y-1">
              <div
                ref={scrubberRef}
                onPointerDown={(e) => {
                  setIsScrubbing(true);
                  scrubFromClientX(e.clientX);
                }}
                className="relative h-6 rounded bg-[#0C1018] border border-[#262E3D] overflow-hidden cursor-pointer flex"
              >
                {activeSequence.length > 0
                  ? activeSequence.map((seg, idx) => {
                      const widthPct =
                        totalDuration > 0
                          ? Math.max(2, ((seg.endSec - seg.startSec) / totalDuration) * 100)
                          : 25;
                      const isCurrent = activeSeqSlice?.item.id === seg.id;
                      const packName =
                        activeSavedFlowPacks.find((p) => p.packId === seg.packId)?.name ??
                        seg.packId;
                      return (
                        <div
                          key={seg.id}
                          style={{ width: `${widthPct}%` }}
                          className={`h-full border-r border-[#232A37] last:border-r-0 px-1.5 flex items-center gap-1 text-[10px] truncate transition-colors ${
                            isCurrent
                              ? 'bg-[#253045] text-[#F5F2EA] font-medium'
                              : 'text-[#8997AE] hover:bg-[#161D2A]'
                          }`}
                          title={`S${idx + 1}: ${packName} (${seg.startSec}s–${seg.endSec}s · ${seg.cameraMove})`}
                        >
                          <span className="font-mono-data text-[#E89B3C] shrink-0">
                            S{idx + 1}
                          </span>
                          <span className="truncate">{packName}</span>
                        </div>
                      );
                    })
                  : timeline.timeline.map((beat, idx) => {
                      const widthPct =
                        totalDuration > 0
                          ? ((beat.endSec - beat.startSec) / totalDuration) * 100
                          : 20;
                      const isCurrent = idx === activeBeatIndex;
                      return (
                        <div
                          key={beat.id}
                          style={{ width: `${widthPct}%` }}
                          className={`h-full border-r border-[#232A37] last:border-r-0 px-1.5 flex items-center text-[10px] truncate transition-colors ${
                            isCurrent
                              ? 'bg-[#253045] text-[#F5F2EA] font-medium'
                              : 'text-[#7F8B9F] hover:bg-[#161D2A]'
                          }`}
                        >
                          {beat.title}
                        </div>
                      );
                    })}
                {/* Playhead line */}
                <div
                  className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-[#E89B3C]"
                  style={{ left: `${playheadPct}%` }}
                />
              </div>

              <div className="flex items-center justify-between gap-3 text-[11px] text-[#8C96A8]">
                <span className="truncate font-mono-data">
                  <span className="text-[#E89B3C]">{renderDebug?.styleMode ?? effective.styleMode}</span>
                  {' · '}
                  <span className="text-[#C5CEDE]">
                    {renderDebug?.materialType ?? effective.profile.materialType}
                  </span>
                  {' · '}
                  <span className="text-[#9EB0CA]">
                    {renderDebug ? `${renderDebug.meshCount} meshes` : '...'}
                  </span>
                  {' · '}
                  <span className="font-sans text-[#8C96A8]">
                    {activeSeqSlice
                      ? `S${activeSeqSlice.index + 1} (${activeSeqSlice.item.cameraMove})`
                      : activeBeat?.shotLabel}
                  </span>
                </span>
                <span className="font-mono-data text-[#C5CEDE] shrink-0">
                  {currentTime.toFixed(2)}s / {totalDuration.toFixed(2)}s
                </span>
              </div>
            </div>

            {/* Scene Inspector Tabs: Beat/Cam + Lighting + Weather + VFX */}
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => toggleDrawerTab('beat')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-xs whitespace-nowrap cursor-pointer ${
                  drawerTab === 'beat'
                    ? 'bg-[#1F2736] text-[#F3F0E8] border-[#E89B3C]'
                    : 'bg-[#161C27] text-[#B8C2D4] border-[#262E3D] hover:text-[#F3F0E8]'
                }`}
              >
                <Camera className="w-3.5 h-3.5" />
                <span>Beat / Cam</span>
              </button>

              <button
                type="button"
                onClick={() => toggleDrawerTab('lighting')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-xs whitespace-nowrap cursor-pointer ${
                  drawerTab === 'lighting'
                    ? 'bg-[#1F2736] text-[#F3F0E8] border-[#E89B3C]'
                    : sceneOverrides.lighting.enabled
                    ? 'bg-[#222B3B] text-[#F5B449] border-[#66502A]'
                    : 'bg-[#161C27] text-[#B8C2D4] border-[#262E3D] hover:text-[#F3F0E8]'
                }`}
              >
                <Sun className="w-3.5 h-3.5" />
                <span>Lighting</span>
              </button>

              <button
                type="button"
                onClick={() => toggleDrawerTab('weather')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-xs whitespace-nowrap cursor-pointer ${
                  drawerTab === 'weather'
                    ? 'bg-[#1F2736] text-[#F3F0E8] border-[#E89B3C]'
                    : sceneOverrides.weather.enabled
                    ? 'bg-[#222B3B] text-[#F5B449] border-[#66502A]'
                    : 'bg-[#161C27] text-[#B8C2D4] border-[#262E3D] hover:text-[#F3F0E8]'
                }`}
              >
                <CloudRain className="w-3.5 h-3.5" />
                <span>Weather</span>
              </button>

              <button
                type="button"
                onClick={() => toggleDrawerTab('vfx')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-xs whitespace-nowrap cursor-pointer ${
                  drawerTab === 'vfx'
                    ? 'bg-[#1F2736] text-[#F3F0E8] border-[#E89B3C]'
                    : sceneOverrides.vfx.enabled
                    ? 'bg-[#222B3B] text-[#F5B449] border-[#66502A]'
                    : 'bg-[#161C27] text-[#B8C2D4] border-[#262E3D] hover:text-[#F3F0E8]'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>VFX</span>
              </button>

              <button
                type="button"
                onClick={() => toggleDrawerTab('captions')}
                title="Full Caption Typography, Box, Placement, Animation & Cue Editor"
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-xs whitespace-nowrap cursor-pointer ${
                  drawerTab === 'captions'
                    ? 'bg-[#1F2736] text-[#F3F0E8] border-[#E89B3C]'
                    : activeCaptionStyle.enabled
                    ? 'bg-[#161C27] text-[#E6EBF3] border-[#384660] hover:text-white'
                    : 'bg-[#161C27] text-[#8C96A8] border-[#262E3D] hover:text-[#F3F0E8]'
                }`}
              >
                <Type className="w-3.5 h-3.5" />
                <span>Captions</span>
              </button>

              <button
                type="button"
                onClick={() => toggleDrawerTab('looklab')}
                title="Relit Chiaroscuro & Sahara Nocturne Signature Look Lab"
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-xs whitespace-nowrap cursor-pointer ${
                  drawerTab === 'looklab'
                    ? 'bg-[#1F2736] text-[#F3F0E8] border-[#E89B3C]'
                    : isRelitChiaroscuroActive || isSaharaNocturneActive
                    ? 'bg-[#222B3B] text-[#F5B449] border-[#66502A]'
                    : 'bg-[#161C27] text-[#B8C2D4] border-[#262E3D] hover:text-[#F3F0E8]'
                }`}
              >
                <Wand2 className="w-3.5 h-3.5" />
                <span>Look Lab</span>
              </button>

              <button
                type="button"
                onClick={() => setSequenceSidebarOpen((v) => !v)}
                title="Multi-Scene Flow Pack Sequencer (0s → 60s cuts with zero-hitch preloading)"
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-xs whitespace-nowrap cursor-pointer ${
                  sequenceSidebarOpen
                    ? 'bg-[#1F2736] text-[#F3F0E8] border-[#E89B3C]'
                    : activeSequence.length > 0
                    ? 'bg-[#182636] text-[#8CEEFF] border-[#38758E]'
                    : 'bg-[#161C27] text-[#B8C2D4] border-[#262E3D] hover:text-[#F3F0E8]'
                }`}
              >
                <Film className="w-3.5 h-3.5" />
                <span>
                  Sequence{activeSequence.length > 0 ? ` (${activeSequence.length})` : ''}
                </span>
              </button>

              <button
                type="button"
                onClick={() => toggleDrawerTab('pointcloud')}
                title="GPU-Accelerated Volumetric Point Cloud Renderer (THREE.Points + GLSL)"
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-xs whitespace-nowrap cursor-pointer ${
                  drawerTab === 'pointcloud'
                    ? 'bg-[#1F2736] text-[#F3F0E8] border-[#E89B3C]'
                    : activePointCloud.mode !== 'off'
                    ? 'bg-[#222B3B] text-[#F5B449] border-[#66502A]'
                    : 'bg-[#161C27] text-[#B8C2D4] border-[#262E3D] hover:text-[#F3F0E8]'
                }`}
              >
                <Aperture className="w-3.5 h-3.5" />
                <span>Point Cloud</span>
              </button>

              <div className="inline-flex items-center gap-1.5 px-1.5 py-1 rounded-md bg-[#161C27] border border-[#262E3D]">
                <button
                  type="button"
                  onClick={onToggleMute}
                  title={isMuted ? 'Unmute procedural audio' : 'Mute procedural audio'}
                  className="text-[#C5CEDE] hover:text-white cursor-pointer"
                >
                  {isMuted ? (
                    <VolumeX className="w-3.5 h-3.5" />
                  ) : (
                    <Volume2 className="w-3.5 h-3.5" />
                  )}
                </button>
                <input
                  type="range"
                  aria-label="Master audio volume"
                  title={`Master Audio Volume (${Math.round(masterVolume * 100)}%)`}
                  min={0}
                  max={1}
                  step={0.05}
                  value={isMuted ? 0 : masterVolume}
                  onChange={(e) => {
                    const nextVol = Number(e.target.value);
                    onChangeMasterVolume(nextVol);
                    if (isMuted && nextVol > 0) {
                      onToggleMute();
                    }
                  }}
                  className="w-14 h-1 accent-[#E89B3C] bg-[#242C3C] rounded cursor-pointer"
                />
              </div>

              <button
                type="button"
                onClick={handleSnapshotPng}
                title="Save PNG snapshot"
                className="px-2 py-1.5 rounded-md bg-[#161C27] hover:bg-[#212A3A] text-[#C5CEDE] border border-[#262E3D] text-xs whitespace-nowrap cursor-pointer"
              >
                PNG
              </button>

              <button
                type="button"
                onClick={() => setDockVisible(false)}
                title="Hide Controls (H)"
                className="p-1.5 rounded-md bg-[#161C27] hover:bg-[#212A3A] text-[#9AA5B8] border border-[#262E3D] cursor-pointer"
              >
                {dockVisible ? (
                  <ChevronDown className="w-3.5 h-3.5" />
                ) : (
                  <Eye className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          </div>
        </section>
      )}
    </div>
  );
};
