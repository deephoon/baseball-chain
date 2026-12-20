// lib/obp.ts · lib/units.ts 시험: 판정 경계값, 비교군 15건 미만 확장, 연쇄 단계 집계(실데이터 351/411 · 122/677), 단위 변환 · 구간 라벨
// 실행: node --import ./scripts/ts-resolve.mjs --test --experimental-strip-types --no-warnings scripts/obp.test.ts

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// 단위 저장소 시험용 저장소: 읽기는 되고 쓰기만 실패(용량 초과 · 사생활 보호 모드)
let stored: string | null = null;
let failWrite = false;
(globalThis as { window?: unknown }).window = {
  localStorage: {
    getItem: () => stored,
    setItem: (_k: string, v: string) => {
      if (failWrite) throw new Error("QuotaExceededError");
      stored = v;
    },
  },
  addEventListener: () => {},
  removeEventListener: () => {},
};

const obp = await import("../lib/obp.ts");
const units = await import("../lib/units.ts");
const { joinObp, judgeRange, calcStats, getPeerCohort, cohortLabel, chainFunnel, bucketLabel, bucketOf, SPEED_BUCKETS, MIN_PEERS } = obp;
type ObpRow = import("../lib/obp.ts").ObpRow;

const read = (p: string) => JSON.parse(readFileSync(new URL(`../public/data/${p}`, import.meta.url), "utf8"));
const DATA = joinObp(read("chain-ref.json"), read("bat-ref.json"));

// ---------- 판정 ----------

const ST = { n: 100, min: 0, p10: 10, p25: 25, med: 50, p75: 75, p90: 90, max: 100 };

test("judgeRange: p10/p90 밖 = 범위 이탈, 경계값은 안쪽", () => {
  assert.equal(judgeRange(9.99, ST), "out");
  assert.equal(judgeRange(10, ST), "edge");
  assert.equal(judgeRange(90, ST), "edge");
  assert.equal(judgeRange(90.01, ST), "out");
});

test("judgeRange: p25/p75 밖 = 경계 구간, 경계값은 기준 범위", () => {
  assert.equal(judgeRange(24.99, ST), "edge");
  assert.equal(judgeRange(25, ST), "in");
  assert.equal(judgeRange(50, ST), "in");
  assert.equal(judgeRange(75, ST), "in");
  assert.equal(judgeRange(75.01, ST), "edge");
});

test("judgeRange: 값이나 통계가 없으면 판정하지 않음(null)", () => {
  assert.equal(judgeRange(null, ST), null);
  assert.equal(judgeRange(undefined, ST), null);
  assert.equal(judgeRange(Number.NaN, ST), null);
  assert.equal(judgeRange(50, null), null);
});

test("calcStats: 선형 보간 백분위, 결측 제외", () => {
  const st = calcStats([5, null, 1, 3, 2, 4, undefined, Number.NaN]);
  assert.deepEqual(st, { n: 5, min: 1, p10: 1.4, p25: 2, med: 3, p75: 4, p90: 4.6, max: 5 });
  assert.equal(calcStats([null, undefined]), null);
});

// ---------- 비교군 ----------

const row = (id: string, kmh: number | null, level = "college", over: Partial<ObpRow> = {}): ObpRow => ({
  id, mode: "pitch", level, hand: "R", kmh,
  pelvis: -80, torso: -60, arm: 0, tp: 20, at: 60, ha: 0, inOrder: true,
  sepMax: 50, sepFoot: 40, kneeFoot: 130, footMs: -150, batSpeedKmh: null, attackDeg: null, ...over,
});

test(`getPeerCohort: 같은 리그 · 같은 10 km/h 구간이 ${MIN_PEERS}건이면 구간 비교군`, () => {
  const me = row("pitch-me", 145.5);
  // 본인은 비교군에서 빠지므로(F3) 다른 기록만 MIN_PEERS건
  const band = Array.from({ length: MIN_PEERS }, (_, i) => row(`pitch-b${i}`, 140 + i * 0.5));
  const other = [row("pitch-hs", 145, "high_school"), row("pitch-fast", 150), row("pitch-slow", 139.9)];
  const c = getPeerCohort(me, [me, ...band, ...other]);
  assert.equal(c.scope, "band");
  assert.equal(c.peers.length, MIN_PEERS);
  assert.equal(c.bandLo, 140);
  assert.equal(c.bandHi, 150);
  assert.ok(c.peers.every((p) => p.level === "college" && p.kmh! >= 140 && p.kmh! < 150));
});

