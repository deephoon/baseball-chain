"use client";

// 휴대폰 영상 → 힘 전달 순서 진단 화면
// 흐름: 영상 고르기 → 분석 설정(동작·손·속도·구간) → 자세 추정 → 결과(프로 분포 비교, 비슷한 프로 기록)
// 표시 원칙: 순서와 타이밍만 표시하고 힘의 크기는 제외, 결과는 모두 추정값으로 표기함

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  POST_EVENT_MS,
  computeChain,
  nearestTrials,
  percentileOf,
  quantile,
  type ChainKey,
  type ChainRef,
  type ChainResult,
  type RefRow,
} from "@/lib/chain";
import { LEVEL_LABELS } from "@/lib/levels";
import { kmh } from "@/lib/trial";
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
import CaptureGuide from "./CaptureGuide";
import Lift3D from "./Lift3D";
import SessionRecord from "./SessionRecord";
import { Badge, Button, Card, CardHeader, EvidenceBadge, Segmented, cx } from "./ui";

type Speed = "real" | "x4" | "x8";
type Stage =
  | { kind: "idle" }
  | { kind: "ready" }
  | { kind: "running"; done: number; total: number; note: string }
  | { kind: "done"; ex: Extraction }
  | { kind: "error"; message: string };

const KEY_LABEL: Record<MotionKind, Record<ChainKey, string>> = {
  swing: { pelvis: "골반", torso: "몸통(어깨선)", arm: "앞팔", hand: "손" },
  pitch: { pelvis: "골반", torso: "몸통(어깨선)", arm: "팔꿈치 펴짐", hand: "손" },
};
const KEY_COLOR: Record<ChainKey, string> = { pelvis: "#8c8c8c", torso: "#b4b4b4", arm: "#d4d4d4", hand: "#ffffff" };
const EVENT_LABEL: Record<MotionKind, string> = { swing: "손 최고 속도 시점", pitch: "릴리스(추정)" };
const EVENT_SHORT: Record<MotionKind, string> = { swing: "손 최고 속도 시점", pitch: "릴리스(추정)" };
const MAX_SECONDS = 10; // 긴 영상도 동작 구간(약 1.3초)만 정밀 분석함

function formatMs(ms: number): string {
  const r = Math.round(ms);
  if (r === 0) return "0 ms";
  return r < 0 ? `−${Math.abs(r)} ms` : `${r} ms`;
}

let refPromise: Promise<ChainRef> | null = null;
function loadRef() {
  refPromise ??= fetch("/data/chain-ref.json").then((r) => {
    if (!r.ok) throw new Error("프로 기준표를 불러오지 못했습니다.");
    return r.json() as Promise<ChainRef>;
  });
  return refPromise;
}

