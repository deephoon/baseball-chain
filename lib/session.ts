// 동작 기록(스윙·투구 1번 = 1개). 영상 분석 기록과 영상 없이 남긴 손 기록(존 탭)을 함께 담음.
// 영상은 저장하지 않음. 추정 지표, 사용자가 입력한 결과값과 투구 상황만 저장.
// 저장 순서: 이 기기(IndexedDB) 먼저, 가능하면 Supabase(video_sessions)에도 올림.
// 클라우드 저장은 Supabase 익명 로그인 사용. 익명 로그인이 꺼져 있거나 표가 없으면 기기에만 남음.
// 익명 계정은 기기마다 따로라서, 클라우드 읽기는 같은 기기의 기록 복구·누락 업로드용. 이메일 계정으로 이으면 그 계정의 다른 기기 기록도 받음.
// 경합 막기: 클라우드 작업(업로드 · 삭제 · 동기화 · 익명 로그인 · 계정 연결)은 탭 사이 잠금(cloudQueue) 안에서 한 줄로 차례 실행.
// 같은 기기의 다른 탭 작업과도 겹치지 않음. 저장 완료 표시는 rev가 같을 때만,
// 지운 기록은 tombstone으로 남겨 클라우드 삭제가 끝날 때까지 받아 오기에서 되살리지 않음.
// 클라우드 삭제 완료는 시작 때 읽은 tombstone과 같을 때만 tombstone을 지움(그 뒤 재저장 · 재삭제 보존)
// 지운 기록 부활 막는 불변 조건(코드 구조로 보장)
// 0. 클라우드 작업은 모두 cloudQueue(탭 사이 잠금 "bc-cloud", 미지원 · 잠금 요청 거부 환경은 탭 안 큐) 안에서만 실행
//    → 한 탭의 업로드 응답 대기 중 다른 탭의 삭제 · 동기화 · 익명 로그인이 끼어들지 않음(탭 안 큐는 같은 탭 안에서만)
// 1. 클라우드 행이 생기는 경로는 업로드(upload)뿐. 모든 업로드(saveCloud, 동기화 push)는 cloudQueue 안에서,
//    네트워크 호출 직전에 IndexedDB를 다시 읽어 "기기에 있고 tombstone이 없는 기록"의 지금 값만 올림.
//    함수 인자 · 미리 찍은 스냅샷은 올리지 않음. 저장 표시는 보낸 rev 기준(markSaved)
// 2. tombstone은 원격 삭제 성공 뒤, 시작 때 읽은 것과 같을 때만 지움(compare-and-delete)
// 3. 0 · 1 · 2의 결과: tombstone이 사라진 뒤 그 id의 원격 행을 다시 만드는 것은 기기(어느 탭이든)에 그 id를 다시 저장한 경우뿐
//    (지우기 뒤 큐에 들어간 업로드는 다시 읽을 때 기록이 없거나 tombstone이 있어 건너뜀)
// 4. 받아 오기 병합은 tombstone id와 기기 쪽 미업로드 기록을 덮지 않음
// 4'. 삭제 전파(tombstone 없이): 전체 받아 오기가 끝까지 성공했을 때만, 지금 계정 소유(owner)로 saved인데 클라우드 목록에 없는 기록을
//    다른 곳에서 지운 것으로 보고 기기에서도 지움(lib/sync.ts goneElsewhere). 부분 실패 · 중단이면 지우지 않음
//    owner = 그 기록을 올리거나 받아 온 계정 id(기기 전용). 다른 계정 소유 · 소유 모름 · local은 지우지 않음
//    → 세션을 잃고 새 익명 계정이 생겨도 옛 계정 소유 기록은 지워지지 않음. 계정을 바꿀 때(adopt)는 local로 바꿔 대상에서 빠짐
// 화면과의 약속
// 5. 공개 클라우드 함수(saveCloud, syncCloud, removeRecord의 클라우드 단계)는 reject하지 않음.
//    잠금 거부 · 인증 · 네트워크 실패 모두 { ok: false, reason }으로 끝남(화면이 "저장 중"에 멈추지 않게)
//    removeRecord의 reject는 기기 지우기 실패 때뿐
//    잠금 안 Supabase 요청은 하나마다 시간 제한(CLOUD_TIMEOUT_MS). 응답이 없어도 잠금이 풀리고 시간 초과 사유로 끝남
// 결정 · 한계
// - 0003_reps.sql의 plate_x · plate_z · launch_angle_deg는 장비 CSV 가져오기(lib/devices)만 채움. toRow · CSV에 넣음
// - device(장비 이름)는 기기 전용. 클라우드에 칸이 없어 toRow에 넣지 않음(0004_device.sql 적용 전). 받아 오기 병합 때 기기 값 유지(lib/sync.ts mergePulled)
//   다른 기기에서 받아 온 장비 기록은 장비 이름이 없어 추세 비교에서 빠짐(lib/trend.ts)
// - getSession이 오류를 돌려주면(토큰 갱신 실패 등) 세션 없음으로 읽지 않고 그 작업을 실패로 끝냄(새 익명 계정 · 계정 전환 없음)
// - 삭제 전파 한계: 받아 오는 동안 다른 기기가 1,000건 넘는 목록에서 행을 지우면 페이지 경계의 행 하나를 못 받아 기기에서 지울 수 있음
//   (클라우드 행은 남아 다음 동기화가 다시 받아 옴)
// - 잠금 요청이 거부되는 환경(탭 안 큐로 대체)의 탭 사이 순서 미보장은 받아들인 한계(HTTPS · localhost 전제)
// - 시간 초과로 끊은 요청이 이미 서버에 닿았으면 서버에서는 늦게 처리될 수 있음(잠금 밖 순서는 보장 못 함)
// 계정 연결(익명 → 이메일, 아래 「계정 연결」 절)
// - PKCE: 메일 요청 때 이 브라우저 저장소에 code verifier를 남기고, 돌아온 주소의 code는 그 verifier로만 교환(lib/supabase/client.ts flowType pkce)
//   → 이 기기에서 요청하지 않은 링크 · 주소 조각 토큰(#access_token)은 받지 않음
// - 처음 연결은 updateUser로 같은 사용자 id를 정식 계정으로 바꿈(owner_id 그대로)
// - 다른 계정 로그인: 교환(새 계정 확인) → 원래 세션으로 되돌림 → 화면 확인("N건을 이메일 계정과 합칠까요?") 뒤에만
//   익명 계정 행 받아 병합 → local 표시 → 익명 계정 행 삭제 → 새 세션 → 동기화. 클라우드 행은 여전히 upload로만 생김(불변 조건 1)
// - 메일 링크 주소는 supabase 클라이언트가 스스로 읽지 않음(detectSessionInUrl false). 화면이 finishLink로 넘김
// - 한계: 이미 정식 계정인 기기는 다른 계정으로 바꾸지 않음. 옛 익명 계정이 가진 id의 기록은 RLS 때문에 새 계정에 올라가지 않음(권한 사유로 동기화 멈춤)

