// lib/coach.ts · lib/coachCurve.ts 시험. 실제 public/data/coach/*.json과 샘플 시행 파일을 fs로 읽음
// 실행: pnpm test:web

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  assertNoBannedWords,
  battedBall,
  BANNED_WORDS,
  cueCopy,
  cueMetrics,
  curveIndexToMs,
  curveMsToIndex,
  CURVE_POINTS,
  energyPath,
  EXPLAIN_ONLY,
  findBannedWords,
  formatValue,
  hasBatchim,
  loadCoach,
  parseCoach,
  peersFor,
  percentileFor,
  rankCues,
  subjectParticle,
  topicParticle,
  trialCurve,
  videoCues,
  type CoachData,
} from "../lib/coach.ts";
import { percentileOf, quantile, type RefRow } from "../lib/chain.ts";
import type { Trial, TrialHeader } from "../lib/trial.ts";
import type { SessionMetrics } from "../lib/session.ts";

const root = new URL("../", import.meta.url);
const readJson = (p: string) => JSON.parse(readFileSync(new URL(p, root), "utf8"));
const DATA: Record<"pitch" | "swing", CoachData> = {
  pitch: parseCoach(readJson("public/data/coach/pitch.json")),
  swing: parseCoach(readJson("public/data/coach/swing.json")),
};
const clone = (d: CoachData): CoachData => structuredClone(d);

// ---------- 타입 · 필드 ----------

const isNum = (x: unknown) => typeof x === "number" && Number.isFinite(x);
const isStr = (x: unknown) => typeof x === "string";
const isPair = (x: unknown) => Array.isArray(x) && x.length === 2 && x.every(isNum);

function checkAssoc(a: Record<string, unknown>, where: string) {
  for (const k of ["r", "p", "q"]) assert.ok(isNum(a[k]), `${where}.${k}`);
  assert.ok(isPair(a.ci), `${where}.ci`);
  assert.equal(typeof a.pass, "boolean", `${where}.pass`);
  assert.ok(["약", "중", "강"].includes(a.tier as string), `${where}.tier`);
  assert.ok(a.dir === 1 || a.dir === -1, `${where}.dir`);
  const w = a.within as Record<string, unknown>;
  assert.equal(typeof w.same_sign, "boolean", `${where}.within.same_sign`);
  assert.ok(isPair(w.ci), `${where}.within.ci`);
  assert.equal(typeof a.college_same_sign, "boolean", `${where}.college_same_sign`);
}

for (const motion of ["pitch", "swing"] as const) {
  test(`${motion}: JSON 구조가 CoachData 타입과 맞음`, () => {
    const d = DATA[motion];
    assert.equal(d.version, 1);
    assert.ok(isStr(d.license) && d.license.includes("CC BY-NC-SA"));
    assert.ok(isStr(d.outcome.code) && isStr(d.outcome.name) && isStr(d.outcome.unit));
    assert.equal(Object.keys(d.trials).length, d.n_trials);
    for (const m of d.metrics) {
      const w = `metrics.${m.code}`;
      for (const k of ["code", "name", "unit", "phase", "part"] as const) assert.ok(isStr(m[k]), `${w}.${k}`);
      assert.ok(m.event === null || isStr(m.event), `${w}.event`);
      assert.ok(["실측", "계산", "추정"].includes(m.evidence), `${w}.evidence`);
      assert.ok(m.icc === null || isNum(m.icc), `${w}.icc`);
      assert.equal(typeof m.candidate, "boolean", `${w}.candidate`);
      // 후보만 assoc 있음
      assert.equal(m.assoc !== undefined, m.candidate, `${w}.assoc 유무`);
      if (m.assoc) checkAssoc(m.assoc as unknown as Record<string, unknown>, w);
    }
    // 시행 값 키 = 지표 정의 + 에너지 경로 표의 설명용 관절(투구)
    const codes = new Set([...d.metrics.map((m) => m.code), ...(d.energy?.joints.map((j) => j.code) ?? [])]);
    for (const [id, t] of Object.entries(d.trials)) {
      assert.ok(isStr(t.athlete) && isNum(t.outcome) && isStr(t.level), `trials.${id}`);
      for (const [k, v] of Object.entries(t.v)) {
        assert.ok(codes.has(k), `trials.${id}.v.${k} 정의 없음`);
        assert.ok(isNum(v), `trials.${id}.v.${k}`);
      }
    }
    const c = d.curves;
    const nPh = c.phases.length;
    assert.equal(c.n_points_per_phase, CURVE_POINTS);
    assert.deepEqual(c.phase_marks, Array.from({ length: nPh + 1 }, (_, i) => i * CURVE_POINTS));
    for (const ch of c.channels) {
      for (const b of [ch.fast, ch.all]) {
        assert.equal(b.mean.length, nPh * CURVE_POINTS, ch.code);
        assert.equal(b.sd.length, nPh * CURVE_POINTS, ch.code);
        assert.ok(b.mean.every((x) => x === null || isNum(x)), ch.code);
      }
      for (const w of ch.windows) assert.ok(isPair(w) && w[0] <= w[1] && w[1] < nPh * CURVE_POINTS, ch.code);
    }
    for (const [k, v] of Object.entries(d.consistency)) {
      assert.ok(codes.has(k), k);
      assert.ok((v.icc === null || isNum(v.icc)) && (v.within_cv === null || isNum(v.within_cv)), k);
    }
    for (const [k, v] of Object.entries(d.fast_vs_slow)) assert.ok(codes.has(k) && isNum(v.diff) && isPair(v.ci), k);
    for (const [id, ps] of Object.entries(d.peers)) {
      assert.ok(d.trials[id], `peers.${id}`);
      for (const p of ps) assert.ok(isStr(p.trial) && isStr(p.athlete) && isNum(p.outcome) && isNum(p.dist), `peers.${id}`);
    }
    for (const vm of d.video.metrics) {
      assert.ok(isStr(vm.code) && isStr(vm.name) && isStr(vm.unit));
      checkAssoc(vm.assoc as unknown as Record<string, unknown>, `video.${vm.code}`);
    }
    assert.ok(isNum(d.meta.n_athletes) && isStr(d.meta.note));
    if (motion === "pitch") {
      assert.ok(d.energy && !d.batted);
      for (const j of d.energy!.joints) {
        assert.ok(isStr(j.code) && isStr(j.name) && typeof j.cue === "boolean");
        assert.ok(["transfer", "generation", "absorption"].includes(j.kind));
        assert.ok(isNum(d.energy!.fast_median[j.code]), j.code);
      }
    } else {
      assert.ok(d.batted && !d.energy);
      const b = d.batted!;
      assert.ok(isNum(b.ev_slope.slope) && isPair(b.la_model.ci) && typeof b.la_model.pass === "boolean");
      for (const k of ["intercept", "attack_angle", "contact_depth"] as const) assert.ok(isNum(b.la_model.coef[k]));
      assert.equal(b.by_zone.length, 13);
    }
  });
}

