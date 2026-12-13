import * as THREE from 'three';
import type { ChannelPreset, UniversalBeat } from '../types/story3d';
import { evaluateEasing } from './easing';
import { clamp, lerp } from '../ink_engine/prng';

const PATH_SAMPLES = 40;

const _tmpStart = new THREE.Vector3();
const _tmpEnd = new THREE.Vector3();
const _tmpCurrPos = new THREE.Vector3();
const _tmpCurrTarget = new THREE.Vector3();

/**
 * Procedural 3D Camera Path Visualizer.
 * Renders the exact eased trajectory between `cameraStart` and `cameraEnd` positions
 * (plus the target path, grounded drop-lines, start/end markers, and live camera playhead marker)
 * using pre-allocated buffers so updates incur zero GC overhead.
 */
export class CameraPathVisualizer3D {
  public readonly root: THREE.Group;

  private readonly camArcLine: THREE.Line;
  private readonly camArcPositions: Float32Array;
  private readonly targetArcLine: THREE.Line;
  private readonly targetArcPositions: Float32Array;
  private readonly helperSegments: THREE.LineSegments;
  private readonly helperPositions: Float32Array;
  private readonly tickPoints: THREE.Points;
  private readonly tickPositions: Float32Array;

  private readonly startMarker: THREE.Group;
  private readonly endMarker: THREE.Group;
  private readonly playheadMarker: THREE.Group;

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  private lastBeatSignature = '';

  constructor() {
    this.root = new THREE.Group();
    this.root.name = 'CameraPathVisualizer3D';
    this.root.visible = false;

    // 1. Primary Camera Arc Line (Amber/Gold)
    this.camArcPositions = new Float32Array(PATH_SAMPLES * 3);
    const camArcGeo = new THREE.BufferGeometry();
    camArcGeo.setAttribute('position', new THREE.BufferAttribute(this.camArcPositions, 3));
    const camArcMat = new THREE.LineBasicMaterial({
      color: 0xf5b449,
      transparent: true,
      opacity: 0.96,
    });
    this.camArcLine = new THREE.Line(camArcGeo, camArcMat);
    this.camArcLine.frustumCulled = false;
    this.root.add(this.camArcLine);
    this.geometries.push(camArcGeo);
    this.materials.push(camArcMat);

    // 2. Look-At Target Trajectory Line (Cyan)
    this.targetArcPositions = new Float32Array(PATH_SAMPLES * 3);
    const targetArcGeo = new THREE.BufferGeometry();
    targetArcGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(this.targetArcPositions, 3)
    );
    const targetArcMat = new THREE.LineBasicMaterial({
      color: 0x52d1b2,
      transparent: true,
      opacity: 0.65,
    });
    this.targetArcLine = new THREE.Line(targetArcGeo, targetArcMat);
    this.targetArcLine.frustumCulled = false;
    this.root.add(this.targetArcLine);
    this.geometries.push(targetArcGeo);
    this.materials.push(targetArcMat);

    // 3. Helper Segments: Start drop-line, End drop-line, Start sighting ray, End sighting ray, Current sighting ray (5 segments = 10 vertices)
    this.helperPositions = new Float32Array(10 * 3);
    const helperGeo = new THREE.BufferGeometry();
    helperGeo.setAttribute('position', new THREE.BufferAttribute(this.helperPositions, 3));
    const helperMat = new THREE.LineBasicMaterial({
      color: 0xd9e3f0,
      transparent: true,
      opacity: 0.48,
    });
    this.helperSegments = new THREE.LineSegments(helperGeo, helperMat);
    this.helperSegments.frustumCulled = false;
    this.root.add(this.helperSegments);
    this.geometries.push(helperGeo);
    this.materials.push(helperMat);

    // 4. Easing velocity tick dots (8 evenly timed points along the arc showing acceleration/deceleration!)
    this.tickPositions = new Float32Array(9 * 3);
    const tickGeo = new THREE.BufferGeometry();
    tickGeo.setAttribute('position', new THREE.BufferAttribute(this.tickPositions, 3));
    const tickMat = new THREE.PointsMaterial({
      color: 0xffe29c,
      size: 0.16,
      sizeAttenuation: true,
    });
    this.tickPoints = new THREE.Points(tickGeo, tickMat);
    this.tickPoints.frustumCulled = false;
    this.root.add(this.tickPoints);
    this.geometries.push(tickGeo);
    this.materials.push(tickMat);

