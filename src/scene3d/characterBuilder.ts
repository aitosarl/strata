import * as THREE from 'three';
import type {
  ActorPlacement,
  CharacterArchetype3D,
  HeadTreatment,
} from '../types/story3d';
import type { ChannelMaterialSystem, MaterialSlot } from './celMaterials';
import { lerp } from '../ink_engine/prng';

export interface CharacterRig3D {
  root: THREE.Group;
  archetype: CharacterArchetype3D;
  pelvis: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  leftLegPivot: THREE.Group;
  rightLegPivot: THREE.Group;
  leftKneePivot: THREE.Group;
  rightKneePivot: THREE.Group;
  leftArmPivot: THREE.Group;
  rightArmPivot: THREE.Group;
  leftElbowPivot: THREE.Group;
  rightElbowPivot: THREE.Group;
  headTreatments: Record<HeadTreatment, THREE.Group>;
  lanternGlow?: THREE.Mesh;
}

/**
 * Composite Multi-Part Stylized 3D Character Builder.
 * - Replaces raw boxes with sculpted, tapered multi-part articulated rigs:
 *   pelvis -> hip -> thigh -> knee pivot -> shin -> ankle cuff -> heeled boot (sole strictly flush at y = 0.00)
 *   torso -> tailored coat/lapels/belt/buckle -> shoulder deltoid -> upper arm -> elbow pivot -> forearm cuff -> sculpted hand + thumb -> handheld prop mount
 *   head -> neck -> chamfered cranium + tapered jaw + ears -> archetype hat/hair + 4 hot-swappable HeadTreatments
 * - Every mesh binds to semantic ChannelMaterialSystem slots so characters hot-swap live across all styles.
 */