import type { ChainKey, ChainResult } from "./chain";
import type { DeviceId } from "./devices/import";
import type { MotionKind, Side } from "./pose";
import { goneElsewhere, mergePulled, pushInBatches, savedCopy, serialQueue, singleFlight } from "./sync";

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
  // 장비 값(source "device"만). 홈 통과 위치 m(포수 시점 오른쪽 +, 높이는 지면 기준), 발사각 deg
  plateX?: number | null;
  plateZ?: number | null;
  launchAngleDeg?: number | null;
  // 장비 이름. 기기 전용(클라우드로 안 보냄)
  device?: DeviceId;
  // 장비 고유 키 원문(PitchUID 등, 없으면 날짜 · 시각 조합). 기기 전용. 0004 적용 때 (owner, device, external_id) 대조용
  externalId?: string;
  // saved 기록을 가진 클라우드 계정 id. 기기 전용(클라우드로 안 보냄). 삭제 전파 대상 판단(불변 조건 4')
  owner?: string;
  context?: PitchContext;
  note: string | null;
  cloud: "saved" | "local"; // 클라우드에 올라갔는지
  // 이 기기에서 마지막으로 저장한 표시(시각 ISO + 임의 꼬리, stamp). 기기 전용(클라우드로 안 보냄). 저장 완료 표시 판단에 씀
  rev?: string;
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
// 지운 기록 표시(키 = id, at = 지운 때 stamp). 클라우드에서도 지워질 때까지 남김
const TOMBS = "tombstones";
type Tomb = { id: string; at?: string };
// 기기 전용 표시(키 = 이름). 예전 기록 이전에서 본 id 목록(예전 판은 완료 여부 true)
const META = "meta";
const LEGACY_DONE = "legacyMigrated";
// 1 → 2: tombstones 추가. 2 → 3: meta 추가. 기존 데이터는 그대로 둠
const DB_VERSION = 3;
// 예전 localStorage 기록(500개 상한). 키가 있을 때마다 새 id만 옮기고(본 id는 meta) localStorage는 지우기 시도
const LEGACY_KEY = "bc.videoSessions.v1";

// rev · tombstone 표시값. 시각(ISO) + 임의 꼬리라서 같은 밀리초에 두 번 써도 서로 다름(같음 비교로 판단)
const stamp = () => `${new Date().toISOString()}~${crypto.randomUUID()}`;

let dbPromise: Promise<IDBDatabase> | null = null;
function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  const p = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "id" });
      if (!db.objectStoreNames.contains(TOMBS)) db.createObjectStore(TOMBS, { keyPath: "id" });
      if (!db.objectStoreNames.contains(META)) db.createObjectStore(META);
    };
    req.onsuccess = () => {
      const db = req.result;
      // 다른 탭이 더 새 버전으로 올리려 하면 연결을 닫아 막지 않음. 다음 호출에서 다시 엶
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };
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
async function write(stores: string[], fn: (t: IDBTransaction) => void): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const t = db.transaction(stores, "readwrite");
    fn(t);
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

// tombstone 읽기. ids가 있으면 그 id만
async function readTombs(ids?: string[]): Promise<Tomb[]> {
  const db = await openDb();
  const all = await new Promise<Tomb[]>((resolve, reject) => {
    const req = db.transaction(TOMBS).objectStore(TOMBS).getAll();
    req.onsuccess = () => resolve(req.result as Tomb[]);
    req.onerror = () => reject(req.error);
  });
  return ids ? all.filter((t) => ids.includes(t.id)) : all;
}

// 올릴 기록 읽기(불변 조건 1). 기기 기록 · tombstone을 한 트랜잭션에서 읽어 tombstone 없는 기록의 지금 값만 반환
// ids 있으면 그 id만, 없으면 미업로드(cloud local) 전체
async function readUploadable(ids?: string[]): Promise<SessionRecord[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const t = db.transaction([STORE, TOMBS]);
    const all = t.objectStore(STORE).getAll();
    const tombs = t.objectStore(TOMBS).getAllKeys();
    // 같은 트랜잭션 요청은 낸 순서대로 끝남. 두 번째가 끝나면 둘 다 준비됨
    tombs.onsuccess = () => {
      const dead = new Set(tombs.result as string[]);
      const keep = (r: SessionRecord) => !dead.has(r.id) && (ids ? ids.includes(r.id) : r.cloud === "local");
      resolve((all.result as SessionRecord[]).filter(keep).map(normalize));
    };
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

// 예전 배열 항목 검사. id · createdAt이 글자가 아니면 손상 항목으로 건너뜀(IndexedDB 키 오류 막기)
function isLegacyRecord(v: unknown): v is SessionRecord {
  const r = v as Partial<SessionRecord> | null;
  return typeof r === "object" && r !== null && typeof r.id === "string" && r.id !== "" && typeof r.createdAt === "string";
}

// 예전 기록 이전. 키가 남아 있으면 완료 표시와 관계없이 다시 확인
// (업데이트 전 탭이 이전 뒤 같은 키에 새 기록을 쓸 수 있음)
// 옮기는 것: 기기에 없고 tombstone도 없고 앞선 이전에서 본 적 없는 id. 이미 있는 id는 덮지 않음(기기 쪽 유지)
// 본 id는 meta(LEGACY_DONE)에 목록으로 남김 → 지운 뒤 tombstone이 사라져도 예전 키의 사본으로 되살리지 않음
// 예전 완료 표시(true, 목록 없음)는 기기 · tombstone 기준만 적용
// 확인 · 옮기기 · 본 id 기록을 한 트랜잭션에서 처리. 실패하면 키를 지우지 않음(다음 로드에서 다시 시도)
// localStorage 지우기 실패는 무시(본 id 목록이 같은 기록 재이전 막음)
async function migrateLegacy(): Promise<void> {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(LEGACY_KEY);
  } catch {
    return;
  }
  if (!raw) return;
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(raw);
  } catch {
    parsed = null;
  }
  const list = (Array.isArray(parsed) ? parsed : []).filter(isLegacyRecord);
  await write([STORE, TOMBS, META], (t) => {
    const meta = t.objectStore(META);
    const s = t.objectStore(STORE);
    const prev = meta.get(LEGACY_DONE);
    const keys = s.getAllKeys();
    const tombs = t.objectStore(TOMBS).getAllKeys();
    // 같은 트랜잭션 요청은 낸 순서대로 끝남. 마지막이 끝나면 셋 다 준비됨
    tombs.onsuccess = () => {
      const seen = new Set(Array.isArray(prev.result) ? (prev.result as string[]) : []);
      const skip = new Set([...(keys.result as string[]), ...(tombs.result as string[]), ...seen]);
      for (const r of list) {
        seen.add(r.id);
        if (skip.has(r.id)) continue;
        skip.add(r.id);
        s.put(normalize(r));
      }
      meta.put([...seen], LEGACY_DONE);
    };
  });
  try {
    window.localStorage.removeItem(LEGACY_KEY);
  } catch {
    // 지우기 막힌 브라우저. 완료 표시가 있어 다시 옮기지 않음
  }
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

