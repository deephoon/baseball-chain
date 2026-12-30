// 내 기록 추세 · 변화 판정(순수 함수). components/MyTrends.tsx가 씀, scripts/trend.test.ts가 시험
// 세션 = 같은 날짜 · 같은 조건 기록 묶음. 조건 = 출처(장비 기록은 장비 이름까지) · 계산 버전(algoVersion) · 자세 모델(poseModel) · 선수(label) · 스윙 종류(swingKind)
// 비교 = 가장 최근 세션 vs 같은 조건의 바로 앞 세션(또는 같은 조건의 첫 세션). 조건이 다른 세션끼리는 비교하지 않음(보류 문구에 다른 조건 이름)
// 장비 이름을 모르는 장비 기록(device 없음. 클라우드에 칸이 없어 다른 기기에서 받아 온 기록)은 비교하지 않음
// 입력 값은 모두 Number.isFinite로 거름. null · NaN은 결측(클라우드 JSON 왕복에서 NaN이 null로 바뀌어도 같은 판정)
// 연속 지표(ms · ° · km/h): 반복 오차(SEM)를 내 기록의 세션 안 반복 흩어짐으로 추정(세션 평균을 뺀 편차를 모아 계산한 표준편차)
//   MDC95 = 1.96 × √2 × SEM. 두 세션 평균 차이가 MDC95보다 클 때만 변화
//   세션 평균 비교에도 한 번 잰 값 기준 MDC를 그대로 씀(평균의 오차는 이보다 작음 → 변화라고 말하는 쪽으로 덜 기움)
// 비율 지표(헛스윙률 · 노린 칸 적중률): 두 세션 비율 차이의 95% 범위(Newcombe, Wilson 점수 구간)가 0을 포함하지 않을 때만 변화
// 반복이 모자라면(세션당 MIN_REPS회 · 비율은 MIN_TRIALS개 미만) 판정하지 않음
// 문구는 사실(차이 · 기준)만. 인과 · 처방 낱말 금지(lib/coach.ts BANNED_WORDS, scripts/trend.test.ts가 모든 분기 검사)

import type { RecordSource, SessionRecord } from "./session";

// 판정에 필요한 세션당 최소 반복 수(연속 지표)
export const MIN_REPS = 3;
// 비율 판정에 필요한 세션당 최소 시도 수(스윙 · 투구)
export const MIN_TRIALS = 20;
const Z = 1.96;

export type TrendMotion = "swing" | "pitch";
export type Evidence = "추정" | "실측" | "계산";
export type TrendMetricKey = "footToHand" | "footToPelvis" | "exitVelo" | "batSpeed" | "launchAngle" | "pitchSpeed" | "whiffRate" | "commandRate";

type Base = { key: TrendMetricKey; label: string; motion: TrendMotion; evidence: Evidence };
// value = 한 번에 값 하나. more · less = 차이 방향 낱말(평균이 클 때 · 작을 때)
export type ValueMetric = Base & { kind: "value"; unit: string; digits: number; more: string; less: string; get: (r: SessionRecord) => number | null };
// rate = 한 번에 성공 · 실패 하나(대상 아니면 null)
export type RateMetric = Base & { kind: "rate"; what: string; hit: (r: SessionRecord) => boolean | null };
export type TrendMetric = ValueMetric | RateMetric;

const SWINGS = new Set(["whiff", "foul", "in_play"]);
// 유한한 숫자만 값. null · undefined · NaN · 무한대는 결측
const fin = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const num = (v: number | null | undefined) => (fin(v) ? v : null);

// 영상 지표는 검증 영상에서 오차가 작았던 것만(lib/field.ts VIDEO_RELIABLE과 같은 목록). 값 계산은 components/VideoDiagnosis.tsx tempoOf와 같음
// 빼기 전에 두 값 모두 확인(null − footMs가 유한값 −footMs로 바뀌지 않게)
const footToHand = (r: SessionRecord) => (r.source === "video" && fin(r.metrics?.footMs) ? -r.metrics.footMs : null);
const footToPelvis = (r: SessionRecord) => {
  const m = r.source === "video" ? r.metrics : null;
  return m && fin(m.footMs) && fin(m.turnMs?.pelvis) ? m.turnMs.pelvis - m.footMs : null;
};

