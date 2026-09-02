"use client";

import { MoreVertical } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useLogout } from "@/lib/auth";
import { WithdrawDialog } from "./WithdrawDialog";

/**
 * 헤더 계정 메뉴 — 로그아웃 · 탈퇴 (T073, FR-008·009 · US5-1·3).
 *
 * <p><b>이 메뉴가 없는 동안 로그아웃할 방법이 화면에 없었다.</b> `POST /api/auth/logout`과
 * `DELETE /api/users/me`가 구현돼 있고 탈퇴 연쇄까지 테스트로 굳어 있는데, 사용자가 부를 수
 * 있는 버튼이 어디에도 없었다.
 *
 * <p><b>`<details>`가 아니라 상태로 연다.</b> 네이티브 `<details>`는 바깥 클릭으로 닫히지
 * 않아서 메뉴를 열어 둔 채 다른 곳을 눌러도 남는다. `aria-expanded`를 직접 관리하는 쪽이
 * 스크린리더에도 정확하다.
 *
 * <p>탈퇴는 여기서 바로 하지 않는다 — 되돌릴 수 없는 동작이라 확인 단계가 따로 있다
 * ({@link WithdrawDialog}).
 */
export function AccountMenu() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const logout = useLogout();

  // 바깥 클릭·ESC로 닫는다. 메뉴가 열려 있는 동안만 듣는다.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const doLogout = () => {
    setOpen(false);
    logout.mutate(undefined, {
      // 보호 화면(지갑·랭킹)에 있었다면 그 자리에 남을 수 없다. 뉴스로 보낸다 —
      // `RequireAuth`도 같은 곳으로 보내므로 로그아웃 뒤 화면이 한 곳이다.
      onSuccess: () => router.replace("/"),
    });
  };

  return (
    <div ref={menuRef} className="pointer-events-auto relative">
      <button
        type="button"
        onClick={() => setOpen((was) => !was)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label="계정 메뉴"
        className="flex size-7 items-center justify-center rounded-full text-ink-dim
                   hover:bg-glass-border hover:text-ink"
      >
        <MoreVertical aria-hidden className="size-4" />
      </button>

      {open && (
        <div
          role="menu"
          className="glass absolute right-0 top-9 z-30 flex w-36 flex-col overflow-hidden rounded-xl py-1"
        >
          <button
            type="button"
            role="menuitem"
            onClick={doLogout}
            disabled={logout.isPending}
            className="px-3 py-2 text-left text-sm text-ink-dim hover:bg-glass-border hover:text-ink
                       disabled:opacity-50"
          >
            {logout.isPending ? "로그아웃 중…" : "로그아웃"}
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              setWithdrawing(true);
            }}
            className="px-3 py-2 text-left text-sm text-neon-pink hover:bg-glass-border"
          >
            회원 탈퇴
          </button>
        </div>
      )}

      {withdrawing && <WithdrawDialog onClose={() => setWithdrawing(false)} />}
    </div>
  );
}
