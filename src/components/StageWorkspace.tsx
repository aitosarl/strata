import React, { useEffect, useRef } from 'react';
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  AspectRatioMode,
  BeatSpec,
  CameraMoveType,
  CaptionStyleMode,
  CharacterArchetype,
  CharacterExpression,
  CharacterPose,
  CharacterProp,
  EnvironmentKey,
  HeadAngle,
  LightingPresetKey,
  PaletteAndStyleConfig,
  RenderOptions,
  RenderPassMode,
  TimelineManifest,
  TransitionType,
} from '../types/engine';
import {
  findActiveBeatIndex,
  getDimensionsForAspect,
  getTotalDurationSec,
  renderFrameAtTime,
} from '../engine/renderPipeline';

interface StageWorkspaceProps {
  manifest: TimelineManifest;
  styleConfig: PaletteAndStyleConfig;
  renderOptions: RenderOptions;
  currentTime: number;
  isPlaying: boolean;
  isMuted: boolean;
  onTogglePlay: () => void;
  onSeek: (timeSec: number) => void;
  onStepFrame: (deltaFrames: number) => void;
  onToggleMute: () => void;
  onChangeAspect: (aspect: AspectRatioMode) => void;
  onUpdateRenderOptions: (patch: Partial<RenderOptions>) => void;
  onUpdateStyle: (updater: (prev: PaletteAndStyleConfig) => PaletteAndStyleConfig) => void;
  onUpdateBeat: (beatIndex: number, updater: (beat: BeatSpec) => BeatSpec) => void;
  onLoadPreset: (preset: 'tram' | 'antwerp') => void;
  onSnapshotPng: (canvas: HTMLCanvasElement) => void;
}

const PASS_MODES: Array<{ id: RenderPassMode; label: string }> = [
  { id: 'final', label: 'Final' },
  { id: 'ink_only', label: 'Ink' },
  { id: 'cel_flat', label: 'Cel' },
  { id: 'hatching', label: 'Hatch' },
  { id: 'depth_planes', label: 'Depth' },
];

const ASPECT_MODES: AspectRatioMode[] = ['9:16', '16:9', '1:1'];

const ENVIRONMENTS: Array<{ id: EnvironmentKey; label: string }> = [
  { id: 'canal_bridge', label: 'Canal Bridge' },
  { id: 'rain_alley', label: 'Rain Alley' },
  { id: 'metro_overpass', label: 'Metro Overpass' },
  { id: 'rooftop_chase', label: 'Zinc Rooftops' },
  { id: 'cafe_noir', label: 'Bistro Noir' },
];

const LIGHTING_PRESETS: Array<{ id: LightingPresetKey; label: string }> = [
  { id: 'amber_sunset', label: 'Amber Sunset' },
  { id: 'navy_night', label: 'Deep Navy Night' },
  { id: 'sodium_rain', label: 'Sodium Rain' },
  { id: 'overcast_slate', label: 'Overcast Slate' },
];

const CAMERA_MOVES: Array<{ id: CameraMoveType; label: string }> = [
  { id: 'ease_pan', label: 'Ease Pan' },
  { id: 'dolly_push', label: 'Dolly Push' },
  { id: 'crash_zoom', label: 'Crash Zoom' },
  { id: 'dutch_rise', label: 'Dutch Rise' },
  { id: 'parallax_orbit', label: 'Parallax Orbit' },
];

const TRANSITIONS: Array<{ id: TransitionType; label: string }> = [
  { id: 'none', label: 'Hard Cut' },
  { id: 'whip_pan_right', label: 'Whip Pan Right' },
  { id: 'whip_pan_left', label: 'Whip Pan Left' },
  { id: 'match_cut_iris', label: 'Match Cut Iris' },
  { id: 'ink_wipe', label: 'Dry-Brush Ink Wipe' },
  { id: 'cross_dissolve', label: 'Cross Dissolve' },
];

const POSES: CharacterPose[] = [
  'waiting',
  'walking',
  'running',
  'coat_turn',
  'pointing',
  'looking_up',
];

