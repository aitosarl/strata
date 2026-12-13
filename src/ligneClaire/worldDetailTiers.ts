import * as THREE from 'three';
import {
  createLigneClaireCelMaterial,
  type LigneClaireLookDevConfig,
} from './ligneClaireCelShader';
import type { ChapterSetId } from './chapterSets3d';
import { mulberry32 } from './cinemaFramingRig';

export interface WorldDetailTierBundle {
  readonly chapterId: ChapterSetId;
  readonly root: THREE.Group;
  readonly celMaterials: THREE.ShaderMaterial[];
  readonly midgroundInstanceCount: number;
  readonly midgroundDrawCalls: number;
  dispose(): void;
}

interface ChapterTierTheme {
  skyTop: string;
  skyMid: string;
  skyHorizon: string;
  ridgeFar: string;
  ridgeNear: string;
  midgroundBaseHex: number;
  midgroundRoofHex: number;
  midgroundAccentHex: number;
  seed: number;
  hasMidgroundRing: boolean;
}

const CHAPTER_TIER_THEMES: Record<ChapterSetId, ChapterTierTheme> = {
  rome_1582_piazza: {
    skyTop: '#24355a',
    skyMid: '#58698c',
    skyHorizon: '#e8b67b',
    ridgeFar: '#3d4661',
    ridgeNear: '#62524c',
    midgroundBaseHex: 0xd8c1a4,
    midgroundRoofHex: 0xb95c3f,
    midgroundAccentHex: 0x3b5941,
    seed: 158270,
    hasMidgroundRing: true,
  },
  aachen_cutaway: {
    skyTop: '#162038',
    skyMid: '#31446b',
    skyHorizon: '#9db1cc',
    ridgeFar: '#27324b',
    ridgeNear: '#3d4860',
    midgroundBaseHex: 0xaab4c7,
    midgroundRoofHex: 0x45536e,
    midgroundAccentHex: 0x73819c,
    seed: 80070,
    hasMidgroundRing: true,
  },
  baghdad_observatory: {
    skyTop: '#1e2c4f',
    skyMid: '#4c5f87',
    skyHorizon: '#f0b868',
    ridgeFar: '#404869',
    ridgeNear: '#7d5a42',
    midgroundBaseHex: 0xdfb988,
    midgroundRoofHex: 0x2c788a,
    midgroundAccentHex: 0xd89e3c,
    seed: 83070,
    hasMidgroundRing: true,
  },
  study_room: {
    skyTop: '#1c2640',
    skyMid: '#47597d',
    skyHorizon: '#f2c785',
    ridgeFar: '#323d57',
    ridgeNear: '#5c4b43',
    midgroundBaseHex: 0xd9c2a3,
    midgroundRoofHex: 0xb45c3c,
    midgroundAccentHex: 0x425c42,
    seed: 158295,
    hasMidgroundRing: false, // Interior cutaway room uses exterior window sky card only
  },
};

