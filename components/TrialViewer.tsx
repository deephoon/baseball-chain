"use client";

// 동작 비교 화면(/trial/[id]). 사양서 docs/DESIGN_V3_SPEC.md 4.3
// 위치 · 기록 머리(비교 기준) → 동작 재생(3D 무대 + 옆 데이터 패널(강점 · 약점 · 파형 · 골반 · 머리 · 에너지 · 곡선 · 주요 지표) + 재생 막대)
// → 요약 카드 → 코칭 전체 보기 · 근거와 한계 → 부위별 최고 속도 시점 → 핵심 지표별 기준 위치 → 배트 지표 → 데이터 근거
// 재생 위치는 lib/clock.ts 저장소: 3D는 ref를 매 프레임 직접 읽고, 시각 표시 부품만 구독해 다시 그림
// 비교 기준은 URL(?cmp=h2h&vs=<id>)에 둠. 새로 고침 · 링크 공유 뒤에도 같은 비교

import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { BodyModel, CameraView } from "./TrialScene";
import { syncEvents, type PoseReference } from "@/lib/poseComparison";
import { computeAxis } from "@/lib/axis";
import { followsPlayer, isHipView } from "@/lib/cameraView";
import { createClock, nearestIndex } from "@/lib/clock";
import { hasBatchim, loadCoach, topicParticle } from "@/lib/coach";
import {
  footEvent,
  hasForceData,
  KEYS4,
  metricValue,
  METRICS,
  normalizeTrialId,
  phaseName,
  statsIn,
  waveWindow,
  type BatSummary,
  type ChainKey4,
  type CompareData,
  type MetricKey,
  type MetricRow,
} from "@/lib/compare";
import { inputModality, shouldIgnoreShortcut, trackInputModality } from "@/lib/keys";
import { loadedFor, startLoad, type Loaded } from "@/lib/load";
import { POST_EVENT_MS, computeChain, inputFromTrial } from "@/lib/chain";
import type { Evidence } from "@/lib/glossary";
import { handLabel, judgeRange, levelLabel, shortId, signedInt, type ObpRow } from "@/lib/obp";
import { EVENT_LABELS, frameAtTime, jointAt, kmh, loadTrial, motionOf, relTime, segmentLabel, series, zeroLabel, type Trial } from "@/lib/trial";
import type { TrialRow } from "@/lib/levels";
import { fixedNum, formatSpeed, speedIn, unitLabel, type SpeedUnit } from "@/lib/units";
import AxisPanel from "./AxisPanel";
import BatPanel from "./BatPanel";
// 3D 옆 데이터 패널: 나눠 불러오지 않음. 나눠 받으면 3D 장면(WebGL 준비)과 같은 차례에 붙어
// 패널 표시가 WebGL 준비 시간만큼 늦어짐(측정 약 0.27초). 첫 번들 약 18KB(gzip) 증가
import { AXIS } from "./coach/copy";
import SidePanel from "./coach/SidePanel";
import { MetricList, MetricTable, SummaryCards, TimingSection } from "./CompareSections";
import {
  GuideIcon,
  PartReadout,
  partScroll,
  sceneChips,
  StageHud,
  StageLegend,
  Transport,
  useThrottledFrame,
  WaveLegend,
  WavePanel,
  type Speed,
  type VizMode,
  type Wave,
  type WaveGhost,
} from "./MotionViewer";
import { useSpeedUnit } from "./Speed";
import { Badge, Button, ButtonLink, Card, Chip, EmptyState, EvidenceBadge, Kbd, Segmented, Skeleton, evidenceOf } from "./ui";

const TrialScene = dynamic(() => import("./TrialScene"), {
  ssr: false,
  loading: () => <StageSkeleton />,
});
// 코칭 패널: 무대 아래라 따로 나눠 불러옴(첫 화면 번들에서 뺌). 자료는 패널이 직접 읽음
const Coach = dynamic(() => import("./coach/CoachPanel"), {
  ssr: false,
  loading: () => <Skeleton className="h-64 w-full rounded-card" />,
});
// 재생 중 Player가 다시 그려져도 3D 장면은 props가 같으면 그대로 둠
const Scene = memo(TrialScene);
const Bat = memo(BatPanel);

// 무대 크기: 넓은 화면은 화면 높이에 맞춰(재생 막대까지 한 화면), 1120px 이하 16:10(화면 높이 64% 이하), 760px 이하 정사각형
// 크기를 미리 정해 3D 로딩 전후 레이아웃이 움직이지 않음
// 1120px 이하는 무대를 화면 위에 붙여 두므로(sticky) 높이를 화면의 약 38%(760px 이하 32%)로 줄여 아래 패널과 함께 보이게 함
// 화면 높이 500px 미만(눕힌 휴대폰 등)은 머리글 + 무대가 화면을 다 차지해 패널이 무대 뒤에 묻히므로 붙이지 않고 함께 스크롤
// 좁은 화면의 407px = 옆 패널 최소 높이 280 + 숫자 줄 58 + 조작 줄 69. 짧은 화면에서 붙어 있는 무대가 패널 탭을 덮지 않게 3D 칸을 줄임
const STAGE_SIZE = "max-tablet:h-[clamp(150px,min(32dvh,100dvh-var(--header-h,59px)-407px),360px)] tablet:max-desktop:h-[clamp(200px,38dvh,440px)] desktop:h-[clamp(340px,calc(100dvh-500px),640px)]";

// 시각 표시 부품 외에 Player가 쓰는 재생 위치 갱신 간격(코칭 자리 · 접근성 라벨). 약 15 Hz
const COARSE_MS = 66;

const headerBottom = () => document.querySelector(".app-header")?.getBoundingClientRect().bottom ?? 0;
// 화면을 지금 자리에서 top(px)만큼 부드럽게 옮김(+ = 아래). "움직임 줄이기"를 켠 기기는 바로 이동
const scrollPage = (top: number) => window.scrollBy({ top, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });

export type TrialMeta = Pick<TrialRow, "mph" | "level"> | null;

