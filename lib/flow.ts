// 힘 전달 흐름(히트맵) 데이터입니다.
// - 분절 열: 그 분절로 에너지가 들어오는 속도(운동 에너지 변화율, dKE/dt의 양수 부분).
//   분절마다 동작 구간 최고값으로 나눕니다. 그래서 "언제 그 분절이 에너지를 받는지"가 보입니다.
// - 관절 열: 투구는 원본이 제공한 관절 에너지 전달량(|stp + jfp|, 계산값)을 씁니다.
//   타격은 관절 전달량이 없습니다. 관절 바로 아래(먼 쪽) 분절의 열을 씁니다(추정).
// - 잔열: 열은 바로 사라지지 않고 τ = 60 ms로 식습니다. 그래서 흐름이 꼬리를 남기며 이동합니다.

import { series, type Trial } from "./trial";

export type FlowJoint = {
  key: string; // trial.header.joints 키(예: throw_shoulder, lead_knee)
  source: "transfer" | "segment";
};

export type FlowField = {
  segs: string[]; // ke_ 분절 이름
  seg: Float32Array; // frames × segs, 0..1
  joints: FlowJoint[];
  joint: Float32Array; // frames × joints, 0..1
  path: string[][]; // 몸 안 흐름선(관절 키 순서: 땅 → 끝). "pelvis_c"는 양쪽 엉덩 관절의 가운데입니다.
  pathHeat: { node: string; seg: string | null }[][]; // 흐름선 마디마다 쓸 분절 열
};

const TAU_MS = 60;

function smooth(src: Float32Array, sigma: number): Float32Array {
  const R = Math.ceil(sigma * 3);
  const w = Array.from({ length: 2 * R + 1 }, (_, k) => Math.exp(-((k - R) ** 2) / (2 * sigma * sigma)));
  const out = new Float32Array(src.length);
  for (let i = 0; i < src.length; i++) {
    let s = 0, ws = 0;
    for (let k = -R; k <= R; k++) {
      const v = src[i + k];
      if (v === undefined || Number.isNaN(v)) continue;
      s += w[k + R] * v;
      ws += w[k + R];
    }
    out[i] = ws ? s / ws : 0;
  }
  return out;
}

// 동작 구간 안의 최고값으로 나누고, 잔열(지수 감쇠)을 더합니다.
function normalizeWithTrail(v: Float32Array, t: Float32Array, start: number, end: number, hz: number): Float32Array {
  let max = 0;
  for (let f = 0; f < v.length; f++) if (t[f] >= start && t[f] <= end && v[f] > max) max = v[f];
  const out = new Float32Array(v.length);
  if (max <= 0) return out;
  const decay = Math.exp(-1000 / (hz * TAU_MS));
  let h = 0;
  for (let f = 0; f < v.length; f++) {
    const x = Math.min(1, Math.max(0, v[f] / max));
    h = Math.max(x, h * decay);
    out[f] = h;
  }
  return out;
}

