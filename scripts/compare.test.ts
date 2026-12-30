// lib/compare.ts · lib/clock.ts 시험: 국면 이름 경계, 최고 활성 부위, 파형 범위, 코칭 체크포인트 규칙,
// 비교군 요약(실데이터), 1:1 후보(같은 투타 · 선수당 1건), 속도 통계 단위 변환, 힘판 유무, 재생 위치 저장소
// 실행: node --import ./scripts/ts-resolve.mjs --test --experimental-strip-types --no-warnings scripts/compare.test.ts

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createClock, nearestIndex } from "../lib/clock.ts";
import {
  activeSegment,
  batSummary,
  buildCompare,
  footEvent,
  hasForceData,
  metricParts,
  normalizeTrialId,
  phaseName,
  pickCandidates,
  quickPicks,
  statsIn,
  waveWindow,
} from "../lib/compare.ts";
import { joinObp, judgeRange } from "../lib/obp.ts";
import type { Trial } from "../lib/trial.ts";

const read = (p: string) => JSON.parse(readFileSync(new URL(`../public/data/${p}`, import.meta.url), "utf8"));
const DATA = joinObp(read("chain-ref.json"), read("bat-ref.json"));

// ---------- 국면 이름 ----------

test("phaseName: 시안 구간 규칙(기록 시각, 0 ms = 릴리스)", () => {
  const p = { motion: "pitch" as const, foot: -158, pelvis: -103, torso: -83 };
  assert.equal(phaseName(-300, p), "준비 · 스트라이드");
  assert.equal(phaseName(-172, p), "앞발 착지 · 지지 시작");
  assert.equal(phaseName(-144, p), "앞발 착지 · 지지 시작");
  assert.equal(phaseName(-143, p), "상·하체 분리 · 골반이 먼저");
  assert.equal(phaseName(-93, p), "상·하체 분리 · 골반이 먼저");
  assert.equal(phaseName(-92, p), "몸통 → 팔 가속 전달");
  assert.equal(phaseName(-8, p), "릴리스 (0 ms)");
  assert.equal(phaseName(8, p), "릴리스 (0 ms)");
  assert.equal(phaseName(9, p), "팔로스루 · 감속");
  assert.equal(phaseName(0, { ...p, motion: "swing" }), "임팩트 (0 ms)");
});

test("phaseName: 몸통이 골반보다 먼저 정점이면 '하체 리드'라고 하지 않음", () => {
  assert.equal(phaseName(-120, { motion: "pitch", foot: -158, pelvis: -103, torso: -110 }), "상·하체 분리");
});

test("phaseName: 앞발 착지 이벤트가 없으면 착지 · 분리 구간을 쓰지 않음", () => {
  const p = { motion: "pitch" as const, foot: null, pelvis: -103, torso: -83 };
  assert.equal(phaseName(-150, p), "준비 · 스트라이드");
  assert.equal(phaseName(-50, p), "몸통 → 팔 가속 전달");
});

// ---------- 최고 활성 부위 · 파형 범위 ----------

const CURVE = {
  ms: [-30, -20, -10, 0, 10],
  values: { pelvis: [1, 0.6, 0.2, 0.1, 0], torso: [0.5, 1, 0.5, 0.2, 0.1], arm: [0.1, 0.4, 1, 0.5, 0.2], hand: [0, 0.2, 0.7, 1, 0.4] },
};

test("activeSegment: 가장 가까운 칸에서 값이 가장 큰 부위, 곡선 밖이면 null", () => {
  assert.deepEqual(activeSegment(CURVE, -29), { key: "pelvis", value: 1 });
  assert.deepEqual(activeSegment(CURVE, -16), { key: "torso", value: 1 });
  assert.deepEqual(activeSegment(CURVE, 1), { key: "hand", value: 1 });
  assert.equal(activeSegment(CURVE, -31), null);
  assert.equal(activeSegment(CURVE, 11), null);
});

test("waveWindow: 착지 · 골반 피크 50 ms 전(10 ms 내림) ~ +30, 곡선 범위로 자름", () => {
  assert.deepEqual(waveWindow(-420, 80, -158.3, -102.8), [-210, 30]);
  assert.deepEqual(waveWindow(-180, 80, -158.3, -102.8), [-180, 30]);
  assert.deepEqual(waveWindow(-420, 20, null, -102.8), [-160, 20]);
});

test("footEvent: 투구 foot_contact, 타격 front_foot_contact", () => {
  assert.equal(footEvent({ foot_contact: -158.3, ball_release: 0 }), -158.3);
  assert.equal(footEvent({ front_foot_contact: -180.6, contact: 0 }), -180.6);
  assert.equal(footEvent({ contact: 0 }), null);
});

