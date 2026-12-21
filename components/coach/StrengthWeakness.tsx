"use client";

// 강점 · 약점(3D 옆 데이터 패널 기본 탭). 판정은 엔진 strengthWeakness(lib/coach.ts): B 통과 지표 · 빠른 쪽 방향 · 그 선수 시행 제외 분포
// 맨 위 정의 줄 · 개수 · 두드러진 1~2개 → 동작 구간 묶음별 항목(접기, 첫 묶음 · 약점 든 묶음만 펼침) → 중간 범위 · 참고 개수
// 백분위 · 요약 비율은 계산값이라 "계산" 라벨을 붙이고 값 · 값 근거 라벨 칸과 나눔(R-01)
// "지금 장면" 표시는 항목마다 시계를 따로 구독(참 · 거짓이 바뀔 때만 다시 그림). 패널 전체는 재생 중 다시 그리지 않음

import { memo, useMemo, useSyncExternalStore } from "react";
import type { Clock } from "@/lib/clock";
import { sideOf, strengthWeakness, SW_CUT, type CoachData, type SwItem } from "@/lib/coach";
import type { Trial } from "@/lib/trial";
import { Badge, EvidenceBadge, cx } from "../ui";
import { COPY, SW } from "./copy";
import { distStats, eventMs, fmtPlusMinus, fmtValue, rankText, swGroup, SW_GROUPS, viewFor } from "./model";
import { DirRangeBar, SceneButton, TierBadge, type SeekFn } from "./parts";

// 지금 프레임이 이 시각에서 1.5프레임 안이면 참
function useNear(clock: Clock, t: Float32Array, ms: number | null, hz: number): boolean {
  const tol = (1000 / hz) * 1.5;
  const get = () => ms !== null && Math.abs((t[clock.frame()] ?? NaN) - ms) <= tol;
  return useSyncExternalStore(clock.subscribe, get, get);
}

function NowMark({ clock, t, ms, hz }: { clock: Clock; t: Float32Array; ms: number | null; hz: number }) {
  const near = useNear(clock, t, ms, hz);
  if (!near) return null;
  return (
    // 재생 중 자주 켜지고 꺼져 낭독하지 않음(지금 시각 줄과 같은 aria-live="off")
    <span className="inline-flex items-center gap-1 rounded-full bg-brand/15 px-2 py-0.5 text-[11px] font-semibold text-ink" aria-live="off">
      <span className="dot bg-brand" aria-hidden="true" />
      {SW.nowScene}
    </span>
  );
}

type Ctx = { data: CoachData; trial: Trial; athlete: string; outcome: string; onSeek: SeekFn; clock: Clock; t: Float32Array };

function Item({ it, ctx }: { it: SwItem; ctx: Ctx }) {
  const stats = useMemo(() => distStats(ctx.data, it.code, ctx.athlete), [ctx.data, it.code, ctx.athlete]);
  const strong = it.side === "strength";
  const fmt = (v: number) => fmtValue(v, it.unit);
  return (
    <li
      className={cx(
        "flex min-w-0 flex-col gap-2 rounded-el border p-3",
        strong ? "border-gold/30 bg-inset" : "border-range-out-border bg-range-out-bg",
      )}
    >
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={strong ? "ok" : "out"}>{strong ? SW.strength : SW.weakness}</Badge>
        <h5 className="min-w-0 flex-1 text-[14px] font-semibold text-ink">{it.name}</h5>
        <NowMark clock={ctx.clock} t={ctx.t} ms={eventMs(ctx.trial, it.event)} hz={ctx.trial.header.sample_hz} />
      </div>
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
        <span className="inline-flex items-center gap-1.5">
          <span className="font-mono text-[18px] font-bold tabular-nums text-ink">{fmt(it.value)}</span>
          <EvidenceBadge kind={it.evidence} />
        </span>
        <span className="h-4 w-px bg-line" aria-hidden="true" />
        <span className="inline-flex items-center gap-1.5">
          <EvidenceBadge kind="계산" />
          <span className={cx("text-[13px] font-semibold", strong ? "text-gold" : "text-range-out")}>{COPY.rankLine(it.percentile)}</span>
        </span>
      </div>
      <DirRangeBar value={it.value} stats={stats} dir={it.dir} format={fmt} width={300} showStatus={false} />
      <p className="text-[13px] leading-[1.55] text-ink-2">{SW.dirLine(ctx.outcome, it.dir)}</p>
      <div className="flex flex-wrap items-center gap-1.5">
        <TierBadge tier={it.tier} />
        <Badge>{SW.athletes(it.nAthletes)}</Badge>
        <Badge>{SW.phase(it.phase)}</Badge>
        <Badge>{it.part}</Badge>
        {it.withinSame && <Badge tone="ok">{COPY.within}</Badge>}
      </div>
      <p className="flex flex-wrap items-center gap-1.5 text-sup text-ink-3">
        <EvidenceBadge kind="계산" />
        {it.mdc95 !== null ? (
          <span>
            {SW.noise(fmtValue(Math.abs(it.value - it.median), it.unit), fmtValue(it.mdc95, it.unit))}
            {it.sem !== null && ` ${SW.sem(fmtPlusMinus(it.sem, it.unit))}`}
          </span>
        ) : (
          <span>{SW.noNoise}</span>
        )}
      </p>
      <SceneButton trial={ctx.trial} event={it.event} view={viewFor(it)} onSeek={ctx.onSeek} className="self-start" />
    </li>
  );
}

