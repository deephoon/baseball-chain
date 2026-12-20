// 작은 시각 부품(범위 막대 · 체인 스트립 · 타이밍 트랙 · 열지도 칸)의 색과 좌표 계산. 순수 함수
// 그리기는 components/RangeBar.tsx · ChainStrip.tsx · TimingTrack.tsx · HeatCell.tsx
// 색 값은 시안 JS(docs/DESIGN_V3_SPEC.md 2.2)와 같음. SVG · 캔버스 · three.js가 같이 쓰도록 hex로 둠

import type { RangeStatus, Stats } from "./obp";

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

// 축 밖 판정. 축 밖 값은 끝에 고정하고 그 쪽(low · high)을 돌려줌(그리는 쪽이 끝 화살표 · "축 밖 값(실제 N ms)")
export type Clamped = "low" | "high" | null;
export type ChainDot = { key: Chain4Key; t: number; x: number; y: number; clamped: Clamped };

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

// ---------- 체인 스트립(손 = 0 ms) ----------

// 시간 축은 동작별(CHAIN_AXIS). 축 밖 값은 끝에 고정하고 점마다 clamped로 알림
// 가까운 두 점(가로 8.5px · 세로 5px 안)은 위아래로 4.2px씩 갈라 겹침 해소
// 역전 연결선: tp < 0이면 골반 → 몸통, at < 0이면 몸통 → 팔
export function chainStripLayout(c: ChainTimes, motion: ChainMotion, width = 168, height = 24) {
  const { min: minT, max: maxT } = CHAIN_AXIS[motion];
  const x = (t: number) => 10 + ((clamp(t, minT, maxT) - minT) / (maxT - minT)) * (width - 20);
  const mid = height / 2;
  const times = [c.pelvis, c.torso, c.arm, 0];
  const xs = times.map(x);
  const ys = times.map(() => mid);
  for (let i = 1; i < xs.length; i++) {
    for (let j = 0; j < i; j++) {
      if (Math.abs(xs[i] - xs[j]) < 8.5 && Math.abs(ys[i] - ys[j]) < 5) {
        ys[j] = mid - 4.2;
        ys[i] = mid + 4.2;
      }
    }
  }
  const dots: ChainDot[] = KEYS.map((key, i) => ({ key, t: times[i], x: xs[i], y: ys[i], clamped: sideOf(times[i], minT, maxT) }));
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

// 이웃 점이 34px보다 가까우면 앞 점은 위(점 y 21 · 숫자 y 11), 뒤 점은 아래(점 y 27 · 숫자 y 44)
// 축 밖 값은 끝에 고정하고 점마다 clamped로 알림
export function timingLayout(c: Omit<ChainTimes, "tp" | "at">, motion: ChainMotion) {
  const { min, max } = CHAIN_AXIS[motion];
  const times = [c.pelvis, c.torso, c.arm, 0];
  const xs = times.map((t) => timingX(t, motion));
  const ys = times.map(() => 24);
  const labelYs = times.map(() => 43);
  for (let i = 1; i < xs.length; i++) {
    if (Math.abs(xs[i] - xs[i - 1]) < 34) {
      labelYs[i - 1] = 11;
      ys[i - 1] = 21;
      ys[i] = 27;
      labelYs[i] = 44;
    }
  }
  return {
    dots: KEYS.map((key, i) => ({ key, t: times[i], x: xs[i], y: ys[i], labelY: labelYs[i], clamped: sideOf(times[i], min, max) })),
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
// clamped · clampedB: 값 A · B가 축 밖이라 끝에 고정됐는지(low · high). 막대가 끝 화살표 · "축 밖 값(실제 N)"으로 알림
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

// ---------- 열지도 6단 램프(딥 크림슨 → 레드 → 엠버 골드) ----------

// 열지도 칸 최소 표본. 이보다 적으면 값을 숨기고 "표본 부족"으로 비활성
export const MIN_HEAT_SAMPLE = 5;

export const HM_RAMP = [
  { bg: "#230d12", fg: "#f0f0f5" },
  { bg: "#4b121c", fg: "#f0f0f5" },
  { bg: "#7f1625", fg: "#f0f0f5" },
  { bg: "#b81c2e", fg: "#ffffff" },
  { bg: "#dd5226", fg: "#ffffff" },
  { bg: "#e8a229", fg: "#09090e" },
] as const;

// 최소~최대를 6칸으로 나눈 단계. 최소 = 최대면 가운데(0.5)
export function heatRampIndex(v: number, min: number, max: number): number {
  const norm = max === min ? 0.5 : (v - min) / (max - min);
  return clamp(Math.floor(norm * HM_RAMP.length), 0, HM_RAMP.length - 1);
}