test(`getPeerCohort: 구간 기록이 ${MIN_PEERS}건 미만이면 같은 리그 전체로 넓힘`, () => {
  const me = row("pitch-me", 145.5);
  const band = Array.from({ length: MIN_PEERS - 2 }, (_, i) => row(`pitch-b${i}`, 141 + i * 0.5));
  const outside = [row("pitch-fast", 152), row("pitch-slow", 120)];
  const pool = [me, ...band, ...outside, row("pitch-hs", 145, "high_school")];
  const c = getPeerCohort(me, pool);
  assert.equal(c.scope, "level");
  // 본인 제외(F3): 구간 MIN_PEERS − 2건 + 구간 밖 2건
  assert.equal(c.peers.length, MIN_PEERS - 2 + 2);
  assert.equal(c.bandLo, null);
  assert.equal(cohortLabel(c, "pitch", "kmh"), `대학 전체 투수 기록 ${MIN_PEERS}건`);
});

test("getPeerCohort: 속도 없는 기록은 같은 리그 전체", () => {
  const me = row("pitch-me", null);
  const c = getPeerCohort(me, [me, row("pitch-a", 140), row("pitch-b", 130, "milb")]);
  assert.equal(c.scope, "level");
  // 본인 제외(F3)
  assert.deepEqual(c.peers.map((p) => p.id), ["pitch-a"]);
});

test("getPeerCohort: 선수 수는 id 앞자리가 아니라 넘겨받은 athlete 기준", () => {
  const me = row("pitch-1031_2", 145.5);
  // 세션 번호(1031 · 1032)는 다르지만 같은 선수 750
  const pool = [me, ...Array.from({ length: 20 }, (_, i) => row(`pitch-${1032 + i}_1`, 142))];
  const athlete = (id: string) => (id === "pitch-1031_2" || id === "pitch-1032_1" ? "750" : `a${id}`);
  const c = getPeerCohort(me, pool, athlete);
  // 같은 선수 750의 두 기록은 빠짐(F3). 1032_1은 세션 번호가 달라도 선수 기준으로 빠짐
  assert.equal(c.peers.length, 19);
  assert.equal(c.athletes, 19);
  assert.equal(cohortLabel(c, "pitch", "kmh"), "대학 140~150 km/h 투수 19명");
  // 선수를 모르는 기록이 섞이면 선수 수를 말하지 않음
  assert.equal(getPeerCohort(me, pool, () => undefined).athletes, null);
});

test("실데이터: 대표 투구 #1031_2 비교군 = 대학 140~150 km/h 93건(본인 1031_2 · 같은 세션 1031_3 제외, mph 라벨은 경계 환산)", () => {
  const me = DATA.pitch.find((r) => r.id === "pitch-1031_2")!;
  assert.equal(me.kmh!.toFixed(1), "145.5");
  const c = getPeerCohort(me, DATA.pitch);
  assert.equal(c.scope, "band");
  assert.equal(c.peers.length, 93);
  assert.equal(cohortLabel(c, "pitch", "kmh"), "대학 140~150 km/h 투수 기록 93건");
  assert.equal(cohortLabel(c, "pitch", "mph"), "대학 87~93 mph 투수 기록 93건");
  // 앞무릎 각도 115.8°는 비교군 p10(본인 세션 제외 119.3°)보다 작아 범위 이탈
  const st = calcStats(c.peers.map((r) => r.kneeFoot))!;
  assert.equal(st.p10.toFixed(1), "119.3");
  assert.equal(st.p90.toFixed(1), "151.2");
  assert.equal(judgeRange(me.kneeFoot, st), "out");
});

// ---------- F3: 본인 · 같은 선수 시행은 비교 분포에서 뺌(REVIEW R-11) ----------

test("F3 getPeerCohort: 실데이터 pitch-1808_1 비교군에 같은 세션(1808_*) 시행 없음", () => {
  const me = DATA.pitch.find((r) => r.id === "pitch-1808_1")!;
  const c = getPeerCohort(me, DATA.pitch);
  assert.deepEqual(c.peers.filter((p) => p.id.startsWith("pitch-1808_")).map((p) => p.id), []);
});

test("F3 getPeerCohort: 같은 선수(athlete) 시행은 세션 번호가 달라도 빠지고, 선수 수 · 기록 수는 뺀 뒤 값", () => {
  const me = row("pitch-1031_2", 145.5);
  const pool = [me, ...Array.from({ length: 20 }, (_, i) => row(`pitch-${1032 + i}_1`, 142))];
  const athlete = (id: string) => (id === "pitch-1031_2" || id === "pitch-1032_1" ? "750" : `a${id}`);
  const c = getPeerCohort(me, pool, athlete);
  assert.ok(c.peers.every((p) => athlete(p.id) !== "750"));
  assert.equal(c.peers.length, 19);
  assert.equal(c.athletes, 19);
});

