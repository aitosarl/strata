import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  Eraser,
  FolderOpen,
  GripVertical,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  FLOW_ROLE_DEFAULTS,
  deleteFlowPack,
  getFlowAssetUrl,
  listFlowPacks,
  sanitizeFlowFilename,
  slugifyFlowPackId,
  uploadFlowPack,
  type FlowLayerAsset,
  type FlowLayerRole,
  type FlowScenePack,
} from '../api/flowPackClient';
import type { FlowClassifiedKind } from '../api/classifyFlowLayer';
import {
  MOOD_SCENE_META,
  extractImagePaletteFingerprint,
  groupFlowItemsIntoScenePacks,
  loadFlowPackMoodMap,
  refreshPackMetadata,
  saveFlowPackMoodTag,
  type AutoGroupedFlowPack,
  type GroupedSceneItem,
} from '../api/groupFlowScenes';
import {
  detectFileHasWhiteCorners,
  removeWhiteBackground,
} from '../api/removeWhiteBg';
import type { SaharaMoodId } from '../styles/sahara-nocturne/moodPresets';

export interface FlowPackImporterModalProps {
  open: boolean;
  onClose: () => void;
  selectedPackId: string | null;
  onSelectPack: (pack: FlowScenePack | null) => void;
}

const ROLE_OPTIONS: Array<{ value: FlowLayerRole; label: string; short: string }> = [
  { value: 'background', label: 'Background (z=-14)', short: 'BG' },
  { value: 'midground', label: 'Midground (z=-5)', short: 'MID' },
  { value: 'hero_cutout', label: 'Hero Cutout (z=0)', short: 'HERO' },
  { value: 'foreground', label: 'Foreground (z=+1.5)', short: 'FG' },
];

const MOOD_OPTIONS: SaharaMoodId[] = [
  'night_campfire',
  'crimson_dusk',
  'ochre_heat',
  'cobalt_dawn',
];