export default function VideoDiagnosis() {
  const [file, setFile] = useState<File | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [motion, setMotion] = useState<MotionKind>("swing");
  const [side, setSide] = useState<Side>("R");
  const [speed, setSpeed] = useState<Speed>("real");
  const [model, setModel] = useState<ModelKind>("lite");
  const [fileFps, setFileFps] = useState<number | null>(null);
  const [duration, setDuration] = useState(0);
  const [range, setRange] = useState<[number, number]>([0, 0]);
  const [stage, setStage] = useState<Stage>({ kind: "idle" });
  const [ref, setRef] = useState<ChainRef | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    loadRef().then(setRef).catch(() => setRef(null));
  }, []);

  useEffect(() => () => {
    if (url) URL.revokeObjectURL(url);
  }, [url]);

  const onPick = (f: File | null) => {
    if (!f) return;
    if (!f.type.startsWith("video/")) {
      setStage({ kind: "error", message: "영상 파일이 아닙니다. MP4나 MOV 파일을 골라 주세요." });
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
    setStage({ kind: "running", done: 0, total: frameCount, note: "자세 추정 모델을 준비하는 중입니다…" });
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
            note: phase === "scan" ? "1/2 동작 구간을 찾는 중입니다…" : "2/2 동작 구간의 관절 위치를 찾는 중입니다…",
          }),
      });
      // 디버그·검증용 마지막 추출 결과 보관
      (window as unknown as { __bcExtraction?: unknown }).__bcExtraction = { ex, motion, side, ms: performance.now() - t0 };
      setStage({ kind: "done", ex });
    } catch (e) {
      if ((e as Error).name === "AbortError") setStage({ kind: "ready" });
      else setStage({ kind: "error", message: (e as Error).message || "분석 중 오류가 생겼습니다." });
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
        refData={ref}
        onBack={() => setStage({ kind: "ready" })}
        onNew={reset}
      />
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <Card as="section">
        <CardHeader
          title={file ? "분석 설정" : "영상 고르기"}
          hint={file ? file.name : "영상은 이 기기 안에서만 분석하며 서버로 보내지 않습니다."}
          right={file ? <Button size="sm" variant="ghost" onClick={reset}>다른 영상</Button> : undefined}
        />
        <div className="p-4 md:p-5">
          {!file ? (
            <div className="flex flex-col gap-4">
              <DropZone onPick={onPick} />
              <div className="flex flex-wrap items-center gap-2 text-xs text-ink-3">
                <span className="font-medium text-ink-2">권장 촬영 조건</span>
                <Badge>가슴 쪽 옆면</Badge>
                <Badge>전신·발끝 포함</Badge>
                <Badge>카메라 고정</Badge>
                <Badge>슬로모션 120~240fps</Badge>
              </div>
            </div>
          ) : (
            <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
              <div className="overflow-hidden rounded-xl border border-line bg-black">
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
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-1">
                  <Field label="동작">
                    <Segmented<MotionKind>
                      label="동작"
                      value={motion}
                      onChange={setMotion}
                      options={[{ value: "swing", label: "타격" }, { value: "pitch", label: "투구" }]}
                    />
                  </Field>
                  <Field label={motion === "swing" ? "타석 (손 방향)" : "던지는 손"}>
                    <Segmented<Side>
                      label="손 방향"
                      value={side}
                      onChange={setSide}
                      options={[
                        { value: "R", label: "오른손" },
                        { value: "L", label: "왼손" },
                      ]}
                    />
                  </Field>
                </div>

                <Field
                  label="영상 속도"
                  hint={
                    fileFps === null
                      ? "초당 장면 수(fps)를 확인하는 중입니다. 메신저로 옮긴 슬로모션 영상이면 ×4 또는 ×8을 고릅니다."
                      : `파일 ${fileFps}fps → 실제 시간 기준 ${realHz}fps로 계산합니다. 메신저로 옮긴 슬로모션 영상이면 ×4 또는 ×8을 고릅니다.`
                  }
                >
                  <Segmented<Speed>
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
                  label="처리 방식"
                  hint={
                    model === "lite"
                      ? "가벼운 모델(약 6 MB)입니다. 휴대폰에서도 빠르게 처리합니다."
                      : "큰 모델(약 9 MB)입니다. 느리지만 관절 위치를 더 정확하게 찾습니다."
                  }
                >
                  <Segmented<ModelKind>
                    label="처리 방식"
                    value={model}
                    onChange={(m) => {
                      setModel(m);
                      loadLandmarker(m).catch(() => undefined);
                    }}
                    options={[{ value: "lite", label: "빠르게" }, { value: "full", label: "정밀하게" }]}
                  />
                </Field>

                <Field
                  label="분석 구간"
                  hint={
                    fileFps
                      ? `${range[0].toFixed(2)}초 ~ ${range[1].toFixed(2)}초 · ${frameCount}장면 (최대 ${MAX_SECONDS}초, 동작 구간 자동 탐색)`
                      : `${range[0].toFixed(2)}초 ~ ${range[1].toFixed(2)}초 · 장면 수 확인 중`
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
                    <div className="flex flex-col gap-2.5" aria-live="polite">
                      <div className="h-2 overflow-hidden rounded-full bg-raised">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-heat-1 via-heat-3 to-heat-4 transition-[width] duration-150 ease-out"
                          style={{ width: `${(stage.done / Math.max(1, stage.total)) * 100}%` }}
                        />
                      </div>
                      <p className="font-mono text-xs tabular-nums text-ink-2">
                        {stage.note} ({stage.done}/{stage.total})
                      </p>
                      <Button size="sm" variant="secondary" onClick={() => abortRef.current?.abort()}>취소</Button>
                    </div>
                  ) : (
                    <Button
                      variant="primary"
                      size="lg"
                      disabled={!fileFps || frameCount < 20}
                      onClick={run}
                      className="w-full"
                    >
                      힘 전달 진단 시작
                    </Button>
                  )}
                </div>
                {stage.kind === "error" && <Notice level="error" text={stage.message} />}
              </div>
            </div>
          )}
          {!file && stage.kind === "error" && <div className="mt-4"><Notice level="error" text={stage.message} /></div>}
        </div>
      </Card>

      <CaptureGuide compact={Boolean(file)} />
    </div>
  );
}

// ---------- 입력 부품 ----------

function DropZone({ onPick }: { onPick: (f: File | null) => void }) {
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
        "group flex cursor-pointer flex-col items-center justify-center gap-4 rounded-xl border border-dashed px-6 py-12 text-center transition-[background-color,border-color] duration-150 ease-out focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[#f0abfc]",
        over ? "border-heat-4 bg-heat-4/[0.06]" : "border-line-strong bg-raised/25 hover:border-ink-3 hover:bg-raised/50",
      )}
    >
      <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-line bg-raised text-ink-2 transition-colors duration-150 group-hover:text-ink">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
          <rect x="3" y="5" width="13" height="14" rx="2" />
          <path d="M16 10l5-3v10l-5-3" />
        </svg>
      </div>
      <div>
        <p className="text-base font-semibold text-ink">스윙이나 투구 영상을 고릅니다</p>
        <p className="mt-1.5 text-sm leading-relaxed text-ink-2">
          배트와 공이 없어도 빈 스윙으로 분석합니다. MP4 · MOV, 동작 1회
        </p>
      </div>
      <span className="inline-flex min-h-11 items-center justify-center rounded-lg bg-ink px-5 text-sm font-medium text-canvas transition-[background-color,transform] duration-150 ease-out group-hover:bg-white group-active:scale-[0.98]">
        영상 파일 선택
      </span>
      <p className="text-xs text-ink-3">또는 이 영역으로 파일을 끌어 놓습니다</p>
      <input type="file" accept="video/*" className="sr-only" onChange={(e) => onPick(e.target.files?.[0] ?? null)} />
    </label>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="mb-2 text-xs font-medium text-ink-2">{label}</p>
      {children}
      {hint && <p className="mt-2 text-xs leading-relaxed text-ink-3">{hint}</p>}
    </div>
  );
}

