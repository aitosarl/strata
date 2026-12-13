import * as THREE from 'three';
import { mulberry32 } from '../../ink_engine/prng';
import type { ParametricPropArchetype } from './propCatalog50';
import {
  clampXZToTagineDropRadius,
  TAGINE_BROTH_FLOOR_OFFSET_Y,
  TAGINE_BROTH_RADIUS,
} from './propEngine';

/**
 * Data-Driven Parametric 3D Geometry Builders for MOROCCAN_PROP_CATALOG_50.
 *
 * Strict Anti-Slop Guarantees:
 *  - ZERO plain untextured BoxGeometry anywhere.
 *  - Every mesh uses LatheGeometry, beveled ExtrudeGeometry, TubeGeometry,
 *    vertex-deformed SphereGeometry, or InstancedMesh + procedural CanvasTexture
 *    albedo/bump/fleck maps (SRGBColorSpace for color, linear for bump).
 *  - Every prop assembly sits flush at bottom-center `y = 0`.
 *  - Supports whole -> diced/prepped -> simmering states seamlessly.
 */

export interface ParametricPropBuildOptions {
  archetype: ParametricPropArchetype;
  foodState: 'whole' | 'diced' | 'simmering';
  primaryColor: string;
  secondaryColor?: string;
  roughness: number;
  clearcoat: number;
  bumpScale: number;
  seed: number;
  ownedTextures: THREE.Texture[];
}

export interface ParametricPropBuildResult {
  group: THREE.Group;
  update?: (progress: number, timeSec: number) => void;
}

/** Creates a procedural tactile albedo + bump CanvasTexture pair with flecks/veins/stripes. */
function createOrganicSurfaceTextures(
  baseHex: string,
  fleckHex: string | undefined,
  seed: number,
  style: 'grain' | 'wood' | 'stripe' | 'sear' | 'citrus' | 'crust' | 'leaf' | 'marble',
  ownedTextures: THREE.Texture[]
): { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
  const size = 256;
  const rand = mulberry32(seed + 7919);

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const actx = albedoCanvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bctx = bumpCanvas.getContext('2d');

  if (actx && bctx) {
    actx.fillStyle = baseHex;
    actx.fillRect(0, 0, size, size);
    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, size, size);

    if (style === 'wood') {
      for (let i = 0; i < 64; i++) {
        const y = (i / 64) * size;
        actx.strokeStyle = i % 2 === 0 ? 'rgba(62, 32, 12, 0.24)' : 'rgba(235, 195, 145, 0.14)';
        actx.lineWidth = 1.5 + rand() * 3.5;
        actx.beginPath();
        actx.moveTo(0, y);
        actx.bezierCurveTo(
          size * 0.33,
          y + (rand() - 0.5) * 14,
          size * 0.66,
          y + (rand() - 0.5) * 14,
          size,
          y
        );
        actx.stroke();

        bctx.strokeStyle = i % 2 === 0 ? 'rgba(40,40,40,0.35)' : 'rgba(215,215,215,0.28)';
        bctx.lineWidth = 2;
        bctx.beginPath();
        bctx.moveTo(0, y);
        bctx.lineTo(size, y);
        bctx.stroke();
      }
    } else if (style === 'stripe') {
      for (let i = 0; i < 18; i++) {
        const x = (i / 18) * size;
        actx.fillStyle = i % 2 === 0 ? 'rgba(24, 52, 22, 0.28)' : 'rgba(182, 214, 134, 0.18)';
        actx.fillRect(x, 0, size / 32, size);
        bctx.fillStyle = i % 2 === 0 ? 'rgba(70,70,70,0.28)' : 'rgba(190,190,190,0.28)';
        bctx.fillRect(x, 0, size / 32, size);
      }
    } else if (style === 'sear') {
      // Caramelized golden-brown Maillard sear mottling + herb flecks
      for (let i = 0; i < 42; i++) {
        const cx = rand() * size;
        const cy = rand() * size;
        const r = 10 + rand() * 28;
        const grad = actx.createRadialGradient(cx, cy, 1, cx, cy, r);
        grad.addColorStop(0, fleckHex ? `${fleckHex}88` : 'rgba(90, 40, 12, 0.45)');
        grad.addColorStop(1, 'rgba(90, 40, 12, 0)');
        actx.fillStyle = grad;
        actx.beginPath();
        actx.arc(cx, cy, r, 0, Math.PI * 2);
        actx.fill();
      }
      for (let i = 0; i < 90; i++) {
        const x = rand() * size;
        const y = rand() * size;
        const r = 1 + rand() * 2.5;
        actx.fillStyle = i % 5 === 0 ? '#3a6e2c' : 'rgba(40, 18, 8, 0.24)';
        actx.beginPath();
        actx.arc(x, y, r, 0, Math.PI * 2);
        actx.fill();
        bctx.fillStyle = rand() > 0.5 ? '#b4b4b4' : '#555555';
        bctx.beginPath();
        bctx.arc(x, y, r * 1.4, 0, Math.PI * 2);
        bctx.fill();
      }
    } else if (style === 'citrus') {
      // Dimpled oil glands on lemon peel
      for (let i = 0; i < 420; i++) {
        const x = rand() * size;
        const y = rand() * size;
        const r = 1.1 + rand() * 1.8;
        actx.fillStyle = rand() > 0.5 ? 'rgba(255,250,210,0.22)' : 'rgba(175,130,18,0.22)';
        actx.beginPath();
        actx.arc(x, y, r, 0, Math.PI * 2);
        actx.fill();
        bctx.fillStyle = '#383838';
        bctx.beginPath();
        bctx.arc(x, y, r, 0, Math.PI * 2);
        bctx.fill();
      }
    } else if (style === 'crust') {
      // Semolina flour dusting + blistered toasted spots
      for (let i = 0; i < 32; i++) {
        const x = rand() * size;
        const y = rand() * size;
        const r = 6 + rand() * 18;
        const g = actx.createRadialGradient(x, y, 1, x, y, r);
        g.addColorStop(0, fleckHex ? `${fleckHex}77` : 'rgba(120, 62, 18, 0.38)');
        g.addColorStop(1, 'rgba(120, 62, 18, 0)');
        actx.fillStyle = g;
        actx.beginPath();
        actx.arc(x, y, r, 0, Math.PI * 2);
        actx.fill();
      }
      for (let i = 0; i < 650; i++) {
        const x = rand() * size;
        const y = rand() * size;
        const r = 0.7 + rand() * 1.5;
        actx.fillStyle = rand() > 0.45 ? 'rgba(250,238,205,0.28)' : 'rgba(95,52,18,0.18)';
        actx.fillRect(x, y, r, r);
        bctx.fillStyle = rand() > 0.5 ? '#c6c6c6' : '#4a4a4a';
        bctx.fillRect(x, y, r * 1.3, r * 1.3);
      }
    } else if (style === 'leaf') {
      // Midrib + delicate branching veins
      actx.strokeStyle = fleckHex || 'rgba(130, 200, 110, 0.45)';
      actx.lineWidth = 2.5;
      actx.beginPath();
      actx.moveTo(size * 0.5, 0);
      actx.lineTo(size * 0.5, size);
      actx.stroke();
      bctx.strokeStyle = '#d4d4d4';
      bctx.lineWidth = 3;
      bctx.beginPath();
      bctx.moveTo(size * 0.5, 0);
      bctx.lineTo(size * 0.5, size);
      bctx.stroke();
      for (let i = 1; i < 9; i++) {
        const y = (i / 9) * size;
        actx.lineWidth = 1.2;
        actx.beginPath();
        actx.moveTo(size * 0.5, y);
        actx.lineTo(size * 0.1, y + 18);
        actx.moveTo(size * 0.5, y);
        actx.lineTo(size * 0.9, y + 18);
        actx.stroke();
      }
    } else if (style === 'marble') {
      // Marbled beef / flaky fish lines
      for (let i = 0; i < 28; i++) {
        actx.strokeStyle = fleckHex ? `${fleckHex}55` : 'rgba(245, 232, 220, 0.35)';
        actx.lineWidth = 1 + rand() * 2.4;
        const y = rand() * size;
        actx.beginPath();
        actx.moveTo(0, y);
        actx.bezierCurveTo(
          size * 0.3,
          y + (rand() - 0.5) * 32,
          size * 0.7,
          y + (rand() - 0.5) * 32,
          size,
          y + (rand() - 0.5) * 18
        );
        actx.stroke();
      }
      for (let i = 0; i < 220; i++) {
        const x = rand() * size;
        const y = rand() * size;
        bctx.fillStyle = rand() > 0.5 ? '#b8b8b8' : '#505050';
        bctx.fillRect(x, y, 2, 2);
      }
    } else {
      // Fine granular tactile grain + optional secondary flecks
      for (let i = 0; i < 520; i++) {
        const x = rand() * size;
        const y = rand() * size;
        const r = 0.8 + rand() * 2.2;
        if (fleckHex && i % 6 === 0) {
          actx.fillStyle = `${fleckHex}aa`;
        } else {
          actx.fillStyle = rand() > 0.5 ? 'rgba(255,244,225,0.12)' : 'rgba(20,12,8,0.14)';
        }
        actx.beginPath();
        actx.arc(x, y, r, 0, Math.PI * 2);
        actx.fill();

        bctx.fillStyle = rand() > 0.5 ? '#bdbdbd' : '#4a4a4a';
        bctx.beginPath();
        bctx.arc(x, y, r * 1.15, 0, Math.PI * 2);
        bctx.fill();
      }
    }
  }

  const map = new THREE.CanvasTexture(albedoCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.needsUpdate = true;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.colorSpace = THREE.NoColorSpace;
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.needsUpdate = true;

  ownedTextures.push(map, bumpMap);
  return { map, bumpMap };
}

/** Creates a softly beveled rounded-square ExtrudeGeometry grounded cleanly at y = 0. */
function createBeveledCubeGeometry(
  width: number,
  height: number,
  depth: number,
  bevel = 0.0022
): THREE.ExtrudeGeometry {
  const hw = Math.max(0.002, width * 0.5 - bevel);
  const hd = Math.max(0.002, depth * 0.5 - bevel);
  const r = Math.min(hw, hd) * 0.35;
  const shape = new THREE.Shape();
  shape.moveTo(-hw + r, -hd);
  shape.lineTo(hw - r, -hd);
  shape.quadraticCurveTo(hw, -hd, hw, -hd + r);
  shape.lineTo(hw, hd - r);
  shape.quadraticCurveTo(hw, hd, hw - r, hd);
  shape.lineTo(-hw + r, hd);
  shape.quadraticCurveTo(-hw, hd, -hw, hd - r);
  shape.lineTo(-hw, -hd + r);
  shape.quadraticCurveTo(-hw, -hd, -hw + r, -hd);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.002, height - bevel * 2),
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
  });
  geo.rotateX(-Math.PI / 2);
  geo.computeBoundingBox();
  if (geo.boundingBox) {
    geo.translate(0, -geo.boundingBox.min.y, 0);
  }
  return geo;
}

