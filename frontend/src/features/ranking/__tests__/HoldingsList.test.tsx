import { render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * S9 보유 목록과 포트폴리오 화면 (FR-014·015).
 *
 * <p>가장 중요한 단언은 <b>수량이 화면에 없다</b>는 것이다. 서버가 안 보내므로 타입에도 없지만,
 * 누가 `qty`를 계약에 되살렸을 때 화면이 조용히 그리기 시작하는 것을 막는다 — 백엔드
 * {@code PortfolioPiiTest}가 응답을, 이 테스트가 화면을 지킨다.
 */

const routes = vi.hoisted(() => ({
  map: new Map<string, unknown>(),
  called: [] as string[],
  replaced: [] as string[],
}));

vi.mock("@/api/client", () => ({
  AUTH_REQUIRED_EVENT: "auth:required",
  ApiError: class ApiError extends Error {
    code = "NOT_FOUND";
    retryable = false;
  },
  api: {
    get: async (path: string) => {
      routes.called.push(path);
      if (!routes.map.has(path)) throw new Error(`404 ${path}`);
      return routes.map.get(path);
    },
    post: async () => ({ rivalCount: 1 }),
    delete: async () => undefined,
  },
}));

vi.mock("next/navigation", () => ({
  useParams: () => ({ userId: "7" }),
  useRouter: () => ({ replace: routes.replaced.push.bind(routes.replaced), push: () => {} }),
  usePathname: () => "/portfolio/7",
  useSearchParams: () => new URLSearchParams(),
}));

import { HoldingsList } from "../HoldingsList";
import PortfolioPage from "@/app/portfolio/[userId]/page";

function holding(over: Record<string, unknown> = {}) {
  return {
    company: {
      id: 1,
      market: "KR",
      code: "005930",
      name: "삼성전자",
      industry: "semiconductor",
      currency: "KRW",
    },
    weightPct: 21.04,
    returnPct: 0.28,
    valueKrw: 1_424_000,
    ...over,
  };
}

function portfolio(over: Record<string, unknown> = {}) {
  return {
    userId: 7,
    nickname: "penguin1",
    rank: 3,
    totalAssetKrw: 6_754_520,
    returnPct: -32.45,
    checkRatePct: 66.67,
    cashRatioPct: 66.62,
    holdings: [holding()],
    isRival: false,
    isMe: false,
    scorecard: null,
    cutIn: null,
    ...over,
  };
}

function renderWithClient(ui: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

beforeEach(() => {
  routes.map.clear();
  routes.called.length = 0;
  routes.replaced.length = 0;
});

describe("HoldingsList", () => {
  it("비중·평가액·수익률을 그리고 수량은 어디에도 없다", () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    render(<HoldingsList holdings={[holding()] as any} cashRatioPct={66.62} />);

    expect(screen.getByText("삼성전자")).toBeInTheDocument();
    expect(screen.getByText("반도체")).toBeInTheDocument();
    expect(screen.getByText("비중 21.04%")).toBeInTheDocument();
    expect(screen.getByText("+0.28%")).toBeInTheDocument();
    expect(screen.queryByText(/주$/)).toBeNull();          // `20주` 같은 표기가 없다
  });

  it("보유가 없어도 현금 행은 남는다 — 현금 100%가 정상 상태다", () => {
    render(<HoldingsList holdings={[]} cashRatioPct={100} />);

    expect(screen.getByText("현금")).toBeInTheDocument();
    expect(screen.getByText("비중 100.00%")).toBeInTheDocument();
  });
});

describe("PortfolioPage", () => {
  it("비로그인은 포트폴리오를 부르지 않고 뉴스 화면으로 보낸다 (001 RequireAuth · FR-007)", async () => {
    routes.map.set("/api/auth/me", { authenticated: false, nicknameConfirmed: false, user: null });

    renderWithClient(<PortfolioPage />);

    // 401을 받아 로그인 다이얼로그가 뜨는 것이 아니라, **부르기 전에** 가드가 막는다.
    await waitFor(() => expect(routes.replaced).toContain("/"));
    expect(routes.called.filter((p) => p.includes("/portfolio"))).toHaveLength(0);
  });

  it("로그인 상태에서는 닉네임·순위·확인율과 보유 목록을 그린다", async () => {
    routes.map.set("/api/auth/me", {
      authenticated: true,
      nicknameConfirmed: true,
      user: { id: 2, nickname: "penguin2" },
    });
    routes.map.set("/api/users/7/portfolio", portfolio());

    renderWithClient(<PortfolioPage />);

    expect(await screen.findByText("penguin1")).toBeInTheDocument();
    expect(screen.getByText("3위")).toBeInTheDocument();
    expect(screen.getByText("66.67%")).toBeInTheDocument();
    expect(screen.getByText("-32.45%")).toBeInTheDocument();
    expect(screen.getByText("삼성전자")).toBeInTheDocument();
    // 타인이므로 라이벌 버튼이 있다
    expect(screen.getByRole("button", { name: "+ 라이벌" })).toBeInTheDocument();
  });

  it("확인율이 null이면 — 를 쓴다 (주문 0건과 0%는 다르다)", async () => {
    routes.map.set("/api/auth/me", {
      authenticated: true,
      nicknameConfirmed: true,
      user: { id: 2, nickname: "penguin2" },
    });
    routes.map.set("/api/users/7/portfolio", portfolio({ checkRatePct: null, holdings: [] }));

    renderWithClient(<PortfolioPage />);

    expect(await screen.findByText("—")).toBeInTheDocument();
    expect(screen.queryByText("0.00%")).toBeNull();
  });

  it("내 포트폴리오에는 라이벌 버튼이 없다 — 자신은 등록할 수 없다", async () => {
    routes.map.set("/api/auth/me", {
      authenticated: true,
      nicknameConfirmed: true,
      user: { id: 7, nickname: "penguin1" },
    });
    routes.map.set("/api/users/7/portfolio", portfolio({ isMe: true }));

    renderWithClient(<PortfolioPage />);

    expect(await screen.findByText("penguin1")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /라이벌/ })).toBeNull();
  });
});
