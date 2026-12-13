import type {
  BeatSpec,
  EnvironmentKey,
  LightingPalette,
} from '../types/engine';
import {
  celEllipse,
  celPolygon,
  celRect,
  inkPolyline,
  type InkDrawContext,
  type Vec2,
} from '../ink_engine/primitives';
import {
  drawCrossHatch,
  drawGrassTufts,
  drawMasonryCracks,
  drawParallelHatch,
  drawWoodgrain,
} from '../ink_engine/hatching';
import { drawVolumetricLightCone } from '../ink_engine/lighting';
import { mulberry32 } from '../ink_engine/prng';

/**
 * Plane 0: Sky, Graphic-Novel Banded Clouds, Crescent Moon / Low Sun.
 */
export function drawSkyPlane(
  dc: InkDrawContext,
  width: number,
  height: number,
  env: EnvironmentKey,
  palette: LightingPalette,
  timeSec: number
): void {
  const { ctx, passMode, style } = dc;

  if (passMode === 'ink_only') {
    ctx.fillStyle = '#F5F0E4';
    ctx.fillRect(-160, -160, width + 320, height + 320);
  } else if (passMode === 'hatching') {
    ctx.fillStyle = '#EAE3D2';
    ctx.fillRect(-160, -160, width + 320, height + 320);
  } else {
    const grad = ctx.createLinearGradient(0, -80, 0, height * 0.72);
    grad.addColorStop(0, palette.skyTop);
    grad.addColorStop(0.54, palette.skyMid);
    grad.addColorStop(1, palette.skyHorizon);
    ctx.fillStyle = grad;
    ctx.fillRect(-200, -200, width + 400, height + 400);
  }

  // Dramatic celestial disc (low dusk sun or cold moon)
  const orbX = env === 'rooftop_chase' ? width * 0.72 : width * 0.28;
  const orbY = height * 0.24;
  const orbR = Math.min(width, height) * 0.11;
  celEllipse(dc, orbX, orbY, orbR, orbR, {
    fill: palette.rimColor,
    lineWidth: style.ink.outlineDetail * 1.4,
    seedOffset: 201,
  });

  // Graphic-novel flat-cel drifting cloud ribbons
  const drift = (timeSec * 8) % (width + 260);
  for (let i = 0; i < 4; i++) {
    const cx = ((i * width * 0.34 + drift * (0.4 + i * 0.15)) % (width + 260)) - 130;
    const cy = height * (0.14 + i * 0.085);
    const cw = width * (0.28 + (i % 2) * 0.12);
    const ch = height * 0.036;
    const pts: Vec2[] = [
      { x: cx - cw * 0.5, y: cy + ch },
      { x: cx - cw * 0.35, y: cy - ch * 0.4 },
      { x: cx - cw * 0.05, y: cy - ch * 1.1 },
      { x: cx + cw * 0.28, y: cy - ch * 0.5 },
      { x: cx + cw * 0.5, y: cy + ch },
    ];
    celPolygon(dc, pts, {
      fill: palette.skyMid,
      shadowFill: palette.skyTop,
      rimColor: palette.rimColor,
      lineWidth: style.ink.outlineDetail,
      seedOffset: 220 + i * 7,
      onShadowClip: () => {
        drawParallelHatch(dc, cx - cw * 0.5, cy - ch, cw, ch * 2, {
          angleDeg: -14,
          spacing: 9,
          seedOffset: 240 + i,
          alpha: 0.32,
        });
      },
    });
  }
}

/**
 * Plane 1: Far Horizon Skyline — Haussmann / Brussels Mansard Roofs,
 * Chimney Pots, and Gothic Cathedral Spires.
 */
