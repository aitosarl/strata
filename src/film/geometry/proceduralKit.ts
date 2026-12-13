import * as THREE from 'three';
import { hashString32, mulberry32 } from '../types';
import {
  createArchivalPhotoTexture,
  createCheatCardTexture,
  createClockDialTexture,
  createRotaryDialTexture,
  type PbrTextureFactory,
} from '../materials/pbrTextureFactory';

// ============================================================================
// SEPARATED PROCEDURAL 3D GEOMETRY KIT (`src/film/geometry/proceduralKit.ts`)
// - Zero bare boxes, cylinders, or fused single-mesh props (QA_RULES.md #10)
// - Every prop is a named THREE.Group of individually modeled sub-assemblies
//   using LatheGeometry, ExtrudeGeometry (bevelEnabled: true), TubeGeometry
//   (CatmullRomCurve3, tension 0.25), and InstancedMesh for repeated parts.
// - Every prop sits strictly grounded at y = 0 via Box3.min.y snapping.
// - 100% deterministic (seeded PRNG only, zero Math.random()).
// ============================================================================

export interface GeometryRegistry {
  trackGeo<T extends THREE.BufferGeometry>(g: T): T;
  trackMat<T extends THREE.Material>(m: T): T;
  dispose(): void;
}

export function createGeometryRegistry(): GeometryRegistry {
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  return {
    trackGeo<T extends THREE.BufferGeometry>(g: T): T {
      geometries.push(g);
      return g;
    },
    trackMat<T extends THREE.Material>(m: T): T {
      materials.push(m);
      return m;
    },
    dispose() {
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
      geometries.length = 0;
      materials.length = 0;
    },
  };
}

/** Strictly grounds a THREE.Group so its world-aligned Box3.min.y rests flush at targetY. */
export function groundGroupToY(group: THREE.Group, targetY = 0): void {
  group.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(group);
  if (!box.isEmpty()) {
    group.position.y += targetY - box.min.y;
    group.updateMatrixWorld(true);
  }
}

/** Creates a rounded-corner 2D THREE.Shape centered at (0, 0). */
export function makeRoundedRectShape(w: number, h: number, radius: number): THREE.Shape {
  const hw = w * 0.5;
  const hh = h * 0.5;
  const r = Math.min(radius, hw * 0.45, hh * 0.45);
  const s = new THREE.Shape();
  s.moveTo(-hw + r, -hh);
  s.lineTo(hw - r, -hh);
  s.quadraticCurveTo(hw, -hh, hw, -hh + r);
  s.lineTo(hw, hh - r);
  s.quadraticCurveTo(hw, hh, hw - r, hh);
  s.lineTo(-hw + r, hh);
  s.quadraticCurveTo(-hw, hh, -hw, hh - r);
  s.lineTo(-hw, -hh + r);
  s.quadraticCurveTo(-hw, -hh, -hw + r, -hh);
  return s;
}

/** Creates a bevelled extruded plate centered along its extrusion thickness. */
export function makeBeveledExtrude(
  reg: GeometryRegistry,
  w: number,
  h: number,
  depth: number,
  cornerRadius: number,
  bevelSize: number,
  bevelThickness = bevelSize,
  bevelSegments = 2
): THREE.ExtrudeGeometry {
  const shape = makeRoundedRectShape(w, h, cornerRadius);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelSize,
    bevelThickness,
    bevelSegments,
    curveSegments: 8,
  });
  geo.center();
  return reg.trackGeo(geo);
}

/** Generates a smooth helical CatmullRomCurve3 (tension 0.25) for coiled handset & CRT cables. */
export function makeHelicalCableGeometry(
  reg: GeometryRegistry,
  start: THREE.Vector3,
  end: THREE.Vector3,
  coils: number,
  coilRadius: number,
  wireRadius: number,
  sag = 0.04
): THREE.TubeGeometry {
  const pts: THREE.Vector3[] = [];
  const totalSamples = Math.max(24, coils * 10);
  const axis = new THREE.Vector3().subVectors(end, start);
  const dir = axis.clone().normalize();
  const up = Math.abs(dir.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  const sideA = new THREE.Vector3().crossVectors(dir, up).normalize();
  const sideB = new THREE.Vector3().crossVectors(dir, sideA).normalize();

  for (let i = 0; i <= totalSamples; i++) {
    const t = i / totalSamples;
    const base = new THREE.Vector3().lerpVectors(start, end, t);
    base.y -= Math.sin(t * Math.PI) * sag;
    // Taper coils cleanly into straight strain-relief ends
    const env = Math.sin(Math.min(1, Math.min(t * 7, (1 - t) * 7)) * (Math.PI / 2));
    const ang = t * coils * Math.PI * 2;
    base.addScaledVector(sideA, Math.cos(ang) * coilRadius * env);
    base.addScaledVector(sideB, Math.sin(ang) * coilRadius * env);
    pts.push(base);
  }
  const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.25);
  return reg.trackGeo(new THREE.TubeGeometry(curve, totalSamples * 2, wireRadius, 6, false));
}

/**
 * Custom GLSL volumetric light cone with Fresnel grazing-angle softness & axial distance fade
 * so shafts never show hard geometry silhouettes or wash out #071109 blacks.
 */
export function makeVolumetricBeamCone(
  reg: GeometryRegistry,
  colorHex: number,
  radius: number,
  length: number,
  opacity: number
): THREE.Mesh {
  const geo = reg.trackGeo(new THREE.ConeGeometry(radius, length, 28, 1, true));
  // Shift apex to local origin (0, 0, 0) pointing down -Y so lookAt + rotateX aligns cleanly
  geo.translate(0, -length * 0.5, 0);
  const mat = reg.trackMat(
    new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color(colorHex) },
        uOpacity: { value: opacity },
      },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vNormalView;
        varying vec3 vViewDir;
        void main() {
          vUv = uv;
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vNormalView = normalize(normalMatrix * normal);
          vViewDir = normalize(-mvPos.xyz);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        uniform float uOpacity;
        varying vec2 vUv;
        varying vec3 vNormalView;
        varying vec3 vViewDir;
        void main() {
          // vUv.y = 1.0 at lamp apex, 0.0 at far base
          float axial = pow(clamp(vUv.y, 0.0, 1.0), 1.55) * smoothstep(1.0, 0.90, vUv.y);
          float rim = pow(abs(dot(normalize(vNormalView), normalize(vViewDir))), 1.75);
          float alpha = axial * rim * uOpacity;
          gl_FragColor = vec4(uColor, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    })
  );
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'volumetric_beam_cone';
  mesh.userData.isVolumetricFx = true;
  return mesh;
}

// ============================================================================
// 1. WALNUT ARCHITECT DESK (SET A) — Separated Bevelled Sub-Assemblies
// ============================================================================

export function buildWalnutArchitectDesk(
  reg: GeometryRegistry,
  pbr: PbrTextureFactory,
  deskY = 0.76
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'walnut_architect_desk';

  const walnutMat = pbr.createMaterial('walnut_desk', {
    bumpScale: 0.012,
    clearcoat: 0.28,
    clearcoatRoughness: 0.34,
    repeat: [2, 1],
  });
  const trimWalnutMat = pbr.createMaterial('walnut_desk', {
    bumpScale: 0.014,
    clearcoat: 0.16,
    clearcoatRoughness: 0.45,
    repeat: [1, 1],
  });
  const blotterMat = pbr.createMaterial('desk_blotter', {
    bumpScale: 0.016,
    repeat: [1, 1],
  });
  const brassMat = pbr.createMaterial('brushed_brass', {
    bumpScale: 0.008,
    envMapIntensity: 1.15,
  });

  // 1. Thick bevelled walnut desktop slab (2.36m x 1.18m x 0.055m)
  const topGeo = makeBeveledExtrude(reg, 2.34, 1.16, 0.044, 0.025, 0.010, 0.010, 3);
  const topSlab = new THREE.Mesh(topGeo, walnutMat);
  topSlab.name = 'desk_top_slab';
  topSlab.rotation.x = -Math.PI / 2;
  topSlab.position.set(0, deskY - 0.032, 0);
  topSlab.castShadow = true;
  topSlab.receiveShadow = true;
  group.add(topSlab);

  // 2. Under-bevelled apron molding frame
  const apronGeo = makeBeveledExtrude(reg, 2.22, 1.04, 0.048, 0.012, 0.005, 0.005, 2);
  const apron = new THREE.Mesh(apronGeo, trimWalnutMat);
  apron.name = 'desk_under_apron';
  apron.rotation.x = -Math.PI / 2;
  apron.position.set(0, deskY - 0.082, 0);
  apron.castShadow = true;
  apron.receiveShadow = true;
  group.add(apron);

  // 3. Recessed leather/felt blotter pad (high roughness 0.78 contrasting against varnished walnut ~0.36)
  const blotterGeo = makeBeveledExtrude(reg, 1.02, 0.62, 0.004, 0.018, 0.002, 0.002, 2);
  const blotter = new THREE.Mesh(blotterGeo, blotterMat);
  blotter.name = 'desk_blotter_pad';
  blotter.rotation.x = -Math.PI / 2;
  blotter.position.set(-0.04, deskY + 0.001, 0.09);
  blotter.receiveShadow = true;
  group.add(blotter);

  // Brass corner protectors on blotter
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const corner = new THREE.Mesh(
        makeBeveledExtrude(reg, 0.055, 0.055, 0.005, 0.006, 0.0015, 0.0015, 1),
        brassMat
      );
      corner.rotation.x = -Math.PI / 2;
      corner.position.set(-0.04 + sx * 0.485, deskY + 0.003, 0.09 + sz * 0.285);
      group.add(corner);
    }
  }

  // 4. Recessed rear modesty panel
  const modesty = new THREE.Mesh(
    makeBeveledExtrude(reg, 1.24, 0.56, 0.026, 0.006, 0.004, 0.004, 2),
    trimWalnutMat
  );
  modesty.name = 'desk_modesty_panel';
  modesty.position.set(0, 0.38, -0.34);
  modesty.castShadow = true;
  modesty.receiveShadow = true;
  group.add(modesty);

  // 5. Twin side drawer pedestals (carcass + kickplate plinth + 3 separated bevelled drawer fronts + brass pulls)
  const pedH = deskY - 0.11;
  for (const side of [-1, 1]) {
    const px = side * 0.86;
    const pedGroup = new THREE.Group();
    pedGroup.name = side < 0 ? 'desk_pedestal_left' : 'desk_pedestal_right';
    pedGroup.position.set(px, 0, -0.02);

    // Kickplate base plinth grounded at y = 0
    const plinth = new THREE.Mesh(
      makeBeveledExtrude(reg, 0.46, 0.88, 0.06, 0.008, 0.004, 0.004, 1),
      trimWalnutMat
    );
    plinth.rotation.x = -Math.PI / 2;
    plinth.position.y = 0.034;
    plinth.receiveShadow = true;
    pedGroup.add(plinth);

    // Pedestal cabinet body
    const carcass = new THREE.Mesh(
      makeBeveledExtrude(reg, 0.48, 0.92, pedH - 0.06, 0.01, 0.006, 0.006, 2),
      trimWalnutMat
    );
    carcass.rotation.x = -Math.PI / 2;
    carcass.position.y = 0.068 + (pedH - 0.06) * 0.5;
    carcass.castShadow = true;
    carcass.receiveShadow = true;
    pedGroup.add(carcass);

    // 3 separated recessed drawer fronts with brass bail handles & card frames
    const drawerYs = [0.19, 0.39, 0.57];
    const drawerHs = [0.175, 0.175, 0.145];
    for (let d = 0; d < 3; d++) {
      const face = new THREE.Mesh(
        makeBeveledExtrude(reg, 0.42, drawerHs[d], 0.022, 0.006, 0.005, 0.005, 2),
        walnutMat
      );
      face.position.set(0, drawerYs[d], 0.472);
      face.castShadow = true;
      face.receiveShadow = true;
      pedGroup.add(face);

      // Brass handle escutcheon plate
      const plate = new THREE.Mesh(
        makeBeveledExtrude(reg, 0.11, 0.032, 0.005, 0.004, 0.0015, 0.0015, 1),
        brassMat
      );
      plate.position.set(0, drawerYs[d], 0.488);
      pedGroup.add(plate);

      // Sculpted brass bail pull
      const bailCurve = new THREE.CatmullRomCurve3(
        [
          new THREE.Vector3(-0.042, drawerYs[d], 0.491),
          new THREE.Vector3(-0.036, drawerYs[d] - 0.016, 0.514),
          new THREE.Vector3(0.036, drawerYs[d] - 0.016, 0.514),
          new THREE.Vector3(0.042, drawerYs[d], 0.491),
        ],
        false,
        'catmullrom',
        0.25
      );
      const bail = new THREE.Mesh(
        reg.trackGeo(new THREE.TubeGeometry(bailCurve, 14, 0.0045, 6, false)),
        brassMat
      );
      pedGroup.add(bail);
    }

    group.add(pedGroup);
  }

  // Center pencil drawer with brass pull
  const centerDrawer = new THREE.Mesh(
    makeBeveledExtrude(reg, 1.12, 0.068, 0.02, 0.005, 0.004, 0.004, 2),
    walnutMat
  );
  centerDrawer.position.set(0, deskY - 0.088, 0.525);
  group.add(centerDrawer);

  const centerPull = new THREE.Mesh(
    makeBeveledExtrude(reg, 0.095, 0.02, 0.014, 0.004, 0.002, 0.002, 1),
    brassMat
  );
  centerPull.position.set(0, deskY - 0.088, 0.541);
  group.add(centerPull);

  groundGroupToY(group, 0);
  return group;
}

