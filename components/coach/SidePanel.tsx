"use client";

// 3D 옆 데이터 패널(동작 재생 카드 오른쪽 칸). 탭: 강점 · 약점(기본) · 회전 속도 · 골반 · 머리 · 에너지 흐름/타구 과정 · 구간 곡선 · 핵심 지표
// 3D와 같은 시계(lib/clock.ts)를 씀. 지금 시각 줄 · 구간 곡선 · 항목 "지금 장면"만 시계를 구독하고, 패널 몸체는 재생 중 다시 그리지 않음
// 항목 · 곡선 · 표의 장면 버튼은 onSeek(시각, 카메라 보기)로 3D를 그 장면으로 옮김
// 회전 속도 · 골반 · 머리 · 핵심 지표 칸은 화면(TrialViewer)이 만든 요소를 받음(코칭 자료 없이도 보임)

import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Clock } from "@/lib/clock";
import { battedBall, energyPath, loadCoach, strengthWeakness, type CoachData } from "@/lib/coach";
import { loadedFor, startLoad, type Loaded } from "@/lib/load";
import { relTime, type Trial } from "@/lib/trial";
import { useThrottledFrame } from "../MotionViewer";
import { EmptyState, ErrorState, LoadingState } from "../ui";
import { BattedBall } from "./BattedBall";
import { COPY, SIDE } from "./copy";
import { CurveChart } from "./CurveChart";
import { EnergyFlow } from "./EnergyFlow";
import { explainSample, launchInputs } from "./model";
import { Tabs, type SeekFn } from "./parts";
import { StrengthWeakness } from "./StrengthWeakness";

type TabKey = keyof typeof SIDE.tabs;

// 시각 표시 갱신 간격(약 15 Hz). 화면 Player와 같은 값
const NOW_MS = 66;

function NowBar({ clock, t, motion, phaseAt }: { clock: Clock; t: Float32Array; motion: "pitch" | "swing"; phaseAt: (ms: number) => string }) {
  const ms = t[useThrottledFrame(clock, NOW_MS)] ?? 0;
  return (
    <p className="flex min-w-0 items-center gap-2 py-2.5 text-sup text-ink-3" aria-live="off">
      <span className="dot bg-brand" aria-hidden="true" />
      <span className="font-mono tabular-nums text-ink-2">{relTime(ms, motion)}</span>
      <span className="truncate">· {phaseAt(ms)}</span>
    </p>
  );
}

// 구간 곡선 탭: 지금 시각을 받아 곡선의 지금 장면 선을 옮김. 숨긴 동안은 NaN(곡선은 memo라 다시 그리지 않음)
function CurveTab({ data, trial, motion, clock, t, onSeek, active }: { data: CoachData; trial: Trial; motion: "pitch" | "swing"; clock: Clock; t: Float32Array; onSeek: SeekFn; active: boolean }) {
  const ms = t[useThrottledFrame(clock, NOW_MS)] ?? 0;
  return <CurveChart data={data} trial={trial} motion={motion} currentMs={active ? ms : NaN} onSeek={onSeek} outcomeName={data.outcome.name} />;
}

type Props = {
  trial: Trial;
  motion: "pitch" | "swing";
  clock: Clock;
  t: Float32Array;
  onSeek: SeekFn;
  phaseAt: (ms: number) => string;
  wave: ReactNode;
  axis: ReactNode;
  metrics: ReactNode | null;
};

