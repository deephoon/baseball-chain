"use client";

// 주 메뉴 링크. 현재 위치(aria-current) 표시, 동작 비교는 최근 본 기록으로 연결
// 최근 본 기록: /trial/<id>에 들어오면 이 기기 localStorage에 남김(서버 렌더 때는 대표 샘플)

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { DEFAULT_TRIAL, NAV, type NavItem } from "@/lib/nav";

const KEY = "bc.lastTrial.v1";
const subs = new Set<() => void>();

function lastTrial(): string {
  try {
    return window.localStorage.getItem(KEY) ?? DEFAULT_TRIAL;
  } catch {
    return DEFAULT_TRIAL;
  }
}

function rememberTrial(id: string) {
  try {
    window.localStorage.setItem(KEY, id);
  } catch {
    // 저장 불가면 기억하지 않음(대표 샘플로 감)
  }
  subs.forEach((l) => l());
}

const subscribe = (cb: () => void) => {
  subs.add(cb);
  return () => {
    subs.delete(cb);
  };
};

export function NavItems({ path, trialId, total }: { path: string | null; trialId: string; total: string }) {
  return NAV.map((n: NavItem) => {
    const on = path !== null && n.match(path);
    return (
      <Link key={n.key} href={n.href ?? `/trial/${trialId}`} className="nav-btn" aria-current={on ? "page" : undefined}>
        {n.label}
        {n.key === "explore" && <span className="nav-count">{total}</span>}
      </Link>
    );
  });
}

export default function NavLinks({ total }: { total: string }) {
  const path = usePathname();
  const stored = useSyncExternalStore(subscribe, lastTrial, () => DEFAULT_TRIAL);
  const current = path.startsWith("/trial/") ? decodeURIComponent(path.slice("/trial/".length)) : null;
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (current) rememberTrial(current);
  }, [current]);

  // 좁은 화면에서 가로 스크롤되는 메뉴: 현재 항목이 보이게 맞춤
  useEffect(() => {
    const nav = ref.current?.parentElement;
    const on = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!nav || !on || nav.scrollWidth <= nav.clientWidth) return;
    const left = on.offsetLeft - nav.offsetLeft;
    if (left < nav.scrollLeft || left + on.offsetWidth > nav.scrollLeft + nav.clientWidth) nav.scrollLeft = left - 8;
  }, [path]);

  return (
    <>
      <span ref={ref} hidden />
      <NavItems path={path} trialId={current ?? stored} total={total} />
    </>
  );
}
