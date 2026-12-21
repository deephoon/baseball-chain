"use client";

// 코칭 패널 진입점(동작 재생 아래 "전체 보기 · 근거와 한계"). 코칭 자료(loadCoach)를 직접 읽고, 엔진(lib/coach.ts) 결과만으로 화면을 그림
// 강점 · 약점 · 결과가 만들어지는 과정 · 구간 곡선은 3D 옆 데이터 패널(SidePanel)로 옮김. 여기는 나머지만:
// 탭(전체 성적표 · 낮은 항목과 코스 · 재현성 · 비슷한 선수) · 근거와 한계
// 재생 위치를 받지 않음(재생 중 다시 그리지 않음)

import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { loadCoach, peersFor, rankCues, type CoachData } from "@/lib/coach";
import { loadedFor, startLoad, type Loaded } from "@/lib/load";
import type { Trial } from "@/lib/trial";
import type { CameraView } from "../TrialScene";
import { Badge, ErrorState, LoadingState } from "../ui";
import { COPY } from "./copy";
import { Limits, MissingTrial } from "./Limits";
import { LowItems } from "./LowItems";
import { cuePositions, scorecard } from "./model";
import { Tabs, type SeekFn } from "./parts";
import { PeerList } from "./PeerList";
import { Repeatability } from "./Repeatability";
import { Scorecard } from "./Scorecard";

export type CoachPanelProps = {
  trial: Trial;
  motion: "pitch" | "swing";
  onSeek: (ms: number, opts?: { pause?: boolean; view?: CameraView }) => void;
};

type TabKey = keyof typeof COPY.tabs;
const TAB_KEYS = Object.keys(COPY.tabs) as TabKey[];

export function Body({ data, trial, motion, onSeek }: { data: CoachData; trial: Trial; motion: "pitch" | "swing"; onSeek: SeekFn }) {
  const id = trial.header.id;
  const entry = data.trials[id];
  const [tab, setTab] = useState<TabKey>(TAB_KEYS[0]);
  // 한 번 연 탭은 숨겨 둔 채 유지(필터 상태 보존)
  const [opened, setOpened] = useState<Set<TabKey>>(() => new Set([TAB_KEYS[0]]));

  const m = useMemo(() => {
    if (!entry) return null;
    return {
      cuesAll: rankCues(data, id, { limit: 99 }),
      positions: cuePositions(data, id),
      peers: peersFor(data, id),
      score: scorecard(data, id, motion),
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
            {k === "score" && <Scorecard groups={m.score} />}
            {k === "low" && <LowItems items={m.cuesAll} nPass={m.positions.length} trial={trial} motion={motion} batted={data.batted} onSeek={onSeek} />}
            {k === "repeat" && <Repeatability positions={m.positions} data={data} />}
            {k === "peers" && <PeerList peers={m.peers} data={data} />}
          </div>
        ) : null,
      )}
    </section>
  );
}

function CoachPanel({ trial, motion, onSeek }: CoachPanelProps) {
  const [load, setLoad] = useState<Loaded<"pitch" | "swing", CoachData> | null>(null);
  const [attempt, setAttempt] = useState(0);

  // 정리 뒤 늦은 응답은 버림(lib/load.ts)
  useEffect(() => startLoad(motion, loadCoach, setLoad), [motion, attempt]);

  // 부모가 매번 새 onSeek를 넘겨도 아래 부품이 다시 그려지지 않게 고정된 함수로 감쌈
  const seekRef = useRef(onSeek);
  useLayoutEffect(() => {
    seekRef.current = onSeek;
  });
  const seek = useCallback<SeekFn>((ms, opts) => seekRef.current(ms, opts), []);

  // 동작이 바뀐 직후에는 이전 동작 자료를 쓰지 않음
  const current = loadedFor(load, motion);

  return (
    <section aria-labelledby="coach-panel-title" className="@container flex flex-col gap-4">
      <header className="flex flex-wrap items-end justify-between gap-x-3 gap-y-1.5">
        <div>
          <h2 id="coach-panel-title" className="text-h2 text-ink">
            {COPY.panelTitle}
          </h2>
          {current?.ok && <p className="mt-0.5 text-sup text-ink-3">{COPY.panelHint(current.value.n_athletes)}</p>}
        </div>
        <Badge tone="neutral">{COPY.assocBadge}</Badge>
      </header>

      {!current && <LoadingState label={COPY.loading} />}
      {current && !current.ok && (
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
      )}
      {current?.ok && (
        <>
          <Body data={current.value} trial={trial} motion={motion} onSeek={seek} />
          <Limits data={current.value} motion={motion} />
        </>
      )}
    </section>
  );
}

export default memo(CoachPanel);
