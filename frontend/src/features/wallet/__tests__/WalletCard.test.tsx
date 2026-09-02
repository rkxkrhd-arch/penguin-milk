import { render, screen } from "@testing-library/react";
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
    // 환율 효과는 별도 행이다 — 총 손익 안에 섞어 두지 않는다(screens.md S10)
    expect(screen.getByText("+₩12,000")).toBeInTheDocument();
  });

  it("현금/주식 비율은 서버가 준 cashRatioPct에서 온다", async () => {
    renderCard();

    // 77.34% → 77% · 나머지가 주식 23%. 프론트는 비율을 다시 계산하지 않는다(헌법 III)
    expect(await screen.findByRole("img", { name: "현금 77% · 주식 23%" })).toBeInTheDocument();
    expect(screen.getByText("현금 ₩7,919,412 · 주식 ₩2,320,588")).toBeInTheDocument();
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
});