    // 5. Stylized Camera Frustum Markers (Start = Emerald, End = Crimson, Live Playhead = Amber)
    this.startMarker = this.createCameraFrustumMarker(0x38d49c, 1.0);
    this.endMarker = this.createCameraFrustumMarker(0xf05d5e, 1.0);
    this.playheadMarker = this.createCameraFrustumMarker(0xf5b449, 1.25);

    this.root.add(this.startMarker, this.endMarker, this.playheadMarker);
  }

  private createCameraFrustumMarker(colorHex: number, scale: number): THREE.Group {
    const g = new THREE.Group();

    const bodyGeo = new THREE.OctahedronGeometry(0.16 * scale, 0);
    const bodyMat = new THREE.MeshBasicMaterial({
      color: colorHex,
      wireframe: false,
    });
    const body = new THREE.Mesh(bodyGeo, bodyMat);
    g.add(body);

    // Pyramid lens cone pointing forward along +Z (matches Object3D.lookAt direction)
    const coneGeo = new THREE.ConeGeometry(0.24 * scale, 0.44 * scale, 4);
    coneGeo.rotateX(-Math.PI / 2);
    coneGeo.translate(0, 0, 0.28 * scale);
    const edgesGeo = new THREE.EdgesGeometry(coneGeo);
    coneGeo.dispose();

    const coneMat = new THREE.LineBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.92,
    });
    const frustum = new THREE.LineSegments(edgesGeo, coneMat);
    g.add(frustum);

    this.geometries.push(bodyGeo, edgesGeo);
    this.materials.push(bodyMat, coneMat);
    return g;
  }

  public setVisible(visible: boolean): void {
    this.root.visible = visible;
  }

  /**
   * Computes a subtle organic camera arc height lift matching dolly/orbit sweeps so straight
   * and orbital paths both read crisply in 3D space.
   */
  public update(beat: UniversalBeat, timeSec: number, channel: ChannelPreset): void {
    if (!this.root.visible) return;

    const easingName = beat.easing || channel.cameraDefaults.defaultEasing;
    const sig = [
      beat.id,
      easingName,
      beat.cameraStart.pos.join(','),
      beat.cameraEnd.pos.join(','),
      beat.cameraStart.target.join(','),
      beat.cameraEnd.target.join(','),
    ].join('|');

    if (sig !== this.lastBeatSignature) {
      this.lastBeatSignature = sig;

      for (let i = 0; i < PATH_SAMPLES; i++) {
        const u = i / (PATH_SAMPLES - 1);
        const e = evaluateEasing(easingName, u);

        const cx = lerp(beat.cameraStart.pos[0], beat.cameraEnd.pos[0], e);
        const cy = lerp(beat.cameraStart.pos[1], beat.cameraEnd.pos[1], e);
        const cz = lerp(beat.cameraStart.pos[2], beat.cameraEnd.pos[2], e);

        this.camArcPositions[i * 3 + 0] = cx;
        this.camArcPositions[i * 3 + 1] = cy;
        this.camArcPositions[i * 3 + 2] = cz;

        const tx = lerp(beat.cameraStart.target[0], beat.cameraEnd.target[0], e);
        const ty = lerp(beat.cameraStart.target[1], beat.cameraEnd.target[1], e);
        const tz = lerp(beat.cameraStart.target[2], beat.cameraEnd.target[2], e);

        this.targetArcPositions[i * 3 + 0] = tx;
        this.targetArcPositions[i * 3 + 1] = ty;
        this.targetArcPositions[i * 3 + 2] = tz;
      }

      // Easing cadence tick dots (at u = 0.1..0.9) to visualize ease-in / ease-out spacing
      for (let tIdx = 0; tIdx < 9; tIdx++) {
        const u = (tIdx + 1) / 10;
        const e = evaluateEasing(easingName, u);
        this.tickPositions[tIdx * 3 + 0] = lerp(
          beat.cameraStart.pos[0],
          beat.cameraEnd.pos[0],
          e
        );
        this.tickPositions[tIdx * 3 + 1] = lerp(
          beat.cameraStart.pos[1],
          beat.cameraEnd.pos[1],
          e
        );
        this.tickPositions[tIdx * 3 + 2] = lerp(
          beat.cameraStart.pos[2],
          beat.cameraEnd.pos[2],
          e
        );
      }

      (this.camArcLine.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      (this.targetArcLine.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      (this.tickPoints.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;

      // Orient Start & End frustum markers
      _tmpStart.set(...beat.cameraStart.pos);
      _tmpEnd.set(...beat.cameraStart.target);
      this.startMarker.position.copy(_tmpStart);
      this.startMarker.lookAt(_tmpEnd);

      _tmpStart.set(...beat.cameraEnd.pos);
      _tmpEnd.set(...beat.cameraEnd.target);
      this.endMarker.position.copy(_tmpStart);
      this.endMarker.lookAt(_tmpEnd);

      // Helper segments 0..3: Start drop to y=0, End drop to y=0, Start sightline, End sightline
      const hp = this.helperPositions;
      // 0: Start drop
      hp[0] = beat.cameraStart.pos[0];
      hp[1] = beat.cameraStart.pos[1];
      hp[2] = beat.cameraStart.pos[2];
      hp[3] = beat.cameraStart.pos[0];
      hp[4] = 0.02;
      hp[5] = beat.cameraStart.pos[2];

      // 1: End drop
      hp[6] = beat.cameraEnd.pos[0];
      hp[7] = beat.cameraEnd.pos[1];
      hp[8] = beat.cameraEnd.pos[2];
      hp[9] = beat.cameraEnd.pos[0];
      hp[10] = 0.02;
      hp[11] = beat.cameraEnd.pos[2];

      // 2: Start sightline
      hp[12] = beat.cameraStart.pos[0];
      hp[13] = beat.cameraStart.pos[1];
      hp[14] = beat.cameraStart.pos[2];
      hp[15] = beat.cameraStart.target[0];
      hp[16] = beat.cameraStart.target[1];
      hp[17] = beat.cameraStart.target[2];

      // 3: End sightline
      hp[18] = beat.cameraEnd.pos[0];
      hp[19] = beat.cameraEnd.pos[1];
      hp[20] = beat.cameraEnd.pos[2];
      hp[21] = beat.cameraEnd.target[0];
      hp[22] = beat.cameraEnd.target[1];
      hp[23] = beat.cameraEnd.target[2];
    }

    // Update live playhead frustum marker & active sighting ray every frame
    const dur = Math.max(0.001, beat.endSec - beat.startSec);
    const u = clamp((timeSec - beat.startSec) / dur, 0, 1);
    const e = evaluateEasing(easingName, u);

    _tmpCurrPos.set(
      lerp(beat.cameraStart.pos[0], beat.cameraEnd.pos[0], e),
      lerp(beat.cameraStart.pos[1], beat.cameraEnd.pos[1], e),
      lerp(beat.cameraStart.pos[2], beat.cameraEnd.pos[2], e)
    );
    _tmpCurrTarget.set(
      lerp(beat.cameraStart.target[0], beat.cameraEnd.target[0], e),
      lerp(beat.cameraStart.target[1], beat.cameraEnd.target[1], e),
      lerp(beat.cameraStart.target[2], beat.cameraEnd.target[2], e)
    );

    this.playheadMarker.position.copy(_tmpCurrPos);
    this.playheadMarker.lookAt(_tmpCurrTarget);

    // Segment 4: Active playhead sighting ray
    this.helperPositions[24] = _tmpCurrPos.x;
    this.helperPositions[25] = _tmpCurrPos.y;
    this.helperPositions[26] = _tmpCurrPos.z;
    this.helperPositions[27] = _tmpCurrTarget.x;
    this.helperPositions[28] = _tmpCurrTarget.y;
    this.helperPositions[29] = _tmpCurrTarget.z;
    (this.helperSegments.geometry.attributes.position as THREE.BufferAttribute).needsUpdate =
      true;
  }

  public dispose(): void {
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
  }
}
