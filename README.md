# Strata-Native Volumetric & Atmospheric Renderer Upgrades

This repository includes 8 opt-in, deterministic atmospheric and volumetric rendering features integrated into the Three.js video renderer (`src/film/`), studied from the MIT-licensed [`crossps/tornado-3js`](https://github.com/crossps/tornado-3js) repository (see [`THIRD-PARTY-NOTICES`](./THIRD-PARTY-NOTICES)).

All 8 features are **OFF by default** behind flags in the shot/segment `look` JSON (`shot.look` / `segment.look`). Existing scenes, shot scripts, look presets, and the Encre / ligneClaire systems remain untouched and produce pixel-identical output (`maxDiff = 0`) when flags are omitted or `false`. Every pass is a pure deterministic function of frame time (`T = frameIndex / fps`) and explicit seeds (zero wall-clock time, zero unseeded `Math.random()`).

---

## Quick Verification & Asset Commands

```bash
# Regenerate the tileable 128^3 4-channel 3D noise binary asset (plain Node.js, no Python)
node scripts/film/generate-noise-volume.mjs

# Capture unmodified baseline on Shot 0.9 (640x360)
node scripts/film/verify-volumetric-steps.mjs --step baseline

# Verify each feature OFF-vs-ON (checks OFF == baseline pixel-for-pixel)
node scripts/film/verify-volumetric-steps.mjs --step 1   # ... through --step 8

# Run the combined 270x480 test scene (all 8 features together) & per-feature timing benchmark
node scripts/film/verify-volumetric-steps.mjs --step benchmark
```

Generated comparison sheets and benchmark data are written to `test_outputs/volumetrics/`. The combined 270×480 test shot JSON lives at [`config/look_examples/combined_test_270x480.json`](./config/look_examples/combined_test_270x480.json) using the lightweight `set_g_volumetric_test` stage.

---

## Feature Guide & Example Look JSONs

Attach any `look` block below to a shot (`shot.look`) in a segment JSON (e.g. `project/empire/segments/seg_00.json`) or pass it directly to `window.__FILM__.renderAt(T, shotSpec)`.

### 1. Depth in Alpha (`depthAlpha`)

Renders the solid 3D scene pass into a floating-point RGBA render target and packs exact eye-space Euclidean distance (in meters) into the alpha channel (`0.0` sentinel for sky/background; `NearestFilter` prevents silhouette edge bleeding). Downstream shaders read depth through `readSceneDepthAlpha()` exported from `src/film/volumetrics/depthAlpha.ts`.

- **Enable:** Set `"depthAlpha": true` (automatically activated when `volumetric.enabled` or `streakParticles.enabled` is true). Optional `"depthAlphaDebug": true` visualizes the eye-space distance buffer.

```json
{
  "look": {
    "depthAlpha": true,
    "depthAlphaDebug": false
  }
}
```

---

### 2. Volumetric Layer Pass (`volumetric`)

Full-screen GLSL3 front-to-back ray-marched volume composited over the solid scene using Step 1's depth-in-alpha so volumes stop cleanly at solid geometry and haze surfaces by exact distance. Supports AABB empty-space skipping, configurable `maxSteps` (default `64`), Henyey-Greenstein single scattering, and a 5-tap sun shadow march.

- **Enable:** Set `"volumetric": { "enabled": true, ... }`.
- **Built-in presets:** `"underwater_silt"`, `"dry_dust"`, `"morning_mist"`, `"smoke"`, or `"custom"`.

```json
{
  "look": {
    "depthAlpha": true,
    "volumetric": {
      "enabled": true,
      "preset": "morning_mist",
      "maxSteps": 64,
      "density": 0.24,
      "color": "#9ec5d8",
      "scattering": 0.62,
      "heightFalloff": 0.14,
      "baseHeight": 0.0,
      "noiseScale": 0.18,
      "windDirection": [1.0, 0.0, 0.25],
      "windSpeed": 1.8,
      "boundsMin": [-18, -0.5, -18],
      "boundsMax": [18, 16, 18]
    }
  }
}
```

---

### 3. Helical Wound Noise (`volumetric.helical`)

Procedural cylindrical-coordinate 3D noise sampler (`src/film/volumetrics/helicalNoise.ts`) whose angular offset grows linearly with height (`theta + y * twistPerMeter - time * spinSpeed`) so static 3D noise reads as a rotating, wound column (vortex, whirlpool, dust devil, twisted smoke plume). **Note:** this is a procedural visual shape, not a fluid simulation.

- **Enable:** Enable `volumetric.enabled` and set `"helical": { "enabled": true, ... }`.

```json
{
  "look": {
    "depthAlpha": true,
    "volumetric": {
      "enabled": true,
      "preset": "dry_dust",
      "maxSteps": 64,
      "density": 0.52,
      "color": "#d9b583",
      "scattering": 0.55,
      "heightFalloff": 0.03,
      "noiseScale": 0.35,
      "boundsMin": [-14, 0, -14],
      "boundsMax": [14, 16, 14],
      "helical": {
        "enabled": true,
        "center": [5.4, 0.0, 2.5],
        "height": 15.0,
        "waistRadius": 1.4,
        "flareRadius": 4.8,
        "waistHeightRatio": 0.24,
        "spinSpeed": 1.65,
        "twistPerMeter": 0.68,
        "wallNoise": 0.38,
        "spiralGrooves": 5.0
      }
    }
  }
}
```

---

### 4. Tileable 128³ 4-Channel Noise Volume Asset (`volumetric.useNoiseVolume`)

Loads the pre-baked tileable `128 × 128 × 128` 4-channel binary asset (`public/assets/volumetrics/noise_128_rgba.bin`, 8,388,608 bytes, generated once by plain Node.js `scripts/film/generate-noise-volume.mjs`) as a WebGL2 `THREE.Data3DTexture`:

- **R:** Base shape (periodic Perlin-Worley macro envelope)
- **G:** Erosion mask (periodic multi-octave Worley billows)
- **B:** Fine detail (periodic high-frequency Perlin + Worley)
- **A:** Swirl mask (periodic domain-warped rotational turbulence)

- **Enable:** Set `"useNoiseVolume": true` (and optionally `"noiseVolumeUrl"`).

```json
{
  "look": {
    "depthAlpha": true,
    "volumetric": {
      "enabled": true,
      "preset": "smoke",
      "maxSteps": 64,
      "density": 0.42,
      "noiseScale": 0.24,
      "boundsMin": [-14, 0, -14],
      "boundsMax": [14, 16, 14],
      "useNoiseVolume": true,
      "noiseVolumeUrl": "/assets/volumetrics/noise_128_rgba.bin"
    }
  }
}
```

---

### 5. In-Volume God Rays (`volumetric.godRays`)

Computes volumetric light and shadow shafts directly inside the Pass 2 5-tap sun shadow march by probing Step 1's depth-in-alpha along each sun tap (`probeGeometryOcclusion`). Shafts are genuinely occluded by 3D geometry and fade naturally with volume density rather than using a 2D screen-space blur.

- **Enable:** Set `"godRays": { "enabled": true, "shaftStrength": ..., "sunDirection": [...] }` inside `look.volumetric`.

```json
{
  "look": {
    "depthAlpha": true,
    "volumetric": {
      "enabled": true,
      "preset": "morning_mist",
      "maxSteps": 64,
      "density": 0.19,
      "color": "#88a8ba",
      "scattering": 0.72,
      "heightFalloff": 0.08,
      "boundsMin": [-18, 0, -18],
      "boundsMax": [18, 17, 18],
      "useNoiseVolume": true,
      "godRays": {
        "enabled": true,
        "shaftStrength": 2.1,
        "sunDirection": [0.42, 0.36, -0.83],
        "sunColor": "#ffca78",
        "decay": 0.85
      }
    }
  }
}
```

---

### 6. Sub-Frame Accumulation (`subFrameAccum`)

Renders `N` (`1..16`, default `1 = off`) Halton(2, 3) sub-pixel-jittered sub-frames across a centered temporal shutter window (`shutterAngle`, default `180°` at `fps`, supporting `24`, `30`, or any positive fps) and averages them in a floating-point ping-pong target (`src/film/volumetrics/subFrameAccum.ts`). Zero cross-frame state makes it 100% resume-safe and preserves exact frame numbering. 2D badges composite after averaging and remain razor-sharp.

- **Enable:** Set `"subFrameAccum": { "enabled": true, "samples": 8, "shutterAngle": 180, "fps": 24 }` (or `"fps": 30`).

```json
{
  "look": {
    "subFrameAccum": {
      "enabled": true,
      "samples": 8,
      "shutterAngle": 180,
      "fps": 24
    }
  }
}
```

---

### 7. Streak Particles (`streakParticles`)

Instanced camera-facing velocity streaks (`src/film/volumetrics/streakParticles.ts`) for rain, ash, spray, and blown dust. Enforces a minimum screen-space width (`>= 1.0px`) in clip space so distant streaks never alias or vanish, discards particles behind solid geometry using Step 1 depth-in-alpha, and uses stateless seeded modular wrapping for pure determinism.

- **Enable:** Set `"streakParticles": { "enabled": true, ... }`.
- **Built-in presets:** `"rain"`, `"ash"`, `"spray"`, `"blown_dust"`.

```json
{
  "look": {
    "depthAlpha": true,
    "streakParticles": {
      "enabled": true,
      "preset": "rain",
      "count": 1400,
      "color": "#d8eeff",
      "opacity": 0.72,
      "streakLength": 0.14,
      "minWidthPx": 1.25,
      "boundsMin": [-14, 0, -10],
      "boundsMax": [14, 16, 18],
      "fallSpeed": -11.5,
      "seed": 4242
    }
  }
}
```

---

### 8. One Unified Wind Field (`wind`)

Single deterministic wind function (`src/film/volumetrics/windField.ts`) with direction, base speed, altitude shear (`heightGradient`), traveling gusts (`gustFreq`), and 3D harmonic turbulence evaluated purely from frame number/time. Shared identically across the GLSL3 volumetric pass, GLSL1 streak particles, and CPU foliage/cloth sway (`obj.userData.isWindSwayable = true`).

- **Enable:** Set `"wind": { "enabled": true, ... }`.

```json
{
  "look": {
    "depthAlpha": true,
    "wind": {
      "enabled": true,
      "direction": [0.94, 0.0, 0.34],
      "speed": 7.5,
      "turbulence": 0.45,
      "heightGradient": 0.10,
      "gustFreq": 0.35
    },
    "volumetric": {
      "enabled": true,
      "preset": "dry_dust",
      "maxSteps": 64,
      "useNoiseVolume": true
    },
    "streakParticles": {
      "enabled": true,
      "preset": "blown_dust",
      "count": 1200,
      "seed": 9001
    }
  }
}
```

---

## Performance Benchmark (`270x480` Combined Test Scene)

Measured on this machine using `node scripts/film/verify-volumetric-steps.mjs --step benchmark` on `set_g_volumetric_test` at **270×480** (`129,600 px`) under **Headless Chromium WebGL2 (SwiftShader CPU software rasterizer)**, synchronized per frame with a `1×1 gl.readPixels` GPU completion barrier (1 warm-up frame + 2 timed frames averaged):

| Feature / Configuration (`270×480`, SwiftShader CPU WebGL2) | Mean (ms/frame) | Delta vs Baseline (ms) |
|---|---:|---:|
| Baseline (All OFF) | 115.7 | +0.0 |
| 1. Depth in Alpha (`depthAlpha`, float RT) | 121.9 | +6.2 |
| 2. Volumetric Layer Pass (64 steps, procedural 3D noise) | 9,996.6 | +9,880.9 |
| 3. Helical Wound Noise Column (64 steps, radial empty-space skip) | 3,479.6 | +3,363.9 |
| 4. Tileable 128³ 4-Channel Noise Volume Asset (64 steps) | 11,241.3 | +11,125.6 |
| 5. In-Volume God Rays (5-tap geom shadow march, on top of 4) | 11,787.1 | +11,671.4 (+545.8 over #4) |
| 6a. Sub-Frame Accumulation (4× Halton, 24 fps, 180° shutter) | 483.9 | +368.2 |
| 6b. Sub-Frame Accumulation (8× Halton, 24 fps, 180° shutter) | 968.9 | +853.2 |
| 7. Streak Particles (900 instanced, `>=1px`, depth-occluded) | 130.4 | +14.7 |
| 8. Unified Wind (Volumetric + 900 Streaks + Foliage/Cloth sway) | 11,887.9 | +11,772.2 |
| **All 8 Combined (1× sample, 64-step helical + 128³ + god rays + streaks + wind)** | **3,539.4** | **+3,423.7** |
| **All 8 Combined (4× Halton, 64-step helical + 128³ + god rays + streaks + wind)** | **13,701.4** | **+13,585.7** |

*Notes on SwiftShader vs. Hardware GPU:* Because SwiftShader emulates every ray-march step and 8 MB 3D trilinear texture lookup on CPU cores, 64-step full-frame raymarching takes ~3.5–11.8 s/frame on software GL (whereas helical radial skipping cuts cost ~3×). Reducing `maxSteps` to `24–32` scales volumetric cost linearly for fast CPU previews, and a hardware GPU executes the same 3D-texture ray-march ~50–200× faster.

---

## Known Limitations & Untested Environments

- **Software WebGL2 only in this container:** All renders and timings above ran on headless Chromium SwiftShader CPU WebGL2 (`EXT_color_buffer_float` enabled). Hardware GPU performance and `HalfFloatType`-only fallback devices (GPUs without `EXT_color_buffer_float`) were not tested on physical hardware here.
- **Screen-space depth probing for Step 5 god rays:** Because geometry occlusion probes Step 1's camera-space depth buffer during the 5-tap sun shadow march, objects completely outside the camera frustum cannot cast volumetric shadows into the frame (a full directional shadow map would be needed for off-screen occluders).
- **Foliage/cloth sway tagging:** Step 8's CPU wind sway (`applyUnifiedWindToScene`) is verified on the reeds and cloth banners in `set_g_volumetric_test`; existing documentary sets (`set_a_desk` .. `set_f_deep_orbit`) do not tag props with `userData.isWindSwayable = true` so their existing choreography remains unchanged unless explicitly opted in.
- **Work-tree note:** Per the repository layout in this container, changes were made in the active workspace copy under `src/film/volumetrics/`, `scripts/film/`, `public/assets/volumetrics/`, and `config/look_examples/` with zero modifications to existing Encre / ligneClaire modules or legacy shot scripts.
