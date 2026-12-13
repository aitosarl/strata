import * as THREE from 'three';
import type { EnvironmentArchetype } from '../../types/story3d';
import {
  disposeObjectTree,
  tagStyleOwnership,
  type BuiltStyleEnvironment,
  type BuiltStyleMaterials,
} from '../stylePack';
import { buildMoroccanKitchenMaterials } from './materials';
import {
  buildMoroccanFoodProps,
  type BuiltMoroccanFoodProps,
} from './foodProps';
import {
  buildCooktopBurnerRig,
  type BuiltCooktopBurnerRig,
} from './cooktopBurner';
import { mulberry32 } from '../../ink_engine/prng';

export type TagineLidPose = 'open' | 'offset' | 'closed';

export interface MoroccanKitchenEnvironmentOptions {
  lidPose?: TagineLidPose;
  includeFoodProps?: boolean;
}

export interface MoroccanKitchenSetMetrics {
  boardMinY: number;
  boardMaxY: number;
  burnerMinY: number;
  burnerDiffuserTopY: number;
  baseDishMinY: number;
  baseDishMaxY: number;
  lidMinY: number;
  lidMaxY: number;
  copperPotMinY: number;
  ceramicPotMinY: number;
  tagineCenter: [number, number, number];
  foodMetrics?: BuiltMoroccanFoodProps['metrics'];
}

/**
 * Remaps `LatheGeometry` V coordinates linearly by physical vertex height `y`
 * so horizontal wheel-throwing rings have uniform vertical spacing and the
 * diagonal notched decorative band lands cleanly around the belly.
 */
function remapLatheVerticalUVs(geo: THREE.LatheGeometry, minY: number, maxY: number): void {
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  const span = Math.max(0.001, maxY - minY);
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const v = THREE.MathUtils.clamp((y - minY) / span, 0, 1);
    uv.setY(i, v);
  }
  uv.needsUpdate = true;
}

/**
 * Applies clean box-mapped planar UVs to a flat beveled cutting board so the
 * 512x512 cedar butcher-block planks run lengthwise with crisp beveled seams.
 */
function applyCedarBoardBoxUVs(geo: THREE.BufferGeometry): void {
  geo.computeBoundingBox();
  const box = geo.boundingBox;
  if (!box) return;
  const sizeX = Math.max(0.001, box.max.x - box.min.x);
  const sizeY = Math.max(0.001, box.max.y - box.min.y);
  const sizeZ = Math.max(0.001, box.max.z - box.min.z);

  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  const uv = geo.attributes.uv;

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ny = Math.abs(norm.getY(i));
    const nx = Math.abs(norm.getX(i));

    if (ny >= 0.45) {
      // Top, bottom, and chamfered bevel shoulders: planks run lengthwise along X, seams across Z
      const u = (x - box.min.x) / sizeX;
      const v = (z - box.min.z) / sizeZ;
      uv.setXY(i, u, v);
    } else if (nx >= 0.5) {
      // Left/right end-grain sides
      const u = (z - box.min.z) / sizeZ;
      const v = (y - box.min.y) / sizeY * 0.25;
      uv.setXY(i, u, v);
    } else {
      // Front/back long-grain edges
      const u = (x - box.min.x) / sizeX;
      const v = (y - box.min.y) / sizeY * 0.25;
      uv.setXY(i, u, v);
    }
  }
  uv.needsUpdate = true;
}

/**
 * Builds the beveled cedar butcher-block cutting board (`ExtrudeGeometry`)
 * seated with its bottom at exact `y = 0.000`.
 */
