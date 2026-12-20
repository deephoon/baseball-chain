"use client";

// 한 줄 요약: 점검해 볼 부분 1순위 + 강점 1개 + 통과 지표 전체 위치 띠(빠른 쪽 방향 백분위)

import { memo, type ReactNode } from "react";
import type { CueItem } from "@/lib/coach";
import type { Trial } from "@/lib/trial";
import { Badge, EvidenceBadge, cx } from "../ui";
import { COPY } from "./copy";
import { fmtValue, viewFor, type Position } from "./model";
import { SceneButton, TierBadge, type SeekFn } from "./parts";

// 겹치는 점은 줄을 바꿔 쌓음(백분위 3 이내면 다음 줄, 최대 3줄)
function stackRows(ps: Position[]): { p: Position; row: number }[] {
  const sorted = [...ps].sort((a, b) => a.percentile - b.percentile);
  const lastX = [-Infinity, -Infinity, -Infinity];
  return sorted.map((p) => {
    let row = lastX.findIndex((x) => p.percentile - x >= 3);
    if (row < 0) row = lastX.indexOf(Math.min(...lastX));
    lastX[row] = p.percentile;
    return { p, row };
  });
}

function PositionStrip({ positions, focus, strength }: { positions: Position[]; focus: string | null; strength: string | null }) {
  const n = positions.length;
  const k = positions.filter((p) => p.percentile > 50).length;
  const dots = stackRows(positions);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-lab text-ink-2">{COPY.stripTitle(n)}</p>
        <p className="text-sup text-ink-3">{COPY.stripSummary(n, k)}</p>
      </div>
      <div className="relative h-14" role="img" aria-label={`${COPY.stripSummary(n, k)} ${positions.map((p) => COPY.stripDot(p.name, p.percentile)).join(", ")}`}>
        {/* 축: 왼쪽 반 = 빠른 선수 경향 반대쪽, 오른쪽 반 = 빠른 쪽 */}
        <span className="absolute inset-x-0 top-[26px] h-0.5 rounded-full bg-raised" />
        <span className="absolute top-[26px] right-0 left-1/2 h-0.5 rounded-full bg-gradient-to-r from-transparent to-gold/50" />
        {[25, 50, 75].map((t) => (
          <span key={t} className={cx("absolute top-3 h-7 w-px", t === 50 ? "bg-ink-3" : "bg-line-strong")} style={{ left: `${t}%` }} />
        ))}
        {dots.map(({ p, row }) => {
          const isFocus = p.code === focus;
          const isStrength = p.code === strength;
          const top = 26 + (row === 0 ? 0 : row === 1 ? -9 : 9);
          return (
            <span
              key={p.code}
              title={COPY.stripDot(p.name, p.percentile)}
              className={cx(
                "absolute -translate-x-1/2 -translate-y-1/2",
                isFocus || isStrength ? "z-10" : "",
              )}
              style={{ left: `${Math.min(98.5, Math.max(1.5, p.percentile))}%`, top }}
            >
              {isFocus ? (
                <svg width="14" height="13" viewBox="0 0 10 9" className="block" aria-hidden="true">
                  <path d="M5 0L10 9H0Z" fill="var(--range-out)" stroke="var(--bg-surface)" strokeWidth="1" />
                </svg>
              ) : (
                <span
                  className={cx("block rounded-full border-2 border-surface", isStrength ? "size-3.5 bg-gold" : "size-2.5 bg-ink-3")}
                  aria-hidden="true"
                />
              )}
            </span>
          );
        })}
      </div>
      <div className="grid grid-cols-3 text-[11px] text-ink-3" aria-hidden="true">
        <span>{COPY.stripAxis[0]}</span>
        <span className="text-center">{COPY.stripAxis[1]}</span>
        <span className="text-right text-gold">{COPY.stripAxis[2]} →</span>
      </div>
    </div>
  );
}

