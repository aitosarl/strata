import * as THREE from 'three';
import {
  createLigneClaireCelMaterial,
  syncLigneClaireCelUniforms,
  type LigneClaireLookDevConfig,
} from '../ligneClaireCelShader';
import {
  NANNUFLAY_DUOTONE_PRESETS,
  type NannuflayDuotoneMoodId,
} from '../sobelInkPass';
import {
  evaluateCubicBezier,
  mulberry32,
  solveDualAspectFraming,
  type AspectFormat,
  type DualAspectFramingSolution,
} from '../cinemaFramingRig';
import { getFlowAssetUrl, type FlowScenePack } from '../../api/flowPackClient';

export const SIJILMASA_DLS60_DURATION_SEC = 83.0;
export const SIJILMASA_DLS60_ANIM_FPS = 12; // Authentic Nànnuflày 12fps stepped cadence
export const SIJILMASA_DLS60_TRANSPORT_FPS = 24; // 24fps transport stepping on 2s
export const SIJILMASA_DLS60_TOTAL_FRAMES = Math.round(
  SIJILMASA_DLS60_DURATION_SEC * SIJILMASA_DLS60_TRANSPORT_FPS
); // 1992 frames

export type SijilmasaSetId = 'set1_desert' | 'set2_mint' | 'set3_gate' | 'set4_trench';
export type ActiveDuotoneMood = Exclude<NannuflayDuotoneMoodId, 'none'>;

export type ShotCameraMoveType =
  | 'push_in'
  | 'pull_out'
  | 'orbit_left'
  | 'orbit_right'
  | 'tilt_down'
  | 'crane_up'
  | 'locked';

export type ShotTransitionInType =
  | 'hard_cut'
  | 'whip_pan'
  | 'cross_dissolve'
  | 'flash_cut';

export interface ShotCameraOverride {
  cameraMove: ShotCameraMoveType;
  moveSpeed: number; // 0.0..2.0
  transitionIn: ShotTransitionInType;
}

export type ShotOverrideMap = Record<string, Partial<ShotCameraOverride>>;

export interface SijilmasaCameraDynamics {
  /** Cut-entry exponential ease-out punch & optical settle strength (0..2, default 1.0). */
  cameraPunch: number;
  /** Physical trauma shake intensity on hammer hit, hard crimson cut & wall collapse (0..2, default 1.0). */
  shakeIntensity: number;
}

export const DEFAULT_SIJILMASA_CAMERA_DYNAMICS: SijilmasaCameraDynamics = {
  cameraPunch: 1.0,
  shakeIntensity: 1.0,
};

export const SHOT_CAMERA_MOVE_OPTIONS: Array<{ id: ShotCameraMoveType; label: string }> = [
  { id: 'push_in', label: 'Push In' },
  { id: 'pull_out', label: 'Pull Out' },
  { id: 'orbit_left', label: 'Orbit Left' },
  { id: 'orbit_right', label: 'Orbit Right' },
  { id: 'tilt_down', label: 'Tilt Down' },
  { id: 'crane_up', label: 'Crane Up' },
  { id: 'locked', label: 'Locked' },
];

export const SHOT_TRANSITION_OPTIONS: Array<{ id: ShotTransitionInType; label: string }> = [
  { id: 'hard_cut', label: 'Hard Cut' },
  { id: 'whip_pan', label: 'Whip Pan' },
  { id: 'cross_dissolve', label: 'Cross-Dissolve (0.3s)' },
  { id: 'flash_cut', label: 'Flash Cut' },
];

export const SHOT_TRANSITION_DURATIONS_SEC: Record<ShotTransitionInType, number> = {
  hard_cut: 0.0,
  whip_pan: 0.28,
  cross_dissolve: 0.3,
  flash_cut: 0.26,
};

export const SHOT_TRANSITION_SHADER_MODE: Record<ShotTransitionInType, 0 | 1 | 2 | 3> = {
  hard_cut: 0,
  whip_pan: 1,
  cross_dissolve: 2,
  flash_cut: 3,
};

export type SijilmasaLensClass = 'macro' | 'mid' | 'wide_monumental';

export interface SijilmasaShotSpec {
  index: number; // 1..19
  id: string;
  label: string;
  setId: SijilmasaSetId;
  mood: ActiveDuotoneMood;
  lensClass: SijilmasaLensClass;
  startSec: number;
  endSec: number;
  /** Authored physical camera anchor (low ground-skimming, macro telephoto, or high crane). */
  anchorPos: [number, number, number];
  anchorTarget: [number, number, number];
  /** Dynamic focal-length vertical FOV: 28°–32° macro telephoto, 50°–58° mid, 62°–70° monumental wide. */
  baseFov: number;
  subjectTarget: [number, number, number];
  subjectRadius: number;
  defaultCameraMove: ShotCameraMoveType;
  defaultMoveSpeed: number;
  defaultTransitionIn: ShotTransitionInType;
  speedRamp: [number, number, number, number];
  /** Handheld micro-breath multiplier (sin(t * 1.7) * 0.04) on character/revolt/tactile shots. */
  handheldBreath: number;
  /** Lateral/crane foreground parallax sweep strength (0.6..1.5). */
  parallaxSweep: number;
  voCueArabic: string;
  voCueEnglish: string;
}

/**
 * 19-Shot Physical Cinema Cut List (0.0s -> 83.0s, 3.0s–5.5s cuts).
 * Pairs telephoto macros (28°–32°) against extreme low-angle & steep high-crane wides (62°–70°).
 */
export const SIJILMASA_DLS60_SHOTS: SijilmasaShotSpec[] = [
  // --- SET 1: 0.0–18.5s | COBALT DAWN ---
  {
    index: 1,
    id: 's01_gold_stack_180kg',
    label: '01 · 180kg Gold Stack & Weights',
    setId: 'set1_desert',
    mood: 'cobalt_dawn',
    lensClass: 'macro',
    startSec: 0.0,
    endSec: 3.5,
    anchorPos: [-0.92, 1.98, 5.25],
    anchorTarget: [0.0, 1.32, 0.0],
    baseFov: 30, // Macro telephoto
    subjectTarget: [0.0, 1.32, 0.0],
    subjectRadius: 1.25,
    defaultCameraMove: 'push_in',
    defaultMoveSpeed: 1.15,
    defaultTransitionIn: 'hard_cut',
    speedRamp: [0.16, 0.02, 0.28, 1.0],
    handheldBreath: 0.35,
    parallaxSweep: 0.85,
    voCueArabic: '180 كيلوغرام من الذهب الخالص... ثروةٌ لا تُحمل في قافلة واحدة.',
    voCueEnglish: '0.0–3.5s · 30° macro telephoto push on 180kg gold ingots & swaying brass balance.',
  },
  {
    index: 2,
    id: 's02_sleeve_folding_sakk',
    label: '02 · Merchant Folding صكّ',
    setId: 'set1_desert',
    mood: 'cobalt_dawn',
    lensClass: 'macro',
    startSec: 3.5,
    endSec: 7.5,
    anchorPos: [0.88, 2.22, 5.05],
    anchorTarget: [0.0, 1.46, 0.0],
    baseFov: 29, // Macro telephoto insert
    subjectTarget: [0.0, 1.46, 0.0],
    subjectRadius: 1.18,
    defaultCameraMove: 'orbit_left',
    defaultMoveSpeed: 1.05,
    defaultTransitionIn: 'cross_dissolve',
    speedRamp: [0.18, 0.04, 0.34, 1.0],
    handheldBreath: 0.85,
    parallaxSweep: 0.9,
    voCueArabic: 'طوى التاجرُ ورقةً صغيرةً... وكتب عليها أوّل «صكّ» ماليّ في التاريخ.',
    voCueEnglish: '3.5–7.5s · 29° tight telephoto insert of merchant sleeve folding the Sakk (صكّ) note.',
  },
  {
    index: 3,
    id: 's03_sahara_lone_traveler',
    label: '03 · Wide Sahara · Lone Traveler',
    setId: 'set1_desert',
    mood: 'cobalt_dawn',
    lensClass: 'wide_monumental',
    startSec: 7.5,
    endSec: 12.5,
    anchorPos: [-4.8, 11.8, 9.8], // Steep high crane looking down across vast Sahara dunes
    anchorTarget: [0.4, 1.35, -3.5],
    baseFov: 68, // Monumental wide-angle
    subjectTarget: [0.4, 1.35, -3.5],
    subjectRadius: 4.5,
    defaultCameraMove: 'orbit_right',
    defaultMoveSpeed: 1.05,
    defaultTransitionIn: 'hard_cut',
    speedRamp: [0.14, 0.04, 0.62, 0.98],
    handheldBreath: 0.0,
    parallaxSweep: 1.35,
    voCueArabic: 'مسافرٌ وحيد يقطع 1600 كيلومتر من الرمال... حاملاً صكّاً يساوي جبلاً من الذهب.',
    voCueEnglish: '7.5–12.5s · 68° steep high-crane Sahara wide dwarfing the tiny lone traveler.',
  },
  {
    index: 4,
    id: 's04_caravan_desert_well',
    label: '04 · Caravan & Desert Well',
    setId: 'set1_desert',
    mood: 'cobalt_dawn',
    lensClass: 'mid',
    startSec: 12.5,
    endSec: 18.5,
    anchorPos: [-3.1, 0.88, 6.9], // Low ground-skimming sand angle sweeping past dune crest
    anchorTarget: [1.5, 2.05, -3.7],
    baseFov: 56,
    subjectTarget: [1.5, 2.05, -3.7],
    subjectRadius: 3.4,
    defaultCameraMove: 'push_in',
    defaultMoveSpeed: 1.0,
    defaultTransitionIn: 'cross_dissolve',
    speedRamp: [0.18, 0.05, 0.64, 0.96],
    handheldBreath: 0.7,
    parallaxSweep: 1.25,
    voCueArabic: 'وعند بئر الصحراء الوحيد... تقترب قوافل الذهب على إيقاع الريح.',
    voCueEnglish: '12.5–18.5s · Low ground-skimming caravan sweep toward the stone desert well.',
  },

  // --- SET 2: 18.5–32.5s | OCHRE HEAT ---
  {
    index: 5,
    id: 's05_mint_molten_pour',
    label: '05 · Mint Molten Gold Pour',
    setId: 'set2_mint',
    mood: 'ochre_heat',
    lensClass: 'macro',
    startSec: 18.5,
    endSec: 23.0,
    anchorPos: [1.62, 2.32, 5.75],
    anchorTarget: [0.0, 1.44, 0.0],
    baseFov: 31, // Macro telephoto
    subjectTarget: [0.0, 1.44, 0.0],
    subjectRadius: 1.45,
    defaultCameraMove: 'push_in',
    defaultMoveSpeed: 1.2,
    defaultTransitionIn: 'whip_pan',
    speedRamp: [0.16, 0.03, 0.3, 1.0],
    handheldBreath: 0.45,
    parallaxSweep: 0.95,
    voCueArabic: 'في دار السكّة بسجلماسة... يُصهر الذهب الخالص في قوالب الطين.',
    voCueEnglish: '18.5–23.0s · 31° telephoto push on glowing molten gold pouring into ceramic mould.',
  },
  {
    index: 6,
    id: 's06_hammer_stamp_dinar',
    label: '06 · Hammer Strike · 4.25g Dinar',
    setId: 'set2_mint',
    mood: 'ochre_heat',
    lensClass: 'macro',
    startSec: 23.0,
    endSec: 28.5,
    anchorPos: [-1.24, 2.02, 5.45],
    anchorTarget: [0.0, 1.46, 0.0],
    baseFov: 28, // Ultra-tight macro telephoto + impact hit at 23.0s
    subjectTarget: [0.0, 1.46, 0.0],
    subjectRadius: 1.32,
    defaultCameraMove: 'orbit_left',
    defaultMoveSpeed: 1.1,
    defaultTransitionIn: 'flash_cut',
    speedRamp: [0.14, 0.02, 0.28, 1.0],
    handheldBreath: 0.75,
    parallaxSweep: 0.9,
    voCueArabic: 'بضربة مطرقةٍ واحدة... يُسكّ دينارٌ وزنه 4.25 غرام ويُختم في السجلّ.',
    voCueEnglish: '23.0–28.5s · 28° macro telephoto hammer impact stamping 4.25g dinar + wax ledger seal.',
  },
  {
    index: 7,
    id: 's07_shadow_over_dinar',
    label: '07 · Shadow Creeping Over Dinar',
    setId: 'set2_mint',
    mood: 'ochre_heat',
    lensClass: 'macro',
    startSec: 28.5,
    endSec: 32.5,
    anchorPos: [0.28, 1.98, 4.95],
    anchorTarget: [0.0, 1.62, -0.05],
    baseFov: 30, // Intimate compressed telephoto
    subjectTarget: [0.0, 1.62, -0.05],
    subjectRadius: 1.12,
    defaultCameraMove: 'push_in',
    defaultMoveSpeed: 1.2,
    defaultTransitionIn: 'hard_cut',
    speedRamp: [0.2, 0.03, 0.58, 1.0],
    handheldBreath: 0.5,
    parallaxSweep: 0.8,
    voCueArabic: 'خدعةٌ عبقريةٌ... لكنّ أهلَها انقلبوا عليها.',
    voCueEnglish: '28.5–32.5s · 30° tight telephoto eclipse shadow creeping over the gold dinar.',
  },

  // --- SET 3: 32.5–65.0s | CRIMSON DUSK (32.5–54.5s) -> OCHRE HEAT (54.5–65.0s) ---
  {
    index: 8,
    id: 's08_caravan_veers_east',
    label: '08 · Caravan Veering to Timbuktu',
    setId: 'set3_gate',
    mood: 'crimson_dusk',
    lensClass: 'wide_monumental',
    startSec: 32.5,
    endSec: 35.5,
    anchorPos: [-4.8, 12.6, 9.4], // Steep high crane looking down on fleeing caravan (32.5s hard-cut shock)
    anchorTarget: [1.5, 1.15, -1.6],
    baseFov: 64,
    subjectTarget: [1.5, 1.15, -1.6],
    subjectRadius: 4.5,
    defaultCameraMove: 'orbit_right',
    defaultMoveSpeed: 1.15,
    defaultTransitionIn: 'hard_cut',
    speedRamp: [0.12, 0.02, 0.32, 1.0],
    handheldBreath: 0.45,
    parallaxSweep: 1.3,
    voCueArabic: 'بدأت قوافل الذهب تنحرف شرقاً... تاركةً سجلماسة نحو تمبكتو.',
    voCueEnglish: '32.5–35.5s · Hard Cut Impact: 64° steep crane over caravan veering east to Timbuktu.',
  },
  {
    index: 9,
    id: 's09_empty_triple_gate',
    label: '09 · Empty Triple-Arch Gate',
    setId: 'set3_gate',
    mood: 'crimson_dusk',
    lensClass: 'wide_monumental',
    startSec: 35.5,
    endSec: 39.0,
    anchorPos: [0.55, 0.72, 9.4], // Extreme low ground angle looking up at towering triple arches
    anchorTarget: [0.0, 4.55, 0.0],
    baseFov: 66, // Monumental wide-angle
    subjectTarget: [0.0, 4.1, 0.0],
    subjectRadius: 4.8,
    defaultCameraMove: 'push_in',
    defaultMoveSpeed: 1.0,
    defaultTransitionIn: 'hard_cut',
    speedRamp: [0.16, 0.03, 0.52, 0.98],
    handheldBreath: 0.3,
    parallaxSweep: 1.25,
    voCueArabic: 'فأصبحت بوابات سجلماسة الثلاث صامتةً تحت غسقٍ قرمزيٍّ ثقيل.',
    voCueEnglish: '35.5–39.0s · 66° worm’s-eye wide pushing up toward the towering blood-red triple gate.',
  },
  {
    index: 10,
    id: 's10_citizens_pulling_ropes',
    label: '10 · Citizens Pulling Wall Ropes',
    setId: 'set3_gate',
    mood: 'crimson_dusk',
    lensClass: 'wide_monumental',
    startSec: 39.0,
    endSec: 44.0,
    anchorPos: [3.6, 0.62, 7.5], // Extreme low revolt angle right beside citizens hauling taut ropes
    anchorTarget: [0.0, 4.25, 0.35],
    baseFov: 68, // Monumental wide-angle revolt
    subjectTarget: [0.0, 3.8, 0.35],
    subjectRadius: 4.2,
    defaultCameraMove: 'orbit_left',
    defaultMoveSpeed: 1.1,
    defaultTransitionIn: 'whip_pan',
    speedRamp: [0.18, 0.04, 0.56, 0.98],
    handheldBreath: 1.35, // Visceral revolt handheld breath
    parallaxSweep: 1.35,
    voCueArabic: 'مدّ السكّان الحبال نحو الأسوار الطينيّة الشاهقة... وبدؤوا يشدّونها بأيديهم.',
    voCueEnglish: '39.0–44.0s · 68° extreme low-angle handheld revolt sweeping past rope-pulling citizens.',
  },
  {
    index: 11,
    id: 's11_3d_wall_collapse',
    label: '11 · 3D Wall Collapse in Dust',
    setId: 'set3_gate',
    mood: 'crimson_dusk',
    lensClass: 'wide_monumental',
    startSec: 44.0,
    endSec: 48.5,
    anchorPos: [-3.9, 0.82, 7.4], // Extreme low angle as 36 massive blocks rain down (44.0–46.5s quake)
    anchorTarget: [0.0, 3.6, 0.0],
    baseFov: 64,
    subjectTarget: [0.0, 3.1, 0.0],
    subjectRadius: 4.4,
    defaultCameraMove: 'tilt_down',
    defaultMoveSpeed: 1.2,
    defaultTransitionIn: 'flash_cut',
    speedRamp: [0.15, 0.02, 0.38, 1.0],
    handheldBreath: 1.45,
    parallaxSweep: 1.3,
    voCueArabic: 'انهارت الأسوار العتيقة كتلًا من ترابٍ وغبارٍ أحمر!',
    voCueEnglish: '44.0–48.5s · 64° seismic low-angle wall collapse with damped trauma shake.',
  },
  {
    index: 12,
    id: 's12_1818_siege_ridge',
    label: '12 · 1818 Siege Ridge & Smoke',
    setId: 'set3_gate',
    mood: 'crimson_dusk',
    lensClass: 'mid',
    startSec: 48.5,
    endSec: 51.5,
    anchorPos: [2.8, 1.08, 8.4], // Low heroic ridge view looking up at lances & crimson smoke
    anchorTarget: [0.0, 3.9, -2.9],
    baseFov: 54,
    subjectTarget: [0.0, 3.7, -2.9],
    subjectRadius: 4.1,
    defaultCameraMove: 'pull_out',
    defaultMoveSpeed: 1.0,
    defaultTransitionIn: 'hard_cut',
    speedRamp: [0.18, 0.04, 0.56, 0.98],
    handheldBreath: 0.95,
    parallaxSweep: 1.1,
    voCueArabic: 'وفي عام 1818... جاء الحصارُ الأخير ليُطفئ ما تبقّى من سجلماسة.',
    voCueEnglish: '48.5–51.5s · Low-angle 1818 siege silhouettes on desert ridge with rising smoke.',
  },
  {
    index: 13,
    id: 's13_cracked_gate_dunes',
    label: '13 · Cracked Gate Half-Buried',
    setId: 'set3_gate',
    mood: 'crimson_dusk',
    lensClass: 'mid',
    startSec: 51.5,
    endSec: 54.5,
    anchorPos: [-3.2, 2.2, 9.2],
    anchorTarget: [0.0, 2.85, -0.5],
    baseFov: 60,
    subjectTarget: [0.0, 2.85, -0.5],
    subjectRadius: 4.6,
    defaultCameraMove: 'crane_up',
    defaultMoveSpeed: 1.15,
    defaultTransitionIn: 'cross_dissolve',
    speedRamp: [0.16, 0.05, 0.65, 0.96],
    handheldBreath: 0.0,
    parallaxSweep: 1.2,
    voCueArabic: 'وبقيت البوابات المتصدّعة نصفَ مدفونةٍ تحت زحف الكثبان.',
    voCueEnglish: '51.5–54.5s · Rising crane sweep over the cracked triple-arch gate half-swallowed by dunes.',
  },
  {
    index: 14,
    id: 's14_mud_houses_courtyard',
    label: '14 · Mud Houses Over Mosque',
    setId: 'set3_gate',
    mood: 'ochre_heat',
    lensClass: 'mid',
    startSec: 54.5,
    endSec: 60.0,
    anchorPos: [4.4, 9.8, 9.2], // High architectural crane sweeping across rising mud houses
    anchorTarget: [0.0, 2.65, -2.2],
    baseFov: 60,
    subjectTarget: [0.0, 2.65, -2.2],
    subjectRadius: 4.5,
    defaultCameraMove: 'orbit_left',
    defaultMoveSpeed: 1.0,
    defaultTransitionIn: 'cross_dissolve',
    speedRamp: [0.18, 0.05, 0.64, 0.98],
    handheldBreath: 0.0,
    parallaxSweep: 1.25,
    voCueArabic: 'ومع العقود... ارتفعت بيوت الطين فوق صحن المسجد القديم.',
    voCueEnglish: '54.5–60.0s · High crane orbit over vernacular mud houses rising on the buried courtyard.',
  },
  {
    index: 15,
    id: 's15_sand_quarry_rubbish',
    label: '15 · Sand Quarry & Rubbish Mound',
    setId: 'set3_gate',
    mood: 'ochre_heat',
    lensClass: 'mid',
    startSec: 60.0,
    endSec: 65.0,
    anchorPos: [-3.5, 9.4, 8.9], // Steep crane pull-out revealing quarry spoil mounds
    anchorTarget: [0.2, 2.3, -1.2],
    baseFov: 58,
    subjectTarget: [0.2, 2.3, -1.2],
    subjectRadius: 4.4,
    defaultCameraMove: 'pull_out',
    defaultMoveSpeed: 1.05,
    defaultTransitionIn: 'hard_cut',
    speedRamp: [0.18, 0.04, 0.68, 0.98],
    handheldBreath: 0.0,
    parallaxSweep: 1.2,
    voCueArabic: 'وتحوّل قلب الإمبراطورية الذهبية إلى مقلع رمالٍ ومكبّ نفايات.',
    voCueEnglish: '60.0–65.0s · High crane pull-out revealing terraced sand quarry cuts & spoil mounds.',
  },

  // --- SET 4: 65.0–83.0s | NIGHT CAMPFIRE ---
  {
    index: 16,
    id: 's16_underground_99pct_cutaway',
    label: '16 · Cross-Section: 1% vs 99% Buried',
    setId: 'set4_trench',
    mood: 'night_campfire',
    lensClass: 'wide_monumental',
    startSec: 65.0,
    endSec: 69.5,
    anchorPos: [0.0, 4.4, 8.6], // Wide vertical crane descending from 1% surface tip into 99% buried city
    anchorTarget: [0.0, 0.65, -1.2],
    baseFov: 65, // Monumental wide-angle architectural cutaway
    subjectTarget: [0.0, 0.65, -1.2],
    subjectRadius: 4.5,
    defaultCameraMove: 'tilt_down',
    defaultMoveSpeed: 1.15,
    defaultTransitionIn: 'cross_dissolve',
    speedRamp: [0.16, 0.03, 0.42, 1.0],
    handheldBreath: 0.0,
    parallaxSweep: 1.25,
    voCueArabic: 'ما نراه فوق الرمل ليس سوى 1%... أمّا 99% من المدينة فما زالت مدفونةً تحت الأرض.',
    voCueEnglish: '65.0–69.5s · 65° wide crane cutaway plunging from 1% sand tip into 99% buried city.',
  },
  {
    index: 17,
    id: 's17_cyan_lamp_descent',
    label: '17 · Cyan Lamp Descending Pit',
    setId: 'set4_trench',
    mood: 'night_campfire',
    lensClass: 'mid',
    startSec: 69.5,
    endSec: 74.0,
    anchorPos: [3.0, 9.2, 6.8], // Steep high pit-rim angle tracking descending cyan lantern
    anchorTarget: [-0.45, 1.35, -0.3],
    baseFov: 56,
    subjectTarget: [-0.45, 1.35, -0.3],
    subjectRadius: 3.4,
    defaultCameraMove: 'tilt_down',
    defaultMoveSpeed: 1.15,
    defaultTransitionIn: 'hard_cut',
    speedRamp: [0.18, 0.04, 0.46, 1.0],
    handheldBreath: 0.75,
    parallaxSweep: 1.25,
    voCueArabic: 'في ليل تافيلالت... هبط مصباح الآثار إلى أعماق حفرة التنقيب.',
    voCueEnglish: '69.5–74.0s · Steep pit-rim descent following the swaying cyan lantern into dark earth.',
  },
  {
    index: 18,
    id: 's18_wide_trench_columns',
    label: '18 · Wide Trench Mosque Columns',
    setId: 'set4_trench',
    mood: 'night_campfire',
    lensClass: 'wide_monumental',
    startSec: 74.0,
    endSec: 78.0,
    anchorPos: [-3.5, 0.74, 5.9], // Extreme low trench-floor wide angle sweeping past foreground pillars
    anchorTarget: [0.2, 2.25, -1.9],
    baseFov: 66, // Monumental wide-angle
    subjectTarget: [0.2, 2.0, -1.9],
    subjectRadius: 3.5,
    defaultCameraMove: 'orbit_right',
    defaultMoveSpeed: 1.15,
    defaultTransitionIn: 'hard_cut',
    speedRamp: [0.16, 0.05, 0.58, 0.96],
    handheldBreath: 0.8,
    parallaxSweep: 1.4, // Strong foreground pillar parallax
    voCueArabic: 'فانكشفت أعمدة المسجد العتيق شاهدةً على عظمة المدينة المنسية.',
    voCueEnglish: '74.0–78.0s · 66° low trench-floor wide sweeping past foreground mosque columns.',
  },
  {
    index: 19,
    id: 's19_macro_mould_gold_flecks',
    label: '19 · Macro Mould Gold Flecks',
    setId: 'set4_trench',
    mood: 'night_campfire',
    lensClass: 'macro',
    startSec: 78.0,
    endSec: 83.0,
    anchorPos: [0.76, 1.68, 4.85],
    anchorTarget: [0.0, 0.52, 0.04],
    baseFov: 28, // Ultra-tight macro telephoto finale
    subjectTarget: [0.0, 0.52, 0.04],
    subjectRadius: 1.15,
    defaultCameraMove: 'push_in',
    defaultMoveSpeed: 1.35,
    defaultTransitionIn: 'flash_cut',
    speedRamp: [0.12, 0.02, 0.26, 1.0],
    handheldBreath: 0.4,
    parallaxSweep: 0.85,
    voCueArabic: 'وفي تجاويف القالب الطينيّ... ما زال بريق ذهب سجلماسة حيّاً.',
    voCueEnglish: '78.0–83.0s · 28° macro telephoto push-in on clay coin mould gleaming with gold flecks.',
  },
];

