import Link from "next/link";
import { Suspense } from "react";
import NavLinks from "./NavLinks";
import { NAV } from "@/lib/nav";
import { Container } from "./ui";


export default function SiteHeader() {
  return (
    <header className="sticky top-0 z-40 border-b border-line/80 bg-canvas/75 backdrop-blur-xl">
      <Container className="flex h-14 items-center gap-4 md:gap-8">
        <Link href="/" className="flex shrink-0 items-center gap-2 text-[15px] font-semibold tracking-tight text-ink">
          <ChainMark />
          <span>Baseball Chain</span>
        </Link>
        <nav className="-mx-1 flex min-w-0 items-center gap-0.5 overflow-x-auto text-[13px]" aria-label="주 메뉴">
          <Suspense
            fallback={NAV.map((n) => (
              <Link key={n.href} href={n.href} className="whitespace-nowrap rounded-md px-2.5 py-1.5 text-ink-3">
                {n.label}
              </Link>
            ))}
          >
            <NavLinks />
          </Suspense>
        </nav>
        <Link
          href="/explore"
          className="ml-auto hidden h-8 items-center rounded-lg bg-ink px-3 text-[13px] font-medium text-canvas transition hover:bg-white sm:inline-flex"
        >
          시작하기
        </Link>
      </Container>
    </header>
  );
}

// 세 고리 사슬: 몸 중심 → 끝으로 힘이 이어집니다(열지도 색).
export function ChainMark({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <rect x="1.5" y="8" width="9" height="8" rx="4" fill="none" stroke="#8b5cf6" strokeWidth="2.2" />
      <rect x="7.5" y="8" width="9" height="8" rx="4" fill="none" stroke="#ec4899" strokeWidth="2.2" />
      <rect x="13.5" y="8" width="9" height="8" rx="4" fill="none" stroke="#fbbf24" strokeWidth="2.2" />
    </svg>
  );
}
