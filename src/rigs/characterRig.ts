import type {
  CharacterKeyframe,
  LightingPalette,
  MouthViseme,
} from '../types/engine';
import {
  celEllipse,
  celPolygon,
  inkBezier,
  inkPolyline,
  type InkDrawContext,
  type Vec2,
} from '../ink_engine/primitives';
import { drawClothFoldTicks, drawParallelHatch } from '../ink_engine/hatching';
import { drawVolumetricLightCone } from '../ink_engine/lighting';

/** Derives a deterministic mouth viseme from the active caption character at localBeatSec. */
export function resolveViseme(
  talking: boolean,
  captionText: string,
  localBeatSec: number,
  beatDurationSec: number
): MouthViseme {
  if (!talking || !captionText) return 'closed';
  const progress = localBeatSec / Math.max(0.1, beatDurationSec);
  if (progress < 0.04 || progress > 0.94) return 'closed';
  const charIdx = Math.floor(progress * captionText.length * 1.08);
  const ch = (captionText[charIdx] || ' ').toLowerCase();
  if (ch === ' ' || ch === '.' || ch === ',' || ch === '—') return 'closed';
  if ('aáàh'.includes(ch)) return 'A';
  if ('eéèiy'.includes(ch)) return 'E';
  if ('oóuqw'.includes(ch)) return 'O';
  if ('mbp'.includes(ch)) return 'M';
  if ('fvsz'.includes(ch)) return 'F';
  return charIdx % 3 === 0 ? 'E' : 'A';
}

/** Deterministic periodic blink envelope (returns 0 = open, 1 = closed). */
function computeBlink(timeSec: number, seedOffset: number): number {
  const period = 3.4 + (seedOffset % 7) * 0.25;
  const phase = (timeSec + seedOffset * 0.43) % period;
  if (phase > period - 0.14) {
    const u = (phase - (period - 0.14)) / 0.14;
    return Math.sin(u * Math.PI);
  }
  return 0;
}

/** Helper to draw an articulated 2-segment limb (upper + lower + hand/boot). */
function drawArmSegment(
  dc: InkDrawContext,
  shoulder: Vec2,
  elbow: Vec2,
  wrist: Vec2,
  thicknessUpper: number,
  thicknessLower: number,
  fill: string,
  shadowFill: string,
  rimColor: string,
  seedOffset: number
): void {
  const buildLimbPoly = (a: Vec2, b: Vec2, r0: number, r1: number): Vec2[] => {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.max(0.01, Math.hypot(dx, dy));
    const nx = -dy / len;
    const ny = dx / len;
    return [
      { x: a.x + nx * r0, y: a.y + ny * r0 },
      { x: b.x + nx * r1, y: b.y + ny * r1 },
      { x: b.x - nx * r1, y: b.y - ny * r1 },
      { x: a.x - nx * r0, y: a.y - ny * r0 },
    ];
  };

  celPolygon(dc, buildLimbPoly(shoulder, elbow, thicknessUpper, thicknessUpper * 0.85), {
    fill,
    shadowFill,
    rimColor,
    lineWidth: dc.style.ink.outlineCharacter,
    seedOffset,
  });

  celPolygon(dc, buildLimbPoly(elbow, wrist, thicknessUpper * 0.82, thicknessLower), {
    fill,
    shadowFill,
    rimColor,
    lineWidth: dc.style.ink.outlineCharacter,
    seedOffset: seedOffset + 7,
  });

  // Elbow cloth crease ticks
  drawClothFoldTicks(dc, elbow.x, elbow.y, 135, 3, 12, seedOffset + 19);
}

/**
 * Draws a fully rigged, articulated European Bande Dessinée character
 * with pose kinematics, coat/scarf wind physics, facial expression, blink,
 * lip-sync visemes, props, and procedural cloth hatching.
 */
