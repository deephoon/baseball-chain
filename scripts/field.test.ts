// lib/field.ts 시험. 현장 화면 표시용 순수 함수: 타이밍 판정 분기 · 금지어, 패드 칸 수, 제구 요약, 사유 말투
// 실행: pnpm test:web

import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { assertNoBannedWords, findBannedWords } from "../lib/coach.ts";
import {
  COACH_COPY,
  COMMAND_MIN,
  cloudLines,
  commandSummary,
  countBySource,
  nextCloudNote,
  noCueDetail,
  padCounts,
  pitchSourceCounts,
  politeReason,
  sourceBadge,
  swingRows,
  swingSourceCounts,
  tempoVerdict,
  whiffCellView,
  type TempoInput,
} from "../lib/field.ts";
import type { Stats } from "../lib/obp.ts";
import type { SessionRecord } from "../lib/session.ts";
import { ZONE_KEYS, estimateCells, whiffMap, type CommandCell } from "../lib/weakness.ts";

// 10~90% = 100~200, 25~75% = 125~175
const ST: Stats = { n: 100, min: 50, p10: 100, p25: 125, med: 150, p75: 175, p90: 200, max: 260 };
const base = (p: Partial<TempoInput>): TempoInput => ({ motion: "swing", footToHand: 150, footToPelvis: 150, hand: ST, pelvis: ST, ...p });

// 모든 분기의 문구. 인과 · 처방 낱말(동작 지표 전용 "약점" 포함) 없음
const CASES: [string, TempoInput][] = [
  ["착지 없음", base({ footToHand: null })],
  ["타격 골반 없음", base({ footToPelvis: null })],
  ["골반 착지 전", base({ footToPelvis: -30 })],
  ["골반 이름", base({ footToPelvis: 60 })],
  ["골반 늦음", base({ footToPelvis: 240 })],
  ["손 김", base({ footToHand: 260 })],
  ["손 짧음", base({ footToHand: 60 })],
  ["범위 안", base({})],
  ["경계", base({ footToHand: 110 })],
  ["투구 범위 안", base({ motion: "pitch", footToPelvis: null })],
  ["투구 이탈", base({ motion: "pitch", footToHand: 300, footToPelvis: -500 })],
  ["투구 경계", base({ motion: "pitch", footToHand: 190 })],
  ["분포 없음", base({ hand: null, pelvis: null })],
];

test("tempoVerdict: 모든 분기 문구가 금지어 검사 통과, 제목에 마침표 없음", () => {
  for (const [name, input] of CASES) {
    const v = tempoVerdict(input);
    for (const s of [v.title, v.detail, v.guide ?? ""]) assertNoBannedWords(s);
    assert.ok(!v.title.endsWith("."), name);
    assert.ok(!/습니다|합니다/.test(v.title + v.detail + (v.guide ?? "")), `${name}: 해요체`);
  }
  for (const s of Object.values(COACH_COPY)) assertNoBannedWords(s);
});

test("tempoVerdict: 판정은 10~90% 밖 이탈, 25~75% 밖 경계(경계값은 안쪽)", () => {
  assert.equal(tempoVerdict(base({ footToHand: null })).status, "missing");
  // 투구는 골반 없어도 계산
  assert.notEqual(tempoVerdict(base({ motion: "pitch", footToPelvis: null })).status, "missing");
  assert.equal(tempoVerdict(base({})).status, "in");
  assert.equal(tempoVerdict(base({ footToHand: 100 })).status, "edge");
  assert.equal(tempoVerdict(base({ footToHand: 99 })).status, "out");
  assert.equal(tempoVerdict(base({ footToHand: 125 })).status, "in");
  // 둘 중 나쁜 쪽
  assert.equal(tempoVerdict(base({ footToHand: 110, footToPelvis: 300 })).status, "out");
  // 투구는 골반 값이 범위 밖이어도 판정에 안 씀
  assert.equal(tempoVerdict(base({ motion: "pitch", footToPelvis: -500 })).status, "in");
});