function getRoleBadgeStyle(kind: FlowClassifiedKind, role: FlowLayerRole): { label: string; cls: string } {
  if (kind === 'depth') {
    return { label: 'DEPTH', cls: 'bg-sky-500/20 text-sky-300 border-sky-500/40' };
  }
  if (kind === 'normal') {
    return { label: 'NRM', cls: 'bg-violet-500/20 text-violet-300 border-violet-500/40' };
  }
  switch (role) {
    case 'background':
      return { label: 'BG', cls: 'bg-zinc-700/80 text-zinc-200 border-zinc-600' };
    case 'midground':
      return { label: 'MID', cls: 'bg-amber-500/20 text-amber-300 border-amber-500/40' };
    case 'foreground':
      return { label: 'FG', cls: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40' };
    case 'hero_cutout':
      return { label: 'HERO', cls: 'bg-cyan-500/20 text-cyan-200 border-cyan-500/40' };
  }
}

function makeUniqueSafeName(rawName: string, existingNames: Set<string>): string {
  const baseSafe = sanitizeFlowFilename(rawName);
  if (!existingNames.has(baseSafe)) {
    existingNames.add(baseSafe);
    return baseSafe;
  }
  const dotIdx = baseSafe.lastIndexOf('.');
  const stem = dotIdx > 0 ? baseSafe.slice(0, dotIdx) : baseSafe;
  const ext = dotIdx > 0 ? baseSafe.slice(dotIdx) : '.png';
  let suffix = 2;
  while (existingNames.has(`${stem}-${suffix}${ext}`)) {
    suffix += 1;
  }
  const unique = `${stem}-${suffix}${ext}`;
  existingNames.add(unique);
  return unique;
}

function buildPackUploadPayload(pack: AutoGroupedFlowPack): {
  files: File[];
  layers: FlowLayerAsset[];
} {
  // Preserve exact user-selected layer order and roles — NEVER re-sort or overwrite roles on save.
  const usedNames = new Set<string>();
  const nameMap = new Map<string, string>();

  const normalizedItems = pack.items.map((item) => {
    // If Strip White BG produced a transparent PNG Blob, ensure filename ends in .png
    const preferredRawName = item.processedBlob
      ? item.safeName.replace(/\.(jpe?g|webp|svg)$/i, '.png')
      : item.safeName;
    const safeName = makeUniqueSafeName(preferredRawName, usedNames);
    nameMap.set(item.safeName, safeName);
    return { ...item, safeName };
  });

  const colorLayers = normalizedItems.filter((i) => i.kind === 'layer');
  const layers: FlowLayerAsset[] = colorLayers.map((item, idx) => ({
    id: `${item.role}-${idx + 1}`,
    role: item.role,
    file: item.safeName,
    ...(item.depthFile ? { depthFile: nameMap.get(item.depthFile) ?? item.depthFile } : {}),
    ...(item.normalFile ? { normalFile: nameMap.get(item.normalFile) ?? item.normalFile } : {}),
    zDepth: Number.isFinite(item.zDepth) ? item.zDepth : FLOW_ROLE_DEFAULTS[item.role].zDepth,
    parallaxFactor: Number.isFinite(item.parallaxFactor)
      ? item.parallaxFactor
      : FLOW_ROLE_DEFAULTS[item.role].parallaxFactor,
    scale: Number.isFinite(item.scale) ? item.scale : 1.0,
    offsetX: Number.isFinite(item.offsetX) ? item.offsetX : 0,
    offsetY: Number.isFinite(item.offsetY) ? item.offsetY : 0,
  }));

  // CRITICAL: Always write the stripped transparent PNG Blob (`processedBlob`) when present —
  // never overwrite it with the raw unstripped upload (`rawFile`).
  const files = normalizedItems.map((item) => {
    const sourceBlob: Blob = item.processedBlob ?? item.rawFile ?? item.file;
    const mimeType = item.processedBlob ? 'image/png' : item.rawFile?.type || item.file.type || 'image/png';
    return new File([sourceBlob], item.safeName, { type: mimeType });
  });

  return { files, layers };
}

export const FlowPackImporterModal: React.FC<FlowPackImporterModalProps> = ({
  open,
  onClose,
  selectedPackId,
  onSelectPack,
}) => {
  const [savedPacks, setSavedPacks] = useState<FlowScenePack[]>([]);
  const [savedMoodMap, setSavedMoodMap] = useState<Record<string, SaharaMoodId>>(() =>
    loadFlowPackMoodMap()
  );
  const [loadingList, setLoadingList] = useState(false);

  const [groupedPacks, setGroupedPacks] = useState<AutoGroupedFlowPack[]>([]);
  const [expandedTuning, setExpandedTuning] = useState<Record<string, boolean>>({});
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);

  // Drag-and-drop state for moving a layer thumbnail between scene pack cards
  const [dragPayload, setDragPayload] = useState<{ fromGroupId: string; itemUid: string } | null>(
    null
  );
  const [dropTargetGroupId, setDropTargetGroupId] = useState<string | null>(null);

  const [isUploadingAll, setIsUploadingAll] = useState(false);
  const [uploadingGroupId, setUploadingGroupId] = useState<string | null>(null);
  const [uploadProgressLabel, setUploadProgressLabel] = useState<string | null>(null);
  const [deletingPackId, setDeletingPackId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Edge-safe white-background auto-detection & per-layer removal state
  const [whiteCornerMap, setWhiteCornerMap] = useState<Record<string, boolean>>({});
  const [clearInnerHolesMap, setClearInnerHolesMap] = useState<Record<string, boolean>>({});
  const [strippingUidMap, setStrippingUidMap] = useState<Record<string, boolean>>({});
  const [originalFileMap, setOriginalFileMap] = useState<Record<string, File>>({});
  const [strippingGroupId, setStrippingGroupId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const previewUrlsRef = useRef<Set<string>>(new Set());

  const revokeAllPreviewUrls = useCallback(() => {
    for (const url of previewUrlsRef.current) {
      URL.revokeObjectURL(url);
    }
    previewUrlsRef.current.clear();
  }, []);

  useEffect(() => {
    return () => {
      revokeAllPreviewUrls();
    };
  }, [revokeAllPreviewUrls]);

  const refreshSavedPacks = useCallback(async (signal?: AbortSignal) => {
    setLoadingList(true);
    try {
      const packs = await listFlowPacks(signal);
      setSavedPacks(packs);
      setSavedMoodMap(loadFlowPackMoodMap());
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setErrorMsg(err instanceof Error ? err.message : 'Failed to load saved Flow packs.');
      }
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setErrorMsg(null);
    setSuccessMsg(null);
    void refreshSavedPacks(controller.signal);
    return () => controller.abort();
  }, [open, refreshSavedPacks]);

  const totalStagedItems = useMemo(
    () => groupedPacks.reduce((acc, p) => acc + p.items.length, 0),
    [groupedPacks]
  );

  const validPackCount = useMemo(
    () =>
      groupedPacks.filter((p) => p.items.some((item) => item.kind === 'layer')).length,
    [groupedPacks]
  );

  /**
   * Analyzes incoming PNG/WebP/JPEG/SVG files via 32x32 `<canvas>` palette fingerprinting,
   * combines with any already-staged items, and auto-clusters everything into Scene Packs
   * with strict Z-order and Sahara Nocturne Mood tags.
   */
  const addFiles = useCallback(
    async (fileList: FileList | File[]) => {
      const incoming = Array.from(fileList).filter(
        (file) =>
          /\.(png|webp|jpe?g|svg)$/i.test(file.name) ||
          file.type.startsWith('image/')
      );
      if (incoming.length === 0) {
        setErrorMsg('Drop PNG, WebP, JPEG, or SVG files exported from Google Flow.');
        return;
      }

      setErrorMsg(null);
      setSuccessMsg(null);
      setIsAnalyzing(true);

      try {
        const existingItems = groupedPacks.flatMap((p) => p.items);
        const usedNames = new Set(existingItems.map((i) => i.safeName));

        const analyzedNew = await Promise.all(
          incoming.map(async (file, idx) => {
            const safeName = makeUniqueSafeName(file.name, usedNames);
            const previewUrl = URL.createObjectURL(file);
            previewUrlsRef.current.add(previewUrl);
            const [fingerprint, whiteCheck] = await Promise.all([
              extractImagePaletteFingerprint(file),
              detectFileHasWhiteCorners(file),
            ]);
            const defaults = FLOW_ROLE_DEFAULTS.background;
            const uid = `${Date.now().toString(36)}-${idx}-${Math.random().toString(36).slice(2, 7)}`;

            return {
              uid,
              rawFile: file,
              processedBlob: undefined as Blob | undefined,
              file,
              safeName,
              previewUrl,
              zDepth: defaults.zDepth,
              parallaxFactor: defaults.parallaxFactor,
              scale: 1.0,
              offsetX: 0,
              offsetY: 0,
              depthFile: '',
              normalFile: '',
              fingerprint,
              hasWhiteCorners: whiteCheck.hasWhiteCorners,
            };
          })
        );

        setWhiteCornerMap((prev) => {
          const next = { ...prev };
          for (const entry of analyzedNew) {
            next[entry.uid] = entry.hasWhiteCorners;
          }
          return next;
        });

        const combinedRaw = [
          ...existingItems.map((item) => ({
            uid: item.uid,
            rawFile: item.rawFile,
            processedBlob: item.processedBlob,
            file: item.file,
            safeName: item.safeName,
            previewUrl: item.previewUrl,
            zDepth: item.zDepth,
            parallaxFactor: item.parallaxFactor,
            scale: item.scale,
            offsetX: item.offsetX,
            offsetY: item.offsetY,
            depthFile: item.depthFile,
            normalFile: item.normalFile,
            fingerprint: item.fingerprint,
          })),
          ...analyzedNew.map(({ hasWhiteCorners: _ignore, ...rest }) => rest),
        ];

        const nextPacks = groupFlowItemsIntoScenePacks(combinedRaw);
        setGroupedPacks(nextPacks);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Failed to analyze dropped images.');
      } finally {
        setIsAnalyzing(false);
      }
    },
    [groupedPacks]
  );

  const handleDropZoneDrop = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      setIsDraggingFiles(false);
      // Ignore internal thumbnail drag-and-drop events
      if (e.dataTransfer.types.includes('application/x-flow-item')) return;
      if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        void addFiles(e.dataTransfer.files);
      }
    },
    [addFiles]
  );

  const handleClearBatch = useCallback(() => {
    revokeAllPreviewUrls();
    setGroupedPacks([]);
    setExpandedTuning({});
    setWhiteCornerMap({});
    setClearInnerHolesMap({});
    setStrippingUidMap({});
    setOriginalFileMap({});
    setErrorMsg(null);
    setSuccessMsg(null);
  }, [revokeAllPreviewUrls]);

  const handleReclusterAll = useCallback(() => {
    const allItems = groupedPacks.flatMap((p) => p.items);
    if (allItems.length === 0) return;
    const raw = allItems.map((item) => ({
      uid: item.uid,
      rawFile: item.rawFile,
      processedBlob: item.processedBlob,
      file: item.file,
      safeName: item.safeName,
      previewUrl: item.previewUrl,
      zDepth: item.zDepth,
      parallaxFactor: item.parallaxFactor,
      scale: item.scale,
      offsetX: item.offsetX,
      offsetY: item.offsetY,
      depthFile: item.depthFile,
      normalFile: item.normalFile,
      fingerprint: item.fingerprint,
    }));
    setGroupedPacks(groupFlowItemsIntoScenePacks(raw));
    setSuccessMsg('Re-clustered all layers by palette similarity.');
  }, [groupedPacks]);

  const handleSortByMoodOrder = useCallback(() => {
    setGroupedPacks((prev) =>
      [...prev].sort(
        (a, b) => MOOD_SCENE_META[a.mood.moodId].order - MOOD_SCENE_META[b.mood.moodId].order
      )
    );
  }, []);

  const handleReorderPack = useCallback((groupId: string, direction: -1 | 1) => {
    setGroupedPacks((prev) => {
      const idx = prev.findIndex((p) => p.groupId === groupId);
      if (idx < 0) return prev;
      const target = idx + direction;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(idx, 1);
      next.splice(target, 0, moved);
      return next;
    });
  }, []);

  const handleAddEmptyPack = useCallback(() => {
    const meta = MOOD_SCENE_META.night_campfire;
    const nextPack: AutoGroupedFlowPack = {
      groupId: `group-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      name: `Custom_Scene_${groupedPacks.length + 1}`,
      aspectRatio: '9:16',
      mood: {
        moodId: 'night_campfire',
        sceneName: meta.sceneName,
        label: meta.label,
        badgeColor: meta.badgeColor,
        confidence: 1,
      },
      swatches: ['#0B1226', '#1D3557', '#4EE2FF'],
      items: [],
    };
    setGroupedPacks((prev) => [...prev, nextPack]);
  }, [groupedPacks.length]);

  const handleRemovePack = useCallback((groupId: string) => {
    setGroupedPacks((prev) => {
      const target = prev.find((p) => p.groupId === groupId);
      if (target) {
        for (const item of target.items) {
          URL.revokeObjectURL(item.previewUrl);
          previewUrlsRef.current.delete(item.previewUrl);
        }
      }
      return prev.filter((p) => p.groupId !== groupId);
    });
  }, []);

  const handleUpdatePackField = useCallback(
    (
      groupId: string,
      patch: Partial<Pick<AutoGroupedFlowPack, 'name' | 'aspectRatio'>>
    ) => {
      setGroupedPacks((prev) =>
        prev.map((p) => (p.groupId === groupId ? { ...p, ...patch } : p))
      );
    },
    []
  );

  const handleChangePackMood = useCallback((groupId: string, moodId: SaharaMoodId) => {
    const meta = MOOD_SCENE_META[moodId];
    setGroupedPacks((prev) =>
      prev.map((p) => {
        if (p.groupId !== groupId) return p;
        const isAutoMoodName = Object.values(MOOD_SCENE_META).some((m) =>
          p.name.startsWith(m.sceneName)
        );
        return {
          ...p,
          name: isAutoMoodName ? meta.sceneName : p.name,
          mood: {
            moodId,
            sceneName: meta.sceneName,
            label: meta.label,
            badgeColor: meta.badgeColor,
            confidence: 1,
          },
        };
      })
    );
  }, []);

  /** Moves a thumbnail item from one Scene Pack card to another, enforcing strict Z-order & metadata refresh. */
  const handleMoveItemBetweenPacks = useCallback(
    (fromGroupId: string, toGroupId: string, itemUid: string) => {
      if (fromGroupId === toGroupId) return;
      setGroupedPacks((prev) => {
        const sourcePack = prev.find((p) => p.groupId === fromGroupId);
        const movedItem = sourcePack?.items.find((i) => i.uid === itemUid);
        if (!sourcePack || !movedItem) return prev;

        return prev
          .map((pack) => {
            if (pack.groupId === fromGroupId) {
              const remaining = pack.items.filter((i) => i.uid !== itemUid);
              if (remaining.length === 0) return { ...pack, items: [] };
              return refreshPackMetadata({ ...pack, items: remaining }, true);
            }
            if (pack.groupId === toGroupId) {
              const updatedItems = [...pack.items, { ...movedItem, similarityScore: 1 }];
              return refreshPackMetadata({ ...pack, items: updatedItems }, pack.items.length > 0);
            }
            return pack;
          })
          .filter((pack) => pack.items.length > 0 || pack.groupId === toGroupId);
      });
    },
    []
  );

  const handleRemoveItem = useCallback((groupId: string, itemUid: string) => {
    setGroupedPacks((prev) =>
      prev
        .map((pack) => {
          if (pack.groupId !== groupId) return pack;
          const target = pack.items.find((i) => i.uid === itemUid);
          if (target) {
            URL.revokeObjectURL(target.previewUrl);
            previewUrlsRef.current.delete(target.previewUrl);
          }
          const remaining = pack.items.filter((i) => i.uid !== itemUid);
          if (remaining.length === 0) return { ...pack, items: [] };
          return refreshPackMetadata({ ...pack, items: remaining }, true);
        })
        .filter((pack) => pack.items.length > 0)
    );
  }, []);

  const handleUpdateItem = useCallback(
    (groupId: string, itemUid: string, patch: Partial<GroupedSceneItem>) => {
      setGroupedPacks((prev) =>
        prev.map((pack) => {
          if (pack.groupId !== groupId) return pack;
          const nextItems = pack.items.map((item) => {
            if (item.uid !== itemUid) return item;
            const merged = { ...item, ...patch };
            if (patch.role && patch.role !== item.role) {
              const defaults = FLOW_ROLE_DEFAULTS[patch.role];
              merged.zDepth = defaults.zDepth;
              merged.parallaxFactor = defaults.parallaxFactor;
            }
            return merged;
          });
          // Preserve exact user layer order — never re-sort when changing roles
          return { ...pack, items: nextItems };
        })
      );
    },
    []
  );

  /** Runs edge-safe BFS white-background removal (+ optional inner holes) on a single layer. */
  const handleStripItemWhiteBg = useCallback(
    async (groupId: string, item: GroupedSceneItem) => {
      const sourceFile = originalFileMap[item.uid] ?? item.rawFile ?? item.file;
      const clearInnerHoles = Boolean(clearInnerHolesMap[item.uid]);
      setStrippingUidMap((prev) => ({ ...prev, [item.uid]: true }));
      setErrorMsg(null);

      try {
        const cleanedFile = await removeWhiteBackground(sourceFile, {
          clearInnerHoles,
          featherRadiusPx: 1.5,
        });
        // Store transparent PNG as an explicit processedBlob so Save always writes it (never rawFile)
        const processedBlob = new Blob([await cleanedFile.arrayBuffer()], { type: 'image/png' });
        const cleanedSafeName = item.safeName.replace(/\.(jpe?g|webp|svg)$/i, '.png');
        const syncedFile = new File([processedBlob], cleanedSafeName, { type: 'image/png' });

        const [nextFingerprint, nextWhiteCheck] = await Promise.all([
          extractImagePaletteFingerprint(syncedFile),
          detectFileHasWhiteCorners(syncedFile),
        ]);

        const nextPreviewUrl = URL.createObjectURL(processedBlob);
        previewUrlsRef.current.add(nextPreviewUrl);

        setOriginalFileMap((prev) => (prev[item.uid] ? prev : { ...prev, [item.uid]: sourceFile }));
        setWhiteCornerMap((prev) => ({ ...prev, [item.uid]: nextWhiteCheck.hasWhiteCorners }));

        setGroupedPacks((prev) =>
          prev.map((pack) => {
            if (pack.groupId !== groupId) return pack;
            const nextItems = pack.items.map((it) => {
              if (it.uid !== item.uid) return it;
              URL.revokeObjectURL(it.previewUrl);
              previewUrlsRef.current.delete(it.previewUrl);
              return {
                ...it,
                rawFile: it.rawFile ?? sourceFile,
                processedBlob,
                file: syncedFile,
                safeName: cleanedSafeName,
                previewUrl: nextPreviewUrl,
                fingerprint: nextFingerprint,
              };
            });
            return refreshPackMetadata({ ...pack, items: nextItems }, true, true);
          })
        );
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : `Failed to strip white BG from ${item.safeName}.`
        );
      } finally {
        setStrippingUidMap((prev) => {
          const next = { ...prev };
          delete next[item.uid];
          return next;
        });
      }
    },
    [clearInnerHolesMap, originalFileMap]
  );

  /** Restores the original unstripped file for a single layer. */
  const handleUndoItemWhiteBg = useCallback(
    async (groupId: string, item: GroupedSceneItem) => {
      const origFile = originalFileMap[item.uid] ?? item.rawFile;
      if (!origFile) return;
      setStrippingUidMap((prev) => ({ ...prev, [item.uid]: true }));
      try {
        const [origFingerprint, origWhiteCheck] = await Promise.all([
          extractImagePaletteFingerprint(origFile),
          detectFileHasWhiteCorners(origFile),
        ]);
        const origPreviewUrl = URL.createObjectURL(origFile);
        previewUrlsRef.current.add(origPreviewUrl);

        setWhiteCornerMap((prev) => ({ ...prev, [item.uid]: origWhiteCheck.hasWhiteCorners }));
        setOriginalFileMap((prev) => {
          const next = { ...prev };
          delete next[item.uid];
          return next;
        });

        setGroupedPacks((prev) =>
          prev.map((pack) => {
            if (pack.groupId !== groupId) return pack;
            const nextItems = pack.items.map((it) => {
              if (it.uid !== item.uid) return it;
              URL.revokeObjectURL(it.previewUrl);
              previewUrlsRef.current.delete(it.previewUrl);
              return {
                ...it,
                rawFile: origFile,
                processedBlob: undefined,
                file: origFile,
                previewUrl: origPreviewUrl,
                fingerprint: origFingerprint,
              };
            });
            return refreshPackMetadata({ ...pack, items: nextItems }, true, true);
          })
        );
      } finally {
        setStrippingUidMap((prev) => {
          const next = { ...prev };
          delete next[item.uid];
          return next;
        });
      }
    },
    [originalFileMap]
  );

  /** Strips solid white backgrounds from all detected midground/hero_cutout layers in a pack. */
  const handleStripPackWhiteBgs = useCallback(
    async (pack: AutoGroupedFlowPack) => {
      const targets = pack.items.filter(
        (it) =>
          it.kind === 'layer' &&
          (it.role === 'midground' || it.role === 'hero_cutout') &&
          whiteCornerMap[it.uid]
      );
      if (targets.length === 0) return;
      setStrippingGroupId(pack.groupId);
      try {
        for (const target of targets) {
          await handleStripItemWhiteBg(pack.groupId, target);
        }
        setSuccessMsg(
          `Stripped white background from ${targets.length} cutout layer${targets.length === 1 ? '' : 's'} in "${pack.name}".`
        );
      } finally {
        setStrippingGroupId(null);
      }
    },
    [handleStripItemWhiteBg, whiteCornerMap]
  );

  /** Uploads a single Scene Pack card to disk. */
  const handleSaveSinglePack = useCallback(
    async (pack: AutoGroupedFlowPack) => {
      const { files, layers } = buildPackUploadPayload(pack);
      if (layers.length === 0) {
        setErrorMsg(`"${pack.name}" needs at least one color layer before saving.`);
        return;
      }

      setUploadingGroupId(pack.groupId);
      setErrorMsg(null);
      setSuccessMsg(null);
      try {
        const displayName = pack.name.trim() || pack.mood.sceneName;
        const packId = slugifyFlowPackId(displayName);
        const created = await uploadFlowPack(
          packId,
          displayName,
          pack.aspectRatio,
          files,
          layers
        );
        saveFlowPackMoodTag(created.packId, pack.mood.moodId);

        // Remove saved pack from staging batch & release its preview URLs
        for (const item of pack.items) {
          URL.revokeObjectURL(item.previewUrl);
          previewUrlsRef.current.delete(item.previewUrl);
        }
        setGroupedPacks((prev) => prev.filter((p) => p.groupId !== pack.groupId));

        await refreshSavedPacks();
        onSelectPack(created);
        setSuccessMsg(`Saved "${created.name}" (${created.layers.length} layers, ${pack.mood.label}).`);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : `Failed to save "${pack.name}".`);
      } finally {
        setUploadingGroupId(null);
      }
    },
    [onSelectPack, refreshSavedPacks]
  );

  /** Uploads ALL grouped Scene Packs in timeline order (`S1 -> S2 -> S3 -> S4`). */
  const handleSaveAllPacks = useCallback(async () => {
    const saveable = groupedPacks.filter((p) => p.items.some((item) => item.kind === 'layer'));
    if (saveable.length === 0) {
      setErrorMsg('Drop at least one scene layer before saving packs.');
      return;
    }

    setIsUploadingAll(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    const usedPackIds = new Set<string>();
    const savedResults: FlowScenePack[] = [];
    const savedGroupIds = new Set<string>();

    try {
      for (let idx = 0; idx < saveable.length; idx++) {
        const pack = saveable[idx];
        setUploadProgressLabel(`Saving S${idx + 1} / ${saveable.length}: ${pack.name}...`);

        const { files, layers } = buildPackUploadPayload(pack);
        const displayName = pack.name.trim() || `${pack.mood.sceneName}_${idx + 1}`;
        let packId = slugifyFlowPackId(displayName);
        if (usedPackIds.has(packId)) {
          let n = 2;
          while (usedPackIds.has(`${packId}-${n}`)) n += 1;
          packId = `${packId}-${n}`;
        }
        usedPackIds.add(packId);

        const created = await uploadFlowPack(
          packId,
          displayName,
          pack.aspectRatio,
          files,
          layers
        );
        saveFlowPackMoodTag(created.packId, pack.mood.moodId);
        savedResults.push(created);
        savedGroupIds.add(pack.groupId);
      }

      // Release preview URLs for saved packs
      setGroupedPacks((prev) => {
        for (const pack of prev) {
          if (savedGroupIds.has(pack.groupId)) {
            for (const item of pack.items) {
              URL.revokeObjectURL(item.previewUrl);
              previewUrlsRef.current.delete(item.previewUrl);
            }
          }
        }
        return prev.filter((p) => !savedGroupIds.has(p.groupId));
      });

      await refreshSavedPacks();
      if (savedResults[0]) {
        onSelectPack(savedResults[0]);
      }
      setSuccessMsg(
        `Saved ${savedResults.length} scene pack${savedResults.length === 1 ? '' : 's'} to disk and selected "${savedResults[0]?.name ?? ''}".`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Batch upload stopped with an error.');
      if (savedGroupIds.size > 0) {
        setGroupedPacks((prev) => prev.filter((p) => !savedGroupIds.has(p.groupId)));
        await refreshSavedPacks();
      }
    } finally {
      setIsUploadingAll(false);
      setUploadProgressLabel(null);
    }
  }, [groupedPacks, onSelectPack, refreshSavedPacks]);

  const handleDeleteSavedPack = useCallback(
    async (pack: FlowScenePack) => {
      setDeletingPackId(pack.packId);
      setErrorMsg(null);
      try {
        await deleteFlowPack(pack.packId);
        if (selectedPackId === pack.packId) {
          onSelectPack(null);
        }
        await refreshSavedPacks();
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Failed to delete Flow Pack.');
      } finally {
        setDeletingPackId(null);
      }
    },
    [onSelectPack, refreshSavedPacks, selectedPackId]
  );

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="Import Flow Scene Packs"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isUploadingAll) onClose();
      }}
    >
      <div className="flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950 text-zinc-100 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-zinc-800 bg-zinc-900/70 px-5 py-3.5">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-amber-500/30 bg-amber-500/15 text-amber-400">
              <Layers className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold tracking-tight text-zinc-100">
                Flow Pack Batch Importer &amp; Auto-Grouper
              </h2>
              <p className="text-[11px] text-zinc-400">
                Drop PNG layers from multiple scenes at once — auto-clusters by 32×32 palette fingerprint, enforces strict Z-order, and tags Sahara Nocturne moods.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isUploadingAll}
            className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-40"
            title="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="grid min-h-0 flex-1 grid-cols-1 divide-y divide-zinc-800 lg:grid-cols-12 lg:divide-x lg:divide-y-0">
          {/* Left Sidebar: Saved Packs on Disk */}
          <div className="flex min-h-0 flex-col bg-zinc-950/60 lg:col-span-4">
            <div className="flex items-center justify-between border-b border-zinc-800/80 px-4 py-2.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                Saved Packs ({savedPacks.length})
              </span>
              {selectedPackId && (
                <button
                  type="button"
                  onClick={() => onSelectPack(null)}
                  className="text-[11px] text-zinc-400 underline-offset-2 hover:text-zinc-200 hover:underline"
                >
                  Clear active
                </button>
              )}
            </div>

            <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
              {loadingList ? (
                <div className="flex items-center justify-center gap-2 py-8 text-xs text-zinc-400">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Loading packs...
                </div>
              ) : savedPacks.length === 0 ? (
                <div className="rounded-lg border border-dashed border-zinc-800 bg-zinc-900/30 p-5 text-center">
                  <FolderOpen className="mx-auto mb-2 h-6 w-6 text-zinc-600" />
                  <p className="text-xs font-medium text-zinc-300">No saved packs yet</p>
                  <p className="mt-1 text-[11px] text-zinc-500">
                    Drop multi-scene PNG batches on the right to auto-group and save them here.
                  </p>
                </div>
              ) : (
                savedPacks.map((pack) => {
                  const isActive = pack.packId === selectedPackId;
                  const firstLayer = pack.layers[0];
                  const moodId = savedMoodMap[pack.packId];
                  const moodMeta = moodId ? MOOD_SCENE_META[moodId] : null;

                  return (
                    <div
                      key={pack.packId}
                      className={`group rounded-lg border p-2.5 transition ${
                        isActive
                          ? 'border-amber-500/60 bg-amber-500/10'
                          : 'border-zinc-800 bg-zinc-900/50 hover:border-zinc-700 hover:bg-zinc-900'
                      }`}
                    >
                      <div className="flex items-start gap-2.5">
                        <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded border border-zinc-800 bg-zinc-950">
                          {firstLayer ? (
                            <img
                              src={getFlowAssetUrl(pack.packId, firstLayer.file, pack.createdAt)}
                              alt={pack.name}
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <Layers className="m-auto h-4 w-4 text-zinc-600" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-1.5">
                            <p className="truncate text-xs font-semibold text-zinc-100">
                              {pack.name}
                            </p>
                            <span className="shrink-0 rounded border border-zinc-700 bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-zinc-300">
                              {pack.aspectRatio}
                            </span>
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5">
                            <span className="text-[11px] text-zinc-400">
                              {pack.layers.length} layer{pack.layers.length === 1 ? '' : 's'}
                            </span>
                            {moodMeta && (
                              <span
                                className="inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium"
                                style={{
                                  borderColor: `${moodMeta.badgeColor}55`,
                                  backgroundColor: `${moodMeta.badgeColor}18`,
                                  color: moodMeta.badgeColor,
                                }}
                              >
                                <span
                                  className="h-1.5 w-1.5 rounded-sm"
                                  style={{ backgroundColor: moodMeta.badgeColor }}
                                />
                                {moodMeta.label}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="mt-2 flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onSelectPack(pack)}
                          className={`flex flex-1 items-center justify-center gap-1 rounded px-2 py-1 text-[11px] font-medium transition ${
                            isActive
                              ? 'bg-amber-500 text-zinc-950'
                              : 'bg-zinc-800 text-zinc-200 hover:bg-zinc-700'
                          }`}
                        >
                          {isActive ? (
                            <>
                              <Check className="h-3 w-3" />
                              Loaded on Stage
                            </>
                          ) : (
                            'Load on Stage'
                          )}
                        </button>
                        <button
                          type="button"
                          disabled={deletingPackId === pack.packId}
                          onClick={() => void handleDeleteSavedPack(pack)}
                          className="rounded border border-zinc-800 p-1 text-zinc-500 transition hover:border-red-500/40 hover:bg-red-500/10 hover:text-red-400 disabled:opacity-40"
                          title="Delete pack from disk"
                        >
                          {deletingPackId === pack.packId ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Right Pane: Batch Drop Zone + Auto-Grouped Scene Pack Cards */}
          <div className="flex min-h-0 flex-col lg:col-span-8">
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
              {/* Alerts */}
              {errorMsg && (
                <div className="flex items-start justify-between gap-2 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-200">
                  <span>{errorMsg}</span>
                  <button
                    type="button"
                    onClick={() => setErrorMsg(null)}
                    className="text-red-300 hover:text-red-100"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
              {successMsg && (
                <div className="flex items-start justify-between gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
                  <span>{successMsg}</span>
                  <button
                    type="button"
                    onClick={() => setSuccessMsg(null)}
                    className="text-emerald-300 hover:text-emerald-100"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              {/* Batch Multi-Scene Drop Zone */}
              <div
                onDragOver={(e) => {
                  if (e.dataTransfer.types.includes('application/x-flow-item')) return;
                  e.preventDefault();
                  setIsDraggingFiles(true);
                }}
                onDragLeave={() => setIsDraggingFiles(false)}
                onDrop={handleDropZoneDrop}
                onClick={() => fileInputRef.current?.click()}
                className={`cursor-pointer rounded-lg border-2 border-dashed px-4 py-4 text-center transition ${
                  isDraggingFiles
                    ? 'border-amber-400 bg-amber-500/10'
                    : 'border-zinc-700/80 bg-zinc-900/40 hover:border-zinc-600 hover:bg-zinc-900/70'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept=".png,.webp,.jpg,.jpeg,.svg,image/png,image/webp,image/jpeg,image/svg+xml"
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files && e.target.files.length > 0) {
                      void addFiles(e.target.files);
                      e.target.value = '';
                    }
                  }}
                />
                {isAnalyzing ? (
                  <div className="flex items-center justify-center gap-2 py-1 text-xs font-medium text-amber-300">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Fingerprinting 32×32 palettes &amp; clustering scenes...
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center gap-1 sm:flex-row sm:gap-3">
                    <Upload className="h-5 w-5 text-amber-400" />
                    <div className="text-left">
                      <p className="text-xs font-semibold text-zinc-100">
                        Drop 1 or multiple Flow scenes (PNG / WebP / JPEG / SVG)
                      </p>
                      <p className="text-[11px] text-zinc-400">
                        Groups matching backgrounds, midgrounds &amp; hero cutouts by color histogram cosine similarity.
                      </p>
                    </div>
                  </div>
                )}
              </div>

              {/* Batch Review Toolbar */}
              {groupedPacks.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-800 bg-zinc-900/50 px-3 py-2">
                  <div className="flex items-center gap-2 text-[11px] text-zinc-300">
                    <Sparkles className="h-3.5 w-3.5 text-amber-400" />
                    <span className="font-semibold text-zinc-100">
                      {groupedPacks.length} Auto-Grouped Scene{groupedPacks.length === 1 ? '' : 's'}
                    </span>
                    <span className="text-zinc-500">·</span>
                    <span className="text-zinc-400">
                      {totalStagedItems} layer{totalStagedItems === 1 ? '' : 's'} (drag thumbnails between cards to adjust)
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleSortByMoodOrder}
                      className="rounded border border-zinc-700 bg-zinc-800/80 px-2 py-1 text-[11px] text-zinc-200 transition hover:bg-zinc-700"
                      title="Sort scenes in canonical mood sequence"
                    >
                      Sort by Mood
                    </button>
                    <button
                      type="button"
                      onClick={handleReclusterAll}
                      className="inline-flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800/80 px-2 py-1 text-[11px] text-zinc-200 transition hover:bg-zinc-700"
                      title="Re-run palette clustering across all staged images"
                    >
                      <RefreshCw className="h-3 w-3" />
                      Re-Cluster
                    </button>
                    <button
                      type="button"
                      onClick={handleAddEmptyPack}
                      className="inline-flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800/80 px-2 py-1 text-[11px] text-zinc-200 transition hover:bg-zinc-700"
                    >
                      <Plus className="h-3 w-3" />
                      New Scene
                    </button>
                    <button
                      type="button"
                      onClick={handleClearBatch}
                      className="rounded border border-zinc-800 px-2 py-1 text-[11px] text-zinc-400 transition hover:border-red-500/40 hover:text-red-300"
                    >
                      Clear
                    </button>
                  </div>
                </div>
              )}

              {/* Grouped Scene Pack Cards (S1 -> S2 -> S3 -> S4) */}
              {groupedPacks.length > 0 && (
                <div className="space-y-2.5">
                  {groupedPacks.map((pack, packIdx) => {
                    const isDropTarget =
                      dropTargetGroupId === pack.groupId &&
                      dragPayload !== null &&
                      dragPayload.fromGroupId !== pack.groupId;
                    const isTuningOpen = Boolean(expandedTuning[pack.groupId]);
                    const depthOptions = pack.items.filter((i) => i.kind === 'depth');
                    const colorLayerCount = pack.items.filter((i) => i.kind === 'layer').length;
                    const packWhiteBgTargets = pack.items.filter(
                      (i) =>
                        i.kind === 'layer' &&
                        (i.role === 'midground' || i.role === 'hero_cutout') &&
                        whiteCornerMap[i.uid]
                    ).length;
                    const moodMeta = MOOD_SCENE_META[pack.mood.moodId];

                    return (
                      <div
                        key={pack.groupId}
                        onDragOver={(e) => {
                          if (!dragPayload || dragPayload.fromGroupId === pack.groupId) return;
                          e.preventDefault();
                          e.dataTransfer.dropEffect = 'move';
                          if (dropTargetGroupId !== pack.groupId) {
                            setDropTargetGroupId(pack.groupId);
                          }
                        }}
                        onDragLeave={(e) => {
                          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                            if (dropTargetGroupId === pack.groupId) {
                              setDropTargetGroupId(null);
                            }
                          }
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          setDropTargetGroupId(null);
                          if (dragPayload && dragPayload.fromGroupId !== pack.groupId) {
                            handleMoveItemBetweenPacks(
                              dragPayload.fromGroupId,
                              pack.groupId,
                              dragPayload.itemUid
                            );
                          }
                          setDragPayload(null);
                        }}
                        className={`rounded-lg border transition ${
                          isDropTarget
                            ? 'border-cyan-400 bg-cyan-500/10 ring-1 ring-cyan-400/60'
                            : 'border-zinc-800 bg-zinc-900/60'
                        }`}
                      >
                        {/* Pack Card Header */}
                        <div className="flex flex-wrap items-center gap-2 border-b border-zinc-800/80 px-3 py-2">
                          {/* Timeline Index S1..S4 + 1-click Reorder */}
                          <div className="flex items-center gap-1">
                            <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[11px] font-bold text-amber-300">
                              S{packIdx + 1}
                            </span>
                            <div className="flex flex-col">
                              <button
                                type="button"
                                disabled={packIdx === 0}
                                onClick={() => handleReorderPack(pack.groupId, -1)}
                                className="rounded p-0.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-25"
                                title="Move earlier in sequence"
                              >
                                <ArrowUp className="h-2.5 w-2.5" />
                              </button>
                              <button
                                type="button"
                                disabled={packIdx === groupedPacks.length - 1}
                                onClick={() => handleReorderPack(pack.groupId, 1)}
                                className="rounded p-0.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-25"
                                title="Move later in sequence"
                              >
                                <ArrowDown className="h-2.5 w-2.5" />
                              </button>
                            </div>
                          </div>

                          {/* Extracted Palette Swatches */}
                          <div
                            className="flex h-5 shrink-0 overflow-hidden rounded border border-zinc-700"
                            title={`Extracted palette: ${pack.swatches.join(', ')}`}
                          >
                            {pack.swatches.map((hex, sIdx) => (
                              <span
                                key={`${pack.groupId}-sw-${sIdx}`}
                                className="h-full w-2.5"
                                style={{ backgroundColor: hex }}
                              />
                            ))}
                          </div>

                          {/* Editable Scene Name */}
                          <input
                            type="text"
                            value={pack.name}
                            onChange={(e) =>
                              handleUpdatePackField(pack.groupId, { name: e.target.value })
                            }
                            aria-label={`Scene ${packIdx + 1} name`}
                            className="min-w-[160px] flex-1 rounded border border-zinc-800 bg-zinc-950/80 px-2 py-1 text-xs font-semibold text-zinc-100 outline-none focus:border-amber-500/60"
                          />

                          {/* Detected Mood Badge Selector */}
                          <div
                            className="flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px]"
                            style={{
                              borderColor: `${moodMeta.badgeColor}60`,
                              backgroundColor: `${moodMeta.badgeColor}18`,
                              color: moodMeta.badgeColor,
                            }}
                          >
                            <span
                              className="h-2 w-2 shrink-0 rounded-sm"
                              style={{ backgroundColor: moodMeta.badgeColor }}
                            />
                            <select
                              value={pack.mood.moodId}
                              onChange={(e) =>
                                handleChangePackMood(pack.groupId, e.target.value as SaharaMoodId)
                              }
                              aria-label={`Scene ${packIdx + 1} Sahara mood`}
                              className="cursor-pointer bg-transparent text-[11px] font-medium outline-none"
                              style={{ color: moodMeta.badgeColor }}
                            >
                              {MOOD_OPTIONS.map((mId) => (
                                <option
                                  key={mId}
                                  value={mId}
                                  className="bg-zinc-900 text-zinc-100"
                                >
                                  {MOOD_SCENE_META[mId].label}
                                </option>
                              ))}
                            </select>
                            <span className="font-mono text-[10px] opacity-75">
                              {Math.round(pack.mood.confidence * 100)}%
                            </span>
                          </div>

                          {/* Aspect Ratio Toggle */}
                          <select
                            value={pack.aspectRatio}
                            onChange={(e) =>
                              handleUpdatePackField(pack.groupId, {
                                aspectRatio: e.target.value as '9:16' | '16:9',
                              })
                            }
                            aria-label={`Scene ${packIdx + 1} aspect ratio`}
                            className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-1 font-mono text-[10px] text-zinc-300 outline-none focus:border-amber-500/50"
                          >
                            <option value="9:16">9:16</option>
                            <option value="16:9">16:9</option>
                          </select>

                          {/* Pack-level 1-Click White BG Stripper for detected midground/hero cutouts */}
                          {packWhiteBgTargets > 0 && (
                            <button
                              type="button"
                              disabled={strippingGroupId === pack.groupId || isUploadingAll}
                              onClick={() => void handleStripPackWhiteBgs(pack)}
                              className="inline-flex items-center gap-1 rounded border border-amber-500/50 bg-amber-500/15 px-2 py-1 text-[11px] font-medium text-amber-300 transition hover:bg-amber-500/25 disabled:opacity-40"
                              title="Edge-safe flood-fill strip white backgrounds from midground & hero cutout layers"
                            >
                              {strippingGroupId === pack.groupId ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <Eraser className="h-3 w-3" />
                              )}
                              Strip White BG ({packWhiteBgTargets})
                            </button>
                          )}

                          {/* Tune / Save / Remove Controls */}
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedTuning((prev) => ({
                                ...prev,
                                [pack.groupId]: !prev[pack.groupId],
                              }))
                            }
                            className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] transition ${
                              isTuningOpen
                                ? 'border-amber-500/50 bg-amber-500/15 text-amber-300'
                                : 'border-zinc-800 bg-zinc-950/60 text-zinc-400 hover:text-zinc-200'
                            }`}
                            title="Tune Z-depth, parallax & depth/normal pairings"
                          >
                            <SlidersHorizontal className="h-3 w-3" />
                            {isTuningOpen ? (
                              <ChevronDown className="h-3 w-3" />
                            ) : (
                              <ChevronRight className="h-3 w-3" />
                            )}
                          </button>

                          <button
                            type="button"
                            disabled={
                              isUploadingAll ||
                              uploadingGroupId === pack.groupId ||
                              colorLayerCount === 0
                            }
                            onClick={() => void handleSaveSinglePack(pack)}
                            className="inline-flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2 py-1 text-[11px] font-medium text-zinc-100 transition hover:bg-zinc-700 disabled:opacity-40"
                            title="Save only this scene pack"
                          >
                            {uploadingGroupId === pack.groupId ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Save className="h-3 w-3" />
                            )}
                            Save
                          </button>

                          <button
                            type="button"
                            onClick={() => handleRemovePack(pack.groupId)}
                            className="rounded p-1 text-zinc-500 transition hover:bg-red-500/10 hover:text-red-400"
                            title="Discard this scene card"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        {/* Sorted Layer Thumbnail Strip (Strict Z-Order: bg -> mid -> fg -> hero -> depth -> normal) */}
                        <div className="p-2.5">
                          {pack.items.length === 0 ? (
                            <div className="rounded border border-dashed border-zinc-800 py-4 text-center text-[11px] text-zinc-500">
                              Drag any layer thumbnail here to build this scene pack.
                            </div>
                          ) : (
                            <div className="flex flex-wrap gap-2">
                              {pack.items.map((item) => {
                                const badge = getRoleBadgeStyle(item.kind, item.role);
                                const isBeingDragged = dragPayload?.itemUid === item.uid;
                                const isCutoutLayer =
                                  item.kind === 'layer' &&
                                  (item.role === 'midground' || item.role === 'hero_cutout');
                                const hasWhiteCorners = Boolean(whiteCornerMap[item.uid]);
                                const isStripping = Boolean(strippingUidMap[item.uid]);
                                const hasOriginalBackup = Boolean(originalFileMap[item.uid]);
                                const showWhiteBgControls =
                                  isCutoutLayer || hasWhiteCorners || hasOriginalBackup;

                                return (
                                  <div
                                    key={item.uid}
                                    draggable
                                    onDragStart={(e) => {
                                      setDragPayload({
                                        fromGroupId: pack.groupId,
                                        itemUid: item.uid,
                                      });
                                      e.dataTransfer.setData(
                                        'application/x-flow-item',
                                        JSON.stringify({
                                          fromGroupId: pack.groupId,
                                          itemUid: item.uid,
                                        })
                                      );
                                      e.dataTransfer.effectAllowed = 'move';
                                    }}
                                    onDragEnd={() => {
                                      setDragPayload(null);
                                      setDropTargetGroupId(null);
                                    }}
                                    className={`group/thumb flex w-[144px] flex-col overflow-hidden rounded-md border bg-zinc-950 transition ${
                                      isBeingDragged
                                        ? 'border-cyan-400 opacity-50'
                                        : isCutoutLayer && hasWhiteCorners
                                        ? 'border-amber-500/60 hover:border-amber-400'
                                        : 'border-zinc-800 hover:border-zinc-600'
                                    }`}
                                  >
                                    {/* Thumbnail Preview */}
                                    <div className="relative h-20 w-full cursor-grab overflow-hidden bg-[linear-gradient(45deg,#18181b_25%,#27272a_25%,#27272a_50%,#18181b_50%,#18181b_75%,#27272a_75%,#27272a_100%)] bg-[length:10px_10px] active:cursor-grabbing">
                                      <img
                                        src={item.previewUrl}
                                        alt={item.safeName}
                                        className="h-full w-full object-contain"
                                        draggable={false}
                                      />
                                      <span
                                        className={`absolute top-1 left-1 rounded border px-1 py-0.2 font-mono text-[9px] font-bold ${badge.cls}`}
                                      >
                                        {badge.label}
                                      </span>
                                      {isCutoutLayer && hasWhiteCorners && (
                                        <span
                                          className="absolute bottom-1 left-1 rounded border border-amber-400/60 bg-amber-500/90 px-1 py-0.2 font-mono text-[8px] font-bold text-zinc-950"
                                          title="Solid white corners detected — click Strip White BG"
                                        >
                                          WHITE BG
                                        </span>
                                      )}
                                      {!(isCutoutLayer && hasWhiteCorners) &&
                                        item.role !== 'background' &&
                                        item.kind === 'layer' && (
                                          <span
                                            className="absolute bottom-1 left-1 rounded bg-zinc-950/85 px-1 font-mono text-[9px] text-zinc-300"
                                            title="Palette cosine similarity to background anchor"
                                          >
                                            {Math.round(item.similarityScore * 100)}%
                                          </span>
                                        )}
                                      <span
                                        className="absolute top-1 right-1 rounded bg-zinc-950/80 p-0.5 text-zinc-400 opacity-75 group-hover/thumb:opacity-100"
                                        title="Drag to another scene pack"
                                      >
                                        <GripVertical className="h-3 w-3" />
                                      </span>
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          handleRemoveItem(pack.groupId, item.uid);
                                        }}
                                        className="absolute right-1 bottom-1 rounded bg-zinc-950/85 p-0.5 text-zinc-400 opacity-0 transition hover:text-red-400 group-hover/thumb:opacity-100"
                                        title="Remove layer"
                                      >
                                        <X className="h-3 w-3" />
                                      </button>
                                    </div>

                                    {/* Compact Controls under Thumbnail */}
                                    <div className="space-y-1 p-1.5">
                                      <p
                                        className="truncate font-mono text-[10px] text-zinc-300"
                                        title={item.safeName}
                                      >
                                        {item.safeName}
                                      </p>
                                      <div className="flex items-center gap-1">
                                        <select
                                          value={item.kind === 'layer' ? item.role : item.kind}
                                          onChange={(e) => {
                                            const val = e.target.value;
                                            if (val === 'depth' || val === 'normal') {
                                              handleUpdateItem(pack.groupId, item.uid, {
                                                kind: val,
                                              });
                                            } else {
                                              handleUpdateItem(pack.groupId, item.uid, {
                                                kind: 'layer',
                                                role: val as FlowLayerRole,
                                              });
                                            }
                                          }}
                                          aria-label={`Layer role for ${item.safeName}`}
                                          className="min-w-0 flex-1 rounded border border-zinc-800 bg-zinc-900 px-1 py-0.5 text-[10px] text-zinc-200 outline-none focus:border-amber-500/50"
                                        >
                                          {ROLE_OPTIONS.map((opt) => (
                                            <option key={opt.value} value={opt.value}>
                                              {opt.short}
                                            </option>
                                          ))}
                                          <option value="depth">DEPTH</option>
                                          <option value="normal">NRM</option>
                                        </select>

                                        {groupedPacks.length > 1 && (
                                          <select
                                            value={pack.groupId}
                                            onChange={(e) =>
                                              handleMoveItemBetweenPacks(
                                                pack.groupId,
                                                e.target.value,
                                                item.uid
                                              )
                                            }
                                            aria-label={`Move ${item.safeName} to scene`}
                                            title="Move thumbnail to another scene pack"
                                            className="w-11 rounded border border-zinc-800 bg-zinc-900 px-1 py-0.5 font-mono text-[10px] text-amber-300 outline-none focus:border-amber-500/50"
                                          >
                                            {groupedPacks.map((targetPack, tIdx) => (
                                              <option
                                                key={targetPack.groupId}
                                                value={targetPack.groupId}
                                              >
                                                S{tIdx + 1}
                                              </option>
                                            ))}
                                          </select>
                                        )}
                                      </div>

                                      {/* Edge-Safe White Background Remover Controls */}
                                      {showWhiteBgControls && (
                                        <div className="space-y-1 border-t border-zinc-800/80 pt-1">
                                          <div className="flex items-center gap-1">
                                            <button
                                              type="button"
                                              disabled={isStripping}
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                void handleStripItemWhiteBg(pack.groupId, item);
                                              }}
                                              className={`flex flex-1 items-center justify-center gap-1 rounded border px-1.5 py-0.5 text-[9px] font-semibold transition disabled:opacity-40 ${
                                                hasWhiteCorners
                                                  ? 'border-amber-500/60 bg-amber-500/20 text-amber-200 hover:bg-amber-500/30'
                                                  : 'border-zinc-700 bg-zinc-900 text-zinc-300 hover:border-zinc-500 hover:text-zinc-100'
                                              }`}
                                              title="Edge-safe BFS flood-fill removes outer white while keeping interior eyes/parchment intact"
                                            >
                                              {isStripping ? (
                                                <Loader2 className="h-2.5 w-2.5 animate-spin" />
                                              ) : (
                                                <Eraser className="h-2.5 w-2.5" />
                                              )}
                                              {hasOriginalBackup ? 'Re-Strip' : 'Strip White BG'}
                                            </button>
                                            {hasOriginalBackup && (
                                              <button
                                                type="button"
                                                disabled={isStripping}
                                                onClick={(e) => {
                                                  e.stopPropagation();
                                                  void handleUndoItemWhiteBg(pack.groupId, item);
                                                }}
                                                className="rounded border border-zinc-700 bg-zinc-900 p-0.5 text-zinc-400 hover:text-zinc-100 disabled:opacity-40"
                                                title="Restore original image before BG removal"
                                              >
                                                <RotateCcw className="h-2.5 w-2.5" />
                                              </button>
                                            )}
                                          </div>
                                          <label
                                            onClick={(e) => e.stopPropagation()}
                                            className="flex cursor-pointer items-center gap-1 text-[9px] text-zinc-400 hover:text-zinc-200"
                                            title="Also clear enclosed white holes such as archways, windows, or gaps between limbs"
                                          >
                                            <input
                                              type="checkbox"
                                              checked={Boolean(clearInnerHolesMap[item.uid])}
                                              onChange={(e) =>
                                                setClearInnerHolesMap((prev) => ({
                                                  ...prev,
                                                  [item.uid]: e.target.checked,
                                                }))
                                              }
                                              className="h-2.5 w-2.5 accent-amber-500"
                                            />
                                            <span className="truncate">Also Clear Inner Holes</span>
                                          </label>
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}

                          {/* Optional Expanded Layer Z-Depth / Scale / Offset / Aux Map Tuning */}
                          {isTuningOpen && pack.items.some((i) => i.kind === 'layer') && (
                            <div className="mt-2.5 space-y-1.5 border-t border-zinc-800/80 pt-2.5">
                              {pack.items
                                .filter((i) => i.kind === 'layer')
                                .map((item) => (
                                  <div
                                    key={`${item.uid}-tune`}
                                    className="grid grid-cols-12 items-center gap-1.5 rounded border border-zinc-800/80 bg-zinc-950/70 px-2 py-1.5 text-[11px]"
                                  >
                                    <span className="col-span-3 truncate font-mono text-zinc-300" title={item.safeName}>
                                      {item.safeName}
                                    </span>
                                    <label className="col-span-2 flex items-center gap-1 text-zinc-400">
                                      <span>Sz</span>
                                      <input
                                        type="number"
                                        step="0.05"
                                        min="0.2"
                                        max="2.5"
                                        value={item.scale}
                                        onChange={(e) =>
                                          handleUpdateItem(pack.groupId, item.uid, {
                                            scale: Math.max(0.2, Math.min(2.5, Number(e.target.value) || 1.0)),
                                          })
                                        }
                                        className="w-full rounded border border-zinc-800 bg-zinc-900 px-1 py-0.5 font-mono text-[10px] text-zinc-100"
                                      />
                                    </label>
                                    <label className="col-span-2 flex items-center gap-1 text-zinc-400">
                                      <span>X</span>
                                      <input
                                        type="number"
                                        step="0.05"
                                        min="-1"
                                        max="1"
                                        value={item.offsetX}
                                        onChange={(e) =>
                                          handleUpdateItem(pack.groupId, item.uid, {
                                            offsetX: Math.max(-1, Math.min(1, Number(e.target.value) || 0)),
                                          })
                                        }
                                        className="w-full rounded border border-zinc-800 bg-zinc-900 px-1 py-0.5 font-mono text-[10px] text-zinc-100"
                                      />
                                    </label>
                                    <label className="col-span-2 flex items-center gap-1 text-zinc-400">
                                      <span>Y</span>
                                      <input
                                        type="number"
                                        step="0.05"
                                        min="-1"
                                        max="1"
                                        value={item.offsetY}
                                        onChange={(e) =>
                                          handleUpdateItem(pack.groupId, item.uid, {
                                            offsetY: Math.max(-1, Math.min(1, Number(e.target.value) || 0)),
                                          })
                                        }
                                        className="w-full rounded border border-zinc-800 bg-zinc-900 px-1 py-0.5 font-mono text-[10px] text-zinc-100"
                                      />
                                    </label>
                                    <select
                                      value={item.depthFile}
                                      onChange={(e) =>
                                        handleUpdateItem(pack.groupId, item.uid, {
                                          depthFile: e.target.value,
                                        })
                                      }
                                      className="col-span-3 rounded border border-zinc-800 bg-zinc-900 px-1 py-0.5 text-[10px] text-zinc-300"
                                      title="Paired depth map"
                                    >
                                      <option value="">No depth</option>
                                      {depthOptions.map((d) => (
                                        <option key={d.uid} value={d.safeName}>
                                          {d.safeName}
                                        </option>
                                      ))}
                                    </select>
                                  </div>
                                ))}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Footer Action Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-800 bg-zinc-900/70 px-4 py-3">
              <div className="text-[11px] text-zinc-400">
                {uploadProgressLabel ? (
                  <span className="inline-flex items-center gap-1.5 font-medium text-amber-300">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    {uploadProgressLabel}
                  </span>
                ) : groupedPacks.length > 0 ? (
                  <span>
                    Z-order locked: <span className="font-mono text-zinc-300">bg → mid → fg → hero → depth → normal</span>
                  </span>
                ) : (
                  <span>Ready for single or multi-scene Google Flow PNG batches.</span>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={isUploadingAll}
                  className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-300 transition hover:bg-zinc-800 disabled:opacity-40"
                >
                  Close
                </button>
                <button
                  type="button"
                  disabled={isUploadingAll || validPackCount === 0}
                  onClick={() => void handleSaveAllPacks()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-4 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {isUploadingAll ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Saving...
                    </>
                  ) : (
                    <>
                      <Save className="h-3.5 w-3.5" />
                      Save All Packs ({validPackCount})
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