export function flowField(trial: Trial): FlowField {
  const n = trial.header.frames;
  const hz = trial.header.sample_hz;
  const t = series(trial, "t_ms") ?? new Float32Array(n);
  const ev = Object.values(trial.header.events_ms).filter((v) => v <= 0);
  const start = Math.min(...ev, 0) - 300;
  const end = 120;

  // 분절 열
  const segs = trial.header.columns.filter((c) => c.startsWith("ke_")).map((c) => c.slice(3));
  const seg = new Float32Array(n * segs.length);
  const segIdx = new Map<string, number>();
  segs.forEach((s, j) => {
    segIdx.set(s, j);
    const ke = smooth(series(trial, `ke_${s}`)!, 3);
    const p = new Float32Array(n);
    for (let f = 1; f < n - 1; f++) p[f] = Math.max(0, ((ke[f + 1] - ke[f - 1]) * hz) / 2);
    const h = normalizeWithTrail(p, t, start, end, hz);
    for (let f = 0; f < n; f++) seg[f * segs.length + j] = h[f];
  });

  // 관절 열
  const pitch = trial.motionType === "pitch";
  const arm = pitch ? "throw" : "lead";
  const other = pitch ? "glove" : "rear";
  const joints: FlowJoint[] = [];
  const jointSeries: Float32Array[] = [];
  const pitchTransfer: [string, string][] = [
    ["rear_hip", "rear_hip"],
    ["lead_hip", "lead_hip"],
    ["rear_knee", "rear_knee"],
    ["lead_knee", "lead_knee"],
    ["throw_shoulder", "shoulder"],
    ["throw_elbow", "elbow"],
    ["glove_shoulder", "glove_shoulder"],
    ["glove_elbow", "glove_elbow"],
  ];
  const segOfJoint: [string, string][] = [
    ["thorax_prox", "torso"],
    [`${arm}_wrist`, `hand_${arm}`],
    [`${other}_wrist`, `hand_${other}`],
  ];
  if (pitch && trial.col("shoulder_energy_transfer_stp") >= 0) {
    for (const [key, col] of pitchTransfer) {
      const a = series(trial, `${col}_energy_transfer_stp`), b = series(trial, `${col}_energy_transfer_jfp`);
      if (!a || !b || !trial.header.joints[key]) continue;
      const m = new Float32Array(n);
      for (let f = 0; f < n; f++) m[f] = Math.abs((a[f] || 0) + (b[f] || 0));
      joints.push({ key, source: "transfer" });
      jointSeries.push(normalizeWithTrail(smooth(m, 3), t, start, end, hz));
    }
  } else {
    segOfJoint.push(
      ["lead_hip", "pelvis"], ["rear_hip", "pelvis"],
      ["lead_knee", "shank_lead"], ["rear_knee", "shank_rear"],
      [`${arm}_shoulder`, `upper_arm_${arm}`], [`${arm}_elbow`, `forearm_${arm}`],
      [`${other}_shoulder`, `upper_arm_${other}`], [`${other}_elbow`, `forearm_${other}`],
    );
  }
  for (const [key, s] of segOfJoint) {
    const j = segIdx.get(s);
    if (j === undefined || !trial.header.joints[key]) continue;
    const m = new Float32Array(n);
    for (let f = 0; f < n; f++) m[f] = seg[f * segs.length + j];
    joints.push({ key, source: "segment" });
    jointSeries.push(m);
  }
  const joint = new Float32Array(n * joints.length);
  jointSeries.forEach((s, j) => {
    for (let f = 0; f < n; f++) joint[f * joints.length + j] = s[f];
  });

  // 몸 안 흐름선: 땅(발목) → 무릎 → 엉덩 → 골반 가운데 → 몸통 → 어깨 → 팔꿈치 → 손목 → 손
  const upper = ["pelvis_c", "thorax_prox", "thorax_dist", `${arm}_shoulder`, `${arm}_elbow`, `${arm}_wrist`, `${arm}_hand`];
  const path = [
    ["lead_ankle", "lead_knee", "lead_hip", ...upper],
    ["rear_ankle", "rear_knee", "rear_hip", "pelvis_c"],
  ];
  if (!pitch && trial.header.joints.bat_sweet_spot) path[0].push("bat_sweet_spot");
  // 마디 i → i+1 사이 구간이 쓰는 분절
  const edgeSeg = (a: string, b: string): string | null => {
    const side = a.startsWith("lead") || b.startsWith("lead") ? "lead" : "rear";
    if (a.endsWith("ankle")) return `shank_${side}`;
    if (a.endsWith("knee")) return `thigh_${side}`;
    if (a.endsWith("hip") || a === "pelvis_c") return "pelvis";
    if (a === "thorax_prox" || a === "thorax_dist") return "torso";
    if (a.endsWith("shoulder")) return `upper_arm_${arm}`;
    if (a.endsWith("elbow")) return `forearm_${arm}`;
    if (a.endsWith("wrist") || a.endsWith("hand")) return `hand_${arm}`;
    return null;
  };
  const pathHeat = path.map((p) =>
    p.map((node, i) => {
      const s = i < p.length - 1 ? edgeSeg(node, p[i + 1]) : edgeSeg(p[i - 1], node);
      return { node, seg: s && segIdx.has(s) ? s : null };
    }),
  );
  return { segs, seg, joints, joint, path, pathHeat };
}

// 열(0..1) → 열화상 색(검붉은 바탕 → 크림슨 → 레드 → 오렌지 → 골드 → 흰색 가까운 골드)
// app/globals.css --data-heat와 같은 6단(#120607 #9b1426 #d7192f #f47b2a #f6c445 #fff1c2, 같은 간격)
// 돌려주는 값은 선형 RGB. three.js가 정점 색 · Color 값을 선형으로 보고 화면 출력 때 sRGB로 바꾸므로
// hex(sRGB)를 그대로 넣으면 한 단계 밝아져 크림슨이 분홍으로 보임 → 미리 선형으로 바꿔 2D 범례와 같은 색을 냄
const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const hex = (h: string, p: number): [number, number, number, number] => [
  p,
  lin(parseInt(h.slice(1, 3), 16) / 255),
  lin(parseInt(h.slice(3, 5), 16) / 255),
  lin(parseInt(h.slice(5, 7), 16) / 255),
];
const HEAT = ["#120607", "#9b1426", "#d7192f", "#f47b2a", "#f6c445", "#fff1c2"];
const STOPS = HEAT.map((h, i) => hex(h, i / (HEAT.length - 1)));

export function thermal(x: number, out: { r: number; g: number; b: number }) {
  const v = Math.min(1, Math.max(0, x));
  for (let i = 1; i < STOPS.length; i++) {
    const [p1, r1, g1, b1] = STOPS[i];
    if (v <= p1) {
      const [p0, r0, g0, b0] = STOPS[i - 1];
      const k = (v - p0) / (p1 - p0);
      out.r = r0 + (r1 - r0) * k;
      out.g = g0 + (g1 - g0) * k;
      out.b = b0 + (b1 - b0) * k;
      return out;
    }
  }
  const [, r, g, b] = STOPS[STOPS.length - 1];
  out.r = r; out.g = g; out.b = b;
  return out;
}

export const THERMAL_CSS = `linear-gradient(90deg,${HEAT.join(",")})`;
