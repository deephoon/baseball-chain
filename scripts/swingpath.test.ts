// lib/swingpath.ts 시험. 스윙 궤도 관 고리 색이 실제 그 위치의 속력과 맞는지(D4)
// 실행: node --test --experimental-strip-types --no-warnings scripts/swingpath.test.ts

import { test } from "node:test";
import assert from "node:assert/strict";
import { pathSpeedRatios, type PathSample } from "../lib/swingpath.ts";

const HZ = 360;

// 직선 위를 프레임마다 s(f) × 1 mm씩 이동. 5프레임에서 가장 빠르고 뒤는 느리게 김
function rampSamples(): PathSample[] {
  const out: PathSample[] = [];
  let x = 0;
  for (let f = 0; f <= 30; f++) {
    const s = 1 + 9 * Math.exp(-(((f - 5) / 2) ** 2));
    if (f > 0) x += s * 0.001;
    out.push({ frame: f, p: [x, 0, 0] });
  }
  return out;
}

test("D4 고리 수 = 구간 수 + 1", () => {
  const r = pathSpeedRatios(rampSamples(), HZ)!;
  assert.equal(r.ratio.length, r.segs + 1);
});

test("D4 가장 빨간 고리가 최고 속력 프레임 위치에 칠해짐", () => {
  const samples = rampSamples();
  const r = pathSpeedRatios(samples, HZ)!;
  const k = r.ratio.indexOf(Math.max(...r.ratio));
  const ringX = r.curve.getPointAt(k / r.segs).x;
  const peakX = samples[5].p[0];
  // 최고 속력 근처 한 프레임 이동 ≈ 10 mm. 그 절반 안이어야 같은 자리
  assert.ok(Math.abs(ringX - peakX) < 0.005, `고리 ${k} x=${ringX.toFixed(4)} vs 최고 속력 프레임 x=${peakX.toFixed(4)}`);
});

test("D4 결측 프레임을 건너뛴 구간도 실제 프레임 간격으로 속력 계산", () => {
  // 등속 10 mm/프레임, 4번 프레임 결측
  const samples: PathSample[] = [0, 1, 2, 3, 5, 6, 7, 8].map((f) => ({ frame: f, p: [f * 0.01, 0, 0] }));
  const r = pathSpeedRatios(samples, HZ)!;
  const min = Math.min(...r.ratio);
  assert.ok(min > 0.99, `등속인데 색 비율 최소 ${min.toFixed(3)}`);
});
