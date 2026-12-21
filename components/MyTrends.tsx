"use client";

// 내 추세 카드(/analyze#records). 내 기록 지표를 날짜별 점 + 세션 평균 선으로 보여 주고, 바뀐 폭이 반복 오차보다 클 때만 "변화"라고 말함
// 세션 묶기 · 변화 판정 규칙은 lib/trend.ts(MDC95 · Newcombe 구간). 문구는 사실만(인과 · 처방 없음)
// 근거 라벨: 영상 지표 = 추정, 장비 · 입력 측정값 = 실측, 기록 집계(비율) = 계산

import { useMemo, useState, useSyncExternalStore } from "react";
import { recordsServerSnapshot, recordsSnapshot, subscribeRecords, type SessionRecord } from "@/lib/session";
import { MIN_REPS, MIN_TRIALS, TREND_METRICS, judgeTrend, trendSessions, type CompareMode, type TrendMetric, type TrendMotion, type TrendSession } from "@/lib/trend";
import { Badge, ButtonLink, Card, EmptyState, EvidenceBadge, Segmented, TableRegion } from "./ui";

const SOURCE_NAME: Record<SessionRecord["source"], string> = { manual: "직접 기록", device: "장비", video: "영상" };
const SWING_NAME: Record<string, string> = { ball: "실타", tee: "티", empty: "빈 스윙" };
// 출처 + 비교 조건(선수 · 스윙 종류 · 자세 모델 · 계산 버전 중 값이 있는 것)
const sourceOf = (s: TrendSession) => {
  const src = s.source === "device" ? (s.device ? `장비 · ${s.device}` : "장비(이름 모름)") : SOURCE_NAME[s.source];
  const c = s.cond;
  return [src, c.label, c.swingKind ? (SWING_NAME[c.swingKind] ?? c.swingKind) : null, c.poseModel, c.algoVersion].filter(Boolean).join(" · ");
};
const STATUS_BADGE = { change: "기준보다 큰 차이", same: "오차 범위 안", short: "판정 보류" } as const;

const fmt = (m: TrendMetric, v: number) => (m.kind === "rate" ? `${Math.round(v * 100)}%` : `${v.toFixed(m.digits)}${m.unit === "°" ? "°" : ` ${m.unit}`}`);
// 세로축 눈금 글자(단위는 그래프 위 글자에 한 번)
const tick = (m: TrendMetric, v: number) => (m.kind === "rate" ? `${Math.round(v * 100)}` : v.toFixed(m.digits));

