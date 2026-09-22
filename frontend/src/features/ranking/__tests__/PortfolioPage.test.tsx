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
  /** 주소의 `userId`. 본인 화면(`me`)과 타인 화면(`7`)을 한 파일에서 오간다. */
  userId: "7",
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
  useParams: () => ({ userId: routes.userId }),
  useRouter: () => ({ replace: routes.replaced.push.bind(routes.replaced), push: () => {} }),
  usePathname: () => "/portfolio/7",
  useSearchParams: () => new URLSearchParams(),
}));

import PortfolioPage from "@/app/portfolio/[userId]/page";
import { qk } from "@/lib/queryKeys";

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

/**
 * @param seed 화면을 열기 <b>전에</b> 캐시에 들어 있던 것. 실제 사용자는 S1 뉴스를 거쳐 오므로
 *             남의 포트폴리오를 열 때 내 지갑이 이미 캐시에 있다 — 그 상태를 만든다.
 */
function renderWithClient(ui: React.ReactNode, seed?: (client: QueryClient) => void) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  seed?.(client);
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

beforeEach(() => {
  routes.map.clear();
  routes.called.length = 0;
  routes.replaced.length = 0;
  routes.userId = "7";
});

/** 지갑 응답 — 본인 화면에만 붙는 값들이 여기서 온다(수량·평단·환율 효과·현금 금액). */
function wallet(over: Record<string, unknown> = {}) {
  return {
    totalAssetKrw: 6_754_520,
    cashKrw: 4_500_000,
    stockKrw: 2_254_520,
    pnlKrw: -3_245_480,
    pnlPct: -32.45,
    priceEffectKrw: -3_245_480,
    fxEffectKrw: 12_000,
    cashRatioPct: 66.62,
    fx: { rate: 1384.2, asOf: "2026-09-01T02:00:00Z", stale: false },
    asOf: "2026-09-01T02:00:00Z",
    positions: [
      {
        company: holding().company,
        qty: 20,
        avgPriceLocal: 70_356,
        avgFxRate: 1,
        priceLocal: 71_200,
        valueKrw: 1_424_000,
        pnlKrw: 8_440,
        pnlPct: 0.28,
        priceEffectKrw: 8_440,
        fxEffectKrw: 0,
        weightPct: 21.04,
      },
    ],
    ...over,
  };
}

