"use client";

// 옆 패널 "골반 · 머리" 탭: 골반 기울기 · 머리 이동 곡선 + 지표별 값과 측정 선수 범위(이 선수 시행 제외) + 읽는 법
// 재생 중에는 곡선 위 재생선과 지금 값(ChartCursor)만 다시 그림. 기준표를 못 읽어도 곡선과 값은 보임

import { memo, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import {
  AXIS_COLOR,
  AXIS_EVENTS,
  axisMetrics,
  axisStats,
  axisValue,
  headKeyOf,
  inHeadWindow,
  loadAxisRef,
  type AxisMetric,
  type AxisRef,
  type AxisResult,
} from "@/lib/axis";
import { nearestIndex, type Clock } from "@/lib/clock";
import { startLoad, type Loaded } from "@/lib/load";
import { judgeRange, type Stats } from "@/lib/obp";
import { EVENT_LABELS, relTime, type MotionType, type Trial } from "@/lib/trial";
import { AXIS, COPY } from "./coach/copy";
import { linePath, niceTicks } from "./coach/model";
import { SceneButton, SectionHead, useWidth, type SeekFn } from "./coach/parts";
import { GuideIcon, headText, tiltText, useClockFrame } from "./MotionViewer";
import RangeBar from "./RangeBar";
import { EmptyState, ErrorState, EvidenceBadge, LoadingState, StatusMark } from "./ui";

// 곡선 범위: 착지 150 ms 전 ~ 끝 100 ms 후. 이벤트가 맞지 않는 기록은 0 ms(릴리스 · 임팩트) 400 ms 전부터
const BEFORE_MS = 150;
const AFTER_MS = 100;
const FALLBACK_MS = -400;
const H = 148;
const PAD = { l: 34, r: 10, t: 20, b: 8 };

type Kind = "hip" | "head";
type Mark = { ms: number; label: string };

function chartRange(axis: AxisResult): [number, number] {
  const { t, frames } = axis;
  const from = frames ? t[frames.foot] - BEFORE_MS : FALLBACK_MS;
  const to = (frames ? t[frames.end] : 0) + AFTER_MS;
  return [nearestIndex(t, from), nearestIndex(t, to)];
}

// ---------- 곡선 ----------

type Layout = { lo: number; hi: number; x: (f: number) => number; y: (v: number) => number; width: number };

// 재생선 · 지금 점 · 지금 값과 조작(누르기 · 끌기 · 화살표). 시계를 구독하는 유일한 부분
function ChartCursor({
  kind,
  axis,
  values,
  motion,
  name,
  clock,
  layout,
  onScrub,
}: {
  kind: Kind;
  axis: AxisResult;
  values: Float64Array;
  motion: MotionType;
  name: string;
  clock: Clock;
  layout: Layout;
  onScrub: (ms: number) => void;
}) {
  const f = useClockFrame(clock);
  const dragging = useRef(false);
  const { lo, hi, x, y, width } = layout;
  const at = Math.max(lo, Math.min(hi, f));
  const text = kind === "hip" ? tiltText(axis, f) : headText(axis, f, motion);
  const go = (frame: number) => onScrub(axis.t[Math.max(lo, Math.min(hi, frame))]);
  const pick = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * width;
    go(Math.round(lo + ((px - PAD.l) / (width - PAD.l - PAD.r)) * (hi - lo)));
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const big = e.shiftKey ? 10 : 1;
    const moves: Record<string, number> = { ArrowRight: big, ArrowUp: big, ArrowLeft: -big, ArrowDown: -big, PageUp: 10, PageDown: -10 };
    const next = e.key in moves ? at + moves[e.key] : e.key === "Home" ? lo : e.key === "End" ? hi : null;
    if (next === null) return;
    e.preventDefault();
    // 화면 단축키(← → 1프레임)로 번지지 않게 막음
    e.stopPropagation();
    go(next);
  };
  return (
    <>
      <p className="pointer-events-none absolute right-0 -top-7 inline-flex items-center gap-1.5 text-sup text-ink-3">
        {AXIS.now}
        <b className="font-mono font-semibold tabular-nums" style={{ color: AXIS_COLOR[kind] }}>
          {text}
        </b>
      </p>
      <div
        role="slider"
        tabIndex={0}
        aria-label={AXIS.chartAria(name)}
        aria-valuemin={Math.round(axis.t[lo])}
        aria-valuemax={Math.round(axis.t[hi])}
        aria-valuenow={Math.round(axis.t[at])}
        aria-valuetext={`${relTime(axis.t[f], motion)}, ${name} ${text === "—" ? AXIS.noValue : text}`}
        className="absolute inset-0 cursor-ew-resize touch-pan-y select-none rounded-el"
        onKeyDown={onKey}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          dragging.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          pick(e);
        }}
        onPointerMove={(e) => dragging.current && pick(e)}
        onPointerUp={() => {
          dragging.current = false;
        }}
        onPointerCancel={() => {
          dragging.current = false;
        }}
      >
        <svg width={width} height={H} viewBox={`0 0 ${width} ${H}`} className="block" aria-hidden="true">
          <g opacity={f === at ? 1 : 0.28}>
            <line x1={x(at)} x2={x(at)} y1={PAD.t - 4} y2={H - PAD.b} stroke="#ffffff" strokeWidth={1.5} />
            {f === at && text !== "—" && <circle cx={x(f)} cy={y(values[f])} r={4} fill={AXIS_COLOR[kind]} stroke="#0a0a0f" strokeWidth={1.5} />}
          </g>
        </svg>
      </div>
    </>
  );
}

