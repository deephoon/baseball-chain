// 코칭 화면용 순수 계산(React 없음). 엔진(lib/coach.ts) 결과를 화면 단위로 묶고 다듬기
// node 시험(scripts/coachUi.test.ts)에서도 읽도록 상대 경로 import만 씀

import type { CameraView } from "../TrialScene";
import type { MotionType, Trial } from "../../lib/trial";
import { EVENT_SHORT_LABELS } from "../../lib/trial";
import {
  CURVE_POINTS,
  EXPLAIN_ONLY,
  cueMetrics,
  formatValue,
  percentileFor,
  trialCurve,
  type Batted,
  type CoachData,
  type CurveChannel,
  type EnergyItem,
  type MetricDef,
  type Tier,
} from "../../lib/coach";
import { calcStats, type Stats } from "../../lib/obp";
import { quantile } from "../../lib/chain";

// ---------- 숫자 표시 ----------

// 지표 값 표시. 엔진 formatValue(단위별 고정 소수 자리 · fraction = "키의 4.3%")에 0/1(예 · 아니오)만 덧씀
export function fmtValue(v: number, unit: string): string {
  if (unit === "0/1") return v >= 0.5 ? "예" : "아니오";
  return formatValue(v, unit);
}

// 차이 크기 앞 ± 표시. 키 대비 비율은 "키의 ±2.4%"(fmtValue의 "키의" 앞에 ±가 붙지 않게)
export function fmtPlusMinus(v: number, unit: string): string {
  if (unit === "fraction") return formatValue(Math.abs(v), unit).replace("키의 ", "키의 ±");
  return `±${fmtValue(Math.abs(v), unit)}`;
}

// 점검 목록 · 낮은 항목 · 재현성의 빈 상태 판별. nValues = 값이 있는 통과 지표 수
// 값 있는 통과 지표가 0개(통과 0개 자료 포함, PREREG)면 "모두 빠른 쪽" 대신 값 없음 안내
export function emptyKind(nItems: number, nValues: number): "list" | "positive" | "noValues" {
  if (nItems > 0) return "list";
  return nValues > 0 ? "positive" : "noValues";
}

// 빠른 쪽 방향 백분위 → "하위 12%" · "상위 8%". 엔진 cueCopy와 같은 규칙(반올림, 최소 1%)
export function rankText(p: number): string {
  const r = Math.round(p);
  return r < 50 ? `하위 ${Math.max(r, 1)}%` : `상위 ${Math.max(100 - r, 1)}%`;
}

// ---------- 분포 ----------

// 범위 막대용 분포 통계. excludeAthlete 선수의 시행은 모두 뺌(엔진 percentileFor와 같은 분포)
export function distStats(data: CoachData, code: string, excludeAthlete: string | null): Stats | null {
  const xs: number[] = [];
  for (const t of Object.values(data.trials)) {
    if (excludeAthlete != null && t.athlete === excludeAthlete) continue;
    const v = t.v[code];
    if (Number.isFinite(v)) xs.push(v);
  }
  return calcStats(xs);
}

// 통과 지표(점검 대상)별 빠른 쪽 방향 백분위. 낮은 항목 · 재현성 목록용(강점 · 약점 판정은 엔진 strengthWeakness)
export type Position = {
  code: string;
  name: string;
  unit: string;
  value: number;
  // 빠른 쪽 방향 기준 백분위(0~100). 클수록 빠른 선수 경향과 가까움
  percentile: number;
  dir: 1 | -1;
  tier: Tier;
  withinSame: boolean;
  event: string | null;
  part: string;
  phase: string;
  evidence: MetricDef["evidence"];
};

export function cuePositions(data: CoachData, trialId: string): Position[] {
  const t = data.trials[trialId];
  if (!t) return [];
  return cueMetrics(data).flatMap((m) => {
    const a = m.assoc!;
    const value = t.v[m.code];
    const p = percentileFor(data, m.code, value, { excludeAthlete: t.athlete });
    if (p === null) return [];
    return [
      {
        code: m.code,
        name: m.name,
        unit: m.unit,
        value,
        percentile: a.dir > 0 ? p : 100 - p,
        dir: a.dir,
        tier: a.tier,
        withinSame: a.within.same_sign,
        event: m.event,
        part: m.part,
        phase: m.phase,
        evidence: m.evidence,
      },
    ];
  });
}

// ---------- 강점 · 약점 묶음 ----------

