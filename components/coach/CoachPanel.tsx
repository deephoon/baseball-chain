"use client";

// 코칭 패널 진입점. 코칭 자료(loadCoach)를 직접 읽고, 엔진(lib/coach.ts) 결과만으로 화면을 그림
// 구성(위 → 아래): 한 줄 요약 · 결과가 만들어지는 과정 · 점검 Top 3 · 탭(구간 곡선 · 비슷한 선수 · 낮은 항목과 코스 · 재현성 · 전체 성적표) · 근거와 한계
// 재생 중 currentMs가 프레임마다 바뀌므로, currentMs는 열린 구간 곡선에만 넘기고 나머지 부품은 memo로 다시 그리지 않음

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { battedBall, energyPath, loadCoach, peersFor, rankCues, type CoachData } from "@/lib/coach";
import type { Trial } from "@/lib/trial";
import type { CameraView } from "../TrialScene";
import { Badge, ErrorState, LoadingState } from "../ui";
import { BattedBall } from "./BattedBall";
import { COPY } from "./copy";
import { CueList } from "./CueList";
import { CurveChart } from "./CurveChart";
import { EnergyFlow } from "./EnergyFlow";
import { Limits, MissingTrial } from "./Limits";
import { LowItems } from "./LowItems";
import { cuePositions, distStats, launchInputs, scorecard, strengths } from "./model";
import { Tabs, type SeekFn } from "./parts";
import { PeerList } from "./PeerList";
import { Repeatability } from "./Repeatability";
import { Scorecard } from "./Scorecard";
import { SummaryCard } from "./SummaryCard";

export type CoachPanelProps = {
  trial: Trial;
  motion: "pitch" | "swing";
  currentMs: number;
  onSeek: (ms: number, opts?: { pause?: boolean; view?: CameraView }) => void;
};

type Load = { state: "loading" } | { state: "error"; motion: string; message: string } | { state: "ready"; motion: string; data: CoachData };

type TabKey = keyof typeof COPY.tabs;
const TAB_KEYS = Object.keys(COPY.tabs) as TabKey[];

export function Body({ data, trial, motion, currentMs, onSeek }: { data: CoachData; trial: Trial; motion: "pitch" | "swing"; currentMs: number; onSeek: SeekFn }) {
  const id = trial.header.id;
  const entry = data.trials[id];
  const [tab, setTab] = useState<TabKey>("curve");
  // 한 번 연 탭은 숨겨 둔 채 유지(채널 선택 · 필터 상태 보존)
  const [opened, setOpened] = useState<Set<TabKey>>(() => new Set(["curve"]));

  const m = useMemo(() => {
    if (!entry) return null;
    const cuesAll = rankCues(data, id, { limit: 99 });
    const positions = cuePositions(data, id);
    const phase = new Map(data.metrics.map((x) => [x.code, x.phase]));
    const top3 = cuesAll.slice(0, 3);
    const stats = new Map(top3.map((c) => [c.code, distStats(data, c.code, entry.athlete)]));
    return {
      cuesAll,
      top3,
      // 흐름도 "점검해 볼 부분" 기준. 화면 점검 목록(CueList, 3개)과 같은 집합
      focus: new Set(top3.map((c) => c.code)),
      positions,
      strength: strengths(positions)[0] ?? null,
      peers: peersFor(data, id),
      energy: motion === "pitch" ? energyPath(data, id) : null,
      batted: motion === "swing" ? battedBall(data) : null,
      inputs: motion === "swing" ? launchInputs(data.batted, entry.v) : null,
      score: scorecard(data, id, motion),
      phaseOf: (code: string) => phase.get(code) ?? "",
      statsOf: (code: string) => stats.get(code) ?? null,
    };
  }, [data, id, entry, motion]);

  if (!entry || !m) return <MissingTrial data={data} motion={motion} />;

  const choose = (t: TabKey) => {
    setTab(t);
    setOpened((s) => (s.has(t) ? s : new Set(s).add(t)));
  };
  const counts: Partial<Record<TabKey, number>> = { peers: m.peers.length, low: m.cuesAll.length };
  const idBase = "coach";

  return (
    <>
      <SummaryCard outcomeName={data.outcome.name} cue={m.top3[0] ?? null} strength={m.strength} positions={m.positions} trial={trial} onSeek={onSeek} />
      {motion === "pitch" ? (
        <EnergyFlow items={m.energy} focus={m.focus} fast={data.energy ?? data.curves} />
      ) : (
        <BattedBall result={m.batted} inputs={m.inputs} batSpeedMph={Number.isFinite(entry.outcome) ? entry.outcome : null} batSpeedEvidence={data.outcome.evidence} machineMph={data.batted?.machine_mph ?? null} />
      )}
      <CueList
        cues={m.top3}
        phaseOf={m.phaseOf}
        statsOf={m.statsOf}
        nValues={m.positions.length}
        outcomeName={data.outcome.name}
        trial={trial}
        onSeek={onSeek}
      />
      <section aria-label={COPY.tabsLabel} className="card flex flex-col">
        <div className="px-3 pt-2">
          <Tabs
            label={COPY.tabsLabel}
            idBase={idBase}
            value={tab}
            onChange={choose}
            tabs={TAB_KEYS.map((k) => ({
              value: k,
              label: (
                <>
                  {COPY.tabs[k]}
                  {counts[k] !== undefined && <span className="font-mono text-[11px] font-normal text-ink-3">{counts[k]}</span>}
                </>
              ),
            }))}
          />
        </div>
        {TAB_KEYS.map((k) =>
          opened.has(k) ? (
            <div
              key={k}
              id={`${idBase}-panel-${k}`}
              role="tabpanel"
              aria-labelledby={`${idBase}-tab-${k}`}
              hidden={tab !== k}
              tabIndex={0}
              className="p-5 focus-visible:outline-offset-[-2px] max-tablet:p-4"
            >
              {k === "curve" && (
                <CurveChart data={data} trial={trial} motion={motion} currentMs={tab === "curve" ? currentMs : NaN} onSeek={onSeek} outcomeName={data.outcome.name} />
              )}
              {k === "peers" && <PeerList peers={m.peers} data={data} />}
              {k === "low" && <LowItems items={m.cuesAll} nPass={m.positions.length} trial={trial} motion={motion} batted={data.batted} onSeek={onSeek} />}
              {k === "repeat" && <Repeatability positions={m.positions} data={data} />}
              {k === "score" && <Scorecard groups={m.score} />}
            </div>
          ) : null,
        )}
      </section>
    </>
  );
}

