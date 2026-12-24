// lib/axis.ts(골반선 · 머리 이동) · public/data/axis-ref.json · "골반 · 머리" 탭 · 3D 안내선 시험
// 실행: node --import ./scripts/ts-resolve.mjs --test --experimental-strip-types --no-warnings scripts/axis.test.ts

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement, isValidElement, type ComponentProps, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Object3D, PerspectiveCamera, Vector3 } from "three";
import {
  AXIS_METRICS,
  axisEvents,
  axisMetrics,
  axisStats,
  axisValue,
  computeAxis,
  inHeadWindow,
  loadAxisRef,
  type AxisKey,
  type AxisRef,
} from "../lib/axis.ts";
import { quantile } from "../lib/chain.ts";
import { createClock } from "../lib/clock.ts";
import { findBannedWords } from "../lib/coach.ts";
import type { MotionType, Trial, TrialHeader } from "../lib/trial.ts";
import { cameraMotion, followsPlayer, hipCenter, isHipView, maxPolar, sceneCenter, VIEW_OFFSET, type CameraView } from "../lib/cameraView.ts";
import { visualTrial } from "../lib/trialClean.ts";
import * as Panel from "../components/AxisPanel.tsx";
import { headStart, headTube, placeHead, placeHip } from "../lib/axisguides.ts";
import { headText, PartReadout, partScroll, StageHud, tiltText } from "../components/MotionViewer.tsx";
import { AXIS, SIDE } from "../components/coach/copy.ts";
import { SceneButton } from "../components/coach/parts.tsx";
import SidePanel from "../components/coach/SidePanel.tsx";

const { AxisPanelView } = Panel;

const root = new URL("../", import.meta.url);
const read = (p: string) => readFileSync(new URL(p, root), "utf8");
const REF = JSON.parse(read("public/data/axis-ref.json")) as AxisRef;
const near = (a: number | null, b: number, tol = 1e-3) => assert.ok(a !== null && Math.abs(a - b) <= tol, `${a} ≠ ${b} (±${tol})`);

// ---------- 답을 아는 가짜 기록 ----------
// 원본 좌표계(z 위쪽, +x 홈 · 투수 방향, +y 우투 글러브 쪽 · 우타 당기는 쪽), 100 Hz, −300 ~ +100 ms

type P3 = [number, number, number];
const N = 41;
const MS = Array.from({ length: N }, (_, i) => -300 + i * 10);
const EVENTS = {
  pitch: { peak_knee_height: -280, foot_contact: -150, foot_plant: -130, max_external_rotation: -40, ball_release: 0 },
  swing: { front_foot_contact: -200, front_foot_plant: -150, contact: 0 },
};
const HEADS = ["LFHD", "RFHD", "LBHD", "RBHD"];
const OFFSETS: P3[] = [[0.1, 0.07, 0.02], [0.1, -0.07, 0.02], [-0.1, 0.07, -0.02], [-0.1, -0.07, -0.02]];

function fake(o: {
  motion?: MotionType;
  hand?: "L" | "R";
  events?: Record<string, number>;
  // 뒤 고관절 → 앞 고관절 벡터의 위에서 본 방향(도)과 기울기(도)
  yaw?: (ms: number) => number;
  tilt?: (ms: number) => number;
  hip?: (ms: number) => boolean;
  head?: (ms: number) => P3;
  markers?: boolean;
  hidden?: (ms: number, marker: string) => boolean;
}): Trial {
  const motion = o.motion ?? "swing";
  const names = ["lead_hip", "rear_hip", ...(o.markers === false ? [] : HEADS.map((h) => `mk_${h}`))];
  const columns = ["t_ms", ...names.flatMap((n) => ["x", "y", "z"].map((a) => `${n}_${a}`))];
  const rad = Math.PI / 180;
  const rows = MS.map((ms) => {
    const y = (o.yaw?.(ms) ?? 0) * rad, t = (o.tilt?.(ms) ?? 0) * rad;
    const v = [Math.cos(t) * Math.cos(y), Math.cos(t) * Math.sin(y), Math.sin(t)].map((c) => c * 0.1);
    const seen = o.hip?.(ms) ?? true;
    const h = o.head?.(ms) ?? [0, 0, 1.7];
    const hips = [[v[0], v[1], 1 + v[2]], [-v[0], -v[1], 1 - v[2]]].flat().map((c) => (seen ? c : NaN));
    const mk = o.markers === false ? [] : HEADS.flatMap((m, i) => OFFSETS[i].map((c, k) => (o.hidden?.(ms, m) ? NaN : c + h[k])));
    return [ms, ...hips, ...mk];
  });
  const header = {
    id: `${motion}-0_1`,
    handedness: o.hand ?? "R",
    columns,
    frames: N,
    sample_hz: 100,
    events_ms: o.events ?? EVENTS[motion],
    joints: { lead_hip: "lead_hip", rear_hip: "rear_hip" },
  } as unknown as TrialHeader;
  return { header, data: Float32Array.from(rows.flat()), motionType: motion, source: "local", col: (n) => columns.indexOf(n) };
}
const at = (ms: number) => MS.indexOf(ms);
// 착지(−150 ms)부터 0 ms까지 0 → 1
const ramp = (ms: number) => Math.min(1, Math.max(0, (ms + 150) / 150));

test("기울기: 앞발 쪽 골반이 높으면 +, 낮으면 −, 좌우 손과 무관. 착지 · 끝 프레임 값", () => {
  for (const motion of ["pitch", "swing"] as const)
    for (const hand of ["R", "L"] as const) {
      const s = computeAxis(fake({ motion, hand, tilt: (ms) => -4 + 13 * ramp(ms) })).summary!;
      near(s.tiltFoot, -4);
      near(s.tiltEnd, 9);
    }
});

test("회전: 우투 · 우타는 위에서 본 시계 반대 방향이 +, 좌투 · 좌타는 거울이라 같은 열림이 +", () => {
  for (const motion of ["pitch", "swing"] as const) {
    near(computeAxis(fake({ motion, hand: "R", yaw: (ms) => 80 * ramp(ms) })).summary!.turn, 80);
    near(computeAxis(fake({ motion, hand: "L", yaw: (ms) => -80 * ramp(ms) })).summary!.turn, 80);
    near(computeAxis(fake({ motion, hand: "L", yaw: (ms) => 80 * ramp(ms) })).summary!.turn, -80);
  }
});

test("회전 이어 붙이기: ±180°를 넘거나 중간이 가려져도 끊기지 않고, 착지 프레임이 0", () => {
  const yaw = (ms: number) => 100 + 160 * ramp(ms);
  const a = computeAxis(fake({ yaw }));
  near(a.summary!.turn, 160);
  near(a.turn[at(-150)], 0);
  for (let f = 1; f < N; f++) assert.ok(Math.abs(a.turn[f] - a.turn[f - 1]) < 15, `프레임 ${f}`);
  // 180° 넘는 순간(−75 ms) 앞뒤가 가려진 기록
  const g = computeAxis(fake({ yaw, hip: (ms) => ms < -100 || ms > -50 }));
  assert.ok(Number.isNaN(g.turn[at(-70)]) && Number.isNaN(g.tilt[at(-70)]));
  near(g.summary!.turn, 160);
});

