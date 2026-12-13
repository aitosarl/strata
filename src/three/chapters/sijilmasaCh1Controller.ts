import * as THREE from 'three';
import { countProceduralMeshes } from './chapterDisposer';
import { CHAPTER_1_BUILDERS, type ChapterSceneHandle } from './sijilmasa_ch1_scenes';

export const SIJILMASA_CH1_ID = 'sijilmasa-ch1';
export const SIJILMASA_CH1_AUDIO_URL = '/assets/aistudio/sijilmasa_full_vo_e5c68a85.mp3';
export const SIJILMASA_CH1_BG_HEX = 0x080c12;

export interface ChapterShotDescriptor {
  shotIndex: number;
  sceneId: string;
  label: string;
  startSec: number;
  endSec: number;
  bgHex: number;
  fogHex: number;
  fogDensity: number;
}

export interface ChapterRegistration {
  chapterId: string;
  durationSec: number;
  audioUrl: string;
  keyframes: readonly number[];
  specs: ChapterShotDescriptor[];
  builders: Array<(parentScene: THREE.Scene) => ChapterSceneHandle>;
}

/**
 * Dynamically extracts shot metadata (`sceneId`, `label`, `startSec`, `endSec`) directly from
 * `CHAPTER_1_BUILDERS` using a throwaway offscreen scene and immediate UP01 disposal (zero VRAM allocation).
 */
function buildDynamicShotManifest(
  builders: Array<(parentScene: THREE.Scene) => ChapterSceneHandle>
): ChapterShotDescriptor[] {
  const scratchScene = new THREE.Scene();
  const shots: ChapterShotDescriptor[] = [];
  for (let i = 0; i < builders.length; i++) {
    const handle = builders[i](scratchScene);
    const idLower = handle.sceneId.toLowerCase();
    // Subtle per-shot exponential fog tuned to shot scale while keeping deep #080C12 mood
    const fogDensity =
      idLower.includes('macro') || idLower.includes('seal') || idLower.includes('sakk') || idLower.includes('void')
        ? 0.036
        : idLower.includes('horizon') || idLower.includes('route') || idLower.includes('citadel') || idLower.includes('domes') || idLower.includes('gate')
          ? 0.02
          : 0.028;
    shots.push({
      shotIndex: i,
      sceneId: handle.sceneId,
      label: handle.label,
      startSec: handle.startSec,
      endSec: handle.endSec,
      bgHex: SIJILMASA_CH1_BG_HEX,
      fogHex: SIJILMASA_CH1_BG_HEX,
      fogDensity,
    });
    // Strict UP01 immediate cleanup after reading shot descriptor
    handle.dispose();
  }
  return shots;
}

export const SIJILMASA_CH1_SHOTS: ChapterShotDescriptor[] = buildDynamicShotManifest(CHAPTER_1_BUILDERS);

export const SIJILMASA_CH1_DURATION_SEC =
  SIJILMASA_CH1_SHOTS.length > 0
    ? SIJILMASA_CH1_SHOTS[SIJILMASA_CH1_SHOTS.length - 1].endSec
    : 119.6;

export const SIJILMASA_CH1_KEYFRAMES: readonly number[] = SIJILMASA_CH1_SHOTS.map((shot) =>
  Number(((shot.startSec + shot.endSec) * 0.5).toFixed(2))
);

export const REGISTERED_CHAPTERS: Record<string, ChapterRegistration> = {
  [SIJILMASA_CH1_ID]: {
    chapterId: SIJILMASA_CH1_ID,
    durationSec: SIJILMASA_CH1_DURATION_SEC,
    audioUrl: SIJILMASA_CH1_AUDIO_URL,
    keyframes: SIJILMASA_CH1_KEYFRAMES,
    specs: SIJILMASA_CH1_SHOTS,
    builders: CHAPTER_1_BUILDERS,
  },
};

export interface ChapterFrameTelemetry {
  active: boolean;
  chapterId: string | null;
  sceneId: string | null;
  label: string;
  sceneIndex: number;
  shotCount: number;
  title: string;
  shortLabel: string;
  startSec: number;
  endSec: number;
  meshCount: number;
  maxMeshBudget: number;
  bgHex: number;
  fogHex: number;
  fogDensity: number;
}

export type LightingPresetId =
  | 'shot_default'
  | 'chiaroscuro'
  | 'golden_hour'
  | 'moonlit_noir'
  | 'high_key';