export function buildCharacterRig3D(
  archetype: CharacterArchetype3D,
  propKind: ActorPlacement['prop'],
  matSys: ChannelMaterialSystem
): CharacterRig3D {
  const root = new THREE.Group();

  const coatSlot: MaterialSlot =
    archetype === 'investigator'
      ? 'actorPrimary'
      : archetype === 'courier'
      ? 'actorSecondary'
      : archetype === 'scholar'
      ? 'actorTertiary'
      : 'actorPrimary';

  const accentSlot: MaterialSlot =
    archetype === 'presenter' ? 'accent' : 'actorTrim';

  const pelvisY = 0.84;
  const pelvis = new THREE.Group();
  pelvis.position.set(0, pelvisY, 0);
  root.add(pelvis);

  // Pelvis / hip core block joining torso & upper legs seamlessly
  const hipBlock = matSys.createStyledMesh(
    new THREE.CylinderGeometry(0.21, 0.19, 0.16, 8),
    {
      slot: 'propMetal',
      outlineScale: 0.85,
      edgeThresholdDeg: 28,
    }
  );
  hipBlock.scale.set(1.18, 1, 0.78);
  hipBlock.position.set(0, -0.02, 0);
  pelvis.add(hipBlock);

  // Articulated Multi-Part Legs (hip -> thigh -> kneePivot -> shin -> ankle cuff -> sculpted boot)
  // Vertical math: pelvisY = 0.84; hip y = 0; kneePivot at -0.40; boot heel sole spans [-0.44, -0.34] from knee = [-0.84, -0.74] from pelvis => world y = 0.00!
  const makeLeg = (
    xOffset: number
  ): { hip: THREE.Group; knee: THREE.Group } => {
    const hip = new THREE.Group();
    hip.position.set(xOffset, 0, 0);

    // Tapered upper trouser thigh
    const thigh = matSys.createStyledMesh(
      new THREE.CylinderGeometry(0.105, 0.088, 0.4, 8),
      {
        slot: 'propMetal',
        outlineScale: 0.88,
        edgeThresholdDeg: 28,
      }
    );
    thigh.scale.set(1.0, 1.0, 1.08);
    thigh.position.set(0, -0.2, 0);
    hip.add(thigh);

    // Nested Knee Pivot
    const knee = new THREE.Group();
    knee.position.set(0, -0.4, 0);
    hip.add(knee);

    // Rounded knee cap joint
    const kneeCap = matSys.createStyledMesh(new THREE.SphereGeometry(0.086, 8, 6), {
      slot: 'propMetal',
      outline: false,
    });
    knee.add(kneeCap);

    // Tapered lower trouser shin
    const shin = matSys.createStyledMesh(
      new THREE.CylinderGeometry(0.085, 0.068, 0.31, 8),
      {
        slot: 'propMetal',
        outlineScale: 0.88,
        edgeThresholdDeg: 28,
      }
    );
    shin.position.set(0, -0.155, 0);
    knee.add(shin);

    // Turned trouser cuff / boot collar
    const bootCuff = matSys.createStyledMesh(
      new THREE.CylinderGeometry(0.082, 0.078, 0.07, 8),
      {
        slot: 'inkFeature',
        outlineScale: 0.8,
        edgeThresholdDeg: 28,
      }
    );
    bootCuff.position.set(0, -0.305, 0);
    knee.add(bootCuff);

    // Multi-part sculpted boot (heel block + sole + rounded toe vamp) strictly flush at local y = -0.44 (world y = 0.00)
    const heelShaft = matSys.createStyledMesh(
      new THREE.BoxGeometry(0.15, 0.11, 0.16),
      {
        slot: 'inkFeature',
        outlineScale: 0.82,
        edgeThresholdDeg: 28,
      }
    );
    heelShaft.position.set(0, -0.385, -0.01);
    knee.add(heelShaft);

    const toeVamp = matSys.createStyledMesh(
      new THREE.CylinderGeometry(0.066, 0.078, 0.16, 8),
      {
        slot: 'inkFeature',
        outlineScale: 0.82,
        edgeThresholdDeg: 28,
      }
    );
    toeVamp.rotation.x = Math.PI / 2;
    toeVamp.scale.set(1.06, 1.0, 0.66);
    toeVamp.position.set(0, -0.39, 0.11);
    knee.add(toeVamp);

    // Thick tread sole flush at local y = -0.44 -> world y = 0.00
    const sole = matSys.createStyledMesh(
      new THREE.BoxGeometry(0.165, 0.036, 0.29),
      {
        slot: 'roof',
        outline: false,
      }
    );
    sole.position.set(0, -0.422, 0.055);
    knee.add(sole);

    return { hip, knee };
  };

  const leftLeg = makeLeg(-0.135);
  const rightLeg = makeLeg(0.135);
  pelvis.add(leftLeg.hip, rightLeg.hip);

  // =========================================================================
  // COMPOSITE SCULPTED TORSO (Tailored Chest, Yoke, Belt, Lapels & Coat Skirt)
  // =========================================================================
  const torso = new THREE.Group();
  torso.position.set(0, 0.04, 0);
  pelvis.add(torso);

  const chestWidth =
    archetype === 'investigator' ? 0.56 : archetype === 'presenter' ? 0.52 : 0.48;

  // Tapered heroic upper torso (wider at shoulders, nipped at waist)
  const chestCore = matSys.createStyledMesh(
    new THREE.CylinderGeometry(chestWidth * 0.52, chestWidth * 0.39, 0.62, 8),
    {
      slot: coatSlot,
      outlineScale: 0.88,
      edgeThresholdDeg: 28,
    }
  );
  chestCore.scale.set(1.06, 1.0, 0.64);
  chestCore.position.set(0, 0.32, 0);
  torso.add(chestCore);

  // Broad tailored shoulder yoke / mantle ridge
  const shoulderYoke = matSys.createStyledMesh(
    new THREE.BoxGeometry(chestWidth + 0.06, 0.14, 0.32),
    {
      slot: coatSlot,
      outlineScale: 0.85,
      edgeThresholdDeg: 28,
    }
  );
  shoulderYoke.position.set(0, 0.57, 0);
  torso.add(shoulderYoke);

  // Waist belt + metallic front buckle
  const belt = matSys.createStyledMesh(
    new THREE.CylinderGeometry(chestWidth * 0.41, chestWidth * 0.42, 0.075, 8),
    {
      slot: 'inkFeature',
      outlineScale: 0.82,
      edgeThresholdDeg: 28,
    }
  );
  belt.scale.set(1.08, 1.0, 0.68);
  belt.position.set(0, 0.06, 0);
  torso.add(belt);

  const buckle = matSys.createStyledMesh(new THREE.BoxGeometry(0.1, 0.09, 0.04), {
    slot: 'accent',
    outline: false,
  });
  buckle.position.set(0, 0.06, 0.165);
  torso.add(buckle);

  // Archetype lower coat / cape / jacket silhouette
  if (archetype === 'investigator') {
    // Flared trench coat panels (front-left, front-right, back vent)
    const coatSkirt = matSys.createStyledMesh(
      new THREE.CylinderGeometry(0.22, 0.35, 0.52, 8),
      {
        slot: coatSlot,
        outlineScale: 0.88,
        edgeThresholdDeg: 28,
      }
    );
    coatSkirt.scale.set(1.12, 1.0, 0.78);
    coatSkirt.position.set(0, -0.2, 0);
    torso.add(coatSkirt);

    // Double-breasted storm lapels + brass buttons
    for (const side of [-1, 1]) {
      const lapel = matSys.createStyledMesh(new THREE.BoxGeometry(0.13, 0.34, 0.045), {
        slot: accentSlot,
        outlineScale: 0.75,
        edgeThresholdDeg: 26,
      });
      lapel.position.set(side * 0.11, 0.44, 0.16);
      lapel.rotation.z = side * -0.18;
      lapel.rotation.y = side * 0.18;
      torso.add(lapel);

      for (const by of [0.22, 0.34]) {
        const btn = matSys.createStyledMesh(new THREE.CylinderGeometry(0.02, 0.02, 0.02, 6), {
          slot: 'inkFeature',
          outline: false,
        });
        btn.rotation.x = Math.PI / 2;
        btn.position.set(side * 0.07, by, 0.175);
        torso.add(btn);
      }
    }
  } else if (archetype === 'scholar') {
    // Layered scholar robe skirt + draped shoulder mantle
    const robe = matSys.createStyledMesh(
      new THREE.CylinderGeometry(0.21, 0.36, 0.56, 8),
      {
        slot: coatSlot,
        outlineScale: 0.88,
        edgeThresholdDeg: 28,
      }
    );
    robe.scale.set(1.1, 1.0, 0.8);
    robe.position.set(0, -0.22, 0);
    torso.add(robe);

    const mantle = matSys.createStyledMesh(
      new THREE.CylinderGeometry(0.22, 0.39, 0.24, 8),
      {
        slot: accentSlot,
        outlineScale: 0.85,
        edgeThresholdDeg: 26,
      }
    );
    mantle.scale.set(1.06, 1.0, 0.75);
    mantle.position.set(0, 0.54, -0.02);
    torso.add(mantle);
  } else if (archetype === 'courier') {
    // Short cropped utility jacket hem + diagonal messenger satchel strap + fluttering scarf tail
    const jacketHem = matSys.createStyledMesh(
      new THREE.CylinderGeometry(0.21, 0.24, 0.24, 8),
      {
        slot: coatSlot,
        outlineScale: 0.85,
        edgeThresholdDeg: 28,
      }
    );
    jacketHem.scale.set(1.08, 1.0, 0.72);
    jacketHem.position.set(0, -0.07, 0);
    torso.add(jacketHem);

    const strap = matSys.createStyledMesh(new THREE.BoxGeometry(0.065, 0.68, 0.33), {
      slot: 'propWood',
      outline: false,
    });
    strap.position.set(0, 0.34, 0);
    strap.rotation.z = 0.54;
    torso.add(strap);

    const scarfTail = matSys.createStyledMesh(new THREE.BoxGeometry(0.11, 0.36, 0.05), {
      slot: 'accent',
      outlineScale: 0.78,
      edgeThresholdDeg: 26,
    });
    scarfTail.position.set(-0.14, 0.44, -0.19);
    scarfTail.rotation.x = 0.35;
    scarfTail.rotation.z = 0.14;
    torso.add(scarfTail);
  } else {
    // Presenter: tailored blazer hem + crisp shirt V-inset + graphic tie
    const blazerHem = matSys.createStyledMesh(
      new THREE.CylinderGeometry(0.22, 0.26, 0.26, 8),
      {
        slot: coatSlot,
        outlineScale: 0.85,
        edgeThresholdDeg: 28,
      }
    );
    blazerHem.scale.set(1.08, 1.0, 0.72);
    blazerHem.position.set(0, -0.08, 0);
    torso.add(blazerHem);

    const shirtV = matSys.createStyledMesh(new THREE.BoxGeometry(0.16, 0.36, 0.04), {
      slot: 'architectureA',
      outline: false,
    });
    shirtV.position.set(0, 0.44, 0.155);
    torso.add(shirtV);

    const tie = matSys.createStyledMesh(new THREE.BoxGeometry(0.065, 0.32, 0.045), {
      slot: 'accent',
      outlineScale: 0.7,
    });
    tie.position.set(0, 0.4, 0.175);
    torso.add(tie);
  }

  // Sculpted Upturned Collar / Scarf Ring
  const collar = matSys.createStyledMesh(
    new THREE.CylinderGeometry(0.19, 0.22, 0.13, 8),
    {
      slot: accentSlot,
      outlineScale: 0.85,
      edgeThresholdDeg: 28,
    }
  );
  collar.scale.set(1.12, 1.0, 0.92);
  collar.position.set(0, 0.65, 0.0);
  torso.add(collar);

  // =========================================================================
  // COMPOSITE SCULPTED HEAD (Neck, Cranium, Jawline, Ears, Headgear & Face)
  // =========================================================================
  const head = new THREE.Group();
  head.position.set(0, 0.72, 0);
  torso.add(head);

  const neck = matSys.createStyledMesh(
    new THREE.CylinderGeometry(0.076, 0.095, 0.13, 8),
    {
      slot: 'actorSkin',
      outline: false,
    }
  );
  neck.position.set(0, 0.04, 0);
  head.add(neck);

  // Upper sculpted cranium (octagonal faceted comic skull)
  const cranium = matSys.createStyledMesh(
    new THREE.CylinderGeometry(0.155, 0.148, 0.24, 8),
    {
      slot: 'actorSkin',
      outlineScale: 0.96,
      edgeThresholdDeg: 28,
    }
  );
  cranium.scale.set(1.0, 1.0, 1.06);
  cranium.position.set(0, 0.28, 0);
  head.add(cranium);

  // Tapered chin / jawline block
  const jaw = matSys.createStyledMesh(
    new THREE.CylinderGeometry(0.14, 0.09, 0.13, 8),
    {
      slot: 'actorSkin',
      outlineScale: 0.92,
      edgeThresholdDeg: 28,
    }
  );
  jaw.scale.set(0.96, 1.0, 1.02);
  jaw.position.set(0, 0.13, 0.015);
  head.add(jaw);

  // Stylized comic ear tabs
  for (const side of [-1, 1]) {
    const ear = matSys.createStyledMesh(new THREE.BoxGeometry(0.04, 0.09, 0.06), {
      slot: 'actorSkin',
      outlineScale: 0.85,
      castShadow: false,
    });
    ear.position.set(side * 0.16, 0.24, -0.01);
    head.add(ear);
  }

  // Treatment 1: stylized_eyes (expressive comic brow + eyes + sculpted nose bridge)
  const gStylized = new THREE.Group();
  const browGeo = new THREE.BoxGeometry(0.072, 0.02, 0.032);
  const eyeGeo = new THREE.BoxGeometry(0.048, 0.028, 0.028);
  for (const side of [-1, 1]) {
    const brow = matSys.createStyledMesh(browGeo, {
      slot: 'inkFeature',
      outline: false,
      castShadow: false,
    });
    brow.position.set(side * 0.064, 0.295, 0.155);
    brow.rotation.z = side * -0.08;
    const eye = matSys.createStyledMesh(eyeGeo, {
      slot: 'inkFeature',
      outline: false,
      castShadow: false,
    });
    eye.position.set(side * 0.062, 0.258, 0.156);
    gStylized.add(brow, eye);
  }
  const nose = matSys.createStyledMesh(new THREE.ConeGeometry(0.028, 0.085, 4), {
    slot: 'actorSkin',
    outlineScale: 0.7,
    castShadow: false,
  });
  nose.rotation.x = Math.PI * 0.18;
  nose.position.set(0, 0.215, 0.172);
  gStylized.add(nose);
  head.add(gStylized);

  // Treatment 2: noir_shadow (dramatic comic shadow mask across eyes)
  const gNoir = new THREE.Group();
  const shadowBand = matSys.createStyledMesh(
    new THREE.CylinderGeometry(0.162, 0.158, 0.115, 8),
    {
      slot: 'inkFeature',
      outline: false,
      castShadow: false,
    }
  );
  shadowBand.scale.set(1.0, 1.0, 1.07);
  shadowBand.position.set(0, 0.285, 0.004);
  const noirNose = matSys.createStyledMesh(new THREE.BoxGeometry(0.036, 0.065, 0.045), {
    slot: 'actorSkin',
    outline: false,
    castShadow: false,
  });
  noirNose.position.set(0, 0.2, 0.162);
  gNoir.add(shadowBand, noirNose);
  head.add(gNoir);

  // Treatment 3: clean_mask (minimalist editorial geometric faceplate)
  const gMask = new THREE.Group();
  const maskPlate = matSys.createStyledMesh(new THREE.BoxGeometry(0.24, 0.24, 0.045), {
    slot: 'architectureA',
    outlineScale: 0.75,
    edgeThresholdDeg: 26,
    castShadow: false,
  });
  maskPlate.position.set(0, 0.23, 0.152);
  const maskDivider = matSys.createStyledMesh(new THREE.BoxGeometry(0.024, 0.19, 0.02), {
    slot: 'accent',
    outline: false,
    castShadow: false,
  });
  maskDivider.position.set(0, 0.23, 0.178);
  gMask.add(maskPlate, maskDivider);
  head.add(gMask);

  // Treatment 4: glow_visor (emissive wraparound visor)
  const gVisor = new THREE.Group();
  const visorBar = matSys.createStyledMesh(new THREE.BoxGeometry(0.32, 0.088, 0.18), {
    slot: 'visorGlow',
    outlineScale: 0.85,
    castShadow: false,
  });
  visorBar.position.set(0, 0.268, 0.092);
  const visorFrame = matSys.createStyledMesh(new THREE.BoxGeometry(0.335, 0.028, 0.2), {
    slot: 'propMetal',
    outline: false,
    castShadow: false,
  });
  visorFrame.position.set(0, 0.32, 0.088);
  gVisor.add(visorBar, visorFrame);
  head.add(gVisor);

  const headTreatments: Record<HeadTreatment, THREE.Group> = {
    stylized_eyes: gStylized,
    noir_shadow: gNoir,
    clean_mask: gMask,
    glow_visor: gVisor,
  };

  // Detailed Archetype Headgear / Hair Silhouettes seated flush on cranium top (y = 0.40)
  if (archetype === 'investigator') {
    const hatGroup = new THREE.Group();
    hatGroup.position.set(0, 0.39, 0.01);
    hatGroup.rotation.x = 0.07;

    // Swept oval detective fedora brim
    const brim = matSys.createStyledMesh(
      new THREE.CylinderGeometry(0.34, 0.36, 0.032, 14),
      {
        slot: 'roof',
        outlineScale: 0.88,
        edgeThresholdDeg: 28,
      }
    );
    brim.scale.set(0.95, 1.0, 1.12);
    hatGroup.add(brim);

    // Tapered pinched crown
    const crown = matSys.createStyledMesh(
      new THREE.CylinderGeometry(0.155, 0.205, 0.19, 10),
      {
        slot: 'roof',
        outlineScale: 0.88,
        edgeThresholdDeg: 28,
      }
    );
    crown.scale.set(0.92, 1.0, 1.08);
    crown.position.set(0, 0.1, -0.01);
    hatGroup.add(crown);

    // Contrast silk hatband
    const band = matSys.createStyledMesh(
      new THREE.CylinderGeometry(0.208, 0.21, 0.048, 10),
      {
        slot: 'accent',
        outline: false,
      }
    );
    band.scale.set(0.92, 1.0, 1.08);
    band.position.set(0, 0.036, -0.01);
    hatGroup.add(band);

    head.add(hatGroup);
  } else if (archetype === 'courier') {
    // Paneled newsboy/peaked cap + brim + side hair tufts
    const capCrown = matSys.createStyledMesh(
      new THREE.CylinderGeometry(0.21, 0.175, 0.125, 10),
      {
        slot: 'propMetal',
        outlineScale: 0.88,
        edgeThresholdDeg: 28,
      }
    );
    capCrown.scale.set(1.0, 1.0, 1.12);
    capCrown.position.set(0, 0.43, -0.02);
    const capButton = matSys.createStyledMesh(new THREE.SphereGeometry(0.025, 6, 6), {
      slot: 'accent',
      outline: false,
    });
    capButton.position.set(0, 0.495, -0.02);
    const visor = matSys.createStyledMesh(new THREE.CylinderGeometry(0.16, 0.18, 0.028, 8, 1, false, -Math.PI * 0.5, Math.PI), {
      slot: 'inkFeature',
      outlineScale: 0.85,
      edgeThresholdDeg: 28,
    });
    visor.position.set(0, 0.38, 0.12);
    visor.rotation.x = 0.12;
    head.add(capCrown, capButton, visor);
  } else if (archetype === 'scholar') {
    // Layered pointed scholar cowl + rear drape + gold trim ring
    const hood = matSys.createStyledMesh(new THREE.ConeGeometry(0.25, 0.34, 8), {
      slot: coatSlot,
      outlineScale: 0.88,
      edgeThresholdDeg: 26,
    });
    hood.position.set(0, 0.5, -0.04);
    hood.rotation.x = -0.18;
    const hoodTrim = matSys.createStyledMesh(
      new THREE.CylinderGeometry(0.19, 0.21, 0.055, 8),
      {
        slot: 'accent',
        outline: false,
      }
    );
    hoodTrim.position.set(0, 0.39, 0);
    head.add(hood, hoodTrim);
  } else {
    // Presenter: sculpted multi-lock stylized comic hair (quiff + crown + sideburns + nape)
    const hairCrown = matSys.createStyledMesh(
      new THREE.CylinderGeometry(0.165, 0.17, 0.11, 8),
      {
        slot: 'roof',
        outlineScale: 0.88,
        edgeThresholdDeg: 28,
      }
    );
    hairCrown.scale.set(1.04, 1.0, 1.12);
    hairCrown.position.set(0, 0.43, -0.01);

    const quiff = matSys.createStyledMesh(new THREE.BoxGeometry(0.22, 0.09, 0.16), {
      slot: 'roof',
      outlineScale: 0.84,
      edgeThresholdDeg: 26,
    });
    quiff.position.set(0.03, 0.46, 0.11);
    quiff.rotation.x = -0.22;
    quiff.rotation.z = -0.12;

    const hairBack = matSys.createStyledMesh(new THREE.BoxGeometry(0.3, 0.24, 0.09), {
      slot: 'roof',
      outline: false,
    });
    hairBack.position.set(0, 0.28, -0.145);
    head.add(hairCrown, quiff, hairBack);
  }

  // =========================================================================
  // ARTICULATED MULTI-PART ARMS (Shoulder -> Upper Arm -> Elbow -> Forearm -> Cuff -> Hand)
  // =========================================================================
  const shoulderX = chestWidth * 0.5 + 0.065;

  const makeArm = (
    side: -1 | 1
  ): { shoulder: THREE.Group; elbow: THREE.Group; handMount: THREE.Group } => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * shoulderX, 0.56, 0);

    // Rounded shoulder deltoid cap
    const shoulderCap = matSys.createStyledMesh(new THREE.SphereGeometry(0.095, 8, 6), {
      slot: coatSlot,
      outlineScale: 0.82,
    });
    shoulder.add(shoulderCap);

    // Tapered upper sleeve
    const upper = matSys.createStyledMesh(
      new THREE.CylinderGeometry(0.082, 0.072, 0.31, 8),
      {
        slot: coatSlot,
        outlineScale: 0.86,
        edgeThresholdDeg: 28,
      }
    );
    upper.position.set(0, -0.155, 0);
    shoulder.add(upper);

    // Nested Elbow Pivot
    const elbow = new THREE.Group();
    elbow.position.set(0, -0.31, 0);
    shoulder.add(elbow);

    const elbowJoint = matSys.createStyledMesh(new THREE.SphereGeometry(0.07, 8, 6), {
      slot: coatSlot,
      outline: false,
    });
    elbow.add(elbowJoint);

    // Tapered forearm sleeve
    const forearm = matSys.createStyledMesh(
      new THREE.CylinderGeometry(0.072, 0.06, 0.27, 8),
      {
        slot: coatSlot,
        outlineScale: 0.86,
        edgeThresholdDeg: 28,
      }
    );
    forearm.position.set(0, -0.135, 0);
    elbow.add(forearm);

    // Tailored sleeve cuff
    const cuff = matSys.createStyledMesh(
      new THREE.CylinderGeometry(0.07, 0.068, 0.055, 8),
      {
        slot: accentSlot,
        outlineScale: 0.8,
        edgeThresholdDeg: 28,
      }
    );
    cuff.position.set(0, -0.265, 0);
    elbow.add(cuff);

    // Composite hand (palm + curled fingers + opposable thumb)
    const handMount = new THREE.Group();
    handMount.position.set(0, -0.33, 0.01);
    elbow.add(handMount);

    const palm = matSys.createStyledMesh(new THREE.BoxGeometry(0.082, 0.095, 0.065), {
      slot: 'actorSkin',
      outlineScale: 0.85,
      edgeThresholdDeg: 28,
    });
    handMount.add(palm);

    const thumb = matSys.createStyledMesh(new THREE.BoxGeometry(0.032, 0.055, 0.036), {
      slot: 'actorSkin',
      outline: false,
    });
    thumb.position.set(-side * 0.048, -0.01, 0.035);
    thumb.rotation.z = side * 0.35;
    handMount.add(thumb);

    return { shoulder, elbow, handMount };
  };

  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);
  torso.add(leftArm.shoulder, rightArm.shoulder);

  // =========================================================================
  // COMPOSITE HANDHELD PROPS (Attached directly to articulated right handMount)
  // =========================================================================
  let lanternGlow: THREE.Mesh | undefined;
  if (propKind === 'lantern') {
    const lanternGroup = new THREE.Group();
    lanternGroup.position.set(0, -0.04, 0.05);

    const bail = matSys.createStyledMesh(
      new THREE.TorusGeometry(0.062, 0.013, 6, 10, Math.PI),
      { slot: 'propMetal', outline: false }
    );
    bail.position.y = 0.02;
    lanternGroup.add(bail);

    const topCap = matSys.createStyledMesh(new THREE.ConeGeometry(0.125, 0.085, 6), {
      slot: 'propMetal',
      outlineScale: 0.8,
      edgeThresholdDeg: 26,
    });
    topCap.position.y = -0.01;
    lanternGroup.add(topCap);

    const glass = matSys.createStyledMesh(
      new THREE.CylinderGeometry(0.09, 0.078, 0.22, 6),
      {
        slot: 'windowGlow',
        outlineScale: 0.88,
        castShadow: false,
      }
    );
    glass.position.y = -0.15;
    lanternGroup.add(glass);
    lanternGlow = glass;

    // 3 vertical brass cage struts around lantern glass
    for (let s = 0; s < 3; s++) {
      const ang = (s / 3) * Math.PI * 2;
      const strut = matSys.createStyledMesh(
        new THREE.CylinderGeometry(0.009, 0.009, 0.24, 5),
        { slot: 'propMetal', outline: false }
      );
      strut.position.set(Math.cos(ang) * 0.095, -0.15, Math.sin(ang) * 0.095);
      lanternGroup.add(strut);
    }

    const botCap = matSys.createStyledMesh(
      new THREE.CylinderGeometry(0.105, 0.115, 0.045, 6),
      { slot: 'propMetal', outlineScale: 0.8 }
    );
    botCap.position.y = -0.275;
    lanternGroup.add(botCap);

    rightArm.handMount.add(lanternGroup);
  } else if (propKind === 'briefcase') {
    const caseGroup = new THREE.Group();
    caseGroup.position.set(0.03, -0.19, 0.02);

    const handle = matSys.createStyledMesh(
      new THREE.TorusGeometry(0.055, 0.012, 6, 8, Math.PI),
      { slot: 'propMetal', outline: false }
    );
    handle.rotation.y = Math.PI / 2;
    handle.position.y = 0.16;
    caseGroup.add(handle);

    const body = matSys.createStyledMesh(new THREE.BoxGeometry(0.12, 0.32, 0.46), {
      slot: 'propWood',
      outlineScale: 0.84,
      edgeThresholdDeg: 26,
    });
    caseGroup.add(body);

    // Two leather straps & brass clasps
    for (const sz of [-0.12, 0.12]) {
      const strap = matSys.createStyledMesh(new THREE.BoxGeometry(0.132, 0.33, 0.038), {
        slot: 'inkFeature',
        outline: false,
      });
      strap.position.z = sz;
      const clasp = matSys.createStyledMesh(new THREE.BoxGeometry(0.14, 0.045, 0.048), {
        slot: 'accent',
        outline: false,
      });
      clasp.position.set(0, 0.07, sz);
      caseGroup.add(strap, clasp);
    }

    rightArm.handMount.add(caseGroup);
  } else if (propKind === 'scroll') {
    const scrollGroup = new THREE.Group();
    scrollGroup.position.set(0, -0.02, 0.11);

    const paper = matSys.createStyledMesh(
      new THREE.CylinderGeometry(0.044, 0.044, 0.4, 8),
      {
        slot: 'architectureA',
        outlineScale: 0.84,
        edgeThresholdDeg: 28,
      }
    );
    paper.rotation.x = Math.PI / 2;
    scrollGroup.add(paper);

    for (const rz of [-0.205, 0.205]) {
      const roller = matSys.createStyledMesh(
        new THREE.CylinderGeometry(0.024, 0.024, 0.05, 6),
        { slot: 'propWood', outline: false }
      );
      roller.rotation.x = Math.PI / 2;
      roller.position.z = rz;
      scrollGroup.add(roller);
    }

    const ribbon = matSys.createStyledMesh(
      new THREE.CylinderGeometry(0.05, 0.05, 0.055, 8),
      { slot: 'accent', outline: false }
    );
    ribbon.rotation.x = Math.PI / 2;
    scrollGroup.add(ribbon);

    rightArm.handMount.add(scrollGroup);
  } else if (propKind === 'umbrella') {
    const umbGroup = new THREE.Group();
    umbGroup.position.set(0, -0.02, 0.04);
    umbGroup.rotation.x = -0.22;

    const crook = matSys.createStyledMesh(
      new THREE.TorusGeometry(0.045, 0.013, 6, 8, Math.PI),
      { slot: 'propWood', outline: false }
    );
    crook.rotation.z = Math.PI;
    crook.position.y = -0.04;
    umbGroup.add(crook);

    const shaft = matSys.createStyledMesh(
      new THREE.CylinderGeometry(0.018, 0.018, 1.08, 6),
      { slot: 'propMetal', outline: false }
    );
    shaft.position.y = 0.5;
    umbGroup.add(shaft);

    const canopy = matSys.createStyledMesh(new THREE.ConeGeometry(0.64, 0.25, 10), {
      slot: 'roof',
      outlineScale: 0.84,
      edgeThresholdDeg: 24,
    });
    canopy.position.y = 0.94;
    umbGroup.add(canopy);

    const ferrule = matSys.createStyledMesh(new THREE.ConeGeometry(0.025, 0.14, 6), {
      slot: 'accent',
      outline: false,
    });
    ferrule.position.y = 1.12;
    umbGroup.add(ferrule);

    rightArm.handMount.add(umbGroup);
  }

  // Grounded contact shadow disc flush at y = 0.009
  root.add(matSys.createContactShadow(0.48, 0.48));

  const rig: CharacterRig3D = {
    root,
    archetype,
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

  setCharacterHeadTreatment(rig, 'stylized_eyes');
  return rig;
}

