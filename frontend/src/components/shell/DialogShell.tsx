"use client";

import { useEffect, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";

/**
 * 다이얼로그 공용 껍데기 — `layout.tsx`의 `#dialog-root`(z-40)로 포털한다.
 *
 * <p>원래 003 `features/trade/`에 있었다. 001 `LoginDialog`가 두 번째 소비자가 되면서
 * `components/shell/`로 올렸다 — AGENTS.md §10이 "만들기 전에 `components/shell/`을 먼저 본다,
 * 비슷한 걸 새로 만들지 않는다"고 정해 둔 그 경우다. 전역 셸이 기능 폴더를 import 하는 것도
 * 방향이 거꾸로였다.
 * screens.md §3 z-index: 배경 0 · 콘텐츠 20 · 헤더/푸터 30 · **다이얼로그 40** · 컷인 45.
 *
 * <p>`onDismiss`가 있으면 바깥 클릭·ESC로 닫힌다 — <b>아무것도 바꾸지 않고</b>(FR-022, SC-010).
 * 결과 다이얼로그처럼 확인만 받는 자리는 `onDismiss`를 주지 않는다.
 *
 * <p><b>모바일은 풀 바텀시트다</b>(screens.md §8 S7) — 화면 아래에 붙고 상단만 `rounded-3xl`,
 * 위에 핸들이 붙는다. 비용 내역 9줄 + 양도소득세 3줄이 들어가는 자리라 390px에서 가운데
 * 축소 카드로는 안 들어간다. `sm:` 이상에서 가운데 카드로 돌아간다.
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
  /** 없으면 버튼 줄을 그리지 않는다 — 주문 시트(T081)처럼 내용이 스스로 버튼을 갖는 자리. */
  footer?: ReactNode;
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

  // 스크림은 `void` 60%다(`screens.md §2-8` 표의 다크 값, -224). 라이트 때는 `ink` 20%였다 —
  // `ink`가 밝은 글자색이 된 지금 그 값은 화면을 어둡게 하는 것이 아니라 밝히는 안개가 된다.
  return createPortal(
    <div
      className="fixed inset-0 flex items-end justify-center bg-void/60 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={onDismiss}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="glass max-h-[90dvh] w-full overflow-y-auto rounded-t-3xl p-5 sm:max-w-[420px] sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 시트 핸들 — 모바일에서만. 끌어서 닫는 제스처는 없고 "아래에서 올라온 면"이라는 표시다 */}
        <div aria-hidden className="mx-auto mb-3 h-1 w-10 rounded-full bg-line-faint/50 sm:hidden" />
        <h2 className="font-display text-lg font-bold text-ink">{title}</h2>
        <div className="mt-4 flex flex-col gap-4">{children}</div>
        {footer && <div className="mt-5 flex gap-2">{footer}</div>}
      </div>
    </div>,
    root,
  );
}
