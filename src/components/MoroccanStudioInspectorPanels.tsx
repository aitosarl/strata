import React, { useMemo, useState } from 'react';
import {
  BookmarkCheck,
  BookmarkPlus,
  Box,
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  RotateCcw,
  Sun,
  Trash2,
} from 'lucide-react';
import type {
  BeatLightingConfig,
  BeatVfxConfig,
  PropPlacement,
  SceneInspectorOverrides,
  UniversalTimeline,
} from '../types/story3d';
import {
  hexToMoroccanKelvin,
  kelvinToMoroccanKeyHex,
  MOROCCAN_STUDIO_LIGHT_DEFAULTS,
  rigIntensityToRimUi,
  rigIntensityToWarmKeyUi,
  rimUiToRigIntensity,
  warmKeyUiToRigIntensity,
} from '../styles/moroccan-kitchen-stopmo/lighting';
import {
  PREP_SLOT_GRID,
  resolveIngredientTintHex,
} from '../styles/moroccan-kitchen-stopmo/propEngine';
import {
  getDefaultMaterialParamsForPropKind,
  renderSavedPropPreviewDataUrl,
  type SavedMoroccanPropSpec,
} from '../styles/moroccan-kitchen-stopmo/savedPropLibrary';
import { COOKTOP_DIFFUSER_TOP_Y } from '../styles/moroccan-kitchen-stopmo/cooktopBurner';

const PREP_SLOT_OPTIONS: ReadonlyArray<{
  id: string;
  label: string;
  pos: [number, number, number];
}> = [
  { id: 'slot_0_board_mid_left', label: 'Slot 1 · Board Mid-Left', pos: [PREP_SLOT_GRID[0].x, PREP_SLOT_GRID[0].y, PREP_SLOT_GRID[0].z] },
  { id: 'slot_1_board_back_left', label: 'Slot 2 · Board Back-Left', pos: [PREP_SLOT_GRID[1].x, PREP_SLOT_GRID[1].y, PREP_SLOT_GRID[1].z] },
  { id: 'slot_2_board_right', label: 'Slot 3 · Board Right', pos: [PREP_SLOT_GRID[2].x, PREP_SLOT_GRID[2].y, PREP_SLOT_GRID[2].z] },
  { id: 'slot_3_board_back_center', label: 'Slot 4 · Board Back-Center', pos: [PREP_SLOT_GRID[3].x, PREP_SLOT_GRID[3].y, PREP_SLOT_GRID[3].z] },
  { id: 'slot_4_board_front_center', label: 'Slot 5 · Board Front-Center', pos: [PREP_SLOT_GRID[4].x, PREP_SLOT_GRID[4].y, PREP_SLOT_GRID[4].z] },
  { id: 'slot_5_counter_front_right', label: 'Slot 6 · Counter Front-Right', pos: [PREP_SLOT_GRID[5].x, PREP_SLOT_GRID[5].y, PREP_SLOT_GRID[5].z] },
  { id: 'vessel_center', label: 'Vessel Center (Cooktop)', pos: [0, COOKTOP_DIFFUSER_TOP_Y + 0.013, 0] },
];

function detectSlotId(pos: [number, number, number]): string {
  let bestId = 'custom';
  let bestDist = 0.032;
  for (const opt of PREP_SLOT_OPTIONS) {
    const d = Math.hypot(pos[0] - opt.pos[0], pos[2] - opt.pos[2]);
    if (d < bestDist) {
      bestDist = d;
      bestId = opt.id;
    }
  }
  return bestId;
}

export interface MoroccanStudioLightingSectionProps {
  sceneOverrides: SceneInspectorOverrides;
  onUpdateLighting: (patch: Partial<BeatLightingConfig>) => void;
  onUpdateVfx: (patch: Partial<BeatVfxConfig>) => void;
  onResetLighting: () => void;
  defaultOpen?: boolean;
}

/**
 * Collapsible "Studio Lighting" section synced 1-to-1 with the main SceneInspectorOverrides
 * lighting & VFX state (never disconnected duplicates).
 */
