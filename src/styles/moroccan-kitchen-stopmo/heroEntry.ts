import {
  createMoroccanKitchenHeroStage,
  type MoroccanHeroStageHandle,
  type MoroccanHeroStageReport,
} from './heroStage';
import type { TagineLidPose } from './environment';
import type { MoroccanCameraPresetId } from './timeline';
import {
  renderMoroccanFoleyWav,
  type MoroccanAudioCueEvent,
} from './proceduralAudio';
import {
  drawRecipeShortsOverlayOnCanvas,
  resolveDemo45sRecipeOverlay,
} from './recipeOverlayHud';

declare global {
  interface Window {
    __MOROCCAN_HERO_REPORT__?: MoroccanHeroStageReport;
    __MOROCCAN_STAGE__?: MoroccanHeroStageHandle;
    __MOROCCAN_SET_TIME__?: (tSec: number, cam?: MoroccanCameraPresetId | 'auto') => MoroccanHeroStageReport;
    __MOROCCAN_RENDER_WAV_BASE64__?: (
      durationSec?: number
    ) => Promise<{
      base64: string;
      sampleRate: number;
      channels: number;
      durationSec: number;
      cueCount: number;
      peakLinear: number;
      rmsDb: number;
      cues: readonly MoroccanAudioCueEvent[];
    }>;
  }
}

const mount = document.getElementById('hero-stage') ?? document.body;
const params = new URLSearchParams(window.location.search);

const width = Math.max(180, Number(params.get('width') ?? 720) || 720);
const height = Math.max(320, Number(params.get('height') ?? 1280) || 1280);
const seed = Number(params.get('seed') ?? 104729) || 104729;
const rawLid = params.get('lid');
const lidPose: TagineLidPose =
  rawLid === 'closed' ? 'closed' : rawLid === 'offset' ? 'offset' : 'open';

const rawT = params.get('t');
const initialTimeSec = rawT !== null && rawT !== '' && Number.isFinite(Number(rawT))
  ? Number(rawT)
  : undefined;

const rawCam = params.get('cam');
const cameraOverride: MoroccanCameraPresetId | 'auto' =
  rawCam === 'hero_counter' ||
  rawCam === 'overhead_board' ||
  rawCam === 'low_sizzle' ||
  rawCam === 'lid_cutaway'
    ? rawCam
    : 'auto';

// Wrapper so the YouTube Shorts safe-zone 2D recipe HUD canvas renders identically during render-agent capture
mount.style.position = 'relative';
mount.style.width = `${width}px`;
mount.style.height = `${height}px`;
mount.style.overflow = 'hidden';

const canvasHost = document.createElement('div');
canvasHost.style.width = `${width}px`;
canvasHost.style.height = `${height}px`;
mount.innerHTML = '';
mount.appendChild(canvasHost);

const hudCanvas = document.createElement('canvas');
hudCanvas.width = width;
hudCanvas.height = height;
hudCanvas.style.position = 'absolute';
hudCanvas.style.inset = '0';
hudCanvas.style.width = `${width}px`;
hudCanvas.style.height = `${height}px`;
hudCanvas.style.pointerEvents = 'none';
mount.appendChild(hudCanvas);
const hudCtx = hudCanvas.getContext('2d');

const handle = createMoroccanKitchenHeroStage(canvasHost, {
  width,
  height,
  seed,
  lidPose,
  initialTimeSec,
  cameraOverride,
});

const syncHud = () => {
  if (!hudCtx) return;
  hudCtx.clearRect(0, 0, width, height);
  const st = handle.getTimelineState();
  if (!st) return;
  const hud = resolveDemo45sRecipeOverlay(st.timeSec);
  hudCanvas.dataset.overlayKind = hud.overlay.kind;
  drawRecipeShortsOverlayOnCanvas(
    hudCtx,
    { x: 0, y: 0, w: width, h: height },
    hud.overlay,
    hud.localTimeSec,
    hud.localProgress,
    {
      propAnchors: handle.getProjectedPropAnchors(),
      beatDurationSec: hud.beatDurationSec,
    }
  );
};
syncHud();

window.__MOROCCAN_STAGE__ = handle;
window.__MOROCCAN_HERO_REPORT__ = handle.report;
window.__MOROCCAN_SET_TIME__ = (tSec: number, cam: MoroccanCameraPresetId | 'auto' = 'auto') => {
  handle.setTime(tSec, cam);
  syncHud();
  const gl = handle.renderer.getContext();
  if (gl && typeof gl.finish === 'function') gl.finish();
  window.__MOROCCAN_HERO_REPORT__ = handle.report;
  return handle.report;
};

window.__MOROCCAN_RENDER_WAV_BASE64__ = async (durationSec?: number) => {
  const { wavBuffer, rendered } = await renderMoroccanFoleyWav(seed, durationSec);
  const bytes = new Uint8Array(wavBuffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return {
    base64: btoa(binary),
    sampleRate: rendered.sampleRate,
    channels: rendered.channels,
    durationSec: rendered.durationSec,
    cueCount: rendered.cues.length,
    peakLinear: rendered.peakLinear,
    rmsDb: rendered.rmsDb,
    cues: rendered.cues,
  };
};

document.documentElement.dataset.moroccanHeroReady = 'true';