test("머리: 착지 자리 기준 cm, x = 앞 · y = 글러브/당기는 쪽(좌는 거울) · z = 위, 거리 = 3차원", () => {
  // 착지 전 움직임(−300 ms의 50 cm)은 세지 않음
  const head = (ms: number): P3 => (ms < -150 ? [-0.5, 0, 1.7] : [0.1 * ramp(ms), 0.04 * ramp(ms), 1.7 - 0.03 * ramp(ms)]);
  const r = computeAxis(fake({ head }));
  assert.equal(r.headState, "ok");
  near(r.summary!.headX, 10);
  near(r.summary!.headY, 4);
  near(r.summary!.headZ, -3);
  near(r.summary!.headDist, Math.sqrt(125));
  const l = computeAxis(fake({ head, hand: "L" })).summary!;
  near(l.headY, -4);
  near(l.headX, 10);
  near(r.headDist[at(-150)], 0);
});

test("머리 결측: 마커 하나만 가려져도 그 프레임 NaN, 착지 때 가려지면 머리만 null, 마커가 없으면 none", () => {
  const mid = computeAxis(fake({ hidden: (ms, m) => ms === -70 && m === "RBHD" }));
  assert.ok(Number.isNaN(mid.headDist[at(-70)]) && Number.isFinite(mid.headDist[at(-60)]));
  assert.equal(mid.headState, "ok");
  const hid = computeAxis(fake({ tilt: () => 5, hidden: (ms, m) => ms === -150 && m === "LFHD" }));
  const no = computeAxis(fake({ tilt: () => 5, markers: false }));
  for (const [a, state] of [[hid, "hidden"], [no, "none"]] as const) {
    assert.equal(a.headState, state);
    for (const k of ["headX", "headY", "headZ", "headDist"] as const) assert.equal(a.summary![k], null);
    near(a.summary!.tiltEnd, 5);
  }
});

test("머리 최대 거리: 나갔다 돌아온 머리도 셈. 구간 밖 · 가려진 프레임은 빼고, 머리 값이 없으면 null", () => {
  // 착지 전 50 cm, 구간 안 −70 ms에 12 cm · −60 ms에 9 cm, 임팩트 때 제자리, 임팩트 뒤 80 cm
  const head = (ms: number): P3 => [ms < -150 ? -0.5 : ms > 0 ? 0.8 : ms === -70 ? 0.12 : ms === -60 ? 0.09 : 0, 0, 1.7];
  const a = computeAxis(fake({ head }));
  near(a.summary!.headDist, 0);
  near(a.summary!.headMax, 12);
  assert.equal(a.headMaxFrame, at(-70));
  const hid = computeAxis(fake({ head, hidden: (ms) => ms === -70 }));
  near(hid.summary!.headMax, 9);
  assert.equal(hid.headMaxFrame, at(-60));
  for (const o of [{ markers: false }, { hidden: (ms: number) => ms === 0 }, { hidden: (ms: number) => ms === -150 }]) {
    const none = computeAxis(fake({ head, ...o }));
    assert.equal(none.summary!.headMax, null);
    assert.equal(none.headMaxFrame, null);
  }
});

test("이벤트: 투구는 foot_contact, 타격은 front_foot_plant를 씀(착지 이름이 비슷한 다른 이벤트 아님)", () => {
  assert.deepEqual(axisEvents(EVENTS.pitch, "pitch"), { foot: -150, end: 0 });
  assert.deepEqual(axisEvents(EVENTS.swing, "swing"), { foot: -150, end: 0 });
  assert.equal(computeAxis(fake({})).frames!.foot, at(-150));
});

test("이벤트 유효 규칙(common.py valid_events): 타격 0 < 간격 ≤ 400 ms, 투구 다리 들기 < 착지 < 레이백 < 릴리스", () => {
  const sw = (foot: number) => axisEvents({ front_foot_plant: foot, contact: 0 }, "swing");
  assert.deepEqual(sw(-400), { foot: -400, end: 0 });
  assert.equal(sw(-401), "order");
  assert.equal(sw(0), "order");
  assert.equal(sw(20), "order");
  assert.equal(axisEvents({ front_foot_contact: -200, contact: 0 }, "swing"), "missing");
  assert.equal(axisEvents({ ...EVENTS.pitch, max_external_rotation: 10 }, "pitch"), "order");
  assert.equal(axisEvents({ ...EVENTS.pitch, peak_knee_height: -100 }, "pitch"), "order");
  // foot_contact 없이 나머지만 있는 투구(실제 기록 8건)
  assert.equal(axisEvents({ peak_knee_height: -280, max_external_rotation: -40, ball_release: 0 }, "pitch"), "missing");
  const a = computeAxis(fake({ events: { front_foot_plant: 30, contact: 0 }, tilt: () => 7 }));
  assert.equal(a.summary, null);
  assert.equal(a.issue, "order");
  // 골반 기울기 곡선은 이벤트 없이도 남음
  near(a.tilt[0], 7);
  assert.ok(a.turn.every(Number.isNaN) && a.headDist.every(Number.isNaN));
});

// 지표마다 이름 · 부호의 뜻 · 재는 순간 · 카메라. 코드에서 옮기지 않고 요구에서 적은 표
// 착지 때 골반선은 홈 · 투수 쪽을 향해 옆에서, 끝에는 돌아가 있어 앞에서 보임. 앞 골반이 홈 · 투수 쪽인 것은 착지 때뿐이라 "앞발 쪽"으로 부름
const TABLE: Record<MotionType, [AxisKey, string, string | null, "foot" | "end" | "peak", "side" | "front" | "top"][]> = {
  pitch: [
    ["tiltFoot", "앞발 착지 때 골반 기울기", "+ = 앞발 쪽 골반이 높음", "foot", "hipSide"],
    ["tiltEnd", "릴리스 때 골반 기울기", "+ = 앞발 쪽 골반이 높음", "end", "hipFront"],
    ["turn", "골반 회전(앞발 착지→릴리스)", "+ = 골반이 열리는 방향", "end", "top"],
    ["headY", "머리 좌우 이동", "+ = 글러브 쪽", "end", "front"],
    ["headX", "머리 앞뒤 이동", "+ = 홈 쪽", "end", "side"],
    ["headZ", "머리 높이 변화", "+ = 위쪽", "end", "side"],
  ],
  swing: [
    ["tiltFoot", "앞발 고정 때 골반 기울기", "+ = 앞발 쪽 골반이 높음", "foot", "hipSide"],
    ["tiltEnd", "임팩트 때 골반 기울기", "+ = 앞발 쪽 골반이 높음", "end", "hipFront"],
    ["turn", "골반 회전(앞발 고정→임팩트)", "+ = 골반이 열리는 방향", "end", "top"],
    ["headMax", "머리가 시작 자리에서 가장 멀어진 거리", null, "peak", "side"],
    ["headDist", "임팩트 때 시작 자리와 머리의 거리", null, "end", "side"],
    ["headY", "머리 좌우 이동", "+ = 당기는 쪽", "end", "front"],
    ["headX", "머리 앞뒤 이동", "+ = 투수 쪽", "end", "side"],
    ["headZ", "머리 높이 변화", "+ = 위쪽", "end", "side"],
  ],
};

test("지표 표: 순서 · 이름 · 부호의 뜻 · 재는 순간 · 카메라 보기", () => {
  for (const m of ["pitch", "swing"] as const)
    assert.deepEqual(axisMetrics(m).map((d) => [d.key, d.label(m), AXIS.sign(d, m), d.at, d.view]), TABLE[m]);
});

// ---------- 실제 기록 ----------

function sample(id: string): Trial {
  const motion = id.startsWith("pitch") ? "pitch" : "swing";
  const header = JSON.parse(read(`public/samples/${motion}/${id}.json`)) as TrialHeader;
  const buf = readFileSync(new URL(`public/samples/${motion}/${id}.bin`, root));
  const data = new Float32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  return { header, data, motionType: motion, source: "sample", col: (n) => header.columns.indexOf(n) };
}
// 키(인치)는 data/out/*/trials.csv height_in(저장소에 없는 파일이라 값만 옮김)
const SAMPLES = [
  { trial: sample("pitch-1031_2"), csv: "features_pitching.csv", row: "1031_2", height: 76 },
  { trial: sample("swing-103_1"), csv: "features_hitting.csv", row: "103_1", height: 75 },
];

