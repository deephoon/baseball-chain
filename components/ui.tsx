// 공통 화면 부품(상태 없음). 모양은 app/globals.css @layer components 클래스(.btn · .seg · .chip · .badge · .card …)
// 상태 · 브라우저 API가 필요한 부품(토스트 · 토글팁 · 대화상자)은 components/overlays.tsx

import Link from "next/link";
import type { ComponentProps, CSSProperties, HTMLAttributes, KeyboardEvent, ReactNode } from "react";
import type { Evidence } from "@/lib/glossary";
import type { RangeStatus } from "@/lib/obp";

export type { Evidence };

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(" ");
}

// 화면 본문 컨테이너: 내용 폭 최대 1320px(시안 main과 같음), 좌우 여백 24px(760px 이하 16px)
// 헤더는 시안대로 여백 포함 1320px(components/SiteHeader.tsx)
export function Container({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cx("mx-auto w-full max-w-[1368px] px-6 max-tablet:px-4", className)}>{children}</div>;
}

export function Grid({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cx("grid grid-cols-4 gap-4 md:grid-cols-8 md:gap-5 lg:grid-cols-12 lg:gap-6", className)}>{children}</div>;
}

export function Eyebrow({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cx("text-eyebrow text-ink-3", className)}>{children}</p>;
}

// ---------- 카드 ----------

type CardProps = {
  as?: "div" | "section" | "aside" | "article";
  // default = 기본 면, inset = 안쪽 패널(입력칸 바탕), alert = 범위 밖 · 경고
  variant?: "default" | "inset" | "alert";
  // p = 20px, sm = 14px 16px, 없으면 호출 쪽에서 지정
  pad?: "p" | "sm";
  className?: string;
  children: ReactNode;
} & Omit<HTMLAttributes<HTMLElement>, "className" | "children">;

export function cardClass({ variant = "default", pad, interactive }: { variant?: CardProps["variant"]; pad?: CardProps["pad"]; interactive?: boolean }) {
  return cx(
    variant === "inset" ? "card-inset" : "card",
    variant === "alert" && "card-alert",
    pad === "p" && "card-p",
    pad === "sm" && "card-sm",
    interactive && "card-interactive",
  );
}

export function Card({ as: C = "div", variant, pad, className, children, ...rest }: CardProps) {
  return (
    <C {...rest} className={cx(cardClass({ variant, pad }), className)}>
      {children}
    </C>
  );
}

// 누를 수 있는 카드는 링크로 만듦(키보드로 열 수 있게). 기본 세로 flex
export function CardLink({ variant, pad = "p", className, ...p }: ComponentProps<typeof Link> & { variant?: CardProps["variant"]; pad?: CardProps["pad"] }) {
  return <Link {...p} className={cx(cardClass({ variant, pad, interactive: true }), "flex flex-col", className)} />;
}

export function CardHeader({ title, hint, right }: { title: ReactNode; hint?: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 px-4 pt-4 md:px-5 md:pt-5">
      <div className="min-w-0">
        <h2 className="text-h3 text-ink">{title}</h2>
        {hint && <p className="mt-1 text-sup text-ink-3">{hint}</p>}
      </div>
      {right}
    </div>
  );
}

// ---------- 배지 ----------

// 근거 색(measured · calculated · estimated)은 근거 표시에만 씀. 장식에는 neutral · brand
type Tone = "neutral" | "brand" | "ok" | "out" | "measured" | "calculated" | "estimated" | "sky" | "amber" | "emerald" | "rose";
const TONES: Record<Tone, string> = {
  neutral: "b-n",
  brand: "b-brand",
  ok: "b-ok",
  out: "b-out",
  measured: "ev-m",
  calculated: "ev-c",
  estimated: "ev-e",
  // 예전 이름
  sky: "ev-m",
  amber: "ev-e",
  emerald: "b-ok",
  rose: "b-out",
};

export function Badge({ tone = "neutral", children, className, title }: { tone?: Tone; children: ReactNode; className?: string; title?: string }) {
  return (
    <span title={title} className={cx("badge", TONES[tone], className)}>
      {children}
    </span>
  );
}

const EVIDENCE_TONE: Record<Evidence, Tone> = { 실측: "measured", 계산: "calculated", 추정: "estimated" };
export function EvidenceBadge({ kind, className }: { kind: Evidence; className?: string }) {
  return (
    <Badge tone={EVIDENCE_TONE[kind]} className={className}>
      {kind}
    </Badge>
  );
}

// 기록 파일 header.evidence 값(measured · computed · estimated) → 근거 라벨
export function evidenceOf(v: string | undefined): Evidence | null {
  return v === "measured" ? "실측" : v === "computed" ? "계산" : v === "estimated" ? "추정" : null;
}

// ---------- 판정 표시(색 + 모양 + 글자) ----------

