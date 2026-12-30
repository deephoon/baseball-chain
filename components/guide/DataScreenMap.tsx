"use client";

// 데이터와 화면 연결도: 상자 · 버튼 선택 시 연결 경로 강조. 재선택 시 전체 표시

import { useState } from "react";
import type { Evidence } from "@/lib/glossary";
import { Badge, Chip, EvidenceBadge, cx } from "@/components/ui";

type DataKey = "motion" | "force" | "summary" | "coach" | "video" | "log";
type PageKey = "home" | "explore" | "trial" | "patterns" | "analyze" | "report";
type NodeKey = DataKey | PageKey;

type DataNode = {
  k: DataKey;
  t: string;
  d: string;
  ev?: Evidence;
  mine?: boolean;
  short: string;
  full: string;
  size: string;
};

type PageNode = {
  k: PageKey;
  t: string;
  d: string;
  short: string;
  full: string;
};

function buildDataNodes(totalText: string): DataNode[] {
  return [
    {
      k: "motion",
      t: "3D 몸 움직임",
      d: "관절 위치, 초당 360회",
      ev: "실측",
      short: "초당 360회 측정한 관절 좌표 파일입니다. 3D 선수를 움직이고 회전 속도를 계산하는 데 씁니다.",
      full: "기록마다 관절과 마커 위치를 초당 360회 담은 파일입니다. 3D 선수 움직임, 회전 속도, 힘 전달 색 색을 계산하는 데 씁니다.",
      size: `파일 ${totalText}개 · 건당 약 0.4 MB`,
    },
    {
      k: "force",
      t: "지면 반력",
      d: "바닥 힘판 측정 (체중 배수)",
      ev: "실측",
      short: "앞발 · 뒷발이 지면을 미는 힘입니다. 3D ‘지면 반력’ 모드에서 발밑 초록 화살표로 표시합니다.",
      full: "앞발 · 뒷발의 지면 반력 데이터입니다. 3D 동작 비교 화면의 ‘지면 반력’ 모드에서 발밑 초록 화살표로 표시하며, 3D 몸 움직임 파일 안에 함께 들어 있습니다.",
      size: "동작 파일 안에 포함",
    },
    {
      k: "summary",
      t: "기준표",
      d: `기록 1건 = 1줄 (${totalText}줄)`,
      ev: "계산",
      short: "기록마다 구속 · 회전 순서 · 각도를 한 줄로 정리한 표입니다. 목록과 통계를 표시하는 데 씁니다.",
      full: "기록마다 구속, 회전 순서, 부위 간격, 상·하체 분리각, 착지 때 앞무릎 각도, 배트 속도를 한 줄로 정리한 기준표입니다. 서버가 바로 집계합니다.",
      size: "약 404 KB",
    },
    {
      k: "coach",
      t: "코칭 자료",
      d: "구속 · 배트 속도 연관 지표",
      ev: "계산",
      short: "구속 · 배트 속도와 연관된 지표를 미리 추린 자료입니다. ‘강점 · 약점’ 탭과 ‘비슷한 선수’ 탭에 씁니다.",
      full: "측정 선수 데이터에서 구속 · 배트 속도와 연관된 지표를 추린 자료입니다. 투구 64개 중 15개, 타격 59개 중 6개가 통과했습니다(결과 직전 지표 각 1개는 설명용). ‘강점 · 약점’ 탭, ‘비슷한 선수’ 탭, ‘구간 곡선’ 탭에 씁니다.",
      size: "약 3.1 MB",
    },
    {
      k: "video",
      t: "내 영상",
      d: "스마트폰 측면 영상 1개",
      ev: "추정",
      mine: true,
      short: "영상 분석에 넣는 영상입니다. 브라우저 안에서 AI가 관절 위치를 추정합니다.",
      full: "영상 분석에 넣는 파일입니다. 브라우저 안에서 AI가 관절 위치를 추정하고, 측정 선수와 같은 계산식으로 회전 순서를 구합니다.",
      size: "기기 안에서 처리",
    },
    {
      k: "log",
      t: "내 기록",
      d: "진단 수치 · 9분할 존 기록",
      mine: true,
      short: "영상 분석 결과와 빠른 기록에 쌓인 데이터입니다. 약점 지도와 기록 추이를 계산하는 데 씁니다.",
      full: "영상 분석 결과와 빠른 기록의 코스 · 결과 데이터입니다. 기기에 먼저 저장하며, 클라우드 설정을 켜면 익명 계정 공간에 동기화합니다.",
      size: "공 1개 = 1줄",
    },
  ];
}