test("F3 변이: 본인 다른 시행 값을 극단값으로 바꿔도 비교군 통계 · 판정 불변", () => {
  const me = DATA.pitch.find((r) => r.id === "pitch-1808_1")!;
  const base = getPeerCohort(me, DATA.pitch);
  const mutated = DATA.pitch.map((r) => (r.id.startsWith("pitch-1808_") && r.id !== me.id ? { ...r, kneeFoot: 1e6, kmh: me.kmh } : r));
  const m = getPeerCohort(me, mutated);
  assert.deepEqual(calcStats(m.peers.map((r) => r.kneeFoot)), calcStats(base.peers.map((r) => r.kneeFoot)));
  assert.equal(m.peers.length, base.peers.length);
});

// ---------- 연쇄 단계 집계 ----------

test("chainFunnel: 투구 정상 연쇄 351/411, 2단계에서만 이탈", () => {
  const f = chainFunnel(DATA.pitch);
  assert.deepEqual(
    { total: f.total, stage2: f.stage2, stage3: f.stage3, drop2: f.drop2, drop3: f.drop3 },
    { total: 411, stage2: 351, stage3: 351, drop2: 60, drop3: 0 },
  );
  assert.equal(Math.round(f.rate * 100), 85);
  assert.equal(f.stage3, DATA.pitch.filter((r) => r.inOrder).length);
});

test("chainFunnel: 타격 3단계 통과 122/677(18%), 마이너 3/47", () => {
  const f = chainFunnel(DATA.swing);
  assert.equal(f.total, 677);
  assert.equal(f.stage2, 633);
  assert.equal(f.stage3, 122);
  assert.equal(Math.round(f.rate * 100), 18);
  const milb = chainFunnel(DATA.swing.filter((r) => r.level === "milb"));
  assert.equal(`${milb.stage3}/${milb.total}`, "3/47");
});

test("chainFunnel: 같은 프레임(0 ms 차)은 통과로 셈", () => {
  const f = chainFunnel([row("a", 140, "college", { tp: 0, at: 0 }), row("b", 140, "college", { tp: -0.1 })]);
  assert.equal(f.stage3, 1);
  assert.equal(f.drop2, 1);
});

// ---------- 결합 ----------

test("joinObp: 타격은 bat-ref를 id로 붙이고 기준일은 늦은 날짜", () => {
  assert.equal(DATA.pitch.length, 411);
  assert.equal(DATA.swing.length, 677);
  assert.equal(DATA.built, "2026-12-20");
  const s = DATA.swing.find((r) => r.id === "swing-103_1")!;
  assert.equal(s.batSpeedKmh, 107.5);
  assert.equal(s.attackDeg, 5.8);
  assert.equal(s.kmh!.toFixed(1), "156.4");
  assert.equal(DATA.pitch[0].batSpeedKmh, null);
});

// ---------- 단위 ----------

test("단위 변환: mph ↔ km/h, 표시는 소수 1자리", () => {
  assert.equal(units.mphToKmh(90.4).toFixed(1), "145.5");
  assert.equal(units.kmhToMph(units.mphToKmh(90.4)).toFixed(6), "90.400000");
  assert.equal(units.formatSpeed(145.48, "kmh"), "145.5 km/h");
  assert.equal(units.formatSpeed(145.48, "mph"), "90.4 mph");
  assert.equal(units.formatSpeed(145.48, "mph", false), "90.4");
  assert.equal(units.formatSpeed(null, "kmh"), "—");
});

test("구간: 경계는 km/h 고정(min 포함 · max 제외), 라벨만 단위 전환", () => {
  assert.deepEqual(SPEED_BUCKETS.pitch.map((b) => bucketLabel(b, "kmh")), ["130 미만", "130~135", "135~140", "140~145", "145+"]);
  assert.deepEqual(SPEED_BUCKETS.pitch.map((b) => bucketLabel(b, "mph")), ["81 미만", "81~84", "84~87", "87~90", "90+"]);
  assert.deepEqual(SPEED_BUCKETS.swing.map((b) => bucketLabel(b, "mph")), ["84 미만", "84~90", "90~94", "94~99", "99+"]);
  assert.equal(bucketOf(129.99, "pitch")?.id, "0");
  assert.equal(bucketOf(130, "pitch")?.id, "1");
  assert.equal(bucketOf(145, "pitch")?.id, "4");
  assert.equal(bucketOf(160, "swing")?.id, "4");
  assert.equal(bucketOf(null, "swing"), null);
});

test("단위 저장소: 서버 사본은 km/h, 쓰기 실패해도 이번 화면에서 고른 값 유지", () => {
  assert.equal(units.unitServerSnapshot(), "kmh");
  assert.equal(units.unitSnapshot(), "kmh");
  units.setUnit("mph");
  assert.equal(stored, "mph");
  assert.equal(units.unitSnapshot(), "mph");
  failWrite = true;
  units.setUnit("kmh");
  assert.equal(stored, "mph");
  assert.equal(units.unitSnapshot(), "kmh");
  failWrite = false;
  units.setUnit("mph");
  assert.equal(units.unitSnapshot(), "mph");
});
