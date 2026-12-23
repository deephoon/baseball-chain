"use client";

// 코칭 부품 공용 조각: 구역 머리 · 탭 · 폭 측정 훅 · 장면 이동 버튼 · 방향 범위 막대 · 미니 막대

import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import type { CameraView } from "../TrialScene";
import RangeBar from "../RangeBar";
import { Badge, StatusMark, cx } from "../ui";
import { EVENT_LABELS, type Trial } from "@/lib/trial";
import { judgeRange, type Stats } from "@/lib/obp";
import type { Tier } from "@/lib/coach";
import { COPY } from "./copy";
import { eventMs } from "./model";

export type SeekFn = (ms: number, opts?: { pause?: boolean; view?: CameraView }) => void;

// ---------- 구역 머리 ----------

export function SectionHead({ id, title, hint, right, level = 3 }: { id?: string; title: ReactNode; hint?: ReactNode; right?: ReactNode; level?: 3 | 4 }) {
  const H = level === 3 ? "h3" : "h4";
  return (
    <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
      <div className="min-w-0 flex-1 basis-60">
        <H id={id} className={level === 3 ? "text-h3 text-ink" : "text-h4 text-ink"}>
          {title}
        </H>
        {hint && <p className="mt-1 max-w-[68ch] text-sup text-ink-3">{hint}</p>}
      </div>
      {right && <div className="flex flex-wrap items-center gap-2">{right}</div>}
    </div>
  );
}

export function TierBadge({ tier }: { tier: Tier }) {
  return <Badge tone={tier === "강" ? "brand" : "neutral"}>{COPY.tier(tier)}</Badge>;
}

// ---------- 폭 측정 ----------

// 요소 내용 폭(px). 처음 그릴 때는 0, ResizeObserver 첫 알림에서 채워짐
export function useWidth<T extends HTMLElement>(): [RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

// ---------- 탭 ----------

// 표준 탭: 방향키 · Home · End로 이동, 선택된 탭만 Tab 순서에 들어감. 재생 화면 단축키(← →)로 번지지 않게 막음
// 좁은 칸(390px 등)에서 탭이 가려지지 않게 가로 스크롤 대신 줄바꿈
export function Tabs<T extends string>({
  label,
  idBase,
  tabs,
  value,
  onChange,
}: {
  label: string;
  idBase: string;
  tabs: { value: T; label: ReactNode }[];
  value: T;
  onChange: (v: T) => void;
}) {
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = tabs.findIndex((t) => t.value === value);
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    let next: number | null = null;
    if (step) next = (i + step + tabs.length) % tabs.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = tabs.length - 1;
    if (next === null) return;
    e.preventDefault();
    e.stopPropagation();
    onChange(tabs[next].value);
    e.currentTarget.querySelector<HTMLButtonElement>(`#${CSS.escape(`${idBase}-tab-${tabs[next].value}`)}`)?.focus();
  };
  return (
    <div
      role="tablist"
      aria-label={label}
      onKeyDown={onKeyDown}
      className="-mx-1 flex flex-wrap gap-0.5 border-b border-line px-1"
    >
      {tabs.map((t) => {
        const on = t.value === value;
        return (
          <button
            key={t.value}
            id={`${idBase}-tab-${t.value}`}
            type="button"
            role="tab"
            aria-selected={on}
            aria-controls={`${idBase}-panel-${t.value}`}
            tabIndex={on ? 0 : -1}
            onClick={() => onChange(t.value)}
            className={cx(
              "relative inline-flex h-10 flex-none items-center gap-1.5 rounded-t-el px-3 text-[13px] font-medium whitespace-nowrap text-ink-2",
              "transition-[color,background-color] duration-150 ease-out",
              "after:absolute after:inset-x-2.5 after:-bottom-px after:h-0.5 after:rounded-full after:bg-transparent",
              "aria-selected:font-semibold aria-selected:text-ink aria-selected:after:bg-brand",
              "hover:bg-white/[0.04] hover:text-ink",
            )}
          >
            {t.label}
          </button>
        );
      })}
    </div>
  );
}

// ---------- 장면 이동 ----------

// 이벤트 장면으로 이동(일시정지 + 카메라). 이벤트가 없으면 버튼 대신 이유를 글자로 보여 줌
export function SceneButton({
  trial,
  event,
  at,
  view,
  onSeek,
  size = "sm",
  className,
}: {
  trial: Trial;
  event: string | null;
  // 이벤트가 아닌 순간(시각과 이름). 주면 event 대신 씀
  at?: { ms: number; name: string };
  view: CameraView;
  onSeek: SeekFn;
  size?: "sm" | "md";
  className?: string;
}) {
  const ms = at ? at.ms : eventMs(trial, event);
  const name = at ? at.name : event && (EVENT_LABELS[event] ?? event);
  if (!name || ms === null) {
    return <span className={cx("text-sup text-ink-3", className)}>{event ? COPY.noSceneTime : COPY.noSceneEvent}</span>;
  }
  return (
    <button type="button" className={cx("btn btn-s", size === "sm" ? "btn-sm" : "btn-md", className)} onClick={() => onSeek(ms, { pause: true, view })}>
      <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
        <path d="M2 1L9 5L2 9Z" fill="currentColor" />
      </svg>
      {COPY.seeScene(name)}
    </button>
  );
}

// ---------- 방향 범위 막대 ----------

// 범위 막대(components/RangeBar) + 빠른 쪽 방향 표시 + 판정 글자(색만으로 전달하지 않음)
export function DirRangeBar({
  value,
  stats,
  dir,
  format,
  width = 300,
  showStatus = true,
}: {
  value: number;
  stats: Stats | null;
  dir: 1 | -1 | null;
  format: (v: number) => string;
  width?: number;
  showStatus?: boolean;
}) {
  const status = judgeRange(value, stats);
  return (
    <div className="flex w-full min-w-0 flex-col gap-1" style={{ maxWidth: width }}>
      {dir !== null && (
        <p className={cx("flex px-2.5 text-[11px] font-semibold text-gold", dir > 0 ? "justify-end" : "justify-start")} aria-hidden="true">
          {dir > 0 ? `${COPY.fastSide} →` : `← ${COPY.fastSide}`}
        </p>
      )}
      <div className="w-full [&_svg]:h-auto [&_svg]:w-full">
        <RangeBar value={value} stats={stats} width={width} format={format} />
      </div>
      {showStatus && status && <StatusMark status={status} />}
    </div>
  );
}

// ---------- 미니 막대(값 vs 기준 눈금) ----------

// 0부터 값까지 채우고 기준(빠른 쪽 중앙값)에 금색 눈금. max는 함께 놓는 막대끼리 같은 축
export function BulletBar({ value, mark, max, color = "var(--text-secondary)", label }: { value: number | null; mark: number | null; max: number; color?: string; label: string }) {
  const pct = (v: number) => `${Math.max(0, Math.min(1, v / (max || 1))) * 100}%`;
  return (
    <span role="img" aria-label={label} title={label} className="relative block h-2 w-full min-w-16 rounded-full bg-raised">
      {value !== null && value > 0 && <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: pct(value), background: color }} />}
      {mark !== null && <span className="absolute -top-1 -bottom-1 w-0.5 -translate-x-1/2 rounded-full bg-gold" style={{ left: pct(mark) }} />}
    </span>
  );
}
