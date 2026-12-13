import {
  FILM_PALETTE_ANCHORS,
  clamp,
  frameSeedHash,
  mulberry32,
  smoothstep,
  type FilmPhotoWallSpec,
  type FilmScreenSpec,
} from '../types';

// ============================================================================
// DETERMINISTIC 2D CRT / MAP / LEDGER / STAMP / PHOTO-WALL ENGINE
// Usable BOTH as:
//   (1) Live THREE.CanvasTexture mapped onto 3D CRT/monitor in Set A & Set C
//   (2) Full-frame flat 16:9 graphic shot (0.3, 0.4, 4.06, 7.01-7.03, 8.03, 11.06)
// Pure deterministic function of (ctx, T, localProgress, spec, seed). ZERO Math.random().
// ============================================================================

// Compact simplified real-world coastline polygons in [lon, lat] degrees ([-180..180], [-60..82])
// Projected cleanly onto Cold War archival telemetry equirectangular/Miller map frame.
const WORLD_COASTLINES_LONLAT: Array<{
  id: string;
  isRedBloc?: boolean;
  coords: Array<[number, number]>;
}> = [
  {
    id: 'north_america',
    coords: [
      [-166, 65], [-156, 71], [-141, 70], [-126, 70], [-110, 68], [-94, 62], [-82, 62], [-78, 52],
      [-64, 60], [-56, 52], [-66, 44], [-71, 41], [-76, 35], [-81, 25], [-84, 30], [-90, 29],
      [-97, 26], [-96, 19], [-88, 21], [-83, 10], [-78, 8], [-85, 11], [-93, 15], [-105, 20],
      [-110, 24], [-117, 32], [-124, 40], [-125, 49], [-136, 58], [-150, 60], [-162, 55],
    ],
  },
  {
    id: 'greenland',
    coords: [
      [-52, 60], [-42, 60], [-32, 68], [-18, 76], [-22, 82], [-42, 82], [-58, 76], [-56, 67],
    ],
  },
  {
    id: 'south_america',
    coords: [
      [-78, 9], [-72, 11], [-62, 10], [-50, 1], [-35, -6], [-38, -14], [-41, -22], [-49, -28],
      [-55, -35], [-63, -41], [-67, -55], [-74, -52], [-73, -38], [-71, -18], [-81, -5], [-79, 2],
    ],
  },
  {
    id: 'uk_ireland',
    coords: [
      [-6, 50], [1, 51], [2, 53], [-2, 58], [-6, 58], [-8, 54],
    ],
  },
  {
    id: 'western_europe',
    coords: [
      [-9, 37], [-9, 43], [-2, 43], [-4, 48], [2, 51], [8, 54], [10, 57], [14, 54], [20, 54],
      [24, 51], [22, 46], [19, 41], [16, 38], [12, 42], [9, 44], [5, 43], [3, 42], [-5, 36],
    ],
  },
  {
    id: 'scandinavia',
    coords: [
      [5, 59], [11, 59], [18, 60], [21, 65], [29, 70], [20, 70], [14, 67], [6, 62],
    ],
  },
  {
    id: 'soviet_eurasia',
    isRedBloc: true,
    coords: [
      [21, 55], [27, 60], [32, 69], [41, 67], [46, 68], [58, 70], [69, 72], [84, 74], [104, 77],
      [124, 73], [142, 72], [162, 70], [176, 66], [169, 60], [160, 56], [156, 51], [142, 54],
      [135, 44], [131, 42], [122, 53], [114, 49], [96, 50], [87, 49], [80, 44], [74, 40],
      [67, 37], [60, 36], [54, 37], [51, 41], [48, 46], [42, 42], [38, 45], [32, 46], [28, 46],
      [24, 48], [23, 52],
    ],
  },
  {
    id: 'africa',
    coords: [
      [-17, 15], [-13, 28], [-6, 36], [10, 37], [15, 32], [25, 32], [33, 31], [39, 21],
      [43, 12], [51, 11], [45, 2], [40, -10], [35, -24], [28, -33], [18, -34], [14, -22],
      [12, -6], [9, 4], [2, 6], [-8, 5], [-15, 11],
    ],
  },
  {
    id: 'middle_east_asia',
    coords: [
      [27, 41], [36, 41], [42, 41], [49, 37], [56, 26], [59, 22], [52, 16], [44, 13], [35, 29],
      [36, 36], [27, 37],
    ],
  },
  {
    id: 'south_east_asia',
    coords: [
      [62, 25], [68, 24], [73, 19], [77, 8], [81, 16], [89, 22], [95, 16], [100, 13], [104, 2],
      [109, 12], [108, 21], [118, 24], [122, 31], [121, 39], [127, 35], [129, 40], [121, 49],
      [108, 46], [92, 44], [80, 36], [71, 35], [64, 31],
    ],
  },
  {
    id: 'japan',
    coords: [
      [130, 31], [135, 34], [140, 36], [142, 40], [145, 44], [141, 45], [139, 39], [132, 34],
    ],
  },
  {
    id: 'australia',
    coords: [
      [114, -22], [122, -18], [130, -12], [136, -12], [142, -11], [149, -20], [153, -28],
      [150, -37], [141, -38], [135, -34], [125, -33], [115, -34], [113, -26],
    ],
  },
];

