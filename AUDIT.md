# AUDIT.md — Codebase Architecture, Gap Matrix, DoF/Flatness Diagnosis & Upgrade Plan

> Generated during **Phase 0 (Read-Only Audit)** before modifying any existing source files.
> Engine Constraints: 100% code-only deterministic TypeScript + React + Three.js, zero `.glb`/image/video external media calls at runtime, zero silent regressions (all new capabilities gated behind feature flags, default OFF for legacy timelines).

---

## A. Architecture Map & Data Flow

### End-to-End Pipeline
```
Raw Script / SCRIPT_LIBRARY (src/data/scriptLibrary.ts)
  └─▶ Scene Assembler (src/compiler/sceneAssembler.ts)
        ├─▶ Vault & Learned Memory Lookup (src/vault/sceneAssetVault.ts, src/vault/learnedMemory.ts)
        ├─▶ Semantic World Rules & Exclusion Corridors (src/compiler/worldRules.ts)
        ├─▶ Character-Camera Speed Coupling (src/animation/cameraCoupling.ts)
        └─▶ Smart Sightline Guard (src/compiler/sightlineGuard.ts)
  └─▶ UniversalTimeline / UniversalBeat[] (src/types/story3d.ts)
  └─▶ Pre-Render Logic Checker (src/engine/logicChecker.ts — Checks 1..8)
  └─▶ StoryStage3D (src/scene3d/StoryStage3D.ts)
        ├─▶ ChannelMaterialSystem (src/scene3d/celMaterials.ts + src/styles/materialFactory.ts + src/styles/styleRegistry.ts)
        ├─▶ EnvironmentSet3D (src/scene3d/environmentBuilder.ts + src/scene3d/modularShellBuilder.ts)
        ├─▶ CharacterRig3D & PropRig3D (src/scene3d/characterBuilder.ts, src/scene3d/propBuilder.ts)
        ├─▶ WeatherSystem3D & PointCloudRenderer (src/scene3d/weatherSystem3d.ts, src/scene3d/PointCloudRenderer.ts)
        ├─▶ Camera Evaluator (src/scene3d/easing.ts)
        └─▶ Direct single-pass WebGLRenderer.render(scene, camera)
  └─▶ 2D Canvas Overlay Compositor (src/scene3d/vfxOverlayRenderer.ts + Stage3DViewport.tsx)
        └─▶ Offline WebCodecs + mp4-muxer Export (src/scene3d/videoExport3d.ts) & Audio Synth (src/engine/audioSynth.ts)
  └─▶ Programmatic Automation Contract (src/api/engineAgentApi.ts mounted to window.EngineAgentAPI in src/App.tsx)
```

### Core Directory Responsibilities
- `src/ink_engine/`: Seeded PRNG (`prng.ts`: `mulberry32`, `hashInt`, `fbm1D`), 2.5D ink hatching/lighting/primitives.
- `src/compiler/`: Deterministic script-to-scene assembly (`sceneAssembler.ts`), entity dependency & exclusion corridors (`worldRules.ts`), hero sightline guard (`sightlineGuard.ts`).
- `src/animation/`: Character-camera speed coupling (`cameraCoupling.ts`).
- `src/scene3d/`: Three.js WebGL stage (`StoryStage3D.ts`), 11 channel presets (`channelPresets.ts`), materials & outlines (`celMaterials.ts`), 4+4 environments (`environmentBuilder.ts`, `modularShellBuilder.ts`), actors (`characterBuilder.ts`), props (`propBuilder.ts`), weather (`weatherSystem3d.ts`), GPU point cloud (`PointCloudRenderer.ts`), 2D VFX overlay (`vfxOverlayRenderer.ts`), WebCodecs MP4 export (`videoExport3d.ts`).
- `src/engine/`: Pre-render logic checker (`logicChecker.ts`), Web Audio procedural synthesizer (`audioSynth.ts`), legacy 2.5D captions/pipeline/transitions.
- `src/api/`: `window.EngineAgentAPI` contract (`engineAgentApi.ts`), wired in `src/App.tsx` via `mountEngineAgentAPI(...)`.
- `scripts/`: Headless automation (`render-agent.mjs`, `render-driver.mjs`, `render-utils.mjs`).

---

## B. Part 5 Deep-Dive: Current Render Pass Order, DoF & Flatness Diagnosis

### 1. Current Render Pass Order (3D Engine)
1. **3D Single-Pass Forward Render** (`src/scene3d/StoryStage3D.ts:582`):
   - `this.renderer.render(this.scene, this.camera)` draws ALL opaque toon/standard meshes, **inverted-hull `BackSide` outlines** (`src/scene3d/celMaterials.ts:227`), **`EdgesGeometry(28°)` `LineSegments` ink contours** (`src/scene3d/celMaterials.ts:245`), contact shadow discs (`y = 0.005`), weather particles, and optional GPU point cloud in ONE single forward pass directly to the default framebuffer.
   - **No `WebGLRenderTarget`, no `DepthTexture`, no post-processing composer, and NO 3D DoF pass exist.**
