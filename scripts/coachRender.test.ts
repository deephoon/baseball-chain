// 코칭 화면 부품 렌더 시험(react-dom/server renderToStaticMarkup). 실제 코칭 JSON으로 그린 HTML에서 숫자 · 라벨 · 문구 확인
// 실행: node --import ./scripts/ts-resolve.mjs --test --experimental-strip-types --no-warnings scripts/coachRender.test.ts

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { battedBall, parseCoach, type CoachData } from "../lib/coach.ts";
import { cuePositions, launchParts } from "../components/coach/model.ts";
import { BattedBall } from "../components/coach/BattedBall.tsx";
import { Repeatability } from "../components/coach/Repeatability.tsx";
import { Limits } from "../components/coach/Limits.tsx";
import { COPY } from "../components/coach/copy.ts";
import RangeBar from "../components/RangeBar.tsx";

const root = new URL("../", import.meta.url);
const readJson = (p: string) => JSON.parse(readFileSync(new URL(p, root), "utf8"));
const DATA: Record<"pitch" | "swing", CoachData> = {
  pitch: parseCoach(readJson("public/data/coach/pitch.json")),
  swing: parseCoach(readJson("public/data/coach/swing.json")),
};
// 태그를 빼고 화면 글자만
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");
// 증가량처럼 읽히는 "+숫자"
const INCREMENT = /[+＋]\s*\d/;

function renderBatted(id: string): string {
  const d = DATA.swing;
  const e = d.trials[id];
  return renderToStaticMarkup(
    createElement(BattedBall, {
      result: battedBall(d, e.v),
      parts: launchParts(d.batted, e.v),
      batSpeedMph: e.outcome,
      batSpeedEvidence: d.outcome.evidence,
      machineMph: d.batted!.machine_mph,
    }),
  );
}

// ---------- H1: 타구 패널에 증가량 숫자 없음, 통계 값은 근거와 한계에만 ----------

test("H1 BattedBall: 렌더 결과에 '+숫자'(증가량 표기) 없음", () => {
  const ids = Object.keys(DATA.swing.trials);
  let withParts = 0;
  for (const id of ids) {
    const t = text(renderBatted(id));
    assert.ok(!INCREMENT.test(t), `${id}: ${t.match(/.{0,30}[+＋]\s*\d.{0,20}/)?.[0]}`);
    // 스윙 단위 기울기 숫자(1.12)가 타구 패널 본문에 나오지 않음
    assert.ok(!/1\.12|0\.96|1\.32/.test(t), `${id} 기울기 숫자`);
    if (launchParts(DATA.swing.batted, DATA.swing.trials[id].v)) withParts++;
  }
  assert.ok(withParts > 100, `발사각 몫이 그려진 시행 ${withParts}`);
});

// N1(R-10): 타구 기울기는 PREREG D "기술만". 사전 등록에 없는 연관 등급 대신 표본(측정 선수 수 · 스윙 수)과 성격(설명용)만
test("N1 BattedBall: 연관 등급 없이 '설명용 · 측정 선수 N명 · 스윙 M개'(N = ev_slope.n_athletes), 방향 문장은 자료 부호대로", () => {
  const ev = DATA.swing.batted!.ev_slope;
  const t = text(renderBatted(Object.keys(DATA.swing.trials)[0]));
  assert.ok(!/연관\s*(강|중|약)/.test(t), t);
  assert.ok(t.includes(`설명용 · 측정 선수 ${ev.n_athletes}명 · 스윙 ${ev.n}개`), t);
  assert.equal(ev.n_athletes, 86);
  // 두 기울기 95% 범위가 모두 0보다 큼 → 같은 선수 안 · 스윙 전체 모두 같은 방향 문장
  assert.ok(ev.ci[0] > 0 && ev.within_ci[0] > 0);
  assert.ok(t.includes("같은 선수 안에서도, 여러 선수의 스윙을 함께 놓고 봐도 배트 속도가 빠른 스윙에서 타구 속도가 빨랐어요"), t);
});

