"use client";

// 타격: 타구가 만들어지는 과정. 배트 속도 → 타구 속도 기울기(설명용) + 추정 발사각(통과 모델만)과 그 구성

import { memo } from "react";
import type { BattedResult } from "@/lib/coach";
import { formatSpeed, mphToKmh, unitLabel } from "@/lib/units";
import { TermTip } from "../overlays";
import { Speed, useSpeedUnit } from "../Speed";
import type { Evidence } from "@/lib/glossary";
import { Badge, EvidenceBadge, cx } from "../ui";
import { COPY } from "./copy";
import type { LaunchParts } from "./model";
import { SectionHead } from "./parts";

// 옆에서 본 그림: 지면 기준선, 배트 진입 방향(점선), 추정 발사각 화살표(금색)와 각도 호
function LaunchFigure({ attack, launch }: { attack: number; launch: number }) {
  const W = 320;
  const H = 168;
  const cx0 = 120;
  const cy0 = 112;
  const rad = (d: number) => (d * Math.PI) / 180;
  const clampDeg = (d: number) => Math.max(-40, Math.min(60, d));
  const la = clampDeg(launch);
  const aa = clampDeg(attack);
  // 배트는 왼쪽 아래에서 접촉점으로 들어옴, 공은 접촉점에서 오른쪽 위로 떠남
  const bx = cx0 - Math.cos(rad(aa)) * 100;
  const by = cy0 + Math.sin(rad(aa)) * 100;
  const lx = cx0 + Math.cos(rad(la)) * 170;
  const ly = cy0 - Math.sin(rad(la)) * 170;
  const arcR = 54;
  const ax = cx0 + Math.cos(rad(la)) * arcR;
  const ay = cy0 - Math.sin(rad(la)) * arcR;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full max-w-[420px]" role="img" aria-label={COPY.laFigure(attack, launch)}>
      <defs>
        <marker id="coach-la-head" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0 0L10 5L0 10Z" fill="var(--brand-gold)" />
        </marker>
      </defs>
      <line x1={12} y1={cy0} x2={W - 12} y2={cy0} stroke="#262636" strokeWidth={1} />
      <line x1={12} y1={H - 14} x2={W - 12} y2={H - 14} stroke="#343445" strokeWidth={2} strokeLinecap="round" />
      {/* 배트 진입 */}
      <line x1={bx} y1={by} x2={cx0} y2={cy0} stroke="var(--text-secondary)" strokeWidth={2.5} strokeDasharray="5 4" strokeLinecap="round" />
      <text x={bx} y={Math.min(H - 20, by + 14)} fill="var(--text-secondary)" fontSize="13" textAnchor="start">
        {COPY.laFigureBat} {attack.toFixed(1)}°
      </text>
      {/* 발사각 호 + 화살표 */}
      <path
        d={`M ${cx0 + arcR} ${cy0} A ${arcR} ${arcR} 0 0 ${la >= 0 ? 0 : 1} ${ax} ${ay}`}
        fill="none"
        stroke="var(--brand-gold)"
        strokeOpacity={0.5}
        strokeWidth={1.5}
      />
      <line x1={cx0} y1={cy0} x2={lx} y2={ly} stroke="var(--brand-gold)" strokeWidth={2.5} markerEnd="url(#coach-la-head)" strokeLinecap="round" />
      <text x={Math.min(W - 8, lx)} y={Math.max(14, ly - 8)} fill="var(--brand-gold)" fontSize="14" fontWeight={700} textAnchor="end">
        {COPY.laFigureBall} {launch.toFixed(1)}°
      </text>
      <circle cx={cx0} cy={cy0} r={6} fill="#f0f0f5" stroke="var(--bg-surface)" strokeWidth={2} />
    </svg>
  );
}

// 식 한 줄: 이름 · 설명 · 값(부호) · 0° 기준 막대
function Term({ label, detail, value, lo, hi, strong = false, sign = true }: { label: string; detail?: string; value: number; lo: number; hi: number; strong?: boolean; sign?: boolean }) {
  const x = (v: number) => `${((v - lo) / (hi - lo || 1)) * 100}%`;
  const a = Math.min(0, value);
  const b = Math.max(0, value);
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_4.25rem] items-center gap-x-3 gap-y-1 @md:grid-cols-[minmax(7.5rem,0.9fr)_minmax(5rem,1fr)_4.25rem]">
      <div className="min-w-0">
        <p className={cx("text-[13px]", strong ? "font-semibold text-ink" : "text-ink-2")}>{label}</p>
        {detail && <p className="text-[11px] text-ink-3">{detail}</p>}
      </div>
      <span className="relative order-last col-span-2 h-2 rounded-full bg-raised @md:order-none @md:col-span-1" aria-hidden="true">
        <span className="absolute top-0 bottom-0 w-px bg-ink-3" style={{ left: x(0) }} />
        <span className={cx("absolute inset-y-0 rounded-full", strong ? "bg-gold" : "bg-ink-2")} style={{ left: x(a), width: `calc(${x(b)} - ${x(a)})` }} />
      </span>
      <span className={cx("text-right font-mono tabular-nums", strong ? "text-[16px] font-bold text-gold" : "text-[13px] text-ink")}>
        {sign && value > 0 ? "+" : ""}
        {value.toFixed(1)}°
      </span>
    </div>
  );
}

