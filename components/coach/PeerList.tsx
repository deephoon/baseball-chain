"use client";

// 비슷한 체격 · 동작에서 결과가 더 높은 선수(엔진 peersFor, 최대 3명)와 차이가 큰 통과 지표 3개
// 엔진 diffs[].text는 mph를 그대로 담아 쓰지 않고, 같은 값으로 문장을 다시 만듦(속도는 단위 설정을 따름)

import { memo } from "react";
import type { CoachData, PeerItem } from "@/lib/coach";
import { levelLabel } from "@/lib/obp";
import { mphToKmh } from "@/lib/units";
import { Speed } from "../Speed";
import { Badge, ButtonLink, EmptyState, EvidenceBadge } from "../ui";
import { COPY } from "./copy";
import { fmtValue } from "./model";
import { SectionHead } from "./parts";

export const PeerList = memo(function PeerList({ peers, data }: { peers: PeerItem[]; data: CoachData }) {
  const o = data.outcome;
  return (
    <div className="flex flex-col gap-4">
      <SectionHead title={COPY.peersTitle(o.name)} hint={COPY.peersHint} />
      {peers.length === 0 ? (
        <EmptyState title={COPY.peersEmpty} detail={COPY.peersEmptyDetail} />
      ) : (
        <ul className="grid gap-3 @3xl:grid-cols-3">
          {peers.map((p) => {
            const level = data.trials[p.trial]?.level ?? null;
            return (
              <li key={p.trial} className="card-inset flex min-w-0 flex-col gap-3 p-4">
                <div className="flex flex-col gap-1">
                  <p className="flex flex-wrap items-center gap-1.5 text-sup text-ink-3">
                    {COPY.peerHead(o.name)}
                    <EvidenceBadge kind="실측" />
                    {level && <Badge>{levelLabel(level)}</Badge>}
                  </p>
                  <p className="font-mono text-[22px] font-bold tabular-nums text-ink">
                    <Speed kmh={mphToKmh(p.outcome)} />
                  </p>
                  <p className="text-[11px] text-ink-3">{COPY.peerDist(p.dist)}</p>
                </div>
                <ul className="flex flex-col gap-2.5 border-t border-line pt-3">
                  {p.diffs.map((d) => (
                    <li key={d.code} className="flex flex-col gap-0.5">
                      <p className="text-[13px] leading-[1.55] text-ink-2">{COPY.peerDiff(d.name, fmtValue(Math.abs(d.diff), d.unit), d.diff > 0)}</p>
                      <p className="font-mono text-[11px] tabular-nums text-ink-3">
                        {fmtValue(d.mine, d.unit)} → {fmtValue(d.theirs, d.unit)}
                      </p>
                    </li>
                  ))}
                </ul>
                <ButtonLink href={`/trial/${encodeURIComponent(p.trial)}`} size="sm" className="mt-auto self-start">
                  {COPY.peerOpen}
                </ButtonLink>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
});