/** Hot-swaps the active head/mask/visor treatment instantaneously with zero geometry rebuild. */
export function setCharacterHeadTreatment(
  rig: CharacterRig3D,
  treatment: HeadTreatment
): void {
  (Object.keys(rig.headTreatments) as HeadTreatment[]).forEach((k) => {
    rig.headTreatments[k].visible = k === treatment;
  });
}

/** Deterministic articulated kinematic pose evaluation (hips, knees, shoulders, elbows) grounded on y = 0. */
export function updateCharacterRig3D(
  rig: CharacterRig3D,
  placement: ActorPlacement,
  localU: number,
  globalTimeSec: number
): void {
  const x = lerp(placement.startPos[0], placement.endPos[0], localU);
  const y = lerp(placement.startPos[1], placement.endPos[1], localU);
  const z = lerp(placement.startPos[2], placement.endPos[2], localU);
  rig.root.position.set(x, y, z);

  // Reset all articulated pivots cleanly
  rig.pelvis.position.y = 0.84;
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
    case 'walk': {
      const phase = globalTimeSec * 6.4;
      const stride = Math.sin(phase);
      const bob = Math.abs(Math.cos(phase)) * 0.036;
      rig.pelvis.position.y = 0.84 + bob;
      rig.leftLegPivot.rotation.x = stride * 0.48;
      rig.rightLegPivot.rotation.x = -stride * 0.48;
      rig.leftKneePivot.rotation.x = Math.max(0, -stride) * 0.45;
      rig.rightKneePivot.rotation.x = Math.max(0, stride) * 0.45;
      rig.leftArmPivot.rotation.x = -stride * 0.34;
      rig.rightArmPivot.rotation.x = stride * 0.3;
      rig.leftElbowPivot.rotation.x = -0.22 - Math.max(0, stride) * 0.25;
      rig.rightElbowPivot.rotation.x = -0.24 - Math.max(0, -stride) * 0.22;
      rig.torso.rotation.x = 0.06;
      rig.torso.rotation.y = stride * 0.06;
      break;
    }

    case 'sprint': {
      const phase = globalTimeSec * 11.2;
      const stride = Math.sin(phase);
      const bob = Math.abs(Math.cos(phase)) * 0.06;
      rig.pelvis.position.y = 0.81 + bob;
      rig.leftLegPivot.rotation.x = stride * 0.78;
      rig.rightLegPivot.rotation.x = -stride * 0.78;
      rig.leftKneePivot.rotation.x = Math.max(0, -stride) * 0.92 + 0.14;
      rig.rightKneePivot.rotation.x = Math.max(0, stride) * 0.92 + 0.14;
      rig.leftArmPivot.rotation.x = -stride * 0.72;
      rig.rightArmPivot.rotation.x = stride * 0.6;
      rig.leftElbowPivot.rotation.x = -1.05;
      rig.rightElbowPivot.rotation.x = -0.95;
      rig.torso.rotation.x = 0.22;
      rig.torso.rotation.y = stride * 0.1;
      rig.head.rotation.x = -0.14;
      break;
    }

    case 'raise_prop': {
      const breathe = Math.sin(globalTimeSec * 2.2) * 0.014;
      rig.pelvis.position.y = 0.84 + breathe;
      rig.rightArmPivot.rotation.x = -0.92 + Math.sin(globalTimeSec * 2.4) * 0.05;
      rig.rightArmPivot.rotation.z = -0.12;
      rig.rightElbowPivot.rotation.x = -0.58;
      rig.leftArmPivot.rotation.x = 0.14;
      rig.leftElbowPivot.rotation.x = -0.28;
      rig.head.rotation.y = Math.sin(globalTimeSec * 1.4) * 0.16;
      break;
    }

    case 'gesture': {
      const g = Math.sin(globalTimeSec * 4.2);
      const g2 = Math.cos(globalTimeSec * 3.1);
      rig.pelvis.position.y = 0.84 + Math.sin(globalTimeSec * 2.1) * 0.014;
      rig.leftArmPivot.rotation.x = -0.45 + g * 0.24;
      rig.leftArmPivot.rotation.z = 0.26 + g2 * 0.08;
      rig.leftElbowPivot.rotation.x = -0.65 - g * 0.2;
      rig.rightArmPivot.rotation.x = -0.38 - g * 0.22;
      rig.rightArmPivot.rotation.z = -0.22;
      rig.rightElbowPivot.rotation.x = -0.55 + g2 * 0.18;
      rig.torso.rotation.y = g2 * 0.09;
      rig.head.rotation.y = g * 0.12;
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
      const breathe = Math.sin(globalTimeSec * 2.0) * 0.012;
      rig.pelvis.position.y = 0.84 + breathe;
      rig.head.rotation.y = Math.sin(globalTimeSec * 1.15) * 0.1;
      rig.leftArmPivot.rotation.z = 0.07;
      rig.rightArmPivot.rotation.z = -0.07;
      rig.leftElbowPivot.rotation.x = -0.16;
      rig.rightElbowPivot.rotation.x = -0.16;
      break;
    }
  }

  rig.root.rotation.y = facing;
}
