// 운동 사슬(kinematic sequence) 계산입니다. 폰 영상과 프로 모션캡처에 같은 코드를 씁니다.
// 같은 계산을 양쪽에 적용해야 비교가 공정합니다. 프로 기준표(public/data/chain-ref.json)도
// scripts/chain-ref.ts가 이 파일로 만듭니다.
//
// 입력 좌표계: y가 위쪽인 3D 좌표(m)입니다. 결측은 NaN입니다.
// 계산하는 값: 회전 순서와 타이밍(ms), 골반-어깨 분리각(도), 앞무릎 각도(도).
// 계산하지 않는 값: 힘의 크기(N, W). 영상으로는 측정할 수 없습니다.

export type Vec3Series = Float64Array; // 길이 = 3 × 프레임 수, [x0,y0,z0,x1,...]

export type ChainInput = {
  hz: number; // 균일한 샘플링 속도(실제 시간 기준)
  leadHip: Vec3Series;
  rearHip: Vec3Series;
  leadShoulder: Vec3Series;
  rearShoulder: Vec3Series;
  armShoulder: Vec3Series; // 타격: 앞팔 어깨, 투구: 던지는 팔 어깨
  armElbow: Vec3Series;
  armWrist: Vec3Series; // 손 속도로 씁니다
  leadKnee: Vec3Series;
  leadAnkle: Vec3Series;
  // 팔 지표: 투구는 팔꿈치 펴짐 속도, 타격은 앞팔 위팔의 회전 속도입니다.
  armMode: "elbowExtension" | "upperArm";
  // 카메라 화면과 나란한 수평 방향(x, z 단위 벡터)입니다. 폰 영상은 [1, 0](화면 가로)입니다.
  // 없으면 앞발이 나간 방향(투수 쪽)으로 계산합니다. 측면 촬영이면 두 값이 같습니다.
  planeAxis?: [number, number];
  // 바닥 기준 앞발목 높이(m)입니다. 폰 영상의 3D 좌표는 골반 중심 기준이라 높이를 따로 줍니다.
  // 없으면 leadAnkle의 y를 씁니다(모션캡처).
  leadAnkleHeight?: Float64Array;
  // 수평면 회전각(rad)을 따로 줄 때 씁니다. 폰 영상은 깊이 잡음 때문에 화면상 폭으로 구합니다.
  pelvisYaw?: Float64Array;
  torsoYaw?: Float64Array;
};

export type ChainKey = "pelvis" | "torso" | "arm" | "hand";
export const CHAIN_KEYS: ChainKey[] = ["pelvis", "torso", "arm", "hand"];

export type ChainResult = {
  frames: number;
  hz: number;
  cutoffHz: number;
  eventIdx: number; // 손 속도 최고점(임팩트·릴리스 추정)
  footIdx: number | null; // 앞발 착지 추정
  footMs: number | null; // 이벤트 기준 시각(음수)
  // 이벤트 기준 시각. ambiguous = 30 ms 넘게 떨어진 곳에 최고값의 85% 넘는 봉우리가 또 있음(판정 불안정)
  peaks: Record<ChainKey, { ms: number; value: number; ambiguous: boolean }>;
  // 창 시작 방향에서 45° 돈 시각(이벤트 기준 ms). 각속도 최고점보다 잡음에 강합니다.
  // 검증 영상에서 골반은 모션캡처와 25 ms 안으로 맞았습니다. 몸통은 맞지 않았습니다(어깨가 골반을 따라가는 경향).
  turn: { pelvis: number; torso: number };
  order: ChainKey[]; // 최고점이 빠른 순서
  inOrder: boolean;
  gaps: { torsoPelvis: number; armTorso: number; handArm: number };
  sepMaxDeg: number; // 골반-어깨 최대 분리각
  sepFootDeg: number | null; // 앞발 착지 순간의 분리각
  kneeFootDeg: number | null; // 착지 순간 앞무릎 각도(180 = 완전히 폄)
  kneeEventDeg: number; // 이벤트 순간 앞무릎 각도
  // 그래프용: 이벤트 기준 시각(ms)과 0~1로 정규화한 곡선
  curve: { ms: number[]; values: Record<ChainKey, number[]> };
};

