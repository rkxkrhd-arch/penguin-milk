import { CandlestickChart, Newspaper, Search, Trophy, type LucideIcon } from "lucide-react";

/**
 * 전역 내비 항목 (001 FR-003·010·033).
 *
 * **좌측 레일(`SideNav`)과 하단 탭 바(`MobileTabBar`)가 같은 배열을 읽는다.** 두 곳이 각자
 * 목록을 들면 항목을 더할 때 한쪽만 고쳐지고, 화면 폭에 따라 갈 수 있는 곳이 달라진다.
 *
 * 001의 `Header.tsx`에 있던 `TABS`·`TAB_SECTIONS`·`isActive()`를 여기로 옮겼다.
 */

export type NavItem = {
  readonly href: string;
  readonly label: string;
  readonly icon: LucideIcon;
  /**
   * 닉네임을 확정하지 않은 사용자에게는 비활성으로 둔다(001 FR-003).
   *
   * **비로그인은 잠그지 않는다** — 판정에 `authenticated`가 함께 들어가는 이유다.
   * 랭킹 화면은 로그인 없이도 열려 있고(004 FR-005 개정), 이 잠금이 남는 것은 구글 인증을
   * 마치고 닉네임만 남긴 <b>중간 상태</b>를 그 단계로 돌려보내기 위해서다(001 FR-003).
   */
  readonly requiresNickname?: boolean;
};

/**
 * 잠긴 항목이 **왜** 잠겼는지 (001 FR-003).
 *
 * 사용자에게 보이는 문구라 상수다(`AGENTS.md §3`). 잠그는 규칙(`requiresNickname`)과 같은
 * 자리에 둔다 — 규칙을 고치는 사람이 문구를 함께 본다.
 */
export const LOCKED_HINT = "닉네임을 정한 뒤에 쓸 수 있어요";

/**
 * 네 개다. 지갑은 항목으로 두지 않는다 — 뉴스 화면의 지갑 카드와 계정 메뉴가 진입점을 맡는다
 * (009 Assumptions). 알림도 두지 않는다. 1차 스펙에 알림 기능이 없다(헌법 V).
 */
export const NAV_ITEMS: readonly NavItem[] = [
  { href: "/", label: "뉴스", icon: Newspaper },
  { href: "/stocks", label: "주식", icon: CandlestickChart },
  { href: "/ranking", label: "랭킹", icon: Trophy, requiresNickname: true },
  { href: "/search", label: "검색", icon: Search },
] as const;

/**
 * 그 항목이 담당하는 항목 밖 경로. **항목의 `href`만으로는 부족하다** —
 * 뉴스 항목은 `/`이지만 토픽 레포트(`/topics/42`)도 뉴스 섹션이다(005 FR-017).
 *
 * 레포트는 주소만으로 열리는 것이 요구사항이라(002 차트 핀·006 검색이 그리로 들어온다)
 * 항목 밖 경로가 생긴다. 여기 없으면 레포트에서 **`aria-current="page"`가 통째로 사라져**
 * 스크린리더 사용자가 자기 섹션을 잃는다(`AGENTS.md §6`).
 */
const SECTIONS: Record<string, readonly string[]> = {
  "/": ["/topics"],
};

export function isActive(pathname: string, href: string): boolean {
  if (SECTIONS[href]?.some((prefix) => pathname.startsWith(prefix))) return true;
  return href === "/" ? pathname === "/" : pathname.startsWith(href);
}

/**
 * 하단에 자기 고정 바를 세우는 화면 (001 FR-033).
 *
 * 종목 상세는 640px 미만에서 하단 고정 주문 바(72px)를 세우는데(`MobileOrderBar`, 003 T081)
 * 탭 바와 자리가 정확히 겹친다. 둘 다 z-30이라 나중에 그려지는 쪽이 위에 온다.
 * **주문 바가 그 화면의 1급 조작이므로 탭 바가 자리를 넘긴다.**
 *
 * `/stocks/`로 끝의 슬래시까지 보는 것이 의도다 — 스크리너(`/stocks`)에는 주문 바가 없다.
 */
const TAB_BAR_HIDDEN_PREFIXES = ["/stocks/"] as const;

export function hidesTabBar(pathname: string): boolean {
  return TAB_BAR_HIDDEN_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}
