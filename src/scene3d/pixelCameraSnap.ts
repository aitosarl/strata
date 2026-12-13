import * as THREE from 'three';

export interface CameraSnapResult {
  pixelSizeWorld: number;
  offsetRight: number;
  offsetUp: number;
  snappedPosition: [number, number, number];
}

// Pre-allocated scratch vectors (zero GC allocations per frame)
const _savedPos = new THREE.Vector3();
const _savedTarget = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _camUp = new THREE.Vector3();
const _camFwd = new THREE.Vector3();
const _snapDelta = new THREE.Vector3();
const _isoDir = new THREE.Vector3();

/**
 * Computes the world-space size of 1 low-res pixel in the camera's image plane.
 * - For `THREE.OrthographicCamera`: exact frustum height / (zoom * lowResHeight)
 * - For `THREE.PerspectiveCamera`: frustum height at `targetDistance` / lowResHeight
 */
export function computeWorldPixelSize(
  camera: THREE.Camera,
  lowResHeight: number,
  targetDistance = 10
): number {
  const safeH = Math.max(1, lowResHeight);
  if (camera instanceof THREE.OrthographicCamera) {
    const frustumHeight = Math.abs(camera.top - camera.bottom) / Math.max(0.001, camera.zoom);
    return frustumHeight / safeH;
  }
  if (camera instanceof THREE.PerspectiveCamera) {
    const halfFovRad = THREE.MathUtils.degToRad(camera.fov * 0.5);
    const frustumHeight = 2 * Math.max(0.5, targetDistance) * Math.tan(halfFovRad);
    return frustumHeight / safeH;
  }
  return 0.025;
}

/**
 * Pure deterministic helper: snaps a camera world position along its local `(right, up)` axes
 * to discrete `pixelSize` boundaries (`Math.floor(coord / pixelSize) * pixelSize`) so moving
 * isometric/2.5D cameras never exhibit sub-pixel crawling or edge shimmering.
 */
export function computeSnappedCameraDelta(
  position: THREE.Vector3,
  quaternion: THREE.Quaternion,
  pixelSize: number,
  outDelta: THREE.Vector3
): { offsetRight: number; offsetUp: number } {
  const ps = Math.max(1e-5, pixelSize);
  _camRight.set(1, 0, 0).applyQuaternion(quaternion).normalize();
  _camUp.set(0, 1, 0).applyQuaternion(quaternion).normalize();

  const projRight = position.dot(_camRight);
  const projUp = position.dot(_camUp);

  const snappedRight = Math.floor(projRight / ps) * ps;
  const snappedUp = Math.floor(projUp / ps) * ps;

  const offsetRight = snappedRight - projRight;
  const offsetUp = snappedUp - projUp;

  outDelta
    .copy(_camRight)
    .multiplyScalar(offsetRight)
    .addScaledVector(_camUp, offsetUp);

  return { offsetRight, offsetUp };
}

/**
 * Sub-Pixel Isometric Camera Controller & Pre-Render Snap Bracket (`PixelCameraSnapper`).
 *
 * Keeps all existing PerspectiveCamera controllers, beat animations, and OrbitControls intact.
 * Right before `renderer.render(...)`:
 *  1. Optionally synchronizes a true isometric `OrthographicCamera` from the active beat camera
 *     (matching distance, target, aspect, and isometric framing).
 *  2. Snaps the render camera's world position onto discrete world-pixel grid boundaries
 *     (`Math.floor(pos / pixelSize) * pixelSize`) along camera-right and camera-up axes.
 *  3. Restores the exact un-snapped camera transform immediately after rendering so animated
 *     controllers never accumulate drift.
 */
export class PixelCameraSnapper {
  public readonly isoCamera: THREE.OrthographicCamera;
  private hasSavedPerspective = false;
  private lastSnap: CameraSnapResult = {
    pixelSizeWorld: 0.025,
    offsetRight: 0,
    offsetUp: 0,
    snappedPosition: [0, 0, 0],
  };

