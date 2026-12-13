import React from 'react';
import { CloudRain, RotateCcw, Sparkles, Sun } from 'lucide-react';
import type {
  AtmosphereMood,
  BeatBurstEffect,
  BeatLightingConfig,
  BeatVfxConfig,
  BeatWeatherConfig,
  ChannelPreset,
  SceneInspectorOverrides,
  UniversalBeat,
  WeatherParticleType,
} from '../types/story3d';
import {
  resolveBeatLighting,
  resolveBeatVfx,
  resolveBeatWeather,
} from '../scene3d/sceneConfigResolvers';

export type InspectorSubTab = 'lighting' | 'weather' | 'vfx';

interface SceneInspectorPanelsProps {
  activeSubTab: InspectorSubTab;
  activeBeat: UniversalBeat;
  activeChannel: ChannelPreset;
  sceneOverrides: SceneInspectorOverrides;
  onChangeBeatLighting: (patch: Partial<BeatLightingConfig>) => void;
  onChangeBeatWeather: (patch: Partial<BeatWeatherConfig>) => void;
  onChangeBeatVfx: (patch: Partial<BeatVfxConfig>) => void;
  onResetBeatSection: (section: InspectorSubTab) => void;
  onToggleSectionOverride: (section: InspectorSubTab, enabled: boolean) => void;
  onUpdateSectionOverride: (
    section: InspectorSubTab,
    patch: Partial<BeatLightingConfig> | Partial<BeatWeatherConfig> | Partial<BeatVfxConfig>
  ) => void;
  onCommitOverrideToBeat: (section: InspectorSubTab) => void;
}

const PARTICLE_TYPES: Array<{ value: WeatherParticleType; label: string }> = [
  { value: 'none', label: 'None' },
  { value: 'rain', label: 'Rain' },
  { value: 'snow', label: 'Snow' },
  { value: 'dust', label: 'Dust' },
];

const ATMOSPHERE_MOODS: Array<{ value: AtmosphereMood; label: string }> = [
  { value: 'clear', label: 'Clear' },
  { value: 'mist', label: 'Cool Mist' },
  { value: 'noir_storm', label: 'Noir Storm' },
  { value: 'golden_haze', label: 'Golden Haze' },
  { value: 'amber_dust', label: 'Amber Dust' },
];

const BEAT_BURSTS: Array<{ value: BeatBurstEffect; label: string }> = [
  { value: 'none', label: 'None' },
  { value: 'impact_flash', label: 'Impact Flash' },
  { value: 'speed_lines', label: 'Speed Lines' },
  { value: 'radial_pulse', label: 'Radial Pulse' },
  { value: 'chromatic_hit', label: 'Chromatic Hit' },
];

