// OBP 측정 기록 데이터 계층(순수 함수). 서버 · 브라우저 · 시험 공용
// - 원천: public/data/chain-ref.json(투구 411 · 타격 677, lib/chain.ts 계산값) + bat-ref.json(타격 배트 지표)
// - 속도는 km/h 하나로 들고 표시할 때만 단위를 바꿈(lib/units.ts)
// - 이 파일은 JSON을 직접 읽지 않음. 서버는 lib/obp-data.ts, 브라우저는 fetch 결과를 넘김(번들에 JSON이 실리지 않게 함)

import { quantile, type RefRow } from "./chain";
import { LEVEL_LABELS } from "./levels";
import { mphToKmh, speedIn, unitLabel, type SpeedUnit } from "./units";

export type Mode = "pitch" | "swing";

export type BatRow = {
  id: string;
  level: string | null;
  hand: "L" | "R" | null;
  batSensorKmh: number | null; // Blast 센서(실측)
  batContactKmh: number | null; // 마커 기반(계산)
  attackDeg: number | null; // 계산
  exitKmh: number | null; // 타구 속도(실측)
};

export type ChainRefFile = { built: string; pitch: RefRow[]; swing: RefRow[] };
export type BatRefFile = { built: string; swing: BatRow[] };

export type ObpRow = {
  id: string; // "pitch-1031_2"
  mode: Mode;
  level: string | null; // high_school | college | independent | milb
  hand: "L" | "R" | null;
  kmh: number | null; // 투구 구속 · 타격 타구 속도
  pelvis: number;
  torso: number;
  arm: number; // 손 최고 속도 시각 = 0 ms 기준
  tp: number; // 골반 → 몸통 간격
  at: number; // 몸통 → 팔 간격
  ha: number; // 팔 → 손 간격
  inOrder: boolean;
  sepMax: number;
  sepFoot: number | null;
  kneeFoot: number | null;
  footMs: number | null; // 검출기 계산값(근거: 계산)
  batSpeedKmh: number | null; // 타격만. Blast 센서(실측)
  attackDeg: number | null; // 타격만. 계산
};

export type ObpData = { built: string; pitch: ObpRow[]; swing: ObpRow[] };

// chain-ref + bat-ref를 id로 결합. 기준일은 두 파일 중 늦은 날짜
export function joinObp(chain: ChainRefFile, bat?: BatRefFile | null): ObpData {
  const batById = new Map((bat?.swing ?? []).map((b) => [b.id, b]));
  const conv = (mode: Mode) =>
    chain[mode].map((r): ObpRow => {
      const b = mode === "swing" ? batById.get(r.id) : undefined;
      return {
        id: r.id,
        mode,
        level: r.level,
        hand: r.hand,
        kmh: r.mph != null ? mphToKmh(r.mph) : (b?.exitKmh ?? null),
        pelvis: r.pelvis,
        torso: r.torso,
        arm: r.arm,
        tp: r.tp,
        at: r.at,
        ha: r.ha,
        inOrder: r.inOrder,
        sepMax: r.sepMax,
        sepFoot: r.sepFoot,
        kneeFoot: r.kneeFoot,
        footMs: r.footMs,
        batSpeedKmh: b?.batSensorKmh ?? null,
        attackDeg: b?.attackDeg ?? null,
      };
    });
  const built = bat?.built && bat.built > chain.built ? bat.built : chain.built;
  return { built, pitch: conv("pitch"), swing: conv("swing") };
}

// ---------- 이름 · 표기 ----------

export const shortId = (id: string) => id.replace(/^(pitch|swing)-/, "");

// 우투/좌투 · 우타/좌타(현장 어휘)
export function handLabel(hand: "L" | "R" | null, mode: Mode): string {
  if (!hand) return "—";
  return mode === "pitch" ? (hand === "R" ? "우투" : "좌투") : hand === "R" ? "우타" : "좌타";
}