test("parseCoach: 형식이 다르면 오류", () => {
  assert.throws(() => parseCoach(null));
  assert.throws(() => parseCoach({ version: 2 }));
  const bad = { ...readJson("public/data/coach/swing.json") };
  delete bad.trials;
  assert.throws(() => parseCoach(bad), /trials/);
});

test("loadCoach: 실패는 캐시하지 않고, 성공은 캐시함", async () => {
  const orig = globalThis.fetch;
  let calls = 0;
  let fail = true;
  globalThis.fetch = (async () => {
    calls++;
    if (fail) return new Response("no", { status: 500 });
    return new Response(readFileSync(new URL("public/data/coach/swing.json", root)), { status: 200 });
  }) as typeof fetch;
  try {
    await assert.rejects(loadCoach("swing"));
    fail = false;
    const a = await loadCoach("swing");
    const b = await loadCoach("swing");
    assert.equal(a, b);
    assert.equal(calls, 2);
  } finally {
    globalThis.fetch = orig;
  }
});

// ---------- 백분위 ----------

test("percentileFor: 그 선수의 시행은 분포에서 모두 빠짐 (변이로 증명)", () => {
  const d = clone(DATA.pitch);
  const id = "pitch-1031_2";
  const me = d.trials[id];
  const code = "max_torso_rotational_velo";
  const v = me.v[code];
  const before = percentileFor(d, code, v, { excludeAthlete: me.athlete })!;
  const mine = Object.values(d.trials).filter((t) => t.athlete === me.athlete);
  assert.ok(mine.length >= 2, "같은 선수 시행 2개 이상");
  // 같은 선수 시행 값을 극단으로 바꿔도 결과가 같아야 함
  for (const t of mine) t.v[code] = -1e9;
  assert.equal(percentileFor(d, code, v, { excludeAthlete: me.athlete }), before);
  // 빼지 않으면 달라짐 (변이가 실제로 영향이 있는 자리인지 확인)
  assert.notEqual(percentileFor(d, code, v), before);
  // 기대값: 다른 선수 시행만으로 계산
  const others = Object.values(DATA.pitch.trials).filter((t) => t.athlete !== me.athlete).map((t) => t.v[code]).filter(Number.isFinite);
  assert.equal(before, percentileOf(others, v));
  assert.equal(percentileFor(d, code, null), null);
  assert.equal(percentileFor(d, code, NaN), null);
  assert.equal(percentileFor(d, "no_such_code", 1), null);
});

// ---------- 점검 순위 ----------

test("cueMetrics: 통과 · 후보만, 설명용 제외", () => {
  for (const d of [DATA.pitch, DATA.swing]) {
    const cm = cueMetrics(d);
    for (const m of cm) {
      assert.ok(m.candidate && m.assoc?.pass);
      assert.ok(!EXPLAIN_ONLY.includes(m.code));
    }
    const nPass = d.metrics.filter((m) => m.candidate && m.assoc?.pass).length;
    const nExplain = d.metrics.filter((m) => m.assoc?.pass && EXPLAIN_ONLY.includes(m.code)).length;
    assert.equal(nExplain, 1);
    assert.equal(cm.length, nPass - nExplain);
  }
  assert.equal(cueMetrics(DATA.pitch).length, 14);
  assert.equal(cueMetrics(DATA.swing).length, 5);
});

test("rankCues: 점수 정렬 · 중앙값 위 제외 · 개수 제한", () => {
  for (const d of [DATA.pitch, DATA.swing]) {
    let nonEmpty = 0;
    for (const id of Object.keys(d.trials)) {
      const all = rankCues(d, id, { limit: 99 });
      const t = d.trials[id];
      for (let i = 1; i < all.length; i++) assert.ok(all[i - 1].score <= all[i].score);
      for (const c of all) {
        assert.ok(c.score < 0, "중앙값 아래만");
        assert.ok(c.percentile <= 50 + 1e-9, `${c.code} ${c.percentile}`);
        // 점수 정의 재계산
        const xs = Object.values(d.trials).filter((x) => x.athlete !== t.athlete).map((x) => x.v[c.code]).filter(Number.isFinite);
        const med = quantile(xs, 0.5);
        const m = xs.reduce((a, b) => a + b, 0) / xs.length;
        const sd = Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1));
        assert.ok(Math.abs(c.score - ((c.value - med) / sd) * c.dir) < 1e-9);
        assert.ok(!EXPLAIN_ONLY.includes(c.code));
      }
      assert.deepEqual(rankCues(d, id).map((c) => c.code), all.slice(0, 3).map((c) => c.code));
      if (all.length) nonEmpty++;
    }
    assert.ok(nonEmpty > 0);
  }
});

test("rankCues: 미통과 · 설명용 지표는 극단 값이어도 안 나옴", () => {
  const d = DATA.pitch;
  const failCode = d.metrics.find((m) => m.candidate && m.assoc && !m.assoc.pass)!.code;
  const vals: Record<string, number> = { [failCode]: -1e9, thorax_distal_transfer_fp_br: -1e9 };
  assert.deepEqual(rankCues(d, vals), []);
  // 같은 극단 값을 통과 지표에 주면 나옴 (필터가 통과 여부로만 갈리는지)
  const ok = rankCues(d, { max_torso_rotational_velo: -1e9 });
  assert.equal(ok.length, 1);
  assert.equal(ok[0].code, "max_torso_rotational_velo");
});

test("rankCues: dir −1 지표는 큰 값이 빠른 쪽 반대", () => {
  const d = DATA.pitch;
  const m = d.metrics.find((x) => x.code === "arm_slot")!;
  assert.equal(m.assoc!.dir, -1);
  const hi = rankCues(d, { arm_slot: 1e3 });
  assert.equal(hi.length, 1);
  assert.ok(hi[0].percentile < 1 && hi[0].score < 0);
  assert.ok(hi[0].copy.trend.includes("작은 경향"));
  assert.deepEqual(rankCues(d, { arm_slot: -1e3 }), []);
});

