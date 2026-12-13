import React, { useMemo } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Film,
  Layers,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  getFlowAssetUrl,
  type FlowLayerAsset,
  type FlowScenePack,
} from '../api/flowPackClient';
import { loadFlowPackMoodMap, MOOD_SCENE_META } from '../api/groupFlowScenes';
import {
  getFlowSequenceDurationSec,
  type FlowSceneSequenceItem,
  type FlowSequenceCameraMove,
  type SaharaMoodId,
} from '../styles/sahara-nocturne/moodPresets';

export interface FlowSceneSequenceSidebarProps {
  sequence: FlowSceneSequenceItem[];
  savedFlowPacks: FlowScenePack[];
  activeFlowPack?: FlowScenePack | null;
  currentTime: number;
  onChangeSequence: (next: FlowSceneSequenceItem[]) => void;
  onUpdatePackLayer?: (
    packId: string,
    layerId: string,
    patch: { scale?: number; offsetX?: number; offsetY?: number }
  ) => void;
  onSeek: (timeSec: number) => void;
  onOpenFlowPacks?: () => void;
  onClose: () => void;
}

const MOOD_OPTIONS: SaharaMoodId[] = [
  'night_campfire',
  'crimson_dusk',
  'ochre_heat',
  'cobalt_dawn',
];

const CAMERA_MOVE_OPTIONS: Array<{ value: FlowSequenceCameraMove; label: string }> = [
  { value: 'push_in', label: 'Push In' },
  { value: 'pan_left', label: 'Pan Left' },
  { value: 'pan_right', label: 'Pan Right' },
  { value: 'drift', label: 'Slow Drift' },
];

const DEFAULT_CAMERA_CYCLE: FlowSequenceCameraMove[] = [
  'push_in',
  'pan_right',
  'pan_left',
  'drift',
];

