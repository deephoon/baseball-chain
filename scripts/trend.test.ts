// lib/trend.ts 시험. 세션 묶기(날짜 · 출처 · 장비), SEM · MDC 계산, 반복 부족 숨김, 경계값, 이항(비율) 비교, 문구 금지어
// 실행: pnpm test:web

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { assertNoBannedWords, findBannedWords } from "../lib/coach.ts";
import { fromRow, toRow, type SessionRecord } from "../lib/session.ts";
import {
  MIN_REPS,
  MIN_TRIALS,
  SHORT_TEXT,
  judgeTrend,
  mdc95,
  metricOf,
  newcombe,
  pooledSem,
  trendSessions,
  wilson,
  type TrendMetric,
  type TrendSession,
} from "../lib/trend.ts";

function rec(i: number, patch: Partial<SessionRecord> = {}): SessionRecord {
  return {
    id: `r-${i}`,
    createdAt: "2026-12-20T00:00:00.000Z",
    recordedOn: "2026-12-20",
    label: null,
    source: "device",
    captureId: null,
    repIndex: null,
    motion: "swing",
    side: "R",
    swingKind: "ball",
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
    note: null,
    cloud: "local",
    ...patch,
  };
}

const EXIT = metricOf("swing", "exitVelo")!;
const HAND = metricOf("swing", "footToHand")!;
const WHIFF = metricOf("swing", "whiffRate")!;
const COMMAND = metricOf("pitch", "commandRate")!;

// 연속 지표 세션 직접 만들기(trendSessions와 같은 모양)
function ses(date: string, values: number[], source: SessionRecord["source"] = "device", device: string | null = "trackman"): TrendSession {
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const sd = values.length < 2 ? null : Math.sqrt(values.reduce((s, x) => s + (x - mean) ** 2, 0) / (values.length - 1));
  const key = `${date}|${source === "device" ? `device:${device ?? "?"}` : source}`;
  return { key, date, source, device: source === "device" ? device : null, cond: { algoVersion: null, poseModel: null, label: null, swingKind: null }, values, n: values.length, mean, sd };
}
// 비율 세션: h번 성공 / n번
const rate = (date: string, h: number, n: number, source: SessionRecord["source"] = "manual") => ses(date, [...Array(n)].map((_, i) => (i < h ? 1 : 0)), source, null);

// ---------- 세션 묶기 ----------

test("trendSessions: 같은 날짜 · 같은 출처끼리 묶고, 장비 기록은 장비마다 따로, 날짜 오름차순", () => {
  const list = [
    rec(1, { recordedOn: "2026-12-10", exitVeloKmh: 120, device: "trackman" }),
    rec(2, { recordedOn: "2026-12-10", exitVeloKmh: 124, device: "trackman" }),
    rec(3, { recordedOn: "2026-12-10", exitVeloKmh: 130, device: "yakkertech" }),
    rec(4, { recordedOn: "2026-12-03", exitVeloKmh: 110, source: "video" }),
    rec(5, { recordedOn: "2026-12-10", exitVeloKmh: null, device: "trackman" }),
    rec(6, { recordedOn: "2026-12-10", exitVeloKmh: 140, motion: "pitch", device: "trackman" }),
  ];
  const s = trendSessions(list, EXIT);
  assert.deepEqual(
    s.map((x) => [x.date, x.key.split("|")[1], x.n, x.mean]),
    [
      ["2026-12-03", "video", 1, 110],
      ["2026-12-10", "device:trackman", 2, 122],
      ["2026-12-10", "device:yakkertech", 1, 130],
    ],
  );
  assert.equal(s[1].sd, Math.sqrt(8));
  assert.equal(s[0].sd, null);
});

test("trendSessions: 영상 지표는 영상 기록만(착지 → 손 = −footMs), 비율 지표는 대상 기록만 0/1", () => {
  const metrics = { footMs: -150, turnMs: { pelvis: -100, torso: -60 } } as unknown as SessionRecord["metrics"];
  const list = [
    rec(1, { source: "video", metrics }),
    rec(2, { source: "manual", metrics }),
    rec(3, { source: "manual", context: { setting: null, zone: "in-5", pitchType: null, swingResult: "whiff", contactQuality: null } }),
    rec(4, { source: "manual", context: { setting: null, zone: "in-5", pitchType: null, swingResult: "foul", contactQuality: null } }),
    rec(5, { source: "manual", context: { setting: null, zone: "in-5", pitchType: null, swingResult: "take", contactQuality: null } }),
  ];
  assert.deepEqual(trendSessions(list, HAND).map((s) => s.values), [[150]]);
  assert.deepEqual(trendSessions(list, metricOf("swing", "footToPelvis")!).map((s) => s.values), [[50]]);
  const w = trendSessions(list, WHIFF);
  assert.equal(w.length, 1);
  assert.deepEqual(w[0].values, [1, 0]);
  // 투수 적중: 노린 칸과 들어간 칸이 모두 있을 때만
  const p = [
    rec(6, { motion: "pitch", source: "manual", context: { setting: null, zone: "in-1", pitchType: null, swingResult: null, contactQuality: null, intendedZone: "in-1" } }),
    rec(7, { motion: "pitch", source: "manual", context: { setting: null, zone: "out", pitchType: null, swingResult: null, contactQuality: null, intendedZone: "in-1" } }),
    rec(8, { motion: "pitch", source: "manual", context: { setting: null, zone: "in-2", pitchType: null, swingResult: null, contactQuality: null, intendedZone: null } }),
  ];
  assert.deepEqual(trendSessions(p, COMMAND)[0].values, [1, 0]);
});

