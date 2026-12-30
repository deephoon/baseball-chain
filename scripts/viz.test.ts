// lib/viz.ts 시험: 체인 스트립 겹침 해소 · 역전선, 타이밍 라벨 겹침, 범위 막대 축, 히트맵 단계
// 실행: node --import ./scripts/ts-resolve.mjs --test --experimental-strip-types --no-warnings scripts/viz.test.ts

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as viz from "../lib/viz.ts";
import { CHAIN_AXIS, chainStripLayout, heatRampIndex, rangeBarLayout, timingLayout, HM_RAMP } from "../lib/viz.ts";

const ys = (l: ReturnType<typeof chainStripLayout>) => Object.fromEntries(l.dots.map((d) => [d.key, d.y]));

test("체인 스트립: 팔 · 손 0 ms 동시 피크는 위아래로 갈라짐(팔 위 · 손 아래)", () => {
  const l = chainStripLayout({ pelvis: -64, torso: -58, arm: 0, tp: 6, at: 58 }, "pitch");
  const y = ys(l);
  assert.equal(l.dots[2].x, l.dots[3].x);
  assert.equal(y.arm, 12 - 4.2);
  assert.equal(y.hand, 12 + 4.2);
  // 골반 · 몸통(6 ms 차 ≈ 4.9px)도 가까워 갈라짐
  assert.ok(y.pelvis < y.torso);
  assert.deepEqual(l.reversals, []);
});

test("체인 스트립: 멀리 떨어진 점은 가운데 줄 그대로", () => {
  const y = ys(chainStripLayout({ pelvis: -120, torso: -70, arm: -30, tp: 50, at: 40 }, "pitch"));
  assert.deepEqual(y, { pelvis: 12, torso: 12, arm: 12, hand: 12 });
});

test("체인 스트립: 역전 구간에만 연결선(tp < 0 → 골반-몸통, at < 0 → 몸통-팔)", () => {
  const a = chainStripLayout({ pelvis: -69, torso: -78, arm: 0, tp: -9, at: 78 }, "pitch");
  assert.deepEqual(a.reversals.map(([p, q]) => `${p.key}-${q.key}`), ["pelvis-torso"]);
  const b = chainStripLayout({ pelvis: -47, torso: 17, arm: 6, tp: 64, at: -11 }, "swing");
  assert.deepEqual(b.reversals.map(([p, q]) => `${p.key}-${q.key}`), ["torso-arm"]);
});

// P2: 축은 동작별(투구 -150 ~ +30, 타격 -200 ~ +60 ms). 표시 범위 밖은 끝에 고정하고 clamped로 알림
test("체인 스트립: 표시 범위 밖은 끝에 고정", () => {
  const l = chainStripLayout({ pelvis: -400, torso: -60, arm: 90, tp: 340, at: 150 }, "pitch", 168);
  assert.equal(l.dots[0].x, 10);
  assert.equal(l.dots[2].x, 158);
  assert.deepEqual(l.dots.map((d) => d.clamped), ["low", null, "high", null]);
});