export interface StageLightingControls {
  presetId: LightingPresetId;
  /** ACES Filmic renderer toneMappingExposure [0.5 .. 2.2] */
  exposure: number;
  /** Key light intensity multiplier [0 .. 2.5] */
  keyIntensity: number;
  /** Key light azimuth rotation offset in degrees [-180 .. 180] */
  keyAzimuthDeg: number;
  /** Key light elevation offset in degrees [-45 .. 60] */
  keyElevationDeg: number;
  /** Optional hex color override for key light (null = shot native color) */
  keyColorOverride: string | null;
  /** Rim / back light intensity multiplier [0 .. 2.5] */
  rimIntensity: number;
  /** Optional hex color override for rim light (null = shot native color) */
  rimColorOverride: string | null;
  /** Ambient / hemisphere fill intensity multiplier [0 .. 2.5] */
  ambientIntensity: number;
  /** Exponential fog density multiplier [0 .. 2.5] */
  fogMultiplier: number;
  /** Toggle real-time shadow casting */
  shadowsEnabled: boolean;
}

export const DEFAULT_STAGE_LIGHTING_CONTROLS: StageLightingControls = {
  presetId: 'shot_default',
  exposure: 1.08,
  keyIntensity: 1.0,
  keyAzimuthDeg: 0,
  keyElevationDeg: 0,
  keyColorOverride: null,
  rimIntensity: 1.0,
  rimColorOverride: null,
  ambientIntensity: 1.0,
  fogMultiplier: 1.0,
  shadowsEnabled: true,
};

export interface LightingPresetOption {
  id: LightingPresetId;
  label: string;
  swatch: [string, string];
  values: StageLightingControls;
}

export const STAGE_LIGHTING_PRESETS: LightingPresetOption[] = [
  {
    id: 'shot_default',
    label: 'Shot Default',
    swatch: ['#FFB44C', '#4576A8'],
    values: { ...DEFAULT_STAGE_LIGHTING_CONTROLS },
  },
  {
    id: 'chiaroscuro',
    label: 'Chiaroscuro',
    swatch: ['#F09A3E', '#1F3A5F'],
    values: {
      presetId: 'chiaroscuro',
      exposure: 1.02,
      keyIntensity: 1.38,
      keyAzimuthDeg: -22,
      keyElevationDeg: -10,
      keyColorOverride: '#FFA947',
      rimIntensity: 1.45,
      rimColorOverride: '#3E72A8',
      ambientIntensity: 0.45,
      fogMultiplier: 1.25,
      shadowsEnabled: true,
    },
  },
  {
    id: 'golden_hour',
    label: 'Golden Hour',
    swatch: ['#FF9F38', '#FFCE73'],
    values: {
      presetId: 'golden_hour',
      exposure: 1.18,
      keyIntensity: 1.45,
      keyAzimuthDeg: 28,
      keyElevationDeg: -18,
      keyColorOverride: '#FF9838',
      rimIntensity: 1.25,
      rimColorOverride: '#F2C178',
      ambientIntensity: 0.95,
      fogMultiplier: 1.15,
      shadowsEnabled: true,
    },
  },
  {
    id: 'moonlit_noir',
    label: 'Moonlit Noir',
    swatch: ['#6FA8FF', '#192942'],
    values: {
      presetId: 'moonlit_noir',
      exposure: 0.96,
      keyIntensity: 1.15,
      keyAzimuthDeg: -45,
      keyElevationDeg: 14,
      keyColorOverride: '#84B6FF',
      rimIntensity: 1.65,
      rimColorOverride: '#4EE2FF',
      ambientIntensity: 0.65,
      fogMultiplier: 1.45,
      shadowsEnabled: true,
    },
  },
  {
    id: 'high_key',
    label: 'Studio Fill',
    swatch: ['#FFF2DC', '#9DBAD8'],
    values: {
      presetId: 'high_key',
      exposure: 1.28,
      keyIntensity: 1.2,
      keyAzimuthDeg: 12,
      keyElevationDeg: 18,
      keyColorOverride: '#FFF1D9',
      rimIntensity: 0.9,
      rimColorOverride: '#9BC0E6',
      ambientIntensity: 1.75,
      fogMultiplier: 0.45,
      shadowsEnabled: true,
    },
  },
];