// 이전 실패는 읽기를 막지 않음(완료 표시가 없으므로 다음 로드에서 다시 시도)
function ensureLoaded(): Promise<void> {
  loading ??= migrateLegacy()
    .catch(() => {})
    .then(refresh)
    .catch(() => {
      loading = null;
      loadError = "이 기기 저장소를 열지 못했습니다. 브라우저 설정을 확인해 주세요.";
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

// 사용자가 만든 · 고친 기록 저장. 새 rev와 cloud local을 붙여 저장하고 저장한 값을 돌려줌
// 같은 id를 다시 저장하면 그 id의 tombstone은 지움(지운 뒤 다시 저장한 기록)
export async function upsertLocal(rec: SessionRecord): Promise<SessionRecord> {
  const next: SessionRecord = { ...rec, cloud: "local", rev: stamp() };
  await ensureLoaded();
  await write([STORE, TOMBS], (t) => {
    t.objectStore(STORE).put(next);
    t.objectStore(TOMBS).delete(next.id);
  });
  await afterWrite();
  return next;
}

// 클라우드 저장 완료 표시. 기기 기록이 있고 rev가 보낸 때와 같을 때만 saved + owner로 바꿈(같은 트랜잭션에서 읽고 씀)
// 반환: 그 사이 기기에서 지워져 표시하지 못한 개수
async function markSaved(sent: { id: string; rev?: string }[], owner: string): Promise<number> {
  if (!sent.length) return 0;
  let gone = 0;
  await write([STORE], (t) => {
    const s = t.objectStore(STORE);
    for (const r of sent) {
      const req = s.get(r.id);
      req.onsuccess = () => {
        const current = req.result as SessionRecord | undefined;
        if (!current) gone++;
        const next = savedCopy(current, r.rev, owner);
        if (next) s.put(next);
      };
    }
  });
  await afterWrite();
  return gone;
}

// 받아 온 행 병합. 기기 기록 · tombstone을 같은 트랜잭션에서 읽어 판단(받아 오는 동안 바뀐 기기 기록 반영)
// owner = 받아 온 계정 id(병합한 기록에 붙임). prune = 전체 받아 오기 성공 → 다른 곳에서 지운 기록도 지움(불변 조건 4')
async function mergeRemote(pulled: SessionRecord[], owner: string, prune: boolean): Promise<void> {
  if (!pulled.length && !prune) return;
  await write([STORE, TOMBS], (t) => {
    const s = t.objectStore(STORE);
    const all = s.getAll();
    const tombs = t.objectStore(TOMBS).getAllKeys();
    // 같은 트랜잭션 요청은 낸 순서대로 끝남. 두 번째가 끝나면 둘 다 준비됨
    tombs.onsuccess = () => {
      const current = new Map((all.result as SessionRecord[]).map((r) => [r.id, r]));
      for (const r of mergePulled(current, pulled, new Set(tombs.result as string[]))) s.put({ ...r, owner });
      if (prune) for (const id of goneElsewhere(current, pulled, owner)) s.delete(id);
    };
  });
  await afterWrite();
}

// 기기에서 지우고 tombstone을 남김. 클라우드 삭제가 끝날 때까지 받아 오기에서 되살리지 않음
async function removeLocal(id: string): Promise<void> {
  await write([STORE, TOMBS], (t) => {
    t.objectStore(STORE).delete(id);
    t.objectStore(TOMBS).put({ id, at: stamp() } satisfies Tomb);
  });
  await afterWrite();
}

// 기록 지우기. 기기에서 먼저 지움(실패하면 throw → 화면이 알림). 클라우드는 저장 · 동기화 뒤 차례로 지움
// cloud 표시와 상관없이 시도. 실패하면 tombstone이 남아 다음 동기화가 다시 지움
// reject는 기기 지우기 실패 때뿐. 클라우드 단계는 기다리지 않고 실패도 삼킴(불변 조건 5)
export async function removeRecord(id: string): Promise<void> {
  await removeLocal(id);
  void cloudQueue(() => deleteCloud([id])).catch(() => {});
}

// ---------- 클라우드 저장 ----------

// skipped: 차례가 왔을 때나 업로드 응답 대기 중 기기에서 지워진 기록(저장 완료와 구분)
export type CloudResult = { ok: true; skipped?: "deleted" } | { ok: false; reason: string };

// 클라우드 행. 기기 전용 값(device · rev · cloud · owner)은 넣지 않음
export function toRow(r: SessionRecord) {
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
    plate_x: r.plateX ?? null,
    plate_z: r.plateZ ?? null,
    launch_angle_deg: r.launchAngleDeg ?? null,
    setting: r.context?.setting ?? null,
    zone: r.context?.zone ?? null,
    pitch_type: r.context?.pitchType ?? null,
    swing_result: r.context?.swingResult ?? null,
    contact_quality: r.context?.contactQuality ?? null,
    note: r.note,
  };
}

type Row = ReturnType<typeof toRow>;

// 클라우드 행 → 기기 기록(saved). 기기 전용 값은 없음. 시험(scripts/trend.test.ts 왕복)도 씀
export function fromRow(w: Row): SessionRecord {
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
    plateX: w.plate_x,
    plateZ: w.plate_z,
    launchAngleDeg: w.launch_angle_deg,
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

type Cloud = (typeof import("./supabase/client"))["supabase"];
// 시험 전용 클라이언트(scripts/session.test.ts가 가짜 Supabase를 끼움). undefined면 운영 경로 그대로
let testCloud: Cloud | null | undefined;
export function setCloudClientForTest(c: Cloud | null | undefined): void {
  testCloud = c;
}

async function client(): Promise<Cloud | null> {
  if (testCloud !== undefined) return testCloud;
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) return null;
  const { supabase } = await import("./supabase/client");
  return supabase;
}

// 저장된 로그인 세션(토큰 + 사용자). 없으면 null
// getSession이 오류를 돌려주면(만료 토큰 갱신 실패 등, 세션은 null) AuthUnknown throw: 세션 없음으로 읽지 않음
// (새 익명 계정을 만들거나 계정 전환 단계를 건너뛰지 않게). 사유는 failReason
type Tokens = { access_token: string; refresh_token: string };
type Sess = Tokens & { user: AuthUser };
class AuthUnknown extends Error {}
const AUTH_UNKNOWN_REASON = "로그인 상태를 확인하지 못했습니다. 잠시 뒤 다시 시도해 주세요.";
async function currentSession(sb: Cloud): Promise<Sess | null> {
  const { data, error } = await timed(() => sb.auth.getSession());
  if (error) throw new AuthUnknown();
  return (data.session as Sess | null) ?? null;
}

// 익명 로그인입니다. 세션은 브라우저에 남아서 같은 기기는 같은 계정을 씁니다.
// cloudQueue 안에서만 부름. 잠금을 잡은 뒤 세션을 다시 확인하므로, 다른 탭이 먼저 만든 세션을 씀(익명 계정 2개 막기)
// uid = 지금 계정 id(저장 완료 표시의 owner)
async function ensureUser(): Promise<{ sb: Cloud; uid: string; error: null } | { sb: null; uid: null; error: string }> {
  const sb = await client();
  if (!sb) return { sb: null, uid: null, error: "클라우드 설정이 없습니다." };
  const cur = await currentSession(sb);
  if (cur) return { sb, uid: cur.user.id, error: null };
  const { data, error } = await timed(() => sb.auth.signInAnonymously());
  if (error) return { sb: null, uid: null, error: "클라우드 저장이 아직 켜지지 않았습니다(익명 로그인 꺼짐)." };
  const uid = data?.user?.id ?? (await currentSession(sb))?.user.id;
  if (!uid) return { sb: null, uid: null, error: "클라우드에 연결하지 못했습니다." };
  return { sb, uid, error: null };
}

// 클라우드 작업 차례 실행(저장 응답 전 삭제가 먼저 닿아 행이 남는 경합 막기)
// 탭 사이 잠금(Web Locks, 이름별 요청 순서대로 하나씩): 같은 기기의 모든 탭 작업이 한 줄
// navigator.locks 없는 브라우저는 탭 안 큐로 대체(그때는 탭 사이 순서 보장 없음)
// 잠금 요청이 콜백 전에 거부되는 환경(샌드박스 iframe · opaque origin의 SecurityError)도 탭 안 큐로 대체.
// 한 번 거부되면 이 탭은 이후 잠금을 다시 요청하지 않음(locksDenied). 거부 전에 이미 요청한 작업도 거부 순서대로 탭 안 큐에 들어감
const CLOUD_LOCK = "bc-cloud";
const tabQueue = serialQueue();
let locksDenied = false;
// 잠금 요청은 부른 즉시(첫 await 전) 들어가므로 같은 탭의 부른 순서가 유지됨
async function cloudQueue<T>(fn: () => Promise<T>): Promise<T> {
  const locks = locksDenied || typeof navigator === "undefined" ? undefined : navigator.locks;
  if (!locks) return tabQueue(fn);
  let started = false;
  try {
    return await locks.request(CLOUD_LOCK, { mode: "exclusive" }, () => {
      started = true;
      return fn();
    });
  } catch (e) {
    // 작업 자체의 실패는 그대로 전달. 콜백 전 실패만 잠금 거부로 봄
    if (started) throw e;
    locksDenied = true;
    return tabQueue(fn);
  }
}

// 클라우드 요청 하나의 시간 제한. 잠금 안 요청이 응답하지 않아도 잠금이 풀리게 함(다른 탭 · 화면이 "저장 중"에 멈추지 않게)
const CLOUD_TIMEOUT_MS = 15_000;
let cloudTimeoutMs = CLOUD_TIMEOUT_MS;
// 시험 전용 시간 제한(ms). 없으면 기본값
export function setCloudTimeoutForTest(ms?: number): void {
  cloudTimeoutMs = ms ?? CLOUD_TIMEOUT_MS;
}
class CloudTimeout extends Error {}
const TIMEOUT_REASON = "클라우드 응답이 없어 작업을 중단했습니다. 다음에 다시 시도해 주세요.";
// 잠금 안 작업의 예외 → 사유. 시간 초과 · 로그인 상태 모름은 각 사유, 나머지는 fallback
const failReason = (e: unknown, fallback: string) => (e instanceof CloudTimeout ? TIMEOUT_REASON : e instanceof AuthUnknown ? AUTH_UNKNOWN_REASON : fallback);

// run에 취소 신호를 넘겨 실행. 시간 초과면 CloudTimeout으로 끝내고 신호를 끊음
// PostgREST 요청은 abortSignal로 실제 요청도 끊김. 인증 호출(getSession · signInAnonymously)은 취소 API가 없어 기다리기만 멈춤
async function timed<T>(run: (signal: AbortSignal) => PromiseLike<T>): Promise<T> {
  const ac = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      // 거부를 먼저 정해 취소 응답(AbortError)보다 앞서게 함
      reject(new CloudTimeout());
      ac.abort();
    }, cloudTimeoutMs);
  });
  try {
    return await Promise.race([run(ac.signal), late]);
  } finally {
    clearTimeout(timer);
  }
}

