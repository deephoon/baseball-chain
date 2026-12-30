// 코칭 화면 문구. 해요체, 인과 · 평가 표현 없음(lib/coach.ts 금지어로 시험: scripts/coachUi.test.ts)
// "약점"은 코스 기록 문구(COURSE)와 정의 줄을 함께 보이는 강점 · 약점 패널 문구(SW)에만 씀. 그 밖의 동작 지표는 "낮은 항목"
// 속도 값은 호출 쪽에서 단위 설정대로 바꾼 글자(formatSpeed)로 넘김

import { AXIS_EVENTS, type AxisIssue, type AxisMetric, type AxisResult } from "../../lib/axis";
import { EVENT_LABELS, type MotionType } from "../../lib/trial";
import { formatValue, hasBatchim, SW_DEFINITION_MARK, subjectParticle } from "../../lib/coach";
import { fixedNum } from "../../lib/units";
import { rankText } from "./model";

const subj = (w: string) => `${w}${subjectParticle(w)}`;
// 서술격 조사 고르기(이에요 · 예요)
const copula = (w: string) => `${w}${hasBatchim(w) ? "이에요" : "예요"}`;
// 수량 단위: 투구 구, 타격 스윙
const motionUnit = (m: MotionType) => (m === "pitch" ? "구" : "스윙");

// 95% 범위 부호. 0을 포함하면 0(방향 뚜렷하지 않음)
const slopeDir = (ci: [number, number]): -1 | 0 | 1 => (ci[0] > 0 ? 1 : ci[1] < 0 ? -1 : 0);
const slopePhrase = (d: -1 | 0 | 1) =>
  d === 0 ? "배트 속도와 타구 속도 사이에 뚜렷한 방향이 없었어요" : `배트 속도가 빠른 스윙에서 타구 속도가 ${d > 0 ? "빨랐어요" : "느렸어요"}`;

// 에너지 관절 이름 줄임: "뒤 고관절 에너지 생성(다리 최고점→착지)" → "뒤 고관절"
export const jointShort = (name: string) => name.replace(/\s*에너지.*$/, "").trim();

