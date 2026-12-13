import React from 'react';
import { Copy, Play, Plus, Trash2, Wand2 } from 'lucide-react';
import type {
  EasingName,
  EnvironmentArchetype,
  UniversalBeat,
  UniversalTimeline,
} from '../types/story3d';
import type { CameraTransitionKind } from '../scene3d/easing';
import {
  clampCaptionWords,
  findBeatIndexAtTime,
  getTimelineDurationSec,
} from '../data/scriptLibrary';

interface BeatSheet3DViewProps {
  timeline: UniversalTimeline;
  currentTime: number;
  maxWordsPerChunk: number;
  onJumpToBeat: (timeSec: number) => void;
  onUpdateTimeline: (next: UniversalTimeline) => void;
  onGenerateTransition?: (beatIdx: number, kind: CameraTransitionKind) => void;
}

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

const EASING_OPTIONS: Array<{ value: EasingName; label: string }> = [
  { value: 'easeInOutCubic', label: 'Ease In-Out Cubic' },
  { value: 'easeOutExpo', label: 'Ease Out Expo' },
  { value: 'easeInOutQuart', label: 'Ease In-Out Quart' },
  { value: 'easeOutBack', label: 'Ease Out Back' },
  { value: 'linear', label: 'Linear' },
];

function reflowBeats(beats: UniversalBeat[]): UniversalBeat[] {
  let cursor = 0;
  return beats.map((b) => {
    const dur = Math.max(0.6, Number((b.endSec - b.startSec).toFixed(2)));
    const next: UniversalBeat = {
      ...b,
      startSec: Number(cursor.toFixed(2)),
      endSec: Number((cursor + dur).toFixed(2)),
    };
    cursor += dur;
    return next;
  });
}

