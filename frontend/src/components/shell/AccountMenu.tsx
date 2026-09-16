"use client";

import Link from "next/link";
import { Compass } from "lucide-react";
import { History, UserRound, Wallet } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useLogout } from "@/lib/auth";
import { replayHref } from "@/lib/routes";
import { WithdrawDialog } from "./WithdrawDialog";
import { TOUR_LABEL } from "@/lib/tutorial/steps";
import { useTourStore } from "@/lib/tutorial/store";
import { RAIL_FOOTER_ROW, RAIL_ICON_SLOT } from "@/lib/sidenav";
import { LOCKED_HINT } from "./navItems";

/** 트리거의 이름. 아이콘만일 때는 `aria-label`이, 펼쳤을 때는 `sr-only`가 같은 말을 쓴다. */
const ACCOUNT_LABEL = "계정 메뉴";

/**
 * 지갑 항목의 이름. 지갑이 포트폴리오로 합쳐진 뒤에도 **이 말을 그대로 둔다**
 * (S15P21E103-237) — 사용자가 찾는 것은 "내 돈"이고, `내 포트폴리오`로 바꾸면 랭킹에서 남을
 * 눌러 보던 그 화면과 같은 말이 되어 무엇이 열릴지 흐려진다.
 */
const WALLET_LABEL = "내 지갑";

/**
 * 과거 모의투자 진입점의 이름 (009 FR-018 · S8 · S41).
 *
 * <p><b>좌측 레일이 아니라 여기다.</b> FR-018이 "전역 모드 전환이 아니라 들어갔다 나오는 기능"이라
 * 적었고, 상시 레일은 모드처럼 읽힌다. `navItems.ts`의 "네 개다" 결정도 그대로 둔다 — 지갑이 레일을
 * 늘리지 않고 이 메뉴로 들어온 것과 같은 길이다. `SideNav.test`의 모드 토글 가드(`/과거/` 없음)도
 * 그래서 그대로 통과한다.
 *
 * <p>표기는 용어집(§8 · 2026-09-16)대로 `과거 모의투자`다 — `실시간 모의투자`와 짝을 맞춘다.
 */
const REPLAY_LABEL = "과거 모의투자";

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
 * <p><b>`expanded`는 트리거의 모양만 가른다</b>(`AGENTS.md §10`). 펼쳐진 레일에서만 켜지고
 * 탭 바는 그대로 동그란 아바타다. 메뉴 자체는 두 모습이 같은 것을 쓴다 — 열리는 방향도
 * 폭도 바뀌지 않는다.
 *
 * <p>⚠️ <b>펼쳐도 아바타는 그대로다</b> — 같은 36px가 같은 자리에 서고 옆에 닉네임이 붙을 뿐이다.
 * 자리를 잡는 기하(`RAIL_FOOTER_ROW`·`RAIL_ICON_SLOT`)는 레일 폭과 같은 파일에 있다. 크기를 줄여
 * 두었더니 접고 펼 때마다 동그라미가 커졌다 작아졌다 했다(2026-09-14).
 *
 * <p>⚠️ <b>구글 프로필 이미지를 쓰지 않는다.</b> 헌법 VII과 001 FR-005가 "실명·이메일·구글
 * 프로필 이미지는 저장하지도 표시하지도 않는다"고 규정하고, 계약의 `UserRef`에도 `id`와
 * `nickname`만 있어서 받아 올 이미지 자체가 없다. 그래서 프로필 자리는 <b>닉네임에서 만든
 * 아바타</b>가 채운다. 닉네임은 랭킹에 공개되는 값이라 표시해도 되는 유일한 식별 정보다.
 */
