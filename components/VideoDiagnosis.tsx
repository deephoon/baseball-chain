"use client";

// 폰 영상 → 운동 사슬 진단 화면입니다.
// 흐름: 영상 고르기 → 설정(동작·손·속도·구간) → 자세 추정 → 결과(프로 분포 비교, 비슷한 프로 시행).
// 표시 원칙: 순서와 타이밍만 보여 줍니다. 힘의 크기는 보여 주지 않습니다. 결과는 모두 "추정"입니다.

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CHAIN_KEYS,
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
import {
  BONES,
  checkQuality,
  estimateFps,
  extractPoses,
  loadLandmarker,
  toChainInput,
  type Extraction,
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
  | { kind: "done"; ex: Extraction; realHz: number }
  | { kind: "error"; message: string };

const KEY_LABEL: Record<MotionKind, Record<ChainKey, string>> = {
  swing: { pelvis: "골반", torso: "몸통(어깨선)", arm: "앞팔", hand: "손" },
  pitch: { pelvis: "골반", torso: "몸통(어깨선)", arm: "팔꿈치 펴짐", hand: "손" },
};
const KEY_COLOR: Record<ChainKey, string> = { pelvis: "#7c3aed", torso: "#db2777", arm: "#f97316", hand: "#facc15" };
const EVENT_LABEL: Record<MotionKind, string> = { swing: "손 최고 속도", pitch: "릴리스(추정)" };
const MAX_SECONDS = 6;

let refPromise: Promise<ChainRef> | null = null;
function loadRef() {
  refPromise ??= fetch("/data/chain-ref.json").then((r) => {
    if (!r.ok) throw new Error("프로 기준표를 읽지 못했습니다.");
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
      setStage({ kind: "error", message: "영상 파일이 아닙니다. MP4나 MOV 파일을 고르세요." });
      return;
    }
    abortRef.current?.abort();
    setFile(f);
    setUrl(URL.createObjectURL(f));
    setFileFps(null);
    setStage({ kind: "ready" });
    // 모델을 미리 받아 둡니다(약 9 MB).
    loadLandmarker().catch(() => undefined);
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

  const realHz = (fileFps ?? 30) * (speed === "x8" ? 8 : speed === "x4" ? 4 : 1);
  const frameCount = fileFps ? Math.floor((range[1] - range[0]) * fileFps) : 0;

  const run = async () => {
    const v = videoRef.current;
    if (!v || !fileFps) return;
    const ac = new AbortController();
    abortRef.current = ac;
    setStage({ kind: "running", done: 0, total: frameCount, note: "자세 추정 모델을 준비합니다." });
    try {
      await loadLandmarker();
      const ex = await extractPoses(v, {
        startS: range[0],
        endS: range[1],
        fileFps,
        realHz,
        signal: ac.signal,
        onProgress: (done, total) => setStage({ kind: "running", done, total, note: "프레임마다 관절 위치를 찾습니다." }),
      });
      // 디버그·검증용: 브라우저 콘솔에서 마지막 추출 결과를 볼 수 있습니다.
      (window as unknown as { __bcExtraction?: unknown }).__bcExtraction = { ex, realHz, motion, side };
      setStage({ kind: "done", ex, realHz });
    } catch (e) {
      if ((e as Error).name === "AbortError") setStage({ kind: "ready" });
      else setStage({ kind: "error", message: (e as Error).message || "분석 중 오류가 났습니다." });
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
        realHz={stage.realHz}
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
      {!file && <CaptureGuide />}

      <Card as="section">
        <CardHeader
          title={file ? "분석 설정" : "영상 고르기"}
          hint={file ? file.name : "영상은 이 기기 안에서만 분석합니다. 서버로 보내지 않습니다."}
          right={file ? <Button size="sm" variant="ghost" onClick={reset}>다른 영상</Button> : undefined}
        />
        <div className="p-4 md:p-5">
          {!file ? (
            <DropZone onPick={onPick} />
          ) : (
            <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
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
                <Field label="동작">
                  <Segmented<MotionKind>
                    label="동작"
                    value={motion}
                    onChange={setMotion}
                    options={[{ value: "swing", label: "타격" }, { value: "pitch", label: "투구" }]}
                  />
                </Field>
                <Field label={motion === "swing" ? "타석" : "던지는 손"}>
                  <Segmented<Side>
                    label="손"
                    value={side}
                    onChange={setSide}
                    options={[
                      { value: "R", label: motion === "swing" ? "우타" : "우투" },
                      { value: "L", label: motion === "swing" ? "좌타" : "좌투" },
                    ]}
                  />
                </Field>
                <Field
                  label="영상 속도"
                  hint={
                    fileFps === null
                      ? "프레임 속도를 재는 중입니다."
                      : `파일 ${fileFps}fps → 실제 시간 기준 ${realHz}fps로 계산합니다.`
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
                  <p className="mt-1.5 text-[11px] leading-relaxed text-ink-3">
                    슬로모션을 메신저로 보내면 30fps의 느린 영상으로 바뀝니다. 그때는 ×4나 ×8을 고르세요.
                  </p>
                </Field>
                <Field label="분석 구간" hint={`${range[0].toFixed(2)}초 ~ ${range[1].toFixed(2)}초 · ${frameCount}프레임`}>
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

                {stage.kind === "running" ? (
                  <div className="flex flex-col gap-2" aria-live="polite">
                    <div className="h-2 overflow-hidden rounded-full bg-raised">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-heat-1 via-heat-3 to-heat-4 transition-[width]"
                        style={{ width: `${(stage.done / Math.max(1, stage.total)) * 100}%` }}
                      />
                    </div>
                    <p className="text-xs text-ink-3">
                      {stage.note} {stage.done}/{stage.total}
                    </p>
                    <Button size="sm" onClick={() => abortRef.current?.abort()}>취소</Button>
                  </div>
                ) : (
                  <Button variant="primary" size="lg" disabled={!fileFps || frameCount < 20} onClick={run}>
                    사슬 진단 시작
                  </Button>
                )}
                {stage.kind === "error" && <Notice level="error" text={stage.message} />}
              </div>
            </div>
          )}
          {!file && stage.kind === "error" && <div className="mt-3"><Notice level="error" text={stage.message} /></div>}
        </div>
      </Card>

      {file && <CaptureGuide compact />}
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
        "flex cursor-pointer flex-col items-center justify-center gap-3 rounded-xl border border-dashed px-6 py-14 text-center transition",
        over ? "border-heat-4 bg-heat-4/5" : "border-line-strong hover:border-ink-3 hover:bg-raised/40",
      )}
    >
      <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="text-ink-2" aria-hidden>
        <rect x="3" y="5" width="13" height="14" rx="2" />
        <path d="M16 10l5-3v10l-5-3" />
      </svg>
      <div>
        <p className="text-[15px] font-medium text-ink">스윙이나 투구 영상을 고르세요</p>
        <p className="mt-1 text-sm text-ink-3">여기로 끌어 놓거나 눌러서 고릅니다. MP4 · MOV, 동작 1회</p>
      </div>
      <input type="file" accept="video/*" className="sr-only" onChange={(e) => onPick(e.target.files?.[0] ?? null)} />
    </label>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="mb-1.5 text-xs font-medium text-ink-2">{label}</p>
      {children}
      {hint && <p className="mt-1.5 text-[11px] text-ink-3">{hint}</p>}
    </div>
  );
}

function RangePicker({ duration, value, max, onChange }: { duration: number; value: [number, number]; max: number; onChange: (v: [number, number]) => void }) {
  const step = 0.01;
  const d = Math.max(duration, 0.01);
  return (
    <div className="flex flex-col gap-1">
      <input
        type="range"
        aria-label="시작"
        min={0}
        max={d}
        step={step}
        value={value[0]}
        onChange={(e) => {
          const s = Math.min(+e.target.value, value[1] - 0.2);
          onChange([Math.max(0, s), Math.min(value[1], s + max)]);
        }}
        className="accent-heat-4"
      />
      <input
        type="range"
        aria-label="끝"
        min={0}
        max={d}
        step={step}
        value={value[1]}
        onChange={(e) => {
          const t = Math.max(+e.target.value, value[0] + 0.2);
          onChange([Math.max(value[0], t - max), Math.min(d, t)]);
        }}
        className="accent-heat-4"
      />
      <p className="text-[11px] text-ink-3">최대 {max}초까지 분석합니다. 준비 자세 ~ 팔로스루만 남기면 빠르고 정확합니다.</p>
    </div>
  );
}

function Notice({ level, text }: QualityIssue) {
  return (
    <p
      className={cx(
        "rounded-lg border px-3 py-2 text-xs leading-relaxed",
        level === "error" ? "border-rose-900/60 bg-rose-950/30 text-rose-200" : "border-amber-900/50 bg-amber-950/20 text-amber-200",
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
  realHz,
  motion,
  side,
  url,
  refData,
  onBack,
  onNew,
}: {
  ex: Extraction;
  realHz: number;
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
  // 3D 보정(선택): 켜면 MediaPipe의 3D 좌표 대신 시간축 모델로 다시 추정한 3D 좌표를 씁니다.
  const [lifted, setLifted] = useState<Extraction | null>(null);

  const quality = useMemo(() => checkQuality(ex, realHz), [ex, realHz]);
  const res: ChainResult | null = useMemo(() => {
    if (quality.issues.some((i) => i.level === "error")) return null;
    return computeChain(toChainInput(lifted ?? ex, motion, side, realHz), {
      eventHintIdx: eventHint,
      footHintIdx: footHint,
      postEventMs: POST_EVENT_MS[motion],
    });
  }, [ex, lifted, motion, side, realHz, eventHint, footHint, quality]);

  const frame = picked ?? res?.eventIdx ?? 0;
  const rows = useMemo(() => (refData ? refData[motion] : []), [refData, motion]);
  const top = useMemo(() => {
    const withMph = rows.filter((r) => r.mph !== null).sort((a, b) => b.mph! - a.mph!);
    return withMph.slice(0, Math.max(1, Math.floor(withMph.length / 3)));
  }, [rows]);

  const extraIssues: QualityIssue[] = [];
  if (res && res.footMs !== null && -res.footMs > 600) {
    extraIssues.push({ level: "warn", text: "착지에서 이벤트까지 시간이 프로보다 훨씬 깁니다. 슬로모션 영상이라면 '느리게 ×4/×8'로 다시 분석하세요." });
  }
  if (res && res.footIdx === null) {
    extraIssues.push({ level: "warn", text: "앞발 착지를 찾지 못했습니다. 아래 프레임 보기에서 직접 지정할 수 있습니다." });
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={onBack}>← 설정으로</Button>
        <Button size="sm" variant="ghost" onClick={onNew}>새 영상</Button>
        <span className="ml-auto flex items-center gap-2 text-xs text-ink-3">
          모든 값은 <EvidenceBadge kind="추정" /> 영상 기반 · 힘의 크기는 표시하지 않습니다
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
        <Card className="p-6">
          <p className="font-medium text-ink">이 영상으로는 진단할 수 없습니다.</p>
          <p className="mt-1 text-sm text-ink-2">위 안내를 확인하고 촬영 가이드대로 다시 찍어 주세요.</p>
        </Card>
      ) : (
        <>
          <Verdict res={res} rows={rows} top={top} motion={motion} />
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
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
          <Lift3D ex={ex} lifted={lifted} onChange={setLifted} />
          <SessionRecord
            res={res}
            motion={motion}
            side={side}
            realHz={realHz}
            fileFps={ex.fileFps}
            frameCount={ex.frames.length}
            detectRate={quality.detectRate}
            poseModel={lifted ? "mediapipe-full+motionbert-lite" : "mediapipe-full"}
            manualEvents={eventHint !== undefined || footHint !== undefined}
          />
          <Method res={res} ex={ex} realHz={realHz} detectRate={quality.detectRate} motion={motion} refData={refData} />
        </>
      )}
    </div>
  );
}

function Verdict({ res, rows, top, motion }: { res: ChainResult; rows: RefRow[]; top: RefRow[]; motion: MotionKind }) {
  const tp = res.gaps.torsoPelvis;
  const share = (rs: RefRow[], f: (r: RefRow) => boolean) => (rs.length ? Math.round((rs.filter(f).length / rs.length) * 100) : null);
  const proPelvisFirst = share(rows, (r) => r.tp >= 0);
  const topPelvisFirst = share(top, (r) => r.tp >= 0);
  const unsure = res.peaks.pelvis.ambiguous || res.peaks.torso.ambiguous || Math.abs(tp) < 1000 / res.hz + 1;
  const ok = tp >= 0;
  const medTp = quantile(rows.map((r) => r.tp), 0.5);
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-col gap-4 p-5 md:flex-row md:items-center md:p-6">
        <div
          className={cx(
            "flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl text-2xl",
            unsure ? "bg-amber-500/15 text-amber-300" : ok ? "bg-emerald-500/15 text-emerald-300" : "bg-rose-500/15 text-rose-300",
          )}
          aria-hidden
        >
          {unsure ? "?" : ok ? "✓" : "!"}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium text-ink-3">회전 순서 진단 · 추정{unsure && " · 판단 보류"}</p>
          <h2 className="mt-1 text-xl font-semibold leading-snug text-ink md:text-2xl">
            {ok
              ? `골반이 몸통보다 ${Math.round(tp)} ms 먼저 최고 속도에 도달했습니다.`
              : `몸통이 골반보다 ${Math.round(-tp)} ms 먼저 돌았습니다.`}
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-ink-2">
            {proPelvisFirst !== null && (
              <>
                프로 시행의 {proPelvisFirst}%는 골반이 먼저 돕니다
                {topPelvisFirst !== null && <> (상위 1/3 {motion === "pitch" ? "구속" : "타구 속도"}: {topPelvisFirst}%)</>}. 프로 중앙값은 골반 → 몸통 {Math.round(medTp)} ms입니다.{" "}
              </>
            )}
            {unsure
              ? "다만 이 영상은 최고점이 두 곳이거나 간격이 1프레임 이하라 순서 판정이 불안정합니다. 같은 조건으로 2~3번 더 찍어 결과가 같은지 확인하세요."
              : ok
                ? "사슬의 시작 순서가 맞습니다."
                : "골반이 먼저 돌고 몸통이 따라가야 힘이 이어집니다."}
          </p>
        </div>
        <div className="flex shrink-0 gap-1.5 md:flex-col md:items-end">
          {res.order.map((k, i) => (
            <span key={k} className="flex items-center gap-1.5 text-xs text-ink-2">
              <span className="font-mono text-ink-3">{i + 1}</span>
              <span className="h-2 w-2 rounded-full" style={{ background: KEY_COLOR[k] }} />
              {KEY_LABEL[motion][k]}
            </span>
          ))}
        </div>
      </div>
    </Card>
  );
}

// 각 분절 최고점 시각: 나(점) vs 프로(중앙값 선, 25~75% 막대)
function SequenceChart({ res, rows, motion }: { res: ChainResult; rows: RefRow[]; motion: MotionKind }) {
  const proMs = (k: ChainKey) => (k === "hand" ? rows.map(() => 0) : rows.map((r) => r[k]));
  const lo = Math.min(-300, ...CHAIN_KEYS.map((k) => res.peaks[k].ms)) - 20;
  const hi = Math.max(POST_EVENT_MS[motion] + 20, ...CHAIN_KEYS.map((k) => res.peaks[k].ms)) + 20;
  const W = 520, L = 96, R = 16, rowH = 34, top = 18;
  const x = (ms: number) => L + ((ms - lo) / (hi - lo)) * (W - L - R);
  const H = top + rowH * 4 + 50;
  const ticks: number[] = [];
  for (let t = Math.ceil(lo / 100) * 100; t <= hi; t += 100) ticks.push(t);
  // 정규화 곡선(아래)
  const cy0 = top + rowH * 4 + 6, cH = 36;
  return (
    <Card>
      <CardHeader
        title="최고 속도 타이밍"
        hint={`${EVENT_LABEL[motion]} = 0 ms. 점은 내 영상, 막대는 프로 시행의 가운데 50%, 세로선은 프로 중앙값입니다.`}
      />
      <div className="p-4 md:p-5">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="분절별 최고 속도 시각 비교">
          {ticks.map((t) => (
            <g key={t}>
              <line x1={x(t)} x2={x(t)} y1={top - 6} y2={top + rowH * 4} stroke={t === 0 ? "#6e6e80" : "#22222c"} strokeDasharray={t === 0 ? "" : "2 3"} />
              <text x={x(t)} y={H - 4} fill="#6e6e80" fontSize="10" textAnchor="middle">{t}</text>
            </g>
          ))}
          {CHAIN_KEYS.map((k, i) => {
            const y = top + i * rowH + rowH / 2;
            const p = proMs(k);
            const q1 = quantile(p, 0.25), q2 = quantile(p, 0.5), q3 = quantile(p, 0.75);
            return (
              <g key={k}>
                <text x={0} y={y + 4} fill="#a9a9b8" fontSize="11">{KEY_LABEL[motion][k]}</text>
                {rows.length > 0 && k !== "hand" && (
                  <>
                    <rect x={x(q1)} y={y - 6} width={Math.max(2, x(q3) - x(q1))} height={12} rx={3} fill={KEY_COLOR[k]} opacity={0.18} />
                    <line x1={x(q2)} x2={x(q2)} y1={y - 8} y2={y + 8} stroke={KEY_COLOR[k]} strokeWidth={2} opacity={0.6} />
                  </>
                )}
                <circle cx={x(res.peaks[k].ms)} cy={y} r={6} fill={KEY_COLOR[k]} stroke="#07070a" strokeWidth={2} />
                <text x={x(res.peaks[k].ms)} y={y - 10} fill="#ececf1" fontSize="10" textAnchor="middle">{Math.round(res.peaks[k].ms)}</text>
              </g>
            );
          })}
          {/* 내 영상의 정규화 곡선 */}
          {CHAIN_KEYS.map((k) => {
            const pts = res.curve.ms
              .map((ms, i) => (ms >= lo && ms <= hi ? `${x(ms).toFixed(1)},${(cy0 + cH - res.curve.values[k][i] * cH).toFixed(1)}` : null))
              .filter(Boolean)
              .join(" ");
            return <polyline key={k} points={pts} fill="none" stroke={KEY_COLOR[k]} strokeWidth={1.5} opacity={0.85} />;
          })}
          {res.footMs !== null && (
            <g>
              <line x1={x(res.footMs)} x2={x(res.footMs)} y1={top - 6} y2={cy0 + cH} stroke="#38bdf8" strokeDasharray="3 3" />
              <text x={x(res.footMs) + 3} y={top - 8} fill="#38bdf8" fontSize="10">앞발 착지</text>
            </g>
          )}
        </svg>
        <p className="mt-2 text-[11px] leading-relaxed text-ink-3">
          아래 곡선은 내 영상의 회전 속도를 각자의 최고값으로 나눈 값입니다. 크기가 아니라 언제 최고가 되는지 보는 그림입니다.
        </p>
      </div>
    </Card>
  );
}

function MetricTable({ res, rows, motion }: { res: ChainResult; rows: RefRow[]; motion: MotionKind }) {
  const L = KEY_LABEL[motion];
  const metrics: Metric[] = [
    { key: "tp", label: `${L.pelvis} → ${L.torso}`, unit: "ms", mine: res.gaps.torsoPelvis, pro: (r) => r.tp, reliability: "높음", hint: "양수면 골반이 먼저입니다." },
    { key: "at", label: `${L.torso} → ${L.arm}`, unit: "ms", mine: res.gaps.armTorso, pro: (r) => r.at, reliability: motion === "pitch" ? "낮음" : "중간", hint: "양수면 몸통 다음에 팔이 최고가 됩니다." },
    { key: "sepMax", label: "골반–어깨 최대 분리각", unit: "°", mine: res.sepMaxDeg, pro: (r) => r.sepMax, reliability: "낮음", hint: "꼬임의 크기입니다. 영상은 깊이 추정 때문에 작게 나오는 경향이 있습니다." },
    { key: "sepFoot", label: "앞발 착지 때 분리각", unit: "°", mine: res.sepFootDeg, pro: (r) => r.sepFoot, reliability: "낮음", hint: "착지 순간까지 꼬임을 유지했는지 봅니다." },
    {
      key: "knee",
      label: "앞무릎 변화(착지 → 이벤트)",
      unit: "°",
      mine: res.kneeFootDeg !== null ? res.kneeEventDeg - res.kneeFootDeg : null,
      pro: (r) => (r.kneeFoot !== null ? r.kneeEvent - r.kneeFoot : null),
      reliability: "중간",
      hint: "양수면 앞무릎이 펴지며 버텼습니다.",
    },
    { key: "foot", label: "착지 → 이벤트 시간", unit: "ms", mine: res.footMs !== null ? -res.footMs : null, pro: (r) => (r.footMs !== null ? -r.footMs : null), reliability: "중간", hint: "앞발이 땅에 닿은 뒤 동작이 끝날 때까지입니다." },
  ];
  return (
    <Card>
      <CardHeader title="프로 분포와 비교" hint={`Driveline OpenBiomechanics ${motion === "pitch" ? "투구" : "타격"} 시행 ${rows.length}개에 같은 계산을 적용했습니다.`} />
      <div className="overflow-x-auto p-2 md:p-3">
        <table className="w-full min-w-[640px] text-sm">
          <thead>
            <tr className="text-left text-[11px] text-ink-3">
              <th className="px-3 py-2 font-medium">지표</th>
              <th className="px-3 py-2 text-right font-medium">내 값</th>
              <th className="px-3 py-2 text-right font-medium">프로 중앙값</th>
              <th className="w-[38%] px-3 py-2 font-medium">프로 분포 안의 위치</th>
              <th className="px-3 py-2 font-medium">신뢰도</th>
            </tr>
          </thead>
          <tbody>
            {metrics.map((m) => {
              const vals = rows.map(m.pro).filter((v): v is number => v !== null);
              const q = (p: number) => quantile(vals, p);
              const pct = m.mine !== null ? percentileOf(vals, m.mine) : NaN;
              return (
                <tr key={m.key} className="border-t border-line align-middle">
                  <td className="px-3 py-3">
                    <p className="text-ink">{m.label}</p>
                    <p className="text-[11px] text-ink-3">{m.hint}</p>
                  </td>
                  <td className="px-3 py-3 text-right font-mono tabular-nums text-ink">{m.mine === null ? "—" : `${Math.round(m.mine)}${m.unit}`}</td>
                  <td className="px-3 py-3 text-right font-mono tabular-nums text-ink-2">
                    {vals.length ? `${Math.round(q(0.5))}${m.unit}` : "—"}
                    {vals.length > 0 && <p className="text-[10px] text-ink-3">{Math.round(q(0.25))}~{Math.round(q(0.75))}</p>}
                  </td>
                  <td className="px-3 py-3">
                    {vals.length > 0 && m.mine !== null ? <RangeBar vals={vals} mine={m.mine} pct={pct} /> : <span className="text-xs text-ink-3">비교할 수 없습니다</span>}
                  </td>
                  <td className="px-3 py-3">
                    <Badge tone={m.reliability === "높음" ? "emerald" : m.reliability === "중간" ? "amber" : "rose"}>{m.reliability}</Badge>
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

function RangeBar({ vals, mine, pct }: { vals: number[]; mine: number; pct: number }) {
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
          className={cx("absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-canvas", out ? "bg-rose-400" : "bg-heat-4")}
          style={{ left: `${pos(mine)}%` }}
        />
      </div>
      <span className="w-14 text-right text-[11px] tabular-nums text-ink-3">{Number.isFinite(pct) ? `${Math.round(pct)}%` : ""}</span>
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
    // object-contain 영역 계산
    const s = Math.min(w / ex.width, h / ex.height);
    const ox = (w - ex.width * s) / 2, oy = (h - ex.height * s) / 2;
    const P = (k: number) => [ox + f.image![k * 3] * ex.width * s, oy + f.image![k * 3 + 1] * ex.height * s] as const;
    ctx.lineWidth = 3 * devicePixelRatio;
    ctx.lineCap = "round";
    for (const [a, b] of BONES) {
      const va = f.image[a * 3 + 2], vb = f.image[b * 3 + 2];
      ctx.strokeStyle = va < 0.5 || vb < 0.5 ? "rgba(250,204,21,0.35)" : "rgba(250,204,21,0.95)";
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
    { label: "골반 최고", i: res.eventIdx + Math.round((res.peaks.pelvis.ms * res.hz) / 1000) },
    { label: "몸통 최고", i: res.eventIdx + Math.round((res.peaks.torso.ms * res.hz) / 1000) },
    { label: EVENT_LABEL[motion], i: res.eventIdx },
  ];

  return (
    <Card>
      <CardHeader
        title="프레임 확인"
        hint="자동으로 찾은 시점이 틀리면 직접 고칩니다. 노란 선은 추정한 뼈대입니다."
        right={edited ? <Button size="sm" variant="ghost" onClick={onAuto}>자동으로 되돌리기</Button> : undefined}
      />
      <div className="flex flex-col gap-3 p-4 md:p-5">
        <div className="relative aspect-video overflow-hidden rounded-xl border border-line bg-black">
          {url && <video ref={video} src={url} muted playsInline preload="auto" className="absolute inset-0 h-full w-full object-contain" />}
          <canvas ref={canvas} className="pointer-events-none absolute inset-0 h-full w-full" />
          <span className="absolute left-2 top-2 rounded-md bg-black/60 px-2 py-0.5 font-mono text-[11px] text-ink">
            {Math.round(msOf(frame))} ms
          </span>
        </div>
        <input
          type="range"
          min={0}
          max={n - 1}
          value={frame}
          onChange={(e) => setFrame(+e.target.value)}
          aria-label="프레임"
          className="accent-heat-4"
        />
        <div className="flex flex-wrap gap-1.5">
          <Button size="sm" variant="ghost" onClick={() => setFrame(Math.max(0, frame - 1))} aria-label="이전 프레임">‹</Button>
          <Button size="sm" variant="ghost" onClick={() => setFrame(Math.min(n - 1, frame + 1))} aria-label="다음 프레임">›</Button>
          {jumps.map((j) => (
            <Button key={j.label} size="sm" disabled={j.i === null} onClick={() => j.i !== null && setFrame(Math.min(n - 1, Math.max(0, j.i)))}>
              {j.label}
            </Button>
          ))}
        </div>
        <div className="flex flex-wrap gap-1.5 border-t border-line pt-3">
          <Button size="sm" variant="secondary" onClick={() => onSetFoot(frame)}>이 프레임을 앞발 착지로</Button>
          <Button size="sm" variant="secondary" onClick={() => onSetEvent(frame)}>이 프레임을 {motion === "pitch" ? "릴리스로" : "기준(손 최고 속도)으로"}</Button>
        </div>
      </div>
    </Card>
  );
}

function Nearest({ res, rows, motion }: { res: ChainResult; rows: RefRow[]; motion: MotionKind }) {
  const near = useMemo(() => (rows.length ? nearestTrials(rows, res, 3) : []), [rows, res]);
  if (!near.length) return null;
  return (
    <Card>
      <CardHeader
        title="타이밍이 비슷한 프로 동작"
        hint="내 영상과 회전 타이밍이 가장 비슷한 프로 시행입니다. 3D에서 이 동작의 힘 흐름을 봅니다. 내 몸의 힘을 잰 값이 아닙니다."
        right={<EvidenceBadge kind="추정" />}
      />
      <div className="grid gap-3 p-4 sm:grid-cols-3 md:p-5">
        {near.map((r) => (
          <Link
            key={r.id}
            href={`/trial/${r.id}`}
            className="group flex flex-col gap-2 rounded-xl border border-line bg-raised/40 p-4 transition hover:border-ink-3 hover:bg-raised"
          >
            <div className="flex items-center justify-between">
              <span className="font-mono text-xs text-ink-3">#{r.id.replace(/^(pitch|swing)-/, "")}</span>
              {r.level && <Badge>{LEVEL_LABELS[r.level] ?? r.level}</Badge>}
            </div>
            <p className="text-lg font-semibold tabular-nums text-ink">
              {r.mph !== null ? `${r.mph.toFixed(1)} mph` : "—"}
              <span className="ml-1 text-xs font-normal text-ink-3">{motion === "pitch" ? "구속" : "타구 속도"}</span>
            </p>
            <p className="text-xs text-ink-3">
              골반 → 몸통 {Math.round(r.tp)} ms · 분리각 {Math.round(r.sepMax)}°
            </p>
            <span className="mt-auto text-xs font-medium text-ink-2 group-hover:text-ink">3D 힘 흐름 보기 →</span>
          </Link>
        ))}
      </div>
    </Card>
  );
}

function Method({
  res,
  ex,
  realHz,
  detectRate,
  motion,
  refData,
}: {
  res: ChainResult;
  ex: Extraction;
  realHz: number;
  detectRate: number;
  motion: MotionKind;
  refData: ChainRef | null;
}) {
  const rows = refData?.[motion] ?? [];
  const errFoot = rows.map((r) => r.errFoot).filter((v): v is number => v !== null).map(Math.abs);
  return (
    <details className="group rounded-card border border-line bg-surface p-4 text-sm text-ink-2 md:p-5">
      <summary className="cursor-pointer list-none font-medium text-ink">
        계산 방법과 한계 <span className="text-ink-3 group-open:hidden">+</span>
      </summary>
      <div className="mt-3 grid gap-4 md:grid-cols-2">
        <ul className="flex list-disc flex-col gap-1.5 pl-4 text-[13px] leading-relaxed">
          <li>자세 추정: MediaPipe Pose Landmarker(Full, {ex.delegate}). 관절 33개의 3D 좌표를 프레임마다 구합니다.</li>
          <li>필터: 2차 Butterworth 저역 통과 {res.cutoffHz.toFixed(1)} Hz, 앞뒤 두 번 적용(지연 없음).</li>
          <li>회전 속도: 골반선(양 엉덩이)과 어깨선(양 어깨)을 수평면에 투영한 각도의 변화율입니다.</li>
          <li>{motion === "pitch" ? "팔: 던지는 팔 팔꿈치가 펴지는 속도입니다." : "팔: 앞팔 위팔(어깨 → 팔꿈치) 방향의 회전 속도입니다."} 손: 손목의 이동 속도입니다.</li>
          <li>기준 시점(0 ms): 손 속도 최고점입니다. {motion === "swing" ? "프로 데이터에서 실제 임팩트보다 약 70 ms 빠릅니다." : "프로 데이터에서 실제 릴리스보다 약 17 ms 빠릅니다."} 손 속도는 골반 중심 기준, 화면 평면 성분만 씁니다.</li>
          <li>프로 기준: 모션캡처 좌표에 위와 똑같은 계산을 적용했습니다. 그래서 두 값은 같은 정의로 비교됩니다.</li>
        </ul>
        <ul className="flex list-disc flex-col gap-1.5 pl-4 text-[13px] leading-relaxed">
          <li>분석 프레임 {ex.frames.length}개, 실제 시간 기준 {Math.round(realHz)}fps(1프레임 = {(1000 / realHz).toFixed(1)} ms), 사람 검출 {Math.round(detectRate * 100)}%.</li>
          <li>단일 카메라의 깊이 추정은 오차가 큽니다. 순서(누가 먼저)는 비교적 믿을 만하고, ms 단위 간격과 각도는 참고용입니다.</li>
          {errFoot.length > 0 && <li>앞발 착지 검출기를 프로 모션캡처에 적용했을 때 실제 이벤트와의 오차 중앙값은 {Math.round(quantile(errFoot, 0.5))} ms입니다.</li>}
          <li>폰 영상 자체의 오차(같은 동작 반복 측정, 마커 기반 대비 오차)는 아직 검증 전입니다.</li>
          <li>힘의 크기(N, W)는 영상으로 잴 수 없어서 표시하지 않습니다.</li>
          <li>프로 데이터: Driveline OpenBiomechanics Project, CC BY-NC-SA 4.0.</li>
        </ul>
      </div>
    </details>
  );
}