test("tempoVerdict: 골반 판정이 손보다 먼저, 방향 문구", () => {
  const early = tempoVerdict(base({ footToPelvis: -30, footToHand: 300 }));
  assert.match(early.title, /골반이 앞발 착지 30 ms 전에/);
  assert.match(early.detail, /100~200 ms/);
  assert.match(early.detail, /일러요/);
  assert.match(tempoVerdict(base({ footToPelvis: 240 })).detail, /늦어요/);
  assert.match(tempoVerdict(base({ footToHand: 260 })).detail, /길어요/);
  assert.match(tempoVerdict(base({ footToHand: 60 })).detail, /짧아요/);
  assert.match(tempoVerdict(base({ motion: "pitch", footToHand: 300 })).title, /릴리스\(추정\)까지 300 ms/);
});

// F5: 영상 코칭은 타이밍 판정과 같은 신뢰 기준(한 곳: lib/field.ts)
test("F5 영상 신뢰 기준: 투구 골반 45°는 판정 · 코칭 모두 제외, 두 화면이 같은 목록을 씀", async () => {
  const field = await import("../lib/field.ts");
  const { videoReliable, coachableVideoMetrics } = field as unknown as {
    videoReliable: (code: string, motion: "pitch" | "swing") => boolean;
    coachableVideoMetrics: (d: { video: { metrics: { code: string; assoc: { pass: boolean } }[] } }, motion: "pitch" | "swing") => { code: string }[];
  };
  assert.equal(typeof videoReliable, "function");
  assert.equal(videoReliable("foot_to_pelvis45_ms", "pitch"), false);
  assert.equal(videoReliable("foot_to_pelvis45_ms", "swing"), true);
  assert.equal(videoReliable("foot_to_hand_ms", "pitch"), true);
  // 실데이터: 투구 영상 지표 중 연관 통과는 골반 45°뿐 → 신뢰 기준을 못 넘어 코칭 지표 없음
  const pitch = JSON.parse(readFileSync(new URL("../public/data/coach/pitch.json", import.meta.url), "utf8"));
  assert.ok(pitch.video.metrics.some((m: { code: string; assoc: { pass: boolean } }) => m.code === "foot_to_pelvis45_ms" && m.assoc.pass));
  assert.deepEqual(coachableVideoMetrics(pitch, "pitch"), []);
  // 판정(tempoVerdict)도 같은 기준: 투구 골반 값은 판정에 안 씀
  assert.equal(tempoVerdict(base({ motion: "pitch", footToPelvis: -500 })).status, "in");
  // 화면은 자체 목록 대신 videoReliable · coachableVideoMetrics를 씀
  const diag = readFileSync(new URL("../components/VideoDiagnosis.tsx", import.meta.url), "utf8");
  const coach = readFileSync(new URL("../components/VideoCoach.tsx", import.meta.url), "utf8");
  assert.ok(!/reliable: motion === "swing"/.test(diag), "VideoDiagnosis 자체 신뢰 목록");
  assert.match(diag, /videoReliable\(/);
  assert.match(coach, /coachableVideoMetrics\(/);
  assert.match(coach, /videoReliable\(/);
  // 빈 상태 설명: 통과했지만 신뢰 기준을 못 넘은 지표를 사실대로 밝힘
  const d = noCueDetail("구속", ["앞발 착지 → 손 최고 속도 시간", "앞발 착지 → 골반 45° 회전 시간"], 100, ["앞발 착지 → 골반 45° 회전 시간"]);
  assert.match(d, /골반 45° 회전 시간만 통과했지만, 영상으로 잰 값의 오차가 측정 선수 사이 차이보다 커서 코칭에 쓰지 않아요\.$/);
  assertNoBannedWords(d);
  assert.match(noCueDetail("구속", ["x"], 1), /검사했지만, 통과한 지표가 없어요\.$/);
});

test("noCueDetail: 받침에 맞는 조사, 금지어 없음", () => {
  const a = noCueDetail("배트 속도", ["앞발 착지 → 손 최고 속도 시간", "앞발 착지 → 골반 45° 회전 시간"], 102);
  assert.match(a, /배트 속도와 함께/);
  assert.match(a, /지표 2개/);
  assert.match(noCueDetail("구속", ["x"], 1), /구속과 함께/);
  assertNoBannedWords(a);
});

function rec(motion: "swing" | "pitch", zone: string | null, intended: string | null = null): SessionRecord {
  return {
    id: Math.random().toString(36),
    createdAt: "2026-01-01T00:00:00Z",
    recordedOn: "2026-01-01",
    label: null,
    source: "manual",
    captureId: null,
    repIndex: null,
    motion,
    side: "R",
    swingKind: null,
    realHz: null,
    fileFps: null,
    frameCount: null,
    detectRate: null,
    poseModel: null,
    algoVersion: null,
    metrics: null,
    pitchSpeedKmh: null,
    exitVeloKmh: null,
    batSpeedKmh: null,
    outcomeSource: null,
    context: { setting: null, zone: zone as never, pitchType: null, swingResult: null, contactQuality: null, intendedZone: intended as never },
    note: null,
    cloud: "local",
  };
}

test("padCounts: 타자는 타격 기록의 들어온 칸, 투수는 투구 기록의 노린 칸", () => {
  const list = [rec("swing", "in-1"), rec("swing", "in-1"), rec("swing", "out"), rec("pitch", "in-2", "in-5"), rec("pitch", "out", "in-5"), rec("pitch", "in-3")];
  assert.deepEqual(padCounts(list, "batter"), { "in-1": 2, out: 1 });
  assert.deepEqual(padCounts(list, "pitcher"), { "in-5": 2 });
  assert.deepEqual(padCounts([], "batter"), {});
});

const cell = (key: string, pitches: number, hits: number, outs = 0): CommandCell => ({ key, pitches, hits, outs, meanMiss: null });

test("commandSummary: 합계 · 적중률, 표본 COMMAND_MIN 이상 칸만 범위 · 가장 낮은 칸", () => {
  assert.equal(COMMAND_MIN, 10);
  const s = commandSummary([cell("in-1", 12, 6, 2), cell("in-2", 10, 3), cell("in-3", 9, 0, 5), cell("in-4", 20, 6)]);
  assert.deepEqual([s.total, s.hits, s.outs], [51, 15, 7]);
  assert.equal(s.hitRate, 15 / 51);
  // in-3(9구)는 빠짐. in-2와 in-4는 같은 30% → 투구가 많은 in-4
  assert.deepEqual(s.range, { min: 0.3, max: 0.5 });
  assert.equal(s.lowest?.key, "in-4");
  const empty = commandSummary([cell("in-1", 0, 0)]);
  assert.deepEqual([empty.hitRate, empty.range, empty.lowest], [null, null, null]);
});

test("politeReason: lib/session.ts 사유 문구를 모두 해요체로", () => {
  const src = readFileSync(new URL("../lib/session.ts", import.meta.url), "utf8");
  const reasons = [...src.matchAll(/"([^"\n]*니다[^"\n]*)"/g)].map((m) => m[1]);
  assert.ok(reasons.length >= 10);
  for (const r of reasons) assert.ok(!/니다/.test(politeReason(r)), r);
  assert.equal(politeReason("클라우드 설정이 없습니다."), "클라우드 설정이 없어요.");
  assert.equal(politeReason("클라우드 저장이 아직 켜지지 않았습니다(익명 로그인 꺼짐)."), "클라우드 저장이 아직 켜지지 않았어요(익명 로그인 꺼짐).");
  assert.equal(politeReason("클라우드 표가 최신이 아닙니다(0003 마이그레이션 필요)."), "클라우드 표가 최신이 아니에요(0003 마이그레이션 필요).");
});

test("nextCloudNote: 건너뜀은 앞 안내 유지, 업로드 성공만 지움, 실패는 사유로 바꿈", () => {
  const fail = "클라우드 표가 최신이 아닙니다(0003 마이그레이션 필요).";
  // 앞 기록 실패 → 뒤 기록을 저장 중 되돌려 건너뜀: 앞 실패 안내 그대로
  assert.equal(nextCloudNote(fail, { ok: true, skipped: "deleted" }), fail);
  assert.equal(nextCloudNote(null, { ok: true, skipped: "deleted" }), null);
  assert.equal(nextCloudNote(fail, { ok: true }), null);
  assert.equal(nextCloudNote(null, { ok: false, reason: "네트워크" }), "네트워크");
  assert.equal(nextCloudNote("이전", { ok: false, reason: "새 사유" }), "새 사유");
});

test("cloudLines: 설정 없음은 한 줄, 그 밖은 동기화 · 저장 사유를 해요체로", () => {
  assert.deepEqual(cloudLines(null, null), []);
  assert.deepEqual(cloudLines("클라우드 설정이 없습니다.", "클라우드 설정이 없습니다."), ["클라우드 설정이 없어 이 기기에만 저장해요."]);
  const [a, b] = cloudLines("네트워크 문제로 클라우드와 맞추지 못했습니다.", "클라우드 저장에 실패했습니다.");
  assert.match(a, /^클라우드와 맞추지 못했어요 · 네트워크 문제로 클라우드와 맞추지 못했어요\. 기기 기록은 그대로 있어요\.$/);
  assert.match(b, /다음 동기화 때 다시 올려요\.$/);
  for (const s of [a, b]) assert.ok(!/니다/.test(s));
});

// F9: 화면 문구가 있는 소스 전체(components/**/*.tsx · lib/*.ts · app/**/*.tsx)를 금지어로 정적 검사. 주석은 뺌
// 예외: 금지어 정의 파일(lib/coach.ts BANNED_WORDS 목록 자체)
const BANNED_SCAN_EXCEPT = new Set(["lib/coach.ts"]);
// 코드 뒤 꼬리 주석(" // ...")도 뺌. 주소("https://")는 앞이 ":"라 남음
const stripComments = (s: string) =>
  s
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .filter((l) => !l.trimStart().startsWith("//"))
    .map((l) => l.replace(/(?<=[\s;,)}\]])\/\/ .*$/, ""))
    .join("\n");

