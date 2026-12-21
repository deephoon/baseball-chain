// 코칭 엔진 (화면 무관 순수 계산). 자료: public/data/coach/{pitch,swing}.json, 근거: pipeline/coach/REPORT.md
// 모든 비교는 선수 사이 연관. 인과 · 개인 효과 문구 금지(REPORT 「한계」)

import type { MotionType } from "./trial";
import type { RefRow } from "./chain";
import type { SessionMetrics } from "./session";
import { percentileOf, quantile } from "./chain";
import { fixedNum } from "./units";

export { trialCurve, curveIndexToMs, curveMsToIndex, curveSpans, CURVE_POINTS } from "./coachCurve";

// ---------- 자료 형식 (JSON 구조 그대로) ----------

export type Tier = "약" | "중" | "강";

export type Assoc = {
  r: number;
  ci: [number, number];
  p: number;
  q: number;
  pass: boolean;
  tier: Tier;
  dir: 1 | -1;
  within: { same_sign: boolean; ci: [number, number] };
  college_same_sign: boolean;
};

export type MetricDef = {
  code: string;
  name: string;
  unit: string;
  phase: string;
  // lib/trial.ts EVENT_LABELS 키. 앱 이벤트가 없는 국면은 null
  event: string | null;
  part: string;
  evidence: "실측" | "계산" | "추정";
  icc: number | null;
  candidate: boolean;
  cluster?: string;
  // 후보가 아닌 지표는 없음
  assoc?: Assoc;
};

export type TrialEntry = {
  athlete: string;
  outcome: number;
  level: string;
  // 결측 지표는 키 없음
  v: Record<string, number>;
};

export type Band = { mean: (number | null)[]; sd: (number | null)[] };

export type CurveChannel = {
  code: string;
  name: string;
  unit: string;
  fast: Band;
  all: Band;
  // C 통과 구간 [시작 점, 끝 점]
  windows: [number, number][];
};

// 빠른 집단 기준 값(선수 평균 결과 이 값 이상)
export type FastCut = { value: number; unit: "mph" };

export type Curves = {
  phase_marks: number[];
  phases: string[];
  n_points_per_phase: number;
  // 설명 문자열(호환용). 화면은 fast_cut · n_fast 사용
  fast_rule: string;
  fast_cut: FastCut;
  n_fast: number;
  channels: CurveChannel[];
};

// outcome = 상대 선수 평균 결과, trial = 그 선수의 최고 결과 시행(분석 G). 지표 차이는 peersFor가 시행 값으로 계산
export type Peer = { trial: string; athlete: string; outcome: number; dist: number };

export type VideoMetric = { code: string; name: string; unit: string; assoc: Assoc };
export type Video = { metrics: VideoMetric[] };

export type Meta = {
  n_athletes: number;
  spearman: Record<string, { rho: number; ci: [number, number]; sd: number }>;
  levels: Record<string, { n: number; outcome_median: number }>;
  note: string;
};

export type EnergyJoint = {
  code: string;
  name: string;
  kind: "transfer" | "generation" | "absorption";
  cue: boolean;
};

export type Energy = {
  joints: EnergyJoint[];
  fast_median: Record<string, number>;
  unit: string;
  // 설명 문자열(호환용). 화면은 fast_cut · n_fast 사용
  fast_rule: string;
  fast_cut: FastCut;
  n_fast: number;
};

export type EvSlope = {
  slope: number;
  ci: [number, number];
  within_slope: number;
  within_ci: [number, number];
  n: number;
  n_athletes: number;
};

export type Batted = {
  // 타구 속도 ~ 배트 속도(mph/mph). slope = 스윙 단위(선수 사이 차이 섞임), within_slope = 같은 선수 안
  // PREREG D "기술만": 연관 등급 없음. 숫자는 증가량이라 화면에 안 씀(R-10). 화면은 95% 범위 부호 · 두 기울기 크기 비교만
  ev_slope: EvSlope;
  // 발사각 ~ 어택 앵글(attack_angle_contact_x, deg) + 접촉 깊이(HitTrax poi_z, 인치)
  // 화면은 통과 여부와 어택 앵글 계수 부호만 씀. 계수 · 절편 숫자는 REPORT.md에만(R-10)
  la_model: {
    pass: boolean;
    cv_r2: number;
    ci: [number, number];
    coef: { intercept: number; attack_angle: number; contact_depth: number };
    // 모델 표본: 스윙 수 · 측정 선수 수(화면 "설명용 · 측정 선수 N명 · 스윙 M개")
    n: number;
    n_athletes: number;
  };
  // 같은 모델을 모션캡처 접촉 깊이(시행 v의 contact_depth, 키 대비 비율)로 적합한 것. 시행 값만으로 추정할 때 씀
  la_model_mocap?: {
    pass: boolean;
    cv_r2: number;
    ci: [number, number];
    coef: { intercept: number; attack_angle: number; contact_depth: number };
    n: number;
    n_athletes: number;
    depth: string;
  };
  distance: {
    coef: { intercept: number; exit_velo: number; la: number; la2: number };
    r2: number;
    n: number;
    note: string;
  };
  by_zone: { zone: number; n: number; ev_median: number; la_median: number; attack_median: number }[];
  // 머신 공 속도(mph)
  machine_mph: number;
  note: string;
};

