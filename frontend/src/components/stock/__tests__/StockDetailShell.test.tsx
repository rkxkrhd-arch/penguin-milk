import { render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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
    // 003 `OrderPanel`이 이 상수를 import한다(T079 마운트). 목에 없으면 import 단계에서 터진다.
    AUTH_REQUIRED_EVENT: "auth:required",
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

import { createPollingTransport } from "@/lib/quotes/transport";
import { resetQuotes, setQuoteTransportFactory } from "@/lib/quotes/quoteStore";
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

/**
 * 003 주문 패널의 자체 조회 응답(T079). 패널은 `GET /api/companies/{id}/order-panel` 하나로
 * 자기가 필요한 것을 전부 가져온다 — 002가 넘기는 props가 없다.
 *
 * <p><b>현재가를 헤더(205.8345)와 일부러 다르게, 그리고 `asOf`를 1분 이르게 둔다.</b>
 * 패널의 폴링은 60초라(003 `ORDER_PANEL_POLL_MS`) 실제로도 이 응답의 시세가 상세 응답보다
 * 낡아 있는 경우가 흔하다. 화면은 둘 중 <b>`asOf`가 늦은 쪽</b>을 그린다
 * (`lib/quotes/merge.ts`) — 그래서 이 값은 화면에 나오지 않아야 한다.
 *
 * <p>⚠️ 예전에는 `asOf`가 둘 다 같았다. 그때는 헤더와 패널이 각자 자기 응답을 그려서 한 화면에
 * 두 개의 현재가가 있었고, 이 픽스처의 주석도 *"실제로도 두 응답은 서로 다른 시점의 시세일 수
 * 있다"*로 그것을 인정하고 있었다. 그 어긋남을 없앤 것이 시세 스토어다.
 */
const ORDER_PANEL = {
  market: { open: true, nextOpenAt: null, closesAt: "2026-09-02T20:00:00Z" },
  quote: { companyId: 5, price: 200, currency: "USD", asOf: "2026-09-02T06:59:00Z" },
  fx: FX,
  cashKrw: 10_000_000,
  holdingQty: 0,
  maxBuyQty: 36,
};

/**
 * 시세 폴링(`lib/quotes/transport.ts`)이 받아 오는 값.
 *
 * **상세 응답과 같은 `asOf`·같은 숫자다.** 이 테스트가 보는 것은 조립이지 갱신이 아니라서,
 * 폴링이 화면의 숫자를 바꾸면 조립 단언이 전부 흔들린다. 더 새 값이 왔을 때 화면이 따라가는지는
 * `PriceHeader.test.tsx`가 따로 잠근다.
 */
const QUOTE = DETAIL.quote;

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
  routes.map.set("/api/companies/5/order-panel", ORDER_PANEL);
  routes.map.set("/api/quotes/5", QUOTE);
  /*
   * **전송을 폴링으로 못 박는다.** 기본값은 웹소켓인데(011) jsdom에는 붙을 서버가 없어서
   * 시세 요청이 아예 나가지 않는다. 그러면 아래의 "출처가 갈리지 않는다"가 0건을 보고 조용히
   * 통과해 버린다 — 규칙은 살아 있는데 검사가 죽는다.
   *
   * 여기서 보려는 것은 전송 방식이 아니라 **한 화면의 세 컴포넌트가 각자 부르지 않는가**이고,
   * 그것은 요청이 실제로 나가는 전송으로 봐야 보인다. 소켓 자체는
   * `lib/quotes/__tests__/socketTransport.test.ts`가 따로 잠근다.
   */
  setQuoteTransportFactory(createPollingTransport);
});

afterEach(() => {
  resetQuotes();
});