export type SwGroupKey = "lower" | "grf" | "core" | "arm" | "timing" | "energy";

// 묶음 표시 순서와 이름(동작 흐름 순: 하체 → 지면 반력 → 골반 · 몸통 → 팔 → 타이밍 → 에너지)
export const SW_GROUPS: { key: SwGroupKey; label: string }[] = [
  { key: "lower", label: "하체 · 무게중심" },
  { key: "grf", label: "지면 반력" },
  { key: "core", label: "골반 · 몸통" },
  { key: "arm", label: "팔 · 손 · 배트" },
  { key: "timing", label: "타이밍" },
  { key: "energy", label: "에너지" },
];

const ARM_PARTS = new Set(["던지는 팔", "글러브 팔", "몸통·던지는 팔", "앞팔", "뒷팔", "손", "배트", "배트·몸통"]);
const LOWER_PARTS = new Set(["앞다리", "뒷다리", "다리", "전신"]);

// 지표 → 묶음. 단위로 먼저(J/kg = 에너지, 체중 배수 힘 = 지면 반력, ms = 타이밍), 그다음 부위
// ponytail: 부위 · 단위 낱말 규칙이라 새 부위 이름은 "골반 · 몸통"으로 떨어짐, 지표 정의에 묶음 칸을 두면 대체
export function swGroup(m: { unit: string; part: string }): SwGroupKey {
  if (m.unit === "J/kg") return "energy";
  if (m.unit === "N/BW" || m.unit === "BW" || m.unit === "BW·s") return "grf";
  if (m.unit === "ms") return "timing";
  if (ARM_PARTS.has(m.part)) return "arm";
  if (LOWER_PARTS.has(m.part)) return "lower";
  return "core";
}

// ---------- 장면 이동 ----------

// 기록 파일 이벤트 시각(ms). 이벤트가 없거나 값이 없으면 null
export function eventMs(trial: Trial, event: string | null): number | null {
  if (!event) return null;
  const v = trial.header.events_ms?.[event];
  return Number.isFinite(v) ? v : null;
}

const UPPER_PARTS = new Set(["던지는 팔", "글러브 팔", "몸통·던지는 팔", "앞팔", "뒷팔", "손", "배트", "배트·몸통"]);

// 지표를 보기 좋은 카메라. 팔 · 손 · 배트 = 상체 확대, 회전 · 분리 · 보폭 방향 = 위, 옆 기울기 · 팔 각도 · 머리 좌우 = 정면, 나머지 = 옆
// ponytail: 부위 · 코드 낱말로 고르는 규칙이라 새 지표는 기본 "옆"으로 떨어짐, 지표 정의에 view 칸을 두면 대체
export function viewFor(m: { code: string; part: string }): CameraView {
  if (UPPER_PARTS.has(m.part)) return "upper";
  if (/separation|rotation|rotational|angular_velocity|stride_angle/.test(m.code)) return "top";
  if (/lateral|arm_slot|head_dy/.test(m.code)) return "front";
  return "side";
}

// ---------- 전체 성적표 ----------

// 국면 표시 순서(동작 시간 순). 목록에 없는 국면은 뒤에 처음 나온 순서로 붙임
export const PHASE_ORDER: Record<MotionType, string[]> = {
  pitch: ["다리 들기→착지", "다리 최고점", "다리 최고점→착지", "다리 최고점→릴리스", "스트라이드", "착지 전후", "착지", "착지→릴리스", "레이백", "릴리스"],
  swing: ["첫 움직임", "로드", "스트라이드", "착지", "최대 분리", "다운스윙 시작", "스윙", "착지→임팩트", "임팩트"],
};

// 설명용 지표: 순위에서 빼는 결과 인접 지표(엔진 EXPLAIN_ONLY + 에너지 경로 cue:false)
export function isExplainOnly(data: CoachData, code: string): boolean {
  return EXPLAIN_ONLY.includes(code) || !!data.energy?.joints.some((j) => j.code === code && !j.cue);
}

export type ScoreRow = {
  m: MetricDef;
  value: number;
  // 측정 선수 분포 백분위(작은 쪽부터, 방향 없음). 그 선수 시행 제외
  percentile: number | null;
  stats: Stats | null;
  // B 통과 · 후보
  pass: boolean;
  explainOnly: boolean;
  // 표본(이 지표 값이 있는 시행 수 · 선수 수). 설명용 행 표시용
  sample: Sample;
  motion: MotionType;
};

