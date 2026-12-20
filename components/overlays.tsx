"use client";

// 위에 뜨는 부품: 토스트 · 용어 토글팁 · 대화상자(네이티브 <dialog>) · 확인 대화상자

import { useEffect, useId, useRef, useState, useSyncExternalStore, type PointerEvent, type ReactNode, type ToggleEvent } from "react";
import { TERMS, type TermKey } from "@/lib/glossary";
import { cx } from "./ui";

// ---------- 토스트 ----------
// 어디서나 toast("…")로 띄우고, 레이아웃의 <Toaster /> 하나가 그림. 2.4초 뒤 사라짐, 최대 3개

type ToastItem = { id: number; message: string; leaving: boolean };
const TOAST_MS = 2400;
const TOAST_EXIT_MS = 220;
const TOAST_MAX = 3;
const EMPTY: ToastItem[] = [];
let toasts: ToastItem[] = EMPTY;
let toastSeq = 0;
const toastSubs = new Set<() => void>();
const emitToasts = () => toastSubs.forEach((l) => l());

export function toast(message: string) {
  const id = ++toastSeq;
  toasts = [...toasts, { id, message, leaving: false }].slice(-TOAST_MAX);
  emitToasts();
  setTimeout(() => {
    toasts = toasts.map((t) => (t.id === id ? { ...t, leaving: true } : t));
    emitToasts();
    setTimeout(() => {
      toasts = toasts.filter((t) => t.id !== id);
      emitToasts();
    }, TOAST_EXIT_MS);
  }, TOAST_MS);
}

const subscribeToasts = (cb: () => void) => {
  toastSubs.add(cb);
  return () => {
    toastSubs.delete(cb);
  };
};

export function Toaster() {
  const list = useSyncExternalStore(
    subscribeToasts,
    () => toasts,
    () => EMPTY,
  );
  return (
    <div className="toast-host" aria-live="polite" aria-atomic="true">
      {list.map((t) => (
        <div key={t.id} className="toast-item" data-leaving={t.leaving || undefined}>
          <span className="dot bg-brand" aria-hidden="true" />
          <span>{t.message}</span>
        </div>
      ))}
    </div>
  );
}

// ---------- 용어 토글팁 ----------
// 눌러서 여는 설명(popover="auto": 바깥 클릭 · Esc로 닫힘). 트리거 아래 8px, 화면 밖이면 좌우 12px 안으로 · 아래가 넘치면 위로

export function TermTip({ term, children, className }: { term: TermKey; children?: ReactNode; className?: string }) {
  const id = useId();
  const info = TERMS[term];
  const btn = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);

  const place = (measured: boolean) => {
    const b = btn.current, p = pop.current;
    if (!b || !p) return;
    const r = b.getBoundingClientRect();
    const w = measured ? p.offsetWidth : Math.min(310, window.innerWidth - 24);
    const h = measured ? p.offsetHeight : 0;
    const left = Math.max(12, Math.min(r.left, window.innerWidth - w - 12));
    let top = r.bottom + 8;
    let origin = "top left";
    if (measured && top + h > window.innerHeight - 12) {
      top = Math.max(12, r.top - h - 8);
      origin = "bottom left";
    }
    p.style.left = `${left}px`;
    p.style.top = `${top}px`;
    p.style.setProperty("--pop-origin", origin);
  };

  // 열린 동안 스크롤 · 창 크기 변경이면 닫음(고정 위치라 트리거와 어긋나지 않게)
  useEffect(() => {
    if (!open) return;
    const close = () => pop.current?.hidePopover();
    window.addEventListener("scroll", close, { passive: true, capture: true });
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("scroll", close, { capture: true });
      window.removeEventListener("resize", close);
    };
  }, [open]);

  return (
    <>
      <button
        ref={btn}
        type="button"
        className={cx("term-btn", className)}
        popoverTarget={id}
        aria-expanded={open}
        aria-controls={id}
      >
        {children ?? info.title}
        <span className="term-q" aria-hidden="true">
          ?
        </span>
      </button>
      <span
        ref={pop}
        id={id}
        popover="auto"
        className="bc-popover"
        onBeforeToggle={(e: ToggleEvent<HTMLSpanElement>) => e.newState === "open" && place(false)}
        onToggle={(e: ToggleEvent<HTMLSpanElement>) => {
          const isOpen = e.newState === "open";
          setOpen(isOpen);
          if (isOpen) place(true);
        }}
      >
        <span className="flex items-center justify-between gap-2">
          <strong className="text-h4">{info.title}</strong>
          <span className="badge b-n">{info.en}</span>
        </span>
        <span className="mt-1 block text-ink-2">{info.body}</span>
      </span>
    </>
  );
}

// ---------- 대화상자 ----------
// showModal() + closedby="any"(바깥 클릭 · Esc 닫기). closedby 미지원 브라우저(Safari)는 포인터 다운 · 업이 모두 상자 밖일 때 닫음
// 닫기 · 확인 버튼은 <form method="dialog"> 안에 두면 returnValue로 결과가 넘어옴

export function Dialog({
  open,
  onClose,
  labelledBy,
  className,
  children,
}: {
  open: boolean;
  onClose: (returnValue: string) => void;
  labelledBy: string;
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const downOutside = useRef(false);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      d.returnValue = "";
      d.showModal();
    } else if (!open && d.open) d.close();
  }, [open]);

  const outside = (e: PointerEvent<HTMLDialogElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  const noClosedBy = () => typeof HTMLDialogElement !== "undefined" && !("closedBy" in HTMLDialogElement.prototype);

  return (
    <dialog
      ref={ref}
      className={cx("bc-dialog", className)}
      closedby="any"
      aria-labelledby={labelledBy}
      onClose={(e) => onClose(e.currentTarget.returnValue)}
      onPointerDown={(e) => {
        downOutside.current = noClosedBy() && e.target === e.currentTarget && outside(e);
      }}
      onPointerUp={(e) => {
        if (downOutside.current && e.target === e.currentTarget && outside(e)) e.currentTarget.close();
        downOutside.current = false;
      }}
    >
      {children}
    </dialog>
  );
}

// 확인 대화상자: 되돌리기 어려운 동작 전에 물음. 취소가 먼저(첫 초점), 확인은 주 버튼
export function ConfirmDialog({
  open,
  title,
  body,
  confirmLabel,
  cancelLabel = "유지하기",
  onResult,
}: {
  open: boolean;
  title: ReactNode;
  body: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  onResult: (confirmed: boolean) => void;
}) {
  const id = useId();
  return (
    <Dialog open={open} onClose={(v) => onResult(v === "confirm")} labelledBy={id} className="max-w-[420px]">
      <div className="flex flex-col gap-3 p-5">
        <h1 id={id} className="text-h3">
          {title}
        </h1>
        <p className="text-[13px] text-ink-2">{body}</p>
        <form method="dialog" className="mt-2 flex justify-end gap-2">
          <button type="submit" value="cancel" className="btn btn-s btn-md">
            {cancelLabel}
          </button>
          <button type="submit" value="confirm" className="btn btn-p btn-md">
            {confirmLabel}
          </button>
        </form>
      </div>
    </Dialog>
  );
}
