"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { BodyModel, CameraView, ColorMode } from "./TrialScene";
import { THERMAL_CSS } from "@/lib/flow";
import { LEVEL_LABELS, type TrialRow } from "@/lib/levels";
import {
  EVENT_HINTS,
  EVENT_LABELS,
  SEGMENT_LABELS,
  SEGMENT_SHORT_LABELS,
  chainPeaks,
  frameAtTime,
  loadTrial,
  series,
  type Trial,
} from "@/lib/trial";
import { Badge, Button, ButtonLink, Card, CardHeader, EvidenceBadge, Kbd, Segmented, cx } from "./ui";
import { CHAIN_COLORS } from "./EnergyChart";

const TrialScene = dynamic(() => import("./TrialScene"), {
  ssr: false,
  loading: () => <StageMessage>3D 장면을 준비하는 중입니다…</StageMessage>,
});
const EnergyChart = dynamic(() => import("./EnergyChart"), {
  ssr: false,
  loading: () => <div className="h-52 animate-pulse rounded-lg bg-raised md:h-60" />,
});

const SPEEDS = [0.1, 0.25, 0.5, 1] as const;
const UI_HZ = 30;

// 한글 끝 글자 받침 유무에 따른 주격 조사(이/가) 선택
function subjectParticle(word: string): string {
  const code = word.charCodeAt(word.length - 1);
  if (code < 0xac00 || code > 0xd7a3) return "가";
  return (code - 0xac00) % 28 === 0 ? "가" : "이";
}

function formatMs(ms: number, showPlus = false): string {
  const rounded = Math.round(ms);
  if (rounded === 0) return "0 ms";
  if (rounded < 0) return `−${Math.abs(rounded)} ms`;
  return showPlus ? `+${rounded} ms` : `${rounded} ms`;
}

function formatSignedNum(ms: number, showPlus = false): string {
  const rounded = Math.round(ms);
  if (rounded === 0) return "0";
  if (rounded < 0) return `−${Math.abs(rounded)}`;
  return showPlus ? `+${rounded}` : `${rounded}`;
}

export type TrialMeta = Pick<TrialRow, "mph" | "level"> | null;

type State = { kind: "loading" } | { kind: "error"; message: string } | { kind: "ready"; trial: Trial };

export default function TrialViewer({ id, meta }: { id: string; meta: TrialMeta }) {
  const [state, setState] = useState<State>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    loadTrial(id)
      .then((trial) => alive && setState({ kind: "ready", trial }))
      .catch((e: Error) => alive && setState({ kind: "error", message: e.message }));
    return () => {
      alive = false;
    };
  }, [id, attempt]);

  if (state.kind === "loading") return <ViewerSkeleton />;
  if (state.kind === "error") {
    return (
      <Card className="flex flex-col items-center gap-3 px-6 py-20 text-center">
        <p className="text-base font-semibold text-ink">이 기록을 불러오지 못했습니다.</p>
        <p className="max-w-md text-sm leading-relaxed text-ink-2">{state.message}</p>
        <div className="mt-2 flex flex-wrap justify-center gap-2">
          <Button
            variant="primary"
            size="sm"
            onClick={() => {
              setState({ kind: "loading" });
              setAttempt((a) => a + 1);
            }}
          >
            다시 시도
          </Button>
          <ButtonLink href="/explore" variant="secondary" size="sm">
            목록으로
          </ButtonLink>
          <ButtonLink href="/" variant="ghost" size="sm">
            처음 화면으로
          </ButtonLink>
        </div>
      </Card>
    );
  }
  return <Player trial={state.trial} meta={meta} />;
}

