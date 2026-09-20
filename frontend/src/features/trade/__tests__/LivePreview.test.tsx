import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const routes = vi.hoisted(() => ({
  map: new Map<string, unknown>(),
  posts: [] as { path: string; body: Record<string, unknown> }[],
}));

// 실패는 반드시 `ApiError`로 던진다 — `refreshFailed`가 `instanceof ApiError`로 판정하므로
// 평범한 Error를 던지면 갱신 실패 테스트가 **엉뚱한 이유로** 통과한다.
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
      post: async (path: string, body: Record<string, unknown>) => {
        routes.posts.push({ path, body });
        if (!routes.map.has(path)) throw new ApiError(`404 ${path}`);
        return routes.map.get(path);
      },
    },
  };
});

// 로그인 게이팅(C2)은 이 테스트의 관심사가 아니다 — 통과시키고 금액만 본다.
vi.mock("@/lib/useRequireLogin", () => ({
  useRequireLogin: () => ({ run: (fn: () => void) => fn() }),
}));

import { ORDER_PREVIEW_POLL_MS } from "@/lib/trade";
import { OrderPanel } from "../OrderPanel";

/** 국내 종목 — 환율이 끼면 무엇이 바뀌어 금액이 움직였는지 흐려진다. */
const PANEL = {
  market: { open: true, nextOpenAt: null, closesAt: "2026-09-08T06:30:00Z" },
  quote: { companyId: 1, price: 276_000, currency: "KRW", asOf: "2026-09-08T02:00:00Z" },
  fx: null,
  cashKrw: 50_000_000,
  holdingQty: 101,
  maxBuyQty: 181,
};

/**
 * 2주 매도 견적. 비용 537원(수수료 41 + 거래세 496)은 고정으로 두고 **가격만** 움직인다.
 *
 * <p>수량이 1이면 `주문금액`이 현재가와 같은 숫자가 되어 화면에 같은 문자열이 둘 생긴다 —
 * 어느 줄을 보고 통과했는지 알 수 없는 테스트가 된다. 2주로 두면 가격·주문금액·총 입금액이
 * 서로 다른 값이라 단언이 한 줄만 가리킨다.
 */
const previewAt = (priceLocal: number, clientOrderId: string) => ({
  clientOrderId,
  company: { id: 1, name: "삼성전자", ticker: "005930", currency: "KRW", industry: "semiconductor" },
  side: "sell",
  qty: 2,
  priceLocal,
  amountKrw: priceLocal * 2,
  feeKrw: 41,
  taxKrw: 496,
  settleKrw: priceLocal * 2 - 537,
  cashAfterKrw: 50_000_000 + priceLocal * 2 - 537,
  fx: null,
  marketInfo: [],
  capitalGains: null,
});

function renderPanel() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <OrderPanel companyId={1} initialSide="sell" />
    </QueryClientProvider>,
  );
}

/**
 * 방향 토글의 `매도`와 주문 제출의 `매도`는 이름이 같다. 토글에만 `aria-pressed`가 있어
 * 그것으로 가른다 — 토글을 눌러 봐야 확인 창은 열리지 않는다.
 */
function submitButton(): HTMLElement {
  const found = screen
    .getAllByRole("button", { name: "매도" })
    .find((button) => !button.hasAttribute("aria-pressed"));
  if (!found) throw new Error("매도 제출 버튼을 찾지 못했다");
  return found;
}

/** 패널 도착을 기다린 뒤 2주로 올려 확인 창을 연다 — 견적 픽스처의 수량과 맞춘다. */
async function openConfirmDialog() {
  await screen.findByText("가용현금");
  await user.click(screen.getByRole("button", { name: "수량 늘리기" }));
  await user.click(submitButton());
  await screen.findByRole("dialog", { name: "매도 확인" });
}

let user: ReturnType<typeof userEvent.setup>;

beforeEach(() => {
  // `shouldAdvanceTime`이 없으면 RTL의 `findBy*`가 쓰는 타이머까지 멈춰서 **첫 대기부터**
  // 영원히 걸린다 — 폴링을 앞으로 감으려고 켠 가짜 시계가 화면 도착을 기다리는 쪽을 죽인다.
  // 이 옵션은 실제 시간이 흐르는 만큼 가짜 시계도 같이 밀어 주므로 둘이 공존한다.
  vi.useFakeTimers({ shouldAdvanceTime: true });
  user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  routes.map.clear();
  routes.posts.length = 0;
  routes.map.set("/api/companies/1/order-panel", PANEL);
  routes.map.set("/api/orders/preview", previewAt(276_000, "uuid-1"));
  // 다이얼로그는 `#dialog-root`로 포털한다(layout.tsx가 실제로 그린다). 없으면 아무것도 안 뜬다.
  document.body.innerHTML = '<div id="dialog-root"></div>';
});

