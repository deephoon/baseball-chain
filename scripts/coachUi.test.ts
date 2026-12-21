// components/coach/model.ts · copy.ts 시험(코칭 화면 순수 계산 · 문구). 실제 코칭 JSON과 샘플 시행 파일을 fs로 읽음
// 실행: pnpm test:web

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  assertNoBannedWords,
  cueMetrics,
  findBannedWords,
  sideOf,
  strengthWeakness,
  SW_CUT,
  SW_DEFINITION_MARK,
  energyPath,
  parseCoach,
  peersFor,
  percentileFor,
  rankCues,
  trialCurve,
  type CoachData,
  type CurveChannel,
} from "../lib/coach.ts";
import { quantile } from "../lib/chain.ts";
import type { Trial, TrialHeader } from "../lib/trial.ts";
import {
  bandPath,
  curveChoices,
  curveDomain,
  distStats,
  energyStages,
  eventMs,
  fmtValue,
  iccLevel,
  isExplainOnly,
  launchInputs,
  linePath,
  markLabels,
  niceTicks,
  PHASE_ORDER,
  pointLabel,
  rankText,
  referenceRows,
  repeatability,
  scorecard,
  swGroup,
  SW_GROUPS,
  topGenerator,
  cuePositions,
  viewFor,
  windowGap,
  zoneRows,
  channelEvidenceKey,
} from "../components/coach/model.ts";
import { COPY, COURSE, jointShort, SIDE, SW } from "../components/coach/copy.ts";

const root = new URL("../", import.meta.url);
const readJson = (p: string) => JSON.parse(readFileSync(new URL(p, root), "utf8"));
const DATA: Record<"pitch" | "swing", CoachData> = {
  pitch: parseCoach(readJson("public/data/coach/pitch.json")),
  swing: parseCoach(readJson("public/data/coach/swing.json")),
};

function loadSample(motion: "pitch" | "swing", id: string): Trial {
  const header = readJson(`public/samples/${motion}/${id}.json`) as TrialHeader;
  const buf = readFileSync(new URL(`public/samples/${motion}/${id}.bin`, root));
  const data = new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
  const index = new Map(header.columns.map((c, i) => [c, i]));
  return { header, data, motionType: motion, source: "sample", col: (n) => index.get(n) ?? -1 };
}
const SAMPLES = { pitch: loadSample("pitch", "pitch-1031_2"), swing: loadSample("swing", "swing-103_1") };

// ---------- 숫자 표시 ----------

test("fmtValue: 키 대비 비율 · 각도 1자리 · ms 정수 · 0/1, 나머지는 엔진 formatValue", () => {
  assert.equal(fmtValue(0.0431, "fraction"), "키의 4.3%");
  assert.equal(fmtValue(-0.118, "fraction"), "키의 -11.8%");
  assert.equal(fmtValue(5.8, "deg"), "5.8°");
  assert.equal(fmtValue(123.45, "deg"), "123.5°");
  assert.equal(fmtValue(84.3, "ms"), "84 ms");
  assert.equal(fmtValue(1, "0/1"), "예");
  assert.equal(fmtValue(0, "0/1"), "아니오");
  assert.equal(fmtValue(776, "deg/s"), "776°/s");
  assert.equal(fmtValue(4.297, "J/kg"), "4.30 J/kg");
});

test("rankText: 엔진 cueCopy.current의 순위 글자와 같음", () => {
  for (const d of [DATA.pitch, DATA.swing]) {
    let n = 0;
    for (const id of Object.keys(d.trials).slice(0, 80)) {
      for (const c of rankCues(d, id, { limit: 99 })) {
        assert.ok(c.copy.current.includes(`기준 ${rankText(c.percentile)}예요`), c.copy.current);
        n++;
      }
    }
    assert.ok(n > 20);
  }
  assert.equal(rankText(0.2), "하위 1%");
  assert.equal(rankText(49.4), "하위 49%");
  assert.equal(rankText(50), "상위 50%");
  assert.equal(rankText(99.9), "상위 1%");
});

// ---------- 분포 · 위치 ----------

test("distStats: 그 선수 시행을 뺀 분포(엔진 percentileFor와 같은 표본)", () => {
  const d = DATA.pitch;
  const id = "pitch-1031_2";
  const me = d.trials[id];
  const code = "max_torso_rotational_velo";
  const others = Object.values(d.trials).filter((t) => t.athlete !== me.athlete).map((t) => t.v[code]).filter(Number.isFinite);
  const st = distStats(d, code, me.athlete)!;
  assert.equal(st.n, others.length);
  assert.equal(st.med, quantile(others, 0.5));
  assert.ok(st.n < distStats(d, code, null)!.n);
  assert.equal(distStats(d, "no_such", null), null);
});

test("cuePositions: 통과 지표만, 빠른 쪽 방향 백분위 · strengthWeakness와 같은 백분위", () => {
  for (const d of [DATA.pitch, DATA.swing]) {
    const cueCodes = new Set(cueMetrics(d).map((m) => m.code));
    for (const id of Object.keys(d.trials).slice(0, 60)) {
      const t = d.trials[id];
      const ps = cuePositions(d, id);
      for (const p of ps) {
        assert.ok(cueCodes.has(p.code));
        const raw = percentileFor(d, p.code, t.v[p.code], { excludeAthlete: t.athlete })!;
        assert.equal(p.percentile, p.dir > 0 ? raw : 100 - raw);
      }
      // 강점 · 약점 판정과 같은 백분위(같은 지표 집합 · 같은 분포)
      const sw = new Map(strengthWeakness(d, id).items.map((i) => [i.code, i.percentile]));
      assert.deepEqual([...sw.keys()].sort(), ps.map((p) => p.code).sort());
      for (const p of ps) assert.equal(sw.get(p.code), p.percentile);
      // 점검 순위(중앙값 아래)와 강점은 겹치지 않음
      const low = new Set(rankCues(d, id, { limit: 99 }).map((c) => c.code));
      assert.ok(strengthWeakness(d, id).items.every((i) => i.side !== "strength" || !low.has(i.code)));
    }
  }
  assert.deepEqual(cuePositions(DATA.pitch, "no-such"), []);
});

// ---------- 장면 이동 ----------

test("eventMs · viewFor: 이벤트 시각, 없으면 null · 부위별 카메라", () => {
  const tr = SAMPLES.pitch;
  assert.equal(eventMs(tr, "foot_contact"), tr.header.events_ms.foot_contact);
  assert.equal(eventMs(tr, null), null);
  assert.equal(eventMs(tr, "contact"), null);
  assert.equal(viewFor({ code: "max_shoulder_external_rotation", part: "던지는 팔" }), "upper");
  assert.equal(viewFor({ code: "max_rotation_hip_shoulder_separation", part: "골반·몸통" }), "top");
  assert.equal(viewFor({ code: "stride_angle", part: "다리" }), "top");
  assert.equal(viewFor({ code: "torso_lateral_tilt_fp", part: "몸통" }), "front");
  assert.equal(viewFor({ code: "lead_grf_z_max", part: "앞다리" }), "side");
  // 모든 통과 지표 이벤트는 앱 이벤트 이름이거나 null
  const known = new Set(Object.keys(SAMPLES.pitch.header.events_ms).concat(Object.keys(SAMPLES.swing.header.events_ms)));
  for (const d of [DATA.pitch, DATA.swing]) for (const m of cueMetrics(d)) assert.ok(m.event === null || known.has(m.event), `${m.code} ${m.event}`);
});

// ---------- 전체 성적표 ----------

