import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({
  default: ({ children, href, ...rest }: { children: React.ReactNode; href: string }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const routes = vi.hoisted(() => ({ called: [] as string[], count: 4 }));
vi.mock("@/api/client", () => {
  class ApiError extends Error {
    retryable = true;
  }
  return {
    ApiError,
    api: {
      get: async (path: string) => {
        routes.called.push(path);
        const params = new URLSearchParams(path.split("?")[1] ?? "");
        const sort = params.get("sort") ?? "change";
        const withBadge = sort === "per" || sort === "revenueYoy";
        return {
          industry: params.get("industry"),
          market: params.get("market"),
          sort,
          count: routes.count,
          industryAvgChangePct: -0.57,
          items: Array.from({ length: routes.count }, (_, i) => ({
            company: {
              id: i + 1,
              market: params.get("market") ?? "KR",
              code: `00000${i}`,
              name: `종목${i}`,
              industry: params.get("industry") ?? "semiconductor",
              currency: "KRW",
            },
            price: 41_104,
            priceKrw: 41_104,
            changePct: -2.08 + i,
            volumeRatio: 0.5,
            newsCount: 6,
            badge: withBadge
              ? { metric: sort === "per" ? "per" : "revenue_yoy", value: 8 + i, industryAvg: 17.4 }
              : null,
          })),
        };
      },
    },
  };
});

import StocksPage from "../page";

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <StocksPage />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  routes.called.length = 0;
  routes.count = 4;
});

describe("S6 스크리너 — T046 조립", () => {
  /**
   * ★ 기본값이 스펙과 같아야 한다 — 업종 첫 탭(반도체) · 시장 **국내**(FR-002) ·
   * 정렬 **많이 오른 순**(FR-003). 하나라도 다르면 첫 화면이 스펙과 다른 목록을 보여준다.
   */
  it("★ 첫 조회는 반도체 · 국내 · change다", async () => {
    renderPage();

    await waitFor(() =>
      expect(routes.called).toContain("/api/companies?industry=semiconductor&market=KR&sort=change"),
    );
  });

  /**
   * ★ 탭이 **서버 필터를 바꾼다.** 클라이언트에서 걸러내면 `count`와 업종 평균이 전체 기준으로
   * 남아 요약 줄이 목록과 어긋난다.
   */
  it("★ 업종 탭을 바꾸면 그 업종으로 다시 조회한다", async () => {
    renderPage();
    await waitFor(() => expect(routes.called.length).toBeGreaterThan(0));

    await userEvent.click(screen.getByRole("button", { name: "자동차" }));

    await waitFor(() =>
      expect(routes.called).toContain("/api/companies?industry=auto&market=KR&sort=change"),
    );
  });

  it("★ 시장 탭을 바꾸면 그 시장으로 다시 조회한다", async () => {
    renderPage();
    await waitFor(() => expect(routes.called.length).toBeGreaterThan(0));

    await userEvent.click(screen.getByRole("button", { name: "미국" }));

    await waitFor(() =>
      expect(routes.called).toContain("/api/companies?industry=semiconductor&market=US&sort=change"),
    );
  });

  it("★ 정렬 탭을 바꾸면 그 정렬로 다시 조회한다", async () => {
    renderPage();
    await waitFor(() => expect(routes.called.length).toBeGreaterThan(0));

    await userEvent.click(screen.getByRole("button", { name: "이익 대비 싼 순" }));

    await waitFor(() =>
      expect(routes.called).toContain("/api/companies?industry=semiconductor&market=KR&sort=per"),
    );
  });

  /** FR-003 — **라벨은 이 문구 그대로.** 다듬으면 스펙 위반이다. */
  it("★ 정렬 라벨 4개가 FR-003 문구 그대로다", async () => {
    renderPage();
    const group = screen.getByRole("group", { name: "정렬" });

    for (const label of [
      "많이 오른 순",
      "평소보다 많이 거래된 순",
      "이익 대비 싼 순",
      "잘 크고 있는 순",
    ]) {
      expect(within(group).getByRole("button", { name: label })).toBeInTheDocument();
    }
  });

  it("업종 탭 6개가 한글 라벨로 있다", async () => {
    renderPage();
    const group = screen.getByRole("group", { name: "업종" });

    for (const label of ["반도체", "자동차", "석유", "금융", "통신", "재생에너지"]) {
      expect(within(group).getByRole("button", { name: label })).toBeInTheDocument();
    }
  });

  it("탭 그룹마다 눌린 것이 하나씩이다", async () => {
    renderPage();

    for (const name of ["업종", "시장", "정렬"]) {
      const pressed = within(screen.getByRole("group", { name }))
        .getAllByRole("button")
        .filter((b) => b.getAttribute("aria-pressed") === "true");
      expect(pressed).toHaveLength(1);
    }
  });

  /**
   * FR-001 — 요약 줄 `반도체 · 4종목 · 업종 평균 -0.6%`.
   *
   * ⚠️ `/반도체/`로 기다리지 않는다 — **업종 탭 버튼이 같은 글자를 갖고 있어** 데이터가
   * 도착하기 전에 통과한다. 종목 수는 요약 줄에만 있으므로 그걸 기다린다.
   */
  it("요약 줄에 업종·종목수·업종 평균이 온다", async () => {
    renderPage();

    expect(await screen.findByText(/4종목/)).toBeInTheDocument();
    expect(screen.getByText(/업종 평균 -0\.6%/)).toBeInTheDocument();
    // 요약 줄의 업종명 — 탭이 아니라 `<p>` 안이다
    expect(screen.getByText(/4종목/).closest("p")?.textContent).toContain("반도체");
  });

  /**
   * ★ 종목이 0건이면 **평균을 말하지 않는다.** 계약이 `industryAvgChangePct`를 non-null로 두어
   * 서버가 0을 내리는데, `업종 평균 +0.0%`는 "평균이 0이다"라는 거짓이다(FR-023).
   */
  it("★ 0종목이면 업종 평균을 그리지 않는다 — 0.0%를 쓰지 않는다", async () => {
    routes.count = 0;
    renderPage();

    expect(await screen.findByText(/0종목/)).toBeInTheDocument();
    expect(screen.queryByText(/업종 평균/)).toBeNull();
  });

  /** 그리드는 카드 목록이다 — 001 골격의 4열 표가 남아 있으면 깨진다. */
  it("★ 표가 아니라 카드 그리드다", async () => {
    const { container } = renderPage();

    await waitFor(() => expect(screen.getAllByRole("listitem")).toHaveLength(4));
    expect(container.querySelector("table")).toBeNull();
  });

  it("카드에서 상세로 가는 링크가 붙는다", async () => {
    renderPage();
    await waitFor(() => expect(screen.getAllByRole("listitem")).toHaveLength(4));

    expect(screen.getAllByRole("link")[0]).toHaveAttribute("href", "/stocks/1");
  });
});
