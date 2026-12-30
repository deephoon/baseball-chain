"use client";

// 화면별 보는 법: 캡처 번호 핀 ↔ 설명 항목 연동(포인터 호버 · 탭 선택 · 키보드 초점 지원)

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
    title: "기록 찾기",
    routeLabel: "/explore",
    href: "/explore",
    who: ["코치", "분석 담당"],
    lead: "전체 측정 기록을 표로 찾아보고 비교할 대상을 고르는 화면입니다.",
    shots: [
      {
        img: "/guide/explore.jpg",
        alt: "기록 찾기 화면: 상단 투구 · 타격 전환과 리그 · 투타 · 구속대 필터, 중앙 요약 4칸, 하단 기록 표",
        steps: [
          { x: 85.4, y: 18.1, text: "오른쪽 위에서 투구와 타격을 고릅니다." },
          { x: 58, y: 23.8, text: "리그 · 손 · 구속대 · ‘어긋난 기록만’ 필터를 겁니다. ‘선수당 1건’을 끄면 반복 기록까지 모두 표시합니다." },
          { x: 25.3, y: 37.9, text: "요약 4칸에서 현재 필터에 해당하는 선수 수, 구속 중앙값, 순서 일치율, 최대 분리각 중앙값을 보여 줍니다." },
          { x: 41.2, y: 55.4, text: "‘힘 전달 타임라인’은 부위별 최고 속도 시점을 보여 줍니다. 왼쪽부터 차례로 놓이면 순서대로입니다." },
          { x: 3.4, y: 71.1, text: "기록 2건을 체크하면 ‘1:1 비교 열기 →’ 버튼이 켜집니다. 기록 1건만 보려면 줄 끝의 ‘분석 →’을 누릅니다." },
        ],
      },
    ],
    dataFrom: "기준표와 기록 목록 DB(선수 번호)를 씁니다. 필터 · 정렬 · 페이지 상태가 URL에 그대로 남아 링크를 공유하면 같은 화면이 열립니다.",
  },
  {
    key: "trial",
    title: "3D 동작 비교",
    routeLabel: "/trial/[id]",
    href: "/trial/pitch-1031_2",
    who: ["선수", "코치", "핵심 화면"],
    lead: "기록 1건의 3D 재생, 비교군 위치, 코칭 분석을 한곳에서 보는 화면입니다.",
    shots: [
      {
        img: "/guide/trial.jpg",
        alt: "3D 동작 비교 상단 화면: 왼쪽 투수 3D 화면과 카메라 · 모델 버튼, 오른쪽 강점 · 약점 탭, 하단 재생 막대",
        steps: [
          { x: 17.4, y: 13.6, text: "위쪽에서 구속과 비교군 기준을 확인합니다(예: 대학 140~150 km/h 투수 기록 93건)." },
          { x: 80, y: 23.9, text: "오른쪽 버튼으로 ‘같은 구속대’와 ‘1:1 비교’를 오갑니다." },
          { x: 78.4, y: 29.5, text: "3D 위쪽 버튼으로 동작 · 힘 전달 · 운동 에너지 · 지면 반력 모드를 바꿉니다." },
          { x: 9.2, y: 59.9, text: "3D 화면을 드래그해 돌려 볼 수 있습니다. Ctrl(Mac은 ⌘)을 누른 채 휠을 굴리면 확대됩니다. 아래쪽 줄에서 시점(옆 · 앞 · 뒤 · 위 · 상체), 모델, 현재 자세 고정을 조절합니다." },
          { x: 63.6, y: 35.3, text: "‘강점 · 약점’ 탭에서 ‘장면 보기’를 누르면 3D 화면이 그 시점으로 이동합니다. 위쪽 탭으로 그래프와 곡선 보기로 바꿉니다." },
          { x: 86.5, y: 93, text: "기본 재생 속도는 0.25×입니다. ‘주요 장면’에서 레그킥 · 앞발 착지 · 릴리스 같은 시점으로 바로 옮기며, Space(재생)와 ← →(1프레임) 단축키를 쓸 수 있습니다." },
        ],
      },
      {
        img: "/guide/trial2.jpg",
        alt: "3D 동작 비교 하단 화면: 핵심 지표 7개 분포 요약 3칸과 코칭 · 전체 보기의 전체 지표",
        label: "하단 영역",
        steps: [
          { x: 15.6, y: 18.2, text: "요약 3칸에서 핵심 지표 7개 요약, 힘 전달 순서, 골반에서 손까지 걸린 시간을 한눈에 봅니다." },
          { x: 14, y: 36.4, text: "‘코칭 · 전체 보기’를 누르면 전체 지표 · 낮은 항목 · 코스 · 일관성 · 비슷한 선수 영역이 펼쳐집니다." },
          { x: 77, y: 77.4, text: "각 줄의 회색 막대는 측정 선수 분포 범위이고, 점은 이 기록의 수치입니다." },
        ],
      },
    ],
    dataFrom: "3D 화면에는 3D 몸 움직임과 지면 반력을, 비교군과 핵심 지표 7개에는 기준표를, 옆 패널과 전체 보기에는 코칭 분석 결과를 사용합니다.",
  },
  {
    key: "patterns",
    title: "힘 전달 패턴",
    routeLabel: "/patterns",
    href: "/patterns",
    who: ["코치", "분석 담당"],
    lead: "힘 전달 순서가 어느 단계, 어느 리그 · 구속대에서 어긋나는지 보는 화면입니다.",
    shots: [
      {
        img: "/guide/patterns.jpg",
        alt: "힘 전달 패턴 분석 화면: 상단 투구 · 타격 전환과 CSV 내보내기, 중앙 3단계 통과 막대와 어긋난 기록 요약, 하단 리그 × 구속대 히트맵",
        steps: [
          { x: 73.6, y: 14.1, text: "투구와 타격을 고르고, ‘CSV 내보내기’로 표를 내려받습니다." },
          { x: 35.8, y: 28.9, text: "1단계 전체 → 2단계 골반 먼저 → 3단계 몸통 먼저 순으로 거릅니다. 다음 단계로 넘어가지 못한 건수가 순서가 어긋난 기록입니다." },
          { x: 60.4, y: 20.6, text: "오른쪽 요약에서 순서가 가장 많이 어긋난 구간을 확인하고, 버튼을 누르면 그 목록으로 이동합니다." },
          { x: 72, y: 66.8, text: "히트맵 지표를 순서 일치율 · 골반 → 몸통 간격 · 분리각 · 어택 앵글(타격) 가운데 골라 바꿉니다." },
          { x: 15.4, y: 83.7, text: "칸을 누르면 그 리그 · 구속대 목록으로 이동합니다. 5건 미만인 칸은 수치를 숨깁니다." },
        ],
      },
    ],
    dataFrom: "서버가 기준표 전체를 한 번 집계해 브라우저에는 결과만 보냅니다.",
  },
  {
    key: "analyze",
    title: "영상 분석 (시험 버전)",
    routeLabel: "/analyze",
    href: "/analyze",
    who: ["시험 버전", "선수", "사회인야구"],
    devNote: "시험 버전입니다. 실제 휴대폰으로 찍은 영상의 오차 검증이 남아 있어 결과가 달라질 수 있습니다.",
    lead: "스마트폰 측면 영상 1개로 회전 순서와 타이밍을 참고하는 화면입니다.",
    shots: [
      {
        img: "/guide/analyze.jpg",
        alt: "영상 분석 화면: 왼쪽 투구 · 타격 선택과 영상 파일 고르기 영역, 오른쪽 촬영 가이드 도식",
        steps: [
          { x: 80.8, y: 17.8, text: "오른쪽 위 탭으로 ‘영상 분석’과 ‘빠른 기록 · 약점 지도’를 오갑니다." },
          { x: 54, y: 29.5, text: "투구와 타격 가운데 고릅니다." },
          { x: 75, y: 29.3, text: "가슴 쪽 측면 90°에서 머리~발끝 전신이 나오게 고정해 두고 120~240fps 슬로모션으로 찍습니다." },
          { x: 25.5, y: 64.6, text: "‘영상 파일 고르기’를 누르면 기기 안에서 바로 분석을 시작합니다." },
          { x: 45.5, y: 79.9, text: "영상이 없으면 ‘측정 선수 3D 기록 먼저 보기 →’를 눌러 먼저 둘러봅니다." },
        ],
      },
    ],
    dataFrom: "내 영상(기기 안에서 자세 추정), 기준표(측정 선수 분포 · 비슷한 측정 선수 3명), 코칭 자료(영상 지표 신뢰 기준)를 씁니다. 결과는 추정값이며 힘의 크기는 표시하지 않습니다.",
  },
  {
    key: "report",
    title: "빠른 기록 · 약점 지도",
    routeLabel: "/report",
    href: "/report",
    who: ["선수", "사회인야구", "경기 · 연습"],
    lead: "9분할 존에 코스와 결과를 입력하고 개인 헛스윙 · 제구 지도를 보는 화면입니다.",
    shots: [
      {
        img: "/guide/report.jpg",
        alt: "빠른 기록 · 약점 지도 화면: 왼쪽 9분할 존 빠른 기록 패드와 결과 버튼, 오른쪽 내 약점 · 강점 지도",
        steps: [
          { x: 35.6, y: 29.5, text: "‘타자 스윙’과 ‘투수 제구’ 가운데 기록할 대상을 고릅니다." },
          { x: 46.5, y: 39.8, text: "타석 · 상황 · 구종을 설정하면 다음 투구까지 그대로 유지됩니다." },
          { x: 17.6, y: 62, text: "타자는 공이 들어온 칸을, 투수는 노린 칸을 고릅니다." },
          { x: 40.4, y: 50.9, text: "결과 6가지(지켜봄 · 헛스윙 · 파울 · 약한/보통/강한 타구) 중 하나를 누르면 바로 저장됩니다. 잘못 입력했으면 ‘방금 기록 되돌리기’를 누릅니다." },
          { x: 66, y: 29.3, text: "존 안 50스윙(구종 100스윙), 헛스윙과 맞힌 스윙이 각 5스윙 이상 쌓이면 오른쪽 지도에 헛스윙이 많은 칸과 적은 칸이 표시됩니다." },
        ],
      },
    ],
    dataFrom: "개인 기록만 씁니다. 다른 선수와 비교하지 않고 본인 평균 헛스윙률을 기준으로 계산합니다.",
  },
];

