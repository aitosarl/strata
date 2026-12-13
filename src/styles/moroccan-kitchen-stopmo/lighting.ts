import * as THREE from 'three';
import { clamp } from '../../ink_engine/prng';
import type { BuiltStyleLightingRig, StyleLightingState } from '../stylePack';
import type { PhysicalCameraConfig } from '../../types/story3d';

/**
 * Canonical 9:16 Vertical Studio Camera & Shallow DoF Configuration
 * for `moroccan-kitchen-stopmo`:
 *  - vFOV = 40 degrees
 *  - Aimed cleanly at the tagine center
 *  - Subtle shallow depth-of-field blur on z < -0.5m (midground pots & zellige wall)
 */
export interface MoroccanKitchenCameraPreset {
  readonly aspect: number;
  readonly fovDeg: number;
  readonly near: number;
  readonly far: number;
  readonly position: readonly [number, number, number];
  readonly target: readonly [number, number, number];
  readonly focusDistanceM: number;
  readonly physicalCamera: PhysicalCameraConfig;
}

export const MOROCCAN_KITCHEN_CAMERA_PRESET: MoroccanKitchenCameraPreset = {
  aspect: 9 / 16,
  fovDeg: 40,
  near: 0.08,
  far: 18.0,
  position: [0.0, 0.34, 1.12],
  target: [0.0, 0.145, 0.0],
  // Exact eye-to-tagine-center distance: hypot(0, 0.34 - 0.145, 1.12) ~= 1.137m
  focusDistanceM: 1.137,
  physicalCamera: {
    focalLengthMm: 50,
    sensorWidthMm: 24,
    fStop: 3.6,
    maxCoCPx: 11.5,
  },
};

function parseCssHex(hex: string, fallback: number): number {
  const cleaned = hex.replace('#', '').trim();
  const parsed = Number.parseInt(cleaned, 16);
  return Number.isFinite(parsed) ? parsed : fallback;
}

/**
 * Style-Native 3-Point Tabletop Studio Lighting Rig (`moroccan-kitchen-stopmo`).
 *
 * Exact specification:
 *  1. Key Light: Warm 3200K (#ffd199) shadow-casting DirectionalLight from top-left (45 deg)
 *  2. Fill Light: Cool 6500K (#dceaff) fill light at 0.25 intensity from the right
 *  3. Rim Light: Warm rim light behind the tagine to highlight the terracotta clay lip
 */
