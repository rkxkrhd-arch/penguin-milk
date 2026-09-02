import { render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({
  default: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));

const routes = vi.hoisted(() => ({ map: new Map<string, unknown>(), called: [] as string[] }));

/**
 * 목이 **진짜 `ApiError`를 던진다.** 평범한 `Error`를 던지면 `AreaState`의
 * `error instanceof ApiError ? error.retryable : true`가 늘 `true`로 떨어져
 * **재시도 불가 분기가 한 번도 안 돈다** — 그런데 `/api/companies/{id}`의 404는 실제로
 * `retryable: false`다(`AreaState.tsx` 주석). 목이 그걸 못 흉내 내면 테스트는 실물과 다른
 * 화면을 통과시킨다.
 */
vi.mock("@/api/client", () => {
  class ApiError extends Error {
    retryable: boolean;
    constructor(retryable: boolean) {
      super("api error");
      this.retryable = retryable;
    }
  }
  return {
    ApiError,
    api: {
      get: async (path: string) => {
        routes.called.push(path);
        // 등록하지 않은 경로 = 404. 계약대로 재시도 불가다.
        if (!routes.map.has(path)) throw new ApiError(false);
        return routes.map.get(path);
      },
    },
  };
});

import { StockDetailShell } from "../StockDetailShell";

/**
 * T027 조립 검증 — **영역 넷이 각자 조회하고 각자 실패한다**(FR-028).
 *
 * 화면 하나를 한 번의 조회로 묶고 싶어지는 순간이 온다. 그러면 지표 하나가 죽을 때 차트까지
 * 사라지고 FR-028(*"어떤 조회가 실패하면 그 영역만 다시 시도"*)이 깨진다. 아래 두 번째
 * 테스트가 정확히 그것을 잡는다 — 헤더만 죽이고 차트가 사는지 본다.
 */

const FX = { rate: 1384.2, asOf: "2026-09-02T02:00:00Z", stale: false };

/** 실제 `/api/companies/5` 응답 모양 (2026-09-02 seed). */
const DETAIL = {
  company: { id: 5, market: "US", code: "NVDA", name: "엔비디아", industry: "semiconductor", currency: "USD" },
  quote: { companyId: 5, price: 205.8345, currency: "USD", asOf: "2026-09-02T07:00:00Z", delayedMinutes: 15, changePct: 2.4, prevClose: 201.0109 },
  priceKrw: 284_916,
  week52: { high: 233.619, low: 176.1129, fromHighPct: -11.8931 },
  fx: FX,
};

/**
 * 실제 `/api/companies/5/chart?range=3M` 응답 모양. **앞 두 봉은 `ma60`이 null**이다 —
 * seed가 90거래일뿐이라 3M(122봉 요청)에서 선행이 모자란 구간이 그렇게 온다(T015 주석).
 * 그 구간에서 MA60 선이 앞으로 이어지지 않는 것이 FR-010이다.
 */
const CHART = {
  range: "3M",
  bars: [
    { date: "2026-08-05", close: 197.2352, volume: 1_238_904, ma20: 220.2301, ma60: null, volumeAvg20: null, volumeRatio: null, spike: false },
    { date: "2026-08-06", close: 199.1, volume: 1_400_000, ma20: 219.5, ma60: null, volumeAvg20: null, volumeRatio: null, spike: false },
    { date: "2026-08-07", close: 201.4, volume: 3_500_000, ma20: 218.2, ma60: 209.1551, volumeAvg20: 1_300_000, volumeRatio: 2.69, spike: true },
    { date: "2026-09-02", close: 205.8345, volume: 644_324, ma20: 188.2372, ma60: 200.1763, volumeAvg20: 1_143_978.5, volumeRatio: 0.5632, spike: false },
  ],
};

function renderShell() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <StockDetailShell companyId={5} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  routes.map.clear();
  routes.called.length = 0;
  routes.map.set("/api/fx/usdkrw", FX);
});