test("샘플 기록의 머리 이동 = pipeline/coach/results/features_*.csv(키 비율 × 키), 기준표 줄과도 같음", () => {
  for (const { trial, csv, row, height } of SAMPLES) {
    const lines = read(`pipeline/coach/results/${csv}`).split("\n").map((l) => l.split(","));
    const line = lines.find((l) => l[0] === row)!;
    const s = computeAxis(trial).summary!;
    for (const [col, key] of [["head_dx", "headX"], ["head_dy", "headY"], ["head_dz", "headZ"], ["head_disp", "headDist"]] as const)
      near(s[key], Number(line[lines[0].indexOf(col)]) * height * 2.54, 0.02);
    const ref = REF[trial.motionType].find((r) => r.id === trial.header.id)!;
    for (const d of axisMetrics(trial.motionType)) near(s[d.key], ref[d.key]!, 0.006);
  }
});

// 좌우를 뒤집은 기록(우투 → 좌투). 원본 좌표계의 y 부호와 손만 바꿈
function mirrored(trial: Trial): Trial {
  const { columns, handedness } = trial.header;
  const flip = columns.map((c) => c.endsWith("_y"));
  const data = trial.data.map((v, i) => (flip[i % columns.length] ? -v : v));
  return { ...trial, data, header: { ...trial.header, handedness: handedness === "R" ? "L" : "R" } };
}

test("골반 기울기 장면의 카메라: 앞발 쪽 끝의 화면 높낮이가 기울기 부호와 같고 선 길이가 대부분 보임(우 · 좌)", () => {
  for (const { trial: original } of SAMPLES)
    for (const trial of [original, mirrored(original)]) {
      const a = computeAxis(trial);
      const center = new Vector3(...sceneCenter(visualTrial(trial)));
      for (const d of AXIS_METRICS.filter((x) => x.key === "tiltFoot" || x.key === "tiltEnd")) {
        const name = `${trial.header.id} ${trial.header.handedness} ${d.key} ${d.view}`;
        const f = d.key === "tiltFoot" ? a.frames!.foot : a.frames!.end;
        const camera = new PerspectiveCamera(38, 1.5);
        const target = new Vector3(...(hipCenter(visualTrial(trial), f) ?? center.toArray()));
        camera.position.copy(target).add(new Vector3(...VIEW_OFFSET[d.view]));
        camera.lookAt(target);
        camera.updateMatrixWorld();
        const [lead, rear] = [a.lead, a.rear].map((s) => new Vector3().fromArray(s, f * 3));
        const up = lead.clone().project(camera).y - rear.clone().project(camera).y;
        assert.equal(Math.sign(up), Math.sign(a.tilt[f]), `${name}: 기울기 ${a.tilt[f].toFixed(1)}°, 화면 높이 차 ${up.toFixed(4)}`);
        const ray = lead.clone().add(rear).multiplyScalar(0.5).sub(camera.position);
        const seen = Math.sin(lead.clone().sub(rear).angleTo(ray));
        assert.ok(seen > 0.7, `${name}: 보이는 길이 ${seen.toFixed(2)}`);
      }
    }
});

test("골반 높이 보기: 골반이 비스듬히 열려도 수평 점선은 화면에서 수평, 실선의 높낮이는 기울기 부호와 같음", () => {
  for (const view of ["hipSide", "hipFront"] as const)
    for (const yaw of view === "hipSide" ? [-60, -30, 0, 30, 60] : [40, 70, 90, 110, 140])
      for (const tilt of [-1, 1]) {
        const trial = fake({ yaw: () => yaw, tilt: () => tilt });
        const a = computeAxis(trial);
        const target = new Vector3(...hipCenter(trial, 0)!);
        const camera = new PerspectiveCamera(38, 1);
        camera.position.copy(target).add(new Vector3(...VIEW_OFFSET[view]));
        camera.lookAt(target);
        camera.updateMatrixWorld();
        const [line, level] = [new Object3D(), new Object3D()];
        placeHip(a, 0, line, level);
        const [solid, dashed] = [line, level].map((o) => {
          const [p, q] = ends(o).map((v) => v.project(camera));
          return p.y - q.y;
        });
        near(dashed, 0, 1e-6);
        assert.equal(Math.sign(solid), Math.sign(tilt), `${view} ${yaw}° ${tilt}°`);
      }
});

test("화면에서 읽는 법: 비스듬히 열린 골반도 실선의 앞발 쪽 끝이 점선보다 위면 +, 아래면 −(안내 문구와 같음)", () => {
  for (const view of ["side", "front"] as const)
    for (const yaw of [-50, 50])
      for (const tilt of [-3, 3]) {
        const trial = fake({ yaw: () => yaw, tilt: () => tilt });
        const a = computeAxis(trial);
        const center = new Vector3(...sceneCenter(trial));
        const camera = new PerspectiveCamera(38, 1);
        camera.position.copy(center).add(new Vector3(...VIEW_OFFSET[view]));
        camera.lookAt(center);
        camera.updateMatrixWorld();
        const [line, level] = [new Object3D(), new Object3D()];
        placeHip(a, 0, line, level);
        // 화면에서 앞발 쪽 끝이 들린 각도
        const [solid, dashed] = [line, level].map((o) => {
          const [p, q] = ends(o).map((v) => v.project(camera));
          return Math.atan2(p.y - q.y, Math.abs(p.x - q.x));
        });
        assert.equal(Math.sign(solid - dashed), Math.sign(tilt), `${view} ${yaw}° ${tilt}°`);
      }
  assert.match(AXIS.noteLevel, /실선의 앞발 쪽 끝이 점선보다 위에 있으면 \+/);
});

test("기준표: 시행 · 선수 수, 라이선스, 알려진 분포(타자 임팩트 기울기 · 머리 이동 거리), MDC95", () => {
  assert.deepEqual(REF.counts, { pitch: { trials: 402, athletes: 100, withHead: 402 }, swing: { trials: 643, athletes: 97, withHead: 623 } });
  assert.match(REF.license, /CC BY-NC-SA 4\.0/);
  for (const m of ["pitch", "swing"] as const) {
    assert.equal(REF[m].length, REF.counts[m].trials);
    assert.equal(new Set(REF[m].map((r) => r.athlete)).size, REF.counts[m].athletes);
    assert.equal(new Set(REF[m].map((r) => r.id)).size, REF[m].length);
  }
  const q = (k: AxisKey, p: number) => quantile(REF.swing.flatMap((r) => (r[k] == null ? [] : [r[k]!])), p);
  near(q("tiltEnd", 0.5), 9, 0.3);
  near(q("tiltEnd", 0.1), 2.3, 0.15);
  near(q("tiltEnd", 0.9), 14.6, 0.15);
  near(q("headDist", 0.5), 6, 0.1);
  near(q("headDist", 0.1), 3, 0.1);
  near(q("headDist", 0.9), 10.4, 0.1);
  near(REF.mdc95.swing.headDist!, 4.3, 0.1);
  for (const r of REF.swing) assert.ok(r.headMax === null ? r.headDist === null : r.headMax! >= r.headDist!, r.id);
  assert.ok(!REF.pitch.some((r) => "headMax" in r));
  near(REF.mdc95.swing.tiltEnd!, 5.7, 0.1);
  for (const m of ["pitch", "swing"] as const)
    for (const d of axisMetrics(m)) near(REF.mdc95[m][d.key]!, 1.96 * Math.SQRT2 * REF.sem[m][d.key]!, 0.02);
});