test("F9 금지어 전체 스캔: components/**/*.tsx · lib/*.ts 화면 문구에 인과 · 처방 낱말 없음", () => {
  const files = [
    ...readdirSync(new URL("../components/", import.meta.url), { recursive: true })
      .map(String)
      .filter((f) => f.endsWith(".tsx"))
      .map((f) => `components/${f}`),
    ...readdirSync(new URL("../lib/", import.meta.url))
      .filter((f) => f.endsWith(".ts"))
      .map((f) => `lib/${f}`),
    ...readdirSync(new URL("../app/", import.meta.url), { recursive: true })
      .map(String)
      .filter((f) => f.endsWith(".tsx"))
      .map((f) => `app/${f}`),
  ].filter((f) => !BANNED_SCAN_EXCEPT.has(f));
  assert.ok(files.length > 50 && files.includes("components/Patterns.tsx") && files.includes("components/coach/PeerList.tsx"));
  const hits: string[] = [];
  for (const f of files) {
    const code = stripComments(readFileSync(new URL(`../${f}`, import.meta.url), "utf8"));
    // "약점"은 코스 · 약점 지도 문구에 쓰므로 여기서는 BANNED_WORDS · 활용형(BANNED_PATTERNS)만(동작 지표 문구는 coachUi 시험이 METRIC_ONLY_BANNED까지 검사)
    for (const w of findBannedWords(code, { metric: false })) hits.push(`${f}: ${w}`);
  }
  assert.deepEqual(hits, []);
});