// 오류 code로 사유 판단. message 글자는 보지 않음(check · RLS 메시지에도 표 이름이 들어감)
// 42P01 · PGRST205 = 표 없음(0002 미실행), PGRST204 = 칸 없음(0003 미실행)
// 22xxx 값 형식 · 23xxx 제약(23514 check 등) = 그 행 값 문제, 42501 = 권한(RLS), PGRST3xx = 로그인 토큰 문제
function cloudReason(e: { code?: string; message: string }, fallback: string): string {
  const code = e.code ?? "";
  if (code === "PGRST204") return "클라우드 표가 최신이 아닙니다(0003 마이그레이션 필요).";
  if (code === "42P01" || code === "PGRST205") return "클라우드 저장소가 아직 준비되지 않았습니다.";
  if (code.startsWith("22") || code.startsWith("23")) return "클라우드가 받지 않는 값이 있어 그 기록은 올리지 못했습니다(값 확인 필요).";
  if (code === "42501" || code.startsWith("PGRST3")) return "클라우드 권한이 없어 올리지 못했습니다. 로그인 상태를 확인해 주세요.";
  return fallback;
}

// DB가 행을 거부한 오류 종류. value = 그 행 값 문제(22xxx · 23xxx), session = 권한(42501 · RLS)
// 둘 다 같은 묶음의 다른 행은 올라갈 수 있음. 한 행씩 다시 올릴 때 session이 나오면 세션 전체 문제로 보고 멈춤(lib/sync.ts pushInBatches)
type Rejected = "value" | "session" | undefined;
function rowRejected(e: { code?: string }): Rejected {
  const code = e.code ?? "";
  if (code.startsWith("22") || code.startsWith("23")) return "value";
  return code === "42501" ? "session" : undefined;
}

