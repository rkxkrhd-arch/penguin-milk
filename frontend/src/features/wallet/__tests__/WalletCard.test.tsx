import { render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

// 조회 계층을 통째로 갈아끼운다 — fetch를 흉내 내는 것보다 경로별 응답이 분명하다(Header.test와 같은 방식).
// `called`를 기록하는 이유는 아래 비로그인 테스트다(AGENTS.md §9 — 렌더 결과가 아니라 일어난 일을 단언한다).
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

import { WalletCard } from "../WalletCard";

const NVDA = {
  company: { id: 2, market: "US", code: "NVDA", name: "엔비디아", industry: "semiconductor", currency: "USD" },
  qty: 3,
  avgPriceLocal: 380.5,
  avgFxRate: 1300,
  priceLocal: 412.3,
  valueKrw: 1_608_588,
  pnlKrw: 152_588,
  pnlPct: 10.48,
  priceEffectKrw: 124_000,
  fxEffectKrw: 28_588,
  weightPct: 15.71,
};

const SAMSUNG = {
  company: { id: 1, market: "KR", code: "005930", name: "삼성전자", industry: "semiconductor", currency: "KRW" },
  qty: 10,
  avgPriceLocal: 70_356,
  avgFxRate: 1,
  priceLocal: 71_200,
  valueKrw: 712_000,
  pnlKrw: 8_440,
  pnlPct: 1.2,
  priceEffectKrw: 8_440,
  fxEffectKrw: 0,
  weightPct: 6.95,
};

/** `screens.md S10`의 검산 값 — 총자산 10,240,000 · 손익 +2.40% · 환율 효과 +12,000. */
const WALLET = {
  totalAssetKrw: 10_240_000,
  cashKrw: 7_919_412,
  stockKrw: 2_320_588,
  pnlKrw: 240_000,
  pnlPct: 2.4,
  priceEffectKrw: 228_000,
  fxEffectKrw: 12_000,
  cashRatioPct: 77.34,
  fx: { rate: 1384.2, asOf: "2026-09-01T02:00:00Z", stale: false },
  asOf: "2026-09-01T02:00:00Z",
  positions: [NVDA, SAMSUNG],
};

function renderCard() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <WalletCard />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  routes.map.clear();
  routes.called.length = 0;
  routes.map.set("/api/auth/me", {
    authenticated: true,
    nicknameConfirmed: true,
    user: { id: 1, nickname: "펭귄" },
  });
  routes.map.set("/api/wallet", WALLET);
});

