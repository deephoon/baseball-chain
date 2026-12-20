// 주 메뉴 항목. 동작 비교(href 없음)는 최근 본 기록, 없으면 대표 샘플로 감(components/NavLinks.tsx)

export const DEFAULT_TRIAL = "pitch-1031_2";

export type NavItem = {
  key: "home" | "explore" | "trial" | "patterns" | "field";
  label: string;
  href: string | null;
  // 이 경로들에서 현재 위치로 표시
  match: (path: string) => boolean;
};

export const NAV: NavItem[] = [
  { key: "home", label: "개요", href: "/", match: (p) => p === "/" },
  { key: "explore", label: "동작 탐색", href: "/explore", match: (p) => p.startsWith("/explore") },
  { key: "trial", label: "동작 비교 · 3D 체인", href: null, match: (p) => p.startsWith("/trial/") },
  { key: "patterns", label: "연쇄 패턴 분석", href: "/patterns", match: (p) => p.startsWith("/patterns") },
  { key: "field", label: "영상 진단 · 기록", href: "/analyze", match: (p) => p.startsWith("/analyze") || p.startsWith("/report") },
];