test("타이밍 트랙: 이웃 점이 34px보다 가까우면 앞 점 위 · 뒤 점 아래로 숫자 분리", () => {
  const l = timingLayout({ pelvis: -83, torso: -64, arm: 6 }, "pitch");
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

// 질문 결정 2: 표시 범위 밖은 끝에 고정하고 그 사실을 clamped로 알림(막대에 화살표 · "표시 범위 밖(실제 N)")
test("Q2 rangeBarLayout: 표시 범위 밖이면 clamped low · high, 축 안이면 null", () => {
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

test("히트맵 단계: 최소 0 · 최대 5, 최소 = 최대면 가운데", () => {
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

// ---------- P2: 체인 스트립 · 타이밍 트랙 축(동작별) · 축 밖 표시, 자료 전수 ----------

const CHAIN_REF = JSON.parse(readFileSync(new URL("../public/data/chain-ref.json", import.meta.url), "utf8")) as Record<"pitch" | "swing", { id: string; pelvis: number; torso: number; arm: number; tp: number; at: number }[]>;

test("P2 축: 투구 · 타격 각각 chain-ref.json 실제 행(골반 · 몸통 · 팔 모두)의 95% 이상이 축 안", () => {
  for (const motion of ["pitch", "swing"] as const) {
    const rows = CHAIN_REF[motion];
    const { min, max } = CHAIN_AXIS[motion];
    const inside = rows.filter((r) => [r.pelvis, r.torso, r.arm].every((t) => t >= min && t <= max)).length;
    assert.ok(rows.length > 400, `${motion} ${rows.length}`);
    assert.ok(inside / rows.length >= 0.95, `${motion}: ${inside}/${rows.length}`);
  }
});

// viz.ts에서 축을 쓰는 레이아웃 함수 전부(이름이 *Layout인 내보낸 함수, 히트맵 단계 제외)가 축 밖 판정을 돌려줌
// 새 레이아웃 함수가 생기면 이 목록에 사례를 넣어야 통과
const AXIS_LAYOUTS: Record<string, () => { inside: unknown[]; outside: unknown[] }> = {
  chainStripLayout: () => ({
    inside: chainStripLayout({ pelvis: -80, torso: -60, arm: 5, tp: 20, at: 65 }, "pitch").dots.map((d) => d.clamped),
    outside: chainStripLayout({ pelvis: -400, torso: -60, arm: 90, tp: 340, at: 150 }, "pitch").dots.map((d) => d.clamped),
  }),
  timingLayout: () => ({
    inside: timingLayout({ pelvis: -80, torso: -60, arm: 5 }, "swing").dots.map((d) => d.clamped),
    outside: timingLayout({ pelvis: -400, torso: -60, arm: 90 }, "swing").dots.map((d) => d.clamped),
  }),
  rangeBarLayout: () => {
    const st = { n: 95, min: 107.4, p10: 118.7, p25: 122.5, med: 133.4, p75: 144.9, p90: 150.9, max: 159 };
    const a = rangeBarLayout(130, st, 230, 140);
    const b = rangeBarLayout(400, st, 230, -100);
    return { inside: [a.clamped, a.clampedB], outside: [b.clamped, b.clampedB] };
  },
};

test("P2 전수: viz.ts의 축 레이아웃 함수 모두 축 밖 판정(low · high)을 돌려주고, 축 안이면 null", () => {
  const layouts = Object.entries(viz)
    .filter(([k, v]) => typeof v === "function" && /Layout$/.test(k))
    .map(([k]) => k)
    .sort();
  assert.deepEqual(layouts, Object.keys(AXIS_LAYOUTS).sort(), "레이아웃 함수 목록");
  for (const [name, run] of Object.entries(AXIS_LAYOUTS)) {
    const { inside, outside } = run();
    assert.ok(inside.every((c) => c === null), `${name} inside ${inside}`);
    assert.ok(outside.includes("low") && outside.includes("high"), `${name} outside ${outside}`);
  }
});

test("P2 자료 전수: 투구 · 타격 모든 행에서 축 밖 점만 clamped, 축 안 점은 끝에 붙지 않음(체인 스트립 · 타이밍 트랙)", () => {
  for (const motion of ["pitch", "swing"] as const) {
    const { min, max } = CHAIN_AXIS[motion];
    for (const r of CHAIN_REF[motion]) {
      const s = chainStripLayout(r, motion, 168);
      const t = timingLayout(r, motion);
      for (const l of [s, t]) {
        for (const d of l.dots) {
          const want = d.t < min ? "low" : d.t > max ? "high" : null;
          assert.equal(d.clamped, want, `${motion} ${r.id} ${d.key} ${d.t}`);
        }
      }
      // 축 안 점은 양끝(10 · 158) 사이 안쪽
      for (const d of s.dots) if (!d.clamped) assert.ok(d.x >= 10 && d.x <= 158, `${r.id} ${d.key} ${d.x}`);
    }
  }
  // 리뷰어 예시: swing-103_3 몸통(-172 ms) → 팔(-181 ms) 역전선 길이가 0이 아님
  const r = CHAIN_REF.swing.find((x) => x.id === "swing-103_3")!;
  const l = chainStripLayout(r, "swing");
  const [a, b] = l.reversals.find(([p, q]) => p.key === "torso" && q.key === "arm")!;
  assert.ok(Math.abs(a.x - b.x) > 1, `역전선 길이 ${Math.abs(a.x - b.x)}`);
  // 골반 -242 ms는 축 밖 표시
  assert.equal(l.dots[0].clamped, "low");
});

test("P2 렌더: ChainStrip · TimingRow가 축 밖 점에 끝 화살표 + '표시 범위 밖(실제 N ms)'(툴팁 · aria), 축 안이면 없음", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { default: ChainStrip } = await import("../components/ChainStrip.tsx");
  const { TimingRow, TimingAxis } = await import("../components/TimingTrack.tsx");
  const out = { pelvis: -400, torso: -60, arm: 90, tp: 340, at: 150 };
  const ok = { pelvis: -80, torso: -60, arm: 5, tp: 20, at: 65 };
  const s1 = renderToStaticMarkup(createElement(ChainStrip, { chain: out, inOrder: true, motion: "pitch" }));
  assert.match(s1, /data-clamped="low"/);
  assert.match(s1, /data-clamped="high"/);
  assert.match(s1, /aria-label="[^"]*골반 표시 범위 밖\(실제 -400 ms\)[^"]*팔 표시 범위 밖\(실제 \+90 ms\)/);
  assert.match(s1, /<title>골반 표시 범위 밖\(실제 -400 ms\)<\/title>/);
  const s2 = renderToStaticMarkup(createElement(ChainStrip, { chain: ok, inOrder: true, motion: "pitch" }));
  assert.ok(!s2.includes("data-clamped") && !s2.includes("표시 범위 밖"));
  const t1 = renderToStaticMarkup(createElement(TimingRow, { title: "A", chain: out, motion: "swing" }));
  assert.match(t1, /data-clamped="low"/);
  assert.match(t1, /aria-label="[^"]*골반 표시 범위 밖\(실제 -400 ms\)/);
  assert.match(t1, /title="팔 표시 범위 밖\(실제 \+90 ms\)"/);
  const t2 = renderToStaticMarkup(createElement(TimingRow, { title: "A", chain: ok, motion: "swing" }));
  assert.ok(!t2.includes("data-clamped") && !t2.includes("표시 범위 밖"));
  // 축 눈금은 동작별 축 왼끝부터
  assert.match(renderToStaticMarkup(createElement(TimingAxis, { motion: "swing" })), /-200 ms/);
  assert.match(renderToStaticMarkup(createElement(TimingAxis, { motion: "pitch" })), /-150 ms/);
});

// ---------- Q4: 세 점 이상이 몰려도 라벨 · 점이 겹치지 않음(모든 점 쌍), 같은 끝 축 밖 화살표는 차례로 안쪽 ----------

// 라벨 글자 폭 추정(10.5px 고정폭 글꼴: 한글 1em, 그 외 0.6em). 구현과 따로 둔 시험 쪽 기준
const glyphW = (ch: string) => (/[가-힣]/.test(ch) ? 10.5 : 6.3);
const halfW = (s: string) => [...s].reduce((a, ch) => a + glyphW(ch), 0) / 2;
// 같은 줄 라벨 중심 사이 최소 간격: 기존 34px, 긴(합친) 라벨은 두 라벨 반폭 합 + 2px
const LABEL_MIN_GAP = 34;
const needGap = (a: string, b: string) => Math.max(LABEL_MIN_GAP, halfW(a) + halfW(b) + 2);
type TLabel = { keys: string[]; x: number; y: number; text: string };
type TDot = { key: string; t: number; x: number; y: number; labelY?: number; clamped: "low" | "high" | null; group?: number; arrow?: number };
// 새 레이아웃은 labels(합친 라벨 포함) · 점 group · arrow(같은 끝 순번)를 줌
// 예전 레이아웃(점마다 labelY)이면 점마다 라벨 하나 · group 없음 · 화살표 순번 모두 0(left:0 · right:0)으로 읽음
function timingLabels(l: { dots: TDot[]; labels?: TLabel[] }): TLabel[] {
  if (l.labels) return l.labels;
  return l.dots.map((d) => ({ keys: [d.key], x: d.x, y: d.labelY!, text: d.key === "hand" ? "0" : `${Math.round(d.t)}` }));
}
const groupOf = (d: TDot, i: number) => d.group ?? -1 - i;

test("Q4 전수: chain-ref 투구 · 타격 모든 행 타이밍 트랙에서 같은 줄 라벨 쌍 |dx| ≥ 최소 간격, 겹치는 점 쌍은 줄이 다르거나 합쳐 표시, 같은 끝 화살표 순번 모두 다름", () => {
  const bad = { label: [] as string[], dot: [] as string[], arrow: [] as string[], cover: [] as string[] };
  for (const motion of ["pitch", "swing"] as const) {
    for (const r of CHAIN_REF[motion]) {
      const l = timingLayout(r, motion) as unknown as { dots: TDot[]; labels?: TLabel[] };
      const labels = timingLabels(l);
      // 모든 점이 라벨 하나에 꼭 한 번 들어감(합친 라벨 포함)
      const covered = labels.flatMap((x) => x.keys).sort();
      if (covered.join() !== ["arm", "hand", "pelvis", "torso"].join()) bad.cover.push(`${r.id} ${covered}`);
      for (let i = 0; i < labels.length; i++)
        for (let j = i + 1; j < labels.length; j++) {
          const a = labels[i];
          const b = labels[j];
          if (Math.abs(a.y - b.y) < 8 && Math.abs(a.x - b.x) < needGap(a.text, b.text)) bad.label.push(`${motion} ${r.id} ${a.text}|${b.text} dx ${Math.abs(a.x - b.x).toFixed(1)}`);
        }
      l.dots.forEach((a, i) =>
        l.dots.forEach((b, j) => {
          if (j <= i || groupOf(a, i) === groupOf(b, j)) return;
          if (Math.abs(a.x - b.x) < 12.4 && Math.abs(a.y - b.y) < 6) bad.dot.push(`${motion} ${r.id} ${a.key}·${b.key}`);
        }),
      );
      for (const side of ["low", "high"] as const) {
        const ks = l.dots.filter((d) => d.clamped === side).map((d) => d.arrow ?? 0);
        if (new Set(ks).size !== ks.length) bad.arrow.push(`${motion} ${r.id} ${side} ${ks}`);
      }
    }
  }
  assert.deepEqual(
    { label: bad.label.length, dot: bad.dot.length, arrow: bad.arrow.length, cover: bad.cover.length },
    { label: 0, dot: 0, arrow: 0, cover: 0 },
    JSON.stringify({ label: bad.label.slice(0, 3), dot: bad.dot.slice(0, 3), arrow: bad.arrow.slice(0, 3), cover: bad.cover.slice(0, 3) }),
  );
});

test("Q4 전수: chain-ref 투구 · 타격 모든 행 체인 스트립에서 가까운 점 쌍(가로 8.5px 안)은 세로 5px 이상 떨어지거나 합쳐 표시, 같은 끝 화살표 순번 모두 다름", () => {
  const bad = { dot: [] as string[], arrow: [] as string[] };
  for (const motion of ["pitch", "swing"] as const) {
    for (const r of CHAIN_REF[motion]) {
      const l = chainStripLayout(r, motion) as unknown as { dots: TDot[] };
      l.dots.forEach((a, i) =>
        l.dots.forEach((b, j) => {
          if (j <= i || groupOf(a, i) === groupOf(b, j)) return;
          if (Math.abs(a.x - b.x) < 8.5 && Math.abs(a.y - b.y) < 5) bad.dot.push(`${motion} ${r.id} ${a.key}·${b.key}`);
        }),
      );
      for (const side of ["low", "high"] as const) {
        const ks = l.dots.filter((d) => d.clamped === side).map((d) => d.arrow ?? 0);
        if (new Set(ks).size !== ks.length) bad.arrow.push(`${motion} ${r.id} ${side} ${ks}`);
      }
    }
  }
  assert.deepEqual({ dot: bad.dot.length, arrow: bad.arrow.length }, { dot: 0, arrow: 0 }, JSON.stringify({ dot: bad.dot.slice(0, 3), arrow: bad.arrow.slice(0, 3) }));
});

test("Q4 모든 점 쌍: 바로 앞 점이 아니라 더 앞의 점과 가까워도 다른 줄(묶지 않고 가를 수 있으면 가름)", () => {
  // 골반 -64 · 팔 -60은 가깝고, 그 사이 순서의 몸통(0 ms)은 손(0 ms)과 가까움. 팔은 바로 앞 몸통이 아니라 골반과 겹침
  const l = chainStripLayout({ pelvis: -64, torso: 0, arm: -60, tp: 64, at: -60 }, "pitch");
  const [p, , a, h] = l.dots;
  assert.ok(Math.abs(p.x - a.x) < 8.5);
  assert.notEqual(p.y, a.y);
  assert.notEqual(p.group, a.group);
  assert.notEqual(h.y, l.dots[1].y);
});

test("Q4 리뷰 예시: swing-111_6 골반 = 팔 같은 좌표는 줄이 다르거나 한 라벨('골반 · 팔 N'), swing-25_2 같은 끝 화살표는 렌더에서 서로 다른 자리", async () => {
  const r = CHAIN_REF.swing.find((x) => x.id === "swing-111_6")!;
  const l = timingLayout(r, "swing") as unknown as { dots: TDot[]; labels?: TLabel[] };
  const labels = timingLabels(l);
  const [p, a] = [l.dots[0], l.dots[2]];
  assert.equal(p.x, a.x);
  const merged = labels.find((x) => x.keys.includes("pelvis") && x.keys.includes("arm"));
  assert.ok(merged || Math.abs(p.y - a.y) >= 6, JSON.stringify({ p, a, labels }));
  if (merged) assert.match(merged.text, /^골반 · 팔 [+-]?\d+$|^골반 [+-]?\d+ · 팔 [+-]?\d+$/);
  // 같은 끝 화살표: TimingRow 렌더에서 위치(style)가 모두 다름
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { TimingRow } = await import("../components/TimingTrack.tsx");
  const s = CHAIN_REF.swing.find((x) => x.id === "swing-25_2")!;
  const html = renderToStaticMarkup(createElement(TimingRow, { title: "A", chain: s, motion: "swing" }));
  // 위치(left · right)만 봄(색은 점마다 달라 비교에서 뺌)
  const arrows = [...html.matchAll(/data-clamped="(low|high)"[^>]*style="([^"]*)"/g)].map((m) => `${m[1]} ${/(?:left|right):[^;]*/.exec(m[2])?.[0]}`);
  assert.ok(arrows.length >= 2, html);
  assert.equal(new Set(arrows).size, arrows.length, arrows.join(" | "));
});
