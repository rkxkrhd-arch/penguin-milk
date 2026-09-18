import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

// next/navigation은 라우터 컨텍스트를 요구한다. 이 화면이 쓰는 것은 링크뿐이라 Link만 통과시킨다.
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const routes = vi.hoisted(() => ({ map: new Map<string, unknown>(), called: [] as string[] }));
vi.mock("@/api/client", () => ({
  ApiError: class ApiError extends Error {},
  api: {
    get: async (path: string) => {
      routes.called.push(path);
      if (!routes.map.has(path)) throw new Error(`404 ${path}`);
      return routes.map.get(path);
    },
  },
}));

import { SearchScreen } from "../SearchScreen";

function result(overrides: Record<string, unknown> = {}) {
  return {
    q: "반도체",
    total: 1,
    matchedKeywords: [{ id: 1, term: "반도체" }],
    relatedKeywords: [],
    company: null,
    items: [
      {
        id: 10,
        date: "2026-08-30",
        country: { code: "kr", name: "대한민국", viewOnly: false },
        industry: "semiconductor",
        title: "반도체 수출 회복세",
        direction: "up",
        impact: "direct",
        keywords: [{ id: 1, term: "반도체" }],
        articleHighlight: null,
      },
    ],
    daily: [],
    // 계약이 필수로 두었다. daily가 비어 있어도 서버는 창을 보낸다 — 창은 검색어와 무관하다
    dailyWindow: { from: "2026-06-01", to: "2026-08-29" },
    suggestions: [],
    page: 0,
    hasMore: false,
    ...overrides,
  };
}

function renderScreen(
  initialQuery = "",
  initialCompanyId: number | null = null,
  initialAsOf: string | null = null,
) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <SearchScreen
        initialQuery={initialQuery}
        initialCompanyId={initialCompanyId}
        initialAsOf={initialAsOf}
      />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  routes.map.clear();
  routes.called.length = 0;
});

