// 영상 진단 기록입니다. 영상은 저장하지 않고, 추정 지표와 사용자가 입력한 결과값만 저장합니다.
// 저장 순서: 먼저 이 기기(localStorage)에 저장하고, 가능하면 Supabase(video_sessions)에도 올립니다.
// 클라우드 저장은 Supabase 익명 로그인을 씁니다. 익명 로그인이 꺼져 있거나 표가 없으면 기기에만 남습니다.

import type { ChainKey, ChainResult } from "./chain";
import type { MotionKind, Side } from "./pose";

// 계산 방식이 바뀌면 올립니다. 버전이 다른 기록끼리는 바로 비교하지 않습니다.
export const CHAIN_ALGO_VERSION = "chain-v1";

// 자세 모델: MediaPipe lite/full. 3D 보정을 켜면 "+motionbert-full"이 붙고 metrics.lifted에 보정 결과가 들어갑니다.
export type PoseModel = `mediapipe-${"lite" | "full"}${"" | "+motionbert-full"}`;
export type SwingKind = "ball" | "tee" | "empty";
export type OutcomeSource = "radar" | "app" | "sensor" | "other";
// 투구 상황(선택, 타격만). 존은 타자 기준 3×3 칸: 1 = 높은 몸쪽 … 9 = 낮은 바깥쪽.
export type PitchContext = {
  setting: "machine" | "live" | "game" | null;
  zone: `in-${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9}` | "out" | null;
  pitchType: "fastball" | "breaking" | "offspeed" | "unknown" | null;
  swingResult: "take" | "whiff" | "foul" | "in_play" | null;
  contactQuality: "weak" | "medium" | "hard" | null;
};

// 영상에서 추정한 지표입니다. 곡선(curve)은 크기 때문에 저장하지 않습니다.
export type SessionMetrics = {
  order: ChainKey[];
  inOrder: boolean;
  peaksMs: Record<ChainKey, number>;
  turnMs: { pelvis: number; torso: number }; // 45° 돈 시각(이벤트 기준)
  ambiguous: ChainKey[];
  gapsMs: { torsoPelvis: number; armTorso: number; handArm: number };
  footMs: number | null;
  sepMaxDeg: number;
  sepFootDeg: number | null;
  kneeFootDeg: number | null;
  kneeEventDeg: number;
  cutoffHz: number;
  manualEvents: boolean; // 사용자가 이벤트나 착지를 직접 지정했는지
  lifted?: Omit<SessionMetrics, "lifted" | "manualEvents">; // 3D 보정(MotionBERT)으로 다시 계산한 값
};

export type SessionRecord = {
  id: string;
  createdAt: string; // ISO
  recordedOn: string; // YYYY-MM-DD
  label: string | null;
  motion: MotionKind;
  side: Side;
  swingKind: SwingKind | null;
  realHz: number;
  fileFps: number | null;
  frameCount: number;
  detectRate: number;
  poseModel: PoseModel;
  algoVersion: string;
  metrics: SessionMetrics;
  pitchSpeedKmh: number | null;
  exitVeloKmh: number | null;
  batSpeedKmh: number | null;
  outcomeSource: OutcomeSource | null;
  context?: PitchContext; // 아직 입력 화면 없음. "약점 지도" 실험에서 채웁니다.
  note: string | null;
  cloud: "saved" | "local"; // 클라우드에 올라갔는지
};

const r1 = (v: number) => Math.round(v * 10) / 10;
const r1n = (v: number | null) => (v === null || !Number.isFinite(v) ? null : r1(v));

export function metricsFromResult(res: ChainResult, manualEvents: boolean, lifted?: ChainResult | null): SessionMetrics {
  const base = core(res);
  return lifted ? { ...base, manualEvents, lifted: core(lifted) } : { ...base, manualEvents };
}