export const BattedBall = memo(function BattedBall({
  result,
  parts,
  batSpeedMph,
  batSpeedEvidence,
  machineMph,
}: {
  result: BattedResult | null;
  parts: LaunchParts | null;
  batSpeedMph: number | null;
  // 배트 속도 근거(자료 outcome.evidence, 마커 기반이면 계산)
  batSpeedEvidence: Evidence;
  // 머신 공 속도(자료 batted.machine_mph)
  machineMph: number | null;
}) {
  const unit = useSpeedUnit();
  const u = unitLabel(unit);
  const ball = machineMph !== null ? formatSpeed(mphToKmh(machineMph), unit) : null;
  const terms = parts ? [parts.intercept, parts.attack.part, parts.depth.part] : [];
  // 막대 축: 0과 누적값 · 각 몫을 모두 담는 범위
  const lo = Math.min(0, ...terms, parts?.total ?? 0) - 2;
  const hi = Math.max(0, ...terms, parts?.total ?? 0) + 2;
  return (
    <section aria-labelledby="coach-process-title" className="card card-p flex flex-col gap-4 max-tablet:p-4">
      <SectionHead id="coach-process-title" title={COPY.swingProcessTitle} hint={COPY.swingProcessHint} />
      <div className="grid gap-3 @2xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
        {/* 배트 속도 → 타구 속도 */}
        <div className="card-inset flex flex-col gap-3 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-lab text-ink-2">{COPY.slopeTitle}</p>
            <span className="flex gap-1.5">
              <EvidenceBadge kind="계산" />
              <Badge>{COPY.explainBadge}</Badge>
            </span>
          </div>
          {batSpeedMph !== null && (
            <div>
              <p className="flex items-center gap-1.5 text-sup text-ink-3">
                {COPY.batSpeedLabel} <EvidenceBadge kind={batSpeedEvidence} />
              </p>
              <p className="mt-0.5 font-mono text-d3 tabular-nums text-ink">
                <Speed kmh={mphToKmh(batSpeedMph)} withUnit={false} />
                <span className="ml-1 text-[13px] font-normal text-ink-3">{u}</span>
              </p>
            </div>
          )}
          {result && (
            <>
              <div className="flex items-center gap-3" aria-hidden="true">
                <span className="rounded-el border border-line-strong px-2.5 py-1 text-[12px] text-ink-2">{COPY.slopeChipBat(u)}</span>
                <span className="h-0.5 flex-1 rounded-full bg-gradient-to-r from-ink-3 to-gold" />
                <span className="rounded-el border border-gold/40 bg-gold/10 px-2.5 py-1 font-mono text-[13px] font-bold text-gold">
                  {COPY.slopeChipBall(result.evSlope.slope, u)}
                </span>
              </div>
              <p className="text-[13px] leading-[1.6] text-ink-2">{COPY.slopeText(result.evSlope.slope, u)}</p>
              <p className="text-sup text-ink-3">
                {COPY.slopeExample(result.evSlope.slope, u)} {COPY.slopeRange(result.evSlope.ci[0], result.evSlope.ci[1])}
              </p>
              {ball && <p className="text-sup text-ink-3">{COPY.slopeNote(ball)}</p>}
            </>
          )}
        </div>

        {/* 추정 발사각 */}
        <div className="card-inset flex flex-col gap-3 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-lab text-ink-2">{COPY.laTitle}</p>
            <EvidenceBadge kind="추정" />
          </div>
          {parts ? (
            <>
              <p className="text-[15px] leading-[1.6] font-semibold text-ink">{COPY.laText(parts.total)}</p>
              <LaunchFigure attack={parts.attack.x} launch={parts.total} />
              <div className="flex flex-col gap-2.5">
                <Term label={COPY.laParts.base} value={parts.intercept} lo={lo} hi={hi} sign={false} />
                <Term
                  label={COPY.laParts.attack}
                  detail={COPY.laAttack(parts.attack.x, parts.attack.coef)}
                  value={parts.attack.part}
                  lo={lo}
                  hi={hi}
                />
                <Term
                  label={COPY.laParts.depth}
                  detail={
                    parts.depth.unit === "fraction"
                      ? COPY.laDepthFraction(parts.depth.x, parts.depth.coef)
                      : COPY.laDepthInch(parts.depth.x, parts.depth.coef)
                  }
                  value={parts.depth.part}
                  lo={lo}
                  hi={hi}
                />
                <div className="border-t border-line pt-2.5">
                  <Term label={COPY.laParts.total} value={parts.total} lo={lo} hi={hi} strong sign={false} />
                </div>
              </div>
              {Math.abs(parts.depth.part) < 0.5 && <p className="text-sup text-ink-3">{COPY.laDepthSmall}</p>}
              <p className="text-sup text-ink-3">
                <TermTip term="attack">{COPY.attackTerm}</TermTip> · {COPY.laModelNote(parts.cvR2, parts.ci[0], parts.ci[1])}
              </p>
            </>
          ) : (
            <p className="text-sup text-ink-3">{COPY.laMissing}</p>
          )}
        </div>
      </div>
    </section>
  );
});
