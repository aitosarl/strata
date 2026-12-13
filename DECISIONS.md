# DECISIONS.md — Deterministic Upgrade Decisions Log

All architectural ambiguities encountered during the non-regressive upgrade are resolved deterministically and logged here.

## D-001: Feature Flag Policy & Legacy Baseline Preservation
- **Decision**: Introduce `EngineFeatureFlags` inside `ChannelPreset.channelDna` (and optional `UniversalTimeline.featureFlags`). All new rendering/director capabilities default to `false` on the 11 existing `ChannelPreset` entries (`cel_comic`..`coral_comic`) and existing timelines, and default to `true` on the two new v2 production profiles (`shorts_kinetic_v1`, `longform_cinema_v1`) or when explicitly activated via `autoDirect(..., { enableUpgrades: true })` / `EngineAgentAPI`.
- **Rationale**: Guarantees bit-for-bit identical output for existing projects when new flags are OFF while letting new scripts run the full autonomous depth/DoF/QA pipeline with zero boilerplate.

## D-002: Scene Unit Scale (`1 Three.js unit = 1.0 meter`)
- **Decision**: Formalize `1 scene unit = 1.0 meter` across the entire engine (`characterBuilder.ts` actors are already ~1.78 units = 1.78m tall, doorways ~2.2m, streets ~4–8m wide). All physical DoF equations (`focalLengthMm`, `sensorWidthMm = 36`, `fStop`, `focusDistanceM`) convert mm to meters (`f = focalLengthMm / 1000`) and compute exact per-pixel CoC in pixels.
- **Rationale**: Existing assets already align with metric scale; enforcing it avoids scaling any legacy geometry while making physical thin-lens optics exact.

## D-003: Schema Validation Without Adding External Runtime Dependencies
- **Decision**: Implement a strict, deterministic, zero-dependency Zod-compatible schema validator & migration runner in `src/engine/timelineSchema.ts` returning structured `{ ok, issues: StructuredValidationError[], data }` with deterministic SHA-like FNV-1a/FNV-64 hashing.
- **Rationale**: Keeps zero external runtime network/package bloat, runs identically in browser and Node (`tsx`), and provides strict runtime validation + deterministic cache keys + automatic v1->v2 schema migration.

## D-004: Physical DoF Pass Architecture & Software-WebGL Safety
- **Decision**: Implement `PhysicalDofPass` (`src/scene3d/dofPass.ts`) using dedicated pre-allocated `WebGLRenderTarget`s (color + `THREE.DepthTexture`, plus half-res near/far CoC gather target) rather than Three.js `BokehPass` (which lacks near/far separation, foreground bleed prevention, and golden-angle sampling). All targets are resized in-place and disposed in `StoryStage3D.dispose()`. Pass order when enabled:
  `1) Scene + Toon Shading + Outlines + Surface Hatching -> Color+Depth RT`
  `2) Linear Depth + Exact Thin-Lens CoC -> Near/Far Separation`
  `3) Half-Res Deterministic Golden-Angle Disc Gather (24–48 taps, bokeh highlight weight, foreground bleed protection)`
  `4) Full-Res Edge-Aware Upsample + Bloom + Grade + Deterministic Frame-Seeded Grain -> Screen`
  Screen-space 2D hatching in `vfxOverlayRenderer.ts` is attenuated by CoC / deferred into the pre-DoF pass when `physicalDof` is active so blurred background lines never remain crisp where `CoC > 3px`.
- **Rationale**: Fixes all 5 DoF defects cleanly with zero per-frame allocations and deterministic output across GPU and SwiftShader.

## D-005: Deterministic Software-Test Calibration for Flatness Gates
- **Decision**: Implement `qaSuite.ts` so every one of the 9 depth/flatness gates (`depthBandOccupancy`, `sharpnessRatio`, `parallaxRatio`, `valueSeparation`, `lightingContrast`, `focusHit`, `outlineBlurConsistency`, `depthPrecision`, `flatnessScore`) works on both real WebGL framebuffers (RGBA + depth/CoC buffers) AND deterministic CPU-synthesized reference depth/luma/CoC buffers for fast headless CI & in-app `autoDirect` draft scoring without blocking the main thread.
- **Rationale**: Allows `autoDirect` to evaluate up to 8 mutations per shot in milliseconds deterministically and allows automated Node tests to prove flat reference (<50) vs good reference (>80) separation reproducibly.

## D-006: Token-Minimizing Agent Escalation Contract
- **Decision**: `EngineAgentAPI.autoDirect(script, profile, opts)` executes all staging, lens/camera solving, draft scoring, bounded deterministic mutation retries (`maxTriesPerShot = 8`), and QA checks strictly inside the app with zero LLM calls, returning a compact JSON report (<400 tokens) containing only `needsHuman` exceptions. `getProjectSummary()` stays strictly under 500 tokens.
- **Rationale**: Keeps the AI agent in a Director/Supervisor role costing <=3 tool calls per full video.

## D-007: Deterministic Timestamps & IDs in Compiler/QA Paths
- **Decision**: Replace `Date.now()` in `sceneAssembler.ts` timeline ID generation with a deterministic FNV hash of the input script + seed (`assembled-<hash8>`), and allow deterministic `seed`-derived timestamps in `logicChecker.ts` / `qaSuite.ts` when invoked in deterministic/headless mode.
- **Rationale**: Eliminates nondeterministic diffs in compiled timelines and QA reports while preserving human readability.

