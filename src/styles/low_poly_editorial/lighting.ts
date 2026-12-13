import * as THREE from 'three';
import { clamp } from '../../ink_engine/prng';
import type { BuiltStyleLightingRig, StyleLightingState } from '../stylePack';

function parseCssHex(hex: string, fallback: number): number {
  const cleaned = hex.replace('#', '').trim();
  const parsed = Number.parseInt(cleaned, 16);
  return Number.isFinite(parsed) ? parsed : fallback;
}

/**
 * Style-Native Editorial Lighting Rig (`low_poly_editorial`).
 * Hard directional architectural key, warm/cool rim contrast, crisp PCF shadows, ACES Filmic.
 */
export function buildLowPolyEditorialLightingRig(
  initialState: StyleLightingState
): BuiltStyleLightingRig {
  const root = new THREE.Group();
  root.name = 'low_poly_editorial_lighting_rig';

  const keyLight = new THREE.DirectionalLight(0xffdfb0, 2.35);
  keyLight.position.set(13, 18, 9);
  keyLight.castShadow = !initialState.isSoftwareGl;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.near = 1;
  keyLight.shadow.camera.far = 52;
  const bound = 16;
  keyLight.shadow.camera.left = -bound;
  keyLight.shadow.camera.right = bound;
  keyLight.shadow.camera.top = bound;
  keyLight.shadow.camera.bottom = -bound;
  keyLight.shadow.bias = -0.0006;
  keyLight.shadow.normalBias = 0.025;
  root.add(keyLight);

  const fillLight = new THREE.HemisphereLight(0x5282c2, 0x1d293a, 0.78);
  root.add(fillLight);

  const rimLight = new THREE.DirectionalLight(0x70d6ff, 1.45);
  rimLight.position.set(-14, 9, -12);
  root.add(rimLight);

  const fog = new THREE.FogExp2(0x243852, 0.016);
  const backgroundColor = new THREE.Color(0x1d2d44);

  const applyState = (state: StyleLightingState): void => {
    const az = (state.keyAzimuthDeg * Math.PI) / 180;
    const el = (clamp(state.keyElevationDeg, 18, 80) * Math.PI) / 180;
    const r = 22;
    keyLight.position.set(
      Math.cos(el) * Math.sin(az) * r,
      Math.sin(el) * r,
      Math.cos(el) * Math.cos(az) * r
    );
    keyLight.color.setHex(parseCssHex(state.keyColor, 0xffdfb0));
    keyLight.intensity = clamp(state.keyIntensity * 1.15, 0.8, 3.8);
    keyLight.castShadow = !state.isSoftwareGl;

    fillLight.color.setHex(parseCssHex(state.fillColor, 0x5282c2));
    fillLight.intensity = clamp(state.ambientFill * 0.72, 0.25, 1.6);

    const rimRad = (state.rimAngleDeg * Math.PI) / 180;
    rimLight.position.set(Math.sin(rimRad) * 18, 9.5, Math.cos(rimRad) * 18);
    rimLight.color.setHex(parseCssHex(state.rimColor, 0x70d6ff));
    rimLight.intensity = clamp(state.rimIntensity * 1.15, 0.4, 2.8);

    fog.color.setHex(state.fogColor || 0x243852);
    fog.density = clamp(state.fogDensity * 0.88, 0.004, 0.045);
    backgroundColor.copy(fog.color);
  };

  applyState(initialState);

  return {
    styleId: 'low_poly_editorial',
    root,
    keyLight,
    fillLight,
    rimLight,
    accentLights: [],
    fog,
    backgroundColor,
    toneMapping: THREE.ACESFilmicToneMapping,
    toneMappingExposure: 1.12,
    shadowMapType: THREE.PCFShadowMap,
    applyState,
    dispose() {
      keyLight.dispose();
      fillLight.dispose();
      rimLight.dispose();
    },
  };
}
