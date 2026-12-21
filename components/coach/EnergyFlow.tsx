"use client";

// 투구 에너지 경로: 다리 → 골반 → 몸통 → 던지는 어깨 → 던지는 팔꿈치(엔진 energyPath)
// 마디 사이 띠 굵기 = 이 투구의 전달 값(J/kg). 마디 안은 관절별 생성 · 흡수와 빠른 투수 중앙값 눈금
// 중앙값 눈금은 본인 포함 집단 값이라 참고 표시만. 칸 라벨은 이 기록의 약점 지표 집합(focus)으로 정함

import { memo } from "react";
import { formatNumber, type EnergyItem, type FastCut } from "@/lib/coach";
import { formatSpeed, mphToKmh } from "@/lib/units";
import { useSpeedUnit } from "../Speed";
import { Badge, EvidenceBadge, TableRegion, cx } from "../ui";
import { COPY, jointShort } from "./copy";
import { energyStages, energyTag, topGenerator, type Sample, type StageKey } from "./model";
import { BulletBar, SectionHead } from "./parts";

const STAGE_COLOR: Record<StageKey | "hand", string> = {
  leg: "#6b6b85",
  pelvis: "var(--seg-pelvis)",
  torso: "var(--seg-torso)",
  shoulder: "var(--seg-upper-arm)",
  elbow: "var(--seg-forearm)",
  hand: "var(--seg-hand)",
};
const NEXT: Record<StageKey, StageKey | "hand"> = { leg: "pelvis", pelvis: "torso", torso: "shoulder", shoulder: "elbow", elbow: "hand" };

// 관절 이름 괄호 속 국면: "앞 고관절 에너지 전달(착지→릴리스)" → "착지→릴리스"
const phaseIn = (name: string) => /\(([^)]*)\)/.exec(name)?.[1] ?? null;
const num = (v: number | null) => (v === null ? COPY.stageNoValue : formatNumber(v, "J/kg"));

// 칸 라벨: 이 기록의 약점 지표로 정함(model.ts energyTag). 설명용은 showExplain일 때만
// sample: 표 행처럼 카드 표본 문구와 떨어진 자리면 설명용 배지 옆에 그 관절 표본(측정 선수 수 · 투구 수)
function TagBadge({ it, focus, showExplain = true, sample }: { it: EnergyItem; focus: ReadonlySet<string>; showExplain?: boolean; sample?: Sample }) {
  const tag = energyTag(it, focus);
  if (tag === "focus") return <Badge tone="brand">{COPY.cueBadge}</Badge>;
  if (tag === "assoc") return <Badge>{COPY.energyAssoc}</Badge>;
  if (!showExplain) return null;
  return (
    <span className="inline-flex flex-wrap items-center gap-x-1.5">
      <Badge>{COPY.explainBadge}</Badge>
      {sample && <span className="text-[11px] text-ink-3">{COPY.rowSample("pitch", sample.nAthletes, sample.n)}</span>}
    </span>
  );
}

// 중앙값 눈금 설명(화면 읽기 · 툴팁). 본인 포함 집단 값임을 밝힘
const markLabel = (name: string, it: EnergyItem) => `${name} ${num(it.value)} J/kg, ${COPY.fastMedian}(${COPY.fastMedianNote}) ${num(it.fastMedian)} J/kg`;

function Cell({ it, focus }: { it: EnergyItem | undefined; focus: ReadonlySet<string> }) {
  if (!it) return <span className="text-sup text-ink-3">—</span>;
  const max = Math.max(it.value ?? 0, it.fastMedian ?? 0) * 1.25;
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="flex flex-wrap items-center gap-1.5">
        <span className="font-mono text-[13px] font-semibold tabular-nums text-ink">{num(it.value)}</span>
        <TagBadge it={it} focus={focus} showExplain={false} />
      </span>
      <BulletBar value={it.value} mark={it.fastMedian} max={max} label={markLabel(it.name, it)} />
      {it.percentile !== null && <span className="text-[11px] text-ink-3">{COPY.percentile(it.percentile)}</span>}
    </div>
  );
}