## D-008: `rain_noir_iso` Feature Flag & Legacy Baseline Safety
- **Decision**: Add `rainNoirIsoStyle: boolean` to `EngineFeatureFlags` (default `false` on all 11 legacy channels and `shorts_kinetic_v1`/`longform_cinema_v1`; default `true` on the new `rain_noir_iso` channel/style plug-in and selectable in Render Style Mode when the app-level plug-in flag `STYLE_PLUGIN_FLAGS.rain_noir_iso` is enabled). All existing styles are wrapped by a default `StylePlugin` adapter (`src/styles/stylePlugin.ts`) whose environment, camera, audio, captions, and export paths execute unchanged.
- **Rationale**: Guarantees 100% pixel/value parity for existing scenes while making `rain_noir_iso` cleanly flag-gated and selectable.

## D-009: Character Style System & Intended Visual Changes in Existing Styles
- **Decision**: Split style-independent `CharacterSpec` from per-style `CharacterStyle` (`src/scene3d/characterStyleProfiles.ts`, `src/scene3d/characterStyleSystem.ts`) and route 100% of character materials through `styleMaterial(role, styleId, params)` (`src/scene3d/characterStyleMaterials.ts`). Ban direct `new THREE.*Material` in character builder code via `scripts/check-determinism.mjs`. On style switch, emit `styleChanged`, dispose all actor geometries/materials/textures, rebuild actors from `CharacterSpec` under the new `styleId`, and re-apply exact pose, animation time, and position.
- **Intended Visual Changes (Approved Exception for Bug Fix)**: Previously, all 11 styles rendered the exact same cylinder/box character rig (`pelvisY = 0.84`) with identical proportions and shared environment materials. After Stage 1, each style now produces clearly distinct character proportions, silhouettes, face treatments, shading models, outlines, and role-mapped palettes while preserving outfit pieces, palette roles, and poses across styles:
  - `cel_comic` (01): 6.2-head Franco-Belgian Ligne Claire comic rig, 3-tone cel ramp, crisp `#0a0a0c` outline + 28° ink edges.
  - `night_noir` (02): 6.8-head elongated angular trench noir silhouette, heavy `#0a0a0c` outlines, stark `#0b0f17` shadow bands, noir shadow eye mask.
  - `bright_explainer` (03): 5.2-head clean geometric low-poly editorial rig (6-sided facets), `clean_mask` faceplate, flat matte shading.
  - `historical_doc` (04): 6.6-head smooth-PBR archival figure, warm sepia wool palette, no outlines.
  - `blocky_voxel` (05): 4.8-head pure cubic voxel geometry (strict `BoxGeometry` limbs/head/hat/torso), crisp flat shading.
  - `scifi_signal` (06): 6.5-head sleek armored silhouette with beveled shoulder pauldrons, metallic PBR accents, glowing `glow_visor`, no ink hulls.
  - `true_crime` (07): 6.8-head stark documentary monochrome + crimson-accent angular silhouette, heavy ink outlines, noir mask.
  - `finance_brief` (08): 5.6-head crisp modernist geometric silhouette, navy/emerald editorial palette, clean mask.
  - `myth_lore` (09): 6.4-head sculptural draped antique silhouette, dense pen-and-ink cross-hatching (`ink_hatching`), `#0a0a0c` ink contours.
  - `mystery_urban` (10): 5.8-head layered cardstock paper-cutout figure (flattened Z-depth planes, 0.96 matte fiber texture, cut edges).
  - `coral_comic` (11): 6.0-head bold graphic indie-comic silhouette, coral-peach `#F48C6A` / cobalt `#17325E` cel split, cloth ticks & face stubble, `#0a0a0c` ink outlines.
  - `rain_noir_iso` (12): 6.75-head realistic simplified silhouette readable at 40–80px tall, soft ordered-dither shading, NO hard outlines, neon-pink `#ff2d95` side rim + amber `#ffb040` top light + cool teal fill, minimal face detail, cigarette ember glow, wet sheen when `wetness > 0.5`, and seated/standing/walking/running pose sets.

## D-010: Versioned Vault & Learned Fix Memory Keys
- **Decision**: Key Scene Vault manifests with `vaultKey = hash(styleId, styleVersion, characterStyleVersion, environment, conditionsBucket, seed)` and store `styleId`, `styleVersion`, and `characterStyleVersion` on every manifest. Invalidates stale cross-style or outdated-version entries automatically on style switch/version bump. Key Learned Fix Memory entries per `styleId` (while still supporting universal `'any'` rules).
- **Rationale**: Prevents cached scene/actor manifests from leaking old styles or stale character builds across style switches.

## D-011: Character Lineup & Style Distinction Verification
- **Decision**: Compute pairwise character style distinction deterministically across all registered styles using a composite of silhouette edge-map L1 difference, role-palette HSV/RGB histogram distance, and structural similarity (`1 - SSIM`) on deterministic 96×128 orthographic silhouette+shading rasters (plus live WebGL/Canvas lineup rendering in Vault & QC and `EngineAgentAPI.renderCharacterLineup(specId)`).
- **Rationale**: Ensures both interactive human visual sign-off (one side-by-side PNG) and automated headless CI proof that no two styles collapse onto the same character look.

