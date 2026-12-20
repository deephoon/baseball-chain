"use client";

// 점검해 볼 부분 Top 3(엔진 rankCues · cueCopy). 값 · 측정 선수 중 위치(빠른 쪽 방향) · 경향 문장 · 장면 이동

import { memo } from "react";
import type { CueItem } from "@/lib/coach";
import type { Trial } from "@/lib/trial";
import type { Stats } from "@/lib/obp";
import { Badge, EmptyState, EvidenceBadge } from "../ui";
import { COPY } from "./copy";
import { emptyKind, fmtValue, rankText, viewFor } from "./model";
import { DirRangeBar, SceneButton, SectionHead, TierBadge, type SeekFn } from "./parts";

export const CueList = memo(function CueList({
  cues,
  phaseOf,
  statsOf,
  nValues,
  outcomeName,
  trial,
  onSeek,
}: {
  cues: CueItem[];
  phaseOf: (code: string) => string;
  statsOf: (code: string) => Stats | null;
  // 값이 있는 통과 지표 수(0이면 긍정 빈 상태 대신 값 없음 안내)
  nValues: number;
  outcomeName: string;
  trial: Trial;
  onSeek: SeekFn;
}) {
  const empty = emptyKind(cues.length, nValues);
  return (
    <section aria-labelledby="coach-cues-title" className="card card-p flex flex-col gap-4 max-tablet:p-4">
      <SectionHead id="coach-cues-title" title={COPY.cuesTitle(cues.length)} hint={COPY.cuesHint(outcomeName)} />
      {empty === "noValues" ? (
        <EmptyState title={COPY.noCueValues} detail={COPY.noCueValuesDetail} />
      ) : empty === "positive" ? (
        <EmptyState title={COPY.positiveTitle} detail={COPY.positiveDetail} className="border-gold/30" />
      ) : (
        <ol className="flex flex-col gap-3">
          {cues.map((c, i) => (
            <li key={c.code} className="card-inset grid gap-4 p-4 @2xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] @2xl:gap-6">
              <div className="flex min-w-0 flex-col gap-2">
                <div className="flex items-start gap-3">
                  <span className="mt-0.5 font-mono text-[13px] font-bold text-gold tabular-nums" aria-hidden="true">
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <div className="min-w-0">
                    <h4 className="text-h4 text-ink">
                      <span className="sr-only">{i + 1}순위 </span>
                      {c.copy.title}
                    </h4>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      <EvidenceBadge kind={c.evidence} />
                      <Badge>{c.part}</Badge>
                      <Badge>{phaseOf(c.code)}</Badge>
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1 pl-8">
                  <span className="font-mono text-[22px] font-bold tabular-nums text-ink">{fmtValue(c.value, c.unit)}</span>
                  <span className="text-[13px] font-semibold text-range-out">{COPY.rankLine(c.percentile)}</span>
                </div>
                <p className="pl-8 text-[13px] leading-[1.6] text-ink-2">{c.copy.trend}</p>
                <div className="flex flex-wrap gap-1.5 pl-8">
                  <TierBadge tier={c.tier} />
                  {c.copy.within && <Badge tone="ok">{COPY.within}</Badge>}
                </div>
              </div>
              <div className="flex min-w-0 flex-col gap-2.5 pl-8 @2xl:border-l @2xl:border-line @2xl:pl-6">
                <DirRangeBar value={c.value} stats={statsOf(c.code)} dir={c.dir} format={(v) => fmtValue(v, c.unit)} />
                <p className="text-sup text-ink-3">
                  {COPY.refLine(fmtValue(c.target, c.unit))}
                  <span className="sr-only">, 지금 {rankText(c.percentile)}</span>
                </p>
                <SceneButton trial={trial} event={c.event} view={viewFor(c)} onSeek={onSeek} className="self-start" />
              </div>
            </li>
          ))}
        </ol>
      )}
      {cues[0] && <p className="text-sup text-ink-3">{cues[0].copy.tail}</p>}
    </section>
  );
});
