import type { CreativeIntentCategory } from '../types/story3d';

export interface CreativeIntentTemplate {
  id: CreativeIntentCategory;
  label: string;
  prompt: string;
}

/**
 * Canonical per-beat Director Creative-Intent prompts.
 * Attached to beats so camera framing, lighting shifts, reuse lookups, and Antigravity handoffs
 * preserve dramatic purpose across episodes.
 */
export const CREATIVE_INTENT_TEMPLATES: Record<
  CreativeIntentCategory,
  CreativeIntentTemplate
> = {
  establish_hook: {
    id: 'establish_hook',
    label: 'Establish & Hook',
    prompt:
      "Show the setting's scale and power contrast in one clean push-in so the viewer feels the stakes immediately.",
  },
  escalation_tension: {
    id: 'escalation_tension',
    label: 'Escalation & Tension',
    prompt:
      'Tighten framing and speed up cuts as pressure builds, keeping the focal subject unoccluded and legible.',
  },
  turn_reveal: {
    id: 'turn_reveal',
    label: 'Turn / Reveal',
    prompt:
      'Shift camera angle or lighting contrast to mark the turning point without losing character grounding.',
  },
  payoff_close: {
    id: 'payoff_close',
    label: 'Payoff / Close',
    prompt:
      'Land the final beat cleanly with decisive framing and punchy 2–4 word captions that lock the takeaway.',
  },
  reuse_evolution: {
    id: 'reuse_evolution',
    label: 'Reuse & Evolution',
    prompt:
      'Reuse proven sets and hard-won visual fixes from previous videos so every new episode compounds craft and consistency instead of resetting to zero.',
  },
};

export const CREATIVE_INTENT_LIST: CreativeIntentTemplate[] = Object.values(
  CREATIVE_INTENT_TEMPLATES
);

/** Deterministically infers a sensible Creative-Intent prompt for any beat index if not explicitly set. */
export function resolveBeatCreativeIntent(
  beatIndex: number,
  totalBeats: number,
  explicitIntent?: string
): { category: CreativeIntentCategory; text: string } {
  let category: CreativeIntentCategory = 'escalation_tension';
  if (beatIndex === 0) {
    category = 'establish_hook';
  } else if (beatIndex >= totalBeats - 1) {
    category = 'payoff_close';
  } else if (beatIndex === Math.max(1, totalBeats - 2)) {
    category = 'turn_reveal';
  }

  return {
    category,
    text:
      explicitIntent && explicitIntent.trim().length > 0
        ? explicitIntent.trim()
        : CREATIVE_INTENT_TEMPLATES[category].prompt,
  };
}