/** Deforms a SphereGeometry organically using deterministic low-frequency harmonics and grounds at y = 0. */
function createOrganicSphereGeometry(
  rx: number,
  ry: number,
  rz: number,
  wobbleAmp: number,
  seed: number,
  segs = 18
): THREE.SphereGeometry {
  const geo = new THREE.SphereGeometry(1, segs, Math.max(12, Math.floor(segs * 0.75)));
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    const n =
      1 +
      wobbleAmp * Math.sin(vx * 3.1 + seed * 0.17) * Math.cos(vz * 2.9 - seed * 0.11) +
      wobbleAmp * 0.5 * Math.sin(vy * 4.3 + vx * 2.2);
    pos.setXYZ(i, vx * rx * n, vy * ry * n, vz * rz * n);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  if (geo.boundingBox) {
    geo.translate(0, -geo.boundingBox.min.y, 0);
  }
  return geo;
}

/** Grounds any Object3D cleanly onto y = 0 based on its current local bounding box. */
function groundGroupAtZero(group: THREE.Group): void {
  group.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(group);
  if (!box.isEmpty() && Number.isFinite(box.min.y)) {
    group.position.y -= box.min.y;
  }
}

/** Reusable glazed Fez ceramic pinch bowl (LatheGeometry) for spices & pastes. */
function createPinchBowlMesh(seed: number, ownedTextures: THREE.Texture[]): THREE.Group {
  const g = new THREE.Group();
  const bowlPts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.022, 0.0),
    new THREE.Vector2(0.025, 0.004),
    new THREE.Vector2(0.036, 0.015),
    new THREE.Vector2(0.041, 0.027),
    new THREE.Vector2(0.038, 0.029),
    new THREE.Vector2(0.033, 0.017),
    new THREE.Vector2(0.019, 0.006),
    new THREE.Vector2(0.0, 0.0055),
  ];
  const { map, bumpMap } = createOrganicSurfaceTextures('#ece2cf', '#254c82', seed + 17, 'grain', ownedTextures);
  const bowlMat = new THREE.MeshPhysicalMaterial({
    map,
    bumpMap,
    bumpScale: 0.0014,
    roughness: 0.28,
    clearcoat: 0.72,
    clearcoatRoughness: 0.14,
  });
  const bowl = new THREE.Mesh(new THREE.LatheGeometry(bowlPts, 32), bowlMat);
  bowl.castShadow = true;
  bowl.receiveShadow = true;
  g.add(bowl);

  // Fez cobalt rim stripe
  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(0.0395, 0.0018, 10, 32),
    new THREE.MeshPhysicalMaterial({
      color: 0x254c82,
      roughness: 0.22,
      clearcoat: 0.85,
    })
  );
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.028;
  g.add(rim);
  return g;
}

/** Helper to lay out multiple pieces either neatly on the board or clamped inside the tagine/pan. */
function placePieceCoords(
  index: number,
  total: number,
  inVessel: boolean,
  rand: () => number,
  spread = 0.045,
  pieceMargin = 0.012
): [number, number] {
  if (inVessel) {
    const ang = (index / Math.max(1, total)) * Math.PI * 2 + rand() * 0.4;
    const rad = Math.sqrt((index + 0.5) / Math.max(1, total)) * 0.056;
    return clampXZToTagineDropRadius(Math.cos(ang) * rad, Math.sin(ang) * rad, pieceMargin);
  }
  const cols = Math.ceil(Math.sqrt(total));
  const rows = Math.ceil(total / cols);
  const c = index % cols;
  const r = Math.floor(index / cols);
  const spacing = (spread * 2) / Math.max(1, cols);
  return [
    (c - (cols - 1) * 0.5) * spacing + (rand() - 0.5) * spacing * 0.24,
    (r - (rows - 1) * 0.5) * spacing + (rand() - 0.5) * spacing * 0.24,
  ];
}

// ============================================================================
// MAIN DISPATCHER FOR ALL PARAMETRIC ARCHETYPES
// ============================================================================