describe("검색 화면 (006 US1)", () => {
  /**
   * 타이핑하는 동안 부르지 않는다(FR-001). 매 글자마다 사전을 훑는 쿼리가 나가면
   * 0.3초 예산(FR-012)과 무관하게 서버가 감당하지 못한다.
   */
  it("입력 중에는 검색하지 않고 제출해야 부른다", async () => {
    routes.map.set("/api/search?q=%EB%B0%98%EB%8F%84%EC%B2%B4&page=0", result());
    renderScreen();

    await userEvent.type(screen.getByLabelText("검색어"), "반도체");
    expect(routes.called).toHaveLength(0);

    await userEvent.click(screen.getByRole("button", { name: "검색" }));
    await waitFor(() => expect(routes.called).toHaveLength(1));
  });

  it("`?q=`로 열리면 그 키워드로 검색된 상태다 (FR-014)", async () => {
    routes.map.set("/api/search?q=%EA%B8%88%EB%A6%AC&page=0", result({ q: "금리" }));
    renderScreen("금리");

    await waitFor(() => expect(routes.called).toContain("/api/search?q=%EA%B8%88%EB%A6%AC&page=0"));
  });

  it("2자 미만이면 안내가 뜨고 검색 버튼이 잠긴다", async () => {
    renderScreen();

    await userEvent.type(screen.getByLabelText("검색어"), "반");

    expect(screen.getByText("2자 이상 입력하세요")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "검색" })).toBeDisabled();
    expect(routes.called).toHaveLength(0);
  });

  it("결과 행에 날짜·국가·업종·제목·방향·키워드가 보인다 (FR-003)", async () => {
    routes.map.set("/api/search?q=%EB%B0%98%EB%8F%84%EC%B2%B4&page=0", result());
    renderScreen("반도체");

    const row = await screen.findByTestId("result-row");
    expect(row).toHaveTextContent("2026-08-30");
    expect(row).toHaveTextContent("대한민국");
    expect(row).toHaveTextContent("반도체 수출 회복세");
    expect(row).toHaveTextContent("긍정");
    // 내부 enum이 아니라 사람이 읽는 말이어야 한다
    expect(row).toHaveTextContent("반도체");
    expect(row.textContent).not.toMatch(/semiconductor/);
    expect(row).toHaveAttribute("href", "/topics/10");
  });

  it("건수가 보인다", async () => {
    routes.map.set("/api/search?q=%EB%B0%98%EB%8F%84%EC%B2%B4&page=0", result({ total: 14 }));
    renderScreen("반도체");

    expect(await screen.findByText("14")).toBeInTheDocument();
  });

  /** 매칭 칩을 누르면 그 키워드 단독으로 재검색된다(FR-004). */
  it("매칭 칩 클릭 → 그 키워드로 재검색", async () => {
    routes.map.set("/api/search?q=%EB%B0%98%EB%8F%84&page=0", result({ q: "반도" }));
    routes.map.set("/api/search?q=%EB%B0%98%EB%8F%84%EC%B2%B4&page=0", result());
    renderScreen("반도");

    // US2가 업종 필터를 붙이면서 `반도체` 버튼이 둘이 됐다 — 매칭 줄 안에서 고른다
    await userEvent.click(chipIn(await screen.findByRole("group", { name: "매칭 키워드" }), "반도체"));

    await waitFor(() =>
      expect(routes.called).toContain("/api/search?q=%EB%B0%98%EB%8F%84%EC%B2%B4&page=0"),
    );
  });

  /** 공출현이 3개 미만이면 서버가 빈 배열을 준다 — 화면은 줄 자체를 숨긴다(FR-015). */
  it("공출현이 비면 `함께 언급된` 줄이 없다", async () => {
    routes.map.set("/api/search?q=%EB%B0%98%EB%8F%84%EC%B2%B4&page=0", result());
    renderScreen("반도체");

    await screen.findByTestId("result-row");
    expect(screen.queryByText("함께 언급된:")).toBeNull();
  });

  it("종목 별칭이면 바로가기 행이 맨 위에 (FR-016)", async () => {
    routes.map.set(
      "/api/search?q=%EC%97%94%EB%B9%84%EB%94%94%EC%95%84&page=0",
      result({
        company: {
          company: { id: 7, market: "US", code: "NVDA", name: "엔비디아", industry: "semiconductor", currency: "USD" },
          price: 180.5,
          priceKrw: 249090,
          changePct: 2.4,
        },
      }),
    );
    renderScreen("엔비디아");

    const shortcut = await screen.findByTestId("company-shortcut");
    expect(shortcut).toHaveTextContent("엔비디아");
    expect(shortcut).toHaveTextContent("₩249,090");
    expect(shortcut).toHaveAttribute("href", "/stocks?company=7");
  });

  /** 환율 성공값이 한 번도 없으면 `priceKrw`가 null이다(001 FR-019) — 원화 자리를 비운다. */
  it("priceKrw가 null이면 원화를 표시하지 않는다", async () => {
    routes.map.set(
      "/api/search?q=%EC%97%94%EB%B9%84%EB%94%94%EC%95%84&page=0",
      result({
        company: {
          company: { id: 7, market: "US", code: "NVDA", name: "엔비디아", industry: "semiconductor", currency: "USD" },
          price: 180.5,
          priceKrw: null,
          changePct: 2.4,
        },
      }),
    );
    renderScreen("엔비디아");

    const shortcut = await screen.findByTestId("company-shortcut");
    expect(shortcut.textContent).not.toMatch(/₩/);
  });

  /** FR-010 — 서버가 hasMore를 주는데 쓸 방법이 없으면 21번째부터 닿을 길이 없다. */
  it("hasMore면 `더 보기`로 다음 페이지를 누적한다", async () => {
    routes.map.set(
      "/api/search?q=%EB%B0%98%EB%8F%84%EC%B2%B4&page=0",
      result({ total: 21, hasMore: true }),
    );
    routes.map.set(
      "/api/search?q=%EB%B0%98%EB%8F%84%EC%B2%B4&page=1",
      result({
        total: 21,
        page: 1,
        hasMore: false,
        items: [{ ...result().items[0], id: 11, title: "AI 칩 수요 급증" }],
      }),
    );
    renderScreen("반도체");

    await userEvent.click(await screen.findByRole("button", { name: "더 보기" }));

    // 이전 페이지가 사라지지 않고 **누적**된다
    await waitFor(() => expect(screen.getAllByTestId("result-row")).toHaveLength(2));
    expect(screen.queryByRole("button", { name: "더 보기" })).toBeNull();
  });

  it("hasMore가 false면 `더 보기`가 없다", async () => {
    routes.map.set("/api/search?q=%EB%B0%98%EB%8F%84%EC%B2%B4&page=0", result());
    renderScreen("반도체");

    await screen.findByTestId("result-row");
    expect(screen.queryByRole("button", { name: "더 보기" })).toBeNull();
  });

  it("검색어가 바뀌면 페이지가 처음부터다", async () => {
    routes.map.set("/api/search?q=%EB%B0%98%EB%8F%84%EC%B2%B4&page=0", result({ hasMore: true }));
    routes.map.set("/api/search?q=%EA%B8%88%EB%A6%AC&page=0", result({ q: "금리" }));
    renderScreen("반도체");

    await userEvent.click(chipIn(await screen.findByRole("group", { name: "매칭 키워드" }), "반도체"));
    await waitFor(() => expect(routes.called).toContain("/api/search?q=%EB%B0%98%EB%8F%84%EC%B2%B4&page=0"));
    // 새 검색어는 page=1이 아니라 page=0으로 시작한다
    expect(routes.called.filter((p) => p.includes("page=1"))).toHaveLength(0);
  });

  it("0건이면 `검색 결과가 없습니다`", async () => {
    routes.map.set(
      "/api/search?q=%EB%B8%94%EB%A1%9D%EC%B2%B4%EC%9D%B8&page=0",
      result({ q: "블록체인", total: 0, matchedKeywords: [], items: [] }),
    );
    renderScreen("블록체인");

    expect(await screen.findByText("검색 결과가 없습니다")).toBeInTheDocument();
  });

  /** 범위 안내는 결과가 있든 없든 항상 보인다(FR-008). "왜 안 나오지"의 답이 대개 이것이다. */
  it("검색 범위 안내가 항상 보인다", async () => {
    routes.map.set("/api/search?q=%EB%B0%98%EB%8F%84%EC%B2%B4&page=0", result());
    renderScreen("반도체");

    expect(await screen.findByText("최근 3개월 이후 뉴스에서 찾습니다")).toBeInTheDocument();
  });

  /**
   * 조회 실패는 <b>결과 영역만</b> 바꾼다(001 FR-029). 화면 전체를 에러로 덮으면 검색창까지
   * 사라져 사용자가 다시 시도할 방법을 잃는다.
   */
  it("조회 실패해도 검색창은 남는다", async () => {
    renderScreen("반도체"); // routes에 없으므로 실패

    await waitFor(() => expect(screen.getByLabelText("검색어")).toBeInTheDocument());
    expect(screen.getByRole("button", { name: "검색" })).toBeInTheDocument();
  });
});

/** 필터 줄 안에서 칩을 고른다 — 라벨이 매칭 키워드 칩과 겹칠 수 있다(`반도체`). */
function chipIn(group: HTMLElement, label: string): HTMLButtonElement {
  const chip = Array.from(group.querySelectorAll("button")).find((b) => b.textContent === label);
  if (!chip) throw new Error(`${group.getAttribute("aria-label")} 줄에 \`${label}\` 칩이 없다`);
  return chip as HTMLButtonElement;
}