// ---------- SEM · MDC ----------

test("pooledSem: 세션 안 편차를 모은 표준편차, 반복 1회 세션은 뺌. MDC95 = 1.96 × √2 × SEM", () => {
  const p = pooledSem([ses("2026-12-01", [10, 12, 14]), ses("2026-12-02", [20, 22, 24]), ses("2026-12-03", [99])])!;
  assert.equal(p.df, 4);
  assert.equal(p.sem, 2);
  assert.ok(Math.abs(mdc95(2) - 1.96 * Math.SQRT2 * 2) < 1e-12);
  assert.equal(pooledSem([ses("2026-12-01", [10])]), null);
});

test("judgeTrend: 차이가 MDC보다 크면 변화, 작으면 오차 범위 안(경계값 = MDC는 변화 아님)", () => {
  const base = ses("2026-12-01", [100, 102, 104]);
  const big = judgeTrend([base, ses("2026-12-08", [110, 112, 114])], EXIT);
  assert.equal(big.status, "change");
  assert.ok(big.status !== "short" && Math.abs(big.mdc! - mdc95(2)) < 1e-12);
  assert.match(big.text, /10\.0 km\/h 빠르고, 그 차이가 같은 날 반복 오차\(MDC 5\.5 km\/h\)보다 커요/);

  const small = judgeTrend([base, ses("2026-12-08", [97, 99, 101])], EXIT);
  assert.equal(small.status, "same");
  assert.match(small.text, /3\.0 km\/h 느리지만, 차이가 같은 날 반복 오차\(MDC 5\.5 km\/h\) 안이라 변화라고 말할 수 없어요/);

  // 경계: 두 세션 SD가 같아(2) SEM = 2 고정. 차이를 MDC 바로 아래 · 위로
  const m = mdc95(2);
  const at = (d: number) => judgeTrend([base, ses("2026-12-08", [100 + d, 102 + d, 104 + d])], EXIT).status;
  assert.equal(at(m - 1e-9), "same");
  assert.equal(at(m + 1e-9), "change");
  assert.equal(at(-(m + 1e-9)), "change");
});

test("judgeTrend: 반복 부족 · 세션 1개 · 출처 다름 · 반복 값이 모두 같음 → 판정 보류(SHORT_TEXT)", () => {
  const ok = ses("2026-12-01", [100, 102, 104]);
  const cases: TrendSession[][] = [
    [],
    [ok],
    [ok, ses("2026-12-08", [110, 112])],
    [ses("2026-12-01", [100, 102]), ses("2026-12-08", [110, 112, 114])],
    // 최근 세션과 출처가 다른 세션만 있음
    [ok, ses("2026-12-08", [110, 112, 114], "video")],
    [ses("2026-12-01", [100, 100, 100]), ses("2026-12-08", [110, 110, 110])],
  ];
  for (const c of cases) {
    const v = judgeTrend(c, EXIT);
    assert.equal(v.status, "short", JSON.stringify(c.map((s) => s.values)));
    assert.ok(v.text.startsWith(SHORT_TEXT));
  }
  assert.match(judgeTrend(cases[2], EXIT).text, new RegExp(`${MIN_REPS}회 이상`));
});

test("judgeTrend: 비교 기준 prev = 같은 출처의 바로 앞 세션, first = 같은 출처의 첫 세션", () => {
  const list = [ses("2026-12-01", [100, 102, 104]), ses("2026-12-05", [130, 132, 134], "video"), ses("2026-12-06", [120, 122, 124]), ses("2026-12-09", [121, 123, 125])];
  const prev = judgeTrend(list, EXIT, "prev");
  const first = judgeTrend(list, EXIT, "first");
  assert.ok(prev.status !== "short" && prev.base.date === "2026-12-06");
  assert.equal(prev.status, "same");
  assert.ok(first.status !== "short" && first.base.date === "2026-12-01");
  assert.equal(first.status, "change");
});

