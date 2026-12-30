// 작은 시각 부품(범위 막대 · 체인 스트립 · 타이밍 트랙 · 히트맵 칸)의 색과 좌표 계산. 순수 함수
// 그리기는 components/RangeBar.tsx · ChainStrip.tsx · TimingTrack.tsx · HeatCell.tsx
// 색 값은 시안 JS(docs/DESIGN_V3_SPEC.md 2.2)와 같음. SVG · 캔버스 · three.js가 같이 쓰도록 hex로 둠

import { signedInt, type RangeStatus, type Stats } from "./obp";

// 분절 열 스펙트럼. app/globals.css --seg-*와 같은 값
export const SEG = {
  pelvis: "#9b1426",
  torso: "#d7192f",
  upperArm: "#ef4a3a",
  forearm: "#f47b2a",
  hand: "#f6c445",
} as const;

// 4점 표시(골반 · 몸통 · 팔 · 손)의 색. 팔은 팔뚝 색
export const CHAIN4 = { pelvis: SEG.pelvis, torso: SEG.torso, arm: SEG.forearm, hand: SEG.hand } as const;
export const CHAIN4_LABEL = { pelvis: "골반", torso: "몸통", arm: "팔", hand: "손" } as const;
export type Chain4Key = keyof typeof CHAIN4;
const KEYS: Chain4Key[] = ["pelvis", "torso", "arm", "hand"];

export const STATUS_COLOR: Record<RangeStatus, string> = { in: "#f0f0f5", edge: "#fcd34d", out: "#ff7a6b" };

export type ChainTimes = { pelvis: number; torso: number; arm: number; tp: number; at: number };

// 축 밖 판정. 표시 범위 밖은 끝에 고정하고 그 쪽(low · high)을 돌려줌(그리는 쪽이 끝 화살표 · "표시 범위 밖(실제 N ms)")
export type Clamped = "low" | "high" | null;
// group: 겹쳐 합쳐 보이는 점 묶음 번호(같으면 한 묶음). arrow: 같은 끝 축 밖 점 순번(화살표를 끝에서 안쪽으로 띄움)
export type ChainDot = { key: Chain4Key; t: number; x: number; y: number; clamped: Clamped; group: number; arrow: number };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const sideOf = (v: number, lo: number, hi: number): Clamped => (v < lo ? "low" : v > hi ? "high" : null);

// ---------- 동작별 시간 축(손 = 0 ms) ----------

// chain-ref.json 실제 행(골반 · 몸통 · 팔 모두)의 95% 이상이 축 안이 되게 고른 상수. scripts/viz.test.ts가 자료로 검증
// 투구 409/411행(99.5%), 타격 658/677행(97.2%). 타격은 팔 · 몸통이 손보다 늦은 스윙이 많아 + 쪽도 넓음
export type ChainMotion = "pitch" | "swing";
export const CHAIN_AXIS: Record<ChainMotion, { min: number; max: number }> = {
  pitch: { min: -150, max: 30 },
  swing: { min: -200, max: 60 },
};

// ---------- 줄 배정(체인 스트립 · 타이밍 트랙 공용) ----------

// 모든 점 쌍을 봄. 점 순서(골반 · 몸통 · 팔 · 손)대로 겹치는 점이 없는 첫 줄(0 = 위, 1 = 아래)에 둠
// 이웃이 하나도 없는 점은 가운데 줄(-1). 줄 상한을 넘으면 가장 가까운 점과 한 묶음(group)으로 합침
function assignLanes(xs: number[], near: (i: number, j: number) => boolean, lanes: number) {
  const lane = xs.map(() => -1);
  const group = xs.map((_, i) => i);
  const placed: number[] = [];
  xs.forEach((xi, i) => {
    if (!xs.some((_, j) => j !== i && near(i, j))) return;
    const free = [...Array(lanes).keys()].find((L) => placed.every((j) => lane[j] !== L || !near(i, j)));
    if (free !== undefined) lane[i] = free;
    else {
      const j = placed.reduce((b, k) => (Math.abs(xs[k] - xi) < Math.abs(xs[b] - xi) ? k : b));
      lane[i] = lane[j];
      group[i] = group[j];
    }
    placed.push(i);
  });
  // 합친 점이 같은 줄의 다른 점과도 가까우면 그 묶음까지 합침(세 점 이상 몰린 경우)
  for (let changed = true; changed; ) {
    changed = false;
    for (const i of placed)
      for (const j of placed)
        if (group[i] !== group[j] && lane[i] === lane[j] && near(i, j)) {
          const g = group[j];
          for (let k = 0; k < group.length; k++) if (group[k] === g) group[k] = group[i];
          changed = true;
        }
  }
  return { lane, group };
}

// 같은 끝(low · high)에 고정된 점의 순번(점 순서대로 0, 1, 2…). 화살표를 끝에서 안쪽으로 차례로 띄우기용
function arrowOrder(clamped: Clamped[]): number[] {
  const seen = { low: 0, high: 0 };
  return clamped.map((c) => (c ? seen[c]++ : 0));
}

// ---------- 체인 스트립(손 = 0 ms) ----------