function Player({ trial, meta }: { trial: Trial; meta: TrialMeta }) {
  const t = useMemo(() => series(trial, "t_ms") ?? new Float32Array([0]), [trial]);
  const last = trial.header.frames - 1;
  const zeroFrame = useMemo(() => frameAtTime(trial, 0), [trial]);
  const isPitch = trial.motionType === "pitch";
  const h = trial.header;

  const frameRef = useRef<number>(zeroFrame);
  const [frame, setFrame] = useState(zeroFrame);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(0.25);
  const [mode, setMode] = useState<ColorMode>("flow");
  const [model, setModel] = useState<BodyModel>("human");
  const [view, setView] = useState<CameraView>("side");
  const [viewNonce, setViewNonce] = useState(0);
  const [follow, setFollow] = useState(false);
  const [tab, setTab] = useState<"flow" | "evidence" | "info">("flow");

  // 실제 경과 시간 × 배속만큼 프레임 진행, UI 표시는 30 Hz로 갱신함
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let prev = performance.now();
    let lastUi = 0;
    const tick = (now: number) => {
      const dt = (now - prev) / 1000;
      prev = now;
      let f = frameRef.current + dt * speed * trial.header.sample_hz;
      if (f > last) f = 0;
      frameRef.current = f;
      if (now - lastUi > 1000 / UI_HZ) {
        lastUi = now;
        setFrame(Math.round(f));
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, speed, last, trial]);

  const seekFrame = useCallback(
    (f: number) => {
      const c = Math.max(0, Math.min(last, Math.round(f)));
      frameRef.current = c;
      setFrame(c);
    },
    [last],
  );
  const seekMs = useCallback((ms: number) => seekFrame(frameAtTime(trial, ms)), [seekFrame, trial]);
  const step = useCallback(
    (d: number) => {
      setPlaying(false);
      seekFrame(frameRef.current + d);
    },
    [seekFrame],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el instanceof HTMLInputElement && el.type !== "range") return;
      if (el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement) return;
      if (e.code === "Space") {
        e.preventDefault();
        setPlaying((p) => !p);
      } else if (e.code === "ArrowRight") {
        e.preventDefault();
        step(e.shiftKey ? 10 : 1);
      } else if (e.code === "ArrowLeft") {
        e.preventDefault();
        step(e.shiftKey ? -10 : -1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [step]);

  const peaks = useMemo(() => chainPeaks(trial), [trial]);
  const firstInversionIndex = peaks.findIndex((p, i) => i > 0 && p.tMs < peaks[i - 1].tMs);
  const inOrder = firstInversionIndex === -1;
  const events = useMemo(() => Object.entries(h.events_ms).sort((a, b) => a[1] - b[1]), [h.events_ms]);
  const zeroEvent = events.find(([, v]) => v === 0)?.[0];
  const nowMs = t[frame] ?? 0;
  const phase = [...events].reverse().find(([, v]) => v <= nowMs + 0.5);
  const hasForce = trial.col("lead_force_z_bw") >= 0;
  // 실제 에너지 흐름 열 존재 여부로 계산 근거 및 관절 빛 설명 판단
  const hasEnergyFlow = useMemo(() => h.columns.some((c) => c.includes("_energy_")), [h.columns]);

  const chooseView = (v: CameraView) => {
    setView(v);
    setViewNonce((n) => n + 1);
  };

  const torso = peaks.find((p) => p.segment === "torso");
  const hand = peaks[peaks.length - 1];
  const lag = torso && hand ? hand.tMs - torso.tMs : null;
  let verdict = "부위별 운동 에너지 정점을 찾지 못했습니다.";
  if (peaks.length > 0) {
    if (inOrder) {
      verdict = "골반부터 손까지 차례로 힘이 넘어갔습니다.";
    } else {
      const curr = SEGMENT_LABELS[peaks[firstInversionIndex].segment] ?? peaks[firstInversionIndex].segment;
      const prev = SEGMENT_LABELS[peaks[firstInversionIndex - 1].segment] ?? peaks[firstInversionIndex - 1].segment;
      verdict = `${curr}${subjectParticle(curr)} ${prev}보다 먼저 정점에 올라 순서가 어긋났습니다. 이 구간에서 힘이 샐 수 있습니다.`;
    }
  }

  return (
    <div className="flex flex-col gap-6">
      {/* 제목 줄 */}
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div>
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-2">
            <h1 className="text-title font-semibold text-ink md:text-[2rem]">
              {meta?.mph != null ? (
                <>
                  <span className="tabular-nums">{meta.mph.toFixed(1)}</span>
                  <span className="ml-1 text-lg font-normal text-ink-3">mph</span>
                  <span className="ml-2 text-lg font-normal text-ink-2">{isPitch ? "구속" : "타구 속도"}</span>
                </>
              ) : (
                <>{isPitch ? "투구" : "타격"} 기록</>
              )}
            </h1>
            <div className="flex flex-wrap gap-1.5">
              {meta?.level && <Badge>{LEVEL_LABELS[meta.level] ?? meta.level}</Badge>}
              <Badge>{h.handedness === "R" ? "오른손" : "왼손"}{isPitch ? " 투수" : " 타자"}</Badge>
              <Badge>체중 {h.body_mass_kg.toFixed(0)} kg</Badge>
              {trial.source === "sample" && <Badge tone="amber">앱 내장 샘플</Badge>}
            </div>
          </div>
        </div>
        <p className="hidden items-center gap-1.5 text-xs text-ink-3 lg:flex">
          <Kbd>Space</Kbd> 재생 <span className="mx-1 text-line-strong">·</span> <Kbd>←</Kbd> <Kbd>→</Kbd> 한 장면
          <span className="mx-1 text-line-strong">·</span> <Kbd>Shift</Kbd> 10장면
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* 무대 + 재생 */}
        <div className="flex flex-col gap-6 lg:col-span-8">
          <Card className="overflow-hidden">
            <div className="relative h-[64vh] min-h-[420px] bg-[#0b0b0f] md:h-auto md:aspect-[16/10] md:min-h-0">
              <TrialScene trial={trial} frameRef={frameRef} mode={mode} model={model} view={view} viewNonce={viewNonce} follow={follow} />

              {/* 위 왼쪽: 보기 방식 */}
              <div className="absolute left-3 top-3 flex flex-col items-start gap-2">
                <Segmented
                  label="색 보기 방식"
                  value={mode}
                  onChange={setMode}
                  options={[
                    { value: "flow", label: "힘 전달", title: "에너지가 들어오는 부위를 열지도로 표시" },
                    { value: "energy", label: "에너지", title: "부위별 운동 에너지" },
                    { value: "plain", label: "기본", title: "기본 옷 색으로 표시" },
                  ]}
                  className="bg-canvas/80 backdrop-blur"
                />
                <Segmented
                  label="몸 모델"
                  size="xs"
                  value={model}
                  onChange={setModel}
                  options={[
                    { value: "human", label: "사람" },
                    { value: "mannequin", label: "관절 인형" },
                  ]}
                  className="bg-canvas/80 backdrop-blur"
                />
              </div>

              {/* 위 오른쪽: 카메라 */}
              <div className="absolute right-3 top-3 hidden flex-col items-end gap-2 sm:flex">
                <Segmented
                  label="카메라 방향"
                  size="xs"
                  value={view}
                  onChange={chooseView}
                  options={[
                    { value: "side", label: "옆" },
                    { value: "front", label: "앞" },
                    { value: "back", label: "뒤" },
                    { value: "top", label: "위" },
                  ]}
                  className="bg-canvas/80 backdrop-blur"
                />
                <button
                  type="button"
                  aria-pressed={follow}
                  onClick={() => setFollow((v) => !v)}
                  className={cx(
                    "h-7 rounded-lg px-2.5 text-xs font-medium ring-1 ring-inset backdrop-blur transition-[background-color,color,transform] duration-150 ease-out active:scale-[0.98]",
                    follow ? "bg-ink text-canvas ring-ink" : "bg-canvas/80 text-ink-2 ring-line hover:text-ink",
                  )}
                >
                  {follow ? "● 선수 따라가는 중" : "선수 따라가기"}
                </button>
              </div>

              {/* 아래 왼쪽: 범례 */}
              <div className="pointer-events-none absolute bottom-3 left-3 max-w-[calc(100%-1.5rem)] sm:max-w-[340px]">
                <Legend mode={mode} hasEnergyFlow={hasEnergyFlow} hasForce={hasForce} />
              </div>

              {/* 아래 오른쪽: 현재 시점 */}
              <div className="pointer-events-none absolute bottom-3 right-3 hidden rounded-lg bg-canvas/85 px-3 py-2 text-right backdrop-blur sm:block">
                <p className="font-mono text-lg font-medium tabular-nums leading-none text-ink">
                  {formatSignedNum(nowMs, true)} <span className="text-xs text-ink-3">ms</span>
                </p>
                <p className="mt-1 text-xs text-ink-3">
                  {zeroEvent ? `${EVENT_LABELS[zeroEvent] ?? zeroEvent} 기준` : "기준 시점"}
                  {phase && phase[1] !== 0 ? ` · ${EVENT_LABELS[phase[0]] ?? phase[0]} 지남` : ""}
                </p>
              </div>
            </div>

            {/* 재생 막대 */}
            <div className="flex flex-col gap-3 border-t border-line p-3 md:p-4">
              <div className="flex items-center gap-2 md:gap-3">
                <Button variant="ghost" size="sm" className="min-h-10 min-w-10 px-0 text-ink-2 sm:min-h-0 sm:h-8 sm:w-9" onClick={() => step(-1)} aria-label="한 장면 뒤로">
                  <Icon d="M14 6 8 12l6 6" />
                </Button>
                <button
                  type="button"
                  onClick={() => setPlaying((p) => !p)}
                  aria-label={playing ? "일시 정지" : "재생"}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-ink text-canvas transition-[background-color,transform] duration-150 ease-out hover:bg-white active:scale-[0.96]"
                >
                  {playing ? (
                    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><rect x="2" y="1" width="3.5" height="12" rx="1" fill="currentColor" /><rect x="8.5" y="1" width="3.5" height="12" rx="1" fill="currentColor" /></svg>
                  ) : (
                    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M3 1.5v11a.8.8 0 0 0 1.2.7l9-5.5a.8.8 0 0 0 0-1.4l-9-5.5A.8.8 0 0 0 3 1.5Z" fill="currentColor" /></svg>
                  )}
                </button>
                <Button variant="ghost" size="sm" className="min-h-10 min-w-10 px-0 text-ink-2 sm:min-h-0 sm:h-8 sm:w-9" onClick={() => step(1)} aria-label="한 장면 앞으로">
                  <Icon d="m10 6 6 6-6 6" />
                </Button>
                <Scrubber
                  frame={frame}
                  last={last}
                  events={events}
                  t={t}
                  trial={trial}
                  onSeek={(f) => {
                    setPlaying(false);
                    seekFrame(f);
                  }}
                />
                <div className="hidden shrink-0 items-center gap-2 sm:flex">
                  <span className="text-xs text-ink-3">재생 속도</span>
                  <Segmented
                    label="재생 속도"
                    size="xs"
                    value={String(speed)}
                    onChange={(v) => setSpeed(Number(v) as (typeof SPEEDS)[number])}
                    options={SPEEDS.map((s) => ({ value: String(s), label: `${s}×` }))}
                  />
                </div>
              </div>

              {/* 작은 화면: 현재 시점 표시 */}
              <div className="flex items-baseline justify-between gap-2 text-xs sm:hidden">
                <span className="font-mono font-medium tabular-nums text-ink">{formatMs(nowMs, true)}</span>
                <span className="text-ink-3">
                  {zeroEvent ? `${EVENT_LABELS[zeroEvent] ?? zeroEvent} 기준` : "기준 시점"}
                  {phase && phase[1] !== 0 ? ` · ${EVENT_LABELS[phase[0]] ?? phase[0]} 지남` : ""}
                </span>
              </div>

              {/* 이벤트 바로가기 */}
              <div className="flex flex-wrap gap-1.5">
                {events.map(([k, v], i) => {
                  const active = phase?.[0] === k;
                  return (
                    <button
                      key={k}
                      type="button"
                      title={EVENT_HINTS[k] ?? EVENT_LABELS[k] ?? k}
                      onClick={() => {
                        setPlaying(false);
                        seekMs(v);
                      }}
                      className={cx(
                        "flex min-h-10 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs ring-1 ring-inset transition-[background-color,color,box-shadow,transform] duration-150 ease-out active:scale-[0.98] sm:min-h-8 sm:px-2.5",
                        active ? "bg-raised font-medium text-ink ring-line-strong" : "text-ink-2 ring-line hover:text-ink",
                      )}
                    >
                      <span className="font-mono text-xs text-ink-3">{i + 1}</span>
                      {EVENT_LABELS[k] ?? k}
                      <span className="font-mono tabular-nums text-ink-3">{formatMs(v, true)}</span>
                    </button>
                  );
                })}
              </div>

              {/* 작은 화면: 카메라 및 재생 속도 */}
              <div className="flex flex-wrap items-center gap-2 sm:hidden">
                <Segmented
                  label="카메라 방향"
                  size="xs"
                  value={view}
                  onChange={chooseView}
                  options={[
                    { value: "side", label: "옆" },
                    { value: "front", label: "앞" },
                    { value: "back", label: "뒤" },
                    { value: "top", label: "위" },
                  ]}
                />
                <button
                  type="button"
                  aria-pressed={follow}
                  onClick={() => setFollow((v) => !v)}
                  className={cx("min-h-10 rounded-lg px-3 text-xs font-medium ring-1 ring-inset transition-[background-color,color,transform] duration-150 ease-out active:scale-[0.98]", follow ? "bg-ink text-canvas ring-ink" : "text-ink-2 ring-line")}
                >
                  따라가기
                </button>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-ink-3">재생 속도</span>
                  <Segmented
                    label="재생 속도"
                    size="xs"
                    value={String(speed)}
                    onChange={(v) => setSpeed(Number(v) as (typeof SPEEDS)[number])}
                    options={SPEEDS.map((s) => ({ value: String(s), label: `${s}×` }))}
                  />
                </div>
              </div>

              <p className="hidden text-xs leading-relaxed text-ink-3 sm:block">
                스페이스바로 재생·멈춤, 좌우 화살표로 한 장면씩, Shift를 같이 누르면 10장면씩 이동합니다.
              </p>
            </div>
          </Card>

        </div>

        {/* 오른쪽 패널 */}
        <Card as="aside" className="flex flex-col self-start lg:sticky lg:top-20 lg:col-span-4 lg:row-span-2">
          <div className="flex gap-1 border-b border-line px-3 pt-3" role="tablist" aria-label="분석 패널">
            {(
              [
                ["flow", "흐름 요약"],
                ["evidence", "데이터 근거"],
                ["info", "기록 정보"],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={tab === k}
                onClick={() => setTab(k)}
                className={cx(
                  "-mb-px min-h-11 border-b-2 px-3 pb-2.5 pt-1 text-[13px] font-medium transition-colors duration-150 sm:min-h-9 sm:px-2.5",
                  tab === k ? "border-ink text-ink" : "border-transparent text-ink-3 hover:text-ink-2",
                )}
              >
                {label}
              </button>
            ))}
          </div>

          {tab === "flow" && (
            <div className="flex flex-col gap-5 p-4 md:p-5" role="tabpanel">
              <div className={cx("rounded-xl p-4 ring-1 ring-inset", inOrder ? "bg-emerald-500/5 ring-emerald-500/20" : "bg-amber-500/5 ring-amber-500/20")}>
                <p className={cx("text-xs font-medium", inOrder ? "text-emerald-300" : "text-amber-300")}>
                  {inOrder ? "● 순서대로 전달" : "● 순서 어긋남"}
                </p>
                <p className="mt-1.5 text-sm leading-relaxed text-ink">{verdict}</p>
                {lag != null && (
                  <p className="mt-2 text-xs text-ink-2">
                    몸통 → {isPitch ? "던지는 손" : "앞쪽 손"} 정점 간격{" "}
                    <span className="font-mono font-medium tabular-nums text-ink">{formatMs(lag)}</span>
                  </p>
                )}
              </div>

              <div>
                <p className="mb-2 text-xs font-medium text-ink-3">에너지 정점 순서 (누르면 이동)</p>
                <PeakTimeline peaks={peaks} nowMs={nowMs} onSeek={(ms) => { setPlaying(false); seekMs(ms); }} />
              </div>
            </div>
          )}

          {tab === "evidence" && (
            <ul className="flex flex-col gap-3 p-4 text-[13px] leading-relaxed text-ink-2 md:p-5" role="tabpanel">
              <EvidenceRow kind="실측">관절 위치{hasForce ? ", 땅을 미는 힘" : ""} (360 Hz 동작 측정)</EvidenceRow>
              {(h.markers?.length ?? 0) > 0 ? (
                <>
                  <EvidenceRow kind="실측">머리·가슴·골반·손·발의 위치와 방향 (원시 마커 {h.markers!.length}개)</EvidenceRow>
                  <EvidenceRow kind="추정">몸 표면 모양, 손가락·발가락 끝 (표준 신체 비율)</EvidenceRow>
                </>
              ) : (
                <EvidenceRow kind="추정">척추 마디, 쇄골, 목, 머리, 발 위치 (표준 신체 비율로 배치)</EvidenceRow>
              )}
              <EvidenceRow kind="추정">부위별 운동 에너지(J) (관절 위치와 표준 질량 비율, 회전 에너지 제외)</EvidenceRow>
              <EvidenceRow kind="추정">힘 전달 열지도 (운동 에너지가 늘어나는 속도, 부위별 정점 기준)</EvidenceRow>
              {hasEnergyFlow && (
                <EvidenceRow kind="계산">
                  관절 에너지 전달량 — 원본 데이터에 함께 들어 있는 값으로, 실측값을 수식으로 계산했습니다(힘 전달 화면의 관절 빛).
                </EvidenceRow>
              )}
            </ul>
          )}

          {tab === "info" && (
            <dl className="grid grid-cols-2 gap-x-4 gap-y-4 p-4 text-[13px] md:p-5" role="tabpanel">
              <Info k="종목" v={isPitch ? "투구" : "타격"} />
              <Info k="기록 번호" v={`#${h.source_id}`} />
              <Info k={isPitch ? "구속" : "타구 속도"} v={meta?.mph != null ? `${meta.mph.toFixed(1)} mph` : "—"} />
              <Info k="수준" v={meta?.level ? LEVEL_LABELS[meta.level] ?? meta.level : "—"} />
              <Info k="손 방향" v={h.handedness === "R" ? "오른손" : "왼손"} />
              <Info k="체중" v={`${h.body_mass_kg.toFixed(1)} kg`} />
              <Info k="측정 속도" v={`${h.sample_hz.toFixed(0)} Hz`} />
              <Info k="길이" v={`${h.frames} 프레임 · ${((h.frames / h.sample_hz) * 1000).toFixed(0)} ms`} />
              <p className="col-span-2 border-t border-line pt-3 text-xs leading-relaxed text-ink-3">{h.license}</p>
            </dl>
          )}
        </Card>

        <div className="lg:col-span-8">
          <Card>
            <CardHeader
              title="힘 전달 사슬 그래프"
              hint="부위별 운동 에너지를 각 정점 대비 비율로 나타낸 값입니다. 그래프를 누르면 그 순간으로 이동합니다."
              right={<EvidenceBadge kind="추정" />}
            />
            <div className="flex flex-wrap gap-x-4 gap-y-1 px-4 pt-3 text-xs text-ink-2 md:px-5">
              {peaks.map((p, i) => (
                <span key={p.segment} className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full" style={{ background: CHAIN_COLORS[i] }} />
                  {SEGMENT_LABELS[p.segment] ?? p.segment}
                </span>
              ))}
            </div>
            <div className="px-2 pb-2 md:px-3">
              <EnergyChart
                trial={trial}
                currentMs={nowMs}
                onSeek={(ms) => {
                  setPlaying(false);
                  seekMs(ms);
                }}
              />
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}

function Scrubber({
  frame,
  last,
  events,
  t,
  trial,
  onSeek,
}: {
  frame: number;
  last: number;
  events: [string, number][];
  t: Float32Array;
  trial: Trial;
  onSeek: (f: number) => void;
}) {
  const pct = (frame / last) * 100;
  return (
    <div className="relative min-w-0 flex-1">
      {/* 이벤트 눈금 */}
      <div className="pointer-events-none absolute inset-x-[7px] top-1/2 h-3 -translate-y-1/2">
        {events.map(([k, v]) => (
          <span
            key={k}
            className="absolute top-0 h-3 w-px bg-ink-3"
            style={{ left: `${(frameAtTime(trial, v) / last) * 100}%` }}
            title={EVENT_HINTS[k] ?? EVENT_LABELS[k] ?? k}
          />
        ))}
      </div>
      <div className="pointer-events-none absolute inset-x-[7px] top-1/2 h-1 -translate-y-1/2">
        <div className="heat-bar h-1 rounded-full opacity-80" style={{ width: `${pct}%` }} />
      </div>
      <input
        type="range"
        min={0}
        max={last}
        value={frame}
        onChange={(e) => onSeek(Number(e.target.value))}
        className="scrub relative w-full"
        aria-label="시간 이동"
        aria-valuetext={formatMs(t[frame] ?? 0, true)}
      />
    </div>
  );
}

function PeakTimeline({
  peaks,
  nowMs,
  onSeek,
}: {
  peaks: { segment: string; tMs: number; peak: number }[];
  nowMs: number;
  onSeek: (ms: number) => void;
}) {
  if (peaks.length === 0) return <p className="text-sm text-ink-3">정점을 찾지 못했습니다.</p>;
  const lo = Math.min(...peaks.map((p) => p.tMs)) - 40;
  const hi = Math.max(...peaks.map((p) => p.tMs), 0) + 20;
  const x = (ms: number) => `${Math.min(100, Math.max(0, ((ms - lo) / (hi - lo)) * 100))}%`;
  return (
    <div className="flex flex-col gap-1">
      <div className="grid grid-cols-[70px_1fr_56px_50px] items-center gap-2 px-2 text-xs text-ink-3">
        <span>부위</span>
        <span aria-hidden="true" />
        <span className="text-right">시각</span>
        <span className="text-right">간격</span>
      </div>
      <ol className="flex flex-col gap-1">
        {peaks.map((p, i) => {
          const prev = i > 0 ? peaks[i - 1] : null;
          const delta = prev ? p.tMs - prev.tMs : null;
          const late = delta !== null && delta < 0;
          const fullName = SEGMENT_LABELS[p.segment] ?? p.segment;
          const shortName = SEGMENT_SHORT_LABELS[p.segment] ?? fullName;
          const prevFullName = prev ? (SEGMENT_LABELS[prev.segment] ?? prev.segment) : null;
          const hint = prevFullName && delta !== null
            ? `${fullName} · ${formatMs(p.tMs, true)} · ${p.peak.toFixed(0)} J (${prevFullName} → ${formatMs(delta, true)})`
            : `${fullName} · ${formatMs(p.tMs, true)} · ${p.peak.toFixed(0)} J`;
          return (
            <li key={p.segment}>
              <button
                type="button"
                title={hint}
                onClick={() => onSeek(p.tMs)}
                className="grid min-h-11 w-full grid-cols-[70px_1fr_56px_50px] items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors duration-150 hover:bg-raised sm:min-h-9"
              >
                <span className={cx("truncate text-[13px]", late ? "text-amber-300" : "text-ink")}>
                  <span className="mr-1 font-mono text-xs text-ink-3">{i + 1}</span>
                  {shortName}
                </span>
                <span className="relative h-5">
                  <span className="absolute inset-x-0 top-1/2 h-px bg-line" />
                  <span className="absolute top-1/2 h-3 w-px -translate-y-1/2 bg-ink/40" style={{ left: x(nowMs) }} />
                  <span
                    className="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-surface"
                    style={{ left: x(p.tMs), background: CHAIN_COLORS[i] }}
                  />
                </span>
                <span className="text-right font-mono text-xs tabular-nums text-ink-2">
                  {formatMs(p.tMs, true)}
                </span>
                <span
                  className={cx(
                    "text-right font-mono text-xs tabular-nums",
                    delta === null ? "text-ink-3/60" : late ? "font-medium text-amber-300" : "text-ink-3",
                  )}
                >
                  {delta === null ? "—" : formatMs(delta, true)}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function Legend({ mode, hasEnergyFlow, hasForce }: { mode: ColorMode; hasEnergyFlow: boolean; hasForce: boolean }) {
  if (mode === "plain" && !hasForce) return null;
  return (
    <div className="flex flex-col gap-1.5 rounded-lg bg-canvas/85 px-3 py-2 text-xs text-ink-2 backdrop-blur">
      {mode === "flow" && (
        <>
          <div className="flex items-center gap-2">
            <span className="h-1.5 w-20 shrink-0 rounded-full" style={{ background: THERMAL_CSS }} />
            <span>에너지 유입 낮음 → 정점</span>
          </div>
          <p className="hidden leading-relaxed text-ink-3 sm:block">
            빛 점은 땅 → 골반 → 몸통 → 팔 → 손으로 흐릅니다. 관절 빛은 {hasEnergyFlow ? "관절 에너지 전달량(계산)" : "다음 부위 에너지 유입(추정)"}입니다.
          </p>
        </>
      )}
      {mode === "energy" && (
        <div className="flex items-center gap-2">
          <span className="h-1.5 w-20 shrink-0 rounded-full" style={{ background: "linear-gradient(90deg,#3b82f6,#facc15,#ef4444)" }} />
          <span>부위 운동 에너지 낮음 → 정점</span>
        </div>
      )}
      {hasForce && (
        <div className="flex items-center gap-2">
          <span className="h-1.5 w-5 shrink-0 rounded-full bg-green-500" />
          <span>땅을 미는 힘(지면 반력) · 체중 1배(1 BW) = 35 cm</span>
        </div>
      )}
    </div>
  );
}

function EvidenceRow({ kind, children }: { kind: "실측" | "계산" | "추정"; children: ReactNode }) {
  return (
    <li className="grid grid-cols-[48px_1fr] items-start gap-2.5">
      <span className="pt-0.5"><EvidenceBadge kind={kind} /></span>
      <span>{children}</span>
    </li>
  );
}

function Info({ k, v }: { k: string; v: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-ink-3">{k}</dt>
      <dd className="mt-0.5 font-medium tabular-nums text-ink">{v}</dd>
    </div>
  );
}

function Icon({ d }: { d: string }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

function StageMessage({ children }: { children: ReactNode }) {
  return <div className="flex h-full items-center justify-center text-sm text-ink-3">{children}</div>;
}

export function ViewerSkeleton() {
  return (
    <div className="flex flex-col gap-6" aria-busy="true" aria-label="기록을 불러오는 중">
      <div className="flex flex-col gap-3">
        <div className="h-3 w-40 animate-pulse rounded bg-raised" />
        <div className="h-8 w-72 animate-pulse rounded bg-raised" />
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="flex flex-col gap-6 lg:col-span-8">
          <div className="relative flex h-[64vh] min-h-[420px] items-center justify-center rounded-card border border-line bg-surface md:h-auto md:aspect-[16/10] md:min-h-0">
            <p className="text-sm text-ink-3">동작 데이터를 불러오는 중입니다…</p>
          </div>
          <div className="h-72 animate-pulse rounded-card bg-surface" />
        </div>
        <div className="h-96 animate-pulse rounded-card bg-surface lg:col-span-4" />
      </div>
    </div>
  );
}
