"use client";

import { useEffect, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";

/**
 * 거래 다이얼로그 공용 껍데기 — `layout.tsx`의 `#dialog-root`(z-40)로 포털한다.
 * screens.md §3 z-index: 배경 0 · 콘텐츠 20 · 헤더/푸터 30 · **다이얼로그 40** · 컷인 45.
 *
 * <p>`onDismiss`가 있으면 바깥 클릭·ESC로 닫힌다 — <b>아무것도 바꾸지 않고</b>(FR-022, SC-010).
 * 결과 다이얼로그처럼 확인만 받는 자리는 `onDismiss`를 주지 않는다.
 */
const NO_SUBSCRIBE = () => () => {};

export function DialogShell({
  title,
  onDismiss,
  children,
  footer,
}: {
  title: string;
  onDismiss?: () => void;
  children: ReactNode;
  footer: ReactNode;
}) {
  // 서버에는 #dialog-root가 없고 클라이언트에는 있다. 이렇게 서버·클라이언트가 다른 값을
  // 보는 상황이 useSyncExternalStore의 자리다 — effect에서 setState 하면 렌더가 한 번 더 돈다.
  // 구독은 없다: 포털 루트는 layout.tsx가 항상 그리므로 마운트 후 바뀌지 않는다.
  const root = useSyncExternalStore(
    NO_SUBSCRIBE,
    () => document.getElementById("dialog-root"),
    () => null,
  );

  useEffect(() => {
    if (!onDismiss) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onDismiss();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onDismiss]);

  if (!root) return null;

  return createPortal(
    <div
      className="fixed inset-0 flex items-center justify-center bg-ink/20 p-4 backdrop-blur-[2px]"
      onClick={onDismiss}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="glass w-full max-w-[420px] rounded-2xl p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="font-display text-lg font-bold text-ink">{title}</h2>
        <div className="mt-4 flex flex-col gap-4">{children}</div>
        <div className="mt-5 flex gap-2">{footer}</div>
      </div>
    </div>,
    root,
  );
}
