"use client";

// 동작 탐색 상단 KPI 4타일: 조회 수(리그 누적 막대) · 속도 중앙값(분포 16칸) · 정상 연쇄 비율(리그별 막대) · 최대 분리각 중앙값(범위 막대)
// 값은 모두 지금 필터 결과(lib/explore.ts exploreKpis)에서 계산. 미니 그래프의 정확한 값은 각주 글자와 <title>로도 보여 줌

import { LEVEL_ORDER } from "@/lib/levels";
import { HIST_BINS, type ExploreKpis as Kpis } from "@/lib/explore";
import { levelLabel, type Mode } from "@/lib/obp";
import { fixedNum, formatSpeed, unitLabel } from "@/lib/units";
import { TermTip } from "./overlays";
import RangeBar from "./RangeBar";
import { useSpeedUnit } from "./Speed";
import { Badge, EvidenceBadge, KpiTile } from "./ui";

const LEVEL_FILL = LEVEL_ORDER.map((_, i) => `var(--league-${i + 1})`);
const LEVEL_NAMES = LEVEL_ORDER.map((lv) => levelLabel(lv, true));
// 리그 정상 연쇄 비율이 이 값(%) 이상이면 막대를 브랜드색으로
const HIGH_RATE = 80;

export default function ExploreKpis({ k, mode, unique, total }: { k: Kpis; mode: Mode; unique: boolean; total: number }) {
  const unit = useSpeedUnit();
  const pitch = mode === "pitch";
  const u = unitLabel(unit);
  return (
    <section aria-label="현재 필터 요약 지표" className="grid grid-cols-4 gap-4 max-desktop:grid-cols-2 max-tablet:grid-cols-1">
      <KpiTile
        label={unique ? `${pitch ? "투수" : "타자"} 수 (선수별 대표 1건)` : `${pitch ? "투구" : "스윙"} 수 (반복 포함)`}
        badge={<Badge>{unique ? `전체 ${total.toLocaleString("ko-KR")}건 중` : "전체 기록"}</Badge>}
        value={k.n.toLocaleString("ko-KR")}
        unit={unique ? "명" : pitch ? "구" : "스윙"}
        chart={<LevelStack counts={k.levelCounts} />}
        foot={
          <span className="flex flex-wrap gap-x-2.5 gap-y-0.5">
            {LEVEL_NAMES.map((name, i) => (
              <span key={name} className="inline-flex items-center gap-1">
                <span className="dot" style={{ background: LEVEL_FILL[i] }} aria-hidden="true" />
                {name} <span className="font-mono tabular-nums">{k.levelCounts[i]}</span>
              </span>
            ))}
          </span>
        }
      />
      <KpiTile
        label={pitch ? "구속 중앙값" : "타구 속도 중앙값"}
        badge={<EvidenceBadge kind="실측" />}
        value={k.speed ? formatSpeed(k.speed.med, unit, false) : "—"}
        unit={k.speed ? u : undefined}
        chart={k.speed && k.n >= 2 ? <Histogram s={k.speed} /> : null}
        foot={k.speed ? `범위 ${formatSpeed(k.speed.min, unit, false)}~${formatSpeed(k.speed.max, unit)}` : "조건에 맞는 기록 없음"}
      />
      <KpiTile
        label="정상 연쇄 비율"
        badge={<EvidenceBadge kind="계산" />}
        value={k.n ? `${k.inOrder.pct}%` : "—"}
        unit={k.n ? `${k.inOrder.count.toLocaleString("ko-KR")}건` : undefined}
        chart={<LevelRates rates={k.inOrder.byLevel} />}
        foot={LEVEL_NAMES.map((name, i) => `${name} ${k.inOrder.byLevel[i] == null ? "—" : `${k.inOrder.byLevel[i]}%`}`).join(" · ")}
      />
      <KpiTile
        label={<TermTip term="sep">최대 분리각 중앙값</TermTip>}
        badge={<EvidenceBadge kind="계산" />}
        value={k.sep ? fixedNum(k.sep.med, 1) : "—"}
        unit={k.sep ? "°" : undefined}
        chart={k.sep ? <RangeBar value={k.sep.med} stats={k.sep} width={118} format={(v) => `${fixedNum(v, 1)}°`} /> : null}
        foot={k.sep ? `기준 범위(10~90%) ${fixedNum(k.sep.p10, 1)}~${fixedNum(k.sep.p90, 1)}°` : "데이터 없음"}
      />
    </section>
  );
}

// 리그 누적 막대 116×8. 칸 사이 1.5px
function LevelStack({ counts }: { counts: number[] }) {
  const n = counts.reduce((a, b) => a + b, 0);
  let x = 0;
  return (
    <svg width={116} height={8} viewBox="0 0 116 8" aria-hidden="true" className="mb-2.5 shrink-0">
      {n === 0 ? (
        <rect width={116} height={8} rx={2} fill="#1b1b26" />
      ) : (
        counts.map((c, i) => {
          if (!c) return null;
          const w = (c / n) * 116;
          const r = (
            <rect key={i} x={x} width={Math.max(2, w - 1.5)} height={8} rx={2} style={{ fill: LEVEL_FILL[i] }}>
              <title>{`${LEVEL_NAMES[i]} ${c}건`}</title>
            </rect>
          );
          x += w;
          return r;
        })
      )}
    </svg>
  );
}

// 속도 분포 16칸 118×32. 중앙값이 든 칸만 밝게
function Histogram({ s }: { s: NonNullable<Kpis["speed"]> }) {
  const unit = useSpeedUnit();
  const peak = Math.max(...s.bins, 1);
  const span = s.max - s.min || 1;
  return (
    <svg width={118} height={32} viewBox="0 0 118 32" aria-hidden="true" className="shrink-0">
      {s.bins.map((c, i) => {
        const h = Math.max(2, (c / peak) * 30);
        const lo = s.min + (span * i) / HIST_BINS;
        const hi = s.min + (span * (i + 1)) / HIST_BINS;
        return (
          <rect key={i} x={i * 7.3 + 1} y={32 - h} width={5.5} height={h} rx={1.2} fill={i === s.medBin ? "#f0f0f5" : "#64647e"}>
            <title>{`${formatSpeed(lo, unit, false)}~${formatSpeed(hi, unit)}: ${c}건`}</title>
          </rect>
        );
      })}
    </svg>
  );
}

// 리그별 정상 연쇄 비율 막대 112×32. 80% 이상 브랜드색, 기록 없는 리그는 바닥 눈금만
function LevelRates({ rates }: { rates: (number | null)[] }) {
  return (
    <svg width={112} height={32} viewBox="0 0 112 32" aria-hidden="true" className="shrink-0">
      {rates.map((p, i) => {
        const h = p == null ? 2 : Math.max(2, (p / 100) * 30);
        return (
          <rect key={i} x={i * 28 + 2} y={32 - h} width={22} height={h} rx={3} fill={p == null ? "#2c2c3d" : p >= HIGH_RATE ? "#d7192f" : "#64647e"}>
            <title>{p == null ? `${LEVEL_NAMES[i]} 기록 없음` : `${LEVEL_NAMES[i]} 정상 연쇄 ${p}%`}</title>
          </rect>
        );
      })}
    </svg>
  );
}