export type CoachData = {
  version: 1;
  built: string;
  license: string;
  // evidence: 결과 변수 근거(구속 = 실측, 마커 배트 속도 = 계산). pipeline/coach/catalog.py evidence_of
  outcome: { code: string; name: string; unit: string; evidence: MetricDef["evidence"] };
  n_athletes: number;
  n_trials: number;
  metrics: MetricDef[];
  trials: Record<string, TrialEntry>;
  curves: Curves;
  // sem = 선수 안 SD, mdc95 = 1.96 × √2 × SEM(REPORT F). 지표 단위
  consistency: Record<string, { icc: number | null; within_cv: number | null; sem: number | null; mdc95: number | null }>;
  fast_vs_slow: Record<string, { diff: number; ci: [number, number] }>;
  peers: Record<string, Peer[]>;
  video: Video;
  meta: Meta;
  // 투구만
  energy?: Energy;
  // 타격만
  batted?: Batted;
};

// ---------- 읽기 ----------

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);

// 최소 구조 검사. 형식이 다르면 화면에서 엉뚱한 값 대신 오류를 내기 위함
export function parseCoach(json: unknown): CoachData {
  if (!isObj(json) || json.version !== 1) throw new Error("코칭 자료 형식이 달라요.");
  const need = ["outcome", "metrics", "trials", "curves", "consistency", "fast_vs_slow", "peers", "video", "meta"];
  for (const k of need) if (!(k in json)) throw new Error(`코칭 자료에 ${k} 칸이 없어요.`);
  if (!Array.isArray(json.metrics) || !isObj(json.trials) || !isObj(json.peers) || !isObj(json.curves)) {
    throw new Error("코칭 자료 형식이 달라요.");
  }
  for (const m of json.metrics) {
    if (!isObj(m) || typeof m.code !== "string" || typeof m.name !== "string" || typeof m.candidate !== "boolean") {
      throw new Error("코칭 자료의 지표 정의 형식이 달라요.");
    }
  }
  return json as unknown as CoachData;
}

// 성공한 Promise만 캐시. 실패하면 캐시를 비워 다음 호출에서 다시 받기(loadChainRef의 실패 고착 반복 방지)
const coachCache = new Map<MotionType, Promise<CoachData>>();
export function loadCoach(motion: MotionType): Promise<CoachData> {
  const hit = coachCache.get(motion);
  if (hit) return hit;
  const p = fetch(`/data/coach/${motion}.json`)
    .then((r) => {
      if (!r.ok) throw new Error("코칭 자료를 불러오지 못했어요.");
      return r.json();
    })
    .then(parseCoach);
  coachCache.set(motion, p);
  p.catch(() => {
    if (coachCache.get(motion) === p) coachCache.delete(motion);
  });
  return p;
}

// ---------- 분포 ----------

// 시행 단위 값 목록. excludeAthlete 선수의 시행은 모두 뺌
function trialValues(data: CoachData, code: string, excludeAthlete?: string | null): number[] {
  const out: number[] = [];
  for (const t of Object.values(data.trials)) {
    if (excludeAthlete != null && t.athlete === excludeAthlete) continue;
    const v = t.v[code];
    if (Number.isFinite(v)) out.push(v);
  }
  return out;
}

// 표본 SD (n − 1)
function sampleSd(xs: number[]): number {
  if (xs.length < 2) return NaN;
  const m = xs.reduce((a, b) => a + b, 0) / xs.length;
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1));
}

// 시행 단위 백분위(0~100). 그 선수의 시행은 분포에서 모두 뺌. 값 · 분포가 없으면 null
export function percentileFor(
  data: CoachData,
  code: string,
  value: number | null | undefined,
  opts: { excludeAthlete?: string | null } = {},
): number | null {
  if (value == null || !Number.isFinite(value)) return null;
  const p = percentileOf(trialValues(data, code, opts.excludeAthlete), value);
  return Number.isFinite(p) ? p : null;
}

// 빠른 쪽 방향 기준 백분위. dir −1 지표는 작을수록 높은 백분위
const dirPercentile = (p: number, dir: 1 | -1) => (dir > 0 ? p : 100 - p);

