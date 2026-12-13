import * as THREE from 'three';
import type { BeatWeatherConfig } from '../types/story3d';
import { mulberry32 } from '../ink_engine/prng';

const MAX_RAIN_DROPS = 420;
const MAX_FLAKES = 460;

const VOLUME_W = 28;
const VOLUME_H = 14;
const VOLUME_D = 26;

interface ParticleSeed {
  x0: number;
  y0: number;
  z0: number;
  speedMul: number;
  phase: number;
  lenMul: number;
}

/**
 * Deterministic 3D Procedural Weather Particle System.
 * Renders rain (graphic slanted 3D line streaks), snow (drifting soft points),
 * and dust (floating ambient motes) purely as a function of `(timeSec, weather)`
 * so scrubbing and offline MP4 rendering stay 100% deterministic with zero GC.
 */
export class WeatherSystem3D {
  public readonly root: THREE.Group;

  private readonly rainSeeds: ParticleSeed[] = [];
  private readonly flakeSeeds: ParticleSeed[] = [];

  private readonly rainLines: THREE.LineSegments;
  private readonly rainPositions: Float32Array;
  private readonly rainMat: THREE.LineBasicMaterial;

  private readonly flakePoints: THREE.Points;
  private readonly flakePositions: Float32Array;
  private readonly flakeMat: THREE.PointsMaterial;

  constructor(seed = 90421) {
    this.root = new THREE.Group();
    this.root.name = 'WeatherSystem3D';

    const rng = mulberry32(seed);
    for (let i = 0; i < MAX_RAIN_DROPS; i++) {
      this.rainSeeds.push({
        x0: (rng() - 0.5) * VOLUME_W,
        y0: rng() * VOLUME_H,
        z0: (rng() - 0.5) * VOLUME_D - 2.0,
        speedMul: 0.78 + rng() * 0.46,
        phase: rng() * Math.PI * 2,
        lenMul: 0.75 + rng() * 0.55,
      });
    }

    for (let i = 0; i < MAX_FLAKES; i++) {
      this.flakeSeeds.push({
        x0: (rng() - 0.5) * VOLUME_W,
        y0: rng() * VOLUME_H,
        z0: (rng() - 0.5) * VOLUME_D - 2.0,
        speedMul: 0.65 + rng() * 0.7,
        phase: rng() * Math.PI * 2,
        lenMul: 0.8 + rng() * 0.6,
      });
    }

    // Rain Streak LineSegments
    this.rainPositions = new Float32Array(MAX_RAIN_DROPS * 2 * 3);
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(this.rainPositions, 3));
    this.rainMat = new THREE.LineBasicMaterial({
      color: 0xb7d4ea,
      transparent: true,
      opacity: 0.52,
    });
    this.rainLines = new THREE.LineSegments(rainGeo, this.rainMat);
    this.rainLines.frustumCulled = false;
    this.rainLines.visible = false;
    this.root.add(this.rainLines);

