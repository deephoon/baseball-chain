// 내 기록 기반 약점·강점 지도와 투수 제구 지도
// 규칙 출처: pipeline/statcast/record.py estimate()·score(). 검증: pipeline/statcast/REPORT.md "2차: 기록 기반 약점 지도"
// - 칸 헛스윙률 = (헛스윙 + κ·m) / (스윙 + κ), m = 내 전체 헛스윙률(존 안 스윙만). 기록이 적은 칸은 내 평균 쪽으로 당겨짐
// - 약점: P(칸 헛스윙률 > m) ≥ 0.8, 강점: P(칸 헛스윙률 > m) ≤ 0.2 (사후 분포 Beta)
// - 모집단(남의 기록) 정보는 쓰지 않음. 그래서 "남보다 약하다"가 아니라 "내 기록에서 헛스윙이 많다/적다"만 말함
// Node 시험(scripts/weakness.test.ts)에서 바로 읽도록 실행 시점 import 없음

export const KAPPA = 20;
export const FLAG_P = 0.8;
// 표시 최소 스윙 수. 코스 50(약점 정밀도 82%, 강점 81%), 구종 100(약점 87%). 구종 강점도 보수적으로 100
export const MIN_SWINGS = { zone: 50, pitch: 100 } as const;
// 헛스윙 · 맞힌 스윙(스윙 − 헛스윙) 각각 최소 개수. 한쪽이 이보다 적으면 평균이 0·1 근처라 칸 차이를 말하지 않음
// 앱 정책(record.py 검증 범위 밖): 헛스윙 0개 · 전부인 경우만 막던 것을 5개 미만까지 넓힘
export const MIN_EACH = 5;

export const ZONE_KEYS = ["in-1", "in-2", "in-3", "in-4", "in-5", "in-6", "in-7", "in-8", "in-9"] as const;
export const PITCH_KEYS = ["fastball", "breaking", "offspeed"] as const;

export type MapDim = "zone" | "pitch";
export type SwingInput = { zone: string | null; pitchType: string | null; swingResult: string | null };

export type MapCell = {
  key: string;
  swings: number;
  whiffs: number;
  // 당겨진 헛스윙률과 내 평균과의 차이(0.05 = 5%p 높음)
  shrunk: number;
  rel: number;
  // P(칸 헛스윙률 > 내 평균)
  pAbove: number;
  flag: "weak" | "strong" | null;
};

export type WhiffMap = {
  dim: MapDim;
  swings: number;
  whiffs: number;
  mean: number | null;
  need: number;
  // 최소 스윙 수를 넘었고 헛스윙 · 맞힌 스윙이 각각 MIN_EACH개 이상이라 표시 가능한지
  ready: boolean;
  cells: MapCell[];
};

const SWING = new Set(["whiff", "foul", "in_play"]);

// ---------- 정규화 불완전 베타 함수 I_x(a, b) ----------
// Lanczos 근사 로그 감마(g = 7, 계수 9개)
const LANCZOS = [
  0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059,
  12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7,
];
export function lgamma(z: number): number {
  if (z < 0.5) return Math.log(Math.PI / Math.abs(Math.sin(Math.PI * z))) - lgamma(1 - z);
  const zz = z - 1;
  let x = LANCZOS[0];
  for (let i = 1; i < LANCZOS.length; i++) x += LANCZOS[i] / (zz + i);
  const t = zz + 7.5;
  return 0.5 * Math.log(2 * Math.PI) + (zz + 0.5) * Math.log(t) - t + Math.log(x);
}

// 연분수 전개(Lentz 방식). 수렴 기준 3e-14, 최대 300회
function betacf(a: number, b: number, x: number): number {
  const FPMIN = 1e-300;
  const qab = a + b, qap = a + 1, qam = a - 1;
  let c = 1;
  let d = 1 - (qab * x) / qap;
  if (Math.abs(d) < FPMIN) d = FPMIN;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= 300; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    h *= d * c;
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 3e-14) break;
  }
  return h;
}