test("rankCues: 통과 지표가 없거나 모두 중앙값 위면 빈 배열", () => {
  const none = clone(DATA.swing);
  for (const m of none.metrics) if (m.assoc) m.assoc.pass = false;
  assert.deepEqual(rankCues(none, Object.keys(none.trials)[0]), []);
  const top: Record<string, number> = {};
  for (const m of cueMetrics(DATA.swing)) top[m.code] = m.assoc!.dir * 1e9;
  assert.deepEqual(rankCues(DATA.swing, top), []);
  assert.deepEqual(rankCues(DATA.swing, "no-such-trial"), []);
});

// ---------- 문구 ----------

test("금지어: 모든 생성 문구와 JSON name · part · phase", () => {
  const texts: string[] = [];
  for (const d of [DATA.pitch, DATA.swing]) {
    for (const m of d.metrics) texts.push(m.name, m.part, m.phase);
    for (const c of d.curves.channels) texts.push(c.name);
    for (const v of d.video.metrics) texts.push(v.name);
    for (const j of d.energy?.joints ?? []) texts.push(j.name);
    texts.push(d.outcome.name);
    for (const id of Object.keys(d.trials)) {
      for (const c of rankCues(d, id, { limit: 99 })) texts.push(...Object.values(c.copy).filter((s): s is string => !!s));
    }
    // 통과 지표 전부에 대해 상 · 하위 문구 둘 다 생성
    for (const m of cueMetrics(d)) {
      for (const sign of [-1, 1]) {
        const base = { code: m.code, name: m.name, unit: m.unit, value: sign * 3.21, percentile: sign > 0 ? 80 : 10, score: sign, median: 0, target: 1, tier: m.assoc!.tier, dir: m.assoc!.dir, withinSame: true, event: m.event, part: m.part, evidence: m.evidence };
        texts.push(...Object.values(cueCopy(base, d.outcome, d.n_athletes)).filter((s): s is string => !!s));
      }
    }
  }
  assert.ok(texts.length > 1000);
  for (const s of texts) assertNoBannedWords(s);
  // 검사기 자체가 잡는지
  for (const w of BANNED_WORDS) assert.throws(() => assertNoBannedWords(`앞 ${w} 뒤`));
  assert.throws(() => assertNoBannedWords("약점 칸"));
  assert.deepEqual(findBannedWords("약점 칸", { metric: false }), []);
});

test("H4 금지어: 새다 · 오르다 해요체 · 합니다체 활용형도 잡고, 정상 문구는 통과", () => {
  for (const s of ["힘이 새요", "에너지가 샐 수 있어요", "힘이 샙니다", "구속이 올라요", "구속이 오릅니다"]) {
    assert.ok(findBannedWords(s).length > 0, s);
  }
  for (const s of [
    "새 기록",
    "새로 측정한 값이에요",
    "오른쪽 발",
    "배트가 올라가는 각도예요",
    "오른손 타자",
    "새벽",
    "올라간 배트 끝",
    "공이 떠요",
    "새길 만한 기록",
  ]) {
    assert.deepEqual(findBannedWords(s), [], s);
  }
});

test("(c) formatValue: 같은 단위는 크기와 상관없이 같은 소수 자리", () => {
  const dec = (s: string) => s.match(/\.(\d+)/)?.[1].length ?? 0;
  const cases: Record<string, number[]> = {
    "deg/s": [9.24, 46.4, 129, 1210],
    deg: [0.5, 5.27, 32.6, 119],
    ms: [8.4, 22.2, 117],
    "J/kg": [0.0178, 0.46, 4.297, 12.3],
    "N/BW": [0.0489, 1.66],
    "BW·s": [0.00672, 0.278],
    "m/s": [0.0361, 3.09, 11.2],
  };
  for (const [u, xs] of Object.entries(cases)) {
    const d = new Set(xs.map((x) => dec(formatValue(x, u))));
    assert.equal(d.size, 1, `${u}: ${xs.map((x) => formatValue(x, u)).join(", ")}`);
  }
  assert.equal(formatValue(776, "deg/s"), "776°/s");
  assert.equal(formatValue(9.24, "deg/s"), "9°/s");
  assert.equal(formatValue(5.27, "deg"), "5.3°");
});

// N5: 고정 자리로 반올림해 0이 되는 0 아닌 값은 유효숫자 2자리("0.00" 대신 "0.0025")
test("N5 formatValue: 0이 아닌 작은 값이 '0.00'으로 보이지 않음(유효숫자 2자리), 0은 고정 자리 그대로", () => {
  assert.equal(formatValue(0.0025, "BW·s"), "0.0025 BW·s");
  assert.equal(formatValue(-0.0025, "BW·s"), "-0.0025 BW·s");
  assert.equal(formatValue(0.004, "J/kg"), "0.0040 J/kg");
  assert.equal(formatValue(0.3, "deg/s"), "0.30°/s");
  assert.equal(formatValue(0.04, "deg"), "0.040°");
  assert.equal(formatValue(0, "BW·s"), "0.00 BW·s");
  // 고정 자리로 0이 아니면 기존 그대로
  assert.equal(formatValue(0.005, "BW·s"), "0.01 BW·s");
  assert.equal(formatValue(0.6, "deg/s"), "1°/s");
  // 실제 자료: 타격 lead_brake_impulse 차이 0.0025
  for (const v of [0.0025, -0.0012, 0.00049]) assert.doesNotMatch(formatValue(v, "BW·s"), /^-?0\.00 /, String(v));
});

