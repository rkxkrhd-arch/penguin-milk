"use client";

import Link from "next/link";
import { ChevronDown, Search, Trophy } from "lucide-react";
import { usePathname } from "next/navigation";
import { useEffect, useSyncExternalStore } from "react";
import { useFx } from "@/lib/fx";
import { useAuth, useWallet } from "@/lib/session";
import { formatKrw } from "@/lib/format";
import { markShellReady } from "@/lib/perf";
import { AccountMenu } from "./AccountMenu";
import { StaleFxBadge } from "./StaleFxBadge";

/** `screens.md §3` — 페이지 탭은 둘뿐이다. 모드 토글은 없다(2차에서도 `⋮` 안으로 들어간다). */
const TABS = [
  { href: "/", label: "뉴스" },
  { href: "/stocks", label: "주식" },
] as const;

const NO_SUBSCRIBE = () => () => {};

/**
 * 그 탭이 담당하는 경로들. **탭의 href만으로는 부족하다** —
 * 뉴스 탭은 `/`이지만 토픽 레포트(`/topics/42`)도 뉴스 섹션이다(005 FR-017).
 *
 * 레포트는 주소만으로 열리는 것이 요구사항이라(002 차트 핀·006 검색이 그리로 들어온다)
 * 탭 밖 경로가 생긴다. 여기 없으면 레포트에서 **`aria-current="page"`가 통째로 사라져**
 * 스크린리더 사용자가 자기 섹션을 잃는다(`AGENTS.md §6`).
 */
const TAB_SECTIONS: Record<string, readonly string[]> = {
  "/": ["/topics"],
};

function isActive(pathname: string, href: string): boolean {
  if (TAB_SECTIONS[href]?.some((prefix) => pathname.startsWith(prefix))) return true;
  return href === "/" ? pathname === "/" : pathname.startsWith(href);
}

/** 자산 색: 이익 emerald · 손실 pink · **모르는 상태는 중립**. */
function assetTone(pnlKrw: number | undefined): string {
  // 조회 전이거나 실패했을 때 초록을 쓰면 "이익 중"으로 읽힌다. 모르는 것은 모르는 색으로 둔다.
  if (pnlKrw === undefined) return "text-ink-dim";
  return pnlKrw < 0 ? "text-neon-pink" : "text-neon-emerald";
}