// ---------- F1: 연관 선별 없는 코칭 체크포인트 카드 없음(REVIEW R-10 · R-11) ----------

test("F1 비교 화면: 코칭 체크포인트(coachingCue) 없음 — 코칭은 CoachPanel 하나", async () => {
  const mod = await import("../lib/compare.ts");
  assert.equal("coachingCue" in mod, false);
  const src = ["../components/CompareSections.tsx", "../components/TrialViewer.tsx", "../lib/compare.ts"]
    .map((f) => readFileSync(new URL(f, import.meta.url), "utf8"))
    .join("\n");
  for (const w of ["코칭 체크포인트", "coachingCue", "드릴", "블로킹이 약해질"]) assert.equal(src.includes(w), false, w);
});

// ---------- Q2: 아래 비교 구역의 0 ms = 손 최고 속도(위 파형 · 칩은 릴리스 · 임팩트 = 0 ms) ----------

test("Q2 zeroShiftNote: 두 기준의 차이를 이 기록 값으로 한 줄 안내", async () => {
  const { zeroShiftNote } = (await import("../lib/compare.ts")) as unknown as { zeroShiftNote?: (o: number, z: "릴리스" | "임팩트") => string };
  assert.equal(typeof zeroShiftNote, "function");
  // pitch-1031_2 샘플: 손 최고 속도가 기록 시각 −19.5 ms(릴리스 전)
  assert.equal(
    zeroShiftNote!(-19.5, "릴리스"),
    "위 그래프 · 장면 칩은 릴리스 = 0 ms 기준이에요. 이 기록은 손 최고 속도가 릴리스보다 20 ms 먼저라서, 같은 순간이 여기서는 20 ms 크게 보여요.",
  );
  assert.equal(
    zeroShiftNote!(12, "임팩트"),
    "위 그래프 · 장면 칩은 임팩트 = 0 ms 기준이에요. 이 기록은 손 최고 속도가 임팩트보다 12 ms 늦어서, 같은 순간이 여기서는 12 ms 작게 보여요.",
  );
  assert.match(zeroShiftNote!(0.3, "릴리스"), /거의 같은 순간이라 두 기준이 같아요\.$/);
});