    // Snow / Dust Points
    this.flakePositions = new Float32Array(MAX_FLAKES * 3);
    const flakeGeo = new THREE.BufferGeometry();
    flakeGeo.setAttribute('position', new THREE.BufferAttribute(this.flakePositions, 3));
    this.flakeMat = new THREE.PointsMaterial({
      color: 0xf4f7fc,
      size: 0.14,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      sizeAttenuation: true,
    });
    this.flakePoints = new THREE.Points(flakeGeo, this.flakeMat);
    this.flakePoints.frustumCulled = false;
    this.flakePoints.visible = false;
    this.root.add(this.flakePoints);
  }

  private wrap(val: number, min: number, span: number): number {
    const m = ((val - min) % span + span) % span;
    return min + m;
  }

  public update(weather: BeatWeatherConfig, timeSec: number): void {
    const intensity = Math.max(0, Math.min(1, weather.particleIntensity));
    if (weather.particleType === 'none' || intensity <= 0.01) {
      this.rainLines.visible = false;
      this.flakePoints.visible = false;
      return;
    }

    const windRad = (weather.windAngleDeg * Math.PI) / 180;
    const windVx = Math.sin(windRad) * (1.2 + weather.windSpeed * 3.8);
    const windVz = Math.cos(windRad) * weather.windSpeed * 0.45;

    if (weather.particleType === 'rain') {
      this.rainLines.visible = true;
      this.flakePoints.visible = false;

      const activeCount = Math.max(24, Math.floor(MAX_RAIN_DROPS * intensity));
      this.rainLines.geometry.setDrawRange(0, activeCount * 2);
      this.rainMat.opacity = 0.25 + intensity * 0.45;
      this.rainMat.color.setHex(
        weather.atmosphereMood === 'golden_haze' || weather.atmosphereMood === 'amber_dust'
          ? 0xf0d7b4
          : 0xb7d4ea
      );

      const fallBase = 13.5 + weather.windSpeed * 2.2;
      const streakDt = 0.042;

      for (let i = 0; i < activeCount; i++) {
        const s = this.rainSeeds[i];
        const vy = fallBase * s.speedMul;
        const x = this.wrap(s.x0 + windVx * timeSec, -VOLUME_W * 0.5, VOLUME_W);
        const y = this.wrap(s.y0 - vy * timeSec, 0.1, VOLUME_H);
        const z = this.wrap(s.z0 + windVz * timeSec, -VOLUME_D * 0.5 - 2.0, VOLUME_D);

        const dx = windVx * streakDt * s.lenMul;
        const dy = -vy * streakDt * s.lenMul;
        const dz = windVz * streakDt * s.lenMul;

        const base = i * 6;
        this.rainPositions[base + 0] = x;
        this.rainPositions[base + 1] = y;
        this.rainPositions[base + 2] = z;
        this.rainPositions[base + 3] = x + dx;
        this.rainPositions[base + 4] = Math.max(0.02, y + dy);
        this.rainPositions[base + 5] = z + dz;
      }

      (this.rainLines.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      return;
    }

    // Snow or Dust particles
    this.rainLines.visible = false;
    this.flakePoints.visible = true;

    const isSnow = weather.particleType === 'snow';
    const activeCount = Math.max(30, Math.floor(MAX_FLAKES * intensity));
    this.flakePoints.geometry.setDrawRange(0, activeCount);

    if (isSnow) {
      this.flakeMat.color.setHex(0xf2f7ff);
      this.flakeMat.size = 0.15;
      this.flakeMat.opacity = 0.45 + intensity * 0.45;
    } else {
      // Warm amber/sand dust motes
      this.flakeMat.color.setHex(
        weather.atmosphereMood === 'noir_storm' ? 0x8eaec4 : 0xf2c57c
      );
      this.flakeMat.size = 0.11;
      this.flakeMat.opacity = 0.32 + intensity * 0.42;
    }

    const fallBase = isSnow ? 1.85 : 0.22;
    for (let i = 0; i < activeCount; i++) {
      const s = this.flakeSeeds[i];
      const swayX = Math.sin(timeSec * (isSnow ? 1.7 : 0.9) + s.phase) * (isSnow ? 0.55 : 0.85);
      const swayY = isSnow ? 0 : Math.cos(timeSec * 0.8 + s.phase) * 0.45;
      const swayZ = Math.cos(timeSec * (isSnow ? 1.3 : 0.7) + s.phase) * 0.45;

      const x = this.wrap(
        s.x0 + windVx * (isSnow ? 0.45 : 0.35) * timeSec + swayX,
        -VOLUME_W * 0.5,
        VOLUME_W
      );
      const y = this.wrap(
        s.y0 - fallBase * s.speedMul * timeSec + swayY,
        0.2,
        isSnow ? VOLUME_H : VOLUME_H * 0.72
      );
      const z = this.wrap(
        s.z0 + windVz * 0.35 * timeSec + swayZ,
        -VOLUME_D * 0.5 - 2.0,
        VOLUME_D
      );

      this.flakePositions[i * 3 + 0] = x;
      this.flakePositions[i * 3 + 1] = y;
      this.flakePositions[i * 3 + 2] = z;
    }

    (this.flakePoints.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }

  public dispose(): void {
    this.rainLines.geometry.dispose();
    this.rainMat.dispose();
    this.flakePoints.geometry.dispose();
    this.flakeMat.dispose();
  }
}