2. **2D Overlay Canvas Compositor** (`src/scene3d/vfxOverlayRenderer.ts:12–205`, invoked in `Stage3DViewport.tsx:253` and `videoExport3d.ts`):
   - Draws radial vignette, screen-space corner ink cross-hatching, whip-pan streaks, beat bursts, halftone dot screen, and film grain **on top of** the WebGL canvas in 2D Canvas — completely blind to 3D depth or Circle of Confusion (CoC).

### 2. Why DoF Is Missing / Broken Today (All 5 Root Causes Verified)
1. **No physical camera / DoF pass in 3D**: `StoryStage3D.ts` uses only `fov` (degrees) with no `focalLengthMm`, `sensorWidthMm`, `fStop`, or `focusDistance`. The only `dofBlurPx` exists in the legacy 2.5D engine (`src/camera/lensFx.ts:32`) and is explicitly hardcoded to `dofBlurPx: 0` in `src/scene3d/videoExport3d.ts:139`. PointCloudRenderer has a particle-only `uFocusDistance` (`src/scene3d/PointCloudRenderer.ts:26`) that never affects scene meshes.
2. **No hero auto-focus tracking**: `StoryStage3D.ts` never computes camera-to-hero eye/torso distance per frame, has no critically damped spring focus pull, and no rack-focus keyframes.
3. **Fixed un-fitted `near`/`far` frustum**: `StoryStage3D.ts:173` hardcodes `new THREE.PerspectiveCamera(44, width / height, 0.1, 140)` regardless of actual shot bounds, wasting 24-bit depth buffer precision near `0.1m` and risking precision loss across long shots without linear depth decoding.
4. **Zero near/far CoC separation or bokeh gather**: Without a linear-depth `WebGLRenderTarget` (`DepthTexture`) and golden-angle disc gather, there is zero foreground bokeh, zero background blur, and zero foreground bleed protection.
5. **Pass-order inversion for outlines & hatching**: In `celMaterials.ts:225–249`, outlines and `EdgesGeometry` lines render sharp at full opacity in the forward pass, and `vfxOverlayRenderer.ts:47–82` paints screen-space hatching **after** 3D rendering with zero CoC scaling — meaning even if blur were added naively, background outlines/hatching would stay razor-sharp where `CoC > 3px`.

### 3. Why Shots Look Flat Today (Flatness Causes Verified)
1. **Missing forced 3-layer FG/MG/BG depth composition**: `sceneAssembler.ts` places actors and props at flat named anchors without enforcing foreground framing elements (0–15% depth, outer 15% margins), midground hero action, and parallax background cards.
2. **Static or pan/zoom-only cameras allowed**: `easing.ts:61–72` linearly lerps `cameraStart -> cameraEnd`, allowing shots with tiny camera translation (low FG/BG parallax ratio `< 1.5`) or telephoto FOV flattening without rejection.
3. **Square-on actor staging allowed**: Nothing enforces 25–45° three-quarter hero staging relative to the camera axis.
4. **Uniform outline thickness across depth**: `celMaterials.ts:228` uses a fixed `outlineScale` regardless of distance from camera (background outlines have the same relative screen weight as foreground silhouettes).
5. **No depth-band value/hue separation or midground volumetric cues**: `StoryStage3D.ts` applies uniform `FogExp2` (`line 416`), with no per-layer value/hue lift, no midground light shafts/dust motes, and no parallax background cards.
6. **Zero flatness / DoF QA gates**: `logicChecker.ts` validates timeline bounds, `y = 0` grounding, world rules, and sightlines, but computes zero frame-level depth/DoF/parallax/contrast/sharpness-ratio metrics.

---

## C. Gap Matrix (Full Checklist + New Capabilities)

Status legend: **PRESENT** (works as specified), **PARTIAL** (exists, incomplete or buggy), **MISSING** (not implemented).

### CORE / DETERMINISM
| Item | Status | Evidence / Notes |
|---|---|---|
| Single seeded PRNG with named sub-streams + frame-clock time | **PARTIAL** | `src/ink_engine/prng.ts` has `mulberry32`/`hashInt`/`fbm1D`, but lacks named sub-stream factory (`createSeededRng(seed, streamName)`). `App.tsx:167` uses `performance.now()` for live playback delta (export uses `f / fps`). |
| Banned-API lint/test that fails the build | **MISSING** | No automated scan failing build on `Math.random`/`Date.now`/`performance.now` inside render/compiler paths. |
| Single data pipeline (Script->BeatSheet->ShotList->Timeline->Renderer), schema-validated, hashable, hash-keyed caches | **PARTIAL** | `sceneAssembler.ts` compiles Script->`UniversalTimeline`, `render-utils.mjs` hashes beat configs, but lacks strict runtime schema validator + deterministic timeline hash helper + asset cache. |
| Structured validator errors `{code, shotId, severity, suggestedFix}` | **PARTIAL** | `src/engine/logicChecker.ts` emits `LogicCheckItem` without standardized `code` / `shotId` / `suggestedFix` fields. |
| Perf budget tests (draw calls, triangles, flat heap over long renders) | **MISSING** | `celMaterials.ts` exposes `meshCount`, no automated perf/heap soak test. |
| Engine semver + Timeline schema migrations + profile versions | **MISSING** | No `engineVersion`, `schemaVersion`, migration runner, or `profileVersion` in `types/story3d.ts` or `channelPresets.ts`. |