export const TREND_METRICS: readonly TrendMetric[] = [
  { key: "footToHand", label: "앞발 착지 → 손 최고 속도", motion: "swing", evidence: "추정", kind: "value", unit: "ms", digits: 0, more: "길고", less: "짧고", get: footToHand },
  { key: "footToPelvis", label: "앞발 착지 → 골반 45° 회전", motion: "swing", evidence: "추정", kind: "value", unit: "ms", digits: 0, more: "길고", less: "짧고", get: footToPelvis },
  { key: "exitVelo", label: "타구 속도", motion: "swing", evidence: "실측", kind: "value", unit: "km/h", digits: 1, more: "빠르고", less: "느리고", get: (r) => num(r.exitVeloKmh) },
  { key: "batSpeed", label: "배트 속도", motion: "swing", evidence: "실측", kind: "value", unit: "km/h", digits: 1, more: "빠르고", less: "느리고", get: (r) => num(r.batSpeedKmh) },
  { key: "launchAngle", label: "발사각", motion: "swing", evidence: "실측", kind: "value", unit: "°", digits: 1, more: "높고", less: "낮고", get: (r) => num(r.launchAngleDeg) },
  { key: "whiffRate", label: "헛스윙률", motion: "swing", evidence: "계산", kind: "rate", what: "헛스윙률", hit: (r) => (r.context?.swingResult && SWINGS.has(r.context.swingResult) ? r.context.swingResult === "whiff" : null) },
  { key: "footToHand", label: "앞발 착지 → 손 최고 속도", motion: "pitch", evidence: "추정", kind: "value", unit: "ms", digits: 0, more: "길고", less: "짧고", get: footToHand },
  { key: "pitchSpeed", label: "구속", motion: "pitch", evidence: "실측", kind: "value", unit: "km/h", digits: 1, more: "빠르고", less: "느리고", get: (r) => num(r.pitchSpeedKmh) },
  {
    key: "commandRate",
    label: "노린 칸 적중률",
    motion: "pitch",
    evidence: "계산",
    kind: "rate",
    what: "적중률",
    hit: (r) => (r.context?.intendedZone && r.context.zone ? r.context.intendedZone === r.context.zone : null),
  },
];

export function metricOf(motion: TrendMotion, key: TrendMetricKey): TrendMetric | undefined {
  return TREND_METRICS.find((m) => m.motion === motion && m.key === key);
}

// 비교 조건(출처 밖). 다르면 다른 세션
export type TrendCond = { algoVersion: string | null; poseModel: string | null; label: string | null; swingKind: string | null };

export type TrendSession = {
  // 날짜|출처 키|조건 키. 날짜를 뺀 나머지가 같아야 비교함
  key: string;
  date: string;
  source: RecordSource;
  device: string | null;
  cond: TrendCond;
  // 반복 값(비율 지표는 1 = 성공, 0 = 실패)
  values: number[];
  n: number;
  mean: number;
  // 세션 안 표준편차(반복 2회 이상일 때만)
  sd: number | null;
};

// 출처 묶음 키. 장비 기록은 장비마다 따로
const srcKey = (r: { source: RecordSource; device?: string | null }) => (r.source === "device" ? `device:${r.device ?? "?"}` : r.source);
const condOf = (r: SessionRecord): TrendCond => ({ algoVersion: r.algoVersion ?? null, poseModel: r.poseModel ?? null, label: r.label ?? null, swingKind: r.swingKind ?? null });
const COND_NAME: Record<keyof TrendCond, string> = { algoVersion: "계산 버전", poseModel: "자세 모델", label: "선수", swingKind: "스윙 종류" };
// 날짜를 뺀 키(출처 + 조건). 같은 값끼리만 비교
const groupOf = (s: { key: string }) => s.key.slice(s.key.indexOf("|") + 1);

const mean = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
function sdOf(xs: readonly number[]): number | null {
  if (xs.length < 2) return null;
  const m = mean(xs);
  return Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1));
}