export function drawCharacterRig(
  dc: InkDrawContext,
  char: CharacterKeyframe,
  anchorX: number,
  anchorY: number,
  baseHeightPx: number,
  timeSec: number,
  localBeatSec: number,
  beatDurationSec: number,
  captionText: string,
  palette: LightingPalette,
  windAngleDeg: number,
  seedIdx: number
): void {
  const { ctx, style, passMode } = dc;
  const H = baseHeightPx * char.scale;
  const u = H / 260; // normalized rig unit (character height ~260 units)
  const facing = char.facing;
  const windPush = Math.sin(timeSec * 3.1 + seedIdx * 1.7) * 5 + (-windAngleDeg * 0.45);
  const breath = Math.sin(timeSec * 2.2 + seedIdx) * 1.8;

  // Pose stride & body lean kinematics
  const isWalking = char.pose === 'walking';
  const isRunning = char.pose === 'running';
  const isPointing = char.pose === 'pointing';
  const isLookingUp = char.pose === 'looking_up';
  const isCoatTurn = char.pose === 'coat_turn';

  const strideFreq = isRunning ? 8.8 : isWalking ? 4.4 : 0;
  const stridePhase = timeSec * strideFreq + seedIdx * 1.2;
  const strideAmp = isRunning ? 36 : isWalking ? 22 : 0;
  const bobY =
    isRunning
      ? Math.abs(Math.sin(stridePhase)) * -10
      : isWalking
      ? Math.abs(Math.sin(stridePhase)) * -4.5
      : breath * 0.6;
  const torsoLean = isRunning ? 14 : isWalking ? 4 : isCoatTurn ? -4 : 0;

  const viseme = resolveViseme(char.talking, captionText, localBeatSec, beatDurationSec);
  const blink = computeBlink(timeSec, seedIdx + 3);

  // Resolve archetype colors from palette_and_style.json
  const insp = style.characters.inspector;
  const cour = style.characters.courier;
  const info = style.characters.informant;

  const coatBase =
    char.archetype === 'inspector'
      ? insp.coatBase
      : char.archetype === 'courier'
      ? cour.coatBase
      : info.coatBase;
  const coatShadow =
    char.archetype === 'inspector'
      ? insp.coatShadow
      : char.archetype === 'courier'
      ? cour.coatShadow
      : info.coatShadow;
  const skinBase =
    char.archetype === 'inspector'
      ? insp.skinBase
      : char.archetype === 'courier'
      ? cour.skinBase
      : info.skinBase;
  const skinShadow =
    char.archetype === 'inspector'
      ? insp.skinShadow
      : char.archetype === 'courier'
      ? cour.skinShadow
      : info.skinShadow;

  ctx.save();
  ctx.translate(anchorX, anchorY);
  ctx.scale(facing * u, u);

  // Ground contact shadow ellipse
  if (passMode === 'final' || passMode === 'cel_flat') {
    ctx.save();
    ctx.fillStyle = 'rgba(7, 9, 14, 0.52)';
    ctx.beginPath();
    ctx.ellipse(0, 4, 48, 10, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // --- LEGS & BOOTS ---
  const hipY = -98 + bobY;
  const drawLeg = (phaseOff: number, isBack: boolean) => {
    const swing = Math.sin(stridePhase + phaseOff) * strideAmp;
    const kneeLift = Math.max(0, Math.cos(stridePhase + phaseOff)) * (isRunning ? 16 : 6);
    const hipX = isBack ? -8 : 8;
    const kneeX = hipX + swing * 0.55 + (isRunning ? 8 : 2);
    const kneeY = -50 + bobY - kneeLift;
    const footX = hipX + swing;
    const footY = -4 - (isRunning ? Math.max(0, -Math.sin(stridePhase + phaseOff)) * 14 : 0);

    const legFill = isBack ? '#191D24' : '#242933';
    const legShadow = '#111319';

    // Upper thigh + lower trouser
    celPolygon(
      dc,
      [
        { x: hipX - 11, y: hipY },
        { x: hipX + 11, y: hipY },
        { x: kneeX + 9, y: kneeY },
        { x: kneeX - 9, y: kneeY },
      ],
      {
        fill: legFill,
        shadowFill: legShadow,
        lineWidth: style.ink.outlineCharacter,
        seedOffset: seedIdx * 31 + (isBack ? 1 : 2),
      }
    );
    celPolygon(
      dc,
      [
        { x: kneeX - 9, y: kneeY },
        { x: kneeX + 9, y: kneeY },
        { x: footX + 7, y: footY - 12 },
        { x: footX - 7, y: footY - 12 },
      ],
      {
        fill: legFill,
        shadowFill: legShadow,
        rimColor: isBack ? undefined : palette.rimColor,
        lineWidth: style.ink.outlineCharacter,
        seedOffset: seedIdx * 31 + (isBack ? 3 : 4),
      }
    );

    // Heavy European comic boot
    celPolygon(
      dc,
      [
        { x: footX - 9, y: footY - 13 },
        { x: footX + 8, y: footY - 13 },
        { x: footX + 20, y: footY - 2 },
        { x: footX + 19, y: footY + 4 },
        { x: footX - 11, y: footY + 4 },
      ],
      {
        fill: '#17181D',
        shadowFill: '#0C0D10',
        rimColor: palette.rimColor,
        lineWidth: style.ink.outlineCharacter,
        seedOffset: seedIdx * 31 + (isBack ? 5 : 6),
      }
    );
  };

  drawLeg(Math.PI, true);
  drawLeg(0, false);

  // --- BACK ARM ---
  const shoulderY = -182 + bobY;
  const backShoulder: Vec2 = { x: -16 + torsoLean * 0.4, y: shoulderY + 3 };
  const backArmSwing = Math.sin(stridePhase) * (isRunning ? 28 : isWalking ? 14 : 2);
  const backElbow: Vec2 = {
    x: backShoulder.x - 10 - backArmSwing * 0.5,
    y: shoulderY + 36,
  };
  const backWrist: Vec2 = {
    x: backElbow.x + 8 - backArmSwing * 0.6,
    y: shoulderY + 68,
  };

  drawArmSegment(
    dc,
    backShoulder,
    backElbow,
    backWrist,
    11,
    7.5,
    coatShadow,
    '#14171D',
    palette.rimColor,
    seedIdx * 41 + 2
  );

  // --- TORSO / TRENCH COAT / AVIATOR JACKET ---
  const hemSway = windPush * 0.9 + Math.sin(stridePhase) * (isRunning ? 10 : 4);
  const isLongCoat = char.archetype !== 'courier';
  const coatBottomY = isLongCoat ? -42 + bobY : -106 + bobY;
  const coatPts: Vec2[] = [
    { x: -28 + torsoLean * 0.5, y: shoulderY - 4 },
    { x: 26 + torsoLean * 0.5, y: shoulderY - 6 },
    { x: 34 + torsoLean * 0.2 + hemSway * 0.4, y: -115 + bobY },
    { x: (isLongCoat ? 42 : 28) + hemSway, y: coatBottomY },
    { x: (isLongCoat ? -40 : -24) + hemSway * 0.8, y: coatBottomY + 4 },
    { x: -32 + torsoLean * 0.2 + hemSway * 0.3, y: -118 + bobY },
  ];

  celPolygon(dc, coatPts, {
    fill: coatBase,
    shadowFill: coatShadow,
    rimColor: palette.rimColor,
    rimWidth: 3.4,
    lineWidth: style.ink.outlineCharacter * 1.05,
    seedOffset: seedIdx * 53 + 1,
    onShadowClip: () => {
      drawParallelHatch(dc, -46, shoulderY, 92, 145, {
        angleDeg: -34,
        spacing: 7.5,
        seedOffset: seedIdx * 13 + 7,
        alpha: 0.55,
      });
    },
  });

  // Belt & trench coat lapels
  if (char.archetype === 'inspector') {
    // Shirt V & crimson tie
    celPolygon(
      dc,
      [
        { x: -6 + torsoLean * 0.45, y: shoulderY - 4 },
        { x: 10 + torsoLean * 0.45, y: shoulderY - 4 },
        { x: 3 + torsoLean * 0.35, y: shoulderY + 34 },
      ],
      {
        fill: insp.shirtBase,
        shadowFill: '#ABA496',
        lineWidth: style.ink.outlineDetail,
        seedOffset: seedIdx * 53 + 4,
      }
    );
    celPolygon(
      dc,
      [
        { x: 0 + torsoLean * 0.45, y: shoulderY - 2 },
        { x: 6 + torsoLean * 0.45, y: shoulderY - 2 },
        { x: 5 + torsoLean * 0.38, y: shoulderY + 26 },
        { x: 2 + torsoLean * 0.35, y: shoulderY + 32 },
        { x: -1 + torsoLean * 0.38, y: shoulderY + 26 },
      ],
      {
        fill: insp.tieColor,
        shadowFill: '#541914',
        lineWidth: style.ink.outlineDetail,
        seedOffset: seedIdx * 53 + 5,
      }
    );

    // Upturned dramatic trench collar
    celPolygon(
      dc,
      [
        { x: -24 + torsoLean * 0.5, y: shoulderY - 3 },
        { x: -16 + torsoLean * 0.55, y: shoulderY - 26 },
        { x: 14 + torsoLean * 0.55, y: shoulderY - 25 },
        { x: 22 + torsoLean * 0.5, y: shoulderY - 3 },
        { x: 9 + torsoLean * 0.48, y: shoulderY + 12 },
        { x: -10 + torsoLean * 0.48, y: shoulderY + 12 },
      ],
      {
        fill: coatBase,
        shadowFill: coatShadow,
        rimColor: palette.rimColor,
        lineWidth: style.ink.outlineCharacter,
        seedOffset: seedIdx * 53 + 8,
      }
    );

    // Waist belt + buckle
    celPolygon(
      dc,
      [
        { x: -30 + torsoLean * 0.25, y: -128 + bobY },
        { x: 32 + torsoLean * 0.25, y: -128 + bobY },
        { x: 32 + torsoLean * 0.22, y: -116 + bobY },
        { x: -30 + torsoLean * 0.22, y: -116 + bobY },
      ],
      {
        fill: coatShadow,
        shadowFill: '#14171E',
        lineWidth: style.ink.outlineDetail * 1.2,
        seedOffset: seedIdx * 53 + 11,
      }
    );
    celPolygon(
      dc,
      [
        { x: 4, y: -130 + bobY },
        { x: 16, y: -130 + bobY },
        { x: 16, y: -114 + bobY },
        { x: 4, y: -114 + bobY },
      ],
      {
        fill: '#C49A52',
        shadowFill: '#7A5B28',
        lineWidth: style.ink.outlineDetail,
        seedOffset: seedIdx * 53 + 12,
      }
    );
  } else if (char.archetype === 'courier') {
    // Flowing animated crimson scarf with secondary wave physics
    const scarfPts: Vec2[] = [];
    const scarfTop: Vec2[] = [];
    const scarfBot: Vec2[] = [];
    for (let i = 0; i <= 5; i++) {
      const t = i / 5;
      const sx = -10 + torsoLean * 0.45 - t * (56 + Math.abs(windPush) * 1.6);
      const sy =
        shoulderY -
        6 +
        t * 22 +
        Math.sin(timeSec * 6.5 - t * 3.8 + seedIdx) * (6 + t * 8);
      const w = 13 * (1 - t * 0.35);
      scarfTop.push({ x: sx, y: sy - w * 0.5 });
      scarfBot.unshift({ x: sx, y: sy + w * 0.5 });
    }
    scarfPts.push(...scarfTop, ...scarfBot);
    celPolygon(dc, scarfPts, {
      fill: cour.scarfBase,
      shadowFill: cour.scarfShadow,
      rimColor: palette.rimColor,
      lineWidth: style.ink.outlineCharacter,
      seedOffset: seedIdx * 61 + 2,
    });
    // Scarf neck wrap
    celPolygon(
      dc,
      [
        { x: -16 + torsoLean * 0.5, y: shoulderY - 12 },
        { x: 18 + torsoLean * 0.5, y: shoulderY - 11 },
        { x: 20 + torsoLean * 0.46, y: shoulderY + 8 },
        { x: -18 + torsoLean * 0.46, y: shoulderY + 9 },
      ],
      {
        fill: cour.scarfBase,
        shadowFill: cour.scarfShadow,
        lineWidth: style.ink.outlineCharacter,
        seedOffset: seedIdx * 61 + 4,
      }
    );

    // Messenger satchel strap
    inkPolyline(
      dc,
      [
        { x: -18 + torsoLean * 0.45, y: shoulderY - 2 },
        { x: 24 + torsoLean * 0.25, y: -118 + bobY },
      ],
      { lineWidth: 5, color: '#2E2216', seedOffset: seedIdx * 61 + 9 }
    );
  }

  // Coat fold hatching ticks near waist & hem
  drawClothFoldTicks(dc, -6 + torsoLean * 0.2, -112 + bobY, 102, 4, 24, seedIdx * 71 + 1);
  drawClothFoldTicks(dc, 12 + torsoLean * 0.2, -96 + bobY, 76, 3, 22, seedIdx * 71 + 5);

  // --- HEAD, FACE, EXPRESSIONS & LIP-SYNC ---
  const headX = torsoLean * 0.65;
  const headY = shoulderY - 34 + (isLookingUp ? -6 : 0);
  const headTiltRad = isLookingUp ? -0.18 : isRunning ? 0.14 : isCoatTurn ? -0.06 : 0;

  ctx.save();
  ctx.translate(headX, headY);
  ctx.rotate(headTiltRad);

  // Neck
  celPolygon(
    dc,
    [
      { x: -9, y: 12 },
      { x: 9, y: 12 },
      { x: 11, y: 30 },
      { x: -11, y: 30 },
    ],
    {
      fill: skinShadow,
      shadowFill: '#6B4938',
      lineWidth: style.ink.outlineDetail * 1.2,
      seedOffset: seedIdx * 83 + 1,
    }
  );

  // Angular European comic head silhouette depending on headAngle
  const isProfile = char.headAngle === 'profile';
  const isFront = char.headAngle === 'front';

  const headPoly: Vec2[] = isProfile
    ? [
        { x: -16, y: -26 },
        { x: 14, y: -26 },
        { x: 19, y: -6 },
        { x: 25, y: 3 }, // sharp nose profile
        { x: 17, y: 7 },
        { x: 18, y: 19 }, // angular chin
        { x: 4, y: 24 },
        { x: -15, y: 16 },
        { x: -19, y: -6 },
      ]
    : isFront
    ? [
        { x: -19, y: -24 },
        { x: 19, y: -24 },
        { x: 20, y: 2 },
        { x: 12, y: 21 },
        { x: 0, y: 25 },
        { x: -12, y: 21 },
        { x: -20, y: 2 },
      ]
    : [
        // three_quarter
        { x: -18, y: -25 },
        { x: 16, y: -25 },
        { x: 21, y: -3 },
        { x: 17, y: 18 },
        { x: 4, y: 24 },
        { x: -13, y: 18 },
        { x: -19, y: -2 },
      ];

  celPolygon(dc, headPoly, {
    fill: skinBase,
    shadowFill: skinShadow,
    rimColor: palette.rimColor,
    rimWidth: 2.2,
    lineWidth: style.ink.outlineCharacter,
    seedOffset: seedIdx * 83 + 4,
    onShadowClip: () => {
      // Stubble / cheek hollow hatching
      drawParallelHatch(dc, -20, 4, 24, 18, {
        angleDeg: -42,
        spacing: 4.5,
        seedOffset: seedIdx * 83 + 9,
        alpha: 0.45,
      });
    },
  });

  // Facial features (eyes, brows, nose shadow, lip-sync mouth)
  const eyeX1 = isProfile ? 8 : isFront ? -9 : -2;
  const eyeX2 = isProfile ? 8 : isFront ? 9 : 13;
  const eyeY = -4;
  const browTilt =
    char.expression === 'alarmed'
      ? -3.5
      : char.expression === 'suspicious' || char.expression === 'grim'
      ? 3.2
      : 1.0;

  if (passMode === 'final' || passMode === 'ink_only' || passMode === 'cel_flat') {
    const drawEye = (ex: number, flipBrow: number) => {
      // Eye socket shadow
      if (passMode !== 'ink_only') {
        ctx.fillStyle = skinShadow;
        ctx.beginPath();
        ctx.ellipse(ex, eyeY + 1, 5.5, 3.2, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      if (blink > 0.55) {
        inkPolyline(
          dc,
          [
            { x: ex - 4.5, y: eyeY },
            { x: ex + 4.5, y: eyeY + 0.5 },
          ],
          { lineWidth: 2.0, seedOffset: seedIdx * 91 + ex }
        );
      } else {
        // Sclera & dark comic pupil
        if (passMode !== 'ink_only') {
          ctx.fillStyle = '#F5F2EA';
          ctx.beginPath();
          ctx.ellipse(ex, eyeY, 4.2, 2.3 * (1 - blink * 0.7), 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = style.ink.color;
          ctx.beginPath();
          ctx.arc(ex + (isProfile ? 1.5 : 0.8), eyeY, 1.5, 0, Math.PI * 2);
          ctx.fill();
        }
        // Upper eyelid ink stroke
        inkPolyline(
          dc,
          [
            { x: ex - 4.8, y: eyeY - 1.5 },
            { x: ex + 4.8, y: eyeY - 1.2 },
          ],
          { lineWidth: 1.9, seedOffset: seedIdx * 91 + ex + 2 }
        );
      }
      // Expressive comic brow
      inkPolyline(
        dc,
        [
          { x: ex - 5.5, y: eyeY - 6 - browTilt * flipBrow },
          { x: ex + 5.5, y: eyeY - 6 + browTilt * flipBrow },
        ],
        { lineWidth: 2.6, seedOffset: seedIdx * 91 + ex + 5 }
      );
    };

    if (isProfile) {
      drawEye(eyeX1, 1);
    } else {
      drawEye(eyeX1, 1);
      drawEye(eyeX2, -1);
    }

    // Sharp nose bridge line (for front & 3/4)
    if (!isProfile) {
      const nx = isFront ? 0 : 7;
      inkPolyline(
        dc,
        [
          { x: nx, y: -5 },
          { x: nx + (isFront ? 1 : 3.5), y: 5 },
          { x: nx - 1.5, y: 6.5 },
        ],
        { lineWidth: 1.8, seedOffset: seedIdx * 91 + 21 }
      );
    }

    // Round spectacles with stark white comic glare for Informant
    if (char.archetype === 'informant') {
      const drawLens = (lx: number) => {
        celEllipse(dc, lx, eyeY, 6.8, 5.6, {
          fill: info.glassesGlare,
          lineWidth: 2.1,
          seedOffset: seedIdx * 97 + lx,
        });
      };
      if (isProfile) {
        drawLens(eyeX1 + 2);
      } else {
        drawLens(eyeX1);
        drawLens(eyeX2);
        inkPolyline(
          dc,
          [
            { x: eyeX1 + 6, y: eyeY - 1 },
            { x: eyeX2 - 6, y: eyeY - 1 },
          ],
          { lineWidth: 1.8, seedOffset: seedIdx * 97 + 4 }
        );
      }
    }

    // Lip-sync mouth viseme renderer
    const mx = isProfile ? 13 : isFront ? 0 : 5;
    const my = 13.5;
    if (viseme === 'closed' || viseme === 'M') {
      inkPolyline(
        dc,
        [
          { x: mx - 5.5, y: my + (char.expression === 'grim' ? 1.5 : 0) },
          { x: mx + 5.5, y: my - (char.expression === 'suspicious' ? 1.2 : 0) },
        ],
        { lineWidth: 2.1, seedOffset: seedIdx * 101 + 1 }
      );
    } else if (viseme === 'O') {
      celEllipse(dc, mx, my, 3.6, 4.4, {
        fill: '#2B1114',
        lineWidth: 1.8,
        seedOffset: seedIdx * 101 + 2,
      });
    } else if (viseme === 'A') {
      celPolygon(
        dc,
        [
          { x: mx - 5.5, y: my - 2 },
          { x: mx + 5.5, y: my - 2 },
          { x: mx + 3.5, y: my + 4.5 },
          { x: mx - 3.5, y: my + 4.5 },
        ],
        {
          fill: '#2B1114',
          lineWidth: 1.8,
          seedOffset: seedIdx * 101 + 3,
        }
      );
    } else {
      // E / F — clenched teeth glimpse
      celPolygon(
        dc,
        [
          { x: mx - 6, y: my - 1.5 },
          { x: mx + 6, y: my - 1.5 },
          { x: mx + 5, y: my + 2.6 },
          { x: mx - 5, y: my + 2.6 },
        ],
        {
          fill: '#EFECE2',
          lineWidth: 1.7,
          seedOffset: seedIdx * 101 + 4,
        }
      );
    }
  }

  // Headgear / Hair per archetype
  if (char.archetype === 'inspector') {
    // Classic European noir fedora casting a sharp shadow strip over the brow
    celPolygon(
      dc,
      [
        { x: -24, y: -15 },
        { x: -16, y: -44 },
        { x: 4, y: -40 },
        { x: 18, y: -43 },
        { x: 24, y: -15 },
      ],
      {
        fill: insp.hatBase,
        shadowFill: '#14171D',
        rimColor: palette.rimColor,
        lineWidth: style.ink.outlineCharacter,
        seedOffset: seedIdx * 107 + 1,
      }
    );
    // Hat ribbon band
    celPolygon(
      dc,
      [
        { x: -22, y: -21 },
        { x: 22, y: -21 },
        { x: 23, y: -14 },
        { x: -23, y: -14 },
      ],
      {
        fill: insp.hatBand,
        shadowFill: '#5C1E15',
        lineWidth: style.ink.outlineDetail,
        seedOffset: seedIdx * 107 + 2,
      }
    );
    // Sweeping snapped brim
    celPolygon(
      dc,
      [
        { x: -34, y: -16 },
        { x: 0, y: -19 },
        { x: 36, y: -11 },
        { x: 32, y: -6 },
        { x: -2, y: -11 },
        { x: -32, y: -10 },
      ],
      {
        fill: insp.hatBase,
        shadowFill: '#111318',
        rimColor: palette.rimColor,
        lineWidth: style.ink.outlineCharacter,
        seedOffset: seedIdx * 107 + 3,
      }
    );
  } else if (char.archetype === 'courier') {
    // Swept graphic-novel dark hair with jagged bangs
    celPolygon(
      dc,
      [
        { x: -22, y: -10 },
        { x: -24, y: -28 },
        { x: -4, y: -36 },
        { x: 20, y: -30 },
        { x: 24, y: -14 },
        { x: 11, y: -17 },
        { x: 2, y: -10 },
        { x: -10, y: -18 },
        { x: -17, y: 2 },
        { x: -26 - windPush * 0.4, y: 12 },
      ],
      {
        fill: cour.hairColor,
        shadowFill: '#0B0C0F',
        rimColor: palette.rimColor,
        lineWidth: style.ink.outlineCharacter,
        seedOffset: seedIdx * 109 + 1,
      }
    );
  } else {
    // Informant slicked-back hair + narrow beret/cap
    celPolygon(
      dc,
      [
        { x: -22, y: -16 },
        { x: -18, y: -33 },
        { x: 16, y: -31 },
        { x: 22, y: -16 },
      ],
      {
        fill: '#23262C',
        shadowFill: '#111318',
        rimColor: palette.rimColor,
        lineWidth: style.ink.outlineCharacter,
        seedOffset: seedIdx * 113 + 1,
      }
    );
  }

  // Animated cigarette & curling ink smoke ribbon
  if (char.prop === 'cigarette') {
    const cigX = isProfile ? 19 : 9;
    const cigY = 14;
    celPolygon(
      dc,
      [
        { x: cigX, y: cigY - 1.5 },
        { x: cigX + 14, y: cigY + 1 },
        { x: cigX + 13.5, y: cigY + 3.5 },
        { x: cigX, y: cigY + 1.5 },
      ],
      {
        fill: '#F1ECE0',
        lineWidth: 1.2,
        seedOffset: seedIdx * 127 + 1,
      }
    );
    // Glowing ember tip
    if (passMode === 'final' || passMode === 'cel_flat') {
      ctx.fillStyle = '#FF6A2B';
      ctx.beginPath();
      ctx.arc(cigX + 14.5, cigY + 2.2, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
    // Procedural curling smoke wisp
    const s0: Vec2 = { x: cigX + 15, y: cigY };
    const s1: Vec2 = {
      x: cigX + 24 + Math.sin(timeSec * 2.8 + seedIdx) * 8,
      y: cigY - 22,
    };
    const s2: Vec2 = {
      x: cigX + 8 - windPush * 0.9 + Math.cos(timeSec * 2.1) * 10,
      y: cigY - 46,
    };
    const s3: Vec2 = {
      x: cigX + 18 - windPush * 1.8,
      y: cigY - 76,
    };
    inkBezier(dc, s0, s1, s2, s3, {
      lineWidth: 1.6,
      color: passMode === 'ink_only' ? style.ink.color : 'rgba(235, 232, 224, 0.52)',
      wobbleScale: 1.2,
      seedOffset: seedIdx * 127 + 5,
    });
  }

  ctx.restore(); // end head transform

  // --- FRONT ARM & PROPS ---
  const frontShoulder: Vec2 = { x: 12 + torsoLean * 0.4, y: shoulderY + 4 };
  let frontElbow: Vec2;
  let frontWrist: Vec2;

  if (isPointing) {
    frontElbow = { x: frontShoulder.x + 30, y: shoulderY + 4 };
    frontWrist = { x: frontShoulder.x + 68, y: shoulderY - 2 + Math.sin(timeSec * 4) * 2 };
  } else if (char.prop === 'lantern') {
    frontElbow = { x: frontShoulder.x + 22, y: shoulderY + 26 };
    frontWrist = { x: frontShoulder.x + 48, y: shoulderY + 14 + Math.sin(timeSec * 2.5) * 2 };
  } else if (char.prop === 'umbrella') {
    frontElbow = { x: frontShoulder.x + 14, y: shoulderY + 28 };
    frontWrist = { x: frontShoulder.x + 26, y: shoulderY + 10 };
  } else if (isCoatTurn) {
    frontElbow = { x: frontShoulder.x + 16, y: shoulderY + 34 };
    frontWrist = { x: frontShoulder.x + 4, y: shoulderY + 6 };
  } else {
    const fSwing = Math.sin(stridePhase + Math.PI) * (isRunning ? 30 : isWalking ? 15 : 2);
    frontElbow = { x: frontShoulder.x + 6 + fSwing * 0.5, y: shoulderY + 36 };
    frontWrist = { x: frontElbow.x + 10 + fSwing * 0.65, y: shoulderY + 66 };
  }

  drawArmSegment(
    dc,
    frontShoulder,
    frontElbow,
    frontWrist,
    12,
    8,
    coatBase,
    coatShadow,
    palette.rimColor,
    seedIdx * 43 + 11
  );

  // Hand
  celEllipse(dc, frontWrist.x + 3, frontWrist.y + 2, 7.5, 6.5, {
    fill: skinBase,
    shadowFill: skinShadow,
    lineWidth: style.ink.outlineDetail * 1.4,
    seedOffset: seedIdx * 43 + 29,
  });

  // --- HELD PROPS ---
  if (char.prop === 'briefcase') {
    const bx = frontWrist.x - 14;
    const by = frontWrist.y + 8;
    celPolygon(
      dc,
      [
        { x: bx, y: by },
        { x: bx + 42, y: by },
        { x: bx + 40, y: by + 28 },
        { x: bx - 2, y: by + 28 },
      ],
      {
        fill: '#5E412A',
        shadowFill: '#332114',
        rimColor: palette.rimColor,
        lineWidth: style.ink.outlineCharacter,
        seedOffset: seedIdx * 137 + 1,
      }
    );
    // Brass clasps
    celPolygon(
      dc,
      [
        { x: bx + 16, y: by + 8 },
        { x: bx + 26, y: by + 8 },
        { x: bx + 26, y: by + 14 },
        { x: bx + 16, y: by + 14 },
      ],
      {
        fill: '#D4A84E',
        lineWidth: 1.2,
        seedOffset: seedIdx * 137 + 2,
      }
    );
  } else if (char.prop === 'lantern') {
    const lx = frontWrist.x + 6;
    const ly = frontWrist.y + 18;
    // Swing slight pendulum
    const sway = Math.sin(timeSec * 3.2 + seedIdx) * 3.5;
    if (passMode === 'final') {
      drawVolumetricLightCone(ctx, lx + sway, ly + 8, lx + sway * 1.5, ly + 150, 95, palette.lampGlow, 0.44);
    }
    celPolygon(
      dc,
      [
        { x: lx - 10 + sway, y: ly - 4 },
        { x: lx + 10 + sway, y: ly - 4 },
        { x: lx + 13 + sway, y: ly + 22 },
        { x: lx - 13 + sway, y: ly + 22 },
      ],
      {
        fill: '#FFF0B8',
        shadowFill: palette.lampGlow,
        lineWidth: style.ink.outlineCharacter * 0.9,
        seedOffset: seedIdx * 139 + 1,
      }
    );
    // Lantern brass cap
    celPolygon(
      dc,
      [
        { x: lx - 13 + sway, y: ly - 4 },
        { x: lx + sway, y: ly - 15 },
        { x: lx + 13 + sway, y: ly - 4 },
      ],
      {
        fill: '#23262B',
        lineWidth: style.ink.outlineDetail * 1.4,
        seedOffset: seedIdx * 139 + 2,
      }
    );
  } else if (char.prop === 'umbrella') {
    const ux = frontWrist.x + 2;
    const uy = frontWrist.y;
    // Shaft
    inkPolyline(
      dc,
      [
        { x: ux, y: uy + 14 },
        { x: ux - 6, y: uy - 96 },
      ],
      { lineWidth: 3.0, seedOffset: seedIdx * 149 + 1 }
    );
    // Arching noir umbrella canopy
    celPolygon(
      dc,
      [
        { x: ux - 68, y: uy - 70 },
        { x: ux - 36, y: uy - 96 },
        { x: ux - 6, y: uy - 102 },
        { x: ux + 32, y: uy - 94 },
        { x: ux + 62, y: uy - 66 },
        { x: ux + 24, y: uy - 75 },
        { x: ux - 8, y: uy - 74 },
        { x: ux - 38, y: uy - 76 },
      ],
      {
        fill: info.umbrellaColor,
        shadowFill: '#101216',
        rimColor: palette.rimColor,
        lineWidth: style.ink.outlineCharacter,
        seedOffset: seedIdx * 149 + 2,
      }
    );
  }

  ctx.restore();
}
