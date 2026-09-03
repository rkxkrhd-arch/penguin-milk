import { render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

// 경로별 응답을 갈아끼운다 — fetch를 흉내 내는 것보다 무엇이 오는지가 분명하다(Header.test.tsx와 같은 방식).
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

import { FX_UNAVAILABLE_MESSAGE } from "@/components/shell/FxUnavailable";
import { PriceHeader } from "../PriceHeader";

const FX = { rate: 1384.2, asOf: "2026-09-02T02:00:00Z", stale: false };

function usStock(over: Record<string, unknown> = {}) {
  return {
    company: { id: 5, market: "US", code: "NVDA", name: "엔비디아", industry: "semiconductor", currency: "USD" },
    quote: { companyId: 5, price: 205.8345, currency: "USD", asOf: "2026-09-02T07:00:00Z", delayedMinutes: 15, changePct: 2.4, prevClose: 201.0109 },
    priceKrw: 284_916,
    week52: { high: 233.619, low: 176.1129, fromHighPct: -11.8931 },
    fx: FX,
    ...over,
  };
}

function krStock() {
  return {
    company: { id: 1, market: "KR", code: "005930", name: "삼성전자", industry: "semiconductor", currency: "KRW" },
    quote: { companyId: 1, price: 41_104.21, currency: "KRW", asOf: "2026-09-02T07:00:00Z", delayedMinutes: 0, changePct: -2.08, prevClose: 41_978.44 },
    priceKrw: 41_104,
    week52: { high: 50_042, low: 36_994, fromHighPct: -17.8615 },
    fx: null,
  };
}

function renderHeader(companyId: number) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <PriceHeader companyId={companyId} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  routes.map.clear();
  routes.called.length = 0;
  routes.map.set("/api/fx/usdkrw", FX);
});

describe("PriceHeader", () => {
  /**
   * ★ FR-008 — **`%`만 쓰고 절대 등락액은 쓰지 않는다.** 미국 종목에서 등락액을 달러로 쓸지
   * 원화로 쓸지가 애매하고, 둘 다 쓰면 헤더에 숫자가 넷이 된다. "친절하게" 등락액을 더하는
   * 변경이 이 단언에서 걸린다.
   */
  it("등락률은 부호와 %만 붙는다 — 절대 등락액을 그리지 않는다", async () => {
    routes.map.set("/api/companies/5", usStock());
    renderHeader(5);

    expect(await screen.findByText("+2.40%")).toBeInTheDocument();
    // 등락액(205.8345 − 201.0109 = 4.82달러 / 약 6,673원)이 어떤 형태로도 나오면 안 된다.
    expect(screen.queryByText(/4\.82/)).toBeNull();
    expect(screen.queryByText(/6,6\d\d/)).toBeNull();
  });

  it("하락은 분홍, 상승은 초록 — 색만이 아니라 부호도 함께 준다", async () => {
    routes.map.set("/api/companies/1", krStock());
    renderHeader(1);

    const change = await screen.findByText("-2.08%");
    expect(change.className).toContain("text-neon-pink");
  });

  /**
   * ★ SC-007 — 미국 종목 화면의 100%에 달러 병기·기준환율·지연 배지, **국내는 원화만**.
   * 국내에 지연 배지가 새면 사용자는 실시간이 아닌 줄 안다.
   */
  it("국내 종목에는 달러 줄·기준환율·지연 배지가 없다", async () => {
    routes.map.set("/api/companies/1", krStock());
    renderHeader(1);

    expect(await screen.findByText("₩41,104")).toBeInTheDocument();
    expect(screen.queryByText(/\$/)).toBeNull();
    expect(screen.queryByText(/기준환율/)).toBeNull();
    expect(screen.queryByText(/분 지연/)).toBeNull();
  });

  it("미국 종목에는 달러 보조·기준환율·지연 배지가 함께 온다", async () => {
    routes.map.set("/api/companies/5", usStock());
    renderHeader(5);

    expect(await screen.findByText("₩284,916")).toBeInTheDocument();
    expect(screen.getByText("$205.83")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText(/오늘의 기준환율/)).toBeInTheDocument());
    // 지연 분은 하드코딩이 아니라 응답의 `delayedMinutes`에서 온다.
    expect(screen.getByText("15분 지연")).toBeInTheDocument();
  });

  /**
   * ★ T028 — 환율 성공값이 한 번도 없으면 원화 자리가 문구다.
   * **문구를 002가 다시 타이핑하면 이 단언이 깨진다** — 상수 하나가 소유한다(FR-029와 같은 이유).
   */
  it("priceKrw가 null이면 원화 자리에 상수 문구가 오고 달러는 그대로 산다", async () => {
    routes.map.set("/api/companies/5", usStock({ priceKrw: null }));
    renderHeader(5);

    expect(await screen.findByText(FX_UNAVAILABLE_MESSAGE)).toBeInTheDocument();
    expect(screen.getByText("$205.83")).toBeInTheDocument();
    // 0원으로 때우지 않는다 (FR-023).
    expect(screen.queryByText("₩0")).toBeNull();
  });

  /** FR-023 — 신규 상장이라 52주 자료가 없으면 `0%`가 아니라 줄째 없앤다. */
  it("week52가 null이면 52주 줄을 그리지 않는다", async () => {
    routes.map.set("/api/companies/5", usStock({ week52: null }));
    renderHeader(5);

    expect(await screen.findByText("₩284,916")).toBeInTheDocument();
    expect(screen.queryByText(/52주 최고 대비/)).toBeNull();
  });

  /**
   * ★ 조회 중·실패에도 `h1`이 있어야 한다. 로딩일 때만 제목이 사라지면 스크린리더에서
   * 이 페이지는 잠깐 제목 없는 영역 묶음이 된다.
   */
  it("도착 전에도 h1이 있고, 도착하면 종목명으로 바뀐다", async () => {
    routes.map.set("/api/companies/5", usStock());
    renderHeader(5);

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("종목 상세");
    await waitFor(() =>
      expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("엔비디아 종목 상세"),
    );
  });

  /** 업종 칩 문구는 `INDUSTRY_LABEL` 하나가 소유한다 — S6 탭과 같은 말이어야 한다. */
  it("업종 코드가 아니라 한글 라벨을 보여준다", async () => {
    routes.map.set("/api/companies/5", usStock());
    renderHeader(5);

    expect(await screen.findByText("반도체")).toBeInTheDocument();
    expect(screen.queryByText("semiconductor")).toBeNull();
  });
});
