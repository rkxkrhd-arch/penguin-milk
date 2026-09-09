import type { Route } from "next";

/**
 * 튜토리얼 단계 정의 (S15P21E103-168).
 *
 * **문구가 여기 모여 있다**(`AGENTS.md §3` — 사용자에게 보이는 문구는 상수다). 오버레이는
 * 그리기만 하고 무엇을 말하는지는 모른다. 문구를 컴포넌트에 흩으면 같은 단계를 두 곳에서
 * 고치게 된다.
 *
 * **가리킬 대상은 `data-tour` 속성으로 잡는다.** 클래스 이름으로 잡으면 스타일을 고칠 때마다
 * 조용히 끊긴다 — 끊겨도 화면은 멀쩡해 보이므로 아무도 모른다. `data-tour`는 이 파일 말고는
 * 쓰는 데가 없어서 지우려면 반드시 여기를 먼저 보게 된다.
 */

/**
 * 단계가 사는 화면.
 *
 * 정확한 주소가 아니라 **구역**이다 — 토픽 레포트와 종목 상세는 식별자가 매번 다르므로
 * `/topics/1`을 적어 둘 수 없다. `TOUR_AREA`가 판정 규칙을 갖는다.
 */
export type TourArea = "globe" | "topic" | "stock" | "ranking";

/**
 * 지금 있는 화면이 그 구역인가. `/stocks`(스크리너 목록)는 `stock`이 아니다 — 상세만이다.
 *
 * ⚠️ **`globe`는 `/news`다.** 2026-09-09까지 `/`였는데, 그 자리는 서비스를 소개하는
 * 랜딩(S12)이 갖고 지구본은 `/news`로 옮겨 갔다(010 FR-001). 여기를 고치지 않으면 첫 두
 * 단계가 **가리킬 것이 없는 화면에서** 열리고, 오버레이는 그 화면에 맞는 뒷 단계로 건너뛰어
 * 둘러보기가 3단계부터 시작한다.
 */
export const TOUR_AREA: Record<TourArea, (pathname: string) => boolean> = {
  globe: (p) => p === "/news",
  topic: (p) => p.startsWith("/topics/"),
  stock: (p) => p.startsWith("/stocks/"),
  ranking: (p) => p === "/ranking",
};

export interface TourStep {
  readonly area: TourArea;
  /** `data-tour` 값. 그 요소를 밝게 남기고 나머지를 덮는다. */
  readonly target: string;
  /**
   * 사용자가 이걸 하면 스스로 다음으로 넘어간다.
   *
   * **화면을 옮기는 것은 여기 적지 않는다** — 다음 단계의 `area`에 도착하면 오버레이가
   * 알아서 따라간다. 이 값은 **같은 화면 안에서** 일어나는 일에만 쓴다.
   */
  readonly waitFor?: "countrySelected";
  /**
   * 말풍선이 대상의 어느 쪽에 서나. 기본은 위다.
   *
   * **세로로 긴 대상에는 `right`를 준다.** 브리핑 패널은 화면 높이 전체라 위에 설 자리가
   * 없어 아래로 뒤집히고, 그러면 구석에 처박힌다. `right`는 자리가 없으면 왼쪽으로 뒤집으므로
   * 패널 옆에 나란히 선다(`placeTooltip`).
   */
  readonly placement?: "top" | "right";
  /**
   * 이 단계에서 화면 스크롤을 잠그나.
   *
   * **종목 상세처럼 긴 화면에서만 켠다.** 스포트라이트는 한 곳을 가리키는데 그 뒤로 화면이
   * 흘러가면 상자가 따라 움직여 어디를 보라는 것인지 흐려진다. 잠그면 "건너뛰기·다음·Escape"
   * 셋만 화면을 바꾼다.
   *
   * **앞 단계에서는 켜지 않는다.** 브리핑 패널은 토픽이 넘치면 자기 안에서 굴러가야 하고,
   * 잠그면 "카드를 눌러 열어 보세요"라고 해 놓고 카드를 못 보게 하는 셈이다.
   */
  readonly lockScroll?: boolean;
  /**
   * 주 대상을 못 찾았을 때 대신 가리킬 것.
   *
   * 랭킹의 "내 순위" 줄은 로그인해야 생긴다. 비로그인 방문자에게는 그 줄이 없으므로 표 전체를
   * 가리킨다 — 없다고 아무것도 안 가리키면 마지막 단계가 빈 화면을 덮는다.
   */
  readonly fallback?: string;
  /**
   * "다음"이 데려갈 곳. 스포트라이트 안에 링크가 없는 단계에만 쓴다.
   *
   * 주문 패널에는 랭킹으로 가는 링크가 없다 — 사는 곳과 순위를 보는 곳은 원래 이어져 있지
   * 않다. 그 한 걸음만 투어가 놓아 준다.
   */
  readonly nextHref?: Route;
  readonly title: string;
  readonly body: string;
}