// P4: N5 규칙(반올림해 0이 되는 0 아닌 값은 유효숫자 2자리)을 fraction(키의 N%)에도. fmtPlusMinus도 같은 규칙
test("P4 전수: 모든 단위(자료 지표 단위 · 고정 자리 단위 · fraction · 목록 밖 단위)에서 0 아닌 값이 0으로 표시되지 않음", async () => {
  const { fmtPlusMinus, fmtValue } = await import("../components/coach/model.ts");
  const units = new Set<string>(["fraction", "deg", "deg/s", "ms", "in", "J/kg", "N/BW", "BW", "BW·s", "m/s", "mph", "x"]);
  for (const d of [DATA.pitch, DATA.swing]) for (const m of d.metrics) if (m.unit !== "0/1") units.add(m.unit);
  const tiny = [1e-6, 4e-5, 0.0004, 0.0049, 0.004, 0.04, 0.049, 0.4];
  const zeroNum = (out: string) => {
    const m = out.match(/-?\d+(?:\.\d+)?(?:e-?\d+)?/);
    return m ? Number(m[0]) === 0 : true;
  };
  const bad: string[] = [];
  for (const u of units) {
    for (const v of tiny.flatMap((x) => [x, -x])) {
      for (const [f, out] of [
        ["formatValue", formatValue(v, u)],
        ["fmtValue", fmtValue(v, u)],
        ["fmtPlusMinus", fmtPlusMinus(v, u)],
      ] as const) {
        if (zeroNum(out)) bad.push(`${f}(${v}, ${u}) = ${out}`);
      }
    }
    // 0은 0 그대로
    assert.ok(zeroNum(formatValue(0, u)), u);
  }
  assert.deepEqual(bad, []);
  assert.equal(formatValue(0.0004, "fraction"), "키의 0.040%");
  assert.equal(fmtPlusMinus(0.0004, "fraction"), "키의 ±0.040%");
  assert.equal(fmtPlusMinus(-0.0004, "fraction"), "키의 ±0.040%");
  // 고정 자리로 0이 아니면 그대로
  assert.equal(formatValue(0.043, "fraction"), "키의 4.3%");
  assert.equal(fmtPlusMinus(0.024, "fraction"), "키의 ±2.4%");
  assert.equal(formatValue(0, "fraction"), "키의 0.0%");
});

// N4: 금지어는 낱말 줄기(오르 · 오른 · 올라 · 올랐 · 새(용언))로 잡고, 허용 표현은 예외 목록으로
const BANNED_EXAMPLES = [
  // 이번 리뷰
  "구속이 오르게 돼요",
  "힘이 새게 돼요",
  "힘이 새지요",
  "구속이 올라서",
  "구속이 오르지요",
  // 이전 리뷰
  "힘이 새요",
  "에너지가 샐 수 있어요",
  "힘이 샙니다",
  "구속이 올라요",
  "구속이 오릅니다",
  "힘이 어디서 새는지",
  "힘이 새고 있어요",
  "힘이 새어 나가요",
  "에너지가 샌다",
  "구속이 오르면",
  "구속이 올랐어요",
  "구속이 오른다",
  // 같은 줄기 다른 어미
  "구속이 오를 거예요",
  "구속이 오른 만큼",
  "힘이 샜어요",
  "구속이 올라가요",
  // P3: 새다 명사형(새기) · 상승 · 증가 동사 줄기(빨라지 · 높아지 · 늘어나 · 커지 · 좋아지)
  "에너지가 새기 쉬워요",
  "골반에서 에너지가 새기도 해요",
  "이 자세면 구속이 빨라져요",
  "분리각을 키우면 구속이 높아져요",
  "구속이 빨라질 수 있어요",
  "타구 속도가 빨라졌어요",
  "발사각이 높아지는 경향",
  "비거리가 늘어나요",
  "배트 속도가 늘어난 만큼",
  "구속이 늘었어요",
  "분리각이 커지면 구속도",
  "타구 속도가 커져요",
  "구속이 좋아져요",
];
const ALLOWED_EXAMPLES = [
  "새 기록",
  "새 기록을 남겨요",
  "새로 측정한 값이에요",
  "새로 고침",
  "새벽",
  "새길 만한 기록",
  "오른쪽 발",
  "오른쪽 반",
  "오른손 타자",
  "오른발",
  "배트가 올라가는 각도예요",
  "배트가 올라가는(+) 각도",
  "임팩트 시 배트가 공을 맞히며 올라가는 수직 각도 (°)",
  "올라간 배트 끝",
  "클라우드에 올라가지 않아요",
  "공이 떠요",
  "냄새",
  "틈새",
  "샌드박스",
  "힘이 어디서 만들어져 어디로 넘어가는지",
  // P3 허용: 화면에 실제로 있는 몸 움직임 · 측정 정의 문구
  "앞발이 닿은 뒤 손이 가장 빨라지기까지 걸린 시간이에요.",
  "앞발 착지 뒤 손이 가장 빨라지는 장면까지",
  "힘 전달 열화상 · 운동 에너지가 늘어나는 속도 기준",
  "새 기록이 늘 같은 자리에",
  "같은 선수의 빠른 시행에서 5.2°/s 컸어요",
  "커서를 올리면",
];

test("N4 금지어 줄기 규칙: 금지 예문 전부 잡고, 허용 예문 전부 통과", () => {
  const missed = BANNED_EXAMPLES.filter((s) => findBannedWords(s, { metric: false }).length === 0);
  assert.deepEqual(missed, []);
  const falsePos = ALLOWED_EXAMPLES.filter((s) => findBannedWords(s, { metric: false }).length > 0).map((s) => `${s}: ${findBannedWords(s, { metric: false })}`);
  assert.deepEqual(falsePos, []);
});

// Q7: 사동 줄기(높여 · 키워 · 올려 · 늘려 · 빠르게 해)와 한자어(증가 · 감소 · 손실 · 향상 계열)도 금지. 화면 소스의 조작 · 업로드 · 궤적 문구만 허용
const BANNED_Q7 = [
  "구속을 높여줘요",
  "구속을 높여 줘요",
  "분리각을 키워요",
  "골반 회전을 키워 보세요",
  "타구 속도를 올려요",
  "구속을 올려 줘요",
  "배트 속도를 늘려요",
  "팔 스윙을 빠르게 해요",
  "골반을 빠르게 하면",
  "구속이 증가해요",
  "타구 속도 증가",
  "회전이 감소해요",
  "에너지 손실이 커요",
  "구속 향상",
  "구속이 상승해요",
  "배트 속도가 저하돼요",
  "비거리 증대",
];
const ALLOWED_Q7 = [
  // 화면 소스에 실제로 있는 문구(조작 · 업로드 · 궤적 설명)
  "중앙값을 세로 눈금으로 깔고 내 값을 점으로 올려요.",
  "기기 기록은 그대로 있고, 다음 동기화 때 다시 올려요.",
  "양수(+)는 살짝 올려 치는 궤적, 음수(-)는 내려 치는 궤적을 뜻해요.",
  "불펜 투구 측면 영상 올리기 (MP4 · MOV)",
  "점에 마우스를 올리면 정확한 시점(ms)이 보여요",
  "허리 높이에서 찍어요",
  "앞다리를 가장 높이 든 순간",
  "팔로스루 · 감속",
  "몸통 → 팔 가속 전달",
];

