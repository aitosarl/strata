// ============================================================================
// STEP 3: HELICAL WOUND NOISE (`src/film/volumetrics/helicalNoise.ts`)
// Technique studied from MIT-licensed crossps/tornado-3js (see THIRD-PARTY-NOTICES).
//
// IMPORTANT — NOT A FLUID SIMULATION:
// This module is a pure procedural visual approximation that samples a 3D noise
// field in cylindrical coordinates (r, theta, y) with an angular twist offset
// growing linearly with height and rotating deterministically with frame time.
// There is NO Navier-Stokes solver, NO velocity advection grid, and NO physical
// vorticity integration — static 3D noise simply reads as a rotating, wound
// column (vortex, whirlpool, dust devil, or twisted smoke plume) at interactive
// ray-march cost and 100% frame-to-frame determinism.
// ============================================================================

/**
 * Pure CPU helper computing the helical column radius profile at normalized height `hNorm` in [0, 1].
 * Matches the GLSL `helicalRadiusAtHeight()` function identically.
 * (Procedural visual profile — NOT a fluid simulation.)
 */
export function evalHelicalRadiusProfile(
  hNorm: number,
  waistRadius: number,
  flareRadius: number,
  waistHeightRatio: number
): number {
  const h = Math.max(0, Math.min(1, hNorm));
  const wRatio = Math.max(0.05, Math.min(0.95, waistHeightRatio));
  if (h < wRatio) {
    const t = 1 - h / wRatio;
    const baseSkirt = 0.24 * t * t * Math.max(0, flareRadius - waistRadius);
    return waistRadius + baseSkirt;
  }
  const u = (h - wRatio) / Math.max(0.001, 1 - wRatio);
  return waistRadius + (flareRadius - waistRadius) * Math.pow(u, 1.55);
}

/**
 * Reusable GLSL3 snippet injected into `VolumetricLayerPass`.
 * Provides:
 *   - `helicalRadiusAtHeight(...)`
 *   - `sampleHelicalNoise3D(relPos, timeSec, spinSpeed, twistPerMeter, noiseScale)`
 *   - `sampleHelicalWoundVolume(worldPos, windVel, boxFade)`
 *
 * NOTE: Procedural cylindrical-coordinate noise sampling only — NOT a fluid simulation.
 */
