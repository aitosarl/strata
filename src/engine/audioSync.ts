import type { UniversalBeat, UniversalTimeline } from '../types/story3d';
import { clamp } from '../ink_engine/prng';

/**
 * Documented Word-Level Alignment Schema for voice-first pacing.
 * Compatible with Whisper / MFA / in-browser VAD pause exports or estimated fallback.
 */
export interface WordAlignmentSegment {
  word: string;
  startSec: number;
  endSec: number;
  emphasis?: boolean;
  confidence?: number;
}

export interface VoiceAlignmentManifest {
  schema: 'encre.voice_alignment.v1';
  language: string;
  durationSec: number;
  words: WordAlignmentSegment[];
  pauseBoundariesSec: number[];
}

export interface AudioSyncResult {
  timeline: UniversalTimeline;
  alignment: VoiceAlignmentManifest;
  totalHardCuts: number;
  snappedCuts: number;
  snapPct: number;
  jlCutsApplied: number;
  emphasisPunchesApplied: number;
}

/**
 * In-browser deterministic RMS/VAD pause detector over a mono Float32Array voice waveform.
 * Returns midpoints of silence spans >= `minPauseSec` where RMS drops below `thresholdRms`.
 */
export function detectVoicePausesFromPcm(
  samples: Float32Array,
  sampleRate: number,
  thresholdRms = 0.018,
  minPauseSec = 0.14
): number[] {
  const windowSamples = Math.max(64, Math.floor(sampleRate * 0.02)); // 20ms frame
  const pauses: number[] = [];
  let inPause = false;
  let pauseStart = 0;

  for (let offset = 0; offset + windowSamples <= samples.length; offset += windowSamples) {
    let sumSq = 0;
    for (let i = 0; i < windowSamples; i++) {
      const s = samples[offset + i];
      sumSq += s * s;
    }
    const rms = Math.sqrt(sumSq / windowSamples);
    const tSec = offset / sampleRate;

    if (rms < thresholdRms) {
      if (!inPause) {
        inPause = true;
        pauseStart = tSec;
      }
    } else if (inPause) {
      inPause = false;
      const pauseDur = tSec - pauseStart;
      if (pauseDur >= minPauseSec) {
        pauses.push(Number(((pauseStart + tSec) * 0.5).toFixed(3)));
      }
    }
  }
  return pauses;
}

/**
 * Deterministic estimated-timing alignment fallback when no recorded voice track is provided.
 * Distributes beat caption words proportionally across each beat with clean inter-clause pauses.
 */
export function estimateAlignmentFromTimeline(
  timeline: UniversalTimeline,
  language = 'en'
): VoiceAlignmentManifest {
  const words: WordAlignmentSegment[] = [];
  const pauseBoundariesSec: number[] = [];

  for (const beat of timeline.timeline) {
    const tokens = beat.caption
      .join(' ')
      .split(/\s+/)
      .map((w) => w.trim())
      .filter(Boolean);
    const dur = Math.max(0.4, beat.endSec - beat.startSec);
    const highlightSet = new Set((beat.highlightWords ?? []).map((h) => h.toUpperCase()));
    const speakingSpan = dur * 0.86;
    const step = tokens.length > 0 ? speakingSpan / tokens.length : speakingSpan;

    for (let i = 0; i < tokens.length; i++) {
      const wStart = beat.startSec + 0.06 + i * step;
      const wEnd = Math.min(beat.endSec - 0.08, wStart + step * 0.85);
      const clean = tokens[i].replace(/[^A-Za-z0-9'-]/g, '').toUpperCase();
      words.push({
        word: tokens[i],
        startSec: Number(wStart.toFixed(3)),
        endSec: Number(Math.max(wStart + 0.05, wEnd).toFixed(3)),
        emphasis: highlightSet.has(clean),
        confidence: 1.0,
      });
    }
    // Natural breath pause at beat boundary
    pauseBoundariesSec.push(Number((beat.endSec - 0.04).toFixed(3)));
  }

  const durationSec = timeline.timeline.reduce((m, b) => Math.max(m, b.endSec), 0);
  return {
    schema: 'encre.voice_alignment.v1',
    language,
    durationSec: Number(durationSec.toFixed(3)),
    words,
    pauseBoundariesSec,
  };
}

/**
 * Snaps hard cuts between beats to nearest word-level pauses (reporting exact real snap %),
 * assigns J/L audio overlap (6-12 frames), and applies subtle emphasis FOV punch-ins (3-6%).
 */
export function snapTimelineCutsToWordPauses(
  timeline: UniversalTimeline,
  alignmentInput?: VoiceAlignmentManifest,
  opts: { maxSnapWindowSec?: number; jlCutFrames?: number } = {}
): AudioSyncResult {
  const alignment = alignmentInput ?? estimateAlignmentFromTimeline(timeline);
  const maxSnapWindow = opts.maxSnapWindowSec ?? 0.35;
  const jlFrames = clamp(Math.round(opts.jlCutFrames ?? 8), 6, 12);
  const pauses = alignment.pauseBoundariesSec;

  const beats: UniversalBeat[] = timeline.timeline.map((b) => ({ ...b }));
  const totalHardCuts = Math.max(0, beats.length - 1);
  let snappedCuts = 0;
  let jlCutsApplied = 0;
  let emphasisPunchesApplied = 0;

  for (let i = 0; i < beats.length - 1; i++) {
    const curr = beats[i];
    const next = beats[i + 1];
    const cutSec = curr.endSec;

    let bestPause: number | null = null;
    let bestDist = Infinity;
    for (const p of pauses) {
      const d = Math.abs(p - cutSec);
      if (d < bestDist && d <= maxSnapWindow) {
        bestDist = d;
        bestPause = p;
      }
    }

    if (bestPause !== null && bestPause > curr.startSec + 0.4 && bestPause < next.endSec - 0.4) {
      curr.endSec = Number(bestPause.toFixed(3));
      next.startSec = Number(bestPause.toFixed(3));
      curr.audioCutSnapSec = curr.endSec;
      snappedCuts++;
    }

    // Apply J/L cut overlap metadata (6-12 frames) on non-whip-pan narrative cuts
    if (curr.transitionType !== 'whip-pan') {
      curr.jlCutFrames = i % 2 === 0 ? jlFrames : -jlFrames; // +L-cut, -J-cut
      jlCutsApplied++;
    }
  }

  // Mark final beat as aligned too for reporting completeness
  if (beats.length > 0 && beats[beats.length - 1].audioCutSnapSec === undefined) {
    beats[beats.length - 1].audioCutSnapSec = beats[beats.length - 1].endSec;
  }

  // Emphasis FOV punch-in (3-6%) on beats containing emphasized words
  for (const beat of beats) {
    const hasEmphasis = alignment.words.some(
      (w) => w.emphasis && w.startSec >= beat.startSec && w.startSec <= beat.endSec
    );
    if (hasEmphasis) {
      const punchPct = 4.5; // 3-6% cinematic emphasis push
      beat.emphasisPunchPct = punchPct;
      const baseFov = beat.fov;
      beat.fovEnd = Number(clamp((beat.fovEnd ?? baseFov) * (1 - punchPct / 100), 22, 74).toFixed(2));
      emphasisPunchesApplied++;
    }
  }

  const snapPct =
    totalHardCuts === 0 ? 100 : Number(((snappedCuts / totalHardCuts) * 100).toFixed(1));

  return {
    timeline: { ...timeline, timeline: beats },
    alignment,
    totalHardCuts,
    snappedCuts,
    snapPct,
    jlCutsApplied,
    emphasisPunchesApplied,
  };
}
