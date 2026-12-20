"use client";

// 구간 곡선: 이 시행 곡선(lib/coachCurve trialCurve) + 빠른 집단 띠 + 측정 선수 전체 띠, 통과 구간 강조, 지금 장면 표시
// 누르기 · 화살표+Enter → curveIndexToMs → onSeek. 표 보기로 같은 값을 글자로 제공

import { memo, useMemo, useState, type KeyboardEvent, type PointerEvent } from "react";
import { CURVE_POINTS, curveIndexToMs, curveMsToIndex, type CoachData } from "@/lib/coach";
import type { MotionType, Trial } from "@/lib/trial";
import { formatSpeed, mphToKmh } from "@/lib/units";
import { useSpeedUnit } from "../Speed";
import { EmptyState, EvidenceBadge, TableRegion, evidenceOf, cx } from "../ui";
import { COPY } from "./copy";
import {
  bandPath,
  channelEvidenceKey,
  curveChoices,
  curveDomain,
  fmtValue,
  linePath,
  markLabels,
  niceTicks,
  parseFastRule,
  pointLabel,
  windowGap,
  type CurveChoice,
} from "./model";
import { SectionHead, useWidth, type SeekFn } from "./parts";

const H = 236;
const PAD = { l: 48, r: 14, t: 30, b: 14 };
const C = {
  all: "rgba(141,141,162,0.16)",
  allLine: "rgba(141,141,162,0.7)",
  fast: "rgba(246,196,69,0.17)",
  fastLine: "#f6c445",
  trial: "#f0f0f5",
  window: "rgba(215,25,47,0.11)",
  now: "var(--brand-primary)",
};

const tickText = (v: number, step: number) => (step >= 1 ? Math.round(v).toString() : v.toFixed(step >= 0.1 ? 1 : 2));

function inWindow(ch: CurveChoice["ch"], i: number) {
  return ch.windows.some(([a, b]) => i >= a && i <= b);
}

