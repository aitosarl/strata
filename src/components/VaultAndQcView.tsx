import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  BookOpen,
  Box,
  CheckCircle2,
  Download,
  Play,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  Wrench,
  XCircle,
} from 'lucide-react';
import type {
  ChannelPreset,
  EnvironmentArchetype,
  LearnedFixRule,
  LearnedRuleScope,
  LogicCheckerReport,
  SceneAssetManifest,
  SceneInspectorOverrides,
  StyleMode,
  StyleOverrideState,
  UniversalTimeline,
} from '../types/story3d';
import { STYLE_MODE_LIST } from '../styles/styleRegistry';
import {
  deleteSceneAsset,
  exportSceneVaultManifestJson,
  listSceneAssets,
  saveSceneAsset,
} from '../vault/sceneAssetVault';
import {
  deleteLearnedRule,
  exportLearnedMemoryJson,
  listAllLearnedRules,
  recordLearnedRule,
} from '../vault/learnedMemory';
import {
  listRegisteredGlbAssets,
  registerGlbAsset,
  type RegisteredGlbAsset,
} from '../assets/assetLoader';
import {
  resolveBeatLighting,
  resolveBeatVfx,
  resolveBeatWeather,
} from '../scene3d/sceneConfigResolvers';
import {
  CHANNEL_LIST,
  resolveEffectiveChannelConfig,
} from '../scene3d/channelPresets';
import { findBeatIndexAtTime } from '../data/scriptLibrary';
import {
  assembleScriptToTimeline,
  type AssembleScriptResult,
} from '../compiler/sceneAssembler';
import type { ChannelId } from '../types/story3d';
import { isStylePluginEnabled, resolvePluginId } from '../styles/stylePlugin';
import {
  DEFAULT_LINEUP_CHARACTER_SPEC,
  renderCharacterLineupSheet,
  runCharacterStyleQAGates,
  type CharacterStyleAuditReport,
} from '../engine/characterStyleQa';
import { actorPlacementToCharacterSpec } from '../scene3d/characterStyleSystem';

interface VaultAndQcViewProps {
  timeline: UniversalTimeline;
  currentTime: number;
  activeChannel: ChannelPreset;
  styleOverride: StyleOverrideState;
  sceneOverrides: SceneInspectorOverrides;
  logicReport: LogicCheckerReport;
  getCharacterStyleAudit?: () => CharacterStyleAuditReport | null;
  onSelectChannel?: (id: ChannelId) => void;
  onRefreshLogicCheck: () => void;
  onAutoFixTimeline: () => void;
  onLoadVaultScene: (sceneId: string, preserveStyle: boolean) => void;
  onSpawnGlbProp: (assetId: string) => void;
  onApplyAssembledResult: (result: AssembleScriptResult, jumpToStage?: boolean) => void;
  onJumpToStage: () => void;
}

type VaultSubTab = 'assembler' | 'qc' | 'lineup' | 'vault' | 'memory' | 'glb';

const SAMPLE_SCRIPTS: Array<{
  id: string;
  label: string;
  title: string;
  text: string;
}> = [
  {
    id: 'corridor_thriller',
    label: 'Corridor Thriller',
    title: 'Hallway Signal — 02:14 AM',
    text: [
      'A hooded courier enters the dim stone corridor holding a briefcase as rain taps the high grates.',
      'Halfway down the narrow hall, the detective confronts the courier beside stacked supply crates.',
      'A sudden flash hits the arched hallway exit as the courier sprints past the steel pillars.',
    ].join('\n'),
  },
  {
    id: 'boardroom_briefing',
    label: 'Briefing Room',
    title: 'The War Room Ledger',
    text: [
      'Inside the paneled briefing room, the executive stands beside a wooden desk and stacked dossiers.',
      'An investigator enters the chamber and challenges the glowing wall display with proof.',
      'Tension locks the room as both figures hold their ground beneath the warm brass sconces.',
    ].join('\n'),
  },
  {
    id: 'street_chase',
    label: 'Midnight Street Chase',
    title: 'Rain Avenue Pursuit',
    text: [
      'On a rain-slick downtown street under cast-iron streetlamps, a lone courier checks his watch.',
      'Across the cobbled avenue, a shadow figure steps out from beside a brick storefront and steel bollard.',
      'Out on the open highland ridge at dawn, a weathered scout surveys the distant valley trail.',
    ].join('\n'),
  },
];

const RULE_SCOPES: LearnedRuleScope[] = ['camera', 'grounding', 'style', 'caption', 'scene'];
const ENV_OPTIONS: Array<EnvironmentArchetype | 'any'> = [
  'any',
  'european_quay',
  'metro_overpass',
  'desert_ruins',
  'studio_plaza',
  'corridor',
  'room',
  'street',
  'outdoor_ground',
];

function triggerJsonDownload(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}