type Props = { id: string; meta: TrialMeta; compare: CompareData; picks: ObpRow[]; bat: BatSummary | null };
// 타격 머리 배지 근거. 지표 정의(METRICS.swing)의 근거 그대로(배트 속도 = 화면 값이 Blast 센서 값이라 실측, 어택 앵글 = 계산)
const swingEvidence = (k: MetricKey): Evidence => METRICS.swing.find((d) => d.key === k)?.evidence ?? "계산";

export default function TrialViewer({ id, meta, compare, picks, bat }: Props) {
  const [loaded, setLoaded] = useState<Loaded<string, Trial> | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => startLoad(id, loadTrial, setLoaded), [id, attempt]);
  // 코칭 자료 · 3D · 코칭 패널 코드를 기록 파일과 동시에 받기 시작. 기록 로드 뒤 직렬로 받던 대기 제거
  // 결과는 각 캐시(loadCoach · 모듈)에 남아 패널이 그대로 씀. 실패는 패널이 다시 받아 오류 표시
  useEffect(() => {
    loadCoach(motionOf(id)).catch(() => {});
    void import("./TrialScene");
    void import("./coach/CoachPanel");
  }, [id]);
  // 기록 id가 바뀐 직후에는 이전 기록을 그리지 않음(불러오는 중)
  const state = loadedFor(loaded, id);

  return (
    <div className="flex flex-col gap-5">
      <TopBar id={id} picks={picks} />
      {!state && <ViewerSkeleton withTop={false} />}
      {state && !state.ok && (
        <Card className="flex flex-col items-center gap-3 px-6 py-20 text-center">
          <p className="text-h3 text-ink">이 기록의 동작 파일을 불러오지 못했어요</p>
          <p className="max-w-md text-[13px] leading-relaxed text-ink-2">{state.message} 잠시 후 다시 시도하거나 다른 기록을 골라 보세요.</p>
          <div className="mt-2 flex flex-wrap justify-center gap-2">
            <Button
              variant="primary"
              size="md"
              onClick={() => {
                setLoaded(null);
                setAttempt((a) => a + 1);
              }}
            >
              다시 시도
            </Button>
            <ButtonLink href="/explore" variant="secondary" size="md">
              동작 탐색으로
            </ButtonLink>
            <ButtonLink href="/" variant="ghost" size="md">
              개요로
            </ButtonLink>
          </div>
        </Card>
      )}
      {state?.ok && <Player trial={state.value} meta={meta} compare={compare} bat={bat} />}
    </div>
  );
}

// ---------- 위치 · 다른 샘플 보기 ----------

function TopBar({ id, picks }: { id: string; picks: ObpRow[] }) {
  const router = useRouter();
  const unit = useSpeedUnit();
  const mode = motionOf(id);
  const optionText = (r: ObpRow) =>
    `[${r.mode === "pitch" ? "투구" : "타격"}] #${shortId(r.id)} · ${levelLabel(r.level, true)} ${handLabel(r.hand, r.mode)} · ${formatSpeed(r.kmh, unit)} · ${r.inOrder ? "순서 정상" : "순서 역전"}`;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <nav aria-label="현재 위치" className="flex items-center gap-2 text-sup text-ink-3">
        <Link href="/explore" className="btn btn-g btn-sm h-6 px-1.5">
          ← 동작 탐색
        </Link>
        <span aria-hidden="true">/</span>
        <Link href={`/explore?m=${mode}`} className="transition-colors duration-150 hover:text-ink">
          {mode === "pitch" ? "투구" : "타격"}
        </Link>
        <span aria-hidden="true">/</span>
        <span className="font-mono text-ink" aria-current="page">
          #{shortId(id)}
        </span>
      </nav>
      {picks.length > 1 && (
        <div className="flex min-w-0 items-center gap-2">
          <label htmlFor="quick-pick" className="shrink-0 text-sup text-ink-3">
            다른 샘플 보기
          </label>
          <select
            id="quick-pick"
            className="select h-[30px] min-w-0 max-w-[360px] text-[12px]"
            value={picks.some((p) => p.id === id) ? id : ""}
            onChange={(e) => router.push(`/trial/${e.target.value}`)}
          >
            {!picks.some((p) => p.id === id) && (
              <option value="" disabled>
                다른 기록 고르기
              </option>
            )}
            {picks.map((r) => (
              <option key={r.id} value={r.id}>
                {optionText(r)}
              </option>
            ))}
          </select>
        </div>
      )}
    </div>
  );
}

// ---------- 재생 화면 ----------

const VIEWS: { value: CameraView; label: string; title?: string }[] = [
  { value: "side", label: "옆" },
  { value: "front", label: "앞" },
  { value: "back", label: "뒤" },
  { value: "top", label: "위" },
  { value: "upper", label: "상체", title: "양 어깨 중심을 따라 확대" },
];

