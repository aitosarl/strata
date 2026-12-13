import * as THREE from 'three';
import {
  DEFAULT_LIGNE_CLAIRE_CONFIG,
  syncLigneClaireCelUniforms,
  type LigneClaireLookDevConfig,
} from './ligneClaireCelShader';
import {
  createPuppetLayerMaterialBundle,
  type PuppetLayerMaterialBundle,
} from './puppetPlaneMaterial';
import {
  createHeroPuppetTexturePack,
  PUPPET_CAST_META,
  resolvePuppetCastForChapter,
  type PuppetCastId,
  type PuppetCastSelection,
  type PuppetEyeState,
  type PuppetMouthShape,
  type PuppetPartKey,
  type PuppetSvgTexturePack,
} from './svgPuppetParts';

export {
  PUPPET_CAST_META,
  resolvePuppetCastForChapter,
  type PuppetCastId,
  type PuppetCastSelection,
};

export const PUPPET_FPS = 12; // Strictly locked to 12fps ("on 2s") against 24fps camera

export interface PuppetPoseSnapshot12fps {
  /** Quantized 12fps frame index (`floor(timeSec * 12)`). */
  puppetFrame12: number;
  /** Stepped playback time in seconds (`puppetFrame12 / 12`). */
  steppedTimeSec: number;
  eyeState: PuppetEyeState;
  mouthShape: PuppetMouthShape;
  headYawRad: number;
  headTiltZRad: number;
  torsoSwayZRad: number;
  torsoBobY: number;
  rightShoulderXRad: number;
  rightShoulderZRad: number;
  rightElbowXRad: number;
  rightElbowZRad: number;
  leftShoulderZRad: number;
  leftElbowZRad: number;
  armTapImpact: number; // [0..1] peaks when tapping hand strikes desk
}

export interface LigneClairePuppetRig {
  readonly castId: PuppetCastId;
  readonly root: THREE.Group;
  readonly hipPivot: THREE.Group;
  readonly torsoGroup: THREE.Group;
  readonly neckPivot: THREE.Group;
  readonly headGroup: THREE.Group;
  readonly leftShoulderPivot: THREE.Group;
  readonly leftElbowPivot: THREE.Group;
  readonly rightShoulderPivot: THREE.Group;
  readonly rightElbowPivot: THREE.Group;
  readonly meshes: THREE.Mesh[];
  readonly lastSnapshot: PuppetPoseSnapshot12fps;
  update(
    timeSec: number,
    cameraPos?: THREE.Vector3,
    audioMouthOverride?: PuppetMouthShape | null
  ): PuppetPoseSnapshot12fps;
  syncLookDevConfig(config: LigneClaireLookDevConfig, sunDirection: THREE.Vector3): void;
  dispose(): void;
}

// Deterministic 12fps syllable sequence (60 frames = 5.0s) mixing all 4 mouth shapes naturally
const MOUTH_SEQUENCE_60: PuppetMouthShape[] = [
  'closed', 'small_o', 'mid_ah', 'wide_ee', 'mid_ah', 'small_o', 'mid_ah', 'closed',
  'small_o', 'mid_ah', 'wide_ee', 'mid_ah', 'wide_ee', 'small_o', 'closed', 'closed',
  'small_o', 'mid_ah', 'wide_ee', 'mid_ah', 'small_o', 'mid_ah', 'wide_ee', 'mid_ah',
  'small_o', 'closed', 'mid_ah', 'wide_ee', 'mid_ah', 'small_o', 'mid_ah', 'closed',
  'closed', 'small_o', 'mid_ah', 'wide_ee', 'mid_ah', 'small_o', 'wide_ee', 'mid_ah',
  'small_o', 'mid_ah', 'wide_ee', 'mid_ah', 'small_o', 'closed', 'small_o', 'mid_ah',
  'wide_ee', 'mid_ah', 'small_o', 'mid_ah', 'wide_ee', 'small_o', 'closed', 'small_o',
  'mid_ah', 'small_o', 'closed', 'closed',
];

