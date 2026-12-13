import React from 'react';
import { Download, Loader2 } from 'lucide-react';
import type { ExportProgress } from '../engine/renderPipeline';

export type StudioTab = 'stage' | 'timeline' | 'config' | 'architecture';

interface EngineTopBarProps {
  activeTab: StudioTab;
  onSelectTab: (tab: StudioTab) => void;
  onExportVideo: () => void;
  exportProgress: ExportProgress | null;
}

const NAV_ITEMS: Array<{ id: StudioTab; label: string }> = [
  { id: 'stage', label: 'Stage' },
  { id: 'timeline', label: 'Timeline' },
  { id: 'config', label: 'Config JSON' },
  { id: 'architecture', label: 'Pipeline' },
];

export const EngineTopBar: React.FC<EngineTopBarProps> = ({
  activeTab,
  onSelectTab,
  onExportVideo,
  exportProgress,
}) => {
  const isExporting = exportProgress !== null && exportProgress.phase !== 'done';

  return (
    <header className="h-14 shrink-0 border-b border-[#252A34] bg-[#14171D] px-6 flex items-center justify-between gap-8">
      {/* Zone 1: Single-element Brand Wordmark */}
      <button
        type="button"
        onClick={() => onSelectTab('stage')}
        className="font-display text-2xl font-bold tracking-tight text-[#F1EFEA] hover:text-white transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D95D2B] rounded-sm"
      >
        Encre
      </button>

      {/* Zone 2: Clean single-line typography navigation */}
      <nav aria-label="Workspace sections" className="flex items-center gap-7 overflow-x-auto">
        {NAV_ITEMS.map((item) => {
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`relative py-4 text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D95D2B] ${
                isActive ? 'text-[#F1EFEA]' : 'text-[#8C93A0] hover:text-[#D5D8DF]'
              }`}
            >
              {item.label}
              {isActive && (
                <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-[#D95D2B]" />
              )}
            </button>
          );
        })}
      </nav>

      {/* Zone 3: Single Primary Action */}
      <div className="shrink-0">
        <button
          type="button"
          onClick={onExportVideo}
          disabled={isExporting}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#D95D2B] hover:bg-[#C45022] disabled:opacity-60 rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white cursor-pointer"
        >
          {isExporting ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span className="font-mono-data">Rendering {exportProgress.percent}%</span>
            </>
          ) : (
            <>
              <Download className="w-3.5 h-3.5" />
              <span>Export MP4</span>
            </>
          )}
        </button>
      </div>
    </header>
  );
};
