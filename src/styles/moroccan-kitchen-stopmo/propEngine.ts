import * as THREE from 'three';
import { mulberry32 } from '../../ink_engine/prng';
import type { PropKind } from '../../types/story3d';
import { createMoroccanSurfaceMaterial } from '../materialFactory';
import {
  buildCedarCuttingBoard,
  buildMidgroundCeramicPot,
  buildMidgroundCopperPot,
  buildTagineBaseDish,
  buildTagineConicalLid,
} from './environment';
import { buildParametricMoroccanProp } from './parametricPropBuilders';
import {
  MOROCCAN_CATALOG_50_BY_KEYWORD,
  type ParametricPropArchetype,
} from './propCatalog50';

/**
 * Reusable Cookware & Food Prop Engine (`src/styles/moroccan-kitchen-stopmo/propEngine.ts`).
 *
 * Plugs directly into `src/scene3d/propBuilder.ts` so ANY recipe script, timeline beat,
 * or Scene JSON can spawn, swap, and animate Moroccan cookware and food props by name
 * with zero external assets (.glb/.png) and strict bottom-center grounding (`y = 0`).
 */

export type CulinaryPropKind =
  | 'tagine'
  | 'tagine_cutaway'
  | 'skillet_pan'
  | 'stock_pot'
  | 'copper_pot'
  | 'ceramic_pot'
  | 'cutting_board'
  | 'whole_onion'
  | 'diced_onion'
  | 'whole_tomato'
  | 'diced_tomato'
  | 'whole_garlic'
  | 'diced_garlic'
  | 'kefta_meatballs'
  | 'glossy_eggs'
  | 'olive_oil_pour'
  | 'simmering_broth'
  | 'pasta_nest'
  | 'spice_garnish'
  | 'spice_pinch_bowl'
  | 'ceramic_spice_bowl'
  | 'organic_food_fallback'
  | 'parametric_moroccan_prop';

export interface PrepSlotSpec {
  readonly id: string;
  readonly surface: 'board' | 'counter';
  readonly x: number;
  readonly z: number;
  /** Grounded world Y coordinate (`boardTopY` on cedar board, `0` on stone counter). */
  readonly y: number;
}

/**
 * Non-overlapping 6-slot prep layout on the cedar cutting board (`y = 0.030m`)
 * and front stone counter around the tagine (`y = 0.000m`).
 * Guaranteed pairwise separation >= 0.10m so no two prep ingredients ever intersect.
 */
export const PREP_SLOT_GRID: readonly PrepSlotSpec[] = [
  { id: 'slot_0_board_mid_left', surface: 'board', x: -0.122, y: 0.03, z: 0.038 },
  { id: 'slot_1_board_back_left', surface: 'board', x: -0.114, y: 0.03, z: -0.068 },
  { id: 'slot_2_board_right', surface: 'board', x: 0.095, y: 0.03, z: 0.012 },
  { id: 'slot_3_board_back_center', surface: 'board', x: -0.008, y: 0.03, z: -0.072 },
  { id: 'slot_4_board_front_center', surface: 'board', x: -0.012, y: 0.03, z: 0.076 },
  { id: 'slot_5_counter_front_right', surface: 'counter', x: 0.105, y: 0.0, z: 0.192 },
] as const;

/** Inner basin radius of the Moroccan tagine base dish (meters). */
export const TAGINE_INNER_RADIUS = 0.120;
/** Exact inner floor center height of the tagine base dish in local vessel coordinates (meters). */
export const TAGINE_INNER_FLOOR_LOCAL_Y = 0.013;
/** Fixed tomato broth depth above the tagine inner floor (`y = tagineInnerFloorY + 0.015`). */
export const TAGINE_BROTH_FLOOR_OFFSET_Y = 0.015;
/** Broth surface height in tagine-local coordinates (`0.013 + 0.015 = 0.028m`). */
export const TAGINE_BROTH_LOCAL_Y = TAGINE_INNER_FLOOR_LOCAL_Y + TAGINE_BROTH_FLOOR_OFFSET_Y;
/** Strict 82% max radius for the tomato broth disc (`0.0984m`) so it never pokes through clay walls. */
export const TAGINE_MAX_BROTH_RADIUS = TAGINE_INNER_RADIUS * 0.82;
/** Rendered tomato broth disc radius (`0.098m`, 81.67% <= 82% of inner rim). */
export const TAGINE_BROTH_RADIUS = Math.min(0.098, TAGINE_MAX_BROTH_RADIUS);
/** Opaque under-bed sauce disc radius (`0.094m`, 78.33% <= 82% of inner rim). */
export const TAGINE_BROTH_UNDERBED_RADIUS = Math.min(0.094, TAGINE_MAX_BROTH_RADIUS - 0.004);
/** Strict 65% max drop radius for all falling/seated ingredients inside the tagine (0.078m). */
export const TAGINE_MAX_DROP_RADIUS = TAGINE_INNER_RADIUS * 0.65;

/** Clamps any local (x, z) drop coordinate strictly inside <= 65% of the tagine inner radius. */
export function clampXZToTagineDropRadius(
  x: number,
  z: number,
  margin = 0
): [number, number] {
  const limit = Math.max(0.005, TAGINE_MAX_DROP_RADIUS - margin);
  const r = Math.hypot(x, z);
  if (r <= limit || r < 1e-6) return [x, z];
  const s = limit / r;
  return [x * s, z * s];
}

export interface CulinaryPropSpec {
  readonly kind: CulinaryPropKind;
  readonly label: string;
  readonly category: 'cookware' | 'produce' | 'protein' | 'liquid' | 'garnish';
  readonly summary: string;
  readonly defaultScale: number;
}

export const CULINARY_PROP_CATALOG: readonly CulinaryPropSpec[] = [
  {
    kind: 'tagine',
    label: 'Terracotta Tagine (Base + Lid)',
    category: 'cookware',
    summary: 'Separate LatheGeometry clay base & conical lid with 4-step pop/seat animation',
    defaultScale: 1.0,
  },
  {
    kind: 'tagine_cutaway',
    label: 'Tagine Cutaway (0.35 Opacity Lid)',
    category: 'cookware',
    summary: 'Translucent cutaway lid over simmering tomato-amber broth & rising bubbles',
    defaultScale: 1.0,
  },
  {
    kind: 'skillet_pan',
    label: 'Cast-Iron & Copper Skillet',
    category: 'cookware',
    summary: 'LatheGeometry flared sauté pan with riveted brass handle & seasoned interior',
    defaultScale: 1.0,
  },
  {
    kind: 'stock_pot',
    label: 'Enameled Dutch Stock Pot',
    category: 'cookware',
    summary: 'Tall LatheGeometry pot with dual forged handles & optional cutaway simmer lid',
    defaultScale: 1.0,
  },
  {
    kind: 'cutting_board',
    label: 'Cedar Butcher-Block Board',
    category: 'cookware',
    summary: 'Beveled ExtrudeGeometry cedar plank board (roughness 0.52) grounded on y = 0',
    defaultScale: 1.0,
  },
  {
    kind: 'copper_pot',
    label: 'Hammered Copper Pot',
    category: 'cookware',
    summary: 'LatheGeometry hammered copper vessel with forged side handles',
    defaultScale: 1.0,
  },
  {
    kind: 'ceramic_pot',
    label: 'Glazed Fez Ceramic Pitcher',
    category: 'cookware',
    summary: 'Cobalt-and-ochre glazed Fez ceramic amphora with curved handle',
    defaultScale: 1.0,
  },
  {
    kind: 'whole_onion',
    label: 'Whole Purple-Red Onion',
    category: 'produce',
    summary: 'LatheGeometry ribbed red onion bulb (#c85a7c) grounded on board',
    defaultScale: 1.0,
  },
  {
    kind: 'diced_onion',
    label: 'Diced Onion Cubes (12)',
    category: 'produce',
    summary: '12 beveled cream-white ExtrudeGeometry cubes (#f7f2e0, roughness 0.35)',
    defaultScale: 1.0,
  },
  {
    kind: 'whole_tomato',
    label: 'Whole Heirloom Tomato',
    category: 'produce',
    summary: 'Ribbed LatheGeometry glossy heirloom tomato (#d63826, clearcoat 0.55) with green calyx',
    defaultScale: 1.0,
  },
  {
    kind: 'diced_tomato',
    label: 'Diced Tomato Cubes (12)',
    category: 'produce',
    summary: '12 glossy ruby beveled ExtrudeGeometry cubes (clearcoat 0.65) grounded on y = 0',
    defaultScale: 1.0,
  },
  {
    kind: 'whole_garlic',
    label: 'Whole Papery Garlic Bulb',
    category: 'produce',
    summary: 'Multi-clove ribbed LatheGeometry ivory garlic bulb (#f3ecda) with stem tuft',
    defaultScale: 1.0,
  },
  {
    kind: 'diced_garlic',
    label: 'Minced Garlic Chips (14)',
    category: 'produce',
    summary: '14 beveled translucent cream minced garlic pieces grounded on board/pan',
    defaultScale: 1.0,
  },
  {
    kind: 'kefta_meatballs',
    label: 'Kefta Meatballs (10)',
    category: 'protein',
    summary: '10 hand-rolled irregular spiced beef spheres with parsley flecks (roughness 0.45)',
    defaultScale: 1.0,
  },
  {
    kind: 'glossy_eggs',
    label: 'Glossy Poached Eggs (2)',
    category: 'protein',
    summary: 'Clearcoat egg whites (0.9) + rich amber yolks (1.0, roughness 0.05)',
    defaultScale: 1.0,
  },
  {
    kind: 'olive_oil_pour',
    label: 'Olive Oil Pour Ribbon',
    category: 'liquid',
    summary: 'Glossy amber TubeGeometry pour stream (clearcoat 1.0, opacity 0.85) + splash pool',
    defaultScale: 1.0,
  },
  {
    kind: 'simmering_broth',
    label: 'Simmering Broth & Bubbles',
    category: 'liquid',
    summary: 'Tomato-amber glaze disc (#c76818) + 8 stepped rising simmer bubbles',
    defaultScale: 1.0,
  },
  {
    kind: 'pasta_nest',
    label: 'Golden Pasta Ribbon Nest',
    category: 'produce',
    summary: 'TubeGeometry twirled golden spaghetti/tagliatelle nest with glossy butter sheen',
    defaultScale: 1.0,
  },
  {
    kind: 'spice_garnish',
    label: 'Paprika, Cumin & Cilantro',
    category: 'garnish',
    summary: 'InstancedMesh spice granules (#c94a1a, #b88a28) + fresh cilantro flakes',
    defaultScale: 1.0,
  },
  {
    kind: 'spice_pinch_bowl',
    label: 'Ceramic Spice Pinch Bowl',
    category: 'garnish',
    summary: 'LatheGeometry ceramic pinch bowl with textured conical cumin (#b88a28) or paprika (#c94a1a) mound',
    defaultScale: 1.0,
  },
  {
    kind: 'ceramic_spice_bowl',
    label: 'Ceramic Spice Bowl (Conical Mound)',
    category: 'garnish',
    summary: 'Hand-thrown Fez glazed ceramic spice bowl with cobalt rim, unglazed clay foot, textured conical spice mound & loose granules',
    defaultScale: 1.0,
  },
  {
    kind: 'organic_food_fallback',
    label: 'Smart Organic Clay Food',
    category: 'produce',
    summary: 'Tactile beveled multi-lobe organic clay/food mesh deterministically tinted by keyword',
    defaultScale: 1.0,
  },
  {
    kind: 'parametric_moroccan_prop',
    label: 'Parametric 50-Prop Moroccan Asset',
    category: 'produce',
    summary: 'Data-driven Lathe/Extrude/Tube/InstancedMesh builder for all 50 seeded Moroccan props',
    defaultScale: 1.0,
  },
];