test("N1 slopeText: 방향은 95% 범위 부호대로(0을 포함하면 뚜렷하지 않음), 등급 낱말 · 숫자 없음", () => {
  const base = { slope: 1.1, ci: [0.9, 1.3] as [number, number], within_slope: 0.5, within_ci: [0.3, 0.7] as [number, number], n: 570, n_athletes: 86 };
  assert.match(COPY.slopeText(base), /같은 선수 안에서도, 여러 선수의 스윙을 함께 놓고 봐도 .*빨랐어요/);
  const mixed = COPY.slopeText({ ...base, within_slope: 0.1, within_ci: [-0.1, 0.3] });
  assert.match(mixed, /여러 선수의 스윙을 함께 놓고 보면 .*빨랐어요/);
  assert.match(mixed, /같은 선수 안에서는 .*뚜렷한 방향이 없었어요/);
  const neg = COPY.slopeText({ ...base, slope: -1, ci: [-1.2, -0.8], within_slope: -0.5, within_ci: [-0.7, -0.3] });
  assert.match(neg, /느렸어요/);
  for (const s of [COPY.slopeText(base), mixed, neg]) assert.ok(!/연관\s*(강|중|약)/.test(s) && !/\d/.test(s), s);
});

// N3(R-01 · R-10): 근거와 한계에도 기울기 · 계수 숫자 없음(숫자는 REPORT.md에만). 비교는 자료 방향대로 말로만
test("N3 Limits(swing): 기울기 · 발사각 계수 숫자 없음, 같은 선수 안 · 스윙 전체 비교 문장은 자료 방향과 일치", () => {
  const b = DATA.swing.batted!;
  const t = text(renderToStaticMarkup(createElement(Limits, { data: DATA.swing, motion: "swing" })));
  const ev = b.ev_slope;
  const nums = [ev.slope, ...ev.ci, ev.within_slope, ...ev.within_ci].map((v) => v.toFixed(2));
  for (const c of [b.la_model.coef, b.la_model_mocap!.coef]) nums.push(c.intercept.toFixed(1), c.attack_angle.toFixed(2), c.contact_depth.toFixed(2));
  // 다중 비교 기준 "BH q 0.10"은 계수가 아니라 빼고 봄(접촉 깊이 계수 0.10과 글자가 같음)
  const body = t.replace("BH q 0.10", "BH q");
  for (const n of nums) assert.ok(!body.includes(n), `${n} in ${body}`);
  assert.ok(!/기울기|계수/.test(t), t);
  assert.ok(!INCREMENT.test(t), t);
  // 같은 선수 안 0.49 < 스윙 단위 1.12 → "약했어요"
  assert.ok(ev.within_slope < ev.slope);
  assert.ok(t.includes("같은 선수 안에서 본 관계가 스윙 전체로 본 관계보다 약했어요"), t);
  // 같은 선수 안 기울기를 "선수 사이"로 부르지 않음
  assert.ok(!t.includes("선수 사이 · 스윙 단위"), t);
  const p = text(renderToStaticMarkup(createElement(Limits, { data: DATA.pitch, motion: "pitch" })));
  assert.ok(!p.includes("스윙 전체로 본 관계"));
});

test("N3 limitsSlope: 같은 선수 안 ≥ 스윙 단위면 '약하지 않았어요'(자료 방향과 일치), 숫자 없음", () => {
  const weak = COPY.limitsSlope({ slope: 1, within: 0.4 });
  const notWeak = COPY.limitsSlope({ slope: 1, within: 1.2 });
  assert.match(weak, /약했어요/);
  assert.match(notWeak, /약하지 않았어요/);
  for (const s of [weak, notWeak]) assert.ok(!/\d/.test(s), s);
});

// ---------- (b) 접촉 깊이 표시: 화면마다 같은 엔진 형식("키의 4.3%") ----------

test("(b) BattedBall: 접촉 깊이는 '키의 N.N%'(엔진 formatValue), '키 대비 비율' 소수 표기 없음", () => {
  const id = Object.keys(DATA.swing.trials).find((k) => launchParts(DATA.swing.batted, DATA.swing.trials[k].v)?.depth.unit === "fraction")!;
  const t = text(renderBatted(id));
  assert.match(t, /접촉 깊이 키의 -?\d+\.\d%/);
  assert.ok(!t.includes("(키 대비 비율)"), t);
});

// ---------- H2: 재현성 수치(ICC · 같은 날 · MDC95 · 빠른−느린) 묶음마다 근거 라벨 ----------

// 행마다 두 칸: 지표(이름 · 값 · 지표 근거) | 재현성 수치. 둘째 칸 HTML
function repeatCells(html: string): { metric: string; stats: string }[] {
  return html
    .split("<li ")
    .slice(1)
    .map((li) => {
      const k = li.indexOf('<div class="flex min-w-0 flex-col');
      assert.ok(k > 0, li.slice(0, 200));
      return { metric: li.slice(0, k), stats: li.slice(k) };
    });
}