test("기준표 회전 부호: 우 · 좌 모두 열리는 방향이 +이고 중앙값이 비슷함(거울 반전 확인)", () => {
  const chain = JSON.parse(read("public/data/chain-ref.json")) as Record<MotionType, { id: string; hand: string }[]>;
  for (const m of ["pitch", "swing"] as const) {
    const hand = new Map(chain[m].map((r) => [r.id, r.hand]));
    const med = (h: string) => {
      const xs = REF[m].filter((r) => hand.get(r.id) === h).map((r) => r.turn!);
      assert.ok(xs.length > 50 && xs.every((v) => v > 0), `${m} ${h}`);
      return quantile(xs, 0.5);
    };
    near(med("R"), med("L"), 5);
  }
});

test("비교 분포는 같은 선수의 모든 시행(다른 세션 포함)을 뺌(R-11)", () => {
  for (const m of ["pitch", "swing"] as const) {
    const me = REF[m][0];
    const mine = REF[m].filter((r) => r.athlete === me.athlete);
    const { stats, athletes } = axisStats(REF, m, me.id);
    assert.equal(athletes, REF.counts[m].athletes - 1);
    assert.equal(stats.tiltEnd!.n, REF[m].length - mine.length);
    // 같은 선수, 다른 세션 번호 줄에 극단값을 넣어도 분포가 그대로
    const extra = { ...me, id: `${m}-999999_1`, tiltEnd: 999 };
    assert.equal(axisStats({ ...REF, [m]: [...REF[m], extra] }, m, me.id).stats.tiltEnd!.max, stats.tiltEnd!.max);
    // 다른 선수면 들어감
    assert.equal(axisStats({ ...REF, [m]: [...REF[m], { ...extra, athlete: "other" }] }, m, me.id).stats.tiltEnd!.max, 999);
  }
});

test("기준표 읽기: 실패는 캐시하지 않아 다시 시도할 수 있고, 성공은 한 번만 받음", async (t) => {
  let n = 0;
  t.mock.method(globalThis, "fetch", async () => (++n === 1 ? new Response("", { status: 500 }) : Response.json(REF)));
  await assert.rejects(loadAxisRef(), /불러오지 못했어요/);
  assert.equal((await loadAxisRef()).counts.pitch.trials, 402);
  await loadAxisRef();
  assert.equal(n, 2);
});

// ---------- 3D 안내선 ----------

// 길이 1짜리 y축 물체의 양 끝 자리
const ends = (o: Object3D) => {
  o.updateMatrixWorld();
  return [new Vector3(0, 0.5, 0).applyMatrix4(o.matrixWorld), new Vector3(0, -0.5, 0).applyMatrix4(o.matrixWorld)];
};

test("3D 골반선: 두 고관절 바깥까지 뻗고 기울기가 숫자와 같음, 점선은 같은 중심 · 같은 방향의 수평, 결측이면 숨김", () => {
  const a = computeAxis(fake({ tilt: () => 12, yaw: () => 30, hip: (ms) => ms !== -70 }));
  const line = new Object3D(), level = new Object3D();
  placeHip(a, at(0), line, level);
  assert.ok(line.visible && level.visible);
  const [p, q] = ends(line);
  assert.ok(p.distanceTo(q) > 0.3);
  near((Math.asin((p.y - q.y) / p.distanceTo(q)) * 180) / Math.PI, 12, 1e-2);
  const lead = new Vector3().fromArray(a.lead, at(0) * 3);
  near(lead.distanceTo(p) + lead.distanceTo(q), p.distanceTo(q), 1e-6);
  const [u, v] = ends(level);
  near(u.y, v.y, 1e-6);
  near(u.y, 1, 1e-6);
  near(Math.atan2(u.x - v.x, u.z - v.z), Math.atan2(p.x - q.x, p.z - q.z), 1e-6);
  // 기울기가 작아도 점선이 실선에 가려지지 않게 양쪽 모두 12 cm 넘게 더 나감
  assert.ok(u.distanceTo(v) / 2 - p.distanceTo(q) / 2 > 0.12);
  placeHip(a, at(-70), line, level);
  assert.ok(!line.visible && !level.visible);
});

test("3D 머리 점: 마커 중심에 놓이고 가려진 프레임은 숨김", () => {
  const a = computeAxis(fake({ head: () => [0.2, 0.3, 1.7], hidden: (ms) => ms === -70 }));
  const dot = new Object3D();
  placeHead(a, at(0), dot);
  assert.ok(dot.visible);
  near(dot.position.distanceTo(new Vector3(0.2, 1.7, -0.3)), 0, 1e-6);
  placeHead(a, at(-70), dot);
  assert.ok(!dot.visible);
});

test("3D 머리 길 · 고리: 길은 착지 자리에서 끝 자리까지, 고리는 착지 자리. 머리 값이 없으면 길 없음", () => {
  const a = computeAxis(fake({ head: (ms) => [0.3 * ramp(ms), 0.1 * ramp(ms), 1.7], hidden: (ms) => ms === -70 }));
  const path = headTube(a)!.parameters.path;
  near(path.getPoint(0).distanceTo(new Vector3(0, 1.7, 0)), 0, 1e-6);
  near(path.getPoint(1).distanceTo(new Vector3(0.3, 1.7, -0.1)), 0, 1e-6);
  near(new Vector3(...headStart(a)).distanceTo(new Vector3(0, 1.7, 0)), 0, 1e-6);
  assert.equal(headTube(computeAxis(fake({ markers: false }))), null);
});

// 장면 부품은 WebGL이 필요해 소스로 확인
const source = (p: string) => read(p).replace(/\{?\/\*[\s\S]*?\*\/\}?/g, "").replace(/^\s*\/\/.*$/gm, "");

test("3D 장면 연결: 무대가 안내선을 그리고 켬 · 끔 값을 넘김, 고리는 착지 자리", () => {
  for (const [file, re] of [
    ["components/TrialScene.tsx", /\n\s*<AxisGuides axis=\{axis\} frameRef=\{frameRef\} hip=\{hipLine\} head=\{headPath\} \/>/],
    ["components/TrialViewer.tsx", /onPick=\{pickPart\}\s+axis=\{axis\}\s+hipLine=\{hipLine\}\s+headPath=\{headPath\}\s*\/>/],
    ["components/AxisGuides.tsx", /<mesh ref=\{start\} geometry=\{ring\} position=\{headStart\(axis\)\}/],
  ] as const)
    assert.ok(re.test(source(file)), `${file}: ${re}`);
});

test("각도 제한: 카메라 자리를 밀어 올리지 않음(밀리면 수평 점선이 기울어짐). 수평까지는 골반 높이 보기만, 나머지는 바닥 밑으로 못 감", () => {
  for (const [view, [x, y, z]] of Object.entries(VIEW_OFFSET) as [CameraView, [number, number, number]][]) {
    assert.ok(Math.acos(y / Math.hypot(x, y, z)) <= maxPolar(view) + 1e-9, view);
    if (isHipView(view)) assert.equal(maxPolar(view), Math.PI / 2);
    else assert.ok(maxPolar(view) < Math.PI / 2, view);
  }
});

