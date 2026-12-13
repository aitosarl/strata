# LONG-FORM HIGH-END PRODUCTION UPGRADE PLAN (`strata-render`)

**Target Deliverable:** Upgrade `strata-render` to produce 10-20 minute, 16:9 (1920x1080 @ 24/30 fps) high-end deterministic documentary films (starting with *The Empire That Never Fell*, 12 segments, ~13:15, ~150 shots, spec in `docs/empire-full-script-v5.md`).

**Builder Agent Constraints (Standing Rules — Do Not Violate):**
1. **Determinism:** Every frame must be a pure function of `(T, shotId, seed)`. Zero `Math.random()`, `Date.now()`, or `performance.now()` in any render, set, shader, or compositor path. Verify with pixel-identical double-render check (`QA_RULES.md` rule 16).
2. **Do Not Break Pinned Legacy Baselines:** Do not modify `legacyPixelLook`, `rain_noir_iso`, or existing `vendor/gate1-forged-decree/` Valla shots. Build the new long-form pipeline in a clean, additive module (`src/film/` and `scripts/film/`).
3. **Visual Craft Rules:** Real light objects only (no fake glow sprites standing in for lights), albedo/reflection separation (`QA_RULES.md` rule 11), no bare boxes (`QA_RULES.md` rule 10), no faces (silhouettes, visors, hands only), preserve user grade anchors (`#071109`, `#002F35`, `#225B62`, `#383E30`, `#784319`, `#F2A700`, saturated red preserved).
4. **Verification Rule:** Never claim a video exists until `ffprobe` verifies its duration and audio/video stream parity. Always inspect actual rendered PNGs before reporting pass.

---

## ARCHITECTURE OVERVIEW

Create a unified **Segment-Based Long-Form Engine** (`src/film/` + `scripts/film/`) that combines:
- The Valla stage's deterministic pure-function-of-`T` Three.js craft (`gradePass.js`, `pbr_hyperreal_engine.js`, `particles.js`, `depth_post.py`)
- The root app's `GLTFLoader`, physical DoF (`dofPass.ts`), resumable rendering, and QA gates
- New missing systems: **16:9 Segment Chunk Renderer**, **VO-Locked Timeline & FFmpeg Audio Stem Mixer**, **Parameterized Persistent Sets**, **Deterministic 2D CRT/Map/Badge Renderer**, **Multi-Pass Split-Screen Compositor**, and **Automated Final-Cut Motion/Determinism QA**.

```
project/<film>/
  script.md
  vo/segment_00.wav + segment_00_align.json
  sfx_library/  (stems keyed by cue ID, e.g. AMB_ROOM_PREDAWN_01.wav)
  segments/
    seg_00.json ... seg_11.json   (shot list, set params, camera, badges, audio cues)
  assets/glb/                     (Blender hero models: N1, T-15, Ekranoplan, Buran, desk props)
  renders/
    seg_00/frames/  + seg_00_video.mp4 + seg_00_audio.wav + seg_00_final.mp4
  final/
    empire_master_1080p.mp4 + qa_report.json + contact_sheets/
```

---

## PHASE 1: 16:9 CHUNKED RENDERER & FFMPEG COMPOSITOR (Foundation)

**Goal:** Replace single-session Playwright + slow pure-PIL `compose.py` with a crash-proof, 16:9 segment-by-segment renderer capable of 20,000+ frames without OOM.

### Tasks
1. **Create `film.html` + `src/film/stage.ts`:**
   - Exposes `window.__FILM__.init({ width, height, aspect })` and `window.__FILM__.renderAt(T, shotSpec)`.
   - Default resolution: `1920x1080` (16:9), with `--draft` mode `960x540` @ 12fps and `--inspect` mode `640x360` @ 6fps.
   - Integrates `gradePass.js` (ported/imported cleanly), `physicalDof` (`dofPass.ts`), and proper GPU resource disposal (`geometry`, `material`, `texture`, `renderTarget`) on set/shot switches.
2. **Create `scripts/film/render-segment.mjs`:**
   - CLI: `node scripts/film/render-segment.mjs <segJson> --out <dir> --width 1920 --height 1080 --fps 24 [--draft] [--resume] [--recycle-every 300]`
   - **Browser/WebGL Recycling:** Closes and relaunches the Playwright page every `N` frames (default `300`) so browser heap stays flat across long renders.
   - **Strict Resume & Hash Invalidation:** Computes per-shot config hash; skips valid non-zero PNGs (validating PNG header + `IEND`), wipes only shots whose config hash changed.
   - **Parallel Workers (Optional):** Supports `--workers <k>` to split frame ranges across `k` headless contexts on GPU machines.
