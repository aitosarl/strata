import React from 'react';
import { Flame, Moon, RotateCcw, Sparkles, X } from 'lucide-react';
import type { FlowLayerAsset, FlowScenePack } from '../api/flowPackClient';
import {
  SAHARA_MOOD_LIST,
  type SaharaMoodId,
  type SaharaNocturneConfig,
} from '../styles/sahara-nocturne/moodPresets';

interface SaharaNocturnePanelProps {
  config: SaharaNocturneConfig;
  isSaharaActive: boolean;
  activeFlowPack?: FlowScenePack | null;
  onUpdatePackLayer?: (
    packId: string,
    layerId: string,
    patch: { scale?: number; offsetX?: number; offsetY?: number }
  ) => void;
  onChangeConfig: (patch: Partial<SaharaNocturneConfig>) => void;
  onSelectMood: (moodId: SaharaMoodId) => void;
  onResetMood: () => void;
  onActivateSaharaStyle: () => void;
  onClose: () => void;
}

const SliderField: React.FC<{
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  suffix?: string;
  decimals?: number;
  onChange: (next: number) => void;
}> = ({ label, value, min, max, step, suffix = '', decimals = 2, onChange }) => (
  <label className="block space-y-1">
    <div className="flex items-center justify-between text-[11px]">
      <span className="text-[#A8B4C6]">{label}</span>
      <span className="font-mono-data text-[#E7EDF6]">
        {value.toFixed(decimals)}
        {suffix}
      </span>
    </div>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(parseFloat(e.target.value))}
      className="w-full accent-[#4EE2FF] cursor-pointer"
    />
  </label>
);