test("G5 금지어 활용형: '새다' · '오르다'의 활용(새는 · 새고 · 새어 · 오르면 · 올랐 등)도 잡고, 화면 소스 전체 통과", async () => {
  // P3: 새다 명사형(새기) · 상승 · 증가 동사 줄기도
  for (const s of ["힘이 어디서 새는지", "힘이 새고 있어요", "힘이 새어 나가요", "에너지가 샌다", "구속이 오르면", "구속이 올랐어요", "구속이 오른다", "에너지가 새기 쉬워요", "이 자세면 구속이 빨라져요", "분리각을 키우면 구속이 높아져요"]) {
    assert.notDeepEqual(findBannedWords(s, { metric: false }), [], s);
  }
  // 오탐 없음: 새 기록 · 새로 · 오른쪽 · 배트가 올라가는 각도 · 클라우드에 올라가지
  for (const s of ["새 기록을 남겨요", "새로 고침", "오른쪽 반", "배트가 올라가는(+) 각도", "클라우드에 올라가지 않아요", "힘이 어디서 만들어져 어디로 넘어가는지"]) {
    assert.deepEqual(findBannedWords(s, { metric: false }), [], s);
  }
  // 전체 스캔(F9과 같은 파일 목록)을 활용형 규칙까지 넣어 다시 돎. 금지어 정의 파일만 예외
  const files = [
    // components/**/*.ts(copy.ts · model.ts 등 문구 파일)도 포함(N4)
    ...readdirSync(new URL("../components/", import.meta.url), { recursive: true }).map(String).filter((f) => f.endsWith(".tsx") || f.endsWith(".ts")).map((f) => `components/${f}`),
    ...readdirSync(new URL("../lib/", import.meta.url)).filter((f) => f.endsWith(".ts")).map((f) => `lib/${f}`),
    ...readdirSync(new URL("../app/", import.meta.url), { recursive: true }).map(String).filter((f) => f.endsWith(".tsx") || f.endsWith(".ts")).map((f) => `app/${f}`),
  ].filter((f) => !BANNED_SCAN_EXCEPT.has(f));
  const hits: string[] = [];
  for (const f of files) {
    const code = stripComments(readFileSync(new URL(`../${f}`, import.meta.url), "utf8"));
    for (const w of findBannedWords(code, { metric: false })) hits.push(`${f}: ${w}`);
  }
  assert.deepEqual(hits, []);
});

