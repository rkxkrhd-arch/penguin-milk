"use client";

import Link from "next/link";
import { LogIn } from "lucide-react";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { useFx } from "@/lib/fx";
import { useLoginHref } from "@/lib/loginHref";
import { markShellReady } from "@/lib/perf";
import { useAuth } from "@/lib/session";
import { AccountMenu } from "./AccountMenu";
import { NAV_ITEMS, isActive } from "./navItems";

/**
 * 좌측 세로 내비 (001 FR-010·012·030~033 · `screens.md §3`).
 *
 * <p><b>셸은 내비 영역과 콘텐츠 영역으로 항상 나뉜다.</b> 이 레일은 라우트와 무관하게 서 있고,
 * `layout.tsx`가 `sm:pl-16`으로 그 폭을 비워 둔다. 두 값이 같아야 한다.
 *
 * <p><b>`fixed`이고 스크롤은 문서가 소유한다</b>(001 FR-032). 콘텐츠 영역을 자체 스크롤
 * 컨테이너로 만드는 방식은 택하지 않았다 — Next.js의 스크롤 복원이 어긋나는 데다,
 * `position: fixed` 자식은 그래도 뷰포트를 기준으로 붙어서 얻는 것이 없다.
 *
 * <p>여기서 <b>총 평가자산을 그리지 않는다</b>(001 FR-011). 금액은 뉴스 화면의
 * 지갑 요약 카드에 있다. 그래서 이 컴포넌트는 지갑을 부르지 않고, 주식·랭킹·검색 화면에서
 * `auth/me` → `wallet` 워터폴이 사라진다.
 *
 * <p><b>환율 지연 배지도 그리지 않는다</b>(2026-09-04 오너 결정). 마지막 성공값으로 버티는
 * 중이라는 사실은 <b>그 값을 실제로 쓰는 자리</b>에서 알린다 — 지갑 카드 둘(뉴스·지갑 화면)과
 * 환율 라벨, 거래 확인·결과 다이얼로그. 레일에서는 어느 숫자에 붙는 경고인지 알 수 없는 채
 * 전 화면에 상시로 서 있었다. 001 FR-019의 고지 자체는 남는다.
 *
 * <p>그래도 이 컴포넌트는 <b>여전히 `useFx()`를 부른다</b> — 값을 그려서가 아니라
 * `shell:ready`가 환율 로딩을 기다리기 때문이다(001 SC-009 ①). 안 쓰는 훅으로 보고 지우면
 * 셸 준비 신호가 인증만 보고 일찍 떨어진다.
 *
 * <p><b>레일 자체는 잘라 내지 않는다.</b> 스크롤 상자는 항목 목록까지만이다 —
 * 이유는 아래 목록 위 주석에 있다.
 *
 * <p>640px 미만에서는 {@link MobileTabBar}가 대신한다. 둘 다 `aria-label="전역"`이지만
 * 감춰진 쪽은 `display:none`이라 접근성 트리에서 빠지므로 한 번에 하나만 노출된다.
 */