// ---------- 신호 처리 ----------

function fillGaps(x: Float64Array): Float64Array {
  const out = Float64Array.from(x);
  const n = out.length;
  let last = -1;
  for (let i = 0; i < n; i++) {
    if (Number.isFinite(out[i])) {
      if (last >= 0 && i - last > 1) {
        for (let k = last + 1; k < i; k++) out[k] = out[last] + ((out[i] - out[last]) * (k - last)) / (i - last);
      } else if (last < 0) {
        for (let k = 0; k < i; k++) out[k] = out[i];
      }
      last = i;
    }
  }
  if (last < 0) return out.fill(0);
  for (let k = last + 1; k < n; k++) out[k] = out[last];
  return out;
}

function biquad(x: Float64Array, b: number[], a: number[]): Float64Array {
  const y = new Float64Array(x.length);
  let x1 = x[0], x2 = x[0], y1 = x[0], y2 = x[0];
  for (let i = 0; i < x.length; i++) {
    const v = b[0] * x[i] + b[1] * x1 + b[2] * x2 - a[0] * y1 - a[1] * y2;
    x2 = x1; x1 = x[i]; y2 = y1; y1 = v;
    y[i] = v;
  }
  return y;
}

// 2차 Butterworth 저역 통과 필터를 앞뒤로 한 번씩 적용합니다(위상 지연 0).
export function lowpass(x: Float64Array, cutoffHz: number, hz: number): Float64Array {
  const n = x.length;
  if (n < 4) return Float64Array.from(x);
  const K = Math.tan((Math.PI * cutoffHz) / hz);
  const norm = 1 / (1 + Math.SQRT2 * K + K * K);
  const b0 = K * K * norm;
  const b = [b0, 2 * b0, b0];
  const a = [2 * (K * K - 1) * norm, (1 - Math.SQRT2 * K + K * K) * norm];
  // 양 끝을 반사해서 붙입니다. 끝부분 왜곡을 줄입니다.
  const pad = Math.min(n - 1, Math.round(hz / cutoffHz) * 3);
  const ext = new Float64Array(n + 2 * pad);
  for (let i = 0; i < pad; i++) ext[i] = 2 * x[0] - x[pad - i];
  ext.set(x, pad);
  for (let i = 0; i < pad; i++) ext[pad + n + i] = 2 * x[n - 1] - x[n - 2 - i];
  const f = biquad(ext, b, a).reverse();
  const g = biquad(f, b, a).reverse();
  return g.subarray(pad, pad + n);
}

// Hampel 필터: 주변 값의 중앙값에서 크게 벗어난 점(관절이 순간적으로 튀거나 좌우가 바뀐 프레임)을
// 결측으로 바꿉니다. 이후 fillGaps가 앞뒤 값으로 채웁니다.
export function hampel(x: Float64Array, half: number, minAbs: number): Float64Array {
  const n = x.length;
  const out = Float64Array.from(x);
  const win: number[] = [];
  for (let i = 0; i < n; i++) {
    if (!Number.isFinite(x[i])) continue;
    win.length = 0;
    for (let k = Math.max(0, i - half); k <= Math.min(n - 1, i + half); k++) if (Number.isFinite(x[k])) win.push(x[k]);
    if (win.length < 3) continue;
    win.sort((a, b) => a - b);
    const med = win[win.length >> 1];
    const dev = win.map((v) => Math.abs(v - med)).sort((a, b) => a - b);
    const mad = 1.4826 * dev[dev.length >> 1];
    if (Math.abs(x[i] - med) > Math.max(3 * mad, minAbs)) out[i] = NaN;
  }
  return out;
}

function smooth3(v: Vec3Series, cutoffHz: number, hz: number): Vec3Series {
  const n = v.length / 3;
  const out = new Float64Array(v.length);
  const half = Math.max(2, Math.round(hz * 0.025));
  for (let d = 0; d < 3; d++) {
    const c = new Float64Array(n);
    for (let i = 0; i < n; i++) c[i] = v[i * 3 + d];
    const f = lowpass(fillGaps(hampel(c, half, 0.04)), cutoffHz, hz);
    for (let i = 0; i < n; i++) out[i * 3 + d] = f[i];
  }
  return out;
}

