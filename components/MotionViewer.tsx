"use client";

// 동작 비교 화면의 모션 뷰어 부품: 무대 HUD · 범례 · 분절별 회전 속도 파형 · 재생 막대 · 부위 에너지 표시
// 재생 위치는 lib/clock.ts 저장소를 구독. 시각이 바뀔 때 이 부품들만 다시 그림(Player 전체 리렌더 없음)
// 시각은 모두 기록 시각(릴리스 · 임팩트 = 0 ms)

import { memo, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type PointerEvent, type ReactNode } from "react";
import { AXIS_COLOR, axisValue, headKeyOf, inHeadWindow, AXIS_METRICS, type AxisKey, type AxisResult } from "@/lib/axis";
import { nearestIndex, type Clock } from "@/lib/clock";
import { activeSegment, grfAt, KEYS4, phaseName, type ChainKey4 } from "@/lib/compare";
import type { ChainResult } from "@/lib/chain";
import { THERMAL_CSS } from "@/lib/flow";
import type { Evidence } from "@/lib/glossary";
import { signedInt } from "@/lib/obp";
import { fixedNum } from "@/lib/units";
import { EVENT_HINTS, relTime, segmentLabel, value, type MotionType, type Trial } from "@/lib/trial";
import { CHAIN4, CHAIN4_LABEL } from "@/lib/viz";
import { AXIS } from "./coach/copy";
import { Button, Chip, EvidenceBadge, Segmented, cx } from "./ui";

export type VizMode = "plain" | "flow" | "energy" | "grf";

export function useClockFrame(clock: Clock): number {
  return useSyncExternalStore(clock.subscribe, clock.frame, clock.frame);
}

// 재생 중에는 ms 간격으로만 갱신(마지막 값은 반드시 반영). Player처럼 큰 부품용
export function useThrottledFrame(clock: Clock, ms: number): number {
  const [f, setF] = useState(clock.frame);
  useEffect(() => {
    let last = 0;
    let timer = 0;
    const flush = () => {
      last = performance.now();
      timer = 0;
      setF(clock.frame());
    };
    const off = clock.subscribe(() => {
      const wait = ms - (performance.now() - last);
      if (wait <= 0) flush();
      else if (!timer) timer = window.setTimeout(flush, wait);
    });
    return () => {
      off();
      window.clearTimeout(timer);
    };
  }, [clock, ms]);
  return f;
}

// ---------- 골반선 · 머리 안내선 표시 ----------

// 3D 안내선과 같은 모양 · 색의 작은 그림(색만으로 구분하지 않게). 골반선 = 실선 + 더 긴 흰색 수평 점선, 머리 = 고리 + 점
export function GuideIcon({ kind }: { kind: "hip" | "head" }) {
  return (
    <svg width="14" height="12" viewBox="0 0 14 12" aria-hidden="true" className="inline-block shrink-0" fill="none" stroke={AXIS_COLOR[kind]} strokeWidth="1.8" strokeLinecap="round">
      {kind === "hip" ? (
        <>
          <path d="M0.7 6H13.3" stroke="#ffffff" strokeWidth="1.4" strokeDasharray="1.2 2.8" opacity="0.95" />
          <path d="M3 8L11 4" />
        </>
      ) : (
        <>
          <circle cx="5" cy="6" r="3.8" />
          <circle cx="11.5" cy="6" r="1.4" fill={AXIS_COLOR.head} />
        </>
      )}
    </svg>
  );
}

const metricOf = (k: AxisKey) => AXIS_METRICS.find((d) => d.key === k)!;

// 지금 프레임의 골반 기울기 글자. 결측은 "—"
export function tiltText(a: AxisResult, f: number): string {
  return Number.isFinite(a.tilt[f]) ? axisValue(a.tilt[f], metricOf("tiltEnd")) : "—";
}