export const MoroccanStudioLightingSection: React.FC<MoroccanStudioLightingSectionProps> = ({
  sceneOverrides,
  onUpdateLighting,
  onUpdateVfx,
  onResetLighting,
  defaultOpen = true,
}) => {
  const [open, setOpen] = useState<boolean>(defaultOpen);

  const warmKeyUi = sceneOverrides.lighting.enabled
    ? rigIntensityToWarmKeyUi(sceneOverrides.lighting.config.keyIntensity)
    : MOROCCAN_STUDIO_LIGHT_DEFAULTS.warmKeyUi;

  const kelvin = sceneOverrides.lighting.enabled
    ? hexToMoroccanKelvin(sceneOverrides.lighting.config.keyColor)
    : MOROCCAN_STUDIO_LIGHT_DEFAULTS.kelvin;

  const keyHex = kelvinToMoroccanKeyHex(kelvin);

  const rimUi = sceneOverrides.lighting.enabled
    ? rigIntensityToRimUi(sceneOverrides.lighting.config.rimIntensity)
    : MOROCCAN_STUDIO_LIGHT_DEFAULTS.rimUi;

  const bokehBlurPct = sceneOverrides.vfx.enabled
    ? Math.round(Math.max(0, Math.min(1, sceneOverrides.vfx.config.dofBlur ?? 0.75)) * 100)
    : MOROCCAN_STUDIO_LIGHT_DEFAULTS.bokehBlurPct;

  return (
    <div
      data-testid="moroccan-studio-lighting-section"
      className="rounded-lg border border-[#E89B3C]/35 bg-[#0D1119] overflow-hidden"
    >
      <div className="flex items-center justify-between gap-2 px-3 py-2 bg-[#121722] border-b border-[#222938]">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="flex items-center gap-1.5 text-left text-xs font-semibold text-[#F3F0E8] cursor-pointer"
        >
          {open ? (
            <ChevronDown className="w-3.5 h-3.5 text-[#E89B3C]" />
          ) : (
            <ChevronRight className="w-3.5 h-3.5 text-[#E89B3C]" />
          )}
          <Sun className="w-3.5 h-3.5 text-[#E89B3C]" />
          <span>Studio Lighting</span>
          <span className="text-[10px] font-normal text-[#8C96A8]">
            (Linked to Main Stage Rig)
          </span>
        </button>
        <div className="flex items-center gap-2">
          <span
            className="w-3 h-3 rounded-full border border-white/25"
            style={{ backgroundColor: keyHex }}
            title={`Active key color ${keyHex} (${kelvin}K)`}
          />
          <button
            type="button"
            onClick={onResetLighting}
            className="inline-flex items-center gap-1 text-[10px] text-[#9AA4B6] hover:text-white cursor-pointer"
            title="Reset to canonical 3200K Moroccan tabletop rig"
          >
            <RotateCcw className="w-3 h-3" />
            <span>3200K Reset</span>
          </button>
        </div>
      </div>

      {open && (
        <div className="p-2.5 grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-[11px]">
          {/* 1. Warm Key Intensity (0.5–2.0, default 1.2) */}
          <label className="block rounded-md border border-[#232B3A] bg-[#111620] p-2 space-y-1">
            <div className="flex justify-between text-[10px]">
              <span className="font-medium text-[#E6EBF3]">Warm Key Intensity</span>
              <span className="font-mono text-[#F5C580]">{warmKeyUi.toFixed(2)}</span>
            </div>
            <input
              type="range"
              aria-label="Warm Key Intensity"
              data-testid="slider-warm-key-intensity"
              min={0.5}
              max={2.0}
              step={0.05}
              value={warmKeyUi}
              onChange={(e) =>
                onUpdateLighting({
                  keyIntensity: warmKeyUiToRigIntensity(Number(e.target.value)),
                })
              }
              className="w-full h-1.5 accent-[#E89B3C] bg-[#242C3C] rounded-lg cursor-pointer"
            />
          </label>

          {/* 2. Color Warmth / Kelvin (2700K–5500K, default 3200K) */}
          <label className="block rounded-md border border-[#232B3A] bg-[#111620] p-2 space-y-1">
            <div className="flex justify-between items-center text-[10px]">
              <span className="font-medium text-[#E6EBF3]">Color Warmth (Kelvin)</span>
              <span className="inline-flex items-center gap-1 font-mono text-[#F5C580]">
                <span
                  className="w-2.5 h-2.5 rounded-full inline-block border border-white/20"
                  style={{ backgroundColor: keyHex }}
                />
                {kelvin}K
              </span>
            </div>
            <input
              type="range"
              aria-label="Color Warmth Kelvin"
              data-testid="slider-color-warmth-kelvin"
              min={2700}
              max={5500}
              step={50}
              value={kelvin}
              onChange={(e) =>
                onUpdateLighting({
                  keyColor: kelvinToMoroccanKeyHex(Number(e.target.value)),
                })
              }
              className="w-full h-1.5 accent-[#E89B3C] bg-[#242C3C] rounded-lg cursor-pointer"
            />
          </label>

          {/* 3. Rim Light Intensity (0.0–2.0, default 1.0) */}
          <label className="block rounded-md border border-[#232B3A] bg-[#111620] p-2 space-y-1">
            <div className="flex justify-between text-[10px]">
              <span className="font-medium text-[#E6EBF3]">Rim Light Intensity</span>
              <span className="font-mono text-[#F5C580]">{rimUi.toFixed(2)}</span>
            </div>
            <input
              type="range"
              aria-label="Rim Light Intensity"
              data-testid="slider-rim-light-intensity"
              min={0.0}
              max={2.0}
              step={0.05}
              value={rimUi}
              onChange={(e) =>
                onUpdateLighting({
                  rimIntensity: rimUiToRigIntensity(Number(e.target.value)),
                })
              }
              className="w-full h-1.5 accent-[#E89B3C] bg-[#242C3C] rounded-lg cursor-pointer"
            />
          </label>

          {/* 4. Background Bokeh Blur (0%–100%, default 75%) */}
          <label className="block rounded-md border border-[#232B3A] bg-[#111620] p-2 space-y-1">
            <div className="flex justify-between text-[10px]">
              <span className="font-medium text-[#E6EBF3]">Background Bokeh Blur</span>
              <span className="font-mono text-[#F5C580]">{bokehBlurPct}%</span>
            </div>
            <input
              type="range"
              aria-label="Background Bokeh Blur"
              data-testid="slider-background-bokeh-blur"
              min={0}
              max={100}
              step={1}
              value={bokehBlurPct}
              onChange={(e) =>
                onUpdateVfx({
                  dofBlur: Number((Number(e.target.value) / 100).toFixed(2)),
                })
              }
              className="w-full h-1.5 accent-[#E89B3C] bg-[#242C3C] rounded-lg cursor-pointer"
            />
          </label>
        </div>
      )}
    </div>
  );
};