3. **Create `scripts/film/compose-segment.mjs` (FFmpeg-Native, Zero PIL):**
   - Replaces Python PIL blending with `ffmpeg` `xfade` / `filter_complex` for `hard`, `dissolve` (4f default), `dip` (through black), `wipe`, and `split` transitions.
   - Supports optional `depth_post.py` hook per shot (only for shots tagged `"depthPost": true`, aperture ~6, haze ~0.12) before FFmpeg encode.
   - Outputs `seg_XX_video.mp4` (`libx264`, `yuv420p`, `crf 16` master / `crf 24` draft).

### Acceptance Criteria
- Render a 30-second test segment (`720` frames @ `1920x1080`, `24fps`) with `--recycle-every 200`.
- Kill the process mid-run, re-run with `--resume`, confirm zero duplicate work and byte-valid PNGs.
- Render frame `100` twice across separate sessions: pixel diff = `0`.
- `ffprobe` confirms exact expected duration (`30.00s`).

---

## PHASE 2: VO-LOCKED TIMING & FFMPEG AUDIO STEM MIXER

**Goal:** Eliminate manual timing guesswork and build a real documentary sound mix (VO + room tone + Foley + J/L cuts + true silence + worldized A/B contrast + -14 LUFS mastering).

### Tasks
1. **Create `scripts/film/sync-vo.mjs`:**
   - Input: `vo/seg_XX.wav` + word-level alignment JSON (`[{ word, start, end }]`, compatible with WhisperX / forced alignment) + `segments/seg_XX.json`.
   - Automatically stretches designated `"absorbSlack": true` holds so each VO cue (`V0.01`, `V0.02`...) lands on its assigned shot window, and updates `t0`/`t1` deterministically.
   - Outputs updated `seg_XX_locked.json` + `.srt` / `.vtt` caption files.
2. **Create `scripts/film/mix-audio.mjs`:**
   - Reads `audioCues` from `seg_XX_locked.json`:
     ```json
     {
       "cueId": "AMB_ROOM_PREDAWN_01",
       "bus": "ambience | foley | sfx | music | vo",
       "tStart": 0.0,
       "tEnd": 12.5,
       "gainDb": -14,
       "fadeIn": 0.2,
       "fadeOut": 0.3,
       "jCutPre": 1.5,
       "pan": 0.0,
       "filter": "muffled_door | dry_mic | none"
     }
     ```
   - Builds a deterministic FFmpeg `filter_complex` mixing all stems with:
     - **Voice-priority sidechain ducking** (beds duck -4 to -6 dB under VO).
     - **True-silence kill switches** (e.g., Segment 5 `5.05-5.06`: hard-mutes all non-room-tone buses).
     - **Worldized filters** (e.g., `muffled_door` lowpass @ 600 Hz + reverb vs. `dry_mic` crisp presence for Segment 6 `6.14`).
     - **Hard stereo panning** (`pan: -1.0` left / `+1.0` right for Segment 7 `7.12` split hallway).
     - **Mastering pass:** FFmpeg `loudnorm=I=-14:TP=-1.0:LRA=9`.
   - Muxes `seg_XX_video.mp4` + `seg_XX_audio.wav` -> `seg_XX_final.mp4` and verifies stream duration parity with `ffprobe`.

### Acceptance Criteria
- Mix a 30s segment with VO + 1 room tone + 3 Foley cues + 1 J-cut + 1 muffled filter.
- `ffprobe` confirms audio and video stream lengths match within `<= 0.05s`.
- FFmpeg `loudnorm` measurement confirms integrated loudness within `-14.0 +/- 1.0 LUFS` and true peak `<= -1.0 dBTP`.

---

## PHASE 3: PARAMETERIZED PERSISTENT SET SYSTEM & HERO GLB BRIDGE

**Goal:** Avoid writing 150 one-off Three.js shot files. Build 6 reusable, parameterized sets plus a clean Blender-to-Three.js GLB loader for complex hero hardware.