function projectLonLat(lon: number, lat: number, w: number, h: number): [number, number] {
  const padX = w * 0.04;
  const padTop = h * 0.14;
  const padBot = h * 0.07;
  const mapW = w - padX * 2;
  const mapH = h - padTop - padBot;
  const u = (lon + 180) / 360;
  // Slightly polar-emphasized latitude framing (-58..80) ideal for Cold War northern-hemisphere ops
  const v = (82 - clamp(lat, -58, 82)) / 140;
  return [padX + u * mapW, padTop + v * mapH];
}

function drawScanlines(ctx: CanvasRenderingContext2D, w: number, h: number, intensity: number): void {
  if (intensity <= 0.01) return;
  ctx.save();
  ctx.fillStyle = `rgba(7, 17, 9, ${clamp(intensity * 0.34, 0, 0.42)})`;
  const step = Math.max(2, Math.round(h / 240));
  for (let y = 0; y < h; y += step * 2) {
    ctx.fillRect(0, y, w, step);
  }
  ctx.restore();
}

function drawGridFrame(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  accent: string,
  title: string,
  subtitle: string,
  yearLabel: string
): void {
  const s = h / 1080;
  ctx.save();
  // Authentic Cold War latitude/longitude graticule lines with degree labels
  ctx.strokeStyle = 'rgba(34, 91, 98, 0.28)';
  ctx.lineWidth = Math.max(1, Math.round(1.1 * s));
  ctx.font = `500 ${Math.max(9, Math.round(11 * s))}px "JetBrains Mono", monospace`;
  ctx.fillStyle = 'rgba(124, 186, 192, 0.48)';

  for (let lon = -150; lon <= 150; lon += 30) {
    const [x] = projectLonLat(lon, 0, w, h);
    ctx.beginPath();
    ctx.moveTo(x, h * 0.11);
    ctx.lineTo(x, h * 0.94);
    ctx.stroke();
    const label = lon === 0 ? '0°' : lon < 0 ? `${Math.abs(lon)}°W` : `${lon}°E`;
    ctx.fillText(label, x + 4 * s, h * 0.93);
  }
  for (let lat = -40; lat <= 70; lat += 20) {
    const [, y] = projectLonLat(0, lat, w, h);
    ctx.beginPath();
    ctx.moveTo(w * 0.035, y);
    ctx.lineTo(w * 0.965, y);
    ctx.stroke();
    const label = lat === 0 ? 'EQ' : lat > 0 ? `${lat}°N` : `${Math.abs(lat)}°S`;
    ctx.fillText(label, w * 0.04, y - 4 * s);
  }

  // Polar Arctic circle dashed reference line (66.5°N)
  const [, arcticY] = projectLonLat(0, 66.5, w, h);
  ctx.save();
  ctx.setLineDash([6 * s, 6 * s]);
  ctx.strokeStyle = 'rgba(242, 167, 0, 0.25)';
  ctx.beginPath();
  ctx.moveTo(w * 0.035, arcticY);
  ctx.lineTo(w * 0.965, arcticY);
  ctx.stroke();
  ctx.restore();

  // Crisp archival outer hairline border
  const pad = Math.round(28 * s);
  ctx.strokeStyle = 'rgba(34, 91, 98, 0.65)';
  ctx.lineWidth = Math.max(1, Math.round(2 * s));
  ctx.strokeRect(pad, pad, w - pad * 2, h - pad * 2);

  // Header strip
  if (title || yearLabel) {
    ctx.fillStyle = 'rgba(7, 17, 9, 0.78)';
    ctx.fillRect(pad + 1, pad + 1, w - pad * 2 - 2, Math.round(62 * s));
    ctx.strokeStyle = 'rgba(34, 91, 98, 0.48)';
    ctx.beginPath();
    ctx.moveTo(pad, pad + Math.round(63 * s));
    ctx.lineTo(w - pad, pad + Math.round(63 * s));
    ctx.stroke();

    ctx.fillStyle = accent;
    ctx.font = `700 ${Math.max(12, Math.round(22 * s))}px "JetBrains Mono", monospace`;
    ctx.textBaseline = 'middle';
    ctx.fillText(title.toUpperCase(), pad + Math.round(22 * s), pad + Math.round(32 * s));

    if (subtitle) {
      ctx.fillStyle = 'rgba(232, 226, 210, 0.68)';
      ctx.font = `500 ${Math.max(10, Math.round(14 * s))}px "JetBrains Mono", monospace`;
      ctx.fillText(subtitle, pad + Math.round(22 * s), pad + Math.round(52 * s));
    }

    if (yearLabel) {
      ctx.textAlign = 'right';
      ctx.fillStyle = FILM_PALETTE_ANCHORS.tungstenAmber;
      ctx.font = `700 ${Math.max(12, Math.round(20 * s))}px "JetBrains Mono", monospace`;
      ctx.fillText(yearLabel, w - pad - Math.round(22 * s), pad + Math.round(32 * s));
      ctx.textAlign = 'left';
    }
  }
  ctx.restore();
}