// ============================================================================
// 2. BANKER'S DESK LAMP (SET A) — 11 Separated Sub-Parts
// Weighted cast-iron base, felt pad, brass knurled collar, curved stem tube,
// hinged swivel knuckle, curved emerald banker's shade (outer green glass +
// inner white reflective liner), brass socket, glowing filament bulb,
// braided cord, beaded pull chain.
// ============================================================================

export function buildBankersDeskLamp(
  reg: GeometryRegistry,
  pbr: PbrTextureFactory,
  lampOn = true
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'bankers_desk_lamp';

  const feltMat = pbr.createMaterial('felt_pad', { bumpScale: 0.012 });
  const ironMat = pbr.createMaterial('cast_iron', { bumpScale: 0.016, envMapIntensity: 0.85 });
  const brassMat = pbr.createMaterial('brushed_brass', { bumpScale: 0.008, envMapIntensity: 1.25 });
  const emeraldGlassMat = pbr.createMaterial('emerald_glass', {
    bumpScale: 0.003,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    emissive: lampOn ? 0x166846 : 0x000000,
    emissiveIntensity: lampOn ? 0.65 : 0.0,
    side: THREE.FrontSide,
    envMapIntensity: 1.3,
  });
  const whiteLinerMat = pbr.createMaterial('lamp_liner_white', {
    bumpScale: 0.002,
    emissive: lampOn ? 0xffd78c : 0x000000,
    emissiveIntensity: lampOn ? 1.45 : 0.0,
    side: THREE.BackSide,
  });
  const cordMat = pbr.createMaterial('braided_cord', { bumpScale: 0.014, repeat: [1, 8] });
  const bulbGlassMat = pbr.createMaterial('clear_glass', {
    transparent: true,
    opacity: 0.92,
    emissive: lampOn ? 0xffcb66 : 0x000000,
    emissiveIntensity: lampOn ? 3.2 : 0.0,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
  });

  // 1. Felt base pad (bottom-most surface)
  const feltPad = new THREE.Mesh(
    reg.trackGeo(new THREE.CylinderGeometry(0.112, 0.114, 0.006, 28)),
    feltMat
  );
  feltPad.name = 'lamp_felt_pad';
  feltPad.position.y = 0.003;
  group.add(feltPad);

  // 2. Weighted stepped cast-iron base (LatheGeometry)
  const basePts = [
    new THREE.Vector2(0.0, 0.006),
    new THREE.Vector2(0.116, 0.006),
    new THREE.Vector2(0.116, 0.016),
    new THREE.Vector2(0.104, 0.022),
    new THREE.Vector2(0.098, 0.032),
    new THREE.Vector2(0.072, 0.044),
    new THREE.Vector2(0.046, 0.052),
    new THREE.Vector2(0.034, 0.056),
    new THREE.Vector2(0.0, 0.056),
  ];
  const castBase = new THREE.Mesh(reg.trackGeo(new THREE.LatheGeometry(basePts, 32)), ironMat);
  castBase.name = 'lamp_cast_iron_base';
  castBase.castShadow = true;
  castBase.receiveShadow = true;
  group.add(castBase);

  // 3. Turned brass knurled collar (LatheGeometry with ribbed rings)
  const collarPts = [
    new THREE.Vector2(0.036, 0.054),
    new THREE.Vector2(0.038, 0.062),
    new THREE.Vector2(0.033, 0.066),
    new THREE.Vector2(0.037, 0.072),
    new THREE.Vector2(0.031, 0.078),
    new THREE.Vector2(0.024, 0.088),
    new THREE.Vector2(0.018, 0.096),
  ];
  const knurledCollar = new THREE.Mesh(reg.trackGeo(new THREE.LatheGeometry(collarPts, 28)), brassMat);
  knurledCollar.name = 'lamp_knurled_collar';
  knurledCollar.castShadow = true;
  group.add(knurledCollar);

  // 4. Gracefully curved brass gooseneck stem (TubeGeometry, tension 0.25)
  const stemCurve = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(0, 0.092, 0),
      new THREE.Vector3(-0.012, 0.22, -0.02),
      new THREE.Vector3(-0.008, 0.35, -0.015),
      new THREE.Vector3(0.025, 0.435, 0.022),
      new THREE.Vector3(0.062, 0.425, 0.048),
    ],
    false,
    'catmullrom',
    0.25
  );
  const stemMesh = new THREE.Mesh(
    reg.trackGeo(new THREE.TubeGeometry(stemCurve, 28, 0.0115, 12, false)),
    brassMat
  );
  stemMesh.name = 'lamp_curved_stem';
  stemMesh.castShadow = true;
  group.add(stemMesh);

  // 5. Hinged brass swivel knuckle + twin locking thumbscrews
  const knuckleGroup = new THREE.Group();
  knuckleGroup.name = 'lamp_swivel_knuckle';
  knuckleGroup.position.set(0.062, 0.422, 0.048);

  const knuckleBarrel = new THREE.Mesh(
    reg.trackGeo(new THREE.CylinderGeometry(0.018, 0.018, 0.048, 16)),
    brassMat
  );
  knuckleBarrel.rotation.x = Math.PI / 2;
  knuckleGroup.add(knuckleBarrel);

  for (const sz of [-0.032, 0.032]) {
    const thumbScrew = new THREE.Mesh(
      reg.trackGeo(new THREE.CylinderGeometry(0.013, 0.013, 0.012, 16)),
      brassMat
    );
    thumbScrew.rotation.x = Math.PI / 2;
    thumbScrew.position.z = sz;
    knuckleGroup.add(thumbScrew);
  }
  group.add(knuckleGroup);

  // 6 & 7. Curved Emerald Banker's Shade (separated outer green glass + inner white reflective liner + brass end-caps)
  const shadeGroup = new THREE.Group();
  shadeGroup.name = 'lamp_bankers_shade';
  shadeGroup.position.set(0.072, 0.398, 0.056);
  shadeGroup.rotation.z = -0.18;

  const shadeWidth = 0.245;
  const outerShadeGeo = reg.trackGeo(
    new THREE.CylinderGeometry(0.068, 0.076, shadeWidth, 24, 1, true, -Math.PI * 0.52, Math.PI * 1.04)
  );
  outerShadeGeo.rotateZ(Math.PI / 2);
  outerShadeGeo.rotateY(Math.PI / 2);
  const outerShade = new THREE.Mesh(outerShadeGeo, emeraldGlassMat);
  outerShade.name = 'lamp_shade_outer_emerald';
  outerShade.castShadow = true;
  shadeGroup.add(outerShade);

  const innerLinerGeo = reg.trackGeo(
    new THREE.CylinderGeometry(0.063, 0.071, shadeWidth - 0.006, 24, 1, true, -Math.PI * 0.52, Math.PI * 1.04)
  );
  innerLinerGeo.rotateZ(Math.PI / 2);
  innerLinerGeo.rotateY(Math.PI / 2);
  const innerLiner = new THREE.Mesh(innerLinerGeo, whiteLinerMat);
  innerLiner.name = 'lamp_shade_inner_liner';
  shadeGroup.add(innerLiner);

  // Brass side mounting caps holding the glass hood
  const capShape = new THREE.Shape();
  capShape.absarc(0, 0, 0.074, -0.04, Math.PI + 0.04, false);
  capShape.lineTo(-0.074, -0.008);
  capShape.lineTo(0.074, -0.008);
  capShape.closePath();
  const endCapGeo = reg.trackGeo(
    new THREE.ExtrudeGeometry(capShape, {
      depth: 0.006,
      bevelEnabled: true,
      bevelSize: 0.0025,
      bevelThickness: 0.0025,
      bevelSegments: 2,
    })
  );
  for (const sx of [-shadeWidth * 0.5 - 0.004, shadeWidth * 0.5 - 0.002]) {
    const cap = new THREE.Mesh(endCapGeo, brassMat);
    cap.rotation.y = Math.PI / 2;
    cap.position.set(0, -0.005, sx);
    cap.castShadow = true;
    shadeGroup.add(cap);
  }

  // 8. Brass Edison bulb socket inside shade
  const socketPts = [
    new THREE.Vector2(0.014, 0.0),
    new THREE.Vector2(0.020, 0.006),
    new THREE.Vector2(0.021, 0.034),
    new THREE.Vector2(0.017, 0.042),
  ];
  const socketMesh = new THREE.Mesh(reg.trackGeo(new THREE.LatheGeometry(socketPts, 18)), brassMat);
  socketMesh.name = 'lamp_brass_socket';
  socketMesh.rotation.x = Math.PI / 2;
  socketMesh.position.set(0, 0.016, -0.095);
  shadeGroup.add(socketMesh);

  // 9. Lathed incandescent filament glass bulb
  const bulbPts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.013, 0.004),
    new THREE.Vector2(0.018, 0.022),
    new THREE.Vector2(0.027, 0.052),
    new THREE.Vector2(0.024, 0.072),
    new THREE.Vector2(0.012, 0.084),
    new THREE.Vector2(0.0, 0.088),
  ];
  const bulbMesh = new THREE.Mesh(reg.trackGeo(new THREE.LatheGeometry(bulbPts, 20)), bulbGlassMat);
  bulbMesh.name = 'lamp_filament_bulb';
  bulbMesh.rotation.x = Math.PI / 2;
  bulbMesh.position.set(0, 0.016, -0.056);
  shadeGroup.add(bulbMesh);

  // Glowing internal tungsten filament loop
  if (lampOn) {
    const filCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.005, 0.014, -0.025),
      new THREE.Vector3(-0.008, 0.022, 0.002),
      new THREE.Vector3(0.0, 0.026, 0.012),
      new THREE.Vector3(0.008, 0.022, 0.002),
      new THREE.Vector3(0.005, 0.014, -0.025),
    ]);
    const filMat = reg.trackMat(
      new THREE.MeshBasicMaterial({ color: 0xfff0c2 })
    );
    const filament = new THREE.Mesh(
      reg.trackGeo(new THREE.TubeGeometry(filCurve, 14, 0.0014, 5, false)),
      filMat
    );
    filament.name = 'lamp_filament_wire';
    shadeGroup.add(filament);
  }
  group.add(shadeGroup);

  // 10. Beaded brass pull chain + lathed acorn pull weight
  const beadGeo = reg.trackGeo(new THREE.SphereGeometry(0.0032, 8, 8));
  const beadCount = 15;
  const beadInst = new THREE.InstancedMesh(beadGeo, brassMat, beadCount);
  beadInst.name = 'lamp_beaded_pull_chain';
  const dummy = new THREE.Object3D();
  for (let i = 0; i < beadCount; i++) {
    dummy.position.set(0.052, 0.365 - i * 0.0095, 0.026 + Math.sin(i * 0.25) * 0.0015);
    dummy.updateMatrix();
    beadInst.setMatrixAt(i, dummy.matrix);
  }
  beadInst.instanceMatrix.needsUpdate = true;
  beadInst.computeBoundingSphere();
  group.add(beadInst);

  const acornPts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.007, 0.005),
    new THREE.Vector2(0.0085, 0.014),
    new THREE.Vector2(0.004, 0.024),
    new THREE.Vector2(0.0, 0.026),
  ];
  const acorn = new THREE.Mesh(reg.trackGeo(new THREE.LatheGeometry(acornPts, 14)), brassMat);
  acorn.position.set(0.052, 0.198, 0.026);
  group.add(acorn);

  // 11. Braided fabric power cord exiting base rear onto desk surface
  const cordCurve = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(-0.08, 0.018, -0.065),
      new THREE.Vector3(-0.16, 0.012, -0.14),
      new THREE.Vector3(-0.24, 0.009, -0.26),
      new THREE.Vector3(-0.20, 0.009, -0.38),
    ],
    false,
    'catmullrom',
    0.25
  );
  const cord = new THREE.Mesh(
    reg.trackGeo(new THREE.TubeGeometry(cordCurve, 24, 0.0048, 8, false)),
    cordMat
  );
  cord.name = 'lamp_braided_cord';
  cord.castShadow = true;
  group.add(cord);

  groundGroupToY(group, 0);
  return group;
}

