import React, { useEffect, useMemo, useRef, useState } from 'react';
import { RotateCcw, Sparkles } from 'lucide-react';
import {
  PRESET_TO_BEZIER_POINTS,
  RELIT_LOOK_PRESETS,
  RELIT_PUSH_IN_EASING_OPTIONS,
  RELIT_PUSH_IN_EASING_PRESETS,
  evaluateRelitPushInEase,
  type RelitBezierPoints,
  type RelitLookConfig,
  type RelitMotionCadence,
  type RelitPushInEasing,
} from '../styles/relit-chiaroscuro/lookDevConfig';

interface PushInEasingPreviewProps {
  easing: RelitPushInEasing;
  bezier: RelitBezierPoints;
  cadence: RelitMotionCadence;
  speed: number;
  onChangeBezier: (next: RelitBezierPoints) => void;
}

const PushInEasingPreview: React.FC<PushInEasingPreviewProps> = ({
  easing,
  bezier,
  cadence,
  speed,
  onChangeBezier,
}) => {
  const [animT, setAnimT] = useState(0);
  const [hoverT, setHoverT] = useState<number | null>(null);
  const [draggingHandle, setDraggingHandle] = useState<'p1' | 'p2' | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    if (speed <= 0.001) {
      setAnimT(0);
      return;
    }
    let rafId = 0;
    const cycleSec = Math.max(1.4, Math.min(4.2, 0.32 / Math.max(0.05, speed)));
    const startMs = performance.now();
    const tick = (now: number) => {
      const elapsedSec = ((now - startMs) / 1000) % (cycleSec + 0.45);
      const raw = Math.min(1, elapsedSec / cycleSec);
      const t = cadence === '12fps' ? Math.floor(raw * 12) / 12 : raw;
      setAnimT(t);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [cadence, speed]);

  // Extra top/bottom breathing room so overshoot/anticipation Bézier handles stay inside view
  const width = 220;
  const height = 84;
  const padX = 12;
  const padY = 16;
  const plotW = width - padX * 2;
  const plotH = height - padY * 2;

  const toSvgX = (nx: number) => padX + nx * plotW;
  const toSvgY = (ny: number) => padY + (1 - ny) * plotH;

  const [x1, y1, x2, y2] = bezier;

  const { smoothPath, areaPath, steppedPath } = useMemo(() => {
    const samples = 52;
    const pts: Array<[number, number]> = [];
    for (let i = 0; i <= samples; i++) {
      const t = i / samples;
      const yVal = evaluateRelitPushInEase(easing, t, bezier);
      pts.push([padX + t * plotW, padY + (1 - yVal) * plotH]);
    }
    const lineD = pts
      .map(([x, y], idx) => `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`)
      .join(' ');
    const areaD = `${lineD} L${(padX + plotW).toFixed(1)},${(padY + plotH).toFixed(
      1
    )} L${padX.toFixed(1)},${(padY + plotH).toFixed(1)} Z`;

    // 12fps stepped hold-frame staircase overlay
    const steps = 12;
    const stepCmds: string[] = [];
    for (let i = 0; i < steps; i++) {
      const t0 = i / steps;
      const t1 = (i + 1) / steps;
      const yVal = evaluateRelitPushInEase(easing, t0, bezier);
      const x0 = padX + t0 * plotW;
      const x1s = padX + t1 * plotW;
      const y = padY + (1 - yVal) * plotH;
      stepCmds.push(
        `${i === 0 ? 'M' : 'L'}${x0.toFixed(1)},${y.toFixed(1)} L${x1s.toFixed(1)},${y.toFixed(1)}`
      );
    }
    stepCmds.push(`L${(padX + plotW).toFixed(1)},${padY.toFixed(1)}`);

    return { smoothPath: lineD, areaPath: areaD, steppedPath: stepCmds.join(' ') };
  }, [easing, bezier, plotH, plotW]);

  const activeT = hoverT !== null && !draggingHandle ? hoverT : animT;
  const easedVal = evaluateRelitPushInEase(easing, activeT, bezier);
  const dotX = toSvgX(activeT);
  const dotY = toSvgY(easedVal);

  const clientToNormalized = (clientX: number, clientY: number): [number, number] => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return [0.5, 0.5];
    const svgX = ((clientX - rect.left) / rect.width) * width;
    const svgY = ((clientY - rect.top) / rect.height) * height;
    const nx = Math.max(0, Math.min(1, (svgX - padX) / plotW));
    const ny = Math.max(-0.35, Math.min(1.35, 1 - (svgY - padY) / plotH));
    return [Number(nx.toFixed(2)), Number(ny.toFixed(2))];
  };

  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (draggingHandle) {
      const [nx, ny] = clientToNormalized(e.clientX, e.clientY);
      if (draggingHandle === 'p1') {
        onChangeBezier([nx, ny, x2, y2]);
      } else {
        onChangeBezier([x1, y1, nx, ny]);
      }
      return;
    }
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const norm = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    setHoverT(cadence === '12fps' ? Math.round(norm * 12) / 12 : norm);
  };

  const handleSvgPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (draggingHandle) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore if not captured
      }
      setDraggingHandle(null);
    }
  };

  const startHandleDrag =
    (which: 'p1' | 'p2') => (e: React.PointerEvent<SVGCircleElement>) => {
      e.stopPropagation();
      setDraggingHandle(which);
      setHoverT(null);
      try {
        svgRef.current?.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture error
      }
      // Immediately activate customBezier with current handle positions
      onChangeBezier([x1, y1, x2, y2]);
    };

  const p0x = toSvgX(0);
  const p0y = toSvgY(0);
  const p3x = toSvgX(1);
  const p3y = toSvgY(1);
  const h1x = toSvgX(x1);
  const h1y = toSvgY(y1);
  const h2x = toSvgX(x2);
  const h2y = toSvgY(y2);

  return (
    <div className="rounded bg-[#0B0F17] border border-[#242D3D] p-1.5 space-y-1">
      <div className="flex items-center justify-between text-[10px] text-[#8C96A8]">
        <span>{easing === 'customBezier' ? 'Custom Bézier' : 'Push-In Curve'}</span>
        <span className="font-mono text-[#E89B3C]">
          {speed <= 0.001
            ? 'Paused'
            : `Z ${(easedVal * 100).toFixed(0)}% · ${cadence}`}
        </span>
      </div>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${width} ${height}`}
        onPointerMove={handleSvgPointerMove}
        onPointerUp={handleSvgPointerUp}
        onPointerCancel={handleSvgPointerUp}
        onPointerLeave={() => {
          if (!draggingHandle) setHoverT(null);
        }}
        className={`w-full h-[74px] block select-none touch-none ${
          draggingHandle ? 'cursor-grabbing' : 'cursor-crosshair'
        }`}
        role="img"
        aria-label={`Interactive 2.5D push-in ${easing} Bézier curve editor`}
      >
        <defs>
          <linearGradient id="relitPushInFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#E89B3C" stopOpacity="0.26" />
            <stop offset="100%" stopColor="#E89B3C" stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {/* Unit frame [0..1] border */}
        <rect
          x={padX}
          y={padY}
          width={plotW}
          height={plotH}
          fill="none"
          stroke="#1E2738"
          strokeWidth="0.9"
        />

        {/* Subtle gridlines */}
        {[0.25, 0.5, 0.75].map((g) => (
          <line
            key={`h-${g}`}
            x1={padX}
            y1={padY + g * plotH}
            x2={padX + plotW}
            y2={padY + g * plotH}
            stroke="#172030"
            strokeWidth="0.7"
          />
        ))}
        {[0.25, 0.5, 0.75].map((g) => (
          <line
            key={`v-${g}`}
            x1={padX + g * plotW}
            y1={padY}
            x2={padX + g * plotW}
            y2={padY + plotH}
            stroke="#172030"
            strokeWidth="0.7"
          />
        ))}

        {/* Linear reference diagonal */}
        <line
          x1={p0x}
          y1={p0y}
          x2={p3x}
          y2={p3y}
          stroke="#2A364B"
          strokeDasharray="2.5 2.5"
          strokeWidth="0.85"
        />

        {/* Smooth area fill + smooth curve */}
        <path d={areaPath} fill="url(#relitPushInFill)" />
        <path
          d={smoothPath}
          fill="none"
          stroke="#E89B3C"
          strokeWidth="1.8"
          strokeLinecap="round"
        />

        {/* Optional 12fps stepped cadence trace */}
        {cadence === '12fps' && (
          <path
            d={steppedPath}
            fill="none"
            stroke="#82B6FF"
            strokeOpacity="0.52"
            strokeWidth="1"
          />
        )}

        {/* Active playhead guide + dot */}
        <line
          x1={dotX}
          y1={padY}
          x2={dotX}
          y2={padY + plotH}
          stroke="#E89B3C"
          strokeOpacity="0.32"
          strokeWidth="0.85"
        />
        <circle cx={dotX} cy={dotY} r="3" fill="#F8D296" stroke="#10141D" strokeWidth="1" />

        {/* Bézier Tangent Arms P0→P1 and P3→P2 */}
        <line
          x1={p0x}
          y1={p0y}
          x2={h1x}
          y2={h1y}
          stroke="#6DA8FF"
          strokeOpacity={easing === 'bounce' ? 0.35 : 0.78}
          strokeWidth="1.1"
        />
        <line
          x1={p3x}
          y1={p3y}
          x2={h2x}
          y2={h2y}
          stroke="#F5B449"
          strokeOpacity={easing === 'bounce' ? 0.35 : 0.78}
          strokeWidth="1.1"
        />

        {/* Fixed endpoints P0 & P3 */}
        <circle cx={p0x} cy={p0y} r="2.3" fill="#8C96A8" />
        <circle cx={p3x} cy={p3y} r="2.3" fill="#8C96A8" />

        {/* Draggable P1 Handle (Start Tangent) */}
        <circle
          cx={h1x}
          cy={h1y}
          r="10"
          fill="transparent"
          className="cursor-grab"
          onPointerDown={startHandleDrag('p1')}
        />
        <circle
          cx={h1x}
          cy={h1y}
          r={draggingHandle === 'p1' ? 5.2 : 4.2}
          fill="#6DA8FF"
          stroke="#0B0F17"
          strokeWidth="1.4"
          className="pointer-events-none"
        />

        {/* Draggable P2 Handle (End Tangent) */}
        <circle
          cx={h2x}
          cy={h2y}
          r="10"
          fill="transparent"
          className="cursor-grab"
          onPointerDown={startHandleDrag('p2')}
        />
        <circle
          cx={h2x}
          cy={h2y}
          r={draggingHandle === 'p2' ? 5.2 : 4.2}
          fill="#F5B449"
          stroke="#0B0F17"
          strokeWidth="1.4"
          className="pointer-events-none"
        />
      </svg>

      <div className="flex items-center justify-between text-[9.5px] font-mono text-[#7E8A9E]">
        <span>
          bezier({x1.toFixed(2)}, {y1.toFixed(2)}, {x2.toFixed(2)}, {y2.toFixed(2)})
        </span>
        <span className="font-sans text-[#6E7A8E]">Drag handles</span>
      </div>
    </div>
  );
};

export interface RelitLookLabPanelProps {
  look: RelitLookConfig;
  isRelitActive: boolean;
  onChangeLook: (patch: Partial<RelitLookConfig>) => void;
  onSelectPreset: (presetId: string) => void;
  onResetPreset: () => void;
  onActivateRelitStyle?: () => void;
  onClose: () => void;
}

export const RelitLookLabPanel: React.FC<RelitLookLabPanelProps> = ({
  look,
  isRelitActive,
  onChangeLook,
  onSelectPreset,
  onResetPreset,
  onActivateRelitStyle,
  onClose,
}) => {
  return (
    <div className="space-y-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 font-semibold text-[#F3F0E8]">
            <Sparkles className="w-3.5 h-3.5 text-[#E89B3C]" />
            <span>Relit Chiaroscuro Look Lab</span>
          </span>
          {!isRelitActive && onActivateRelitStyle && (
            <button
              type="button"
              onClick={onActivateRelitStyle}
              className="px-2.5 py-0.5 rounded bg-[#E89B3C] text-[#10141D] font-semibold text-[11px] cursor-pointer"
            >
              Switch Stage to relit-chiaroscuro
            </button>
          )}
          <div className="flex flex-wrap items-center gap-1">
            {RELIT_LOOK_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => onSelectPreset(p.id)}
                className={`px-2 py-0.5 rounded border text-[11px] cursor-pointer ${
                  look.presetId === p.id
                    ? 'bg-[#E89B3C] text-[#10141D] border-[#E89B3C] font-semibold'
                    : 'bg-[#141A25] text-[#C5CEDE] border-[#283142] hover:border-[#465570]'
                }`}
              >
                {p.name}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onResetPreset}
            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#2A3344] bg-[#141A25] text-[11px] text-[#9AA5B8] hover:text-[#F3F0E8] cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Reset Preset</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="text-xs text-[#9AA5B8] hover:text-[#F3F0E8] cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-2.5">
        {/* 1. Painted 2.5D Grade, Grain & Haze */}
        <div className="bg-[#141A25] border border-[#232A37] rounded-md p-2.5 space-y-2">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[#9AA5B8]">
            Painted 2.5D Unify
          </div>
          <label className="block space-y-0.5">
            <div className="flex justify-between text-[11px] text-[#8C96A8]">
              <span>Cobalt / Terracotta Grade</span>
              <span className="font-mono text-[#F3F0E8]">
                {look.gradeStrength.toFixed(2)}
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={look.gradeStrength}
              onChange={(e) => onChangeLook({ gradeStrength: Number(e.target.value) })}
              className="w-full accent-[#E89B3C]"
            />
          </label>

          <label className="block space-y-0.5">
            <div className="flex justify-between text-[11px] text-[#8C96A8]">
              <span>12fps Archival Paper Grain</span>
              <span className="font-mono text-[#F3F0E8]">{look.paperGrain.toFixed(2)}</span>
            </div>
            <input
              type="range"
              min={0}
              max={0.35}
              step={0.01}
              value={look.paperGrain}
              onChange={(e) => onChangeLook({ paperGrain: Number(e.target.value) })}
              className="w-full accent-[#E89B3C]"
            />
          </label>

          <label className="block space-y-0.5">
            <div className="flex justify-between text-[11px] text-[#8C96A8]">
              <span>Depth Haze (BG ↔ Mid)</span>
              <span className="font-mono text-[#F3F0E8]">{look.depthHaze.toFixed(2)}</span>
            </div>
            <input
              type="range"
              min={0}
              max={0.75}
              step={0.01}
              value={look.depthHaze}
              onChange={(e) => onChangeLook({ depthHaze: Number(e.target.value) })}
              className="w-full accent-[#E89B3C]"
            />
          </label>

          <div className="grid grid-cols-3 gap-1 pt-0.5">
            <label className="flex items-center justify-between px-1.5 py-1 rounded bg-[#0E131B] border border-[#28303F]">
              <span className="text-[10px] text-[#C5CEDE]">Key</span>
              <input
                type="color"
                value={look.keyLightColor}
                onChange={(e) => onChangeLook({ keyLightColor: e.target.value })}
                className="w-4 h-4 bg-transparent border-0 cursor-pointer"
              />
            </label>
            <label className="flex items-center justify-between px-1.5 py-1 rounded bg-[#0E131B] border border-[#28303F]">
              <span className="text-[10px] text-[#C5CEDE]">Shdw</span>
              <input
                type="color"
                value={look.shadowTint}
                onChange={(e) => onChangeLook({ shadowTint: e.target.value })}
                className="w-4 h-4 bg-transparent border-0 cursor-pointer"
              />
            </label>
            <label className="flex items-center justify-between px-1.5 py-1 rounded bg-[#0E131B] border border-[#28303F]">
              <span className="text-[10px] text-[#C5CEDE]">Rim</span>
              <input
                type="color"
                value={look.rimColor}
                onChange={(e) => onChangeLook({ rimColor: e.target.value })}
                className="w-4 h-4 bg-transparent border-0 cursor-pointer"
              />
            </label>
          </div>
        </div>

        {/* 2. Hero Grounding & 2.5D Push-In */}
        <div className="bg-[#141A25] border border-[#232A37] rounded-md p-2.5 space-y-2">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[#9AA5B8]">
            Hero Grounding &amp; Push-In
          </div>
          <label className="block space-y-0.5">
            <div className="flex justify-between text-[11px] text-[#8C96A8]">
              <span>Contact Shadow Opacity</span>
              <span className="font-mono text-[#F3F0E8]">
                {Math.round(look.contactShadowOpacity * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={look.contactShadowOpacity}
              onChange={(e) =>
                onChangeLook({ contactShadowOpacity: Number(e.target.value) })
              }
              className="w-full accent-[#E89B3C]"
            />
          </label>

          <label className="block space-y-0.5">
            <div className="flex justify-between text-[11px] text-[#8C96A8]">
              <span>Contact Shadow Y</span>
              <span className="font-mono text-[#F3F0E8]">
                {look.contactShadowY.toFixed(2)}
              </span>
            </div>
            <input
              type="range"
              min={-0.5}
              max={0.5}
              step={0.01}
              value={look.contactShadowY}
              onChange={(e) => onChangeLook({ contactShadowY: Number(e.target.value) })}
              className="w-full accent-[#E89B3C]"
            />
          </label>

          <label className="block space-y-0.5">
            <div className="flex justify-between text-[11px] text-[#8C96A8]">
              <span>2.5D Push-In Speed</span>
              <span className="font-mono text-[#F3F0E8]">{look.pushInSpeed.toFixed(2)}</span>
            </div>
            <input
              type="range"
              min={0}
              max={0.35}
              step={0.01}
              value={look.pushInSpeed}
              onChange={(e) => onChangeLook({ pushInSpeed: Number(e.target.value) })}
              className="w-full accent-[#E89B3C]"
            />
          </label>

          <label className="flex items-center justify-between gap-2 text-[11px] text-[#8C96A8]">
            <span>Push-In Ease</span>
            <select
              value={look.pushInEasing}
              onChange={(e) => {
                const nextEase = e.target.value as RelitPushInEasing;
                const mappedBez =
                  nextEase !== 'customBezier' && nextEase !== 'bounce'
                    ? PRESET_TO_BEZIER_POINTS[nextEase]
                    : undefined;
                onChangeLook(
                  mappedBez
                    ? { pushInEasing: nextEase, pushInBezier: [...mappedBez] as RelitBezierPoints }
                    : { pushInEasing: nextEase }
                );
              }}
              className="bg-[#0E131B] border border-[#28303F] rounded px-1.5 py-0.5 text-[11px] text-[#F3F0E8] cursor-pointer"
            >
              {RELIT_PUSH_IN_EASING_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <div className="grid grid-cols-3 gap-1">
            {RELIT_PUSH_IN_EASING_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                title={preset.label}
                onClick={() => {
                  const mappedBez =
                    preset.id !== 'customBezier' && preset.id !== 'bounce'
                      ? PRESET_TO_BEZIER_POINTS[preset.id]
                      : undefined;
                  onChangeLook(
                    mappedBez
                      ? {
                          pushInEasing: preset.id,
                          pushInBezier: [...mappedBez] as RelitBezierPoints,
                        }
                      : { pushInEasing: preset.id }
                  );
                }}
                className={`px-1.5 py-1 rounded border text-[10px] truncate cursor-pointer ${
                  look.pushInEasing === preset.id
                    ? 'bg-[#E89B3C] text-[#10141D] border-[#E89B3C] font-semibold'
                    : 'bg-[#0E131B] text-[#C5CEDE] border-[#28303F] hover:border-[#465570]'
                }`}
              >
                {preset.shortLabel}
              </button>
            ))}
          </div>

          <PushInEasingPreview
            easing={look.pushInEasing}
            bezier={look.pushInBezier}
            cadence={look.motionCadence}
            speed={look.pushInSpeed}
            onChangeBezier={(nextBezier) =>
              onChangeLook({ pushInEasing: 'customBezier', pushInBezier: nextBezier })
            }
          />

          <label className="flex items-center justify-between px-2 py-1 rounded bg-[#0E131B] border border-[#28303F] cursor-pointer">
            <span className="text-[11px] text-[#C5CEDE]">Doorway Dust Motes</span>
            <input
              type="checkbox"
              checked={look.dustMotesEnabled}
              onChange={(e) => onChangeLook({ dustMotesEnabled: e.target.checked })}
              className="accent-[#E89B3C] cursor-pointer"
            />
          </label>
        </div>

        {/* 3. Depth Parallax & Light Shafts */}
        <div className="bg-[#141A25] border border-[#232A37] rounded-md p-2.5 space-y-2">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[#9AA5B8]">
            Parallax &amp; Light Shafts
          </div>
          <label className="block space-y-0.5">
            <div className="flex justify-between text-[11px] text-[#8C96A8]">
              <span>Depth Parallax Strength</span>
              <span className="font-mono text-[#F3F0E8]">
                {look.depthParallaxStrength.toFixed(2)}x
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={2.5}
              step={0.05}
              value={look.depthParallaxStrength}
              onChange={(e) =>
                onChangeLook({ depthParallaxStrength: Number(e.target.value) })
              }
              className="w-full accent-[#E89B3C]"
            />
          </label>

          <label className="block space-y-0.5">
            <div className="flex justify-between text-[11px] text-[#8C96A8]">
              <span>Light Shafts</span>
              <span className="font-mono text-[#F3F0E8]">
                {look.lightShaftIntensity.toFixed(2)}
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={1.5}
              step={0.05}
              value={look.lightShaftIntensity}
              onChange={(e) => onChangeLook({ lightShaftIntensity: Number(e.target.value) })}
              className="w-full accent-[#E89B3C]"
            />
          </label>

          <label className="block space-y-0.5">
            <div className="flex justify-between text-[11px] text-[#8C96A8]">
              <span>Light Shaft Angle</span>
              <span className="font-mono text-[#F3F0E8]">
                {Math.round(look.lightShaftAngle)}°{' '}
                <span className="text-[#8C96A8]">
                  {look.lightShaftAngle < -5
                    ? 'Top-L'
                    : look.lightShaftAngle > 5
                    ? 'Top-R'
                    : 'Top'}
                </span>
              </span>
            </div>
            <input
              type="range"
              min={-75}
              max={75}
              step={1}
              value={look.lightShaftAngle}
              onChange={(e) => onChangeLook({ lightShaftAngle: Number(e.target.value) })}
              className="w-full accent-[#E89B3C]"
            />
          </label>

          <div className="space-y-1 pt-0.5">
            <span className="text-[11px] text-[#8C96A8]">Motion Cadence</span>
            <div className="grid grid-cols-2 gap-1.5">
              {(['12fps', '24fps'] as RelitMotionCadence[]).map((cad) => (
                <button
                  key={cad}
                  type="button"
                  onClick={() => onChangeLook({ motionCadence: cad })}
                  className={`py-1 rounded border text-[11px] font-mono cursor-pointer ${
                    look.motionCadence === cad
                      ? 'bg-[#E89B3C] text-[#10141D] border-[#E89B3C] font-semibold'
                      : 'bg-[#0E131B] text-[#C5CEDE] border-[#28303F]'
                  }`}
                >
                  {cad}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* 4. Post-Pass: Vignette, Normal-Map Grade & Export */}
        <div className="bg-[#141A25] border border-[#232A37] rounded-md p-2.5 space-y-2">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[#9AA5B8]">
            Film Post &amp; Relight
          </div>
          <label className="block space-y-0.5">
            <div className="flex justify-between text-[11px] text-[#8C96A8]">
              <span>Vignette</span>
              <span className="font-mono text-[#F3F0E8]">
                {Math.round(look.vignette * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={look.vignette}
              onChange={(e) => onChangeLook({ vignette: Number(e.target.value) })}
              className="w-full accent-[#E89B3C]"
            />
          </label>

          <label className="block space-y-0.5">
            <div className="flex justify-between text-[11px] text-[#8C96A8]">
              <span>Overlay Film Grain</span>
              <span className="font-mono text-[#F3F0E8]">
                {Math.round(look.filmGrain * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={look.filmGrain}
              onChange={(e) => onChangeLook({ filmGrain: Number(e.target.value) })}
              className="w-full accent-[#E89B3C]"
            />
          </label>

          <label className="block space-y-0.5">
            <div className="flex justify-between text-[11px] text-[#8C96A8]">
              <span>Normal-Map Key / Contrast</span>
              <span className="font-mono text-[#F3F0E8]">
                {look.keyLightIntensity.toFixed(1)} / {look.contrast.toFixed(2)}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <input
                type="range"
                min={0.2}
                max={3.0}
                step={0.05}
                value={look.keyLightIntensity}
                onChange={(e) => onChangeLook({ keyLightIntensity: Number(e.target.value) })}
                className="w-full accent-[#E89B3C]"
                title="Normal-Map Key Light Intensity"
              />
              <input
                type="range"
                min={0.5}
                max={2.2}
                step={0.05}
                value={look.contrast}
                onChange={(e) => onChangeLook({ contrast: Number(e.target.value) })}
                className="w-full accent-[#E89B3C]"
                title="Normal-Map S-Curve Contrast"
              />
            </div>
          </label>

          <div className="pt-0.5 text-[10px] text-[#7F8B9F] leading-snug">
            Painted 2.5D Mode activates automatically when no normal map is attached.
          </div>
        </div>
      </div>
    </div>
  );
};