function buildPageNodes(totalText: string): PageNode[] {
  return [
    {
      k: "home",
      t: "홈",
      d: "대표 투구 3D · 시작 화면",
      short: "대표 투구 하나를 스크롤에 맞춰 3D로 재생하고 전체 기록 수를 표시합니다.",
      full: "대표 투구의 동작 파일로 3D 투구와 부위별 최고 속도 순서를 보여 주고, 기준표에서 전체 기록 수와 순서 어긋남 건수를 계산해 표시합니다.",
    },
    {
      k: "explore",
      t: "기록 찾기",
      d: "기록 목록 · 필터 · 정렬",
      short: `기록 ${totalText}건을 조건별로 골라 보고 정렬하는 목록입니다. ‘선수당 1건’ 필터도 쓸 수 있습니다.`,
      full: `기준표 ${totalText}줄을 조건별로 골라 보고 정렬하는 목록입니다. 기록 목록 DB의 선수 번호를 합쳐 ‘선수당 1건’ 필터를 지원합니다.`,
    },
    {
      k: "trial",
      t: "3D 동작 비교",
      d: "기록 1건 상세 분석",
      short: "3D 동작, 비교군 위치, 코칭 탭을 한곳에서 살펴보는 핵심 화면입니다.",
      full: "몸 움직임과 지면 반력으로 3D를, 기준표로 비교군 위치를, 코칭 자료로 ‘강점 · 약점’ 탭과 전체 지표를 보여 줍니다.",
    },
    {
      k: "patterns",
      t: "힘 전달 패턴",
      d: "순서가 어긋난 분포 집계",
      short: "전체 기록을 리그 · 구속대별로 묶어 순서가 어긋나는 구간을 집계합니다.",
      full: "기준표 전체를 리그 · 구속대별로 집계해 힘 전달 순서가 어긋나는 단계와 구간을 표시합니다.",
    },
    {
      k: "analyze",
      t: "영상 분석 (시험 버전)",
      d: "영상 타이밍 추정",
      short: "내 영상을 기기 안에서 분석해 측정 선수 분포와 비교합니다.",
      full: "내 영상을 기기 안에서 분석해 기준표의 측정 선수 분포와 비교합니다. 내 기록 표와 기록 추이도 함께 보여 줍니다.",
    },
    {
      k: "report",
      t: "빠른 기록 · 약점 지도",
      d: "코스 · 결과 기록",
      short: "개인 기록만 쌓아 헛스윙 지도와 제구 지도를 만듭니다.",
      full: "측정 선수 데이터와 비교하지 않고 개인 기록만으로 헛스윙 분포와 투수 제구 지도를 만듭니다.",
    },
  ];
}

const LINKS: [NodeKey, NodeKey, string][] = [
  ["motion", "trial", "3D 선수, 힘 전달 색, 운동 에너지"],
  ["motion", "home", "대표 투구 3D · 최고 속도 순서"],
  ["force", "trial", "발밑 초록 화살표"],
  ["summary", "home", "전체 기록 수 · 순서 어긋남 건수"],
  ["summary", "explore", "목록 표 · 요약 4칸"],
  ["summary", "trial", "비교군 10~90% 범위"],
  ["summary", "patterns", "단계별 통과 · 리그별 히트맵"],
  ["summary", "analyze", "측정 선수 분포 · 비슷한 선수 3명"],
  ["coach", "trial", "강점 · 약점 탭, 구간 곡선, 전체 지표"],
  ["coach", "analyze", "영상 코칭 신뢰 기준"],
  ["video", "analyze", "자세 추정 → 회전 순서 · 타이밍"],
  ["log", "analyze", "내 기록 표 · 기록 추이"],
  ["log", "report", "내 약점 · 강점 지도 · 내 제구 지도"],
  ["video", "log", "추정 결과 수치 저장"],
];

const EV_STROKE: Record<Evidence, string> = {
  실측: "var(--ev-measured-fg)",
  계산: "var(--ev-calculated-fg)",
  추정: "var(--ev-estimated-fg)",
};

// SVG 노드 좌표 계산(왼쪽 6개 · 오른쪽 6개)
const L = { x: 20, w: 300, y0: 54, h: 76, gap: 14 };
const R = { x: 680, w: 300 };

const DATA_ORDER: DataKey[] = ["motion", "force", "summary", "coach", "video", "log"];
const PAGE_ORDER: PageKey[] = ["home", "explore", "trial", "patterns", "analyze", "report"];

const POS: Record<NodeKey, { x: number; y: number; side: "L" | "R" }> = Object.fromEntries([
  ...DATA_ORDER.map((k, i) => [k, { x: L.x, y: L.y0 + i * (L.h + L.gap), side: "L" as const }]),
  ...PAGE_ORDER.map((k, i) => [k, { x: R.x, y: L.y0 + i * (L.h + L.gap), side: "R" as const }]),
]) as Record<NodeKey, { x: number; y: number; side: "L" | "R" }>;

const edgeY = (k: NodeKey) => POS[k].y + L.h / 2;

