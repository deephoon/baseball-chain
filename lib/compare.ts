// 동작 비교 화면 계산(순수 함수). 근거: docs/DESIGN_V3_SPEC.md 4.3 · 5.3
// - 서버(app/trial/[id]/page.tsx): 비교군 요약 · 지표 통계 · 1:1 후보(buildCompare, quickPicks)
// - 브라우저: 국면 이름 · 최고 활성 부위 · 회전 속도 그래프 범위 · 지면 반력
// 시각 기준 두 가지: chain-ref 값(pelvis · footMs 등)은 손 최고 속도 = 0 ms,
// 기록 파일 시각(t_ms · events_ms)은 릴리스 · 임팩트 = 0 ms. 둘 사이 차이 = 기록의 손 최고 속도 시각

import { quantile, type ChainResult } from "./chain";
import { nearestIndex } from "./clock";
import type { Evidence, TermKey } from "./glossary";
import { calcStats, cohortLabel, getPeerCohort, sameAthlete, sessionOf, signedInt, type BatRow, type Mode, type ObpData, type ObpRow, type RangeStatus, type Stats } from "./obp";
import { series, type MotionType, type Trial } from "./trial";
import { fixedNum, speedIn, unitLabel, type SpeedUnit } from "./units";

// ---------- 핵심 지표 7개 ----------

export type MetricKey = "footMs" | "kneeFoot" | "sepFoot" | "sepMax" | "tp" | "at" | "ha" | "batSpeedKmh" | "attackDeg";

// unit: ms = 정수, deg = 소수 1 + °, speed = 속도 단위(km/h · mph, 소수 1)
export type MetricDef = { key: MetricKey; label: string; unit: "ms" | "deg" | "speed"; evidence: Evidence; term?: TermKey; desc: string };

// 앞발 착지 시점은 chain-ref 검출기 값이라 계산(사양서 4.3 ⚠). 배트 속도만 센서 실측
export const METRICS: Record<Mode, MetricDef[]> = {
  pitch: [
    { key: "footMs", label: "앞발 착지 시점", unit: "ms", evidence: "계산", term: "foot", desc: "손이 가장 빠른 순간(0 ms)보다 앞발이 얼마나 먼저 땅에 닿았는지 보여 줘요. 앱이 계산한 착지 시각이라 위 장면 칩의 앞발 착지와 다를 수 있어요." },
    { key: "kneeFoot", label: "착지 때 앞무릎 각도", unit: "deg", evidence: "계산", term: "knee", desc: "180°에 가까울수록 앞다리가 단단히 버텨요(블로킹)." },
    { key: "sepFoot", label: "착지 때 상·하체 분리각", unit: "deg", evidence: "계산", term: "sep", desc: "앞발 착지 순간 골반과 어깨의 회전 각도 차이예요." },
    { key: "sepMax", label: "최대 상·하체 분리각 (앱 계산)", unit: "deg", evidence: "계산", term: "sep", desc: "앞발 착지 150 ms 전부터 손 최고 속도 사이에서 고관절선과 어깨선의 수평 각도 차가 가장 컸을 때의 값이에요. 코칭의 '골반-어깨 분리(POI)'와 정의가 달라요." },
    { key: "tp", label: "골반 → 몸통 간격", unit: "ms", evidence: "계산", term: "tp", desc: "골반이 최고 속도에 닿은 뒤 몸통이 최고 속도에 닿기까지 걸린 시간이에요." },
    { key: "at", label: "몸통 → 팔 간격", unit: "ms", evidence: "계산", term: "chain", desc: "몸통이 최고 속도에 닿은 뒤 팔이 최고 속도에 닿기까지 걸린 시간이에요." },
    { key: "ha", label: "팔 → 손 간격", unit: "ms", evidence: "계산", term: "chain", desc: "0 ms에 가까울수록 팔과 손이 거의 동시에 최고 속도에 닿아요." },
  ],
  swing: [
    { key: "batSpeedKmh", label: "배트 속도 (Blast 센서)", unit: "speed", evidence: "실측", desc: "센서로 직접 잰 스위트 스폿 속도예요." },
    { key: "attackDeg", label: "어택 앵글 (배트 진입각)", unit: "deg", evidence: "계산", term: "attack", desc: "임팩트 직전 배트가 공으로 들어가는 수직 각도예요." },
    { key: "kneeFoot", label: "착지 때 앞무릎 각도", unit: "deg", evidence: "계산", term: "knee", desc: "임팩트 전 앞다리가 체중을 버티는 각도예요." },
    { key: "sepMax", label: "최대 상·하체 분리각 (앱 계산)", unit: "deg", evidence: "계산", term: "sep", desc: "앞발 착지 150 ms 전부터 손 최고 속도 사이에서 고관절선과 어깨선의 수평 각도 차가 가장 컸을 때의 값이에요. 코칭 지표와 정의가 달라요." },
    { key: "footMs", label: "앞발 착지 시점", unit: "ms", evidence: "계산", term: "foot", desc: "손이 가장 빠른 순간(0 ms)을 기준으로 한 앞발 착지 시각이에요. 앱이 계산한 값이라 위 장면 칩의 앞발 착지와 다를 수 있어요." },
    { key: "tp", label: "골반 → 몸통 간격", unit: "ms", evidence: "계산", term: "tp", desc: "골반이 최고 속도에 닿은 뒤 몸통이 최고 속도에 닿기까지 걸린 시간이에요." },
    { key: "at", label: "몸통 → 팔 간격", unit: "ms", evidence: "계산", term: "chain", desc: "몸통이 최고 속도에 닿은 뒤 팔이 최고 속도에 닿기까지 걸린 시간이에요." },
  ],
};