test("카메라 움직임: 보기 자리에 도착하고, 골반 높이 보기는 시점을 옮겨도 골반과 같은 높이, 따라가기를 끄면 그대로", () => {
  for (const { trial } of SAMPLES) {
    const vis = visualTrial(trial);
    const center = sceneCenter(vis);
    const foot = computeAxis(trial).frames!.foot;
    const last = vis.header.frames - 1;
    for (const view of Object.keys(VIEW_OFFSET) as CameraView[])
      for (const follow of [false, true]) {
        const name = `${trial.header.id} ${view} ${follow}`;
        const tracks = followsPlayer(view, follow);
        assert.equal(tracks, follow || view === "hipSide" || view === "hipFront", name);
        const m = cameraMotion(vis, view, tracks, center);
        const pose = { position: new Vector3(9, 9, 9), target: new Vector3(5, 5, 5) };
        const offset = new Vector3(...VIEW_OFFSET[view]);
        const inPlace = () => assert.ok(pose.position.clone().sub(pose.target).distanceTo(offset) < 1e-6, name);
        m.start(pose, foot);
        // 옮겨 가는 0.6초 동안에도 시점이 흐름
        let f = foot;
        for (let i = 0; i < 40; i++) m.step(pose, (f = Math.min(last, f + 1)), 1 / 60);
        inPlace();
        const arrived = pose.target.clone();
        for (f = 0; f <= last; f++) {
          assert.equal(m.step(pose, f, 1 / 60), tracks, name);
          inPlace();
          const hip = hipCenter(vis, f);
          if (isHipView(view) && hip) assert.ok(pose.target.distanceTo(new Vector3(...hip)) < 1e-6 && Math.abs(pose.position.y - hip[1]) < 1e-6, `${name} ${f}`);
        }
        if (tracks) assert.ok(pose.target.distanceTo(arrived) > 0.01, name);
        else assert.ok(pose.target.equals(arrived), name);
        if (!tracks && view !== "upper") assert.ok(arrived.distanceTo(new Vector3(...center)) < 1e-6, name);
      }
  }
});