function Plot({
  sel,
  motion,
  nowIdx,
  onPick,
}: {
  sel: CurveChoice;
  motion: MotionType;
  nowIdx: number | null;
  onPick: (idx: number) => void;
}) {
  const [boxRef, width] = useWidth<HTMLDivElement>();
  const [cursor, setCursor] = useState<number | null>(null);
  const { ch, curve } = sel;
  const N = curve.length;
  const nPh = Math.round(N / CURVE_POINTS);
  const W = Math.max(width, 260);
  const [lo, hi] = curveDomain(curve, ch);
  const x = (i: number) => PAD.l + (i / (N - 1)) * (W - PAD.l - PAD.r);
  const y = (v: number) => PAD.t + (1 - (v - lo) / (hi - lo)) * (H - PAD.t - PAD.b);
  const ticks = niceTicks(lo, hi, 4);
  const step = ticks.length > 1 ? ticks[1] - ticks[0] : 1;
  const marks = markLabels(motion, W < 440);
  const fmt = (v: number | null) => (v === null || !Number.isFinite(v) ? "—" : fmtValue(v, ch.unit));

  const idxAt = (clientX: number, el: Element) => {
    const r = el.getBoundingClientRect();
    const f = (clientX - r.left - PAD.l) / (r.width - PAD.l - PAD.r);
    return Math.max(0, Math.min(N - 1, Math.round(f * (N - 1))));
  };
  const onMove = (e: PointerEvent<SVGSVGElement>) => setCursor(idxAt(e.clientX, e.currentTarget));
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const cur = cursor ?? nowIdx ?? 0;
    const big = e.shiftKey ? 10 : 1;
    const moves: Record<string, number> = { ArrowRight: big, ArrowUp: big, ArrowLeft: -big, ArrowDown: -big, PageUp: 10, PageDown: -10 };
    let next: number | null = null;
    if (e.key in moves) next = cur + moves[e.key];
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = N - 1;
    else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      e.stopPropagation();
      onPick(cur);
      return;
    }
    if (next === null) return;
    e.preventDefault();
    e.stopPropagation();
    setCursor(Math.max(0, Math.min(N - 1, next)));
  };

  const c = cursor;
  // 풍선: 커서 오른쪽(오른쪽 반이면 왼쪽)에 띄워 곡선을 가리지 않게 함
  const tipLeft = c === null ? 0 : x(c) > W / 2 ? Math.max(0, x(c) - 12 - 196) : Math.min(W - 196, x(c) + 12);
  const valueText = (i: number) =>
    `${pointLabel(i, motion)}: ${COPY.tipTrial} ${fmt(curve[i])}, ${COPY.tipFast} ${fmt(ch.fast.mean[i])}, ${COPY.tipAll} ${fmt(ch.all.mean[i])}`;

  return (
    <div ref={boxRef} className="relative w-full">
      {width > 0 && (
        <div
          role="slider"
          tabIndex={0}
          aria-label={COPY.chartAria(ch.name)}
          aria-valuemin={0}
          aria-valuemax={N - 1}
          aria-valuenow={c ?? nowIdx ?? 0}
          aria-valuetext={valueText(c ?? nowIdx ?? 0)}
          onKeyDown={onKey}
          onFocus={() => setCursor((v) => v ?? nowIdx ?? 0)}
          onBlur={() => setCursor(null)}
          className="rounded-el focus-visible:outline-offset-4"
        >
          <svg
            width={W}
            height={H}
            viewBox={`0 0 ${W} ${H}`}
            className="block cursor-crosshair touch-pan-y select-none"
            aria-hidden="true"
            onPointerMove={onMove}
            onPointerLeave={() => setCursor(null)}
            onClick={(e) => onPick(idxAt(e.clientX, e.currentTarget))}
          >
            {/* 통과 구간 */}
            {ch.windows.map(([a, b]) => (
              <g key={`${a}-${b}`}>
                <rect x={x(a)} y={PAD.t} width={Math.max(2, x(b) - x(a))} height={H - PAD.t - PAD.b} fill={C.window} />
                <rect x={x(a)} y={H - PAD.b - 3} width={Math.max(2, x(b) - x(a))} height={3} rx={1.5} fill="var(--brand-primary)" />
              </g>
            ))}
            {/* 가로 눈금 */}
            {ticks.map((t) => (
              <g key={t}>
                <line x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} stroke={t === 0 ? "#3a3a4e" : "rgba(255,255,255,0.05)"} strokeWidth={1} />
                <text x={PAD.l - 8} y={y(t) + 3.5} textAnchor="end" fontSize={10} fill="var(--text-tertiary)" fontFamily="var(--font-mono)">
                  {tickText(t, step)}
                </text>
              </g>
            ))}
            {/* 국면 경계 · 이벤트 이름 */}
            {marks.map((m, k) => {
              const i = Math.min(k * CURVE_POINTS, N - 1);
              const anchor = k === 0 ? "start" : k === marks.length - 1 ? "end" : "middle";
              return (
                <g key={m}>
                  {k > 0 && k < nPh && <line x1={x(i)} x2={x(i)} y1={PAD.t - 4} y2={H - PAD.b} stroke="#3a3a4e" strokeWidth={1} />}
                  <text x={x(i)} y={PAD.t - 12} textAnchor={anchor} fontSize={10.5} fill="var(--text-secondary)">
                    {m}
                  </text>
                </g>
              );
            })}
            {/* 띠: 전체 → 빠른 집단 */}
            <path d={bandPath(ch.all.mean, ch.all.sd, x, y)} fill={C.all} />
            <path d={linePath(ch.all.mean, x, y)} fill="none" stroke={C.allLine} strokeWidth={1} />
            <path d={bandPath(ch.fast.mean, ch.fast.sd, x, y)} fill={C.fast} />
            <path d={linePath(ch.fast.mean, x, y)} fill="none" stroke={C.fastLine} strokeWidth={1.5} strokeOpacity={0.9} />
            {/* 이 시행: 바탕색 테두리로 띠와 떼어 봄 */}
            <path d={linePath(curve, x, y)} fill="none" stroke="var(--bg-surface)" strokeWidth={5} strokeLinejoin="round" />
            <path d={linePath(curve, x, y)} fill="none" stroke={C.trial} strokeWidth={2} strokeLinejoin="round" />
            {/* 지금 장면 */}
            {nowIdx !== null && (
              <g>
                <line x1={x(nowIdx)} x2={x(nowIdx)} y1={PAD.t - 4} y2={H - PAD.b} stroke={C.now} strokeWidth={1.5} />
                {Number.isFinite(curve[nowIdx]) && <circle cx={x(nowIdx)} cy={y(curve[nowIdx])} r={4.5} fill={C.now} stroke="var(--bg-surface)" strokeWidth={2} />}
              </g>
            )}
            {/* 커서 */}
            {c !== null && (
              <g pointerEvents="none">
                <line x1={x(c)} x2={x(c)} y1={PAD.t - 4} y2={H - PAD.b} stroke="#8d8da2" strokeWidth={1} />
                {ch.all.mean[c] !== null && <circle cx={x(c)} cy={y(ch.all.mean[c]!)} r={3} fill="#8d8da2" stroke="var(--bg-surface)" strokeWidth={2} />}
                {ch.fast.mean[c] !== null && <circle cx={x(c)} cy={y(ch.fast.mean[c]!)} r={3.5} fill={C.fastLine} stroke="var(--bg-surface)" strokeWidth={2} />}
                {Number.isFinite(curve[c]) && <circle cx={x(c)} cy={y(curve[c])} r={4} fill={C.trial} stroke="var(--bg-surface)" strokeWidth={2} />}
              </g>
            )}
          </svg>
        </div>
      )}
      {c !== null && (
        <div
          className="pointer-events-none absolute z-10 w-[196px] rounded-[10px] border border-line-strong bg-raised px-3 py-2 text-[12px] shadow-pop"
          style={{ left: tipLeft, top: PAD.t }}
          aria-hidden="true"
        >
          <p className="mb-1 text-[11px] text-ink-3">{pointLabel(c, motion)}</p>
          {[
            [COPY.tipTrial, curve[c], C.trial],
            [COPY.tipFast, ch.fast.mean[c], C.fastLine],
            [COPY.tipAll, ch.all.mean[c], "#8d8da2"],
          ].map(([k, v, col]) => (
            <p key={k as string} className="flex items-center justify-between gap-3">
              <span className="inline-flex items-center gap-1.5 text-ink-2">
                <span className="inline-block size-2 rounded-full" style={{ background: col as string }} />
                {k as string}
              </span>
              <span className="font-mono tabular-nums text-ink">{fmt(v as number | null)}</span>
            </p>
          ))}
        </div>
      )}
    </div>
  );
}