export interface ChapterLookDevModifiers {
  freeLookOrbit: boolean;
  /** Existing Look-Dev Ph Key Intensity slider (default 1.18). */
  keyIntensity?: number;
  /** Existing Look-Dev Ph Shadow Strength slider (default 0.72). */
  shadowStrength?: number;
  /** Existing Look-Dev Ph Rim Intensity slider (default 0.92). */
  rimIntensity?: number;
  /** Existing Look-Dev Ph Light Shafts intensity slider (default 0.85). */
  lightShaftIntensity?: number;
  /** Dedicated Look-Dev Ph Stage Light Controls (intensity, angle, tint, ambient, fog, shadows). */
  lighting?: StageLightingControls;
}

const MAX_CHAPTER_FOV_DEG = 52;
const BASE_LOOKDEV_KEY = 1.18;
const BASE_LOOKDEV_SHADOW = 0.72;
const BASE_LOOKDEV_RIM = 0.92;
const BASE_LOOKDEV_LIGHT_SHAFT = 0.85;
const _scratchSpherical = new THREE.Spherical();
const _scratchLightPos = new THREE.Vector3();

/** Resolves the active shot index strictly where startSec <= t < endSec (clamping out-of-range times cleanly). */
export function resolveChapterSceneIndex(
  specs: ReadonlyArray<{ startSec: number; endSec: number }>,
  timeSec: number
): number {
  if (specs.length === 0) return -1;
  if (timeSec <= specs[0].startSec) return 0;
  for (let i = 0; i < specs.length; i++) {
    if (timeSec >= specs[i].startSec && timeSec < specs[i].endSec) {
      return i;
    }
  }
  return specs.length - 1;
}

/**
 * Strict UP01 Chapter Shot Orchestrator for Look-Dev Ph.
 * Mounts ONLY the single active shot (`SH01`–`SH24`) for timestamp `t`,
 * immediately calling `activeScene.dispose()` before mounting the next shot
 * whenever `activeShot.sceneId !== nextShot.sceneId` so WebGL memory stays flat.
 */
export class ChapterSceneController {
  private readonly parentScene: THREE.Scene;
  private activeChapterId: string | null = null;
  private activeSceneIndex = -1;
  private activeScene: ChapterSceneHandle | null = null;
  private activeMeshCount = 0;
  private baseLightIntensities = new WeakMap<THREE.Light, number>();
  private baseLightPositions = new WeakMap<THREE.Light, THREE.Vector3>();
  private baseLightColors = new WeakMap<THREE.Light, THREE.Color>();
  private baseLightCastShadow = new WeakMap<THREE.Light, boolean>();
  private readonly bgColor = new THREE.Color(SIJILMASA_CH1_BG_HEX);
  private readonly fog = new THREE.FogExp2(SIJILMASA_CH1_BG_HEX, 0.028);

  constructor(parentScene: THREE.Scene) {
    this.parentScene = parentScene;
  }

  public isChapterRegistered(chapterId?: string | null): boolean {
    return Boolean(chapterId && REGISTERED_CHAPTERS[chapterId]);
  }

  /** Immediately disposes any mounted chapter shot and clears WebGL resources. */
  public unload(): void {
    if (this.activeScene) {
      this.activeScene.dispose();
      this.activeScene = null;
    }
    this.activeChapterId = null;
    this.activeSceneIndex = -1;
    this.activeMeshCount = 0;
  }