export default function MyTrends() {
  const records = useSyncExternalStore(subscribeRecords, recordsSnapshot, recordsServerSnapshot);
  const [motion, setMotion] = useState<TrendMotion>("swing");
  const [pick, setPick] = useState<string | null>(null);
  const [mode, setMode] = useState<CompareMode>("prev");
  const [view, setView] = useState<"chart" | "table">("chart");

  // 기록이 있는 지표만 고르게 함
  const available = useMemo(
    () => TREND_METRICS.filter((m) => m.motion === motion).map((m) => ({ m, sessions: trendSessions(records, m) })).filter((x) => x.sessions.length > 0),
    [records, motion],
  );
  const current = available.find((x) => x.m.key === pick) ?? available[0];
  const verdict = useMemo(() => (current ? judgeTrend(current.sessions, current.m, mode) : null), [current, mode]);

  return (
    <Card as="section" pad="p" className="flex flex-col gap-4" aria-labelledby="trends-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-[260px]">
          <h2 id="trends-title" className="text-h3 text-ink">
            내 추세
          </h2>
          <p className="mt-1 text-sup text-ink-3">
            같은 날 · 같은 출처 · 같은 조건(선수 · 스윙 종류 · 자세 모델 · 계산 버전) 기록을 한 세션으로 묶어 날짜별로 보여 줘요. 두 세션 차이가 내 기록의 같은 날 반복 흔들림보다 클 때만 차이가 있다고 말해요.
          </p>
        </div>
        <Segmented
          label="동작"
          value={motion}
          onChange={(v) => {
            setMotion(v);
            setPick(null);
          }}
          options={[
            { value: "swing", label: "타격" },
            { value: "pitch", label: "투구" },
          ]}
        />
      </div>

      {!current || !verdict ? (
        <EmptyState
          title={`아직 ${motion === "swing" ? "타격" : "투구"} 추세를 그릴 기록이 없어요`}
          detail="영상 진단 결과를 저장하거나, 빠른 기록 · 장비 기록 가져오기로 기록을 남기면 날짜별로 쌓여요."
          action={
            <ButtonLink href="/report" size="sm">
              빠른 기록 남기기 →
            </ButtonLink>
          }
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2 text-sup text-ink-3">
            <label className="flex min-w-0 items-center gap-2">
              지표
              <select className="select h-7 min-w-0 max-w-[220px] text-[12px]" value={current.m.key} onChange={(e) => setPick(e.target.value)}>
                {available.map(({ m }) => (
                  <option key={m.key} value={m.key}>
                    {m.label}
                  </option>
                ))}
              </select>
            </label>
            <EvidenceBadge kind={current.m.evidence} />
            <Segmented
              label="비교 기준"
              value={mode}
              onChange={setMode}
              options={[
                { value: "prev", label: "바로 앞 세션" },
                { value: "first", label: "첫 세션" },
              ]}
            />
          </div>

          <div className="card-inset flex flex-col gap-1.5 px-3.5 py-3" role="status">
            <div className="flex flex-wrap items-center gap-2">
              <Badge>{STATUS_BADGE[verdict.status]}</Badge>
              <span className="text-sup text-ink-3">최근 세션 vs {mode === "prev" ? "바로 앞 세션" : "첫 세션"} · 같은 출처 · 조건끼리</span>
            </div>
            <p className="text-body text-ink-2">{verdict.text}</p>
            {current.m.kind === "value" && (
              <p className="text-sup text-ink-3">같은 날 반복 흔들림 기준이라 날마다 달라지는 촬영 조건은 반영하지 않아요.</p>
            )}
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-sup text-ink-3">
              세션 {current.sessions.length}개 · 세로축 {current.m.kind === "rate" ? "%" : current.m.unit}
            </span>
            <Segmented
              label="보기"
              value={view}
              onChange={setView}
              options={[
                { value: "chart", label: "그래프" },
                { value: "table", label: "표" },
              ]}
            />
          </div>
          {view === "chart" ? (
            <div className="w-full max-w-[720px]">
              <Chart sessions={current.sessions} metric={current.m} marked={verdict.status === "short" ? [] : [verdict.latest.key, verdict.base.key]} />
            </div>
          ) : (
            <SessionTable sessions={current.sessions} metric={current.m} />
          )}

          <p className="text-[11px] leading-relaxed text-ink-3">
            {current.m.kind === "rate"
              ? `비율 지표는 두 세션 비율 차이의 95% 범위가 0을 포함하지 않을 때만 차이가 있다고 말해요. 세션마다 ${MIN_TRIALS}개 이상 있어야 판정해요.`
              : `반복 흔들림(MDC)은 내 기록의 같은 날 반복 값이 흩어진 정도(SEM)로 계산해요. MDC = 1.96 × √2 × SEM. 세션마다 ${MIN_REPS}회 이상 있어야 판정해요.`}{" "}
            차이가 있다는 판정은 기록 값이 그렇게 나왔다는 사실만 뜻해요.
          </p>
        </>
      )}
    </Card>
  );
}

