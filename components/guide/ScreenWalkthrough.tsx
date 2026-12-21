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
    title: "동작 탐색",
    routeLabel: "/explore",
    href: "/explore",
    who: ["코치", "분석 담당"],
    lead: "전체 측정 기록 표 조회와 비교 대상 선별 화면입니다.",
    shots: [
      {
        img: "/guide/explore.jpg",
        alt: "동작 탐색 화면: 상단 투구 · 타격 전환과 리그 · 투타 · 구속대 필터, 중앙 요약 카드 4개, 하단 기록 표",
        steps: [
          { x: 88, y: 22, text: "우측 상단에서 투구 · 타격 선택" },
          { x: 4, y: 30, text: "리그 · 손 · 구속대 · ‘순서 역전만’ 필터 적용. ‘선수별 대표 1건’ 해제 시 반복 기록 전체 표시" },
          { x: 25.3, y: 40, text: "요약 카드 4개: 필터 집단 선수 수, 구속 중앙값, 정상 연쇄 비율, 최대 분리각 중앙값" },
          { x: 40, y: 66, text: "‘힘 전달 타임라인’: 부위별 최고 속도 시점. 좌측부터 순차 배열 시 순서 정상" },
          { x: 3.5, y: 73, text: "2건 체크 시 ‘1:1 맞비교 열기 →’ 활성. 단일 기록은 행 끝 ‘분석 →’ 선택" },
        ],
      },
    ],
    dataFrom: "요약표 + 기록 목록 DB(선수 번호). 필터 · 정렬 · 페이지 상태가 URL에 유지되어 링크 공유 시 동일 화면이 열립니다.",
  },
  {
    key: "trial",
    title: "동작 비교 · 3D",
    routeLabel: "/trial/[id]",
    href: "/trial/pitch-1031_2",
    who: ["선수", "코치", "핵심 화면"],
    lead: "단일 기록 3D 재생, 비교군 위치, 코칭 분석 통합 화면입니다.",
    shots: [
      {
        img: "/guide/trial.jpg",
        alt: "동작 비교 상단 화면: 왼쪽 투수 3D 무대와 카메라 · 모델 버튼, 오른쪽 강점 · 약점 탭, 하단 재생 막대",
        steps: [
          { x: 42, y: 22, text: "상단 구속 · 비교군 기준 확인(예: 대학 140~150 km/h 투수 25명)" },
          { x: 90, y: 25, text: "우측 버튼으로 ‘같은 구속대’ · ‘1:1 맞비교’ 전환" },
          { x: 80, y: 34, text: "3D 상단 모드 전환: 동작 · 힘 전달 · 운동 에너지 · 지면 반력" },
          { x: 27, y: 60, text: "3D 드래그 회전. 하단 줄에서 시점(옆 · 앞 · 뒤 · 위 · 상체), 모델, 현재 자세 고정 조작" },
          { x: 57.3, y: 47, text: "‘강점 · 약점’ 탭에서 ‘장면 보기’ 선택 시 3D 해당 시점 이동. 상단 탭으로 파형 · 곡선 전환" },
          { x: 3.6, y: 93.4, text: "기본 재생 0.25×. ‘핵심 장면 이동’으로 다리 들기 · 착지 · 릴리스 이동. 단축키: Space(재생), ← →(1프레임)" },
        ],
      },
      {
        img: "/guide/trial2.jpg",
        alt: "동작 비교 하단 화면: 핵심 지표 7개 분포 요약 카드 3개와 코칭 · 전체 보기 탭의 전체 성적표",
        label: "하단 영역",
        steps: [
          { x: 16, y: 33, text: "요약 카드 3개: 핵심 지표 7개 분포 요약, 힘 전달 순서, 골반 → 손 소요 시간" },
          { x: 6, y: 56, text: "‘코칭 · 전체 보기’: 전체 성적표 · 낮은 항목 · 코스 · 재현성 · 비슷한 선수" },
          { x: 64, y: 79, text: "각 행의 회색 막대는 측정 선수 분포 범위, 점은 해당 기록 수치" },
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
    lead: "단계 · 리그 · 구속대별 힘 전달 순서 이탈 분포 화면입니다.",
    shots: [
      {
        img: "/guide/patterns.jpg",
        alt: "연쇄 패턴 분석 화면: 상단 투구 · 타격 전환과 CSV 내보내기, 중앙 3단계 퍼널과 이탈 요약, 하단 리그 × 구속대 열지도",
        steps: [
          { x: 78, y: 22, text: "투구 · 타격 선택, ‘CSV 내보내기’ 다운로드" },
          { x: 31, y: 46, text: "단계별 퍼널: 1단계 전체 → 2단계 골반 선행 → 3단계 몸통 선행. 탈락 건수가 이탈 기록" },
          { x: 80, y: 38, text: "우측 요약에서 최다 이탈 구간 확인, 버튼 선택 시 해당 목록 이동" },
          { x: 84, y: 83, text: "열지도 지표 전환: 정상 연쇄 비율 · 골반 → 몸통 간격 · 분리각 · 어택 앵글(타격)" },
          { x: 20, y: 93, text: "칸 선택 시 해당 리그 · 구속대 목록 이동. 5건 미만 칸 수치 숨김" },
        ],
      },
    ],
    dataFrom: "서버가 요약표 전체를 1회 집계하고 브라우저에는 결과만 전송합니다.",
  },
  {
    key: "analyze",
    title: "영상 진단 (개발 중)",
    routeLabel: "/analyze",
    href: "/analyze",
    who: ["개발 중", "선수", "사회인야구"],
    devNote: "개발 중인 기능입니다. 실제 휴대폰 촬영 영상의 오차 검증이 남아 있어 결과가 변경될 수 있습니다.",
    lead: "스마트폰 측면 영상 1개 기반 회전 순서 · 타이밍 참고 화면입니다.",
    shots: [
      {
        img: "/guide/analyze.jpg",
        alt: "영상 진단 화면: 왼쪽 투구 · 타격 선택과 영상 파일 고르기 영역, 오른쪽 촬영 가이드 도식",
        steps: [
          { x: 89, y: 21, text: "우측 상단 탭으로 ‘영상 진단’ · ‘빠른 기록 · 약점 지도’ 전환" },
          { x: 57, y: 33, text: "투구 · 타격 선택" },
          { x: 80, y: 52, text: "촬영 조건: 가슴 쪽 측면 90°, 머리~발끝 전신, 고정 거치, 120~240fps 슬로모션" },
          { x: 32, y: 68, text: "‘영상 파일 고르기’ 선택 시 기기 내부 분석 실행" },
          { x: 54, y: 83, text: "영상 미보유 시 ‘측정 선수 3D 기록 먼저 보기 →’ 선택" },
        ],
      },
    ],
    dataFrom: "내 영상(기기 내 자세 추정), 요약표(측정 선수 분포 · 유사 측정 선수 3명), 코칭 자료(영상 지표 신뢰 기준). 결과는 추정이며 힘의 크기는 미표시.",
  },
  {
    key: "report",
    title: "빠른 기록 · 약점 지도",
    routeLabel: "/report",
    href: "/report",
    who: ["선수", "사회인야구", "경기 · 연습"],
    lead: "9분할 존 코스 · 결과 입력과 개인 헛스윙 · 제구 지도 화면입니다.",
    shots: [
      {
        img: "/guide/report.jpg",
        alt: "빠른 기록 · 약점 지도 화면: 왼쪽 9분할 존 빠른 기록 패드와 결과 버튼, 오른쪽 내 약점 · 강점 지도",
        steps: [
          { x: 42, y: 33, text: "‘타자 스윙’ · ‘투수 제구’ 기록 대상 선택" },
          { x: 5.5, y: 44, text: "타석 · 상황 · 구종 설정 후 다음 투구까지 유지" },
          { x: 15, y: 73, text: "타자는 투구 진입 칸, 투수는 노린 칸 선택" },
          { x: 37, y: 62, text: "결과 6개(지켜봄 · 헛스윙 · 파울 · 약한/보통/강한 타구) 선택 시 즉시 저장. 오입력 시 ‘방금 기록 되돌리기’" },
          { x: 64, y: 55, text: "존 안 스윙 50개(구종 100개), 헛스윙 · 맞힌 스윙 각 5개 이상 누적 시 우측 지도에 헛스윙 다빈도 · 저빈도 칸 표시" },
        ],
      },
    ],
    dataFrom: "개인 기록 단독 사용. 다른 선수와 비교하지 않고 개인 평균 헛스윙률 기준으로 산출합니다.",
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