export const SceneInspectorPanels: React.FC<SceneInspectorPanelsProps> = ({
  activeSubTab,
  activeBeat,
  activeChannel,
  sceneOverrides,
  onChangeBeatLighting,
  onChangeBeatWeather,
  onChangeBeatVfx,
  onResetBeatSection,
  onToggleSectionOverride,
  onUpdateSectionOverride,
  onCommitOverrideToBeat,
}) => {
  const lighting = resolveBeatLighting(activeChannel, activeBeat, sceneOverrides);
  const weather = resolveBeatWeather(activeChannel, activeBeat, sceneOverrides);
  const vfx = resolveBeatVfx(activeBeat, sceneOverrides);

  const isLightingOverride = sceneOverrides.lighting.enabled;
  const isWeatherOverride = sceneOverrides.weather.enabled;
  const isVfxOverride = sceneOverrides.vfx.enabled;

  const setLighting = (patch: Partial<BeatLightingConfig>) => {
    if (isLightingOverride) {
      onUpdateSectionOverride('lighting', patch);
    } else {
      onChangeBeatLighting(patch);
    }
  };

  const setWeather = (patch: Partial<BeatWeatherConfig>) => {
    if (isWeatherOverride) {
      onUpdateSectionOverride('weather', patch);
    } else {
      onChangeBeatWeather(patch);
    }
  };

  const setVfx = (patch: Partial<BeatVfxConfig>) => {
    if (isVfxOverride) {
      onUpdateSectionOverride('vfx', patch);
    } else {
      onChangeBeatVfx(patch);
    }
  };

  const renderHeader = (
    section: InspectorSubTab,
    title: string,
    icon: React.ReactNode,
    overrideOn: boolean,
    hasBeatCustom: boolean
  ) => (
    <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#202735]">
      <div className="flex items-center gap-2 text-xs">
        <span className="text-[#E89B3C]">{icon}</span>
        <span className="font-semibold text-[#F3F0E8]">{title}</span>
        <span className="text-[#7F8B9F]">
          · {overrideOn ? 'Live Preview Override (All Beats)' : `Editing ${activeBeat.title}`}
          {!overrideOn && hasBeatCustom ? ' · Saved on beat' : ''}
        </span>
      </div>

      <div className="flex items-center gap-2 text-xs">
        <button
          type="button"
          onClick={() => onToggleSectionOverride(section, !overrideOn)}
          className={`px-2.5 py-1 rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
            overrideOn
              ? 'bg-[#E89B3C] text-[#10141D] border-[#E89B3C] font-semibold'
              : 'bg-[#161C27] text-[#C5CEDE] border-[#2A3242] hover:border-[#46536C]'
          }`}
        >
          {overrideOn ? 'Preview Override: ON' : 'Preview Override: OFF'}
        </button>

        {overrideOn && (
          <button
            type="button"
            onClick={() => onCommitOverrideToBeat(section)}
            className="px-2.5 py-1 rounded-md bg-[#1D283A] hover:bg-[#28364E] border border-[#3B4B66] text-[#F3F0E8] whitespace-nowrap cursor-pointer"
          >
            Save to Beat
          </button>
        )}

        <button
          type="button"
          onClick={() => onResetBeatSection(section)}
          title={`Reset ${title} to channel baseline`}
          className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#161C27] hover:bg-[#222B3B] border border-[#2A3242] text-[#9AA5B8] hover:text-[#F3F0E8] whitespace-nowrap cursor-pointer"
        >
          <RotateCcw className="w-3 h-3" />
          <span>Reset</span>
        </button>
      </div>
    </div>
  );

  // =========================================================================
  // 1. LIGHTING TAB
  // =========================================================================
  if (activeSubTab === 'lighting') {
    return (
      <div className="space-y-3 text-xs">
        {renderHeader(
          'lighting',
          'Lighting Rig',
          <Sun className="w-3.5 h-3.5" />,
          isLightingOverride,
          Boolean(activeBeat.lighting && Object.keys(activeBeat.lighting).length > 0)
        )}

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          {/* Key Light Color & Intensity */}
          <div className="bg-[#141A25] border border-[#232A37] rounded-md p-2.5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[#8C96A8]">Key Light</span>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="color"
                  value={lighting.keyColor}
                  onChange={(e) => setLighting({ keyColor: e.target.value })}
                  className="w-5 h-5 rounded border border-[#343E52] bg-transparent cursor-pointer"
                />
                <span className="font-mono-data text-[11px] text-[#C5CEDE]">
                  {lighting.keyColor.toUpperCase()}
                </span>
              </label>
            </div>
            <label className="block space-y-1">
              <div className="flex justify-between text-[#8C96A8]">
                <span>Key Intensity</span>
                <span className="font-mono-data text-[#F3F0E8]">
                  {lighting.keyIntensity.toFixed(2)}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={4}
                step={0.05}
                value={lighting.keyIntensity}
                onChange={(e) => setLighting({ keyIntensity: Number(e.target.value) })}
                className="studio-slider w-full"
              />
            </label>
          </div>

          {/* Key Angles (Azimuth / Elevation) */}
          <div className="bg-[#141A25] border border-[#232A37] rounded-md p-2.5 space-y-2">
            <label className="block space-y-1">
              <div className="flex justify-between text-[#8C96A8]">
                <span>Key Azimuth</span>
                <span className="font-mono-data text-[#F3F0E8]">
                  {Math.round(lighting.keyAzimuthDeg)}°
                </span>
              </div>
              <input
                type="range"
                min={-180}
                max={180}
                step={2}
                value={lighting.keyAzimuthDeg}
                onChange={(e) => setLighting({ keyAzimuthDeg: Number(e.target.value) })}
                className="studio-slider w-full"
              />
            </label>
            <label className="block space-y-1">
              <div className="flex justify-between text-[#8C96A8]">
                <span>Key Elevation</span>
                <span className="font-mono-data text-[#F3F0E8]">
                  {Math.round(lighting.keyElevationDeg)}°
                </span>
              </div>
              <input
                type="range"
                min={10}
                max={85}
                step={1}
                value={lighting.keyElevationDeg}
                onChange={(e) => setLighting({ keyElevationDeg: Number(e.target.value) })}
                className="studio-slider w-full"
              />
            </label>
          </div>

          {/* Ambient Fill & Shadow Contrast */}
          <div className="bg-[#141A25] border border-[#232A37] rounded-md p-2.5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[#8C96A8]">Fill Sky Color</span>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="color"
                  value={lighting.fillColor}
                  onChange={(e) => setLighting({ fillColor: e.target.value })}
                  className="w-5 h-5 rounded border border-[#343E52] bg-transparent cursor-pointer"
                />
                <span className="font-mono-data text-[11px] text-[#C5CEDE]">
                  {lighting.fillColor.toUpperCase()}
                </span>
              </label>
            </div>
            <label className="block space-y-0.5">
              <div className="flex justify-between text-[#8C96A8]">
                <span>Ambient Fill</span>
                <span className="font-mono-data text-[#F3F0E8]">
                  {lighting.ambientFill.toFixed(2)}
                </span>
              </div>
              <input
                type="range"
                min={0.1}
                max={2.4}
                step={0.05}
                value={lighting.ambientFill}
                onChange={(e) => setLighting({ ambientFill: Number(e.target.value) })}
                className="studio-slider w-full"
              />
            </label>
            <label className="block space-y-0.5">
              <div className="flex justify-between text-[#8C96A8]">
                <span>Shadow Contrast</span>
                <span className="font-mono-data text-[#F3F0E8]">
                  {lighting.shadowContrast.toFixed(2)}
                </span>
              </div>
              <input
                type="range"
                min={0.4}
                max={2.0}
                step={0.05}
                value={lighting.shadowContrast}
                onChange={(e) => setLighting({ shadowContrast: Number(e.target.value) })}
                className="studio-slider w-full"
              />
            </label>
          </div>

          {/* Rim Light Color, Angle & Intensity */}
          <div className="bg-[#141A25] border border-[#232A37] rounded-md p-2.5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[#8C96A8]">Rim Light</span>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="color"
                  value={lighting.rimColor}
                  onChange={(e) => setLighting({ rimColor: e.target.value })}
                  className="w-5 h-5 rounded border border-[#343E52] bg-transparent cursor-pointer"
                />
                <span className="font-mono-data text-[11px] text-[#C5CEDE]">
                  {lighting.rimColor.toUpperCase()}
                </span>
              </label>
            </div>
            <label className="block space-y-0.5">
              <div className="flex justify-between text-[#8C96A8]">
                <span>Rim Intensity</span>
                <span className="font-mono-data text-[#F3F0E8]">
                  {lighting.rimIntensity.toFixed(2)}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={3.0}
                step={0.05}
                value={lighting.rimIntensity}
                onChange={(e) => setLighting({ rimIntensity: Number(e.target.value) })}
                className="studio-slider w-full"
              />
            </label>
            <label className="block space-y-0.5">
              <div className="flex justify-between text-[#8C96A8]">
                <span>Rim Angle</span>
                <span className="font-mono-data text-[#F3F0E8]">
                  {Math.round(lighting.rimAngleDeg)}°
                </span>
              </div>
              <input
                type="range"
                min={-180}
                max={180}
                step={2}
                value={lighting.rimAngleDeg}
                onChange={(e) => setLighting({ rimAngleDeg: Number(e.target.value) })}
                className="studio-slider w-full"
              />
            </label>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // 2. WEATHER TAB
  // =========================================================================
  if (activeSubTab === 'weather') {
    return (
      <div className="space-y-3 text-xs">
        {renderHeader(
          'weather',
          'Weather & Atmosphere',
          <CloudRain className="w-3.5 h-3.5" />,
          isWeatherOverride,
          Boolean(activeBeat.weather && Object.keys(activeBeat.weather).length > 0)
        )}

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          {/* Particle Type & Intensity */}
          <div className="bg-[#141A25] border border-[#232A37] rounded-md p-2.5 space-y-2">
            <div className="text-[#8C96A8]">3D Particle Type</div>
            <div className="grid grid-cols-2 gap-1.5">
              {PARTICLE_TYPES.map((pt) => (
                <button
                  key={pt.value}
                  type="button"
                  onClick={() =>
                    setWeather({
                      particleType: pt.value,
                      particleIntensity:
                        pt.value !== 'none' && weather.particleIntensity < 0.15
                          ? 0.55
                          : weather.particleIntensity,
                    })
                  }
                  className={`px-2 py-1 rounded border text-[11px] cursor-pointer ${
                    weather.particleType === pt.value
                      ? 'bg-[#E89B3C] text-[#10141D] border-[#E89B3C] font-semibold'
                      : 'bg-[#0E131B] text-[#C5CEDE] border-[#28303F]'
                  }`}
                >
                  {pt.label}
                </button>
              ))}
            </div>
            <label className="block space-y-0.5">
              <div className="flex justify-between text-[#8C96A8]">
                <span>Density</span>
                <span className="font-mono-data text-[#F3F0E8]">
                  {Math.round(weather.particleIntensity * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.02}
                value={weather.particleIntensity}
                onChange={(e) => setWeather({ particleIntensity: Number(e.target.value) })}
                className="studio-slider w-full"
              />
            </label>
          </div>

          {/* Fog Color & Density */}
          <div className="bg-[#141A25] border border-[#232A37] rounded-md p-2.5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[#8C96A8]">Fog / Sky Color</span>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="color"
                  value={weather.fogColor}
                  onChange={(e) => setWeather({ fogColor: e.target.value })}
                  className="w-5 h-5 rounded border border-[#343E52] bg-transparent cursor-pointer"
                />
                <span className="font-mono-data text-[11px] text-[#C5CEDE]">
                  {weather.fogColor.toUpperCase()}
                </span>
              </label>
            </div>
            <label className="block space-y-1">
              <div className="flex justify-between text-[#8C96A8]">
                <span>Fog Density</span>
                <span className="font-mono-data text-[#F3F0E8]">
                  {weather.fogDensity.toFixed(3)}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={0.07}
                step={0.002}
                value={weather.fogDensity}
                onChange={(e) => setWeather({ fogDensity: Number(e.target.value) })}
                className="studio-slider w-full"
              />
            </label>
          </div>

          {/* Wind Speed & Angle */}
          <div className="bg-[#141A25] border border-[#232A37] rounded-md p-2.5 space-y-2">
            <label className="block space-y-1">
              <div className="flex justify-between text-[#8C96A8]">
                <span>Wind Speed</span>
                <span className="font-mono-data text-[#F3F0E8]">
                  {weather.windSpeed.toFixed(2)}x
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={2.5}
                step={0.05}
                value={weather.windSpeed}
                onChange={(e) => setWeather({ windSpeed: Number(e.target.value) })}
                className="studio-slider w-full"
              />
            </label>
            <label className="block space-y-1">
              <div className="flex justify-between text-[#8C96A8]">
                <span>Wind Angle</span>
                <span className="font-mono-data text-[#F3F0E8]">
                  {Math.round(weather.windAngleDeg)}°
                </span>
              </div>
              <input
                type="range"
                min={-45}
                max={45}
                step={1}
                value={weather.windAngleDeg}
                onChange={(e) => setWeather({ windAngleDeg: Number(e.target.value) })}
                className="studio-slider w-full"
              />
            </label>
          </div>

          {/* Atmospheric Mood */}
          <div className="bg-[#141A25] border border-[#232A37] rounded-md p-2.5 space-y-1.5">
            <div className="text-[#8C96A8]">Atmospheric Mood</div>
            <div className="grid grid-cols-2 gap-1.5">
              {ATMOSPHERE_MOODS.map((m) => (
                <button
                  key={m.value}
                  type="button"
                  onClick={() => setWeather({ atmosphereMood: m.value })}
                  className={`px-2 py-1 rounded border text-[11px] truncate cursor-pointer ${
                    weather.atmosphereMood === m.value
                      ? 'bg-[#E89B3C] text-[#10141D] border-[#E89B3C] font-semibold'
                      : 'bg-[#0E131B] text-[#C5CEDE] border-[#28303F]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // 3. VFX TAB
  // =========================================================================
  return (
    <div className="space-y-3 text-xs">
      {renderHeader(
        'vfx',
        'VFX & Post-Process',
        <Sparkles className="w-3.5 h-3.5" />,
        isVfxOverride,
        Boolean(activeBeat.vfx && Object.keys(activeBeat.vfx).length > 0)
      )}

      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
        {/* Camera Shake & Whip-Pan Motion Blur */}
        <div className="bg-[#141A25] border border-[#232A37] rounded-md p-2.5 space-y-2">
          <label className="block space-y-1">
            <div className="flex justify-between text-[#8C96A8]">
              <span>Camera Shake</span>
              <span className="font-mono-data text-[#F3F0E8]">
                {vfx.shakeIntensity.toFixed(2)}
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={1.5}
              step={0.05}
              value={vfx.shakeIntensity}
              onChange={(e) => setVfx({ shakeIntensity: Number(e.target.value) })}
              className="studio-slider w-full"
            />
          </label>
          <label className="block space-y-1">
            <div className="flex justify-between text-[#8C96A8]">
              <span>Whip-Pan / Motion Blur</span>
              <span className="font-mono-data text-[#F3F0E8]">
                {Math.round(vfx.whipPanBlur * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={vfx.whipPanBlur}
              onChange={(e) => setVfx({ whipPanBlur: Number(e.target.value) })}
              className="studio-slider w-full"
            />
          </label>
        </div>

        {/* Grain / Halftone / Vignette Post-Process Toggles */}
        <div className="bg-[#141A25] border border-[#232A37] rounded-md p-2.5 space-y-2">
          <div className="text-[#8C96A8]">Post-Process Passes</div>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setVfx({ filmGrain: !vfx.filmGrain })}
              className={`px-2 py-1 rounded border text-[11px] cursor-pointer ${
                vfx.filmGrain
                  ? 'bg-[#E89B3C] text-[#10141D] border-[#E89B3C] font-semibold'
                  : 'bg-[#0E131B] text-[#C5CEDE] border-[#28303F]'
              }`}
            >
              Film Grain
            </button>
            <button
              type="button"
              onClick={() => setVfx({ halftonePrint: !vfx.halftonePrint })}
              className={`px-2 py-1 rounded border text-[11px] cursor-pointer ${
                vfx.halftonePrint
                  ? 'bg-[#E89B3C] text-[#10141D] border-[#E89B3C] font-semibold'
                  : 'bg-[#0E131B] text-[#C5CEDE] border-[#28303F]'
              }`}
            >
              Halftone Print
            </button>
            <button
              type="button"
              onClick={() => setVfx({ vignette: !vfx.vignette })}
              className={`px-2 py-1 rounded border text-[11px] cursor-pointer ${
                vfx.vignette
                  ? 'bg-[#E89B3C] text-[#10141D] border-[#E89B3C] font-semibold'
                  : 'bg-[#0E131B] text-[#C5CEDE] border-[#28303F]'
              }`}
            >
              Vignette
            </button>
          </div>
          <label className="block space-y-0.5 pt-1">
            <div className="flex justify-between text-[#8C96A8]">
              <span>Background Blur (DoF)</span>
              <span className="font-mono-data text-[#F3F0E8]">
                {Math.round((vfx.dofBlur ?? 0.65) * 100)}%
              </span>
            </div>
            <input
              type="range"
              aria-label="Background Blur (DoF)"
              min={0}
              max={1}
              step={0.05}
              value={vfx.dofBlur ?? 0.65}
              onChange={(e) => setVfx({ dofBlur: Number(e.target.value) })}
              className="studio-slider w-full"
            />
          </label>
          {vfx.filmGrain && (
            <label className="block space-y-0.5">
              <div className="flex justify-between text-[#8C96A8]">
                <span>Grain Amount</span>
                <span className="font-mono-data text-[#F3F0E8]">
                  {Math.round(vfx.grainAmount * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.05}
                max={1}
                step={0.05}
                value={vfx.grainAmount}
                onChange={(e) => setVfx({ grainAmount: Number(e.target.value) })}
                className="studio-slider w-full"
              />
            </label>
          )}
        </div>

        {/* Beat Burst Effects */}
        <div className="sm:col-span-2 bg-[#141A25] border border-[#232A37] rounded-md p-2.5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[#8C96A8]">Beat-Onset Burst Effect</span>
            <span className="font-mono-data text-[11px] text-[#8C96A8]">
              Fires at cut entry (0–34%)
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {BEAT_BURSTS.map((bb) => (
              <button
                key={bb.value}
                type="button"
                onClick={() => setVfx({ beatBurst: bb.value })}
                className={`px-2.5 py-1 rounded border text-[11px] cursor-pointer ${
                  vfx.beatBurst === bb.value
                    ? 'bg-[#E89B3C] text-[#10141D] border-[#E89B3C] font-semibold'
                    : 'bg-[#0E131B] text-[#C5CEDE] border-[#28303F]'
                }`}
              >
                {bb.label}
              </button>
            ))}
          </div>
          {vfx.beatBurst !== 'none' && (
            <label className="block space-y-0.5">
              <div className="flex justify-between text-[#8C96A8]">
                <span>Burst Intensity</span>
                <span className="font-mono-data text-[#F3F0E8]">
                  {Math.round(vfx.burstIntensity * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.1}
                max={1}
                step={0.05}
                value={vfx.burstIntensity}
                onChange={(e) => setVfx({ burstIntensity: Number(e.target.value) })}
                className="studio-slider w-full"
              />
            </label>
          )}
        </div>
      </div>
    </div>
  );
};