export function AccountMenu({
  nickname,
  expanded = false,
}: {
  nickname?: string;
  expanded?: boolean;
}) {
  const router = useRouter();
  const startTour = useTourStore((t) => t.start);
  const [open, setOpen] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const logout = useLogout();
  // 닉네임이 도착하기 전(응답 전·닉네임 미확정)에는 빈 문자열도 온다 — `Avatar`와 같은 판정이다.
  const hasNickname = nickname !== undefined && nickname.length > 0;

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
        /*
          펼친 모습에서는 닉네임이 눈에 보이므로 `aria-label`을 빼고 `sr-only`가 설명을
          **값 앞에** 붙인다(`AGENTS.md §6`). 두면 접근 가능한 이름이 닉네임을 통째로 덮어
          스크린리더에서 누구로 로그인했는지가 사라진다.
        */
        aria-label={expanded ? undefined : ACCOUNT_LABEL}
        className={
          expanded
            ? RAIL_FOOTER_ROW + " text-sm text-ink-dim hover:bg-neon-blue/10 hover:text-neon-blue"
            : "flex size-10 items-center justify-center overflow-hidden rounded-full" +
              " border border-glass-border bg-void-2 text-ink-dim transition-colors" +
              " hover:border-neon-blue/60 hover:bg-neon-blue/10 hover:text-neon-blue"
        }
      >
        {expanded ? (
          <>
            <span className={RAIL_ICON_SLOT}>
              {/* 접힌 레일의 트리거와 같은 40px 동그라미다 — 위 ⚠️. 2026-09-15에 한 단 커졌다. */}
              <span
                className="flex size-10 items-center justify-center overflow-hidden rounded-full
                           border border-glass-border bg-void-2"
              >
                <Avatar nickname={nickname} />
              </span>
            </span>
            {/* 닉네임이 아직 없으면 그 자리를 이름이 대신 채운다 — 둘 다 두면 두 번 읽힌다. */}
            {hasNickname && <span className="sr-only">{ACCOUNT_LABEL}</span>}
            <span className="truncate pr-3">{hasNickname ? nickname : ACCOUNT_LABEL}</span>
          </>
        ) : (
          <Avatar nickname={nickname} />
        )}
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
            화면 안내는 로그인해도 남는 유일한 입구다. `GlobalSummaryCard`의 버튼은 비로그인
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
          {/*
            **닉네임을 확정하지 않았으면 잠근다**(001 FR-003 — 내비 항목은 비활성으로 두되
            없애지 않는다). 레일은 `requiresNickname`으로 이미 그렇게 하는데 이 메뉴만
            빠져 있었다: 눌리기는 하고 누르면 `RequireAuth`가 닉네임 화면으로 되돌려서,
            사용자는 왜 튕겼는지 모른 채 두 번 이동했다.

            잠긴 이유는 **이름에 붙여 둔다** — 레일의 잠긴 항목과 같은 방식이고 같은 상수를
            쓴다. `title` 속성에 두면 마우스 사용자에게만 보인다(`SideNav` 참고).

            목적지가 `/portfolio/me`인 것은 지갑이 포트폴리오로 합쳐졌기 때문이다
            (S15P21E103-237).
          */}
          {hasNickname ? (
            <Link
              href="/portfolio/me"
              role="menuitem"
              onClick={() => setOpen(false)}
              className="flex items-center gap-2 px-3 py-2 text-left text-sm text-ink-dim hover:bg-glass-border hover:text-ink"
            >
              <Wallet aria-hidden className="size-4" />
              {WALLET_LABEL}
            </Link>
          ) : (
            <span
              role="menuitem"
              aria-disabled="true"
              className="flex cursor-not-allowed items-center gap-2 px-3 py-2 text-left text-sm
                         text-ink-faint opacity-50"
            >
              <Wallet aria-hidden className="size-4" />
              {`${WALLET_LABEL} · ${LOCKED_HINT}`}
            </span>
          )}
          {/*
            과거 모의투자(009 FR-018). 지갑과 같은 잠금 규칙이다 — replay 경로는 전부 닉네임 확정이
            필요해서(계약 `NicknameRequired`), 미확정 사용자가 누르면 지갑과 똑같이 두 번 튕긴다.
          */}
          {hasNickname ? (
            <Link
              href={replayHref()}
              role="menuitem"
              onClick={() => setOpen(false)}
              className="flex items-center gap-2 px-3 py-2 text-left text-sm text-ink-dim hover:bg-glass-border hover:text-ink"
            >
              <History aria-hidden className="size-4" />
              {REPLAY_LABEL}
            </Link>
          ) : (
            <span
              role="menuitem"
              aria-disabled="true"
              className="flex cursor-not-allowed items-center gap-2 px-3 py-2 text-left text-sm
                         text-ink-faint opacity-50"
            >
              <History aria-hidden className="size-4" />
              {`${REPLAY_LABEL} · ${LOCKED_HINT}`}
            </span>
          )}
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
