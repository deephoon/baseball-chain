"use client";

// 전체 성적표: 이 시행에 값이 있는 모든 지표를 국면별로. 값 · 측정 선수 중 위치(범위 막대) · 백분위 · 근거 · 연관
// 표 폭 760px 미만이면 .tbl-responsive가 카드 목록으로 바꿈

import { memo, useState } from "react";
import RangeBar from "../RangeBar";
import { Badge, Chip, EmptyState, EvidenceBadge, TableRegion, cx } from "../ui";
import { COPY } from "./copy";
import { fmtValue, type ScoreGroup, type ScoreRow } from "./model";
import { SectionHead } from "./parts";

function Assoc({ r }: { r: ScoreRow }) {
  // 설명용은 그 지표 표본(측정 선수 수 · 시행 수)과 함께
  if (r.explainOnly && r.pass)
    return (
      <span className="inline-flex flex-wrap items-center gap-x-1.5">
        <Badge>{COPY.explainBadge}</Badge>
        <span className="text-[11px] text-ink-3">{COPY.rowSample(r.motion, r.sample.nAthletes, r.sample.n)}</span>
      </span>
    );
  if (r.pass) return <Badge tone="brand">{COPY.scorePass(r.m.assoc!.tier)}</Badge>;
  if (r.m.candidate) return <span className="text-sup text-ink-3">{COPY.scoreFail}</span>;
  return <span className="text-sup text-ink-3">{COPY.scoreRef}</span>;
}

export const Scorecard = memo(function Scorecard({ groups }: { groups: ScoreGroup[] }) {
  const [onlyPass, setOnlyPass] = useState(false);
  const total = groups.reduce((n, g) => n + g.rows.length, 0);
  const shown = groups.map((g) => ({ ...g, rows: onlyPass ? g.rows.filter((r) => r.pass) : g.rows })).filter((g) => g.rows.length);
  return (
    <div className="flex flex-col gap-4">
      <SectionHead
        title={COPY.scoreTitle}
        hint={COPY.scoreHint(total)}
        right={
          <div role="group" aria-label={COPY.scoreTitle} className="flex gap-1.5">
            <Chip pressed={!onlyPass} neutral onClick={() => setOnlyPass(false)}>
              {COPY.scoreFilter.all}
            </Chip>
            <Chip pressed={onlyPass} onClick={() => setOnlyPass(true)}>
              {COPY.scoreFilter.pass}
            </Chip>
          </div>
        }
      />
      <p className="text-sup text-ink-3">{COPY.scoreLegend}</p>
      {shown.length === 0 && <EmptyState title={COPY.scoreEmpty} />}
      {shown.map((g) => (
        <section key={g.phase} aria-label={g.phase} className="flex flex-col gap-2">
          <h4 className="flex items-center gap-2 text-h4 text-ink">
            <span className="inline-block h-3.5 w-1 rounded-full bg-brand" aria-hidden="true" />
            {g.phase}
            <span className="font-mono text-sup font-normal text-ink-3">{g.rows.length}</span>
          </h4>
          <TableRegion label={`${COPY.scoreTitle} · ${g.phase}`} className="rounded-card border border-line">
            <table className="tbl tbl-responsive table-fixed">
              {/* 국면마다 표가 나뉘어도 열 폭이 같게 고정 */}
              <colgroup>
                <col />
                <col className="w-[120px]" />
                <col className="w-[176px]" />
                <col className="w-[76px]" />
                <col className="w-[72px]" />
                <col className="w-[128px]" />
              </colgroup>
              <thead>
                <tr>
                  {COPY.scoreCols.map((h, i) => (
                    <th key={h} scope="col" className={i === 1 || i === 3 ? "ra" : undefined}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {g.rows.map((r) => (
                  <tr key={r.m.code} className={cx(r.pass && !r.explainOnly && "selected")}>
                    <td data-label={COPY.scoreCols[0]} className="py-2.5 whitespace-normal">
                      <span className="block max-w-[26ch] text-[13px] font-semibold text-ink">{r.m.name}</span>
                      <span className="text-[11px] text-ink-3">{r.m.part}</span>
                    </td>
                    <td data-label={COPY.scoreCols[1]} className="ra font-mono text-[14px] font-semibold tabular-nums text-ink">
                      {fmtValue(r.value, r.m.unit)}
                    </td>
                    <td data-label={COPY.scoreCols[2]}>
                      <span className="block w-[150px] [&_svg]:h-auto [&_svg]:w-full">
                        <RangeBar value={r.value} stats={r.stats} width={150} format={(v) => fmtValue(v, r.m.unit)} />
                      </span>
                    </td>
                    <td data-label={COPY.scoreCols[3]} className="ra font-mono tabular-nums text-ink-2">
                      {r.percentile === null ? "—" : Math.round(r.percentile)}
                    </td>
                    <td data-label={COPY.scoreCols[4]}>
                      <EvidenceBadge kind={r.m.evidence} />
                    </td>
                    <td data-label={COPY.scoreCols[5]}>
                      <Assoc r={r} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableRegion>
        </section>
      ))}
    </div>
  );
});
