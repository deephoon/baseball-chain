// 골반선(양 고관절을 이은 선)의 기울기 · 회전과 머리 이동 계산(순수 함수). 기록 화면 · 기준표(scripts/axis-ref.ts) · 시험이 같은 코드 사용
// - 입력은 원본 기록. 3D 모형용 보정본(lib/trialClean.ts)은 쓰지 않음
// - 좌표계는 lib/trial.ts jointAt과 같은 y 위쪽(m). +x = 홈(투수) · 투수(타자) 방향, −z = 우투의 글러브 쪽 · 우타의 당기는 쪽
// - 착지 이벤트 · 유효 시행 규칙은 pipeline/coach/common.py MOTION · valid_events와 같음
// - 수평은 재는 기준선일 뿐 목표값이 아님(측정 타자도 임팩트 때 앞발 쪽 골반이 높음)

import { DEG, wrapPi, type Vec3Series } from "./chain";
import { nearestIndex } from "./clock";
import { calcStats, sameAthlete, type Stats } from "./obp";
import { EVENT_LABELS, jointAt, markerAt, series, type MotionType, type Trial } from "./trial";

export const HEAD_MARKERS = ["LFHD", "RFHD", "LBHD", "RBHD"] as const;

// 3D 안내선 · 무대 숫자 · 패널 곡선이 함께 쓰는 색
export const AXIS_COLOR = { hip: "#c4b5fd", head: "#f9a8d4" } as const;

// 머리 이동의 시작점(foot)과 끝점(end). 타격은 토탭 때문에 앞발 체중 100% 시점(front_foot_plant) 사용
export const AXIS_EVENTS = {
  pitch: { foot: "foot_contact", end: "ball_release" },
  swing: { foot: "front_foot_plant", end: "contact" },
} as const;
export const SWING_MAX_GAP_MS = 400;

// ---------- 지표 목록 ----------

export type AxisKey = "tiltFoot" | "tiltEnd" | "turn" | "headY" | "headX" | "headZ" | "headDist" | "headMax";

export type AxisMetric = {
  key: AxisKey;
  label: (m: MotionType) => string;
  // + 부호의 뜻. 부호가 없는 거리는 null
  plus: ((m: MotionType) => string) | null;
  unit: "°" | "cm";
  digits: number;
  // peak = 머리가 시작 자리에서 가장 멀어진 순간(AxisResult.headMaxFrame)
  at: "foot" | "end" | "peak";
  // 재는 순간에 그 움직임이 잘 보이는 카메라
  view: "front" | "side" | "top" | "hipFront" | "hipSide";
  motions: readonly MotionType[];
};

const BOTH = ["pitch", "swing"] as const;
const eventName = (m: MotionType, at: "foot" | "end") => EVENT_LABELS[AXIS_EVENTS[m][at]];
const forward = (m: MotionType) => (m === "pitch" ? "홈 쪽" : "투수 쪽");
// 앞 골반이 홈 · 투수 쪽인 것은 착지 때뿐(끝에는 돌아가 있음). 모든 순간에 맞는 "앞발 쪽"으로 부름
const leadUp = () => "앞발 쪽 골반이 높음";

export const AXIS_METRICS: readonly AxisMetric[] = [
  // 착지 때는 골반선이 앞 카메라를 향해 짧게 보이고 기울기가 뒤집혀 보임. 옆에서 봄
  { key: "tiltFoot", label: (m) => `${eventName(m, "foot")} 때 골반 기울기`, plus: leadUp, unit: "°", digits: 1, at: "foot", view: "hipSide", motions: BOTH },
  { key: "tiltEnd", label: (m) => `${eventName(m, "end")} 때 골반 기울기`, plus: leadUp, unit: "°", digits: 1, at: "end", view: "hipFront", motions: BOTH },
  { key: "turn", label: (m) => `골반 회전(${eventName(m, "foot")}→${eventName(m, "end")})`, plus: () => "골반이 열리는 방향", unit: "°", digits: 1, at: "end", view: "top", motions: BOTH },
  // 투수의 거리는 대부분 홈 쪽 전진이라 headX와 겹침. 타자만 표시
  // 나갔다 돌아온 머리는 임팩트 때 거리(headDist)에 안 잡혀 구간 최댓값(headMax)을 함께 씀
  { key: "headMax", label: () => "머리가 시작 자리에서 가장 멀어진 거리", plus: null, unit: "cm", digits: 1, at: "peak", view: "side", motions: ["swing"] },
  { key: "headDist", label: (m) => `${eventName(m, "end")} 때 시작 자리와 머리의 거리`, plus: null, unit: "cm", digits: 1, at: "end", view: "side", motions: ["swing"] },
  { key: "headY", label: () => "머리 좌우 이동", plus: (m) => (m === "pitch" ? "글러브 쪽" : "당기는 쪽"), unit: "cm", digits: 1, at: "end", view: "front", motions: BOTH },
  { key: "headX", label: () => "머리 앞뒤 이동", plus: forward, unit: "cm", digits: 1, at: "end", view: "side", motions: BOTH },
  { key: "headZ", label: () => "머리 높이 변화", plus: () => "위쪽", unit: "cm", digits: 1, at: "end", view: "side", motions: BOTH },
];