test("Q7 금지어 사동 · 한자어: 금지 예문 전부 잡고, 화면 소스의 허용 문구는 통과", () => {
  const missed = BANNED_Q7.filter((s) => findBannedWords(s, { metric: false }).length === 0);
  assert.deepEqual(missed, []);
  const falsePos = ALLOWED_Q7.filter((s) => findBannedWords(s, { metric: false }).length > 0).map((s) => `${s}: ${findBannedWords(s, { metric: false })}`);
  assert.deepEqual(falsePos, []);
});

test("문구: 해요체 · 예시 형식", () => {
  const [c] = rankCues(DATA.pitch, { max_torso_rotational_velo: 500 });
  assert.equal(c.copy.title, "몸통 최고 회전 속도");
  assert.equal(c.copy.trend, "구속이 빠른 선수일수록 몸통 최고 회전 속도가 큰 경향이 있었어요 (측정 선수 100명, 연관 강)");
  assert.match(c.copy.current, /^지금 500°\/s · 측정 선수 중 빠른 쪽 방향 기준 하위 \d+%예요$/);
  assert.equal(c.copy.within, "같은 선수 안에서도 같은 방향이었어요");
  assert.equal(c.copy.tail, "선수 사이 비교예요. 바꾸면 얼마나 달라지는지는 알 수 없어요.");
  const [s] = rankCues(DATA.swing, { pelvis_angular_velocity_swing_max_x: 100 });
  assert.ok(s.copy.trend.startsWith("배트 속도가 빠른 선수일수록 "));
  // 한 선수 안 반대 방향이면 생략
  const [h] = rankCues(DATA.pitch, { max_shoulder_horizontal_abduction: -50 });
  assert.equal(h.withinSame, false);
  assert.equal(h.copy.within, null);
  assert.match(c.copy.reference, /^참고 기준은 측정 선수 중 빠른 쪽 상위 25% 선이에요 \(.+°\/s\)$/);
});

test("조사: 받침 처리", () => {
  assert.equal(subjectParticle("구속"), "이");
  assert.equal(subjectParticle("배트 속도"), "가");
  assert.equal(subjectParticle("최대 어깨 외회전(레이백)"), "이");
  // 끝 괄호 묶음은 건너뛰고 그 앞 낱말로 판단
  assert.equal(subjectParticle("팔 각도(암 슬롯)"), "가");
  assert.equal(topicParticle("던지는 어깨 에너지 생성(착지→릴리스)"), "은");
  assert.equal(subjectParticle("던지는 어깨 에너지 생성(착지→릴리스)"), "이");
  assert.equal(topicParticle("골반 회전 속도(최고)"), "는");
  assert.equal(subjectParticle("손 경로 길이(배트 가속→임팩트)"), "가");
  assert.equal(subjectParticle("앞발 힘 앞뒤(x, + = 홈 쪽)"), "가");
  assert.equal(subjectParticle("몸통 회전(최대)(착지)"), "이");
  // 괄호만 있으면 괄호 속으로 판단
  assert.equal(subjectParticle("(레이백)"), "이");
  assert.equal(subjectParticle("앞무릎 각속도(x)"), "가");
  assert.equal(subjectParticle("보폭 방향(+ = 몸 건너 디딤)"), "이");
  assert.equal(subjectParticle("골반 45"), "가");
  assert.equal(subjectParticle("시행 3"), "이");
  assert.equal(topicParticle("선수"), "는");
  assert.equal(topicParticle("팔꿈치 굽힘"), "은");
  assert.equal(hasBatchim(""), false);
  // TrialViewer.tsx 원래 로직과 한글 끝 글자에서 같은 결과
  const orig = (w: string) => {
    const code = w.charCodeAt(w.length - 1);
    return code >= 0xac00 && code <= 0xd7a3 && (code - 0xac00) % 28 !== 0;
  };
  for (const w of ["골반", "몸통", "팔", "손", "앞발 착지", "릴리스", "임팩트", "레이백"]) assert.equal(hasBatchim(w), orig(w), w);
});

test("formatValue: fraction은 키의 N.N%(백분율 소수 1자리)", () => {
  assert.equal(formatValue(0.0097, "fraction"), "키의 1.0%");
  assert.equal(formatValue(0.0431, "fraction"), "키의 4.3%");
  assert.equal(formatValue(-0.118, "fraction"), "키의 -11.8%");
  // cueCopy 문장도 같은 표시
  const [c] = rankCues(DATA.swing, { contact_depth: -0.5 });
  assert.equal(c.code, "contact_depth");
  assert.match(c.copy.current, /^지금 키의 -50\.0% · /);
  assert.match(c.copy.reference, /\(키의 -?\d+\.\d%\)$/);
});

test("consistency: SEM · MDC95가 REPORT F 표와 같음", () => {
  assert.deepEqual(DATA.pitch.consistency.max_torso_rotational_velo, { icc: 0.941, within_cv: 0.0152, sem: 21.5, mdc95: 59.7 });
  const s = DATA.swing.consistency.pelvis_angular_velocity_swing_max_x;
  assert.equal(s.sem, 30);
  assert.equal(s.mdc95, 83.1);
  for (const d of [DATA.pitch, DATA.swing]) {
    for (const [k, v] of Object.entries(d.consistency)) {
      assert.ok(v.sem === null || isNum(v.sem), k);
      assert.ok(v.mdc95 === null || isNum(v.mdc95), k);
    }
  }
});

test("빠른 집단 기준 · 머신 공: 문자열 대신 구조 필드", () => {
  assert.deepEqual([DATA.swing.curves.fast_cut, DATA.swing.curves.n_fast], [{ value: 67.99, unit: "mph" }, 33]);
  assert.deepEqual([DATA.pitch.curves.fast_cut, DATA.pitch.curves.n_fast], [{ value: 87.24, unit: "mph" }, 34]);
  assert.deepEqual([DATA.pitch.energy!.fast_cut, DATA.pitch.energy!.n_fast], [{ value: 87.24, unit: "mph" }, 34]);
  assert.equal(DATA.swing.batted!.machine_mph, 59);
});

// ---------- 곡선 ----------

function makeTrial(header: Partial<TrialHeader> & { columns: string[] }, rows: number[][]): Trial {
  const data = new Float32Array(rows.flat());
  const index = new Map(header.columns.map((c, i) => [c, i]));
  return {
    header: {
      id: "t", source_id: "t", motion: "pitch", handedness: "R", frames: rows.length, sample_hz: 1000,
      events_ms: {}, joints: {}, segments: [], units: {}, evidence: {}, body_mass_kg: 100, license: "",
      ...header,
    } as TrialHeader,
    data,
    motionType: "pitch",
    source: "sample",
    col: (n) => index.get(n) ?? -1,
  };
}