function Player({ trial, meta, compare, bat }: { trial: Trial; meta: TrialMeta; compare: CompareData; bat: BatSummary | null }) {
  const h = trial.header;
  const motion = trial.motionType;
  const isPitch = motion === "pitch";
  const zero = zeroLabel(motion) as "릴리스" | "임팩트";
  const unit = useSpeedUnit();
  const t = useMemo(() => series(trial, "t_ms") ?? new Float32Array([0]), [trial]);
  const last = h.frames - 1;

  // 회전 순서 계산(영상 진단 · 선수 기준표와 같은 lib/chain.ts). 파형은 측정 속도 그대로(360 Hz)
  const chain = useMemo(
    () => computeChain(inputFromTrial(h, trial.data, motion), { postEventMs: POST_EVENT_MS[motion], curveHz: h.sample_hz }),
    [h, trial.data, motion],
  );
  // chain 시각(손 최고 속도 = 0) → 기록 시각(릴리스 · 임팩트 = 0)
  const offset = t[chain.eventIdx] ?? 0;
  const wave = useMemo<Wave>(
    () => ({
      ms: chain.curve.ms.map((m) => m + offset),
      values: chain.curve.values,
      peaks: Object.fromEntries(KEYS4.map((k) => [k, chain.peaks[k].ms + offset])) as Record<ChainKey4, number>,
    }),
    [chain, offset],
  );
  const foot = footEvent(h.events_ms);
  const win = useMemo(() => waveWindow(wave.ms[0] ?? -220, wave.ms[wave.ms.length - 1] ?? 30, foot, wave.peaks.pelvis), [wave, foot]);

  // 골반선 · 머리 이동. 3D 안내선 · 무대 숫자 · 옆 패널이 같은 결과를 씀
  const axis = useMemo(() => computeAxis(trial), [trial]);
  const canHead = axis.headState === "ok";
  const [hipLine, setHipLine] = useState(true);
  const [headOn, setHeadOn] = useState(true);
  const headPath = headOn && canHead;

  // 첫 화면은 골반 회전이 가장 빠른 순간(하체가 힘을 만들기 시작하는 장면)
  const [clock] = useState(() => createClock(nearestIndex(t, wave.peaks.pelvis)));
  const nowMs = t[useThrottledFrame(clock, COARSE_MS)] ?? 0;

  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<Speed>("0.25");
  const [mode, setMode] = useState<VizMode>("plain");
  const [model, setModel] = useState<BodyModel>("mannequin");
  const [view, setView] = useState<CameraView>("side");
  const [viewNonce, setViewNonce] = useState(0);
  const [follow, setFollow] = useState(false);
  const [part, setPart] = useState("");
  const [fixed, setFixed] = useState<number | null>(null);
  const [overlay, setOverlay] = useState(true);
  const [syncEvent, setSyncEvent] = useState("");
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);

  // ---- 재생 ----
  // 실제 경과 시간 × 배속만큼 프레임 진행(1× = 실제 속도). 끝나면 처음으로
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let prev = performance.now();
    const rate = Number(speed) * h.sample_hz;
    const tick = (now: number) => {
      const dt = (now - prev) / 1000;
      prev = now;
      let f = clock.ref.current + dt * rate;
      if (f > last) f = 0;
      clock.set(f);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, speed, last, h.sample_hz, clock]);

  const seekFrame = useCallback((f: number) => clock.set(Math.max(0, Math.min(last, Math.round(f)))), [clock, last]);
  const seekMs = useCallback((ms: number) => seekFrame(nearestIndex(t, ms)), [seekFrame, t]);
  const step = useCallback(
    (d: number) => {
      setPlaying(false);
      seekFrame(clock.frame() + d);
    },
    [seekFrame, clock],
  );
  const togglePlay = useCallback(() => setPlaying((p) => !p), []);

  // 머리글 · 무대 실제 높이(좁은 화면 머리글 두 줄, 비교 상태 줄 포함)를 --header-h · --stage-h로 넘김
  // 1120px 이하에서 무대를 붙이는 위치와 패널 높이, 좁은 화면의 3D 칸 높이 계산에 씀
  // 첫 화면을 그리기 전에 한 번 재서 3D 칸 높이가 처음에 바뀌어 보이지 않게 함
  useLayoutEffect(() => {
    const stage = stageRef.current;
    const grid = gridRef.current;
    const header = document.querySelector<HTMLElement>(".app-header");
    if (!stage || !grid) return;
    const sync = () => {
      // 3D 칸 높이가 머리글 높이에 달려 있어 머리글 먼저
      if (header) grid.style.setProperty("--header-h", `${header.offsetHeight}px`);
      grid.style.setProperty("--stage-h", `${stage.offsetHeight}px`);
    };
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(stage);
    if (header) ro.observe(header);
    return () => ro.disconnect();
  }, []);
  const seekFramePaused = useCallback(
    (f: number, pause = true) => {
      if (pause) setPlaying(false);
      seekFrame(f);
    },
    [seekFrame],
  );

  const chooseView = useCallback((v: CameraView) => {
    if (v === "upper") setFollow(true);
    setView(v);
    setViewNonce((n) => n + 1);
  }, []);

  // 시점 이동(코칭 패널 · 파형 · 장면 칩 공용). pause 기본 true, view를 주면 카메라 보기도 바꿈
  // 3D 캔버스가 실제로 보이는 높이(머리글 아래 ~ 화면 아래)가 절반 미만일 때만 스크롤(아래쪽 코칭 패널에서 부를 때 등)
  // 조작 줄만 걸친 경우도 스크롤. 옆 패널에서 누르면 무대가 위에 붙어 있어 보통 스크롤 없음(누른 항목 유지)
  // 무대를 붙이지 않는 낮은 화면(높이 500px 미만)은 3D와 패널이 함께 들어가지 않아 3D가 보이게 올라감
  // 스크롤 목표는 무대 · 패널 칸 맨 위. 붙어 있는 무대 자체의 위치는 실제 자리와 달라 기준으로 쓰지 않음
  const onSeek = useCallback(
    (ms: number, opts?: { pause?: boolean; view?: CameraView }) => {
      if (opts?.pause !== false) setPlaying(false);
      seekMs(ms);
      if (opts?.view) chooseView(opts.view);
      // 기울기 장면은 골반선을 보는 곳이라 꺼져 있으면 켬
      if (opts?.view && isHipView(opts.view)) setHipLine(true);
      const canvas = canvasRef.current;
      const grid = gridRef.current;
      if (!canvas || !grid) return;
      const top = headerBottom();
      const r = canvas.getBoundingClientRect();
      const visible = Math.min(r.bottom, window.innerHeight) - Math.max(r.top, top);
      if (visible >= r.height / 2) return;
      scrollPage(grid.getBoundingClientRect().top - top - 8);
    },
    [seekMs, chooseView],
  );
  // 파형 클릭 · 드래그: 무대 스크롤 없이 이동(작은 화면에서 끌다가 화면이 튀지 않게)
  const onWaveSeek = useCallback(
    (ms: number) => {
      setPlaying(false);
      seekMs(ms);
    },
    [seekMs],
  );

  // Space 재생 · ←/→ 1프레임 · Shift 10프레임. 대화상자 열림이면 무시
  // 입력칸 · 키보드로 초점 온 버튼 · summary 위 Space, 표 영역 · 슬라이더 · 탭 위 ←/→ 등 초점 요소의 기본 동작은 가로채지 않음(lib/keys.ts)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || document.querySelector("dialog[open]")) return;
      if (shouldIgnoreShortcut(e.target instanceof Element ? e.target : null, e.code, inputModality())) return;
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

  // 마지막 입력 방식(마우스 · 키보드) 기록. Space를 버튼에 양보할지 판별에 씀(lib/keys.ts)
  useEffect(() => trackInputModality(document), []);

  // ---- 3D 부위 운동 에너지 ----
  const pickPart = useCallback(
    (segment: string) => {
      setPlaying(false);
      seekFrame(clock.frame());
      setPart(segment);
      // 창이 화면 밖에 열려 반응이 없어 보이는 것을 막음. 바깥 틀 크기는 창을 열어도 같아 열기 전에 재도 됨
      const frame = boxRef.current;
      const move = frame ? partScroll(frame.getBoundingClientRect(), headerBottom(), window.innerHeight) : 0;
      if (move) scrollPage(move);
    },
    [seekFrame, clock],
  );

  // ---- 비교 기준(URL) ----
  const params = useSearchParams();
  const row = compare.row;
  // vs: 같은 동작 기준표에 있는 기록만(서버가 후보에 넣어 줌). 아니면 1:1을 열지 않고 안내 한 줄
  const vs = normalizeTrialId(params.get("vs"), motion);
  const vsOk = vs != null && compare.candidates.some((c) => c.id === vs);
  const cmp = params.get("cmp");
  const h2h = compare.candidates.length > 0 && (cmp === "h2h" || (cmp == null && vsOk)) && (vs == null || vsOk);
  const vsNote = vs != null && !vsOk ? `#${shortId(vs)}${topicParticle(shortId(vs))} 이 기록과 같은 ${isPitch ? "투구" : "타격"} 기준표에 없어 1:1 맞비교를 열지 않았어요. 비교 기준에서 다른 기록을 골라 보세요.` : null;
  const bId = h2h ? (vsOk ? vs : compare.defaultB) : null;
  const bRow = useMemo(() => (bId ? (compare.candidates.find((c) => c.id === bId) ?? null) : null), [bId, compare.candidates]);
  const setQuery = (next: Record<string, string | null>) => {
    const p = new URLSearchParams(window.location.search);
    for (const [k, v] of Object.entries(next)) {
      if (v == null) p.delete(k);
      else p.set(k, v);
    }
    const q = p.toString();
    window.history.replaceState(null, "", q ? `?${q}` : window.location.pathname);
  };

  // B 기록 파일(3D 자세 겹쳐 보기 · 파형 점선). 없으면 지표만 비교
  const [other, setOther] = useState<Loaded<string, Trial> | null>(null);
  useEffect(() => (bId ? startLoad(bId, loadTrial, setOther) : undefined), [bId]);
  // 실패면 trial null(지표만 비교)
  const bCur = bId ? loadedFor(other, bId) : null;
  const bLoaded = bCur ? { id: bCur.key, trial: bCur.ok ? bCur.value : null } : null;
  const bTrial = bLoaded?.trial ?? null;
  // 두 기록 모두 관절이 있는 기준 이벤트(투구 릴리스 · 앞발 착지, 타격 임팩트 · 앞발 착지)만 맞춤 기준으로 씀
  const bAnchors = useMemo(() => {
    if (!bTrial || bTrial.motionType !== motion || bTrial.header.handedness !== h.handedness || !series(bTrial, "t_ms")) return [];
    return syncEvents(motion).filter((ev) =>
      [trial, bTrial].every((x) => {
        const ms = x.header.events_ms[ev];
        return Number.isFinite(ms) && jointAt(x, frameAtTime(x, ms), "rear_ankle");
      }),
    );
  }, [bTrial, motion, h.handedness, trial]);
  const bEvent = bAnchors.includes(syncEvent) ? syncEvent : (bAnchors[0] ?? null);

  const reference = useMemo<PoseReference | null>(() => {
    if (fixed != null) return { trial, fixed, event: "" };
    if (h2h && overlay && bTrial && bEvent) return { trial: bTrial, event: bEvent };
    return null;
  }, [fixed, trial, h2h, overlay, bTrial, bEvent]);

  // B 파형: 기록 파일이 있으면 회전 속도 곡선(B 기록 시각), 없으면 chain-ref 최고점(A의 손 최고 속도에 맞춤)
  const ghost = useMemo<WaveGhost | null>(() => {
    if (!bId) return null;
    if (bTrial && bTrial.motionType === motion) {
      const bc = computeChain(inputFromTrial(bTrial.header, bTrial.data, motion), { postEventMs: POST_EVENT_MS[motion], curveHz: bTrial.header.sample_hz });
      const bt = series(bTrial, "t_ms");
      const bo = bt?.[bc.eventIdx] ?? 0;
      return {
        id: bId,
        wave: {
          ms: bc.curve.ms.map((m) => m + bo),
          values: bc.curve.values,
          peaks: Object.fromEntries(KEYS4.map((k) => [k, bc.peaks[k].ms + bo])) as Record<ChainKey4, number>,
        },
        peaks: {},
      };
    }
    if (!bRow) return null;
    return { id: bId, wave: null, peaks: { pelvis: bRow.pelvis + offset, torso: bRow.torso + offset, arm: bRow.arm + offset } };
  }, [bId, bTrial, bRow, motion, offset]);

  // ---- 지표 · 요약 ----
  const metrics = useMemo<MetricRow[]>(() => {
    if (!row) return [];
    return METRICS[row.mode].map((def) => {
      const conv = (v: number | null) => (v == null ? null : def.unit === "speed" ? speedIn(v, unit) : v);
      const st0 = compare.stats[def.key] ?? null;
      const st = st0 && def.unit === "speed" ? statsIn(st0, unit) : st0;
      const val = conv(metricValue(row, def.key));
      return { def, val, valB: bRow ? conv(metricValue(bRow, def.key)) : null, st, status: judgeRange(val, st) };
    });
  }, [row, bRow, compare.stats, unit]);
  const cohortText = compare.cohortLabel?.[unit] ?? "";

  // ---- 표시 값 ----
  const speedKmh = row?.kmh ?? (meta?.mph != null ? kmh(meta.mph) : null);
  const otherUnit: SpeedUnit = unit === "kmh" ? "mph" : "kmh";
  const level = row?.level ?? meta?.level ?? null;
  const hand = row?.hand ?? (h.handedness === "L" || h.handedness === "R" ? h.handedness : null);
  const hasForce = useMemo(() => hasForceData(trial), [trial]);
  const hasEnergyFlow = useMemo(() => h.columns.some((c) => c.includes("_energy_")), [h.columns]);
  // 모드별 근거: 기록 파일 header.evidence(force · ke · energy_flow)에서 고름
  const keEvidence = evidenceOf(h.evidence.ke) ?? "추정";
  const flowEvidence: Evidence = hasEnergyFlow ? (evidenceOf(h.evidence.energy_flow) ?? "계산") : keEvidence;
  const modeEvidence: Evidence = mode === "plain" ? (evidenceOf(h.evidence.position) ?? "실측") : mode === "grf" ? (evidenceOf(h.evidence.force) ?? "실측") : mode === "energy" ? keEvidence : flowEvidence;
  const chips = useMemo(() => sceneChips(h.events_ms, EVENT_LABELS, wave.peaks), [h.events_ms, wave.peaks]);
  const keParts = useMemo(() => h.columns.filter((c) => c.startsWith("ke_")).map((c) => c.slice(3)), [h.columns]);

  const desc = !row
    ? "이 기록은 OBP 기준표에 없어 비교군 비교 없이 동작만 보여요."
    : h2h && bRow
      ? (() => {
          const a = `#${shortId(row.id)} (${formatSpeed(row.kmh, unit)})`;
          return `${a}${hasBatchim(a) ? "과" : "와"} #${shortId(bRow.id)} (${formatSpeed(bRow.kmh, unit)}) 두 동작의 힘 전달 타이밍과 지표를 1:1로 겹쳐 비교해요.`;
        })()
      : `${cohortText}${hasBatchim(cohortText) ? "과" : "와"} 나란히 놓고 기준 범위(10~90%) 안에서의 위치를 확인해요.`;
  const cohortOption = `${compare.cohortScope === "level" ? "같은 리그 전체" : isPitch ? "같은 구속대" : "같은 타구 속도대"} (${compare.cohortCount ?? "—"})`;

  const bStatus: ReactNode = (() => {
    if (fixed != null) {
      return (
        <>
          <span className="dot bg-[#58dbea]" aria-hidden="true" />
          고정한 자세 · {relTime(t[fixed] ?? 0, motion)} · 재생하거나 시점을 옮겨 지금 자세와 비교해 보세요.
          <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setFixed(null)}>
            고정 해제
          </Button>
        </>
      );
    }
    if (!h2h || !bId) return null;
    const b = `#${shortId(bId)}`;
    if (!bLoaded) return <>{b} 동작 파일을 불러오는 중이에요…</>;
    if (!bTrial) return <>{b}의 3D 동작 파일을 불러오지 못해 자세 겹쳐 보기 없이 지표만 비교해요.</>;
    if (!bEvent) return <>{b}는 방향이나 기준 시점을 맞출 수 없어 자세 겹쳐 보기 없이 지표만 비교해요.</>;
    return (
      <>
        <span className="dot bg-[#58dbea]" aria-hidden="true" />
        {b} 자세를 반투명으로 겹쳐 보여요. 뒷발 위치를 맞췄어요.
        <select
          aria-label="자세를 맞출 기준 시점"
          className="select h-7 text-[12px]"
          value={bEvent}
          onChange={(e) => {
            setSyncEvent(e.target.value);
            onSeek(h.events_ms[e.target.value]);
          }}
        >
          {bAnchors.map((k) => (
            <option key={k} value={k}>
              {EVENT_LABELS[k] ?? k} 기준
            </option>
          ))}
        </select>
        <Chip pressed={overlay} onClick={() => setOverlay((v) => !v)} className="ml-auto">
          자세 겹쳐 보기
        </Chip>
      </>
    );
  })();

  // ---- 옆 데이터 패널 칸 ----
  // 요소를 memo로 고정해 재생 중 Player가 다시 그려져도 패널은 그대로 둠
  const phaseAt = useCallback((ms: number) => phaseName(ms, { motion, foot, pelvis: wave.peaks.pelvis, torso: wave.peaks.torso }), [motion, foot, wave.peaks]);
  const waveNode = useMemo(
    () => (
      <div className="flex min-h-0 flex-1 flex-col gap-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="text-h4 text-ink">부위별 회전 속도 파형</h3>
              <EvidenceBadge kind="계산" />
            </div>
            <p className="mt-0.5 text-sup text-ink-3">그래프를 누르거나 끌어서 원하는 시점으로 이동해요.</p>
          </div>
          <span className="shrink-0 font-mono text-sup tabular-nums text-ink-3">
            {signedInt(win[0])} ~ {signedInt(win[1])} ms
          </span>
        </div>
        <WavePanel wave={wave} win={win} foot={foot} zeroLabel={zero} ghost={ghost} clock={clock} t={t} onSeek={onWaveSeek} />
        <WaveLegend wave={wave} ghost={ghost} />
      </div>
    ),
    [wave, win, foot, zero, ghost, clock, t, onWaveSeek],
  );
  const axisNode = useMemo(() => <AxisPanel trial={trial} axis={axis} clock={clock} onSeek={onSeek} onScrub={onWaveSeek} />, [trial, axis, clock, onSeek, onWaveSeek]);
  const metricsNode = useMemo(() => (row ? <MetricList rows={metrics} unit={unit} cohortLabel={h2h && bRow ? "" : cohortText} h2h={h2h && bRow != null} /> : null), [row, metrics, unit, cohortText, h2h, bRow]);

  return (
    <div className="flex flex-col gap-5">
      {/* 기록 머리: 속도 · 번호 · 리그 · 투타 / 비교 기준 */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1.5">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1.5">
            <h1 className="text-d3 tabular-nums text-ink">
              <span className="sr-only">{isPitch ? "구속" : "타구 속도"} </span>
              {speedKmh != null ? (
                <>
                  {fixedNum(speedIn(speedKmh, unit), 1)}
                  <span className="ml-1 text-[16px] leading-[18px] font-normal text-ink-3">{unitLabel(unit)}</span>
                </>
              ) : (
                `${isPitch ? "투구" : "타격"} 기록`
              )}
            </h1>
            {speedKmh != null && <span className="font-mono text-sup text-ink-3">({formatSpeed(speedKmh, otherUnit)})</span>}
            {speedKmh != null && <EvidenceBadge kind="실측" />}
            <span className="font-mono text-h3 text-ink">#{shortId(h.id)}</span>
            {level && <Badge>{levelLabel(level)}</Badge>}
            {hand && <Badge>{handLabel(hand, motion)}</Badge>}
            {!isPitch && row?.batSpeedKmh != null && (
              <span className="inline-flex items-center gap-1">
                <Badge>배트 속도 {formatSpeed(row.batSpeedKmh, unit)}</Badge>
                <EvidenceBadge kind={swingEvidence("batSpeedKmh")} />
              </span>
            )}
            {!isPitch && row?.attackDeg != null && (
              <span className="inline-flex items-center gap-1">
                <Badge>어택 앵글 {fixedNum(row.attackDeg, 1)}°</Badge>
                <EvidenceBadge kind={swingEvidence("attackDeg")} />
              </span>
            )}
            {trial.source === "local" && <Badge title="개발 서버의 동일한 기록 ID로 대체">로컬 전처리 기록</Badge>}
            {trial.source === "sample" && <Badge title="Storage 연결 없이 앱에 포함된 기록 파일">앱 내장 샘플</Badge>}
          </div>
          <p className="text-[13px] text-ink-2">{desc}</p>
          {vsNote && (
            <p className="text-sup text-range-edge" role="status">
              {vsNote}
            </p>
          )}
        </div>
        {row && (
          <div className="flex flex-wrap items-center gap-2">
            <Segmented
              label="비교 기준 선택"
              value={h2h ? "h2h" : "cohort"}
              onChange={(v) => setQuery({ cmp: v === "h2h" ? "h2h" : null, vs: v === "h2h" ? (bId ?? compare.defaultB) : null })}
              options={[
                { value: "cohort", label: cohortOption },
                { value: "h2h", label: "1:1 맞비교", disabled: compare.candidates.length === 0 },
              ]}
            />
            {h2h && bId && (
              <select
                aria-label="비교할 두 번째 동작 선택"
                className="select h-8 max-w-[300px] text-[12px]"
                value={bId}
                onChange={(e) => {
                  setSyncEvent("");
                  setQuery({ vs: e.target.value });
                }}
              >
                {compare.candidates.map((c) => (
                  <option key={c.id} value={c.id}>
                    {`vs #${shortId(c.id)} (${levelLabel(c.level, true)} ${handLabel(c.hand, c.mode)} · ${formatSpeed(c.kmh, unit)})`}
                  </option>
                ))}
              </select>
            )}
          </div>
        )}
      </div>

      {/* 동작 재생 */}
      <section className="card card-p flex flex-col gap-4 max-tablet:p-3.5" aria-labelledby="motion-title">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 id="motion-title" className="text-h3 text-ink">
                동작 재생
              </h2>
              <EvidenceBadge kind={modeEvidence} />
            </div>
            <p className="mt-1 text-sup text-ink-3">
              자세를 확인하고 부위를 눌러 운동 에너지를 살펴보세요.
              <span className="hide-mobile">
                {" "}
                (<Kbd>Space</Kbd> 재생 · <Kbd>←</Kbd>
                <Kbd>→</Kbd> 1프레임 · <Kbd>Shift</Kbd> 10프레임)
              </span>
            </p>
          </div>
          <Segmented
            label="시각화 모드"
            value={mode}
            onChange={setMode}
            options={[
              { value: "plain", label: "동작", title: "자세와 움직임만 보기" },
              { value: "flow", label: "힘 전달", title: "부위로 에너지가 들어오는 순간을 열화상 색으로 표시" },
              { value: "energy", label: "운동 에너지", title: "부위별 운동 에너지(최고치 대비)" },
              {
                value: "grf",
                label: hasForce ? (
                  "지면 반력"
                ) : (
                  <>
                    지면 반력<span className="sr-only"> (이 기록은 힘판 데이터가 없어요)</span>
                  </>
                ),
                title: hasForce ? "발이 땅을 미는 반작용 힘(체중 배수)" : "이 기록은 힘판 데이터가 없어요",
                disabled: !hasForce,
              },
            ]}
          />
        </div>

        <div ref={gridRef} className="grid grid-cols-[1.35fr_1fr] items-stretch gap-4 max-desktop:grid-cols-1">
          {/* 왼쪽: 3D 무대. 1120px 이하는 머리글 아래에 붙여 두고(sticky) 아래 패널만 스크롤. 높이 500px 미만은 붙이지 않음 */}
          <div
            ref={stageRef}
            className="stage-shell flex min-w-0 flex-col overflow-hidden rounded-card border border-line-default max-desktop:[@media(min-height:500px)]:sticky max-desktop:top-[var(--header-h,59px)] max-desktop:z-20"
          >
            <div ref={boxRef} className="relative">
              <div ref={canvasRef} className={`relative w-full ${STAGE_SIZE}`} role="group" aria-label={`3D 동작 무대 · ${relTime(nowMs, motion)}`}>
                <Scene
                  trial={trial}
                  frameRef={clock.ref}
                  mode={mode}
                  model={model}
                  view={view}
                  viewNonce={viewNonce}
                  follow={follow}
                  reference={reference}
                  onPick={pickPart}
                  axis={axis}
                  hipLine={hipLine}
                  headPath={headPath}
                />
                <StageLegend mode={mode} jointLight={hasEnergyFlow ? flowEvidence : null} />
              </div>
              {/* 숫자 · 부위 창: 좁은 화면은 3D 칸 밖 아래 줄, 넓은 화면은 3D 칸 위에 겹침(바깥 틀 높이 = 3D 칸 높이) */}
              <StageHud clock={clock} t={t} trial={trial} motion={motion} foot={foot} peaks={wave.peaks} curve={chain.curve} offset={offset} mode={mode} axis={axis} hipLine={hipLine} headPath={headPath} partOpen={keParts.includes(part)} />
              {keParts.includes(part) && <PartReadout clock={clock} trial={trial} part={part} onJump={(f) => seekFramePaused(f)} onClose={() => setPart("")} />}
            </div>
            {/* 1120px 이하: 붙어 있는 무대가 높아지지 않게 조작 줄을 한 줄 가로 스크롤로 */}
            <div className="flex flex-wrap items-center gap-2 border-t border-white/[0.06] px-3 py-2.5 max-desktop:flex-nowrap max-desktop:overflow-x-auto max-desktop:[&>*]:flex-none">
              {/* 좁은 화면에서 밀지 않아도 보이게 맨 앞에 둠 */}
              <div role="group" aria-label={AXIS.guides} className="flex items-center gap-2">
                <Chip pressed={hipLine} onClick={() => setHipLine((v) => !v)} title={AXIS.hipChipTitle}>
                  <GuideIcon kind="hip" />
                  {AXIS.hipChip}
                </Chip>
                <Chip pressed={headPath} disabled={!canHead} onClick={() => setHeadOn((v) => !v)} title={canHead ? AXIS.headChipTitle(motion) : AXIS.headOff(axis, motion)}>
                  <GuideIcon kind="head" />
                  {AXIS.headChip}
                  {!canHead && <span className="sr-only"> ({AXIS.headOff(axis, motion)})</span>}
                </Chip>
              </div>
              {/* 골반 높이 보기는 기울기 장면 버튼으로만 들어감. 보는 동안만 목록에 표시 */}
              <Segmented label="카메라 보기" value={view} onChange={chooseView} options={isHipView(view) ? [...VIEWS, { value: view, label: AXIS.hipView, title: AXIS.hipViewTitle }] : VIEWS} />
              <Segmented
                label="몸 모델"
                value={model}
                onChange={setModel}
                options={[
                  { value: "mannequin", label: "심플" },
                  { value: "human", label: "유니폼" },
                ]}
              />
              <Chip pressed={followsPlayer(view, follow)} disabled={isHipView(view)} title={isHipView(view) ? AXIS.hipFollowTitle : undefined} onClick={() => setFollow((v) => !v)}>
                선수 따라가기
              </Chip>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setPlaying(false);
                  setFixed(clock.frame());
                }}
                title="지금 자세를 반투명으로 남겨 다른 시점과 비교"
              >
                {fixed != null ? "기준 자세 바꾸기" : "현재 자세 고정"}
              </Button>
              {keParts.length > 0 && (
                <select
                  aria-label="운동 에너지를 볼 부위"
                  className="select h-7 text-[12px] tablet:ml-auto"
                  value={part}
                  onChange={(e) => (e.target.value ? pickPart(e.target.value) : setPart(""))}
                >
                  <option value="">부위별 운동 에너지</option>
                  {keParts.map((p) => (
                    <option key={p} value={p}>
                      {segmentLabel(p, h.handedness)}
                    </option>
                  ))}
                </select>
              )}
            </div>
            {bStatus && (
              <div className="flex flex-wrap items-center gap-2 border-t border-white/[0.06] px-3 py-2 text-sup text-ink-2" role="status">
                {bStatus}
              </div>
            )}
          </div>

          {/* 오른쪽: 데이터 패널. 넓은 화면은 무대 높이에 맞추고(칸 안에 절대 배치해 행 높이를 늘리지 않음) 패널 안에서만 스크롤
              1120px 이하는 무대 아래. 높이 = 화면 − 머리글 − 붙어 있는 무대(--stage-h) − 칸 사이 간격이라 무대와 패널이 한 화면에 함께 보임 */}
          <div className="relative min-w-0 max-desktop:h-[calc(100dvh-var(--header-h,59px)-var(--stage-h,50dvh)-1rem)] max-desktop:min-h-[280px]">
            <div className="flex h-full min-h-0 flex-col desktop:absolute desktop:inset-0">
              <SidePanel trial={trial} motion={motion} clock={clock} t={t} onSeek={onSeek} phaseAt={phaseAt} wave={waveNode} axis={axisNode} metrics={metricsNode} />
            </div>
          </div>
        </div>

        <Transport
          clock={clock}
          t={t}
          hz={h.sample_hz}
          motion={motion}
          playing={playing}
          speed={speed}
          chips={chips}
          win={win}
          onToggle={togglePlay}
          onStep={step}
          onSeekFrame={seekFramePaused}
          onSpeed={setSpeed}
        />
      </section>

      {row ? (
        <SummaryCards row={row} metrics={metrics} peerInOrderPct={compare.peerInOrderPct} peerPelvis={compare.peerMedian?.pelvis ?? null} bRow={bRow} />
      ) : (
        <EmptyState
          title="비교군 지표를 보여 줄 수 없어요"
          detail="이 기록은 OBP 기준표(투구 411구 · 타격 677스윙)에 없어요. 위 3D 동작과 회전 속도 파형은 그대로 볼 수 있어요."
          action={
            <ButtonLink href="/explore" size="sm" variant="secondary">
              동작 탐색에서 다른 기록 고르기
            </ButtonLink>
          }
        />
      )}

      <Coach trial={trial} motion={motion} onSeek={onSeek} />

      {row && <TimingSection row={row} unit={unit} zeroLabel={zero} zeroOffset={offset} peerMedian={compare.peerMedian} cohortLabel={cohortText} bRow={bRow} motion={motion} />}
      {row && <MetricTable rows={metrics} unit={unit} aId={row.id} bId={bRow?.id ?? null} />}
      {!isPitch && <Bat bat={bat} />}

      <EvidenceDetails trial={trial} isPitch={isPitch} hasForce={hasForce} hasEnergyFlow={hasEnergyFlow} cohortText={cohortText} />
    </div>
  );
}