### DIRECTOR / WORLD LOGIC
| Item | Status | Evidence / Notes |
|---|---|---|
| `frustumStager`, `worldRules`, `sightlineGuard` | **PARTIAL** | `src/compiler/worldRules.ts` & `src/compiler/sightlineGuard.ts` are **PRESENT** (auto-spawn infrastructure, clearance corridors, edge-DoF exemption, auto-nudge). `frustumStager` (3-layer FG/MG/BG enforcement) is **MISSING**. |
| Locomotion coupled to camera speed + foot-slide metric | **PARTIAL** | `src/animation/cameraCoupling.ts` couples camera speed to stride phase (`parallel_track`, `chase_follow`, `lead_backtrack`); explicit foot-slide QA metric is **MISSING**. |
| `shotGrammar` (shot sizes, 180° rule, eyeline match, max 2 consecutive, motion continuity) | **MISSING** | `sceneAssembler.ts` avoids identical consecutive camera angles only; no formal 180° axis, eyeline match, or shot-size grammar rules. |
| `beatClassifier` (hook/claim/example/contrast/payoff/transition/question/list-item) | **MISSING** | Only 5 `CreativeIntentCategory` presets exist in `src/data/creativeIntentPresets.ts`. |
| Retention structure (pattern interrupt every 30–45s, auto chapter markers) | **MISSING** | Not implemented. |
| Shot-level auto-retry with next seed/preset on validator failure | **MISSING** | `autoFixTimelineIssues` fixes grounding/bounds deterministically, but has no bounded multi-seed mutation/re-score loop (`autoDirect`). |
| Multi-aspect reframing (9:16 and 16:9 with separate safe zones) | **PARTIAL** | `Stage3DViewport.tsx` & `videoExport3d.ts` support 9:16 and 16:9 guides/exports, but lack per-aspect safe-zone & camera reframe metadata. |

### ILLUSTRATION / CHANNEL DNA
| Item | Status | Evidence / Notes |
|---|---|---|
| Procedural props with style knobs; `InstancedMesh` for repeats; disposal discipline | **PARTIAL** | `src/scene3d/propBuilder.ts` & `environmentBuilder.ts` build procedural props; `StoryStage3D.ts` disposes geometries on cast change, but lacks `InstancedMesh` pooling for repeated scatter & misses `envRT` / material leak audits on dynamic reloads. |
| `characterRig` (skeleton, IK, blink, breathing, mouth flap, eye-line, squash/stretch, verlet, emotions) | **PARTIAL** | `src/scene3d/characterBuilder.ts` has hierarchical limbs, walk/sprint/gesture cycles, and head treatments; lacks IK feet/hands, blink, breathing, amplitude mouth flap, spring squash/stretch, verlet secondary motion, emotion presets. |
| Procedural textures (hatch/cross-hatch/grain/paper/halftone/stipple) seeded, cached, mipmapped, stable-hatch | **PARTIAL** | `src/styles/materialFactory.ts` creates hatch, cloth ticks, stubble, paper fiber textures; lacks hash-keyed cache, explicit mipmap/anisotropy config, and stable world/UV hatch mode preventing shimmer. |
| Toon pipeline (banded lighting, rim, depth+normal outlines `#0a0a0c`, variable line weight, `y=0.005` contact shadows, depth fog, parallax cards) | **PARTIAL** | `celMaterials.ts` + `StoryStage3D.ts` have 3-tone ramps, rim light, `#0a0a0c` inverted-hull & `EdgesGeometry` outlines, `y=0.005` contact shadows, `FogExp2`; missing variable depth-based line weight, parallax background cards, and layer value/hue separation. |
| Independent Lighting / Weather / VFX / PostFX modules toggled per shot | **PARTIAL** | Lighting, Weather, and VFX are strictly isolated (`sceneConfigResolvers.ts`, `StoryStage3D.ts`); PostFX/DoF module is **MISSING**. |
| Post stack (ACES, bloom, vignette, impact-only CA, frame-seeded grain, paper, motion blur, physical DoF) | **PARTIAL** | ACESFilmicToneMapping in `StoryStage3D.ts`; vignette/grain/whip-pan/chromatic-hit in 2D `vfxOverlayRenderer.ts`; physical DoF (`dofPass.ts`), depth-aware bloom, and sub-frame motion blur are **MISSING**. |
| Channel profiles (`coral_comic`, `shorts_kinetic_v1`, `longform_cinema_v1`) + validator + contrast check | **PARTIAL** | `coral_comic` + 10 profiles exist in `channelPresets.ts`; `shorts_kinetic_v1` & `longform_cinema_v1` profiles + WCAG/palette contrast validator + `channelDna` feature flags are **MISSING**. |
| Code-only typography & kinetic caption renderer | **PARTIAL** | Kinetic 2–4 word captions with highlight words exist in `Stage3DViewport.tsx` & `videoExport3d.ts`; no `.srt`/`.vtt` export or RTL/reduced-flash support. |
| Data-viz layer (charts, timelines, callouts, arrows, counters) | **PARTIAL** | `bar_columns` 3D prop exists (`propBuilder.ts`); full channel-styled charts/timelines/callouts/counters layer is **MISSING**. |

