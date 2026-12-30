"use client";

// 동작 비교 화면 아래 구역: 요약 카드 3 · 부위별 최고 속도 시점 · 핵심 지표별 기준 위치(표)
// 값은 chain-ref(손 최고 속도 = 0 ms) + bat-ref. 비교군 통계는 서버(lib/compare.ts buildCompare)에서 받음
// 판정은 색 + 모양 + 글자(StatusMark)

import { memo } from "react";
import { metricParts, zeroShiftNote, type MetricRow } from "@/lib/compare";
import { shortId, signedInt, type ObpRow, type RangeStatus } from "@/lib/obp";
import { formatSpeed, type SpeedUnit } from "@/lib/units";
import { CHAIN4, CHAIN4_LABEL, type ChainMotion } from "@/lib/viz";
import { TermTip } from "./overlays";
import RangeBar from "./RangeBar";
import { TimingAxis, TimingRow } from "./TimingTrack";
import { EvidenceBadge, Fold, StatusMark, TableRegion, cx } from "./ui";

const RANGE_COLOR: Record<RangeStatus, string> = { in: "var(--range-in)", edge: "var(--range-edge)", out: "var(--range-out)" };

// ---------- 요약 한 줄(3칸) ----------

export const SummaryCards = memo(function SummaryCards({
  row,
  metrics,
  peerInOrderPct,
  peerPelvis,
  bRow,
}: {
  row: ObpRow;
  metrics: MetricRow[];
  peerInOrderPct: number | null;
  peerPelvis: number | null;
  bRow: ObpRow | null;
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
    <section className="grid grid-cols-3 gap-x-14 gap-y-9 py-8 max-tablet:grid-cols-1" aria-label="동작 요약">
      <article className="flex flex-col gap-2">
        <div className="flex items-center gap-3">
          <span className="text-[13px] text-ink-3">핵심 지표 {metrics.length}개 요약</span>
          <EvidenceBadge kind="계산" />
        </div>
        <p className="text-d3 text-ink">
          {counts.in}개 <span className="text-[15px] tracking-normal text-ink-3">기준 범위 안</span>
        </p>
        <div className="flex h-0.5 max-w-[240px] gap-1" aria-hidden="true">
          {(["in", "edge", "out"] as const).map((s) =>
            counts[s] ? <span key={s} className="h-0.5" style={{ flex: counts[s], background: RANGE_COLOR[s] }} /> : null,
          )}
        </div>
        <p className="text-sup text-ink-3">
          경계 {counts.edge} · 범위 밖 {counts.out}
          {missing > 0 && ` · 값 없음 ${missing}`}
        </p>
      </article>

      <article className="flex flex-col gap-2">
        <div className="flex items-center gap-3">
          <span className="text-[13px] text-ink-3">힘 전달 순서</span>
          <EvidenceBadge kind="계산" />
        </div>
        <p className={cx("text-d3", row.inOrder ? "text-ink" : "text-range-out")}>{row.inOrder ? "순서대로" : "순서 어긋남"}</p>
        <p className="text-sup text-ink-3">
          골반, 몸통, 팔 순서를 봐요.{peerInOrderPct != null && ` 비교군에서는 ${peerInOrderPct}%가 순서대로예요.`}
        </p>
      </article>

      <article className="flex flex-col gap-2">
        <div className="flex items-center gap-3">
          <span className="text-[13px] text-ink-3">골반에서 손까지 걸린 시간</span>
          <EvidenceBadge kind="계산" />
        </div>
        <p className="font-mono text-d3 tabular-nums text-ink">{dur} ms</p>
        <p className="text-sup text-ink-3">{durNote}</p>
      </article>

    </section>
  );
});

// ---------- 부위별 최고 속도 시점 ----------

// 접힌 제목 옆 한 줄: 손 최고 속도(0 ms)와 견준 골반 · 몸통 · 팔의 시각
function timingAnswer(row: ObpRow): string {
  const parts = (["pelvis", "torso", "arm"] as const).map((k) => {
    const ms = Math.round(row[k]);
    // 세 이름 모두 받침으로 끝나 조사는 "은"
    const name = `${CHAIN4_LABEL[k]}은`;
    return ms === 0 ? `${name} 같은 순간` : `${name} ${Math.abs(ms)} ms ${ms < 0 ? "먼저" : "늦게"}`;
  });
  return `손과 비교하면 ${parts.join(", ")} 최고 속도에 도달했어요.`;
}

export const TimingSection = memo(function TimingSection({
  row,
  unit,
  zeroLabel,
  zeroOffset,
  peerMedian,
  cohortLabel,
  bRow,
  motion,
}: {
  row: ObpRow;
  unit: SpeedUnit;
  zeroLabel: "릴리스" | "임팩트";
  // 이 기록 손 최고 속도의 기록 시각(ms). 위 회전 속도 그래프 기준과의 차이 안내용
  zeroOffset: number;
  peerMedian: { pelvis: number; torso: number; arm: number } | null;
  cohortLabel: string;
  bRow: ObpRow | null;
  // 시간 축 고르기(lib/viz.ts CHAIN_AXIS)
  motion: ChainMotion;
}) {
  return (
    <Fold id="timing-title" title="부위별 최고 속도 시점" answer={timingAnswer(row)}>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sup text-ink-3">
            여기서는 손 최고 속도 = 0 ms예요. 왼쪽에 있을수록 먼저 최고 속도에 도달했어요.
          </p>
          <p className="mt-0.5 text-sup text-ink-3">{zeroShiftNote(zeroOffset, zeroLabel)}</p>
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
        <TimingRow title="선택 동작 A" sub={`#${shortId(row.id)} · ${formatSpeed(row.kmh, unit)}`} chain={row} motion={motion} />
        {bRow ? (
          <TimingRow title="비교 대상 B" sub={`#${shortId(bRow.id)} · ${formatSpeed(bRow.kmh, unit)}`} chain={bRow} motion={motion} />
        ) : peerMedian ? (
          <TimingRow title="비교군 중앙값" sub={cohortLabel} chain={peerMedian} motion={motion} hollow />
        ) : null}
        <TimingAxis motion={motion} />
      </div>
    </Fold>
  );
});

