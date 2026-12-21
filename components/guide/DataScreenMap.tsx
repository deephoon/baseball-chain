"use client";

// 데이터와 화면 연결도: 상자 · 버튼 선택 시 이어진 경로만 강조. 다시 누르면 전체 보기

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
      d: "관절 위치, 초당 360번",
      ev: "실측",
      short: "몸의 움직임을 초당 360번 기록한 파일이에요. 3D 선수를 움직이고 회전 속도를 계산해요.",
      full: "기록마다 몸의 관절과 마커 위치를 초당 360회 담은 파일이에요. 3D 사람 모델을 실제 선수처럼 움직여요. 회전 속도와 힘 전달 열화상 색도 이 파일로 계산해요.",
      size: `파일 ${totalText}개 · 건당 약 0.4 MB`,
    },
    {
      k: "force",
      t: "발이 땅을 미는 힘",
      d: "바닥 힘판 측정 (체중 배수)",
      ev: "실측",
      short: "앞발 · 뒷발이 땅을 미는 힘이에요. 3D ‘지면 반력’ 보기에서 발밑 초록 화살표로 나와요.",
      full: "앞발 · 뒷발이 땅을 미는 힘(지면 반력)이에요. 동작 비교 화면의 ‘지면 반력’ 모드에서 발밑 초록 화살표로 보여요. 3D 몸 움직임 파일 안에 함께 들어 있어요.",
      size: "동작 파일 내부 포함",
    },
    {
      k: "summary",
      t: "한 줄 요약",
      d: `기록 1건 = 1줄 (${totalText}줄)`,
      ev: "계산",
      short: "기록마다 구속 · 회전 순서 · 각도를 한 줄로 줄였어요. 목록과 그래프를 빠르게 그려요.",
      full: "기록마다 구속, 회전 순서, 부위 사이 간격, 상·하체 분리각, 착지 시 앞무릎 각도, 배트 속도를 한 줄로 줄인 요약표예요. 용량이 작아 서버가 바로 숫자와 그래프로 바꿔요.",
      size: "약 404 KB",
    },
    {
      k: "coach",
      t: "코칭 자료",
      d: "빠른 선수와 함께 움직인 항목",
      ev: "계산",
      short: "구속 · 배트 속도와 관련 있는 항목만 미리 골랐어요. ‘강점 · 약점’ 탭과 비슷한 선수에 써요.",
      full: "측정 선수 사이에서 구속이나 배트 속도와 함께 움직인 지표를 미리 선별한 자료예요. 투구 64개 중 15개, 타격 59개 중 6개가 통과했어요(결과 직전 지표 각 1개는 설명용). 강점 · 약점 탭, 비슷한 선수, 구간 곡선에 써요.",
      size: "약 3.1 MB",
    },
    {
      k: "video",
      t: "내 영상",
      d: "스마트폰 측면 영상 1개",
      ev: "추정",
      mine: true,
      short: "영상 진단(개발 중)에 넣는 영상이에요. 이 기기 안에서만 분석하고 밖으로 보내지 않아요.",
      full: "영상 진단(개발 중)에 선택하는 영상이에요. 브라우저 안에서 AI가 관절 위치를 추정하고, 측정 선수와 같은 계산식으로 회전 순서를 구해요. 영상 파일은 서버로 보내지 않고 저장하지도 않아요.",
      size: "기기 안에서만 처리",
    },
    {
      k: "log",
      t: "내 기록",
      d: "진단 숫자 · 9분할 존 기록",
      mine: true,
      short: "영상 진단 결과와 빠른 기록에서 남긴 공 기록이에요. 쌓이면 약점 지도와 내 추세가 열려요.",
      full: "영상 진단 결과와 빠른 기록에서 공마다 남긴 칸 · 결과예요. 이 기기에 먼저 저장하고, 클라우드 설정이 켜져 있으면 익명 계정 공간에도 동기화해요. 기록이 쌓이면 약점 지도와 내 추세가 열려요.",
      size: "공 1개 = 1줄",
    },
  ];
}