function SidePanel({ trial, motion, clock, t, onSeek, phaseAt, wave, axis, metrics }: Props) {
  const [load, setLoad] = useState<Loaded<"pitch" | "swing", CoachData> | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => startLoad(motion, loadCoach, setLoad), [motion, attempt]);
  const current = loadedFor(load, motion);

  // 부모가 새 onSeek를 넘겨도 탭 내용이 다시 그려지지 않게 고정 함수로 감쌈
  const seekRef = useRef(onSeek);
  useLayoutEffect(() => {
    seekRef.current = onSeek;
  });
  const seek = useCallback<SeekFn>((ms, opts) => seekRef.current(ms, opts), []);

  const keys: TabKey[] = ["sw", "wave", "axis", motion === "pitch" ? "energy" : "batted", "curve", ...(metrics ? (["metrics"] as const) : [])];
  const [tab, setTab] = useState<TabKey>("sw");
  // 한 번 연 탭은 숨겨 둔 채 유지(곡선 채널 · 펼침 상태 보존)
  const [opened, setOpened] = useState<Set<TabKey>>(() => new Set(["sw"]));
  const choose = (k: TabKey) => {
    setTab(k);
    setOpened((s) => (s.has(k) ? s : new Set(s).add(k)));
  };
  const idBase = "side";

  const id = trial.header.id;
  // 흐름도 "보완해 볼 부분" = 이 기록의 약점 지표(강점 · 약점 탭과 같은 판정)
  const d = useMemo(() => {
    const data = current?.ok ? current.value : null;
    const entry = data?.trials[id] ?? null;
    if (!data || !entry) return { data, entry, weak: new Set<string>(), energy: null };
    const weak = new Set(strengthWeakness(data, id).items.filter((i) => i.side === "weakness").map((i) => i.code));
    return { data, entry, weak, energy: motion === "pitch" ? energyPath(data, id) : null };
  }, [current, id, motion]);
  const { data, entry } = d;
  const sampleOf = useCallback((codes: readonly string[]) => (d.data ? explainSample(d.data, codes) : { nAthletes: 0, n: 0 }), [d]);

  // 코칭 자료가 필요한 탭의 대기 · 오류 · 자료 없음
  const coachState = (needEntry: boolean): ReactNode => {
    if (!current) return <LoadingState label={COPY.loading} />;
    if (!current.ok)
      return (
        <ErrorState
          title={COPY.errorTitle}
          detail={COPY.errorDetail(current.message)}
          action={
            <button
              type="button"
              className="btn btn-s btn-sm"
              onClick={() => {
                setLoad(null);
                setAttempt((n) => n + 1);
              }}
            >
              {COPY.retry}
            </button>
          }
        />
      );
    if (needEntry && !entry) return <EmptyState title={COPY.missingTitle} detail={COPY.missingDetail(motion)} />;
    return null;
  };

  const body = (k: TabKey): ReactNode => {
    if (k === "wave") return wave;
    if (k === "axis") return axis;
    if (k === "metrics") return metrics;
    const wait = coachState(k !== "curve");
    if (wait || !data) return wait;
    if (k === "sw") return <StrengthWeakness data={data} trial={trial} onSeek={seek} clock={clock} t={t} />;
    if (k === "energy") return <EnergyFlow items={d.energy} focus={d.weak} fast={data.energy ?? data.curves} sampleOf={sampleOf} />;
    if (k === "batted")
      return (
        <BattedBall
          result={battedBall(data)}
          inputs={launchInputs(data.batted, entry!.v)}
          batSpeedMph={Number.isFinite(entry!.outcome) ? entry!.outcome : null}
          batSpeedEvidence={data.outcome.evidence}
          machineMph={data.batted?.machine_mph ?? null}
        />
      );
    return <CurveTab data={data} trial={trial} motion={motion} clock={clock} t={t} onSeek={seek} active={tab === "curve"} />;
  };

  return (
    <section aria-label={SIDE.label} className="@container flex h-full min-h-0 min-w-0 flex-col overflow-hidden">
      <div>
        <Tabs
          label={SIDE.label}
          idBase={idBase}
          value={tab}
          onChange={choose}
          tabs={keys.map((k) => ({ value: k, label: SIDE.tabs[k] }))}
        />
      </div>
      <NowBar clock={clock} t={t} motion={motion} phaseAt={phaseAt} />
      {/* 높이 500px 미만(눕힌 휴대폰 등)은 본문이 화면을 채우므로, 끝까지 밀면 페이지가 이어서 스크롤되게 둠(TrialViewer 무대를 붙이는 높이와 같은 값) */}
      <div className="min-h-0 flex-1 overflow-y-auto [@media(min-height:500px)]:overscroll-contain [mask-image:linear-gradient(#000_calc(100%-36px),transparent)]">
        {keys.map((k) =>
          opened.has(k) ? (
            <div
              key={k}
              id={`${idBase}-panel-${k}`}
              role="tabpanel"
              aria-labelledby={`${idBase}-tab-${k}`}
              hidden={tab !== k}
              tabIndex={0}
              className="flex min-h-full flex-col pt-3 pr-4 pb-9 focus-visible:outline-offset-[-2px] [&[hidden]]:hidden"
            >
              {body(k)}
            </div>
          ) : null,
        )}
      </div>
    </section>
  );
}

export default memo(SidePanel);
