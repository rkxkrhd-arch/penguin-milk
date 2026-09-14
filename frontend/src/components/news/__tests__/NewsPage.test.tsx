import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 뉴스 페이지는 로그인을 요구하지 않는다 (T064 · 005 FR-018 · SC-008 · AU-06).
 *
 * ⚠️ **실제로 일어난 일을 단언한다**(`AGENTS.md §9`). "로그인 버튼이 안 보인다" 같은
 * 렌더 결과를 보면 가드를 지워도 통과한다. 호출된 경로 목록을 직접 본다.
 *
 * ⚠️ **가드의 조건이 좁아졌다(009).** 예전에는 "뉴스 페이지는 `/api/wallet`을 부르지 않는다"가
 * 무조건이었다. 009가 우측에 지갑 카드를 세우면서 **로그인 사용자는 정당하게 부른다.**
 * 지켜야 할 것은 여전히 하나다 — **아무것도 누르지 않은 비로그인 방문자에게 401을 유발하지
 * 않는다.** 가드를 지운 것이 아니라 조건을 명시한 것이다.
 */

vi.mock("next/navigation", () => ({
  usePathname: () => "/news",
  useRouter: () => ({ replace: () => {}, push: () => {} }),
}));

const routes = vi.hoisted(() => ({ map: new Map<string, unknown>(), called: [] as string[] }));
vi.mock("@/api/client", () => ({
  ApiError: class ApiError extends Error {},
  AUTH_REQUIRED_EVENT: "auth:required",
  api: {
    get: async (path: string) => {
      routes.called.push(path);
      if (!routes.map.has(path)) throw new Error(`404 ${path}`);
      return routes.map.get(path);
    },
  },
}));

// 캔버스 엔진은 jsdom에서 돌 이유가 없다 — 이 테스트가 보는 것은 네트워크 호출이다.
vi.mock("@/lib/globe/engine", () => ({ initGlobeEngine: () => {}, getEngine: () => null }));

import NewsPage from "@/app/news/page";
import { RAIL, useSideNavStore } from "@/lib/sidenav";

const GLOBE = {
  date: "2026-08-31",
  countries: [
    { code: "kr", name: "대한민국", viewOnly: false, topicCount: 0 },
    { code: "us", name: "미국", viewOnly: false, topicCount: 1 },
    { code: "cn", name: "중국", viewOnly: true, topicCount: 0 },
    { code: "jp", name: "일본", viewOnly: true, topicCount: 0 },
    { code: "de", name: "독일", viewOnly: true, topicCount: 0 },
  ],
};

/** 계약 `Headline` = `TopicCard` + 국가 + 기사 수. */
function headline(id: number, title: string, country: string, name: string, articleCount: number) {
  return {
    id,
    industry: "semiconductor",
    direction: "up",
    impact: "direct",
    title,
    fallback: false,
    summaryFirstLine: null,
    changePct: 1.2,
    sparkline: [1, 2, 3],
    keywords: [],
    country: { code: country, name, viewOnly: false },
    articleCount,
  };
}

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <NewsPage />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  routes.map.clear();
  routes.called.length = 0;
  routes.map.set("/api/news/globe", GLOBE);
  // 비로그인 방문자가 기본 상태다. `/api/auth/me`는 비로그인에게도 200을 준다(001 FR-028 ①).
  routes.map.set("/api/auth/me", { authenticated: false, nicknameConfirmed: false, user: null });
  // 부르면 나올 응답을 일부러 넣어 둔다 — 404로 실패해서 통과하는 가짜 초록불을 막는다.
  routes.map.set("/api/wallet", { totalAssetKrw: 10_240_000, positions: [] });
  // 레일 스토어는 모듈 싱글턴이라 앞 테스트의 펼침이 다음으로 샌다.
  useSideNavStore.setState({ open: false });
});