export function buildCedarCuttingBoard(material: THREE.Material): {
  mesh: THREE.Mesh;
  topY: number;
} {
  const width = 0.42;
  const depth = 0.28;
  const cornerR = 0.022;
  const hw = width * 0.5;
  const hd = depth * 0.5;

  const shape = new THREE.Shape();
  shape.moveTo(-hw + cornerR, -hd);
  shape.lineTo(hw - cornerR, -hd);
  shape.quadraticCurveTo(hw, -hd, hw, -hd + cornerR);
  shape.lineTo(hw, hd - cornerR);
  shape.quadraticCurveTo(hw, hd, hw - cornerR, hd);
  shape.lineTo(-hw + cornerR, hd);
  shape.quadraticCurveTo(-hw, hd, -hw, hd - cornerR);
  shape.lineTo(-hw, -hd + cornerR);
  shape.quadraticCurveTo(-hw, -hd, -hw + cornerR, -hd);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.018,
    bevelEnabled: true,
    bevelThickness: 0.006,
    bevelSize: 0.006,
    bevelSegments: 4,
    curveSegments: 16,
  });

  // Lay board flat in XZ with thickness along +Y
  geo.rotateX(-Math.PI / 2);
  geo.computeBoundingBox();
  const minY = geo.boundingBox ? geo.boundingBox.min.y : 0;
  geo.translate(0, -minY, 0);
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  applyCedarBoardBoxUVs(geo);

  const topY = geo.boundingBox ? geo.boundingBox.max.y : 0.03;

  const mesh = new THREE.Mesh(geo, material);
  mesh.name = 'moroccan_cedar_cutting_board';
  mesh.castShadow = true;
  mesh.receiveShadow = true;

  return { mesh, topY };
}

/**
 * Builds the separate `LatheGeometry` Moroccan Tagine Base Dish.
 * Local `y = 0` sits flush on its pottery foot ring; includes thick rolled rim
 * and recessed inner seating ledge for the conical lid.
 */