/** T026 — 필터(FR-005·FR-014). 서버 쪽 검증은 `SearchFilterIT`가 본다. */
describe("검색 필터 (006 US2)", () => {
  const BASE = "/api/search?q=%EB%B0%98%EB%8F%84%EC%B2%B4";

  it("기간·국가·업종 세 줄이 보인다", async () => {
    routes.map.set(`${BASE}&page=0`, result());
    renderScreen("반도체");

    await screen.findByTestId("search-filters");
    expect(screen.getByRole("group", { name: "기간" })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "국가" })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "업종" })).toBeInTheDocument();
  });

  /** 기본은 전체다(FR-005) — 세 줄의 `전체`가 눌린 상태로 시작한다. */
  it("기본값은 전체다", async () => {
    routes.map.set(`${BASE}&page=0`, result());
    renderScreen("반도체");

    await screen.findByTestId("search-filters");
    for (const label of ["기간", "국가", "업종"]) {
      expect(chipIn(screen.getByRole("group", { name: label }), "전체"))
        .toHaveAttribute("aria-pressed", "true");
    }
    // 기본값은 쿼리에 실리지 않는다
    expect(routes.called).toEqual([`${BASE}&page=0`]);
  });

  it("기간 칩을 누르면 그 기간으로 다시 조회한다", async () => {
    routes.map.set(`${BASE}&page=0`, result());
    routes.map.set(`${BASE}&period=1w&page=0`, result({ total: 3 }));
    renderScreen("반도체");

    await userEvent.click(await screen.findByRole("button", { name: "1주" }));

    await waitFor(() => expect(routes.called).toContain(`${BASE}&period=1w&page=0`));
  });

  it("국가 칩을 누르면 그 국가로 다시 조회한다", async () => {
    routes.map.set(`${BASE}&page=0`, result());
    routes.map.set(`${BASE}&country=kr&page=0`, result({ total: 2 }));
    renderScreen("반도체");

    await userEvent.click(await screen.findByRole("button", { name: "대한민국" }));

    await waitFor(() => expect(routes.called).toContain(`${BASE}&country=kr&page=0`));
  });

  it("업종 칩은 내부 코드가 아니라 한글로 보인다", async () => {
    routes.map.set(`${BASE}&page=0`, result());
    routes.map.set(`${BASE}&industry=semiconductor&page=0`, result({ total: 6 }));
    renderScreen("반도체");

    const group = await screen.findByRole("group", { name: "업종" });
    expect(group.textContent).not.toMatch(/semiconductor/);

    // 이름으로 찾으면 매칭 키워드 칩(`반도체`)과 겹친다 — 업종 줄 안에서 고른다
    await userEvent.click(chipIn(group, "반도체"));
    await waitFor(() => expect(routes.called).toContain(`${BASE}&industry=semiconductor&page=0`));
  });

  /** 건수가 필터 뒤 값으로 갱신돼야 한다 — 안 그러면 목록과 `N건`이 어긋난다. */
  it("필터를 걸면 건수가 갱신된다", async () => {
    routes.map.set(`${BASE}&page=0`, result({ total: 14 }));
    routes.map.set(`${BASE}&country=us&page=0`, result({ total: 5 }));
    renderScreen("반도체");

    expect(await screen.findByText("14")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "미국" }));

    expect(await screen.findByText("5")).toBeInTheDocument();
  });

  /**
   * 필터를 되돌릴 수 있어야 한다 — `전체`를 누르면 파라미터가 <b>빠진</b> 첫 쿼리로 돌아간다.
   * 빈 값(`country=`)으로 보내면 서버가 계약 enum에 없는 값으로 400을 낸다.
   */
  it("`전체`를 누르면 필터가 빠진 쿼리로 돌아간다", async () => {
    routes.map.set(`${BASE}&page=0`, result());
    routes.map.set(`${BASE}&country=kr&page=0`, result({ total: 2 }));
    renderScreen("반도체");

    await userEvent.click(await screen.findByRole("button", { name: "대한민국" }));
    await waitFor(() => expect(routes.called).toContain(`${BASE}&country=kr&page=0`));

    await userEvent.click(chipIn(screen.getByRole("group", { name: "국가" }), "전체"));

    await waitFor(() =>
      expect(routes.called.filter((p) => p === `${BASE}&page=0`).length).toBeGreaterThan(0),
    );
    expect(routes.called.some((p) => p.includes("country="))).toBe(true);
    expect(routes.called.some((p) => p.includes("country=&"))).toBe(false);
  });

  /**
   * <b>0건의 두 가지를 가른다</b>(FR-009). 필터 때문에 0건이면 다른 키워드가 아니라
   * 필터 해제를 안내한다 — 걷어내면 결과가 있으니까.
   */
  it("필터 때문에 0건이면 필터 해제를 안내한다", async () => {
    routes.map.set(`${BASE}&page=0`, result({ total: 14 }));
    routes.map.set(`${BASE}&country=de&page=0`, result({ total: 0, items: [] }));
    renderScreen("반도체");

    await screen.findByTestId("result-row");
    await userEvent.click(screen.getByRole("button", { name: "독일" }));

    expect(await screen.findByTestId("no-result-filters")).toBeInTheDocument();
    expect(screen.queryByText("요즘 많이 언급된:")).toBeNull();
  });

  it("`필터 모두 해제`를 누르면 필터 없는 쿼리로 돌아간다", async () => {
    routes.map.set(`${BASE}&page=0`, result({ total: 14 }));
    routes.map.set(`${BASE}&country=de&page=0`, result({ total: 0, items: [] }));
    renderScreen("반도체");

    await screen.findByTestId("result-row");
    await userEvent.click(screen.getByRole("button", { name: "독일" }));
    await screen.findByTestId("no-result-filters");

    await userEvent.click(screen.getByRole("button", { name: "필터 모두 해제" }));

    await waitFor(() => expect(screen.getByTestId("result-row")).toBeInTheDocument());
  });

  /** 필터가 없는 0건은 제안 쪽이다 — 해제할 필터가 없으므로 안내가 달라야 한다. */
  it("필터가 없는 0건은 `검색 결과가 없습니다`", async () => {
    routes.map.set(
      "/api/search?q=%EB%B8%94%EB%A1%9D%EC%B2%B4%EC%9D%B8&page=0",
      result({ q: "블록체인", total: 0, matchedKeywords: [], items: [] }),
    );
    renderScreen("블록체인");

    expect(await screen.findByText("검색 결과가 없습니다")).toBeInTheDocument();
    expect(screen.queryByTestId("no-result-filters")).toBeNull();
  });

  /**
   * US4(`S15P21E103-127`) — 빈 화면은 초보자를 떠나게 한다. **제안 한 줄이 재검색으로
   * 이어진다.** SC-004는 0건 화면의 100%에 제안 또는 필터 해제 안내를 요구한다.
   */
  it("사전에 없는 검색어면 급증 키워드를 제안한다", async () => {
    routes.map.set(
      "/api/search?q=%EB%B8%94%EB%A1%9D%EC%B2%B4%EC%9D%B8&page=0",
      result({
        q: "블록체인",
        total: 0,
        matchedKeywords: [],
        items: [],
        suggestions: [
          { id: 12, term: "관세" },
          { id: 11, term: "실적" },
          { id: 3, term: "환율" },
        ],
      }),
    );
    renderScreen("블록체인");

    expect(await screen.findByText("요즘 많이 언급된:")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "관세" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "실적" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "환율" })).toBeInTheDocument();
  });

  /** 제안은 **클릭해야** 재검색이다 — 조용히 결과에 섞으면 정밀도가 무너진다. */
  it("제안 칩을 누르면 그 키워드로 다시 검색한다", async () => {
    const unknown = "/api/search?q=%EB%B8%94%EB%A1%9D%EC%B2%B4%EC%9D%B8";
    const tariff = "/api/search?q=%EA%B4%80%EC%84%B8";
    routes.map.set(`${unknown}&page=0`, result({
      q: "블록체인",
      total: 0,
      matchedKeywords: [],
      items: [],
      suggestions: [{ id: 12, term: "관세" }],
    }));
    routes.map.set(`${tariff}&page=0`, result({ q: "관세", total: 2 }));
    renderScreen("블록체인");

    await userEvent.click(await screen.findByRole("button", { name: "관세" }));

    await waitFor(() => expect(routes.called).toContain(`${tariff}&page=0`));
    expect(await screen.findByTestId("result-row")).toBeInTheDocument();
  });

  /** 범위 안내는 결과가 있든 없든 항상 보인다(FR-008) — "왜 안 나오지"의 답이 대부분 이것이다. */
  it("0건에도 검색 범위 안내가 남는다", async () => {
    routes.map.set(
      "/api/search?q=%EB%B8%94%EB%A1%9D%EC%B2%B4%EC%9D%B8&page=0",
      result({ q: "블록체인", total: 0, matchedKeywords: [], items: [], suggestions: [] }),
    );
    renderScreen("블록체인");

    await screen.findByText("검색 결과가 없습니다");
    expect(screen.getByText("최근 3개월 이후 뉴스에서 찾습니다")).toBeInTheDocument();
  });

  // ── 기준 시점 (006 FR-017 · 009 FR-053) ──

  /**
   * 과거 모의투자 세션에서 키워드 칩을 눌러 들어오면 <b>그 시점이 요청에 실린다.</b>
   * 이것이 빠지면 2020년 주차를 보던 사람에게 2026년 기사가 먼저 뜬다.
   */
  it("`?asOf=`로 열리면 그 기준 시점으로 검색된다", async () => {
    routes.map.set(`${BASE}&asOf=2020-06-20&page=0`, result({ total: 2 }));
    renderScreen("반도체", null, "2020-06-20");

    await waitFor(() =>
      expect(routes.called).toContain(`${BASE}&asOf=2020-06-20&page=0`));
  });

  /**
   * <b>안내가 거짓이 되면 안 된다</b>(FR-008). 화면이 2020년 기사를 보여 주면서 최근 3개월에서
   * 찾는다고 적혀 있으면 사용자는 결과를 믿지 못한다.
   */
  it("기준 시점이 걸리면 범위 안내가 그것을 말한다", async () => {
    routes.map.set(`${BASE}&asOf=2020-06-20&page=0`, result());
    renderScreen("반도체", null, "2020-06-20");

    expect(await screen.findByTestId("search-scope"))
      .toHaveTextContent("2020-06-20 이전 뉴스에서 찾습니다");
    expect(screen.queryByText("최근 3개월 이후 뉴스에서 찾습니다")).not.toBeInTheDocument();
  });

  it("기간 칩을 고르면 안내가 기준과 범위를 함께 말한다", async () => {
    routes.map.set(`${BASE}&asOf=2020-06-20&page=0`, result());
    routes.map.set(`${BASE}&period=1m&asOf=2020-06-20&page=0`, result());
    renderScreen("반도체", null, "2020-06-20");

    await screen.findByTestId("search-scope");
    await userEvent.click(screen.getByRole("button", { name: "1개월" }));

    await waitFor(() =>
      expect(screen.getByTestId("search-scope"))
        .toHaveTextContent("2020-06-20 기준 1개월 이내 뉴스에서 찾습니다"));
  });

  /**
   * ★ <b>전체 해제가 기준 시점을 지우면 안 된다.</b> 지우면 해제 버튼 하나로 세션 밖 기사가
   * 들어오고, 그것이 이 기능이 막으려던 바로 그 장면이다.
   */
  it("필터를 전체 해제해도 기준 시점은 남는다", async () => {
    routes.map.set(`${BASE}&asOf=2020-06-20&page=0`, result());
    routes.map.set(
      `${BASE}&period=1w&asOf=2020-06-20&page=0`,
      result({ total: 0, items: [], suggestions: [] }),
    );
    renderScreen("반도체", null, "2020-06-20");

    await screen.findByTestId("search-scope");
    await userEvent.click(screen.getByRole("button", { name: "1주" }));

    // 0건이라 필터 해제 안내가 뜬다 — 그것을 누르면 기준 시점까지 사라지던 자리다
    const clear = await screen.findByRole("button", { name: "필터 모두 해제" });
    await userEvent.click(clear);

    await waitFor(() =>
      expect(screen.getByTestId("search-scope"))
        .toHaveTextContent("2020-06-20 이전 뉴스에서 찾습니다"));
    expect(routes.called).not.toContain(`${BASE}&page=0`);
  });

  // ── 종목 스코프 (FR-014) ──

  it("`?companyId=`로 열리면 그 스코프로 검색된다", async () => {
    routes.map.set(`${BASE}&companyId=7&page=0`, result({ total: 3 }));
    renderScreen("반도체", 7);

    await waitFor(() => expect(routes.called).toContain(`${BASE}&companyId=7&page=0`));
    expect(screen.getByTestId("company-scope")).toBeInTheDocument();
  });

  /**
   * <b>해제할 수 있어야 진입이 안전하다.</b> 002 종목 상세에서 들어오면 그 종목 관련 뉴스만
   * 보이는데, 푸는 방법이 없으면 "이 키워드에 뉴스가 이것뿐"으로 잘못 읽는다.
   */
  it("종목 스코프를 해제하면 전체에서 다시 찾는다", async () => {
    routes.map.set(`${BASE}&companyId=7&page=0`, result({ total: 3 }));
    routes.map.set(`${BASE}&page=0`, result({ total: 14 }));
    renderScreen("반도체", 7);

    await screen.findByTestId("company-scope");
    await userEvent.click(screen.getByRole("button", { name: "전체 뉴스에서 보기" }));

    await waitFor(() => expect(routes.called).toContain(`${BASE}&page=0`));
    expect(screen.queryByTestId("company-scope")).toBeNull();
  });

  it("스코프가 없으면 배너도 없다", async () => {
    routes.map.set(`${BASE}&page=0`, result());
    renderScreen("반도체");

    await screen.findByTestId("result-row");
    expect(screen.queryByTestId("company-scope")).toBeNull();
  });
});