test("judgeTrend: SEM은 최근 세션과 같은 출처 세션만으로 계산", () => {
  // 영상 세션의 큰 흩어짐(SD 50)이 장비 비교 기준을 넓히지 않음
  const list = [ses("2026-12-01", [100, 102, 104]), ses("2026-12-02", [0, 50, 100], "video"), ses("2026-12-08", [110, 112, 114])];
  const v = judgeTrend(list, EXIT);
  assert.ok(v.status !== "short" && v.sem === 2);
});

// ---------- 비율(이항) 비교 ----------

test("wilson · newcombe: 문헌 값(Newcombe 1998 예: 56/70 vs 48/80 → 0.0524 ~ 0.3339)", () => {
  const [lo, hi] = newcombe(56, 70, 48, 80);
  assert.ok(Math.abs(lo - 0.0524) < 5e-4, String(lo));
  assert.ok(Math.abs(hi - 0.3339) < 5e-4, String(hi));
  const [wl, wh] = wilson(81, 263);
  assert.ok(Math.abs(wl - 0.2553) < 5e-4 && Math.abs(wh - 0.3662) < 5e-4, `${wl} ${wh}`);
  // 0/n, n/n도 0 ~ 1 안
  assert.deepEqual(wilson(0, 10).map((v) => v >= 0 && v <= 1), [true, true]);
  assert.equal(wilson(10, 10)[1], 1);
});

test("judgeTrend 비율: 95% 범위가 0을 포함하지 않을 때만 변화, 세션마다 MIN_TRIALS개 미만이면 보류", () => {
  const change = judgeTrend([rate("2026-12-01", 5, 40), rate("2026-12-08", 20, 40)], WHIFF);
  assert.equal(change.status, "change");
  assert.match(change.text, /헛스윙률 50%\(20\/40\)가 바로 앞 세션\(12\.01, 40건\) 13%\(5\/40\)보다 38%p 높고, 차이의 95% 범위 \d+~\d+%p가 0을 포함하지 않아요/);
  const same = judgeTrend([rate("2026-12-01", 8, 40), rate("2026-12-08", 11, 40)], WHIFF);
  assert.equal(same.status, "same");
  assert.ok(same.status !== "short" && same.ci![0] < 0 && same.ci![1] > 0);
  const short = judgeTrend([rate("2026-12-01", 8, MIN_TRIALS), rate("2026-12-08", 11, MIN_TRIALS - 1)], WHIFF);
  assert.equal(short.status, "short");
  assert.match(short.text, new RegExp(`${MIN_TRIALS}건 이상`));
  assert.equal(judgeTrend([rate("2026-12-01", 8, MIN_TRIALS), rate("2026-12-08", 11, MIN_TRIALS)], WHIFF).status, "same");
});

// ---------- 문구 ----------

test("모든 판정 문구 · 추세 카드 문구가 금지어 검사 통과(인과 · 처방 · 증감 낱말, 동작 지표의 '약점' 없음)", () => {
  const metrics: TrendMetric[] = [EXIT, HAND, WHIFF, COMMAND, metricOf("pitch", "pitchSpeed")!, metricOf("swing", "launchAngle")!];
  const base = ses("2026-12-01", [100, 102, 104]);
  const texts: string[] = [];
  for (const m of metrics) {
    for (const list of [
      [],
      [base],
      [base, ses("2026-12-08", [110, 112, 114])],
      [base, ses("2026-12-08", [90, 92, 94])],
      [base, ses("2026-12-08", [101, 103, 105])],
      [base, ses("2026-12-08", [100, 102, 104])],
      [rate("2026-12-01", 5, 40), rate("2026-12-08", 20, 40)],
      [rate("2026-12-01", 20, 40), rate("2026-12-08", 5, 40)],
      [rate("2026-12-01", 10, 40), rate("2026-12-08", 10, 40)],
      [rate("2026-12-01", 10, 40), rate("2026-12-08", 12, 40)],
    ])
      for (const mode of ["prev", "first"] as const) texts.push(judgeTrend(list, m, mode).text);
  }
  for (const t of texts) {
    assertNoBannedWords(t);
    assert.ok(!/습니다|합니다/.test(t), t);
  }
  // 화면 글자(주석 포함 파일 전체)
  for (const f of ["components/MyTrends.tsx", "components/AccountLink.tsx"]) {
    const src = readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
    assert.deepEqual(findBannedWords(src), [], f);
  }
});

// ---------- 클라우드 왕복 · 비교 조건(A4 · A5 · A6) ----------

// 클라우드 저장 → 받아 오기 흉내: toRow → JSON(PostgREST와 같이 NaN → null) → fromRow. 기기 전용 값(device)은 사라짐
const roundTrip = (r: SessionRecord): SessionRecord => fromRow(JSON.parse(JSON.stringify(toRow(r))));
const day = (d: string) => `2026-12-${d}`;