test("scorecard: 값 있는 지표 전부 한 번씩, 국면 순서, 국면 안 통과 먼저", () => {
  for (const [motion, d] of [["pitch", DATA.pitch], ["swing", DATA.swing]] as const) {
    // 자료의 모든 국면이 표시 순서 목록에 있음(새 국면이 생기면 이 시험이 알림)
    for (const m of d.metrics) assert.ok(PHASE_ORDER[motion].includes(m.phase), `${motion} 국면 ${m.phase}`);
    for (const id of Object.keys(d.trials).slice(0, 20)) {
      const t = d.trials[id];
      const groups = scorecard(d, id, motion);
      const codes = groups.flatMap((g) => g.rows.map((r) => r.m.code));
      const expected = d.metrics.filter((m) => Number.isFinite(t.v[m.code])).map((m) => m.code);
      assert.deepEqual([...codes].sort(), [...expected].sort());
      const order = groups.map((g) => PHASE_ORDER[motion].indexOf(g.phase));
      assert.deepEqual(order, [...order].sort((a, b) => a - b));
      for (const g of groups) {
        const firstFail = g.rows.findIndex((r) => !r.pass);
        if (firstFail >= 0) assert.ok(g.rows.slice(firstFail).every((r) => !r.pass));
        for (const r of g.rows) assert.equal(r.percentile, percentileFor(d, r.m.code, r.value, { excludeAthlete: t.athlete }));
      }
    }
  }
  assert.ok(isExplainOnly(DATA.pitch, "thorax_distal_transfer_fp_br"));
  assert.ok(isExplainOnly(DATA.pitch, "shoulder_transfer_fp_br"));
  assert.ok(!isExplainOnly(DATA.pitch, "shoulder_generation_fp_br"));
  assert.deepEqual(scorecard(DATA.pitch, "no-such", "pitch"), []);
});

// ---------- 에너지 경로 ----------

test("energyStages: 관절 20개 모두 마디에 들어가고, 마디 사이 전달은 정해진 관절", () => {
  const items = energyPath(DATA.pitch, "pitch-1031_2")!;
  const { stages, others } = energyStages(items);
  assert.deepEqual(others, []);
  assert.equal(stages.reduce((n, s) => n + s.items.length + s.out.length, 0), items.length);
  const out = Object.fromEntries(stages.map((s) => [s.key, s.out.map((o) => o.code).sort()]));
  assert.deepEqual(out, {
    leg: ["lead_hip_transfer_fp_br", "rear_hip_transfer_pkh_fp"],
    pelvis: ["pelvis_lumbar_transfer_fp_br"],
    torso: ["thorax_distal_transfer_fp_br"],
    shoulder: ["shoulder_transfer_fp_br"],
    elbow: ["elbow_transfer_fp_br"],
  });
  assert.equal(stages.find((s) => s.key === "leg")!.items.length, 10);
  // 모르는 관절은 others로
  assert.equal(energyStages([{ ...items[0], code: "mystery" }]).others.length, 1);
  const g = topGenerator(items)!;
  assert.equal(g.kind, "generation");
  assert.ok(items.every((i) => i.kind !== "generation" || i.value === null || i.value <= g.value!));
  assert.equal(topGenerator([]), null);
  assert.equal(jointShort("뒤 고관절 에너지 생성(다리 최고점→착지)"), "뒤 고관절");
  assert.equal(jointShort("몸통→던지는 어깨 에너지 전달"), "몸통→던지는 어깨");
});

// ---------- 발사각 ----------

// P1(R-10): 발사각 분해(절편 · 몫)와 예측 발사각을 화면에서 없앰. 입력값과 통과 모델의 어택 앵글 계수 부호(방향)만
test("launchInputs: 이 스윙 입력값 · 방향(통과 모델 어택 앵글 계수 부호)만, 모델 고르는 규칙은 HitTrax 인치 우선", () => {
  const d = DATA.swing;
  let n = 0;
  for (const t of Object.values(d.trials)) {
    const p = launchInputs(d.batted, t.v);
    if (!Number.isFinite(t.v.attack_angle_contact_x)) {
      assert.equal(p, null);
      continue;
    }
    n++;
    assert.equal(p!.attack, t.v.attack_angle_contact_x);
    // 시행 v에는 poi_z_in이 없어 모션캡처 깊이(키 대비 비율) 모델
    if (Number.isFinite(t.v.contact_depth)) {
      assert.deepEqual(p!.depth, { x: t.v.contact_depth, unit: "fraction" });
      assert.equal(p!.dir, Math.sign(d.batted!.la_model_mocap!.coef.attack_angle));
    }
    // 계수 · 절편 · 예측값 칸 없음. Q5: 방향을 말하지 않는 사유(reason) · 카드 표본(sample, 모델 n · n_athletes)만 더함
    assert.deepEqual(Object.keys(p!).sort(), ["attack", "depth", "dir", "reason", "sample"]);
  }
  assert.ok(n > 500);
  const h = launchInputs(d.batted, { attack_angle_contact_x: 10, poi_z_in: 5, contact_depth: 0.1 })!;
  const la = d.batted!.la_model;
  assert.deepEqual(h, { attack: 10, depth: { x: 5, unit: "in" }, dir: 1, reason: null, sample: { n: la.n, n_athletes: la.n_athletes } });
  // Q5: 통과 모델은 있는데 이 스윙에 접촉 깊이가 없으면 사유 = 입력 없음(모델 미통과 아님)
  assert.deepEqual(launchInputs(d.batted, { attack_angle_contact_x: 10 }), { attack: 10, depth: null, dir: 0, reason: "input", sample: { n: la.n, n_athletes: la.n_athletes } });
  assert.equal(launchInputs(d.batted, { poi_z_in: 5 }), null);
  assert.equal(launchInputs(undefined, { attack_angle_contact_x: 10, poi_z_in: 5 }), null);
  const off = structuredClone(d);
  off.batted!.la_model.pass = false;
  off.batted!.la_model_mocap!.pass = false;
  assert.equal(launchInputs(off.batted, { attack_angle_contact_x: 10, poi_z_in: 5, contact_depth: 0.1 })!.dir, 0);
  const neg = structuredClone(d);
  neg.batted!.la_model_mocap!.coef.attack_angle = -0.5;
  assert.equal(launchInputs(neg.batted, { attack_angle_contact_x: 10, contact_depth: 0.1 })!.dir, -1);
});

// Q5: 사유를 둘로(모델 미통과 / 이 스윙 입력 없음), 방향 · 깊이 · 표본은 같은 모델에서
test("Q5 launchInputs: 방향 · 접촉 깊이 · 표본은 고른 모델 하나에서, 사유는 모델 미통과(model)와 입력 없음(input)으로 나눔", () => {
  const base = DATA.swing;
  const v = { attack_angle_contact_x: 10, poi_z_in: 5, contact_depth: 0.1 };
  // la_model 실패 · la_model_mocap 통과: 방향은 mocap, 깊이도 mocap 입력(contact_depth, 키 대비 비율). poi_z_in(인치)을 쓰지 않음
  const mo = structuredClone(base);
  mo.batted!.la_model.pass = false;
  mo.batted!.la_model.coef.attack_angle = -1;
  mo.batted!.la_model.n = 111;
  mo.batted!.la_model_mocap!.n = 222;
  mo.batted!.la_model_mocap!.n_athletes = 33;
  const a = launchInputs(mo.batted, v)!;
  assert.deepEqual(a.depth, { x: 0.1, unit: "fraction" });
  assert.equal(a.dir, 1);
  assert.equal(a.reason, null);
  assert.deepEqual(a.sample, { n: 222, n_athletes: 33 });
  // 같은 경우 contact_depth가 없으면: 통과 모델(mocap)은 있지만 입력 없음. 실패 모델 깊이(인치)도 안 보임
  const b = launchInputs(mo.batted, { attack_angle_contact_x: 10, poi_z_in: 5 })!;
  assert.deepEqual([b.depth, b.dir, b.reason], [null, 0, "input"]);
  assert.deepEqual(b.sample, { n: 222, n_athletes: 33 });
  // 두 모델 모두 실패: 사유 = 모델 미통과, 깊이 없음
  const off = structuredClone(mo);
  off.batted!.la_model_mocap!.pass = false;
  const c = launchInputs(off.batted, v)!;
  assert.deepEqual([c.depth, c.dir, c.reason], [null, 0, "model"]);
  // HitTrax 모델 통과 · 인치 입력: 방향 · 깊이 · 표본 모두 la_model
  const hit = structuredClone(base);
  hit.batted!.la_model.n = 444;
  hit.batted!.la_model.n_athletes = 55;
  const h = launchInputs(hit.batted, v)!;
  assert.deepEqual([h.depth, h.reason, h.sample], [{ x: 5, unit: "in" }, null, { n: 444, n_athletes: 55 }]);
  // 자료 표본: D_batted_ball.json la_model · la_model_mocap_depth의 n · n_athletes와 같음
  const D = readJson("pipeline/coach/results/D_batted_ball.json");
  assert.deepEqual([base.batted!.la_model.n, base.batted!.la_model.n_athletes], [D.la_model.n, D.la_model.n_athletes]);
  assert.deepEqual([base.batted!.la_model_mocap!.n, base.batted!.la_model_mocap!.n_athletes], [D.la_model_mocap_depth.n, D.la_model_mocap_depth.n_athletes]);
  assert.deepEqual([D.la_model.n, D.la_model.n_athletes], [490, 85]);
});