export function buildTagineBaseDish(material: THREE.Material): THREE.Mesh {
  // Watertight closed profile: foot bottom -> outer flared belly -> rolled lip -> inner seating ledge -> concave basin
  const profile: THREE.Vector2[] = [
    new THREE.Vector2(0.001, 0.002),
    new THREE.Vector2(0.088, 0.002),
    new THREE.Vector2(0.094, 0.000), // Foot ring touches y = 0.000
    new THREE.Vector2(0.105, 0.000),
    new THREE.Vector2(0.114, 0.007),
    new THREE.Vector2(0.128, 0.020),
    new THREE.Vector2(0.139, 0.035),
    new THREE.Vector2(0.146, 0.050),
    new THREE.Vector2(0.150, 0.060), // Outer rim swell
    new THREE.Vector2(0.148, 0.066), // Rolled clay lip top-outer
    new THREE.Vector2(0.141, 0.068), // Rolled clay lip crest (catches warm rim light!)
    new THREE.Vector2(0.134, 0.064),
    new THREE.Vector2(0.130, 0.055),
    new THREE.Vector2(0.128, 0.048), // Lid seating gutter shelf
    new THREE.Vector2(0.120, 0.045),
    new THREE.Vector2(0.113, 0.034),
    new THREE.Vector2(0.095, 0.021),
    new THREE.Vector2(0.062, 0.015),
    new THREE.Vector2(0.024, 0.013),
    new THREE.Vector2(0.001, 0.013),
  ];

  const geo = new THREE.LatheGeometry(profile, 72);
  geo.computeBoundingBox();
  const minY = geo.boundingBox ? geo.boundingBox.min.y : 0;
  const maxY = geo.boundingBox ? geo.boundingBox.max.y : 0.068;
  geo.translate(0, -minY, 0);
  geo.computeVertexNormals();
  // Map exterior height to v in [0.05, 0.45] so horizontal throwing rings + lower rim texture read crisply
  remapLatheVerticalUVs(geo, 0, maxY - minY);

  const mesh = new THREE.Mesh(geo, material);
  mesh.name = 'moroccan_tagine_base_dish';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Builds the separate `LatheGeometry` Moroccan Tagine Conical Lid.
 * Authentic curved conical dome with rolled lower seating lip, subtle mid-belly
 * curve (displaying the carved diagonal notched band), and cupped steam-catcher finial knob.
 */
export function buildTagineConicalLid(material: THREE.Material): THREE.Mesh {
  const profile: THREE.Vector2[] = [
    // Inner ceiling apex -> inner cone wall -> thick rolled bottom lip -> outer cone -> cupped finial knob
    new THREE.Vector2(0.001, 0.194),
    new THREE.Vector2(0.014, 0.191),
    new THREE.Vector2(0.024, 0.175),
    new THREE.Vector2(0.048, 0.134),
    new THREE.Vector2(0.078, 0.084),
    new THREE.Vector2(0.104, 0.036),
    new THREE.Vector2(0.114, 0.010),
    new THREE.Vector2(0.117, 0.001), // Inner bottom edge
    new THREE.Vector2(0.123, 0.000), // Bottom contact lip (y = 0)
    new THREE.Vector2(0.128, 0.003), // Rolled lower terracotta lip (catches rim light)
    new THREE.Vector2(0.131, 0.010),
    new THREE.Vector2(0.129, 0.020),
    new THREE.Vector2(0.122, 0.038),
    new THREE.Vector2(0.111, 0.062),
    new THREE.Vector2(0.097, 0.088),
    new THREE.Vector2(0.081, 0.114),
    new THREE.Vector2(0.064, 0.140),
    new THREE.Vector2(0.048, 0.164),
    new THREE.Vector2(0.033, 0.184),
    new THREE.Vector2(0.023, 0.198), // Sculpted neck below knob
    new THREE.Vector2(0.025, 0.206),
    new THREE.Vector2(0.035, 0.216), // Flared steam-catcher knob cup
    new THREE.Vector2(0.039, 0.223),
    new THREE.Vector2(0.037, 0.228), // Top rolled knob rim
    new THREE.Vector2(0.031, 0.227),
    new THREE.Vector2(0.023, 0.218),
    new THREE.Vector2(0.012, 0.214), // Concave steam cup floor
    new THREE.Vector2(0.001, 0.213),
  ];

  const geo = new THREE.LatheGeometry(profile, 72);
  geo.computeBoundingBox();
  const minY = geo.boundingBox ? geo.boundingBox.min.y : 0;
  const maxY = geo.boundingBox ? geo.boundingBox.max.y : 0.228;
  geo.translate(0, -minY, 0);
  geo.computeVertexNormals();
  // Map height linearly to [0, 1] so diagonal notched band (v in 0.28..0.42) wraps cleanly around the lower-mid cone
  remapLatheVerticalUVs(geo, 0, maxY - minY);

  const mesh = new THREE.Mesh(geo, material);
  mesh.name = 'moroccan_tagine_conical_lid';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Builds Midground Pot 1: Hammered Moroccan Copper Cooking Pot grounded cleanly at `y = 0`.
 */
export function buildMidgroundCopperPot(material: THREE.Material): THREE.Group {
  const group = new THREE.Group();
  group.name = 'moroccan_midground_copper_pot';

  const profile: THREE.Vector2[] = [
    new THREE.Vector2(0.001, 0.000),
    new THREE.Vector2(0.068, 0.000),
    new THREE.Vector2(0.088, 0.022),
    new THREE.Vector2(0.098, 0.062),
    new THREE.Vector2(0.096, 0.106),
    new THREE.Vector2(0.083, 0.142),
    new THREE.Vector2(0.078, 0.158),
    new THREE.Vector2(0.089, 0.168), // Rolled copper lip
    new THREE.Vector2(0.084, 0.174),
    new THREE.Vector2(0.073, 0.164),
    new THREE.Vector2(0.072, 0.145),
    new THREE.Vector2(0.084, 0.102),
    new THREE.Vector2(0.064, 0.015),
    new THREE.Vector2(0.001, 0.012),
  ];

  const bodyGeo = new THREE.LatheGeometry(profile, 48);
  bodyGeo.computeBoundingBox();
  if (bodyGeo.boundingBox) {
    bodyGeo.translate(0, -bodyGeo.boundingBox.min.y, 0);
  }
  bodyGeo.computeVertexNormals();
  remapLatheVerticalUVs(bodyGeo, 0, 0.174);

  const bodyMesh = new THREE.Mesh(bodyGeo, material);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  group.add(bodyMesh);

  // Two arched forged-copper side handles
  for (const side of [-1, 1]) {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.086, 0.132, 0),
      new THREE.Vector3(side * 0.118, 0.144, 0),
      new THREE.Vector3(side * 0.120, 0.112, 0),
      new THREE.Vector3(side * 0.094, 0.098, 0),
    ]);
    const handleGeo = new THREE.TubeGeometry(curve, 16, 0.0055, 8, false);
    const handleMesh = new THREE.Mesh(handleGeo, material);
    handleMesh.castShadow = true;
    handleMesh.receiveShadow = true;
    group.add(handleMesh);
  }

  return group;
}

/**
 * Builds Midground Pot 2: Glazed Fez Ceramic Amphora/Pitcher grounded cleanly at `y = 0`.
 */