test("현장 화면 소스: 합니다체 화면 문구 없음", () => {
  const files = [
    "components/VideoDiagnosis.tsx",
    "components/VideoCoach.tsx",
    "components/QuickLog.tsx",
    "components/ZoneReport.tsx",
    "components/SessionRecord.tsx",
    "components/SessionHistory.tsx",
    "components/Lift3D.tsx",
    "components/CaptureGuide.tsx",
    "components/ZonePad.tsx",
    "components/FieldHeader.tsx",
  ];
  for (const f of files) {
    const src = readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
    // 금지어는 위 전체 스캔(F9)이 검사
    assert.ok(!/습니다|합니다|입니다/.test(src), `${f}: 합니다체`);
  }
});

test("R2 cloudLines: 값 거부(값 확인 필요)는 '다음 동기화 때 다시 올려요' 대신 값을 고쳐야 올라간다고 사실대로", () => {
  const reason = "클라우드가 받지 않는 값이 있어 그 기록은 올리지 못했습니다(값 확인 필요).";
  const tail = "이 기록은 값을 고치지 않으면 클라우드에 올라가지 않아요. 기기에는 남아 있어요.";
  const [sync, save] = cloudLines(reason, null).concat(cloudLines(null, reason));
  for (const l of [sync, save]) {
    assert.ok(!/다음 동기화 때 다시 올려요/.test(l), l);
    assert.ok(l.endsWith(tail), l);
    assert.ok(!/니다/.test(l), l);
  }
  assert.match(sync, /^클라우드와 맞추지 못했어요 · /);
  assert.match(save, /^클라우드에 올리지 못했어요 · /);
  // 값 거부가 아닌 저장 실패는 그대로 다시 올림 안내
  assert.match(cloudLines(null, "클라우드 저장에 실패했습니다.")[0], /다음 동기화 때 다시 올려요\.$/);
});

