"use client";

// 영상 코칭 카드: 측정 선수 기록 연관 검사를 통과한 영상 지표만 문장 · 백분위 · 근거 · 한계로 보여 줌(lib/coach.ts videoCues)
// - 통과 지표가 없는 동작(지금 타격)은 그렇다고 알리고 모션캡처 기록 탐색으로 안내
// - 통과 지표는 있는데 이 영상에서 값을 못 구하면(앞발 착지 없음) 장면 확인으로 안내
// - 문구는 선수 사이 연관만. 인과 · 처방 낱말 없음(lib/coach.ts 금지어 검사, lib/field.ts COACH_COPY)

import { useEffect, useMemo, useState } from "react";
import type { ChainResult, RefRow } from "@/lib/chain";
import { formatValue, loadCoach, videoCues, type CoachData, type VideoCue } from "@/lib/coach";
import { COACH_COPY, coachableVideoMetrics, noCueDetail, videoReliable } from "@/lib/field";
import { loadedFor, startLoad, type Loaded } from "@/lib/load";
import { metricsFromResult } from "@/lib/session";
import { Badge, Button, ButtonLink, Card, EmptyState, ErrorState, EvidenceBadge, LoadingState } from "./ui";

type State = { kind: "loading" } | { kind: "error" } | { kind: "ok"; data: CoachData };

const fmt = (v: number, unit: string) => (unit === "ms" ? `${Math.round(v)} ms` : formatValue(v, unit));

export default function VideoCoach({
  res,
  motion,
  rows,
  manualEvents,
  onShowFoot,
}: {
  res: ChainResult;
  motion: "pitch" | "swing";
  rows: RefRow[];
  manualEvents: boolean;
  // 장면 확인으로 이동(앞발 착지 장면)
  onShowFoot: () => void;
}) {
  const [loaded, setLoaded] = useState<Loaded<"pitch" | "swing", CoachData> | null>(null);
  const [attempt, setAttempt] = useState(0);
  // CoachPanel과 같은 방식: 정리 뒤 늦은 응답은 버리고, 동작이 바뀌면 이전 동작 자료 대신 불러오는 중
  useEffect(() => startLoad(motion, loadCoach, setLoaded), [motion, attempt]);
  const cur = loadedFor(loaded, motion);
  const state: State = !cur ? { kind: "loading" } : cur.ok ? { kind: "ok", data: cur.value } : { kind: "error" };

  const data = state.kind === "ok" ? state.data : null;
  // 타이밍 판정과 같은 신뢰 기준(lib/field.ts videoReliable)을 넘는 지표만 코칭
  const cues = useMemo(
    () => (data ? videoCues(metricsFromResult(res, manualEvents), motion, rows, data).filter((c) => videoReliable(c.code, motion)) : []),
    [data, res, manualEvents, motion, rows],
  );
  const passed = data ? coachableVideoMetrics(data, motion) : [];
  const unreliable = data ? data.video.metrics.filter((m) => m.assoc.pass && !videoReliable(m.code, motion)).map((m) => m.name) : [];

  return (
    <Card as="section" pad="p" className="flex flex-col gap-4" aria-labelledby="video-coach-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-[260px]">
          <h2 id="video-coach-title" className="text-h3 text-ink">
            {COACH_COPY.title}
          </h2>
          <p className="mt-1 text-sup text-ink-3">{COACH_COPY.hint}</p>
        </div>
        {data && <Badge>{data.outcome.name} 기준 · 측정 선수 {data.n_athletes}명</Badge>}
      </div>

      {state.kind === "loading" && <LoadingState label="코칭 자료를 불러오는 중..." />}
      {state.kind === "error" && (
        <ErrorState
          title="코칭 자료를 불러오지 못했어요"
          detail="네트워크 연결을 확인한 뒤 다시 시도해 주세요. 위 타이밍 진단은 그대로 볼 수 있어요."
          action={
            <Button
              size="sm"
              onClick={() => {
                setLoaded(null);
                setAttempt((n) => n + 1);
              }}
            >
              다시 시도
            </Button>
          }
        />
      )}
      {data &&
        (cues.length > 0 ? (
          cues.map((c) => <CueCard key={c.code} cue={c} onShowFoot={onShowFoot} />)
        ) : passed.length > 0 ? (
          <EmptyState
            title={COACH_COPY.missingTitle}
            detail={COACH_COPY.missingDetail}
            action={
              <Button size="sm" onClick={onShowFoot}>
                장면 확인으로 이동
              </Button>
            }
          />
        ) : (
          <EmptyState
            title={COACH_COPY.noneTitle}
            detail={
              <>
                {noCueDetail(data.outcome.name, data.video.metrics.map((m) => m.name), data.n_athletes, unreliable)} {COACH_COPY.exploreHint}
              </>
            }
            action={
              <ButtonLink href={`/explore?m=${motion}`} size="sm">
                모션캡처 {motion === "pitch" ? "투구" : "타격"} 기록 탐색하기 →
              </ButtonLink>
            }
          />
        ))}
    </Card>
  );
}

