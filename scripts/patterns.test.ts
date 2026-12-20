// lib/patterns.ts 시험: 퍼널 실데이터(351/411 · 122/677), 열지도 집계(5건 미만 비활성 · 주의 칸 · 칸 합계), 드릴다운 주소 → 탐색 목록 건수 일치, CSV 수식 주입 방어
// 실행: node --import ./scripts/ts-resolve.mjs --test --experimental-strip-types --no-warnings scripts/patterns.test.ts

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DEFAULT_STATE, exploreHref, filterRows, parseExploreState, toExploreRows } from "../lib/explore.ts";
import { joinObp, type ObpRow } from "../lib/obp.ts";
import {
  csvCell,
  csvFileName,
  fallsWithLevel,
  heatGrid,
  lowestCell,
  lowestLevel,
  metricsFor,
  obpCsv,
  parseMetric,
  patternsSummary,
  WARN_IN_ORDER_PCT,
} from "../lib/patterns.ts";
import { MIN_HEAT_SAMPLE } from "../lib/viz.ts";

const read = (p: string) => JSON.parse(readFileSync(new URL(`../public/data/${p}`, import.meta.url), "utf8"));
const DATA = joinObp(read("chain-ref.json"), read("bat-ref.json"));
const SUM = patternsSummary(DATA);

// ---------- 퍼널 ----------

test("퍼널 실데이터: 투구 351/411(2단계 이탈 60 · 3단계 0), 타격 122/677(3단계 이탈 511)", () => {
  assert.deepEqual(
    { total: SUM.pitch.funnel.total, s2: SUM.pitch.funnel.stage2, s3: SUM.pitch.funnel.stage3, d2: SUM.pitch.funnel.drop2, d3: SUM.pitch.funnel.drop3 },
    { total: 411, s2: 351, s3: 351, d2: 60, d3: 0 },
  );
  assert.deepEqual(
    { total: SUM.swing.funnel.total, s2: SUM.swing.funnel.stage2, s3: SUM.swing.funnel.stage3, d2: SUM.swing.funnel.drop2, d3: SUM.swing.funnel.drop3 },
    { total: 677, s2: 633, s3: 122, d2: 44, d3: 511 },
  );
});

test("리그별 3단계 통과: 합이 전체와 같고, 타격 마이너는 47스윙 중 3건으로 가장 낮음", () => {
  for (const m of ["pitch", "swing"] as const) {
    const s = SUM[m];
    assert.equal(s.levels.reduce((a, l) => a + l.n, 0), s.funnel.total);
    assert.equal(s.levels.reduce((a, l) => a + l.pass, 0), s.funnel.stage3);
  }
  assert.deepEqual(lowestLevel(SUM.swing.levels), { level: "milb", n: 47, pass: 3 });
  assert.equal(fallsWithLevel([{ level: "a", n: 10, pass: 9 }, { level: "b", n: 10, pass: 5 }, { level: "c", n: 0, pass: 0 }, { level: "d", n: 4, pass: 1 }]), true);
  assert.equal(fallsWithLevel([{ level: "a", n: 10, pass: 5 }, { level: "b", n: 10, pass: 5 }]), false);
});

// ---------- 열지도 ----------

test(`열지도: 표본 ${MIN_HEAT_SAMPLE}건 미만 칸은 값이 없음(비활성), 이상이면 값이 있음`, () => {
  for (const m of ["pitch", "swing"] as const) {
    for (const metric of metricsFor(m)) {
      const g = SUM[m].grids[metric]!;
      assert.equal(g.rows.length, 4);
      for (const c of g.rows.flatMap((r) => r.cells)) {
        assert.equal(c.value == null, c.n < MIN_HEAT_SAMPLE, `${m} ${metric} ${c.level} ${c.bucket} n=${c.n}`);
      }
    }
  }
  // 실데이터에서 확인한 칸: 투구 마이너 135~140(2건) · 고교 140~145(0건)는 비활성, 대학 135~140(87건)은 값 있음
  const cell = (level: string, bucket: string) => SUM.pitch.grids.inOrder!.rows.find((r) => r.level === level)!.cells.find((c) => c.bucket === bucket)!;
  assert.deepEqual([cell("milb", "2").n, cell("milb", "2").value], [2, null]);
  assert.deepEqual([cell("high_school", "3").n, cell("high_school", "3").value], [0, null]);
  assert.equal(cell("college", "2").n, 87);
  assert.ok(cell("college", "2").value != null);
});

test("열지도: 칸 합계 = 리그 · 속도가 있는 기록 수(타격은 타구 속도 없는 5건 제외)", () => {
  const sum = (m: "pitch" | "swing") => SUM[m].grids.inOrder!.rows.flatMap((r) => r.cells).reduce((a, c) => a + c.n, 0);
  assert.equal(sum("pitch"), 411);
  assert.equal(sum("swing"), 677 - 5);
});