function AxisChart({ kind, axis, motion, marks, clock, onScrub }: { kind: Kind; axis: AxisResult; motion: MotionType; marks: Mark[]; clock: Clock; onScrub: (ms: number) => void }) {
  const [ref, measured] = useWidth<HTMLDivElement>();
  const width = measured || 340;
  const values = kind === "hip" ? axis.tilt : axis[headKeyOf(motion)];
  const [lo, hi] = useMemo(() => chartRange(axis), [axis]);
  const name = kind === "hip" ? AXIS.tiltChart : AXIS.headChart(motion);
  const def = axisMetrics(motion).find((d) => d.key === (kind === "hip" ? "tiltEnd" : headKeyOf(motion)))!;

  const { layout, d, inner, ticks } = useMemo(() => {
    const cut = values.subarray(lo, hi + 1);
    const seen = [0, ...cut.filter(Number.isFinite)];
    const min = Math.min(...seen), max = Math.max(...seen);
    const pad = (max - min || 1) * 0.08;
    const x = (f: number) => PAD.l + ((f - lo) / Math.max(1, hi - lo)) * (width - PAD.l - PAD.r);
    const y = (v: number) => PAD.t + ((max + pad - v) / (max - min + pad * 2)) * (H - PAD.t - PAD.b);
    return {
      layout: { lo, hi, x, y, width },
      d: linePath(cut, (i) => x(lo + i), y),
      // 머리는 재는 구간(착지 ~ 끝)만 진하게
      inner: kind === "hip" ? null : linePath(cut.map((v, i) => (inHeadWindow(axis, lo + i) ? v : NaN)), (i) => x(lo + i), y),
      ticks: niceTicks(min - pad, max + pad, 3),
    };
  }, [axis, values, kind, lo, hi, width]);
  const { x, y } = layout;

  return (
    <figure className="flex flex-col gap-1.5">
      <figcaption className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 pr-24">
        <GuideIcon kind={kind} />
        <span className="text-h4 text-ink">
          {name} <span className="text-sup font-normal text-ink-3">({def.unit})</span>
        </span>
        <EvidenceBadge kind="계산" />
      </figcaption>
      <div ref={ref} className="relative w-full" style={{ height: H }}>
        <svg width={width} height={H} viewBox={`0 0 ${width} ${H}`} className="block" aria-hidden="true">
          {axis.frames && <rect x={x(axis.frames.foot)} y={PAD.t} width={x(axis.frames.end) - x(axis.frames.foot)} height={H - PAD.t - PAD.b} fill="rgba(255,255,255,0.035)" />}
          {ticks.map((v) => (
            <g key={v}>
              <line x1={PAD.l} x2={width - PAD.r} y1={y(v)} y2={y(v)} stroke={v === 0 ? "rgba(255,255,255,0.45)" : "rgba(255,255,255,0.06)"} strokeDasharray={v === 0 ? "4 3" : undefined} />
              <text x={PAD.l - 6} y={y(v) + 3.5} textAnchor="end" fontSize={10} fill="#8d8da2" className="font-mono">
                {v}
              </text>
            </g>
          ))}
          <text x={width - PAD.r} y={y(0) - 4} textAnchor="end" fontSize={10} fill="#b6b6c7">
            {kind === "hip" ? AXIS.level : AXIS.start}
          </text>
          {marks.map((m, i) => {
            const px = x(nearestIndex(axis.t, m.ms));
            // 앞 이벤트 이름은 선 왼쪽, 끝 이벤트 이름은 선 오른쪽에 두어 겹치지 않게 함
            const left = i < marks.length - 1;
            return (
              <g key={m.label}>
                <line x1={px} x2={px} y1={PAD.t - 6} y2={H - PAD.b} stroke="#6f6f86" strokeDasharray="3 3" />
                <text x={px + (left ? -4 : 4)} y={PAD.t - 8} textAnchor={left ? "end" : "start"} fontSize={10} fill="#b6b6c7">
                  {m.label}
                </text>
              </g>
            );
          })}
          <path d={d} fill="none" stroke={AXIS_COLOR[kind]} strokeWidth={2} strokeLinejoin="round" opacity={inner === null ? 1 : 0.35} />
          {inner && <path d={inner} fill="none" stroke={AXIS_COLOR[kind]} strokeWidth={2.4} strokeLinejoin="round" />}
        </svg>
        <ChartCursor kind={kind} axis={axis} values={values} motion={motion} name={name} clock={clock} layout={layout} onScrub={onScrub} />
      </div>
      <p className="text-sup text-ink-3">{[AXIS.sign(def, motion), kind === "head" && AXIS.headBase(motion)].filter(Boolean).join(" · ")}</p>
    </figure>
  );
}