afterEach(() => {
  vi.useRealTimers();
});

/**
 * 확인 창의 시세 연동 — **창을 열어 둔 채 시간이 지나면 화면의 금액이 지금 시세를 가리켜야 한다.**
 *
 * <p>여기서 지키는 것은 두 가지다. 하나는 다섯 줄이 **같은 견적**에서 나온다는 것(가격만 갱신하면
 * 수수료·총액이 옛 가격의 것으로 남는다), 다른 하나는 확정이 **마지막으로 본 견적**을 보낸다는 것이다.
 * 견적을 다시 상태로 복사해 얼려 두는 순간 아래 두 번째 테스트가 빨개진다.
 */
describe("확인 다이얼로그 — 열어 둔 동안 시세를 따라간다", () => {
  it("가격이 바뀌면 총 입금액도 같은 견적으로 함께 바뀐다", async () => {
    renderPanel();
    await openConfirmDialog();

    expect(screen.getByText(/2주 × ₩276,000/)).toBeInTheDocument();
    expect(screen.getByText("₩551,463")).toBeInTheDocument(); // 552,000 − 537

    routes.map.set("/api/orders/preview", previewAt(278_000, "uuid-2"));
    await vi.advanceTimersByTimeAsync(ORDER_PREVIEW_POLL_MS);

    expect(await screen.findByText(/2주 × ₩278,000/)).toBeInTheDocument();
    // 가격 줄만 갈리고 비용이 옛 견적에 남으면 여기가 551,463에서 멈춰 있다.
    expect(screen.getByText("₩555,463")).toBeInTheDocument();
    expect(screen.queryByText("₩551,463")).toBeNull();
  });

  /**
   * 폴링이 `clientOrderId`를 새로 발급하므로, 확정은 **화면에 서 있는 견적**의 것을 보내야 한다.
   * 첫 견적의 id를 계속 들고 있으면 사용자가 본 금액과 다른 견적이 체결된다.
   */
  it("확정은 마지막으로 받은 견적의 clientOrderId를 보낸다", async () => {
    renderPanel();
    await openConfirmDialog();

    routes.map.set("/api/orders/preview", previewAt(278_000, "uuid-2"));
    await vi.advanceTimersByTimeAsync(ORDER_PREVIEW_POLL_MS);
    await screen.findByText(/2주 × ₩278,000/);

    // `/api/orders`는 일부러 map에 두지 않는다 — 확인하려는 것은 **무엇을 보냈는가**이고,
    // 체결 결과 다이얼로그는 이 테스트의 관심사가 아니다.
    await user.click(screen.getByRole("button", { name: "매도 확정" }));

    const placed = routes.posts.filter((post) => post.path === "/api/orders");
    expect(placed).toHaveLength(1);
    expect(placed[0].body.clientOrderId).toBe("uuid-2");
  });

  /**
   * 갱신 실패는 **카드를 죽이지 않는다**(FR-029). 금액은 마지막으로 받은 값이 그대로 서 있고,
   * 그것이 지금 시세가 아니라는 사실만 한 줄로 알린다.
   */
  it("갱신에 실패해도 마지막 금액을 세워 두고 사실만 알린다", async () => {
    renderPanel();
    await openConfirmDialog();

    routes.map.delete("/api/orders/preview");
    await vi.advanceTimersByTimeAsync(ORDER_PREVIEW_POLL_MS);

    expect(await screen.findByText(/갱신하지 못했습니다/)).toBeInTheDocument();
    expect(screen.getByText("₩551,463")).toBeInTheDocument();
    // 확정 버튼은 살아 있다 — 값이 있고, 막을지 말지는 서버가 정한다.
    expect(screen.getByRole("button", { name: "매도 확정" })).toBeEnabled();
  });

  it("취소하면 주문이 나가지 않는다", async () => {
    renderPanel();
    await openConfirmDialog();

    await user.click(screen.getByRole("button", { name: "취소" }));

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(routes.posts.some((post) => post.path === "/api/orders")).toBe(false);
  });
});