describe("뉴스 페이지 — 로그인 없이 본다", () => {
  it("★ 비로그인 방문자에게는 보호 API를 부르지 않는다 — auth:required가 뜰 일이 없다", async () => {
    renderPage();
    await waitFor(() => expect(routes.called).toContain("/api/news/globe"));
    // 인증 확인이 끝난 뒤에 본다. 곧바로 단언하면 "아직 안 부른 것"과 구분되지 않는다.
    await waitFor(() => expect(routes.called).toContain("/api/auth/me"));

    // 001 FR-007은 "필요할 때" 로그인 다이얼로그를 띄우라고 한다. 비로그인 방문자에게는
    // 필요한 순간이 없다 — 하나라도 부르면 아무것도 누르지 않은 사용자에게 뜬다.
    expect(routes.called).not.toContain("/api/wallet");
    expect(routes.called).not.toContain("/api/users/me");
    expect(routes.called.some((p) => p.startsWith("/api/users"))).toBe(false);
  });

  it("5개국이 모두 보인다 — 토픽 0건 국가도 사라지지 않는다 (FR-003)", async () => {
    renderPage();

    for (const name of ["대한민국", "미국", "중국", "일본", "독일"]) {
      expect(await screen.findByText(name)).toBeInTheDocument();
    }
  });

  /**
   * 005 FR-005는 cn·jp·de에 `열람 전용` 배지를 요구했지만 **009가 그 조항을 걷어냈다**
   * (2026-09-03 오너 결정). 배지가 다시 살아나면 이 테스트가 잡는다 — 지웠다는 사실 자체를
   * 단언하지 않으면, 지운 이유를 모르는 사람이 슬쩍 되살려도 아무도 모른다.
   */
  it("열람 전용 배지를 그리지 않는다 (005 FR-005)", async () => {
    renderPage();
    await screen.findByText("독일");

    expect(screen.queryByText("열람 전용")).toBeNull();
  });

  it("조회가 실패해도 로그인을 요구하지 않는다", async () => {
    routes.map.delete("/api/news/globe");
    renderPage();
    await waitFor(() => expect(routes.called).toContain("/api/news/globe"));

    expect(routes.called.some((p) => p.startsWith("/api/users") || p === "/api/wallet")).toBe(false);
  });
});

/**
 * 나라를 고르면 지구본과 패널만 남는다 (005 FR-031).
 *
 * ⚠️ **흐리게 하는 것이 아니라 자리까지 비우는 것이 결정이다**(2026-09-03). 그래서 단언도
 * "안 보인다"가 아니라 **"DOM에 없다"**로 한다. jsdom에는 Tailwind CSS가 없으므로 클래스만
 * 바꾸는 방식은 테스트로 확인할 수 없고, 확인되지 않는 규칙은 반년이면 깨진다.
 *
 * ⚠️ **국가 목록은 남아야 한다.** 지구본에 키보드 조작이 없어서 그 목록이 나라를 바꾸는 유일한
 * 키보드 경로다(005 FR-007 · 005 FR-007).
 */
describe("뉴스 페이지 — 나라를 고른 뒤 (005 FR-031)", () => {
  const GLOBE_WITH_CARDS = {
    ...GLOBE,
    industries: [{ industry: "semiconductor", count: 4, countries: ["us", "kr"] }],
  };

  beforeEach(() => {
    routes.map.set("/api/news/globe", GLOBE_WITH_CARDS);
  });

  it("고르기 전에는 요약 줄·좌측 카드·우측 카드가 모두 있다", async () => {
    renderPage();

    expect(await screen.findByText("관심도 높은 업종")).toBeInTheDocument();
    expect(await screen.findByText("모의 투자 시작하기")).toBeInTheDocument();
    expect(screen.getByText(/오늘 토픽/)).toBeInTheDocument();
  });

  it("★ 나라를 고르면 요약 줄·좌측 카드·우측 카드가 자리까지 사라진다", async () => {
    renderPage();
    await screen.findByText("관심도 높은 업종");

    await userEvent.click(screen.getByRole("button", { name: /미국/ }));

    // 흐려지는 것이 아니라 없어야 한다 — 남아 있으면 확대된 지구본과 겹친다.
    expect(screen.queryByText("관심도 높은 업종")).toBeNull();
    expect(screen.queryByText("모의 투자 시작하기")).toBeNull();
    expect(screen.queryByText(/오늘 토픽/)).toBeNull();
  });

  it("★ 국가 목록은 남는다 — 키보드로 나라를 바꾸는 유일한 길이다 (005 FR-007)", async () => {
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: /미국/ }));

    // 없애면 마우스 사용자는 지구본을 눌러 나라를 바꿀 수 있는데 키보드 사용자는 패널을
    // 닫아야만 바꿀 수 있는 비대칭이 생긴다.
    const germany = screen.getByRole("button", { name: /독일/ });
    await userEvent.click(germany);
    expect(screen.getByRole("button", { name: /독일/ })).toHaveAttribute("aria-pressed", "true");
  });

  it("패널을 닫으면 되돌아온다", async () => {
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: /미국/ }));
    expect(screen.queryByText("관심도 높은 업종")).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "닫기" }));

    expect(await screen.findByText("관심도 높은 업종")).toBeInTheDocument();
    expect(screen.getByText(/오늘 토픽/)).toBeInTheDocument();
  });
});

