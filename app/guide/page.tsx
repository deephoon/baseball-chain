// 사용 안내(/guide): 목차 → 카드 · 그림 → 접기(<details>) · /method. 첫 화면(/)에는 투구 하나만 두고 설명은 여기 모음
// OBP 기준표(chain-ref + bat-ref) 기반 수치는 서버에서 계산

import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import ChainStrip from "@/components/ChainStrip";
import DataScreenMap from "@/components/guide/DataScreenMap";
import ElementMap from "@/components/guide/ElementMap";
import ScreenWalkthrough from "@/components/guide/ScreenWalkthrough";
import ViewerShowcase from "@/components/guide/ViewerShowcase";
import { GuideButton } from "@/components/HeaderUtils";
import { TermTip } from "@/components/overlays";
import RangeBar from "@/components/RangeBar";
import { Speed } from "@/components/Speed";
import { Badge, ButtonLink, CardLink, Container, EvidenceBadge, ORDER_LABELS, StatusMark, TableRegion } from "@/components/ui";
import type { Evidence } from "@/lib/glossary";
import { DEFAULT_TRIAL } from "@/lib/nav";
import { calcStats, chainFunnel, getPeerCohort, judgeRange, shortId, type ObpRow } from "@/lib/obp";
import { OBP } from "@/lib/obp-data";

export const metadata: Metadata = { title: "사용 안내 · Baseball Chain" };

const pct = (a: number, b: number) => Math.round((a / b) * 100);
const fmtCount = (n: number) => n.toLocaleString("ko-KR");

function chainOf(r: ObpRow) {
  return { pelvis: r.pelvis, torso: r.torso, arm: r.arm, tp: r.tp, at: r.at };
}

const TOC: { id: string; label: string }[] = [
  { id: "usage", label: "사용 방법" },
  { id: "tour", label: "추천 순서" },
  { id: "read", label: "숫자 읽는 법" },
  { id: "pages", label: "화면 안내" },
  { id: "modes", label: "3D 보기" },
  { id: "structure", label: "서비스 구조" },
  { id: "source", label: "데이터 출처" },
  { id: "data", label: "데이터와 화면" },
  { id: "elements", label: "요소별 데이터" },
  { id: "pro", label: "구단에서 쓰려면" },
  { id: "faq", label: "자주 묻는 질문" },
];

// 용어 풀이: /method 용어 사전과 정의 일치
const BEGINNER_TERMS: { term: string; desc: string }[] = [
  { term: "기록 (trial)", desc: "투구 1구 또는 타격 1스윙의 측정 기록입니다." },
  { term: "비교군", desc: "같은 리그에서 구속이 비슷한 측정 선수 묶음입니다." },
  { term: "백분위", desc: "측정 선수를 100명으로 볼 때 이 값보다 작은 선수의 수입니다." },
  { term: "기준 범위 (10~90%)", desc: "비교군에서 가운데 80%가 들어 있는 구간입니다." },
  { term: "부위", desc: "골반 · 몸통 · 위팔 · 아래팔 · 손처럼 동작을 나누어 보는 몸 부위입니다." },
  { term: "운동 사슬 (힘 전달 순서)", desc: "골반 → 몸통 → 팔 → 손 차례로 최고 속도에 이르는 흐름입니다." },
  { term: "상·하체 분리각", desc: "앞발이 착지할 때 골반 회전과 어깨 버팀 사이에 벌어지는 각도입니다." },
  { term: "어택 앵글", desc: "공을 맞힐 때 배트가 올라가는 각도입니다(+는 위, −는 아래)." },
  { term: "지면 반력 (GRF)", desc: "발이 지면을 밀 때 되돌아오는 반작용 힘입니다. 체중의 몇 배인지(BW)로 표시합니다." },
  { term: "MDC95", desc: "같은 선수를 같은 날 여러 번 측정할 때 생기는 차이의 폭입니다. 이보다 작은 차이는 반복 오차와 구분하기 어렵습니다." },
  { term: "기준표", desc: "기록 1건의 핵심 수치를 한 줄로 정리한 기준 데이터입니다." },
  { term: "OBP (OpenBiomechanics Project)", desc: "미국 Driveline이 연구용으로 공개한 야구 모션캡처 데이터입니다(비상업 · CC BY-NC-SA 4.0)." },
];

type OfficialFile = {
  name: string;
  evidence?: Evidence;
  tag?: string;
  plain: string;
  origin: string;
  role: string;
  screens: string;
};

function buildOfficialFiles(pitchCount: number, swingCount: number): OfficialFile[] {
  const counts = `저장소 표 · 투구 ${fmtCount(pitchCount)}줄 · 타격 ${fmtCount(swingCount)}줄`;
  return [
    {
      name: "landmarks",
      evidence: "실측",
      plain: "관절 · 손 · 배트 끝 3D 좌표 (초당 360회)",
      origin: "릴리스 zip · 투구 33 MB · 타격 66 MB",
      role: "기록 파일의 기본 좌표이며 3D 선수 움직임과 회전 순서 계산에 사용",
      screens: "3D 동작 비교, 기준표를 쓰는 분석 화면",
    },
    {
      name: "force_plate",
      evidence: "실측",
      plain: "앞발 · 뒷발 지면 반력 (체중 배수)",
      origin: "릴리스 zip · 투구 19 MB · 타격 36 MB",
      role: "기록 파일에 포함되며 반대인 축 부호를 일부 보정",
      screens: "3D 동작 비교의 지면 반력",
    },
    {
      name: "joint_angles",
      evidence: "계산",
      plain: "골반 회전 · 몸통 기울기 · 무릎 굽힘 각도",
      origin: "릴리스 zip · 투구 36 MB · 타격 66 MB",
      role: "주요 열은 기록 파일, 전체 열은 코칭 분석에 사용",
      screens: "3D 동작 비교 구간 곡선 · 강점 · 약점",
    },
    {
      name: "joint_velos",
      evidence: "계산",
      plain: "관절 각도 회전 속도",
      origin: "릴리스 zip · 투구 37 MB · 타격 89 MB",
      role: "주요 열은 기록 파일, 전체 열은 코칭 분석에 사용",
      screens: "3D 동작 비교 구간 곡선 · 강점 · 약점",
    },
    {
      name: "energy_flow",
      evidence: "계산",
      tag: "투구만",
      plain: "몸 부위 간 에너지 이동량",
      origin: "릴리스 zip · 투구 42 MB",
      role: "투구 기록 파일과 코칭 에너지 흐름 계산에 사용",
      screens: "3D 동작 비교(투구)",
    },
    {
      name: "c3d",
      evidence: "실측",
      plain: "카메라 원시 마커 (머리 · 어깨 · 골반 · 발 · 손)",
      origin: "릴리스 zip · 투구 185 MB · 타격 432 MB",
      role: "머리 · 손 · 발 방향 마커 28개를 추가하고 힘판 부호 검증에 사용",
      screens: "3D 동작 비교",
    },
    {
      name: "metadata.csv",
      tag: "기록",
      plain: "선수 정보: 나이, 키 · 몸무게, 리그, 투타, 배트 규격",
      origin: counts,
      role: "선수 목록 DB와 비교군(같은 리그 · 구속대) 기준을 만드는 데 사용",
      screens: "기록 찾기 필터, 3D 동작 비교의 비교군, 힘 전달 패턴",
    },
    {
      name: "poi_metrics.csv",
      evidence: "계산",
      plain: "기록별 공식 요약 지표: 구속, 최대 회전 속도, 배트 속도, 어택 앵글 등 (투구 81열 · 타격 127열)",
      origin: counts,
      role: "구속 · 던지는 손 · 배트 지표를 뽑고 코칭 결과 값으로 사용",
      screens: "홈, 기록 찾기, 3D 동작 비교의 강점 · 약점",
    },
    {
      name: "hittrax.csv",
      evidence: "실측",
      tag: "타격만",
      plain: "HitTrax 타구 추적: 발사각 · 비거리 · 접촉 위치",
      origin: "저장소 표 · 604줄",
      role: "타격 코칭의 타구 과정(발사각 · 접촉 깊이) 계산에 사용",
      screens: "3D 동작 비교(타격) 타구 과정",
    },
    {
      name: "data_dictionary.csv",
      plain: "열 정의 · 단위 설명서",
      origin: "저장소 표",
      role: "화면에 표시하지 않으며 열 정의와 단위 확인에만 사용",
      screens: "없음",
    },
  ];
}

