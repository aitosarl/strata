import React, { useEffect, useState } from 'react';
import { Check, Download, RotateCcw } from 'lucide-react';
import type { PaletteAndStyleConfig, TimelineManifest } from '../types/engine';

interface ConfigEditorViewProps {
  styleConfig: PaletteAndStyleConfig;
  manifest: TimelineManifest;
  onApplyStyle: (next: PaletteAndStyleConfig) => void;
  onApplyManifest: (next: TimelineManifest) => void;
  onResetDefaults: () => void;
}

function downloadJsonFile(filename: string, data: unknown): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export const ConfigEditorView: React.FC<ConfigEditorViewProps> = ({
  styleConfig,
  manifest,
  onApplyStyle,
  onApplyManifest,
  onResetDefaults,
}) => {
  const [activeFile, setActiveFile] = useState<'style' | 'timeline'>('style');
  const [draftText, setDraftText] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    setDraftText(
      JSON.stringify(activeFile === 'style' ? styleConfig : manifest, null, 2)
    );
    setErrorMsg(null);
  }, [activeFile, styleConfig, manifest]);

  const handleApply = () => {
    try {
      const parsed = JSON.parse(draftText);
      if (activeFile === 'style') {
        if (!parsed?.ink || !parsed?.lightingPresets) {
          throw new Error('palette_and_style.json must contain "ink" and "lightingPresets".');
        }
        onApplyStyle(parsed as PaletteAndStyleConfig);
      } else {
        if (!Array.isArray(parsed?.beats) || parsed.beats.length === 0) {
          throw new Error('timeline_manifest.json must contain a non-empty "beats" array.');
        }
        onApplyManifest(parsed as TimelineManifest);
      }
      setErrorMsg(null);
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 1800);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Invalid JSON syntax.');
    }
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-[#111317] p-6">
      <div className="max-w-[1200px] mx-auto space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-4 pb-4 border-b border-[#252A34]">
          <div>
            <h1 className="font-display text-3xl font-bold text-[#F1EFEA] tracking-tight">
              Deterministic Engine Configuration
            </h1>
            <p className="text-sm text-[#8C93A0] mt-1">
              Edit hex palettes, stroke weights, camera curves, and rig keyframes directly in JSON.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onResetDefaults}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#C8CDD6] hover:text-white bg-[#1B1F28] border border-[#2C3340] rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Defaults</span>
            </button>
            <button
              type="button"
              onClick={() =>
                downloadJsonFile(
                  activeFile === 'style' ? 'palette_and_style.json' : 'timeline_manifest.json',
                  activeFile === 'style' ? styleConfig : manifest
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#C8CDD6] hover:text-white bg-[#1B1F28] border border-[#2C3340] rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download JSON</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-[#181C24] border border-[#252A34] rounded-md">
            <button
              type="button"
              onClick={() => setActiveFile('style')}
              className={`px-3 py-1.5 text-xs font-mono-data rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                activeFile === 'style'
                  ? 'bg-[#282F3D] text-[#F1EFEA]'
                  : 'text-[#8C93A0] hover:text-[#D5D8DF]'
              }`}
            >
              config/palette_and_style.json
            </button>
            <button
              type="button"
              onClick={() => setActiveFile('timeline')}
              className={`px-3 py-1.5 text-xs font-mono-data rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                activeFile === 'timeline'
                  ? 'bg-[#282F3D] text-[#F1EFEA]'
                  : 'text-[#8C93A0] hover:text-[#D5D8DF]'
              }`}
            >
              config/timeline_manifest.json
            </button>
          </div>

          <button
            type="button"
            onClick={handleApply}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#D95D2B] hover:bg-[#C45022] rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            {savedNotice ? <Check className="w-3.5 h-3.5" /> : null}
            <span>{savedNotice ? 'Applied to Stage' : 'Apply JSON Changes'}</span>
          </button>
        </div>

        {errorMsg && (
          <div className="px-4 py-3 text-xs text-[#F8B4AE] bg-[#2D1718] border border-[#6B2628] rounded-md">
            Validation error: {errorMsg}
          </div>
        )}

        <textarea
          value={draftText}
          onChange={(e) => setDraftText(e.target.value)}
          spellCheck={false}
          className="w-full h-[540px] p-4 font-mono-data text-xs leading-relaxed text-[#E3E6EC] bg-[#0D0F14] border border-[#252A34] rounded-md focus:outline-none focus:border-[#D95D2B]"
        />
      </div>
    </div>
  );
};
