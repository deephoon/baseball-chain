"use client";

// 재현성: 통과 지표마다 같은 선수 안 변동(consistency ICC · SEM · MDC95)과 빠른 − 느린 시행 차이(fast_vs_slow)를 쉬운 말로
// 근거 라벨: 지표 값 옆은 그 지표의 근거, 재현성 수치 칸은 "계산"(같은 선수 시행끼리 계산한 값)

import { memo } from "react";
import type { CoachData } from "@/lib/coach";
import { fixedNum } from "@/lib/units";
import { EmptyState, EvidenceBadge, cx } from "../ui";
import { COPY } from "./copy";
import { fmtPlusMinus, fmtValue, repeatability, type Position } from "./model";
import { SectionHead } from "./parts";

// 4칸 막대: 채운 칸 수 = 일정한 정도(글자로도 함께 표시)
function Meter({ level }: { level: 0 | 1 | 2 | 3 }) {
  return (
    <span className="inline-flex items-end gap-0.5" aria-hidden="true">
      {[0, 1, 2, 3].map((i) => (
        <span key={i} className={cx("w-1.5 rounded-[2px]", i <= level ? "bg-ink-2" : "bg-raised")} style={{ height: 6 + i * 3 }} />
      ))}
    </span>
  );
}

export const Repeatability = memo(function Repeatability({ positions, data }: { positions: Position[]; data: CoachData }) {
  return (
    <div className="flex flex-col gap-4">
      <SectionHead title={COPY.repeatTitle} hint={COPY.repeatHint} />
      {positions.length === 0 ? (
        <EmptyState title={COPY.noCueValues} detail={COPY.noCueValuesDetail} />
      ) : (
        <ul className="flex flex-col divide-y divide-line rounded-el border border-line">
          {positions.map((p) => {
            const r = repeatability(data, p.code);
            return (
              <li key={p.code} className="grid gap-x-4 gap-y-1.5 px-3.5 py-3 @2xl:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
                <div className="min-w-0">
                  <p className="text-h4 text-ink">{p.name}</p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-1.5">
                    <span className="font-mono text-[12px] tabular-nums text-ink-3">{fmtValue(p.value, p.unit)}</span>
                    <EvidenceBadge kind={p.evidence} />
                  </p>
                </div>
                <div className="flex min-w-0 flex-col gap-1 text-[13px] text-ink-2">
                  {/* 이 칸 수치(ICC · 같은 날 · MDC95 · 빠른−느린)는 측정 선수 시행에서 계산한 값이라 칸마다 "계산" 라벨(R-01) */}
                  <p className="flex flex-wrap items-center gap-2">
                    {r.level !== null && (
                      <>
                        <Meter level={r.level} />
                        <span className="font-semibold text-ink">{COPY.repeatLevels[r.level]}</span>
                        {r.icc !== null && <span className="font-mono text-[11px] text-ink-3">ICC {fixedNum(r.icc, 2)}</span>}
                      </>
                    )}
                    <EvidenceBadge kind="계산" />
                  </p>
                  <p className="text-sup text-ink-3">{r.sameDay !== null ? COPY.sameDay(fmtPlusMinus(r.sameDay, p.unit)) : COPY.repeatNoCv}</p>
                  {r.mdc95 !== null && <p className="text-sup text-ink-3">{COPY.mdc95(fmtValue(r.mdc95, p.unit))}</p>}
                  {r.fvs && (
                    <p className="text-sup text-ink-3">
                      {r.fvs.clear ? COPY.fvsClear(fmtValue(Math.abs(r.fvs.diff), p.unit), r.fvs.diff > 0) : COPY.fvsUnclear}
                    </p>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <p className="text-sup text-ink-3">{COPY.repeatNote}</p>
    </div>
  );
});