// 지금 프레임의 머리 이동 글자. 착지 ~ 끝 구간 밖과 결측은 "—"
export function headText(a: AxisResult, f: number, motion: MotionType): string {
  const k = headKeyOf(motion);
  return inHeadWindow(a, f) && Number.isFinite(a[k][f]) ? axisValue(a[k][f], metricOf(k)) : "—";
}

// ---------- 무대 HUD ----------

export const StageHud = memo(function StageHud({
  clock,
  t,
  trial,
  motion,
  foot,
  peaks,
  curve,
  offset,
  mode,
  axis,
  hipLine,
  headPath,
  partOpen,
}: {
  clock: Clock;
  t: Float32Array;
  trial: Trial;
  motion: MotionType;
  foot: number | null;
  peaks: Record<ChainKey4, number>;
  curve: ChainResult["curve"];
  offset: number;
  mode: VizMode;
  axis: AxisResult;
  hipLine: boolean;
  headPath: boolean;
  partOpen: boolean;
}) {
  const f = useClockFrame(clock);
  const ms = t[f] ?? 0;
  const phase = phaseName(ms, { motion, foot, pelvis: peaks.pelvis, torso: peaks.torso });
  let right: ReactNode = null;
  if (mode === "grf") {
    const g = grfAt(trial, f);
    const bw = (v: number | null) => (v == null ? "—" : `${fixedNum(v, 2)} BW`);
    right = (
      <>
        앞발 <b className="font-mono font-semibold text-[#86efac]">{bw(g.lead)}</b> · 뒷발 <b className="font-mono font-semibold text-[#86efac]">{bw(g.rear)}</b>
      </>
    );
  } else if (mode !== "plain") {
    const a = activeSegment(curve, ms - offset);
    right = a ? (
      <>
        에너지가 가장 큰 부위: <b className="font-semibold text-ink">{CHAIN4_LABEL[a.key]}</b> <span className="font-mono tabular-nums">({Math.round(a.value * 100)}%)</span>
      </>
    ) : null;
  } else if (hipLine || headPath) {
    right = (
      <span className="flex flex-wrap items-center gap-x-1.5 max-tablet:gap-x-1">
        {hipLine && (
          <span className="inline-flex items-center gap-1">
            <GuideIcon kind="hip" />
            {AXIS.hudTilt} <b className="font-mono font-semibold tabular-nums" style={{ color: AXIS_COLOR.hip }}>{tiltText(axis, f)}</b>
          </span>
        )}
        {hipLine && headPath && <span aria-hidden="true" className="max-tablet:hidden">·</span>}
        {headPath && (
          <span className="inline-flex items-center gap-1">
            <GuideIcon kind="head" />
            {AXIS.hudHead(motion)} <b className="font-mono font-semibold tabular-nums" style={{ color: AXIS_COLOR.head }}>{headText(axis, f, motion)}</b>
          </span>
        )}
        <EvidenceBadge kind="계산" />
      </span>
    );
  }
  // 좁은 화면: 무대가 낮아 위 · 아래 어디에 겹쳐도 손이나 발을 가림. 무대 밖 바로 아래 두 줄로 둠. 넓은 화면은 무대 위쪽에 겹침
  // 좁은 화면은 숫자가 없어도 두 줄 높이(58px)를 비워 두어 아래 내용이 흔들리지 않게 함. 부위 창이 열리면 둘째 줄을 부위 창(PartReadout 30px)에 내줌
  return (
    <div
      className={cx(
        "pointer-events-none flex flex-col items-start gap-1 px-2 pt-2 tablet:absolute tablet:inset-x-0 tablet:top-0 tablet:flex-row tablet:flex-wrap tablet:justify-between tablet:gap-2 tablet:bg-gradient-to-b tablet:from-[#07070b]/70 tablet:to-transparent tablet:p-3 tablet:pb-6",
        !partOpen && "max-tablet:min-h-[58px]",
      )}
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="badge b-n min-w-[66px] justify-center font-mono tabular-nums">{signedInt(ms)} ms</span>
        <span className="badge b-brand">{phase}</span>
      </div>
      {right && <span className={cx("text-[11px] text-ink-2 max-[359px]:[&_svg]:hidden tablet:rounded-full tablet:bg-[#07070b]/70 tablet:px-2.5 tablet:py-0.5 tablet:text-sup tablet:backdrop-blur-sm", partOpen && "max-tablet:hidden")}>{right}</span>}
    </div>
  );
});

