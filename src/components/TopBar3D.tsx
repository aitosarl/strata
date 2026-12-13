import React from 'react';
import { Download, HardDrive, Layers, Loader2 } from 'lucide-react';
import type { Export3DProgress } from '../scene3d/videoExport3d';

export type WorkspaceTab3D =
  | 'lookdev'
  | 'stage'
  | 'film'
  | 'moroccan'
  | 'beats'
  | 'json'
  | 'vault';

interface TopBar3DProps {
  activeTab: WorkspaceTab3D;
  onSelectTab: (tab: WorkspaceTab3D) => void;
  onExportVideo: () => void;
  onOpenDrive: () => void;
  onOpenFlowPacks: () => void;
  activeFlowPackName?: string | null;
  exportProgress: Export3DProgress | null;
}

const NAV_TABS: Array<{ id: WorkspaceTab3D; label: string }> = [
  { id: 'lookdev', label: 'Look-Dev Ph 1–5' },
  { id: 'stage', label: 'Stage' },
  { id: 'film', label: 'Film Studio' },
  { id: 'moroccan', label: 'Moroccan Kitchen' },
  { id: 'beats', label: 'Beat Sheet' },
  { id: 'json', label: 'JSON Spec' },
  { id: 'vault', label: 'Vault & QC' },
];

export const TopBar3D: React.FC<TopBar3DProps> = ({
  activeTab,
  onSelectTab,
  onExportVideo,
  onOpenDrive,
  onOpenFlowPacks,
  activeFlowPackName,
  exportProgress,
}) => {
  const isExporting = exportProgress !== null && exportProgress.phase !== 'done';

  return (
    <header className="h-14 shrink-0 border-b border-[#252B36] bg-[#131720] px-6 flex items-center justify-between gap-6 z-20">
      {/* Zone 1: Single-element brand wordmark */}
      <button
        type="button"
        onClick={() => onSelectTab('stage')}
        className="font-display text-2xl font-bold tracking-tight text-[#F3F0E8] hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E58A32] rounded-sm"
      >
        Encre 3D
      </button>

      {/* Zone 2: Clean single-line navigation links */}
      <nav aria-label="Workspace sections" className="flex items-center gap-5">
        {NAV_TABS.map((item) => {
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`relative py-4 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E58A32] ${
                isActive ? 'text-[#F3F0E8]' : 'text-[#8C96A8] hover:text-[#D9DFE9]'
              }`}
            >
              {item.label}
              {isActive && (
                <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-[#E58A32]" />
              )}
            </button>
          );
        })}
      </nav>

      {/* Zone 3: Offline Flow Packs, Cloud Sync & Primary Export */}
      <div className="flex items-center gap-2.5 shrink-0">
        <button
          type="button"
          onClick={onOpenFlowPacks}
          title={activeFlowPackName ? `Active Flow Pack: ${activeFlowPackName}` : 'Import Google Flow Scene Packs'}
          className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E58A32] ${
            activeFlowPackName
              ? 'text-[#F3F0E8] bg-[#221D15] border-[#E89B3C]'
              : 'text-[#D9DFE9] bg-[#1B2230] hover:bg-[#242D3F] border-[#2D3648]'
          }`}
        >
          <Layers className="w-3.5 h-3.5 text-[#E89B3C]" />
          <span className="max-w-[110px] truncate">{activeFlowPackName || 'Flow Packs'}</span>
        </button>

        <button
          type="button"
          onClick={onOpenDrive}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#D9DFE9] bg-[#1B2230] hover:bg-[#242D3F] border border-[#2D3648] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E58A32]"
        >
          <HardDrive className="w-3.5 h-3.5 text-[#E89B3C]" />
          <span>Drive</span>
        </button>

        <button
          type="button"
          onClick={onExportVideo}
          disabled={isExporting}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#11141B] bg-[#E89B3C] hover:bg-[#F3AA4B] disabled:opacity-60 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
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