function deriv(x: Float64Array, hz: number): Float64Array {
  const n = x.length;
  const d = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const a = x[Math.max(0, i - 1)];
    const b = x[Math.min(n - 1, i + 1)];
    const span = Math.min(n - 1, i + 1) - Math.max(0, i - 1);
    d[i] = span > 0 ? ((b - a) * hz) / span : 0;
  }
  return d;
}

function unwrap(a: Float64Array): Float64Array {
  const out = Float64Array.from(a);
  for (let i = 1; i < out.length; i++) {
    let d = out[i] - out[i - 1];
    while (d > Math.PI) { out[i] -= 2 * Math.PI; d -= 2 * Math.PI; }
    while (d < -Math.PI) { out[i] += 2 * Math.PI; d += 2 * Math.PI; }
  }
  return out;
}

export const wrapPi = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
export const DEG = 180 / Math.PI;

// 수평면(x-z)에서 본 선분의 방향각입니다. 골반선과 어깨선의 회전을 구합니다.
function yaw(from: Vec3Series, to: Vec3Series): Float64Array {
  const n = from.length / 3;
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    out[i] = Math.atan2(to[i * 3 + 2] - from[i * 3 + 2], to[i * 3] - from[i * 3]);
  }
  return unwrap(out);
}

// 선분 방향의 3D 각속도(도/s)입니다. 위팔의 회전 속도로 씁니다.
function segmentAngularSpeed(from: Vec3Series, to: Vec3Series, hz: number): Float64Array {
  const n = from.length / 3;
  const u = new Float64Array(n * 3);
  for (let i = 0; i < n; i++) {
    const dx = to[i * 3] - from[i * 3], dy = to[i * 3 + 1] - from[i * 3 + 1], dz = to[i * 3 + 2] - from[i * 3 + 2];
    const l = Math.hypot(dx, dy, dz) || 1;
    u[i * 3] = dx / l; u[i * 3 + 1] = dy / l; u[i * 3 + 2] = dz / l;
  }
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
    const dot = u[a * 3] * u[b * 3] + u[a * 3 + 1] * u[b * 3 + 1] + u[a * 3 + 2] * u[b * 3 + 2];
    out[i] = b > a ? (Math.acos(Math.min(1, Math.max(-1, dot))) * hz * DEG) / (b - a) : 0;
  }
  return out;
}

// 팔꿈치 각도가 펴지는 속도(도/s)입니다. 굽혀지는 쪽은 0으로 둡니다.
function elbowExtension(sh: Vec3Series, el: Vec3Series, wr: Vec3Series, hz: number): Float64Array {
  const n = sh.length / 3;
  const ang = new Float64Array(n);
  for (let i = 0; i < n; i++) ang[i] = angleAt(sh, el, wr, i);
  return deriv(ang, hz).map((v) => Math.max(0, v));
}

function relativeTo(p: Vec3Series, a: Vec3Series, b: Vec3Series): Vec3Series {
  const out = new Float64Array(p.length);
  for (let i = 0; i < p.length; i++) out[i] = p[i] - (a[i] + b[i]) / 2;
  return out;
}

// 앞발 이동 방향(수평)입니다. 처음 위치 → 마지막 위치.
function strideAxis(ankle: Vec3Series): [number, number] {
  const n = ankle.length / 3;
  const a = Math.floor(n * 0.05), b = n - 1;
  const dx = ankle[b * 3] - ankle[a * 3], dz = ankle[b * 3 + 2] - ankle[a * 3 + 2];
  const l = Math.hypot(dx, dz);
  return l > 1e-6 ? [dx / l, dz / l] : [1, 0];
}

// (수평 축, 위쪽) 평면으로 투영합니다. 결과의 z는 0입니다.
function project(p: Vec3Series, axis: [number, number]): Vec3Series {
  const out = new Float64Array(p.length);
  for (let i = 0; i < p.length; i += 3) {
    out[i] = p[i] * axis[0] + p[i + 2] * axis[1];
    out[i + 1] = p[i + 1];
  }
  return out;
}