// ---------- 지표 줄 ----------

// 장면 버튼 시험(scripts/axis.test.ts)도 이 부품 사용
export function MetricRow({ d, axis, stats, mdc, trial, motion, onSeek }: { d: AxisMetric; axis: AxisResult; stats: Stats | null; mdc: number | null; trial: Trial; motion: MotionType; onSeek: SeekFn }) {
  const value = axis.summary?.[d.key] ?? null;
  // 이벤트가 아닌 순간에 재는 지표의 시각
  const peak = d.at === "peak" && axis.headMaxFrame !== null ? { ms: axis.t[axis.headMaxFrame], name: AXIS.peak } : undefined;
  const fmt = (v: number) => axisValue(v, d);
  const plain = (v: number) => axisValue(v, { ...d, plus: null });
  const status = judgeRange(value, stats);
  const gap = value !== null && stats ? Math.abs(value - stats.med) : null;
  const sign = AXIS.sign(d, motion);
  return (
    <li className="flex flex-col gap-1.5 border-t border-line pt-3 first:border-t-0 first:pt-0" data-metric={d.key}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <span className="min-w-0 text-[13px] text-ink-2">
          {d.label(motion)}
          {sign && <span className="ml-1.5 text-sup text-ink-3">{sign}</span>}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <strong className="font-mono text-[15px] font-semibold tabular-nums text-ink">{value === null ? AXIS.noValue : fmt(value)}</strong>
          {peak && <span className="text-sup text-ink-3">{relTime(peak.ms, motion)}</span>}
          {value !== null && <EvidenceBadge kind="계산" />}
        </span>
      </div>
      {value !== null && stats && (
        <>
          <div className="w-full max-w-[360px] [&_svg]:h-auto [&_svg]:w-full">
            <RangeBar value={value} stats={stats} width={300} format={fmt} />
          </div>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sup text-ink-3">
            {status && <StatusMark status={status} labels={AXIS.status} />}
            <span>{AXIS.range(fmt(stats.med), fmt(stats.p10), fmt(stats.p90))}</span>
            <EvidenceBadge kind="계산" />
          </p>
          {mdc !== null && gap !== null && <p className="text-sup text-ink-3">{AXIS.noise(plain(gap), plain(mdc), gap < mdc)}</p>}
        </>
      )}
      <SceneButton trial={trial} event={d.at === "peak" ? null : AXIS_EVENTS[motion][d.at]} at={peak} view={d.view} onSeek={onSeek} className="self-start" />
    </li>
  );
}

// ---------- 탭 ----------

type Props = {
  trial: Trial;
  axis: AxisResult;
  clock: Clock;
  // 장면 버튼용(카메라도 바꿈)
  onSeek: SeekFn;
  // 곡선 끌기용(카메라 · 스크롤 그대로)
  onScrub: (ms: number) => void;
};
type RefState = Loaded<"axis", AxisRef> | null;