function formatSrtTimestamp(sec: number): string {
  const clamped = Math.max(0, sec);
  const totalMs = Math.round(clamped * 1000);
  const hours = Math.floor(totalMs / 3_600_000);
  const mins = Math.floor((totalMs % 3_600_000) / 60_000);
  const secs = Math.floor((totalMs % 60_000) / 1000);
  const ms = totalMs % 1000;
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

/** Generates a 19-cue Arabic/bilingual SRT file aligned 1:1 to all 19 Sijilmasa timestamps (0.0s -> 83.0s). */
export function generateSijilmasaArabicSrt(includeEnglish = false): string {
  return SIJILMASA_DLS60_SHOTS.map((shot, idx) => {
    const start = formatSrtTimestamp(shot.startSec);
    const end = formatSrtTimestamp(shot.endSec);
    const body = includeEnglish
      ? `${shot.voCueArabic}\n${shot.voCueEnglish}`
      : shot.voCueArabic;
    return `${idx + 1}\n${start} --> ${end}\n${body}`;
  }).join('\n\n');
}

export function resolveShotOverride(
  shot: SijilmasaShotSpec,
  overrides?: ShotOverrideMap | null
): ShotCameraOverride {
  const ov = overrides?.[shot.id];
  return {
    cameraMove: ov?.cameraMove ?? shot.defaultCameraMove,
    moveSpeed:
      ov?.moveSpeed !== undefined
        ? THREE.MathUtils.clamp(ov.moveSpeed, 0, 2)
        : shot.defaultMoveSpeed,
    transitionIn: ov?.transitionIn ?? shot.defaultTransitionIn,
  };
}

export interface SijilmasaFrameEvaluation {
  shot: SijilmasaShotSpec;
  prevShot: SijilmasaShotSpec | null;
  setId: SijilmasaSetId;
  mood: ActiveDuotoneMood;
  steppedTimeSec: number;
  localShotProgress: number;
  isCutFrame: boolean;
  resolvedOverride: ShotCameraOverride;
  /** Transition state active during the opening 0..0.30s of the shot */
  transitionMode: 0 | 1 | 2 | 3;
  transitionProgress: number;
  /** True when Cross-Dissolve requires rendering the outgoing shot's tail frame first */
  needsCrossDissolveSource: boolean;
  crossDissolveSourceTimeSec: number;
  cameraPos: [number, number, number];
  cameraTarget: [number, number, number];
  cameraFov: number;
  cameraRollRad: number;
  prevCameraPos: [number, number, number];
  prevCameraTarget: [number, number, number];
  prevCameraFov: number;
  prevCameraRollRad: number;
  impactTrauma: number;
  framing: DualAspectFramingSolution;
}

export function getSijilmasaShotAtTime(timeSec: number): SijilmasaShotSpec {
  const t = Math.max(0, Math.min(SIJILMASA_DLS60_DURATION_SEC - 1e-4, timeSec));
  for (let i = 0; i < SIJILMASA_DLS60_SHOTS.length; i++) {
    const s = SIJILMASA_DLS60_SHOTS[i];
    if (t >= s.startSec && t < s.endSec) return s;
  }
  return SIJILMASA_DLS60_SHOTS[SIJILMASA_DLS60_SHOTS.length - 1];
}

/**
 * Deterministic Physical Impact Camera Trauma Shake (zero Math.random — 1:1 preview & 1080p MP4 parity).
 * Fires damped trauma envelopes on the 3 physical hits:
 *  - 23.0s: Dinar Hammer Strike (+ crisp echo on second strike at 26.4s)
 *  - 32.5s: Hard Crimson Route Cut shock
 *  - 44.0s – 46.5s: 3D Wall Collapse seismic rumble + damped tail
 */
function computeSijilmasaImpactShake(
  timeSec: number,
  shakeIntensity: number
): {
  posOffset: [number, number, number];
  targetOffset: [number, number, number];
  rollRad: number;
  trauma: number;
} {
  const gain = THREE.MathUtils.clamp(shakeIntensity, 0, 2);
  if (gain <= 0.001) {
    return { posOffset: [0, 0, 0], targetOffset: [0, 0, 0], rollRad: 0, trauma: 0 };
  }

  let trauma = 0;

  // Hit 1: 23.0s Dinar Hammer Strike (primary crisp metallic shock + secondary stamp echo at 26.4s)
  if (timeSec >= 23.0 && timeSec < 23.85) {
    const dt = timeSec - 23.0;
    trauma = Math.max(trauma, Math.exp(-dt * 4.8) * 1.0);
  }
  if (timeSec >= 26.38 && timeSec < 26.95) {
    const dt = timeSec - 26.38;
    trauma = Math.max(trauma, Math.exp(-dt * 6.8) * 0.56);
  }

  // Hit 2: 32.5s Hard Crimson Route Cut (sharp sudden shock jolt)
  if (timeSec >= 32.5 && timeSec < 33.2) {
    const dt = timeSec - 32.5;
    trauma = Math.max(trauma, Math.exp(-dt * 5.4) * 0.94);
  }

  // Hit 3: 44.0s – 46.5s 3D Wall Collapse (sustained seismic rumble + initial crack + damped tail)
  if (timeSec >= 44.0 && timeSec <= 46.5) {
    const dt = timeSec - 44.0;
    const crackSpike = Math.exp(-dt * 4.2) * 0.36;
    const blockSlams = 0.72 + 0.32 * Math.abs(Math.sin(dt * 6.8));
    trauma = Math.max(trauma, Math.min(1.22, blockSlams + crackSpike));
  } else if (timeSec > 46.5 && timeSec < 47.45) {
    const dt = timeSec - 46.5;
    trauma = Math.max(trauma, Math.exp(-dt * 4.0) * 0.8);
  }

  if (trauma <= 0.002) {
    return { posOffset: [0, 0, 0], targetOffset: [0, 0, 0], rollRad: 0, trauma: 0 };
  }

  // Quadratic trauma shaping scaled by user's shakeIntensity (0..2)
  const amp = Math.min(1.85, trauma * trauma * gain);
  const sx = Math.sin(timeSec * 47.3) * 0.62 + Math.cos(timeSec * 73.1 + 1.2) * 0.38;
  const sy = Math.cos(timeSec * 53.7 + 0.4) * 0.65 + Math.sin(timeSec * 89.3) * 0.35;
  const sz = Math.sin(timeSec * 37.9 + 2.1) * 0.5;
  const sr = Math.sin(timeSec * 41.2 + 0.7) * 0.7 + Math.cos(timeSec * 67.4) * 0.3;

  return {
    posOffset: [sx * 0.24 * amp, sy * 0.2 * amp, sz * 0.1 * amp],
    targetOffset: [sx * 0.14 * amp, sy * 0.16 * amp, 0],
    rollRad: sr * THREE.MathUtils.degToRad(3.4) * amp,
    trauma: Number(Math.min(1, trauma).toFixed(3)),
  };
}

function sampleShotCamera(
  shot: SijilmasaShotSpec,
  cameraTimeSec: number,
  aspectMode: AspectFormat,
  override: ShotCameraOverride,
  whipSwingAlpha: number,
  dynamics: SijilmasaCameraDynamics
): { sol: DualAspectFramingSolution; localU: number; rollRad: number; trauma: number } {
  const dur = Math.max(0.01, shot.endSec - shot.startSec);
  const elapsedInShot = Math.max(0, cameraTimeSec - shot.startSec);
  const rawU = THREE.MathUtils.clamp(elapsedInShot / dur, 0, 1);

  // Snappy exponential ease-out cut punch over the opening 0.45s of every cut (kills linear drift)
  const punchGain = THREE.MathUtils.clamp(dynamics.cameraPunch, 0, 2);
  const localT = THREE.MathUtils.clamp(elapsedInShot / 0.45, 0, 1);
  const punchEase = 1.0 - Math.pow(1.0 - localT, 3.0);
  const punchDecay = 1.0 - punchEase; // 1 at cut frame -> 0 by 0.45s

  const bezierU = evaluateCubicBezier(rawU, shot.speedRamp);
  const burstWeight = Math.min(0.42, 0.22 * punchGain);
  const u = THREE.MathUtils.clamp(punchEase * burstWeight + bezierU * (1.0 - burstWeight), 0, 1);
  const centeredU = u - 0.5; // -0.5 -> +0.5 centered cleanly around anchorPos
  const spd = THREE.MathUtils.clamp(override.moveSpeed, 0, 2);
  const sweep = shot.parallaxSweep;

  const anchorP = new THREE.Vector3(...shot.anchorPos);
  const anchorT = new THREE.Vector3(...shot.anchorTarget);
  const offset = anchorP.clone().sub(anchorT);
  const dist = Math.max(1.8, offset.length());
  const dir = offset.clone().multiplyScalar(1 / dist);
  const rightVec = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), dir).normalize();

  const pos = anchorP.clone();
  const target = anchorT.clone();
  let fov = shot.baseFov;

  switch (override.cameraMove) {
    case 'push_in': {
      // Snappy forward dolly push + subtle foreground lateral parallax glide
      const delta = (0.38 - u * 0.96) * Math.min(dist * 0.46, 3.8) * spd;
      pos.copy(anchorT).addScaledVector(dir, Math.max(1.85, dist + delta));
      pos.addScaledVector(rightVec, centeredU * 0.85 * sweep * spd);
      fov = Math.max(25, shot.baseFov - u * (shot.lensClass === 'macro' ? 3.2 : 6.2) * spd);
      break;
    }
    case 'pull_out': {
      const delta = (-0.28 + u * 0.92) * Math.min(dist * 0.48, 4.0) * spd;
      pos.copy(anchorT).addScaledVector(dir, Math.max(2.0, dist + delta));
      pos.addScaledVector(rightVec, -centeredU * 0.9 * sweep * spd);
      fov = Math.min(72, shot.baseFov + u * 4.8 * spd);
      break;
    }
    case 'orbit_left': {
      const angle = -THREE.MathUtils.degToRad(30 * spd * sweep) * centeredU;
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      pos.set(
        anchorT.x + offset.x * cosA - offset.z * sinA,
        anchorP.y + Math.sin(u * Math.PI) * 0.48 * spd * sweep,
        anchorT.z + offset.x * sinA + offset.z * cosA
      );
      break;
    }
    case 'orbit_right': {
      const angle = THREE.MathUtils.degToRad(30 * spd * sweep) * centeredU;
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      pos.set(
        anchorT.x + offset.x * cosA - offset.z * sinA,
        anchorP.y + Math.sin(u * Math.PI) * 0.48 * spd * sweep,
        anchorT.z + offset.x * sinA + offset.z * cosA
      );
      break;
    }
    case 'tilt_down': {
      const ySpan = shot.anchorPos[1] > 4.0 ? 2.65 : 1.75;
      pos.y = Math.max(0.55, anchorP.y + (0.68 - u * 1.48) * ySpan * spd);
      pos.addScaledVector(rightVec, centeredU * 0.75 * sweep * spd);
      target.y = Math.max(-0.55, anchorT.y + (0.48 - u * 1.15) * 1.15 * spd);
      break;
    }
    case 'crane_up': {
      pos.y = anchorP.y + (-0.38 + u * 1.45) * 2.85 * spd * sweep;
      pos.addScaledVector(rightVec, centeredU * 0.95 * sweep * spd);
      target.y = anchorT.y + (-0.18 + u * 0.58) * 0.85 * spd;
      break;
    }
    case 'locked':
    default:
      break;
  }

  // Opening 0.45s exponential ease-out lens/dolly cut punch so every edit lands with tactile momentum
  if (punchDecay > 0.001 && punchGain > 0.001) {
    const settleDist = (shot.lensClass === 'macro' ? 0.42 : 0.78) * punchDecay * punchGain;
    pos.addScaledVector(dir, settleDist);
    const fovKick = (shot.lensClass === 'macro' ? 2.8 : 5.4) * punchDecay * punchGain;
    fov = THREE.MathUtils.clamp(fov + fovKick, 24, 74);
  }

  // Deterministic horizontal Whip Pan camera kick settling into shot over 0.28s
  if (whipSwingAlpha > 0.001) {
    const kickYaw = THREE.MathUtils.degToRad(34) * whipSwingAlpha * whipSwingAlpha;
    const rel = pos.clone().sub(target);
    const cosK = Math.cos(kickYaw);
    const sinK = Math.sin(kickYaw);
    pos.set(
      target.x + rel.x * cosK - rel.z * sinK,
      pos.y,
      target.z + rel.x * sinK + rel.z * cosK
    );
  }

  // Subtle handheld micro-breath on character/revolt/tactile shots: sin(uTime * 1.7) * 0.04
  let rollRad = 0;
  if (shot.handheldBreath > 0.001) {
    const breathAmp = shot.handheldBreath;
    const breathY = Math.sin(cameraTimeSec * 1.7) * 0.04 * breathAmp;
    const breathX = Math.cos(cameraTimeSec * 1.27 + shot.index * 1.3) * 0.032 * breathAmp;
    pos.x += breathX;
    pos.y += breathY;
    target.y += Math.sin(cameraTimeSec * 1.7 + 0.55) * 0.022 * breathAmp;
    rollRad += Math.sin(cameraTimeSec * 1.7 + 1.1) * THREE.MathUtils.degToRad(0.45) * breathAmp;
  }

  // Deterministic physical trauma impact shake (23.0s hammer, 32.5s crimson cut, 44.0–46.5s collapse)
  const impact = computeSijilmasaImpactShake(cameraTimeSec, dynamics.shakeIntensity);
  pos.x += impact.posOffset[0];
  pos.y = Math.max(0.35, pos.y + impact.posOffset[1]);
  pos.z += impact.posOffset[2];
  target.x += impact.targetOffset[0];
  target.y += impact.targetOffset[1];
  rollRad += impact.rollRad;

  // Preserve telephoto vs monumental wide focal-length contrast cleanly in both 16:9 and 9:16
  const maxPortraitFov =
    shot.lensClass === 'wide_monumental' ? 68 : shot.lensClass === 'macro' ? 40 : 56;

  const sol = solveDualAspectFraming({
    basePos: [pos.x, pos.y, pos.z],
    baseTarget: [target.x, target.y, target.z],
    baseVFovDeg: fov,
    subjectTarget: shot.subjectTarget,
    subjectRadius: shot.subjectRadius,
    aspectMode,
    maxPortraitVFovDeg: maxPortraitFov,
    maxExtraDollyM: shot.lensClass === 'macro' ? 2.4 : 3.8,
  });

  return { sol, localU: rawU, rollRad, trauma: impact.trauma };
}

/**
 * Evaluates the 83.0s Sijilmasa 19-shot sequence:
 *  - 12fps stepped prop/world cadence (`steppedTimeSec`)
 *  - 24fps physical camera kinematics (`rawTimeSec`) with 0.45s ease-out cut punch,
 *    telephoto/wide focal-length contrast, handheld breath & deterministic impact shake.
 */