export const metricValue = (r: ObpRow, k: MetricKey): number | null => {
  const v = r[k];
  return v != null && Number.isFinite(v) ? v : null;
};

// ---------- 서버: 비교군 요약 ----------

export type CompareData = {
  row: ObpRow | null;
  // 비교군 설명(단위별). 예 "대학 140~150 km/h 투수 95명"
  cohortLabel: Record<SpeedUnit, string> | null;
  cohortScope: "band" | "level" | null;
  // 세그먼트 라벨 숫자. 선수 수를 알면 "95명", 모르면 "기록 95건"
  cohortCount: string | null;
  stats: Partial<Record<MetricKey, Stats>>;
  // 비교군 부위별 최고 속도 시각 중앙값(손 = 0 ms, 정수)
  peerMedian: { pelvis: number; torso: number; arm: number } | null;
  peerInOrderPct: number | null;
  // 1:1 비교 후보(같은 동작 · 같은 투타, 속도가 가까운 순, 최대 40건)와 기본 B
  candidates: ObpRow[];
  defaultB: string | null;
};

// 주소의 기록 번호. 앞머리(pitch- · swing-)가 없으면 이 동작 종류로 채움("2935_2" → "pitch-2935_2")
export function normalizeTrialId(v: string | null | undefined, mode: Mode): string | null {
  if (!v) return null;
  return /^(pitch|swing)-/.test(v) ? v : `${mode}-${v}`;
}

const MAX_CANDIDATES = 40;

// vs: 주소로 받은 1:1 비교 대상(기록 찾기 비교 도크). 같은 동작 기준표에 있으면 후보 맨 앞에 넣음(투타 · 속도 조건과 무관)
export function buildCompare(
  id: string,
  pool: readonly ObpRow[],
  athleteOf?: (id: string) => string | null | undefined,
  vs?: string | null,
): CompareData {
  const row = pool.find((r) => r.id === id) ?? null;
  if (!row) {
    return { row: null, cohortLabel: null, cohortScope: null, cohortCount: null, stats: {}, peerMedian: null, peerInOrderPct: null, candidates: [], defaultB: null };
  }
  const cohort = getPeerCohort(row, pool, athleteOf);
  const peers = cohort.peers;
  const stats: CompareData["stats"] = {};
  for (const m of METRICS[row.mode]) {
    const st = calcStats(peers.map((p) => metricValue(p, m.key)));
    if (st) stats[m.key] = st;
  }
  const med = (vals: number[]) => Math.round(quantile(vals, 0.5));
  const n = peers.length;
  const picked = pickCandidates(row, pool, athleteOf);
  const asked = vs && vs !== id ? pool.find((r) => r.id === vs && r.mode === row.mode) : undefined;
  const candidates = asked && !picked.some((r) => r.id === asked.id) ? [asked, ...picked] : picked;
  return {
    row,
    cohortLabel: { kmh: cohortLabel(cohort, row.mode, "kmh"), mph: cohortLabel(cohort, row.mode, "mph") },
    cohortScope: cohort.scope,
    cohortCount: cohort.athletes != null ? `${cohort.athletes}명` : `기록 ${n}건`,
    stats,
    peerMedian: n ? { pelvis: med(peers.map((p) => p.pelvis)), torso: med(peers.map((p) => p.torso)), arm: med(peers.map((p) => p.arm)) } : null,
    peerInOrderPct: n ? Math.round((peers.filter((p) => p.inOrder).length / n) * 100) : null,
    candidates,
    defaultB: (candidates.find((c) => c.inOrder !== row.inOrder) ?? candidates[0])?.id ?? null,
  };
}