function CueCard({ cue, onShowFoot }: { cue: VideoCue; onShowFoot: () => void }) {
  const p = Math.round(cue.percentile);
  const limits = [cue.copy.tail, COACH_COPY.phoneLimit];
  return (
    <article className="card-inset flex flex-col gap-4 p-4" aria-label={cue.copy.title}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-h4 text-ink">{cue.copy.title}</h3>
        <span className="flex flex-wrap items-center gap-1.5">
          <Badge>연관 {cue.tier}</Badge>
          <EvidenceBadge kind="추정" />
        </span>
      </div>

      <div className="grid gap-4 tablet:grid-cols-[minmax(0,220px)_minmax(0,1fr)]">
        <div className="flex flex-col gap-2">
          <p className="font-mono text-d3 tabular-nums text-ink">{fmt(cue.value, cue.unit)}</p>
          <Meter percentile={cue.percentile} />
          <p className="text-sup text-ink-3">
            빠른 쪽 방향 기준 <span className="font-mono text-ink-2">{p < 50 ? `하위 ${Math.max(p, 1)}%` : `상위 ${Math.max(100 - p, 1)}%`}</span> · 측정 선수 중앙값{" "}
            <span className="font-mono text-ink-2">{fmt(cue.median, cue.unit)}</span>
          </p>
        </div>
        <div className="flex flex-col gap-2">
          <p className="text-[14px] leading-relaxed text-ink">{cue.copy.current}</p>
          <p className="text-[14px] leading-relaxed text-ink-2">{cue.copy.trend}</p>
          {cue.withinSame && <p className="text-sup text-ink-3">같은 선수 안에서도 같은 방향이었어요.</p>}
        </div>
      </div>

      <dl className="grid gap-3 border-t border-line pt-3 tablet:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <dt className="text-sup font-semibold text-ink-2">근거</dt>
          <dd className="flex flex-col gap-1 text-sup text-ink-3">
            <span className="flex flex-wrap items-center gap-1.5">
              <EvidenceBadge kind="추정" /> 내 값: 이 영상의 관절 위치로 잰 시간
            </span>
            <span className="flex flex-wrap items-center gap-1.5">
              <EvidenceBadge kind="계산" /> 비교 분포: 측정 선수 {cue.n}명 모션캡처에 같은 계산을 적용한 값
            </span>
          </dd>
        </div>
        <div className="flex flex-col gap-1.5">
          <dt className="text-sup font-semibold text-ink-2">한계</dt>
          <dd>
            <ul className="flex list-disc flex-col gap-1 pl-4 text-sup text-ink-3">
              {limits.map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
          </dd>
        </div>
      </dl>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-el bg-raised/60 px-3 py-2.5">
        <p className="text-sup text-ink-2">{COACH_COPY.jumpGuide}</p>
        <Button size="sm" onClick={onShowFoot}>
          앞발 착지 장면 보기
        </Button>
      </div>
    </article>
  );
}

// 백분위 막대: 0(반대 쪽) ~ 100(빠른 선수 쪽). 25 · 50 · 75 눈금
function Meter({ percentile }: { percentile: number }) {
  const left = Math.min(100, Math.max(0, percentile));
  return (
    <div className="flex flex-col gap-1">
      <div className="relative h-1.5 rounded-full bg-raised" aria-hidden="true">
        {[25, 50, 75].map((t) => (
          <span key={t} className="absolute top-[-2px] h-2.5 w-px bg-line-strong" style={{ left: `${t}%` }} />
        ))}
        <span
          className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface bg-ink"
          style={{ left: `${left}%` }}
        />
      </div>
      <div className="flex justify-between text-[11px] text-ink-3" aria-hidden="true">
        <span>0</span>
        <span>빠른 선수 쪽 100</span>
      </div>
    </div>
  );
}
