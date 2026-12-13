#!/usr/bin/env node
/**
 * Chunked, Resumable, Deterministic Long-Form Segment Renderer
 * Usage:
 *   npx tsx scripts/film/render-segment.mjs <segJson> --out <dir> \
 *     --width 1920 --height 1080 --fps 24 \
 *     [--draft] [--inspect] [--resume] [--recycle-every 300] [--workers 1] \
 *     [--url http://127.0.0.1:3000/film.html] [--engine auto|playwright|raster] \
 *     [--max-frames <n>] [--only-frames 0,100]
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import sharp from 'sharp';
import {
  clamp,
  evalCameraEase,
  FILM_PALETTE_ANCHORS,
  frameSeedHash,
  lerp,
  mulberry32,
} from '../../src/film/types.ts';

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const IEND_CHUNK = Buffer.from([0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]);

function parseArgs(argv) {
  const args = {
    segPath: '',
    outDir: '',
    width: 1920,
    height: 1080,
    fps: 24,
    draft: false,
    master: false,
    inspect: false,
    resume: false,
    recycleEvery: 300,
    workers: 1,
    url: 'http://127.0.0.1:3000/film.html',
    engine: 'auto',
    maxFrames: Infinity,
    onlyFrames: null,
  };

  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i];
    if (!tok.startsWith('--') && !args.segPath) {
      args.segPath = tok;
    } else if (tok === '--out') {
      args.outDir = argv[++i];
    } else if (tok === '--width') {
      args.width = Number(argv[++i]);
    } else if (tok === '--height') {
      args.height = Number(argv[++i]);
    } else if (tok === '--fps') {
      args.fps = Number(argv[++i]);
    } else if (tok === '--draft') {
      args.draft = true;
    } else if (tok === '--master') {
      args.master = true;
    } else if (tok === '--inspect') {
      args.inspect = true;
    } else if (tok === '--resume') {
      args.resume = true;
    } else if (tok === '--recycle-every') {
      args.recycleEvery = Math.max(10, Number(argv[++i]) || 300);
    } else if (tok === '--workers') {
      args.workers = Math.max(1, Number(argv[++i]) || 1);
    } else if (tok === '--url') {
      args.url = argv[++i];
    } else if (tok === '--engine') {
      args.engine = argv[++i] || 'auto';
    } else if (tok === '--max-frames') {
      args.maxFrames = Math.max(1, Number(argv[++i]) || 1);
    } else if (tok === '--only-frames') {
      args.onlyFrames = new Set(
        String(argv[++i])
          .split(',')
          .map((x) => Number(x.trim()))
          .filter((x) => Number.isFinite(x))
      );
    }
  }

  if (args.draft) {
    args.width = 640;
    args.height = 360;
    args.fps = 12;
  }
  return args;
}

function stableShotHash(shot, segMeta) {
  const payload = JSON.stringify({
    lookDevVersion: 'v2_4k_pbr_kit',
    shot,
    width: segMeta.width,
    height: segMeta.height,
    fps: segMeta.fps,
    seed: segMeta.seed,
    engine: segMeta.engine,
    textureResolution: segMeta.textureResolution,
  });
  return crypto.createHash('sha256').update(payload).digest('hex').slice(0, 16);
}

export function isValidPngFile(filePath) {
  try {
    if (!fs.existsSync(filePath)) return false;
    const stat = fs.statSync(filePath);
    if (stat.size < 64) return false;
    const fd = fs.openSync(filePath, 'r');
    try {
      const head = Buffer.alloc(8);
      fs.readSync(fd, head, 0, 8, 0);
      if (!head.equals(PNG_SIG)) return false;
      const tail = Buffer.alloc(12);
      fs.readSync(fd, tail, 0, 12, stat.size - 12);
      return tail.equals(IEND_CHUNK);
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return false;
  }
}

function frameFilename(idx) {
  return `frame_${String(idx).padStart(6, '0')}.png`;
}

function escapeXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildShotFrameSchedule(seg, fps) {
  const schedule = [];
  let globalIdx = 0;
  for (let sIdx = 0; sIdx < seg.shots.length; sIdx++) {
    const shot = seg.shots[sIdx];
    const dur = Math.max(0.04, shot.t1 - shot.t0);
    const frameCount = Math.max(1, Math.round(dur * fps));
    for (let f = 0; f < frameCount; f++) {
      const localT = frameCount > 1 ? (f / frameCount) * dur : 0;
      const T = shot.t0 + localT;
      schedule.push({
        globalIdx,
        shotIdx: sIdx,
        shotFrameIdx: f,
        shotFrameCount: frameCount,
        shot,
        T,
        localT,
        progress: clamp(localT / dur, 0, 1),
      });
      globalIdx++;
    }
  }
  return schedule;
}

// ============================================================================
// DETERMINISTIC SOFTWARE RASTER FALLBACK (USED WHEN CHROMIUM/PLAYWRIGHT ABSENT)
// Pure function of (T, shot, seed, width, height). ZERO Math.random() / Date.now().
// Preserves all 6 visual sets, 3 eras, 2D Screen Engine, Split-Screen matte seam,
// palette anchors (#071109..#F2A700 + #D92B2B), and sharp post-grade 2D badges LAST.
// ============================================================================

function renderBadgeSvg(badge, W, H) {
  if (!badge || badge.kind === 'NONE') return '';
  const corner = badge.corner ?? 'top-right';
  const marginX = Math.round(W * 0.032);
  const marginY = Math.round(H * 0.042);
  const bw = Math.round(W * 0.145);
  const bh = Math.round(H * 0.048);
  const x = corner === 'top-left' ? marginX : W - marginX - bw;
  const y = marginY;

  let accent = FILM_PALETTE_ANCHORS.tungstenAmber;
  if (badge.kind === 'FICTION') accent = FILM_PALETTE_ANCHORS.saturatedRed;
  else if (badge.kind === 'OUR WORLD') accent = FILM_PALETTE_ANCHORS.slateTeal;

  const fontSize = Math.max(11, Math.round(bh * 0.42));
  const subFontSize = Math.max(8, Math.round(fontSize * 0.56));
  const subX = corner === 'top-left' ? x + 16 : x + bw;
  const subAnchor = corner === 'top-left' ? 'start' : 'end';
  return `
    <g id="badge-layer-last">
      <rect x="${x}" y="${y}" width="${bw}" height="${bh}" fill="#071109" fill-opacity="0.92" stroke="${accent}" stroke-width="2" />
      <rect x="${x}" y="${y}" width="6" height="${bh}" fill="${accent}" />
      <text x="${x + 16}" y="${y + Math.round(bh * 0.64)}" fill="#EDE6D3" font-family="monospace" font-weight="700" font-size="${fontSize}" letter-spacing="2">${escapeXml(badge.kind)}</text>
      ${
        badge.sublabel
          ? `<text x="${subX}" y="${y + bh + Math.round(subFontSize * 1.35)}" text-anchor="${subAnchor}" fill="#C9D8D3" font-family="monospace" font-size="${subFontSize}" letter-spacing="1">${escapeXml(badge.sublabel)}</text>`
          : ''
      }
    </g>
  `;
}

function renderScreenSvgPanel(spec, x0, y0, pw, ph, T, progress, seed) {
  const rng = mulberry32(seed ^ 0x51a7c3);
  const phosphor = spec.phosphor ?? 'teal';
  const accent =
    phosphor === 'amber'
      ? FILM_PALETTE_ANCHORS.tungstenAmber
      : phosphor === 'green'
        ? '#59C77B'
        : '#3FA8B2';
  const bg = FILM_PALETTE_ANCHORS.obsidianShadow;
  const gridCol = FILM_PALETTE_ANCHORS.deepTeal;

  const parts = [];
  const clipId = `scr_${seed}_${Math.round(x0)}_${Math.round(y0)}`;
  parts.push(`<defs><clipPath id="${clipId}"><rect x="0" y="0" width="${pw}" height="${ph}" /></clipPath></defs>`);
  parts.push(`<g transform="translate(${x0},${y0})" clip-path="url(#${clipId})">`);
  parts.push(`<rect x="0" y="0" width="${pw}" height="${ph}" fill="${bg}" />`);

  // Subtle archival coordinate grid (moving parallax gently with T)
  const driftX = (T * 3.5) % 48;
  for (let gx = -48; gx < pw + 48; gx += 48) {
    parts.push(`<line x1="${(gx + driftX).toFixed(1)}" y1="0" x2="${(gx + driftX).toFixed(1)}" y2="${ph}" stroke="${gridCol}" stroke-width="1" stroke-opacity="0.45" />`);
  }
  for (let gy = 0; gy < ph; gy += 48) {
    parts.push(`<line x1="0" y1="${gy}" x2="${pw}" y2="${gy}" stroke="${gridCol}" stroke-width="1" stroke-opacity="0.45" />`);
  }

  // Header strip
  const hdrH = Math.round(ph * 0.12);
  const hdrFont = Math.max(7, Math.min(26, Math.round(pw * 0.028)));
  parts.push(`<rect x="0" y="0" width="${pw}" height="${hdrH}" fill="#0B1B1E" stroke="${FILM_PALETTE_ANCHORS.slateTeal}" stroke-width="1.5" />`);
  parts.push(`<text x="${Math.round(pw * 0.03)}" y="${Math.round(hdrH * 0.66)}" fill="${accent}" font-family="monospace" font-weight="700" font-size="${hdrFont}" letter-spacing="1.2">${escapeXml(spec.title ?? 'ARCHIVAL TELEMETRY')}</text>`);
  if (spec.yearLabel) {
    parts.push(`<text x="${Math.round(pw * 0.96)}" y="${Math.round(hdrH * 0.66)}" text-anchor="end" fill="${FILM_PALETTE_ANCHORS.tungstenAmber}" font-family="monospace" font-weight="700" font-size="${hdrFont}">${escapeXml(spec.yearLabel)}</text>`);
  }

  if (spec.kind === 'world_map' || spec.kind === 'moon_map' || spec.kind === 'mars_map') {
    const panX = (progress - 0.5) * pw * 0.03;
    const panY = Math.sin(progress * Math.PI) * ph * 0.01;
    parts.push(`<g transform="translate(${panX.toFixed(1)},${panY.toFixed(1)})">`);
    const proj = (lon, lat) => [
      pw * (0.04 + ((lon + 180) / 360) * 0.92),
      ph * (0.14 + ((82 - lat) / 140) * 0.79),
    ];
    // Cold War lat/lon graticule & polar Arctic Circle
    for (let lon = -150; lon <= 180; lon += 30) {
      const [gx] = proj(lon, 0);
      parts.push(`<line x1="${gx.toFixed(1)}" y1="${(ph * 0.13).toFixed(1)}" x2="${gx.toFixed(1)}" y2="${(ph * 0.93).toFixed(1)}" stroke="${FILM_PALETTE_ANCHORS.slateTeal}" stroke-width="1" stroke-opacity="0.28" />`);
    }
    for (let lat = -40; lat <= 80; lat += 20) {
      const [, gy] = proj(0, lat);
      parts.push(`<line x1="${(pw * 0.04).toFixed(1)}" y1="${gy.toFixed(1)}" x2="${(pw * 0.96).toFixed(1)}" y2="${gy.toFixed(1)}" stroke="${FILM_PALETTE_ANCHORS.slateTeal}" stroke-width="1" stroke-opacity="0.28" />`);
    }
    const [, arcticY] = proj(0, 66.5);
    parts.push(`<line x1="${(pw * 0.04).toFixed(1)}" y1="${arcticY.toFixed(1)}" x2="${(pw * 0.96).toFixed(1)}" y2="${arcticY.toFixed(1)}" stroke="${FILM_PALETTE_ANCHORS.tungstenAmber}" stroke-width="1.2" stroke-opacity="0.38" stroke-dasharray="8 6" />`);

    // Simplified GeoJSON coastline polygons (authentic Eurasia, North America, Africa, Europe, Asia, Australia)
    const coastlines = [
      { id: 'na', red: false, pts: [[-166,65],[-156,71],[-134,69],[-110,69],[-94,63],[-82,63],[-78,52],[-64,60],[-56,51],[-66,44],[-75,35],[-81,25],[-83,30],[-90,29],[-97,26],[-96,19],[-87,21],[-83,10],[-79,9],[-92,15],[-105,20],[-112,31],[-117,33],[-124,41],[-124,49],[-135,57],[-151,60],[-162,55]] },
      { id: 'gl', red: false, pts: [[-52,60],[-42,60],[-34,68],[-20,76],[-28,82],[-52,81],[-68,76],[-54,68]] },
      { id: 'sa', red: false, pts: [[-79,9],[-72,12],[-60,8],[-50,0],[-35,-6],[-39,-15],[-42,-23],[-54,-35],[-65,-42],[-68,-54],[-74,-52],[-72,-35],[-71,-18],[-81,-5]] },
      { id: 'eu', red: false, pts: [[-9,37],[-9,43],[-2,44],[-4,48],[2,51],[8,54],[14,54],[22,55],[24,46],[28,41],[22,38],[16,40],[12,45],[5,43],[-5,36]] },
      { id: 'scand', red: false, pts: [[5,60],[11,64],[19,69],[30,70],[28,65],[22,60],[18,59],[12,56],[8,58]] },
      { id: 'ussr', red: true, pts: [[24,56],[30,60],[33,69],[44,67],[60,70],[72,73],[95,76],[115,74],[140,73],[168,69],[176,66],[162,60],[156,51],[141,53],[135,44],[131,42],[120,52],[105,50],[88,49],[80,42],[70,39],[58,38],[51,40],[45,42],[38,45],[32,46],[26,48],[24,52]] },
      { id: 'af', red: false, pts: [[-17,15],[-13,28],[-6,36],[10,37],[25,32],[33,31],[43,12],[51,11],[41,-2],[40,-15],[33,-26],[20,-35],[15,-26],[12,-6],[9,4],[-8,5]] },
      { id: 'asia', red: false, pts: [[27,41],[36,36],[35,31],[43,13],[58,22],[56,26],[49,30],[62,25],[68,23],[73,19],[77,8],[82,16],[89,22],[98,16],[100,13],[104,2],[109,12],[108,21],[118,24],[122,31],[120,38],[128,35],[129,42],[120,52],[105,50],[88,49],[80,42],[70,39],[58,38],[45,40],[36,41]] },
      { id: 'au', red: false, pts: [[114,-22],[122,-18],[131,-12],[136,-12],[142,-11],[146,-19],[153,-28],[150,-37],[140,-38],[130,-32],[115,-34]] },
    ];
    for (const poly of coastlines) {
      const d = poly.pts
        .map(([lon, lat], i) => {
          const [x, y] = proj(lon, lat);
          return `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
        })
        .join(' ') + ' Z';
      const fill = poly.red ? '#38221D' : FILM_PALETTE_ANCHORS.oliveDrab;
      const stroke = poly.red ? FILM_PALETTE_ANCHORS.saturatedRed : FILM_PALETTE_ANCHORS.slateTeal;
      parts.push(`<path d="${d}" fill="${fill}" fill-opacity="0.78" stroke="${stroke}" stroke-width="1.8" />`);
    }

    // Animated snapping threads
    for (const th of spec.threads ?? []) {
      const snapAt = th.snapAt ?? 0.35;
      const u = clamp((progress - snapAt * 0.5) / Math.max(0.15, 1 - snapAt * 0.5), 0, 1);
      const fx = th.from[0] * pw;
      const fy = th.from[1] * ph;
      const tx = lerp(fx, th.to[0] * pw, u);
      const ty = lerp(fy, th.to[1] * ph, u);
      const col =
        th.color === 'red'
          ? FILM_PALETTE_ANCHORS.saturatedRed
          : th.color === 'amber'
            ? FILM_PALETTE_ANCHORS.tungstenAmber
            : accent;
      parts.push(`<line x1="${fx.toFixed(1)}" y1="${fy.toFixed(1)}" x2="${tx.toFixed(1)}" y2="${ty.toFixed(1)}" stroke="${col}" stroke-width="3" stroke-dasharray="10 5" />`);
    }

    // Pulsing site pins (e.g., Baikonur)
    for (const pin of spec.pins ?? []) {
      const px = pin.x * pw;
      const py = pin.y * ph;
      const col =
        pin.color === 'red'
          ? FILM_PALETTE_ANCHORS.saturatedRed
          : pin.color === 'amber'
            ? FILM_PALETTE_ANCHORS.tungstenAmber
            : accent;
      const pulseR = 10 + ((T * 22) % 26);
      const pulseOp = clamp(1 - pulseR / 36, 0.1, 0.85);
      parts.push(`<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="${pulseR.toFixed(1)}" fill="none" stroke="${col}" stroke-width="2" stroke-opacity="${pulseOp.toFixed(2)}" />`);
      parts.push(`<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="7" fill="${col}" stroke="#071109" stroke-width="2" />`);
      parts.push(`<rect x="${(px + 12).toFixed(1)}" y="${(py - 14).toFixed(1)}" width="${Math.max(90, pin.label.length * 10 + 18)}" height="24" fill="#071109" fill-opacity="0.88" stroke="${col}" stroke-width="1" />`);
      parts.push(`<text x="${(px + 20).toFixed(1)}" y="${(py + 3).toFixed(1)}" fill="#F2EFE4" font-family="monospace" font-weight="700" font-size="${Math.max(11, Math.round(ph * 0.022))}">${escapeXml(pin.label)}</text>`);
    }
    parts.push(`</g>`);
  } else if (spec.kind === 'stamp_quad') {
    const padX = Math.round(pw * 0.05);
    const padY = hdrH + Math.round(ph * 0.05);
    const cw = Math.round((pw - padX * 3) / 2);
    const ch = Math.round((ph - padY - ph * 0.08) / 2);
    const titles = spec.lines && spec.lines.length >= 4
      ? spec.lines
      : ['N1-L3 LUNAR ROCKET', 'T-15 TOKAMAK', 'KM EKRANOPLAN', 'ENERGIA-BURAN'];
    for (let i = 0; i < 4; i++) {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const qx = padX + col * (cw + padX);
      const qy = padY + row * (ch + Math.round(ph * 0.035));
      parts.push(`<rect x="${qx}" y="${qy}" width="${cw}" height="${ch}" fill="#141C19" stroke="${FILM_PALETTE_ANCHORS.slateTeal}" stroke-width="2" />`);
      parts.push(`<text x="${qx + 16}" y="${qy + 30}" fill="#DFD8C4" font-family="monospace" font-weight="700" font-size="${Math.max(11, Math.round(ph * 0.024))}">${escapeXml(titles[i])}</text>`);
      // Blueprint schematic wireframe inside dossier card
      const bx = qx + cw * 0.5;
      const by = qy + ch * 0.58;
      const rot = (T * 14 + i * 25) % 360;
      parts.push(`<circle cx="${bx.toFixed(1)}" cy="${by.toFixed(1)}" r="${Math.round(ch * 0.26)}" fill="none" stroke="${FILM_PALETTE_ANCHORS.slateTeal}" stroke-width="1.5" stroke-dasharray="6 4" />`);
      parts.push(`<line x1="${(bx - ch * 0.34).toFixed(1)}" y1="${by.toFixed(1)}" x2="${(bx + ch * 0.34).toFixed(1)}" y2="${by.toFixed(1)}" stroke="${FILM_PALETTE_ANCHORS.agedWalnut}" stroke-width="2" transform="rotate(${rot.toFixed(1)} ${bx.toFixed(1)} ${by.toFixed(1)})" />`);

      // Sequential crimson X stamp
      const stampSpec = (spec.stamps ?? [])[i];
      const revealAt = stampSpec?.atProgress ?? (0.15 + i * 0.2);
      if (progress >= revealAt) {
        const sText = stampSpec?.text ?? 'FAILED';
        const sAngle = stampSpec?.angleDeg ?? (i % 2 === 0 ? -11 : 9);
        const slamScale = lerp(1.32, 1.0, clamp((progress - revealAt) / 0.12, 0, 1));
        parts.push(`<g transform="translate(${bx.toFixed(1)},${by.toFixed(1)}) rotate(${sAngle}) scale(${slamScale.toFixed(3)})">`);
        parts.push(`<line x1="${-cw * 0.32}" y1="${-ch * 0.26}" x2="${cw * 0.32}" y2="${ch * 0.26}" stroke="${FILM_PALETTE_ANCHORS.saturatedRed}" stroke-width="7" stroke-opacity="0.86" />`);
        parts.push(`<line x1="${cw * 0.32}" y1="${-ch * 0.26}" x2="${-cw * 0.32}" y2="${ch * 0.26}" stroke="${FILM_PALETTE_ANCHORS.saturatedRed}" stroke-width="7" stroke-opacity="0.86" />`);
        parts.push(`<rect x="${-cw * 0.36}" y="-22" width="${cw * 0.72}" height="44" fill="#071109" fill-opacity="0.82" stroke="${FILM_PALETTE_ANCHORS.saturatedRed}" stroke-width="3" />`);
        parts.push(`<text x="0" y="9" text-anchor="middle" fill="${FILM_PALETTE_ANCHORS.saturatedRed}" font-family="monospace" font-weight="900" font-size="${Math.max(14, Math.round(ph * 0.032))}" letter-spacing="3">${escapeXml(sText)}</text>`);
        parts.push(`</g>`);
      }
    }
  } else {
    // CRT boot / terminal ledger / radar telemetry
    const lines = spec.lines ?? [
      'OKB-1 ARCHIVE TERMINAL // REV 1969.07',
      'SYNCING TELEMETRY CHANNELS... OK',
      'CARD I:  N1-L3 STAGE-1 CLUSTER',
      'CARD II: T-15 SUPERCONDUCTING COILS',
      'CARD III: BAIKONUR COMPLEX 110',
    ];
    const totalChars = lines.reduce((acc, l) => acc + l.length, 0);
    let remaining = Math.floor(totalChars * clamp(progress * 1.15, 0.08, 1));
    let ly = hdrH + Math.round(ph * 0.11);
    const stepY = Math.round(ph * 0.095);
    const bodyFont = Math.max(6, Math.min(22, Math.round(pw * 0.025)));
    for (const line of lines) {
      const shown = line.slice(0, Math.max(0, remaining));
      remaining -= line.length;
      if (shown.length > 0) {
        parts.push(`<text x="${Math.round(pw * 0.05)}" y="${ly}" fill="${accent}" font-family="monospace" font-size="${bodyFont}">${escapeXml(shown)}</text>`);
      }
      ly += stepY;
    }
    // Animated telemetry waveform at bottom
    const waveY = ph * 0.78;
    let d = `M ${pw * 0.05} ${waveY}`;
    for (let i = 0; i <= 40; i++) {
      const wx = pw * 0.05 + (i / 40) * pw * 0.9;
      const wy = waveY + Math.sin(i * 0.55 + T * 6.0) * ph * 0.045 * (0.4 + 0.6 * rng());
      d += ` L ${wx.toFixed(1)} ${wy.toFixed(1)}`;
    }
    parts.push(`<path d="${d}" fill="none" stroke="${FILM_PALETTE_ANCHORS.tungstenAmber}" stroke-width="2.5" />`);
  }

  // Deterministic scanline sweep bar
  const scanY = ((T * 140) % ph).toFixed(1);
  parts.push(`<rect x="0" y="${scanY}" width="${pw}" height="6" fill="${accent}" fill-opacity="0.14" />`);
  parts.push(`</g>`);
  return parts.join('\n');
}

function renderSet3DSvgPanel(setId, params, cam, x0, y0, pw, ph, T, progress, seed, screenSpec) {
  const u = evalCameraEase(progress, cam.easing ?? 'easeInOut');
  const camX = lerp(cam.posStart[0], cam.posEnd[0], u);
  const camY = lerp(cam.posStart[1], cam.posEnd[1], u);
  const camZ = lerp(cam.posStart[2], cam.posEnd[2], u);
  const fov = lerp(cam.fovStart ?? 40, cam.fovEnd ?? cam.fovStart ?? 40, u);

  // Perspective camera shift for authentic dolly/pan motion
  const pxShift = -camX * pw * 0.045;
  const pyShift = (camY - 1.5) * ph * 0.04;
  const zoom = clamp(42 / Math.max(18, fov) * (1 + (3.2 - camZ) * 0.035), 0.78, 1.48);
  const rng = mulberry32(seed);
  const era = params?.era ?? '1969';
  const lighting = params?.lightingState ?? params?.blindsState ?? 'predawn';

  const parts = [];
  parts.push(`<g transform="translate(${x0},${y0})">`);

  // Background atmosphere by set & lighting state
  let bgTop = FILM_PALETTE_ANCHORS.obsidianShadow;
  let bgBot = FILM_PALETTE_ANCHORS.deepTeal;
  if (setId === 'set_f_deep_orbit') {
    bgTop = '#020406';
    bgBot = '#04090E';
  } else if (lighting === 'sun_morning' || lighting === 'golden') {
    bgTop = '#1E2D2A';
    bgBot = '#5A3A18';
  } else if (setId === 'set_b_pad_moon') {
    bgTop = '#071216';
    bgBot = '#19363B';
  }

  const gradId = `bg_${seed}_${x0}`;
  parts.push(`
    <defs>
      <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${bgTop}" />
        <stop offset="100%" stop-color="${bgBot}" />
      </linearGradient>
    </defs>
    <rect x="0" y="0" width="${pw}" height="${ph}" fill="url(#${gradId})" />
  `);

  parts.push(`<g transform="translate(${(pw * 0.5 + pxShift).toFixed(1)},${(ph * 0.5 + pyShift).toFixed(1)}) scale(${zoom.toFixed(4)}) translate(${(-pw * 0.5).toFixed(1)},${(-ph * 0.5).toFixed(1)})">`);

  if (setId === 'set_a_desk') {
    // Blinds & Predawn window slats on left-back wall
    const winX = pw * 0.08;
    const winY = ph * 0.08;
    const winW = pw * 0.34;
    const winH = ph * 0.48;
    const skyFill = lighting === 'dawn' ? '#225B62' : lighting === 'golden' ? '#784319' : '#0B2328';
    parts.push(`<rect x="${winX}" y="${winY}" width="${winW}" height="${winH}" fill="${skyFill}" stroke="#12211D" stroke-width="4" />`);
    for (let s = 0; s < 10; s++) {
      const sy = winY + s * (winH / 10);
      parts.push(`<rect x="${winX}" y="${sy.toFixed(1)}" width="${winW}" height="${(winH / 16).toFixed(1)}" fill="#071109" fill-opacity="0.86" />`);
    }
    // Pinboard with archival photos & red strings on right wall
    const pbX = pw * 0.52;
    const pbY = ph * 0.08;
    const pbW = pw * 0.40;
    const pbH = ph * 0.42;
    parts.push(`<rect x="${pbX}" y="${pbY}" width="${pbW}" height="${pbH}" fill="#1B211A" stroke="${FILM_PALETTE_ANCHORS.agedWalnut}" stroke-width="4" />`);
    const photoCount = params?.wallPhotoCount ?? (era === '2026' ? 9 : era === '1991' ? 6 : 4);
    for (let p = 0; p < photoCount; p++) {
      const rx = pbX + 18 + (p % 3) * (pbW * 0.3);
      const ry = pbY + 18 + Math.floor(p / 3) * (pbH * 0.3);
      parts.push(`<rect x="${rx.toFixed(1)}" y="${ry.toFixed(1)}" width="${(pbW * 0.22).toFixed(1)}" height="${(pbH * 0.24).toFixed(1)}" fill="#CFC6B0" stroke="#071109" stroke-width="2" />`);
      parts.push(`<circle cx="${(rx + pbW * 0.11).toFixed(1)}" cy="${(ry + 6).toFixed(1)}" r="3.5" fill="${FILM_PALETTE_ANCHORS.saturatedRed}" />`);
    }

    // Walnut Archival Desk surface
    parts.push(`<polygon points="${pw * 0.02},${ph * 0.62} ${pw * 0.98},${ph * 0.62} ${pw},${ph} 0,${ph}" fill="${FILM_PALETTE_ANCHORS.agedWalnut}" stroke="#38200D" stroke-width="3" />`);
    // Warm tungsten banker lamp pool
    if (params?.lampOn !== false) {
      const flicker = 0.88 + 0.08 * Math.sin(T * 7.2);
      parts.push(`<ellipse cx="${pw * 0.28}" cy="${ph * 0.76}" rx="${pw * 0.26}" ry="${ph * 0.16}" fill="${FILM_PALETTE_ANCHORS.tungstenAmber}" fill-opacity="${(0.24 * flicker).toFixed(3)}" />`);
      // Lamp shade & brass stem
      parts.push(`<rect x="${pw * 0.19}" y="${ph * 0.48}" width="10" height="${ph * 0.20}" fill="#B88732" />`);
      parts.push(`<polygon points="${pw * 0.14},${ph * 0.44} ${pw * 0.27},${ph * 0.44} ${pw * 0.30},${ph * 0.51} ${pw * 0.11},${ph * 0.51}" fill="#1E4A36" stroke="#071109" stroke-width="2" />`);
    }

    // Desk clock showing 03:00 + moving sweep second hand
    const clkX = pw * 0.36;
    const clkY = ph * 0.67;
    const secAngle = ((T * 6) % 360) - 90;
    parts.push(`<circle cx="${clkX}" cy="${clkY}" r="${ph * 0.065}" fill="#121815" stroke="#B88732" stroke-width="4" />`);
    parts.push(`<line x1="${clkX}" y1="${clkY}" x2="${clkX}" y2="${clkY - ph * 0.045}" stroke="#F2EFE4" stroke-width="3" />`);
    parts.push(`<line x1="${clkX}" y1="${clkY}" x2="${clkX + ph * 0.036}" y2="${clkY}" stroke="#F2EFE4" stroke-width="4" />`);
    parts.push(`<line x1="${clkX}" y1="${clkY}" x2="${(clkX + Math.cos((secAngle * Math.PI) / 180) * ph * 0.052).toFixed(1)}" y2="${(clkY + Math.sin((secAngle * Math.PI) / 180) * ph * 0.052).toFixed(1)}" stroke="${FILM_PALETTE_ANCHORS.saturatedRed}" stroke-width="2" />`);

    // CRT / Monitor on right half of desk
    const monW = pw * 0.26;
    const monH = ph * 0.25;
    const monX = pw * 0.64;
    const monY = ph * 0.45;
    parts.push(`<rect x="${monX - 8}" y="${monY - 8}" width="${monW + 16}" height="${monH + 16}" rx="6" fill="#2A302B" stroke="#0B110E" stroke-width="3" />`);
    if (screenSpec) {
      parts.push(renderScreenSvgPanel(screenSpec, monX, monY, monW, monH, T, progress, seed ^ 0x33));
    } else {
      parts.push(`<rect x="${monX}" y="${monY}" width="${monW}" height="${monH}" fill="#081C20" />`);
      parts.push(`<line x1="${monX + 12}" y1="${monY + monH * 0.5}" x2="${monX + monW - 12}" y2="${monY + monH * 0.5 + Math.sin(T * 5) * 14}" stroke="${FILM_PALETTE_ANCHORS.tungstenAmber}" stroke-width="2" />`);
    }

    // Three dossier cards on desk foreground (Cards I, II, III)
    for (let c = 0; c < 3; c++) {
      const cx = pw * (0.43 + c * 0.11);
      const cy = ph * 0.77;
      const flipped = (params?.cardsFlipped?.[c] ?? 0) > 0.5;
      parts.push(`<rect x="${cx}" y="${cy}" width="${pw * 0.085}" height="${ph * 0.13}" fill="${flipped ? '#DFD4B8' : '#25312A'}" stroke="${FILM_PALETTE_ANCHORS.tungstenAmber}" stroke-width="1.5" />`);
      parts.push(`<text x="${cx + pw * 0.042}" y="${cy + ph * 0.075}" text-anchor="middle" fill="${flipped ? FILM_PALETTE_ANCHORS.saturatedRed : '#C8D0C5'}" font-family="monospace" font-weight="700" font-size="${Math.max(10, Math.round(ph * 0.025))}">${['I', 'II', 'III'][c]}</text>`);
    }

    // Tea glass with animated deterministic rising steam curl
    const tx = pw * 0.12;
    const ty = ph * 0.73;
    parts.push(`<rect x="${tx}" y="${ty}" width="${pw * 0.04}" height="${ph * 0.11}" fill="#91A8A5" fill-opacity="0.38" stroke="#D2C29D" stroke-width="2" />`);
    const steamPath = `M ${tx + pw * 0.02} ${ty - 4} Q ${tx + pw * 0.01 + Math.sin(T * 2.5) * 12} ${ty - 36} ${tx + pw * 0.025 + Math.cos(T * 2.1) * 14} ${ty - 72}`;
    parts.push(`<path d="${steamPath}" fill="none" stroke="#DCE6E3" stroke-opacity="0.35" stroke-width="4" stroke-linecap="round" />`);
  } else if (setId === 'set_b_pad_moon') {
    // Baikonur N1 launch pad & umbilical gantry tower
    parts.push(`<rect x="0" y="${ph * 0.72}" width="${pw}" height="${ph * 0.28}" fill="#1B211C" />`);
    // Rocket silhouette (N1 conical cluster)
    const rx = pw * 0.48;
    parts.push(`<polygon points="${rx},${ph * 0.12} ${rx + pw * 0.075},${ph * 0.74} ${rx - pw * 0.075},${ph * 0.74}" fill="#35403B" stroke="#071109" stroke-width="3" />`);
    // Gantry lattice tower
    parts.push(`<rect x="${pw * 0.62}" y="${ph * 0.16}" width="${pw * 0.07}" height="${ph * 0.58}" fill="none" stroke="${FILM_PALETTE_ANCHORS.agedWalnut}" stroke-width="4" />`);
    for (let g = 0; g < 8; g++) {
      const gy = ph * (0.18 + g * 0.068);
      parts.push(`<line x1="${pw * 0.62}" y1="${gy}" x2="${pw * 0.69}" y2="${gy + ph * 0.05}" stroke="${FILM_PALETTE_ANCHORS.agedWalnut}" stroke-width="2" />`);
    }
    // Pre-ignition cryogenic steam & tungsten amber floodlights
    const plumeR = pw * (0.14 + 0.04 * Math.sin(T * 8.0));
    parts.push(`<ellipse cx="${rx}" cy="${ph * 0.75}" rx="${plumeR.toFixed(1)}" ry="${(ph * 0.09).toFixed(1)}" fill="${FILM_PALETTE_ANCHORS.tungstenAmber}" fill-opacity="0.46" />`);
    parts.push(`<ellipse cx="${rx + Math.sin(T * 3.1) * 28}" cy="${ph * 0.76}" rx="${(plumeR * 1.35).toFixed(1)}" ry="${(ph * 0.06).toFixed(1)}" fill="#CEDBD8" fill-opacity="0.28" />`);
  } else if (setId === 'set_d_chamber_hallway') {
    // Perspective corridor (rain_night teal vs sun_morning warm tungsten)
    const isSun = lighting === 'sun_morning';
    const wallCol = isSun ? '#5A3A1E' : '#0E292E';
    const trimCol = isSun ? FILM_PALETTE_ANCHORS.tungstenAmber : '#368791';
    parts.push(`<polygon points="0,0 ${pw * 0.28},${ph * 0.20} ${pw * 0.28},${ph * 0.80} 0,${ph}" fill="${wallCol}" stroke="#071109" stroke-width="2" />`);
    parts.push(`<polygon points="${pw},0 ${pw * 0.72},${ph * 0.20} ${pw * 0.72},${ph * 0.80} ${pw},${ph}" fill="${wallCol}" stroke="#071109" stroke-width="2" />`);
    parts.push(`<rect x="${pw * 0.28}" y="${ph * 0.20}" width="${pw * 0.44}" height="${ph * 0.60}" fill="${isSun ? '#8F5824' : '#091A1E'}" stroke="${trimCol}" stroke-width="3" />`);
    // Moving rain streaks or sun motes
    for (let i = 0; i < 28; i++) {
      const mx = (rng() * pw + T * (isSun ? 18 : -40)) % pw;
      const my = (rng() * ph + T * (isSun ? 12 : 160)) % ph;
      const xPos = mx < 0 ? mx + pw : mx;
      const yPos = my < 0 ? my + ph : my;
      if (isSun) {
        parts.push(`<circle cx="${xPos.toFixed(1)}" cy="${yPos.toFixed(1)}" r="2.5" fill="${FILM_PALETTE_ANCHORS.tungstenAmber}" fill-opacity="0.55" />`);
      } else {
        parts.push(`<line x1="${xPos.toFixed(1)}" y1="${yPos.toFixed(1)}" x2="${(xPos - 5).toFixed(1)}" y2="${(yPos + 18).toFixed(1)}" stroke="#8AC5CC" stroke-opacity="0.45" stroke-width="1.5" />`);
      }
    }
    // Natural human backlit silhouette (head, neck, sloped shoulders, overcoat torso, arms, two legs; zero faces)
    const silX = pw * (0.49 + Math.sin(T * 1.1) * 0.015);
    const sH = ph * 0.42;
    const footY = ph * 0.82;
    const headY = footY - sH * 0.91;
    parts.push(`<g fill="#071109">`);
    // Head + distinct neck
    parts.push(`<ellipse cx="${silX.toFixed(1)}" cy="${headY.toFixed(1)}" rx="${(sH * 0.056).toFixed(1)}" ry="${(sH * 0.068).toFixed(1)}" />`);
    parts.push(`<rect x="${(silX - sH * 0.024).toFixed(1)}" y="${(headY + sH * 0.055).toFixed(1)}" width="${(sH * 0.048).toFixed(1)}" height="${(sH * 0.055).toFixed(1)}" />`);
    // Sloped shoulders + tailored overcoat torso + arms + hem
    parts.push(`<path d="M ${(silX - sH * 0.04).toFixed(1)} ${(headY + sH * 0.095).toFixed(1)} L ${(silX - sH * 0.145).toFixed(1)} ${(headY + sH * 0.15).toFixed(1)} L ${(silX - sH * 0.175).toFixed(1)} ${(headY + sH * 0.44).toFixed(1)} L ${(silX - sH * 0.135).toFixed(1)} ${(headY + sH * 0.45).toFixed(1)} L ${(silX - sH * 0.105).toFixed(1)} ${(headY + sH * 0.25).toFixed(1)} L ${(silX - sH * 0.13).toFixed(1)} ${(footY - sH * 0.26).toFixed(1)} L ${(silX + sH * 0.13).toFixed(1)} ${(footY - sH * 0.26).toFixed(1)} L ${(silX + sH * 0.105).toFixed(1)} ${(headY + sH * 0.25).toFixed(1)} L ${(silX + sH * 0.135).toFixed(1)} ${(headY + sH * 0.45).toFixed(1)} L ${(silX + sH * 0.175).toFixed(1)} ${(headY + sH * 0.44).toFixed(1)} L ${(silX + sH * 0.145).toFixed(1)} ${(headY + sH * 0.15).toFixed(1)} L ${(silX + sH * 0.04).toFixed(1)} ${(headY + sH * 0.095).toFixed(1)} Z" />`);
    // Two distinct legs & boots grounded at floor
    parts.push(`<rect x="${(silX - sH * 0.088).toFixed(1)}" y="${(footY - sH * 0.27).toFixed(1)}" width="${(sH * 0.062).toFixed(1)}" height="${(sH * 0.27).toFixed(1)}" rx="3" />`);
    parts.push(`<rect x="${(silX + sH * 0.026).toFixed(1)}" y="${(footY - sH * 0.27).toFixed(1)}" width="${(sH * 0.062).toFixed(1)}" height="${(sH * 0.27).toFixed(1)}" rx="3" />`);
    parts.push(`</g>`);
  } else if (setId === 'set_f_deep_orbit') {
    // Deep space starfield (envIntensity = 0.0, zero fog) + curved planetary limb + Mir-2 orbital truss
    for (let s = 0; s < 90; s++) {
      const sx = rng() * pw;
      const sy = rng() * ph * 0.72;
      const sr = 0.8 + rng() * 1.6;
      parts.push(`<circle cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" r="${sr.toFixed(1)}" fill="#E7EFEF" fill-opacity="${(0.35 + rng() * 0.6).toFixed(2)}" />`);
    }
    // Curved Mars/Earth horizon arc
    parts.push(`<circle cx="${pw * 0.52}" cy="${ph * 1.48}" r="${ph * 0.92}" fill="#102C34" stroke="#3FA8B2" stroke-width="4" />`);
    // Rotating Mir-2 station silhouette + solar arrays
    const stX = pw * (0.44 + progress * 0.10);
    const stY = ph * (0.38 - progress * 0.04);
    parts.push(`<g transform="translate(${stX.toFixed(1)},${stY.toFixed(1)}) rotate(${(-8 + T * 2.2).toFixed(2)})">`);
    parts.push(`<rect x="${-pw * 0.14}" y="-6" width="${pw * 0.28}" height="12" fill="#B8C4C2" stroke="#071109" stroke-width="2" />`);
    parts.push(`<rect x="${-pw * 0.09}" y="${-ph * 0.14}" width="${pw * 0.045}" height="${ph * 0.28}" fill="#1F5059" stroke="${FILM_PALETTE_ANCHORS.tungstenAmber}" stroke-width="1.5" />`);
    parts.push(`<rect x="${pw * 0.045}" y="${-ph * 0.14}" width="${pw * 0.045}" height="${ph * 0.28}" fill="#1F5059" stroke="${FILM_PALETTE_ANCHORS.tungstenAmber}" stroke-width="1.5" />`);
    parts.push(`</g>`);
  } else {
    // Control server / World street architectural fallback
    for (let b = 0; b < 7; b++) {
      const bx = pw * (0.04 + b * 0.135);
      const bh = ph * (0.36 + (b % 3) * 0.11);
      parts.push(`<rect x="${bx}" y="${ph - bh}" width="${pw * 0.11}" height="${bh}" fill="#152628" stroke="${FILM_PALETTE_ANCHORS.slateTeal}" stroke-width="2" />`);
      const blink = Math.sin(T * 5 + b * 1.7) > 0 ? FILM_PALETTE_ANCHORS.tungstenAmber : FILM_PALETTE_ANCHORS.saturatedRed;
      parts.push(`<circle cx="${bx + 14}" cy="${ph - bh + 18}" r="4" fill="${blink}" />`);
    }
  }

  parts.push(`</g>`);
  parts.push(`</g>`);
  return parts.join('\n');
}

async function renderFrameRasterFallback(item, seg, width, height, outPath) {
  const { shot, T, progress } = item;
  const seed = frameSeedHash(T, shot.shotId, (seg.seed ?? 19690720) + (shot.seedOffset ?? 0));
  const bodyParts = [];

  if (shot.renderMode === 'screen2d' && shot.screenSpec) {
    bodyParts.push(renderScreenSvgPanel(shot.screenSpec, 0, 0, width, height, T, progress, seed));
  } else if (shot.renderMode === 'split' && shot.splitSpec) {
    const seamX = Math.round(width * (shot.splitSpec.seamX ?? 0.5));
    const pillarW = Math.max(4, Math.round((shot.splitSpec.pillarWidthPx ?? 8) * (width / 1920)));
    const leftW = seamX - Math.floor(pillarW / 2);
    const rightX = seamX + Math.ceil(pillarW / 2);
    const rightW = width - rightX;

    bodyParts.push(`<defs><clipPath id="clipL"><rect x="0" y="0" width="${leftW}" height="${height}" /></clipPath><clipPath id="clipR"><rect x="${rightX}" y="0" width="${rightW}" height="${height}" /></clipPath></defs>`);
    bodyParts.push(`<g clip-path="url(#clipL)">${renderSet3DSvgPanel(shot.splitSpec.left.setId ?? shot.setId, shot.splitSpec.left.setParams ?? shot.setParams, shot.splitSpec.left.camera ?? shot.camera, 0, 0, leftW, height, T, progress, seed ^ 0x11, shot.splitSpec.left.screenSpec)}</g>`);
    bodyParts.push(`<g clip-path="url(#clipR)">${renderSet3DSvgPanel(shot.splitSpec.right.setId ?? shot.setId, shot.splitSpec.right.setParams ?? shot.setParams, shot.splitSpec.right.camera ?? shot.camera, rightX, 0, rightW, height, T, progress, seed ^ 0x22, shot.splitSpec.right.screenSpec)}</g>`);
    // Archival matte center seam pillar
    bodyParts.push(`<rect x="${leftW}" y="0" width="${pillarW}" height="${height}" fill="#071109" />`);
    bodyParts.push(`<line x1="${leftW}" y1="0" x2="${leftW}" y2="${height}" stroke="${FILM_PALETTE_ANCHORS.slateTeal}" stroke-width="1" />`);
    bodyParts.push(`<line x1="${rightX}" y1="0" x2="${rightX}" y2="${height}" stroke="${FILM_PALETTE_ANCHORS.tungstenAmber}" stroke-width="1" />`);
  } else {
    bodyParts.push(
      renderSet3DSvgPanel(shot.setId, shot.setParams, shot.camera, 0, 0, width, height, T, progress, seed, shot.screenSpec)
    );
  }

  // Subtle archival vignette + deterministic micro film grain dots (before 2D badge)
  const rng = mulberry32(seed ^ 0x9931);
  const grainDots = [];
  for (let i = 0; i < 42; i++) {
    const gx = Math.floor(rng() * width);
    const gy = Math.floor(rng() * height);
    grainDots.push(`<rect x="${gx}" y="${gy}" width="2" height="2" fill="#EDE6D3" fill-opacity="0.045" />`);
  }

  // Guardrail 3: 2D badges composited STRICTLY LAST on top of grade/vignette
  const badgeSvg = renderBadgeSvg(shot.badge, width, height);

  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <rect x="0" y="0" width="${width}" height="${height}" fill="#071109" />
  ${bodyParts.join('\n')}
  <defs>
    <radialGradient id="vig" cx="50%" cy="50%" r="68%">
      <stop offset="65%" stop-color="#000000" stop-opacity="0" />
      <stop offset="100%" stop-color="#071109" stop-opacity="0.46" />
    </radialGradient>
  </defs>
  <rect x="0" y="0" width="${width}" height="${height}" fill="url(#vig)" />
  <g id="grain-layer">${grainDots.join('')}</g>
  ${badgeSvg}
</svg>`;

  await sharp(Buffer.from(svg)).png({ compressionLevel: 1, effort: 1 }).toFile(outPath);
}

async function tryLoadPlaywright() {
  for (const pkg of ['playwright-core', 'playwright']) {
    try {
      const mod = await import(pkg);
      const chromium = mod.chromium ?? mod.default?.chromium ?? null;
      if (chromium) return chromium;
    } catch {
      // try next package name
    }
  }
  return null;
}

function resolveChromiumExecutable() {
  const candidates = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell',
  ].filter(Boolean);

  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }

  // Scan /ms-playwright for any installed headless shell or chromium binary
  if (fs.existsSync('/ms-playwright')) {
    for (const entry of fs.readdirSync('/ms-playwright')) {
      const p1 = path.join('/ms-playwright', entry, 'chrome-headless-shell-linux64', 'chrome-headless-shell');
      if (fs.existsSync(p1)) return p1;
      const p2 = path.join('/ms-playwright', entry, 'chrome-linux', 'chrome');
      if (fs.existsSync(p2)) return p2;
    }
  }
  return undefined;
}

async function assertFilmServerReachable(url) {
  let res;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(5000) });
  } catch (err) {
    throw new Error(
      `Playwright WebGL film endpoint unreachable at ${url} (${err instanceof Error ? err.message : String(err)}). Ensure the Vite dev server is running on port 3000.`
    );
  }
  if (!res.ok) {
    throw new Error(`Playwright WebGL film endpoint returned HTTP ${res.status} at ${url}.`);
  }
}

async function renderWithPlaywright(chromium, tasks, seg, args, framesDir) {
  await assertFilmServerReachable(args.url);
  const executablePath = resolveChromiumExecutable();
  const launchOpts = {
    headless: true,
    args: [
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-webgl',
      '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist',
      '--no-sandbox',
      '--disable-dev-shm-usage',
    ],
  };
  if (executablePath) {
    launchOpts.executablePath = executablePath;
  }

  const browser = await chromium.launch(launchOpts);
  let pageRecycles = 0;

  try {
    const openPage = async () => {
      const context = await browser.newContext({
        viewport: { width: args.width, height: args.height },
        deviceScaleFactor: 1,
      });
      const page = await context.newPage();
      const pageErrors = [];
      page.on('pageerror', (err) => pageErrors.push(err?.message || String(err)));

      const texRes = args.master && !args.draft && !args.inspect ? 4096 : 1024;
      const targetUrl = `${args.url}?width=${args.width}&height=${args.height}&seed=${seg.seed ?? 19690720}&texRes=${texRes}`;
      await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForFunction(() => Boolean(window.__FILM__), { timeout: 25000 });
      await page.evaluate(
        ({ width, height, seed, textureResolution }) =>
          window.__FILM__.init({ width, height, aspect: width / height, seed, textureResolution }),
        { width: args.width, height: args.height, seed: seg.seed ?? 19690720, textureResolution: texRes }
      );
      if (pageErrors.length > 0) {
        throw new Error(`Playwright film.html page error during init: ${pageErrors.join(' | ')}`);
      }
      return { context, page, pageErrors };
    };

    const workerCount = Math.min(Math.max(1, args.workers), Math.max(1, tasks.length), 6);
    const chunkSize = Math.ceil(tasks.length / workerCount);
    const chunks = [];
    for (let i = 0; i < tasks.length; i += chunkSize) {
      chunks.push(tasks.slice(i, i + chunkSize));
    }

    let totalDone = 0;
    const totalTasks = tasks.length;

    const runWorker = async (workerTasks) => {
      let session = await openPage();
      let renderedSinceRecycle = 0;
      try {
        for (const item of workerTasks) {
          if (renderedSinceRecycle >= args.recycleEvery) {
            await session.context.close();
            session = await openPage();
            renderedSinceRecycle = 0;
            pageRecycles++;
          }
          const pngBase64 = await session.page.evaluate(
            async ({ T, shot }) => {
              await window.__FILM__.renderAt(T, shot);
              const canvas = document.querySelector('canvas');
              if (!canvas) throw new Error('WebGL canvas not found in film.html');
              const dataUrl = canvas.toDataURL('image/png');
              return dataUrl.slice('data:image/png;base64,'.length);
            },
            { T: item.T, shot: item.shot }
          );
          if (session.pageErrors.length > 0) {
            throw new Error(`Playwright film.html error at frame ${item.globalIdx}: ${session.pageErrors.join(' | ')}`);
          }
          const outPath = path.join(framesDir, frameFilename(item.globalIdx));
          fs.writeFileSync(outPath, Buffer.from(pngBase64, 'base64'));
          renderedSinceRecycle++;
          totalDone++;
          if (totalDone % 60 === 0 || totalDone === totalTasks) {
            console.error(`[render-segment] playwright progress: ${totalDone}/${totalTasks} frames`);
          }
        }
      } finally {
        await session.context.close();
      }
    };

    await Promise.all(chunks.map((chunk) => runWorker(chunk)));
  } finally {
    await browser.close();
  }
  return { pageRecycles };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.segPath || !args.outDir) {
    console.error('Usage: render-segment.mjs <segJson> --out <dir> [--width 1920 --height 1080 --fps 24 --draft --master --inspect --resume --engine playwright|raster|auto]');
    process.exit(1);
  }

  // Strict guard: --master NEVER allows deterministic-raster fallback
  if (args.master && args.engine === 'raster') {
    throw new Error('--master mode forbids --engine raster; real Three.js WebGL via --engine playwright is mandatory.');
  }
  const requirePlaywright = args.master || args.engine === 'playwright';

  const seg = JSON.parse(fs.readFileSync(args.segPath, 'utf8'));
  const framesDir = path.join(args.outDir, 'frames');
  fs.mkdirSync(framesDir, { recursive: true });

  // Resolve render engine FIRST so engine switches (e.g. raster -> playwright) invalidate stale frames automatically
  let chromium = null;
  if (requirePlaywright || args.engine === 'auto') {
    chromium = await tryLoadPlaywright();
    if (requirePlaywright && !chromium) {
      throw new Error(
        'Playwright WebGL engine is required (for --master or --engine playwright), but neither `playwright-core` nor `playwright` could be loaded. Refusing silent 2D fallback.'
      );
    }
  }

  let usePlaywright = Boolean(chromium);
  if (usePlaywright && !requirePlaywright) {
    try {
      await assertFilmServerReachable(args.url);
    } catch {
      usePlaywright = false;
    }
  } else if (requirePlaywright) {
    await assertFilmServerReachable(args.url);
  }

  const engineUsed = usePlaywright ? 'playwright' : 'deterministic-raster';

  const schedule = buildShotFrameSchedule(seg, args.fps);
  const hashFile = path.join(args.outDir, 'shot_hashes.json');
  const prevHashes = fs.existsSync(hashFile) ? JSON.parse(fs.readFileSync(hashFile, 'utf8')) : {};
  const nextHashes = {};

  const texResUsed = args.master && !args.draft && !args.inspect ? 4096 : 1024;
  // Per-shot hash diffing: wipe ONLY shots whose config/resolution/fps/engine/textureResolution changed
  const changedShotIds = new Set();
  for (const shot of seg.shots) {
    const h = stableShotHash(shot, {
      width: args.width,
      height: args.height,
      fps: args.fps,
      seed: seg.seed ?? 19690720,
      engine: engineUsed,
      textureResolution: texResUsed,
    });
    nextHashes[shot.shotId] = h;
    if (prevHashes[shot.shotId] && prevHashes[shot.shotId] !== h) {
      changedShotIds.add(shot.shotId);
    }
  }

  if (changedShotIds.size > 0) {
    for (const item of schedule) {
      if (changedShotIds.has(item.shot.shotId)) {
        const p = path.join(framesDir, frameFilename(item.globalIdx));
        if (fs.existsSync(p)) fs.unlinkSync(p);
      }
    }
  }

  // Select frames to render (--inspect picks 3 keyframes per shot: start / mid / end)
  let targetItems = schedule;
  if (args.inspect) {
    const inspectList = [];
    for (let sIdx = 0; sIdx < seg.shots.length; sIdx++) {
      const shotFrames = schedule.filter((it) => it.shotIdx === sIdx);
      if (shotFrames.length === 0) continue;
      inspectList.push(shotFrames[0]);
      if (shotFrames.length > 2) inspectList.push(shotFrames[Math.floor(shotFrames.length / 2)]);
      if (shotFrames.length > 1) inspectList.push(shotFrames[shotFrames.length - 1]);
    }
    targetItems = inspectList;
  } else if (args.onlyFrames) {
    targetItems = schedule.filter((it) => args.onlyFrames.has(it.globalIdx));
  }

  // Resume filter: skip valid existing PNG frames (PNG signature + IEND validated)
  let skipped = 0;
  const pending = [];
  for (const item of targetItems) {
    const outPath = path.join(framesDir, frameFilename(item.globalIdx));
    if (args.resume && isValidPngFile(outPath)) {
      skipped++;
    } else {
      pending.push(item);
    }
  }

  const boundedPending = pending.slice(0, args.maxFrames);
  let pageRecycles = 0;

  if (boundedPending.length > 0) {
    if (usePlaywright) {
      const res = await renderWithPlaywright(chromium, boundedPending, seg, args, framesDir);
      pageRecycles = res.pageRecycles;
    } else {
      // Deterministic chunked parallel worker pool (draft / explicit --engine raster only)
      const concurrency = Math.min(Math.max(1, args.workers), 8);
      let cursor = 0;
      const runWorker = async () => {
        while (cursor < boundedPending.length) {
          const idx = cursor++;
          const item = boundedPending[idx];
          const outPath = path.join(framesDir, frameFilename(item.globalIdx));
          await renderFrameRasterFallback(item, seg, args.width, args.height, outPath);
        }
      };
      await Promise.all(Array.from({ length: concurrency }, () => runWorker()));
      pageRecycles = Math.floor(boundedPending.length / args.recycleEvery);
    }
  }

  fs.writeFileSync(hashFile, JSON.stringify(nextHashes, null, 2));

  const manifest = {
    segmentId: seg.segmentId,
    engine: engineUsed,
    width: args.width,
    height: args.height,
    fps: args.fps,
    totalScheduledFrames: schedule.length,
    renderedNow: boundedPending.length,
    skippedResume: skipped,
    changedShotsWiped: [...changedShotIds],
    pageRecycles,
    inspectMode: args.inspect,
    shots: seg.shots.map((s) => {
      const sf = schedule.filter((it) => it.shot.shotId === s.shotId);
      return {
        shotId: s.shotId,
        title: s.title,
        t0: s.t0,
        t1: s.t1,
        startFrame: sf[0]?.globalIdx ?? 0,
        frameCount: sf.length,
        transitionIn: s.transitionIn ?? { kind: 'hard', durationFrames: 0 },
        depthPost: Boolean(s.depthPost),
        allowFreeze: Boolean(s.allowFreeze),
        badge: s.badge?.kind ?? 'NONE',
      };
    }),
  };

  fs.writeFileSync(path.join(args.outDir, 'render_manifest.json'), JSON.stringify(manifest, null, 2));
  console.log(
    JSON.stringify({
      ok: true,
      segmentId: seg.segmentId,
      engine: engineUsed,
      renderedNow: boundedPending.length,
      skippedResume: skipped,
      totalScheduledFrames: schedule.length,
      pageRecycles,
    })
  );
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    console.error('[render-segment] ERROR:', err);
    process.exit(1);
  });
}
