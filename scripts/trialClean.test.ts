// 3D 모형 구동 입력 시각화용 보정(lib/trialClean.ts) 시험
// 전수 점검 요약(scripts/fixtures/model-defects.json)의 결함을 샘플 기록에 재현해 보정 후 모든 프레임이 유한값 · 정상 길이인지 확인
// MODEL_AUDIT_DIR(운영 기록 {pitch,swing}/{id}.{json,bin} 내려받은 폴더)가 있으면 전체 기록도 확인
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { buildRig, estimateFoot, len, sub, type Pose } from "../lib/rig.ts";
import { fillGaps, limbBlend, rigidOutliers, twoBoneMid, visualTrial } from "../lib/trialClean.ts";
import { motionOf, type Trial, type TrialHeader } from "../lib/trial.ts";
import { hasWebGL } from "../lib/webgl.ts";

test("WebGL 확인: 컨텍스트가 없거나 만들다 오류가 나면 false, 있으면 확인용 컨텍스트를 버리고 true", () => {
  assert.equal(hasWebGL(() => ({ getContext: () => null })), false);
  assert.equal(hasWebGL(() => ({ getContext: () => { throw new Error("blocked"); } })), false);
  assert.equal(hasWebGL(() => { throw new Error("no document"); }), false);
  let released = 0;
  const gl = { getExtension: () => ({ loseContext: () => released++ }) };
  assert.equal(hasWebGL(() => ({ getContext: (id: string) => (id === "webgl" ? gl : null) })), true);
  assert.equal(released, 1);
});

type Defect = {
  kind: string; id: string; sample: string; target?: string; frames?: number; ranges?: [number, number][];
  from?: number; up_m?: number; same_as?: string; toward?: string; away_from?: string; shift_m?: number;
};
const fixture = JSON.parse(readFileSync(new URL("./fixtures/model-defects.json", import.meta.url), "utf8")) as { defects: Defect[] };

function makeTrial(header: TrialHeader, data: Float32Array): Trial {
  const index = new Map(header.columns.map((c, i) => [c, i]));
  return { header, data, motionType: motionOf(header.id), source: "sample", col: (n) => index.get(n) ?? -1 };
}

function loadFiles(json: string, bin: string): Trial {
  const header: TrialHeader = JSON.parse(readFileSync(json, "utf8"));
  const bytes = readFileSync(bin);
  return makeTrial(header, new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)));
}

function sample(id: string): Trial {
  const base = fileURLToPath(new URL(`../public/samples/${motionOf(id)}/${id}`, import.meta.url));
  return loadFiles(`${base}.json`, `${base}.bin`);
}

const LIMBS = /^(upper_arm|forearm|thigh|shank|foot|hand)_/;
const LONG_BONES = /^(upper_arm|forearm|thigh|shank)_/;

// 부위별 최단 · 최장 길이(정상 기록 기준)
type Range = Map<string, [number, number]>;
function lengthRange(trial: Trial): Range {
  const rig = buildRig(trial);
  const poses: Pose[] = [];
  const out: Range = new Map();
  for (let f = 0; f < trial.header.frames; f++) {
    rig.pose(f, poses);
    poses.forEach((p, i) => {
      const key = rig.parts[i].key;
      if (!p.visible || !LIMBS.test(key)) return;
      const r = out.get(key) ?? [Infinity, 0];
      out.set(key, [Math.min(r[0], p.scale[1]), Math.max(r[1], p.scale[1])]);
    });
  }
  return out;
}