// t = −1000..100 ms (1 ms 간격), 값 = 시각 그대로(선형) → 보간 결과를 식으로 확인 가능
function linearTrial(handedness: "R" | "L", events: Record<string, number>, mass = 80): Trial {
  const cols = ["t_ms", "elbow_angle_x", "lead_force_y_bw", "lead_force_x_bw", "thorax_dist_seg_pwr", "elbow_energy_generated", "pelvis_angle_z"];
  const rows: number[][] = [];
  for (let t = -1000; t <= 100; t++) rows.push([t, t, t, t, t, t, t]);
  return makeTrial({ columns: cols, handedness, events_ms: events, body_mass_kg: mass }, rows);
}

const PITCH_EV = { peak_knee_height: -700, foot_contact: -160, max_external_rotation: -30, ball_release: 0 };

test("trialCurve: 국면 경계 · 보간 · 부호 · kg 나눔 (합성 시행)", () => {
  const d = DATA.pitch;
  const tr = linearTrial("R", PITCH_EV);
  const c = trialCurve(tr, "elbow_angle_x", "pitch", d)!;
  assert.equal(c.length, 303);
  // 경계 이벤트는 앞 국면 100번 · 다음 국면 0번에 두 번
  assert.equal(c[0], -700);
  assert.equal(c[100], -160);
  assert.equal(c[101], -160);
  assert.equal(c[201], -30);
  assert.equal(c[202], -30);
  assert.equal(c[302], 0);
  // 국면 안 등간격 선형 보간: 첫 국면 50번 = (−700 + −160) / 2
  assert.ok(Math.abs(c[50] - -430) < 1e-9);
  assert.ok(Math.abs(c[101 + 25] - (-160 + 130 * 0.25)) < 1e-9);
  // 힘 y: 오른손 그대로, 왼손 −1
  assert.equal(trialCurve(tr, "lead_force_y_bw", "pitch", d)![0], -700);
  const left = linearTrial("L", PITCH_EV);
  assert.equal(trialCurve(left, "lead_force_y_bw", "pitch", d)![0], 700);
  assert.equal(trialCurve(left, "lead_force_x_bw", "pitch", d)![0], -700);
  // 에너지 흐름: W → W/kg
  assert.ok(Math.abs(trialCurve(tr, "thorax_dist_seg_pwr", "pitch", d)![0] - -700 / 80) < 1e-9);
  assert.ok(Math.abs(trialCurve(tr, "elbow_energy_generated", "pitch", d)![0] - -700 / 80) < 1e-9);
  // 관절 각도는 그대로
  assert.equal(trialCurve(left, "pelvis_angle_z", "pitch", d)![0], -700);
});

test("trialCurve: 이벤트 없음 · 채널 없음이면 null, 결측 많은 국면은 NaN", () => {
  const d = DATA.pitch;
  const { peak_knee_height: _pkh, ...noPkh } = PITCH_EV;
  void _pkh;
  assert.equal(trialCurve(linearTrial("R", noPkh), "elbow_angle_x", "pitch", d), null);
  // 창 밖 국면은 곡선 전체를 버리지 않고 그 국면만 NaN(F7, 아래 시험)
  assert.equal(trialCurve(linearTrial("R", PITCH_EV), "no_such", "pitch", d), null);
  // 데이터에 띠가 없는 열은 null
  assert.equal(trialCurve(linearTrial("R", PITCH_EV), "t_ms", "pitch", d), null);
  // 이벤트 순서가 뒤집히면 null
  assert.equal(trialCurve(linearTrial("R", { ...PITCH_EV, foot_contact: -10 }), "elbow_angle_x", "pitch", d), null);
  // 둘째 국면 값 대부분 NaN → 그 국면만 NaN
  const tr = linearTrial("R", PITCH_EV);
  const w = tr.header.columns.length;
  const ci = tr.col("elbow_angle_x");
  for (let f = 0; f < tr.header.frames; f++) {
    const t = tr.data[f * w];
    if (t > -150 && t < -40) tr.data[f * w + ci] = NaN;
  }
  const c = trialCurve(tr, "elbow_angle_x", "pitch", d)!;
  assert.ok(Number.isFinite(c[50]) && Number.isNaN(c[150]) && Number.isFinite(c[250]));
});

// F7: 기록 밖 국면만 NaN(pipeline/coach/curves.py resample: a < t[0] 또는 b > t[-1]인 국면만 건너뜀)
test("F7 trialCurve: 첫 · 끝 국면이 기록 밖이면 그 국면만 NaN, 나머지 국면 값은 그대로", () => {
  const d = DATA.pitch;
  const full = trialCurve(linearTrial("R", PITCH_EV), "elbow_angle_x", "pitch", d)!;
  const seg = (c: Float64Array, p: number) => Array.from(c.subarray(p * CURVE_POINTS, (p + 1) * CURVE_POINTS));
  // 첫 국면 시작(다리 최고점)이 기록 시작보다 앞: 0번 국면만 NaN
  const early = trialCurve(linearTrial("R", { ...PITCH_EV, peak_knee_height: -1500 }), "elbow_angle_x", "pitch", d);
  assert.ok(early, "첫 국면만 창 밖이면 곡선 유지");
  assert.equal(early.length, 3 * CURVE_POINTS);
  assert.ok(seg(early, 0).every(Number.isNaN));
  assert.deepEqual(seg(early, 1), seg(full, 1));
  assert.deepEqual(seg(early, 2), seg(full, 2));
  // 끝 국면 끝(릴리스)이 기록 끝보다 뒤: 2번 국면만 NaN
  const late = trialCurve(linearTrial("R", { ...PITCH_EV, ball_release: 500 }), "elbow_angle_x", "pitch", d);
  assert.ok(late, "끝 국면만 창 밖이면 곡선 유지");
  assert.ok(seg(late, 2).every(Number.isNaN));
  assert.ok(seg(late, 0).every(Number.isFinite) && seg(late, 1).every(Number.isFinite));
});

test("trialCurve: 타격은 앞발 고정 − 400 ms → 앞발 고정 → 임팩트 (202점)", () => {
  const d = DATA.swing;
  const cols = ["t_ms", "pelvis_angle_z"];
  const rows: number[][] = [];
  for (let t = -900; t <= 100; t++) rows.push([t, t]);
  const tr = makeTrial({ columns: cols, events_ms: { front_foot_plant: -150, contact: 0 } }, rows);
  const c = trialCurve(tr, "pelvis_angle_z", "swing", d)!;
  assert.equal(c.length, 202);
  assert.equal(c[0], -550);
  assert.equal(c[100], -150);
  assert.equal(c[101], -150);
  assert.equal(c[201], 0);
  const noFp = makeTrial({ columns: cols, events_ms: { contact: 0 } }, rows);
  assert.equal(trialCurve(noFp, "pelvis_angle_z", "swing", d), null);
});