### AUDIO
| Item | Status | Evidence / Notes |
|---|---|---|
| Voice input + alignment JSON + pause/VAD + estimated-timing fallback | **MISSING** | Not implemented. |
| `audioSync` (>=90% hard cuts snapped to pauses, beat-grid cuts, J/L cuts 6–12f, emphasis FOV punch-ins 3–6% with spring) | **MISSING** | Not implemented. |
| `sfxEngine` (whoosh, impact, surface-aware footstep, click, riser, braam, UI tick, ambience, auto-ducking) | **PARTIAL** | `src/engine/audioSynth.ts` synthesizes `bass_pulse`, `chord_sting`, `whip_whoosh`, `footsteps`, `thunder_crack`, `lighter_click`; missing surface-aware variation, riser, braam, UI tick, and sidechain auto-ducking. |
| `musicEngine` (generative underscore per profile, retention-aligned sections, tension riser) | **PARTIAL** | Basic bass pulse/chord sting in `audioSynth.ts`; missing profile-specific generative underscore & retention alignment. |
| `mixer` (per-bus gain, -14 LUFS integrated, -1 dBTP limiter, voice priority) | **MISSING** | `audioSynth.ts` uses simple master gain without LUFS metering, true-peak limiting, or voice-priority bus ducking. |
| `OfflineAudioContext` deterministic audio render | **PRESENT** | `src/engine/audioSynth.ts` exports `renderOfflineAudioBuffer(...)` using `OfflineAudioContext` with seeded `mulberry32`. |
| Captions (word-highlight, platform safe zones, max 2 lines, `.srt`/`.vtt` export) | **PARTIAL** | Word-highlight & 2–4w enforcement exist; `.srt`/`.vtt` export & platform safe-zone guards are **MISSING**. |

### AGENT CONTROL / QA / RENDER / NEW CAPABILITIES
| Item | Status | Evidence / Notes |
|---|---|---|
| `window.EngineAgentAPI` + autonomous `autoDirect` + `explainShot` + `getProjectSummary` + `getWorstShots` + `applyPatch` + `renderAll` | **PARTIAL** | `src/api/engineAgentApi.ts` has 19 live methods (`getSceneState`, `loadScriptBeats`, `assembleScript`, `runLogicChecker`, vault/memory); missing `autoDirect`, `explainShot`, `getProjectSummary`, `getWorstShots`, `applyPatch`, `diffTimelines`, `runQA`, `renderContactSheet`, `setProfile`, `setSeed`, `regenShot`, `renderAll`, debug views. |
| `AGENT.md` (<300 lines) with schemas, error codes, workflows | **PARTIAL** | `AGENT.md` exists (18 lines) but lacks schemas, error codes, and one-call `autoDirect`/`renderAll` workflows. |
| `directorView` (2D floorplan, cut-snap markers, 1-click Contact Sheet PNG with QA badges) | **MISSING** | Not implemented. |
| QA Suite + 9 Flatness/DoF Gates (`depthBandOccupancy`, `sharpnessRatio`, `parallaxRatio`, `valueSeparation`, `lightingContrast`, `focusHit`, `outlineBlurConsistency`, `depthPrecision`, `flatnessScore`) + flat-vs-good calibration test | **MISSING** | Only `logicChecker.ts` (Checks 1–8) exists; no `qaSuite.ts`, no flatness/DoF scoring, no `qa-report.json`. |
| Golden-frame SSIM regression + SwiftShader mode | **MISSING** | `StoryStage3D.ts` detects SwiftShader (`detectSoftwareWebGL`), no golden SSIM regression harness. |
| Render driver (chunked checkpoints, crash resume, watchdog, draft mode, benchmark) | **PARTIAL** | `scripts/render-driver.mjs` supports frame resume, 0-byte purge, hash invalidation, `render_status.json`, ffmpeg encode; missing 60–90s chunk manifest, memory watchdog, draft mode preset, and `scripts/benchmark.mjs` / `scripts/check-frames.mjs`. |
| Publish kit (`chapters.txt`, `.srt`/`.vtt`, 3 seeded thumbnail variants, `manifest.json`), multi-aspect export, seed-sweep, loop-friendly Shorts | **MISSING** | Not implemented. |
| Look-dev quality score, style fingerprint, camera feel library, hook optimizer, long-form pacing guard, asset determinism cache, crash-safe autosave + timeline diff | **MISSING** | Not implemented. |

