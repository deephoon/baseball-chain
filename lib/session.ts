// 동작 기록(스윙·투구 1번 = 1개). 영상 분석 기록과 영상 없이 남긴 손 기록(존 탭)을 함께 담음.
// 영상은 저장하지 않음. 추정 지표, 사용자가 입력한 결과값과 투구 상황만 저장.
// 저장 순서: 이 기기(IndexedDB) 먼저, 가능하면 Supabase(video_sessions)에도 올림.
// 클라우드 저장은 Supabase 익명 로그인 사용. 익명 로그인이 꺼져 있거나 표가 없으면 기기에만 남음.
// 익명 계정은 기기마다 따로라서, 클라우드 읽기는 같은 기기의 기록 복구·누락 업로드용.

import type { ChainKey, ChainResult } from "./chain";
import type { MotionKind, Side } from "./pose";

// 계산 방식이 바뀌면 올립니다. 버전이 다른 기록끼리는 바로 비교하지 않습니다.
export const CHAIN_ALGO_VERSION = "chain-v1";

// 자세 모델: MediaPipe lite/full. 3D 보정을 켜면 "+motionbert-full"이 붙고 metrics.lifted에 보정 결과가 들어갑니다.
export type PoseModel = `mediapipe-${"lite" | "full"}${"" | "+motionbert-full"}`;
export type SwingKind = "ball" | "tee" | "empty";
export type OutcomeSource = "radar" | "app" | "sensor" | "other";
// 기록 출처: 영상 분석, 손 기록(존 탭), 측정 장비 CSV
export type RecordSource = "video" | "manual" | "device";
// 존: 타자 기준 3×3 칸(1 = 높은 몸쪽 … 9 = 낮은 바깥쪽) 또는 존 밖
export type Zone = `in-${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9}` | "out";
// 투구 상황(선택). 타자는 결과까지, 투수는 노린 코스(intendedZone)와 실제 코스(zone)
export type PitchContext = {
  setting: "machine" | "live" | "game" | null;
  zone: Zone | null;
  pitchType: "fastball" | "breaking" | "offspeed" | "unknown" | null;
  swingResult: "take" | "whiff" | "foul" | "in_play" | null;
  contactQuality: "weak" | "medium" | "hard" | null;
  intendedZone?: Zone | null;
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

// 영상 분석 값(realHz ~ metrics)은 source = "video"일 때만 있음. 손 기록은 null
export type SessionRecord = {
  id: string;
  createdAt: string; // ISO
  recordedOn: string; // YYYY-MM-DD
  label: string | null;
  source: RecordSource;
  // 한 번 촬영·연습에서 나온 동작 묶음과 그 안 순서
  captureId: string | null;
  repIndex: number | null;
  motion: MotionKind;
  side: Side;
  swingKind: SwingKind | null;
  realHz: number | null;
  fileFps: number | null;
  frameCount: number | null;
  detectRate: number | null;
  poseModel: PoseModel | null;
  algoVersion: string | null;
  metrics: SessionMetrics | null;
  pitchSpeedKmh: number | null;
  exitVeloKmh: number | null;
  batSpeedKmh: number | null;
  outcomeSource: OutcomeSource | null;
  context?: PitchContext;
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
// IndexedDB 저장소 "bc"/"reps"(키 = id). 개수 상한 없음(브라우저 용량 한도까지).
// 화면은 메모리 사본(cache)을 구독. 다른 탭 변경은 BroadcastChannel로 알림

const DB_NAME = "bc";
const STORE = "reps";
// 예전 localStorage 기록(500개 상한). 처음 열 때 한 번 옮기고 성공하면 지움
const LEGACY_KEY = "bc.videoSessions.v1";

let dbPromise: Promise<IDBDatabase> | null = null;
function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  const p = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "id" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }).catch((e: unknown) => {
    // 실패한 열기를 붙잡아 두지 않음. 다음 호출에서 다시 시도
    dbPromise = null;
    throw e;
  });
  dbPromise = p;
  return p;
}

// 쓰기 묶음 하나를 한 트랜잭션으로 실행. 커밋까지 끝나야 성공
async function write(fn: (s: IDBObjectStore) => void): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const t = db.transaction(STORE, "readwrite");
    fn(t.objectStore(STORE));
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

async function readAll(): Promise<SessionRecord[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const req = db.transaction(STORE).objectStore(STORE).getAll();
    req.onsuccess = () => resolve(req.result as SessionRecord[]);
    req.onerror = () => reject(req.error);
  });
}

// 예전 기록 보정: source 등 새 칸이 없으면 영상 기록으로 봄
function normalize(r: SessionRecord): SessionRecord {
  return { ...r, source: r.source ?? "video", captureId: r.captureId ?? null, repIndex: r.repIndex ?? null };
}

async function migrateLegacy(): Promise<void> {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(LEGACY_KEY);
  } catch {
    return;
  }
  if (!raw) return;
  let list: SessionRecord[] = [];
  try {
    const parsed = JSON.parse(raw);
    list = Array.isArray(parsed) ? parsed : [];
  } catch {
    list = [];
  }
  if (list.length) await write((s) => list.forEach((r) => s.put(normalize(r))));
  // 옮기기가 끝난 뒤에만 지움. 실패하면 다음에 다시 옮김
  window.localStorage.removeItem(LEGACY_KEY);
}