export default function CoachPanel({ trial, motion, currentMs, onSeek }: CoachPanelProps) {
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    loadCoach(motion).then(
      (data) => alive && setLoad({ state: "ready", motion, data }),
      (e: unknown) => alive && setLoad({ state: "error", motion, message: e instanceof Error ? e.message : String(e) }),
    );
    return () => {
      alive = false;
    };
  }, [motion, attempt]);

  // 부모가 매번 새 onSeek를 넘겨도 아래 부품이 다시 그려지지 않게 고정된 함수로 감쌈
  const seekRef = useRef(onSeek);
  useLayoutEffect(() => {
    seekRef.current = onSeek;
  });
  const seek = useCallback<SeekFn>((ms, opts) => seekRef.current(ms, opts), []);

  // 동작이 바뀐 직후에는 이전 동작 자료를 쓰지 않음
  const current = load.state !== "loading" && load.motion === motion ? load : null;

  return (
    <section aria-labelledby="coach-panel-title" className="@container flex flex-col gap-4">
      <header className="flex flex-wrap items-end justify-between gap-x-3 gap-y-1.5">
        <div>
          <h2 id="coach-panel-title" className="text-h2 text-ink">
            {COPY.panelTitle}
          </h2>
          {current?.state === "ready" && <p className="mt-0.5 text-sup text-ink-3">{COPY.panelHint(current.data.n_athletes)}</p>}
        </div>
        <Badge tone="neutral">{COPY.assocBadge}</Badge>
      </header>

      {!current && <LoadingState label={COPY.loading} />}
      {current?.state === "error" && (
        <ErrorState
          title={COPY.errorTitle}
          detail={COPY.errorDetail(current.message)}
          action={
            <button
              type="button"
              className="btn btn-s btn-sm"
              onClick={() => {
                setLoad({ state: "loading" });
                setAttempt((n) => n + 1);
              }}
            >
              {COPY.retry}
            </button>
          }
        />
      )}
      {current?.state === "ready" && (
        <>
          <Body data={current.data} trial={trial} motion={motion} currentMs={currentMs} onSeek={seek} />
          <Limits data={current.data} motion={motion} />
        </>
      )}
    </section>
  );
}