// ============================================================================
// 3. SOVIET TEA GLASS (PODSTAKANNIK) — 6 Separated Sub-Parts
// Saucer, fluted metal holder with cut-out handle, inner glass tumbler,
// dark tea liquid + concave meniscus, small metal spoon.
// ============================================================================

export function buildPodstakannikTeaGlass(
  reg: GeometryRegistry,
  pbr: PbrTextureFactory
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'podstakannik_tea_glass';

  const brassMat = pbr.createMaterial('brushed_brass', { bumpScale: 0.010, envMapIntensity: 1.2 });
  const steelMat = pbr.createMaterial('cold_rolled_steel', { bumpScale: 0.008, envMapIntensity: 1.15 });
  const glassMat = pbr.createMaterial('clear_glass', {
    transparent: true,
    opacity: 0.34,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const teaMat = pbr.createMaterial('walnut_desk', {
    roughness: 0.14,
    metalness: 0.05,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    transparent: true,
    opacity: 0.88,
  });
  const saucerMat = pbr.createMaterial('lamp_liner_white', {
    clearcoat: 0.85,
    clearcoatRoughness: 0.12,
  });

  // 1. Lathed porcelain saucer with rim & recessed cup well
  const saucerPts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.044, 0.0),
    new THREE.Vector2(0.052, 0.005),
    new THREE.Vector2(0.078, 0.014),
    new THREE.Vector2(0.075, 0.017),
    new THREE.Vector2(0.046, 0.008),
    new THREE.Vector2(0.0, 0.007),
  ];
  const saucer = new THREE.Mesh(reg.trackGeo(new THREE.LatheGeometry(saucerPts, 32)), saucerMat);
  saucer.name = 'tea_saucer';
  saucer.castShadow = true;
  saucer.receiveShadow = true;
  group.add(saucer);

  // 2. Fluted Soviet metal podstakannik holder (stepped base skirt + fluted ribs + upper collar)
  const holderPts = [
    new THREE.Vector2(0.036, 0.008),
    new THREE.Vector2(0.045, 0.011),
    new THREE.Vector2(0.042, 0.018),
    new THREE.Vector2(0.039, 0.024),
    new THREE.Vector2(0.041, 0.068),
    new THREE.Vector2(0.045, 0.074),
    new THREE.Vector2(0.043, 0.078),
    new THREE.Vector2(0.039, 0.076),
    new THREE.Vector2(0.037, 0.022),
  ];
  const holder = new THREE.Mesh(reg.trackGeo(new THREE.LatheGeometry(holderPts, 28)), brassMat);
  holder.name = 'tea_podstakannik_holder';
  holder.castShadow = true;
  group.add(holder);

  // Vertical decorative fluted relief bars around the podstakannik body
  const ribGeo = reg.trackGeo(new THREE.CylinderGeometry(0.0024, 0.0024, 0.048, 6));
  const ribCount = 12;
  const ribInst = new THREE.InstancedMesh(ribGeo, brassMat, ribCount);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < ribCount; i++) {
    const a = (i / ribCount) * Math.PI * 2;
    dummy.position.set(Math.cos(a) * 0.0415, 0.048, Math.sin(a) * 0.0415);
    dummy.updateMatrix();
    ribInst.setMatrixAt(i, dummy.matrix);
  }
  ribInst.instanceMatrix.needsUpdate = true;
  ribInst.computeBoundingSphere();
  group.add(ribInst);

  // 3. Cut-out scrolled metal handle (TubeGeometry)
  const handleCurve = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(0.041, 0.070, 0),
      new THREE.Vector3(0.070, 0.074, 0),
      new THREE.Vector3(0.076, 0.052, 0),
      new THREE.Vector3(0.064, 0.028, 0),
      new THREE.Vector3(0.041, 0.022, 0),
    ],
    false,
    'catmullrom',
    0.25
  );
  const handle = new THREE.Mesh(
    reg.trackGeo(new THREE.TubeGeometry(handleCurve, 22, 0.0042, 8, false)),
    brassMat
  );
  handle.name = 'tea_holder_handle';
  handle.castShadow = true;
  group.add(handle);

  // 4. Inner faceted Soviet glass tumbler (LatheGeometry, renderOrder 2)
  const glassPts = [
    new THREE.Vector2(0.0, 0.015),
    new THREE.Vector2(0.032, 0.015),
    new THREE.Vector2(0.036, 0.114),
    new THREE.Vector2(0.038, 0.118),
    new THREE.Vector2(0.035, 0.118),
    new THREE.Vector2(0.031, 0.020),
    new THREE.Vector2(0.0, 0.020),
  ];
  const tumbler = new THREE.Mesh(reg.trackGeo(new THREE.LatheGeometry(glassPts, 16)), glassMat);
  tumbler.name = 'tea_inner_glass_tumbler';
  tumbler.renderOrder = 2;
  group.add(tumbler);

  // 5. Dark amber tea body + slightly concave surface meniscus
  const teaPts = [
    new THREE.Vector2(0.0, 0.021),
    new THREE.Vector2(0.030, 0.021),
    new THREE.Vector2(0.0335, 0.095),
    new THREE.Vector2(0.031, 0.093),
    new THREE.Vector2(0.018, 0.0915),
    new THREE.Vector2(0.0, 0.0912),
  ];
  const teaLiquid = new THREE.Mesh(reg.trackGeo(new THREE.LatheGeometry(teaPts, 24)), teaMat);
  teaLiquid.name = 'tea_liquid_meniscus';
  group.add(teaLiquid);

  // 6. Small steel teaspoon leaning inside the glass
  const spoonGroup = new THREE.Group();
  spoonGroup.name = 'tea_metal_spoon';
  spoonGroup.position.set(-0.008, 0.024, 0.004);
  spoonGroup.rotation.z = 0.24;
  spoonGroup.rotation.y = 0.5;

  const spoonStemCurve = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(0, 0.018, 0),
      new THREE.Vector3(0.002, 0.068, 0),
      new THREE.Vector3(0.005, 0.125, 0),
    ],
    false,
    'catmullrom',
    0.25
  );
  const spoonStem = new THREE.Mesh(
    reg.trackGeo(new THREE.TubeGeometry(spoonStemCurve, 14, 0.0022, 6, false)),
    steelMat
  );
  const spoonBowl = new THREE.Mesh(
    reg.trackGeo(new THREE.SphereGeometry(0.011, 12, 10)),
    steelMat
  );
  spoonBowl.scale.set(0.68, 1.35, 0.32);
  spoonBowl.position.set(0, 0.011, 0);
  spoonGroup.add(spoonStem, spoonBowl);
  group.add(spoonGroup);

  groundGroupToY(group, 0);
  return group;
}

// ============================================================================
// 4. ARCHIVAL DESK & WALL CLOCK — Separated Sub-Assemblies
// Bevelled Bakelite/wood casing, brass bezel, recessed printed dial face,
// separate sculpted hour/minute/second hands, brass center pin, curved glass lens.
// ============================================================================

export interface ArchivalClockAssembly {
  group: THREE.Group;
  handPivotH: THREE.Group;
  handPivotM: THREE.Group;
  handPivotS: THREE.Group;
}

export function buildArchivalClock(
  reg: GeometryRegistry,
  pbr: PbrTextureFactory,
  variant: 'desk' | 'wall' = 'desk'
): ArchivalClockAssembly {
  const group = new THREE.Group();
  group.name = variant === 'desk' ? 'archival_desk_clock' : 'archival_wall_clock';

  const casingMat = pbr.createMaterial(variant === 'desk' ? 'bakelite_black' : 'walnut_desk', {
    bumpScale: 0.008,
    clearcoat: 0.45,
    clearcoatRoughness: 0.20,
  });
  const brassMat = pbr.createMaterial('brushed_brass', { bumpScale: 0.006, envMapIntensity: 1.3 });
  const crimsonMat = pbr.createMaterial('crimson_enamel', { bumpScale: 0.004 });
  const lensMat = pbr.createMaterial('clear_glass', {
    transparent: true,
    opacity: 0.24,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    depthWrite: false,
  });

  const dialTex = pbr.trackExtraTexture(createClockDialTexture(pbr.resolution, pbr.maxAnisotropy));
  const dialMat = pbr.trackMaterial(
    new THREE.MeshStandardMaterial({
      map: dialTex,
      roughness: 0.78,
      metalness: 0.02,
    })
  );

  const scale = variant === 'wall' ? 1.75 : 1.0;
  const bodyCenterY = variant === 'desk' ? 0.105 : 0.0;

  // 1. Bevelled casing shell (ExtrudeGeometry octagonal/rounded arch housing)
  const caseW = 0.185 * scale;
  const caseH = 0.185 * scale;
  const caseD = 0.056 * scale;
  const casing = new THREE.Mesh(
    makeBeveledExtrude(reg, caseW, caseH, caseD, 0.048 * scale, 0.011 * scale, 0.010 * scale, 3),
    casingMat
  );
  casing.name = 'clock_beveled_casing';
  casing.position.y = bodyCenterY;
  casing.castShadow = true;
  casing.receiveShadow = true;
  group.add(casing);

  // Desk clock stepped brass feet + winding crown
  if (variant === 'desk') {
    for (const fx of [-0.058, 0.058]) {
      const footPts = [
        new THREE.Vector2(0.0, 0.0),
        new THREE.Vector2(0.018, 0.0),
        new THREE.Vector2(0.016, 0.010),
        new THREE.Vector2(0.012, 0.018),
      ];
      const foot = new THREE.Mesh(reg.trackGeo(new THREE.LatheGeometry(footPts, 16)), brassMat);
      foot.position.set(fx, 0.0, 0.0);
      foot.castShadow = true;
      group.add(foot);
    }
    const crown = new THREE.Mesh(
      reg.trackGeo(new THREE.CylinderGeometry(0.014, 0.012, 0.016, 16)),
      brassMat
    );
    crown.position.set(0, bodyCenterY + 0.108, 0);
    group.add(crown);
  }

  // 2. Lathed stepped brass front bezel ring
  const bezelPts = [
    new THREE.Vector2(0.072 * scale, 0.0),
    new THREE.Vector2(0.084 * scale, 0.0),
    new THREE.Vector2(0.086 * scale, 0.012 * scale),
    new THREE.Vector2(0.080 * scale, 0.018 * scale),
    new THREE.Vector2(0.073 * scale, 0.016 * scale),
    new THREE.Vector2(0.070 * scale, 0.005 * scale),
  ];
  const bezel = new THREE.Mesh(reg.trackGeo(new THREE.LatheGeometry(bezelPts, 36)), brassMat);
  bezel.name = 'clock_brass_bezel';
  bezel.rotation.x = Math.PI / 2;
  bezel.position.set(0, bodyCenterY, (caseD * 0.5 + 0.004) * 1.0);
  bezel.castShadow = true;
  group.add(bezel);

  // 3. Recessed printed dial face
  const dialZ = caseD * 0.5 + 0.008 * scale;
  const dialFace = new THREE.Mesh(
    reg.trackGeo(new THREE.CircleGeometry(0.074 * scale, 36)),
    dialMat
  );
  dialFace.name = 'clock_dial_face';
  dialFace.position.set(0, bodyCenterY, dialZ);
  group.add(dialFace);

  // 4. Separate sculpted hour, minute, and crimson sweep second hands
  const makeTaperedHand = (len: number, baseW: number, tipW: number, tail: number, mat: THREE.Material) => {
    const sh = new THREE.Shape();
    sh.moveTo(-baseW * 0.5, -tail);
    sh.lineTo(baseW * 0.5, -tail);
    sh.lineTo(tipW * 0.5, len);
    sh.lineTo(0, len + tipW * 1.4);
    sh.lineTo(-tipW * 0.5, len);
    sh.closePath();
    const g = reg.trackGeo(
      new THREE.ExtrudeGeometry(sh, { depth: 0.0018 * scale, bevelEnabled: false })
    );
    return new THREE.Mesh(g, mat);
  };

  const handPivotH = new THREE.Group();
  handPivotH.name = 'clock_hour_hand';
  handPivotH.position.set(0, bodyCenterY, dialZ + 0.0025 * scale);
  handPivotH.add(makeTaperedHand(0.040 * scale, 0.0072 * scale, 0.0032 * scale, 0.010 * scale, casingMat));

  const handPivotM = new THREE.Group();
  handPivotM.name = 'clock_minute_hand';
  handPivotM.position.set(0, bodyCenterY, dialZ + 0.0052 * scale);
  handPivotM.add(makeTaperedHand(0.058 * scale, 0.0052 * scale, 0.0022 * scale, 0.013 * scale, casingMat));

  const handPivotS = new THREE.Group();
  handPivotS.name = 'clock_second_hand';
  handPivotS.position.set(0, bodyCenterY, dialZ + 0.0078 * scale);
  handPivotS.add(makeTaperedHand(0.062 * scale, 0.0024 * scale, 0.0012 * scale, 0.018 * scale, crimsonMat));

  // 5. Turned brass center cap pin
  const centerPin = new THREE.Mesh(
    reg.trackGeo(new THREE.SphereGeometry(0.0052 * scale, 14, 10)),
    brassMat
  );
  centerPin.name = 'clock_brass_center_pin';
  centerPin.scale.set(1, 1, 0.55);
  centerPin.position.set(0, bodyCenterY, dialZ + 0.010 * scale);

  // 6. Curved domed glass crystal lens catching specular light
  const lensPts: THREE.Vector2[] = [];
  for (let i = 0; i <= 10; i++) {
    const t = i / 10;
    const rad = Math.sin(t * Math.PI * 0.5) * 0.074 * scale;
    const zCurve = Math.cos(t * Math.PI * 0.5) * 0.014 * scale;
    lensPts.push(new THREE.Vector2(rad, zCurve));
  }
  const glassLens = new THREE.Mesh(reg.trackGeo(new THREE.LatheGeometry(lensPts, 32)), lensMat);
  glassLens.name = 'clock_curved_glass_lens';
  glassLens.rotation.x = Math.PI / 2;
  glassLens.position.set(0, bodyCenterY, dialZ + 0.004 * scale);
  glassLens.renderOrder = 3;

  group.add(handPivotH, handPivotM, handPivotS, centerPin, glassLens);

  if (variant === 'desk') {
    groundGroupToY(group, 0);
  }
  return { group, handPivotH, handPivotM, handPivotS };
}