const CLUB_SOURCES: { title: string; body: string; tags: string[] }[] = [
  {
    title: "경기장 · 불펜 카메라",
    body: "고속 카메라 여러 대로 마커 없이 관절 위치를 추정합니다(마커리스). 경기와 불펜 투구를 자동으로 모읍니다.",
    tags: ["예: KinaTrax, Hawk-Eye", "매 투구 자동 수집", "실험실 대비 정밀도 차이"],
  },
  {
    title: "바이오메카닉스 실험실",
    body: "반사 마커 카메라와 바닥 힘판으로 측정합니다. 이 서비스의 OBP 데이터와 같은 방식입니다.",
    tags: ["반사 마커 촬영 + 바닥 힘판", "시즌 전 · 후 정밀 평가"],
  },
  {
    title: "공 · 타구 추적 장비",
    body: "레이더 · 카메라로 구속, 회전수, 타구 속도, 발사각을 측정해 동작 결과를 숫자로 남깁니다.",
    tags: ["예: TrackMan, Rapsodo, Hawk-Eye", "투구 · 타구 결과 측정"],
  },
  {
    title: "센서 · 훈련장 영상",
    body: "배트 센서, 훈련장 고속 카메라, 스마트폰 영상으로 일상 훈련을 점검할 때 씁니다.",
    tags: ["예: Blast 배트 센서", "일상 훈련 점검"],
  },
];

const CLUB_DIFF: { item: string; now: string; club: string }[] = [
  {
    item: "비교 기준",
    now: "공개 측정 선수 198명",
    club: "구단 · 리그 소속 선수를 기준으로 둡니다. OBP 이용 조건상 프로 구단 직원은 쓸 수 없어 자체 데이터로 바꿉니다.",
  },
  {
    item: "측정 방식",
    now: "실험실 마커 한 가지",
    club: "마커리스 · 마커 · 영상을 함께 씁니다. 방식마다 각도 오차가 달라 기준표를 따로 관리합니다.",
  },
  {
    item: "갱신 주기",
    now: "개발 PC 수동 정리",
    club: "경기와 훈련 뒤 매일 자동으로 모읍니다. 새 기록이 들어오면 기준표와 코칭 자료를 다시 계산합니다.",
  },
  {
    item: "경기 결과 연결",
    now: "직구 구속, 머신 공 타구",
    club: "실전 경기의 구종 · 결과 · 상황을 투구마다 묶어 구종별 · 코스별 분석으로 넓힙니다.",
  },
  {
    item: "접근 권한",
    now: "측정 데이터 공개",
    club: "로그인해야 볼 수 있습니다. 선수는 본인 기록, 코치는 담당 선수, 분석팀은 전체를 보며 건강 정보는 따로 분리합니다.",
  },
  {
    item: "개인 추이",
    now: "선수당 기록 몇 건뿐",
    club: "같은 선수의 주간 · 시즌 변화를 추적합니다. 반복 오차(일관성)보다 큰 차이만 변화로 표시합니다.",
  },
];