export function drawFarPlane(
  dc: InkDrawContext,
  width: number,
  height: number,
  env: EnvironmentKey,
  palette: LightingPalette
): void {
  const { style } = dc;
  const horizonY = env === 'rooftop_chase' ? height * 0.62 : height * 0.56;
  const rand = mulberry32((style.seed ^ (env.length * 9137)) >>> 0);

  // Cathedral spire silhouette in distance
  const spireX = env === 'canal_bridge' ? width * 0.68 : width * 0.36;
  celPolygon(
    dc,
    [
      { x: spireX - 28, y: horizonY },
      { x: spireX - 22, y: horizonY - height * 0.22 },
      { x: spireX - 7, y: horizonY - height * 0.27 },
      { x: spireX, y: horizonY - height * 0.39 },
      { x: spireX + 7, y: horizonY - height * 0.27 },
      { x: spireX + 22, y: horizonY - height * 0.22 },
      { x: spireX + 28, y: horizonY },
    ],
    {
      fill: palette.farSilhouette,
      rimColor: palette.rimColor,
      rimWidth: 1.6,
      lineWidth: style.ink.outlineDetail * 1.1,
      seedOffset: 301,
    }
  );

  // Row of European mansard apartment blocks + chimney stacks
  const blockCount = 11;
  const spanW = width + 320;
  const startX = -160;
  for (let i = 0; i < blockCount; i++) {
    const bx = startX + (i / blockCount) * spanW;
    const bw = spanW / blockCount + 10;
    const bh = height * (0.14 + rand() * 0.14);
    const roofH = height * (0.038 + rand() * 0.025);
    const topY = horizonY - bh;

    celPolygon(
      dc,
      [
        { x: bx, y: horizonY + 30 },
        { x: bx, y: topY },
        { x: bx + bw * 0.1, y: topY - roofH },
        { x: bx + bw * 0.9, y: topY - roofH },
        { x: bx + bw, y: topY },
        { x: bx + bw, y: horizonY + 30 },
      ],
      {
        fill: palette.farSilhouette,
        shadowFill: palette.midShadow,
        rimColor: palette.rimColor,
        rimWidth: 1.5,
        lineWidth: style.ink.outlineDetail * 1.15,
        seedOffset: 320 + i * 5,
      }
    );

    // Chimney pot silhouette
    if (rand() > 0.35) {
      const chX = bx + bw * (0.25 + rand() * 0.45);
      celRect(dc, chX, topY - roofH - 18, 12, 20, {
        fill: palette.farSilhouette,
        lineWidth: style.ink.outlineDetail,
        seedOffset: 360 + i,
      });
    }

    // Scattered warm glowing apartment windows
    const winCols = 3;
    const winRows = 3;
    for (let r = 0; r < winRows; r++) {
      for (let c = 0; c < winCols; c++) {
        if (rand() < 0.32) {
          const wx = bx + bw * 0.18 + c * (bw * 0.26);
          const wy = topY + 14 + r * 24;
          celRect(dc, wx, wy, 9, 13, {
            fill: palette.windowGlow,
            lineWidth: 0.9,
            seedOffset: 400 + i * 17 + r * 3 + c,
          });
        }
      }
    }
  }
}

/**
 * Plane 2: Midground Architectural Set — Full Scene-Specific European Noir Stage.
 */