/**
 * Pure deterministic 12fps ("on 2s") puppet animation evaluator for the Phase 2 5-second Gate clip:
 *  - Continuous talking lip-sync across all 4 mouth shapes (`closed`, `small_o`, `mid_ah`, `wide_ee`)
 *  - Two natural 3-state blinks (`open` -> `half` -> `closed` -> `half` -> `open`)
 *  - Expressive head turn toward the sunlit window/astrolabe & back to camera
 *  - Two crisp emphatic arm-tap gestures on the scholar's desk with elbow follow-through
 */
export function evaluatePuppet12fpsState(timeSec: number): PuppetPoseSnapshot12fps {
  const safeT = Math.max(0, timeSec);
  const puppetFrame12 = Math.floor(safeT * PUPPET_FPS + 1e-6);
  const t = puppetFrame12 / PUPPET_FPS;
  const fMod = puppetFrame12 % 60;

  // 1) 3-State Eye Blink Cycle (two blinks at frames 16..19 and 45..48 @ 12fps)
  let eyeState: PuppetEyeState = 'open';
  if (fMod === 16 || fMod === 19 || fMod === 45 || fMod === 48) {
    eyeState = 'half';
  } else if (fMod === 17 || fMod === 18 || fMod === 46 || fMod === 47) {
    eyeState = 'closed';
  }

  // 2) 4-Shape Talking Mouth Visemes
  const mouthShape = MOUTH_SEQUENCE_60[fMod] ?? 'closed';

  // 3) Expressive Head Turn (glances toward sunlit window / astrolabe, turns back to emphasize point)
  const headYawRad =
    Math.sin(t * 1.35) * 0.34 - Math.sin(t * 2.7 + 0.4) * 0.08;
  const headTiltZRad = Math.sin(t * 1.9 + 0.6) * 0.095;

  // 4) Double Arm-Tap Gesture (emphatic desk tap cycles around 1.1s–2.2s and 3.2s–4.2s)
  const tapWave = (centerSec: number): number => {
    const dt = t - centerSec;
    if (Math.abs(dt) > 0.55) return 0;
    // Crisp double-beat tap envelope (lift -> snap down -> lift -> snap down)
    const u = (dt + 0.55) / 1.1; // [0..1]
    return Math.sin(u * Math.PI * 2.0) * Math.sin(u * Math.PI);
  };
  const tap1 = tapWave(1.65);
  const tap2 = tapWave(3.75);
  const tapSignal = tap1 + tap2;
  const armTapImpact = Math.max(0, -tapSignal);

  const rightShoulderXRad = -0.34 - tapSignal * 0.36;
  const rightShoulderZRad = -0.14 - Math.sin(t * 2.1) * 0.08 + tapSignal * 0.16;
  const rightElbowXRad = -0.62 - tapSignal * 0.42;
  const rightElbowZRad = 0.22 + tapSignal * 0.28;

  // Subtle counter-balance sway on left arm & torso breathing
  const leftShoulderZRad = 0.12 + Math.sin(t * 1.65 + 1.2) * 0.07;
  const leftElbowZRad = -0.18 - Math.sin(t * 1.65 + 0.7) * 0.09;
  const torsoSwayZRad = Math.sin(t * 1.35) * 0.045 - armTapImpact * 0.035;
  const torsoBobY = Math.sin(t * 2.7) * 0.014 - armTapImpact * 0.022;

  return {
    puppetFrame12,
    steppedTimeSec: Number(t.toFixed(4)),
    eyeState,
    mouthShape,
    headYawRad,
    headTiltZRad,
    torsoSwayZRad,
    torsoBobY,
    rightShoulderXRad,
    rightShoulderZRad,
    rightElbowXRad,
    rightElbowZRad,
    leftShoulderZRad,
    leftElbowZRad,
    armTapImpact,
  };
}

/**
 * Builds the Phase 2 Code-Driven 2D Ligne Claire Puppet Rig mounted inside a hierarchical
 * `THREE.Group` skeleton where every SVG layer is an alpha-tested 3D plane that:
 *  - Casts real cutout silhouette shadows (`customDepthMaterial` with `alphaTest: 0.45`)
 *  - Receives real 3D shadows from the arched window mullions & desk
 *  - Uses cylindrical normal volume shading + golden sunlit rim halation (>0.85 bloom)
 *  - Steps strictly at 12fps ("on 2s") while the camera moves smoothly at 24fps
 */
