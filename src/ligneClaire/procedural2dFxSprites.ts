import * as THREE from 'three';
import { mulberry32 } from '../ink_engine/prng';

export interface LigneClaire2DFxState {
  /** Rain streak opacity & splash density [0..1]. */
  rainIntensity: number;
  /** Outlined 12fps Ligne Claire smoke plume intensity [0..1]. */
  smokeIntensity: number;
  /** Contact-timed impact spark burst envelope [0..1] (0 = dormant, 1 = peak burst). */
  sparkBurst: number;
  /** Normalized progress [0..1] within the active impact spark burst for radial expansion. */
  sparkAge: number;
  /** World-space origin of the rising outlined smoke emitter. */
  smokeOrigin: [number, number, number];
  /** World-space origin of the contact-timed impact sparks. */
  sparkOrigin: [number, number, number];
}

export const DEFAULT_FX_STATE: LigneClaire2DFxState = {
  rainIntensity: 0.35,
  smokeIntensity: 0.72,
  sparkBurst: 0.0,
  sparkAge: 0.0,
  smokeOrigin: [2.1, 1.05, -1.35],
  sparkOrigin: [1.15, 1.15, 0.85],
};

export interface LigneClaire2DFxSystem {
  root: THREE.Group;
  textures: {
    rainStreak: THREE.Texture;
    outlinedSmoke: THREE.Texture;
    impactSpark: THREE.Texture;
    splashRing: THREE.Texture;
  };
  counts: {
    rainStreaks: number;
    splashRings: number;
    smokePuffs: number;
    sparks: number;
  };
  update(timeSec: number, cameraPos: THREE.Vector3, state: LigneClaire2DFxState): void;
  dispose(): void;
}

