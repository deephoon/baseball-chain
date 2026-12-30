"use client";

// 3D 보기 모드 탭 전환 + 옆 패널 탭 카드 안내

import Image from "next/image";
import { useState } from "react";
import type { Evidence } from "@/lib/glossary";
import { TermTip } from "@/components/overlays";
import { Speed } from "@/components/Speed";
import { Badge, EvidenceBadge, Segmented } from "@/components/ui";

type ModeTab = "all" | "plain" | "flow" | "energy" | "grf";

type ModeCard = {
  id: string;
  group: Exclude<ModeTab, "all">;
  title: string;
  img: string;
  alt: string;
  body: string;
  source: string;
  evidence: Evidence;
};

const MODES: ModeCard[] = [
  {
    id: "plain",
    group: "plain",
    title: "동작",
    img: "/guide/m-plain.jpg",
    alt: "동작 모드: 유니폼 모델 투수 앞발 고정 자세",
    body: "색상 표시 없이 측정한 관절 위치로 만든 자세와 움직임만 보여 줍니다.",
    source: "관절 좌표 + C3D 마커 (실측)",
    evidence: "실측",
  },
  {
    id: "flow-foot",
    group: "flow",
    title: "힘 전달 · 앞발 고정",
    img: "/guide/m-flow.jpg",
    alt: "힘 전달 모드 앞발 고정 시점: 몸통 노란 강조, 앞다리 붉은 강조",
    body: "에너지가 들어오는 부위가 밝아집니다. 앞발을 고정한 순간에는 몸통과 앞다리가 강조됩니다.",
    source: "부위별 운동 에너지 변화율 (추정)",
    evidence: "추정",
  },
  {
    id: "flow-torso",
    group: "flow",
    title: "힘 전달 · 몸통 최고 속도",
    img: "/guide/m-flow2.jpg",
    alt: "힘 전달 모드 몸통 최고 속도 시점: 던지는 팔 노란 강조",
    body: "64 ms 뒤 열이 몸통에서 팔로 옮겨 갑니다. 몸 안에서 힘이 전해지는 순서입니다.",
    source: "부위별 힘 전달 색(추정) + 투구 관절 에너지 전달량(계산)",
    evidence: "계산",
  },
  {
    id: "energy",
    group: "energy",
    title: "운동 에너지",
    img: "/guide/m-energy.jpg",
    alt: "운동 에너지 모드: 부위별 파랑에서 빨강까지 에너지 비율 표시",
    body: "각 부위의 에너지 크기를 최고값 대비 색(파랑 → 노랑 → 빨강)으로 표시합니다.",
    source: "부위별 운동 에너지 (de Leva 질량비 근사 · 추정)",
    evidence: "추정",
  },
  {
    id: "grf",
    group: "grf",
    title: "지면 반력",
    img: "/guide/m-grf.jpg",
    alt: "지면 반력 모드: 양발 하단 초록 반작용 힘 화살표",
    body: "발밑 초록 화살표는 지면 반작용 힘입니다. 길수록 힘이 크고 체중의 몇 배인지(BW)로 읽습니다.",
    source: "힘판 측정(실측), 작용점은 발길이 70% 지점 추정",
    evidence: "실측",
  },
];

type SideCard = {
  title: string;
  img: string;
  alt: string;
  body: string;
  source: string;
  evidence: Evidence;
};

const SIDE_TABS: SideCard[] = [
  {
    title: "강점 · 약점",
    img: "/guide/s-sw.jpg",
    alt: "3D 동작 비교 옆 패널 강점 · 약점 탭",
    body: "강한 부분(상위 30%)과 보완해 볼 부분(하위 30%)으로 나눕니다. 반복 오차 안의 차이는 중간으로 둡니다.",
    source: "코칭 분석 결과 (반복 오차 MDC95 기준 포함 · 계산)",
    evidence: "계산",
  },
  {
    title: "회전 속도",
    img: "/guide/s-wave.jpg",
    alt: "3D 동작 비교 옆 패널 회전 속도 탭",
    body: "골반 · 몸통 · 팔 · 손의 회전 속도 곡선과 부위별 최고 속도 시점을 표시합니다.",
    source: "관절 좌표로 부위별 회전 속도를 다시 계산 (계산)",
    evidence: "계산",
  },
  {
    title: "에너지 흐름 · 타구 과정",
    img: "/guide/s-energy.jpg",
    alt: "3D 동작 비교 옆 패널 투구 에너지 흐름 탭",
    body: "투수는 다리에서 팔꿈치까지의 에너지 흐름을, 타자는 배트 속도와 발사각 관계를 표시합니다.",
    source: "관절 에너지 흐름 · 코칭 분석 결과 (계산)",
    evidence: "계산",
  },
  {
    title: "구간 곡선",
    img: "/guide/s-curve.jpg",
    alt: "3D 동작 비교 옆 패널 구간 곡선 탭",
    body: "이 기록의 곡선과 빠른 선수 집단의 평균 띠를 겹쳐 보여 줍니다. 붉은 칸은 기준을 통과한 구간입니다.",
    source: "코칭 곡선 띠 + 이 기록 파일 (계산)",
    evidence: "계산",
  },
  {
    title: "핵심 지표",
    img: "/guide/s-metrics.jpg",
    alt: "3D 동작 비교 옆 패널 핵심 지표 탭",
    body: "핵심 지표 7개가 비교군 기준 범위(10~90%)에서 어디에 있는지 막대로 보여 줍니다.",
    source: "기준표 + 비교군 분포 (계산)",
    evidence: "계산",
  },
];