// ---------- 무대 범례(모드별) ----------

const LEGEND: Record<Exclude<VizMode, "plain">, { bar: string; width: number; name: string; note: string }> = {
  flow: { bar: THERMAL_CSS, width: 96, name: "힘 전달 열화상", note: "밝을수록 지금 에너지가 많이 들어오는 부위" },
  energy: { bar: "linear-gradient(90deg,#3b82f6,#f6c445,#ef4444)", width: 96, name: "운동 에너지", note: "파랑(낮음) → 노랑 → 빨강(최고)" },
  grf: { bar: "#22c55e", width: 20, name: "지면 반력 (체중 배수 · BW)", note: "화살표 35 cm = 체중 1배" },
};

export function StageLegend({ mode, jointLight }: { mode: VizMode; jointLight: Evidence | null }) {
  if (mode === "plain") return null;
  const l = LEGEND[mode];
  return (
    <div className="pointer-events-none absolute bottom-3 left-3 flex max-w-[calc(100%-1.5rem)] flex-wrap items-center gap-x-2 gap-y-1 rounded-[10px] bg-[#07070b]/75 px-3 py-1.5 backdrop-blur-sm">
      <span className="h-1.5 shrink-0 rounded-full" style={{ width: l.width, background: l.bar }} aria-hidden="true" />
      <span className="text-sup text-ink-2">{l.name}</span>
      <span className="hide-mobile text-sup text-ink-3">· {l.note}</span>
      {mode === "flow" && jointLight && <span className="hide-mobile text-sup text-ink-3">· 관절 빛: 다음 부위로 힘 전달({jointLight})</span>}
    </div>
  );
}

// ---------- 부위 운동 에너지(3D에서 누른 부위) ----------

// 좁은 화면 부위 창 버튼: 30px 줄에 들어가게 보이는 높이는 28px, 누르는 영역은 위아래로 넓혀 다른 버튼과 같은 40px
const SLIM = "max-tablet:relative max-tablet:min-h-7 max-tablet:after:absolute max-tablet:after:inset-x-0 max-tablet:after:-inset-y-[7px] max-tablet:after:content-['']";

// 부위 창 자리(바깥 틀의 아래쪽 58px = 좁은 화면 숫자 줄, 넓은 화면 겹친 창 46 + 아래 간격 12)가 화면 밖일 때 옮길 거리(px, + = 아래). 보이면 0
// 아래로 벗어나면 8px 여유까지 내림. 머리글 뒤로 벗어나면 3D 칸 맨 위가 보이게 올리되, 낮은 화면에서 창이 다시 아래로 벗어나지 않는 만큼만
export function partScroll(frame: { top: number; bottom: number }, headerBottom: number, viewHeight: number): number {
  const down = frame.bottom - viewHeight + 8;
  if (frame.bottom > viewHeight) return down;
  if (frame.bottom - 58 < headerBottom) return Math.max(frame.top - headerBottom - 8, down);
  return 0;
}