// ---------- 데이터 근거 · 기록 정보 ----------

function EvidenceDetails({ trial, isPitch, hasForce, hasEnergyFlow, cohortText }: { trial: Trial; isPitch: boolean; hasForce: boolean; hasEnergyFlow: boolean; cohortText: string }) {
  const h = trial.header;
  return (
    <details className="card group">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 [&::-webkit-details-marker]:hidden">
        <span className="text-h4 text-ink">데이터 근거 · 기록 정보</span>
        <span className="text-sup text-ink-3 transition-transform duration-150 ease-out group-open:rotate-180" aria-hidden="true">
          ▾
        </span>
      </summary>
      <div className="grid grid-cols-[1.4fr_1fr] gap-6 border-t border-line px-5 py-4 max-desktop:grid-cols-1">
        <ul className="flex flex-col gap-2.5 text-[13px] leading-relaxed text-ink-2">
          <EvidenceRow kind="실측">관절 위치{hasForce ? " · 지면 반력" : ""} · {fixedNum(h.sample_hz, 0)} Hz 측정</EvidenceRow>
          {(h.markers?.length ?? 0) > 0 ? (
            <>
              <EvidenceRow kind="실측">머리 · 가슴 · 골반 · 손 · 발 마커 위치 · 총 {h.markers!.length}개</EvidenceRow>
              <EvidenceRow kind="추정">체형 · 고개 · 손가락 · 신발 자세는 관절과 마커로 추정해요. 주름과 근육 윤곽은 동작을 보여 주기 위한 표현이에요.</EvidenceRow>
            </>
          ) : (
            <EvidenceRow kind="추정">척추 · 쇄골 · 목 · 머리 · 발 위치 · 표준 신체 비율</EvidenceRow>
          )}
          <EvidenceRow kind="추정">장비와 등번호는 시각화용이며 실제 선수를 식별하지 않아요.</EvidenceRow>
          <EvidenceRow kind="계산">
            힘 전달 순서 · 골반선 · 어깨선 회전 속도, 팔 각속도, 손 속도{cohortText ? ` · 비교군(${cohortText}) 분포와 비교` : ""}
          </EvidenceRow>
          <EvidenceRow kind="추정">부위별 운동 에너지(J) · 부위 무게중심 속도 기준, 회전 제외 · 표준 질량 비율</EvidenceRow>
          <EvidenceRow kind="추정">힘 전달 열화상 · 운동 에너지가 늘어나는 속도 기준</EvidenceRow>
          {hasEnergyFlow && <EvidenceRow kind="계산">관절 에너지 전달량 · OBP가 제공한 계산 값 · 힘 전달 화면의 관절 빛</EvidenceRow>}
        </ul>
        <dl className="grid grid-cols-2 content-start gap-x-4 gap-y-3 text-[13px]">
          <Info k="종목" v={isPitch ? "투구" : "타격"} />
          <Info k="기록 번호" v={`#${h.source_id}`} />
          <Info k="체중" v={`${fixedNum(h.body_mass_kg, 1)} kg`} />
          <Info k="측정 속도" v={`${fixedNum(h.sample_hz, 0)} Hz`} />
          <Info k="기록 길이" v={`${h.frames}프레임 · ${fixedNum((h.frames / h.sample_hz) * 1000, 0)} ms`} />
          <Info k="0 ms 기준" v={zeroLabel(trial.motionType)} />
          <p className="col-span-2 border-t border-line pt-3 text-sup leading-relaxed text-ink-3">{h.license}</p>
        </dl>
      </div>
    </details>
  );
}