describe("WalletCard — 지갑 (T057, FR-012·013)", () => {
  it("총 평가자산·손익·환율 효과를 서버 값 그대로 보여준다", async () => {
    renderCard();

    expect(await screen.findByText("₩10,240,000")).toBeInTheDocument();
    expect(screen.getByText("+2.40% (+₩240,000)")).toBeInTheDocument();
    // 환율 효과는 별도 행이다 — 총 손익 안에 섞어 두지 않는다(screens.md S10).
    // 라벨까지 함께 본다: 값만 단언하면 `손익에 더해지는 것`으로 읽히는 라벨로 바뀌어도 통과한다.
    expect(screen.getByText("손익 중 환율 효과")).toBeInTheDocument();
    expect(screen.getByText("+₩12,000")).toBeInTheDocument();
  });

  /**
   * 자산 비율은 `현금 / 주식` 두 조각이 아니라 <b>현금 + 업종별</b>이다 — "주식 23%"는 무엇을
   * 들고 있는지 말하지 않는다. 묶는 규칙 자체는 `AssetMix`의 테스트가 지키고, 여기서는
   * <b>지갑이 그 컴포넌트에 자기 보유를 넘기는지</b>를 본다.
   */
  /**
   * <b>화면은 카드 한 장이다</b>(2026-09-08 사용자 결정). 표면을 세는 것은 렌더 결과가 아니라
   * 그 결정 자체다 — 어느 구획이 자기 카드를 되찾으면 이 단언이 먼저 빨개진다.
   * 구획을 나누는 것은 표면이 아니라 구분선이다(005 FR-027).
   */
  it("화면이 카드 한 장이다 — 자산 구성도 보유 종목도 같은 표면 안에 있다", async () => {
    const { container } = renderCard();
    await screen.findByText("₩10,240,000");

    const cards = container.querySelectorAll(".glass");
    expect(cards).toHaveLength(1);

    const card = cards[0] as HTMLElement;
    /*
     * 범례 줄로 확인한다 — 한 카드가 되면서 `반도체`가 범례와 보유 줄의 업종 배지 양쪽에
     * 있으므로, 글자만 찾으면 어느 쪽을 본 것인지 알 수 없다.
     *
     * 엔비디아 15.71 + 삼성전자 6.95, 둘 다 반도체다. 서버가 총자산으로 나눠 준 몫을 묶기만 한다.
     */
    expect(within(card).getByText("22.66%").closest("li")).toHaveTextContent("반도체22.66%");
    expect(within(card).getByText("77.34%").closest("li")).toHaveTextContent("현금77.34%");
    expect(within(card).queryByText("자동차")).toBeNull();
    expect(within(card).getByRole("heading", { name: "보유 종목" })).toBeInTheDocument();

    // 금액 줄은 지갑에만 있다 — 내 현금이라 보여 줘도 된다(FR-015는 타인 열람 규칙이다)
    expect(within(card).getByText("현금 ₩7,919,412 · 주식 ₩2,320,588")).toBeInTheDocument();
  });

  it("보유 목록은 미국 종목만 달러를 병기한다", async () => {
    renderCard();

    const nvda = (await screen.findByText("엔비디아")).closest("li")!;
    expect(nvda).toHaveTextContent("3주");
    expect(nvda).toHaveTextContent("₩1,608,588");
    expect(nvda).toHaveTextContent("$412.30");

    const samsung = screen.getByText("삼성전자").closest("li")!;
    expect(samsung).toHaveTextContent("₩712,000");
    expect(samsung.textContent).not.toMatch(/\$/);
  });

  it("보유 목록은 비중이 큰 것부터다 — 응답 순서를 그대로 쓰지 않는다", async () => {
    // 응답은 엔비디아(15.71) → 삼성전자(6.95) 순이지만, 화면 순서의 근거는 비중이다.
    routes.map.set("/api/wallet", { ...WALLET, positions: [SAMSUNG, NVDA] });

    renderCard();

    const list = (await screen.findByRole("heading", { name: "보유 종목" })).closest("section")!;
    expect(within(list).getAllByRole("link").map((a) => a.textContent)).toEqual([
      expect.stringContaining("엔비디아"),
      expect.stringContaining("삼성전자"),
    ]);
  });

  /**
   * S9 포트폴리오의 보유 줄과 같은 규칙이다 — 같은 보유가 한쪽 화면에서만 눌리면 그것도
   * 두 화면이 갈리는 것이다(`HoldingsList.test`의 같은 이름 테스트와 짝이다).
   */
  it("보유 줄 전체가 그 종목 상세로 가는 링크다 — 업종 배지도 그 안에 있다", async () => {
    renderCard();

    const row = await screen.findByRole("link", { name: /엔비디아/ });
    expect(row).toHaveAttribute("href", "/stocks/2");
    expect(within(row).getByText("반도체")).toBeInTheDocument();
  });

  /**
   * 가드가 실제로 작동하는지를 본다 — 렌더된 문구가 아니라 **호출되지 않았다는 사실**을 단언한다.
   * `useWallet(authenticated)`의 `enabled`를 지우면 비로그인 401이 `auth:required`를 쏘아
   * 아무것도 누르지 않은 사용자에게 로그인 다이얼로그가 뜬다(AGENTS.md §4·§9, FR-007).
   */
  it("비로그인은 지갑을 조회하지 않고 안내만 낸다", async () => {
    routes.map.set("/api/auth/me", { authenticated: false, nicknameConfirmed: false, user: null });

    renderCard();

    expect(await screen.findByText(/로그인하면 내 지갑을 볼 수 있어요/)).toBeInTheDocument();
    expect(routes.called).not.toContain("/api/wallet");
    expect(screen.queryByText("보유 종목")).toBeNull();
  });

  /**
   * 나가는 길은 조회 결과 <b>밖</b>에 있다(S9와 같은 자리). 조회에 성공했을 때만 그리면
   * 실패·조회 중·비로그인 화면에서 사라지는데, 나갈 길이 가장 필요한 것이 그 세 경우다.
   * 그래서 <b>지갑이 그려지지 않는 상태</b>에서 단언한다 — 본문 안으로 옮기면 빨개진다.
   */
  it("뒤로 가는 링크는 지갑이 안 그려지는 상태에도 남는다", async () => {
    routes.map.set("/api/auth/me", { authenticated: false, nicknameConfirmed: false, user: null });

    renderCard();

    // 온 길로 돌아가되(`history`), 앞 기록이 없을 때 갈 곳이 `/news`다(010 FR-013) —
    // `/`는 서비스 소개 화면이라 앱 안에서 지갑을 열었던 사람을 보낼 자리가 아니다.
    // 동작 자체는 `BackLink` 테스트가 본다.
    expect(await screen.findByRole("link", { name: "뒤로" })).toHaveAttribute("href", "/news");
  });
});