describe("StockDetailShell — T027 조립", () => {
  it("헤더와 차트가 같은 화면에서 각자 도착한다", async () => {
    routes.map.set("/api/companies/5", DETAIL);
    routes.map.set("/api/companies/5/chart?range=3M", CHART);

    const { container } = renderShell();

    // 헤더 — 원화가 주, 달러가 보조 (FR-008)
    expect(await screen.findByText("₩284,916")).toBeInTheDocument();
    expect(screen.getByText("$205.83")).toBeInTheDocument();
    expect(screen.getByText("+2.40%")).toBeInTheDocument();
    expect(screen.getByText("52주 최고 대비 -11.9%")).toBeInTheDocument();

    // 차트 — 가격 라인과 거래량 막대가 실제로 그려진다
    await waitFor(() => expect(container.querySelectorAll("polyline").length).toBeGreaterThan(0));
    expect(container.querySelectorAll("g > rect:first-of-type")).toHaveLength(CHART.bars.length);
  });

  /**
   * ★ FR-028 — **한 영역이 실패해도 나머지는 산다.**
   * 헤더 조회만 404로 두고 차트는 정상으로 둔다. 실패를 화면 전체로 올리면 이 테스트가 깨진다.
   */
  it("헤더 조회가 실패해도 차트는 그려진다", async () => {
    // `/api/companies/5`를 등록하지 않는다 → 목이 404를 던진다
    routes.map.set("/api/companies/5/chart?range=3M", CHART);

    const { container } = renderShell();

    await waitFor(() => expect(container.querySelectorAll("polyline").length).toBeGreaterThan(0));

    const header = screen.getByLabelText("현재가");
    expect(within(header).getByRole("status")).toBeInTheDocument(); // RetryCard
    // 404는 `retryable: false`다 — 다시 눌러도 같은 답이므로 버튼을 주지 않는다.
    expect(within(header).queryByRole("button", { name: /다시 시도/ })).toBeNull();
    expect(screen.queryByText("₩284,916")).toBeNull();
    // 차트 영역은 오류 카드가 아니다
    expect(within(screen.getByLabelText("차트")).queryByRole("status")).toBeNull();
  });

  it("차트 조회가 실패해도 헤더는 그려진다", async () => {
    routes.map.set("/api/companies/5", DETAIL);

    renderShell();

    expect(await screen.findByText("₩284,916")).toBeInTheDocument();
    await waitFor(() =>
      expect(within(screen.getByLabelText("차트")).getByRole("status")).toBeInTheDocument(),
    );
  });

  /**
   * ★ MA60이 앞 구간 null인데 선이 이어지면 안 된다 (FR-010).
   * 계열 셋(가격·MA20·MA60) 중 MA60만 앞이 비어 있으므로, 끊는 규칙이 살아 있으면
   * MA60 polyline의 첫 x가 0보다 크다.
   */
  it("선행이 모자란 MA60은 있는 구간부터 그린다 — 앞으로 잇지 않는다", async () => {
    routes.map.set("/api/companies/5", DETAIL);
    routes.map.set("/api/companies/5/chart?range=3M", CHART);

    const { container } = renderShell();
    await waitFor(() => expect(container.querySelectorAll("polyline").length).toBeGreaterThan(0));

    const ma60 = [...container.querySelectorAll("polyline")].find((p) =>
      p.getAttribute("class")?.includes("stroke-line-faint"),
    );
    expect(ma60).toBeDefined();

    const firstX = Number(ma60!.getAttribute("points")!.split(",")[0]);
    expect(firstX).toBeGreaterThan(0);
  });

  /** 002는 주문 패널을 호출하지 않는다 (FR-025 · contracts/README.md §1). */
  it("003 소유 경로를 부르지 않는다", async () => {
    routes.map.set("/api/companies/5", DETAIL);
    routes.map.set("/api/companies/5/chart?range=3M", CHART);

    renderShell();
    await screen.findByText("₩284,916");

    expect(routes.called.some((p) => p.includes("order-panel"))).toBe(false);
    // 헌법 III — 환율 원천을 직접 부르지 않는다. `useFx()` 하나만 지난다.
    expect(routes.called.filter((p) => p.startsWith("/api/fx/"))).toEqual(["/api/fx/usdkrw"]);
    expect(routes.called.some((p) => p.startsWith("/api/quotes"))).toBe(false);
  });
});