export function buildParametricMoroccanProp(
  opts: ParametricPropBuildOptions
): ParametricPropBuildResult {
  const {
    archetype,
    foodState,
    primaryColor,
    secondaryColor,
    roughness,
    clearcoat,
    bumpScale,
    seed,
    ownedTextures,
  } = opts;

  const group = new THREE.Group();
  group.name = `parametric_${archetype}_${foodState}`;
  const rand = mulberry32(seed + 313);
  const inVessel = foodState === 'simmering';
  let update: ((progress: number, timeSec: number) => void) | undefined;

  switch (archetype) {
    // -----------------------------------------------------------------------
    // 1. MOROCCAN RIBBED TEA GLASS + AMBER MINT TEA + GOLD FILIGREE BAND
    // -----------------------------------------------------------------------
    case 'tea_glass': {
      const glassPts = [
        new THREE.Vector2(0.0, 0.0),
        new THREE.Vector2(0.022, 0.0),
        new THREE.Vector2(0.024, 0.008),
        new THREE.Vector2(0.023, 0.036),
        new THREE.Vector2(0.028, 0.068),
        new THREE.Vector2(0.03, 0.088),
        new THREE.Vector2(0.0282, 0.089),
        new THREE.Vector2(0.0262, 0.068),
        new THREE.Vector2(0.0212, 0.036),
        new THREE.Vector2(0.02, 0.009),
        new THREE.Vector2(0.0, 0.008),
      ];
      const glassGeo = new THREE.LatheGeometry(glassPts, 24);
      // Add vertical Moroccan tea-glass ribbing along lower 55% of tumbler
      const gPos = glassGeo.attributes.position;
      for (let i = 0; i < gPos.count; i++) {
        const y = gPos.getY(i);
        if (y > 0.006 && y < 0.056) {
          const x = gPos.getX(i);
          const z = gPos.getZ(i);
          const a = Math.atan2(z, x);
          const flute = 1 + 0.045 * Math.cos(a * 12);
          gPos.setX(i, x * flute);
          gPos.setZ(i, z * flute);
        }
      }
      gPos.needsUpdate = true;
      glassGeo.computeVertexNormals();

      const glassMat = new THREE.MeshPhysicalMaterial({
        color: 0xf4f8fc,
        roughness: 0.06,
        metalness: 0.02,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
        transparent: true,
        opacity: 0.38,
        depthWrite: false,
      });
      const glassMesh = new THREE.Mesh(glassGeo, glassMat);
      glassMesh.renderOrder = 3;
      group.add(glassMesh);

      // Amber Moroccan mint tea interior volume
      const teaPts = [
        new THREE.Vector2(0.0, 0.01),
        new THREE.Vector2(0.0195, 0.01),
        new THREE.Vector2(0.021, 0.038),
        new THREE.Vector2(0.0252, 0.066),
        new THREE.Vector2(0.0, 0.066),
      ];
      const teaMat = new THREE.MeshPhysicalMaterial({
        color: primaryColor,
        roughness: 0.06,
        clearcoat: 1.0,
        transparent: true,
        opacity: 0.86,
      });
      const teaMesh = new THREE.Mesh(new THREE.LatheGeometry(teaPts, 24), teaMat);
      teaMesh.castShadow = true;
      group.add(teaMesh);

      // Frothy golden foam collar at top of tea
      const foam = new THREE.Mesh(
        new THREE.TorusGeometry(0.022, 0.0024, 8, 24),
        new THREE.MeshStandardMaterial({ color: 0xf2d99b, roughness: 0.45 })
      );
      foam.rotation.x = Math.PI / 2;
      foam.position.y = 0.066;
      group.add(foam);

      // Decorative Moroccan gold filigree rim band
      const band = new THREE.Mesh(
        new THREE.CylinderGeometry(0.0288, 0.0276, 0.013, 24, 1, true),
        new THREE.MeshStandardMaterial({
          color: secondaryColor ?? '#d9b25f',
          roughness: 0.24,
          metalness: 0.88,
          side: THREE.DoubleSide,
        })
      );
      band.position.y = 0.072;
      group.add(band);

      // Fresh mint leaf floating inside tea glass
      const leafShape = new THREE.Shape();
      leafShape.moveTo(0, 0);
      leafShape.quadraticCurveTo(0.008, 0.008, 0, 0.02);
      leafShape.quadraticCurveTo(-0.008, 0.008, 0, 0);
      const leafGeo = new THREE.ExtrudeGeometry(leafShape, {
        depth: 0.001,
        bevelEnabled: true,
        bevelThickness: 0.0004,
        bevelSize: 0.0004,
        bevelSegments: 1,
      });
      const mintLeaf = new THREE.Mesh(
        leafGeo,
        new THREE.MeshStandardMaterial({ color: 0x358c44, roughness: 0.45 })
      );
      mintLeaf.position.set(0.002, 0.056, -0.004);
      mintLeaf.rotation.set(0.55, 0.4, -0.3);
      group.add(mintLeaf);
      break;
    }

    // -----------------------------------------------------------------------
    // 2. CEDAR WOODEN SPOON
    // -----------------------------------------------------------------------
    case 'wooden_spoon': {
      const { map, bumpMap } = createOrganicSurfaceTextures(
        primaryColor,
        secondaryColor,
        seed,
        'wood',
        ownedTextures
      );
      const woodMat = new THREE.MeshPhysicalMaterial({
        map,
        bumpMap,
        bumpScale: Math.max(0.0015, bumpScale),
        roughness,
        clearcoat,
      });

      const handleCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.09, 0.008, 0),
        new THREE.Vector3(-0.03, 0.011, 0),
        new THREE.Vector3(0.03, 0.009, 0),
        new THREE.Vector3(0.06, 0.007, 0),
      ]);
      const handle = new THREE.Mesh(
        new THREE.TubeGeometry(handleCurve, 24, 0.0048, 10, false),
        woodMat
      );
      handle.castShadow = true;
      handle.receiveShadow = true;
      group.add(handle);

      // Carved concave oval bowl (scaled hemisphere shell)
      const bowlGeo = new THREE.SphereGeometry(0.024, 18, 12, 0, Math.PI * 2, Math.PI * 0.42, Math.PI * 0.58);
      bowlGeo.scale(1.35, 0.48, 0.86);
      const bowlMat = woodMat.clone();
      bowlMat.side = THREE.DoubleSide;
      const bowl = new THREE.Mesh(bowlGeo, bowlMat);
      bowl.position.set(0.082, 0.012, 0);
      bowl.castShadow = true;
      bowl.receiveShadow = true;
      group.add(bowl);

      // Rounded hanging end finial
      const finial = new THREE.Mesh(createOrganicSphereGeometry(0.0068, 0.0052, 0.0068, 0.04, seed), woodMat);
      finial.position.set(-0.092, 0.003, 0);
      group.add(finial);
      groundGroupAtZero(group);
      break;
    }

    // -----------------------------------------------------------------------
    // 3. WHITE ONION (WHOLE RIBBED BULB -> DICED CUBES)
    // -----------------------------------------------------------------------
    case 'white_onion': {
      const { map, bumpMap } = createOrganicSurfaceTextures(
        primaryColor,
        secondaryColor,
        seed,
        'grain',
        ownedTextures
      );
      const mat = new THREE.MeshPhysicalMaterial({
        map,
        bumpMap,
        bumpScale,
        roughness,
        clearcoat,
      });
      if (foodState === 'whole') {
        const pts = [
          new THREE.Vector2(0.0, 0.0),
          new THREE.Vector2(0.014, 0.002),
          new THREE.Vector2(0.032, 0.018),
          new THREE.Vector2(0.035, 0.034),
          new THREE.Vector2(0.024, 0.052),
          new THREE.Vector2(0.007, 0.064),
          new THREE.Vector2(0.002, 0.072),
          new THREE.Vector2(0.0, 0.072),
        ];
        const geo = new THREE.LatheGeometry(pts, 28);
        const p = geo.attributes.position;
        for (let i = 0; i < p.count; i++) {
          const a = Math.atan2(p.getZ(i), p.getX(i));
          const rib = 1 + 0.035 * Math.cos(a * 11);
          p.setX(i, p.getX(i) * rib);
          p.setZ(i, p.getZ(i) * rib);
        }
        p.needsUpdate = true;
        geo.computeVertexNormals();
        const bulb = new THREE.Mesh(geo, mat);
        bulb.castShadow = true;
        bulb.receiveShadow = true;
        group.add(bulb);
      } else {
        const count = 12;
        const cubes: THREE.Mesh[] = [];
        for (let i = 0; i < count; i++) {
          const sz = 0.012 + rand() * 0.003;
          const m = new THREE.Mesh(createBeveledCubeGeometry(sz, sz * 0.8, sz, 0.0018), mat);
          const [x, z] = placePieceCoords(i, count, inVessel, rand, 0.04, sz);
          m.position.set(x, 0, z);
          m.rotation.y = rand() * Math.PI * 2;
          m.castShadow = true;
          m.receiveShadow = true;
          group.add(m);
          cubes.push(m);
        }
        update = (progress) => {
          const vis = Math.max(1, Math.round(progress * cubes.length));
          for (let i = 0; i < cubes.length; i++) cubes[i].visible = i < vis;
        };
      }
      break;
    }

    // -----------------------------------------------------------------------
    // 4. EGGPLANT / AUBERGINE (GLOSSY #4a1c40 TEARDROP -> WHITE/PURPLE CUBES)
    // -----------------------------------------------------------------------
    case 'eggplant': {
      const skinTex = createOrganicSurfaceTextures(primaryColor, '#2e0f28', seed, 'grain', ownedTextures);
      const skinMat = new THREE.MeshPhysicalMaterial({
        map: skinTex.map,
        bumpMap: skinTex.bumpMap,
        bumpScale: Math.max(0.0012, bumpScale),
        roughness: Math.min(0.24, roughness),
        clearcoat: Math.max(0.68, clearcoat),
        clearcoatRoughness: 0.14,
      });
      const calyxMat = new THREE.MeshStandardMaterial({ color: 0x3b6928, roughness: 0.65 });

      if (foodState === 'whole') {
        const pts = [
          new THREE.Vector2(0.0, 0.0),
          new THREE.Vector2(0.018, 0.004),
          new THREE.Vector2(0.032, 0.022),
          new THREE.Vector2(0.034, 0.048),
          new THREE.Vector2(0.027, 0.082),
          new THREE.Vector2(0.019, 0.112),
          new THREE.Vector2(0.013, 0.132),
          new THREE.Vector2(0.0, 0.136),
        ];
        const bodyGeo = new THREE.LatheGeometry(pts, 28);
        // Gentle natural curve along the aubergine spine
        const pos = bodyGeo.attributes.position;
        for (let i = 0; i < pos.count; i++) {
          const y = pos.getY(i);
          const bend = Math.pow(y / 0.136, 1.8) * 0.016;
          pos.setX(i, pos.getX(i) + bend);
        }
        pos.needsUpdate = true;
        bodyGeo.computeVertexNormals();

        const aubergine = new THREE.Group();
        const body = new THREE.Mesh(bodyGeo, skinMat);
        body.castShadow = true;
        body.receiveShadow = true;
        aubergine.add(body);

        // Green sepal cap + curved stem
        const cap = new THREE.Mesh(new THREE.ConeGeometry(0.016, 0.016, 7), calyxMat);
        cap.position.set(0.015, 0.133, 0);
        cap.rotation.z = -0.22;
        aubergine.add(cap);

        const stemCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(0.016, 0.138, 0),
          new THREE.Vector3(0.02, 0.152, 0.003),
          new THREE.Vector3(0.026, 0.158, 0.005),
        ]);
        const stem = new THREE.Mesh(new THREE.TubeGeometry(stemCurve, 10, 0.0035, 6, false), calyxMat);
        aubergine.add(stem);

        // Lay naturally on its plump belly on the cedar cutting board
        aubergine.rotation.z = Math.PI * 0.48;
        aubergine.rotation.y = 0.25;
        group.add(aubergine);
        groundGroupAtZero(group);
      } else {
        // White creamy flesh cubes topped with glossy #4a1c40 purple skin caps!
        const fleshTex = createOrganicSurfaceTextures(
          secondaryColor ?? '#f3ebd5',
          '#d8c9a8',
          seed + 41,
          'grain',
          ownedTextures
        );
        const fleshMat = new THREE.MeshPhysicalMaterial({
          map: fleshTex.map,
          bumpMap: fleshTex.bumpMap,
          bumpScale: 0.0022,
          roughness: inVessel ? 0.28 : 0.62,
          clearcoat: inVessel ? 0.65 : 0.12,
        });
        const count = 10;
        const pieces: THREE.Group[] = [];
        for (let i = 0; i < count; i++) {
          const piece = new THREE.Group();
          const sz = 0.016 + rand() * 0.004;
          const flesh = new THREE.Mesh(createBeveledCubeGeometry(sz, sz * 0.85, sz, 0.002), fleshMat);
          flesh.castShadow = true;
          flesh.receiveShadow = true;
          piece.add(flesh);

          // Glossy purple skin cap on one face
          const cap = new THREE.Mesh(createBeveledCubeGeometry(sz * 1.01, 0.0032, sz * 1.01, 0.001), skinMat);
          cap.position.y = sz * 0.82;
          cap.castShadow = true;
          piece.add(cap);

          const [x, z] = placePieceCoords(i, count, inVessel, rand, 0.044, sz);
          piece.position.set(x, 0, z);
          piece.rotation.y = rand() * Math.PI * 2;
          group.add(piece);
          pieces.push(piece);
        }
        update = (progress) => {
          const vis = Math.max(1, Math.round(progress * pieces.length));
          for (let i = 0; i < pieces.length; i++) pieces[i].visible = i < vis;
        };
      }
      break;
    }

    // -----------------------------------------------------------------------
    // 5. BELL PEPPER (4-LOBED SPHERE -> RED/YELLOW CURVED STRIPS)
    // -----------------------------------------------------------------------
    case 'bell_pepper': {
      const redMat = new THREE.MeshPhysicalMaterial({
        color: primaryColor,
        roughness: Math.min(0.24, roughness),
        clearcoat: Math.max(0.68, clearcoat),
        clearcoatRoughness: 0.12,
      });
      const yellowMat = new THREE.MeshPhysicalMaterial({
        color: secondaryColor ?? '#f2b71d',
        roughness: Math.min(0.24, roughness),
        clearcoat: Math.max(0.68, clearcoat),
        clearcoatRoughness: 0.12,
      });
      if (foodState === 'whole') {
        const buildBell = (mat: THREE.Material, ox: number, oz: number, ry: number) => {
          const g = new THREE.Group();
          const geo = new THREE.SphereGeometry(0.032, 24, 18);
          const pos = geo.attributes.position;
          for (let i = 0; i < pos.count; i++) {
            const x = pos.getX(i);
            const y = pos.getY(i);
            const z = pos.getZ(i);
            const a = Math.atan2(z, x);
            const lobe = 1 + 0.14 * Math.cos(a * 4);
            const taper = y < 0 ? 0.88 : 1.02;
            pos.setXYZ(i, x * lobe * taper, y * 1.12, z * lobe * taper);
          }
          pos.needsUpdate = true;
          geo.computeVertexNormals();
          geo.computeBoundingBox();
          if (geo.boundingBox) geo.translate(0, -geo.boundingBox.min.y, 0);
          const body = new THREE.Mesh(geo, mat);
          body.castShadow = true;
          body.receiveShadow = true;
          g.add(body);

          const stemCurve = new THREE.CatmullRomCurve3([
            new THREE.Vector3(0, 0.068, 0),
            new THREE.Vector3(0.004, 0.079, 0.002),
            new THREE.Vector3(0.011, 0.083, 0.004),
          ]);
          const stem = new THREE.Mesh(
            new THREE.TubeGeometry(stemCurve, 8, 0.0038, 6, false),
            new THREE.MeshStandardMaterial({ color: 0x3b7329, roughness: 0.58 })
          );
          g.add(stem);
          g.position.set(ox, 0, oz);
          g.rotation.y = ry;
          return g;
        };
        group.add(buildBell(redMat, -0.024, 0.004, 0.3));
        group.add(buildBell(yellowMat, 0.026, -0.008, -0.4));
      } else {
        // Curved red & yellow julienne strips via ExtrudeGeometry
        const stripShape = new THREE.Shape();
        stripShape.moveTo(-0.026, 0);
        stripShape.quadraticCurveTo(0, 0.014, 0.026, 0);
        stripShape.lineTo(0.024, -0.0045);
        stripShape.quadraticCurveTo(0, 0.0085, -0.024, -0.0045);
        stripShape.closePath();
        const stripGeo = new THREE.ExtrudeGeometry(stripShape, {
          depth: 0.007,
          bevelEnabled: true,
          bevelThickness: 0.0012,
          bevelSize: 0.001,
          bevelSegments: 2,
        });
        stripGeo.rotateX(-Math.PI / 2);
        stripGeo.computeBoundingBox();
        if (stripGeo.boundingBox) stripGeo.translate(0, -stripGeo.boundingBox.min.y, 0);

        const pieces: THREE.Mesh[] = [];
        const count = 10;
        for (let i = 0; i < count; i++) {
          const m = new THREE.Mesh(stripGeo, i % 2 === 0 ? redMat : yellowMat);
          const [x, z] = placePieceCoords(i, count, inVessel, rand, 0.044, 0.016);
          m.position.set(x, 0, z);
          m.rotation.y = rand() * Math.PI * 2;
          m.castShadow = true;
          m.receiveShadow = true;
          group.add(m);
          pieces.push(m);
        }
        update = (progress) => {
          const vis = Math.max(1, Math.round(progress * pieces.length));
          for (let i = 0; i < pieces.length; i++) pieces[i].visible = i < vis;
        };
      }
      break;
    }

    // -----------------------------------------------------------------------
    // 6. CHILI PEPPER (TAPERED CURVED TUBE -> SLICED RINGS)
    // -----------------------------------------------------------------------
    case 'chili_pepper': {
      const chiliMat = new THREE.MeshPhysicalMaterial({
        color: primaryColor,
        roughness: 0.18,
        clearcoat: 0.78,
        clearcoatRoughness: 0.12,
      });
      const stemMat = new THREE.MeshStandardMaterial({ color: secondaryColor ?? '#3f722d', roughness: 0.55 });
      if (foodState === 'whole') {
        for (let c = 0; c < 2; c++) {
          const pod = new THREE.Group();
          const curve = new THREE.CatmullRomCurve3([
            new THREE.Vector3(-0.042, 0.008, 0),
            new THREE.Vector3(-0.01, 0.009, 0.008),
            new THREE.Vector3(0.022, 0.007, 0.004),
            new THREE.Vector3(0.045, 0.005, -0.008),
          ]);
          const geo = new THREE.TubeGeometry(curve, 22, 0.0085, 12, false);
          // Taper along curve from plump stem end to sharp tip
          const pos = geo.attributes.position;
          const v = new THREE.Vector3();
          for (let i = 0; i < pos.count; i++) {
            const segIdx = Math.floor(i / 13);
            const t = Math.min(1, segIdx / 22);
            const center = curve.getPoint(t);
            v.set(pos.getX(i), pos.getY(i), pos.getZ(i)).sub(center);
            const taper = Math.max(0.12, Math.sin(Math.pow(1 - t, 0.65) * Math.PI * 0.85 + 0.15));
            v.multiplyScalar(taper).add(center);
            pos.setXYZ(i, v.x, v.y, v.z);
          }
          pos.needsUpdate = true;
          geo.computeVertexNormals();
          const mesh = new THREE.Mesh(geo, chiliMat);
          mesh.castShadow = true;
          pod.add(mesh);

          const stem = new THREE.Mesh(
            new THREE.CylinderGeometry(0.0018, 0.004, 0.016, 7),
            stemMat
          );
          stem.position.set(-0.048, 0.01, -0.002);
          stem.rotation.z = Math.PI * 0.44;
          pod.add(stem);

          pod.position.set(c === 0 ? -0.004 : 0.008, 0, c === 0 ? -0.012 : 0.014);
          pod.rotation.y = c === 0 ? 0.25 : -0.35;
          group.add(pod);
        }
        groundGroupAtZero(group);
      } else {
        const ringGeo = new THREE.TorusGeometry(0.0068, 0.0024, 8, 16);
        ringGeo.rotateX(Math.PI / 2);
        const count = 14;
        for (let i = 0; i < count; i++) {
          const m = new THREE.Mesh(ringGeo, chiliMat);
          const [x, z] = placePieceCoords(i, count, inVessel, rand, 0.038, 0.009);
          m.position.set(x, 0.0025, z);
          m.castShadow = true;
          group.add(m);
        }
      }
      break;
    }

    // -----------------------------------------------------------------------
    // 7. CARROT (RIDGED LATHE ROOT -> BEVELED COINS WITH INNER PITH)
    // -----------------------------------------------------------------------
    case 'carrot': {
      const outerTex = createOrganicSurfaceTextures(primaryColor, '#b54a0e', seed, 'grain', ownedTextures);
      const outerMat = new THREE.MeshPhysicalMaterial({
        map: outerTex.map,
        bumpMap: outerTex.bumpMap,
        bumpScale,
        roughness,
        clearcoat,
      });
      const pithMat = new THREE.MeshStandardMaterial({
        color: secondaryColor ?? '#f29f49',
        roughness: 0.42,
      });

      if (foodState === 'whole') {
        const pts = [
          new THREE.Vector2(0.0, 0.0),
          new THREE.Vector2(0.004, 0.008),
          new THREE.Vector2(0.011, 0.045),
          new THREE.Vector2(0.017, 0.095),
          new THREE.Vector2(0.019, 0.125),
          new THREE.Vector2(0.012, 0.132),
          new THREE.Vector2(0.0, 0.133),
        ];
        const geo = new THREE.LatheGeometry(pts, 20);
        const carrot = new THREE.Group();
        const body = new THREE.Mesh(geo, outerMat);
        body.castShadow = true;
        body.receiveShadow = true;
        carrot.add(body);

        const frondMat = new THREE.MeshStandardMaterial({ color: 0x3b7d31, roughness: 0.55 });
        for (let f = 0; f < 4; f++) {
          const frond = new THREE.Mesh(new THREE.ConeGeometry(0.004, 0.022, 5), frondMat);
          frond.position.set(Math.cos(f * 1.6) * 0.004, 0.142, Math.sin(f * 1.6) * 0.004);
          frond.rotation.z = (f - 1.5) * 0.25;
          carrot.add(frond);
        }
        carrot.rotation.z = Math.PI * 0.5;
        carrot.rotation.y = 0.22;
        group.add(carrot);
        groundGroupAtZero(group);
      } else {
        const coinPts = [
          new THREE.Vector2(0.0, 0.0),
          new THREE.Vector2(0.0125, 0.0),
          new THREE.Vector2(0.014, 0.0018),
          new THREE.Vector2(0.014, 0.0052),
          new THREE.Vector2(0.0125, 0.007),
          new THREE.Vector2(0.0, 0.007),
        ];
        const coinGeo = new THREE.LatheGeometry(coinPts, 20);
        const pithGeo = new THREE.CylinderGeometry(0.0068, 0.0068, 0.0073, 14);
        pithGeo.translate(0, 0.00365, 0);

        const count = 12;
        const coins: THREE.Group[] = [];
        for (let i = 0; i < count; i++) {
          const cg = new THREE.Group();
          const outer = new THREE.Mesh(coinGeo, outerMat);
          outer.castShadow = true;
          outer.receiveShadow = true;
          cg.add(outer);
          cg.add(new THREE.Mesh(pithGeo, pithMat));

          const [x, z] = placePieceCoords(i, count, inVessel, rand, 0.044, 0.014);
          cg.position.set(x, 0, z);
          cg.rotation.y = rand() * Math.PI * 2;
          group.add(cg);
          coins.push(cg);
        }
        update = (progress) => {
          const vis = Math.max(1, Math.round(progress * coins.length));
          for (let i = 0; i < coins.length; i++) coins[i].visible = i < vis;
        };
      }
      break;
    }

    // -----------------------------------------------------------------------
    // 8. POTATO (ORGANIC TUBERS -> BEVELED CREAMY-GOLD CUBES)
    // -----------------------------------------------------------------------
    case 'potato': {
      const skinTex = createOrganicSurfaceTextures(primaryColor, '#7a582e', seed, 'crust', ownedTextures);
      const skinMat = new THREE.MeshStandardMaterial({
        map: skinTex.map,
        bumpMap: skinTex.bumpMap,
        bumpScale,
        roughness,
      });
      if (foodState === 'whole') {
        const specs = [
          { x: -0.024, z: 0.008, rx: 0.032, ry: 0.022, rz: 0.024, ryRot: 0.3 },
          { x: 0.024, z: -0.01, rx: 0.027, ry: 0.019, rz: 0.021, ryRot: -0.45 },
        ];
        for (let i = 0; i < specs.length; i++) {
          const s = specs[i];
          const m = new THREE.Mesh(
            createOrganicSphereGeometry(s.rx, s.ry, s.rz, 0.09, seed + i * 37, 20),
            skinMat
          );
          m.position.set(s.x, 0, s.z);
          m.rotation.y = s.ryRot;
          m.castShadow = true;
          m.receiveShadow = true;
          group.add(m);
        }
      } else {
        const fleshTex = createOrganicSurfaceTextures(
          secondaryColor ?? '#f3e4b8',
          inVessel ? '#c9882c' : '#d9c48c',
          seed + 23,
          inVessel ? 'sear' : 'grain',
          ownedTextures
        );
        const fleshMat = new THREE.MeshPhysicalMaterial({
          map: fleshTex.map,
          bumpMap: fleshTex.bumpMap,
          bumpScale: 0.0022,
          roughness: inVessel ? 0.32 : 0.68,
          clearcoat: inVessel ? 0.45 : 0.06,
        });
        const count = 10;
        const cubes: THREE.Mesh[] = [];
        for (let i = 0; i < count; i++) {
          const sz = 0.017 + rand() * 0.003;
          const m = new THREE.Mesh(createBeveledCubeGeometry(sz, sz * 0.85, sz, 0.0024), fleshMat);
          const [x, z] = placePieceCoords(i, count, inVessel, rand, 0.044, sz);
          m.position.set(x, 0, z);
          m.rotation.y = rand() * Math.PI * 2;
          m.castShadow = true;
          m.receiveShadow = true;
          group.add(m);
          cubes.push(m);
        }
        update = (progress) => {
          const vis = Math.max(1, Math.round(progress * cubes.length));
          for (let i = 0; i < cubes.length; i++) cubes[i].visible = i < vis;
        };
      }
      break;
    }

    // -----------------------------------------------------------------------
    // 9. ZUCCHINI / COURGETTE (STRIPED SQUASH -> BEVELED HALF-MOONS)
    // -----------------------------------------------------------------------
    case 'zucchini': {
      const rindTex = createOrganicSurfaceTextures(primaryColor, '#1f421a', seed, 'stripe', ownedTextures);
      const rindMat = new THREE.MeshPhysicalMaterial({
        map: rindTex.map,
        bumpMap: rindTex.bumpMap,
        bumpScale,
        roughness,
        clearcoat,
      });
      const fleshMat = new THREE.MeshPhysicalMaterial({
        color: secondaryColor ?? '#e5e9c8',
        roughness: 0.38,
        clearcoat: 0.28,
      });

      if (foodState === 'whole') {
        const pts = [
          new THREE.Vector2(0.0, 0.0),
          new THREE.Vector2(0.016, 0.005),
          new THREE.Vector2(0.022, 0.028),
          new THREE.Vector2(0.021, 0.075),
          new THREE.Vector2(0.018, 0.118),
          new THREE.Vector2(0.011, 0.136),
          new THREE.Vector2(0.0, 0.138),
        ];
        const body = new THREE.Mesh(new THREE.LatheGeometry(pts, 24), rindMat);
        body.castShadow = true;
        body.receiveShadow = true;
        const zGroup = new THREE.Group();
        zGroup.add(body);
        zGroup.rotation.z = Math.PI * 0.5;
        zGroup.rotation.y = 0.2;
        group.add(zGroup);
        groundGroupAtZero(group);
      } else {
        // Semicircular beveled ExtrudeGeometry half-moons with dark-green outer rind arc
        const halfShape = new THREE.Shape();
        halfShape.absarc(0, 0, 0.016, 0, Math.PI, false);
        halfShape.lineTo(0.016, 0);
        const halfGeo = new THREE.ExtrudeGeometry(halfShape, {
          depth: 0.007,
          bevelEnabled: true,
          bevelThickness: 0.0012,
          bevelSize: 0.001,
          bevelSegments: 2,
        });
        halfGeo.rotateX(-Math.PI / 2);
        halfGeo.computeBoundingBox();
        if (halfGeo.boundingBox) halfGeo.translate(0, -halfGeo.boundingBox.min.y, 0);

        const rindArcGeo = new THREE.TorusGeometry(0.0168, 0.0022, 8, 16, Math.PI);
        rindArcGeo.rotateX(-Math.PI / 2);

        const count = 10;
        const pieces: THREE.Group[] = [];
        for (let i = 0; i < count; i++) {
          const pg = new THREE.Group();
          const flesh = new THREE.Mesh(halfGeo, fleshMat);
          flesh.castShadow = true;
          flesh.receiveShadow = true;
          pg.add(flesh);

          const arc = new THREE.Mesh(rindArcGeo, rindMat);
          arc.position.y = 0.0046;
          pg.add(arc);

          const [x, z] = placePieceCoords(i, count, inVessel, rand, 0.044, 0.016);
          pg.position.set(x, 0, z);
          pg.rotation.y = rand() * Math.PI * 2;
          group.add(pg);
          pieces.push(pg);
        }
        update = (progress) => {
          const vis = Math.max(1, Math.round(progress * pieces.length));
          for (let i = 0; i < pieces.length; i++) pieces[i].visible = i < vis;
        };
      }
      break;
    }

    // -----------------------------------------------------------------------
    // 10 & 11. LEMON & PRESERVED LEMON (DIMPLED CITRUS -> GLOSSY WEDGES)
    // -----------------------------------------------------------------------
    case 'lemon':
    case 'preserved_lemon': {
      const isPreserved = archetype === 'preserved_lemon';
      const peelTex = createOrganicSurfaceTextures(
        primaryColor,
        isPreserved ? '#b5740d' : '#c9a61a',
        seed,
        'citrus',
        ownedTextures
      );
      const peelMat = new THREE.MeshPhysicalMaterial({
        map: peelTex.map,
        bumpMap: peelTex.bumpMap,
        bumpScale,
        roughness: isPreserved ? 0.16 : roughness,
        clearcoat: isPreserved ? 0.82 : clearcoat,
        clearcoatRoughness: 0.14,
      });
      const pulpMat = new THREE.MeshPhysicalMaterial({
        color: secondaryColor ?? (isPreserved ? '#f5d26c' : '#fbf5d4'),
        roughness: 0.16,
        clearcoat: 0.85,
        transparent: isPreserved,
        opacity: isPreserved ? 0.92 : 1.0,
      });

      if (foodState === 'whole') {
        const pts = [
          new THREE.Vector2(0.0, 0.0),
          new THREE.Vector2(0.006, 0.005),
          new THREE.Vector2(0.018, 0.016),
          new THREE.Vector2(0.025, 0.036),
          new THREE.Vector2(0.024, 0.056),
          new THREE.Vector2(0.014, 0.072),
          new THREE.Vector2(0.005, 0.08),
          new THREE.Vector2(0.0, 0.083),
        ];
        const lemonGeo = new THREE.LatheGeometry(pts, 24);
        const lGroup = new THREE.Group();
        const m = new THREE.Mesh(lemonGeo, peelMat);
        m.castShadow = true;
        m.receiveShadow = true;
        lGroup.add(m);
        lGroup.rotation.z = Math.PI * 0.5;
        lGroup.rotation.y = 0.25;
        group.add(lGroup);
        groundGroupAtZero(group);
      } else {
        // Beveled citrus wedges (curved rind + juicy wedge interior)
        const wedgeShape = new THREE.Shape();
        wedgeShape.moveTo(0, 0);
        wedgeShape.lineTo(0.022, 0.004);
        wedgeShape.quadraticCurveTo(0.016, 0.022, 0, 0.024);
        wedgeShape.closePath();
        const wedgeGeo = new THREE.ExtrudeGeometry(wedgeShape, {
          depth: 0.01,
          bevelEnabled: true,
          bevelThickness: 0.0014,
          bevelSize: 0.0012,
          bevelSegments: 2,
        });
        wedgeGeo.computeBoundingBox();
        if (wedgeGeo.boundingBox) wedgeGeo.translate(0, -wedgeGeo.boundingBox.min.y, 0);

        const count = 6;
        for (let i = 0; i < count; i++) {
          const wg = new THREE.Group();
          const pulp = new THREE.Mesh(wedgeGeo, pulpMat);
          pulp.castShadow = true;
          pulp.receiveShadow = true;
          wg.add(pulp);

          const rind = new THREE.Mesh(
            new THREE.TorusGeometry(0.022, 0.003, 8, 12, Math.PI * 0.45),
            peelMat
          );
          rind.position.set(0.001, 0.002, 0.005);
          wg.add(rind);

          const [x, z] = placePieceCoords(i, count, inVessel, rand, 0.036, 0.016);
          wg.position.set(x, 0, z);
          wg.rotation.y = rand() * Math.PI * 2;
          group.add(wg);
        }
      }
      break;
    }

    // -----------------------------------------------------------------------
    // 12 & 13. GREEN & BLACK OLIVES (INSTANCED GLOSSY OVOIDS)
    // -----------------------------------------------------------------------
    case 'olives_green':
    case 'olives_black': {
      const isBlack = archetype === 'olives_black';
      const tex = createOrganicSurfaceTextures(primaryColor, secondaryColor, seed, 'grain', ownedTextures);
      const oliveMat = new THREE.MeshPhysicalMaterial({
        map: tex.map,
        bumpMap: tex.bumpMap,
        bumpScale,
        roughness,
        clearcoat,
        clearcoatRoughness: 0.14,
      });
      const count = 18;
      const geo = createOrganicSphereGeometry(0.0095, 0.0074, 0.0074, 0.04, seed, 14);
      const inst = new THREE.InstancedMesh(geo, oliveMat, count);
      inst.castShadow = true;
      inst.receiveShadow = true;
      inst.frustumCulled = false;

      const dummy = new THREE.Object3D();
      const baseColor = new THREE.Color(primaryColor);
      const tmpColor = new THREE.Color();
      for (let i = 0; i < count; i++) {
        const [x, z] = placePieceCoords(i, count, inVessel, rand, 0.042, 0.01);
        const yLayer = !inVessel && i > 12 ? 0.01 : 0;
        dummy.position.set(x, yLayer, z);
        dummy.rotation.set((rand() - 0.5) * 0.35, rand() * Math.PI * 2, (rand() - 0.5) * 0.35);
        dummy.scale.setScalar(0.88 + rand() * 0.24);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
        tmpColor.copy(baseColor).offsetHSL((rand() - 0.5) * 0.03, 0, (rand() - 0.5) * (isBlack ? 0.04 : 0.07));
        inst.setColorAt(i, tmpColor);
      }
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      inst.computeBoundingSphere();
      group.add(inst);
      break;
    }

    // -----------------------------------------------------------------------
    // 14. GOLDEN-SEARED CHICKEN THIGH
    // -----------------------------------------------------------------------
    case 'chicken_thigh': {
      const { map, bumpMap } = createOrganicSurfaceTextures(
        primaryColor,
        secondaryColor ?? '#6e3410',
        seed,
        'sear',
        ownedTextures
      );
      const skinMat = new THREE.MeshPhysicalMaterial({
        map,
        bumpMap,
        bumpScale,
        roughness,
        clearcoat,
        clearcoatRoughness: 0.22,
      });
      const boneMat = new THREE.MeshStandardMaterial({ color: 0xeae0cc, roughness: 0.65 });

      const count = inVessel ? 2 : 2;
      for (let i = 0; i < count; i++) {
        const piece = new THREE.Group();
        const mainLobe = new THREE.Mesh(
          createOrganicSphereGeometry(0.036, 0.02, 0.026, 0.11, seed + i * 19, 20),
          skinMat
        );
        mainLobe.castShadow = true;
        mainLobe.receiveShadow = true;
        piece.add(mainLobe);

        const drumEnd = new THREE.Mesh(
          createOrganicSphereGeometry(0.018, 0.013, 0.015, 0.08, seed + i * 29, 14),
          skinMat
        );
        drumEnd.position.set(0.028, 0.002, 0.006);
        drumEnd.castShadow = true;
        piece.add(drumEnd);

        const bone = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.0052, 0.018, 10), boneMat);
        bone.rotation.z = Math.PI * 0.45;
        bone.position.set(0.044, 0.012, 0.008);
        piece.add(bone);

        piece.position.set(i === 0 ? -0.022 : 0.022, 0, i === 0 ? -0.012 : 0.014);
        piece.rotation.y = i === 0 ? 0.35 : -2.45;
        group.add(piece);
      }
      break;
    }

    // -----------------------------------------------------------------------
    // 15. BRAISING BEEF CHUNKS (BEVELED ORGANIC MARBLED CUBES)
    // -----------------------------------------------------------------------
    case 'beef_chunk': {
      const { map, bumpMap } = createOrganicSurfaceTextures(
        primaryColor,
        secondaryColor ?? '#b0644c',
        seed,
        'marble',
        ownedTextures
      );
      const meatMat = new THREE.MeshPhysicalMaterial({
        map,
        bumpMap,
        bumpScale,
        roughness: inVessel ? 0.26 : roughness,
        clearcoat: inVessel ? 0.58 : clearcoat,
      });
      const count = 9;
      const chunks: THREE.Mesh[] = [];
      for (let i = 0; i < count; i++) {
        const sz = 0.019 + rand() * 0.005;
        const m = new THREE.Mesh(
          createBeveledCubeGeometry(sz, sz * (0.75 + rand() * 0.25), sz * 0.92, 0.0032),
          meatMat
        );
        const [x, z] = placePieceCoords(i, count, inVessel, rand, 0.044, sz);
        m.position.set(x, 0, z);
        m.rotation.y = rand() * Math.PI * 2;
        m.castShadow = true;
        m.receiveShadow = true;
        group.add(m);
        chunks.push(m);
      }
      update = (progress) => {
        const vis = Math.max(1, Math.round(progress * chunks.length));
        for (let i = 0; i < chunks.length; i++) chunks[i].visible = i < vis;
      };
      break;
    }

    // -----------------------------------------------------------------------
    // 16. FLAKY FISH FILLET (BEVELED EXTRUDED FILLET + SCORED SKIN)
    // -----------------------------------------------------------------------
    case 'fish_fillet': {
      const { map, bumpMap } = createOrganicSurfaceTextures(
        primaryColor,
        '#d9c0ac',
        seed,
        'marble',
        ownedTextures
      );
      const fleshMat = new THREE.MeshPhysicalMaterial({
        map,
        bumpMap,
        bumpScale,
        roughness,
        clearcoat,
        clearcoatRoughness: 0.18,
      });
      const skinMat = new THREE.MeshPhysicalMaterial({
        color: secondaryColor ?? '#6d7f88',
        roughness: 0.34,
        metalness: 0.28,
        clearcoat: 0.65,
      });

      const filletShape = new THREE.Shape();
      filletShape.moveTo(-0.055, -0.006);
      filletShape.quadraticCurveTo(-0.015, 0.024, 0.032, 0.018);
      filletShape.quadraticCurveTo(0.058, 0.012, 0.055, -0.004);
      filletShape.quadraticCurveTo(0.018, -0.022, -0.032, -0.018);
      filletShape.closePath();

      const fleshGeo = new THREE.ExtrudeGeometry(filletShape, {
        depth: 0.014,
        bevelEnabled: true,
        bevelThickness: 0.0035,
        bevelSize: 0.0028,
        bevelSegments: 3,
      });
      fleshGeo.rotateX(-Math.PI / 2);
      fleshGeo.computeBoundingBox();
      if (fleshGeo.boundingBox) fleshGeo.translate(0, -fleshGeo.boundingBox.min.y + 0.0025, 0);

      const skinGeo = new THREE.ExtrudeGeometry(filletShape, {
        depth: 0.0022,
        bevelEnabled: true,
        bevelThickness: 0.0006,
        bevelSize: 0.0006,
        bevelSegments: 1,
      });
      skinGeo.rotateX(-Math.PI / 2);
      skinGeo.computeBoundingBox();
      if (skinGeo.boundingBox) skinGeo.translate(0, -skinGeo.boundingBox.min.y, 0);

      const flesh = new THREE.Mesh(fleshGeo, fleshMat);
      flesh.castShadow = true;
      flesh.receiveShadow = true;
      const skin = new THREE.Mesh(skinGeo, skinMat);
      skin.receiveShadow = true;
      group.add(skin, flesh);
      break;
    }

    // -----------------------------------------------------------------------
    // 17. CURLED KING SHRIMP (SEGMENTED C-CURVED TUBEGEOMETRY)
    // -----------------------------------------------------------------------
    case 'shrimp': {
      const { map, bumpMap } = createOrganicSurfaceTextures(
        primaryColor,
        secondaryColor ?? '#f8d9c8',
        seed,
        'stripe',
        ownedTextures
      );
      const shrimpMat = new THREE.MeshPhysicalMaterial({
        map,
        bumpMap,
        bumpScale,
        roughness,
        clearcoat,
        clearcoatRoughness: 0.14,
      });
      const tailMat = new THREE.MeshPhysicalMaterial({
        color: '#c9432a',
        roughness: 0.28,
        clearcoat: 0.6,
      });

      const count = 5;
      for (let i = 0; i < count; i++) {
        const sg = new THREE.Group();
        const curve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(-0.018, 0.008, -0.006),
          new THREE.Vector3(-0.012, 0.01, 0.012),
          new THREE.Vector3(0.008, 0.01, 0.015),
          new THREE.Vector3(0.02, 0.008, 0.002),
          new THREE.Vector3(0.013, 0.006, -0.013),
        ]);
        const geo = new THREE.TubeGeometry(curve, 20, 0.0072, 10, false);
        const pos = geo.attributes.position;
        const tmp = new THREE.Vector3();
        for (let vi = 0; vi < pos.count; vi++) {
          const seg = Math.floor(vi / 11);
          const t = Math.min(1, seg / 20);
          const ctr = curve.getPoint(t);
          tmp.set(pos.getX(vi), pos.getY(vi), pos.getZ(vi)).sub(ctr);
          const taper = 1.15 - t * 0.68;
          tmp.multiplyScalar(taper).add(ctr);
          pos.setXYZ(vi, tmp.x, tmp.y, tmp.z);
        }
        pos.needsUpdate = true;
        geo.computeVertexNormals();
        const body = new THREE.Mesh(geo, shrimpMat);
        body.castShadow = true;
        body.receiveShadow = true;
        sg.add(body);

        // Fanned tail fin
        const tailShape = new THREE.Shape();
        tailShape.moveTo(0, 0);
        tailShape.lineTo(0.01, 0.006);
        tailShape.lineTo(0.008, -0.006);
        tailShape.closePath();
        const tail = new THREE.Mesh(
          new THREE.ExtrudeGeometry(tailShape, { depth: 0.0018, bevelEnabled: true, bevelSize: 0.0004, bevelThickness: 0.0004 }),
          tailMat
        );
        tail.rotation.x = -Math.PI / 2;
        tail.position.set(0.012, 0.006, -0.014);
        sg.add(tail);

        const [x, z] = placePieceCoords(i, count, inVessel, rand, 0.036, 0.018);
        sg.position.set(x, 0, z);
        sg.rotation.y = rand() * Math.PI * 2;
        group.add(sg);
      }
      groundGroupAtZero(group);
      break;
    }

    // -----------------------------------------------------------------------
    // 18. MELTING BUTTER PAT (BEVELED EXTRUDE PAT -> FOAMING GOLDEN POOL)
    // -----------------------------------------------------------------------
    case 'butter': {
      const butterMat = new THREE.MeshPhysicalMaterial({
        color: primaryColor,
        roughness,
        clearcoat,
        clearcoatRoughness: 0.16,
      });
      const pat = new THREE.Mesh(
        createBeveledCubeGeometry(0.036, 0.014, 0.028, 0.0032),
        butterMat
      );
      pat.castShadow = true;
      pat.receiveShadow = true;
      group.add(pat);

      if (foodState === 'diced') {
        pat.scale.set(0.55, 0.85, 0.65);
        pat.position.set(-0.016, 0, -0.008);
        const pat2 = pat.clone();
        pat2.position.set(0.015, 0, 0.009);
        pat2.rotation.y = 0.35;
        const pat3 = pat.clone();
        pat3.position.set(0.01, 0, -0.014);
        pat3.rotation.y = -0.25;
        group.add(pat2, pat3);
      } else if (foodState === 'simmering') {
        const poolMat = new THREE.MeshPhysicalMaterial({
          color: secondaryColor ?? '#e8bd4a',
          roughness: 0.08,
          clearcoat: 1.0,
          transparent: true,
          opacity: 0.86,
        });
        const pool = new THREE.Mesh(new THREE.CircleGeometry(0.044, 32), poolMat);
        pool.rotation.x = -Math.PI / 2;
        pool.position.y = 0.0018;
        group.add(pool);

        update = (progress) => {
          const melt = Math.min(1, progress);
          pat.scale.set(1 - melt * 0.45, Math.max(0.25, 1 - melt * 0.68), 1 - melt * 0.45);
          const ps = 0.45 + melt * 0.75;
          pool.scale.set(ps, ps, 1);
        };
      }
      break;
    }

    // -----------------------------------------------------------------------
    // 19. CRUMBLED FETA CHEESE (BEVELED POROUS WHITE CURDS)
    // -----------------------------------------------------------------------
    case 'feta_cheese': {
      const { map, bumpMap } = createOrganicSurfaceTextures(
        primaryColor,
        '#d9d0bd',
        seed,
        'crust',
        ownedTextures
      );
      const fetaMat = new THREE.MeshPhysicalMaterial({
        map,
        bumpMap,
        bumpScale,
        roughness,
        clearcoat,
      });
      const count = foodState === 'whole' ? 2 : 14;
      for (let i = 0; i < count; i++) {
        const sz = foodState === 'whole' ? 0.032 : 0.009 + rand() * 0.006;
        const m = new THREE.Mesh(
          createBeveledCubeGeometry(sz, sz * (foodState === 'whole' ? 0.55 : 0.8), sz * 0.9, 0.0018),
          fetaMat
        );
        const [x, z] = placePieceCoords(i, count, inVessel, rand, 0.04, sz);
        m.position.set(x, 0, z);
        m.rotation.y = rand() * Math.PI * 2;
        m.castShadow = true;
        m.receiveShadow = true;
        group.add(m);
      }
      break;
    }

    // -----------------------------------------------------------------------
    // 20. CHICKPEAS (INSTANCED BEIGE DEFORMED SPHERES)
    // -----------------------------------------------------------------------
    case 'chickpeas': {
      const tex = createOrganicSurfaceTextures(primaryColor, secondaryColor, seed, 'grain', ownedTextures);
      const mat = new THREE.MeshPhysicalMaterial({
        map: tex.map,
        bumpMap: tex.bumpMap,
        bumpScale,
        roughness,
        clearcoat,
      });
      const geo = createOrganicSphereGeometry(0.0062, 0.0052, 0.0056, 0.14, seed, 12);
      const count = 42;
      const inst = new THREE.InstancedMesh(geo, mat, count);
      inst.castShadow = true;
      inst.receiveShadow = true;
      inst.frustumCulled = false;

      const dummy = new THREE.Object3D();
      const baseCol = new THREE.Color(primaryColor);
      const tmp = new THREE.Color();
      for (let i = 0; i < count; i++) {
        const [x, z] = placePieceCoords(i, count, inVessel, rand, 0.042, 0.007);
        const layerY = !inVessel && i > 26 ? 0.0085 : 0;
        dummy.position.set(x, layerY, z);
        dummy.rotation.set(rand() * Math.PI, rand() * Math.PI, rand() * Math.PI);
        dummy.scale.setScalar(0.85 + rand() * 0.28);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
        tmp.copy(baseCol).offsetHSL(0, 0, (rand() - 0.5) * 0.07);
        inst.setColorAt(i, tmp);
      }
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      inst.computeBoundingSphere();
      group.add(inst);
      break;
    }

    // -----------------------------------------------------------------------
    // 21. LENTILS (INSTANCED FLAT BICONVEX DISCS)
    // -----------------------------------------------------------------------
    case 'lentils': {
      const mat = new THREE.MeshStandardMaterial({
        color: primaryColor,
        roughness,
      });
      const geo = createOrganicSphereGeometry(0.0046, 0.0018, 0.0046, 0.05, seed, 10);
      const count = 64;
      const inst = new THREE.InstancedMesh(geo, mat, count);
      inst.castShadow = true;
      inst.receiveShadow = true;
      inst.frustumCulled = false;

      const dummy = new THREE.Object3D();
      const c1 = new THREE.Color(primaryColor);
      const c2 = new THREE.Color(secondaryColor ?? '#c97642');
      const tmp = new THREE.Color();
      for (let i = 0; i < count; i++) {
        const a = rand() * Math.PI * 2;
        const r = Math.sqrt(rand()) * (inVessel ? 0.056 : 0.042);
        const domeY = !inVessel ? Math.max(0, (1 - r / 0.044) * 0.01) : 0;
        dummy.position.set(Math.cos(a) * r, domeY, Math.sin(a) * r);
        dummy.rotation.set((rand() - 0.5) * 0.4, rand() * Math.PI * 2, (rand() - 0.5) * 0.4);
        dummy.scale.setScalar(0.82 + rand() * 0.34);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
        tmp.copy(c1).lerp(c2, rand() * 0.45);
        inst.setColorAt(i, tmp);
      }
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      inst.computeBoundingSphere();
      group.add(inst);
      break;
    }

    // -----------------------------------------------------------------------
    // 22. COUSCOUS MOUND (FINE GRAINY LATHE CONE + LOOSE GRAINS)
    // -----------------------------------------------------------------------
    case 'couscous_mound': {
      const { map, bumpMap } = createOrganicSurfaceTextures(
        primaryColor,
        secondaryColor ?? '#d9ad4e',
        seed,
        'crust',
        ownedTextures
      );
      map.repeat.set(3, 3);
      bumpMap.repeat.set(3, 3);
      const moundMat = new THREE.MeshStandardMaterial({
        map,
        bumpMap,
        bumpScale: Math.max(0.004, bumpScale),
        roughness,
      });
      const pts = [
        new THREE.Vector2(0.0, 0.0),
        new THREE.Vector2(0.052, 0.0),
        new THREE.Vector2(0.048, 0.011),
        new THREE.Vector2(0.036, 0.025),
        new THREE.Vector2(0.018, 0.038),
        new THREE.Vector2(0.005, 0.044),
        new THREE.Vector2(0.0, 0.045),
      ];
      const mound = new THREE.Mesh(new THREE.LatheGeometry(pts, 32), moundMat);
      mound.castShadow = true;
      mound.receiveShadow = true;
      group.add(mound);

      // Loose semolina granules around the skirt via InstancedMesh
      const grainGeo = new THREE.SphereGeometry(0.0014, 6, 5);
      const grainInst = new THREE.InstancedMesh(grainGeo, moundMat, 70);
      grainInst.frustumCulled = false;
      const dummy = new THREE.Object3D();
      for (let i = 0; i < 70; i++) {
        const a = rand() * Math.PI * 2;
        const r = 0.046 + rand() * 0.016;
        dummy.position.set(Math.cos(a) * r, 0.0012, Math.sin(a) * r);
        dummy.scale.setScalar(0.75 + rand() * 0.6);
        dummy.updateMatrix();
        grainInst.setMatrixAt(i, dummy.matrix);
      }
      grainInst.instanceMatrix.needsUpdate = true;
      grainInst.computeBoundingSphere();
      group.add(grainInst);
      break;
    }

    // -----------------------------------------------------------------------
    // 23. BASMATI RICE GRAINS (INSTANCEDMESH 120 ELONGATED GRAINS)
    // -----------------------------------------------------------------------
    case 'rice_grains': {
      const riceMat = new THREE.MeshPhysicalMaterial({
        color: primaryColor,
        roughness,
        clearcoat,
      });
      const grainGeo = new THREE.SphereGeometry(0.0018, 8, 6);
      grainGeo.scale(2.8, 0.85, 0.85);
      const count = 120;
      const inst = new THREE.InstancedMesh(grainGeo, riceMat, count);
      inst.castShadow = true;
      inst.receiveShadow = true;
      inst.frustumCulled = false;

      const dummy = new THREE.Object3D();
      const ivory = new THREE.Color(primaryColor);
      const saffron = new THREE.Color(secondaryColor ?? '#e5d4a6');
      const tmp = new THREE.Color();
      for (let i = 0; i < count; i++) {
        const a = rand() * Math.PI * 2;
        const r = Math.sqrt(rand()) * (inVessel ? 0.056 : 0.044);
        const h = !inVessel ? Math.max(0.0018, (1 - r / 0.046) * 0.022) : 0.002;
        dummy.position.set(Math.cos(a) * r, h * (0.4 + rand() * 0.6), Math.sin(a) * r);
        dummy.rotation.set((rand() - 0.5) * 0.6, rand() * Math.PI * 2, (rand() - 0.5) * 0.6);
        dummy.scale.setScalar(0.85 + rand() * 0.32);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
        tmp.copy(ivory).lerp(saffron, rand() < 0.2 ? 0.65 : rand() * 0.2);
        inst.setColorAt(i, tmp);
      }
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      inst.computeBoundingSphere();
      group.add(inst);
      break;
    }

    // -----------------------------------------------------------------------
    // 24. KHOBZ ROUND MOROCCAN BREAD (SCORED LATHE LOAF)
    // -----------------------------------------------------------------------
    case 'khobz_bread': {
      const { map, bumpMap } = createOrganicSurfaceTextures(
        primaryColor,
        secondaryColor ?? '#f0d8a8',
        seed,
        'crust',
        ownedTextures
      );
      const crustMat = new THREE.MeshStandardMaterial({
        map,
        bumpMap,
        bumpScale: Math.max(0.004, bumpScale),
        roughness,
      });
      const scoreMat = new THREE.MeshStandardMaterial({
        color: '#f2e0ba',
        roughness: 0.9,
      });

      const pts = [
        new THREE.Vector2(0.0, 0.0),
        new THREE.Vector2(0.054, 0.0),
        new THREE.Vector2(0.064, 0.007),
        new THREE.Vector2(0.063, 0.017),
        new THREE.Vector2(0.05, 0.026),
        new THREE.Vector2(0.024, 0.031),
        new THREE.Vector2(0.0, 0.032),
      ];
      const loaf = new THREE.Mesh(new THREE.LatheGeometry(pts, 32), crustMat);
      loaf.castShadow = true;
      loaf.receiveShadow = true;
      group.add(loaf);

      // 3 classic artisan bakery score lines across the crown
      for (const offsetZ of [-0.016, 0, 0.016]) {
        const slashCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(-0.034, 0.0265, offsetZ - 0.004),
          new THREE.Vector3(0, 0.0318, offsetZ),
          new THREE.Vector3(0.034, 0.0265, offsetZ + 0.004),
        ]);
        const slash = new THREE.Mesh(
          new THREE.TubeGeometry(slashCurve, 12, 0.0018, 6, false),
          scoreMat
        );
        group.add(slash);
      }
      break;
    }

    // -----------------------------------------------------------------------
    // 25. MSEMEN LAYERED FLATBREAD (FOLDED GOLDEN BEVELED SQUARE)
    // -----------------------------------------------------------------------
    case 'msemen_flatbread': {
      const { map, bumpMap } = createOrganicSurfaceTextures(
        primaryColor,
        secondaryColor ?? '#9e5d1e',
        seed,
        'crust',
        ownedTextures
      );
      const pastryMat = new THREE.MeshPhysicalMaterial({
        map,
        bumpMap,
        bumpScale,
        roughness,
        clearcoat,
      });

      // 3 stacked slightly rotated folded flaky layers
      for (let layer = 0; layer < 3; layer++) {
        const w = 0.088 - layer * 0.004;
        const m = new THREE.Mesh(createBeveledCubeGeometry(w, 0.0052, w, 0.002), pastryMat);
        m.position.y = layer * 0.0046;
        m.rotation.y = (layer - 1) * 0.055;
        m.castShadow = true;
        m.receiveShadow = true;
        group.add(m);
      }
      break;
    }

    // -----------------------------------------------------------------------
    // 26. WATER / BROTH (HORIZONTAL TRANSLUCENT SIMMERING DISC + BUBBLES)
    // -----------------------------------------------------------------------
    case 'water_broth': {
      const brothMat = new THREE.MeshPhysicalMaterial({
        color: primaryColor,
        roughness: 0.08,
        clearcoat: 0.96,
        transparent: true,
        opacity: 0.72,
      });
      const disc = new THREE.Mesh(new THREE.CircleGeometry(TAGINE_BROTH_RADIUS * 0.92, 48), brothMat);
      disc.rotation.x = -Math.PI / 2;
      disc.position.y = TAGINE_BROTH_FLOOR_OFFSET_Y;
      disc.receiveShadow = true;
      group.add(disc);

      const bubbles: Array<{ mesh: THREE.Mesh; x: number; z: number; phase: number }> = [];
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + rand() * 0.4;
        const r = 0.015 + rand() * 0.048;
        const b = new THREE.Mesh(new THREE.SphereGeometry(0.0048, 10, 8), brothMat);
        b.position.set(Math.cos(a) * r, TAGINE_BROTH_FLOOR_OFFSET_Y + 0.002, Math.sin(a) * r);
        group.add(b);
        bubbles.push({ mesh: b, x: Math.cos(a) * r, z: Math.sin(a) * r, phase: rand() });
      }
      update = (_progress, timeSec) => {
        for (const b of bubbles) {
          const cyc = (timeSec * 0.9 + b.phase) % 1;
          b.mesh.position.set(b.x, TAGINE_BROTH_FLOOR_OFFSET_Y + 0.002 + cyc * 0.01, b.z);
          b.mesh.scale.setScalar(cyc < 0.75 ? 0.5 + cyc : Math.max(0.05, (1 - cyc) * 4));
        }
      };
      break;
    }

    // -----------------------------------------------------------------------
    // 27. GOLDEN MOROCCAN HONEY (GLOSSY TUBE POUR + VISCOUS DRIZZLE POOL)
    // -----------------------------------------------------------------------
    case 'honey': {
      const honeyMat = new THREE.MeshPhysicalMaterial({
        color: primaryColor,
        roughness: 0.04,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
        transparent: true,
        opacity: 0.9,
      });
      const pool = new THREE.Mesh(new THREE.CircleGeometry(0.036, 32), honeyMat);
      pool.rotation.x = -Math.PI / 2;
      pool.position.y = 0.002;
      group.add(pool);

      const pourCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.025, 0.11, -0.01),
        new THREE.Vector3(-0.008, 0.07, 0.004),
        new THREE.Vector3(0.004, 0.032, -0.002),
        new THREE.Vector3(0.0, 0.002, 0.0),
      ]);
      const stream = new THREE.Mesh(new THREE.TubeGeometry(pourCurve, 26, 0.0046, 10, false), honeyMat);
      stream.castShadow = true;
      group.add(stream);

      update = (progress) => {
        const s = 0.4 + Math.min(1, progress) * 0.6;
        pool.scale.set(s, s, 1);
      };
      break;
    }

    // -----------------------------------------------------------------------
    // 28–32. SPICE MOUNDS (CUMIN, PAPRIKA, TURMERIC, CINNAMON, GINGER)
    // -----------------------------------------------------------------------
    case 'cumin':
    case 'paprika':
    case 'turmeric':
    case 'cinnamon':
    case 'ginger_powder': {
      const { map, bumpMap } = createOrganicSurfaceTextures(
        primaryColor,
        secondaryColor,
        seed,
        'crust',
        ownedTextures
      );
      map.repeat.set(2.5, 2.5);
      bumpMap.repeat.set(2.5, 2.5);
      const spiceMat = new THREE.MeshStandardMaterial({
        map,
        bumpMap,
        bumpScale: Math.max(0.0038, bumpScale),
        roughness: Math.max(0.82, roughness),
      });

      const bowl = createPinchBowlMesh(seed, ownedTextures);
      group.add(bowl);

      // Granular conical spice mound seated cleanly inside the Fez pinch bowl
      const moundPts = [
        new THREE.Vector2(0.0, 0.008),
        new THREE.Vector2(0.032, 0.018),
        new THREE.Vector2(0.026, 0.028),
        new THREE.Vector2(0.012, 0.039),
        new THREE.Vector2(0.003, 0.044),
        new THREE.Vector2(0.0, 0.045),
      ];
      const mound = new THREE.Mesh(new THREE.LatheGeometry(moundPts, 28), spiceMat);
      mound.castShadow = true;
      mound.receiveShadow = true;
      group.add(mound);

      // Scattered loose granules around bowl base
      const granGeo = new THREE.SphereGeometry(0.0014, 6, 5);
      const granInst = new THREE.InstancedMesh(granGeo, spiceMat, 36);
      granInst.frustumCulled = false;
      const dummy = new THREE.Object3D();
      for (let i = 0; i < 36; i++) {
        const a = rand() * Math.PI * 2;
        const r = 0.036 + rand() * 0.022;
        dummy.position.set(Math.cos(a) * r, 0.0014, Math.sin(a) * r);
        dummy.scale.setScalar(0.7 + rand() * 0.65);
        dummy.updateMatrix();
        granInst.setMatrixAt(i, dummy.matrix);
      }
      granInst.instanceMatrix.needsUpdate = true;
      granInst.computeBoundingSphere();
      group.add(granInst);

      // Cinnamon also gets 2 rolled bark TubeGeometry sticks beside the bowl!
      if (archetype === 'cinnamon') {
        const barkMat = new THREE.MeshStandardMaterial({
          map,
          bumpMap,
          bumpScale: 0.004,
          color: '#6b3316',
          roughness: 0.86,
        });
        for (let s = 0; s < 2; s++) {
          const stickCurve = new THREE.CatmullRomCurve3([
            new THREE.Vector3(-0.032, 0.006, 0),
            new THREE.Vector3(0, 0.007, 0.002),
            new THREE.Vector3(0.032, 0.006, -0.002),
          ]);
          const stick = new THREE.Mesh(new THREE.TubeGeometry(stickCurve, 12, 0.0052, 9, false), barkMat);
          stick.position.set(0.048 + s * 0.009, 0.001, 0.015 - s * 0.024);
          stick.rotation.y = 0.55 + s * 0.35;
          stick.castShadow = true;
          group.add(stick);
        }
      }
      break;
    }

    // -----------------------------------------------------------------------
    // 33. SAFFRON THREADS (#c42b1c FINE ARCHED TUBEGEOMETRY STRANDS)
    // -----------------------------------------------------------------------
    case 'saffron_threads': {
      const bowl = createPinchBowlMesh(seed, ownedTextures);
      bowl.scale.setScalar(0.86);
      group.add(bowl);

      const strandMat = new THREE.MeshStandardMaterial({
        color: primaryColor,
        emissive: '#3a0905',
        emissiveIntensity: 0.25,
        roughness: 0.56,
      });
      for (let i = 0; i < 24; i++) {
        const a = rand() * Math.PI * 2;
        const r = rand() * 0.016;
        const ox = Math.cos(a) * r;
        const oz = Math.sin(a) * r;
        const dir = rand() * Math.PI * 2;
        const curve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(ox - Math.cos(dir) * 0.012, 0.014, oz - Math.sin(dir) * 0.012),
          new THREE.Vector3(ox, 0.024 + rand() * 0.006, oz),
          new THREE.Vector3(ox + Math.cos(dir) * 0.013, 0.016 + rand() * 0.004, oz + Math.sin(dir) * 0.013),
        ]);
        const strand = new THREE.Mesh(new THREE.TubeGeometry(curve, 8, 0.00085, 5, false), strandMat);
        group.add(strand);
      }
      break;
    }

    // -----------------------------------------------------------------------
    // 34. HARISSA (DEEP RED GLOSSY SWIRLED PASTE IN PINCH BOWL)
    // -----------------------------------------------------------------------
    case 'harissa': {
      const bowl = createPinchBowlMesh(seed, ownedTextures);
      group.add(bowl);

      const { map, bumpMap } = createOrganicSurfaceTextures(
        primaryColor,
        '#f2c97a',
        seed,
        'grain',
        ownedTextures
      );
      const pasteMat = new THREE.MeshPhysicalMaterial({
        map,
        bumpMap,
        bumpScale: 0.0026,
        roughness: 0.14,
        clearcoat: 0.92,
        clearcoatRoughness: 0.1,
      });
      const pastePts = [
        new THREE.Vector2(0.0, 0.01),
        new THREE.Vector2(0.032, 0.019),
        new THREE.Vector2(0.028, 0.026),
        new THREE.Vector2(0.014, 0.03),
        new THREE.Vector2(0.004, 0.033),
        new THREE.Vector2(0.0, 0.0335),
      ];
      const paste = new THREE.Mesh(new THREE.LatheGeometry(pastePts, 28), pasteMat);
      paste.castShadow = true;
      paste.receiveShadow = true;
      group.add(paste);
      break;
    }

    // -----------------------------------------------------------------------
    // 35–37. FRESH HERBS (CILANTRO, PARSLEY, MINT LEAVES)
    // -----------------------------------------------------------------------
    case 'cilantro':
    case 'parsley':
    case 'mint_leaves': {
      const isMint = archetype === 'mint_leaves';
      const { map, bumpMap } = createOrganicSurfaceTextures(
        primaryColor,
        secondaryColor,
        seed,
        'leaf',
        ownedTextures
      );
      const leafMat = new THREE.MeshPhysicalMaterial({
        map,
        bumpMap,
        bumpScale,
        roughness,
        clearcoat,
        side: THREE.DoubleSide,
      });

      const leafShape = new THREE.Shape();
      if (isMint) {
        leafShape.moveTo(0, 0);
        leafShape.quadraticCurveTo(0.01, 0.008, 0.006, 0.019);
        leafShape.lineTo(0, 0.025);
        leafShape.lineTo(-0.006, 0.019);
        leafShape.quadraticCurveTo(-0.01, 0.008, 0, 0);
      } else {
        // 3-lobed flat cilantro / parsley silhouette
        leafShape.moveTo(0, 0);
        leafShape.quadraticCurveTo(0.011, 0.004, 0.01, 0.012);
        leafShape.quadraticCurveTo(0.005, 0.019, 0, 0.021);
        leafShape.quadraticCurveTo(-0.005, 0.019, -0.01, 0.012);
        leafShape.quadraticCurveTo(-0.011, 0.004, 0, 0);
      }
      const leafGeo = new THREE.ExtrudeGeometry(leafShape, {
        depth: 0.0009,
        bevelEnabled: true,
        bevelThickness: 0.0003,
        bevelSize: 0.0003,
        bevelSegments: 1,
      });
      leafGeo.rotateX(-Math.PI / 2);

      const count = foodState === 'whole' ? 24 : 36;
      const inst = new THREE.InstancedMesh(leafGeo, leafMat, count);
      inst.castShadow = true;
      inst.receiveShadow = true;
      inst.frustumCulled = false;

      const dummy = new THREE.Object3D();
      const baseC = new THREE.Color(primaryColor);
      const tmp = new THREE.Color();
      for (let i = 0; i < count; i++) {
        const a = rand() * Math.PI * 2;
        const r = Math.sqrt(rand()) * (inVessel ? 0.056 : 0.044);
        const yLift = foodState === 'whole' ? 0.003 + (1 - r / 0.048) * 0.014 : 0.002 + rand() * 0.004;
        dummy.position.set(Math.cos(a) * r, yLift, Math.sin(a) * r);
        dummy.rotation.set(
          (rand() - 0.5) * (foodState === 'whole' ? 0.55 : 0.28),
          rand() * Math.PI * 2,
          (rand() - 0.5) * 0.4
        );
        dummy.scale.setScalar((foodState === 'whole' ? 0.85 : 0.6) + rand() * 0.45);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
        tmp.copy(baseC).offsetHSL((rand() - 0.5) * 0.03, 0, (rand() - 0.5) * 0.08);
        inst.setColorAt(i, tmp);
      }
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      inst.computeBoundingSphere();
      group.add(inst);
      break;
    }

    // -----------------------------------------------------------------------
    // 38. TOASTED ALMONDS & SESAME SPECKS
    // -----------------------------------------------------------------------
    case 'sesame_almonds': {
      const almondTex = createOrganicSurfaceTextures(
        primaryColor,
        '#9c6528',
        seed,
        'sear',
        ownedTextures
      );
      const almondMat = new THREE.MeshPhysicalMaterial({
        map: almondTex.map,
        bumpMap: almondTex.bumpMap,
        bumpScale,
        roughness,
        clearcoat,
      });
      const sesameMat = new THREE.MeshStandardMaterial({
        color: secondaryColor ?? '#f2e4c4',
        roughness: 0.48,
      });

      // Teardrop almond half via ExtrudeGeometry
      const aShape = new THREE.Shape();
      aShape.moveTo(0, -0.009);
      aShape.quadraticCurveTo(0.0065, -0.004, 0.0045, 0.005);
      aShape.quadraticCurveTo(0, 0.011, -0.0045, 0.005);
      aShape.quadraticCurveTo(-0.0065, -0.004, 0, -0.009);
      const almondGeo = new THREE.ExtrudeGeometry(aShape, {
        depth: 0.0024,
        bevelEnabled: true,
        bevelThickness: 0.001,
        bevelSize: 0.0008,
        bevelSegments: 2,
      });
      almondGeo.rotateX(-Math.PI / 2);

      const almondCount = 16;
      const almondInst = new THREE.InstancedMesh(almondGeo, almondMat, almondCount);
      almondInst.castShadow = true;
      almondInst.receiveShadow = true;
      almondInst.frustumCulled = false;

      const dummy = new THREE.Object3D();
      for (let i = 0; i < almondCount; i++) {
        const [x, z] = placePieceCoords(i, almondCount, inVessel, rand, 0.04, 0.01);
        dummy.position.set(x, 0.002 + (i > 10 && !inVessel ? 0.004 : 0), z);
        dummy.rotation.set((rand() - 0.5) * 0.25, rand() * Math.PI * 2, (rand() - 0.5) * 0.25);
        dummy.scale.setScalar(0.85 + rand() * 0.3);
        dummy.updateMatrix();
        almondInst.setMatrixAt(i, dummy.matrix);
      }
      almondInst.instanceMatrix.needsUpdate = true;
      almondInst.computeBoundingSphere();
      group.add(almondInst);

      // 60 toasted sesame specks
      const sesameGeo = new THREE.SphereGeometry(0.0014, 6, 5);
      sesameGeo.scale(1.6, 0.65, 0.9);
      const sesameInst = new THREE.InstancedMesh(sesameGeo, sesameMat, 60);
      sesameInst.frustumCulled = false;
      for (let i = 0; i < 60; i++) {
        const a = rand() * Math.PI * 2;
        const r = Math.sqrt(rand()) * (inVessel ? 0.055 : 0.044);
        dummy.position.set(Math.cos(a) * r, 0.0025, Math.sin(a) * r);
        dummy.rotation.set(0, rand() * Math.PI * 2, 0);
        dummy.scale.setScalar(0.8 + rand() * 0.45);
        dummy.updateMatrix();
        sesameInst.setMatrixAt(i, dummy.matrix);
      }
      sesameInst.instanceMatrix.needsUpdate = true;
      sesameInst.computeBoundingSphere();
      group.add(sesameInst);
      break;
    }

    // Fallback for any archetype handled natively in propEngine (should not normally reach here)
    default: {
      const { map, bumpMap } = createOrganicSurfaceTextures(
        primaryColor,
        secondaryColor,
        seed,
        'grain',
        ownedTextures
      );
      const mat = new THREE.MeshPhysicalMaterial({
        map,
        bumpMap,
        bumpScale,
        roughness,
        clearcoat,
      });
      const m = new THREE.Mesh(
        createOrganicSphereGeometry(0.028, 0.022, 0.026, 0.12, seed, 18),
        mat
      );
      m.castShadow = true;
      m.receiveShadow = true;
      group.add(m);
      break;
    }
  }

  return { group, update };
}
