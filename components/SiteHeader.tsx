import Link from "next/link";
import { Suspense } from "react";
import NavLinks from "./NavLinks";
import { NAV } from "@/lib/nav";
import { Container } from "./ui";

export default function SiteHeader() {
  return (
    <header className="sticky top-0 z-40 border-b border-line/80 bg-canvas/80 backdrop-blur-xl">
      <Container className="flex h-14 items-center justify-between gap-3 md:justify-start md:gap-8">
        <Link
          href="/"
          className="inline-flex min-h-10 shrink-0 items-center gap-2 text-[15px] font-semibold tracking-tight text-ink transition-colors duration-150 hover:text-white sm:min-h-8"
        >
          <ChainMark />
          <span>Baseball Chain</span>
        </Link>
        <nav className="-mx-1 flex min-w-0 items-center gap-1 overflow-x-auto text-[13px]" aria-label="주 메뉴">
          <Suspense
            fallback={NAV.map((n) => (
              <Link
                key={n.href}
                href={n.href}
                className={
                  n.href === "/explore" || n.href === "/analyze"
                    ? "inline-flex min-h-10 items-center whitespace-nowrap rounded-lg px-3 text-ink-3 sm:min-h-8 sm:px-2.5"
                    : "hidden min-h-10 items-center whitespace-nowrap rounded-lg px-3 text-ink-3 sm:min-h-8 sm:px-2.5 md:inline-flex"
                }
              >
                {n.label}
              </Link>
            ))}
          >
            <NavLinks />
          </Suspense>
        </nav>
      </Container>
    </header>
  );
}

// 세 고리 사슬: 몸 중심 → 끝 방향 힘 전달 표현 (열지도 색)
export function ChainMark({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <rect x="1.5" y="8" width="9" height="8" rx="4" fill="none" stroke="#6e6e6e" strokeWidth="2.2" />
      <rect x="7.5" y="8" width="9" height="8" rx="4" fill="none" stroke="#a8a8a8" strokeWidth="2.2" />
      <rect x="13.5" y="8" width="9" height="8" rx="4" fill="none" stroke="#ededed" strokeWidth="2.2" />
    </svg>
  );
}