function LinkRow({ it, label, color, focus }: { it: EnergyItem; label: string; color: string; focus: ReadonlySet<string> }) {
  const max = Math.max(it.value ?? 0, it.fastMedian ?? 0) * 1.25;
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <span className="text-[13px] text-ink-2">{label}</span>
        <span className="font-mono text-[15px] font-bold tabular-nums text-ink">
          {num(it.value)}
          <span className="ml-1 text-sup font-normal text-ink-3">J/kg</span>
        </span>
        <TagBadge it={it} focus={focus} />
      </p>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="w-full max-w-60 min-w-28 flex-1">
          <BulletBar value={it.value} mark={it.fastMedian} max={max} color={color} label={markLabel(label, it)} />
        </span>
        <span className="text-[11px] text-ink-3" title={COPY.fastMedianNote}>
          {COPY.fastMedian} {num(it.fastMedian)}
          {it.percentile !== null && ` · ${COPY.percentile(it.percentile)}`}
        </span>
      </div>
    </div>
  );
}

export const EnergyFlow = memo(function EnergyFlow({
  items,
  focus,
  fast,
  sampleOf,
}: {
  items: EnergyItem[] | null;
  // 이 기록의 약점 지표 코드(엔진 strengthWeakness, 강점 · 약점 탭과 같은 판정)
  focus: ReadonlySet<string>;
  fast: { n_fast: number; fast_cut: FastCut };
  // 설명용 표본(이 지표들 중 하나라도 값이 있는 시행 수 · 선수 수, model.ts explainSample)
  sampleOf: (codes: readonly string[]) => Sample;
}) {
  const unit = useSpeedUnit();
  if (!items || !items.some((i) => i.value !== null)) {
    return (
      <section aria-labelledby="coach-process-title" className="card card-p flex flex-col gap-3 max-tablet:p-4">
        <SectionHead id="coach-process-title" title={COPY.pitchProcessTitle} hint={COPY.pitchProcessHint} />
        <p className="card-inset p-3.5 text-sup text-ink-3">{COPY.energyMissing}</p>
      </section>
    );
  }
  const { stages } = energyStages(items);
  const all = sampleOf(items.map((i) => i.code));
  const gen = topGenerator(items);
  const link = items.find((i) => i.code === "thorax_distal_transfer_fp_br")?.value ?? null;
  // 띠 굵기 축: 전달 값 · 빠른 쪽 중앙값 중 최대 = 16px
  const maxT = Math.max(1e-6, ...stages.flatMap((s) => s.out.flatMap((o) => [o.value ?? 0, o.fastMedian ?? 0])));
  const thick = (v: number | null) => 3 + (Math.max(0, v ?? 0) / maxT) * 13;

  return (
    <section aria-labelledby="coach-process-title" className="card card-p flex flex-col gap-4 max-tablet:p-4">
      <SectionHead
        id="coach-process-title"
        title={COPY.pitchProcessTitle}
        hint={COPY.pitchProcessHint}
        right={
          <>
            <EvidenceBadge kind="계산" />
            <Badge>{COPY.explainBadge}</Badge>
          </>
        }
      />
      <p className="-mt-2 text-sup text-ink-3">{COPY.energySample(all.nAthletes, all.n)}</p>
      <p className="max-w-[60ch] text-[15px] leading-[1.6] font-semibold text-ink">
        {COPY.energyHeadline(gen && gen.value !== null ? { name: gen.name, value: gen.value } : null, link)}
      </p>

      <div className="grid gap-5 @4xl:grid-cols-[minmax(0,1.55fr)_minmax(15rem,1fr)] @4xl:items-start @4xl:gap-8">
        <ol className="flex flex-col" aria-label={COPY.pitchProcessTitle}>
          {stages.map((s) => {
            const color = STAGE_COLOR[s.key];
            const next = STAGE_COLOR[NEXT[s.key]];
            // 같은 관절의 생성 · 흡수를 한 줄로 묶음(관절 안 전달은 표에서만)
            const joints = new Map<string, { gen?: EnergyItem; abs?: EnergyItem }>();
            for (const it of s.items) {
              if (it.kind === "transfer") continue;
              const key = jointShort(it.name);
              const row = joints.get(key) ?? {};
              if (it.kind === "generation") row.gen = it;
              else row.abs = it;
              joints.set(key, row);
            }
            return (
              <li key={s.key} className="grid grid-cols-[24px_minmax(0,1fr)] gap-x-3">
                <span className="mt-0.5 flex justify-center" aria-hidden="true">
                  <span className="size-4 rounded-full border-[3px] bg-surface" style={{ borderColor: color }} />
                </span>
                <div className="flex min-w-0 flex-col gap-2 pb-1">
                  <p className="text-h4 text-ink">{s.label}</p>
                  {joints.size > 0 && (
                    <div
                      className={cx(
                        "grid items-start gap-x-4 gap-y-2.5 rounded-el bg-inset/70 p-2.5",
                        joints.size > 1 ? "grid-cols-[minmax(4.5rem,auto)_minmax(0,1fr)_minmax(0,1fr)]" : "grid-cols-2",
                      )}
                    >
                      {joints.size > 1 && <span />}
                      <span className="text-[11px] font-semibold text-ink-3">{COPY.kind.generation}</span>
                      <span className="text-[11px] font-semibold text-ink-3">{COPY.kind.absorption}</span>
                      {[...joints.entries()].map(([name, r]) => (
                        <div key={name} className="contents">
                          {joints.size > 1 && <span className="pt-px text-[12px] text-ink-2">{name}</span>}
                          <Cell it={r.gen} focus={focus} />
                          <Cell it={r.abs} focus={focus} />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                {s.out.length > 0 && (
                  <>
                    <span className="flex justify-center gap-0.5 py-1" aria-hidden="true">
                      {s.out.map((o) => (
                        <span
                          key={o.code}
                          className="min-h-12 rounded-full transition-[transform,opacity] duration-500 ease-out starting:scale-y-0 starting:opacity-0"
                          style={{ width: thick(o.value), background: `linear-gradient(180deg, ${color}, ${next})`, transformOrigin: "top" }}
                        />
                      ))}
                    </span>
                    <div className="flex min-w-0 flex-col gap-3 py-2.5">
                      {s.out.map((o) => (
                        <LinkRow
                          key={o.code}
                          it={o}
                          color={next}
                          focus={focus}
                          label={s.out.length > 1 ? `${jointShort(o.name)} · ${phaseIn(o.name) ?? ""}` : s.outLabel}
                        />
                      ))}
                    </div>
                  </>
                )}
              </li>
            );
          })}
        </ol>

        <aside className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5 border-t border-line pt-3 text-sup text-ink-3 @4xl:border-t-0 @4xl:pt-0">
            <p className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-3 w-0.5 rounded-full bg-gold" aria-hidden="true" />
                {COPY.fastRulePitch(fast.n_fast, formatSpeed(mphToKmh(fast.fast_cut.value), unit))} · {COPY.fastMedianNote}
              </span>
            </p>
            <p>{COPY.kindLegend}</p>
            <p>{COPY.percentileLegend}</p>
            <p>{COPY.explainNote}</p>
          </div>

          <details className="group rounded-el border border-line">
            <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-2 px-3.5 text-[13px] font-semibold text-ink-2 hover:text-ink [&::-webkit-details-marker]:hidden">
              {COPY.jointTable(items.length)}
              <svg width="10" height="10" viewBox="0 0 10 10" className="transition-transform duration-150 group-open:rotate-180" aria-hidden="true">
                <path d="M1 3L5 7L9 3" fill="none" stroke="currentColor" strokeWidth="1.6" />
              </svg>
            </summary>
            <TableRegion label={COPY.jointTable(items.length)} className="border-t border-line">
              <table className="tbl tbl-responsive">
                <thead>
                  <tr>
                    {COPY.jointCols.map((c, i) => (
                      <th key={c} scope="col" className={i >= 2 && i <= 4 ? "ra" : undefined}>
                        {c}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {items.map((it) => (
                    <tr key={it.code}>
                      <td data-label={COPY.jointCols[0]} className="whitespace-normal">
                        {it.name}
                      </td>
                      <td data-label={COPY.jointCols[1]}>{COPY.kind[it.kind]}</td>
                      <td data-label={COPY.jointCols[2]} className="ra font-mono tabular-nums">
                        {num(it.value)}
                      </td>
                      <td data-label={COPY.jointCols[3]} className="ra font-mono tabular-nums text-ink-2">
                        {num(it.fastMedian)}
                      </td>
                      <td data-label={COPY.jointCols[4]} className="ra font-mono tabular-nums text-ink-2">
                        {it.percentile === null ? "—" : Math.round(it.percentile)}
                      </td>
                      <td data-label={COPY.jointCols[5]}>
                        <TagBadge it={it} focus={focus} sample={sampleOf([it.code])} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableRegion>
          </details>
        </aside>
      </div>
    </section>
  );
});