const CULINARY_PROP_SET = new Set<string>(CULINARY_PROP_CATALOG.map((c) => c.kind));

export function isCulinaryPropKind(kind: PropKind | string): kind is CulinaryPropKind {
  return CULINARY_PROP_SET.has(kind);
}

export interface CulinaryPropOptions {
  seed?: number;
  lidPose?: 'closed' | 'offset' | 'open';
  cutawayOpacity?: number;
  layout?: 'grid' | 'ring';
  count?: number;
  ingredientLabel?: string;
  tintHex?: string;
  secondaryTintHex?: string;
  catalogArchetype?: string;
  foodState?: 'whole' | 'diced' | 'simmering';
  materialParams?: {
    roughness?: number;
    clearcoat?: number;
    bumpScale?: number;
    bumpSeed?: number;
  };
}

/** Deterministically maps any unrecognized culinary keyword to a warm, appetizing food hex tint. */
export function resolveIngredientTintHex(keyword: string): string {
  const k = keyword.toLowerCase().trim();
  if (/(butter|lemon|saffron|corn|turmeric|ginger|honey|parmesan|cheese|squash|mango)/.test(k)) {
    return '#e5b84b';
  }
  if (/(spinach|basil|zucchini|courgette|pea|broccoli|avocado|mint|olive|herb|jalapeno|lime|green|artichoke|pistachio)/.test(k)) {
    return '#4b8a42';
  }
  if (/(chili|harissa|pepper|red|paprika|pomegranate|beet|strawberry|chorizo|bacon|sausage)/.test(k)) {
    return '#c6422c';
  }
  if (/(carrot|pumpkin|apricot|sweet potato|salmon|shrimp|prawn|orange|tangerine|lentil)/.test(k)) {
    return '#df7a33';
  }
  if (/(mushroom|walnut|almond|beef|lamb|steak|cocoa|date|fig|soy|truffle|chestnut|cinnamon)/.test(k)) {
    return '#7c5338';
  }
  if (/(eggplant|aubergine|plum|fig|berry|shallot|cabbage|purple|radish)/.test(k)) {
    return '#7b4166';
  }
  if (/(cream|ricotta|feta|tofu|chicken|cod|fish|cauliflower|potato|chickpea|bean|rice|flour|couscous|bread|yogurt)/.test(k)) {
    return '#e6d6b8';
  }
  // Deterministic culinary hash palette fallback (warm appetizing hues only)
  let h = 2166136261;
  for (let i = 0; i < k.length; i++) {
    h ^= k.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const palette = ['#d67b3c', '#5b8f48', '#c8553d', '#dfb24a', '#9c6644', '#b85c6b', '#d99b52'];
  return palette[Math.abs(h) % palette.length];
}

export interface CulinaryPropRig {
  readonly kind: CulinaryPropKind;
  readonly root: THREE.Group;
  readonly update: (progress: number, timeSec: number) => void;
  readonly dispose: () => void;
}

/** Disposes geometries, materials, and textures owned by a parametric culinary prop. */
function makeDisposer(root: THREE.Group, ownedTextures: THREE.Texture[]): () => void {
  return () => {
    const mats = new Set<THREE.Material>();
    root.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      if (m.material) {
        if (Array.isArray(m.material)) m.material.forEach((x) => mats.add(x));
        else mats.add(m.material);
      }
    });
    mats.forEach((m) => m.dispose());
    ownedTextures.forEach((t) => t.dispose());
  };
}

/** Builds a hand-rolled irregular sphere geometry for kefta meatballs. */
function buildIrregularMeatballGeo(radius: number, seed: number): THREE.SphereGeometry {
  const rand = mulberry32(seed);
  const geo = new THREE.SphereGeometry(radius, 18, 14);
  const pos = geo.attributes.position;
  const p1 = rand() * Math.PI * 2;
  const p2 = rand() * Math.PI * 2;
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    const len = Math.hypot(vx, vy, vz) || 1;
    const nx = vx / len;
    const ny = vy / len;
    const nz = vz / len;
    const bump =
      1 +
      0.08 * Math.sin(nx * 5.2 + p1) * Math.cos(nz * 4.7 + p2) +
      0.05 * Math.sin(ny * 7.1 + p2);
    // Slightly flatter base so it seats naturally without rolling
    const yScale = ny < -0.5 ? 0.84 : 0.94;
    pos.setXYZ(i, vx * bump, vy * bump * yScale, vz * bump);
  }
  geo.computeBoundingBox();
  if (geo.boundingBox) geo.translate(0, -geo.boundingBox.min.y, 0);
  geo.computeVertexNormals();
  return geo;
}

/** Builds a single beveled cream-white diced onion cube grounded on y = 0. */
function buildDicedCubeGeo(size: number): THREE.ExtrudeGeometry {
  const hs = size * 0.42;
  const shape = new THREE.Shape();
  shape.moveTo(-hs, -hs);
  shape.lineTo(hs, -hs);
  shape.lineTo(hs, hs);
  shape.lineTo(-hs, hs);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: size * 0.72,
    bevelEnabled: true,
    bevelThickness: size * 0.14,
    bevelSize: size * 0.12,
    bevelSegments: 2,
  });
  geo.rotateX(-Math.PI / 2);
  geo.computeBoundingBox();
  if (geo.boundingBox) geo.translate(0, -geo.boundingBox.min.y, 0);
  geo.computeVertexNormals();
  return geo;
}

/** Builds a whole purple-red onion bulb grounded on y = 0. */
function buildWholeOnionMesh(seed: number): THREE.Group {
  const g = new THREE.Group();
  const profile: THREE.Vector2[] = [
    new THREE.Vector2(0.001, 0.000),
    new THREE.Vector2(0.012, 0.001),
    new THREE.Vector2(0.028, 0.010),
    new THREE.Vector2(0.036, 0.026),
    new THREE.Vector2(0.034, 0.044),
    new THREE.Vector2(0.022, 0.058),
    new THREE.Vector2(0.009, 0.068),
    new THREE.Vector2(0.005, 0.078),
    new THREE.Vector2(0.001, 0.080),
  ];
  const geo = new THREE.LatheGeometry(profile, 32);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const theta = Math.atan2(z, x);
    const ridge = 1 + 0.035 * Math.cos(theta * 14 + (seed % 7));
    pos.setX(i, x * ridge);
    pos.setZ(i, z * ridge);
  }
  geo.computeBoundingBox();
  if (geo.boundingBox) geo.translate(0, -geo.boundingBox.min.y, 0);
  geo.computeVertexNormals();

  const skinMat = new THREE.MeshStandardMaterial({
    color: 0xc85a7c,
    roughness: 0.38,
    metalness: 0.04,
  });
  const bulb = new THREE.Mesh(geo, skinMat);
  bulb.castShadow = true;
  bulb.receiveShadow = true;
  g.add(bulb);

  const tuft = new THREE.Mesh(
    new THREE.ConeGeometry(0.006, 0.014, 8),
    new THREE.MeshStandardMaterial({ color: 0x8e6b4f, roughness: 0.9 })
  );
  tuft.position.y = 0.082;
  tuft.castShadow = true;
  g.add(tuft);
  return g;
}

/** Builds a glossy clearcoat poached/fried egg grounded on y = 0. */
function buildSingleGlossyEgg(
  whiteMat: THREE.Material,
  yolkMat: THREE.Material,
  seed: number
): THREE.Group {
  const rand = mulberry32(seed);
  const g = new THREE.Group();
  const shape = new THREE.Shape();
  const pts = 18;
  for (let i = 0; i <= pts; i++) {
    const a = (i / pts) * Math.PI * 2;
    const rx = 0.032 * (1 + 0.14 * Math.sin(a * 3 + rand() * 0.4));
    const rz = 0.027 * (1 + 0.12 * Math.cos(a * 2 + 0.6));
    const x = Math.cos(a) * rx;
    const y = Math.sin(a) * rz;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  const whiteGeo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.0035,
    bevelEnabled: true,
    bevelThickness: 0.0022,
    bevelSize: 0.003,
    bevelSegments: 3,
  });
  whiteGeo.rotateX(-Math.PI / 2);
  whiteGeo.computeBoundingBox();
  if (whiteGeo.boundingBox) whiteGeo.translate(0, -whiteGeo.boundingBox.min.y, 0);
  whiteGeo.computeVertexNormals();

  const whiteMesh = new THREE.Mesh(whiteGeo, whiteMat);
  whiteMesh.castShadow = true;
  whiteMesh.receiveShadow = true;
  g.add(whiteMesh);

  const yolkGeo = new THREE.SphereGeometry(0.013, 20, 14);
  yolkGeo.scale(1.0, 0.62, 1.0);
  const yolkMesh = new THREE.Mesh(yolkGeo, yolkMat);
  yolkMesh.position.set(0.002, 0.009, -0.001);
  yolkMesh.castShadow = true;
  yolkMesh.receiveShadow = true;
  g.add(yolkMesh);
  return g;
}