export default function GuidePage() {
  const pitchCount = OBP.pitch.length;
  const swingCount = OBP.swing.length;
  const total = pitchCount + swingCount;
  const pitchFunnel = chainFunnel(OBP.pitch);
  const swingFunnel = chainFunnel(OBP.swing);
  const pitchCollege = OBP.pitch.filter((r) => r.level === "college").length;
  const swingCollege = OBP.swing.filter((r) => r.level === "college").length;
  const officialFiles = buildOfficialFiles(pitchCount, swingCount);

  // 대표 투구와 같은 리그 · 같은 10 km/h 비교군
  const sample = OBP.pitch.find((r) => r.id === DEFAULT_TRIAL) ?? OBP.pitch[0];
  const cohort = getPeerCohort(sample, OBP.pitch);
  const kneeStats = calcStats(cohort.peers.map((r) => r.kneeFoot));
  const kneeStatus = judgeRange(sample.kneeFoot, kneeStats);
  const reversed = [...cohort.peers].filter((r) => !r.inOrder).sort((a, b) => a.tp - b.tp)[0];

  return (
    <main>
      <Container className="flex flex-col gap-10 pb-20 pt-7 max-tablet:gap-8">
        <header className="flex max-w-[720px] flex-col gap-3 pt-6">
          <h1 className="text-h1 text-ink">사용 안내</h1>
          <p className="text-[15px] leading-relaxed text-ink-2">
            측정 선수 198명의 투구 · 스윙 {fmtCount(total)}건을 읽는 방법입니다. 처음이라면 사용 방법과 숫자 읽는 법부터 보시면 됩니다.
          </p>
          <p className="text-sup text-ink-3">기준일 {OBP.built}</p>
        </header>

        {/* 페이지 내 목차: 넓은 화면 헤더 하단 고정, 좁은 화면 가로 스크롤 */}
        <nav
          aria-label="페이지 목차"
          className="-mx-2.5 bg-canvas py-2 desktop:sticky desktop:top-[58px] desktop:z-30"
        >
          <div className="flex items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {TOC.map((item) => (
              <a
                key={item.id}
                href={`#${item.id}`}
                className="inline-flex h-8 shrink-0 items-center rounded-el px-2.5 text-[13px] font-medium whitespace-nowrap text-ink-2 transition-colors duration-150 ease-out hover:bg-raised hover:text-ink"
              >
                {item.label}
              </a>
            ))}
          </div>
        </nav>

        {/* 1. 사용 방법 + 빠른 바로가기 */}
        <section id="usage" className="flex scroll-mt-28 flex-col gap-4" aria-labelledby="usage-title">
          <SectionTitle id="usage-title" title="사용 방법" />
          <div className="grid grid-cols-3 gap-4 max-desktop:grid-cols-1">
            <CardLink href={`/trial/${sample.id}`} className="group gap-3">
              <span className="flex flex-wrap items-center justify-between gap-2">
                <Badge tone="brand">선수 · 투수 / 타자</Badge>
                <span className="text-sup text-ink-3">불펜 · 타격 훈련 직후</span>
              </span>
              <h3 className="text-h3 text-ink">구속대 기준 비교</h3>
              <Steps
                items={[
                  <>
                    대표 투구(<Speed kmh={sample.kmh} />)의 3D 동작을 재생합니다.
                  </>,
                  "오른쪽 ‘강점 · 약점’ 탭에서 강한 부분과 보완해 볼 부분을 확인합니다.",
                  "‘장면 보기’를 누르면 3D 화면이 그 시점으로 이동합니다.",
                  `‘핵심 지표 위치’에서 비교군 ${cohort.peers.length}건의 기준 범위(10~90%)와 비교합니다.`,
                ]}
              />
              <Tags items={["비교군 대조", "3D 동작 재생", "장면 이동"]} />
              <Go>대표 투구 열기</Go>
            </CardLink>

            <CardLink href="/explore" className="group gap-3">
              <span className="flex flex-wrap items-center justify-between gap-2">
                <Badge>코치 · 감독 / 파트 코치</Badge>
                <span className="text-sup text-ink-3">선수 피드백 · 패턴 점검</span>
              </span>
              <h3 className="text-h3 text-ink">순서 어긋남 1:1 비교</h3>
              <Steps
                items={[
                  "기록 찾기에서 리그 · 던지는 손 · 구속대 필터를 고릅니다.",
                  "‘어긋난 기록만’을 켜서 회전 순서가 뒤바뀐 동작만 추립니다.",
                  "기록 2건을 고른 뒤 ‘1:1 비교 열기 →’를 누릅니다.",
                  "두 동작의 3D 자세와 회전 순서를 나란히 비교합니다.",
                ]}
              />
              <Tags items={["선수당 1건", "1:1 비교", "히트맵 이동"]} />
              <Go>기록 찾기 열기</Go>
            </CardLink>

            <CardLink href="/analyze" className="group gap-3">
              <span className="flex flex-wrap items-center justify-between gap-2">
                <Badge>야구팬 · 동호인 / 사회인야구</Badge>
                <span className="text-sup text-ink-3">경기 관전 · 취미 연습</span>
              </span>
              <h3 className="text-h3 text-ink">용어 익히기 · 내 기록</h3>
              <Steps
                items={[
                  "용어 옆 ? 버튼을 눌러 역학 용어 풀이를 확인합니다.",
                  "오른쪽 위 km/h · mph 버튼으로 속도 단위를 바꿉니다.",
                  "빠른 기록에서 코스와 결과를 입력해 9분할 존에 쌓아 둡니다.",
                  "영상 분석(시험 버전)에서 측면 영상 1개로 타이밍을 참고합니다.",
                ]}
              />
              <Tags items={["용어 풀이", "km/h ↔ mph", "9분할 존 기록"]} />
              <Go>영상 분석 · 기록 열기</Go>
            </CardLink>
          </div>

          {/* 화면 빠른 바로가기 */}
          <div className="grid grid-cols-4 gap-3 max-desktop:grid-cols-2 max-tablet:grid-cols-1" aria-label="빠른 바로가기">
            {[
              { t: "기록 찾기", d: `기록 ${fmtCount(total)}건 필터 · 정렬`, href: "/explore" },
              { t: "3D 동작 비교", d: "3D 재생 · 1:1 비교", href: `/trial/${sample.id}` },
              { t: "힘 전달 패턴", d: "단계 통과율 · 리그별 히트맵", href: "/patterns" },
              { t: "영상 분석 · 기록", d: "영상 분석(시험 버전) · 9분할 존 기록", href: "/analyze" },
            ].map((s) => (
              <CardLink key={s.href} href={s.href} pad="sm" className="group gap-1">
                <span className="flex items-center justify-between text-h4 text-ink">
                  {s.t}
                  <Arrow />
                </span>
                <span className="text-sup text-ink-3">{s.d}</span>
              </CardLink>
            ))}
          </div>
        </section>

        {/* 2. 추천 순서 */}
        <section id="tour" className="flex scroll-mt-28 flex-col gap-4" aria-labelledby="tour-title">
          <SectionTitle id="tour-title" title="추천 순서" />
          <ol className="grid grid-cols-3 gap-3 max-desktop:grid-cols-2 max-tablet:grid-cols-1">
            {[
              { n: "1", title: "사용 방법 확인", body: "역할에 맞는 시작 화면을 고릅니다.", href: "#usage" },
              { n: "2", title: "대표 투구 열기", body: "3D 동작을 재생하고 ‘강점 · 약점’ 탭을 확인합니다.", href: `/trial/${sample.id}` },
              { n: "3", title: "힘 전달 모드", body: "3D 위쪽 버튼으로 몸 부위별 에너지 이동을 확인합니다.", href: `/trial/${sample.id}` },
              { n: "4", title: "1:1 비교", body: "순서가 어긋난 기록과 순서대로인 기록을 나란히 비교합니다.", href: "/explore?br=1" },
              { n: "5", title: "힘 전달 패턴", body: "리그 · 구속대별로 순서가 어긋나는 구간을 확인합니다.", href: "/patterns" },
              { n: "6", title: "내 기록 쌓기", body: "빠른 기록을 입력하고 영상 분석을 참고합니다.", href: "/report" },
            ].map((step) => (
              <li key={step.n}>
                {step.href.startsWith("#") ? (
                  <a href={step.href} className="card card-sm card-interactive flex h-full flex-col gap-2">
                    <span className="flex size-6 items-center justify-center rounded-full bg-raised text-[12px] font-medium text-ink">
                      {step.n}
                    </span>
                    <strong className="text-h4 text-ink">{step.title}</strong>
                    <span className="text-[13px] leading-relaxed text-ink-2">{step.body}</span>
                  </a>
                ) : (
                  <CardLink href={step.href} pad="sm" className="group h-full gap-2">
                    <span className="flex items-center justify-between">
                      <span className="flex size-6 items-center justify-center rounded-full bg-raised text-[12px] font-medium text-ink">
                        {step.n}
                      </span>
                      <Arrow />
                    </span>
                    <strong className="text-h4 text-ink">{step.title}</strong>
                    <span className="text-[13px] leading-relaxed text-ink-2">{step.body}</span>
                  </CardLink>
                )}
              </li>
            ))}
          </ol>
        </section>

        {/* 3. 숫자 읽는 법 (실데이터 live 예시 + 용어 풀이) */}
        <section id="read" className="flex scroll-mt-28 flex-col gap-4" aria-labelledby="read-title">
          <SectionTitle
            id="read-title"
            title="숫자 읽는 법"
            sub={`대표 투구 #${shortId(sample.id)}와 전체 측정 기록으로 만든 예시입니다.`}
          />

          <div className="grid grid-cols-2 gap-4 max-desktop:grid-cols-1">
            {/* 근거 라벨 */}
            <article className="card card-p flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-h3 text-ink">근거 라벨</h3>
                <GuideButton className="btn btn-g btn-sm">용어 사전 · 단축키 →</GuideButton>
              </div>
              <p className="text-[13.5px] leading-relaxed text-ink-2">모든 수치 옆에 값을 구한 방식을 표시합니다.</p>
              <ul className="flex flex-col gap-2 text-[13.5px] text-ink-2">
                <li className="card-inset flex items-center gap-3 px-3 py-2">
                  <EvidenceBadge kind="실측" />
                  <span>장비로 직접 잰 값 — 구속, 타구 속도, 배트 속도, 지면 반력</span>
                </li>
                <li className="card-inset flex items-center gap-3 px-3 py-2">
                  <EvidenceBadge kind="계산" />
                  <span>측정 좌표로 계산한 값 — 관절 각도, 회전 순서, 백분위(100명 중 위치)</span>
                </li>
                <li className="card-inset flex items-center gap-3 px-3 py-2">
                  <EvidenceBadge kind="추정" />
                  <span>근사하거나 모델로 추정한 값 — 부위별 운동 에너지, 영상 분석 결과</span>
                </li>
              </ul>
            </article>

            {/* 기준 범위 막대 */}
            <article className="card card-p flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-h3 text-ink">기준 범위 막대</h3>
                <ButtonLink href={`/trial/${sample.id}`} variant="ghost" size="sm">
                  비교 화면 열기 →
                </ButtonLink>
              </div>
              <p className="text-[13.5px] leading-relaxed text-ink-2">
                비교군(같은 리그 · 비슷한 구속의 선수 묶음) 안에서의 위치를 보여 줍니다. 145.5 km/h 대학 투수는 140~150 km/h 대학 투수 기준 범위(10~90%, 가운데 80%)와 비교합니다.
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <StatusMark status="in" />
                <StatusMark status="edge" />
                <StatusMark status="out" />
              </div>
              <div className="card-inset flex flex-col gap-2 px-3.5 py-3">
                <div className="flex flex-wrap items-center gap-1.5 text-sup text-ink-3">
                  <EvidenceBadge kind="계산" />
                  <TermTip term="knee">착지 때 앞무릎 각도</TermTip>
                  <span className="font-mono font-semibold text-ink">{sample.kneeFoot?.toFixed(1)}°</span>
                  {kneeStats && (
                    <span className="font-mono">
                      (비교군 10~90%: {kneeStats.p10.toFixed(1)}~{kneeStats.p90.toFixed(1)}°)
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-3 [&_svg]:h-auto [&_svg]:max-w-full">
                  <RangeBar value={sample.kneeFoot} stats={kneeStats} width={220} format={(v) => `${v.toFixed(1)}°`} />
                  {kneeStatus && <StatusMark status={kneeStatus} />}
                </div>
              </div>
              <p className="text-sup text-ink-3">
                회색 막대는 기준 범위(10~90%), 세로 선은 중앙값, 점은 이 기록입니다. 범위 밖은 흔하지 않은 값이라는 뜻입니다.
              </p>
            </article>

            {/* 힘 전달 순서 */}
            <article className="card card-p flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-h3 text-ink">
                  <TermTip term="chain">힘 전달 순서</TermTip>
                </h3>
                <ButtonLink href="/explore" variant="ghost" size="sm">
                  기록 찾기 →
                </ButtonLink>
              </div>
              <p className="text-[13.5px] leading-relaxed text-ink-2">
                손이 최고 속도에 이른 시점을 0 ms로 두고 골반 · 몸통 · 팔의 최고 속도 시점을 표시합니다. 뒤 부위가 앞 부위보다 먼저 최고 속도에 이르면 ‘순서 어긋남’입니다.
              </p>
              <div className="flex flex-wrap items-center gap-1.5" aria-label="골반, 몸통, 팔, 손 순서">
                {[
                  { label: "골반", bg: "var(--seg-pelvis)" },
                  { label: "몸통", bg: "var(--seg-torso)" },
                  { label: "팔", bg: "var(--seg-upper-arm)" },
                  { label: "손", bg: "var(--seg-forearm)" },
                ].map((seg, i) => (
                  <span key={seg.label} className="inline-flex items-center gap-1.5">
                    {i > 0 && (
                      <span className="text-sup text-ink-3" aria-hidden="true">
                        →
                      </span>
                    )}
                    <span className="rounded-inner px-2.5 py-0.5 text-[12px] font-bold text-on-brand" style={{ background: seg.bg }}>
                      {seg.label}
                    </span>
                  </span>
                ))}
              </div>
              <div className="card-inset flex flex-col gap-2 px-3.5 py-3">
                <span className="flex items-center gap-1.5 text-sup text-ink-3">
                  <EvidenceBadge kind="계산" /> 부위별 최고 속도 시점 예시
                </span>
                <Example id={sample.id} mark={<StatusMark status="in" labels={ORDER_LABELS} />}>
                  <ChainStrip chain={chainOf(sample)} inOrder={sample.inOrder} motion="pitch" />
                </Example>
                {reversed && (
                  <Example id={reversed.id} mark={<StatusMark status="out" labels={ORDER_LABELS} />}>
                    <ChainStrip chain={chainOf(reversed)} inOrder={reversed.inOrder} motion="pitch" />
                  </Example>
                )}
              </div>
            </article>

            {/* 정상 연쇄 비율 */}
            <article className="card card-p flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-h3 text-ink">순서 일치율</h3>
                <ButtonLink href="/patterns" variant="ghost" size="sm">
                  힘 전달 패턴 →
                </ButtonLink>
              </div>
              <p className="text-[13.5px] leading-relaxed text-ink-2">
                골반 → 몸통 → 팔 순서를 지킨 기록 비율입니다. 두 부위가 같은 시점(0 ms 차이)이면 순서대로 집계합니다.
              </p>
              <div className="card-inset flex flex-col gap-2.5 px-3.5 py-3">
                <span className="flex items-center gap-1.5 text-sup text-ink-3">
                  <EvidenceBadge kind="계산" /> 측정 기록 {fmtCount(total)}건 집계
                </span>
                <FunnelBar label="투구" count={pitchFunnel.stage3} total={pitchFunnel.total} unit="구" />
                <FunnelBar label="타격" count={swingFunnel.stage3} total={swingFunnel.total} unit="스윙" />
              </div>
              <details className="card-inset group">
                <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-sup font-semibold text-ink-3 transition-colors duration-150 hover:text-ink [&::-webkit-details-marker]:hidden">
                  <span>백분위 계산 기준</span>
                  <span className="transition-transform duration-150 ease-out group-open:rotate-180" aria-hidden="true">
                    ▾
                  </span>
                </summary>
                <p className="border-t border-line px-3 py-2.5 text-sup leading-relaxed text-ink-2">
                  백분위는 전체 측정 선수 가운데 이 값보다 낮은 기록의 비율입니다. 옆 패널 ‘강점 · 약점’ 탭과 ‘코칭 · 전체 보기’는 해당 선수의 기록을 뺀 분포로 계산합니다.
                </p>
              </details>
            </article>
          </div>

          {/* 용어 풀이 12개 */}
          <details className="card group">
            <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-[14px] font-semibold text-ink [&::-webkit-details-marker]:hidden">
              <span className="flex flex-wrap items-center gap-2">
                <span>용어 풀이</span>
                <Badge>{BEGINNER_TERMS.length}개</Badge>
              </span>
              <span className="inline-flex shrink-0 items-center gap-1.5 text-sup font-medium text-ink-3">
                <span className="group-open:hidden">펼치기</span>
                <span className="hidden group-open:inline">접기</span>
                <span className="transition-transform duration-150 ease-out group-open:rotate-180" aria-hidden="true">
                  ▾
                </span>
              </span>
            </summary>
            <div className="border-t border-line p-4">
              <dl className="grid grid-cols-2 gap-2.5 max-desktop:grid-cols-1">
                {BEGINNER_TERMS.map((item) => (
                  <div key={item.term} className="card-inset flex flex-col gap-1 px-3.5 py-2.5">
                    <dt className="text-h4 text-ink">{item.term}</dt>
                    <dd className="text-[13px] leading-relaxed text-ink-2">{item.desc}</dd>
                  </div>
                ))}
              </dl>
              <p className="mt-3 text-sup text-ink-3">
                기술 용어(POI · C3D · RLS · BH-FDR):{" "}
                <Link href="/method#gloss" className="link">
                  기술 문서 용어 사전
                </Link>
              </p>
            </div>
          </details>
        </section>

        {/* 4. 화면 안내 (번호 핀 스크린샷 가이드) */}
        <section id="pages" className="flex scroll-mt-28 flex-col gap-4" aria-labelledby="pages-title">
          <SectionTitle
            id="pages-title"
            title="화면 안내"
            sub="번호나 설명을 누르면 화면에서 그 위치가 강조됩니다."
          />
          <ScreenWalkthrough />
        </section>

        {/* 5. 3D 보기와 옆 패널 */}
        <section id="modes" className="flex scroll-mt-28 flex-col gap-5" aria-labelledby="modes-title">
          <SectionTitle
            id="modes-title"
            title="3D 보기와 옆 패널"
            sub="3D 동작 비교 화면의 선수를 여러 보기 모드와 옆 패널 탭으로 살펴봅니다."
          />

          {/* 3D 선수 모형 (Blender 제작) */}
          <div id="models" className="flex scroll-mt-28 flex-col gap-3">
            <div className="min-w-0">
              <h3 className="text-h3 text-ink">3D 선수 모형</h3>
              <p className="mt-1 text-[13.5px] leading-relaxed text-ink-2">
                3D 선수는 Blender(3D 그래픽 제작 프로그램)로 만든 모형입니다. 움직임은 실험실에서 측정한 관절 좌표를 따릅니다.
              </p>
            </div>

            {/* 두 그림 비율이 달라 761px 이상에서 틀을 16:10으로 고정. 그림은 틀 안에 맞춤 */}
            <div className="grid grid-cols-2 gap-4 max-tablet:grid-cols-1">
              <figure className="card flex flex-col overflow-hidden">
                <div className="relative bg-[#3d3d3d] tablet:aspect-[16/10]">
                  <Image
                    src="/guide/model-blender.jpg"
                    alt="Blender 편집 화면의 심플 모형 두 명: 왼쪽 투수(던지는 팔 주황색), 오른쪽 타자(배트 주황색)"
                    width={1600}
                    height={945}
                    sizes="(max-width: 760px) 100vw, 48vw"
                    className="block h-auto w-full tablet:absolute tablet:inset-0 tablet:h-full tablet:object-contain"
                  />
                </div>
                <figcaption className="flex flex-1 flex-col gap-1.5 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <strong className="text-h4 text-ink">심플 모형</strong>
                    <Badge>Blender 편집 화면</Badge>
                  </div>
                  <p className="text-[13px] leading-relaxed text-ink-2">
                    관절 구조가 또렷하게 보이는 마네킹 형태입니다. 기본 동작 보기에서는 투수의 던지는 팔과 타자의 배트를 주황색으로 구분합니다. 위 그림은 Blender 편집 화면입니다.
                  </p>
                </figcaption>
              </figure>

              <figure className="card flex flex-col overflow-hidden">
                <div className="relative bg-[#3d3d3d] tablet:aspect-[16/10]">
                  <Image
                    src="/guide/model-uniform.jpg"
                    alt="팔을 벌린 기본 자세의 유니폼 모형: 모자, 유니폼 상의, 벨트, 바지, 스타킹, 신발, 글러브"
                    width={1000}
                    height={900}
                    sizes="(max-width: 760px) 100vw, 48vw"
                    className="block h-auto w-full tablet:absolute tablet:inset-0 tablet:h-full tablet:object-contain"
                  />
                </div>
                <figcaption className="flex flex-1 flex-col gap-1.5 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <strong className="text-h4 text-ink">유니폼 모형</strong>
                    <Badge>기본 자세</Badge>
                  </div>
                  <p className="text-[13px] leading-relaxed text-ink-2">
                    모자 · 유니폼 · 글러브를 갖춘 선수 형태입니다. 공개 인체 모델 MakeHuman(CC0)의 기본 몸에 Blender로 유니폼과 장비를 입혔습니다.
                  </p>
                </figcaption>
              </figure>
            </div>

            <p className="text-sup text-ink-3">
              3D 동작 비교 화면 아래쪽 ‘심플 · 유니폼’ 버튼으로 바꿉니다.
            </p>

            <details className="card group">
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 py-2.5 text-[13.5px] font-semibold text-ink-2 transition-colors duration-150 hover:text-ink [&::-webkit-details-marker]:hidden">
                <span>3D 모형 제작 파일 · 대체 표시</span>
                <span className="inline-flex shrink-0 items-center gap-1.5 text-sup font-medium text-ink-3">
                  <span className="group-open:hidden">펼치기</span>
                  <span className="hidden group-open:inline">접기</span>
                  <span className="transition-transform duration-150 ease-out group-open:rotate-180" aria-hidden="true">
                    ▾
                  </span>
                </span>
              </summary>
              <div className="flex flex-col gap-2 border-t border-line p-4 text-[13px] leading-relaxed text-ink-2">
                <ul className="flex list-disc flex-col gap-1.5 pl-4">
                  <li>
                    <strong className="font-semibold text-ink">심플 모형:</strong>{" "}
                    <code className="font-mono text-[12px]">pipeline/model/mannequin.py</code>(Blender 5) →{" "}
                    <code className="font-mono text-[12px]">public/models/mannequin.glb</code>, 편집 장면{" "}
                    <code className="font-mono text-[12px]">pipeline/model/mannequin.blend</code>
                  </li>
                  <li>
                    <strong className="font-semibold text-ink">유니폼 모형:</strong>{" "}
                    <code className="font-mono text-[12px]">pipeline/model/build_human.py</code>(MakeHuman hm08 기본 몸, CC0) →{" "}
                    <code className="font-mono text-[12px]">public/models/human.glb</code>,{" "}
                    <code className="font-mono text-[12px]">pipeline/model/dress_human.py</code>(Blender) →{" "}
                    <code className="font-mono text-[12px]">public/models/player.glb</code>(뼈 59개, 옷 · 장비 메시 분리)
                  </li>
                  <li>
                    <strong className="font-semibold text-ink">대체 표시:</strong> 모형을 불러오지 못하면 유니폼 → 심플 → 기본 도형 순으로 대신 표시(
                    <code className="font-mono text-[12px]">components/TrialScene.tsx</code>)
                  </li>
                </ul>
              </div>
            </details>
          </div>

          <ViewerShowcase sampleKmh={sample.kmh} />
        </section>

        {/* 6. 서비스 구조 */}
        <section id="structure" className="flex scroll-mt-28 flex-col gap-4" aria-labelledby="structure-title">
          <SectionTitle
            id="structure-title"
            title="서비스 구조"
            sub="측정 · 사전 계산 · 화면 표시의 3단계로 동작합니다."
          />
          <div className="grid grid-cols-[minmax(0,1fr)_28px_minmax(0,1fr)_28px_minmax(0,1fr)] items-stretch max-desktop:grid-cols-1">
            <article className="card card-p flex flex-col gap-2">
              <Badge tone="brand" className="self-start">
                1단계
              </Badge>
              <h3 className="text-h3 text-ink">측정</h3>
              <ul className="flex list-disc flex-col gap-1 pl-4 text-[13.5px] leading-relaxed text-ink-2">
                <li>실험실 카메라로 관절 위치를 초당 360회 촬영합니다.</li>
                <li>바닥 힘판으로 지면 반력을 초당 1,080회 측정합니다.</li>
                <li>Driveline이 공개한 야구 데이터(OBP)를 사용합니다.</li>
              </ul>
            </article>
            <span className="flex items-center justify-center text-h2 text-ink-3 max-desktop:h-7 max-desktop:rotate-90" aria-hidden="true">
              →
            </span>
            <article className="card card-p flex flex-col gap-2">
              <Badge tone="brand" className="self-start">
                2단계
              </Badge>
              <h3 className="text-h3 text-ink">사전 계산</h3>
              <ul className="flex list-disc flex-col gap-1 pl-4 text-[13.5px] leading-relaxed text-ink-2">
                <li>기록 1건당 동작 파일 1쌍을 미리 만듭니다.</li>
                <li>회전 순서 · 각도 기준표와 코칭 결과를 미리 계산합니다.</li>
                <li>접속할 때 다시 계산하지 않아 화면이 빠르게 열립니다.</li>
              </ul>
            </article>
            <span className="flex items-center justify-center text-h2 text-ink-3 max-desktop:h-7 max-desktop:rotate-90" aria-hidden="true">
              →
            </span>
            <article className="card card-p flex flex-col gap-2">
              <Badge tone="brand" className="self-start">
                3단계
              </Badge>
              <h3 className="text-h3 text-ink">화면 표시</h3>
              <ul className="flex list-disc flex-col gap-1 pl-4 text-[13.5px] leading-relaxed text-ink-2">
                <li>목록과 전체 통계는 기준표로 바로 표시합니다.</li>
                <li>3D 화면을 열 때 그 기록 파일 1건만 불러옵니다.</li>
                <li>용량이 큰 파일은 필요할 때만 불러옵니다.</li>
              </ul>
            </article>
          </div>
          <div className="rounded-card border border-dashed border-gold/50 bg-gold/[0.05] px-4 py-3.5 text-[13.5px] leading-relaxed text-ink-2">
            <strong className="font-semibold text-gold">사용자 기록 경로.</strong> 영상 분석에 넣은 영상은 기기(휴대폰 · PC) 안에서만 분석하며 밖으로 보내지 않습니다. 결과 수치와 빠른 기록만 기기에 먼저 저장합니다.
          </div>
          <details className="card group">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 py-2.5 text-[13.5px] font-semibold text-ink-2 transition-colors duration-150 hover:text-ink [&::-webkit-details-marker]:hidden">
              <span>파일 형식 · 저장 방식 상세</span>
              <span className="inline-flex shrink-0 items-center gap-1.5 text-sup font-medium text-ink-3">
                <span className="group-open:hidden">펼치기</span>
                <span className="hidden group-open:inline">접기</span>
                <span className="transition-transform duration-150 ease-out group-open:rotate-180" aria-hidden="true">
                  ▾
                </span>
              </span>
            </summary>
            <div className="flex flex-col gap-2 border-t border-line p-4 text-[13.5px] leading-relaxed text-ink-2">
              <ul className="flex list-disc flex-col gap-1 pl-4">
                <li>개발 PC에서 모션캡처 관절 · 마커 3D 좌표와 힘판 값을 기록 1건당 1쌍(.bin · .json)으로 묶습니다.</li>
                <li>목록과 통계는 서버가 기준표로 만들어 보내고, 3D 파일은 화면을 열 때 브라우저가 1건씩 불러옵니다.</li>
                <li>내 기록은 기기에 먼저 저장하며, 클라우드 설정을 켜면 익명 계정 공간에 동기화합니다.</li>
              </ul>
              <p className="pt-1 text-sup">
                <Link href="/method#arch" className="link">
                  전체 아키텍처 상세 →
                </Link>
              </p>
            </div>
          </details>
        </section>

        {/* 7. 데이터 출처 */}
        <section id="source" className="flex scroll-mt-28 flex-col gap-5" aria-labelledby="source-title">
          <SectionTitle
            id="source-title"
            title="데이터 출처"
            sub="Driveline이 연구용으로 공개한 OpenBiomechanics Project(OBP) 한 곳에서 가져온 데이터입니다."
          />

          <div className="grid grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] gap-4 max-desktop:grid-cols-1">
            <article className="card card-p flex flex-col gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <Badge>원천 데이터</Badge>
                <h3 className="text-h3 text-ink">OpenBiomechanics Project (OBP)</h3>
              </div>
              <dl className="grid grid-cols-[96px_minmax(0,1fr)] gap-x-4 gap-y-2.5 text-[13.5px] max-tablet:grid-cols-1 max-tablet:gap-y-1">
                <dt className="font-semibold text-ink-3">제공 기관</dt>
                <dd className="text-ink max-tablet:mb-2">Driveline Baseball, Research &amp; Development 팀</dd>
                <dt className="font-semibold text-ink-3">공식 주소</dt>
                <dd className="flex flex-wrap gap-x-3 gap-y-1 break-all max-tablet:mb-2">
                  <a href="https://www.openbiomechanics.org/" target="_blank" rel="noopener noreferrer" className="link">
                    openbiomechanics.org
                  </a>
                  <a
                    href="https://github.com/drivelineresearch/openbiomechanics"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="link"
                  >
                    github.com/drivelineresearch/openbiomechanics
                  </a>
                </dd>
                <dt className="font-semibold text-ink-3">데이터 규모</dt>
                <dd className="text-ink max-tablet:mb-2">
                  투구 직구 {fmtCount(pitchCount)}구(선수 100명, 대학 {fmtCount(pitchCollege)}구) · 타격 {fmtCount(swingCount)}스윙(선수 98명, 대학 {fmtCount(swingCollege)}스윙)
                </dd>
                <dt className="font-semibold text-ink-3">측정 환경</dt>
                <dd className="leading-relaxed text-ink-2 max-tablet:mb-2">
                  반사 마커(카메라가 위치를 읽는 표시)를 초당 360회, 바닥 힘판을 초당 1,080회 측정했습니다. 투구는 힘판 3개가 깔린 마운드에서, 타격은 힘판 4개가 깔린 타석에서 반사 마커 10개를 붙인 배트와 약 95 km/h(59 mph) 피칭 머신을 사용했습니다.
                </dd>
                <dt className="font-semibold text-ink-3">이용 조건</dt>
                <dd className="leading-relaxed text-ink-2">
                  CC BY-NC-SA 4.0(출처 표시 · 비상업 · 동일 조건 공유). 프로 구단과 금융 분석 회사의 직원 · 계약자는 사용할 수 없습니다. 연구 윤리 승인 Western IRB WB-DLR-115.
                </dd>
              </dl>
            </article>

            <article className="card card-p flex flex-col gap-2.5" aria-label="원본에서 화면까지 가공 흐름">
              <h3 className="text-h3 text-ink">가공 흐름</h3>
              <div className="card-inset flex flex-col gap-1 px-3.5 py-2.5">
                <Badge className="self-start">1 원본 수집</Badge>
                <strong className="text-h4 text-ink">OBP 공식 배포 파일</strong>
                <span className="text-sup text-ink-3">움직임 · 힘판 시계열 파일과 선수 정보 표를 모읍니다.</span>
              </div>
              <p className="text-center text-sup text-ink-3" aria-hidden="true">
                ↓ 전처리
              </p>
              <div className="card-inset flex flex-col gap-1 border-brand-border px-3.5 py-2.5">
                <Badge tone="brand" className="self-start">
                  2 정리 결과
                </Badge>
                <strong className="text-h4 text-ink">기록 파일 {fmtCount(total)}개 · 기준표 · 코칭 자료</strong>
                <span className="text-sup text-ink-3">원본 수치는 그대로 두고 파일을 합쳐 기준표와 비교 분포를 계산합니다.</span>
              </div>
              <p className="text-center text-sup text-ink-3" aria-hidden="true">
                ↓
              </p>
              <div className="card-inset flex flex-col gap-1 px-3.5 py-2.5">
                <Badge className="self-start">3 화면 표시</Badge>
                <strong className="text-h4 text-ink">홈 · 기록 찾기 · 3D 동작 비교 · 힘 전달 패턴</strong>
              </div>
            </article>
          </div>

          <article className="card card-sm flex flex-col gap-1.5">
            <h3 className="text-h4 text-ink">OBP 외 데이터</h3>
            <p className="text-[13.5px] leading-relaxed text-ink-2">
              3D 선수의 겉모습(몸 모양 · 유니폼)은 OBP에 들어 있지 않아 Blender로 따로 만들었습니다. 영상 분석과 빠른 기록은 사용자가 입력한 데이터이므로 OBP와 따로 보관합니다.
            </p>
            <p className="text-sup">
              <a href="#models" className="link">
                3D 선수 모형 →
              </a>
            </p>
          </article>

          {/* 3층: 공식 파일 목록 10종 + 미사용 파일 */}
          <details className="card group">
            <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-[13.5px] font-semibold text-ink-2 transition-colors duration-150 hover:text-ink [&::-webkit-details-marker]:hidden">
              <span>공식 파일 목록(10종) · 버전(dataset-v1) · 쓰지 않는 파일</span>
              <span className="inline-flex shrink-0 items-center gap-1.5 text-sup font-medium text-ink-3">
                <span className="group-open:hidden">펼치기</span>
                <span className="hidden group-open:inline">접기</span>
                <span className="transition-transform duration-150 ease-out group-open:rotate-180" aria-hidden="true">
                  ▾
                </span>
              </span>
            </summary>
            <div className="flex flex-col gap-4 border-t border-line p-4">
              <div className="flex flex-col gap-1">
                <h3 className="text-h3 text-ink">공식 파일 목록</h3>
                <p className="text-sup text-ink-3">
                  GitHub 릴리스 <code className="rounded-inner bg-raised px-1.5 py-0.5 font-mono text-[12px]">dataset-v1</code>(고정 배포판) 기준입니다.
                  투구 파일은 <code className="font-mono">pitching_</code>, 타격 파일은 <code className="font-mono">hitting_</code>으로 시작합니다.
                  릴리스 묶음(예: <code className="font-mono">pitching_landmarks.zip</code>)과 저장소 표(예: <code className="font-mono">metadata.csv</code>)를 수집했습니다.
                </p>
              </div>
              <div className="card-inset overflow-hidden">
                <TableRegion label="OBP 공식 파일 목록과 쓰임새">
                  <table className="tbl tbl-responsive">
                    <caption className="sr-only">OpenBiomechanics 공식 파일별 내용, 용량, 쓰임새, 사용 화면</caption>
                    <thead>
                      <tr>
                        <th scope="col">공식 파일</th>
                        <th scope="col">내용</th>
                        <th scope="col">수집 경로 · 크기</th>
                        <th scope="col">쓰임새</th>
                        <th scope="col">사용 화면</th>
                      </tr>
                    </thead>
                    <tbody>
                      {officialFiles.map((f) => (
                        <tr key={f.name}>
                          <td data-label="공식 파일" className="h-auto! py-3! whitespace-normal!">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <code className="rounded-inner bg-raised px-1.5 py-0.5 font-mono text-[12px] text-ink">{f.name}</code>
                              {f.evidence && <EvidenceBadge kind={f.evidence} />}
                              {f.tag && <Badge>{f.tag}</Badge>}
                            </div>
                          </td>
                          <td data-label="내용" className="h-auto! py-3! whitespace-normal! text-ink-2">
                            {f.plain}
                          </td>
                          <td data-label="수집 · 크기" className="h-auto! py-3! whitespace-normal! text-sup text-ink-3">
                            {f.origin}
                          </td>
                          <td data-label="쓰임새" className="h-auto! py-3! whitespace-normal! text-ink-2">
                            {f.role}
                          </td>
                          <td data-label="사용 화면" className="h-auto! py-3! whitespace-normal! text-sup text-ink-2">
                            {f.screens}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </TableRegion>
              </div>
              <div className="card-inset flex flex-col gap-1 p-3.5">
                <h4 className="text-h4 text-ink">쓰지 않는 원본 파일</h4>
                <p className="text-[13px] leading-relaxed text-ink-2">
                  <code className="rounded-inner bg-raised px-1.5 py-0.5 font-mono text-[12px] text-ink">pitching_forces_moments</code>(관절 힘 · 회전력, 87 MB)는 내려받기만 하고 화면에 사용하지 않습니다. 타격용 에너지 · 관절 힘 파일은 OBP 공식 배포판에 없습니다.
                </p>
              </div>
              <p className="text-sup">
                <Link href="/method#layers" className="link">
                  데이터 계층 상세 →
                </Link>
              </p>
            </div>
          </details>
        </section>

        {/* 8. 데이터와 화면 */}
        <section id="data" className="flex scroll-mt-28 flex-col gap-4" aria-labelledby="data-title">
          <SectionTitle
            id="data-title"
            title="데이터와 화면"
            sub="데이터 6종과 화면 6개가 어떻게 이어지는지 보여 줍니다. 항목을 누르면 연결된 경로만 강조됩니다."
          />
          <DataScreenMap total={total} />
        </section>

        {/* 9. 화면 요소별 데이터 */}
        <section id="elements" className="flex scroll-mt-28 flex-col gap-4" aria-labelledby="elements-title">
          <SectionTitle
            id="elements-title"
            title="화면 요소별 데이터"
          />

          <ul className="card card-sm flex list-disc flex-col gap-1.5 pl-8 text-[13.5px] leading-relaxed text-ink-2">
            <li>
              <strong className="font-semibold text-ink">홈:</strong> 대표 투구 동작 파일 1건을 3D로 재생하고, 기록 수와 순서 어긋남 건수는 기준표에서 집계합니다.
            </li>
            <li>
              <strong className="font-semibold text-ink">기록 찾기 · 힘 전달 패턴:</strong> 기준표(기록 1건 = 1줄)로 목록과 통계를 만듭니다.
            </li>
            <li>
              <strong className="font-semibold text-ink">3D 동작 비교:</strong> 3D 동작 파일 1건과 코칭 자료를 함께 화면에 보여 줍니다.
            </li>
            <li>
              <strong className="font-semibold text-ink">영상 분석 · 빠른 기록:</strong> 사용자가 올린 영상과 존 기록만 사용합니다.
            </li>
          </ul>

          {/* 3층: 화면별 원재료 → 계산 → 표시 표 */}
          <details className="card group">
            <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-[13.5px] font-semibold text-ink-2 transition-colors duration-150 hover:text-ink [&::-webkit-details-marker]:hidden">
              <span>화면별 데이터와 계산 과정 (화면 6개)</span>
              <span className="inline-flex shrink-0 items-center gap-1.5 text-sup font-medium text-ink-3">
                <span className="group-open:hidden">펼치기</span>
                <span className="hidden group-open:inline">접기</span>
                <span className="transition-transform duration-150 ease-out group-open:rotate-180" aria-hidden="true">
                  ▾
                </span>
              </span>
            </summary>
            <div className="border-t border-line p-4">
              <ElementMap total={total} />
            </div>
          </details>

          <div className="card card-sm flex flex-wrap items-center justify-between gap-3">
            <p className="text-[13.5px] leading-relaxed text-ink-2">
              동작 파일 열 구성, 저장소 계층, 계산 규칙을 자세히 정리했습니다.
            </p>
            <ButtonLink href="/method" variant="secondary" size="md">
              데이터 · 계산 방법 →
            </ButtonLink>
          </div>
        </section>

        {/* 10. 구단 활용 */}
        <section id="pro" className="flex scroll-mt-28 flex-col gap-5" aria-labelledby="pro-title">
          <SectionTitle
            id="pro-title"
            title="구단에서 쓰려면"
            sub="이 앱은 공개 데이터로 만든 비상업 서비스입니다. 프로 구단이 자체 운영으로 옮길 때 필요한 구성안(제안)을 정리했습니다."
          />

          <ul className="card card-sm flex list-disc flex-col gap-1.5 pl-8 text-[13.5px] leading-relaxed text-ink-2">
            <li>
              <strong className="font-semibold text-ink">데이터 교체:</strong> OBP 이용 조건상 프로 구단 직원은 쓸 수 없어 구단 자체 데이터로 바꿉니다.
            </li>
            <li>
              <strong className="font-semibold text-ink">자동 수집:</strong> 경기와 훈련 뒤 매일 자동으로 모으고, 측정 방식마다 기준표를 따로 둡니다.
            </li>
            <li>
              <strong className="font-semibold text-ink">권한 분리:</strong> 로그인을 두고 선수 · 코치 · 분석팀이 볼 수 있는 범위를 나눕니다.
            </li>
          </ul>

          <div className="flex flex-col gap-2.5">
            <h3 className="text-h3 text-ink">수집 방식</h3>
            <div className="grid grid-cols-4 gap-3 max-desktop:grid-cols-2 max-tablet:grid-cols-1">
              {CLUB_SOURCES.map((c) => (
                <article key={c.title} className="card card-sm flex flex-col gap-2">
                  <h4 className="text-h4 text-ink">{c.title}</h4>
                  <p className="text-[13px] leading-relaxed text-ink-2">{c.body}</p>
                  <div className="mt-auto flex flex-wrap gap-1.5 pt-1">
                    {c.tags.map((t) => (
                      <Badge key={t}>{t}</Badge>
                    ))}
                  </div>
                </article>
              ))}
            </div>
          </div>

          <div className="rounded-card border border-gold/40 bg-gold/[0.06] px-4 py-3 text-[13.5px] leading-relaxed text-ink-2">
            <strong className="font-semibold text-gold">해석 주의.</strong> 코칭 문구는 측정 선수들 사이의 연관을 보여 줄 뿐, 특정 동작을 바꿨을 때 결과가 달라진다는 뜻은 아닙니다. 구단에서 훈련 처방에 쓰려면 같은 선수를 오래 추적한 데이터로 검증해야 합니다.
          </div>

          {/* 3층: 구조 비교 SVG + 달라지는 점 표 */}
          <details className="card group">
            <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-[13.5px] font-semibold text-ink-2 transition-colors duration-150 hover:text-ink [&::-webkit-details-marker]:hidden">
              <span>구단 운영 구조 비교 · 달라지는 점</span>
              <span className="inline-flex shrink-0 items-center gap-1.5 text-sup font-medium text-ink-3">
                <span className="group-open:hidden">펼치기</span>
                <span className="hidden group-open:inline">접기</span>
                <span className="transition-transform duration-150 ease-out group-open:rotate-180" aria-hidden="true">
                  ▾
                </span>
              </span>
            </summary>
            <div className="flex flex-col gap-5 border-t border-line p-4">
              <div className="flex flex-col gap-2.5">
                <h3 className="text-h3 text-ink">구조 비교</h3>
                <figure className="flex flex-col gap-2.5">
                  <div
                    className="card-inset overflow-x-auto p-3"
                    role="region"
                    aria-label="현재 서비스 구조와 구단 운영 제안 구조 비교"
                    tabIndex={0}
                  >
                    <svg
                      viewBox="0 0 1100 330"
                      className="block h-auto w-full min-w-[820px]"
                      role="img"
                      aria-label="현재 서비스는 공개 데이터를 수동으로 전처리해 공개 저장소에 보관하고, 구단 운영은 매일 자동 수집해 구단 전용 저장소에 권한별로 보관하며 같은 화면 구조를 씁니다."
                    >
                      <defs>
                        <marker id="club-pa" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">
                          <path d="M0,0 L10,5 L0,10 z" fill="var(--text-tertiary)" />
                        </marker>
                      </defs>
                      <text x="10" y="26" fill="var(--text-tertiary)" fontSize="13" fontWeight="700">지금 서비스</text>
                      <rect x="10" y="38" width="220" height="80" rx="12" fill="var(--bg-surface)" stroke="var(--border-strong)" strokeWidth="1.2" />
                      <text x="26" y="66" fill="var(--text-primary)" fontSize="14" fontWeight="700">공개 데이터 OBP</text>
                      <text x="26" y="86" fill="var(--text-secondary)" fontSize="12">198명 · {fmtCount(total)}건 (1회 수집)</text>
                      <text x="26" y="104" fill="var(--text-secondary)" fontSize="12">고교~마이너 · 직구 · 머신 공</text>
                      <path d="M230,78 H282" stroke="var(--text-tertiary)" strokeWidth="1.5" fill="none" markerEnd="url(#club-pa)" />

                      <rect x="286" y="38" width="220" height="80" rx="12" fill="var(--bg-surface)" stroke="var(--border-strong)" strokeWidth="1.2" />
                      <text x="302" y="66" fill="var(--text-primary)" fontSize="14" fontWeight="700">로컬 수동 전처리</text>
                      <text x="302" y="86" fill="var(--text-secondary)" fontSize="12">스크립트 4단계 순차 실행</text>
                      <text x="302" y="104" fill="var(--text-secondary)" fontSize="12">고정 데이터셋 유지</text>
                      <path d="M506,78 H558" stroke="var(--text-tertiary)" strokeWidth="1.5" fill="none" markerEnd="url(#club-pa)" />

                      <rect x="562" y="38" width="220" height="80" rx="12" fill="var(--bg-surface)" stroke="var(--border-strong)" strokeWidth="1.2" />
                      <text x="578" y="66" fill="var(--text-primary)" fontSize="14" fontWeight="700">공개 저장소</text>
                      <text x="578" y="86" fill="var(--text-secondary)" fontSize="12">공개 읽기 허용</text>
                      <text x="578" y="104" fill="var(--text-secondary)" fontSize="12">기준 = 공개 선수 {fmtCount(total)}건</text>
                      <path d="M782,78 H834" stroke="var(--text-tertiary)" strokeWidth="1.5" fill="none" markerEnd="url(#club-pa)" />

                      <rect x="838" y="38" width="250" height="80" rx="12" fill="var(--bg-surface)" stroke="var(--border-strong)" strokeWidth="1.2" />
                      <text x="854" y="66" fill="var(--text-primary)" fontSize="14" fontWeight="700">화면 6개</text>
                      <text x="854" y="86" fill="var(--text-secondary)" fontSize="12">공용 분석 화면</text>
                      <text x="854" y="104" fill="var(--text-secondary)" fontSize="12">내 기록만 본인 전용</text>

                      <text x="10" y="176" fill="var(--text-tertiary)" fontSize="13" fontWeight="700">구단 운영 (제안)</text>
                      <text x="150" y="176" fill="var(--brand-primary)" fontSize="12" fontWeight="700">붉은 테두리: 변경 영역</text>

                      <rect x="10" y="188" width="220" height="130" rx="12" fill="var(--bg-surface)" stroke="var(--brand-primary)" strokeWidth="1.8" />
                      <text x="26" y="214" fill="var(--text-primary)" fontSize="14" fontWeight="700">구단 자체 데이터</text>
                      <text x="26" y="236" fill="var(--text-secondary)" fontSize="12">경기장 · 불펜 카메라</text>
                      <text x="26" y="254" fill="var(--text-secondary)" fontSize="12">실험실 정밀 평가</text>
                      <text x="26" y="272" fill="var(--text-secondary)" fontSize="12">공 · 타구 추적 장비</text>
                      <text x="26" y="290" fill="var(--text-secondary)" fontSize="12">센서 · 영상 · 선수 정보</text>
                      <path d="M230,253 H282" stroke="var(--text-tertiary)" strokeWidth="1.5" fill="none" markerEnd="url(#club-pa)" />

                      <rect x="286" y="188" width="220" height="130" rx="12" fill="var(--bg-surface)" stroke="var(--brand-primary)" strokeWidth="1.8" />
                      <text x="302" y="214" fill="var(--text-primary)" fontSize="14" fontWeight="700">자동 수집 · 정리</text>
                      <text x="302" y="236" fill="var(--text-secondary)" fontSize="12">경기 · 훈련 후 매일 실행</text>
                      <text x="302" y="254" fill="var(--text-secondary)" fontSize="12">투구별 동작 + 결과 연결</text>
                      <text x="302" y="272" fill="var(--text-secondary)" fontSize="12">측정 방식별 기준 분리</text>
                      <text x="302" y="290" fill="var(--text-secondary)" fontSize="12">이상값 자동 점검</text>
                      <path d="M506,253 H558" stroke="var(--text-tertiary)" strokeWidth="1.5" fill="none" markerEnd="url(#club-pa)" />

                      <rect x="562" y="188" width="220" height="130" rx="12" fill="var(--bg-surface)" stroke="var(--brand-primary)" strokeWidth="1.8" />
                      <text x="578" y="214" fill="var(--text-primary)" fontSize="14" fontWeight="700">구단 전용 저장소</text>
                      <text x="578" y="236" fill="var(--text-secondary)" fontSize="12">로그인 필수 · 외부 차단</text>
                      <text x="578" y="254" fill="var(--text-secondary)" fontSize="12">선수 · 코치 · 분석팀 권한</text>
                      <text x="578" y="272" fill="var(--text-secondary)" fontSize="12">기준 = 소속 선수 · 리그</text>
                      <text x="578" y="290" fill="var(--text-secondary)" fontSize="12">시즌별 기록 누적</text>
                      <path d="M782,253 H834" stroke="var(--text-tertiary)" strokeWidth="1.5" fill="none" markerEnd="url(#club-pa)" />

                      <rect x="838" y="188" width="250" height="130" rx="12" fill="var(--bg-surface)" stroke="var(--border-strong)" strokeWidth="1.2" />
                      <text x="854" y="214" fill="var(--text-primary)" fontSize="14" fontWeight="700">같은 화면 + 확장 기능</text>
                      <text x="854" y="236" fill="var(--text-secondary)" fontSize="12">3D · 비교 · 패턴 화면 재사용</text>
                      <text x="854" y="254" fill="var(--text-secondary)" fontSize="12">선수 개인 시즌 추이</text>
                      <text x="854" y="272" fill="var(--text-secondary)" fontSize="12">코치용 주간 리포트</text>
                      <text x="854" y="290" fill="var(--text-secondary)" fontSize="12">부상 위험 신호 알림(검증 후)</text>
                    </svg>
                  </div>
                  <figcaption className="text-sup text-ink-3">
                    화면과 계산 구조는 그대로 두고 데이터 수집 경로, 전용 저장소, 비교 기준만 바꾸는 설계입니다.
                  </figcaption>
                </figure>
              </div>

              <div className="flex flex-col gap-2.5">
                <h3 className="text-h3 text-ink">달라지는 점</h3>
                <div className="card-inset overflow-hidden">
                  <TableRegion label="현재 서비스와 구단 운영 비교표">
                    <table className="tbl tbl-responsive">
                      <caption className="sr-only">현재 서비스와 구단 운영의 항목별 차이</caption>
                      <thead>
                        <tr>
                          <th scope="col" className="w-[16%]">항목</th>
                          <th scope="col" className="w-[26%]">지금 서비스</th>
                          <th scope="col">구단 운영 (제안)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {CLUB_DIFF.map((row) => (
                          <tr key={row.item}>
                            <td data-label="항목" className="h-auto! py-3! font-semibold text-ink">
                              {row.item}
                            </td>
                            <td data-label="지금" className="h-auto! py-3! whitespace-normal! text-ink-2">
                              {row.now}
                            </td>
                            <td data-label="구단 운영" className="h-auto! py-3! whitespace-normal! text-ink">
                              {row.club}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </TableRegion>
                </div>
              </div>
            </div>
          </details>
        </section>

        {/* 11. 자주 묻는 질문 */}
        <section id="faq" className="flex scroll-mt-28 flex-col gap-3" aria-labelledby="faq-title">
          <SectionTitle id="faq-title" title="자주 묻는 질문" />
          <div className="flex flex-col gap-2">
            {[
              {
                q: "측정 선수는 프로 선수입니까?",
                a: `아닙니다. 고교 · 대학 · 독립리그 · 마이너리그 선수 198명입니다. 대학 선수 비중이 가장 높고(투구 ${fmtCount(pitchCollege)}구 · 타격 ${fmtCount(swingCollege)}스윙), 메이저리그 선수는 들어 있지 않습니다.`,
              },
              {
                q: "타격 기록은 실제 투수의 공을 친 것입니까?",
                a: "아닙니다. 측정 타격은 약 95 km/h(59 mph) 피칭 머신이 던진 공을 친 기록입니다. 구종 · 코스별 기록은 측정 데이터로 추정하지 않으며, 빠른 기록에 쌓인 개인 데이터만 사용합니다.",
              },
              {
                q: "영상 분석은 현재 사용할 수 있습니까?",
                a: "시험 버전입니다. 컴퓨터 검증 영상에서는 앞발 착지 뒤 타이밍이 측정값과 비슷하게 나왔지만, 실제 휴대폰으로 찍은 영상의 오차 검증이 남아 있습니다. 지금은 참고용이며, 판단은 3D 동작 비교 화면의 측정 데이터를 기준으로 합니다.",
              },
              {
                q: "영상 분석에서 힘의 크기가 표시되지 않는 이유는 무엇입니까?",
                a: "스마트폰 영상 1개로는 체중과 지면 반력을 잴 수 없습니다. 회전 순서와 타이밍만 계산해 ‘추정’으로 표시합니다. 힘의 크기는 실험실 힘판 데이터가 들어 있는 3D 동작 비교 화면에서만 확인할 수 있습니다.",
              },
              {
                q: "강점 · 약점 탭과 약점 지도는 무엇을 뜻합니까?",
                a: "‘강점 · 약점’ 탭은 빠른 선수 쪽 상위 30%(강한 부분)와 하위 30%(보완해 볼 부분) 지표 가운데 반복 오차(MDC95)를 넘는 항목을 보여 줍니다. 빠른 기록의 약점 지도는 개인 기록에서 헛스윙 비중이 높은 칸을 나타냅니다. 두 화면 모두 인과 관계나 훈련 처방을 뜻하지 않습니다.",
              },
              {
                q: "분석한 영상은 어디에 저장됩니까?",
                a: "영상 파일은 저장하지 않습니다. 브라우저 안에서 분석한 뒤 바로 지웁니다. 추정 수치와 입력 값만 기기에 먼저 저장하며, 클라우드 설정을 켜면 본인 익명 계정 공간에 동기화합니다.",
              },
              {
                q: "데이터를 상업적으로 사용할 수 있습니까?",
                a: "할 수 없습니다. 원본 OBP 라이선스(CC BY-NC-SA 4.0)는 비상업 용도만 허용합니다. 이 서비스도 무료 비상업 프로젝트로 운영합니다.",
              },
            ].map((item) => (
              <details key={item.q} className="card group">
                <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-[14px] font-semibold text-ink [&::-webkit-details-marker]:hidden">
                  <span>{item.q}</span>
                  <span className="text-sup text-ink-3 transition-transform duration-150 ease-out group-open:rotate-180" aria-hidden="true">
                    ▾
                  </span>
                </summary>
                <p className="border-t border-line px-4 py-3 text-[13.5px] leading-relaxed text-ink-2">{item.a}</p>
              </details>
            ))}
          </div>
        </section>

        {/* 페이지 끝 기술 상세 안내 */}
        <section className="card card-p flex flex-col gap-4" aria-labelledby="method-cta-title">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0">
              <h2 id="method-cta-title" className="text-h2 text-ink">
                기술 문서
              </h2>
              <p className="mt-1 text-[13.5px] leading-relaxed text-ink-2">
                파일 구성 · 저장소 계층 · 계산 규칙 · 정합성 점검 결과
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <ButtonLink href="/method" variant="primary">
                데이터 · 계산 방법 →
              </ButtonLink>
              <ButtonLink href="/explore" variant="secondary">
                기록 찾기 열기
              </ButtonLink>
            </div>
          </div>
          <div className="flex flex-col gap-1 border-t border-line pt-3 text-sup text-ink-3">
            <p>
              데이터 기준일 {OBP.built} · 출처 OpenBiomechanics Project (Driveline Baseball), CC BY-NC-SA 4.0.
            </p>
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span>구단 수집 장비 참고:</span>
              <a href="https://www.hawkeyeinnovations.com/kinatraxlab" target="_blank" rel="noopener noreferrer" className="link">
                Hawk-Eye KinaTrax
              </a>
              <span>·</span>
              <a
                href="https://sgbonline.com/sony-expands-sports-data-business-with-kinatrax-acquisition/"
                target="_blank"
                rel="noopener noreferrer"
                className="link"
              >
                소니의 KinaTrax 인수 기사
              </a>
              <span>·</span>
              <a
                href="https://www.mlb.com/news/winter-meetings-2023-technology-and-sports-science-expo"
                target="_blank"
                rel="noopener noreferrer"
                className="link"
              >
                MLB 윈터미팅 기술 전시
              </a>
            </p>
          </div>
        </section>
      </Container>
    </main>
  );
}

function SectionTitle({ id, title, sub }: { id: string; title: string; sub?: string }) {
  return (
    <div className="min-w-0">
      <h2 id={id} className="text-h2 text-ink">
        {title}
      </h2>
      {sub && <p className="mt-1 max-w-[72ch] text-[13.5px] leading-relaxed text-ink-2">{sub}</p>}
    </div>
  );
}

function Steps({ items }: { items: ReactNode[] }) {
  return (
    <ol className="flex list-decimal flex-col gap-1.5 pl-[18px] text-[13px] leading-[1.55] text-ink-2 marker:font-mono marker:text-ink-3">
      {items.map((t, i) => (
        <li key={i}>{t}</li>
      ))}
    </ol>
  );
}

function Tags({ items }: { items: string[] }) {
  return (
    <span className="mt-auto flex flex-wrap gap-1.5 pt-1.5">
      {items.map((t) => (
        <Badge key={t}>{t}</Badge>
      ))}
    </span>
  );
}

function Go({ children }: { children: ReactNode }) {
  return (
    <span className="flex items-center justify-between gap-2 border-t border-line pt-3 text-lab font-semibold text-ink">
      {children}
      <Arrow />
    </span>
  );
}

function Arrow() {
  return (
    <span
      aria-hidden="true"
      className="text-ink-3 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-ink motion-reduce:transition-none"
    >
      →
    </span>
  );
}

function Example({ id, mark, children }: { id: string; mark: ReactNode; children: ReactNode }) {
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
      {children}
      <span className="font-mono text-sup tabular-nums text-ink-3">#{shortId(id)}</span>
      {mark}
    </span>
  );
}

function FunnelBar({ label, count, total, unit }: { label: string; count: number; total: number; unit: string }) {
  const p = pct(count, total);
  return (
    <span className="grid grid-cols-[36px_minmax(0,1fr)_auto] items-center gap-2.5">
      <span className="text-[13px] text-ink-2">{label}</span>
      <span className="h-2 overflow-hidden rounded-full bg-raised">
        <span className="block h-full bg-ink-2" style={{ width: `${p}%` }} />
      </span>
      <span className="font-mono text-[13px] font-semibold tabular-nums text-ink">
        {p}%{" "}
        <span className="font-normal text-ink-3">
          ({fmtCount(count)}/{fmtCount(total)}
          {unit})
        </span>
      </span>
    </span>
  );
}