// 넓은 화면: 3D 칸 오른쪽 아래에 겹침. 좁은 화면: 숫자 줄의 둘째 줄 자리에 한 줄로 두어 선수 · 범례 · 「다시 시도」를 가리지 않음
export function PartReadout({
  clock,
  trial,
  part,
  onJump,
  onClose,
}: {
  clock: Clock;
  trial: Trial;
  part: string;
  onJump: (frame: number) => void;
  onClose: () => void;
}) {
  const f = useClockFrame(clock);
  const col = trial.col(`ke_${part}`);
  const peak = useMemo(() => {
    let best = -1;
    for (let i = 0; i < trial.header.frames; i++) {
      const v = value(trial, i, col);
      if (Number.isFinite(v) && (best < 0 || v > value(trial, best, col))) best = i;
    }
    return best;
  }, [trial, col]);
  if (col < 0) return null;
  const v = value(trial, f, col);
  const t = trial.col("t_ms");
  return (
    <div
      className="flex items-center gap-1 px-2 text-sup text-ink-2 max-tablet:h-[30px] max-tablet:whitespace-nowrap tablet:absolute tablet:bottom-3 tablet:right-3 tablet:max-w-[calc(100%-1.5rem)] tablet:flex-wrap tablet:gap-2 tablet:rounded-[10px] tablet:border tablet:border-line-strong tablet:bg-raised/90 tablet:px-3 tablet:py-2 tablet:shadow-pop tablet:backdrop-blur-sm"
      role="status"
    >
      <span className="min-w-0 text-h4 text-ink max-tablet:truncate max-tablet:text-sup max-tablet:font-semibold">{segmentLabel(part, trial.header.handedness)}</span>
      <EvidenceBadge kind="추정" />
      <span className="font-mono tabular-nums text-ink">{Number.isFinite(v) ? `${fixedNum(v, 1)} J` : "값 없음"}</span>
      {peak >= 0 && (
        <Button size="sm" variant="secondary" className={SLIM} onClick={() => onJump(peak)}>
          {/* 버튼이 조각 사이를 벌리지(gap) 않게 한 덩어리로 묶음 */}
          <span>
            최고점<span className="max-[359px]:sr-only"> {fixedNum(value(trial, peak, col), 1)} J</span><span className="max-tablet:sr-only"> · {relTime(value(trial, peak, t), trial.motionType)}로 이동</span>
          </span>
        </Button>
      )}
      <Button size="sm" variant="ghost" aria-label="부위 에너지 닫기" className={cx(SLIM, "max-tablet:ml-auto max-tablet:px-2")} onClick={onClose}>
        ✕
      </Button>
    </div>
  );
}

// ---------- 분절별 회전 속도 파형 ----------

export type Wave = {
  ms: number[]; // 기록 시각
  values: Record<ChainKey4, number[]>; // 구간 최고값 = 1
  peaks: Record<ChainKey4, number>; // 기록 시각
};

export type WaveGhost = { id: string; wave: Wave | null; peaks: Partial<Record<ChainKey4, number>> };

const PAD = { l: 30, r: 14, t: 24, b: 24 };
const GHOST = "#7dd3fc";

function pathOf(ms: number[], vals: number[], lo: number, hi: number, x: (v: number) => number, y: (v: number) => number) {
  let d = "";
  let first = -1;
  let lastX = 0;
  for (let i = 0; i < ms.length; i++) {
    // 범위 밖 한 점씩은 포함해 선이 가장자리까지 이어지게 함(클립으로 자름)
    if (ms[i] < lo && !(ms[i + 1] >= lo)) continue;
    if (ms[i] > hi && ms[i - 1] > hi) break;
    const v = vals[i];
    if (!Number.isFinite(v)) continue;
    const px = x(ms[i]);
    d += `${first < 0 ? "M" : "L"}${px.toFixed(1)},${y(v).toFixed(1)}`;
    if (first < 0) first = px;
    lastX = px;
  }
  return { line: d, area: d ? `${d}L${lastX.toFixed(1)},${y(0).toFixed(1)}L${first.toFixed(1)},${y(0).toFixed(1)}Z` : "" };
}

