import type {
  EnvironmentArchetype,
  LearnedFixRule,
  LearnedRuleScope,
  StyleMode,
} from '../types/story3d';

const STORAGE_KEY = 'encre3d_learned_memory_v1';

const SEEDED_RULES: LearnedFixRule[] = [
  {
    ruleId: 'rule-ground-y0-strict',
    scope: 'grounding',
    styleMode: 'any',
    sceneType: 'any',
    condition: 'Any actor startPos/endPos or prop placement has Y != 0',
    fixAction:
      'Snap pelvisY=0.84 boot soles and prop root pivots strictly to y = 0.00 with contact shadow disc at y = 0.009.',
    sourceBeatOrVideo: 'brussels-1894 / beat-1',
    verified: true,
    createdAt: '2026-12-01T12:00:00Z',
  },
  {
    ruleId: 'rule-caption-2to4-words',
    scope: 'caption',
    styleMode: 'any',
    sceneType: 'any',
    condition: 'Caption chunk exceeds 4 words or wraps beyond 2 short lines in 9:16 safe zone',
    fixAction:
      'Clamp and split caption chunks deterministically to 2–4 punchy words anchored in the lower safe zone.',
    sourceBeatOrVideo: 'brussels-1894 / beat-2',
    verified: true,
    createdAt: '2026-12-01T12:05:00Z',
  },
  {
    ruleId: 'rule-camera-sightline-clear',
    scope: 'camera',
    styleMode: 'any',
    sceneType: 'european_quay',
    condition: 'Foreground quay bollards or moored skiff cross the camera-to-subject ray below y = 1.15',
    fixAction:
      'Keep establishing camera elevation >= 1.45m and lateral offset clear of foreground pilings at z = 4.65..6.8.',
    sourceBeatOrVideo: 'brussels-1894 / beat-1',
    verified: true,
    createdAt: '2026-12-01T12:12:00Z',
  },
  {
    ruleId: 'rule-coral-cel-contrast',
    scope: 'style',
    styleMode: 'coral_comic',
    sceneType: 'any',
    condition: 'Characters lose silhouette separation against cobalt shadows in coral_comic mode',
    fixAction:
      'Enforce coral-peach #F48C6A stepped Fresnel rim (0.44), cobalt-blue #17325E shadow band, and #0A0A0C 28° ink edges.',
    sourceBeatOrVideo: 'coral-comic-qc / pass-1',
    verified: true,
    createdAt: '2026-12-01T12:20:00Z',
  },
  {
    ruleId: 'rule-whip-pan-continuity',
    scope: 'camera',
    styleMode: 'any',
    sceneType: 'metro_overpass',
    condition: 'Cut between consecutive beats creates jarring camera jump without whip-pan velocity',
    fixAction:
      'Use Generate Transition (whip-pan or match-cut) with easeOutExpo exit and matched FOV handoff.',
    sourceBeatOrVideo: 'brussels-1894 / beat-3',
    verified: true,
    createdAt: '2026-12-01T12:30:00Z',
  },
  {
    ruleId: 'rule-vault-reuse-first',
    scope: 'scene',
    styleMode: 'any',
    sceneType: 'desert_ruins',
    condition: 'New historical or myth script requests desert temple staging',
    fixAction:
      'Load verified desert_ruins_1177bc manifest from Scene Asset Vault first, then override only lighting/weather/camera beats.',
    sourceBeatOrVideo: 'bronze-collapse-1177 / beat-1',
    verified: true,
    createdAt: '2026-12-01T12:40:00Z',
  },
];

function readMemoryStore(): LearnedFixRule[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(SEEDED_RULES));
      return JSON.parse(JSON.stringify(SEEDED_RULES));
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return JSON.parse(JSON.stringify(SEEDED_RULES));
    }
    return parsed;
  } catch {
    return JSON.parse(JSON.stringify(SEEDED_RULES));
  }
}

function writeMemoryStore(rules: LearnedFixRule[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(rules));
  } catch {
    // ignore storage quota errors
  }
}

export interface QueryLearnedRulesFilter {
  styleMode?: StyleMode | 'any';
  styleId?: string | 'any';
  styleVersion?: string;
  sceneType?: EnvironmentArchetype | 'any';
  scope?: LearnedRuleScope;
  verifiedOnly?: boolean;
}

/**
 * Records a verified production fix or visual rule into persistent Learned Fix Memory.
 * Updating an existing `ruleId` replaces it cleanly without duplicates.
 */
export function recordLearnedRule(
  rule: Omit<LearnedFixRule, 'ruleId' | 'createdAt'> & {
    ruleId?: string;
    createdAt?: string;
  }
): LearnedFixRule {
  const list = readMemoryStore();
  const cleanId =
    rule.ruleId?.trim() ||
    `rule-${rule.scope}-${Date.now().toString(36).slice(-5)}`;

  const entry: LearnedFixRule = {
    ruleId: cleanId,
    scope: rule.scope,
    condition: rule.condition.trim(),
    fixAction: rule.fixAction.trim(),
    sourceBeatOrVideo: rule.sourceBeatOrVideo.trim() || 'studio-qc',
    verified: rule.verified ?? true,
    styleMode: rule.styleMode ?? 'any',
    styleId: rule.styleId ?? 'any',
    styleVersion: rule.styleVersion,
    sceneType: rule.sceneType ?? 'any',
    createdAt: rule.createdAt ?? new Date().toISOString(),
  };

  const idx = list.findIndex((r) => r.ruleId === entry.ruleId);
  if (idx >= 0) {
    list[idx] = entry;
  } else {
    list.unshift(entry);
  }
  writeMemoryStore(list);
  return entry;
}

/**
 * Queries persistent Learned Fix Memory for rules matching active styleId, styleMode, sceneType, and scope.
 * Always includes universal (`"any"`) rules relevant to the target context.
 */
export function queryLearnedRules(
  filter?: QueryLearnedRulesFilter
): LearnedFixRule[] {
  const all = readMemoryStore();
  if (!filter) return all;

  return all.filter((r) => {
    if (filter.verifiedOnly !== false && !r.verified) return false;
    if (filter.scope && r.scope !== filter.scope) return false;
    if (
      filter.styleId &&
      filter.styleId !== 'any' &&
      r.styleId &&
      r.styleId !== 'any' &&
      r.styleId !== filter.styleId
    ) {
      return false;
    }
    if (
      filter.styleVersion &&
      r.styleVersion &&
      r.styleVersion !== filter.styleVersion
    ) {
      return false;
    }
    if (
      filter.styleMode &&
      filter.styleMode !== 'any' &&
      r.styleMode &&
      r.styleMode !== 'any' &&
      r.styleMode !== filter.styleMode
    ) {
      return false;
    }
    if (
      filter.sceneType &&
      filter.sceneType !== 'any' &&
      r.sceneType &&
      r.sceneType !== 'any' &&
      r.sceneType !== filter.sceneType
    ) {
      return false;
    }
    return true;
  });
}

export function listAllLearnedRules(): LearnedFixRule[] {
  return readMemoryStore();
}

export function deleteLearnedRule(ruleId: string): boolean {
  const list = readMemoryStore();
  const next = list.filter((r) => r.ruleId !== ruleId);
  if (next.length === list.length) return false;
  writeMemoryStore(next);
  return true;
}

export function exportLearnedMemoryJson(): string {
  return JSON.stringify(
    {
      version: 1,
      exportedAt: new Date().toISOString(),
      rules: readMemoryStore(),
    },
    null,
    2
  );
}