export const HELICAL_NOISE_GLSL = /* glsl */ `
// Procedural radius profile by normalized height (waist & upper flare — NOT a fluid simulation)
float helicalRadiusAtHeight(float hNorm, float waistR, float flareR, float waistRatio) {
  float h = clamp(hNorm, 0.0, 1.0);
  float wRatio = clamp(waistRatio, 0.05, 0.95);
  if (h < wRatio) {
    float t = 1.0 - (h / wRatio);
    float baseSkirt = 0.24 * t * t * max(0.0, flareR - waistR);
    return waistR + baseSkirt;
  }
  float u = (h - wRatio) / max(0.001, 1.0 - wRatio);
  return mix(waistR, flareR, pow(u, 1.55));
}

// Reusable cylindrical helical 3D noise sampler (seam-free via cos/sin mapping).
// Samples the active 3D noise field (procedural fallback or Step 4 128^3 4-channel texture)
// with angular offset growing linearly with height so static noise reads as a wound, rotating column.
// NOT a fluid simulation.
vec4 sampleHelicalNoise3D(
  vec3 relPos,
  float timeSec,
  float spinSpeed,
  float twistPerMeter,
  float noiseScale
) {
  float r = length(relPos.xz);
  float theta = atan(relPos.z, relPos.x);
  // Helical winding: angle offset grows linearly with height and spins deterministically with time
  float woundAngle = theta + relPos.y * twistPerMeter - timeSec * spinSpeed;

  // Map cylindrical coordinates seamlessly to 3D noise domain (zero +/-PI seam)
  float radialCoord = r * noiseScale * 0.22;
  float ringScale = max(0.28, radialCoord);
  vec3 cylUvw = vec3(
    cos(woundAngle) * ringScale,
    relPos.y * noiseScale * 0.14 - timeSec * spinSpeed * 0.045,
    sin(woundAngle) * ringScale
  );
  return sampleNoiseField(cylUvw);
}

// Evaluates volumetric extinction density for a helical wound column (vortex / whirlpool /
// dust devil / smoke twist). Procedural visual shape — NOT a fluid simulation.
float sampleHelicalWoundVolume(vec3 p, vec3 windVel, float boxFade) {
  float yRel = p.y - uHelicalCenter.y;
  if (yRel < -0.25 || yRel > uHelicalHeight + 0.25) return 0.0;

  float hNorm = clamp(yRel / max(0.5, uHelicalHeight), 0.0, 1.0);

  // Subtle deterministic bend from shared wind field & gentle helical spine sway
  vec2 spineOffset =
    windVel.xz * (hNorm * hNorm * 0.26) +
    vec2(
      sin(hNorm * 3.14159 + uTime * uHelicalSpinSpeed * 0.35),
      cos(hNorm * 2.618 + uTime * uHelicalSpinSpeed * 0.28)
    ) * (0.28 * hNorm);

  vec3 rel = vec3(
    p.x - uHelicalCenter.x - spineOffset.x,
    yRel,
    p.z - uHelicalCenter.z - spineOffset.y
  );

  float r = length(rel.xz);
  float baseRadius = helicalRadiusAtHeight(
    hNorm,
    uHelicalWaistRadius,
    uHelicalFlareRadius,
    uHelicalWaistRatio
  );

  // Fast radial bounding reject before noise evaluation
  float maxPossibleR = baseRadius * (1.45 + uHelicalWallNoise);
  if (r > maxPossibleR) return 0.0;

  float theta = atan(rel.z, rel.x);
  float woundAngle = theta + yRel * uHelicalTwistPerMeter - uTime * uHelicalSpinSpeed;

  // Sample 4-channel wound 3D noise (R=base, G=erosion, B=fine detail, A=swirl)
  vec4 nWound = sampleHelicalNoise3D(
    rel,
    uTime,
    uHelicalSpinSpeed,
    uHelicalTwistPerMeter,
    uNoiseScale
  );

  // Spiral grooves fluted around the column wall + radial wall noise perturbation
  float grooveWave = sin(woundAngle * uHelicalSpiralGrooves + (nWound.a - 0.5) * 2.2);
  float radialPerturb =
    ((nWound.r - 0.5) * 1.15 + grooveWave * 0.26) * uHelicalWallNoise * baseRadius;
  float effectiveR = max(0.2, baseRadius + radialPerturb);

  // Smooth outer wall envelope + denser swirling sheath around a slightly lighter core
  float normR = r / effectiveR;
  if (normR >= 1.18) return 0.0;

  float outerMask = 1.0 - smoothstep(0.58, 1.12, normR);
  // Subtle hollow eye attenuation in the innermost center for vortex/whirlpool readability
  float wallSheath = mix(0.62, 1.18, smoothstep(0.12, 0.72, normR));

  // Smooth ground touch-down and upper flare dissipation caps
  float bottomCap = smoothstep(0.0, 0.08, hNorm);
  float topCap = 1.0 - smoothstep(0.84, 1.0, hNorm);
  float verticalCap = bottomCap * topCap;

  // Erode & sculpt spiral wisps using channels R (base), G (erosion), B (fine detail), A (swirl)
  float ridgeSignal = 0.5 + 0.5 * grooveWave;
  float sculpted =
    nWound.r * 0.58 +
    nWound.g * 0.26 +
    nWound.b * 0.16 +
    ridgeSignal * 0.28 * clamp(uHelicalWallNoise + 0.25, 0.0, 1.0);
  float wisps = smoothstep(0.24, 0.88, sculpted);

  float heightAtten = exp(-max(0.0, yRel) * uHeightFalloff);
  return uDensity * outerMask * wallSheath * verticalCap * mix(0.22, 1.15, wisps) * heightAtten * boxFade;
}
`;
