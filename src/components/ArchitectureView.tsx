import React from 'react';
import { Download } from 'lucide-react';
import type { PaletteAndStyleConfig, TimelineManifest } from '../types/engine';
import { generatePythonCliScript, getDimensionsForAspect, getTotalDurationSec } from '../engine/renderPipeline';

interface ArchitectureViewProps {
  manifest: TimelineManifest;
  styleConfig: PaletteAndStyleConfig;
}

const MODULES = [
  {
    path: 'config/palette_and_style.json',
    role: 'Palette, Ink Weights & Shading Spec',
    detail:
      'Stores deterministic PRNG seed, exact Bande Dessinée hex palettes, stroke weights, wobble amplitude, shadow clip angle, and lighting wash presets.',
  },
  {
    path: 'config/timeline_manifest.json',
    role: 'Master Beat Sheet & Keyframes',
    detail:
      'Defines frame-accurate scene beats, 2.5D camera curves, character rig poses/expressions/props, transition curves, captions, and beat-locked audio cues.',
  },
  {
    path: 'src/ink_engine/primitives.ts',
    role: 'Hand-Inked Bezier & Cel Clip-Masks',
    detail:
      'Subdivides vector polygons and cubic Beziers with seeded 1D value-noise wobble, flat cel fills, even-odd hard shadow clip-masks, and rim highlights.',
  },
  {
    path: 'src/ink_engine/hatching.ts',
    role: 'Procedural Hatching & Textures',
    detail:
      'Synthesizes parallel cloth-fold ticks, layered cross-hatching, architectural woodgrain, cobblestone masonry cracks, and grass tufts in code.',
  },
  {
    path: 'src/ink_engine/lighting.ts',
    role: 'Lighting Washes & Paper Grain',
    detail:
      'Applies atmospheric color washes (amber sunset, deep navy night, sodium rain, overcast slate), volumetric streetlamp cones, and tileable cold-press paper grain.',
  },
  {
    path: 'src/rigs/characterRig.ts',
    role: 'Parametric 2D Articulated Rigs',
    detail:
      'Drives Inspector Moreau, The Courier, and The Informant with head angles, blink cycles, caption-derived mouth visemes, stride kinematics, and cloth wind physics.',
  },
  {
    path: 'src/rigs/environment.ts',
    role: 'Multi-Plane 2.5D Procedural Sets',
    detail:
      'Separates European noir sets (Canal Bridge, Rain Alley, Metro Overpass with passing tram, Zinc Rooftops, Bistro Noir) into 4 independent Z-depth planes.',
  },
  {
    path: 'src/camera/camera25d.ts + lensFx.ts',
    role: 'Parallax Camera & Shallow DOF Blur',
    detail:
      'Evaluates eased pans, crash zooms, Dutch tilt, and handheld breathing shake while applying per-plane telephoto depth-of-field blur proportional to focal distance.',
  },
  {
    path: 'src/engine/transitions.ts + captions.ts',
    role: 'Deterministic Cuts & Dynamic Subtitles',
    detail:
      'Composites multi-tap whip pans, match-cut ink iris snaps, dry-brush ink wipes, cross-dissolves, and frame-locked kinetic comic captions.',
  },
  {
    path: 'src/engine/audioSynth.ts + renderPipeline.ts',
    role: 'Offline Audio Synth & H.264 MP4 Muxer',
    detail:
      'Renders procedural rain, noir score stings, and Foley via OfflineAudioContext and step-encodes deterministic frames into MP4 via WebCodecs + mp4-muxer.',
  },
];

export const ArchitectureView: React.FC<ArchitectureViewProps> = ({ manifest, styleConfig }) => {
  const pythonSource = generatePythonCliScript(manifest, styleConfig);
  const dims = getDimensionsForAspect(manifest.aspectRatio, true);
  const totalFrames = Math.ceil(getTotalDurationSec(manifest) * manifest.fps);

  const handleDownloadPython = () => {
    const blob = new Blob([pythonSource], { type: 'text/x-python' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'main.py';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-[#111317] p-6">
      <div className="max-w-[1200px] mx-auto space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4 pb-4 border-b border-[#252A34]">
          <div>
            <h1 className="font-display text-3xl font-bold text-[#F1EFEA] tracking-tight">
              Code-Only Rendering Pipeline
            </h1>
            <p className="text-sm text-[#8C93A0] mt-1">
              Zero generative AI APIs · 100% deterministic seed {styleConfig.seed} · Export target{' '}
              {dims.width}×{dims.height} ({totalFrames} frames at {manifest.fps} fps)
            </p>
          </div>

          <button
            type="button"
            onClick={handleDownloadPython}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#F1EFEA] bg-[#1E232E] hover:bg-[#2A303E] border border-[#323A4A] rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download Pycairo CLI (main.py)</span>
          </button>
        </div>

        {/* Module Architecture Table */}
        <section className="border border-[#252A34] bg-[#15181F] rounded-md overflow-hidden">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#252A34] text-xs font-semibold text-[#8C93A0]">
                <th className="py-3 px-4">Module</th>
                <th className="py-3 px-4">Pipeline Stage</th>
                <th className="py-3 px-4">Deterministic Behavior</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#20242E] text-xs">
              {MODULES.map((m) => (
                <tr key={m.path} className="hover:bg-[#1A1E27]">
                  <td className="py-3 px-4 font-mono-data text-[#E6A24C] whitespace-nowrap">
                    {m.path}
                  </td>
                  <td className="py-3 px-4 font-semibold text-[#F1EFEA] whitespace-nowrap">
                    {m.role}
                  </td>
                  <td className="py-3 px-4 text-[#A4AAB5] leading-relaxed">{m.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        {/* Generated Offline Pycairo + OpenCV + FFmpeg CLI Reference */}
        <section className="border border-[#252A34] bg-[#15181F] rounded-md overflow-hidden">
          <div className="px-4 py-3 border-b border-[#252A34] flex items-center justify-between">
            <span className="text-xs font-semibold text-[#C8CDD6]">
              Offline Python Reference Orchestrator (Pycairo + OpenCV + FFmpeg)
            </span>
            <span className="text-xs font-mono-data text-[#8C93A0]">main.py</span>
          </div>
          <pre className="p-4 text-xs font-mono-data text-[#C8CDD6] bg-[#0D0F14] overflow-x-auto max-h-[360px] leading-relaxed">
            {pythonSource}
          </pre>
        </section>
      </div>
    </div>
  );
};
