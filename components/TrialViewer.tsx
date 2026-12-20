"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { BodyModel, CameraView, ColorMode } from "./TrialScene";
import { syncEvents, type Candidate, type PoseReference } from "@/lib/poseComparison";
import { THERMAL_CSS } from "@/lib/flow";
import { LEVEL_LABELS, type TrialRow } from "@/lib/levels";
import {
  EVENT_HINTS,
  EVENT_LABELS,
  chainPeaks,
  frameAtTime,
  jointAt,
  kmh,
  loadTrial,
  relTime,
  segmentLabel,
  series,
  zeroLabel,
  type MotionType,
  type Trial,
} from "@/lib/trial";
import { POST_EVENT_MS, computeChain, inputFromTrial, loadChainRef, quantile, type ChainKey, type ChainResult, type RefRow } from "@/lib/chain";
import { Badge, Button, ButtonLink, Card, CardHeader, EvidenceBadge, Kbd, Segmented, cx } from "./ui";
import { CHAIN_COLORS } from "./EnergyChart";
import BatPanel from "./BatPanel";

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

function subjectParticle(word: string): string {
  return hasBatchim(word) ? "이" : "가";
}

// 받침 유무에 따른 조사 선택 (이/가, 도 등 공통)
function hasBatchim(word: string): boolean {
  const code = word.charCodeAt(word.length - 1);
  return code >= 0xac00 && code <= 0xd7a3 && (code - 0xac00) % 28 !== 0;
}

export type TrialMeta = Pick<TrialRow, "mph" | "level"> | null;

type State = { kind: "loading" } | { kind: "error"; message: string } | { kind: "ready"; trial: Trial };

export default function TrialViewer({ id, meta, options = [] }: { id: string; meta: TrialMeta; options?: Candidate[] }) {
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
  return <Player trial={state.trial} meta={meta} options={options} />;
}

