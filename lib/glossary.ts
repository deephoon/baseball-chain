// 화면 문구 사전: 용어 토글팁(TERMS)과 빠른 가이드 용어 사전(GLOSSARY)
// 원문: docs/DESIGN_V3_SPEC.md 1.4 · 1.5 (시안 TERMS · GLOSSARY_ROWS). 설명은 합니다체 · 명사형으로 맞춤

// 근거 라벨: 실측(장비로 직접 잰 값) · 계산(실측 좌표로 구한 값) · 추정(영상 · 모델로 추론한 값)
export type Evidence = "실측" | "계산" | "추정";

export const TERMS = {
  chain: {
    title: "힘 전달 순서 (키네틱 체인)",
    en: "Kinematic Sequence",
    body: "하체(골반) → 상체(몸통) → 팔 → 손(배트) 순으로 차례로 최고 속도에 도달하며 힘을 전달하는 흐름입니다.",
  },
  sep: {
    title: "상·하체 분리각 (꼬임)",
    en: "Hip-Shoulder Separation",
    body: "앞발이 닿을 때 골반이 먼저 홈 쪽으로 열리고 상체(어깨)가 뒤에서 버티며 만들어지는 회전 각도 차이입니다. 핵심 지표 표의 값은 고관절선 · 어깨선으로 구한 앱 계산 값이고, 코칭의 '골반-어깨 분리(POI)'는 OBP가 계산한 값이므로 정의와 크기가 다릅니다.",
  },
  knee: {
    title: "착지 때 앞무릎 각도 (앞다리 버팀)",
    en: "Lead Knee Flexion / Blocking",
    body: "앞발 착지 순간 앞무릎이 펴진 정도입니다. 180°에 가까울수록 앞다리가 곧게 펴져 단단한 벽(블로킹)처럼 버티는 자세입니다.",
  },
  foot: {
    title: "앞발 착지 시점",
    en: "Foot Plant / Stride Contact",
    body: "내딛는 발이 마운드나 타석 지면에 완전히 닿는 순간입니다. 손 최고 속도(0 ms) 기준으로 얼마나 먼저 착지했는지 ms로 나타냅니다.",
  },
  attack: {
    title: "어택 앵글 (배트 진입각)",
    en: "Attack Angle",
    body: "임팩트 순간 배트 스위트 스폿이 공을 향해 들어가는 수직 각도입니다. 양수(+)는 살짝 올려 치는 궤적, 음수(-)는 내려 치는 궤적을 뜻합니다.",
  },
  grf: {
    title: "지면 반력 (체중 배수 · BW)",
    en: "Ground Reaction Force",
    body: "발이 땅을 밀고 버틸 때 지면이 몸으로 되돌려 주는 힘입니다. 선수 체중의 몇 배(BW)로 표기하며 힘판 장비로 실측합니다.",
  },
  tp: {
    title: "골반 → 몸통 간격",
    en: "Pelvis-to-Torso Peak Gap",
    body: "골반이 최고 회전 속도를 찍은 뒤 몸통이 최고 속도에 도달하기까지 걸린 시간(ms)입니다. 음수(-)면 상체가 골반보다 먼저 돌았다는 뜻입니다.",
  },
} as const;

export type TermKey = keyof typeof TERMS;

export type GlossaryGroup = "공통" | "투구" | "타격" | "지표";

export const GLOSSARY_GROUPS: { key: GlossaryGroup | "all"; label: string }[] = [
  { key: "all", label: "전체" },
  { key: "공통", label: "공통 역학" },
  { key: "투구", label: "투구" },
  { key: "타격", label: "타격" },
  { key: "지표", label: "데이터 · 판정" },
];

export const GLOSSARY: { group: GlossaryGroup; term: string; avoid: string; body: string; evidence: Evidence }[] = [
  { group: "공통", term: "힘 전달 순서", avoid: "키네틱 체인, 키네마틱 시퀀스", body: "골반 → 몸통 → 팔 → 손이 차례로 최고 속도에 도달하는 회전 순서입니다.", evidence: "계산" },
  { group: "공통", term: "상·하체 분리각 (꼬임)", avoid: "세퍼레이션, X-factor", body: "골반이 먼저 열리고 어깨가 버티며 벌어지는 회전 각도 차이입니다.", evidence: "계산" },
  { group: "공통", term: "앞발 착지", avoid: "풋 스트라이크, FC", body: "스트라이드 뒤 앞발이 땅에 닿아 하체 지지가 시작되는 순간입니다.", evidence: "실측" },
  { group: "공통", term: "앞다리 버팀 (앞무릎 각도)", avoid: "리드 니 블로킹, Knee Flexion", body: "앞발 착지 뒤 앞무릎이 무너지지 않고 버티며 상체로 힘을 넘기는 각도입니다.", evidence: "계산" },
  { group: "공통", term: "지면 반력", avoid: "GRF", body: "발이 땅을 밀고 버티는 반작용 힘으로, 선수 체중 배수(BW)로 표기합니다.", evidence: "실측" },
  { group: "투구", term: "우투 · 좌투", avoid: "오른손 · 왼손 (투구)", body: "공을 던지는 손 기준 분류입니다. 타격에서는 우타 · 좌타로 나눕니다.", evidence: "실측" },
  { group: "투구", term: "최대 레이백", avoid: "MER, 최대 외회전", body: "던지는 팔의 어깨가 가장 뒤로 젖혀져 탄성이 최대로 쌓인 순간입니다.", evidence: "계산" },
  { group: "투구", term: "릴리스", avoid: "볼 릴리스 포인트, BRP", body: "공이 투수의 손끝을 떠나는 순간으로, 재생과 회전 속도 그래프의 0 ms 기준입니다. 부위별 최고 속도 비교와 핵심 지표 표는 손 최고 속도가 0 ms입니다.", evidence: "실측" },
  { group: "타격", term: "타구 속도 · 배트 속도", avoid: "엑시트 벨로, EV, 배트 스피드", body: "임팩트 직후 공이 뻗어 나가는 속도와 배트 스위트 스폿의 회전 속도입니다.", evidence: "실측" },
  { group: "타격", term: "어택 앵글", avoid: "스윙 진입 각도(임의 번역)", body: "임팩트 때 배트가 공을 맞히며 올라가는 수직 각도(°)입니다.", evidence: "계산" },
  { group: "지표", term: "같은 구속대 비교군", avoid: "같은 집단, 코호트", body: "같은 리그에서 비슷한 구속(또는 타구 속도)을 기록한 측정 선수 묶음입니다.", evidence: "계산" },
  { group: "지표", term: "기준 범위 · 경계 · 범위 밖", avoid: "정상 · 비정상, 좋음 · 나쁨", body: "비교군 10~90% 분포에서 내 동작이 놓인 위치입니다. 좋고 나쁨은 따지지 않습니다.", evidence: "계산" },
];