// ---------- 한국어 조사 (components/TrialViewer.tsx subjectParticle · hasBatchim 이전) ----------

// 숫자 · 영문 끝 글자의 받침 여부 (읽는 소리 기준: 일 · 삼 · 육 · 칠 · 팔 · 공, 엘 · 엠 · 엔 · 알)
const DIGIT_BATCHIM = new Set(["0", "1", "3", "6", "7", "8"]);
const LATIN_BATCHIM = new Set(["l", "m", "n", "r"]);

// 조사를 붙일 끝 글자. 끝 괄호 묶음은 건너뛰고 그 앞 낱말로 판단("에너지 생성(착지→릴리스)" → "성"), 공백 · 기호도 건너뜀
// 괄호 묶음만 있으면 괄호 속 끝 글자
const TAIL_PAREN = /\([^()]*\)\s*$/;
function lastSounding(word: string): string {
  let w = word;
  let m: RegExpExecArray | null;
  while ((m = TAIL_PAREN.exec(w)) && m.index > 0) w = w.slice(0, m.index);
  if (!/[가-힣0-9A-Za-z]/.test(w)) w = word;
  for (let i = w.length - 1; i >= 0; i--) {
    const ch = w[i];
    if (/[가-힣0-9A-Za-z]/.test(ch)) return ch;
  }
  return "";
}

// 받침 유무
export function hasBatchim(word: string): boolean {
  const ch = lastSounding(word);
  if (!ch) return false;
  const code = ch.charCodeAt(0);
  if (code >= 0xac00 && code <= 0xd7a3) return (code - 0xac00) % 28 !== 0;
  if (/[0-9]/.test(ch)) return DIGIT_BATCHIM.has(ch);
  return LATIN_BATCHIM.has(ch.toLowerCase());
}

// 이/가
export function subjectParticle(word: string): string {
  return hasBatchim(word) ? "이" : "가";
}

// 은/는
export function topicParticle(word: string): string {
  return hasBatchim(word) ? "은" : "는";
}

// ---------- 금지어 ----------

// 인과 · 처방 · 평가로 읽히는 낱말. 선수 사이 연관만 말하기 위함(REPORT 「한계」)
// 한자어 증감 낱말(증가 · 감소 · 손실 · 향상 · 상승 · 저하 · 증대)도 결과 지표와 함께 쓰면 처방으로 읽혀 금지. 동작 국면 이름(감속 · 가속)은 허용
export const BANNED_WORDS = ["원인", "때문", "오릅니다", "오를", "개선", "새어 나갑니다", "새어", "향상", "효과", "증가", "감소", "손실", "상승", "저하", "증대"];
// 동작 지표 문구에서만 금지. 약점 지도(lib/weakness.ts)의 "약점"과 구분
// 예외: 강점 · 약점 패널(SW_DEFINITION_MARK 정의 줄을 함께 보이는 글)만 허용. findBannedWords swPanel 옵션
export const METRIC_ONLY_BANNED = ["약점"];
// 강점 · 약점 정의 줄 머리. 이 글자가 든 글(패널 전체 글자)에서만 "약점" 허용
export const SW_DEFINITION_MARK = "강점 · 약점 기준";

