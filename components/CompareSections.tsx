"use client";

// 동작 비교 화면 아래 구역: 요약 카드 4 · 부위별 최고 속도 시점 · 핵심 지표별 기준 위치(표)
// 값은 chain-ref(손 최고 속도 = 0 ms) + bat-ref. 비교군 통계는 서버(lib/compare.ts buildCompare)에서 받음
// 판정은 색 + 모양 + 글자(StatusMark)

import { memo } from "react";
import { metricParts, type Cue, type MetricRow } from "@/lib/compare";
import { shortId, signedInt, type ObpRow, type RangeStatus } from "@/lib/obp";
import { formatSpeed, type SpeedUnit } from "@/lib/units";
import { CHAIN4, CHAIN4_LABEL } from "@/lib/viz";
import { TermTip } from "./overlays";
import RangeBar from "./RangeBar";
import { TimingAxis, TimingRow } from "./TimingTrack";
import { Badge, Card, EvidenceBadge, StatusMark, TableRegion, cx } from "./ui";

const RANGE_COLOR: Record<RangeStatus, string> = { in: "var(--range-in)", edge: "var(--range-edge)", out: "var(--range-out)" };

// ---------- 요약 카드 4 ----------

export const SummaryCards = memo(function SummaryCards({
  row,
  metrics,
  peerInOrderPct,
  peerPelvis,
  bRow,
  cue,
}: {
  row: ObpRow;
  metrics: MetricRow[];
  peerInOrderPct: number | null;
  peerPelvis: number | null;
  bRow: ObpRow | null;
  cue: Cue;
}) {
  const count = (s: RangeStatus) => metrics.filter((m) => m.status === s).length;
  const counts = { in: count("in"), edge: count("edge"), out: count("out") };
  const missing = metrics.filter((m) => m.status == null).length;
  const dur = Math.abs(Math.round(row.pelvis));
  const durB = bRow ? Math.abs(Math.round(bRow.pelvis)) : null;
  const durPeer = peerPelvis != null ? Math.abs(peerPelvis) : null;

  let durNote = "비교 기준 없음";
  if (durB != null && bRow) durNote = `#${shortId(bRow.id)}(${durB} ms)보다 ${signedInt(dur - durB)} ms`;
  else if (durPeer != null) {
    const d = dur - durPeer;
    durNote = d === 0 ? `비교군 중앙값(${durPeer} ms)과 같아요` : `비교군 중앙값(${durPeer} ms)보다 ${Math.abs(d)} ms ${d > 0 ? "길어요" : "짧아요"}`;
  }

  return (
    <section className="grid grid-cols-4 gap-4 max-desktop:grid-cols-2 max-tablet:grid-cols-1" aria-label="동작 요약">
      <article className="card card-p flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-lab text-ink-2">핵심 지표 {metrics.length}개 분포 요약</span>
          <EvidenceBadge kind="계산" />
        </div>
        <div className="mt-1 flex h-2 gap-1" aria-hidden="true">
          {(["in", "edge", "out"] as const).map((s) =>
            counts[s] ? <span key={s} className="h-2 rounded-[3px]" style={{ flex: counts[s], background: RANGE_COLOR[s] }} /> : null,
          )}
        </div>
        <p className="mt-1 text-sup text-ink-3">
          기준 범위 {counts.in} · 경계 {counts.edge} · 이탈 {counts.out}
          {missing > 0 && ` · 값 없음 ${missing}`}
        </p>
      </article>

      <article className="card card-p flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-lab text-ink-2">힘 전달 순서</span>
          <EvidenceBadge kind="계산" />
        </div>
        <p className={cx("text-h2", row.inOrder ? "text-ink" : "text-range-out")}>{row.inOrder ? "순서 정상" : "순서 역전"}</p>
        <p className="text-sup text-ink-3">
          골반 → 몸통 → 팔 → 손{peerInOrderPct != null && ` · 비교군 중 순서 정상 ${peerInOrderPct}%`}
        </p>
      </article>

      <article className="card card-p flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-lab text-ink-2">골반 → 손 전체 소요 시간</span>
          <EvidenceBadge kind="계산" />
        </div>
        <p className="font-mono text-h2 tabular-nums text-ink">{dur} ms</p>
        <p className="text-sup text-ink-3">{durNote}</p>
      </article>

      <article className={cx("card card-p flex flex-col gap-1.5", cue.alert && "card-alert")}>
        <div className="flex items-center justify-between gap-2">
          <span className="text-lab text-ink-2">코칭 체크포인트</span>
          <Badge tone={cue.alert ? "estimated" : "ok"}>{cue.alert ? "현장 참고" : "안정"}</Badge>
        </div>
        <p className={cx("text-h4", cue.alert ? "text-[#ffd2cc]" : "text-ink")}>{cue.title}</p>
        <p className="text-sup text-ink-2">{cue.fact}</p>
        <p className="text-sup text-ink-3">{cue.guide}</p>
      </article>
    </section>
  );
});