/** T030 — 추이 그래프 배선(FR-007). 막대 자체는 `TrendBars.test.tsx`가 본다. */
describe("추이 그래프 배선 (006 US3)", () => {
  const BASE = "/api/search?q=%EB%B0%98%EB%8F%84%EC%B2%B4";
  const DAILY = [
    { date: "2026-06-01", count: 2, spike: false },
    { date: "2026-06-02", count: 9, spike: true },
  ];

  /**
   * 창을 데이터 범위에 딱 맞춘다. 이 describe가 보는 것은 <b>배선</b>이고(그래프가 보이는지,
   * 막대를 누르면 날짜가 걸리는지) 축의 폭은 {@code TrendBars.test.tsx}가 따로 본다. 창을 넓게
   * 두면 빈 칸이 섞여 막대 수를 세는 기존 단언이 흔들린다.
   */
  const DAILY_WINDOW = { from: "2026-06-01", to: "2026-06-02" };

  it("추이가 있으면 그래프가 보인다", async () => {
    routes.map.set(`${BASE}&page=0`, result({ daily: DAILY, dailyWindow: DAILY_WINDOW }));
    renderScreen("반도체");

    expect(await screen.findByTestId("trend-bars")).toBeInTheDocument();
    expect(screen.getAllByTestId("trend-bar")).toHaveLength(2);
  });

  it("추이가 비면 그래프 자리가 없다", async () => {
    routes.map.set(`${BASE}&page=0`, result());
    renderScreen("반도체");

    await screen.findByTestId("result-row");
    expect(screen.queryByTestId("trend-bars")).toBeNull();
  });

  /** 막대 클릭이 `date`로 재조회를 일으켜야 한다 — 안 그러면 그림만 있고 동작이 없다. */
  it("막대를 누르면 그 하루로 다시 조회한다", async () => {
    routes.map.set(`${BASE}&page=0`, result({ daily: DAILY, dailyWindow: DAILY_WINDOW }));
    routes.map.set(`${BASE}&date=2026-06-02&page=0`, result({ daily: DAILY, dailyWindow: DAILY_WINDOW, total: 3 }));
    renderScreen("반도체");

    await userEvent.click((await screen.findAllByTestId("trend-bar"))[1]);

    await waitFor(() => expect(routes.called).toContain(`${BASE}&date=2026-06-02&page=0`));
  });

  /**
   * <b>기간이 걸려 있어도 막대를 누른 날은 보인다.</b> 우선순위는 서버가 정한다(계약 §7) —
   * `date`가 오면 기간을 무시하므로 1주 밖의 막대를 눌러도 그날이 나온다.
   *
   * <p>화면은 기간을 <b>지우지 않고 함께 보낸다.</b> 서버가 어차피 무시하고, 남겨 두면 날짜를
   * 풀었을 때 사용자가 고른 기간으로 <b>되돌아간다</b> — 지우면 그 선택이 사라진다.
   * 필터 바는 날짜가 걸린 동안 기간 칩을 꺼서 지금 무엇이 적용 중인지를 정확히 보인다.
   */
  it("기간이 걸려 있어도 막대를 누른 날로 좁힌다", async () => {
    routes.map.set(`${BASE}&page=0`, result({ daily: DAILY, dailyWindow: DAILY_WINDOW }));
    routes.map.set(`${BASE}&period=1w&page=0`, result({ daily: DAILY, dailyWindow: DAILY_WINDOW }));
    routes.map.set(`${BASE}&period=1w&date=2026-06-02&page=0`, result({ daily: DAILY, dailyWindow: DAILY_WINDOW, total: 1 }));
    renderScreen("반도체");

    await userEvent.click(await screen.findByRole("button", { name: "1주" }));
    await waitFor(() => expect(routes.called).toContain(`${BASE}&period=1w&page=0`));

    await userEvent.click(screen.getAllByTestId("trend-bar")[1]);

    await waitFor(() =>
      expect(routes.called).toContain(`${BASE}&period=1w&date=2026-06-02&page=0`),
    );
    // 날짜가 걸린 동안 기간 칩은 꺼져 있다 — `전체`가 켜져 있으면 전체 기간으로 보여 거짓말이다
    const periods = screen.getByRole("group", { name: "기간" });
    expect(Array.from(periods.querySelectorAll("button")).map((b) => b.getAttribute("aria-pressed")))
      .not.toContain("true");
  });

  /** 날짜를 풀면 고른 기간으로 되돌아간다 — 기간을 지우지 않고 남겨 두는 이유가 이것이다. */
  it("날짜를 풀면 고른 기간으로 돌아간다", async () => {
    routes.map.set(`${BASE}&page=0`, result({ daily: DAILY, dailyWindow: DAILY_WINDOW }));
    routes.map.set(`${BASE}&period=1w&page=0`, result({ daily: DAILY, dailyWindow: DAILY_WINDOW }));
    routes.map.set(`${BASE}&period=1w&date=2026-06-02&page=0`, result({ daily: DAILY, dailyWindow: DAILY_WINDOW }));
    renderScreen("반도체");

    await userEvent.click(await screen.findByRole("button", { name: "1주" }));
    await userEvent.click(screen.getAllByTestId("trend-bar")[1]);
    await waitFor(() =>
      expect(routes.called).toContain(`${BASE}&period=1w&date=2026-06-02&page=0`),
    );
    routes.called.length = 0;

    await userEvent.click(screen.getByRole("button", { name: "2026-06-02 해제" }));

    await waitFor(() => expect(routes.called).toContain(`${BASE}&period=1w&page=0`));
  });

  /** 기간 칩을 다시 누르면 날짜가 풀린다 — 둘이 함께 걸리면 화면과 결과가 어긋난다. */
  it("기간 칩을 누르면 선택된 날짜가 풀린다", async () => {
    routes.map.set(`${BASE}&page=0`, result({ daily: DAILY, dailyWindow: DAILY_WINDOW }));
    routes.map.set(`${BASE}&date=2026-06-02&page=0`, result({ daily: DAILY, dailyWindow: DAILY_WINDOW }));
    routes.map.set(`${BASE}&period=1m&page=0`, result({ daily: DAILY, dailyWindow: DAILY_WINDOW }));
    renderScreen("반도체");

    await userEvent.click((await screen.findAllByTestId("trend-bar"))[1]);
    await waitFor(() => expect(routes.called).toContain(`${BASE}&date=2026-06-02&page=0`));

    await userEvent.click(screen.getByRole("button", { name: "1개월" }));

    await waitFor(() => expect(routes.called).toContain(`${BASE}&period=1m&page=0`));
  });

  /**
   * 하루로 좁혀 0건이 되어도 <b>그래프는 남아야 한다.</b> 사라지면 다른 날짜를 고를 근거를
   * 잃는다 — 그래서 그래프를 결과 영역 밖에 뒀다.
   */
  it("하루로 좁혀 0건이 되어도 그래프는 남는다", async () => {
    routes.map.set(`${BASE}&page=0`, result({ daily: DAILY, dailyWindow: DAILY_WINDOW }));
    routes.map.set(`${BASE}&date=2026-06-01&page=0`, result({ daily: DAILY, dailyWindow: DAILY_WINDOW, total: 0, items: [] }));
    renderScreen("반도체");

    await userEvent.click((await screen.findAllByTestId("trend-bar"))[0]);

    // 날짜 때문에 0건이면 그 이유를 말하는 안내다(S15P21E103-142)
    expect(await screen.findByTestId("no-result-date")).toBeInTheDocument();
    expect(screen.getByTestId("trend-bars")).toBeInTheDocument();
  });

  /**
   * 날짜는 <b>지금 그래프의 막대</b>에서 나온 값이다. 검색어를 바꾸면 그 막대가 사라지므로
   * 날짜도 함께 버려야 한다 — 남기면 `q=환율&date=<반도체에서 고른 날>`이 나가고, 그날 환율
   * 뉴스가 없으면 <b>결과가 있는 검색어가 0건으로 보인다.</b> 사용자는 자기가 날짜를 걸어 둔
   * 것을 기억하지 못한다. 코드리뷰 2026-09-02 3회차 지적.
   */
  it("칩으로 다른 키워드를 검색하면 고른 날짜가 풀린다", async () => {
    const withChip = result({ daily: DAILY, dailyWindow: DAILY_WINDOW, relatedKeywords: [{ id: 9, term: "환율" }] });
    const other = "/api/search?q=%ED%99%98%EC%9C%A8";
    routes.map.set(`${BASE}&page=0`, withChip);
    routes.map.set(`${BASE}&date=2026-06-02&page=0`, withChip);
    routes.map.set(`${other}&page=0`, result({ q: "환율", daily: DAILY }));
    renderScreen("반도체");

    await userEvent.click((await screen.findAllByTestId("trend-bar"))[1]);
    await waitFor(() => expect(routes.called).toContain(`${BASE}&date=2026-06-02&page=0`));

    await userEvent.click(screen.getByRole("button", { name: "환율" }));

    await waitFor(() => expect(routes.called).toContain(`${other}&page=0`));
    expect(routes.called).not.toContain(`${other}&date=2026-06-02&page=0`);
  });

  /** 같은 말을 다시 제출한 것은 "이 결과를 그대로 다시"다 — 골라 둔 날짜를 지우지 않는다. */
  it("같은 검색어를 다시 제출하면 날짜가 유지된다", async () => {
    routes.map.set(`${BASE}&page=0`, result({ daily: DAILY, dailyWindow: DAILY_WINDOW }));
    routes.map.set(`${BASE}&date=2026-06-02&page=0`, result({ daily: DAILY, dailyWindow: DAILY_WINDOW }));
    renderScreen("반도체");

    await userEvent.click((await screen.findAllByTestId("trend-bar"))[1]);
    await waitFor(() => expect(routes.called).toContain(`${BASE}&date=2026-06-02&page=0`));

    routes.called.length = 0;
    await userEvent.click(screen.getByRole("button", { name: "검색" }));

    // 날짜를 뗀 요청이 새로 나가지 않는다
    expect(routes.called).not.toContain(`${BASE}&page=0`);
  });
});
/*
  ── 접근성 (T037) ──────────────────────────────────────────────────────────
  검색은 **결과 건수가 전부**인 화면이다. 눈으로 보는 사용자는 목록이 바뀌는 것으로 검색이
  됐다는 것을 알지만, 그렇지 않은 사용자에게는 아무 신호가 없으면 "버튼이 안 먹었다"와
  구별되지 않는다. 그래서 건수·전환·포커스 세 가지를 여기서 고정한다.
*/
describe("접근성 (T037)", () => {
  const BASE = "/api/search?q=%EB%B0%98%EB%8F%84%EC%B2%B4&page=0";

  it("검색이 끝나면 건수를 소리로 알린다", async () => {
    routes.map.set(BASE, result({ total: 14 }));
    renderScreen("반도체");

    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toContain("반도체 검색 결과 14건"),
    );
  });

  /** 0건도 결과다 — 알리지 않으면 조회가 끝났는지조차 알 수 없다. */
  it("0건이면 결과가 없다고 알린다", async () => {
    routes.map.set(
      "/api/search?q=%EB%B8%94%EB%A1%9D%EC%B2%B4%EC%9D%B8&page=0",
      result({ q: "블록체인", total: 0, matchedKeywords: [], items: [], suggestions: [] }),
    );
    renderScreen("블록체인");

    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toContain("검색 결과가 없습니다"),
    );
  });

  /**
   * 필터를 눌렀을 때가 이 리전이 꼭 필요한 자리다. 검색어는 그대로이므로 화면에서 바뀌는
   * 것은 목록과 건수뿐이고, 그 변화를 알리는 다른 장치가 없다.
   */
  it("필터를 바꾸면 새 건수를 다시 알린다", async () => {
    routes.map.set(BASE, result({ total: 14 }));
    routes.map.set("/api/search?q=%EB%B0%98%EB%8F%84%EC%B2%B4&country=kr&page=0", result({ total: 3 }));
    renderScreen("반도체");

    await waitFor(() => expect(screen.getByRole("status").textContent).toContain("14건"));

    await userEvent.click(screen.getByRole("button", { name: "대한민국" }));

    await waitFor(() => expect(screen.getByRole("status").textContent).toContain("3건"));
  });

  /**
   * 제안 칩은 이름 없는 버튼 세 개가 나란히 서는 자리다. 보이는 라벨은 옆에 놓인 `span`일
   * 뿐이라 버튼과 이어지지 않는다 — 줄에 이름이 있어야 무엇을 하는 버튼인지 전달된다.
   */
  it("제안 칩 줄에 이름이 있다", async () => {
    routes.map.set(
      "/api/search?q=%EB%B8%94%EB%A1%9D%EC%B2%B4%EC%9D%B8&page=0",
      result({
        q: "블록체인",
        total: 0,
        matchedKeywords: [],
        items: [],
        suggestions: [{ id: 12, term: "관세" }],
      }),
    );
    renderScreen("블록체인");

    const group = await screen.findByRole("group", { name: "요즘 많이 언급된 키워드" });
    expect(group).toContainElement(screen.getByRole("button", { name: "관세" }));
  });

  /**
   * 마지막 페이지를 불러오면 `더 보기`가 사라지고, 그 버튼에 있던 포커스는 `<body>`로
   * 되돌아간다 — 20건을 더 불러왔는데 문서 맨 위로 밀려난다. 새로 붙은 첫 행으로 옮긴다.
   */
  it("`더 보기` 뒤 포커스가 새 행으로 옮겨간다", async () => {
    routes.map.set(BASE, result({ total: 21, hasMore: true }));
    routes.map.set(
      "/api/search?q=%EB%B0%98%EB%8F%84%EC%B2%B4&page=1",
      result({
        total: 21,
        page: 1,
        hasMore: false,
        items: [{ ...result().items[0], id: 11, title: "AI 칩 수요 급증" }],
      }),
    );
    renderScreen("반도체");

    await userEvent.click(await screen.findByRole("button", { name: "더 보기" }));

    await waitFor(() => expect(screen.getAllByTestId("result-row")).toHaveLength(2));
    expect(screen.getAllByTestId("result-row")[1]).toHaveFocus();
  });
  /**
   * 반대 경우를 고정한다. 기다리는 동안 사용자가 다른 곳으로 갔으면 <b>그 선택을 덮지
   * 않는다.</b> 비동기 완료가 사용자의 조작을 밀어내면, 고친 것보다 나쁜 문제가 된다.
   *
   * <p>응답을 미해결 프로미스로 넣어 지연시킨다. 목 `api.get`이 `routes.map`의 값을 그대로
   * 반환하므로 값 자리에 프로미스를 넣으면 그대로 대기 상태가 된다.
   *
   * <p>이 테스트가 없으면 완료 시점의 `document.activeElement` 검사를 지워도 통과한다
   * (코드리뷰 2026-09-03 2회차 지적).
   */
  it("기다리는 동안 다른 곳으로 옮겼으면 포커스를 빼앗지 않는다", async () => {
    routes.map.set(BASE, result({ total: 21, hasMore: true }));

    let deliverPage1: (value: unknown) => void = () => {};
    routes.map.set(
      "/api/search?q=%EB%B0%98%EB%8F%84%EC%B2%B4&page=1",
      new Promise((resolve) => {
        deliverPage1 = resolve;
      }),
    );
    renderScreen("반도체");

    await userEvent.click(await screen.findByRole("button", { name: "더 보기" }));

    const searchBox = screen.getByLabelText("검색어");
    searchBox.focus();
    expect(searchBox).toHaveFocus();

    deliverPage1(
      result({
        total: 21,
        page: 1,
        hasMore: false,
        items: [{ ...result().items[0], id: 11, title: "AI 칩 수요 급증" }],
      }),
    );

    await waitFor(() => expect(screen.getAllByTestId("result-row")).toHaveLength(2));
    expect(searchBox).toHaveFocus();
  });
});

