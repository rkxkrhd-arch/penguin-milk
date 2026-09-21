import {
  CandlestickChart,
  Compass,
  History,
  Newspaper,
  Search,
  Trophy,
  type LucideIcon,
} from "lucide-react";
import { replayHref, selectedCompanyId } from "@/lib/routes";
import { TOUR_ENTRY, TOUR_LABEL } from "@/lib/tutorial/steps";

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
 * 과거 모의투자 진입점의 이름 (009 FR-018 · S8 · S41).
 *
 * <p>표기는 용어집(§8 · 2026-09-16)대로 `과거 모의투자`다 — `실시간 모의투자`와 짝을 맞춘다.
 */
const REPLAY_LABEL = "과거 모의투자";

/**
 * 다섯 개다. 지갑은 항목으로 두지 않는다 — 뉴스 화면의 지갑 카드와 계정 메뉴가 진입점을 맡는다
 * (009 Assumptions). 알림도 두지 않는다. 1차 스펙에 알림 기능이 없다(헌법 V).
 *
 * <h2>2026-09-17 — 과거 모의투자가 계정 메뉴에서 여기로 (오너 요청)</h2>
 *
 * <p><b>주식 바로 아래다.</b> 그 둘이 같은 일(종목을 보고 사고판다)을 하는 화면이고, 갈라지는
 * 것은 <b>언제의 시장인가</b> 하나다 — 떨어뜨려 놓으면 둘이 다른 기능으로 읽힌다.
 *
 * <p>⚠️ <b>009 FR-018은 이 자리를 한 번 거절했었다</b> — *"전역 모드 전환이 아니라 들어갔다
 * 나오는 기능"*이라 상시 레일에 두면 모드처럼 읽힌다는 것이었다. 옮기면서 그 걱정이 향하던
 * 것을 지킨다: <b>이것은 토글이 아니라 목적지다.</b> 켜고 끄는 상태가 없고(`aria-pressed`도
 * `role="switch"`도 없다), 나가는 방법은 다른 항목을 누르는 것뿐이며, 눌러도 다른 화면이
 * 과거로 바뀌지 않는다. 레일에서 모드 토글을 금지하는 001 FR-010은 그래서 그대로 산다 —
 * `SideNav.test`의 가드도 "스위치가 없다"를 계속 잰다.
 *
 * <p><b>닉네임 잠금은 랭킹과 같다.</b> replay 경로는 전부 닉네임 확정을 요구하므로(계약의
 * `NicknameRequired`) 잠그지 않으면 눌렀을 때 `RequireAuth`가 닉네임 화면으로 되돌려, 사용자는
 * 왜 튕겼는지 모른 채 두 번 이동한다.
 */
export const NAV_ITEMS: readonly NavItem[] = [
  { href: "/news", label: "뉴스", icon: Newspaper },
  { href: "/stocks", label: "주식", icon: CandlestickChart },
  { href: replayHref(), label: REPLAY_LABEL, icon: History, requiresNickname: true },
  { href: "/ranking", label: "랭킹", icon: Trophy, requiresNickname: true },
  { href: "/search", label: "검색", icon: Search },
] as const;

/**
 * 화면 안내 입구 (001 FR-043 · 2026-09-17 오너 요청 — *"화면 안내 버튼을 사이드바의 바디에,
 * 푸터 바로 위에"*).
 *
 * <p><b>`NAV_ITEMS`에 넣지 않는다.</b> 저 배열의 원소는 전부 `href`를 갖는 링크이고 활성 판정
 * (`isActive`)과 닉네임 잠금이 그 위에서 돈다. 이것은 <b>갈 곳이 없는 버튼</b>이라 같은 틀에
 * 넣으면 `href`가 없는 항목을 위한 분기가 두 렌더러 모두에 생긴다. 항목이 넷이라는 결정도
 * 그대로다(위 주석).
 *
 * <p><b>그래도 여기 둔다.</b> 이 버튼은 전역 내비의 일부라 <b>레일과 탭 바 두 곳이 그린다</b> —
 * 두 곳이 각자 아이콘을 고르면 한쪽만 바뀐 채로 남는다. 모양은 각자 조립하고(줄 ↔ 탭) 무엇을
 * 그릴지는 여기 하나에서 온다. `NAV_ITEMS`가 그렇게 쓰이는 것과 같은 방식이다.
 *
 * <p>이름은 `TOUR_LABEL.entry`가 계속 갖는다 — 오버레이의 문구와 같은 파일이어야 갈리지 않는다.
 */
export const TOUR_ENTRY_ITEM = {
  label: TOUR_LABEL.entry,
  icon: Compass,
  /** 묻는 자리가 이 값을 찾아 가리킨다(FR-043a · `lib/tutorial/steps`). */
  tour: TOUR_ENTRY,
} as const;

/**
 * 그 항목이 담당하는 항목 밖 경로. **항목의 `href`만으로는 부족하다** —
 * 뉴스 항목은 `/news`이지만 토픽 레포트(`/topics/42`)도 뉴스 섹션이다(005 FR-017).
 *
 * 레포트는 주소만으로 열리는 것이 요구사항이라(002 관련 뉴스·006 검색이 그리로 들어온다)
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
 * 다시 정하는 문제이고, 001 FR-030을 고쳐야 한다.
 *
 * 완전 일치로 본다 — 접두사로 두면 모든 경로에서 내비가 사라진다.
 */
export function hidesGlobalNav(pathname: string): boolean {
  return pathname === "/";
}