// 개별 스크린샷 블록: 핀과 번호 목록 강조 상태 독립 관리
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
                  "absolute -translate-x-1/2 -translate-y-1/2 flex size-7 items-center justify-center rounded-full bg-ink font-mono text-[13px] font-semibold text-on-light shadow-[0_0_0_3px_rgba(6,6,7,0.72),0_4px_12px_rgba(0,0,0,0.65)] transition-transform duration-150 ease-out max-tablet:size-6 max-tablet:text-[11px]",
                  on ? "z-10 scale-125 ring-2 ring-ink" : "hover:scale-110",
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
                    "mt-0.5 flex size-6 items-center justify-center rounded-full font-mono text-[12px] font-medium",
                    on ? "bg-ink text-on-light" : "bg-raised text-ink",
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
                  <Badge key={w} tone={w === "시험 버전" ? "brand" : "neutral"}>
                    {w}
                  </Badge>
                ))}
              </div>
              <p className="text-[14px] leading-relaxed text-ink-2">{g.lead}</p>
              {g.devNote && <p className="text-sup text-gold">{g.devNote}</p>}
            </div>
            <ButtonLink href={g.href} size="md" variant="secondary">
              화면 열기 →
            </ButtonLink>
          </div>

          <div className="flex flex-col gap-5">
            {g.shots.map((_, i) => (
              <ShotBlock key={`${g.key}-${i}`} guide={g} shotIndex={i} />
            ))}
          </div>

          <details className="card-inset group">
            <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-2 px-3.5 py-2 text-sup font-semibold text-ink-3 transition-colors duration-150 hover:text-ink [&::-webkit-details-marker]:hidden">
              <span>사용 데이터 상세</span>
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
