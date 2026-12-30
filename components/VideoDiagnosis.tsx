"use client";

// 휴대폰 영상 → 힘 전달 순서 진단 화면(/analyze)
// 흐름: 영상 고르기 → 분석 설정(동작 · 손 · 속도 · 처리 방식 · 구간) → 자세 추정 → 결과
// 결과 구성: 타이밍 진단(검증된 두 시간 + 회전 순서 참고) → 영상 코칭 → 장면 확인 · 순서 타임라인 → 측정 선수 분포 → 비슷한 측정 선수
//   → 3D 보정 → 기록 저장 → 계산 방법과 한계
// 표시 원칙: 순서와 타이밍만 표시하고 힘의 크기는 제외, 영상에서 나온 수치는 모두 추정 배지

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import {
  POST_EVENT_MS,
  computeChain,
  loadChainRef,
  nearestTrials,
  percentileOf,
  quantile,
  type ChainKey,
  type ChainRef,
  type ChainResult,
  type RefRow,
} from "@/lib/chain";
import { tempoVerdict, videoReliable } from "@/lib/field";
import { startLoad, type Loaded } from "@/lib/load";
import { DEFAULT_TRIAL } from "@/lib/nav";
import { calcStats, judgeRange, levelLabel, shortId, type Stats } from "@/lib/obp";
import { mphToKmh } from "@/lib/units";
import { CHAIN4, CHAIN4_LABEL } from "@/lib/viz";
import {
  BONES,
  checkQuality,
  estimateFps,
  extractPoses,
  loadLandmarker,
  toChainInput,
  type Extraction,
  type ModelKind,
  type MotionKind,
  type QualityIssue,
  type Side,
} from "@/lib/pose";
import { canOpenTrial } from "@/lib/trial";
import CaptureGuide from "./CaptureGuide";
import ChainStrip, { ChainLegend } from "./ChainStrip";
import Lift3D from "./Lift3D";
import RangeBar from "./RangeBar";
import SessionRecord from "./SessionRecord";
import { Speed } from "./Speed";
import VideoCoach from "./VideoCoach";
import {
  Badge,
  Button,
  ButtonLink,
  Card,
  CardLink,
  Chip,
  ErrorState,
  EvidenceBadge,
  LoadingState,
  ORDER_LABELS,
  Segmented,
  Spinner,
  StatusMark,
  TableRegion,
  buttonClass,
  cx,
} from "./ui";

type VideoSpeed = "real" | "x4" | "x8";
type Stage =
  | { kind: "idle" }
  | { kind: "ready" }
  | { kind: "running"; done: number; total: number; note: string }
  | { kind: "done"; ex: Extraction }
  | { kind: "error"; message: string };
type RefState = { kind: "loading" } | { kind: "error" } | { kind: "ok"; ref: ChainRef };

const KEY_LABEL: Record<MotionKind, Record<ChainKey, string>> = {
  swing: { pelvis: "골반", torso: "몸통(어깨선)", arm: "앞팔", hand: "손" },
  pitch: { pelvis: "골반", torso: "몸통(어깨선)", arm: "팔꿈치 펴짐", hand: "손" },
};
const EVENT_LABEL: Record<MotionKind, string> = { swing: "손 최고 속도 시점", pitch: "릴리스(추정)" };
const MOTION_LABEL: Record<MotionKind, string> = { swing: "타격", pitch: "투구" };
const MAX_SECONDS = 10; // 긴 영상도 동작 구간(약 1.3초)만 정밀 분석함

function formatMs(ms: number): string {
  const r = Math.round(ms);
  if (r === 0) return "0 ms";
  return r < 0 ? `−${Math.abs(r)} ms` : `${r} ms`;
}

const reduceMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export default function VideoDiagnosis() {
  const [file, setFile] = useState<File | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [motion, setMotion] = useState<MotionKind>("swing");
  const [side, setSide] = useState<Side>("R");
  const [speed, setSpeed] = useState<VideoSpeed>("real");
  const [model, setModel] = useState<ModelKind>("lite");
  const [fileFps, setFileFps] = useState<number | null>(null);
  const [duration, setDuration] = useState(0);
  const [range, setRange] = useState<[number, number]>([0, 0]);
  const [stage, setStage] = useState<Stage>({ kind: "idle" });
  const [refLoad, setRefLoad] = useState<Loaded<"ref", ChainRef> | null>(null);
  const [refAttempt, setRefAttempt] = useState(0);
  const videoRef = useRef<HTMLVideoElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  // 측정 선수 기준표. 실패하면 결과 화면에서 다시 시도. 화면이 닫힌 뒤 늦은 응답은 버림(lib/load.ts)
  useEffect(() => startLoad("ref", () => loadChainRef(), setRefLoad), [refAttempt]);
  const refState: RefState = !refLoad ? { kind: "loading" } : refLoad.ok ? { kind: "ok", ref: refLoad.value } : { kind: "error" };

  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url);
    },
    [url],
  );

  const onPick = (f: File | null) => {
    if (!f) return;
    if (!f.type.startsWith("video/")) {
      setStage({ kind: "error", message: "영상 파일이 아니에요. MP4나 MOV 파일을 골라 주세요." });
      return;
    }
    abortRef.current?.abort();
    setFile(f);
    setUrl(URL.createObjectURL(f));
    setFileFps(null);
    setStage({ kind: "ready" });
    // 자세 추정 모델 사전 로드 (빠르게 약 6 MB, 정밀하게 약 9 MB)
    loadLandmarker(model).catch(() => undefined);
  };

  const onMeta = async () => {
    const v = videoRef.current;
    if (!v) return;
    setDuration(v.duration);
    setRange([0, Math.min(v.duration, MAX_SECONDS)]);
    const fps = await estimateFps(v);
    v.currentTime = 0;
    setFileFps(fps);
    if (fps >= 100) setSpeed("real");
  };

  const slow = speed === "x8" ? 8 : speed === "x4" ? 4 : 1;
  const realHz = (fileFps ?? 30) * slow;
  const frameCount = fileFps ? Math.floor((range[1] - range[0]) * fileFps) : 0;

  const run = async () => {
    const v = videoRef.current;
    if (!v || !fileFps) return;
    const ac = new AbortController();
    abortRef.current = ac;
    setStage({ kind: "running", done: 0, total: frameCount, note: "자세 추정 모델을 준비하는 중이에요…" });
    try {
      await loadLandmarker(model);
      const t0 = performance.now();
      const ex = await extractPoses(v, {
        startS: range[0],
        endS: range[1],
        fileFps,
        slow,
        model,
        signal: ac.signal,
        onProgress: (done, total, phase) =>
          setStage({
            kind: "running",
            done,
            total,
            note: phase === "scan" ? "1/2 동작 구간을 찾는 중이에요…" : "2/2 동작 구간의 관절 위치를 찾는 중이에요…",
          }),
      });
      // 디버그 · 검증용 마지막 추출 결과 보관
      (window as unknown as { __bcExtraction?: unknown }).__bcExtraction = { ex, motion, side, ms: performance.now() - t0 };
      setStage({ kind: "done", ex });
    } catch (e) {
      if ((e as Error).name === "AbortError") setStage({ kind: "ready" });
      else setStage({ kind: "error", message: (e as Error).message || "분석 중 오류가 생겼어요." });
    }
  };

  const reset = () => {
    abortRef.current?.abort();
    setFile(null);
    setUrl(null);
    setStage({ kind: "idle" });
  };

  if (stage.kind === "done") {
    return (
      <Result
        ex={stage.ex}
        motion={motion}
        side={side}
        url={url}
        refState={refState}
        onRetryRef={() => {
          setRefLoad(null);
          setRefAttempt((n) => n + 1);
        }}
        onBack={() => setStage({ kind: "ready" })}
        onNew={reset}
      />
    );
  }

  const motionSeg = (
    <Segmented<MotionKind>
      label="영상 분석 동작"
      value={motion}
      onChange={setMotion}
      options={[
        { value: "pitch", label: "투구" },
        { value: "swing", label: "타격" },
      ]}
    />
  );

  // 영상 고르기 전: 업로드 카드 | 촬영 가이드
  if (!file) {
    return (
      <div className="grid items-start gap-4 desktop:grid-cols-[minmax(0,1.85fr)_minmax(0,1fr)]">
        <Card as="section" pad="p" className="flex flex-col gap-4 desktop:sticky desktop:top-20" aria-labelledby="pick-title">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1 basis-[260px]">
              <h2 id="pick-title" className="text-h3 text-ink">
                스마트폰 측면 영상 고르기
              </h2>
              <p className="mt-1 text-sup text-ink-3">
                영상으로 잰 수치에는 모두 <EvidenceBadge kind="추정" /> 라벨을 붙여 측정 선수의 실측 · 계산 값과 구분해요.
              </p>
            </div>
            {motionSeg}
          </div>
          {/* 760px 이하: 영상 고르기(주 동작)를 촬영 3점보다 먼저 */}
          <CapturePoints />
          <DropZone motion={motion} onPick={onPick} />
          {stage.kind === "error" && <Notice level="error" text={stage.message} />}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3 max-tablet:order-2">
            <p className="min-w-0 flex-1 basis-[260px] text-sup text-ink-3">
              시험 버전이에요. 3D로 만든 영상으로 먼저 검증했고, 실제 휴대폰 영상의 오차는 아직 확인하지 않았어요. 힘의 크기는 보여 주지 않아요.
            </p>
            <ButtonLink href={`/trial/${DEFAULT_TRIAL}`} size="md">
              측정 선수 3D 기록 먼저 보기 →
            </ButtonLink>
          </div>
        </Card>
        <CaptureGuide />
      </div>
    );
  }

  const disabledHint = !fileFps ? "영상의 초당 프레임 수(fps)를 읽는 중이에요." : frameCount < 20 ? "분석 구간이 너무 짧아요. 20프레임 이상으로 넓혀 주세요." : null;
  const pctDone = stage.kind === "running" ? Math.round((stage.done / Math.max(1, stage.total)) * 100) : 0;

  return (
    <div className="flex flex-col gap-4">
      <Card as="section" pad="p" className="flex flex-col gap-4" aria-labelledby="setup-title">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1 basis-[240px]">
            <h2 id="setup-title" className="text-h3 text-ink">
              분석 설정
            </h2>
            <p className="mt-1 truncate font-mono text-sup text-ink-3">{file.name}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {motionSeg}
            <Button size="sm" variant="ghost" onClick={reset}>
              다른 영상 고르기
            </Button>
          </div>
        </div>
        <div className="grid gap-5 desktop:grid-cols-[minmax(0,1fr)_340px]">
          <div className="overflow-hidden rounded-el border border-line bg-black">
            {url && (
              <video
                ref={videoRef}
                src={url}
                className="max-h-[60vh] w-full object-contain"
                playsInline
                muted
                controls={stage.kind !== "running"}
                preload="auto"
                onLoadedMetadata={onMeta}
              />
            )}
          </div>
          <div className="flex flex-col gap-4">
            <div className="grid gap-4 tablet:grid-cols-2 desktop:grid-cols-1">
              <Field label={motion === "swing" ? "타석" : "던지는 손"}>
                <Segmented<Side>
                  label={motion === "swing" ? "타석" : "던지는 손"}
                  value={side}
                  onChange={setSide}
                  options={
                    motion === "swing"
                      ? [
                          { value: "R", label: "우타" },
                          { value: "L", label: "좌타" },
                        ]
                      : [
                          { value: "R", label: "우투" },
                          { value: "L", label: "좌투" },
                        ]
                  }
                />
              </Field>
              <Field
                label="처리 방식"
                hint={model === "lite" ? "가벼운 모델(약 6 MB)이에요. 휴대폰에서도 빠르게 처리해요." : "큰 모델(약 9 MB)이에요. 느리지만 관절 위치를 더 정확하게 찾아요."}
              >
                <Segmented<ModelKind>
                  label="처리 방식"
                  value={model}
                  onChange={(m) => {
                    setModel(m);
                    loadLandmarker(m).catch(() => undefined);
                  }}
                  options={[
                    { value: "lite", label: "빠르게" },
                    { value: "full", label: "정밀하게" },
                  ]}
                />
              </Field>
            </div>
            <Field
              label="영상 속도"
              hint={
                fileFps === null
                  ? "초당 프레임 수(fps)를 확인하는 중이에요. 메신저로 옮긴 슬로모션 영상이면 ×4나 ×8을 골라 주세요."
                  : `파일 ${fileFps}fps → 실제 시간 기준 ${realHz}fps로 계산해요. 메신저로 옮긴 슬로모션 영상이면 ×4나 ×8을 골라 주세요.`
              }
            >
              <Segmented<VideoSpeed>
                label="영상 속도"
                value={speed}
                onChange={setSpeed}
                options={[
                  { value: "real", label: "원본", title: "고속 촬영 원본 파일이나 일반 영상" },
                  { value: "x4", label: "느리게 ×4", title: "120fps로 찍고 30fps로 저장된 슬로모션" },
                  { value: "x8", label: "느리게 ×8", title: "240fps로 찍고 30fps로 저장된 슬로모션" },
                ]}
              />
            </Field>
            <Field
              label="분석 구간"
              hint={
                fileFps
                  ? `${range[0].toFixed(2)}초 ~ ${range[1].toFixed(2)}초 · ${frameCount}프레임 (최대 ${MAX_SECONDS}초, 동작 구간은 자동으로 찾아요)`
                  : `${range[0].toFixed(2)}초 ~ ${range[1].toFixed(2)}초 · 프레임 수 확인 중`
              }
            >
              <RangePicker
                duration={duration}
                value={range}
                max={MAX_SECONDS}
                onChange={(r) => {
                  setRange(r);
                  if (videoRef.current) videoRef.current.currentTime = r[0];
                }}
              />
            </Field>

            <div className="border-t border-line pt-4">
              {stage.kind === "running" ? (
                <div className="card-inset flex flex-col gap-2.5 p-3.5" role="status" aria-live="polite">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-2 text-h4 text-ink">
                      <Spinner />
                      <span className="min-w-0">{stage.note}</span>
                    </span>
                    <span className="font-mono text-sup tabular-nums text-ink-2">{pctDone}%</span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-raised">
                    <div
                      className="h-full rounded-full bg-[linear-gradient(90deg,var(--brand-primary),var(--brand-gold))] transition-[width] duration-[180ms] ease-out"
                      style={{ width: `${pctDone}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-sup tabular-nums text-ink-3">
                      {stage.done}/{stage.total} 프레임
                    </span>
                    <Button size="sm" onClick={() => abortRef.current?.abort()}>
                      분석 취소
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col gap-2">
                  <Button variant="primary" disabled={disabledHint !== null} onClick={run} className="w-full">
                    힘 전달 진단 시작
                  </Button>
                  {disabledHint && <p className="text-sup text-ink-3">{disabledHint}</p>}
                </div>
              )}
            </div>
            {stage.kind === "error" && (
              <ErrorState
                title="분석하지 못했어요"
                detail={stage.message}
                action={
                  <Button size="sm" onClick={run} disabled={disabledHint !== null}>
                    다시 시도
                  </Button>
                }
              />
            )}
          </div>
        </div>
      </Card>
      <CaptureGuide wide />
    </div>
  );
}

// ---------- 입력 부품 ----------

// 촬영 3점(시안 field 화면): 구도 · 프레임 · 화각
const POINTS = [
  { n: "구도", title: "측면 90° 고정", body: "가슴 쪽 옆면, 삼각대나 펜스에 고정" },
  { n: "프레임", title: "120~240fps 슬로모션", body: "240fps면 프레임 간격 약 4 ms" },
  { n: "화각", title: "머리~발끝 전신", body: "앞발 착지 확인용" },
];

function CapturePoints() {
  return (
    <ul className="grid gap-2 max-tablet:order-1 tablet:grid-cols-3" aria-label="촬영 핵심 3가지">
      {POINTS.map((p) => (
        <li key={p.n} className="card-inset px-3 py-2.5 max-tablet:py-2">
          <span className="font-mono text-sup text-gold">{p.n}</span>
          <p className="mt-1 text-h4 text-ink">{p.title}</p>
          <p className="mt-0.5 text-sup text-ink-3">{p.body}</p>
        </li>
      ))}
    </ul>
  );
}

function DropZone({ motion, onPick }: { motion: MotionKind; onPick: (f: File | null) => void }) {
  const [over, setOver] = useState(false);
  return (
    <label
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        onPick(e.dataTransfer.files[0] ?? null);
      }}
      className={cx(
        "group flex cursor-pointer flex-col items-center justify-center gap-3 rounded-el border border-dashed px-5 py-8 text-center transition-[background-color,border-color] duration-150 ease-out focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-focus",
        over ? "border-gold bg-gold/[0.06]" : "border-line-strong bg-inset hover:border-ink-3",
      )}
    >
      <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#8d8da2" strokeWidth="1.6" aria-hidden="true">
        <rect x="3" y="5" width="18" height="14" rx="3" />
        <path d="M10 9.5l5 2.5-5 2.5v-5z" fill="#d7192f" stroke="none" />
      </svg>
      <div>
        <p className="text-h4 text-ink">
          {motion === "pitch" ? "불펜 투구를 옆에서 찍은 영상 (MP4 · MOV)" : "타격 케이지 · 티배팅을 옆에서 찍은 영상 (MP4 · MOV)"}
        </p>
        <p className="mt-1 text-sup text-ink-3">영상 파일은 기기 안에서만 처리하고 외부 서버에 보내지 않아요. 배트와 공 없이 빈 스윙도 괜찮아요.</p>
      </div>
      <span className={buttonClass({ variant: "primary" })}>영상 파일 고르기</span>
      <p className="text-sup text-ink-3">또는 파일을 여기로 끌어다 놓으세요.</p>
      <input type="file" accept="video/*" className="sr-only" onChange={(e) => onPick(e.target.files?.[0] ?? null)} />
    </label>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div>
      <p className="mb-2 text-lab text-ink-2">{label}</p>
      {children}
      {hint && <p className="mt-2 text-sup text-ink-3">{hint}</p>}
    </div>
  );
}

function RangePicker({ duration, value, max, onChange }: { duration: number; value: [number, number]; max: number; onChange: (v: [number, number]) => void }) {
  const step = 0.01;
  const d = Math.max(duration, 0.01);
  return (
    <div className="card-inset flex flex-col gap-1 px-3 py-2">
      <label className="grid grid-cols-[28px_1fr_48px] items-center gap-2 text-sup">
        <span className="text-ink-2">시작</span>
        <input
          type="range"
          aria-label="분석 시작 시점"
          min={0}
          max={d}
          step={step}
          value={value[0]}
          onChange={(e) => {
            const s = Math.min(+e.target.value, value[1] - 0.2);
            onChange([Math.max(0, s), Math.min(value[1], s + max)]);
          }}
          className="scrub-range w-full"
        />
        <span className="text-right font-mono tabular-nums text-ink-3">{value[0].toFixed(2)}초</span>
      </label>
      <label className="grid grid-cols-[28px_1fr_48px] items-center gap-2 text-sup">
        <span className="text-ink-2">끝</span>
        <input
          type="range"
          aria-label="분석 끝 시점"
          min={0}
          max={d}
          step={step}
          value={value[1]}
          onChange={(e) => {
            const t = Math.max(+e.target.value, value[0] + 0.2);
            onChange([Math.max(value[0], t - max), Math.min(d, t)]);
          }}
          className="scrub-range w-full"
        />
        <span className="text-right font-mono tabular-nums text-ink-3">{value[1].toFixed(2)}초</span>
      </label>
    </div>
  );
}

// 품질 경고(warn)와 진단 불가(error). 무엇이 · 왜 · 다음 행동을 한 문장씩
function Notice({ level, text }: QualityIssue) {
  if (level === "error") return <ErrorState title={text} />;
  return (
    <p role="status" className="flex items-start gap-2.5 rounded-el border border-range-edge/30 bg-range-edge/[0.06] px-3.5 py-3 text-sup text-ink-2">
      <span className="dot-hollow mt-[5px] shrink-0" aria-hidden="true" />
      {text}
    </p>
  );
}

// ---------- 결과 ----------

type Metric = {
  key: string;
  label: string;
  unit: "ms" | "°";
  mine: number | null;
  pro: (r: RefRow) => number | null;
  // 검증에서 맞은 지표만 판정 표시. 나머지는 참고
  reliable: boolean;
  hint: string;
};

function Result({
  ex,
  motion,
  side,
  url,
  refState,
  onRetryRef,
  onBack,
  onNew,
}: {
  ex: Extraction;
  motion: MotionKind;
  side: Side;
  url: string | null;
  refState: RefState;
  onRetryRef: () => void;
  onBack: () => void;
  onNew: () => void;
}) {
  const [eventHint, setEventHint] = useState<number | undefined>(undefined);
  const [footHint, setFootHint] = useState<number | null | undefined>(undefined);
  const [picked, setFrame] = useState<number | null>(null);
  // 3D 보정(실험, 선택): 기본 결과는 그대로 두고, 보정한 3D로 계산한 결과를 따로 보여 주고 기록함
  const [liftedRes, setLiftedRes] = useState<ChainResult | null>(null);
  const frameCard = useRef<HTMLElement>(null);

  const quality = useMemo(() => checkQuality(ex), [ex]);
  const res: ChainResult | null = useMemo(() => {
    if (quality.issues.some((i) => i.level === "error")) return null;
    return computeChain(toChainInput(ex, motion, side), {
      eventHintIdx: eventHint,
      footHintIdx: footHint,
      postEventMs: POST_EVENT_MS[motion],
    });
  }, [ex, motion, side, eventHint, footHint, quality]);

  const frame = picked ?? res?.eventIdx ?? 0;
  const refData = refState.kind === "ok" ? refState.ref : null;
  const rows = useMemo(() => (refData ? refData[motion] : []), [refData, motion]);
  const manualEvents = eventHint !== undefined || footHint !== undefined;
  const near = useMemo(() => (res && rows.length ? nearestTrials(rows, res, 3, motion === "swing") : []), [rows, res, motion]);

  // 장면 확인으로 이동(앞발 착지 장면이 있으면 그 장면)
  const showFoot = () => {
    if (res?.footIdx != null) setFrame(res.footIdx);
    frameCard.current?.scrollIntoView({ behavior: reduceMotion() ? "auto" : "smooth", block: "start" });
  };

  const extraIssues: QualityIssue[] = [];
  if (res && res.footMs !== null && -res.footMs > 600) {
    extraIssues.push({
      level: "warn",
      text: "앞발 착지에서 기준 시점까지 시간이 측정 선수보다 훨씬 길어요. 슬로모션 영상이라면 설정에서 ‘느리게 ×4/×8’로 다시 분석해 주세요.",
    });
  }
  if (res && res.footIdx === null) {
    extraIssues.push({
      level: "warn",
      text: "앞발이 닿은 순간(앞발 착지)을 찾지 못했어요. 아래 장면 확인에서 직접 지정할 수 있어요.",
    });
  }
  const issues = [...quality.issues, ...extraIssues];

  const refBlock =
    refState.kind === "loading" ? (
      <LoadingState label="측정 선수 기준 데이터를 불러오는 중…" />
    ) : refState.kind === "error" ? (
      <ErrorState
        title="측정 선수 기준 데이터를 불러오지 못했어요"
        detail="비교 판정 없이 장면 확인과 3D 보정은 그대로 쓸 수 있어요. 네트워크를 확인하고 다시 시도해 주세요."
        action={
          <Button size="sm" onClick={onRetryRef}>
            다시 시도
          </Button>
        }
      />
    ) : null;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={onBack}>
          ← 설정으로
        </Button>
        <Button size="sm" variant="ghost" onClick={onNew}>
          새 영상 고르기
        </Button>
        <span className="flex items-center gap-2 text-sup text-ink-3 tablet:ml-auto">
          <EvidenceBadge kind="추정" /> 영상 추정 · 힘의 크기는 표시하지 않아요
        </span>
      </div>

      {issues.length > 0 && (
        <div className="flex flex-col gap-2">
          {issues.map((i) => (
            <Notice key={i.text} {...i} />
          ))}
        </div>
      )}

      {!res ? (
        <Card pad="p" className="flex flex-col items-start gap-2">
          <h2 className="text-h3 text-ink">이 영상으로는 진단할 수 없어요</h2>
          <p className="text-[14px] text-ink-2">위 안내를 보고 촬영 가이드대로 다시 찍어 주세요.</p>
          <Button size="sm" onClick={onNew}>
            다른 영상 고르기
          </Button>
        </Card>
      ) : (
        <>
          {refBlock ?? <Verdict res={res} rows={rows} motion={motion} nearId={near[0]?.id ?? null} />}
          {rows.length > 0 && <VideoCoach res={res} motion={motion} rows={rows} manualEvents={manualEvents} onShowFoot={showFoot} />}
          <div className="grid items-start gap-4 desktop:grid-cols-2">
            <FrameReview
              cardRef={frameCard}
              ex={ex}
              url={url}
              res={res}
              motion={motion}
              frame={frame}
              setFrame={setFrame}
              onSetEvent={(i) => setEventHint(i)}
              onSetFoot={(i) => setFootHint(i)}
              onAuto={() => {
                setEventHint(undefined);
                setFootHint(undefined);
              }}
              edited={manualEvents}
            />
            <SequenceChart res={res} rows={rows} motion={motion} />
          </div>
          {rows.length > 0 && <MetricTable res={res} rows={rows} motion={motion} />}
          {near.length > 0 && <Nearest near={near} motion={motion} />}
          <Lift3D ex={ex} motion={motion} side={side} base={res} onResult={setLiftedRes} />
          <SessionRecord
            res={res}
            motion={motion}
            side={side}
            realHz={ex.hz}
            fileFps={ex.fileFps}
            frameCount={ex.frames.length}
            detectRate={quality.detectRate}
            poseModel={`mediapipe-${ex.model}${liftedRes ? "+motionbert-full" : ""}`}
            liftedRes={liftedRes}
            manualEvents={manualEvents}
          />
          <Method res={res} ex={ex} detectRate={quality.detectRate} motion={motion} refData={refData} />
        </>
      )}
    </div>
  );
}

// 검증된 지표 2개(앞발 착지 → 손 최고 속도 시점, 앞발 착지 → 골반 45° 회전) 기준 타이밍
function tempoOf(res: ChainResult) {
  const footToHand = res.footMs !== null ? -res.footMs : null;
  const footToPelvis = res.footMs !== null && Number.isFinite(res.turn.pelvis) ? res.turn.pelvis - res.footMs : null;
  return { footToHand, footToPelvis };
}
const proFootToHand = (r: RefRow) => (r.footMs !== null ? -r.footMs : null);
const proFootToPelvis = (r: RefRow) => (r.footMs !== null && r.pelvisTurn !== null ? r.pelvisTurn - r.footMs : null);

// 타이밍 진단 카드: 판정 · 결과 3카드(모두 추정 배지) · 회전 순서(참고)
function Verdict({ res, rows, motion, nearId }: { res: ChainResult; rows: RefRow[]; motion: MotionKind; nearId: string | null }) {
  const { footToHand, footToPelvis } = tempoOf(res);
  const handSt = useMemo(() => calcStats(rows.map(proFootToHand)), [rows]);
  const pelvisSt = useMemo(() => calcStats(rows.map(proFootToPelvis)), [rows]);
  const tpSt = useMemo(() => calcStats(rows.map((r) => r.tp)), [rows]);
  const v = tempoVerdict({ motion, footToHand, footToPelvis, hand: handSt, pelvis: pelvisSt });
  const cards: { label: string; value: number | null; st: Stats | null; reliable: boolean; note: string }[] = [
    {
      label: motion === "pitch" ? "앞발 착지 → 릴리스(추정)" : "앞발 착지 → 손 최고 속도",
      value: footToHand,
      st: handSt,
      reliable: videoReliable("foot_to_hand_ms", motion),
      note: "검증 영상에서 모션캡처와 차이가 약 20 ms 이내였어요.",
    },
    {
      label: "앞발 착지 → 골반 45° 회전",
      value: footToPelvis,
      st: pelvisSt,
      reliable: videoReliable("foot_to_pelvis45_ms", motion),
      note: videoReliable("foot_to_pelvis45_ms", motion) ? "검증 영상에서 모션캡처와 차이가 약 10 ms 이내였어요." : "던지는 팔에 가려 오차가 커서 판정하지 않아요.",
    },
    {
      label: "골반 → 몸통 간격",
      value: res.gaps.torsoPelvis,
      st: tpSt,
      reliable: false,
      note: "영상 1개로는 순서가 흔들려 판정하지 않아요.",
    },
  ];
  const order = res.order.map((k) => CHAIN4_LABEL[k]).join(" → ");
  const stripW = 420;
  return (
    <section className="card card-p flex flex-col gap-4 border-brand-border" aria-labelledby="verdict-title">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-lab text-ink-2">
          {MOTION_LABEL[motion]} 타이밍 진단 <EvidenceBadge kind="추정" />
        </span>
        {v.status === "missing" ? <Badge>앞발 착지 지정 필요</Badge> : <StatusMark status={v.status} />}
      </div>
      <div className="flex flex-col gap-1.5">
        <h2 id="verdict-title" className="text-h2 text-ink">
          {v.title}
        </h2>
        <p className="max-w-[860px] text-[14px] leading-relaxed text-ink-2">{v.detail}</p>
        {v.guide && <p className="text-sup text-ink-3">확인 포인트 · {v.guide}</p>}
      </div>

      <div className="grid gap-2 tablet:grid-cols-3">
        {cards.map((c) => {
          const status = c.reliable ? judgeRange(c.value, c.st) : null;
          return (
            <div key={c.label} className="card-inset flex flex-col gap-1.5 p-3.5">
              <div className="flex items-start justify-between gap-2">
                <span className="text-sup text-ink-2">{c.label}</span>
                <span className="flex shrink-0 gap-1">
                  {!c.reliable && <Badge>참고</Badge>}
                  <EvidenceBadge kind="추정" />
                </span>
              </div>
              <p className="font-mono text-h2 tabular-nums text-ink">
                {c.value === null ? "—" : Math.round(c.value)}
                {c.value !== null && <span className="ml-1 font-sans text-[13px] font-normal text-ink-3">ms</span>}
              </p>
              {status ? <StatusMark status={status} /> : <span className="text-sup text-ink-3">{c.reliable ? "값 없음" : "판정 안 함"}</span>}
              {c.st && (
                <p className="text-sup text-ink-3">
                  측정 선수 10~90%{" "}
                  <span className="font-mono tabular-nums">
                    {Math.round(c.st.p10)}~{Math.round(c.st.p90)}
                  </span>{" "}
                  ms
                </p>
              )}
              <p className="text-[11px] text-ink-3">{c.note}</p>
            </div>
          );
        })}
      </div>

      <div className="card-inset flex flex-col gap-2 p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="flex items-center gap-2 text-sup text-ink-2">
            회전 순서 <Badge>참고</Badge> <EvidenceBadge kind="추정" />
          </span>
          <StatusMark status={res.inOrder ? "in" : "out"} labels={ORDER_LABELS} />
        </div>
        <div className="max-w-[420px] [&_svg]:h-auto [&_svg]:w-full">
          <ChainStrip
            chain={{ pelvis: res.peaks.pelvis.ms, torso: res.peaks.torso.ms, arm: res.peaks.arm.ms, tp: res.gaps.torsoPelvis, at: res.gaps.armTorso }}
            inOrder={res.inOrder}
            motion={motion}
            width={stripW}
            height={30}
          />
        </div>
        <ChainLegend hint={false} />
        <p className="text-sup text-ink-3">
          최고 속도 순서 {order}. 영상 1개로는 어깨가 골반을 따라 도는 것처럼 보여 순서가 흔들릴 수 있어요. 아래 3D 보정과 함께 확인해 보세요.
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 flex-1 basis-[280px] text-sup text-ink-3">
          스마트폰 영상 1개로 추정하면 분리각이 실제보다 작게 나올 수 있어요. 분리각은 참고만 하고 순서와 타이밍 위주로 봐 주세요.
        </p>
        {nearId && canOpenTrial(nearId) && (
          <ButtonLink href={`/trial/${nearId}`} size="sm">
            비슷한 측정 선수 3D로 보기 →
          </ButtonLink>
        )}
      </div>
    </section>
  );
}

// 동작 순서 타임라인: 이 영상(점) vs 측정 선수 가운데 50% 막대 · 중앙값 눈금(기준 = 0 ms)
// 줄마다 HTML 위치(%)로 그려 좁은 화면에서도 글자 · 점 크기가 줄지 않음
function SequenceChart({ res, rows, motion }: { res: ChainResult; rows: RefRow[]; motion: MotionKind }) {
  const pelvisOk = motion === "swing";
  const items: { label: string; color: string; mine: number | null; pro: (number | null)[]; ref: boolean }[] = [
    { label: "앞발 착지", color: "#b6b6c7", mine: res.footMs, pro: rows.map((r) => r.footMs), ref: false },
    { label: "골반 45°", color: CHAIN4.pelvis, mine: Number.isFinite(res.turn.pelvis) ? res.turn.pelvis : null, pro: rows.map((r) => r.pelvisTurn), ref: !pelvisOk },
    { label: "몸통 45°", color: CHAIN4.torso, mine: Number.isFinite(res.turn.torso) ? res.turn.torso : null, pro: rows.map((r) => r.torsoTurn), ref: true },
    { label: EVENT_LABEL[motion], color: CHAIN4.hand, mine: 0, pro: [], ref: false },
  ];
  const all = items.flatMap((it) => (it.mine !== null ? [it.mine] : []));
  const lo = Math.min(-300, ...all) - 20;
  const hi = Math.max(60, ...all) + 20;
  const pos = (ms: number) => ((ms - lo) / (hi - lo)) * 100;
  const ticks: number[] = [];
  for (let t = Math.ceil(lo / 100) * 100; t <= hi; t += 100) ticks.push(t);
  const grid = (
    <>
      {ticks.map((t) => (
        <span key={t} className={cx("absolute inset-y-0 w-px", t === 0 ? "bg-[#484862]" : "bg-[#1f1f2c]")} style={{ left: `${pos(t)}%` }} aria-hidden="true" />
      ))}
    </>
  );
  return (
    <Card as="section" pad="p" className="flex flex-col gap-4" aria-labelledby="sequence-title">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1 basis-[240px]">
          <h2 id="sequence-title" className="text-h3 text-ink">
            동작 순서 타임라인
          </h2>
          <p className="mt-1 text-sup text-ink-3">
            {EVENT_LABEL[motion]} = 0 ms. 점은 이 영상, 막대는 측정 선수 기록 가운데 50%, 세로 눈금은 중앙값이에요. ‘참고’는 영상 1개로 정확히 재기 어려운 값이에요.
          </p>
        </div>
        <EvidenceBadge kind="추정" />
      </div>
      <div role="img" aria-label={items.map((it) => `${it.label} ${it.mine === null ? "없음" : formatMs(it.mine)}`).join(", ")} className="flex flex-col">
        {items.map((it) => {
          const p = it.pro.filter((v): v is number => v !== null);
          const q = p.length ? { a: quantile(p, 0.25), m: quantile(p, 0.5), b: quantile(p, 0.75) } : null;
          return (
            <div key={it.label} className={cx("grid grid-cols-[88px_minmax(0,1fr)] items-center gap-3", it.ref && "opacity-70")}>
              <span className="text-sup text-ink-2">
                {it.label}
                {it.ref && <span className="text-ink-3"> · 참고</span>}
              </span>
              <div className="relative h-11">
                {grid}
                <span className="absolute inset-x-0 top-[62%] h-px bg-[#262636]" aria-hidden="true" />
                {q && (
                  <>
                    <span
                      className="absolute top-[62%] h-3 -translate-y-1/2 rounded-[3px]"
                      style={{ left: `${pos(q.a)}%`, width: `${Math.max(0.6, pos(q.b) - pos(q.a))}%`, background: it.color, opacity: 0.28 }}
                    />
                    <span className="absolute top-[62%] h-4 w-0.5 -translate-x-1/2 -translate-y-1/2 rounded-[1px]" style={{ left: `${pos(q.m)}%`, background: it.color, opacity: 0.75 }} />
                  </>
                )}
                {it.mine !== null && (
                  <>
                    <span
                      className="absolute top-[62%] size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface"
                      style={{ left: `${pos(it.mine)}%`, background: it.color }}
                    />
                    <span className="absolute top-0 -translate-x-1/2 font-mono text-[11px] tabular-nums text-ink" style={{ left: `${pos(it.mine)}%` }}>
                      {formatMs(it.mine).replace(" ms", "")}
                    </span>
                  </>
                )}
              </div>
            </div>
          );
        })}
        <div className="grid grid-cols-[88px_minmax(0,1fr)] gap-3" aria-hidden="true">
          <span />
          <div className="relative h-5">
            {ticks.map((t) => (
              <span key={t} className={cx("absolute top-1 -translate-x-1/2 font-mono text-[11px] tabular-nums", t === 0 ? "text-gold" : "text-ink-3")} style={{ left: `${pos(t)}%` }}>
                {t < 0 ? `−${Math.abs(t)}` : t}
              </span>
            ))}
          </div>
        </div>
      </div>
    </Card>
  );
}

function MetricTable({ res, rows, motion }: { res: ChainResult; rows: RefRow[]; motion: MotionKind }) {
  const L = KEY_LABEL[motion];
  const { footToHand, footToPelvis } = tempoOf(res);
  const metrics: Metric[] = [
    { key: "fh", label: "앞발 착지 → 손 최고 속도 시점", unit: "ms", mine: footToHand, pro: proFootToHand, reliable: videoReliable("foot_to_hand_ms", motion), hint: "앞발이 닿은 뒤 손이 가장 빨라지기까지 걸린 시간이에요." },
    { key: "fp", label: "앞발 착지 → 골반 45° 회전", unit: "ms", mine: footToPelvis, pro: proFootToPelvis, reliable: videoReliable("foot_to_pelvis45_ms", motion), hint: "음수면 앞발이 닿기 전에 골반이 이미 돌았다는 뜻이에요." },
    { key: "tp", label: `${L.pelvis} → ${L.torso} 순서`, unit: "ms", mine: res.gaps.torsoPelvis, pro: (r) => r.tp, reliable: false, hint: "영상 1개로는 어깨가 골반을 따라가는 것처럼 보여 순서가 흔들려요." },
    { key: "sepMax", label: "골반–어깨 최대 분리각", unit: "°", mine: res.sepMaxDeg, pro: (r) => r.sepMax, reliable: false, hint: "스마트폰 영상 1개로 추정하면 분리각이 실제보다 작게 나올 수 있어요." },
    {
      key: "knee",
      label: "앞무릎 변화",
      unit: "°",
      mine: res.kneeFootDeg !== null ? res.kneeEventDeg - res.kneeFootDeg : null,
      pro: (r) => (r.kneeFoot !== null ? r.kneeEvent - r.kneeFoot : null),
      reliable: false,
      hint: "양수면 앞무릎이 펴지며 버텼다는 뜻이에요.",
    },
  ];
  const fmtV = (v: number, unit: Metric["unit"]) => (unit === "ms" ? `${Math.round(v)}` : v.toFixed(1));
  // 각도는 붙여 쓰고 ms는 한 칸 띄움(사양서 1.6)
  const withUnit = (v: number, unit: Metric["unit"]) => `${fmtV(v, unit)}${unit === "°" ? "°" : " ms"}`;
  return (
    <Card as="section" className="overflow-hidden" aria-labelledby="metric-title">
      <div className="flex flex-wrap items-start justify-between gap-3 p-5 pb-3">
        <div className="min-w-0 flex-1 basis-[280px]">
          <h2 id="metric-title" className="text-h3 text-ink">
            측정 선수 분포와 비교
          </h2>
          <p className="mt-1 text-sup text-ink-3">
            Driveline OpenBiomechanics {MOTION_LABEL[motion]} 기록 {rows.length}건을 같은 방식으로 계산했어요. 회색 막대는 가운데 80%(10~90%), 세로 눈금은 중앙값, 점은 이 영상이에요. 범위 밖이라고 나쁘다는 뜻은 아니에요.
          </p>
        </div>
        <span className="flex flex-wrap items-center gap-3">
          <StatusMark status="in" />
          <StatusMark status="edge" />
          <StatusMark status="out" />
        </span>
      </div>
      <TableRegion label="측정 선수 분포와 비교 표">
        <table className="tbl tbl-responsive">
          <caption className="sr-only">영상 지표와 측정 선수 분포 비교</caption>
          <thead>
            <tr>
              <th scope="col">지표</th>
              <th scope="col" className="ra">
                이 영상
              </th>
              <th scope="col">분포 안 위치 (10~90%)</th>
              <th scope="col" className="ra">
                중앙값
              </th>
              <th scope="col" className="ra">
                10~90% 범위
              </th>
              <th scope="col">판정</th>
            </tr>
          </thead>
          <tbody>
            {metrics.map((m) => {
              const vals = rows.map(m.pro).filter((v): v is number => v !== null);
              const st = calcStats(vals);
              const status = m.reliable ? judgeRange(m.mine, st) : null;
              const pct = m.mine !== null ? percentileOf(vals, m.mine) : NaN;
              return (
                <tr key={m.key}>
                  <td className="h-auto! py-3! whitespace-normal!">
                    <span className="flex flex-col gap-0.5">
                      <span className="flex flex-wrap items-center gap-1.5 text-h4 text-ink">
                        {m.label} <EvidenceBadge kind="추정" />
                        {!m.reliable && <Badge>참고</Badge>}
                      </span>
                      <span className="max-w-[340px] text-sup text-ink-3">{m.hint}</span>
                    </span>
                  </td>
                  <td data-label="이 영상" className="ra">
                    <span>
                      <span className="font-mono text-[16px] font-bold tabular-nums text-ink">{m.mine === null ? "—" : fmtV(m.mine, m.unit)}</span>
                      {m.mine !== null && <span className={cx("text-sup text-ink-3", m.unit === "ms" && "ml-1")}>{m.unit}</span>}
                    </span>
                  </td>
                  <td data-label="분포 위치">
                    {/* 참고 지표는 판정하지 않으므로 점을 회색으로(판정 색 대신) */}
                    <span className={cx("flex items-center gap-2", !m.reliable && "[&_circle]:fill-ink-3")}>
                      <RangeBar value={m.mine} stats={st} width={200} format={(v) => withUnit(v, m.unit)} />
                      {Number.isFinite(pct) && <span className="font-mono text-sup tabular-nums text-ink-3">{Math.round(pct)}%</span>}
                    </span>
                  </td>
                  <td data-label="중앙값" className="ra text-ink-2">
                    <span className="font-mono tabular-nums">{st ? withUnit(st.med, m.unit) : "—"}</span>
                  </td>
                  <td data-label="10~90% 범위" className="ra text-ink-3">
                    <span className="font-mono tabular-nums">{st ? `${fmtV(st.p10, m.unit)}~${fmtV(st.p90, m.unit)}${m.unit === "°" ? "°" : " ms"}` : "—"}</span>
                  </td>
                  <td data-label="판정">{status ? <StatusMark status={status} /> : <span className="text-sup text-ink-3">{m.reliable ? "값 없음" : "판정 안 함"}</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableRegion>
    </Card>
  );
}

function FrameReview({
  cardRef,
  ex,
  url,
  res,
  motion,
  frame,
  setFrame,
  onSetEvent,
  onSetFoot,
  onAuto,
  edited,
}: {
  cardRef: RefObject<HTMLElement | null>;
  ex: Extraction;
  url: string | null;
  res: ChainResult;
  motion: MotionKind;
  frame: number;
  setFrame: (i: number) => void;
  onSetEvent: (i: number) => void;
  onSetFoot: (i: number) => void;
  onAuto: () => void;
  edited: boolean;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const n = ex.frames.length;
  const msOf = useCallback((i: number) => ((i - res.eventIdx) * 1000) / res.hz, [res]);

  const draw = useCallback(() => {
    const c = canvas.current,
      v = video.current;
    if (!c || !v) return;
    const w = (c.width = c.clientWidth * devicePixelRatio);
    const h = (c.height = c.clientHeight * devicePixelRatio);
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, w, h);
    const f = ex.frames[frame];
    if (!f?.image) return;
    // object-contain 영상 표시 영역 계산
    const s = Math.min(w / ex.width, h / ex.height);
    const ox = (w - ex.width * s) / 2,
      oy = (h - ex.height * s) / 2;
    const P = (k: number) => [ox + f.image![k * 3] * ex.width * s, oy + f.image![k * 3 + 1] * ex.height * s] as const;
    ctx.lineWidth = 3 * devicePixelRatio;
    ctx.lineCap = "round";
    for (const [a, b] of BONES) {
      const va = f.image[a * 3 + 2],
        vb = f.image[b * 3 + 2];
      // 관절 뼈대: 브랜드 골드. 잘 안 보이는 관절(가시도 0.5 미만)은 옅게
      ctx.strokeStyle = va < 0.5 || vb < 0.5 ? "rgba(246,196,69,0.35)" : "rgba(246,196,69,0.95)";
      const [x1, y1] = P(a),
        [x2, y2] = P(b);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }
  }, [ex, frame]);

  useEffect(() => {
    const v = video.current;
    if (!v) return;
    const t = ex.frames[frame]?.mediaMs / 1000 + 0.5 / ex.fileFps;
    const onSeek = () => draw();
    v.addEventListener("seeked", onSeek);
    if (Number.isFinite(t)) v.currentTime = t;
    draw();
    return () => v.removeEventListener("seeked", onSeek);
  }, [frame, ex, draw]);

  const clampIdx = (i: number) => Math.min(n - 1, Math.max(0, i));
  const jumps: { label: string; i: number | null }[] = [
    { label: "앞발 착지", i: res.footIdx },
    { label: "골반 45°", i: Number.isFinite(res.turn.pelvis) ? res.eventIdx + Math.round((res.turn.pelvis * res.hz) / 1000) : null },
    { label: EVENT_LABEL[motion], i: res.eventIdx },
  ];

  return (
    <section ref={cardRef} className="card card-p flex scroll-mt-28 flex-col gap-3" aria-labelledby="frame-title">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1 basis-[220px]">
          <h2 id="frame-title" className="text-h3 text-ink">
            장면 확인
          </h2>
          <p className="mt-1 text-sup text-ink-3">자동으로 찾은 시점이 다르면 직접 지정해 주세요. 금색 선은 추정한 관절 뼈대예요.</p>
        </div>
        {edited && (
          <Button size="sm" variant="ghost" onClick={onAuto}>
            자동으로 되돌리기
          </Button>
        )}
      </div>
      <div className="relative aspect-video overflow-hidden rounded-el border border-line bg-black">
        {url && <video ref={video} src={url} muted playsInline preload="auto" className="absolute inset-0 h-full w-full object-contain" />}
        <canvas ref={canvas} className="pointer-events-none absolute inset-0 h-full w-full" />
        <span className="badge b-n absolute left-2.5 top-2.5 font-mono tabular-nums">{formatMs(msOf(frame))}</span>
      </div>
      <input
        type="range"
        min={0}
        max={n - 1}
        value={frame}
        onChange={(e) => setFrame(+e.target.value)}
        aria-label="프레임 이동"
        aria-valuetext={formatMs(msOf(frame))}
        className="scrub-range w-full"
      />
      <div className="flex flex-wrap items-center gap-1.5">
        <Button size="sm" onClick={() => setFrame(clampIdx(frame - 1))} aria-label="이전 프레임">
          ◀
        </Button>
        <Button size="sm" onClick={() => setFrame(clampIdx(frame + 1))} aria-label="다음 프레임">
          ▶
        </Button>
        <span className="ml-1 text-sup text-ink-3">주요 장면</span>
        {jumps.map((j) => (
          <Chip key={j.label} pressed={j.i !== null && clampIdx(j.i) === frame} disabled={j.i === null} onClick={() => j.i !== null && setFrame(clampIdx(j.i))}>
            {j.label}
          </Chip>
        ))}
      </div>
      <div className="flex flex-wrap gap-2 border-t border-line pt-3">
        <Button size="sm" onClick={() => onSetFoot(frame)}>
          이 프레임을 앞발 착지로 지정
        </Button>
        <Button size="sm" onClick={() => onSetEvent(frame)}>
          이 프레임을 {motion === "pitch" ? "릴리스로" : "손 최고 속도 시점으로"} 지정
        </Button>
      </div>
    </section>
  );
}

function Nearest({ near, motion }: { near: RefRow[]; motion: MotionKind }) {
  return (
    <Card as="section" pad="p" className="flex flex-col gap-4" aria-labelledby="nearest-title">
      <div>
        <h2 id="nearest-title" className="text-h3 text-ink">
          타이밍이 비슷한 측정 선수
        </h2>
        <p className="mt-1 text-sup text-ink-3">
          앞발 착지 뒤 타이밍이 이 영상과 가장 비슷한 측정 선수 기록이에요. 3D로 그 동작의 힘 흐름을 참고해 보세요(내 몸의 힘을 잰 값이 아니에요).
        </p>
      </div>
      <div className="grid gap-3 tablet:grid-cols-3">
        {near.map((r) => {
          const body = (
            <>
              <span className="flex items-center justify-between gap-2">
                <span className="font-mono text-h4 text-ink">#{shortId(r.id)}</span>
                {r.level && <Badge>{levelLabel(r.level, true)}</Badge>}
              </span>
              <span className="flex flex-wrap items-baseline gap-1.5">
                <span className="font-mono text-h3 tabular-nums text-ink">
                  <Speed kmh={r.mph !== null ? mphToKmh(r.mph) : null} />
                </span>
                <span className="text-sup text-ink-3">{motion === "pitch" ? "구속" : "타구 속도"}</span>
                <EvidenceBadge kind="실측" />
              </span>
              <span className="flex flex-wrap items-center gap-1.5 text-sup text-ink-3">
                <span>
                  앞발 착지 → 손 <span className="font-mono tabular-nums">{r.footMs !== null ? Math.round(-r.footMs) : "—"}</span> ms
                  {motion === "swing" && r.footMs !== null && r.pelvisTurn !== null && (
                    <>
                      {" "}
                      · 골반 <span className="font-mono tabular-nums">{Math.round(r.pelvisTurn - r.footMs)}</span> ms
                    </>
                  )}
                </span>
                <EvidenceBadge kind="계산" />
              </span>
            </>
          );
          // 3D 파일이 없는 기록(샘플 전용 모드)은 링크 대신 "3D 없음"(lib/trial.ts canOpenTrial, /explore와 같은 판별)
          return canOpenTrial(r.id) ? (
            <CardLink key={r.id} href={`/trial/${r.id}`} pad="sm" variant="inset" className="gap-2.5">
              {body}
              <span className="mt-auto text-lab text-ink-2">3D 힘 흐름 보기 →</span>
            </CardLink>
          ) : (
            <Card key={r.id} pad="sm" variant="inset" className="flex flex-col gap-2.5">
              {body}
              <span className="mt-auto text-sup text-ink-3" title="이 기록의 3D 파일은 앱에 들어 있지 않아요">
                3D 없음
              </span>
            </Card>
          );
        })}
      </div>
    </Card>
  );
}

function Method({ res, ex, detectRate, motion, refData }: { res: ChainResult; ex: Extraction; detectRate: number; motion: MotionKind; refData: ChainRef | null }) {
  const rows = refData?.[motion] ?? [];
  const errFoot = rows
    .map((r) => r.errFoot)
    .filter((v): v is number => v !== null)
    .map(Math.abs);
  return (
    <details className="group card">
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 rounded-card px-5 py-3 text-h4 text-ink">
        <span>계산 방법과 한계</span>
        <span className="text-sup font-normal text-ink-3 group-open:hidden">펼치기 +</span>
        <span className="hidden text-sup font-normal text-ink-3 group-open:inline">접기 −</span>
      </summary>
      <div className="grid gap-4 border-t border-line p-5 tablet:grid-cols-2">
        <ul className="flex list-disc flex-col gap-2 pl-4 text-sup text-ink-2">
          <li>
            자세 추정: MediaPipe Pose Landmarker({ex.model === "lite" ? "Lite" : "Full"}, {ex.delegate}). 배트와 공은 보지 않고 사람 관절 33개의 3D 좌표를 프레임마다 구해요. 빈 스윙도 분석해요.
          </li>
          <li>필터: 2차 Butterworth 저역 통과 {res.cutoffHz.toFixed(1)} Hz를 앞뒤 두 번 적용해요(시간 지연 없음).</li>
          <li>회전 속도: 골반선(양 엉덩이)과 어깨선(양 어깨)을 수평면에 투영한 각도의 변화율이에요.</li>
          <li>
            {motion === "pitch" ? "팔: 던지는 쪽 팔꿈치가 펴지는 속도예요." : "팔: 앞쪽 위팔(어깨 → 팔꿈치)의 회전 속도예요."} 손: 손목의 이동 속도예요.
          </li>
          <li>
            기준 시점(0 ms): 손 최고 속도 시점이에요.{" "}
            {motion === "swing" ? "측정 데이터에서 임팩트보다 약 70 ms 빨라요." : "측정 데이터에서 릴리스보다 약 17 ms 빨라요."} 손 속도는 골반 중심을 기준으로 화면 평면 성분만 써요.
          </li>
          <li>측정 선수 기준: 모션캡처 좌표도 위와 같은 방식으로 계산해 같은 기준으로 비교해요.</li>
        </ul>
        <ul className="flex list-disc flex-col gap-2 pl-4 text-sup text-ink-2">
          <li>
            분석 프레임 {ex.frames.length}개({ex.scannedS.toFixed(2)}초 구간), 실제 시간 기준 {Math.round(ex.hz)} Hz(1프레임 = {(1000 / ex.hz).toFixed(1)} ms), 사람 인식{" "}
            {Math.round(detectRate * 100)}%.
          </li>
          <li>빈 스윙은 배트 무게가 없어 실제 스윙보다 손이 빨리 돌 수 있어요. 측정 선수 기준은 실제 타격 스윙이에요.</li>
          <li>
            측정 선수 기록을 3D 모델로 만든 영상으로 검증했어요. 앞발 착지와 손 최고 속도 시점은 모션캡처와 약 20 ms 이내로 맞았고, 타격의 골반 45° 회전도 10 ms 이내로 맞았어요. 몸통 회전, 분리각, 투구의 골반 회전은 오차가 커 참고로만 보여 줘요.
          </li>
          {errFoot.length > 0 && <li>측정 선수 모션캡처에서 앞발 착지를 자동으로 찾았을 때 실제 착지 시점과의 오차 중앙값은 {Math.round(quantile(errFoot, 0.5))} ms예요.</li>}
          <li>실제 휴대폰 촬영 영상의 오차(같은 동작 반복 측정, 마커 모션캡처 대비 오차)는 아직 검증하지 않았어요.</li>
          <li>힘의 크기(N, W)는 영상으로 잴 수 없어서 표시하지 않아요.</li>
          <li>측정 데이터: Driveline OpenBiomechanics Project, CC BY-NC-SA 4.0.</li>
        </ul>
      </div>
    </details>
  );
}
