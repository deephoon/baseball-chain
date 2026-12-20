// 재생 화면 전역 단축키(Space 재생 · ←/→ 프레임 이동)를 초점 요소의 기본 동작에 양보할지 판별. 순수 함수(DOM 없이 시험)

// 필요한 요소 속성만. HTMLElement · SVGElement 모두 맞음
export type KeyTarget = {
  tagName: string;
  type?: string;
  isContentEditable?: boolean;
  getAttribute(name: string): string | null;
  parentElement: KeyTarget | null;
  // 초점 요소의 :focus-visible 판별용. 없으면(가짜 요소 등) 키보드 초점으로 봄
  matches?(selector: string): boolean;
};

// 글자를 받는 요소: 모든 키 양보. 재생 시점 슬라이더(input range)는 단축키와 같은 일을 해서 제외
const TEXT_TAGS = new Set(["TEXTAREA", "SELECT"]);
// Space로 눌리는(접고 펴는) 요소
const SPACE_TAGS = new Set(["BUTTON", "SUMMARY"]);
const SPACE_ROLES = new Set(["button", "tab", "radio", "checkbox", "switch", "link", "menuitem", "option"]);
// 화살표를 자기가 쓰는 묶음: 슬라이더 · 탭 목록 · 라디오 묶음 · 목록 상자 · 메뉴
const ARROW_ROLES = new Set(["slider", "tablist", "radiogroup", "listbox", "menu", "menubar", "spinbutton"]);

// 표 영역(components/ui.tsx TableRegion): 초점이 있으면 ←/→는 가로 스크롤, Space는 세로 스크롤
const isScrollRegion = (e: KeyTarget) => e.getAttribute("role") === "region" && e.getAttribute("tabindex") !== null;

// true = 단축키 무시(요소 기본 동작에 맡김). code는 KeyboardEvent.code
// Space를 버튼 · summary · 링크 등에 양보하는 것은 키보드 초점(:focus-visible)일 때만. 마우스로 누른 뒤에는 Space = 재생
export function shouldIgnoreShortcut(target: KeyTarget | null, code: string): boolean {
  if (!target) return false;
  const tag = target.tagName.toUpperCase();
  if (tag === "INPUT" && target.type !== "range") return true;
  if (TEXT_TAGS.has(tag) || target.isContentEditable) return true;
  const keyboardFocus = target.matches ? target.matches(":focus-visible") : true;
  const space = code === "Space";
  const arrow = code === "ArrowLeft" || code === "ArrowRight";
  // 초점 요소부터 조상까지 올라가며 확인
  for (let e: KeyTarget | null = target; e; e = e.parentElement) {
    const t = e.tagName.toUpperCase();
    const role = e.getAttribute("role");
    if (e.isContentEditable) return true;
    if (isScrollRegion(e) && (space || arrow)) return true;
    if (space && keyboardFocus && (SPACE_TAGS.has(t) || (t === "A" && e.getAttribute("href") !== null) || (role && SPACE_ROLES.has(role)))) return true;
    if (arrow && role && ARROW_ROLES.has(role)) return true;
  }
  return false;
}