export const VaultAndQcView: React.FC<VaultAndQcViewProps> = ({
  timeline,
  currentTime,
  activeChannel,
  styleOverride,
  sceneOverrides,
  logicReport,
  getCharacterStyleAudit,
  onSelectChannel,
  onRefreshLogicCheck,
  onAutoFixTimeline,
  onLoadVaultScene,
  onSpawnGlbProp,
  onApplyAssembledResult,
  onJumpToStage,
}) => {
  const [subTab, setSubTab] = useState<VaultSubTab>('assembler');
  const [vaultRefresh, setVaultRefresh] = useState(0);
  const [memoryRefresh, setMemoryRefresh] = useState(0);
  const [glbRefresh, setGlbRefresh] = useState(0);
  const [auditRefresh, setAuditRefresh] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);

  // Script-to-Scene Assembler State
  const [scriptTitle, setScriptTitle] = useState<string>(SAMPLE_SCRIPTS[0].title);
  const [rawScript, setRawScript] = useState<string>(SAMPLE_SCRIPTS[0].text);
  const [assemblerChannelId, setAssemblerChannelId] = useState<ChannelId>(activeChannel.id);
  const [assemblerStyleMode, setAssemblerStyleMode] = useState<StyleMode>(
    styleOverride.enabled ? styleOverride.styleMode : activeChannel.styleMode
  );
  const [autoVaultOnPass, setAutoVaultOnPass] = useState<boolean>(true);
  const [assembledResult, setAssembledResult] = useState<AssembleScriptResult | null>(null);

  // Vault Save Form
  const [saveSceneId, setSaveSceneId] = useState('');
  const [saveSceneName, setSaveSceneName] = useState('');
  const [saveSceneTags, setSaveSceneTags] = useState('verified, grounded');
  const [vaultSearch, setVaultSearch] = useState('');
  const [preserveStyleOnLoad, setPreserveStyleOnLoad] = useState(false);

  // Learned Memory Form
  const [ruleScope, setRuleScope] = useState<LearnedRuleScope>('camera');
  const [ruleStyleMode, setRuleStyleMode] = useState<StyleMode | 'any'>('any');
  const [ruleSceneType, setRuleSceneType] = useState<EnvironmentArchetype | 'any'>('any');
  const [ruleCondition, setRuleCondition] = useState('');
  const [ruleFixAction, setRuleFixAction] = useState('');
  const [ruleSource, setRuleSource] = useState(`${timeline.id} / qc-pass`);
  const [memoryScopeFilter, setMemoryScopeFilter] = useState<LearnedRuleScope | 'all'>('all');

  // GLB Asset Registration Form
  const [glbAssetId, setGlbAssetId] = useState('');
  const [glbAssetUrl, setGlbAssetUrl] = useState('');
  const [glbKind, setGlbKind] = useState<'prop' | 'actor' | 'environment'>('prop');

  const effective = useMemo(
    () => resolveEffectiveChannelConfig(activeChannel, styleOverride),
    [activeChannel, styleOverride]
  );

  const activeBeatIdx = Math.max(0, findBeatIndexAtTime(timeline, currentTime));
  const activeBeat = timeline.timeline[activeBeatIdx] ?? timeline.timeline[0];

  const vaultScenes: SceneAssetManifest[] = useMemo(
    () => listSceneAssets(vaultSearch.trim() ? { search: vaultSearch.trim() } : undefined),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [vaultRefresh, vaultSearch]
  );

  const learnedRules: LearnedFixRule[] = useMemo(() => {
    const all = listAllLearnedRules();
    if (memoryScopeFilter === 'all') return all;
    return all.filter((r) => r.scope === memoryScopeFilter);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [memoryRefresh, memoryScopeFilter]);

  const glbAssets: RegisteredGlbAsset[] = useMemo(
    () => listRegisteredGlbAssets(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [glbRefresh]
  );

  const enabledChannels = useMemo(
    () => CHANNEL_LIST.filter((c) => isStylePluginEnabled(c.id)),
    []
  );
  const enabledStyleModes = useMemo(
    () => STYLE_MODE_LIST.filter((m) => isStylePluginEnabled(resolvePluginId(m.id))),
    []
  );

  const lineupSpec = useMemo(() => {
    const firstActor = activeBeat?.actors[0];
    return firstActor
      ? actorPlacementToCharacterSpec(firstActor, timeline.seed)
      : DEFAULT_LINEUP_CHARACTER_SPEC;
  }, [activeBeat, timeline.seed]);

  const characterQa = useMemo(() => {
    if (subTab !== 'lineup' && subTab !== 'qc') return null;
    return runCharacterStyleQAGates(lineupSpec);
  }, [subTab, lineupSpec]);

  const lineupSheet = useMemo(() => {
    if (subTab !== 'lineup') return null;
    return renderCharacterLineupSheet(lineupSpec);
  }, [subTab, lineupSpec]);

  const liveCharacterAudit = useMemo(() => {
    if (subTab !== 'lineup' && subTab !== 'qc') return null;
    return getCharacterStyleAudit?.() ?? null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subTab, activeChannel.id, styleOverride, currentTime, auditRefresh, getCharacterStyleAudit]);

  const flashNotice = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(null), 3200);
  };

  const handleSaveCurrentScene = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeBeat) return;
    const rawId =
      saveSceneId.trim() || `${activeBeat.environment}_${effective.styleMode}_${Date.now().toString(36).slice(-4)}`;
    const manifest = saveSceneAsset(rawId, {
      name: saveSceneName.trim() || `${activeBeat.title} (${activeBeat.environment})`,
      description:
        activeBeat.creativeIntent ||
        `Grounded ${activeBeat.environment} staging captured from ${timeline.title}.`,
      channelId: activeChannel.id,
      styleMode: effective.styleMode,
      environment: activeBeat.environment,
      tags: saveSceneTags
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
      actors: JSON.parse(JSON.stringify(activeBeat.actors)),
      props: JSON.parse(JSON.stringify(activeBeat.props)),
      cameraStart: JSON.parse(JSON.stringify(activeBeat.cameraStart)),
      cameraEnd: JSON.parse(JSON.stringify(activeBeat.cameraEnd)),
      fov: activeBeat.fov,
      fovEnd: activeBeat.fovEnd ?? activeBeat.fov,
      lighting: resolveBeatLighting(activeChannel, activeBeat, sceneOverrides),
      weather: resolveBeatWeather(activeChannel, activeBeat, sceneOverrides),
      vfx: resolveBeatVfx(activeBeat, sceneOverrides),
      creativeIntent: activeBeat.creativeIntent,
      verified: logicReport.passed,
    });
    setSaveSceneId('');
    setSaveSceneName('');
    setVaultRefresh((n) => n + 1);
    onRefreshLogicCheck();
    flashNotice(`Saved "${manifest.sceneId}" to Scene Asset Vault.`);
  };

  const handleRecordRule = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ruleCondition.trim() || !ruleFixAction.trim()) return;
    const saved = recordLearnedRule({
      scope: ruleScope,
      styleMode: ruleStyleMode,
      sceneType: ruleSceneType,
      condition: ruleCondition,
      fixAction: ruleFixAction,
      sourceBeatOrVideo: ruleSource || `${timeline.id} / ${activeBeat?.id ?? 'beat-1'}`,
      verified: true,
    });
    setRuleCondition('');
    setRuleFixAction('');
    setMemoryRefresh((n) => n + 1);
    onRefreshLogicCheck();
    flashNotice(`Recorded verified rule "${saved.ruleId}" to Learned Fix Memory.`);
  };

  const handleRegisterGlbUrl = (e: React.FormEvent) => {
    e.preventDefault();
    if (!glbAssetId.trim() || !glbAssetUrl.trim()) return;
    const entry = registerGlbAsset(glbAssetId.trim(), glbAssetUrl.trim(), glbKind);
    setGlbAssetId('');
    setGlbAssetUrl('');
    setGlbRefresh((n) => n + 1);
    flashNotice(`Registered .glb asset "${entry.assetId}" (auto y=0 ground-snapped).`);
  };

  const handleUploadLocalGlb = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const objectUrl = URL.createObjectURL(file);
    const id = file.name.replace(/\.(glb|gltf)$/i, '').replace(/[^a-zA-Z0-9_-]+/g, '_');
    const entry = registerGlbAsset(id, objectUrl, glbKind, file.name);
    setGlbRefresh((n) => n + 1);
    flashNotice(`Loaded local GLB "${entry.assetId}" into Asset Loader library.`);
    e.target.value = '';
  };

  const handleRunAssembler = (e: React.FormEvent) => {
    e.preventDefault();
    if (!rawScript.trim()) return;
    const result = assembleScriptToTimeline(rawScript, {
      title: scriptTitle.trim() || 'Assembled 3D Script',
      channelId: assemblerChannelId,
      styleMode: assemblerStyleMode,
      autoVaultOnPass,
    });
    setAssembledResult(result);
    setVaultRefresh((n) => n + 1);
    onRefreshLogicCheck();
    flashNotice(
      `Assembled ${result.specs.length} grounded beat(s) — ${
        result.logicReport.passed ? 'QC PASSED' : `${result.logicReport.blockingCount} issue(s)`
      } · ${result.reusedVaultScenes.length} reused · ${result.autoVaultedScenes.length} auto-vaulted.`
    );
  };

  const handleExportAntigravityBundle = () => {
    const bundle = {
      schema: 'encre3d.antigravity_handoff.v1',
      exportedAt: new Date().toISOString(),
      channelId: activeChannel.id,
      styleMode: effective.styleMode,
      materialType: effective.profile.materialType,
      logicChecker: logicReport,
      timeline,
      appliedLearnedRules: logicReport.appliedLearnedRules,
      matchedVaultScenes: logicReport.matchedVaultScenes.map((s) => s.sceneId),
      registeredGlbAssets: glbAssets,
    };
    triggerJsonDownload(
      `${timeline.id}-antigravity-handoff.json`,
      JSON.stringify(bundle, null, 2)
    );
    flashNotice('Exported Antigravity handoff bundle JSON.');
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-[#0F131C] px-6 py-6 text-[#E6EBF3]">
      <div className="max-w-6xl mx-auto space-y-5">
        {/* Header Bar */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#232A37] pb-4">
          <div>
            <h1 className="font-display text-2xl font-bold text-[#F3F0E8] tracking-tight">
              Pre-Render QC, Scene Vault & Learned Memory
            </h1>
            <p className="text-xs text-[#8C96A8] mt-1">
              5-Rule Logic Checker · Reusable Grounded Scene Vault · Persistent Fix Memory · GLB Asset Loader · Live <code className="font-mono-data text-[#E89B3C]">window.EngineAgentAPI</code>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onRefreshLogicCheck}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#161C27] hover:bg-[#212A3A] border border-[#2B3445] text-xs cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Re-Run Logic Check</span>
            </button>
            <button
              type="button"
              onClick={handleExportAntigravityBundle}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-[#E89B3C] hover:bg-[#F3AA4B] text-[#10141D] text-xs font-semibold cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Antigravity Handoff JSON</span>
            </button>
          </div>
        </div>

        {notice && (
          <div className="px-3.5 py-2 rounded-md bg-[#1B2638] border border-[#E89B3C] text-xs text-[#F5E7C9]">
            {notice}
          </div>
        )}

        {/* Sub-navigation Tabs */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSubTab('assembler')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-md border text-xs font-medium cursor-pointer ${
              subTab === 'assembler'
                ? 'bg-[#1D2534] text-[#F3F0E8] border-[#E89B3C]'
                : 'bg-[#141A25] text-[#9AA5B8] border-[#252C38] hover:text-[#F3F0E8]'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 text-[#E89B3C]" />
            <span>Script Assembler</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('qc')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-md border text-xs font-medium cursor-pointer ${
              subTab === 'qc'
                ? 'bg-[#1D2534] text-[#F3F0E8] border-[#E89B3C]'
                : 'bg-[#141A25] text-[#9AA5B8] border-[#252C38] hover:text-[#F3F0E8]'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5 text-[#E89B3C]" />
            <span>
              Logic Checker ({logicReport.passed ? 'PASS' : `${logicReport.blockingCount} FAIL`})
            </span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('lineup')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-md border text-xs font-medium cursor-pointer ${
              subTab === 'lineup'
                ? 'bg-[#1D2534] text-[#F3F0E8] border-[#E89B3C]'
                : 'bg-[#141A25] text-[#9AA5B8] border-[#252C38] hover:text-[#F3F0E8]'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 text-[#FF2D95]" />
            <span>Character Lineup &amp; Style Audit</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('vault')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-md border text-xs font-medium cursor-pointer ${
              subTab === 'vault'
                ? 'bg-[#1D2534] text-[#F3F0E8] border-[#E89B3C]'
                : 'bg-[#141A25] text-[#9AA5B8] border-[#252C38] hover:text-[#F3F0E8]'
            }`}
          >
            <Archive className="w-3.5 h-3.5 text-[#E89B3C]" />
            <span>Scene Asset Vault ({vaultScenes.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('memory')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-md border text-xs font-medium cursor-pointer ${
              subTab === 'memory'
                ? 'bg-[#1D2534] text-[#F3F0E8] border-[#E89B3C]'
                : 'bg-[#141A25] text-[#9AA5B8] border-[#252C38] hover:text-[#F3F0E8]'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5 text-[#E89B3C]" />
            <span>Learned Fix Memory ({learnedRules.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('glb')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-md border text-xs font-medium cursor-pointer ${
              subTab === 'glb'
                ? 'bg-[#1D2534] text-[#F3F0E8] border-[#E89B3C]'
                : 'bg-[#141A25] text-[#9AA5B8] border-[#252C38] hover:text-[#F3F0E8]'
            }`}
          >
            <Box className="w-3.5 h-3.5 text-[#E89B3C]" />
            <span>GLB Asset Loader ({glbAssets.length})</span>
          </button>
        </div>

        {/* ================================================================= */}
        {/* 0. DETERMINISTIC SCRIPT-TO-SCENE ASSEMBLER PANEL */}
        {/* ================================================================= */}
        {subTab === 'assembler' && (
          <div className="space-y-4 text-xs">
            <form
              onSubmit={handleRunAssembler}
              className="bg-[#141A25] border border-[#252D3D] rounded-md p-4 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-sm font-semibold text-[#F3F0E8]">
                    Deterministic Script-to-Scene Assembler
                  </div>
                  <div className="text-[11px] text-[#8C96A8] mt-0.5">
                    1. Extract SceneSpec · 2. Vault / Local GLB / Poly.Pizza + Learned Memory Lookup · 3. Modular Shell &amp; y=0 Anchor Placement · 4. Auto-Vault on Pass
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {SAMPLE_SCRIPTS.map((sample) => (
                    <button
                      key={sample.id}
                      type="button"
                      onClick={() => {
                        setScriptTitle(sample.title);
                        setRawScript(sample.text);
                      }}
                      className="px-2.5 py-1 rounded bg-[#1A2130] hover:bg-[#242E42] border border-[#2E384C] text-[11px] text-[#C5CEDE] cursor-pointer"
                    >
                      {sample.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <label className="space-y-1">
                  <span className="text-[#8C96A8]">Script Title</span>
                  <input
                    type="text"
                    value={scriptTitle}
                    onChange={(e) => setScriptTitle(e.target.value)}
                    placeholder="Untitled Scene Sequence"
                    className="w-full bg-[#0D1119] border border-[#2A3343] rounded px-2.5 py-1.5 text-[#F3F0E8]"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[#8C96A8]">Channel Preset</span>
                  <select
                    value={assemblerChannelId}
                    onChange={(e) => {
                      const nextCh = e.target.value as ChannelId;
                      setAssemblerChannelId(nextCh);
                      const found = CHANNEL_LIST.find((c) => c.id === nextCh);
                      if (found) setAssemblerStyleMode(found.styleMode);
                    }}
                    className="w-full bg-[#0D1119] border border-[#2A3343] rounded px-2 py-1.5 text-[#F3F0E8]"
                  >
                    {enabledChannels.map((ch) => (
                      <option key={ch.id} value={ch.id}>
                        {ch.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-[#8C96A8]">Render Style Mode</span>
                  <select
                    value={assemblerStyleMode}
                    onChange={(e) => setAssemblerStyleMode(e.target.value as StyleMode)}
                    className="w-full bg-[#0D1119] border border-[#2A3343] rounded px-2 py-1.5 text-[#F3F0E8]"
                  >
                    {enabledStyleModes.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label} ({m.id})
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-[#8C96A8]">
                  Script Beats (one beat per line — keywords deterministically map to corridor, room, street, or outdoor_ground shells, actors, props, lighting &amp; weather)
                </span>
                <textarea
                  rows={4}
                  value={rawScript}
                  onChange={(e) => setRawScript(e.target.value)}
                  placeholder="Enter one beat per line..."
                  className="w-full bg-[#0D1119] border border-[#2A3343] rounded px-3 py-2 text-[#F3F0E8] font-mono-data text-xs leading-relaxed"
                />
              </label>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <label className="inline-flex items-center gap-2 text-xs text-[#C5CEDE] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoVaultOnPass}
                    onChange={(e) => setAutoVaultOnPass(e.target.checked)}
                  />
                  <span>Auto-Vault newly verified scenes into Scene Asset Vault on QC Pass</span>
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded bg-[#E89B3C] hover:bg-[#F3AA4B] text-[#10141D] font-semibold cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Assemble 3D Scene</span>
                  </button>
                  {assembledResult && (
                    <button
                      type="button"
                      onClick={() => onApplyAssembledResult(assembledResult, true)}
                      className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded bg-emerald-500 hover:bg-emerald-400 text-[#0B1218] font-semibold cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5" />
                      <span>Load &amp; Play on Stage</span>
                    </button>
                  )}
                </div>
              </div>
            </form>

            {assembledResult && (
              <div className="space-y-4">
                {/* Summary KPI Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="bg-[#141A25] border border-[#242C3A] rounded-md p-3">
                    <div className="text-[11px] text-[#8C96A8]">Logic Checker</div>
                    <div
                      className={`text-base font-bold mt-1 ${
                        assembledResult.logicReport.passed ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {assembledResult.logicReport.passed
                        ? 'PASS (y=0 Grounded)'
                        : `${assembledResult.logicReport.blockingCount} BLOCKED`}
                    </div>
                  </div>
                  <div className="bg-[#141A25] border border-[#242C3A] rounded-md p-3">
                    <div className="text-[11px] text-[#8C96A8]">Compiled Beats</div>
                    <div className="text-base font-mono-data font-bold text-[#F3F0E8] mt-1">
                      {assembledResult.specs.length} SceneSpec(s)
                    </div>
                  </div>
                  <div className="bg-[#141A25] border border-[#242C3A] rounded-md p-3">
                    <div className="text-[11px] text-[#8C96A8]">Vault Reused / Auto-Vaulted</div>
                    <div className="text-base font-mono-data font-bold text-[#E89B3C] mt-1">
                      {assembledResult.reusedVaultScenes.length} / {assembledResult.autoVaultedScenes.length}
                    </div>
                  </div>
                  <div className="bg-[#141A25] border border-[#242C3A] rounded-md p-3">
                    <div className="text-[11px] text-[#8C96A8]">Learned Rules Applied</div>
                    <div className="text-base font-mono-data font-bold text-sky-300 mt-1">
                      {assembledResult.appliedLearnedRules.length}
                    </div>
                  </div>
                </div>

                {/* Per-Beat SceneSpec Cards */}
                <div className="space-y-2.5">
                  {assembledResult.specs.map((spec, idx) => (
                    <div
                      key={spec.beatId}
                      className="bg-[#141A25] border border-[#242C3A] rounded-md p-3.5 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono-data text-[11px] px-2 py-0.5 rounded bg-[#1B2638] text-[#E89B3C] border border-[#2C3E5A]">
                            BEAT {idx + 1} · {spec.startSec.toFixed(1)}s–{spec.endSec.toFixed(1)}s
                          </span>
                          <span className="font-semibold text-[#F3F0E8]">{spec.title}</span>
                          <span className="font-mono-data text-[11px] text-emerald-300">
                            shell:{spec.archetype} ({spec.dimensions.width}×{spec.dimensions.height}×{spec.dimensions.depth}m)
                          </span>
                        </div>
                        <span className="font-mono-data text-[11px] text-[#8C96A8]">
                          {spec.reusedVaultSceneId
                            ? `Reused Vault: ${spec.reusedVaultSceneId}`
                            : 'New Modular Assembly'}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-3 gap-2 text-[11px]">
                        <div className="bg-[#0E131B] border border-[#222A39] rounded p-2 space-y-1">
                          <div className="text-[#8C96A8] font-medium">Grounded Actors (y=0)</div>
                          {spec.actors.map((a) => (
                            <div key={a.id} className="font-mono-data text-[#E6EBF3]">
                              {a.archetype} @ {a.anchorName} [{a.startPos.join(', ')}] · {a.assetRef.source}
                            </div>
                          ))}
                        </div>
                        <div className="bg-[#0E131B] border border-[#222A39] rounded p-2 space-y-1">
                          <div className="text-[#8C96A8] font-medium">Anchored Props (Sightline Safe)</div>
                          {spec.props.map((p) => (
                            <div key={p.id} className="font-mono-data text-[#E6EBF3]">
                              {p.kind} @ {p.anchorName} [{p.pos.join(', ')}] · {p.assetRef.source}
                            </div>
                          ))}
                        </div>
                        <div className="bg-[#0E131B] border border-[#222A39] rounded p-2 space-y-1">
                          <div className="text-[#8C96A8] font-medium">Look, Weather &amp; Captions</div>
                          <div className="font-mono-data text-[#E6EBF3]">
                            style:{spec.styleMode} · weather:{spec.weather.particleType} ({spec.weather.atmosphereMood}) · key:{spec.lighting.keyColor}
                          </div>
                          <div className="text-[#E89B3C]">
                            {spec.caption.join(' / ')}
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Asset-First Resolution Log */}
                {assembledResult.assetLookupLog.length > 0 && (
                  <div className="bg-[#131822] border border-[#242C3A] rounded-md p-3.5 space-y-1.5">
                    <div className="font-semibold text-[#F3F0E8]">
                      Vault / Local GLB / Poly.Pizza Asset Resolution Trace
                    </div>
                    <div className="max-h-40 overflow-y-auto space-y-1 font-mono-data text-[11px]">
                      {assembledResult.assetLookupLog.map((entry, idx) => (
                        <div key={`${entry.beatId}-${entry.item}-${idx}`} className="text-[#9AA5B8]">
                          <span className="text-[#E89B3C]">[{entry.source}]</span>{' '}
                          <span className="text-[#F3F0E8]">{entry.beatId}</span> · {entry.item} —{' '}
                          {entry.detail}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* ================================================================= */}
        {/* 1. LOGIC CHECKER PANEL */}
        {/* ================================================================= */}
        {subTab === 'qc' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div className="bg-[#141A25] border border-[#242C3A] rounded-md p-3.5">
                <div className="text-[11px] text-[#8C96A8]">Pre-Render Status</div>
                <div
                  className={`text-lg font-bold mt-1 ${
                    logicReport.passed ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {logicReport.passed ? 'READY TO RENDER' : 'BLOCKED BY ERRORS'}
                </div>
              </div>
              <div className="bg-[#141A25] border border-[#242C3A] rounded-md p-3.5">
                <div className="text-[11px] text-[#8C96A8]">Passing Checks</div>
                <div className="text-lg font-mono-data font-bold text-[#F3F0E8] mt-1">
                  {logicReport.passCount}
                </div>
              </div>
              <div className="bg-[#141A25] border border-[#242C3A] rounded-md p-3.5">
                <div className="text-[11px] text-[#8C96A8]">Matched Vault Sets</div>
                <div className="text-lg font-mono-data font-bold text-[#E89B3C] mt-1">
                  {logicReport.matchedVaultScenes.length}
                </div>
              </div>
              <div className="bg-[#141A25] border border-[#242C3A] rounded-md p-3.5">
                <div className="text-[11px] text-[#8C96A8]">Attached Learned Rules</div>
                <div className="text-lg font-mono-data font-bold text-sky-300 mt-1">
                  {logicReport.appliedLearnedRules.length}
                </div>
              </div>
            </div>

            {(logicReport.blockingCount > 0 || logicReport.warningCount > 0) && (
              <div className="flex flex-wrap items-center justify-between gap-3 bg-[#1A202E] border border-[#3A455C] rounded-md px-4 py-3 text-xs">
                <span>
                  Found {logicReport.blockingCount} blocking issue(s) and {logicReport.warningCount}{' '}
                  warning(s). Auto-Fix snaps grounded y=0 bounds, reflows overlaps, clamps captions to
                  2–4 words, and fills missing Creative-Intent lines.
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onAutoFixTimeline();
                    flashNotice('Applied deterministic Auto-Fix across timeline beats.');
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#E89B3C] hover:bg-[#F3AA4B] text-[#10141D] font-semibold cursor-pointer"
                >
                  <Wrench className="w-3.5 h-3.5" />
                  <span>Auto-Fix Safe Issues</span>
                </button>
              </div>
            )}

            <div className="space-y-2">
              {logicReport.checks.map((item) => (
                <div
                  key={item.id}
                  className="flex items-start gap-3 p-3.5 rounded-md bg-[#141A25] border border-[#242C3A]"
                >
                  {item.severity === 'pass' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  ) : item.severity === 'warn' ? (
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  ) : (
                    <XCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  )}
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-mono-data text-[11px] text-[#E89B3C]">
                        CHECK {item.checkNumber} · {item.category}
                      </span>
                      <span className="font-semibold text-[#F3F0E8]">{item.title}</span>
                    </div>
                    <p className="text-xs text-[#9AA5B8] mt-1">{item.detail}</p>
                  </div>
                </div>
              ))}
            </div>

            {/* Active Learned Rules Attached to Current Plan */}
            {logicReport.appliedLearnedRules.length > 0 && (
              <div className="bg-[#131822] border border-[#242C3A] rounded-md p-4 space-y-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#F3F0E8]">
                  <Sparkles className="w-3.5 h-3.5 text-[#E89B3C]" />
                  <span>Check 5 — Active Learned Rules Injected Into Current Beat Plan</span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  {logicReport.appliedLearnedRules.map((rule) => (
                    <div
                      key={rule.ruleId}
                      className="p-2.5 rounded bg-[#0E131B] border border-[#232B3A] text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono-data text-[11px] text-[#E89B3C]">
                          [{rule.scope}] {rule.ruleId}
                        </span>
                        <span className="text-[10px] text-[#7F8B9F]">{rule.sourceBeatOrVideo}</span>
                      </div>
                      <div className="text-[#C5CEDE]">{rule.fixAction}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* ================================================================= */}
        {/* 1B. CHARACTER LINEUP & CHARACTER STYLE AUDIT PANEL */}
        {/* ================================================================= */}
        {subTab === 'lineup' && (
          <div className="space-y-4 text-xs">
            {/* 4 Character QA Gates */}
            {characterQa && (
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                {characterQa.gates.map((gate) => (
                  <div
                    key={gate.metric}
                    className="bg-[#141A25] border border-[#242C3A] rounded-md p-3 space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono-data text-[11px] text-[#8C96A8]">
                        {gate.metric}
                      </span>
                      <span
                        className={`font-mono-data text-[10px] px-1.5 py-0.5 rounded ${
                          gate.pass
                            ? 'bg-emerald-950/70 text-emerald-300 border border-emerald-800'
                            : 'bg-rose-950/70 text-rose-300 border border-rose-800'
                        }`}
                      >
                        {gate.pass ? 'PASS' : 'FAIL'}
                      </span>
                    </div>
                    <div className="text-base font-mono-data font-bold text-[#F3F0E8]">
                      {gate.value}{' '}
                      <span className="text-[11px] font-normal text-[#7F8B9F]">
                        (min {gate.threshold})
                      </span>
                    </div>
                    <div className="text-[11px] text-[#9AA5B8] leading-snug">{gate.detail}</div>
                  </div>
                ))}
              </div>
            )}

            {/* 12-Style Character Lineup Composite Sheet */}
            {lineupSheet && (
              <div className="bg-[#141A25] border border-[#242C3A] rounded-md p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-[#F3F0E8]">
                      Character Lineup — Same CharacterSpec ({lineupSpec.id} · {lineupSpec.role}) Across All 12 Styles
                    </div>
                    <div className="text-[11px] text-[#8C96A8] mt-0.5">
                      Fixed pose &amp; fixed lighting · Proves geometry builder, proportions, outline rules, shading model, and palette remap per style
                    </div>
                  </div>
                  {lineupSheet.dataUrl && (
                    <a
                      href={lineupSheet.dataUrl}
                      download={`character-lineup-${lineupSpec.id}.png`}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#E89B3C] hover:bg-[#F3AA4B] text-[#10141D] font-semibold"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Download Lineup PNG</span>
                    </a>
                  )}
                </div>

                {lineupSheet.dataUrl && (
                  <div className="rounded border border-[#263042] bg-[#0C1018] p-2 overflow-x-auto">
                    <img
                      src={lineupSheet.dataUrl}
                      alt="12-Style Character Lineup"
                      className="mx-auto max-w-full h-auto block"
                    />
                  </div>
                )}

                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2">
                  {lineupSheet.cards.map((card) => (
                    <button
                      key={card.styleId}
                      type="button"
                      onClick={() => {
                        if (onSelectChannel && card.styleId in CHANNEL_LIST.reduce<Record<string, boolean>>((acc, c) => { acc[c.id] = true; return acc; }, {})) {
                          onSelectChannel(card.styleId as ChannelId);
                          setAuditRefresh((n) => n + 1);
                          flashNotice(`Switched live stage to "${card.label}" (${card.styleId}).`);
                        }
                      }}
                      className={`text-left p-2 rounded border transition-colors cursor-pointer ${
                        activeChannel.id === card.styleId
                          ? 'bg-[#1D2534] border-[#E89B3C]'
                          : 'bg-[#0E131B] border-[#242C3A] hover:border-[#3D4B63]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1 mb-1">
                        <span className="font-mono-data text-[10px] text-[#E89B3C] truncate">
                          {card.styleId}
                        </span>
                        <div className="flex items-center gap-0.5 shrink-0">
                          {card.swatches.map((hex, idx) => (
                            <span
                              key={idx}
                              className="w-2.5 h-2 rounded-[1px]"
                              style={{ backgroundColor: hex }}
                            />
                          ))}
                        </div>
                      </div>
                      <div className="text-[11px] font-semibold text-[#F3F0E8] truncate">
                        {card.label}
                      </div>
                      <div className="font-mono-data text-[10px] text-[#8C96A8] truncate">
                        {card.geometryBuilder} · {card.shadingModel} · {card.headRatio}h
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Live Stage Character Style Audit Table */}
            <div className="bg-[#141A25] border border-[#242C3A] rounded-md p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-sm font-semibold text-[#F3F0E8]">
                    Character Style Audit (Live Stage Actors)
                  </div>
                  <div className="text-[11px] text-[#8C96A8]">
                    {liveCharacterAudit
                      ? `Expected styleId="${liveCharacterAudit.expectedStyleId}" · ${liveCharacterAudit.totalActors} actor(s) · ${liveCharacterAudit.totalMeshes} mesh(es) · ${liveCharacterAudit.mismatchedMeshes} mismatch(es) (${Math.round(liveCharacterAudit.matchRatio * 100)}% match)`
                      : 'Open Stage tab once to populate live Three.js actor meshes.'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setAuditRefresh((n) => n + 1)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#1A2130] hover:bg-[#242E42] border border-[#2E384C] text-[#C5CEDE] cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Refresh Audit</span>
                </button>
              </div>

              {liveCharacterAudit && liveCharacterAudit.rows.length > 0 && (
                <div className="max-h-64 overflow-y-auto border border-[#222B3B] rounded">
                  <table className="w-full text-left font-mono-data text-[11px]">
                    <thead className="bg-[#0E131B] text-[#8C96A8] sticky top-0">
                      <tr>
                        <th className="px-2.5 py-1.5">Actor</th>
                        <th className="px-2.5 py-1.5">Mesh</th>
                        <th className="px-2.5 py-1.5">styleId</th>
                        <th className="px-2.5 py-1.5">Material</th>
                        <th className="px-2.5 py-1.5">Role</th>
                        <th className="px-2.5 py-1.5">GeoHash</th>
                        <th className="px-2.5 py-1.5">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1E2634]">
                      {liveCharacterAudit.rows.map((row, idx) => (
                        <tr key={`${row.actorId}-${row.meshName}-${idx}`} className="bg-[#121822]">
                          <td className="px-2.5 py-1 text-[#F3F0E8]">{row.actorId}</td>
                          <td className="px-2.5 py-1 text-[#C5CEDE]">{row.meshName}</td>
                          <td className="px-2.5 py-1 text-[#E89B3C]">{row.styleId}</td>
                          <td className="px-2.5 py-1 text-[#9AA5B8]">{row.materialType}</td>
                          <td className="px-2.5 py-1 text-[#9AA5B8]">{row.paletteRole}</td>
                          <td className="px-2.5 py-1 text-[#7F8B9F]">{row.geometryHash}</td>
                          <td className="px-2.5 py-1">
                            <span
                              className={
                                row.matchesStyle ? 'text-emerald-400' : 'text-rose-400 font-bold'
                              }
                            >
                              {row.matchesStyle ? 'MATCH' : 'MISMATCH'}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ================================================================= */}
        {/* 2. SCENE ASSET VAULT PANEL */}
        {/* ================================================================= */}
        {subTab === 'vault' && (
          <div className="space-y-4">
            {/* Save Current Beat / Scene to Vault */}
            <form
              onSubmit={handleSaveCurrentScene}
              className="bg-[#141A25] border border-[#252D3D] rounded-md p-4 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#F3F0E8]">
                  Save Active Scene ({activeBeat?.environment} · {effective.styleMode}) to Vault
                </span>
                <span className="text-[11px] text-[#8C96A8] font-mono-data">
                  /vault/scenes/&lt;scene_id&gt;/manifest.json
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 text-xs">
                <input
                  type="text"
                  value={saveSceneId}
                  onChange={(e) => setSaveSceneId(e.target.value)}
                  placeholder="scene_id (e.g. noir_quay_v2)"
                  className="bg-[#0D1119] border border-[#2A3343] rounded px-2.5 py-1.5 text-[#F3F0E8]"
                />
                <input
                  type="text"
                  value={saveSceneName}
                  onChange={(e) => setSaveSceneName(e.target.value)}
                  placeholder="Display Name"
                  className="bg-[#0D1119] border border-[#2A3343] rounded px-2.5 py-1.5 text-[#F3F0E8]"
                />
                <input
                  type="text"
                  value={saveSceneTags}
                  onChange={(e) => setSaveSceneTags(e.target.value)}
                  placeholder="tags (comma separated)"
                  className="bg-[#0D1119] border border-[#2A3343] rounded px-2.5 py-1.5 text-[#F3F0E8]"
                />
                <button
                  type="submit"
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded bg-[#E89B3C] hover:bg-[#F3AA4B] text-[#10141D] font-semibold cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Save Scene Snapshot</span>
                </button>
              </div>
            </form>

            {/* Filter & Reuse Toggle */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <input
                type="text"
                value={vaultSearch}
                onChange={(e) => setVaultSearch(e.target.value)}
                placeholder="Filter vault by tag, environment, or sceneId..."
                className="w-full sm:w-80 bg-[#141A25] border border-[#283142] rounded px-3 py-1.5 text-xs text-[#F3F0E8]"
              />
              <label className="inline-flex items-center gap-2 text-xs text-[#C5CEDE] cursor-pointer">
                <input
                  type="checkbox"
                  checked={preserveStyleOnLoad}
                  onChange={(e) => setPreserveStyleOnLoad(e.target.checked)}
                />
                <span>Keep my current styleMode when loading a Vault scene</span>
              </label>
            </div>

            {/* Vault Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {vaultScenes.map((scene) => (
                <div
                  key={scene.sceneId}
                  className="bg-[#141A25] border border-[#242C3A] rounded-md p-4 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-semibold text-[#F3F0E8]">{scene.name}</div>
                      <div className="font-mono-data text-[11px] text-[#E89B3C]">
                        {scene.sceneId} · {scene.environment} · {scene.styleMode}
                      </div>
                    </div>
                    <span className="font-mono-data text-[10px] px-2 py-0.5 rounded bg-[#1B2638] text-emerald-300 border border-[#2C3E5A]">
                      y=0 Verified
                    </span>
                  </div>
                  <p className="text-xs text-[#9AA5B8]">{scene.description}</p>
                  <div className="text-[11px] text-[#7F8B9F] font-mono-data">
                    {scene.actors.length} actor(s) · {scene.props.length} prop(s) · Tags:{' '}
                    {scene.tags.join(', ')}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        onLoadVaultScene(scene.sceneId, preserveStyleOnLoad);
                        onJumpToStage();
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#E89B3C] hover:bg-[#F3AA4B] text-[#10141D] text-xs font-semibold cursor-pointer"
                    >
                      <Play className="w-3 h-3" />
                      <span>Load Into Active Beat</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const json = exportSceneVaultManifestJson(scene.sceneId);
                        if (json) triggerJsonDownload(`${scene.sceneId}-manifest.json`, json);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-[#1A2130] hover:bg-[#242E42] border border-[#2E384C] text-xs text-[#C5CEDE] cursor-pointer"
                    >
                      <Download className="w-3 h-3" />
                      <span>manifest.json</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        deleteSceneAsset(scene.sceneId);
                        setVaultRefresh((n) => n + 1);
                        onRefreshLogicCheck();
                      }}
                      className="ml-auto p-1.5 rounded bg-[#1A2130] hover:bg-rose-950/60 border border-[#2E384C] text-[#9AA5B8] hover:text-rose-300 cursor-pointer"
                      title="Delete from vault"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ================================================================= */}
        {/* 3. LEARNED FIX MEMORY PANEL */}
        {/* ================================================================= */}
        {subTab === 'memory' && (
          <div className="space-y-4">
            <form
              onSubmit={handleRecordRule}
              className="bg-[#141A25] border border-[#252D3D] rounded-md p-4 space-y-3 text-xs"
            >
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[#F3F0E8]">
                  Record New Verified Fix Rule (/vault/learned_memory.json)
                </span>
                <button
                  type="button"
                  onClick={() => triggerJsonDownload('learned_memory.json', exportLearnedMemoryJson())}
                  className="inline-flex items-center gap-1 text-[#E89B3C] hover:underline cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export learned_memory.json</span>
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <label className="space-y-1">
                  <span className="text-[#8C96A8]">Scope</span>
                  <select
                    value={ruleScope}
                    onChange={(e) => setRuleScope(e.target.value as LearnedRuleScope)}
                    className="w-full bg-[#0D1119] border border-[#2A3343] rounded px-2 py-1.5 text-[#F3F0E8]"
                  >
                    {RULE_SCOPES.map((sc) => (
                      <option key={sc} value={sc}>
                        {sc}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-[#8C96A8]">Style Mode</span>
                  <select
                    value={ruleStyleMode}
                    onChange={(e) => setRuleStyleMode(e.target.value as StyleMode | 'any')}
                    className="w-full bg-[#0D1119] border border-[#2A3343] rounded px-2 py-1.5 text-[#F3F0E8]"
                  >
                    <option value="any">any</option>
                    {STYLE_MODE_LIST.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.id}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-[#8C96A8]">Scene Type</span>
                  <select
                    value={ruleSceneType}
                    onChange={(e) =>
                      setRuleSceneType(e.target.value as EnvironmentArchetype | 'any')
                    }
                    className="w-full bg-[#0D1119] border border-[#2A3343] rounded px-2 py-1.5 text-[#F3F0E8]"
                  >
                    {ENV_OPTIONS.map((env) => (
                      <option key={env} value={env}>
                        {env}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <input
                  type="text"
                  required
                  value={ruleCondition}
                  onChange={(e) => setRuleCondition(e.target.value)}
                  placeholder="Condition (when does this defect happen?)"
                  className="bg-[#0D1119] border border-[#2A3343] rounded px-2.5 py-1.5 text-[#F3F0E8]"
                />
                <input
                  type="text"
                  required
                  value={ruleFixAction}
                  onChange={(e) => setRuleFixAction(e.target.value)}
                  placeholder="Verified Fix Action (applied before next generation)"
                  className="bg-[#0D1119] border border-[#2A3343] rounded px-2.5 py-1.5 text-[#F3F0E8]"
                />
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={ruleSource}
                    onChange={(e) => setRuleSource(e.target.value)}
                    placeholder="Source beat/video"
                    className="flex-1 bg-[#0D1119] border border-[#2A3343] rounded px-2.5 py-1.5 text-[#F3F0E8]"
                  />
                  <button
                    type="submit"
                    className="px-3 py-1.5 rounded bg-[#E89B3C] hover:bg-[#F3AA4B] text-[#10141D] font-semibold whitespace-nowrap cursor-pointer"
                  >
                    Record Rule
                  </button>
                </div>
              </div>
            </form>

            {/* Filter by scope */}
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              {(['all', ...RULE_SCOPES] as const).map((sc) => (
                <button
                  key={sc}
                  type="button"
                  onClick={() => setMemoryScopeFilter(sc)}
                  className={`px-2.5 py-1 rounded border cursor-pointer ${
                    memoryScopeFilter === sc
                      ? 'bg-[#E89B3C] text-[#10141D] border-[#E89B3C] font-semibold'
                      : 'bg-[#141A25] text-[#C5CEDE] border-[#252D3D]'
                  }`}
                >
                  {sc}
                </button>
              ))}
            </div>

            <div className="space-y-2">
              {learnedRules.map((rule) => (
                <div
                  key={rule.ruleId}
                  className="p-3.5 rounded-md bg-[#141A25] border border-[#242C3A] flex items-start justify-between gap-3 text-xs"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 font-mono-data text-[11px]">
                      <span className="text-[#E89B3C] font-semibold">[{rule.scope}]</span>
                      <span className="text-[#F3F0E8]">{rule.ruleId}</span>
                      <span className="text-[#7F8B9F]">
                        style:{rule.styleMode ?? 'any'} · scene:{rule.sceneType ?? 'any'} · src:
                        {rule.sourceBeatOrVideo}
                      </span>
                    </div>
                    <div className="text-[#9AA5B8]">
                      <span className="text-[#C5CEDE] font-medium">When:</span> {rule.condition}
                    </div>
                    <div className="text-[#E6EBF3]">
                      <span className="text-emerald-400 font-medium">Fix:</span> {rule.fixAction}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      deleteLearnedRule(rule.ruleId);
                      setMemoryRefresh((n) => n + 1);
                      onRefreshLogicCheck();
                    }}
                    className="p-1.5 rounded bg-[#1A2130] hover:bg-rose-950/60 border border-[#2E384C] text-[#9AA5B8] hover:text-rose-300 cursor-pointer shrink-0"
                    title="Delete rule"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ================================================================= */}
        {/* 4. REAL .GLB ASSET & RIG LOADER PANEL */}
        {/* ================================================================= */}
        {subTab === 'glb' && (
          <div className="space-y-4 text-xs">
            <div className="bg-[#141A25] border border-[#252D3D] rounded-md p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-[#F3F0E8]">
                  GLB-First Asset & Rig Loader (Automatic Box3 y = 0 Ground Snapping)
                </span>
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#1D283A] hover:bg-[#27364F] border border-[#384A69] text-[#F3F0E8] cursor-pointer">
                  <Upload className="w-3.5 h-3.5 text-[#E89B3C]" />
                  <span>Upload Local .glb / .gltf</span>
                  <input
                    type="file"
                    accept=".glb,.gltf"
                    onChange={handleUploadLocalGlb}
                    className="hidden"
                  />
                </label>
              </div>
              <p className="text-[#8C96A8]">
                Any actor or prop referencing a registered `.glb` asset loads the real 3D model first,
                snaps its bottom bounding box strictly to <code className="font-mono-data">y = 0.00</code>,
                adds a contact shadow, and falls back cleanly to composite articulated rigs if unavailable.
              </p>
              <form
                onSubmit={handleRegisterGlbUrl}
                className="grid grid-cols-1 sm:grid-cols-4 gap-2.5"
              >
                <input
                  type="text"
                  required
                  value={glbAssetId}
                  onChange={(e) => setGlbAssetId(e.target.value)}
                  placeholder="Asset ID (e.g. vintage_car)"
                  className="bg-[#0D1119] border border-[#2A3343] rounded px-2.5 py-1.5 text-[#F3F0E8]"
                />
                <input
                  type="text"
                  required
                  value={glbAssetUrl}
                  onChange={(e) => setGlbAssetUrl(e.target.value)}
                  placeholder="GLB URL (/models/prop.glb or https://...)"
                  className="bg-[#0D1119] border border-[#2A3343] rounded px-2.5 py-1.5 text-[#F3F0E8]"
                />
                <select
                  value={glbKind}
                  onChange={(e) => setGlbKind(e.target.value as 'prop' | 'actor' | 'environment')}
                  className="bg-[#0D1119] border border-[#2A3343] rounded px-2 py-1.5 text-[#F3F0E8]"
                >
                  <option value="prop">Prop</option>
                  <option value="actor">Actor</option>
                  <option value="environment">Environment</option>
                </select>
                <button
                  type="submit"
                  className="px-3 py-1.5 rounded bg-[#E89B3C] hover:bg-[#F3AA4B] text-[#10141D] font-semibold cursor-pointer"
                >
                  Register GLB URL
                </button>
              </form>
            </div>

            {glbAssets.length === 0 ? (
              <div className="p-6 rounded-md bg-[#141A25] border border-[#242C3A] text-center text-[#8C96A8]">
                No custom `.glb` assets registered yet. Upload a local `.glb` file or register a URL
                above — composite articulated procedural rigs remain active by default.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {glbAssets.map((asset) => (
                  <div
                    key={asset.assetId}
                    className="p-3.5 rounded-md bg-[#141A25] border border-[#242C3A] flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-[#F3F0E8] truncate">{asset.label}</div>
                      <div className="font-mono-data text-[11px] text-[#E89B3C] truncate">
                        {asset.assetId} · {asset.kind}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onSpawnGlbProp(asset.assetId);
                        onJumpToStage();
                      }}
                      className="px-3 py-1.5 rounded bg-[#E89B3C] hover:bg-[#F3AA4B] text-[#10141D] font-semibold whitespace-nowrap cursor-pointer"
                    >
                      Spawn on Beat
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
