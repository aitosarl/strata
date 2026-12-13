import * as THREE from 'three';
import { clamp } from '../../ink_engine/prng';
import type { BuiltStyleLightingRig, StyleLightingState } from '../stylePack';

/**
 * Style-Native Blueprint Technical CAD Lighting Rig (`blueprint_cad`).
 * Crisp cyan-white drafting key, glowing amber technical rim, deep Prussian navy fill,
 * LinearToneMapping for sharp schematic legibility, deep navy CAD horizon fog.
 */
export function buildBlueprintCadLightingRig(
  initialState: StyleLightingState
): BuiltStyleLightingRig {
  const root = new THREE.Group();
  root.name = 'blueprint_cad_lighting_rig';

  const keyLight = new THREE.DirectionalLight(0xcdeeff, 1.95);
  keyLight.position.set(10, 16, 12);
  keyLight.castShadow = !initialState.isSoftwareGl;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.near = 1;
  keyLight.shadow.camera.far = 50;
  const d = 16;
  keyLight.shadow.camera.left = -d;
  keyLight.shadow.camera.right = d;
  keyLight.shadow.camera.top = d;
  keyLight.shadow.camera.bottom = -d;
  keyLight.shadow.bias = -0.0005;
  root.add(keyLight);

  const fillLight = new THREE.HemisphereLight(0x286fa8, 0x050e1c, 0.85);
  root.add(fillLight);

  const rimLight = new THREE.DirectionalLight(0xffb43a, 1.55);
  rimLight.position.set(-14, 9, -11);
  root.add(rimLight);

  const cyanAccent = new THREE.PointLight(0x2cecff, 1.4, 22, 1.5);
  cyanAccent.position.set(0, 4.5, 1.5);
  root.add(cyanAccent);

  const fog = new THREE.FogExp2(0x071526, 0.017);
  const backgroundColor = new THREE.Color(0x061221);

  const applyState = (state: StyleLightingState): void => {
    const az = (state.keyAzimuthDeg * Math.PI) / 180;
    const el = (clamp(state.keyElevationDeg, 18, 82) * Math.PI) / 180;
    const r = 20;
    keyLight.position.set(
      Math.cos(el) * Math.sin(az) * r,
      Math.sin(el) * r,
      Math.cos(el) * Math.cos(az) * r
    );
    keyLight.intensity = clamp(state.keyIntensity * 0.95, 0.85, 3.0);
    keyLight.castShadow = !state.isSoftwareGl;

    fillLight.intensity = clamp(state.ambientFill * 0.82, 0.35, 1.5);

    const rimRad = (state.rimAngleDeg * Math.PI) / 180;
    rimLight.position.set(Math.sin(rimRad) * 17, 9, Math.cos(rimRad) * 17);
    rimLight.intensity = clamp(state.rimIntensity * 1.1, 0.5, 2.5);

    fog.density = clamp(state.fogDensity * 0.82, 0.006, 0.038);
  };

  applyState(initialState);

  return {
    styleId: 'blueprint_cad',
    root,
    keyLight,
    fillLight,
    rimLight,
    accentLights: [cyanAccent],
    fog,
    backgroundColor,
    toneMapping: THREE.LinearToneMapping,
    toneMappingExposure: 1.08,
    shadowMapType: THREE.PCFShadowMap,
    applyState,
    dispose() {
      keyLight.dispose();
      fillLight.dispose();
      rimLight.dispose();
      cyanAccent.dispose();
    },
  };
}
