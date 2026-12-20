"use client";

// 근거와 한계 · 기록이 코칭 자료에 없을 때 보이는 측정 선수 기준값

import { memo } from "react";
import type { CoachData } from "@/lib/coach";
import type { MotionType } from "@/lib/trial";
import { formatSpeed, mphToKmh } from "@/lib/units";
import { useSpeedUnit } from "../Speed";
import { EmptyState, EvidenceBadge, TableRegion } from "../ui";
import { COPY } from "./copy";
import { fmtValue, referenceRows } from "./model";
import { SectionHead } from "./parts";

export const Limits = memo(function Limits({ data, motion }: { data: CoachData; motion: MotionType }) {
  const unit = useSpeedUnit();
  const lv = data.meta.levels;
  const total = Object.values(lv).reduce((n, l) => n + l.n, 0);
  const college = lv.college && total > 0 ? Math.round((lv.college.n / total) * 100) : null;
  const lines = COPY.limits({
    motion,
    outcome: data.outcome.name,
    nAthletes: data.n_athletes,
    nTrials: data.n_trials,
    college,
    license: data.license,
    ball: motion === "swing" && data.batted ? formatSpeed(mphToKmh(data.batted.machine_mph), unit) : null,
  });
  // 타격: 타구 패널에서 뺀 기울기 · 발사각 계수를 통계 값으로(해석 주의와 함께, R-10)
  const b = motion === "swing" ? data.batted : undefined;
  if (b) {
    const ev = b.ev_slope;
    lines.push(COPY.limitsSlope({ slope: ev.slope, ci: ev.ci, within: ev.within_slope, withinCi: ev.within_ci }));
    if (b.la_model.pass) lines.push(COPY.limitsLa(COPY.laModelName.hittrax, b.la_model.coef));
    if (b.la_model_mocap?.pass) lines.push(COPY.limitsLa(COPY.laModelName.mocap, b.la_model_mocap.coef));
  }
  return (
    <details className="group card">
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-5 py-3 max-tablet:px-4 [&::-webkit-details-marker]:hidden">
        <span className="flex items-center gap-2">
          <span className="text-h4 text-ink">{COPY.limitsTitle}</span>
          <span className="badge b-n">{COPY.assocBadge}</span>
        </span>
        <svg width="12" height="12" viewBox="0 0 10 10" className="text-ink-3 transition-transform duration-150 group-open:rotate-180" aria-hidden="true">
          <path d="M1 3L5 7L9 3" fill="none" stroke="currentColor" strokeWidth="1.6" />
        </svg>
      </summary>
      <ul className="flex list-disc flex-col gap-2 border-t border-line px-5 py-4 pl-9 text-[13px] leading-[1.65] text-ink-2 marker:text-ink-3 max-tablet:px-4 max-tablet:pl-8">
        {lines.map((l) => (
          <li key={l} className="max-w-[72ch]">
            {l}
          </li>
        ))}
      </ul>
    </details>
  );
});

// 기록이 코칭 자료에 없을 때: 이유 + 통과 지표별 측정 선수 기준값(중앙값 · 빠른 쪽 상위 25% 선)
export const MissingTrial = memo(function MissingTrial({ data, motion }: { data: CoachData; motion: MotionType }) {
  const rows = referenceRows(data);
  return (
    <div className="flex flex-col gap-4">
      <EmptyState title={COPY.missingTitle} detail={COPY.missingDetail(motion)} />
      <section aria-labelledby="coach-ref-title" className="card card-p flex flex-col gap-3 max-tablet:p-4">
        <SectionHead id="coach-ref-title" title={COPY.referenceTitle} hint={COPY.referenceHint} right={<EvidenceBadge kind="계산" />} />
        <TableRegion label={COPY.referenceTitle} className="rounded-el border border-line">
          <table className="tbl tbl-responsive">
            <thead>
              <tr>
                {COPY.referenceCols.map((h, i) => (
                  <th key={h} scope="col" className={i === 1 || i === 2 ? "ra" : undefined}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map(({ m, dir, med, top }) => (
                <tr key={m.code}>
                  <td data-label={COPY.referenceCols[0]} className="py-2.5 whitespace-normal">
                    <span className="block text-[13px] font-semibold text-ink">{m.name}</span>
                    <span className="text-[11px] text-ink-3">
                      {m.part} · {m.phase}
                    </span>
                  </td>
                  <td data-label={COPY.referenceCols[1]} className="ra font-mono tabular-nums">
                    {fmtValue(med, m.unit)}
                  </td>
                  <td data-label={COPY.referenceCols[2]} className="ra font-mono tabular-nums text-gold">
                    {fmtValue(top, m.unit)}
                  </td>
                  <td data-label={COPY.referenceCols[3]} className="text-ink-2">
                    {COPY.dirWord(dir)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableRegion>
      </section>
    </div>
  );
});