test("zoneRows · parseFastRule", () => {
  const z = zoneRows(DATA.swing.batted);
  assert.equal(z.length, 13);
  for (const r of z) {
    assert.equal(r.low, r.n < 5);
    assert.equal(r.few, r.n < 20);
  }
  assert.ok(z.some((r) => r.low) && z.some((r) => r.few && !r.low));
  assert.deepEqual(zoneRows(undefined), []);
});

test("빠른 집단 기준 · 머신 공: 화면은 자료 구조 필드를 씀(문자열 정규식 · 상수 없음)", async () => {
  const model = await import("../components/coach/model.ts");
  assert.equal("parseFastRule" in model, false, "parseFastRule 정규식");
  assert.equal("MACHINE_BALL_MPH" in model, false, "머신 공 상수");
  for (const f of ["components/coach/CurveChart.tsx", "components/coach/EnergyFlow.tsx", "components/coach/Limits.tsx", "components/coach/BattedBall.tsx"]) {
    const src = readFileSync(new URL(f, root), "utf8");
    assert.ok(!/parseFastRule|MACHINE_BALL_MPH|fast_rule/.test(src), f);
  }
});

// ---------- 곡선 ----------

test("curveChoices: 샘플은 모든 채널, 통과 구간 있는 채널 먼저", () => {
  for (const motion of ["pitch", "swing"] as const) {
    const d = DATA[motion];
    const cs = curveChoices(d, SAMPLES[motion], motion);
    assert.equal(cs.length, d.curves.channels.length);
    const k = cs.findIndex((c) => !c.ch.windows.length);
    assert.ok(k > 0);
    assert.ok(cs.slice(0, k).every((c) => c.ch.windows.length) && cs.slice(k).every((c) => !c.ch.windows.length));
    for (const c of cs) assert.deepEqual(c.curve, trialCurve(SAMPLES[motion], c.ch.code, motion, d));
  }
  // 열이 없으면 빠짐
  const tr = SAMPLES.swing;
  const noCol: Trial = { ...tr, col: (n) => (n === "lead_knee_angular_velocity_x" ? -1 : tr.col(n)) };
  assert.ok(!curveChoices(DATA.swing, noCol, "swing").some((c) => c.ch.code === "lead_knee_angular_velocity_x"));
});

test("markLabels · pointLabel: 국면 경계 이름과 국면 안 %", () => {
  assert.deepEqual(markLabels("pitch"), ["레그킥", "앞발 착지", "레이백", "릴리스"]);
  assert.equal(markLabels("swing")[0], "앞발 고정 400 ms 전");
  assert.equal(markLabels("swing", true)[0], "−400 ms");
  assert.equal(pointLabel(0, "pitch"), "레그킥 → 앞발 착지 0%");
  assert.equal(pointLabel(101 + 40, "pitch"), "앞발 착지 → 레이백 40%");
  assert.equal(pointLabel(302, "pitch"), "레이백 → 릴리스 100%");
  assert.equal(pointLabel(201, "swing"), "앞발 고정 → 임팩트 100%");
});

const ch = (windows: [number, number][], fast: (number | null)[]): CurveChannel => ({
  code: "x",
  name: "x",
  unit: "deg",
  windows,
  fast: { mean: fast, sd: fast.map(() => 1) },
  all: { mean: fast, sd: fast.map(() => 2) },
});

test("windowGap: 통과 구간 안 (시행 − 빠른 평균) 평균, 결측 점 제외", () => {
  const curve = Float64Array.from([1, 2, 3, NaN, 5]);
  const c = ch([[1, 4]], [0, 0, 1, 0, null]);
  // 점 1: 2 − 0, 점 2: 3 − 1, 점 3: NaN 제외, 점 4: 빠른 평균 null 제외
  assert.deepEqual(windowGap(curve, c), { diff: 2, n: 2 });
  assert.equal(windowGap(curve, ch([], [0, 0, 0, 0, 0])), null);
  // 실제 자료: 통과 구간 있는 샘플 채널은 값이 나옴
  const s = curveChoices(DATA.swing, SAMPLES.swing, "swing")[0];
  const g = windowGap(s.curve, s.ch)!;
  assert.ok(Number.isFinite(g.diff) && g.n > 0);
});

test("linePath · bandPath: 결측에서 끊김", () => {
  const id = (v: number) => v;
  assert.equal(linePath([1, 2, NaN, 4, 5], id, id), "M0.0 1.0L1.0 2.0M3.0 4.0L4.0 5.0");
  assert.equal(linePath([null, 1], id, id), "M1.0 1.0");
  const b = bandPath([1, 1, null, 2, 2, 2], [1, 1, 1, 1, 1, 1], id, id);
  assert.equal((b.match(/M/g) ?? []).length, 2);
  assert.equal((b.match(/Z/g) ?? []).length, 2);
  // 점 하나짜리 구간은 그리지 않음
  assert.equal(bandPath([1, null, 2], [1, 1, 1], id, id), "");
});

test("curveDomain · niceTicks", () => {
  const c = ch([], [0, 10]);
  const [lo, hi] = curveDomain(Float64Array.from([-5, 3]), c);
  // 띠: 평균 ± 2(전체 SD) → −2 ~ 12, 시행 −5 ~ 3 → −5 ~ 12에 6% 여유
  assert.ok(Math.abs(lo - (-5 - 17 * 0.06)) < 1e-9 && Math.abs(hi - (12 + 17 * 0.06)) < 1e-9);
  assert.deepEqual(niceTicks(0, 10, 4), [0, 2, 4, 6, 8, 10]);
  assert.deepEqual(niceTicks(-0.37, 0.81, 4), [-0.2, 0, 0.2, 0.4, 0.6, 0.8]);
  assert.deepEqual(niceTicks(-1.2, 3.7, 4), [-1, 0, 1, 2, 3]);
  assert.deepEqual(niceTicks(5, 5), [5]);
  for (const t of niceTicks(-0.37, 0.81)) assert.ok(t >= -0.37 && t <= 0.81);
});

test("channelEvidenceKey: 기록 파일 근거 키", () => {
  assert.equal(channelEvidenceKey("lead_force_z_bw"), "force");
  assert.equal(channelEvidenceKey("thorax_dist_seg_pwr"), "energy_flow");
  assert.equal(channelEvidenceKey("elbow_energy_generated"), "energy_flow");
  assert.equal(channelEvidenceKey("shoulder_velo_z"), "joint_velo");
  assert.equal(channelEvidenceKey("lead_knee_angular_velocity_x"), "joint_velo");
  assert.equal(channelEvidenceKey("pelvis_angle_z"), "joint_angle");
  // 모든 채널 키가 샘플 헤더 근거에 있음
  for (const motion of ["pitch", "swing"] as const) {
    for (const c of DATA[motion].curves.channels) assert.ok(channelEvidenceKey(c.code) in SAMPLES[motion].header.evidence, c.code);
  }
});

test("비슷한 선수 문장: 화면이 숫자로 만들고 mph 없음, fraction은 키의 N.N%", () => {
  let nFrac = 0;
  for (const d of [DATA.pitch, DATA.swing]) {
    for (const id of Object.keys(d.trials)) {
      for (const p of peersFor(d, id)) {
        for (const x of p.diffs) {
          const s = COPY.peerDiff(x.name, fmtValue(Math.abs(x.diff), x.unit), x.diff > 0);
          assert.match(s, /(컸어요|작았어요)$/);
          assert.ok(!s.includes("mph"), s);
          if (x.unit === "fraction") {
            nFrac++;
            assert.match(s, /이 기록보다 키의 \d+\.\d% /, s);
          }
        }
      }
    }
  }
  assert.ok(nFrac > 0);
  assert.equal(fmtValue(0.0097, "fraction"), "키의 1.0%");
});

// ---------- 재현성 · 기준값 ----------