/** 본인으로 들어온 상태를 만든다 — 주소는 `me`, 응답은 `isMe: true`. */
function asMine(over: Record<string, unknown> = {}) {
  routes.userId = "me";
  routes.map.set("/api/auth/me", {
    authenticated: true,
    nicknameConfirmed: true,
    user: { id: 7, nickname: "penguin1" },
  });
  routes.map.set("/api/users/me/portfolio", portfolio({ isMe: true, ...over }));
  routes.map.set("/api/wallet", wallet());
}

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

  /**
   * 지갑이 이 화면으로 들어왔다 (FR-028 · S15P21E103-237).
   *
   * <p>여기서 지키는 것은 <b>본인에게만 붙는 값이 타인에게 새지 않는다</b>는 것이다. 수량·평단·
   * 환율 효과·현금 금액은 지갑 응답에만 있고 타인 계약에는 필드 자체가 없다 — 두 소스를 한
   * 배열로 합치면 `HoldingsSection`의 선택 필드가 그 사실을 가려 준다.
   */
  it("내 화면에는 수량·손익·환율 효과·현금 금액이 붙는다", async () => {
    asMine();

    renderWithClient(<PortfolioPage />);

    await screen.findByText("삼성전자");
    expect(screen.getByText("20주")).toBeInTheDocument();
    expect(screen.getByText("손익")).toBeInTheDocument();
    expect(screen.getByText("손익 중 환율 효과")).toBeInTheDocument();
    expect(screen.getByText(/현금 ₩4,500,000/)).toBeInTheDocument();
  });

  it("★ 남의 화면에는 그 값이 하나도 없다 — 평단이 역산된다 (FR-015)", async () => {
    routes.map.set("/api/auth/me", {
      authenticated: true,
      nicknameConfirmed: true,
      user: { id: 2, nickname: "penguin2" },
    });
    routes.map.set("/api/users/7/portfolio", portfolio());
    // 지갑을 일부러 준비해 둔다 — 부르지 않는 것이 화면의 몫이다.
    routes.map.set("/api/wallet", wallet());

    renderWithClient(<PortfolioPage />);

    await screen.findByText("삼성전자");
    expect(screen.queryByText(/주$/)).toBeNull();
    expect(screen.queryByText("손익")).toBeNull();
    expect(screen.queryByText("손익 중 환율 효과")).toBeNull();
    expect(routes.called).not.toContain("/api/wallet");
  });

  /**
   * ⚠️ <b>부르지 않는 것으로는 부족했다</b> — 신고: 남의 포트폴리오에 그 사람이 산 종목이
   * 없고 내 종목이 서 있었다.
   *
   * <p>`useWallet(false)`는 요청을 막을 뿐이고, 같은 키(`qk.wallet`)에 값이 이미 있으면
   * TanStack은 그 값을 그대로 돌려준다. 내 지갑은 S1 뉴스의 `PersonalColumn`이 채워 두므로
   * (뉴스 → 랭킹 → 남의 포트폴리오가 이 화면에 닿는 정상 경로다) 남의 화면에서도 `wallet`이
   * 차 있었고, 화면의 `wallet ? 내 지갑 : 그 사람 holdings` 갈래가 <b>내 것</b>으로 넘어갔다.
   *
   * <p>바로 위 테스트가 이것을 놓친 이유는 매번 빈 `QueryClient`로 그렸기 때문이다. 캐시를
   * 미리 채우는 것이 이 테스트의 전부다.
   */
  it("★ 내 지갑이 캐시에 있어도 남의 화면은 그 사람 보유를 그린다 (뉴스를 거쳐 들어온 경로)", async () => {
    routes.map.set("/api/auth/me", {
      authenticated: true,
      nicknameConfirmed: true,
      user: { id: 2, nickname: "penguin2" },
    });
    // 그 사람은 SK하이닉스를 샀고, 내 지갑(아래 캐시)에는 삼성전자가 있다 — 둘을 구분한다.
    routes.map.set(
      "/api/users/7/portfolio",
      portfolio({
        holdings: [
          holding({
            company: {
              id: 2,
              market: "KR",
              code: "000660",
              name: "SK하이닉스",
              industry: "semiconductor",
              currency: "KRW",
            },
          }),
        ],
      }),
    );

    renderWithClient(<PortfolioPage />, (client) => client.setQueryData(qk.wallet, wallet()));

    expect(await screen.findByText("SK하이닉스")).toBeInTheDocument();
    // 내 보유·수량·손익·현금이 남의 화면에 실리지 않는다(FR-015 — 여기서는 거꾸로 샌 것이다).
    expect(screen.queryByText("삼성전자")).toBeNull();
    expect(screen.queryByText(/주$/)).toBeNull();
    expect(screen.queryByText("손익")).toBeNull();
    expect(screen.queryByText(/현금 ₩4,500,000/)).toBeNull();
  });

  /**
   * ⚠️ 지갑을 포트폴리오 응답 뒤에 부르면 `auth/me → portfolio → wallet` 3단이 된다.
   * 본인 여부를 주소와 내 id로 먼저 판정하기 때문에 그럴 필요가 없다.
   */
  it("내 화면은 지갑과 포트폴리오를 나란히 부른다 — 응답을 기다렸다 부르지 않는다", async () => {
    asMine();

    renderWithClient(<PortfolioPage />);

    await waitFor(() => expect(routes.called).toContain("/api/wallet"));
    // 포트폴리오 응답이 오기 전에 이미 나가 있었다면 두 요청의 순서가 붙어 있다.
    const wallets = routes.called.indexOf("/api/wallet");
    const portfolios = routes.called.indexOf("/api/users/me/portfolio");
    expect(Math.abs(wallets - portfolios)).toBeLessThanOrEqual(1);
  });

  it("나가는 길이 본인과 타인에서 다르다", async () => {
    asMine();
    const mine = renderWithClient(<PortfolioPage />);
    expect(await screen.findByRole("link", { name: "뒤로" })).toBeInTheDocument();
    mine.unmount();

    routes.userId = "7";
    routes.map.set("/api/auth/me", {
      authenticated: true,
      nicknameConfirmed: true,
      user: { id: 2, nickname: "penguin2" },
    });
    routes.map.set("/api/users/7/portfolio", portfolio());
    renderWithClient(<PortfolioPage />);
    expect(await screen.findByRole("link", { name: "랭킹으로" })).toBeInTheDocument();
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
