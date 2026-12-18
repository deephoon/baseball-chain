// 공통 화면 부품 정의 (globals.css 토큰 기반)

import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(" ");
}

// 12열 그리드 외부 컨테이너 (최대 1280px, 좌우 여백 16/24/32px)
export function Container({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cx("mx-auto w-full max-w-[1280px] px-4 md:px-6 lg:px-8", className)}>{children}</div>;
}

export function Grid({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cx("grid grid-cols-4 gap-4 md:grid-cols-8 md:gap-5 lg:grid-cols-12 lg:gap-6", className)}>{children}</div>;
}

export function Eyebrow({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <p className={cx("text-xs font-medium tracking-[0.02em] text-ink-3", className)}>{children}</p>
  );
}

export function Card({ className, children, as = "div" }: { className?: string; children: ReactNode; as?: "div" | "section" | "aside" }) {
  const C = as;
  return <C className={cx("rounded-card border border-line bg-surface shadow-card", className)}>{children}</C>;
}

export function CardHeader({ title, hint, right }: { title: ReactNode; hint?: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 px-4 pt-4 md:px-5 md:pt-5">
      <div className="min-w-0">
        <h2 className="text-sm font-semibold text-ink">{title}</h2>
        {hint && <p className="mt-1 text-xs leading-relaxed text-ink-3">{hint}</p>}
      </div>
      {right}
    </div>
  );
}

// 무채색 배지 단계: neutral(기본), strong(강조 테두리), inverse(반전 채움, 주의 표시용)
type Tone = "neutral" | "strong" | "inverse";
const TONES: Record<Tone, string> = {
  neutral: "bg-raised text-ink-2 ring-line",
  strong: "bg-transparent text-ink ring-line-strong",
  inverse: "bg-ink text-canvas ring-ink",
};

export function Badge({ tone = "neutral", children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return (
    <span className={cx("inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset", TONES[tone], className)}>
      {children}
    </span>
  );
}

export type Evidence = "실측" | "계산" | "추정";
// 근거 종류는 색 대신 모양으로 구분: 실측 채움, 계산 실선, 추정 점선
const EVIDENCE_STYLE: Record<Evidence, string> = {
  실측: "bg-ink text-canvas border-ink",
  계산: "bg-transparent text-ink border-ink-3",
  추정: "bg-transparent text-ink-2 border-dashed border-ink-3",
};
export function EvidenceBadge({ kind }: { kind: Evidence }) {
  return (
    <span className={cx("inline-flex shrink-0 items-center rounded-md border px-1.5 py-px text-xs font-medium", EVIDENCE_STYLE[kind])}>
      {kind}
    </span>
  );
}

const BTN = {
  primary: "bg-ink text-canvas hover:bg-white",
  secondary: "bg-raised text-ink ring-1 ring-inset ring-line-strong hover:bg-[#222222] hover:ring-ink-3/60",
  ghost: "text-ink-2 hover:bg-raised hover:text-ink",
};
const SIZE = {
  sm: "min-h-10 px-3.5 text-[13px] sm:min-h-0 sm:h-8 sm:px-3",
  md: "min-h-10 px-4 text-sm sm:h-10",
  lg: "min-h-12 px-5 text-[15px]",
};
const INTERACTIVE_MOTION =
  "transition-[background-color,border-color,color,box-shadow,transform] duration-150 ease-out active:scale-[0.98]";

export function ButtonLink({
  variant = "secondary",
  size = "md",
  className,
  ...p
}: ComponentProps<typeof Link> & { variant?: keyof typeof BTN; size?: keyof typeof SIZE }) {
  return (
    <Link
      {...p}
      className={cx("inline-flex items-center justify-center gap-2 rounded-lg font-medium", INTERACTIVE_MOTION, BTN[variant], SIZE[size], className)}
    />
  );
}

export function Button({
  variant = "secondary",
  size = "md",
  className,
  ...p
}: ComponentProps<"button"> & { variant?: keyof typeof BTN; size?: keyof typeof SIZE }) {
  return (
    <button
      type="button"
      {...p}
      className={cx(
        "inline-flex items-center justify-center gap-2 rounded-lg font-medium disabled:cursor-not-allowed disabled:opacity-40 disabled:active:scale-100",
        INTERACTIVE_MOTION,
        BTN[variant],
        SIZE[size],
        className,
      )}
    />
  );
}

// 다중 옵션 중 단일 값 선택용 묶음 버튼 (재생 속도, 표시 방식 등)
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
  size = "sm",
  className,
}: {
  value: T;
  options: { value: T; label: ReactNode; title?: string }[];
  onChange: (v: T) => void;
  label: string;
  size?: "xs" | "sm";
  className?: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className={cx("inline-flex rounded-lg bg-canvas/75 p-0.5 ring-1 ring-inset ring-line", className)}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            title={o.title}
            onClick={() => onChange(o.value)}
            className={cx(
              "rounded-md font-medium transition-[background-color,color,transform] duration-150 ease-out active:scale-[0.97]",
              size === "xs"
                ? "min-h-10 px-2.5 text-xs sm:min-h-0 sm:h-7 sm:px-2"
                : "min-h-10 px-3 text-xs sm:min-h-0 sm:h-8 sm:px-2.5",
              on ? "bg-ink text-canvas shadow-sm" : "text-ink-2 hover:text-ink",
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export function Stat({ value, unit, label }: { value: ReactNode; unit?: string; label: ReactNode }) {
  return (
    <div>
      <p className="text-3xl font-semibold tabular-nums tracking-tight text-ink md:text-4xl">
        {value}
        {unit && <span className="ml-1 text-base font-normal text-ink-3">{unit}</span>}
      </p>
      <p className="mt-1.5 text-sm leading-snug text-ink-2">{label}</p>
    </div>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-flex h-5 min-w-5 items-center justify-center rounded border border-line-strong bg-raised px-1.5 font-mono text-xs text-ink-2">
      {children}
    </kbd>
  );
}
