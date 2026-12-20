"use client";

// 연쇄 패턴 분석: 단계별 통과 · 이탈(퍼널) · 인사이트 · 투구 vs 타격 띠 · 리그 × 속도 구간 열지도 · CSV
// 집계는 서버에서 한 번(lib/patterns.ts patternsSummary). 동작 · 지표 전환은 주소(m · hm)만 바꿔 바로 다시 그림(서버 왕복 없음)
// 열지도 칸 · 이탈 버튼은 같은 조건의 동작 탐색 목록으로 이동(드릴다운)

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { ReactNode } from "react";
import { bucketWithUnit, exploreHref } from "@/lib/explore";
import { bucketLabel, levelLabel, signedInt, SPEED_BUCKETS, type Mode } from "@/lib/obp";
import {
  csvFileName,
  fallsWithLevel,
  HEAT_METRICS,
  lowestCell,
  lowestLevel,
  metricsFor,
  parseMetric,
  pct,
  type HeatCellData,
  type HeatGrid,
  type HeatMetric,
  type ModeSummary,
  type PatternsSummary,
} from "@/lib/patterns";
import { fixedNum, unitLabel, type SpeedUnit } from "@/lib/units";
import { heatRampIndex } from "@/lib/viz";
import HeatCell, { HeatLegend } from "./HeatCell";
import { toast } from "./overlays";
import { useSpeedUnit } from "./Speed";
import { Badge, buttonClass, ButtonLink, EmptyState, EvidenceBadge, Segmented, cx } from "./ui";

const NOUN: Record<Mode, { name: string; unit: string; band: string }> = {
  pitch: { name: "투구", unit: "구", band: "구속대" },
  swing: { name: "타격", unit: "스윙", band: "타구 속도대" },
};
// 퍼널 단계 막대 색(1단계 회색 · 2단계 몸통 빨강 · 3단계 팔 주황)
const STAGE_COLOR = ["#787890", "#d7192f", "#f47b2a"];

// 칸 값 표시: tp는 정수 ms(양수 +), 분리각 · 어택 앵글은 소수 1자리 °, 비율은 정수 %
function formatValue(v: number, metric: HeatMetric): { num: string; unit: string } {
  if (metric === "inOrder") return { num: String(v), unit: "%" };
  if (metric === "tp") return { num: signedInt(v), unit: " ms" };
  return { num: fixedNum(v, 1), unit: "°" };
}
const formatText = (v: number, metric: HeatMetric) => {
  const f = formatValue(v, metric);
  return `${f.num}${f.unit}`;
};