function RangePicker({ duration, value, max, onChange }: { duration: number; value: [number, number]; max: number; onChange: (v: [number, number]) => void }) {
  const step = 0.01;
  const d = Math.max(duration, 0.01);
  return (
    <div className="flex flex-col gap-1.5 rounded-xl border border-line bg-raised/40 px-3 py-2.5">
      <label className="grid grid-cols-[36px_1fr_44px] items-center gap-2 text-xs">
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
          className="scrub w-full"
        />
        <span className="text-right font-mono tabular-nums text-ink-3">{value[0].toFixed(2)}초</span>
      </label>
      <label className="grid grid-cols-[36px_1fr_44px] items-center gap-2 text-xs">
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
          className="scrub w-full"
        />
        <span className="text-right font-mono tabular-nums text-ink-3">{value[1].toFixed(2)}초</span>
      </label>
    </div>
  );
}

function Notice({ level, text }: QualityIssue) {
  return (
    <p
      role={level === "error" ? "alert" : "status"}
      className={cx(
        "rounded-xl border px-4 py-3 text-xs leading-relaxed",
        level === "error"
          ? "border-ink-3 bg-raised text-ink"
          : "border-line-strong bg-raised/60 text-ink-2",
      )}
    >
      {text}
    </p>
  );
}

// ---------- 결과 ----------

type Metric = {
  key: string;
  label: string;
  unit: string;
  mine: number | null;
  pro: (r: RefRow) => number | null;
  reliability: "높음" | "중간" | "낮음";
  hint: string;
};

