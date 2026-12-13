import defaultStyleJson from '../../config/palette_and_style.json';
import defaultTimelineJson from '../../config/timeline_manifest.json';
import type { PaletteAndStyleConfig, TimelineManifest } from '../types/engine';

export const DEFAULT_STYLE_CONFIG: PaletteAndStyleConfig =
  defaultStyleJson as PaletteAndStyleConfig;

export const DEFAULT_TIMELINE_MANIFEST: TimelineManifest =
  defaultTimelineJson as TimelineManifest;

export const ALTERNATE_TIMELINE_MANIFEST: TimelineManifest = {
  title: 'Midnight Signal on the Antwerp Docks',
  subtitle: 'Episode 07 — Harbor Fog & Cipher Dispatch',
  fps: 24,
  aspectRatio: '16:9',
  audio: {
    bpm: 82,
    masterGain: 0.82,
    rainLevel: 0.52,
    scoreLevel: 0.62,
    foleyLevel: 0.74,
  },
  beats: [
    {
      id: 'antwerp-01',
      title: '01. Fog Over the Scheldt',
      startSec: 0,
      durationSec: 4.5,
      environment: 'canal_bridge',
      lightingPreset: 'navy_night',
      weather: { rainIntensity: 0.65, windAngleDeg: -14, fogDensity: 0.68 },
      camera: {
        move: 'ease_pan',
        startX: 60,
        endX: -30,
        startY: -12,
        endY: 8,
        startZoom: 0.96,
        endZoom: 1.12,
        tiltDeg: -1.2,
        shakeIntensity: 0.3,
        focalPlane: 1.0,
        dofBlurPx: 3.2,
      },
      transitionIn: { type: 'none', durationSec: 0 },
      characters: [
        {
          id: 'info-a1',
          archetype: 'informant',
          x: 0.38,
          y: 0.78,
          zPlane: 1.0,
          scale: 1.04,
          facing: 1,
          headAngle: 'profile',
          pose: 'waiting',
          expression: 'suspicious',
          prop: 'umbrella',
          talking: true,
        },
      ],
      caption: {
        text: 'Three lamp flashes from Pier Four meant the cargo had already changed hands.',
        emphasis: ['Three', 'cargo', 'hands.'],
      },
      audioCues: [
        { offsetSec: 0.1, type: 'chord_sting' },
        { offsetSec: 2.2, type: 'bass_pulse' },
      ],
    },
    {
      id: 'antwerp-02',
      title: '02. Alley Ambush',
      startSec: 4.5,
      durationSec: 4.5,
      environment: 'rain_alley',
      lightingPreset: 'sodium_rain',
      weather: { rainIntensity: 0.88, windAngleDeg: -20, fogDensity: 0.3 },
      camera: {
        move: 'crash_zoom',
        startX: -18,
        endX: 12,
        startY: 10,
        endY: -36,
        startZoom: 1.05,
        endZoom: 1.66,
        tiltDeg: 3.4,
        shakeIntensity: 0.8,
        focalPlane: 1.0,
        dofBlurPx: 6.5,
      },
      transitionIn: { type: 'whip_pan_left', durationSec: 0.32 },
      characters: [
        {
          id: 'moreau-a2',
          archetype: 'inspector',
          x: 0.56,
          y: 0.82,
          zPlane: 1.0,
          scale: 1.14,
          facing: -1,
          headAngle: 'three_quarter',
          pose: 'pointing',
          expression: 'grim',
          prop: 'lantern',
          talking: true,
        },
      ],
      caption: {
        text: 'Moreau stepped from the awning, brass lantern raised against the squall.',
        emphasis: ['Moreau', 'lantern', 'squall.'],
      },
      audioCues: [
        { offsetSec: 0.0, type: 'whip_whoosh' },
        { offsetSec: 0.35, type: 'thunder_crack' },
        { offsetSec: 1.8, type: 'footsteps' },
      ],
    },
    {
      id: 'antwerp-03',
      title: '03. Rooftop Escape',
      startSec: 9.0,
      durationSec: 5.0,
      environment: 'rooftop_chase',
      lightingPreset: 'amber_sunset',
      weather: { rainIntensity: 0.25, windAngleDeg: -16, fogDensity: 0.42 },
      camera: {
        move: 'dutch_rise',
        startX: -54,
        endX: 48,
        startY: 16,
        endY: -20,
        startZoom: 0.98,
        endZoom: 1.18,
        tiltDeg: -3.0,
        shakeIntensity: 0.72,
        focalPlane: 1.0,
        dofBlurPx: 3.6,
      },
      transitionIn: { type: 'ink_wipe', durationSec: 0.35 },
      characters: [
        {
          id: 'courier-a3',
          archetype: 'courier',
          x: 0.58,
          y: 0.77,
          zPlane: 1.0,
          scale: 1.04,
          facing: 1,
          headAngle: 'profile',
          pose: 'running',
          expression: 'alarmed',
          prop: 'briefcase',
          talking: true,
        },
      ],
      caption: {
        text: 'Across the copper gutters, only the crimson scarf betrayed her silhouette.',
        emphasis: ['crimson', 'scarf', 'silhouette.'],
      },
      audioCues: [
        { offsetSec: 0.1, type: 'whip_whoosh' },
        { offsetSec: 0.9, type: 'footsteps' },
        { offsetSec: 2.2, type: 'tram_bell' },
        { offsetSec: 3.4, type: 'chord_sting' },
      ],
    },
  ],
};

export function cloneStyleConfig(cfg: PaletteAndStyleConfig): PaletteAndStyleConfig {
  return JSON.parse(JSON.stringify(cfg)) as PaletteAndStyleConfig;
}

export function cloneTimelineManifest(m: TimelineManifest): TimelineManifest {
  return JSON.parse(JSON.stringify(m)) as TimelineManifest;
}