  constructor(aspect = 16 / 9) {
    const halfH = 4.5;
    const halfW = halfH * aspect;
    this.isoCamera = new THREE.OrthographicCamera(-halfW, halfW, halfH, -halfH, 0.1, 160);
    this.isoCamera.position.set(14, 11, 14);
    this.isoCamera.lookAt(0, 1.2, 0);
  }

  /**
   * Synchronizes the isometric `OrthographicCamera` from the live beat `PerspectiveCamera` & target,
   * preserving beat framing, zoom/FOV cues, and OrbitControls while providing authentic parallel
   * 2.5D isometric projection with zero perspective distortion.
   */
  public syncIsometricCameraFromPerspective(
    perspCam: THREE.PerspectiveCamera,
    target: THREE.Vector3,
    aspect: number
  ): THREE.OrthographicCamera {
    const dist = Math.max(2.5, perspCam.position.distanceTo(target));
    const halfFovRad = THREE.MathUtils.degToRad(perspCam.fov * 0.5);
    const halfH = Math.max(2.1, Math.min(11.5, dist * Math.tan(halfFovRad) * 0.88));
    const halfW = halfH * Math.max(0.25, aspect);

    this.isoCamera.left = -halfW;
    this.isoCamera.right = halfW;
    this.isoCamera.top = halfH;
    this.isoCamera.bottom = -halfH;
    this.isoCamera.near = 0.1;
    this.isoCamera.far = 180;
    this.isoCamera.zoom = 1;

    // Place ortho camera far enough along the live camera direction so nothing clips near plane
    _isoDir.subVectors(perspCam.position, target);
    if (_isoDir.lengthSq() < 1e-4) {
      _isoDir.set(-1, 0.72, 1);
    }
    _isoDir.normalize();

    const orthoDist = 42;
    this.isoCamera.position.copy(target).addScaledVector(_isoDir, orthoDist);
    this.isoCamera.up.copy(perspCam.up);
    this.isoCamera.lookAt(target);
    this.isoCamera.updateMatrixWorld(true);
    this.isoCamera.updateProjectionMatrix();
    return this.isoCamera;
  }

  /**
   * Final pre-render hook: snaps `renderCamera` to discrete world-pixel boundaries.
   * Call `endSnap(renderCamera)` immediately after rendering to restore floating-point precision.
   */
  public beginSnap(
    renderCamera: THREE.PerspectiveCamera | THREE.OrthographicCamera,
    target: THREE.Vector3,
    lowResHeight: number
  ): CameraSnapResult {
    _savedPos.copy(renderCamera.position);
    _savedTarget.copy(target);
    this.hasSavedPerspective = true;

    renderCamera.updateMatrixWorld(true);
    const targetDist = renderCamera.position.distanceTo(target);
    const pixelSize = computeWorldPixelSize(renderCamera, lowResHeight, targetDist);

    const { offsetRight, offsetUp } = computeSnappedCameraDelta(
      renderCamera.position,
      renderCamera.quaternion,
      pixelSize,
      _snapDelta
    );

    // Shift camera by the exact quantized texel delta while keeping view orientation locked
    renderCamera.position.add(_snapDelta);
    _camFwd.copy(target).add(_snapDelta);
    renderCamera.lookAt(_camFwd);
    renderCamera.updateMatrixWorld(true);

    this.lastSnap = {
      pixelSizeWorld: Number(pixelSize.toFixed(6)),
      offsetRight: Number(offsetRight.toFixed(6)),
      offsetUp: Number(offsetUp.toFixed(6)),
      snappedPosition: [
        Number(renderCamera.position.x.toFixed(5)),
        Number(renderCamera.position.y.toFixed(5)),
        Number(renderCamera.position.z.toFixed(5)),
      ],
    };
    return this.lastSnap;
  }

  /** Restores exact un-snapped camera position after rendering so controllers stay drift-free. */
  public endSnap(renderCamera: THREE.PerspectiveCamera | THREE.OrthographicCamera): void {
    if (!this.hasSavedPerspective) return;
    renderCamera.position.copy(_savedPos);
    renderCamera.lookAt(_savedTarget);
    renderCamera.updateMatrixWorld(true);
    this.hasSavedPerspective = false;
  }

  public getLastSnap(): CameraSnapResult {
    return this.lastSnap;
  }
}
