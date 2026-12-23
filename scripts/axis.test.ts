// lib/axis.ts(골반선 · 머리 이동) · public/data/axis-ref.json · "골반 · 머리" 탭 · 3D 안내선 시험
// 실행: node --import ./scripts/ts-resolve.mjs --test --experimental-strip-types --no-warnings scripts/axis.test.ts

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Object3D, Vector3 } from "three";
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
import { AxisPanelView } from "../components/AxisPanel.tsx";
import { placeHead, placeHip } from "../lib/axisguides.ts";
import { headText, StageHud, tiltText } from "../components/MotionViewer.tsx";
import { AXIS, SIDE } from "../components/coach/copy.ts";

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

test("기울기: 앞 골반이 높으면 +, 낮으면 −, 좌우 손과 무관. 착지 · 끝 프레임 값", () => {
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
    return text(renderToStaticMarkup(createElement(StageHud, { clock: createClock(at(ms)), t: axis.t, trial, motion, foot: -150, peaks: { pelvis: -80, torso: -50, arm: -20, hand: 0 }, curve, offset: 0, mode, axis, hipLine, headPath })));
  };
  assert.match(hud("swing", 0, true, true), /골반 기울기 \+9\.0° · 머리 이동 7\.8 cm 계산/);
  assert.match(hud("pitch", 0, true, true), /머리 좌우 \+5\.0 cm/);
  assert.match(hud("swing", -200, true, true), /머리 이동 —/);
  assert.match(hud("swing", 50, true, true), /머리 이동 —/);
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
    assert.equal(rows.length, m === "pitch" ? 6 : 7);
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

test("탭 · 기준표 대기 · 실패: 곡선과 값은 그대로, 막대만 없음. 실패면 다시 시도", () => {
  const { trial } = SAMPLES[1];
  const value = axisValue(computeAxis(trial).summary!.headDist!, AXIS_METRICS.find((d) => d.key === "headDist")!);
  const wait = panel(trial, null);
  const fail = panel(trial, { key: "axis", ok: false, message: "x" });
  for (const html of [wait, fail]) {
    assert.equal(html.match(/role="slider"/g)?.length, 2);
    assert.equal(rowsOf(html).length, 7);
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