export const axisMetrics = (m: MotionType) => AXIS_METRICS.filter((d) => d.motions.includes(m));

// 머리 곡선 · 무대 숫자에 쓰는 값. 투수는 좌우, 타자는 거리
export const headKeyOf = (m: MotionType): "headY" | "headDist" => (m === "pitch" ? "headY" : "headDist");

// ---------- 이벤트 ----------

// missing = 필요한 이벤트 시각이 없음, order = 순서나 간격이 맞지 않음
export type AxisIssue = "missing" | "order";

export function axisEvents(ev: Record<string, number>, motion: MotionType): { foot: number; end: number } | AxisIssue {
  const { foot: fk, end: ek } = AXIS_EVENTS[motion];
  const foot = ev[fk], end = ev[ek];
  const need = motion === "pitch" ? [ev.peak_knee_height, foot, ev.max_external_rotation, end] : [foot, end];
  if (!need.every(Number.isFinite)) return "missing";
  const ok = need.every((v, i) => i === 0 || v > need[i - 1]) && (motion === "pitch" || end - foot <= SWING_MAX_GAP_MS);
  return ok ? { foot, end } : "order";
}

// ---------- 계산 ----------

export type AxisResult = {
  t: Float32Array;
  // 프레임별 위치(m). 결측은 NaN
  lead: Vec3Series;
  rear: Vec3Series;
  head: Vec3Series;
  // 프레임별 값. 회전 · 머리 이동은 착지 이벤트가 0이고, 이벤트가 맞지 않으면 모두 NaN
  tilt: Float64Array;
  turn: Float64Array;
  headX: Float64Array;
  headY: Float64Array;
  headZ: Float64Array;
  headDist: Float64Array;
  // 이벤트 프레임. 이벤트가 맞지 않으면 null이고 이유는 issue
  frames: { foot: number; end: number } | null;
  issue: AxisIssue | null;
  // 착지 ~ 끝에서 headDist가 가장 큰 프레임(가려진 프레임 제외). 머리 요약 값이 없으면 null
  headMaxFrame: number | null;
  // none = 머리 마커가 없는 기록, hidden = 마커는 있으나 착지 · 끝 순간에 가려짐
  headState: "ok" | "none" | "hidden";
  summary: Record<AxisKey, number | null> | null;
};

const orNull = (v: number) => (Number.isFinite(v) ? v : null);

export function computeAxis(trial: Trial): AxisResult {
  const n = trial.header.frames;
  const motion = trial.motionType;
  const t = series(trial, "t_ms") ?? new Float32Array(n).fill(NaN);
  const nan = (k = 1) => new Float64Array(n * k).fill(NaN);
  const lead = nan(3), rear = nan(3), head = nan(3);
  const tilt = nan(), yaw = nan();
  // 좌투 · 좌타는 좌우를 뒤집어 우투 · 우타 기준으로 맞춤(common.py lateral_sign)
  const mirror = trial.header.handedness === "L" ? -1 : 1;
  let prev = NaN;
  let anyHead = false;
  for (let f = 0; f < n; f++) {
    const a = jointAt(trial, f, "lead_hip"), b = jointAt(trial, f, "rear_hip");
    if (a) lead.set(a, f * 3);
    if (b) rear.set(b, f * 3);
    if (a && b) {
      const dx = a[0] - b[0], up = a[1] - b[1], dz = a[2] - b[2];
      const len = Math.hypot(dx, up, dz);
      if (len > 0) {
        tilt[f] = Math.asin(up / len) * DEG;
        // 위에서 본 시계 반대 방향이 우투 · 우타의 열리는 방향. 결측 뒤에도 마지막 유효 각도에 이어 붙임
        const y = Math.atan2(-dz, dx) * mirror;
        yaw[f] = Number.isFinite(prev) ? prev + wrapPi(y - prev) : y;
        prev = yaw[f];
      }
    }
    const hd = HEAD_MARKERS.map((m) => markerAt(trial, f, m));
    if (hd.every((p) => p !== null)) {
      anyHead = true;
      for (let k = 0; k < 3; k++) head[f * 3 + k] = hd.reduce((s, p) => s + p![k], 0) / hd.length;
    }
  }

  const ev = axisEvents(trial.header.events_ms, motion);
  const turn = nan(), headX = nan(), headY = nan(), headZ = nan(), headDist = nan();
  const base = { t, lead, rear, head, tilt, turn, headX, headY, headZ, headDist };
  const none = anyHead ? "hidden" : "none";
  if (typeof ev === "string") return { ...base, frames: null, issue: ev, headMaxFrame: null, headState: none, summary: null };

  const foot = nearestIndex(t, ev.foot), end = nearestIndex(t, ev.end);
  for (let f = 0; f < n; f++) {
    turn[f] = (yaw[f] - yaw[foot]) * DEG;
    headX[f] = (head[f * 3] - head[foot * 3]) * 100;
    headY[f] = -(head[f * 3 + 2] - head[foot * 3 + 2]) * mirror * 100;
    headZ[f] = (head[f * 3 + 1] - head[foot * 3 + 1]) * 100;
    headDist[f] = Math.hypot(headX[f], headY[f], headZ[f]);
  }
  let headMaxFrame: number | null = null;
  if (Number.isFinite(headDist[end])) {
    headMaxFrame = foot;
    for (let f = foot; f <= end; f++) if (headDist[f] > headDist[headMaxFrame]) headMaxFrame = f;
  }
  const summary = {
    tiltFoot: orNull(tilt[foot]),
    tiltEnd: orNull(tilt[end]),
    turn: orNull(turn[end]),
    headY: orNull(headY[end]),
    headX: orNull(headX[end]),
    headZ: orNull(headZ[end]),
    headDist: orNull(headDist[end]),
    headMax: headMaxFrame === null ? null : headDist[headMaxFrame],
  };
  return { ...base, frames: { foot, end }, issue: null, headMaxFrame, headState: summary.headDist === null ? none : "ok", summary };
}

