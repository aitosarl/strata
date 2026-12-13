import * as THREE from 'three';
import type {
  ActorPlacement,
  CharacterArchetype3D,
  CharacterPaletteRole,
  CharacterSpec,
  HeadTreatment,
} from '../types/story3d';
import { fnv1a32, lerp } from '../ink_engine/prng';
import type { CharacterRig3D } from './characterBuilder';
import {
  createCharacterEdgeMaterial,
  createCharacterOutlineMaterial,
  createCharacterShadowMaterial,
  styleMaterial,
  type StyleMaterialParams,
} from './characterStyleMaterials';
import {
  resolveCharacterStyle,
  type CharacterStyle,
} from './characterStyleProfiles';

export interface BuildCharacterOptions extends StyleMaterialParams {
  projection?: 'ortho' | 'perspective';
}

export interface BuiltStyledCharacter {
  root: THREE.Group;
  rig: CharacterRig3D;
  spec: CharacterSpec;
  style: CharacterStyle;
  meshCount: number;
  materialCount: number;
  geometryHash: string;
}

const ARCHETYPE_OUTFITS: Record<CharacterArchetype3D, string[]> = {
  investigator: ['trench_coat', 'storm_lapels', 'waist_belt', 'trousers', 'boots'],
  courier: ['utility_jacket', 'satchel_strap', 'scarf', 'trousers', 'boots'],
  scholar: ['layered_robe', 'shoulder_mantle', 'waist_sash', 'trousers', 'boots'],
  presenter: ['tailored_blazer', 'shirt_inset', 'tie', 'trousers', 'boots'],
};

const ARCHETYPE_HEADWEAR: Record<CharacterArchetype3D, CharacterSpec['headwear']> = {
  investigator: 'fedora',
  courier: 'newsboy_cap',
  scholar: 'hood',
  presenter: 'hair_quiff',
};

/** Derives a canonical style-independent CharacterSpec from any ActorPlacement. */
export function actorPlacementToCharacterSpec(
  placement: ActorPlacement,
  seed = 202612
): CharacterSpec {
  if (placement.characterSpec) {
    return placement.characterSpec;
  }
  const role = placement.archetype;
  const poseSet: CharacterSpec['poseSet'] =
    placement.motion === 'seated'
      ? 'seated'
      : placement.motion === 'sprint'
      ? 'running'
      : placement.motion === 'walk'
      ? 'walking'
      : 'standing';

  const heldProps: CharacterSpec['heldProps'] =
    placement.prop && placement.prop !== 'none' ? [placement.prop] : ['none'];

  const build: CharacterSpec['build'] =
    role === 'investigator'
      ? 'broad'
      : role === 'courier'
      ? 'lean'
      : role === 'presenter'
      ? 'average'
      : 'average';

  return {
    id: placement.id,
    role,
    outfitPieces: [...ARCHETYPE_OUTFITS[role]],
    headwear: ARCHETYPE_HEADWEAR[role],
    heldProps,
    build,
    poseSet,
    paletteRoles: {
      primary: role === 'courier' ? 'secondary' : 'primary',
      secondary: role === 'courier' ? 'primary' : 'secondary',
      accent: 'accent',
      skin: 'skin',
      hair: 'hair',
    },
    seed: (seed ^ fnv1a32(placement.id)) >>> 0,
  };
}

/**
 * Builds a complete styled character `THREE.Group` from a style-independent `CharacterSpec`
 * and `styleId`. All materials are created exclusively via `styleMaterial(role, styleId, params)`.
 * Every mesh is tagged with `userData.styleId`, `userData.paletteRole`, and `userData.characterSpecId`.
 */
export function buildCharacter(
  spec: CharacterSpec,
  styleId: string,
  seed: number,
  opts: BuildCharacterOptions = {}
): THREE.Group {
  const built = buildStyledCharacterInternal(spec, styleId, seed, opts);
  return built.root;
}

