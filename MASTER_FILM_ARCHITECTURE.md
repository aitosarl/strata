# Master Film Architecture & Implementation Plan

## 1. Core Modular Architecture
1. **Channel & Style Engine (`src/styles/`)**:
   - Maps channel presets (`cel_comic`, `coral_comic`, `flat_lowpoly`, `stylized_3d`, `high-contrast-noir`, `ink_hatching`, `paper_cutout`, plus full multi-channel registry slots) to explicit Three.js materials (`THREE.MeshToonMaterial` with stepped `NearestFilter` `DataTexture` gradient maps, flat-shaded vs. smooth `THREE.MeshStandardMaterial`, cross-hatched ink engraving, and matte paper-cutout cardstock), `EdgesGeometry(28°)` dark ink outlines (`#0a0a0c`), Fresnel rim lighting, and post-process passes rather than light-color swaps alone.
2. **Beat Timeline & Camera Rig (`src/scene3d/easing.ts`, `src/data/scriptLibrary.ts`)**:
   - Drives every shot from a structured `timeline` array of beats (`startSec`, `endSec`, `environment`, `actors`, `props`, `cameraStart`, `cameraEnd`, `fov`, `fovEnd`, `easing`, `shake`, `caption`, `creativeIntent`).
   - Supports smooth 3D position/target/FOV interpolation, whip-pan / match-cut transition generation, procedural 3D camera path visualization, and hot-swapping JSON scripts.
3. **Asset & Rig Loader (`src/assets/assetLoader.ts`, `src/scene3d/characterBuilder.ts`, `src/scene3d/propBuilder.ts`)**:
   - Loads real `.glb` / pre-built 3D assets first via `GLTFLoader` (reserving composite articulated primitives for stylized rigs and deterministic fallbacks).
   - Enforces automatic `y = 0` ground snapping via bounding-box alignment (`Box3.min.y`), grounded contact shadows, and hot-swappable head treatments (`stylized_eyes`, `noir_shadow`, `clean_mask`, `glow_visor`).
4. **Isolated Inspector & Agent API (`src/components/SceneInspectorPanels.tsx`, `src/api/engineAgentApi.ts`)**:
   - Keeps `lighting`, `weather`, and `vfx` strictly isolated in separate state slices per beat (with independent live preview overrides) so changing one tab never mutates the others or alters `styleMode`.
   - Exposes `window.EngineAgentAPI`: `getSceneState`, `loadScriptBeats`, `setStyleMode`, `setCameraBeat`, `seekTo`, `setLighting`, `setWeather`, `setVFX`, `spawnActor`, `spawnProp`, `setCaption`, `saveSceneAsset`, `listSceneAssets`, `loadSceneAsset`, `recordLearnedRule`, `queryLearnedRules`, and `runLogicChecker`.
5. **Caption Chunker & Antigravity Handoff (`src/scene3d/easing.ts`, `src/components/VaultAndQcView.tsx`)**:
   - Splits narration into concise 2–4 word bottom-safe chunks synced to beat timing, then exports a validated Antigravity handoff manifest for frame-by-frame audit, SFX/music mix, and final render export.

---

## 2. Logic Checker (Pre-Render Validation Rules)
Run `src/engine/logicChecker.ts` (`window.EngineAgentAPI.runLogicChecker()`) before every render or Antigravity handoff to block broken timelines:

1. **Check 1 — Timeline & Beat Bounds**: Reject any beat where `endSec <= startSec`, overlaps the next beat without an explicit transition, or has a caption chunk exceeding 4 words or 2 short lines.
2. **Check 2 — Style & Tab Isolation**: Verify `styleMode` switches actual material/outline/shader config (`STYLE_REGISTRY`) rather than light hex/intensity alone, and confirm `setLighting`, `setWeather`, and `setVFX` only mutate their own isolated state slice.
3. **Check 3 — Grounding & Sightline Check**: Verify every actor, vehicle, and prop sits strictly on grounded `y = 0` support (zero floating props or ungrounded feet), verify clear camera sightlines with zero foreground occlusion, and clear stale cached state on timing edits.
4. **Check 4 — Agent API Contract Check**: Confirm every `window.EngineAgentAPI` method is registered, reads/writes live scene state, and returns deterministic status/state without silent no-ops.
5. **Check 5 — Reuse-First Vault & Learned Memory Lookup**: Query `scene_vault` for existing matching scenes/props before creating new geometry, and attach matching `learned_memory` rules to the beat plan automatically.

---

## 3. Creative-Intent Lines (Per-Beat Director Prompts)
Attach a concise `creativeIntent` line to every beat so both the engine and Antigravity preserve dramatic purpose across camera moves:

- **Establish & Hook**: *"Show the setting's scale and power contrast in one clean push-in so the viewer feels the stakes immediately."*
- **Escalation & Tension**: *"Tighten framing and speed up cuts as pressure builds, keeping the focal subject unoccluded and legible."*
- **Turn / Reveal**: *"Shift camera angle or lighting contrast to mark the turning point without losing character grounding."*
- **Payoff / Close**: *"Land the final beat cleanly with decisive framing and punchy 2–4 word captions that lock the takeaway."*
- **Reuse & Evolution**: *"Reuse proven sets and hard-won visual fixes from previous videos so every new episode compounds craft and consistency instead of resetting to zero."*

---

## 4. Antigravity Handoff Checklist
- [ ] All 5 Logic Checker validations pass with zero blocking errors.
- [ ] Every beat carries a `creativeIntent` director prompt and 2–4 word bottom-safe caption chunks.
- [ ] Any new verified scene layout is saved to `/vault/scenes/<scene_id>/manifest.json` via `saveSceneAsset`.
- [ ] Any visual or camera fix verified during QC is logged to `/vault/learned_memory.json` via `recordLearnedRule`.

---

## 5. Scene Asset Vault (Reuse Across Videos)
- Store verified scenes and sub-assemblies under `/vault/scenes/<scene_id>/` with `manifest.json` (tags, `channelId`, `styleMode`, actor/prop anchors, grounded `y = 0` bounds, and default `lighting`/`weather`/`vfx` blocks) plus optional `.glb` / serialized scene data.
- Expose `saveSceneAsset(sceneId, meta)`, `listSceneAssets(filters)`, and `loadSceneAsset(sceneId, overrides)` so new scripts instantiate saved scenes and swap lighting, weather, VFX, or camera beats without rebuilding the environment.

---

## 6. Learning Mechanism (Persistent Fix & Rule Memory)
- Store verified rules and defect fixes in `/vault/learned_memory.json` (`ruleId`, `scope`: `"camera" | "grounding" | "style" | "caption" | "scene"`, `condition`, `fixAction`, `sourceBeatOrVideo`, `verified: true`).
- Expose `recordLearnedRule(rule)` when a fix passes visual QC or Antigravity review, and `queryLearnedRules({ styleMode, sceneType, scope })` before scene/camera generation so proven fixes apply automatically.
- Add Check 5 to the Logic Checker: query `scene_vault` for existing matching scenes/props before creating new ones, and attach matching `learned_memory` rules to the beat plan.
- Creative-Intent Line (Reuse & Evolution): *"Reuse proven sets and hard-won visual fixes from previous videos so every new episode compounds craft and consistency instead of resetting to zero."*