// 머리 이동 값이 뜻을 갖는 구간(착지 ~ 끝)인지
export function inHeadWindow(a: AxisResult, frame: number): boolean {
  return a.frames !== null && frame >= a.frames.foot && frame <= a.frames.end;
}

// ---------- 표기 ----------

// 부호 있는 값은 + · −를 붙임. 반올림해 0이면 부호 없음
export function axisValue(v: number, d: Pick<AxisMetric, "unit" | "digits" | "plus">): string {
  const s = Math.abs(v).toFixed(d.digits);
  const sign = !d.plus || Number(s) === 0 ? "" : v > 0 ? "+" : "−";
  return `${sign}${s}${d.unit === "°" ? "°" : ` ${d.unit}`}`;
}

// ---------- 측정 선수 기준표(public/data/axis-ref.json) ----------

export type AxisRefRow = { id: string; athlete: string } & Partial<Record<AxisKey, number | null>>;
export type AxisRef = {
  version: 1;
  built: string;
  license: string;
  note: string;
  counts: Record<MotionType, { trials: number; athletes: number; withHead: number }>;
  // 같은 선수 시행끼리의 표준편차와 1.96 × √2 × SEM
  sem: Record<MotionType, Partial<Record<AxisKey, number>>>;
  mdc95: Record<MotionType, Partial<Record<AxisKey, number>>>;
} & Record<MotionType, AxisRefRow[]>;

// 기준표 1회 로드. 성공한 Promise만 캐시, 실패하면 비워 다시 시도 가능(lib/chain.ts loadChainRef와 같은 방식)
let refPromise: Promise<AxisRef> | null = null;
export function loadAxisRef(): Promise<AxisRef> {
  if (refPromise) return refPromise;
  const p = fetch("/data/axis-ref.json").then((r) => {
    if (!r.ok) throw new Error("골반 · 머리 기준표를 불러오지 못했어요.");
    return r.json() as Promise<AxisRef>;
  });
  refPromise = p;
  p.catch(() => {
    if (refPromise === p) refPromise = null;
  });
  return p;
}

// 이 기록 선수의 시행을 모두 뺀 분포(REVIEW R-11)
export function axisStats(ref: AxisRef, motion: MotionType, id: string): { athletes: number; headAthletes: number; stats: Partial<Record<AxisKey, Stats | null>> } {
  const who = new Map(ref[motion].map((r) => [r.id, r.athlete]));
  const mine = sameAthlete(id, (x) => who.get(x));
  const rows = ref[motion].filter((r) => !mine(r.id));
  const count = (xs: AxisRefRow[]) => new Set(xs.map((r) => r.athlete)).size;
  return {
    athletes: count(rows),
    headAthletes: count(rows.filter((r) => r.headX != null)),
    stats: Object.fromEntries(axisMetrics(motion).map((d) => [d.key, calcStats(rows.map((r) => r[d.key]))])),
  };
}
