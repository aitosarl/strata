import * as THREE from 'three';
import { clamp } from '../../ink_engine/prng';
import type { BuiltStyleLightingRig, StyleLightingState } from '../stylePack';

function parseCssHex(hex: string, fallback: number): number {
  const cleaned = hex.replace('#', '').trim();
  const parsed = Number.parseInt(cleaned, 16);
  return Number.isFinite(parsed) ? parsed : fallback;
}

/**
 * Style-Native Shadowbox Theatre Lighting Rig (`paper_diorama`).
 * Raking directional key light that throws crisp Z-layer drop shadows across cardstock sheets,
 * paired with warm parchment backlight behind punched windows and soft cream bounce fill.
 */
export function buildPaperDioramaLightingRig(
  initialState: StyleLightingState
): BuiltStyleLightingRig {
  const root = new THREE.Group();
  root.name = 'paper_diorama_lighting_rig';

  // Angled raking key light to cast crisp paper drop shadows across Z planes
  const keyLight = new THREE.DirectionalLight(0xfff1d6, 2.25);
  keyLight.position.set(11, 14, 14);
  keyLight.castShadow = !initialState.isSoftwareGl;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.near = 1;
  keyLight.shadow.camera.far = 52;
  const d = 17;
  keyLight.shadow.camera.left = -d;
  keyLight.shadow.camera.right = d;
  keyLight.shadow.camera.top = d;
  keyLight.shadow.camera.bottom = -d;
  keyLight.shadow.bias = -0.0004;
  keyLight.shadow.normalBias = 0.015;
  root.add(keyLight);

  const fillLight = new THREE.HemisphereLight(0xf2e4cc, 0x3b3545, 0.88);
  root.add(fillLight);

  // Warm parchment shadowbox backlight glowing from behind rear Z-layers
  const rimLight = new THREE.DirectionalLight(0xffd28a, 1.35);
  rimLight.position.set(-6, 9, -18);
  root.add(rimLight);

  const scrimGlow = new THREE.PointLight(0xffe1a8, 1.5, 24, 1.4);
  scrimGlow.position.set(0, 5.2, -13.5);
  root.add(scrimGlow);

  const fog = new THREE.FogExp2(0x323548, 0.014);
  const backgroundColor = new THREE.Color(0x2a2f42);

  const applyState = (state: StyleLightingState): void => {
    const az = (state.keyAzimuthDeg * Math.PI) / 180;
    const el = (clamp(state.keyElevationDeg, 20, 72) * Math.PI) / 180;
    const r = 20;
    keyLight.position.set(
      Math.cos(el) * Math.sin(az) * r,
      Math.sin(el) * r,
      Math.max(8, Math.cos(el) * Math.cos(az) * r)
    );
    keyLight.color.setHex(parseCssHex(state.keyColor, 0xfff1d6));
    keyLight.intensity = clamp(state.keyIntensity * 1.1, 0.9, 3.6);
    keyLight.castShadow = !state.isSoftwareGl;

    fillLight.color.setHex(parseCssHex(state.fillColor, 0xf2e4cc));
    fillLight.intensity = clamp(state.ambientFill * 0.85, 0.35, 1.7);

    rimLight.color.setHex(parseCssHex(state.rimColor, 0xffd28a));
    rimLight.intensity = clamp(state.rimIntensity * 1.05, 0.4, 2.4);

    fog.color.setHex(state.fogColor || 0x323548);
    fog.density = clamp(state.fogDensity * 0.72, 0.004, 0.036);
    backgroundColor.copy(fog.color);
  };

  applyState(initialState);

  return {
    styleId: 'paper_diorama',
    root,
    keyLight,
    fillLight,
    rimLight,
    accentLights: [scrimGlow],
    fog,
    backgroundColor,
    toneMapping: THREE.ACESFilmicToneMapping,
    toneMappingExposure: 1.14,
    shadowMapType: THREE.PCFShadowMap,
    applyState,
    dispose() {
      keyLight.dispose();
      fillLight.dispose();
      rimLight.dispose();
      scrimGlow.dispose();
    },
  };
}