// 모형 구동 입력 문제 목록: 숨은 부위, 비유한값, 정상 범위(최단 0.85배 ~ 최장 1.15배)를 벗어난 팔다리 · 0.45 m 넘는 발
function problems(trial: Trial, ref?: Range): string[] {
  const rig = buildRig(trial);
  const poses: Pose[] = [];
  const out: string[] = [];
  for (let f = 0; f < trial.header.frames && out.length < 5; f++) {
    rig.pose(f, poses);
    poses.forEach((p, i) => {
      const key = rig.parts[i].key;
      if (!p.visible) { out.push(`${f} ${key} 숨김`); return; }
      if (![...p.origin, ...p.x, ...p.y, ...p.z, ...p.scale].every(Number.isFinite)) out.push(`${f} ${key} 비유한값`);
      const r = ref?.get(key);
      const hi = key.startsWith("foot_") ? 0.45 : r ? r[1] * 1.15 : Infinity;
      const lo = r && !key.startsWith("foot_") ? r[0] * 0.85 : 0;
      if (LIMBS.test(key) && (p.scale[1] > hi || p.scale[1] < lo)) out.push(`${f} ${key} 길이 ${p.scale[1].toFixed(3)}`);
    });
  }
  return out;
}

function colOf(trial: Trial, target: string): number {
  const [kind, name] = target.split(":");
  return trial.col(kind === "J" ? `${trial.header.joints[name]}_x` : `mk_${name}_x`);
}

// 결함 재현: 운영 기록 프레임 위치를 샘플 길이에 맞춰 늘이거나 줄임
function applyDefect(src: Trial, d: Defect): Trial {
  const t = makeTrial(src.header, Float32Array.from(src.data));
  const W = t.header.columns.length, N = t.header.frames;
  const at = (f: number) => Math.min(N - 1, Math.max(0, Math.round((f * N) / (d.frames ?? N))));
  const c = d.target ? colOf(t, d.target) : -1;
  if (d.kind === "joint_nan" || d.kind === "marker_nan") {
    for (const [a, b] of d.ranges!) for (let f = at(a); f <= at(b); f++) t.data.fill(NaN, f * W + c, f * W + c + 3);
  } else if (d.kind === "rigid_drift") {
    // 원본 좌표 z(위쪽)로 마커가 떠오름
    const f0 = at(d.from!);
    for (let f = f0; f < N; f++) t.data[f * W + c + 2] += (d.up_m! * (f - f0)) / Math.max(1, N - 1 - f0);
  } else if (d.kind === "marker_merge") {
    const s = colOf(t, d.same_as!);
    for (const [a, b] of d.ranges!) for (let f = at(a); f <= at(b); f++) for (let k = 0; k < 3; k++) t.data[f * W + c + k] = t.data[f * W + s + k];
  } else if (d.kind === "limb_drift") {
    const o = colOf(t, (d.toward ?? d.away_from)!);
    const f0 = at(d.from!);
    const sign = d.toward ? 1 : -1;
    const dir = [0, 1, 2].map((k) => sign * (t.data[f0 * W + o + k] - t.data[f0 * W + c + k]));
    const l = Math.hypot(dir[0], dir[1], dir[2]);
    for (let f = f0; f < N; f++) {
      const w = (d.shift_m! * (f - f0)) / Math.max(1, N - 1 - f0) / l;
      for (let k = 0; k < 3; k++) t.data[f * W + c + k] += dir[k] * w;
    }
  } else if (d.kind === "no_markers") {
    // 마커 열 자체가 없는 기록(swing-268_*)처럼 마커 열 이름을 지움
    const header = { ...t.header, markers: [], columns: t.header.columns.map((n) => (n.startsWith("mk_") ? `x_${n}` : n)) };
    return makeTrial(header, t.data);
  }
  return t;
}

test("결측 메우기: 안쪽은 선형 보간, 양 끝은 가장 가까운 값, 최대 길이 넘으면 그대로", () => {
  const W = 3, N = 8;
  const x = [NaN, 1, NaN, NaN, 4, NaN, NaN, NaN];
  const make = () => Float32Array.from(x.flatMap((v) => [v, v * 2, v * 3]));
  const d = make();
  fillGaps(d, W, N, 0);
  assert.deepEqual([...d].filter((_, i) => i % 3 === 0), [1, 1, 2, 3, 4, 4, 4, 4]);
  assert.equal(d[3 * 3 + 2], 9);
  const short = make();
  fillGaps(short, W, N, 0, 2);
  assert.deepEqual([...short].filter((_, i) => i % 3 === 0).map((v) => (Number.isNaN(v) ? null : v)), [1, 1, 2, 3, 4, null, null, null]);
  const empty = new Float32Array(9).fill(NaN);
  fillGaps(empty, 3, 3, 0);
  assert.ok(empty.every(Number.isNaN));
});