// 업로드(클라우드 행을 만드는 유일한 경로, 불변 조건 1). cloudQueue 안에서만 부름
// ids 기록을 네트워크 호출 직전에 기기에서 다시 읽어 올림. 지웠거나 tombstone이 있는 id는 건너뜀
// 성공하면 보낸 rev 기준 saved 표시(표시 실패는 무시: local로 남아 다음 동기화가 다시 올림)
// 반환: 실패 이유(error), 행 거부 종류(rejected), 실제로 보낸 개수(sent, 건너뛴 id 제외), 응답 대기 중 기기에서 지워진 개수(gone)
// 시간 초과는 CloudTimeout throw
async function upload(sb: Cloud, uid: string, ids: string[], fallback: string): Promise<{ error: string | null; rejected: Rejected; sent: number; gone: number }> {
  const recs = await readUploadable(ids);
  if (!recs.length) return { error: null, rejected: undefined, sent: 0, gone: 0 };
  const { error } = await timed((signal) => sb.from("video_sessions").upsert(recs.map(toRow)).abortSignal(signal));
  if (error) return { error: cloudReason(error, fallback), rejected: rowRejected(error), sent: 0, gone: 0 };
  const gone = await markSaved(recs, uid).catch(() => 0);
  return { error: null, rejected: undefined, sent: recs.length, gone };
}

// 클라우드에 올림(앞선 클라우드 작업 뒤 차례로). target은 id만 씀: 올리는 값은 차례가 왔을 때의 기기 기록
// 차례 전이나 업로드 응답 대기 중 지운 기록은 skipped: "deleted"로 알림(실패도 저장 완료도 아님)
// 응답 대기 중 지운 기록의 클라우드 행은 지우기가 뒤에 큐에 넣은 클라우드 삭제가 지움(불변 조건 0)
// reject하지 않음(불변 조건 5): 잠금 · 인증 · 네트워크 실패 모두 { ok: false, reason }
export function saveCloud(target: { id: string }): Promise<CloudResult> {
  const fail = "네트워크 문제로 클라우드에 저장하지 못했습니다.";
  return cloudQueue(async (): Promise<CloudResult> => {
    try {
      const u = await ensureUser();
      if (!u.sb) return { ok: false, reason: u.error };
      const { error: e, sent, gone } = await upload(u.sb, u.uid, [target.id], "클라우드 저장에 실패했습니다.");
      if (e) return { ok: false, reason: e };
      return sent && !gone ? { ok: true } : { ok: true, skipped: "deleted" };
    } catch (e) {
      return { ok: false, reason: failReason(e, fail) };
    }
  }).catch((): CloudResult => ({ ok: false, reason: fail }));
}

const PAGE = 1000; // PostgREST 한 번 응답 최대 행 수(Supabase 기본값)
const PUSH_BATCH = 200;

// tombstone 기록을 클라우드에서 지우고, 지운 묶음의 tombstone도 지움(ids 없으면 tombstone 전체). 성공 여부 반환
// 대상은 시작할 때 읽은 tombstone. 그 사이 다시 저장한 id(tombstone 없음)는 지우지 않음
// tombstone 지우기는 compare-and-delete: 같은 트랜잭션에서 다시 읽어 at이 시작 때와 같을 때만 지움
// → 삭제 시작 뒤 생긴 새 tombstone(재저장 뒤 재삭제)은 이전 삭제 완료로 사라지지 않음
// 로그인 세션이 없으면 이 기기 계정의 클라우드 행도 없으므로 시도하지 않음(tombstone 유지)
// 0행 삭제(이미 지움 · 올린 적 없음)도 성공으로 봄. 본인 행만 보이므로(RLS) 받아 오기에서 되살아날 행이 없음
async function deleteCloud(ids?: string[]): Promise<boolean> {
  try {
    const sb = await client();
    if (!sb) return false;
    if (!(await currentSession(sb))) return false;
    const tombs = await readTombs(ids);
    for (let i = 0; i < tombs.length; i += PUSH_BATCH) {
      const part = tombs.slice(i, i + PUSH_BATCH);
      const ids = part.map((t) => t.id);
      const { error } = await timed((signal) => sb.from("video_sessions").delete().in("id", ids).abortSignal(signal));
      if (error) return false;
      await write([TOMBS], (t) => {
        const s = t.objectStore(TOMBS);
        for (const read of part) {
          const req = s.get(read.id);
          req.onsuccess = () => {
            if ((req.result as Tomb | undefined)?.at === read.at) s.delete(read.id);
          };
        }
      });
    }
    return true;
  } catch {
    return false;
  }
}

export type SyncResult = { ok: true; pushed: number; pulled: number } | { ok: false; reason: string };

// 기기와 클라우드 맞추기(동시 호출은 하나로 합치고, 다른 클라우드 작업과 차례로 실행)
// 1) 지운 기록(tombstone)을 클라우드에서 지움 2) 못 올린 기기 기록을 올림(1 뒤에 기기에서 다시 계산, 성공 묶음마다 saved 표시)
// 3) 클라우드 본인 행을 받아 병합. 기기 쪽 미업로드 기록과 tombstone id는 덮지 않음
//    전부 받았으면 이 계정 소유 saved 기록 중 클라우드에 없는 것(다른 기기에서 지움)을 기기에서도 지움(불변 조건 4')
// reject하지 않음(불변 조건 5): 실패는 { ok: false, reason }
export const syncCloud = singleFlight(() =>
  cloudQueue(syncOnce).catch((): SyncResult => ({ ok: false, reason: "네트워크 문제로 클라우드와 맞추지 못했습니다." })),
);