export function buildMidgroundCeramicPot(material: THREE.Material): THREE.Group {
  const group = new THREE.Group();
  group.name = 'moroccan_midground_ceramic_pot';

  const profile: THREE.Vector2[] = [
    new THREE.Vector2(0.001, 0.000),
    new THREE.Vector2(0.056, 0.000),
    new THREE.Vector2(0.072, 0.032),
    new THREE.Vector2(0.090, 0.086),
    new THREE.Vector2(0.088, 0.138),
    new THREE.Vector2(0.068, 0.180),
    new THREE.Vector2(0.046, 0.208),
    new THREE.Vector2(0.044, 0.232),
    new THREE.Vector2(0.056, 0.248), // Flared pitcher mouth
    new THREE.Vector2(0.052, 0.255),
    new THREE.Vector2(0.042, 0.246),
    new THREE.Vector2(0.038, 0.220),
    new THREE.Vector2(0.054, 0.175),
    new THREE.Vector2(0.044, 0.016),
    new THREE.Vector2(0.001, 0.014),
  ];

  const bodyGeo = new THREE.LatheGeometry(profile, 48);
  bodyGeo.computeBoundingBox();
  if (bodyGeo.boundingBox) {
    bodyGeo.translate(0, -bodyGeo.boundingBox.min.y, 0);
  }
  bodyGeo.computeVertexNormals();
  remapLatheVerticalUVs(bodyGeo, 0, 0.255);

  const bodyMesh = new THREE.Mesh(bodyGeo, material);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  group.add(bodyMesh);

  // Curved glazed strap handle on the right side
  const handleCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.045, 0.232, 0),
    new THREE.Vector3(0.088, 0.226, 0),
    new THREE.Vector3(0.102, 0.184, 0),
    new THREE.Vector3(0.085, 0.138, 0),
  ]);
  const handleGeo = new THREE.TubeGeometry(handleCurve, 18, 0.0075, 10, false);
  const handleMesh = new THREE.Mesh(handleGeo, material);
  handleMesh.castShadow = true;
  handleMesh.receiveShadow = true;
  group.add(handleMesh);

  return group;
}

/**
 * Builds 3 sculpted stop-motion clay steam puffs (hand-pinched matte cream clay blobs)
 * that pop upward in stepped 12 fps frames when the tagine lid lifts off.
 */
function buildClaySteamPuffs(
  bumpMap: THREE.Texture | null,
  seed: number
): {
  puffs: THREE.Group[];
  material: THREE.MeshStandardMaterial;
  geometries: THREE.BufferGeometry[];
} {
  const rand = mulberry32(seed);
  const material = new THREE.MeshStandardMaterial({
    color: 0xf1eadc,
    bumpMap,
    bumpScale: 0.0035,
    roughness: 0.88,
    metalness: 0.0,
  });
  material.name = 'moroccan_clay_steam_mat';

  const geometries: THREE.BufferGeometry[] = [];
  const puffs: THREE.Group[] = [];

  const puffSpecs: Array<{ baseR: number; lobes: number }> = [
    { baseR: 0.024, lobes: 4 },
    { baseR: 0.029, lobes: 5 },
    { baseR: 0.022, lobes: 4 },
  ];

  for (let p = 0; p < puffSpecs.length; p++) {
    const spec = puffSpecs[p];
    const puffGroup = new THREE.Group();
    puffGroup.name = `moroccan_clay_steam_puff_${p + 1}`;
    puffGroup.visible = false;

    for (let l = 0; l < spec.lobes; l++) {
      const r = spec.baseR * (l === 0 ? 1.0 : 0.64 + rand() * 0.28);
      const geo = new THREE.SphereGeometry(r, 20, 14);
      // Subtle hand-pinched clay organic lumpiness (seamless 3D trig displacement)
      const pos = geo.attributes.position;
      const p1 = rand() * Math.PI * 2;
      const p2 = rand() * Math.PI * 2;
      for (let i = 0; i < pos.count; i++) {
        const vx = pos.getX(i);
        const vy = pos.getY(i);
        const vz = pos.getZ(i);
        const len = Math.max(0.0001, Math.hypot(vx, vy, vz));
        const dx = vx / len;
        const dy = vy / len;
        const dz = vz / len;
        const pinch =
          1.0 +
          Math.sin(dx * 3.8 + p1) * Math.cos(dy * 3.4 + p2) * 0.11 +
          Math.sin(dz * 4.5 - p1) * 0.06;
        pos.setXYZ(i, vx * pinch, vy * pinch * 0.9, vz * pinch);
      }
      geo.computeVertexNormals();
      geometries.push(geo);

      const lobeMesh = new THREE.Mesh(geo, material);
      if (l > 0) {
        const ang = ((l - 1) / (spec.lobes - 1)) * Math.PI * 2 + p * 0.8;
        const offR = spec.baseR * (0.58 + rand() * 0.22);
        lobeMesh.position.set(
          Math.cos(ang) * offR,
          (rand() - 0.35) * spec.baseR * 0.55,
          Math.sin(ang) * offR
        );
      }
      lobeMesh.castShadow = true;
      lobeMesh.receiveShadow = true;
      puffGroup.add(lobeMesh);
    }

    puffs.push(puffGroup);
  }

  return { puffs, material, geometries };
}