const EXPRESSIONS: CharacterExpression[] = ['stoic', 'suspicious', 'alarmed', 'grim'];
const HEAD_ANGLES: HeadAngle[] = ['three_quarter', 'profile', 'front'];
const PROPS: CharacterProp[] = ['cigarette', 'briefcase', 'lantern', 'umbrella', 'none'];
const ARCHETYPES: CharacterArchetype[] = ['inspector', 'courier', 'informant'];

function formatTimecode(sec: number, fps: number): string {
  const safe = Math.max(0, sec);
  const mins = Math.floor(safe / 60);
  const remSec = Math.floor(safe % 60);
  const frame = Math.floor((safe % 1) * fps);
  return `${String(mins).padStart(2, '0')}:${String(remSec).padStart(2, '0')}:${String(frame).padStart(2, '0')}`;
}

export const StageWorkspace: React.FC<StageWorkspaceProps> = ({
  manifest,
  styleConfig,
  renderOptions,
  currentTime,
  isPlaying,
  isMuted,
  onTogglePlay,
  onSeek,
  onStepFrame,
  onToggleMute,
  onChangeAspect,
  onUpdateRenderOptions,
  onUpdateStyle,
  onUpdateBeat,
  onLoadPreset,
  onSnapshotPng,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const totalDuration = getTotalDurationSec(manifest);
  const activeBeatIndex = findActiveBeatIndex(manifest, currentTime);
  const activeBeat = activeBeatIndex >= 0 ? manifest.beats[activeBeatIndex] : null;
  const dims = getDimensionsForAspect(manifest.aspectRatio, false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (canvas.width !== dims.width || canvas.height !== dims.height) {
      canvas.width = dims.width;
      canvas.height = dims.height;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    renderFrameAtTime(ctx, dims.width, dims.height, currentTime, manifest, styleConfig, renderOptions);
  }, [currentTime, manifest, styleConfig, renderOptions, dims.width, dims.height]);

  const activeChar = activeBeat?.characters[0] ?? null;

  return (
    <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[268px_minmax(0,1fr)_320px] bg-[#111317]">
      {/* LEFT PANEL: Story Beats & Ink Engine Passes */}
      <aside className="border-r border-[#252A34] bg-[#15181F] flex flex-col min-h-0 overflow-y-auto">
        <div className="p-4 border-b border-[#252A34]">
          <div className="flex items-center justify-between mb-2">
            <h2 className="text-xs font-semibold text-[#C8CDD6]">Story Short</h2>
            <div className="flex items-center gap-1 p-0.5 bg-[#1D212B] rounded-md">
              <button
                type="button"
                onClick={() => onLoadPreset('tram')}
                className={`px-2 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  manifest.title.includes('Tram')
                    ? 'bg-[#2C3240] text-[#F1EFEA]'
                    : 'text-[#8C93A0] hover:text-[#D5D8DF]'
                }`}
              >
                Gare du Nord
              </button>
              <button
                type="button"
                onClick={() => onLoadPreset('antwerp')}
                className={`px-2 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  manifest.title.includes('Antwerp')
                    ? 'bg-[#2C3240] text-[#F1EFEA]'
                    : 'text-[#8C93A0] hover:text-[#D5D8DF]'
                }`}
              >
                Antwerp Docks
              </button>
            </div>
          </div>
          <p className="text-sm font-semibold text-[#F1EFEA] truncate">{manifest.title}</p>
          <p className="text-xs text-[#8C93A0] mt-0.5 font-mono-data">
            {manifest.beats.length} beats · {totalDuration.toFixed(1)}s · {manifest.fps} fps
          </p>
        </div>

        {/* Beat Sheet Selector */}
        <div className="p-4 border-b border-[#252A34]">
          <h3 className="text-xs font-semibold text-[#8C93A0] mb-2.5">Scene Beats</h3>
          <div className="space-y-1.5">
            {manifest.beats.map((beat, idx) => {
              const isCurrent = idx === activeBeatIndex;
              return (
                <button
                  key={beat.id}
                  type="button"
                  onClick={() => onSeek(beat.startSec + 0.02)}
                  className={`w-full text-left px-3 py-2.5 rounded-md border transition-colors cursor-pointer ${
                    isCurrent
                      ? 'bg-[#212632] border-[#D95D2B] text-[#F1EFEA]'
                      : 'bg-transparent border-[#252A34] text-[#A4AAB5] hover:bg-[#1B1F28] hover:text-[#F1EFEA]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold truncate">{beat.title}</span>
                    <span className="text-[11px] font-mono-data text-[#8C93A0] shrink-0">
                      {beat.durationSec.toFixed(1)}s
                    </span>
                  </div>
                  <div className="text-[11px] text-[#7A8291] mt-1 truncate">
                    {beat.camera.move.replace('_', ' ')} · {beat.lightingPreset.replace('_', ' ')}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Global Procedural Ink & Paper Controls */}
        <div className="p-4 space-y-4">
          <h3 className="text-xs font-semibold text-[#8C93A0]">Procedural Ink & Paper</h3>

          <div>
            <div className="flex items-center justify-between text-xs mb-1.5">
              <span className="text-[#C8CDD6]">Outline Weight</span>
              <span className="font-mono-data text-[#8C93A0]">
                {styleConfig.ink.outlinePrimary.toFixed(1)} px
              </span>
            </div>
            <input
              type="range"
              min={1.4}
              max={5.5}
              step={0.1}
              value={styleConfig.ink.outlinePrimary}
              onChange={(e) => {
                const v = Number(e.target.value);
                onUpdateStyle((prev) => ({
                  ...prev,
                  ink: { ...prev.ink, outlinePrimary: v, outlineCharacter: Math.max(1.2, v * 0.86) },
                }));
              }}
              className="w-full studio-slider"
            />
          </div>

          <div>
            <div className="flex items-center justify-between text-xs mb-1.5">
              <span className="text-[#C8CDD6]">Hand-Ink Wobble</span>
              <span className="font-mono-data text-[#8C93A0]">
                {styleConfig.ink.wobbleAmplitude.toFixed(2)}
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={3.5}
              step={0.05}
              value={styleConfig.ink.wobbleAmplitude}
              onChange={(e) => {
                const v = Number(e.target.value);
                onUpdateStyle((prev) => ({
                  ...prev,
                  ink: { ...prev.ink, wobbleAmplitude: v },
                }));
              }}
              className="w-full studio-slider"
            />
          </div>

          <div>
            <div className="flex items-center justify-between text-xs mb-1.5">
              <span className="text-[#C8CDD6]">Hatching Density</span>
              <span className="font-mono-data text-[#8C93A0]">
                {Math.round(styleConfig.shading.hatchDensity * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0.2}
              max={1.8}
              step={0.05}
              value={styleConfig.shading.hatchDensity}
              onChange={(e) => {
                const v = Number(e.target.value);
                onUpdateStyle((prev) => ({
                  ...prev,
                  shading: { ...prev.shading, hatchDensity: v },
                }));
              }}
              className="w-full studio-slider"
            />
          </div>

          <div>
            <div className="flex items-center justify-between text-xs mb-1.5">
              <span className="text-[#C8CDD6]">Paper Grain</span>
              <span className="font-mono-data text-[#8C93A0]">
                {Math.round(styleConfig.shading.paperGrainOpacity * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={0.35}
              step={0.01}
              value={styleConfig.shading.paperGrainOpacity}
              onChange={(e) => {
                const v = Number(e.target.value);
                onUpdateStyle((prev) => ({
                  ...prev,
                  shading: { ...prev.shading, paperGrainOpacity: v },
                }));
              }}
              className="w-full studio-slider"
            />
          </div>

          <div className="grid grid-cols-2 gap-2 pt-1">
            <label className="flex items-center gap-2 text-xs text-[#C8CDD6] cursor-pointer">
              <input
                type="checkbox"
                checked={renderOptions.enableDof}
                onChange={(e) => onUpdateRenderOptions({ enableDof: e.target.checked })}
                className="accent-[#D95D2B]"
              />
              <span>Shallow DOF</span>
            </label>
            <label className="flex items-center gap-2 text-xs text-[#C8CDD6] cursor-pointer">
              <input
                type="checkbox"
                checked={renderOptions.enableBoil}
                onChange={(e) => onUpdateRenderOptions({ enableBoil: e.target.checked })}
                className="accent-[#D95D2B]"
              />
              <span>12fps Ink Boil</span>
            </label>
            <label className="flex items-center gap-2 text-xs text-[#C8CDD6] cursor-pointer">
              <input
                type="checkbox"
                checked={renderOptions.enableGrain}
                onChange={(e) => onUpdateRenderOptions({ enableGrain: e.target.checked })}
                className="accent-[#D95D2B]"
              />
              <span>Paper Grain</span>
            </label>
            <label className="flex items-center gap-2 text-xs text-[#C8CDD6] cursor-pointer">
              <input
                type="checkbox"
                checked={renderOptions.enableCaptions}
                onChange={(e) => onUpdateRenderOptions({ enableCaptions: e.target.checked })}
                className="accent-[#D95D2B]"
              />
              <span>Subtitles</span>
            </label>
          </div>
        </div>
      </aside>

      {/* CENTER PANEL: Live Deterministic Canvas Stage & Transport */}
      <main className="flex flex-col min-h-0 bg-[#0D0F13]">
        {/* Stage Toolbar */}
        <div className="px-4 py-2.5 border-b border-[#252A34] bg-[#14171D] flex flex-wrap items-center justify-between gap-3">
          {/* Render Pass Inspector */}
          <div className="flex items-center gap-1 p-0.5 bg-[#1D212B] rounded-md">
            {PASS_MODES.map((pm) => (
              <button
                key={pm.id}
                type="button"
                onClick={() => onUpdateRenderOptions({ passMode: pm.id })}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  renderOptions.passMode === pm.id
                    ? 'bg-[#D95D2B] text-white'
                    : 'text-[#9BA2AE] hover:text-[#F1EFEA]'
                }`}
              >
                {pm.label}
              </button>
            ))}
          </div>

          {/* Aspect Ratio & Frame Snapshot */}
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1 p-0.5 bg-[#1D212B] rounded-md">
              {ASPECT_MODES.map((ar) => (
                <button
                  key={ar}
                  type="button"
                  onClick={() => onChangeAspect(ar)}
                  className={`px-2.5 py-1 text-xs font-mono-data rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    manifest.aspectRatio === ar
                      ? 'bg-[#2E3443] text-[#F1EFEA]'
                      : 'text-[#8C93A0] hover:text-[#D5D8DF]'
                  }`}
                >
                  {ar}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => {
                if (canvasRef.current) onSnapshotPng(canvasRef.current);
              }}
              title="Download Current Frame PNG"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#C8CDD6] hover:text-white bg-[#1D212B] hover:bg-[#272D3B] rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Camera className="w-3.5 h-3.5" />
              <span>Snapshot PNG</span>
            </button>
          </div>
        </div>

        {/* Dominant Procedural Canvas Stage */}
        <div className="flex-1 min-h-0 flex items-center justify-center p-5 overflow-hidden">
          <div className="relative h-full w-full flex items-center justify-center">
            <canvas
              ref={canvasRef}
              width={dims.width}
              height={dims.height}
              className="max-h-full max-w-full rounded-sm border border-[#2D3340] shadow-2xl bg-[#0B0C0F]"
              style={{
                aspectRatio: `${dims.width} / ${dims.height}`,
              }}
            />
          </div>
        </div>

        {/* Precision Transport & Scrub Bar */}
        <div className="px-5 py-3.5 border-t border-[#252A34] bg-[#14171D]">
          {/* Beat Markers Track */}
          <div className="relative h-2.5 mb-2 flex rounded-sm overflow-hidden bg-[#1D212B] border border-[#282E3A]">
            {manifest.beats.map((b, idx) => {
              const widthPct = (b.durationSec / Math.max(0.1, totalDuration)) * 100;
              const isCurrent = idx === activeBeatIndex;
              return (
                <button
                  key={b.id}
                  type="button"
                  title={b.title}
                  onClick={() => onSeek(b.startSec + 0.01)}
                  style={{ width: `${widthPct}%` }}
                  className={`h-full border-r border-[#0D0F13] transition-colors cursor-pointer ${
                    isCurrent ? 'bg-[#D95D2B]/85' : 'bg-[#313847] hover:bg-[#434C60]'
                  }`}
                />
              );
            })}
          </div>

          <input
            type="range"
            min={0}
            max={Math.max(0.1, totalDuration)}
            step={1 / manifest.fps}
            value={currentTime}
            onChange={(e) => onSeek(Number(e.target.value))}
            aria-label="Timeline scrub bar"
            className="w-full studio-slider mb-3"
          />

          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onTogglePlay}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-[#D95D2B] hover:bg-[#C45022] rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                <span>{isPlaying ? 'Pause' : 'Play'}</span>
              </button>

              <button
                type="button"
                onClick={() => onSeek(0)}
                aria-label="Restart from frame 0"
                className="p-1.5 text-[#A4AAB5] hover:text-white bg-[#1D212B] hover:bg-[#272D3B] rounded-md transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={() => onStepFrame(-1)}
                aria-label="Step back one frame"
                className="inline-flex items-center px-2 py-1.5 text-xs font-mono-data text-[#A4AAB5] hover:text-white bg-[#1D212B] hover:bg-[#272D3B] rounded-md transition-colors cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>1f</span>
              </button>

              <button
                type="button"
                onClick={() => onStepFrame(1)}
                aria-label="Step forward one frame"
                className="inline-flex items-center px-2 py-1.5 text-xs font-mono-data text-[#A4AAB5] hover:text-white bg-[#1D212B] hover:bg-[#272D3B] rounded-md transition-colors cursor-pointer"
              >
                <span>1f</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={onToggleMute}
                aria-label={isMuted ? 'Unmute procedural audio' : 'Mute procedural audio'}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#A4AAB5] hover:text-white bg-[#1D212B] hover:bg-[#272D3B] rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                {isMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                <span>{isMuted ? 'Muted' : 'Audio'}</span>
              </button>
            </div>

            <div className="flex items-center gap-3 text-xs font-mono-data text-[#A4AAB5] whitespace-nowrap shrink-0">
              <span className="text-[#F1EFEA]">{formatTimecode(currentTime, manifest.fps)}</span>
              <span aria-hidden="true">/</span>
              <span>{formatTimecode(totalDuration, manifest.fps)}</span>
              <span aria-hidden="true">·</span>
              <span>
                F{Math.floor(currentTime * manifest.fps)} / {Math.ceil(totalDuration * manifest.fps)}
              </span>
            </div>
          </div>
        </div>
      </main>

      {/* RIGHT PANEL: Active Beat Camera, Rig & Caption Inspector */}
      <aside className="border-l border-[#252A34] bg-[#15181F] flex flex-col min-h-0 overflow-y-auto">
        {activeBeat ? (
          <div className="p-4 space-y-5">
            <div className="pb-3 border-b border-[#252A34]">
              <div className="text-xs text-[#8C93A0]">Active Beat Inspector</div>
              <h2 className="text-sm font-semibold text-[#F1EFEA] mt-0.5 truncate">
                {activeBeat.title}
              </h2>
            </div>

            {/* Scene & Lighting */}
            <div className="space-y-3">
              <h3 className="text-xs font-semibold text-[#8C93A0]">Environment & Lighting</h3>
              <div className="grid grid-cols-1 gap-2.5">
                <label className="block">
                  <span className="text-xs text-[#C8CDD6] block mb-1">Procedural Set</span>
                  <select
                    value={activeBeat.environment}
                    onChange={(e) =>
                      onUpdateBeat(activeBeatIndex, (b) => ({
                        ...b,
                        environment: e.target.value as EnvironmentKey,
                      }))
                    }
                    className="w-full px-2.5 py-1.5 text-xs bg-[#1D212B] border border-[#2C3340] rounded-md text-[#F1EFEA] focus:outline-none focus:border-[#D95D2B]"
                  >
                    {ENVIRONMENTS.map((env) => (
                      <option key={env.id} value={env.id}>
                        {env.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block">
                  <span className="text-xs text-[#C8CDD6] block mb-1">Lighting Wash</span>
                  <select
                    value={activeBeat.lightingPreset}
                    onChange={(e) =>
                      onUpdateBeat(activeBeatIndex, (b) => ({
                        ...b,
                        lightingPreset: e.target.value as LightingPresetKey,
                      }))
                    }
                    className="w-full px-2.5 py-1.5 text-xs bg-[#1D212B] border border-[#2C3340] rounded-md text-[#F1EFEA] focus:outline-none focus:border-[#D95D2B]"
                  >
                    {LIGHTING_PRESETS.map((lp) => (
                      <option key={lp.id} value={lp.id}>
                        {lp.label}
                      </option>
                    ))}
                  </select>
                </label>

                <div>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="text-[#C8CDD6]">Rain Intensity</span>
                    <span className="font-mono-data text-[#8C93A0]">
                      {Math.round(activeBeat.weather.rainIntensity * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={activeBeat.weather.rainIntensity}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      onUpdateBeat(activeBeatIndex, (b) => ({
                        ...b,
                        weather: { ...b.weather, rainIntensity: v },
                      }));
                    }}
                    className="w-full studio-slider"
                  />
                </div>
              </div>
            </div>

            {/* 2.5D Camera & Transition */}
            <div className="space-y-3 pt-3 border-t border-[#252A34]">
              <h3 className="text-xs font-semibold text-[#8C93A0]">2.5D Camera & Cut</h3>
              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <span className="text-xs text-[#C8CDD6] block mb-1">Camera Move</span>
                  <select
                    value={activeBeat.camera.move}
                    onChange={(e) =>
                      onUpdateBeat(activeBeatIndex, (b) => ({
                        ...b,
                        camera: { ...b.camera, move: e.target.value as CameraMoveType },
                      }))
                    }
                    className="w-full px-2 py-1.5 text-xs bg-[#1D212B] border border-[#2C3340] rounded-md text-[#F1EFEA]"
                  >
                    {CAMERA_MOVES.map((cm) => (
                      <option key={cm.id} value={cm.id}>
                        {cm.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block">
                  <span className="text-xs text-[#C8CDD6] block mb-1">Transition In</span>
                  <select
                    value={activeBeat.transitionIn.type}
                    onChange={(e) => {
                      const t = e.target.value as TransitionType;
                      onUpdateBeat(activeBeatIndex, (b) => ({
                        ...b,
                        transitionIn: {
                          type: t,
                          durationSec: t === 'none' ? 0 : Math.max(0.32, b.transitionIn.durationSec),
                        },
                      }));
                    }}
                    className="w-full px-2 py-1.5 text-xs bg-[#1D212B] border border-[#2C3340] rounded-md text-[#F1EFEA]"
                  >
                    {TRANSITIONS.map((tr) => (
                      <option key={tr.id} value={tr.id}>
                        {tr.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div>
                <div className="flex items-center justify-between text-xs mb-1">
                  <span className="text-[#C8CDD6]">DOF Lens Blur</span>
                  <span className="font-mono-data text-[#8C93A0]">
                    {activeBeat.camera.dofBlurPx.toFixed(1)} px
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={10}
                  step={0.2}
                  value={activeBeat.camera.dofBlurPx}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    onUpdateBeat(activeBeatIndex, (b) => ({
                      ...b,
                      camera: { ...b.camera, dofBlurPx: v },
                    }));
                  }}
                  className="w-full studio-slider"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-xs mb-1">
                  <span className="text-[#C8CDD6]">Handheld Shake</span>
                  <span className="font-mono-data text-[#8C93A0]">
                    {Math.round(activeBeat.camera.shakeIntensity * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1.4}
                  step={0.05}
                  value={activeBeat.camera.shakeIntensity}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    onUpdateBeat(activeBeatIndex, (b) => ({
                      ...b,
                      camera: { ...b.camera, shakeIntensity: v },
                    }));
                  }}
                  className="w-full studio-slider"
                />
              </div>
            </div>

            {/* Lead Character Rig Parameters */}
            {activeChar && (
              <div className="space-y-3 pt-3 border-t border-[#252A34]">
                <h3 className="text-xs font-semibold text-[#8C93A0]">Lead Character Rig</h3>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block">
                    <span className="text-xs text-[#C8CDD6] block mb-1">Archetype</span>
                    <select
                      value={activeChar.archetype}
                      onChange={(e) =>
                        onUpdateBeat(activeBeatIndex, (b) => ({
                          ...b,
                          characters: b.characters.map((c, idx) =>
                            idx === 0
                              ? { ...c, archetype: e.target.value as CharacterArchetype }
                              : c
                          ),
                        }))
                      }
                      className="w-full px-2 py-1.5 text-xs bg-[#1D212B] border border-[#2C3340] rounded-md text-[#F1EFEA]"
                    >
                      {ARCHETYPES.map((a) => (
                        <option key={a} value={a}>
                          {a.charAt(0).toUpperCase() + a.slice(1)}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="block">
                    <span className="text-xs text-[#C8CDD6] block mb-1">Pose</span>
                    <select
                      value={activeChar.pose}
                      onChange={(e) =>
                        onUpdateBeat(activeBeatIndex, (b) => ({
                          ...b,
                          characters: b.characters.map((c, idx) =>
                            idx === 0 ? { ...c, pose: e.target.value as CharacterPose } : c
                          ),
                        }))
                      }
                      className="w-full px-2 py-1.5 text-xs bg-[#1D212B] border border-[#2C3340] rounded-md text-[#F1EFEA]"
                    >
                      {POSES.map((p) => (
                        <option key={p} value={p}>
                          {p.replace('_', ' ')}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="block">
                    <span className="text-xs text-[#C8CDD6] block mb-1">Head Angle</span>
                    <select
                      value={activeChar.headAngle}
                      onChange={(e) =>
                        onUpdateBeat(activeBeatIndex, (b) => ({
                          ...b,
                          characters: b.characters.map((c, idx) =>
                            idx === 0 ? { ...c, headAngle: e.target.value as HeadAngle } : c
                          ),
                        }))
                      }
                      className="w-full px-2 py-1.5 text-xs bg-[#1D212B] border border-[#2C3340] rounded-md text-[#F1EFEA]"
                    >
                      {HEAD_ANGLES.map((ha) => (
                        <option key={ha} value={ha}>
                          {ha.replace('_', ' ')}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="block">
                    <span className="text-xs text-[#C8CDD6] block mb-1">Expression</span>
                    <select
                      value={activeChar.expression}
                      onChange={(e) =>
                        onUpdateBeat(activeBeatIndex, (b) => ({
                          ...b,
                          characters: b.characters.map((c, idx) =>
                            idx === 0
                              ? { ...c, expression: e.target.value as CharacterExpression }
                              : c
                          ),
                        }))
                      }
                      className="w-full px-2 py-1.5 text-xs bg-[#1D212B] border border-[#2C3340] rounded-md text-[#F1EFEA]"
                    >
                      {EXPRESSIONS.map((ex) => (
                        <option key={ex} value={ex}>
                          {ex}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="block col-span-2">
                    <span className="text-xs text-[#C8CDD6] block mb-1">Held Prop</span>
                    <select
                      value={activeChar.prop}
                      onChange={(e) =>
                        onUpdateBeat(activeBeatIndex, (b) => ({
                          ...b,
                          characters: b.characters.map((c, idx) =>
                            idx === 0 ? { ...c, prop: e.target.value as CharacterProp } : c
                          ),
                        }))
                      }
                      className="w-full px-2 py-1.5 text-xs bg-[#1D212B] border border-[#2C3340] rounded-md text-[#F1EFEA]"
                    >
                      {PROPS.map((pr) => (
                        <option key={pr} value={pr}>
                          {pr}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              </div>
            )}

            {/* Dynamic Captions */}
            <div className="space-y-2.5 pt-3 border-t border-[#252A34]">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-[#8C93A0]">Narration Caption</h3>
                <select
                  value={renderOptions.captionStyle}
                  onChange={(e) =>
                    onUpdateRenderOptions({ captionStyle: e.target.value as CaptionStyleMode })
                  }
                  className="px-2 py-1 text-[11px] bg-[#1D212B] border border-[#2C3340] rounded text-[#F1EFEA]"
                >
                  <option value="comic_kinetic">Kinetic Viral</option>
                  <option value="narration_box">Comic Box</option>
                  <option value="off">Hidden</option>
                </select>
              </div>
              <textarea
                rows={3}
                value={activeBeat.caption.text}
                onChange={(e) =>
                  onUpdateBeat(activeBeatIndex, (b) => ({
                    ...b,
                    caption: { ...b.caption, text: e.target.value },
                  }))
                }
                className="w-full p-2.5 text-xs leading-relaxed bg-[#1D212B] border border-[#2C3340] rounded-md text-[#F1EFEA] focus:outline-none focus:border-[#D95D2B] resize-none"
              />
            </div>
          </div>
        ) : (
          <div className="p-6 text-xs text-[#8C93A0]">No beats configured in timeline manifest.</div>
        )}
      </aside>
    </div>
  );
};
