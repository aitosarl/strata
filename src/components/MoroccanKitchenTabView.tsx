import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookmarkCheck,
  Box,
  Camera,
  ChevronDown,
  ChevronUp,
  Cpu,
  Download,
  Film,
  Layers,
  Pause,
  Play,
  RotateCcw,
  Sliders,
  Sparkles,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  createMoroccanKitchenHeroStage,
  type MoroccanHeroStageHandle,
  type MoroccanTexturePreviewItem,
} from '../styles/moroccan-kitchen-stopmo/heroStage';
import {
  MOROCCAN_CAMERA_PRESETS,
  MOROCCAN_RENDER_FPS,
  MOROCCAN_TIMELINE_DURATION_SEC,
  MOROCCAN_TIMELINE_SHOTS,
  type MoroccanCameraPresetId,
  type MoroccanTimelineFrameState,
} from '../styles/moroccan-kitchen-stopmo/timeline';
import {
  MoroccanFoleyPlayer,
  renderMoroccanFoleyWav,
} from '../styles/moroccan-kitchen-stopmo/proceduralAudio';
import {
  exportMoroccanKitchenAudioVideo,
  type MoroccanExportProgress,
} from '../styles/moroccan-kitchen-stopmo/exportAV';
import { MOROCCAN_MATERIAL_PRESETS } from '../styles/materialFactory';
import {
  CULINARY_PROP_CATALOG,
  resolveIngredientTintHex,
} from '../styles/moroccan-kitchen-stopmo/propEngine';
import {
  STOPMO_DEFAULT_FPS,
  STOPMO_MAX_CAMERA_VFOV_DEG,
  STOPMO_POS_JITTER_M,
  STOPMO_ROT_JITTER_RAD,
} from '../animation/stopMotionModifier';
import { auditionKitchenFoleyCue } from '../engine/audioSynth';
import type { AssembleScriptResult } from '../compiler/sceneAssembler';
import {
  compileRecipeToScene,
  RECIPE_QUICK_FILL_PRESETS,
} from '../compiler/recipeCompiler';
import {
  findBeatIndexAtTime,
  getTimelineDurationSec,
  SCRIPT_MOROCCAN_KEFTA_TAGINE_45S,
} from '../data/scriptLibrary';
import {
  drawRecipeShortsOverlayOnCanvas,
  resolveDemo45sRecipeOverlay,
} from '../styles/moroccan-kitchen-stopmo/recipeOverlayHud';
import {
  DEFAULT_MOROCCAN_STYLE_CONTROLS,
  type MoroccanStyleControls,
} from '../styles/moroccan-kitchen-stopmo/controls';
import {
  createMidaOutroRenderer,
  getAmazighPlatePreviewDataUrl,
  MIDA_OUTRO_DURATION_SEC,
  type MidaOutroRendererHandle,
} from '../styles/moroccan-kitchen-stopmo/midaOutro';
import {
  CHANNEL_PRESETS,
  createDefaultOverrideFromChannel,
  resolveEffectiveChannelConfig,
} from '../scene3d/channelPresets';
import { StoryStage3D } from '../scene3d/StoryStage3D';
import { DEFAULT_POINT_CLOUD_CONFIG } from '../scene3d/PointCloudRenderer';
import { resolveBeatVfx } from '../scene3d/sceneConfigResolvers';
import { drawVfxOverlayOnCanvas } from '../scene3d/vfxOverlayRenderer';
import {
  ENGINE_VERSION,
  TIMELINE_SCHEMA_VERSION,
  type BeatLightingConfig,
  type BeatVfxConfig,
  type PropKind,
  type PropPlacement,
  type SceneInspectorOverrides,
  type UniversalTimeline,
} from '../types/story3d';
import {
  MoroccanSavedPropsDrawer,
  MoroccanScenePropsPanel,
  MoroccanStudioLightingSection,
} from './MoroccanStudioInspectorPanels';
import {
  clearSavedProps,
  deleteSavedProp,
  getDefaultMaterialParamsForPropKind,
  loadSavedProps,
  restoreSeededCatalog50,
  upsertSavedProp,
  type SavedMoroccanPropSpec,
} from '../styles/moroccan-kitchen-stopmo/savedPropLibrary';
import { COOKTOP_DIFFUSER_TOP_Y } from '../styles/moroccan-kitchen-stopmo/cooktopBurner';
import { TAGINE_INNER_FLOOR_LOCAL_Y } from '../styles/moroccan-kitchen-stopmo/propEngine';

const CAMERA_PRESET_LIST: ReadonlyArray<{ id: MoroccanCameraPresetId | 'auto'; label: string }> = [
  { id: 'auto', label: 'Auto Cut' },
  { id: 'hero_counter', label: MOROCCAN_CAMERA_PRESETS.hero_counter.shortLabel },
  { id: 'overhead_board', label: MOROCCAN_CAMERA_PRESETS.overhead_board.shortLabel },
  { id: 'low_sizzle', label: MOROCCAN_CAMERA_PRESETS.low_sizzle.shortLabel },
  { id: 'lid_cutaway', label: MOROCCAN_CAMERA_PRESETS.lid_cutaway.shortLabel },
];

const MOROCCAN_SEED = 104729;

const FOLEY_CUES: ReadonlyArray<{
  id: 'clay_clink' | 'wood_pop' | 'oil_glug' | 'sizzle_bed' | 'bubble_pop' | 'herb_chime';
  label: string;
  spec: string;
}> = [
  { id: 'clay_clink', label: 'clay_clink', spec: '780Hz + 1420Hz · 65ms' },
  { id: 'wood_pop', label: 'wood_pop', spec: '420Hz→190Hz · 35ms' },
  { id: 'oil_glug', label: 'oil_glug', spec: '180Hz→340Hz · 3-step pulse' },
  { id: 'sizzle_bed', label: 'sizzle_bed', spec: '>2.5kHz · -18dB (-8dB lid duck)' },
  { id: 'bubble_pop', label: 'bubble_pop', spec: '320Hz→600Hz · 30ms' },
  { id: 'herb_chime', label: 'herb_chime', spec: 'Chime + cilantro rustle' },
];

