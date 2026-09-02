import { render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

/** 라우트가 읽는 쿼리를 테스트가 갈아 끼운다 — 링크 이동을 흉내 내는 가장 얇은 방법이다. */
const nav = vi.hoisted(() => ({ params: new URLSearchParams() }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => nav.params,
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

import SearchPage from "../page";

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

function renderRoute() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <SearchPage />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  routes.map.clear();
  routes.called.length = 0;
  nav.params = new URLSearchParams();
});

/**
 * S4 라우트 — 006 FR-014 진입.
 *
 * <p>여기서 보는 것은 <b>링크로 다시 들어왔을 때</b>다. App Router는 같은 라우트에서 쿼리만
 * 바뀌면 컴포넌트를 유지하므로, 진입값을 `useState` 초기값으로만 쓰면 이전 화면의 검색어와
 * 종목 스코프가 남는다. 새로 마운트하는 테스트만 있으면 그 경로를 통째로 놓친다
 * (코드리뷰 2026-09-02).
 */
describe("검색 라우트 진입 (006 FR-014)", () => {
  const SEMI = "/api/search?q=%EB%B0%98%EB%8F%84%EC%B2%B4";
  const RATE = "/api/search?q=%EA%B8%88%EB%A6%AC";

  it("`?q=`로 열리면 그 키워드로 검색된다", async () => {
    routes.map.set(`${SEMI}&page=0`, result());
    nav.params = new URLSearchParams("q=반도체");

    renderRoute();

    await waitFor(() => expect(routes.called).toContain(`${SEMI}&page=0`));
  });

  it("`?companyId=`로 열리면 그 스코프가 걸린다", async () => {
    routes.map.set(`${SEMI}&companyId=7&page=0`, result());
    nav.params = new URLSearchParams("q=반도체&companyId=7");

    renderRoute();

    await waitFor(() => expect(routes.called).toContain(`${SEMI}&companyId=7&page=0`));
    expect(screen.getByTestId("company-scope")).toBeInTheDocument();
  });

  /**
   * <b>스코프가 붙은 화면에서 스코프 없는 링크로 이동하면 스코프가 풀려야 한다.</b>
   * 남으면 전체 뉴스를 보러 갔는데 이전 종목 뉴스만 보이고, 링크가 고장 난 것으로 읽힌다.
   */
  it("스코프 없는 링크로 이동하면 이전 스코프가 남지 않는다", async () => {
    routes.map.set(`${SEMI}&companyId=7&page=0`, result());
    routes.map.set(`${RATE}&page=0`, result({ q: "금리" }));
    nav.params = new URLSearchParams("q=반도체&companyId=7");

    const view = renderRoute();
    await screen.findByTestId("company-scope");

    nav.params = new URLSearchParams("q=금리");
    view.rerender(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}
      >
        <SearchPage />
      </QueryClientProvider>,
    );

    await waitFor(() => expect(routes.called).toContain(`${RATE}&page=0`));
    expect(screen.queryByTestId("company-scope")).toBeNull();
    expect(routes.called).not.toContain(`${RATE}&companyId=7&page=0`);
  });

  /** 다른 종목 링크로 이동하면 그 종목으로 바뀐다 — 이전 종목이 남으면 남의 뉴스를 본다. */
  it("다른 종목 링크로 이동하면 스코프가 그 종목으로 바뀐다", async () => {
    routes.map.set(`${SEMI}&companyId=7&page=0`, result());
    routes.map.set(`${SEMI}&companyId=9&page=0`, result());
    nav.params = new URLSearchParams("q=반도체&companyId=7");

    const view = renderRoute();
    await waitFor(() => expect(routes.called).toContain(`${SEMI}&companyId=7&page=0`));

    nav.params = new URLSearchParams("q=반도체&companyId=9");
    view.rerender(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}
      >
        <SearchPage />
      </QueryClientProvider>,
    );

    await waitFor(() => expect(routes.called).toContain(`${SEMI}&companyId=9&page=0`));
  });

  /** 검색어만 바뀌는 링크도 같다 — 이전 검색어가 남으면 링크가 무시된 것으로 보인다. */
  it("검색어가 다른 링크로 이동하면 그 검색어로 다시 찾는다", async () => {
    routes.map.set(`${SEMI}&page=0`, result());
    routes.map.set(`${RATE}&page=0`, result({ q: "금리" }));
    nav.params = new URLSearchParams("q=반도체");

    const view = renderRoute();
    await waitFor(() => expect(routes.called).toContain(`${SEMI}&page=0`));

    nav.params = new URLSearchParams("q=금리");
    view.rerender(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}
      >
        <SearchPage />
      </QueryClientProvider>,
    );

    await waitFor(() => expect(routes.called).toContain(`${RATE}&page=0`));
    expect(screen.getByLabelText("검색어")).toHaveValue("금리");
  });

  /** 숫자가 아닌 `companyId`는 스코프 없이 연다 — 검색 자체를 잃지 않는다. */
  it("잘못된 companyId는 스코프 없이 연다", async () => {
    routes.map.set(`${SEMI}&page=0`, result());
    nav.params = new URLSearchParams("q=반도체&companyId=abc");

    renderRoute();

    await waitFor(() => expect(routes.called).toContain(`${SEMI}&page=0`));
    expect(screen.queryByTestId("company-scope")).toBeNull();
  });
});