export function drawMidgroundPlane(
  dc: InkDrawContext,
  width: number,
  height: number,
  env: EnvironmentKey,
  palette: LightingPalette,
  timeSec: number
): void {
  const { ctx, style, passMode } = dc;
  const groundY = height * 0.72;

  if (env === 'canal_bridge') {
    // Canal dark water plane
    celRect(dc, -180, height * 0.56, width + 360, height * 0.24, {
      fill: palette.waterBase,
      shadowFill: palette.midShadow,
      noOutline: true,
    });

    // Animated ink water reflections
    for (let i = 0; i < 14; i++) {
      const ry = height * 0.58 + i * 11;
      const rx = width * 0.15 + ((i * 73) % (width * 0.72));
      const rw = 36 + (i % 4) * 24;
      const shimmer = Math.sin(timeSec * 3.1 + i * 1.4) * 6;
      inkPolyline(
        dc,
        [
          { x: rx + shimmer, y: ry },
          { x: rx + rw + shimmer, y: ry },
        ],
        {
          lineWidth: 1.8,
          color: i % 3 === 0 ? palette.lampGlow : style.ink.color,
          seedOffset: 500 + i,
        }
      );
    }

    // Arched stone European canal bridge spanning midground
    const bridgeTop = height * 0.52;
    const bridgeBot = height * 0.67;
    celPolygon(
      dc,
      [
        { x: -160, y: bridgeTop },
        { x: width + 160, y: bridgeTop },
        { x: width + 160, y: bridgeBot },
        { x: width * 0.76, y: bridgeBot },
        { x: width * 0.68, y: bridgeTop + 34 },
        { x: width * 0.54, y: bridgeTop + 34 },
        { x: width * 0.46, y: bridgeBot },
        { x: width * 0.34, y: bridgeBot },
        { x: width * 0.26, y: bridgeTop + 34 },
        { x: width * 0.12, y: bridgeTop + 34 },
        { x: width * 0.04, y: bridgeBot },
        { x: -160, y: bridgeBot },
      ],
      {
        fill: palette.midArchitecture,
        shadowFill: palette.midShadow,
        rimColor: palette.rimColor,
        lineWidth: style.ink.outlinePrimary,
        seedOffset: 530,
        onShadowClip: () => {
          drawCrossHatch(dc, -160, bridgeTop, width + 320, bridgeBot - bridgeTop, {
            spacing: 10,
            seedOffset: 532,
            alpha: 0.45,
          });
        },
      }
    );

    // Cobblestone quay foreground walk where characters stand
    celRect(dc, -180, groundY, width + 360, height - groundY + 180, {
      fill: palette.groundBase,
      shadowFill: palette.midShadow,
      rimColor: palette.rimColor,
      lineWidth: style.ink.outlinePrimary,
      seedOffset: 540,
      onFillClip: () => {
        drawParallelHatch(dc, -120, groundY + 18, width + 240, height - groundY, {
          angleDeg: -6,
          spacing: 13,
          seedOffset: 542,
          alpha: 0.36,
        });
      },
    });

    // Stone parapet wall & wrought iron lamp post
    celRect(dc, -180, groundY - 26, width + 360, 28, {
      fill: palette.midArchitecture,
      shadowFill: palette.midShadow,
      rimColor: palette.rimColor,
      lineWidth: style.ink.outlinePrimary,
      seedOffset: 548,
    });
    drawMasonryCracks(dc, width * 0.24, groundY - 20, 5, 8, 551);
    drawMasonryCracks(dc, width * 0.74, groundY - 18, 4, 9, 554);
    drawGrassTufts(dc, width * 0.18, groundY + 2, 7, 16, 560);
    drawGrassTufts(dc, width * 0.84, groundY + 4, 6, 14, 562);

    // Classic European cast-iron streetlamp
    const lampX = width * 0.78;
    const lampTop = height * 0.29;
    inkPolyline(
      dc,
      [
        { x: lampX, y: groundY - 22 },
        { x: lampX, y: lampTop },
      ],
      { lineWidth: 5.5, seedOffset: 570 }
    );
    celPolygon(
      dc,
      [
        { x: lampX - 15, y: lampTop + 16 },
        { x: lampX - 19, y: lampTop - 10 },
        { x: lampX, y: lampTop - 22 },
        { x: lampX + 19, y: lampTop - 10 },
        { x: lampX + 15, y: lampTop + 16 },
      ],
      {
        fill: palette.lampGlow,
        shadowFill: palette.windowGlow,
        lineWidth: style.ink.outlineCharacter,
        seedOffset: 574,
      }
    );
    if (passMode === 'final') {
      drawVolumetricLightCone(ctx, lampX, lampTop + 16, lampX - 30, groundY + 120, 150, palette.lampGlow, 0.38);
    }
  } else if (env === 'rain_alley') {
    // Narrow perspective European facades left & right
    celPolygon(
      dc,
      [
        { x: -180, y: -120 },
        { x: width * 0.32, y: height * 0.16 },
        { x: width * 0.32, y: groundY + 10 },
        { x: -180, y: height + 120 },
      ],
      {
        fill: palette.midArchitecture,
        shadowFill: palette.midShadow,
        rimColor: palette.rimColor,
        lineWidth: style.ink.outlinePrimary,
        seedOffset: 601,
        onFillClip: () => {
          drawParallelHatch(dc, -120, 0, width * 0.45, height, {
            angleDeg: -26,
            spacing: 11,
            seedOffset: 605,
            alpha: 0.34,
          });
        },
      }
    );
    // Shuttered café window & striped awning on left facade
    celPolygon(
      dc,
      [
        { x: width * 0.04, y: height * 0.42 },
        { x: width * 0.25, y: height * 0.45 },
        { x: width * 0.25, y: height * 0.66 },
        { x: width * 0.04, y: height * 0.69 },
      ],
      {
        fill: palette.windowGlow,
        shadowFill: '#C77A28',
        lineWidth: style.ink.outlineCharacter,
        seedOffset: 610,
      }
    );
    // Wooden shutter beside window with procedural woodgrain
    celRect(dc, -10, height * 0.42, width * 0.055, height * 0.27, {
      fill: '#3B2C24',
      shadowFill: '#1E1510',
      lineWidth: style.ink.outlineCharacter,
      seedOffset: 612,
      onFillClip: () => {
        drawWoodgrain(dc, -10, height * 0.42, width * 0.055, height * 0.27, true, 613);
      },
    });
    // Striped bistro awning
    celPolygon(
      dc,
      [
        { x: -10, y: height * 0.37 },
        { x: width * 0.28, y: height * 0.41 },
        { x: width * 0.34, y: height * 0.47 },
        { x: 6, y: height * 0.44 },
      ],
      {
        fill: '#8E2A22',
        shadowFill: '#4C1410',
        rimColor: palette.rimColor,
        lineWidth: style.ink.outlinePrimary,
        seedOffset: 615,
      }
    );

    // Right-hand stone wall in deep shadow
    celPolygon(
      dc,
      [
        { x: width * 0.71, y: height * 0.14 },
        { x: width + 180, y: -120 },
        { x: width + 180, y: height + 120 },
        { x: width * 0.71, y: groundY + 12 },
      ],
      {
        fill: palette.midShadow,
        shadowFill: '#0B0D12',
        rimColor: palette.rimColor,
        lineWidth: style.ink.outlinePrimary,
        seedOffset: 620,
        onShadowClip: () => {
          drawCrossHatch(dc, width * 0.7, 0, width * 0.4, height, {
            spacing: 10,
            seedOffset: 622,
            alpha: 0.48,
          });
        },
      }
    );
    drawMasonryCracks(dc, width * 0.78, height * 0.34, 6, 12, 625);

    // Overhead sagging telegraph wires
    inkPolyline(
      dc,
      [
        { x: width * 0.18, y: height * 0.22 },
        { x: width * 0.5, y: height * 0.28 },
        { x: width * 0.82, y: height * 0.21 },
      ],
      { lineWidth: 1.7, seedOffset: 630 }
    );

    // Wet cobblestone alley floor + reflective puddle
    celRect(dc, -180, groundY, width + 360, height - groundY + 180, {
      fill: palette.groundBase,
      shadowFill: palette.midShadow,
      lineWidth: style.ink.outlinePrimary,
      seedOffset: 635,
    });
    celEllipse(dc, width * 0.46, groundY + 62, width * 0.24, 24, {
      fill: palette.windowGlow,
      shadowFill: palette.waterBase,
      lineWidth: 1.4,
      seedOffset: 638,
    });
    drawGrassTufts(dc, width * 0.72, groundY + 6, 7, 15, 640);

    // Wall-mounted sodium lantern
    if (passMode === 'final') {
      drawVolumetricLightCone(ctx, width * 0.29, height * 0.34, width * 0.46, groundY + 95, 165, palette.lampGlow, 0.45);
    }
  } else if (env === 'metro_overpass') {
    // Elevated riveted steel viaduct bridge + animated passing vintage tram
    const deckY = height * 0.39;
    const deckH = height * 0.085;

    // Animated vintage European tram moving across the viaduct!
    const tramX = ((timeSec * 145) % (width + 520)) - 260;
    const tramY = deckY - 68;
    const tramW = 240;
    const tramH = 68;
    celRect(dc, tramX, tramY, tramW, tramH, {
      fill: '#9C3B2A',
      shadowFill: '#541D14',
      rimColor: palette.rimColor,
      lineWidth: style.ink.outlineCharacter,
      seedOffset: 701,
    });
    // Illuminated tram passenger windows
    for (let w = 0; w < 5; w++) {
      celRect(dc, tramX + 14 + w * 44, tramY + 12, 34, 26, {
        fill: palette.windowGlow,
        lineWidth: 1.5,
        seedOffset: 710 + w,
      });
    }
    // Overhead sparking pantograph
    inkPolyline(
      dc,
      [
        { x: tramX + tramW * 0.5, y: tramY },
        { x: tramX + tramW * 0.44, y: tramY - 22 },
        { x: tramX + tramW * 0.56, y: tramY - 38 },
      ],
      { lineWidth: 2.2, seedOffset: 718 }
    );
    if (passMode === 'final' && Math.sin(timeSec * 29) > 0.65) {
      drawVolumetricLightCone(
        ctx,
        tramX + tramW * 0.56,
        tramY - 38,
        tramX + tramW * 0.56,
        tramY + 20,
        42,
        '#D6F0FF',
        0.75
      );
    }

    // Steel viaduct girder beam
    celRect(dc, -180, deckY, width + 360, deckH, {
      fill: palette.midArchitecture,
      shadowFill: palette.midShadow,
      rimColor: palette.rimColor,
      lineWidth: style.ink.outlinePrimary,
      seedOffset: 725,
      onFillClip: () => {
        // Diagonal riveted truss braces
        for (let tx = -140; tx < width + 180; tx += 54) {
          inkPolyline(
            dc,
            [
              { x: tx, y: deckY },
              { x: tx + 54, y: deckY + deckH },
            ],
            { lineWidth: 2.2, seedOffset: 730 + tx }
          );
          inkPolyline(
            dc,
            [
              { x: tx + 54, y: deckY },
              { x: tx, y: deckY + deckH },
            ],
            { lineWidth: 2.2, seedOffset: 740 + tx }
          );
        }
      },
    });

    // Heavy stone & brick support pillars
    for (const px of [width * 0.14, width * 0.84]) {
      celRect(dc, px - 28, deckY + deckH, 56, groundY - (deckY + deckH) + 8, {
        fill: palette.midArchitecture,
        shadowFill: palette.midShadow,
        rimColor: palette.rimColor,
        lineWidth: style.ink.outlinePrimary,
        seedOffset: 750 + Math.round(px),
        onShadowClip: () => {
          drawCrossHatch(dc, px - 28, deckY + deckH, 56, groundY - deckY, {
            spacing: 9,
            seedOffset: 755,
            alpha: 0.46,
          });
        },
      });
    }

    // Street beneath viaduct
    celRect(dc, -180, groundY, width + 360, height - groundY + 180, {
      fill: palette.groundBase,
      shadowFill: palette.midShadow,
      lineWidth: style.ink.outlinePrimary,
      seedOffset: 760,
    });
    if (passMode === 'final') {
      drawVolumetricLightCone(ctx, tramX + tramW, tramY + 34, tramX + tramW + 170, groundY + 60, 110, palette.lampGlow, 0.35);
    }
  } else if (env === 'rooftop_chase') {
    // High-angle zinc mansard roof ridge in midground
    const roofPeak = height * 0.65;
    celPolygon(
      dc,
      [
        { x: -180, y: roofPeak + 48 },
        { x: width * 0.25, y: roofPeak },
        { x: width * 0.78, y: roofPeak + 14 },
        { x: width + 180, y: roofPeak + 64 },
        { x: width + 180, y: height + 180 },
        { x: -180, y: height + 180 },
      ],
      {
        fill: palette.midArchitecture,
        shadowFill: palette.midShadow,
        rimColor: palette.rimColor,
        lineWidth: style.ink.outlinePrimary,
        seedOffset: 801,
        onFillClip: () => {
          // Standing zinc roof seam lines
          for (let sx = -120; sx < width + 140; sx += 44) {
            inkPolyline(
              dc,
              [
                { x: sx, y: roofPeak },
                { x: sx - 28, y: height + 120 },
              ],
              { lineWidth: 1.8, seedOffset: 810 + sx }
            );
          }
        },
      }
    );

    // Terracotta chimney pot cluster on left
    celRect(dc, width * 0.08, roofPeak - 78, 56, 98, {
      fill: '#5E4239',
      shadowFill: '#2E1E1A',
      rimColor: palette.rimColor,
      lineWidth: style.ink.outlinePrimary,
      seedOffset: 825,
    });
    for (let c = 0; c < 3; c++) {
      celRect(dc, width * 0.085 + c * 17, roofPeak - 104, 12, 28, {
        fill: '#8E4B38',
        shadowFill: '#472219',
        lineWidth: style.ink.outlineDetail * 1.2,
        seedOffset: 830 + c,
      });
    }
  } else {
    // cafe_noir — intimate rain-streaked corner bistro facade & interior warm spill
    celRect(dc, -180, -120, width + 360, height + 240, {
      fill: palette.midArchitecture,
      shadowFill: palette.midShadow,
      noOutline: true,
    });

    // Timber bistro wall paneling with procedural woodgrain
    celRect(dc, -160, height * 0.14, width + 320, height * 0.72, {
      fill: '#2E231D',
      shadowFill: '#18110E',
      lineWidth: style.ink.outlinePrimary,
      seedOffset: 901,
      onFillClip: () => {
        drawWoodgrain(dc, -160, height * 0.14, width + 320, height * 0.72, true, 902);
      },
    });

    // Large backlit rain-streaked bistro window behind character
    const wx = width * 0.14;
    const wy = height * 0.18;
    const ww = width * 0.72;
    const wh = height * 0.54;
    celRect(dc, wx, wy, ww, wh, {
      fill: palette.windowGlow,
      shadowFill: '#B6722C',
      rimColor: '#FFF4D4',
      lineWidth: style.ink.outlinePrimary * 1.2,
      seedOffset: 910,
      onFillClip: () => {
        // Window muntin crossbars
        inkPolyline(
          dc,
          [
            { x: wx + ww * 0.5, y: wy },
            { x: wx + ww * 0.5, y: wy + wh },
          ],
          { lineWidth: 5.5, seedOffset: 912 }
        );
        inkPolyline(
          dc,
          [
            { x: wx, y: wy + wh * 0.55 },
            { x: wx + ww, y: wy + wh * 0.55 },
          ],
          { lineWidth: 5.5, seedOffset: 913 }
        );
        // Glass diagonal glare slashes
        if (passMode === 'final') {
          ctx.save();
          ctx.fillStyle = 'rgba(255, 250, 232, 0.24)';
          ctx.beginPath();
          ctx.moveTo(wx + ww * 0.12, wy + wh);
          ctx.lineTo(wx + ww * 0.34, wy);
          ctx.lineTo(wx + ww * 0.44, wy);
          ctx.lineTo(wx + ww * 0.22, wy + wh);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }
      },
    });
    if (passMode === 'final') {
      drawVolumetricLightCone(ctx, width * 0.5, wy + wh * 0.35, width * 0.5, height, width * 0.55, palette.windowGlow, 0.34);
    }
  }
}