// 시간 축은 동작별(CHAIN_AXIS). 표시 범위 밖은 끝에 고정하고 점마다 clamped · arrow(같은 끝 순번)로 알림
// 가까운 점(가로 8.5px 안)은 모든 쌍을 보고 위 · 아래 줄(가운데 ±4.2px)로 가름. 세 점 이상 몰려 두 줄이 모자라면 가장 가까운 점과 묶음(group, 툴팁에 함께 표시)
// 역전 연결선: tp < 0이면 골반 → 몸통, at < 0이면 몸통 → 팔
export function chainStripLayout(c: ChainTimes, motion: ChainMotion, width = 168, height = 24) {
  const { min: minT, max: maxT } = CHAIN_AXIS[motion];
  const x = (t: number) => 10 + ((clamp(t, minT, maxT) - minT) / (maxT - minT)) * (width - 20);
  const mid = height / 2;
  const times = [c.pelvis, c.torso, c.arm, 0];
  const xs = times.map(x);
  const { lane, group } = assignLanes(xs, (i, j) => Math.abs(xs[i] - xs[j]) < 8.5, 2);
  const clamped = times.map((t) => sideOf(t, minT, maxT));
  const arrow = arrowOrder(clamped);
  const dots: ChainDot[] = KEYS.map((key, i) => ({
    key,
    t: times[i],
    x: xs[i],
    y: lane[i] < 0 ? mid : lane[i] === 0 ? mid - 4.2 : mid + 4.2,
    clamped: clamped[i],
    group: group[i],
    arrow: arrow[i],
  }));
  const reversals: [ChainDot, ChainDot][] = [];
  if (c.tp < 0) reversals.push([dots[0], dots[1]]);
  if (c.at < 0) reversals.push([dots[1], dots[2]]);
  return { x0: x(0), mid, dots, reversals, spanX1: Math.min(...xs), spanX2: Math.max(...xs) };
}

// ---------- 타이밍 트랙(부위별 최고 속도 시점) ----------

export const TIMING_W = 680;

export const timingX = (t: number, motion: ChainMotion) => {
  const { min, max } = CHAIN_AXIS[motion];
  return 22 + ((clamp(t, min, max) - min) / (max - min)) * (TIMING_W - 44);
};

// 축 눈금: 축 왼끝부터 60 ms 간격 3개(0 ms는 따로 금색)
export const timingTicks = (motion: ChainMotion) => [0, 60, 120].map((d) => CHAIN_AXIS[motion].min + d);

// 라벨 반폭 추정(10.5px 고정폭 글꼴: 한글 1em, 그 외 0.6em). 같은 줄 라벨 중심 간격 = 최소 34px, 긴(합친) 라벨은 반폭 합 + 2px
const labelHalf = (s: string) => [...s].reduce((a, ch) => a + (/[가-힣]/.test(ch) ? 10.5 : 6.3), 0) / 2;
const labelGap = (a: string, b: string) => Math.max(34, labelHalf(a) + labelHalf(b) + 2);
// 줄별 점 y · 숫자 y: 위 줄 21 · 11, 아래 줄 27 · 44, 이웃 없는 점 24 · 43(아래 줄과 같은 높이)
const TIMING_DOT_Y = { up: 21, down: 27, solo: 24 } as const;
const TIMING_LABEL_Y = { up: 11, down: 44, solo: 43 } as const;

export type TimingLabel = { keys: Chain4Key[]; x: number; y: number; text: string };