// 같은 투타(자세 겹쳐 보기는 방향이 같아야 맞출 수 있음), 속도가 가까운 순
// 같은 선수 기록은 빼고 선수당 1건. 선수 판별은 비교군과 같은 sameAthlete(선수를 모르면 같은 세션 번호)
export function pickCandidates(row: ObpRow, pool: readonly ObpRow[], athleteOf?: (id: string) => string | null | undefined): ObpRow[] {
  const mine = sameAthlete(row.id, athleteOf);
  const speed = row.kmh ?? 0;
  const dist = (r: ObpRow) => (r.kmh == null ? Infinity : Math.abs(r.kmh - speed));
  const sorted = pool
    .filter((r) => r.mode === row.mode && !mine(r.id) && (!row.hand || r.hand === row.hand))
    .sort((a, b) => dist(a) - dist(b) || a.id.localeCompare(b.id));
  const seen = new Set<string>();
  const out: ObpRow[] = [];
  for (const r of sorted) {
    // 선수 묶음 열쇠: 선수 번호, 모르면 세션 번호
    const who = athleteOf?.(r.id) ?? `session:${sessionOf(r.id)}`;
    if (seen.has(who)) continue;
    seen.add(who);
    out.push(r);
    if (out.length === MAX_CANDIDATES) break;
  }
  return out;
}

// 샘플 바로 바꾸기 목록: 시안 대표 기록 중 열 수 있는 것 + 현재 기록(목록에 없으면 맨 앞)
export const PRESET_IDS = ["pitch-1031_2", "pitch-2935_2", "pitch-3132_1", "pitch-1688_1", "swing-125_4", "swing-103_1"];

export function quickPicks(data: ObpData, currentId: string, canOpen: (id: string) => boolean): ObpRow[] {
  const all = [...data.pitch, ...data.swing];
  const byId = new Map(all.map((r) => [r.id, r]));
  const out = PRESET_IDS.filter((id) => canOpen(id)).flatMap((id) => byId.get(id) ?? []);
  const cur = byId.get(currentId);
  if (cur && !out.some((r) => r.id === currentId)) out.unshift(cur);
  return out;
}

// ---------- 지표 판정 ----------

export type MetricRow = { def: MetricDef; val: number | null; valB: number | null; st: Stats | null; status: RangeStatus | null };

// ---------- 0 ms 기준 안내 ----------

// 아래 비교 구역(chain-ref, 손 최고 속도 = 0 ms)과 위 회전 속도 그래프 · 장면 칩(기록 시각, 릴리스 · 임팩트 = 0 ms)의 차이 안내
// offset = 이 기록에서 손 최고 속도의 기록 시각(ms). 같은 순간의 chain-ref 값 = 기록 시각 − offset
export function zeroShiftNote(offset: number, zero: "릴리스" | "임팩트"): string {
  const head = `위 그래프 · 장면 칩은 ${zero} = 0 ms 기준이에요.`;
  // 크기를 반올림(−19.5 → 20)
  const n = Math.round(Math.abs(offset));
  if (n === 0) return `${head} 이 기록은 손 최고 속도와 ${zero}가 거의 같은 순간이라 두 기준이 같아요.`;
  return offset < 0
    ? `${head} 이 기록은 손 최고 속도가 ${zero}보다 ${n} ms 먼저라서, 같은 순간이 여기서는 ${n} ms 크게 보여요.`
    : `${head} 이 기록은 손 최고 속도가 ${zero}보다 ${n} ms 늦어서, 같은 순간이 여기서는 ${n} ms 작게 보여요.`;
}

// ---------- 브라우저: 재생 화면 ----------

export type ChainKey4 = "pelvis" | "torso" | "arm" | "hand";
export const KEYS4: ChainKey4[] = ["pelvis", "torso", "arm", "hand"];

// 현재 국면 이름(사양서 4.3 구간 규칙, 시각은 기록 시각 = 릴리스 · 임팩트 0 ms)
// foot = 실측 앞발 착지 이벤트, pelvis · torso = 회전 속도 피크 시각
export function phaseName(t: number, p: { motion: MotionType; foot: number | null; pelvis: number; torso: number }): string {
  if (Math.abs(t) <= 8) return p.motion === "pitch" ? "릴리스 (0 ms)" : "임팩트 (0 ms)";
  if (t > 8) return "팔로스루 · 감속";
  if (p.foot != null && Math.abs(t - p.foot) <= 14) return "앞발 착지 · 지지 시작";
  if (p.foot != null && t > p.foot && t <= p.pelvis + 10) {
    // 몸통이 골반보다 먼저 정점에 닿은 기록은 "하체 리드"라고 하지 않음
    return p.torso >= p.pelvis ? "상·하체 분리 · 골반이 먼저" : "상·하체 분리";
  }
  if (t > p.pelvis + 10) return "몸통 → 팔 가속 전달";
  return "준비 · 스트라이드";
}