test("Q2 축 · 표 · 용어 사전: 0 ms 기준을 손 최고 속도로 정확히 표기", async () => {
  const track = readFileSync(new URL("../components/TimingTrack.tsx", import.meta.url), "utf8");
  assert.match(track, /0 ms \(손 최고 속도\)/);
  assert.ok(!/0 ms \(\{zeroLabel\}\)/.test(track));
  const sections = readFileSync(new URL("../components/CompareSections.tsx", import.meta.url), "utf8");
  assert.ok(!sections.includes("릴리스 무렵") && !sections.includes("{zeroLabel} 무렵"));
  assert.match(sections, /zeroShiftNote\(/);
  assert.match(sections, /손 최고 속도 = 0 ms/);
  const { GLOSSARY } = (await import("../lib/glossary.ts")) as unknown as { GLOSSARY: { term: string; body: string }[] };
  const rel = GLOSSARY.find((g) => g.term === "릴리스")!;
  assert.match(rel.body, /재생과 회전 속도 그래프의 0 ms/);
  assert.match(rel.body, /손 최고 속도/);
});

// ---------- 비교군 요약(실데이터) ----------

test("buildCompare: pitch-1031_2 = 대학 140~150 km/h 비교군, 지표 7개 통계, 판정은 p10/p90 규칙", () => {
  const c = buildCompare("pitch-1031_2", DATA.pitch);
  assert.ok(c.row);
  assert.equal(c.cohortScope, "band");
  assert.match(c.cohortLabel!.kmh, /^대학 140~150 km\/h 투수 기록 \d+건$/);
  assert.match(c.cohortLabel!.mph, /^대학 87~93 mph 투수 기록 \d+건$/);
  assert.match(c.cohortCount!, /^기록 \d+건$/);
  assert.equal(Object.keys(c.stats).length, 7);
  assert.ok(c.peerMedian && c.peerMedian.pelvis < 0);
  assert.ok(c.peerInOrderPct! >= 0 && c.peerInOrderPct! <= 100);
  // 기본 B: A(순서대로)와 판정이 다른 첫 후보
  const b = c.candidates.find((r) => r.id === c.defaultB)!;
  assert.equal(b.inOrder, !c.row.inOrder);
});

test("buildCompare: 선수 정보가 있으면 비교군 크기를 선수 수로", () => {
  const c = buildCompare("pitch-1031_2", DATA.pitch, (id) => id.replace(/^pitch-(\d+)_\d+$/, "$1"));
  assert.match(c.cohortCount!, /^\d+명$/);
});

test("buildCompare: 기준표에 없는 기록은 비교 없음", () => {
  const c = buildCompare("pitch-none", DATA.pitch);
  assert.equal(c.row, null);
  assert.deepEqual(c.candidates, []);
});

test("buildCompare vs: 같은 동작 기준표 기록은 투타 · 속도와 무관하게 후보 맨 앞, 다른 동작 · 없는 기록 · 자기 자신은 무시", () => {
  const me = DATA.pitch.find((r) => r.id === "pitch-1031_2")!;
  const far = DATA.pitch.find((r) => r.hand !== me.hand)!;
  assert.equal(buildCompare(me.id, DATA.pitch, undefined, far.id).candidates[0].id, far.id);
  const base = buildCompare(me.id, DATA.pitch).candidates.map((r) => r.id);
  for (const vs of ["swing-103_1", "pitch-none", me.id, null]) {
    assert.deepEqual(buildCompare(me.id, DATA.pitch, undefined, vs).candidates.map((r) => r.id), base);
  }
});

test("normalizeTrialId: 앞머리 없는 번호는 이 동작 종류로 채움", () => {
  assert.equal(normalizeTrialId("2935_2", "pitch"), "pitch-2935_2");
  assert.equal(normalizeTrialId("swing-103_1", "pitch"), "swing-103_1");
  assert.equal(normalizeTrialId("", "pitch"), null);
  assert.equal(normalizeTrialId(null, "swing"), null);
});

test("pickCandidates: 같은 투타만, 자기 자신 · 같은 선수 제외, 선수당 1건, 속도 가까운 순, 최대 40건", () => {
  const me = DATA.pitch.find((r) => r.id === "pitch-1031_2")!;
  const athleteOf = (id: string) => id.replace(/^pitch-(\d+)_\d+$/, "$1");
  const list = pickCandidates(me, DATA.pitch, athleteOf);
  assert.ok(list.length > 0 && list.length <= 40);
  assert.ok(list.every((r) => r.hand === me.hand && r.id !== me.id && athleteOf(r.id) !== athleteOf(me.id)));
  assert.equal(new Set(list.map((r) => athleteOf(r.id))).size, list.length);
  const d = list.map((r) => Math.abs((r.kmh ?? Infinity) - me.kmh!));
  assert.deepEqual(d, [...d].sort((a, b) => a - b));
});

test("G3 pickCandidates · defaultB: 선수를 모르면(카탈로그 미연결) 같은 세션 시행을 후보에서 빼고 세션당 1건(투구 · 타격 전수)", () => {
  const sess = (id: string) => id.replace(/^(pitch|swing)-/, "").split("_")[0];
  const bad: string[] = [];
  let withSame = 0;
  for (const mode of ["pitch", "swing"] as const) {
    for (const row of DATA[mode]) {
      const list = pickCandidates(row, DATA[mode]);
      if (list.some((r) => sess(r.id) === sess(row.id))) withSame++;
      const sessions = list.map((r) => sess(r.id));
      if (new Set(sessions).size !== sessions.length) bad.push(`${row.id} 세션 중복`);
      const c = buildCompare(row.id, DATA[mode]);
      if (c.defaultB && sess(c.defaultB) === sess(row.id)) bad.push(`${row.id} defaultB 같은 세션 ${c.defaultB}`);
      if (c.candidates.some((r) => r.id === row.id || sess(r.id) === sess(row.id))) bad.push(`${row.id} 후보에 같은 세션`);
    }
  }
  assert.deepEqual(bad.slice(0, 5), [], `문제 ${bad.length}건`);
  assert.equal(withSame, 0);
  // 선수를 알면 선수 기준(세션이 달라도 같은 선수면 제외, 선수당 1건)은 그대로
  const me = DATA.pitch.find((r) => r.id === "pitch-1031_2")!;
  const athleteOf = (id: string) => (id.startsWith("pitch-1") ? "A" : sess(id));
  const list = pickCandidates(me, DATA.pitch, athleteOf);
  assert.ok(list.every((r) => athleteOf(r.id) !== "A"));
  assert.equal(new Set(list.map((r) => athleteOf(r.id))).size, list.length);
});

test("quickPicks: 열 수 있는 대표 기록만, 현재 기록이 없으면 맨 앞", () => {
  const samples = new Set(["pitch-1031_2", "swing-103_1"]);
  assert.deepEqual(
    quickPicks(DATA, "pitch-1031_2", (id) => samples.has(id)).map((r) => r.id),
    ["pitch-1031_2", "swing-103_1"],
  );
  const other = DATA.pitch[5].id;
  assert.equal(quickPicks(DATA, other, (id) => samples.has(id))[0].id, other);
});

// ---------- F3: 배트 지표 비교도 같은 선수 스윙을 뺌 ----------

const BAT = read("bat-ref.json").swing as import("../lib/obp.ts").BatRow[];

test("F3 batSummary: 같은 세션(선수를 모를 때) 스윙은 분포에서 빠지고, peers는 뺀 뒤 건수", () => {
  const me = BAT.find((r) => BAT.filter((o) => o.id.split("_")[0] === r.id.split("_")[0]).length > 2 && r.level)!;
  const sess = me.id.split("_")[0];
  const s = batSummary(BAT, me.id)!;
  const same = BAT.filter((r) => r.level === me.level && r.id.split("_")[0] === sess).length;
  assert.equal(s.peers, BAT.filter((r) => r.level === me.level).length - same);
  // 변이: 같은 세션 다른 스윙 값을 극단값으로 바꿔도 통계 불변
  const mutated = BAT.map((r) => (r.id !== me.id && r.id.split("_")[0] === sess ? { ...r, exitKmh: 1e6, batSensorKmh: -1e6 } : r));
  assert.deepEqual(batSummary(mutated, me.id)!.stats, s.stats);
});

test("F3 batSummary: 선수 정보가 있으면 세션 번호가 달라도 같은 선수 스윙을 뺌", () => {
  const me = BAT.find((r) => r.level)!;
  const other = BAT.find((r) => r.level === me.level && r.id.split("_")[0] !== me.id.split("_")[0])!;
  const athleteOf = (id: string) => (id === me.id || id === other.id ? "A" : `x${id}`);
  const base = batSummary(BAT, me.id, athleteOf)!;
  const mutated = BAT.map((r) => (r.id === other.id ? { ...r, exitKmh: 1e6 } : r));
  assert.deepEqual(batSummary(mutated, me.id, athleteOf)!.stats, base.stats);
});

// ---------- 표시 ----------

test("statsIn: km/h 통계를 mph로 비례 변환, 판정은 단위와 무관", () => {
  const st = { n: 3, min: 100, p10: 110, p25: 120, med: 130, p75: 140, p90: 150, max: 160 };
  const m = statsIn(st, "mph");
  assert.ok(Math.abs(m.med - 130 / 1.609344) < 1e-9);
  assert.equal(statsIn(st, "kmh"), st);
  assert.equal(judgeRange(105, st), judgeRange(105 / 1.609344, m));
});

test("metricParts: ms는 정수 + 부호, 각도 소수 1 + °, 속도는 단위 글자", () => {
  assert.deepEqual(metricParts("ms", 19.4, "kmh"), { num: "+19", unit: " ms" });
  assert.deepEqual(metricParts("ms", -175, "kmh"), { num: "-175", unit: " ms" });
  assert.deepEqual(metricParts("deg", 55.31, "kmh"), { num: "55.3", unit: "°" });
  assert.deepEqual(metricParts("speed", 107.5, "mph"), { num: "107.5", unit: " mph" });
});

// ---------- 힘판 유무 ----------

function fakeTrial(cols: string[], rows: number[][]): Trial {
  const index = new Map(cols.map((c, i) => [c, i]));
  return {
    header: { columns: cols, frames: rows.length } as Trial["header"],
    data: Float32Array.from(rows.flat()),
    motionType: "pitch",
    source: "sample",
    col: (n) => index.get(n) ?? -1,
  };
}

test("hasForceData: 열이 없거나 값이 전부 비어 있으면 지면 반력 탭 비활성", () => {
  assert.equal(hasForceData(fakeTrial(["t_ms"], [[0], [1]])), false);
  assert.equal(hasForceData(fakeTrial(["t_ms", "lead_force_z_bw"], [[0, NaN], [1, 0]])), false);
  assert.equal(hasForceData(fakeTrial(["t_ms", "lead_force_z_bw"], [[0, NaN], [1, 1.2]])), true);
});

// ---------- 재생 위치 저장소 ----------

test("createClock: 반올림 프레임, 구독자 알림, 해제", () => {
  const c = createClock(2.4);
  assert.equal(c.frame(), 2);
  let n = 0;
  const off = c.subscribe(() => n++);
  c.set(7.6);
  assert.equal(c.frame(), 8);
  assert.equal(c.ref.current, 7.6);
  off();
  c.set(1);
  assert.equal(n, 1);
});

test("nearestIndex: 정렬 배열에서 가장 가까운 칸(양끝 밖은 끝 칸)", () => {
  const ms = [-10, -5, 0, 5];
  assert.equal(nearestIndex(ms, -100), 0);
  assert.equal(nearestIndex(ms, -6), 1);
  assert.equal(nearestIndex(ms, 2), 2);
  assert.equal(nearestIndex(ms, 3), 3);
  assert.equal(nearestIndex(ms, 100), 3);
  assert.equal(nearestIndex([], 1), -1);
});