test("repeatability: ICC 단계 · 같은 날 차이(REPORT F SEM · MDC95) · 빠른−느린 뚜렷함", () => {
  assert.deepEqual([0.95, 0.9, 0.8, 0.6, 0.43, null].map(iccLevel), [3, 3, 2, 1, 0, null]);
  const d = DATA.swing;
  // REPORT F 표: 골반 회전 속도 SEM 30 · MDC95 83.1, 몸통 회전 속도(투구) SEM 21.5 · MDC95 59.7
  const r = repeatability(d, "pelvis_angular_velocity_swing_max_x");
  assert.equal(r.sameDay, 30);
  assert.equal(r.mdc95, 83.1);
  const p = repeatability(DATA.pitch, "max_torso_rotational_velo");
  assert.deepEqual([p.sameDay, p.mdc95], [21.5, 59.7]);
  assert.equal(r.fvs!.clear, true);
  const t = repeatability(d, "torso_angular_velocity_swing_max_x");
  assert.equal(t.fvs!.clear, false);
  // 선수 안 CV가 없는 각도 지표도 SEM은 있음
  assert.deepEqual([repeatability(d, "contact_depth").sameDay, repeatability(d, "contact_depth").mdc95], [0.0587, 0.163]);
  assert.equal(repeatability(d, "contact_depth").level, 0);
  assert.deepEqual(repeatability(d, "no_such"), { icc: null, level: null, sameDay: null, mdc95: null, fvs: null });
});

test("referenceRows: 통과 지표마다 중앙값 · 빠른 쪽 상위 25% 선(방향 반영)", () => {
  const rows = referenceRows(DATA.pitch);
  assert.equal(rows.length, cueMetrics(DATA.pitch).length);
  const arm = rows.find((r) => r.m.code === "arm_slot")!;
  assert.equal(arm.dir, -1);
  const xs = Object.values(DATA.pitch.trials).map((t) => t.v.arm_slot).filter(Number.isFinite);
  assert.equal(arm.top, quantile(xs, 0.25));
  assert.ok(arm.top < arm.med);
});

// ---------- 문구 ----------