**Checklist Summary**: **1 PRESENT**, **21 PARTIAL**, **27 MISSING** (including all new autonomous director, physical DoF, and flatness-gate capabilities).

---

## D. Risks Identified (Before Changes)

1. **Nondeterminism in Core Compiler / Vault / Logic Checker**:
   - `src/compiler/sceneAssembler.ts:834`: uses `Date.now()` to generate timeline ID (`assembled-${Date.now()...}`).
   - `src/engine/logicChecker.ts:505`: uses `new Date().toISOString()` in report timestamp.
   - `src/vault/learnedMemory.ts:130,141`, `src/vault/sceneAssetVault.ts:282,290`: use `Date.now()` / `new Date().toISOString()`.
   - `src/App.tsx:167,171`: uses `performance.now()` for live interactive playback (acceptable for wall-clock preview, must NEVER enter deterministic export/render-driver frame stepping).
   - **Zero `Math.random()` calls exist anywhere in `src/`** (already clean; needs an automated build-failing guard to keep it that way).
2. **Memory Leaks & 20-Minute Render Risks**:
   - `StoryStage3D.ts:431,457` disposes geometries on beat cast/prop change, **but does not dispose `envSet` materials/textures if rebuilt**, and `Stage3DViewport.tsx` creates a new `CanvasRenderingContext2D` radial gradient every frame in `vfxOverlayRenderer.ts:36` (acceptable for 2D canvas, low overhead, but 3D render targets for DoF MUST be allocated once, resized in-place, and disposed in `StoryStage3D.dispose()`).
   - Long-form 20-minute renders (36,000 frames @ 30fps) require chunked 60–90s encoding with memory watchdog and periodic WebGL context / page recycling in `scripts/render-driver.mjs` so browser heap stays flat.
3. **Depth Precision & DoF Coupling**:
   - Fixed `near = 0.1, far = 140` wastes depth buffer precision. Tightening `near/far` per shot from scene bounds + linearizing depth in `dofPass.ts` eliminates z-fighting and quantization at hero distance.

---

## E. Prioritized Upgrade Plan (5 Non-Regressive Flagged Stages)

All new features ship behind `channelDna.features` / `EngineFeatureFlags` (default `false` for existing projects/timelines so baseline output stays identical):

1. **Stage 1 — Determinism, Schema/Versioning, Feature Flags, Scale & Focus Tracking**:
   - Named sub-stream PRNG (`createSeededRng`, `hashObjectDeterministic`) in `src/ink_engine/prng.ts`; remove `Date.now()` from `sceneAssembler.ts` deterministic IDs.
   - Banned-API lint/check script (`scripts/check-determinism.mjs`).
   - Engine semver (`ENGINE_VERSION = '2.0.0'`), `schemaVersion`, `profileVersion`, `EngineFeatureFlags` (`channelDna`), timeline schema validator & migrator (`src/engine/timelineSchema.ts`), plus `shorts_kinetic_v1` and `longform_cinema_v1` channel profiles.
   - Physical camera lens helpers (`focalLengthMm <-> fov`, `1 unit = 1 meter`), tight per-shot `near`/`far` fitting, and critically damped hero auto-focus + rack-focus tracker (`src/scene3d/focusTracker.ts`).
2. **Stage 2 — Physical DoF Pass, Pass Order & Debug Views**:
   - New `src/scene3d/dofPass.ts`: `WebGLRenderTarget` with `DepthTexture`, exact physical CoC (`CoC = (A * f * |S2 - S1|) / (S2 * (S1 - f))`), near/far CoC layer separation, deterministic golden-angle disc gather (24–48 samples), bokeh highlight weighting, outline CoC attenuation, and debug render modes (`depth`, `coc`, `layerMask`, `parallax`).
   - Wire gated behind `features.physicalDof` (default `false` for existing projects, `true` for new `shorts_kinetic_v1` / `longform_cinema_v1` or explicit enable).
3. **Stage 3 — 3-Layer Staging, Camera Feel, Shot Grammar & Visual Finish**:
   - `src/compiler/frustumStager.ts`: enforces 3-layer FG (0–15% depth, outer 15% edge framing) / MG (hero) / BG (landmarks + parallax cards) composition.
   - `src/animation/cameraFeel.ts`: 24–50mm hero lenses, mandatory camera translation (rejects zoom/pan-only shots), 25–45° three-quarter hero staging, seeded handheld micro-shake, slow push-in settle, whip-pan motion-blur mask, dolly-zoom, easing presets per shot size.
   - `src/compiler/shotGrammar.ts` + `src/compiler/beatClassifier.ts`: 8 beat tags, shot sizes, 180° rule, eyeline match, max 2 consecutive same size/angle, retention interrupts every 30–45s, hook optimizer (first 3s), long-form pacing guard (20s stasis detector), loop-friendly Shorts mode.
   - Depth-variable outline weight, layer value/hue separation, midground dust motes/light shafts, parallax background cards in `StoryStage3D.ts` / `celMaterials.ts` (all flag-gated).