test(`열지도: 주의 칸은 투구 · 정상 연쇄 비율 ${WARN_IN_ORDER_PCT}% 미만만, 최소 · 최대는 값 있는 칸 기준`, () => {
  const g = SUM.pitch.grids.inOrder!;
  const cells = g.rows.flatMap((r) => r.cells);
  for (const c of cells) assert.equal(c.warn, c.value != null && c.value < WARN_IN_ORDER_PCT);
  const vals = cells.map((c) => c.value).filter((v): v is number => v != null);
  assert.equal(g.min, Math.min(...vals));
  assert.equal(g.max, Math.max(...vals));
  assert.equal(lowestCell(g)!.value, g.min);
  for (const metric of ["tp", "sepMax"] as const) assert.ok(SUM.pitch.grids[metric]!.rows.flatMap((r) => r.cells).every((c) => !c.warn));
  assert.ok(SUM.swing.grids.inOrder!.rows.flatMap((r) => r.cells).every((c) => !c.warn));
});

test("열지도: 값 형식(비율 정수 %, tp 정수 ms, 분리각 소수 1자리), 지표 판별", () => {
  const rows: ObpRow[] = [10, 11, 12, 13, 14].map((tp, i) => ({
    id: `pitch-${i}`, mode: "pitch", level: "college", hand: "R", kmh: 137, pelvis: -80, torso: -60, arm: 0,
    tp: tp + 0.4, at: 50, ha: 0, inOrder: i !== 0, sepMax: 50.04 + i, sepFoot: null, kneeFoot: null, footMs: null, batSpeedKmh: null, attackDeg: null,
  }));
  const c = (metric: "inOrder" | "tp" | "sepMax") => heatGrid(rows, "pitch", metric).rows[1].cells[2].value;
  assert.equal(c("inOrder"), 80);
  assert.equal(c("tp"), 12);
  assert.equal(c("sepMax"), 52);
  assert.equal(heatGrid(rows.slice(0, 4), "pitch", "inOrder").rows[1].cells[2].value, null);
  assert.equal(parseMetric("attack", "pitch"), "inOrder");
  assert.equal(parseMetric("attack", "swing"), "attack");
  assert.equal(parseMetric(null, "swing"), "inOrder");
});

test("드릴다운: 칸 주소로 연 탐색 목록 건수 = 칸 표본 수, 이탈 버튼 = 전체 − 3단계", () => {
  const rows = toExploreRows(DATA, null);
  for (const m of ["pitch", "swing"] as const) {
    for (const r of SUM[m].grids.inOrder!.rows) {
      for (const c of r.cells) {
        const href = exploreHref({ mode: m, level: c.level, bucket: c.bucket, unique: false });
        const s = parseExploreState(new URLSearchParams(href.split("?")[1]));
        // 선수 번호를 아는 경우(대표 1건 끔)에도 건수가 같아야 함
        assert.equal(filterRows(rows, s, true).length, c.n, href);
      }
    }
    const broken = parseExploreState(new URLSearchParams(exploreHref({ mode: m, broken: true, unique: false }).split("?")[1]));
    assert.equal(filterRows(rows, broken, true).length, SUM[m].funnel.total - SUM[m].funnel.stage3);
  }
  assert.equal(exploreHref({ mode: "swing", level: "college", bucket: "1", unique: false }), "/explore?m=swing&lv=college&b=1&u=0");
  assert.deepEqual({ ...DEFAULT_STATE }, parseExploreState(new URLSearchParams()));
});

// ---------- CSV ----------

test("CSV 칸: 수식 시작 문자(= + - @ 탭 CR)로 시작하는 글자 앞에 ' , 숫자는 그대로", () => {
  assert.equal(csvCell("=HYPERLINK(\"x\")"), `"'=HYPERLINK(""x"")"`);
  assert.equal(csvCell("+1"), "'+1");
  assert.equal(csvCell("-1+2"), "'-1+2");
  assert.equal(csvCell("@SUM(A1)"), "'@SUM(A1)");
  assert.equal(csvCell("\tcmd"), "'\tcmd");
  assert.equal(csvCell("\rcmd"), `"'\rcmd"`);
  assert.equal(csvCell(-83.3), "-83.3");
  assert.equal(csvCell(true), "true");
  assert.equal(csvCell("a,b"), `"a,b"`);
  assert.equal(csvCell(null), "");
  assert.equal(csvCell(Number.NaN), "");
});

test("CSV 파일: BOM + 머리 줄 + 기록 줄 + 출처 줄, 타격은 배트 속도 · 어택 앵글 열 추가", () => {
  const p = obpCsv(DATA.pitch, "pitch");
  assert.ok(p.startsWith("\uFEFFid,mode,level,hand,speed_kmh,pelvis_ms,torso_ms,arm_ms,tp_ms,at_ms,in_order,sep_max_deg,knee_foot_deg\n"));
  const lines = p.split("\n");
  assert.equal(lines.length, 411 + 2);
  assert.equal(lines[1], "pitch-1031_2,pitch,college,R,145.5,-83.3,-63.9,5.6,19.4,69.4,true,55.3,115.8");
  assert.match(lines.at(-1)!, /^# source: OpenBiomechanics Project \(Driveline Baseball\) · CC BY-NC-SA 4\.0$/);
  const s = obpCsv(DATA.swing, "swing").split("\n");
  assert.equal(s.length, 677 + 2);
  assert.ok(s[0].endsWith(",bat_speed_kmh,attack_deg"));
  assert.equal(s[0].split(",").length, s[1].split(",").length);
  assert.equal(csvFileName("swing", 677), "baseball-chain-swing-677.csv");
});