export type ScoreGroup = { phase: string; rows: ScoreRow[] };

// 이 시행에 값이 있는 모든 지표를 국면별로 묶음. 국면 안은 통과 지표 먼저, 그다음 자료 순서
export function scorecard(data: CoachData, trialId: string, motion: MotionType): ScoreGroup[] {
  const t = data.trials[trialId];
  if (!t) return [];
  const groups = new Map<string, ScoreRow[]>();
  for (const m of data.metrics) {
    const value = t.v[m.code];
    if (!Number.isFinite(value)) continue;
    const row: ScoreRow = {
      m,
      value,
      percentile: percentileFor(data, m.code, value, { excludeAthlete: t.athlete }),
      stats: distStats(data, m.code, t.athlete),
      pass: m.candidate && m.assoc?.pass === true,
      explainOnly: isExplainOnly(data, m.code),
      sample: explainSample(data, [m.code]),
      motion,
    };
    const list = groups.get(m.phase);
    if (list) list.push(row);
    else groups.set(m.phase, [row]);
  }
  const order = PHASE_ORDER[motion];
  const rank = (ph: string) => (order.includes(ph) ? order.indexOf(ph) : order.length);
  return [...groups.entries()]
    .map(([phase, rows]) => ({ phase, rows: rows.sort((a, b) => Number(b.pass) - Number(a.pass)) }))
    .sort((a, b) => rank(a.phase) - rank(b.phase));
}

// ---------- 에너지 경로 (투구) ----------

export type StageKey = "leg" | "pelvis" | "torso" | "shoulder" | "elbow";

export type EnergyStage = {
  key: StageKey;
  label: string;
  // 이 마디 안의 생성 · 흡수 · 안쪽 전달(무릎)
  items: EnergyItem[];
  // 다음 마디로 넘어가는 전달
  out: EnergyItem[];
  // 전달 화살표 이름
  outLabel: string;
};

const STAGES: { key: StageKey; label: string; outLabel: string }[] = [
  { key: "leg", label: "다리", outLabel: "고관절을 거친 전달" },
  { key: "pelvis", label: "골반", outLabel: "골반 → 몸통" },
  { key: "torso", label: "몸통", outLabel: "몸통 → 던지는 어깨" },
  { key: "shoulder", label: "던지는 어깨", outLabel: "어깨 → 팔꿈치" },
  { key: "elbow", label: "던지는 팔꿈치", outLabel: "팔꿈치 → 아래팔 · 손" },
];

// 관절 코드 → 마디. 고관절 전달 · 골반→몸통 · 몸통→어깨 · 어깨 · 팔꿈치 전달은 다음 마디로 넘어가는 몫
function stageOf(code: string): { key: StageKey; out: boolean } | null {
  if (/^(rear|lead)_hip_transfer_/.test(code)) return { key: "leg", out: true };
  if (/^(rear|lead)_(hip|knee)_/.test(code)) return { key: "leg", out: false };
  if (code === "pelvis_lumbar_transfer_fp_br") return { key: "pelvis", out: true };
  if (code === "thorax_distal_transfer_fp_br") return { key: "torso", out: true };
  if (code.startsWith("shoulder_")) return { key: "shoulder", out: code.startsWith("shoulder_transfer") };
  if (code.startsWith("elbow_")) return { key: "elbow", out: code.startsWith("elbow_transfer") };
  return null;
}

// 에너지 경로를 다리 → 골반 → 몸통 → 어깨 → 팔꿈치 마디로 묶음. 마디를 못 정한 관절은 others
export function energyStages(items: EnergyItem[]): { stages: EnergyStage[]; others: EnergyItem[] } {
  const stages: EnergyStage[] = STAGES.map((s) => ({ ...s, items: [], out: [] }));
  const others: EnergyItem[] = [];
  for (const it of items) {
    const s = stageOf(it.code);
    if (!s) {
      others.push(it);
      continue;
    }
    const st = stages.find((x) => x.key === s.key)!;
    (s.out ? st.out : st.items).push(it);
  }
  return { stages, others };
}

