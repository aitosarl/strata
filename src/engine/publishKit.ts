import {
  ENGINE_VERSION,
  TIMELINE_SCHEMA_VERSION,
  type ChannelPreset,
  type UniversalTimeline,
} from '../types/story3d';
import { createSeededRng } from '../ink_engine/prng';
import { computeTimelineHash } from './timelineSchema';

export interface ThumbnailVariantSpec {
  variantIndex: number;
  seed: number;
  beatId: string;
  captureTimeSec: number;
  headline: string;
  accentHex: string;
  framing: 'tight_hero_3q' | 'dramatic_low_angle' | 'contrast_silhouette';
}

export interface PublishKitBundle {
  manifest: {
    schema: 'encre.publish_manifest.v1';
    engineVersion: string;
    schemaVersion: number;
    timelineId: string;
    timelineHash: string;
    channelId: string;
    seed: number;
    fps: number;
    durationSec: number;
    aspectVariants: Array<'9:16' | '16:9'>;
    shotCount: number;
    reducedFlash: boolean;
    rtl: boolean;
  };
  srt: string;
  vtt: string;
  chaptersTxt: string;
  thumbnailVariants: ThumbnailVariantSpec[];
}

function formatSrtTime(sec: number): string {
  const s = Math.max(0, sec);
  const hh = Math.floor(s / 3600);
  const mm = Math.floor((s % 3600) / 60);
  const ss = Math.floor(s % 60);
  const ms = Math.round((s - Math.floor(s)) * 1000);
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

function formatVttTime(sec: number): string {
  return formatSrtTime(sec).replace(',', '.');
}

function formatChapterTimestamp(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const mm = Math.floor(s / 60);
  const ss = s % 60;
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

/** Splits caption text cleanly into <= 2 lines with optional RTL directional isolation. */
function formatCaptionTwoLines(text: string, rtl = false): string {
  const words = text.trim().split(/\s+/).filter(Boolean);
  let body = text.trim();
  if (words.length >= 4) {
    const mid = Math.ceil(words.length / 2);
    body = `${words.slice(0, mid).join(' ')}\n${words.slice(mid).join(' ')}`;
  }
  return rtl ? `\u202B${body}\u202C` : body;
}

export function generateSrt(timeline: UniversalTimeline, opts: { rtl?: boolean } = {}): string {
  const lines: string[] = [];
  let cueIdx = 1;

  for (const beat of timeline.timeline) {
    const chunks = beat.caption.map((c) => c.trim()).filter(Boolean);
    if (chunks.length === 0) continue;
    const dur = Math.max(0.2, beat.endSec - beat.startSec);
    const step = dur / chunks.length;
    for (let i = 0; i < chunks.length; i++) {
      const t0 = beat.startSec + i * step;
      const t1 = Math.min(beat.endSec, t0 + step);
      lines.push(String(cueIdx++));
      lines.push(`${formatSrtTime(t0)} --> ${formatSrtTime(t1)}`);
      lines.push(formatCaptionTwoLines(chunks[i], opts.rtl));
      lines.push('');
    }
  }
  return lines.join('\n').trim() + '\n';
}

export function generateVtt(timeline: UniversalTimeline, opts: { rtl?: boolean } = {}): string {
  const lines: string[] = ['WEBVTT', ''];
  for (const beat of timeline.timeline) {
    const chunks = beat.caption.map((c) => c.trim()).filter(Boolean);
    if (chunks.length === 0) continue;
    const dur = Math.max(0.2, beat.endSec - beat.startSec);
    const step = dur / chunks.length;
    for (let i = 0; i < chunks.length; i++) {
      const t0 = beat.startSec + i * step;
      const t1 = Math.min(beat.endSec, t0 + step);
      lines.push(`${formatVttTime(t0)} --> ${formatVttTime(t1)}`);
      lines.push(formatCaptionTwoLines(chunks[i], opts.rtl));
      lines.push('');
    }
  }
  return lines.join('\n').trim() + '\n';
}

export function generateChaptersTxt(timeline: UniversalTimeline): string {
  const rows: string[] = [];
  for (let i = 0; i < timeline.timeline.length; i++) {
    const b = timeline.timeline[i];
    if (i === 0 || b.chapterTitle || b.retentionInterrupt) {
      rows.push(`${formatChapterTimestamp(b.startSec)} ${b.chapterTitle ?? b.title}`);
    }
  }
  return rows.join('\n') + '\n';
}

export function generateThumbnailVariants(
  timeline: UniversalTimeline,
  channel: ChannelPreset
): ThumbnailVariantSpec[] {
  const rng = createSeededRng(timeline.seed, 'publishKit:thumbnails');
  const framings: ThumbnailVariantSpec['framing'][] = [
    'tight_hero_3q',
    'dramatic_low_angle',
    'contrast_silhouette',
  ];
  const beats = timeline.timeline;
  if (beats.length === 0) return [];

  return framings.map((framing, idx) => {
    const pickIdx =
      idx === 0
        ? 0
        : Math.min(beats.length - 1, Math.floor(rng() * beats.length));
    const beat = beats[pickIdx];
    const captureTimeSec = Number(((beat.startSec + beat.endSec) * 0.5).toFixed(2));
    const headline = (beat.caption[0] || beat.title).toUpperCase().slice(0, 28);
    return {
      variantIndex: idx + 1,
      seed: (timeline.seed + (idx + 1) * 3571) >>> 0,
      beatId: beat.id,
      captureTimeSec,
      headline,
      accentHex: channel.swatchHex[idx % channel.swatchHex.length] ?? '#F48C6A',
      framing,
    };
  });
}

export function buildPublishKit(
  timeline: UniversalTimeline,
  channel: ChannelPreset,
  opts: { rtl?: boolean; reducedFlash?: boolean } = {}
): PublishKitBundle {
  const durationSec = timeline.timeline.reduce((m, b) => Math.max(m, b.endSec), 0);
  return {
    manifest: {
      schema: 'encre.publish_manifest.v1',
      engineVersion: timeline.engineVersion ?? ENGINE_VERSION,
      schemaVersion: timeline.schemaVersion ?? TIMELINE_SCHEMA_VERSION,
      timelineId: timeline.id,
      timelineHash: computeTimelineHash(timeline),
      channelId: channel.id,
      seed: timeline.seed,
      fps: timeline.fps,
      durationSec: Number(durationSec.toFixed(2)),
      aspectVariants: ['9:16', '16:9'],
      shotCount: timeline.timeline.length,
      reducedFlash: Boolean(opts.reducedFlash ?? timeline.featureFlags?.reducedFlash),
      rtl: Boolean(opts.rtl),
    },
    srt: generateSrt(timeline, { rtl: opts.rtl }),
    vtt: generateVtt(timeline, { rtl: opts.rtl }),
    chaptersTxt: generateChaptersTxt(timeline),
    thumbnailVariants: generateThumbnailVariants(timeline, channel),
  };
}
