import { clamp } from '../../ink_engine/prng';

/**
 * Moroccan Kitchen Stop-Mo specific feature toggles & sliders.
 *
 * Strictly limited to the 7 features that do NOT already exist in the app's
 * Lighting, Weather/Particles, VFX/Post-Process, or Audio controls:
 *  1. Stop-Motion Step Snap (On/Off + FPS 8–24, default 12)
 *  2. Tactile Micro-Jitter (On/Off + 0.0–3.0 mm, default 1.5 mm)
 *  3. Kinetic Leader-Line Callouts (On/Off)
 *  4. Hook Title & Takeaway Text (On/Off)
 *  5. Heat & Timer Radial Ring (On/Off)
 *  6. Burner Grate & Flame Rig (On/Off)
 *  7. Tagine Lid Cutaway Transparency (On/Off)
 */
export interface MoroccanStyleControls {
  stepSnapEnabled: boolean;
  stepSnapFps: number; // 8..24, default 12
  microJitterEnabled: boolean;
  microJitterMm: number; // 0.0..3.0, default 1.5
  showLeaderCallouts: boolean;
  showHookAndTakeawayText: boolean;
  showHeatTimerRing: boolean;
  showBurnerRig: boolean;
  lidCutawayEnabled: boolean;
  autoAppendMidaOutro: boolean; // default: true
  midaOutroLogoDataUrl?: string | null; // optional custom PNG/JPEG ceramic plate logo
}

export const DEFAULT_MOROCCAN_STYLE_CONTROLS: MoroccanStyleControls = {
  stepSnapEnabled: true,
  stepSnapFps: 12,
  microJitterEnabled: true,
  microJitterMm: 1.5,
  showLeaderCallouts: true,
  showHookAndTakeawayText: true,
  showHeatTimerRing: true,
  showBurnerRig: true,
  lidCutawayEnabled: true,
  autoAppendMidaOutro: true,
  midaOutroLogoDataUrl: null,
};

export function sanitizeMoroccanStyleControls(
  input?: Partial<MoroccanStyleControls> | null
): MoroccanStyleControls {
  const merged = { ...DEFAULT_MOROCCAN_STYLE_CONTROLS, ...(input ?? {}) };
  const rawLogo = merged.midaOutroLogoDataUrl;
  const safeLogo =
    typeof rawLogo === 'string' && rawLogo.startsWith('data:image/') ? rawLogo : null;
  return {
    stepSnapEnabled: Boolean(merged.stepSnapEnabled),
    stepSnapFps: Math.round(clamp(Number(merged.stepSnapFps) || 12, 8, 24)),
    microJitterEnabled: Boolean(merged.microJitterEnabled),
    microJitterMm: Number(clamp(Number(merged.microJitterMm ?? 1.5), 0, 3).toFixed(2)),
    showLeaderCallouts: Boolean(merged.showLeaderCallouts),
    showHookAndTakeawayText: Boolean(merged.showHookAndTakeawayText),
    showHeatTimerRing: Boolean(merged.showHeatTimerRing),
    showBurnerRig: Boolean(merged.showBurnerRig),
    lidCutawayEnabled: Boolean(merged.lidCutawayEnabled),
    autoAppendMidaOutro: Boolean(merged.autoAppendMidaOutro),
    midaOutroLogoDataUrl: safeLogo,
  };
}