// 수준 이름. 시안 표기 "마이너"(levels.ts는 "마이너리그")
export function levelLabel(level: string | null, short = false): string {
  if (!level) return "—";
  if (short && level === "milb") return "마이너";
  return LEVEL_LABELS[level] ?? level;
}

// 양수에 + 부호. 정수
export const signedInt = (v: number) => `${v > 0 ? "+" : ""}${Math.round(v)}`;

// ---------- 속도 구간(경계 km/h 고정, 라벨만 단위 전환) ----------

export type SpeedBucket = { id: string; min: number; max: number };

export const SPEED_BUCKETS: Record<Mode, SpeedBucket[]> = {
  pitch: [
    { id: "0", min: 0, max: 130 },
    { id: "1", min: 130, max: 135 },
    { id: "2", min: 135, max: 140 },
    { id: "3", min: 140, max: 145 },
    { id: "4", min: 145, max: Infinity },
  ],
  swing: [
    { id: "0", min: 0, max: 135 },
    { id: "1", min: 135, max: 145 },
    { id: "2", min: 145, max: 152 },
    { id: "3", min: 152, max: 160 },
    { id: "4", min: 160, max: Infinity },
  ],
};

// 구간 라벨: "130 미만" · "130~135" · "145+". mph는 경계를 환산 후 반올림(81 미만 · 81~84 · 90+)
export function bucketLabel(b: SpeedBucket, unit: SpeedUnit): string {
  const r = (kmh: number) => Math.round(speedIn(kmh, unit));
  if (b.min <= 0) return `${r(b.max)} 미만`;
  if (!Number.isFinite(b.max)) return `${r(b.min)}+`;
  return `${r(b.min)}~${r(b.max)}`;
}

export function bucketOf(kmh: number | null, mode: Mode): SpeedBucket | null {
  if (kmh == null || !Number.isFinite(kmh)) return null;
  return SPEED_BUCKETS[mode].find((b) => kmh >= b.min && kmh < b.max) ?? null;
}

// ---------- 통계 · 판정 ----------

export type Stats = { n: number; min: number; p10: number; p25: number; med: number; p75: number; p90: number; max: number };

// 백분위는 lib/chain.ts quantile(정렬 배열 선형 보간, 시안 percentile과 같은 방식)
export function calcStats(values: readonly (number | null | undefined)[]): Stats | null {
  const xs = values.filter((v): v is number => v != null && Number.isFinite(v));
  if (!xs.length) return null;
  return {
    n: xs.length,
    min: Math.min(...xs),
    p10: quantile(xs, 0.1),
    p25: quantile(xs, 0.25),
    med: quantile(xs, 0.5),
    p75: quantile(xs, 0.75),
    p90: quantile(xs, 0.9),
    max: Math.max(...xs),
  };
}

export type RangeStatus = "in" | "edge" | "out";

// 비교군 분포 안 위치 판정. p10/p90 밖 = 범위 이탈, p25/p75 밖 = 경계 구간, 나머지 기준 범위(경계값은 안쪽)
// 값이나 통계가 없으면 null(시안은 "in"으로 두지만, 없는 값을 기준 범위로 보이지 않게 함)
export function judgeRange(v: number | null | undefined, st: Stats | null): RangeStatus | null {
  if (v == null || !Number.isFinite(v) || !st) return null;
  if (v < st.p10 || v > st.p90) return "out";
  if (v < st.p25 || v > st.p75) return "edge";
  return "in";
}

// ---------- 비교군 ----------

export const MIN_PEERS = 15;

export type PeerCohort = {
  peers: ObpRow[];
  scope: "band" | "level"; // band = 같은 리그 + 같은 10 km/h 구간, level = 같은 리그 전체(구간 기록이 15건 미만일 때)
  level: string | null;
  bandLo: number | null; // km/h
  bandHi: number | null;
  athletes: number | null; // 선수 수. athleteOf를 넘겼을 때만(선수 묶음은 TrialRow.athlete 기준)
};

