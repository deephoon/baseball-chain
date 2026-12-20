// 범위 막대: 비교군 10~90%(옅은 막대) · 25~75%(짙은 막대) · 중앙값(세로 눈금) 위에 이 동작(점)과 비교 대상 B(마름모)
// 판정 글자는 옆 칸에 StatusMark로 따로 둠(색만으로 전달하지 않음)

import { judgeRange, type Stats } from "@/lib/obp";
import { rangeBarLayout, STATUS_COLOR } from "@/lib/viz";

export default function RangeBar({
  value,
  stats,
  width = 230,
  valueB = null,
  format = (v) => v.toFixed(1),
}: {
  value: number | null | undefined;
  stats: Stats | null;
  width?: number;
  valueB?: number | null;
  format?: (v: number) => string;
}) {
  if (value == null || !Number.isFinite(value) || !stats) return <span className="text-sup text-ink-3">데이터 없음</span>;
  const l = rangeBarLayout(value, stats, width, valueB);
  const status = judgeRange(value, stats) ?? "in";
  // 축 밖 값: 점은 끝에 고정, 바깥쪽 화살표와 라벨로 실제 값을 알림
  const out = l.clamped ? `축 밖 값(실제 ${format(value)})` : null;
  return (
    <svg width={width} height={28} viewBox={`0 0 ${width} 28`} role="img" aria-label={out ? `비교군 범위 대비 위치. ${out}` : "비교군 범위 대비 위치"} className="block">
      <rect x={6} y={12} width={width - 12} height={4} rx={2} fill="#1b1b26" />
      <rect x={l.x10} y={10} width={Math.max(4, l.x90 - l.x10)} height={8} rx={4} fill="#2c2c3d" />
      <rect x={l.x25} y={10} width={Math.max(4, l.x75 - l.x25)} height={8} rx={4} fill="#3d3d54" />
      <rect x={l.xMed - 1} y={6} width={2} height={16} rx={1} fill="#9c9cb4" />
      {l.xB != null && valueB != null && (
        <polygon points={`${l.xB},6 ${l.xB + 5.5},14 ${l.xB},22 ${l.xB - 5.5},14`} fill="#7dd3fc" stroke="#0e0e14" strokeWidth={1.6}>
          <title>{`비교 대상 B: ${format(valueB)}`}</title>
        </polygon>
      )}
      {l.clamped && (
        <polygon
          data-clamped={l.clamped}
          points={l.clamped === "high" ? `${width},14 ${width - 5},9.5 ${width - 5},18.5` : `0,14 5,9.5 5,18.5`}
          fill={STATUS_COLOR[status]}
        >
          <title>{out}</title>
        </polygon>
      )}
      <circle cx={l.xVal} cy={14} r={6} fill={STATUS_COLOR[status]} stroke="#0e0e14" strokeWidth={2}>
        <title>{out ? `선택 동작: ${format(value)} · ${out}` : `선택 동작: ${format(value)}`}</title>
      </circle>
    </svg>
  );
}