/** Generates a 256x256 procedural tactile clay/food bump CanvasTexture so no fallback mesh is ever flat. */
function createOrganicClayBumpTexture(seed: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const rand = mulberry32(seed + 503);
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 650; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const r = 1.5 + rand() * 6.5;
      const v = Math.floor(96 + rand() * 68);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    // Subtle hand-sculpted fingerprint ridges
    ctx.strokeStyle = 'rgba(205,205,205,0.22)';
    ctx.lineWidth = 1.5;
    for (let y = 8; y < size; y += 11) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.bezierCurveTo(size * 0.33, y + (rand() - 0.5) * 6, size * 0.66, y + (rand() - 0.5) * 6, size, y);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.needsUpdate = true;
  return tex;
}

/** Builds a LatheGeometry cast-iron & hammered-copper sauté skillet grounded at y = 0. */
function buildSkilletPanGroup(copperMat: THREE.Material, seed: number): THREE.Group {
  const g = new THREE.Group();
  const profile: THREE.Vector2[] = [
    new THREE.Vector2(0.001, 0.000),
    new THREE.Vector2(0.112, 0.000),
    new THREE.Vector2(0.128, 0.009),
    new THREE.Vector2(0.146, 0.036),
    new THREE.Vector2(0.152, 0.048),
    new THREE.Vector2(0.146, 0.052),
    new THREE.Vector2(0.139, 0.046),
    new THREE.Vector2(0.123, 0.017),
    new THREE.Vector2(0.106, 0.010),
    new THREE.Vector2(0.001, 0.010),
  ];
  const bodyGeo = new THREE.LatheGeometry(profile, 64);
  bodyGeo.computeBoundingBox();
  if (bodyGeo.boundingBox) bodyGeo.translate(0, -bodyGeo.boundingBox.min.y, 0);
  bodyGeo.computeVertexNormals();

  const ironMat = new THREE.MeshStandardMaterial({
    color: 0x26282d,
    roughness: 0.44,
    metalness: 0.72,
  });
  const panBody = new THREE.Mesh(bodyGeo, ironMat);
  panBody.castShadow = true;
  panBody.receiveShadow = true;
  g.add(panBody);

  // Hammered copper heat-diffuser skirt band around outer lower rim
  const bandGeo = new THREE.CylinderGeometry(0.136, 0.118, 0.018, 48, 1, true);
  const band = new THREE.Mesh(bandGeo, copperMat);
  band.position.y = 0.015;
  band.castShadow = true;
  g.add(band);

  // Sculpted brass-riveted long skillet handle (ExtrudeGeometry + rounded grip)
  const handleMat = new THREE.MeshStandardMaterial({
    color: 0xb88940,
    roughness: 0.3,
    metalness: 0.85,
  });
  const handleCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.14, 0.042, 0),
    new THREE.Vector3(0.20, 0.062, 0),
    new THREE.Vector3(0.28, 0.082, 0),
  ]);
  const handleGeo = new THREE.TubeGeometry(handleCurve, 20, 0.0095, 10, false);
  handleGeo.scale(1, 0.78, 1.25);
  const handleMesh = new THREE.Mesh(handleGeo, handleMat);
  handleMesh.castShadow = true;
  g.add(handleMesh);

  // Hanging eye ring flush with end of handle + helper loop opposite side
  const eyeRing = new THREE.Mesh(new THREE.TorusGeometry(0.011, 0.0032, 8, 18), handleMat);
  eyeRing.rotation.x = Math.PI / 2;
  eyeRing.position.set(0.285, 0.064, 0);
  g.add(eyeRing);

  const helperLoop = new THREE.Mesh(new THREE.TorusGeometry(0.02, 0.0045, 8, 18, Math.PI), handleMat);
  helperLoop.rotation.x = Math.PI / 2;
  helperLoop.rotation.z = Math.PI / 2;
  helperLoop.position.set(-0.146, 0.042, 0);
  g.add(helperLoop);

  g.rotation.y = (seed % 5) * 0.06 - 0.18;
  return g;
}

/** Builds a tall LatheGeometry enameled Dutch stock pot with dual handles and optional cutaway lid. */
function buildStockPotGroup(
  cutawayLid: boolean,
  cutawayOpacity: number,
  seed: number
): { group: THREE.Group; lidMesh: THREE.Mesh } {
  const g = new THREE.Group();
  const profile: THREE.Vector2[] = [
    new THREE.Vector2(0.001, 0.000),
    new THREE.Vector2(0.108, 0.000),
    new THREE.Vector2(0.120, 0.012),
    new THREE.Vector2(0.126, 0.065),
    new THREE.Vector2(0.128, 0.118),
    new THREE.Vector2(0.135, 0.126),
    new THREE.Vector2(0.128, 0.130),
    new THREE.Vector2(0.120, 0.122),
    new THREE.Vector2(0.116, 0.022),
    new THREE.Vector2(0.095, 0.012),
    new THREE.Vector2(0.001, 0.012),
  ];
  const bodyGeo = new THREE.LatheGeometry(profile, 64);
  bodyGeo.computeBoundingBox();
  if (bodyGeo.boundingBox) bodyGeo.translate(0, -bodyGeo.boundingBox.min.y, 0);
  bodyGeo.computeVertexNormals();

  const enamelMat = new THREE.MeshPhysicalMaterial({
    color: 0x264b6e, // Deep Moroccan Fez indigo enamel
    roughness: 0.28,
    metalness: 0.08,
    clearcoat: 0.72,
    clearcoatRoughness: 0.18,
  });
  const potBody = new THREE.Mesh(bodyGeo, enamelMat);
  potBody.castShadow = true;
  potBody.receiveShadow = true;
  g.add(potBody);

  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xc99a45,
    roughness: 0.28,
    metalness: 0.88,
  });

  // Forged dual loop handles
  for (const side of [-1, 1]) {
    const loop = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.005, 8, 20, Math.PI), brassMat);
    loop.rotation.x = Math.PI / 2;
    loop.rotation.z = side > 0 ? -Math.PI / 2 : Math.PI / 2;
    loop.position.set(side * 0.126, 0.104, 0);
    loop.castShadow = true;
    g.add(loop);
  }

  // Domed LatheGeometry lid (solid or 0.35 cutaway translucent)
  const lidProfile: THREE.Vector2[] = [
    new THREE.Vector2(0.001, 0.036),
    new THREE.Vector2(0.048, 0.034),
    new THREE.Vector2(0.104, 0.020),
    new THREE.Vector2(0.129, 0.004),
    new THREE.Vector2(0.132, 0.000),
    new THREE.Vector2(0.122, 0.000),
    new THREE.Vector2(0.095, 0.014),
    new THREE.Vector2(0.001, 0.028),
  ];
  const lidGeo = new THREE.LatheGeometry(lidProfile, 56);
  const lidMat = enamelMat.clone();
  if (cutawayLid) {
    lidMat.transparent = true;
    lidMat.opacity = cutawayOpacity;
    lidMat.depthWrite = false;
  }
  const lidMesh = new THREE.Mesh(lidGeo, lidMat);
  lidMesh.position.y = 0.126;
  lidMesh.renderOrder = cutawayLid ? 4 : 0;
  lidMesh.castShadow = !cutawayLid;
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.015, 16, 12), brassMat);
  knob.scale.set(1.1, 0.72, 1.1);
  knob.position.y = 0.044;
  lidMesh.add(knob);
  g.add(lidMesh);

  g.rotation.y = (seed % 7) * 0.05;
  return { group: g, lidMesh };
}

/** Builds a single ribbed glossy red heirloom tomato (#d9381e, roughness 0.25) with 5-point green calyx star grounded at y = 0. */
function buildSingleGlossyTomato(seed: number, scale = 1.0): THREE.Group {
  const g = new THREE.Group();
  const profile: THREE.Vector2[] = [
    new THREE.Vector2(0.001, 0.0015),
    new THREE.Vector2(0.015, 0.000),
    new THREE.Vector2(0.029, 0.010),
    new THREE.Vector2(0.032, 0.025),
    new THREE.Vector2(0.028, 0.040),
    new THREE.Vector2(0.015, 0.047),
    new THREE.Vector2(0.005, 0.044),
    new THREE.Vector2(0.001, 0.042),
  ];
  const geo = new THREE.LatheGeometry(profile, 36);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const theta = Math.atan2(z, x);
    const lobe = 1 + 0.042 * Math.cos(theta * 6 + (seed % 5));
    pos.setX(i, x * lobe);
    pos.setZ(i, z * lobe);
  }
  geo.computeBoundingBox();
  if (geo.boundingBox) geo.translate(0, -geo.boundingBox.min.y, 0);
  geo.computeVertexNormals();

  const skinMat = new THREE.MeshPhysicalMaterial({
    color: 0xd9381e,
    roughness: 0.25,
    metalness: 0.0,
    clearcoat: 0.68,
    clearcoatRoughness: 0.16,
  });
  const body = new THREE.Mesh(geo, skinMat);
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);

  // Crisp 5-point green calyx star nestled into the top shoulder dimple
  const calyxMat = new THREE.MeshStandardMaterial({ color: 0x357a29, roughness: 0.58 });
  const calyxCenter = new THREE.Mesh(new THREE.CylinderGeometry(0.0042, 0.0048, 0.003, 10), calyxMat);
  calyxCenter.position.y = 0.045;
  g.add(calyxCenter);

  for (let i = 0; i < 5; i++) {
    const ang = (i / 5) * Math.PI * 2 + (seed % 3) * 0.22;
    const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.0042, 0.0185, 5), calyxMat);
    leaf.position.set(Math.cos(ang) * 0.0095, 0.0465, Math.sin(ang) * 0.0095);
    leaf.rotation.z = -Math.PI * 0.44;
    leaf.rotation.y = -ang;
    leaf.castShadow = true;
    g.add(leaf);
  }
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.0018, 0.0026, 0.011, 8), calyxMat);
  stem.position.y = 0.051;
  stem.rotation.z = 0.12;
  g.add(stem);

  if (scale !== 1.0) {
    g.scale.setScalar(scale);
  }
  return g;
}