// 지표 값이 있는 기록을 세션으로 묶음. 날짜 오름차순, 같은 날은 출처 키 순
export function trendSessions(records: readonly SessionRecord[], metric: TrendMetric): TrendSession[] {
  const groups = new Map<string, { date: string; source: RecordSource; device: string | null; cond: TrendCond; values: number[] }>();
  for (const r of records) {
    if (r.motion !== metric.motion) continue;
    const v = metric.kind === "value" ? metric.get(r) : (() => {
      const h = metric.hit(r);
      return h === null ? null : h ? 1 : 0;
    })();
    if (v === null) continue;
    const cond = condOf(r);
    const key = `${r.recordedOn}|${srcKey(r)}|${JSON.stringify([cond.algoVersion, cond.poseModel, cond.label, cond.swingKind])}`;
    const g = groups.get(key) ?? { date: r.recordedOn, source: r.source, device: r.source === "device" ? (r.device ?? null) : null, cond, values: [] };
    g.values.push(v);
    groups.set(key, g);
  }
  return [...groups.entries()]
    .map(([key, g]) => ({ key, ...g, n: g.values.length, mean: mean(g.values), sd: sdOf(g.values) }))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

// 세션 안 반복 흩어짐을 모은 표준편차(SEM 추정). 반복 2회 이상 세션만 씀. 자유도 0이면 null
export function pooledSem(sessions: readonly TrendSession[]): { sem: number; df: number } | null {
  let ss = 0;
  let df = 0;
  for (const s of sessions) {
    if (s.n < 2) continue;
    for (const x of s.values) ss += (x - s.mean) ** 2;
    df += s.n - 1;
  }
  return df > 0 ? { sem: Math.sqrt(ss / df), df } : null;
}

export const mdc95 = (sem: number) => Z * Math.SQRT2 * sem;

// Wilson 점수 95% 구간
export function wilson(h: number, n: number): [number, number] {
  const p = h / n;
  const d = 1 + (Z * Z) / n;
  const c = (p + (Z * Z) / (2 * n)) / d;
  const half = (Z * Math.sqrt((p * (1 - p)) / n + (Z * Z) / (4 * n * n))) / d;
  return [Math.max(0, c - half), Math.min(1, c + half)];
}

// 두 비율 차이(p1 − p2)의 95% 구간(Newcombe 하이브리드 점수 방식)
export function newcombe(h1: number, n1: number, h2: number, n2: number): [number, number] {
  const p1 = h1 / n1;
  const p2 = h2 / n2;
  const [l1, u1] = wilson(h1, n1);
  const [l2, u2] = wilson(h2, n2);
  const d = p1 - p2;
  return [d - Math.sqrt((p1 - l1) ** 2 + (u2 - p2) ** 2), d + Math.sqrt((u1 - p1) ** 2 + (p2 - l2) ** 2)];
}

// 두 세션의 다른 조건 이름(출처 포함)
function condDiff(a: TrendSession, b: TrendSession): string[] {
  const out = srcKey(a) === srcKey(b) ? [] : ["출처"];
  for (const k of Object.keys(COND_NAME) as (keyof TrendCond)[]) if ((a.cond?.[k] ?? null) !== (b.cond?.[k] ?? null)) out.push(COND_NAME[k]);
  return out;
}

export type CompareMode = "prev" | "first";

// short = 판정 보류(기록 부족), change = 차이가 기준보다 큼, same = 기준 안
export type Verdict =
  | { status: "short"; text: string }
  | {
      status: "change" | "same";
      text: string;
      latest: TrendSession;
      base: TrendSession;
      diff: number;
      // 연속 지표 기준(MDC95, 지표 단위)과 SEM
      mdc?: number;
      sem?: number;
      // 비율 지표 차이 95% 구간
      ci?: [number, number];
    };

export const SHORT_TEXT = "판정하기엔 기록이 부족해요.";
const BASE_NAME: Record<CompareMode, string> = { prev: "바로 앞 세션", first: "첫 세션" };
const md = (date: string) => date.slice(5).replace("-", ".");
const fix = (v: number, digits: number) => {
  const s = Math.abs(v).toFixed(digits);
  return Number(s) === 0 ? (0).toFixed(digits) : s;
};
const pp = (v: number) => `${Math.round(v * 100)}`;

// 변화 판정. sessions는 trendSessions 결과(날짜 오름차순)
export function judgeTrend(sessions: readonly TrendSession[], metric: TrendMetric, mode: CompareMode = "prev"): Verdict {
  const latest = sessions[sessions.length - 1];
  if (!latest) return { status: "short", text: `${SHORT_TEXT} 아직 이 지표 기록이 없어요.` };
  // 장비 이름을 모르면 다른 장비 기록과 섞일 수 있어 비교하지 않음
  if (latest.source === "device" && !latest.device) return { status: "short", text: `${SHORT_TEXT} 장비 이름을 알 수 없는 기록이라 비교하지 않아요.` };
  const same = sessions.filter((s) => groupOf(s) === groupOf(latest));
  const base = mode === "prev" ? same[same.length - 2] : same[0];
  if (!base || base === latest) {
    // 바로 앞 세션(조건 무관)과 다른 조건 이름. 없으면 일반 안내
    const before = sessions[sessions.length - 2];
    const diff = before ? condDiff(before, latest) : [];
    return {
      status: "short",
      text: diff.length
        ? `${SHORT_TEXT} 앞 세션과 조건(${diff.join(" · ")})이 달라 비교하지 않아요. 같은 조건으로 날짜가 다른 세션이 2개 이상 있어야 비교할 수 있어요.`
        : `${SHORT_TEXT} 같은 조건으로 날짜가 다른 세션이 2개 이상 있어야 비교할 수 있어요.`,
    };
  }
  // 횟수 단위: 연속 지표는 반복(회), 비율 지표는 스윙 · 투구 개수(개)
  const unit = metric.kind === "rate" ? "건" : "회";
  const head = `최근 세션(${md(latest.date)}, ${latest.n}${unit})`;
  const prev = `${BASE_NAME[mode]}(${md(base.date)}, ${base.n}${unit})`;

  if (metric.kind === "rate") {
    if (latest.n < MIN_TRIALS || base.n < MIN_TRIALS)
      return { status: "short", text: `${SHORT_TEXT} 비교할 두 세션에 각각 ${MIN_TRIALS}건 이상 있어야 해요(지금 ${latest.n}건 · ${base.n}건).` };
    const h1 = latest.values.reduce((a, b) => a + b, 0);
    const h0 = base.values.reduce((a, b) => a + b, 0);
    const diff = latest.mean - base.mean;
    const ci = newcombe(h1, latest.n, h0, base.n);
    const changed = ci[0] > 0 || ci[1] < 0;
    const range = `95% 범위 ${Math.round(ci[0] * 100)}~${Math.round(ci[1] * 100)}%p`;
    const what = `${head} ${metric.what} ${pp(latest.mean)}%(${h1}/${latest.n})`;
    const vs = `${prev} ${pp(base.mean)}%(${h0}/${base.n})`;
    const word = diff > 0 ? "높" : "낮";
    const text = changed
      ? `${what}가 ${vs}보다 ${pp(Math.abs(diff))}%p ${word}고, 차이의 ${range}가 0을 포함하지 않아요.`
      : Math.round(diff * 100) === 0
        ? `${what}와 ${vs}가 같아요.`
        : `${what}가 ${vs}보다 ${pp(Math.abs(diff))}%p ${word}지만, 차이의 ${range}가 0을 포함해 변화라고 말할 수 없어요.`;
    return { status: changed ? "change" : "same", text, latest, base, diff, ci };
  }

  if (latest.n < MIN_REPS || base.n < MIN_REPS)
    return { status: "short", text: `${SHORT_TEXT} 비교할 두 세션에 각각 ${MIN_REPS}회 이상 기록이 있어야 해요(지금 ${latest.n}회 · ${base.n}회).` };
  const pooled = pooledSem(same);
  // 반복 값이 모두 같으면 흔들림을 잴 수 없음(값을 반올림해 저장해 생길 수 있음)
  if (!pooled || pooled.sem === 0) return { status: "short", text: `${SHORT_TEXT} 같은 날 반복 값이 모두 같아 반복 오차를 계산할 수 없어요.` };
  const mdc = mdc95(pooled.sem);
  const diff = latest.mean - base.mean;
  const changed = Math.abs(diff) > mdc;
  const u = metric.unit === "°" ? "°" : ` ${metric.unit}`;
  // 반올림하면 0이 되는 작은 값은 한 자리 더 보여 줌(기준과 차이가 둘 다 0으로 보이지 않게)
  const show = (v: number) => (Number(fix(v, metric.digits)) === 0 && v !== 0 ? fix(v, metric.digits + 1) : fix(v, metric.digits));
  const gap = `${show(diff)}${u}`;
  const band = `같은 날 반복 오차(MDC ${show(mdc)}${u})`;
  const dir = diff > 0 ? metric.more : metric.less;
  const text = changed
    ? `${head} 평균이 ${prev}보다 ${gap} ${dir}, 그 차이가 ${band}보다 커요.`
    : Number(fix(diff, metric.digits)) === 0
      ? `${head} 평균이 ${prev} 평균과 같아요.`
      : `${head} 평균이 ${prev}보다 ${gap} ${dir.slice(0, -1)}지만, 차이가 ${band} 안이라 변화라고 말할 수 없어요.`;
  return { status: changed ? "change" : "same", text, latest, base, diff, mdc, sem: pooled.sem };
}