export const COPY = {
  panelTitle: "코칭 · 전체 보기",
  panelHint: (n: number) => `측정 선수 ${n}명과 비교해 봤어요. 지표별 위치와 구간 곡선은 위 동작 재생 옆 패널에 있고, 여기에는 전체 지표와 근거, 한계를 모았어요.`,
  assocBadge: "선수 사이 연관",

  // 상태
  loading: "코칭 자료를 불러오는 중...",
  errorTitle: "코칭 자료를 불러오지 못했어요",
  // 엔진 오류 글이 제목과 같으면 빼고 다음 행동만
  errorDetail: (msg: string) => `${msg && msg.replace(/\.$/, "") !== "코칭 자료를 불러오지 못했어요" ? `${msg} ` : ""}연결을 확인하고 다시 시도해 주세요.`,
  retry: "다시 시도",
  missingTitle: "이 기록은 코칭 비교 자료에 없어요",
  missingDetail: (motion: MotionType) =>
    `코칭 비교는 장면 순서 검사(${motion === "pitch" ? "다리 들기 · 앞발 착지 · 레이백 · 릴리스" : "앞발 착지 · 앞발 고정 · 임팩트"} 순서)를 통과한 측정 기록만 담고 있어요. ` +
    "이 기록은 검사에서 빠졌거나 측정 기록 목록에 없어요. 아래에는 측정 선수 전체의 기준값만 보여 드려요.",
  referenceTitle: "측정 선수 기준값",
  referenceHint: "통과 지표마다 측정 선수 중앙값과 빠른 쪽 상위 25% 선이에요. 내 값을 재 보면 어디쯤인지 비교할 수 있어요.",
  referenceCols: ["지표", "중앙값", "빠른 쪽 상위 25% 선", "빠른 쪽"] as const,
  dirWord: (dir: 1 | -1) => (dir > 0 ? "클수록" : "작을수록"),

  rankLine: (p: number) => `빠른 쪽 기준 ${rankText(p)}`,
  stripAxis: ["빠른 선수 경향 반대쪽", "중앙값", "빠른 쪽"] as const,
  tier: (t: string) => `연관 ${t}`,
  within: "같은 선수 안에서도 같은 방향",
  seeScene: (event: string) => `${event} 장면 보기`,
  noSceneEvent: "이 동작 단계는 앱에 장면 표시가 없어요",
  noSceneTime: "이 기록에 이 장면 시각이 없어요",

  // 결과가 만들어지는 과정 · 타격
  swingProcessTitle: "타구가 만들어지는 과정",
  swingProcessHint: "배트 속도와 타구 속도의 관계, 그리고 이 스윙의 어택 앵글 · 접촉 깊이와 발사각의 관계예요.",
  batSpeedLabel: "이 스윙 배트 속도",
  slopeTitle: "배트 속도와 타구 속도",
  // PREREG D "기술만": 연관 등급 없이 성격(설명용)과 표본만(R-10). 기울기 숫자는 REPORT.md에만
  slopeSample: (nAthletes: number, n: number) => `설명용 · 측정 선수 ${nAthletes}명 · 타격 기록 ${n}건`,
  // 방향만 말함. 스윙 단위 기울기 95% 범위가 0을 포함하면 "뚜렷한 방향 없음"(slopeDir). 여러 선수 스윙을 합친 값이라 "선수 사이"라 부르지 않음
  // 같은 선수 안 관계는 화면 문장에 쓰지 않고 근거와 한계 주의 문장(limitsSlope)에만
  slopeText: (e: { ci: [number, number] }) => `여러 선수의 스윙을 함께 놓고 보면 ${slopePhrase(slopeDir(e.ci))}.`,
  slopeNote: (ball: string) => `공 속도가 거의 같은 머신 공(약 ${ball})에서 잰 값이에요.`,
  laTitle: "어택 앵글과 발사각",
  // 이 스윙 입력값 이름. 계수 · 절편 · 예측 발사각은 증가량이라 화면에 안 냄(R-10, REPORT.md에만)
  laAttack: "어택 앵글",
  laDepth: "접촉 깊이",
  // 방향은 통과 모델의 어택 앵글 계수 부호. 통과 모델이 없으면 관계를 말하지 않음
  laDir: (dir: -1 | 0 | 1) =>
    dir === 0
      ? "발사각 모델이 사전 기준을 넘지 못해 어택 앵글과 발사각의 관계는 말하지 않아요."
      : `어택 앵글이 큰 스윙일수록 발사각${dir > 0 ? "도 컸어요" : "은 작았어요"}. 설명용이고 발사각 차이 중 작은 부분만 설명해요.`,
  // 통과 모델은 있는데 이 스윙에 그 모델의 접촉 깊이 값이 없을 때(모델 미통과와 구분)
  laNoInput: "이 스윙에는 발사각 모델에 쓰는 접촉 깊이 값이 없어 어택 앵글과 발사각의 관계는 말하지 않아요.",
  laFlat: "어택 앵글과 발사각 사이에 뚜렷한 방향이 없었어요.",
  laMissing: "이 스윙에는 어택 앵글 값이 없어요.",

  // 결과가 만들어지는 과정 · 투구
  pitchProcessTitle: "구속이 만들어지는 과정",
  pitchProcessHint: "다리에서 만든 에너지가 골반 → 몸통 → 어깨 → 팔꿈치로 넘어가는 흐름이에요. 값은 체중 1 kg당 에너지(J/kg)예요.",
  energyHeadline: (gen: { name: string; value: number } | null, link: number | null) => {
    const a = gen ? `에너지를 가장 많이 만든 관절은 ${copula(jointShort(gen.name))}(${formatValue(gen.value, "J/kg")}).` : "";
    const b = link !== null ? ` 몸통에서 던지는 어깨로는 ${formatValue(link, "J/kg")}이 넘어갔어요.` : "";
    return (a + b).trim() || "이 기록에는 에너지 경로 값이 없어요.";
  },
  kind: { generation: "생성", transfer: "전달", absorption: "흡수" } as const,
  kindLegend: "생성 = 관절 근육이 새로 만든 에너지 · 전달 = 관절을 거쳐 다음 마디로 넘어간 에너지 · 흡수 = 관절이 받아 낸 에너지",
  fastMedian: "빠른 투수 중앙값",
  // 빠른 투수 중앙값은 본인 시행도 든 집단 값(백분위 · 점검 순위와 기준이 다름). 눈금 툴팁에 함께 표시
  fastMedianNote: "본인 포함 집단 값, 참고 표시",
  fastRulePitch: (n: number, speed: string) => `빠른 투수 = 선수 평균 구속 상위 1/3 (${n}명, ${speed} 이상)`,
  percentile: (p: number) => `백분위 ${Math.round(p)}`,
  percentileLegend: "백분위는 측정 선수 값 중 이 값보다 작은 비율이에요(이 선수의 다른 기록 제외).",
  // 흐름도 관절 칸: 이 기록의 약점(강점 · 약점 패널 판정) 지표. "약점" 낱말 대신 정의 줄 괄호 속 이름
  cueBadge: "보완해 볼 부분",
  energyAssoc: "연관 지표",
  explainBadge: "설명용",
  // 설명용 카드 · 표 행 표본(R-10: 연관 등급 대신 성격 · 표본만)
  energySample: (nAthletes: number, n: number) => `설명용 · 측정 선수 ${nAthletes}명 · 투구 기록 ${n}건`,
  rowSample: (motion: MotionType, nAthletes: number, n: number) => `측정 선수 ${nAthletes}명 · ${motion === "pitch" ? "투구" : "타격"} 기록 ${n}건`,
  explainNote: "설명용 관절은 구속 바로 앞 단계이거나 빠른 투수와 차이가 뚜렷하지 않아 강점 · 보완해 볼 부분 판정에 넣지 않아요.",
  jointTable: (n: number) => `관절 ${n}개 값 표로 보기`,
  jointCols: ["관절", "종류", "이 투구", "빠른 투수 중앙값", "백분위", "구분"] as const,
  energyMissing: "이 기록에는 에너지 경로 값이 없어요.",
  stageNoValue: "값 없음",

  // 방향 막대 · 낮은 항목 · 일관성 빈 상태
  fastSide: "빠른 쪽",
  positiveTitle: "이 기록은 통과한 지표 모두 빠른 쪽에 있어요",
  positiveDetail: "통과 지표가 모두 측정 선수 중앙값보다 빠른 선수 경향 쪽이에요. 구간 곡선과 전체 지표에서 세부 위치를 볼 수 있어요.",
  noCueValues: "이 기록에는 통과 지표 값이 없어요",
  noCueValuesDetail: "기록에 값이 비어 있으면 비교하지 않아요. 전체 지표에서 값이 있는 지표를 볼 수 있어요.",

  // 탭
  tabsLabel: "코칭 자세히 보기",
  tabs: { score: "전체 지표", low: "낮은 항목 · 코스", repeat: "일관성", peers: "비슷한 선수" } as const,

  // 구간 곡선
  curveTitle: "구간 곡선",
  curveHint: "동작 단계마다 길이를 맞춘 곡선이에요. 그래프를 누르거나 화살표로 시점을 고르면 그 장면으로 이동해요.",
  channel: "채널",
  channelWindows: "통과 구간 있는 채널",
  channelOthers: "그 외 채널",
  legend: { trial: "이 기록", fast: "빠른 집단 평균 ± SD", all: "측정 선수 전체 ± SD", window: "통과 구간", now: "지금 장면" },
  fastRule: (outcome: string, n: number, speed: string) => `빠른 집단 = 선수 평균 ${outcome} 상위 1/3 (${n}명, ${speed} 이상)`,
  gap: (abs: string, higher: boolean) => `통과 구간에서 이 기록은 빠른 집단 평균보다 평균 ${abs} ${higher ? "높았어요" : "낮았어요"}.`,
  noWindow: "이 채널에는 통과 구간이 없어요. 띠는 참고로만 봐요.",
  showTable: "표로 보기",
  showChart: "그래프로 보기",
  curveCols: ["단계 · 위치", "이 기록", "빠른 집단 평균", "전체 평균", "통과 구간", "장면"] as const,
  yes: "예",
  seekHere: "이 시점 보기",
  chartAria: (name: string) => `${name} 곡선. 이 기록과 빠른 집단 · 측정 선수 전체 띠. 화살표로 시점을 고르고 Enter로 그 장면으로 이동해요.`,
  curveEmpty: "이 기록에서 그릴 수 있는 곡선이 없어요",
  curveEmptyDetail: "동작 파일에 동작 단계 시각이나 해당 열이 없으면 곡선을 만들지 않아요.",
  tipTrial: "이 기록",
  tipFast: "빠른 집단",
  tipAll: "전체",

  // 비슷한 선수
  peersTitle: (outcome: string) => `비슷한 체격 · 동작에서 선수 평균 ${subj(outcome)} 더 빠른 선수`,
  peersHint: "체격과 동작이 가까운 선수 중 선수 평균 결과가 더 높은 선수예요. 아래 지표는 이 기록과 그 선수의 최고 기록을 비교한 값이고, 차이가 큰 통과 지표 3개를 보여 줘요.",
  peerHead: (outcome: string) => `선수 평균 ${outcome}`,
  // 기준이 같은 숫자끼리: 결과는 선수 평균끼리, 지표는 기록끼리
  peerOutcome: (mine: string, theirs: string) => `내 평균 ${mine} → 상대 평균 ${theirs}`,
  peerPair: (mine: string, theirs: string) => `이 기록 ${mine} → 상대 기록 ${theirs}`,
  peerDist: (d: number) => `가까운 정도 ${fixedNum(d, 2)} · 작을수록 비슷`,
  peerDiff: (name: string, abs: string, bigger: boolean) => `${subj(name)} 이 기록보다 ${abs} ${bigger ? "컸어요" : "작았어요"}`,
  peerOpen: "이 선수 기록 열기",
  peerNo3d: "3D 없음",
  peerNo3dHint: "이 기록의 3D 파일은 앱에 들어 있지 않아요",
  peersEmpty: "비교할 만한 선수를 찾지 못했어요",
  peersEmptyDetail: "측정 선수 중 가장 빠른 쪽이면 더 빠른 비슷한 선수가 없을 수 있어요.",

  // 낮은 항목(동작)
  lowTitle: "측정 선수 대비 낮은 항목",
  lowHint: (k: number, n: number) => `통과 지표 ${n}개 중 ${k}개가 중앙값보다 빠른 선수 경향의 반대쪽에 있어요.`,

  // 일관성
  repeatTitle: "일관성",
  repeatHint: "같은 날 같은 선수가 다시 해도 값이 얼마나 비슷하게 나오는지예요. 이 범위보다 작은 차이는 같은 날 반복 오차와 가려내기 어려워요.",
  repeatLevels: ["기록마다 많이 달라져요", "기록마다 꽤 달라져요", "일정한 편이에요", "매우 일정해요"] as const,
  sameDay: (v: string) => `${v} 정도 차이는 같은 날 기록끼리도 흔히 생겨요`,
  mdc95: (v: string) => `${v}보다 큰 차이여야 같은 날 반복 오차와 가려낼 수 있어요`,
  fvsClear: (abs: string, bigger: boolean) => `같은 선수의 빠른 기록에서 ${abs} ${bigger ? "컸어요" : "작았어요"}`,
  fvsUnclear: "같은 선수의 빠른 · 느린 기록 차이는 뚜렷하지 않았어요",
  repeatNote: "일정한 정도는 같은 선수 기록끼리 닮은 정도(ICC)로 나눴어요. 같은 날 차이는 같은 선수 기록끼리의 표준편차(SEM)이고, 가려낼 수 있는 차이는 그 약 2.8배(MDC95)예요.",
  repeatNoCv: "이 지표는 같은 날 차이를 계산하지 않았어요",

  // 전체 지표
  scoreTitle: "전체 지표",
  scoreHint: (n: number) => `이 기록에 값이 있는 지표 ${n}개를 동작 단계별로 묶었어요. 위치는 이 선수의 다른 기록을 뺀 측정 선수 분포 기준이에요.`,
  scoreFilter: { pass: "통과 지표만", all: "모든 지표" },
  scoreCols: ["지표", "지금 값", "측정 선수 중 위치", "백분위", "근거", "연관"] as const,
  scorePass: (t: string) => `통과 · 연관 ${t}`,
  scoreFail: "뚜렷한 연관 없음",
  scoreRef: "참고",
  scoreLegend: "막대는 측정 선수 10~90%(옅게) · 25~75%(짙게), 세로 눈금은 중앙값, 점은 이 기록이에요. 범위 밖이라고 나쁘다는 뜻은 아니에요.",
  scoreEmpty: "통과 지표 중 이 기록에 값이 있는 지표가 없어요",

  // 근거와 한계
  limitsTitle: "근거와 한계",
  limits: (p: {
    motion: MotionType;
    outcome: string;
    nAthletes: number;
    nTrials: number;
    college: number | null;
    license: string;
    ball: string | null;
  }) => [
    `선수 사이 연관이에요. ${subj(p.outcome)} 빠른 선수일수록 어떤 값이 큰 경향이 있었다는 뜻이지, 한 선수가 그 값을 바꾸면 ${subj(p.outcome)} 그만큼 달라진다는 뜻이 아니에요. 같은 선수 안에서 본 연관은 선수 사이보다 훨씬 작았어요.`,
    `표본은 측정 선수 ${p.nAthletes}명 · ${copula(`${p.nTrials}${motionUnit(p.motion)}`)}.` +
      (p.college !== null ? ` 대학 선수가 ${p.college}%예요. ` : " ") +
      (p.motion === "pitch" ? "모두 직구라 변화구 · 실전 투구로 넓혀 말할 수 없어요." : `머신 공(약 ${p.ball ?? "59 mph"})만 있어 실전 투구로 넓혀 말할 수 없어요.`),
    "여러 지표를 함께 볼 때 우연을 거른 기준(BH q 0.10 이하)을 넘은 지표만 점검에 썼어요. 그래도 통과 지표 10개 중 1개쯤은 우연일 수 있어요.",
    "선수마다 측정한 날이 하루라 날마다 달라지는 정도는 몰라요. 일관성은 같은 날 기록끼리의 값이에요.",
    "결과 바로 앞 단계 지표(몸통 → 어깨 에너지, 리드 팔 위팔 각속도)는 설명용으로만 보여 주고 점검 순위에서 뺐어요.",
    `출처: ${p.license}. 비상업 용도로만 쓰고, 같은 조건으로 나누며, 출처를 밝혀야 해요.`,
  ],
  // 타격 전용: 같은 선수 안 기울기와 스윙 단위 기울기의 크기 비교를 말로만(숫자는 REPORT.md에만, R-01 · R-10)
  limitsSlope: (s: { slope: number; within: number }) =>
    s.within < s.slope
      ? "배트 속도와 타구 속도는 같은 선수 안에서 본 관계가 스윙 전체로 본 관계보다 약했어요. 스윙 전체로 본 관계에는 선수 사이 차이가 섞여 있다는 뜻이에요."
      : "배트 속도와 타구 속도는 같은 선수 안에서 본 관계가 스윙 전체로 본 관계보다 약하지 않았어요.",
} as const;

