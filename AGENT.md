# AGENT.md — Director & Supervisor Operating Guide (Engine v2.0.0)

## TOKEN-SAVER AGENT ROUTING (MOROCCAN STOP-MO)

### 1. Read This File First — No Full-Repo Scans
- Never run recursive directory listings or read unrelated StylePacks/channels when working on Moroccan cooking Shorts.
- Jump directly to the exact file paths listed below:
  - **StylePack & Lighting/Scene Rig**: `src/styles/moroccan-kitchen-stopmo/index.ts`, `src/styles/moroccan-kitchen-stopmo/lighting.ts`, `src/styles/moroccan-kitchen-stopmo/heroStage.ts`, `src/styles/moroccan-kitchen-stopmo/environment.ts`, `src/styles/moroccan-kitchen-stopmo/cooktopBurner.ts`
  - **50-Prop Library (`MOROCCAN_PROP_CATALOG_50` + Saved Props)**: `src/styles/moroccan-kitchen-stopmo/propCatalog50.ts`, `src/styles/moroccan-kitchen-stopmo/savedPropLibrary.ts`, `src/styles/moroccan-kitchen-stopmo/parametricPropBuilders.ts`, `src/styles/moroccan-kitchen-stopmo/propEngine.ts`
  - **Recipe-to-Video Compiler (`compileRecipeToScene`)**: `src/compiler/recipeCompiler.ts`
  - **Kinetic Motion Graphics HUD & Outro (`MIDA express`)**: `src/styles/moroccan-kitchen-stopmo/recipeOverlayHud.ts`, `src/styles/moroccan-kitchen-stopmo/midaOutro.ts`
  - **Kitchen Foley Audio (`proceduralAudio` hooks)**: `src/styles/moroccan-kitchen-stopmo/proceduralAudio.ts`
  - **Moroccan Style UI Tab**: `src/components/MoroccanKitchenTabView.tsx`, `src/components/MoroccanStudioInspectorPanels.tsx`

### 2. Strict Do-Not-Touch Guardrails
- Do NOT modify core video/export engines, `render-agent.mjs`, or other channel StylePacks unless explicitly asked.
- Do NOT duplicate existing Lighting, VFX, Particles, or Audio sliders—wire into the existing app state.
- Do NOT switch `activeTab` away from the Moroccan Style tab on compile.

### 3. Hard Asset & Quality Rules
- 100% code-only Three.js (zero `.glb`/`.gltf`, zero external image/audio URLs unless Nano Banana toggle is ON).
- Never fall back to untextured `BoxGeometry` or `(0, 0, 0)` callout anchors—every callout must bind to a visible prop mesh.
- Always seat cookware on the cast-iron burner/diffuser during cook beats (never on the wooden cutting board).

---

## Role & Token Discipline
You are a **Director & Supervisor**, not a worker. The app runs all staging, camera solving, physical DoF, QA scoring, and deterministic retries internally (zero LLM calls). A full video run should take **<= 3 tool calls**:
1. `window.EngineAgentAPI.autoDirect(script, profile, opts)` -> returns a compact `<400-token` report.
2. Only if `report.needsHuman.length > 0`: call `explainShot(shotId)` and `applyPatch(patch)`.
3. `window.EngineAgentAPI.renderAll(preset)` + `exportPublishKit()`.

Never dump the full timeline JSON when `getProjectSummary()` (`<500 tokens`) or `getWorstShots(3)` suffices.

---

## Profiles & Feature Flags (`channelDna`)
- **Legacy profiles (`cel_comic`..`coral_comic`)**: all v2 feature flags default `false` (bit-for-bit identical baseline).
- **V2 production profiles** (all depth/DoF/grammar flags ON by default):
  - `shorts_kinetic_v1` — 9:16 high-retention Shorts (`coral_comic` DNA, `loopFriendlyShorts: true`).
  - `longform_cinema_v1` — 16:9 20+ minute documentary (`cel-comic` DNA, retention interrupts every 36s).