test("3D 안내선 그리기: 실선 · 점선 자리를 바꾸지 않고, 점은 매 프레임 옮기고, 점선은 또렷함", () => {
  const src = source("components/AxisGuides.tsx");
  assert.match(src, /placeHip\(axis, f, line\.current, level\.current\)/);
  assert.match(src, /if \(dot\.current\) placeHead\(axis, f, dot\.current\)/);
  const level = src.slice(src.indexOf("<group ref={level}"), src.indexOf("</group>"));
  const solid = src.slice(src.indexOf("<mesh ref={line}"), src.indexOf("</mesh>", src.indexOf("<mesh ref={line}")));
  assert.ok(Number(level.match(/opacity=\{([\d.]+)\}/)![1]) >= 0.9);
  const [dash, main] = [Number(level.match(/scale=\{\[([\d.]+)/)![1]), Number(solid.match(/args=\{\[([\d.]+)/)![1])];
  assert.ok(dash >= 0.005 && dash < main, `${dash} ${main}`);
  assert.match(solid, /AXIS_COLOR\.hip/);
});

test("읽는 법의 머리 중앙값 = 기준표에서 같은 지표의 중앙값(투수 앞뒤 이동, 타자 가장 멀어진 거리)", () => {
  for (const { trial } of SAMPLES) {
    const m = trial.motionType;
    const key = m === "pitch" ? "headX" : "headMax";
    const med = axisStats(REF, m, trial.header.id).stats[key]!.med;
    const html = text(panel(trial, OK));
    assert.ok(html.includes(AXIS.noteHeadStat(m, axisValue(med, AXIS_METRICS.find((d) => d.key === key)!))), `${m} ${med}`);
  }
});

test("골반 높이 보기의 연결: 장면이 골반 중앙을 겨냥하고, 보는 동안만 보기 목록에 표시, 꺼 둔 골반선은 켬", () => {
  const scene = source("components/TrialScene.tsx");
  // 카메라 움직임은 위 시험이 확인한 cameraMotion을 그대로 씀
  assert.match(scene, /<CameraRig trial=\{vis\} frameRef=\{frameRef\} view=\{view\} nonce=\{viewNonce\} follow=\{follow\} center=\{center\} \/>/);
  assert.match(scene, /const tracks = followsPlayer\(view, follow\);\s*const motion = useMemo\(\(\) => cameraMotion\(trial, view, tracks, center\), \[trial, view, tracks, center\]\)/);
  assert.match(scene, /if \(controls\) motion\.start\(\{ position: camera\.position, target: controls\.target \}, Math\.round\(frameRef\.current \?\? 0\)\);\s*\}, \[motion, nonce, /);
  assert.match(scene, /if \(controls && motion\.step\(\{ position: camera\.position, target: controls\.target \}, Math\.round\(frameRef\.current \?\? 0\), dt\)\) controls\.update\(\)/);
  assert.match(scene, /maxPolarAngle=\{maxPolar\(view\)\}/);
  // 수평 카메라에서도 격자가 그림자 바닥에 가려지지 않음
  assert.match(scene, /<Grid\s+renderOrder=\{-1\}/);
  // 장면 버튼이 고른 보기를 실제로 적용함
  assert.match(source("components/TrialViewer.tsx"), /if \(opts\?\.view\) chooseView\(opts\.view\);/);
  assert.match(source("components/TrialViewer.tsx"), /const chooseView = [^}]*setView\(v\);/);
  assert.match(source("components/TrialViewer.tsx"), /view=\{view\}\s*viewNonce=\{viewNonce\}/);
  // 꺼 둔 골반선도 기울기 장면 버튼을 누르면 켜짐
  assert.match(source("components/TrialViewer.tsx"), /if \(opts\?\.view && isHipView\(opts\.view\)\) setHipLine\(true\)/);
  assert.match(source("components/TrialViewer.tsx"), /isHipView\(view\) \? \[\.\.\.VIEWS, \{ value: view, label: AXIS\.hipView/);
});

test("무대 숫자 자리: 좁은 화면은 무대 밖 아래 줄(선수 · 다시 시도 버튼과 겹치지 않음), 넓은 화면만 무대 위에 겹침", () => {
  const trial = SAMPLES[0].trial;
  const axis = computeAxis(trial);
  for (const mode of ["plain", "flow", "energy", "grf"] as const) {
    const curve = { ms: [], values: { pelvis: [], torso: [], arm: [], hand: [] } } as never;
    const html = renderToStaticMarkup(createElement(StageHud, { clock: createClock(axis.frames!.end), t: axis.t, trial, motion: "pitch", foot: -150, peaks: { pelvis: -80, torso: -50, arm: -20, hand: 0 }, curve, offset: 0, mode, axis, hipLine: true, headPath: true, partOpen: false }));
    // 겹치게 하는 클래스는 모두 넓은 화면(tablet:)에만 있음
    const cls = [...html.matchAll(/class="([^"]*)"/g)].flatMap((x) => x[1].split(" "));
    assert.ok(cls.includes("tablet:absolute"), mode);
    assert.deepEqual(cls.filter((c) => /^(max-\S+:)?(absolute|fixed|-\S+|translate\S*)$/.test(c)), [], mode);
  }
  // 3D 칸이 닫힌 바로 뒤에 숫자 · 부위 창 순서로 놓임. 넓은 화면에서 겹치는 기준은 3D 칸과 높이가 같은 바깥 틀
  const src = source("components/TrialViewer.tsx");
  assert.match(src, /<div ref=\{boxRef\} className="relative">\s*<div ref=\{canvasRef\}[^\n]*>\s*<Scene\s[\s\S]*?\/>\s*<StageLegend [^\n]*\/>\s*<\/div>\s*<StageHud [^\n]* partOpen=\{keParts\.includes\(part\)\} \/>\s*\{keParts\.includes\(part\) && <PartReadout [^\n]*\/>\}\s*<\/div>/);
});

test("부위 창: 좁은 화면은 3D 칸 밖 숫자 줄의 둘째 줄(범례 · 다시 시도 버튼과 겹치지 않고 줄 높이 58px 그대로), 넓은 화면은 3D 칸 오른쪽 아래", () => {
  const { trial } = SAMPLES[0];
  const axis = computeAxis(trial);
  const clock = createClock(axis.frames!.end);
  const segment = trial.header.columns.find((c) => c.startsWith("ke_"))!.slice(3);
  const html = renderToStaticMarkup(createElement(PartReadout, { clock, trial, part: segment, onJump: () => {}, onClose: () => {} }));
  const box = html.match(/^<div class="([^"]*)"/)![1].split(" ");
  assert.ok(["tablet:absolute", "tablet:bottom-3", "tablet:right-3"].every((c) => box.includes(c)), box.join(" "));
  assert.deepEqual(box.filter((c) => /^(max-\S+:)?(absolute|fixed|bottom-\S+|-\S+|translate\S*)$/.test(c)), []);
  // 한 줄 유지: 줄바꿈 없음, 긴 부위 이름만 줄임. 최고점 시각은 좁은 화면에서도 화면 낭독기에 남음
  assert.ok(box.includes("max-tablet:whitespace-nowrap") && !box.includes("flex-wrap"));
  assert.match(html, /max-tablet:truncate/);
  // 글자는 한 덩어리(버튼의 조각 사이 간격이 붙지 않음)
  assert.match(html, /<button [^>]*><span>최고점<span class="max-\[359px\]:sr-only"> [\d.]+ J<\/span><span class="max-tablet:sr-only"> · [^<]+로 이동<\/span><\/span><\/button>/);

  // 버튼은 보이는 높이 28px(줄 안에 들어감), 누르는 영역은 위아래 7px씩 넓힘(안쪽 26 + 14 = 40)
  for (const c of html.matchAll(/<button [^>]*class="([^"]*)"/g)) assert.ok(["max-tablet:min-h-7", "max-tablet:after:-inset-y-[7px]"].every((x) => c[1].split(" ").includes(x)), c[1]);

  const hud = (partOpen: boolean, on: boolean) =>
    renderToStaticMarkup(createElement(StageHud, { clock, t: axis.t, trial, motion: "pitch", foot: -150, peaks: { pelvis: -80, torso: -50, arm: -20, hand: 0 }, curve: { ms: [], values: { pelvis: [], torso: [], arm: [], hand: [] } } as never, offset: 0, mode: "plain", axis, hipLine: on, headPath: on, partOpen }));
  // 숫자 줄 높이 = 위 여백 8 + 배지 20 + 부위 창 30 = 닫혔을 때 최소 높이. 안내선을 모두 꺼도 같음
  const closed = Number(hud(false, true).match(/max-tablet:min-h-\[(\d+)px\]/)![1]);
  assert.equal(8 + 20 + Number(box.join(" ").match(/max-tablet:h-\[(\d+)px\]/)![1]), closed);
  assert.match(hud(false, false), new RegExp(`max-tablet:min-h-\\[${closed}px\\]`));
  // 열린 동안 좁은 화면에서는 골반 · 머리 숫자를 숨기고 시각은 남김. 넓은 화면은 둘 다 보임
  assert.doesNotMatch(hud(true, true), /max-tablet:min-h-/);
  // 좁은 화면 아래 여백은 열림 · 닫힘 모두 없음. 여백이 바뀌면 "움직임 줄이기" 기기에서 무대가 한순간 커짐
  for (const open of [true, false]) assert.doesNotMatch(hud(open, true), /^<div class="[^"]*(max-tablet:| )pb-/);
  assert.match(hud(true, true), / ms<\/span>[\s\S]*<span class="[^"]*max-tablet:hidden"><span/);
  assert.doesNotMatch(hud(false, true), /class="text-\[11px\][^"]*max-tablet:hidden"/);
});

test("부위 창 자리가 화면 밖이면 보일 만큼만 옮김. 보이면 그대로, 다시 골라도 더 움직이지 않음", () => {
  assert.equal(partScroll({ top: 445, bottom: 773 }, 160, 844), 0);
  assert.equal(partScroll({ top: 445, bottom: 844 }, 160, 844), 0);
  // 아래로 벗어남: 아래 8px 여유까지 내림. 3D 칸 + 숫자 줄이 화면보다 높아도 창은 보임(740x300)
  assert.equal(partScroll({ top: 600, bottom: 928 }, 160, 844), 92);
  assert.equal(partScroll({ top: 124, bottom: 332 }, 116, 300), 40);
  // 머리글 뒤(위)로 벗어남: 3D 칸 맨 위까지 올리되, 낮은 화면은 창이 다시 아래로 벗어나지 않는 만큼만
  assert.equal(partScroll({ top: -300, bottom: 100 }, 59, 600), -367);
  assert.equal(partScroll({ top: -100, bottom: 108 }, 116, 300), -184);
  // 창 자리(아래쪽 58px)가 머리글에 걸리기 직전까지는 그대로
  assert.equal(partScroll({ top: -34, bottom: 174 }, 116, 300), 0);
  assert.ok(partScroll({ top: -35, bottom: 173 }, 116, 300) < 0);
  // 옮긴 뒤 다시 고르면 0
  for (const [frame, header, view] of [[{ top: 124, bottom: 332 }, 116, 300], [{ top: -100, bottom: 108 }, 116, 300], [{ top: -300, bottom: 100 }, 59, 600], [{ top: 400, bottom: 608 }, 160, 256]] as const) {
    const d = partScroll(frame, header, view);
    assert.notEqual(d, 0);
    assert.equal(partScroll({ top: frame.top - d, bottom: frame.bottom - d }, header, view), 0, JSON.stringify([frame, header, view]));
  }
  // 부위를 고르는 두 길(3D · 목록)이 모두 pickPart를 지나고, 잰 만큼만 옮김
  const src = source("components/TrialViewer.tsx");
  assert.match(src, /setPart\(segment\);[\s\S]{0,200}const frame = boxRef\.current;\s*const move = frame \? partScroll\(frame\.getBoundingClientRect\(\), headerBottom\(\), window\.innerHeight\) : 0;\s*if \(move\) scrollPage\(move\);/);
  assert.match(src, /onPick=\{pickPart\}/);
  assert.match(src, /e\.target\.value \? pickPart\(e\.target\.value\)/);
});

test("낮은 화면(눕힌 휴대폰)에서는 무대를 붙여 두지 않음. 붙이는 가장 낮은 화면에서도 무대 아래로 옆 패널이 보임", () => {
  const src = source("components/TrialViewer.tsx");
  const cls = src.match(/ref=\{stageRef\}\s*className="([^"]*)"/)![1].split(" ");
  const sticky = cls.filter((c) => /(^|:)(sticky|fixed)$/.test(c));
  assert.equal(sticky.length, 1, sticky.join(" "));
  const from = Number(sticky[0].match(/^max-desktop:\[@media\(min-height:(\d+)px\)\]:sticky$/)![1]);
  // 눕힌 휴대폰 높이(440px 이하)는 붙이지 않음, 세로 휴대폰(주소창이 보일 때 약 550px 이상)은 그대로 붙임
  assert.ok(from > 440 && from <= 550, String(from));
  // 머리글 + 3D 칸 최소 높이 + 숫자 줄 + 조작 줄 아래로 탭 한 줄(40px)이 남음
  const small = Number(src.match(/max-tablet:h-\[clamp\((\d+)px/)![1]);
  const wide = Number(src.match(/tablet:max-desktop:h-\[clamp\((\d+)px/)![1]);
  assert.ok(160 + small + 58 + 69 + 40 <= from);
  assert.ok(106 + wide + 57 + 40 <= from);
  // 무대를 붙이지 않는 높이에서는 패널 본문이 화면을 채움. 본문 끝에서 민 만큼 페이지로 넘어가야 3D · 재생 막대로 갈 수 있음
  const body = source("components/coach/SidePanel.tsx").match(/className="([^"]*overflow-y-auto[^"]*)"/)![1].split(" ");
  assert.deepEqual(body.filter((c) => c.includes("overscroll")), [`[@media(min-height:${from}px)]:overscroll-contain`]);
});

test("붙어 있는 무대가 옆 패널을 덮지 않음(휴대폰 360x740 · 390x844, 머리글 160px), 넉넉한 화면의 3D 칸은 32dvh 그대로", () => {
  const src = source("components/TrialViewer.tsx");
  const [low, dvh, rest, high] = src.match(/max-tablet:h-\[clamp\((\d+)px,min\((\d+)dvh,100dvh-var\(--header-h,59px\)-(\d+)px\),(\d+)px\)\]/)!.slice(1).map(Number);
  const panelMin = Number(src.match(/max-desktop:min-h-\[(\d+)px\]/)![1]);
  const header = 160, strip = 58, controls = 69;
  const canvas = (h: number) => Math.min(high, Math.max(low, Math.min((h * dvh) / 100, h - header - rest)));
  for (const h of [740, 844]) assert.ok(header + canvas(h) + strip + controls <= h - panelMin, String(h));
  assert.equal(canvas(844), 844 * 0.32);
});

test("선수 따라가기 칩: 골반 높이 보기에서는 켜짐 · 누를 수 없음", () => {
  assert.match(source("components/TrialViewer.tsx"), /<Chip pressed=\{followsPlayer\(view, follow\)\} disabled=\{isHipView\(view\)\} title=\{isHipView\(view\) \? AXIS\.hipFollowTitle : undefined\}/);
});

test("무대 조작 줄: 골반선 · 머리 궤적 칩이 이름 있는 묶음으로 맨 앞(390 px에서 가로로 밀지 않아도 보임)", () => {
  const src = source("components/TrialViewer.tsx");
  assert.ok(/ max-desktop:overflow-x-auto [^\n]*>\s*<div role="group" aria-label=\{AXIS\.guides\}[^>]*>\s*<Chip pressed=\{hipLine\}/.test(src), "조작 줄 첫 자리가 안내선 묶음이 아님");
  const order = ["AXIS.hipChip}", "AXIS.headChip}", 'label="카메라 보기"', 'label="몸 모델"'].map((x) => src.indexOf(x));
  assert.ok(order.every((v, i) => v > (order[i - 1] ?? 0)), String(order));
});

// ---------- 글자 ----------

test("표기: 부호 있는 값은 + · −, 거리는 부호 없음, 0으로 반올림되면 부호 없음", () => {
  const d = (k: AxisKey) => AXIS_METRICS.find((x) => x.key === k)!;
  assert.equal(axisValue(9.04, d("tiltEnd")), "+9.0°");
  assert.equal(axisValue(-3.25, d("headY")), "−3.3 cm");
  assert.equal(axisValue(6, d("headDist")), "6.0 cm");
  assert.equal(axisValue(-0.02, d("tiltEnd")), "0.0°");
});

const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");

test("무대 숫자: 켠 안내선만, 머리는 착지 ~ 끝 사이만, 근거 라벨. 투수는 머리 좌우", () => {
  const head = (ms: number): P3 => [0.06 * ramp(ms), 0.05 * ramp(ms), 1.7];
  const hud = (motion: MotionType, ms: number, hipLine: boolean, headPath: boolean, mode: "plain" | "energy" = "plain") => {
    const trial = fake({ motion, tilt: () => 9, head });
    const axis = computeAxis(trial);
    const curve = { ms: [], values: { pelvis: [], torso: [], arm: [], hand: [] } } as never;
    return text(renderToStaticMarkup(createElement(StageHud, { clock: createClock(at(ms)), t: axis.t, trial, motion, foot: -150, peaks: { pelvis: -80, torso: -50, arm: -20, hand: 0 }, curve, offset: 0, mode, axis, hipLine, headPath, partOpen: false })));
  };
  assert.match(hud("swing", 0, true, true), /골반 기울기 \+9\.0° · 머리 벗어남 7\.8 cm 계산/);
  assert.match(hud("pitch", 0, true, true), /머리 좌우 \+5\.0 cm/);
  assert.match(hud("swing", -200, true, true), /머리 벗어남 —/);
  assert.match(hud("swing", 50, true, true), /머리 벗어남 —/);
  assert.ok(!hud("swing", 0, true, false).includes("머리"));
  assert.ok(!hud("swing", 0, false, true).includes("골반 기울기"));
  assert.ok(!hud("swing", 0, false, false).includes("계산"));
  assert.ok(!hud("swing", 0, true, true, "energy").includes("골반 기울기"));
  const a = computeAxis(fake({ hip: () => false, head }));
  assert.equal(tiltText(a, at(0)), "—");
  assert.equal(headText(a, at(0), "swing"), "7.8 cm");
  assert.ok(inHeadWindow(a, at(-150)) && !inHeadWindow(a, at(-160)));
});

// ---------- 옆 패널 탭 ----------

const OK = { key: "axis", ok: true, value: REF } as const;
function panel(trial: Trial, refState: Parameters<typeof AxisPanelView>[0]["refState"]): string {
  const axis = computeAxis(trial);
  const noop = () => {};
  return renderToStaticMarkup(createElement(AxisPanelView, { trial, axis, clock: createClock(axis.frames?.end ?? 0), onSeek: noop, onScrub: noop, refState, onRetry: noop }));
}
const rowsOf = (html: string) => html.split("<li ").slice(1).map((s) => s.split("</li>")[0]);

test("탭 · 정상: 곡선 2개, 지표마다 값 · 계산 라벨 · 범위 막대 · 판정 글자 · 반복 흔들림 · 장면 버튼", () => {
  for (const { trial } of SAMPLES) {
    const m = trial.motionType;
    const html = panel(trial, OK);
    assert.equal(html.match(/role="slider"/g)?.length, 2);
    const rows = rowsOf(html);
    assert.equal(rows.length, m === "pitch" ? 6 : 8);
    // 기울기 곡선 아래 부호 설명은 모든 순간에 맞는 말
    assert.match(text(html.split("</figure>")[0]), /\+ = 앞발 쪽 골반이 높음/);
    assert.match(text(html), /통과하지 못했거나 선별한 적이 없는 값/);
    const s = computeAxis(trial).summary!;
    axisMetrics(m).forEach((d, i) => {
      const t = text(rows[i]);
      assert.ok(t.includes(d.label(m)) && t.includes(axisValue(s[d.key]!, d)), t);
      assert.equal(rows[i].match(/ev-c">계산</g)?.length, 2, d.key);
      assert.match(rows[i], /aria-label="비교군 범위 대비 위치/);
      assert.match(t, /가운데 절반|10~90% 안|10~90% 밖/);
      assert.match(t, /반복 흔들림\([\d.]+(°| cm)\)/);
      assert.match(t, /장면 보기/);
      assert.ok(!t.includes("범위 이탈"), t);
    });
    assert.match(text(html), m === "pitch" ? /측정 투수 99명의 값이고, 이 선수의 시행은 모두 뺐어요/ : /측정 타자 96명\(머리는 \d+명\)의 값이고/);
    assert.match(text(html), /목표가 아니에요/);
    assert.match(text(html), /참고/);
  }
});

// 부품 나무에서 그 부품을 쓴 첫 요소를 찾음
function find(node: ReactNode, type: unknown): ReactElement | null {
  if (Array.isArray(node)) return node.reduce<ReactElement | null>((r, n) => r ?? find(n, type), null);
  if (!isValidElement(node)) return null;
  return node.type === type ? node : find((node.props as { children?: ReactNode }).children, type);
}

test("탭 · 장면 버튼: 지표마다 재는 순간의 시각과 카메라로 이동. 가장 멀어진 거리는 그 순간으로", () => {
  const head = (ms: number): P3 => [ms === -70 ? 0.12 : 0, 0, 1.7];
  for (const m of ["pitch", "swing"] as const) {
    const trial = fake({ motion: m, head });
    const axis = computeAxis(trial);
    const rows = rowsOf(panel(trial, OK));
    axisMetrics(m).forEach((d, i) => {
      const seen: unknown[] = [];
      const row = Panel.MetricRow({ d, axis, stats: null, mdc: null, trial, motion: m, onSeek: (...a) => seen.push(a) });
      const button = SceneButton(find(row, SceneButton)!.props as ComponentProps<typeof SceneButton>) as ReactElement<{ onClick: () => void }>;
      button.props.onClick();
      const [, , , when, view] = TABLE[m][i];
      assert.deepEqual(seen, [[{ foot: -150, end: 0, peak: -70 }[when], { pause: true, view }]], d.key);
      if (when === "peak") assert.match(text(rows[i]), /12\.0 cm 임팩트 70 ms 전 계산 .*가장 멀어진 순간 장면 보기/);
    });
  }
});

test("탭 · 반복 흔들림 문장: 중앙값과의 차이가 MDC95보다 작으면 '안이에요', 크면 '보다 커요'", () => {
  for (const m of ["pitch", "swing"] as const) {
    const id = `${m}-0_1`;
    const { stats } = axisStats(REF, m, id);
    const mdc = REF.mdc95[m];
    const [foot, end] = [stats.tiltFoot!.med + mdc.tiltFoot! / 2, stats.tiltEnd!.med + mdc.tiltEnd! * 2];
    const [below, above] = rowsOf(panel(fake({ motion: m, tilt: (ms) => foot + (end - foot) * ramp(ms) }), OK)).map(text);
    assert.match(below, /중앙값과의 차이 [\d.]+°, 반복 흔들림\([\d.]+°\) 안이에요\./);
    assert.match(above, /중앙값과의 차이 [\d.]+°, 반복 흔들림\([\d.]+°\)보다 커요\./);
  }
});

test("옆 패널에 '골반 · 머리' 탭이 있음(투구 · 타격)", () => {
  for (const { trial } of SAMPLES) {
    const noop = () => {};
    const html = renderToStaticMarkup(createElement(SidePanel, { trial, motion: trial.motionType, clock: createClock(0), t: computeAxis(trial).t, onSeek: noop, phaseAt: () => "", wave: null, axis: null, metrics: null }));
    const tabs = [...html.matchAll(/role="tab"[^>]*>([^<]+)</g)].map((x) => x[1]);
    assert.deepEqual(tabs, ["강점 · 약점", "회전 속도 파형", "골반 · 머리", trial.motionType === "pitch" ? "에너지 흐름" : "타구 과정", "구간 곡선"]);
  }
});

test("탭 · 기준표 대기 · 실패: 곡선과 값은 그대로, 막대만 없음. 실패면 다시 시도", () => {
  const { trial } = SAMPLES[1];
  const value = axisValue(computeAxis(trial).summary!.headDist!, AXIS_METRICS.find((d) => d.key === "headDist")!);
  const wait = panel(trial, null);
  const fail = panel(trial, { key: "axis", ok: false, message: "x" });
  for (const html of [wait, fail]) {
    assert.equal(html.match(/role="slider"/g)?.length, 2);
    assert.equal(rowsOf(html).length, 8);
    assert.ok(text(html).includes(value));
    assert.ok(!html.includes("비교군 범위 대비 위치"));
  }
  assert.ok(text(wait).includes(AXIS.loading) && !wait.includes("다시 시도"));
  assert.ok(text(fail).includes(AXIS.errorTitle) && fail.includes("다시 시도"));
});

test("탭 · 머리 마커 없음 · 이벤트 오류: 이유를 말하고 골반 값(기울기 곡선)은 남김", () => {
  const none = panel(fake({ markers: false, tilt: () => 5 }), OK);
  assert.ok(text(none).includes("측정 없음") && text(none).includes("머리 마커가 없어"));
  assert.equal(none.match(/role="slider"/g)?.length, 1);
  assert.equal(rowsOf(none).length, 3);
  for (const events of [{ contact: 0 }, { front_foot_plant: -500, contact: 0 }]) {
    const bad = panel(fake({ events, tilt: () => 5 }), OK);
    assert.ok(text(bad).includes(AXIS.eventsTitle));
    assert.equal(bad.match(/role="slider"/g)?.length, 1);
    assert.equal(rowsOf(bad).length, 0);
    assert.ok(!/NaN|undefined/.test(bad), "빈 값 글자");
  }
});

// ---------- 문구 규칙 ----------

// AXIS의 모든 글자(함수는 동작별 예시 값으로 펼침)
function copyOf(m: MotionType): string[] {
  const args: Record<string, unknown[][]> = {
    headChipTitle: [[m]], hudHead: [[m]], headChart: [[m]], headBase: [[m]], noteHead: [[m]],
    chartAria: [[AXIS.tiltChart]],
    rowsHint: [[m, 96, 93], [m, 99, 99]],
    range: [["+9.0°", "+2.3°", "+14.6°"]],
    noise: [["1.0°", "5.7°", true], ["7.0°", "5.7°", false], ["5.7°", "5.7°", true]],
    headOff: [[{ issue: null, headState: "none" }, m], [{ issue: "order", headState: "hidden" }, m], [{ issue: null, headState: "hidden" }, m]],
    eventsDetail: [["missing", m], ["order", m]],
    noteLevelStat: [[m, "+9.0°", "+2.3°", "+14.6°"]],
    noteHeadStat: [[m, "6.0 cm"]],
    sign: AXIS_METRICS.map((d) => [d, m]),
  };
  return Object.entries(AXIS).flatMap(([k, v]) => {
    if (typeof v === "string") return [v];
    if (typeof v === "object") return Object.values(v);
    assert.ok(args[k], `시험이 모르는 문구 함수 ${k}`);
    return args[k].map((a) => (v as (...x: unknown[]) => string | null)(...a) ?? "");
  });
}

test("문구: 금지어 없음(강점 · 약점 낱말 포함), 투수 화면 어디에도 '고정' 없음, 수평을 틀림의 기준으로 말하지 않음", () => {
  for (const m of ["pitch", "swing"] as const) {
    const labels = axisMetrics(m).flatMap((d) => [d.label(m), d.plus?.(m) ?? ""]);
    const all = [...copyOf(m), ...labels, SIDE.tabs.axis];
    for (const s of all) {
      assert.deepEqual(findBannedWords(s), [], s);
      assert.ok(!/틀어|잘못|비정상|교정|바로잡/.test(s), s);
      if (m === "pitch") assert.ok(!s.includes("고정"), s);
    }
  }
  const { pitch, swing } = { pitch: panel(SAMPLES[0].trial, OK), swing: panel(SAMPLES[1].trial, OK) };
  assert.ok(!pitch.includes("고정"));
  for (const html of [pitch, swing]) assert.deepEqual(findBannedWords(text(html)), []);
  // 타격에서 '고정'은 이벤트 이름(앞발 고정)으로만
  assert.ok(!/(?<!앞발 )고정/.test(text(swing)));
});