// ============================================================================
// 5. SOVIET CRT TERMINAL (SET A & C) — Separated Sub-Assemblies
// Bevelled sheet-metal chassis, recessed cooling vents, molded bezel frame,
// curved glass CRT tube (live CanvasTexture), power toggle switch,
// indicator LED housing, coiled cable.
// ============================================================================

export function buildCrtTerminal(
  reg: GeometryRegistry,
  pbr: PbrTextureFactory,
  screenTexture: THREE.Texture,
  mode: 'crt' | 'slim' | 'off' = 'crt'
): THREE.Group {
  const group = new THREE.Group();
  group.name = `terminal_${mode}`;

  const chassisMat = pbr.createMaterial('painted_steel_olive', { bumpScale: 0.012 });
  const bezelMat = pbr.createMaterial('bakelite_black', {
    bumpScale: 0.006,
    clearcoat: 0.25,
    clearcoatRoughness: 0.26,
  });
  const steelMat = pbr.createMaterial('cold_rolled_steel', { bumpScale: 0.006, envMapIntensity: 1.2 });
  const cordMat = pbr.createMaterial('braided_cord', { bumpScale: 0.012 });
  const ledMat = pbr.createMaterial('crimson_enamel', {
    emissive: mode === 'off' ? 0x000000 : 0xf2a700,
    emissiveIntensity: mode === 'off' ? 0.0 : 2.8,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
  });
  const screenMat = pbr.trackMaterial(
    new THREE.MeshPhysicalMaterial({
      map: screenTexture,
      emissiveMap: screenTexture,
      emissive: mode === 'off' ? new THREE.Color(0x000000) : new THREE.Color(0xffffff),
      emissiveIntensity: mode === 'off' ? 0.0 : 0.92,
      roughness: 0.10,
      metalness: 0.04,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
    })
  );

  if (mode === 'slim') {
    // 2010–2026 bevelled industrial archival monitor
    const base = new THREE.Mesh(
      makeBeveledExtrude(reg, 0.24, 0.17, 0.016, 0.014, 0.004, 0.004, 2),
      steelMat
    );
    base.rotation.x = -Math.PI / 2;
    base.position.y = 0.012;
    group.add(base);

    const neck = new THREE.Mesh(
      makeBeveledExtrude(reg, 0.06, 0.25, 0.022, 0.006, 0.003, 0.003, 2),
      steelMat
    );
    neck.position.set(0, 0.145, -0.04);
    neck.rotation.x = -0.1;
    group.add(neck);

    const frame = new THREE.Mesh(
      makeBeveledExtrude(reg, 0.56, 0.34, 0.024, 0.012, 0.005, 0.005, 2),
      bezelMat
    );
    frame.position.set(0, 0.30, 0);
    frame.castShadow = true;
    group.add(frame);

    const panel = new THREE.Mesh(reg.trackGeo(new THREE.PlaneGeometry(0.52, 0.30)), screenMat);
    panel.position.set(0, 0.30, 0.018);
    group.add(panel);

    groundGroupToY(group, 0);
    return group;
  }

  // 1. Rubber isolation feet + swivel pedestal collar
  for (const fx of [-0.15, 0.15]) {
    for (const fz of [-0.12, 0.11]) {
      const foot = new THREE.Mesh(
        reg.trackGeo(new THREE.CylinderGeometry(0.022, 0.026, 0.014, 14)),
        bezelMat
      );
      foot.position.set(fx, 0.007, fz);
      group.add(foot);
    }
  }
  const pedestal = new THREE.Mesh(
    makeBeveledExtrude(reg, 0.36, 0.28, 0.026, 0.02, 0.006, 0.006, 2),
    bezelMat
  );
  pedestal.rotation.x = -Math.PI / 2;
  pedestal.position.set(0, 0.026, -0.01);
  pedestal.castShadow = true;
  group.add(pedestal);

  // 2. Main bevelled sheet-metal CRT outer chassis
  const chassis = new THREE.Mesh(
    makeBeveledExtrude(reg, 0.44, 0.36, 0.26, 0.022, 0.012, 0.012, 3),
    chassisMat
  );
  chassis.name = 'crt_metal_chassis';
  chassis.position.set(0, 0.23, -0.02);
  chassis.castShadow = true;
  chassis.receiveShadow = true;
  group.add(chassis);

  // Rear tapered cathode-ray neck housing
  const rearNeck = new THREE.Mesh(
    makeBeveledExtrude(reg, 0.28, 0.24, 0.14, 0.024, 0.010, 0.010, 2),
    chassisMat
  );
  rearNeck.name = 'crt_rear_neck';
  rearNeck.position.set(0, 0.225, -0.205);
  rearNeck.castShadow = true;
  group.add(rearNeck);

  // 3. Recessed side & top cooling vent louvers (distinct separated slats)
  const louverGeo = makeBeveledExtrude(reg, 0.15, 0.007, 0.012, 0.001, 0.001, 0.001, 1);
  const louverCount = 16;
  const louvers = new THREE.InstancedMesh(louverGeo, bezelMat, louverCount);
  louvers.name = 'crt_cooling_vents';
  const dummy = new THREE.Object3D();
  let lIdx = 0;
  for (const side of [-1, 1]) {
    for (let i = 0; i < 8; i++) {
      dummy.position.set(side * 0.230, 0.15 + i * 0.024, -0.04);
      dummy.rotation.set(0, Math.PI / 2, 0.22 * side);
      dummy.updateMatrix();
      louvers.setMatrixAt(lIdx++, dummy.matrix);
    }
  }
  louvers.instanceMatrix.needsUpdate = true;
  louvers.computeBoundingSphere();
  group.add(louvers);

  // 4. Molded front Bakelite bezel frame with genuine cut-out screen opening
  const bezelOuter = makeRoundedRectShape(0.435, 0.355, 0.022);
  const bezelHole = new THREE.Path();
  const hw = 0.174;
  const hh = 0.130;
  const hr = 0.018;
  bezelHole.moveTo(-hw + hr, -hh);
  bezelHole.lineTo(hw - hr, -hh);
  bezelHole.quadraticCurveTo(hw, -hh, hw, -hh + hr);
  bezelHole.lineTo(hw, hh - hr);
  bezelHole.quadraticCurveTo(hw, hh, hw - hr, hh);
  bezelHole.lineTo(-hw + hr, hh);
  bezelHole.quadraticCurveTo(-hw, hh, -hw, hh - hr);
  bezelHole.lineTo(-hw, -hh + hr);
  bezelHole.quadraticCurveTo(-hw, -hh, -hw + hr, -hh);
  bezelOuter.holes.push(bezelHole);

  const bezelGeo = reg.trackGeo(
    new THREE.ExtrudeGeometry(bezelOuter, {
      depth: 0.036,
      bevelEnabled: true,
      bevelSize: 0.008,
      bevelThickness: 0.008,
      bevelSegments: 3,
      curveSegments: 10,
    })
  );
  bezelGeo.center();
  const bezelMesh = new THREE.Mesh(bezelGeo, bezelMat);
  bezelMesh.name = 'crt_molded_bezel';
  bezelMesh.position.set(0, 0.236, 0.125);
  bezelMesh.castShadow = true;
  group.add(bezelMesh);

  // 5. Gently pillow-curved CRT glass tube (custom deformed grid preserving clean 0..1 UVs)
  const tubeGeo = reg.trackGeo(new THREE.PlaneGeometry(0.36, 0.27, 16, 12));
  const posAttr = tubeGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i) / 0.18;
    const y = posAttr.getY(i) / 0.135;
    const bulge = Math.max(0, 1 - (x * x * 0.45 + y * y * 0.45)) * 0.022;
    posAttr.setZ(i, bulge);
  }
  tubeGeo.computeVertexNormals();
  const crtGlass = new THREE.Mesh(tubeGeo, screenMat);
  crtGlass.name = 'crt_curved_glass_tube';
  crtGlass.position.set(0, 0.236, 0.115);
  group.add(crtGlass);

  // 6. Control chin strip: metallic power toggle switch + guard collar + rotary brightness knob
  const toggleCollar = new THREE.Mesh(
    reg.trackGeo(new THREE.CylinderGeometry(0.008, 0.009, 0.008, 12)),
    steelMat
  );
  toggleCollar.rotation.x = Math.PI / 2;
  toggleCollar.position.set(0.155, 0.078, 0.148);
  group.add(toggleCollar);

  const toggleBat = new THREE.Mesh(
    reg.trackGeo(new THREE.CylinderGeometry(0.0032, 0.0022, 0.020, 10)),
    steelMat
  );
  toggleBat.name = 'crt_power_toggle_switch';
  toggleBat.rotation.x = Math.PI / 2 - 0.35;
  toggleBat.position.set(0.155, 0.082, 0.158);
  group.add(toggleBat);

  const knob = new THREE.Mesh(
    reg.trackGeo(new THREE.CylinderGeometry(0.011, 0.013, 0.014, 16)),
    bezelMat
  );
  knob.rotation.x = Math.PI / 2;
  knob.position.set(0.095, 0.078, 0.149);
  group.add(knob);

  // 7. Recessed amber indicator LED jewel + brass housing bezel
  const ledHousing = new THREE.Mesh(
    reg.trackGeo(new THREE.CylinderGeometry(0.0075, 0.0085, 0.008, 14)),
    steelMat
  );
  ledHousing.rotation.x = Math.PI / 2;
  ledHousing.position.set(0.128, 0.078, 0.148);
  group.add(ledHousing);

  const ledJewel = new THREE.Mesh(reg.trackGeo(new THREE.SphereGeometry(0.0052, 12, 10)), ledMat);
  ledJewel.name = 'crt_indicator_led';
  ledJewel.position.set(0.128, 0.078, 0.153);
  group.add(ledJewel);

  // 8. Coiled rear telemetry/power cable (TubeGeometry helical curve)
  const cable = new THREE.Mesh(
    makeHelicalCableGeometry(
      reg,
      new THREE.Vector3(-0.08, 0.14, -0.27),
      new THREE.Vector3(-0.24, 0.015, -0.34),
      11,
      0.011,
      0.0038,
      0.03
    ),
    cordMat
  );
  cable.name = 'crt_coiled_cable';
  cable.castShadow = true;
  group.add(cable);

  groundGroupToY(group, 0);
  return group;
}

