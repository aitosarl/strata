import type { LigneClaireLookDevConfig } from './ligneClaireCelShader';
import { buildAachenCutawaySet } from './chapters/aachenPalatine';
import { buildBaghdadObservatorySet } from './chapters/baghdadObservatory';
import { buildRome1582PiazzaSet } from './chapters/romePiazza';
import {
  auditChapterSetGrounding,
  type BuiltChapterSet3D,
  type ChapterGroundingAudit,
  type ChapterOrbitConfig,
  type ChapterSetId,
  type GroundedPropRecord,
  type GroundingViolation,
  type ZoomedStillPreset,
} from './chapters/shared';

export {
  auditChapterSetGrounding,
  buildAachenCutawaySet,
  buildBaghdadObservatorySet,
  buildRome1582PiazzaSet,
  type BuiltChapterSet3D,
  type ChapterGroundingAudit,
  type ChapterOrbitConfig,
  type ChapterSetId,
  type GroundedPropRecord,
  type GroundingViolation,
  type ZoomedStillPreset,
};

/** Factory dispatching any of the 3 Phase 3 historical procedural architectural sets. */
export function buildPhase3ChapterSet(
  chapterId: Exclude<ChapterSetId, 'study_room'>,
  config: LigneClaireLookDevConfig,
  seed = 158203
): BuiltChapterSet3D {
  switch (chapterId) {
    case 'rome_1582_piazza':
      return buildRome1582PiazzaSet(config, seed);
    case 'aachen_cutaway':
      return buildAachenCutawaySet(config, seed);
    case 'baghdad_observatory':
      return buildBaghdadObservatorySet(config, seed);
  }
}

export const PHASE3_CHAPTER_LIST: Array<{
  id: ChapterSetId;
  label: string;
  shortLabel: string;
  bpyScriptPath: string;
}> = [
  {
    id: 'rome_1582_piazza',
    label: 'Rome 1582 Piazza',
    shortLabel: 'Rome 1582',
    bpyScriptPath: 'blender_sets/build_rome_1582_piazza.py',
  },
  {
    id: 'aachen_cutaway',
    label: 'Aachen Palatine Cutaway',
    shortLabel: 'Aachen Dome',
    bpyScriptPath: 'blender_sets/build_aachen_cutaway.py',
  },
  {
    id: 'baghdad_observatory',
    label: 'Baghdad Observatory',
    shortLabel: 'Baghdad Obs',
    bpyScriptPath: 'blender_sets/build_baghdad_observatory.py',
  },
  {
    id: 'study_room',
    label: 'Phase 1–2 Study Room',
    shortLabel: 'Study Room',
    bpyScriptPath: 'Inline Renaissance Look-Dev Room',
  },
];
