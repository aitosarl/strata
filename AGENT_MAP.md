# AGENT_MAP.md — Token-Economy Architecture Map

> **RULE:** Read ONLY the 1–2 files mapped to the task. Do not scan unrelated styles or server files.

## Task → Exact File(s) to Edit

| Task | Exact File(s) to Edit |
| :--- | :--- |
| **Relit Look-Dev defaults & presets** (Painted 2.5D grade, grain, depth haze, contact shadow, dust motes, lighting) | `src/styles/relit-chiaroscuro/lookDevConfig.ts` |
| **Relit Layer GLSL Shader** (Painted 2.5D bypass when no normal map, Cobalt/Terracotta grade, 12fps paper grain, haze) | `src/styles/relit-chiaroscuro/relitLayerMaterial.ts` |
| **Relit Light Shafts Shader** (fixed-angle additive plane, quadratic falloff, dust shimmer) | `src/styles/relit-chiaroscuro/lightShaftsPlane.ts` |
| **Relit 2.5D Stage, Contact Shadow, Haze & Dust Motes** (`z=-8/-2/0`, overscan, 12fps push-in) | `src/styles/relit-chiaroscuro/index.ts` |
| **Sahara Nocturne Moods & Config** (4 Nànnuflày duotone moods, Glow Pool, 12fps drift) | `src/styles/sahara-nocturne/moodPresets.ts` |
| **Sahara Nocturne 2.5D Shader & Stage** (`z=-12/-4/0`, glow pool tint, starfield shimmer, 35mm grain) | `src/styles/sahara-nocturne/saharaLayerMaterial.ts`, `src/styles/sahara-nocturne/index.ts` |
| **Look Lab UI Drawer** (Relit Look Lab & Sahara Nocturne Duotone Lab) | `src/components/RelitLookLabPanel.tsx`, `src/components/SaharaNocturnePanel.tsx` |
| **2D Post-Passes (Preview + Export 1:1)** (grain, vignette, aperture glow, hatch, halftone) | `src/scene3d/vfxOverlayRenderer.ts` |
| **Caption Schema & Presets** (typography, colors, box, animation, `localStorage`) | `src/captions/captionStyle.ts` |
| **Caption Canvas 2D Renderer** (deterministic preview + MP4 parity) | `src/captions/renderCaptions2d.ts` |
| **Captions UI & Cue Editor** (style controls + inline cue timing editor) | `src/components/CaptionControlPanel.tsx` |
| **Stage Viewport, Sequence Sidebar & Dock** (live 3D canvas, VFX/caption canvas, multi-scene sidebar, dock drawers) | `src/components/Stage3DViewport.tsx`, `src/components/FlowSceneSequenceSidebar.tsx` |
| **MP4 Offline Video Export** (WebCodecs + `mp4-muxer` + offline audio) | `src/scene3d/videoExport3d.ts` |
| **Generic 3D Stage Orchestrator** (camera, beats, style switching — pass-through only) | `src/scene3d/StoryStage3D.ts` |
| **Flow Pack Importer, White-BG Remover & Batch Grouper** (32×32 palette clustering, edge-safe white BG strip, Z-order, PNG upload) | `src/components/FlowPackImporterModal.tsx`, `src/api/removeWhiteBg.ts`, `src/api/groupFlowScenes.ts`, `src/api/classifyFlowLayer.ts`, `src/api/flowPackClient.ts` |
| **Offline Flow Pack Disk Store** (`.cache/flow-packs/<packId>/` Express routes) | `server.ts` |
| **Film Studio UI** (standalone film pipeline workspace) | `src/components/FilmStudioView.tsx` |
| **Moroccan Stop-Motion & MIDA Outro** (12fps culinary stage & 4s outro) | `src/styles/moroccan-kitchen-stopmo/midaOutro.ts`, `src/components/MoroccanKitchenTabView.tsx` |
| **Style Registry & Channel Presets** (registering/enabling style packs) | `src/styles/stylePackRegistry.ts`, `src/scene3d/channelPresets.ts` |
| **Shared Stage/Viewport Types** (`ViewportOptions`, beats, timelines) | `src/types/story3d.ts` |
| **App State & Wiring** (persistent caption/look/pack state) | `src/App.tsx` |

## Isolation Boundaries

- **`relit-chiaroscuro` Look-Dev** is isolated to `lookDevConfig.ts` + `relitLayerMaterial.ts` + `index.ts`.
- **`StoryStage3D.ts` & `videoExport3d.ts`** are generic pass-throughs: they forward `relitLook` (`RelitLookDevConfig`) without hardcoding look values.
- **No external AI keys**: offline Google Flow assets live on local disk via `server.ts`; UI presets live in `localStorage`.
