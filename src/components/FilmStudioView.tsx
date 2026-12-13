import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  ChevronDown,
  ChevronUp,
  Copy,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Terminal,
} from 'lucide-react';
import { FilmStage } from '../film/stage';
import { SEGMENT_0_COLD_OPEN } from '../film/segment0Data';
import {
  FILM_PALETTE_ANCHORS,
  type FilmDebugMode,
  type FilmEra,
  type FilmFrameReport,
  type FilmSetId,
  type FilmShotSpec,
} from '../film/types';

type DockTab = 'timeline' | 'sets' | 'screen' | 'cli';

function findShotAt(shots: FilmShotSpec[], t: number): FilmShotSpec {
  for (const s of shots) {
    if (t >= s.t0 - 1e-4 && t < s.t1 - 1e-4) return s;
  }
  return shots[shots.length - 1];
}

export const FilmStudioView: React.FC = () => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<FilmStage | null>(null);

  const [currentTime, setCurrentTime] = useState<number>(0.6);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [debugMode, setDebugMode] = useState<FilmDebugMode>('final');
  const [eraOverride, setEraOverride] = useState<FilmEra | null>(null);
  const [setOverride, setSetOverride] = useState<FilmSetId | null>(null);
  const [dockOpen, setDockOpen] = useState<boolean>(true);
  const [dockTab, setDockTab] = useState<DockTab>('timeline');
  const [frameReport, setFrameReport] = useState<FilmFrameReport | null>(null);
  const [contextLost, setContextLost] = useState<boolean>(false);
  const [copiedCmd, setCopiedCmd] = useState<string | null>(null);

  const seg = SEGMENT_0_COLD_OPEN;
  const activeShotBase = useMemo(() => findShotAt(seg.shots, currentTime), [seg.shots, currentTime]);

  const effectiveShot: FilmShotSpec = useMemo(() => {
    if (!eraOverride && !setOverride) return activeShotBase;
    return {
      ...activeShotBase,
      renderMode: setOverride ? 'scene3d' : activeShotBase.renderMode,
      setId: setOverride ?? activeShotBase.setId,
      setParams: {
        ...(activeShotBase.setParams ?? {}),
        ...(eraOverride
          ? {
              era: eraOverride,
              wallPhotoCount: eraOverride === '2026' ? 9 : eraOverride === '1991' ? 6 : 4,
              monitorType: eraOverride === '2026' ? 'slim' : 'crt',
            }
          : {}),
      },
    };
  }, [activeShotBase, eraOverride, setOverride]);

  // Mount single WebGL2 FilmStage cleanly and dispose on unmount
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const stage = new FilmStage(container, {
      width: 1280,
      height: 720,
      aspect: 16 / 9,
      seed: seg.seed,
      debugMode: 'final',
      pixelRatio: Math.min(window.devicePixelRatio || 1, 1.5),
      onContextLostChange: (lost) => setContextLost(lost),
    });
    stageRef.current = stage;

    return () => {
      stage.dispose();
      stageRef.current = null;
    };
  }, [seg.seed]);

  // Render deterministic frame whenever (currentTime, effectiveShot, debugMode) changes
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    let cancelled = false;
    stage.setDebugMode(debugMode);
    void stage.renderAt(currentTime, effectiveShot).then((rep) => {
      if (!cancelled) setFrameReport(rep);
    });
    return () => {
      cancelled = true;
    };
  }, [currentTime, effectiveShot, debugMode]);

  // Smooth deterministic playback loop paced safely for GPU & software WebGL
  useEffect(() => {
    if (!isPlaying) return;
    let cancelled = false;
    let rafId = 0;
    const stepSec = 1 / seg.fps;

    const tick = () => {
      if (cancelled) return;
      setCurrentTime((prev) => {
        const next = prev + stepSec;
        return next >= seg.durationSec ? 0 : next;
      });
      const stage = stageRef.current;
      if (stage && stage.isSoftwareGl) {
        stage.afterDraw(tick);
      } else {
        rafId = requestAnimationFrame(tick);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
    };
  }, [isPlaying, seg.fps, seg.durationSec]);

  const handleStep = useCallback(
    (deltaFrames: number) => {
      setIsPlaying(false);
      setCurrentTime((prev) => {
        const next = prev + deltaFrames / seg.fps;
        if (next < 0) return Math.max(0, seg.durationSec - 1 / seg.fps);
        if (next >= seg.durationSec) return 0;
        return next;
      });
    },
    [seg.fps, seg.durationSec]
  );

  const handleSaveSnapshot = useCallback(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const url = stage.renderer.domElement.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `${seg.segmentId}_shot_${effectiveShot.shotId}_${currentTime.toFixed(2)}s.png`;
    a.click();
  }, [seg.segmentId, effectiveShot.shotId, currentTime]);

  const handleCopyCli = useCallback((cmd: string) => {
    void navigator.clipboard?.writeText(cmd);
    setCopiedCmd(cmd);
    window.setTimeout(() => setCopiedCmd(null), 1800);
  }, []);

  const currentFrame = Math.floor(currentTime * seg.fps);
  const totalFrames = Math.round(seg.durationSec * seg.fps);

  const cliCommands = [
    {
      label: 'Build Master 1080p (Segment 0)',
      cmd: 'npm run film:build -- project/empire --segments 0 --master',
    },
    {
      label: 'Fast 360p Draft Preview (12fps)',
      cmd: 'npm run film:build -- project/empire --segments 0 --draft',
    },
    {
      label: 'Resume Interrupted Render (Page Recycle 300f)',
      cmd: 'npx tsx scripts/film/render-segment.mjs project/empire/segments/seg_00.json --out project/empire/renders/seg_00_master --resume --recycle-every 300',
    },
  ];

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[#071109] text-[#EDE6D3] select-none">
      {/* Compact archival telemetry bar (flat, zero pills, single-row) */}
      <div className="h-10 shrink-0 border-b border-[#1A2D2F] bg-[#0B1715] px-5 flex items-center justify-between gap-4 text-xs">
        <div className="flex items-center gap-4 min-w-0">
          <span className="font-mono font-semibold tracking-wider text-[#F2A700] uppercase whitespace-nowrap">
            {seg.filmTitle}
          </span>
          <span className="text-[#4E6969]">/</span>
          <span className="font-mono text-[#C8D6D3] truncate">
            {seg.segmentTitle} · Shot {effectiveShot.shotId} — {effectiveShot.title}
          </span>
        </div>

        <div className="flex items-center gap-5 font-mono text-[11px] text-[#8FA8A8] shrink-0">
          <span>
            ENV <strong className="text-[#EDE6D3]">{frameReport?.environmentIntensity.toFixed(2) ?? '0.10'}</strong>
          </span>
          <span>
            GEO <strong className="text-[#EDE6D3]">{frameReport?.memory.geometries ?? 0}</strong>
          </span>
          <span>
            TEX <strong className="text-[#EDE6D3]">{frameReport?.memory.textures ?? 0}</strong>
          </span>
          <span>
            DRAW <strong className="text-[#EDE6D3]">{frameReport?.memory.drawCalls ?? 0}</strong>
          </span>
          <button
            type="button"
            onClick={handleSaveSnapshot}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 border border-[#225B62] bg-[#0F2426] hover:bg-[#163438] text-[#EDE6D3] text-[11px] cursor-pointer"
          >
            <Camera className="w-3.5 h-3.5" />
            <span>PNG</span>
          </button>
        </div>
      </div>

      {/* Main Unobstructed 16:9 WebGL2 Viewport */}
      <div className="flex-1 min-h-0 flex items-center justify-center bg-[#040907] p-4 relative overflow-hidden">
        <div className="relative w-full max-w-[1280px] aspect-video border border-[#1E3A3D] bg-[#071109] overflow-hidden">
          <div ref={mountRef} className="w-full h-full" />
          {contextLost && (
            <div className="absolute inset-0 flex items-center justify-center bg-[#071109] text-xs font-mono text-[#F2A700]">
              WebGL context paused — waiting for GPU restore.
            </div>
          )}
        </div>
      </div>

      {/* Transport & Collapsible Studio Dock */}
      <div className="shrink-0 border-t border-[#1A2D2F] bg-[#0B1715]">
        {/* Transport Strip */}
        <div className="h-11 px-5 flex items-center gap-4 border-b border-[#152424]">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => handleStep(-1)}
              aria-label="Previous frame"
              className="p-1.5 text-[#9BB4B4] hover:text-[#EDE6D3] border border-[#1E3537] bg-[#0E1E1D] cursor-pointer"
            >
              <SkipBack className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setIsPlaying((p) => !p)}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="px-3 py-1.5 text-xs font-mono font-semibold text-[#071109] bg-[#F2A700] hover:bg-[#FFB81C] inline-flex items-center gap-1.5 cursor-pointer"
            >
              {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              <span>{isPlaying ? 'PAUSE' : 'PLAY'}</span>
            </button>
            <button
              type="button"
              onClick={() => handleStep(1)}
              aria-label="Next frame"
              className="p-1.5 text-[#9BB4B4] hover:text-[#EDE6D3] border border-[#1E3537] bg-[#0E1E1D] cursor-pointer"
            >
              <SkipForward className="w-3.5 h-3.5" />
            </button>
          </div>

          <span className="font-mono text-xs text-[#EDE6D3] w-36 shrink-0">
            {currentTime.toFixed(2)}s / {seg.durationSec.toFixed(2)}s{' '}
            <span className="text-[#789292]">(f{currentFrame}/{totalFrames})</span>
          </span>

          <input
            type="range"
            min={0}
            max={seg.durationSec - 0.01}
            step={1 / seg.fps}
            value={currentTime}
            onChange={(e) => {
              setIsPlaying(false);
              setCurrentTime(Number(e.target.value));
            }}
            aria-label="Film timeline scrubber"
            className="flex-1 accent-[#F2A700] cursor-pointer"
          />

          {/* Debug Pass Inspection Switcher (Guardrail 3 & Albedo-Only verification) */}
          <div className="flex items-center border border-[#1E3537] bg-[#091312]">
            {(['final', 'albedoOnly', 'depth', 'coc'] as FilmDebugMode[]).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setDebugMode(m)}
                className={`px-2.5 py-1 text-[11px] font-mono uppercase cursor-pointer ${
                  debugMode === m
                    ? 'bg-[#225B62] text-[#EDE6D3] font-semibold'
                    : 'text-[#849F9F] hover:text-[#EDE6D3]'
                }`}
              >
                {m === 'albedoOnly' ? 'Albedo' : m}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setDockOpen((o) => !o)}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-mono text-[#9BB4B4] hover:text-[#EDE6D3] border border-[#1E3537] cursor-pointer"
          >
            {dockOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
            <span>DOCK</span>
          </button>
        </div>

        {/* Collapsible 4-Tab Dock */}
        {dockOpen && (
          <div className="px-5 py-3">
            <div className="flex items-center gap-6 border-b border-[#162727] mb-3 text-xs font-mono">
              {(
                [
                  ['timeline', 'Timeline (0.1–0.9)'],
                  ['sets', '6 Persistent Sets & Eras'],
                  ['screen', 'Screen & Grade Anchors'],
                  ['cli', 'Headless CLI & VO Swap'],
                ] as Array<[DockTab, string]>
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setDockTab(id)}
                  className={`pb-2 border-b-2 cursor-pointer ${
                    dockTab === id
                      ? 'border-[#F2A700] text-[#EDE6D3]'
                      : 'border-transparent text-[#7E9898] hover:text-[#C8D6D3]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {dockTab === 'timeline' && (
              <div className="grid grid-cols-3 lg:grid-cols-9 gap-2">
                {seg.shots.map((sh) => {
                  const active = activeShotBase.shotId === sh.shotId && !setOverride;
                  return (
                    <button
                      key={sh.shotId}
                      type="button"
                      onClick={() => {
                        setIsPlaying(false);
                        setSetOverride(null);
                        setEraOverride(null);
                        setCurrentTime(sh.t0 + Math.min(0.45, (sh.t1 - sh.t0) * 0.35));
                      }}
                      className={`text-left p-2 border transition-colors cursor-pointer ${
                        active
                          ? 'border-[#F2A700] bg-[#162825]'
                          : 'border-[#1B3032] bg-[#0B1413] hover:border-[#2C565B]'
                      }`}
                    >
                      <div className="flex items-center justify-between font-mono text-[11px]">
                        <span className="text-[#F2A700] font-bold">{sh.shotId}</span>
                        <span className="text-[#789292]">{(sh.t1 - sh.t0).toFixed(1)}s</span>
                      </div>
                      <div className="text-[11px] text-[#D7D2C3] truncate mt-0.5">{sh.title}</div>
                      <div className="font-mono text-[10px] text-[#6E8A8A] mt-1 uppercase truncate">
                        {sh.renderMode} · {sh.badge?.kind ?? 'CLEAN'}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {dockTab === 'sets' && (
              <div className="flex flex-wrap items-center justify-between gap-4 text-xs font-mono">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[#7E9898] mr-1">INSPECT SET:</span>
                  <button
                    type="button"
                    onClick={() => setSetOverride(null)}
                    className={`px-2.5 py-1 border cursor-pointer ${
                      setOverride === null
                        ? 'border-[#F2A700] bg-[#192D2A] text-[#EDE6D3]'
                        : 'border-[#1E3537] text-[#8FA8A8]'
                    }`}
                  >
                    Follow Timeline
                  </button>
                  {(
                    [
                      'set_a_desk',
                      'set_b_pad_moon',
                      'set_c_control_server',
                      'set_d_chamber_hallway',
                      'set_e_world_street',
                      'set_f_deep_orbit',
                    ] as FilmSetId[]
                  ).map((id) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setSetOverride(id)}
                      className={`px-2.5 py-1 border cursor-pointer ${
                        setOverride === id
                          ? 'border-[#F2A700] bg-[#192D2A] text-[#EDE6D3]'
                          : 'border-[#1E3537] text-[#8FA8A8] hover:text-[#EDE6D3]'
                      }`}
                    >
                      {id.replace('set_', '').toUpperCase()}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-[#7E9898]">SET A ERA:</span>
                  {(['1969', '1991', '2026'] as FilmEra[]).map((era) => (
                    <button
                      key={era}
                      type="button"
                      onClick={() => setEraOverride((prev) => (prev === era ? null : era))}
                      className={`px-2.5 py-1 border cursor-pointer ${
                        eraOverride === era
                          ? 'border-[#F2A700] bg-[#784319] text-[#EDE6D3]'
                          : 'border-[#1E3537] text-[#8FA8A8] hover:text-[#EDE6D3]'
                      }`}
                    >
                      {era}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {dockTab === 'screen' && (
              <div className="flex flex-wrap items-center justify-between gap-4 text-xs font-mono">
                <div className="flex items-center gap-3">
                  <span className="text-[#7E9898]">GRADE ANCHORS:</span>
                  {Object.entries(FILM_PALETTE_ANCHORS).map(([name, hex]) => (
                    <div key={name} className="flex items-center gap-1.5">
                      <span
                        className="w-4 h-4 border border-[#324D4E] inline-block"
                        style={{ backgroundColor: hex }}
                      />
                      <span className="text-[11px] text-[#C8D6D3]">{hex}</span>
                    </div>
                  ))}
                </div>
                <div className="text-[11px] text-[#8FA8A8]">
                  POST ORDER: 3D -&gt; PhysicalDoF -&gt; FilmGrade -&gt; 2D Badges (LAST)
                </div>
              </div>
            )}

            {dockTab === 'cli' && (
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-2.5 text-xs font-mono">
                {cliCommands.map((item) => (
                  <div
                    key={item.label}
                    className="p-2.5 border border-[#1B3032] bg-[#081210] flex flex-col justify-between gap-2"
                  >
                    <div className="flex items-center justify-between text-[11px] text-[#F2A700]">
                      <span className="inline-flex items-center gap-1.5">
                        <Terminal className="w-3.5 h-3.5" />
                        {item.label}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCopyCli(item.cmd)}
                        className="text-[#9BB4B4] hover:text-[#EDE6D3] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Copy className="w-3 h-3" />
                        <span>{copiedCmd === item.cmd ? 'COPIED' : 'COPY'}</span>
                      </button>
                    </div>
                    <code className="text-[10px] text-[#C8D6D3] break-all">{item.cmd}</code>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