// 기준표 상태를 받아 그리는 몸체. 상태별 렌더 시험(scripts/axis.test.ts)도 이 부품 사용
export function AxisPanelView({ trial, axis, clock, onSeek, onScrub, refState, onRetry }: Props & { refState: RefState; onRetry: () => void }) {
  const motion = trial.motionType;
  const id = trial.header.id;
  const { summary } = axis;
  const ref = refState?.ok ? refState.value : null;
  const peers = useMemo(() => (ref && summary ? axisStats(ref, motion, id) : null), [ref, summary, motion, id]);
  const marks = useMemo(() => {
    const { foot, end } = AXIS_EVENTS[motion];
    const from = axis.t[chartRange(axis)[0]];
    return [foot, end].flatMap((k) => {
      const ms = trial.header.events_ms[k];
      return Number.isFinite(ms) && ms >= from ? [{ ms, label: EVENT_LABELS[k] }] : [];
    });
  }, [trial, axis, motion]);
  const noHead = axis.headState !== "ok";
  const rows = axisMetrics(motion).filter((d) => !(noHead && d.key.startsWith("head")));
  const headChart = !noHead && summary !== null;

  const defOf = (k: AxisMetric["key"]) => rows.find((d) => d.key === k);
  const level = defOf("tiltEnd");
  const levelStats = peers?.stats.tiltEnd;
  // 투수는 곡선이 좌우 이동이라 앞뒤 이동 크기를, 타자는 가장 멀어진 거리를 글로 알림
  const head = defOf(motion === "pitch" ? "headX" : "headMax");
  const headStats = head && peers?.stats[head.key];

  return (
    <div className="flex flex-col gap-5">
      <SectionHead title={AXIS.title} hint={AXIS.hint} level={4} />
      {axis.issue && <EmptyState title={AXIS.eventsTitle} detail={AXIS.eventsDetail(axis.issue, motion)} />}
      <AxisChart kind="hip" axis={axis} motion={motion} marks={marks} clock={clock} onScrub={onScrub} />
      {headChart && <AxisChart kind="head" axis={axis} motion={motion} marks={marks} clock={clock} onScrub={onScrub} />}
      {noHead && !axis.issue && <EmptyState title={AXIS.headOffTitle} detail={AXIS.headOff(axis, motion)} />}

      {summary && (
        <section className="flex flex-col gap-3" aria-label={AXIS.rowsTitle}>
          <SectionHead title={AXIS.rowsTitle} hint={peers ? AXIS.rowsHint(motion, peers.athletes, peers.headAthletes) : undefined} level={4} />
          {!refState && <LoadingState label={AXIS.loading} />}
          {refState && !refState.ok && (
            <ErrorState
              title={AXIS.errorTitle}
              detail={AXIS.errorDetail}
              action={
                <button type="button" className="btn btn-s btn-sm" onClick={onRetry}>
                  {COPY.retry}
                </button>
              }
            />
          )}
          <ul className="flex flex-col gap-3">
            {rows.map((d) => (
              <MetricRow
                key={d.key}
                d={d}
                axis={axis}
                stats={peers?.stats[d.key] ?? null}
                mdc={ref?.mdc95[motion][d.key] ?? null}
                trial={trial}
                motion={motion}
                onSeek={onSeek}
              />
            ))}
          </ul>
        </section>
      )}

      <section className="flex flex-col gap-2 border-t border-line pt-3 text-sup text-ink-3" aria-label={AXIS.notesTitle}>
        <h4 className="text-h4 text-ink">{AXIS.notesTitle}</h4>
        <p>
          {AXIS.noteLevel}
          {level && levelStats && (
            <>
              {" "}
              {AXIS.noteLevelStat(motion, axisValue(levelStats.med, level), axisValue(levelStats.p10, level), axisValue(levelStats.p90, level))} <EvidenceBadge kind="계산" />
            </>
          )}
        </p>
        {headChart && (
          <p>
            {AXIS.noteHead(motion)}
            {head && headStats && (
              <>
                {" "}
                {AXIS.noteHeadStat(motion, axisValue(headStats.med, head))} <EvidenceBadge kind="계산" />
              </>
            )}
          </p>
        )}
        {summary && <p>{AXIS.noiseHint}</p>}
        <p>{AXIS.noteReference}</p>
      </section>
    </div>
  );
}

export default memo(function AxisPanel(props: Props) {
  const [refState, setRef] = useState<RefState>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => startLoad("axis", loadAxisRef, setRef), [attempt]);
  return (
    <AxisPanelView
      {...props}
      refState={refState}
      onRetry={() => {
        setRef(null);
        setAttempt((n) => n + 1);
      }}
    />
  );
});