// COPY의 모든 함수 문구를 실제 자료로 만들어 봄. 새 함수가 생기면 여기 없다는 이유로 실패
function copyTexts(): string[] {
  const out: string[] = [];
  const P = DATA.pitch, S = DATA.swing;
  const calls: Record<string, () => unknown> = {
    panelHint: () => [COPY.panelHint(P.n_athletes)],
    errorDetail: () => [COPY.errorDetail("코칭 자료를 불러오지 못했어요.")],
    missingDetail: () => [COPY.missingDetail("pitch"), COPY.missingDetail("swing")],
    dirWord: () => [COPY.dirWord(1), COPY.dirWord(-1)],
    rankLine: () => [0, 12, 50, 88, 100].map(COPY.rankLine),
    tier: () => ["약", "중", "강"].map(COPY.tier),
    seeScene: () => Object.keys(SAMPLES.pitch.header.events_ms).map(COPY.seeScene),
    slopeText: () => {
      const e = S.batted!.ev_slope;
      const flip = (c: [number, number]): [number, number] => [-c[1], -c[0]];
      const zero: [number, number] = [-0.1, 0.1];
      return [e.ci, flip(e.ci), zero].flatMap((ci) => [e.within_ci, flip(e.within_ci), zero].map((within_ci) => COPY.slopeText({ ...e, ci, within_ci })));
    },
    slopeSample: () => [COPY.slopeSample(S.batted!.ev_slope.n_athletes, S.batted!.ev_slope.n)],
    slopeNote: () => [COPY.slopeNote("95.0 km/h")],
    // P1: 발사각 분해 · 예측 문구(laText · laAttack(값) · laDepth(값) · laModelNote · laFigure)는 없앰. 방향 문장만
    laDir: () => ([-1, 0, 1] as const).map(COPY.laDir),
    limitsSlope: () => [COPY.limitsSlope({ slope: 1, within: 0.4 }), COPY.limitsSlope({ slope: 1, within: 1.2 })],
    energyHeadline: () => [
      ...P.energy!.joints.map((j) => COPY.energyHeadline({ name: j.name, value: 1.2 }, 4.3)),
      COPY.energyHeadline(null, 4.3),
      COPY.energyHeadline(null, null),
    ],
    fastRulePitch: () => [COPY.fastRulePitch(34, "140.4 km/h")],
    energySample: () => [COPY.energySample(P.n_athletes, P.n_trials)],
    rowSample: () => [COPY.rowSample("pitch", P.n_athletes, P.n_trials), COPY.rowSample("swing", S.n_athletes, S.n_trials)],
    percentile: () => [COPY.percentile(62.4)],
    jointTable: () => [COPY.jointTable(20)],
    fastRule: () => [COPY.fastRule(S.outcome.name, 33, "109.4 km/h")],
    gap: () => [COPY.gap("12.0°/s", true), COPY.gap("0.05 BW", false)],
    chartAria: () => [...P.curves.channels, ...S.curves.channels].map((c) => COPY.chartAria(c.name)),
    peersTitle: () => [COPY.peersTitle(P.outcome.name), COPY.peersTitle(S.outcome.name)],
    peerHead: () => [COPY.peerHead(P.outcome.name)],
    peerDist: () => [COPY.peerDist(1.33)],
    peerOutcome: () => [COPY.peerOutcome("82.4 mph", "85.1 mph")],
    peerPair: () => [COPY.peerPair("12.0°", "15.5°")],
    peerDiff: () =>
      Object.keys(P.trials)
        .slice(0, 100)
        .flatMap((id) => peersFor(P, id).flatMap((p) => p.diffs.map((x) => COPY.peerDiff(x.name, fmtValue(Math.abs(x.diff), x.unit), x.diff > 0)))),
    lowHint: () => [COPY.lowHint(3, 14)],
    sameDay: () => [COPY.sameDay("±27°/s")],
    mdc95: () => [COPY.mdc95("59.7°/s"), COPY.mdc95("키의 16.3%")],
    fvsClear: () => [COPY.fvsClear("5.2°/s", true), COPY.fvsClear("0.5°", false)],
    scoreHint: () => [COPY.scoreHint(78)],
    scorePass: () => ["약", "중", "강"].map(COPY.scorePass),
    limits: () => [
      ...COPY.limits({ motion: "pitch", outcome: P.outcome.name, nAthletes: P.n_athletes, nTrials: P.n_trials, college: 75, license: P.license, ball: null }),
      ...COPY.limits({ motion: "swing", outcome: S.outcome.name, nAthletes: S.n_athletes, nTrials: S.n_trials, college: null, license: S.license, ball: "95.0 km/h" }),
    ],
  };
  const fnKeys = Object.entries(COPY)
    .filter(([, v]) => typeof v === "function")
    .map(([k]) => k)
    .sort();
  assert.deepEqual(Object.keys(calls).sort(), fnKeys, "COPY 함수 문구 시험 목록");
  const walk = (v: unknown) => {
    if (typeof v === "string") out.push(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  for (const [k, v] of Object.entries(COPY)) walk(typeof v === "function" ? calls[k]() : v);
  return out;
}

test("문구: COPY 전부 금지어 없음(약점 포함), COURSE는 약점만 허용", () => {
  const texts = copyTexts();
  assert.ok(texts.length > 300);
  for (const s of texts) assertNoBannedWords(s);
  const course: string[] = [];
  const walk = (v: unknown) => {
    if (typeof v === "string") course.push(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
    else if (typeof v === "function") walk([v("pitch"), v("swing")]);
  };
  walk(COURSE);
  assert.ok(course.some((s) => s.includes("약점")));
  for (const s of course) assertNoBannedWords(s, { metric: false });
});

// R-10: 코칭 문구는 증가량 숫자("+1.12", "+3.9°")를 쓰지 않음. 통계 값은 근거와 한계에만(해석 주의와 함께)
test("H1 문구: COPY 함수 결과 전부 증가량 숫자('+숫자') 없음", () => {
  const hits = copyTexts().filter((s) => /[+＋]\s*\d/.test(s));
  assert.deepEqual(hits, []);
});

test("H1 자료: batted.ev_slope에 같은 선수 안 기울기 · 95% 범위 · 측정 스윙 수 · 측정 선수 수(REPORT D, D_batted_ball.json과 같음)", () => {
  const D = readJson("pipeline/coach/results/D_batted_ball.json").ev_slope;
  const ev = DATA.swing.batted!.ev_slope;
  const near = (a: number, b: number) => Math.abs(a - b) <= Math.abs(b) * 1e-3;
  assert.ok(near(ev.slope, D.slope) && near(ev.ci[0], D.ci[0]) && near(ev.ci[1], D.ci[1]));
  assert.ok(near(ev.within_slope, D.within_slope), `${ev.within_slope}`);
  assert.ok(near(ev.within_ci[0], D.within_ci[0]) && near(ev.within_ci[1], D.within_ci[1]));
  // REPORT D: 같은 선수 안 0.49 [0.32, 0.69]
  assert.deepEqual([ev.within_slope, ...ev.within_ci].map((x) => x.toFixed(2)), ["0.49", "0.32", "0.69"]);
  assert.equal(ev.n, D.n);
  assert.equal(ev.n, 570);
  assert.equal(ev.n_athletes, D.n_athletes);
});

// N1: PREREG D는 "기술만". 사전 등록에 없는 연관 등급(tier)과 등급용 r을 분석 · 앱 자료 어디에도 두지 않음
test("N1 자료: D_batted_ball.json · swing.json batted.ev_slope에 tier · r 없음", () => {
  const D = readJson("pipeline/coach/results/D_batted_ball.json").ev_slope;
  const raw = readJson("public/data/coach/swing.json").batted.ev_slope;
  for (const o of [D, raw]) {
    assert.ok(!("tier" in o), JSON.stringify(o));
    assert.ok(!("r" in o), JSON.stringify(o));
  }
});

test("문구: 조사 · 수량 단위", () => {
  const [, sample] = COPY.limits({ motion: "pitch", outcome: "구속", nAthletes: 100, nTrials: 402, college: 75, license: "", ball: null });
  assert.ok(sample.startsWith("표본은 측정 선수 100명 · 402구예요. 대학 선수가 75%예요."), sample);
  const [, s2] = COPY.limits({ motion: "swing", outcome: "배트 속도", nAthletes: 97, nTrials: 643, college: null, license: "", ball: "95.0 km/h" });
  assert.ok(s2.startsWith("표본은 측정 선수 97명 · 643스윙이에요. 머신 공(약 95.0 km/h)"), s2);
  // assocNote(한 줄 요약 전용)는 요약 카드와 함께 없앰. 같은 조사 규칙을 SW.dirLine으로 확인
  assert.ok(SW.dirLine("구속", 1).startsWith("구속이 빠른 선수일수록"));
  assert.ok(SW.dirLine("배트 속도", 1).startsWith("배트 속도가 빠른 선수일수록"));
  assert.equal(COPY.energyHeadline({ name: "뒤 고관절 에너지 생성(다리 최고점→착지)", value: 1.786 }, null), "에너지를 가장 많이 만든 관절은 뒤 고관절이에요(1.79 J/kg).");
  assert.equal(COPY.energyHeadline({ name: "던지는 어깨 에너지 생성(착지→릴리스)", value: 0.41 }, null), "에너지를 가장 많이 만든 관절은 던지는 어깨예요(0.41 J/kg).");
  // 끝 괄호 묶음은 건너뛰고 그 앞 낱말로 조사(엔진 subjectParticle 규칙)
  // 비교 기준을 "이 기록"으로 밝힘(F8: 지표 차이는 이 기록 · 상대 기록 시행 값끼리)
  assert.equal(COPY.peerDiff("손 경로 길이(배트 가속→임팩트)", "키의 2.1%", true), "손 경로 길이(배트 가속→임팩트)가 이 기록보다 키의 2.1% 컸어요");
  assert.equal(COPY.peerDiff("팔 각도(암 슬롯)", "2.0°", true), "팔 각도(암 슬롯)가 이 기록보다 2.0° 컸어요");
  assert.equal(COPY.peerDiff("몸통 최고 회전 속도", "12°/s", false), "몸통 최고 회전 속도가 이 기록보다 12°/s 작았어요");
});

// ---------- F6 · F8: 근거 라벨 · 비슷한 선수 비교 기준 ----------

const src = (p: string) => readFileSync(new URL(p, root), "utf8");
// 함수 본문 잘라 보기: "function NAME(" 부터 다음 "\n// ----------" 또는 파일 끝까지
const fnBody = (file: string, name: string) => {
  const s = src(file);
  const i = s.indexOf(`function ${name}(`);
  assert.ok(i >= 0, `${file} ${name}`);
  const j = s.indexOf("\n// ----------", i);
  return s.slice(i, j < 0 ? undefined : j);
};

test("F6 근거 대조: 자료 · lib/compare METRICS · 화면 고정 라벨이 같은 규칙(마커 기반 = 계산)", async () => {
  const { METRICS } = await import("../lib/compare.ts");
  // 자료: 각도 · 각속도(마커 좌표 유래)는 모두 계산, 결과 변수 근거도 자료에 실림
  for (const d of [DATA.pitch, DATA.swing]) {
    for (const m of d.metrics) if (["deg", "deg/s"].includes(m.unit)) assert.equal(m.evidence, "계산", m.code);
  }
  assert.equal(DATA.pitch.outcome.evidence, "실측");
  assert.equal(DATA.swing.outcome.evidence, "계산");
  const aa = DATA.swing.metrics.find((m) => m.code === "attack_angle_contact_x")!;
  assert.equal(aa.evidence, "계산");
  // lib/compare METRICS: 어택 앵글은 자료와 같이 계산, Blast 센서 배트 속도만 실측
  assert.equal(METRICS.swing.find((m) => m.key === "attackDeg")!.evidence, aa.evidence);
  assert.equal(METRICS.swing.find((m) => m.key === "batSpeedKmh")!.evidence, "실측");
  // BatPanel: 마커 배트 속도(코칭 결과 변수와 같은 값)는 자료의 결과 근거와 같음
  const bat = src("components/BatPanel.tsx");
  assert.match(bat, new RegExp(`key: "batContactKmh"[^}]*kind: "${DATA.swing.outcome.evidence}"`));
  assert.match(bat, new RegExp(`key: "attackDeg"[^}]*kind: "${aa.evidence}"`));
  // 코칭 화면은 결과 · 지표 근거를 자료에서 읽음(고정 "실측" 없음)
  for (const f of ["components/coach/PeerList.tsx", "components/coach/BattedBall.tsx"]) assert.ok(!src(f).includes('kind="실측"'), f);
});

test("F6 근거 누락: 비슷한 선수 차이 수치 · 패턴 열지도 · 비교 띠 · 통과율에 근거 라벨", () => {
  const peer = src("components/coach/PeerList.tsx");
  assert.match(peer, /<EvidenceBadge kind=\{d\.evidence\}/);
  assert.match(peer, /<EvidenceBadge kind=\{data\.outcome\.evidence\}/);
  for (const name of ["HeatmapCard", "CompareStrip", "InsightCard"]) assert.match(fnBody("components/Patterns.tsx", name), /<EvidenceBadge kind="계산"/, name);
  // 통과율 목록 머리에도 라벨(타격 카드 머리는 "해석은 추정" 배지라 따로 필요)
  assert.match(fnBody("components/Patterns.tsx", "InsightCard"), /리그별 3단계[\s\S]{0,400}<EvidenceBadge kind="계산"/);
  for (const d of [DATA.pitch, DATA.swing]) {
    for (const id of Object.keys(d.trials).slice(0, 50)) {
      for (const p of peersFor(d, id)) for (const x of p.diffs) assert.ok(["실측", "계산", "추정"].includes(x.evidence), x.code);
    }
  }
});

test("F8 비슷한 선수 문구: 결과는 선수 평균끼리, 지표는 기록끼리 나란히", () => {
  assert.equal(COPY.peersTitle("구속"), "비슷한 체격 · 동작에서 선수 평균 구속이 더 빠른 선수");
  assert.equal(COPY.peerOutcome("82.4 mph", "85.1 mph"), "내 평균 82.4 mph → 상대 평균 85.1 mph");
  assert.equal(COPY.peerPair("12.0°", "15.5°"), "이 기록 12.0° → 상대 기록 15.5°");
  const peer = src("components/coach/PeerList.tsx");
  assert.match(peer, /COPY\.peerOutcome\(/);
  assert.match(peer, /p\.mineOutcome/);
});

// ---------- G1(Q4 교체): 에너지 흐름도 라벨은 점검 순위(rankCues) 하나를 기준으로, 성적표 미통과 문구 ----------

test("G1 energyTag: 흐름도 '보완해 볼 부분'은 이 기록 약점 지표(strengthWeakness)에만, 강점과 겹치지 않음(투구 전 시행)", async () => {
  const model = (await import("../components/coach/model.ts")) as unknown as {
    energyTag: (it: { code: string; cue: boolean }, focus: ReadonlySet<string>) => "focus" | "assoc" | "explain";
  };
  const tag = model.energyTag;
  // 단위: focus 집합에 든 cue 지표만 focus, 그 밖의 cue 지표는 연관 지표, 설명용은 그대로
  assert.equal(tag({ code: "a", cue: true }, new Set(["a"])), "focus");
  assert.equal(tag({ code: "a", cue: true }, new Set(["b"])), "assoc");
  assert.equal(tag({ code: "a", cue: false }, new Set(["a"])), "explain");
  // 실데이터 전수: focus = 약점 ⊆ rankCues(중앙값 아래), 강점 ∩ focus = ∅
  const conflicts: string[] = [];
  let nFocus = 0;
  const ids = Object.keys(DATA.pitch.trials);
  assert.equal(ids.length, 402);
  for (const id of ids) {
    const sw = strengthWeakness(DATA.pitch, id).items;
    const focus = new Set(sw.filter((i) => i.side === "weakness").map((i) => i.code));
    const strong = new Set(sw.filter((i) => i.side === "strength").map((i) => i.code));
    const low = new Set(rankCues(DATA.pitch, id, { limit: 99 }).map((c) => c.code));
    for (const c of focus) if (!low.has(c)) conflicts.push(`${id} ${c} 약점인데 중앙값 아래 아님`);
    for (const it of energyPath(DATA.pitch, id) ?? []) {
      if (tag(it, focus) !== "focus") continue;
      nFocus++;
      if (strong.has(it.code)) conflicts.push(`${id} ${it.code} 강점인데 focus`);
    }
  }
  assert.deepEqual(conflicts.slice(0, 5), [], `충돌 ${conflicts.length}건`);
  assert.ok(nFocus > 0, "focus 라벨이 붙는 시행이 있어야 함");
  // 리뷰어 예시: 강점 1순위 elbow_absorption_fp_br에 보완 라벨 없음
  const id = "pitch-1623_1";
  const sw = strengthWeakness(DATA.pitch, id).items;
  const focus = new Set(sw.filter((i) => i.side === "weakness").map((i) => i.code));
  const it = energyPath(DATA.pitch, id)!.find((x) => x.code === "elbow_absorption_fp_br")!;
  assert.equal(sw[0]?.code, "elbow_absorption_fp_br");
  assert.notEqual(tag(it, focus), "focus");
  // 화면 연결: 흐름도는 약점 집합으로 라벨(옆 데이터 패널). 중앙값 눈금 툴팁에 본인 포함 명시
  // 이전 단언(CoachPanel의 <EnergyFlow focus={m.focus}> · CueList top3)은 흐름도가 옆 패널로 옮겨 가고 점검 Top 3가 약점 목록으로 바뀌어 교체
  const flow = src("components/coach/EnergyFlow.tsx");
  assert.ok(!/it\.cue \?/.test(flow) && !/it\.cue &&/.test(flow), "흐름도는 cue 여부로 라벨을 정하지 않음");
  assert.match(flow, /energyTag\(it, focus\)/);
  const side = src("components/coach/SidePanel.tsx");
  assert.match(side, /<EnergyFlow[^>]*focus=\{d\.weak\}/);
  assert.match(side, /strengthWeakness\(data, id\)\.items\.filter\(\(i\) => i\.side === "weakness"\)/);
  assert.match(COPY.fastMedianNote, /본인 포함 집단 값/);
  assert.match(flow, /COPY\.fastMedianNote/);
  assert.equal(COPY.cueBadge, "보완해 볼 부분");
  assert.equal(COPY.energyAssoc, "연관 지표");
  assert.equal(COPY.scoreFail, "연관 선별 미통과");
});

// ---------- Q5: 정의가 다른 두 분리각 이름 구분 ----------

test("Q5 분리각 이름: 핵심 지표 표(체인 계산)와 코칭(POI)이 다른 정의임을 이름 · 근거 · 툴팁으로 구분", async () => {
  const { METRICS } = await import("../lib/compare.ts");
  const { TERMS } = await import("../lib/glossary.ts");
  for (const mode of ["pitch", "swing"] as const) {
    const sep = METRICS[mode].find((m) => m.key === "sepMax")!;
    assert.match(sep.label, /체인 계산/);
    assert.equal(sep.evidence, "계산");
  }
  const poi = DATA.pitch.metrics.find((m) => m.code === "max_rotation_hip_shoulder_separation")!;
  assert.match(poi.name, /\(POI\)$/);
  assert.equal(poi.evidence, "계산");
  assert.match(TERMS.sep.body, /체인 계산/);
  assert.match(TERMS.sep.body, /POI/);
});

// ---------- 사소: 제목 개수 · 숫자 단위 띄어쓰기 · 카드형 단위 · 열지도 읽기 이름 ----------

test("사소: 강점 · 약점 개수 글자, ms 값은 한 칸 띄움, 좁은 화면 카드에 속도 단위, 열지도 칸 이름에 값", () => {
  // 점검 제목(COPY.cuesTitle · CueList)은 점검 Top 3가 강점 · 약점 탭으로 바뀌어 없앰. 개수 글자는 SW.count
  assert.equal(SW.count(2, 1), "강점 2개 · 약점 1개");
  assert.match(src("components/coach/StrengthWeakness.tsx"), /SW\.count\(strong\.length, weak\.length\)/);
  assert.match(src("components/MotionViewer.tsx"), /\{signedInt\(wave\.peaks\[k\]\)\} ms<\/strong>/);
  assert.ok(!/ml-0\.5 text-sup font-normal/.test(src("components/CompareSections.tsx")), "표 선택값 단위 간격은 글자 공백");
  const ex = src("components/Explore.tsx");
  assert.match(ex, /data-label=\{`\$\{speedName\} \(\$\{u\}\)`\}/);
  assert.match(ex, /data-label=\{`배트 속도 \(\$\{u\}\)`\}/);
  assert.match(fnBody("components/Patterns.tsx", "HeatmapCard"), /ariaLabel=\{`[^`]*\$\{f\.num\}\$\{f\.unit\}/);
  assert.match(src("components/HeatCell.tsx"), /aria-label=\{ariaLabel \?\? title\}/);
});

// ---------- G8 · G9 · G4: 빈 상태 · 재현성 SEM 표기 · 근거 라벨 ----------

test("G8 emptyKind: 통과 지표 값이 하나도 없으면 '모두 빠른 쪽' 대신 값 없음 안내(PREREG 통과 0개), 낮은 항목 · 재현성 · 강점 · 약점 탭이 같은 판별", async () => {
  const model = (await import("../components/coach/model.ts")) as unknown as { emptyKind?: (nItems: number, nValues: number) => "list" | "positive" | "noValues" };
  assert.equal(typeof model.emptyKind, "function");
  const k = model.emptyKind!;
  assert.equal(k(0, 0), "noValues");
  assert.equal(k(0, 4), "positive");
  assert.equal(k(2, 4), "list");
  // 통과 0개 자료(PREREG): 낮은 항목은 비고 통과 지표 값 수도 0 → 값 없음
  const none = { ...DATA.pitch, metrics: DATA.pitch.metrics.map((m) => ({ ...m, candidate: false })) };
  const id = "pitch-1031_2";
  assert.equal(k(rankCues(none, id, { limit: 99 }).length, cuePositions(none, id).length), "noValues");
  const low = src("components/coach/LowItems.tsx");
  assert.match(low, /emptyKind\(items\.length, nPass\)/);
  assert.match(low, /COPY\.noCueValues/);
  // 점검 목록(CueList)은 없앰. 강점 · 약점 탭은 통과 지표 값 0개면 값 없음 안내
  assert.match(src("components/coach/StrengthWeakness.tsx"), /sw\.items\.length === 0/);
  const rep = src("components/coach/Repeatability.tsx");
  assert.match(rep, /positions\.length === 0/);
  assert.match(rep, /<EmptyState/);
});

test("G9 재현성 SEM: 키 대비 비율은 '키의 ±2.4%', 나머지는 '±값'", async () => {
  const model = (await import("../components/coach/model.ts")) as unknown as { fmtPlusMinus?: (v: number, unit: string) => string };
  assert.equal(typeof model.fmtPlusMinus, "function");
  const pm = model.fmtPlusMinus!;
  assert.equal(pm(0.024, "fraction"), "키의 ±2.4%");
  // (c) 결정: deg/s는 소수 0자리 고정(같은 화면 같은 단위 같은 자릿수). 이전 "±21.5°/s" 단언 교체
  assert.equal(pm(21.5, "deg/s"), "±22°/s");
  assert.equal(pm(3.04, "deg"), "±3.0°");
  assert.equal(pm(12, "ms"), "±12 ms");
  assert.ok(!src("components/coach/Repeatability.tsx").includes("`±${fmtValue"), "± 앞붙이기 없음");
});

test("G4 근거 라벨: 재현성은 행마다 그 지표의 근거, /explore 표는 배트 속도 · 골반→몸통 · 어택 앵글 등 수치 열 머리와 카드형 칸에 근거", () => {
  const rep = src("components/coach/Repeatability.tsx");
  assert.match(rep, /<EvidenceBadge kind=\{p\.evidence\}/);
  const ex = src("components/Explore.tsx");
  // 열 머리(표형)와 칸(카드형, 760px 미만에서만 보임) 모두
  for (const key of ["speed", "batSpeed", "tp", "sepMax", "attackDeg"]) {
    assert.match(ex, new RegExp(`sortTh\\("${key}"[^\\n]*<EvidenceBadge kind=\\{COL_EVIDENCE\\.${key}\\}`), `머리 ${key}`);
    assert.match(ex, new RegExp(`<CardEvidence kind=\\{COL_EVIDENCE\\.${key}\\}`), `카드 ${key}`);
  }
  assert.match(ex, /COL_EVIDENCE[^\n]*batSpeed: "실측"/);
  assert.match(ex, /tp: "계산"/);
  assert.match(ex, /attackDeg: "계산"/);
});

// ---------- 강점 · 약점(R-10 갱신) ----------

// 합성 자료: 통과 지표 2개(방향 +1 · −1), 미통과 1개, 통과했지만 설명용 1개. 다른 선수 10명(값 1~10), 본인 시행 3개
function swFixture(): CoachData {
  const assoc = (dir: 1 | -1, pass = true) => ({ r: 0.3, ci: [0.1, 0.5] as [number, number], p: 0.01, q: 0.05, pass, tier: "중" as const, dir, within: { same_sign: true, ci: [0, 1] as [number, number] }, college_same_sign: true });
  const metric = (code: string, a: ReturnType<typeof assoc>, unit = "deg", part = "몸통") => ({ code, name: code, unit, phase: "착지", event: "foot_contact", part, evidence: "계산" as const, icc: 0.8, candidate: true, assoc: a });
  const trials: CoachData["trials"] = {};
  for (let i = 1; i <= 10; i++) trials[`p-${i}`] = { athlete: `a${i}`, outcome: 80 + i, level: "college", v: { up: i, down: i, fail: i, thorax_distal_transfer_fp_br: i } };
  // 본인: 판정 시행(값 8) + 분포를 크게 흔드는 본인 다른 시행 2개(빼야 함)
  trials["me-1"] = { athlete: "me", outcome: 85, level: "college", v: { up: 8, down: 8, fail: 8, thorax_distal_transfer_fp_br: 8 } };
  trials["me-2"] = { athlete: "me", outcome: 85, level: "college", v: { up: 100, down: 100 } };
  trials["me-3"] = { athlete: "me", outcome: 85, level: "college", v: { up: 100, down: 100 } };
  return {
    ...DATA.pitch,
    metrics: [metric("up", assoc(1)), metric("down", assoc(-1)), metric("fail", assoc(1, false)), metric("thorax_distal_transfer_fp_br", assoc(1), "J/kg")],
    trials,
    consistency: { up: { icc: 0.8, within_cv: null, sem: 0.5, mdc95: 1.4 }, down: { icc: 0.8, within_cv: null, sem: 2, mdc95: 5.5 } },
    energy: undefined,
  } as CoachData;
}

test("sideOf: 경계 30%(반올림 백분위로 판정, 화면 순위 글자와 같음)", () => {
  assert.equal(SW_CUT, 30);
  assert.equal(sideOf(70), "strength");
  assert.equal(sideOf(69.5), "strength");
  assert.equal(sideOf(69.4), "mid");
  assert.equal(sideOf(30), "weakness");
  assert.equal(sideOf(30.4), "weakness");
  assert.equal(sideOf(30.5), "mid");
  assert.equal(sideOf(50), "mid");
  assert.equal(sideOf(100), "strength");
  assert.equal(sideOf(0), "weakness");
  // 경계가 화면 글자와 맞음: 강점의 가장 낮은 값은 "상위 30%", 약점의 가장 높은 값은 "하위 30%"
  assert.equal(rankText(69.5), "상위 30%");
  assert.equal(rankText(30.4), "하위 30%");
  // 상수 하나로 바뀜
  assert.equal(sideOf(75, 20), "mid");
  assert.equal(sideOf(80, 20), "strength");
});

test("strengthWeakness: 통과 지표만 · 빠른 쪽 방향 · 그 선수 시행 모두 뺀 분포 · 반복 흔들림 비교", () => {
  const d = swFixture();
  const sw = strengthWeakness(d, "me-1");
  // 통과 지표만(미통과 · 설명용은 참고)
  assert.deepEqual(sw.items.map((i) => i.code).sort(), ["down", "up"]);
  assert.deepEqual(
    sw.reference.map((r) => [r.code, r.reason]).sort(),
    [
      ["fail", "fail"],
      ["thorax_distal_transfer_fp_br", "explain"],
    ],
  );
  const up = sw.items.find((i) => i.code === "up")!;
  const down = sw.items.find((i) => i.code === "down")!;
  // 자기 제외: 다른 선수 값 1~10에서 8의 백분위 = (7 + 0.5) / 10 = 75. 본인 시행(100 · 100)을 넣으면 달라짐
  assert.equal(up.percentile, 75);
  assert.notEqual(percentileFor(d, "up", 8, { excludeAthlete: null }), 75);
  assert.equal(up.median, 5.5);
  // 방향: 같은 값이 dir +1이면 강점, dir −1이면 약점
  assert.equal(up.side, "strength");
  assert.equal(down.percentile, 25);
  // 이전 단언 side = "weakness"는 S4(MDC95 안이면 중간) 규칙으로 교체: |8 − 5.5| = 2.5 < MDC95 5.5
  assert.equal(down.side, "mid");
  // 측정 선수 수(값 있는 선수, 본인 포함)
  assert.equal(up.nAthletes, 11);
  // |8 − 5.5| = 2.5 > MDC95 1.4 → 흔들림보다 큼, 5.5 안이면 아님
  assert.equal(up.beyondNoise, true);
  assert.equal(down.beyondNoise, false);
  assert.equal(up.sem, 0.5);
  // 백분위 높은 순
  assert.deepEqual(sw.items.map((i) => i.code), ["up", "down"]);
  // 없는 시행
  assert.deepEqual(strengthWeakness(d, "nope"), { items: [], reference: [] });
  // 통과 0개 자료(PREREG): 판정 대상 없음, 전부 참고
  const none = { ...d, metrics: d.metrics.map((m) => ({ ...m, assoc: { ...m.assoc!, pass: false } })) };
  assert.equal(strengthWeakness(none, "me-1").items.length, 0);
});

test("strengthWeakness 실자료: 투구 · 타격 전 시행 강점 ∩ 약점 = ∅, 대상 = cueMetrics, 백분위 = percentileFor(자기 제외)", () => {
  for (const d of [DATA.pitch, DATA.swing]) {
    const cue = new Set(cueMetrics(d).map((m) => m.code));
    for (const id of Object.keys(d.trials)) {
      const t = d.trials[id];
      const { items, reference } = strengthWeakness(d, id);
      const strong = new Set(items.filter((i) => i.side === "strength").map((i) => i.code));
      const weak = new Set(items.filter((i) => i.side === "weakness").map((i) => i.code));
      for (const c of strong) assert.ok(!weak.has(c), `${id} ${c} 강점이면서 약점`);
      for (const i of items) {
        assert.ok(cue.has(i.code), `${id} ${i.code} 통과 지표 아님`);
        const raw = percentileFor(d, i.code, t.v[i.code], { excludeAthlete: t.athlete })!;
        assert.equal(i.percentile, i.dir > 0 ? raw : 100 - raw);
      }
      for (const r of reference) assert.ok(!cue.has(r.code));
    }
  }
});

// 선수 × 지표별 강점 · 약점이 함께 나온 쌍 수 · 선수 수, MDC95 안 라벨 수(실자료 전수)
function swFlips(d: CoachData) {
  const sides = new Map<string, Set<string>>();
  let labels = 0;
  let inNoise = 0;
  for (const [id, t] of Object.entries(d.trials)) {
    for (const i of strengthWeakness(d, id).items) {
      if (i.side === "mid") continue;
      labels++;
      if (i.mdc95 !== null && Math.abs(i.value - i.median) < i.mdc95) inNoise++;
      const k = `${t.athlete}|${i.code}`;
      if (!sides.has(k)) sides.set(k, new Set());
      sides.get(k)!.add(i.side);
    }
  }
  const pairs = [...sides].filter(([, s]) => s.size === 2).map(([k]) => k);
  return { pairs: pairs.length, athletes: new Set(pairs.map((k) => k.split("|")[0])).size, labels, inNoise };
}

test("S4 strengthWeakness: 중앙값과의 차이가 MDC95보다 작으면 백분위와 상관없이 중간, MDC95 없는 지표는 백분위 규칙 그대로", () => {
  const d = swFixture();
  const at = (mdcUp: number | null) => {
    const c = { ...d.consistency };
    if (mdcUp === null) delete c.up;
    else c.up = { icc: 0.8, within_cv: null, sem: 0.5, mdc95: mdcUp };
    return strengthWeakness({ ...d, consistency: c }, "me-1").items.find((i) => i.code === "up")!;
  };
  // up: 백분위 75(상위 25%), |8 − 5.5| = 2.5
  assert.equal(at(1.4).side, "strength");
  // 경계: 차이 = MDC95면 "작지 않음" → 백분위 규칙, 아주 조금이라도 크면 중간
  assert.equal(at(2.5).side, "strength");
  assert.equal(at(2.5).beyondNoise, true);
  assert.equal(at(2.5 + 1e-9).side, "mid");
  assert.equal(at(2.5 + 1e-9).beyondNoise, false);
  // MDC95 없음: 백분위 규칙 그대로
  assert.equal(at(null).side, "strength");
  assert.equal(at(null).beyondNoise, null);
  // down: 백분위 25(하위 25%)지만 2.5 < 5.5 → 중간. 백분위 값 자체는 그대로
  const down = strengthWeakness(d, "me-1").items.find((i) => i.code === "down")!;
  assert.equal(down.side, "mid");
  assert.equal(down.percentile, 25);
});

test("S4 strengthWeakness 실자료: 라벨(강점 · 약점)은 전부 MDC95 밖, 같은 선수 · 같은 지표에서 강점과 약점이 함께 나오는 선수 수가 크게 줄어듦", () => {
  const swing = swFlips(DATA.swing);
  const pitch = swFlips(DATA.pitch);
  assert.equal(swing.inNoise, 0, `타격 MDC95 안 라벨 ${swing.inNoise}/${swing.labels}`);
  assert.equal(pitch.inNoise, 0, `투구 MDC95 안 라벨 ${pitch.inNoise}/${pitch.labels}`);
  // 수정 전: 타격 97명 중 55명(88쌍), 투구 100명 중 17명(20쌍)
  assert.ok(swing.athletes <= 3, `타격 뒤집힘 선수 ${swing.athletes}명(${swing.pairs}쌍)`);
  assert.ok(pitch.athletes <= 3, `투구 뒤집힘 선수 ${pitch.athletes}명(${pitch.pairs}쌍)`);
});

test("swGroup: 단위 · 부위로 동작 구간 묶음(에너지 · 지면 반력 · 타이밍 · 팔 · 하체 · 골반 · 몸통)", () => {
  assert.deepEqual(
    SW_GROUPS.map((g) => g.key),
    ["lower", "grf", "core", "arm", "timing", "energy"],
  );
  assert.equal(swGroup({ unit: "J/kg", part: "던지는 팔" }), "energy");
  assert.equal(swGroup({ unit: "N/BW", part: "앞다리" }), "grf");
  assert.equal(swGroup({ unit: "ms", part: "골반" }), "timing");
  assert.equal(swGroup({ unit: "deg", part: "던지는 팔" }), "arm");
  assert.equal(swGroup({ unit: "fraction", part: "배트" }), "arm");
  assert.equal(swGroup({ unit: "m/s", part: "전신" }), "lower");
  assert.equal(swGroup({ unit: "deg/s", part: "몸통" }), "core");
});

// SW 문구 전부(함수는 실제 자료 이름 · 경계 값으로)
function swTexts(): string[] {
  const out: string[] = [];
  const names = [...DATA.pitch.metrics, ...DATA.swing.metrics].map((m) => m.name);
  const calls: Record<string, () => unknown> = {
    definition: () => [SW.definition(SW_CUT)],
    count: () => [SW.count(0, 0), SW.count(3, 2)],
    topStrength: () => names.map((n) => SW.topStrength(n, 92)),
    topWeakness: () => names.map((n) => SW.topWeakness(n, 8)),
    noneBoth: () => [SW.noneBoth(SW_CUT)],
    midTitle: () => [SW.midTitle(4)],
    dirLine: () => [DATA.pitch.outcome.name, DATA.swing.outcome.name].flatMap((o) => [SW.dirLine(o, 1), SW.dirLine(o, -1)]),
    athletes: () => [SW.athletes(100)],
    phase: () => [...DATA.pitch.metrics, ...DATA.swing.metrics].map((m) => SW.phase(m.phase)),
    noise: () => [SW.noise("32°/s", "30°/s"), SW.noise("키의 3.0%", "키의 3.0%")],
    sem: () => [SW.sem("±11°/s")],
    reference: () => [SW.reference(60)],
  };
  const fnKeys = Object.entries(SW)
    .filter(([, v]) => typeof v === "function")
    .map(([k]) => k)
    .sort();
  assert.deepEqual(Object.keys(calls).sort(), fnKeys, "SW 함수 문구 시험 목록");
  for (const [k, v] of Object.entries(SW)) {
    const r = typeof v === "function" ? calls[k]() : v;
    (Array.isArray(r) ? r : [r]).forEach((x) => out.push(String(x)));
  }
  return out;
}

test("문구 SW: 인과 · 처방 금지어 없음, '약점'은 정의 줄(SW_DEFINITION_MARK)과 함께인 패널 글에서만 허용", () => {
  const texts = swTexts();
  assert.ok(texts.some((s) => s.includes("약점")));
  // 낱말 하나씩: 금지어(인과 · 처방 · 증감 · 줄기 규칙) 없음. "약점" 판별은 아래 패널 단위
  for (const s of texts) assertNoBannedWords(s, { metric: false });
  // 패널 단위: 정의 줄이 든 글이면 "약점" 허용, 없으면 금지(전면 해제 아님)
  const def = SW.definition(SW_CUT);
  assert.ok(def.startsWith(SW_DEFINITION_MARK));
  assert.match(def, /상위 30% 안이면 강점, 하위 30% 안이면 약점\(보완해 볼 부분\)/);
  assert.deepEqual(findBannedWords(texts.join(" "), { swPanel: true }), []);
  assert.deepEqual(findBannedWords(SW.topWeakness("몸통 최고 회전 속도", 8), { swPanel: true }), ["약점"]);
  assert.deepEqual(findBannedWords(SW.topWeakness("몸통 최고 회전 속도", 8)), ["약점"]);
  // 다른 코칭 문구는 그대로 금지(swPanel 아님)
  assert.deepEqual(findBannedWords(`약점 ${SW_DEFINITION_MARK}`), ["약점"]);
  // 탭 이름: 강점 · 약점 탭 이름은 정의 줄이 있는 같은 패널 글로만 허용, 나머지 탭 이름은 일반 규칙
  const { sw: swTab, ...otherTabs } = SIDE.tabs;
  assert.deepEqual(findBannedWords(`${swTab} ${def}`, { swPanel: true }), []);
  assert.deepEqual(findBannedWords(swTab), ["약점"]);
  for (const s of Object.values(otherTabs)) assertNoBannedWords(s);
  assert.deepEqual(texts.filter((s) => /[+＋]\s*\d/.test(s)), []);
});
