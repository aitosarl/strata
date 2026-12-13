import * as THREE from 'three';
import { clamp } from '../../ink_engine/prng';
import type { BuiltStyleLightingRig, StyleLightingState } from '../stylePack';

function parseCssHex(hex: string, fallback: number): number {
  const cleaned = hex.replace('#', '').trim();
  const parsed = Number.parseInt(cleaned, 16);
  return Number.isFinite(parsed) ? parsed : fallback;
}

/**
 * Style-Native Stop-Motion Studio Tabletop Lighting Rig (`clay_stopmotion`).
 * Soft overhead miniature studio softbox key (`PCFSoftShadowMap`), warm bounce fill,
 * soft cozy rim & tabletop practical lamp accent, miniature studio depth haze.
 */
export function buildClayStopmotionLightingRig(
  initialState: StyleLightingState
): BuiltStyleLightingRig {
  const root = new THREE.Group();
  root.name = 'clay_stopmotion_lighting_rig';

  const keyLight = new THREE.DirectionalLight(0xfff0d4, 1.95);
  keyLight.position.set(8, 19, 11);
  keyLight.castShadow = !initialState.isSoftwareGl;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.near = 2;
  keyLight.shadow.camera.far = 48;
  const d = 15;
  keyLight.shadow.camera.left = -d;
  keyLight.shadow.camera.right = d;
  keyLight.shadow.camera.top = d;
  keyLight.shadow.camera.bottom = -d;
  keyLight.shadow.radius = 4.5; // Extra soft tabletop softbox penumbra
  keyLight.shadow.bias = -0.0005;
  keyLight.shadow.normalBias = 0.03;
  root.add(keyLight);

  const fillLight = new THREE.HemisphereLight(0xe8d9f0, 0x5c4a3e, 0.96);
  root.add(fillLight);

  const rimLight = new THREE.DirectionalLight(0xffcf99, 0.92);
  rimLight.position.set(-10, 11, -12);
  root.add(rimLight);

  const practicalLamp = new THREE.PointLight(0xffe0a3, 1.25, 18, 1.6);
  practicalLamp.position.set(0, 4.2, 2.5);
  root.add(practicalLamp);

  const fog = new THREE.FogExp2(0x4b4254, 0.02);
  const backgroundColor = new THREE.Color(0x4b4254);

  const applyState = (state: StyleLightingState): void => {
    const az = (state.keyAzimuthDeg * Math.PI) / 180;
    const el = (clamp(state.keyElevationDeg + 10, 32, 82) * Math.PI) / 180;
    const r = 20;
    keyLight.position.set(
      Math.cos(el) * Math.sin(az) * r,
      Math.sin(el) * r,
      Math.cos(el) * Math.cos(az) * r
    );
    keyLight.color.setHex(parseCssHex(state.keyColor, 0xfff0d4));
    keyLight.intensity = clamp(state.keyIntensity * 0.95, 0.85, 3.0);
    keyLight.castShadow = !state.isSoftwareGl;

    fillLight.color.setHex(parseCssHex(state.fillColor, 0xe8d9f0));
    fillLight.intensity = clamp(state.ambientFill * 0.92, 0.45, 1.8);

    const rimRad = (state.rimAngleDeg * Math.PI) / 180;
    rimLight.position.set(Math.sin(rimRad) * 16, 10, Math.cos(rimRad) * 16);
    rimLight.color.setHex(parseCssHex(state.rimColor, 0xffcf99));
    rimLight.intensity = clamp(state.rimIntensity * 0.82, 0.3, 2.0);

    fog.color.setHex(state.fogColor || 0x4b4254);
    fog.density = clamp(state.fogDensity * 0.95, 0.008, 0.048);
    backgroundColor.copy(fog.color);
  };

  applyState(initialState);

  return {
    styleId: 'clay_stopmotion',
    root,
    keyLight,
    fillLight,
    rimLight,
    accentLights: [practicalLamp],
    fog,
    backgroundColor,
    toneMapping: THREE.ACESFilmicToneMapping,
    toneMappingExposure: 1.06,
    shadowMapType: THREE.PCFShadowMap,
    applyState,
    dispose() {
      keyLight.dispose();
      fillLight.dispose();
      rimLight.dispose();
      practicalLamp.dispose();
    },
  };
}