function Player({ trial, meta, options }: { trial: Trial; meta: TrialMeta; options: Candidate[] }) {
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

  const [part, setPart] = useState("");
  const energy = useMemo(() => {
    const values = part ? series(trial,"ke_"+part) : null;
    if (!values) return null;
    let peak = -1;
    values.forEach((v,i) => {
      if (Number.isFinite(v) && (peak < 0 || v > values[peak])) peak = i;
    });
    return peak < 0 ? null : {values,peak};
  },[part,trial]);
  const [reference, setReference] = useState<PoseReference | null>(null);
  const [pending, setPending] = useState("");
  const [compareError, setCompareError] = useState("");
  const request = useRef(0);

  const anchors = useCallback((other: Trial) => syncEvents(trial.motionType).filter(event =>
    [trial,other].every(t => {
      const ms = t.header.events_ms[event];
      return Number.isFinite(ms) && jointAt(t,frameAtTime(t,ms),"rear_ankle");
    }),
  ), [trial]);
  const anchorOptions = useMemo(() => reference && reference.fixed === undefined ? anchors(reference.trial) : [], [anchors,reference]);

  const clearComparison = () => {
    request.current++;
    setPending("");
    setCompareError("");
    setReference(null);
  };

  const compare = async (id: string) => {
    clearComparison();
    if (!id) return;
    const seq = request.current;
    setPending(id);
    try {
      const other = await loadTrial(id);
      if (seq !== request.current) return;
      const event = anchors(other)[0];
      if (!event || other.motionType !== trial.motionType || other.header.handedness !== h.handedness ||
          !series(other,"t_ms") || other.header.id !== id) {
        setCompareError("같은 방향과 시점으로 맞출 수 없는 기록입니다. 다른 기록을 선택하세요.");
        return;
      }
      setReference({ trial: other, event });
      setPlaying(false);
      seekMs(h.events_ms[event]);
    } catch {
      if (seq === request.current) setCompareError("비교 기록을 불러오지 못했습니다. 다시 선택하세요.");
    } finally {
      if (seq === request.current) setPending("");
    }
  };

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
  const pickPart = useCallback((segment: string) => {
    setPlaying(false);
    seekFrame(frameRef.current);
    setPart(segment);
  },[seekFrame]);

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
      // 빠른 가이드 등 대화상자가 열려 있으면 뒤 화면 재생을 건드리지 않음
      if (e.defaultPrevented || document.querySelector("dialog[open]")) return;
      if (el instanceof HTMLInputElement && el.type !== "range") return;
      if (el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement || (el.closest("button") && e.code === "Space")) return;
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
  // 한 장면(1/측정 속도) 이내 차이는 측정 해상도로 순서를 가를 수 없어 동시로 처리
  const sameTol = 1000 / trial.header.sample_hz + 0.5;
  const events = useMemo(() => Object.entries(h.events_ms).sort((a, b) => a[1] - b[1]), [h.events_ms]);
  const nowMs = t[frame] ?? 0;
  const phase = [...events].reverse().find(([, v]) => v <= nowMs + 0.5);
  const hasForce = trial.col("lead_force_z_bw") >= 0;
  // 실제 에너지 흐름 열 존재 여부로 계산 근거 및 관절 빛 설명 판단
  const hasEnergyFlow = useMemo(() => h.columns.some((c) => c.includes("_energy_")), [h.columns]);

  const chooseView = (v: CameraView) => {
    if (v === "upper") setFollow(true);
    setView(v);
    setViewNonce((n) => n + 1);
  };

  const label = (seg: string) => segmentLabel(seg, h.handedness);
  // 회전 순서 판정: 영상 진단·선수 기준표와 같은 계산(lib/chain.ts)
  const chain = useMemo(
    () => computeChain(inputFromTrial(h, trial.data, trial.motionType), { postEventMs: POST_EVENT_MS[trial.motionType] }),
    [h, trial.data, trial.motionType],
  );
  const [refRows, setRefRows] = useState<RefRow[] | "error" | null>(null);
  useEffect(() => {
    let alive = true;
    loadChainRef()
      .then((r) => alive && setRefRows(r[trial.motionType].filter((x) => x.id !== h.id)))
      .catch(() => alive && setRefRows("error"));
    return () => {
      alive = false;
    };
  }, [trial.motionType, h.id]);
  const seq = useMemo(
    () => sequenceGaps(chain, Array.isArray(refRows) ? refRows : null, trial.motionType, h.handedness),
    [chain, refRows, trial.motionType, h.handedness],
  );

  return (
    <div className="flex flex-col gap-6">
      {/* 제목 줄 */}
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div>
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-2">
            <h1 className="text-title font-semibold text-ink md:text-[2rem]">
              {meta?.mph != null ? (
                <>
                  <span className="tabular-nums">{kmh(meta.mph).toFixed(1)}</span>
                  <span className="ml-1 text-lg font-normal text-ink-3">km/h</span>
                  <span className="ml-2 text-lg font-normal text-ink-2">{isPitch ? "구속" : "타구 속도"}</span>
                  <span className="ml-2 text-sm font-normal tabular-nums text-ink-3">{meta.mph.toFixed(1)} mph</span>
                </>
              ) : (
                <>{isPitch ? "투구" : "타격"} 기록</>
              )}
            </h1>
            <div className="flex flex-wrap gap-1.5">
              {meta?.level && <Badge>{LEVEL_LABELS[meta.level] ?? meta.level} 선수</Badge>}
              <Badge>{h.handedness === "R" ? "오른손" : "왼손"}{isPitch ? " 투수" : " 타자"}</Badge>
              <Badge>체중 {h.body_mass_kg.toFixed(0)} kg</Badge>
              {trial.source === "sample" && <Badge tone="amber">앱 내장 샘플</Badge>}
            </div>
          </div>
        </div>
        <p className="hidden items-center gap-1.5 text-xs text-ink-3 sm:flex">
          <Kbd>Space</Kbd> 재생 <span className="mx-1 text-line-strong">·</span> <Kbd>←</Kbd> <Kbd>→</Kbd> 1장면
          <span className="mx-1 text-line-strong">·</span> <Kbd>Shift</Kbd> 10장면
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* 무대 + 재생 */}
        <div className="flex flex-col gap-6 lg:col-span-8">
          <Card className="overflow-hidden">
            <div className="relative h-[64vh] min-h-[420px] bg-[#0b0b0f] md:h-auto md:aspect-[16/10] md:min-h-0">
              <TrialScene onPick={pickPart} reference={reference} trial={trial} frameRef={frameRef} mode={mode} model={model} view={view} viewNonce={viewNonce} follow={follow} />

              {/* 위 왼쪽: 보기 방식 */}
              <div className="absolute left-3 top-3 flex flex-col items-start gap-2">
                <Segmented
                  label="색 보기 방식"
                  value={mode}
                  onChange={setMode}
                  options={[
                    { value: "flow", label: "힘 전달", title: "힘이 들어오는 부위 표시" },
                    { value: "energy", label: "에너지", title: "부위별 움직임 세기 표시" },
                    { value: "plain", label: "기본", title: "유니폼 색 그대로" },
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
                    { value: "mannequin", label: "뼈대" },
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
                    { value: "upper", label: "상체", title: "양 어깨 중심을 따라 확대" },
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
                  선수 따라가기
                </button>
              </div>

              {/* 아래 왼쪽: 범례 */}
              <div className="pointer-events-none absolute bottom-3 left-3 max-w-[calc(100%-1.5rem)] sm:max-w-[340px]">
                <Legend mode={mode} hasEnergyFlow={hasEnergyFlow} hasForce={hasForce} />
              </div>

              {/* 아래 오른쪽: 현재 시점 */}
              <div className="pointer-events-none absolute bottom-3 right-3 hidden rounded-lg bg-canvas/85 px-3 py-2 text-right backdrop-blur sm:block">
                <p className="font-mono text-lg font-medium tabular-nums leading-none text-ink">
                  {Math.abs(Math.round(nowMs))} <span className="text-xs text-ink-3">ms</span>
                </p>
                <p className="mt-1 text-xs text-ink-3">{phaseWord(nowMs, trial.motionType)}</p>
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
                <span className="font-mono font-medium tabular-nums text-ink">{relTime(nowMs, trial.motionType)}</span>
              </div>

              {/* 이벤트 바로가기 */}
              <div className="flex flex-wrap gap-1.5">
                {events.map(([k, v]) => {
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
                      {EVENT_LABELS[k] ?? k}
                      <span className="font-mono tabular-nums text-ink-3">{Math.round(v) === 0 ? "0 ms" : `${Math.abs(Math.round(v))} ms ${v < 0 ? "전" : "후"}`}</span>
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs text-ink-2">
                <select aria-label="운동에너지를 확인할 부위" className="h-9 rounded-lg border border-line bg-canvas px-2"
                  value={part} onChange={e => pickPart(e.target.value)}>
                  <option value="">부위별 운동에너지</option>
                  {h.columns.filter(c => c.startsWith("ke_")).map(c =>
                    <option key={c} value={c.slice(3)}>{label(c.slice(3))}</option>)}
                </select>
                {energy ? (
                  <>
                    <EvidenceBadge kind="추정" />
                    <span className="font-mono tabular-nums">
                      {Number.isFinite(energy.values[frame]) ? energy.values[frame].toFixed(1)+" J" : "측정값 없음"}
                    </span>
                    <Button variant="secondary" size="sm" onClick={() => { setPlaying(false); seekFrame(energy.peak); }}>
                      최고점 {energy.values[energy.peak].toFixed(1)} J · {relTime(t[energy.peak],trial.motionType)}로 이동
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => setPart("")}>닫기</Button>
                  </>
                ) : part ? <span>이 부위의 유효한 값이 없습니다.</span> : model === "human" && (
                  <span>선수의 팔·몸통·다리를 눌러 확인하세요.</span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3 text-xs text-ink-2">
                <Button variant="secondary" size="sm" onClick={() => {
                  clearComparison();
                  setPlaying(false);
                  const fixed = Math.min(last,Math.round(frameRef.current));
                  seekFrame(fixed);
                  setReference({trial, fixed, event:""});
                }}>{reference?.fixed !== undefined ? "기준 자세 바꾸기" : "현재 자세 고정"}</Button>
                {options.length > 0 && (
                  <select aria-label="같은 방향의 다른 선수와 비교" className="h-9 max-w-full rounded-lg border border-line bg-canvas px-2"
                    value={pending || (reference && reference.fixed === undefined ? reference.trial.header.id : "")}
                    onChange={e => void compare(e.target.value)}>
                    <option value="">다른 선수와 비교</option>
                    {options.map(o => <option key={o.id} value={o.id}>
                      {o.id} · {LEVEL_LABELS[o.level ?? ""] ?? "수준 미상"}
                    </option>)}
                  </select>
                )}
                {pending && <span role="status">비교 기록을 읽는 중…</span>}
                {compareError && <span role="alert">{compareError}</span>}
                {reference && reference.fixed === undefined && (
                  <select aria-label="동작 동기화 기준" value={reference.event} className="h-9 rounded-lg border border-line bg-canvas px-2"
                    onChange={e => {
                      setPlaying(false);
                      setReference({...reference,event:e.target.value});
                      seekMs(h.events_ms[e.target.value]);
                    }}>
                    {anchorOptions.map(k => <option key={k} value={k}>{EVENT_LABELS[k]} 기준</option>)}
                  </select>
                )}
                {(reference || pending) && <Button variant="ghost" size="sm" onClick={clearComparison}>비교 해제</Button>}
                {reference && <p className="w-full leading-relaxed" role="status">
                  <span className="mr-2 inline-block size-2 rounded-full bg-cyan-300" />
                  {reference.fixed !== undefined ? (
                    <>고정한 시점 · {relTime(t[reference.fixed],trial.motionType)} <EvidenceBadge kind="계산" /> · 재생하거나 시점을 이동해 비교하세요.</>
                  ) : (
                    <>비교 선수의 뼈대 · 기준 시점의 뒷발 위치를 맞췄습니다. 두 기록이 겹치는 구간만 표시합니다.</>
                  )}
                </p>}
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
                    { value: "upper", label: "상체", title: "양 어깨 중심을 따라 확대" },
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
              <SequenceCard seq={seq} refState={refRows === null ? "loading" : refRows === "error" ? "error" : "ready"} motion={trial.motionType} />

              <div>
                <p className="mb-2 text-xs font-medium text-ink-3">부위별 최고 속도 시점 (무게중심 이동)</p>
                <PeakTimeline
                  peaks={peaks}
                  nowMs={nowMs}
                  motion={trial.motionType}
                  handedness={h.handedness}
                  sameTol={sameTol}
                  onSeek={(ms) => {
                    setPlaying(false);
                    seekMs(ms);
                  }}
                />
              </div>
            </div>
          )}

          {tab === "evidence" && (
            <ul className="flex flex-col gap-3 p-4 text-[13px] leading-relaxed text-ink-2 md:p-5" role="tabpanel">
              <EvidenceRow kind="실측">관절 위치{hasForce ? ", 지면 반력" : ""} · 360 Hz 측정</EvidenceRow>
              {(h.markers?.length ?? 0) > 0 ? (
                <>
                  <EvidenceRow kind="실측">머리·가슴·골반·손·발의 마커 위치 · 총 {h.markers!.length}개</EvidenceRow>
                  <EvidenceRow kind="추정">체형·고개·손가락·신발 자세는 관절과 마커로 추정합니다. 주름과 근육 윤곽은 동작을 보여 주기 위한 표현입니다.</EvidenceRow>
                </>
              ) : (
                <EvidenceRow kind="추정">척추·쇄골·목·머리·발 위치 · 표준 신체 비율</EvidenceRow>
              )}
              <EvidenceRow kind="추정">장비와 등번호는 시각화용이며 실제 선수를 식별하지 않습니다.</EvidenceRow>
              <EvidenceRow kind="계산">힘 전달 순서 · 골반선·어깨선 회전 속도, 팔 각속도, 손 속도 · 측정 선수 1,088명 분포 비교</EvidenceRow>
              <EvidenceRow kind="추정">부위별 운동 에너지(J) · 부위 무게중심 속도 기준, 회전 제외 · 표준 질량 비율</EvidenceRow>
              <EvidenceRow kind="추정">힘 전달 열지도 · 운동 에너지 증가 속도 기준</EvidenceRow>
              {hasEnergyFlow && (
                <EvidenceRow kind="계산">
                  관절 에너지 전달량 · 원본 제공 계산값 · 힘 전달 화면의 관절 빛
                </EvidenceRow>
              )}
            </ul>
          )}

          {tab === "info" && (
            <dl className="grid grid-cols-2 gap-x-4 gap-y-4 p-4 text-[13px] md:p-5" role="tabpanel">
              <Info k="종목" v={isPitch ? "투구" : "타격"} />
              <Info k="기록 번호" v={`#${h.source_id}`} />
              <Info k={isPitch ? "구속" : "타구 속도"} v={meta?.mph != null ? `${kmh(meta.mph).toFixed(1)} km/h · ${meta.mph.toFixed(1)} mph` : "—"} />
              <Info k="선수 수준" v={meta?.level ? LEVEL_LABELS[meta.level] ?? meta.level : "—"} />
              <Info k="손 방향" v={h.handedness === "R" ? "오른손" : "왼손"} />
              <Info k="체중" v={`${h.body_mass_kg.toFixed(1)} kg`} />
              <Info k="측정 속도" v={`${h.sample_hz.toFixed(0)} Hz`} />
              <Info k="기록 길이" v={`${h.frames}장면 · ${((h.frames / h.sample_hz) * 1000).toFixed(0)} ms`} />
              <p className="col-span-2 border-t border-line pt-3 text-xs leading-relaxed text-ink-3">{h.license}</p>
            </dl>
          )}
        </Card>

        <div className="lg:col-span-8">
          <Card>
            <CardHeader
              title="부위별 움직임 세기"
              hint={`부위별 최고치 = 100% · ${zeroLabel(trial.motionType)} 기준 시간 · 클릭 시 해당 장면 이동`}
              right={<EvidenceBadge kind="추정" />}
            />
            <div className="flex flex-wrap gap-x-4 gap-y-1 px-4 pt-3 text-xs text-ink-2 md:px-5">
              {peaks.map((p, i) => (
                <span key={p.segment} className="flex items-center gap-1.5">
                  <span className="h-0.5 w-3 rounded-full" style={{ background: CHAIN_COLORS[i] }} />
                  {label(p.segment)}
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
        {!isPitch && (
          <div className="lg:col-span-8">
            <BatPanel id={h.id} />
          </div>
        )}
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
        aria-valuetext={relTime(t[frame] ?? 0, trial.motionType)}
      />
    </div>
  );
}

type GapStatus = "in" | "long" | "short" | "unstable" | "none";
type SeqGap = { from: string; to: string; mine: number; lo: number; hi: number; status: GapStatus };
type Seq = { gaps: SeqGap[]; n: number };

// 회전 순서 구간: 골반 회전 → 몸통 회전 → 팔 → 손 속도
// 구간 간격(뒤 부위 정점 − 앞 부위 정점, ms)을 같은 동작 측정 선수의 가운데 80%(10~90%) 범위와 비교
function sequenceGaps(chain: ChainResult, rows: RefRow[] | null, motion: MotionType, handedness: string): Seq {
  const armName = motion === "pitch" ? "팔꿈치 펴짐" : `${segmentLabel("upper_arm_lead", handedness)} 회전`;
  const name: Record<ChainKey, string> = { pelvis: "골반 회전", torso: "몸통 회전", arm: armName, hand: "손 속도" };
  const defs: { a: ChainKey; b: ChainKey; mine: number; ref: (r: RefRow) => number }[] = [
    { a: "pelvis", b: "torso", mine: chain.gaps.torsoPelvis, ref: (r) => r.tp },
    { a: "torso", b: "arm", mine: chain.gaps.armTorso, ref: (r) => r.at },
    { a: "arm", b: "hand", mine: chain.gaps.handArm, ref: (r) => r.ha },
  ];
  const gaps = defs.map(({ a, b, mine, ref }) => {
    const vals = rows?.map(ref) ?? [];
    const lo = vals.length ? quantile(vals, 0.1) : NaN;
    const hi = vals.length ? quantile(vals, 0.9) : NaN;
    // 30 ms 넘게 떨어진 비슷한 봉우리가 있으면 정점 시각이 불안정해 판정 제외
    const unstable = chain.peaks[a].ambiguous || chain.peaks[b].ambiguous;
    const status: GapStatus = unstable ? "unstable" : !vals.length ? "none" : mine < lo ? "short" : mine > hi ? "long" : "in";
    return { from: name[a], to: name[b], mine, lo, hi, status };
  });
  return { gaps, n: rows?.length ?? 0 };
}

const signedMs = (v: number) => `${v < 0 ? "−" : ""}${Math.abs(Math.round(v))}`;

function sequenceVerdict(seq: Seq): string {
  const out = seq.gaps.find((g) => g.status === "long" || g.status === "short");
  if (!out) {
    return seq.gaps.every((g) => g.status === "in")
      ? "구간마다 측정 선수들과 비슷한 간격으로 힘이 이어졌습니다."
      : "판정할 수 있는 구간은 모두 측정 선수 범위 안입니다.";
  }
  if (out.mine < 0) {
    const first = `${out.to}${subjectParticle(out.to)} ${out.from}보다 ${signedMs(-out.mine)} ms 먼저 빨라졌습니다.`;
    return out.lo >= 0
      ? `${first} 측정 선수 대부분은 ${out.from}${subjectParticle(out.from)} 먼저입니다.`
      : `${first} 측정 선수 범위(${signedMs(out.lo)}~${signedMs(out.hi)} ms)를 벗어납니다.`;
  }
  return `${out.from} → ${out.to} 간격이 ${signedMs(out.mine)} ms로, 측정 선수 범위(${signedMs(out.lo)}~${signedMs(out.hi)} ms)보다 ${out.status === "long" ? "깁니다" : "짧습니다"}.`;
}

const STATUS_TEXT: Record<GapStatus, string> = { in: "범위 안", long: "김", short: "짧음", unstable: "불안정", none: "—" };

function SequenceCard({ seq, refState, motion }: { seq: Seq; refState: "loading" | "error" | "ready"; motion: MotionType }) {
  const outCount = seq.gaps.filter((g) => g.status === "long" || g.status === "short").length;
  return (
    <div className="rounded-xl bg-raised/60 p-4 ring-1 ring-inset ring-line">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium text-ink-3">힘 전달 순서 (키네틱 체인)</p>
        {refState === "ready" && (
          <Badge tone={outCount === 0 ? "emerald" : "amber"}>{outCount === 0 ? "선수 범위 안" : `범위 밖 ${outCount}곳`}</Badge>
        )}
      </div>
      <p className="mt-2 text-sm leading-relaxed text-ink">
        {refState === "loading" ? "측정 선수 기록과 비교하는 중" : refState === "error" ? "기준표를 불러오지 못해 간격만 표시" : sequenceVerdict(seq)}
      </p>
      <dl className="mt-3 flex flex-col gap-1.5 text-xs">
        {seq.gaps.map((g) => (
          <div key={g.from + g.to} className="grid grid-cols-[1fr_auto_auto] items-baseline gap-3">
            <dt className="truncate text-ink-2">
              {g.from} → {g.to}
            </dt>
            <dd className="whitespace-nowrap text-right font-mono tabular-nums text-ink">
              {signedMs(g.mine)} ms
              {Number.isFinite(g.lo) && (
                <span className="ml-1.5 text-ink-3">
                  ({signedMs(g.lo)}~{signedMs(g.hi)})
                </span>
              )}
            </dd>
            <dd
              className={cx(
                "whitespace-nowrap text-right",
                g.status === "long" || g.status === "short" ? "rounded bg-amber-500/15 px-1 font-semibold text-amber-300" : "text-ink-3",
              )}
              title={g.status === "unstable" ? "비슷한 높이의 봉우리가 둘 이상이라 정점 시각이 불안정함" : undefined}
            >
              {STATUS_TEXT[g.status]}
            </dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 flex items-center gap-1.5 text-xs text-ink-3">
        <EvidenceBadge kind="계산" />
        {motion === "pitch" ? "투구" : "타격"} 측정 선수 {seq.n.toLocaleString()}명 · 괄호 = 가운데 80% 범위
      </p>
    </div>
  );
}

// 시간 칸 표기: 기준 시점 전·후 (부호 대신 말로 표시)
function beforeAfter(ms: number): string {
  const r = Math.round(ms);
  if (r === 0) return "0 ms";
  return r < 0 ? `${-r} ms` : `${r} ms 후`;
}

function PeakTimeline({
  peaks,
  nowMs,
  motion,
  handedness,
  sameTol,
  onSeek,
}: {
  peaks: { segment: string; tMs: number; peak: number }[];
  nowMs: number;
  motion: MotionType;
  handedness: string;
  sameTol: number;
  onSeek: (ms: number) => void;
}) {
  if (peaks.length === 0) return <p className="text-sm text-ink-3">최고 속도 시점 없음</p>;
  const lo = Math.min(...peaks.map((p) => p.tMs)) - 40;
  const hi = Math.max(...peaks.map((p) => p.tMs), 0) + 20;
  const x = (ms: number) => `${Math.min(100, Math.max(0, ((ms - lo) / (hi - lo)) * 100))}%`;
  const cols = "grid-cols-[64px_1fr_64px_72px]";
  return (
    <div className="flex flex-col gap-1">
      <div className={cx("grid items-center gap-2 px-2 text-xs text-ink-3", cols)}>
        <span>부위</span>
        <span aria-hidden="true" />
        <span className="whitespace-nowrap text-right">{zeroLabel(motion)} 전</span>
        <span className="text-right">차이</span>
      </div>
      <ol className="flex flex-col gap-1">
        {peaks.map((p, i) => {
          const prev = i > 0 ? peaks[i - 1] : null;
          const delta = prev ? p.tMs - prev.tMs : null;
          const late = delta !== null && delta < -sameTol;
          const same = delta !== null && Math.abs(delta) <= sameTol;
          const fullName = segmentLabel(p.segment, handedness);
          const shortName = segmentLabel(p.segment, handedness, true);
          const hint = `${fullName} · ${relTime(p.tMs, motion)} · ${p.peak.toFixed(0)} J`;
          return (
            <li key={p.segment}>
              <button
                type="button"
                title={hint}
                onClick={() => onSeek(p.tMs)}
                className={cx("grid min-h-11 w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors duration-150 hover:bg-raised sm:min-h-9", cols)}
              >
                <span className="truncate text-[13px] text-ink">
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
                <span className="whitespace-nowrap text-right font-mono text-xs tabular-nums text-ink-2">{beforeAfter(p.tMs)}</span>
                <span
                  className={cx(
                    "whitespace-nowrap text-right text-xs tabular-nums",
                    delta === null ? "text-ink-3/60" : late ? "font-medium text-ink" : "text-ink-3",
                  )}
                >
                  {delta === null ? "—" : same ? "동시" : late ? `${Math.round(-delta)} ms 먼저` : `${Math.round(delta)} ms 뒤`}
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
            <span className="h-1.5 w-16 shrink-0 rounded-full" style={{ background: THERMAL_CSS }} />
            <span>힘 유입 약 → 강</span>
          </div>
          <p className="hidden text-ink-3 sm:block">빛 점: 힘 이동 경로</p>
          <p className="hidden text-ink-3 sm:block">관절 빛: 다음 부위로 힘 전달 ({hasEnergyFlow ? "계산" : "추정"})</p>
        </>
      )}
      {mode === "energy" && (
        <div className="flex items-center gap-2">
          <span className="h-1.5 w-16 shrink-0 rounded-full" style={{ background: "linear-gradient(90deg,#3b82f6,#f6c445,#ef4444)" }} />
          <span>부위 움직임 세기 약 → 강</span>
        </div>
      )}
      {hasForce && (
        <div className="flex items-center gap-2">
          <span className="h-1.5 w-5 shrink-0 rounded-full bg-green-500" />
          <span>화살표: 지면 반력 · 35 cm = 체중 1배</span>
        </div>
      )}
    </div>
  );
}

// 큰 숫자 아래 기준 시점 전·후 표시
function phaseWord(ms: number, motion: MotionType): string {
  const r = Math.round(ms);
  const z = zeroLabel(motion);
  return r === 0 ? z : `${z} ${r < 0 ? "전" : "후"}`;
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