const STATUS_LABELS: Record<RangeStatus, string> = { in: "기준 범위", edge: "경계 구간", out: "범위 밖" };
// 연쇄 판정용 라벨
export const ORDER_LABELS: Partial<Record<RangeStatus, string>> = { in: "순서대로", out: "순서 어긋남" };

export function StatusMark({ status, labels, className }: { status: RangeStatus; labels?: Partial<Record<RangeStatus, string>>; className?: string }) {
  const text = labels?.[status] ?? STATUS_LABELS[status];
  return (
    <span className={cx("st", `st-${status}`, className)}>
      {status === "out" ? (
        <svg width="9" height="9" viewBox="0 0 10 10" aria-hidden="true">
          <path d="M5 0L10 9H0Z" fill="currentColor" />
        </svg>
      ) : status === "edge" ? (
        <span className="dot-hollow" aria-hidden="true" />
      ) : (
        <span className="dot bg-range-in" aria-hidden="true" />
      )}
      {text}
    </span>
  );
}

// ---------- 버튼 ----------

// primary = 빨강(화면당 1개), secondary = 보조, ghost = 글자형, danger = 지우기 · 되돌리기 어려운 동작
const BTN = { primary: "btn-p", secondary: "btn-s", ghost: "btn-g", danger: "btn-danger" };
// 높이: sm 28 · md 32 · lg 36(기본) · icon 32×32. 760px 이하 최소 40(주 버튼 44)
const SIZE = { sm: "btn-sm", md: "btn-md", lg: "", icon: "btn-icon" };
type BtnStyle = { variant?: keyof typeof BTN; size?: keyof typeof SIZE };

export function buttonClass({ variant = "secondary", size = "lg" }: BtnStyle = {}) {
  return cx("btn", BTN[variant], SIZE[size]);
}

export function ButtonLink({ variant, size, className, ...p }: ComponentProps<typeof Link> & BtnStyle) {
  return <Link {...p} className={cx(buttonClass({ variant, size }), className)} />;
}

export function Button({
  variant,
  size,
  loading = false,
  loadingLabel = "불러오는 중...",
  className,
  children,
  disabled,
  ...p
}: ComponentProps<"button"> & BtnStyle & { loading?: boolean; loadingLabel?: string }) {
  return (
    <button
      type="button"
      {...p}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cx(buttonClass({ variant, size }), className)}
    >
      {loading ? (
        <>
          <Spinner />
          {loadingLabel}
        </>
      ) : (
        children
      )}
    </button>
  );
}

// ---------- 세그먼트(하나만 고르는 묶음 버튼) ----------