// 줄기 규칙: 어미를 열거하지 않고 낱말 첫머리의 용언 줄기를 잡음(새다 · 오르다). 허용 표현만 예외 목록(뒤따르는 글자)으로 풂
// - 오르 · 오른 · 올라 · 올랐 · 오릅 · 오를: 오르다 활용 전부(오르게 · 오르지요 · 올라서 · 오른 만큼 · 올라가요 등)
// - 새 + 한글: 새다 활용 전부(새게 · 새지요 · 새요 · 새는). 새 + 띄어쓰기(새 기록)는 관형사라 허용
// - 샌 · 샐 · 샜 · 샙: 새다의 줄어든 활용
// 예외(허용): 오른쪽 · 오른손 · 오른발 · 오른편 · 오른팔 · 오른무릎 · 오른엉덩이 · 오른발목 · 문자열 조각 "오른"(뒤에 손 · 발을 붙여 씀),
//   오르막 · 오르간, 배트가 올라가는 각도 · 올라가는(+) · 올라간 배트(신체 · 배트 움직임), 클라우드에 올라가지(업로드),
//   새로 · 새벽 · 새길 · 새겨 · 새김 · 새롭 · 새해 · 새것, 샌드 · 샌디 · 샐러
//   "새기"는 예외 아님(새기 쉬워요 · 새기도 해요 = 새다 명사형)
// - 상승 · 증가 동사 줄기: 빨라지 · 높아지 · 커지 · 좋아지(지 · 져 · 졌 · 진 · 질), 늘어나 · 늘었(늘어나요 · 늘어난 · 늘었어요)
//   결과 지표와 함께 쓰면 처방으로 읽힘. 예외(허용): 손이 가장 빨라지는 시점(몸 움직임 정의), 운동 에너지가 늘어나는 속도(측정 정의)
// - 사동(남이 키우게 함) 줄기: 높여 · 키워 · 올려 · 늘려 · 빠르게 해/하. 처방으로 읽힘
//   예외(허용): 점으로 올려요(그림 설명) · 동기화 때 다시 올려요(업로드) · 올려 치는 궤적(어택 앵글 정의)
// 낱말 첫머리만 봄(앞 글자가 한글이 아님). 냄새 · 틈새 같은 합성어 제외
export const BANNED_PATTERNS: RegExp[] = [
  /(?<![가-힣])(?:높여|키워|(?<!점으로 |동기화 때 다시 )올려(?! 치)|늘려|빠르게 (?:해|하))/g,
  /(?<![가-힣])(?:오르(?!막|간)|오른(?!쪽|손|발|편|팔|무릎|엉덩이|["'`])|(?<!클라우드에 )올라(?!가는(?:\(\+\)|(?: 수직)? 각도)|간 배트)|올랐|오릅|오를)/g,
  /(?<![가-힣])(?:새(?=[가-힣])(?!로|벽|길|겨|김|롭|해|것)|샌(?!드|디)|샐(?!러)|샜|샙)/g,
  /(?<![가-힣])(?:(?<!손이 가장 )빨라[지져졌진질]|높아[지져졌진질]|커[지져졌진질]|좋아[지져졌진질]|(?<!운동 에너지가 )늘어[나난났날]|늘었)/g,
];

// metric false = 코스 기록 문구("약점" 허용). swPanel = 강점 · 약점 패널 글(정의 줄 SW_DEFINITION_MARK가 같은 글에 있을 때만 "약점" 허용)
export function findBannedWords(text: string, opts: { metric?: boolean; swPanel?: boolean } = {}): string[] {
  const allowWeak = opts.metric === false || (opts.swPanel === true && text.includes(SW_DEFINITION_MARK));
  const words = allowWeak ? BANNED_WORDS : [...BANNED_WORDS, ...METRIC_ONLY_BANNED];
  const hits = words.filter((w) => text.includes(w));
  for (const re of BANNED_PATTERNS) for (const m of text.matchAll(re)) hits.push(m[0]);
  return hits;
}

export function assertNoBannedWords(text: string, opts: { metric?: boolean; swPanel?: boolean } = {}): void {
  const hit = findBannedWords(text, opts);
  if (hit.length) throw new Error(`금지어 ${hit.join(", ")}: ${text}`);
}

// ---------- 숫자 표시 ----------

const UNIT_SUFFIX: Record<string, string> = {
  deg: "°",
  "deg/s": "°/s",
};

// 단위별 고정 소수 자리. 한 화면에서 같은 단위 숫자가 크기에 따라 자릿수가 섞이지 않게("±46.4°/s" · "129°/s" · "9.24°/s" 방지)
const UNIT_DIGITS: Record<string, number> = { deg: 1, "deg/s": 0, ms: 0, in: 1, "J/kg": 2, "N/BW": 2, BW: 2, "BW·s": 2, "m/s": 2 };

// 값 + 단위 표시. 소수 자리는 단위별 고정(UNIT_DIGITS), 목록에 없는 단위만 크기에 따라 조정
// fraction: 키 대비 비율(pipeline/coach/features.py에서 키로 나눔) → "키의 4.3%"(백분율 소수 1자리)
// 고정 자리로 반올림해 0이 되는 0 아닌 값은 유효숫자 2자리("0.00" 대신 "0.0025"). 0이 아닌 차이를 0으로 보이지 않게
// fraction도 같은 규칙(백분율로 바꾼 뒤 소수 1자리, 0이 되면 유효숫자 2자리 "키의 0.040%")
export function formatValue(v: number, unit: string): string {
  if (unit === "fraction") return `키의 ${fixedNum(v * 100, 1)}%`;
  const suffix = unit in UNIT_SUFFIX ? UNIT_SUFFIX[unit] : ` ${unit}`;
  return `${formatNumber(v, unit)}${suffix}`;
}

// formatValue의 숫자 부분만(단위 글자 없이). 표 칸처럼 단위를 따로 적는 자리용
export function formatNumber(v: number, unit: string): string {
  const a = Math.abs(v);
  return fixedNum(v, UNIT_DIGITS[unit] ?? (a >= 100 ? 0 : a >= 10 ? 1 : 2));
}

// ---------- 점검 순위 ----------

// 설명용으로만 쓰고 순위에서 뺄 지표. 결과 바로 앞 단계라 연관이 크게 나오는 것(REPORT B 참고 · 「한계」, 조율자 결정)
// - thorax_distal_transfer_fp_br: 몸통 → 던지는 어깨 에너지 = 팔로 들어가는 에너지
// - upper_arm_speed_mag_swing_max_velo_x: 리드 팔 위팔 각속도 = 배트 속도 직전 단계
// energy.joints에서 cue:false인 것도 같은 이유로 뺌(REPORT E 「코칭 문구」 불가)
// pipeline/coach/export.py EXPLAIN_ONLY와 같은 목록(pipeline 시험으로 맞춤). export는 이 관절을 cue:false로 내보냄
export const EXPLAIN_ONLY = ["thorax_distal_transfer_fp_br", "upper_arm_speed_mag_swing_max_velo_x"];

function explainOnly(data: CoachData, code: string): boolean {
  return EXPLAIN_ONLY.includes(code) || !!data.energy?.joints.some((j) => j.code === code && !j.cue);
}

// 점검 대상 지표: B 통과 · 후보 · 설명용 아님
export function cueMetrics(data: CoachData): MetricDef[] {
  return data.metrics.filter((m) => m.candidate && m.assoc?.pass === true && !explainOnly(data, m.code));
}

export type CueCopy = {
  title: string;
  trend: string;
  current: string;
  reference: string;
  within: string | null;
  tail: string;
};

export type CueItem = {
  code: string;
  name: string;
  unit: string;
  value: number;
  // 빠른 쪽 방향 기준 백분위(0~100). 낮을수록 빠른 선수 경향과 멂
  percentile: number;
  // (값 − 중앙값) / SD × dir. 음수 = 빠른 선수 경향보다 낮음
  score: number;
  median: number;
  // 빠른 쪽 방향 상위 25% 경계(dir +1이면 75번째, −1이면 25번째 백분위 값). 평가 대신 보여 줄 기준
  target: number;
  tier: Tier;
  dir: 1 | -1;
  withinSame: boolean | null;
  event: string | null;
  part: string;
  evidence: MetricDef["evidence"];
  copy: CueCopy;
};

type CueBase = Omit<CueItem, "copy">;

const TAIL = "선수 사이 비교예요. 바꾸면 얼마나 달라지는지는 알 수 없어요.";

// 점검 문구. 해요체, 인과 표현 없음. 모든 문장은 금지어 검사 통과해야 함
export function cueCopy(item: CueBase, outcome: { name: string }, n: number): CueCopy {
  const size = item.dir > 0 ? "큰" : "작은";
  const p = Math.round(item.percentile);
  const rank = p < 50 ? `하위 ${Math.max(p, 1)}%` : `상위 ${Math.max(100 - p, 1)}%`;
  const copy: CueCopy = {
    title: item.name,
    trend:
      `${outcome.name}${subjectParticle(outcome.name)} 빠른 선수일수록 ${item.name}${subjectParticle(item.name)} ${size} 경향이 있었어요 ` +
      `(측정 선수 ${n}명, 연관 ${item.tier})`,
    current: `지금 ${formatValue(item.value, item.unit)} · 측정 선수 중 빠른 쪽 방향 기준 ${rank}예요`,
    reference: `참고 기준은 측정 선수 중 빠른 쪽 상위 25% 선이에요 (${formatValue(item.target, item.unit)})`,
    within: item.withinSame ? "같은 선수 안에서도 같은 방향이었어요" : null,
    tail: TAIL,
  };
  for (const s of Object.values(copy)) if (s) assertNoBannedWords(s);
  return copy;
}

// 지표 한 개의 점검 항목. 값 · 분포가 없으면 null
function cueBase(data: CoachData, m: MetricDef, value: number | undefined, excludeAthlete: string | null): CueBase | null {
  const a = m.assoc;
  if (!a || value == null || !Number.isFinite(value)) return null;
  const xs = trialValues(data, m.code, excludeAthlete);
  const med = quantile(xs, 0.5);
  const sd = sampleSd(xs);
  if (!Number.isFinite(med) || !(sd > 0)) return null;
  return {
    code: m.code,
    name: m.name,
    unit: m.unit,
    value,
    percentile: dirPercentile(percentileOf(xs, value), a.dir),
    score: ((value - med) / sd) * a.dir,
    median: med,
    target: quantile(xs, a.dir > 0 ? 0.75 : 0.25),
    tier: a.tier,
    dir: a.dir,
    withinSame: a.within ? a.within.same_sign : null,
    event: m.event,
    part: m.part,
    evidence: m.evidence,
  };
}

// 점검해 볼 부분 순위. 빠른 선수 경향보다 낮은(점수 음수) 지표만, 낮은 순
// trialIdOrValues가 시행 ID면 그 선수 시행을 분포에서 뺌(excludeAthlete로 덮어쓰기 가능)
export function rankCues(
  data: CoachData,
  trialIdOrValues: string | Record<string, number>,
  opts: { excludeAthlete?: string | null; limit?: number } = {},
): CueItem[] {
  let values: Record<string, number>;
  let exclude = opts.excludeAthlete ?? null;
  if (typeof trialIdOrValues === "string") {
    const t = data.trials[trialIdOrValues];
    if (!t) return [];
    values = t.v;
    if (opts.excludeAthlete === undefined) exclude = t.athlete;
  } else {
    values = trialIdOrValues;
  }
  const limit = opts.limit ?? 3;
  return cueMetrics(data)
    .map((m) => cueBase(data, m, values[m.code], exclude))
    .filter((c): c is CueBase => c !== null && c.score < 0)
    .sort((a, b) => a.score - b.score)
    .slice(0, limit)
    .map((c) => ({ ...c, copy: cueCopy(c, data.outcome, data.n_athletes) }));
}

// ---------- 강점 · 약점 ----------

// 강점 · 약점 경계(빠른 쪽 방향 백분위, %). 상위 SW_CUT% 이내 = 강점, 하위 SW_CUT% 이내 = 약점(R-10)
export const SW_CUT = 30;

export type Side = "strength" | "weakness" | "mid";

// 빠른 쪽 방향 백분위 → 강점 · 약점 · 중간. 화면 순위 글자(rankText, 반올림)와 판정이 어긋나지 않게 반올림 값으로 판정
// 반올림 백분위 ≥ 100 − SW_CUT = 강점("상위 30%"까지), ≤ SW_CUT = 약점("하위 30%"까지)
export function sideOf(percentile: number, cut: number = SW_CUT): Side {
  const r = Math.round(percentile);
  if (r >= 100 - cut) return "strength";
  if (r <= cut) return "weakness";
  return "mid";
}

export type SwItem = {
  code: string;
  name: string;
  unit: string;
  value: number;
  // 빠른 쪽 방향 백분위(0~100). 그 선수 시행을 모두 뺀 분포(R-11)
  percentile: number;
  side: Side;
  dir: 1 | -1;
  tier: Tier;
  withinSame: boolean | null;
  event: string | null;
  part: string;
  phase: string;
  evidence: MetricDef["evidence"];
  // 기준 분포(그 선수 제외) 중앙값
  median: number;
  // 이 지표 값이 있는 측정 선수 수(본인 포함, 연관 선별 표본)
  nAthletes: number;
  // 같은 선수 반복 기록 흔들림(REPORT F). 없으면 null
  sem: number | null;
  mdc95: number | null;
  // |값 − 중앙값| ≥ MDC95. MDC95가 없으면 null. false면 side는 늘 중간
  beyondNoise: boolean | null;
};

// 강점 · 약점으로 부르지 않는 지표의 사유. fail = 연관 선별 미통과, explain = 통과했지만 설명용(결과 바로 앞 단계), info = 후보 아님(기술만)
export type SwReference = { code: string; name: string; reason: "fail" | "explain" | "info" };

export type StrengthWeakness = {
  // 판정 대상: B 통과 · 후보 · 설명용 아님(cueMetrics) 중 이 시행에 값이 있는 지표. 백분위 높은 순
  items: SwItem[];
  // 이 시행에 값이 있지만 판정 대상이 아닌 지표("참고"로만)
  reference: SwReference[];
};

// 강점 · 약점 판정. 통과 지표만, 빠른 쪽 방향 기준, 그 선수 시행을 모두 뺀 분포
// 상위 · 하위 30% 안이어도 |값 − 중앙값| < MDC95면 중간(같은 선수 반복 기록 흔들림 안이라 시행마다 뒤집히는 라벨 차단)
export function strengthWeakness(data: CoachData, trialId: string, cut: number = SW_CUT): StrengthWeakness {
  const t = data.trials[trialId];
  if (!t) return { items: [], reference: [] };
  const cues = new Set(cueMetrics(data).map((m) => m.code));
  const items: SwItem[] = [];
  const reference: SwReference[] = [];
  for (const m of data.metrics) {
    const value = t.v[m.code];
    if (!Number.isFinite(value)) continue;
    if (!cues.has(m.code)) {
      reference.push({ code: m.code, name: m.name, reason: m.candidate && m.assoc?.pass ? "explain" : m.candidate ? "fail" : "info" });
      continue;
    }
    const a = m.assoc!;
    const xs = trialValues(data, m.code, t.athlete);
    const med = quantile(xs, 0.5);
    const raw = percentileOf(xs, value);
    if (!Number.isFinite(raw) || !Number.isFinite(med)) continue;
    const percentile = dirPercentile(raw, a.dir);
    const athletes = new Set<string>();
    for (const x of Object.values(data.trials)) if (Number.isFinite(x.v[m.code])) athletes.add(x.athlete);
    const c = data.consistency[m.code];
    const sem = c?.sem != null && Number.isFinite(c.sem) ? c.sem : null;
    const mdc95 = c?.mdc95 != null && Number.isFinite(c.mdc95) ? c.mdc95 : null;
    // 중앙값과의 차이가 MDC95보다 작으면 반복 오차와 가려내기 어려움. 이때 백분위와 상관없이 중간. MDC95 없으면 백분위 규칙만
    const beyondNoise = mdc95 === null ? null : Math.abs(value - med) >= mdc95;
    items.push({
      code: m.code,
      name: m.name,
      unit: m.unit,
      value,
      percentile,
      side: beyondNoise === false ? "mid" : sideOf(percentile, cut),
      dir: a.dir,
      tier: a.tier,
      withinSame: a.within ? a.within.same_sign : null,
      event: m.event,
      part: m.part,
      phase: m.phase,
      evidence: m.evidence,
      median: med,
      nAthletes: athletes.size,
      sem,
      mdc95,
      beyondNoise,
    });
  }
  items.sort((x, y) => y.percentile - x.percentile);
  return { items, reference };
}

// ---------- 타구 (타격) ----------

export type BattedResult = {
  // 타구 속도 ~ 배트 속도 기울기(mph/mph). 설명용. 화면 문구는 표본 수와 방향만(증가량 숫자 금지, R-10)
  evSlope: EvSlope;
};

// 타구 설명. 발사각 모델(la_model · la_model_mocap)은 화면에서 계수 부호(방향)만 씀(components/coach/model.ts launchInputs)
export function battedBall(data: CoachData): BattedResult | null {
  return data.batted ? { evSlope: data.batted.ev_slope } : null;
}

// ---------- 에너지 경로 (투구) ----------

export type EnergyItem = EnergyJoint & {
  value: number | null;
  fastMedian: number | null;
  percentile: number | null;
};

// 관절별 에너지(J/kg)와 빠른 쪽 중앙값 · 백분위. 타격 · 없는 시행이면 null
// cue: 자료 cue이면서 설명용(EXPLAIN_ONLY) 아님. 예전 자료가 설명용을 cue:true로 담아도 false
export function energyPath(
  data: CoachData,
  trialId: string,
  opts: { excludeAthlete?: string | null } = {},
): EnergyItem[] | null {
  const t = data.trials[trialId];
  if (!data.energy || !t) return null;
  const exclude = opts.excludeAthlete === undefined ? t.athlete : opts.excludeAthlete;
  return data.energy.joints.map((j) => {
    const v = t.v[j.code];
    const value = Number.isFinite(v) ? v : null;
    const fm = data.energy!.fast_median[j.code];
    return {
      ...j,
      cue: j.cue && !EXPLAIN_ONLY.includes(j.code),
      value,
      fastMedian: Number.isFinite(fm) ? fm : null,
      percentile: percentileFor(data, j.code, value, { excludeAthlete: exclude }),
    };
  });
}

// ---------- 비슷한 더 좋은 선수 ----------

export type PeerDiff = {
  code: string;
  name: string;
  unit: string;
  mine: number;
  theirs: number;
  diff: number;
  // 차이 / 시행 분포 SD. 크기 비교용
  z: number;
  evidence: MetricDef["evidence"];
};

// outcome = 상대 선수 평균 결과, mineOutcome = 이 선수 평균 결과(기준이 같은 숫자끼리 비교)
// diffs의 mine · theirs = 이 기록 · 상대 대표 기록(시행 값끼리)
export type PeerItem = Peer & { mineOutcome: number; diffs: PeerDiff[] };

// 비슷한 체격 · 동작이면서 선수 평균 결과가 더 높은 선수(최대 3명)와 통과 지표 차이 상위 3개
// 차이 크기(z)의 SD는 이 선수 시행을 뺀 분포(R-11). 설명용 지표(EXPLAIN_ONLY 등)는 점검 대상이 아니라 뺌
// 숫자 · 단위만 돌려줌. 문장은 화면(속도 단위 설정 따름)에서 만듦
export function peersFor(data: CoachData, trialId: string): PeerItem[] {
  const me = data.trials[trialId];
  if (!me) return [];
  const mineAll = Object.values(data.trials).filter((t) => t.athlete === me.athlete);
  const mineOutcome = mineAll.reduce((a, t) => a + t.outcome, 0) / mineAll.length;
  const pass = data.metrics.filter((m) => m.assoc?.pass && !explainOnly(data, m.code));
  const sd = new Map(pass.map((m) => [m.code, sampleSd(trialValues(data, m.code, me.athlete))]));
  return (data.peers[trialId] ?? [])
    .filter((p) => p.athlete !== me.athlete && p.outcome > mineOutcome)
    .slice(0, 3)
    .map((p) => {
      const them = data.trials[p.trial];
      const diffs: PeerDiff[] = [];
      for (const m of pass) {
        const a = me.v[m.code], b = them?.v[m.code];
        const s = sd.get(m.code)!;
        if (!Number.isFinite(a) || b === undefined || !Number.isFinite(b) || !(s > 0) || a === b) continue;
        const d = b - a;
        diffs.push({ code: m.code, name: m.name, unit: m.unit, mine: a, theirs: b, diff: d, z: d / s, evidence: m.evidence });
      }
      diffs.sort((x, y) => Math.abs(y.z) - Math.abs(x.z));
      return { trial: p.trial, athlete: p.athlete, outcome: p.outcome, dist: p.dist, mineOutcome, diffs: diffs.slice(0, 3) };
    });
}

// ---------- 영상 지표 ----------

// 영상 지표 값. pipeline/coach/analyze.py video()와 같은 정의(chain-ref 이벤트 기준 시각 ms)
// foot_to_hand_ms = −footMs, foot_to_pelvis45_ms = pelvisTurn − footMs
type Timing = { footMs: number | null; pelvisTurn: number | null };
const VIDEO_VALUE: Record<string, (t: Timing) => number | null> = {
  foot_to_hand_ms: (t) => (t.footMs === null ? null : -t.footMs),
  foot_to_pelvis45_ms: (t) => (t.footMs === null || t.pelvisTurn === null ? null : t.pelvisTurn - t.footMs),
};

const finiteOrNull = (v: number | null | undefined) => (v != null && Number.isFinite(v) ? v : null);

export type VideoCue = {
  code: string;
  name: string;
  unit: string;
  value: number;
  percentile: number;
  median: number;
  tier: Tier;
  dir: 1 | -1;
  withinSame: boolean | null;
  n: number;
  copy: { title: string; trend: string; current: string; tail: string };
};

// 영상 지표 문구. H 통과 지표만. 분포는 chain-ref 행 중 코칭 자료 시행(이벤트 검사 통과)만
// data는 통과 여부(video.metrics[].assoc) 확인용
export function videoCues(metrics: SessionMetrics, motion: MotionType, rows: RefRow[], data: CoachData): VideoCue[] {
  const mine: Timing = { footMs: finiteOrNull(metrics.footMs), pelvisTurn: finiteOrNull(metrics.turnMs?.pelvis) };
  const pre = `${motion}-`;
  const pool = rows.filter((r) => r.id.startsWith(pre) && data.trials[r.id]);
  const out: VideoCue[] = [];
  for (const vm of data.video.metrics) {
    const f = VIDEO_VALUE[vm.code];
    if (!vm.assoc.pass || !f) continue;
    const value = f(mine);
    if (value === null) continue;
    const ref = pool.flatMap((r) => {
      const x = f({ footMs: finiteOrNull(r.footMs), pelvisTurn: finiteOrNull(r.pelvisTurn) });
      return x === null ? [] : [{ x, athlete: data.trials[r.id].athlete }];
    });
    if (!ref.length) continue;
    const xs = ref.map((r) => r.x);
    const n = new Set(ref.map((r) => r.athlete)).size;
    const percentile = dirPercentile(percentileOf(xs, value), vm.assoc.dir);
    const p = Math.round(percentile);
    const rank = p < 50 ? `하위 ${Math.max(p, 1)}%` : `상위 ${Math.max(100 - p, 1)}%`;
    const o = data.outcome.name;
    const copy = {
      title: vm.name,
      trend:
        `${o}${subjectParticle(o)} 빠른 선수일수록 이 시간이 ${vm.assoc.dir > 0 ? "긴" : "짧은"} 경향이 있었어요 ` +
        `(측정 선수 ${n}명, 연관 ${vm.assoc.tier})`,
      current: `지금 ${formatValue(value, vm.unit)} · 측정 선수 중 빠른 쪽 방향 기준 ${rank}예요`,
      tail: TAIL,
    };
    for (const s of Object.values(copy)) assertNoBannedWords(s);
    out.push({
      code: vm.code,
      name: vm.name,
      unit: vm.unit,
      value,
      percentile,
      median: quantile(xs, 0.5),
      tier: vm.assoc.tier,
      dir: vm.assoc.dir,
      withinSame: vm.assoc.within ? vm.assoc.within.same_sign : null,
      n,
      copy,
    });
  }
  return out;
}