4. **Stage 4 — Flatness & QA Gates, Autonomous Director Loop (`autoDirect`) & Token-Minimizing Agent API**:
   - `src/engine/qaSuite.ts`: all 9 flatness/DoF metrics (`depthBandOccupancy`, `sharpnessRatio`, `parallaxRatio`, `valueSeparation`, `lightingContrast`, `focusHit`, `outlineBlurConsistency`, `depthPrecision`, `flatnessScore`) + style fingerprint + foot-slide metric + structured errors `{code, shotId, severity, suggestedFix}` + `qa-report.json` + golden flat-vs-good calibration proof (flat < 50, good > 80).
   - `src/engine/autoDirector.ts`: bounded deterministic in-app loop `autoDirect(script, profile, opts)` (maxTriesPerShot=8, <400-token report with `needsHuman`), `explainShot(id)`, `getProjectSummary()` (<500 tokens), `getWorstShots(n)`, `applyPatch(patch)`, `diffTimelines(a, b)`, `renderAll(preset)`, crash-safe autosave.
   - Extend `window.EngineAgentAPI` (`src/api/engineAgentApi.ts` + `src/App.tsx`) and update `AGENT.md` (<300 lines).
5. **Stage 5 — Audio-First Pacing, Publish Kit & Render Driver Stability**:
   - `src/engine/audioSync.ts`: alignment JSON schema, pause/VAD snapping (>=90% hard cuts snapped to word pauses, reports real %), J/L cuts (6–12f), emphasis FOV punch-ins (3–6% with spring settle).
   - `src/engine/audioMixer.ts`: per-bus gains, -14 LUFS integrated normalization, -1 dBTP true-peak limiter, voice-priority auto-ducking, extended procedural SFX (riser, braam, surface-aware footsteps, UI tick).
   - `src/engine/publishKit.ts`: `.srt`, `.vtt`, `chapters.txt`, 3 seeded thumbnail variants, `manifest.json` (version, seed, hashes), multi-aspect export metadata, RTL & reduced-flash helpers.
   - `scripts/check-frames.mjs`, `scripts/benchmark.mjs`, and chunked checkpoint/watchdog/draft mode upgrades in `scripts/render-driver.mjs` + full automated verification suite (`scripts/verify-upgrade.mjs`).

---

## F. Post-Upgrade Implementation Status & Verification Results

All 5 stages have been implemented behind `EngineFeatureFlags` (`LEGACY_FEATURE_FLAGS_OFF` default `false` on all 11 legacy channels; `V2_FEATURE_FLAGS_ON` default `true` on `shorts_kinetic_v1` and `longform_cinema_v1`).

### Upgraded Capabilities Now `PRESENT`
- **Determinism, Versioning & Schema**: `src/ink_engine/prng.ts` (`createSeededRng`, `hashObjectDeterministic`, `frameClockSec`), `scripts/check-determinism.mjs` (0 banned APIs), `src/engine/timelineSchema.ts` (validator, v1→v2 migrator, hashes, `DeterministicAssetCache`, WCAG contrast validator), `src/engine/logicChecker.ts` (`structuredErrors`).
- **Physical DoF, Focus & Precision**: `src/scene3d/focusTracker.ts` (metric scale, thin-lens CoC, tight near/far fitting, depth precision check, critically damped `HeroFocusTracker` + rack focus), `src/scene3d/dofPass.ts` (Color+`DepthTexture` RT, half-res signed CoC, 32-tap golden-angle disc gather with near/far separation & bleed protection, outline CoC attenuation, 4 debug views: `depth`, `coc`, `layerMask`, `parallax`), `src/scene3d/celMaterials.ts` (`updateDepthVariableOutlines`), `src/scene3d/depthAtmosphereLayer.ts` (light shafts, 240 dust motes, 3-layer parallax cards), wired into `src/scene3d/StoryStage3D.ts`.
- **Director Grammar & Anti-Flatness**: `src/compiler/frustumStager.ts` (3-layer FG/MG/BG + outer-15% edge-DoF + 25–45° three-quarter hero staging), `src/animation/cameraFeel.ts` (24–50mm lenses, mandatory camera translation/parallax, 7 feel presets), `src/compiler/shotGrammar.ts` (8-role beat classifier, 180° rule, max 2 consecutive shot sizes, 30–45s retention interrupts, hook optimizer, 20s stasis guard, loop-friendly Shorts).
- **Flatness QA & Autonomous Director**: `src/engine/qaSuite.ts` (all 9 metrics + flat-vs-good calibration), `src/engine/autoDirector.ts` (`runAutonomousDirector`, `explainShotFlatness`, `buildProjectSummary`, `getWorstShotsReport`, `applyTimelinePatch`, `diffTimelines`), wired into `window.EngineAgentAPI` (`src/api/engineAgentApi.ts`, `src/App.tsx`, `src/components/Stage3DViewport.tsx`) and documented in `AGENT.md`.
- **Audio Pacing, Publish Kit & Render QA**: `src/engine/audioSync.ts` (VAD/pause snapping `>=90%`, J/L cuts, emphasis FOV punch-ins), `src/engine/audioMixer.ts` (-14 LUFS / -1 dBTP limiter, voice-priority ducking, procedural SFX), `src/engine/publishKit.ts` (`.srt`, `.vtt`, `chapters.txt`, 3 thumbnail specs, `manifest.json`), `scripts/check-frames.mjs`, `scripts/benchmark.mjs`, `scripts/verify-upgrade.mjs`.

