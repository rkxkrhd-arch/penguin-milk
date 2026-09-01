"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { useFx } from "@/lib/fx";
import { useAuth, useWallet } from "@/lib/session";
import { formatKrw } from "@/lib/format";
import { markShellReady } from "@/lib/perf";
import { StaleFxBadge } from "./StaleFxBadge";

/** `screens.md §3` — 페이지 탭은 둘뿐이다. 모드 토글은 없다(2차에서도 `⋮` 안으로 들어간다). */
const TABS = [
  { href: "/", label: "뉴스" },
  { href: "/stocks", label: "주식" },
] as const;

function isActive(pathname: string, href: string): boolean {
  return href === "/" ? pathname === "/" : pathname.startsWith(href);
}

export function Header() {
  const pathname = usePathname() ?? "/";
  const { authenticated, isLoading: authLoading } = useAuth();

  // 지갑은 로그인이 확인된 뒤에만 부른다 — 비로그인으로 부르면 401이 `auth:required`를 쏘아
  // 아무것도 누르지 않은 사용자에게 로그인 다이얼로그가 뜬다(FR-007 위반).
  const { wallet, isLoading: walletLoading } = useWallet(authenticated);

  // 환율은 지갑과 같이 출발한다(T063 병렬 호출). 헤더가 값을 그리진 않지만
  // 여기서 캐시를 데워야 FxRateLabel이 붙는 화면에서 다시 기다리지 않는다.
  const { stale, isLoading: fxLoading } = useFx();

  const settled = !authLoading && !walletLoading && !fxLoading;
  useEffect(() => {
    if (settled) markShellReady();
  }, [settled]);

  return (
    <nav
      aria-label="전역"
      className="glass mx-auto flex w-fit max-w-[calc(100vw-2rem)] items-center gap-4 rounded-full px-6 py-3"
    >
      <Link href="/" className="flex shrink-0 items-center gap-2">
        <span aria-hidden>🐧</span>
        <span className="font-display text-sm font-bold tracking-wider">펭귄밀크</span>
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
                "rounded-full px-5 py-2 font-mono text-xs transition-colors " +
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

      <div className="flex shrink-0 items-center gap-3">
        {authLoading ? (
          <span className="h-4 w-28 animate-pulse rounded bg-line-faint/30" aria-hidden />
        ) : authenticated ? (
          <>
            <Link
              href="/wallet"
              data-testid="header-asset"
              aria-label="총 평가자산 — 지갑 열기"
              className={
                "font-mono text-sm tabular-nums " +
                // 손익 부호가 색을 정한다. 0은 이익 쪽으로 본다(손실이 아니므로).
                ((wallet?.pnlKrw ?? 0) < 0 ? "text-neon-pink" : "text-neon-emerald")
              }
            >
              {wallet ? formatKrw(wallet.totalAssetKrw) : "―"} ▾
            </Link>
            {stale && <StaleFxBadge compact />}
          </>
        ) : (
          <a
            href={`/oauth2/authorization/google?returnTo=${encodeURIComponent(pathname)}`}
            className="rounded-full bg-neon-blue px-4 py-1.5 font-mono text-xs text-white"
          >
            로그인
          </a>
        )}

        <Link href="/ranking" aria-label="랭킹" className="text-base leading-none">
          🏆
        </Link>
      </div>
    </nav>
  );
}