/**
 * Style-Native 3-Plane Moroccan Kitchen Studio Set (`moroccan-kitchen-stopmo`).
 *
 * Plane 1 — Foreground (y = 0, z = 0):
 *   Beveled cedar cutting board + LatheGeometry Moroccan tagine (separate base dish & conical lid).
 * Plane 2 — Midground (z = -0.7m, y = 0):
 *   Back counter zone holding 2 ceramic/copper pots (softly blurred by shallow DoF).
 * Plane 3 — Background (z = -1.4m):
 *   Blue-and-ochre Moroccan zellige geometric tile wall.
 */
export function buildMoroccanKitchenEnvironment(
  setId: EnvironmentArchetype,
  seed: number,
  sharedMaterials?: BuiltStyleMaterials,
  options?: MoroccanKitchenEnvironmentOptions
): BuiltStyleEnvironment & {
  readonly metrics: MoroccanKitchenSetMetrics;
  readonly foodProps: BuiltMoroccanFoodProps | null;
  readonly cedarBoard: THREE.Mesh;
  readonly cooktopRig: BuiltCooktopBurnerRig;
  readonly baseDish: THREE.Mesh;
  readonly conicalLid: THREE.Mesh;
  readonly lidMaterial: THREE.MeshStandardMaterial;
  readonly claySteamPuffs: readonly THREE.Group[];
  readonly boardTopY: number;
  readonly burnerTopY: number;
} {
  const ownsMaterials = !sharedMaterials;
  const mats = sharedMaterials ?? buildMoroccanKitchenMaterials(undefined, seed);
  const lidPose: TagineLidPose = options?.lidPose ?? 'offset';
  const includeFoodProps = options?.includeFoodProps ?? true;

  const root = new THREE.Group();
  root.name = `moroccan_kitchen_stopmo_env_${setId}`;

  const foregroundGroup = new THREE.Group();
  foregroundGroup.name = 'moroccan_kitchen_foreground_y0';
  const midgroundGroup = new THREE.Group();
  midgroundGroup.name = 'moroccan_kitchen_midground_z_neg07';
  const backgroundGroup = new THREE.Group();
  backgroundGroup.name = 'moroccan_kitchen_background_z_neg14';

  // ---- COUNTERTOP SURFACE (top face at exact y = 0.000) ----
  const counterGeo = new THREE.BoxGeometry(3.2, 0.08, 2.35);
  const groundMesh = new THREE.Mesh(counterGeo, mats.slots.counterStone);
  groundMesh.name = 'moroccan_kitchen_countertop';
  // Center at y = -0.04 so top face sits cleanly at exact y = 0.000
  groundMesh.position.set(0, -0.04, -0.24);
  groundMesh.receiveShadow = true;
  groundMesh.castShadow = false;
  root.add(groundMesh);

  // Subtle inlaid dark cedar trim divider separating foreground prep counter from back counter (z = -0.48m)
  const dividerGeo = new THREE.BoxGeometry(3.1, 0.004, 0.022);
  const dividerMesh = new THREE.Mesh(dividerGeo, mats.slots.darkCedarTrim);
  dividerMesh.name = 'moroccan_counter_divider_strip';
  dividerMesh.position.set(0, -0.001, -0.48);
  dividerMesh.receiveShadow = true;
  root.add(dividerMesh);

  // ---- PLANE 1: FOREGROUND (y = 0, z = 0) ----
  // Station A — Prep Station: Beveled cedar butcher-block cutting board (shown ONLY during Prep beats)
  const { mesh: cedarBoard, topY: boardTopY } = buildCedarCuttingBoard(mats.slots.cedarBoard);
  cedarBoard.position.set(0, 0, 0);
  cedarBoard.rotation.y = 0.045; // Subtle artisan tabletop framing angle
  cedarBoard.visible = false; // Hidden on Cook/Hero station so tagine NEVER rests on wood over heat
  foregroundGroup.add(cedarBoard);

  // Station B — Cook Station: Cast-iron burner grate + perforated metal heat diffuser + flame ring (y = 0)
  const cooktopRig = buildCooktopBurnerRig(seed + 417);
  cooktopRig.root.position.set(0, 0, 0);
  cooktopRig.root.visible = true;
  const burnerTopY = cooktopRig.diffuserTopY;
  foregroundGroup.add(cooktopRig.root);

  // Tagine assembly seated flush on the perforated metal heat diffuser (NEVER on the cutting board)
  const tagineGroup = new THREE.Group();
  tagineGroup.name = 'moroccan_hero_tagine';
  tagineGroup.position.set(0, 0, 0);

  const baseDish = buildTagineBaseDish(mats.slots.terracottaClay);
  baseDish.position.set(0, burnerTopY, 0);
  baseDish.rotation.y = Math.PI * 0.85;
  tagineGroup.add(baseDish);

  // Clone terracotta material exclusively for the conical lid so cutaway opacity (0.35)
  // never affects the solid terracotta base dish.
  const baseTerracottaMat = mats.slots.terracottaClay as THREE.MeshStandardMaterial;
  const lidMaterial = baseTerracottaMat.clone();
  lidMaterial.name = 'moroccan_tagine_lid_material';

  const conicalLid = buildTagineConicalLid(lidMaterial);
  conicalLid.renderOrder = 20;
  if (lidPose === 'closed') {
    conicalLid.position.set(0, burnerTopY + 0.045, 0);
    conicalLid.rotation.set(0, Math.PI * 0.85, 0);
    conicalLid.visible = true;
  } else if (lidPose === 'open') {
    // Open tagine inspection state: lid removed cleanly so the interior food props & olive oil stream are fully visible
    conicalLid.position.set(0, burnerTopY + 0.045, 0);
    conicalLid.rotation.set(0, Math.PI * 0.85, 0);
    conicalLid.visible = false;
  } else {
    // Slightly offset stop-motion hero pose: resting securely on the dish rim so the
    // warm rim light catches both the base dish lip and the conical lid rim cleanly.
    conicalLid.position.set(0.011, burnerTopY + 0.050, -0.004);
    conicalLid.rotation.set(0.016, Math.PI * 0.85, -0.052);
    conicalLid.visible = true;
  }
  tagineGroup.add(conicalLid);
  foregroundGroup.add(tagineGroup);

  // 3 stepped stop-motion clay steam puffs (initially hidden until lid pop-off beat)
  const claySteam = buildClaySteamPuffs(baseTerracottaMat.bumpMap ?? null, seed + 919);
  for (const puff of claySteam.puffs) {
    foregroundGroup.add(puff);
  }

  // Procedural Moroccan food props (grounded on cedar board during Prep & inside tagine on burner during Cook)
  const foodProps = includeFoodProps
    ? buildMoroccanFoodProps(boardTopY, seed + 777, lidPose === 'open')
    : null;
  if (foodProps) {
    foregroundGroup.add(foodProps.root);
  }

  // ---- PLANE 2: MIDGROUND (z = -0.7m, y = 0) ----
  const copperPot = buildMidgroundCopperPot(mats.slots.copperPot);
  copperPot.position.set(-0.24, 0, -0.70);
  copperPot.rotation.y = Math.PI + 0.22; // Hide lathe seam away from camera
  midgroundGroup.add(copperPot);

  const ceramicPot = buildMidgroundCeramicPot(mats.slots.ceramicPot);
  ceramicPot.position.set(0.22, 0, -0.70);
  ceramicPot.rotation.y = Math.PI - 0.32; // Hide lathe seam away from camera while showcasing handle silhouette
  midgroundGroup.add(ceramicPot);

  // ---- PLANE 3: BACKGROUND (z = -1.4m) ----
  const wallGeo = new THREE.PlaneGeometry(3.0, 2.2);
  const zelligeWall = new THREE.Mesh(wallGeo, mats.slots.zelligeWall);
  zelligeWall.name = 'moroccan_zellige_tile_wall';
  zelligeWall.position.set(0, 1.1, -1.40); // Bottom edge at exact y = 0.000
  zelligeWall.receiveShadow = true;
  backgroundGroup.add(zelligeWall);

  // Dark cedar backsplash molding grounded cleanly at y = 0 along the zellige wall base
  const moldingGeo = new THREE.BoxGeometry(3.0, 0.032, 0.028);
  const wallMolding = new THREE.Mesh(moldingGeo, mats.slots.darkCedarTrim);
  wallMolding.name = 'moroccan_wall_base_molding';
  wallMolding.position.set(0, 0.016, -1.386);
  wallMolding.castShadow = true;
  wallMolding.receiveShadow = true;
  backgroundGroup.add(wallMolding);

  // Studio enclosure backdrop behind/around the set so no void leaks at extreme angles
  const skyBackdrop = new THREE.Mesh(
    new THREE.SphereGeometry(8.5, 24, 16),
    new THREE.MeshBasicMaterial({
      color: 0x241d18,
      side: THREE.BackSide,
      depthWrite: false,
    })
  );
  skyBackdrop.name = 'moroccan_studio_enclosure';

  root.add(foregroundGroup, midgroundGroup, backgroundGroup, skyBackdrop);
  root.userData.cooktopRig = cooktopRig;
  root.userData.cedarBoard = cedarBoard;
  root.userData.claySteamPuffs = claySteam.puffs;
  root.userData.lidMaterial = lidMaterial;
  root.userData.conicalLid = conicalLid;
  root.userData.baseDish = baseDish;
  root.userData.burnerTopY = burnerTopY;
  tagStyleOwnership(root, 'moroccan-kitchen-stopmo', 'environment');

  // Measure exact world-space bounding boxes for grounding QA verification
  root.updateMatrixWorld(true);
  const boardBox = new THREE.Box3().setFromObject(cedarBoard);
  const burnerBox = new THREE.Box3().setFromObject(cooktopRig.grateGroup);
  const baseBox = new THREE.Box3().setFromObject(baseDish);
  const lidBox = new THREE.Box3().setFromObject(conicalLid);
  const copperBox = new THREE.Box3().setFromObject(copperPot);
  const ceramicBox = new THREE.Box3().setFromObject(ceramicPot);

  const metrics: MoroccanKitchenSetMetrics = {
    boardMinY: Number(boardBox.min.y.toFixed(5)),
    boardMaxY: Number(boardBox.max.y.toFixed(5)),
    burnerMinY: Number(burnerBox.min.y.toFixed(5)),
    burnerDiffuserTopY: Number(burnerTopY.toFixed(5)),
    baseDishMinY: Number(baseBox.min.y.toFixed(5)),
    baseDishMaxY: Number(baseBox.max.y.toFixed(5)),
    lidMinY: Number(lidBox.min.y.toFixed(5)),
    lidMaxY: Number(lidBox.max.y.toFixed(5)),
    copperPotMinY: Number(copperBox.min.y.toFixed(5)),
    ceramicPotMinY: Number(ceramicBox.min.y.toFixed(5)),
    // Keep camera framing center untouched across open/offset/closed lid states
    tagineCenter: [0, 0.1727, 0],
    foodMetrics: foodProps?.metrics,
  };

  return {
    styleId: 'moroccan-kitchen-stopmo',
    setId,
    root,
    groundMesh,
    foregroundGroup,
    midgroundGroup,
    backgroundGroup,
    skyBackdrop,
    metrics,
    foodProps,
    cedarBoard,
    cooktopRig,
    baseDish,
    conicalLid,
    lidMaterial,
    claySteamPuffs: claySteam.puffs,
    boardTopY,
    burnerTopY,
    update(_setPieceProgress: number, _timeSec: number) {
      // Deterministic timeline evaluation is driven explicitly via evaluateMoroccanTimeline.
    },
    dispose() {
      foodProps?.dispose();
      cooktopRig.dispose();
      for (const g of claySteam.geometries) g.dispose();
      claySteam.material.dispose();
      lidMaterial.dispose();
      disposeObjectTree(root, ownsMaterials);
      if (ownsMaterials) {
        mats.dispose();
      }
    },
  };
}