function makeSeqId(): string {
  return `seq-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function getPrimaryAdjustableLayer(pack: FlowScenePack | null): FlowLayerAsset | null {
  if (!pack || pack.layers.length === 0) return null;
  return (
    pack.layers.find((l) => l.role === 'hero_cutout') ??
    pack.layers.find((l) => l.role === 'foreground') ??
    pack.layers.find((l) => l.role === 'midground') ??
    null
  );
}

const CompactLayerTransformSliders: React.FC<{
  pack: FlowScenePack;
  layer: FlowLayerAsset;
  onUpdate: (
    packId: string,
    layerId: string,
    patch: { scale?: number; offsetX?: number; offsetY?: number }
  ) => void;
}> = ({ pack, layer, onUpdate }) => {
  const scale = Number.isFinite(layer.scale) ? (layer.scale as number) : 1.0;
  const offsetX = Number.isFinite(layer.offsetX) ? (layer.offsetX as number) : 0;
  const offsetY = Number.isFinite(layer.offsetY) ? (layer.offsetY as number) : 0;
  const roleLabel =
    layer.role === 'hero_cutout'
      ? 'Hero'
      : layer.role === 'foreground'
      ? 'Foreground'
      : 'Midground';

  return (
    <div className="rounded border border-[#232D3F] bg-[#0B1018] px-2 py-1.5 space-y-1.5">
      <div className="flex items-center justify-between text-[10px]">
        <span className="font-semibold text-[#9CB0CE] truncate">
          {roleLabel} Placement
        </span>
        <button
          type="button"
          onClick={() => onUpdate(pack.packId, layer.id, { scale: 1.0, offsetX: 0, offsetY: 0 })}
          className="text-[9px] text-[#7E8EA8] hover:text-[#4EE2FF] cursor-pointer"
          title="Reset scale and XY offsets"
        >
          Reset
        </button>
      </div>
      <label className="block space-y-0.5">
        <div className="flex items-center justify-between text-[10px]">
          <span className="text-[#8E9BB0]">Hero Size</span>
          <span className="font-mono-data text-[#E6EBF3]">{scale.toFixed(2)}x</span>
        </div>
        <input
          type="range"
          min={0.2}
          max={2.5}
          step={0.02}
          value={scale}
          onChange={(e) =>
            onUpdate(pack.packId, layer.id, { scale: parseFloat(e.target.value) })
          }
          className="w-full h-1.5 accent-[#4EE2FF] cursor-pointer"
        />
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className="block space-y-0.5">
          <div className="flex items-center justify-between text-[10px]">
            <span className="text-[#8E9BB0]">X</span>
            <span className="font-mono-data text-[#E6EBF3]">{offsetX.toFixed(2)}</span>
          </div>
          <input
            type="range"
            min={-1}
            max={1}
            step={0.02}
            value={offsetX}
            onChange={(e) =>
              onUpdate(pack.packId, layer.id, { offsetX: parseFloat(e.target.value) })
            }
            className="w-full h-1.5 accent-[#4EE2FF] cursor-pointer"
          />
        </label>
        <label className="block space-y-0.5">
          <div className="flex items-center justify-between text-[10px]">
            <span className="text-[#8E9BB0]">Y</span>
            <span className="font-mono-data text-[#E6EBF3]">{offsetY.toFixed(2)}</span>
          </div>
          <input
            type="range"
            min={-1}
            max={1}
            step={0.02}
            value={offsetY}
            onChange={(e) =>
              onUpdate(pack.packId, layer.id, { offsetY: parseFloat(e.target.value) })
            }
            className="w-full h-1.5 accent-[#4EE2FF] cursor-pointer"
          />
        </label>
      </div>
    </div>
  );
};

export const FlowSceneSequenceSidebar: React.FC<FlowSceneSequenceSidebarProps> = ({
  sequence,
  savedFlowPacks,
  activeFlowPack = null,
  currentTime,
  onChangeSequence,
  onUpdatePackLayer,
  onSeek,
  onOpenFlowPacks,
  onClose,
}) => {
  const savedMoodMap = useMemo(() => loadFlowPackMoodMap(), [savedFlowPacks.length]);
  const packById = useMemo(() => {
    const map = new Map<string, FlowScenePack>();
    for (const p of savedFlowPacks) {
      map.set(p.packId, p);
    }
    return map;
  }, [savedFlowPacks]);

  const totalSeqDuration = getFlowSequenceDurationSec(sequence);

  const handleAddScene = () => {
    if (savedFlowPacks.length === 0) {
      onOpenFlowPacks?.();
      return;
    }
    const usedIds = new Set(sequence.map((s) => s.packId));
    const nextPack =
      savedFlowPacks.find((p) => !usedIds.has(p.packId)) ??
      savedFlowPacks[sequence.length % savedFlowPacks.length];
    const startSec = sequence.length > 0 ? sequence[sequence.length - 1].endSec : 0;
    const defaultSpan = startSec < 48 ? Math.min(12, Math.max(6, 60 - startSec)) : 12;
    const endSec = Number((startSec + defaultSpan).toFixed(2));
    const mood: SaharaMoodId = savedMoodMap[nextPack.packId] ?? 'night_campfire';
    const cameraMove = DEFAULT_CAMERA_CYCLE[sequence.length % DEFAULT_CAMERA_CYCLE.length];

    onChangeSequence([
      ...sequence,
      {
        id: makeSeqId(),
        packId: nextPack.packId,
        startSec,
        endSec,
        mood,
        cameraMove,
      },
    ]);
  };

  const handleAutoFill60s = () => {
    if (savedFlowPacks.length === 0) {
      onOpenFlowPacks?.();
      return;
    }

    const packs = savedFlowPacks;
    let ranges: Array<[number, number]>;
    if (packs.length === 4) {
      // Standard 4-act 60s Saharan short rhythm: 0-12s, 12-22s, 22-48s, 48-60s
      ranges = [
        [0, 12],
        [12, 22],
        [22, 48],
        [48, 60],
      ];
    } else {
      const span = 60 / packs.length;
      ranges = packs.map((_, idx) => [
        Number((idx * span).toFixed(1)),
        idx === packs.length - 1 ? 60 : Number(((idx + 1) * span).toFixed(1)),
      ]);
    }

    const next: FlowSceneSequenceItem[] = packs.map((pack, idx) => ({
      id: makeSeqId(),
      packId: pack.packId,
      startSec: ranges[idx][0],
      endSec: ranges[idx][1],
      mood: savedMoodMap[pack.packId] ?? MOOD_OPTIONS[idx % MOOD_OPTIONS.length],
      cameraMove: DEFAULT_CAMERA_CYCLE[idx % DEFAULT_CAMERA_CYCLE.length],
    }));

    onChangeSequence(next);
  };

  const handleUpdateItem = (id: string, patch: Partial<FlowSceneSequenceItem>) => {
    onChangeSequence(
      sequence.map((item) => {
        if (item.id !== id) return item;
        const merged = { ...item, ...patch };
        if (merged.startSec < 0) merged.startSec = 0;
        if (merged.endSec <= merged.startSec) {
          merged.endSec = Number((merged.startSec + 1).toFixed(2));
        }
        return merged;
      })
    );
  };

  const handleReorder = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= sequence.length) return;
    const reordered = [...sequence];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(target, 0, moved);

    // Re-chain start/end timestamps contiguously from 0 while preserving each scene's duration
    let cursor = 0;
    const chained = reordered.map((item) => {
      const dur = Math.max(0.5, item.endSec - item.startSec);
      const startSec = Number(cursor.toFixed(2));
      const endSec = Number((cursor + dur).toFixed(2));
      cursor = endSec;
      return { ...item, startSec, endSec };
    });
    onChangeSequence(chained);
  };

  const handleRemove = (id: string) => {
    onChangeSequence(sequence.filter((item) => item.id !== id));
  };

  return (
    <aside
      aria-label="Multi-Scene Flow Pack Sequencer"
      className="w-72 shrink-0 border-l border-[#252C38] bg-[#101520] text-[#E6EBF3] flex flex-col min-h-0"
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-[#252C38] bg-[#131926] px-3 py-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <Film className="w-3.5 h-3.5 text-[#E89B3C] shrink-0" />
          <div className="min-w-0">
            <div className="text-xs font-semibold text-[#F3F0E8] truncate">
              Scene Sequence
            </div>
            <div className="font-mono-data text-[10px] text-[#8E9BB0]">
              {sequence.length > 0
                ? `${sequence.length} scene${sequence.length === 1 ? '' : 's'} · 0s → ${totalSeqDuration.toFixed(0)}s`
                : 'Single-pack mode'}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          title="Close Scene Sequence Sidebar"
          className="rounded p-1 text-[#8E9BB0] hover:bg-[#1D2534] hover:text-[#F3F0E8] cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Action Bar */}
      <div className="flex items-center gap-1.5 border-b border-[#1E2532] px-3 py-2 bg-[#0D121B]">
        <button
          type="button"
          onClick={handleAddScene}
          className="flex-1 inline-flex items-center justify-center gap-1 rounded border border-[#E89B3C]/60 bg-[#E89B3C]/15 px-2 py-1 text-[11px] font-semibold text-[#F6C47B] hover:bg-[#E89B3C]/25 cursor-pointer"
        >
          <Plus className="w-3 h-3" />
          Add Scene
        </button>
        {savedFlowPacks.length > 0 && (
          <button
            type="button"
            onClick={handleAutoFill60s}
            title="Distribute all saved Flow Packs across 0s → 60s with auto mood & camera moves"
            className="inline-flex items-center gap-1 rounded border border-[#324058] bg-[#172030] px-2 py-1 text-[11px] font-medium text-[#C8D4E6] hover:border-[#4EE2FF]/60 hover:text-white cursor-pointer"
          >
            <Sparkles className="w-3 h-3 text-[#4EE2FF]" />
            Fill 60s
          </button>
        )}
        {sequence.length > 0 && (
          <button
            type="button"
            onClick={() => onChangeSequence([])}
            title="Clear sequence and return to single-pack mode"
            className="rounded border border-[#2A3242] px-1.5 py-1 text-[10px] text-[#8E9BB0] hover:border-red-500/40 hover:text-red-300 cursor-pointer"
          >
            Clear
          </button>
        )}
      </div>

      {/* Sequence List */}
      <div className="flex-1 min-h-0 overflow-y-auto p-2.5 space-y-2">
        {savedFlowPacks.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[#2A3447] bg-[#131925]/70 p-4 text-center space-y-2">
            <Layers className="w-5 h-5 text-[#66748B] mx-auto" />
            <p className="text-xs font-medium text-[#D5DCE8]">No Saved Flow Packs</p>
            <p className="text-[11px] text-[#8A96AB] leading-relaxed">
              Import and save Flow scene packs first to sequence multi-scene cuts across 0s → 60s.
            </p>
            {onOpenFlowPacks && (
              <button
                type="button"
                onClick={onOpenFlowPacks}
                className="mt-1 inline-flex items-center gap-1 rounded border border-[#E89B3C]/60 bg-[#E89B3C]/15 px-2.5 py-1 text-[11px] font-semibold text-[#F6C47B] hover:bg-[#E89B3C]/25 cursor-pointer"
              >
                Import Flow Packs
              </button>
            )}
          </div>
        ) : sequence.length === 0 ? (
          <div className="space-y-2.5">
            {activeFlowPack &&
              onUpdatePackLayer &&
              (() => {
                const targetLayer = getPrimaryAdjustableLayer(activeFlowPack);
                return targetLayer ? (
                  <CompactLayerTransformSliders
                    pack={activeFlowPack}
                    layer={targetLayer}
                    onUpdate={onUpdatePackLayer}
                  />
                ) : null;
              })()}
            <div className="rounded-lg border border-dashed border-[#2A3447] bg-[#131925]/60 p-3.5 text-center space-y-2">
              <p className="text-xs font-medium text-[#D5DCE8]">Build a 0s → 60s Cut Sequence</p>
              <p className="text-[11px] text-[#8A96AB] leading-relaxed">
                Preloads every pack on the GPU so scene cuts at 12s, 22s, and 48s play and export with zero frame hitch.
              </p>
              <button
                type="button"
                onClick={handleAutoFill60s}
                className="inline-flex items-center gap-1.5 rounded border border-[#4EE2FF]/45 bg-[#4EE2FF]/12 px-2.5 py-1 text-[11px] font-semibold text-[#8CEEFF] hover:bg-[#4EE2FF]/20 cursor-pointer"
              >
                <Sparkles className="w-3 h-3" />
                Auto-Fill {savedFlowPacks.length} Pack{savedFlowPacks.length === 1 ? '' : 's'} (0–60s)
              </button>
            </div>
          </div>
        ) : (
          sequence.map((item, idx) => {
            const pack = packById.get(item.packId) ?? null;
            const moodMeta = MOOD_SCENE_META[item.mood];
            const isActive =
              (currentTime >= item.startSec && currentTime < item.endSec) ||
              (idx === sequence.length - 1 && currentTime >= item.endSec);
            const thumbLayer = pack?.layers[0] ?? null;

            return (
              <div
                key={item.id}
                className={`rounded-lg border p-2 space-y-2 transition-colors ${
                  isActive
                    ? 'border-[#E89B3C] bg-[#182131]'
                    : 'border-[#232C3B] bg-[#131924] hover:border-[#344156]'
                }`}
              >
                {/* Row Header: S# badge + jump to scene + reorder + delete */}
                <div className="flex items-center justify-between gap-1.5">
                  <button
                    type="button"
                    onClick={() => onSeek(item.startSec + 0.02)}
                    className="flex items-center gap-1.5 min-w-0 text-left cursor-pointer group"
                    title={`Jump playhead to ${item.startSec}s`}
                  >
                    <span
                      className={`shrink-0 rounded px-1.5 py-0.5 font-mono-data text-[10px] font-bold ${
                        isActive
                          ? 'bg-[#E89B3C] text-[#10141D]'
                          : 'bg-[#1F293B] text-[#E89B3C] group-hover:bg-[#29364E]'
                      }`}
                    >
                      S{idx + 1}
                    </span>
                    <span className="font-mono-data text-[10px] text-[#A9B5C9] truncate">
                      {item.startSec}s–{item.endSec}s
                    </span>
                  </button>

                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => handleReorder(idx, -1)}
                      title="Move earlier"
                      className="rounded p-0.5 text-[#8E9BB0] hover:bg-[#1F293B] hover:text-white disabled:opacity-25 cursor-pointer"
                    >
                      <ArrowUp className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === sequence.length - 1}
                      onClick={() => handleReorder(idx, 1)}
                      title="Move later"
                      className="rounded p-0.5 text-[#8E9BB0] hover:bg-[#1F293B] hover:text-white disabled:opacity-25 cursor-pointer"
                    >
                      <ArrowDown className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemove(item.id)}
                      title="Remove scene from sequence"
                      className="rounded p-0.5 text-[#7F8BA0] hover:bg-red-500/15 hover:text-red-300 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>

                {/* Flow Pack Selector + Mini Thumbnail */}
                <div className="flex items-center gap-1.5">
                  <div className="w-8 h-8 rounded border border-[#2B3548] bg-[#0B0F17] overflow-hidden shrink-0 flex items-center justify-center">
                    {pack && thumbLayer ? (
                      <img
                        src={getFlowAssetUrl(pack.packId, thumbLayer.file, pack.createdAt)}
                        alt={pack.name}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <Layers className="w-3.5 h-3.5 text-[#56637A]" />
                    )}
                  </div>
                  <select
                    aria-label={`Scene ${idx + 1} Flow Pack`}
                    value={item.packId}
                    onChange={(e) => {
                      const nextPackId = e.target.value;
                      const autoMood = savedMoodMap[nextPackId];
                      handleUpdateItem(item.id, {
                        packId: nextPackId,
                        ...(autoMood ? { mood: autoMood } : {}),
                      });
                    }}
                    className="flex-1 min-w-0 rounded border border-[#2B3547] bg-[#0C1119] px-1.5 py-1 text-[11px] text-[#E6EBF3] outline-none focus:border-[#E89B3C]"
                  >
                    {savedFlowPacks.map((p) => (
                      <option key={p.packId} value={p.packId}>
                        {p.name} ({p.layers.length}L)
                      </option>
                    ))}
                    {!pack && (
                      <option value={item.packId}>Missing: {item.packId}</option>
                    )}
                  </select>
                </div>

                {/* Start / End Seconds */}
                <div className="grid grid-cols-2 gap-1.5">
                  <label className="flex items-center justify-between gap-1 rounded border border-[#232D3F] bg-[#0C1119] px-1.5 py-0.5">
                    <span className="text-[10px] text-[#8391A8]">Start</span>
                    <input
                      type="number"
                      min={0}
                      max={300}
                      step={1}
                      value={item.startSec}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        if (Number.isFinite(val)) {
                          handleUpdateItem(item.id, { startSec: val });
                        }
                      }}
                      className="w-12 bg-transparent text-right font-mono-data text-[11px] text-[#F3F0E8] outline-none"
                    />
                    <span className="text-[10px] text-[#6B778D]">s</span>
                  </label>
                  <label className="flex items-center justify-between gap-1 rounded border border-[#232D3F] bg-[#0C1119] px-1.5 py-0.5">
                    <span className="text-[10px] text-[#8391A8]">End</span>
                    <input
                      type="number"
                      min={0.5}
                      max={300}
                      step={1}
                      value={item.endSec}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        if (Number.isFinite(val)) {
                          handleUpdateItem(item.id, { endSec: val });
                        }
                      }}
                      className="w-12 bg-transparent text-right font-mono-data text-[11px] text-[#F3F0E8] outline-none"
                    />
                    <span className="text-[10px] text-[#6B778D]">s</span>
                  </label>
                </div>

                {/* Mood + Camera Move */}
                <div className="grid grid-cols-2 gap-1.5">
                  <div
                    className="flex items-center gap-1 rounded border px-1.5 py-0.5"
                    style={{
                      borderColor: `${moodMeta.badgeColor}50`,
                      backgroundColor: `${moodMeta.badgeColor}14`,
                    }}
                  >
                    <span
                      className="h-2 w-2 shrink-0 rounded-sm"
                      style={{ backgroundColor: moodMeta.badgeColor }}
                    />
                    <select
                      aria-label={`Scene ${idx + 1} mood`}
                      value={item.mood}
                      onChange={(e) =>
                        handleUpdateItem(item.id, { mood: e.target.value as SaharaMoodId })
                      }
                      className="w-full min-w-0 bg-transparent text-[10px] font-medium outline-none cursor-pointer"
                      style={{ color: moodMeta.badgeColor }}
                    >
                      {MOOD_OPTIONS.map((mId) => (
                        <option key={mId} value={mId} className="bg-[#111622] text-[#E6EBF3]">
                          {MOOD_SCENE_META[mId].label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <select
                    aria-label={`Scene ${idx + 1} camera move`}
                    value={item.cameraMove}
                    onChange={(e) =>
                      handleUpdateItem(item.id, {
                        cameraMove: e.target.value as FlowSequenceCameraMove,
                      })
                    }
                    className="rounded border border-[#2B3547] bg-[#0C1119] px-1.5 py-0.5 text-[10px] text-[#D0D9E8] outline-none focus:border-[#E89B3C] cursor-pointer"
                  >
                    {CAMERA_MOVE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Live Hero / Foreground Size (scale), X, Y controls persisted with the pack */}
                {pack &&
                  onUpdatePackLayer &&
                  (() => {
                    const targetLayer = getPrimaryAdjustableLayer(pack);
                    return targetLayer ? (
                      <CompactLayerTransformSliders
                        pack={pack}
                        layer={targetLayer}
                        onUpdate={onUpdatePackLayer}
                      />
                    ) : null;
                  })()}
              </div>
            );
          })
        )}
      </div>

      {/* Footer Info */}
      <div className="border-t border-[#252C38] bg-[#0D121B] px-3 py-2 flex items-center justify-between gap-2">
        <span className="text-[10px] text-[#7E8BA1]">
          {sequence.length > 0 ? 'All sequence packs GPU-preloaded' : `${savedFlowPacks.length} saved packs ready`}
        </span>
        {onOpenFlowPacks && (
          <button
            type="button"
            onClick={onOpenFlowPacks}
            className="text-[10px] font-semibold text-[#E89B3C] hover:underline cursor-pointer"
          >
            Manage Packs
          </button>
        )}
      </div>
    </aside>
  );
};