function Result({
  ex,
  motion,
  side,
  url,
  refData,
  onBack,
  onNew,
}: {
  ex: Extraction;
  motion: MotionKind;
  side: Side;
  url: string | null;
  refData: ChainRef | null;
  onBack: () => void;
  onNew: () => void;
}) {
  const [eventHint, setEventHint] = useState<number | undefined>(undefined);
  const [footHint, setFootHint] = useState<number | null | undefined>(undefined);
  const [picked, setFrame] = useState<number | null>(null);
  // 3D 보정(실험, 선택): 기본 결과는 그대로 두고, 보정한 3D로 계산한 결과를 따로 보여 주고 기록합니다.
  const [liftedRes, setLiftedRes] = useState<ChainResult | null>(null);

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
  const rows = useMemo(() => (refData ? refData[motion] : []), [refData, motion]);
  const top = useMemo(() => {
    const withMph = rows.filter((r) => r.mph !== null).sort((a, b) => b.mph! - a.mph!);
    return withMph.slice(0, Math.max(1, Math.floor(withMph.length / 3)));
  }, [rows]);

  const extraIssues: QualityIssue[] = [];
  if (res && res.footMs !== null && -res.footMs > 600) {
    extraIssues.push({
      level: "warn",
      text: "앞발 착지에서 기준 순간까지 시간이 프로보다 훨씬 깁니다. 슬로모션 영상이라면 설정에서 '느리게 ×4/×8'로 다시 분석합니다.",
    });
  }
  if (res && res.footIdx === null) {
    extraIssues.push({
      level: "warn",
      text: "앞발이 닿은 순간(앞발 착지)을 찾지 못했습니다. 아래 장면 확인에서 직접 지정할 수 있습니다.",
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="secondary" onClick={onBack}>← 설정으로</Button>
        <Button size="sm" variant="ghost" onClick={onNew}>새 영상</Button>
        <span className="flex items-center gap-2 text-xs text-ink-3 sm:ml-auto">
          <EvidenceBadge kind="추정" /> 영상 기반 추정 · 힘의 크기는 표시하지 않습니다
        </span>
      </div>

      {[...quality.issues, ...extraIssues].length > 0 && (
        <div className="flex flex-col gap-2">
          {[...quality.issues, ...extraIssues].map((i) => (
            <Notice key={i.text} {...i} />
          ))}
        </div>
      )}

      {!res ? (
        <Card className="flex flex-col items-start gap-2 p-6">
          <p className="text-base font-semibold text-ink">이 영상으로는 진단할 수 없습니다.</p>
          <p className="text-sm leading-relaxed text-ink-2">
            위 안내를 확인하고 촬영 가이드에 맞춰 다시 찍은 뒤 시도합니다.
          </p>
        </Card>
      ) : (
        <>
          <Verdict res={res} rows={rows} top={top} motion={motion} />
          <div className="grid gap-6 lg:grid-cols-2">
            <FrameReview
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
              edited={eventHint !== undefined || footHint !== undefined}
            />
            <SequenceChart res={res} rows={rows} motion={motion} />
          </div>
          <MetricTable res={res} rows={rows} motion={motion} />
          <Nearest res={res} rows={rows} motion={motion} />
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
            manualEvents={eventHint !== undefined || footHint !== undefined}
          />
          <Method res={res} ex={ex} detectRate={quality.detectRate} motion={motion} refData={refData} />
        </>
      )}
    </div>
  );
}

// 검증된 지표 2개(앞발 착지 → 손 최고 속도 시점, 앞발 착지 → 골반 45° 회전) 기준 타이밍 판정
function tempoOf(res: ChainResult) {
  const footToHand = res.footMs !== null ? -res.footMs : null;
  const footToPelvis = res.footMs !== null && Number.isFinite(res.turn.pelvis) ? res.turn.pelvis - res.footMs : null;
  return { footToHand, footToPelvis };
}
const proFootToHand = (r: RefRow) => (r.footMs !== null ? -r.footMs : null);
const proFootToPelvis = (r: RefRow) => (r.footMs !== null && r.pelvisTurn !== null ? r.pelvisTurn - r.footMs : null);

function Verdict({ res, rows, top, motion }: { res: ChainResult; rows: RefRow[]; top: RefRow[]; motion: MotionKind }) {
  const { footToHand, footToPelvis } = tempoOf(res);
  const band = (f: (r: RefRow) => number | null) => {
    const v = rows.map(f).filter((x): x is number => x !== null);
    return {
      lo: quantile(v, 0.1),
      med: quantile(v, 0.5),
      hi: quantile(v, 0.9),
      topMed: quantile(top.map(f).filter((x): x is number => x !== null), 0.5),
    };
  };
  const hand = band(proFootToHand);
  const pelvis = band(proFootToPelvis);
  // 투구는 던지는 쪽 팔 가림으로 골반 회전 시각 오차가 커 판정에서 제외함
  const usePelvis = motion === "swing";
  const missing = footToHand === null || (usePelvis && footToPelvis === null);
  const handOut = footToHand !== null && (footToHand < hand.lo || footToHand > hand.hi);
  const pelvisEarly = usePelvis && footToPelvis !== null && footToPelvis < pelvis.lo;
  const pelvisLate = usePelvis && footToPelvis !== null && footToPelvis > pelvis.hi;
  const ok = !missing && !handOut && !pelvisEarly && !pelvisLate;
  const fmt = (v: number) => `${Math.round(v)} ms`;
  const title = missing
    ? "앞발이 닿은 순간(앞발 착지)을 찾지 못해 타이밍을 계산하지 못했습니다."
    : pelvisEarly
      ? footToPelvis! < 0
        ? `골반이 앞발 착지 ${fmt(-footToPelvis!)} 전에 이미 돌기 시작했습니다.`
        : `골반이 앞발 착지 뒤 ${fmt(footToPelvis!)} 만에 돌았습니다. 프로보다 이릅니다.`
      : pelvisLate
        ? `골반이 앞발 착지 뒤 ${fmt(footToPelvis!)} 뒤에 돌았습니다. 프로보다 늦습니다.`
        : usePelvis
          ? `앞발 착지 → 골반 회전 ${fmt(footToPelvis!)} → 손 최고 속도 시점 ${fmt(footToHand!)}.`
          : `앞발 착지에서 릴리스(추정)까지 ${fmt(footToHand!)}입니다.`;
  const detail = missing
    ? "아래 장면 확인에서 앞발이 땅에 닿는 장면을 직접 지정합니다."
    : (usePelvis
        ? `프로 기록 가운데 80%는 앞발이 닿은 뒤 ${fmt(pelvis.lo)}~${fmt(pelvis.hi)}에 골반이 45° 돌고, ${fmt(hand.lo)}~${fmt(hand.hi)}에 손이 가장 빨라집니다(상위 1/3 타구 속도 중앙값: ${fmt(pelvis.topMed)}, ${fmt(hand.topMed)}). `
        : `프로 기록 가운데 80%는 ${fmt(hand.lo)}~${fmt(hand.hi)}입니다(상위 1/3 구속 중앙값: ${fmt(hand.topMed)}). 투구의 골반·몸통 타이밍은 영상 1개로 정확히 재지 못해 참고용으로만 보여 줍니다. `) +
      (pelvisEarly
        ? "골반이 일찍 열리면 몸통이 함께 돌아 힘이 미리 새어 나갑니다. 앞발이 땅을 잡은 뒤 골반을 돌리는 흐름을 확인합니다."
        : pelvisLate
          ? "골반 회전이 늦으면 팔이 먼저 나가기 쉽습니다. 앞발이 닿은 직후 골반이 이어서 도는지 확인합니다."
          : handOut
            ? footToHand! > hand.hi
              ? "앞발 착지부터 손 최고 속도 시점까지 프로보다 오래 걸립니다."
              : "앞발 착지부터 손 최고 속도 시점까지 프로보다 짧습니다."
            : "타이밍이 프로 범위 안에 있습니다.");
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-col gap-5 p-5 md:flex-row md:items-center md:p-6">
        <div
          className={cx(
            "flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-xl font-semibold",
            missing ? "bg-raised text-ink-2 ring-1 ring-inset ring-line-strong" : ok ? "bg-ink text-canvas" : "bg-raised text-ink ring-1 ring-inset ring-ink",
          )}
          aria-hidden="true"
        >
          {missing ? "?" : ok ? "✓" : "!"}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <p className="text-xs font-medium text-ink-3">타이밍 진단</p>
            <EvidenceBadge kind="추정" />
          </div>
          <h2 className="mt-1.5 text-xl font-semibold leading-snug text-ink md:text-2xl">{title}</h2>
          <p className="mt-2 text-sm leading-relaxed text-ink-2">{detail}</p>
        </div>
        {!missing && (
          <div className={cx("grid shrink-0 gap-3", usePelvis ? "grid-cols-2 md:w-[280px]" : "grid-cols-1 md:w-[150px]")}>
            {usePelvis && <MiniStat label="앞발 착지 → 골반 45°" value={footToPelvis!} lo={pelvis.lo} hi={pelvis.hi} />}
            <MiniStat label="앞발 착지 → 손 최고 속도" value={footToHand!} lo={hand.lo} hi={hand.hi} />
          </div>
        )}
      </div>
    </Card>
  );
}

function MiniStat({ label, value, lo, hi }: { label: string; value: number; lo: number; hi: number }) {
  const out = value < lo || value > hi;
  return (
    <div className="rounded-xl border border-line bg-raised/50 p-3">
      <p className={cx("text-2xl font-semibold tabular-nums", out ? "text-ink underline decoration-dotted underline-offset-4" : "text-ink")}>
        {Math.round(value)}
        <span className="ml-0.5 text-xs font-normal text-ink-3">ms</span>
      </p>
      <p className="mt-1 text-xs text-ink-2">{label}</p>
      <p className="mt-0.5 font-mono text-xs tabular-nums text-ink-3">프로 {Math.round(lo)}~{Math.round(hi)} ms</p>
    </div>
  );
}

// 동작 순서 타임라인: 내 영상(점) vs 프로 가운데 50% 막대·중앙값 선 (기준 = 0 ms)
function SequenceChart({ res, rows, motion }: { res: ChainResult; rows: RefRow[]; motion: MotionKind }) {
  const pelvisOk = motion === "swing";
  const items: { label: string; color: string; mine: number | null; pro: (number | null)[]; note?: string }[] = [
    { label: "앞발 착지", color: "#6e6e6e", mine: res.footMs, pro: rows.map((r) => r.footMs) },
    { label: "골반 45°", color: KEY_COLOR.pelvis, mine: Number.isFinite(res.turn.pelvis) ? res.turn.pelvis : null, pro: rows.map((r) => r.pelvisTurn), note: pelvisOk ? undefined : "참고" },
    { label: "몸통 45°", color: KEY_COLOR.torso, mine: Number.isFinite(res.turn.torso) ? res.turn.torso : null, pro: rows.map((r) => r.torsoTurn), note: "참고" },
    { label: EVENT_SHORT[motion], color: KEY_COLOR.hand, mine: 0, pro: [] },
  ];
  const all = items.flatMap((it) => (it.mine !== null ? [it.mine] : []));
  const lo = Math.min(-300, ...all) - 20;
  const hi = Math.max(60, ...all) + 20;
  const W = 520, L = 122, R = 18, rowH = 38, top = 16;
  const x = (ms: number) => L + ((ms - lo) / (hi - lo)) * (W - L - R);
  const H = top + rowH * items.length + 24;
  const ticks: number[] = [];
  for (let t = Math.ceil(lo / 100) * 100; t <= hi; t += 100) ticks.push(t);
  return (
    <Card>
      <CardHeader
        title="동작 순서 타임라인"
        hint={`${EVENT_LABEL[motion]} = 0 ms. 점은 내 영상, 막대는 프로 기록의 가운데 50%입니다. "참고"는 영상 1개로 정확히 재기 어려운 값입니다.`}
      />
      <div className="p-4 md:p-5">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="앞발 착지, 골반 회전, 손 최고 속도 시점의 시각 비교">
          {ticks.map((t) => (
            <g key={t}>
              <line x1={x(t)} x2={x(t)} y1={top - 4} y2={top + rowH * items.length} stroke={t === 0 ? "#8c8c8c" : "#262626"} strokeDasharray={t === 0 ? "" : "2 3"} />
              <text x={x(t)} y={H - 4} fill="#8c8c8c" fontSize="11" textAnchor="middle">
                {t < 0 ? `−${Math.abs(t)}` : t}
              </text>
            </g>
          ))}
          {items.map((it, i) => {
            const y = top + i * rowH + rowH / 2;
            const p = it.pro.filter((v): v is number => v !== null);
            const faded = it.note === "참고";
            return (
              <g key={it.label} opacity={faded ? 0.65 : 1}>
                <text x={0} y={y + 4} fill="#b4b4b4" fontSize="11.5">
                  {it.label}
                  {it.note && <tspan fill="#8c8c8c" fontSize="10.5"> ({it.note})</tspan>}
                </text>
                {p.length > 0 && (
                  <>
                    <rect x={x(quantile(p, 0.25))} y={y - 6} width={Math.max(2, x(quantile(p, 0.75)) - x(quantile(p, 0.25)))} height={12} rx={3} fill={it.color} opacity={0.22} />
                    <line x1={x(quantile(p, 0.5))} x2={x(quantile(p, 0.5))} y1={y - 8} y2={y + 8} stroke={it.color} strokeWidth={2} opacity={0.65} />
                  </>
                )}
                {it.mine !== null && (
                  <>
                    <circle cx={x(it.mine)} cy={y} r={6} fill={it.color} stroke="#0a0a0a" strokeWidth={2} />
                    <text x={x(it.mine)} y={y - 10} fill="#ededed" fontSize="11" textAnchor="middle">
                      {it.mine < 0 ? `−${Math.abs(Math.round(it.mine))}` : Math.round(it.mine)}
                    </text>
                  </>
                )}
              </g>
            );
          })}
        </svg>
      </div>
    </Card>
  );
}

function MetricTable({ res, rows, motion }: { res: ChainResult; rows: RefRow[]; motion: MotionKind }) {
  const L = KEY_LABEL[motion];
  const { footToHand, footToPelvis } = tempoOf(res);
  const metrics: Metric[] = [
    { key: "fh", label: "앞발 착지 → 손 최고 속도 시점", unit: "ms", mine: footToHand, pro: proFootToHand, reliability: "높음", hint: "앞발이 닿은 뒤 손이 가장 빨라지기까지 걸린 시간입니다." },
    { key: "fp", label: "앞발 착지 → 골반 45° 회전", unit: "ms", mine: footToPelvis, pro: proFootToPelvis, reliability: motion === "pitch" ? "낮음" : "높음", hint: "음수이면 앞발이 닿기 전에 골반이 이미 돌았습니다." },
    { key: "tp", label: `${L.pelvis} → ${L.torso} 순서(참고)`, unit: "ms", mine: res.gaps.torsoPelvis, pro: (r) => r.tp, reliability: "낮음", hint: "영상 1개로는 어깨가 골반을 따라가는 것처럼 보여 순서가 흔들립니다." },
    { key: "sepMax", label: "골반–어깨 최대 분리각(참고)", unit: "°", mine: res.sepMaxDeg, pro: (r) => r.sepMax, reliability: "낮음", hint: "단일 영상에서는 실제보다 작게 측정됩니다." },
    {
      key: "knee",
      label: "앞무릎 변화(참고)",
      unit: "°",
      mine: res.kneeFootDeg !== null ? res.kneeEventDeg - res.kneeFootDeg : null,
      pro: (r) => (r.kneeFoot !== null ? r.kneeEvent - r.kneeFoot : null),
      reliability: "낮음",
      hint: "양수이면 앞무릎이 펴지며 버텼다는 뜻입니다.",
    },
  ];
  return (
    <Card>
      <CardHeader
        title="프로 분포와 비교"
        hint={`Driveline OpenBiomechanics ${motion === "pitch" ? "투구" : "타격"} 기록 ${rows.length}개에 같은 계산을 적용했습니다.`}
        right={<EvidenceBadge kind="추정" />}
      />
      <div className="overflow-x-auto p-2 md:p-3">
        <table className="w-full min-w-[640px] text-sm">
          <thead>
            <tr className="text-left text-xs text-ink-3">
              <th scope="col" className="px-3 py-2.5 font-medium">지표</th>
              <th scope="col" className="px-3 py-2.5 text-right font-medium">내 값</th>
              <th scope="col" className="px-3 py-2.5 text-right font-medium">프로 중앙값</th>
              <th scope="col" className="w-[36%] px-3 py-2.5 font-medium">프로 분포 안의 위치</th>
              <th scope="col" className="px-3 py-2.5 font-medium">신뢰도</th>
            </tr>
          </thead>
          <tbody>
            {metrics.map((m) => {
              const vals = rows.map(m.pro).filter((v): v is number => v !== null);
              const q = (p: number) => quantile(vals, p);
              const pct = m.mine !== null ? percentileOf(vals, m.mine) : NaN;
              return (
                <tr key={m.key} className="border-t border-line align-middle">
                  <td className="px-3 py-3.5">
                    <p className="font-medium text-ink">{m.label}</p>
                    <p className="mt-0.5 text-xs leading-relaxed text-ink-3">{m.hint}</p>
                  </td>
                  <td className="px-3 py-3.5 text-right font-mono tabular-nums text-ink">
                    {m.mine === null ? "—" : `${Math.round(m.mine)} ${m.unit}`}
                  </td>
                  <td className="px-3 py-3.5 text-right font-mono tabular-nums text-ink-2">
                    {vals.length ? `${Math.round(q(0.5))} ${m.unit}` : "—"}
                    {vals.length > 0 && (
                      <p className="mt-0.5 text-xs text-ink-3">
                        {Math.round(q(0.25))}~{Math.round(q(0.75))}
                      </p>
                    )}
                  </td>
                  <td className="px-3 py-3.5">
                    {vals.length > 0 && m.mine !== null ? (
                      <RangeBar vals={vals} mine={m.mine} pct={pct} muted={m.reliability === "낮음"} />
                    ) : (
                      <span className="text-xs text-ink-3">비교할 수 없습니다</span>
                    )}
                  </td>
                  <td className="px-3 py-3.5">
                    <Badge tone={m.reliability === "높음" ? "strong" : "neutral"}>
                      {m.reliability}
                    </Badge>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function RangeBar({ vals, mine, pct, muted = false }: { vals: number[]; mine: number; pct: number; muted?: boolean }) {
  const lo = quantile(vals, 0.02), hi = quantile(vals, 0.98);
  const pos = (v: number) => Math.min(100, Math.max(0, ((v - lo) / (hi - lo || 1)) * 100));
  const q1 = pos(quantile(vals, 0.25)), q3 = pos(quantile(vals, 0.75)), med = pos(quantile(vals, 0.5));
  const out = mine < lo || mine > hi;
  return (
    <div className="flex items-center gap-3">
      <div className="relative h-2 flex-1 rounded-full bg-raised">
        <div className="absolute inset-y-0 rounded-full bg-ink-3/40" style={{ left: `${q1}%`, width: `${q3 - q1}%` }} />
        <div className="absolute -inset-y-1 w-px bg-ink-2" style={{ left: `${med}%` }} />
        <div
          className={cx(
            "absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-canvas",
            muted ? "bg-ink-3" : out ? "bg-canvas ring-2 ring-ink" : "bg-ink",
          )}
          style={{ left: `${pos(mine)}%` }}
        />
      </div>
      <span className="w-12 text-right font-mono text-xs tabular-nums text-ink-3">
        {Number.isFinite(pct) ? `${Math.round(pct)}%` : ""}
      </span>
    </div>
  );
}

function FrameReview({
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
    const c = canvas.current, v = video.current;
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
    const ox = (w - ex.width * s) / 2, oy = (h - ex.height * s) / 2;
    const P = (k: number) => [ox + f.image![k * 3] * ex.width * s, oy + f.image![k * 3 + 1] * ex.height * s] as const;
    ctx.lineWidth = 3 * devicePixelRatio;
    ctx.lineCap = "round";
    for (const [a, b] of BONES) {
      const va = f.image[a * 3 + 2], vb = f.image[b * 3 + 2];
      ctx.strokeStyle = va < 0.5 || vb < 0.5 ? "rgba(237,237,237,0.35)" : "rgba(237,237,237,0.95)";
      const [x1, y1] = P(a), [x2, y2] = P(b);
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

  const jumps: { label: string; i: number | null }[] = [
    { label: "앞발 착지", i: res.footIdx },
    { label: "골반 45°", i: Number.isFinite(res.turn.pelvis) ? res.eventIdx + Math.round((res.turn.pelvis * res.hz) / 1000) : null },
    { label: EVENT_SHORT[motion], i: res.eventIdx },
  ];

  return (
    <Card>
      <CardHeader
        title="장면 확인"
        hint="자동으로 찾은 시점이 다르면 직접 지정합니다. 흰 선은 추정한 관절 뼈대입니다."
        right={edited ? <Button size="sm" variant="ghost" onClick={onAuto}>자동으로 되돌리기</Button> : undefined}
      />
      <div className="flex flex-col gap-3 p-4 md:p-5">
        <div className="relative aspect-video overflow-hidden rounded-xl border border-line bg-black">
          {url && <video ref={video} src={url} muted playsInline preload="auto" className="absolute inset-0 h-full w-full object-contain" />}
          <canvas ref={canvas} className="pointer-events-none absolute inset-0 h-full w-full" />
          <span className="absolute left-2.5 top-2.5 rounded-md bg-canvas/80 px-2 py-1 font-mono text-xs tabular-nums text-ink backdrop-blur">
            {formatMs(msOf(frame))}
          </span>
        </div>
        <input
          type="range"
          min={0}
          max={n - 1}
          value={frame}
          onChange={(e) => setFrame(+e.target.value)}
          aria-label="장면 이동"
          aria-valuetext={formatMs(msOf(frame))}
          className="scrub w-full"
        />
        <div className="flex flex-wrap gap-1.5">
          <Button size="sm" variant="ghost" onClick={() => setFrame(Math.max(0, frame - 1))} aria-label="이전 장면">‹</Button>
          <Button size="sm" variant="ghost" onClick={() => setFrame(Math.min(n - 1, frame + 1))} aria-label="다음 장면">›</Button>
          {jumps.map((j) => (
            <Button key={j.label} size="sm" disabled={j.i === null} onClick={() => j.i !== null && setFrame(Math.min(n - 1, Math.max(0, j.i)))}>
              {j.label}
            </Button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2 border-t border-line pt-3">
          <Button size="sm" variant="secondary" onClick={() => onSetFoot(frame)}>이 장면을 앞발 착지로</Button>
          <Button size="sm" variant="secondary" onClick={() => onSetEvent(frame)}>
            이 장면을 {motion === "pitch" ? "릴리스로" : "손 최고 속도 시점으로"}
          </Button>
        </div>
      </div>
    </Card>
  );
}

function Nearest({ res, rows, motion }: { res: ChainResult; rows: RefRow[]; motion: MotionKind }) {
  const near = useMemo(() => (rows.length ? nearestTrials(rows, res, 3, motion === "swing") : []), [rows, res, motion]);
  if (!near.length) return null;
  return (
    <Card>
      <CardHeader
        title="타이밍이 비슷한 프로 기록"
        hint="내 영상과 앞발 착지 뒤 타이밍이 가장 비슷한 프로 기록입니다. 3D에서 이 동작의 힘 흐름을 참고합니다(내 몸의 힘을 잰 값이 아닙니다)."
        right={<EvidenceBadge kind="추정" />}
      />
      <div className="grid gap-3 p-4 sm:grid-cols-3 md:p-5">
        {near.map((r) => (
          <Link
            key={r.id}
            href={`/trial/${r.id}`}
            className="group flex flex-col gap-2.5 rounded-xl border border-line bg-raised/40 p-4 transition-[background-color,border-color,transform] duration-150 ease-out hover:border-line-strong hover:bg-raised active:scale-[0.99]"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-xs text-ink-3">#{r.id.replace(/^(pitch|swing)-/, "")}</span>
              {r.level && <Badge>{LEVEL_LABELS[r.level] ?? r.level}</Badge>}
            </div>
            <p className="text-lg font-semibold tabular-nums text-ink">
              {r.mph !== null ? `${kmh(r.mph).toFixed(1)} km/h` : "—"}
              <span className="ml-1.5 text-xs font-normal text-ink-3">{motion === "pitch" ? "구속" : "타구 속도"}</span>
            </p>
            <p className="font-mono text-xs tabular-nums text-ink-3">
              앞발 착지 → 손 {r.footMs !== null ? Math.round(-r.footMs) : "—"} ms
              {motion === "swing" && r.footMs !== null && r.pelvisTurn !== null && <> · 골반 {Math.round(r.pelvisTurn - r.footMs)} ms</>}
            </p>
            <span className="mt-auto text-xs font-medium text-ink-2 transition-colors duration-150 group-hover:text-ink">
              3D 힘 흐름 보기 →
            </span>
          </Link>
        ))}
      </div>
    </Card>
  );
}

function Method({
  res,
  ex,
  detectRate,
  motion,
  refData,
}: {
  res: ChainResult;
  ex: Extraction;
  detectRate: number;
  motion: MotionKind;
  refData: ChainRef | null;
}) {
  const rows = refData?.[motion] ?? [];
  const errFoot = rows.map((r) => r.errFoot).filter((v): v is number => v !== null).map(Math.abs);
  return (
    <details className="group rounded-card border border-line bg-surface shadow-card">
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 text-sm font-semibold text-ink md:px-5">
        <span>계산 방법과 한계</span>
        <span className="text-xs font-normal text-ink-3 group-open:hidden">펼치기 +</span>
        <span className="hidden text-xs font-normal text-ink-3 group-open:inline">접기 −</span>
      </summary>
      <div className="grid gap-4 border-t border-line p-4 text-sm text-ink-2 md:grid-cols-2 md:p-5">
        <ul className="flex list-disc flex-col gap-2 pl-4 text-xs leading-relaxed">
          <li>
            자세 추정: MediaPipe Pose Landmarker({ex.model === "lite" ? "Lite" : "Full"}, {ex.delegate}). 배트와 공은 보지 않고 사람 관절 33개의 3D 좌표를 장면마다 구합니다. 빈 스윙도 분석합니다.
          </li>
          <li>필터: 2차 Butterworth 저역 통과 {res.cutoffHz.toFixed(1)} Hz, 앞뒤 두 번 적용(지연 없음).</li>
          <li>회전 속도: 골반선(양 엉덩이)과 어깨선(양 어깨)을 수평면에 투영한 각도의 변화율입니다.</li>
          <li>
            {motion === "pitch"
              ? "팔: 던지는 팔 팔꿈치가 펴지는 속도입니다."
              : "팔: 앞팔 위팔(어깨 → 팔꿈치) 방향의 회전 속도입니다."}{" "}
            손: 손목의 이동 속도입니다.
          </li>
          <li>
            기준 시점(0 ms): 손 최고 속도 시점입니다.{" "}
            {motion === "swing"
              ? "프로 데이터에서 임팩트보다 약 70 ms 빠릅니다."
              : "프로 데이터에서 릴리스보다 약 17 ms 빠릅니다."}{" "}
            손 속도는 골반 중심 기준, 화면 평면 성분만 씁니다.
          </li>
          <li>프로 기준: 모션캡처 좌표에 위와 똑같은 계산을 적용해 같은 정의로 비교합니다.</li>
        </ul>
        <ul className="flex list-disc flex-col gap-2 pl-4 text-xs leading-relaxed">
          <li>
            분석 프레임 {ex.frames.length}개({ex.scannedS.toFixed(2)}초 구간), 실제 시간 기준 {Math.round(ex.hz)} Hz(1프레임 = {(1000 / ex.hz).toFixed(1)} ms), 사람 검출 {Math.round(detectRate * 100)}%.
          </li>
          <li>빈 스윙은 배트 무게가 없어 실제 스윙보다 손이 빨리 돌 수 있습니다. 프로 기준은 실제 타격 스윙입니다.</li>
          <li>
            프로 기록을 3D 사람으로 렌더링한 영상으로 검증했습니다. 앞발 착지와 손 최고 속도 시점은 모션캡처와 약 20 ms 안으로 맞았고, 타격의 골반 45° 회전도 10 ms 안으로 맞았습니다. 몸통 회전, 꼬임각, 투구의 골반 회전은 오차가 커 참고용으로만 보여 줍니다.
          </li>
          {errFoot.length > 0 && (
            <li>
              앞발 착지 검출기를 프로 모션캡처에 적용했을 때 실제 이벤트와의 오차 중앙값은 {Math.round(quantile(errFoot, 0.5))} ms입니다.
            </li>
          )}
          <li>실제 휴대폰 촬영 영상의 오차(같은 동작 반복 측정, 마커 기반 대비 오차)는 아직 검증 전입니다.</li>
          <li>힘의 크기(N, W)는 영상으로 잴 수 없어서 표시하지 않습니다.</li>
          <li>프로 데이터: Driveline OpenBiomechanics Project, CC BY-NC-SA 4.0.</li>
        </ul>
      </div>
    </details>
  );
}