/**
 * Builds 2 glossy red tomatoes (#d9381e, roughness 0.25) with green calyx stars
 * nestled side-by-side and grounded flush at y = 0.
 */
export function buildTomatoPairGroup(seed: number, count = 2): THREE.Group {
  const pair = new THREE.Group();
  pair.name = 'moroccan_prep_tomatoes';
  if (count <= 1) {
    pair.add(buildSingleGlossyTomato(seed, 1.0));
    return pair;
  }
  const t1 = buildSingleGlossyTomato(seed + 11, 0.96);
  t1.position.set(-0.029, 0, -0.008);
  t1.rotation.y = 0.45;
  pair.add(t1);

  const t2 = buildSingleGlossyTomato(seed + 29, 0.88);
  t2.position.set(0.028, 0, 0.014);
  t2.rotation.y = -1.1;
  t2.rotation.z = -0.06;
  pair.add(t2);
  return pair;
}

/** Generates a 256x256 granular spice albedo + bump CanvasTexture for conical spice mounds. */
function createSpiceMoundTextures(
  baseHex: string,
  seed: number
): { albedo: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const size = 256;
  const aCanvas = document.createElement('canvas');
  aCanvas.width = size;
  aCanvas.height = size;
  const bCanvas = document.createElement('canvas');
  bCanvas.width = size;
  bCanvas.height = size;

  const aCtx = aCanvas.getContext('2d');
  const bCtx = bCanvas.getContext('2d');
  const baseCol = new THREE.Color(baseHex);
  const br = Math.round(baseCol.r * 255);
  const bg = Math.round(baseCol.g * 255);
  const bb = Math.round(baseCol.b * 255);

  if (aCtx && bCtx) {
    const rand = mulberry32(seed + 911);
    aCtx.fillStyle = baseHex;
    aCtx.fillRect(0, 0, size, size);
    bCtx.fillStyle = '#808080';
    bCtx.fillRect(0, 0, size, size);

    for (let i = 0; i < 2400; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const r = 1.0 + rand() * 2.8;
      const delta = Math.round((rand() - 0.5) * 44);
      const cr = Math.max(0, Math.min(255, br + delta));
      const cg = Math.max(0, Math.min(255, bg + Math.round(delta * 0.82)));
      const cb = Math.max(0, Math.min(255, bb + Math.round(delta * 0.55)));
      aCtx.fillStyle = `rgb(${cr},${cg},${cb})`;
      aCtx.beginPath();
      aCtx.arc(x, y, r, 0, Math.PI * 2);
      aCtx.fill();

      const bv = Math.max(20, Math.min(240, 128 + delta * 2));
      bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
      bCtx.beginPath();
      bCtx.arc(x, y, r, 0, Math.PI * 2);
      bCtx.fill();
    }
  }

  const albedo = new THREE.CanvasTexture(aCanvas);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.wrapS = THREE.RepeatWrapping;
  albedo.wrapT = THREE.RepeatWrapping;
  albedo.repeat.set(2, 2);
  albedo.needsUpdate = true;

  const bump = new THREE.CanvasTexture(bCanvas);
  bump.wrapS = THREE.RepeatWrapping;
  bump.wrapT = THREE.RepeatWrapping;
  bump.repeat.set(2, 2);
  bump.needsUpdate = true;

  return { albedo, bump };
}

/** Deterministically maps a spice keyword to an authentic warm culinary spice hex tint. */
export function resolveSpiceTintHex(spiceLabelOrText: string): string {
  const lower = spiceLabelOrText.toLowerCase();
  if (/\b(paprika|chili|cayenne|harissa|red\s+pepper)\b/.test(lower)) return '#c94a1a';
  if (/\b(sumac)\b/.test(lower)) return '#8b2232';
  if (/\b(turmeric|curry)\b/.test(lower)) return '#d89b18';
  if (/\b(saffron)\b/.test(lower)) return '#d95b16';
  if (/\b(cinnamon|nutmeg|clove|allspice)\b/.test(lower)) return '#8f4a24';
  if (/\b(ras[\s-]el[\s-]hanout)\b/.test(lower)) return '#b96222';
  if (/\b(coriander)\b/.test(lower)) return '#9b7e3c';
  if (/\b(ginger)\b/.test(lower)) return '#c9a252';
  if (/\b(black\s+pepper|peppercorn|cracked\s+pepper|pepper)\b/.test(lower)) return '#3b3532';
  if (/\b(salt|sea\s+salt)\b/.test(lower)) return '#ebe6dc';
  return '#b88a28'; // Warm ground Moroccan cumin default
}

