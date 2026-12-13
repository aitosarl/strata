import type { RecipeBeatOverlay, RecipeHeatLevel } from '../../types/story3d';

/**
 * Kinetic 12fps Stop-Motion Recipe HUD Renderer (Zero Generic Pills).
 *
 * Shared pixel-for-pixel across:
 *  - Live Stage preview (`Stage3DViewport.tsx` 2D HUD canvas)
 *  - Stage 9:16 MP4 export (`videoExport3d.ts` export composite canvas)
 *  - Live Moroccan Kitchen tab preview (`MoroccanKitchenTabView.tsx` 2D HUD canvas)
 *  - Moroccan Kitchen 45s A/V export (`exportAV.ts`) & `render-agent.mjs` (`heroEntry.ts`)
 *
 * Strict anti-slop graphic design rules enforced:
 *  - ZERO dark brown rounded-rectangle pills and ZERO thin beige borders.
 *  - All typography & motion graphics stay strictly inside 9:16 safe margins
 *    (>= 12% top, >= 28% bottom, >= 8% left/right, including drop shadows).
 *  - 100% deterministic 12fps stepped animation timing synced to the stop-motion rhythm.
 *
 * 4 Kinetic Motion Graphic Components:
 *  1. Title Mask-Reveal + Paper-Tape Stamp Accent (0s–4s): Borderless bold condensed display
 *     headline in warm cream (#FFF8EC) + tilted (-2 deg) cream paper-tape tag (#F4EBD9),
 *     horizontal mask-wipe + 2px vertical overshoot snap over 4 stepped frames, clean slide-out at 3.8s.
 *  2. Animated Leader-Line Prop Callouts (Prep beats): Real 3D->2D projected ingredient anchors,
 *     6px cream dot -> 2-segment elbow leader line extending over 4 stepped frames -> borderless
 *     bold condensed text + terracotta quantity block popping with 3-frame overshoot (0 -> 1.15 -> 1.0).
 *  3. Radial Heat & Timer Ring (Cook beats): Upper-left compact animated circular progress ring
 *     sweeping 0%->100%, pulsing amber/orange heat dot, borderless timer text ("8 MIN • LOW").
 *  4. Kinetic Underline Takeaway (36s–45s): Borderless bold cream text with a terracotta/gold
 *     brush underline drawing left-to-right under the payoff phrase ("never dry") across 5 stepped frames.
 */

export const SHORTS_SAFE_MARGINS = {
  topFrac: 0.132, // >= 12% from top (including drop shadow)
  bottomFrac: 0.295, // >= 28% from bottom (including brush underline & drop shadow)
  sideFrac: 0.088, // >= 8% from left & right
} as const;

export const RECIPE_OVERLAY_PALETTE = {
  textCream: '#FFF8EC',
  subCream: '#F4EBD9',
  paperTapeBg: '#F4EBD9',
  paperTapeInk: '#1D120C',
  terracottaTagBg: '#B85332',
  brushTerracotta: '#C95B34',
  brushGold: '#F0B44C',
  ringTrack: 'rgba(255, 248, 236, 0.26)',
  crispShadow: 'rgba(14, 7, 3, 0.86)',
  softShadow: 'rgba(10, 5, 2, 0.62)',
  heatColors: {
    low: '#F5B041', // Warm amber simmer
    medium: '#F27029', // Terracotta orange sear
    high: '#E54930', // High flame sear
  } satisfies Record<RecipeHeatLevel, string>,
} as const;

export interface HudCanvasRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ProjectedAnchor {
  /** Normalized X coordinate within `rect` (0 = left edge of 9:16 frame, 1 = right edge). */
  nx: number;
  /** Normalized Y coordinate within `rect` (0 = top edge of 9:16 frame, 1 = bottom edge). */
  ny: number;
}

export interface RecipeHudDrawOptions {
  /** Live 3D-projected normalized screen anchors keyed by semantic prop name ('onion', 'kefta', 'tomato', 'egg', etc.). */
  propAnchors?: Record<string, ProjectedAnchor>;
  /** Optional explicit beat duration in seconds (for timing hook title slide-out cleanly). */
  beatDurationSec?: number;
  /** Toggle Kinetic Leader-Line Callouts (Prep beats). Default true. */
  showLeaderCallouts?: boolean;
  /** Toggle Hook Title (0-4s) & Kinetic Underline Takeaway Text (36-45s). Default true. */
  showHookAndTakeawayText?: boolean;
  /** Toggle Radial Heat & Timer Ring (Cook beats). Default true. */
  showHeatTimerRing?: boolean;
  /** Stop-Motion Step Snap FPS for kinetic HUD quantization (8-24, default 12; 30 when step snap disabled). */
  stepSnapFps?: number;
}

const DISPLAY_FONT_STACK =
  '"Antonio", "Oswald", "Arial Narrow", "Impact", system-ui, sans-serif';
const EDITORIAL_FONT_STACK =
  '"Plus Jakarta Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';

const STOPMO_FPS = 12;

/**
 * Deterministic 3-frame 12fps overshoot scale snap (`0 -> 1.15 -> 1.0`).
 * Kept exported as `computeStopMoPopScale` for backwards compatibility with callers/tests.
 */
export function computeStopMoPopScale(elapsedSec: number, fps = STOPMO_FPS): number {
  if (elapsedSec < 0) return 0;
  const step = Math.floor(elapsedSec * fps);
  if (step <= 0) return 0;
  if (step === 1) return 1.15;
  return 1.0;
}