// 에너지 관절 칸 라벨. "보완해 볼 부분"은 focus 집합(이 기록의 약점 지표, 엔진 strengthWeakness)에 든 지표만
// 강점 · 약점 탭과 같은 기준(본인 선수 제외 분포)을 쓰기 위함. 빠른 투수 중앙값(본인 포함 집단 값)으로는 정하지 않음
// 그 밖의 cue 관절은 "연관 지표", 설명용(cue false)은 "설명용"
export function energyTag(it: { code: string; cue: boolean }, focus: ReadonlySet<string>): "focus" | "assoc" | "explain" {
  if (!it.cue) return "explain";
  return focus.has(it.code) ? "focus" : "assoc";
}

// 에너지를 가장 많이 만든 관절(생성 값 최대). 값이 없으면 null

export function topGenerator(items: EnergyItem[]): EnergyItem | null {
  let best: EnergyItem | null = null;
  for (const it of items) {
    if (it.kind !== "generation" || it.value === null) continue;
    if (!best || it.value > best.value!) best = it;
  }
  return best;
}

// ---------- 발사각 (타격) ----------

// 발사각 카드 자료: 이 스윙 입력값(어택 앵글 · 접촉 깊이)과 모델 방향 · 표본만. 계수 · 절편 · 예측 발사각은 화면에 안 냄(R-10, REPORT.md에만)
export type LaunchInputs = {
  // 어택 앵글(°, attack_angle_contact_x)
  attack: number;
  // 고른 모델의 접촉 깊이 입력. HitTrax 모델 = poi_z_in(인치), 모션캡처 모델 = contact_depth(키 대비 비율). 고른 모델이 없으면 null
  depth: { x: number; unit: "in" | "fraction" } | null;
  // 어택 앵글과 발사각 관계 방향(고른 모델의 어택 앵글 계수 부호). 고른 모델 없음 · 계수 0이면 0
  dir: -1 | 0 | 1;
  // 방향을 말하지 않는 사유. model = 통과 모델 없음, input = 통과 모델은 있는데 이 스윙에 그 모델의 접촉 깊이 값 없음
  reason: "model" | "input" | null;
  // 카드 표본(측정 선수 수 · 스윙 수). 고른 모델, 없으면 통과 모델, 그것도 없으면 HitTrax 모델
  sample: { n: number; n_athletes: number };
};

// 모델 고르는 규칙: la_model 통과 · poi_z_in 있음이면 HitTrax 모델, 아니면 la_model_mocap 통과 · contact_depth 있음일 때 모션캡처 모델
// 방향 · 깊이 · 표본은 고른 모델 하나에서(실패 모델 입력을 섞지 않음). 어택 앵글이 없으면 null
export function launchInputs(
  batted: Batted | undefined,
  v: { attack_angle_contact_x?: number | null; poi_z_in?: number | null; contact_depth?: number | null },
): LaunchInputs | null {
  if (!batted) return null;
  const fin = (x: number | null | undefined): x is number => x != null && Number.isFinite(x);
  const aa = v.attack_angle_contact_x;
  if (!fin(aa)) return null;
  const hitM = batted.la_model.pass ? batted.la_model : null;
  const moM = batted.la_model_mocap?.pass ? batted.la_model_mocap : null;
  const pick =
    hitM && fin(v.poi_z_in)
      ? { m: hitM, depth: { x: v.poi_z_in, unit: "in" as const } }
      : moM && fin(v.contact_depth)
        ? { m: moM, depth: { x: v.contact_depth, unit: "fraction" as const } }
        : null;
  const s = pick?.m ?? hitM ?? moM ?? batted.la_model;
  return {
    attack: aa,
    depth: pick?.depth ?? null,
    dir: pick ? (Math.sign(pick.m.coef.attack_angle) as -1 | 0 | 1) : 0,
    reason: pick ? null : hitM || moM ? "input" : "model",
    sample: { n: s.n, n_athletes: s.n_athletes },
  };
}

// ---------- 설명용 표본 ----------

export type Sample = { nAthletes: number; n: number };
const sampleCache = new WeakMap<CoachData, Map<string, Sample>>();

// 설명용 카드 · 표 행 표본: 이 지표들 중 하나라도 값이 있는 시행 수와 그 선수 수
export function explainSample(data: CoachData, codes: readonly string[]): Sample {
  const key = codes.join("|");
  let byKey = sampleCache.get(data);
  if (!byKey) sampleCache.set(data, (byKey = new Map()));
  const hit = byKey.get(key);
  if (hit) return hit;
  const athletes = new Set<string>();
  let n = 0;
  for (const t of Object.values(data.trials)) {
    if (!codes.some((c) => Number.isFinite(t.v[c]))) continue;
    n++;
    athletes.add(t.athlete);
  }
  const out = { nAthletes: athletes.size, n };
  byKey.set(key, out);
  return out;
}

