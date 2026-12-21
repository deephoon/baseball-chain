// 개요(메인 랜딩 · 서비스 안내): 소개 · 사용 방법 · 추천 순서 · 숫자 읽는 법 · 화면 안내 · 3D 보기 · 구조 · 데이터 출처 · 연결도 · 화면 요소별 데이터 · 구단 활용 · FAQ
// OBP 기준표(chain-ref + bat-ref)로 계산 가능한 숫자는 모두 서버에서 직접 계산

import Image from "next/image";
import type { CSSProperties, ReactNode } from "react";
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
import { SAMPLE_TRIALS } from "@/lib/trial";

const HERO_BG: CSSProperties = {
  background: "linear-gradient(145deg, rgba(215,25,47,0.12) 0%, rgba(14,14,20,0.96) 46%, rgba(14,14,20,0.99) 100%)",
};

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
  { id: "data", label: "데이터 연결도" },
  { id: "elements", label: "요소별 데이터" },
  { id: "pro", label: "구단 활용" },
  { id: "faq", label: "자주 묻는 질문" },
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
      role: "기록 파일의 뼈대. 3D 모델 구동과 회전 순서 · 간격 계산에 써요.",
      screens: "동작 비교 3D, 요약표를 거쳐 모든 분석 화면",
    },
    {
      name: "force_plate",
      evidence: "실측",
      plain: "앞발 · 뒷발이 땅을 미는 힘 (체중 배수)",
      origin: "릴리스 zip · 투구 19 MB · 타격 36 MB",
      role: "기록 파일에 함께 넣어요. 일부 반대 축 부호를 바로잡았어요.",
      screens: "동작 비교 3D 지면 반력",
    },
    {
      name: "joint_angles",
      evidence: "계산",
      plain: "골반 회전, 몸통 기울기, 무릎 굽힘 각도",
      origin: "릴리스 zip · 투구 36 MB · 타격 66 MB",
      role: "주요 열은 기록 파일에, 전체 열은 코칭 분석에 써요.",
      screens: "동작 비교 구간 곡선 · 강점 · 약점",
    },
    {
      name: "joint_velos",
      evidence: "계산",
      plain: "관절 각도의 회전 속도",
      origin: "릴리스 zip · 투구 37 MB · 타격 89 MB",
      role: "주요 열은 기록 파일에, 전체 열은 코칭 분석에 써요.",
      screens: "동작 비교 구간 곡선 · 강점 · 약점",
    },
    {
      name: "energy_flow",
      evidence: "계산",
      tag: "투구만",
      plain: "몸 부위 사이로 넘어가는 에너지",
      origin: "릴리스 zip · 투구 42 MB",
      role: "투구 기록 파일과 코칭 분석의 에너지 흐름에 써요.",
      screens: "동작 비교(투구)",
    },
    {
      name: "c3d",
      evidence: "실측",
      plain: "카메라가 찍은 원시 마커 (머리 · 어깨 · 골반 · 발 · 손)",
      origin: "릴리스 zip · 투구 185 MB · 타격 432 MB",
      role: "머리 · 손 · 발 방향 표현용 마커 28개를 기록 파일에 더해요. 힘 부호 검증에도 썼어요.",
      screens: "동작 비교 3D",
    },
    {
      name: "metadata.csv",
      tag: "기록",
      plain: "선수 정보: 나이, 키 · 몸무게, 리그, 투타, 배트 규격",
      origin: counts,
      role: "선수 목록 DB와 비교군(같은 리그 · 구속대) 기준을 만들어요.",
      screens: "동작 탐색 필터, 동작 비교 비교군, 연쇄 패턴",
    },
    {
      name: "poi_metrics.csv",
      evidence: "계산",
      plain: "기록별 공식 요약 지표: 구속, 최대 회전 속도, 배트 속도, 어택 앵글 등 (투구 81열 · 타격 127열)",
      origin: counts,
      role: "구속 · 투구 손 · 배트 지표를 가져오고 코칭 분석 결과값으로 써요.",
      screens: "개요, 동작 탐색, 동작 비교 강점 · 약점",
    },
    {
      name: "hittrax.csv",
      evidence: "실측",
      tag: "타격만",
      plain: "타구 추적 장비 HitTrax 발사각, 비거리, 접촉 위치",
      origin: "저장소 표 · 604줄",
      role: "타격 코칭 분석의 타구 과정(발사각 · 접촉 깊이)에 써요.",
      screens: "동작 비교(타격) 타구 과정",
    },
    {
      name: "data_dictionary.csv",
      plain: "각 열의 의미와 단위 설명서",
      origin: "저장소 표",
      role: "화면에 직접 나오지 않고 열 정의와 단위 확인에 써요.",
      screens: "없음",
    },
  ];
}

const CLUB_SOURCES: { title: string; body: string; tags: string[] }[] = [
  {
    title: "경기장 · 불펜 카메라",
    body: "고속 카메라 여러 대가 몸에 마커를 붙이지 않고 관절 위치를 추정해요(마커리스). 실제 경기와 불펜의 모든 투구를 자동으로 쌓아요.",
    tags: ["예: KinaTrax, Hawk-Eye", "매 투구 자동 수집", "실험실보다 정밀도가 낮을 수 있음"],
  },
  {
    title: "바이오메카닉스 실험실",
    body: "몸에 반사 마커를 붙이고 적외선 카메라와 바닥 힘판으로 측정해요. 이 서비스의 공개 데이터(OBP)가 같은 방식이에요. 정밀도는 가장 높지만 지정 장소가 필요해요.",
    tags: ["마커 모션캡처 + 힘판", "시즌 전 · 후 정밀 평가"],
  },
  {
    title: "공 · 타구 추적 장비",
    body: "레이더나 카메라로 구속, 회전수, 무브먼트, 타구 속도, 발사각을 측정해요. 동작이 만든 결과를 재요.",
    tags: ["예: TrackMan, Rapsodo, Hawk-Eye", "투구 · 타구 결과 측정"],
  },
  {
    title: "센서 · 훈련장 영상",
    body: "배트 부착 센서, 훈련장 고속 카메라, 스마트폰 영상이에요. 훈련 중 매일 가볍게 점검하는 용도예요.",
    tags: ["예: Blast 배트 센서", "일상 훈련 점검"],
  },
];