export default function Patterns({ data }: { data: PatternsSummary }) {
  const params = useSearchParams();
  const unit = useSpeedUnit();
  const mode: Mode = params.get("m") === "swing" ? "swing" : "pitch";
  const metric = parseMetric(params.get("hm"), mode);
  const S = data[mode];
  const total = S.funnel.total;
  const noun = NOUN[mode];

  // 주소만 바꿈(서버 왕복 없음). 기본값(투구 · 정상 순서 비율)은 쓰지 않음
  const setView = (m: Mode, hm: HeatMetric) => {
    const q = new URLSearchParams();
    if (m !== "pitch") q.set("m", m);
    const metricOk = parseMetric(hm, m);
    if (metricOk !== "inOrder") q.set("hm", metricOk);
    const qs = q.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${qs ? `?${qs}` : ""}`);
  };

  return (
    <>
      {/* 머리 */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="text-eyebrow text-ink-3">03 · 전체 기록 연쇄 이탈 분석</p>
          <h1 className="mt-3 text-h1 text-ink">연쇄 패턴 분석</h1>
          <p className="mt-1 max-w-[680px] text-ink-2">
            힘 전달 순서가 어느 단계에서, 어떤 리그와 {noun.band}에서 끊기는지 한눈에 파악하고 바로 해당 동작으로 이동해요.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Segmented
            label="분석 동작 선택"
            value={mode}
            onChange={(m) => setView(m, metric)}
            options={(["pitch", "swing"] as const).map((m) => ({ value: m, label: `${NOUN[m].name} · ${data[m].funnel.total.toLocaleString("ko-KR")}` }))}
          />
          <a
            href={`/patterns/csv/${mode}`}
            download={csvFileName(mode, total)}
            className={buttonClass({ variant: "secondary", size: "md" })}
            title="OBP 원자료 라이선스(CC BY-NC-SA 4.0)를 따르는 파일이에요"
            onClick={() => toast(`${noun.name} ${total.toLocaleString("ko-KR")}건 CSV 파일을 내려받았어요.`)}
          >
            CSV 내보내기
          </a>
        </div>
      </div>

      {total === 0 ? (
        <EmptyState title={`${noun.name} 기록이 없어요`} detail="OBP 기준표(public/data/chain-ref.json)에 이 동작의 기록이 없어요. 다른 동작으로 바꿔 보세요." />
      ) : (
        <>
          <div className="grid grid-cols-[minmax(0,1.85fr)_minmax(0,1fr)] items-start gap-4 max-desktop:grid-cols-1">
            <FunnelCard mode={mode} S={S} />
            <InsightCard mode={mode} S={S} other={data[mode === "pitch" ? "swing" : "pitch"]} unit={unit} />
          </div>

          <CompareStrip data={data} mode={mode} onFlip={() => setView(mode === "pitch" ? "swing" : "pitch", metric)} />

          <HeatmapCard mode={mode} metric={metric} grid={S.grids[metric]!} total={total} unit={unit} onMetric={(hm) => setView(mode, hm)} />
        </>
      )}
    </>
  );
}

// ---------- 퍼널 ----------

function FunnelCard({ mode, S }: { mode: Mode; S: ModeSummary }) {
  const f = S.funnel;
  const noun = NOUN[mode];
  const stages = [
    { step: "1단계", title: `전체 측정 ${mode === "pitch" ? "투구" : "스윙"}`, n: f.total, drop: null },
    { step: "2단계", title: "골반이 몸통보다 먼저", n: f.stage2, drop: f.drop2 },
    { step: "3단계", title: "몸통이 팔보다 먼저", n: f.stage3, drop: f.drop3 },
  ];
  const broken = f.total - f.stage3;
  return (
    <section className="card card-p flex flex-col gap-3" aria-labelledby="funnel-title">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 id="funnel-title" className="text-h3 text-ink">
            {noun.name} · 연쇄 단계별 통과 현황
          </h2>
          <p className="mt-1 text-sup text-ink-3">앞 단계 순서를 지킨 동작만 다음 단계로 넘어가요. 같은 프레임(0 ms 차)은 동시 통과로 집계해요.</p>
        </div>
        <EvidenceBadge kind="계산" />
      </div>
      <ol className="flex flex-col">
        {stages.map((s, i) => {
          const p = pct(s.n, f.total);
          return (
            <li key={s.step} className="funnel-row">
              <div>
                <span className="text-sup text-ink-3">{s.step}</span>
                <p className="text-h4 text-ink">{s.title}</p>
              </div>
              <div className="funnel-bar-cell relative h-9 overflow-hidden rounded-el border border-line bg-inset" aria-hidden="true">
                <span className="funnel-fill" style={{ width: `${p}%`, background: STAGE_COLOR[i] }} />
              </div>
              <div className="text-right">
                <p className="font-mono text-[17px] leading-6 font-bold tabular-nums text-ink">
                  {s.n.toLocaleString("ko-KR")}
                  <span className="ml-1.5 text-sup font-medium text-ink-3">{p}%</span>
                </p>
                <p className={cx("text-sup tabular-nums", s.drop ? "text-range-out" : "text-ink-3")}>
                  {s.drop == null ? "기준" : s.drop ? `−${s.drop.toLocaleString("ko-KR")}건 이탈` : "이탈 없음"}
                </p>
              </div>
            </li>
          );
        })}
      </ol>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
        <p className="text-sup text-ink-3">순서가 역전된 동작만 골라 탐색 화면에서 견줘 볼 수 있어요.</p>
        {broken > 0 && (
          <ButtonLink
            size="sm"
            href={exploreHref({ mode, broken: true, unique: false })}
            onClick={() => toast(`${noun.name} 순서 역전 동작만 추려 열었어요.`)}
          >
            이탈 동작 {broken.toLocaleString("ko-KR")}건 탐색하기 →
          </ButtonLink>
        )}
      </div>
    </section>
  );
}

// ---------- 인사이트 ----------

function InsightCard({ mode, S, other, unit }: { mode: Mode; S: ModeSummary; other: ModeSummary; unit: SpeedUnit }) {
  const f = S.funnel;
  const noun = NOUN[mode];
  const pitch = mode === "pitch";
  const total = `${noun.name} ${f.total.toLocaleString("ko-KR")}${noun.unit}`;
  // 이탈이 많은 단계. 한 단계에만 있으면 "집중"
  const big = f.drop2 >= f.drop3 ? { stage: 2, n: f.drop2 } : { stage: 3, n: f.drop3 };
  const only = f.drop2 === 0 || f.drop3 === 0;
  const low = pitch ? lowestCell(S.grids.inOrder!) : null;
  const lowLv = lowestLevel(S.levels);
  const falls = fallsWithLevel(S.levels);

  let title: string;
  const lines: ReactNode[] = [];
  if (pitch) {
    title = big.n === 0 ? "모든 기록이 순서 정상" : `${big.stage}단계 이탈 ${big.n.toLocaleString("ko-KR")}건${only ? " 집중" : ""}`;
    if (f.drop2 > 0 && f.drop3 === 0) {
      lines.push(
        <>
          {total} 중 순서 역전({f.drop2}건)은 <strong className="font-semibold text-ink">모두 2단계(골반 → 몸통)</strong>에서 나왔어요. 골반이 먼저 돈 뒤에는 몸통 →
          팔 구간 이탈이 0건이에요.
        </>,
      );
    } else if (f.drop2 + f.drop3 > 0) {
      lines.push(
        <>
          {total} 중 순서 역전 {f.drop2 + f.drop3}건은 2단계(골반 → 몸통)에서 {f.drop2}건, 3단계(몸통 → 팔)에서 {f.drop3}건 나왔어요.
        </>,
      );
    }
    if (low && low.value != null) {
      lines.push(
        <>
          {levelLabel(low.level, true)} {bucketWithUnit(mode, low.bucket, unit)} 구간의 정상 연쇄 비율이 {low.value}%({low.n}건)로 가장 낮아요. 아래 열지도나 이 링크로 바로
          그 동작을 열어 볼 수 있어요.{" "}
          <Link href={exploreHref({ mode, level: low.level, bucket: low.bucket, unique: false })} className="link font-medium whitespace-nowrap">
            이 구간 동작 보기 →
          </Link>
        </>,
      );
    }
  } else {
    title = `3단계 이탈 ${f.drop3.toLocaleString("ko-KR")}건`;
    lines.push(
      <>
        {total} 중 몸통 다음 팔이 최고 속도에 닿은 기록은 {f.stage3.toLocaleString("ko-KR")}건({pct(f.stage3, f.total)}%)이에요. 같은 기준으로 투구는{" "}
        {pct(other.funnel.stage3, other.funnel.total)}%예요.
      </>,
      <>이 차이가 배트를 몸에 붙여 도는 타격 동작의 특성과 관련 있는지, 팔 속도를 정의한 방식과 관련 있는지는 이 자료만으로 가릴 수 없어요.</>,
    );
  }

  return (
    <aside className="card card-p flex flex-col gap-3" aria-labelledby="insight-title">
      <div className="flex items-start justify-between gap-2">
        <h2 id="insight-title" className="text-h3 text-ink">
          {title}
        </h2>
        {pitch ? <EvidenceBadge kind="계산" /> : <Badge tone="estimated">해석은 추정</Badge>}
      </div>
      {lines.map((l, i) => (
        <p key={i} className="text-[13px] leading-5 text-ink-2">
          {l}
        </p>
      ))}
      <div className="h-px bg-line" />
      <div className="flex items-center justify-between gap-2">
        <p className="text-lab text-ink-2">
          {pitch ? "리그별 3단계 최종 통과율" : `리그별 3단계 통과율${falls ? " (상위 리그일수록 낮아요)" : ""}`}
        </p>
        <EvidenceBadge kind="계산" />
      </div>
      <ul className="flex flex-col gap-2">
        {S.levels.map((l) => {
          const p = l.n ? pct(l.pass, l.n) : null;
          return (
            <li key={l.level} className="grid grid-cols-[68px_minmax(0,1fr)_44px] items-center gap-2.5" title={`${levelLabel(l.level)} ${l.n}${noun.unit} 중 ${l.pass}건 통과`}>
              <span className="text-[13px] text-ink-2">{levelLabel(l.level, true)}</span>
              <span className="h-2 overflow-hidden rounded bg-raised" aria-hidden="true">
                <span className="block h-full rounded" style={{ width: `${p ?? 0}%`, background: pitch ? "var(--brand-primary)" : "var(--seg-forearm)" }} />
              </span>
              <span className="text-right font-mono text-[13px] font-semibold tabular-nums text-ink">{p == null ? "—" : `${p}%`}</span>
            </li>
          );
        })}
      </ul>
      {!pitch && lowLv && (
        <p className="text-sup text-ink-3">
          {levelLabel(lowLv.level)}는 {lowLv.n.toLocaleString("ko-KR")}스윙 중 {lowLv.pass}건({pct(lowLv.pass, lowLv.n)}%)이 3단계를 통과해요.
        </p>
      )}
    </aside>
  );
}

// ---------- 투구 vs 타격 띠 ----------

function CompareStrip({ data, mode, onFlip }: { data: PatternsSummary; mode: Mode; onFlip: () => void }) {
  const part = (m: Mode) => {
    const f = data[m].funnel;
    return (
      <>
        {NOUN[m].name} 정상 연쇄 <strong className="font-mono font-bold text-ink">{pct(f.stage3, f.total)}%</strong>{" "}
        <span className="font-mono tabular-nums text-ink-3">
          ({f.stage3}/{f.total})
        </span>
      </>
    );
  };
  return (
    <section className="card card-sm flex flex-wrap items-center justify-between gap-3" aria-label="투구와 타격 정상 연쇄 비율 비교">
      <div className="flex flex-wrap items-center gap-3">
        <Badge>투구 vs 타격 요약</Badge>
        <EvidenceBadge kind="계산" />
        <span className="text-[13px] text-ink-2">
          {part("pitch")} · {part("swing")}
        </span>
      </div>
      <button type="button" className={buttonClass({ variant: "ghost", size: "sm" })} onClick={onFlip}>
        {mode === "pitch" ? "타격 패턴으로 전환 →" : "투구 패턴으로 전환 →"}
      </button>
    </section>
  );
}

// ---------- 열지도 ----------

function HeatmapCard({
  mode,
  metric,
  grid,
  total,
  unit,
  onMetric,
}: {
  mode: Mode;
  metric: HeatMetric;
  grid: HeatGrid;
  total: number;
  unit: SpeedUnit;
  onMetric: (m: HeatMetric) => void;
}) {
  const noun = NOUN[mode];
  const u = unitLabel(unit);
  const buckets = SPEED_BUCKETS[mode];
  const titleId = "heatmap-title";

  const cell = (c: HeatCellData) => {
    const lv = levelLabel(c.level, true);
    const bk = bucketWithUnit(mode, c.bucket, unit);
    if (c.value == null) {
      // 값이 없는 칸은 표본 5건 미만(lib/patterns.ts metricValue) → HeatCell이 "표본 부족"으로 비활성
      return <HeatCell value="" n={c.n} ramp={0} title={`${lv} · ${bk}: ${c.n}건 (5건 미만 표본 부족)`} href="" />;
    }
    const f = formatValue(c.value, metric);
    return (
      <HeatCell
        value={
          <>
            {f.num}
            <span className="text-[0.72em] font-semibold">{f.unit}</span>
          </>
        }
        n={c.n}
        ramp={heatRampIndex(c.value, grid.min!, grid.max!)}
        warn={c.warn}
        title={`${lv} ${bk} · ${c.n}건. 누르면 이 구간 동작 목록으로 이동해요`}
        ariaLabel={`${lv} ${bk} ${HEAT_METRICS[metric].name} ${f.num}${f.unit} · ${c.n}건${c.warn ? " · 주의 구간" : ""}. 누르면 이 구간 동작 목록으로 이동해요`}
        href={exploreHref({ mode, level: c.level, bucket: c.bucket, unique: false })}
        onClick={() => toast(`${lv} · ${bk} 구간으로 이동했어요.`)}
      />
    );
  };

  return (
    <section className="card card-p flex flex-col gap-4" aria-labelledby={titleId}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id={titleId} className="text-h3 text-ink">
              {noun.name} · 리그 × {noun.band}별 {HEAT_METRICS[metric].name}
            </h2>
            {/* 칸 값 전체(비율 · 간격 · 각도)가 기록 값으로 계산한 집계 */}
            <EvidenceBadge kind="계산" />
          </div>
          <p className="mt-1 text-sup text-ink-3">5건 미만 구간은 신뢰도를 위해 수치를 숨겼어요. 칸을 누르면 해당 선수군 목록으로 바로 이동해요.</p>
        </div>
        <Segmented
          label="열지도 지표 선택"
          value={metric}
          onChange={onMetric}
          className="max-w-full flex-wrap"
          options={metricsFor(mode).map((m) => ({ value: m, label: HEAT_METRICS[m].label }))}
        />
      </div>

      <div className="hm-wrap">
        <table className="hm-table">
          <caption className="sr-only">
            {noun.name} 리그별 {noun.band}별 {HEAT_METRICS[metric].name}. 칸마다 값과 기록 수
          </caption>
          <colgroup>
            <col className="hm-head" />
            {buckets.map((b) => (
              <col key={b.id} />
            ))}
          </colgroup>
          <thead>
            <tr>
              <td className="pb-1 text-left align-bottom font-mono text-[11px] text-ink-3">{u}</td>
              {buckets.map((b) => (
                <th key={b.id} scope="col" className="pb-1 text-center align-bottom text-sup tabular-nums text-ink-3 max-tablet:text-[11px] max-tablet:leading-[14px]">
                  {/* 좁은 칸에서 "130~135"가 옆 칸을 덮지 않게 물결표 뒤 줄바꿈 허용 */}
                  {bucketLabel(b, unit).replace("~", "~​")}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {grid.rows.map((row) => (
              <tr key={row.level}>
                <th scope="row" className="text-left text-[13px] font-semibold text-ink-2">
                  {levelLabel(row.level, true)}
                </th>
                {row.cells.map((c) => (
                  <td key={c.bucket} className="p-0">
                    {cell(c)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          {grid.min != null && grid.max != null && <HeatLegend min={formatText(grid.min, metric)} max={formatText(grid.max, metric)} />}
          {mode === "pitch" && metric === "inOrder" && (
            <span className="inline-flex items-center gap-1.5 text-sup text-ink-3">
              <span className="inline-block size-[13px] rounded-[3px] shadow-[inset_0_0_0_2px_var(--range-out)]" aria-hidden="true" />
              70% 미만 주의 구간
            </span>
          )}
          <span className="inline-flex items-center gap-1.5 text-sup text-ink-3">
            <span
              className="inline-block size-[13px] rounded-[3px] border border-white/[0.06]"
              style={{ background: "repeating-linear-gradient(135deg, #101018 0 3px, #161621 3px 6px)" }}
              aria-hidden="true"
            />
            표본 부족(5건 미만)
          </span>
        </div>
        <span className="text-sup text-ink-3">
          속도 단위 {u} · 출처 OBP 실측 {noun.name} {total.toLocaleString("ko-KR")}
          {noun.unit} · CC BY-NC-SA 4.0
        </span>
      </div>
    </section>
  );
}
