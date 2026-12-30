import Link from "next/link";
import { Suspense, useId } from "react";
import { OBP } from "@/lib/obp-data";
import { DEFAULT_TRIAL } from "@/lib/nav";
import HeaderUtils from "./HeaderUtils";
import NavLinks, { NavItems } from "./NavLinks";

export default function SiteHeader() {
  const counts = { pitch: OBP.pitch.length, swing: OBP.swing.length };
  const total = (counts.pitch + counts.swing).toLocaleString("ko-KR");
  return (
    <header className="app-header">
      <div className="header-inner mx-auto w-full max-w-[1368px] px-6 max-tablet:px-4">
        <Link href="/" className="brand-link -ml-1">
          <BrandMark />
          <span>Baseball Chain</span>
          <span className="brand-pill">베타</span>
        </Link>
        <nav className="main-nav" aria-label="주 메뉴">
          {/* 현재 경로는 요청마다 달라 Suspense 안에서 읽음. 대기 중에는 같은 링크를 현재 표시 없이 그림 */}
          <Suspense fallback={<NavItems path={null} trialId={DEFAULT_TRIAL} total={total} />}>
            <NavLinks total={total} />
          </Suspense>
        </nav>
        <HeaderUtils counts={counts} />
      </div>
    </header>
  );
}

// 브랜드 심볼: 빨간 실밥 야구공. 16px 이하는 실밥을 실선으로(점선이 뭉개지지 않게)
export function BrandMark({ size = 24 }: { size?: number }) {
  const grad = useId();
  const seam = size <= 16 ? { strokeWidth: 2 } : { strokeWidth: 1.75, strokeDasharray: "1.8 2.1" };
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <defs>
        <radialGradient id={grad} cx="35%" cy="30%" r="70%">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="100%" stopColor="#d8d8e2" />
        </radialGradient>
      </defs>
      <circle cx="12" cy="12" r="10.2" fill={`url(#${grad})`} />
      <path d="M6.8 3.9C9.8 7.8 9.8 16.2 6.8 20.1" fill="none" stroke="#d7192f" strokeLinecap="round" {...seam} />
      <path d="M17.2 3.9C14.2 7.8 14.2 16.2 17.2 20.1" fill="none" stroke="#d7192f" strokeLinecap="round" {...seam} />
    </svg>
  );
}