function EvidenceRow({ kind, children }: { kind: Evidence; children: ReactNode }) {
  return (
    <li className="grid grid-cols-[44px_1fr] items-start gap-2.5">
      <span className="pt-0.5">
        <EvidenceBadge kind={kind} />
      </span>
      <span>{children}</span>
    </li>
  );
}

function Info({ k, v }: { k: string; v: ReactNode }) {
  return (
    <div>
      <dt className="text-sup text-ink-3">{k}</dt>
      <dd className="mt-0.5 font-medium tabular-nums text-ink">{v}</dd>
    </div>
  );
}

// ---------- 불러오는 중 ----------

function StageSkeleton() {
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-3" role="status">
      <Skeleton className="h-40 w-24 rounded-[40px] opacity-60" />
      <span className="text-sup text-ink-3">3D 장면을 준비하는 중이에요…</span>
    </div>
  );
}

// 화면 틀과 같은 크기의 자리(레이아웃 이동 없음)
export function ViewerSkeleton({ withTop = true }: { withTop?: boolean }) {
  return (
    <div className="flex flex-col gap-5" aria-busy="true" aria-label="기록을 불러오는 중">
      {withTop && <Skeleton className="h-6 w-56" />}
      <div className="flex flex-col gap-2">
        <Skeleton className="h-9 w-80 max-w-full" />
        <Skeleton className="h-4 w-[460px] max-w-full" />
      </div>
      <div className="card card-p flex flex-col gap-4 max-tablet:p-3.5">
        <div className="flex flex-wrap justify-between gap-3">
          <Skeleton className="h-10 w-72 max-w-full" />
          <Skeleton className="h-8 w-56" />
        </div>
        <div className="grid grid-cols-[1.35fr_1fr] gap-4 max-desktop:grid-cols-1">
          <div className="stage-shell flex flex-col overflow-hidden rounded-card border border-line-default">
            <div className={`relative w-full ${STAGE_SIZE}`}>
              <StageSkeleton />
            </div>
            <div className="h-[49px] border-t border-white/[0.06]" />
          </div>
          <div className="card-inset flex flex-col gap-3 p-4 max-desktop:h-[min(640px,80dvh)]">
            <Skeleton className="h-5 w-48" />
            <Skeleton className="w-full flex-1" />
          </div>
        </div>
        <Skeleton className="h-[86px] w-full rounded-el" />
      </div>
    </div>
  );
}