let cache: SessionRecord[] | null = null;
let loadError: string | null = null;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();
const EMPTY: SessionRecord[] = [];
let channel: BroadcastChannel | null = null;

function emit() {
  for (const l of listeners) l();
}

async function refresh(): Promise<void> {
  const list = (await readAll()).map(normalize);
  // 최근 저장한 기록이 위로
  list.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
  cache = list;
  loadError = null;
  emit();
}

function ensureLoaded(): Promise<void> {
  loading ??= migrateLegacy()
    .then(refresh)
    .catch(() => {
      loading = null;
      loadError = "이 기기 저장소를 열지 못했습니다(브라우저 설정 확인).";
      emit();
    });
  return loading;
}

function ensureChannel() {
  if (channel || typeof BroadcastChannel === "undefined") return;
  channel = new BroadcastChannel("bc-records");
  channel.onmessage = () => void refresh().catch(() => {});
}

// useSyncExternalStore용 구독·사본. 같은 내용이면 같은 배열을 돌려줌
export function subscribeRecords(cb: () => void): () => void {
  listeners.add(cb);
  ensureChannel();
  void ensureLoaded();
  return () => {
    listeners.delete(cb);
  };
}
export function recordsSnapshot(): SessionRecord[] {
  return cache ?? EMPTY;
}
export function recordsServerSnapshot(): SessionRecord[] {
  return EMPTY;
}
export function recordsLoaded(): boolean {
  return cache !== null;
}
export function recordsError(): string | null {
  return loadError;
}

async function afterWrite() {
  await refresh();
  channel?.postMessage("changed");
}

export async function upsertRecords(recs: SessionRecord[]): Promise<void> {
  if (!recs.length) return;
  await ensureLoaded();
  await write((s) => recs.forEach((r) => s.put(r)));
  await afterWrite();
}

export function upsertLocal(rec: SessionRecord): Promise<void> {
  return upsertRecords([rec]);
}

export async function removeLocal(id: string): Promise<void> {
  await write((s) => s.delete(id));
  await afterWrite();
}

// ---------- 클라우드 저장 ----------

export type CloudResult = { ok: true } | { ok: false; reason: string };

