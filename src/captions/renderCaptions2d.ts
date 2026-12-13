import {
  sanitizeCaptionStyle,
  type CaptionCue,
  type CaptionStyleConfig,
  type CaptionWordTiming,
} from './captionStyle';

export interface CaptionRenderRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface ResolvedWord {
  raw: string;
  display: string;
  startSec: number;
  endSec: number;
  width: number;
  index: number;
}

interface WrappedLine {
  words: ResolvedWord[];
  width: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function easeOutCubic(t: number): number {
  const u = clamp(t, 0, 1);
  return 1 - Math.pow(1 - u, 3);
}

function hexToRgba(hex: string, opacity: number): string {
  const clean = hex.replace('#', '').trim();
  let r = 10;
  let g = 14;
  let b = 22;
  if (clean.length === 3) {
    r = parseInt(clean[0] + clean[0], 16);
    g = parseInt(clean[1] + clean[1], 16);
    b = parseInt(clean[2] + clean[2], 16);
  } else if (clean.length >= 6) {
    r = parseInt(clean.slice(0, 2), 16);
    g = parseInt(clean.slice(2, 4), 16);
    b = parseInt(clean.slice(4, 6), 16);
  }
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) {
    return `rgba(10, 14, 22, ${clamp(opacity, 0, 1).toFixed(3)})`;
  }
  return `rgba(${r}, ${g}, ${b}, ${clamp(opacity, 0, 1).toFixed(3)})`;
}

function applyTextTransform(
  text: string,
  transform: CaptionStyleConfig['textTransform']
): string {
  if (transform === 'uppercase') return text.toUpperCase();
  if (transform === 'lowercase') return text.toLowerCase();
  return text;
}

/** Measures text width with deterministic custom tracking (letterSpacingPx). */
function measureTrackedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  letterSpacingPx: number
): number {
  if (!text) return 0;
  if (Math.abs(letterSpacingPx) < 0.05) {
    return ctx.measureText(text).width;
  }
  let total = 0;
  for (let i = 0; i < text.length; i++) {
    total += ctx.measureText(text[i]).width;
    if (i < text.length - 1) total += letterSpacingPx;
  }
  return total;
}

/** Draws text (stroke or fill) with deterministic custom tracking (letterSpacingPx). */
function drawTrackedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  letterSpacingPx: number,
  mode: 'fill' | 'stroke'
): void {
  if (!text) return;
  if (Math.abs(letterSpacingPx) < 0.05) {
    if (mode === 'stroke') {
      ctx.strokeText(text, x, y);
    } else {
      ctx.fillText(text, x, y);
    }
    return;
  }
  let cursor = x;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (mode === 'stroke') {
      ctx.strokeText(ch, cursor, y);
    } else {
      ctx.fillText(ch, cursor, y);
    }
    cursor += ctx.measureText(ch).width + letterSpacingPx;
  }
}

function resolveCueWords(cue: CaptionCue, style: CaptionStyleConfig): CaptionWordTiming[] {
  if (cue.words && cue.words.length > 0) {
    return cue.words
      .filter((w) => w.text.trim().length > 0)
      .map((w) => ({
        text: applyTextTransform(w.text.trim(), style.textTransform),
        startSec: w.startSec,
        endSec: Math.max(w.startSec + 0.01, w.endSec),
      }));
  }

  const tokens = cue.text
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (tokens.length === 0) return [];

  const dur = Math.max(0.05, cue.endSec - cue.startSec);
  const perWord = dur / tokens.length;

  return tokens.map((tok, i) => ({
    text: applyTextTransform(tok, style.textTransform),
    startSec: cue.startSec + i * perWord,
    endSec: cue.startSec + (i + 1) * perWord,
  }));
}

function findActiveCue(cues: CaptionCue[], evalTime: number): CaptionCue | null {
  let match: CaptionCue | null = null;
  for (let i = 0; i < cues.length; i++) {
    const c = cues[i];
    if (!c.text.trim()) continue;
    if (evalTime >= c.startSec && evalTime <= c.endSec) {
      if (!match || c.startSec >= match.startSec) {
        match = c;
      }
    }
  }
  return match;
}

/**
 * Shared Pure Deterministic Canvas 2D Caption Renderer (`renderCaptions2d`).
 *
 * Used identically by:
 *  - Live 3D Stage preview overlay (`Stage3DViewport.tsx`)
 *  - Offline WebCodecs/WebM MP4 exporter (`src/scene3d/videoExport3d.ts`)
 *
 * Scales typography, stroke, shadows, and backing box strictly relative to `rect.h`
 * (1080p baseline) so 720x1280 (9:16), 1280x720 (16:9), 1:1, and live preview match 1:1.
 */