function speed(p: Vec3Series, hz: number): Float64Array {
  const n = p.length / 3;
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
    const d = Math.hypot(p[b * 3] - p[a * 3], p[b * 3 + 1] - p[a * 3 + 1], p[b * 3 + 2] - p[a * 3 + 2]);
    out[i] = b > a ? (d * hz) / (b - a) : 0;
  }
  return out;
}

function angleAt(a: Vec3Series, b: Vec3Series, c: Vec3Series, i: number): number {
  const ux = a[i * 3] - b[i * 3], uy = a[i * 3 + 1] - b[i * 3 + 1], uz = a[i * 3 + 2] - b[i * 3 + 2];
  const vx = c[i * 3] - b[i * 3], vy = c[i * 3 + 1] - b[i * 3 + 1], vz = c[i * 3 + 2] - b[i * 3 + 2];
  const d = (ux * vx + uy * vy + uz * vz) / ((Math.hypot(ux, uy, uz) * Math.hypot(vx, vy, vz)) || 1);
  return Math.acos(Math.min(1, Math.max(-1, d))) * DEG;
}

// 가장 높은 봉우리에서 gap 프레임 넘게 떨어진 곳에 85% 넘는 다른 봉우리가 있는지 봅니다.
function hasRival(x: Float64Array, from: number, to: number, best: number, gap: number): boolean {
  const a = Math.max(1, from), b = Math.min(x.length - 2, to);
  for (let i = a; i <= b; i++) {
    if (Math.abs(i - best) <= gap) continue;
    if (x[i] >= x[i - 1] && x[i] >= x[i + 1] && x[i] >= 0.85 * x[best]) return true;
  }
  return false;
}

function argmax(x: Float64Array, from: number, to: number): number {
  let best = Math.max(0, from);
  for (let i = Math.max(0, from); i <= Math.min(x.length - 1, to); i++) if (x[i] > x[best]) best = i;
  return best;
}

// ---------- 이벤트와 지표 ----------

// 기본 필터 차단 주파수입니다. 30fps 영상은 나이퀴스트 한계 때문에 더 낮춥니다.
export function defaultCutoff(hz: number): number {
  return Math.min(15, hz * 0.35);
}

// 이벤트 뒤에 최고점을 찾는 구간(ms)입니다. 타격은 손 속도 최고점이 실제 임팩트보다
// 약 70 ms 빠르므로(프로 데이터 기준) 더 길게 봅니다.
export const POST_EVENT_MS = { pitch: 40, swing: 150 } as const;