// ---------- 부위별 최고 속도 시점 ----------

export const TimingSection = memo(function TimingSection({
  row,
  unit,
  zeroLabel,
  peerMedian,
  cohortLabel,
  bRow,
}: {
  row: ObpRow;
  unit: SpeedUnit;
  zeroLabel: "릴리스" | "임팩트";
  peerMedian: { pelvis: number; torso: number; arm: number } | null;
  cohortLabel: string;
  bRow: ObpRow | null;
}) {
  return (
    <Card as="section" pad="p" className="flex flex-col gap-4" aria-labelledby="timing-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="timing-title" className="text-h3 text-ink">
            부위별 최고 속도 시점 비교
          </h2>
          <p className="mt-1 text-sup text-ink-3">
            0 ms는 손이 가장 빠른 순간({zeroLabel} 무렵)이에요. 왼쪽에 있을수록 먼저 최고 속도에 도달했어요.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {(Object.keys(CHAIN4) as (keyof typeof CHAIN4)[]).map((k) => (
            <span key={k} className="inline-flex items-center gap-1.5 text-sup text-ink-3">
              <span className="dot" style={{ background: CHAIN4[k] }} aria-hidden="true" />
              {CHAIN4_LABEL[k]}
            </span>
          ))}
          <EvidenceBadge kind="계산" />
        </div>
      </div>
      <div className="flex flex-col gap-3">
        <TimingRow title="선택 동작 A" sub={`#${shortId(row.id)} · ${formatSpeed(row.kmh, unit)}`} chain={row} />
        {bRow ? (
          <TimingRow title="비교 대상 B" sub={`#${shortId(bRow.id)} · ${formatSpeed(bRow.kmh, unit)}`} chain={bRow} />
        ) : peerMedian ? (
          <TimingRow title="비교군 중앙값" sub={cohortLabel} chain={peerMedian} hollow />
        ) : null}
        <TimingAxis zeroLabel={zeroLabel} />
      </div>
    </Card>
  );
});

// ---------- 핵심 지표별 기준 위치 ----------

