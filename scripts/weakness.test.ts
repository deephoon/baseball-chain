// lib/weakness.ts 시험. 기준값은 pipeline/statcast/record.py estimate() 식을 scipy(Beta.sf, betainc 1.18.1)로 계산한 값
// 실행: node --test --experimental-strip-types --no-warnings scripts/weakness.test.ts

import { test } from "node:test";
import assert from "node:assert/strict";
import { commandMap, estimateCells, ibeta, progressOf, whiffMap, MIN_EACH, ZONE_KEYS, PITCH_KEYS } from "../lib/weakness.ts";

const close = (a: number, b: number, tol = 1e-4, msg = "") => assert.ok(Math.abs(a - b) <= tol, `${msg} ${a} vs ${b}`);

const IBETA: [number, number, number, number][] = [
  [0.3, 2.5, 7.1, 0.6490225790210131],
  [0.05, 1.2, 30.0, 0.7224142272320035],
  [0.7, 40.0, 12.5, 0.1464139851838821],
  [0.2, 4.6, 19.4, 0.5826584405207078],
  [0.99, 0.5, 0.5, 0.9362314391414802],
];

const CASES = {
  zone60: {
    n: [8, 7, 6, 7, 8, 6, 6, 6, 6],
    w: [4, 1, 0, 2, 1, 1, 3, 0, 2],
    rel: [0.07619047619047625, -0.023456790123456778, -0.05384615384615385, 0.013580246913580257, -0.030952380952380953, -0.015384615384615385, 0.06153846153846154, -0.05384615384615385, 0.023076923076923106],
    pAbove: [0.8054852049586007, 0.35180313977055605, 0.22050572496322093, 0.5351494018800318, 0.3144654374347195, 0.3917632225380056, 0.7438589634931884, 0.22050572496322093, 0.5787886738536918],
  },
  zone200: {
    n: [30, 25, 18, 24, 28, 20, 20, 17, 18],
    w: [12, 3, 2, 5, 2, 3, 9, 1, 6],
    rel: [0.11100000000000002, -0.052777777777777785, -0.04921052631578948, -0.0036363636363636043, -0.08374999999999999, -0.0325, 0.11750000000000002, -0.07175675675675675, 0.05605263157894738],
    pAbove: [0.9616869527996097, 0.16461804065784957, 0.19699108272062088, 0.4483678329153168, 0.05603890343370766, 0.27653265930227716, 0.9521165135843804, 0.11212544182076195, 0.7750758869532097],
  },
  pitch120: {
    n: [60, 35, 25],
    w: [6, 12, 4],
    rel: [-0.0625, 0.10151515151515153, -0.012962962962962954],
    pAbove: [0.054767171480200896, 0.9626667001323452, 0.37724673120319907],
  },
};

test("ibeta가 scipy betainc와 소수 4자리까지 같음", () => {
  for (const [x, a, b, want] of IBETA) close(ibeta(x, a, b), want, 1e-4, `I_${x}(${a},${b})`);
});

test("칸별 당겨진 차이와 P(칸 > 평균)이 record.py 식과 같음", () => {
  for (const [name, c] of Object.entries(CASES)) {
    const dim = name.startsWith("pitch") ? "pitch" : "zone";
    const keys = dim === "pitch" ? PITCH_KEYS : ZONE_KEYS;
    const map = estimateCells(keys, c.n, c.w, dim);
    map.cells.forEach((cell, i) => {
      close(cell.rel, c.rel[i], 1e-4, `${name} rel[${i}]`);
      close(cell.pAbove, c.pAbove[i], 1e-4, `${name} pAbove[${i}]`);
    });
  }
});

test("약점·강점 표시: P ≥ 0.8 약점, P ≤ 0.2 강점", () => {
  const z = estimateCells(ZONE_KEYS, CASES.zone200.n, CASES.zone200.w, "zone");
  assert.equal(z.ready, true);
  const by = (f: string) => z.cells.filter((c) => c.flag === f).map((c) => c.key);
  assert.deepEqual(by("weak"), ["in-1", "in-7"]);
  assert.deepEqual(by("strong"), ["in-2", "in-3", "in-5", "in-8"]);

  const p = estimateCells(PITCH_KEYS, CASES.pitch120.n, CASES.pitch120.w, "pitch");
  assert.deepEqual(p.cells.map((c) => c.flag), ["strong", "weak", null]);
});