export function computeChain(
  input: ChainInput,
  // curveHz: 그래프 곡선 표본 간격(기본 120 Hz). 동작 비교 회전 속도 그래프는 측정 속도 그대로(360 Hz) 씀
  opts: { cutoffHz?: number; eventHintIdx?: number; footHintIdx?: number | null; postEventMs?: number; curveHz?: number } = {},
): ChainResult {
  const { hz } = input;
  const n = input.leadHip.length / 3;
  const fc = opts.cutoffHz ?? defaultCutoff(hz);
  const s = (v: Vec3Series) => smooth3(v, fc, hz);
  const lh = s(input.leadHip), rh = s(input.rearHip);
  const ls = s(input.leadShoulder), rs = s(input.rearShoulder);
  const as = s(input.armShoulder), ae = s(input.armElbow), aw = s(input.armWrist);
  const lk = s(input.leadKnee), la = s(input.leadAnkle);

  const yawOf = (given: Float64Array | undefined, a: Vec3Series, b: Vec3Series) =>
    given ? lowpass(unwrap(fillGaps(given)), fc, hz) : yaw(a, b);
  const pelvisYaw = yawOf(input.pelvisYaw, rh, lh);
  const torsoYaw = yawOf(input.torsoYaw, rs, ls);
  const abs = (x: Float64Array) => x.map(Math.abs);
  const sig: Record<ChainKey, Float64Array> = {
    pelvis: abs(deriv(pelvisYaw, hz)).map((v) => v * DEG),
    torso: abs(deriv(torsoYaw, hz)).map((v) => v * DEG),
    arm: input.armMode === "elbowExtension" ? elbowExtension(as, ae, aw, hz) : segmentAngularSpeed(as, ae, hz),
    // 손 속도는 골반 중심 기준입니다. MediaPipe 3D 좌표가 골반 중심 기준이라 프로도 똑같이 맞춥니다.
    // 손 속도: 골반 중심 기준, 카메라 화면 평면에 투영합니다. 단일 영상의 깊이(z)는 잡음이 커서 뺍니다.
    hand: speed(project(relativeTo(aw, lh, rh), input.planeAxis ?? strideAxis(la)), hz),
  };
  const ms = (i: number) => (i * 1000) / hz;

  // 1) 임팩트·릴리스: 손 속도 최고점입니다. 사용자가 고친 값이 있으면 그 값을 씁니다.
  const eventIdx = opts.eventHintIdx ?? argmax(sig.hand, 0, n - 1);

  // 2) 앞발 착지: 이벤트 전 600 ms 안에서 발목이 바닥 높이에 처음 닿은 순간입니다.
  const w0 = Math.max(0, eventIdx - Math.round(0.6 * hz));
  const footY = input.leadAnkleHeight
    ? lowpass(fillGaps(hampel(input.leadAnkleHeight, Math.max(2, Math.round(hz * 0.025)), 0.04)), fc, hz)
    : Float64Array.from({ length: n }, (_, i) => la[i * 3 + 1]);
  let ground = Infinity, top = -Infinity;
  for (let i = w0; i <= eventIdx; i++) {
    const y = footY[i];
    ground = Math.min(ground, y);
    top = Math.max(top, y);
  }
  const thr = ground + Math.max(0.02, 0.12 * (top - ground));
  let footIdx: number | null = null;
  if (opts.footHintIdx !== undefined && opts.footHintIdx !== null) {
    footIdx = opts.footHintIdx;
  } else if (top - ground > 0.03) {
    let i = eventIdx;
    while (i > w0 && footY[i - 1] < thr) i--;
    footIdx = i > w0 ? i : null;
  }

  // 3) 각 분절의 최고점: 착지 150 ms 전 ~ 이벤트 직후입니다(팔로스루 제외).
  const start = footIdx !== null ? footIdx - Math.round(0.15 * hz) : eventIdx - Math.round(0.5 * hz);
  const end = eventIdx + Math.round(((opts.postEventMs ?? 40) / 1000) * hz);
  const peaks = {} as ChainResult["peaks"];
  for (const k of CHAIN_KEYS) {
    const i = k === "hand" ? eventIdx : argmax(sig[k], start, end);
    peaks[k] = { ms: ms(i) - ms(eventIdx), value: sig[k][i], ambiguous: k !== "hand" && hasRival(sig[k], start, end, i, Math.round(0.03 * hz)) };
  }
  // 창 시작 방향에서 TURN_DEG만큼 돈 첫 시각입니다(회전 방향은 창 끝 값으로 정합니다).
  const TURN_DEG = 45;
  const turnOf = (y: Float64Array) => {
    const a = Math.max(0, start), b = Math.min(n - 1, end);
    const dir = Math.sign(y[b] - y[a]) || 1;
    const target = (TURN_DEG / DEG) * dir;
    for (let i = a + 1; i <= b; i++) {
      const d0 = (y[i - 1] - y[a]) * dir, d1 = (y[i] - y[a]) * dir;
      if (d1 >= Math.abs(target) && d0 < Math.abs(target)) {
        const f = d1 === d0 ? 0 : (Math.abs(target) - d0) / (d1 - d0);
        return ms(i - 1 + f) - ms(eventIdx);
      }
    }
    return NaN;
  };
  const turn = { pelvis: turnOf(pelvisYaw), torso: turnOf(torsoYaw) };
  const order = [...CHAIN_KEYS].sort((a, b) => peaks[a].ms - peaks[b].ms);
  // 순서 판정은 골반 → 몸통 → 팔만 봅니다. 손은 시간 기준점(0 ms)입니다.
  const inOrder = peaks.pelvis.ms <= peaks.torso.ms && peaks.torso.ms <= peaks.arm.ms;

  // 4) 골반-어깨 분리각(수평면 투영)과 앞무릎 각도입니다.
  let sepMax = 0;
  for (let i = Math.max(0, start); i <= eventIdx; i++) {
    sepMax = Math.max(sepMax, Math.abs(wrapPi(pelvisYaw[i] - torsoYaw[i])) * DEG);
  }
  const sepFoot = footIdx !== null ? Math.abs(wrapPi(pelvisYaw[footIdx] - torsoYaw[footIdx])) * DEG : null;
  const kneeFoot = footIdx !== null ? angleAt(lh, lk, la, footIdx) : null;
  const kneeEvent = angleAt(lh, lk, la, eventIdx);

  // 5) 그래프: 이벤트 -400 ~ +100 ms, 각 곡선을 구간 최대값으로 나눕니다.
  const g0 = Math.max(0, eventIdx - Math.round(0.4 * hz));
  const g1 = Math.min(n - 1, eventIdx + Math.round(Math.max(0.1, (opts.postEventMs ?? 40) / 1000) * hz));
  const step = Math.max(1, Math.round(hz / (opts.curveHz ?? 120)));
  const curve: ChainResult["curve"] = { ms: [], values: { pelvis: [], torso: [], arm: [], hand: [] } };
  const maxOf = (k: ChainKey) => {
    let m = 1e-9;
    for (let i = g0; i <= g1; i++) m = Math.max(m, sig[k][i]);
    return m;
  };
  const mx = Object.fromEntries(CHAIN_KEYS.map((k) => [k, maxOf(k)])) as Record<ChainKey, number>;
  for (let i = g0; i <= g1; i += step) {
    curve.ms.push(Math.round(ms(i) - ms(eventIdx)));
    for (const k of CHAIN_KEYS) curve.values[k].push(+(sig[k][i] / mx[k]).toFixed(3));
  }

  return {
    frames: n,
    hz,
    cutoffHz: fc,
    eventIdx,
    footIdx,
    footMs: footIdx !== null ? ms(footIdx) - ms(eventIdx) : null,
    peaks,
    turn,
    order,
    inOrder,
    gaps: {
      torsoPelvis: peaks.torso.ms - peaks.pelvis.ms,
      armTorso: peaks.arm.ms - peaks.torso.ms,
      handArm: peaks.hand.ms - peaks.arm.ms,
    },
    sepMaxDeg: sepMax,
    sepFootDeg: sepFoot,
    kneeFootDeg: kneeFoot,
    kneeEventDeg: kneeEvent,
    curve,
  };
}