function edgePath(a: NodeKey, b: NodeKey): string {
  if (POS[b].side === "R") {
    const x1 = L.x + L.w;
    const y1 = edgeY(a);
    const x2 = R.x;
    const y2 = edgeY(b);
    return `M${x1},${y1} C${x1 + 180},${y1} ${x2 - 180},${y2} ${x2},${y2}`;
  }
  const x = L.x + L.w;
  const y1 = edgeY(a) + 10;
  const y2 = edgeY(b) - 10;
  return `M${x},${y1} C${x + 56},${y1} ${x + 56},${y2} ${x},${y2}`;
}

export default function DataScreenMap({ total }: { total: number }) {
  const [selected, setSelected] = useState<NodeKey | "all">("all");
  const totalText = total.toLocaleString("ko-KR");
  const dataNodes = buildDataNodes(totalText);
  const pageNodes = buildPageNodes(totalText);
  const allNodes = Object.fromEntries([
    ...dataNodes.map((d) => [d.k, { t: d.t, short: d.short }]),
    ...pageNodes.map((p) => [p.k, { t: p.t, short: p.short }]),
  ]) as Record<NodeKey, { t: string; short: string }>;

  const toggle = (k: NodeKey | "all") => {
    setSelected((cur) => (k === "all" || cur === k ? "all" : k));
  };

  const activeNodes = new Set<NodeKey>();
  const connectedNotes: string[] = [];
  if (selected !== "all") {
    activeNodes.add(selected);
    for (const [a, b, why] of LINKS) {
      if (a === selected || b === selected) {
        activeNodes.add(a);
        activeNodes.add(b);
        const other = a === selected ? b : a;
        connectedNotes.push(`${allNodes[other].t}: ${why}`);
      }
    }
  }
  const focused = selected !== "all";

  return (
    <div className="flex flex-col gap-4">
      {/* 선택 칩 줄 */}
      <div role="group" aria-label="연결도 강조 항목" className="flex flex-wrap gap-1.5">
        <Chip neutral pressed={selected === "all"} onClick={() => toggle("all")}>
          전체 보기
        </Chip>
        {dataNodes.map((d) => (
          <Chip key={d.k} pressed={selected === d.k} onClick={() => toggle(d.k)}>
            {d.t}
          </Chip>
        ))}
        {pageNodes.map((p) => (
          <Chip key={p.k} pressed={selected === p.k} onClick={() => toggle(p.k)}>
            {p.t}
          </Chip>
        ))}
      </div>

      {/* 연결 그림 */}
      <figure className="flex flex-col gap-3">
        <div
          className="card-inset overflow-x-auto p-3"
          role="region"
          aria-label="데이터 6종과 화면 6개의 연결 그림"
          tabIndex={0}
        >
          <svg
            viewBox="0 0 1000 600"
            className="block h-auto w-full min-w-[740px] select-none"
            role="img"
            aria-label="왼쪽 데이터 6종과 오른쪽 화면 6개의 연결 관계"
          >
            <text x={L.x} y={32} fill="var(--text-tertiary)" fontSize={13} fontWeight={700}>
              데이터
            </text>
            <text x={R.x} y={32} fill="var(--text-tertiary)" fontSize={13} fontWeight={700}>
              화면 (사용 위치)
            </text>

            {/* 연결선 */}
            {LINKS.map(([a, b]) => {
              const hit = focused && (a === selected || b === selected);
              return (
                <path
                  key={`${a}-${b}`}
                  d={edgePath(a, b)}
                  fill="none"
                  stroke={hit ? "var(--brand-primary)" : "var(--text-tertiary)"}
                  strokeWidth={hit ? 2.6 : 1.5}
                  opacity={focused ? (hit ? 1 : 0.08) : 0.45}
                  className="transition-opacity duration-200 ease-out"
                />
              );
            })}

            {/* 왼쪽 데이터 상자 */}
            {dataNodes.map((d) => {
              const on = !focused || activeNodes.has(d.k);
              const isSelected = selected === d.k;
              const { x, y } = POS[d.k];
              return (
                <g
                  key={d.k}
                  role="button"
                  tabIndex={0}
                  aria-label={`${d.t} 연결 보기`}
                  aria-pressed={isSelected}
                  onClick={() => toggle(d.k)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      toggle(d.k);
                    }
                  }}
                  opacity={on ? 1 : 0.2}
                  className="cursor-pointer transition-opacity duration-200 ease-out"
                >
                  <rect
                    x={x}
                    y={y}
                    width={L.w}
                    height={L.h}
                    rx={12}
                    fill={isSelected ? "var(--bg-raised)" : "var(--bg-surface)"}
                    stroke={isSelected || (focused && on) ? "var(--brand-primary)" : d.mine ? "var(--ev-estimated-fg)" : "var(--border-strong)"}
                    strokeWidth={isSelected || (focused && on) ? 2 : 1.2}
                    strokeDasharray={d.mine ? "5 4" : undefined}
                  />
                  <text x={x + 18} y={y + 32} fill="var(--text-primary)" fontSize={15} fontWeight={700}>
                    {d.t}
                  </text>
                  <text x={x + 18} y={y + 54} fill="var(--text-secondary)" fontSize={12.5}>
                    {d.d}
                  </text>
                  {d.ev && (
                    <text
                      x={x + L.w - 14}
                      y={y + 32}
                      textAnchor="end"
                      fill={EV_STROKE[d.ev]}
                      fontSize={12}
                      fontWeight={700}
                    >
                      {d.ev}
                    </text>
                  )}
                </g>
              );
            })}

            {/* 오른쪽 화면 상자 */}
            {pageNodes.map((p) => {
              const on = !focused || activeNodes.has(p.k);
              const isSelected = selected === p.k;
              const { x, y } = POS[p.k];
              return (
                <g
                  key={p.k}
                  role="button"
                  tabIndex={0}
                  aria-label={`${p.t} 연결 보기`}
                  aria-pressed={isSelected}
                  onClick={() => toggle(p.k)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      toggle(p.k);
                    }
                  }}
                  opacity={on ? 1 : 0.2}
                  className="cursor-pointer transition-opacity duration-200 ease-out"
                >
                  <rect
                    x={x}
                    y={y}
                    width={R.w}
                    height={L.h}
                    rx={12}
                    fill={isSelected ? "var(--bg-raised)" : "var(--bg-surface)"}
                    stroke={isSelected || (focused && on) ? "var(--brand-primary)" : "var(--border-strong)"}
                    strokeWidth={isSelected || (focused && on) ? 2 : 1.2}
                  />
                  <text x={x + 18} y={y + 32} fill="var(--text-primary)" fontSize={15} fontWeight={700}>
                    {p.t}
                  </text>
                  <text x={x + 18} y={y + 54} fill="var(--text-secondary)" fontSize={12.5}>
                    {p.d}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        {/* 선택 설명 */}
        <div className="card card-sm min-h-[64px] text-[13px] leading-relaxed text-ink-2" aria-live="polite">
          {selected === "all" ? (
            <p>버튼이나 그림 속 상자를 누르면 그 데이터와 화면이 어떻게 이어지는지 설명합니다.</p>
          ) : (
            <div className="flex flex-col gap-1.5">
              <p>
                <strong className="font-semibold text-ink">{allNodes[selected].t}.</strong> {allNodes[selected].short}
              </p>
              {connectedNotes.length > 0 && (
                <p className="text-sup text-ink-3">연결: {connectedNotes.join(" · ")}</p>
              )}
            </div>
          )}
        </div>
      </figure>

      {/* 3층: 데이터 6종 상세 · 용량 */}
      <details className="card group">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 py-2.5 text-[13.5px] font-semibold text-ink-2 transition-colors duration-150 hover:text-ink [&::-webkit-details-marker]:hidden">
          <span>데이터 6종 상세 · 파일 크기</span>
          <span className="inline-flex shrink-0 items-center gap-1.5 text-sup font-medium text-ink-3">
            <span className="group-open:hidden">펼치기</span>
            <span className="hidden group-open:inline">접기</span>
            <span className="transition-transform duration-150 ease-out group-open:rotate-180" aria-hidden="true">
              ▾
            </span>
          </span>
        </summary>
        <div className="grid grid-cols-3 gap-3 border-t border-line p-4 max-desktop:grid-cols-2 max-tablet:grid-cols-1">
          {dataNodes.map((d) => {
            const pages = LINKS.filter(([a, b]) => a === d.k && pageNodes.some((p) => p.k === b)).map(
              ([, b]) => pageNodes.find((p) => p.k === b)!.t,
            );
            const isSelected = selected === d.k;
            return (
              <button
                key={d.k}
                type="button"
                onClick={() => toggle(d.k)}
                aria-pressed={isSelected}
                className={cx(
                  "card-inset card-interactive flex flex-col gap-2 p-3.5 text-left",
                  isSelected && "border-brand bg-card",
                )}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-h4 text-ink">{d.t}</span>
                  {d.ev ? <EvidenceBadge kind={d.ev} /> : <Badge>사용자 입력 + 추정</Badge>}
                </div>
                <p className="text-[13px] leading-relaxed text-ink-2">{d.full}</p>
                <div className="mt-auto flex flex-wrap gap-1.5 pt-1">
                  {pages.map((name) => (
                    <Badge key={name}>{name}</Badge>
                  ))}
                  <Badge className="bg-transparent">{d.size}</Badge>
                </div>
              </button>
            );
          })}
        </div>
      </details>
    </div>
  );
}