test("A4 재현: 장비 이름이 빠지는 왕복 뒤에도 다른 장비끼리 비교하지 않음(판정이 같거나 보류)", () => {
  const list = [
    ...[130, 131, 132].map((v, i) => rec(10 + i, { recordedOn: day("01"), exitVeloKmh: v, device: "trackman" })),
    ...[136, 137, 138].map((v, i) => rec(20 + i, { recordedOn: day("08"), exitVeloKmh: v, device: "rapsodo" as SessionRecord["device"] })),
  ];
  const before = judgeTrend(trendSessions(list, EXIT), EXIT);
  const after = judgeTrend(trendSessions(list.map(roundTrip), EXIT), EXIT);
  assert.equal(before.status, "short");
  assert.equal(after.status, "short");
  assert.equal(after.text, `${SHORT_TEXT} 장비 이름을 알 수 없는 기록이라 비교하지 않아요.`);
  assertNoBannedWords(after.text);
  // 같은 장비끼리면 왕복 전에는 판정, 왕복 뒤(이름 모름)에는 보류
  const same = list.map((r) => ({ ...r, device: "trackman" as const }));
  assert.equal(judgeTrend(trendSessions(same, EXIT), EXIT).status, "change");
  assert.equal(judgeTrend(trendSessions(same.map(roundTrip), EXIT), EXIT).status, "short");
});

test("A5 재현: 추세 입력의 null · NaN은 결측(골반 45° NaN이 왕복 뒤 null이 돼도 착지 → 골반 값으로 바뀌지 않음)", () => {
  const P = metricOf("swing", "footToPelvis")!;
  const m = (pelvis: number, foot: number | null) => ({ footMs: foot, turnMs: { pelvis, torso: -60 } }) as unknown as SessionRecord["metrics"];
  const list = [rec(1, { source: "video", metrics: m(NaN, -150) }), rec(2, { source: "video", metrics: m(-100, NaN) }), rec(3, { source: "video", metrics: m(-100, null) })];
  assert.deepEqual(trendSessions(list, P), []);
  assert.deepEqual(trendSessions(list.map(roundTrip), P), []);
  // 착지 → 손은 착지 값만 쓰므로 1번만 남음(NaN · null 착지는 결측)
  assert.deepEqual(trendSessions(list.map(roundTrip), HAND).map((x) => x.values), [[150]]);
  assert.equal(roundTrip(list[0]).metrics!.turnMs.pelvis, null);
});

test("A6 재현: 계산 버전 · 자세 모델 · 선수 · 스윙 종류가 다르면 다른 세션이고 비교하지 않음(다른 조건 이름을 문구에)", () => {
  const video = (i: number, d: string, foot: number, patch: Partial<SessionRecord>) =>
    rec(i, { source: "video", recordedOn: day(d), metrics: { footMs: -foot, turnMs: { pelvis: 0, torso: 0 } } as unknown as SessionRecord["metrics"], ...patch });
  const v1 = { algoVersion: "chain-v1", poseModel: "mediapipe-lite" as const, swingKind: "tee" as const };
  const a = [150, 152, 154].map((f, i) => video(i, "01", f, v1));
  const b = [190, 192, 194].map((f, i) => video(10 + i, "08", f, { algoVersion: "chain-v2", poseModel: "mediapipe-lite+motionbert-full", swingKind: "ball" }));
  const s = trendSessions([...a, ...b], HAND);
  assert.equal(s.length, 2);
  const v = judgeTrend(s, HAND);
  assert.equal(v.status, "short");
  assert.equal(v.text, `${SHORT_TEXT} 앞 세션과 조건(계산 버전 · 자세 모델 · 스윙 종류)이 달라 비교하지 않아요. 같은 조건으로 날짜가 다른 세션이 2개 이상 있어야 비교할 수 있어요.`);
  // 선수(label)가 다른 직접 기록
  const k = [100, 102, 104].map((x, i) => rec(30 + i, { source: "manual", recordedOn: day("01"), exitVeloKmh: x, label: "김타자" }));
  const p = [140, 142, 144].map((x, i) => rec(40 + i, { source: "manual", recordedOn: day("08"), exitVeloKmh: x, label: "박타자", side: "L" }));
  const w = judgeTrend(trendSessions([...k, ...p], EXIT), EXIT);
  assert.equal(w.status, "short");
  assert.match(w.text, /조건\(선수\)이 달라/);
  // 같은 조건 세션이 앞에 있으면 그 세션과 비교(사이에 낀 다른 조건 세션은 건너뜀)
  const c = [160, 162, 164].map((f, i) => video(50 + i, "12", f, v1));
  const vc = judgeTrend(trendSessions([...a, ...b, ...c], HAND), HAND);
  assert.ok(vc.status !== "short" && vc.base.date === day("01"));
  for (const t of [v.text, w.text, vc.text]) assertNoBannedWords(t);
});