export function buildStyledCharacterInternal(
  spec: CharacterSpec,
  styleId: string,
  seed: number,
  opts: BuildCharacterOptions = {}
): BuiltStyledCharacter {
  const { style } = resolveCharacterStyle(styleId);
  const isOrtho = opts.projection === 'ortho' || style.id === 'rain_noir_iso';
  const segs = isOrtho ? style.lod.orthoRadialSegments : style.lod.perspectiveRadialSegments;
  const props = style.proportions;
  const isVoxel = style.geometryBuilder === 'voxel_blocky';
  const isPaper = style.geometryBuilder === 'paper_cutout';
  const isArmored = style.geometryBuilder === 'scifi_armored';
  const isNoirAngular = style.geometryBuilder === 'noir_angular';
  const isIso = style.geometryBuilder === 'rain_noir_iso';

  // Local per-actor material map (never shared with any other actor or style!)
  const roleMats = new Map<CharacterPaletteRole, THREE.Material>();
  const getMat = (role: CharacterPaletteRole): THREE.Material => {
    let m = roleMats.get(role);
    if (!m) {
      m = styleMaterial(role, style.id, { ...opts, seed });
      roleMats.set(role, m);
    }
    return m;
  };

  const outlineMat = style.outlineRule.enabled
    ? createCharacterOutlineMaterial(style.id, style.outlineRule.color ?? 0x0a0a0c)
    : null;
  const edgeMat = style.outlineRule.edgeContours
    ? createCharacterEdgeMaterial(
        style.id,
        style.outlineRule.color ?? 0x0a0a0c,
        style.outlineRule.edgeOpacity
      )
    : null;
  const shadowMat = createCharacterShadowMaterial(style.id);

  let meshCount = 0;
  const geoSigParts: string[] = [style.id, style.geometryBuilder, `h${props.headToBodyRatio}`];

  const makePart = (
    name: string,
    geometry: THREE.BufferGeometry,
    role: CharacterPaletteRole,
    partOpts: { outline?: boolean; castShadow?: boolean } = {}
  ): THREE.Mesh => {
    const mesh = new THREE.Mesh(geometry, getMat(role));
    mesh.name = name;
    mesh.castShadow = partOpts.castShadow ?? true;
    mesh.receiveShadow = true;
    mesh.userData.styleId = style.id;
    mesh.userData.characterStyleVersion = style.version;
    mesh.userData.characterSpecId = spec.id;
    mesh.userData.paletteRole = role;
    mesh.userData.geometryBuilder = style.geometryBuilder;
    meshCount++;
    const posCount = geometry.attributes.position?.count ?? 0;
    geoSigParts.push(`${name}:${geometry.type}:${posCount}`);

    if (outlineMat && partOpts.outline !== false) {
      const hull = new THREE.Mesh(geometry, outlineMat);
      hull.name = `${name}_outline`;
      const f = 1 + style.outlineRule.width;
      hull.scale.set(f, f, f);
      hull.castShadow = false;
      hull.receiveShadow = false;
      hull.userData.styleId = style.id;
      hull.userData.characterStyleVersion = style.version;
      hull.userData.characterSpecId = spec.id;
      hull.userData.paletteRole = 'outline';
      mesh.add(hull);
    }

    if (edgeMat && partOpts.outline !== false && style.outlineRule.edgeThresholdDeg > 0) {
      const edges = new THREE.LineSegments(
        new THREE.EdgesGeometry(geometry, style.outlineRule.edgeThresholdDeg),
        edgeMat
      );
      edges.name = `${name}_edges`;
      edges.userData.styleId = style.id;
      edges.userData.characterStyleVersion = style.version;
      edges.userData.characterSpecId = spec.id;
      edges.userData.paletteRole = 'edge';
      mesh.add(edges);
    }
    return mesh;
  };

  // Proportional height & head sizing derived cleanly from CharacterStyle.proportions
  const totalH = props.heightMeters;
  const headH = totalH / props.headToBodyRatio;
  const pelvisY = totalH * 0.472;
  const thighLen = pelvisY * 0.48;
  const shinLen = pelvisY * 0.4;
  const bootH = pelvisY - thighLen - shinLen; // strictly guarantees sole at world y = 0.00!
  const torsoH = totalH - pelvisY - headH * 1.15;
  const limbR = 0.088 * props.limbThickness;
  const buildMul = spec.build === 'broad' ? 1.08 : spec.build === 'lean' ? 0.92 : 1.0;
  const chestW = 0.48 * props.shoulderWidthScale * buildMul;
  const zScale = props.depthScaleZ;

  const coatRole = spec.paletteRoles.primary;
  const secondaryRole = spec.paletteRoles.secondary;
  const accentRole = spec.paletteRoles.accent;
  const skinRole = spec.paletteRoles.skin;
  const hairRole = spec.paletteRoles.hair;

  const makeLimbGeo = (rTop: number, rBot: number, len: number): THREE.BufferGeometry =>
    isVoxel
      ? new THREE.BoxGeometry(rTop * 2.1, len, rTop * 2.1 * zScale)
      : new THREE.CylinderGeometry(rTop, rBot, len, segs);

  const root = new THREE.Group();
  root.name = `actor_${spec.id}_${style.id}`;

  const pelvis = new THREE.Group();
  pelvis.position.set(0, pelvisY, 0);
  root.add(pelvis);

  const hipMesh = makePart(
    'pelvis',
    isVoxel
      ? new THREE.BoxGeometry(chestW * 0.78, 0.16, 0.28 * zScale)
      : new THREE.CylinderGeometry(chestW * 0.38, chestW * 0.35, 0.16, segs),
    'metal'
  );
  hipMesh.scale.set(1.06, 1, zScale);
  pelvis.add(hipMesh);

  // Legs grounded strictly so bottom of sole == world y = 0.00
  const makeLeg = (xOff: number): { hip: THREE.Group; knee: THREE.Group } => {
    const hip = new THREE.Group();
    hip.position.set(xOff, 0, 0);

    const thigh = makePart('thigh', makeLimbGeo(limbR * 1.12, limbR * 0.92, thighLen), 'metal');
    thigh.position.set(0, -thighLen * 0.5, 0);
    hip.add(thigh);

    const knee = new THREE.Group();
    knee.position.set(0, -thighLen, 0);
    hip.add(knee);

    const shin = makePart('shin', makeLimbGeo(limbR * 0.9, limbR * 0.74, shinLen), 'metal');
    shin.position.set(0, -shinLen * 0.5, 0);
    knee.add(shin);

    const boot = makePart(
      'boot',
      new THREE.BoxGeometry(limbR * 1.9, bootH, (isVoxel ? 0.24 : 0.28) * zScale),
      'boot'
    );
    boot.position.set(0, -shinLen - bootH * 0.5, 0.04 * zScale);
    knee.add(boot);

    return { hip, knee };
  };

  const legSpacing = chestW * 0.27;
  const leftLeg = makeLeg(-legSpacing);
  const rightLeg = makeLeg(legSpacing);
  pelvis.add(leftLeg.hip, rightLeg.hip);

  // Torso + Outfit Pieces (preserves CharacterSpec.outfitPieces across all styles!)
  const torso = new THREE.Group();
  torso.position.set(0, 0.04, 0);
  pelvis.add(torso);

  const chestGeo = isVoxel
    ? new THREE.BoxGeometry(chestW, torsoH, 0.3 * zScale)
    : isPaper
    ? new THREE.BoxGeometry(chestW * 1.08, torsoH, 0.14)
    : new THREE.CylinderGeometry(
        chestW * (isNoirAngular ? 0.58 : 0.52),
        chestW * (isNoirAngular ? 0.34 : 0.39),
        torsoH,
        segs
      );
  const chest = makePart('chest', chestGeo, coatRole);
  if (!isVoxel && !isPaper) chest.scale.set(1.04, 1, 0.64 * zScale);
  chest.position.set(0, torsoH * 0.5, 0);
  torso.add(chest);

  const shoulderYoke = makePart(
    'shoulder_yoke',
    new THREE.BoxGeometry(chestW + (isArmored ? 0.14 : 0.06), isArmored ? 0.17 : 0.12, 0.3 * zScale),
    isArmored ? 'metal' : coatRole
  );
  shoulderYoke.position.set(0, torsoH * 0.88, 0);
  torso.add(shoulderYoke);

  if (style.signatureExtras?.armoredPauldrons) {
    for (const side of [-1, 1]) {
      const pauldron = makePart(
        `pauldron_${side > 0 ? 'r' : 'l'}`,
        new THREE.BoxGeometry(0.18, 0.14, 0.26),
        'trim'
      );
      pauldron.position.set(side * (chestW * 0.55 + 0.05), torsoH * 0.9, 0);
      pauldron.rotation.z = side * -0.22;
      torso.add(pauldron);
    }
  }

  // Outfit-specific skirt / jacket / robe / lapels
  if (spec.outfitPieces.includes('trench_coat') || spec.outfitPieces.includes('layered_robe')) {
    const skirtH = torsoH * 0.72;
    const skirt = makePart(
      'coat_skirt',
      isVoxel || isPaper
        ? new THREE.BoxGeometry(chestW * 0.98, skirtH, (isPaper ? 0.15 : 0.32) * zScale)
        : new THREE.CylinderGeometry(chestW * 0.42, chestW * (isNoirAngular ? 0.68 : 0.58), skirtH, segs),
      coatRole
    );
    skirt.position.set(0, -skirtH * 0.35, 0);
    if (!isVoxel && !isPaper) skirt.scale.set(1.06, 1, 0.72 * zScale);
    torso.add(skirt);
  } else {
    const hem = makePart(
      'jacket_hem',
      isVoxel || isPaper
        ? new THREE.BoxGeometry(chestW * 0.88, 0.2, (isPaper ? 0.14 : 0.28) * zScale)
        : new THREE.CylinderGeometry(chestW * 0.4, chestW * 0.45, 0.2, segs),
      coatRole
    );
    hem.position.set(0, -0.06, 0);
    torso.add(hem);
  }

  if (spec.outfitPieces.includes('waist_belt') || spec.outfitPieces.includes('waist_sash')) {
    const belt = makePart(
      'waist_belt',
      new THREE.BoxGeometry(chestW * 0.84, 0.07, 0.25 * zScale),
      'boot',
      { outline: false }
    );
    belt.position.set(0, 0.06, 0);
    torso.add(belt);
  }

  if (spec.outfitPieces.includes('storm_lapels') && props.silhouetteComplexity >= 1) {
    for (const side of [-1, 1]) {
      const lapel = makePart('lapel', new THREE.BoxGeometry(0.11, 0.28, 0.04), secondaryRole, {
        outline: false,
      });
      lapel.position.set(side * 0.1, torsoH * 0.66, 0.14 * zScale);
      lapel.rotation.z = side * -0.18;
      torso.add(lapel);
    }
  }

  if (spec.outfitPieces.includes('scarf') || spec.outfitPieces.includes('tie')) {
    const accentBand = makePart(
      'collar_accent',
      new THREE.BoxGeometry(0.14, 0.28, 0.06),
      accentRole,
      { outline: false }
    );
    accentBand.position.set(0, torsoH * 0.62, 0.15 * zScale);
    torso.add(accentBand);
  }

  // Collar ring
  const collar = makePart(
    'collar',
    isVoxel
      ? new THREE.BoxGeometry(chestW * 0.56, 0.1, 0.24 * zScale)
      : new THREE.CylinderGeometry(chestW * 0.34, chestW * 0.4, 0.11, segs),
    'trim'
  );
  collar.position.set(0, torsoH + 0.03, 0);
  torso.add(collar);

  // Head + Style-Specific Face Treatment + Headwear
  const head = new THREE.Group();
  head.position.set(0, torsoH + 0.08, 0);
  torso.add(head);

  const headR = headH * 0.46;
  const craniumGeo = isVoxel
    ? new THREE.BoxGeometry(headH * 0.96, headH * 0.96, headH * 0.96)
    : isPaper
    ? new THREE.CylinderGeometry(headR * 1.05, headR * 0.98, headH * 0.94, segs)
    : new THREE.CylinderGeometry(headR * 0.94, headR * 0.82, headH * 0.95, segs);
  const cranium = makePart('head_cranium', craniumGeo, skinRole);
  if (isPaper) cranium.scale.set(1.05, 1.0, 0.58);
  cranium.position.set(0, headH * 0.52, 0);
  head.add(cranium);

  // Build 4 headTreatment groups so existing API/hot-swap calls remain 100% compatible
  const gStylized = new THREE.Group();
  const gNoir = new THREE.Group();
  const gMask = new THREE.Group();
  const gVisor = new THREE.Group();

  // Stylized / comic eyes (or minimal iso brow)
  if (style.faceTreatment === 'minimal_iso') {
    // Minimal face detail readable at 40-80px tall
    const browShadow = makePart(
      'iso_brow',
      new THREE.BoxGeometry(headR * 1.3, headH * 0.14, headR * 0.25),
      hairRole,
      { outline: false, castShadow: false }
    );
    browShadow.position.set(0, headH * 0.62, headR * 0.82);
    gNoir.add(browShadow);
  } else {
    for (const side of [-1, 1]) {
      const eye = makePart(
        `eye_${side > 0 ? 'r' : 'l'}`,
        new THREE.BoxGeometry(headR * 0.34, headH * 0.11, 0.03),
        'boot',
        { outline: false, castShadow: false }
      );
      eye.position.set(side * headR * 0.42, headH * 0.58, headR * (isVoxel ? 1.02 : 0.92));
      gStylized.add(eye);
    }
    const noirBand = makePart(
      'noir_shadow_band',
      new THREE.BoxGeometry(headR * 1.85, headH * 0.26, headR * 1.85 * (isPaper ? 0.62 : 1)),
      'boot',
      { outline: false, castShadow: false }
    );
    noirBand.position.set(0, headH * 0.64, 0.01);
    gNoir.add(noirBand);
  }

  const maskPlate = makePart(
    'clean_mask_plate',
    new THREE.BoxGeometry(headR * 1.5, headH * 0.66, 0.045),
    'trim',
    { outline: false, castShadow: false }
  );
  maskPlate.position.set(0, headH * 0.52, headR * (isVoxel ? 1.02 : 0.92));
  gMask.add(maskPlate);

  const visorBar = makePart(
    'glow_visor_bar',
    new THREE.BoxGeometry(headR * 2.05, headH * 0.26, headR * 1.15),
    'emissive',
    { outline: false, castShadow: false }
  );
  visorBar.position.set(0, headH * 0.6, headR * 0.46);
  gVisor.add(visorBar);

  head.add(gStylized, gNoir, gMask, gVisor);

  // Headwear matching CharacterSpec.headwear
  if (spec.headwear === 'fedora') {
    const brim = makePart(
      'fedora_brim',
      isVoxel
        ? new THREE.BoxGeometry(headH * 1.55, 0.045, headH * 1.55)
        : new THREE.CylinderGeometry(headR * 2.15, headR * 2.25, 0.035, Math.max(8, segs)),
      hairRole
    );
    brim.position.set(0, headH * 0.92, 0.01);
    const crown = makePart(
      'fedora_crown',
      isVoxel
        ? new THREE.BoxGeometry(headH * 0.98, headH * 0.45, headH * 0.98)
        : new THREE.CylinderGeometry(headR * 1.0, headR * 1.25, headH * 0.52, segs),
      hairRole
    );
    crown.position.set(0, headH * 1.14, -0.01);
    const band = makePart(
      'fedora_band',
      new THREE.CylinderGeometry(headR * 1.27, headR * 1.28, 0.04, segs),
      accentRole,
      { outline: false }
    );
    band.position.set(0, headH * 0.99, -0.01);
    head.add(brim, crown, band);
  } else if (spec.headwear === 'newsboy_cap') {
    const cap = makePart(
      'cap_crown',
      isVoxel
        ? new THREE.BoxGeometry(headH * 1.12, headH * 0.34, headH * 1.16)
        : new THREE.CylinderGeometry(headR * 1.32, headR * 1.08, headH * 0.38, segs),
      hairRole
    );
    cap.position.set(0, headH * 1.02, -0.01);
    const bill = makePart('cap_bill', new THREE.BoxGeometry(headR * 1.4, 0.03, headR * 0.9), 'boot');
    bill.position.set(0, headH * 0.88, headR * 0.95);
    head.add(cap, bill);
  } else if (spec.headwear === 'hood') {
    const hood = makePart(
      'scholar_hood',
      isVoxel
        ? new THREE.BoxGeometry(headH * 1.18, headH * 1.15, headH * 1.18)
        : new THREE.ConeGeometry(headR * 1.65, headH * 1.18, segs),
      coatRole
    );
    hood.position.set(0, headH * 1.18, -0.04);
    hood.rotation.x = -0.16;
    head.add(hood);
  } else if (spec.headwear === 'hair_quiff') {
    const hair = makePart(
      'hair_crown',
      new THREE.BoxGeometry(headR * 1.9, headH * 0.36, headR * 2.0),
      hairRole
    );
    hair.position.set(0, headH * 1.04, 0.02);
    head.add(hair);
  }

  // Arms
  const upperArmLen = torsoH * 0.5;
  const forearmLen = torsoH * 0.44;
  const armR = limbR * 0.82;
  const shoulderX = chestW * 0.5 + armR * 0.95;

  const makeArm = (side: -1 | 1) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * shoulderX, torsoH * 0.86, 0);
    const upper = makePart('upper_arm', makeLimbGeo(armR, armR * 0.88, upperArmLen), coatRole);
    upper.position.set(0, -upperArmLen * 0.5, 0);
    shoulder.add(upper);

    const elbow = new THREE.Group();
    elbow.position.set(0, -upperArmLen, 0);
    shoulder.add(elbow);

    const fore = makePart('forearm', makeLimbGeo(armR * 0.86, armR * 0.72, forearmLen), coatRole);
    fore.position.set(0, -forearmLen * 0.5, 0);
    elbow.add(fore);

    const handMount = new THREE.Group();
    handMount.position.set(0, -forearmLen - 0.05, 0.01);
    elbow.add(handMount);

    const palm = makePart('hand', new THREE.BoxGeometry(armR * 1.15, 0.09, armR * 0.95), skinRole, {
      outline: false,
    });
    handMount.add(palm);
    return { shoulder, elbow, handMount };
  };

  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);
  torso.add(leftArm.shoulder, rightArm.shoulder);

  // Held Props (preserves CharacterSpec.heldProps across all styles!)
  let lanternGlow: THREE.Mesh | undefined;
  const primaryProp = spec.heldProps.find((p) => p !== 'none') ?? 'none';
  if (primaryProp === 'lantern') {
    const glass = makePart('prop_lantern', new THREE.CylinderGeometry(0.08, 0.07, 0.2, 6), 'emissive', {
      castShadow: false,
    });
    glass.position.set(0, -0.14, 0.06);
    rightArm.handMount.add(glass);
    lanternGlow = glass;
  } else if (primaryProp === 'briefcase') {
    const body = makePart('prop_briefcase', new THREE.BoxGeometry(0.12, 0.3, 0.42), secondaryRole);
    body.position.set(0.03, -0.18, 0.02);
    rightArm.handMount.add(body);
  } else if (primaryProp === 'scroll') {
    const paper = makePart('prop_scroll', new THREE.CylinderGeometry(0.04, 0.04, 0.36, 8), 'trim');
    paper.rotation.x = Math.PI / 2;
    paper.position.set(0, -0.02, 0.1);
    rightArm.handMount.add(paper);
  } else if (primaryProp === 'umbrella') {
    const shaft = makePart('prop_umbrella_shaft', new THREE.CylinderGeometry(0.016, 0.016, 1.0, 6), 'metal', {
      outline: false,
    });
    shaft.position.set(0, 0.46, 0.04);
    const canopy = makePart('prop_umbrella_canopy', new THREE.ConeGeometry(0.6, 0.22, Math.max(8, segs)), hairRole);
    canopy.position.set(0, 0.9, 0.04);
    rightArm.handMount.add(shaft, canopy);
  }

  // Signature rain_noir_iso cigarette ember glow
  if (isIso && style.signatureExtras?.cigaretteEmber) {
    const cig = makePart('cigarette_body', new THREE.CylinderGeometry(0.008, 0.008, 0.06, 5), 'trim', {
      outline: false,
      castShadow: false,
    });
    cig.rotation.x = Math.PI / 2;
    cig.position.set(0, -0.01, 0.06);
    const ember = makePart('cigarette_ember', new THREE.SphereGeometry(0.014, 6, 6), 'emissive', {
      outline: false,
      castShadow: false,
    });
    ember.position.set(0, -0.01, 0.095);
    leftArm.handMount.add(cig, ember);
    lanternGlow = lanternGlow ?? ember;
  }

  // Contact shadow disc strictly at y = 0.009
  const shadowGeo = new THREE.CircleGeometry(0.46, 18);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowDisc = new THREE.Mesh(shadowGeo, shadowMat);
  shadowDisc.name = 'contact_shadow';
  shadowDisc.position.y = 0.009;
  shadowDisc.userData.styleId = style.id;
  shadowDisc.userData.characterStyleVersion = style.version;
  shadowDisc.userData.characterSpecId = spec.id;
  shadowDisc.userData.paletteRole = 'shadow';
  root.add(shadowDisc);

  const headTreatments: Record<HeadTreatment, THREE.Group> = {
    stylized_eyes: gStylized,
    noir_shadow: gNoir,
    clean_mask: gMask,
    glow_visor: gVisor,
  };
  (Object.keys(headTreatments) as HeadTreatment[]).forEach((k) => {
    headTreatments[k].visible = k === style.legacyHeadTreatment;
  });

  const rig: CharacterRig3D = {
    root,
    archetype: spec.role,
    pelvis,
    torso,
    head,
    leftLegPivot: leftLeg.hip,
    rightLegPivot: rightLeg.hip,
    leftKneePivot: leftLeg.knee,
    rightKneePivot: rightLeg.knee,
    leftArmPivot: leftArm.shoulder,
    rightArmPivot: rightArm.shoulder,
    leftElbowPivot: leftArm.elbow,
    rightElbowPivot: rightArm.elbow,
    headTreatments,
    lanternGlow,
  };

  const geometryHash = fnv1a32(geoSigParts.join('|')).toString(16).padStart(8, '0');
  root.userData.styleId = style.id;
  root.userData.characterStyleVersion = style.version;
  root.userData.characterSpec = spec;
  root.userData.characterStyle = style;
  root.userData.rig = rig;
  root.userData.basePelvisY = pelvisY;
  root.userData.geometryHash = geometryHash;

  return {
    root,
    rig,
    spec,
    style,
    meshCount,
    materialCount: roleMats.size + (outlineMat ? 1 : 0) + (edgeMat ? 1 : 0) + 1,
    geometryHash,
  };
}