export function ibeta(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const front = Math.exp(lgamma(a + b) - lgamma(a) - lgamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  // 수렴이 빠른 쪽으로 계산
  return x < (a + 1) / (a + b + 2) ? (front * betacf(a, b, x)) / a : 1 - (front * betacf(b, a, 1 - x)) / b;
}

// ---------- 약점·강점 지도 ----------

// 칸별 (스윙, 헛스윙) 수로 계산. record.py estimate()와 같은 식
export function estimateCells(keys: readonly string[], n: number[], w: number[], dim: MapDim): WhiffMap {
  const N = n.reduce((s, v) => s + v, 0);
  const W = w.reduce((s, v) => s + v, 0);
  const need = MIN_SWINGS[dim];
  const mean = N > 0 ? W / N : null;
  // 헛스윙이나 맞힌 스윙이 MIN_EACH개 미만이면 칸 사이 차이를 말할 수 없음
  const ready = N >= need && W >= MIN_EACH && N - W >= MIN_EACH;
  const m = mean ?? 0;
  const prior = Math.min(0.99, Math.max(0.01, m));
  const cells = keys.map((key, i) => {
    const a = w[i] + KAPPA * prior;
    const b = n[i] - w[i] + KAPPA * (1 - prior);
    const shrunk = a / (n[i] + KAPPA);
    const pAbove = mean === null ? 0.5 : 1 - ibeta(m, a, b);
    const flag = !ready ? null : pAbove >= FLAG_P ? "weak" : pAbove <= 1 - FLAG_P ? "strong" : null;
    return { key, swings: n[i], whiffs: w[i], shrunk, rel: shrunk - m, pAbove, flag } satisfies MapCell;
  });
  return { dim, swings: N, whiffs: W, mean, need, ready, cells };
}

// 기록 목록 → 지도. 존 안 스윙만(볼 존 밖·지켜본 공 제외). 구종 지도는 구종을 적은 스윙만
export function whiffMap(rows: SwingInput[], dim: MapDim): WhiffMap {
  const keys: readonly string[] = dim === "zone" ? ZONE_KEYS : PITCH_KEYS;
  const idx = new Map(keys.map((k, i) => [k, i]));
  const n = keys.map(() => 0);
  const w = keys.map(() => 0);
  for (const r of rows) {
    if (!r.swingResult || !SWING.has(r.swingResult)) continue;
    if (!r.zone || !r.zone.startsWith("in-")) continue;
    const i = idx.get(dim === "zone" ? r.zone : (r.pitchType ?? ""));
    if (i === undefined) continue;
    n[i] += 1;
    if (r.swingResult === "whiff") w[i] += 1;
  }
  return estimateCells(keys, n, w, dim);
}

// 지도가 닫혀 있을 때 진행 막대 값(0 ≤ now ≤ max)
// 스윙 수 미달: 존 안 스윙 / 문턱. 스윙 수는 넘었는데 헛스윙 · 맞힌 스윙이 MIN_EACH개 미만(tooFew): 모자란 쪽 개수 / MIN_EACH
export function progressOf(map: WhiffMap): { now: number; max: number; tooFew: boolean } {
  const contacts = map.swings - map.whiffs;
  const tooFew = map.swings >= map.need && (map.whiffs < MIN_EACH || contacts < MIN_EACH);
  if (tooFew) return { now: Math.min(map.whiffs, contacts, MIN_EACH), max: MIN_EACH, tooFew };
  return { now: Math.min(map.swings, map.need), max: map.need, tooFew };
}

// ---------- 투수 제구 지도 ----------
// 노린 칸과 실제 칸의 거리(칸 단위, 대각선 1칸 = √2). 존 밖은 거리 대신 따로 셈

export type CommandCell = { key: string; pitches: number; hits: number; outs: number; meanMiss: number | null };

function rc(z: string): [number, number] | null {
  const k = Number(z.slice(3));
  return z.startsWith("in-") && k >= 1 && k <= 9 ? [Math.floor((k - 1) / 3), (k - 1) % 3] : null;
}

export function commandMap(rows: { intendedZone: string | null; zone: string | null }[]): CommandCell[] {
  return ZONE_KEYS.map((key) => {
    const mine = rows.filter((r) => r.intendedZone === key && r.zone);
    const t = rc(key)!;
    let hits = 0, outs = 0, dist = 0, inside = 0;
    for (const r of mine) {
      const a = rc(r.zone!);
      if (!a) {
        outs += 1;
        continue;
      }
      if (r.zone === key) hits += 1;
      dist += Math.hypot(a[0] - t[0], a[1] - t[1]);
      inside += 1;
    }
    return { key, pitches: mine.length, hits, outs, meanMiss: inside ? dist / inside : null };
  });
}
