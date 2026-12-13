import type { BeatVfxConfig, ChannelPreset } from '../types/story3d';
import type { ResolvedChannelStyleConfig } from './channelPresets';
import type { RelitLookConfig } from '../styles/relit-chiaroscuro/lookDevConfig';
import type { SaharaNocturneConfig } from '../styles/sahara-nocturne/moodPresets';
import { clamp, mulberry32 } from '../ink_engine/prng';

/**
 * Deterministic 2D StyleMode & Beat-VFX Compositor.
 * Composes both the active `styleMode` rendering passes (comic ink hatching,
 * halftone print dots, mode film grain, noir shadow framing) AND the per-beat
 * VFX tab settings (whip-pan motion blur, beat bursts, beat grain/halftone/vignette).
 * Shared 1:1 by the live Stage3DViewport overlay AND the offline MP4 exporter.
 */
export function drawVfxOverlayOnCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  vfx: BeatVfxConfig,
  styleCfg: ResolvedChannelStyleConfig,
  localU: number,
  timeSec: number,
  seed: number,
  channel: ChannelPreset,
  clearFirst: boolean,
  relitLook?: RelitLookConfig | null,
  saharaConfig?: SaharaNocturneConfig | null
): void {
  if (clearFirst) {
    ctx.clearRect(0, 0, width, height);
  }

  const isRelitStyle = styleCfg.styleMode === 'relit-chiaroscuro' && Boolean(relitLook);
  const isSaharaStyle = styleCfg.styleMode === 'sahara-nocturne' && Boolean(saharaConfig);
  const use12fpsCadence =
    (isRelitStyle && relitLook!.motionCadence === '12fps') ||
    (isSaharaStyle && saharaConfig!.motionCadence === '12fps');
  const evalTime = use12fpsCadence ? Math.floor(timeSec * 12) / 12 : timeSec;

  const accentHex = channel.swatchHex[0] || '#F5B449';

  // 0. Relit Chiaroscuro Anchored Atmospheric Light Shafts Aperture Glow (deterministic 1:1 preview & export)
  if (isRelitStyle && relitLook!.lightShaftIntensity > 0.02) {
    ctx.save();
    const angleRad = (clamp(relitLook!.lightShaftAngle, -75, 75) * Math.PI) / 180;
    const srcX = clamp(0.5 + Math.sin(angleRad) * 0.46, 0.05, 0.95) * width;
    const srcY = clamp(0.05 + (1 - Math.cos(angleRad)) * 0.08, 0.02, 0.22) * height;
    const rayR = Math.hypot(width, height) * 0.85;
    const hex = relitLook!.keyLightColor.replace('#', '');
    const kr = parseInt(hex.slice(0, 2), 16) || 255;
    const kg = parseInt(hex.slice(2, 4), 16) || 223;
    const kb = parseInt(hex.slice(4, 6), 16) || 168;
    const bloomAlpha = clamp(relitLook!.lightShaftIntensity * 0.09, 0, 0.14);

    ctx.globalCompositeOperation = 'screen';
    const bloom = ctx.createRadialGradient(srcX, srcY, 0, srcX, srcY, rayR * 0.55);
    bloom.addColorStop(0, `rgba(${kr},${kg},${kb},${bloomAlpha.toFixed(3)})`);
    bloom.addColorStop(0.42, `rgba(${kr},${kg},${kb},${(bloomAlpha * 0.3).toFixed(3)})`);
    bloom.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = bloom;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }

  // 1. Vignette / High-Contrast Noir Shadow Framing
  const relitVignetteAmt = isRelitStyle ? clamp(relitLook!.vignette, 0, 1) : -1;
  const saharaVignetteAmt = isSaharaStyle ? clamp(saharaConfig!.vignette, 0, 1) : -1;
  if (relitVignetteAmt > 0.01) {
    const cx = width * 0.5;
    const cy = height * 0.5;
    const rInner = Math.min(width, height) * (0.42 - relitVignetteAmt * 0.18);
    const rOuter = Math.hypot(cx, cy) * 1.05;
    const grad = ctx.createRadialGradient(cx, cy, Math.max(8, rInner), cx, cy, rOuter);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, `rgba(3,5,10,${(0.18 + relitVignetteAmt * 0.72).toFixed(3)})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
  } else if (saharaVignetteAmt > 0.01) {
    const cx = width * 0.5;
    const cy = height * 0.5;
    const rInner = Math.min(width, height) * (0.44 - saharaVignetteAmt * 0.16);
    const rOuter = Math.hypot(cx, cy) * 1.06;
    const hex = saharaConfig!.shadowColor.replace('#', '');
    const sr = parseInt(hex.slice(0, 2), 16) || 11;
    const sg = parseInt(hex.slice(2, 4), 16) || 18;
    const sb = parseInt(hex.slice(4, 6), 16) || 38;
    const grad = ctx.createRadialGradient(cx, cy, Math.max(8, rInner), cx, cy, rOuter);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(
      1,
      `rgba(${Math.round(sr * 0.45)},${Math.round(sg * 0.45)},${Math.round(sb * 0.45)},${(
        0.16 +
        saharaVignetteAmt * 0.68
      ).toFixed(3)})`
    );
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
  } else if (!isRelitStyle && !isSaharaStyle && (vfx.vignette || styleCfg.noirVignette)) {
    const cx = width * 0.5;
    const cy = height * 0.5;
    const rInner = Math.min(width, height) * (styleCfg.noirVignette ? 0.28 : 0.36);
    const rOuter = Math.hypot(cx, cy) * 1.04;
    const grad = ctx.createRadialGradient(cx, cy, rInner, cx, cy, rOuter);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(
      1,
      styleCfg.noirVignette ? 'rgba(3,5,10,0.68)' : 'rgba(6,9,15,0.42)'
    );
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
  }

  // 2. StyleMode Procedural Ink Cross-Hatch Pass (active on `cel-comic` and `high-contrast-noir`)
  if (styleCfg.hatchPass && styleCfg.hatchStrength > 0.02) {
    ctx.save();
    const strength = styleCfg.hatchStrength;
    const spacing = styleCfg.styleMode === 'high-contrast-noir' ? 11 : 16;
    const marginX = width * (styleCfg.styleMode === 'high-contrast-noir' ? 0.24 : 0.16);
    const marginY = height * (styleCfg.styleMode === 'high-contrast-noir' ? 0.22 : 0.15);

    ctx.strokeStyle =
      styleCfg.styleMode === 'high-contrast-noir'
        ? `rgba(6, 8, 14, ${(0.22 + strength * 0.34).toFixed(3)})`
        : `rgba(12, 16, 26, ${(0.1 + strength * 0.2).toFixed(3)})`;
    ctx.lineWidth = styleCfg.styleMode === 'high-contrast-noir' ? 1.5 : 1.1;

    // Corner & edge diagonal ink hatch ticks that never obscure the center focal staging
    ctx.beginPath();
    // Top-left & bottom-right diagonal hatch bands
    for (let offset = -marginY; offset < marginX + marginY; offset += spacing) {
      // Top-left corner hatch
      ctx.moveTo(offset, 0);
      ctx.lineTo(0, offset);
      // Bottom-right corner hatch
      ctx.moveTo(width - offset, height);
      ctx.lineTo(width, height - offset);
    }
    if (styleCfg.styleMode === 'high-contrast-noir') {
      // Counter-hatch for gritty Sin-City / European ink-noir texture
      for (let offset = -marginY; offset < marginX + marginY; offset += spacing * 1.4) {
        ctx.moveTo(width - offset, 0);
        ctx.lineTo(width, offset);
        ctx.moveTo(offset, height);
        ctx.lineTo(0, height - offset);
      }
    }
    ctx.stroke();
    ctx.restore();
  }

  // 3. Whip-Pan / Directional Motion Blur Streaks
  if (vfx.whipPanBlur > 0.01) {
    const edgeEnvelope =
      localU < 0.22
        ? 1 - localU / 0.22
        : localU > 0.82
        ? (localU - 0.82) / 0.18
        : 0.38;
    const strength = clamp(vfx.whipPanBlur * (0.45 + edgeEnvelope * 0.85), 0, 1);

    ctx.save();
    const rng = mulberry32(seed + Math.floor(timeSec * 24) * 31);
    const streakCount = Math.round(14 + strength * 34);
    for (let i = 0; i < streakCount; i++) {
      const y = rng() * height;
      const len = width * (0.12 + rng() * 0.38 * strength);
      const x = rng() * (width + len) - len * 0.5;
      const alpha = (0.04 + rng() * 0.11) * strength;
      ctx.fillStyle =
        i % 3 === 0
          ? `rgba(255,244,220,${alpha.toFixed(3)})`
          : `rgba(180,210,240,${alpha.toFixed(3)})`;
      ctx.fillRect(x, y, len, 1.5 + rng() * 2.5);
    }
    ctx.restore();
  }

  // 4. Beat-Onset Burst Effects (fires crisply on beat cut localU in [0..0.34])
  if (vfx.beatBurst !== 'none' && vfx.burstIntensity > 0.01 && localU < 0.34) {
    const decay = Math.pow(1 - localU / 0.34, 2);
    const amt = clamp(decay * vfx.burstIntensity, 0, 1);

    ctx.save();
    if (vfx.beatBurst === 'impact_flash') {
      ctx.fillStyle = `rgba(255, 248, 232, ${(amt * 0.42).toFixed(3)})`;
      ctx.fillRect(0, 0, width, height);
    } else if (vfx.beatBurst === 'radial_pulse') {
      const cx = width * 0.5;
      const cy = height * 0.5;
      const radius = Math.max(width, height) * (0.14 + (localU / 0.34) * 0.62);
      ctx.strokeStyle = accentHex;
      ctx.globalAlpha = amt * 0.72;
      ctx.lineWidth = Math.max(2, width * 0.006 * amt);
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.stroke();
    } else if (vfx.beatBurst === 'speed_lines') {
      const cx = width * 0.5;
      const cy = height * 0.5;
      const rays = 28;
      const outerR = Math.hypot(cx, cy) * 1.1;
      const innerR = Math.min(width, height) * (0.36 + (1 - amt) * 0.14);
      ctx.strokeStyle = '#F7F3E9';
      ctx.globalAlpha = amt * 0.58;
      ctx.lineWidth = 2;
      for (let i = 0; i < rays; i++) {
        const ang = (i / rays) * Math.PI * 2 + (seed % 7) * 0.13;
        const jitter = (i % 3) * 0.06 * Math.min(width, height);
        ctx.beginPath();
        ctx.moveTo(
          cx + Math.cos(ang) * (innerR + jitter),
          cy + Math.sin(ang) * (innerR + jitter)
        );
        ctx.lineTo(cx + Math.cos(ang) * outerR, cy + Math.sin(ang) * outerR);
        ctx.stroke();
      }
    } else if (vfx.beatBurst === 'chromatic_hit') {
      const bandW = Math.max(6, width * 0.018 * amt);
      ctx.fillStyle = `rgba(240, 72, 72, ${(amt * 0.38).toFixed(3)})`;
      ctx.fillRect(0, 0, bandW, height);
      ctx.fillStyle = `rgba(58, 210, 224, ${(amt * 0.38).toFixed(3)})`;
      ctx.fillRect(width - bandW, 0, bandW, height);
    }
    ctx.restore();
  }

  // 5. European Comic Halftone Dot Screen (from either `cel-comic` styleMode OR beat VFX toggle)
  if (vfx.halftonePrint || styleCfg.halftonePass) {
    ctx.save();
    const step = Math.max(10, Math.round(Math.min(width, height) / 48));
    const dotAlpha = vfx.halftonePrint ? 0.24 : 0.13;
    ctx.fillStyle = `rgba(10, 14, 22, ${dotAlpha})`;
    const cx = width * 0.5;
    const cy = height * 0.5;
    const maxD = Math.hypot(cx, cy);
    for (let y = step * 0.5; y < height; y += step) {
      const rowShift = Math.floor(y / step) % 2 === 0 ? 0 : step * 0.5;
      for (let x = rowShift; x < width; x += step) {
        const distNorm = Math.hypot(x - cx, y - cy) / maxD;
        if (distNorm < 0.48) continue;
        const r = Math.min(step * 0.3, (distNorm - 0.46) * step * 0.38);
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  // 6. Deterministic Procedural Film Grain (composed from Look Lab, Sahara 35mm grain, `styleMode` grain pass, and beat VFX grain)
  const effectiveGrain = isRelitStyle
    ? clamp(relitLook!.filmGrain, 0, 1)
    : isSaharaStyle
    ? clamp(saharaConfig!.filmGrain * 1.6, 0, 0.75)
    : Math.max(
        styleCfg.grainPass ? styleCfg.grainStrength : 0,
        vfx.filmGrain ? vfx.grainAmount : 0
      );
  if (effectiveGrain > 0.01) {
    ctx.save();
    const grainFps = use12fpsCadence ? 12 : 24;
    const rng = mulberry32(seed + Math.floor(evalTime * grainFps) * 97);
    const specks = Math.round(240 + effectiveGrain * 920);
    const alpha = clamp(0.04 + effectiveGrain * 0.2, 0.035, 0.28);
    for (let i = 0; i < specks; i++) {
      const x = rng() * width;
      const y = rng() * height;
      const size = isSaharaStyle ? (rng() > 0.8 ? 1.5 : 1.0) : rng() > 0.7 ? 2 : 1.25;
      ctx.fillStyle =
        rng() > 0.5
          ? `rgba(255,252,245,${alpha.toFixed(3)})`
          : `rgba(8,10,16,${alpha.toFixed(3)})`;
      ctx.fillRect(x, y, size, size);
    }
    ctx.restore();
  }
}