export const WavePanel = memo(function WavePanel({
  wave,
  win,
  foot,
  zeroLabel,
  ghost,
  clock,
  t,
  onSeek,
}: {
  wave: Wave;
  win: [number, number];
  foot: number | null;
  zeroLabel: string;
  ghost: WaveGhost | null;
  clock: Clock;
  t: Float32Array;
  onSeek: (ms: number) => void;
}) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const box = useRef<HTMLDivElement>(null);
  const hover = useRef<SVGGElement>(null);
  const hoverText = useRef<SVGTextElement>(null);
  const dragging = useRef(false);
  const [size, setSize] = useState({ w: 0, h: 0 });

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: Math.round(e.contentRect.width), h: Math.round(e.contentRect.height) }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const [lo, hi] = win;
  const { w, h } = size;
  const pw = Math.max(1, w - PAD.l - PAD.r);
  const ph = Math.max(1, h - PAD.t - PAD.b);
  const x = (ms: number) => PAD.l + ((ms - lo) / (hi - lo)) * pw;
  const y = (v: number) => PAD.t + (1 - Math.min(1.04, Math.max(0, v))) * ph;

  const paths = useMemo(() => {
    if (!w) return null;
    const px = (ms: number) => PAD.l + ((ms - lo) / (hi - lo)) * pw;
    const py = (v: number) => PAD.t + (1 - Math.min(1.04, Math.max(0, v))) * ph;
    const main = KEYS4.map((k) => ({ k, ...pathOf(wave.ms, wave.values[k], lo, hi, px, py) }));
    const g = ghost?.wave;
    const ghostLines = g ? (["pelvis", "torso"] as const).map((k) => ({ k, d: pathOf(g.ms, g.values[k], lo, hi, px, py).line })) : [];
    return { main, ghostLines };
  }, [wave, ghost, lo, hi, w, pw, ph]);

  const msAt = (clientX: number) => {
    const r = box.current!.getBoundingClientRect();
    const frac = Math.min(1, Math.max(0, (clientX - r.left - PAD.l) / pw));
    return lo + frac * (hi - lo);
  };
  const showHover = (clientX: number | null) => {
    const g = hover.current;
    if (!g) return;
    if (clientX == null) {
      g.style.opacity = "0";
      return;
    }
    const ms = msAt(clientX);
    g.style.opacity = "1";
    g.setAttribute("transform", `translate(${x(ms).toFixed(1)} 0)`);
    if (hoverText.current) hoverText.current.textContent = `${signedInt(ms)} ms`;
  };

  const onDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    dragging.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    showHover(null);
    onSeek(msAt(e.clientX));
  };
  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    if (dragging.current) onSeek(msAt(e.clientX));
    else if (e.pointerType === "mouse") showHover(e.clientX);
  };
  const onUp = () => {
    dragging.current = false;
  };

  const ticks: number[] = [];
  for (let v = Math.ceil(lo / 50) * 50; v <= hi; v += 50) ticks.push(v);
  const peakY = (k: ChainKey4) => y(wave.values[k][nearestIndex(wave.ms, wave.peaks[k])] ?? 1);
  const label = `부위별 회전 속도 그래프, ${zeroLabel} 기준. ${KEYS4.map((k) => `${CHAIN4_LABEL[k]} 최고 ${signedInt(wave.peaks[k])} ms`).join(", ")}`;

  return (
    <div
      ref={box}
      className="relative min-h-[220px] flex-1 cursor-ew-resize touch-pan-y select-none max-desktop:h-[240px] max-desktop:flex-none"
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      onPointerLeave={() => showHover(null)}
    >
      {paths && h > 0 && (
        <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} role="img" aria-label={label} className="absolute inset-0 block">
          <defs>
            <clipPath id={`${uid}-clip`}>
              <rect x={PAD.l} y={0} width={pw} height={h} />
            </clipPath>
            {KEYS4.map((k) => (
              <linearGradient key={k} id={`${uid}-g-${k}`} x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor={CHAIN4[k]} stopOpacity={0.13} />
                <stop offset="100%" stopColor={CHAIN4[k]} stopOpacity={0} />
              </linearGradient>
            ))}
          </defs>

          {/* 가로 보조선 25 · 50 · 75 · 100% */}
          {[0.25, 0.5, 0.75, 1].map((g) => (
            <line key={g} x1={PAD.l} x2={w - PAD.r} y1={y(g)} y2={y(g)} stroke="rgba(255,255,255,0.05)" />
          ))}
          <text x={PAD.l - 6} y={y(1) + 3} textAnchor="end" fontSize={9.5} fill="#6f6f86" className="font-mono">100%</text>
          <line x1={PAD.l} x2={w - PAD.r} y1={y(0)} y2={y(0)} stroke="rgba(255,255,255,0.1)" />

          {/* 이벤트: 앞발 착지(실측) · 0 ms(릴리스 | 임팩트) */}
          {foot != null && foot >= lo && foot <= hi && (
            <g>
              <line x1={x(foot)} x2={x(foot)} y1={PAD.t - 6} y2={y(0)} stroke="#52526a" strokeDasharray="3 3" />
              <text x={x(foot) + 4} y={PAD.t - 10} fontSize={10} fill="#8d8da2">앞발 착지</text>
            </g>
          )}
          {lo <= 0 && hi >= 0 && (
            <g>
              <line x1={x(0)} x2={x(0)} y1={PAD.t - 6} y2={y(0)} stroke="#f6c445" strokeOpacity={0.6} strokeDasharray="3 3" />
              <text x={x(0) - 4} y={PAD.t - 10} fontSize={10} fill="#f6c445" textAnchor="end">{zeroLabel}</text>
            </g>
          )}

          <g clipPath={`url(#${uid}-clip)`}>
            {paths.main.map((p) => (
              <path key={`a-${p.k}`} d={p.area} fill={`url(#${uid}-g-${p.k})`} />
            ))}
            {paths.ghostLines.map((p) => (
              <path key={`b-${p.k}`} d={p.d} fill="none" stroke={GHOST} strokeWidth={1.3} strokeDasharray="3 3" opacity={p.k === "pelvis" ? 0.55 : 0.75} />
            ))}
            {paths.main.map((p) => (
              <path key={`l-${p.k}`} d={p.line} fill="none" stroke={CHAIN4[p.k]} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" />
            ))}
            {/* B 기록 파일이 없으면 chain-ref 최고점만 마름모로 */}
            {ghost && !ghost.wave &&
              (Object.entries(ghost.peaks) as [ChainKey4, number][]).map(([k, ms]) => (
                <polygon
                  key={`gp-${k}`}
                  points={`${x(ms)},${y(1) - 6} ${x(ms) + 4.5},${y(1)} ${x(ms)},${y(1) + 6} ${x(ms) - 4.5},${y(1)}`}
                  fill="#0a0a0f"
                  stroke={GHOST}
                  strokeWidth={1.4}
                />
              ))}
            {KEYS4.map((k) => (
              <circle key={`p-${k}`} cx={x(wave.peaks[k])} cy={peakY(k)} r={3.5} fill={CHAIN4[k]} stroke="#0a0a0f" strokeWidth={1.2} />
            ))}
          </g>

          {/* 마우스 위치 미리보기 */}
          <g ref={hover} style={{ opacity: 0 }} pointerEvents="none">
            <line x1={0} x2={0} y1={PAD.t} y2={y(0)} stroke="rgba(255,255,255,0.35)" strokeDasharray="2 3" />
            <text ref={hoverText} x={0} y={y(0) + 16} fontSize={10} fill="#f0f0f5" textAnchor="middle" className="font-mono" />
          </g>

          <Playhead clock={clock} t={t} lo={lo} hi={hi} left={PAD.l} width={pw} top={PAD.t - 4} bottom={y(0)} />

          {ticks.map((v) => (
            <text key={v} x={x(v)} y={h - 7} fontSize={10} fill={v === 0 ? "#f6c445" : "#8d8da2"} textAnchor="middle" className="font-mono">
              {v}
            </text>
          ))}
        </svg>
      )}
    </div>
  );
});

