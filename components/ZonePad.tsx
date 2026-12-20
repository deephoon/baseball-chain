"use client";

// 3×3 존 + 존 밖 탭 패드. 칸은 타자 기준(열 = 몸쪽 · 가운데 · 바깥쪽, 행 = 높음 · 중간 · 낮음)
// 빠른 기록(md, 칸별 기록 수 표시)과 영상 기록 카드(sm)에서 같이 씀
// 모양: 시안 9분할 존 패드(안쪽 면 · 점선 테두리 · 누름 0.94). 고른 칸은 브랜드 테두리 + 체크

import type { ReactNode } from "react";
import type { Zone } from "@/lib/session";
import { cx } from "./ui";

export const ZONE_GRID: Zone[] = ["in-1", "in-2", "in-3", "in-4", "in-5", "in-6", "in-7", "in-8", "in-9"];
export const ROWS = ["높음", "중간", "낮음"];
export const COLS = ["몸쪽", "가운데", "바깥쪽"];

export function zoneName(z: Zone): string {
  if (z === "out") return "존 밖";
  const k = Number(z.slice(3)) - 1;
  return `${ROWS[Math.floor(k / 3)]} ${COLS[k % 3]}`;
}

const CELL = {
  base: "relative flex flex-col items-center justify-center gap-0.5 rounded-el border transition-[transform,border-color,background-color,color] duration-150 ease-out active:scale-[0.94] disabled:cursor-not-allowed disabled:opacity-[0.42] disabled:active:scale-100",
  off: "border-line-default bg-card text-ink hover:border-focus hover:bg-raised",
  on: "border-brand bg-brand-subtle text-white shadow-[inset_0_0_0_1px_var(--brand-primary)]",
};

export default function ZonePad({
  value,
  onPick,
  label,
  note,
  count,
  size = "md",
  outDisabled = false,
}: {
  value: Zone | null;
  onPick: (z: Zone) => void;
  label: string;
  // 칸에 덧붙일 짧은 표시(예: 투수 노린 칸 "노림"). 읽기 이름에도 붙음
  note?: (z: Zone) => string | null;
  // 칸별 기록 수(빠른 기록). 없으면 숫자 표시 안 함
  count?: (z: Zone) => number;
  size?: "sm" | "md";
  // 존 밖 버튼 끄기(예: 투수 노린 칸 단계)
  outDisabled?: boolean;
}) {
  const md = size === "md";
  const out = value === "out";
  const outNote = note?.("out");
  return (
    <div
      role="group"
      aria-label={label}
      className={cx("flex flex-col gap-1.5", md && "mx-auto w-full max-w-[320px] rounded-card border border-dashed border-line-strong bg-inset p-3")}
    >
      <div className="grid grid-cols-[30px_repeat(3,minmax(0,1fr))] gap-1.5">
        <span />
        {COLS.map((c) => (
          <span key={c} className="text-center text-[11px] text-ink-3">
            {c}
          </span>
        ))}
        {ZONE_GRID.map((z, i) => {
          const on = value === z;
          const n = count?.(z);
          const tag = note?.(z) ?? null;
          return (
            <ZoneRow key={z} rowLabel={i % 3 === 0 ? ROWS[i / 3] : null}>
              <button
                type="button"
                aria-pressed={on}
                aria-label={`${zoneName(z)}${tag ? `, ${tag}` : ""}${n !== undefined ? `, 기록 ${n}구` : ""}`}
                title={`${zoneName(z)}${md ? " 기록" : ""}`}
                onClick={() => onPick(z)}
                className={cx(CELL.base, on ? CELL.on : CELL.off, md ? "aspect-[1/1.08] min-h-14" : "h-11")}
              >
                {on && <Check />}
                {n !== undefined && (
                  <>
                    <span className="font-mono text-[15px] font-bold tabular-nums leading-none">{n}</span>
                    <span className={cx("text-[10.5px] leading-none", on ? "text-white/80" : "text-ink-3")}>구</span>
                  </>
                )}
                {tag && <span className="text-[11px] font-semibold leading-none text-gold">{tag}</span>}
              </button>
            </ZoneRow>
          );
        })}
      </div>
      <div className="grid grid-cols-[30px_minmax(0,1fr)] gap-1.5">
        <span />
        <button
          type="button"
          aria-pressed={out}
          disabled={outDisabled}
          onClick={() => onPick("out")}
          className={cx(CELL.base, "h-10 flex-row gap-2 text-[12px] font-semibold", out ? CELL.on : CELL.off)}
        >
          {out && <Check />}
          존 밖 (볼)
          {count && (
            <span className="text-[11px] font-normal text-ink-3">
              <span className="font-mono tabular-nums">{count("out")}</span>구
            </span>
          )}
          {outNote && <span className="text-[11px] text-gold">{outNote}</span>}
        </button>
      </div>
      {md && (
        <svg width="110" height="22" viewBox="0 0 110 22" aria-hidden="true" className="mx-auto mt-0.5 block">
          <polygon points="10,2 100,2 100,10 55,20 10,10" fill="#1b1b26" stroke="#343445" strokeWidth="1.2" />
          <text x="55" y="12" textAnchor="middle" fill="#8d8da2" fontSize="9">
            홈플레이트
          </text>
        </svg>
      )}
    </div>
  );
}

// 행 첫 칸 앞에만 행 이름
function ZoneRow({ rowLabel, children }: { rowLabel: string | null; children: ReactNode }) {
  return (
    <>
      {rowLabel !== null && <span className="flex items-center text-[11px] text-ink-3">{rowLabel}</span>}
      {children}
    </>
  );
}

function Check() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" className="absolute right-1.5 top-1.5">
      <path d="M2.5 6.2l2.3 2.3 4.7-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
