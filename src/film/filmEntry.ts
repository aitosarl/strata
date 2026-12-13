import { FilmStage } from './stage';
import type {
  FilmDebugMode,
  FilmFrameReport,
  FilmMemoryStats,
  FilmShotSpec,
  FilmStageInitOptions,
  WindowFilmAPI,
} from './types';

// ============================================================================
// STANDALONE HEADLESS FILM RENDER HARNESS (`film.html` -> `window.__FILM__`)
// Zero UI chrome. Pure deterministic 16:9 canvas driven by scripts/film/render-segment.mjs.
// ============================================================================

const mount = document.getElementById('film-stage') ?? document.body;
const params = new URLSearchParams(window.location.search);

const initWidth = Math.max(160, Number(params.get('width') ?? 1920) || 1920);
const initHeight = Math.max(90, Number(params.get('height') ?? 1080) || 1080);
const initSeed = Number(params.get('seed') ?? 19690720) || 19690720;
const initDebug = (params.get('debug') as FilmDebugMode | null) ?? 'final';
const rawTexRes = Number(params.get('texRes') ?? (initWidth >= 1920 ? 4096 : 1024));
const initTexRes: 1024 | 2048 | 4096 = rawTexRes >= 4096 ? 4096 : rawTexRes >= 2048 ? 2048 : 1024;

let stage: FilmStage | null = null;

function ensureStage(opts?: Partial<FilmStageInitOptions>): FilmStage {
  if (!stage) {
    stage = new FilmStage(mount, {
      width: opts?.width ?? initWidth,
      height: opts?.height ?? initHeight,
      seed: opts?.seed ?? initSeed,
      textureResolution: opts?.textureResolution ?? initTexRes,
      debugMode: opts?.debugMode ?? initDebug,
      pixelRatio: 1,
      glbBaseUrl: opts?.glbBaseUrl ?? '/project/empire/assets/glb/',
    });
  }
  return stage;
}

function waitForGpuFlush(s: FilmStage): Promise<void> {
  const gl = s.renderer.getContext();
  if (gl && typeof gl.finish === 'function') {
    gl.finish();
  }
  return Promise.resolve();
}

const filmApi: WindowFilmAPI = {
  async init(opts: FilmStageInitOptions) {
    const s = ensureStage(opts);
    const res = await s.init(opts);
    mount.style.width = `${res.width}px`;
    mount.style.height = `${res.height}px`;
    return res;
  },

  async renderAt(T: number, shotSpec: FilmShotSpec): Promise<FilmFrameReport> {
    const s = ensureStage();
    const report = await s.renderAt(T, shotSpec);
    await waitForGpuFlush(s);
    return report;
  },

  async capturePullbackFrom(T: number, shotSpec: FilmShotSpec): Promise<void> {
    const s = ensureStage();
    await s.capturePullbackFrom(T, shotSpec);
    await waitForGpuFlush(s);
  },

  setDebugMode(mode: FilmDebugMode): void {
    ensureStage().setDebugMode(mode);
  },

  getMemoryStats(): FilmMemoryStats {
    return ensureStage().getMemoryStats();
  },

  dispose(): void {
    if (stage) {
      stage.dispose();
      stage = null;
    }
  },
};

window.__FILM__ = filmApi;

// Signal harness readiness cleanly for Playwright `waitForFunction(() => Boolean(window.__FILM__))`
document.documentElement.dataset.filmHarnessReady = 'true';
