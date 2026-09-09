"use client";

import Link from "next/link";
import { Compass } from "lucide-react";
import { UserRound, Wallet } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useLogout } from "@/lib/auth";
import { WithdrawDialog } from "./WithdrawDialog";
import { TOUR_LABEL } from "@/lib/tutorial/steps";
import { useTourStore } from "@/lib/tutorial/store";

/**
 * 내비 하단 계정 메뉴 — 지갑 · 로그아웃 · 탈퇴 (T073, 001 FR-008·009 · 001 FR-012).
 *
 * <p><b>지갑 항목이 여기 있는 이유</b>(009): 총 평가자산이 전 화면 헤더에서 뉴스 화면의 카드로
 * 옮겨 가면서, 뉴스가 아닌 화면에서 지갑으로 갈 길이 사라졌다. 내비 항목으로 지갑을 하나 더
 * 두면 레일이 길어지므로 이 메뉴가 맡는다.
 *
 * <p><b>메뉴는 위로 열린다.</b> 트리거가 화면 하단에 있어서 아래로 열면 뷰포트 밖으로 나간다.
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
 *
 * <p>⚠️ <b>구글 프로필 이미지를 쓰지 않는다.</b> 헌법 VII과 001 FR-005가 "실명·이메일·구글
 * 프로필 이미지는 저장하지도 표시하지도 않는다"고 규정하고, 계약의 `UserRef`에도 `id`와
 * `nickname`만 있어서 받아 올 이미지 자체가 없다. 그래서 프로필 자리는 <b>닉네임에서 만든
 * 아바타</b>가 채운다. 닉네임은 랭킹에 공개되는 값이라 표시해도 되는 유일한 식별 정보다.
 */
export function AccountMenu({ nickname }: { nickname?: string }) {
  const router = useRouter();
  const startTour = useTourStore((t) => t.start);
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
      // 보호 화면(지갑·포트폴리오)에 있었다면 그 자리에 남을 수 없다. **랜딩으로 보낸다**
      // (010 FR-013) — 계정을 떠난 사람이 도착할 곳은 서비스 소개 화면이다. 어디서 눌렀는지
      // 따지지 않는 것은 그대로다: 로그아웃한 사람이 도착하는 화면은 하나여야 한다.
      //
      // **`RequireAuth`와 갈리는 것이 의도다.** 저쪽은 `/news`로 보낸다 — 아직 앱을 쓰려는
      // 사람이고, 이쪽은 나간 사람이다. 2026-09-08까지 `/`가 뉴스여서 둘이 같은 곳이었다.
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
        className="flex size-9 items-center justify-center overflow-hidden rounded-full
                   border border-glass-border bg-void-2 text-ink-dim hover:bg-glass-border hover:text-ink"
      >
        <Avatar nickname={nickname} />
      </button>

      {open && (
        <div
          role="menu"
          /*
           * 트리거가 화면 하단이라 위로 연다.
           *
           * 정렬이 폭에 따라 다르다: 640px 미만에서는 트리거가 하단 탭 바의 **오른쪽 끝**에
           * 있으므로 왼쪽으로 펼쳐야 하고(`right-0`), 640px 이상에서는 좌측 레일에 있으므로
           * 오른쪽으로 펼쳐야 한다(`sm:left-0`). 한쪽만 두면 반대편에서 메뉴가 화면을 넘는다.
           */
          className="glass absolute bottom-full right-0 z-30 mb-2 flex w-40 flex-col overflow-hidden
                     rounded-xl py-1 sm:left-0 sm:right-auto"
        >
          {nickname !== undefined && (
            // 아바타가 이니셜 한 글자라 누구인지 확인할 자리가 필요하다.
            // 닉네임만 적는다 — 실명·이메일은 애초에 받아 오지 않는다(헌법 VII).
            <p className="border-b border-glass-border px-3 py-2 text-xs text-ink-faint">
              <span className="block truncate font-bold text-ink">{nickname}</span>
              랭킹에 표시되는 이름
            </p>
          )}

          {/*
            화면 안내는 로그인해도 남는 유일한 입구다. `SignInPromptCard`의 버튼은 비로그인
            방문자에게만 보이므로(005 FR-026), 로그인하면 다시 열 길이 사라진다.
          */}
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              startTour();
            }}
            className="flex items-center gap-2 px-3 py-2 text-left text-sm text-ink-dim hover:bg-glass-border hover:text-ink"
          >
            <Compass aria-hidden className="size-4" />
            {TOUR_LABEL.entry}
          </button>
          <Link
            href="/wallet"
            role="menuitem"
            onClick={() => setOpen(false)}
            className="flex items-center gap-2 px-3 py-2 text-left text-sm text-ink-dim hover:bg-glass-border hover:text-ink"
          >
            <Wallet aria-hidden className="size-4" />
            내 지갑
          </Link>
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

/**
 * 프로필 자리 — **닉네임 첫 글자로 만든 아바타**다.
 *
 * <p>색을 입히지 않는다. 무채색 위에서 색이 보이면 사용자는 의미를 찾는데(`AGENTS.md §1`),
 * 아바타는 신호가 아니다. 사용자마다 다른 색을 배정하는 방식은 의미색·국가색과 다른 세 번째
 * 색 축을 만들게 되므로 쓰지 않는다.
 *
 * <p>닉네임이 아직 없으면(응답 도착 전) lucide 아이콘으로 자리를 지킨다 — 빈 원을 그리면
 * 로그인이 풀린 것처럼 보인다.
 */
function Avatar({ nickname }: { nickname?: string }) {
  if (nickname === undefined || nickname.length === 0) {
    return <UserRound aria-hidden className="size-[18px]" />;
  }

  // 닉네임은 한글·영문·숫자만 허용되지만(001 FR-004) 첫 글자를 코드 유닛으로 자르지 않는다.
  const initial = Array.from(nickname)[0];
  return (
    <span aria-hidden className="font-display text-sm font-bold text-ink">
      {initial}
    </span>
  );
}