/**
 * Plane 3: Foreground Silhouette Framing (wrought-iron railings, stone pillar edge, awning corner)
 * rendered at z = 1.42 for rich 2.5D foreground parallax & shallow-DOF foreground bokeh!
 */
export function drawForegroundPlane(
  dc: InkDrawContext,
  width: number,
  height: number,
  env: EnvironmentKey
): void {
  const { style } = dc;

  if (env === 'canal_bridge' || env === 'metro_overpass') {
    // Silhouetted wrought-iron railing posts along bottom foreground edge
    const railY = height * 0.91;
    inkPolyline(
      dc,
      [
        { x: -160, y: railY },
        { x: width + 160, y: railY },
      ],
      { lineWidth: 8, color: style.ink.color, seedOffset: 950 }
    );
    for (let x = -120; x < width + 160; x += 68) {
      inkPolyline(
        dc,
        [
          { x, y: railY },
          { x, y: height + 100 },
        ],
        { lineWidth: 6.5, color: style.ink.color, seedOffset: 955 + x }
      );
    }
  } else if (env === 'rain_alley' || env === 'cafe_noir') {
    // Silhouetted left & right foreground framing pilasters
    celPolygon(
      dc,
      [
        { x: -140, y: -120 },
        { x: width * 0.075, y: -120 },
        { x: width * 0.05, y: height + 120 },
        { x: -140, y: height + 120 },
      ],
      {
        fill: '#0E1015',
        lineWidth: style.ink.outlinePrimary,
        seedOffset: 960,
      }
    );
    celPolygon(
      dc,
      [
        { x: width * 0.935, y: -120 },
        { x: width + 140, y: -120 },
        { x: width + 140, y: height + 120 },
        { x: width * 0.955, y: height + 120 },
      ],
      {
        fill: '#0E1015',
        lineWidth: style.ink.outlinePrimary,
        seedOffset: 965,
      }
    );
  } else {
    // Rooftop foreground weathered iron weathervane / chimney silhouette
    celPolygon(
      dc,
      [
        { x: width * 0.84, y: height * 0.78 },
        { x: width + 120, y: height * 0.72 },
        { x: width + 120, y: height + 120 },
        { x: width * 0.82, y: height + 120 },
      ],
      {
        fill: '#11141B',
        lineWidth: style.ink.outlinePrimary,
        seedOffset: 970,
      }
    );
  }
}

