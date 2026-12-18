// 공통 화면 부품입니다. 모든 화면은 이 부품과 globals.css 토큰만 씁니다.

import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(" ");
}

// 12열 그리드를 담는 바깥 틀(최대 1280px, 좌우 여백 16/24/32px)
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
    <div className="flex items-start justify-between gap-3 px-4 pt-4 md:px-5">
      <div className="min-w-0">
        <h2 className="text-sm font-semibold text-ink">{title}</h2>
        {hint && <p className="mt-0.5 text-xs leading-relaxed text-ink-3">{hint}</p>}
      </div>
      {right}
    </div>
  );
}

type Tone = "neutral" | "sky" | "violet" | "amber" | "emerald" | "rose";
const TONES: Record<Tone, string> = {
  neutral: "bg-raised text-ink-2 ring-line",
  sky: "bg-sky-500/10 text-sky-300 ring-sky-500/20",
  violet: "bg-violet-500/10 text-violet-300 ring-violet-500/20",
  amber: "bg-amber-500/10 text-amber-300 ring-amber-500/20",
  emerald: "bg-emerald-500/10 text-emerald-300 ring-emerald-500/20",
  rose: "bg-rose-500/10 text-rose-300 ring-rose-500/20",
};

export function Badge({ tone = "neutral", children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return (
    <span className={cx("inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium ring-1 ring-inset", TONES[tone], className)}>
      {children}
    </span>
  );
}

export type Evidence = "실측" | "계산" | "추정";
export function EvidenceBadge({ kind }: { kind: Evidence }) {
  return <Badge tone={kind === "실측" ? "sky" : kind === "계산" ? "violet" : "amber"}>{kind}</Badge>;
}

const BTN = {
  primary: "bg-ink text-canvas hover:bg-white",
  secondary: "bg-raised text-ink ring-1 ring-inset ring-line-strong hover:bg-[#1b1b24]",
  ghost: "text-ink-2 hover:bg-raised hover:text-ink",
};
const SIZE = { sm: "h-8 px-3 text-[13px]", md: "h-10 px-4 text-sm", lg: "h-12 px-5 text-[15px]" };

export function ButtonLink({
  variant = "secondary",
  size = "md",
  className,
  ...p
}: ComponentProps<typeof Link> & { variant?: keyof typeof BTN; size?: keyof typeof SIZE }) {
  return (
    <Link
      {...p}
      className={cx("inline-flex items-center justify-center gap-2 rounded-lg font-medium transition", BTN[variant], SIZE[size], className)}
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
        "inline-flex items-center justify-center gap-2 rounded-lg font-medium transition disabled:cursor-not-allowed disabled:opacity-40",
        BTN[variant],
        SIZE[size],
        className,
      )}
    />
  );
}

// 여러 값 중 하나를 고르는 묶음 버튼(재생 속도, 표시 방식 등)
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
    <div role="radiogroup" aria-label={label} className={cx("inline-flex rounded-lg bg-canvas/70 p-0.5 ring-1 ring-inset ring-line", className)}>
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
              "rounded-md font-medium transition",
              size === "xs" ? "h-6 px-2 text-[11px]" : "h-7 px-2.5 text-xs",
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
      <p className="mt-1 text-sm text-ink-3">{label}</p>
    </div>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-flex h-5 min-w-5 items-center justify-center rounded border border-line-strong bg-raised px-1 font-mono text-[10px] text-ink-2">
      {children}
    </kbd>
  );
}