async function syncOnce(): Promise<SyncResult> {
  try {
    const sb = await client();
    if (!sb) return { ok: false, reason: "클라우드 설정이 없습니다." };
    // 로그인 세션이 없으면 받아 올 본인 기록도 없음. 올릴 기록이 있을 때만 익명 로그인
    // 이 목록은 로그인 여부 판단에만 씀. 올릴 대상은 아래에서 다시 읽음(인증 대기 중 지운 기록 제외)
    // 탭 메모리 사본(cache)이 아니라 IndexedDB에서 읽음(다른 탭이 방금 저장한 기록 포함)
    await ensureLoaded();
    const hasPending = (await readUploadable()).length > 0;
    if (!(await currentSession(sb)) && !hasPending) return { ok: true, pushed: 0, pulled: 0 };
    const u = await ensureUser();
    if (!u.sb) return { ok: false, reason: u.error };
    const user = u.sb;

    if (!(await deleteCloud())) return { ok: false, reason: "지운 기록을 클라우드에서 지우지 못했습니다." };

    // 올릴 대상은 삭제 처리 뒤 기기에서 다시 계산. 묶음마다 upload가 호출 직전에 한 번 더 읽음
    const pending = (await readUploadable()).map((r) => r.id);
    const { pushed, error: pushError, rejected } = await pushInBatches(
      pending,
      PUSH_BATCH,
      (part) => upload(user, u.uid, part, "기기 기록을 클라우드에 올리지 못했습니다."),
      async () => {},
    );
    if (pushError) return { ok: false, reason: pushError };

    const pulled = await pullAll(user);
    if ("error" in pulled) return { ok: false, reason: pulled.error };
    const rows = pulled.rows;
    await mergeRemote(rows.map(fromRow), u.uid, true);
    // 거부된 행은 기기에 local로 남음. 받아 오기까지 마친 뒤 첫 거부 사유로 알림
    if (rejected) return { ok: false, reason: rejected };
    return { ok: true, pushed, pulled: rows.length };
  } catch (e) {
    return { ok: false, reason: failReason(e, "네트워크 문제로 클라우드와 맞추지 못했습니다.") };
  }
}

// 지금 로그인 계정의 클라우드 행 전체(페이지 나눠 받음). cloudQueue 안에서만 부름
async function pullAll(user: Cloud): Promise<{ rows: Row[] } | { error: string }> {
  const rows: Row[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data: page, error: e } = await timed((signal) =>
      user
        .from("video_sessions")
        .select("*")
        .order("created_at", { ascending: false })
        .order("id")
        .range(from, from + PAGE - 1)
        .abortSignal(signal),
    );
    if (e) return { error: cloudReason(e, "클라우드 기록을 읽지 못했습니다.") };
    rows.push(...((page ?? []) as Row[]));
    if (!page || page.length < PAGE) break;
  }
  return { rows };
}

// ---------- 계정 연결(익명 → 이메일) ----------
// 기기마다 생긴 익명 계정을 이메일 계정으로 이어 다른 기기 기록과 합침
// - 이 기기가 익명이고 이메일이 처음이면: updateUser({ email }) → 확인 메일. 확인하면 같은 사용자 id가 정식 계정이 됨(owner_id 그대로, 행 이동 없음)
// - 이메일이 이미 다른 계정이면(email_exists): 그 계정 로그인 메일(signInWithOtp, 새 계정 만들지 않음)
// - 세션 없는 기기: 로그인 메일(없으면 계정 만듦)
// - 메일 요청은 PKCE(flowType pkce): 요청한 브라우저 저장소에 code verifier가 남음. 돌아온 주소의 code는 그 verifier가 있어야 교환됨
// - 메일 링크로 돌아오면(finishLink) code 교환 = 새 계정 확인. 같은 사용자면 바로 끝. 다른 계정이면 원래 세션으로 되돌린 뒤
//   확인 질문({ ok: "ask" })을 돌려주고, 화면이 confirmLink를 불러야만 합침(adopt → 새 세션 → 동기화). cancelLink는 합치지 않음
// - 대상 계정이 익명이거나, 이 기기가 이미 정식 계정이면 바꾸지 않음(그 계정 행을 지우지 않게)
// 모두 cloudQueue 안에서 실행, reject하지 않음(불변 조건 0 · 5)
// 막지 못하는 공격: 공격자가 자기 익명 계정에서 피해자 이메일로 updateUser → 피해자가 그 확인 메일 링크를 열면 서버에서 이메일 확인이 끝남
//   (이 기기에는 verifier가 없어 교환은 거부). 그 뒤 피해자가 같은 이메일로 연결하면 공격자가 만든 계정으로 들어가게 됨. 서버 설정 영역

export type AccountState =
  | { kind: "off" }
  | { kind: "none" }
  | { kind: "anon"; pendingEmail: string | null }
  | { kind: "linked"; email: string | null }
  | { kind: "error"; reason: string };
export type LinkResult = { ok: true; sent: "confirm" | "login" } | { ok: false; reason: string };
export type LinkDone = { ok: true; merged: number; pulled: number; syncReason: string | null };
// ask = 다른 계정과 합치기 전 확인 질문(email = 교환으로 확인한 계정 이메일, count = 그 계정에 올릴 이 기기 기록 수)
export type FinishResult = LinkDone | { ok: "ask"; email: string | null; count: number } | { ok: false; reason: string };

type AuthUser = { id: string; email?: string | null; new_email?: string | null; is_anonymous?: boolean };
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// 인증 오류 code → 사유. message 글자는 보지 않음
function authReason(e: { code?: string }, fallback: string): string {
  const code = e.code ?? "";
  if (code === "over_email_send_rate_limit" || code === "over_request_rate_limit") return "메일을 너무 자주 요청했습니다. 잠시 뒤 다시 시도해 주세요.";
  if (code === "email_address_invalid" || code === "validation_failed") return "이메일 주소를 확인해 주세요.";
  if (code === "otp_expired" || code === "flow_state_expired" || code === "flow_state_not_found" || code === "bad_code_verifier")
    return "만료됐거나 이미 사용한 메일 링크라 쓸 수 없습니다. 메일을 다시 받아 주세요.";
  if (code === "pkce_code_verifier_not_found") return NOT_THIS_DEVICE;
  if (code === "email_provider_disabled" || code === "signup_disabled" || code === "anonymous_provider_disabled" || code === "otp_disabled")
    return "클라우드 계정 기능이 아직 켜지지 않았습니다.";
  return fallback;
}
const isTaken = (e: { code?: string } | null) => e?.code === "email_exists" || e?.code === "user_already_exists";
const NOT_THIS_DEVICE = "이 브라우저에서 요청한 메일 링크가 아니라 연결하지 않았습니다. 이 기기에서 메일을 다시 받아 주세요.";
const SWITCH_BLOCKED = "이 기기는 이미 다른 이메일 계정에 연결돼 있어 계정을 바꾸지 않았습니다.";

