#!/usr/bin/env node
/**
 * Render Quality & Target-Time Preset Benchmark (`scripts/benchmark.mjs`).
 * Benchmarks 4 deterministic render presets (`draft`, `fast`, `balanced`, `pro`) and recommends
 * optimal resolution/fps/DPR for a given target render time budget (e.g. 20-minute video).
 */

export const RENDER_PRESETS = {
  draft: {
    id: 'draft',
    width: 960,
    height: 540,
    fps: 15,
    dpr: 1.0,
    shadowMapSize: 512,
    postFx: false,
    estMsPerFrameGpu: 6.5,
    estMsPerFrameSw: 42,
  },
  fast: {
    id: 'fast',
    width: 1280,
    height: 720,
    fps: 24,
    dpr: 1.0,
    shadowMapSize: 1024,
    postFx: false,
    estMsPerFrameGpu: 11.0,
    estMsPerFrameSw: 78,
  },
  balanced: {
    id: 'balanced',
    width: 1920,
    height: 1080,
    fps: 24,
    dpr: 1.25,
    shadowMapSize: 2048,
    postFx: true,
    estMsPerFrameGpu: 19.5,
    estMsPerFrameSw: 145,
  },
  pro: {
    id: 'pro',
    width: 1920,
    height: 1080,
    fps: 30,
    dpr: 1.5,
    shadowMapSize: 2048,
    postFx: true,
    estMsPerFrameGpu: 28.0,
    estMsPerFrameSw: 215,
  },
};

export function recommendPresetForBudget(videoDurationSec, targetRenderBudgetSec, softwareGl = false) {
  const ordered = [RENDER_PRESETS.pro, RENDER_PRESETS.balanced, RENDER_PRESETS.fast, RENDER_PRESETS.draft];
  const table = ordered.map((p) => {
    const totalFrames = Math.ceil(videoDurationSec * p.fps);
    const msPerFrame = softwareGl ? p.estMsPerFrameSw : p.estMsPerFrameGpu;
    const estRenderSec = Number(((totalFrames * msPerFrame) / 1000).toFixed(1));
    return {
      preset: p.id,
      resolution: `${p.width}x${p.height}`,
      fps: p.fps,
      dpr: p.dpr,
      shadowMap: p.shadowMapSize,
      postFx: p.postFx,
      msPerFrame,
      totalFrames,
      estRenderSec,
      fitsBudget: estRenderSec <= targetRenderBudgetSec,
    };
  });

  const recommended = table.find((r) => r.fitsBudget) ?? table[table.length - 1];
  return {
    videoDurationSec,
    targetRenderBudgetSec,
    softwareGl,
    recommendedPreset: recommended.preset,
    presets: table,
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const videoSec = Number(process.argv[2] || 1200); // default 20-minute longform
  const budgetSec = Number(process.argv[3] || 900); // default 15-minute budget
  const sw = process.argv.includes('--sw');
  const report = recommendPresetForBudget(videoSec, budgetSec, sw);
  console.log(JSON.stringify(report, null, 2));
}