/** Generates a 256x256 glazed Fez cream ceramic texture with hand-painted cobalt & ochre motif band. */
function createCeramicBowlGlazeTexture(seed: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    const rand = mulberry32(seed + 313);
    // Warm cream stoneware glaze base
    const grad = ctx.createLinearGradient(0, 0, 0, size);
    grad.addColorStop(0.0, '#f5efe2');
    grad.addColorStop(0.55, '#ede3cf');
    grad.addColorStop(1.0, '#dfd1b8');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    // Subtle horizontal throwing rings
    for (let y = 0; y < size; y += 3) {
      const alpha = 0.035 + rand() * 0.04;
      ctx.fillStyle = rand() > 0.5 ? `rgba(110,82,54,${alpha})` : `rgba(255,250,242,${alpha})`;
      ctx.fillRect(0, y, size, 1.5);
    }

    // Hand-painted Moroccan Fez cobalt & saffron-ochre exterior band around mid-belly
    const bandY = Math.round(size * 0.44);
    ctx.fillStyle = '#214c84';
    ctx.fillRect(0, bandY - 5, size, 3);
    ctx.fillRect(0, bandY + 14, size, 3);

    const motifCount = 16;
    const step = size / motifCount;
    for (let i = 0; i < motifCount; i++) {
      const cx = (i + 0.5) * step;
      const cy = bandY + 6;
      ctx.fillStyle = i % 2 === 0 ? '#24528e' : '#c68a28';
      ctx.beginPath();
      ctx.moveTo(cx, cy - 5);
      ctx.lineTo(cx + 4.5, cy);
      ctx.lineTo(cx, cy + 5);
      ctx.lineTo(cx - 4.5, cy);
      ctx.closePath();
      ctx.fill();
    }

    // Subtle handmade glaze speckles
    for (let i = 0; i < 420; i++) {
      const x = rand() * size;
      const y = rand() * size;
      ctx.fillStyle = `rgba(115, 86, 58, ${0.04 + rand() * 0.07})`;
      ctx.fillRect(x, y, 1.5, 1.5);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Builds a procedural hand-thrown LatheGeometry ceramic spice bowl grounded strictly at y = 0,
 * featuring Fez glazed ceramic exterior, unglazed terracotta foot ring, hand-painted cobalt rim,
 * textured conical spice mound, and instanced loose spice granules.
 */
export function buildCeramicSpicePinchBowl(
  spiceHex = '#b88a28',
  seed = 409,
  ownedTextures?: THREE.Texture[]
): THREE.Group {
  const g = new THREE.Group();
  g.name = 'moroccan_ceramic_spice_bowl';

  // 1. Hand-thrown LatheGeometry ceramic bowl (bottom flush at exact y = 0.000)
  const bowlProfile: THREE.Vector2[] = [
    new THREE.Vector2(0.001, 0.0015),
    new THREE.Vector2(0.017, 0.001),
    new THREE.Vector2(0.020, 0.000), // Foot ring touches y = 0.000
    new THREE.Vector2(0.024, 0.000),
    new THREE.Vector2(0.027, 0.004),
    new THREE.Vector2(0.034, 0.011),
    new THREE.Vector2(0.0385, 0.019),
    new THREE.Vector2(0.040, 0.026),
    new THREE.Vector2(0.0385, 0.0285), // Rolled ceramic lip
    new THREE.Vector2(0.0345, 0.028),
    new THREE.Vector2(0.032, 0.019),
    new THREE.Vector2(0.024, 0.009),
    new THREE.Vector2(0.001, 0.007),
  ];
  const bowlGeo = new THREE.LatheGeometry(bowlProfile, 40);
  bowlGeo.computeBoundingBox();
  if (bowlGeo.boundingBox) bowlGeo.translate(0, -bowlGeo.boundingBox.min.y, 0);
  bowlGeo.computeVertexNormals();

  const glazeTex = createCeramicBowlGlazeTexture(seed);
  if (ownedTextures) {
    ownedTextures.push(glazeTex);
  }

  // Warm glazed Fez cream ceramic bowl with clearcoat sheen
  const ceramicMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: glazeTex,
    roughness: 0.24,
    metalness: 0.02,
    clearcoat: 0.78,
    clearcoatRoughness: 0.14,
  });
  const bowlMesh = new THREE.Mesh(bowlGeo, ceramicMat);
  bowlMesh.name = 'ceramic_spice_bowl_body';
  bowlMesh.castShadow = true;
  bowlMesh.receiveShadow = true;
  g.add(bowlMesh);

  // 2. Unglazed matte terracotta foot ring accent for tactile roughness contrast (>= 0.25 delta)
  const footRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.022, 0.0018, 8, 32),
    new THREE.MeshStandardMaterial({
      color: 0xb66c49,
      roughness: 0.86,
      metalness: 0.0,
    })
  );
  footRing.name = 'ceramic_spice_bowl_foot_ring';
  footRing.rotation.x = Math.PI / 2;
  footRing.position.y = 0.0018;
  footRing.receiveShadow = true;
  g.add(footRing);

  // 3. Hand-painted cobalt glaze rim ring around upper lip
  const rimBand = new THREE.Mesh(
    new THREE.TorusGeometry(0.0372, 0.0018, 8, 40),
    new THREE.MeshPhysicalMaterial({
      color: 0x214c84,
      roughness: 0.20,
      clearcoat: 0.85,
      clearcoatRoughness: 0.12,
    })
  );
  rimBand.name = 'ceramic_spice_bowl_cobalt_rim';
  rimBand.rotation.x = Math.PI / 2;
  rimBand.position.y = 0.0278;
  g.add(rimBand);

  // 4. Textured conical spice mound rising naturally above the ceramic bowl lip
  const moundProfile: THREE.Vector2[] = [
    new THREE.Vector2(0.0005, 0.027),
    new THREE.Vector2(0.0055, 0.0252),
    new THREE.Vector2(0.0135, 0.0195),
    new THREE.Vector2(0.0225, 0.0120),
    new THREE.Vector2(0.0305, 0.0050),
    new THREE.Vector2(0.0342, 0.0012),
    new THREE.Vector2(0.0315, 0.0),
    new THREE.Vector2(0.0005, 0.0),
  ];
  const moundGeo = new THREE.LatheGeometry(moundProfile, 36);
  const mPos = moundGeo.attributes.position;
  for (let i = 0; i < mPos.count; i++) {
    const x = mPos.getX(i);
    const y = mPos.getY(i);
    const z = mPos.getZ(i);
    const ang = Math.atan2(z, x);
    const grainRipple =
      1 +
      (0.038 * Math.sin(ang * 7 + y * 95 + seed) +
        0.022 * Math.cos(ang * 11 - y * 130 + seed * 0.7)) *
        Math.min(1, y / 0.014);
    mPos.setXYZ(i, x * grainRipple, y, z * grainRipple);
  }
  moundGeo.computeVertexNormals();

  const spiceTex = createSpiceMoundTextures(spiceHex, seed);
  if (ownedTextures) {
    ownedTextures.push(spiceTex.albedo, spiceTex.bump);
  }
  const spiceMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: spiceTex.albedo,
    bumpMap: spiceTex.bump,
    bumpScale: 0.0052,
    roughness: 0.92,
    metalness: 0.0,
  });
  const moundMesh = new THREE.Mesh(moundGeo, spiceMat);
  moundMesh.name = 'ceramic_spice_conical_mound';
  moundMesh.position.y = 0.0155;
  moundMesh.castShadow = true;
  moundMesh.receiveShadow = true;
  g.add(moundMesh);

  // 5. Micro-scattered loose spice granules along the conical mound slope & inner bowl rim
  const rand = mulberry32(seed + 619);
  const granuleCount = 28;
  const granuleGeo = new THREE.DodecahedronGeometry(0.00145, 0);
  const granuleMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(spiceHex).offsetHSL(0, 0.04, -0.06),
    roughness: 0.94,
    metalness: 0.0,
  });
  const granules = new THREE.InstancedMesh(granuleGeo, granuleMat, granuleCount);
  granules.name = 'ceramic_spice_loose_granules';
  const dummy = new THREE.Object3D();
  const baseSpiceCol = new THREE.Color(spiceHex);
  const tmpCol = new THREE.Color();
  for (let i = 0; i < granuleCount; i++) {
    const t = 0.14 + rand() * 0.82; // 0 = peak, 1 = outer rim
    const ang = (i / granuleCount) * Math.PI * 2 + (rand() - 0.5) * 0.45;
    const rad = t * 0.0325;
    const coneY = 0.0155 + (1 - t) * 0.0255 + 0.0008;
    dummy.position.set(Math.cos(ang) * rad, coneY, Math.sin(ang) * rad);
    dummy.rotation.set(rand() * Math.PI, rand() * Math.PI, rand() * Math.PI);
    const sc = 0.72 + rand() * 0.65;
    dummy.scale.set(sc, sc * 0.85, sc);
    dummy.updateMatrix();
    granules.setMatrixAt(i, dummy.matrix);
    tmpCol.copy(baseSpiceCol).offsetHSL((rand() - 0.5) * 0.03, (rand() - 0.5) * 0.06, (rand() - 0.5) * 0.12);
    granules.setColorAt(i, tmpCol);
  }
  granules.instanceMatrix.needsUpdate = true;
  if (granules.instanceColor) granules.instanceColor.needsUpdate = true;
  granules.computeBoundingSphere();
  granules.castShadow = true;
  g.add(granules);

  return g;
}

/** Named alias for the procedural ceramic spice bowl prop with textured conical spice mound. */
export const buildCeramicSpiceBowl = buildCeramicSpicePinchBowl;

/** Builds a ribbed multi-clove papery garlic bulb grounded at y = 0. */
function buildWholeGarlicMesh(seed: number): THREE.Group {
  const g = new THREE.Group();
  const profile: THREE.Vector2[] = [
    new THREE.Vector2(0.001, 0.000),
    new THREE.Vector2(0.018, 0.001),
    new THREE.Vector2(0.029, 0.012),
    new THREE.Vector2(0.027, 0.028),
    new THREE.Vector2(0.015, 0.040),
    new THREE.Vector2(0.006, 0.052),
    new THREE.Vector2(0.004, 0.060),
    new THREE.Vector2(0.001, 0.061),
  ];
  const geo = new THREE.LatheGeometry(profile, 36);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const theta = Math.atan2(z, x);
    const bell = y < 0.04 ? Math.sin((y / 0.04) * Math.PI) : 0;
    const clove = 1 + 0.11 * bell * Math.abs(Math.cos(theta * 3.5 + (seed % 3)));
    pos.setX(i, x * clove);
    pos.setZ(i, z * clove);
  }
  geo.computeBoundingBox();
  if (geo.boundingBox) geo.translate(0, -geo.boundingBox.min.y, 0);
  geo.computeVertexNormals();

  const skinMat = new THREE.MeshStandardMaterial({
    color: 0xf3ecda,
    roughness: 0.72,
    metalness: 0.02,
  });
  const bulb = new THREE.Mesh(geo, skinMat);
  bulb.castShadow = true;
  bulb.receiveShadow = true;
  g.add(bulb);

  // Subtle purple-blush root collar
  const rootDisc = new THREE.Mesh(
    new THREE.CylinderGeometry(0.009, 0.011, 0.003, 12),
    new THREE.MeshStandardMaterial({ color: 0xa68f7a, roughness: 0.9 })
  );
  rootDisc.position.y = 0.0015;
  g.add(rootDisc);
  return g;
}