// 코스 기록 문구. "약점"은 여기서만 씀(동작 지표 문구 금지어 검사에서 제외)
export const COURSE = {
  title: "코스 약점",
  body: (motion: MotionType) =>
    motion === "swing"
      ? "자세 지표만으로 어느 코스에 약한지 맞힐 근거는 없어요. 측정 자료는 선수당 7스윙 안팎이라 코스를 13칸으로 나눠 볼 수 없어요. 코스별 약점 · 강점은 내 실제 기록으로 봐요."
      : "자세 지표만으로 어느 코스 제구가 흔들리는지 맞힐 근거는 없어요. 측정 자료는 직구 몇 구뿐이라 코스를 나눠 볼 수 없어요. 코스별 약점 · 강점은 내 실제 기록으로 봐요.",
  reportLink: "내 기록 약점 · 강점 지도 열기",
  zoneTitle: "HitTrax 존별 측정 선수 요약",
  zoneHint: "측정 선수 전체의 존별 중앙값이에요(머신 공). 이 선수의 코스 약점을 뜻하지 않아요. 5스윙 미만 존은 값을 숨기고, 20스윙 미만은 적음으로 표시해요.",
  zoneCols: ["존", "스윙", "타구 속도", "발사각", "어택 앵글"] as const,
  lowSample: "기록 부족",
  few: "적음",
} as const;

