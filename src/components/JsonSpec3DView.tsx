import React, { useEffect, useState } from 'react';
import { Check, Download, RotateCcw } from 'lucide-react';
import type { UniversalTimeline } from '../types/story3d';
import { SCRIPT_LIBRARY } from '../data/scriptLibrary';

interface JsonSpec3DViewProps {
  timeline: UniversalTimeline;
  onApplyTimeline: (next: UniversalTimeline) => void;
  onLoadScriptPreset: (scriptId: string) => void;
  onResetTimeline: () => void;
}

export const JsonSpec3DView: React.FC<JsonSpec3DViewProps> = ({
  timeline,
  onApplyTimeline,
  onLoadScriptPreset,
  onResetTimeline,
}) => {
  const [draft, setDraft] = useState<string>(() => JSON.stringify(timeline, null, 2));
  const [error, setError] = useState<string | null>(null);
  const [applied, setApplied] = useState<boolean>(false);

  useEffect(() => {
    setDraft(JSON.stringify(timeline, null, 2));
    setError(null);
  }, [timeline]);

  const handleApply = () => {
    try {
      const parsed = JSON.parse(draft) as UniversalTimeline;
      if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.timeline)) {
        throw new Error('JSON must contain a "timeline" array of UniversalBeat objects.');
      }
      if (parsed.timeline.length === 0) {
        throw new Error('The "timeline" array must contain at least one beat.');
      }
      for (let i = 0; i < parsed.timeline.length; i++) {
        const b = parsed.timeline[i];
        if (
          typeof b.startSec !== 'number' ||
          typeof b.endSec !== 'number' ||
          !b.cameraStart?.pos ||
          !b.cameraEnd?.pos
        ) {
          throw new Error(
            `Beat #${i + 1} is missing required startSec, endSec, cameraStart, or cameraEnd.`
          );
        }
      }
      setError(null);
      onApplyTimeline(parsed);
      setApplied(true);
      setTimeout(() => setApplied(false), 1800);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid JSON format.');
    }
  };

  const handleDownloadJson = () => {
    const blob = new Blob([draft], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${timeline.id || 'timeline'}-spec.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[#0F131C] px-6 py-5 overflow-hidden">
      <div className="max-w-6xl w-full mx-auto flex-1 min-h-0 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#232A37] pb-4 shrink-0">
          <div>
            <h1 className="font-display text-2xl font-bold text-[#F3F0E8] tracking-tight">
              Universal Timeline JSON Editor
            </h1>
            <p className="text-xs text-[#8C96A8] mt-1">
              Hot-swap any beat script directly into the 3D multi-channel stage · Deterministic schema
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {SCRIPT_LIBRARY.map((sc) => (
              <button
                key={sc.id}
                type="button"
                onClick={() => onLoadScriptPreset(sc.id)}
                className={`px-2.5 py-1.5 rounded-md border text-xs transition-colors whitespace-nowrap cursor-pointer ${
                  sc.id === timeline.id
                    ? 'bg-[#1F2736] text-[#F3F0E8] border-[#E89B3C]'
                    : 'bg-[#151B26] text-[#A4B0C4] border-[#262E3D] hover:text-[#F3F0E8]'
                }`}
              >
                {sc.title}
              </button>
            ))}

            <button
              type="button"
              onClick={onResetTimeline}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[#161C27] hover:bg-[#222B3B] border border-[#283142] text-xs text-[#C5CEDE] cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadJson}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[#161C27] hover:bg-[#222B3B] border border-[#283142] text-xs text-[#C5CEDE] cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download</span>
            </button>

            <button
              type="button"
              onClick={handleApply}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-[#E89B3C] hover:bg-[#F3AA4B] text-[#10141D] text-xs font-semibold cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              <span>{applied ? 'Applied to Stage' : 'Apply to 3D Stage'}</span>
            </button>
          </div>
        </div>

        {error && (
          <div className="px-4 py-2.5 rounded-md bg-[#33181E] border border-[#7F2E3B] text-xs text-[#F8B4BD] shrink-0">
            {error}
          </div>
        )}

        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          spellCheck={false}
          className="flex-1 min-h-0 w-full rounded-lg bg-[#0B0F17] border border-[#242C3B] p-4 font-mono-data text-xs leading-relaxed text-[#DDE5F2] focus:outline-none focus:border-[#E89B3C] resize-none"
        />
      </div>
    </div>
  );
};