/**
 * Deterministic European Comic Weather Layer:
 * Slanted inked rain streaks, puddle splash ticks, and layered drifting mist ribbons.
 */
export function drawWeatherPass(
  dc: InkDrawContext,
  width: number,
  height: number,
  weather: BeatSpec['weather'],
  palette: LightingPalette,
  timeSec: number
): void {
  const { ctx, passMode, style } = dc;
  if (passMode === 'cel_flat') return;

  // Low fog/mist wash
  if (passMode === 'final' && weather.fogDensity > 0.05) {
    ctx.save();
    const mistGrad = ctx.createLinearGradient(0, height * 0.52, 0, height * 0.94);
    mistGrad.addColorStop(0, 'rgba(225, 224, 218, 0)');
    mistGrad.addColorStop(0.55, `rgba(218, 222, 226, ${(weather.fogDensity * 0.24).toFixed(3)})`);
    mistGrad.addColorStop(1, 'rgba(20, 22, 28, 0)');
    ctx.fillStyle = mistGrad;
    ctx.fillRect(0, height * 0.52, width, height * 0.44);
    ctx.restore();
  }

  // Deterministic slanted rain streaks
  if (weather.rainIntensity > 0.02) {
    const dropCount = Math.round(weather.rainIntensity * 145);
    const windRad = (weather.windAngleDeg * Math.PI) / 180;
    const dx = Math.sin(windRad);
    const dy = Math.cos(windRad);

    ctx.save();
    ctx.strokeStyle = passMode === 'ink_only' ? style.ink.color : palette.rainTint;
    ctx.lineCap = 'round';

    const rand = mulberry32((style.seed ^ 0x45d9f3b) >>> 0);
    for (let i = 0; i < dropCount; i++) {
      const seedX = rand() * (width + 240) - 120;
      const seedY = rand() * height;
      const speed = 520 + rand() * 480;
      const len = 18 + rand() * 34;
      const t = (seedY + timeSec * speed) % (height + 80);
      const y = t - 40;
      const x = ((seedX + timeSec * speed * dx * 0.72) % (width + 240) + (width + 240)) % (width + 240) - 120;

      ctx.lineWidth = i % 5 === 0 ? 1.8 : 1.05;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + dx * len, y + dy * len);
      ctx.stroke();

      // Ground splash V-ticks for foreground drops
      if (i % 7 === 0 && y > height * 0.74 && y < height * 0.92) {
        ctx.beginPath();
        ctx.moveTo(x - 4, y);
        ctx.lineTo(x, y - 4);
        ctx.lineTo(x + 4, y);
        ctx.stroke();
      }
    }
    ctx.restore();
  }
}
