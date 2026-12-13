import React from 'react';
import { Plus, Trash2, Play } from 'lucide-react';
import type { BeatSpec, TimelineManifest } from '../types/engine';
import { getTotalDurationSec } from '../engine/renderPipeline';

interface TimelineSequencerViewProps {
  manifest: TimelineManifest;
  currentTime: number;
  onSelectBeatTime: (timeSec: number) => void;
  onUpdateManifest: (next: TimelineManifest) => void;
}

function recalculateBeatStarts(beats: BeatSpec[]): BeatSpec[] {
  let cursor = 0;
  return beats.map((b) => {
    const updated = { ...b, startSec: Number(cursor.toFixed(2)) };
    cursor += b.durationSec;
    return updated;
  });
}

export const TimelineSequencerView: React.FC<TimelineSequencerViewProps> = ({
  manifest,
  currentTime,
  onSelectBeatTime,
  onUpdateManifest,
}) => {
  const totalSec = getTotalDurationSec(manifest);

  const handleDurationChange = (idx: number, durationSec: number) => {
    const safe = Math.max(1.5, Math.min(12, durationSec));
    const nextBeats = manifest.beats.map((b, i) => (i === idx ? { ...b, durationSec: safe } : b));
    onUpdateManifest({ ...manifest, beats: recalculateBeatStarts(nextBeats) });
  };

  const handleCaptionChange = (idx: number, text: string) => {
    const nextBeats = manifest.beats.map((b, i) =>
      i === idx ? { ...b, caption: { ...b.caption, text } } : b
    );
    onUpdateManifest({ ...manifest, beats: nextBeats });
  };

  const handleAddBeat = () => {
    const template = manifest.beats[manifest.beats.length - 1];
    const nextNum = manifest.beats.length + 1;
    const newBeat: BeatSpec = template
      ? {
          ...JSON.parse(JSON.stringify(template)),
          id: `beat-${Date.now()}`,
          title: `${String(nextNum).padStart(2, '0')}. New Noir Beat`,
          durationSec: 4.0,
          transitionIn: { type: 'whip_pan_right', durationSec: 0.34 },
          caption: {
            text: 'Rain hammered the iron bridge while the harbor bell echoed.',
            emphasis: ['iron', 'bridge'],
          },
        }
      : {
          id: `beat-${Date.now()}`,
          title: '01. Opening Establish',
          startSec: 0,
          durationSec: 4.5,
          environment: 'canal_bridge',
          lightingPreset: 'amber_sunset',
          weather: { rainIntensity: 0.4, windAngleDeg: -10, fogDensity: 0.4 },
          camera: {
            move: 'ease_pan',
            startX: -40,
            endX: 30,
            startY: 0,
            endY: 0,
            startZoom: 1,
            endZoom: 1.12,
            tiltDeg: 0,
            shakeIntensity: 0.3,
            focalPlane: 1,
            dofBlurPx: 2.5,
          },
          transitionIn: { type: 'none', durationSec: 0 },
          characters: [
            {
              id: `char-${Date.now()}`,
              archetype: 'inspector',
              x: 0.5,
              y: 0.78,
              zPlane: 1.0,
              scale: 1.0,
              facing: 1,
              headAngle: 'three_quarter',
              pose: 'waiting',
              expression: 'stoic',
              prop: 'cigarette',
              talking: true,
            },
          ],
          caption: {
            text: 'Rain hammered the iron bridge while the harbor bell echoed.',
            emphasis: ['iron', 'bridge'],
          },
          audioCues: [{ offsetSec: 0.2, type: 'bass_pulse' }],
        };

    onUpdateManifest({
      ...manifest,
      beats: recalculateBeatStarts([...manifest.beats, newBeat]),
    });
  };

  const handleDeleteBeat = (idx: number) => {
    if (manifest.beats.length <= 1) return;
    const nextBeats = manifest.beats.filter((_, i) => i !== idx);
    onUpdateManifest({
      ...manifest,
      beats: recalculateBeatStarts(nextBeats),
    });
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-[#111317] p-6">
      <div className="max-w-[1280px] mx-auto space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4 pb-4 border-b border-[#252A34]">
          <div>
            <h1 className="font-display text-3xl font-bold text-[#F1EFEA] tracking-tight">
              Master Beat Sheet & Dope Sheet
            </h1>
            <p className="text-sm text-[#8C93A0] mt-1">
              {manifest.title} · {manifest.beats.length} scenes · {totalSec.toFixed(1)} seconds ·{' '}
              {Math.ceil(totalSec * manifest.fps)} frames at {manifest.fps} fps
            </p>
          </div>
          <button
            type="button"
            onClick={handleAddBeat}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#F1EFEA] bg-[#1E232E] hover:bg-[#2A303E] border border-[#323A4A] rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Scene Beat</span>
          </button>
        </div>

        {/* Multi-Track Visual Timeline */}
        <section className="border border-[#252A34] bg-[#15181F] rounded-md overflow-hidden">
          <div className="px-4 py-3 border-b border-[#252A34] flex items-center justify-between">
            <span className="text-xs font-semibold text-[#C8CDD6]">
              Multi-Plane Composition Track
            </span>
            <span className="text-xs font-mono-data text-[#8C93A0]">
              Playhead {currentTime.toFixed(2)}s / {totalSec.toFixed(2)}s
            </span>
          </div>

          <div className="p-4 space-y-3">
            {/* Beat blocks row */}
            <div className="flex gap-1.5 w-full">
              {manifest.beats.map((beat) => {
                const widthPct = (beat.durationSec / Math.max(0.1, totalSec)) * 100;
                const isActive =
                  currentTime >= beat.startSec && currentTime < beat.startSec + beat.durationSec;
                return (
                  <button
                    key={beat.id}
                    type="button"
                    onClick={() => onSelectBeatTime(beat.startSec + 0.05)}
                    style={{ width: `${widthPct}%` }}
                    className={`p-3 text-left rounded border transition-colors cursor-pointer min-w-[110px] ${
                      isActive
                        ? 'bg-[#262020] border-[#D95D2B]'
                        : 'bg-[#1C2029] border-[#2A303D] hover:border-[#434D61]'
                    }`}
                  >
                    <div className="text-xs font-semibold text-[#F1EFEA] truncate">{beat.title}</div>
                    <div className="text-[11px] font-mono-data text-[#8C93A0] mt-1">
                      {beat.startSec.toFixed(1)}s – {(beat.startSec + beat.durationSec).toFixed(1)}s
                    </div>
                    <div className="text-[11px] text-[#9AA2B0] mt-1 truncate">
                      {beat.camera.move.replace('_', ' ')} · {beat.transitionIn.type.replace(/_/g, ' ')}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Audio cues strip */}
            <div className="relative h-8 bg-[#101217] border border-[#252A34] rounded overflow-hidden">
              {manifest.beats.flatMap((beat) =>
                beat.audioCues.map((cue, ci) => {
                  const leftPct = ((beat.startSec + cue.offsetSec) / Math.max(0.1, totalSec)) * 100;
                  return (
                    <div
                      key={`${beat.id}-${ci}`}
                      style={{ left: `${leftPct}%` }}
                      title={`${cue.type} at ${(beat.startSec + cue.offsetSec).toFixed(2)}s`}
                      className="absolute top-1 bottom-1 px-1.5 flex items-center text-[10px] font-mono-data text-[#E6A24C] border-l border-[#E6A24C]/70 whitespace-nowrap"
                    >
                      {cue.type.replace('_', ' ')}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </section>

        {/* High-Density Beat Keyframe Table */}
        <section className="border border-[#252A34] bg-[#15181F] rounded-md overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#252A34] text-xs font-semibold text-[#8C93A0]">
                <th className="py-3 px-4">Scene Beat</th>
                <th className="py-3 px-3">Set / Lighting</th>
                <th className="py-3 px-3">Camera / Cut</th>
                <th className="py-3 px-3">Narration Subtitle</th>
                <th className="py-3 px-3 text-right">Duration (s)</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#20242E] text-xs">
              {manifest.beats.map((beat, idx) => (
                <tr key={beat.id} className="hover:bg-[#1A1E27] transition-colors">
                  <td className="py-3 px-4 align-top">
                    <div className="font-semibold text-[#F1EFEA]">{beat.title}</div>
                    <div className="font-mono-data text-[11px] text-[#7F8796] mt-0.5">
                      In {beat.startSec.toFixed(1)}s · {beat.characters.length} rig
                      {beat.characters.length === 1 ? '' : 's'}
                    </div>
                  </td>
                  <td className="py-3 px-3 align-top text-[#C8CDD6]">
                    <div>{beat.environment.replace('_', ' ')}</div>
                    <div className="text-[11px] text-[#7F8796] mt-0.5">
                      {beat.lightingPreset.replace('_', ' ')}
                    </div>
                  </td>
                  <td className="py-3 px-3 align-top text-[#C8CDD6]">
                    <div>{beat.camera.move.replace('_', ' ')}</div>
                    <div className="text-[11px] text-[#7F8796] mt-0.5">
                      {beat.transitionIn.type.replace(/_/g, ' ')}
                    </div>
                  </td>
                  <td className="py-3 px-3 align-top min-w-[260px]">
                    <input
                      type="text"
                      value={beat.caption.text}
                      onChange={(e) => handleCaptionChange(idx, e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs bg-[#111318] border border-[#2A303D] rounded text-[#F1EFEA] focus:outline-none focus:border-[#D95D2B]"
                    />
                  </td>
                  <td className="py-3 px-3 align-top text-right">
                    <input
                      type="number"
                      min={1.5}
                      max={12}
                      step={0.2}
                      value={beat.durationSec}
                      onChange={(e) => handleDurationChange(idx, Number(e.target.value))}
                      className="w-20 px-2 py-1.5 text-right font-mono-data text-xs bg-[#111318] border border-[#2A303D] rounded text-[#F1EFEA] focus:outline-none focus:border-[#D95D2B]"
                    />
                  </td>
                  <td className="py-3 px-4 align-top text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onSelectBeatTime(beat.startSec + 0.05)}
                        title="Jump to beat on stage"
                        className="p-1.5 text-[#C8CDD6] hover:text-white bg-[#1F2430] hover:bg-[#2B3242] rounded cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteBeat(idx)}
                        disabled={manifest.beats.length <= 1}
                        title="Remove beat"
                        className="p-1.5 text-[#9AA2B0] hover:text-[#F06C62] disabled:opacity-30 bg-[#1F2430] hover:bg-[#2B3242] rounded cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
    </div>
  );
};