test("문턱 전에는 표시 없음: 코스 50, 구종 100", () => {
  const n49 = [6, 6, 5, 6, 5, 6, 5, 5, 5];
  const w49 = [6, 0, 0, 0, 0, 0, 0, 0, 1];
  const z = estimateCells(ZONE_KEYS, n49, w49, "zone");
  assert.equal(z.swings, 49);
  assert.equal(z.ready, false);
  assert.ok(z.cells.every((c) => c.flag === null));

  const p = estimateCells(PITCH_KEYS, [50, 30, 19], [2, 20, 3], "pitch");
  assert.equal(p.swings, 99);
  assert.equal(p.ready, false);
});

test("구종 문턱 경계: 정확히 100스윙(헛스윙 · 맞힌 스윙 각 5개 이상)이면 열림, 99면 닫힘", () => {
  const p100 = estimateCells(PITCH_KEYS, [50, 30, 20], [2, 20, 3], "pitch");
  assert.deepEqual([p100.swings, p100.whiffs, p100.swings - p100.whiffs], [100, 25, 75]);
  assert.equal(p100.ready, true);
  const p99 = estimateCells(PITCH_KEYS, [50, 30, 19], [2, 20, 3], "pitch");
  assert.deepEqual([p99.swings, p99.whiffs, p99.swings - p99.whiffs], [99, 25, 74]);
  assert.equal(p99.ready, false);
});

test("헛스윙이 0개면 칸 차이를 말하지 않음", () => {
  const z = estimateCells(ZONE_KEYS, [8, 7, 6, 7, 8, 6, 6, 6, 6], [0, 0, 0, 0, 0, 0, 0, 0, 0], "zone");
  assert.equal(z.ready, false);
  assert.ok(z.cells.every((c) => c.flag === null));
});

test("whiffMap: 지켜본 공·존 밖·구종 모름은 빼고 셈", () => {
  const rows = [
    { zone: "in-1", pitchType: "fastball", swingResult: "whiff" },
    { zone: "in-1", pitchType: "fastball", swingResult: "foul" },
    { zone: "in-1", pitchType: "fastball", swingResult: "take" },
    { zone: "out", pitchType: "breaking", swingResult: "whiff" },
    { zone: "in-5", pitchType: "unknown", swingResult: "in_play" },
    { zone: null, pitchType: "offspeed", swingResult: "whiff" },
  ];
  const z = whiffMap(rows, "zone");
  assert.equal(z.swings, 3);
  assert.equal(z.cells[0].swings, 2);
  assert.equal(z.cells[0].whiffs, 1);
  assert.equal(z.cells[4].swings, 1);
  const p = whiffMap(rows, "pitch");
  assert.equal(p.swings, 2);
  assert.equal(p.cells[0].swings, 2);
});

test("commandMap: 맞힘, 존 밖, 평균 빗나감(칸)", () => {
  const rows = [
    { intendedZone: "in-1", zone: "in-1" },
    { intendedZone: "in-1", zone: "in-2" },
    { intendedZone: "in-1", zone: "in-5" },
    { intendedZone: "in-1", zone: "out" },
    { intendedZone: "in-9", zone: null },
  ];
  const c = commandMap(rows);
  assert.deepEqual({ ...c[0], meanMiss: Math.round(c[0].meanMiss! * 1000) / 1000 }, { key: "in-1", pitches: 4, hits: 1, outs: 1, meanMiss: Math.round(((0 + 1 + Math.SQRT2) / 3) * 1000) / 1000 });
  assert.equal(c[8].pitches, 0);
  assert.equal(c[8].meanMiss, null);
});

// 사전값 자르기(0.01 ~ 0.99) 경계. 기준값: record.py estimate()(offset 0) 식, scipy 1.13.1 Beta.sf
const CLIP = {
  low600: {
    n: [67, 67, 67, 67, 66, 66, 66, 67, 67],
    w: [3, 0, 0, 1, 0, 0, 1, 0, 0],
    rel: [0.028448275862068967, -0.00603448275862069, -0.00603448275862069, 0.005459770114942529, -0.006007751937984496, -0.006007751937984496, 0.00562015503875969, -0.00603448275862069, -0.00603448275862069],
    pAbove: [0.9746441766792335, 0.08154761599764568, 0.08154761599764568, 0.5789671513386212, 0.08270440561471773, 0.08270440561471773, 0.5831374265127712, 0.08154761599764568, 0.08154761599764568],
  },
  high600: {
    n: [67, 67, 67, 67, 66, 66, 66, 67, 67],
    w: [67, 66, 67, 67, 64, 66, 65, 67, 66],
    rel: [0.0060344827586206184, -0.005459770114942586, 0.0060344827586206184, 0.0060344827586206184, -0.017248062015503884, 0.006007751937984418, -0.005620155038759789, 0.0060344827586206184, -0.005459770114942586],
    pAbove: [0.918452384002354, 0.4210328486613777, 0.918452384002354, 0.918452384002354, 0.11968666191751538, 0.917295594385282, 0.41686257348722744, 0.918452384002354, 0.4210328486613777],
  },
  all60: {
    n: [8, 7, 6, 7, 8, 6, 6, 6, 6],
    w: [8, 7, 6, 7, 8, 6, 6, 6, 6],
    rel: [-0.0071428571428571175, -0.007407407407407418, -0.007692307692307665, -0.007407407407407418, -0.0071428571428571175, -0.007692307692307665, -0.007692307692307665, -0.007692307692307665, -0.007692307692307665],
    pAbove: [0, 0, 0, 0, 0, 0, 0, 0, 0],
  },
};