function drawStamp(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  text: string,
  angleDeg: number,
  colorHex: string,
  reveal: number,
  scale: number
): void {
  if (reveal <= 0.01) return;
  const punchScale = 1.0 + (1.0 - smoothstep(0, 1, reveal)) * 0.42;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate((angleDeg * Math.PI) / 180);
  ctx.scale(punchScale, punchScale);
  ctx.globalAlpha = clamp(reveal * 1.15, 0, 0.96);

  const fontPx = Math.max(14, Math.round(34 * scale));
  ctx.font = `700 ${fontPx}px "JetBrains Mono", monospace`;
  const tw = ctx.measureText(text).width;
  const bw = tw + Math.round(36 * scale);
  const bh = Math.round(54 * scale);

  ctx.fillStyle = 'rgba(7, 17, 9, 0.72)';
  ctx.fillRect(-bw / 2, -bh / 2, bw, bh);
  ctx.strokeStyle = colorHex;
  ctx.lineWidth = Math.max(2, Math.round(4 * scale));
  ctx.strokeRect(-bw / 2, -bh / 2, bw, bh);
  ctx.lineWidth = Math.max(1, Math.round(1.5 * scale));
  ctx.strokeRect(-bw / 2 + 5 * scale, -bh / 2 + 5 * scale, bw - 10 * scale, bh - 10 * scale);

  ctx.fillStyle = colorHex;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 0, 2 * scale);
  ctx.restore();
}

/**
 * Pure deterministic 2D Screen renderer for maps, terminals, stamps, and CRT boot screens.
 */