/** Builds a twirled TubeGeometry pasta ribbon nest (switches to buttered gloss when simmering). */
function buildPastaNestGroup(isSimmering: boolean, seed: number): THREE.Group {
  const g = new THREE.Group();
  const rand = mulberry32(seed + 311);
  const pastaMat = new THREE.MeshPhysicalMaterial({
    color: isSimmering ? 0xf0c95e : 0xe5be63,
    roughness: isSimmering ? 0.18 : 0.42,
    metalness: 0.0,
    clearcoat: isSimmering ? 0.85 : 0.12,
    clearcoatRoughness: 0.14,
  });

  for (let s = 0; s < 10; s++) {
    const pts: THREE.Vector3[] = [];
    const baseAngle = (s / 10) * Math.PI * 2;
    const rBase = 0.022 + (s % 4) * 0.016;
    const yBase = 0.005 + Math.floor(s / 3) * 0.008;
    for (let k = 0; k <= 12; k++) {
      const u = k / 12;
      const a = baseAngle + u * Math.PI * 2.35;
      const r = rBase + Math.sin(u * Math.PI * 3 + s) * 0.012;
      const y = yBase + Math.sin(u * Math.PI * 2 + rand() * 0.8) * 0.006 + (1 - Math.abs(u - 0.5) * 2) * 0.008;
      pts.push(new THREE.Vector3(Math.cos(a) * r, Math.max(0.004, y), Math.sin(a) * r));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    const tubeGeo = new THREE.TubeGeometry(curve, 36, 0.0032, 7, false);
    const strand = new THREE.Mesh(tubeGeo, pastaMat);
    strand.castShadow = true;
    strand.receiveShadow = true;
    g.add(strand);
  }

  // Melting golden butter pat on top when simmering
  if (isSimmering) {
    const patGeo = buildDicedCubeGeo(0.022);
    patGeo.scale(1.2, 0.45, 1.1);
    const butterMat = new THREE.MeshPhysicalMaterial({
      color: 0xf7d86c,
      roughness: 0.12,
      clearcoat: 0.92,
      clearcoatRoughness: 0.08,
    });
    const pat = new THREE.Mesh(patGeo, butterMat);
    pat.position.set(0.004, 0.026, -0.002);
    pat.rotation.y = 0.4;
    pat.castShadow = true;
    g.add(pat);
  }
  return g;
}

/**
 * Smart Fallback Organic Food Builder — NEVER uses a plain untextured BoxGeometry.
 * Builds tactile beveled multi-lobe organic ExtrudeGeometry + hand-rolled clay bump texture,
 * tinted deterministically by keyword and shaped according to foodState (whole / diced / simmering).
 */
function buildOrganicFallbackFood(
  tintHex: string,
  foodState: 'whole' | 'diced' | 'simmering',
  seed: number,
  ownedTextures: THREE.Texture[],
  materialParams?: CulinaryPropOptions['materialParams']
): { group: THREE.Group; pieces: THREE.Mesh[] } {
  const g = new THREE.Group();
  const effectiveSeed = materialParams?.bumpSeed ?? seed;
  const rand = mulberry32(effectiveSeed + 709);
  const bumpTex = createOrganicClayBumpTexture(effectiveSeed);
  ownedTextures.push(bumpTex);

  const baseColor = new THREE.Color(tintHex);
  const mat = new THREE.MeshPhysicalMaterial({
    color: baseColor,
    bumpMap: bumpTex,
    bumpScale: materialParams?.bumpScale ?? 0.0032,
    roughness: materialParams?.roughness ?? (foodState === 'simmering' ? 0.22 : 0.62),
    metalness: 0.02,
    clearcoat: materialParams?.clearcoat ?? (foodState === 'simmering' ? 0.78 : 0.12),
    clearcoatRoughness: 0.2,
  });

  const pieces: THREE.Mesh[] = [];

  if (foodState === 'whole') {
    // Sculpted organic beveled heirloom food cluster (3 nested rounded lobes)
    const shape = new THREE.Shape();
    const pts = 20;
    for (let i = 0; i <= pts; i++) {
      const a = (i / pts) * Math.PI * 2;
      const r = 0.032 * (1 + 0.18 * Math.sin(a * 3 + seed) + 0.09 * Math.cos(a * 5 + 0.7));
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r * 0.82;
      if (i === 0) shape.moveTo(x, y);
      else shape.lineTo(x, y);
    }
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.018,
      bevelEnabled: true,
      bevelThickness: 0.009,
      bevelSize: 0.008,
      bevelSegments: 4,
    });
    geo.rotateX(-Math.PI / 2);
    geo.computeBoundingBox();
    if (geo.boundingBox) geo.translate(0, -geo.boundingBox.min.y, 0);
    geo.computeVertexNormals();

    const main = new THREE.Mesh(geo, mat);
    main.castShadow = true;
    main.receiveShadow = true;
    g.add(main);
    pieces.push(main);

    // Secondary organic accent piece beside it for natural stop-motion composition
    const side = new THREE.Mesh(geo.clone(), mat);
    side.scale.set(0.68, 0.78, 0.68);
    side.position.set(0.042, 0, 0.018);
    side.rotation.y = 1.1;
    side.castShadow = true;
    side.receiveShadow = true;
    g.add(side);
    pieces.push(side);
  } else {
    // Diced or Simmering: 10 beveled organic hand-chopped medallions/chunks
    const count = 10;
    for (let i = 0; i < count; i++) {
      const s = new THREE.Shape();
      const rBase = 0.009 + rand() * 0.0035;
      for (let k = 0; k <= 10; k++) {
        const a = (k / 10) * Math.PI * 2;
        const r = rBase * (1 + 0.22 * Math.sin(a * 3 + i));
        const px = Math.cos(a) * r;
        const py = Math.sin(a) * r;
        if (k === 0) s.moveTo(px, py);
        else s.lineTo(px, py);
      }
      const geo = new THREE.ExtrudeGeometry(s, {
        depth: 0.007,
        bevelEnabled: true,
        bevelThickness: 0.003,
        bevelSize: 0.0025,
        bevelSegments: 2,
      });
      geo.rotateX(-Math.PI / 2);
      geo.computeBoundingBox();
      if (geo.boundingBox) geo.translate(0, -geo.boundingBox.min.y, 0);
      geo.computeVertexNormals();

      const mesh = new THREE.Mesh(geo, mat);
      if (foodState === 'simmering') {
        const ang = (i / count) * Math.PI * 2 + rand() * 0.3;
        const rad = 0.018 + rand() * 0.044;
        const [cx, cz] = clampXZToTagineDropRadius(Math.cos(ang) * rad, Math.sin(ang) * rad, 0.012);
        mesh.position.set(cx, 0.002, cz);
      } else {
        const col = i % 5;
        const row = Math.floor(i / 5);
        mesh.position.set((col - 2) * 0.024 + (rand() - 0.5) * 0.005, 0, (row - 0.5) * 0.026 + (rand() - 0.5) * 0.005);
      }
      mesh.rotation.y = rand() * Math.PI * 2;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      g.add(mesh);
      pieces.push(mesh);
    }
  }

  return { group: g, pieces };
}

/**
 * Spawns any registered Moroccan cookware or food prop cleanly grounded on `y = 0`
 * with `castShadow` and `receiveShadow` enabled and a deterministic `update(progress, timeSec)` hook.
 */
