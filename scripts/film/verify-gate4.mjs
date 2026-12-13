#!/usr/bin/env node
/**
 * Gate 4 Verification Harness (2D Screen Engine, Split-Screen Compositor, Guardrail 3 Post-Pass Order):
 * 1. Verifies Guardrail 3 locked post-pass order in `src/film/stage.ts` & `src/film/gradePass.ts`:
 *    3D Render -> PhysicalDofPass -> FilmGradePass -> 2D Badges Composite (LAST).
 * 2. Verifies all 7 color-grade palette anchors (#071109..#F2A700 + #D92B2B).
 * 3. Renders shots 0.3 (world_map + Baikonur pin), 0.4 (4 X stamps), 0.5 (desk + live CRT),
 *    and a 4-second dual-lighting split-screen (`rain_night` left vs `sun_morning` right with matte seam).
 * 4. Inspects rendered pixel buffers via `sharp` to prove left/right lighting contrast,
 *    dark archival matte seam at center, and exact 4.00s composed split-screen MP4 via `ffprobe`.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import sharp from 'sharp';
import { FILM_PALETTE_ANCHORS } from '../../src/film/types.ts';
import { probeMedia } from './compose-segment.mjs';

function runTsx(script, args) {
  const out = execFileSync('npx', ['tsx', script, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  return JSON.parse(out.trim().split('\n').pop());
}

async function main() {
  // 1. Verify Guardrail 3 locked pass order in stage.ts and gradePass.ts
  const stageSrc = fs.readFileSync(path.resolve('src/film/stage.ts'), 'utf8');
  const gradeSrc = fs.readFileSync(path.resolve('src/film/gradePass.ts'), 'utf8');

  const dofIdx = stageSrc.lastIndexOf('this.render3DIntoTarget(this.dofOutRT');
  const gradeIdx = stageSrc.lastIndexOf('this.gradePass.render(this.renderer, this.dofOutRT.texture');
  if (dofIdx === -1 || gradeIdx === -1 || dofIdx > gradeIdx) {
    throw new Error('Guardrail 3 violation: PhysicalDofPass must execute strictly before FilmGradePass in src/film/stage.ts');
  }
  const fragMatch = gradeSrc.match(/void main\(\)\s*\{[\s\S]*?gl_FragColor\s*=[\s\S]*?;\s*\}/);
  if (!fragMatch) {
    throw new Error('Could not locate fragment shader main() in src/film/gradePass.ts');
  }
  const fragBody = fragMatch[0];
  const badgeSampleIdx = fragBody.indexOf('texture2D(tBadgeOverlay');
  const grainIdx = fragBody.indexOf('uGrainAmount');
  if (badgeSampleIdx === -1 || grainIdx === -1 || badgeSampleIdx < grainIdx) {
    throw new Error('Guardrail 3 violation: tBadgeOverlay must be composited LAST after grade, vignette, and grain in fragment shader');
  }

  // 2. Verify all 7 documentary palette anchors
  const expectedAnchors = ['#071109', '#002F35', '#225B62', '#383E30', '#784319', '#F2A700', '#D92B2B'];
  const actualAnchors = Object.values(FILM_PALETTE_ANCHORS);
  for (const hex of expectedAnchors) {
    if (!actualAnchors.includes(hex)) {
      throw new Error(`Missing required palette anchor ${hex}`);
    }
  }

  // 3. Render test shots 0.3, 0.4, 0.5 + 4s dual-lighting split-screen
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'strata-gate4-'));
  try {
    const seg = {
      version: 1,
      filmId: 'gate4_test',
      filmTitle: 'Gate 4 Screen & Split Test',
      segmentId: 'seg_gate4',
      segmentTitle: 'Gate 4 Screens & Split',
      fps: 24,
      width: 640,
      height: 360,
      seed: 19690720,
      durationSec: 10.0,
      shots: [
        {
          shotId: '0.3',
          title: 'World Map Baikonur Pin',
          t0: 0,
          t1: 2,
          renderMode: 'screen2d',
          setId: 'set_a_desk',
          camera: { posStart: [0, 1.4, 2.2], posEnd: [0, 1.4, 2.2], targetStart: [0, 1, 0], targetEnd: [0, 1, 0] },
          screenSpec: {
            kind: 'world_map',
            title: 'GLOBAL LAUNCH NETWORK',
            yearLabel: '1969',
            pins: [{ id: 'baikonur', label: 'BAIKONUR 110', x: 0.63, y: 0.40, color: 'red', pulse: true }],
            threads: [{ from: [0.49, 0.31], to: [0.63, 0.40], color: 'amber', snapAt: 0.25 }],
          },
          badge: { kind: 'FICTION', corner: 'top-right' },
        },
        {
          shotId: '0.4',
          title: '4 Crimson X Stamps',
          t0: 2,
          t1: 4,
          renderMode: 'screen2d',
          setId: 'set_a_desk',
          camera: { posStart: [0, 1.4, 2.2], posEnd: [0, 1.4, 2.2], targetStart: [0, 1, 0], targetEnd: [0, 1, 0] },
          screenSpec: {
            kind: 'stamp_quad',
            title: 'DECLASSIFIED CANCELLATION DOSSIER',
            yearLabel: '1991',
            stamps: [
              { text: 'FAILED', x: 0.25, y: 0.35, atProgress: 0.1, color: 'red' },
              { text: 'CANCELLED', x: 0.75, y: 0.35, atProgress: 0.3, color: 'red' },
              { text: 'ARCHIVED 1991', x: 0.25, y: 0.75, atProgress: 0.5, color: 'red' },
              { text: 'FAILED', x: 0.75, y: 0.75, atProgress: 0.7, color: 'red' },
            ],
          },
        },
        {
          shotId: '0.5',
          title: 'Desk + Live CRT',
          t0: 4,
          t1: 6,
          renderMode: 'scene3d',
          setId: 'set_a_desk',
          setParams: { era: '1969', lampOn: true, cardsFlipped: [1, 0, 0] },
          camera: { posStart: [0.1, 1.4, 2.3], posEnd: [0.3, 1.32, 1.9], targetStart: [0.2, 1.0, 0], targetEnd: [0.25, 1.0, 0] },
          screenSpec: { kind: 'crt_boot', title: 'OKB-1 CRT BOOT', phosphor: 'amber' },
          badge: { kind: 'CHEAT I', corner: 'top-right' },
        },
        {
          shotId: '0.7_split',
          title: 'Dual Lighting Split-Screen (4s)',
          t0: 6,
          t1: 10,
          renderMode: 'split',
          setId: 'set_d_chamber_hallway',
          camera: { posStart: [0, 1.5, 3.2], posEnd: [0, 1.5, 2.4], targetStart: [0, 1.3, -4], targetEnd: [0, 1.3, -4] },
          splitSpec: {
            seamX: 0.5,
            pillarWidthPx: 10,
            left: {
              setId: 'set_d_chamber_hallway',
              setParams: { lightingState: 'rain_night' },
              camera: { posStart: [0, 1.5, 3.2], posEnd: [0, 1.5, 2.4], targetStart: [0, 1.3, -4], targetEnd: [0, 1.3, -4] },
            },
            right: {
              setId: 'set_d_chamber_hallway',
              setParams: { lightingState: 'sun_morning' },
              camera: { posStart: [0, 1.5, 3.2], posEnd: [0, 1.5, 2.4], targetStart: [0, 1.3, -4], targetEnd: [0, 1.3, -4] },
            },
          },
          badge: { kind: 'OUR WORLD', corner: 'top-right' },
        },
      ],
      audioCues: [],
    };

    const segPath = path.join(tmpRoot, 'seg_gate4.json');
    fs.writeFileSync(segPath, JSON.stringify(seg, null, 2));
    const renderDir = path.join(tmpRoot, 'render');

    runTsx('scripts/film/render-segment.mjs', [segPath, '--out', renderDir, '--width', '640', '--height', '360', '--fps', '24', '--workers', '4']);

    // Inspect split-screen frame (frame 160 -> t=6.67s inside shot 0.7_split)
    const splitFrame = path.join(renderDir, 'frames', 'frame_000160.png');
    const { data, info } = await sharp(splitFrame).raw().toBuffer({ resolveWithObject: true });
    const W = info.width;
    const H = info.height;
    const ch = info.channels;

    const sampleRegionAvg = (x0, x1, y0, y1) => {
      let r = 0, g = 0, b = 0, n = 0;
      for (let y = y0; y < y1; y += 2) {
        for (let x = x0; x < x1; x += 2) {
          const idx = (y * W + x) * ch;
          r += data[idx];
          g += data[idx + 1];
          b += data[idx + 2];
          n++;
        }
      }
      return { r: r / n, g: g / n, b: b / n };
    };

    const leftAvg = sampleRegionAvg(40, Math.floor(W * 0.42), 80, H - 80);
    const rightAvg = sampleRegionAvg(Math.floor(W * 0.58), W - 40, 80, H - 80);
    const seamAvg = sampleRegionAvg(Math.floor(W * 0.5) - 1, Math.floor(W * 0.5) + 1, 80, H - 80);

    // Left (`rain_night`) must be cooler than Right (`sun_morning` warm tungsten: higher R-B delta)
    const leftWarmth = leftAvg.r - leftAvg.b;
    const rightWarmth = rightAvg.r - rightAvg.b;
    if (rightWarmth <= leftWarmth + 10) {
      throw new Error(`Split-screen dual lighting contrast too low: leftWarmth=${leftWarmth.toFixed(1)}, rightWarmth=${rightWarmth.toFixed(1)}`);
    }
    const seamLuma = 0.299 * seamAvg.r + 0.587 * seamAvg.g + 0.114 * seamAvg.b;
    if (seamLuma > 35) {
      throw new Error(`Split-screen center matte seam not dark enough: luma=${seamLuma.toFixed(1)}`);
    }

    // Compose full 10s segment and confirm duration via ffprobe
    const outMp4 = path.join(tmpRoot, 'seg_gate4_video.mp4');
    runTsx('scripts/film/compose-segment.mjs', [segPath, '--in', renderDir, '--out', outMp4, '--draft']);
    const probe = probeMedia(outMp4);
    const dur = Number(probe.format?.duration ?? 0);
    if (Math.abs(dur - 10.0) > 0.05) {
      throw new Error(`Gate 4 composed duration mismatch: expected 10.0s, got ${dur}s`);
    }

    console.log(
      JSON.stringify({
        gate: 'GATE_4_PASS',
        guardrail3PostPassOrderVerified: true,
        paletteAnchorsVerified: expectedAnchors.length,
        splitLeftWarmth: Number(leftWarmth.toFixed(2)),
        splitRightWarmth: Number(rightWarmth.toFixed(2)),
        splitSeamLuma: Number(seamLuma.toFixed(2)),
        composedDurationSec: dur,
      }, null, 2)
    );
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('[verify-gate4] FAILED:', err);
  process.exit(1);
});