export interface MoroccanKitchenTabViewProps {
  sceneOverrides: SceneInspectorOverrides;
  moroccanControls: MoroccanStyleControls;
  onUpdateMoroccanControls: (patch: Partial<MoroccanStyleControls>) => void;
  onResetMoroccanControls: () => void;
  isMuted: boolean;
  masterVolume: number;
  onToggleMute: () => void;
  compiledTimeline?: UniversalTimeline | null;
  onCompileTimelineInPlace?: (timeline: UniversalTimeline) => void;
  onUpdateCompiledTimeline?: (timeline: UniversalTimeline) => void;
  onClearCompiledTimeline?: () => void;
  onUpdateLightingOverride?: (patch: Partial<BeatLightingConfig>) => void;
  onUpdateVfxOverride?: (patch: Partial<BeatVfxConfig>) => void;
  onResetStudioLighting?: () => void;
  onOpenStageTab?: () => void;
  onApplyAssembledResult?: (result: AssembleScriptResult) => void;
  onOpenTimelineInStage?: (timeline: UniversalTimeline) => void;
  onCompileAndExportTimeline?: (timeline: UniversalTimeline) => void;
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/**
 * Builds a clean single-beat 9:16 UniversalTimeline to preview ANY of the 50 seeded
 * (or user-saved) Moroccan props live on the cedar cutting board or cast-iron burner.
 */
function buildSinglePropPreviewTimeline(
  spec: SavedMoroccanPropSpec,
  foodState: 'whole' | 'diced' | 'simmering'
): UniversalTimeline {
  const onBurner = spec.previewSurface === 'burner';
  const BOARD_Y = 0.03;
  const BURNER_Y = COOKTOP_DIFFUSER_TOP_Y;
  const VESSEL_FLOOR_Y = BURNER_Y + TAGINE_INNER_FLOOR_LOCAL_Y;

  // Map multi-kind native food props cleanly across Whole -> Diced -> Simmering
  let resolvedKind: PropKind = spec.geometryType;
  if (spec.archetype === 'red_onion') {
    resolvedKind = foodState === 'whole' ? 'whole_onion' : 'diced_onion';
  } else if (spec.archetype === 'tomato') {
    resolvedKind = foodState === 'whole' ? 'whole_tomato' : 'diced_tomato';
  } else if (spec.archetype === 'garlic') {
    resolvedKind = foodState === 'whole' ? 'whole_garlic' : 'diced_garlic';
  } else if (spec.archetype === 'tagine') {
    resolvedKind = foodState === 'simmering' ? 'tagine_cutaway' : 'tagine';
  }

  const props: PropPlacement[] = [];
  const isVesselLiquid =
    spec.archetype === 'olive_oil' ||
    spec.archetype === 'water_broth' ||
    spec.archetype === 'tomato_sauce';

  if (isVesselLiquid) {
    // Seat an open terracotta tagine base on the cast-iron burner so liquids pour/simmer inside it
    props.push({
      id: 'preview-carrier-tagine',
      kind: 'tagine',
      pos: [0, BURNER_Y, 0],
      rotY: 0,
      scale: 1.0,
      lidPose: 'open',
      foodState: 'simmering',
    });
  }

  const previewScale = onBurner
    ? spec.defaultScale
    : Math.min(1.45, Math.max(1.12, spec.defaultScale * 1.24));

  props.push({
    id: `preview-${spec.id}-${foodState}`,
    kind: resolvedKind,
    catalogArchetype: spec.archetype,
    ingredientLabel: spec.label,
    tintHex: spec.primaryColor,
    secondaryTintHex: spec.secondaryColor,
    savedPropId: spec.id,
    pos: isVesselLiquid
      ? [0, VESSEL_FLOOR_Y, 0]
      : onBurner
      ? [0, BURNER_Y, 0]
      : [0, BOARD_Y, 0.008],
    rotY: onBurner ? 0.12 : 0.28,
    scale: previewScale,
    foodState,
    lidPose:
      spec.archetype === 'tagine'
        ? foodState === 'simmering'
          ? 'closed'
          : 'offset'
        : undefined,
    materialParams: {
      roughness: spec.roughness,
      clearcoat: spec.clearcoat,
      bumpScale: spec.bumpScale,
      bumpSeed: spec.bumpSeed,
    },
  });

  const cam = onBurner
    ? {
        start: { pos: [0.02, 0.34, 0.52] as [number, number, number], target: [0.0, 0.11, 0.0] as [number, number, number] },
        end: { pos: [-0.02, 0.33, 0.5] as [number, number, number], target: [0.0, 0.11, 0.0] as [number, number, number] },
        fov: 38,
      }
    : {
        // Close-up 3/4 overhead framing directly over the cedar cutting board
        start: { pos: [0.02, 0.32, 0.24] as [number, number, number], target: [0.0, 0.045, 0.008] as [number, number, number] },
        end: { pos: [-0.02, 0.31, 0.23] as [number, number, number], target: [0.0, 0.045, 0.008] as [number, number, number] },
        fov: 34,
      };

  return {
    id: `prop_preview_${spec.keyword}_${foodState}`,
    title: `Prop Preview: ${spec.label}`,
    subtitle: `${onBurner ? 'Cast-Iron Burner' : 'Cedar Board'} · ${foodState}`,
    fps: 30,
    seed: spec.bumpSeed || MOROCCAN_SEED,
    recommendedChannel: 'moroccan-kitchen-stopmo',
    engineVersion: ENGINE_VERSION,
    schemaVersion: TIMELINE_SCHEMA_VERSION,
    aspectMode: '9:16',
    styleId: 'moroccan-kitchen-stopmo',
    styleVersion: '1.0.0',
    projection: 'perspective',
    timeline: [
      {
        id: 'prop-preview-beat',
        title: `Preview · ${spec.label}`,
        shotLabel: onBurner ? 'Burner Studio Preview' : 'Cedar Board Preview',
        startSec: 0,
        endSec: 4.0,
        environment: 'studio_plaza',
        actors: [],
        props,
        cameraStart: cam.start,
        cameraEnd: cam.end,
        fov: cam.fov,
        fovEnd: cam.fov,
        easing: 'easeInOutCubic',
        shake: 0,
        caption: [spec.label],
        highlightWords: [spec.label],
        setPieceProgress: [0.92, 1.0],
        creativeIntent: `Live 3D prop inspection for ${spec.label}`,
        intentCategory: 'establish_hook',
        transitionType: 'cut',
        shotSize: onBurner ? 'CU' : 'INSERT',
        beatRole: 'example',
        recipeStage: onBurner ? (foodState === 'simmering' ? 'cook_simmer' : 'oil_base') : 'prep',
      },
    ],
  };
}

/**
 * Moroccan Kitchen Style Tab (`moroccan-kitchen-stopmo`).
 *
 * Hosts:
 *  - Live 9:16 vertical studio preview of the selectable 45s Kefta & Egg Tagine demo preset
 *    (30fps render / 12fps stepped stop-motion + synced 48kHz Foley audio).
 *  - Collapsible "Style Engines & Recipe Runner" drawer exposing all 4 registered engine modules
 *    (Material/Texture Engine, Cookware & Food Prop Engine, 12fps Stop-Motion Transform Engine,
 *    Kitchen Foley Audio Engine) and compiling any new recipe script or Scene JSON directly into
 *    the app's unified Stage + Export MP4 pipeline.
 */
export const MoroccanKitchenTabView: React.FC<MoroccanKitchenTabViewProps> = ({
  sceneOverrides,
  moroccanControls,
  onUpdateMoroccanControls,
  onResetMoroccanControls,
  isMuted,
  masterVolume,
  onToggleMute,
  compiledTimeline: externalCompiledTimeline,
  onCompileTimelineInPlace,
  onUpdateCompiledTimeline,
  onClearCompiledTimeline,
  onUpdateLightingOverride,
  onUpdateVfxOverride,
  onResetStudioLighting,
  onOpenStageTab,
  onOpenTimelineInStage,
  onCompileAndExportTimeline,
}) => {
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const hudCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const handleRef = useRef<MoroccanHeroStageHandle | null>(null);
  const compiledStageRef = useRef<StoryStage3D | null>(null);
  const outroRendererRef = useRef<MidaOutroRendererHandle | null>(null);
  const logoFileInputRef = useRef<HTMLInputElement | null>(null);
  const audioPlayerRef = useRef<MoroccanFoleyPlayer | null>(null);
  const exportAbortRef = useRef<AbortController | null>(null);
  const timeRef = useRef<number>(0);
  const cameraOverrideRef = useRef<MoroccanCameraPresetId | 'auto'>('auto');

  const [localCompiledTimeline, setLocalCompiledTimeline] = useState<UniversalTimeline | null>(
    externalCompiledTimeline ?? null
  );
  const [compileNotice, setCompileNotice] = useState<string | null>(null);
  const [compiledRenderRev, setCompiledRenderRev] = useState<number>(0);
  const [timeSec, setTimeSec] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [cameraOverride, setCameraOverride] = useState<MoroccanCameraPresetId | 'auto'>('auto');
  const [frameState, setFrameState] = useState<MoroccanTimelineFrameState | null>(null);
  const [showControlsDrawer, setShowControlsDrawer] = useState<boolean>(false);
  const [showTextures, setShowTextures] = useState<boolean>(false);
  const [showEnginesDrawer, setShowEnginesDrawer] = useState<boolean>(false);
  const [showScenePropsDrawer, setShowScenePropsDrawer] = useState<boolean>(false);
  const [showSavedPropsDrawer, setShowSavedPropsDrawer] = useState<boolean>(false);
  const [savedProps, setSavedProps] = useState<SavedMoroccanPropSpec[]>(() => loadSavedProps());
  const [livePropPreview, setLivePropPreview] = useState<{
    spec: SavedMoroccanPropSpec;
    foodState: 'whole' | 'diced' | 'simmering';
    timeline: UniversalTimeline;
  } | null>(null);
  const [drawerTab, setDrawerTab] = useState<'recipes' | 'engines'>('recipes');
  const [recipeTitle, setRecipeTitle] = useState<string>(RECIPE_QUICK_FILL_PRESETS[0].title);
  const [recipeScript, setRecipeScript] = useState<string>(RECIPE_QUICK_FILL_PRESETS[0].recipeText);
  const [recipeError, setRecipeError] = useState<string | null>(null);
  const [dockCollapsed, setDockCollapsed] = useState<boolean>(false);
  const [textures, setTextures] = useState<MoroccanTexturePreviewItem[]>([]);
  const [exportProgress, setExportProgress] = useState<MoroccanExportProgress | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [logoRenderRev, setLogoRenderRev] = useState<number>(0);
  const [isLogoDragging, setIsLogoDragging] = useState<boolean>(false);

  useEffect(() => {
    if (externalCompiledTimeline !== undefined) {
      setLocalCompiledTimeline(externalCompiledTimeline);
    }
  }, [externalCompiledTimeline]);

  const activeCompiledTimeline = livePropPreview?.timeline ?? localCompiledTimeline;
  const isCompiledMode = Boolean(activeCompiledTimeline);

  const baseDurationSec = useMemo(
    () =>
      activeCompiledTimeline
        ? Math.max(0.5, getTimelineDurationSec(activeCompiledTimeline))
        : MOROCCAN_TIMELINE_DURATION_SEC,
    [activeCompiledTimeline]
  );

  const totalPreviewDurationSec = moroccanControls.autoAppendMidaOutro
    ? baseDurationSec + MIDA_OUTRO_DURATION_SEC
    : baseDurationSec;

  const amazighFallbackPreviewUrl = useMemo(() => {
    try {
      return getAmazighPlatePreviewDataUrl();
    } catch {
      return '';
    }
  }, []);

  const moroccanChannelPreset = CHANNEL_PRESETS['moroccan-kitchen-stopmo'];
  const moroccanLockedOverride = useMemo(
    () => createDefaultOverrideFromChannel(moroccanChannelPreset),
    [moroccanChannelPreset]
  );
  const moroccanEffectiveConfig = useMemo(
    () => resolveEffectiveChannelConfig(moroccanChannelPreset, moroccanLockedOverride),
    [moroccanChannelPreset, moroccanLockedOverride]
  );

  const activeCompiledBeat = useMemo(() => {
    if (!activeCompiledTimeline) return null;
    const idx = findBeatIndexAtTime(activeCompiledTimeline, Math.min(baseDurationSec, timeSec));
    return {
      index: idx,
      beat: activeCompiledTimeline.timeline[idx] ?? activeCompiledTimeline.timeline[0] ?? null,
    };
  }, [activeCompiledTimeline, baseDurationSec, timeSec]);

  const liveRecipePreview = useMemo(() => {
    const trimmed = recipeScript.trim();
    if (!trimmed || trimmed.startsWith('{')) return null;
    return compileRecipeToScene(trimmed, {
      title: recipeTitle.trim() || undefined,
      fps: 30,
      maxDurationSec: 45,
      persistGeneratedProps: false,
    });
  }, [recipeScript, recipeTitle, savedProps]);

  // Keep refs of latest props/state for immediate imperative frame rendering inside rAF / stage mount
  const sceneOverridesRef = useRef(sceneOverrides);
  sceneOverridesRef.current = sceneOverrides;
  const moroccanControlsRef = useRef(moroccanControls);
  moroccanControlsRef.current = moroccanControls;
  const compiledTimelineRef = useRef(activeCompiledTimeline);
  compiledTimelineRef.current = activeCompiledTimeline;

  // Mount-once MIDA Outro renderer + 45s Foley audio player
  useEffect(() => {
    const outroRenderer = createMidaOutroRenderer({
      width: 720,
      height: 1280,
      seed: MOROCCAN_SEED,
      logoDataUrl: moroccanControlsRef.current.midaOutroLogoDataUrl ?? null,
    });
    outroRendererRef.current = outroRenderer;

    const player = new MoroccanFoleyPlayer(MOROCCAN_SEED, true);
    audioPlayerRef.current = player;
    void player.ensureBuffer().catch(() => {});

    return () => {
      exportAbortRef.current?.abort();
      player.dispose();
      audioPlayerRef.current = null;
      outroRenderer.dispose();
      outroRendererRef.current = null;
    };
  }, []);

  // Mount the active 9:16 WebGL2 stage (either 45s Kefta hero demo OR live StoryStage3D for compiled recipes)
  // Strictly guarantees only one WebGL2 context exists inside canvasHostRef at any time.
  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) return;
    host.innerHTML = '';

    if (isCompiledMode) {
      const stage = new StoryStage3D(host, moroccanChannelPreset);
      compiledStageRef.current = stage;
      const tl = compiledTimelineRef.current;
      if (tl) {
        const dur = Math.max(0.5, getTimelineDurationSec(tl));
        stage.renderFrame(
          Math.min(dur, timeRef.current),
          tl,
          moroccanChannelPreset,
          moroccanLockedOverride,
          sceneOverridesRef.current,
          false,
          false,
          DEFAULT_POINT_CLOUD_CONFIG,
          'final',
          undefined,
          moroccanControlsRef.current,
          null,
          null
        );
      }
      setCompiledRenderRev((r) => r + 1);

      return () => {
        compiledStageRef.current = null;
        stage.dispose();
        host.innerHTML = '';
      };
    }

    const handle = createMoroccanKitchenHeroStage(host, {
      width: 720,
      height: 1280,
      seed: MOROCCAN_SEED,
      lidPose: 'closed',
      dofEnabled: true,
      fitContainer: true,
      initialTimeSec: Math.min(MOROCCAN_TIMELINE_DURATION_SEC, timeRef.current),
      cameraOverride: cameraOverrideRef.current,
    });
    handle.setSceneOverrides(sceneOverridesRef.current);
    handle.setMoroccanControls(moroccanControlsRef.current);
    handleRef.current = handle;
    setFrameState(handle.getTimelineState());
    setTextures(handle.getTexturePreviews());