test("A5 whiffCellView: 지도가 열려도 스윙 0칸은 비율 없음(—) · 많음/적음 표시 없음, 열리기 전에는 모든 칸 비율 없음", () => {
  const n = [0, 7, 6, 7, 8, 6, 6, 6, 6];
  const w = [0, 6, 0, 1, 1, 0, 1, 1, 1];
  const map = estimateCells(ZONE_KEYS, n, w, "zone");
  assert.equal(map.ready, true);
  const empty = map.cells[0];
  assert.ok(empty.shrunk > 0, "당긴 값은 0칸에도 있음");
  assert.deepEqual(whiffCellView(empty, true), { rate: null, flag: null });
  // 판정 식이 0칸에 표시를 붙이더라도 화면에는 없음
  assert.deepEqual(whiffCellView({ ...empty, flag: "weak" }, true), { rate: null, flag: null });
  const hot = map.cells[1];
  assert.equal(hot.flag, "weak");
  assert.deepEqual(whiffCellView(hot, true), { rate: hot.shrunk, flag: "weak" });
  assert.deepEqual(whiffCellView(hot, false), { rate: null, flag: null });
});

test("swingSourceCounts · pitchSourceCounts · sourceBadge: 지도에 든 기록만 출처별로 세고, 장비 기록을 '직접 기록'으로 세지 않음", () => {
  const swing = (source: SessionRecord["source"], zone: string, result: "whiff" | "foul" | "take") => ({
    ...rec("swing", zone),
    source,
    context: { setting: null, zone: zone as never, pitchType: "fastball" as const, swingResult: result, contactQuality: null },
  });
  const list = [
    swing("manual", "in-1", "whiff"),
    swing("manual", "in-2", "foul"),
    // 지켜본 공 · 존 밖은 지도에서 빠지므로 세지 않음
    swing("manual", "in-3", "take"),
    swing("manual", "out", "whiff"),
    swing("device", "in-4", "foul"),
    swing("device", "in-5", "whiff"),
    swing("device", "in-6", "foul"),
    swing("video", "in-7", "whiff"),
  ];
  const counts = swingSourceCounts(list, "zone");
  assert.deepEqual(counts, [
    { source: "manual", n: 2 },
    { source: "device", n: 3 },
    { source: "video", n: 1 },
  ]);
  // 합계는 지도 스윙 수와 같음
  assert.equal(
    counts.reduce((s, c) => s + c.n, 0),
    whiffMap(swingRows(list), "zone").swings,
  );
  assert.equal(sourceBadge(counts), "직접 2 · 장비 3 · 영상 1");
  // 출처 하나면 그 이름. 장비만 있으면 "직접 기록"이 아님
  assert.equal(sourceBadge(swingSourceCounts(list.filter((r) => r.source === "device"), "zone")), "장비 기록");
  assert.equal(sourceBadge(swingSourceCounts(list.filter((r) => r.source === "manual"), "zone")), "직접 기록");
  assert.equal(sourceBadge([]), null);

  const pitch = [rec("pitch", "in-1", "in-1"), { ...rec("pitch", "in-2", "in-1"), source: "device" as const }, rec("pitch", "in-3")];
  assert.deepEqual(pitchSourceCounts(pitch), [
    { source: "manual", n: 1 },
    { source: "device", n: 1 },
  ]);
  assert.equal(countBySource(pitch, (l) => l.length).length, 2);
});
