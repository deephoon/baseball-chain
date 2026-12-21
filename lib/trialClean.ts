// 3D 모형 구동용 시각화용 보정. 원본 기록(지표 · 그래프 계산)은 그대로 두고 복사본의 위치 열만 고침
// 근거: 운영 기록 1,088건 전수 점검(관절 결측 7건 · 마커 묶음 거리 이상 · 팔다리 길이 이상, 끝 구간 위주)
// 1) 마커 묶음 검사: 같은 뼈 위 마커 사이 거리가 기록 중앙값에서 25% 넘게 벗어난 프레임은 묶음 전체 결측 처리
// 2) 결측 메우기: 관절 중심은 안쪽 구간 선형 보간 · 양 끝은 가장 가까운 값 유지(관절은 대신할 추정 규칙이 없음)
//    마커는 100 ms(36프레임) 이하만 메움. 더 길면 결측으로 두어 rig의 마커 없는 추정 규칙을 씀
// 3) 팔다리 길이 보정: 허벅지 · 정강이(위팔 · 아래팔) 길이가 기록 중앙값에서 12% 넘게 벗어나면
//    무릎(팔꿈치)을 두 뼈 길이에 맞는 자리로 옮김. 25%에서 완전 적용, 그 사이는 부드럽게 섞음

import type { Trial } from "./trial";

type V3 = [number, number, number];

// 360 Hz 기준 100 ms
export const MARKER_MAX_GAP = 36;
export const RIGID_TOL = 0.25;
export const LIMB_TOL_START = 0.12;
export const LIMB_TOL_FULL = 0.25;

// 한 강체(뼈)에 붙은 마커 묶음. 묶음 안 거리는 동작 중 거의 변하지 않음
export const RIGID_GROUPS: string[][] = [
  ["LFHD", "RFHD", "LBHD", "RBHD"],
  ["LASI", "RASI", "LPSI", "RPSI"],
  ["LHEE", "LTOE"],
  ["RHEE", "RTOE"],
  ["LWRA", "LWRB"],
  ["RWRA", "RWRB"],
  ["LANK", "LMANK"],
  ["RANK", "RMANK"],
];

const finite3 = (d: ArrayLike<number>, o: number) =>
  Number.isFinite(d[o]) && Number.isFinite(d[o + 1]) && Number.isFinite(d[o + 2]);

// 세 값(x, y, z) 열 하나의 결측 메우기. 안쪽 구간은 선형 보간, 양 끝은 가장 가까운 값 유지
// maxGap보다 긴 구간은 건드리지 않음. 유효 프레임이 하나도 없으면 그대로 둠
export function fillGaps(data: Float32Array, width: number, frames: number, col: number, maxGap = Infinity) {
  let prev = -1;
  for (let f = 0; f <= frames; f++) {
    const ok = f < frames && finite3(data, f * width + col);
    if (f < frames && !ok) continue;
    // [prev+1, f-1] 구간이 결측
    const gap = f - prev - 1;
    if (gap > 0 && gap <= maxGap && (prev >= 0 || f < frames)) {
      for (let g = prev + 1; g < f; g++) {
        for (let k = 0; k < 3; k++) {
          const a = prev >= 0 ? data[prev * width + col + k] : NaN;
          const b = f < frames ? data[f * width + col + k] : NaN;
          const t = (g - prev) / (f - prev);
          data[g * width + col + k] = prev < 0 ? b : f >= frames ? a : a + (b - a) * t;
        }
      }
    }
    prev = f;
  }
}

const dist = (d: ArrayLike<number>, a: number, b: number) =>
  Math.hypot(d[a] - d[b], d[a + 1] - d[b + 1], d[a + 2] - d[b + 2]);

function median(xs: number[]): number {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  return s[s.length >> 1];
}

// 마커 묶음 거리 이상 프레임 표시(1 = 이상). 짝마다 기록 중앙값 대비 tol 넘게 벗어나면 이상
export function rigidOutliers(data: Float32Array, width: number, frames: number, cols: number[], tol = RIGID_TOL): Uint8Array {
  const bad = new Uint8Array(frames);
  for (let i = 0; i < cols.length; i++) {
    for (let j = i + 1; j < cols.length; j++) {
      const L: number[] = [];
      for (let f = 0; f < frames; f++) {
        const a = f * width + cols[i], b = f * width + cols[j];
        if (finite3(data, a) && finite3(data, b)) L.push(dist(data, a, b));
      }
      const med = median(L);
      if (!(med > 1e-3)) continue;
      for (let f = 0; f < frames; f++) {
        const a = f * width + cols[i], b = f * width + cols[j];
        if (!finite3(data, a) || !finite3(data, b)) continue;
        if (Math.abs(dist(data, a, b) / med - 1) > tol) bad[f] = 1;
      }
    }
  }
  return bad;
}