/** Applies a crisp two-pass editorial drop shadow for borderless legibility over bright tiles/wood. */
function fillBorderlessText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  fillStyle: string,
  scalePx: number,
  maxWidth?: number
): void {
  // Pass 1: Subtle ambient dark lift
  ctx.save();
  ctx.shadowColor = RECIPE_OVERLAY_PALETTE.softShadow;
  ctx.shadowBlur = Math.max(6, 12 * scalePx);
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = Math.max(2, 4 * scalePx);
  ctx.fillStyle = fillStyle;
  if (maxWidth !== undefined) ctx.fillText(text, x, y, maxWidth);
  else ctx.fillText(text, x, y);
  ctx.restore();

  // Pass 2: Tight crisp editorial drop shadow
  ctx.save();
  ctx.shadowColor = RECIPE_OVERLAY_PALETTE.crispShadow;
  ctx.shadowBlur = Math.max(2, 3.2 * scalePx);
  ctx.shadowOffsetX = Math.max(1, 1.8 * scalePx);
  ctx.shadowOffsetY = Math.max(1.5, 2.8 * scalePx);
  ctx.fillStyle = fillStyle;
  if (maxWidth !== undefined) ctx.fillText(text, x, y, maxWidth);
  else ctx.fillText(text, x, y);
  ctx.restore();
}

/** Splits an ingredient ratio string like "300g Kefta" or "1 Red Onion" into { qty, name }. */
function splitQuantityAndName(rawLabel: string): { qty: string; name: string } {
  const trimmed = rawLabel.trim();
  const m = trimmed.match(
    /^(\d+(?:\.\d+)?\s*(?:g|kg|oz|lb|ml|tbsp|tsp|cup|cups|cloves?)?|pinch)\s+(.+)$/i
  );
  if (m) {
    return {
      qty: m[1].trim(),
      name: m[2].trim().toUpperCase(),
    };
  }
  const parts = trimmed.split(/\s+/);
  if (parts.length >= 2) {
    return {
      qty: parts[0],
      name: parts.slice(1).join(' ').toUpperCase(),
    };
  }
  return { qty: '', name: trimmed.toUpperCase() };
}

/** Infers a semantic anchor key from an ingredient label when `anchorKey` is omitted (never defaults to empty tagine). */
function inferAnchorKey(label: string): string | null {
  const lower = label.toLowerCase();
  if (/onion/.test(lower)) return 'onion';
  if (/kefta|meatball|beef|lamb/.test(lower)) return 'kefta';
  if (/tomato/.test(lower)) return 'tomato';
  if (/egg/.test(lower)) return 'egg';
  if (/garlic/.test(lower)) return 'garlic';
  if (/pasta|spaghetti|noodle/.test(lower)) return 'pasta';
  if (/cumin|paprika|spice|saffron|turmeric|chili/.test(lower)) return 'spices';
  if (/herb|cilantro|parsley|basil/.test(lower)) return 'cilantro/parsley';
  return null;
}

/** Formats heat & timer label cleanly as e.g. { primary: "8 MIN • LOW", secondary: "LID ON" }. */
function formatRadialTimerCopy(
  rawLabel: string,
  heat: RecipeHeatLevel
): { primary: string; secondary: string } {
  const upper = rawLabel.trim().toUpperCase();
  const heatShort = heat === 'high' ? 'HIGH' : heat === 'medium' ? 'MED' : 'LOW';
  const minMatch = upper.match(/(\d+\s*MIN)/);
  const hasLid = /LID ON/.test(upper);
  const isSear = /SEAR/.test(upper);
  const isSizzle = /SIZZLE/.test(upper);
  const isWarmOil = /WARM OIL/.test(upper);
  const isPoach = /POACH/.test(upper);
  const isSwirl = /SWIRL/.test(upper);

  if (minMatch) {
    const secondary = hasLid
      ? 'LID ON'
      : isPoach
      ? 'POACH'
      : isSwirl
      ? 'SWIRL'
      : isSear
      ? 'SEAR'
      : 'SIMMER';
    return {
      primary: `${minMatch[1]} • ${heatShort}`,
      secondary,
    };
  }

  const action = isSizzle
    ? 'SIZZLE'
    : isWarmOil
    ? 'WARM OIL'
    : isSear
    ? 'SEAR'
    : 'COOK';
  return {
    primary: `${action} • ${heatShort}`,
    secondary: hasLid ? 'LID ON' : 'HEAT',
  };
}

/** Finds the key payoff substring in a takeaway line to receive the animated terracotta/gold brush underline. */
function resolveTakeawayHighlightSpan(text: string): { start: number; end: number } {
  const eqIdx = text.indexOf('=');
  if (eqIdx >= 0 && eqIdx < text.length - 2) {
    const after = text.slice(eqIdx + 1);
    const leadSpaces = after.length - after.trimStart().length;
    return { start: eqIdx + 1 + leadSpaces, end: text.trimEnd().length };
  }
  const forMatch = text.match(/\bfor\s+(.+)$/i);
  if (forMatch && forMatch.index !== undefined) {
    const phrase = forMatch[1].trim();
    const start = text.lastIndexOf(phrase);
    if (start >= 0) return { start, end: start + phrase.length };
  }
  const words = text.trim().split(/\s+/);
  if (words.length >= 2) {
    const tail = words.slice(-2).join(' ');
    const start = text.lastIndexOf(tail);
    if (start >= 0) return { start, end: start + tail.length };
  }
  return { start: 0, end: text.length };
}