/** Generates a curved 2.5D hand-painted Ligne Claire gouache sky & distant horizon backdrop card (40m+). */
function createPaintedHorizonTexture(theme: ChapterTierTheme): THREE.Texture {
  const w = 1024;
  const h = 384;
  if (typeof document === 'undefined') {
    const data = new Uint8Array(64 * 32 * 4);
    const cTop = new THREE.Color(theme.skyTop);
    const cHorizon = new THREE.Color(theme.skyHorizon);
    const cMix = new THREE.Color();
    for (let y = 0; y < 32; y++) {
      cMix.copy(cTop).lerp(cHorizon, y / 31);
      for (let x = 0; x < 64; x++) {
        const idx = (y * 64 + x) * 4;
        data[idx] = Math.round(cMix.r * 255);
        data[idx + 1] = Math.round(cMix.g * 255);
        data[idx + 2] = Math.round(cMix.b * 255);
        data[idx + 3] = 255;
      }
    }
    const fallback = new THREE.DataTexture(data, 64, 32, THREE.RGBAFormat);
    fallback.colorSpace = THREE.SRGBColorSpace;
    fallback.wrapS = THREE.RepeatWrapping;
    fallback.wrapT = THREE.ClampToEdgeWrapping;
    fallback.needsUpdate = true;
    return fallback;
  }
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const rng = mulberry32(theme.seed ^ 0x51a7);
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0.0, theme.skyTop);
    grad.addColorStop(0.52, theme.skyMid);
    grad.addColorStop(0.84, theme.skyHorizon);
    grad.addColorStop(1.0, theme.ridgeNear);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Painterly gouache cloud bands
    for (let i = 0; i < 24; i++) {
      const cx = rng() * w;
      const cy = 28 + rng() * (h * 0.44);
      const rx = 45 + rng() * 110;
      const ry = 8 + rng() * 16;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255, 240, 214, 0.11)' : 'rgba(204, 218, 245, 0.08)';
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Far painted hills / city silhouette ridge (Tier 3 background 40m+)
    ctx.fillStyle = theme.ridgeFar;
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let x = 0; x <= w; x += 32) {
      const ridgeY = h * 0.68 + Math.sin(x * 0.015) * 18 + Math.cos(x * 0.037) * 11;
      ctx.lineTo(x, ridgeY);
    }
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fill();

    // Near painted skyline silhouettes (domes, campaniles & roof profiles with crisp ink contour)
    ctx.fillStyle = theme.ridgeNear;
    ctx.beginPath();
    ctx.moveTo(0, h);
    let x = 0;
    while (x < w) {
      const segW = 28 + Math.floor(rng() * 44);
      const baseH = h * (0.76 + (rng() - 0.5) * 0.06);
      ctx.lineTo(x, baseH);
      if (rng() > 0.68) {
        // Distant dome or tower spire
        const peak = baseH - (18 + rng() * 28);
        ctx.lineTo(x + segW * 0.5, peak);
        ctx.lineTo(x + segW, baseH);
      } else {
        ctx.lineTo(x + segW, baseH);
      }
      x += segW;
    }
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Constructs Tier 2 Midground (`5–40m`, `InstancedMesh` architectural surrounds in 3 draw calls)
 * and Tier 3 Background (`40m+`, curved 2.5D hand-painted gouache sky/horizon card) for a chapter.
 *
 * Guarantees total scene draw calls stay well under the `< 120` cinema budget even on sweeping
 * urban vistas while disposing cleanly during `[currentChapter, nextChapter]` evictions.
 */