export function Header() {
  const pathname = usePathname() ?? "/";
  const { authenticated, nicknameConfirmed, isLoading: authLoading } = useAuth();

  // 지갑은 **닉네임까지 확정된** 뒤에만 부른다. 조건이 `authenticated`이면 안 된다 —
  // 구글 인증만 마치고 닉네임이 없는 사람도 authenticated는 true인데, 그 사람에게는
  // 지갑이 아직 존재하지 않는다(지갑은 닉네임 확정 순간에 생긴다, FR-024).
  // 즉 반드시 403 NICKNAME_REQUIRED가 나는 호출이고, client.ts가 그 코드를 보면
  // 닉네임 화면으로 하드 내비게이션한다. 그 일이 닉네임 화면에서 벌어지면 헤더가 다시
  // 마운트되며 무한 리다이렉트가 된다 — returnTo가 한 겹씩 쌓여 URL이 매번 두 배가 된다.
  //
  // 비로그인일 때 부르면 안 되는 이유도 그대로다 — 401이 `auth:required`를 쏘아
  // 아무것도 누르지 않은 사용자에게 로그인 다이얼로그가 뜬다(FR-007 위반).
  //
  // 그 대가로 auth/me → wallet 워터폴이 된다. T063이 말하는 '병렬'은 환율에만 해당한다.
  // 예산(1초) 안인지는 `?perf=1` 실측으로 확인할 것. 한 번에 받으려면 계약을 바꿔야 한다.
  const { wallet, isLoading: walletLoading } = useWallet(nicknameConfirmed);
  const { stale, isLoading: fxLoading } = useFx();

  const settled = !authLoading && !walletLoading && !fxLoading;
  useEffect(() => {
    if (settled) markShellReady();
  }, [settled]);

  // href는 SSR에서 경로만 담고, 하이드레이션 후 쿼리까지 채운다.
  // useSearchParams를 쓰면 Suspense 경계가 필요해지고 헤더가 통째로 CSR로 내려간다 —
  // returnTo의 쿼리 하나 때문에 서버 렌더된 내비게이션을 버릴 이유가 없다.
  //
  // effect에서 setState 하는 방식은 렌더를 한 번 더 돌린다. 서버와 클라이언트가 다른 값을
  // 보는 상황은 useSyncExternalStore가 담당하는 자리다. 구독은 없다 — 경로가 바뀌면
  // usePathname이 어차피 리렌더를 일으키고, 그때 스냅샷을 다시 읽는다.
  const search = useSyncExternalStore(
    NO_SUBSCRIBE,
    () => window.location.search,
    () => "",
  );

  return (
    <nav
      aria-label="전역"
      // 부모 <header>가 pointer-events-none이다. 실제로 누를 수 있는 것은 이 알약뿐 —
      // 알약 양옆의 투명한 띠가 본문 위를 덮어 클릭을 먹는 것을 막는다.
      className="glass pointer-events-auto mx-auto flex w-fit max-w-[calc(100vw-1.5rem)] items-center gap-2 rounded-full px-4 py-2.5 sm:gap-4 sm:px-6 sm:py-3"
    >
      <Link href="/" className="flex shrink-0 items-center gap-2" aria-label="펭귄밀크 홈">
        <span aria-hidden>🐧</span>
        {/* §8 모바일 헤더 축약 — 390px에서 브랜드 글자까지 넣으면 알약이 화면을 넘는다. */}
        <span className="hidden font-display text-sm font-bold tracking-wider sm:inline">펭귄밀크</span>
      </Link>

      <div className="flex items-center gap-1">
        {TABS.map((tab) => {
          const active = isActive(pathname, tab.href);
          return (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={active ? "page" : undefined}
              className={
                "rounded-full px-3 py-2 text-xs transition-colors sm:px-5 " +
                // 흰 글자다. §3 표의 '검정'은 다크 테마 시절 값이고, 라이트의 neon-blue(#1462cf)
                // 위에 검정을 얹으면 2.33:1로 AA(4.5:1)에 미달한다. 흰색은 9.03:1.
                (active ? "bg-neon-blue text-white" : "text-ink-dim hover:text-ink")
              }
            >
              {tab.label}
            </Link>
          );
        })}
      </div>

      <div className="flex shrink-0 items-center gap-2 sm:gap-3">
        {authLoading ? (
          <span className="h-4 w-24 animate-pulse rounded bg-line-faint/30 sm:w-28" aria-hidden />
        ) : authenticated ? (
          <>
            <Link
              href="/wallet"
              data-testid="header-asset"
              className={
                "num inline-flex items-center gap-0.5 text-xs sm:text-sm " + assetTone(wallet?.pnlKrw)
              }
            >
              {/* aria-label을 걸면 링크 이름이 통째로 덮여 금액이 스크린리더에서 사라진다.
                  총자산은 1급 정보다(헌법 II) — 눈으로 보는 것과 같은 것을 읽어야 한다. */}
              <span className="sr-only">총 평가자산 </span>
              {wallet ? formatKrw(wallet.totalAssetKrw) : "―"}
              <ChevronDown aria-hidden className="size-3.5" />
            </Link>
            {stale && <StaleFxBadge compact />}
            {/* 로그아웃·탈퇴 — 로그인한 사람에게만 있다(T073). */}
            <AccountMenu />
          </>
        ) : (
          <a
            href={`/oauth2/authorization/google?returnTo=${encodeURIComponent(pathname + search)}`}
            className="rounded-full bg-neon-blue px-3 py-1.5 text-xs text-white sm:px-4"
          >
            로그인
          </a>
        )}

        {/*
          검색 진입점 — 006 FR-001. 뉴스 페이지에서 결과까지 조작 2회(아이콘 → 입력)여야 한다(SC-005).
          헤더에 두면 어느 화면에서든 한 번이라 그 예산 안에 들어온다.
        */}
        <Link href="/search" aria-label="검색" className="text-ink-dim hover:text-ink">
          <Search aria-hidden className="size-[18px]" />
        </Link>

        <Link href="/ranking" aria-label="랭킹" className="text-ink-dim hover:text-ink">
          <Trophy aria-hidden className="size-[18px]" />
        </Link>
      </div>
    </nav>
  );
}