// ---------- 핵심 지표별 기준 위치 ----------

// 3D 옆 데이터 패널 "핵심 지표" 탭: 핵심 지표 표(MetricTable)의 좁은 폭 목록판. 값 · 비교군 범위 막대 · 판정
// 비교 대상 B가 있으면 막대에 B 마름모도. 전체 열(중앙값 · 10~90% · 차이)은 아래 MetricTable에서
export const MetricList = memo(function MetricList({ rows, unit, cohortLabel, h2h }: { rows: MetricRow[]; unit: SpeedUnit; cohortLabel: string; h2h: boolean }) {
  const fmt = (m: MetricRow) => (v: number) => {
    const p = metricParts(m.def.unit, v, unit);
    return `${p.num}${p.unit}`;
  };
  return (
    <div className="flex flex-col gap-3">
      <div>
        <h3 className="text-h4 text-ink">핵심 지표 위치</h3>
        <p className="mt-1 text-sup text-ink-3">
          {cohortLabel ? `${cohortLabel} 비교군의 ` : "비교군의 "}10~90%(옅은 막대) · 중앙값(세로 눈금) 위에 이 동작(점)을 놓았어요.{h2h && " 하늘색 마름모는 비교 대상 B예요."} ms 지표는 손 최고 속도 = 0 ms 기준이에요. 전체 표는 아래에 있어요.
        </p>
      </div>
      <ul className="flex flex-col divide-y divide-line border-y border-line">
        {rows.map((m) => {
          const a = m.val == null ? null : metricParts(m.def.unit, m.val, unit);
          return (
            <li key={m.def.key} className="flex flex-col gap-1.5 py-3">
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <span className="inline-flex min-w-0 items-center gap-1.5">
                  <span className="text-[13px] font-semibold text-ink">{m.def.label}</span>
                  <EvidenceBadge kind={m.def.evidence} />
                </span>
                <span className="inline-flex items-center gap-2">
                  <span className="font-mono text-[14px] font-bold tabular-nums text-ink">{a ? `${a.num}${a.unit}` : "—"}</span>
                  {m.status ? <StatusMark status={m.status} /> : <span className="text-sup text-ink-3">값 없음</span>}
                </span>
              </div>
              <div className="w-full max-w-[320px] [&_svg]:h-auto [&_svg]:w-full">
                <RangeBar value={m.val} stats={m.st} width={300} valueB={h2h ? m.valB : null} format={fmt(m)} />
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
});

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
  const away = rows.filter((m) => m.status === "out").map((m) => m.def.label);
  const parts = (m: MetricRow, v: number | null) => (v == null ? null : metricParts(m.def.unit, v, unit));
  const fmt = (m: MetricRow) => (v: number) => {
    const p = metricParts(m.def.unit, v, unit);
    return `${p.num}${p.unit}`;
  };
  return (
    <Fold id="metrics-title" title="핵심 지표 위치" answer={away.length ? `기준 범위를 벗어난 지표: ${away.join(", ")}. 나쁘다는 뜻이 아니라 먼저 살펴볼 곳이에요.` : "값이 있는 지표가 모두 기준 범위와 그 경계 안에 있어요."}>
      <div className="flex flex-wrap items-start justify-between gap-3 pb-4">
        <div>
          <p className="max-w-[720px] text-sup text-ink-3">
            회색 막대는 비교군 가운데 80%(10~90%), 세로 눈금은 중앙값, 점은 이 동작이에요. ms 지표는 손 최고 속도 = 0 ms 기준이에요.{h2h && " 하늘색 마름모는 비교 대상 B예요."} 범위 밖이라고 나쁘다는 뜻은 아니에요. 먼저 살펴볼 곳을 알려 줄 뿐이에요.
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
          <caption className="sr-only">핵심 지표별 비교군 안 위치</caption>
          <thead>
            {h2h ? (
              <tr>
                <th scope="col">지표</th>
                <th scope="col" className="ra">
                  동작 A (#{shortId(aId)})
                </th>
                <th scope="col">분포에서 본 위치 (● A / ◆ B)</th>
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
                <th scope="col">비교군 안 위치 (10~90%)</th>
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
                        {a.unit.startsWith(" ") && " "}
                        <span className="text-sup font-normal text-ink-3">{a.unit.trim()}</span>
                      </span>
                    ) : (
                      <span className="text-ink-3">—</span>
                    )}
                  </td>
                  <td data-label={h2h ? "분포에서 본 위치" : "비교군 안 위치"}>
                    <RangeBar value={m.val} stats={m.st} width={235} valueB={h2h ? m.valB : null} format={fmt(m)} />
                  </td>
                  {h2h ? (
                    <>
                      <td className="ra" data-label="동작 B">
                        {b ? (
                          <span className="font-mono font-semibold tabular-nums text-[#7dd3fc]">
                            {b.num}
                            {b.unit.startsWith(" ") && " "}
                            <span className="text-sup font-normal">{b.unit.trim()}</span>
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
    </Fold>
  );
});