export function renderDeterministicScreen(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  T: number,
  localProgress: number,
  spec: FilmScreenSpec,
  seed: number
): void {
  const s = h / 1080;
  const p = clamp(localProgress, 0, 1);
  const rng = mulberry32(frameSeedHash(Math.floor(T * 12) / 12, spec.kind, seed));

  const phosphorHex =
    spec.phosphor === 'green'
      ? '#6CE89E'
      : spec.phosphor === 'teal'
      ? '#4CC9D4'
      : FILM_PALETTE_ANCHORS.tungstenAmber;

  // Base archival navy-teal fill anchored to #071109 -> #002F35
  const bg = ctx.createRadialGradient(w * 0.5, h * 0.48, h * 0.08, w * 0.5, h * 0.5, w * 0.75);
  bg.addColorStop(0, '#002F35');
  bg.addColorStop(0.68, '#081B1D');
  bg.addColorStop(1, '#071109');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  if (spec.kind === 'world_map' || spec.kind === 'moon_map' || spec.kind === 'mars_map') {
    drawGridFrame(
      ctx,
      w,
      h,
      phosphorHex,
      spec.title ?? 'STRATEGIC TELEMETRY MAP',
      spec.subtitle ?? 'ARCHIVAL COORDINATE PROJECTION',
      spec.yearLabel ?? '1969'
    );

    if (spec.kind === 'world_map') {
      // Continental landmasses projected from simplified real lon/lat coastlines
      for (const poly of WORLD_COASTLINES_LONLAT) {
        ctx.beginPath();
        poly.coords.forEach(([lon, lat], idx) => {
          const [px, py] = projectLonLat(lon, lat, w, h);
          if (idx === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        });
        ctx.closePath();
        ctx.fillStyle = poly.isRedBloc
          ? 'rgba(186, 36, 36, 0.42)'
          : 'rgba(34, 91, 98, 0.36)';
        ctx.fill();
        ctx.strokeStyle = poly.isRedBloc
          ? FILM_PALETTE_ANCHORS.saturatedRed
          : 'rgba(128, 194, 200, 0.68)';
        ctx.lineWidth = Math.max(1.2, 2.0 * s);
        ctx.stroke();
      }

      // Subtle concentric Cold War tracking radar range rings centered on Baikonur (63.3°E, 45.9°N)
      const [bkx, bky] = projectLonLat(63.3, 45.9, w, h);
      ctx.save();
      ctx.strokeStyle = 'rgba(242, 167, 0, 0.20)';
      ctx.lineWidth = Math.max(1, 1.2 * s);
      ctx.setLineDash([5 * s, 7 * s]);
      for (const rad of [65, 130, 210]) {
        ctx.beginPath();
        ctx.arc(bkx, bky, rad * s, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    } else {
      // Moon or Mars orbital sphere projection + craters + orbital arcs
      const cx = w * 0.5;
      const cy = h * 0.54;
      const r = h * 0.31;
      const orbGrad = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.3, r * 0.1, cx, cy, r);
      if (spec.kind === 'mars_map') {
        orbGrad.addColorStop(0, '#9B4A24');
        orbGrad.addColorStop(0.6, '#5D2614');
        orbGrad.addColorStop(1, '#1A0D09');
      } else {
        orbGrad.addColorStop(0, '#8A918A');
        orbGrad.addColorStop(0.65, '#3E4541');
        orbGrad.addColorStop(1, '#101614');
      }
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = orbGrad;
      ctx.fill();
      ctx.strokeStyle = 'rgba(242, 167, 0, 0.45)';
      ctx.lineWidth = Math.max(1.5, 2.2 * s);
      ctx.stroke();

      // Deterministic orbital arc sweep
      ctx.save();
      ctx.setLineDash([8 * s, 6 * s]);
      ctx.strokeStyle = FILM_PALETTE_ANCHORS.tungstenAmber;
      ctx.lineWidth = Math.max(1.5, 2.2 * s);
      ctx.beginPath();
      ctx.ellipse(cx, cy, r * 1.48, r * 0.44, -0.22, 0, Math.PI * 2 * (0.25 + p * 0.75));
      ctx.stroke();
      ctx.restore();
    }

    // Radiation cloud overlay (Chernobyl / atmospheric drift)
    if ((spec.radiationOverlay ?? 0) > 0.01) {
      const rx = w * 0.55;
      const ry = h * 0.30;
      const radR = w * (0.06 + p * 0.14) * clamp(spec.radiationOverlay ?? 0, 0, 1);
      const radGrad = ctx.createRadialGradient(rx, ry, radR * 0.1, rx, ry, radR);
      radGrad.addColorStop(0, 'rgba(242, 167, 0, 0.48)');
      radGrad.addColorStop(0.55, 'rgba(217, 43, 43, 0.28)');
      radGrad.addColorStop(1, 'rgba(217, 43, 43, 0.0)');
      ctx.fillStyle = radGrad;
      ctx.beginPath();
      ctx.arc(rx, ry, radR, 0, Math.PI * 2);
      ctx.fill();
    }

    // Animated snapping thread connections
    for (const thread of spec.threads ?? []) {
      const [x0, y0] = [thread.from[0] * w, thread.from[1] * h];
      const [x1, y1] = [thread.to[0] * w, thread.to[1] * h];
      const snapped = typeof thread.snapAt === 'number' && p >= thread.snapAt;
      const lineColor =
        thread.color === 'red'
          ? FILM_PALETTE_ANCHORS.saturatedRed
          : thread.color === 'teal'
          ? '#4CC9D4'
          : FILM_PALETTE_ANCHORS.tungstenAmber;

      ctx.save();
      ctx.strokeStyle = lineColor;
      ctx.lineWidth = Math.max(1.5, 2.8 * s);
      if (!snapped) {
        const drawFrac = smoothstep(0.05, 0.48, p);
        const mx = x0 + (x1 - x0) * drawFrac;
        const my = y0 + (y1 - y0) * drawFrac;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.quadraticCurveTo((x0 + mx) * 0.5, Math.min(y0, my) - 48 * s * drawFrac, mx, my);
        ctx.stroke();
      } else {
        // Snapped thread recoiling into two severed arcs
        const recoil = smoothstep(thread.snapAt!, Math.min(1, thread.snapAt! + 0.16), p);
        ctx.setLineDash([6 * s, 6 * s]);
        ctx.globalAlpha = 1 - recoil * 0.55;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x0 + (x1 - x0) * (0.42 - recoil * 0.14), y0 + (y1 - y0) * (0.42 - recoil * 0.14));
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x1 - (x1 - x0) * (0.42 - recoil * 0.14), y1 - (y1 - y0) * (0.42 - recoil * 0.14));
        ctx.stroke();
      }
      ctx.restore();
    }

    // Pulsing coordinate pins (deterministic phase of T)
    for (const pin of spec.pins ?? []) {
      const px = pin.x * w;
      const py = pin.y * h;
      const col =
        pin.color === 'red'
          ? FILM_PALETTE_ANCHORS.saturatedRed
          : pin.color === 'teal'
          ? '#4CC9D4'
          : FILM_PALETTE_ANCHORS.tungstenAmber;

      if (pin.pulse !== false) {
        const ringPhase = (T * 0.85 + pin.x * 3.1) % 1;
        ctx.save();
        ctx.strokeStyle = col;
        ctx.globalAlpha = (1 - ringPhase) * 0.72;
        ctx.lineWidth = Math.max(1.5, 2.2 * s);
        ctx.beginPath();
        ctx.arc(px, py, (10 + ringPhase * 34) * s, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(px, py, Math.max(4, 7 * s), 0, Math.PI * 2);
      ctx.fill();

      // Crosshair reticle
      ctx.strokeStyle = 'rgba(236, 231, 220, 0.8)';
      ctx.lineWidth = Math.max(1, 1.5 * s);
      ctx.beginPath();
      ctx.moveTo(px - 14 * s, py);
      ctx.lineTo(px + 14 * s, py);
      ctx.moveTo(px, py - 14 * s);
      ctx.lineTo(px, py + 14 * s);
      ctx.stroke();

      ctx.fillStyle = '#F2EDE2';
      ctx.font = `700 ${Math.max(11, Math.round(16 * s))}px "JetBrains Mono", monospace`;
      ctx.fillText(pin.label.toUpperCase(), px + 18 * s, py + 5 * s);
    }
  } else if (spec.kind === 'stamp_quad') {
    // 4-panel failure dossier grid (Shot 0.4 — 4 X stamps over historical milestones)
    drawGridFrame(
      ctx,
      w,
      h,
      FILM_PALETTE_ANCHORS.tungstenAmber,
      spec.title ?? 'ARCHIVE DOSSIER · FOUR TURNING POINTS',
      spec.subtitle ?? 'RECORDED OUTCOME VERIFICATION',
      spec.yearLabel ?? '1969–1991'
    );
    const pad = Math.round(54 * s);
    const topY = Math.round(118 * s);
    const gap = Math.round(24 * s);
    const cellW = (w - pad * 2 - gap) / 2;
    const cellH = (h - topY - pad - gap) / 2;
    const labels = spec.lines ?? [
      '01 · N1 LUNAR LAUNCH · BAIKONUR 1969',
      '02 · OGAS CYBERNETIC GRID · MOSCOW 1979',
      '03 · RBMK UNIT 4 · PRIPYAT 1986',
      '04 · UNION TREATY · BELOVEZHA 1991',
    ];
    for (let i = 0; i < 4; i++) {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const x = pad + col * (cellW + gap);
      const y = topY + row * (cellH + gap);

      ctx.fillStyle = 'rgba(7, 17, 9, 0.72)';
      ctx.fillRect(x, y, cellW, cellH);
      ctx.strokeStyle = 'rgba(34, 91, 98, 0.7)';
      ctx.lineWidth = Math.max(1, 2 * s);
      ctx.strokeRect(x, y, cellW, cellH);

      // Subtle architectural schematic wireframe inside each dossier cell
      ctx.strokeStyle = 'rgba(242, 167, 0, 0.24)';
      ctx.lineWidth = Math.max(1, 1.5 * s);
      ctx.strokeRect(x + 24 * s, y + 66 * s, cellW - 48 * s, cellH - 96 * s);

      ctx.fillStyle = '#E8E2D4';
      ctx.font = `700 ${Math.max(11, Math.round(17 * s))}px "JetBrains Mono", monospace`;
      ctx.fillText(labels[i] ?? `CASE 0${i + 1}`, x + 22 * s, y + 36 * s);

      // Sequential crimson X strike + stamp
      const hitAt = 0.14 + i * 0.20;
      const rev = smoothstep(hitAt, hitAt + 0.10, p);
      if (rev > 0.01) {
        ctx.save();
        ctx.strokeStyle = FILM_PALETTE_ANCHORS.saturatedRed;
        ctx.lineWidth = Math.max(3, 7 * s);
        ctx.globalAlpha = 0.88 * rev;
        const m = 42 * s;
        ctx.beginPath();
        ctx.moveTo(x + m, y + 74 * s);
        ctx.lineTo(x + cellW - m, y + cellH - 36 * s);
        ctx.moveTo(x + cellW - m, y + 74 * s);
        ctx.lineTo(x + m, y + cellH - 36 * s);
        ctx.stroke();
        ctx.restore();
      }
    }
  } else if (spec.kind === 'terminal_ledger' || spec.kind === 'crt_boot' || spec.kind === 'radar_telemetry') {
    drawGridFrame(
      ctx,
      w,
      h,
      phosphorHex,
      spec.title ?? 'OGAS CENTRAL TERMINAL · NODE 01',
      spec.subtitle ?? 'DETERMINISTIC MANIFEST STREAM',
      spec.yearLabel ?? '03:00 MSK'
    );

    const lines = spec.lines ?? [
      'SYS> BOOTING ARCHIVE LEDGER... OK',
      'LOC> BAIKONUR SITE 110 · PAD ALPHA',
      'CHK> TELEMETRY LINK: LOCKED 24.00 FPS',
      'STS> RECORD SEALED · ACCESS LEVEL IV',
    ];
    const padX = Math.round(62 * s);
    const startY = Math.round(145 * s);
    const lineH = Math.round(40 * s);
    const totalChars = lines.reduce((acc, l) => acc + l.length, 0);
    const visibleChars = Math.floor(totalChars * smoothstep(0.02, 0.86, p));

    ctx.font = `600 ${Math.max(12, Math.round(22 * s))}px "JetBrains Mono", monospace`;
    ctx.textBaseline = 'top';
    let remaining = visibleChars;

    for (let i = 0; i < lines.length; i++) {
      const full = lines[i];
      if (remaining <= 0) break;
      const slice = full.slice(0, remaining);
      remaining -= full.length;
      const isAlert = full.includes('FAIL') || full.includes('CANCEL') || full.includes('ALERT');
      ctx.fillStyle = isAlert ? FILM_PALETTE_ANCHORS.saturatedRed : phosphorHex;
      ctx.fillText(slice, padX, startY + i * lineH);
      if (remaining <= 0 && Math.floor(T * 4) % 2 === 0) {
        const cursorX = padX + ctx.measureText(slice).width + 6 * s;
        ctx.fillRect(cursorX, startY + i * lineH + 2 * s, 12 * s, 22 * s);
      }
    }

    // Deterministic telemetry bar waveform at bottom of terminal
    const barCount = 28;
    const barW = (w - padX * 2) / barCount;
    const baseY = h - Math.round(92 * s);
    for (let b = 0; b < barCount; b++) {
      const amp = 0.25 + 0.75 * Math.abs(Math.sin(T * 2.4 + b * 0.45 + rng() * 0.05));
      const bh = amp * Math.round(48 * s);
      ctx.fillStyle = b > 21 ? FILM_PALETTE_ANCHORS.saturatedRed : 'rgba(242, 167, 0, 0.62)';
      ctx.fillRect(padX + b * barW + 2 * s, baseY - bh, barW - 5 * s, bh);
    }
  } else {
    // Calendar page flip
    drawGridFrame(
      ctx,
      w,
      h,
      FILM_PALETTE_ANCHORS.tungstenAmber,
      spec.title ?? 'CHRONOLOGY RECORD',
      spec.subtitle ?? 'STATE ARCHIVE CALENDAR',
      spec.yearLabel ?? '1991'
    );
    const cardW = Math.round(460 * s);
    const cardH = Math.round(520 * s);
    const cx = (w - cardW) / 2;
    const cy = (h - cardH) / 2 + Math.round(28 * s);
    ctx.fillStyle = '#E8E0CE';
    ctx.fillRect(cx, cy, cardW, cardH);
    ctx.fillStyle = FILM_PALETTE_ANCHORS.saturatedRed;
    ctx.fillRect(cx, cy, cardW, Math.round(96 * s));
    ctx.fillStyle = '#FFF5F5';
    ctx.textAlign = 'center';
    ctx.font = `700 ${Math.round(34 * s)}px "JetBrains Mono", monospace`;
    ctx.fillText('DECEMBER', w / 2, cy + Math.round(60 * s));
    ctx.fillStyle = '#071109';
    ctx.font = `700 ${Math.round(168 * s)}px "Playfair Display", Georgia, serif`;
    const dayNum = Math.min(31, 20 + Math.floor(p * 11));
    ctx.fillText(String(dayNum), w / 2, cy + Math.round(310 * s));
    ctx.fillStyle = '#383E30';
    ctx.font = `700 ${Math.round(38 * s)}px "JetBrains Mono", monospace`;
    ctx.fillText(spec.yearLabel ?? '1991', w / 2, cy + Math.round(430 * s));
    ctx.textAlign = 'left';
  }

  // Render any sequential documentary stamp overlays (FAILED / CANCELLED / ARCHIVED 1991)
  for (const st of spec.stamps ?? []) {
    const rev = smoothstep(st.atProgress, st.atProgress + 0.08, p);
    const col = st.color === 'amber' ? FILM_PALETTE_ANCHORS.tungstenAmber : FILM_PALETTE_ANCHORS.saturatedRed;
    drawStamp(ctx, st.x * w, st.y * h, st.text, st.angleDeg ?? -11, col, rev, s);
  }

  drawScanlines(ctx, w, h, spec.scanlines ?? 0.55);
}

/**
 * Spike 3 Photo Wall renderer (`11.08`): accelerating blackout cuts (`0.45s -> 0.25s`)
 * across up to 28 archival documentary key stills.
 */
export function renderPhotoWallCanvas(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  localT: number,
  durationSec: number,
  spec: FilmPhotoWallSpec,
  seed: number
): void {
  const s = h / 1080;
  ctx.fillStyle = '#071109';
  ctx.fillRect(0, 0, w, h);

  // Compute accelerating cut index deterministically by integrating decreasing interval
  let acc = 0;
  let cutIdx = 0;
  let curInterval = spec.startIntervalSec;
  while (acc + curInterval < localT && cutIdx < 64) {
    acc += curInterval;
    cutIdx++;
    const prog = clamp(acc / Math.max(0.5, durationSec), 0, 1);
    curInterval = spec.startIntervalSec + (spec.endIntervalSec - spec.startIntervalSec) * prog;
  }
  const withinCut = clamp((localT - acc) / Math.max(0.05, curInterval), 0, 1);
  if (withinCut > 1 - spec.blackoutFraction) {
    // Crisp blackout gap between accelerating photo cuts
    return;
  }

  const rng = mulberry32(frameSeedHash(cutIdx, 'photo_wall', seed));
  const title = spec.titles[cutIdx % Math.max(1, spec.titles.length)] ?? `ARCHIVE PLATE ${cutIdx + 1}`;

  // Archival contact-frame border
  const padX = Math.round(140 * s);
  const padY = Math.round(92 * s);
  const pw = w - padX * 2;
  const ph = h - padY * 2;

  ctx.fillStyle = '#101815';
  ctx.fillRect(padX, padY, pw, ph);
  ctx.strokeStyle = '#383E30';
  ctx.lineWidth = Math.max(2, 4 * s);
  ctx.strokeRect(padX, padY, pw, ph);

  // Deterministic silhouetted horizon plate inside frame
  const grad = ctx.createLinearGradient(0, padY, 0, padY + ph);
  grad.addColorStop(0, cutIdx % 2 === 0 ? '#002F35' : '#1E251D');
  grad.addColorStop(0.65, cutIdx % 3 === 0 ? '#784319' : '#225B62');
  grad.addColorStop(1, '#071109');
  ctx.fillStyle = grad;
  ctx.fillRect(padX + 12 * s, padY + 12 * s, pw - 24 * s, ph - 82 * s);

  // Architectural silhouette blocks (zero bare boxes — stepped skyline)
  ctx.fillStyle = '#071109';
  const count = 14;
  for (let i = 0; i < count; i++) {
    const bx = padX + 12 * s + (i / count) * (pw - 24 * s);
    const bw = (pw - 24 * s) / count + 2;
    const bh = (80 + rng() * 240) * s;
    ctx.fillRect(bx, padY + ph - 70 * s - bh, bw, bh);
  }

  ctx.fillStyle = '#E8E0CE';
  ctx.font = `700 ${Math.max(12, Math.round(22 * s))}px "JetBrains Mono", monospace`;
  ctx.fillText(
    `PLATE ${String(cutIdx + 1).padStart(2, '0')} · ${title.toUpperCase()}`,
    padX + 24 * s,
    padY + ph - 26 * s
  );
}