export function buildLigneClairePuppetRig(
  config: LigneClaireLookDevConfig = DEFAULT_LIGNE_CLAIRE_CONFIG,
  sunDirection = new THREE.Vector3(-0.78, 0.50, -0.37).normalize(),
  onTextureReady?: () => void,
  castId: PuppetCastId = 'monk'
): LigneClairePuppetRig {
  const texturePack: PuppetSvgTexturePack = createHeroPuppetTexturePack(onTextureReady, castId);
  const materialBundles: PuppetLayerMaterialBundle[] = [];
  const geometries: THREE.BufferGeometry[] = [];
  const meshes: THREE.Mesh[] = [];

  const root = new THREE.Group();
  root.name = `phase2_ligne_claire_puppet_root_${castId}`;

  const makeLayerPlane = (
    name: string,
    partKey: PuppetPartKey,
    width: number,
    height: number,
    offsetX: number,
    offsetY: number,
    offsetZ: number,
    parent: THREE.Object3D,
    opts: { curvature?: number; rimBoost?: number; castShadow?: boolean } = {}
  ): THREE.Mesh => {
    const geo = new THREE.PlaneGeometry(width, height, 4, 4);
    geometries.push(geo);

    const bundle = createPuppetLayerMaterialBundle(
      texturePack.textures[partKey],
      {
        curvature: opts.curvature ?? 0.68,
        rimBoost: opts.rimBoost ?? 1.48,
        alphaTest: 0.45,
      },
      config,
      sunDirection
    );
    materialBundles.push(bundle);

    const mesh = new THREE.Mesh(geo, bundle.colorMaterial);
    mesh.name = name;
    mesh.position.set(offsetX, offsetY, offsetZ);
    mesh.castShadow = opts.castShadow ?? true;
    mesh.receiveShadow = true;
    // Crucial: alpha-tested shadow depth material + alpha-tested normal pass material
    mesh.customDepthMaterial = bundle.customDepthMaterial;
    mesh.userData.puppetNormalMaterial = bundle.normalPassMaterial;
    mesh.userData.isAlphaTestedPuppet = true;
    mesh.userData.puppetPartKey = partKey;

    parent.add(mesh);
    meshes.push(mesh);
    return mesh;
  };

  // --- GROUNDED LOWER ROBE COLUMN (y = 0.0 -> 0.84m, anchors character cleanly to floor y=0) ---
  const hipPivot = new THREE.Group();
  hipPivot.name = 'puppet_hip_pivot';
  hipPivot.position.set(0, 0.78, 0);
  root.add(hipPivot);

  // Subtle lower robe skirt grounding behind desk (ensures y=0 grounding even when orbiting low)
  const lowerRobeGeo = new THREE.CylinderGeometry(0.24, 0.34, 0.80, 12);
  geometries.push(lowerRobeGeo);
  const lowerRobeBundle = createPuppetLayerMaterialBundle(
    texturePack.textures.torso,
    { curvature: 0.4, rimBoost: 0.75, alphaTest: 0.1 },
    config,
    sunDirection
  );
  materialBundles.push(lowerRobeBundle);
  const lowerRobe = new THREE.Mesh(lowerRobeGeo, lowerRobeBundle.colorMaterial);
  lowerRobe.name = 'puppet_lower_robe_base';
  lowerRobe.position.set(0, 0.40, -0.02);
  lowerRobe.castShadow = true;
  lowerRobe.receiveShadow = true;
  root.add(lowerRobe);
  meshes.push(lowerRobe);

  // --- TORSO GROUP (Hierarchical Root for Neck & Both Shoulders) ---
  const torsoGroup = new THREE.Group();
  torsoGroup.name = 'puppet_torso_group';
  hipPivot.add(torsoGroup);

  makeLayerPlane('puppet_torso_plane', 'torso', 0.78, 0.84, 0, 0.34, 0.0, torsoGroup, {
    curvature: 0.78,
    rimBoost: 1.55,
  });

  // --- NECK & HEAD GROUP (Layered Head + Protruding +Z Terracotta Nose + 3 Eye States + 4 Mouth Shapes) ---
  const neckPivot = new THREE.Group();
  neckPivot.name = 'puppet_neck_pivot';
  neckPivot.position.set(0, 0.68, 0.025);
  torsoGroup.add(neckPivot);

  const headGroup = new THREE.Group();
  headGroup.name = 'puppet_head_group';
  neckPivot.add(headGroup);

  const headSize = 0.56;
  makeLayerPlane('puppet_head_plane', 'head', headSize, headSize, 0, 0.24, 0.0, headGroup, {
    curvature: 0.82,
    rimBoost: 1.75, // Strong sunlit golden rim along charcoal monk hood!
  });

  // 3 Swappable Eye State Planes (slight +Z offset to eliminate Z-fighting)
  const eyePlanes: Record<PuppetEyeState, THREE.Mesh> = {
    open: makeLayerPlane('puppet_eyes_open', 'eyes_open', headSize, headSize, 0, 0.24, 0.016, headGroup, {
      curvature: 0.42,
      rimBoost: 0.25,
      castShadow: false,
    }),
    half: makeLayerPlane('puppet_eyes_half', 'eyes_half', headSize, headSize, 0, 0.24, 0.016, headGroup, {
      curvature: 0.42,
      rimBoost: 0.25,
      castShadow: false,
    }),
    closed: makeLayerPlane('puppet_eyes_closed', 'eyes_closed', headSize, headSize, 0, 0.24, 0.016, headGroup, {
      curvature: 0.42,
      rimBoost: 0.25,
      castShadow: false,
    }),
  };

  // 4 Swappable Mouth Viseme Planes
  const mouthPlanes: Record<PuppetMouthShape, THREE.Mesh> = {
    closed: makeLayerPlane('puppet_mouth_closed', 'mouth_closed', headSize, headSize, 0, 0.24, 0.018, headGroup, {
      curvature: 0.35,
      rimBoost: 0.2,
      castShadow: false,
    }),
    small_o: makeLayerPlane('puppet_mouth_small_o', 'mouth_small_o', headSize, headSize, 0, 0.24, 0.018, headGroup, {
      curvature: 0.35,
      rimBoost: 0.2,
      castShadow: false,
    }),
    mid_ah: makeLayerPlane('puppet_mouth_mid_ah', 'mouth_mid_ah', headSize, headSize, 0, 0.24, 0.018, headGroup, {
      curvature: 0.35,
      rimBoost: 0.2,
      castShadow: false,
    }),
    wide_ee: makeLayerPlane('puppet_mouth_wide_ee', 'mouth_wide_ee', headSize, headSize, 0, 0.24, 0.018, headGroup, {
      curvature: 0.35,
      rimBoost: 0.2,
      castShadow: false,
    }),
  };

  // Protruding +Z Terracotta Nose Plane (gives authentic Ligne Claire 3D depth parallax during head turns!)
  makeLayerPlane('puppet_terracotta_nose', 'nose', headSize, headSize, 0, 0.24, 0.036, headGroup, {
    curvature: 0.92,
    rimBoost: 1.45,
    castShadow: true,
  });

  // --- LEFT ARTICULATED ARM (Hierarchical Shoulder -> Upper Arm -> Elbow -> Lower Arm) ---
  const leftShoulderPivot = new THREE.Group();
  leftShoulderPivot.name = 'puppet_left_shoulder_pivot';
  leftShoulderPivot.position.set(-0.27, 0.56, 0.03);
  torsoGroup.add(leftShoulderPivot);

  makeLayerPlane('puppet_left_upper_arm', 'leftUpperArm', 0.34, 0.42, 0, -0.15, 0, leftShoulderPivot, {
    curvature: 0.72,
    rimBoost: 1.82, // Sun-facing left shoulder catches bright golden window rim!
  });

  const leftElbowPivot = new THREE.Group();
  leftElbowPivot.name = 'puppet_left_elbow_pivot';
  leftElbowPivot.position.set(0, -0.30, 0.022);
  leftShoulderPivot.add(leftElbowPivot);

  makeLayerPlane('puppet_left_lower_arm', 'leftLowerArm', 0.34, 0.44, 0, -0.17, 0, leftElbowPivot, {
    curvature: 0.68,
    rimBoost: 1.68,
  });

  // --- RIGHT ARTICULATED ARM (Gesturing / Desk-Tapping Arm) ---
  const rightShoulderPivot = new THREE.Group();
  rightShoulderPivot.name = 'puppet_right_shoulder_pivot';
  rightShoulderPivot.position.set(0.27, 0.56, 0.035);
  torsoGroup.add(rightShoulderPivot);

  makeLayerPlane('puppet_right_upper_arm', 'rightUpperArm', 0.34, 0.42, 0, -0.15, 0, rightShoulderPivot, {
    curvature: 0.72,
    rimBoost: 1.25,
  });

  const rightElbowPivot = new THREE.Group();
  rightElbowPivot.name = 'puppet_right_elbow_pivot';
  rightElbowPivot.position.set(0, -0.30, 0.026);
  rightShoulderPivot.add(rightElbowPivot);

  makeLayerPlane('puppet_right_lower_arm', 'rightLowerArm', 0.34, 0.46, 0, -0.18, 0, rightElbowPivot, {
    curvature: 0.68,
    rimBoost: 1.45,
  });

  let lastSnapshot = evaluatePuppet12fpsState(0);

  const applySnapshot = (snap: PuppetPoseSnapshot12fps): void => {
    lastSnapshot = snap;

    // Toggle active Eye State (3 states)
    eyePlanes.open.visible = snap.eyeState === 'open';
    eyePlanes.half.visible = snap.eyeState === 'half';
    eyePlanes.closed.visible = snap.eyeState === 'closed';

    // Toggle active Mouth Viseme (4 shapes)
    mouthPlanes.closed.visible = snap.mouthShape === 'closed';
    mouthPlanes.small_o.visible = snap.mouthShape === 'small_o';
    mouthPlanes.mid_ah.visible = snap.mouthShape === 'mid_ah';
    mouthPlanes.wide_ee.visible = snap.mouthShape === 'wide_ee';

    // Hierarchical bone transforms (stepped cleanly at 12fps)
    torsoGroup.position.y = snap.torsoBobY;
    torsoGroup.rotation.z = snap.torsoSwayZRad;

    neckPivot.rotation.y = snap.headYawRad;
    neckPivot.rotation.z = snap.headTiltZRad;

    rightShoulderPivot.rotation.x = snap.rightShoulderXRad;
    rightShoulderPivot.rotation.z = snap.rightShoulderZRad;
    rightElbowPivot.rotation.x = snap.rightElbowXRad;
    rightElbowPivot.rotation.z = snap.rightElbowZRad;

    leftShoulderPivot.rotation.x = -0.18;
    leftShoulderPivot.rotation.z = snap.leftShoulderZRad;
    leftElbowPivot.rotation.x = -0.32;
    leftElbowPivot.rotation.z = snap.leftElbowZRad;
  };

  applySnapshot(lastSnapshot);

  return {
    castId,
    root,
    hipPivot,
    torsoGroup,
    neckPivot,
    headGroup,
    leftShoulderPivot,
    leftElbowPivot,
    rightShoulderPivot,
    rightElbowPivot,
    meshes,
    get lastSnapshot() {
      return lastSnapshot;
    },
    update(
      timeSec: number,
      cameraPos?: THREE.Vector3,
      audioMouthOverride?: PuppetMouthShape | null
    ): PuppetPoseSnapshot12fps {
      const baseSnap = evaluatePuppet12fpsState(timeSec);
      const snap = audioMouthOverride
        ? { ...baseSnap, mouthShape: audioMouthOverride }
        : baseSnap;
      applySnapshot(snap);

      // Gentle partial Y-tracking toward camera (max ±26°) so layered 2D planes stay dimensional
      // and never go edge-on during the 5s orbit while preserving real 3D perspective parallax!
      if (cameraPos) {
        const dx = cameraPos.x - root.position.x;
        const dz = cameraPos.z - root.position.z;
        const desiredYaw = Math.atan2(dx, dz);
        root.rotation.y = THREE.MathUtils.clamp(desiredYaw * 0.42, -0.45, 0.55);
      }

      return snap;
    },
    syncLookDevConfig(nextConfig: LigneClaireLookDevConfig, nextSunDir: THREE.Vector3) {
      syncLigneClaireCelUniforms(
        materialBundles.map((b) => b.colorMaterial),
        nextConfig,
        nextSunDir
      );
    },
    dispose() {
      for (const g of geometries) g.dispose();
      for (const b of materialBundles) b.dispose();
      texturePack.dispose();
    },
  };
}