export function SideNav() {
  const pathname = usePathname() ?? "/";
  const { authenticated, nicknameConfirmed, user, isLoading: authLoading } = useAuth();
  // `stale`을 꺼내지 않는다 — 레일은 환율을 그리지 않는다(위 문서 주석). 남은 것은
  // `shell:ready`가 기다릴 로딩 신호뿐이라 `useFx()` 호출 자체는 그대로 있어야 한다.
  const { isLoading: fxLoading } = useFx();
  const loginHref = useLoginHref();

  /*
   * `shell:ready`가 기다리는 것은 **인증과 환율뿐**이다(001 SC-009 ①). 지갑은 이제 이 셸이
   * 부르지 않으므로 여기서 기다릴 대상이 아니다. 001 SC-009의 1초 예산은 지갑 요약 카드의
   * `asset:ready`가 이어받는다.
   */
  const settled = !authLoading && !fxLoading;
  useEffect(() => {
    if (settled) markShellReady();
  }, [settled]);

  return (
    <nav
      aria-label="전역"
      className="glass fixed inset-y-0 left-0 z-30 hidden w-16 flex-col items-center py-4 sm:flex"
    >
      {/*
        ⚠️ **`overflow-y-auto`는 레일이 아니라 이 상자에 건다.** 레일 전체에 걸면 세로만 자르는
        것이 아니다 — 한 축이 `visible`이 아니면 다른 축의 `visible`도 `auto`로 계산되므로
        (CSS Overflow §3) 가로도 함께 잘리고, 폭 64px 밖으로 펼쳐지는 계정 메뉴(`w-40`)가
        레일 경계에서 잘려 보이지 않았다.

        스크롤을 없애는 방식은 택하지 않았다 — 세로가 짧은 화면에서 항목이 넘치면 아래쪽
        항목과 계정 칸에 닿을 방법이 사라진다. 잘려도 되는 것(항목 목록)만 상자에 넣고,
        밖으로 펼쳐져야 하는 것(계정 메뉴)은 상자 밖에 둔다.

        포털로 빼지 않은 이유: 메뉴는 z-30 내비 층에 속한다(`screens.md §3`).
        `#dialog-root`(z-40)로 보내면 다이얼로그 층에 드롭다운이 섞인다.
      */}
      <div className="flex w-full min-h-0 flex-1 flex-col items-center gap-2 overflow-y-auto">
        <Link
          href="/"
          aria-label="펭귄밀크 홈"
          className="flex size-10 shrink-0 items-center justify-center rounded-2xl text-lg
                     transition-colors hover:bg-void-2"
        >
          {/* 이모지를 아이콘으로 쓰지 않는다는 규칙의 유일한 예외 — 브랜드 마크다(AGENTS.md §6). */}
          <span aria-hidden>🐧</span>
        </Link>

        <ul className="mt-2 flex w-full flex-col items-center gap-1">
          {NAV_ITEMS.map((item) => (
            <li key={item.href} className="relative flex w-full justify-center">
              <NavLink
                item={item}
                active={isActive(pathname, item.href)}
                // 구글 인증만 마치고 닉네임이 없는 사용자에게는 로그인 전용 항목을 잠근다(001 FR-003).
                // 비로그인은 잠그지 않는다 — 그 사람에게는 `RequireAuth`가 로그인 다이얼로그를
                // 띄우는 것이 맞다(001 FR-007 "필요할 때").
                disabled={item.requiresNickname === true && authenticated && !nicknameConfirmed}
              />
            </li>
          ))}
        </ul>
      </div>

      {/* 위 상자가 `flex-1`로 남은 자리를 먹으므로 이 칸은 `mt-auto` 없이도 바닥에 선다. */}
      <div className="flex shrink-0 flex-col items-center gap-2 pt-4">
        {authLoading ? (
          // 로그인 버튼을 먼저 그리지 않는다 — 로그인 사용자에게 깜빡임이 보인다(AGENTS.md §3).
          <span className="size-9 animate-pulse rounded-full bg-line-faint/30" aria-hidden />
        ) : authenticated ? (
          /*
           * 프로필 자리. **구글 프로필 이미지가 아니다** — 헌법 VII과 001 FR-005가 표시를
           * 금지하고, 계약의 `UserRef`에도 이미지가 없다. 닉네임에서 만든 아바타가 채운다.
           */
          <AccountMenu nickname={user?.nickname} />
        ) : (
          <a
            href={loginHref}
            aria-label="로그인"
            className="flex size-9 items-center justify-center rounded-full bg-neon-blue text-white
                       transition-colors hover:bg-neon-blue/90"
          >
            <LogIn aria-hidden className="size-[18px]" />
          </a>
        )}
      </div>
    </nav>
  );
}

/**
 * 활성 표시는 **배경색과 형태 둘 다**로 한다(001 FR-010 · `AGENTS.md §6`).
 * 좌측 강조 막대가 없으면 색만으로 의미를 전달하게 된다.
 *
 * 활성 배경 `neon-blue`(#1462cf) 위 글자는 흰색이다 — 검정은 2.33:1로 AA 미달이고 흰색이 9.03:1
 * (`screens.md §3` 2026-09-01 정정).
 */
function NavLink({
  item,
  active,
  disabled,
}: {
  item: (typeof NAV_ITEMS)[number];
  active: boolean;
  disabled: boolean;
}) {
  const Icon = item.icon;

  if (disabled) {
    return (
      <span
        aria-disabled="true"
        title="닉네임을 정한 뒤에 쓸 수 있어요"
        className="flex size-10 cursor-not-allowed items-center justify-center rounded-2xl text-ink-faint opacity-50"
      >
        <Icon aria-hidden className="size-[18px]" />
        <span className="sr-only">{item.label}</span>
      </span>
    );
  }

  return (
    <>
      {active && (
        <span
          aria-hidden
          className="absolute left-0 top-1/2 h-6 w-0.5 -translate-y-1/2 rounded-r-full bg-neon-blue"
        />
      )}
      <Link
        href={item.href}
        aria-current={active ? "page" : undefined}
        className={
          "flex size-10 items-center justify-center rounded-2xl transition-colors " +
          (active ? "bg-neon-blue text-white" : "text-ink-dim hover:bg-void-2 hover:text-ink")
        }
      >
        <Icon aria-hidden className="size-[18px]" />
        {/* 아이콘만 있는 링크의 이름 — `aria-label`로 덮지 않고 내용으로 준다(AGENTS.md §6). */}
        <span className="sr-only">{item.label}</span>
      </Link>
    </>
  );
}
