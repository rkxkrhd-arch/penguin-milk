import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

const routes = vi.hoisted(() => ({ map: new Map<string, unknown>() }));

vi.mock("@/api/client", () => {
  class ApiError extends Error {
    retryable = false;
  }
  return {
    AUTH_REQUIRED_EVENT: "auth:required",
    ApiError,
    api: {
      get: async (path: string) => {
        if (!routes.map.has(path)) throw new ApiError(`404 ${path}`);
        return routes.map.get(path);
      },
      post: async (path: string) => {
        if (!routes.map.has(path)) throw new ApiError(`404 ${path}`);
        return routes.map.get(path);
      },
    },
  };
});

vi.mock("@/lib/useRequireLogin", () => ({
  useRequireLogin: () => ({ run: (fn: () => void) => fn() }),
}));

import { OrderPanel } from "../OrderPanel";

/**
 * 마감 중 매매 (003 FR-004 · SC-013, spec Clarifications 2026-09-17).
 *
 * <p><b>이 파일이 고정하는 것은 "닫혀 있어도 눌린다"가 아니라 "무슨 값으로 체결되는지 말한다"다.</b>
 * 버튼만 열고 문구를 빠뜨리면 사용자는 자기가 보던 숫자가 실시간인 줄 알고 확정한다 — 그 상태가
 * 화면상으로는 정상이라 눈으로는 잡히지 않는다.
 */

const CLOSED_PANEL = {
  market: {
    open: false,
    nextOpenAt: "2026-09-18T00:00:00Z", // 09:00 KST
    closesAt: null,
  },
  quote: { companyId: 1, price: 71_500, currency: "KRW", asOf: "2026-09-17T06:30:00Z" },
  fx: null,
  cashKrw: 50_000_000,
  holdingQty: 0,
  maxBuyQty: 699,
  priceBasis: "close",
};

const OPEN_PANEL = {
  ...CLOSED_PANEL,
  market: { open: true, nextOpenAt: null, closesAt: "2026-09-17T06:30:00Z" },
  priceBasis: "live",
};

function renderPanel() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <OrderPanel companyId={1} />
    </QueryClientProvider>,
  );
}

/** 방향 토글의 `매수`와 제출의 `매수`는 이름이 같다 — 토글에만 `aria-pressed`가 있다. */
function submitButton(): HTMLElement {
  const found = screen
    .getAllByRole("button", { name: "매수" })
    .find((button) => !button.hasAttribute("aria-pressed"));
  if (!found) throw new Error("매수 제출 버튼을 찾지 못했다");
  return found;
}

beforeEach(() => {
  routes.map.clear();
  document.body.innerHTML = '<div id="dialog-root"></div>';
});

describe("장 마감 중 주문 패널", () => {
  it("버튼이 활성이다 — 마감은 더 이상 매매를 막지 않는다", async () => {
    routes.map.set("/api/companies/1/order-panel", CLOSED_PANEL);
    renderPanel();

    await screen.findByText("가용현금");
    expect(submitButton()).toBeEnabled();
  });

  it("다음 개장만 적는다 — `장 마감`도 체결 금액도 패널에 두지 않는다", async () => {
    routes.map.set("/api/companies/1/order-panel", CLOSED_PANEL);
    renderPanel();

    expect(await screen.findByText("다음 개장 09:00 (한국시간)")).toBeInTheDocument();
    // 버튼이 활성인 채로 `장 마감`이 서면 "닫혔는데 왜 눌리지"가 된다.
    expect(screen.queryByText(/장 마감/)).toBeNull();
    // 금액은 바로 위 `현재가` 줄이 이미 보여 준다 — 한 화면에 같은 숫자를 두 번 적지 않는다.
    expect(screen.queryByText(/으로 체결됩니다/)).toBeNull();
  });

  it("장중에는 마감 안내가 없다 — 경계가 반대편에서도 선다", async () => {
    routes.map.set("/api/companies/1/order-panel", OPEN_PANEL);
    renderPanel();

    await screen.findByText("가용현금");
    expect(screen.queryByText(/다음 개장/)).toBeNull();
  });

  it("현재가를 못 받으면 마감 중에도 막힌다 — 마감 중 체결도 값이 있을 때만 성립한다", async () => {
    routes.map.set("/api/companies/1/order-panel", { ...CLOSED_PANEL, quote: null });
    renderPanel();

    // 문구는 003 스펙이 정한 것이다(Acceptance 6 · Edge Cases) — 잠긴 버튼의 이유를 말한다.
    await screen.findByText("현재가를 불러올 수 없어 주문할 수 없습니다");
    expect(submitButton()).toBeDisabled();
  });

  it("확인 다이얼로그가 실시간이 아님을 다시 말한다 — 사용자가 마지막으로 보는 곳이다", async () => {
    const user = userEvent.setup();
    routes.map.set("/api/companies/1/order-panel", CLOSED_PANEL);
    routes.map.set("/api/orders/preview", {
      clientOrderId: "uuid-close-1",
      company: { id: 1, name: "삼성전자", ticker: "005930", currency: "KRW", industry: "semiconductor" },
      side: "buy",
      qty: 1,
      priceLocal: 71_500,
      amountKrw: 71_500,
      feeKrw: 11,
      taxKrw: 0,
      settleKrw: 71_511,
      cashAfterKrw: 50_000_000 - 71_511,
      fx: null,
      marketInfo: ["09:00–15:30(한국시간)에 거래되고, 그 밖의 시간에는 마지막으로 거래된 가격에 체결됩니다", "b", "c"],
      capitalGains: null,
      priceBasis: "close",
    });

    renderPanel();
    await screen.findByText("가용현금");
    await user.click(submitButton());

    const dialog = await screen.findByRole("dialog", { name: "매수 확인" });
    expect(dialog).toHaveTextContent("체결가는 마지막으로 거래된 가격입니다");
    /*
     * ★ **"종가"라고 적으면 안 된다.** 국내장은 16:00~18:00에 시간외단일가가 돌아 마감 뒤에도
     * 값이 움직이고 그 가격에 체결된다(2026-09-17 실측: 15:31 252,500 → 16:42 254,000에 체결).
     * 그 구간에 종가라고 적으면 화면이 말과 다른 값으로 체결한다.
     */
    expect(dialog).not.toHaveTextContent("종가");
  });
});
