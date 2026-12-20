// 시행 곡선 정규화. pipeline/coach/REPORT.md 「곡선 정규화 규칙」, pipeline/coach/curves.py resample()과 같은 계산
// 국면마다 양 끝 포함 101점 선형 보간. 경계 이벤트는 앞 국면 100번 · 다음 국면 0번에 두 번 들어감

import type { MotionType, Trial } from "./trial";
import { series } from "./trial";

export const CURVE_POINTS = 101;
// 국면 창 안 유효 값 비율 하한. curves.py MIN_VALID와 같음
const MIN_VALID = 0.9;
// 타격 첫 국면 시작 = 앞발 고정 400 ms 전. 타격 표에 첫 움직임 이벤트가 없어 고정 시간 사용
const SWING_PRE_MS = 400;

// 국면 경계 [시작 ms, 끝 ms]. 이벤트가 없거나 순서가 틀리면 null
export function curveSpans(trial: Trial, motion: MotionType): [number, number][] | null {
  const e = trial.header.events_ms ?? {};
  const at = (k: string) => (Number.isFinite(e[k]) ? e[k] : null);
  let marks: (number | null)[];
  if (motion === "pitch") {
    marks = [at("peak_knee_height"), at("foot_contact"), at("max_external_rotation"), at("ball_release")];
  } else {
    const fp = at("front_foot_plant");
    marks = [fp === null ? null : fp - SWING_PRE_MS, fp, at("contact")];
  }
  if (marks.some((m) => m === null)) return null;
  const ms = marks as number[];
  const spans: [number, number][] = [];
  for (let k = 0; k + 1 < ms.length; k++) {
    if (!(ms[k + 1] > ms[k])) return null;
    spans.push([ms[k], ms[k + 1]]);
  }
  return spans;
}

// 열 값 보정. 힘 y는 좌투 · 좌타 거울 반전, 에너지 흐름은 W → W/kg
function columnScale(trial: Trial, column: string): number | null {
  let k = 1;
  if (/_force_y_bw$/.test(column) && trial.header.handedness === "L") k = -1;
  if (/_seg_pwr$|_energy_/.test(column)) {
    const kg = trial.header.body_mass_kg;
    if (!(kg > 0)) return null;
    k /= kg;
  }
  return k;
}

// 정렬된 xs에서 x 이하 마지막 위치 (이분 탐색)
function lowerIndex(xs: number[], x: number): number {
  let lo = 0, hi = xs.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (xs[mid] <= x) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

// np.interp와 같은 선형 보간 (범위 밖은 끝 값)
function interp(ts: number[], ys: number[], x: number): number {
  if (x <= ts[0]) return ys[0];
  if (x >= ts[ts.length - 1]) return ys[ys.length - 1];
  const i = lowerIndex(ts, x);
  const t0 = ts[i], t1 = ts[i + 1];
  return t1 === t0 ? ys[i] : ys[i] + ((ys[i + 1] - ys[i]) * (x - t0)) / (t1 - t0);
}

// 시행 곡선 (국면 수 × 101점). 이벤트 없음 · 열 없음이면 null
// 기록 밖 국면과 국면 창 안 유효 값이 90% 미만인 국면은 그 국면만 NaN (curves.py와 같음)
export function trialCurve(
  trial: Trial,
  channel: string,
  motion: MotionType,
  data: { curves: { channels: { code: string }[] } },
): Float64Array | null {
  if (!data.curves.channels.some((c) => c.code === channel)) return null;
  const spans = curveSpans(trial, motion);
  const t = series(trial, "t_ms");
  const y = series(trial, channel);
  const k = columnScale(trial, channel);
  if (!spans || !t || !y || k === null || t.length < 2) return null;

  const ts: number[] = [], ys: number[] = [];
  for (let i = 0; i < t.length; i++) {
    if (Number.isFinite(y[i]) && Number.isFinite(t[i])) {
      ts.push(t[i]);
      ys.push(y[i] * k);
    }
  }
  const out = new Float64Array(spans.length * CURVE_POINTS).fill(NaN);
  if (ts.length < 2) return out;
  spans.forEach(([a, b], p) => {
    // 기록 밖으로 걸친 국면은 늘려 그리지 않고 그 국면만 NaN (curves.py resample과 같음)
    if (a < t[0] || b > t[t.length - 1] || b <= a) return;
    let inWin = 0, ok = 0;
    for (let i = 0; i < t.length; i++) {
      if (t[i] >= a && t[i] <= b) {
        inWin++;
        if (Number.isFinite(y[i])) ok++;
      }
    }
    if (inWin < 2 || ok / inWin < MIN_VALID) return;
    for (let j = 0; j < CURVE_POINTS; j++) {
      out[p * CURVE_POINTS + j] = interp(ts, ys, a + ((b - a) * j) / (CURVE_POINTS - 1));
    }
  });
  return out;
}

// 곡선 점 번호 → 시행 시각(ms). 곡선 클릭 → 장면 이동용. 범위 밖 · 이벤트 없음이면 null
export function curveIndexToMs(trial: Trial, idx: number, motion: MotionType): number | null {
  const spans = curveSpans(trial, motion);
  if (!spans || !Number.isInteger(idx) || idx < 0 || idx >= spans.length * CURVE_POINTS) return null;
  const p = Math.floor(idx / CURVE_POINTS);
  const [a, b] = spans[p];
  return a + ((b - a) * (idx - p * CURVE_POINTS)) / (CURVE_POINTS - 1);
}

// 시행 시각(ms) → 가장 가까운 곡선 점 번호. 경계 시각은 앞 국면 100번. 곡선 범위 밖이면 null
export function curveMsToIndex(trial: Trial, ms: number, motion: MotionType): number | null {
  const spans = curveSpans(trial, motion);
  if (!spans || !Number.isFinite(ms)) return null;
  const p = spans.findIndex(([a, b]) => ms >= a && ms <= b);
  if (p < 0) return null;
  const [a, b] = spans[p];
  return p * CURVE_POINTS + Math.round(((ms - a) / (b - a)) * (CURVE_POINTS - 1));
}