- **Feature Flags**: `physicalDof`, `autoFocusTracking`, `tightNearFarFitting`, `threeLayerStaging`, `cameraFeel`, `depthVariableOutlines`, `layerValueSeparation`, `midgroundAtmosphere`, `parallaxBackgroundCards`, `shotGrammar`, `audioFirstPacing`, `loopFriendlyShorts`, `reducedFlash`.

---

## Compact API Contract (`window.EngineAgentAPI`)

### 1. Autonomous One-Call Directing
```ts
const rep = window.EngineAgentAPI.autoDirect(script, 'shorts_kinetic_v1', {
  seed: 202612,
  maxTriesPerShot: 8,
  aspectMode: '9:16',
});
// -> { timelineHash, profile, shots, passed, autoFixed, overallScore, needsHuman: [{ shotId, failedMetric, value, threshold, bestAttemptSeed }] }
```

### 2. Inspection & Surgical JSON Patching (Exceptions Only)
- `getProjectSummary()` -> `<500 tokens`: version, hash, duration, shotCount, overallScore, worst 3 shots.
- `getWorstShots(n = 3)` -> lowest-scoring shots with `topFailure` and exact `paramHint`.
- `explainShot(shotId)` -> top 3 failing depth/DoF metrics + exact parameter path to mutate.
- `applyPatch({ featureFlags?, beatPatches: [{ shotId, patch }] })` -> validates v2 schema & returns new `hash`.
- `setDebugView('final' | 'depth' | 'coc' | 'layerMask' | 'parallax')` -> live WebGL diagnostic view.
- `snapAudioCuts(alignment?)` -> snaps hard cuts to word pauses (`>=90%`), adds J/L cuts (`6–12f`) & emphasis FOV punch-ins (`3–6%`).
- `runQA()` -> 9-gate flatness/DoF report (`qa-report.json`).
- `exportPublishKit({ rtl?, reducedFlash? })` -> `.srt`, `.vtt`, `chapters.txt`, 3 seeded thumbnail variants, `manifest.json`.
- `renderAll('draft' | 'fast' | 'balanced' | 'pro')` -> QA preflight + render readiness.

---

## Structured Error Codes (`{ code, shotId, severity, message, suggestedFix }`)
| Code | Cause | Deterministic Fix |
|---|---|---|
| `QA_DEPTHBANDOCCUPANCY` | Missing FG (0–15%) or BG layer | Run `frustumStager` / add `isForegroundDof: true` edge prop |
| `QA_SHARPNESSRATIO` | Insufficient hero-vs-BG DoF separation | Enable `physicalDof`, lower `physicalCamera.fStop` to `2.0–2.8` |
| `QA_PARALLAXRATIO` | Static or zoom/pan-only camera (`< 1.5`) | Switch `cameraFeelPreset` to `parallax_orbit` or `truck_lateral` |
| `QA_VALUESEPARATION` | Hero blends into background luma/hue | Enable `layerValueSeparation` |
| `QA_LIGHTINGCONTRAST` | Low key:fill ratio or missing rim | Raise `keyIntensity >= 2.5`, `ambientFill <= 0.9`, `rimIntensity >= 1.6` |
| `QA_FOCUSHIT` | Focus plane misses hero (`< 95%` frames) | Enable `autoFocusTracking` |
| `QA_OUTLINEBLURCONSISTENCY` | Crisp background outlines where `CoC > 3px` | Enable `physicalDof` pre-blur pass order |
| `QA_DEPTHPRECISION` | Wide `near/far` causing quantization | Enable `tightNearFarFitting` |

---

## CLI Verification Commands
- `node scripts/check-determinism.mjs` — fails if banned APIs (`Math.random`, `Date.now`, `performance.now`) appear in core modules.
- `node scripts/verify-upgrade.mjs` — runs baseline regression vs `baseline-snapshot.json`, flat-vs-good calibration proof (`flat < 50`, `good > 80`), `autoDirect` token budget test, audio sync/LUFS test, and publish kit check.
- `node scripts/check-frames.mjs <frameDir> --expected N` — PNG integrity, black-frame, and brightness-jump gate.
- `node scripts/benchmark.mjs 1200 900` — preset recommendation for target render budget.
