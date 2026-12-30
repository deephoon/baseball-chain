// 첫 화면 스크롤 → 투구 시각. 힘이 전해지는 앞발 착지 ~ 릴리스 구간에 스크롤의 절반 넘게 배정(실제로는 약 0.16초)

export type ThrowMarks = { start: number; foot: number; zero: number; end: number };

const FOOT_AT = 0.28;
const ZERO_AT = 0.86;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const between = (a: number, b: number, k: number) => a + (b - a) * clamp01(k);

// p: 0(맨 위) ~ 1(구간 끝). 결과: 기록 시각(ms, 릴리스 = 0)
export function throwTime(p: number, m: ThrowMarks): number {
  const k = clamp01(p);
  if (k <= FOOT_AT) return between(m.start, m.foot, k / FOOT_AT);
  if (k <= ZERO_AT) return between(m.foot, m.zero, (k - FOOT_AT) / (ZERO_AT - FOOT_AT));
  return between(m.zero, m.end, (k - ZERO_AT) / (1 - ZERO_AT));
}
