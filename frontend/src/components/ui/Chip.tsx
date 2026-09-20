"use client";

import Link from "next/link";
import type { ReactNode } from "react";

/**
 * 누를 수 있는 칩 — **토글**(기간·업종·시장·정렬·국가·필터)과 **링크 칩**(키워드·영향 종목).
 *
 * <h2>왜 하나로 모았나</h2>
 * `002 RangeTabs`·`ScreenerTabs`가 이미 한 벌로 합쳐져 있었는데(코드리뷰 2026-09-02), 그 뒤
 * 005 `CountryFallbackList`, 006 `SearchFilterBar`·`SearchResults`·`SearchScreen`이 각자
 * 같은 버튼을 다시 만들었다. 화면에 <b>선택 상태를 나타내는 방식이 세 가지</b>가 됐다.
 *
 * <h2>활성 배경 위에는 흰 글자다</h2>
 * `screens.md §2-9`가 <b>`neon-blue` 배경 위 흰 글자 5.71:1 ✅ / 검정 3.68:1 ❌ 쓰지 않는다</b>로
 * 못박았다(2026-09-09 재계산 — 그전에는 9.03:1과 2.33:1이었고 <b>판정은 바뀌지 않았다</b>).
 * 006 필터 바가 쓰던 `bg-neon-blue/15 text-ink`는 그 표에 없는 네 번째 조합이라 `solid`로
 * 모은다 — 대비 근거가 있는 쪽이 정본이다.
 *
 * <h2>`aria-pressed`를 쓰는 이유</h2>
 * 내비게이션이 아니라 **같은 화면을 다시 그리는 토글**이다. `aria-current="page"`는 현재
 * 페이지를 가리키는 말이라 거짓이 되고, `role="tab"`은 `tabpanel`·`aria-controls` 짝을
 * 요구하는데 차트도 카드 그리드도 별도 패널이 아니다.
 *
 * <p>단, `role="tab"`이 필요한 자리(004 랭킹 범위 탭)는 `role`을 넘겨 덮는다 — 그쪽은
 * 실제로 두 개의 배타적 뷰를 고르는 탭이다.
 */
const SIZE = {
  /** 차트 안 기간 탭처럼 작은 자리 */
  xs: "num px-3 py-1 text-xs",
  /** 스크리너 탭 */
  sm: "px-3 py-1 text-sm",
  /** 필터 칩·키워드 칩 */
  compact: "px-2 py-0.5 text-xs",
  /** 국가 폴백 목록·영향 종목 칩 */
  md: "px-3 py-1.5 text-xs",
  /** 004 랭킹 범위 탭 — `screens.md S8`이 `rounded-full px-5 py-2`로 정했다 */
  lg: "px-5 py-2 text-xs",
} as const;

/**
 * 비활성 모양. 활성은 언제나 `bg-neon-blue text-on-accent`다(§2-9).
 *
 * 2026-09-11(-224)까지는 `text-white`였다 — 라이트의 `neon-blue #1462cf`는 어두워 흰 글자가
 * 5.71:1이었다. 다크의 `#38bdf8`은 밝아 흰 글자가 2.14:1이고 `on-accent`(= `void`)가 9.27:1이다.
 */
const IDLE = {
  /** 테두리 없음 — 탭 묶음 */
  plain: "text-ink-dim hover:bg-void-2 hover:text-ink",
  /** 테두리 있음 — 낱개로 서는 칩(필터·국가 목록) */
  outline: "sheen border border-glass-border text-ink-dim hover:border-neon-blue hover:text-ink",
  /** 테두리 + 바닥 — `glass` 카드 위에 얹히는 칩(키워드·영향 종목)이 카드에 묻히지 않게 */
  filled: "sheen border border-glass-border bg-void-2 text-ink-dim hover:border-neon-blue hover:text-ink",
} as const;

const ACTIVE = "bg-neon-blue text-on-accent";
/** 활성일 때도 테두리 폭이 같아야 줄이 흔들리지 않는다. */
const ACTIVE_OUTLINE = "border border-neon-blue bg-neon-blue text-on-accent";

function chipClass(active: boolean, size: keyof typeof SIZE, idle: keyof typeof IDLE): string {
  const bordered = idle !== "plain";
  const state = active ? (bordered ? ACTIVE_OUTLINE : ACTIVE) : IDLE[idle];
  return `inline-flex items-center rounded-full transition-colors ${SIZE[size]} ${state}`;
}

export function Chip({
  active = false,
  onClick,
  size = "sm",
  idle = "plain",
  role,
  className = "",
  children,
}: {
  active?: boolean;
  onClick: () => void;
  size?: keyof typeof SIZE;
  idle?: keyof typeof IDLE;
  /** `tab`을 주면 `aria-selected`로 바뀐다 — 배타적 뷰를 고르는 자리(004 S8). */
  role?: "tab";
  className?: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role={role}
      aria-pressed={role === "tab" ? undefined : active}
      aria-selected={role === "tab" ? active : undefined}
      onClick={onClick}
      className={`${chipClass(active, size, idle)} ${className}`}
    >
      {children}
    </button>
  );
}

/**
 * 목적지가 있는 칩 — 키워드(→ 006 검색)·영향 종목(→ S5 상세).
 *
 * <p>토글과 같은 모양을 쓰되 <b>선택 상태가 없다.</b> 링크에 `aria-pressed`를 걸면 눌러서
 * 켜고 끄는 것으로 읽힌다.
 */
export function ChipLink({
  href,
  size = "compact",
  idle = "outline",
  className = "",
  children,
}: {
  href: string;
  size?: keyof typeof SIZE;
  idle?: keyof typeof IDLE;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Link href={href} className={`${chipClass(false, size, idle)} ${className}`}>
      {children}
    </Link>
  );
}