test("사전값 자르기: m < 0.01, m > 0.99, 헛스윙 = 스윙 경계가 record.py 식과 같음", () => {
  for (const [name, c] of Object.entries(CLIP)) {
    const map = estimateCells(ZONE_KEYS, c.n, c.w, "zone");
    map.cells.forEach((cell, i) => {
      close(cell.rel, c.rel[i], 1e-6, `${name} rel[${i}]`);
      close(cell.pAbove, c.pAbove[i], 1e-4, `${name} pAbove[${i}]`);
    });
  }
  const low = estimateCells(ZONE_KEYS, CLIP.low600.n, CLIP.low600.w, "zone");
  assert.ok(low.mean! < 0.01);
  assert.equal(low.ready, true);
  assert.deepEqual(low.cells.filter((c) => c.flag === "weak").map((c) => c.key), ["in-1"]);
  const high = estimateCells(ZONE_KEYS, CLIP.high600.n, CLIP.high600.w, "zone");
  assert.ok(high.mean! > 0.99);
  assert.equal(high.ready, true);
  assert.deepEqual(high.cells.filter((c) => c.flag === "strong").map((c) => c.key), ["in-5"]);
  const all = estimateCells(ZONE_KEYS, CLIP.all60.n, CLIP.all60.w, "zone");
  assert.equal(all.ready, false);
});

test("헛스윙 5개 미만 또는 맞힌 스윙(스윙 − 헛스윙) 5개 미만이면 지도 표시 안 함", () => {
  const n50 = [6, 6, 5, 6, 5, 6, 5, 6, 5];
  const at = (w: number[]) => estimateCells(ZONE_KEYS, n50, w, "zone");
  assert.equal(at([1, 1, 1, 1, 0, 0, 0, 0, 0]).ready, false, "헛스윙 4개");
  assert.equal(at([1, 1, 1, 1, 1, 0, 0, 0, 0]).ready, true, "헛스윙 5개");
  // 맞힌 스윙 4개 / 5개
  assert.equal(at([5, 5, 5, 5, 4, 6, 5, 6, 5]).ready, false, "맞힌 스윙 4개");
  assert.equal(at([5, 5, 5, 5, 4, 6, 5, 5, 5]).ready, true, "맞힌 스윙 5개");
  assert.ok(at([1, 1, 1, 1, 0, 0, 0, 0, 0]).cells.every((c) => c.flag === null));
});

test("G5 진행 막대: 값이 늘 0 ~ 최대 안. 스윙 수를 넘겼는데 헛스윙 · 맞힌 스윙이 모자라면 모자란 쪽 개수 / MIN_EACH", () => {
  const n50 = [6, 6, 5, 6, 5, 6, 5, 6, 5];
  // 스윙 수 미달: 스윙 / 문턱
  assert.deepEqual(progressOf(estimateCells(ZONE_KEYS, [3, 3, 3, 3, 3, 3, 3, 3, 3], [1, 1, 1, 1, 1, 0, 0, 0, 0], "zone")), { now: 27, max: 50, tooFew: false });
  // 스윙 120(문턱 넘음) · 헛스윙 2개: 헛스윙 2 / 5
  const many = estimateCells(ZONE_KEYS, n50.map((v) => v * 2 + 2), [1, 1, 0, 0, 0, 0, 0, 0, 0], "zone");
  assert.equal(many.swings > many.need, true);
  assert.deepEqual(progressOf(many), { now: 2, max: MIN_EACH, tooFew: true });
  // 맞힌 스윙 4개
  assert.deepEqual(progressOf(estimateCells(ZONE_KEYS, n50, [5, 5, 5, 5, 4, 6, 5, 6, 5], "zone")), { now: 4, max: MIN_EACH, tooFew: true });
  for (const m of [many, estimateCells(PITCH_KEYS, [300, 0, 0], [0, 0, 0], "pitch")]) {
    const p = progressOf(m);
    assert.ok(p.now >= 0 && p.now <= p.max, `aria-valuenow ${p.now} > aria-valuemax ${p.max}`);
  }
});