// 이 기기의 계정 상태. 서버의 최신 사용자 값(getUser)을 먼저 보고, 실패하면 저장된 세션 값
export function accountState(): Promise<AccountState> {
  const fail = (): AccountState => ({ kind: "error", reason: "계정 상태를 읽지 못했습니다." });
  return cloudQueue(async (): Promise<AccountState> => {
    try {
      const sb = await client();
      if (!sb) return { kind: "off" };
      const cur = await currentSession(sb);
      if (!cur) return { kind: "none" };
      const fresh = await timed(() => sb.auth.getUser()).catch(() => null);
      const user = (fresh?.data.user ?? cur.user) as AuthUser;
      if (user.is_anonymous) return { kind: "anon", pendingEmail: user.new_email ?? null };
      return { kind: "linked", email: user.email ?? null };
    } catch {
      return fail();
    }
  }).catch(fail);
}

// 확인 · 로그인 메일 요청. redirectTo = 메일 링크가 돌아올 주소(Supabase Redirect URL 허용 목록에 있어야 함)
// sent는 내부 구분(confirm = 처음 연결, login = 이미 있는 계정 · 세션 없는 기기). 화면은 둘을 같은 문구로 안내(가입 여부 노출 막기)
export function requestLink(email: string, redirectTo: string): Promise<LinkResult> {
  const fail = "네트워크 문제로 메일을 보내지 못했습니다.";
  const addr = email.trim().toLowerCase();
  if (addr.length > 254 || !EMAIL_RE.test(addr)) return Promise.resolve({ ok: false, reason: "이메일 주소를 확인해 주세요." });
  return cloudQueue(async (): Promise<LinkResult> => {
    try {
      const sb = await client();
      if (!sb) return { ok: false, reason: "클라우드 설정이 없습니다." };
      const login = async (create: boolean): Promise<LinkResult> => {
        const { error } = await timed(() => sb.auth.signInWithOtp({ email: addr, options: { shouldCreateUser: create, emailRedirectTo: redirectTo } }));
        return error ? { ok: false, reason: authReason(error, "로그인 메일을 보내지 못했습니다.") } : { ok: true, sent: "login" };
      };
      const user = (await currentSession(sb))?.user;
      // 세션 없음: 이 기기에서 올린 기록도 없음. 이메일 계정으로 바로 로그인(없으면 만듦)
      if (!user) return await login(true);
      if (!user.is_anonymous) {
        return user.email?.toLowerCase() === addr ? { ok: false, reason: "이미 이 이메일로 연결돼 있습니다." } : { ok: false, reason: SWITCH_BLOCKED };
      }
      const { error } = await timed(() => sb.auth.updateUser({ email: addr }, { emailRedirectTo: redirectTo }));
      if (!error) return { ok: true, sent: "confirm" };
      // 이미 다른 계정의 이메일: 그 계정 로그인 메일(링크를 열고 확인하면 이 기기 기록을 그 계정에 합침)
      if (isTaken(error)) return await login(false);
      return { ok: false, reason: authReason(error, "확인 메일을 보내지 못했습니다.") };
    } catch (e) {
      return { ok: false, reason: failReason(e, fail) };
    }
  }).catch((): LinkResult => ({ ok: false, reason: fail }));
}

// 확인을 기다리는 다른 계정 연결(이 탭 메모리에만. 새로 고치면 사라져 메일을 다시 받아야 함)
// next = 교환으로 받은 새 계정 토큰, from = 되돌린 원래(익명) 계정 id
let pendingLink: { next: Tokens; uid: string; email: string | null; from: string } | null = null;