// 숫자 라벨 줄 배정: 모든 점 쌍을 보고 34px(긴 라벨은 폭만큼)보다 가까우면 다음 줄(위 → 아래)
// 두 줄이 모자라거나 합친 라벨이 같은 줄 라벨과 겹치면 라벨을 묶어 한 줄로 합침("골반 · 팔 +14" · "골반 -45 · 팔 -43")
// 표시 범위 밖은 끝에 고정하고 점마다 clamped · arrow(같은 끝 순번)로 알림
export function timingLayout(c: Omit<ChainTimes, "tp" | "at">, motion: ChainMotion) {
  const { min, max } = CHAIN_AXIS[motion];
  const times = [c.pelvis, c.torso, c.arm, 0];
  const xs = times.map((t) => timingX(t, motion));
  const num = (i: number) => (KEYS[i] === "hand" ? "0" : signedInt(times[i]));
  const { lane, group } = assignLanes(xs, (i, j) => Math.abs(xs[i] - xs[j]) < labelGap(num(i), num(j)), 2);
  const row = (L: number) => (L === 0 ? "up" : "down");
  const build = () => {
    const ids = [...new Set(group)];
    return ids.map((g) => {
      const m = KEYS.map((_, i) => i).filter((i) => group[i] === g);
      const vals = m.map(num);
      const text =
        m.length === 1
          ? vals[0]
          : vals.every((v) => v === vals[0])
            ? `${m.map((i) => CHAIN4_LABEL[KEYS[i]]).join(" · ")} ${vals[0]}`
            : m.map((i) => `${CHAIN4_LABEL[KEYS[i]]} ${num(i)}`).join(" · ");
      return { g, m, text, x: m.reduce((a, i) => a + xs[i], 0) / m.length, row: row(lane[m[0]]) };
    });
  };
  // 합친 라벨이 넓어져 같은 줄(아래 줄 = 이웃 없는 점 줄과 같은 높이) 라벨과 겹치면 그 둘도 합침. 점 4개라 많아야 세 번
  for (let changed = true; changed; ) {
    changed = false;
    const ls = build();
    for (const a of ls) {
      const b = ls.find((o) => o.g !== a.g && o.row === a.row && Math.abs(o.x - a.x) < labelGap(o.text, a.text));
      if (!b) continue;
      const L = Math.max(lane[a.m[0]], lane[b.m[0]]);
      for (const i of [...a.m, ...b.m]) {
        group[i] = a.g;
        lane[i] = L;
      }
      changed = true;
      break;
    }
  }
  const kind = (L: number) => (L < 0 ? "solo" : L === 0 ? "up" : "down");
  const labels: TimingLabel[] = build().map((l) => ({ keys: l.m.map((i) => KEYS[i]), x: l.x, y: TIMING_LABEL_Y[kind(lane[l.m[0]])], text: l.text }));
  const clamped = times.map((t) => sideOf(t, min, max));
  const arrow = arrowOrder(clamped);
  return {
    dots: KEYS.map((key, i) => ({
      key,
      t: times[i],
      x: xs[i],
      y: TIMING_DOT_Y[kind(lane[i])],
      labelY: TIMING_LABEL_Y[kind(lane[i])],
      clamped: clamped[i],
      group: group[i],
      arrow: arrow[i],
    })),
    labels,
    xZero: timingX(0, motion),
    spanX1: Math.min(...xs),
    spanX2: Math.max(...xs),
  };
}

// ---------- 범위 막대 ----------

// 축: 분포 범위의 10%를 여유로 두고 양끝에 그 40%를 더함. 값 A · B가 분포 밖이어도 막대 안에 들어옴
// 여유는 분포 폭 비례만 씀. 고정 최소값(예: 4)은 단위가 작은 지표(키 대비 비율 · BW·s 등)의 막대를 찌그러뜨림
// 분포 범위는 최소~최대를 10~90% 폭만큼 바깥까지로 자름. 꼬리 끝 한두 값이 축을 늘려 막대가 좁아지는 것 막기(막대는 최소 · 최대를 그리지 않음)
// 값 A · B도 같은 거리(10~90% 폭)까지만 축을 늘리고, 더 먼 값은 축 끝에 고정(정확한 값은 툴팁 · 숫자로)
// 분포 폭이 0이면 여유는 중앙값 크기의 10%, 그것도 0이면 1
// clamped · clampedB: 값 A · B가 축 밖이라 끝에 고정됐는지(low · high). 막대가 끝 화살표 · "표시 범위 밖(실제 N)"으로 알림
export function rangeBarLayout(val: number, st: Stats, width = 230, valB: number | null = null) {
  const mid80 = st.p90 - st.p10;
  const a = Math.max(st.min, st.p10 - mid80);
  const b = Math.min(st.max, st.p90 + mid80);
  const span = b - a;
  const padSpan = span > 0 ? span * 0.1 : Math.abs(st.med) * 0.1 || 1;
  const reach = mid80 > 0 ? mid80 : padSpan * 5;
  const lo = Math.max(Math.min(a, val, valB ?? val), a - reach) - padSpan * 0.4;
  const hi = Math.min(Math.max(b, val, valB ?? val), b + reach) + padSpan * 0.4;
  const x = (v: number) => 10 + ((clamp(v, lo, hi) - lo) / (hi - lo || 1)) * (width - 20);
  const side = (v: number) => sideOf(v, lo, hi);
  return {
    x10: x(st.p10),
    x90: x(st.p90),
    x25: x(st.p25),
    x75: x(st.p75),
    xMed: x(st.med),
    xVal: x(val),
    xB: valB != null ? x(valB) : null,
    clamped: side(val),
    clampedB: valB != null ? side(valB) : null,
  };
}

// ---------- 히트맵 6단 램프(어두움 → 밝음, 무채색. 색은 주의 구간 테두리에만) ----------

// 히트맵 칸 최소 표본. 이보다 적으면 값을 숨기고 "표본 부족"으로 비활성
export const MIN_HEAT_SAMPLE = 5;

export const HM_RAMP = [
  { bg: "#141416", fg: "#f0f0f5" },
  { bg: "#222225", fg: "#f0f0f5" },
  { bg: "#343438", fg: "#f0f0f5" },
  { bg: "#4d4d53", fg: "#ffffff" },
  { bg: "#a0a0a6", fg: "#060607" },
  { bg: "#dcdce0", fg: "#060607" },
] as const;

// 최소~최대를 6칸으로 나눈 단계. 최소 = 최대면 가운데(0.5)
export function heatRampIndex(v: number, min: number, max: number): number {
  const norm = max === min ? 0.5 : (v - min) / (max - min);
  return clamp(Math.floor(norm * HM_RAMP.length), 0, HM_RAMP.length - 1);
}