function Legend() {
  const item = "inline-flex items-center gap-1.5";
  return (
    <p className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sup text-ink-2">
      <span className={item}>
        <span className="inline-block h-0.5 w-4 rounded-full bg-ink" aria-hidden="true" />
        {COPY.legend.trial}
      </span>
      <span className={item}>
        <span className="inline-block h-2.5 w-4 rounded-[3px] border-y-[1.5px] border-gold/80 bg-gold/20" aria-hidden="true" />
        {COPY.legend.fast}
      </span>
      <span className={item}>
        <span className="inline-block h-2.5 w-4 rounded-[3px] bg-[rgba(141,141,162,0.3)]" aria-hidden="true" />
        {COPY.legend.all}
      </span>
      <span className={item}>
        <span className="inline-block h-2.5 w-4 rounded-[3px] border-b-[3px] border-brand bg-brand/15" aria-hidden="true" />
        {COPY.legend.window}
      </span>
      <span className={item}>
        <span className="inline-block h-3 w-0.5 rounded-full bg-brand" aria-hidden="true" />
        {COPY.legend.now}
      </span>
    </p>
  );
}

export const CurveChart = memo(function CurveChart({
  data,
  trial,
  motion,
  currentMs,
  onSeek,
  outcomeName,
}: {
  data: CoachData;
  trial: Trial;
  motion: MotionType;
  currentMs: number;
  onSeek: SeekFn;
  outcomeName: string;
}) {
  const unit = useSpeedUnit();
  const choices = useMemo(() => curveChoices(data, trial, motion), [data, trial, motion]);
  const [code, setCode] = useState<string | null>(null);
  const [table, setTable] = useState(false);
  const sel = choices.find((c) => c.ch.code === code) ?? choices[0] ?? null;

  if (!sel) {
    return (
      <div className="flex flex-col gap-4">
        <SectionHead title={COPY.curveTitle} hint={COPY.curveHint} />
        <EmptyState title={COPY.curveEmpty} detail={COPY.curveEmptyDetail} />
      </div>
    );
  }

  const { ch, curve } = sel;
  const nowIdx = Number.isFinite(currentMs) ? curveMsToIndex(trial, currentMs, motion) : null;
  const pick = (idx: number) => {
    const ms = curveIndexToMs(trial, idx, motion);
    if (ms !== null) onSeek(ms, { pause: true });
  };
  const gap = windowGap(curve, ch);
  const rule = parseFastRule(data.curves.fast_rule);
  const evidence = evidenceOf(trial.header.evidence?.[channelEvidenceKey(ch.code)]) ?? "계산";
  const withWin = choices.filter((c) => c.ch.windows.length);
  const without = choices.filter((c) => !c.ch.windows.length);
  const fmt = (v: number | null) => (v === null || !Number.isFinite(v) ? "—" : fmtValue(v, ch.unit));
  // 표 보기: 국면마다 0 · 25 · 50 · 75 · 100%(둘째 국면부터 0%는 앞 국면 100%와 같은 시각이라 뺌)
  const rows = Array.from({ length: Math.round(curve.length / CURVE_POINTS) }, (_, k) =>
    [0, 25, 50, 75, 100].filter((p) => k === 0 || p > 0).map((p) => k * CURVE_POINTS + p),
  ).flat();

  return (
    <div className="flex flex-col gap-4">
      <SectionHead
        title={COPY.curveTitle}
        hint={COPY.curveHint}
        right={
          <button type="button" className="btn btn-s btn-sm" onClick={() => setTable((v) => !v)} aria-pressed={table}>
            {table ? COPY.showChart : COPY.showTable}
          </button>
        }
      />
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <label htmlFor="coach-curve-channel" className="text-lab text-ink-2">
          {COPY.channel}
        </label>
        <select id="coach-curve-channel" className="select min-w-0 max-w-full flex-1 @md:max-w-[22rem]" value={ch.code} onChange={(e) => setCode(e.target.value)}>
          {withWin.length > 0 && (
            <optgroup label={COPY.channelWindows}>
              {withWin.map((c) => (
                <option key={c.ch.code} value={c.ch.code}>
                  {c.ch.name}
                </option>
              ))}
            </optgroup>
          )}
          {without.length > 0 && (
            <optgroup label={COPY.channelOthers}>
              {without.map((c) => (
                <option key={c.ch.code} value={c.ch.code}>
                  {c.ch.name}
                </option>
              ))}
            </optgroup>
          )}
        </select>
        <EvidenceBadge kind={evidence} />
        <span className="font-mono text-sup text-ink-3">{ch.unit}</span>
      </div>

      <figure className="flex flex-col gap-3">
        {table ? (
          <TableRegion label={`${ch.name} ${COPY.showTable}`}>
            <table className="tbl tbl-responsive">
              <thead>
                <tr>
                  {COPY.curveCols.map((h, i) => (
                    <th key={h} scope="col" className={i >= 1 && i <= 3 ? "ra" : undefined}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((i) => (
                  <tr key={i} className={cx(nowIdx === i && "selected")}>
                    <td data-label={COPY.curveCols[0]}>{pointLabel(i, motion)}</td>
                    <td data-label={COPY.curveCols[1]} className="ra font-mono tabular-nums">
                      {fmt(curve[i])}
                    </td>
                    <td data-label={COPY.curveCols[2]} className="ra font-mono tabular-nums text-ink-2">
                      {fmt(ch.fast.mean[i])}
                    </td>
                    <td data-label={COPY.curveCols[3]} className="ra font-mono tabular-nums text-ink-2">
                      {fmt(ch.all.mean[i])}
                    </td>
                    <td data-label={COPY.curveCols[4]}>{inWindow(ch, i) ? COPY.yes : "—"}</td>
                    <td data-label={COPY.curveCols[5]}>
                      <button type="button" className="btn btn-g btn-sm" onClick={() => pick(i)}>
                        {COPY.seekHere}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableRegion>
        ) : (
          <>
            <Legend />
            <Plot key={ch.code} sel={sel} motion={motion} nowIdx={nowIdx} onPick={pick} />
          </>
        )}
        <figcaption className="flex flex-col gap-1 text-sup text-ink-3">
          <span className={cx(gap && "text-[13px] text-ink-2")}>{gap ? COPY.gap(fmt(Math.abs(gap.diff)), gap.diff > 0) : COPY.noWindow}</span>
          <span>{rule ? COPY.fastRule(outcomeName, rule.n, formatSpeed(mphToKmh(rule.mph), unit)) : data.curves.fast_rule}</span>
        </figcaption>
      </figure>
    </div>
  );
});