export const SaharaNocturnePanel: React.FC<SaharaNocturnePanelProps> = ({
  config,
  isSaharaActive,
  activeFlowPack = null,
  onUpdatePackLayer,
  onChangeConfig,
  onSelectMood,
  onResetMood,
  onActivateSaharaStyle,
  onClose,
}) => {
  const adjustableLayers: FlowLayerAsset[] = activeFlowPack
    ? activeFlowPack.layers.filter(
        (l) => l.role === 'hero_cutout' || l.role === 'foreground' || l.role === 'midground'
      )
    : [];
  const primaryLayer: FlowLayerAsset | null =
    adjustableLayers.find((l) => l.role === 'hero_cutout') ??
    adjustableLayers.find((l) => l.role === 'foreground') ??
    adjustableLayers[0] ??
    null;

  return (
    <div className="space-y-3 text-xs">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#222B3A]">
        <div className="flex items-center gap-2">
          <Moon className="w-3.5 h-3.5 text-[#4EE2FF]" />
          <span className="font-semibold uppercase tracking-wider text-[#E9EEF7]">
            Sahara Nocturne — Nànnuflày Duotone Lab
          </span>
          <span className="text-[10px] font-mono-data px-1.5 py-0.5 rounded bg-[#141D2E] border border-[#273852] text-[#4EE2FF]">
            {config.motionCadence} · {config.cameraDriftMode}
          </span>
        </div>
        <div className="flex items-center gap-2">
          {!isSaharaActive && (
            <button
              type="button"
              onClick={onActivateSaharaStyle}
              className="px-2.5 py-1 rounded border border-[#4EE2FF] bg-[#102638] text-[#D8F8FF] text-[11px] font-semibold hover:bg-[#17364F] cursor-pointer"
            >
              Switch to Sahara Nocturne
            </button>
          )}
          <button
            type="button"
            onClick={onResetMood}
            className="flex items-center gap-1 px-2 py-1 rounded border border-[#2A3344] bg-[#161C27] text-[#9AA5B8] hover:text-[#F3F0E8] text-[11px] cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            Reset Mood
          </button>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded border border-[#2A3344] bg-[#161C27] text-[#9AA5B8] hover:text-[#F3F0E8] cursor-pointer"
            aria-label="Close Sahara Nocturne panel"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* 4 Switchable Duotone Moods */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-[#8C99AE]">
            Duotone Moods (1:1 Preview & MP4 Export)
          </span>
          <span className="text-[10px] text-[#7D8A9F]">
            bg z=-14 · mid z=-5 · hero z=0 · fg z=+1.5 (true perspective parallax)
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {SAHARA_MOOD_LIST.map((mood) => {
            const active = config.moodId === mood.id;
            return (
              <button
                key={mood.id}
                type="button"
                onClick={() => onSelectMood(mood.id)}
                className={`text-left p-2 rounded border transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#172234] border-[#4EE2FF] text-[#F4F7FB]'
                    : 'bg-[#121722] border-[#252E3E] text-[#A8B4C6] hover:border-[#3D4E69]'
                }`}
              >
                <div className="flex items-center gap-1 mb-1.5">
                  {mood.swatches.map((hex) => (
                    <span
                      key={hex}
                      className="h-2.5 flex-1 rounded-xs border border-black/30"
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </div>
                <div className="font-semibold text-[11px] leading-tight">{mood.name}</div>
                <div className="text-[10px] text-[#7F8CA2] truncate mt-0.5">{mood.id}</div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Hero / Foreground Size & Position Controls (live + persisted to manifest.json) */}
      {activeFlowPack && primaryLayer && onUpdatePackLayer && (
        <div className="p-2.5 rounded bg-[#121722] border border-[#232D3F] space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-[#9AA8BE]">
              Hero / Foreground Transform — {activeFlowPack.name} ({primaryLayer.role})
            </span>
            <button
              type="button"
              onClick={() =>
                onUpdatePackLayer(activeFlowPack.packId, primaryLayer.id, {
                  scale: 1.0,
                  offsetX: 0,
                  offsetY: 0,
                })
              }
              className="text-[10px] text-[#8C99AE] hover:text-[#4EE2FF] cursor-pointer"
            >
              Reset Transform
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <SliderField
              label="Hero Size (Scale)"
              value={Number.isFinite(primaryLayer.scale) ? (primaryLayer.scale as number) : 1.0}
              min={0.2}
              max={2.5}
              step={0.02}
              suffix="x"
              onChange={(v) =>
                onUpdatePackLayer(activeFlowPack.packId, primaryLayer.id, { scale: v })
              }
            />
            <SliderField
              label="Offset X"
              value={Number.isFinite(primaryLayer.offsetX) ? (primaryLayer.offsetX as number) : 0}
              min={-1}
              max={1}
              step={0.02}
              onChange={(v) =>
                onUpdatePackLayer(activeFlowPack.packId, primaryLayer.id, { offsetX: v })
              }
            />
            <SliderField
              label="Offset Y"
              value={Number.isFinite(primaryLayer.offsetY) ? (primaryLayer.offsetY as number) : 0}
              min={-1}
              max={1}
              step={0.02}
              onChange={(v) =>
                onUpdatePackLayer(activeFlowPack.packId, primaryLayer.id, { offsetY: v })
              }
            />
          </div>
        </div>
      )}

      {/* 3-Column Controls: Duotone & Cadence | Campfire/Moon Glow Pool | Atmosphere & Grain */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
        {/* Column 1: Duotone & 12fps Camera Drift */}
        <div className="p-2.5 rounded bg-[#121722] border border-[#232D3F] space-y-2.5">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-[#9AA8BE]">
            Duotone & Stepped Drift
          </div>

          <SliderField
            label="Duotone Strength"
            value={config.duotoneStrength}
            min={0}
            max={1}
            step={0.02}
            onChange={(v) => onChangeConfig({ duotoneStrength: v })}
          />

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => onChangeConfig({ cameraDriftMode: 'pan' })}
              className={`px-2 py-1 rounded border text-[11px] font-medium cursor-pointer ${
                config.cameraDriftMode === 'pan'
                  ? 'bg-[#192A3D] border-[#4EE2FF] text-[#E6F9FF]'
                  : 'bg-[#0F141E] border-[#252F40] text-[#8E9BB0]'
              }`}
            >
              Horizon Pan
            </button>
            <button
              type="button"
              onClick={() => onChangeConfig({ cameraDriftMode: 'push-in' })}
              className={`px-2 py-1 rounded border text-[11px] font-medium cursor-pointer ${
                config.cameraDriftMode === 'push-in'
                  ? 'bg-[#192A3D] border-[#4EE2FF] text-[#E6F9FF]'
                  : 'bg-[#0F141E] border-[#252F40] text-[#8E9BB0]'
              }`}
            >
              Gentle Push-In
            </button>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => onChangeConfig({ motionCadence: '12fps' })}
              className={`px-2 py-1 rounded border text-[11px] font-medium cursor-pointer ${
                config.motionCadence === '12fps'
                  ? 'bg-[#192A3D] border-[#4EE2FF] text-[#E6F9FF]'
                  : 'bg-[#0F141E] border-[#252F40] text-[#8E9BB0]'
              }`}
            >
              12fps Stepped
            </button>
            <button
              type="button"
              onClick={() => onChangeConfig({ motionCadence: '24fps' })}
              className={`px-2 py-1 rounded border text-[11px] font-medium cursor-pointer ${
                config.motionCadence === '24fps'
                  ? 'bg-[#192A3D] border-[#4EE2FF] text-[#E6F9FF]'
                  : 'bg-[#0F141E] border-[#252F40] text-[#8E9BB0]'
              }`}
            >
              24fps Smooth
            </button>
          </div>

          <SliderField
            label="Drift Speed"
            value={config.cameraDriftSpeed}
            min={0}
            max={0.4}
            step={0.01}
            onChange={(v) => onChangeConfig({ cameraDriftSpeed: v })}
          />
          <SliderField
            label="Parallax Depth"
            value={config.parallaxStrength}
            min={0}
            max={2.0}
            step={0.05}
            onChange={(v) => onChangeConfig({ parallaxStrength: v })}
          />
        </div>

        {/* Column 2: Campfire / Moon Glow Pool */}
        <div className="p-2.5 rounded bg-[#121722] border border-[#232D3F] space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#9AA8BE]">
              <Flame className="w-3 h-3 text-[#4EE2FF]" />
              Campfire / Moon Glow Pool
            </span>
            <label className="flex items-center gap-1.5 text-[11px] text-[#D7E0EE] cursor-pointer">
              <input
                type="checkbox"
                checked={config.glowPoolEnabled}
                onChange={(e) => onChangeConfig({ glowPoolEnabled: e.target.checked })}
                className="accent-[#4EE2FF]"
              />
              On
            </label>
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-[#A8B4C6]">Glow Color</span>
            <div className="flex items-center gap-1.5">
              <input
                type="color"
                value={config.glowPoolColor}
                onChange={(e) => onChangeConfig({ glowPoolColor: e.target.value })}
                className="w-6 h-5 rounded border border-[#2D384C] bg-transparent cursor-pointer"
              />
              <span className="font-mono-data text-[10px] text-[#C8D3E3]">
                {config.glowPoolColor.toUpperCase()}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <SliderField
              label="Pos X"
              value={config.glowPoolX}
              min={-1}
              max={1}
              step={0.02}
              onChange={(v) => onChangeConfig({ glowPoolX: v })}
            />
            <SliderField
              label="Pos Y"
              value={config.glowPoolY}
              min={-1}
              max={1}
              step={0.02}
              onChange={(v) => onChangeConfig({ glowPoolY: v })}
            />
          </div>

          <SliderField
            label="Glow Intensity"
            value={config.glowPoolIntensity}
            min={0}
            max={1.5}
            step={0.04}
            onChange={(v) => onChangeConfig({ glowPoolIntensity: v })}
          />
          <SliderField
            label="Glow Radius"
            value={config.glowPoolRadius}
            min={0.25}
            max={2.0}
            step={0.05}
            onChange={(v) => onChangeConfig({ glowPoolRadius: v })}
          />
          <SliderField
            label="Cutout Bounce Tint"
            value={config.cutoutTintStrength}
            min={0}
            max={1}
            step={0.02}
            onChange={(v) => onChangeConfig({ cutoutTintStrength: v })}
          />
        </div>

        {/* Column 3: Stars, Contact Shadow & 35mm Grain */}
        <div className="p-2.5 rounded bg-[#121722] border border-[#232D3F] space-y-2.5">
          <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#9AA8BE]">
            <Sparkles className="w-3 h-3 text-[#4EE2FF]" />
            Stars, Grounding & 35mm Grain
          </div>

          <SliderField
            label="Starfield Shimmer"
            value={config.starShimmerIntensity}
            min={0}
            max={1}
            step={0.02}
            onChange={(v) => onChangeConfig({ starShimmerIntensity: v })}
          />
          <SliderField
            label="Desert Dust Motes"
            value={config.dustMotesOpacity}
            min={0}
            max={1}
            step={0.02}
            onChange={(v) => onChangeConfig({ dustMotesOpacity: v })}
          />
          <SliderField
            label="Contact Shadow"
            value={config.contactShadowOpacity}
            min={0}
            max={1}
            step={0.02}
            onChange={(v) => onChangeConfig({ contactShadowOpacity: v })}
          />
          <SliderField
            label="Shadow Offset Y"
            value={config.contactShadowY}
            min={-0.5}
            max={0.5}
            step={0.02}
            onChange={(v) => onChangeConfig({ contactShadowY: v })}
          />
          <SliderField
            label="35mm Film Grain"
            value={config.filmGrain}
            min={0}
            max={0.4}
            step={0.01}
            onChange={(v) => onChangeConfig({ filmGrain: v })}
          />
          <SliderField
            label="Vignette"
            value={config.vignette}
            min={0}
            max={1}
            step={0.02}
            onChange={(v) => onChangeConfig({ vignette: v })}
          />
        </div>
      </div>
    </div>
  );
};
