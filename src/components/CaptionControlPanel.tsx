import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BookmarkPlus,
  Play,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import {
  BUILT_IN_CAPTION_PRESET_LIST,
  CAPTION_FONT_OPTIONS,
  type CaptionAnchor,
  type CaptionAnimation,
  type CaptionCadence,
  type CaptionCue,
  type CaptionStyleConfig,
  type CaptionStylePreset,
  type CaptionTextAlign,
  type CaptionTextTransform,
} from '../captions/captionStyle';

export interface CaptionControlPanelProps {
  style: CaptionStyleConfig;
  cues: CaptionCue[];
  userPresets: CaptionStylePreset[];
  currentTime: number;
  totalDuration: number;
  onChangeStyle: (patch: Partial<CaptionStyleConfig>) => void;
  onApplyPreset: (config: CaptionStyleConfig) => void;
  onSaveUserPreset: (name: string) => void;
  onDeleteUserPreset: (id: string) => void;
  onChangeCues: (nextCues: CaptionCue[]) => void;
  onResetCuesFromTimeline: () => void;
  onSeek: (timeSec: number) => void;
  onClose: () => void;
}

type CaptionSubTab = 'style' | 'cues';

export const CaptionControlPanel: React.FC<CaptionControlPanelProps> = ({
  style,
  cues,
  userPresets,
  currentTime,
  totalDuration,
  onChangeStyle,
  onApplyPreset,
  onSaveUserPreset,
  onDeleteUserPreset,
  onChangeCues,
  onResetCuesFromTimeline,
  onSeek,
  onClose,
}) => {
  const [subTab, setSubTab] = useState<CaptionSubTab>('style');
  const [presetNameInput, setPresetNameInput] = useState('');

  const isKnownFont = CAPTION_FONT_OPTIONS.some((f) => f.value === style.fontFamily);

  const handleAddCue = () => {
    const lastEnd = cues.length > 0 ? cues[cues.length - 1].endSec : Math.max(0, currentTime);
    const startSec = Number(Math.min(Math.max(0, totalDuration - 0.5), lastEnd).toFixed(2));
    const endSec = Number(Math.min(Math.max(startSec + 0.5, totalDuration), startSec + 2.0).toFixed(2));
    const nextCue: CaptionCue = {
      id: `cue-custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      text: 'New caption line',
      startSec,
      endSec,
    };
    onChangeCues([...cues, nextCue]);
    onSeek(startSec + 0.05);
  };

  const handleUpdateCue = (id: string, patch: Partial<CaptionCue>) => {
    onChangeCues(
      cues.map((c) => {
        if (c.id !== id) return c;
        const merged = { ...c, ...patch };
        if (merged.endSec <= merged.startSec) {
          merged.endSec = Number((merged.startSec + 0.25).toFixed(2));
        }
        return merged;
      })
    );
  };

  const handleDeleteCue = (id: string) => {
    onChangeCues(cues.filter((c) => c.id !== id));
  };

  const handleMoveCue = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= cues.length) return;
    const copy = [...cues];
    const tmp = copy[idx];
    copy[idx] = copy[target];
    copy[target] = tmp;
    onChangeCues(copy);
  };

  return (
    <div className="space-y-3 text-xs">
      {/* Header Bar: Sub-Tab Toggle + Master On/Off + Quick Presets */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-[#F3F0E8]">Captions Studio (1:1 Canvas 2D)</span>

          <div className="inline-flex rounded border border-[#2A3344] bg-[#141A25] p-0.5">
            <button
              type="button"
              onClick={() => setSubTab('style')}
              className={`px-2.5 py-0.5 rounded text-[11px] cursor-pointer ${
                subTab === 'style'
                  ? 'bg-[#E89B3C] text-[#10141D] font-semibold'
                  : 'text-[#B8C2D4] hover:text-white'
              }`}
            >
              Style Controls
            </button>
            <button
              type="button"
              onClick={() => setSubTab('cues')}
              className={`px-2.5 py-0.5 rounded text-[11px] cursor-pointer ${
                subTab === 'cues'
                  ? 'bg-[#E89B3C] text-[#10141D] font-semibold'
                  : 'text-[#B8C2D4] hover:text-white'
              }`}
            >
              Cue Editor ({cues.length})
            </button>
          </div>

          <button
            type="button"
            onClick={() => onChangeStyle({ enabled: !style.enabled })}
            className={`px-2.5 py-1 rounded border text-[11px] font-semibold cursor-pointer ${
              style.enabled
                ? 'bg-[#1D283A] text-[#F3F0E8] border-[#E89B3C]/70'
                : 'bg-[#141922] text-[#8C96A8] border-[#252C38]'
            }`}
          >
            Captions: {style.enabled ? 'ON' : 'OFF'}
          </button>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="text-xs text-[#9AA5B8] hover:text-[#F3F0E8] cursor-pointer"
        >
          Close
        </button>
      </div>

      {/* Quick Presets Row */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-2 rounded-md bg-[#141A25] border border-[#232A37]">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-[#8C96A8] mr-1">Presets:</span>
          {BUILT_IN_CAPTION_PRESET_LIST.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => onApplyPreset(preset.config)}
              className="px-2 py-1 rounded border border-[#2A3344] bg-[#0E131B] hover:border-[#E89B3C] text-[11px] text-[#E6EBF3] cursor-pointer"
            >
              {preset.name}
            </button>
          ))}
          {userPresets.map((up) => (
            <div
              key={up.id}
              className="inline-flex items-center rounded border border-[#3E4C66] bg-[#182131]"
            >
              <button
                type="button"
                onClick={() => onApplyPreset(up.config)}
                className="px-2 py-1 text-[11px] text-[#F5D08A] hover:text-white cursor-pointer"
              >
                {up.name}
              </button>
              <button
                type="button"
                onClick={() => onDeleteUserPreset(up.id)}
                title={`Delete preset ${up.name}`}
                className="pr-1.5 text-[#8C96A8] hover:text-[#F26B5B] cursor-pointer"
              >
                ×
              </button>
            </div>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          <input
            type="text"
            value={presetNameInput}
            onChange={(e) => setPresetNameInput(e.target.value)}
            placeholder="Save preset name..."
            className="w-36 px-2 py-1 rounded bg-[#0E131B] border border-[#2A3344] text-[11px] text-[#F3F0E8] placeholder:text-[#667185]"
          />
          <button
            type="button"
            onClick={() => {
              const name = presetNameInput.trim();
              if (!name) return;
              onSaveUserPreset(name);
              setPresetNameInput('');
            }}
            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#E89B3C]/15 border border-[#E89B3C]/60 text-[#F5C678] hover:bg-[#E89B3C]/25 text-[11px] cursor-pointer"
          >
            <BookmarkPlus className="w-3 h-3" />
            <span>Save</span>
          </button>
        </div>
      </div>

      {subTab === 'style' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-2.5">
          {/* 1. Typography */}
          <div className="bg-[#141A25] border border-[#232A37] rounded-md p-2.5 space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#9AA5B8]">
              Typography
            </div>
            <label className="block space-y-1">
              <span className="text-[11px] text-[#8C96A8]">Font Family</span>
              <select
                value={isKnownFont ? style.fontFamily : '__custom__'}
                onChange={(e) => {
                  if (e.target.value !== '__custom__') {
                    onChangeStyle({ fontFamily: e.target.value });
                  }
                }}
                className="w-full px-2 py-1 rounded bg-[#0E131B] border border-[#2A3344] text-[11px] text-[#F3F0E8]"
              >
                {CAPTION_FONT_OPTIONS.map((f) => (
                  <option key={f.id} value={f.value}>
                    {f.label}
                  </option>
                ))}
                {!isKnownFont && <option value="__custom__">Custom Font</option>}
              </select>
            </label>
            <input
              type="text"
              value={style.fontFamily}
              onChange={(e) => onChangeStyle({ fontFamily: e.target.value })}
              placeholder="Custom CSS font-family"
              className="w-full px-2 py-1 rounded bg-[#0E131B] border border-[#2A3344] text-[10px] font-mono text-[#C5CEDE]"
            />

            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-0.5">
                <div className="flex justify-between text-[10px] text-[#8C96A8]">
                  <span>Size</span>
                  <span className="font-mono text-[#F3F0E8]">{style.fontSize}px</span>
                </div>
                <input
                  type="range"
                  min={20}
                  max={110}
                  step={1}
                  value={style.fontSize}
                  onChange={(e) => onChangeStyle({ fontSize: Number(e.target.value) })}
                  className="w-full accent-[#E89B3C]"
                />
              </label>

              <label className="block space-y-0.5">
                <div className="flex justify-between text-[10px] text-[#8C96A8]">
                  <span>Weight</span>
                  <span className="font-mono text-[#F3F0E8]">{style.fontWeight}</span>
                </div>
                <input
                  type="range"
                  min={400}
                  max={900}
                  step={100}
                  value={style.fontWeight}
                  onChange={(e) => onChangeStyle({ fontWeight: Number(e.target.value) })}
                  className="w-full accent-[#E89B3C]"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-0.5">
                <div className="flex justify-between text-[10px] text-[#8C96A8]">
                  <span>Tracking</span>
                  <span className="font-mono text-[#F3F0E8]">{style.letterSpacing.toFixed(2)}em</span>
                </div>
                <input
                  type="range"
                  min={-0.04}
                  max={0.25}
                  step={0.01}
                  value={style.letterSpacing}
                  onChange={(e) => onChangeStyle({ letterSpacing: Number(e.target.value) })}
                  className="w-full accent-[#E89B3C]"
                />
              </label>

              <label className="block space-y-0.5">
                <div className="flex justify-between text-[10px] text-[#8C96A8]">
                  <span>Line H</span>
                  <span className="font-mono text-[#F3F0E8]">{style.lineHeight.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min={0.95}
                  max={1.8}
                  step={0.04}
                  value={style.lineHeight}
                  onChange={(e) => onChangeStyle({ lineHeight: Number(e.target.value) })}
                  className="w-full accent-[#E89B3C]"
                />
              </label>
            </div>

            <div className="grid grid-cols-3 gap-1">
              {(['none', 'uppercase', 'lowercase'] as CaptionTextTransform[]).map((tr) => (
                <button
                  key={tr}
                  type="button"
                  onClick={() => onChangeStyle({ textTransform: tr })}
                  className={`py-1 rounded border text-[10px] cursor-pointer ${
                    style.textTransform === tr
                      ? 'bg-[#E89B3C] text-[#10141D] border-[#E89B3C] font-semibold'
                      : 'bg-[#0E131B] text-[#C5CEDE] border-[#28303F]'
                  }`}
                >
                  {tr === 'none' ? 'Aa' : tr === 'uppercase' ? 'AA' : 'aa'}
                </button>
              ))}
            </div>
          </div>

          {/* 2. Colors & Readability */}
          <div className="bg-[#141A25] border border-[#232A37] rounded-md p-2.5 space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#9AA5B8]">
              Colors &amp; Readability
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <label className="flex items-center justify-between gap-1.5 px-2 py-1 rounded bg-[#0E131B] border border-[#28303F]">
                <span className="text-[10px] text-[#A4B0C4]">Text</span>
                <input
                  type="color"
                  value={style.textColor}
                  onChange={(e) => onChangeStyle({ textColor: e.target.value })}
                  className="w-5 h-5 bg-transparent border-0 cursor-pointer"
                />
              </label>
              <label className="flex items-center justify-between gap-1.5 px-2 py-1 rounded bg-[#0E131B] border border-[#28303F]">
                <span className="text-[10px] text-[#A4B0C4]">Active</span>
                <input
                  type="color"
                  value={style.activeWordColor}
                  onChange={(e) => onChangeStyle({ activeWordColor: e.target.value })}
                  className="w-5 h-5 bg-transparent border-0 cursor-pointer"
                />
              </label>
              <label className="flex items-center justify-between gap-1.5 px-2 py-1 rounded bg-[#0E131B] border border-[#28303F]">
                <span className="text-[10px] text-[#A4B0C4]">Stroke</span>
                <input
                  type="color"
                  value={style.strokeColor}
                  onChange={(e) => onChangeStyle({ strokeColor: e.target.value })}
                  className="w-5 h-5 bg-transparent border-0 cursor-pointer"
                />
              </label>
              <label className="flex items-center justify-between gap-1.5 px-2 py-1 rounded bg-[#0E131B] border border-[#28303F]">
                <span className="text-[10px] text-[#A4B0C4]">Shadow</span>
                <input
                  type="color"
                  value={style.shadowColor}
                  onChange={(e) => onChangeStyle({ shadowColor: e.target.value })}
                  className="w-5 h-5 bg-transparent border-0 cursor-pointer"
                />
              </label>
            </div>

            <label className="block space-y-0.5">
              <div className="flex justify-between text-[10px] text-[#8C96A8]">
                <span>Stroke Width</span>
                <span className="font-mono text-[#F3F0E8]">{style.strokeWidth.toFixed(1)}px</span>
              </div>
              <input
                type="range"
                min={0}
                max={14}
                step={0.5}
                value={style.strokeWidth}
                onChange={(e) => onChangeStyle({ strokeWidth: Number(e.target.value) })}
                className="w-full accent-[#E89B3C]"
              />
            </label>

            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-0.5">
                <div className="flex justify-between text-[10px] text-[#8C96A8]">
                  <span>Blur</span>
                  <span className="font-mono text-[#F3F0E8]">{style.shadowBlur}px</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={32}
                  step={1}
                  value={style.shadowBlur}
                  onChange={(e) => onChangeStyle({ shadowBlur: Number(e.target.value) })}
                  className="w-full accent-[#E89B3C]"
                />
              </label>
              <label className="block space-y-0.5">
                <div className="flex justify-between text-[10px] text-[#8C96A8]">
                  <span>Offset Y</span>
                  <span className="font-mono text-[#F3F0E8]">{style.shadowOffsetY}px</span>
                </div>
                <input
                  type="range"
                  min={-12}
                  max={18}
                  step={1}
                  value={style.shadowOffsetY}
                  onChange={(e) => onChangeStyle({ shadowOffsetY: Number(e.target.value) })}
                  className="w-full accent-[#E89B3C]"
                />
              </label>
            </div>
          </div>

          {/* 3. Backing Box / Pill */}
          <div className="bg-[#141A25] border border-[#232A37] rounded-md p-2.5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#9AA5B8]">
                Backing Box
              </span>
              <button
                type="button"
                onClick={() => onChangeStyle({ boxEnabled: !style.boxEnabled })}
                className={`px-2 py-0.5 rounded border text-[10px] font-semibold cursor-pointer ${
                  style.boxEnabled
                    ? 'bg-[#E89B3C] text-[#10141D] border-[#E89B3C]'
                    : 'bg-[#0E131B] text-[#8C96A8] border-[#28303F]'
                }`}
              >
                {style.boxEnabled ? 'ON' : 'OFF'}
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5 items-center">
              <label className="flex items-center justify-between gap-1.5 px-2 py-1 rounded bg-[#0E131B] border border-[#28303F]">
                <span className="text-[10px] text-[#A4B0C4]">Color</span>
                <input
                  type="color"
                  value={style.boxColor}
                  onChange={(e) => onChangeStyle({ boxColor: e.target.value })}
                  className="w-5 h-5 bg-transparent border-0 cursor-pointer"
                />
              </label>
              <label className="block space-y-0.5">
                <div className="flex justify-between text-[10px] text-[#8C96A8]">
                  <span>Alpha</span>
                  <span className="font-mono text-[#F3F0E8]">
                    {Math.round(style.boxOpacity * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.02}
                  value={style.boxOpacity}
                  onChange={(e) => onChangeStyle({ boxOpacity: Number(e.target.value) })}
                  className="w-full accent-[#E89B3C]"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-0.5">
                <div className="flex justify-between text-[10px] text-[#8C96A8]">
                  <span>Pad X</span>
                  <span className="font-mono text-[#F3F0E8]">{style.boxPaddingX}</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={56}
                  step={2}
                  value={style.boxPaddingX}
                  onChange={(e) => onChangeStyle({ boxPaddingX: Number(e.target.value) })}
                  className="w-full accent-[#E89B3C]"
                />
              </label>
              <label className="block space-y-0.5">
                <div className="flex justify-between text-[10px] text-[#8C96A8]">
                  <span>Pad Y</span>
                  <span className="font-mono text-[#F3F0E8]">{style.boxPaddingY}</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={40}
                  step={1}
                  value={style.boxPaddingY}
                  onChange={(e) => onChangeStyle({ boxPaddingY: Number(e.target.value) })}
                  className="w-full accent-[#E89B3C]"
                />
              </label>
            </div>

            <label className="block space-y-0.5">
              <div className="flex justify-between text-[10px] text-[#8C96A8]">
                <span>Corner Radius</span>
                <span className="font-mono text-[#F3F0E8]">{style.boxRadius}px</span>
              </div>
              <input
                type="range"
                min={0}
                max={42}
                step={1}
                value={style.boxRadius}
                onChange={(e) => onChangeStyle({ boxRadius: Number(e.target.value) })}
                className="w-full accent-[#E89B3C]"
              />
            </label>
          </div>

          {/* 4. Placement & Wrapping */}
          <div className="bg-[#141A25] border border-[#232A37] rounded-md p-2.5 space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#9AA5B8]">
              Placement &amp; Wrap
            </div>

            <div className="grid grid-cols-3 gap-1">
              {(['top', 'center', 'bottom'] as CaptionAnchor[]).map((anc) => (
                <button
                  key={anc}
                  type="button"
                  onClick={() => onChangeStyle({ anchor: anc })}
                  className={`py-1 rounded border text-[10px] capitalize cursor-pointer ${
                    style.anchor === anc
                      ? 'bg-[#E89B3C] text-[#10141D] border-[#E89B3C] font-semibold'
                      : 'bg-[#0E131B] text-[#C5CEDE] border-[#28303F]'
                  }`}
                >
                  {anc}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-3 gap-1">
              {(['left', 'center', 'right'] as CaptionTextAlign[]).map((al) => (
                <button
                  key={al}
                  type="button"
                  onClick={() => onChangeStyle({ textAlign: al })}
                  className={`py-1 rounded border text-[10px] capitalize cursor-pointer ${
                    style.textAlign === al
                      ? 'bg-[#E89B3C] text-[#10141D] border-[#E89B3C] font-semibold'
                      : 'bg-[#0E131B] text-[#C5CEDE] border-[#28303F]'
                  }`}
                >
                  {al}
                </button>
              ))}
            </div>

            <label className="block space-y-0.5">
              <div className="flex justify-between text-[10px] text-[#8C96A8]">
                <span>Offset Y</span>
                <span className="font-mono text-[#F3F0E8]">{style.offsetYPercent}%</span>
              </div>
              <input
                type="range"
                min={-45}
                max={45}
                step={1}
                value={style.offsetYPercent}
                onChange={(e) => onChangeStyle({ offsetYPercent: Number(e.target.value) })}
                className="w-full accent-[#E89B3C]"
              />
            </label>

            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-0.5">
                <div className="flex justify-between text-[10px] text-[#8C96A8]">
                  <span>Max W</span>
                  <span className="font-mono text-[#F3F0E8]">{style.maxWidthPercent}%</span>
                </div>
                <input
                  type="range"
                  min={40}
                  max={95}
                  step={1}
                  value={style.maxWidthPercent}
                  onChange={(e) => onChangeStyle({ maxWidthPercent: Number(e.target.value) })}
                  className="w-full accent-[#E89B3C]"
                />
              </label>

              <label className="block space-y-0.5">
                <div className="flex justify-between text-[10px] text-[#8C96A8]">
                  <span>Words/L</span>
                  <span className="font-mono text-[#F3F0E8]">{style.maxWordsPerLine}</span>
                </div>
                <input
                  type="range"
                  min={2}
                  max={10}
                  step={1}
                  value={style.maxWordsPerLine}
                  onChange={(e) => onChangeStyle({ maxWordsPerLine: Number(e.target.value) })}
                  className="w-full accent-[#E89B3C]"
                />
              </label>
            </div>
          </div>

          {/* 5. Animation & Cadence */}
          <div className="bg-[#141A25] border border-[#232A37] rounded-md p-2.5 space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#9AA5B8]">
              Animation &amp; Cadence
            </div>

            <label className="block space-y-1">
              <span className="text-[10px] text-[#8C96A8]">Motion Style</span>
              <select
                value={style.animation}
                onChange={(e) =>
                  onChangeStyle({ animation: e.target.value as CaptionAnimation })
                }
                className="w-full px-2 py-1.5 rounded bg-[#0E131B] border border-[#2A3344] text-[11px] text-[#F3F0E8]"
              >
                <option value="none">None (Static)</option>
                <option value="word-highlight">Word Highlight</option>
                <option value="word-pop">Word Pop</option>
                <option value="mask-reveal">Mask Reveal</option>
                <option value="slide-up">Slide Up</option>
              </select>
            </label>

            <div className="space-y-1">
              <span className="text-[10px] text-[#8C96A8]">Cadence</span>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    { id: 'smooth', label: 'Smooth' },
                    { id: '12fps-stepped', label: '12fps Stepped' },
                  ] as Array<{ id: CaptionCadence; label: string }>
                ).map((cad) => (
                  <button
                    key={cad.id}
                    type="button"
                    onClick={() => onChangeStyle({ cadence: cad.id })}
                    className={`py-1.5 rounded border text-[10px] cursor-pointer ${
                      style.cadence === cad.id
                        ? 'bg-[#E89B3C] text-[#10141D] border-[#E89B3C] font-semibold'
                        : 'bg-[#0E131B] text-[#C5CEDE] border-[#28303F]'
                    }`}
                  >
                    {cad.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="pt-1 text-[10px] text-[#7F8B9F] leading-snug">
              Rendered via shared Canvas 2D engine for 1:1 live preview and MP4 export parity.
            </div>
          </div>
        </div>
      ) : (
        /* Cue Editor View */
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] text-[#8C96A8]">
              Edit text and timecodes directly. Click the play icon on any cue to scrub live preview.
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onResetCuesFromTimeline}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#2A3344] bg-[#141A25] hover:border-[#46536C] text-[11px] text-[#C5CEDE] cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Sync from Script</span>
              </button>
              <button
                type="button"
                onClick={handleAddCue}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#E89B3C] hover:bg-[#F3AA4B] text-[#10141D] font-semibold text-[11px] cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Cue</span>
              </button>
            </div>
          </div>

          <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
            {cues.length === 0 ? (
              <div className="p-3 rounded border border-dashed border-[#2A3344] text-center text-[#8C96A8] text-xs">
                No caption cues. Click &ldquo;Add Cue&rdquo; or &ldquo;Sync from Script&rdquo;.
              </div>
            ) : (
              cues.map((cue, idx) => {
                const isActive = currentTime >= cue.startSec && currentTime <= cue.endSec;
                return (
                  <div
                    key={cue.id}
                    className={`flex flex-wrap sm:flex-nowrap items-center gap-2 p-2 rounded border ${
                      isActive
                        ? 'bg-[#1D2637] border-[#E89B3C]'
                        : 'bg-[#141A25] border-[#232A37]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSeek(cue.startSec + 0.05)}
                      title={`Scrub to ${cue.startSec.toFixed(2)}s`}
                      className="p-1.5 rounded bg-[#0E131B] border border-[#2A3344] text-[#E89B3C] hover:bg-[#232D40] cursor-pointer shrink-0"
                    >
                      <Play className="w-3 h-3" />
                    </button>

                    <input
                      type="text"
                      value={cue.text}
                      onChange={(e) => handleUpdateCue(cue.id, { text: e.target.value })}
                      className="flex-1 min-w-[160px] px-2 py-1 rounded bg-[#0E131B] border border-[#2A3344] text-xs text-[#F3F0E8]"
                      placeholder="Caption text..."
                    />

                    <div className="flex items-center gap-1.5 shrink-0">
                      <label className="inline-flex items-center gap-1 text-[10px] text-[#8C96A8]">
                        <span>In</span>
                        <input
                          type="number"
                          step={0.1}
                          min={0}
                          value={cue.startSec}
                          onChange={(e) =>
                            handleUpdateCue(cue.id, {
                              startSec: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          className="w-16 px-1.5 py-1 rounded bg-[#0E131B] border border-[#2A3344] font-mono text-[11px] text-[#F3F0E8]"
                        />
                      </label>
                      <label className="inline-flex items-center gap-1 text-[10px] text-[#8C96A8]">
                        <span>Out</span>
                        <input
                          type="number"
                          step={0.1}
                          min={0.1}
                          value={cue.endSec}
                          onChange={(e) =>
                            handleUpdateCue(cue.id, {
                              endSec: Math.max(0.1, Number(e.target.value) || 0.1),
                            })
                          }
                          className="w-16 px-1.5 py-1 rounded bg-[#0E131B] border border-[#2A3344] font-mono text-[11px] text-[#F3F0E8]"
                        />
                      </label>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleMoveCue(idx, -1)}
                        disabled={idx === 0}
                        title="Move up"
                        className="p-1 rounded bg-[#0E131B] border border-[#2A3344] text-[#9AA5B8] hover:text-white disabled:opacity-35 cursor-pointer"
                      >
                        <ArrowUp className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleMoveCue(idx, 1)}
                        disabled={idx === cues.length - 1}
                        title="Move down"
                        className="p-1 rounded bg-[#0E131B] border border-[#2A3344] text-[#9AA5B8] hover:text-white disabled:opacity-35 cursor-pointer"
                      >
                        <ArrowDown className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteCue(cue.id)}
                        title="Delete cue"
                        className="p-1 rounded bg-[#0E131B] border border-[#2A3344] text-[#9AA5B8] hover:text-[#F26B5B] cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
