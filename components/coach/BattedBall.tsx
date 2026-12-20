"use client";

// 타격: 타구가 만들어지는 과정. 배트 속도와 타구 속도의 방향 · 표본(설명용, 연관 등급 · 증가량 숫자 없음) + 이 스윙 어택 앵글 · 접촉 깊이와 발사각 관계 방향
// 발사각 모델 계수 · 절편 · 예측 발사각은 화면에 안 냄(R-10, REPORT.md에만)

import { memo } from "react";
import { formatValue, type BattedResult } from "@/lib/coach";
import { formatSpeed, mphToKmh, unitLabel } from "@/lib/units";
import { TermTip } from "../overlays";
import { Speed, useSpeedUnit } from "../Speed";
import type { Evidence } from "@/lib/glossary";
import { Badge, EvidenceBadge } from "../ui";
import { COPY } from "./copy";
import type { LaunchInputs } from "./model";
import { SectionHead } from "./parts";

// 발사각 카드 방향 문장. 사유가 있으면 사유(모델 미통과 · 이 스윙 입력 없음), 고른 모델 계수가 0이면 방향 없음
const laLine = (i: LaunchInputs) =>
  i.reason === "input" ? COPY.laNoInput : i.reason === "model" ? COPY.laDir(0) : i.dir === 0 ? COPY.laFlat : COPY.laDir(i.dir);

export const BattedBall = memo(function BattedBall({
  result,
  inputs,
  batSpeedMph,
  batSpeedEvidence,
  machineMph,
}: {
  result: BattedResult | null;
  inputs: LaunchInputs | null;
  batSpeedMph: number | null;
  // 배트 속도 근거(자료 outcome.evidence, 마커 기반이면 계산)
  batSpeedEvidence: Evidence;
  // 머신 공 속도(자료 batted.machine_mph)
  machineMph: number | null;
}) {
  const unit = useSpeedUnit();
  const u = unitLabel(unit);
  const ball = machineMph !== null ? formatSpeed(mphToKmh(machineMph), unit) : null;
  return (
    <section aria-labelledby="coach-process-title" className="card card-p flex flex-col gap-4 max-tablet:p-4">
      <SectionHead id="coach-process-title" title={COPY.swingProcessTitle} hint={COPY.swingProcessHint} />
      <div className="grid gap-3 @2xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
        {/* 배트 속도 → 타구 속도 */}
        <div className="card-inset flex flex-col gap-3 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-lab text-ink-2">{COPY.slopeTitle}</p>
            {/* 설명용 배지는 표본 문구(아래)와 함께만 */}
            {result && (
              <span className="flex gap-1.5">
                <EvidenceBadge kind="계산" />
                <Badge>{COPY.explainBadge}</Badge>
              </span>
            )}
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
              <p className="text-[13px] leading-[1.6] text-ink-2">{COPY.slopeText(result.evSlope)}</p>
              <p className="text-sup text-ink-3">{COPY.slopeSample(result.evSlope.n_athletes, result.evSlope.n)}</p>
              {ball && <p className="text-sup text-ink-3">{COPY.slopeNote(ball)}</p>}
            </>
          )}
        </div>

        {/* 어택 앵글과 발사각 */}
        <div className="card-inset flex flex-col gap-3 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-lab text-ink-2">{COPY.laTitle}</p>
            {inputs && <Badge>{COPY.explainBadge}</Badge>}
          </div>
          {inputs ? (
            <>
              <ul className="flex flex-col gap-1.5">
                <li className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-ink-2">
                  <TermTip term="attack">{COPY.laAttack}</TermTip>
                  <span className="font-mono text-[15px] tabular-nums text-ink">{formatValue(inputs.attack, "deg")}</span>
                  <EvidenceBadge kind="계산" />
                </li>
                {inputs.depth && (
                  <li className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-ink-2">
                    {COPY.laDepth}
                    <span className="font-mono text-[15px] tabular-nums text-ink">{formatValue(inputs.depth.x, inputs.depth.unit)}</span>
                    {/* HitTrax poi_z(인치)는 장비 측정값, 키 대비 비율은 마커로 계산한 값 */}
                    <EvidenceBadge kind={inputs.depth.unit === "in" ? "실측" : "계산"} />
                  </li>
                )}
              </ul>
              <p className="text-[13px] leading-[1.6] text-ink-2">{laLine(inputs)}</p>
              {/* 표본 = 이 카드가 쓰는 발사각 모델의 측정 선수 수 · 스윙 수 */}
              <p className="text-sup text-ink-3">{COPY.slopeSample(inputs.sample.n_athletes, inputs.sample.n)}</p>
            </>
          ) : (
            <p className="text-sup text-ink-3">{COPY.laMissing}</p>
          )}
        </div>
      </div>
    </section>
  );
});