    return () => {
      handleRef.current = null;
      handle.dispose();
      host.innerHTML = '';
    };
  }, [isCompiledMode, moroccanChannelPreset, moroccanLockedOverride]);

  // Sync custom uploaded PNG/JPEG ceramic plate logo into the live MIDA Outro 3D renderer
  useEffect(() => {
    const renderer = outroRendererRef.current;
    if (!renderer) return;
    let cancelled = false;
    void renderer
      .setCustomLogoDataUrl(moroccanControls.midaOutroLogoDataUrl ?? null)
      .then(() => {
        if (!cancelled) {
          setLogoRenderRev((r) => r + 1);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [moroccanControls.midaOutroLogoDataUrl]);

  const applyTime = useCallback(
    (nextT: number, camOverride: MoroccanCameraPresetId | 'auto' = cameraOverrideRef.current) => {
      const clamped = Math.max(0, Math.min(totalPreviewDurationSec, nextT));
      timeRef.current = clamped;
      setTimeSec(clamped);

      const kitchenTime = Math.min(baseDurationSec, clamped);
      if (compiledStageRef.current && compiledTimelineRef.current) {
        compiledStageRef.current.renderFrame(
          kitchenTime,
          compiledTimelineRef.current,
          moroccanChannelPreset,
          moroccanLockedOverride,
          sceneOverridesRef.current,
          false,
          false,
          DEFAULT_POINT_CLOUD_CONFIG,
          'final',
          undefined,
          moroccanControlsRef.current,
          null,
          null
        );
        return;
      }

      const st = handleRef.current?.setTime(kitchenTime, camOverride) ?? null;
      if (st) {
        setFrameState(st);
      }
    },
    [totalPreviewDurationSec, baseDurationSec, moroccanChannelPreset, moroccanLockedOverride]
  );

  // Clamp playhead back inside baseDurationSec if Auto-Append Outro is toggled OFF while previewing the outro tail
  useEffect(() => {
    if (!moroccanControls.autoAppendMidaOutro && timeRef.current > baseDurationSec) {
      applyTime(baseDurationSec);
    }
  }, [moroccanControls.autoAppendMidaOutro, baseDurationSec, applyTime]);

  // Re-render compiled StoryStage3D whenever timeline, sceneOverrides, or moroccanControls change
  useEffect(() => {
    const stage = compiledStageRef.current;
    if (!stage || !activeCompiledTimeline) return;
    const kitchenTime = Math.min(baseDurationSec, timeRef.current);
    stage.renderFrame(
      kitchenTime,
      activeCompiledTimeline,
      moroccanChannelPreset,
      moroccanLockedOverride,
      sceneOverrides,
      false,
      false,
      DEFAULT_POINT_CLOUD_CONFIG,
      'final',
      undefined,
      moroccanControls,
      null,
      null
    );
    setCompiledRenderRev((r) => r + 1);
  }, [
    activeCompiledTimeline,
    baseDurationSec,
    sceneOverrides,
    moroccanControls,
    moroccanChannelPreset,
    moroccanLockedOverride,
  ]);

  // Sync existing Stage Lighting, Weather/Particles, and VFX overrides into the live 45s demo 3D stage
  useEffect(() => {
    const handle = handleRef.current;
    if (!handle) return;
    handle.setSceneOverrides(sceneOverrides);
    const st = handle.getTimelineState();
    if (st) setFrameState(st);
  }, [sceneOverrides]);

  // Sync the 7 Moroccan-specific toggles & sliders into the live 45s demo 3D stage
  useEffect(() => {
    const handle = handleRef.current;
    if (!handle) return;
    handle.setMoroccanControls(moroccanControls);
    const st = handle.getTimelineState();
    if (st) setFrameState(st);
  }, [moroccanControls]);

  // Sync app-wide Master Audio mute & volume directly into the Moroccan Foley player
  useEffect(() => {
    const player = audioPlayerRef.current;
    if (!player) return;
    player.setMuted(isMuted);
    player.setVolume(masterVolume);
  }, [isMuted, masterVolume]);

  // Sync export-identical 2D VFX + Shorts-safe recipe HUD (or 4s MIDA express Outro) with timeline playhead
  useEffect(() => {
    const hudCanvas = hudCanvasRef.current;
    if (!hudCanvas) return;
    const W = 720;
    const H = 1280;
    if (hudCanvas.width !== W || hudCanvas.height !== H) {
      hudCanvas.width = W;
      hudCanvas.height = H;
    }
    const ctx = hudCanvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, W, H);

    // Tail 4.0s: Live MIDA express 4s Outro preview (100% export-identical for both demo & compiled recipes)
    if (moroccanControls.autoAppendMidaOutro && timeSec >= baseDurationSec) {
      const outroRenderer = outroRendererRef.current;
      const kitchenCanvas = isCompiledMode
        ? compiledStageRef.current?.renderer.domElement ?? null
        : handleRef.current?.renderer.domElement ?? null;
      hudCanvas.dataset.overlayKind = 'mida_outro';
      if (outroRenderer) {
        outroRenderer.compositeFrame(
          ctx,
          kitchenCanvas,
          Math.max(0, timeSec - baseDurationSec),
          {
            stepSnapEnabled: moroccanControls.stepSnapEnabled,
            stepSnapFps: moroccanControls.stepSnapFps,
            microJitterEnabled: moroccanControls.microJitterEnabled,
            microJitterMm: moroccanControls.microJitterMm,
          }
        );
      }
      return;
    }

    if (isCompiledMode && activeCompiledTimeline) {
      const beatIdx = findBeatIndexAtTime(activeCompiledTimeline, timeSec);
      const beat = activeCompiledTimeline.timeline[beatIdx];
      if (!beat) return;
      const dur = Math.max(0.001, beat.endSec - beat.startSec);
      const localTimeSec = Math.max(0, timeSec - beat.startSec);
      const localProgress = Math.max(0, Math.min(1, localTimeSec / dur));
      const resolvedVfx = resolveBeatVfx(beat, sceneOverrides);
      drawVfxOverlayOnCanvas(
        ctx,
        W,
        H,
        resolvedVfx,
        moroccanEffectiveConfig,
        localProgress,
        timeSec,
        activeCompiledTimeline.seed ?? MOROCCAN_SEED,
        moroccanChannelPreset,
        false
      );

      if (beat.recipeOverlay) {
        hudCanvas.dataset.overlayKind = beat.recipeOverlay.kind;
        const propAnchors =
          beat.recipeOverlay.kind === 'ingredient_pills'
            ? compiledStageRef.current?.getVisiblePropScreenAnchors()
            : undefined;
        drawRecipeShortsOverlayOnCanvas(
          ctx,
          { x: 0, y: 0, w: W, h: H },
          beat.recipeOverlay,
          localTimeSec,
          localProgress,
          {
            propAnchors,
            beatDurationSec: dur,
            showLeaderCallouts: moroccanControls.showLeaderCallouts,
            showHookAndTakeawayText: moroccanControls.showHookAndTakeawayText,
            showHeatTimerRing: moroccanControls.showHeatTimerRing,
            stepSnapFps: moroccanControls.stepSnapEnabled
              ? moroccanControls.stepSnapFps
              : activeCompiledTimeline.fps || MOROCCAN_RENDER_FPS,
          }
        );
      } else {
        hudCanvas.dataset.overlayKind = 'compiled_beat';
      }
      return;
    }

    const resolved = resolveDemo45sRecipeOverlay(timeSec);
    hudCanvas.dataset.overlayKind = resolved.overlay.kind;

    if (sceneOverrides.vfx.enabled) {
      drawVfxOverlayOnCanvas(
        ctx,
        W,
        H,
        sceneOverrides.vfx.config,
        moroccanEffectiveConfig,
        resolved.localProgress,
        timeSec,
        MOROCCAN_SEED,
        moroccanChannelPreset,
        false
      );
    }

    drawRecipeShortsOverlayOnCanvas(
      ctx,
      { x: 0, y: 0, w: W, h: H },
      resolved.overlay,
      resolved.localTimeSec,
      resolved.localProgress,
      {
        propAnchors: handleRef.current?.getProjectedPropAnchors(),
        beatDurationSec: resolved.beatDurationSec,
        showLeaderCallouts: moroccanControls.showLeaderCallouts,
        showHookAndTakeawayText: moroccanControls.showHookAndTakeawayText,
        showHeatTimerRing: moroccanControls.showHeatTimerRing,
        stepSnapFps: moroccanControls.stepSnapEnabled
          ? moroccanControls.stepSnapFps
          : MOROCCAN_RENDER_FPS,
      }
    );
  }, [
    timeSec,
    baseDurationSec,
    isCompiledMode,
    activeCompiledTimeline,
    compiledRenderRev,
    cameraOverride,
    moroccanControls,
    sceneOverrides,
    moroccanEffectiveConfig,
    moroccanChannelPreset,
    logoRenderRev,
  ]);

  // Synced 30 fps timeline playback loop (demo mode uses Foley Web Audio clock; compiled mode drives StoryStage3D in-place)
  useEffect(() => {
    if (!isPlaying) {
      audioPlayerRef.current?.stop();
      return;
    }

    if (isCompiledMode) {
      const compiledStage = compiledStageRef.current;
      if (!compiledStage) return;

      let cancelled = false;
      let rafId = 0;
      let lastWallMs = performance.now();

      const tickCompiled = () => {
        if (cancelled) return;
        const now = performance.now();
        const wallDt = Math.min(Math.max(0, (now - lastWallMs) / 1000), 1 / 12);
        lastWallMs = now;
        const nextT = timeRef.current + Math.max(1 / MOROCCAN_RENDER_FPS, wallDt);

        if (nextT >= totalPreviewDurationSec) {
          applyTime(totalPreviewDurationSec);
          setIsPlaying(false);
          return;
        }

        applyTime(nextT);
        compiledStage.afterDraw(() => {
          if (!cancelled) {
            rafId = requestAnimationFrame(tickCompiled);
          }
        });
      };

      rafId = requestAnimationFrame(tickCompiled);
      return () => {
        cancelled = true;
        if (rafId) cancelAnimationFrame(rafId);
      };
    }

    const handle = handleRef.current;
    const player = audioPlayerRef.current;
    if (!handle) return;

    let cancelled = false;
    let cancelPending: (() => void) | null = null;
    let lastWallMs = performance.now();

    void player?.startAt(timeRef.current).catch(() => {});

    const stepLoop = () => {
      if (cancelled) return;
      const now = performance.now();
      const audioClockT = player?.getCurrentTimeSec() ?? null;

      let nextT: number;
      if (audioClockT !== null && !handle.isSoftwareWebGL) {
        nextT = audioClockT;
      } else {
        const wallDt = Math.min((now - lastWallMs) / 1000, 1 / 12);
        nextT = timeRef.current + Math.max(1 / MOROCCAN_RENDER_FPS, wallDt);
      }
      lastWallMs = now;

      if (nextT >= totalPreviewDurationSec) {
        nextT = totalPreviewDurationSec;
        applyTime(nextT);
        player?.stop();
        setIsPlaying(false);
        return;
      }

      applyTime(nextT);
      cancelPending = handle.afterDraw(stepLoop);
    };

    cancelPending = handle.afterDraw(stepLoop);

    return () => {
      cancelled = true;
      cancelPending?.();
      player?.stop();
    };
  }, [isPlaying, isCompiledMode, applyTime, totalPreviewDurationSec]);

  const handleScrubChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      setIsPlaying(false);
      audioPlayerRef.current?.stop();
      applyTime(Number(e.target.value));
    },
    [applyTime]
  );

  const handleTogglePlay = useCallback(() => {
    setIsPlaying((prev) => {
      if (!prev && timeRef.current >= totalPreviewDurationSec - 0.05) {
        applyTime(0);
      }
      return !prev;
    });
  }, [applyTime, totalPreviewDurationSec]);

  const handleReset = useCallback(() => {
    setIsPlaying(false);
    audioPlayerRef.current?.stop();
    applyTime(0);
  }, [applyTime]);

  const handleSelectCamera = useCallback(
    (nextCam: MoroccanCameraPresetId | 'auto') => {
      cameraOverrideRef.current = nextCam;
      setCameraOverride(nextCam);
      applyTime(timeRef.current, nextCam);
    },
    [applyTime]
  );

  const handleJumpShot = useCallback(
    (jumpSec: number) => {
      setIsPlaying(false);
      audioPlayerRef.current?.stop();
      applyTime(jumpSec);
      void audioPlayerRef.current?.auditionAt(jumpSec).catch(() => {});
    },
    [applyTime]
  );

  const handleDownloadWav = useCallback(async () => {
    setExportError(null);
    try {
      const effectiveVol = isMuted ? 0 : masterVolume;
      const includeOutro = moroccanControls.autoAppendMidaOutro;
      const wavDur = includeOutro
        ? MOROCCAN_TIMELINE_DURATION_SEC + MIDA_OUTRO_DURATION_SEC
        : MOROCCAN_TIMELINE_DURATION_SEC;
      const { wavBlob } = await renderMoroccanFoleyWav(
        MOROCCAN_SEED,
        wavDur,
        effectiveVol,
        includeOutro ? MOROCCAN_TIMELINE_DURATION_SEC : undefined
      );
      triggerBlobDownload(
        wavBlob,
        `moroccan_kitchen_stopmo_${Math.round(wavDur)}s_48khz.wav`
      );
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'WAV synthesis failed');
    }
  }, [isMuted, masterVolume, moroccanControls.autoAppendMidaOutro]);

  const handleExportAudioVideo = useCallback(async () => {
    if (exportProgress) return;
    if (activeCompiledTimeline) {
      setIsPlaying(false);
      audioPlayerRef.current?.stop();
      onCompileAndExportTimeline?.(activeCompiledTimeline);
      return;
    }
    const handle = handleRef.current;
    if (!handle) return;
    setIsPlaying(false);
    audioPlayerRef.current?.stop();
    setExportError(null);

    const abortCtrl = new AbortController();
    exportAbortRef.current = abortCtrl;

    try {
      const res = await exportMoroccanKitchenAudioVideo(handle, {
        seed: MOROCCAN_SEED,
        durationSec: MOROCCAN_TIMELINE_DURATION_SEC,
        fps: MOROCCAN_RENDER_FPS,
        cameraOverride: cameraOverrideRef.current,
        moroccanControls,
        sceneOverrides,
        masterVolume,
        audioMuted: isMuted,
        signal: abortCtrl.signal,
        onProgress: (p) => setExportProgress(p),
      });
      triggerBlobDownload(
        res.mp4Blob,
        `moroccan_kitchen_stopmo_${Math.round(res.durationSec)}s_av.mp4`
      );
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        setExportError(err instanceof Error ? err.message : 'Audio + Video export failed');
      }
    } finally {
      exportAbortRef.current = null;
      setExportProgress(null);
    }
  }, [
    activeCompiledTimeline,
    onCompileAndExportTimeline,
    exportProgress,
    moroccanControls,
    sceneOverrides,
    masterVolume,
    isMuted,
  ]);

  const handleExportOutroOnly = useCallback(async () => {
    const handle = handleRef.current;
    if (!handle || exportProgress) return;
    setIsPlaying(false);
    audioPlayerRef.current?.stop();
    setExportError(null);

    const abortCtrl = new AbortController();
    exportAbortRef.current = abortCtrl;

    try {
      const res = await exportMoroccanKitchenAudioVideo(handle, {
        seed: MOROCCAN_SEED,
        fps: MOROCCAN_RENDER_FPS,
        cameraOverride: 'hero_counter',
        moroccanControls,
        sceneOverrides,
        masterVolume,
        audioMuted: isMuted,
        outroOnly: true,
        signal: abortCtrl.signal,
        onProgress: (p) => setExportProgress(p),
      });
      triggerBlobDownload(res.mp4Blob, 'mida_express_outro_4s.mp4');
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        setExportError(err instanceof Error ? err.message : 'Outro export failed');
      }
    } finally {
      exportAbortRef.current = null;
      setExportProgress(null);
    }
  }, [exportProgress, moroccanControls, sceneOverrides, masterVolume, isMuted]);

  const handleLogoFileSelected = useCallback(
    (file: File | null | undefined) => {
      if (!file) return;
      if (!/^image\/(png|jpeg|jpg|webp)$/i.test(file.type)) {
        setExportError('Please select a PNG or JPEG image for the ceramic plate logo.');
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        const result = typeof reader.result === 'string' ? reader.result : null;
        if (result) {
          setExportError(null);
          onUpdateMoroccanControls({ midaOutroLogoDataUrl: result });
        }
      };
      reader.readAsDataURL(file);
    },
    [onUpdateMoroccanControls]
  );

  const handleCancelExport = useCallback(() => {
    exportAbortRef.current?.abort();
  }, []);

  const handleOpenDemoInStage = useCallback(() => {
    setIsPlaying(false);
    audioPlayerRef.current?.stop();
    onOpenTimelineInStage?.(SCRIPT_MOROCCAN_KEFTA_TAGINE_45S);
  }, [onOpenTimelineInStage]);

  const resolveRecipeTimeline = useCallback(
    (
      persistGeneratedProps = false
    ): {
      timeline: UniversalTimeline;
      reusedSavedProps: readonly string[];
      newlySavedProps: readonly string[];
    } | null => {
      setRecipeError(null);
      const trimmed = recipeScript.trim();
      if (!trimmed) {
        setRecipeError('Enter plain-text recipe steps or a UniversalTimeline JSON.');
        return null;
      }

      if (trimmed.startsWith('{')) {
        try {
          const parsed = JSON.parse(trimmed) as UniversalTimeline;
          if (!Array.isArray(parsed.timeline) || parsed.timeline.length === 0) {
            setRecipeError('JSON must contain a non-empty "timeline" beats array.');
            return null;
          }
          return {
            timeline: {
              ...parsed,
              recommendedChannel: 'moroccan-kitchen-stopmo',
              styleId: 'moroccan-kitchen-stopmo',
            },
            reusedSavedProps: [],
            newlySavedProps: [],
          };
        } catch (err) {
          setRecipeError(err instanceof Error ? `Invalid JSON: ${err.message}` : 'Invalid JSON');
          return null;
        }
      }

      const compiled = compileRecipeToScene(trimmed, {
        title: recipeTitle.trim() || undefined,
        fps: 30,
        maxDurationSec: 45,
        persistGeneratedProps,
      });
      if (persistGeneratedProps) {
        setSavedProps(loadSavedProps());
      }
      return {
        timeline: compiled.timeline,
        reusedSavedProps: compiled.summary.reusedSavedProps,
        newlySavedProps: compiled.summary.newlySavedProps,
      };
    },
    [recipeScript, recipeTitle]
  );

  const handleCompileRecipeToStage = useCallback(() => {
    const resolved = resolveRecipeTimeline(true);
    if (!resolved) return;
    const lockedTimeline: UniversalTimeline = {
      ...resolved.timeline,
      recommendedChannel: 'moroccan-kitchen-stopmo',
      styleId: 'moroccan-kitchen-stopmo',
    };
    audioPlayerRef.current?.stop();
    timeRef.current = 0;
    setTimeSec(0);
    setLivePropPreview(null);
    setLocalCompiledTimeline(lockedTimeline);
    onCompileTimelineInPlace?.(lockedTimeline);

    const libraryFragments: string[] = [];
    if (resolved.reusedSavedProps.length > 0) {
      libraryFragments.push(`reused ${resolved.reusedSavedProps.length} saved`);
    }
    if (resolved.newlySavedProps.length > 0) {
      libraryFragments.push(`saved ${resolved.newlySavedProps.length} new prop${resolved.newlySavedProps.length > 1 ? 's' : ''}`);
    }
    const libSuffix = libraryFragments.length > 0 ? ` · ${libraryFragments.join(', ')}` : '';
    setCompileNotice(
      `Compiled "${lockedTimeline.title}" (${lockedTimeline.timeline.length} shots · ${getTimelineDurationSec(
        lockedTimeline
      ).toFixed(1)}s)${libSuffix} · Live in 9:16 Stage`
    );
    setIsPlaying(true);
  }, [resolveRecipeTimeline, onCompileTimelineInPlace]);

  const handleResetToDemo45s = useCallback(() => {
    setIsPlaying(false);
    audioPlayerRef.current?.stop();
    timeRef.current = 0;
    setTimeSec(0);
    setLocalCompiledTimeline(null);
    setCompileNotice(null);
    onClearCompiledTimeline?.();
  }, [onClearCompiledTimeline]);

  const handleCompileAndRenderMp4 = useCallback(() => {
    const resolved = resolveRecipeTimeline(true);
    if (!resolved) return;
    setIsPlaying(false);
    audioPlayerRef.current?.stop();
    onCompileAndExportTimeline?.(resolved.timeline);
  }, [resolveRecipeTimeline, onCompileAndExportTimeline]);

  const handleUpdateSceneProp = useCallback(
    (beatIndex: number, propId: string, patch: Partial<PropPlacement>) => {
      setLocalCompiledTimeline((prev) => {
        if (!prev) return prev;
        const nextTimeline: UniversalTimeline = {
          ...prev,
          timeline: prev.timeline.map((beat, idx) =>
            idx !== beatIndex
              ? beat
              : {
                  ...beat,
                  props: beat.props.map((p) => (p.id === propId ? { ...p, ...patch } : p)),
                }
          ),
        };
        onUpdateCompiledTimeline?.(nextTimeline);
        return nextTimeline;
      });
    },
    [onUpdateCompiledTimeline]
  );

  const handleSaveScenePropToLibrary = useCallback((prop: PropPlacement) => {
    const keyword = prop.ingredientLabel || prop.kind.replace(/_/g, ' ');
    const defaults = getDefaultMaterialParamsForPropKind(
      prop.kind,
      keyword,
      prop.foodState ?? 'whole'
    );
    upsertSavedProp({
      keyword,
      label: prop.ingredientLabel || prop.kind.replace(/_/g, ' '),
      geometryType: prop.kind,
      primaryColor: prop.tintHex ?? defaults.primaryColor,
      secondaryColor: defaults.secondaryColor,
      roughness: prop.materialParams?.roughness ?? defaults.roughness,
      clearcoat: prop.materialParams?.clearcoat ?? defaults.clearcoat,
      bumpScale: prop.materialParams?.bumpScale ?? defaults.bumpScale,
      bumpSeed: prop.materialParams?.bumpSeed,
      defaultScale: prop.scale ?? 1.0,
      foodState: prop.foodState ?? 'whole',
      source: 'custom',
    });
    setSavedProps(loadSavedProps());
  }, []);

  const handleDeleteSavedProp = useCallback((id: string) => {
    setLivePropPreview((prev) => (prev?.spec.id === id ? null : prev));
    setSavedProps(deleteSavedProp(id));
  }, []);

  const handleClearSavedProps = useCallback(() => {
    clearSavedProps();
    setLivePropPreview(null);
    setSavedProps([]);
  }, []);

  const handleRestoreCatalog50 = useCallback(() => {
    setSavedProps(restoreSeededCatalog50());
  }, []);

  const handlePreviewPropOnStage = useCallback(
    (spec: SavedMoroccanPropSpec, requestedState?: 'whole' | 'diced' | 'simmering') => {
      const foodState = requestedState ?? spec.foodState ?? 'whole';
      const previewTimeline = buildSinglePropPreviewTimeline(spec, foodState);
      setIsPlaying(false);
      audioPlayerRef.current?.stop();
      timeRef.current = 1.6;
      setTimeSec(1.6);
      setLivePropPreview({ spec, foodState, timeline: previewTimeline });
    },
    []
  );

  const handleClearPropPreview = useCallback(() => {
    setIsPlaying(false);
    audioPlayerRef.current?.stop();
    timeRef.current = 0;
    setTimeSec(0);
    setLivePropPreview(null);
  }, []);

  const totalSpawnedPropCount = useMemo(() => {
    if (!activeCompiledTimeline) return 0;
    return activeCompiledTimeline.timeline.reduce((sum, b) => sum + b.props.length, 0);
  }, [activeCompiledTimeline]);

  const activePresetLabel = isCompiledMode
    ? activeCompiledBeat?.beat
      ? `Beat ${activeCompiledBeat.index + 1}/${activeCompiledTimeline?.timeline.length ?? 0} · ${
          activeCompiledBeat.beat.cameraFeelPreset ?? activeCompiledBeat.beat.id
        }`
      : 'Compiled Recipe'
    : frameState
    ? MOROCCAN_CAMERA_PRESETS[frameState.activeCamera].label
    : 'Hero Counter (42°)';

  const hasSidePanelOpen =
    !dockCollapsed &&
    (showControlsDrawer ||
      showEnginesDrawer ||
      showScenePropsDrawer ||
      showSavedPropsDrawer ||
      (showTextures && textures.length > 0));

  return (
    <div className="relative flex-1 min-h-0 w-full overflow-hidden bg-[#0E1118] flex flex-col">
      {/* Top-left StylePack spec readout + active compiled recipe switcher */}
      <div className="absolute top-3.5 left-5 z-20 flex items-center gap-3 flex-wrap">
        <div className="select-none">
          <div className="text-xs font-semibold tracking-wide text-[#F3F0E8] flex items-center gap-2">
            <span>moroccan-kitchen-stopmo · Registered StylePack</span>
            {isCompiledMode && (
              <span
                data-testid="moroccan-compiled-live-badge"
                className="text-[10px] font-mono uppercase tracking-wider px-1.5 py-0.5 rounded bg-[#E89B3C]/20 text-[#F5C580] border border-[#E89B3C]/50"
              >
                Compiled Live
              </span>
            )}
          </div>
          <div className="text-[11px] text-[#9AA4B6] mt-0.5">
            {isCompiledMode && activeCompiledTimeline
              ? `Compiled Recipe: ${activeCompiledTimeline.title}`
              : 'Demo Preset: 45s Kefta & Egg Tagine'}{' '}
            ·{' '}
            {moroccanControls.stepSnapEnabled
              ? `${moroccanControls.stepSnapFps}fps Stepped`
              : 'Smooth 30fps'}{' '}
            · {activePresetLabel}
          </div>
        </div>
        {livePropPreview ? (
          <button
            type="button"
            onClick={handleClearPropPreview}
            className="px-2 py-1 rounded-md text-[10px] font-semibold border border-[#E89B3C]/65 bg-[#272017] text-[#F5C580] hover:bg-[#352A1D] transition-colors cursor-pointer"
          >
            Exit Prop Preview ({livePropPreview.spec.label})
          </button>
        ) : (
          isCompiledMode && (
            <button
              type="button"
              onClick={handleResetToDemo45s}
              className="px-2 py-1 rounded-md text-[10px] font-medium border border-[#2A3242] bg-[#141923] text-[#C8D1DF] hover:text-white hover:border-[#E89B3C]/60 transition-colors cursor-pointer"
            >
              Back to 45s Demo
            </button>
          )
        )}
      </div>

      {/* Main studio workspace: 9:16 3D stage stays unobstructed beside any open drawer */}
      <div
        className={`flex-1 min-h-0 w-full flex items-center justify-center gap-5 px-5 pt-14 ${
          dockCollapsed ? 'pb-12' : 'pb-36'
        } overflow-hidden`}
      >
        {/* Live 9:16 vertical studio frame (always visible beside Recipe-to-Video & Stop-Mo Controls) */}
        <div
          className={`relative h-full ${
            dockCollapsed ? 'max-h-[calc(100vh-116px)]' : 'max-h-[calc(100vh-224px)]'
          } aspect-[9/16] shrink-0 rounded-lg overflow-hidden border border-[#2A3140] shadow-[0_24px_64px_rgba(0,0,0,0.65)] bg-[#1A1410]`}
        >
          <div ref={canvasHostRef} className="w-full h-full" />

          {/* Export-identical 2D YouTube Shorts Safe-Zone Recipe HUD Canvas */}
          <canvas
            ref={hudCanvasRef}
            data-testid="moroccan-recipe-hud-canvas"
            className="pointer-events-none absolute inset-0 w-full h-full z-10"
          />

          {/* Export progress banner inside frame top only while actively exporting */}
          {exportProgress && (
            <div className="absolute inset-x-3 top-3 z-20 rounded-lg border border-[#E89B3C]/50 bg-[#121722]/95 px-3 py-2 shadow-xl">
              <div className="flex items-center justify-between gap-2 text-[11px] text-[#F3F0E8]">
                <span className="truncate font-medium">{exportProgress.label}</span>
                <button
                  type="button"
                  onClick={handleCancelExport}
                  className="inline-flex items-center gap-0.5 text-[#9AA4B6] hover:text-white cursor-pointer"
                  title="Cancel export"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="mt-1.5 h-1.5 w-full rounded-full bg-[#242C3C] overflow-hidden">
                <div
                  className="h-full bg-[#E89B3C] transition-all duration-150"
                  style={{ width: `${exportProgress.percent}%` }}
                />
              </div>
            </div>
          )}
        </div>

        {/* Inline error notice if export fails */}
        {exportError && (
          <div className="absolute top-4 right-5 z-20 max-w-xs rounded-lg border border-red-500/40 bg-[#1D1214] px-3 py-2 text-[11px] text-red-200 shadow-lg flex items-start gap-2">
            <span className="flex-1">{exportError}</span>
            <button
              type="button"
              onClick={() => setExportError(null)}
              className="text-red-300 hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Docked Side Panel Area — sits beside the 9:16 3D stage so canvas is never obscured */}
        {hasSidePanelOpen && (
          <div className="flex-1 min-w-[320px] max-w-[740px] h-full max-h-[calc(100vh-224px)] flex flex-col">
            {/* Collapsible Stop-Mo Controls Drawer — ONLY the Moroccan-specific features */}
            {showControlsDrawer && (
              <div
                data-testid="moroccan-stopmo-controls-drawer"
                className="w-full h-full overflow-y-auto rounded-xl border border-[#2A3242] bg-[#131822] p-3.5 shadow-2xl"
              >
                <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#222938]">
                  <div className="flex items-center gap-2">
              <Sliders className="w-3.5 h-3.5 text-[#E89B3C]" />
              <span className="text-xs font-semibold text-[#F3F0E8]">
                Moroccan Stop-Motion Controls
              </span>
              <span className="text-[10px] text-[#8C96A8]">
                (Preview + Export Synced)
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onResetMoroccanControls}
                className="text-[11px] text-[#9AA4B6] hover:text-white cursor-pointer"
              >
                Reset Defaults
              </button>
              <button
                type="button"
                onClick={() => setShowControlsDrawer(false)}
                className="text-[11px] text-[#8C96A8] hover:text-white cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>

          <div className="mt-3">
            <MoroccanStudioLightingSection
              sceneOverrides={sceneOverrides}
              onUpdateLighting={(patch) => onUpdateLightingOverride?.(patch)}
              onUpdateVfx={(patch) => onUpdateVfxOverride?.(patch)}
              onResetLighting={() => onResetStudioLighting?.()}
              defaultOpen
            />
          </div>

          <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-[11px]">
            {/* 1. Stop-Motion Step Snap (On/Off + FPS slider 8–24, default 12) */}
            <div className="rounded-lg border border-[#252D3D] bg-[#0D1119] p-2.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-[#F3F0E8]">1. Stop-Motion Step Snap</span>
                <button
                  type="button"
                  data-testid="toggle-step-snap"
                  onClick={() =>
                    onUpdateMoroccanControls({
                      stepSnapEnabled: !moroccanControls.stepSnapEnabled,
                    })
                  }
                  className={`px-2 py-0.5 rounded text-[10px] font-semibold border cursor-pointer ${
                    moroccanControls.stepSnapEnabled
                      ? 'bg-[#E89B3C] text-[#11141B] border-[#E89B3C]'
                      : 'bg-[#151B27] text-[#8C96A8] border-[#2A3242]'
                  }`}
                >
                  {moroccanControls.stepSnapEnabled ? 'ON' : 'OFF'}
                </button>
              </div>
              <label className="block space-y-1">
                <div className="flex justify-between text-[10px] text-[#9AA4B6]">
                  <span>Step Rate (8–24 fps)</span>
                  <span className="font-mono text-[#F5C580]">
                    {moroccanControls.stepSnapFps} fps
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="Stop-Motion Step Snap FPS"
                  min={8}
                  max={24}
                  step={1}
                  disabled={!moroccanControls.stepSnapEnabled}
                  value={moroccanControls.stepSnapFps}
                  onChange={(e) =>
                    onUpdateMoroccanControls({ stepSnapFps: Number(e.target.value) })
                  }
                  className="w-full h-1.5 accent-[#E89B3C] bg-[#242C3C] rounded-lg disabled:opacity-40 cursor-pointer"
                />
              </label>
            </div>

            {/* 2. Tactile Micro-Jitter (On/Off + 0.0–3.0mm slider, default 1.5mm) */}
            <div className="rounded-lg border border-[#252D3D] bg-[#0D1119] p-2.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-[#F3F0E8]">2. Tactile Micro-Jitter</span>
                <button
                  type="button"
                  data-testid="toggle-micro-jitter"
                  onClick={() =>
                    onUpdateMoroccanControls({
                      microJitterEnabled: !moroccanControls.microJitterEnabled,
                    })
                  }
                  className={`px-2 py-0.5 rounded text-[10px] font-semibold border cursor-pointer ${
                    moroccanControls.microJitterEnabled
                      ? 'bg-[#E89B3C] text-[#11141B] border-[#E89B3C]'
                      : 'bg-[#151B27] text-[#8C96A8] border-[#2A3242]'
                  }`}
                >
                  {moroccanControls.microJitterEnabled ? 'ON' : 'OFF'}
                </button>
              </div>
              <label className="block space-y-1">
                <div className="flex justify-between text-[10px] text-[#9AA4B6]">
                  <span>Handmade Amplitude (0.0–3.0 mm)</span>
                  <span className="font-mono text-[#F5C580]">
                    ±{moroccanControls.microJitterMm.toFixed(1)} mm
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="Tactile Micro-Jitter Millimeters"
                  min={0}
                  max={3}
                  step={0.1}
                  disabled={!moroccanControls.microJitterEnabled}
                  value={moroccanControls.microJitterMm}
                  onChange={(e) =>
                    onUpdateMoroccanControls({ microJitterMm: Number(e.target.value) })
                  }
                  className="w-full h-1.5 accent-[#E89B3C] bg-[#242C3C] rounded-lg disabled:opacity-40 cursor-pointer"
                />
              </label>
            </div>

            {/* 3–7: Five On/Off Toggles */}
            {(
              [
                {
                  key: 'showLeaderCallouts',
                  testId: 'toggle-leader-callouts',
                  label: '3. Kinetic Leader-Line Callouts',
                  desc: 'Mesh-locked prep ingredient callouts',
                },
                {
                  key: 'showHookAndTakeawayText',
                  testId: 'toggle-hook-takeaway',
                  label: '4. Hook Title & Takeaway Text',
                  desc: 'Opening title reveal & serving stamp',
                },
                {
                  key: 'showHeatTimerRing',
                  testId: 'toggle-heat-timer-ring',
                  label: '5. Heat & Timer Radial Ring',
                  desc: 'Stepped flame badge & countdown ring',
                },
                {
                  key: 'showBurnerRig',
                  testId: 'toggle-burner-rig',
                  label: '6. Burner Grate & Flame Rig',
                  desc: 'Cast-iron grate, heat diffuser & flames',
                },
                {
                  key: 'lidCutawayEnabled',
                  testId: 'toggle-lid-cutaway',
                  label: '7. Tagine Lid Cutaway Transparency',
                  desc: 'Translucent 0.35 opacity lid during simmer',
                },
              ] as const
            ).map((item) => {
              const active = moroccanControls[item.key];
              return (
                <div
                  key={item.key}
                  className="rounded-lg border border-[#252D3D] bg-[#0D1119] px-2.5 py-2 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-[#F3F0E8] truncate">{item.label}</div>
                    <div className="text-[10px] text-[#8C96A8] truncate">{item.desc}</div>
                  </div>
                  <button
                    type="button"
                    data-testid={item.testId}
                    onClick={() => onUpdateMoroccanControls({ [item.key]: !active })}
                    className={`px-2 py-0.5 rounded text-[10px] font-semibold border shrink-0 cursor-pointer ${
                      active
                        ? 'bg-[#E89B3C] text-[#11141B] border-[#E89B3C]'
                        : 'bg-[#151B27] text-[#8C96A8] border-[#2A3242]'
                    }`}
                  >
                    {active ? 'ON' : 'OFF'}
                  </button>
                </div>
              );
            })}

            {/* 8. MIDA express 4s Outro Module (Auto-Append Toggle + Ceramic Plate Logo Upload + Preview/Export) */}
            <div className="sm:col-span-2 rounded-lg border border-[#E89B3C]/35 bg-[#11151E] p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="min-w-0">
                  <div className="font-semibold text-[#F6F0E4] flex items-center gap-1.5">
                    <span>8. Auto-Append MIDA express Outro (4s)</span>
                    <span className="text-[9px] font-mono uppercase tracking-wider px-1.5 py-0.5 rounded bg-[#272017] text-[#F5C580] border border-[#E89B3C]/40">
                      Watermark-Free
                    </span>
                  </div>
                  <div className="text-[10px] text-[#9AA4B6] mt-0.5">
                    0–1.2s tagine lid corner wipe → 1.2–2.2s ceramic plate snap + clay_clink → 2.2–4s MIDA express reveal
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    data-testid="preview-mida-outro-btn"
                    onClick={() => {
                      if (!moroccanControls.autoAppendMidaOutro) {
                        onUpdateMoroccanControls({ autoAppendMidaOutro: true });
                      }
                      setIsPlaying(false);
                      audioPlayerRef.current?.stop();
                      applyTime(baseDurationSec + 0.01);
                      setIsPlaying(true);
                    }}
                    className="px-2 py-0.5 rounded text-[10px] font-medium border border-[#2A3242] bg-[#161C27] text-[#E6EBF3] hover:border-[#E89B3C]/60 hover:text-white cursor-pointer"
                  >
                    Preview 4s
                  </button>
                  <button
                    type="button"
                    data-testid="toggle-auto-append-outro"
                    onClick={() =>
                      onUpdateMoroccanControls({
                        autoAppendMidaOutro: !moroccanControls.autoAppendMidaOutro,
                      })
                    }
                    className={`px-2.5 py-0.5 rounded text-[10px] font-semibold border cursor-pointer ${
                      moroccanControls.autoAppendMidaOutro
                        ? 'bg-[#E89B3C] text-[#11141B] border-[#E89B3C]'
                        : 'bg-[#151B27] text-[#8C96A8] border-[#2A3242]'
                    }`}
                  >
                    {moroccanControls.autoAppendMidaOutro ? 'ON' : 'OFF'}
                  </button>
                </div>
              </div>

              {/* Ceramic Plate Logo File Input / Drag-and-Drop with Amazigh Geometric Fallback */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsLogoDragging(true);
                }}
                onDragLeave={() => setIsLogoDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsLogoDragging(false);
                  handleLogoFileSelected(e.dataTransfer.files?.[0]);
                }}
                className={`rounded-lg border border-dashed p-2.5 flex items-center justify-between gap-3 transition-colors ${
                  isLogoDragging
                    ? 'border-[#E89B3C] bg-[#241E15]'
                    : 'border-[#2D3648] bg-[#0B0F17]'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-11 h-11 rounded-full overflow-hidden border border-[#E89B3C]/45 bg-[#F6F0E4] shrink-0 shadow-inner">
                    <img
                      src={moroccanControls.midaOutroLogoDataUrl || amazighFallbackPreviewUrl}
                      alt="MIDA express ceramic plate logo"
                      className="w-full h-full object-cover block"
                    />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[11px] font-medium text-[#F3F0E8] truncate">
                      {moroccanControls.midaOutroLogoDataUrl
                        ? 'Custom Ceramic Plate Logo Loaded'
                        : 'Default: Procedural Red & Black Amazigh Plate'}
                    </div>
                    <div className="text-[10px] text-[#8C96A8] truncate">
                      Drop or upload your ceramic plate PNG/JPEG to wrap onto the 3D outro plate
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <input
                    ref={logoFileInputRef}
                    type="file"
                    aria-label="Upload MIDA express ceramic plate logo PNG or JPEG"
                    data-testid="mida-logo-file-input"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(e) => {
                      handleLogoFileSelected(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => logoFileInputRef.current?.click()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[10px] font-semibold border border-[#E89B3C]/60 bg-[#272017] hover:bg-[#352A1D] text-[#F5C580] cursor-pointer"
                  >
                    <Upload className="w-3 h-3" />
                    <span>{moroccanControls.midaOutroLogoDataUrl ? 'Replace Logo' : 'Upload Logo'}</span>
                  </button>
                  {moroccanControls.midaOutroLogoDataUrl && (
                    <button
                      type="button"
                      onClick={() => onUpdateMoroccanControls({ midaOutroLogoDataUrl: null })}
                      className="px-2 py-1 rounded-md text-[10px] font-medium border border-[#2A3242] bg-[#141A26] text-[#9AA4B6] hover:text-white cursor-pointer"
                      title="Revert to procedural Amazigh ceramic plate"
                    >
                      Reset
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleExportOutroOnly}
                    disabled={Boolean(exportProgress)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[10px] font-semibold bg-[#E89B3C] hover:bg-[#F3AA4B] disabled:opacity-50 text-[#11141B] cursor-pointer"
                  >
                    <Film className="w-3 h-3" />
                    <span>Export Outro Only (4s)</span>
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div className="mt-2.5 pt-2 border-t border-[#222938] flex items-center justify-between gap-2 text-[10px] text-[#8C96A8]">
            <span>
              Studio Lighting &amp; Bokeh Blur above stay synced with the main Stage lighting rig and MP4 export.
            </span>
            {onOpenStageTab && (
              <button
                type="button"
                onClick={onOpenStageTab}
                className="shrink-0 px-2 py-0.5 rounded border border-[#2A3242] bg-[#161C27] text-[#D9DFE9] hover:text-white cursor-pointer"
              >
                Open Stage Controls
              </button>
            )}
          </div>
        </div>
      )}

            {/* Collapsible Modular Style Engines & Recipe Runner Drawer */}
            {showEnginesDrawer && (
              <div className="w-full h-full overflow-y-auto rounded-xl border border-[#2A3242] bg-[#131822] p-3.5 shadow-2xl">
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#222938]">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setDrawerTab('recipes')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                  drawerTab === 'recipes'
                    ? 'bg-[#E89B3C] text-[#11141B]'
                    : 'bg-[#0E121A] text-[#9AA4B6] hover:text-white border border-[#252D3D]'
                }`}
              >
                <Sparkles className="w-3 h-3" />
                <span>Recipe-to-Video Compiler</span>
              </button>
              <button
                type="button"
                onClick={() => setDrawerTab('engines')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                  drawerTab === 'engines'
                    ? 'bg-[#E89B3C] text-[#11141B]'
                    : 'bg-[#0E121A] text-[#9AA4B6] hover:text-white border border-[#252D3D]'
                }`}
              >
                <Cpu className="w-3 h-3" />
                <span>4 Registered Style Engines</span>
              </button>
            </div>
            <button
              type="button"
              onClick={() => setShowEnginesDrawer(false)}
              className="text-[11px] text-[#8C96A8] hover:text-white cursor-pointer"
            >
              Close
            </button>
          </div>

          {drawerTab === 'recipes' ? (
            <div className="mt-3 flex flex-col gap-2.5">
              {/* Quick-fill example buttons + 45s Demo preset shortcut */}
              <div className="flex items-center flex-wrap justify-between gap-2">
                <div className="flex items-center flex-wrap gap-1.5">
                  <span className="text-[10px] uppercase tracking-wider text-[#8C96A8] mr-0.5">
                    Quick-Fill:
                  </span>
                  {RECIPE_QUICK_FILL_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        setRecipeTitle(preset.title);
                        setRecipeScript(preset.recipeText);
                        setRecipeError(null);
                      }}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border transition-colors cursor-pointer ${
                        recipeTitle === preset.title
                          ? 'border-[#E89B3C] bg-[#272017] text-[#F5C580]'
                          : 'border-[#2A3242] bg-[#0E121A] text-[#D9DFE9] hover:text-white hover:border-[#3E4B63]'
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={handleOpenDemoInStage}
                    className="px-2 py-1 rounded-md text-[11px] font-medium border border-[#2A3242] bg-[#0E121A] text-[#9AA4B6] hover:text-white cursor-pointer"
                  >
                    Open 45s Demo in Stage
                  </button>
                </div>
                <span className="text-[10px] text-[#8C96A8]">
                  compileRecipeToScene → StoryStage3D → Export MP4 (9:16 + Web Audio)
                </span>
              </div>

              {/* Recipe Title + Primary Compile & Preview + Direct Render MP4 */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                <input
                  type="text"
                  aria-label="Recipe title"
                  value={recipeTitle}
                  onChange={(e) => setRecipeTitle(e.target.value)}
                  placeholder="Recipe title (e.g., Kefta & Egg Tagine)..."
                  className="sm:col-span-6 rounded-md border border-[#2A3242] bg-[#0D1119] px-2.5 py-1.5 text-xs text-[#F3F0E8] focus:outline-none focus:border-[#E89B3C]"
                />
                <button
                  type="button"
                  onClick={handleCompileRecipeToStage}
                  className="sm:col-span-3 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold bg-[#E89B3C] hover:bg-[#F3AA4B] text-[#11141B] transition-colors cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Compile & Preview</span>
                </button>
                <button
                  type="button"
                  onClick={handleCompileAndRenderMp4}
                  className="sm:col-span-3 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold border border-[#E89B3C]/65 bg-[#272017] hover:bg-[#352A1D] text-[#F5C580] transition-colors cursor-pointer"
                  title="Compile recipe and run the existing Stage 9:16 MP4 + Web Audio exporter"
                >
                  <Film className="w-3.5 h-3.5" />
                  <span>Compile & Render MP4</span>
                </button>
              </div>

              {/* Clean plain-text recipe box */}
              <textarea
                rows={5}
                aria-label="Recipe steps text box"
                value={recipeScript}
                onChange={(e) => setRecipeScript(e.target.value)}
                placeholder="Write plain-text recipe steps (one step per line: Prep -> Oil/Base -> Cook/Simmer -> Garnish/Serve) or paste UniversalTimeline JSON..."
                className="w-full rounded-md border border-[#2A3242] bg-[#0D1119] p-2.5 text-[11px] font-mono text-[#E6EBF3] leading-relaxed focus:outline-none focus:border-[#E89B3C]"
              />

              {/* Live Deterministic Compilation Summary */}
              {liveRecipePreview && (
                <div className="rounded-lg border border-[#252D3D] bg-[#0D1119] p-2.5 text-[10px] space-y-2">
                  <div className="flex items-center flex-wrap justify-between gap-2">
                    <div className="flex items-center flex-wrap gap-2 text-[#D9DFE9]">
                      <span className="font-semibold text-[#F5C580]">
                        Cookware: {liveRecipePreview.summary.cookware}
                      </span>
                      <span>·</span>
                      <span>
                        {liveRecipePreview.summary.beatCount} shots ({liveRecipePreview.summary.totalDurationSec.toFixed(1)}s / 45s cap)
                      </span>
                      <span>·</span>
                      <span className="text-[#9AA4B6]">
                        Rule overlay: &ldquo;{liveRecipePreview.summary.beginnerRule}&rdquo;
                      </span>
                    </div>
                    {liveRecipePreview.summary.reusedSavedProps.length > 0 && (
                      <div className="flex items-center flex-wrap gap-1.5 text-[#F5C580]">
                        <span className="text-[#9AA4B6]">Auto-reused from Saved Library:</span>
                        {liveRecipePreview.summary.reusedSavedProps.map((kw) => (
                          <span
                            key={kw}
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#272017] border border-[#E89B3C]/45 font-mono"
                          >
                            <BookmarkCheck className="w-2.5 h-2.5" />
                            {kw}
                          </span>
                        ))}
                      </div>
                    )}
                    {liveRecipePreview.summary.fallbackIngredients.length > 0 && (
                      <div className="flex items-center gap-1.5 text-[#C8D1DF]">
                        <span className="text-[#8C96A8]">Organic clay fallback:</span>
                        {liveRecipePreview.summary.fallbackIngredients.map((fb) => (
                          <span
                            key={fb}
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#141A26] border border-[#2A3346] font-mono"
                          >
                            <span
                              className="w-2 h-2 rounded-full inline-block"
                              style={{ backgroundColor: resolveIngredientTintHex(fb) }}
                            />
                            {fb}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-1.5">
                    {liveRecipePreview.summary.beats.map((b) => (
                      <div
                        key={b.id}
                        className="rounded border border-[#1E2534] bg-[#121722] px-2 py-1.5 space-y-0.5"
                      >
                        <div className="flex items-center justify-between gap-1 text-[#F3F0E8] font-semibold">
                          <span>
                            {String(b.index + 1).padStart(2, '0')} · {b.stage.replace('_', ' ')}
                          </span>
                          <span className="font-mono text-[#8C96A8]">{b.durationSec.toFixed(1)}s</span>
                        </div>
                        <div className="font-mono text-[9px] text-[#F5C580] truncate">
                          {b.cameraPreset} ({b.fovDeg}°) · {b.sfxCues.join(' + ')}
                        </div>
                        <div className="text-[9px] text-[#E9DEC9] font-medium truncate">
                          {b.overlayLabel}
                        </div>
                        <div className="text-[9px] text-[#9AA4B6] truncate">
                          {b.ingredients.length > 0 ? b.ingredients.join(', ') : b.cookware}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {compileNotice && !recipeError && (
                <div
                  data-testid="moroccan-compile-notice"
                  className="text-[11px] text-[#F5C580] bg-[#241E15] border border-[#E89B3C]/45 rounded px-2.5 py-1.5 flex items-center justify-between gap-2"
                >
                  <span>{compileNotice}</span>
                  <button
                    type="button"
                    onClick={() => setCompileNotice(null)}
                    className="text-[#9AA4B6] hover:text-white cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {recipeError && (
                <div className="text-[11px] text-red-300 bg-red-950/40 border border-red-500/40 rounded px-2.5 py-1.5">
                  {recipeError}
                </div>
              )}
            </div>
          ) : (
            <div className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-3 text-[11px]">
              {/* Engine 1: Material & Texture Engine */}
              <div className="rounded-lg border border-[#252D3D] bg-[#0D1119] p-2.5">
                <div className="font-semibold text-[#F3F0E8] mb-1">
                  1. Material & Texture Engine
                </div>
                <div className="text-[10px] text-[#8C96A8] mb-2">
                  Registered in <span className="text-[#D9DFE9]">materialFactory.ts</span> · 512×512 procedural CanvasTextures + matte-vs-clearcoat PBR
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {MOROCCAN_MATERIAL_PRESETS.slice(0, 8).map((mat) => (
                    <div
                      key={mat.id}
                      className="flex items-center gap-1.5 rounded border border-[#202736] bg-[#121722] px-1.5 py-1"
                    >
                      <span
                        className="w-3 h-3 rounded-sm shrink-0 border border-white/15"
                        style={{ backgroundColor: mat.swatchHex }}
                      />
                      <div className="min-w-0">
                        <div className="text-[10px] font-medium text-[#E6EBF3] truncate">
                          {mat.label}
                        </div>
                        <div className="text-[9px] text-[#8C96A8] truncate">
                          r={mat.roughness}
                          {mat.clearcoat ? ` · cc=${mat.clearcoat}` : ` · ${mat.finish}`}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Engine 2: Cookware & Food Prop Engine */}
              <div className="rounded-lg border border-[#252D3D] bg-[#0D1119] p-2.5">
                <div className="font-semibold text-[#F3F0E8] mb-1">
                  2. Cookware & Food Prop Engine ({CULINARY_PROP_CATALOG.length} Props)
                </div>
                <div className="text-[10px] text-[#8C96A8] mb-2">
                  Registered in <span className="text-[#D9DFE9]">propBuilder.ts</span> · Spawnable by name in any script or Scene JSON
                </div>
                <div className="flex flex-wrap gap-1">
                  {CULINARY_PROP_CATALOG.map((prop) => (
                    <span
                      key={prop.kind}
                      title={prop.summary}
                      className="px-1.5 py-0.5 rounded bg-[#141A26] border border-[#252E40] text-[10px] font-mono text-[#D9DFE9]"
                    >
                      {prop.kind}
                    </span>
                  ))}
                </div>
              </div>

              {/* Engine 3: 12fps Stop-Motion Transform Engine */}
              <div className="rounded-lg border border-[#252D3D] bg-[#0D1119] p-2.5">
                <div className="font-semibold text-[#F3F0E8] mb-1">
                  3. 12fps Stop-Motion Transform Engine
                </div>
                <div className="text-[10px] text-[#8C96A8] mb-1.5">
                  Registered in <span className="text-[#D9DFE9]">stopMotionModifier.ts</span> + <span className="text-[#D9DFE9]">StoryStage3D.ts</span>
                </div>
                <div className="space-y-1 text-[10px] text-[#C8D1DF]">
                  <div>Quantizer: <span className="font-mono text-[#F5C580]">stepTime(t, {STOPMO_DEFAULT_FPS})</span></div>
                  <div>Micro-jitter (moving props only): <span className="font-mono text-[#F5C580]">±{(STOPMO_POS_JITTER_M * 1000).toFixed(1)}mm / ±{STOPMO_ROT_JITTER_RAD} rad</span> (mulberry32)</div>
                  <div>Camera rule: <span className="font-mono text-[#F5C580]">smooth continuous · vFOV ≤ {STOPMO_MAX_CAMERA_VFOV_DEG}°</span></div>
                </div>
              </div>

              {/* Engine 4: Kitchen Foley Audio Engine */}
              <div className="rounded-lg border border-[#252D3D] bg-[#0D1119] p-2.5">
                <div className="font-semibold text-[#F3F0E8] mb-1">
                  4. Kitchen Foley Audio Engine (Click to Audition)
                </div>
                <div className="text-[10px] text-[#8C96A8] mb-2">
                  Registered in <span className="text-[#D9DFE9]">audioSynth.ts</span> + <span className="text-[#D9DFE9]">videoExport3d.ts</span> (48kHz OfflineAudioContext)
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {FOLEY_CUES.map((cue) => (
                    <button
                      key={cue.id}
                      type="button"
                      onClick={() => void auditionKitchenFoleyCue(cue.id, MOROCCAN_SEED)}
                      className="text-left rounded border border-[#252E40] bg-[#141A26] hover:border-[#E89B3C]/60 hover:bg-[#221D16] px-2 py-1 transition-colors cursor-pointer"
                    >
                      <div className="text-[10px] font-mono font-semibold text-[#F5C580]">
                        {cue.label}
                      </div>
                      <div className="text-[9px] text-[#8C96A8] truncate">{cue.spec}</div>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

            {/* Optional collapsible 512x512 procedural texture sheet drawer */}
            {showTextures && textures.length > 0 && (
              <div className="w-full h-full overflow-y-auto rounded-xl border border-[#2A3242] bg-[#131822] p-3 shadow-2xl">
                <div className="flex items-center justify-between mb-2 px-1">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[#D9DFE9]">
                    Procedural 512×512 CanvasTextures (Zero External Assets)
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowTextures(false)}
                    className="text-[11px] text-[#8C96A8] hover:text-white cursor-pointer"
                  >
                    Close
                  </button>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {textures.map((item) => (
                    <div
                      key={item.id}
                      className="rounded-md border border-[#252D3D] bg-[#0D1119] overflow-hidden"
                    >
                      <img
                        src={item.dataUrl}
                        alt={item.label}
                        className="w-full aspect-square object-cover block"
                      />
                      <div className="p-1.5">
                        <div className="text-[10px] font-medium text-[#F3F0E8] truncate">
                          {item.label}
                        </div>
                        <div className="text-[9px] text-[#8C96A8] truncate">{item.spec}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {/* In-Tab Scene Props Inspector (visibility, 0.5x–1.5x scale, prep slot position) */}
            {showScenePropsDrawer && (
              <MoroccanScenePropsPanel
                compiledTimeline={activeCompiledTimeline}
                activeBeatIndex={activeCompiledBeat?.index ?? 0}
                onUpdateProp={handleUpdateSceneProp}
                onJumpToBeat={handleJumpShot}
                onSavePropToLibrary={handleSaveScenePropToLibrary}
                onQuickCompileCurrentRecipe={handleCompileRecipeToStage}
                onClose={() => setShowScenePropsDrawer(false)}
              />
            )}

            {/* Persistent 50-Prop Moroccan Library Drawer (moroccan_saved_props_v1) */}
            {showSavedPropsDrawer && (
              <MoroccanSavedPropsDrawer
                savedProps={savedProps}
                activePreviewPropId={livePropPreview?.spec.id ?? null}
                activePreviewState={livePropPreview?.foodState}
                onPreviewPropOnStage={handlePreviewPropOnStage}
                onClearStagePreview={handleClearPropPreview}
                onRestoreCatalog50={handleRestoreCatalog50}
                onDeleteProp={handleDeleteSavedProp}
                onClearAll={handleClearSavedProps}
                onClose={() => setShowSavedPropsDrawer(false)}
              />
            )}
          </div>
        )}
      </div>

      {/* Unified Collapsible Bottom Timeline & Control Dock */}
      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center w-[min(980px,96vw)]">
        <button
          type="button"
          onClick={() => setDockCollapsed((c) => !c)}
          className="mb-1 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-t-md text-[10px] font-medium text-[#9AA4B6] hover:text-white bg-[#151B26] border border-[#273042] cursor-pointer"
        >
          {dockCollapsed ? (
            <>
              <ChevronUp className="w-3 h-3" />
              <span>Show Timeline & Controls</span>
            </>
          ) : (
            <>
              <ChevronDown className="w-3 h-3" />
              <span>Hide Controls</span>
            </>
          )}
        </button>

        {!dockCollapsed && (
          <div className="w-full flex flex-col gap-2 px-3.5 py-2.5 rounded-xl border border-[#2A3242] bg-[#141923] shadow-xl">
            {/* Row 1: Play/Pause + Reset + Audio Mute + 0s–45s Scrubber + Live 12 fps Step Readout */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleTogglePlay}
                disabled={Boolean(exportProgress)}
                className="inline-flex items-center justify-center w-8 h-8 rounded-md bg-[#E89B3C] hover:bg-[#F3AA4B] disabled:opacity-50 text-[#11141B] transition-colors shrink-0 cursor-pointer"
                title={isPlaying ? 'Pause 30fps + Foley playback' : 'Play 45s demo preset with Foley SFX'}
              >
                {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
              </button>

              <button
                type="button"
                onClick={handleReset}
                disabled={Boolean(exportProgress)}
                className="inline-flex items-center justify-center w-7 h-7 rounded-md border border-[#2A3242] bg-[#0E121A] text-[#9AA4B6] hover:text-white disabled:opacity-50 transition-colors shrink-0 cursor-pointer"
                title="Reset to 0.00s"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={onToggleMute}
                aria-label={isMuted ? 'Unmute Foley SFX' : 'Mute Foley SFX'}
                className={`inline-flex items-center justify-center w-7 h-7 rounded-md border transition-colors shrink-0 cursor-pointer ${
                  isMuted
                    ? 'border-[#2A3242] bg-[#0E121A] text-[#6B7485] hover:text-white'
                    : 'border-[#E89B3C]/50 bg-[#272017] text-[#F5C580]'
                }`}
                title={
                  isMuted
                    ? 'Unmute Audio (shared with Stage Master Audio)'
                    : `Mute Audio (Volume ${Math.round(masterVolume * 100)}%, adjusted in Stage)`
                }
              >
                {isMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
              </button>

              <div className="flex-1 flex flex-col gap-1 min-w-0">
                <input
                  type="range"
                  aria-label="Moroccan kitchen timeline scrubber"
                  min={0}
                  max={totalPreviewDurationSec}
                  step={1 / MOROCCAN_RENDER_FPS}
                  value={timeSec}
                  onChange={handleScrubChange}
                  disabled={Boolean(exportProgress)}
                  className="w-full h-1.5 accent-[#E89B3C] bg-[#242C3C] rounded-lg cursor-pointer"
                />
                {isCompiledMode && activeCompiledTimeline ? (
                  <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
                    {activeCompiledTimeline.timeline.map((beat, idx) => {
                      const isActive =
                        timeSec < baseDurationSec && activeCompiledBeat?.index === idx;
                      const overlayHint =
                        beat.recipeOverlay?.kind === 'hook_title'
                          ? beat.recipeOverlay.title
                          : beat.recipeOverlay?.kind === 'heat_timer'
                          ? beat.recipeOverlay.label
                          : beat.recipeOverlay?.kind === 'takeaway_rule'
                          ? beat.recipeOverlay.text
                          : beat.recipeOverlay?.kind === 'ingredient_pills'
                          ? beat.recipeOverlay.pills[0]?.label || 'Prep'
                          : beat.caption[0] || beat.id;
                      const beatLabel = `${String(idx + 1).padStart(2, '0')} · ${overlayHint.slice(
                        0,
                        14
                      )}`;
                      const captionText = beat.caption.join(' ');
                      return (
                        <button
                          key={beat.id}
                          type="button"
                          onClick={() => handleJumpShot(beat.startSec + 0.05)}
                          disabled={Boolean(exportProgress)}
                          title={`${beat.startSec.toFixed(1)}s–${beat.endSec.toFixed(1)}s: ${captionText}`}
                          className={`px-1.5 py-0.5 rounded text-[10px] font-medium truncate shrink-0 transition-colors cursor-pointer ${
                            isActive
                              ? 'bg-[#E89B3C]/20 text-[#F5C580] border border-[#E89B3C]/50'
                              : 'bg-[#0E121A] text-[#8C96A8] border border-transparent hover:text-white hover:border-[#2A3242]'
                          }`}
                        >
                          {beatLabel}
                        </button>
                      );
                    })}
                    {moroccanControls.autoAppendMidaOutro && (
                      <button
                        type="button"
                        data-testid="jump-mida-outro-shot"
                        onClick={() => handleJumpShot(baseDurationSec + 2.8)}
                        disabled={Boolean(exportProgress)}
                        title="4s MIDA express Outro (corner lid wipe → ceramic plate snap → brand typography)"
                        className={`px-1.5 py-0.5 rounded text-[10px] font-semibold truncate shrink-0 transition-colors cursor-pointer ${
                          timeSec >= baseDurationSec
                            ? 'bg-[#E89B3C]/25 text-[#F5C580] border border-[#E89B3C]/60'
                            : 'bg-[#0E121A] text-[#C8B89A] border border-transparent hover:text-white hover:border-[#E89B3C]/40'
                        }`}
                      >
                        MIDA Outro
                      </button>
                    )}
                  </div>
                ) : (
                  <div
                    className={`grid gap-1 ${
                      moroccanControls.autoAppendMidaOutro ? 'grid-cols-6' : 'grid-cols-5'
                    }`}
                  >
                    {MOROCCAN_TIMELINE_SHOTS.map((shot) => {
                      const isActive =
                        timeSec < baseDurationSec && frameState?.shotId === shot.id;
                      return (
                        <button
                          key={shot.id}
                          type="button"
                          onClick={() => handleJumpShot(shot.jumpSec)}
                          disabled={Boolean(exportProgress)}
                          title={shot.description}
                          className={`px-1.5 py-0.5 rounded text-[10px] font-medium truncate transition-colors cursor-pointer ${
                            isActive
                              ? 'bg-[#E89B3C]/20 text-[#F5C580] border border-[#E89B3C]/50'
                              : 'bg-[#0E121A] text-[#8C96A8] border border-transparent hover:text-white hover:border-[#2A3242]'
                          }`}
                        >
                          {shot.shortLabel}
                        </button>
                      );
                    })}
                    {moroccanControls.autoAppendMidaOutro && (
                      <button
                        type="button"
                        data-testid="jump-mida-outro-shot"
                        onClick={() => handleJumpShot(baseDurationSec + 2.8)}
                        disabled={Boolean(exportProgress)}
                        title="45s–49s: MIDA express 4s Outro (corner lid wipe → ceramic plate snap → brand typography)"
                        className={`px-1.5 py-0.5 rounded text-[10px] font-semibold truncate transition-colors cursor-pointer ${
                          timeSec >= baseDurationSec
                            ? 'bg-[#E89B3C]/25 text-[#F5C580] border border-[#E89B3C]/60'
                            : 'bg-[#0E121A] text-[#C8B89A] border border-transparent hover:text-white hover:border-[#E89B3C]/40'
                        }`}
                      >
                        MIDA Outro
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div className="shrink-0 text-right font-mono tabular-nums pl-1">
                <div className="text-xs font-semibold text-[#F3F0E8]">
                  {timeSec.toFixed(2)}s{' '}
                  <span className="text-[#788397] font-normal">
                    / {totalPreviewDurationSec.toFixed(2)}s
                  </span>
                </div>
                <div className="text-[10px] text-[#9AA4B6]">
                  {timeSec >= baseDurationSec
                    ? `outro ${(timeSec - baseDurationSec).toFixed(2)}s / 4.00s`
                    : isCompiledMode && activeCompiledTimeline
                    ? `beat ${(activeCompiledBeat?.index ?? 0) + 1}/${
                        activeCompiledTimeline.timeline.length
                      } · ${
                        moroccanControls.stepSnapEnabled
                          ? `${moroccanControls.stepSnapFps}fps`
                          : '30fps'
                      }`
                    : `step ${frameState?.stepIndex ?? 0} · ${(frameState?.stepTime ?? 0).toFixed(2)}s${
                        frameState && frameState.lidOpacity < 0.99
                          ? ` · lid ${frameState.lidOpacity.toFixed(2)}`
                          : ''
                      }`}
                </div>
              </div>
            </div>

            {/* Row 2: Camera Presets + Engines/Recipes Drawer + DoF + Textures + Export */}
            <div className="flex items-center flex-wrap justify-between gap-2 pt-1 border-t border-[#222938]">
              <div className="inline-flex items-center gap-1 rounded-md border border-[#2A3242] bg-[#0E121A] p-0.5">
                <span className="inline-flex items-center gap-1 px-1.5 text-[10px] text-[#8C96A8]">
                  <Camera className="w-3 h-3" />
                </span>
                {CAMERA_PRESET_LIST.map((preset) => {
                  const active = cameraOverride === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => handleSelectCamera(preset.id)}
                      className={`px-2 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#E89B3C] text-[#11141B]'
                          : 'text-[#9AA4B6] hover:text-white'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  data-testid="open-stopmo-controls-btn"
                  onClick={() => {
                    setShowTextures(false);
                    setShowEnginesDrawer(false);
                    setShowScenePropsDrawer(false);
                    setShowSavedPropsDrawer(false);
                    setShowControlsDrawer((s) => !s);
                  }}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold border transition-colors cursor-pointer ${
                    showControlsDrawer
                      ? 'border-[#E89B3C] bg-[#E89B3C] text-[#11141B]'
                      : JSON.stringify(moroccanControls) !==
                          JSON.stringify(DEFAULT_MOROCCAN_STYLE_CONTROLS)
                      ? 'border-[#E89B3C]/75 bg-[#272017] text-[#F5C580]'
                      : 'border-[#2A3242] bg-[#1A2130] text-[#D9DFE9] hover:bg-[#232C3E]'
                  }`}
                >
                  <Sliders className="w-3 h-3" />
                  <span>Lighting &amp; Stop-Mo</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShowTextures(false);
                    setShowControlsDrawer(false);
                    setShowScenePropsDrawer(false);
                    setShowSavedPropsDrawer(false);
                    setDrawerTab('recipes');
                    setShowEnginesDrawer((s) => !s);
                  }}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold border transition-colors cursor-pointer ${
                    showEnginesDrawer
                      ? 'border-[#E89B3C] bg-[#E89B3C] text-[#11141B]'
                      : 'border-[#E89B3C]/60 bg-[#272017] text-[#F5C580] hover:bg-[#33291C]'
                  }`}
                >
                  <Sparkles className="w-3 h-3" />
                  <span>Recipe-to-Video</span>
                </button>

                <button
                  type="button"
                  data-testid="open-scene-props-btn"
                  onClick={() => {
                    setShowTextures(false);
                    setShowControlsDrawer(false);
                    setShowEnginesDrawer(false);
                    setShowSavedPropsDrawer(false);
                    setShowScenePropsDrawer((s) => !s);
                  }}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium border transition-colors cursor-pointer ${
                    showScenePropsDrawer
                      ? 'border-[#E89B3C] bg-[#E89B3C] text-[#11141B] font-semibold'
                      : 'border-[#2A3242] bg-[#1A2130] text-[#D9DFE9] hover:bg-[#232C3E]'
                  }`}
                  title="Inspect and adjust spawned recipe props (visibility, scale, prep slot)"
                >
                  <Box className="w-3 h-3" />
                  <span>Scene Props</span>
                  {totalSpawnedPropCount > 0 && (
                    <span
                      className={`text-[10px] font-mono px-1 rounded ${
                        showScenePropsDrawer
                          ? 'bg-[#11141B]/20 text-[#11141B]'
                          : 'bg-[#0E121A] text-[#F5C580]'
                      }`}
                    >
                      {totalSpawnedPropCount}
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  data-testid="open-saved-props-btn"
                  onClick={() => {
                    setShowTextures(false);
                    setShowControlsDrawer(false);
                    setShowEnginesDrawer(false);
                    setShowScenePropsDrawer(false);
                    setSavedProps(loadSavedProps());
                    setShowSavedPropsDrawer((s) => !s);
                  }}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium border transition-colors cursor-pointer ${
                    showSavedPropsDrawer
                      ? 'border-[#E89B3C] bg-[#E89B3C] text-[#11141B] font-semibold'
                      : savedProps.length > 0
                      ? 'border-[#E89B3C]/60 bg-[#272017] text-[#F5C580] hover:bg-[#33291C]'
                      : 'border-[#2A3242] bg-[#1A2130] text-[#D9DFE9] hover:bg-[#232C3E]'
                  }`}
                  title="Browse & click any of the 50 seeded Moroccan props to preview live on the cedar board or cast-iron burner"
                >
                  <BookmarkCheck className="w-3 h-3" />
                  <span>{savedProps.length} Props Loaded</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShowEnginesDrawer(false);
                    setShowControlsDrawer(false);
                    setShowScenePropsDrawer(false);
                    setShowSavedPropsDrawer(false);
                    setShowTextures((s) => !s);
                  }}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium border transition-colors cursor-pointer ${
                    showTextures
                      ? 'border-[#E89B3C]/60 bg-[#272017] text-[#F5C580]'
                      : 'border-[#2A3242] bg-[#1A2130] text-[#D9DFE9] hover:bg-[#232C3E]'
                  }`}
                >
                  <Layers className="w-3 h-3" />
                  <span>Textures</span>
                </button>

                <button
                  type="button"
                  onClick={handleDownloadWav}
                  disabled={Boolean(exportProgress)}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium border border-[#2A3242] bg-[#1A2130] text-[#D9DFE9] hover:bg-[#232C3E] disabled:opacity-50 transition-colors cursor-pointer"
                  title="Download deterministic 45s 48kHz Foley WAV"
                >
                  <Download className="w-3 h-3" />
                  <span>WAV</span>
                </button>

                <button
                  type="button"
                  data-testid="export-outro-only-btn"
                  onClick={handleExportOutroOnly}
                  disabled={Boolean(exportProgress)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold border border-[#E89B3C]/60 bg-[#272017] hover:bg-[#352A1D] disabled:opacity-50 text-[#F5C580] transition-colors cursor-pointer"
                  title="Export standalone 4-second 9:16 MIDA express Outro MP4 with clay_clink SFX (watermark-free)"
                >
                  <Film className="w-3 h-3" />
                  <span>Export Outro Only (4s)</span>
                </button>

                <button
                  type="button"
                  onClick={handleExportAudioVideo}
                  disabled={Boolean(exportProgress)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-[#E89B3C] hover:bg-[#F3AA4B] disabled:opacity-50 text-[#11141B] transition-colors cursor-pointer"
                  title={
                    isCompiledMode
                      ? 'Export the compiled recipe timeline to 9:16 MP4 + Web Audio'
                      : moroccanControls.autoAppendMidaOutro
                      ? 'Render 45s kitchen + 4s MIDA express Outro (49s) with 48kHz WAV via FFmpeg'
                      : 'Render 45s 30fps frames + 48kHz WAV and mux via FFmpeg'
                  }
                >
                  <Film className="w-3 h-3" />
                  <span>
                    {exportProgress
                      ? `${exportProgress.percent}%`
                      : isCompiledMode
                      ? 'Export Compiled MP4'
                      : moroccanControls.autoAppendMidaOutro
                      ? 'Export 49s A/V'
                      : 'Export 45s A/V'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
