"use client";

// 화면별 보는 법: 캡처 번호 핀 ↔ 설명 항목 연동(포인터 호버 · 탭 선택 · 키보드 초점 모두 지원)

import Image from "next/image";
import { useState } from "react";
import { Badge, ButtonLink, cx } from "@/components/ui";

type StepPin = {
  x: number;
  y: number;
  text: string;
};

type ScreenShot = {
  img: string;
  alt: string;
  label?: string;
  steps: StepPin[];
};

type ScreenGuide = {
  key: string;
  title: string;
  routeLabel: string;
  href: string;
  who: string[];
  devNote?: string;
  lead: string;
  shots: ScreenShot[];
  dataFrom: string;
};

const GUIDES: ScreenGuide[] = [
  {
    key: "explore",
    title: "동작 탐색",
    routeLabel: "/explore",
    href: "/explore",
    who: ["코치", "분석 담당"],
    lead: "측정 기록 전체를 표로 훑고 비교할 기록을 고르는 화면이에요.",
    shots: [
      {
        img: "/guide/explore.jpg",
        alt: "동작 탐색 화면. 위쪽에 투구·타격 전환과 리그·투타·구속대 필터, 가운데 요약 카드 4개, 아래 기록 표가 있다.",
        steps: [
          { x: 88, y: 22, text: "오른쪽 위에서 투구 · 타격을 먼저 골라요." },
          { x: 4, y: 30, text: "리그 · 손 · 구속대 · ‘순서 역전만’으로 좁혀요. ‘선수별 대표 1건’을 끄면 모든 반복 기록이 나와요." },
          { x: 25.3, y: 40, text: "요약 카드 4개가 골라 둔 기록의 핵심 숫자를 보여 줘요. 선수 수, 구속, 정상 연쇄 비율, 벌어진 각도예요." },
          { x: 40, y: 66, text: "‘힘 전달 타임라인’은 부위별 최고 속도 시점이에요. 점이 왼쪽부터 차례로 놓이면 순서 정상이에요." },
          { x: 3.5, y: 73, text: "두 건을 체크하면 ‘1:1 맞비교 열기 →’가 열려요. 한 건만 보려면 줄 끝 ‘분석 →’을 눌러요." },
        ],
      },
    ],
    dataFrom: "요약표 + 기록 목록 DB(선수 번호). 필터 · 정렬 · 페이지 상태가 주소에 남아서, 링크를 보내면 같은 화면이 열려요.",
  },
  {
    key: "trial",
    title: "동작 비교 · 3D",
    routeLabel: "/trial/[id]",
    href: "/trial/pitch-1031_2",
    who: ["선수", "코치", "핵심 화면"],
    lead: "기록 한 건을 3D로 돌려 보며 비슷한 선수와 비교하는 화면이에요.",
    shots: [
      {
        img: "/guide/trial.jpg",
        alt: "동작 비교 상단 화면. 왼쪽에 투수 3D 무대와 카메라·모델 버튼, 오른쪽에 강점 · 약점 탭, 아래에 재생 막대가 있다.",
        steps: [
          { x: 42, y: 22, text: "맨 위에서 구속과 비교 대상을 먼저 봐요. 예: 대학 140~150 km/h 투수 25명." },
          { x: 90, y: 25, text: "오른쪽 버튼으로 ‘같은 구속대’와 ‘1:1 맞비교’를 바꿔요." },
          { x: 80, y: 34, text: "3D 위 버튼으로 동작 · 힘 전달 · 운동 에너지 · 지면 반력을 바꿔요." },
          { x: 27, y: 60, text: "3D 선수를 끌어 돌려 봐요. 아래 줄에서 시점(옆 · 앞 · 뒤 · 위 · 상체)과 모델, 자세 고정을 써요." },
          { x: 57.3, y: 47, text: "‘강점 · 약점’ 탭에서 ‘장면 보기’를 누르면 3D가 그 순간으로 이동해요. 위 탭으로 파형과 곡선도 봐요." },
          { x: 3.6, y: 93.4, text: "재생은 기본 0.25×예요. ‘핵심 장면 이동’으로 다리 들기 · 착지 · 놓는 순간으로 바로 가요. 단축키도 쓸 수 있어요: Space(재생), ← →(1프레임)." },
        ],
      },
      {
        img: "/guide/trial2.jpg",
        alt: "동작 비교 하단 화면. 핵심 지표 7개 분포 요약 카드 3개와 아래 코칭 · 전체 보기 탭의 전체 성적표가 있다.",
        label: "아래로 스크롤하면",
        steps: [
          { x: 16, y: 33, text: "요약 카드 3개를 봐요. 핵심 항목 7개 요약, 힘 전달 순서, 골반 → 손 전체 시간이에요." },
          { x: 6, y: 56, text: "‘코칭 · 전체 보기’에서 전체 성적표 · 낮은 항목 · 코스 · 재현성 · 비슷한 선수를 봐요." },
          { x: 64, y: 79, text: "각 줄의 회색 막대가 측정 선수 범위예요. 그 위의 점이 이 기록 값이에요." },
        ],
      },
    ],
    dataFrom: "3D 몸 움직임 + 지면 반력(3D 무대), 요약표(비교군 · 핵심 지표 7개), 코칭 분석 결과(옆 패널 · 전체 보기).",
  },
  {
    key: "patterns",
    title: "연쇄 패턴 분석",
    routeLabel: "/patterns",
    href: "/patterns",
    who: ["코치", "분석 담당"],
    lead: "어느 단계와 리그 · 구속대에서 힘 전달 순서가 많이 끊기는지 보는 화면이에요.",
    shots: [
      {
        img: "/guide/patterns.jpg",
        alt: "연쇄 패턴 분석 화면. 위에 투구·타격 전환과 CSV 내보내기, 가운데 3단계 퍼널과 이탈 요약, 아래 리그 × 구속대 열지도가 있다.",
        steps: [
          { x: 78, y: 22, text: "투구 · 타격을 골라요. 필요하면 ‘CSV 내보내기’로 표를 내려받아요." },
          { x: 31, y: 46, text: "1단계 전체 → 2단계 골반 먼저 → 3단계 몸통 먼저로 줄어드는 막대예요. 줄어든 수가 이탈 기록이에요." },
          { x: 80, y: 38, text: "오른쪽 요약에서 이탈이 많은 구간을 봐요. 버튼을 누르면 그 기록 목록으로 바로 가요." },
          { x: 84, y: 83, text: "색상 표 항목을 바꿔 봐요. 정상 연쇄 비율, 골반 → 몸통 간격, 분리각, 어택 앵글(타격)이에요." },
          { x: 20, y: 93, text: "칸을 누르면 그 리그 · 구속대 목록이 열려요. 5건 미만 칸은 숫자를 숨겨요." },
        ],
      },
    ],
    dataFrom: "서버가 요약표 전체를 한 번 집계하고, 브라우저에는 결과만 보내요.",
  },
  {
    key: "analyze",
    title: "영상 진단 (개발 중)",
    routeLabel: "/analyze",
    href: "/analyze",
    who: ["개발 중", "선수", "사회인야구"],
    devNote: "아직 개발 중이에요. 실제 휴대폰 영상의 오차 검증이 남아 있어 결과가 바뀔 수 있어요.",
    lead: "스마트폰 측면 영상 1개로 회전 순서와 타이밍을 참고용으로 보는 화면이에요.",
    shots: [
      {
        img: "/guide/analyze.jpg",
        alt: "영상 진단 화면. 왼쪽에 투구·타격 선택과 영상 파일 고르기 영역, 오른쪽에 촬영 가이드 도식이 있다.",
        steps: [
          { x: 89, y: 21, text: "오른쪽 위 탭에서 ‘영상 진단’과 ‘빠른 기록 · 약점 지도’를 오가요." },
          { x: 57, y: 33, text: "투구 · 타격을 먼저 골라요." },
          { x: 80, y: 52, text: "오른쪽 가이드대로 찍어요. 가슴 쪽 옆면 90°, 머리~발끝 전신, 고정, 120~240fps 슬로모션이에요." },
          { x: 32, y: 68, text: "‘영상 파일 고르기’를 누르면 이 기기 안에서만 분석해요. 밖으로 보내지 않아요." },
          { x: 54, y: 83, text: "영상이 없으면 ‘측정 선수 3D 기록 먼저 보기 →’를 눌러 기준 동작부터 봐요." },
        ],
      },
    ],
    dataFrom: "내 영상(기기 내 자세 추정), 요약표(측정 선수 분포 · 비슷한 측정 선수 3명), 코칭 자료(영상 지표 신뢰 기준). 결과는 모두 추정이며 힘의 크기는 표시하지 않아요.",
  },
  {
    key: "report",
    title: "빠른 기록 · 약점 지도",
    routeLabel: "/report",
    href: "/report",
    who: ["선수", "사회인야구", "경기 · 연습"],
    lead: "영상 없이 공마다 칸과 결과를 눌러 내 헛스윙 · 제구 지도를 만드는 화면이에요.",
    shots: [
      {
        img: "/guide/report.jpg",
        alt: "빠른 기록 · 약점 지도 화면. 왼쪽에 9분할 존 빠른 기록 패드와 결과 버튼, 오른쪽에 내 약점 · 강점 지도가 있다.",
        steps: [
          { x: 42, y: 33, text: "‘타자 스윙’과 ‘투수 제구’ 중 기록할 대상을 골라요." },
          { x: 5.5, y: 44, text: "타석 · 상황 · 구종을 한 번 고르면 다음 공에도 그대로 남아요." },
          { x: 15, y: 73, text: "타자는 공이 들어온 칸을 눌러요. 투수는 노린 칸을 먼저 눌러요." },
          { x: 37, y: 62, text: "결과 6개(지켜봄 · 헛스윙 · 파울 · 약한/보통/강한 타구)를 누르면 바로 저장돼요. 실수하면 ‘방금 기록 되돌리기’를 눌러요." },
          { x: 64, y: 55, text: "존 안 스윙 50개(구종 100개)와 헛스윙 · 맞힌 스윙 각 5개 이상이 쌓여야 해요. 조건이 차면 오른쪽 지도에 헛스윙이 많은 칸과 적은 칸이 표시돼요." },
        ],
      },
    ],
    dataFrom: "내 기록만 써요. 다른 선수와 비교하지 않고 내 평균 헛스윙률을 기준으로 계산해요.",
  },
];

