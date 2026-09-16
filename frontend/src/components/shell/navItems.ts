import { CandlestickChart, Newspaper, Search, Trophy, type LucideIcon } from "lucide-react";
import { selectedCompanyId } from "@/lib/routes";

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
 * 레일 맨 위 토글 버튼의 이름 (`screens.md §3` 내비 — 브랜드 자리).
 *
 * **이름이 곧 무엇을 하는 버튼인지다**(`AGENTS.md §6`). 상태(`aria-expanded`)만으로는
 * 누르면 어떻게 되는지 알 수 없고, 아이콘 하나뿐이라 눈으로 받을 곳도 없다. 접혔을 때는
 * 툴팁이, 펼쳤을 때는 버튼 안의 글자가 같은 말을 내놓는다.
 */
export const RAIL_TOGGLE_LABEL = {
  closed: "사이드바 펼치기",
  open: "사이드바 접기",
} as const;

/**
 * 네 개다. 지갑은 항목으로 두지 않는다 — 뉴스 화면의 지갑 카드와 계정 메뉴가 진입점을 맡는다
 * (009 Assumptions). 알림도 두지 않는다. 1차 스펙에 알림 기능이 없다(헌법 V).
 */
export const NAV_ITEMS: readonly NavItem[] = [
  { href: "/news", label: "뉴스", icon: Newspaper },
  { href: "/stocks", label: "주식", icon: CandlestickChart },
  { href: "/ranking", label: "랭킹", icon: Trophy, requiresNickname: true },
  { href: "/search", label: "검색", icon: Search },
] as const;

/**
 * 그 항목이 담당하는 항목 밖 경로. **항목의 `href`만으로는 부족하다** —
 * 뉴스 항목은 `/news`이지만 토픽 레포트(`/topics/42`)도 뉴스 섹션이다(005 FR-017).
 *
 * 레포트는 주소만으로 열리는 것이 요구사항이라(002 차트 핀·006 검색이 그리로 들어온다)
 * 항목 밖 경로가 생긴다. 여기 없으면 레포트에서 **`aria-current="page"`가 통째로 사라져**
 * 스크린리더 사용자가 자기 섹션을 잃는다(`AGENTS.md §6`).
 */
const SECTIONS: Record<string, readonly string[]> = {
  "/news": ["/topics"],
};

/**
 * 접두사 판정 하나로 끝난다 — **`/`를 위한 특례가 없다**(010 FR-012).
 *
 * 예전에는 뉴스 항목이 `/`여서 `href === "/"`일 때만 완전 일치를 요구하는 분기가 있었다.
 * 접두사로 판정하면 `/`가 모든 경로의 접두사라 **항목 넷이 어느 화면에서나 전부 활성**이
 * 되었기 때문이다. 뉴스가 `/news`로 옮겨지고 랜딩이 `/`를 갖게 되면서 그 분기가 필요 없어졌다 —
 * 랜딩은 내비 항목이 아니므로 `/`에서는 활성인 항목이 하나도 없는 것이 맞다.
 */
export function isActive(pathname: string, href: string): boolean {
  if (SECTIONS[href]?.some((prefix) => pathname.startsWith(prefix))) return true;
  return pathname.startsWith(href);
}

/**
 * 하단에 자기 고정 바를 세우는 화면 (001 FR-033).
 *
 * 종목 상세는 640px 미만에서 하단 고정 주문 바(72px)를 세우는데(`MobileOrderBar`, 003 T081)
 * 탭 바와 자리가 정확히 겹친다. 둘 다 z-30이라 나중에 그려지는 쪽이 위에 온다.
 * **주문 바가 그 화면의 1급 조작이므로 탭 바가 자리를 넘긴다.**
 *
 * ### 경로가 아니라 주소 전체를 본다 (2026-09-16)
 *
 * 예전에는 `/stocks/`로 **끝의 슬래시까지** 보아 상세만 걸러냈다. 목록과 상세가 한 주소로
 * 합쳐지면서(`app/stocks/page.tsx`) 그 신호가 사라졌다 — 둘 다 `/stocks`다. 이제 **고른
 * 종목이 있는가**로 판정하고, 그 질문은 `lib/routes`의 `selectedCompanyId` 하나가 답한다.
 *
 * ⚠️ 그래서 부르는 쪽(`MobileTabBar`)이 `useSearchParams`를 쓰게 됐고, **전역 셸에서 그것을
 * 쓰려면 `Suspense` 경계가 있어야 한다**(`AGENTS.md §8`). 경계는 `ShellFrame`이 갖는다 —
 * 없으면 정적으로 미리 그려지던 화면들이 통째로 클라이언트 렌더로 내려간다.
 */
export function hidesTabBar(pathname: string, params: URLSearchParams): boolean {
  return (
    hidesGlobalNav(pathname) || (pathname === "/stocks" && selectedCompanyId(params) !== null)
  );
}

/**
 * 전역 내비를 아예 그리지 않는 화면 — **랜딩 하나다** (010 FR-016).
 *
 * ⚠️ **이 함수는 001 FR-030의 예외다.** 그 조항은 *"이 분할은 셸의 구조이며 라우트에 따라
 * 켜거나 끄지 않는다"*이고, 이 프로젝트에서 그 규칙은 화면이 셸을 손대지 않게 하려고 있다.
 * 랜딩만 예외인 근거는 **랜딩이 앱 화면이 아니라 앱으로 들어가는 문**이라는 것이다 —
 * 아직 아무것도 고르지 않은 사람에게 주식·랭킹·검색 항목은 갈 곳이 아니고, 64px 레일은
 * 지구본을 화면 중앙에서 32px 밀어낸다. 랜딩은 자기 상단 바로 들어가는 길을 갖는다.
 *
 * **예외를 늘리지 않는다.** 두 번째 화면이 이 목록에 들어오려 하면 그때는 셸의 구조를
 * 다시 정하는 문제이고, 001 FR-030과 `screens.md §3`을 함께 고쳐야 한다.
 *
 * 완전 일치로 본다 — 접두사로 두면 모든 경로에서 내비가 사라진다.
 */
export function hidesGlobalNav(pathname: string): boolean {
  return pathname === "/";
}