/*
  ── 막대를 눌러 0건 (S15P21E103-142) ────────────────────────────────────────
  사용자는 방금 그 막대에 적힌 건수를 보고 눌렀다. 그런데 결과가 0건이면 "조건에 맞는 결과가
  없습니다"는 설명이 아니라 모순으로 읽힌다.

  실제로 왜 0건인가: 막대는 그 키워드가 **기사에 언급된** 일별 횟수이고 결과는 그 키워드로 잡힌
  **토픽**이다. 키워드는 거의 매일 언급되지만 군집은 드물게 만들어지므로, 언급이 있는 날에
  토픽이 없을 수 있다. 목 데이터에서 `반도체`는 막대가 90일 전부에 있는데 토픽은 6일뿐이다.
*/
describe("막대를 눌러 0건 (S15P21E103-142)", () => {
  const BASE = "/api/search?q=%EB%B0%98%EB%8F%84%EC%B2%B4";
  const DAILY = [
    { date: "2026-06-01", count: 2, spike: false },
    { date: "2026-06-02", count: 9, spike: true },
  ];
  const WINDOW = { from: "2026-06-01", to: "2026-06-02" };

  function emptyOnDate(extra = {}) {
    return result({ daily: DAILY, dailyWindow: WINDOW, total: 0, items: [], ...extra });
  }

  it("이유를 설명하는 안내가 뜨고 일반 필터 안내로 덮지 않는다", async () => {
    routes.map.set(BASE + "&page=0", result({ daily: DAILY, dailyWindow: WINDOW }));
    routes.map.set(BASE + "&date=2026-06-01&page=0", emptyOnDate());
    renderScreen("반도체");

    await userEvent.click((await screen.findAllByTestId("trend-bar"))[0]);

    const notice = await screen.findByTestId("no-result-date");
    expect(notice).toBeInTheDocument();
    // 두 값이 다른 것을 센다는 사실만 말한다. "다른 날짜에 있다"거나 "언급된 기사가 있다"는
    // 단정을 검사하면 그 단정을 테스트가 되살린다(코드리뷰 2026-09-03 2회차 지적).
    expect(notice.textContent).toContain("언급된 횟수");
    expect(notice.textContent).toContain("다를 수 있습니다");
    expect(notice.textContent).toContain("2026-06-01");
    expect(notice.textContent).not.toContain("다른 날짜에 있습니다");
    // 날짜 때문인데 일반 필터 안내가 함께 뜨면 사용자가 무엇을 풀어야 할지 모른다
    expect(screen.queryByTestId("no-result-filters")).toBeNull();
  });

  /**
   * 방금 누른 막대 하나만 되돌리는 버튼이다. 다른 필터가 함께 걸려 있을 수 있고,
   * "모두 해제"만 주면 공들여 좁힌 것까지 날아간다.
   */
  it("날짜 해제는 날짜만 풀고 다른 필터는 남긴다", async () => {
    const withCountry = "/api/search?q=%EB%B0%98%EB%8F%84%EC%B2%B4&country=kr";
    routes.map.set(BASE + "&page=0", result({ daily: DAILY, dailyWindow: WINDOW }));
    routes.map.set(withCountry + "&page=0", result({ daily: DAILY, dailyWindow: WINDOW, total: 4 }));
    routes.map.set(withCountry + "&date=2026-06-01&page=0", emptyOnDate());
    renderScreen("반도체");

    await userEvent.click(await screen.findByRole("button", { name: "대한민국" }));
    await waitFor(() => expect(routes.called).toContain(withCountry + "&page=0"));
    await userEvent.click((await screen.findAllByTestId("trend-bar"))[0]);
    await screen.findByTestId("no-result-date");

    routes.called.length = 0;
    await userEvent.click(screen.getByRole("button", { name: "날짜 해제" }));

    // 국가는 남고 날짜만 빠진 쿼리로 돌아간다
    await waitFor(() => expect(routes.called).toContain(withCountry + "&page=0"));
    expect(routes.called).not.toContain(BASE + "&page=0");
  });

  /**
   * 라이브 리전도 이유를 말해야 한다. 보이는 안내는 결과 영역 안이라 라이브 리전이 될 수 없고,
   * 이 리전이 말하지 않으면 화면을 보는 사용자만 이유를 알게 된다 — 이 변경의 핵심이 그 이유를
   * 전달하는 것이므로 절반만 고친 셈이 된다(코드리뷰 2026-09-03 지적).
   */
  it("라이브 리전도 0건의 이유를 알린다", async () => {
    routes.map.set(BASE + "&page=0", result({ daily: DAILY, dailyWindow: WINDOW }));
    routes.map.set(BASE + "&date=2026-06-01&page=0", emptyOnDate());
    renderScreen("반도체");

    await userEvent.click((await screen.findAllByTestId("trend-bar"))[0]);
    await screen.findByTestId("no-result-date");

    const live = screen.getByRole("status");
    expect(live.textContent).toContain("2026-06-01");
    expect(live.textContent).toContain("묶인 뉴스");
    expect(live.textContent).toContain("다를 수 있습니다");
    // 종전 문구로 덮이면 이유가 사라진다
    expect(live.textContent).not.toBe("반도체 검색 결과가 없습니다");
  });

  /** 날짜 말고 걸린 것이 없으면 "모두 해제"는 같은 일을 두 번 하는 버튼이다. */
  it("날짜뿐이면 필터 모두 해제를 보여 주지 않는다", async () => {
    routes.map.set(BASE + "&page=0", result({ daily: DAILY, dailyWindow: WINDOW }));
    routes.map.set(BASE + "&date=2026-06-01&page=0", emptyOnDate());
    renderScreen("반도체");

    await userEvent.click((await screen.findAllByTestId("trend-bar"))[0]);
    await screen.findByTestId("no-result-date");

    expect(screen.getByRole("button", { name: "날짜 해제" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "필터 모두 해제" })).toBeNull();
  });

  /**
   * <b>0건 막대를 눌러도 문구가 어긋나지 않아야 한다.</b> 추이는 count가 0인 막대도 누를 수
   * 있게 그린다(TrendBars — 높이가 0이면 클릭 대상이 사라지므로 최소 높이를 준다).
   *
   * <p>안내가 "그날 언급된 기사는 있지만"이라고 말하면 그 막대의 0건 표시와 정면으로
   * 어긋난다. 지금 문구는 두 값이 다른 것을 센다는 사실만 말하므로 0건 막대에도 참이다
   * (코드리뷰 2026-09-03 2회차 지적).
   */
  it("0건 막대를 눌러도 언급이 있다고 말하지 않는다", async () => {
    const ZERO_DAILY = [
      { date: "2026-06-01", count: 0, spike: false },
      { date: "2026-06-02", count: 9, spike: true },
    ];
    routes.map.set(BASE + "&page=0", result({ daily: ZERO_DAILY, dailyWindow: WINDOW }));
    routes.map.set(BASE + "&date=2026-06-01&page=0",
      result({ daily: ZERO_DAILY, dailyWindow: WINDOW, total: 0, items: [] }));
    renderScreen("반도체");

    // 첫 막대가 0건인 그 막대다
    await userEvent.click((await screen.findAllByTestId("trend-bar"))[0]);

    const notice = await screen.findByTestId("no-result-date");
    expect(notice.textContent).not.toContain("언급된 기사는 있");
    expect(screen.getByRole("status").textContent).not.toContain("언급된 기사는 있");
    // 그래도 왜 비었는지는 말해야 한다
    expect(notice.textContent).toContain("다를 수 있습니다");
  });

  /** 날짜가 아닌 필터로 0건이면 종전 안내 그대로다 — 갈라 놓은 것이 서로 새지 않아야 한다. */
  it("날짜가 없는 필터로 0건이면 종전 안내가 나온다", async () => {
    const withCountry = "/api/search?q=%EB%B0%98%EB%8F%84%EC%B2%B4&country=kr";
    routes.map.set(BASE + "&page=0", result({ daily: DAILY, dailyWindow: WINDOW }));
    routes.map.set(withCountry + "&page=0", emptyOnDate());
    renderScreen("반도체");

    await userEvent.click(await screen.findByRole("button", { name: "대한민국" }));

    expect(await screen.findByTestId("no-result-filters")).toBeInTheDocument();
    expect(screen.queryByTestId("no-result-date")).toBeNull();
  });
});