function core(res: ChainResult): Omit<SessionMetrics, "lifted" | "manualEvents"> {
  const keys = Object.keys(res.peaks) as ChainKey[];
  return {
    order: res.order,
    inOrder: res.inOrder,
    peaksMs: Object.fromEntries(keys.map((k) => [k, r1(res.peaks[k].ms)])) as Record<ChainKey, number>,
    turnMs: { pelvis: r1(res.turn.pelvis), torso: r1(res.turn.torso) },
    ambiguous: keys.filter((k) => res.peaks[k].ambiguous),
    gapsMs: { torsoPelvis: r1(res.gaps.torsoPelvis), armTorso: r1(res.gaps.armTorso), handArm: r1(res.gaps.handArm) },
    footMs: r1n(res.footMs),
    sepMaxDeg: r1(res.sepMaxDeg),
    sepFootDeg: r1n(res.sepFootDeg),
    kneeFootDeg: r1n(res.kneeFootDeg),
    kneeEventDeg: r1(res.kneeEventDeg),
    cutoffHz: r1(res.cutoffHz),
  };
}

export const MPH_PER_KMH = 0.621371;
export const toKmh = (v: number, unit: "kmh" | "mph") => (unit === "kmh" ? v : v / MPH_PER_KMH);

// 입력 범위입니다. DB 제약(0002_video_sessions.sql)과 같아야 합니다.
export const OUTCOME_RANGE = {
  pitchSpeedKmh: [30, 180],
  exitVeloKmh: [20, 220],
  batSpeedKmh: [20, 180],
} as const;

// ---------- 기기 저장 ----------

const KEY = "bc.videoSessions.v1";

export function loadLocal(): SessionRecord[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(KEY);
    const list = raw ? (JSON.parse(raw) as SessionRecord[]) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function saveLocalList(list: SessionRecord[]) {
  window.localStorage.setItem(KEY, JSON.stringify(list.slice(0, 500)));
  window.dispatchEvent(new Event("bc-sessions"));
}

export function upsertLocal(rec: SessionRecord) {
  const list = loadLocal().filter((r) => r.id !== rec.id);
  saveLocalList([rec, ...list]);
}

export function removeLocal(id: string) {
  saveLocalList(loadLocal().filter((r) => r.id !== id));
}

// ---------- 클라우드 저장 ----------

export type CloudResult = { ok: true } | { ok: false; reason: string };

function toRow(r: SessionRecord) {
  return {
    id: r.id,
    recorded_on: r.recordedOn,
    label: r.label,
    motion_type: r.motion,
    handedness: r.side,
    swing_kind: r.swingKind,
    real_hz: r.realHz,
    file_fps: r.fileFps,
    frame_count: r.frameCount,
    detect_rate: r.detectRate,
    pose_model: r.poseModel,
    algo_version: r.algoVersion,
    metrics: r.metrics,
    pitch_speed_kmh: r.pitchSpeedKmh,
    exit_velo_kmh: r.exitVeloKmh,
    bat_speed_kmh: r.batSpeedKmh,
    outcome_source: r.outcomeSource,
    setting: r.context?.setting ?? null,
    zone: r.context?.zone ?? null,
    pitch_type: r.context?.pitchType ?? null,
    swing_result: r.context?.swingResult ?? null,
    contact_quality: r.context?.contactQuality ?? null,
    note: r.note,
  };
}

async function client() {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) return null;
  const { supabase } = await import("./supabase/client");
  return supabase;
}

// 익명 로그인입니다. 세션은 브라우저에 남아서 같은 기기는 같은 계정을 씁니다.
async function ensureUser() {
  const sb = await client();
  if (!sb) return { sb: null, error: "클라우드 설정이 없습니다." };
  const { data } = await sb.auth.getSession();
  if (data.session) return { sb, error: null };
  const { error } = await sb.auth.signInAnonymously();
  if (error) return { sb: null, error: "클라우드 저장이 아직 켜지지 않았습니다(익명 로그인 꺼짐)." };
  return { sb, error: null };
}

export async function saveCloud(rec: SessionRecord): Promise<CloudResult> {
  try {
    const { sb, error } = await ensureUser();
    if (!sb) return { ok: false, reason: error ?? "클라우드에 연결하지 못했습니다." };
    const { error: e } = await sb.from("video_sessions").upsert(toRow(rec));
    if (e) {
      const missing = e.code === "42P01" || e.code === "PGRST205" || /video_sessions/.test(e.message);
      return { ok: false, reason: missing ? "클라우드 저장소가 아직 준비되지 않았습니다." : "클라우드 저장에 실패했습니다." };
    }
    return { ok: true };
  } catch {
    return { ok: false, reason: "네트워크 문제로 클라우드에 저장하지 못했습니다." };
  }
}