// 개별 스크린샷 블록: 핀과 번호 목록의 강조 상태를 독립 관리
function ShotBlock({ guide, shotIndex }: { guide: ScreenGuide; shotIndex: number }) {
  const shot = guide.shots[shotIndex];
  const [active, setActive] = useState<number | null>(null);

  return (
    <div className="grid grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] items-start gap-5 max-desktop:grid-cols-1">
      <div className="flex flex-col gap-2">
        {shot.label && <p className="text-sup font-semibold text-ink-3">{shot.label}</p>}
        <figure className="relative overflow-hidden rounded-card border border-line-default bg-canvas shadow-card">
          <Image
            src={shot.img}
            alt={shot.alt}
            width={1280}
            height={860}
            sizes="(max-width: 1120px) 100vw, 55vw"
            className="block h-auto w-full"
          />
          {shot.steps.map((s, i) => {
            const on = active === i;
            return (
              <button
                key={i}
                type="button"
                aria-label={`${guide.title} ${i + 1}번 설명 강조`}
                aria-pressed={on}
                onMouseEnter={() => setActive(i)}
                onMouseLeave={() => setActive((cur) => (cur === i ? null : cur))}
                onFocus={() => setActive(i)}
                onBlur={() => setActive((cur) => (cur === i ? null : cur))}
                onClick={() => setActive((cur) => (cur === i ? null : i))}
                style={{ left: `clamp(14px, ${s.x}%, calc(100% - 14px))`, top: `clamp(14px, ${s.y}%, calc(100% - 14px))` }}
                className={cx(
                  "absolute -translate-x-1/2 -translate-y-1/2 flex size-7 items-center justify-center rounded-full bg-brand font-mono text-[13px] font-bold text-on-brand shadow-[0_0_0_2.5px_rgba(240,240,245,0.92),0_4px_12px_rgba(0,0,0,0.65)] transition-transform duration-150 ease-out max-tablet:size-6 max-tablet:text-[11px]",
                  on ? "z-10 scale-125 ring-2 ring-gold" : "hover:scale-110",
                )}
              >
                {i + 1}
              </button>
            );
          })}
        </figure>
      </div>

      <ol className="flex flex-col gap-1.5">
        {shot.steps.map((s, i) => {
          const on = active === i;
          return (
            <li key={i}>
              <button
                type="button"
                onMouseEnter={() => setActive(i)}
                onMouseLeave={() => setActive((cur) => (cur === i ? null : cur))}
                onFocus={() => setActive(i)}
                onBlur={() => setActive((cur) => (cur === i ? null : cur))}
                onClick={() => setActive((cur) => (cur === i ? null : i))}
                className={cx(
                  "grid w-full grid-cols-[26px_minmax(0,1fr)] items-start gap-2.5 rounded-el px-2.5 py-2 text-left text-[13.5px] leading-relaxed transition-colors duration-150 ease-out",
                  on ? "bg-raised text-ink" : "text-ink-2 hover:bg-white/[0.03]",
                )}
              >
                <span
                  aria-hidden="true"
                  className={cx(
                    "mt-0.5 flex size-6 items-center justify-center rounded-full font-mono text-[12px] font-bold",
                    on ? "bg-brand text-on-brand" : "bg-raised text-ink",
                  )}
                >
                  {i + 1}
                </span>
                <span>{s.text}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

export default function ScreenWalkthrough() {
  return (
    <div className="flex flex-col gap-5">
      {GUIDES.map((g) => (
        <article key={g.key} className="card card-p flex flex-col gap-4 max-tablet:p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 flex-col gap-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-h3 text-ink">{g.title}</h3>
                <code className="rounded-inner bg-raised px-2 py-0.5 font-mono text-[12px] text-ink-3">{g.routeLabel}</code>
                {g.who.map((w) => (
                  <Badge key={w} tone={w === "개발 중" ? "brand" : "neutral"}>
                    {w}
                  </Badge>
                ))}
              </div>
              <p className="text-[14px] leading-relaxed text-ink-2">{g.lead}</p>
              {g.devNote && <p className="text-sup text-gold">{g.devNote}</p>}
            </div>
            <ButtonLink href={g.href} size="md" variant="secondary">
              실제 화면 열기 →
            </ButtonLink>
          </div>

          <div className="flex flex-col gap-5">
            {g.shots.map((_, i) => (
              <ShotBlock key={`${g.key}-${i}`} guide={g} shotIndex={i} />
            ))}
          </div>

          <details className="card-inset group">
            <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-2 px-3.5 py-2 text-sup font-semibold text-ink-3 transition-colors duration-150 hover:text-ink [&::-webkit-details-marker]:hidden">
              <span>이 화면이 쓰는 데이터 자세히 보기</span>
              <span className="transition-transform duration-150 ease-out group-open:rotate-180" aria-hidden="true">
                ▾
              </span>
            </summary>
            <p className="border-t border-line px-3.5 py-2.5 text-sup leading-relaxed text-ink-2">{g.dataFrom}</p>
          </details>
        </article>
      ))}
    </div>
  );
}