### Verified Test Runs
- `node scripts/check-determinism.mjs` -> **PASS** (`0` banned APIs across 7 core engine directories).
- `npx tsx scripts/verify-upgrade.mjs` -> **PASS**:
  1. Baseline regression: **18/18** samples unchanged with legacy flags OFF (`baseline-snapshot.json`).
  2. Physical DoF & depth precision: `near=0.45m`, `far=39m`, `step=0.0064mm`, `nearCoC=-15.9px`, `farCoC=9.1px`.
  3. Golden flat-vs-good calibration: `flat=34.4 (<50)` vs `good=100 (>80)`.
  4. Autonomous director & token budgets: `shots=6`, `score=98`, `report=34tok (<400)`, `summary=93tok (<500)`, `needsHuman=0`.
  5. Audio pacing & publish kit: `cutSnap=100%`, `LUFS=-14`, `peak=-1.65dBTP`, `thumbs=3`.
  6. Long-form draft soak test: `1800` frames evaluated, `QA score=96.9`, `heapDelta=5.94 MB`.
- `node scripts/benchmark.mjs 1200 900` -> **PASS** (recommends `balanced`: 1920x1080 @ 24fps, 561.6s est <= 900s budget).
- `node scripts/check-frames.mjs` -> **PASS** (validates PNG header/IEND, 0-byte files, near-black luma, and non-cut brightness jumps).

---

## G. Phase 0 Read-Only Audit — `rain_noir_iso` Style Plug-in & Character Style Bug

> Captured read-only before Stage 1 code edits. Baseline snapshot saved to `baseline-stage1-before.json` (52 deterministic samples across all 13 existing channels × 4 pinned frames `[0, 30, 120, 210]`, covering environment, camera, lighting, weather, VFX, captions, and audio cues).

### 1. Exact Pipeline & Hook Point Map
1. **SceneSpec Extraction & Keyword Mapping (`src/compiler/sceneAssembler.ts`)**:
   - `parseRawScriptToBeats(rawScript)` (lines 305–335) splits newline beats; `classifyArchetype(text)` (lines 337–350) maps keywords (`corridor|hallway`, `room|office`, `street|alley|rain`, default `outdoor_ground`); `classifyActorArchetype(text)` (lines 352–381) maps keywords to `{ archetype, motion, prop }`; `POLY_PIZZA_CATALOG` (lines 148–212) maps prop keywords; `buildLightingWeatherVfx` maps mood keywords (`rain|storm`, `fog|mist`, `night|midnight`, `dawn|day`) to beat lighting/weather/VFX.
   - **Minimal hook point**: `assembleScriptToTimeline()` checks `getStylePlugin(styleId)` and delegates to `plugin.parseConditions(...)` + `plugin.assembleScene(spec, cond, seed)` when provided, otherwise runs the unchanged existing path.
2. **Render Style Mode & Style Tabs Registration**:
   - `src/types/story3d.ts` (`StyleMode` lines 8–15, `ChannelId` lines 68–81).
   - `src/styles/styleRegistry.ts` (`STYLE_REGISTRY` & `STYLE_MODE_LIST` lines 25–213) feeds the **"Render Style Mode"** `<select>` in `src/components/VaultAndQcView.tsx:517–529` and the Stage Style drawer buttons in `src/components/Stage3DViewport.tsx:662–685`.
   - `src/scene3d/channelPresets.ts` (`CHANNEL_PRESETS` & `CHANNEL_LIST` lines 92–874) feeds the Stage dock featured style tabs (`FEATURED_CHANNELS` in `src/components/Stage3DViewport.tsx:148, 1697–1724`) and the **"All"** style grid (`Stage3DViewport.tsx:547–582`).
   - **Minimal hook point**: Add `src/styles/stylePlugin.ts` (`StylePlugin` registry wrapping existing styles via a default adapter + registering `rain_noir_iso` behind feature flag `rainNoirIsoEnabled`), add `'rain_noir_iso'` to `StyleMode`/`STYLE_REGISTRY` and `ChannelId`/`CHANNEL_PRESETS` as `"12 Rain Noir Iso"`.
3. **Timeline JSON -> Stage Consumption (`src/App.tsx` -> `Stage3DViewport.tsx` -> `StoryStage3D.ts`)**:
   - `App.tsx` owns `timeline`, `channelId`, `styleOverride`, `lightingState`, `weatherState`, `vfxState`, `viewportOptions`, and `currentTime`; passes them into `Stage3DViewport.tsx`, which invokes `StoryStage3D.renderFrame(...)` using the single host `WebGLRenderer`.
