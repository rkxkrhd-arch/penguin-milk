"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useLoginHref } from "@/lib/loginHref";
import { useAuth } from "@/lib/session";
import { useTourStore } from "@/lib/tutorial/store";
import { Skeleton } from "@/components/ui/Skeleton";
import { AccountMenu } from "./AccountMenu";
import { LoginIconLink } from "./LoginIconLink";
import { NAV_ITEMS, TOUR_ENTRY_ITEM, hidesTabBar, isActive } from "./navItems";

/**
 * 하단 고정 탭 바 (001 FR-031·033 · `screens.md §8`).
 *
 * <p><b>640px 미만에서 {@link SideNav}를 대신한다.</b> 셸이 두 영역으로 나뉜다는 사실은
 * 그대로이고, 내비가 좌측 세로에서 하단 가로로 자리를 옮길 뿐이다.
 *
 * <p><b>종목 상세에서는 렌더하지 않는다.</b> 그 화면은 하단에 고정 주문 바(72px)를 세우는데
 * 자리가 정확히 겹치고 둘 다 z-30이라, 나중에 그려지는 이쪽이 주문 바를 덮는다.
 * 판정은 `navItems.ts`의 `hidesTabBar()`가 한다 — 경로 문자열이라 오타 하나로 조용히 깨지므로
 * 테스트가 그 경로를 직접 단언한다.
 *
 * <p><b>계정 칸이 오른쪽 끝에 있다</b>(001 FR-012). 레일에만 두었더니 640px 미만에서
 * 로그아웃·탈퇴·지갑으로 갈 길이 화면에서 사라졌다 — 001 FR-008이 요구하는 로그아웃을
 * 부를 방법이 없어진다. 내비가 자리를 옮길 뿐이라는 원칙(001 FR-031)대로 계정 칸도 따라온다.
 *
 * <p><b>화면 안내도 같은 이유로 따라온다</b>(2026-09-17 · 001 FR-043). 입구가 레일 아래쪽으로
 * 모이면서 이 폭에서는 누를 자리가 없어진다. 자세한 사정은 아래 그 버튼 위 주석에 있다.
 */
export function MobileTabBar() {
  const startTour = useTourStore((t) => t.start);
  const pathname = usePathname() ?? "/";
  /*
   * 종목 상세는 이제 경로가 아니라 `?company=`로 구분된다(`navItems.hidesTabBar`).
   *
   * ⚠️ **`Suspense` 경계는 `ShellFrame`이 갖는다.** 여기는 전역 셸이라 경계 없이
   * `useSearchParams`를 쓰면 정적으로 미리 그려지던 화면이 전부 클라이언트 렌더로
   * 내려간다(`AGENTS.md §8`).
   */
  const params = useSearchParams();
  const { authenticated, nicknameConfirmed, user, isLoading: authLoading } = useAuth();
  const loginHref = useLoginHref();

  if (hidesTabBar(pathname, params)) return null;

  return (
    <>
      <nav
        aria-label="전역"
        className="glass fixed inset-x-0 bottom-0 z-30 flex h-14 items-stretch sm:hidden"
      >
        {NAV_ITEMS.map((item) => {
          const active = isActive(pathname, item.href);
          const disabled = item.requiresNickname === true && authenticated && !nicknameConfirmed;
          const Icon = item.icon;

          if (disabled) {
            return (
              <span
                key={item.href}
                aria-disabled="true"
                className="flex flex-1 flex-col items-center justify-center gap-0.5 text-ink-faint opacity-50"
              >
                <Icon aria-hidden className="size-[18px]" />
                <span className="whitespace-nowrap text-xs">{item.label}</span>
              </span>
            );
          }

          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={
                "flex flex-1 flex-col items-center justify-center gap-0.5 transition-colors " +
                (active ? "text-neon-blue" : "text-ink-dim")
              }
            >
              <Icon aria-hidden className="size-[18px]" />
              {/* 색만으로 활성을 알리지 않는다 — 라벨이 굵어진다(AGENTS.md §6). */}
              {/*
                ⚠️ **접지 않는다**(2026-09-17). `과거 모의투자`가 항목으로 들어오면서 이름에
                <b>띄어쓰기가 생겼다.</b> flex 항목의 최소 폭은 `min-width: auto`라 **가장 긴
                단어**까지만 줄어드는데, 접히게 두면 그 칸이 두 줄이 되어 <b>그 탭만 키가 커지고</b>
                아이콘 줄이 어긋난다. 접지 않으면 최소 폭이 이름 전체가 되지만, 다섯 항목과
                안내·계정을 더해도 320px 안에 들어간다.
              */}
              <span className={"whitespace-nowrap text-xs " + (active ? "font-bold" : "")}>
                {item.label}
              </span>
            </Link>
          );
        })}

        {/*
          화면 안내 (001 FR-043 · 2026-09-17). **좌측 레일에만 두면 640px 미만에서 입구가
          사라진다** — 계정 칸이 여기 따라온 것과 같은 자리다(001 FR-012). 그냥 없어지는 것으로
          끝나지 않는다: 처음 온 비로그인 방문자에게는 안내가 **저절로** 열리는데(FR-043),
          가리킬 것을 못 찾으면 오버레이가 2초 찾다 포기해 **딤만 덮이고 말풍선이 없는** 상태가
          된다 — 그러면 `나중에`조차 없어서 화면이 어두운 채로 남는다.

          ⚠️ **이름을 눈에 보이게 두지 않는다.** 여기는 `flex-1` 칸이 여섯이라 360px에서 한 칸이
          60px인데, `화면 안내`는 그보다 넓다. flex 항목의 `min-width`는 기본이 `auto`라
          **내용보다 좁아지지 않으므로** 바 전체가 넘쳐 가로 스크롤이 생긴다. 그래서 아이콘만
          두고 이름은 `aria-label`이 갖는다(`AGENTS.md §6`) — 오른쪽 계정 칸과 같은 방식이다.
          툴팁은 두지 않는다: 터치에는 호버가 없어 뜨지 않는다.
        */}
        <button
          type="button"
          onClick={startTour}
          data-tour={TOUR_ENTRY_ITEM.tour}
          aria-label={TOUR_ENTRY_ITEM.label}
          className="flex flex-1 items-center justify-center text-ink-dim transition-colors"
        >
          <TOUR_ENTRY_ITEM.icon aria-hidden className="size-[18px]" />
        </button>

        <div className="flex flex-1 items-center justify-center">
          {authLoading ? (
            // 로그인 버튼을 먼저 그리지 않는다 — 로그인 사용자에게 깜빡임이 보인다(AGENTS.md §3).
            <Skeleton radius="full" className="size-9" />
          ) : authenticated ? (
            // 구글 프로필 이미지가 아니라 닉네임 아바타다(헌법 VII · 001 FR-005).
            <AccountMenu nickname={user?.nickname} />
          ) : (
            <LoginIconLink href={loginHref} />
          )}
        </div>
      </nav>

      {/*
        문서 끝에 바 높이만큼을 비운다. 콘텐츠 열에 `pb-14`를 걸지 않는 이유는,
        이 바가 없는 화면(종목 상세)에서 아무 이유 없는 빈 공간이 남기 때문이다.
        자기 자리는 자기가 만든다.
      */}
      <div aria-hidden className="h-14 sm:hidden" />
    </>
  );
}