// 두 뼈 길이(l1: 뿌리–가운데, l2: 가운데–끝)를 맞춘 가운데 관절 자리. 굽는 방향은 측정한 가운데 관절 쪽
// 뿌리–끝 거리가 두 뼈 길이 합 이상이면 곧게 펴고 남는 길이를 두 뼈 길이 비율로 나눔(한 뼈만 늘어나지 않게)
export function twoBoneMid(root: V3, end: V3, mid: V3, l1: number, l2: number): V3 {
  const u: V3 = [end[0] - root[0], end[1] - root[1], end[2] - root[2]];
  const d0 = Math.hypot(u[0], u[1], u[2]);
  if (d0 < 1e-6) return mid;
  const n0: V3 = [u[0] / d0, u[1] / d0, u[2] / d0];
  if (d0 >= l1 + l2) {
    const k = (d0 * l1) / (l1 + l2);
    return [root[0] + n0[0] * k, root[1] + n0[1] * k, root[2] + n0[2] * k];
  }
  const d = Math.min(l1 + l2 - 1e-6, Math.max(Math.abs(l1 - l2) + 1e-6, d0));
  const x = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
  const m: V3 = [mid[0] - root[0], mid[1] - root[1], mid[2] - root[2]];
  const along = m[0] * n0[0] + m[1] * n0[1] + m[2] * n0[2];
  const p: V3 = [m[0] - n0[0] * along, m[1] - n0[1] * along, m[2] - n0[2] * along];
  const pl = Math.hypot(p[0], p[1], p[2]);
  // 굽는 방향을 알 수 없으면(일직선) 측정 위치 유지
  if (pl < 1e-6 && h > 1e-4) return mid;
  const b: V3 = pl < 1e-6 ? [0, 0, 0] : [p[0] / pl, p[1] / pl, p[2] / pl];
  return [root[0] + n0[0] * x + b[0] * h, root[1] + n0[1] * x + b[1] * h, root[2] + n0[2] * x + b[2] * h];
}

// 길이 벗어남 정도 → 보정 비율(0~1). 12% 이하 0, 25% 이상 1, 사이는 smoothstep
export function limbBlend(dev: number, start = LIMB_TOL_START, full = LIMB_TOL_FULL): number {
  const t = Math.min(1, Math.max(0, (dev - start) / (full - start)));
  return t * t * (3 - 2 * t);
}

// 팔다리 길이 보정: 가운데 관절(무릎 · 팔꿈치)만 옮김. 뿌리와 끝(엉덩 · 발목, 어깨 · 손목)은 측정값 유지
export function fixLimb(data: Float32Array, width: number, frames: number, root: number, mid: number, end: number) {
  const L1: number[] = [], L2: number[] = [];
  for (let f = 0; f < frames; f++) {
    const o = f * width;
    if (!finite3(data, o + root) || !finite3(data, o + mid) || !finite3(data, o + end)) continue;
    L1.push(dist(data, o + root, o + mid));
    L2.push(dist(data, o + mid, o + end));
  }
  const l1 = median(L1), l2 = median(L2);
  if (!(l1 > 1e-3 && l2 > 1e-3)) return;
  const get = (o: number): V3 => [data[o], data[o + 1], data[o + 2]];
  for (let f = 0; f < frames; f++) {
    const o = f * width;
    if (!finite3(data, o + root) || !finite3(data, o + mid) || !finite3(data, o + end)) continue;
    const dev = Math.max(Math.abs(dist(data, o + root, o + mid) / l1 - 1), Math.abs(dist(data, o + mid, o + end) / l2 - 1));
    const w = limbBlend(dev);
    if (w <= 0) continue;
    const m = get(o + mid);
    const t = twoBoneMid(get(o + root), get(o + end), m, l1, l2);
    for (let k = 0; k < 3; k++) data[o + mid + k] = m[k] + (t[k] - m[k]) * w;
  }
}

// 3D 장면용 기록 복사본. header · col은 그대로, data만 위치 열을 고친 새 배열
export function visualTrial(trial: Trial): Trial {
  const { header } = trial;
  const width = header.columns.length;
  const frames = header.frames;
  const data = Float32Array.from(trial.data);
  const colOf = (base: string) => trial.col(`${base}_x`);

  // 1) 마커 묶음 검사 → 이상 프레임은 묶음 전체 결측
  const markers = new Set(header.markers ?? []);
  for (const group of RIGID_GROUPS) {
    const cols = group.filter((m) => markers.has(m)).map((m) => colOf(`mk_${m}`)).filter((c) => c >= 0);
    if (cols.length < 2) continue;
    const bad = rigidOutliers(data, width, frames, cols);
    for (let f = 0; f < frames; f++) {
      if (!bad[f]) continue;
      for (const c of cols) data.fill(NaN, f * width + c, f * width + c + 3);
    }
  }

  // 2) 결측 메우기
  for (const m of markers) {
    const c = colOf(`mk_${m}`);
    if (c >= 0) fillGaps(data, width, frames, c, MARKER_MAX_GAP);
  }
  for (const base of new Set(Object.values(header.joints))) {
    const c = colOf(base);
    if (c >= 0) fillGaps(data, width, frames, c);
  }

  // 3) 팔다리 길이 보정
  const J = (key: string) => (header.joints[key] ? colOf(header.joints[key]) : -1);
  for (const side of ["lead", "rear", "throw", "glove"]) {
    for (const [a, b, c] of [["hip", "knee", "ankle"], ["shoulder", "elbow", "wrist"]]) {
      const r = J(`${side}_${a}`), m = J(`${side}_${b}`), e = J(`${side}_${c}`);
      if (r >= 0 && m >= 0 && e >= 0) fixLimb(data, width, frames, r, m, e);
    }
  }

  return { ...trial, data };
}