4. **Weather / Lighting / VFX Panel State**:
   - Strictly isolated React slices in `src/App.tsx:104–133` (`lightingState`, `weatherState`, `vfxState`), each with `{ enabled: boolean, config }`, resolved via `src/scene3d/sceneConfigResolvers.ts` (`resolveBeatLighting`, `resolveBeatWeather`, `resolveBeatVfx`) and edited in `src/components/SceneInspectorPanels.tsx` preserving "Preview Override" semantics.
5. **Vault Keys & Learned Fix Memory**:
   - `src/vault/sceneAssetVault.ts:259–302` (`saveSceneAsset`, `STORAGE_KEY = 'encre3d_scene_vault_v1'`) keys entries only by plain slug `sceneId` (no `styleId`, `styleVersion`, or `characterStyleVersion`).
   - `src/vault/learnedMemory.ts:121–180` (`recordLearnedRule`, `queryLearnedRules`) filters optionally by `styleMode` (default `'any'`), not versioned per `styleId`.
6. **Actors / Characters Build, Cache & Restyle**:
   - `src/scene3d/characterBuilder.ts:36–902` (`buildCharacterRig3D`) builds every actor using one single geometry/proportion rig (`pelvisY = 0.84`, identical limb/head ratios across all styles).
   - `src/scene3d/StoryStage3D.ts:457–483` (`syncBeatCastAndProps`) caches actors by `actorSig = id:archetype:prop:glbAssetUrl`.
   - `src/scene3d/StoryStage3D.ts:313–349` (`syncMaterialStyle`) updates shared `ChannelMaterialSystem` slots in-place and toggles `setCharacterHeadTreatment()`.
7. **`window.EngineAgentAPI` Wiring & Export Capture**:
   - Interface in `src/api/engineAgentApi.ts`, mounted via `mountEngineAgentAPI` in `src/App.tsx`.
   - Export in `src/scene3d/videoExport3d.ts` steps `stage.renderFrame(t, ...)` deterministically at `frame / fps`, composites 2D VFX + captions, and encodes MP4 via WebCodecs + `mp4-muxer` (and headless capture via `scripts/render-driver.mjs`).

### 2. Root Cause Diagnosis — Bug: "Characters Do Not Change Appearance When Style Changes"
Verified across exact source files, the bug has **4 compounding root causes** (from the audit checklist):
1. **One geometry builder for all styles** (`src/scene3d/characterBuilder.ts:36`): `buildCharacterRig3D()` constructs identical cylinder/box geometry, proportions (`pelvisY = 0.84`, head-to-body ratio, limb thickness, coat silhouette) regardless of which style is active.
2. **Cached actors + no rebuild on style switch** (`src/scene3d/StoryStage3D.ts:458–483`): `actorSig` omits `styleId`, `styleMode`, and `characterStyleVersion`. Switching styles never triggers actor disposal or rebuild; `syncMaterialStyle()` only swaps shared material pointers in place.
3. **Hardcoded/shared materials & missing `userData.styleId`** (`src/scene3d/celMaterials.ts:158–201, 314–337`): Actors share global environment/prop material slots (`propMetal`, `roof`, `architectureA`, `inkFeature`) mutated in place, with zero per-style character material factory (`styleMaterial(role, styleId, params)`) and zero `mesh.userData.styleId` tags.
4. **Vault keys without style id / version** (`src/vault/sceneAssetVault.ts:265–294`, `src/vault/learnedMemory.ts:121–152`): Vault keys exclude `styleId`, `styleVersion`, and `characterStyleVersion`, allowing stale cross-style reuse and unversioned fix rules.

### 3. Stage 1 Implementation Plan
1. `src/styles/stylePlugin.ts`: `StylePlugin` contract, registry, `styleChanged` event emitter, default adapter wrapping all existing styles with zero environment/camera regressions, and feature-flagged `rain_noir_iso` plug-in.
2. `src/scene3d/characterStyleMaterials.ts` + `src/scene3d/characterStyleProfiles.ts` + `src/scene3d/characterStyleSystem.ts`: Style-independent `CharacterSpec`, distinct `CharacterStyle` definitions for ALL 11 existing styles + v2 profiles + `rain_noir_iso`, sole `styleMaterial(role, styleId, params)` factory (with build-failing lint guard against direct `new THREE.*Material` in character code), `buildCharacter(spec, styleId, seed) -> THREE.Group`, full `userData.styleId` tagging, and seamless dispose + rebuild on style switch preserving poses/animation time/positions.
3. Versioned Vault keys `(styleId, styleVersion, characterStyleVersion)` + per-style Learned Fix Memory keying.
4. UI wiring ("12 Rain Noir Iso" tab + Render Style Mode dropdown + "All" view) + Vault & QC **"Character Lineup"** & **"Character Style Audit"** + 4 Character QA gates (`characterStyleMatch`, `characterStyleDistinct`, `noSharedMaterials`, `characterIdentityStable`) + `EngineAgentAPI` methods (`listStyles`, `setStyle`, `renderCharacterLineup`, `getStyleReport`).