function makeFxTexture(
  size: number,
  drawCanvas: (ctx: CanvasRenderingContext2D, size: number) => void,
  drawFallback: (data: Uint8Array, size: number) => void
): THREE.Texture {
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, size, size);
      drawCanvas(ctx, size);
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.needsUpdate = true;
      return tex;
    }
  }
  const data = new Uint8Array(size * size * 4);
  drawFallback(data, size);
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Generates Franco-Belgian Ligne Claire procedural Canvas2D FX textures (zero external assets). */
function createProcedural2DFxTextures(seed: number) {
  const rng = mulberry32(seed);

  // 1) Crisp Hand-Inked Slanted Rain Streak (pale sunlit silver-cyan core + subtle dark ink edge)
  const rainStreak = makeFxTexture(
    128,
    (ctx, s) => {
      const grad = ctx.createLinearGradient(s * 0.5, s * 0.05, s * 0.5, s * 0.95);
      grad.addColorStop(0.0, 'rgba(220, 232, 248, 0.0)');
      grad.addColorStop(0.28, 'rgba(225, 235, 250, 0.85)');
      grad.addColorStop(0.78, 'rgba(255, 236, 200, 0.95)');
      grad.addColorStop(1.0, 'rgba(255, 236, 200, 0.0)');

      ctx.strokeStyle = 'rgba(22, 26, 38, 0.55)';
      ctx.lineWidth = 10;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(s * 0.5, s * 0.1);
      ctx.lineTo(s * 0.5, s * 0.9);
      ctx.stroke();

      ctx.strokeStyle = grad;
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.moveTo(s * 0.5, s * 0.08);
      ctx.lineTo(s * 0.5, s * 0.92);
      ctx.stroke();
    },
    (data, s) => {
      for (let y = 0; y < s; y++) {
        for (let x = 0; x < s; x++) {
          const dx = Math.abs(x - s * 0.5);
          const alpha = dx < 3 ? 220 : 0;
          const idx = (y * s + x) * 4;
          data[idx + 0] = 232;
          data[idx + 1] = 236;
          data[idx + 2] = 248;
          data[idx + 3] = alpha;
        }
      }
    }
  );

  // 2) Outlined Ligne Claire Smoke Puff Sprite (bold ink contour + warm/cool 2-tone cel fill)
  const outlinedSmoke = makeFxTexture(
    256,
    (ctx, s) => {
      const cx = s * 0.5;
      const cy = s * 0.52;
      const lobes = [
        { x: cx - 34, y: cy + 12, r: 44 },
        { x: cx + 34, y: cy + 14, r: 42 },
        { x: cx - 14, y: cy - 22, r: 48 },
        { x: cx + 20, y: cy - 16, r: 40 },
        { x: cx, y: cy + 18, r: 46 },
      ];

      // Outer bold Ligne Claire ink silhouette pass
      ctx.fillStyle = '#1b1620';
      for (const l of lobes) {
        ctx.beginPath();
        ctx.arc(l.x, l.y, l.r + 7, 0, Math.PI * 2);
        ctx.fill();
      }

      // Cool slate shaded lower fill
      ctx.fillStyle = '#9ea6b8';
      for (const l of lobes) {
        ctx.beginPath();
        ctx.arc(l.x, l.y, l.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // Warm cream sunlit upper-left crescent cel highlight
      ctx.fillStyle = '#f2e8d4';
      for (const l of lobes) {
        ctx.beginPath();
        ctx.arc(l.x - 6, l.y - 8, l.r * 0.78, 0, Math.PI * 2);
        ctx.fill();
      }

      // Inner calligraphic curl ink lines
      ctx.strokeStyle = '#241e2a';
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(cx - 12, cy - 8, 22, Math.PI * 0.15, Math.PI * 1.1);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx + 18, cy + 8, 16, Math.PI * 1.05, Math.PI * 1.9);
      ctx.stroke();

      // Subtle paper stipple dots
      ctx.fillStyle = 'rgba(32, 26, 38, 0.24)';
      for (let i = 0; i < 45; i++) {
        const ang = rng() * Math.PI * 2;
        const rad = rng() * 52;
        ctx.fillRect(cx + Math.cos(ang) * rad, cy + Math.sin(ang) * rad, 2.2, 2.2);
      }
    },
    (data, s) => {
      const c = s * 0.5;
      for (let y = 0; y < s; y++) {
        for (let x = 0; x < s; x++) {
          const d = Math.hypot(x - c, y - c);
          const idx = (y * s + x) * 4;
          if (d < s * 0.34) {
            data[idx + 0] = 240;
            data[idx + 1] = 230;
            data[idx + 2] = 212;
            data[idx + 3] = 245;
          } else if (d < s * 0.39) {
            data[idx + 0] = 27;
            data[idx + 1] = 22;
            data[idx + 2] = 32;
            data[idx + 3] = 255;
          } else {
            data[idx + 3] = 0;
          }
        }
      }
    }
  );

  // 3) Calligraphic 4-Point Ligne Claire Impact Spark Starburst (HDR warm gold -> catches Bloom 0.85)
  const impactSpark = makeFxTexture(
    128,
    (ctx, s) => {
      const c = s * 0.5;
      const drawStar = (outer: number, inner: number) => {
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
          const r = i % 2 === 0 ? outer : inner;
          const a = (i * Math.PI) / 4;
          const px = c + Math.cos(a) * r;
          const py = c + Math.sin(a) * r;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
      };

      drawStar(s * 0.44, s * 0.13);
      ctx.fillStyle = '#2a1a10';
      ctx.fill();

      drawStar(s * 0.38, s * 0.1);
      ctx.fillStyle = '#ffb84d';
      ctx.fill();

      drawStar(s * 0.24, s * 0.06);
      ctx.fillStyle = '#fff5cf';
      ctx.fill();
    },
    (data, s) => {
      const c = s * 0.5;
      for (let y = 0; y < s; y++) {
        for (let x = 0; x < s; x++) {
          const dx = Math.abs(x - c);
          const dy = Math.abs(y - c);
          const inside = dx + dy < s * 0.28;
          const idx = (y * s + x) * 4;
          data[idx + 0] = 255;
          data[idx + 1] = 224;
          data[idx + 2] = 148;
          data[idx + 3] = inside ? 255 : 0;
        }
      }
    }
  );

  // 4) Hand-Inked Ground Rain Splash Ring
  const splashRing = makeFxTexture(
    128,
    (ctx, s) => {
      const c = s * 0.5;
      ctx.strokeStyle = 'rgba(26, 28, 42, 0.55)';
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.arc(c, c, s * 0.34, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(236, 240, 250, 0.9)';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(c, c, s * 0.34, 0, Math.PI * 2);
      ctx.stroke();
    },
    (data, s) => {
      const c = s * 0.5;
      for (let y = 0; y < s; y++) {
        for (let x = 0; x < s; x++) {
          const d = Math.hypot(x - c, y - c);
          const onRing = Math.abs(d - s * 0.34) < 3;
          const idx = (y * s + x) * 4;
          data[idx + 0] = 235;
          data[idx + 1] = 240;
          data[idx + 2] = 250;
          data[idx + 3] = onRing ? 220 : 0;
        }
      }
    }
  );

  return { rainStreak, outlinedSmoke, impactSpark, splashRing };
}

interface RainSeed {
  x0: number;
  z0: number;
  yPhase: number;
  speed: number;
  length: number;
  tilt: number;
}

interface SmokeSeed {
  phase: number;
  driftX: number;
  driftZ: number;
  spin: number;
  scaleBase: number;
}

interface SparkSeed {
  dirX: number;
  dirY: number;
  dirZ: number;
  speed: number;
  scale: number;
}

/**
 * Phase 4 — Procedural 2D FX Sprite System in 3D Space.
 *
 * Mounts deterministic hand-inked rain streaks + ground splashes, 12fps-stepped
 * outlined Ligne Claire smoke plumes, and bloom-catching contact-impact sparks.
 * Zero external files and zero per-frame garbage collection allocations.
 */
export function buildLigneClaire2DFxSystem(seed = 158204): LigneClaire2DFxSystem {
  const rng = mulberry32(seed);
  const textures = createProcedural2DFxTextures(seed + 71);

  const root = new THREE.Group();
  root.name = 'phase4_procedural_2d_fx';
  root.userData.excludeFromSobel = true;

  const ownedGeometries: THREE.BufferGeometry[] = [];
  const ownedMaterials: THREE.Material[] = [];

  // --- 1. SLANTED RAIN STREAKS (64 planes) + GROUND SPLASH RINGS (18 rings) ---
  const rainCount = 64;
  const splashCount = 18;
  const rainGeo = new THREE.PlaneGeometry(0.075, 0.92);
  const splashGeo = new THREE.PlaneGeometry(0.42, 0.42);
  splashGeo.rotateX(-Math.PI / 2);
  ownedGeometries.push(rainGeo, splashGeo);

  const rainMat = new THREE.MeshBasicMaterial({
    map: textures.rainStreak,
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  const splashMat = new THREE.MeshBasicMaterial({
    map: textures.splashRing,
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  ownedMaterials.push(rainMat, splashMat);

  const rainSeeds: RainSeed[] = [];
  const rainMeshes: THREE.Mesh[] = [];
  for (let i = 0; i < rainCount; i++) {
    rainSeeds.push({
      x0: (rng() - 0.5) * 11.5,
      z0: (rng() - 0.5) * 11.5,
      yPhase: rng(),
      speed: 5.4 + rng() * 2.8,
      length: 0.72 + rng() * 0.58,
      tilt: -0.18 + (rng() - 0.5) * 0.05,
    });
    const m = new THREE.Mesh(rainGeo, rainMat);
    m.name = `fx_rain_streak_${i}`;
    m.userData.excludeFromSobel = true;
    m.frustumCulled = false;
    root.add(m);
    rainMeshes.push(m);
  }

  const splashSeeds: Array<{ x: number; z: number; phase: number; rate: number }> = [];
  const splashMeshes: THREE.Mesh[] = [];
  for (let i = 0; i < splashCount; i++) {
    splashSeeds.push({
      x: (rng() - 0.5) * 8.5,
      z: (rng() - 0.5) * 8.5,
      phase: rng(),
      rate: 2.2 + rng() * 1.4,
    });
    const m = new THREE.Mesh(splashGeo, splashMat);
    m.name = `fx_rain_splash_${i}`;
    m.userData.excludeFromSobel = true;
    m.position.y = 0.025;
    root.add(m);
    splashMeshes.push(m);
  }

  // --- 2. OUTLINED LIGNE CLAIRE SMOKE PLUME (14 hand-inked puffs stepped at 12fps) ---
  const smokeCount = 14;
  const smokeGeo = new THREE.PlaneGeometry(1.0, 1.0);
  ownedGeometries.push(smokeGeo);
  const smokeSeeds: SmokeSeed[] = [];
  const smokeMeshes: THREE.Mesh[] = [];
  const smokeMats: THREE.MeshBasicMaterial[] = [];

  for (let i = 0; i < smokeCount; i++) {
    smokeSeeds.push({
      phase: i / smokeCount,
      driftX: (rng() - 0.35) * 0.55,
      driftZ: (rng() - 0.5) * 0.4,
      spin: (rng() - 0.5) * 0.9,
      scaleBase: 0.34 + rng() * 0.24,
    });
    const mat = new THREE.MeshBasicMaterial({
      map: textures.outlinedSmoke,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    ownedMaterials.push(mat);
    smokeMats.push(mat);

    const m = new THREE.Mesh(smokeGeo, mat);
    m.name = `fx_outlined_smoke_${i}`;
    m.userData.excludeFromSobel = true;
    m.renderOrder = 14;
    root.add(m);
    smokeMeshes.push(m);
  }

  // --- 3. CONTACT-TIMED IMPACT SPARKS (20 HDR starbursts catching UnrealBloomPass 0.85) ---
  const sparkCount = 20;
  const sparkGeo = new THREE.PlaneGeometry(0.28, 0.28);
  ownedGeometries.push(sparkGeo);
  const sparkMat = new THREE.MeshBasicMaterial({
    map: textures.impactSpark,
    color: new THREE.Color(1.45, 1.15, 0.72), // HDR > 0.85 triggers crisp golden rim bloom
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  ownedMaterials.push(sparkMat);

  const sparkSeeds: SparkSeed[] = [];
  const sparkMeshes: THREE.Mesh[] = [];
  for (let i = 0; i < sparkCount; i++) {
    const theta = (i / sparkCount) * Math.PI * 2 + (rng() - 0.5) * 0.25;
    const elev = 0.15 + rng() * 0.95;
    sparkSeeds.push({
      dirX: Math.cos(theta) * (0.55 + rng() * 0.55),
      dirY: elev,
      dirZ: Math.sin(theta) * (0.55 + rng() * 0.55),
      speed: 1.15 + rng() * 1.1,
      scale: 0.6 + rng() * 0.85,
    });
    const m = new THREE.Mesh(sparkGeo, sparkMat);
    m.name = `fx_impact_spark_${i}`;
    m.userData.excludeFromSobel = true;
    m.renderOrder = 18;
    root.add(m);
    sparkMeshes.push(m);
  }

  const update = (timeSec: number, cameraPos: THREE.Vector3, state: LigneClaire2DFxState) => {
    const rainAmt = Math.max(0, Math.min(1, state.rainIntensity));
    const smokeAmt = Math.max(0, Math.min(1, state.smokeIntensity));
    const sparkAmt = Math.max(0, Math.min(1, state.sparkBurst));

    // 1) Update Rain Streaks & Ground Splashes (smooth 24fps streaks)
    const showRain = rainAmt > 0.01;
    rainMat.opacity = rainAmt * 0.62;
    splashMat.opacity = rainAmt * 0.55;
    for (let i = 0; i < rainCount; i++) {
      const m = rainMeshes[i];
      m.visible = showRain;
      if (!showRain) continue;
      const s = rainSeeds[i];
      const cycle = (s.yPhase + timeSec * (s.speed / 7.0)) % 1.0;
      const y = 7.2 * (1.0 - cycle);
      const x = s.x0 + cycle * 1.15;
      m.position.set(x, y, s.z0);
      const yaw = Math.atan2(cameraPos.x - x, cameraPos.z - s.z0);
      m.rotation.set(0, yaw, s.tilt);
      m.scale.set(1, s.length, 1);
    }

    for (let i = 0; i < splashCount; i++) {
      const m = splashMeshes[i];
      m.visible = showRain;
      if (!showRain) continue;
      const s = splashSeeds[i];
      const u = (s.phase + timeSec * s.rate) % 1.0;
      m.position.set(s.x, 0.025, s.z);
      const sc = 0.25 + u * 1.25;
      m.scale.set(sc, 1, sc);
    }

    // 2) Update Outlined Ligne Claire Smoke Plume — STRICTLY STEPPED AT 12FPS ("ON 2s")
    const smokeTime12 = Math.floor(timeSec * 12) / 12;
    const showSmoke = smokeAmt > 0.01;
    const [sox, soy, soz] = state.smokeOrigin;
    for (let i = 0; i < smokeCount; i++) {
      const m = smokeMeshes[i];
      const mat = smokeMats[i];
      m.visible = showSmoke;
      if (!showSmoke) continue;
      const s = smokeSeeds[i];
      const life = (s.phase + smokeTime12 * 0.28) % 1.0;
      const px = sox + Math.sin(life * Math.PI * 2.2 + i) * 0.16 + s.driftX * life;
      const py = soy + life * 2.15;
      const pz = soz + s.driftZ * life;
      m.position.set(px, py, pz);

      const yaw = Math.atan2(cameraPos.x - px, cameraPos.z - pz);
      m.rotation.set(0, yaw, s.spin * life);

      const grow = s.scaleBase * (0.45 + life * 1.65);
      m.scale.set(grow, grow, 1);

      // Crisp cel-like fade-in & dissipate envelope
      const fadeIn = Math.min(1, life * 4.5);
      const fadeOut = Math.max(0, 1 - Math.max(0, (life - 0.55) / 0.45));
      mat.opacity = smokeAmt * 0.84 * fadeIn * fadeOut;
    }

    // 3) Update Contact-Timed Impact Sparks (bursting radially from impact point)
    const showSparks = sparkAmt > 0.01;
    sparkMat.opacity = sparkAmt;
    const [kox, koy, koz] = state.sparkOrigin;
    const age = Math.max(0, Math.min(1, state.sparkAge));
    for (let i = 0; i < sparkCount; i++) {
      const m = sparkMeshes[i];
      m.visible = showSparks;
      if (!showSparks) continue;
      const s = sparkSeeds[i];
      const px = kox + s.dirX * s.speed * age;
      const py = koy + s.dirY * s.speed * age - 1.35 * age * age;
      const pz = koz + s.dirZ * s.speed * age;
      m.position.set(px, Math.max(0.05, py), pz);

      const yaw = Math.atan2(cameraPos.x - px, cameraPos.z - pz);
      m.rotation.set(0, yaw, age * 4.2 + i);
      const sc = s.scale * (1.0 - age * 0.68) * (0.65 + sparkAmt * 0.55);
      m.scale.set(sc, sc, 1);
    }
  };

  return {
    root,
    textures,
    counts: {
      rainStreaks: rainCount,
      splashRings: splashCount,
      smokePuffs: smokeCount,
      sparks: sparkCount,
    },
    update,
    dispose() {
      textures.rainStreak.dispose();
      textures.outlinedSmoke.dispose();
      textures.impactSpark.dispose();
      textures.splashRing.dispose();
      for (const g of ownedGeometries) g.dispose();
      for (const m of ownedMaterials) m.dispose();
    },
  };
}
