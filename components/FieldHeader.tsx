// 현장 화면 머리: 머리말 · 제목 · 설명 + 두 화면(영상 진단 /analyze · 빠른 기록 /report) 사이 이동 탭
// 주 메뉴 "영상 진단 · 기록" 한 항목 아래 두 화면이라 같은 머리를 씀(lib/nav.ts field 항목)

import Link from "next/link";
import type { ReactNode } from "react";
import { cx } from "./ui";

const TABS = [
  { key: "analyze", href: "/analyze", label: "영상 진단" },
  { key: "report", href: "/report", label: "빠른 기록 · 약점 지도" },
] as const;

export type FieldScreen = (typeof TABS)[number]["key"];

// 세그먼트 모양의 링크 묶음. 현재 화면은 aria-current
export function FieldTabs({ current }: { current: FieldScreen }) {
  return (
    <nav aria-label="영상 진단 · 기록 화면" className="seg">
      {TABS.map((t) => {
        const on = t.key === current;
        return (
          <Link
            key={t.key}
            href={t.href}
            aria-current={on ? "page" : undefined}
            className={cx(
              "inline-flex h-7 items-center rounded-[6px] px-[11px] text-[12px] font-semibold whitespace-nowrap transition-[background-color,color,transform] duration-150 ease-out active:scale-[0.97] max-tablet:min-h-10",
              on ? "bg-ink text-on-light" : "text-ink-2 hover:text-ink",
            )}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}

export default function FieldHeader({
  current,
  title,
  lead,
  aside,
}: {
  current: FieldScreen;
  title: string;
  lead: ReactNode;
  aside?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
      <div className="min-w-0 max-w-[760px] flex-1 basis-[420px]">
        <p className="text-eyebrow text-ink-3">04 · 불펜 · 타격 케이지 현장</p>
        <h1 className="mt-1 text-h1 text-ink">{title}</h1>
        <p className="mt-1.5 text-[15px] leading-[1.65] text-ink-2">{lead}</p>
      </div>
      <div className="flex flex-col items-start gap-2 tablet:items-end">
        <FieldTabs current={current} />
        {aside && <div className="flex flex-wrap items-center gap-2 tablet:justify-end">{aside}</div>}
      </div>
    </header>
  );
}