export function buildMoroccanKitchenLightingRig(
  initialState: StyleLightingState,
  options?: { forceShadows?: boolean }
): BuiltStyleLightingRig {
  const root = new THREE.Group();
  root.name = 'moroccan_kitchen_stopmo_lighting_rig';

  const enableShadows = options?.forceShadows === true ? true : !initialState.isSoftwareGl;

  // 1. KEY LIGHT: Warm 3200K shadow-casting DirectionalLight from top-left at 45 degrees
  // Elevation 45 deg, azimuth -45 deg (top-left front-quarter) relative to tagine center [0, 0.145, 0]
  const keyLight = new THREE.DirectionalLight(0xffcf94, 2.75);
  keyLight.name = 'moroccan_key_3200k_top_left';
  keyLight.position.set(-1.35, 1.35, 0.95);
  keyLight.target.position.set(0, 0.10, 0);
  keyLight.castShadow = enableShadows;
  keyLight.shadow.mapSize.set(2048, 2048);
  keyLight.shadow.camera.near = 0.2;
  keyLight.shadow.camera.far = 5.5;
  const frustum = 0.96;
  keyLight.shadow.camera.left = -frustum;
  keyLight.shadow.camera.right = frustum;
  keyLight.shadow.camera.top = frustum;
  keyLight.shadow.camera.bottom = -frustum;
  keyLight.shadow.radius = 2.2;
  keyLight.shadow.bias = -0.0002;
  keyLight.shadow.normalBias = 0.004;
  root.add(keyLight);
  root.add(keyLight.target);

  // 2. FILL LIGHT: Cool 6500K (#dceaff) fill from the right at exact 0.25 intensity
  const rightCoolFill = new THREE.DirectionalLight(0xdceaff, 0.25);
  rightCoolFill.name = 'moroccan_cool_fill_6500k_right';
  rightCoolFill.position.set(1.55, 0.48, 0.65);
  rightCoolFill.target.position.set(0, 0.14, 0);
  rightCoolFill.castShadow = false;
  root.add(rightCoolFill);
  root.add(rightCoolFill.target);

  // Very subtle cool-sky / warm-earth bounce (kept restrained so key shadows remain rich and grounded)
  const fillLight = new THREE.HemisphereLight(0xdceaff, 0x3a2518, 0.14);
  fillLight.name = 'moroccan_hemi_bounce_6500k';
  root.add(fillLight);

  // 3. RIM LIGHT: Warm amber grazing backlight behind the tagine (offset off the direct
  //    mirror axis so zero specular glare leaks onto the cedar board beneath the tagine base,
  //    while richly illuminating the rolled terracotta clay lip and conical silhouette).
  const rimLight = new THREE.DirectionalLight(0xffb45c, 1.35);
  rimLight.name = 'moroccan_warm_rim_back';
  rimLight.position.set(0.68, 0.34, -1.25);
  rimLight.target.position.set(0, 0.14, 0);
  rimLight.castShadow = false;
  root.add(rimLight);
  root.add(rimLight.target);

  // Subtle snooted warm rim SpotLight behind-right aimed across the terracotta clay lip
  const lipRimSpot = new THREE.SpotLight(0xffaa4c, 1.15, 1.25, Math.PI / 5.2, 0.85, 2.0);
  lipRimSpot.name = 'moroccan_tagine_lip_rim_spot';
  lipRimSpot.position.set(0.36, 0.24, -0.44);
  lipRimSpot.target.position.set(-0.02, 0.14, 0.0);
  lipRimSpot.castShadow = false;
  root.add(lipRimSpot);
  root.add(lipRimSpot.target);

  const fog = new THREE.FogExp2(0x2b221c, 0.008);
  const backgroundColor = new THREE.Color(0x241d18);

  const applyState = (state: StyleLightingState): void => {
    // 1. Key light: color, full intensity range, and spherical azimuth/elevation placement
    keyLight.color.setHex(parseCssHex(state.keyColor, 0xffcf94));
    keyLight.intensity = clamp(state.keyIntensity, 0.1, 4.2);
    keyLight.castShadow = options?.forceShadows === true ? true : !state.isSoftwareGl;

    const azRad = THREE.MathUtils.degToRad(clamp(state.keyAzimuthDeg ?? -45, -180, 180));
    const elRad = THREE.MathUtils.degToRad(clamp(state.keyElevationDeg ?? 45, 10, 85));
    const keyRadius = 1.92;
    const horiz = Math.cos(elRad) * keyRadius;
    keyLight.position.set(
      Math.sin(azRad) * horiz,
      0.10 + Math.sin(elRad) * keyRadius,
      Math.cos(azRad) * horiz
    );

    // 2. Cool fill + hemisphere ambient modulated by shadowContrast (higher contrast = deeper shadows)
    const coolHex = parseCssHex(state.fillColor, 0xdceaff);
    const contrast = clamp(state.shadowContrast ?? 0.85, 0.4, 2.0);
    const fillScale = clamp(1.0 / Math.max(0.45, contrast), 0.45, 1.8);
    const amb = clamp(state.ambientFill ?? 0.78, 0.0, 2.5);
    rightCoolFill.color.setHex(coolHex);
    rightCoolFill.intensity = clamp((amb / 0.78) * 0.25 * fillScale, 0.0, 1.25);
    fillLight.color.setHex(coolHex);
    fillLight.intensity = clamp(amb * 0.22 * fillScale, 0.02, 0.9);

    // 3. Rim light & tagine lip spot: color, full intensity range, and rear azimuth orbit
    const rimHex = parseCssHex(state.rimColor, 0xffb45c);
    const rimInt = clamp(state.rimIntensity ?? 1.45, 0.0, 3.2);
    rimLight.color.setHex(rimHex);
    rimLight.intensity = rimInt;
    lipRimSpot.color.setHex(rimHex);
    lipRimSpot.intensity = clamp((rimInt / 1.45) * 1.15, 0.0, 2.8);

    const rimAzRad = THREE.MathUtils.degToRad(clamp(state.rimAngleDeg ?? 170, -180, 180));
    const rimDist = 1.42;
    rimLight.position.set(Math.sin(rimAzRad) * rimDist, 0.34, Math.cos(rimAzRad) * rimDist);
    lipRimSpot.position.set(Math.sin(rimAzRad) * 0.56, 0.24, Math.cos(rimAzRad) * 0.56);

    // 4. Fog & studio backdrop
    fog.color.setHex(state.fogColor || 0x2b221c);
    fog.density = clamp(state.fogDensity * 0.55, 0.0, 0.045);
    backgroundColor.copy(fog.color);
  };

  applyState(initialState);

  return {
    styleId: 'moroccan-kitchen-stopmo',
    root,
    keyLight,
    fillLight,
    rimLight,
    accentLights: [rightCoolFill, lipRimSpot],
    fog,
    backgroundColor,
    toneMapping: THREE.ACESFilmicToneMapping,
    toneMappingExposure: 0.96,
    shadowMapType: THREE.PCFShadowMap,
    applyState,
    dispose() {
      keyLight.dispose();
      rightCoolFill.dispose();
      fillLight.dispose();
      rimLight.dispose();
      lipRimSpot.dispose();
    },
  };
}