// 클라우드 삭제 결과 반환. 실패하면 화면에 알려 사용자가 다시 지울 수 있게 함
export async function deleteCloud(id: string): Promise<boolean> {
  try {
    const { sb } = await ensureUser();
    if (!sb) return false;
    const { error } = await sb.from("video_sessions").delete().eq("id", id);
    return !error;
  } catch {
    return false;
  }
}

// ---------- 내보내기 ----------

const CSV_COLS: [string, (r: SessionRecord) => string | number | boolean | null][] = [
  ["id", (r) => r.id],
  ["recorded_on", (r) => r.recordedOn],
  ["label", (r) => r.label],
  ["motion", (r) => r.motion],
  ["handedness", (r) => r.side],
  ["swing_kind", (r) => r.swingKind],
  ["pose_model", (r) => r.poseModel],
  ["algo_version", (r) => r.algoVersion],
  ["real_hz", (r) => r.realHz],
  ["detect_rate", (r) => r.detectRate],
  ["order", (r) => r.metrics.order.join(">")],
  ["in_order", (r) => r.metrics.inOrder],
  ["pelvis_peak_ms", (r) => r.metrics.peaksMs.pelvis],
  ["torso_peak_ms", (r) => r.metrics.peaksMs.torso],
  ["arm_peak_ms", (r) => r.metrics.peaksMs.arm],
  ["hand_peak_ms", (r) => r.metrics.peaksMs.hand],
  ["pelvis_turn45_ms", (r) => r.metrics.turnMs?.pelvis ?? null],
  ["torso_turn45_ms", (r) => r.metrics.turnMs?.torso ?? null],
  ["lifted_pelvis_turn45_ms", (r) => r.metrics.lifted?.turnMs.pelvis ?? null],
  ["lifted_torso_turn45_ms", (r) => r.metrics.lifted?.turnMs.torso ?? null],
  ["lifted_sep_max_deg", (r) => r.metrics.lifted?.sepMaxDeg ?? null],
  ["gap_torso_pelvis_ms", (r) => r.metrics.gapsMs.torsoPelvis],
  ["gap_arm_torso_ms", (r) => r.metrics.gapsMs.armTorso],
  ["gap_hand_arm_ms", (r) => r.metrics.gapsMs.handArm],
  ["foot_ms", (r) => r.metrics.footMs],
  ["sep_max_deg", (r) => r.metrics.sepMaxDeg],
  ["sep_foot_deg", (r) => r.metrics.sepFootDeg],
  ["knee_foot_deg", (r) => r.metrics.kneeFootDeg],
  ["knee_event_deg", (r) => r.metrics.kneeEventDeg],
  ["pitch_speed_kmh", (r) => r.pitchSpeedKmh],
  ["exit_velo_kmh", (r) => r.exitVeloKmh],
  ["bat_speed_kmh", (r) => r.batSpeedKmh],
  ["outcome_source", (r) => r.outcomeSource],
  ["setting", (r) => r.context?.setting ?? null],
  ["zone", (r) => r.context?.zone ?? null],
  ["pitch_type", (r) => r.context?.pitchType ?? null],
  ["swing_result", (r) => r.context?.swingResult ?? null],
  ["contact_quality", (r) => r.context?.contactQuality ?? null],
  ["note", (r) => r.note],
];

function cell(v: string | number | boolean | null): string {
  if (v === null || v === undefined) return "";
  const s = String(v);
  // 수식 주입을 막습니다(=, +, -, @로 시작하는 글자).
  const safe = typeof v === "string" && /^[=+\-@]/.test(s) ? `'${s}` : s;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function toCsv(list: SessionRecord[]): string {
  const head = CSV_COLS.map(([k]) => k).join(",");
  const body = list.map((r) => CSV_COLS.map(([, f]) => cell(f(r))).join(","));
  return "\uFEFF" + [head, ...body].join("\n"); // 엑셀에서 한글이 깨지지 않게 BOM을 붙입니다.
}

export function newId(): string {
  return crypto.randomUUID();
}

export function today(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