/**
 * 오늘 요약 줄의 건수 (`TodaySummaryRow` · 005 FR-022 · `S15P21E103-215`).
 *
 * <p>⚠️ **이 줄이 세는 규칙은 지구본과 같아야 한다.** 예전에는 `industries[].count`를 더했는데
 * 그것은 <b>접지 않은</b> 원래 토픽 수이고, 나라별 `topicCount`는 <b>업종당 1건으로 접은</b>
 * 수다. 둘을 섞으면 이 줄이 나라별 합의 두세 배를 말하게 되어, 지구본에서 나라를 하나씩 눌러
 * 더한 사용자에게는 숫자가 새어 나간 것으로 보인다.
 *
 * <p>목 데이터가 <b>일부러 두 값을 갈라 둔다</b> — 나라별 합은 1이고 업종별 합은 4다.
 * 같은 값으로 두면 어느 쪽을 더하든 통과해서 이 테스트가 아무것도 막지 못한다.
 */
describe("뉴스 페이지 — 오늘 요약 줄의 건수 (005 FR-022)", () => {
  beforeEach(() => {
    routes.map.set("/api/news/globe", {
      ...GLOBE, // 나라별 합 = 0+1+0+0+0 = 1
      industries: [{ industry: "semiconductor", count: 4, countries: ["us", "kr"] }],
    });
  });

  it("★ 나라별 토픽 수를 더한다 — 업종별 건수를 더하지 않는다", async () => {
    renderPage();

    const row = await screen.findByText(/오늘 토픽/);

    // `1건`이어야 한다. 업종별 합인 `4건`이면 지구본을 눌러 더한 값과 어긋난다.
    expect(row).toHaveTextContent("오늘 토픽 1건");
    expect(row).not.toHaveTextContent("오늘 토픽 4건");
  });

  /**
   * 짝이 되는 조항이다 — 업종 카드가 머리에 총계를 이면 이 줄과 다른 값이 나란히 선다
   * (FR-023). 막대 옆의 건수는 남으므로 업종별 규모는 그대로 읽힌다.
   */
  it("★ 관심도 높은 업종 카드는 머리에 총계를 두지 않는다 (FR-023)", async () => {
    renderPage();

    await screen.findByText("관심도 높은 업종");

    expect(screen.getByText("오늘")).toBeInTheDocument();
    expect(screen.queryByText("오늘 4건")).toBeNull();
  });
});

/**
 * 오늘의 헤드라인 (`TodayHeadlineCard` · 005 FR-037).
 *
 * ⚠️ **행마다 국가가 보이는지를 단언한다.** 이 목록은 국가를 넘나드는데 배지가 빠지면 읽는
 * 사람이 전부 국내 뉴스로 읽는다. 그리고 **기사 수가 보이는지**도 본다 — 그 수가 정렬의
 * 근거라, 없으면 왜 이 셋이 뽑혔는지 알 수 없어 순서가 자의적으로 보인다.
 */