const CLUB_DIFF: { item: string; now: string; club: string }[] = [
  {
    item: "비교 기준",
    now: "공개 측정 선수 198명",
    club: "우리 팀 · 우리 리그 선수. OBP 이용 조건상 프로 구단 직원은 쓸 수 없어서 자체 데이터로 바꿔야 해요.",
  },
  {
    item: "측정 방식",
    now: "실험실 마커 방식 단일",
    club: "마커리스 · 마커 · 영상이 함께 쓰여요. 방식마다 같은 각도도 수치가 달라 방식별 기준표를 따로 관리해요.",
  },
  {
    item: "갱신 주기",
    now: "개발 PC에서 수동 정리",
    club: "경기 · 훈련 뒤 매일 자동 수집해요. 새 기록이 들어오면 기준표와 코칭 자료도 함께 다시 계산해요.",
  },
  {
    item: "경기 결과 연결",
    now: "직구 구속, 머신 공 타구",
    club: "실전 경기의 구종 · 결과 · 상황을 투구 단위로 연결해 구종별 · 코스별 분석까지 확장해요.",
  },
  {
    item: "접근 권한",
    now: "측정 데이터 공개 읽기",
    club: "로그인 필수. 선수는 본인만, 코치는 담당 선수만, 분석팀은 전체를 보고 건강 정보는 따로 잠가요.",
  },
  {
    item: "개인 추이",
    now: "선수당 측정 몇 건",
    club: "같은 선수의 주간 · 시즌 추이를 보여 줘요. 반복 오차(재현성)보다 큰 차이만 의미 있는 변화로 표시해요.",
  },
];