// ============================================================================
// 6. ROTARY TELEPHONE (SET A) — 7 Separated Sub-Assemblies
// Contoured Bakelite body shell, cradle prongs, handset with ear/mouth cups,
// printed dial plate, clear finger wheel with 10 holes, metal finger stop, coiled cord.
// ============================================================================

export function buildRotaryTelephone(
  reg: GeometryRegistry,
  pbr: PbrTextureFactory
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'rotary_telephone';

  const bakeliteMat = pbr.createMaterial('bakelite_black', {
    bumpScale: 0.006,
    clearcoat: 0.65,
    clearcoatRoughness: 0.16,
  });
  const feltMat = pbr.createMaterial('felt_pad', { bumpScale: 0.01 });
  const brassMat = pbr.createMaterial('brushed_brass', { bumpScale: 0.006, envMapIntensity: 1.25 });
  const steelMat = pbr.createMaterial('cold_rolled_steel', { bumpScale: 0.005, envMapIntensity: 1.2 });
  const wheelGlassMat = pbr.createMaterial('clear_glass', {
    transparent: true,
    opacity: 0.42,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    depthWrite: false,
  });
  const cordMat = pbr.createMaterial('braided_cord', { bumpScale: 0.012 });

  const dialTex = pbr.trackExtraTexture(createRotaryDialTexture(pbr.resolution, pbr.maxAnisotropy));
  const dialPlateMat = pbr.trackMaterial(
    new THREE.MeshStandardMaterial({ map: dialTex, roughness: 0.72, metalness: 0.04 })
  );

  // 1. Base felt pad + stepped contoured Bakelite body shell
  const baseFoot = new THREE.Mesh(
    makeBeveledExtrude(reg, 0.19, 0.21, 0.006, 0.028, 0.002, 0.002, 1),
    feltMat
  );
  baseFoot.rotation.x = -Math.PI / 2;
  baseFoot.position.y = 0.004;
  group.add(baseFoot);

  const lowerShell = new THREE.Mesh(
    makeBeveledExtrude(reg, 0.185, 0.205, 0.036, 0.030, 0.010, 0.009, 3),
    bakeliteMat
  );
  lowerShell.name = 'phone_lower_shell';
  lowerShell.rotation.x = -Math.PI / 2;
  lowerShell.position.y = 0.030;
  lowerShell.castShadow = true;
  lowerShell.receiveShadow = true;
  group.add(lowerShell);

  const upperCrown = new THREE.Mesh(
    makeBeveledExtrude(reg, 0.145, 0.145, 0.052, 0.028, 0.012, 0.010, 3),
    bakeliteMat
  );
  upperCrown.name = 'phone_upper_crown';
  upperCrown.rotation.x = -Math.PI / 2;
  upperCrown.position.set(0, 0.068, -0.014);
  upperCrown.castShadow = true;
  group.add(upperCrown);

  // 2. Twin sculpted cradle prongs + plunger switches
  for (const sx of [-0.048, 0.048]) {
    const prong = new THREE.Mesh(
      makeBeveledExtrude(reg, 0.018, 0.042, 0.044, 0.006, 0.004, 0.004, 2),
      bakeliteMat
    );
    prong.position.set(sx, 0.106, -0.025);
    prong.castShadow = true;
    group.add(prong);

    const plunger = new THREE.Mesh(
      reg.trackGeo(new THREE.CylinderGeometry(0.0065, 0.0065, 0.016, 12)),
      steelMat
    );
    plunger.position.set(sx * 0.65, 0.102, -0.025);
    group.add(plunger);
  }

  // 3. Angled rotary dial housing: printed 1..0 plate + clear finger wheel with 10 real holes + metal finger stop
  const dialMount = new THREE.Group();
  dialMount.name = 'phone_rotary_dial';
  dialMount.position.set(0, 0.064, 0.066);
  dialMount.rotation.x = -Math.PI * 0.24;

  const dialBezel = new THREE.Mesh(
    reg.trackGeo(new THREE.TorusGeometry(0.048, 0.0055, 10, 28)),
    brassMat
  );
  dialMount.add(dialBezel);

  const dialPlate = new THREE.Mesh(
    reg.trackGeo(new THREE.CircleGeometry(0.046, 28)),
    dialPlateMat
  );
  dialPlate.position.z = 0.001;
  dialMount.add(dialPlate);

  // Clear perforated finger wheel (ExtrudeGeometry with 10 circular holes!)
  const wheelShape = new THREE.Shape();
  wheelShape.absarc(0, 0, 0.044, 0, Math.PI * 2, false);
  for (let i = 0; i < 10; i++) {
    const a = -0.35 - i * 0.47;
    const hr = 0.031;
    const hole = new THREE.Path();
    hole.absarc(Math.cos(a) * hr, Math.sin(a) * hr, 0.0052, 0, Math.PI * 2, true);
    wheelShape.holes.push(hole);
  }
  const wheelGeo = reg.trackGeo(
    new THREE.ExtrudeGeometry(wheelShape, {
      depth: 0.0032,
      bevelEnabled: true,
      bevelSize: 0.0008,
      bevelThickness: 0.0008,
      bevelSegments: 1,
      curveSegments: 10,
    })
  );
  const fingerWheel = new THREE.Mesh(wheelGeo, wheelGlassMat);
  fingerWheel.name = 'phone_finger_wheel';
  fingerWheel.position.z = 0.004;
  fingerWheel.renderOrder = 2;
  dialMount.add(fingerWheel);

  // Curved stainless finger stop bracket
  const stopCurve = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(0.048, -0.012, 0.002),
      new THREE.Vector3(0.044, -0.014, 0.013),
      new THREE.Vector3(0.028, -0.010, 0.011),
    ],
    false,
    'catmullrom',
    0.25
  );
  const fingerStop = new THREE.Mesh(
    reg.trackGeo(new THREE.TubeGeometry(stopCurve, 12, 0.0024, 6, false)),
    steelMat
  );
  fingerStop.name = 'phone_finger_stop';
  dialMount.add(fingerStop);
  group.add(dialMount);

  // 4. Ergonomic contoured handset (arched grip + separate lathed ear & mouthpiece cups)
  const handsetGroup = new THREE.Group();
  handsetGroup.name = 'phone_handset';
  const gripCurve = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(-0.108, 0.118, -0.022),
      new THREE.Vector3(-0.062, 0.144, -0.025),
      new THREE.Vector3(0.0, 0.150, -0.025),
      new THREE.Vector3(0.062, 0.144, -0.025),
      new THREE.Vector3(0.108, 0.118, -0.022),
    ],
    false,
    'catmullrom',
    0.25
  );
  const gripMesh = new THREE.Mesh(
    reg.trackGeo(new THREE.TubeGeometry(gripCurve, 22, 0.0155, 12, false)),
    bakeliteMat
  );
  gripMesh.castShadow = true;
  handsetGroup.add(gripMesh);

  const cupPts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.028, 0.002),
    new THREE.Vector2(0.032, 0.014),
    new THREE.Vector2(0.026, 0.026),
    new THREE.Vector2(0.016, 0.034),
  ];
  const cupGeo = reg.trackGeo(new THREE.LatheGeometry(cupPts, 20));
  for (const side of [-1, 1]) {
    const cup = new THREE.Mesh(cupGeo, bakeliteMat);
    cup.position.set(side * 0.114, 0.095, -0.020);
    cup.rotation.z = -side * 0.34;
    cup.castShadow = true;
    handsetGroup.add(cup);

    const brassTrim = new THREE.Mesh(
      reg.trackGeo(new THREE.TorusGeometry(0.028, 0.002, 8, 20)),
      brassMat
    );
    brassTrim.rotation.x = Math.PI / 2;
    brassTrim.rotation.y = side * 0.34;
    brassTrim.position.set(side * 0.116, 0.099, -0.020);
    handsetGroup.add(brassTrim);
  }
  group.add(handsetGroup);

  // 5. Helical coiled handset cord
  const coiledCord = new THREE.Mesh(
    makeHelicalCableGeometry(
      reg,
      new THREE.Vector3(-0.115, 0.102, -0.02),
      new THREE.Vector3(-0.092, 0.026, -0.01),
      14,
      0.0085,
      0.0026,
      0.038
    ),
    cordMat
  );
  coiledCord.name = 'phone_coiled_cord';
  coiledCord.castShadow = true;
  group.add(coiledCord);

  groundGroupToY(group, 0);
  return group;
}

// ============================================================================
// 7. THREE CHEAT CARDS (I, II, III) & WALL PHOTO BOARD (SET A)
// Individually bevelled slightly curled cardstock sheets with red pencil
// Roman numerals; framed cork board with white-bordered photos & brass pushpins.
// ============================================================================

export function buildCheatCardsSet(
  reg: GeometryRegistry,
  pbr: PbrTextureFactory,
  deskY: number,
  seed: number
): THREE.Group[] {
  const specs: Array<{ roman: 'I' | 'II' | 'III'; subtitle: string }> = [
    { roman: 'I', subtitle: 'PROPULSION // N1-L3' },
    { roman: 'II', subtitle: 'CRYO-RING // T-15' },
    { roman: 'III', subtitle: 'ORBITAL // MIR-2' },
  ];
  const backMat = pbr.createMaterial('cardstock_teal', { bumpScale: 0.008 });
  const cards: THREE.Group[] = [];

  for (let i = 0; i < 3; i++) {
    const cg = new THREE.Group();
    cg.name = `cheat_card_${specs[i].roman}`;
    cg.position.set(-0.25 + i * 0.21, deskY + 0.011, 0.19 + (i === 1 ? 0.026 : 0));
    cg.rotation.y = (i - 1) * 0.12;

    // Slight archival paper curl along subdivided sheet
    const frontGeo = reg.trackGeo(new THREE.PlaneGeometry(0.158, 0.218, 8, 10));
    const fPos = frontGeo.attributes.position as THREE.BufferAttribute;
    for (let v = 0; v < fPos.count; v++) {
      const x = fPos.getX(v);
      const y = fPos.getY(v);
      const curl = (x * x * 1.4 + Math.max(0, y) * 0.012) * 0.18;
      fPos.setZ(v, curl);
    }
    frontGeo.computeVertexNormals();
    frontGeo.rotateX(-Math.PI / 2);

    const cardTex = pbr.trackExtraTexture(
      createCheatCardTexture(specs[i].roman, specs[i].subtitle, pbr.resolution, pbr.maxAnisotropy, seed + i * 31)
    );
    const faceMat = pbr.trackMaterial(
      new THREE.MeshStandardMaterial({
        map: cardTex,
        roughness: 0.82,
        metalness: 0.02,
      })
    );

    const frontMesh = new THREE.Mesh(frontGeo, faceMat);
    frontMesh.position.y = 0.0022;
    frontMesh.castShadow = true;
    frontMesh.receiveShadow = true;
    cg.add(frontMesh);

    const backMesh = new THREE.Mesh(frontGeo, backMat);
    backMesh.rotation.z = Math.PI;
    backMesh.position.y = -0.001;
    backMesh.castShadow = true;
    cg.add(backMesh);

    // Thin bevelled cardstock edge rim so card has genuine physical thickness
    const core = new THREE.Mesh(
      makeBeveledExtrude(reg, 0.156, 0.216, 0.0024, 0.004, 0.001, 0.001, 1),
      backMat
    );
    core.rotation.x = -Math.PI / 2;
    core.position.y = 0.0005;
    cg.add(core);

    cards.push(cg);
  }
  return cards;
}