/** Fully disposes ALL geometries and style-owned materials/textures inside a character group. */
export function disposeCharacterGroup(root: THREE.Object3D): void {
  const seenGeos = new Set<THREE.BufferGeometry>();
  const seenMats = new Set<THREE.Material>();
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.LineSegments) {
      if (obj.geometry && !seenGeos.has(obj.geometry)) {
        seenGeos.add(obj.geometry);
        obj.geometry.dispose();
      }
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (m && m.userData?.ownedByCharacter && !seenMats.has(m)) {
          seenMats.add(m);
          m.dispose();
        }
      }
    }
  });
}

/**
 * Deterministic pose & animation updater preserving exact position, facing, and time across style switches.
 * Supports standing/idle, seated, walking, running/sprint, raise_prop, gesture, turn_watch + cigarette ember pulse.
 */
export function updateStyledCharacterRig(
  rig: CharacterRig3D,
  placement: ActorPlacement,
  localU: number,
  globalTimeSec: number
): void {
  const style = (rig.root.userData.characterStyle as CharacterStyle | undefined) ?? resolveCharacterStyle('cel_comic').style;
  const feel = style.animationFeel;
  const basePelvisY = (rig.root.userData.basePelvisY as number | undefined) ?? 0.84;

  const x = lerp(placement.startPos[0], placement.endPos[0], localU);
  const y = lerp(placement.startPos[1], placement.endPos[1], localU);
  const z = lerp(placement.startPos[2], placement.endPos[2], localU);
  rig.root.position.set(x, y, z);

  rig.pelvis.position.y = basePelvisY;
  rig.torso.rotation.set(0, 0, 0);
  rig.head.rotation.set(0, 0, 0);
  rig.leftLegPivot.rotation.set(0, 0, 0);
  rig.rightLegPivot.rotation.set(0, 0, 0);
  rig.leftKneePivot.rotation.set(0, 0, 0);
  rig.rightKneePivot.rotation.set(0, 0, 0);
  rig.leftArmPivot.rotation.set(0, 0, 0);
  rig.rightArmPivot.rotation.set(0, 0, 0);
  rig.leftElbowPivot.rotation.set(0, 0, 0);
  rig.rightElbowPivot.rotation.set(0, 0, 0);

  let facing = placement.facingRad;

  switch (placement.motion) {
    case 'seated': {
      rig.pelvis.position.y = basePelvisY * 0.62 + Math.sin(globalTimeSec * 1.9) * feel.breathingAmp * 0.6;
      rig.leftLegPivot.rotation.x = -1.42;
      rig.rightLegPivot.rotation.x = -1.36;
      rig.leftKneePivot.rotation.x = 1.42;
      rig.rightKneePivot.rotation.x = 1.38;
      rig.torso.rotation.x = 0.08;
      rig.head.rotation.y = Math.sin(globalTimeSec * 0.9) * feel.headTurnAmp;
      rig.leftArmPivot.rotation.x = -0.32;
      rig.leftElbowPivot.rotation.x = -0.58;
      rig.rightArmPivot.rotation.x = -0.26;
      rig.rightElbowPivot.rotation.x = -0.45;
      break;
    }

    case 'walk': {
      const phase = globalTimeSec * 6.4 * feel.strideFreqScale;
      const stride = Math.sin(phase);
      const bob = Math.abs(Math.cos(phase)) * 0.036 * feel.bobScale;
      rig.pelvis.position.y = basePelvisY + bob;
      rig.leftLegPivot.rotation.x = stride * 0.48;
      rig.rightLegPivot.rotation.x = -stride * 0.48;
      rig.leftKneePivot.rotation.x = Math.max(0, -stride) * 0.45;
      rig.rightKneePivot.rotation.x = Math.max(0, stride) * 0.45;
      rig.leftArmPivot.rotation.x = -stride * 0.34;
      rig.rightArmPivot.rotation.x = stride * 0.3;
      rig.leftElbowPivot.rotation.x = -0.22 - Math.max(0, stride) * 0.25;
      rig.rightElbowPivot.rotation.x = -0.24 - Math.max(0, -stride) * 0.22;
      rig.torso.rotation.x = 0.06;
      rig.torso.rotation.y = stride * 0.06 * feel.swayScale;
      break;
    }

    case 'sprint': {
      const phase = globalTimeSec * 11.2 * feel.strideFreqScale;
      const stride = Math.sin(phase);
      const bob = Math.abs(Math.cos(phase)) * 0.06 * feel.bobScale;
      rig.pelvis.position.y = basePelvisY - 0.03 + bob;
      rig.leftLegPivot.rotation.x = stride * 0.78;
      rig.rightLegPivot.rotation.x = -stride * 0.78;
      rig.leftKneePivot.rotation.x = Math.max(0, -stride) * 0.92 + 0.14;
      rig.rightKneePivot.rotation.x = Math.max(0, stride) * 0.92 + 0.14;
      rig.leftArmPivot.rotation.x = -stride * 0.72;
      rig.rightArmPivot.rotation.x = stride * 0.6;
      rig.leftElbowPivot.rotation.x = -1.05;
      rig.rightElbowPivot.rotation.x = -0.95;
      rig.torso.rotation.x = 0.22;
      rig.torso.rotation.y = stride * 0.1 * feel.swayScale;
      rig.head.rotation.x = -0.14;
      break;
    }

    case 'raise_prop': {
      const breathe = Math.sin(globalTimeSec * 2.2) * feel.breathingAmp;
      rig.pelvis.position.y = basePelvisY + breathe;
      rig.rightArmPivot.rotation.x = -0.92 + Math.sin(globalTimeSec * 2.4) * 0.05;
      rig.rightArmPivot.rotation.z = -0.12;
      rig.rightElbowPivot.rotation.x = -0.58;
      rig.leftArmPivot.rotation.x = 0.14;
      rig.leftElbowPivot.rotation.x = -0.28;
      rig.head.rotation.y = Math.sin(globalTimeSec * 1.4) * feel.headTurnAmp;
      break;
    }

    case 'gesture': {
      const g = Math.sin(globalTimeSec * 4.2);
      const g2 = Math.cos(globalTimeSec * 3.1);
      rig.pelvis.position.y = basePelvisY + Math.sin(globalTimeSec * 2.1) * feel.breathingAmp;
      rig.leftArmPivot.rotation.x = -0.45 + g * 0.24;
      rig.leftArmPivot.rotation.z = 0.26 + g2 * 0.08;
      rig.leftElbowPivot.rotation.x = -0.65 - g * 0.2;
      rig.rightArmPivot.rotation.x = -0.38 - g * 0.22;
      rig.rightArmPivot.rotation.z = -0.22;
      rig.rightElbowPivot.rotation.x = -0.55 + g2 * 0.18;
      rig.torso.rotation.y = g2 * 0.09 * feel.swayScale;
      rig.head.rotation.y = g * feel.headTurnAmp;
      break;
    }

    case 'turn_watch': {
      const turn = Math.sin(localU * Math.PI) * 0.42;
      facing += turn;
      rig.head.rotation.y = turn * 0.65;
      rig.rightArmPivot.rotation.x = -0.22;
      rig.rightElbowPivot.rotation.x = -0.42;
      rig.leftElbowPivot.rotation.x = -0.18;
      break;
    }

    case 'idle':
    default: {
      const breathe = Math.sin(globalTimeSec * 2.0) * feel.breathingAmp;
      rig.pelvis.position.y = basePelvisY + breathe;
      rig.head.rotation.y = Math.sin(globalTimeSec * 1.15) * feel.headTurnAmp;
      rig.leftArmPivot.rotation.z = 0.07;
      rig.rightArmPivot.rotation.z = -0.07;
      rig.leftElbowPivot.rotation.x = -0.18;
      rig.rightElbowPivot.rotation.x = -0.16;
      if (style.signatureExtras?.cigaretteEmber) {
        // Subtle hand raise near chest for rain_noir_iso cigarette idle
        rig.leftArmPivot.rotation.x = -0.36 + Math.sin(globalTimeSec * 0.85) * 0.08;
        rig.leftElbowPivot.rotation.x = -0.78;
      }
      break;
    }
  }

  // Deterministic cigarette ember / lantern pulse
  if (rig.lanternGlow) {
    const mat = rig.lanternGlow.material as THREE.MeshStandardMaterial | THREE.MeshToonMaterial;
    if ('emissiveIntensity' in mat) {
      mat.emissiveIntensity = 1.45 + 0.55 * (0.5 + 0.5 * Math.sin(globalTimeSec * 3.1));
    }
  }

  rig.root.rotation.y = facing;
}
