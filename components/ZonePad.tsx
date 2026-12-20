"use client";

// 3×3 존 + 존 밖 탭 패드. 칸은 타자 기준(열 = 몸쪽·가운데·바깥쪽, 행 = 높음·중간·낮음)
// 빠른 기록과 영상 기록 카드에서 같이 씀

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

export default function ZonePad({
  value,
  onPick,
  label,
  mark,
  size = "md",
  outDisabled = false,
}: {
  value: Zone | null;
  onPick: (z: Zone) => void;
  label: string;
  // 칸마다 덧붙일 표시(예: 노린 칸)
  mark?: (z: Zone) => ReactNode;
  size?: "sm" | "md";
  // 존 밖 버튼 끄기(예: 투수 노린 칸 단계)
  outDisabled?: boolean;
}) {
  const cell = size === "sm" ? "h-11" : "h-16 sm:h-14";
  return (
    <div role="group" aria-label={label} className="flex flex-col gap-1.5">
      <div className="grid grid-cols-[auto_repeat(3,minmax(0,1fr))] gap-1 text-[11px] text-ink-3">
        <span />
        {COLS.map((c) => (
          <span key={c} className="text-center">{c}</span>
        ))}
        {ZONE_GRID.map((z, i) => (
          <ZoneCell key={z} z={z} rowLabel={i % 3 === 0 ? ROWS[i / 3] : null} on={value === z} onPick={onPick} cell={cell} mark={mark?.(z)} />
        ))}
      </div>
      <button
        type="button"
        aria-pressed={value === "out"}
        disabled={outDisabled}
        onClick={() => onPick("out")}
        className={cx(
          "ml-auto h-10 w-[calc(100%-2.25rem)] rounded-lg text-xs font-medium ring-1 ring-inset transition-[background-color,color,transform] duration-150 active:scale-[0.98]",
          outDisabled
            ? "cursor-not-allowed bg-canvas/40 text-ink-3 ring-line"
            : value === "out"
              ? "bg-ink text-canvas ring-ink"
              : "bg-canvas/60 text-ink-2 ring-line hover:text-ink",
        )}
      >
        존 밖 (볼){mark?.("out")}
      </button>
    </div>
  );
}

function ZoneCell({ z, rowLabel, on, onPick, cell, mark }: { z: Zone; rowLabel: string | null; on: boolean; onPick: (z: Zone) => void; cell: string; mark: ReactNode }) {
  return (
    <>
      {/* 행 첫 칸 앞에만 행 이름 */}
      {rowLabel !== null && <span className="flex w-8 items-center text-[11px] text-ink-3">{rowLabel}</span>}
      <button
        type="button"
        aria-pressed={on}
        aria-label={zoneName(z)}
        onClick={() => onPick(z)}
        className={cx(
          cell,
          "relative rounded-lg text-xs font-medium ring-1 ring-inset transition-[background-color,color,transform] duration-150 active:scale-[0.97]",
          on ? "bg-ink text-canvas ring-ink" : "bg-raised/70 text-ink-2 ring-line-strong hover:bg-raised",
        )}
      >
        {mark}
      </button>
    </>
  );
}