export function renderCaptions2d(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  timeSec: number,
  cues: CaptionCue[],
  rawStyle: CaptionStyleConfig,
  frameRect?: CaptionRenderRect
): void {
  const style = sanitizeCaptionStyle(rawStyle);
  if (!style.enabled || cues.length === 0) return;

  const rectX = frameRect ? frameRect.x : 0;
  const rectY = frameRect ? frameRect.y : 0;
  const rectW = frameRect ? frameRect.w : width;
  const rectH = frameRect ? frameRect.h : height;
  if (rectW <= 4 || rectH <= 4) return;

  // Deterministic cadence snapping (12fps-stepped vs smooth)
  const evalTime =
    style.cadence === '12fps-stepped' ? Math.floor(timeSec * 12) / 12 : timeSec;

  const activeCue = findActiveCue(cues, evalTime);
  if (!activeCue) return;

  const timedWords = resolveCueWords(activeCue, style);
  if (timedWords.length === 0) return;

  // Scale relative to canvas height (1080px reference) with gentle width awareness for 9:16
  // so proportions stay crisp and identical across 720x1280, 1280x720, and 1:1 exports.
  const heightScale = rectH / 1080;
  const aspectFactor = rectW < rectH ? 0.86 : 1.0;
  const scale = heightScale * aspectFactor;

  const fontSizePx = Math.max(12, style.fontSize * scale);
  const letterSpacingPx = fontSizePx * style.letterSpacing;
  const lineHeightPx = fontSizePx * style.lineHeight;
  const strokeWidthPx = style.strokeWidth * scale;
  const shadowBlurPx = style.shadowBlur * scale;
  const shadowOffsetYPx = style.shadowOffsetY * scale;
  const padXPx = style.boxPaddingX * scale;
  const padYPx = style.boxPaddingY * scale;
  const radiusPx = style.boxRadius * scale;

  ctx.save();
  ctx.translate(rectX, rectY);
  ctx.font = `${style.fontWeight} ${fontSizePx.toFixed(2)}px ${style.fontFamily}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;

  const spaceW = Math.max(fontSizePx * 0.24, ctx.measureText(' ').width + letterSpacingPx);
  const maxBoxWidth = rectW * (style.maxWidthPercent / 100);
  const maxTextWidth = Math.max(fontSizePx * 2, maxBoxWidth - (style.boxEnabled ? padXPx * 2 : 0));

  const measuredWords: ResolvedWord[] = timedWords.map((w, index) => ({
    raw: w.text,
    display: w.text,
    startSec: w.startSec,
    endSec: w.endSec,
    width: measureTrackedText(ctx, w.text, letterSpacingPx),
    index,
  }));

  // Wrap into lines respecting both maxWordsPerLine and maxWidthPercent
  const lines: WrappedLine[] = [];
  let currentLine: ResolvedWord[] = [];
  let currentLineW = 0;

  for (const word of measuredWords) {
    const nextW =
      currentLine.length === 0 ? word.width : currentLineW + spaceW + word.width;
    const exceedsWords = currentLine.length >= style.maxWordsPerLine;
    const exceedsWidth = currentLine.length > 0 && nextW > maxTextWidth;

    if (exceedsWords || exceedsWidth) {
      lines.push({ words: currentLine, width: currentLineW });
      currentLine = [word];
      currentLineW = word.width;
    } else {
      currentLine.push(word);
      currentLineW = nextW;
    }
  }
  if (currentLine.length > 0) {
    lines.push({ words: currentLine, width: currentLineW });
  }

  const maxRenderedLineW = lines.reduce((m, l) => Math.max(m, l.width), 0);
  const textBlockH =
    lines.length > 1 ? (lines.length - 1) * lineHeightPx + fontSizePx : fontSizePx;
  const boxW = style.boxEnabled ? maxRenderedLineW + padXPx * 2 : maxRenderedLineW;
  const boxH = style.boxEnabled ? textBlockH + padYPx * 2 : textBlockH;

  // Vertical placement: anchor + offsetYPercent
  const anchorBaseY =
    style.anchor === 'top'
      ? rectH * 0.14
      : style.anchor === 'center'
        ? rectH * 0.5
        : rectH * 0.84;

  const rawCenterY = anchorBaseY + (style.offsetYPercent / 100) * rectH;
  const safeMarginY = Math.max(12, rectH * 0.03);
  const blockCenterY = clamp(
    rawCenterY,
    boxH * 0.5 + safeMarginY,
    rectH - boxH * 0.5 - safeMarginY
  );

  // Horizontal safe container centered in frame
  const containerLeft = (rectW - maxBoxWidth) * 0.5;
  const boxLeft =
    style.textAlign === 'left'
      ? containerLeft
      : style.textAlign === 'right'
        ? containerLeft + maxBoxWidth - boxW
        : (rectW - boxW) * 0.5;
  const boxTop = blockCenterY - boxH * 0.5;

  // Cue-level animation envelope (mask-reveal / slide-up)
  const cueDur = Math.max(0.05, activeCue.endSec - activeCue.startSec);
  const cueElapsed = Math.max(0, evalTime - activeCue.startSec);

  let blockTranslateY = 0;
  let blockAlpha = 1;

  if (style.animation === 'slide-up') {
    const revealDur = Math.min(0.32, cueDur * 0.35);
    const p = easeOutCubic(cueElapsed / Math.max(0.04, revealDur));
    blockTranslateY = (1 - p) * (28 * scale);
    blockAlpha = p;
  } else if (style.animation === 'mask-reveal') {
    const revealDur = Math.min(0.45, cueDur * 0.42);
    const p = easeOutCubic(cueElapsed / Math.max(0.04, revealDur));
    const clipMargin = Math.max(strokeWidthPx, shadowBlurPx) + 12 * scale;
    const clipW = (boxW + clipMargin * 2) * p;
    ctx.beginPath();
    ctx.rect(
      boxLeft - clipMargin,
      boxTop - clipMargin,
      Math.max(0, clipW),
      boxH + clipMargin * 2
    );
    ctx.clip();
  }

  ctx.globalAlpha = clamp(blockAlpha, 0, 1);
  ctx.translate(0, blockTranslateY);

  // 1. Backing Box / Pill
  if (style.boxEnabled && style.boxOpacity > 0.005) {
    ctx.save();
    ctx.fillStyle = hexToRgba(style.boxColor, style.boxOpacity);
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(boxLeft, boxTop, boxW, boxH, Math.min(radiusPx, boxH * 0.5));
    } else {
      ctx.rect(boxLeft, boxTop, boxW, boxH);
    }
    ctx.fill();
    ctx.restore();
  }

  // Determine active word index for word-highlight & word-pop
  let activeWordIdx = -1;
  if (style.animation === 'word-highlight' || style.animation === 'word-pop') {
    for (let i = 0; i < measuredWords.length; i++) {
      const w = measuredWords[i];
      if (evalTime >= w.startSec && evalTime < w.endSec) {
        activeWordIdx = i;
        break;
      }
    }
    if (activeWordIdx === -1 && evalTime >= activeCue.startSec) {
      activeWordIdx = measuredWords.length - 1;
    }
  }

  // 2. Render wrapped lines & words
  const firstLineCenterY =
    blockCenterY - ((lines.length - 1) * lineHeightPx) * 0.5;

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const line = lines[lineIdx];
    const lineCenterY = firstLineCenterY + lineIdx * lineHeightPx;

    const lineStartX =
      style.textAlign === 'left'
        ? style.boxEnabled
          ? boxLeft + padXPx
          : containerLeft
        : style.textAlign === 'right'
          ? (style.boxEnabled ? boxLeft + boxW - padXPx : containerLeft + maxBoxWidth) - line.width
          : (rectW - line.width) * 0.5;

    let cursorX = lineStartX;

    for (let wIdx = 0; wIdx < line.words.length; wIdx++) {
      const word = line.words[wIdx];
      const isActiveWord = word.index === activeWordIdx;

      let wordScale = 1;
      let wordLiftY = 0;
      if (style.animation === 'word-pop' && isActiveWord) {
        const wElapsed = Math.max(0, evalTime - word.startSec);
        const popU = clamp(wElapsed / 0.16, 0, 1);
        // Overshoot pop curve: 1.0 -> 1.18 -> 1.06
        wordScale =
          popU < 0.45
            ? 1 + (popU / 0.45) * 0.18
            : 1.18 - ((popU - 0.45) / 0.55) * 0.12;
        wordLiftY = -3.5 * scale * Math.sin(popU * Math.PI);
      }

      const drawColor = isActiveWord ? style.activeWordColor : style.textColor;

      ctx.save();
      if (wordScale !== 1 || wordLiftY !== 0) {
        const cx = cursorX + word.width * 0.5;
        const cy = lineCenterY + wordLiftY;
        ctx.translate(cx, cy);
        ctx.scale(wordScale, wordScale);
        ctx.translate(-cx, -cy);
      }

      const drawY = lineCenterY + wordLiftY;

      // Drop shadow pass (applied on stroke if present, else on fill)
      const hasShadow = shadowBlurPx > 0.2 || Math.abs(shadowOffsetYPx) > 0.2;
      if (hasShadow) {
        ctx.shadowColor = style.shadowColor;
        ctx.shadowBlur = shadowBlurPx;
        ctx.shadowOffsetX = 0;
        ctx.shadowOffsetY = shadowOffsetYPx;
      }

      if (strokeWidthPx > 0.25) {
        ctx.strokeStyle = style.strokeColor;
        ctx.lineWidth = strokeWidthPx;
        drawTrackedText(ctx, word.display, cursorX, drawY, letterSpacingPx, 'stroke');
        // Clear shadow before fill so shadow isn't doubled
        ctx.shadowColor = 'transparent';
        ctx.shadowBlur = 0;
        ctx.shadowOffsetY = 0;
      }

      ctx.fillStyle = drawColor;
      drawTrackedText(ctx, word.display, cursorX, drawY, letterSpacingPx, 'fill');

      ctx.restore();
      cursorX += word.width + spaceW;
    }
  }

  ctx.restore();
}