describe("뉴스 페이지 — 오늘의 헤드라인 (FR-037)", () => {
  const HEADLINES = {
    date: "2026-08-31",
    items: [
      headline(7, "AI 칩 수요 급증", "us", "미국", 12),
      headline(3, "기준금리 동결", "kr", "대한민국", 8),
      headline(5, "독일 자동차 감산", "de", "독일", 5),
    ],
  };

  beforeEach(() => {
    routes.map.set("/api/news/headlines?limit=3", HEADLINES);
  });

  it("기사 수 상위 3건을 세운다", async () => {
    renderPage();

    expect(await screen.findByText("오늘의 헤드라인")).toBeInTheDocument();
    expect(screen.getByText("AI 칩 수요 급증")).toBeInTheDocument();
    expect(screen.getByText("기준금리 동결")).toBeInTheDocument();
    expect(screen.getByText("독일 자동차 감산")).toBeInTheDocument();
  });

  it("★ 행마다 국가가 보인다 — 국가를 넘나드는 목록이다", async () => {
    renderPage();
    await screen.findByText("오늘의 헤드라인");

    // 폴백 목록의 칩과 헤드라인의 배지가 둘 다 잡히므로 배지 쪽만 세지 않고 존재만 본다.
    for (const name of ["미국", "대한민국", "독일"]) {
      expect(screen.getAllByText(name).length).toBeGreaterThan(0);
    }
  });

  it("★ 기사 수가 보인다 — 이 수가 순서의 근거다", async () => {
    renderPage();
    await screen.findByText("오늘의 헤드라인");

    expect(screen.getByText("기사 12건")).toBeInTheDocument();
    expect(screen.getByText("기사 8건")).toBeInTheDocument();
  });

  it("제목을 누르면 토픽 레포트로 간다", async () => {
    renderPage();

    const link = await screen.findByRole("link", { name: /AI 칩 수요 급증/ });
    expect(link).toHaveAttribute("href", "/topics/7");
  });

  /**
   * 행은 세 줄이다(2026-09-11 오너 요청) — 배지 줄 · 제목 한 줄 · 숫자 줄. 렌더 결과만 보면
   * 다섯 가지가 다 있으니 통과라, 순서를 옛 모양으로 되돌려도 아무도 모른다. DOM 순서를
   * 그대로 읽어 단언한다(`CompanyCard.test`와 같은 방식).
   */
  it("★ 행은 국가 · 업종 · 방향 배지 → 제목 → 기사 수 순으로 선다", async () => {
    renderPage();

    const row = within(await screen.findByRole("link", { name: /AI 칩 수요 급증/ }));
    const inOrder = [
      row.getByText("미국"),
      row.getByText("반도체"),
      row.getByText("호재"),
      row.getByText("AI 칩 수요 급증"),
      row.getByText("기사 12건"),
    ];
    for (let i = 1; i < inOrder.length; i += 1) {
      expect(
        inOrder[i - 1].compareDocumentPosition(inOrder[i]) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    }
  });

  it("★ 제목은 한 줄이다 — 넘치면 말줄임표로 자른다", async () => {
    renderPage();

    const title = await screen.findByText("AI 칩 수요 급증");
    // jsdom은 레이아웃을 하지 않으므로 잘림 자체는 못 본다. 한 줄로 막는 클래스가 그 자리에
    // 있는지와, 두 줄로 접던 클래스가 되돌아오지 않았는지를 본다.
    expect(title).toHaveClass("truncate");
    expect(title).not.toHaveClass("line-clamp-2");
  });

  it("★ 줄 안에 링크가 하나뿐이다 — 업종 배지는 여기서 스크리너로 가지 않는다", async () => {
    renderPage();

    const link = await screen.findByRole("link", { name: /AI 칩 수요 급증/ });
    // 줄 전체가 링크라 안에 `<a>`가 또 있으면 앵커 중첩이다(AGENTS.md §8) — 하이드레이션이
    // 깨지고, 업종 배지를 누른 사람은 레포트와 스크리너 어디로 가는지 알 수 없게 된다.
    expect(within(link).getByText("반도체")).toBeInTheDocument();
    expect(within(link).queryAllByRole("link")).toHaveLength(0);
  });

  it("★ 지구본 응답을 기다리지 않는다 — 국가를 먼저 고를 필요가 없다", async () => {
    routes.map.delete("/api/news/globe");
    renderPage();

    // 지구본이 죽어도 헤드라인은 선다. 예전 구현은 지구본에서 나라를 고른 뒤에야 물었다.
    expect(await screen.findByText("AI 칩 수요 급증")).toBeInTheDocument();
  });

  /**
   * ⚠️ **순서는 결정이다**(2026-09-08 오너 결정 · 005 FR-030). 위 둘은 *오늘 무슨 말이
   * 오갔나*를 말하고 아래 둘은 *그것이 어디로 이어지나*를 말한다. 렌더 결과만 보면
   * 넷이 다 있으니 통과라, 순서를 바꿔도 아무도 모른다.
   */
  it("★ 좌측 카드 순서 — 헤드라인 · 키워드 · 관심 업종 · 거래 종목", async () => {
    routes.map.set("/api/news/globe", {
      ...GLOBE,
      industries: [{ industry: "semiconductor", count: 4, countries: ["us", "kr"] }],
    });
    routes.map.set("/api/keywords/trending?limit=5", [{ id: 1, term: "반도체" }]);
    routes.map.set("/api/news/overlaps", {
      date: "2026-08-31",
      items: [
        {
          company: { id: 1, code: "005930", name: "삼성전자", industry: "semiconductor", currency: "KRW" },
          changePct: 1.1,
          volumeRatio: 2.3,
          topicCount: 2,
        },
      ],
    });
    renderPage();

    await screen.findByText("거래가 활발한 종목");

    // 화면에 그려진 순서 그대로 읽어 기대 순서와 통째로 비교한다 — 한 장이라도 자리를
    // 옮기면 배열이 달라진다.
    const expected = ["오늘의 헤드라인", "급증 키워드", "관심도 높은 업종", "거래가 활발한 종목"];
    const rendered = screen
      .getAllByRole("heading", { level: 2 })
      .map((h) => h.textContent)
      .filter((t): t is string => t !== null && expected.includes(t));

    expect(rendered).toEqual(expected);
  });

  it("★ 토픽이 0건이면 카드를 통째로 숨긴다 — 빈 상자가 지구본을 밀어낸다 (FR-026)", async () => {
    routes.map.set("/api/news/headlines?limit=3", { date: "2026-08-31", items: [] });
    renderPage();

    await waitFor(() => expect(routes.called).toContain("/api/news/headlines?limit=3"));
    expect(screen.queryByText("오늘의 헤드라인")).toBeNull();
  });

  it("헤드라인 조회가 실패해도 지구본과 나머지 카드는 산다 (001 FR-029)", async () => {
    routes.map.delete("/api/news/headlines?limit=3");
    renderPage();

    await waitFor(() => expect(routes.called).toContain("/api/news/headlines?limit=3"));
    expect(screen.queryByText("오늘의 헤드라인")).toBeNull();
    expect(await screen.findByRole("button", { name: /미국/ })).toBeInTheDocument();
  });
});

/**
 * 위 가드의 반대편이다. 조건을 좁힌 가드는 **너무 좁혀도** 위험하다 —
 * "아무에게도 안 부른다"로 굳으면 009가 만든 기능이 조용히 사라져도 초록불이 켜진다.
 */
describe("뉴스 페이지 — 로그인 사용자 (001 FR-011)", () => {
  beforeEach(() => {
    routes.map.set("/api/auth/me", {
      authenticated: true,
      nicknameConfirmed: true,
      user: { id: 1, nickname: "펭귄" },
    });
    routes.map.set("/api/wallet", {
      totalAssetKrw: 10_240_000,
      cashKrw: 7_900_000,
      stockKrw: 2_340_000,
      pnlKrw: 240_000,
      pnlPct: 2.4,
      priceEffectKrw: 228_000,
      fxEffectKrw: 12_000,
      cashRatioPct: 77,
      fx: null,
      asOf: "2026-09-01T05:30:00Z",
      positions: [],
    });
  });

  it("★ 우측 열에 지갑이 선다 — 화면을 옮기지 않고 총 평가자산을 본다 (SC-001)", async () => {
    renderPage();

    const link = await screen.findByRole("link", { name: /총 평가자산/ });
    expect(link).toHaveTextContent("₩10,240,000");
    expect(routes.called).toContain("/api/wallet");
  });
});

/**
 * ★★ **레일을 펼쳐도 국가 목록이 그 밑으로 들어가지 않는다** (2026-09-14 오너 보고 ③).
 *
 * <p>이 목록은 `sm:` 이상에서 뷰포트에 `fixed`로 서므로 콘텐츠 영역의 여백을 물려받지 못하고,
 * 레일을 비켜설 거리를 스스로 적습니다. 레일이 접히고 펼쳐지게 되면서 그 폭이 둘이 되었는데
 * 여기가 64px을 계속 들고 있었고, **패널을 연 채로 레일을 펼치면 목록이 레일 밑으로 들어가
 * 보이지 않았습니다.**
 *
 * <p>⚠️ **패널이 열린 쪽이 실제로 보고된 자리입니다.** 닫힌 상태에서는 목록이
 * `sm:right-0 sm:mx-auto`로 가운데 정렬이라 레일에 조금 밀려도 덜 드러납니다. 두 갈래가 모두
 * 레일을 따라가야 하므로 둘 다 봅니다.
 */
describe("뉴스 페이지 — 국가 목록이 레일을 비켜선다 (2026-09-14)", () => {
  const list = () => document.querySelector('[data-tour="countries"]')!;

  it("★★ 패널이 열린 채로 레일을 펼치면 목록이 레일 밖으로 나온다", async () => {
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: /미국/ }));

    // 접힌 레일: 64px + 본문 여백 16px.
    expect(list().className).toContain(RAIL.closed.contentLeft);

    useSideNavStore.setState({ open: true });

    await waitFor(() => expect(list().className).toContain(RAIL.open.contentLeft));
    // 접힌 값이 남아 있으면 두 클래스가 함께 서서 뒤에 선언된 쪽이 이긴다.
    expect(list().className).not.toContain(RAIL.closed.contentLeft);
  });

  it("★★ 패널이 닫혀 있을 때도 따라간다 — 가운데 정렬의 왼쪽 경계가 레일이다", async () => {
    renderPage();
    await screen.findByRole("button", { name: /미국/ });

    expect(list().className).toContain(RAIL.closed.inset);

    useSideNavStore.setState({ open: true });

    await waitFor(() => expect(list().className).toContain(RAIL.open.inset));
    expect(list().className).not.toContain(RAIL.closed.inset);
  });
});