function Pick({
  kind,
  name,
  value,
  unit,
  percentile,
  evidence,
  part,
  phase,
  badges,
  action,
}: {
  kind: "focus" | "strength";
  name: string;
  value: number;
  unit: string;
  percentile: number;
  evidence: CueItem["evidence"];
  part: string;
  phase: string;
  badges: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className={cx("flex min-w-0 flex-col gap-2.5 rounded-el border p-4", kind === "focus" ? "border-range-out-border bg-range-out-bg" : "border-line bg-inset")}>
      <p className="flex items-center gap-2 text-lab text-ink-2">
        {kind === "focus" ? (
          <svg width="10" height="9" viewBox="0 0 10 9" aria-hidden="true">
            <path d="M5 0L10 9H0Z" fill="var(--range-out)" />
          </svg>
        ) : (
          <span className="dot bg-gold" aria-hidden="true" />
        )}
        {kind === "focus" ? COPY.focusLabel : COPY.strengthLabel}
      </p>
      <p className="text-h3 text-ink">{name}</p>
      <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
        <span className="font-mono text-[20px] font-bold tabular-nums text-ink">{fmtValue(value, unit)}</span>
        <span className={cx("text-[13px] font-semibold", kind === "focus" ? "text-range-out" : "text-gold")}>{COPY.rankLine(percentile)}</span>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <EvidenceBadge kind={evidence} />
        <Badge>{part}</Badge>
        <Badge>{phase}</Badge>
        {badges}
      </div>
      {action}
    </div>
  );
}

export const SummaryCard = memo(function SummaryCard({
  outcomeName,
  cue,
  strength,
  positions,
  trial,
  onSeek,
}: {
  outcomeName: string;
  cue: CueItem | null;
  strength: Position | null;
  positions: Position[];
  trial: Trial;
  onSeek: SeekFn;
}) {
  const focusPhase = cue ? positions.find((p) => p.code === cue.code)?.phase ?? "" : "";
  return (
    <section
      aria-labelledby="coach-summary-title"
      className="card overflow-hidden p-5 max-tablet:p-4"
      style={{ background: "linear-gradient(150deg, rgba(215,25,47,0.12) 0%, rgba(14,14,20,0.96) 46%, rgba(14,14,20,0.99) 100%)" }}
    >
      <p className="text-eyebrow text-ink-3">{COPY.summaryLabel}</p>
      <h3 id="coach-summary-title" className="mt-2 max-w-[46ch] text-h3 text-ink @md:text-h2">
        {COPY.headline(cue?.name ?? null, strength ? { name: strength.name, percentile: strength.percentile } : null)}
      </h3>
      <p className="mt-1.5 max-w-[68ch] text-sup text-ink-3">{COPY.assocNote(outcomeName)}</p>

      {(cue || strength) && (
        <div className="mt-4 grid gap-3 @xl:grid-cols-2">
          {cue && (
            <Pick
              kind="focus"
              name={cue.name}
              value={cue.value}
              unit={cue.unit}
              percentile={cue.percentile}
              evidence={cue.evidence}
              part={cue.part}
              phase={focusPhase}
              badges={
                <>
                  <TierBadge tier={cue.tier} />
                  {cue.withinSame && <Badge tone="ok">{COPY.within}</Badge>}
                </>
              }
              action={<SceneButton trial={trial} event={cue.event} view={viewFor(cue)} onSeek={onSeek} className="self-start" />}
            />
          )}
          {strength && (
            <Pick
              kind="strength"
              name={strength.name}
              value={strength.value}
              unit={strength.unit}
              percentile={strength.percentile}
              evidence={strength.evidence}
              part={strength.part}
              phase={strength.phase}
              badges={
                <>
                  <TierBadge tier={strength.tier} />
                  {strength.withinSame && <Badge tone="ok">{COPY.within}</Badge>}
                </>
              }
              action={<SceneButton trial={trial} event={strength.event} view={viewFor(strength)} onSeek={onSeek} className="self-start" />}
            />
          )}
        </div>
      )}

      {positions.length > 0 && (
        <div className="mt-5 border-t border-line pt-4">
          <PositionStrip positions={positions} focus={cue?.code ?? null} strength={strength?.code ?? null} />
        </div>
      )}
    </section>
  );
});
