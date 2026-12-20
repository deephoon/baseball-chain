"use client";

// (a) 동작: 측정 선수 대비 낮은 항목(통과 지표 중 중앙값보다 빠른 선수 경향 반대쪽, 엔진 rankCues 전체)
// (b) 코스: 자세로 코스 약점을 맞힐 근거 없음 + 내 기록 지도(/report) + 타자면 HitTrax 존별 집단 요약

import Link from "next/link";
import { memo } from "react";
import type { Batted, CueItem } from "@/lib/coach";
import type { MotionType, Trial } from "@/lib/trial";
import { mphToKmh } from "@/lib/units";
import { Speed } from "../Speed";
import type { Evidence } from "@/lib/glossary";
import { Badge, EmptyState, EvidenceBadge, TableRegion, buttonClass, cx } from "../ui";
import { COPY, COURSE } from "./copy";
import { emptyKind, fmtValue, viewFor, zoneRows } from "./model";
import { SceneButton, SectionHead, TierBadge, type SeekFn } from "./parts";

// 0~100 위치 막대(빠른 쪽 방향). 왼쪽 = 빠른 선수 경향 반대쪽
function PctBar({ p, label }: { p: number; label: string }) {
  return (
    <span role="img" aria-label={label} className="relative block h-1.5 w-full min-w-20 rounded-full bg-raised">
      <span className="absolute inset-y-0 left-1/2 w-px bg-ink-3" />
      <span className="absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface bg-range-out" style={{ left: `${Math.max(2, p)}%` }} />
    </span>
  );
}

// 존 표 열별 근거: 타구 속도 · 발사각 = HitTrax 실측, 어택 앵글 = 배트 마커 계산(pipeline/coach/catalog.py evidence_of)
const ZONE_EVIDENCE: (Evidence | null)[] = [null, null, "실측", "실측", "계산"];

export const LowItems = memo(function LowItems({
  items,
  nPass,
  trial,
  motion,
  batted,
  onSeek,
}: {
  items: CueItem[];
  // 값이 있는 통과 지표 수
  nPass: number;
  trial: Trial;
  motion: MotionType;
  batted: Batted | undefined;
  onSeek: SeekFn;
}) {
  const zones = zoneRows(batted);
  const empty = emptyKind(items.length, nPass);
  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby="coach-low-title" className="flex flex-col gap-3">
        <SectionHead id="coach-low-title" title={COPY.lowTitle} hint={nPass > 0 ? COPY.lowHint(items.length, nPass) : undefined} />
        {empty === "noValues" ? (
          <EmptyState title={COPY.noCueValues} detail={COPY.noCueValuesDetail} />
        ) : empty === "positive" ? (
          <EmptyState title={COPY.positiveTitle} detail={COPY.positiveDetail} className="border-gold/30" />
        ) : (
          <ul className="flex flex-col divide-y divide-line rounded-el border border-line">
            <li className="hidden px-3.5 pt-2.5 pb-1.5 text-[11px] text-ink-3 @2xl:grid @2xl:grid-cols-[minmax(0,1.3fr)_minmax(8rem,1fr)_12.5rem] @2xl:gap-x-4" aria-hidden="true">
              <span />
              <span className="flex justify-between">
                <span>{COPY.stripAxis[0]}</span>
                <span className="text-gold">{COPY.stripAxis[2]} →</span>
              </span>
              <span />
            </li>
            {items.map((c) => (
              <li key={c.code} className="grid items-center gap-x-4 gap-y-2 px-3.5 py-3 @2xl:grid-cols-[minmax(0,1.3fr)_minmax(8rem,1fr)_12.5rem]">
                <div className="min-w-0">
                  <p className="text-h4 text-ink">{c.name}</p>
                  <p className="mt-1 flex flex-wrap items-center gap-1.5">
                    <span className="font-mono text-[13px] tabular-nums text-ink">{fmtValue(c.value, c.unit)}</span>
                    <span className="text-[12px] font-semibold text-range-out">{COPY.rankLine(c.percentile)}</span>
                    <EvidenceBadge kind={c.evidence} />
                    <TierBadge tier={c.tier} />
                    <Badge>{c.part}</Badge>
                  </p>
                </div>
                <PctBar p={c.percentile} label={COPY.rankLine(c.percentile)} />
                <SceneButton trial={trial} event={c.event} view={viewFor(c)} onSeek={onSeek} className="justify-self-start @2xl:justify-self-end" />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="coach-course-title" className="flex flex-col gap-3">
        <SectionHead id="coach-course-title" title={COURSE.title} hint={COURSE.body(motion)} />
        <Link href="/report" className={cx(buttonClass({ variant: "secondary", size: "md" }), "self-start")}>
          {COURSE.reportLink}
        </Link>
        {motion === "swing" && zones.length > 0 && (
          <div className="flex flex-col gap-2">
            <SectionHead level={4} title={COURSE.zoneTitle} hint={COURSE.zoneHint} />
            <TableRegion label={COURSE.zoneTitle} className="rounded-el border border-line">
              <table className="tbl tbl-responsive">
                <thead>
                  <tr>
                    {COURSE.zoneCols.map((h, i) => (
                      <th key={h} scope="col" className={i > 0 ? "ra" : undefined}>
                        <span className="inline-flex items-center gap-1.5">
                          {h}
                          {ZONE_EVIDENCE[i] && <EvidenceBadge kind={ZONE_EVIDENCE[i]} />}
                        </span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {zones.map((z) => (
                    <tr key={z.zone}>
                      <td data-label={COURSE.zoneCols[0]} className="font-mono font-semibold text-ink">
                        {z.zone}
                      </td>
                      <td data-label={COURSE.zoneCols[1]} className="ra">
                        <span className="inline-flex items-center gap-1.5">
                          {z.low ? <Badge tone="out">{COURSE.lowSample}</Badge> : z.few && <Badge>{COURSE.few}</Badge>}
                          <span className="font-mono tabular-nums">{z.n}</span>
                        </span>
                      </td>
                      <td data-label={COURSE.zoneCols[2]} className="ra font-mono tabular-nums">
                        {z.low ? "—" : <Speed kmh={mphToKmh(z.ev_median)} />}
                      </td>
                      <td data-label={COURSE.zoneCols[3]} className="ra font-mono tabular-nums">
                        {z.low ? "—" : fmtValue(z.la_median, "deg")}
                      </td>
                      <td data-label={COURSE.zoneCols[4]} className="ra font-mono tabular-nums">
                        {z.low ? "—" : fmtValue(z.attack_median, "deg")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableRegion>
          </div>
        )}
      </section>
    </div>
  );
});