export function buildWorldDetailTiers(
  chapterId: ChapterSetId,
  config: LigneClaireLookDevConfig,
  sunDirection: THREE.Vector3
): WorldDetailTierBundle {
  const theme = CHAPTER_TIER_THEMES[chapterId];
  const root = new THREE.Group();
  root.name = `world_detail_tiers_${chapterId}`;

  const geometries: THREE.BufferGeometry[] = [];
  const celMaterials: THREE.ShaderMaterial[] = [];
  const otherMaterials: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];

  // --------------------------------------------------------------------------
  // Tier 3 — Background (40m+): Curved 2.5D Painted Sky & Horizon Card (1 DC)
  // --------------------------------------------------------------------------
  const skyTex = createPaintedHorizonTexture(theme);
  textures.push(skyTex);

  const skyRadius = chapterId === 'study_room' ? 24 : 42;
  const skyHeight = chapterId === 'study_room' ? 18 : 30;
  const skyGeo = new THREE.CylinderGeometry(skyRadius, skyRadius, skyHeight, 36, 1, true);
  geometries.push(skyGeo);

  const skyMat = new THREE.MeshBasicMaterial({
    map: skyTex,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  otherMaterials.push(skyMat);

  const skyCard = new THREE.Mesh(skyGeo, skyMat);
  skyCard.name = `tier3_painted_horizon_card_${chapterId}`;
  skyCard.position.set(0, skyHeight * 0.34, 0);
  skyCard.castShadow = false;
  skyCard.receiveShadow = false;
  skyCard.userData.excludeFromSobel = true;
  root.add(skyCard);

  let midgroundInstanceCount = 0;
  let midgroundDrawCalls = 0;

  // --------------------------------------------------------------------------
  // Tier 2 — Midground (5–40m): InstancedMesh Buildings & Towers (3 Draw Calls)
  // --------------------------------------------------------------------------
  if (theme.hasMidgroundRing) {
    const rng = mulberry32(theme.seed);
    const count = 34;

    const bodyGeo = new THREE.BoxGeometry(1, 1, 1);
    bodyGeo.translate(0, 0.5, 0);
    geometries.push(bodyGeo);

    const roofGeo =
      chapterId === 'baghdad_observatory'
        ? new THREE.SphereGeometry(0.58, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55)
        : new THREE.ConeGeometry(0.76, 0.9, 4);
    if (chapterId !== 'baghdad_observatory') {
      roofGeo.rotateY(Math.PI / 4);
      roofGeo.translate(0, 0.45, 0);
    }
    geometries.push(roofGeo);

    const spireGeo = new THREE.CylinderGeometry(0.22, 0.38, 1.0, 8);
    spireGeo.translate(0, 0.5, 0);
    geometries.push(spireGeo);

    const matBody = createLigneClaireCelMaterial(
      { baseColor: theme.midgroundBaseHex, rimBoost: 0.25 },
      config,
      sunDirection
    );
    const matRoof = createLigneClaireCelMaterial(
      { baseColor: theme.midgroundRoofHex, rimBoost: 0.4 },
      config,
      sunDirection
    );
    const matAccent = createLigneClaireCelMaterial(
      { baseColor: theme.midgroundAccentHex, rimBoost: 0.32 },
      config,
      sunDirection
    );
    celMaterials.push(matBody, matRoof, matAccent);

    const bodyInst = new THREE.InstancedMesh(bodyGeo, matBody, count);
    bodyInst.name = `tier2_midground_buildings_${chapterId}`;
    bodyInst.castShadow = false;
    bodyInst.receiveShadow = true;

    const roofInst = new THREE.InstancedMesh(roofGeo, matRoof, count);
    roofInst.name = `tier2_midground_roofs_${chapterId}`;
    roofInst.castShadow = false;
    roofInst.receiveShadow = false;

    const spireCount = 14;
    const spireInst = new THREE.InstancedMesh(spireGeo, matAccent, spireCount);
    spireInst.name = `tier2_midground_spires_${chapterId}`;
    spireInst.castShadow = false;
    spireInst.receiveShadow = false;

    const dummy = new THREE.Object3D();
    let placed = 0;

    // Place instanced architectural surrounds across the far-north/west/east arc (11m .. 34m)
    // leaving the camera's open foreground viewing quadrant (+X, +Z) completely unobstructed!
    for (let i = 0; i < count; i++) {
      // Sweep angles avoiding the foreground camera wedge [+12° .. +80°]
      const arcSpan = Math.PI * 1.56;
      const startAngle = Math.PI * 0.52;
      const angle = startAngle + (i / count) * arcSpan + (rng() - 0.5) * 0.08;
      const dist = 12.5 + rng() * 21.0;

      const bx = Math.sin(angle) * dist;
      const bz = Math.cos(angle) * dist;
      const bw = 2.4 + rng() * 3.4;
      const bd = 2.2 + rng() * 3.2;
      const bh = 3.2 + rng() * 5.8;

      dummy.position.set(bx, -0.05, bz);
      dummy.rotation.set(0, -angle + (rng() - 0.5) * 0.4, 0);
      dummy.scale.set(bw, bh, bd);
      dummy.updateMatrix();
      bodyInst.setMatrixAt(placed, dummy.matrix);

      dummy.position.set(bx, bh - 0.08, bz);
      dummy.scale.set(bw * 1.05, 1.35 + rng() * 1.15, bd * 1.05);
      dummy.updateMatrix();
      roofInst.setMatrixAt(placed, dummy.matrix);
      placed++;
    }

    for (let j = 0; j < spireCount; j++) {
      const angle = Math.PI * 0.56 + (j / spireCount) * Math.PI * 1.48;
      const dist = 14.5 + rng() * 18.0;
      const sh = 5.0 + rng() * 6.5;
      const sw = chapterId === 'rome_1582_piazza' ? 0.95 : 1.15;
      dummy.position.set(Math.sin(angle) * dist, -0.05, Math.cos(angle) * dist);
      dummy.rotation.set(0, rng() * Math.PI, 0);
      dummy.scale.set(sw, sh, sw);
      dummy.updateMatrix();
      spireInst.setMatrixAt(j, dummy.matrix);
    }

    bodyInst.instanceMatrix.needsUpdate = true;
    roofInst.instanceMatrix.needsUpdate = true;
    spireInst.instanceMatrix.needsUpdate = true;

    root.add(bodyInst, roofInst, spireInst);
    midgroundInstanceCount = count * 2 + spireCount;
    midgroundDrawCalls = 3;
  }

  return {
    chapterId,
    root,
    celMaterials,
    midgroundInstanceCount,
    midgroundDrawCalls,
    dispose() {
      for (const g of geometries) g.dispose();
      for (const m of celMaterials) m.dispose();
      for (const m of otherMaterials) m.dispose();
      for (const t of textures) t.dispose();
    },
  };
}
