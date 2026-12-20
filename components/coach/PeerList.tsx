"use client";

// 비슷한 체격 · 동작에서 선수 평균 결과가 더 높은 선수(엔진 peersFor, 최대 3명)와 차이가 큰 통과 지표 3개
// 결과는 선수 평균끼리(내 평균 → 상대 평균), 지표는 이 기록 · 상대 기록끼리 나란히 표시
// 엔진 diffs는 숫자 · 단위 · 근거만. 문장은 여기서 만듦(속도는 단위 설정을 따름)
// 3D 파일이 없는 기록(샘플 전용 모드)은 링크 대신 "3D 없음"

import { memo } from "react";
import type { CoachData, PeerItem } from "@/lib/coach";
import { levelLabel } from "@/lib/obp";
import { canOpenTrial } from "@/lib/trial";
import { formatSpeed, mphToKmh } from "@/lib/units";
import { Speed, useSpeedUnit } from "../Speed";
import { Badge, ButtonLink, EmptyState, EvidenceBadge } from "../ui";
import { COPY } from "./copy";
import { fmtValue } from "./model";
import { SectionHead } from "./parts";

export const PeerList = memo(function PeerList({ peers, data }: { peers: PeerItem[]; data: CoachData }) {
  const o = data.outcome;
  const unit = useSpeedUnit();
  const speed = (mph: number) => formatSpeed(mphToKmh(mph), unit);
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
                    <EvidenceBadge kind={data.outcome.evidence} />
                    {level && <Badge>{levelLabel(level)}</Badge>}
                  </p>
                  <p className="font-mono text-[22px] font-bold tabular-nums text-ink">
                    <Speed kmh={mphToKmh(p.outcome)} />
                  </p>
                  <p className="font-mono text-[11px] tabular-nums text-ink-3">{COPY.peerOutcome(speed(p.mineOutcome), speed(p.outcome))}</p>
                  <p className="text-[11px] text-ink-3">{COPY.peerDist(p.dist)}</p>
                </div>
                <ul className="flex flex-col gap-2.5 border-t border-line pt-3">
                  {p.diffs.map((d) => (
                    <li key={d.code} className="flex flex-col gap-0.5">
                      <p className="text-[13px] leading-[1.55] text-ink-2">{COPY.peerDiff(d.name, fmtValue(Math.abs(d.diff), d.unit), d.diff > 0)}</p>
                      <p className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] tabular-nums text-ink-3">
                        {COPY.peerPair(fmtValue(d.mine, d.unit), fmtValue(d.theirs, d.unit))}
                        <EvidenceBadge kind={d.evidence} />
                      </p>
                    </li>
                  ))}
                </ul>
                {canOpenTrial(p.trial) ? (
                  <ButtonLink href={`/trial/${encodeURIComponent(p.trial)}`} size="sm" className="mt-auto self-start">
                    {COPY.peerOpen}
                  </ButtonLink>
                ) : (
                  <span className="mt-auto text-sup text-ink-3" title={COPY.peerNo3dHint}>
                    {COPY.peerNo3d}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
});