// ---------- 모션캡처 기록 입력 ----------

// 기록 파일 헤더 중 계산에 필요한 부분
export type TrialLike = {
  columns: string[];
  frames: number;
  sample_hz: number;
  joints: Record<string, string>;
};

// 관절 좌표 열 추출. 원본 z 위쪽 → y 위쪽 변환 (x, y, z) → (x, z, -y)
function trialJoint(h: TrialLike, data: Float32Array, name: string): Float64Array {
  const base = h.joints[name];
  const w = h.columns.length;
  const ix = base ? h.columns.indexOf(`${base}_x`) : -1;
  const out = new Float64Array(h.frames * 3).fill(NaN);
  if (ix < 0) return out;
  for (let f = 0; f < h.frames; f++) {
    out[f * 3] = data[f * w + ix];
    out[f * 3 + 1] = data[f * w + ix + 2];
    out[f * 3 + 2] = -data[f * w + ix + 1];
  }
  return out;
}

// 모션캡처 기록 → 계산 입력. 기준표(chain-ref.json)와 기록 화면이 같은 입력 사용
export function inputFromTrial(h: TrialLike, data: Float32Array, motion: "pitch" | "swing"): ChainInput {
  const j = (n: string) => trialJoint(h, data, n);
  const arm = motion === "pitch" ? "throw" : "lead";
  return {
    hz: h.sample_hz,
    leadHip: j("lead_hip"),
    rearHip: j("rear_hip"),
    leadShoulder: j(motion === "pitch" ? "glove_shoulder" : "lead_shoulder"),
    rearShoulder: j(motion === "pitch" ? "throw_shoulder" : "rear_shoulder"),
    armShoulder: j(`${arm}_shoulder`),
    armElbow: j(`${arm}_elbow`),
    armWrist: j(`${arm}_wrist`),
    leadKnee: j("lead_knee"),
    leadAnkle: j("lead_ankle"),
    armMode: motion === "pitch" ? "elbowExtension" : "upperArm",
  };
}