export const StrengthWeakness = memo(function StrengthWeakness({
  data,
  trial,
  onSeek,
  clock,
  t,
}: {
  data: CoachData;
  trial: Trial;
  onSeek: SeekFn;
  clock: Clock;
  t: Float32Array;
}) {
  const id = trial.header.id;
  const sw = useMemo(() => strengthWeakness(data, id), [data, id]);
  const athlete = data.trials[id]?.athlete ?? "";
  const ctx: Ctx = { data, trial, athlete, outcome: data.outcome.name, onSeek, clock, t };
  const strong = sw.items.filter((i) => i.side === "strength");
  const weak = sw.items.filter((i) => i.side === "weakness");
  const mid = sw.items.filter((i) => i.side === "mid");
  // 묶음 안: 강점(높은 순) → 약점(낮은 순)
  const groups = SW_GROUPS.map((g) => ({
    ...g,
    items: [...strong.filter((i) => swGroup(i) === g.key), ...weak.filter((i) => swGroup(i) === g.key).reverse()],
  })).filter((g) => g.items.length);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <h3 className="text-h4 text-ink">{SW.title}</h3>
        <p className="rounded-el border border-line bg-inset px-3 py-2 text-sup leading-[1.55] text-ink-2">{SW.definition(SW_CUT)}</p>
      </div>

      {sw.items.length === 0 ? (
        <p className="text-[13px] text-ink-2">{SW.noValues}</p>
      ) : (
        <div className="flex flex-col gap-1.5">
          <p className="flex flex-wrap items-center gap-2">
            <Badge tone="ok">{`${SW.strength} ${strong.length}`}</Badge>
            <Badge tone="out">{`${SW.weakness} ${weak.length}`}</Badge>
            <span className="sr-only">{SW.count(strong.length, weak.length)}</span>
            <span className="text-sup text-ink-3">{SW.midTitle(mid.length)}</span>
          </p>
          {strong.length === 0 && weak.length === 0 ? (
            <p className="text-[14px] leading-[1.55] font-semibold text-ink">{SW.noneBoth(SW_CUT)}</p>
          ) : (
            <p className="text-[14px] leading-[1.55] font-semibold text-ink">
              <EvidenceBadge kind="계산" className="mr-1.5 align-middle" />
              {strong[0] && SW.topStrength(strong[0].name, strong[0].percentile)}
              {strong[0] && weak.length > 0 && " "}
              {weak.length > 0 && SW.topWeakness(weak[weak.length - 1].name, weak[weak.length - 1].percentile)}
            </p>
          )}
        </div>
      )}

      {groups.map((g, i) => (
        // 패널이 길어 묶음을 접음. 첫 묶음과 약점이 든 묶음만 펼쳐 둠. key에 시행 id를 넣어 시행이 바뀌면 기본 펼침으로 되돌림
        <details
          key={`${id}-${g.key}`}
          data-sw-group={g.key}
          open={i === 0 || g.items.some((x) => x.side === "weakness")}
          className="group/sw"
        >
          <summary className="flex min-h-9 cursor-pointer list-none items-center gap-2 rounded-el text-[13px] font-semibold text-ink-2 hover:text-ink [&::-webkit-details-marker]:hidden">
            <span className="inline-block h-3 w-1 rounded-full bg-brand" aria-hidden="true" />
            <h4>{g.label}</h4>
            <span className="font-mono text-sup font-normal text-ink-3">{g.items.length}</span>
            <svg width="10" height="10" viewBox="0 0 10 10" className="ml-auto transition-transform duration-150 group-open/sw:rotate-180" aria-hidden="true">
              <path d="M1 3L5 7L9 3" fill="none" stroke="currentColor" strokeWidth="1.6" />
            </svg>
          </summary>
          <ul className="mt-1 flex flex-col gap-2">
            {g.items.map((it) => (
              <Item key={it.code} it={it} ctx={ctx} />
            ))}
          </ul>
        </details>
      ))}

      {mid.length > 0 && (
        <details className="group rounded-el border border-line">
          <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-2 px-3 text-[13px] font-semibold text-ink-2 hover:text-ink [&::-webkit-details-marker]:hidden">
            {SW.midTitle(mid.length)}
            <svg width="10" height="10" viewBox="0 0 10 10" className="transition-transform duration-150 group-open:rotate-180" aria-hidden="true">
              <path d="M1 3L5 7L9 3" fill="none" stroke="currentColor" strokeWidth="1.6" />
            </svg>
          </summary>
          <ul className="flex flex-col divide-y divide-line border-t border-line">
            {mid.map((it) => (
              <li key={it.code} data-sw-mid={it.code} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 px-3 py-2">
                <span className="min-w-0">
                  <span className="block text-[13px] text-ink">{it.name}</span>
                  <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-sup text-ink-3">
                    <span className="font-mono tabular-nums text-ink-2">{fmtValue(it.value, it.unit)}</span>
                    <EvidenceBadge kind={it.evidence} />
                    <span className="h-3 w-px bg-line" aria-hidden="true" />
                    <EvidenceBadge kind="계산" />
                    <span>
                      {SW.mid} · {rankText(it.percentile)}
                      {sideOf(it.percentile) !== "mid" && ` · ${SW.midNoise}`}
                    </span>
                    <TierBadge tier={it.tier} />
                    <span>{SW.athletes(it.nAthletes)}</span>
                  </span>
                </span>
                <SceneButton trial={trial} event={it.event} view={viewFor(it)} onSeek={onSeek} />
              </li>
            ))}
          </ul>
        </details>
      )}

      {sw.reference.length > 0 && <p className="text-sup text-ink-3">{SW.reference(sw.reference.length)}</p>}
      <p className="text-sup text-ink-3">{SW.tail}</p>
    </div>
  );
});