export interface MoroccanScenePropsPanelProps {
  compiledTimeline: UniversalTimeline | null;
  activeBeatIndex: number;
  onUpdateProp: (beatIndex: number, propId: string, patch: Partial<PropPlacement>) => void;
  onJumpToBeat: (startSec: number) => void;
  onSavePropToLibrary: (prop: PropPlacement) => void;
  onQuickCompileCurrentRecipe: () => void;
  onClose: () => void;
}

/**
 * In-tab "Scene Props" inspector listing every prop spawned for the current compiled recipe
 * with live toggles for visibility, scale (0.5x–1.5x), and prep slot position.
 */
export const MoroccanScenePropsPanel: React.FC<MoroccanScenePropsPanelProps> = ({
  compiledTimeline,
  activeBeatIndex,
  onUpdateProp,
  onJumpToBeat,
  onSavePropToLibrary,
  onQuickCompileCurrentRecipe,
  onClose,
}) => {
  const [scope, setScope] = useState<'active' | 'all'>('all');
  const [recentlySavedId, setRecentlySavedId] = useState<string | null>(null);

  const entries = useMemo(() => {
    if (!compiledTimeline) return [];
    const list: Array<{
      beatIndex: number;
      beatTitle: string;
      beatStartSec: number;
      prop: PropPlacement;
    }> = [];
    compiledTimeline.timeline.forEach((beat, bIdx) => {
      if (scope === 'active' && bIdx !== activeBeatIndex) return;
      beat.props.forEach((prop) => {
        list.push({
          beatIndex: bIdx,
          beatTitle: beat.title || `Beat ${bIdx + 1}`,
          beatStartSec: beat.startSec,
          prop,
        });
      });
    });
    return list;
  }, [compiledTimeline, scope, activeBeatIndex]);

  return (
    <div
      data-testid="moroccan-scene-props-panel"
      className="w-full h-full overflow-y-auto rounded-xl border border-[#2A3242] bg-[#131822] p-3.5 shadow-2xl flex flex-col gap-3"
    >
      <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#222938]">
        <div className="flex items-center gap-2">
          <Box className="w-3.5 h-3.5 text-[#E89B3C]" />
          <span className="text-xs font-semibold text-[#F3F0E8]">Scene Props</span>
          {compiledTimeline && (
            <span className="text-[10px] font-mono text-[#9AA4B6]">
              ({entries.length} spawned)
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {compiledTimeline && (
            <div className="inline-flex rounded border border-[#252D3D] bg-[#0D1119] p-0.5 text-[10px]">
              <button
                type="button"
                onClick={() => setScope('active')}
                className={`px-2 py-0.5 rounded cursor-pointer ${
                  scope === 'active'
                    ? 'bg-[#E89B3C] text-[#11141B] font-semibold'
                    : 'text-[#9AA4B6] hover:text-white'
                }`}
              >
                Current Shot
              </button>
              <button
                type="button"
                onClick={() => setScope('all')}
                className={`px-2 py-0.5 rounded cursor-pointer ${
                  scope === 'all'
                    ? 'bg-[#E89B3C] text-[#11141B] font-semibold'
                    : 'text-[#9AA4B6] hover:text-white'
                }`}
              >
                All Shots
              </button>
            </div>
          )}
          <button
            type="button"
            onClick={onClose}
            className="text-[11px] text-[#8C96A8] hover:text-white cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>

      {!compiledTimeline ? (
        <div className="rounded-lg border border-[#252D3D] bg-[#0D1119] p-4 text-center space-y-2.5">
          <div className="text-xs font-medium text-[#F3F0E8]">
            Currently viewing the 45s Kefta &amp; Egg Demo Preset
          </div>
          <div className="text-[11px] text-[#8C96A8]">
            Compile any recipe in Recipe-to-Video to inspect and adjust every spawned prop&apos;s
            visibility, scale (0.5x–1.5x), and prep slot position live.
          </div>
          <button
            type="button"
            onClick={onQuickCompileCurrentRecipe}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold bg-[#E89B3C] hover:bg-[#F3AA4B] text-[#11141B] cursor-pointer"
          >
            <span>Compile Current Recipe Now</span>
          </button>
        </div>
      ) : entries.length === 0 ? (
        <div className="rounded-lg border border-[#252D3D] bg-[#0D1119] p-3 text-[11px] text-[#8C96A8]">
          No dynamic props in this shot. Switch to &ldquo;All Shots&rdquo; to inspect the full recipe.
        </div>
      ) : (
        <div className="space-y-2">
          {entries.map(({ beatIndex, beatTitle, beatStartSec, prop }) => {
            const scaleVal = Math.max(0.5, Math.min(1.5, prop.scale ?? 1.0));
            const currentSlot = detectSlotId(prop.pos);
            const swatchColor =
              prop.tintHex ??
              getDefaultMaterialParamsForPropKind(
                prop.kind,
                prop.ingredientLabel ?? prop.kind,
                prop.foodState
              ).primaryColor ??
              resolveIngredientTintHex(prop.ingredientLabel ?? prop.kind);
            const isActiveBeat = beatIndex === activeBeatIndex;

            return (
              <div
                key={`${beatIndex}-${prop.id}`}
                className={`rounded-lg border p-2.5 space-y-2 transition-colors ${
                  isActiveBeat
                    ? 'border-[#E89B3C]/50 bg-[#171B24]'
                    : 'border-[#232B3A] bg-[#0D1119]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-3 h-3 rounded-sm shrink-0 border border-white/20"
                      style={{ backgroundColor: swatchColor }}
                    />
                    <div className="min-w-0">
                      <div className="text-[11px] font-semibold text-[#F3F0E8] truncate flex items-center gap-1.5">
                        <span>{prop.ingredientLabel || prop.kind.replace(/_/g, ' ')}</span>
                        <span className="text-[9px] font-mono text-[#8C96A8] px-1 py-0.25 rounded bg-[#141A26] border border-[#252E40]">
                          {prop.kind}
                        </span>
                        {prop.savedPropId && (
                          <span className="text-[9px] font-mono text-[#F5C580] px-1 py-0.25 rounded bg-[#272017] border border-[#E89B3C]/40">
                            Library
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => onJumpToBeat(beatStartSec + 0.05)}
                        className="text-[10px] text-[#9AA4B6] hover:text-[#F5C580] cursor-pointer"
                      >
                        {beatTitle} ({beatStartSec.toFixed(1)}s)
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        onSavePropToLibrary(prop);
                        setRecentlySavedId(`${beatIndex}-${prop.id}`);
                        setTimeout(() => setRecentlySavedId(null), 1600);
                      }}
                      title="Save this prop's current spec & scale to the Persistent Saved Prop Library"
                      className="inline-flex items-center gap-1 px-2 py-1 rounded text-[10px] font-medium border border-[#2A3242] bg-[#141A26] text-[#C8D1DF] hover:border-[#E89B3C]/60 hover:text-[#F5C580] cursor-pointer"
                    >
                      {recentlySavedId === `${beatIndex}-${prop.id}` ? (
                        <>
                          <BookmarkCheck className="w-3 h-3 text-[#E89B3C]" />
                          <span>Saved</span>
                        </>
                      ) : (
                        <>
                          <BookmarkPlus className="w-3 h-3" />
                          <span>Save</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      aria-label={prop.hidden ? 'Show prop' : 'Hide prop'}
                      onClick={() =>
                        onUpdateProp(beatIndex, prop.id, { hidden: !prop.hidden })
                      }
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[10px] font-semibold border cursor-pointer ${
                        prop.hidden
                          ? 'border-[#2A3242] bg-[#121722] text-[#7D8799]'
                          : 'border-[#E89B3C]/60 bg-[#272017] text-[#F5C580]'
                      }`}
                    >
                      {prop.hidden ? (
                        <>
                          <EyeOff className="w-3 h-3" />
                          <span>Hidden</span>
                        </>
                      ) : (
                        <>
                          <Eye className="w-3 h-3" />
                          <span>Visible</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* Scale (0.5x–1.5x) + Prep Slot Position */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[10px]">
                  <label className="block space-y-1">
                    <div className="flex justify-between text-[#9AA4B6]">
                      <span>Scale (0.5x–1.5x)</span>
                      <span className="font-mono text-[#F5C580]">{scaleVal.toFixed(2)}x</span>
                    </div>
                    <input
                      type="range"
                      aria-label={`Scale for ${prop.id}`}
                      min={0.5}
                      max={1.5}
                      step={0.05}
                      value={scaleVal}
                      onChange={(e) =>
                        onUpdateProp(beatIndex, prop.id, { scale: Number(e.target.value) })
                      }
                      className="w-full h-1.5 accent-[#E89B3C] bg-[#242C3C] rounded-lg cursor-pointer"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-[#9AA4B6] block">Prep Slot Position</span>
                    <select
                      aria-label={`Prep slot for ${prop.id}`}
                      value={currentSlot}
                      onChange={(e) => {
                        const target = PREP_SLOT_OPTIONS.find((o) => o.id === e.target.value);
                        if (target) {
                          onUpdateProp(beatIndex, prop.id, {
                            pos: [...target.pos] as [number, number, number],
                          });
                        }
                      }}
                      className="w-full rounded border border-[#2A3242] bg-[#121722] px-2 py-1 text-[10px] text-[#E6EBF3] focus:outline-none focus:border-[#E89B3C]"
                    >
                      {currentSlot === 'custom' && (
                        <option value="custom">
                          Custom ({prop.pos[0].toFixed(2)}, {prop.pos[2].toFixed(2)})
                        </option>
                      )}
                      {PREP_SLOT_OPTIONS.map((slot) => (
                        <option key={slot.id} value={slot.id}>
                          {slot.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export interface MoroccanSavedPropsDrawerProps {
  savedProps: SavedMoroccanPropSpec[];
  activePreviewPropId?: string | null;
  activePreviewState?: 'whole' | 'diced' | 'simmering';
  onPreviewPropOnStage?: (
    spec: SavedMoroccanPropSpec,
    foodState?: 'whole' | 'diced' | 'simmering'
  ) => void;
  onClearStagePreview?: () => void;
  onRestoreCatalog50?: () => void;
  onDeleteProp: (id: string) => void;
  onClearAll: () => void;
  onClose: () => void;
}

const CATEGORY_TABS: ReadonlyArray<{
  id:
    | 'all'
    | 'cookware_tools'
    | 'vegetables_aromatics'
    | 'proteins_dairy'
    | 'grains_breads_legumes'
    | 'spices_liquids_garnishes';
  label: string;
}> = [
  { id: 'all', label: 'All' },
  { id: 'cookware_tools', label: 'Cookware (6)' },
  { id: 'vegetables_aromatics', label: 'Vegetables (14)' },
  { id: 'proteins_dairy', label: 'Proteins & Dairy (8)' },
  { id: 'grains_breads_legumes', label: 'Grains & Breads (7)' },
  { id: 'spices_liquids_garnishes', label: 'Spices & Garnishes (15)' },
];

/**
 * Pre-seeded 50-Prop Moroccan Saved Prop Library drawer (`moroccan_saved_props_v1`).
 * Displays a "50 Props Loaded" browser with category filters, synonym search, and
 * 1-click live 3D preview directly on the cedar cutting board or cast-iron burner.
 */
export const MoroccanSavedPropsDrawer: React.FC<MoroccanSavedPropsDrawerProps> = ({
  savedProps,
  activePreviewPropId,
  activePreviewState,
  onPreviewPropOnStage,
  onClearStagePreview,
  onRestoreCatalog50,
  onDeleteProp,
  onClearAll,
  onClose,
}) => {
  const [selectedCategory, setSelectedCategory] =
    useState<(typeof CATEGORY_TABS)[number]['id']>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const previews = useMemo(() => {
    const map: Record<string, string> = {};
    for (const prop of savedProps) {
      map[prop.id] = renderSavedPropPreviewDataUrl(prop);
    }
    return map;
  }, [savedProps]);

  const filteredProps = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return savedProps.filter((spec) => {
      if (selectedCategory !== 'all' && spec.category !== selectedCategory) return false;
      if (!q) return true;
      if (spec.label.toLowerCase().includes(q)) return true;
      if (spec.keyword.toLowerCase().includes(q)) return true;
      if ((spec.aliases ?? []).some((a) => a.toLowerCase().includes(q))) return true;
      if ((spec.geometrySummary ?? '').toLowerCase().includes(q)) return true;
      return false;
    });
  }, [savedProps, selectedCategory, searchQuery]);

  const activeProp =
    savedProps.find((p) => p.id === (activePreviewPropId ?? selectedId)) ?? null;
  const seededCount = savedProps.filter((p) => p.source === 'catalog50').length;

  return (
    <div
      data-testid="moroccan-saved-props-drawer"
      className="w-full h-full overflow-y-auto rounded-xl border border-[#2A3242] bg-[#131822] p-3.5 shadow-2xl flex flex-col gap-2.5"
    >
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#222938]">
        <div className="flex items-center gap-2 flex-wrap">
          <BookmarkCheck className="w-3.5 h-3.5 text-[#E89B3C]" />
          <span className="text-xs font-semibold text-[#F3F0E8]">
            Moroccan Prop Library
          </span>
          <span
            data-testid="moroccan-props-loaded-badge"
            className="text-[10px] font-mono font-semibold text-[#F5C580] px-1.5 py-0.5 rounded bg-[#272017] border border-[#E89B3C]/45"
          >
            {savedProps.length} Props Loaded
          </span>
        </div>
        <div className="flex items-center gap-2">
          {seededCount < 50 && onRestoreCatalog50 && (
            <button
              type="button"
              onClick={onRestoreCatalog50}
              className="text-[10px] text-[#F5C580] hover:text-white cursor-pointer"
            >
              Restore 50 Seeded
            </button>
          )}
          {savedProps.length > 0 && (
            <button
              type="button"
              onClick={onClearAll}
              className="text-[10px] text-[#9AA4B6] hover:text-red-300 cursor-pointer"
            >
              Clear All
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="text-[11px] text-[#8C96A8] hover:text-white cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>

      {/* Search + Category Filter Bar */}
      <div className="flex flex-col gap-2">
        <input
          type="text"
          aria-label="Search 50 Moroccan props or synonym aliases"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder='Search props or aliases (e.g. "aubergine", "maticha", "coriander", "ground beef", "pan")...'
          className="w-full rounded-md border border-[#2A3242] bg-[#0D1119] px-2.5 py-1.5 text-[11px] text-[#F3F0E8] placeholder-[#6E7A8F] focus:outline-none focus:border-[#E89B3C]"
        />
        <div className="flex items-center gap-1 flex-wrap">
          {CATEGORY_TABS.map((tab) => {
            const active = selectedCategory === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSelectedCategory(tab.id)}
                className={`px-2 py-0.5 rounded text-[10px] font-medium border transition-colors cursor-pointer ${
                  active
                    ? 'border-[#E89B3C] bg-[#E89B3C] text-[#11141B] font-semibold'
                    : 'border-[#252D3D] bg-[#0D1119] text-[#9AA4B6] hover:text-white'
                }`}
              >
                {tab.id === 'all' ? `All (${savedProps.length})` : tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Live 3D Stage Prop Preview Inspector */}
      {activeProp && (
        <div
          data-testid="moroccan-live-prop-preview-card"
          className="rounded-lg border border-[#E89B3C]/55 bg-[#15120E] p-2.5 flex items-start gap-3"
        >
          <img
            src={previews[activeProp.id]}
            alt={activeProp.label}
            className="w-16 h-16 rounded-md border border-[#E89B3C]/40 shrink-0 object-cover"
          />
          <div className="flex-1 min-w-0 text-[10px] space-y-1.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="text-xs font-semibold text-[#F5C580] truncate">
                  {activeProp.label}
                </span>
                <span className="text-[9px] font-mono uppercase px-1.5 py-0.5 rounded bg-[#272017] text-[#F5C580] border border-[#E89B3C]/40">
                  Live on {activeProp.previewSurface === 'burner' ? 'Burner' : 'Cedar Board'}
                </span>
              </div>
              {activePreviewPropId && onClearStagePreview && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedId(null);
                    onClearStagePreview();
                  }}
                  className="px-2 py-0.5 rounded text-[10px] font-medium border border-[#2A3242] bg-[#141A26] text-[#D9DFE9] hover:text-white cursor-pointer"
                >
                  Exit Live Preview
                </button>
              )}
            </div>

            {activeProp.geometrySummary && (
              <div className="text-[#D9DFE9]">{activeProp.geometrySummary}</div>
            )}

            {/* State switcher (Whole -> Prepped/Diced -> Cooked/Simmering) */}
            {(activeProp.supportsStates?.length ?? 0) > 1 && onPreviewPropOnStage && (
              <div className="flex items-center gap-1.5 pt-0.5">
                <span className="text-[#9AA4B6]">State:</span>
                {(activeProp.supportsStates ?? ['whole', 'diced', 'simmering']).map((st) => {
                  const isCurrent = (activePreviewState ?? activeProp.foodState) === st;
                  const stateLabel =
                    st === 'whole' ? 'Whole' : st === 'diced' ? 'Prepped / Diced' : 'Cooked / Simmering';
                  return (
                    <button
                      key={st}
                      type="button"
                      onClick={() => onPreviewPropOnStage(activeProp, st)}
                      className={`px-2 py-0.5 rounded text-[10px] font-semibold border cursor-pointer ${
                        isCurrent
                          ? 'bg-[#E89B3C] text-[#11141B] border-[#E89B3C]'
                          : 'bg-[#0D1119] text-[#C8D1DF] border-[#2A3242] hover:border-[#E89B3C]/60'
                      }`}
                    >
                      {stateLabel}
                    </button>
                  );
                })}
              </div>
            )}

            {activeProp.aliases && activeProp.aliases.length > 0 && (
              <div className="text-[9px] text-[#9AA4B6] truncate">
                <span className="text-[#C8D1DF]">Aliases:</span>{' '}
                {activeProp.aliases.slice(0, 8).join(', ')}
              </div>
            )}

            <div className="flex items-center flex-wrap gap-x-3 gap-y-0.5 text-[9px] text-[#C8D1DF] font-mono">
              <span className="inline-flex items-center gap-1">
                <span
                  className="w-2.5 h-2.5 rounded-sm inline-block border border-white/20"
                  style={{ backgroundColor: activeProp.primaryColor }}
                />
                {activeProp.primaryColor}
              </span>
              <span>R {activeProp.roughness.toFixed(2)}</span>
              <span>CC {activeProp.clearcoat.toFixed(2)}</span>
              <span>bump {activeProp.bumpScale.toFixed(4)}</span>
              <span>reused {activeProp.reuseCount}×</span>
            </div>
          </div>
        </div>
      )}

      <div className="text-[10px] text-[#9AA4B6]">
        Click any prop below to preview its live 3D parametric mesh directly on the{' '}
        <span className="text-[#F5C580]">Cedar Cutting Board</span> or{' '}
        <span className="text-[#F5C580]">Cast-Iron Burner</span>. Stored in{' '}
        <span className="font-mono text-[#D9DFE9]">moroccan_saved_props_v1</span> and queried FIRST
        on every recipe compile.
      </div>

      {filteredProps.length === 0 ? (
        <div className="rounded-lg border border-dashed border-[#2A3242] bg-[#0D1119] p-4 text-center text-[11px] text-[#8C96A8] space-y-2">
          <div>No props match &ldquo;{searchQuery}&rdquo;.</div>
          {savedProps.length === 0 && onRestoreCatalog50 && (
            <button
              type="button"
              onClick={onRestoreCatalog50}
              className="px-3 py-1 rounded-md text-xs font-semibold bg-[#E89B3C] text-[#11141B] cursor-pointer"
            >
              Restore 50 Seeded Moroccan Props
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
          {filteredProps.map((spec) => {
            const isLivePreviewed = activePreviewPropId === spec.id;
            return (
              <div
                key={spec.id}
                onClick={() => {
                  setSelectedId(spec.id);
                  onPreviewPropOnStage?.(spec, spec.foodState);
                }}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setSelectedId(spec.id);
                    onPreviewPropOnStage?.(spec, spec.foodState);
                  }
                }}
                className={`rounded-lg border p-2 flex items-center gap-2.5 transition-colors cursor-pointer ${
                  isLivePreviewed
                    ? 'border-[#E89B3C] bg-[#241E15]'
                    : 'border-[#232B3A] bg-[#0D1119] hover:border-[#E89B3C]/55 hover:bg-[#141A26]'
                }`}
              >
                <div className="w-10 h-10 rounded-md overflow-hidden border border-[#2A3242] shrink-0">
                  <img
                    src={previews[spec.id]}
                    alt={spec.label}
                    className="w-full h-full object-cover block"
                  />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] font-semibold text-[#F3F0E8] truncate">
                      {spec.label}
                    </span>
                    <span
                      className={`text-[8px] font-mono uppercase px-1 py-0.25 rounded border shrink-0 ${
                        spec.previewSurface === 'burner'
                          ? 'bg-[#281A14] text-[#F5B076] border-[#E89B3C]/40'
                          : 'bg-[#141C24] text-[#9DC5E8] border-[#2D4359]'
                      }`}
                    >
                      {spec.previewSurface === 'burner' ? 'Burner' : 'Board'}
                    </span>
                  </div>
                  <div className="text-[9px] font-mono text-[#9AA4B6] truncate mt-0.5">
                    {spec.keyword} · {spec.primaryColor} · R{spec.roughness.toFixed(2)}
                  </div>
                  {spec.aliases && spec.aliases.length > 1 && (
                    <div className="text-[9px] text-[#7D8799] truncate">
                      {spec.aliases.slice(0, 4).join(', ')}
                    </div>
                  )}
                </div>
                <div className="flex flex-col items-end gap-1 shrink-0">
                  <span
                    className={`px-1.5 py-0.5 rounded text-[9px] font-semibold border ${
                      isLivePreviewed
                        ? 'bg-[#E89B3C] text-[#11141B] border-[#E89B3C]'
                        : 'border-[#2A3242] bg-[#141A26] text-[#F5C580]'
                    }`}
                  >
                    {isLivePreviewed ? 'On Stage' : 'Preview'}
                  </span>
                  {spec.source !== 'catalog50' && (
                    <button
                      type="button"
                      aria-label={`Delete saved prop ${spec.label}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (selectedId === spec.id) setSelectedId(null);
                        onDeleteProp(spec.id);
                      }}
                      className="inline-flex items-center justify-center p-1 rounded border border-[#2A3242] bg-[#141A26] text-[#9AA4B6] hover:text-red-300 hover:border-red-500/40 cursor-pointer"
                      title="Delete custom saved prop"
                    >
                      <Trash2 className="w-2.5 h-2.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