// 세션 번호(id의 "_" 앞). "pitch-1808_1" → "1808"
export const sessionOf = (id: string) => shortId(id).split("_")[0];

// 이 기록과 같은 선수의 기록인지 판별 함수. 선수를 둘 다 알면 선수로, 모르면 같은 세션 번호로 판단
// 비교 분포에서 본인 시행을 빼기 위함(REVIEW R-11)
export function sameAthlete(id: string, athleteOf?: (id: string) => string | null | undefined): (other: string) => boolean {
  const me = athleteOf?.(id) ?? null;
  const session = sessionOf(id);
  return (other) => {
    if (other === id) return true;
    const who = athleteOf?.(other) ?? null;
    return me != null && who != null ? who === me : sessionOf(other) === session;
  };
}

// 비교군 규칙(사양서 4.3): 같은 리그 + 같은 10 km/h 구간. 15건 미만이면 같은 리그 전체로 넓힘
// 속도가 없는 기록은 같은 리그 전체. 같은 선수 시행은 뺀 뒤 건수 · 선수 수를 셈
export function getPeerCohort(
  row: ObpRow,
  pool: readonly ObpRow[],
  athleteOf?: (id: string) => string | null | undefined,
): PeerCohort {
  const mine = sameAthlete(row.id, athleteOf);
  const sameLevel = pool.filter((r) => r.mode === row.mode && r.level === row.level && !mine(r.id));
  const countAthletes = (rows: ObpRow[]) => {
    if (!athleteOf) return null;
    const ids = new Set<string>();
    for (const r of rows) {
      const a = athleteOf(r.id);
      if (a == null) return null;
      ids.add(a);
    }
    return ids.size;
  };
  if (row.kmh != null && Number.isFinite(row.kmh)) {
    const lo = Math.floor(row.kmh / 10) * 10;
    const hi = lo + 10;
    const peers = sameLevel.filter((r) => r.kmh != null && r.kmh >= lo && r.kmh < hi);
    if (peers.length >= MIN_PEERS) {
      return { peers, scope: "band", level: row.level, bandLo: lo, bandHi: hi, athletes: countAthletes(peers) };
    }
  }
  return { peers: sameLevel, scope: "level", level: row.level, bandLo: null, bandHi: null, athletes: countAthletes(sameLevel) };
}

// 비교군 설명. 선수 수를 알면 "{n}명", 모르면 기록 수 "{n}건"
// 예: "대학 140~150 km/h 투수 95명" · "마이너 전체 타자 기록 47건"
export function cohortLabel(c: PeerCohort, mode: Mode, unit: SpeedUnit): string {
  const who = mode === "pitch" ? "투수" : "타자";
  const count = c.athletes != null ? `${who} ${c.athletes}명` : `${who} 기록 ${c.peers.length}건`;
  const lv = levelLabel(c.level, true);
  if (c.scope === "band" && c.bandLo != null && c.bandHi != null) {
    const r = (kmh: number) => Math.round(speedIn(kmh, unit));
    return `${lv} ${r(c.bandLo)}~${r(c.bandHi)} ${unitLabel(unit)} ${count}`;
  }
  return `${lv} 전체 ${count}`;
}

// ---------- 연쇄 단계 집계(퍼널) ----------

// 1단계 전체 → 2단계 골반이 몸통보다 먼저(tp ≥ 0) → 3단계 그중 몸통이 팔보다 먼저(at ≥ 0)
// 같은 프레임(0 ms 차)은 동시 통과로 셈
export function chainFunnel(rows: readonly ObpRow[]) {
  const total = rows.length;
  const s2 = rows.filter((r) => r.tp >= 0);
  const s3 = s2.filter((r) => r.at >= 0);
  return {
    total,
    stage2: s2.length,
    stage3: s3.length,
    drop2: total - s2.length,
    drop3: s2.length - s3.length,
    rate: total ? s3.length / total : 0,
  };
}
