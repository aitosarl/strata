import type {
  BeatSpec,
  CaptionStyleMode,
  PaletteAndStyleConfig,
} from '../types/engine';
import { clamp } from '../ink_engine/prng';

/**
 * Frame-accurate viral-style European comic subtitle renderer.
 * Supports:
 * - `comic_kinetic`: Bold condensed uppercase narration with heavy black ink outline
 *   and frame-locked amber/vermilion active-word punch highlight.
 * - `narration_box`: Classic Bande Dessinée parchment rectangular caption plaque
 *   with bold black ink border and hard offset drop shadow.
 */
export function renderDynamicCaptions(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  beat: BeatSpec,
  localBeatSec: number,
  style: PaletteAndStyleConfig,
  captionMode: CaptionStyleMode
): void {
  if (captionMode === 'off' || !beat.caption.text.trim()) return;

  const words = beat.caption.text.trim().split(/\s+/);
  if (words.length === 0) return;

  const emphasisSet = new Set(beat.caption.emphasis.map((w) => w.toLowerCase()));
  const progress = clamp((localBeatSec - 0.12) / Math.max(0.2, beat.durationSec - 0.35), 0, 1);
  const activeWordIdx = Math.min(words.length - 1, Math.floor(progress * words.length));

  const isVertical = height > width;
  const fontSize = Math.round(isVertical ? width * 0.062 : height * 0.056);
  const maxLineWidth = width * 0.84;

  ctx.save();
  ctx.font = `700 ${fontSize}px ${style.captions.fontFamily}`;
  ctx.textBaseline = 'middle';

  // Wrap words into clean balanced lines
  const lines: Array<Array<{ word: string; index: number }>> = [];
  let currentLine: Array<{ word: string; index: number }> = [];
  let currentW = 0;
  const spaceW = ctx.measureText(' ').width;

  for (let i = 0; i < words.length; i++) {
    const displayWord =
      captionMode === 'comic_kinetic' ? words[i].toUpperCase() : words[i];
    const w = ctx.measureText(displayWord).width;
    if (currentLine.length > 0 && currentW + spaceW + w > maxLineWidth) {
      lines.push(currentLine);
      currentLine = [{ word: displayWord, index: i }];
      currentW = w;
    } else {
      currentLine.push({ word: displayWord, index: i });
      currentW += (currentLine.length > 1 ? spaceW : 0) + w;
    }
  }
  if (currentLine.length > 0) lines.push(currentLine);

  const lineHeight = fontSize * 1.24;
  const totalTextH = lines.length * lineHeight;

  if (captionMode === 'narration_box') {
    // Classic European Bande Dessinée top/bottom parchment narration box
    const padX = Math.round(fontSize * 0.65);
    const padY = Math.round(fontSize * 0.45);
    let maxMeasuredW = 0;
    for (const line of lines) {
      const str = line.map((t) => t.word).join(' ');
      maxMeasuredW = Math.max(maxMeasuredW, ctx.measureText(str).width);
    }
    const boxW = Math.min(width * 0.9, maxMeasuredW + padX * 2);
    const boxH = totalTextH + padY * 2;
    const boxX = (width - boxW) * 0.5;
    const boxY = height - boxH - Math.round(height * 0.075);

    // Hard comic drop shadow
    ctx.fillStyle = style.captions.strokeColor;
    ctx.fillRect(boxX + 6, boxY + 6, boxW, boxH);

    // Parchment narration plaque
    ctx.fillStyle = style.captions.boxFill;
    ctx.fillRect(boxX, boxY, boxW, boxH);
    ctx.strokeStyle = style.captions.strokeColor;
    ctx.lineWidth = 3.2;
    ctx.strokeRect(boxX, boxY, boxW, boxH);

    // Render revealed words cleanly inside box
    ctx.textAlign = 'left';
    for (let li = 0; li < lines.length; li++) {
      const line = lines[li];
      const lineStr = line.map((t) => t.word).join(' ');
      const lw = ctx.measureText(lineStr).width;
      let cursorX = boxX + (boxW - lw) * 0.5;
      const ly = boxY + padY + lineHeight * (li + 0.5);

      for (const token of line) {
        const isCurrent = token.index === activeWordIdx;
        const isEmph = emphasisSet.has(words[token.index].toLowerCase());
        ctx.fillStyle = isCurrent
          ? '#9E2A1C'
          : isEmph
          ? '#2D2016'
          : style.captions.boxTextColor;
        ctx.fillText(token.word, cursorX, ly);
        cursorX += ctx.measureText(token.word).width + spaceW;
      }
    }
  } else {
    // Viral-style Kinetic European Comic Subtitles (bottom-safe area with bold ink stroke)
    const startY = height * (isVertical ? 0.81 : 0.84) - totalTextH * 0.5;

    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;
    ctx.textAlign = 'left';

    for (let li = 0; li < lines.length; li++) {
      const line = lines[li];
      const lineStr = line.map((t) => t.word).join(' ');
      const lw = ctx.measureText(lineStr).width;
      let cursorX = (width - lw) * 0.5;
      const ly = startY + lineHeight * (li + 0.5);

      for (const token of line) {
        const isCurrent = token.index === activeWordIdx;
        const isSpoken = token.index <= activeWordIdx;
        const isEmph = emphasisSet.has(words[token.index].toLowerCase());
        const wordW = ctx.measureText(token.word).width;

        const popScale = isCurrent ? 1.07 : 1.0;
        ctx.save();
        ctx.translate(cursorX + wordW * 0.5, ly);
        ctx.scale(popScale, popScale);

        // Hard offset comic drop shadow
        ctx.fillStyle = style.captions.strokeColor;
        ctx.fillText(token.word, -wordW * 0.5 + 3, 4);

        // Bold black ink outline
        ctx.strokeStyle = style.captions.strokeColor;
        ctx.lineWidth = Math.max(5, fontSize * 0.17);
        ctx.strokeText(token.word, -wordW * 0.5, 0);

        // Fill color (active highlight vs emphasis vs base)
        ctx.fillStyle = isCurrent
          ? style.captions.highlightColor
          : isEmph && isSpoken
          ? '#F6D38A'
          : isSpoken
          ? style.captions.textColor
          : 'rgba(241, 239, 234, 0.72)';
        ctx.fillText(token.word, -wordW * 0.5, 0);
        ctx.restore();

        cursorX += wordW + spaceW;
      }
    }
  }

  ctx.restore();
}