// 날짜별 점(반복 하나 = 점 하나, 비율 지표는 세션 비율만) + 같은 출처 · 조건 세션 평균 선. 비교한 두 세션은 테두리 표시
function Chart({ sessions, metric, marked }: { sessions: TrendSession[]; metric: TrendMetric; marked: string[] }) {
  const W = 560,
    H = 220,
    PL = 44,
    PR = 16,
    PT = 16,
    PB = 34;
  const rate = metric.kind === "rate";
  const all = rate ? sessions.map((s) => s.mean) : sessions.flatMap((s) => s.values);
  const lo = rate ? 0 : Math.min(...all);
  const hi = rate ? Math.max(0.05, ...all) : Math.max(...all);
  const pad = rate ? 0 : (hi - lo || 1) * 0.08;
  const y0 = lo - pad,
    y1 = hi + pad;
  const step = sessions.length > 1 ? (W - PL - PR) / (sessions.length - 1) : 0;
  const sx = (i: number) => (sessions.length > 1 ? PL + i * step : (PL + W - PR) / 2);
  const sy = (v: number) => H - PB - ((v - y0) / (y1 - y0 || 1)) * (H - PT - PB);
  const lines = new Map<string, string[]>();
  sessions.forEach((s, i) => {
    // 같은 출처 · 조건 세션끼리 선으로 이음(키에서 날짜를 뺀 부분)
    const k = s.key.slice(s.key.indexOf("|") + 1);
    lines.set(k, [...(lines.get(k) ?? []), `${sx(i)},${sy(s.mean)}`]);
  });
  // 날짜 글자는 세션이 많으면 처음 · 끝만
  const showDate = (i: number) => sessions.length <= 8 || i === 0 || i === sessions.length - 1;
  const label = `${metric.label} 날짜별 기록, 세션 ${sessions.length}개. ${sessions.map((s) => `${s.date} ${sourceOf(s)} 평균 ${fmt(metric, s.mean)}`).join(", ")}`;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full rounded-el border border-line bg-inset" role="img" aria-label={label}>
      <line x1={PL} y1={H - PB} x2={W - PR} y2={H - PB} stroke="var(--border-strong)" />
      <line x1={PL} y1={PT} x2={PL} y2={H - PB} stroke="var(--border-strong)" />
      <text x={PL - 6} y={sy(y1) + 4} textAnchor="end" fill="var(--text-tertiary)" fontSize="11">
        {tick(metric, y1)}
      </text>
      <text x={PL - 6} y={sy(y0)} textAnchor="end" fill="var(--text-tertiary)" fontSize="11">
        {tick(metric, y0)}
      </text>
      {[...lines.values()].map((pts, i) =>
        pts.length > 1 ? <polyline key={i} points={pts.join(" ")} fill="none" stroke="var(--brand-gold)" strokeWidth={2} strokeOpacity={0.85} /> : null,
      )}
      {sessions.map((s, i) => (
        <g key={s.key}>
          {!rate &&
            s.values.map((v, j) => (
              <circle key={j} cx={sx(i) + (s.n > 1 ? (j / (s.n - 1) - 0.5) * Math.min(18, step * 0.4) : 0)} cy={sy(v)} r={3} fill="var(--text-secondary)" fillOpacity={0.55} />
            ))}
          <rect
            x={sx(i) - 5}
            y={sy(s.mean) - 5}
            width={10}
            height={10}
            rx={2}
            fill="var(--brand-gold)"
            stroke={marked.includes(s.key) ? "var(--text-primary)" : "var(--bg-inset)"}
            strokeWidth={2}
          />
          {showDate(i) && (
            <text x={sx(i)} y={H - 12} textAnchor={sessions.length > 1 && i === sessions.length - 1 ? "end" : sessions.length > 1 && i === 0 ? "start" : "middle"} fill="var(--text-tertiary)" fontSize="11">
              {s.date.slice(5).replace("-", ".")}
            </text>
          )}
        </g>
      ))}
    </svg>
  );
}

function SessionTable({ sessions, metric }: { sessions: TrendSession[]; metric: TrendMetric }) {
  const rate = metric.kind === "rate";
  return (
    <TableRegion label={`${metric.label} 세션 표`} className="max-h-[360px] overflow-y-auto rounded-el border border-line">
      <table className="tbl tbl-responsive">
        <caption className="sr-only">
          {metric.label} 세션 {sessions.length}개
        </caption>
        <thead>
          <tr>
            <th scope="col">날짜</th>
            <th scope="col">출처</th>
            <th scope="col" className="ra">
              {rate ? "개수" : "횟수"}
            </th>
            <th scope="col" className="ra">
              {rate ? metric.what : "평균"}
            </th>
            {!rate && (
              <th scope="col" className="ra">
                흩어짐(SD)
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {[...sessions].reverse().map((s) => (
            <tr key={s.key}>
              <td data-label="날짜" className="text-ink-2">
                <span className="font-mono tabular-nums">{s.date}</span>
              </td>
              <td data-label="출처" className="text-ink-2">
                {sourceOf(s)}
              </td>
              <td data-label={rate ? "개수" : "횟수"} className="ra text-ink-2">
                <span className="font-mono tabular-nums">{rate ? `${s.values.reduce((a, b) => a + b, 0)}/${s.n}` : s.n}</span>
              </td>
              <td data-label={rate ? metric.what : "평균"} className="ra text-ink-2">
                <span className="font-mono tabular-nums">{fmt(metric, s.mean)}</span>
              </td>
              {!rate && (
                <td data-label="흩어짐(SD)" className="ra text-ink-2">
                  <span className="font-mono tabular-nums">{s.sd === null ? "—" : fmt(metric, s.sd)}</span>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </TableRegion>
  );
}