// 강점 · 약점 패널 문구(3D 옆 데이터 패널). "약점"은 정의 줄(definition, SW_DEFINITION_MARK로 시작)을 같은 패널에 보일 때만 씀(R-10)
// 시험: scripts/coachUi.test.ts(문구 금지어, swPanel 옵션) · scripts/coachRender.test.ts(패널 렌더)
export const SW = {
  title: "강점과 약점",
  definition: (cut: number) =>
    `${SW_DEFINITION_MARK}: 연관 기준을 통과한 지표를 빠른 선수 쪽 방향으로 줄 세워, 측정 선수 중 상위 ${cut}% 안이면 강점, 하위 ${cut}% 안이면 약점(보완해 볼 부분)이에요. 다만 측정 선수 중앙값과의 차이가 같은 선수의 반복 오차(MDC95)보다 작으면 중간으로 봐요. 백분위는 이 선수의 다른 기록을 뺀 분포예요.`,
  count: (s: number, w: number) => `강점 ${s}개 · 약점 ${w}개`,
  // 가장 두드러진 강점 · 약점 1~2문장
  topStrength: (name: string, p: number) => `가장 두드러진 강점은 ${name}, 빠른 쪽 ${rankText(p)}예요.`,
  topWeakness: (name: string, p: number) => `가장 두드러진 약점은 ${name}, 빠른 쪽 ${rankText(p)}예요.`,
  noneBoth: (cut: number) => `상위 · 하위 ${cut}% 안에 든 통과 지표가 없어요. 모두 중간 범위예요.`,
  noValues: "이 기록에는 강점 · 약점을 가를 통과 지표 값이 없어요.",
  strength: "강점",
  weakness: "약점",
  mid: "중간",
  midTitle: (n: number) => `중간 범위 통과 지표 ${n}개`,
  // 빠른 선수 쪽 방향 설명
  dirLine: (outcome: string, dir: 1 | -1) => `${subj(outcome)} 빠른 선수일수록 ${dir > 0 ? "큰" : "작은"} 편이에요.`,
  athletes: (n: number) => `측정 선수 ${n}명`,
  phase: (phase: string) => `동작 구간 · ${phase}`,
  // 반복 기록 흔들림 비교(강점 · 약점 카드는 늘 차이 ≥ MDC95). 판정은 원값, 표시 글자가 같으면 "같은 수준"
  noise: (gap: string, mdc: string) =>
    gap === mdc
      ? `중앙값과의 차이(${gap})가 같은 선수의 반복 오차(MDC95 ${mdc})와 같은 수준이에요.`
      : `중앙값과의 차이(${gap})가 같은 선수의 반복 오차(MDC95 ${mdc})보다 커요.`,
  // 중간 행 사유: 백분위로는 상위 · 하위 안이지만 차이가 MDC95보다 작음
  midNoise: "반복 오차(MDC95) 안이라 중간",
  sem: (v: string) => `같은 날 반복 기록끼리 보통 ${v} 정도 달라요.`,
  noNoise: "이 지표는 반복 오차를 계산하지 않았어요.",
  reference: (n: number) =>
    `연관 기준을 통과하지 못했거나 설명용 · 후보 밖인 지표 ${n}개는 강점 · 약점으로 부르지 않고, 아래 코칭의 전체 지표에서 참고로만 보여 드려요.`,
  tail: "선수 사이 비교예요. 바꾸면 얼마나 달라지는지는 알 수 없어요.",
  nowScene: "지금 장면",
} as const;