function Playhead({ clock, t, lo, hi, left, width, top, bottom }: { clock: Clock; t: Float32Array; lo: number; hi: number; left: number; width: number; top: number; bottom: number }) {
  const f = useClockFrame(clock);
  const ms = t[f] ?? 0;
  const inside = ms >= lo && ms <= hi;
  const px = left + ((Math.min(hi, Math.max(lo, ms)) - lo) / (hi - lo)) * width;
  return (
    <g transform={`translate(${px.toFixed(1)} 0)`} opacity={inside ? 1 : 0.28} pointerEvents="none">
      <line x1={0} x2={0} y1={top} y2={bottom} stroke="#ffffff" strokeWidth={1.5} />
      {inside && <circle cx={0} cy={top} r={3.5} fill="#d7192f" stroke="#ffffff" strokeWidth={1.2} />}
    </g>
  );
}

export function WaveLegend({ wave, ghost }: { wave: Wave; ghost: WaveGhost | null }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5 border-t border-line pt-2.5">
      {KEYS4.map((k) => (
        <span key={k} className="inline-flex items-center gap-1.5 text-sup text-ink-3">
          <span className="dot" style={{ background: CHAIN4[k] }} aria-hidden="true" />
          {CHAIN4_LABEL[k]}
          <strong className="font-mono font-semibold tabular-nums text-ink">{signedInt(wave.peaks[k])} ms</strong>
        </span>
      ))}
      <span className="text-sup text-ink-3">· 부위별 최고값 = 100%</span>
      {ghost && (
        <span className="text-sup" style={{ color: GHOST }}>
          · {ghost.wave ? "점선" : "◆"}: #{ghost.id.replace(/^(pitch|swing)-/, "")}
        </span>
      )}
    </div>
  );
}

