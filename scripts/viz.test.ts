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

// 질문 결정 2: 축 밖 값은 끝에 고정하고 그 사실을 clamped로 알림(막대에 화살표 · "축 밖 값(실제 N)")
test("Q2 rangeBarLayout: 축 밖 값이면 clamped low · high, 축 안이면 null", () => {
  const st = { n: 95, min: 107.4, p10: 118.7, p25: 122.5, med: 133.4, p75: 144.9, p90: 150.9, max: 159 };
  type L = ReturnType<typeof rangeBarLayout> & { clamped?: unknown };
  const hi = rangeBarLayout(400, st, 230) as L;
  assert.equal(hi.clamped, "high");
  assert.equal(hi.xVal, 220);
  const lo = rangeBarLayout(-100, st, 230) as L;
  assert.equal(lo.clamped, "low");
  assert.equal(lo.xVal, 10);
  for (const v of [80, 115.8, 133.4, 180]) assert.equal((rangeBarLayout(v, st, 230) as L).clamped, null, String(v));
  // 축(약 73 ~ 193)보다 먼 값은 끝 고정
  assert.equal((rangeBarLayout(200, st, 230) as L).clamped, "high");
});

test("열지도 단계: 최소 0 · 최대 5, 최소 = 최대면 가운데", () => {
  assert.equal(heatRampIndex(60, 60, 95), 0);
  assert.equal(heatRampIndex(95, 60, 95), HM_RAMP.length - 1);
  assert.equal(heatRampIndex(77.5, 60, 95), 3);
  assert.equal(heatRampIndex(5, 5, 5), 3);
});

// ---------- G2: 단위가 작은 지표(fraction · BW·s · N/BW · J/kg · m/s)도 막대가 찌그러지지 않음 ----------

test("G2 범위 막대: 리뷰어 예시(swing-103_1 hand_path_swing)에서 10~90% 막대가 폭의 25% 이상", async () => {
  const { readFileSync } = await import("node:fs");
  const { parseCoach } = await import("../lib/coach.ts");
  const { distStats } = await import("../components/coach/model.ts");
  const d = parseCoach(JSON.parse(readFileSync(new URL("../public/data/coach/swing.json", import.meta.url), "utf8")));
  const t = d.trials["swing-103_1"];
  const st = distStats(d, "hand_path_swing", t.athlete)!;
  const l = rangeBarLayout(t.v.hand_path_swing, st, 300);
  assert.ok((l.x90 - l.x10) / 300 >= 0.25, `w300_p10_p90_px: ${(l.x90 - l.x10).toFixed(1)}`);
});

test("G2 범위 막대: 모든 코칭 지표 · 모든 시행에서 10~90% 막대가 300 px 중 40 px 이상(자료 전수)", async () => {
  const { readFileSync } = await import("node:fs");
  const { parseCoach } = await import("../lib/coach.ts");
  const { distStats } = await import("../components/coach/model.ts");
  const bad = new Map<string, number>();
  let n = 0;
  for (const motion of ["pitch", "swing"] as const) {
    const d = parseCoach(JSON.parse(readFileSync(new URL(`../public/data/coach/${motion}.json`, import.meta.url), "utf8")));
    // 분포는 선수 단위로 같아 선수마다 한 번만 계산
    const byAthlete = new Map<string, number[]>();
    for (const m of d.metrics) {
      byAthlete.clear();
      for (const t of Object.values(d.trials)) {
        const v = t.v[m.code];
        if (!Number.isFinite(v)) continue;
        const list = byAthlete.get(t.athlete);
        if (list) list.push(v);
        else byAthlete.set(t.athlete, [v]);
      }
      for (const [ath, vals] of byAthlete) {
        const st = distStats(d, m.code, ath);
        if (!st) continue;
        for (const v of vals) {
          n++;
          const w = rangeBarLayout(v, st, 300).x90 - rangeBarLayout(v, st, 300).x10;
          if (w < 40) bad.set(`${motion} ${m.code} (${m.unit})`, Math.min(bad.get(`${motion} ${m.code} (${m.unit})`) ?? Infinity, Math.round(w * 10) / 10));
        }
      }
    }
  }
  assert.ok(n > 50000, `검사 수 ${n}`);
  assert.deepEqual([...bad.entries()].slice(0, 12), []);
});

test("G2 범위 막대: 분포 폭이 0이어도 값 크기 비례 여백으로 막대 안에 그림(0이면 고정 여백)", () => {
  for (const c of [0.04, 0, 120]) {
    const st = { n: 5, min: c, p10: c, p25: c, med: c, p75: c, p90: c, max: c };
    const l = rangeBarLayout(c, st, 300);
    for (const x of [l.x10, l.x90, l.xMed, l.xVal]) assert.ok(Number.isFinite(x) && x >= 10 && x <= 290, `${c} → ${x}`);
    // 값이 분포보다 조금 크면 중앙값 오른쪽
    assert.ok(rangeBarLayout(c + Math.max(Math.abs(c) * 0.01, 1e-3), st, 300).xVal > l.xMed, String(c));
  }
});

// N6: 값 B도 축 밖이면 끝에 고정되고 clampedB로 알림
test("N6 rangeBarLayout: B가 축 밖이면 clampedB low · high, 축 안 · B 없음이면 null", () => {
  const st = { n: 95, min: 107.4, p10: 118.7, p25: 122.5, med: 133.4, p75: 144.9, p90: 150.9, max: 159 };
  type L = ReturnType<typeof rangeBarLayout> & { clampedB?: unknown };
  const hi = rangeBarLayout(130, st, 230, 400) as L;
  assert.equal(hi.clampedB, "high");
  assert.equal(hi.xB, 220);
  const lo = rangeBarLayout(130, st, 230, -100) as L;
  assert.equal(lo.clampedB, "low");
  assert.equal(lo.xB, 10);
  assert.equal((rangeBarLayout(130, st, 230, 140) as L).clampedB, null);
  assert.equal((rangeBarLayout(130, st, 230) as L).clampedB, null);
});
