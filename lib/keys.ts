// 재생 화면 전역 단축키(Space 재생 · ←/→ 프레임 이동)를 초점 요소의 기본 동작에 양보할지 판별. 순수 함수(DOM 없이 시험)

// 필요한 요소 속성만. HTMLElement · SVGElement 모두 맞음
export type KeyTarget = {
  tagName: string;
  type?: string;
  isContentEditable?: boolean;
  getAttribute(name: string): string | null;
  parentElement: KeyTarget | null;
};

// 마지막 입력 방식. 브라우저 :focus-visible 대신 앱이 직접 기록
// Chrome은 마우스 클릭 뒤 keydown 전에 :focus-visible을 true로 바꿔, 그 값에 기대면 Space가 방금 누른 버튼을 다시 누름
export type Modality = "keyboard" | "pointer";

// 글자를 받는 요소: 모든 키 양보. 재생 시점 슬라이더(input range)는 단축키와 같은 일을 해서 제외
const TEXT_TAGS = new Set(["TEXTAREA", "SELECT"]);
// Space로 눌리는(접고 펴는) 요소
const SPACE_TAGS = new Set(["BUTTON", "SUMMARY"]);
const SPACE_ROLES = new Set(["button", "tab", "radio", "checkbox", "switch", "link", "menuitem", "option"]);
// 화살표를 자기가 쓰는 묶음: 슬라이더 · 탭 목록 · 라디오 묶음 · 목록 상자 · 메뉴
const ARROW_ROLES = new Set(["slider", "tablist", "radiogroup", "listbox", "menu", "menubar", "spinbutton"]);

// 표 영역(components/ui.tsx TableRegion): 초점이 있으면 ←/→는 가로 스크롤, Space는 세로 스크롤
const isScrollRegion = (e: KeyTarget) => e.getAttribute("role") === "region" && e.getAttribute("tabindex") !== null;

// 화살표로 초점을 옮기는 묶음(탭 목록 · 라디오 묶음 등) 안인지
function inArrowOwner(target: KeyTarget | null): boolean {
  for (let e = target; e; e = e.parentElement) {
    const role = e.getAttribute("role");
    if (role && ARROW_ROLES.has(role)) return true;
  }
  return false;
}

// 다음 입력 방식. pointerdown → pointer, Tab · Shift+Tab · 초점 이동 화살표 keydown → keyboard, 그 밖 키는 그대로
// 본문 위 화살표는 프레임 이동 단축키라 입력 방식을 바꾸지 않음
export function nextModality(prev: Modality, e: { type: string; code?: string; shiftKey?: boolean; target?: KeyTarget | null }): Modality {
  if (e.type === "pointerdown") return "pointer";
  if (e.type !== "keydown") return prev;
  if (e.code === "Tab") return "keyboard";
  if (e.code?.startsWith("Arrow") && inArrowOwner(e.target ?? null)) return "keyboard";
  return prev;
}

// 문서 하나의 입력 방식 상태. 첫 값 keyboard(아무 입력 전 초점은 키보드 초점으로 봄)
let modality: Modality = "keyboard";
export const inputModality = (): Modality => modality;

// 문서에 입력 방식 리스너를 붙이고 떼는 함수를 돌려줌. 캡처 단계라 재생 화면 keydown 판별보다 먼저 갱신됨
// 붙일 때 pointer로 초기화. 리스너가 없는 동안(재생 화면 밖) 값이 갱신되지 않아 이전 화면 값이 남는 것 막기
export function trackInputModality(doc: EventTarget): () => void {
  modality = "pointer";
  const on = (e: Event) => {
    const k = e as Event & { code?: string; shiftKey?: boolean };
    const t = e.target as unknown as KeyTarget | null;
    modality = nextModality(modality, { type: e.type, code: k.code, shiftKey: k.shiftKey, target: t && typeof t.getAttribute === "function" ? t : null });
  };
  doc.addEventListener("pointerdown", on, { capture: true });
  doc.addEventListener("keydown", on, { capture: true });
  return () => {
    doc.removeEventListener("pointerdown", on, { capture: true });
    doc.removeEventListener("keydown", on, { capture: true });
  };
}

// true = 단축키 무시(요소 기본 동작에 맡김). code는 KeyboardEvent.code
// Space를 버튼 · summary · 링크 등에 양보하는 것은 입력 방식이 keyboard일 때만. pointer면 Space = 재생(호출 쪽이 기본 동작 막음)
export function shouldIgnoreShortcut(target: KeyTarget | null, code: string, mode: Modality): boolean {
  if (!target) return false;
  const tag = target.tagName.toUpperCase();
  if (tag === "INPUT" && target.type !== "range") return true;
  if (TEXT_TAGS.has(tag) || target.isContentEditable) return true;
  const keyboardFocus = mode === "keyboard";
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