/**
 * 다섯 단계 — 화면끼리 이미 이어진 길을 그대로 따라간다.
 *
 * 지구본에서 나라 → 브리핑에서 토픽 → 레포트에서 영향 종목 → 종목 상세의 정보 위계 →
 * 주문. 억지로 만든 순서가 아니라 브리핑 패널·영향 종목 칩·주문 패널이 서로를 가리키고
 * 있는 실제 동선이다.
 *
 * **투어가 사용자를 끌고 다니지 않는다. 사용자를 따라간다.** 다음 단계의 화면에 도착하면
 * 그 단계로 넘어가고, 도중에 딴 데로 가면 조용히 비켜선다 — 튜토리얼이 길을 막으면
 * 화면 안내가 아니라 통행세가 된다.
 */
export const TOUR_STEPS: readonly TourStep[] = [
  {
    area: "globe",
    target: "countries",
    waitFor: "countrySelected",
    title: "나라부터 골라 보세요",
    body: "지구본을 돌려도 되고, 아래 목록에서 눌러도 돼요.",
  },
  {
    area: "globe",
    target: "briefing",
    placement: "right",
    title: "오늘은 이런 이슈가 있어요",
    body: "업종과 호재·악재가 함께 붙어 있어요. 카드를 눌러 자세히 보세요.",
  },
  {
    area: "topic",
    target: "affected",
    title: "영향을 받는 종목이에요",
    body: "이 이슈가 어느 종목에 닿는지 모아 뒀어요. 하나를 눌러 상세로 가 보세요.",
  },
  {
    area: "stock",
    target: "metrics",
    lockScroll: true,
    title: "이제 숫자도 같이 봐요",
    body: "뉴스와 차트로 흐름을 봤다면, PER·부채비율 같은 지표도 함께 봐요. 옆의 ⓘ가 읽는 법을 알려 줘요.",
  },
  {
    area: "stock",
    target: "order",
    // 주문 패널도 세로로 긴 우측 요소다 — 위에 설 자리가 없어 내용이 들어오는 동안
    // 위아래를 오간다(브리핑 패널과 같은 사정).
    placement: "right",
    lockScroll: true,
    // 좁은 폭에서는 우측 패널이 없고 하단 바가 주문을 맡는다(`MobileOrderBar`).
    fallback: "order-mobile",
    nextHref: "/ranking",
    title: "여기서 사고팔아요",
    body: "무엇을 보고 정했는지가 주문에 함께 남아요 — 뉴스·차트·거래량·재무 넷이에요.",
  },
  {
    area: "ranking",
    target: "my-rank",
    fallback: "ranking",
    title: "수익률만으로 줄 세우지 않아요",
    body: "넷 중 몇 개를 봤는지가 확인율이에요. 자산이 같으면 확인율이 높은 쪽이 위로 올라가요.",
  },
] as const;

/**
 * 진행 표시의 오른쪽 — `1 / 5`의 5.
 *
 * **정의된 단계 수에서 뽑는다.** 5를 상수로 박아 두면 단계를 하나씩 붙이는 동안 `1 / 5`인데
 * 버튼은 "시작하기"인 상태가 나온다. 세는 것과 도는 것이 같은 배열을 봐야 어긋나지 않는다.
 */
export const TOUR_TOTAL = TOUR_STEPS.length;

export const TOUR_LABEL = {
  /**
   * 다시 여는 두 입구가 읽는 말 — 뉴스 우측 열의 동그라미와 계정 메뉴 항목이다(FR-043).
   *
   * **두 곳이 각자 적어 두면 갈린다.** 우측 열의 동그라미는 아이콘만 두고 이름을
   * `sr-only`와 툴팁으로 주므로 **한 입구 안에서도 같은 말이 두 번** 쓰인다 — 세 자리가
   * 어긋나면 보조 기술이 읽는 이름과 눈에 보이는 말이 달라진다.
   */
  entry: "화면 안내",
  next: "다음",
  done: "시작하기",
  skip: "건너뛰기",
} as const;
