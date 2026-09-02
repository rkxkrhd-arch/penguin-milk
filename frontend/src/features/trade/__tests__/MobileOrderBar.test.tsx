import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

const routes = vi.hoisted(() => ({ map: new Map<string, unknown>(), called: [] as string[] }));
vi.mock("@/api/client", () => ({
  AUTH_REQUIRED_EVENT: "auth:required",
  ApiError: class ApiError extends Error {},
  api: {
    get: async (path: string) => {
      routes.called.push(path);
      if (!routes.map.has(path)) throw new Error(`404 ${path}`);
      return routes.map.get(path);
    },
    // 이 화면은 아무것도 주문하지 않는다. 실수로 나가면 조용히 통과하지 말고 터지게 둔다.
    post: async (path: string) => {
      routes.called.push(path);
      throw new Error(`unexpected POST ${path}`);
    },
  },
}));

import { MobileOrderBar } from "../MobileOrderBar";

/** 미국 종목 — 바가 원화를 주로, 달러를 보조로 적는지 보려면 환율이 걸린 쪽이어야 한다. */
const PANEL = {
  market: { open: true, nextOpenAt: null, closesAt: "2026-09-02T20:00:00Z" },
  quote: { companyId: 5, price: 200, currency: "USD", asOf: "2026-09-02T07:00:00Z" },
  fx: { rate: 1384.2, asOf: "2026-09-02T02:00:00Z", stale: false },
  cashKrw: 10_000_000,
  holdingQty: 3,
  maxBuyQty: 36,
};

function renderBar() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MobileOrderBar companyId={5} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  routes.map.clear();
  routes.called.length = 0;
  routes.map.set("/api/companies/5/order-panel", PANEL);
  // 시트는 `#dialog-root`로 포털한다(layout.tsx가 실제로 그린다). 없으면 아무것도 안 뜬다.
  document.body.innerHTML = '<div id="dialog-root"></div>';
});

/**
 * T081 — 모바일 주문 진입점(`screens.md S5`·§8 S5b).
 *
 * jsdom은 `lg:hidden` 같은 CSS 폭 조건을 모른다. 그래서 "모바일에서만 보인다"는 여기서
 * 검증할 수 없고, 검증하는 것은 **바가 무엇을 보여주고 무엇을 여는가**다.
 */
describe("MobileOrderBar — 모바일 주문 진입 (T081)", () => {
  it("현재가를 원화 주·달러 보조로 보여준다", async () => {
    renderBar();

    // 200 × 1,384.2 = 276,840. 원화가 1급이고 달러는 보조다(헌법 II, FR-011)
    expect(await screen.findByText("₩276,840")).toBeInTheDocument();
    expect(screen.getByText("$200.00")).toBeInTheDocument();
  });

  it("탭하기 전에는 시트가 없다 — 바는 진입점일 뿐이다", async () => {
    renderBar();
    await screen.findByText("₩276,840");

    expect(screen.queryByRole("dialog")).toBeNull();
    // 수량·비용은 시트 안 패널의 것이다. 바에 미리 그리지 않는다.
    expect(screen.queryByText("가용현금")).toBeNull();
  });

  /**
   * 바의 `매도`는 **매도 상태로 열려야** 한다. 시트가 늘 매수로 열리면 사용자가 매도를 눌렀는데
   * 매수 화면이 서는 것이고, 돈이 반대로 움직이는 자리라 그냥 불편한 정도가 아니다.
   */
  it("매도를 누르면 매도 상태의 주문 패널이 시트로 열린다", async () => {
    renderBar();
    await screen.findByText("₩276,840");

    await userEvent.click(screen.getByRole("button", { name: "매도" }));

    const sheet = await screen.findByRole("dialog", { name: "매도" });
    expect(sheet).toBeInTheDocument();
    expect(screen.getByText("가용현금")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "매도", pressed: true })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "매수", pressed: false })).toBeInTheDocument();
  });

  it("매수를 누르면 매수 상태로 열린다", async () => {
    renderBar();
    await screen.findByText("₩276,840");

    await userEvent.click(screen.getByRole("button", { name: "매수" }));

    expect(await screen.findByRole("dialog", { name: "매수" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "매수", pressed: true })).toBeInTheDocument();
  });

  /**
   * 시트를 닫는 것은 **아무것도 바꾸지 않는다** — 확인 다이얼로그의 `취소`와 같은 규약(FR-022).
   * 여는 것 자체는 주문이 아니므로 서버로 나가는 요청도 없다.
   */
  it("ESC로 닫히고, 여닫는 동안 주문 요청이 나가지 않는다", async () => {
    renderBar();
    await screen.findByText("₩276,840");

    await userEvent.click(screen.getByRole("button", { name: "매수" }));
    await screen.findByRole("dialog", { name: "매수" });

    await userEvent.keyboard("{Escape}");

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(routes.called.some((p) => p.startsWith("/api/orders"))).toBe(false);
  });
});