  /**
   * Synchronizes the mounted procedural shot to exact deterministic timestamp `timeSec`.
   * Enforces `#080C12` background, subtle per-shot `FogExp2`, and immediate UP01 disposal on shot cuts.
   */
  public syncAtTime(
    chapterId: string,
    timeSec: number,
    camera: THREE.PerspectiveCamera,
    mods: ChapterLookDevModifiers
  ): { telemetry: ChapterFrameTelemetry; isCutFrame: boolean } {
    const reg = REGISTERED_CHAPTERS[chapterId];
    if (!reg || reg.specs.length === 0) {
      this.unload();
      return { telemetry: this.getTelemetry(), isCutFrame: false };
    }

    const clampedT = Math.max(0, Math.min(reg.durationSec, timeSec));
    const targetIndex = resolveChapterSceneIndex(reg.specs, clampedT);
    const targetSpec = reg.specs[targetIndex] ?? reg.specs[0];
    let isCutFrame = false;

    // On chapter switch or shot cut (`activeShot.sceneId !== nextShot.sceneId`):
    // call `activeShot.dispose()` immediately BEFORE mounting the next shot.
    if (
      this.activeChapterId !== chapterId ||
      !this.activeScene ||
      this.activeScene.sceneId !== targetSpec.sceneId
    ) {
      isCutFrame = true;
      if (this.activeScene) {
        this.activeScene.dispose();
        this.activeScene = null;
      }

      const builder = reg.builders[targetIndex];
      if (builder) {
        this.activeScene = builder(this.parentScene);
        this.activeChapterId = chapterId;
        this.activeSceneIndex = targetIndex;
        this.activeMeshCount = countProceduralMeshes(this.activeScene.root);

        // Snapshot baseline light transforms, colors & intensities so Light Controls modulate cleanly without drift
        this.activeScene.root.traverse((obj) => {
          if (obj instanceof THREE.Light) {
            this.baseLightIntensities.set(obj, obj.intensity);
            this.baseLightPositions.set(obj, obj.position.clone());
            this.baseLightColors.set(obj, obj.color.clone());
            this.baseLightCastShadow.set(obj, obj.castShadow);
          }
        });

        console.info(
          `[Look-Dev Ph] Mounted ${this.activeScene.sceneId} (${this.activeScene.label}, ${this.activeScene.startSec.toFixed(2)}s-${this.activeScene.endSec.toFixed(2)}s, t=${clampedT.toFixed(2)}s, meshes=${this.activeMeshCount})`
        );
      }
    }

    const spec = reg.specs[this.activeSceneIndex] ?? targetSpec;
    const lc = mods.lighting ?? DEFAULT_STAGE_LIGHTING_CONTROLS;

    if (this.activeScene) {
      if (mods.freeLookOrbit) {
        const scratchCam = camera.clone();
        this.activeScene.update(clampedT, scratchCam);
      } else {
        this.activeScene.update(clampedT, camera);
        if (camera.fov > MAX_CHAPTER_FOV_DEG) {
          camera.fov = MAX_CHAPTER_FOV_DEG;
          camera.updateProjectionMatrix();
        }
      }

      // Combine Look-Dev Cel sliders + dedicated Stage Light Controls cleanly
      const celKeyMul =
        typeof mods.keyIntensity === 'number'
          ? Math.max(0.2, Math.min(2.4, mods.keyIntensity / BASE_LOOKDEV_KEY))
          : 1.0;
      const celFillMul =
        typeof mods.shadowStrength === 'number'
          ? Math.max(0.35, Math.min(1.85, 1.0 + (BASE_LOOKDEV_SHADOW - mods.shadowStrength) * 0.9))
          : 1.0;
      const celRimMul =
        typeof mods.rimIntensity === 'number'
          ? Math.max(0.2, Math.min(2.2, mods.rimIntensity / BASE_LOOKDEV_RIM))
          : 1.0;

      const keyMul = celKeyMul * lc.keyIntensity;
      const fillMul = celFillMul * lc.ambientIntensity;
      const rimMul = celRimMul * lc.rimIntensity;
      const shaftMul =
        typeof mods.lightShaftIntensity === 'number'
          ? Math.max(0, Math.min(2.5, mods.lightShaftIntensity / BASE_LOOKDEV_LIGHT_SHAFT))
          : 1.0;

      const azRad = THREE.MathUtils.degToRad(lc.keyAzimuthDeg);
      const elRad = THREE.MathUtils.degToRad(lc.keyElevationDeg);
      const hasAngleOffset = Math.abs(azRad) > 1e-4 || Math.abs(elRad) > 1e-4;

      this.activeScene.root.traverse((obj) => {
        if (obj instanceof THREE.Light) {
          const baseInt = obj.userData?.dynamicIntensity
            ? obj.intensity
            : (this.baseLightIntensities.get(obj) ?? obj.intensity);
          const basePos = this.baseLightPositions.get(obj);
          const baseCol = this.baseLightColors.get(obj);
          const baseShadow = this.baseLightCastShadow.get(obj) ?? obj.castShadow;
          const role = obj.userData?.lightRole as string | undefined;

          if (obj instanceof THREE.HemisphereLight || obj instanceof THREE.AmbientLight) {
            obj.intensity = baseInt * fillMul;
            if (baseCol) obj.color.copy(baseCol);
          } else if (role === 'rim') {
            obj.intensity = baseInt * rimMul;
            if (lc.rimColorOverride) {
              obj.color.set(lc.rimColorOverride);
            } else if (baseCol) {
              obj.color.copy(baseCol);
            }
          } else if (role === 'bounce') {
            obj.intensity = baseInt * (0.5 * keyMul + 0.5 * rimMul);
            if (baseCol) obj.color.copy(baseCol);
          } else if (obj instanceof THREE.PointLight) {
            obj.intensity = baseInt * (0.55 * keyMul + 0.45 * rimMul);
            if (lc.keyColorOverride) {
              obj.color.set(lc.keyColorOverride);
            } else if (baseCol) {
              obj.color.copy(baseCol);
            }
          } else {
            // Primary key DirectionalLight / SpotLight
            obj.intensity = baseInt * keyMul;
            obj.castShadow = lc.shadowsEnabled ? baseShadow : false;
            if (lc.keyColorOverride) {
              obj.color.set(lc.keyColorOverride);
            } else if (baseCol) {
              obj.color.copy(baseCol);
            }
            if (basePos) {
              if (hasAngleOffset) {
                _scratchLightPos.copy(basePos);
                _scratchSpherical.setFromVector3(_scratchLightPos);
                _scratchSpherical.theta += azRad;
                _scratchSpherical.phi = THREE.MathUtils.clamp(
                  _scratchSpherical.phi - elRad,
                  0.08,
                  Math.PI * 0.49
                );
                obj.position.setFromSpherical(_scratchSpherical);
              } else {
                obj.position.copy(basePos);
              }
            }
          }
        } else if (obj instanceof THREE.Mesh && obj.userData?.isChapterLightShaft) {
          const mat = obj.material as THREE.MeshBasicMaterial;
          if (mat && typeof mat.opacity === 'number') {
            const baseOpacity =
              typeof obj.userData.frameOpacity === 'number'
                ? obj.userData.frameOpacity
                : typeof obj.userData.baseOpacity === 'number'
                  ? obj.userData.baseOpacity
                  : mat.opacity;
            mat.opacity = Math.max(0, Math.min(0.85, baseOpacity * shaftMul));
            obj.visible = shaftMul > 0.01;
          }
        }
      });
    }

    // Enforce deep dark #080C12 background + subtle per-shot FogExp2 scaled by Fog control
    this.bgColor.setHex(spec.bgHex);
    this.parentScene.background = this.bgColor;
    const effectiveFogDensity = Math.max(0, spec.fogDensity * lc.fogMultiplier);
    if (effectiveFogDensity > 0.0005) {
      this.fog.color.setHex(spec.fogHex);
      this.fog.density = effectiveFogDensity;
      this.parentScene.fog = this.fog;
    } else {
      this.parentScene.fog = null;
    }

    return { telemetry: this.getTelemetry(), isCutFrame };
  }