### Tasks
1. **Create `src/film/sets/setRegistry.ts`:**
   - Standard Set interface:
     ```ts
     export interface FilmSet {
       id: string;
       build(params: SetParams, ctx: StageContext): Promise<SetInstance>;
       update(tl: number, T: number, shotParams: ShotParams): void;
       dispose(): void;
     }
     ```
   - Implement reusable sets driven by shot JSON parameters:
     - **`set_a_desk`:** Era knob (`1969` | `1979` | `1986` | `1991` | `2010` | `2026`), lamp on/off/intensity, blinds lighting (`predawn` | `dawn` | `day` | `golden` | `night_rain`), CRT vs. slim panel, dynamic wall-photo array, three face-down/flipped cards (`I`, `II`, `III`), optional props (Moon rock case, second phone, dosimeter, child drawing), steaming tea glass (`makeFx`), clock hands (`03:00` + tick).
     - **`set_b_pad_moon`:** Baikonur pad / Cape Canaveral mirror / Moon surface / Zvezda additive-layer time-lapse.
     - **`set_c_control_server`:** Listening room / OGAS server hall / Chernobyl control room / T-15 Tokamak hall.
     - **`set_d_chamber_hallway`:** War room / Treaty room / Symmetrical 1-point corridor (dual lighting states: `rain_night` vs. `sun_morning`).
     - **`set_e_world_street`:** Moscow snow street / Bakery queue locked-frame set / Ocean Ekranoplan horizon / 2026 kitchen & harbor window.
     - **`set_f_deep_orbit`:** Zero-haze, zero-volumetric deep space (`Mir-2`, `TMK` Mars hulls, Mars sphere).
2. **Create `src/film/assets/heroGlbLoader.ts`:**
   - Wraps `GLTFLoader` to load hero models from `project/<film>/assets/glb/` (N1 engine ring, T-15 torus, Ekranoplan hull, Energia-Buran stack, rotary phone, Geiger counter).
   - Enforces automatic `y = 0` grounding (`Box3.min.y`), caches parsed scenes per session, strips unwanted baked lights, and applies the project's PBR/grade-compatible material rules (albedo/reflection separation, rim light response).
   - Provides deterministic procedural fallback meshes when a `.glb` is not yet supplied so layout/blocking renders never block on modeling.

### Acceptance Criteria
- `set_a_desk` renders 3 distinct eras (`1969`, `1991`, `2026`) from JSON params alone with zero code duplication.
- Switching sets disposes all geometries/textures cleanly (`renderer.info.memory` stays flat across 10 switches).
- Loading a test `.glb` hero prop places it grounded at `y = 0` and passes albedo-only vs. combined visual check.

---

## PHASE 4: DETERMINISTIC 2D CRT / MAP / BADGE ENGINE & SPLIT-SCREEN COMPOSITOR

**Goal:** Power the ~30 map/terminal/ledger shots, the `FICTION` / `CHEAT` / `OUR WORLD` badge system, and the film's signature split-screen set pieces.

### Tasks
1. **Create `src/film/ui/screenEngine.ts`:**
   - Pure deterministic 2D Canvas renderer `renderScreen(ctx, T, screenSpec)` usable BOTH as:
     - A live `THREE.CanvasTexture` mapped onto the 3D CRT/monitor in `set_a_desk` and `set_c_control_server`
     - A full-frame flat graphic shot (`0.3`, `0.4`, `4.06`, `7.01-7.03`, `8.03`, `11.06`)
   - Built-in deterministic modules:
     - **World / Moon / Mars Map:** Navy fill, red/blue territory masks, animated snapping threads, pulsing pins, orbital arcs, radiation cloud overlay.
     - **Terminal / Ledger:** Phosphor green/amber scanlines, deterministic typewriter text, scrolling supply manifests, `FAILED` / `CANCELLED` / `ARCHIVED 1991` stamp animations, calendar page flips.
     - **Badges Overlay:** Crisp, period-consistent top-corner badge (`FICTION`, `CHEAT I/II/III`, `OUR WORLD`) driven strictly by shot timeline metadata so it never misses a boundary.
2. **Create `src/film/compositor/multiPass.ts` (or FFmpeg filter templates in `compose-segment.mjs`):**
   - **Split-Screen Masking:** Renders Left and Right sub-shots independently and composites them cleanly (for `6.14` Geiger A/B split, `7.12` dual-lighting hallway split with center pillar mask, `9.01` split pad).
   - **Photo-Border Pullback (`1.14`, `4.23`, `7.20`):** Captures the end frame of the world shot as a texture on a physical desk photo card inside `set_a_desk` and pulls the camera back smoothly.
   - **Spike 3 Photo Wall (`11.08`):** Loads 28 pre-rendered key stills from `renders/seg_01..10/keyframes/` and sequences their accelerating blackout cuts (`0.45s -> 0.25s`).