// 현재 시각(손 최고 속도 기준 ms)에서 정규화 곡선 값이 가장 큰 부위. 곡선 범위 밖이면 null
export function activeSegment(curve: ChainResult["curve"], chainMs: number): { key: ChainKey4; value: number } | null {
  const ms = curve.ms;
  if (!ms.length || chainMs < ms[0] || chainMs > ms[ms.length - 1]) return null;
  const i = nearestIndex(ms, chainMs);
  let best: { key: ChainKey4; value: number } | null = null;
  for (const k of KEYS4) {
    const v = curve.values[k][i];
    if (Number.isFinite(v) && (!best || v > best.value)) best = { key: k, value: v };
  }
  return best;
}

// 회전 속도 그래프 시간 범위(기록 시각). 앞발 착지 · 골반 피크 50 ms 전(10 ms 단위 내림) ~ +30 ms, 곡선 범위 안으로 자름
export function waveWindow(curveLo: number, curveHi: number, foot: number | null, pelvis: number): [number, number] {
  const first = Math.min(foot ?? pelvis, pelvis);
  const lo = Math.max(curveLo, Math.floor((first - 50) / 10) * 10);
  const hi = Math.min(curveHi, 30);
  return hi > lo ? [lo, hi] : [curveLo, curveHi];
}

// 앞발 착지 이벤트(실측). 투구 foot_contact, 타격 front_foot_contact
export function footEvent(events: Record<string, number>): number | null {
  const v = events.foot_contact ?? events.front_foot_contact;
  return Number.isFinite(v) ? v : null;
}

// 힘판 값이 있는 기록인지. 열이 있어도 전부 비어 있으면 없음으로 봄
export function hasForceData(trial: Trial): boolean {
  const z = series(trial, "lead_force_z_bw");
  if (!z) return false;
  for (const v of z) if (Number.isFinite(v) && v !== 0) return true;
  return false;
}

// 그 프레임의 지면 반력 크기(체중 배수). 앞발 · 뒷발, 값 없으면 null
export function grfAt(trial: Trial, frame: number): { lead: number | null; rear: number | null } {
  const w = trial.header.columns.length;
  const mag = (side: "lead" | "rear") => {
    const c = trial.col(`${side}_force_x_bw`);
    if (c < 0) return null;
    const o = frame * w + c;
    const m = Math.hypot(trial.data[o], trial.data[o + 1], trial.data[o + 2]);
    return Number.isFinite(m) ? m : null;
  };
  return { lead: mag("lead"), rear: mag("rear") };
}

// ---------- 표시 ----------

// 속도 통계(km/h)를 표시 단위로. 단위 변환은 비례라 백분위도 그대로 옮겨짐
export function statsIn(st: Stats, unit: SpeedUnit): Stats {
  if (unit === "kmh") return st;
  const f = (v: number) => speedIn(v, unit);
  return { n: st.n, min: f(st.min), p10: f(st.p10), p25: f(st.p25), med: f(st.med), p75: f(st.p75), p90: f(st.p90), max: f(st.max) };
}

// 지표 값 → 숫자 글자 + 단위. ms는 정수(양수 +), 각도 · 속도는 소수 1
export function metricParts(unit: MetricDef["unit"], v: number, speedUnit: SpeedUnit): { num: string; unit: string } {
  if (unit === "ms") return { num: signedInt(v), unit: " ms" };
  if (unit === "deg") return { num: fixedNum(v, 1), unit: "°" };
  return { num: fixedNum(v, 1), unit: ` ${unitLabel(speedUnit)}` };
}

// ---------- 배트 지표 ----------

export type BatKey = "batSensorKmh" | "batContactKmh" | "attackDeg" | "exitKmh";
export type BatSummary = { row: BatRow; level: string | null; peers: number; stats: Partial<Record<BatKey, Stats>> };

// 같은 리그 스윙과 비교(리그 정보가 없으면 전체). 같은 선수 스윙은 뺌(선수를 모르면 같은 세션 번호)
export function batSummary(rows: readonly BatRow[], id: string, athleteOf?: (id: string) => string | null | undefined): BatSummary | null {
  const row = rows.find((r) => r.id === id);
  if (!row) return null;
  const mine = sameAthlete(id, athleteOf);
  const peers = rows.filter((r) => (!row.level || r.level === row.level) && !mine(r.id));
  const stats: BatSummary["stats"] = {};
  for (const k of ["batSensorKmh", "batContactKmh", "attackDeg", "exitKmh"] as const) {
    const st = calcStats(peers.map((p) => p[k]));
    if (st) stats[k] = st;
  }
  return { row, level: row.level, peers: peers.length, stats };
}