export default function Home() {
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
  const swingSample = SAMPLE_TRIALS.find((s) => s.id.startsWith("swing-"))?.id ?? OBP.swing[0].id;
  const cohort = getPeerCohort(sample, OBP.pitch);
  const kneeStats = calcStats(cohort.peers.map((r) => r.kneeFoot));
  const kneeStatus = judgeRange(sample.kneeFoot, kneeStats);
  const reversed = [...cohort.peers].filter((r) => !r.inOrder).sort((a, b) => a.tp - b.tp)[0];

  return (
    <main>
      <Container className="flex flex-col gap-10 pb-20 pt-7 max-tablet:gap-8">
        {/* 첫 화면 히어로 */}
        <section className="card relative overflow-hidden p-7 max-tablet:p-5" style={HERO_BG} aria-labelledby="hero-title">
          <div className="grid grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] items-center gap-7 max-desktop:grid-cols-1">
            <div className="flex min-w-0 flex-col gap-3.5">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="brand">투구 · 타격 3D 동작 분석</Badge>
                <Badge tone="measured">OBP 실측 {fmtCount(total)}건</Badge>
                <span className="text-sup text-ink-3">기준일 {OBP.built}</span>
              </div>
              <h1 id="hero-title" className="text-d1 text-balance text-ink">
                내 투구 · 스윙, 측정 선수와 비교해 보세요
              </h1>
              <p className="max-w-[58ch] text-[15px] leading-[1.65] text-ink-2">
                실험실에서 모션캡처와 바닥 힘판으로 잰 투구 · 타격 {fmtCount(total)}건을 미리 정리했어요.{" "}
                <strong className="font-semibold text-ink">어떤 데이터가 어느 화면에 쓰이는지</strong>,{" "}
                <strong className="font-semibold text-ink">화면마다 어디부터 보면 되는지</strong> 한 페이지에 정리했어요.
              </p>

              {/* 주 버튼 1개 + 대표 3D 바로가기 2개 */}
              <div className="mt-1 flex flex-wrap gap-2 max-tablet:flex-col max-tablet:items-stretch">
                <ButtonLink href="/explore" variant="primary">
                  동작 탐색 시작하기 →
                </ButtonLink>
                <ButtonLink href={`/trial/${sample.id}`}>대표 투구 #{shortId(sample.id)}</ButtonLink>
                <ButtonLink href={`/trial/${swingSample}`}>대표 스윙 #{shortId(swingSample)}</ButtonLink>
              </div>

              {/* 핵심 수치 3개 */}
              <div className="mt-1 grid grid-cols-3 gap-2.5 max-tablet:grid-cols-1">
                <div className="card-inset flex flex-col gap-1 px-3.5 py-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sup text-ink-3">측정 기록</span>
                    <EvidenceBadge kind="실측" />
                  </div>
                  <p className="font-mono text-h2 tabular-nums text-ink">{fmtCount(total)}건</p>
                  <p className="text-[11px] text-ink-3">
                    투구 {fmtCount(pitchCount)} · 타격 {fmtCount(swingCount)}
                  </p>
                </div>
                <div className="card-inset flex flex-col gap-1 px-3.5 py-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sup text-ink-3">측정 선수</span>
                    <EvidenceBadge kind="실측" />
                  </div>
                  <p className="font-mono text-h2 tabular-nums text-ink">198명</p>
                  <p className="text-[11px] text-ink-3">고교 · 대학 · 독립 · 마이너</p>
                </div>
                <div className="card-inset flex flex-col gap-1 px-3.5 py-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sup text-ink-3">제공 화면</span>
                    <Badge>안내</Badge>
                  </div>
                  <p className="font-mono text-h2 tabular-nums text-ink">화면 6개</p>
                  <p className="text-[11px] text-ink-3">분석 4 · 내 기록 2 (영상 진단 개발 중)</p>
                </div>
              </div>
            </div>

            <figure className="overflow-hidden rounded-card border border-line-default bg-canvas shadow-pop">
              <Image
                src="/guide/trial.jpg"
                alt="동작 비교 화면. 왼쪽에 투수 3D 모델과 카메라 조절 줄, 오른쪽에 강점 · 약점 탭, 아래에 재생 막대가 있다."
                width={1280}
                height={860}
                loading="eager"
                fetchPriority="high"
                sizes="(max-width: 1120px) 100vw, 48vw"
                className="block h-auto w-full"
              />
            </figure>
          </div>
        </section>

        {/* 페이지 내 목차: 넓은 화면은 헤더 바로 아래 고정, 좁은 화면은 가로 스크롤 */}
        <nav
          aria-label="페이지 목차"
          className="-mt-4 rounded-card border border-line bg-glass px-2.5 py-2 backdrop-blur-md desktop:sticky desktop:top-[59px] desktop:z-30"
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
          <SectionTitle id="usage-title" title="사용 방법" sub="상황에 맞는 카드를 누르면 첫 화면으로 바로 이동해요." />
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
                    동작 비교 화면에서 대표 투구(<Speed kmh={sample.kmh} />)를 열어요.
                  </>,
                  "3D 동작을 돌려 보며 옆 ‘강점 · 약점’ 탭에서 측정 선수 대비 강한 부분과 보완해 볼 부분을 확인해요.",
                  "항목의 장면 보기 버튼을 누르면 3D가 그 순간으로 이동해요. 회전 속도 파형 · 구간 곡선 탭도 같은 시점으로 움직여요.",
                  `‘핵심 지표별 기준 위치’에서 각 지표가 같은 구속대 비교군 ${cohort.peers.length}구의 기준 범위(10~90%) 안 어디쯤인지 봐요.`,
                ]}
              />
              <Tags items={["기준 범위 비교", "코칭(선수 사이 연관)", "3D 동작 재생"]} />
              <Go>대표 투구로 시작하기</Go>
            </CardLink>

            <CardLink href="/explore" className="group gap-3">
              <span className="flex flex-wrap items-center justify-between gap-2">
                <Badge>코치 · 감독 / 파트 코치</Badge>
                <span className="text-sup text-ink-3">선수 피드백 · 패턴 점검</span>
              </span>
              <h3 className="text-h3 text-ink">순서 역전 1:1 비교</h3>
              <Steps
                items={[
                  "동작 탐색에서 리그 · 투타 · 구속대 필터로 기록을 좁혀요.",
                  "‘순서 역전만’을 눌러 골반 · 몸통 · 팔 순서가 뒤집힌 동작만 남겨요.",
                  "목록에서 두 건을 체크하고 ‘1:1 맞비교 열기 →’를 눌러요.",
                  "두 동작의 부위별 최고 속도 시점과 지표를 나란히 보고 3D 자세를 겹쳐 봐요.",
                ]}
              />
              <Tags items={["선수별 대표 1건", "1:1 맞비교", "열지도 이동"]} />
              <Go>동작 탐색 열기</Go>
            </CardLink>

            <CardLink href="/analyze" className="group gap-3">
              <span className="flex flex-wrap items-center justify-between gap-2">
                <Badge>야구팬 · 동호인 / 사회인야구</Badge>
                <span className="text-sup text-ink-3">경기 관전 · 취미 연습</span>
              </span>
              <h3 className="text-h3 text-ink">용어 익히기 · 내 기록</h3>
              <Steps
                items={[
                  "동작 비교 화면에서 용어 옆 ? 표시를 누르면 ‘상·하체 분리각’ 같은 말뜻이 바로 열려요.",
                  "오른쪽 위 km/h · mph 버튼으로 속도 단위를 바꿔요.",
                  "빠른 기록 · 약점 지도에서 공마다 칸과 결과를 눌러 9분할 존 기록을 쌓아요.",
                  "영상 진단(개발 중)에서 스마트폰 측면 영상 1개로 회전 타이밍을 참고용으로 확인해요.",
                ]}
              />
              <Tags items={["용어 설명", "km/h ↔ mph 전환", "9분할 존 기록"]} />
              <Go>영상 진단 · 기록 열기</Go>
            </CardLink>
          </div>

          {/* 화면 빠른 바로가기 */}
          <div className="grid grid-cols-4 gap-3 max-desktop:grid-cols-2 max-tablet:grid-cols-1" aria-label="빠른 바로가기">
            {[
              { n: "01", t: "동작 탐색", d: `기록 ${fmtCount(total)}건 필터 · 정렬`, href: "/explore" },
              { n: "02", t: "동작 비교 · 3D", d: "3D 모션 재생 · 1:1 맞비교", href: `/trial/${sample.id}` },
              { n: "03", t: "연쇄 패턴 분석", d: "단계별 통과율 · 리그 × 구속대 열지도", href: "/patterns" },
              { n: "04", t: "영상 진단 · 기록", d: "영상 진단(개발 중) · 9분할 존 기록", href: "/analyze" },
            ].map((s) => (
              <CardLink key={s.n} href={s.href} pad="sm" className="group gap-1">
                <span className="flex items-center justify-between font-mono text-sup tabular-nums text-ink-3">
                  {s.n}
                  <Arrow />
                </span>
                <span className="text-h4 text-ink">{s.t}</span>
                <span className="text-sup text-ink-3">{s.d}</span>
              </CardLink>
            ))}
          </div>
        </section>

        {/* 2. 추천 순서 */}
        <section id="tour" className="flex scroll-mt-28 flex-col gap-4" aria-labelledby="tour-title">
          <SectionTitle id="tour-title" title="추천 순서" sub="아래 순서대로 열면 데이터가 화면으로 이어지는 흐름을 자연스럽게 익힐 수 있어요." />
          <ol className="grid grid-cols-3 gap-3 max-desktop:grid-cols-2 max-tablet:grid-cols-1">
            {[
              { n: "1", title: "사용 방법 확인", body: "위 카드에서 내 역할에 맞는 시작 화면을 골라요.", href: "#usage" },
              { n: "2", title: "대표 투구 열기", body: "재생을 눌러 3D 동작과 옆 패널 ‘강점 · 약점’ 탭을 봐요.", href: `/trial/${sample.id}` },
              { n: "3", title: "힘 전달 모드 전환", body: "3D 상단 버튼으로 몸 안 에너지 이동을 확인해요.", href: `/trial/${sample.id}` },
              { n: "4", title: "동작 탐색 1:1 비교", body: "순서 역전 기록과 정상 기록을 골라 나란히 비교해요.", href: "/explore?br=1" },
              { n: "5", title: "연쇄 패턴 점검", body: "어느 리그 · 구속대에서 순서 이탈이 많은지 확인해요.", href: "/patterns" },
              { n: "6", title: "내 기록 쌓기", body: "빠른 기록으로 공마다 칸과 결과를 남기고, 영상 진단(개발 중)은 참고로 봐요.", href: "/report" },
            ].map((step) => (
              <li key={step.n}>
                {step.href.startsWith("#") ? (
                  <a href={step.href} className="card card-sm card-interactive flex h-full flex-col gap-2">
                    <span className="flex size-6 items-center justify-center rounded-full bg-brand font-mono text-[12px] font-bold text-on-brand">
                      {step.n}
                    </span>
                    <strong className="text-h4 text-ink">{step.title}</strong>
                    <span className="text-[13px] leading-relaxed text-ink-2">{step.body}</span>
                  </a>
                ) : (
                  <CardLink href={step.href} pad="sm" className="group h-full gap-2">
                    <span className="flex items-center justify-between">
                      <span className="flex size-6 items-center justify-center rounded-full bg-brand font-mono text-[12px] font-bold text-on-brand">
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

        {/* 3. 숫자 읽는 법 (실데이터 live 예시 통합) */}
        <section id="read" className="flex scroll-mt-28 flex-col gap-4" aria-labelledby="read-title">
          <SectionTitle
            id="read-title"
            title="숫자 읽는 법"
            sub={`모든 화면이 같은 기준과 표시를 써요. 예시는 대표 투구 #${shortId(sample.id)}와 전체 측정 기록으로 바로 계산했어요.`}
          />
          <div className="grid grid-cols-2 gap-4 max-desktop:grid-cols-1">
            {/* 근거 라벨 */}
            <article className="card card-p flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-h3 text-ink">근거 라벨</h3>
                <GuideButton className="btn btn-g btn-sm">용어 사전 · 단축키 →</GuideButton>
              </div>
              <p className="text-[13.5px] leading-relaxed text-ink-2">화면의 모든 숫자 옆에 값을 얻은 방식이 붙어요.</p>
              <ul className="flex flex-col gap-2 text-[13.5px] text-ink-2">
                <li className="card-inset flex items-center gap-3 px-3 py-2">
                  <EvidenceBadge kind="실측" />
                  <span>장비가 직접 잰 값 — 구속, 타구 속도, 배트 센서 속도, 지면 반력</span>
                </li>
                <li className="card-inset flex items-center gap-3 px-3 py-2">
                  <EvidenceBadge kind="계산" />
                  <span>실측 좌표로 계산한 값 — 관절 각도, 회전 순서, 부위 사이 간격, 백분위</span>
                </li>
                <li className="card-inset flex items-center gap-3 px-3 py-2">
                  <EvidenceBadge kind="추정" />
                  <span>근사나 AI 모델로 추론한 값 — 분절 운동 에너지, 영상 진단 결과 전부</span>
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
                같은 리그 · 비슷한 구속대 비교군에서 내 위치를 보여 줘요. 회색 막대가 10~90%, 세로 눈금이 중앙값, 점이 이 기록이에요.
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <StatusMark status="in" />
                <StatusMark status="edge" />
                <StatusMark status="out" />
              </div>
              <div className="card-inset flex flex-col gap-2 px-3.5 py-3">
                <div className="flex flex-wrap items-center gap-1.5 text-sup text-ink-3">
                  <EvidenceBadge kind="계산" />
                  <TermTip term="knee">착지 시 앞무릎 각도</TermTip>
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
              <p className="text-sup text-ink-3">범위 이탈은 좋지 않다는 뜻이 아니라 비교군에서 흔하지 않은 값이라는 뜻이에요.</p>
            </article>

            {/* 힘 전달 순서 */}
            <article className="card card-p flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-h3 text-ink">
                  <TermTip term="chain">힘 전달 순서</TermTip>
                </h3>
                <ButtonLink href="/explore" variant="ghost" size="sm">
                  탐색 열기 →
                </ButtonLink>
              </div>
              <p className="text-[13.5px] leading-relaxed text-ink-2">
                손 최고 속도 순간을 0 ms로 두고 골반 · 몸통 · 팔이 언제 최고 속도에 닿았는지 점으로 찍어요. 앞 부위보다 뒤 부위가 먼저 최고 속도에 닿으면 순서 역전이에요.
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
                  <EvidenceBadge kind="계산" /> 부위별 최고 속도 시점 실제 예시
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
                <h3 className="text-h3 text-ink">정상 연쇄 비율</h3>
                <ButtonLink href="/patterns" variant="ghost" size="sm">
                  패턴 열기 →
                </ButtonLink>
              </div>
              <p className="text-[13.5px] leading-relaxed text-ink-2">
                골반이 몸통보다, 몸통이 팔보다 먼저 최고 속도에 닿은 기록의 비율이에요. 두 부위가 같은 프레임(0 ms 차이)에 닿으면 순서를 지킨 것으로 세요.
              </p>
              <div className="card-inset flex flex-col gap-2.5 px-3.5 py-3">
                <span className="flex items-center gap-1.5 text-sup text-ink-3">
                  <EvidenceBadge kind="계산" /> 측정 기록 {fmtCount(total)}건 집계
                </span>
                <FunnelBar label="투구" count={pitchFunnel.stage3} total={pitchFunnel.total} unit="구" />
                <FunnelBar label="타격" count={swingFunnel.stage3} total={swingFunnel.total} unit="스윙" />
              </div>
              <p className="text-sup text-ink-3">
                백분위는 전체 측정 선수 중 이 값보다 작은 비율이에요. 옆 패널 ‘강점 · 약점’ 탭과 ‘코칭 · 전체 보기’에서는 그 선수의 기록을 모두 뺀 분포로 계산해요.
              </p>
            </article>
          </div>
        </section>

        {/* 4. 화면 안내 (번호 핀 스크린샷 가이드) */}
        <section id="pages" className="flex scroll-mt-28 flex-col gap-4" aria-labelledby="pages-title">
          <SectionTitle
            id="pages-title"
            title="화면 안내"
            sub="실제 화면에 번호를 붙였어요. 번호나 설명을 누르거나 포인터를 두면 해당 위치가 강조돼요."
          />
          <ScreenWalkthrough />
        </section>

        {/* 5. 3D 보기와 옆 패널 */}
        <section id="modes" className="flex scroll-mt-28 flex-col gap-4" aria-labelledby="modes-title">
          <SectionTitle
            id="modes-title"
            title="3D 보기와 옆 패널"
            sub="동작 비교 화면의 3D 선수는 하나지만, 보기 모드와 옆 패널 탭을 바꾸면 서로 다른 데이터를 보여 줘요."
          />
          <ViewerShowcase sampleKmh={sample.kmh} />
        </section>

        {/* 6. 서비스 구조 */}
        <section id="structure" className="flex scroll-mt-28 flex-col gap-4" aria-labelledby="structure-title">
          <SectionTitle
            id="structure-title"
            title="서비스 구조"
            sub="세 단계로 움직여요. 야구 중계로 치면 경기 녹화, 기록지 정리, 중계 그래픽이에요."
          />
          <div className="grid grid-cols-[minmax(0,1fr)_28px_minmax(0,1fr)_28px_minmax(0,1fr)] items-stretch max-desktop:grid-cols-1">
            <article className="card card-p flex flex-col gap-2">
              <Badge tone="brand" className="self-start">
                1단계
              </Badge>
              <h3 className="text-h3 text-ink">측정</h3>
              <ul className="flex list-disc flex-col gap-1 pl-4 text-[13.5px] leading-relaxed text-ink-2">
                <li>모션캡처 카메라로 관절 · 마커 3D 좌표를 초당 360회 촬영</li>
                <li>바닥 힘판으로 발이 땅을 미는 힘을 초당 1,080회 측정</li>
                <li>Driveline 공개 OpenBiomechanics 데이터 사용</li>
              </ul>
              <p className="mt-auto pt-2 text-sup text-ink-3">비유: 경기 녹화 원본 영상</p>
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
                <li>개발 PC에서 기록 1건당 파일 1쌍(.bin · .json)으로 결합</li>
                <li>회전 순서 · 간격 · 각도 요약표와 코칭 분석 결과 미리 생성</li>
                <li>사이트 접속 때마다 다시 계산하지 않아 응답이 빠름</li>
              </ul>
              <p className="mt-auto pt-2 text-sup text-ink-3">비유: 기록원이 정리한 공식 기록지</p>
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
                <li>목록과 전체 통계는 서버가 요약표로 바로 그려 보냄</li>
                <li>3D 화면을 열 때만 해당 기록 파일 1건을 내려받아 재생</li>
                <li>큰 파일은 필요할 때만 받음</li>
              </ul>
              <p className="mt-auto pt-2 text-sup text-ink-3">비유: 중계 화면 그래픽</p>
            </article>
          </div>
          <div className="rounded-card border border-dashed border-gold/50 bg-gold/[0.05] px-4 py-3.5 text-[13.5px] leading-relaxed text-ink-2">
            <strong className="font-semibold text-gold">내 기록은 반대로 흘러요.</strong> 영상 진단(개발 중)에 넣은 영상은 내 기기 안에서만 분석하고 서버로 보내지 않아요.
            추정한 숫자와 빠른 기록만 이 기기에 먼저 저장하고, 클라우드 설정이 켜져 있으면 익명 계정 공간에도 동기화해요.
          </div>
        </section>

        {/* 6. 데이터 출처 */}
        <section id="source" className="flex scroll-mt-28 flex-col gap-5" aria-labelledby="source-title">
          <SectionTitle
            id="source-title"
            title="데이터 출처"
            sub="측정 데이터는 미국 야구 훈련 기관 Driveline이 연구용으로 공개한 OpenBiomechanics Project(OBP) 한 곳에서 가져왔어요."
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
                <dt className="font-semibold text-ink-3">사용 버전</dt>
                <dd className="text-ink max-tablet:mb-2">
                  GitHub 릴리스 <code className="rounded-inner bg-raised px-1.5 py-0.5 font-mono text-[12px]">dataset-v1</code> (고정 배포판)
                </dd>
                <dt className="font-semibold text-ink-3">데이터 규모</dt>
                <dd className="text-ink max-tablet:mb-2">
                  투구 직구 {fmtCount(pitchCount)}구(선수 100명, 대학 {fmtCount(pitchCollege)}건) · 타격 스윙 {fmtCount(swingCount)}개(선수 98명, 대학 {fmtCount(swingCollege)}건)
                </dd>
                <dt className="font-semibold text-ink-3">측정 환경</dt>
                <dd className="leading-relaxed text-ink-2 max-tablet:mb-2">
                  반사 마커 모션캡처(초당 360회)와 바닥 힘판(초당 1,080회)으로 쟀어요. 투구는 힘판 3개 마운드, 타격은 힘판 4개 타석과 마커 10개 배트를 썼고, 공은 약 95 km/h(59 mph) 피칭 머신이 던졌어요.
                </dd>
                <dt className="font-semibold text-ink-3">이용 조건</dt>
                <dd className="leading-relaxed text-ink-2">
                  CC BY-NC-SA 4.0 (출처 표시 · 비상업 · 동일 조건 공유). 프로 구단과 금융 분석 회사의 직원 · 계약자는 쓸 수 없어요. 연구 윤리 승인 Western IRB WB-DLR-115.
                </dd>
              </dl>
            </article>

            <article className="card card-p flex flex-col gap-2.5" aria-label="원본에서 화면까지 가공 흐름">
              <h3 className="text-h3 text-ink">가공 흐름</h3>
              <div className="card-inset flex flex-col gap-1 px-3.5 py-2.5">
                <Badge className="self-start">수집 1</Badge>
                <strong className="text-h4 text-ink">GitHub 릴리스 묶음 (zip)</strong>
                <span className="text-sup text-ink-3">
                  대용량 시계열 파일. 예: <code className="font-mono">pitching_landmarks.zip</code>
                </span>
              </div>
              <div className="card-inset flex flex-col gap-1 px-3.5 py-2.5">
                <Badge className="self-start">수집 2</Badge>
                <strong className="text-h4 text-ink">GitHub 저장소 표 (csv)</strong>
                <span className="text-sup text-ink-3">
                  요약 · 선수 정보 표. 예: <code className="font-mono">metadata.csv</code>
                </span>
              </div>
              <p className="text-center text-sup text-ink-3" aria-hidden="true">
                ↓ 개발 PC 사전 정리
              </p>
              <div className="card-inset flex flex-col gap-1 border-brand-border px-3.5 py-2.5">
                <Badge tone="brand" className="self-start">
                  가공 결과
                </Badge>
                <strong className="text-h4 text-ink">기록 파일 {fmtCount(total)}개 · 요약표 · 코칭 자료</strong>
                <span className="text-sup text-ink-3">원본 숫자는 그대로 두고, 묶고 요약하고 비교 분포만 계산해요.</span>
              </div>
              <p className="text-center text-sup text-ink-3" aria-hidden="true">
                ↓
              </p>
              <div className="card-inset flex flex-col gap-1 px-3.5 py-2.5">
                <Badge className="self-start">화면</Badge>
                <strong className="text-h4 text-ink">개요 · 동작 탐색 · 동작 비교 · 연쇄 패턴</strong>
              </div>
            </article>
          </div>

          <div className="flex flex-col gap-2.5">
            <div>
              <h3 className="text-h3 text-ink">공식 파일 목록</h3>
              <p className="mt-0.5 text-sup text-ink-3">
                원본 저장소의 공식 파일 이름 그대로예요. 투구 파일은 <code className="font-mono">pitching_</code>, 타격 파일은 <code className="font-mono">hitting_</code>으로 시작해요.
              </p>
            </div>
            <div className="card overflow-hidden">
              <TableRegion label="OBP 공식 파일 목록과 서비스 활용">
                <table className="tbl tbl-responsive">
                  <caption className="sr-only">OpenBiomechanics 공식 파일별 내용, 용량, 활용 방식, 사용 화면</caption>
                  <thead>
                    <tr>
                      <th scope="col">공식 파일</th>
                      <th scope="col">내용</th>
                      <th scope="col">수집 경로 · 크기</th>
                      <th scope="col">서비스 활용</th>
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
                        <td data-label="서비스 활용" className="h-auto! py-3! whitespace-normal! text-ink-2">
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
          </div>

          <div className="grid grid-cols-2 gap-4 max-tablet:grid-cols-1">
            <article className="card card-p flex flex-col gap-1.5">
              <h3 className="text-h3 text-ink">미사용 원본 파일</h3>
              <p className="text-[13.5px] leading-relaxed text-ink-2">
                <code className="rounded-inner bg-raised px-1.5 py-0.5 font-mono text-[12px] text-ink">pitching_forces_moments</code>(관절 힘 · 회전력, 87 MB)는 내려받기만 하고 화면에 쓰지 않아요. 타격용 에너지 · 관절 힘 파일은 OBP 공식 판에 없어요.
              </p>
            </article>
            <article className="card card-p flex flex-col gap-1.5">
              <h3 className="text-h3 text-ink">OBP 외 데이터</h3>
              <p className="text-[13.5px] leading-relaxed text-ink-2">
                3D 선수의 체형과 유니폼은 OBP에 없어 따로 만든 모델이에요. 영상 진단(개발 중)과 빠른 기록은 사용자가 직접 남긴 데이터라 OBP와 섞이지 않아요.
              </p>
            </article>
          </div>
        </section>

        {/* 8. 데이터 연결도 */}
        <section id="data" className="flex scroll-mt-28 flex-col gap-4" aria-labelledby="data-title">
          <SectionTitle
            id="data-title"
            title="데이터 연결도"
            sub="왼쪽 데이터 여섯 가지와 오른쪽 화면 여섯 개의 관계예요. 아무 상자나 누르면 이어진 경로만 남아요."
          />
          <DataScreenMap total={total} />
        </section>

        {/* 9. 화면 요소별 데이터 */}
        <section id="elements" className="flex scroll-mt-28 flex-col gap-4" aria-labelledby="elements-title">
          <SectionTitle
            id="elements-title"
            title="화면 요소별 데이터"
            sub="화면을 고르면 보이는 요소 하나하나가 어떤 원재료에서 어떤 계산을 거쳐 그려지는지 볼 수 있어요."
          />
          <ElementMap total={total} />
          <div className="card card-sm flex flex-wrap items-center justify-between gap-3">
            <p className="text-[13.5px] leading-relaxed text-ink-2">
              동작 파일 열 구성, 저장소 계층, 계산 규칙과 정합성 점검 결과까지 더 자세히 볼 수 있어요.
            </p>
            <ButtonLink href="/method" variant="secondary" size="md">
              데이터 · 계산 방법 자세히 →
            </ButtonLink>
          </div>
        </section>

        {/* 10. 구단 활용 */}
        <section id="pro" className="flex scroll-mt-28 flex-col gap-5" aria-labelledby="pro-title">
          <SectionTitle
            id="pro-title"
            title="구단 활용"
            sub="지금 서비스는 공개 데이터로 만든 비상업 서비스예요. 프로 구단이 직접 운영한다면 필요한 수집 방식과 구조를 제안으로 정리했어요."
          />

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

          <div className="flex flex-col gap-2.5">
            <h3 className="text-h3 text-ink">구조 비교</h3>
            <figure className="card card-sm flex flex-col gap-2.5">
              <div
                className="card-inset overflow-x-auto p-3"
                role="region"
                aria-label="지금 서비스 구조와 구단 운영 제안 구조 비교 그림"
                tabIndex={0}
              >
                <svg
                  viewBox="0 0 1100 330"
                  className="block h-auto w-full min-w-[820px]"
                  role="img"
                  aria-label="지금 서비스는 공개 데이터를 수동으로 한 번 정리해 공개 저장소에 두고, 구단 운영은 매일 자동으로 수집해 구단 전용 저장소에 권한별로 보관하며 같은 화면 구조를 쓴다."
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
                  <text x="578" y="86" fill="var(--text-secondary)" fontSize="12">누구나 읽을 수 있음</text>
                  <text x="578" y="104" fill="var(--text-secondary)" fontSize="12">기준 = 공개 선수 {fmtCount(total)}건</text>
                  <path d="M782,78 H834" stroke="var(--text-tertiary)" strokeWidth="1.5" fill="none" markerEnd="url(#club-pa)" />

                  <rect x="838" y="38" width="250" height="80" rx="12" fill="var(--bg-surface)" stroke="var(--border-strong)" strokeWidth="1.2" />
                  <text x="854" y="66" fill="var(--text-primary)" fontSize="14" fontWeight="700">화면 6개</text>
                  <text x="854" y="86" fill="var(--text-secondary)" fontSize="12">공용 분석 화면</text>
                  <text x="854" y="104" fill="var(--text-secondary)" fontSize="12">내 기록만 본인 전용</text>

                  <text x="10" y="176" fill="var(--text-tertiary)" fontSize="13" fontWeight="700">구단 운영 (제안)</text>
                  <text x="150" y="176" fill="var(--brand-primary)" fontSize="12" fontWeight="700">붉은 테두리: 바뀌는 부분</text>

                  <rect x="10" y="188" width="220" height="130" rx="12" fill="var(--bg-surface)" stroke="var(--brand-primary)" strokeWidth="1.8" />
                  <text x="26" y="214" fill="var(--text-primary)" fontSize="14" fontWeight="700">구단 자체 데이터</text>
                  <text x="26" y="236" fill="var(--text-secondary)" fontSize="12">경기장 · 불펜 카메라</text>
                  <text x="26" y="254" fill="var(--text-secondary)" fontSize="12">실험실 정밀 평가</text>
                  <text x="26" y="272" fill="var(--text-secondary)" fontSize="12">공 · 타구 추적 장비</text>
                  <text x="26" y="290" fill="var(--text-secondary)" fontSize="12">센서 · 영상 · 선수 정보</text>
                  <path d="M230,253 H282" stroke="var(--text-tertiary)" strokeWidth="1.5" fill="none" markerEnd="url(#club-pa)" />

                  <rect x="286" y="188" width="220" height="130" rx="12" fill="var(--bg-surface)" stroke="var(--brand-primary)" strokeWidth="1.8" />
                  <text x="302" y="214" fill="var(--text-primary)" fontSize="14" fontWeight="700">자동 수집 · 정리</text>
                  <text x="302" y="236" fill="var(--text-secondary)" fontSize="12">경기 · 훈련 뒤 매일 실행</text>
                  <text x="302" y="254" fill="var(--text-secondary)" fontSize="12">투구별 동작 + 결과 연결</text>
                  <text x="302" y="272" fill="var(--text-secondary)" fontSize="12">측정 방식별 기준 분리</text>
                  <text x="302" y="290" fill="var(--text-secondary)" fontSize="12">이상값 자동 점검</text>
                  <path d="M506,253 H558" stroke="var(--text-tertiary)" strokeWidth="1.5" fill="none" markerEnd="url(#club-pa)" />

                  <rect x="562" y="188" width="220" height="130" rx="12" fill="var(--bg-surface)" stroke="var(--brand-primary)" strokeWidth="1.8" />
                  <text x="578" y="214" fill="var(--text-primary)" fontSize="14" fontWeight="700">구단 전용 저장소</text>
                  <text x="578" y="236" fill="var(--text-secondary)" fontSize="12">로그인 필수 · 외부 차단</text>
                  <text x="578" y="254" fill="var(--text-secondary)" fontSize="12">선수 · 코치 · 분석팀 권한</text>
                  <text x="578" y="272" fill="var(--text-secondary)" fontSize="12">기준 = 우리 선수 · 리그</text>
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
                화면과 계산 구조는 그대로 두고 데이터 수집 경로, 전용 저장소, 비교 기준만 바꾸는 설계예요.
              </figcaption>
            </figure>
          </div>

          <div className="flex flex-col gap-2.5">
            <h3 className="text-h3 text-ink">달라지는 점</h3>
            <div className="card overflow-hidden">
              <TableRegion label="지금 서비스와 구단 운영 비교표">
                <table className="tbl tbl-responsive">
                  <caption className="sr-only">지금 서비스와 구단 운영의 항목별 차이</caption>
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
            <div className="rounded-card border border-gold/40 bg-gold/[0.06] px-4 py-3 text-[13.5px] leading-relaxed text-ink-2">
              <strong className="font-semibold text-gold">해석 주의.</strong> 지금 화면의 코칭 문구는 측정 선수 사이에서 함께 움직인 경향을 설명해요.
              특정 동작을 고쳤을 때 결과가 바뀐다고 단정하지 않으며, 처방용으로 쓰려면 같은 선수의 장기 추적 데이터로 별도 검증이 필요해요.
            </div>
          </div>
        </section>

        {/* 11. 자주 묻는 질문 */}
        <section id="faq" className="flex scroll-mt-28 flex-col gap-3" aria-labelledby="faq-title">
          <SectionTitle id="faq-title" title="자주 묻는 질문" />
          <div className="flex flex-col gap-2">
            {[
              {
                q: "측정 선수는 프로인가요?",
                a: `아니에요. 고교 · 대학 · 독립리그 · 마이너리그 선수 198명이에요. 대학 선수 비중이 가장 높으며(투구 ${fmtCount(pitchCollege)}건 · 타격 ${fmtCount(swingCollege)}건) 메이저리그 선수는 없어요.`,
              },
              {
                q: "타격 기록은 실제 투수 공을 친 건가요?",
                a: "아니에요. 측정 타격은 모두 약 95 km/h(59 mph) 피칭 머신 공을 친 기록이에요. 구종 · 코스별 기록은 측정 데이터로 추정하지 않고, 빠른 기록에서 직접 쌓은 내 기록으로만 보여 줘요.",
              },
              {
                q: "영상 진단은 지금 써도 되나요?",
                a: "아직 개발 중이에요. 컴퓨터로 렌더링한 검증 영상에서는 앞발 착지 뒤 타이밍이 측정값과 가깝게 나왔지만, 실제 휴대폰 촬영 영상의 오차 검증이 남아 있어요. 지금은 참고용으로만 보고 판단은 동작 비교 화면의 측정 데이터로 해 주세요.",
              },
              {
                q: "영상 진단에서는 왜 힘의 크기가 안 나오나요?",
                a: "스마트폰 영상 1개로는 신체 질량과 바닥 반력을 잴 수 없어요. 그래서 회전 순서와 타이밍만 계산해 모두 ‘추정’으로 표시해요. 힘의 크기는 실험실 힘판 데이터가 있는 동작 비교 화면에서만 확인해요.",
              },
              {
                q: "강점 · 약점 탭과 약점 지도는 무슨 뜻인가요?",
                a: "동작 비교의 ‘강점 · 약점’ 탭은 측정 선수 사이에서 빠른 선수 쪽 방향으로 상위 30%(강한 부분) · 하위 30%(보완해 볼 부분)이면서 반복 오차(MDC95)를 넘긴 지표를 뜻해요. 빠른 기록의 약점 지도는 다른 선수와 비교하지 않고 내 기록 안에서 헛스윙이 많은 칸을 보여 줘요. 둘 다 인과 관계나 처방을 말하지 않아요.",
              },
              {
                q: "내 영상은 어디에 저장되나요?",
                a: "영상 파일은 어디에도 저장하지 않아요. 브라우저 안에서 분석한 뒤 바로 버려요. 추정 숫자와 직접 입력한 값만 이 기기에 먼저 저장하고, 클라우드 설정이 켜져 있으면 내 익명 계정 공간에도 동기화해요. 다른 사람은 볼 수 없어요.",
              },
              {
                q: "데이터를 상업적으로 써도 되나요?",
                a: "안 돼요. 원본 OBP 데이터 라이선스(CC BY-NC-SA 4.0)가 비상업 용도만 허용해요. 이 서비스도 무료 비상업 프로젝트로 운영해요.",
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
                파일 구조, 저장소 계층, 계산 규칙, 정합성 점검 결과는 별도 기술 문서에 정리했어요.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <ButtonLink href="/method" variant="primary">
                데이터 · 계산 방법 자세히 →
              </ButtonLink>
              <ButtonLink href="/explore" variant="secondary">
                동작 탐색 열기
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
        <span className="block h-full rounded-full bg-brand" style={{ width: `${p}%` }} />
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