test("마커 묶음 검사: 두 마커 거리가 중앙값에서 25% 넘게 벗어난 프레임만 표시", () => {
  const N = 10, W = 6;
  const d = new Float32Array(N * W);
  for (let f = 0; f < N; f++) {
    d.set([0, 0, 0, f === 7 ? 0.4 : f === 8 ? 0.22 : 0.2, 0, 0], f * W);
  }
  assert.deepEqual([...rigidOutliers(d, W, N, [0, 3])], [0, 0, 0, 0, 0, 0, 0, 1, 0, 0]);
});

test("두 뼈 맞춤: 가운데 관절이 두 뼈 길이를 지키고 굽는 방향을 유지함", () => {
  const knee = twoBoneMid([0, 1, 0], [0, 0.2, 0], [0.3, 0.5, 0], 0.45, 0.45);
  assert.ok(Math.abs(len(sub(knee, [0, 1, 0])) - 0.45) < 1e-6);
  assert.ok(Math.abs(len(sub(knee, [0, 0.2, 0])) - 0.45) < 1e-6);
  assert.ok(knee[0] > 0);
  // 너무 멀면 곧게 펴고 남는 길이를 비율대로 나눔
  const straight = twoBoneMid([0, 0, 0], [0, 1, 0], [0.1, 0.4, 0], 0.4, 0.4);
  assert.deepEqual(straight.map((v) => +v.toFixed(6)), [0, 0.5, 0]);
  assert.equal(limbBlend(0.1), 0);
  assert.equal(limbBlend(0.3), 1);
  assert.ok(limbBlend(0.18) > 0 && limbBlend(0.18) < 1);
});

test("마커 없는 발 추정: 무릎이 향한 쪽으로 수평에 가깝게 놓임", () => {
  // 다리가 비스듬해 무릎 방향에 위쪽 성분이 있어도 발은 바닥과 거의 평행
  const { heel, toe } = estimateFoot([0, 1, 0], [0.2, 0.6, 0], [0.2, 0.1, 0], [0, 0, 1], 1);
  const d = sub(toe, heel);
  assert.ok(d[0] > 0.2 && Math.abs(d[2]) < 1e-9);
  assert.ok(Math.abs(d[1]) < 0.02);
});

test("시각화용 보정은 원본을 바꾸지 않고 위치 외 열(운동 에너지 · 반력 · 각도)은 그대로 둠", () => {
  const src = sample("swing-103_1");
  const before = Float32Array.from(src.data);
  const broken = applyDefect(src, fixture.defects[0]);
  const vis = visualTrial(broken);
  assert.deepEqual(src.data, before);
  const W = src.header.columns.length;
  const positional = new Set<number>();
  for (const base of [...Object.values(src.header.joints), ...(src.header.markers ?? []).map((m) => `mk_${m}`)]) {
    const c = src.col(`${base}_x`);
    if (c >= 0) [c, c + 1, c + 2].forEach((k) => positional.add(k));
  }
  for (let i = 0; i < vis.data.length; i++) {
    if (positional.has(i % W)) continue;
    assert.ok(Object.is(vis.data[i], broken.data[i]), src.header.columns[i % W]);
  }
});

for (const id of ["pitch-1031_2", "swing-103_1"]) {
  test(`${id} 정상 기록은 보정해도 관절이 거의 그대로(움직인 프레임 3% 이하 · 3 cm 미만)`, () => {
    const src = sample(id);
    const vis = visualTrial(src);
    const W = src.header.columns.length;
    for (const base of Object.values(src.header.joints)) {
      const c = src.col(`${base}_x`);
      let moved = 0;
      for (let f = 0; f < src.header.frames; f++) {
        const o = f * W + c;
        const dd = Math.hypot(vis.data[o] - src.data[o], vis.data[o + 1] - src.data[o + 1], vis.data[o + 2] - src.data[o + 2]);
        assert.ok(dd < 0.03, `${base} ${f} ${dd}`);
        if (dd > 1e-4) moved++;
      }
      assert.ok(moved <= src.header.frames * 0.03, `${base} ${moved}`);
    }
  });
}

