// 열지도 칸: 값 + 표본 수. 표본 5건 미만은 빗금 · 비활성("표본 부족"), 주의 구간은 코랄 테두리
// 누르면 해당 리그 · 구간 목록으로 이동(href). onClick은 이동 전 알림 등에 씀

import Link from "next/link";
import type { MouseEventHandler, ReactNode } from "react";
import { HM_RAMP, MIN_HEAT_SAMPLE } from "@/lib/viz";
import { cx } from "./ui";

export { MIN_HEAT_SAMPLE };

export default function HeatCell({
  value,
  n,
  ramp,
  warn = false,
  title,
  ariaLabel,
  href,
  onClick,
}: {
  value: ReactNode; // 단위 포함 표시값(예 "85%")
  n: number;
  ramp: number; // heatRampIndex 결과 0~5
  warn?: boolean;
  title: string;
  // 화면 읽기 이름(값 · 표본 수 · 이동 안내). 없으면 title
  ariaLabel?: string;
  href: string;
  onClick?: MouseEventHandler<HTMLAnchorElement>;
}) {
  if (n < MIN_HEAT_SAMPLE) {
    return (
      <span className="hm-cell hm-low-sample" aria-disabled="true" title={title}>
        <span className="text-center text-[11px] leading-[14px]">표본 부족</span>
        <span className="font-mono text-[11px] tabular-nums">{n}건</span>
      </span>
    );
  }
  const c = HM_RAMP[ramp];
  return (
    <Link href={href} onClick={onClick} className={cx("hm-cell", warn && "hm-warn")} style={{ background: c.bg, color: c.fg }} title={title} aria-label={ariaLabel ?? title}>
      <span className="hm-value font-mono font-bold tabular-nums">{value}</span>
      <span className="font-mono text-[11px] tabular-nums opacity-[0.84]">{n}건</span>
    </Link>
  );
}

// 범례: 최소값 · 램프 6칸 · 최대값
export function HeatLegend({ min, max }: { min: string; max: string }) {
  return (
    <span className="inline-flex items-center gap-2">
      <span className="font-mono text-sup text-ink-3">{min}</span>
      <span className="inline-flex gap-1" aria-hidden="true">
        {HM_RAMP.map((c) => (
          <span key={c.bg} className="inline-block h-2.5 w-6 rounded-[3px] border border-white/[0.08]" style={{ background: c.bg }} />
        ))}
      </span>
      <span className="font-mono text-sup text-ink-3">{max}</span>
    </span>
  );
}