export default function ViewerShowcase({ sampleKmh }: { sampleKmh: number | null }) {
  const [tab, setTab] = useState<ModeTab>("all");
  const visible = tab === "all" ? MODES : MODES.filter((m) => m.group === tab);

  return (
    <div className="flex flex-col gap-6">
      {/* 3D 보기 모드 */}
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-h3 text-ink">3D 보기 모드</h3>
            <p className="mt-1 text-sup text-ink-3">
              같은 투구(대학 우투{sampleKmh != null && <> · <Speed kmh={sampleKmh} /></>}) 기준입니다.{" "}
              동작부터 <TermTip term="grf">지면 반력(발이 지면을 밀 때 받는 반작용 힘)</TermTip>까지 위쪽 버튼으로 바꿉니다.
            </p>
          </div>
          <Segmented<ModeTab>
            label="3D 보기 모드 필터"
            value={tab}
            onChange={setTab}
            className="max-w-full flex-wrap"
            options={[
              { value: "all", label: "전체 (5)" },
              { value: "plain", label: "동작" },
              { value: "flow", label: "힘 전달" },
              { value: "energy", label: "운동 에너지" },
              { value: "grf", label: "지면 반력" },
            ]}
          />
        </div>

        <div
          className={
            tab === "all"
              ? "grid grid-cols-5 gap-3 max-desktop:grid-cols-3 max-tablet:grid-cols-1"
              : "grid grid-cols-2 gap-4 max-tablet:grid-cols-1"
          }
        >
          {visible.map((m) => (
            <figure key={m.id} className="card flex flex-col overflow-hidden">
              <div className="relative bg-canvas">
                <Image
                  src={m.img}
                  alt={m.alt}
                  width={370}
                  height={300}
                  sizes={tab === "all" ? "(max-width: 760px) 100vw, (max-width: 1120px) 33vw, 20vw" : "(max-width: 760px) 100vw, 45vw"}
                  className="block h-auto w-full"
                />
              </div>
              <figcaption className="flex flex-1 flex-col gap-2 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <strong className="text-h4 text-ink">{m.title}</strong>
                  <EvidenceBadge kind={m.evidence} />
                </div>
                <p className="text-[13px] leading-relaxed text-ink-2">{m.body}</p>
              </figcaption>
            </figure>
          ))}
        </div>
      </div>

      {/* 옆 패널 탭 */}
      <div className="flex flex-col gap-3">
        <div>
          <h3 className="text-h3 text-ink">옆 패널 탭</h3>
          <p className="mt-1 text-sup text-ink-3">
            3D 오른쪽 패널의 탭은 3D 재생 시점에 맞춰 함께 움직입니다.
          </p>
        </div>

        <div className="grid grid-cols-3 gap-3 max-desktop:grid-cols-2 max-tablet:grid-cols-1">
          {SIDE_TABS.map((s) => (
            <figure key={s.title} className="card flex flex-col overflow-hidden">
              <div className="relative bg-canvas">
                <Image
                  src={s.img}
                  alt={s.alt}
                  width={492}
                  height={452}
                  sizes="(max-width: 760px) 100vw, (max-width: 1120px) 50vw, 33vw"
                  className="block h-auto w-full"
                />
              </div>
              <figcaption className="flex flex-1 flex-col gap-2 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <strong className="text-h4 text-ink">{s.title}</strong>
                  <span className="inline-flex items-center gap-1.5">
                    <Badge>탭</Badge>
                    <EvidenceBadge kind={s.evidence} />
                  </span>
                </div>
                <p className="text-[13px] leading-relaxed text-ink-2">{s.body}</p>
              </figcaption>
            </figure>
          ))}
        </div>
      </div>

      {/* 3층: 모드 · 탭별 원재료 상세 */}
      <details className="card group">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 py-2.5 text-[13.5px] font-semibold text-ink-2 transition-colors duration-150 hover:text-ink [&::-webkit-details-marker]:hidden">
          <span>3D 모드 · 옆 패널 탭에 쓰는 데이터</span>
          <span className="inline-flex shrink-0 items-center gap-1.5 text-sup font-medium text-ink-3">
            <span className="group-open:hidden">펼치기</span>
            <span className="hidden group-open:inline">접기</span>
            <span className="transition-transform duration-150 ease-out group-open:rotate-180" aria-hidden="true">
              ▾
            </span>
          </span>
        </summary>
        <div className="grid grid-cols-2 gap-4 border-t border-line p-4 max-tablet:grid-cols-1">
          <div className="flex flex-col gap-2">
            <p className="text-sup font-semibold text-ink-3">3D 보기 모드 재료</p>
            <ul className="flex flex-col gap-1.5 text-[13px] text-ink-2">
              {MODES.map((m) => (
                <li key={m.id} className="card-inset px-3 py-2">
                  <strong className="font-semibold text-ink">{m.title}:</strong> {m.source}
                </li>
              ))}
            </ul>
          </div>
          <div className="flex flex-col gap-2">
            <p className="text-sup font-semibold text-ink-3">옆 패널 탭 재료</p>
            <ul className="flex flex-col gap-1.5 text-[13px] text-ink-2">
              {SIDE_TABS.map((s) => (
                <li key={s.title} className="card-inset px-3 py-2">
                  <strong className="font-semibold text-ink">{s.title}:</strong> {s.source}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </details>
    </div>
  );
}