  public getTelemetry(): ChapterFrameTelemetry {
    const reg = this.activeChapterId ? REGISTERED_CHAPTERS[this.activeChapterId] : null;
    const spec =
      reg && this.activeSceneIndex >= 0 ? reg.specs[this.activeSceneIndex] : null;
    const shotLabel = this.activeScene?.label ?? spec?.label ?? '';
    return {
      active: Boolean(this.activeScene && spec),
      chapterId: this.activeChapterId,
      sceneId: this.activeScene?.sceneId ?? null,
      label: shotLabel,
      sceneIndex: this.activeSceneIndex,
      shotCount: reg?.specs.length ?? 0,
      title: shotLabel ? `${shotLabel} (${this.activeScene?.sceneId ?? ''})` : '',
      shortLabel: shotLabel,
      startSec: this.activeScene?.startSec ?? spec?.startSec ?? 0,
      endSec: this.activeScene?.endSec ?? spec?.endSec ?? 0,
      meshCount: this.activeMeshCount,
      maxMeshBudget: 35,
      bgHex: spec?.bgHex ?? SIJILMASA_CH1_BG_HEX,
      fogHex: spec?.fogHex ?? SIJILMASA_CH1_BG_HEX,
      fogDensity: spec?.fogDensity ?? 0.028,
    };
  }

  public dispose(): void {
    this.unload();
  }
}