test("curveIndexToMs ↔ curveMsToIndex 왕복", () => {
  const tr = linearTrial("R", PITCH_EV);
  assert.equal(curveIndexToMs(tr, 0, "pitch"), -700);
  assert.equal(curveIndexToMs(tr, 100, "pitch"), -160);
  assert.equal(curveIndexToMs(tr, 101, "pitch"), -160);
  assert.equal(curveIndexToMs(tr, 302, "pitch"), 0);
  assert.equal(curveIndexToMs(tr, 303, "pitch"), null);
  assert.equal(curveIndexToMs(tr, -1, "pitch"), null);
  for (let i = 0; i < 303; i++) {
    const ms = curveIndexToMs(tr, i, "pitch")!;
    const back = curveMsToIndex(tr, ms, "pitch")!;
    // 경계 점(다음 국면 0번)은 같은 시각의 앞 국면 100번으로 돌아옴
    assert.equal(back, i % 101 === 0 && i > 0 ? i - 1 : i, `idx ${i}`);
    assert.equal(curveIndexToMs(tr, back, "pitch"), ms);
  }
  assert.equal(curveMsToIndex(tr, -800, "pitch"), null);
  assert.equal(curveMsToIndex(tr, 1, "pitch"), null);
});

function loadSample(motion: "pitch" | "swing", id: string): Trial {
  const header = readJson(`public/samples/${motion}/${id}.json`) as TrialHeader;
  const buf = readFileSync(new URL(`public/samples/${motion}/${id}.bin`, root));
  const data = new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
  assert.equal(data.length, header.frames * header.columns.length);
  const index = new Map(header.columns.map((c, i) => [c, i]));
  return { header, data, motionType: motion, source: "sample", col: (n) => index.get(n) ?? -1 };
}

for (const [motion, id, len] of [["pitch", "pitch-1031_2", 303], ["swing", "swing-103_1", 202]] as const) {
  test(`샘플 ${id}: 모든 띠 채널 곡선 길이 ${len}, 띠 범위 안`, () => {
    const d = DATA[motion];
    const tr = loadSample(motion, id);
    let near = 0, total = 0;
    for (const ch of d.curves.channels) {
      const c = trialCurve(tr, ch.code, motion, d);
      assert.ok(c, `${ch.code} 곡선 없음`);
      assert.equal(c!.length, len);
      assert.ok(c!.every(Number.isFinite), `${ch.code} NaN`);
      // 부호 · 단위가 맞으면 대부분 점이 전체 띠 평균 ± 3 SD 안
      const zs: number[] = [];
      c!.forEach((v, i) => {
        const m = ch.all.mean[i], s = ch.all.sd[i];
        if (m !== null && s !== null && s > 0) zs.push(Math.abs(v - m) / s);
      });
      total++;
      if (quantile(zs, 0.5) < 3) near++;
      // 에너지 흐름은 kg 나눔이 빠지면 수십~백 배 벗어남
      if (/_seg_pwr$|_energy_/.test(ch.code)) assert.ok(quantile(zs, 0.5) < 5, `${ch.code} median |z| ${quantile(zs, 0.5)}`);
    }
    assert.ok(near / total >= 0.9, `띠 안 채널 ${near}/${total}`);
  });
}

// ---------- 타구 ----------

// P1(R-10): 엔진은 예측 발사각을 계산하지 않음(화면에 안 냄). 배트 속도 · 타구 속도 기울기 자료만 넘김
test("battedBall: 타구 기울기 자료만 넘기고 예측 발사각 칸 없음, 투구 자료는 null", () => {
  const d = DATA.swing;
  const r = battedBall(d)!;
  assert.equal(r.evSlope.slope, 1.12);
  assert.deepEqual(Object.keys(r), ["evSlope"]);
  assert.equal(battedBall(DATA.pitch), null);
});

// ---------- 에너지 ----------

test("energyPath: 투구 관절별 값 · 빠른 쪽 중앙값 · 백분위 · cue", () => {
  const d = DATA.pitch;
  const id = "pitch-1031_2";
  const e = energyPath(d, id)!;
  assert.equal(e.length, d.energy!.joints.length);
  const t = e.find((x) => x.code === "thorax_distal_transfer_fp_br")!;
  // 몸통 → 어깨 전달은 설명용(EXPLAIN_ONLY). 자료 · 엔진 모두 cue false
  assert.equal(t.cue, false);
  assert.equal(t.fastMedian, 4.297);
  assert.equal(t.value, d.trials[id].v.thorax_distal_transfer_fp_br);
  assert.equal(t.percentile, percentileFor(d, t.code, t.value, { excludeAthlete: d.trials[id].athlete }));
  assert.deepEqual(e.filter((x) => x.cue).map((x) => x.code), ["shoulder_generation_fp_br", "elbow_absorption_fp_br"]);
  assert.equal(energyPath(DATA.swing, Object.keys(DATA.swing.trials)[0]), null);
  assert.equal(energyPath(d, "no-such"), null);
});

test("에너지 cue: 자료 · energyPath의 cue:true 항목은 EXPLAIN_ONLY와 겹치지 않음", () => {
  const d = DATA.pitch;
  const dataCue = d.energy!.joints.filter((j) => j.cue).map((j) => j.code);
  assert.ok(dataCue.length > 0);
  for (const c of dataCue) assert.ok(!EXPLAIN_ONLY.includes(c), `자료 cue:true ${c}`);
  // 자료가 예전 형식(cue:true)이어도 엔진이 설명용을 cue false로 돌려줌
  const old = clone(d);
  old.energy!.joints.find((j) => j.code === "thorax_distal_transfer_fp_br")!.cue = true;
  for (const it of energyPath(old, "pitch-1031_2")!) if (it.cue) assert.ok(!EXPLAIN_ONLY.includes(it.code), `energyPath cue:true ${it.code}`);
});

// ---------- 비슷한 선수 ----------