/** Draws a tactile masking-paper-tape strip with subtle hand-torn zig-zag ends (zero border pill). */
function drawPaperTapeTag(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  w: number,
  h: number,
  scalePx: number
): void {
  const halfW = w * 0.5;
  const halfH = h * 0.5;
  const tooth = Math.max(2, 3.2 * scalePx);
  const notches = 4;
  const stepY = h / notches;

  ctx.save();
  ctx.shadowColor = RECIPE_OVERLAY_PALETTE.softShadow;
  ctx.shadowBlur = Math.max(5, 10 * scalePx);
  ctx.shadowOffsetX = Math.max(1, 2 * scalePx);
  ctx.shadowOffsetY = Math.max(2, 4 * scalePx);
  ctx.fillStyle = RECIPE_OVERLAY_PALETTE.paperTapeBg;

  ctx.beginPath();
  // Top edge left -> right
  ctx.moveTo(cx - halfW, cy - halfH);
  ctx.lineTo(cx + halfW, cy - halfH);
  // Subtle torn right edge
  for (let i = 0; i < notches; i++) {
    const yMid = cy - halfH + (i + 0.5) * stepY;
    const yEnd = cy - halfH + (i + 1) * stepY;
    ctx.lineTo(cx + halfW + (i % 2 === 0 ? tooth : -tooth * 0.45), yMid);
    ctx.lineTo(cx + halfW, yEnd);
  }
  // Bottom edge right -> left
  ctx.lineTo(cx - halfW, cy + halfH);
  // Subtle torn left edge
  for (let i = notches - 1; i >= 0; i--) {
    const yMid = cy - halfH + (i + 0.5) * stepY;
    const yStart = cy - halfH + i * stepY;
    ctx.lineTo(cx - halfW - (i % 2 === 0 ? tooth : -tooth * 0.45), yMid);
    ctx.lineTo(cx - halfW, yStart);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/**
 * Draws the active kinetic 12fps YouTube Shorts recipe graphic onto any 2D Canvas context
 * within `rect` (full 720×1280 frame on export, or centered 9:16 guide rect in Stage).
 */
export function drawRecipeShortsOverlayOnCanvas(
  ctx: CanvasRenderingContext2D,
  rect: HudCanvasRect,
  overlay: RecipeBeatOverlay | null | undefined,
  localTimeSec: number,
  localProgress: number,
  options?: RecipeHudDrawOptions
): void {
  if (!overlay || rect.w < 40 || rect.h < 60) return;

  // Respect Moroccan HUD visibility toggles identically across live preview and MP4 export
  if (overlay.kind === 'ingredient_pills' && options?.showLeaderCallouts === false) return;
  if (
    (overlay.kind === 'hook_title' || overlay.kind === 'takeaway_rule') &&
    options?.showHookAndTakeawayText === false
  ) {
    return;
  }
  if (overlay.kind === 'heat_timer' && options?.showHeatTimerRing === false) return;

  const hudFps = Math.max(8, Math.min(30, options?.stepSnapFps ?? STOPMO_FPS));

  const scalePx = rect.w / 720;
  const safeLeft = rect.x + rect.w * SHORTS_SAFE_MARGINS.sideFrac;
  const safeRight = rect.x + rect.w * (1 - SHORTS_SAFE_MARGINS.sideFrac);
  const safeMaxW = safeRight - safeLeft;
  const safeCenterX = rect.x + rect.w * 0.5;
  const safeTopY = rect.y + rect.h * SHORTS_SAFE_MARGINS.topFrac;
  const safeBottomEdgeY = rect.y + rect.h * (1 - SHORTS_SAFE_MARGINS.bottomFrac);

  ctx.save();
  ctx.textBaseline = 'middle';

  switch (overlay.kind) {
    // -----------------------------------------------------------------------
    // 1. TITLE MASK-REVEAL + PAPER-TAPE STAMP ACCENT (0s–4s)
    // -----------------------------------------------------------------------
    case 'hook_title': {
      const durationSec = options?.beatDurationSec ?? overlay.durationSec ?? 4.0;
      const exitStartSec = Math.max(0.8, durationSec - 0.2);
      const exitElapsed = localTimeSec - exitStartSec;

      // Clean stepped slide-out at 3.8s (final 0.2s of hook beat)
      let exitShiftX = 0;
      let exitAlpha = 1;
      if (exitElapsed >= 0) {
        const exitStep = Math.floor(exitElapsed * hudFps);
        if (exitStep >= 2) break; // Fully slid out
        exitShiftX = exitStep === 0 ? -rect.w * 0.14 : -rect.w * 0.42;
        exitAlpha = exitStep === 0 ? 0.78 : 0.36;
      }

      const step = Math.floor(Math.max(0, localTimeSec) * hudFps);
      // 4 stepped 12fps frames horizontal mask-wipe + 2px vertical overshoot snap
      const wipeFrac =
        step <= 0 ? 0.28 : step === 1 ? 0.58 : step === 2 ? 0.86 : 1.0;
      const overshootY =
        step <= 0
          ? 4 * scalePx
          : step === 1
          ? -2 * scalePx // Crisp 2px vertical overshoot snap!
          : step === 2
          ? 1 * scalePx
          : 0;

      const titleText = overlay.title.trim().toUpperCase();
      const subtitleText = overlay.subtitle.trim();

      let titleFontPx = Math.max(24, Math.round(rect.w * 0.112));
      ctx.font = `700 ${titleFontPx}px ${DISPLAY_FONT_STACK}`;
      const rawTitleW = ctx.measureText(titleText).width;
      if (rawTitleW > safeMaxW && rawTitleW > 1) {
        titleFontPx = Math.max(18, Math.floor(titleFontPx * (safeMaxW / rawTitleW)));
        ctx.font = `700 ${titleFontPx}px ${DISPLAY_FONT_STACK}`;
      }
      const titleW = Math.min(safeMaxW, ctx.measureText(titleText).width);
      const titleH = titleFontPx * 1.06;
      const titleCenterY = safeTopY + titleH * 0.54;

      ctx.globalAlpha = exitAlpha;

      // Masked horizontal reveal for borderless condensed title
      ctx.save();
      const clipPad = Math.max(12, 18 * scalePx);
      const clipLeft = safeCenterX - titleW * 0.5 - clipPad + exitShiftX;
      const clipW = (titleW + clipPad * 2) * wipeFrac;
      ctx.beginPath();
      ctx.rect(clipLeft, safeTopY - clipPad, clipW, titleH + clipPad * 2);
      ctx.clip();

      ctx.font = `700 ${titleFontPx}px ${DISPLAY_FONT_STACK}`;
      ctx.textAlign = 'center';
      fillBorderlessText(
        ctx,
        titleText,
        safeCenterX + exitShiftX,
        titleCenterY + overshootY,
        RECIPE_OVERLAY_PALETTE.textCream,
        scalePx,
        safeMaxW
      );
      ctx.restore();

      // Tilted (-2 deg) cream paper-tape stamp tag underneath for the 3-word hook
      if (subtitleText && step >= 2) {
        const subFontPx = Math.max(11, Math.round(rect.w * 0.035));
        ctx.font = `700 ${subFontPx}px ${EDITORIAL_FONT_STACK}`;
        const padX = Math.round(rect.w * 0.036);
        const padY = Math.round(rect.h * 0.0085);
        const subTextW = Math.min(safeMaxW - padX * 2, ctx.measureText(subtitleText).width);
        const tapeW = Math.min(safeMaxW * 0.92, subTextW + padX * 2);
        const tapeH = Math.round(subFontPx * 1.18 + padY * 2);

        const tapeScale = step === 2 ? 0.88 : step === 3 ? 1.08 : 1.0;
        const tapeAngleDeg = step === 2 ? -3.4 : step === 3 ? -1.3 : -2.0;
        const tapeCx = safeCenterX + exitShiftX;
        const tapeCy = safeTopY + titleH + Math.round(rect.h * 0.015) + tapeH * 0.5;

        ctx.save();
        ctx.translate(tapeCx, tapeCy);
        ctx.rotate((tapeAngleDeg * Math.PI) / 180);
        ctx.scale(tapeScale, tapeScale);
        ctx.translate(-tapeCx, -tapeCy);

        drawPaperTapeTag(ctx, tapeCx, tapeCy, tapeW, tapeH, scalePx);

        ctx.fillStyle = RECIPE_OVERLAY_PALETTE.paperTapeInk;
        ctx.font = `700 ${subFontPx}px ${EDITORIAL_FONT_STACK}`;
        ctx.textAlign = 'center';
        ctx.fillText(subtitleText, tapeCx, tapeCy + 0.5 * scalePx, tapeW - padX * 1.6);
        ctx.restore();
      }
      break;
    }

    // -----------------------------------------------------------------------
    // 2. ANIMATED LEADER-LINE PROP CALLOUTS (Prep beats, max 2 simultaneous)
    // -----------------------------------------------------------------------
    case 'ingredient_pills': {
      const callouts = overlay.pills.slice(0, 2);
      if (callouts.length === 0) break;

      const anchors = options?.propAnchors ?? {};
      const nameFontPx = Math.max(14, Math.round(rect.w * 0.049));
      const qtyFontPx = Math.max(11, Math.round(rect.w * 0.033));
      const dotR = Math.max(3, Math.round(rect.w * 0.0062)); // ~4.5px radius -> crisp 6-9px cream dot
      const lineWidth = Math.max(1.8, 2.6 * scalePx);
      const tagPadX = Math.round(rect.w * 0.018);
      const tagPadY = Math.round(rect.h * 0.0045);
      const tagGap = Math.round(rect.w * 0.016);

      // Precompute non-overlapping label targets inside strict safe margins
      const placedLabelYs: number[] = [];

      for (let i = 0; i < callouts.length; i++) {
        const item = callouts[i];
        const elapsed = localTimeSec - item.spawnOffsetSec;
        if (elapsed < 0) continue;

        // STRICT MESH-LOCKED CALLOUT RULE:
        // Never point to empty space or a fallback coordinate. Only render if bound to a
        // currently visible Three.js Object3D's live world-to-screen projection.
        const inferredKey = item.anchorKey ?? inferAnchorKey(item.label);
        const rawAnchor =
          (item.targetPropId ? anchors[item.targetPropId] : undefined) ??
          (inferredKey ? anchors[inferredKey] : undefined);
        if (
          !rawAnchor ||
          !Number.isFinite(rawAnchor.nx) ||
          !Number.isFinite(rawAnchor.ny) ||
          rawAnchor.nx < 0.02 ||
          rawAnchor.nx > 0.98 ||
          rawAnchor.ny < 0.02 ||
          rawAnchor.ny > 0.98
        ) {
          continue;
        }

        const step = Math.floor(elapsed * hudFps);
        // 4 stepped frames for 2-segment elbow leader line extension
        const lineT =
          step <= 0 ? 0.25 : step === 1 ? 0.55 : step === 2 ? 0.85 : 1.0;
        // 3-frame overshoot scale (0 -> 1.15 -> 1.0) right as the elbow line reaches the label
        const labelScale = step <= 2 ? 0 : step === 3 ? 1.15 : 1.0;

        // Anchor dot locked directly onto the live projected 3D prop center (within frame bounds)
        const anchorX = Math.max(
          safeLeft + dotR * 2,
          Math.min(safeRight - dotR * 2, rect.x + rawAnchor.nx * rect.w)
        );
        const anchorY = Math.max(
          safeTopY + rect.h * 0.04,
          Math.min(safeBottomEdgeY - rect.h * 0.04, rect.y + rawAnchor.ny * rect.h)
        );

        const { qty, name } = splitQuantityAndName(item.label);
        ctx.font = `700 ${qtyFontPx}px ${EDITORIAL_FONT_STACK}`;
        const qtyTextW = qty ? ctx.measureText(qty).width : 0;
        const qtyBoxW = qty ? qtyTextW + tagPadX * 2 : 0;
        const qtyBoxH = Math.round(qtyFontPx * 1.15 + tagPadY * 2);

        ctx.font = `700 ${nameFontPx}px ${DISPLAY_FONT_STACK}`;
        const nameW = ctx.measureText(name).width;
        const labelTotalW = Math.min(
          safeMaxW * 0.82,
          (qty ? qtyBoxW + tagGap : 0) + nameW
        );
        const labelH = Math.max(nameFontPx * 1.1, qtyBoxH);

        // Smart side selection so diagonal + horizontal shelf NEVER crosses into label text
        const diagRise = Math.round(rect.h * (i === 0 ? 0.115 : 0.105));
        const diagRun = Math.round(rect.w * 0.068);
        const shelfLen = Math.round(rect.w * 0.048);
        const labelGap = Math.round(rect.w * 0.018);
        const neededReach = diagRun + shelfLen + labelGap + labelTotalW;

        const roomRight = safeRight - anchorX;
        const roomLeft = anchorX - safeLeft;
        let goRight: boolean;
        if (roomRight >= neededReach && roomLeft >= neededReach) {
          goRight = callouts.length === 2 ? i === 1 : rawAnchor.nx < 0.5;
        } else {
          goRight = roomRight >= roomLeft;
        }

        let elbowY = Math.max(safeTopY + labelH * 0.65, anchorY - diagRise);
        // If anchor is already high in frame (e.g. tagine bowl near top), route downward cleanly inside safe zone
        if (anchorY - safeTopY < rect.h * 0.14) {
          elbowY = Math.min(safeBottomEdgeY - labelH * 0.8, anchorY + Math.round(rect.h * 0.105));
        }

        // Prevent vertical collision with previous callout
        for (const prevY of placedLabelYs) {
          if (Math.abs(elbowY - prevY) < labelH * 1.75) {
            const shiftedDown = prevY + labelH * 1.95;
            const shiftedUp = prevY - labelH * 1.95;
            elbowY =
              shiftedUp >= safeTopY + labelH * 0.65
                ? shiftedUp
                : Math.min(safeBottomEdgeY - labelH * 0.75, shiftedDown);
          }
        }
        placedLabelYs.push(elbowY);

        // Compute guaranteed non-overlapping 2-segment diagonal elbow + horizontal shelf
        const availSide = Math.max(40, goRight ? roomRight : roomLeft);
        const actualDiag = Math.max(16 * scalePx, Math.min(diagRun, availSide - labelTotalW - labelGap - 18 * scalePx));
        const actualShelf = Math.max(14 * scalePx, Math.min(shelfLen, availSide - labelTotalW - labelGap - actualDiag));

        const elbowX = goRight ? anchorX + actualDiag : anchorX - actualDiag;
        const shelfEndX = goRight ? elbowX + actualShelf : elbowX - actualShelf;
        const labelLeftX = goRight
          ? Math.min(safeRight - labelTotalW, shelfEndX + labelGap)
          : Math.max(safeLeft, shelfEndX - labelGap - labelTotalW);
        const preferRight = goRight;

        // Compute 2-segment path length for stepped extension over 4 frames
        const seg1Dx = elbowX - anchorX;
        const seg1Dy = elbowY - anchorY;
        const seg1Len = Math.hypot(seg1Dx, seg1Dy);
        const seg2Dx = shelfEndX - elbowX;
        const seg2Len = Math.abs(seg2Dx);
        const totalLen = Math.max(1, seg1Len + seg2Len);
        const drawLen = totalLen * lineT;

        // Draw 2-segment elbow leader line (with crisp dark shadow under warm cream stroke)
        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(anchorX, anchorY);
        if (drawLen <= seg1Len) {
          const frac1 = drawLen / Math.max(1, seg1Len);
          ctx.lineTo(anchorX + seg1Dx * frac1, anchorY + seg1Dy * frac1);
        } else {
          ctx.lineTo(elbowX, elbowY);
          const frac2 = Math.min(1, (drawLen - seg1Len) / Math.max(1, seg2Len));
          ctx.lineTo(elbowX + seg2Dx * frac2, elbowY);
        }
        // Dark shadow pass for contrast
        ctx.strokeStyle = RECIPE_OVERLAY_PALETTE.crispShadow;
        ctx.lineWidth = lineWidth + 2.2 * scalePx;
        ctx.stroke();
        // Crisp warm cream leader line
        ctx.strokeStyle = RECIPE_OVERLAY_PALETTE.textCream;
        ctx.lineWidth = lineWidth;
        ctx.stroke();
        ctx.restore();

        // Draw 6px cream anchor dot on the 3D prop (with crisp dark ring halo)
        ctx.save();
        ctx.fillStyle = RECIPE_OVERLAY_PALETTE.crispShadow;
        ctx.beginPath();
        ctx.arc(anchorX, anchorY, dotR + 1.8 * scalePx, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = RECIPE_OVERLAY_PALETTE.textCream;
        ctx.beginPath();
        ctx.arc(anchorX, anchorY, dotR, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        // Pop in terracotta quantity stamp + borderless bold condensed cream text (0 -> 1.15 -> 1.0)
        if (labelScale > 0) {
          const pivotX = preferRight ? labelLeftX : labelLeftX + labelTotalW;
          const pivotY = elbowY;

          ctx.save();
          ctx.translate(pivotX, pivotY);
          ctx.scale(labelScale, labelScale);
          ctx.translate(-pivotX, -pivotY);

          let cursorX = labelLeftX;

          if (qty) {
            const qy = elbowY - qtyBoxH * 0.5;
            // Compact flat terracotta clay quantity block (sharp editorial 3px corner, zero beige border)
            ctx.save();
            ctx.shadowColor = RECIPE_OVERLAY_PALETTE.softShadow;
            ctx.shadowBlur = Math.max(4, 8 * scalePx);
            ctx.shadowOffsetY = Math.max(1.5, 3 * scalePx);
            ctx.fillStyle = RECIPE_OVERLAY_PALETTE.terracottaTagBg;
            ctx.beginPath();
            ctx.roundRect(cursorX, qy, qtyBoxW, qtyBoxH, Math.max(2, 3.5 * scalePx));
            ctx.fill();
            ctx.restore();

            ctx.fillStyle = RECIPE_OVERLAY_PALETTE.textCream;
            ctx.font = `800 ${qtyFontPx}px ${EDITORIAL_FONT_STACK}`;
            ctx.textAlign = 'center';
            ctx.fillText(qty, cursorX + qtyBoxW * 0.5, elbowY + 0.5 * scalePx);
            cursorX += qtyBoxW + tagGap;
          }

          ctx.font = `700 ${nameFontPx}px ${DISPLAY_FONT_STACK}`;
          ctx.textAlign = 'left';
          const availNameW = Math.max(20, safeRight - cursorX);
          fillBorderlessText(
            ctx,
            name,
            cursorX,
            elbowY + 0.5 * scalePx,
            RECIPE_OVERLAY_PALETTE.textCream,
            scalePx,
            availNameW
          );

          ctx.restore();
        }
      }
      break;
    }

    // -----------------------------------------------------------------------
    // 3. RADIAL HEAT & TIMER RING (Cook beats, Upper-Left, Borderless)
    // -----------------------------------------------------------------------
    case 'heat_timer': {
      const step = Math.floor(Math.max(0, localTimeSec) * hudFps);
      const enterScale = step <= 0 ? 0.84 : step === 1 ? 1.06 : 1.0;

      const heatColor = RECIPE_OVERLAY_PALETTE.heatColors[overlay.heat];
      const { primary, secondary } = formatRadialTimerCopy(overlay.label, overlay.heat);

      const ringR = Math.max(16, Math.round(rect.w * 0.044));
      const strokeW = Math.max(3.5, 5.2 * scalePx);
      const ringCx = safeLeft + ringR + strokeW * 0.6;
      const ringCy = safeTopY + ringR + strokeW * 0.6;

      // Quantize progress sweep to 12fps steps from 0% to 100%
      const [p0, p1] = overlay.progressRange ?? [0, 1];
      const clampedU = Math.max(0, Math.min(1, localProgress));
      const steppedU = Math.floor(clampedU * 48) / 48;
      const sweepFrac = Math.max(0.03, Math.min(1, p0 + (p1 - p0) * steppedU));

      ctx.save();
      ctx.translate(ringCx, ringCy);
      ctx.scale(enterScale, enterScale);
      ctx.translate(-ringCx, -ringCy);

      // Subtle dark backing halo under ring strokes (NO solid dark box — purely stroke shadow)
      ctx.save();
      ctx.strokeStyle = RECIPE_OVERLAY_PALETTE.crispShadow;
      ctx.lineWidth = strokeW + 2.8 * scalePx;
      ctx.beginPath();
      ctx.arc(ringCx, ringCy, ringR, 0, Math.PI * 2);
      ctx.stroke();

      // Cream track circle
      ctx.strokeStyle = RECIPE_OVERLAY_PALETTE.ringTrack;
      ctx.lineWidth = strokeW;
      ctx.beginPath();
      ctx.arc(ringCx, ringCy, ringR, 0, Math.PI * 2);
      ctx.stroke();

      // Sweeping circular progress arc (0% -> 100% clockwise from 12 o'clock)
      const startAngle = -Math.PI * 0.5;
      const endAngle = startAngle + Math.PI * 2 * sweepFrac;
      ctx.strokeStyle = heatColor;
      ctx.lineWidth = strokeW + 0.6 * scalePx;
      ctx.lineCap = 'round';
      ctx.shadowColor = RECIPE_OVERLAY_PALETTE.softShadow;
      ctx.shadowBlur = Math.max(4, 8 * scalePx);
      ctx.beginPath();
      ctx.arc(ringCx, ringCy, ringR, startAngle, endAngle);
      ctx.stroke();
      ctx.restore();

      // Pulsing amber/orange heat dot inside ring center (12fps stepped sinusoidal pulse)
      const pulse01 = 0.5 + 0.5 * Math.sin(step * 0.72);
      const coreDotR = Math.max(4.5, ringR * (0.28 + pulse01 * 0.1));
      const haloR = coreDotR * (1.65 + pulse01 * 0.45);

      ctx.save();
      const grad = ctx.createRadialGradient(ringCx, ringCy, coreDotR * 0.2, ringCx, ringCy, haloR);
      grad.addColorStop(0, heatColor);
      grad.addColorStop(0.55, `${heatColor}88`);
      grad.addColorStop(1, `${heatColor}00`);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(ringCx, ringCy, haloR, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = heatColor;
      ctx.beginPath();
      ctx.arc(ringCx, ringCy, coreDotR, 0, Math.PI * 2);
      ctx.fill();

      // Warm cream specular core inside heat dot
      ctx.fillStyle = RECIPE_OVERLAY_PALETTE.textCream;
      ctx.globalAlpha = 0.65 + pulse01 * 0.25;
      ctx.beginPath();
      ctx.arc(ringCx - coreDotR * 0.2, ringCy - coreDotR * 0.2, coreDotR * 0.34, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Borderless crisp condensed timer text right of the ring ("8 MIN • LOW" + "LID ON")
      const textX = ringCx + ringR + Math.round(rect.w * 0.032);
      const availTextW = Math.max(40, safeRight - textX);
      const primaryFontPx = Math.max(15, Math.round(rect.w * 0.056));
      const secondaryFontPx = Math.max(10, Math.round(rect.w * 0.026));

      ctx.textAlign = 'left';
      ctx.font = `700 ${primaryFontPx}px ${DISPLAY_FONT_STACK}`;
      fillBorderlessText(
        ctx,
        primary,
        textX,
        ringCy - secondaryFontPx * 0.58,
        RECIPE_OVERLAY_PALETTE.textCream,
        scalePx,
        availTextW
      );

      ctx.font = `700 ${secondaryFontPx}px ${EDITORIAL_FONT_STACK}`;
      fillBorderlessText(
        ctx,
        secondary,
        textX,
        ringCy + primaryFontPx * 0.56,
        RECIPE_OVERLAY_PALETTE.subCream,
        scalePx * 0.85,
        availTextW
      );

      ctx.restore();
      break;
    }

    // -----------------------------------------------------------------------
    // 4. KINETIC UNDERLINE TAKEAWAY (36s–45s / final beat, Borderless)
    // -----------------------------------------------------------------------
    case 'takeaway_rule': {
      const text = overlay.text.trim();
      if (!text) break;

      const step = Math.floor(Math.max(0, localTimeSec) * hudFps);
      const textYShift = step <= 0 ? 4 * scalePx : step === 1 ? -1.5 * scalePx : 0;

      let fontPx = Math.max(16, Math.round(rect.w * 0.068));
      ctx.font = `700 ${fontPx}px ${DISPLAY_FONT_STACK}`;
      const rawW = ctx.measureText(text).width;
      if (rawW > safeMaxW && rawW > 1) {
        fontPx = Math.max(13, Math.floor(fontPx * (safeMaxW / rawW)));
        ctx.font = `700 ${fontPx}px ${DISPLAY_FONT_STACK}`;
      }
      const totalTextW = Math.min(safeMaxW, ctx.measureText(text).width);
      const brushH = Math.max(5, Math.round(rect.h * 0.0085));
      const brushGap = Math.round(fontPx * 0.68); // Clear descender breathing room for 'y' / 'g'

      // Keep both text AND brush underline + shadow strictly above the 28% bottom Shorts margin
      const textY = safeBottomEdgeY - brushH - brushGap - 4 * scalePx;

      ctx.font = `700 ${fontPx}px ${DISPLAY_FONT_STACK}`;
      ctx.textAlign = 'center';
      fillBorderlessText(
        ctx,
        text,
        safeCenterX,
        textY + textYShift,
        RECIPE_OVERLAY_PALETTE.textCream,
        scalePx,
        safeMaxW
      );

      // Animated terracotta/gold brush underline drawing left-to-right across 5 stepped frames
      const brushStep = Math.floor(Math.max(0, localTimeSec - 0.16) * hudFps);
      if (localTimeSec >= 0.16) {
        const brushFrac =
          brushStep <= 0
            ? 0.2
            : brushStep === 1
            ? 0.42
            : brushStep === 2
            ? 0.65
            : brushStep === 3
            ? 0.86
            : 1.0;

        const span = resolveTakeawayHighlightSpan(text);
        const textStartX = safeCenterX - totalTextW * 0.5;
        const prefixW = ctx.measureText(text.slice(0, span.start)).width;
        const targetW = ctx.measureText(text.slice(span.start, span.end)).width;
        const scaleFit = rawW > safeMaxW ? safeMaxW / rawW : 1;

        const uStartX = textStartX + prefixW * scaleFit - 3 * scalePx;
        const uFullW = Math.max(24 * scalePx, targetW * scaleFit + 6 * scalePx);
        const uEndX = uStartX + uFullW * brushFrac;
        const uY = textY + brushGap;

        const drawBrushCurve = (
          yOffset: number,
          widthPx: number,
          color: string,
          archPx: number
        ) => {
          ctx.save();
          ctx.strokeStyle = color;
          ctx.lineWidth = widthPx;
          ctx.lineCap = 'round';
          ctx.beginPath();
          const midX = (uStartX + uEndX) * 0.5;
          ctx.moveTo(uStartX, uY + yOffset + 1.2 * scalePx);
          ctx.quadraticCurveTo(midX, uY + yOffset - archPx, uEndX, uY + yOffset + 0.5 * scalePx);
          ctx.stroke();
          ctx.restore();
        };

        // Crisp dark ground shadow beneath brush stroke
        drawBrushCurve(2.2 * scalePx, brushH + 2.4 * scalePx, RECIPE_OVERLAY_PALETTE.softShadow, 2.5 * scalePx);
        // Primary terracotta clay brush sweep
        drawBrushCurve(0, brushH, RECIPE_OVERLAY_PALETTE.brushTerracotta, 2.8 * scalePx);
        // Warm gold dry-brush highlight ridge on top
        drawBrushCurve(-1.2 * scalePx, brushH * 0.44, RECIPE_OVERLAY_PALETTE.brushGold, 3.2 * scalePx);
      }
      break;
    }
  }

  ctx.restore();
}

/**
 * Resolves the active kinetic YouTube Shorts overlay for the built-in 45s Kefta & Egg Tagine
 * demo timeline (used identically by MoroccanKitchenTabView, exportAV.ts, and heroEntry.ts).
 */
export function resolveDemo45sRecipeOverlay(timeSec: number): {
  overlay: RecipeBeatOverlay;
  localTimeSec: number;
  localProgress: number;
  beatDurationSec: number;
} {
  const t = Math.max(0, Math.min(45, timeSec));

  // 0s–4s: Title Mask-Reveal + Tilted Paper-Tape Stamp (slides out cleanly at 3.8s)
  if (t < 4.0) {
    return {
      overlay: {
        kind: 'hook_title',
        title: 'KEFTA & EGG TAGINE',
        subtitle: '3 ingredients, zero guessing',
        durationSec: 4.0,
      },
      localTimeSec: t,
      localProgress: t / 4.0,
      beatDurationSec: 4.0,
    };
  }

  // 4s–8.5s: Prep Beat A — Leader-Line Callouts strictly mesh-locked to live Onion & 2 Tomatoes on board
  if (t < 8.5) {
    return {
      overlay: {
        kind: 'ingredient_pills',
        pills: [
          { label: '1 Red Onion', dotColor: '#c85a7c', spawnOffsetSec: 0.35, anchorKey: 'onion' },
          { label: '2 Tomatoes', dotColor: '#d9381e', spawnOffsetSec: 0.85, anchorKey: 'tomato' },
        ],
      },
      localTimeSec: t - 4.0,
      localProgress: (t - 4.0) / 4.5,
      beatDurationSec: 4.5,
    };
  }

  // 8.5s–13s: Prep Beat B — Leader-Line Callouts strictly mesh-locked to live Kefta grid & Ceramic Cumin Pinch Bowl
  if (t < 13.0) {
    return {
      overlay: {
        kind: 'ingredient_pills',
        pills: [
          { label: '300g Kefta', dotColor: '#8d5336', spawnOffsetSec: 0.25, anchorKey: 'kefta' },
          { label: '1 tsp Cumin', dotColor: '#b88a28', spawnOffsetSec: 0.95, anchorKey: 'spices' },
        ],
      },
      localTimeSec: t - 8.5,
      localProgress: (t - 8.5) / 4.5,
      beatDurationSec: 4.5,
    };
  }

  // 13s–24s: Oil & Sear Radial Heat Ring (synced 1:1 with 3D burner flame ring)
  if (t < 16.4) {
    return {
      overlay: {
        kind: 'heat_timer',
        heat: 'medium',
        label: 'MEDIUM HEAT • WARM OIL',
      },
      localTimeSec: t - 13.0,
      localProgress: (t - 13.0) / 3.4,
      beatDurationSec: 3.4,
    };
  }
  if (t < 24.0) {
    return {
      overlay: {
        kind: 'heat_timer',
        heat: 'high',
        label: 'HIGH HEAT • SEAR',
      },
      localTimeSec: t - 16.4,
      localProgress: (t - 16.4) / 7.6,
      beatDurationSec: 7.6,
    };
  }

  // 24s–36s: Simmer & Lid Cutaway Radial Heat & Timer Ring ("8 MIN • LOW")
  if (t < 36.0) {
    return {
      overlay: {
        kind: 'heat_timer',
        heat: 'low',
        label: 'LOW HEAT • LID ON • 8 MIN',
      },
      localTimeSec: t - 24.0,
      localProgress: (t - 24.0) / 12.0,
      beatDurationSec: 12.0,
    };
  }

  // 36s–45s: Kinetic Brush-Underline Takeaway ("Low heat + lid on = never dry")
  return {
    overlay: {
      kind: 'takeaway_rule',
      text: 'Low heat + lid on = never dry',
    },
    localTimeSec: t - 36.0,
    localProgress: (t - 36.0) / 9.0,
    beatDurationSec: 9.0,
  };
}