### Acceptance Criteria
- Render `0.3` (flat map with Baikonur pin), `0.4` (4 X stamps), and `0.5` (desk with live CRT texture) deterministically.
- Render a 4-second test split-screen (left cold night rain, right warm morning sun) with clean seam alignment.

---

## PHASE 5: ONE-COMMAND MASTER ORCHESTRATOR & AUTOMATED FINAL-CUT QA

**Goal:** Turn manual multi-step rendering into one reproducible build command with automated quality gates before delivery.

### Tasks
1. **Create `scripts/film/qa-final-cut.mjs`:**
   - Runs automatically after every segment or master encode:
     - **Still-Frame & Motion Gate (`QA_RULES.md` rule 4):** Samples frame-to-frame optical flow / pixel delta via OpenCV/Python or Node; fails if `>40%` still frames, any still stretch `>0.6s` (except explicitly whitelisted deliberate freeze beats like `5.06` or `7.09`), or median motion `<2.5 px/frame`.
     - **Black-Frame & Flash Gate:** Flags unintended black frames (`luma < 2`) or unwhitelisted brightness jumps.
     - **Stream Parity & Duration Gate:** Runs `ffprobe` to verify `output duration == sum(segments)` and `|video_dur - audio_dur| <= 0.05s`.
     - **Contact Sheet Generator:** Outputs 1 PNG contact sheet per segment (every shot's mid-frame labeled with `shotId`, `t`, `badge`, and QA pass/fail status).
2. **Create `scripts/film/build-film.mjs`:**
   - Single command: `node scripts/film/build-film.mjs project/empire [--segments 0,1] [--draft | --master]`
   - Pipeline per segment: `sync-vo` -> `render-segment` -> `depth-post (opt-in)` -> `compose-segment` -> `mix-audio` -> `qa-final-cut`.
   - Final step: stitches all finished `seg_XX_final.mp4` files via FFmpeg concat demuxer into `final/empire_master_1080p.mp4` + `final/qa_report.json` + loop-seam pixel verification (`11.12` last frame vs. `0.1` first frame).

### Acceptance Criteria
- Running `build-film.mjs --segments 0 --draft` produces `seg_00_final.mp4`, a contact sheet PNG, and a passing `qa_report.json` in one command with zero manual intervention.

---

## PHASE 6: VERTICAL SLICE PROOF (SEGMENT 0: COLD OPEN)

**Do NOT build Segments 1-11 until Segment 0 passes end-to-end.**

1. Author `project/empire/segments/seg_00.json` (all 9 shots `0.1-0.9`, 30s, 16:9).
2. Supply `vo/seg_00.wav` + alignment JSON + placeholder/final SFX stems (`AMB_ROOM_PREDAWN_01`, `FOLEY_CLOCK_TICK_HEAVY_01`, `HARD_CRT_POWERON_01`, `FOLEY_PHOTO_SLAP_DESK_01`, `DESIGN_ROCKET_RUMBLE_PRE_01`).
3. Run `node scripts/film/build-film.mjs project/empire --segments 0 --master`.
4. Deliver:
   - `seg_00_final.mp4` (1920x1080, 24/30fps, full mixed audio, `ffprobe`-verified)
   - Contact sheet (`0.1` through `0.9`) with rubric pass/fail per shot
   - `qa_report.json` (determinism = PASS, motion gate = PASS, LUFS = -14 +/- 1)
   - Once Segment 0 is approved, scale production segment by segment (`Seg 1 -> Seg 11`), scheduling `11.08` (Spike 3) and `11.12` (Loop Seam) last.

---

## SUMMARY CHECKLIST FOR BUILDER AGENT

| Phase | Core Deliverable | Blocks |
|---|---|---|
| 1 | `film.html`, `src/film/stage.ts`, `scripts/film/render-segment.mjs`, `compose-segment.mjs` | 16:9 long-form rendering without OOM |
| 2 | `scripts/film/sync-vo.mjs`, `scripts/film/mix-audio.mjs` | VO-locked timing, J/L cuts, Foley, -14 LUFS mix |
| 3 | `src/film/sets/setRegistry.ts` (6 sets), `src/film/assets/heroGlbLoader.ts` | Scaling to 150 shots + hero machinery |
| 4 | `src/film/ui/screenEngine.ts`, multi-pass split-screen compositor | 30+ map/CRT shots, badges, `6.14`/`7.12`/`11.08` |
| 5 | `scripts/film/qa-final-cut.mjs`, `scripts/film/build-film.mjs` | One-command build + automated QA gates |
| 6 | Segment 0 Cold Open vertical slice (`seg_00_final.mp4`) | Greenlight for full 13:15 film production |