// 존별 집단 요약 행. 5건 미만 = 표본 부족(값 숨김, components/HeatCell MIN_HEAT_SAMPLE과 같은 문턱), 20건 미만 = 적음(REPORT D 존별 요약)
export const ZONE_MIN = 5;
export const ZONE_FEW = 20;
export function zoneRows(batted: Batted | undefined) {
  return (batted?.by_zone ?? []).map((z) => ({ ...z, low: z.n < ZONE_MIN, few: z.n < ZONE_FEW }));
}

// ---------- 곡선 ----------

export type CurveChoice = { ch: CurveChannel; curve: Float64Array };

// 이 시행에서 그릴 수 있는 채널. 통과 구간 있는 채널 먼저(자료 순서 유지), 열 · 이벤트가 없어 곡선이 없으면 뺌
export function curveChoices(data: CoachData, trial: Trial, motion: MotionType): CurveChoice[] {
  const out: CurveChoice[] = [];
  for (const ch of data.curves.channels) {
    const curve = trialCurve(trial, ch.code, motion, data);
    if (curve && curve.some(Number.isFinite)) out.push({ ch, curve });
  }
  return [...out.filter((c) => c.ch.windows.length), ...out.filter((c) => !c.ch.windows.length)];
}

// 국면 경계 이벤트 이름(곡선 phase_marks 순서). 타격 첫 경계는 앞발 고정 400 ms 전(lib/coachCurve.ts SWING_PRE_MS)
// short: 그래프 위 좁은 자리용("−400 ms")
export function markLabels(motion: MotionType, short = false): string[] {
  const L = EVENT_SHORT_LABELS;
  return motion === "pitch"
    ? [L.peak_knee_height, L.foot_contact, L.max_external_rotation, L.ball_release]
    : [short ? "−400 ms" : `${L.front_foot_plant} 400 ms 전`, L.front_foot_plant, L.contact];
}

// 곡선 점 번호 → 국면 이름 · 국면 안 %. 경계 이벤트 이름으로 "앞발 착지 → 레이백 40%"
export function pointLabel(idx: number, motion: MotionType): string {
  const marks = markLabels(motion);
  const k = Math.min(Math.floor(idx / CURVE_POINTS), marks.length - 2);
  const pct = idx - k * CURVE_POINTS;
  return `${marks[k]} → ${marks[k + 1]} ${pct}%`;
}

// 통과 구간 안 (이 시행 − 빠른 집단 평균)의 평균. 통과 구간이 없거나 겹치는 유효 점이 없으면 null
export function windowGap(curve: Float64Array, ch: CurveChannel): { diff: number; n: number } | null {
  let sum = 0;
  let n = 0;
  for (const [a, b] of ch.windows) {
    for (let i = a; i <= b; i++) {
      const m = ch.fast.mean[i];
      if (m === null || !Number.isFinite(curve[i])) continue;
      sum += curve[i] - m;
      n++;
    }
  }
  return n ? { diff: sum / n, n } : null;
}

// SVG 선 경로. 값이 없는 점(null · NaN)에서 선을 끊음
export function linePath(vals: ArrayLike<number | null>, x: (i: number) => number, y: (v: number) => number): string {
  let d = "";
  let pen = false;
  for (let i = 0; i < vals.length; i++) {
    const v = vals[i];
    if (v === null || !Number.isFinite(v)) {
      pen = false;
      continue;
    }
    d += `${pen ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`;
    pen = true;
  }
  return d;
}

// SVG 띠 경로(평균 ± SD). 평균 · SD가 이어진 구간마다 닫힌 도형 하나
export function bandPath(mean: (number | null)[], sd: (number | null)[], x: (i: number) => number, y: (v: number) => number): string {
  let d = "";
  let run: number[] = [];
  const flush = () => {
    if (run.length > 1) {
      const up = run.map((i) => `${x(i).toFixed(1)} ${y(mean[i]! + sd[i]!).toFixed(1)}`);
      const down = [...run].reverse().map((i) => `${x(i).toFixed(1)} ${y(mean[i]! - sd[i]!).toFixed(1)}`);
      d += `M${up.join("L")}L${down.join("L")}Z`;
    }
    run = [];
  };
  for (let i = 0; i < mean.length; i++) {
    const m = mean[i], s = sd[i];
    if (m === null || s === null || !Number.isFinite(m) || !Number.isFinite(s)) flush();
    else run.push(i);
  }
  flush();
  return d;
}