// 메일 링크로 돌아온 주소 처리. 할 일이 없는 주소(code · 오류 없음)면 null
// 받는 것: ?code=…(&sb_flow_id=…) 하나. 주소 조각 토큰(#access_token=…)은 이 기기 요청과 묶였는지 알 수 없어 거부
// 순서: 지금 세션 읽기(실패하면 중단) → code 교환(이 브라우저 verifier 필요 = 새 계정 확인) → 같은 사용자면 동기화 후 끝
//   → 다른 계정이면 원래 세션으로 되돌림(세션 없던 기기는 새 익명 세션) → 대상이 익명 · 이 기기가 정식 계정이면 거부 → 확인 질문
export function finishLink(href: string): Promise<FinishResult> | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  const q = url.searchParams;
  const h = new URLSearchParams(url.hash.replace(/^#/, ""));
  const errCode = q.get("error_code") ?? h.get("error_code");
  if (q.get("error") || h.get("error") || errCode)
    return Promise.resolve({ ok: false, reason: authReason({ code: errCode ?? "" }, "메일 링크로 로그인하지 못했습니다.") });
  if (h.get("access_token") || h.get("refresh_token")) return Promise.resolve({ ok: false, reason: NOT_THIS_DEVICE });
  const code = q.get("code");
  if (!code) return null;
  const flowId = q.get("sb_flow_id");
  const fail = "네트워크 문제로 로그인을 마치지 못했습니다.";
  return cloudQueue(async (): Promise<FinishResult> => {
    try {
      const sb = await client();
      if (!sb) return { ok: false, reason: "클라우드 설정이 없습니다." };
      const prev = await currentSession(sb);
      const { data, error } = await timed(() => sb.auth.exchangeCodeForSession(code, flowId ? { flowId } : undefined));
      if (error || !data.session) return { ok: false, reason: authReason(error ?? {}, "메일 링크로 로그인하지 못했습니다.") };
      const user = data.session.user as AuthUser;
      const next = { access_token: data.session.access_token, refresh_token: data.session.refresh_token };
      // 처음 연결(같은 사용자 id가 정식 계정이 됨): 옮길 기록 없음
      if (prev && prev.user.id === user.id && !user.is_anonymous) return await syncDone();
      // 다른 계정: 확인 전에는 이 기기 계정을 바꾸지 않음
      const back = await restore(sb, prev);
      if (!back) {
        // 되돌리지 못하면 새 계정 세션을 이 기기에서 지움(확인 없이 그 계정에 올리지 않게)
        await timed(() => sb.auth.signOut({ scope: "local" })).catch(() => null);
        return { ok: false, reason: "로그인을 마치지 못했습니다. 기기 기록은 그대로 있습니다. 메일을 다시 받아 주세요." };
      }
      if (user.is_anonymous) return { ok: false, reason: "익명 계정에는 합치지 않았습니다. 이메일 계정으로 받은 링크를 열어 주세요." };
      if (!back.user.is_anonymous) return { ok: false, reason: SWITCH_BLOCKED };
      pendingLink = { next, uid: user.id, email: user.email ?? null, from: back.user.id };
      return { ok: "ask", email: pendingLink.email, count: await countToMerge(user.id) };
    } catch (e) {
      return { ok: false, reason: failReason(e, fail) };
    }
  }).catch((): FinishResult => ({ ok: false, reason: fail }));
}

// 확인 질문에 "합치기". 원래 계정이 그대로일 때만 adopt → 새 세션 → 동기화
// adopt 실패(받아 오기 · 익명 행 삭제)면 세션은 익명 그대로, 확인 대기 유지(다시 시도 가능). 기기 기록은 local로 남아 다음 동기화가 익명 계정에 다시 올림
export function confirmLink(): Promise<LinkDone | { ok: false; reason: string }> {
  const fail = "네트워크 문제로 기록을 합치지 못했습니다.";
  return cloudQueue(async (): Promise<LinkDone | { ok: false; reason: string }> => {
    try {
      const p = pendingLink;
      if (!p) return { ok: false, reason: "합칠 계정 정보가 없습니다. 메일을 다시 받아 주세요." };
      const sb = await client();
      if (!sb) return { ok: false, reason: "클라우드 설정이 없습니다." };
      const cur = await currentSession(sb);
      if (cur?.user.id !== p.from) {
        pendingLink = null;
        return { ok: false, reason: "그 사이 이 기기 계정이 바뀌어 합치지 않았습니다. 메일을 다시 받아 주세요." };
      }
      const stop = await adopt(sb, p.uid);
      if (stop) return { ok: false, reason: stop };
      pendingLink = null;
      const { error } = await timed(() => sb.auth.setSession(p.next));
      if (error) return { ok: false, reason: authReason(error, "로그인을 마치지 못했습니다. 기기 기록은 그대로 있습니다.") };
      return await syncDone();
    } catch (e) {
      return { ok: false, reason: failReason(e, fail) };
    }
  }).catch(() => ({ ok: false as const, reason: fail }));
}

// 확인 질문에 "취소". 받은 새 계정 토큰을 버림(이 기기 계정 · 기록 그대로)
export function cancelLink(): void {
  pendingLink = null;
}

// 연결 뒤 동기화 결과. 동기화 실패는 연결 성공 + 사유
async function syncDone(): Promise<LinkDone> {
  const sync = await syncOnce();
  return sync.ok ? { ok: true, merged: sync.pushed, pulled: sync.pulled, syncReason: null } : { ok: true, merged: 0, pulled: 0, syncReason: sync.reason };
}

// 교환 전 세션으로 되돌림(교환이 새 계정 세션을 저장했으므로). 세션이 없던 기기는 새 익명 세션(합칠 때 쓸 원래 계정)
// 되돌린 세션 또는 실패면 null
async function restore(sb: Cloud, prev: Sess | null): Promise<Sess | null> {
  const { data, error } = prev
    ? await timed(() => sb.auth.setSession({ access_token: prev.access_token, refresh_token: prev.refresh_token }))
    : await timed(() => sb.auth.signInAnonymously());
  return error || !data.session ? null : (data.session as Sess);
}

// target 계정에 올릴 이 기기 기록 수(이미 target 소유로 저장된 기록 제외)
async function countToMerge(target: string): Promise<number> {
  return (await readAll()).filter((r) => !(r.cloud === "saved" && r.owner === target)).length;
}

// 익명 계정 기록을 target 계정으로 옮길 준비(아직 익명 세션일 때, cloudQueue 안, 사용자 확인 뒤). 실패 사유 또는 null
// 같은 id 행은 계정 하나만 가질 수 있어(기본 키 = id, RLS = 본인 행) 익명 계정 행을 지워야 새 계정이 올릴 수 있음
// 순서: ① 익명 계정 행을 받아 기기에 병합(클라우드에만 있던 행도 기기로, tombstone id는 병합 안 함)
// ② target 소유로 저장된 기록을 뺀 전부 local(새 계정에 올릴 대상. 세션을 잃었던 기기의 saved 포함)
// ③ 받은 익명 계정 행 삭제(tombstone id 포함). tombstone은 남겨 새 계정 동기화가 그 계정 행도 지움
// 어느 단계든 실패하면 멈춤: 세션은 익명 그대로, local 기록은 다음 동기화가 익명 계정에 다시 올림(기기 기록 유지, R-04)
async function adopt(sb: Cloud, target: string): Promise<string | null> {
  const from = (await currentSession(sb))?.user.id;
  if (!from) return "이 기기 계정을 확인하지 못해 합치지 않았습니다.";
  const pulled = await pullAll(sb);
  if ("error" in pulled) return pulled.error;
  await mergeRemote(pulled.rows.map(fromRow), from, false);
  await write([STORE], (t) => {
    const s = t.objectStore(STORE);
    const all = s.getAll();
    all.onsuccess = () => {
      for (const r of all.result as SessionRecord[]) if (r.cloud !== "local" && r.owner !== target) s.put({ ...r, cloud: "local" });
    };
  });
  await afterWrite();
  const ids = pulled.rows.map((w) => w.id);
  for (let i = 0; i < ids.length; i += PUSH_BATCH) {
    const part = ids.slice(i, i + PUSH_BATCH);
    const { error } = await timed((signal) => sb.from("video_sessions").delete().in("id", part).abortSignal(signal));
    if (error) return cloudReason(error, "이 기기 클라우드 기록을 정리하지 못해 계정을 바꾸지 않았습니다.");
  }
  return null;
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
  ["device", (r) => r.device ?? null],
  ["plate_x", (r) => r.plateX ?? null],
  ["plate_z", (r) => r.plateZ ?? null],
  ["launch_angle_deg", (r) => r.launchAngleDeg ?? null],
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
  // 수식 주입 막기(OWASP CSV injection: =, +, -, @, 탭, CR로 시작하는 글자 앞에 ' 붙임)
  const safe = typeof v === "string" && /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  // 쉼표 · 따옴표 · 줄바꿈(LF, 단독 CR 포함)이 있으면 따옴표로 감쌈
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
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