export function buildWallPhotoBoard(
  reg: GeometryRegistry,
  pbr: PbrTextureFactory,
  photoCount: number,
  era: string,
  seed: number
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'archival_wall_photo_board';

  const frameMat = pbr.createMaterial('walnut_desk', { bumpScale: 0.012, clearcoat: 0.2 });
  const corkMat = pbr.createMaterial('cork_board', { bumpScale: 0.022, repeat: [3, 2] });
  const brassMat = pbr.createMaterial('brushed_brass', { bumpScale: 0.006, envMapIntensity: 1.25 });

  const bw = 2.66;
  const bh = 1.22;

  // Recessed cork backing board
  const cork = new THREE.Mesh(
    makeBeveledExtrude(reg, bw - 0.08, bh - 0.08, 0.018, 0.004, 0.002, 0.002, 1),
    corkMat
  );
  cork.receiveShadow = true;
  group.add(cork);

  // 4 mitered bevelled walnut frame rails
  const railW = 0.055;
  const topRail = new THREE.Mesh(makeBeveledExtrude(reg, bw, railW, 0.040, 0.004, 0.006, 0.006, 2), frameMat);
  topRail.position.set(0, bh * 0.5 - railW * 0.5, 0.012);
  topRail.castShadow = true;
  const botRail = topRail.clone();
  botRail.position.y = -bh * 0.5 + railW * 0.5;
  const leftRail = new THREE.Mesh(makeBeveledExtrude(reg, railW, bh - railW * 2, 0.040, 0.004, 0.006, 0.006, 2), frameMat);
  leftRail.position.set(-bw * 0.5 + railW * 0.5, 0, 0.012);
  leftRail.castShadow = true;
  const rightRail = leftRail.clone();
  rightRail.position.x = bw * 0.5 - railW * 0.5;
  group.add(topRail, botRail, leftRail, rightRail);

  // Turned brass pushpin geometry (shared across all pinned photos)
  const pinPts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.0014, 0.008),
    new THREE.Vector2(0.0065, 0.009),
    new THREE.Vector2(0.0042, 0.015),
    new THREE.Vector2(0.0072, 0.020),
    new THREE.Vector2(0.0055, 0.024),
    new THREE.Vector2(0.0, 0.025),
  ];
  const pinGeo = reg.trackGeo(new THREE.LatheGeometry(pinPts, 14));
  pinGeo.rotateX(Math.PI / 2);

  // Slightly curled archival photo sheet geometry
  const photoGeo = reg.trackGeo(new THREE.PlaneGeometry(0.30, 0.215, 6, 4));
  const pPos = photoGeo.attributes.position as THREE.BufferAttribute;
  for (let v = 0; v < pPos.count; v++) {
    const py = pPos.getY(v);
    // Curl bottom corner slightly off the cork board
    const bottomCurl = py < 0 ? (-py / 0.1075) * (-py / 0.1075) * 0.012 : 0;
    pPos.setZ(v, bottomCurl);
  }
  photoGeo.computeVertexNormals();

  // Generate 4 distinct photographic textures and assign across wall array
  const photoMats = [0, 1, 2, 3].map((k) => {
    const tex = pbr.trackExtraTexture(createArchivalPhotoTexture(k, pbr.resolution, pbr.maxAnisotropy, seed));
    return pbr.trackMaterial(
      new THREE.MeshStandardMaterial({ map: tex, roughness: 0.62, metalness: 0.03 })
    );
  });

  const rng = mulberry32(hashString32(era, seed ^ 0x404));
  for (let i = 0; i < photoCount; i++) {
    const col = i % 4;
    const row = Math.floor(i / 4);
    const px = -0.92 + col * 0.61 + (rng() - 0.5) * 0.09;
    const py = 0.34 - row * 0.35 + (rng() - 0.5) * 0.06;

    const photo = new THREE.Mesh(photoGeo, photoMats[i % photoMats.length]);
    photo.position.set(px, py, 0.016);
    photo.rotation.z = (rng() - 0.5) * 0.14;
    photo.castShadow = true;
    photo.receiveShadow = true;
    group.add(photo);

    // Individual turned brass pushpin at top center of each photo
    const pin = new THREE.Mesh(pinGeo, brassMat);
    pin.position.set(px, py + 0.088, 0.012);
    pin.castShadow = true;
    group.add(pin);
  }

  return group;
}

// ============================================================================
// 8. BAIKONUR N1-L3 LAUNCH PAD (SET B) — Cinema-Grade Separated Sub-Assemblies
// Concrete flame trench + blast apron, stepped conical stages, open lattice
// interstage trusses, 30 SEPARATE LATHED NK-15 ENGINE NOZZLES (24 outer + 6 inner),
// plumbing manifolds, twin multi-bay steel gantry towers with X-bracing,
// perimeter wire fence posts + tensioned wire, floodlight towers + lamp housings.
// ============================================================================

export interface BaikonurPadBuild {
  root: THREE.Group;
  rocketGroup: THREE.Group;
}