/**
 * ★ **브리핑 패널은 스크롤하되 막대를 그리지 않는다** (2026-09-14 오너 요청 · `screens.md §9`).
 *
 * <p>토픽이 많은 나라에서는 카드가 패널 높이를 넘으므로 **스크롤 자체는 남아야 합니다.**
 * 막대만 감추는 것이라, `overflow-y-auto`를 걷어 내는 방식으로 이 요청을 만족시킬 수 없습니다.
 * 둘을 함께 단언하는 이유가 그것입니다.
 *
 * <p>⚠️ 막대가 실제로 그려지는지는 jsdom이 재지 못합니다. 여기서 지키는 것은 **두 선언이 같은
 * 상자에 함께 있다**는 것뿐이고, 모양은 `globals.css`의 `scrollbar-hidden`이 갖습니다.
 */
describe("브리핑 패널 — 스크롤은 되고 막대는 없다 (2026-09-14)", () => {
  it("★ 패널 안의 스크롤 상자가 막대를 감춘다", async () => {
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: /미국/ }));

    const panel = await screen.findByRole("complementary", { name: /미국/ });
    const scroller = panel.querySelector(".overflow-y-auto");

    expect(scroller).not.toBeNull();
    expect(scroller!.className).toContain("scrollbar-hidden");
  });

  it("★ 그렇다고 스크롤을 없애지는 않는다 — 카드가 패널 높이를 넘는 나라가 있다", async () => {
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: /미국/ }));

    const panel = await screen.findByRole("complementary", { name: /미국/ });
    // `scrollbar-hidden`만 남기고 `overflow-y-auto`를 걷으면 카드가 패널 밖으로 흘러
    // 지구본이 밀려 올라간다 — 그 방식으로 만족시킬 수 없게 둘을 함께 본다.
    expect(panel.querySelector(".scrollbar-hidden.overflow-y-auto")).not.toBeNull();
  });
});