function toRow(r: SessionRecord) {
  return {
    id: r.id,
    created_at: r.createdAt,
    recorded_on: r.recordedOn,
    label: r.label,
    source: r.source,
    capture_id: r.captureId,
    rep_index: r.repIndex,
    intended_zone: r.context?.intendedZone ?? null,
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

type Row = ReturnType<typeof toRow>;

function fromRow(w: Row): SessionRecord {
  return {
    id: w.id,
    createdAt: w.created_at,
    recordedOn: w.recorded_on,
    label: w.label,
    source: w.source,
    captureId: w.capture_id,
    repIndex: w.rep_index,
    motion: w.motion_type,
    side: w.handedness,
    swingKind: w.swing_kind,
    realHz: w.real_hz,
    fileFps: w.file_fps,
    frameCount: w.frame_count,
    detectRate: w.detect_rate,
    poseModel: w.pose_model,
    algoVersion: w.algo_version,
    metrics: w.metrics,
    pitchSpeedKmh: w.pitch_speed_kmh,
    exitVeloKmh: w.exit_velo_kmh,
    batSpeedKmh: w.bat_speed_kmh,
    outcomeSource: w.outcome_source,
    context: {
      setting: w.setting,
      zone: w.zone,
      pitchType: w.pitch_type,
      swingResult: w.swing_result,
      contactQuality: w.contact_quality,
      intendedZone: w.intended_zone,
    },
    note: w.note,
    cloud: "saved",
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

// 표가 없거나(0002 미실행) 새 칸이 없으면(0003 미실행) 준비 안 됨으로 안내
function cloudReason(e: { code?: string; message: string }, fallback: string): string {
  if (e.code === "PGRST204") return "클라우드 표가 최신이 아닙니다(0003 마이그레이션 필요).";
  const missing = e.code === "42P01" || e.code === "PGRST205" || /video_sessions/.test(e.message);
  return missing ? "클라우드 저장소가 아직 준비되지 않았습니다." : fallback;
}

export async function saveCloud(rec: SessionRecord): Promise<CloudResult> {
  try {
    const { sb, error } = await ensureUser();
    if (!sb) return { ok: false, reason: error ?? "클라우드에 연결하지 못했습니다." };
    const { error: e } = await sb.from("video_sessions").upsert(toRow(rec));
    if (e) return { ok: false, reason: cloudReason(e, "클라우드 저장에 실패했습니다.") };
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

export type SyncResult = { ok: true; pushed: number; pulled: number } | { ok: false; reason: string };

const PAGE = 1000; // PostgREST 한 번 응답 최대 행 수(Supabase 기본값)
const PUSH_BATCH = 200;

// 기기와 클라우드 맞추기: 못 올린 기기 기록을 먼저 올리고, 클라우드 본인 행을 모두 받아 기기에 채움
// 같은 id면 클라우드 값으로 덮음(기기 쪽 미업로드 수정은 먼저 올렸으므로 잃지 않음)
export async function syncCloud(): Promise<SyncResult> {
  try {
    const sb = await client();
    if (!sb) return { ok: false, reason: "클라우드 설정이 없습니다." };
    // 로그인 세션이 없으면 받아 올 본인 기록도 없음. 올릴 기록이 있을 때만 익명 로그인
    await ensureLoaded();
    const pending = recordsSnapshot().filter((r) => r.cloud === "local");
    const { data } = await sb.auth.getSession();
    if (!data.session && pending.length === 0) return { ok: true, pushed: 0, pulled: 0 };
    const { sb: user, error } = await ensureUser();
    if (!user) return { ok: false, reason: error ?? "클라우드에 연결하지 못했습니다." };

    let pushed = 0;
    for (let i = 0; i < pending.length; i += PUSH_BATCH) {
      const part = pending.slice(i, i + PUSH_BATCH);
      const { error: e } = await user.from("video_sessions").upsert(part.map(toRow));
      if (e) return { ok: false, reason: cloudReason(e, "기기 기록을 클라우드에 올리지 못했습니다.") };
      pushed += part.length;
    }

    const rows: Row[] = [];
    for (let from = 0; ; from += PAGE) {
      const { data: page, error: e } = await user
        .from("video_sessions")
        .select("*")
        .order("created_at", { ascending: false })
        .order("id")
        .range(from, from + PAGE - 1);
      if (e) return { ok: false, reason: cloudReason(e, "클라우드 기록을 읽지 못했습니다.") };
      rows.push(...((page ?? []) as Row[]));
      if (!page || page.length < PAGE) break;
    }
    await upsertRecords(rows.map(fromRow));
    return { ok: true, pushed, pulled: rows.length };
  } catch {
    return { ok: false, reason: "네트워크 문제로 클라우드와 맞추지 못했습니다." };
  }
}

// ---------- 내보내기 ----------

const CSV_COLS: [string, (r: SessionRecord) => string | number | boolean | null][] = [
  ["id", (r) => r.id],
  ["recorded_on", (r) => r.recordedOn],
  ["label", (r) => r.label],
  ["source", (r) => r.source],
  ["capture_id", (r) => r.captureId],
  ["rep_index", (r) => r.repIndex],
  ["motion", (r) => r.motion],
  ["handedness", (r) => r.side],
  ["swing_kind", (r) => r.swingKind],
  ["pose_model", (r) => r.poseModel],
  ["algo_version", (r) => r.algoVersion],
  ["real_hz", (r) => r.realHz],
  ["detect_rate", (r) => r.detectRate],
  ["order", (r) => r.metrics?.order.join(">") ?? null],
  ["in_order", (r) => r.metrics?.inOrder ?? null],
  ["pelvis_peak_ms", (r) => r.metrics?.peaksMs.pelvis ?? null],
  ["torso_peak_ms", (r) => r.metrics?.peaksMs.torso ?? null],
  ["arm_peak_ms", (r) => r.metrics?.peaksMs.arm ?? null],
  ["hand_peak_ms", (r) => r.metrics?.peaksMs.hand ?? null],
  ["pelvis_turn45_ms", (r) => r.metrics?.turnMs?.pelvis ?? null],
  ["torso_turn45_ms", (r) => r.metrics?.turnMs?.torso ?? null],
  ["lifted_pelvis_turn45_ms", (r) => r.metrics?.lifted?.turnMs.pelvis ?? null],
  ["lifted_torso_turn45_ms", (r) => r.metrics?.lifted?.turnMs.torso ?? null],
  ["lifted_sep_max_deg", (r) => r.metrics?.lifted?.sepMaxDeg ?? null],
  ["gap_torso_pelvis_ms", (r) => r.metrics?.gapsMs.torsoPelvis ?? null],
  ["gap_arm_torso_ms", (r) => r.metrics?.gapsMs.armTorso ?? null],
  ["gap_hand_arm_ms", (r) => r.metrics?.gapsMs.handArm ?? null],
  ["foot_ms", (r) => r.metrics?.footMs ?? null],
  ["sep_max_deg", (r) => r.metrics?.sepMaxDeg ?? null],
  ["sep_foot_deg", (r) => r.metrics?.sepFootDeg ?? null],
  ["knee_foot_deg", (r) => r.metrics?.kneeFootDeg ?? null],
  ["knee_event_deg", (r) => r.metrics?.kneeEventDeg ?? null],
  ["pitch_speed_kmh", (r) => r.pitchSpeedKmh],
  ["exit_velo_kmh", (r) => r.exitVeloKmh],
  ["bat_speed_kmh", (r) => r.batSpeedKmh],
  ["outcome_source", (r) => r.outcomeSource],
  ["setting", (r) => r.context?.setting ?? null],
  ["zone", (r) => r.context?.zone ?? null],
  ["intended_zone", (r) => r.context?.intendedZone ?? null],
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
