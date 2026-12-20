"use client";

// 헤더 오른쪽 도구: 속도 단위 스위치 · 빠른 가이드 버튼과 대화상자 · 전역 단축키
// 단축키: / 탐색 검색칸 · U 속도 단위 · ? 가이드. 입력칸 초점 중이거나 Ctrl · Cmd · Alt가 눌렸으면 무시, 즉시 반영(애니메이션 없음)

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { setUnit, unitLabel, unitSnapshot, type SpeedUnit } from "@/lib/units";
import GuideDialog from "./GuideDialog";
import { toast } from "./overlays";
import { useSpeedUnit } from "./Speed";
import { Segmented } from "./ui";

// 탐색 화면 검색칸 표시. 검색 입력에 data-global-search 속성을 붙이면 / 키가 그곳으로 초점을 옮김
const SEARCH = "[data-global-search]";

// 다른 화면에서 빠른 가이드를 여는 이벤트
const OPEN_GUIDE = "bc:open-guide";

export function GuideButton({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <button type="button" className={className} aria-haspopup="dialog" onClick={() => window.dispatchEvent(new Event(OPEN_GUIDE))}>
      {children}
    </button>
  );
}

function changeUnit(unit: SpeedUnit) {
  setUnit(unit);
  toast(`속도 단위를 ${unitLabel(unit)}로 바꿨어요.`);
}

// 화면 이동 뒤 검색칸이 그려질 때까지 기다렸다가 초점(최대 4초)
function focusWhenReady() {
  const tryFocus = () => {
    const el = document.querySelector<HTMLInputElement>(SEARCH);
    if (!el) return false;
    el.focus();
    el.select?.();
    return true;
  };
  if (tryFocus()) return;
  const obs = new MutationObserver(() => tryFocus() && stop());
  const timer = window.setTimeout(() => stop(), 4000);
  const stop = () => {
    obs.disconnect();
    window.clearTimeout(timer);
  };
  obs.observe(document.body, { childList: true, subtree: true });
}

function typing(t: EventTarget | null) {
  const el = t as HTMLElement | null;
  if (!el) return false;
  return el.isContentEditable || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement || (el instanceof HTMLInputElement && el.type !== "range" && el.type !== "checkbox" && el.type !== "radio");
}

export default function HeaderUtils({ counts }: { counts: { pitch: number; swing: number } }) {
  const unit = useSpeedUnit();
  const [guide, setGuide] = useState(false);
  const router = useRouter();

  const onKey = useCallback(
    (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.isComposing || typing(e.target)) return;
      // 한글 입력 상태에서도 같은 키로 동작하도록 물리 키(code)도 봄
      const slash = e.key === "/" || e.key === "?" || e.code === "Slash";
      if (slash && (e.shiftKey || e.key === "?")) {
        e.preventDefault();
        setGuide((g) => !g);
        return;
      }
      // 대화상자가 열려 있으면 다른 단축키는 쓰지 않음
      if (document.querySelector("dialog[open]")) return;
      if (slash) {
        e.preventDefault();
        // 경로는 누른 순간 읽음(usePathname은 정적 렌더를 막음)
        if (!window.location.pathname.startsWith("/explore")) router.push("/explore");
        focusWhenReady();
      } else if (e.code === "KeyU" || e.key === "u" || e.key === "U") {
        e.preventDefault();
        changeUnit(unitSnapshot() === "kmh" ? "mph" : "kmh");
      }
    },
    [router],
  );

  useEffect(() => {
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onKey]);

  useEffect(() => {
    const show = () => setGuide(true);
    window.addEventListener(OPEN_GUIDE, show);
    return () => window.removeEventListener(OPEN_GUIDE, show);
  }, []);

  return (
    <div className="header-utils">
      <Segmented
        label="속도 단위 선택"
        value={unit}
        onChange={changeUnit}
        options={[
          { value: "kmh", label: "km/h" },
          { value: "mph", label: "mph" },
        ]}
      />
      <button
        type="button"
        className="btn btn-s btn-sm"
        aria-haspopup="dialog"
        aria-label="가이드: 야구 용어와 단축키 안내"
        onClick={() => setGuide(true)}
      >
        <span aria-hidden="true">?</span>
        <span className="hide-mobile">가이드</span>
      </button>
      <GuideDialog open={guide} onClose={() => setGuide(false)} counts={counts} />
    </div>
  );
}