test("H2 Repeatability: 재현성 수치 칸마다 '계산' 라벨, 지표 값 옆 지표 근거 라벨 유지(투구 · 타격 각 시행)", () => {
  let rows = 0;
  for (const motion of ["pitch", "swing"] as const) {
    const d = DATA[motion];
    for (const id of Object.keys(d.trials).slice(0, 25)) {
      const positions = cuePositions(d, id);
      const cells = repeatCells(renderToStaticMarkup(createElement(Repeatability, { positions, data: d })));
      assert.equal(cells.length, positions.length);
      cells.forEach((c, i) => {
        rows++;
        // 수치가 실제로 있는 칸만 의미 있음
        assert.match(text(c.stats), /\d/);
        assert.match(c.stats, /<span class="badge ev-c">계산<\/span>/, `${id} ${positions[i].code}`);
        assert.match(c.metric, new RegExp(`<span class="badge [^"]+">${positions[i].evidence}</span>`), `${id} ${positions[i].code} 지표 근거`);
      });
    }
  }
  assert.ok(rows > 100, String(rows));
});

// ---------- (c) 재현성 숫자: 같은 단위는 같은 소수 자리 ----------

test("(c) Repeatability: 한 화면 안 같은 단위 숫자는 소수 자리 수가 같음", () => {
  for (const motion of ["pitch", "swing"] as const) {
    const d = DATA[motion];
    for (const id of Object.keys(d.trials).slice(0, 25)) {
      const t = text(renderToStaticMarkup(createElement(Repeatability, { positions: cuePositions(d, id), data: d })));
      const digits = new Map<string, Set<number>>();
      for (const m of t.matchAll(/(-?\d+(?:\.(\d+))?)\s?(°\/s|°|ms|J\/kg|N\/BW|BW·s|BW|m\/s)(?![\w/])/g)) {
        const u = m[3];
        if (!digits.has(u)) digits.set(u, new Set());
        digits.get(u)!.add(m[2]?.length ?? 0);
      }
      for (const [u, s] of digits) assert.equal(s.size, 1, `${motion} ${id} ${u}: 소수 자리 ${[...s].join(", ")}`);
    }
  }
});

// ---------- 질문 결정 2: 축 밖 값 표시 ----------

test("Q2 RangeBar: 축 밖 값이면 끝에 화살표 + '축 밖 값(실제 N)' 라벨, 축 안이면 없음", () => {
  const st = { n: 95, min: 107.4, p10: 118.7, p25: 122.5, med: 133.4, p75: 144.9, p90: 150.9, max: 159 };
  const fmt = (v: number) => v.toFixed(1);
  const hi = renderToStaticMarkup(createElement(RangeBar, { value: 400, stats: st, format: fmt }));
  assert.match(hi, /축 밖 값\(실제 400\.0\)/);
  assert.match(hi, /data-clamped="high"/);
  const lo = renderToStaticMarkup(createElement(RangeBar, { value: -100, stats: st, format: fmt }));
  assert.match(lo, /축 밖 값\(실제 -100\.0\)/);
  assert.match(lo, /data-clamped="low"/);
  const inside = renderToStaticMarkup(createElement(RangeBar, { value: 130, stats: st, format: fmt }));
  assert.ok(!inside.includes("축 밖 값") && !inside.includes("data-clamped"));
});

// N6: 비교 대상 B가 축 밖이면 B도 끝에 고정된 사실을 화살표 · 툴팁으로 알림(A와 같은 방식)
test("N6 RangeBar: B가 축 밖이면 B 화살표(data-clamped-b) + '축 밖 값(실제 N)' 툴팁, 축 안이면 없음", () => {
  const st = { n: 95, min: 107.4, p10: 118.7, p25: 122.5, med: 133.4, p75: 144.9, p90: 150.9, max: 159 };
  const fmt = (v: number) => v.toFixed(1);
  const hi = renderToStaticMarkup(createElement(RangeBar, { value: 130, valueB: 400, stats: st, format: fmt }));
  assert.match(hi, /data-clamped-b="high"/);
  assert.match(hi, /비교 대상 B: 400\.0 · 축 밖 값\(실제 400\.0\)/);
  const lo = renderToStaticMarkup(createElement(RangeBar, { value: 130, valueB: -100, stats: st, format: fmt }));
  assert.match(lo, /data-clamped-b="low"/);
  const inside = renderToStaticMarkup(createElement(RangeBar, { value: 130, valueB: 140, stats: st, format: fmt }));
  assert.ok(!inside.includes("data-clamped-b") && !inside.includes("축 밖 값"));
});
