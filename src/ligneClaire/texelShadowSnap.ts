import * as THREE from 'three';

const _upWorld = new THREE.Vector3(0, 1, 0);
const _upFallback = new THREE.Vector3(0, 0, 1);
const _lightDir = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _snapped = new THREE.Vector3();

export interface TexelSnapTelemetry {
  worldUnitsPerTexel: number;
  snappedTarget: [number, number, number];
}

/**
 * Locks a directional light's orthographic shadow frustum strictly to world-space shadow-map
 * texel increments (`worldUnitsPerTexel = (2 * halfSize) / mapSize`), completely eliminating
 * shadow-edge swimming and shimmering on long 30–60s cinema tracking shots.
 */
export function snapDirectionalShadowFrustum(
  sunLight: THREE.DirectionalLight,
  sunDirection: THREE.Vector3,
  focusCenter: THREE.Vector3,
  frustumHalfSize: number,
  lightDistance = 16.0
): TexelSnapTelemetry {
  const shadowCam = sunLight.shadow.camera;
  const mapWidth = Math.max(256, sunLight.shadow.mapSize.x || 1024);
  const worldUnitsPerTexel = (frustumHalfSize * 2) / mapWidth;

  if (
    Math.abs(shadowCam.right - frustumHalfSize) > 1e-4 ||
    Math.abs(shadowCam.top - frustumHalfSize) > 1e-4
  ) {
    shadowCam.left = -frustumHalfSize;
    shadowCam.right = frustumHalfSize;
    shadowCam.top = frustumHalfSize;
    shadowCam.bottom = -frustumHalfSize;
    shadowCam.updateProjectionMatrix();
  }

  // Build deterministic orthonormal basis aligned with the sun light direction
  _lightDir.copy(sunDirection).normalize();
  const refUp = Math.abs(_lightDir.dot(_upWorld)) > 0.96 ? _upFallback : _upWorld;
  _right.crossVectors(refUp, _lightDir).normalize();
  _up.crossVectors(_lightDir, _right).normalize();

  // Project focus center onto light-space axes & quantize X, Y to exact texel grid
  const lx = Math.floor(focusCenter.dot(_right) / worldUnitsPerTexel) * worldUnitsPerTexel;
  const ly = Math.floor(focusCenter.dot(_up) / worldUnitsPerTexel) * worldUnitsPerTexel;
  const lz = focusCenter.dot(_lightDir);

  _snapped
    .set(0, 0, 0)
    .addScaledVector(_right, lx)
    .addScaledVector(_up, ly)
    .addScaledVector(_lightDir, lz);

  sunLight.target.position.copy(_snapped);
  sunLight.position.copy(_snapped).addScaledVector(_lightDir, lightDistance);
  sunLight.target.updateMatrixWorld();
  sunLight.updateMatrixWorld();

  return {
    worldUnitsPerTexel: Number(worldUnitsPerTexel.toFixed(5)),
    snappedTarget: [
      Number(_snapped.x.toFixed(3)),
      Number(_snapped.y.toFixed(3)),
      Number(_snapped.z.toFixed(3)),
    ],
  };
}