test("짧은 마커 어긋남(100 ms 이하)은 결측 대신 앞뒤 정상값으로 메움", () => {
  const src = sample("pitch-1031_2");
  const t = makeTrial(src.header, Float32Array.from(src.data));
  const W = t.header.columns.length;
  const hee = t.col("mk_RHEE_x"), toe = t.col("mk_RTOE_x");
  // 200~209 프레임 동안 뒤꿈치 마커가 30 cm 떠오름
  for (let f = 200; f < 210; f++) t.data[f * W + hee + 2] += 0.3;
  const vis = visualTrial(t);
  for (let f = 200; f < 210; f++) {
    const o = f * W;
    const d = Math.hypot(vis.data[o + hee] - vis.data[o + toe], vis.data[o + hee + 1] - vis.data[o + toe + 1], vis.data[o + hee + 2] - vis.data[o + toe + 2]);
    assert.ok(Number.isFinite(d) && d < 0.3, `${f} ${d}`);
  }
});

const BREAKS = new Set(["joint_nan", "rigid_drift", "limb_drift"]);
for (const d of fixture.defects) {
  test(`${d.kind} (${d.id}) 재현: 보정 후 모든 프레임에서 모형 구동 입력이 유한값 · 정상 길이`, () => {
    const src = sample(d.sample);
    const ref = lengthRange(src);
    const broken = applyDefect(src, d);
    if (BREAKS.has(d.kind)) assert.ok(problems(broken, ref).length > 0, "보정 전에는 문제가 드러나야 함");
    assert.deepEqual(problems(visualTrial(broken), ref), []);
  });
}

const dir = process.env.MODEL_AUDIT_DIR;
test("운영 기록 전체: 보정 후 모든 기록 · 프레임에서 모형 구동 입력이 유한값 · 정상 길이", { skip: !dir || !existsSync(dir) ? "MODEL_AUDIT_DIR 없음" : false }, () => {
  let n = 0;
  const bad: string[] = [];
  for (const motion of ["pitch", "swing"]) {
    for (const f of readdirSync(`${dir}/${motion}`).filter((x) => x.endsWith(".json"))) {
      const id = f.slice(0, -5);
      const t = loadFiles(`${dir}/${motion}/${id}.json`, `${dir}/${motion}/${id}.bin`);
      // 전체 기록 기준 길이: 정상 범위 최장(허벅지 · 정강이 0.6 m대, 팔 0.45 m 이하) 대신 기록 자기 중앙 길이 1.3배
      const p = problems(visualTrial(t)).concat(limbOutliers(visualTrial(t)));
      if (p.length) bad.push(`${id}: ${p[0]}`);
      n++;
    }
  }
  assert.ok(n > 0);
  assert.deepEqual(bad, []);
});

// 기록 자기 중앙 길이 대비 1.3배 넘는 팔다리 프레임
function limbOutliers(trial: Trial): string[] {
  const rig = buildRig(trial);
  const poses: Pose[] = [];
  const lens = new Map<string, number[]>();
  for (let f = 0; f < trial.header.frames; f++) {
    rig.pose(f, poses);
    poses.forEach((p, i) => {
      const key = rig.parts[i].key;
      if (p.visible && LONG_BONES.test(key)) (lens.get(key) ?? lens.set(key, []).get(key)!).push(p.scale[1]);
    });
  }
  const out: string[] = [];
  for (const [key, xs] of lens) {
    const med = [...xs].sort((a, b) => a - b)[xs.length >> 1];
    const worst = Math.max(...xs);
    if (worst > med * 1.3) out.push(`${key} ${worst.toFixed(3)} > ${med.toFixed(3)}×1.3`);
  }
  return out;
}