export function spawnCulinaryPropByName(
  kind: CulinaryPropKind,
  options: CulinaryPropOptions = {}
): CulinaryPropRig {
  const seed = options.seed ?? 104729;
  const root = new THREE.Group();
  root.name = `culinary_prop_${kind}`;
  const ownedTextures: THREE.Texture[] = [];

  let update: (progress: number, timeSec: number) => void = () => {};

  switch (kind) {
    case 'tagine':
    case 'tagine_cutaway': {
      const isCutaway = kind === 'tagine_cutaway';
      const baseTerracotta = createMoroccanSurfaceMaterial('terracotta', seed);
      const lidTerracotta = createMoroccanSurfaceMaterial('terracotta', seed + 13);
      ownedTextures.push(...baseTerracotta.textures, ...lidTerracotta.textures);

      const lidMat = lidTerracotta.material;
      const targetOpacity = isCutaway ? (options.cutawayOpacity ?? 0.35) : 1.0;
      if (targetOpacity < 0.99) {
        lidMat.transparent = true;
        lidMat.opacity = targetOpacity;
        lidMat.depthWrite = false;
      }

      const baseMesh = buildTagineBaseDish(baseTerracotta.material);
      const lidMesh = buildTagineConicalLid(lidMat);
      lidMesh.renderOrder = isCutaway ? 4 : 0;
      root.add(baseMesh, lidMesh);

      const lidSeatedY = 0.047;
      if (options.lidPose === 'open') {
        lidMesh.position.set(0.22, 0, -0.14);
      } else if (options.lidPose === 'offset') {
        lidMesh.position.set(0.025, lidSeatedY + 0.005, 0);
        lidMesh.rotation.z = -0.11;
      } else {
        lidMesh.position.set(0, lidSeatedY, 0);
      }

      const bubbles: Array<{ mesh: THREE.Mesh; baseX: number; baseZ: number; phase: number }> = [];
      let cutawayBrothDisc: THREE.Mesh | null = null;
      let cutawayUnderBed: THREE.Mesh | null = null;
      if (isCutaway) {
        const brothRes = createMoroccanSurfaceMaterial('simmer_broth_clearcoat', seed + 21);
        ownedTextures.push(...brothRes.textures);
        brothRes.material.polygonOffset = true;
        brothRes.material.polygonOffsetFactor = -1;
        brothRes.material.polygonOffsetUnits = -1;

        const underBedMat = new THREE.MeshStandardMaterial({
          color: 0x9c4512,
          roughness: 0.38,
          metalness: 0.0,
        });
        cutawayUnderBed = new THREE.Mesh(
          new THREE.CircleGeometry(TAGINE_BROTH_UNDERBED_RADIUS, 64),
          underBedMat
        );
        cutawayUnderBed.name = 'moroccan_tagine_cutaway_broth_underbed';
        cutawayUnderBed.rotation.set(-Math.PI / 2, 0, 0);
        cutawayUnderBed.position.set(0, TAGINE_BROTH_LOCAL_Y - 0.0022, 0);
        cutawayUnderBed.receiveShadow = true;
        root.add(cutawayUnderBed);

        cutawayBrothDisc = new THREE.Mesh(
          new THREE.CircleGeometry(TAGINE_BROTH_RADIUS, 64),
          brothRes.material
        );
        cutawayBrothDisc.name = 'moroccan_tagine_cutaway_broth_disc';
        cutawayBrothDisc.rotation.set(-Math.PI / 2, 0, 0);
        cutawayBrothDisc.position.set(0, TAGINE_BROTH_LOCAL_Y, 0);
        cutawayBrothDisc.receiveShadow = true;
        root.add(cutawayBrothDisc);

        const rand = mulberry32(seed + 41);
        for (let i = 0; i < 8; i++) {
          const ang = (i / 8) * Math.PI * 2 + rand() * 0.4;
          const rad = 0.018 + rand() * 0.052;
          const bRad = 0.0055 + rand() * 0.0025;
          const [bx, bz] = clampXZToTagineDropRadius(Math.cos(ang) * rad, Math.sin(ang) * rad, bRad);
          const bMesh = new THREE.Mesh(
            new THREE.SphereGeometry(bRad, 12, 10),
            brothRes.material
          );
          bMesh.position.set(bx, TAGINE_BROTH_LOCAL_Y + 0.002, bz);
          root.add(bMesh);
          bubbles.push({ mesh: bMesh, baseX: bx, baseZ: bz, phase: rand() });
        }
      }

      update = (progress, timeSec) => {
        if (!isCutaway && options.lidPose === undefined) {
          // Gentle stepped lift preview on non-cutaway tagine when setPieceProgress advances
          const lift = Math.max(0, Math.min(1, (progress - 0.55) / 0.35));
          lidMesh.position.set(lift * 0.16, lidSeatedY * (1 - lift) + Math.sin(lift * Math.PI) * 0.08, -lift * 0.1);
          lidMesh.rotation.z = -Math.sin(lift * Math.PI) * 0.14;
        }
        // Strictly lock horizontal orientation & height (zero X/Z tilt during any animation)
        if (cutawayBrothDisc) {
          cutawayBrothDisc.rotation.set(-Math.PI / 2, 0, 0);
          cutawayBrothDisc.position.set(0, TAGINE_BROTH_LOCAL_Y, 0);
        }
        if (cutawayUnderBed) {
          cutawayUnderBed.rotation.set(-Math.PI / 2, 0, 0);
          cutawayUnderBed.position.set(0, TAGINE_BROTH_LOCAL_Y - 0.0022, 0);
        }
        for (const b of bubbles) {
          const cyc = (timeSec * 0.9 + b.phase) % 1;
          b.mesh.position.set(b.baseX, TAGINE_BROTH_LOCAL_Y + 0.002 + cyc * 0.014, b.baseZ);
          const sc = cyc < 0.78 ? 0.5 + cyc * 1.1 : Math.max(0.01, (1 - cyc) * 4.5);
          b.mesh.scale.setScalar(sc);
        }
      };
      break;
    }

    case 'cutting_board': {
      const cedar = createMoroccanSurfaceMaterial('cedar_board', seed);
      ownedTextures.push(...cedar.textures);
      const { mesh } = buildCedarCuttingBoard(cedar.material);
      root.add(mesh);
      break;
    }

    case 'copper_pot': {
      const copper = createMoroccanSurfaceMaterial('hammered_copper', seed);
      ownedTextures.push(...copper.textures);
      root.add(buildMidgroundCopperPot(copper.material));
      break;
    }

    case 'ceramic_pot': {
      const ceramic = createMoroccanSurfaceMaterial('fez_ceramic', seed);
      ownedTextures.push(...ceramic.textures);
      root.add(buildMidgroundCeramicPot(ceramic.material));
      break;
    }

    case 'whole_onion': {
      root.add(buildWholeOnionMesh(seed));
      break;
    }

    case 'diced_onion': {
      const count = options.count ?? 12;
      const rand = mulberry32(seed + 101);
      const inVessel = options.foodState === 'simmering';
      const cubeMat = new THREE.MeshPhysicalMaterial({
        color: 0xf7f2e0,
        roughness: 0.35,
        metalness: 0.0,
        clearcoat: 0.3,
        clearcoatRoughness: 0.35,
      });
      const cubes: THREE.Mesh[] = [];
      for (let i = 0; i < count; i++) {
        const sz = 0.013 + rand() * 0.004;
        const geo = buildDicedCubeGeo(sz);
        const m = new THREE.Mesh(geo, cubeMat);
        if (inVessel) {
          const ang = (i / count) * Math.PI * 2 + rand() * 0.35;
          const rad = Math.sqrt((i + 0.5) / count) * 0.058;
          const [cx, cz] = clampXZToTagineDropRadius(Math.cos(ang) * rad, Math.sin(ang) * rad, sz);
          m.position.set(cx, 0, cz);
        } else {
          const col = i % 4;
          const row = Math.floor(i / 4);
          m.position.set((col - 1.5) * 0.024 + (rand() - 0.5) * 0.006, 0, (row - 1) * 0.024 + (rand() - 0.5) * 0.006);
        }
        m.rotation.y = rand() * Math.PI * 2;
        m.castShadow = true;
        m.receiveShadow = true;
        root.add(m);
        cubes.push(m);
      }
      update = (progress) => {
        const visibleCount = Math.max(1, Math.round(progress * cubes.length));
        for (let i = 0; i < cubes.length; i++) {
          cubes[i].visible = i < visibleCount;
        }
      };
      break;
    }

    case 'kefta_meatballs': {
      const count = options.count ?? 10;
      const kefta = createMoroccanSurfaceMaterial('kefta_meat', seed + 17);
      ownedTextures.push(...kefta.textures);
      const layout = options.layout ?? 'grid';
      const balls: THREE.Mesh[] = [];
      for (let i = 0; i < count; i++) {
        const geo = buildIrregularMeatballGeo(0.0185, seed + i * 31);
        const m = new THREE.Mesh(geo, kefta.material);
        if (layout === 'ring') {
          const ang = (i / count) * Math.PI * 2;
          // Strictly <= 65% of tagine inner radius (0.066m <= 0.078m) so meatballs never clip the clay rim
          const [cx, cz] = clampXZToTagineDropRadius(Math.cos(ang) * 0.066, Math.sin(ang) * 0.066);
          m.position.set(cx, 0, cz);
        } else {
          const col = i % 2;
          const row = Math.floor(i / 2);
          m.position.set((col - 0.5) * 0.056, 0, (row - 2) * 0.048);
        }
        m.castShadow = true;
        m.receiveShadow = true;
        root.add(m);
        balls.push(m);
      }
      update = (progress) => {
        const vis = Math.max(1, Math.round(progress * balls.length));
        for (let i = 0; i < balls.length; i++) {
          balls[i].visible = i < vis;
        }
      };
      break;
    }

    case 'glossy_eggs': {
      const white = createMoroccanSurfaceMaterial('egg_white_clearcoat', seed);
      const yolk = createMoroccanSurfaceMaterial('egg_yolk_clearcoat', seed);
      const count = options.count ?? 2;
      const eggs: THREE.Group[] = [];
      for (let i = 0; i < count; i++) {
        const egg = buildSingleGlossyEgg(white.material, yolk.material, seed + i * 19);
        const [ex, ez] = clampXZToTagineDropRadius(
          (i - (count - 1) * 0.5) * 0.056,
          i % 2 === 0 ? -0.012 : 0.012,
          0.018
        );
        egg.position.set(ex, 0, ez);
        egg.rotation.y = i * 1.1;
        root.add(egg);
        eggs.push(egg);
      }
      update = (progress) => {
        for (let i = 0; i < eggs.length; i++) {
          const dropU = Math.max(0, Math.min(1, progress * 1.8 - i * 0.35));
          eggs[i].position.y = (1 - dropU) * 0.04;
          eggs[i].visible = dropU > 0.02;
        }
      };
      break;
    }

    case 'olive_oil_pour': {
      const oil = createMoroccanSurfaceMaterial('olive_oil_clearcoat', seed);
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.07, 0.24, -0.02),
        new THREE.Vector3(-0.032, 0.16, -0.008),
        new THREE.Vector3(-0.008, 0.075, 0.0),
        new THREE.Vector3(0.0, 0.004, 0.0),
      ]);
      const tubeGeo = new THREE.TubeGeometry(curve, 48, 0.0055, 12, false);
      const tubeMesh = new THREE.Mesh(tubeGeo, oil.material);
      tubeMesh.castShadow = true;
      root.add(tubeMesh);

      const poolMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.046, 0.004, 28), oil.material);
      poolMesh.position.y = 0.002;
      poolMesh.receiveShadow = true;
      root.add(poolMesh);

      const totalIndices = tubeGeo.index ? tubeGeo.index.count : 0;
      update = (progress) => {
        const p = Math.max(0.05, Math.min(1, progress));
        if (totalIndices > 0) {
          tubeGeo.setDrawRange(0, Math.floor(totalIndices * p));
        }
        const poolScale = 0.35 + p * 0.75;
        poolMesh.scale.set(poolScale, 1, poolScale);
      };
      break;
    }

    case 'simmering_broth': {
      const broth = createMoroccanSurfaceMaterial('simmer_broth_clearcoat', seed);
      broth.material.polygonOffset = true;
      broth.material.polygonOffsetFactor = -1;
      broth.material.polygonOffsetUnits = -1;

      const underBedMat = new THREE.MeshStandardMaterial({
        color: 0x9c4512,
        roughness: 0.38,
        metalness: 0.0,
      });
      const underBed = new THREE.Mesh(
        new THREE.CircleGeometry(TAGINE_BROTH_UNDERBED_RADIUS, 64),
        underBedMat
      );
      underBed.name = 'moroccan_simmering_broth_underbed';
      underBed.rotation.set(-Math.PI / 2, 0, 0);
      underBed.position.set(0, TAGINE_BROTH_FLOOR_OFFSET_Y - 0.0022, 0);
      underBed.receiveShadow = true;
      root.add(underBed);

      const disc = new THREE.Mesh(
        new THREE.CircleGeometry(TAGINE_BROTH_RADIUS, 64),
        broth.material
      );
      disc.name = 'moroccan_simmering_broth_disc';
      disc.rotation.set(-Math.PI / 2, 0, 0);
      disc.position.set(0, TAGINE_BROTH_FLOOR_OFFSET_Y, 0);
      disc.receiveShadow = true;
      root.add(disc);

      const rand = mulberry32(seed + 77);
      const bubbles: Array<{ mesh: THREE.Mesh; x: number; z: number; phase: number }> = [];
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2 + rand() * 0.4;
        const r = 0.016 + rand() * 0.052;
        const bRad = 0.0058;
        const [bx, bz] = clampXZToTagineDropRadius(Math.cos(ang) * r, Math.sin(ang) * r, bRad);
        const b = new THREE.Mesh(new THREE.SphereGeometry(bRad, 12, 10), broth.material);
        b.position.set(bx, TAGINE_BROTH_FLOOR_OFFSET_Y + 0.002, bz);
        root.add(b);
        bubbles.push({ mesh: b, x: bx, z: bz, phase: rand() });
      }
      update = (progress, timeSec) => {
        const sc = 0.4 + Math.min(1, progress) * 0.6;
        // CircleGeometry lies in local XY -> radial scale is (sc, sc, 1) with rotation locked strictly horizontal
        disc.rotation.set(-Math.PI / 2, 0, 0);
        disc.position.set(0, TAGINE_BROTH_FLOOR_OFFSET_Y, 0);
        disc.scale.set(sc, sc, 1);

        underBed.rotation.set(-Math.PI / 2, 0, 0);
        underBed.position.set(0, TAGINE_BROTH_FLOOR_OFFSET_Y - 0.0022, 0);
        underBed.scale.set(sc, sc, 1);

        for (const b of bubbles) {
          const cyc = (timeSec * 0.85 + b.phase) % 1;
          b.mesh.position.set(b.x * sc, TAGINE_BROTH_FLOOR_OFFSET_Y + 0.002 + cyc * 0.012, b.z * sc);
          b.mesh.scale.setScalar(cyc < 0.75 ? 0.5 + cyc : Math.max(0.01, (1 - cyc) * 4));
        }
      };
      break;
    }

    case 'spice_garnish': {
      const rand = mulberry32(seed + 223);
      const count = 42;
      const granuleGeo = new THREE.SphereGeometry(0.0024, 6, 5);
      const paprikaMat = new THREE.MeshStandardMaterial({ color: 0xc94a1a, roughness: 0.88 });
      const cuminMat = new THREE.MeshStandardMaterial({ color: 0xb88a28, roughness: 0.88 });
      const cilantroGeo = new THREE.PlaneGeometry(0.009, 0.0055);
      cilantroGeo.rotateX(-Math.PI / 2);
      const cilantroMat = new THREE.MeshStandardMaterial({
        color: 0x2e7d32,
        roughness: 0.55,
        side: THREE.DoubleSide,
      });

      const paprikaInst = new THREE.InstancedMesh(granuleGeo, paprikaMat, count);
      const cuminInst = new THREE.InstancedMesh(granuleGeo, cuminMat, count);
      const cilantroInst = new THREE.InstancedMesh(cilantroGeo, cilantroMat, 28);
      paprikaInst.frustumCulled = false;
      cuminInst.frustumCulled = false;
      cilantroInst.frustumCulled = false;

      const dummy = new THREE.Object3D();
      const maxSpiceR = TAGINE_MAX_DROP_RADIUS - 0.004; // Strictly <= 65% of tagine inner radius
      for (let i = 0; i < count; i++) {
        const a1 = rand() * Math.PI * 2;
        const r1 = Math.sqrt(rand()) * maxSpiceR;
        dummy.position.set(Math.cos(a1) * r1, 0.0025, Math.sin(a1) * r1);
        dummy.rotation.set(0, rand() * Math.PI, 0);
        dummy.scale.setScalar(0.7 + rand() * 0.65);
        dummy.updateMatrix();
        paprikaInst.setMatrixAt(i, dummy.matrix);

        const a2 = rand() * Math.PI * 2;
        const r2 = Math.sqrt(rand()) * maxSpiceR;
        dummy.position.set(Math.cos(a2) * r2, 0.0025, Math.sin(a2) * r2);
        dummy.scale.setScalar(0.7 + rand() * 0.65);
        dummy.updateMatrix();
        cuminInst.setMatrixAt(i, dummy.matrix);
      }
      for (let i = 0; i < 28; i++) {
        const a = rand() * Math.PI * 2;
        const r = Math.sqrt(rand()) * (maxSpiceR - 0.004);
        dummy.position.set(Math.cos(a) * r, 0.0035, Math.sin(a) * r);
        dummy.rotation.set((rand() - 0.5) * 0.25, rand() * Math.PI * 2, (rand() - 0.5) * 0.25);
        dummy.scale.setScalar(0.75 + rand() * 0.6);
        dummy.updateMatrix();
        cilantroInst.setMatrixAt(i, dummy.matrix);
      }
      paprikaInst.instanceMatrix.needsUpdate = true;
      cuminInst.instanceMatrix.needsUpdate = true;
      cilantroInst.instanceMatrix.needsUpdate = true;
      root.add(paprikaInst, cuminInst, cilantroInst);
      update = (progress) => {
        const s = 0.2 + Math.min(1, progress) * 0.8;
        root.scale.set(s, 1, s);
      };
      break;
    }

    case 'skillet_pan': {
      const copper = createMoroccanSurfaceMaterial('hammered_copper', seed + 19);
      ownedTextures.push(...copper.textures);
      root.add(buildSkilletPanGroup(copper.material, seed));
      break;
    }

    case 'stock_pot': {
      const isCutaway = options.foodState === 'simmering' || (options.cutawayOpacity ?? 1) < 0.95;
      const { group, lidMesh } = buildStockPotGroup(
        isCutaway,
        options.cutawayOpacity ?? 0.35,
        seed
      );
      if (options.lidPose === 'open') {
        lidMesh.position.set(0.2, 0, -0.1);
      }
      root.add(group);
      break;
    }

    case 'whole_tomato': {
      root.add(buildTomatoPairGroup(seed, options.count ?? 2));
      break;
    }

    case 'spice_pinch_bowl':
    case 'ceramic_spice_bowl': {
      const spiceHex =
        options.tintHex ?? resolveSpiceTintHex(options.ingredientLabel ?? 'cumin');
      const bowl = buildCeramicSpiceBowl(spiceHex, seed, ownedTextures);
      root.add(bowl);
      update = (progress) => {
        const popScale = progress < 0.06 ? 0.84 : progress < 0.12 ? 1.04 : 1.0;
        bowl.scale.setScalar(popScale);
      };
      break;
    }

    case 'diced_tomato': {
      const count = options.count ?? 12;
      const rand = mulberry32(seed + 131);
      const inVessel = options.foodState === 'simmering';
      const cubeMat = new THREE.MeshPhysicalMaterial({
        color: 0xcf3020,
        roughness: 0.22,
        metalness: 0.0,
        clearcoat: 0.68,
        clearcoatRoughness: 0.16,
      });
      const cubes: THREE.Mesh[] = [];
      for (let i = 0; i < count; i++) {
        const sz = 0.014 + rand() * 0.003;
        const geo = buildDicedCubeGeo(sz);
        const m = new THREE.Mesh(geo, cubeMat);
        if (inVessel) {
          const ang = (i / count) * Math.PI * 2 + rand() * 0.35;
          const rad = Math.sqrt((i + 0.5) / count) * 0.056;
          const [cx, cz] = clampXZToTagineDropRadius(Math.cos(ang) * rad, Math.sin(ang) * rad, sz);
          m.position.set(cx, 0, cz);
        } else {
          const col = i % 4;
          const row = Math.floor(i / 4);
          m.position.set((col - 1.5) * 0.024 + (rand() - 0.5) * 0.005, 0, (row - 1) * 0.024 + (rand() - 0.5) * 0.005);
        }
        m.rotation.y = rand() * Math.PI * 2;
        m.castShadow = true;
        m.receiveShadow = true;
        root.add(m);
        cubes.push(m);
      }
      update = (progress) => {
        const vis = Math.max(1, Math.round(progress * cubes.length));
        for (let i = 0; i < cubes.length; i++) cubes[i].visible = i < vis;
      };
      break;
    }

    case 'whole_garlic': {
      root.add(buildWholeGarlicMesh(seed));
      break;
    }

    case 'diced_garlic': {
      const count = options.count ?? 14;
      const rand = mulberry32(seed + 157);
      const inVessel = options.foodState === 'simmering';
      const chipMat = new THREE.MeshPhysicalMaterial({
        color: 0xf6efdb,
        roughness: 0.34,
        metalness: 0.0,
        clearcoat: 0.35,
        clearcoatRoughness: 0.28,
      });
      const chips: THREE.Mesh[] = [];
      for (let i = 0; i < count; i++) {
        const geo = buildDicedCubeGeo(0.0085 + rand() * 0.0025);
        geo.scale(1.15, 0.55, 0.9);
        const m = new THREE.Mesh(geo, chipMat);
        if (inVessel) {
          const ang = (i / count) * Math.PI * 2 + rand() * 0.4;
          const rad = Math.sqrt((i + 0.5) / count) * 0.050;
          const [cx, cz] = clampXZToTagineDropRadius(Math.cos(ang) * rad, Math.sin(ang) * rad, 0.008);
          m.position.set(cx, 0, cz);
        } else {
          const col = i % 5;
          const row = Math.floor(i / 5);
          m.position.set((col - 2) * 0.016 + (rand() - 0.5) * 0.004, 0, (row - 1) * 0.016 + (rand() - 0.5) * 0.004);
        }
        m.rotation.y = rand() * Math.PI * 2;
        m.castShadow = true;
        m.receiveShadow = true;
        root.add(m);
        chips.push(m);
      }
      update = (progress) => {
        const vis = Math.max(1, Math.round(progress * chips.length));
        for (let i = 0; i < chips.length; i++) chips[i].visible = i < vis;
      };
      break;
    }

    case 'pasta_nest': {
      const nest = buildPastaNestGroup(options.foodState === 'simmering', seed);
      root.add(nest);
      update = (progress) => {
        const sc = 0.72 + Math.min(1, progress) * 0.28;
        nest.scale.setScalar(sc);
      };
      break;
    }

    case 'organic_food_fallback': {
      const tint =
        options.tintHex ??
        resolveIngredientTintHex(options.ingredientLabel ?? 'spiced clay ingredient');
      const state = options.foodState ?? 'diced';
      const { group, pieces } = buildOrganicFallbackFood(
        tint,
        state,
        seed,
        ownedTextures,
        options.materialParams
      );
      root.add(group);
      update = (progress) => {
        if (state === 'whole') {
          const pop = 0.75 + Math.min(1, progress * 1.4) * 0.25;
          group.scale.setScalar(pop);
        } else {
          const vis = Math.max(1, Math.round(progress * pieces.length));
          for (let i = 0; i < pieces.length; i++) pieces[i].visible = i < vis;
        }
      };
      break;
    }

    case 'parametric_moroccan_prop': {
      const archKey = (options.catalogArchetype ??
        options.ingredientLabel?.toLowerCase().replace(/\s+/g, '_') ??
        'eggplant') as ParametricPropArchetype;
      const catEntry = MOROCCAN_CATALOG_50_BY_KEYWORD.get(archKey);
      const primaryColor =
        options.tintHex ??
        catEntry?.primaryColor ??
        resolveIngredientTintHex(options.ingredientLabel ?? archKey);
      const secondaryColor = options.secondaryTintHex ?? catEntry?.secondaryColor;
      const state = options.foodState ?? catEntry?.defaultFoodState ?? 'whole';
      const built = buildParametricMoroccanProp({
        archetype: catEntry?.archetype ?? archKey,
        foodState: state,
        primaryColor,
        secondaryColor,
        roughness: options.materialParams?.roughness ?? catEntry?.roughness ?? 0.45,
        clearcoat: options.materialParams?.clearcoat ?? catEntry?.clearcoat ?? 0.25,
        bumpScale: options.materialParams?.bumpScale ?? catEntry?.bumpScale ?? 0.0024,
        seed: options.materialParams?.bumpSeed ?? catEntry?.bumpSeed ?? seed,
        ownedTextures,
      });
      root.add(built.group);
      if (built.update) {
        update = built.update;
      }
      break;
    }
  }

  return {
    kind,
    root,
    update,
    dispose: makeDisposer(root, ownedTextures),
  };
}