function buildPageNodes(totalText: string): PageNode[] {
  return [
    {
      k: "home",
      t: "개요",
      d: "서비스 안내 · 시작 화면",
      short: "전체 기록 수와 정상 연쇄 비율을 보여 줘요. 대표 투구의 실제 예시도 바로 볼 수 있어요.",
      full: "요약표로 전체 기록 수, 정상 연쇄 비율, 대표 투구의 비교군 위치 예시를 바로 계산해 보여 줘요.",
    },
    {
      k: "explore",
      t: "동작 탐색",
      d: "기록 목록 · 골라 보기",
      short: `기록 ${totalText}건을 조건별로 골라 보는 표예요. 선수마다 대표 1건만 볼 수도 있어요.`,
      full: `요약표 ${totalText}줄을 조건별로 거르고 정렬하는 목록이에요. 기록 목록 DB에서 선수 번호를 붙여 ‘선수별 대표 1건’ 필터로 쓸 수 있어요.`,
    },
    {
      k: "trial",
      t: "동작 비교 · 3D",
      d: "한 기록 자세히 보기",
      short: "가장 많은 데이터를 쓰는 화면이에요. 3D 동작, 비슷한 선수 비교, 코칭 탭을 한곳에서 봐요.",
      full: "가장 많은 데이터를 쓰는 핵심 화면이에요. 몸 움직임과 지면 반력으로 3D를, 요약표로 비교군 위치를, 코칭 분석 결과로 강점 · 약점 탭과 전체 성적표를 그려요.",
    },
    {
      k: "patterns",
      t: "연쇄 패턴 분석",
      d: "순서 끊기는 구간 보기",
      short: "전체 기록을 리그와 구속대별로 묶었어요. 어느 구간에서 순서가 많이 끊기는지 보여 줘요.",
      full: "요약표 전체를 리그 · 구속대별로 묶어 힘 전달 순서가 어느 단계와 구간에서 많이 끊기는지 보여 줘요.",
    },
    {
      k: "analyze",
      t: "영상 진단 (개발 중)",
      d: "내 영상 타이밍 참고",
      short: "아직 개발 중인 화면이에요. 내 영상을 이 기기 안에서 분석해 측정 선수와 비교해요.",
      full: "아직 개발 중인 화면이에요. 내 영상을 기기 안에서 분석해 요약표의 측정 선수 분포와 비교해요. 결과 숫자와 내 기록 표 · 내 추세도 함께 봐요.",
    },
    {
      k: "report",
      t: "빠른 기록 · 약점 지도",
      d: "공마다 칸 · 결과 기록",
      short: "다른 선수와 비교하지 않아요. 내가 쌓은 공 기록만으로 헛스윙 · 제구 지도를 그려요.",
      full: "측정 선수 데이터와 비교하지 않아요. 내가 쌓은 기록만으로 헛스윙이 많은 칸 · 적은 칸과 투수 제구 지도를 계산해요.",
    },
  ];
}

const LINKS: [NodeKey, NodeKey, string][] = [
  ["motion", "trial", "3D 선수, 힘 전달 색, 운동 에너지"],
  ["force", "trial", "발밑 초록 화살표"],
  ["summary", "home", "전체 기록 수 · 대표 예시"],
  ["summary", "explore", "목록 표 · 요약 카드 4개"],
  ["summary", "trial", "비슷한 선수 10~90% 범위"],
  ["summary", "patterns", "단계 막대 · 리그별 색상 표"],
  ["summary", "analyze", "측정 선수 범위 · 비슷한 선수 3명"],
  ["coach", "trial", "강점 · 약점 탭, 구간 곡선, 전체 성적표"],
  ["coach", "analyze", "영상 코칭 기준 확인"],
  ["video", "analyze", "자세 추정 → 회전 순서 · 타이밍"],
  ["log", "analyze", "내 기록 표 · 내 추세"],
  ["log", "report", "내 약점 · 강점 지도 · 내 제구 지도"],
  ["video", "log", "추정 결과 숫자 저장"],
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
          aria-label="데이터 여섯 가지와 화면 여섯 개의 연결 그림"
          tabIndex={0}
        >
          <svg
            viewBox="0 0 1000 600"
            className="block h-auto w-full min-w-[740px] select-none"
            role="img"
            aria-label="왼쪽 데이터 여섯 가지와 오른쪽 화면 여섯 개의 연결 관계"
          >
            <text x={L.x} y={32} fill="var(--text-tertiary)" fontSize={13} fontWeight={700}>
              데이터 (원재료)
            </text>
            <text x={R.x} y={32} fill="var(--text-tertiary)" fontSize={13} fontWeight={700}>
              화면 (쓰는 곳)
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
            <p>위 버튼이나 그림 속 상자를 눌러 보세요. 이어진 데이터와 화면 설명이 여기에 나와요.</p>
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
          <span>자세히 보기 · 데이터 6종 설명과 파일 크기</span>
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
                  {d.ev ? <EvidenceBadge kind={d.ev} /> : <Badge>직접 입력 + 추정</Badge>}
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