/**
 * Default lighting state matching the exact 3200K key / 6500K fill / warm rim studio brief.
 */
export function createDefaultMoroccanKitchenLightingState(
  isSoftwareGl = false
): StyleLightingState {
  return {
    keyColor: '#ffd199', // 3200K warm tungsten key
    keyIntensity: 2.55,
    keyAzimuthDeg: -45,
    keyElevationDeg: 45,
    fillColor: '#dceaff', // 6500K cool daylight fill
    ambientFill: 0.78,
    rimColor: '#ffb866', // Warm amber rim behind tagine
    rimIntensity: 1.45,
    rimAngleDeg: 170,
    shadowContrast: 0.85,
    fogColor: 0x241d18,
    fogDensity: 0.015,
    isSoftwareGl,
  };
}

/** Linked Studio Lighting UI defaults (1-to-1 synced with main SceneInspectorOverrides). */
export const MOROCCAN_STUDIO_LIGHT_DEFAULTS = {
  warmKeyUi: 1.2,      // maps to rig keyIntensity 2.55
  kelvin: 3200,        // maps to #ffd199
  rimUi: 1.0,          // maps to rig rimIntensity 1.45
  bokehBlurPct: 75,    // maps to vfx.dofBlur 0.75
} as const;

const RIG_KEY_AT_DEFAULT_UI = 2.55;
const RIG_RIM_AT_DEFAULT_UI = 1.45;

export function warmKeyUiToRigIntensity(uiVal: number): number {
  const clamped = clamp(uiVal, 0.5, 2.0);
  return Number(((clamped / MOROCCAN_STUDIO_LIGHT_DEFAULTS.warmKeyUi) * RIG_KEY_AT_DEFAULT_UI).toFixed(2));
}

export function rigIntensityToWarmKeyUi(rigVal: number): number {
  return Number(
    clamp((rigVal / RIG_KEY_AT_DEFAULT_UI) * MOROCCAN_STUDIO_LIGHT_DEFAULTS.warmKeyUi, 0.5, 2.0).toFixed(2)
  );
}

export function rimUiToRigIntensity(uiVal: number): number {
  const clamped = clamp(uiVal, 0.0, 2.0);
  return Number(((clamped / MOROCCAN_STUDIO_LIGHT_DEFAULTS.rimUi) * RIG_RIM_AT_DEFAULT_UI).toFixed(2));
}

export function rigIntensityToRimUi(rigVal: number): number {
  return Number(
    clamp((rigVal / RIG_RIM_AT_DEFAULT_UI) * MOROCCAN_STUDIO_LIGHT_DEFAULTS.rimUi, 0.0, 2.0).toFixed(2)
  );
}

/**
 * Smoothly maps studio lamp color temperature (2700K–5500K) to a warm tungsten-to-daylight hex color,
 * anchored cleanly at 3200K -> #ffd199 (the canonical Moroccan studio key color).
 */
export function kelvinToMoroccanKeyHex(kelvin: number): string {
  const k = clamp(kelvin, 2700, 5500);
  // Anchor stops: 2700K (#ffb96b), 3200K (#ffd199), 4200K (#ffe8cc), 5500K (#fff8f0)
  const stops: Array<[number, [number, number, number]]> = [
    [2700, [255, 185, 107]],
    [3200, [255, 209, 153]],
    [4200, [255, 232, 204]],
    [5500, [255, 248, 240]],
  ];
  for (let i = 0; i < stops.length - 1; i++) {
    const [k0, c0] = stops[i];
    const [k1, c1] = stops[i + 1];
    if (k >= k0 && k <= k1) {
      const t = (k - k0) / Math.max(1, k1 - k0);
      const r = Math.round(c0[0] + (c1[0] - c0[0]) * t);
      const g = Math.round(c0[1] + (c1[1] - c0[1]) * t);
      const b = Math.round(c0[2] + (c1[2] - c0[2]) * t);
      return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b
        .toString(16)
        .padStart(2, '0')}`;
    }
  }
  return '#ffd199';
}

/** Estimates Kelvin (2700K–5500K) from a CSS hex key color via blue-channel calibration. */
export function hexToMoroccanKelvin(hex: string): number {
  const num = parseCssHex(hex, 0xffd199);
  const b = num & 0xff;
  // Matches the anchor stops above: b=107 -> 2700K, b=153 -> 3200K, b=204 -> 4200K, b=240 -> 5500K
  if (b <= 153) {
    const t = clamp((b - 107) / (153 - 107), 0, 1);
    return Math.round(2700 + t * 500);
  }
  if (b <= 204) {
    const t = clamp((b - 153) / (204 - 153), 0, 1);
    return Math.round(3200 + t * 1000);
  }
  const t = clamp((b - 204) / (240 - 204), 0, 1);
  return Math.round(4200 + t * 1300);
}