export const MetricTable = memo(function MetricTable({
  rows,
  unit,
  aId,
  bId,
}: {
  rows: MetricRow[];
  unit: SpeedUnit;
  aId: string;
  bId: string | null;
}) {
  const h2h = bId != null;
  const parts = (m: MetricRow, v: number | null) => (v == null ? null : metricParts(m.def.unit, v, unit));
  const fmt = (m: MetricRow) => (v: number) => {
    const p = metricParts(m.def.unit, v, unit);
    return `${p.num}${p.unit}`;
  };
  return (
    <Card as="section" className="overflow-hidden" aria-labelledby="metrics-title">
      <div className="card-p flex flex-wrap items-start justify-between gap-3 pb-2.5">
        <div>
          <h2 id="metrics-title" className="text-h3 text-ink">
            핵심 지표별 기준 위치
          </h2>
          <p className="mt-1 max-w-[720px] text-sup text-ink-3">
            회색 막대는 비교군 가운데 80%(10~90%), 세로 눈금은 중앙값, 점은 이 동작이에요.{h2h && " 하늘색 마름모는 비교 대상 B예요."} 범위
            이탈이 곧 ‘나쁨’을 뜻하지는 않으며, 먼저 살펴볼 특징을 알려줘요.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <StatusMark status="in" />
          <StatusMark status="edge" />
          <StatusMark status="out" />
        </div>
      </div>
      <TableRegion label="핵심 지표별 위치 비교표">
        <table className="tbl tbl-responsive">
          <caption className="sr-only">핵심 지표별 비교군 기준 위치</caption>
          <thead>
            {h2h ? (
              <tr>
                <th scope="col">지표</th>
                <th scope="col" className="ra">
                  동작 A (#{shortId(aId)})
                </th>
                <th scope="col">분포 위 비교 (● A / ◆ B)</th>
                <th scope="col" className="ra">
                  동작 B (#{shortId(bId)})
                </th>
                <th scope="col" className="ra">
                  차이 (A − B)
                </th>
                <th scope="col">A 판정</th>
              </tr>
            ) : (
              <tr>
                <th scope="col">지표</th>
                <th scope="col" className="ra">
                  선택 동작
                </th>
                <th scope="col">비교군 내 위치 (10~90%)</th>
                <th scope="col" className="ra">
                  중앙값
                </th>
                <th scope="col">10~90% 범위</th>
                <th scope="col">판정</th>
              </tr>
            )}
          </thead>
          <tbody>
            {rows.map((m) => {
              const a = parts(m, m.val);
              const b = parts(m, m.valB);
              const diff = m.val != null && m.valB != null ? m.val - m.valB : null;
              const d = diff == null ? null : metricParts(m.def.unit, diff, unit);
              const diffText = d == null ? "—" : `${m.def.unit !== "ms" && diff! > 0 ? "+" : ""}${d.num}${d.unit}`;
              const med = m.st ? metricParts(m.def.unit, m.st.med, unit) : null;
              const p10 = m.st ? metricParts(m.def.unit, m.st.p10, unit) : null;
              const p90 = m.st ? metricParts(m.def.unit, m.st.p90, unit) : null;
              return (
                <tr key={m.def.key}>
                  <td className="whitespace-normal py-3" data-label="지표">
                    <div className="flex flex-wrap items-center gap-2">
                      {m.def.term ? (
                        <TermTip term={m.def.term} className="text-h4">
                          {m.def.label}
                        </TermTip>
                      ) : (
                        <span className="text-h4 text-ink">{m.def.label}</span>
                      )}
                      <EvidenceBadge kind={m.def.evidence} />
                    </div>
                    <p className="mt-1 text-sup text-ink-3 max-desktop:hidden">{m.def.desc}</p>
                  </td>
                  <td className="ra" data-label={h2h ? "동작 A" : "선택 동작"}>
                    {a ? (
                      <span className="font-mono text-[16px] font-bold tabular-nums text-ink">
                        {a.num}
                        <span className="ml-0.5 text-sup font-normal text-ink-3">{a.unit.trim()}</span>
                      </span>
                    ) : (
                      <span className="text-ink-3">—</span>
                    )}
                  </td>
                  <td data-label={h2h ? "분포 위 비교" : "비교군 내 위치"}>
                    <RangeBar value={m.val} stats={m.st} width={235} valueB={h2h ? m.valB : null} format={fmt(m)} />
                  </td>
                  {h2h ? (
                    <>
                      <td className="ra" data-label="동작 B">
                        {b ? (
                          <span className="font-mono font-semibold tabular-nums text-[#7dd3fc]">
                            {b.num}
                            <span className="ml-0.5 text-sup font-normal">{b.unit.trim()}</span>
                          </span>
                        ) : (
                          <span className="text-ink-3">—</span>
                        )}
                      </td>
                      <td className="ra font-mono tabular-nums text-ink-2" data-label="차이 (A − B)">
                        {diffText}
                      </td>
                    </>
                  ) : (
                    <>
                      <td className="ra font-mono tabular-nums text-ink-2" data-label="중앙값">
                        {med ? `${med.num}${med.unit}` : "—"}
                      </td>
                      <td className="font-mono text-sup tabular-nums text-ink-3" data-label="10~90% 범위">
                        {p10 && p90 ? `${p10.num}~${p90.num}${p90.unit}` : "—"}
                      </td>
                    </>
                  )}
                  <td data-label={h2h ? "A 판정" : "판정"}>{m.status ? <StatusMark status={m.status} /> : <span className="text-sup text-ink-3">값 없음</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableRegion>
    </Card>
  );
});