describe("StockDetailShell — T027 조립", () => {
  it("헤더와 차트가 같은 화면에서 각자 도착한다", async () => {
    routes.map.set("/api/companies/5", DETAIL);
    routes.map.set("/api/companies/5/chart?range=3M", CHART);

    const { container } = renderShell();

    // 헤더 — 원화가 주, 달러가 보조 (FR-008)
    expect(await screen.findByText("₩284,916")).toBeInTheDocument();
    /*
     * 헤더 안으로 좁혀서 본다. 시세 스토어가 생긴 뒤로 하단 주문 바도 **같은 현재가**를
     * 그리므로 화면 전체에서는 `$205.83`이 둘이다 — 그것이 이 변경의 목적이고,
     * 아래 "한 화면의 현재가는 하나다" 테스트가 그 사실을 직접 단언한다.
     */
    const header = screen.getByLabelText("현재가");
    expect(within(header).getByText("$205.83")).toBeInTheDocument();
    expect(within(header).getByText("+2.40%")).toBeInTheDocument();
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
    /*
     * 헤더 영역 안으로 좁혀서 본다. 상세 조회가 죽어도 **하단 주문 바는 살아 있고**, 시세
     * 스토어가 폴링으로 받아 온 같은 현재가를 그린다 — 화면 전체를 보면 `₩284,916`이 거기
     * 남아 있다. 그것이 FR-028이 말한 "영역별 실패"이므로 여기서 볼 것은 헤더뿐이다.
     */
    expect(within(header).queryByText("₩284,916")).toBeNull();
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

  /**
   * 002의 영역들은 자기 것만 부른다 (FR-025 · contracts/README.md §1 · 헌법 III).
   *
   * ⚠️ **2026-09-02 T079로 바뀐 단언이 하나 있다.** 원래 이 테스트는 `order-panel`이
   * **호출되지 않는 것**을 단언했다. 003 `OrderPanel`이 이 화면에 붙으면서 호출 자체는
   * 생겼는데, 부르는 주체는 002 코드가 아니라 **패널 자신**이다(002는 props를 넘기지 않는다).
   * 원래 의도인 소유 분리는 그대로이므로, 호출 주체를 아래 T079 describe가 이어서 지킨다.
   *
   * ⚠️ **2026-09-13에 시세 쪽 단언이 바뀌었다.** 원래는 `/api/quotes`가 **한 번도 불리지
   * 않는 것**을 단언했다(`contracts/README.md §1` — *"002는 `CompanyDetail.quote`로 받는다"*).
   * 그 규칙은 상세 응답이 시세의 유일한 출처이던 때의 것이고, 그 구조에서는 헤더에 폴링이 없어
   * **화면을 연 시점의 값에 멈춰 있었다.** 같은 화면의 주문 패널은 60초마다 갱신되므로 두
   * 현재가가 최대 1분까지 벌어졌다.
   *
   * 그래서 환율과 **같은 형태로** 완화했다. 환율도 *"직접 호출 금지"*였다가 `useFx()` 하나만
   * 지나는 것으로 바뀌었고(아래 첫 단언이 그 결과다), 시세는 `useQuote()` 하나만 지난다.
   * 금지가 지키려던 것은 "출처가 여럿이 되지 않는 것"이었지 호출 횟수가 아니다.
   */
  it("환율도 시세도 훅 하나만 지난다 — 출처가 갈리지 않는다", async () => {
    routes.map.set("/api/companies/5", DETAIL);
    routes.map.set("/api/companies/5/chart?range=3M", CHART);

    renderShell();
    await screen.findByText("₩284,916");

    /*
     * 헌법 III — 환율 원천을 직접 부르지 않는다.
     *
     * **2026-09-16에 기댓값이 한 건에서 0건으로 바뀜다.** 기준환율 줄이 헤더에서
     * 목록 위 카드(`FxCard`)로 올라가면서 이 껍데기는 환율을 아예 부르지 않는다.
     * 지키는 규칙은 그대로다: 여기서 환율 경로가 한 건이라도 나가면 원천이 둘로 갈린다.
     */
    expect(routes.called.filter((p) => p.startsWith("/api/fx/"))).toEqual([]);

    /*
     * 시세는 `useQuote()` 하나만 지난다. 이 화면에서 현재가를 그리는 곳은 셋인데
     * (`PriceHeader`·`OrderPanel`·`MobileOrderBar`) 그중 어느 하나가 자기 몫을 따로 부르기
     * 시작하면 **다른 종목 번호나 다른 모양의 경로가 여기 섞인다.** 구독을 한 벌로 모으는
     * 규칙 자체는 `lib/quotes/__tests__/quoteStore.test.ts`가 호출 수까지 세어 잠근다.
     */
    const quoteCalls = routes.called.filter((p) => p.startsWith("/api/quotes"));
    expect(quoteCalls.length).toBeGreaterThan(0);
    expect(new Set(quoteCalls)).toEqual(new Set(["/api/quotes/5"]));
  });

  /**
   * ★ 이 변경의 목적. 헤더와 하단 주문 바가 **같은 현재가**를 그린다.
   *
   * 폴링이 상세·주문 패널 어느 쪽보다도 새 값을 들고 오면 셋이 함께 그 값으로 간다.
   * 한쪽만 따라가면 한 화면에 현재가가 둘이 되고, 그것이 이 작업 전의 상태였다.
   */
  it("한 화면의 현재가는 하나다 — 새 시세가 오면 헤더와 주문 바가 함께 간다", async () => {
    routes.map.set("/api/companies/5", DETAIL);
    routes.map.set("/api/companies/5/chart?range=3M", CHART);
    // 상세(07:00:00)보다 늦은 시각 — 이 값이 이겨야 한다.
    routes.map.set("/api/quotes/5", { ...DETAIL.quote, price: 210, asOf: "2026-09-02T07:00:05Z" });

    renderShell();

    // 210 × 1,384.2 = 290,682
    await waitFor(() => expect(screen.getAllByText("₩290,682").length).toBeGreaterThan(0));

    const header = screen.getByLabelText("현재가");
    expect(within(header).getByText("$210.00")).toBeInTheDocument();

    /*
     * 하단 주문 바도 같은 값이다. 화면 전체에서 `$`로 세면 차트 세로축 눈금까지 걸리므로
     * 두 영역 안으로 좁혀서 본다 — 이 규칙이 말하는 것은 "현재가를 그리는 자리가 서로 같은
     * 값을 그린다"이지 달러 표기가 몇 개인지가 아니다.
     */
    const mobileBar = document.querySelector<HTMLElement>('[data-tour="order-mobile"]');
    expect(mobileBar).not.toBeNull();
    expect(within(mobileBar!).getByText("$210.00")).toBeInTheDocument();

    // 옛 가격은 화면 어디에도 남아 있지 않다 — 한쪽만 따라가면 여기서 걸린다.
    expect(screen.queryByText("$205.83")).toBeNull();
  });
});

/**
 * T079 — 002가 비워 둔 자리에 003 주문 패널이 실제로 붙어 있는지.
 *
 * 렌더된 글자가 아니라 **패널이 자기 데이터를 가져갔다는 사실**을 단언한다(AGENTS.md §9).
 * `<OrderPanel/>`을 지우면 이 호출이 사라져 빨개진다 — 마운트가 조용히 빠지는 것이
 * 이 화면에서 가장 일어나기 쉬운 회귀다(8회차 내내 빠져 있었다).
 */
describe("StockDetailShell — 주문 패널 마운트 (T079)", () => {
  it("경로 파라미터의 종목으로 주문 패널을 조회한다", async () => {
    renderShell();

    expect(await screen.findByText("가용현금")).toBeInTheDocument();
    expect(routes.called).toContain("/api/companies/5/order-panel");
  });
});