test("peersFor: 최대 3명 · 자기 제외 · 차이 상위 3개", () => {
  for (const d of [DATA.pitch, DATA.swing]) {
    const passCodes = new Set(d.metrics.filter((m) => m.assoc?.pass).map((m) => m.code));
    for (const id of Object.keys(d.trials)) {
      const me = d.trials[id];
      const ps = peersFor(d, id);
      assert.ok(ps.length <= 3);
      for (const p of ps) {
        assert.notEqual(p.athlete, me.athlete);
        assert.ok(p.diffs.length <= 3);
        for (let i = 1; i < p.diffs.length; i++) assert.ok(Math.abs(p.diffs[i - 1].z) >= Math.abs(p.diffs[i].z));
        for (const x of p.diffs) {
          assert.ok(passCodes.has(x.code));
          assert.ok(Math.abs(x.diff - (d.trials[p.trial].v[x.code] - me.v[x.code])) < 1e-12);
          // 문장은 화면(단위 설정 따름)에서 만듦. 엔진 결과는 숫자 · 단위만
          assert.equal("text" in x, false, "diffs[].text");
          assert.ok(isNum(x.mine) && isNum(x.theirs) && isStr(x.unit));
        }
      }
    }
  }
  // 목록에 자기 선수가 끼어 있어도 빠짐
  const d = clone(DATA.pitch);
  const id = "pitch-1031_2";
  d.peers[id] = [{ trial: id, athlete: d.trials[id].athlete, outcome: 99, dist: 0 }, ...d.peers[id]];
  const ps = peersFor(d, id);
  assert.equal(ps.length, 3);
  assert.ok(ps.every((p) => p.athlete !== d.trials[id].athlete));
});

// F2: 차이 크기(z)의 SD도 그 선수 시행을 뺀 분포(REVIEW R-11)
test("F2 peersFor 변이: 본인 다른 시행 값을 극단값으로 바꿔도 z · 차이 순서 불변", () => {
  for (const [d, id] of [[DATA.pitch, "pitch-1031_2"], [DATA.swing, Object.keys(DATA.swing.trials)[0]]] as const) {
    const me = d.trials[id];
    const base = peersFor(d, id);
    assert.ok(base.length > 0, id);
    const m = clone(d);
    let touched = 0;
    for (const [tid, t] of Object.entries(m.trials)) {
      if (tid === id || t.athlete !== me.athlete) continue;
      for (const k of Object.keys(t.v)) t.v[k] = t.v[k] * 1000 + 1e6;
      touched++;
    }
    assert.ok(touched > 0, `${id}: 같은 선수 다른 시행 있음`);
    const after = peersFor(m, id);
    assert.deepEqual(
      after.map((p) => p.diffs.map((x) => [x.code, x.z])),
      base.map((p) => p.diffs.map((x) => [x.code, x.z])),
    );
  }
});

// F8: 비교는 기준이 같은 숫자끼리, 설명용 지표는 차이 상위에서 뺌, 엔진이 안 읽는 diffs는 자료에 없음
test("F8 peersFor: 결과는 선수 평균끼리(상대 평균 > 내 평균), 설명용 지표 제외", () => {
  for (const d of [DATA.pitch, DATA.swing]) {
    for (const id of Object.keys(d.trials)) {
      const me = d.trials[id];
      const mine = Object.values(d.trials).filter((t) => t.athlete === me.athlete);
      const avg = mine.reduce((a, t) => a + t.outcome, 0) / mine.length;
      for (const p of peersFor(d, id)) {
        assert.ok(Math.abs(p.mineOutcome - avg) < 1e-9, `${id} mineOutcome`);
        assert.ok(p.outcome > p.mineOutcome, `${id} → ${p.trial}: 상대 평균 ${p.outcome} ≤ 내 평균 ${p.mineOutcome}`);
        for (const x of p.diffs) assert.ok(!EXPLAIN_ONLY.includes(x.code), `${id} 설명용 ${x.code}`);
      }
    }
  }
});

test("F8 자료: peers[]에 엔진이 읽지 않는 diffs 칸 없음", () => {
  for (const d of [DATA.pitch, DATA.swing]) {
    for (const ps of Object.values(d.peers)) for (const p of ps) assert.equal("diffs" in p, false);
  }
});

// ---------- 영상 지표 ----------

const refRows = (readJson("public/data/chain-ref.json") as { pitch: RefRow[]; swing: RefRow[] });

function sessionMetrics(footMs: number | null, pelvis: number): SessionMetrics {
  return {
    order: ["pelvis", "torso", "arm", "hand"], inOrder: true,
    peaksMs: { pelvis: -60, torso: -40, arm: -20, hand: 0 },
    turnMs: { pelvis, torso: pelvis + 10 }, ambiguous: [],
    gapsMs: { torsoPelvis: 20, armTorso: 20, handArm: 20 },
    footMs, sepMaxDeg: 40, sepFootDeg: 30, kneeFootDeg: 150, kneeEventDeg: 160, cutoffHz: 12, manualEvents: false,
  };
}

test("videoCues: H 통과 지표만, chain-ref 분포 백분위", () => {
  const d = DATA.pitch;
  const cues = videoCues(sessionMetrics(-150, -100), "pitch", refRows.pitch, d);
  assert.deepEqual(cues.map((c) => c.code), ["foot_to_pelvis45_ms"]);
  const c = cues[0];
  assert.equal(c.value, 50);
  const xs = refRows.pitch
    .filter((r) => d.trials[r.id] && r.footMs !== null && r.pelvisTurn !== null)
    .map((r) => r.pelvisTurn! - r.footMs!);
  assert.ok(xs.length > 50);
  // dir −1: 짧을수록 빠른 쪽
  assert.equal(c.percentile, 100 - percentileOf(xs, 50));
  assert.ok(c.copy.trend.includes("짧은 경향"));
  for (const s of Object.values(c.copy)) assertNoBannedWords(s);
  // 착지 없음 → 값 없음
  assert.deepEqual(videoCues(sessionMetrics(null, -100), "pitch", refRows.pitch, d), []);
  assert.deepEqual(videoCues(sessionMetrics(-150, NaN), "pitch", refRows.pitch, d), []);
  // 타격은 통과 지표 없음
  assert.deepEqual(videoCues(sessionMetrics(-150, -100), "swing", refRows.swing, DATA.swing), []);
  // 미통과를 통과로 바꾸면 나옴 (필터가 pass로 갈리는지)
  const d2 = clone(d);
  for (const vm of d2.video.metrics) vm.assoc.pass = true;
  assert.equal(videoCues(sessionMetrics(-150, -100), "pitch", refRows.pitch, d2).length, 2);
});