export const BeatSheet3DView: React.FC<BeatSheet3DViewProps> = ({
  timeline,
  currentTime,
  maxWordsPerChunk,
  onJumpToBeat,
  onUpdateTimeline,
  onGenerateTransition,
}) => {
  const activeIdx = findBeatIndexAtTime(timeline, currentTime);
  const totalSec = getTimelineDurationSec(timeline);

  const updateBeat = (idx: number, patch: Partial<UniversalBeat>) => {
    const nextBeats = timeline.timeline.map((b, i) =>
      i === idx ? { ...b, ...patch } : b
    );
    onUpdateTimeline({ ...timeline, timeline: reflowBeats(nextBeats) });
  };

  const updateDuration = (idx: number, newDur: number) => {
    const clamped = Math.max(0.6, Math.min(8, newDur));
    const nextBeats = timeline.timeline.map((b, i) =>
      i === idx ? { ...b, endSec: b.startSec + clamped } : b
    );
    onUpdateTimeline({ ...timeline, timeline: reflowBeats(nextBeats) });
  };

  const duplicateBeat = (idx: number) => {
    const src = timeline.timeline[idx];
    if (!src) return;
    const copy: UniversalBeat = {
      ...JSON.parse(JSON.stringify(src)),
      id: `beat-${Date.now().toString().slice(-4)}`,
      title: `${src.title} Copy`,
    };
    const nextBeats = [...timeline.timeline];
    nextBeats.splice(idx + 1, 0, copy);
    onUpdateTimeline({ ...timeline, timeline: reflowBeats(nextBeats) });
  };

  const deleteBeat = (idx: number) => {
    if (timeline.timeline.length <= 1) return;
    const nextBeats = timeline.timeline.filter((_, i) => i !== idx);
    onUpdateTimeline({ ...timeline, timeline: reflowBeats(nextBeats) });
  };

  const addBeat = () => {
    const last = timeline.timeline[timeline.timeline.length - 1];
    const nextNum = String(timeline.timeline.length + 1).padStart(2, '0');
    const newBeat: UniversalBeat = {
      id: `beat-${Date.now().toString().slice(-4)}`,
      title: `${nextNum}. New Beat`,
      shotLabel: 'Push-In',
      startSec: totalSec,
      endSec: totalSec + 2.0,
      environment: last?.environment ?? 'european_quay',
      actors: last ? JSON.parse(JSON.stringify(last.actors)) : [],
      props: last ? JSON.parse(JSON.stringify(last.props)) : [],
      cameraStart: { pos: [-4.0, 2.2, 6.2], target: [0, 1.5, -1.2] },
      cameraEnd: { pos: [-1.4, 1.8, 4.2], target: [0, 1.5, -1.2] },
      fov: 42,
      fovEnd: 36,
      easing: 'easeInOutCubic',
      shake: 0.2,
      caption: ['NEXT BEAT.', 'KEEP MOVING.'],
      highlightWords: ['NEXT', 'MOVING.'],
      setPieceProgress: [0.2, 0.8],
    };
    onUpdateTimeline({
      ...timeline,
      timeline: reflowBeats([...timeline.timeline, newBeat]),
    });
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-[#0F131C] px-6 py-6">
      <div className="max-w-6xl mx-auto space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#232A37] pb-4">
          <div>
            <h1 className="font-display text-2xl font-bold text-[#F3F0E8] tracking-tight">
              {timeline.title}
            </h1>
            <p className="text-xs text-[#8C96A8] mt-1">
              {timeline.subtitle} · {timeline.timeline.length} beats · {totalSec.toFixed(2)}s total · {timeline.fps} fps
            </p>
          </div>

          <button
            type="button"
            onClick={addBeat}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-[#E89B3C] hover:bg-[#F3AA4B] text-[#10141D] text-xs font-semibold cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Beat</span>
          </button>
        </div>

        <div className="space-y-3">
          {timeline.timeline.map((beat, idx) => {
            const dur = Number((beat.endSec - beat.startSec).toFixed(2));
            const isCurrent = idx === activeIdx;
            return (
              <div
                key={beat.id}
                className={`rounded-lg border p-4 transition-colors ${
                  isCurrent
                    ? 'bg-[#161E2C] border-[#E89B3C]'
                    : 'bg-[#131822] border-[#242C3A]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#222936]">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <input
                      type="text"
                      value={beat.title}
                      onChange={(e) => updateBeat(idx, { title: e.target.value })}
                      className="bg-[#0D1119] border border-[#2A3343] rounded px-2.5 py-1 text-sm font-semibold text-[#F3F0E8] w-48"
                    />
                    <input
                      type="text"
                      value={beat.shotLabel}
                      onChange={(e) => updateBeat(idx, { shotLabel: e.target.value })}
                      className="bg-[#0D1119] border border-[#2A3343] rounded px-2 py-1 text-xs text-[#B8C2D4] w-36"
                    />
                    <span className="font-mono-data text-xs text-[#8C96A8]">
                      {beat.startSec.toFixed(2)}s – {beat.endSec.toFixed(2)}s
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {onGenerateTransition && idx < timeline.timeline.length - 1 && (
                      <>
                        <button
                          type="button"
                          onClick={() => onGenerateTransition(idx, 'whip-pan')}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#1B2333] hover:bg-[#273347] border border-[#344056] text-[11px] text-[#F5B449] cursor-pointer"
                          title="Generate whip-pan camera transition to next beat"
                        >
                          <Wand2 className="w-3 h-3" />
                          <span>Whip-Pan</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onGenerateTransition(idx, 'match-cut')}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#1B2333] hover:bg-[#273347] border border-[#344056] text-[11px] text-[#8CD9C6] cursor-pointer"
                          title="Generate match-cut camera transition to next beat"
                        >
                          <Wand2 className="w-3 h-3" />
                          <span>Match-Cut</span>
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => onJumpToBeat(beat.startSec + 0.02)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#1D2636] hover:bg-[#273347] border border-[#303B50] text-xs text-[#F3F0E8] cursor-pointer"
                    >
                      <Play className="w-3 h-3" />
                      <span>Preview</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => duplicateBeat(idx)}
                      title="Duplicate beat"
                      className="p-1.5 rounded-md bg-[#161C27] hover:bg-[#222B3B] border border-[#293242] text-[#B8C2D4] cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteBeat(idx)}
                      disabled={timeline.timeline.length <= 1}
                      title="Delete beat"
                      className="p-1.5 rounded-md bg-[#161C27] hover:bg-[#3A1E24] border border-[#293242] text-[#B8C2D4] hover:text-[#F89A9A] disabled:opacity-40 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-4 gap-3 pt-3 text-xs">
                  {/* Timing & Set */}
                  <div className="space-y-2">
                    <label className="block space-y-1">
                      <span className="text-[#8C96A8]">Environment</span>
                      <select
                        value={beat.environment}
                        onChange={(e) =>
                          updateBeat(idx, {
                            environment: e.target.value as EnvironmentArchetype,
                          })
                        }
                        className="w-full bg-[#0D1119] border border-[#2A3343] rounded px-2 py-1 text-xs text-[#F3F0E8]"
                      >
                        {ENV_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <label className="space-y-1">
                        <span className="text-[#8C96A8]">Duration (s)</span>
                        <input
                          type="number"
                          step={0.1}
                          min={0.6}
                          max={8}
                          value={dur}
                          onChange={(e) => updateDuration(idx, Number(e.target.value) || 2)}
                          className="w-full bg-[#0D1119] border border-[#2A3343] rounded px-2 py-1 font-mono-data"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="text-[#8C96A8]">Shake (0–1)</span>
                        <input
                          type="number"
                          step={0.05}
                          min={0}
                          max={1}
                          value={beat.shake}
                          onChange={(e) =>
                            updateBeat(idx, { shake: Math.max(0, Math.min(1, Number(e.target.value) || 0)) })
                          }
                          className="w-full bg-[#0D1119] border border-[#2A3343] rounded px-2 py-1 font-mono-data"
                        />
                      </label>
                    </div>
                  </div>

                  {/* Camera Easing & FOV */}
                  <div className="space-y-2">
                    <label className="block space-y-1">
                      <span className="text-[#8C96A8]">Easing Curve</span>
                      <select
                        value={beat.easing}
                        onChange={(e) =>
                          updateBeat(idx, { easing: e.target.value as EasingName })
                        }
                        className="w-full bg-[#0D1119] border border-[#2A3343] rounded px-2 py-1 text-xs text-[#F3F0E8]"
                      >
                        {EASING_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <label className="space-y-1">
                        <span className="text-[#8C96A8]">FOV Start</span>
                        <input
                          type="number"
                          min={22}
                          max={72}
                          value={beat.fov}
                          onChange={(e) => updateBeat(idx, { fov: Number(e.target.value) || 40 })}
                          className="w-full bg-[#0D1119] border border-[#2A3343] rounded px-2 py-1 font-mono-data"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="text-[#8C96A8]">FOV End</span>
                        <input
                          type="number"
                          min={22}
                          max={72}
                          value={beat.fovEnd ?? beat.fov}
                          onChange={(e) =>
                            updateBeat(idx, { fovEnd: Number(e.target.value) || beat.fov })
                          }
                          className="w-full bg-[#0D1119] border border-[#2A3343] rounded px-2 py-1 font-mono-data"
                        />
                      </label>
                    </div>
                  </div>

                  {/* Camera Start / End Pos */}
                  <div className="space-y-2">
                    <div className="text-[#8C96A8]">Camera Start Pos [X, Y, Z]</div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {[0, 1, 2].map((axis) => (
                        <input
                          key={`b-${idx}-s-${axis}`}
                          type="number"
                          step={0.2}
                          value={beat.cameraStart.pos[axis]}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            if (Number.isNaN(v)) return;
                            const nextPos: [number, number, number] = [...beat.cameraStart.pos];
                            nextPos[axis] = v;
                            updateBeat(idx, {
                              cameraStart: { ...beat.cameraStart, pos: nextPos },
                            });
                          }}
                          className="w-full bg-[#0D1119] border border-[#2A3343] rounded px-1.5 py-1 font-mono-data"
                        />
                      ))}
                    </div>
                    <div className="text-[#8C96A8]">Camera End Pos [X, Y, Z]</div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {[0, 1, 2].map((axis) => (
                        <input
                          key={`b-${idx}-e-${axis}`}
                          type="number"
                          step={0.2}
                          value={beat.cameraEnd.pos[axis]}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            if (Number.isNaN(v)) return;
                            const nextPos: [number, number, number] = [...beat.cameraEnd.pos];
                            nextPos[axis] = v;
                            updateBeat(idx, {
                              cameraEnd: { ...beat.cameraEnd, pos: nextPos },
                            });
                          }}
                          className="w-full bg-[#0D1119] border border-[#2A3343] rounded px-1.5 py-1 font-mono-data"
                        />
                      ))}
                    </div>
                  </div>

                  {/* 2-5 Word Micro-Caption Chunks */}
                  <div className="space-y-2">
                    <div className="text-[#8C96A8]">
                      Micro-Caption Chunks (max {maxWordsPerChunk}w)
                    </div>
                    {[0, 1].map((cIdx) => (
                      <input
                        key={`b-${idx}-cap-${cIdx}`}
                        type="text"
                        value={beat.caption[cIdx] ?? ''}
                        placeholder={`Caption chunk ${cIdx + 1}`}
                        onChange={(e) => {
                          const nextCaps = [...beat.caption];
                          nextCaps[cIdx] = clampCaptionWords(e.target.value, maxWordsPerChunk);
                          updateBeat(idx, { caption: nextCaps });
                        }}
                        className="w-full bg-[#0D1119] border border-[#2A3343] rounded px-2 py-1 text-xs text-[#F3F0E8]"
                      />
                    ))}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
