import { render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 뉴스 페이지는 로그인을 요구하지 않는다 (T064 · FR-018 · SC-008 · AU-06).
 *
 * ⚠️ **실제로 일어난 일을 단언한다**(`AGENTS.md §9`). "로그인 버튼이 안 보인다" 같은
 * 렌더 결과를 보면 가드를 지워도 통과한다 — 005는 애초에 로그인 UI를 그리지 않기 때문이다.
 * 호출된 경로 목록을 직접 본다.
 */

vi.mock("next/navigation", () => ({ usePathname: () => "/" }));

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

import NewsPage from "@/app/page";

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
});

describe("뉴스 페이지 — 로그인 없이 본다", () => {
  it("★ 보호 API를 부르지 않는다 — auth:required가 뜰 일이 없다", async () => {
    renderPage();
    await waitFor(() => expect(routes.called).toContain("/api/news/globe"));

    // 001 FR-007은 "필요할 때" 로그인 다이얼로그를 띄우라고 한다. 005는 열람 전용이라
    // 필요한 순간이 없다 — 이 중 하나라도 부르면 아무것도 누르지 않은 사용자에게 뜬다.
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

  it("열람 전용 배지가 cn·jp·de에만 붙는다 (FR-005 · SC-007)", async () => {
    renderPage();
    await screen.findByText("독일");

    // 계약의 viewOnly를 그대로 쓴다 — 화면이 국가 코드를 다시 나열하면 국가가 늘 때 갈린다.
    expect(screen.getAllByText("열람 전용")).toHaveLength(3);
  });

  it("조회가 실패해도 로그인을 요구하지 않는다", async () => {
    routes.map.delete("/api/news/globe");
    renderPage();
    await waitFor(() => expect(routes.called).toContain("/api/news/globe"));

    expect(routes.called.some((p) => p.startsWith("/api/users") || p === "/api/wallet")).toBe(false);
  });
});