// 방향키 · Home · End로 선택 이동, 선택된 버튼만 Tab으로 들어감(radiogroup 표준 동작)
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
  className,
}: {
  value: T;
  options: { value: T; label: ReactNode; title?: string; disabled?: boolean }[];
  onChange: (v: T) => void;
  label: string;
  // 예전 호출 호환용. 높이는 28px 하나
  size?: "xs" | "sm";
  className?: string;
}) {
  const enabled = options.filter((o) => !o.disabled);
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = enabled.findIndex((o) => o.value === value);
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    let next: number | null = null;
    if (step) next = (i + step + enabled.length) % enabled.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = enabled.length - 1;
    if (next === null || !enabled.length) return;
    e.preventDefault();
    // 화면 단축키(재생 화면 ← →)로 번지지 않게 막음
    e.stopPropagation();
    const v = enabled[next].value;
    onChange(v);
    e.currentTarget.querySelector<HTMLButtonElement>(`[data-value="${CSS.escape(v)}"]`)?.focus();
  };
  return (
    <div role="radiogroup" aria-label={label} className={cx("seg", className)} onKeyDown={onKeyDown}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            data-value={o.value}
            tabIndex={on ? 0 : -1}
            title={o.title}
            disabled={o.disabled}
            onClick={() => !on && onChange(o.value)}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

// ---------- 칩(필터) ----------

// neutral = "전체" · "선수별 대표 1건"처럼 기본값을 나타내는 칩(눌림이 흰색 계열)
export function Chip({ pressed, neutral, className, ...p }: Omit<ComponentProps<"button">, "aria-pressed"> & { pressed: boolean; neutral?: boolean }) {
  return <button type="button" {...p} aria-pressed={pressed} className={cx("chip", neutral && "chip-neutral", className)} />;
}

// ---------- 수치 ----------

export function Stat({ value, unit, label }: { value: ReactNode; unit?: string; label: ReactNode }) {
  return (
    <div>
      <p className="text-d3 tabular-nums text-ink">
        {value}
        {unit && <span className="ml-1 text-sup font-normal text-ink-3">{unit}</span>}
      </p>
      <p className="mt-1 text-lab text-ink-2">{label}</p>
    </div>
  );
}

// KPI 타일: 라벨 + 배지 / 값 + 단위 + 오른쪽 미니 그래프 / 각주
export function KpiTile({
  label,
  badge,
  value,
  unit,
  chart,
  foot,
  className,
}: {
  label: ReactNode;
  badge?: ReactNode;
  value: ReactNode;
  unit?: ReactNode;
  chart?: ReactNode;
  foot?: ReactNode;
  className?: string;
}) {
  return (
    <article className={cx("flex flex-col gap-3", className)}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-lab text-ink-2">{label}</span>
        {badge}
      </div>
      <div className="flex items-end justify-between gap-2.5">
        <p className="text-d3 tabular-nums text-ink">
          {value}
          {unit && <span className="ml-1 text-[13px] leading-[18px] font-normal text-ink-3">{unit}</span>}
        </p>
        {chart}
      </div>
      {foot && <p className="text-sup text-ink-3">{foot}</p>}
    </article>
  );
}

// 접는 구역: 제목 + 한 줄 답만 먼저 보이고, 누르면 표 · 그래프가 열림
export function Fold({ id, title, answer, children }: { id: string; title: ReactNode; answer?: ReactNode; children: ReactNode }) {
  return (
    <details className="fold">
      <summary>
        <h2 id={id} className="text-h2 text-ink">
          {title}
        </h2>
        {answer && <span className="fold-answer">{answer}</span>}
        <span className="fold-mark" aria-hidden="true" />
      </summary>
      <div className="fold-body">{children}</div>
    </details>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="kbd">{children}</kbd>;
}

// ---------- 상태(불러오는 중 · 빈 결과 · 오류) ----------

export function Spinner({ className }: { className?: string }) {
  return <span className={cx("spin", className)} aria-hidden="true" />;
}

export function Skeleton({ className, style }: { className?: string; style?: CSSProperties }) {
  return <span className={cx("skel", className)} style={style} aria-hidden="true" />;
}

// 불러오는 중: 스켈레톤 3줄 + 안내
export function LoadingState({ label = "OBP 측정 데이터를 불러오는 중...", className }: { label?: string; className?: string }) {
  return (
    <div role="status" className={cx("card-inset flex flex-col gap-2 p-3.5", className)}>
      {[68, 92, 54].map((w) => (
        <Skeleton key={w} className="h-2.5" style={{ width: `${w}%` }} />
      ))}
      <span className="mt-1 text-sup text-ink-3">{label}</span>
    </div>
  );
}

// 빈 결과: 무엇이 없는지 + 왜(조건) + 다음 행동
export function EmptyState({ title, detail, action, className }: { title: ReactNode; detail?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cx("card-inset flex flex-col items-start gap-2 p-3.5", className)}>
      <span className="text-h4 text-ink">{title}</span>
      {detail && <span className="text-sup text-ink-3">{detail}</span>}
      {action}
    </div>
  );
}

// 오류: 무엇이 + 왜 + 다음 행동(다시 시도)
export function ErrorState({ title, detail, action, className }: { title: ReactNode; detail?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div role="alert" className={cx("flex flex-col items-start gap-2 border-l-2 border-range-out py-1 pl-4", className)}>
      <span className="text-h4 text-range-out">{title}</span>
      {detail && <span className="text-sup text-ink-3">{detail}</span>}
      {action}
    </div>
  );
}

// ---------- 표 ----------

// 가로 스크롤 영역(키보드로 스크롤할 수 있게 초점 가능). 표 폭 760px 미만이면 .tbl-responsive 표가 카드 목록으로 바뀜
export function TableRegion({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <div className={cx("table-region", className)} role="region" aria-label={label} tabIndex={0}>
      {children}
    </div>
  );
}

export type SortDir = "asc" | "desc";

// 정렬 머리 칸. 정렬 중인 열만 aria-sort
export function SortTh({
  label,
  active,
  dir,
  onSort,
  align = "left",
  className,
}: {
  label: ReactNode;
  active: boolean;
  dir: SortDir;
  onSort: () => void;
  align?: "left" | "right";
  className?: string;
}) {
  return (
    <th
      scope="col"
      aria-sort={active ? (dir === "asc" ? "ascending" : "descending") : undefined}
      className={cx(align === "right" && "ra", className)}
    >
      <button type="button" className="sort-btn" onClick={onSort}>
        {label}
        <span className="sort-icon" aria-hidden="true">
          <svg className="sort-up" width="8" height="5" viewBox="0 0 8 5">
            <path d="M4 0L7.5 4H0.5Z" fill="currentColor" />
          </svg>
          <svg className="sort-down" width="8" height="5" viewBox="0 5 8 5">
            <path d="M4 10L0.5 6H7.5Z" fill="currentColor" />
          </svg>
        </span>
      </button>
    </th>
  );
}