// ---------- 프로 기준표 ----------

export type RefRow = {
  id: string;
  mph: number | null;
  level: string | null;
  hand: "L" | "R" | null;
  pelvis: number; torso: number; arm: number; // 이벤트 기준 최고점 시각(ms)
  tp: number; at: number; ha: number; // 분절 사이 간격(ms)
  inOrder: boolean;
  sepMax: number;
  sepFoot: number | null;
  kneeFoot: number | null;
  kneeEvent: number;
  footMs: number | null;
  pelvisTurn: number | null; // 골반 45° 회전 시각(이벤트 기준 ms)
  torsoTurn: number | null;
  // 검출기 검증용: 모션캡처의 실제 이벤트와 비교한 오차(ms)
  errEvent: number;
  errFoot: number | null;
};

export type ChainRef = {
  version: 1;
  built: string;
  note: string;
  pitch: RefRow[];
  swing: RefRow[];
};

// 기준표 1회 로드 (기록 화면·영상 분석 공용). 성공한 Promise만 캐시, 실패하면 비워 다시 시도 가능
let refPromise: Promise<ChainRef> | null = null;
export function loadChainRef(): Promise<ChainRef> {
  if (refPromise) return refPromise;
  const p = fetch("/data/chain-ref.json").then((r) => {
    if (!r.ok) throw new Error("측정 선수 기준표를 불러오지 못했어요.");
    return r.json() as Promise<ChainRef>;
  });
  refPromise = p;
  p.catch(() => {
    if (refPromise === p) refPromise = null;
  });
  return p;
}

export function percentileOf(values: number[], v: number): number {
  const xs = values.filter(Number.isFinite);
  if (!xs.length) return NaN;
  const below = xs.filter((x) => x < v).length;
  const equal = xs.filter((x) => x === v).length;
  return ((below + equal / 2) / xs.length) * 100;
}

export function quantile(values: number[], q: number): number {
  const xs = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!xs.length) return NaN;
  const p = (xs.length - 1) * q;
  const lo = Math.floor(p), hi = Math.ceil(p);
  return xs[lo] + (xs[hi] - xs[lo]) * (p - lo);
}

// 타이밍이 가장 비슷한 프로 시행을 찾습니다. 영상으로 검증된 값만 씁니다:
// 앞발 착지 → 손 최고 속도, (타격만) 앞발 착지 → 골반 45° 회전. 표준화한 거리로 잽니다.
export function nearestTrials(rows: RefRow[], r: ChainResult, k = 3, usePelvis = true): RefRow[] {
  if (r.footMs === null) return [];
  const feat = (foot: number | null, pelvis: number | null) =>
    foot === null ? null : usePelvis ? (pelvis === null ? null : [-foot, pelvis - foot]) : [-foot];
  const me = feat(r.footMs, Number.isFinite(r.turn.pelvis) ? r.turn.pelvis : null);
  if (!me) return [];
  const cand = rows.flatMap((row) => {
    const f = feat(row.footMs, row.pelvisTurn);
    return f ? [{ row, f }] : [];
  });
  const sd = me.map((_, j) => {
    const v = cand.map((c) => c.f[j]);
    const m = v.reduce((a, b) => a + b, 0) / (v.length || 1);
    return Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / (v.length || 1)) || 1;
  });
  return cand
    .map((c) => ({ row: c.row, d: c.f.reduce((s, x, j) => s + ((x - me[j]) / sd[j]) ** 2, 0) }))
    .sort((a, b) => a.d - b.d)
    .slice(0, k)
    .map((x) => x.row);
}
