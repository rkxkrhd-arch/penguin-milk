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
    suggestions: [],
    page: 0,
    hasMore: false,
    ...overrides,
  };
}

function renderScreen(initialQuery = "") {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <SearchScreen initialQuery={initialQuery} />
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
    expect(row).toHaveTextContent("호재");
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

    await userEvent.click(await screen.findByRole("button", { name: "반도체" }));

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
    expect(shortcut).toHaveAttribute("href", "/stocks/7");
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

    await userEvent.click(await screen.findByRole("button", { name: "반도체" }));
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