export function evaluateSijilmasaDls60Frame(
  frame24: number,
  aspectMode: AspectFormat = '16:9',
  shotOverrides?: ShotOverrideMap | null,
  cameraDynamics?: Partial<SijilmasaCameraDynamics> | null
): SijilmasaFrameEvaluation {
  const clampedFrame = Math.max(0, Math.min(SIJILMASA_DLS60_TOTAL_FRAMES, Math.round(frame24)));
  const rawTimeSec = clampedFrame / SIJILMASA_DLS60_TRANSPORT_FPS;
  // Quantize prop animation to 12fps stepped ticks ("on 2s")
  const steppedTimeSec =
    Math.floor(rawTimeSec * SIJILMASA_DLS60_ANIM_FPS) / SIJILMASA_DLS60_ANIM_FPS;
  const prevRawSec = Math.max(0, (clampedFrame - 1) / SIJILMASA_DLS60_TRANSPORT_FPS);

  const shot = getSijilmasaShotAtTime(rawTimeSec);
  const prevTickShot = getSijilmasaShotAtTime(prevRawSec);
  const isCutFrame = clampedFrame > 0 && prevTickShot.id !== shot.id;
  const prevShot = shot.index > 1 ? SIJILMASA_DLS60_SHOTS[shot.index - 2] : null;
  const resolvedOverride = resolveShotOverride(shot, shotOverrides);
  const resolvedDynamics: SijilmasaCameraDynamics = {
    cameraPunch:
      cameraDynamics?.cameraPunch !== undefined
        ? THREE.MathUtils.clamp(cameraDynamics.cameraPunch, 0, 2)
        : DEFAULT_SIJILMASA_CAMERA_DYNAMICS.cameraPunch,
    shakeIntensity:
      cameraDynamics?.shakeIntensity !== undefined
        ? THREE.MathUtils.clamp(cameraDynamics.shakeIntensity, 0, 2)
        : DEFAULT_SIJILMASA_CAMERA_DYNAMICS.shakeIntensity,
  };

  // Evaluate deterministic Transition In progress across the opening window of the shot
  const transitionDur = SHOT_TRANSITION_DURATIONS_SEC[resolvedOverride.transitionIn];
  const elapsedInShot = Math.max(0, rawTimeSec - shot.startSec);
  let transitionMode: 0 | 1 | 2 | 3 = 0;
  let transitionProgress = 1.0;
  let needsCrossDissolveSource = false;
  let crossDissolveSourceTimeSec = Math.max(0, shot.startSec - 1 / SIJILMASA_DLS60_ANIM_FPS);

  if (shot.index > 1 && transitionDur > 0.001 && elapsedInShot < transitionDur) {
    transitionMode = SHOT_TRANSITION_SHADER_MODE[resolvedOverride.transitionIn];
    transitionProgress = THREE.MathUtils.clamp(elapsedInShot / transitionDur, 0, 1);
    if (resolvedOverride.transitionIn === 'cross_dissolve' && prevShot) {
      needsCrossDissolveSource = true;
      crossDissolveSourceTimeSec = Math.max(
        prevShot.startSec,
        prevShot.endSec - 1 / SIJILMASA_DLS60_ANIM_FPS
      );
    }
  }

  const whipAlphaCurr = transitionMode === 1 ? 1.0 - transitionProgress : 0;
  const prevElapsed = Math.max(0, prevRawSec - shot.startSec);
  const whipAlphaPrev =
    transitionMode === 1 && prevElapsed < transitionDur
      ? 1.0 - THREE.MathUtils.clamp(prevElapsed / transitionDur, 0, 1)
      : 0;

  const curr = sampleShotCamera(
    shot,
    rawTimeSec,
    aspectMode,
    resolvedOverride,
    whipAlphaCurr,
    resolvedDynamics
  );
  const prevSampleTime = isCutFrame ? rawTimeSec : prevRawSec;
  const prev = sampleShotCamera(
    shot,
    prevSampleTime,
    aspectMode,
    resolvedOverride,
    whipAlphaPrev,
    resolvedDynamics
  );

  return {
    shot,
    prevShot,
    setId: shot.setId,
    mood: shot.mood,
    steppedTimeSec,
    localShotProgress: curr.localU,
    isCutFrame,
    resolvedOverride,
    transitionMode,
    transitionProgress,
    needsCrossDissolveSource,
    crossDissolveSourceTimeSec,
    cameraPos: curr.sol.pos,
    cameraTarget: curr.sol.target,
    cameraFov: curr.sol.vFovDeg,
    cameraRollRad: curr.rollRad,
    prevCameraPos: prev.sol.pos,
    prevCameraTarget: prev.sol.target,
    prevCameraFov: prev.sol.vFovDeg,
    prevCameraRollRad: prev.rollRad,
    impactTrauma: curr.trauma,
    framing: curr.sol,
  };
}

// ============================================================================
// Procedural CanvasTexture Helpers (Zero External File Dependencies)
// ============================================================================

function createProceduralHorizonTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Rich monochrome-friendly tonal gradient so Pass C duotone LUT grades it cleanly
    const skyGrad = ctx.createLinearGradient(0, 0, 0, 512);
    skyGrad.addColorStop(0.0, '#141c2c');
    skyGrad.addColorStop(0.32, '#2d3f59');
    skyGrad.addColorStop(0.56, '#9f8275');
    skyGrad.addColorStop(0.68, '#f0cbb0');
    skyGrad.addColorStop(0.75, '#725648');
    skyGrad.addColorStop(1.0, '#1b161a');
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, 1024, 512);

    // Subtle starry pinpricks in upper zenith
    const rng = mulberry32(99104);
    for (let i = 0; i < 160; i++) {
      const sx = rng() * 1024;
      const sy = rng() * 210;
      const r = 0.7 + rng() * 1.4;
      ctx.fillStyle = `rgba(255,245,230,${(0.25 + rng() * 0.55).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Distant solar/lunar glow disc
    const sunGrad = ctx.createRadialGradient(512, 315, 8, 512, 315, 165);
    sunGrad.addColorStop(0.0, 'rgba(255, 248, 232, 0.85)');
    sunGrad.addColorStop(0.35, 'rgba(248, 210, 165, 0.32)');
    sunGrad.addColorStop(1.0, 'rgba(248, 210, 165, 0.0)');
    ctx.fillStyle = sunGrad;
    ctx.fillRect(0, 120, 1024, 340);

    // Distant layered Atlas / Saharan dune ridge silhouettes (seamless horizontally)
    const drawRidge = (baseY: number, amp: number, freq: number, phase: number, fill: string) => {
      ctx.beginPath();
      ctx.moveTo(0, 512);
      for (let x = 0; x <= 1024; x += 8) {
        const theta = (x / 1024) * Math.PI * 2;
        const y =
          baseY -
          Math.sin(theta * freq + phase) * amp -
          Math.sin(theta * (freq * 2) + phase * 1.7) * (amp * 0.42);
        ctx.lineTo(x, y);
      }
      ctx.lineTo(1024, 512);
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
    };

    drawRidge(346, 26, 2, 0.4, '#54444a');
    drawRidge(368, 20, 3, 2.1, '#392e36');
    drawRidge(392, 14, 4, 0.9, '#241e25');
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

function createSakkParchmentTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Warm aged vellum parchment base
    const bg = ctx.createLinearGradient(0, 0, 512, 512);
    bg.addColorStop(0, '#f5e4c2');
    bg.addColorStop(0.5, '#ebd3a4');
    bg.addColorStop(1, '#d8b780');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 512, 512);

    // Subtle organic fiber blotches
    const rng = mulberry32(42117);
    for (let i = 0; i < 420; i++) {
      const x = rng() * 512;
      const y = rng() * 512;
      const r = 2 + rng() * 14;
      ctx.fillStyle =
        rng() > 0.5
          ? `rgba(125, 86, 44, ${(0.03 + rng() * 0.05).toFixed(3)})`
          : `rgba(255, 248, 232, ${(0.04 + rng() * 0.06).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Ornamental medieval Moroccan double-ink border
    ctx.strokeStyle = '#4e2b18';
    ctx.lineWidth = 6;
    ctx.strokeRect(26, 26, 460, 460);
    ctx.strokeStyle = '#9c5a22';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(38, 38, 436, 436);

    // Corner star rosettes
    for (const [cx, cy] of [
      [54, 54],
      [458, 54],
      [54, 458],
      [458, 458],
    ]) {
      ctx.fillStyle = '#8b3e1b';
      ctx.beginPath();
      ctx.arc(cx, cy, 8, 0, Math.PI * 2);
      ctx.fill();
    }

    // Hero Arabic calligraphy: صكّ (Sakk - medieval cheque of Sijilmasa)
    ctx.fillStyle = '#24140d';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 148px Georgia, serif';
    ctx.fillText('صكّ', 256, 195);

    // Sub-header & ledger strokes
    ctx.font = 'bold 34px Georgia, serif';
    ctx.fillStyle = '#4f2915';
    ctx.fillText('سجلماسة · ٤٢٠٠٠ دينار', 256, 305);

    ctx.strokeStyle = 'rgba(56, 31, 18, 0.55)';
    ctx.lineWidth = 3;
    for (let row = 0; row < 3; row++) {
      const y = 356 + row * 28;
      ctx.beginPath();
      ctx.moveTo(86, y);
      ctx.lineTo(426, y);
      ctx.stroke();
    }

    // Crimson merchant seal stamp in lower-left
    ctx.fillStyle = '#9c221b';
    ctx.beginPath();
    ctx.arc(118, 412, 30, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#e8b66c';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(118, 412, 22, 0, Math.PI * 2);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createGoldDinarTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(220, 210, 30, 256, 256, 256);
    grad.addColorStop(0, '#fff3b8');
    grad.addColorStop(0.55, '#e8b243');
    grad.addColorStop(1, '#9c6318');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);

    // Concentric stamped Kufic rings
    ctx.strokeStyle = '#693d0a';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(256, 256, 228, 0, Math.PI * 2);
    ctx.stroke();

    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(256, 256, 178, 0, Math.PI * 2);
    ctx.stroke();

    // Octagonal Moroccan Rub el Hizb star motif
    ctx.strokeStyle = '#fff0a8';
    ctx.lineWidth = 8;
    for (const rot of [0, Math.PI / 4]) {
      ctx.save();
      ctx.translate(256, 256);
      ctx.rotate(rot);
      ctx.strokeRect(-92, -92, 184, 184);
      ctx.restore();
    }

    // Central stamped Kufic mark
    ctx.fillStyle = '#4e2b06';
    ctx.font = 'bold 64px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('سجلماسة', 256, 256);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createSandRippleTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#dfbe8f';
    ctx.fillRect(0, 0, 512, 512);
    for (let y = 0; y < 512; y += 6) {
      const wave = Math.sin((y / 512) * Math.PI * 18) * 16;
      ctx.strokeStyle = y % 12 === 0 ? 'rgba(122, 78, 42, 0.24)' : 'rgba(255, 240, 210, 0.28)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, y);
      for (let x = 0; x <= 512; x += 32) {
        ctx.lineTo(x, y + Math.sin((x / 512) * Math.PI * 4 + y * 0.04) * 5 + wave * 0.12);
      }
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

function createRammedEarthTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#c88055';
    ctx.fillRect(0, 0, 512, 512);
    const rng = mulberry32(8192);
    // Horizontal pisé rammed-earth lift bands
    for (let y = 0; y < 512; y += 24) {
      const shade = Math.round((rng() - 0.5) * 28);
      ctx.fillStyle = `rgb(${200 + shade}, ${126 + Math.round(shade * 0.6)}, ${84 + Math.round(shade * 0.4)})`;
      ctx.fillRect(0, y, 512, 22);
      ctx.fillStyle = 'rgba(58, 22, 12, 0.28)';
      ctx.fillRect(0, y + 21, 512, 3);
    }
    // Putlog timber holes
    for (let row = 48; row < 512; row += 96) {
      for (let col = 40; col < 512; col += 88) {
        ctx.fillStyle = 'rgba(42, 16, 10, 0.48)';
        ctx.fillRect(col, row, 12, 9);
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

function createCyanGlowSpriteTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(128, 128, 4, 128, 128, 126);
    grad.addColorStop(0.0, 'rgba(215, 252, 255, 0.95)');
    grad.addColorStop(0.24, 'rgba(78, 226, 255, 0.62)');
    grad.addColorStop(0.58, 'rgba(36, 130, 195, 0.22)');
    grad.addColorStop(1.0, 'rgba(11, 18, 38, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// ============================================================================
// Set 1 Helper: Sculpted Saharan Dune Height Evaluator
// ============================================================================

function evalSet1DuneHeight(x: number, z: number): number {
  const ridge1 = Math.sin(x * 0.14 + z * 0.11) * 1.35;
  const ridge2 = Math.cos(x * 0.075 - z * 0.16 + 0.8) * 1.05;
  const micro = Math.sin(x * 0.42 + z * 0.35) * 0.16;
  // Gently flatten hero pedestal area centered at (0, z=0) so the Sakk parchment sits prominently
  const distFg = Math.hypot(x, z);
  const fgFlatten = THREE.MathUtils.smoothstep(distFg, 1.3, 4.4);
  // Elevated desert ridge along caravan silhouette path at z = -4.6
  const caravanRidge = Math.exp(-Math.pow((z + 4.6) * 0.25, 2)) * 1.4;
  return (ridge1 + ridge2 + micro) * fgFlatten + caravanRidge;
}

// ============================================================================
// Set 3 Helper: Collapsing Adobe Wall Block Metadata
// ============================================================================

interface CollapsingBlockRecord {
  mesh: THREE.Mesh;
  basePos: THREE.Vector3;
  baseRot: THREE.Euler;
  fallStartSec: number;
  vx: number;
  vy: number;
  vz: number;
  spinX: number;
  spinY: number;
  spinZ: number;
  halfH: number;
}

interface CaravanCamelRecord {
  group: THREE.Group;
  legs: THREE.Mesh[];
  baseX: number;
  zOffset: number;
  phase: number;
  scale: number;
}

interface CaravanGuideRecord {
  group: THREE.Group;
  baseX: number;
  zOffset: number;
  phase: number;
}

// ============================================================================
// Main Sijilmasa DLS-60 Hybrid 3D Sequence Controller
// ============================================================================

export class SijilmasaDls60Scene {
  public readonly root: THREE.Group;
  public readonly celMaterials: THREE.ShaderMaterial[] = [];

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly extraMaterials: THREE.Material[] = [];
  private readonly textures: THREE.Texture[] = [];

  // Flow Horizon Cyclorama (radius = 55, BackSide, Sobel Ink skipped)
  private readonly horizonMesh: THREE.Mesh;
  private readonly horizonMat: THREE.MeshBasicMaterial;
  private readonly fallbackHorizonTex: THREE.CanvasTexture;
  private loadedFlowTex: THREE.Texture | null = null;
  private activeFlowPackKey: string | null = null;
  private readonly texLoader = new THREE.TextureLoader();

  // Dedicated Sijilmasa Lighting Rig (Directional Key + Hemisphere Fill)
  private readonly hemiFillLight: THREE.HemisphereLight;
  private readonly keyRimLight: THREE.DirectionalLight;

  // Four Isolated 3D Sets
  private readonly set1Group: THREE.Group;
  private readonly set2Group: THREE.Group;
  private readonly set3Group: THREE.Group;
  private readonly set4Group: THREE.Group;

  // Set 1 Animated Props (Shots 1–4: 0.0–18.5s)
  private readonly camels: CaravanCamelRecord[] = [];
  private readonly guides: CaravanGuideRecord[] = [];
  private readonly caravanGroup: THREE.Group;
  private readonly sandWindMat: THREE.ShaderMaterial;
  private readonly set1GoldStackGroup: THREE.Group;
  private readonly goldScaleBeam: THREE.Group;
  private readonly set1DeskBase: THREE.Group;
  private readonly parchmentGroup: THREE.Group;
  private readonly parchmentFoldLeft: THREE.Group;
  private readonly parchmentFoldRight: THREE.Group;
  private readonly merchantSleeveGroup: THREE.Group;
  private readonly loneTravelerGroup: THREE.Group;
  private readonly desertWellGroup: THREE.Group;
  private readonly wellBucketPivot: THREE.Group;

  // Set 2 Animated Props (Shots 5–7: 18.5–32.5s)
  private readonly cruciblePivot: THREE.Group;
  private readonly moltenStreamMesh: THREE.Mesh;
  private readonly moltenStreamMat: THREE.ShaderMaterial;
  private readonly mouldFillDiscs: THREE.Mesh[] = [];
  private readonly embersMat: THREE.ShaderMaterial;
  private readonly heroDinarGroup: THREE.Group;
  private readonly mintHammerPivot: THREE.Group;
  private readonly ledgerSealGroup: THREE.Group;
  private readonly ledgerStampMesh: THREE.Mesh;
  private readonly dinarShadowVeil: THREE.Mesh;
  private readonly dinarShadowMat: THREE.MeshBasicMaterial;

  // Set 3 Animated Props (Shots 8–15: 32.5–65.0s)
  private readonly gateArchitectureGroup: THREE.Group;
  private readonly eastCaravanGroup: THREE.Group;
  private readonly eastCamels: CaravanCamelRecord[] = [];
  private readonly ropePullersGroup: THREE.Group;
  private readonly ropePullerFigures: Array<{ group: THREE.Group; phase: number; baseZ: number }> = [];
  private readonly collapsingBlocks: CollapsingBlockRecord[] = [];
  private readonly collapseDustClouds: THREE.Mesh[] = [];
  private readonly siegeRidgeGroup: THREE.Group;
  private readonly siegeSmokePlumes: THREE.Mesh[] = [];
  private readonly siegeBanners: THREE.Mesh[] = [];
  private readonly sandWaveMesh: THREE.Mesh;
  private readonly sandWaveBaseY: Float32Array;
  private readonly mudHousesGroup: THREE.Group;
  private readonly mudHouses: Array<{ group: THREE.Group; targetY: number; delay: number }> = [];
  private readonly quarryRubbishGroup: THREE.Group;

  // Set 4 Animated Props (Shots 16–19: 65.0–83.0s)
  private readonly set4PitGroup: THREE.Group;
  private readonly crossSectionGroup: THREE.Group;
  private readonly crossSectionCoreGlow: THREE.Mesh;
  private readonly descendingLampGroup: THREE.Group;
  private readonly descendingRopeMesh: THREE.Mesh;
  private readonly lanternLight: THREE.PointLight;
  private readonly cyanGlowSprite: THREE.Sprite;
  private readonly cyanGroundPool: THREE.Mesh;
  private readonly goldFlecks: Array<{ mesh: THREE.Mesh; phase: number; baseScale: number }> = [];

  private readonly sunDirTmp = new THREE.Vector3();
  private activeSetId: SijilmasaSetId = 'set1_desert';
  private disposed = false;

  constructor(
    config: LigneClaireLookDevConfig,
    sunDirection: THREE.Vector3,
    private readonly onTextureReady?: () => void
  ) {
    this.root = new THREE.Group();
    this.root.name = 'sijilmasa_dls60_root';

    // Bright dedicated Directional Key + Hemisphere Fill so every set pops crisply
    this.hemiFillLight = new THREE.HemisphereLight(0xffe9cc, 0x3b4d70, 1.45);
    this.root.add(this.hemiFillLight);
    this.keyRimLight = new THREE.DirectionalLight(0xffdfad, 2.2);
    this.keyRimLight.position.set(-9, 11, 8);
    this.root.add(this.keyRimLight);

    const sandRippleTex = this.trackTex(createSandRippleTexture());
    const rammedEarthTex = this.trackTex(createRammedEarthTexture());
    const sakkTex = this.trackTex(createSakkParchmentTexture());
    const dinarTex = this.trackTex(createGoldDinarTexture());
    const cyanGlowTex = this.trackTex(createCyanGlowSpriteTexture());
    this.fallbackHorizonTex = this.trackTex(createProceduralHorizonTexture());

    // ------------------------------------------------------------------------
    // 0. Flow Horizon Cyclorama (radius = 55, BackSide, skips Sobel Ink!)
    // ------------------------------------------------------------------------
    const cylGeo = this.trackGeo(new THREE.CylinderGeometry(55, 55, 68, 64, 1, true));
    this.horizonMat = this.trackExtraMat(
      new THREE.MeshBasicMaterial({
        map: this.fallbackHorizonTex,
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        toneMapped: false,
      })
    );
    this.horizonMesh = new THREE.Mesh(cylGeo, this.horizonMat);
    this.horizonMesh.name = 'sijilmasa_flow_horizon_cyclorama';
    this.horizonMesh.position.set(0, 12, 0);
    this.horizonMesh.renderOrder = -10;
    this.horizonMesh.userData.excludeFromSobel = true;
    this.horizonMesh.userData.skipSobelInk = true;
    this.root.add(this.horizonMesh);

    // ------------------------------------------------------------------------
    // Shared Ligne Claire Cel Materials (synced live with Look-Dev sliders)
    // ------------------------------------------------------------------------
    const makeCel = (
      baseColor: number,
      opts?: {
        gouacheMap?: THREE.Texture | null;
        uvScale?: [number, number];
        rimBoost?: number;
        emissiveColor?: number;
        emissiveIntensity?: number;
        shadowBias?: number;
        side?: THREE.Side;
      }
    ): THREE.ShaderMaterial => {
      const m = createLigneClaireCelMaterial(
        {
          baseColor,
          gouacheMap: opts?.gouacheMap ?? null,
          uvScale: opts?.uvScale,
          rimBoost: opts?.rimBoost ?? 0.65,
          emissiveColor: opts?.emissiveColor,
          emissiveIntensity: opts?.emissiveIntensity,
          shadowBias: opts?.shadowBias,
          side: opts?.side,
        },
        config,
        sunDirection
      );
      this.celMaterials.push(m);
      return m;
    };

    const matSand = makeCel(0xe6be8a, {
      gouacheMap: sandRippleTex,
      uvScale: [9, 9],
      rimBoost: 0.55,
    });
    const matDarkSilhouette = makeCel(0x283044, {
      rimBoost: 1.35,
      shadowBias: -0.06,
    });
    const matCamelPack = makeCel(0x7c462e, {
      rimBoost: 0.85,
    });
    const matParchment = makeCel(0xfaf0d7, {
      gouacheMap: sakkTex,
      uvScale: [1, 1],
      rimBoost: 1.75,
      side: THREE.DoubleSide,
    });
    const matCedarWood = makeCel(0x6e3f24, {
      rimBoost: 0.72,
    });
    const matWaxCrimson = makeCel(0xa82820, {
      rimBoost: 1.15,
    });
    const matMudBrick = makeCel(0xb8764f, {
      gouacheMap: rammedEarthTex,
      uvScale: [2.2, 2.2],
      rimBoost: 0.62,
    });
    const matRammedEarth = makeCel(0xc97b50, {
      gouacheMap: rammedEarthTex,
      uvScale: [3.2, 2.0],
      rimBoost: 0.75,
    });
    const matRammedEarthDark = makeCel(0x8c4d32, {
      gouacheMap: rammedEarthTex,
      uvScale: [2.0, 1.5],
      rimBoost: 0.55,
    });
    const matCeramicMould = makeCel(0xa96342, {
      gouacheMap: rammedEarthTex,
      uvScale: [1.5, 1.5],
      rimBoost: 0.92,
    });
    const matIron = makeCel(0x2d323d, {
      rimBoost: 1.05,
    });
    const matGoldDinar = makeCel(0xf8ca54, {
      gouacheMap: dinarTex,
      uvScale: [1, 1],
      rimBoost: 2.15,
      emissiveColor: 0x8f5608,
      emissiveIntensity: 0.42,
    });
    const matGoldMolten = makeCel(0xffdf6b, {
      rimBoost: 2.2,
      emissiveColor: 0xff9f1c,
      emissiveIntensity: 1.35,
    });
    const matTrenchEarth = makeCel(0x4a556e, {
      gouacheMap: rammedEarthTex,
      uvScale: [2.8, 1.8],
      rimBoost: 0.68,
    });
    const matMosqueStone = makeCel(0x8899b5, {
      gouacheMap: rammedEarthTex,
      uvScale: [1.6, 2.4],
      rimBoost: 1.12,
    });
    const matBrassLantern = makeCel(0x6ee7ff, {
      rimBoost: 2.0,
      emissiveColor: 0x4ee2ff,
      emissiveIntensity: 1.25,
    });
    const matDustPlume = makeCel(0xc95238, {
      rimBoost: 0.9,
      emissiveColor: 0x5c1810,
      emissiveIntensity: 0.24,
    });

    // ========================================================================
    // SET 1 (0–12s | cobalt_dawn): Dunes + Caravan + Sand Wind + Parchment صكّ
    // ========================================================================
    this.set1Group = new THREE.Group();
    this.set1Group.name = 'set1_desert_sakk';
    this.root.add(this.set1Group);

    // 1a. Sculpted 3D Sand-Dune Terrain
    const duneGeo = this.trackGeo(new THREE.PlaneGeometry(76, 62, 72, 58));
    duneGeo.rotateX(-Math.PI / 2);
    const dunePos = duneGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < dunePos.count; i++) {
      const x = dunePos.getX(i);
      const z = dunePos.getZ(i);
      dunePos.setY(i, evalSet1DuneHeight(x, z));
    }
    duneGeo.computeVertexNormals();
    const duneMesh = new THREE.Mesh(duneGeo, matSand);
    duneMesh.receiveShadow = true;
    this.set1Group.add(duneMesh);

    // 1b. Animated Distant Caravan Silhouettes (7 multi-part camels + 4 robed guides)
    this.caravanGroup = new THREE.Group();
    this.caravanGroup.name = 'set1_caravan_group';
    this.set1Group.add(this.caravanGroup);

    const camelTorsoGeo = this.trackGeo(new THREE.SphereGeometry(0.55, 12, 10));
    camelTorsoGeo.scale(1.45, 0.82, 0.68);
    const camelHumpGeo = this.trackGeo(new THREE.SphereGeometry(0.38, 10, 8));
    camelHumpGeo.scale(0.95, 1.12, 0.72);
    const camelNeckGeo = this.trackGeo(new THREE.CylinderGeometry(0.11, 0.19, 0.95, 8));
    const camelHeadGeo = this.trackGeo(new THREE.SphereGeometry(0.18, 8, 8));
    camelHeadGeo.scale(1.35, 0.85, 0.85);
    const camelLegGeo = this.trackGeo(new THREE.CylinderGeometry(0.06, 0.045, 1.15, 6));
    const packGeo = this.trackGeo(new THREE.CylinderGeometry(0.24, 0.24, 0.62, 8));
    packGeo.rotateX(Math.PI / 2);

    for (let i = 0; i < 7; i++) {
      const camel = new THREE.Group();
      const torso = new THREE.Mesh(camelTorsoGeo, matDarkSilhouette);
      torso.position.set(0, 1.32, 0);
      torso.castShadow = true;
      camel.add(torso);

      const hump = new THREE.Mesh(camelHumpGeo, matDarkSilhouette);
      hump.position.set(-0.04, 1.72, 0);
      camel.add(hump);

      const pack = new THREE.Mesh(packGeo, matCamelPack);
      pack.position.set(0.02, 1.56, 0);
      camel.add(pack);

      const neck = new THREE.Mesh(camelNeckGeo, matDarkSilhouette);
      neck.position.set(0.76, 1.72, 0);
      neck.rotation.z = -0.52;
      camel.add(neck);

      const head = new THREE.Mesh(camelHeadGeo, matDarkSilhouette);
      head.position.set(1.06, 2.12, 0);
      camel.add(head);

      const legs: THREE.Mesh[] = [];
      for (const [lx, lz] of [
        [0.44, 0.2],
        [0.44, -0.2],
        [-0.46, 0.2],
        [-0.46, -0.2],
      ]) {
        const leg = new THREE.Mesh(camelLegGeo, matDarkSilhouette);
        leg.position.set(lx, 0.58, lz);
        camel.add(leg);
        legs.push(leg);
      }

      const scale = 0.92 + (i % 3) * 0.08;
      camel.scale.setScalar(scale);
      this.caravanGroup.add(camel);
      this.camels.push({
        group: camel,
        legs,
        baseX: -10.5 + i * 2.8,
        zOffset: -4.6 + ((i % 2) * 0.65 - 0.32),
        phase: i * 1.15,
        scale,
      });
    }

    const guideRobeGeo = this.trackGeo(new THREE.ConeGeometry(0.32, 1.48, 8));
    const guideHeadGeo = this.trackGeo(new THREE.SphereGeometry(0.17, 8, 8));
    const staffGeo = this.trackGeo(new THREE.CylinderGeometry(0.022, 0.022, 1.85, 6));

    for (let g = 0; g < 4; g++) {
      const guide = new THREE.Group();
      const robe = new THREE.Mesh(guideRobeGeo, matDarkSilhouette);
      robe.position.y = 0.74;
      guide.add(robe);
      const head = new THREE.Mesh(guideHeadGeo, matDarkSilhouette);
      head.position.y = 1.62;
      guide.add(head);
      const staff = new THREE.Mesh(staffGeo, matCedarWood);
      staff.position.set(0.28, 0.92, 0.12);
      staff.rotation.z = -0.16;
      guide.add(staff);
      this.caravanGroup.add(guide);
      this.guides.push({
        group: guide,
        baseX: -8.8 + g * 4.8,
        zOffset: -4.0 + (g % 2) * 0.4,
        phase: g * 1.6,
      });
    }

    // 1c. Blowing GPU Sand-Wind Streaks (GPU shader driven purely by uTime)
    const streakCount = 240;
    const streakPositions = new Float32Array(streakCount * 3);
    const streakSeeds = new Float32Array(streakCount * 3);
    const windRng = mulberry32(314159);
    for (let i = 0; i < streakCount; i++) {
      streakPositions[i * 3 + 0] = (windRng() - 0.5) * 32;
      streakPositions[i * 3 + 1] = 0.35 + windRng() * 5.4;
      streakPositions[i * 3 + 2] = -14 + windRng() * 24;
      streakSeeds[i * 3 + 0] = windRng(); // phase
      streakSeeds[i * 3 + 1] = 0.65 + windRng() * 1.1; // speed
      streakSeeds[i * 3 + 2] = 6.0 + windRng() * 14.0; // size
    }
    const windGeo = this.trackGeo(new THREE.BufferGeometry());
    windGeo.setAttribute('position', new THREE.BufferAttribute(streakPositions, 3));
    windGeo.setAttribute('aSeed', new THREE.BufferAttribute(streakSeeds, 3));
    this.sandWindMat = this.trackExtraMat(
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uColor: { value: new THREE.Color('#f5cfa4') },
        },
        vertexShader: /* glsl */ `
          attribute vec3 aSeed;
          uniform float uTime;
          varying float vAlpha;
          void main() {
            vec3 p = position;
            float travel = mod(p.x + 16.0 + uTime * (4.2 * aSeed.y) + aSeed.x * 32.0, 32.0) - 16.0;
            p.x = travel;
            p.y += sin(uTime * 2.2 + aSeed.x * 12.0 + p.x * 0.35) * 0.22;
            vec4 mv = modelViewMatrix * vec4(p, 1.0);
            gl_Position = projectionMatrix * mv;
            gl_PointSize = clamp((aSeed.z * 22.0) / max(1.5, -mv.z), 3.0, 34.0);
            float edgeFade = smoothstep(-16.0, -11.0, travel) * (1.0 - smoothstep(11.0, 16.0, travel));
            vAlpha = edgeFade * 0.58;
          }
        `,
        fragmentShader: /* glsl */ `
          uniform vec3 uColor;
          varying float vAlpha;
          void main() {
            // Elongated horizontal wind-streak kernel
            vec2 c = gl_PointCoord - 0.5;
            float streak = exp(-(c.x * c.x * 6.0 + c.y * c.y * 62.0));
            if (streak < 0.06) discard;
            gl_FragColor = vec4(uColor, streak * vAlpha);
          }
        `,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    const windPoints = new THREE.Points(windGeo, this.sandWindMat);
    windPoints.userData.excludeFromSobel = true;
    windPoints.userData.skipSobelInk = true;
    this.set1Group.add(windPoints);

    // 1d. Shot 1 (0.0–3.5s): Macro 180kg Gold Ingot Stack & Brass Balance Weights
    const fgGroundY = evalSet1DuneHeight(0, 0);
    this.set1GoldStackGroup = new THREE.Group();
    this.set1GoldStackGroup.name = 'set1_gold_stack_180kg';
    this.set1GoldStackGroup.position.set(0, fgGroundY, 0.0);
    this.set1GoldStackGroup.scale.setScalar(1.28);
    this.set1Group.add(this.set1GoldStackGroup);

    const goldStandGeo = this.trackGeo(new THREE.CylinderGeometry(1.38, 1.56, 0.78, 8));
    const goldStand = new THREE.Mesh(goldStandGeo, matCedarWood);
    goldStand.position.y = 0.39;
    goldStand.castShadow = true;
    goldStand.receiveShadow = true;
    this.set1GoldStackGroup.add(goldStand);

    // Beveled Trapezoidal Gold Ingot Geometry (180kg stacked pyramid)
    const ingotShape = new THREE.Shape();
    ingotShape.moveTo(-0.22, 0);
    ingotShape.lineTo(0.22, 0);
    ingotShape.lineTo(0.16, 0.13);
    ingotShape.lineTo(-0.16, 0.13);
    ingotShape.closePath();
    const ingotGeo = this.trackGeo(
      new THREE.ExtrudeGeometry(ingotShape, {
        depth: 0.44,
        bevelEnabled: true,
        bevelSize: 0.018,
        bevelThickness: 0.018,
        bevelSegments: 2,
      })
    );
    ingotGeo.translate(0, 0, -0.22);

    // 3-tier pyramid of 15 beveled gold bars on left-center of merchant plinth
    const ingotLayers: Array<{ y: number; cols: number; rows: number }> = [
      { y: 0.8, cols: 3, rows: 3 },
      { y: 0.95, cols: 2, rows: 2 },
      { y: 1.1, cols: 1, rows: 2 },
    ];
    for (const layer of ingotLayers) {
      for (let r = 0; r < layer.rows; r++) {
        for (let c = 0; c < layer.cols; c++) {
          const bar = new THREE.Mesh(ingotGeo, (r + c) % 2 === 0 ? matGoldDinar : matGoldMolten);
          bar.position.set(
            -0.36 + (c - (layer.cols - 1) * 0.5) * 0.44,
            layer.y,
            (r - (layer.rows - 1) * 0.5) * 0.47
          );
          bar.rotation.y = (r % 2 === 0 ? 0.04 : -0.04);
          bar.castShadow = true;
          bar.receiveShadow = true;
          this.set1GoldStackGroup.add(bar);
        }
      }
    }

    // Brass Merchant Balance Scale + Heavy Calibration Weights (180kg read)
    const scaleBase = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.18, 0.24, 0.12, 12)),
      matIron
    );
    scaleBase.position.set(0.68, 0.84, 0.04);
    this.set1GoldStackGroup.add(scaleBase);

    const scalePost = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.035, 0.045, 0.96, 10)),
      matGoldDinar
    );
    scalePost.position.set(0.68, 1.32, 0.04);
    this.set1GoldStackGroup.add(scalePost);

    this.goldScaleBeam = new THREE.Group();
    this.goldScaleBeam.position.set(0.68, 1.76, 0.04);
    this.set1GoldStackGroup.add(this.goldScaleBeam);

    const beamBar = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.02, 0.02, 0.92, 8)),
      matGoldDinar
    );
    beamBar.rotation.z = Math.PI / 2;
    this.goldScaleBeam.add(beamBar);

    const panGeo = this.trackGeo(new THREE.CylinderGeometry(0.22, 0.14, 0.06, 14));
    const chainGeo = this.trackGeo(new THREE.CylinderGeometry(0.008, 0.008, 0.48, 6));
    const weightPts = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.12, 0.0),
      new THREE.Vector2(0.1, 0.16),
      new THREE.Vector2(0.045, 0.2),
      new THREE.Vector2(0.065, 0.25),
      new THREE.Vector2(0.0, 0.27),
    ];
    const weightGeo = this.trackGeo(new THREE.LatheGeometry(weightPts, 14));

    for (const side of [-1, 1]) {
      const sx = side * 0.42;
      const chain = new THREE.Mesh(chainGeo, matIron);
      chain.position.set(sx, -0.24, 0);
      this.goldScaleBeam.add(chain);

      const pan = new THREE.Mesh(panGeo, matGoldDinar);
      pan.position.set(sx, -0.49, 0);
      this.goldScaleBeam.add(pan);

      const w = new THREE.Mesh(weightGeo, side < 0 ? matGoldMolten : matIron);
      w.position.set(sx, -0.46, 0);
      w.scale.setScalar(side < 0 ? 0.95 : 1.15);
      this.goldScaleBeam.add(w);
    }

    // Extra heavy brass calibration weights resting on table front
    for (let wi = 0; wi < 3; wi++) {
      const wt = new THREE.Mesh(weightGeo, matIron);
      wt.position.set(0.32 + wi * 0.26, 0.78, 0.48 - wi * 0.06);
      wt.scale.setScalar(1.18 - wi * 0.22);
      wt.castShadow = true;
      this.set1GoldStackGroup.add(wt);
    }

    // 1e. Shot 2 (3.5–7.5s): Merchant Desk + Folding 3D Parchment (صكّ) + Robed Sleeve
    const deskBase = new THREE.Group();
    deskBase.name = 'set1_parchment_desk';
    deskBase.position.set(0, fgGroundY, 0.0);
    deskBase.scale.setScalar(1.32);
    this.set1DeskBase = deskBase;
    this.set1Group.add(deskBase);

    const standGeo = this.trackGeo(new THREE.CylinderGeometry(1.05, 1.32, 0.78, 8));
    const standMesh = new THREE.Mesh(standGeo, matCedarWood);
    standMesh.position.y = 0.39;
    standMesh.castShadow = true;
    standMesh.receiveShadow = true;
    deskBase.add(standMesh);

    const ledgerBoardGeo = this.trackGeo(new THREE.CylinderGeometry(1.18, 1.18, 0.08, 16));
    const ledgerBoard = new THREE.Mesh(ledgerBoardGeo, matCedarWood);
    ledgerBoard.position.y = 0.81;
    ledgerBoard.rotation.x = 0.24;
    ledgerBoard.castShadow = true;
    ledgerBoard.receiveShadow = true;
    deskBase.add(ledgerBoard);

    this.parchmentGroup = new THREE.Group();
    this.parchmentGroup.position.set(0, 1.18, 0.02);
    this.parchmentGroup.rotation.set(-0.32, 0.06, 0.0);
    deskBase.add(this.parchmentGroup);

    // Center parchment panel (صكّ calligraphy core)
    const centerParchGeo = this.trackGeo(new THREE.PlaneGeometry(0.54, 0.96, 10, 12));
    const centerParch = new THREE.Mesh(centerParchGeo, matParchment);
    centerParch.castShadow = true;
    centerParch.receiveShadow = true;
    this.parchmentGroup.add(centerParch);

    // Left & Right hinged folding wings that visibly fold inward over Shot 2 (3.5–7.5s)
    this.parchmentFoldLeft = new THREE.Group();
    this.parchmentFoldLeft.position.set(-0.27, 0, 0);
    this.parchmentGroup.add(this.parchmentFoldLeft);
    const leftWingGeo = this.trackGeo(new THREE.PlaneGeometry(0.42, 0.96, 8, 10));
    leftWingGeo.translate(-0.21, 0, 0);
    const leftWing = new THREE.Mesh(leftWingGeo, matParchment);
    leftWing.castShadow = true;
    this.parchmentFoldLeft.add(leftWing);

    this.parchmentFoldRight = new THREE.Group();
    this.parchmentFoldRight.position.set(0.27, 0, 0);
    this.parchmentGroup.add(this.parchmentFoldRight);
    const rightWingGeo = this.trackGeo(new THREE.PlaneGeometry(0.42, 0.96, 8, 10));
    rightWingGeo.translate(0.21, 0, 0);
    const rightWing = new THREE.Mesh(rightWingGeo, matParchment);
    rightWing.castShadow = true;
    this.parchmentFoldRight.add(rightWing);

    // 3D Crimson wax seal boss stamped onto the folded صكّ
    const sealGeo = this.trackGeo(new THREE.CylinderGeometry(0.088, 0.098, 0.036, 12));
    sealGeo.rotateX(Math.PI / 2);
    const seal = new THREE.Mesh(sealGeo, matWaxCrimson);
    seal.position.set(0.0, -0.18, 0.055);
    this.parchmentGroup.add(seal);

    // Merchant's draped indigo sleeve & hand reaching in to fold the صكّ note
    this.merchantSleeveGroup = new THREE.Group();
    this.merchantSleeveGroup.position.set(0.68, 1.36, 0.24);
    deskBase.add(this.merchantSleeveGroup);

    const sleeveGeo = this.trackGeo(new THREE.CylinderGeometry(0.18, 0.34, 1.15, 12));
    sleeveGeo.rotateZ(Math.PI * 0.42);
    const sleeveMesh = new THREE.Mesh(sleeveGeo, matDarkSilhouette);
    sleeveMesh.position.set(0.36, 0.14, 0.08);
    sleeveMesh.castShadow = true;
    this.merchantSleeveGroup.add(sleeveMesh);

    const cuffTrim = new THREE.Mesh(
      this.trackGeo(new THREE.TorusGeometry(0.18, 0.025, 8, 16)),
      matGoldDinar
    );
    cuffTrim.rotation.y = Math.PI * 0.45;
    cuffTrim.position.set(-0.18, 0.0, 0.02);
    this.merchantSleeveGroup.add(cuffTrim);

    const handGeo = this.trackGeo(new THREE.SphereGeometry(0.11, 10, 8));
    handGeo.scale(1.45, 0.62, 1.05);
    const handMesh = new THREE.Mesh(handGeo, matRammedEarth);
    handMesh.position.set(-0.34, -0.02, -0.02);
    this.merchantSleeveGroup.add(handMesh);

    // 1f. Shot 3 (7.5–12.5s): Tiny Lone Saharan Traveler Crossing 1600km of Dunes
    this.loneTravelerGroup = new THREE.Group();
    this.loneTravelerGroup.name = 'set1_lone_traveler';
    const loneRobe = new THREE.Mesh(guideRobeGeo, matDarkSilhouette);
    loneRobe.position.y = 0.74;
    loneRobe.castShadow = true;
    this.loneTravelerGroup.add(loneRobe);
    const loneHood = new THREE.Mesh(guideHeadGeo, matDarkSilhouette);
    loneHood.position.y = 1.62;
    this.loneTravelerGroup.add(loneHood);
    const loneCloak = new THREE.Mesh(
      this.trackGeo(new THREE.ConeGeometry(0.26, 0.95, 7)),
      matCamelPack
    );
    loneCloak.position.set(-0.22, 0.95, 0);
    loneCloak.rotation.z = 0.42;
    this.loneTravelerGroup.add(loneCloak);
    const loneStaff = new THREE.Mesh(staffGeo, matCedarWood);
    loneStaff.position.set(0.32, 0.94, 0.1);
    loneStaff.rotation.z = -0.18;
    this.loneTravelerGroup.add(loneStaff);
    this.loneTravelerGroup.scale.setScalar(0.82);
    this.set1Group.add(this.loneTravelerGroup);

    // 1g. Shot 4 (12.5–18.5s): Lone Stone Desert Well with Timber Pulley & Bucket
    this.desertWellGroup = new THREE.Group();
    this.desertWellGroup.name = 'set1_desert_well';
    const wellX = 2.8;
    const wellZ = -3.8;
    const wellGroundY = evalSet1DuneHeight(wellX, wellZ);
    this.desertWellGroup.position.set(wellX, wellGroundY - 0.1, wellZ);
    this.set1Group.add(this.desertWellGroup);

    const wellRingPts = [
      new THREE.Vector2(0.85, 0.0),
      new THREE.Vector2(1.22, 0.0),
      new THREE.Vector2(1.14, 1.05),
      new THREE.Vector2(1.2, 1.18),
      new THREE.Vector2(0.82, 1.18),
      new THREE.Vector2(0.78, 0.25),
    ];
    const wellParapet = new THREE.Mesh(
      this.trackGeo(new THREE.LatheGeometry(wellRingPts, 16)),
      matMudBrick
    );
    wellParapet.castShadow = true;
    wellParapet.receiveShadow = true;
    this.desertWellGroup.add(wellParapet);

    const wellPostGeo = this.trackGeo(new THREE.CylinderGeometry(0.08, 0.1, 2.75, 8));
    for (const side of [-1.05, 1.05]) {
      const post = new THREE.Mesh(wellPostGeo, matCedarWood);
      post.position.set(side, 1.95, 0);
      post.rotation.z = side * 0.08;
      post.castShadow = true;
      this.desertWellGroup.add(post);
    }
    const crossBeam = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.09, 0.09, 2.55, 8)),
      matCedarWood
    );
    crossBeam.rotation.z = Math.PI / 2;
    crossBeam.position.set(0, 3.12, 0);
    this.desertWellGroup.add(crossBeam);

    const pulleyWheel = new THREE.Mesh(
      this.trackGeo(new THREE.TorusGeometry(0.22, 0.045, 8, 16)),
      matIron
    );
    pulleyWheel.position.set(0, 2.88, 0);
    this.desertWellGroup.add(pulleyWheel);

    this.wellBucketPivot = new THREE.Group();
    this.wellBucketPivot.position.set(0, 2.88, 0);
    this.desertWellGroup.add(this.wellBucketPivot);

    const wellRope = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.02, 0.02, 1.65, 6)),
      matParchment
    );
    wellRope.position.y = -0.82;
    this.wellBucketPivot.add(wellRope);

    const bucketMesh = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.24, 0.17, 0.36, 10)),
      matCamelPack
    );
    bucketMesh.position.y = -1.68;
    this.wellBucketPivot.add(bucketMesh);

    // ========================================================================
    // SET 2 (12–22s | ochre_heat): Mud-Brick Mint Table + Molten Pour + Dinar
    // ========================================================================
    this.set2Group = new THREE.Group();
    this.set2Group.name = 'set2_gold_mint';
    this.set2Group.visible = false;
    this.root.add(this.set2Group);

    // Workshop earthen floor
    const mintFloorGeo = this.trackGeo(new THREE.CylinderGeometry(16, 16, 0.4, 32));
    const mintFloor = new THREE.Mesh(mintFloorGeo, matRammedEarthDark);
    mintFloor.position.y = -0.2;
    mintFloor.receiveShadow = true;
    this.set2Group.add(mintFloor);

    // Sculpted Mud-Brick Mint Table (tiered beveled plinth + arched forge niche)
    const tableShape = new THREE.Shape();
    tableShape.moveTo(-1.85, 0);
    tableShape.lineTo(1.85, 0);
    tableShape.lineTo(1.75, 1.04);
    tableShape.lineTo(-1.75, 1.04);
    tableShape.closePath();
    const forgeHole = new THREE.Path();
    forgeHole.moveTo(-0.55, 0);
    forgeHole.lineTo(0.55, 0);
    forgeHole.lineTo(0.55, 0.46);
    forgeHole.absarc(0, 0.46, 0.55, 0, Math.PI, false);
    forgeHole.closePath();
    tableShape.holes.push(forgeHole);

    const mintTableGeo = this.trackGeo(
      new THREE.ExtrudeGeometry(tableShape, {
        depth: 1.55,
        bevelEnabled: true,
        bevelThickness: 0.05,
        bevelSize: 0.04,
        bevelSegments: 2,
      })
    );
    mintTableGeo.translate(0, 0, -0.78);
    const mintTable = new THREE.Mesh(mintTableGeo, matMudBrick);
    mintTable.castShadow = true;
    mintTable.receiveShadow = true;
    this.set2Group.add(mintTable);

    // Glowing forge hearth embers inside the table arch
    const coalGeo = this.trackGeo(new THREE.DodecahedronGeometry(0.32, 1));
    coalGeo.scale(1.6, 0.55, 1.2);
    const coals = new THREE.Mesh(coalGeo, matGoldMolten);
    coals.position.set(0, 0.18, 0.0);
    this.set2Group.add(coals);

    // Background mud-brick arched mint screen wall
    const mintWallShape = new THREE.Shape();
    mintWallShape.moveTo(-6.5, 0);
    mintWallShape.lineTo(6.5, 0);
    mintWallShape.lineTo(6.5, 5.2);
    mintWallShape.lineTo(-6.5, 5.2);
    mintWallShape.closePath();
    for (const ax of [-2.8, 2.8]) {
      const h = new THREE.Path();
      h.moveTo(ax - 0.85, 1.2);
      h.lineTo(ax + 0.85, 1.2);
      h.lineTo(ax + 0.85, 3.1);
      h.absarc(ax, 3.1, 0.85, 0, Math.PI, false);
      h.closePath();
      mintWallShape.holes.push(h);
    }
    const mintWallGeo = this.trackGeo(
      new THREE.ExtrudeGeometry(mintWallShape, {
        depth: 0.55,
        bevelEnabled: true,
        bevelSize: 0.04,
        bevelThickness: 0.04,
        bevelSegments: 1,
      })
    );
    const mintWall = new THREE.Mesh(mintWallGeo, matRammedEarth);
    mintWall.position.set(0, 0, -3.6);
    mintWall.receiveShadow = true;
    this.set2Group.add(mintWall);

    // 3D Ceramic Coin Mould (beveled clay slab with 5 recessed circular cavities)
    const mouldGroup = new THREE.Group();
    mouldGroup.position.set(0.08, 1.12, 0.08);
    this.set2Group.add(mouldGroup);

    const mouldSlabGeo = this.trackGeo(new THREE.CylinderGeometry(0.68, 0.74, 0.14, 16));
    const mouldSlab = new THREE.Mesh(mouldSlabGeo, matCeramicMould);
    mouldSlab.castShadow = true;
    mouldSlab.receiveShadow = true;
    mouldGroup.add(mouldSlab);

    const cavityRingGeo = this.trackGeo(new THREE.TorusGeometry(0.145, 0.025, 8, 18));
    cavityRingGeo.rotateX(Math.PI / 2);
    const fillDiscGeo = this.trackGeo(new THREE.CylinderGeometry(0.132, 0.132, 0.026, 16));
    const cavityCoords: Array<[number, number]> = [
      [0, 0],
      [0.32, 0.06],
      [-0.32, -0.04],
      [0.08, -0.32],
      [-0.08, 0.32],
    ];
    for (const [cx, cz] of cavityCoords) {
      const ring = new THREE.Mesh(cavityRingGeo, matRammedEarthDark);
      ring.position.set(cx, 0.072, cz);
      mouldGroup.add(ring);

      const disc = new THREE.Mesh(fillDiscGeo, matGoldMolten);
      disc.position.set(cx, 0.058, cz);
      disc.scale.set(0.01, 1, 0.01);
      mouldGroup.add(disc);
      this.mouldFillDiscs.push(disc);
    }

    // Tilting Lathe Crucible + Iron Tongs
    this.cruciblePivot = new THREE.Group();
    this.cruciblePivot.position.set(-0.56, 2.08, -0.05);
    this.set2Group.add(this.cruciblePivot);

    const cruciblePts = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.16, 0.02),
      new THREE.Vector2(0.26, 0.18),
      new THREE.Vector2(0.28, 0.42),
      new THREE.Vector2(0.23, 0.45),
      new THREE.Vector2(0.18, 0.18),
      new THREE.Vector2(0.0, 0.08),
    ];
    const crucibleMesh = new THREE.Mesh(
      this.trackGeo(new THREE.LatheGeometry(cruciblePts, 18)),
      matIron
    );
    crucibleMesh.position.set(0, -0.22, 0);
    crucibleMesh.castShadow = true;
    this.cruciblePivot.add(crucibleMesh);

    const moltenPool = new THREE.Mesh(
      this.trackGeo(new THREE.CircleGeometry(0.22, 16)),
      matGoldMolten
    );
    moltenPool.rotation.x = -Math.PI / 2;
    moltenPool.position.set(0, 0.16, 0);
    this.cruciblePivot.add(moltenPool);

    const tongsMesh = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.024, 0.028, 1.35, 8)),
      matIron
    );
    tongsMesh.rotation.z = Math.PI / 2;
    tongsMesh.position.set(-0.78, 0.04, 0);
    this.cruciblePivot.add(tongsMesh);

    // Animated Flowing Molten Gold Stream (TubeGeometry + flowing emissive GLSL shader)
    const pourCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.34, 2.04, 0.02),
      new THREE.Vector3(-0.14, 1.88, 0.05),
      new THREE.Vector3(0.01, 1.54, 0.07),
      new THREE.Vector3(0.08, 1.18, 0.08),
    ]);
    const streamGeo = this.trackGeo(new THREE.TubeGeometry(pourCurve, 28, 0.036, 10, false));
    this.moltenStreamMat = this.trackExtraMat(
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uOpacity: { value: 1.0 },
        },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uTime;
          uniform float uOpacity;
          varying vec2 vUv;
          void main() {
            float flow = sin(vUv.x * 26.0 - uTime * 16.0) * 0.5 + 0.5;
            float core = 1.0 - abs(vUv.y - 0.5) * 1.4;
            vec3 col = mix(vec3(1.15, 0.55, 0.08), vec3(1.85, 1.42, 0.55), flow * 0.55 + core * 0.45);
            gl_FragColor = vec4(col, uOpacity);
          }
        `,
        transparent: true,
        toneMapped: false,
      })
    );
    this.moltenStreamMesh = new THREE.Mesh(streamGeo, this.moltenStreamMat);
    this.moltenStreamMesh.userData.excludeFromSobel = true;
    this.moltenStreamMesh.userData.skipSobelInk = true;
    this.set2Group.add(this.moltenStreamMesh);

    // Rising Glowing Embers (GPU shader Points)
    const emberCount = 150;
    const emberPos = new Float32Array(emberCount * 3);
    const emberSeeds = new Float32Array(emberCount * 3);
    const emberRng = mulberry32(77312);
    for (let i = 0; i < emberCount; i++) {
      emberPos[i * 3 + 0] = (emberRng() - 0.5) * 2.4;
      emberPos[i * 3 + 1] = 0.8 + emberRng() * 2.8;
      emberPos[i * 3 + 2] = (emberRng() - 0.5) * 2.2;
      emberSeeds[i * 3 + 0] = emberRng();
      emberSeeds[i * 3 + 1] = 0.55 + emberRng() * 1.15;
      emberSeeds[i * 3 + 2] = 5.0 + emberRng() * 9.0;
    }
    const emberGeo = this.trackGeo(new THREE.BufferGeometry());
    emberGeo.setAttribute('position', new THREE.BufferAttribute(emberPos, 3));
    emberGeo.setAttribute('aSeed', new THREE.BufferAttribute(emberSeeds, 3));
    this.embersMat = this.trackExtraMat(
      new THREE.ShaderMaterial({
        uniforms: { uTime: { value: 0 } },
        vertexShader: /* glsl */ `
          attribute vec3 aSeed;
          uniform float uTime;
          varying float vLife;
          void main() {
            float cycle = fract(aSeed.x + uTime * 0.34 * aSeed.y);
            vec3 p = position;
            p.y = 0.95 + cycle * 2.9;
            p.x += sin(uTime * 2.8 + aSeed.x * 19.0 + cycle * 6.0) * 0.28;
            p.z += cos(uTime * 2.3 + aSeed.x * 13.0 + cycle * 5.0) * 0.24;
            vec4 mv = modelViewMatrix * vec4(p, 1.0);
            gl_Position = projectionMatrix * mv;
            gl_PointSize = clamp((aSeed.z * (1.0 - cycle * 0.55) * 14.0) / max(1.2, -mv.z), 2.5, 18.0);
            vLife = sin(cycle * 3.14159);
          }
        `,
        fragmentShader: /* glsl */ `
          varying float vLife;
          void main() {
            float d = length(gl_PointCoord - 0.5);
            if (d > 0.5) discard;
            float glow = smoothstep(0.5, 0.04, d);
            vec3 col = mix(vec3(1.3, 0.45, 0.08), vec3(1.9, 1.55, 0.65), glow);
            gl_FragColor = vec4(col, glow * vLife * 0.9);
          }
        `,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      })
    );
    const emberPoints = new THREE.Points(emberGeo, this.embersMat);
    emberPoints.userData.excludeFromSobel = true;
    emberPoints.userData.skipSobelInk = true;
    this.set2Group.add(emberPoints);

    // Hero Stamped 3D Gold Dinar (rises & spins into focus 17–22s)
    this.heroDinarGroup = new THREE.Group();
    this.heroDinarGroup.position.set(0.0, 1.55, -0.05);
    this.set2Group.add(this.heroDinarGroup);

    const dinarBody = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.38, 0.38, 0.055, 32)),
      matGoldDinar
    );
    dinarBody.rotation.x = Math.PI / 2;
    dinarBody.castShadow = true;
    this.heroDinarGroup.add(dinarBody);

    const dinarRim = new THREE.Mesh(
      this.trackGeo(new THREE.TorusGeometry(0.38, 0.028, 10, 32)),
      matGoldMolten
    );
    this.heroDinarGroup.add(dinarRim);

    // Shot 6 (23.0–28.5s): 3D Bronze Minting Hammer + Ledger Book & Wax Seal Stamp
    this.mintHammerPivot = new THREE.Group();
    this.mintHammerPivot.position.set(0.95, 2.02, -0.05);
    this.set2Group.add(this.mintHammerPivot);

    const hammerHandle = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.035, 0.042, 1.18, 10)),
      matCedarWood
    );
    hammerHandle.rotation.z = Math.PI / 2;
    hammerHandle.position.set(-0.48, 0, 0);
    hammerHandle.castShadow = true;
    this.mintHammerPivot.add(hammerHandle);

    const hammerHead = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.14, 0.16, 0.44, 8)),
      matIron
    );
    hammerHead.position.set(-0.96, -0.04, 0);
    hammerHead.castShadow = true;
    this.mintHammerPivot.add(hammerHead);

    const hammerCap = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.15, 0.15, 0.08, 12)),
      matGoldDinar
    );
    hammerCap.position.set(-0.96, -0.26, 0);
    this.mintHammerPivot.add(hammerCap);

    // Open Merchant Ledger & Brass Seal Stamp resting on the right mint bench
    this.ledgerSealGroup = new THREE.Group();
    this.ledgerSealGroup.position.set(1.06, 1.09, 0.24);
    this.ledgerSealGroup.rotation.y = -0.26;
    this.set2Group.add(this.ledgerSealGroup);

    const ledgerCover = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.56, 0.58, 0.06, 4)),
      matCedarWood
    );
    ledgerCover.rotation.y = Math.PI / 4;
    ledgerCover.scale.set(1.25, 1, 0.92);
    this.ledgerSealGroup.add(ledgerCover);

    const ledgerPage = new THREE.Mesh(
      this.trackGeo(new THREE.PlaneGeometry(0.84, 0.62)),
      matParchment
    );
    ledgerPage.rotation.x = -Math.PI / 2;
    ledgerPage.position.y = 0.038;
    this.ledgerSealGroup.add(ledgerPage);

    const ledgerWax = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.09, 0.1, 0.028, 12)),
      matWaxCrimson
    );
    ledgerWax.position.set(0.14, 0.048, 0.08);
    this.ledgerSealGroup.add(ledgerWax);

    const stampPts = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.09, 0.0),
      new THREE.Vector2(0.075, 0.06),
      new THREE.Vector2(0.038, 0.14),
      new THREE.Vector2(0.065, 0.26),
      new THREE.Vector2(0.0, 0.31),
    ];
    this.ledgerStampMesh = new THREE.Mesh(
      this.trackGeo(new THREE.LatheGeometry(stampPts, 14)),
      matGoldDinar
    );
    this.ledgerStampMesh.position.set(0.14, 0.32, 0.08);
    this.ledgerSealGroup.add(this.ledgerStampMesh);

    // Shot 7 (28.5–32.5s): Creeping Eclipse Shadow Veil gliding over the Gold Dinar
    this.dinarShadowMat = this.trackExtraMat(
      new THREE.MeshBasicMaterial({
        color: new THREE.Color('#180a06'),
        transparent: true,
        opacity: 0.78,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    this.dinarShadowVeil = new THREE.Mesh(
      this.trackGeo(new THREE.PlaneGeometry(1.5, 1.5)),
      this.dinarShadowMat
    );
    this.dinarShadowVeil.position.set(-1.35, 1.62, 0.42);
    this.dinarShadowVeil.visible = false;
    this.dinarShadowVeil.userData.excludeFromSobel = true;
    this.dinarShadowVeil.userData.skipSobelInk = true;
    this.set2Group.add(this.dinarShadowVeil);

    // ========================================================================
    // SET 3 (32.5–65.0s): East Caravan, Gate, Rope Pullers, Collapse, Siege, Mud Houses & Quarry
    // ========================================================================
    this.set3Group = new THREE.Group();
    this.set3Group.name = 'set3_sijilmasa_gate';
    this.set3Group.visible = false;
    this.root.add(this.set3Group);

    // City courtyard & desert floor
    const gateGroundGeo = this.trackGeo(new THREE.PlaneGeometry(70, 70, 24, 24));
    gateGroundGeo.rotateX(-Math.PI / 2);
    const gateGround = new THREE.Mesh(gateGroundGeo, matRammedEarthDark);
    gateGround.receiveShadow = true;
    this.set3Group.add(gateGround);

    // Sub-group containing the Triple-Arch Gate, Watchtowers, Courtyard, Blocks & Sand Wave
    this.gateArchitectureGroup = new THREE.Group();
    this.gateArchitectureGroup.name = 'set3_gate_architecture';
    this.set3Group.add(this.gateArchitectureGroup);

    // Triple-Arched Sijilmasa Monumental Gateway (ExtrudeGeometry + 3 horseshoe arches)
    const gateW = 14.8;
    const gateH = 6.8;
    const gateShape = new THREE.Shape();
    gateShape.moveTo(-gateW * 0.5, 0);
    gateShape.lineTo(gateW * 0.5, 0);
    gateShape.lineTo(gateW * 0.5, gateH);
    gateShape.lineTo(-gateW * 0.5, gateH);
    gateShape.closePath();

    const archSpecs = [
      { cx: -4.2, hw: 1.35, springY: 2.85, r: 1.42 },
      { cx: 0.0, hw: 1.85, springY: 3.45, r: 1.95 },
      { cx: 4.2, hw: 1.35, springY: 2.85, r: 1.42 },
    ];
    for (const a of archSpecs) {
      const hole = new THREE.Path();
      hole.moveTo(a.cx - a.hw, 0);
      hole.lineTo(a.cx + a.hw, 0);
      hole.lineTo(a.cx + a.hw, a.springY);
      hole.absarc(a.cx, a.springY, a.r, -0.1, Math.PI + 0.1, false);
      hole.closePath();
      gateShape.holes.push(hole);
    }

    const gateWallGeo = this.trackGeo(
      new THREE.ExtrudeGeometry(gateShape, {
        depth: 1.6,
        bevelEnabled: true,
        bevelSize: 0.08,
        bevelThickness: 0.08,
        bevelSegments: 2,
        curveSegments: 22,
      })
    );
    gateWallGeo.translate(0, 0, -0.8);
    const gateWall = new THREE.Mesh(gateWallGeo, matRammedEarth);
    gateWall.castShadow = true;
    gateWall.receiveShadow = true;
    this.gateArchitectureGroup.add(gateWall);

    // Flanking Battered Watchtowers
    const towerGeo = this.trackGeo(new THREE.CylinderGeometry(1.75, 2.25, 8.6, 4));
    towerGeo.rotateY(Math.PI / 4);
    for (const tx of [-8.8, 8.8]) {
      const tower = new THREE.Mesh(towerGeo, matRammedEarth);
      tower.position.set(tx, 4.3, 0.25);
      tower.castShadow = true;
      tower.receiveShadow = true;
      this.gateArchitectureGroup.add(tower);

      const capGeo = this.trackGeo(new THREE.CylinderGeometry(1.88, 1.78, 0.55, 4));
      capGeo.rotateY(Math.PI / 4);
      const cap = new THREE.Mesh(capGeo, matRammedEarthDark);
      cap.position.set(tx, 8.85, 0.25);
      this.gateArchitectureGroup.add(cap);
    }

    // Inner Mosque Courtyard Arcade Columns
    const courtyardColGeo = this.trackGeo(new THREE.CylinderGeometry(0.32, 0.38, 4.4, 8));
    const courtyardCapGeo = this.trackGeo(new THREE.CylinderGeometry(0.55, 0.34, 0.42, 8));
    for (let row = 0; row < 2; row++) {
      const cz = -4.2 - row * 3.8;
      for (const cx of [-5.2, -1.8, 1.8, 5.2]) {
        const col = new THREE.Mesh(courtyardColGeo, matMudBrick);
        col.position.set(cx, 2.2, cz);
        col.castShadow = true;
        col.receiveShadow = true;
        this.gateArchitectureGroup.add(col);
        const cap = new THREE.Mesh(courtyardCapGeo, matRammedEarth);
        cap.position.set(cx, 4.5, cz);
        this.gateArchitectureGroup.add(cap);
      }
    }

    // 36 Discrete Collapsing Rammed-Earth Wall Blocks (topple in Shot 11: 44.0–48.5s!)
    const blockRng = mulberry32(283601);
    const blockBaseGeo = this.trackGeo(new THREE.CylinderGeometry(0.68, 0.72, 0.78, 4));
    blockBaseGeo.rotateY(Math.PI / 4);

    for (let i = 0; i < 36; i++) {
      const tier = Math.floor(i / 12);
      const col = i % 12;
      const bx = -6.6 + col * 1.2 + (tier % 2) * 0.28;
      const by = 6.95 + tier * 0.74;
      const bz = (blockRng() - 0.5) * 0.55;

      const scaleX = 0.85 + blockRng() * 0.45;
      const scaleY = 0.78 + blockRng() * 0.38;
      const scaleZ = 0.8 + blockRng() * 0.42;

      const mesh = new THREE.Mesh(blockBaseGeo, i % 3 === 0 ? matRammedEarthDark : matRammedEarth);
      mesh.scale.set(scaleX, scaleY, scaleZ);
      mesh.position.set(bx, by, bz);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.gateArchitectureGroup.add(mesh);

      // Deterministic collapse wave propagating outward during Shot 11 (44.0s -> 46.8s)
      const waveOrder = Math.abs(bx + 1.0) / 7.8;
      const fallStartSec = 44.0 + waveOrder * 1.85 + (2 - tier) * 0.32 + blockRng() * 0.25;
      const forwardDir = blockRng() > 0.25 ? 1 : -1;

      this.collapsingBlocks.push({
        mesh,
        basePos: new THREE.Vector3(bx, by, bz),
        baseRot: new THREE.Euler(0, 0, 0),
        fallStartSec,
        vx: (blockRng() - 0.5) * 2.8 + Math.sign(bx || 1) * 0.7,
        vy: 1.2 + blockRng() * 2.1,
        vz: forwardDir * (2.4 + blockRng() * 3.8),
        spinX: (blockRng() - 0.5) * 5.2,
        spinY: (blockRng() - 0.5) * 4.4,
        spinZ: (blockRng() - 0.5) * 5.2,
        halfH: 0.39 * scaleY,
      });
    }

    // Billowing Collapse Dust Plumes (Shot 11: 44.2–48.5s)
    const dustGeo = this.trackGeo(new THREE.IcosahedronGeometry(1.15, 2));
    for (let d = 0; d < 10; d++) {
      const cloud = new THREE.Mesh(dustGeo, matDustPlume);
      cloud.position.set(-5.8 + d * 1.3, 0.8 + (d % 3) * 0.5, 2.2 + (d % 2) * 1.4);
      cloud.scale.setScalar(0.01);
      cloud.visible = false;
      this.gateArchitectureGroup.add(cloud);
      this.collapseDustClouds.push(cloud);
    }

    // 3D Rising Sand-Dune Wave swallowing gate & courtyard (Shots 13–15: 51.5–65.0s)
    const waveGeo = this.trackGeo(new THREE.PlaneGeometry(46, 38, 60, 48));
    waveGeo.rotateX(-Math.PI / 2);
    const wp = waveGeo.attributes.position as THREE.BufferAttribute;
    this.sandWaveBaseY = new Float32Array(wp.count);
    for (let i = 0; i < wp.count; i++) {
      const wx = wp.getX(i);
      const wz = wp.getZ(i);
      const crest =
        Math.sin(wx * 0.16 + wz * 0.14) * 1.15 +
        Math.cos(wx * 0.09 - wz * 0.18) * 0.95 +
        Math.exp(-Math.pow((wz + 1.5) * 0.12, 2)) * 1.65;
      this.sandWaveBaseY[i] = crest;
      wp.setY(i, crest);
    }
    waveGeo.computeVertexNormals();
    this.sandWaveMesh = new THREE.Mesh(waveGeo, matSand);
    this.sandWaveMesh.position.set(0, -4.5, -2.5);
    this.sandWaveMesh.receiveShadow = true;
    this.gateArchitectureGroup.add(this.sandWaveMesh);

    // Shot 8 (32.5–35.5s): High-Angle Caravan Silhouettes Veering East Toward Timbuktu
    this.eastCaravanGroup = new THREE.Group();
    this.eastCaravanGroup.name = 'set3_east_caravan_timbuktu';
    this.eastCaravanGroup.visible = false;
    this.set3Group.add(this.eastCaravanGroup);

    const eastDune = new THREE.Mesh(duneGeo, matSand);
    eastDune.position.set(0, -0.4, 0);
    eastDune.receiveShadow = true;
    this.eastCaravanGroup.add(eastDune);

    for (let i = 0; i < 6; i++) {
      const camel = new THREE.Group();
      const torso = new THREE.Mesh(camelTorsoGeo, matDarkSilhouette);
      torso.position.set(0, 1.32, 0);
      torso.castShadow = true;
      camel.add(torso);
      const hump = new THREE.Mesh(camelHumpGeo, matDarkSilhouette);
      hump.position.set(-0.04, 1.72, 0);
      camel.add(hump);
      const neck = new THREE.Mesh(camelNeckGeo, matDarkSilhouette);
      neck.position.set(0.76, 1.72, 0);
      neck.rotation.z = -0.52;
      camel.add(neck);
      const head = new THREE.Mesh(camelHeadGeo, matDarkSilhouette);
      head.position.set(1.06, 2.12, 0);
      camel.add(head);
      const legs: THREE.Mesh[] = [];
      for (const [lx, lz] of [
        [0.44, 0.2],
        [0.44, -0.2],
        [-0.46, 0.2],
        [-0.46, -0.2],
      ]) {
        const leg = new THREE.Mesh(camelLegGeo, matDarkSilhouette);
        leg.position.set(lx, 0.58, lz);
        camel.add(leg);
        legs.push(leg);
      }
      camel.scale.setScalar(1.05);
      this.eastCaravanGroup.add(camel);
      this.eastCamels.push({
        group: camel,
        legs,
        baseX: -5.5 + i * 2.35,
        zOffset: 2.2 - i * 1.15,
        phase: i * 1.05,
        scale: 1.05,
      });
    }

    // Shot 10 (39.0–44.0s): Citizens Hauling Taut Ropes Against Towering Mud-Brick Walls
    this.ropePullersGroup = new THREE.Group();
    this.ropePullersGroup.name = 'set3_citizens_pulling_ropes';
    this.ropePullersGroup.visible = false;
    this.set3Group.add(this.ropePullersGroup);

    const ropeAnchors: Array<{ topX: number; groundX: number; groundZ: number }> = [
      { topX: -3.2, groundX: -2.6, groundZ: 4.4 },
      { topX: 0.0, groundX: 0.2, groundZ: 4.8 },
      { topX: 3.1, groundX: 2.8, groundZ: 4.3 },
    ];
    for (let ri = 0; ri < ropeAnchors.length; ri++) {
      const ra = ropeAnchors[ri];
      const ropeCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(ra.topX, 7.1, 0.45),
        new THREE.Vector3((ra.topX + ra.groundX) * 0.5, 3.7, ra.groundZ * 0.55),
        new THREE.Vector3(ra.groundX, 1.15, ra.groundZ),
      ]);
      const ropeMesh = new THREE.Mesh(
        this.trackGeo(new THREE.TubeGeometry(ropeCurve, 18, 0.048, 8, false)),
        matParchment
      );
      ropeMesh.castShadow = true;
      this.ropePullersGroup.add(ropeMesh);

      // 2 leaning citizen silhouettes per rope
      for (let p = 0; p < 2; p++) {
        const fig = new THREE.Group();
        const body = new THREE.Mesh(guideRobeGeo, matDarkSilhouette);
        body.position.y = 0.74;
        body.castShadow = true;
        fig.add(body);
        const head = new THREE.Mesh(guideHeadGeo, matDarkSilhouette);
        head.position.y = 1.62;
        fig.add(head);
        const arm = new THREE.Mesh(
          this.trackGeo(new THREE.CylinderGeometry(0.06, 0.05, 0.78, 6)),
          matDarkSilhouette
        );
        arm.rotation.x = Math.PI * 0.35;
        arm.position.set(0, 1.24, -0.32);
        fig.add(arm);

        const baseZ = ra.groundZ - 0.5 + p * 0.95;
        fig.position.set(ra.groundX + (p === 0 ? -0.18 : 0.16), 0, baseZ);
        fig.rotation.x = 0.28; // Leaning back hauling rope
        this.ropePullersGroup.add(fig);
        this.ropePullerFigures.push({
          group: fig,
          phase: ri * 0.9 + p * 0.4,
          baseZ,
        });
      }
    }

    // Shot 12 (48.5–51.5s): 1818 Siege Silhouettes on Ridge + Towering Smoke Plumes
    this.siegeRidgeGroup = new THREE.Group();
    this.siegeRidgeGroup.name = 'set3_1818_siege_ridge';
    this.siegeRidgeGroup.visible = false;
    this.set3Group.add(this.siegeRidgeGroup);

    const ridgeGeo = this.trackGeo(new THREE.CylinderGeometry(6.8, 13.5, 4.4, 24));
    ridgeGeo.scale(1.65, 1.0, 0.52);
    const ridgeMesh = new THREE.Mesh(ridgeGeo, matRammedEarthDark);
    ridgeMesh.position.set(0, 1.1, -3.5);
    ridgeMesh.receiveShadow = true;
    this.siegeRidgeGroup.add(ridgeMesh);

    const lanceGeo = this.trackGeo(new THREE.CylinderGeometry(0.032, 0.032, 3.6, 6));
    const bannerGeo = this.trackGeo(new THREE.PlaneGeometry(1.15, 0.42, 6, 2));
    for (let s = 0; s < 7; s++) {
      const sx = -5.4 + s * 1.8;
      const sy = 3.15 - Math.abs(sx) * 0.08;
      const warrior = new THREE.Group();
      warrior.position.set(sx, sy, -3.1 + (s % 2) * 0.45);
      const cloak = new THREE.Mesh(guideRobeGeo, matDarkSilhouette);
      cloak.position.y = 0.82;
      cloak.scale.set(1.25, 1.15, 1.15);
      warrior.add(cloak);
      const wHead = new THREE.Mesh(guideHeadGeo, matDarkSilhouette);
      wHead.position.y = 1.82;
      warrior.add(wHead);
      const lance = new THREE.Mesh(lanceGeo, matDarkSilhouette);
      lance.position.set(0.35, 1.9, 0.08);
      lance.rotation.z = -0.18 + (s % 3) * 0.06;
      warrior.add(lance);
      if (s % 2 === 1) {
        const banner = new THREE.Mesh(bannerGeo, matWaxCrimson);
        banner.position.set(0.95, 3.25, 0.08);
        warrior.add(banner);
        this.siegeBanners.push(banner);
      }
      this.siegeRidgeGroup.add(warrior);
    }

    for (let sp = 0; sp < 9; sp++) {
      const plume = new THREE.Mesh(dustGeo, matDustPlume);
      const col = sp % 3;
      const tier = Math.floor(sp / 3);
      plume.position.set(-4.2 + col * 4.2, 2.2 + tier * 2.1, -5.8 - col * 0.6);
      plume.scale.setScalar(1.3 + tier * 0.65);
      this.siegeRidgeGroup.add(plume);
      this.siegeSmokePlumes.push(plume);
    }

    // Shot 14 (54.5–60.0s): 9 Multi-Part 3D Vernacular Mud Houses Rising Over Mosque Courtyard
    this.mudHousesGroup = new THREE.Group();
    this.mudHousesGroup.name = 'set3_mud_houses_rising';
    this.mudHousesGroup.visible = false;
    this.set3Group.add(this.mudHousesGroup);

    const houseSpecs: Array<{
      x: number;
      z: number;
      w: number;
      h: number;
      d: number;
      rotY: number;
      delay: number;
    }> = [
      { x: -4.2, z: -3.2, w: 2.3, h: 2.4, d: 2.1, rotY: 0.08, delay: 0.0 },
      { x: -1.1, z: -4.6, w: 2.8, h: 2.9, d: 2.4, rotY: -0.05, delay: 0.08 },
      { x: 2.4, z: -3.6, w: 2.5, h: 2.5, d: 2.2, rotY: 0.12, delay: 0.16 },
      { x: 4.8, z: -1.8, w: 2.2, h: 2.2, d: 2.0, rotY: -0.1, delay: 0.24 },
      { x: -3.6, z: -0.2, w: 2.4, h: 2.1, d: 2.0, rotY: 0.14, delay: 0.32 },
      { x: 0.2, z: -1.6, w: 3.0, h: 3.1, d: 2.5, rotY: 0.02, delay: 0.14 },
      { x: 3.2, z: 0.8, w: 2.1, h: 2.0, d: 1.9, rotY: -0.12, delay: 0.4 },
      { x: -1.6, z: 1.4, w: 2.2, h: 1.9, d: 1.8, rotY: 0.06, delay: 0.45 },
      { x: -5.4, z: -6.2, w: 2.6, h: 2.6, d: 2.3, rotY: -0.04, delay: 0.2 },
    ];
    const houseBodyGeo = this.trackGeo(new THREE.CylinderGeometry(0.68, 0.74, 1.0, 4));
    houseBodyGeo.rotateY(Math.PI / 4);
    const houseDoorGeo = this.trackGeo(new THREE.CylinderGeometry(0.28, 0.28, 0.88, 8));
    const roofBeamGeo = this.trackGeo(new THREE.CylinderGeometry(0.05, 0.05, 1.28, 6));
    roofBeamGeo.rotateX(Math.PI / 2);

    for (const hs of houseSpecs) {
      const hGrp = new THREE.Group();
      hGrp.position.set(hs.x, 1.2, hs.z);
      hGrp.rotation.y = hs.rotY;

      const body = new THREE.Mesh(houseBodyGeo, matMudBrick);
      body.scale.set(hs.w, hs.h, hs.d);
      body.position.y = hs.h * 0.5;
      body.castShadow = true;
      body.receiveShadow = true;
      hGrp.add(body);

      const parapet = new THREE.Mesh(houseBodyGeo, matRammedEarth);
      parapet.scale.set(hs.w * 1.04, 0.28, hs.d * 1.04);
      parapet.position.y = hs.h + 0.12;
      hGrp.add(parapet);

      const door = new THREE.Mesh(houseDoorGeo, matRammedEarthDark);
      door.position.set(0, 0.44, hs.d * 0.48);
      hGrp.add(door);

      for (const bx of [-hs.w * 0.28, 0, hs.w * 0.28]) {
        const beam = new THREE.Mesh(roofBeamGeo, matCedarWood);
        beam.position.set(bx, hs.h - 0.16, 0);
        beam.scale.z = hs.d * 0.92;
        hGrp.add(beam);
      }

      this.mudHousesGroup.add(hGrp);
      this.mudHouses.push({ group: hGrp, targetY: 2.35, delay: hs.delay });
    }

    // Shot 15 (60.0–65.0s): Sand Quarry Terraces & Stratified Rubbish / Spoil Mounds
    this.quarryRubbishGroup = new THREE.Group();
    this.quarryRubbishGroup.name = 'set3_sand_quarry_rubbish';
    this.quarryRubbishGroup.visible = false;
    this.set3Group.add(this.quarryRubbishGroup);

    const quarryRng = mulberry32(606501);
    const moundGeo = this.trackGeo(new THREE.DodecahedronGeometry(1.55, 1));
    for (let m = 0; m < 16; m++) {
      const mound = new THREE.Mesh(
        moundGeo,
        m % 3 === 0 ? matRammedEarthDark : m % 2 === 0 ? matSand : matMudBrick
      );
      const mx = -6.8 + (m % 5) * 3.2 + (quarryRng() - 0.5) * 1.4;
      const mz = -4.5 + Math.floor(m / 5) * 2.8 + (quarryRng() - 0.5) * 1.1;
      const sy = 0.55 + quarryRng() * 0.85;
      mound.position.set(mx, 2.25 + sy * 0.65, mz);
      mound.scale.set(1.25 + quarryRng() * 0.9, sy, 1.15 + quarryRng() * 0.85);
      mound.rotation.set(quarryRng() * 0.4, quarryRng() * Math.PI, quarryRng() * 0.4);
      mound.castShadow = true;
      mound.receiveShadow = true;
      this.quarryRubbishGroup.add(mound);
    }

    // Timber sand-sifting quarry screens & rusted debris planks
    for (let f = 0; f < 3; f++) {
      const screenFrame = new THREE.Group();
      screenFrame.position.set(-2.6 + f * 2.9, 2.85, 1.2 - f * 0.6);
      screenFrame.rotation.set(-0.42, 0.25 - f * 0.2, 0.08);
      for (const sx of [-0.65, 0.65]) {
        const rail = new THREE.Mesh(
          this.trackGeo(new THREE.CylinderGeometry(0.05, 0.05, 1.8, 6)),
          matCedarWood
        );
        rail.position.x = sx;
        screenFrame.add(rail);
      }
      const meshGrid = new THREE.Mesh(
        this.trackGeo(new THREE.PlaneGeometry(1.2, 1.6)),
        matIron
      );
      screenFrame.add(meshGrid);
      this.quarryRubbishGroup.add(screenFrame);
    }

    // ========================================================================
    // SET 4 (65.0–83.0s | night_campfire): Cross-Section Cutaway + Night Pit + Mould
    // ========================================================================
    this.set4Group = new THREE.Group();
    this.set4Group.name = 'set4_excavation_trench';
    this.set4Group.visible = false;
    this.root.add(this.set4Group);

    // 4a. Open Excavation Pit Group (Shots 17–19: 69.5–83.0s)
    this.set4PitGroup = new THREE.Group();
    this.set4PitGroup.name = 'set4_open_excavation_pit';
    this.set4Group.add(this.set4PitGroup);

    // Trench floor bed (dark sand)
    const trenchFloor = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(14, 14, 0.3, 28)),
      matTrenchEarth
    );
    trenchFloor.position.y = -0.15;
    trenchFloor.receiveShadow = true;
    this.set4PitGroup.add(trenchFloor);

    // Stepped Terraced Excavation Trench Walls framing the pit on 3 sides (open +Z for camera)
    const trenchWallSpecs: Array<{
      x: number;
      y: number;
      z: number;
      rx: number;
      ry: number;
      sx: number;
      sy: number;
      sz: number;
    }> = [
      // Back stepped cutbank (-Z)
      { x: 0, y: 1.1, z: -5.2, rx: 0, ry: 0, sx: 14.5, sy: 2.2, sz: 1.8 },
      { x: 0, y: 2.9, z: -6.8, rx: 0, ry: 0, sx: 17.0, sy: 2.6, sz: 2.2 },
      // Left stepped cutbank (-X)
      { x: -5.4, y: 1.1, z: -0.6, rx: 0, ry: Math.PI / 2, sx: 11.2, sy: 2.2, sz: 1.8 },
      { x: -6.9, y: 2.8, z: -0.6, rx: 0, ry: Math.PI / 2, sx: 13.5, sy: 2.5, sz: 2.2 },
      // Right stepped cutbank (+X)
      { x: 5.4, y: 1.1, z: -0.6, rx: 0, ry: Math.PI / 2, sx: 11.2, sy: 2.2, sz: 1.8 },
      { x: 6.9, y: 2.8, z: -0.6, rx: 0, ry: Math.PI / 2, sx: 13.5, sy: 2.5, sz: 2.2 },
    ];
    const bankGeo = this.trackGeo(new THREE.CylinderGeometry(0.68, 0.74, 1.0, 4));
    bankGeo.rotateY(Math.PI / 4);
    for (const b of trenchWallSpecs) {
      const bank = new THREE.Mesh(bankGeo, matTrenchEarth);
      bank.position.set(b.x, b.y, b.z);
      bank.rotation.set(b.rx, b.ry, 0);
      bank.scale.set(b.sx, b.sy, b.sz);
      bank.castShadow = true;
      bank.receiveShadow = true;
      this.set4PitGroup.add(bank);
    }

    // Wooden Excavation Shoring Beams & Survey Stakes
    const stakeGeo = this.trackGeo(new THREE.CylinderGeometry(0.055, 0.045, 2.3, 8));
    for (const [sx, sz] of [
      [-4.1, -3.9],
      [-4.1, 1.6],
      [4.1, -3.9],
      [4.1, 1.6],
    ]) {
      const stake = new THREE.Mesh(stakeGeo, matCedarWood);
      stake.position.set(sx, 1.15, sz);
      this.set4PitGroup.add(stake);
    }

    // Timber A-Frame Tripod Rig straddling the pit rim for descending rope (Shot 17)
    const tripodPostGeo = this.trackGeo(new THREE.CylinderGeometry(0.06, 0.075, 3.2, 8));
    for (const side of [-1.25, 1.25]) {
      const leg = new THREE.Mesh(tripodPostGeo, matCedarWood);
      leg.position.set(-0.92 + side * 0.45, 4.15, -0.35);
      leg.rotation.z = side * 0.24;
      this.set4PitGroup.add(leg);
    }
    const tripodBeam = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.065, 0.065, 2.2, 8)),
      matCedarWood
    );
    tripodBeam.rotation.z = Math.PI / 2;
    tripodBeam.position.set(-0.92, 5.45, -0.35);
    this.set4PitGroup.add(tripodBeam);

    // Excavated Ancient Mosque Columns emerging from trench floor
    const excColGeo = this.trackGeo(new THREE.CylinderGeometry(0.36, 0.42, 3.6, 10));
    const excCapGeo = this.trackGeo(new THREE.CylinderGeometry(0.62, 0.38, 0.46, 8));
    const excColumns: Array<{ x: number; z: number; hScale: number; tiltZ: number }> = [
      { x: -2.4, z: -2.8, hScale: 1.05, tiltZ: 0.04 },
      { x: 0.2, z: -3.2, hScale: 0.92, tiltZ: -0.05 },
      { x: 2.6, z: -2.6, hScale: 1.12, tiltZ: 0.03 },
      { x: -2.8, z: -0.2, hScale: 0.72, tiltZ: 0.09 },
      { x: 2.9, z: -0.1, hScale: 0.64, tiltZ: -0.11 },
    ];
    for (const c of excColumns) {
      const colGrp = new THREE.Group();
      colGrp.position.set(c.x, 0, c.z);
      colGrp.rotation.z = c.tiltZ;
      const shaft = new THREE.Mesh(excColGeo, matMosqueStone);
      shaft.scale.y = c.hScale;
      shaft.position.y = 1.8 * c.hScale;
      shaft.castShadow = true;
      shaft.receiveShadow = true;
      colGrp.add(shaft);

      const cap = new THREE.Mesh(excCapGeo, matMosqueStone);
      cap.position.y = 3.6 * c.hScale + 0.16;
      colGrp.add(cap);
      this.set4PitGroup.add(colGrp);
    }

    // Excavated Half-Buried Sand Mound & Hero 3D Ceramic Coin Mould with Gleaming Gold Flecks
    const digMoundGeo = this.trackGeo(new THREE.SphereGeometry(1.45, 22, 14));
    digMoundGeo.scale(1.25, 0.36, 1.15);
    const digMound = new THREE.Mesh(digMoundGeo, matTrenchEarth);
    digMound.position.set(0.0, 0.12, 0.05);
    digMound.receiveShadow = true;
    this.set4PitGroup.add(digMound);

    const excavatedMouldGrp = new THREE.Group();
    excavatedMouldGrp.position.set(0.0, 0.42, 0.05);
    excavatedMouldGrp.rotation.set(0.14, 0.35, -0.08);
    this.set4PitGroup.add(excavatedMouldGrp);

    const exMouldBody = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.56, 0.62, 0.14, 16)),
      matCeramicMould
    );
    exMouldBody.castShadow = true;
    exMouldBody.receiveShadow = true;
    excavatedMouldGrp.add(exMouldBody);

    const exCavRingGeo = this.trackGeo(new THREE.TorusGeometry(0.125, 0.022, 8, 16));
    exCavRingGeo.rotateX(Math.PI / 2);
    const fleckGeo = this.trackGeo(new THREE.OctahedronGeometry(0.028, 0));
    const fleckRng = mulberry32(486099);

    const exCavities: Array<[number, number]> = [
      [0, 0],
      [0.27, 0.05],
      [-0.27, -0.05],
      [0.06, -0.27],
      [-0.06, 0.27],
    ];
    for (const [cx, cz] of exCavities) {
      const ring = new THREE.Mesh(exCavRingGeo, matRammedEarthDark);
      ring.position.set(cx, 0.07, cz);
      excavatedMouldGrp.add(ring);

      // Gleaming animated gold flecks nestled inside each coin cavity
      for (let f = 0; f < 5; f++) {
        const ang = (f / 5) * Math.PI * 2 + fleckRng() * 0.7;
        const rad = 0.02 + fleckRng() * 0.075;
        const fleck = new THREE.Mesh(fleckGeo, matGoldMolten);
        const baseScale = 0.65 + fleckRng() * 0.85;
        fleck.position.set(
          cx + Math.cos(ang) * rad,
          0.078 + fleckRng() * 0.015,
          cz + Math.sin(ang) * rad
        );
        fleck.rotation.set(fleckRng() * 3, fleckRng() * 3, fleckRng() * 3);
        fleck.scale.setScalar(baseScale);
        excavatedMouldGrp.add(fleck);
        this.goldFlecks.push({
          mesh: fleck,
          phase: fleckRng() * Math.PI * 2,
          baseScale,
        });
      }
    }

    // Descending Rope + Localized Cyan Archaeologist Lantern (descends in Shot 17, rests in Shots 18–19)
    this.descendingRopeMesh = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.026, 0.026, 1.0, 6)),
      matParchment
    );
    this.descendingRopeMesh.position.set(-0.92, 4.8, -0.35);
    this.set4PitGroup.add(this.descendingRopeMesh);

    this.descendingLampGroup = new THREE.Group();
    this.descendingLampGroup.name = 'set4_descending_lamp';
    this.descendingLampGroup.position.set(-0.92, 0.22, -0.35);
    this.set4PitGroup.add(this.descendingLampGroup);

    const lanternPts = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.16, 0.02),
      new THREE.Vector2(0.14, 0.1),
      new THREE.Vector2(0.21, 0.28),
      new THREE.Vector2(0.14, 0.48),
      new THREE.Vector2(0.04, 0.58),
      new THREE.Vector2(0.0, 0.62),
    ];
    const lanternMesh = new THREE.Mesh(
      this.trackGeo(new THREE.LatheGeometry(lanternPts, 10)),
      matBrassLantern
    );
    this.descendingLampGroup.add(lanternMesh);

    this.lanternLight = new THREE.PointLight('#4EE2FF', 4.6, 12.5, 1.5);
    this.lanternLight.position.set(0.14, 0.72, 0.08);
    this.descendingLampGroup.add(this.lanternLight);

    const spriteMat = this.trackExtraMat(
      new THREE.SpriteMaterial({
        map: cyanGlowTex,
        color: new THREE.Color('#4EE2FF'),
        transparent: true,
        opacity: 0.82,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.cyanGlowSprite = new THREE.Sprite(spriteMat);
    this.cyanGlowSprite.position.set(0.06, 0.42, 0.05);
    this.cyanGlowSprite.scale.set(3.4, 3.4, 1);
    this.cyanGlowSprite.userData.excludeFromSobel = true;
    this.cyanGlowSprite.userData.skipSobelInk = true;
    this.descendingLampGroup.add(this.cyanGlowSprite);

    const poolMat = this.trackExtraMat(
      new THREE.MeshBasicMaterial({
        map: cyanGlowTex,
        color: new THREE.Color('#4EE2FF'),
        transparent: true,
        opacity: 0.55,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.cyanGroundPool = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(6.8, 6.8)), poolMat);
    this.cyanGroundPool.rotation.x = -Math.PI / 2;
    this.cyanGroundPool.position.set(-0.18, 0.04, -0.05);
    this.cyanGroundPool.userData.excludeFromSobel = true;
    this.cyanGroundPool.userData.skipSobelInk = true;
    this.set4PitGroup.add(this.cyanGroundPool);

    // 4b. Shot 16 (65.0–69.5s): Underground Cross-Section Cutaway (1% Tip Above Sand / 99% Buried City Below)
    this.crossSectionGroup = new THREE.Group();
    this.crossSectionGroup.name = 'set4_underground_cross_section';
    this.crossSectionGroup.visible = false;
    this.set4Group.add(this.crossSectionGroup);

    // Thin top Saharan sand crust (y ≈ 3.1)
    const crustGeo = this.trackGeo(new THREE.PlaneGeometry(18.0, 5.4, 24, 6));
    crustGeo.rotateX(-Math.PI / 2);
    const crustMesh = new THREE.Mesh(crustGeo, matSand);
    crustMesh.position.set(0, 3.15, -1.6);
    crustMesh.receiveShadow = true;
    this.crossSectionGroup.add(crustMesh);

    // 1% Tiny Weathered Ruin Arch Tip poking out above the desert sand line
    const tipShape = new THREE.Shape();
    tipShape.moveTo(-0.75, 0);
    tipShape.lineTo(0.75, 0);
    tipShape.lineTo(0.62, 0.78);
    tipShape.lineTo(-0.62, 0.78);
    tipShape.closePath();
    const tipArchHole = new THREE.Path();
    tipArchHole.moveTo(-0.34, 0);
    tipArchHole.lineTo(0.34, 0);
    tipArchHole.absarc(0, 0.16, 0.34, 0, Math.PI, false);
    tipArchHole.closePath();
    tipShape.holes.push(tipArchHole);
    const tipGeo = this.trackGeo(
      new THREE.ExtrudeGeometry(tipShape, {
        depth: 0.45,
        bevelEnabled: true,
        bevelSize: 0.03,
        bevelThickness: 0.03,
        bevelSegments: 1,
      })
    );
    tipGeo.translate(0, 0, -0.22);
    const ruinTipMesh = new THREE.Mesh(tipGeo, matRammedEarth);
    ruinTipMesh.position.set(0.0, 3.1, -0.6);
    ruinTipMesh.castShadow = true;
    this.crossSectionGroup.add(ruinTipMesh);

    // Stratified Subterranean Earth Cutaway Frame (Left, Right, Bottom, Back wall)
    const strataBack = new THREE.Mesh(
      this.trackGeo(new THREE.PlaneGeometry(17.5, 6.2)),
      matTrenchEarth
    );
    strataBack.position.set(0, 0.05, -3.9);
    this.crossSectionGroup.add(strataBack);

    const sideCutGeo = this.trackGeo(new THREE.CylinderGeometry(1.1, 1.2, 6.2, 4));
    sideCutGeo.rotateY(Math.PI / 4);
    for (const sx of [-6.9, 6.9]) {
      const flank = new THREE.Mesh(sideCutGeo, matTrenchEarth);
      flank.scale.set(2.1, 1.0, 2.2);
      flank.position.set(sx, 0.05, -1.2);
      this.crossSectionGroup.add(flank);
    }

    // Horizontal soil strata lip right under the sand crust
    const strataLip = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.68, 0.74, 0.34, 4)),
      matMudBrick
    );
    strataLip.rotation.y = Math.PI / 4;
    strataLip.scale.set(16.5, 1.0, 1.2);
    strataLip.position.set(0, 2.95, -0.15);
    this.crossSectionGroup.add(strataLip);

    // 99% Buried City Below: Multi-Tier Subterranean Mosque Colonnades, Vaulted Arches & Mint Chambers
    const subColGeo = this.trackGeo(new THREE.CylinderGeometry(0.24, 0.28, 2.35, 8));
    const subLintGeo = this.trackGeo(new THREE.CylinderGeometry(0.58, 0.62, 0.28, 4));
    subLintGeo.rotateY(Math.PI / 4);

    // Tier 1 (Upper buried arcade: y = 0.25..2.55)
    for (const x of [-4.4, -2.2, 0.0, 2.2, 4.4]) {
      const col = new THREE.Mesh(subColGeo, matMosqueStone);
      col.position.set(x, 1.38, -1.35);
      this.crossSectionGroup.add(col);
    }
    const tier1Deck = new THREE.Mesh(subLintGeo, matRammedEarth);
    tier1Deck.scale.set(11.6, 1.0, 2.4);
    tier1Deck.position.set(0, 0.12, -1.65);
    this.crossSectionGroup.add(tier1Deck);

    // Tier 2 (Deep buried vaulted city chambers: y = -2.35..0.05)
    const buriedArcadeShape = new THREE.Shape();
    buriedArcadeShape.moveTo(-5.6, 0);
    buriedArcadeShape.lineTo(5.6, 0);
    buriedArcadeShape.lineTo(5.6, 2.4);
    buriedArcadeShape.lineTo(-5.6, 2.4);
    buriedArcadeShape.closePath();
    for (const ax of [-3.6, -1.2, 1.2, 3.6]) {
      const h = new THREE.Path();
      h.moveTo(ax - 0.8, 0);
      h.lineTo(ax + 0.8, 0);
      h.lineTo(ax + 0.8, 1.25);
      h.absarc(ax, 1.25, 0.8, 0, Math.PI, false);
      h.closePath();
      buriedArcadeShape.holes.push(h);
    }
    const buriedArcadeGeo = this.trackGeo(
      new THREE.ExtrudeGeometry(buriedArcadeShape, {
        depth: 1.5,
        bevelEnabled: true,
        bevelSize: 0.04,
        bevelThickness: 0.04,
        bevelSegments: 1,
      })
    );
    const buriedArcade = new THREE.Mesh(buriedArcadeGeo, matMosqueStone);
    buriedArcade.position.set(0, -2.35, -2.15);
    this.crossSectionGroup.add(buriedArcade);

    // Subterranean buried gold treasury & ancient dome silhouettes glowing deep inside the earth
    const buriedDome = new THREE.Mesh(
      this.trackGeo(new THREE.SphereGeometry(1.15, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55)),
      matRammedEarth
    );
    buriedDome.position.set(0, 0.2, -2.4);
    this.crossSectionGroup.add(buriedDome);

    const coreGlowMat = this.trackExtraMat(
      new THREE.MeshBasicMaterial({
        map: cyanGlowTex,
        color: new THREE.Color('#4EE2FF'),
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.crossSectionCoreGlow = new THREE.Mesh(
      this.trackGeo(new THREE.PlaneGeometry(11.5, 5.6)),
      coreGlowMat
    );
    this.crossSectionCoreGlow.position.set(0, -0.35, -0.7);
    this.crossSectionCoreGlow.userData.excludeFromSobel = true;
    this.crossSectionCoreGlow.userData.skipSobelInk = true;
    this.crossSectionGroup.add(this.crossSectionCoreGlow);

    const crossSectionLight = new THREE.PointLight('#4EE2FF', 4.8, 16.0, 1.4);
    crossSectionLight.position.set(0, -0.4, 1.8);
    this.crossSectionGroup.add(crossSectionLight);
  }

  private trackGeo<T extends THREE.BufferGeometry>(geo: T): T {
    this.geometries.push(geo);
    return geo;
  }

  private trackExtraMat<T extends THREE.Material>(mat: T): T {
    this.extraMaterials.push(mat);
    return mat;
  }

  private trackTex<T extends THREE.Texture>(tex: T): T {
    this.textures.push(tex);
    return tex;
  }

  /**
   * Mounts the active FlowScenePack's `background` PNG onto the curved `BackSide`
   * horizon cylinder (`radius = 55`). Falls back cleanly to procedural Saharan horizon.
   */
  public setFlowBackgroundPack(pack: FlowScenePack | null): void {
    if (this.disposed) return;
    const bgLayer =
      pack?.layers.find((l) => l.role === 'background') ?? pack?.layers[0] ?? null;
    const key = pack && bgLayer ? `${pack.packId}/${bgLayer.file}` : null;
    if (key === this.activeFlowPackKey) return;
    this.activeFlowPackKey = key;

    if (!pack || !bgLayer) {
      if (this.loadedFlowTex) {
        this.loadedFlowTex.dispose();
        this.loadedFlowTex = null;
      }
      this.horizonMat.map = this.fallbackHorizonTex;
      this.horizonMat.needsUpdate = true;
      this.onTextureReady?.();
      return;
    }

    const url = getFlowAssetUrl(pack.packId, bgLayer.file, pack.createdAt);
    this.texLoader.load(
      url,
      (tex) => {
        if (this.disposed || this.activeFlowPackKey !== key) {
          tex.dispose();
          return;
        }
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.ClampToEdgeWrapping;
        tex.repeat.set(2, 1); // Wrap cleanly around 360° horizon cylinder without harsh stretch
        tex.needsUpdate = true;
        if (this.loadedFlowTex) {
          this.loadedFlowTex.dispose();
        }
        this.loadedFlowTex = tex;
        this.horizonMat.map = tex;
        this.horizonMat.needsUpdate = true;
        this.onTextureReady?.();
      },
      undefined,
      () => {
        if (this.disposed) return;
        this.horizonMat.map = this.fallbackHorizonTex;
        this.horizonMat.needsUpdate = true;
        this.onTextureReady?.();
      }
    );
  }

  public syncLookDevConfig(
    config: LigneClaireLookDevConfig,
    sunDirection: THREE.Vector3
  ): void {
    // Lift cel key brightness & ease shadow crush so Sijilmasa sets render brightly under Pass C duotone
    const brightenedConfig: LigneClaireLookDevConfig = {
      ...config,
      keyIntensity: Math.max(1.38, config.keyIntensity * 1.18),
      shadowStrength: Math.min(0.54, config.shadowStrength * 0.78),
      rimIntensity: Math.max(1.05, config.rimIntensity),
    };
    syncLigneClaireCelUniforms(this.celMaterials, brightenedConfig, sunDirection);
  }

  public getActiveSetId(): SijilmasaSetId {
    return this.activeSetId;
  }

  /**
   * Deterministic per-frame update driven strictly by `timeSec` (12fps stepped) across
   * all 19 distinct shots (0.0s → 83.0s). Zero frozen frames.
   */
  public update(timeSec: number): {
    setId: SijilmasaSetId;
    mood: ActiveDuotoneMood;
    sunDirection: THREE.Vector3;
    skyHex: string;
  } {
    const t = Math.max(0, Math.min(SIJILMASA_DLS60_DURATION_SEC, timeSec));
    // Quantize prop motion to 12fps stepped ticks for authentic Nànnuflày animation feel
    const steppedT = Math.floor(t * SIJILMASA_DLS60_ANIM_FPS) / SIJILMASA_DLS60_ANIM_FPS;

    const shot = getSijilmasaShotAtTime(steppedT);
    const shotDur = Math.max(0.01, shot.endSec - shot.startSec);
    const shotU = THREE.MathUtils.clamp((steppedT - shot.startSec) / shotDur, 0, 1);
    this.activeSetId = shot.setId;

    this.set1Group.visible = shot.setId === 'set1_desert';
    this.set2Group.visible = shot.setId === 'set2_mint';
    this.set3Group.visible = shot.setId === 'set3_gate';
    this.set4Group.visible = shot.setId === 'set4_trench';

    // Subtle parallax rotation of Flow Horizon Cyclorama
    this.horizonMesh.rotation.y = steppedT * 0.015;

    // ------------------------------------------------------------------------
    // SET 1 ANIMATION (Shots 1–4: 0.0–18.5s | cobalt_dawn)
    // ------------------------------------------------------------------------
    if (this.set1Group.visible) {
      this.sandWindMat.uniforms.uTime.value = steppedT;

      const isShot1 = shot.index === 1;
      const isShot2 = shot.index === 2;
      const isShot3 = shot.index === 3;
      const isShot4 = shot.index === 4;

      // Shot 1 (0.0–3.5s): Macro 180kg 3D gold bullion stack + brass weights swaying
      this.set1GoldStackGroup.visible = isShot1;
      if (isShot1) {
        this.goldScaleBeam.rotation.z =
          -0.14 + Math.sin(steppedT * 3.1) * 0.08 * (1.0 - shotU * 0.45);
      }

      // Shot 2 (3.5–7.5s): Merchant sleeve folding parchment note (صكّ)
      this.set1DeskBase.visible = isShot2;
      if (isShot2) {
        const foldU = THREE.MathUtils.smoothstep(shotU, 0.18, 0.84);
        this.parchmentGroup.rotation.x = -0.18 + Math.sin(steppedT * 2.4) * 0.022;
        this.parchmentGroup.rotation.y = 0.06 + Math.cos(steppedT * 1.6) * 0.025;
        this.parchmentFoldLeft.rotation.y = foldU * 2.15;
        this.parchmentFoldRight.rotation.y = -foldU * 2.15;
        this.merchantSleeveGroup.position.set(
          THREE.MathUtils.lerp(0.86, 0.44, foldU),
          THREE.MathUtils.lerp(0.54, 0.24, foldU) + Math.sin(steppedT * 3.8) * 0.015,
          0.16
        );
        this.merchantSleeveGroup.rotation.z = THREE.MathUtils.lerp(0.28, -0.06, foldU);
      }

      // Shot 3 (7.5–12.5s): Extreme wide dunes — tiny lone traveler crossing 1600km
      this.loneTravelerGroup.visible = isShot3;
      if (isShot3) {
        const lx = THREE.MathUtils.lerp(-5.2, 4.6, shotU);
        const lz = -3.8 + Math.sin(lx * 0.22) * 0.5;
        const ly = evalSet1DuneHeight(lx, lz);
        this.loneTravelerGroup.position.set(
          lx,
          ly - 0.03 + Math.abs(Math.sin(steppedT * 5.0)) * 0.05,
          lz
        );
        this.loneTravelerGroup.rotation.z = Math.sin(steppedT * 5.0) * 0.06;
        this.loneTravelerGroup.rotation.y = 0.14;
      }

      // Shot 4 (12.5–18.5s): Low-angle caravan approaching lone desert well + swaying bucket
      this.desertWellGroup.visible = isShot4;
      this.caravanGroup.visible = isShot4;
      if (isShot4) {
        this.wellBucketPivot.rotation.z = Math.sin(steppedT * 2.6) * 0.14;
        this.wellBucketPivot.rotation.x = Math.cos(steppedT * 1.9) * 0.08;

        const marchOffset = (steppedT - 12.5) * 0.68;
        for (const c of this.camels) {
          const cx = c.baseX - 1.2 + marchOffset;
          const cz = c.zOffset + Math.sin(cx * 0.18) * 0.55;
          const cy = evalSet1DuneHeight(cx, cz);
          c.group.position.set(cx, cy - 0.05, cz);
          const stride = steppedT * 4.4 + c.phase;
          c.group.rotation.z = Math.sin(stride) * 0.045;
          c.group.rotation.y = Math.cos(cx * 0.18) * 0.12;
          c.legs[0].rotation.z = Math.sin(stride) * 0.36;
          c.legs[1].rotation.z = -Math.sin(stride) * 0.36;
          c.legs[2].rotation.z = -Math.sin(stride + 0.5) * 0.36;
          c.legs[3].rotation.z = Math.sin(stride + 0.5) * 0.36;
        }
        for (const g of this.guides) {
          const gx = g.baseX - 1.2 + marchOffset;
          const gz = g.zOffset + Math.sin(gx * 0.18) * 0.5;
          const gy = evalSet1DuneHeight(gx, gz);
          g.group.position.set(
            gx,
            gy - 0.04 + Math.abs(Math.sin(steppedT * 4.2 + g.phase)) * 0.05,
            gz
          );
          g.group.rotation.z = Math.sin(steppedT * 4.2 + g.phase) * 0.06;
        }
      }
    }

    // ------------------------------------------------------------------------
    // SET 2 ANIMATION (Shots 5–7: 18.5–32.5s | ochre_heat)
    // ------------------------------------------------------------------------
    if (this.set2Group.visible) {
      this.moltenStreamMat.uniforms.uTime.value = steppedT;
      this.embersMat.uniforms.uTime.value = steppedT;

      const isShot5 = shot.index === 5;
      const isShot6 = shot.index === 6;
      const isShot7 = shot.index === 7;

      // Shot 5 (18.5–23.0s): Tilting crucible pouring molten gold into 5 mould cavities
      if (isShot5) {
        const tiltEnv =
          THREE.MathUtils.smoothstep(shotU, 0.06, 0.24) *
          (1.0 - THREE.MathUtils.smoothstep(shotU, 0.84, 0.98));
        this.cruciblePivot.visible = true;
        this.cruciblePivot.rotation.z = -tiltEnv * 0.94;
        this.moltenStreamMesh.visible = tiltEnv > 0.04;
        this.moltenStreamMat.uniforms.uOpacity.value = tiltEnv;
        for (let i = 0; i < this.mouldFillDiscs.length; i++) {
          const fill = THREE.MathUtils.clamp((shotU - i * 0.11) * 1.9, 0.01, 1.0);
          this.mouldFillDiscs[i].scale.set(fill, 1, fill);
        }
      } else {
        this.cruciblePivot.visible = false;
        this.moltenStreamMesh.visible = false;
        for (let i = 0; i < this.mouldFillDiscs.length; i++) {
          this.mouldFillDiscs[i].scale.set(1, 1, 1);
        }
      }

      // Shot 6 (23.0–28.5s): Macro hammer striking 4.25g dinar + ledger wax seal stamp
      this.mintHammerPivot.visible = isShot6;
      this.ledgerSealGroup.visible = isShot6;
      if (isShot6) {
        // Two crisp rhythmic hammer strikes at shotU ≈ 0.25 and 0.62
        const strike1 = Math.exp(-Math.pow((shotU - 0.26) / 0.085, 2));
        const strike2 = Math.exp(-Math.pow((shotU - 0.62) / 0.085, 2));
        const strikeDown = Math.max(strike1, strike2);
        this.mintHammerPivot.rotation.z = THREE.MathUtils.lerp(-0.62, 0.24, strikeDown);

        // Brass ledger seal stamp presses down cleanly onto crimson wax after strike 1
        const sealPress = THREE.MathUtils.smoothstep(shotU, 0.42, 0.68);
        this.ledgerStampMesh.position.y = THREE.MathUtils.lerp(0.34, 0.06, sealPress);

        this.heroDinarGroup.visible = true;
        const bounce = strikeDown * 0.04;
        this.heroDinarGroup.position.set(0.0, 1.38 - bounce, -0.05);
        this.heroDinarGroup.scale.setScalar(1.06 + bounce * 0.5);
        this.heroDinarGroup.rotation.set(0.18, steppedT * 1.1, 0);
      } else if (isShot7) {
        // Shot 7 (28.5–32.5s): Tight shadow creeping over the gleaming 4.25g gold dinar
        this.heroDinarGroup.visible = true;
        this.heroDinarGroup.position.set(0.0, 1.62 + Math.sin(steppedT * 2.2) * 0.015, -0.05);
        this.heroDinarGroup.scale.setScalar(1.22);
        this.heroDinarGroup.rotation.set(0.08, (steppedT - 28.5) * 0.55, 0);

        this.dinarShadowVeil.visible = true;
        const creep = THREE.MathUtils.smoothstep(shotU, 0.04, 0.96);
        this.dinarShadowVeil.position.set(THREE.MathUtils.lerp(-1.42, 0.14, creep), 1.62, 0.42);
        this.dinarShadowMat.opacity = THREE.MathUtils.lerp(0.52, 0.88, creep);
      } else {
        this.heroDinarGroup.visible = false;
      }

      if (!isShot7) {
        this.dinarShadowVeil.visible = false;
      }
    }

    // ------------------------------------------------------------------------
    // SET 3 ANIMATION (Shots 8–15: 32.5–65.0s | crimson_dusk -> ochre_heat)
    // ------------------------------------------------------------------------
    if (this.set3Group.visible) {
      const isShot8 = shot.index === 8;
      const isShot10 = shot.index === 10;
      const isShot12 = shot.index === 12;
      const isShot13 = shot.index === 13;
      const isShot14 = shot.index === 14;
      const isShot15 = shot.index === 15;

      // Shot 8 (32.5–35.5s): High-angle caravan veering east toward Timbuktu
      this.eastCaravanGroup.visible = isShot8;
      if (isShot8) {
        const veerOffset = shotU * 4.2;
        for (const c of this.eastCamels) {
          const cx = c.baseX + veerOffset;
          const cz = c.zOffset - veerOffset * 0.42;
          const cy = evalSet1DuneHeight(cx, cz) - 0.45;
          c.group.position.set(cx, cy, cz);
          c.group.rotation.y = 0.42;
          const stride = steppedT * 4.6 + c.phase;
          c.legs[0].rotation.z = Math.sin(stride) * 0.36;
          c.legs[1].rotation.z = -Math.sin(stride) * 0.36;
          c.legs[2].rotation.z = -Math.sin(stride + 0.5) * 0.36;
          c.legs[3].rotation.z = Math.sin(stride + 0.5) * 0.36;
        }
      }

      // Shot 12 (48.5–51.5s): 1818 siege silhouettes on ridge + rising smoke plumes
      this.siegeRidgeGroup.visible = isShot12;
      if (isShot12) {
        for (let i = 0; i < this.siegeBanners.length; i++) {
          this.siegeBanners[i].rotation.y = Math.sin(steppedT * 5.8 + i * 1.4) * 0.35;
        }
        for (let i = 0; i < this.siegeSmokePlumes.length; i++) {
          const plume = this.siegeSmokePlumes[i];
          const col = i % 3;
          const tier = Math.floor(i / 3);
          const rise = ((steppedT * 0.55 + tier * 0.33 + col * 0.17) % 1.0);
          plume.position.y = 1.6 + rise * 6.8;
          plume.scale.setScalar(1.1 + rise * 1.9);
          plume.rotation.y = steppedT * 0.4 + i;
        }
      }

      // Main triple-arch gate architecture is visible on Shots 9, 10, 11, 13, 14, 15
      this.gateArchitectureGroup.visible = !isShot8 && !isShot12;

      // Shot 10 (39.0–44.0s): Citizens heaving taut ropes against towering walls
      this.ropePullersGroup.visible = isShot10;
      if (isShot10) {
        const heave = Math.sin(steppedT * 5.2) * 0.5 + 0.5;
        for (const f of this.ropePullerFigures) {
          const localHeave = Math.sin(steppedT * 5.2 + f.phase) * 0.5 + 0.5;
          f.group.position.z = f.baseZ + localHeave * 0.26;
          f.group.rotation.x = 0.2 + localHeave * 0.24;
        }
        // Subtle sympathetic wall strain during rope pulls
        this.gateArchitectureGroup.position.x = Math.sin(steppedT * 18.0) * 0.025 * heave;
      } else {
        this.gateArchitectureGroup.position.x = 0;
      }

      // Shot 11 (44.0–48.5s): 36-block rigid-body wall collapse (persists as rubble in Shots 13–15)
      if (this.gateArchitectureGroup.visible) {
        const gravity = 14.5;
        for (const b of this.collapsingBlocks) {
          const dt = steppedT - b.fallStartSec;
          if (dt <= 0) {
            const tremor =
              steppedT >= 39.0
                ? Math.sin(steppedT * 26.0 + b.basePos.x * 4.0) *
                  0.04 *
                  THREE.MathUtils.smoothstep(steppedT, 39.0, 44.0)
                : 0;
            b.mesh.position.set(b.basePos.x + tremor, b.basePos.y, b.basePos.z);
            b.mesh.rotation.copy(b.baseRot);
          } else {
            const disc = b.vy * b.vy + 2 * gravity * Math.max(0, b.basePos.y - b.halfH);
            const tImpact = (b.vy + Math.sqrt(disc)) / gravity;
            const clampedDt = Math.min(dt, tImpact);
            const settleSlide = Math.min(0.65, Math.max(0, dt - tImpact)) * 0.35;

            const x = b.basePos.x + b.vx * (clampedDt + settleSlide);
            const z = b.basePos.z + b.vz * (clampedDt + settleSlide);
            const y = Math.max(
              b.halfH,
              b.basePos.y + b.vy * clampedDt - 0.5 * gravity * clampedDt * clampedDt
            );
            b.mesh.position.set(x, y, z);
            b.mesh.rotation.set(
              b.spinX * clampedDt,
              b.spinY * clampedDt,
              b.spinZ * clampedDt
            );
          }
        }

        // Expanding crimson collapse dust plumes (Shot 11: 44.2–48.5s)
        const dustEnv =
          THREE.MathUtils.smoothstep(steppedT, 44.1, 45.8) *
          (1.0 - THREE.MathUtils.smoothstep(steppedT, 47.4, 48.6));
        for (let d = 0; d < this.collapseDustClouds.length; d++) {
          const c = this.collapseDustClouds[d];
          c.visible = dustEnv > 0.02;
          if (c.visible) {
            const grow = dustEnv * (1.25 + (d % 3) * 0.55);
            c.scale.set(grow * 1.35, grow * 0.85, grow * 1.2);
            c.position.y = 0.65 + dustEnv * (1.75 + (d % 4) * 0.35);
            c.rotation.y = steppedT * 0.35 + d;
          }
        }

        // Rising 3D Sand-Dune Wave swallowing gate & courtyard (Shots 13–15: 51.5–65.0s)
        const buryU =
          isShot13
            ? THREE.MathUtils.lerp(0.45, 0.78, shotU)
            : isShot14
              ? 0.86
              : isShot15
                ? 0.96
                : 0.0;
        this.sandWaveMesh.visible = buryU > 0.01;
        this.sandWaveMesh.position.y = THREE.MathUtils.lerp(-4.6, 2.85, buryU);
        this.sandWaveMesh.position.z = THREE.MathUtils.lerp(-9.5, 0.6, buryU);

        if (this.sandWaveMesh.visible) {
          const wp = this.sandWaveMesh.geometry.attributes.position as THREE.BufferAttribute;
          for (let i = 0; i < wp.count; i++) {
            const wx = wp.getX(i);
            const ripple = Math.sin(wx * 0.28 + steppedT * 1.4) * 0.14 * buryU;
            wp.setY(i, this.sandWaveBaseY[i] + ripple);
          }
          wp.needsUpdate = true;
        }
      }

      // Shot 14 (54.5–60.0s): 9 vernacular mud houses rising over the buried mosque courtyard
      this.mudHousesGroup.visible = isShot14 || isShot15;
      if (this.mudHousesGroup.visible) {
        const riseProgress = isShot15 ? 1.0 : shotU;
        for (const h of this.mudHouses) {
          const localRise = THREE.MathUtils.smoothstep(
            riseProgress,
            h.delay * 0.65,
            Math.min(1.0, h.delay * 0.65 + 0.42)
          );
          h.group.position.y = THREE.MathUtils.lerp(-1.2, h.targetY, localRise);
          const s = THREE.MathUtils.lerp(0.12, 1.0, localRise);
          h.group.scale.set(1.0, s, 1.0);
        }
      }

      // Shot 15 (60.0–65.0s): Sand quarry & stratified rubbish spoil mounds burying the site
      this.quarryRubbishGroup.visible = isShot15;
      if (isShot15) {
        this.quarryRubbishGroup.position.y = THREE.MathUtils.lerp(-0.65, 0.15, shotU);
      }
    }

    // ------------------------------------------------------------------------
    // SET 4 ANIMATION (Shots 16–19: 65.0–83.0s | night_campfire)
    // ------------------------------------------------------------------------
    if (this.set4Group.visible) {
      const isShot16 = shot.index === 16;
      const isShot17 = shot.index === 17;

      // Shot 16: 1% above sand / 99% buried city subterranean cross-section
      this.crossSectionGroup.visible = isShot16;
      this.set4PitGroup.visible = !isShot16;

      if (isShot16) {
        const pulse = 0.88 + Math.sin(steppedT * 3.8) * 0.12;
        this.crossSectionCoreGlow.scale.set(pulse, pulse, 1);
      } else {
        const flicker =
          1.0 +
          Math.sin(steppedT * 5.2) * 0.08 +
          Math.sin(steppedT * 11.7) * 0.05;

        // Shot 17 (69.5–74.0s): Cyan lamp descends smoothly on rope from pit rim (y=4.5 -> 0.22)
        // Shots 18–19 (74.0–83.0s): Lamp rests on trench floor illuminating columns & coin mould
        const descendU = isShot17 ? THREE.MathUtils.smoothstep(shotU, 0.04, 0.94) : 1.0;
        const lampY = THREE.MathUtils.lerp(4.45, 0.22, descendU);
        const swayX = isShot17 ? Math.sin(steppedT * 3.4) * 0.16 * (1.0 - descendU * 0.5) : 0;

        this.descendingLampGroup.position.set(-0.92 + swayX, lampY, -0.35);
        this.descendingLampGroup.rotation.z = swayX * 0.6;

        const ropeTopY = 5.45;
        const ropeBottomY = lampY + 0.58;
        const ropeLen = Math.max(0.15, ropeTopY - ropeBottomY);
        this.descendingRopeMesh.visible = isShot17;
        this.descendingRopeMesh.position.set(
          -0.92 + swayX * 0.5,
          ropeBottomY + ropeLen * 0.5,
          -0.35
        );
        this.descendingRopeMesh.scale.set(1, ropeLen, 1);

        this.lanternLight.intensity = (isShot17 ? 5.2 : 4.6) * flicker;
        const glowScale = 3.4 * flicker;
        this.cyanGlowSprite.scale.set(glowScale, glowScale, 1);
        this.cyanGroundPool.scale.set(
          flicker * THREE.MathUtils.lerp(0.45, 1.05, descendU),
          flicker * THREE.MathUtils.lerp(0.45, 1.05, descendU),
          1
        );

        for (const f of this.goldFlecks) {
          const glint = 0.72 + 0.56 * Math.max(0, Math.sin(steppedT * 4.8 + f.phase));
          f.mesh.scale.setScalar(f.baseScale * glint);
          f.mesh.rotation.y = steppedT * 0.9 + f.phase;
        }
      }
    }

    // Mood-calibrated directional key vector, bright Hemisphere+Key colors & sky backdrop
    // (Keyed off shot.mood so Shots 14–15 in set3_gate receive ochre_heat lighting cleanly)
    const preset = NANNUFLAY_DUOTONE_PRESETS[shot.mood];
    if (shot.mood === 'cobalt_dawn') {
      this.sunDirTmp.set(-0.68, 0.56, 0.47).normalize();
      this.hemiFillLight.color.set('#ffe2c4');
      this.hemiFillLight.groundColor.set('#3d5478');
      this.hemiFillLight.intensity = 1.5;
      this.keyRimLight.color.set('#ffcf9e');
      this.keyRimLight.intensity = 2.25;
    } else if (shot.mood === 'ochre_heat') {
      this.sunDirTmp.set(0.45, 0.74, 0.49).normalize();
      this.hemiFillLight.color.set('#ffe0a6');
      this.hemiFillLight.groundColor.set('#5e3720');
      this.hemiFillLight.intensity = 1.55;
      this.keyRimLight.color.set('#ffc970');
      this.keyRimLight.intensity = 2.45;
    } else if (shot.mood === 'crimson_dusk') {
      this.sunDirTmp.set(-0.56, 0.52, 0.64).normalize();
      this.hemiFillLight.color.set('#ffb49c');
      this.hemiFillLight.groundColor.set('#541a18');
      this.hemiFillLight.intensity = 1.5;
      this.keyRimLight.color.set('#ff8266');
      this.keyRimLight.intensity = 2.35;
    } else {
      this.sunDirTmp.set(-0.38, 0.68, 0.62).normalize();
      this.hemiFillLight.color.set('#a8ecff');
      this.hemiFillLight.groundColor.set('#1f3252');
      this.hemiFillLight.intensity = 1.48;
      this.keyRimLight.color.set('#80e8ff');
      this.keyRimLight.intensity = 2.2;
    }
    this.keyRimLight.position.copy(this.sunDirTmp).multiplyScalar(14);

    return {
      setId: shot.setId,
      mood: shot.mood,
      sunDirection: this.sunDirTmp,
      skyHex: preset.skyHex,
    };
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.loadedFlowTex) {
      this.loadedFlowTex.dispose();
      this.loadedFlowTex = null;
    }
    for (const g of this.geometries) g.dispose();
    for (const m of this.celMaterials) m.dispose();
    for (const m of this.extraMaterials) m.dispose();
    for (const t of this.textures) t.dispose();
  }
}
