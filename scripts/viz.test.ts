// lib/viz.ts 시험: 체인 스트립 겹침 해소 · 역전선, 타이밍 라벨 겹침, 범위 막대 축, 열지도 단계
// 실행: node --import ./scripts/ts-resolve.mjs --test --experimental-strip-types --no-warnings scripts/viz.test.ts

import { test } from "node:test";
import assert from "node:assert/strict";
import { chainStripLayout, heatRampIndex, rangeBarLayout, timingLayout, HM_RAMP } from "../lib/viz.ts";

const ys = (l: ReturnType<typeof chainStripLayout>) => Object.fromEntries(l.dots.map((d) => [d.key, d.y]));

test("체인 스트립: 팔 · 손 0 ms 동시 피크는 위아래로 갈라짐(팔 위 · 손 아래)", () => {
  const l = chainStripLayout({ pelvis: -64, torso: -58, arm: 0, tp: 6, at: 58 });
  const y = ys(l);
  assert.equal(l.dots[2].x, l.dots[3].x);
  assert.equal(y.arm, 12 - 4.2);
  assert.equal(y.hand, 12 + 4.2);
  // 골반 · 몸통(6 ms 차 ≈ 5.7px)도 가까워 갈라짐
  assert.ok(y.pelvis < y.torso);
  assert.deepEqual(l.reversals, []);
});

test("체인 스트립: 멀리 떨어진 점은 가운데 줄 그대로", () => {
  const y = ys(chainStripLayout({ pelvis: -120, torso: -70, arm: -30, tp: 50, at: 40 }));
  assert.deepEqual(y, { pelvis: 12, torso: 12, arm: 12, hand: 12 });
});

test("체인 스트립: 역전 구간에만 연결선(tp < 0 → 골반-몸통, at < 0 → 몸통-팔)", () => {
  const a = chainStripLayout({ pelvis: -69, torso: -78, arm: 0, tp: -9, at: 78 });
  assert.deepEqual(a.reversals.map(([p, q]) => `${p.key}-${q.key}`), ["pelvis-torso"]);
  const b = chainStripLayout({ pelvis: -47, torso: 17, arm: 6, tp: 64, at: -11 });
  assert.deepEqual(b.reversals.map(([p, q]) => `${p.key}-${q.key}`), ["torso-arm"]);
});

test("체인 스트립: 축(-135 ~ +22 ms) 밖 값은 끝에 고정", () => {
  const l = chainStripLayout({ pelvis: -400, torso: -60, arm: 90, tp: 340, at: 150 }, 168);
  assert.equal(l.dots[0].x, 10);
  assert.equal(l.dots[2].x, 158);
});

test("타이밍 트랙: 이웃 점이 34px보다 가까우면 앞 점 위 · 뒤 점 아래로 숫자 분리", () => {
  const l = timingLayout({ pelvis: -83, torso: -64, arm: 6 });
  const [pelvis, torso, arm, hand] = l.dots;
  // 골반-몸통 19 ms ≈ 67px: 분리 없음
  assert.equal(pelvis.labelY, 43);
  // 팔 +6 ms · 손 0 ms ≈ 21px: 팔 숫자 위, 손 숫자 아래
  assert.deepEqual([arm.y, arm.labelY, hand.y, hand.labelY], [21, 11, 27, 44]);
  assert.equal(torso.labelY, 43);
});

test("범위 막대: 값이 분포 밖이어도 막대 안(10 ~ 폭-10)에 그림", () => {
  const st = { n: 95, min: 107.4, p10: 118.7, p25: 122.5, med: 133.4, p75: 144.9, p90: 150.9, max: 159 };
  for (const v of [80, 115.8, 200]) {
    const l = rangeBarLayout(v, st, 230);
    assert.ok(l.xVal >= 10 && l.xVal <= 220, `${v} → ${l.xVal}`);
  }
  const l = rangeBarLayout(115.8, st, 230, 140);
  assert.ok(l.x10 < l.x25 && l.x25 < l.xMed && l.xMed < l.x75 && l.x75 < l.x90);
  assert.ok(l.xVal < l.x10 && l.xB! > l.xMed);
});

test("열지도 단계: 최소 0 · 최대 5, 최소 = 최대면 가운데", () => {
  assert.equal(heatRampIndex(60, 60, 95), 0);
  assert.equal(heatRampIndex(95, 60, 95), HM_RAMP.length - 1);
  assert.equal(heatRampIndex(77.5, 60, 95), 3);
  assert.equal(heatRampIndex(5, 5, 5), 3);
});