// ---------- 재생 막대 ----------

export type SceneChip = { key: string; label: string; ms: number; hint?: string };

export const SPEEDS = ["0.25", "0.5", "1"] as const;
export type Speed = (typeof SPEEDS)[number];

export const Transport = memo(function Transport({
  clock,
  t,
  hz,
  motion,
  playing,
  speed,
  chips,
  win,
  onToggle,
  onStep,
  onSeekFrame,
  onSpeed,
}: {
  clock: Clock;
  t: Float32Array;
  hz: number;
  motion: MotionType;
  playing: boolean;
  speed: Speed;
  chips: SceneChip[];
  win: [number, number];
  onToggle: () => void;
  onStep: (d: number) => void;
  onSeekFrame: (f: number, pause?: boolean) => void;
  onSpeed: (s: Speed) => void;
}) {
  const f = useClockFrame(clock);
  const last = t.length - 1;
  const ms = t[f] ?? 0;
  const pos = (frame: number) => `${(frame / Math.max(1, last)) * 100}%`;
  const tol = 1000 / hz + 0.5;
  const w0 = nearestIndex(t, win[0]);
  const w1 = nearestIndex(t, win[1]);
  return (
    <div className="card-inset flex flex-col gap-2.5 px-3.5 py-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="flex items-center gap-1.5">
          <button type="button" className="btn btn-p btn-sm min-w-[84px]" onClick={onToggle} aria-keyshortcuts="Space">
            {playing ? (
              <svg width="12" height="12" viewBox="0 0 14 14" aria-hidden="true">
                <rect x="2" y="1" width="3.5" height="12" rx="1" fill="currentColor" />
                <rect x="8.5" y="1" width="3.5" height="12" rx="1" fill="currentColor" />
              </svg>
            ) : (
              <svg width="12" height="12" viewBox="0 0 14 14" aria-hidden="true">
                <path d="M3 1.5v11a.8.8 0 0 0 1.2.7l9-5.5a.8.8 0 0 0 0-1.4l-9-5.5A.8.8 0 0 0 3 1.5Z" fill="currentColor" />
              </svg>
            )}
            {playing ? "일시정지" : "재생"}
          </button>
          <button type="button" className="btn btn-s btn-sm w-8 px-0" onClick={() => onStep(-1)} aria-label="이전 프레임" aria-keyshortcuts="ArrowLeft">
            <StepIcon dir={-1} />
          </button>
          <button type="button" className="btn btn-s btn-sm w-8 px-0" onClick={() => onStep(1)} aria-label="다음 프레임" aria-keyshortcuts="ArrowRight">
            <StepIcon dir={1} />
          </button>
        </div>

        {/* 스크러버: 기록 전체. 회전 속도 파형 범위는 옅은 띠, 이벤트는 눈금 */}
        <div className="relative order-1 min-w-[200px] flex-1 basis-full tablet:order-none tablet:basis-0">
          <div className="pointer-events-none absolute inset-x-2 top-1/2 h-3.5 -translate-y-1/2">
            <span className="absolute inset-y-0 rounded-sm bg-white/[0.045]" style={{ left: pos(w0), width: `calc(${pos(w1)} - ${pos(w0)})` }} />
            {chips.map((c) => (
              <span key={c.key} className="absolute top-0 h-3.5 w-px bg-ink-3/70" style={{ left: pos(nearestIndex(t, c.ms)) }} />
            ))}
            <span className="heat-bar absolute left-0 top-1/2 h-1 -translate-y-1/2 rounded-full opacity-80" style={{ width: pos(f) }} />
          </div>
          <label className="sr-only" htmlFor="stage-scrubber">
            동작 시점 슬라이더 (프레임)
          </label>
          <input
            id="stage-scrubber"
            type="range"
            min={0}
            max={last}
            step={1}
            value={f}
            onChange={(e) => onSeekFrame(Number(e.target.value))}
            className="scrub-range relative w-full"
            aria-valuetext={relTime(ms, motion)}
          />
        </div>

        <div className="order-2 flex basis-full items-center justify-between gap-2 tablet:order-none tablet:basis-auto">
          <span className="text-sup text-ink-3">
            1× = 실제 속도
          </span>
          <Segmented
            label="재생 배속 (1× = 실제 속도)"
            value={speed}
            onChange={onSpeed}
            options={SPEEDS.map((s) => ({ value: s, label: `${s}×`, title: s === "1" ? "실제 속도" : `실제의 ${s}배 속도` }))}
          />
        </div>
      </div>

      <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] tablet:flex-wrap tablet:overflow-visible">
        <span className="mr-1 shrink-0 text-sup text-ink-3">핵심 장면 이동</span>
        {chips.map((c) => (
          <Chip
            key={c.key}
            pressed={Math.abs(ms - c.ms) <= tol}
            title={c.hint}
            className="shrink-0"
            onClick={() => onSeekFrame(nearestIndex(t, c.ms), true)}
          >
            {c.label}
            <span className="font-mono tabular-nums opacity-70">{signedInt(c.ms)} ms</span>
          </Chip>
        ))}
      </div>
    </div>
  );
});

function StepIcon({ dir }: { dir: 1 | -1 }) {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={dir < 0 ? "M15 6 9 12l6 6" : "m9 6 6 6-6 6"} />
    </svg>
  );
}

// 이벤트 칩 문구(기록 events_ms + 회전 피크)
export function sceneChips(events: Record<string, number>, labels: Record<string, string>, peaks: Record<ChainKey4, number>): SceneChip[] {
  const ev = Object.entries(events)
    .filter(([, v]) => Number.isFinite(v))
    .map(([k, v]) => ({ key: k, label: labels[k] ?? k, ms: v, hint: EVENT_HINTS[k] }));
  const pk: SceneChip[] = [
    { key: "pk-pelvis", label: "골반 최고 속도", ms: peaks.pelvis, hint: "골반 회전 속도가 가장 빠른 순간" },
    { key: "pk-torso", label: "몸통 최고 속도", ms: peaks.torso, hint: "몸통 회전 속도가 가장 빠른 순간" },
  ];
  return [...ev, ...pk].sort((a, b) => a.ms - b.ms);
}