// y 범위: 이 시행 곡선 + 두 띠(평균 ± SD)의 최소 · 최대에 6% 여유
export function curveDomain(curve: Float64Array, ch: CurveChannel): [number, number] {
  let lo = Infinity;
  let hi = -Infinity;
  const add = (v: number) => {
    if (Number.isFinite(v)) {
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
  };
  curve.forEach(add);
  for (const b of [ch.fast, ch.all]) {
    b.mean.forEach((m, i) => {
      const s = b.sd[i];
      if (m === null) return;
      add(m - (s ?? 0));
      add(m + (s ?? 0));
    });
  }
  if (!Number.isFinite(lo)) return [0, 1];
  const pad = (hi - lo || Math.abs(hi) || 1) * 0.06;
  return [lo - pad, hi + pad];
}

// 눈금 값: 1 · 2 · 5 × 10^k 간격 중 칸이 (count − 1)개 이상 되는 가장 큰 간격
export function niceTicks(lo: number, hi: number, count = 4): number[] {
  const span = hi - lo;
  if (!(span > 0)) return [lo];
  const pow = 10 ** Math.floor(Math.log10(span / count));
  const step = [10, 5, 2, 1].map((k) => k * pow).find((s) => span / s >= count - 1) ?? pow;
  const out: number[] = [];
  // 정수 배로 만들고 12자리로 다듬어 소수 누적 오차(0.6000000000000001) 없앰. −0은 0
  for (let i = Math.ceil(lo / step - 1e-9); i * step <= hi + step * 1e-9; i++) out.push(Number((i * step).toPrecision(12)) || 0);
  return out;
}

// ---------- 기준값(코칭 자료에 없는 시행용) ----------

// 통과 지표별 측정 선수 중앙값 · 빠른 쪽 상위 25% 선(엔진 CueItem.target과 같은 규칙, 선수 제외 없음)
export function referenceRows(data: CoachData) {
  return cueMetrics(data).map((m) => {
    const xs = Object.values(data.trials)
      .map((t) => t.v[m.code])
      .filter(Number.isFinite);
    const dir = m.assoc!.dir;
    return { m, dir, med: quantile(xs, 0.5), top: quantile(xs, dir > 0 ? 0.75 : 0.25) };
  });
}

// ---------- 재현성 ----------

export type Repeat = {
  icc: number | null;
  // 0 = 시행마다 많이 달라짐 … 3 = 매우 일정
  level: 0 | 1 | 2 | 3 | null;
  // 같은 날 시행끼리 보통 생기는 차이 = SEM(선수 안 SD, REPORT F). 없으면 null
  sameDay: number | null;
  // 같은 날 흔들림으로 보기 어려운 최소 차이 = MDC95(1.96 × √2 × SEM). 없으면 null
  mdc95: number | null;
  // 같은 선수의 빠른 − 느린 시행 차이. clear = 95% 범위가 0을 포함하지 않음
  fvs: { diff: number; ci: [number, number]; clear: boolean } | null;
};

export function iccLevel(icc: number | null): Repeat["level"] {
  if (icc === null || !Number.isFinite(icc)) return null;
  return icc >= 0.9 ? 3 : icc >= 0.75 ? 2 : icc >= 0.5 ? 1 : 0;
}

const finite = (x: number | null | undefined) => (x != null && Number.isFinite(x) ? x : null);

export function repeatability(data: CoachData, code: string): Repeat {
  const c = data.consistency[code];
  const f = data.fast_vs_slow[code];
  const icc = finite(c?.icc);
  return {
    icc,
    level: iccLevel(icc),
    sameDay: finite(c?.sem),
    mdc95: finite(c?.mdc95),
    fvs: f ? { diff: f.diff, ci: f.ci, clear: f.ci[0] > 0 || f.ci[1] < 0 } : null,
  };
}

// ---------- 곡선 근거 ----------

// 채널 → 기록 파일 header.evidence 키(force · energy_flow · joint_angle · joint_velo)
export function channelEvidenceKey(code: string): string {
  if (/_force_/.test(code)) return "force";
  if (/_seg_pwr$|_energy_/.test(code)) return "energy_flow";
  if (/velo|angular_velocity/.test(code)) return "joint_velo";
  return "joint_angle";
}