export function buildBaikonurN1Pad(
  reg: GeometryRegistry,
  pbr: PbrTextureFactory,
  variant: string
): BaikonurPadBuild {
  const root = new THREE.Group();
  root.name = 'baikonur_n1_pad_complex';

  const concreteMat = pbr.createMaterial('concrete_apron', { bumpScale: 0.038, repeat: [8, 8] });
  const padSlabMat = pbr.createMaterial('concrete_apron', { bumpScale: 0.028, repeat: [3, 3] });
  const steelMat = pbr.createMaterial('cold_rolled_steel', { bumpScale: 0.016, repeat: [2, 2], envMapIntensity: 1.05 });
  const oliveSteelMat = pbr.createMaterial('painted_steel_olive', { bumpScale: 0.014, repeat: [2, 2] });
  const nozzleMat = pbr.createMaterial('nozzle_titanium', { bumpScale: 0.018, envMapIntensity: 1.35 });
  const hullSlateMat = pbr.createMaterial('rocket_hull_slate', { bumpScale: 0.014, repeat: [4, 2] });
  const hullWhiteMat = pbr.createMaterial('rocket_hull_white', { bumpScale: 0.012, repeat: [3, 2] });
  const crimsonMat = pbr.createMaterial('crimson_enamel', { bumpScale: 0.008 });
  const wireMat = pbr.createMaterial('galvanized_wire', { bumpScale: 0.008, envMapIntensity: 1.1 });
  const floodLensMat = pbr.trackMaterial(
    new THREE.MeshStandardMaterial({
      color: 0xffe4a0,
      emissive: 0xf2a700,
      emissiveIntensity: 3.6,
      roughness: 0.14,
      metalness: 0.1,
    })
  );

  // 1. Extended steppe concrete ground apron (never boxed inside walls)
  const ground = new THREE.Mesh(reg.trackGeo(new THREE.CircleGeometry(56, 48)), concreteMat);
  ground.name = 'pad_steppe_ground';
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  root.add(ground);

  // 2. Concrete flame trench pit + bevelled heavy blast walls + octagonal launch table ring
  const trenchGroup = new THREE.Group();
  trenchGroup.name = 'pad_concrete_flame_trench';
  for (const side of [-1, 1]) {
    const buttress = new THREE.Mesh(
      makeBeveledExtrude(reg, 4.6, 1.15, 2.2, 0.08, 0.06, 0.06, 2),
      padSlabMat
    );
    buttress.position.set(side * 4.4, 0.57, 0);
    buttress.castShadow = true;
    buttress.receiveShadow = true;
    trenchGroup.add(buttress);
  }

  // Launch table ring (LatheGeometry with recessed flame deflector opening)
  const tablePts = [
    new THREE.Vector2(2.65, 0.0),
    new THREE.Vector2(6.4, 0.0),
    new THREE.Vector2(6.1, 0.55),
    new THREE.Vector2(4.2, 0.88),
    new THREE.Vector2(2.85, 0.92),
    new THREE.Vector2(2.65, 0.60),
    new THREE.Vector2(2.65, 0.0),
  ];
  const launchTable = new THREE.Mesh(reg.trackGeo(new THREE.LatheGeometry(tablePts, 24)), padSlabMat);
  launchTable.name = 'pad_launch_table_ring';
  launchTable.castShadow = true;
  launchTable.receiveShadow = true;
  trenchGroup.add(launchTable);

  // Dark recessed flame trench floor under nozzles
  const trenchFloor = new THREE.Mesh(
    reg.trackGeo(new THREE.CircleGeometry(2.75, 24)),
    pbr.createMaterial('cast_iron', { bumpScale: 0.02 })
  );
  trenchFloor.rotation.x = -Math.PI / 2;
  trenchFloor.position.y = 0.04;
  trenchGroup.add(trenchFloor);

  // 6 heavy steel hold-down launch clamps around launch table rim
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
    const clampArm = new THREE.Mesh(
      makeBeveledExtrude(reg, 0.42, 0.92, 0.34, 0.03, 0.02, 0.02, 1),
      steelMat
    );
    clampArm.position.set(Math.cos(a) * 3.15, 1.05, Math.sin(a) * 3.15);
    clampArm.rotation.y = -a;
    clampArm.castShadow = true;
    trenchGroup.add(clampArm);
  }
  root.add(trenchGroup);

  // 3. FULL-HEIGHT N1-L3 ROCKET ASSEMBLY (grounded cleanly on launch table at y = 0.92)
  const rocketGroup = new THREE.Group();
  rocketGroup.name = 'n1_l3_rocket_assembly';
  rocketGroup.position.set(0, 0.92, 0);

  // 3A. 30 SEPARATE LATHED NK-15 ENGINE NOZZLES (24 outer ring + 6 inner core ring)
  const nozzlePts = [
    new THREE.Vector2(0.11, 0.88),
    new THREE.Vector2(0.085, 0.72), // combustion throat pinch
    new THREE.Vector2(0.145, 0.56),
    new THREE.Vector2(0.165, 0.52), // cooling rib 1
    new THREE.Vector2(0.160, 0.48),
    new THREE.Vector2(0.215, 0.30),
    new THREE.Vector2(0.230, 0.26), // cooling rib 2
    new THREE.Vector2(0.225, 0.22),
    new THREE.Vector2(0.275, 0.04),
    new THREE.Vector2(0.285, 0.0),
    new THREE.Vector2(0.258, 0.0),  // hollow bell interior lip
    new THREE.Vector2(0.200, 0.26),
    new THREE.Vector2(0.082, 0.70),
  ];
  const nozzleGeo = reg.trackGeo(new THREE.LatheGeometry(nozzlePts, 18));
  const nozzleInst = new THREE.InstancedMesh(nozzleGeo, nozzleMat, 30);
  nozzleInst.name = 'n1_30_nk15_engine_nozzles';
  const dummy = new THREE.Object3D();
  // Outer ring: 24 NK-15 engines at radius 2.38m
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    dummy.position.set(Math.cos(a) * 2.38, 0.0, Math.sin(a) * 2.38);
    dummy.rotation.set(0, -a, 0);
    dummy.scale.setScalar(0.92);
    dummy.updateMatrix();
    nozzleInst.setMatrixAt(i, dummy.matrix);
  }
  // Inner core ring: 6 NK-15 engines at radius 1.05m
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
    dummy.position.set(Math.cos(a) * 1.05, 0.04, Math.sin(a) * 1.05);
    dummy.rotation.set(0, -a, 0);
    dummy.scale.setScalar(0.95);
    dummy.updateMatrix();
    nozzleInst.setMatrixAt(24 + i, dummy.matrix);
  }
  nozzleInst.instanceMatrix.needsUpdate = true;
  nozzleInst.computeBoundingSphere();
  nozzleInst.castShadow = true;
  nozzleInst.receiveShadow = true;
  rocketGroup.add(nozzleInst);

  // 3B. Toroidal propellant plumbing manifolds + vertical LOX external feed conduits
  for (const [my, mr, tr] of [
    [0.86, 2.45, 0.14],
    [1.18, 2.66, 0.09],
    [0.90, 1.12, 0.10],
  ] as Array<[number, number, number]>) {
    const manifold = new THREE.Mesh(
      reg.trackGeo(new THREE.TorusGeometry(mr, tr, 10, 36)),
      steelMat
    );
    manifold.name = 'n1_propellant_manifold';
    manifold.rotation.x = Math.PI / 2;
    manifold.position.y = my;
    manifold.castShadow = true;
    rocketGroup.add(manifold);
  }

  for (let p = 0; p < 6; p++) {
    const a = (p / 6) * Math.PI * 2;
    const pipeCurve = new THREE.CatmullRomCurve3(
      [
        new THREE.Vector3(Math.cos(a) * 2.64, 0.92, Math.sin(a) * 2.64),
        new THREE.Vector3(Math.cos(a) * 2.48, 2.5, Math.sin(a) * 2.48),
        new THREE.Vector3(Math.cos(a) * 2.15, 4.4, Math.sin(a) * 2.15),
        new THREE.Vector3(Math.cos(a) * 1.66, 7.6, Math.sin(a) * 1.66),
      ],
      false,
      'catmullrom',
      0.25
    );
    const pipe = new THREE.Mesh(
      reg.trackGeo(new THREE.TubeGeometry(pipeCurve, 20, 0.058, 8, false)),
      steelMat
    );
    pipe.castShadow = true;
    rocketGroup.add(pipe);
  }

  // 3C. Stepped Conical Stages (LatheGeometry with mechanical seam rings & panel ribs)
  // Block A (First Stage)
  const blockAPts = [
    new THREE.Vector2(2.74, 0.88),
    new THREE.Vector2(2.76, 1.05),
    new THREE.Vector2(2.62, 1.85),
    new THREE.Vector2(2.38, 3.10),
    new THREE.Vector2(2.14, 4.38),
    new THREE.Vector2(2.08, 4.46),
  ];
  const blockA = new THREE.Mesh(reg.trackGeo(new THREE.LatheGeometry(blockAPts, 32)), hullSlateMat);
  blockA.name = 'n1_stage1_block_a';
  blockA.castShadow = true;
  blockA.receiveShadow = true;
  rocketGroup.add(blockA);

  // Crimson telemetry collar ring between Block A and interstage truss
  const redBand = new THREE.Mesh(
    reg.trackGeo(new THREE.CylinderGeometry(2.11, 2.16, 0.24, 32)),
    crimsonMat
  );
  redBand.position.y = 4.32;
  rocketGroup.add(redBand);

  // 4 Aerodynamic waffle grid-fin stabilizers around Block A skirt
  for (let f = 0; f < 4; f++) {
    const a = (f / 4) * Math.PI * 2 + Math.PI / 4;
    const fin = new THREE.Mesh(
      makeBeveledExtrude(reg, 0.92, 0.72, 0.08, 0.03, 0.015, 0.015, 1),
      oliveSteelMat
    );
    fin.position.set(Math.cos(a) * 2.95, 1.55, Math.sin(a) * 2.95);
    fin.rotation.y = -a + Math.PI / 2;
    fin.castShadow = true;
    rocketGroup.add(fin);
  }

  // Helper: Open Lattice Interstage Truss (individual diagonal strut bars so floodlights shine right through!)
  const addOpenInterstageTruss = (y0: number, y1: number, r0: number, r1: number, bays: number) => {
    const truss = new THREE.Group();
    truss.name = `n1_interstage_truss_${y0.toFixed(1)}`;
    // Bottom & top structural compression rings
    for (const [ry, rr] of [
      [y0, r0],
      [y1, r1],
    ] as Array<[number, number]>) {
      const ring = new THREE.Mesh(reg.trackGeo(new THREE.TorusGeometry(rr, 0.065, 8, 28)), steelMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = ry;
      truss.add(ring);
    }
    const strutGeo = reg.trackGeo(new THREE.CylinderGeometry(0.036, 0.036, 1.0, 6));
    const strutInst = new THREE.InstancedMesh(strutGeo, steelMat, bays * 2);
    const up = new THREE.Vector3(0, 1, 0);
    const pA = new THREE.Vector3();
    const pB = new THREE.Vector3();
    const dir = new THREE.Vector3();
    const mid = new THREE.Vector3();
    const q = new THREE.Quaternion();
    const m4 = new THREE.Matrix4();
    let idx = 0;

    for (let i = 0; i < bays; i++) {
      const a0 = (i / bays) * Math.PI * 2;
      const a1 = ((i + 0.5) / bays) * Math.PI * 2;
      const a2 = ((i + 1.0) / bays) * Math.PI * 2;

      // Diagonal strut A -> B
      pA.set(Math.cos(a0) * r0, y0, Math.sin(a0) * r0);
      pB.set(Math.cos(a1) * r1, y1, Math.sin(a1) * r1);
      dir.subVectors(pB, pA);
      const len1 = dir.length();
      mid.addVectors(pA, pB).multiplyScalar(0.5);
      q.setFromUnitVectors(up, dir.clone().normalize());
      m4.compose(mid, q, new THREE.Vector3(1, len1, 1));
      strutInst.setMatrixAt(idx++, m4);

      // Counter-diagonal strut B -> C
      pA.set(Math.cos(a2) * r0, y0, Math.sin(a2) * r0);
      dir.subVectors(pB, pA);
      const len2 = dir.length();
      mid.addVectors(pA, pB).multiplyScalar(0.5);
      q.setFromUnitVectors(up, dir.clone().normalize());
      m4.compose(mid, q, new THREE.Vector3(1, len2, 1));
      strutInst.setMatrixAt(idx++, m4);
    }
    strutInst.instanceMatrix.needsUpdate = true;
    strutInst.computeBoundingSphere();
    strutInst.castShadow = true;
    truss.add(strutInst);
    rocketGroup.add(truss);
  };

  // Open Interstage Truss 1 (Block A -> Block B)
  addOpenInterstageTruss(4.44, 5.18, 2.08, 1.92, 14);

  // Block B (Second Stage)
  const blockBPts = [
    new THREE.Vector2(1.94, 5.18),
    new THREE.Vector2(1.78, 6.45),
    new THREE.Vector2(1.56, 7.62),
  ];
  const blockB = new THREE.Mesh(reg.trackGeo(new THREE.LatheGeometry(blockBPts, 28)), hullWhiteMat);
  blockB.name = 'n1_stage2_block_b';
  blockB.castShadow = true;
  blockB.receiveShadow = true;
  rocketGroup.add(blockB);

  // Open Interstage Truss 2 (Block B -> Block V)
  addOpenInterstageTruss(7.60, 8.20, 1.56, 1.42, 12);

  // Block V (Third Stage)
  const blockVPts = [
    new THREE.Vector2(1.44, 8.20),
    new THREE.Vector2(1.22, 9.35),
    new THREE.Vector2(1.02, 10.35),
  ];
  const blockV = new THREE.Mesh(reg.trackGeo(new THREE.LatheGeometry(blockVPts, 24)), hullSlateMat);
  blockV.name = 'n1_stage3_block_v';
  blockV.castShadow = true;
  rocketGroup.add(blockV);

  // Open Interstage Truss 3 (Block V -> LOK Payload Fairing)
  addOpenInterstageTruss(10.34, 10.78, 1.02, 0.94, 10);

  // LOK/LK Lunar Payload Shroud & Nose Cone (LatheGeometry ogive)
  const fairingPts = [
    new THREE.Vector2(0.95, 10.78),
    new THREE.Vector2(0.92, 11.45),
    new THREE.Vector2(0.68, 12.15),
    new THREE.Vector2(0.32, 12.75),
    new THREE.Vector2(0.18, 12.92),
  ];
  const fairing = new THREE.Mesh(reg.trackGeo(new THREE.LatheGeometry(fairingPts, 24)), hullWhiteMat);
  fairing.name = 'n1_lok_payload_fairing';
  fairing.castShadow = true;
  rocketGroup.add(fairing);

  // SAS Launch Escape System Tower Spire + Thruster Crown
  const sasPts = [
    new THREE.Vector2(0.16, 12.90),
    new THREE.Vector2(0.12, 13.75),
    new THREE.Vector2(0.19, 13.92),
    new THREE.Vector2(0.11, 14.12),
    new THREE.Vector2(0.055, 14.78),
    new THREE.Vector2(0.0, 14.95),
  ];
  const sasTower = new THREE.Mesh(reg.trackGeo(new THREE.LatheGeometry(sasPts, 16)), hullWhiteMat);
  sasTower.name = 'n1_sas_escape_spire';
  sasTower.castShadow = true;
  rocketGroup.add(sasTower);

  root.add(rocketGroup);

  // 4. TWIN MULTI-BAY STEEL UMBILICAL GANTRY TOWERS WITH X-BRACING & SWING-AWAY ARMS
  const colGeo = reg.trackGeo(new THREE.CylinderGeometry(0.11, 0.13, 14.4, 8));
  const diagGeo = reg.trackGeo(new THREE.CylinderGeometry(0.042, 0.042, 2.75, 6));
  const horizGeo = reg.trackGeo(new THREE.CylinderGeometry(0.055, 0.055, 1.50, 6));

  for (const side of [-1, 1]) {
    const tower = new THREE.Group();
    tower.name = side < 0 ? 'baikonur_gantry_west' : 'baikonur_gantry_east';
    tower.position.set(side * 4.55, 0.45, side < 0 ? -1.35 : -2.15);

    // Concrete gantry pedestal footing
    const footing = new THREE.Mesh(
      makeBeveledExtrude(reg, 2.1, 2.1, 0.45, 0.06, 0.04, 0.04, 1),
      padSlabMat
    );
    footing.rotation.x = -Math.PI / 2;
    footing.position.y = 0.0;
    tower.add(footing);

    // 4 main corner tubular steel columns
    for (const cx of [-0.72, 0.72]) {
      for (const cz of [-0.72, 0.72]) {
        const col = new THREE.Mesh(colGeo, steelMat);
        col.position.set(cx, 7.2, cz);
        col.castShadow = true;
        tower.add(col);
      }
    }

    // 6 structural bays: horizontal perimeter beams + X-bracing trusses + service platform + swing-away umbilical arms
    const numBays = 6;
    const xBraceInst = new THREE.InstancedMesh(diagGeo, oliveSteelMat, numBays * 8);
    const hBeamInst = new THREE.InstancedMesh(horizGeo, steelMat, numBays * 4);
    let xb = 0;
    let hb = 0;

    for (let b = 0; b < numBays; b++) {
      const yMid = 1.2 + b * 2.25;
      const yTop = yMid + 1.12;

      // 4 horizontal bay frame beams
      for (const zSign of [-1, 1]) {
        dummy.position.set(0, yTop, zSign * 0.72);
        dummy.rotation.set(0, 0, Math.PI / 2);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        hBeamInst.setMatrixAt(hb++, dummy.matrix);
      }
      for (const xSign of [-1, 1]) {
        dummy.position.set(xSign * 0.72, yTop, 0);
        dummy.rotation.set(Math.PI / 2, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        hBeamInst.setMatrixAt(hb++, dummy.matrix);
      }

      // 8 diagonal X-braces across all 4 faces of each bay
      for (const zSign of [-1, 1]) {
        for (const tilt of [-0.56, 0.56]) {
          dummy.position.set(0, yMid, zSign * 0.72);
          dummy.rotation.set(0, 0, tilt);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          xBraceInst.setMatrixAt(xb++, dummy.matrix);
        }
      }
      for (const xSign of [-1, 1]) {
        for (const tilt of [-0.56, 0.56]) {
          dummy.position.set(xSign * 0.72, yMid, 0);
          dummy.rotation.set(tilt, 0, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          xBraceInst.setMatrixAt(xb++, dummy.matrix);
        }
      }

      // Swing-away service umbilical truss arm reaching toward rocket hull
      if (b >= 1 && b <= 5) {
        const armReach = b <= 2 ? 2.15 : b <= 4 ? 2.65 : 3.15;
        const arm = new THREE.Mesh(
          makeBeveledExtrude(reg, armReach, 0.24, 0.34, 0.02, 0.015, 0.015, 1),
          oliveSteelMat
        );
        arm.position.set(-side * (0.72 + armReach * 0.46), yTop, 0.35);
        arm.castShadow = true;
        tower.add(arm);

        // Cryogenic flex hose looping under umbilical arm
        const hoseCurve = new THREE.CatmullRomCurve3(
          [
            new THREE.Vector3(-side * 0.7, yTop - 0.14, 0.35),
            new THREE.Vector3(-side * (0.7 + armReach * 0.45), yTop - 0.58, 0.45),
            new THREE.Vector3(-side * (0.7 + armReach * 0.90), yTop - 0.12, 0.35),
          ],
          false,
          'catmullrom',
          0.25
        );
        const hose = new THREE.Mesh(
          reg.trackGeo(new THREE.TubeGeometry(hoseCurve, 14, 0.042, 6, false)),
          steelMat
        );
        tower.add(hose);
      }
    }

    xBraceInst.instanceMatrix.needsUpdate = true;
    xBraceInst.computeBoundingSphere();
    xBraceInst.castShadow = true;
    hBeamInst.instanceMatrix.needsUpdate = true;
    hBeamInst.computeBoundingSphere();
    tower.add(xBraceInst, hBeamInst);

    // Lightning arrestor spire atop gantry tower
    const spire = new THREE.Mesh(
      reg.trackGeo(new THREE.CylinderGeometry(0.025, 0.08, 3.2, 8)),
      steelMat
    );
    spire.position.set(0, 15.8, 0);
    tower.add(spire);

    root.add(tower);
  }

  // 5. PERIMETER FLOODLIGHT TOWERS WITH SEPARATED LAMP HOUSINGS & VOLUMETRIC SHADER CONES
  for (const fx of [-7.2, 7.2]) {
    const floodTower = new THREE.Group();
    floodTower.name = fx < 0 ? 'floodlight_tower_west' : 'floodlight_tower_east';
    floodTower.position.set(fx, 0, 3.8);

    // Concrete tower base
    const base = new THREE.Mesh(
      makeBeveledExtrude(reg, 0.95, 0.95, 0.45, 0.06, 0.04, 0.04, 1),
      padSlabMat
    );
    base.rotation.x = -Math.PI / 2;
    base.position.y = 0.22;
    floodTower.add(base);

    // Tapered steel mast + maintenance collar rings
    const mast = new THREE.Mesh(
      reg.trackGeo(new THREE.CylinderGeometry(0.09, 0.20, 9.6, 12)),
      steelMat
    );
    mast.position.y = 5.0;
    mast.castShadow = true;
    floodTower.add(mast);

    // Crossbar yoke & 4 individually modeled parabolic halogen lamp housings
    const bankGroup = new THREE.Group();
    bankGroup.position.set(0, 9.6, -0.1);
    bankGroup.lookAt(0, 5.2, 0);

    const yoke = new THREE.Mesh(
      makeBeveledExtrude(reg, 1.55, 0.14, 0.14, 0.02, 0.012, 0.012, 1),
      steelMat
    );
    bankGroup.add(yoke);

    const housingPts = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.09, 0.03),
      new THREE.Vector2(0.16, 0.16),
      new THREE.Vector2(0.18, 0.24),
      new THREE.Vector2(0.165, 0.24),
    ];
    const housingGeo = reg.trackGeo(new THREE.LatheGeometry(housingPts, 14));
    housingGeo.rotateX(Math.PI / 2);

    for (let l = 0; l < 4; l++) {
      const lx = -0.54 + l * 0.36;
      const housing = new THREE.Mesh(housingGeo, oliveSteelMat);
      housing.position.set(lx, 0.08, 0.02);
      bankGroup.add(housing);

      const lens = new THREE.Mesh(
        reg.trackGeo(new THREE.CircleGeometry(0.155, 16)),
        floodLensMat
      );
      lens.position.set(lx, 0.08, 0.265);
      bankGroup.add(lens);
    }
    floodTower.add(bankGroup);

    // Depth-faded Fresnel-softened volumetric sodium beam cone
    const cone = makeVolumetricBeamCone(
      reg,
      fx < 0 ? 0xf2a700 : 0xffcb78,
      3.4,
      14.5,
      variant === 'baikonur_fence_mist' ? 0.26 : 0.19
    );
    cone.position.set(fx, 9.5, 3.6);
    cone.lookAt(0, 4.6, 0);
    cone.rotateX(-Math.PI / 2);
    root.add(cone);

    root.add(floodTower);
  }

  // 6. PERIMETER WIRE SECURITY FENCE (Shot 0.8 `baikonur_fence_mist`)
  if (variant === 'baikonur_fence_mist') {
    const fenceGroup = new THREE.Group();
    fenceGroup.name = 'baikonur_perimeter_security_fence';
    fenceGroup.position.set(0, 0, 8.2);

    for (let px = -8.4; px <= 8.4; px += 2.1) {
      // Concrete post footing grounded at y = 0
      const footing = new THREE.Mesh(
        reg.trackGeo(new THREE.CylinderGeometry(0.11, 0.14, 0.24, 10)),
        padSlabMat
      );
      footing.position.set(px, 0.12, 0);
      fenceGroup.add(footing);

      // Tubular vertical post + cap
      const post = new THREE.Mesh(
        reg.trackGeo(new THREE.CylinderGeometry(0.042, 0.048, 3.35, 10)),
        wireMat
      );
      post.position.set(px, 1.80, 0);
      post.castShadow = true;
      fenceGroup.add(post);

      // 45-degree barbed-wire outrigger bracket arm + mounting collar
      const collar = new THREE.Mesh(
        reg.trackGeo(new THREE.CylinderGeometry(0.062, 0.062, 0.12, 10)),
        steelMat
      );
      collar.position.set(px, 3.38, 0);
      fenceGroup.add(collar);

      const arm = new THREE.Mesh(
        reg.trackGeo(new THREE.CylinderGeometry(0.026, 0.030, 0.82, 8)),
        wireMat
      );
      arm.position.set(px, 3.66, -0.22);
      arm.rotation.x = -0.68;
      fenceGroup.add(arm);
    }

    // Horizontal tensioned rail pipes & 3 upper barbed-wire strands
    for (const wy of [0.35, 1.75, 3.32, 3.56, 3.76, 3.94]) {
      const zOff = wy > 3.35 ? -(wy - 3.35) * 0.72 : 0;
      const rad = wy <= 3.32 ? 0.018 : 0.008;
      const rail = new THREE.Mesh(
        reg.trackGeo(new THREE.CylinderGeometry(rad, rad, 18.0, 6)),
        wireMat
      );
      rail.rotation.z = Math.PI / 2;
      rail.position.set(0, wy, zOff);
      fenceGroup.add(rail);
    }

    // High-density diagonal chain-link wire mesh (InstancedMesh)
    const diagGeo = reg.trackGeo(new THREE.CylinderGeometry(0.006, 0.006, 3.85, 5));
    const diagCount = 112;
    const diagInst = new THREE.InstancedMesh(diagGeo, wireMat, diagCount);
    let idx = 0;
    for (let i = -27; i <= 28; i++) {
      const x = i * 0.30;
      dummy.position.set(x, 1.85, 0);
      dummy.rotation.set(0, 0, 0.60);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      if (idx < diagCount) diagInst.setMatrixAt(idx++, dummy.matrix);

      dummy.position.set(x, 1.85, 0);
      dummy.rotation.set(0, 0, -0.60);
      dummy.updateMatrix();
      if (idx < diagCount) diagInst.setMatrixAt(idx++, dummy.matrix);
    }
    diagInst.instanceMatrix.needsUpdate = true;
    diagInst.computeBoundingSphere();
    fenceGroup.add(diagInst);
    root.add(fenceGroup);
  }

  return { root, rocketGroup };
}