// 3D 옆 데이터 패널 탭 이름
export const SIDE = {
  label: "동작 데이터",
  tabs: { sw: "강점 · 약점", wave: "회전 속도", energy: "에너지 흐름", batted: "타구 과정", curve: "구간 곡선", metrics: "핵심 지표", axis: "골반 · 머리" },
} as const;

const axisFoot = (m: MotionType) => EVENT_LABELS[AXIS_EVENTS[m].foot];
const axisEnd = (m: MotionType) => EVENT_LABELS[AXIS_EVENTS[m].end];
const who = (m: MotionType) => (m === "pitch" ? "투수" : "타자");

// 골반선 · 머리 이동 문구(3D 안내선 칩 · 무대 숫자 · "골반 · 머리" 탭)
// 수평선은 재는 기준선으로만 말하고, 투수 머리는 좌우 이동으로만 부름. 연관 선별을 통과하지 못했거나 선별한 적이 없는 값이라 "참고"로만 씀(R-10)
export const AXIS = {
  guides: "3D 안내선",
  hipChip: "골반선",
  headChip: "머리 궤적",
  hipView: "골반",
  hipViewTitle: "골반 높이에서 봐서 수평 점선이 화면에서도 수평",
  hipFollowTitle: "골반 보기에서는 늘 선수를 따라가요",
  hipChipTitle: "양 고관절을 이은 실선과, 같은 방향의 수평 점선",
  headChipTitle: (m: MotionType) => `${axisFoot(m)} 때 머리 자리(고리)에서 ${axisEnd(m)}까지의 길과 지금 자리(점)`,
  hudTilt: "골반 기울기",
  hudHead: (m: MotionType) => (m === "pitch" ? "머리 좌우" : "머리 벗어남"),

  title: "골반선과 머리 위치",
  hint: "그래프를 누르거나 끌어서, 또는 화살표 키로 시점을 옮겨요.",
  tiltChart: "골반 기울기",
  headChart: (m: MotionType) => (m === "pitch" ? "머리 좌우 이동" : "시작 자리와 머리의 거리"),
  headBase: (m: MotionType) => `${axisFoot(m)} 때 머리 자리가 0이에요. 숫자는 ${axisFoot(m)}부터 ${axisEnd(m)}까지만 보여요.`,
  now: "지금",
  level: "수평",
  start: "시작 자리",
  peak: "가장 멀어진 순간",
  chartAria: (name: string) => `${name} 곡선. 화살표로 한 프레임, Shift와 화살표로 열 프레임씩 옮겨요.`,

  rowsTitle: "측정 선수와 비교한 위치",
  // nHead = 머리 값이 있는 선수 수(마커 없는 기록 때문에 n보다 적을 수 있음)
  rowsHint: (m: MotionType, n: number, nHead: number) =>
    `측정 ${who(m)} ${n}명${nHead < n ? `(머리는 ${nHead}명)` : ""}의 값이고, 이 선수의 기록은 모두 뺐어요. 막대는 10~90%(옅게)와 25~75%(짙게), 세로 눈금은 중앙값이에요. 범위 밖이라고 나쁘다는 뜻은 아니에요.`,
  noiseHint: "반복 오차(MDC95)는 같은 선수가 같은 날 되풀이해도 흔히 생기는 차이예요. 이보다 작은 차이는 동작 한 번으로 가려낼 수 없어요.",
  status: { in: "가운데 절반(25~75%)", edge: "10~90% 안", out: "10~90% 밖" },
  range: (med: string, lo: string, hi: string) => `중앙값 ${med} · 10~90% ${lo} ~ ${hi}`,
  noise: (gap: string, mdc: string, within: boolean) =>
    gap === mdc
      ? `중앙값과의 차이 ${gap}, 반복 오차(${mdc})와 같은 수준이에요.`
      : `중앙값과의 차이 ${gap}, 반복 오차(${mdc})${within ? " 안이에요" : "보다 커요"}.`,
  noValue: "측정 없음",

  loading: "측정 선수 기준표를 불러오는 중...",
  errorTitle: "측정 선수 기준표를 불러오지 못했어요",
  errorDetail: "이 기록의 곡선과 값은 그대로 볼 수 있어요. 연결을 확인하고 다시 시도해 주세요.",

  headOff: (a: Pick<AxisResult, "issue" | "headState">, m: MotionType) =>
    a.headState === "none"
      ? "이 기록에는 머리 마커가 없어 머리 이동을 계산하지 않았어요."
      : a.issue
        ? "기준 장면 시각이 맞지 않아 머리 이동을 계산하지 않았어요."
        : `${axisFoot(m)} 또는 ${axisEnd(m)} 순간에 머리 마커가 가려져 머리 이동을 계산하지 않았어요.`,
  headOffTitle: "머리 이동 · 측정 없음",
  eventsTitle: "기준 장면을 찾지 못했어요",
  eventsDetail: (issue: AxisIssue, m: MotionType) =>
    `${issue === "missing" ? "이 기록에는" : "이 기록은"} ${m === "pitch" ? "다리 들기 · 앞발 착지 · 레이백 · 릴리스" : "앞발 고정 · 임팩트"} ${
      issue === "missing" ? "시각 중 없는 것이 있어요." : m === "pitch" ? "순서가 맞지 않아요." : "사이 간격이 0~400 ms를 벗어나요."
    } 회전과 머리 이동, 측정 선수 비교는 빼고 골반 기울기 곡선만 보여 드려요.`,

  notesTitle: "읽는 법",
  // 카메라가 골반보다 높아, 골반선이 카메라 쪽이나 반대쪽으로 비스듬하면 수평 점선도 화면에서 기움
  noteLevel: "수평선은 기울기를 재는 기준이에요. 맞춰야 하는 목표는 아니에요. 기울기 장면 버튼을 누르면 골반 높이에서 보여 드려서 수평 점선이 화면에서도 수평이에요. 다른 각도로 돌리면 점선도 기울어 보여요. 어느 쪽이든 실선의 앞발 쪽 끝이 점선보다 위에 있으면 +예요.",
  // 기준표를 읽은 뒤에만 덧붙이는 숫자 문장(이 선수 제외 분포)
  noteLevelStat: (m: MotionType, med: string, lo: string, hi: string) => `측정 ${who(m)}의 ${axisEnd(m)} 때 기울기는 중앙값 ${med}, 10~90%는 ${lo} ~ ${hi}예요.`,
  noteHead: (m: MotionType) =>
    m === "pitch"
      ? "투수는 홈으로 나아가며 던져 머리도 크게 움직여요. 그래서 전체 거리 대신 좌우 이동을 곡선으로 보여 드려요."
      : `머리는 ${axisFoot(m)} 때 자리를 기준 위치로 두고, 거기서 얼마나 떨어졌는지 재요. 가장 멀어진 거리는 구간 전체에서, 나머지 머리 값은 ${axisEnd(m)} 때 잰 값이에요. 측정 타자도 이 구간에서 머리가 움직였어요.`,
  noteHeadStat: (m: MotionType, med: string) => `측정 ${who(m)}의 ${m === "pitch" ? "앞뒤 이동" : "가장 멀어진 거리"} 중앙값은 ${med}예요.`,
  noteReference: "이 탭의 값은 모두 참고예요. 연관 기준을 통과하지 못했거나 검사한 적이 없는 값이라 강점 · 보완점 판정에 넣지 않아요.",
  sign: (d: AxisMetric, m: MotionType) => (d.plus ? `+ = ${d.plus(m)}` : null),
} as const;
