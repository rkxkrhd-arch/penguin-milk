import { render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * S9 포트폴리오 화면 (FR-014·015).
 *
 * <p>가장 중요한 단언은 <b>수량이 화면에 없다</b>는 것이다. 서버가 안 보내므로 타입에도 없지만,
 * 누가 `qty`를 계약에 되살렸을 때 화면이 조용히 그리기 시작하는 것을 막는다 — 백엔드
 * {@code PortfolioPiiTest}가 응답을, 이 테스트가 화면을 지킨다.
 *
 * <p>목록의 <b>모양</b>은 공용 구획이 갖는다(`shell/HoldingsSection`) — 거기 테스트가 열 구성과
 * 정렬을 지키고, 여기서는 <b>이 화면이 무엇을 넘기고 무엇을 안 넘기는지</b>를 본다.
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
    // 주문 전에 연 뉴스 (FR-027) — 계약이 필수라 타인 열람에도 늘 온다. 빈 배열이 `기록 없음`이다.
    sawTopics: [],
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

describe("PortfolioPage", () => {
  it("비로그인은 포트폴리오를 부르지 않고 뉴스 화면으로 보낸다 (001 RequireAuth · FR-007)", async () => {
    routes.map.set("/api/auth/me", { authenticated: false, nicknameConfirmed: false, user: null });

    renderWithClient(<PortfolioPage />);

    // 401을 받아 로그인 다이얼로그가 뜨는 것이 아니라, **부르기 전에** 가드가 막는다.
    await waitFor(() => expect(routes.replaced).toContain("/news"));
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

  /**
   * 지갑(S10)과 <b>같은 구조</b>여야 한다는 것이 두 번 들어온 신고의 요지다. 구조를 지키는
   * 것은 공용 구획이고, 이 화면이 지켜야 하는 것은 <b>거기에 무엇을 넘기지 않는가</b>다.
   */
  it("★ 수량을 넘기지 않는다 — 평가액과 함께 보이면 평단이 역산된다 (FR-015)", async () => {
    routes.map.set("/api/auth/me", {
      authenticated: true,
      nicknameConfirmed: true,
      user: { id: 2, nickname: "penguin2" },
    });
    routes.map.set("/api/users/7/portfolio", portfolio());

    const { container } = renderWithClient(<PortfolioPage />);

    await screen.findByText("삼성전자");
    expect(screen.queryByText(/주$/)).toBeNull();

    // 현금 행도 없다 — 현금 비중은 위 자산 구성 막대와 **범례**가 갖는다(같은 수를 두 번 쓰지
    // 않는다). 그래서 범례가 아니라 보유 목록 안에서만 본다.
    const list = screen.getByRole("heading", { name: "보유 종목" }).closest("section")!;
    expect(
      within(list)
        .getAllByRole("listitem")
        .every((li) => !li.textContent?.startsWith("현금")),
    ).toBe(true);
    // 화면은 카드 한 장이다(2026-09-08) — 자산 구성도 보유 목록도 같은 표면 안이다
    expect(container.querySelectorAll(".glass")).toHaveLength(1);
  });

  /**
   * 주문 전에 연 뉴스 (FR-027).
   *
   * <p><b>타인에게도 보이는 것이 이 카드의 목적이다.</b> 확인율 퍼센트는 "몇 개를 봤나"까지만
   * 말하므로, 이것이 없으면 남의 포트폴리오에서 그 수의 근거를 볼 방법이 없다.
   */
  it("타인 포트폴리오에도 주문 전에 연 뉴스가 보인다", async () => {
    routes.map.set("/api/auth/me", {
      authenticated: true,
      nicknameConfirmed: true,
      user: { id: 2, nickname: "penguin2" },
    });
    routes.map.set(
      "/api/users/7/portfolio",
      portfolio({ sawTopics: [{ id: 33, title: "중국 정부 수입 급등", date: "2026-09-02" }] }),
    );

    renderWithClient(<PortfolioPage />);

    expect(await screen.findByRole("link", { name: /중국 정부 수입 급등/ })).toHaveAttribute(
      "href",
      "/topics/33",
    );
  });

  /**
   * ⚠️ <b>이 단언이 FR-027의 경계다.</b> 목록에 체결 시각·종목·수량이 붙는 순간 개별 체결
   * 이력이 되어 FR-015와 헌법 VII를 깬다. 이 카드가 답하는 것은 `무엇을 읽는 사람인가`이지
   * `언제 무엇을 샀나`가 아니다.
   */
  it("★ 연 뉴스에 주문을 달지 않는다 — 체결 이력이 새면 FR-015가 깨진다", async () => {
    routes.map.set("/api/auth/me", {
      authenticated: true,
      nicknameConfirmed: true,
      user: { id: 2, nickname: "penguin2" },
    });
    routes.map.set(
      "/api/users/7/portfolio",
      portfolio({ sawTopics: [{ id: 33, title: "중국 정부 수입 급등", date: "2026-09-02" }] }),
    );

    renderWithClient(<PortfolioPage />);

    const section = (await screen.findByRole("heading", { name: "주문 전에 연 뉴스" })).closest(
      "section",
    )!;
    const text = section.textContent ?? "";
    // 제목과 토픽 날짜만 있다 — 매수/매도·주·체결가가 없다.
    expect(text).toContain("중국 정부 수입 급등");
    expect(text).not.toMatch(/매수|매도|주\b|₩/);
  });

  it("연 뉴스가 없으면 — 가 아니라 문구를 쓴다 (수가 아니라 목록 자리다)", async () => {
    routes.map.set("/api/auth/me", {
      authenticated: true,
      nicknameConfirmed: true,
      user: { id: 2, nickname: "penguin2" },
    });
    routes.map.set("/api/users/7/portfolio", portfolio({ sawTopics: [] }));

    renderWithClient(<PortfolioPage />);

    expect(await screen.findByText("아직 기록이 없습니다")).toBeInTheDocument();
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