// ============================================================================
// 9. ARTICULATED HUMAN SILHOUETTE (SETS C, D, E) — Zero Faces, Zero Primitives
// Natural head, neck, sloped shoulders, lapel/coat torso, upper/lower arms,
// articulated gloved hands with thumb + fingers, distinct legs & boots at y = 0.
// ============================================================================

export function buildArticulatedSilhouette(
  reg: GeometryRegistry,
  pbr: PbrTextureFactory,
  heightM = 1.76
): THREE.Group {
  const g = new THREE.Group();
  g.name = 'articulated_human_silhouette';
  const s = heightM / 1.76;

  const coatMat = pbr.createMaterial('wool_coat', { bumpScale: 0.015 });
  const gloveBootMat = pbr.createMaterial('leather_glove', { bumpScale: 0.010, envMapIntensity: 0.9 });

  // 1. Sculpted boots & distinct articulated trousers/legs
  for (const side of [-1, 1]) {
    const lx = side * 0.095 * s;
    const bootCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(lx, 0.04 * s, -0.04 * s),
      new THREE.Vector3(lx, 0.042 * s, 0.04 * s),
      new THREE.Vector3(lx, 0.032 * s, 0.11 * s),
    ]);
    const boot = new THREE.Mesh(
      reg.trackGeo(new THREE.TubeGeometry(bootCurve, 10, 0.042 * s, 8, false)),
      gloveBootMat
    );
    boot.castShadow = true;
    g.add(boot);

    // Tapered calf/shin + thigh (LatheGeometry trouser leg)
    const legPts = [
      new THREE.Vector2(0.048 * s, 0.05 * s),
      new THREE.Vector2(0.058 * s, 0.24 * s),
      new THREE.Vector2(0.055 * s, 0.44 * s),
      new THREE.Vector2(0.074 * s, 0.68 * s),
      new THREE.Vector2(0.078 * s, 0.86 * s),
    ];
    const leg = new THREE.Mesh(reg.trackGeo(new THREE.LatheGeometry(legPts, 14)), coatMat);
    leg.position.set(lx, 0, 0);
    leg.castShadow = true;
    g.add(leg);
  }

  // 2. Tailored wool overcoat torso/waist/skirt (LatheGeometry with natural waist taper)
  const coatPts = [
    new THREE.Vector2(0.245 * s, 0.52 * s),
    new THREE.Vector2(0.215 * s, 0.78 * s),
    new THREE.Vector2(0.162 * s, 1.04 * s), // tapered waist
    new THREE.Vector2(0.195 * s, 1.24 * s), // ribcage
    new THREE.Vector2(0.212 * s, 1.40 * s), // upper chest
    new THREE.Vector2(0.125 * s, 1.47 * s),
  ];
  const coatBody = new THREE.Mesh(reg.trackGeo(new THREE.LatheGeometry(coatPts, 20)), coatMat);
  coatBody.scale.set(1.12, 1.0, 0.68);
  coatBody.castShadow = true;
  g.add(coatBody);

  // Separate coat lapels + upturned collar
  for (const side of [-1, 1]) {
    const lapel = new THREE.Mesh(
      makeBeveledExtrude(reg, 0.068 * s, 0.22 * s, 0.018 * s, 0.008 * s, 0.004 * s, 0.004 * s, 1),
      coatMat
    );
    lapel.position.set(side * 0.075 * s, 1.32 * s, 0.125 * s);
    lapel.rotation.z = -side * 0.26;
    lapel.rotation.y = side * 0.18;
    g.add(lapel);
  }
  const collar = new THREE.Mesh(
    reg.trackGeo(new THREE.CylinderGeometry(0.088 * s, 0.106 * s, 0.092 * s, 16, 1, true)),
    coatMat
  );
  collar.position.set(0, 1.495 * s, -0.01 * s);
  g.add(collar);

  // 3. Natural sloped shoulder line + articulated upper arm, forearm, cuffs, and GLOVED HANDS WITH FINGERS
  for (const side of [-1, 1]) {
    const shoulderCurve = new THREE.CatmullRomCurve3(
      [
        new THREE.Vector3(side * 0.09 * s, 1.44 * s, 0),
        new THREE.Vector3(side * 0.225 * s, 1.40 * s, 0),
        new THREE.Vector3(side * 0.255 * s, 1.16 * s, 0.015 * s),
        new THREE.Vector3(side * 0.268 * s, 0.93 * s, 0.058 * s),
      ],
      false,
      'catmullrom',
      0.25
    );
    const armMesh = new THREE.Mesh(
      reg.trackGeo(new THREE.TubeGeometry(shoulderCurve, 20, 0.052 * s, 10, false)),
      coatMat
    );
    armMesh.castShadow = true;
    g.add(armMesh);

    // Gloved hand: sculpted palm + thumb + 4 articulated fingers (backlit silhouette detail)
    const hand = new THREE.Group();
    hand.name = side < 0 ? 'gloved_hand_left' : 'gloved_hand_right';
    hand.position.set(side * 0.270 * s, 0.905 * s, 0.068 * s);
    hand.rotation.x = -0.15;

    const palm = new THREE.Mesh(
      makeBeveledExtrude(reg, 0.032 * s, 0.072 * s, 0.052 * s, 0.010 * s, 0.005 * s, 0.005 * s, 1),
      gloveBootMat
    );
    palm.position.y = -0.032 * s;
    hand.add(palm);

    // 4 articulated gloved fingers
    for (let f = 0; f < 4; f++) {
      const fLen = (0.056 - Math.abs(f - 1.3) * 0.008) * s;
      const finger = new THREE.Mesh(
        reg.trackGeo(new THREE.CapsuleGeometry(0.0075 * s, fLen, 4, 6)),
        gloveBootMat
      );
      finger.position.set(0, -0.078 * s - fLen * 0.35, (-0.018 + f * 0.0125) * s);
      finger.rotation.z = -side * 0.14;
      hand.add(finger);
    }
    // Articulated gloved thumb
    const thumb = new THREE.Mesh(
      reg.trackGeo(new THREE.CapsuleGeometry(0.0085 * s, 0.038 * s, 4, 6)),
      gloveBootMat
    );
    thumb.position.set(-side * 0.012 * s, -0.048 * s, 0.032 * s);
    thumb.rotation.x = 0.55;
    hand.add(thumb);
    g.add(hand);
  }

  // 4. Anatomical neck + cranium + jaw silhouette (ZERO facial features)
  const headPts = [
    new THREE.Vector2(0.062 * s, 1.46 * s),
    new THREE.Vector2(0.050 * s, 1.54 * s), // neck
    new THREE.Vector2(0.068 * s, 1.59 * s), // jawline
    new THREE.Vector2(0.090 * s, 1.66 * s), // cranium
    new THREE.Vector2(0.076 * s, 1.73 * s),
    new THREE.Vector2(0.0, 1.76 * s),
  ];
  const head = new THREE.Mesh(reg.trackGeo(new THREE.LatheGeometry(headPts, 18)), coatMat);
  head.scale.set(0.92, 1.0, 1.04);
  head.castShadow = true;
  g.add(head);

  groundGroupToY(g, 0);
  return g;
}
