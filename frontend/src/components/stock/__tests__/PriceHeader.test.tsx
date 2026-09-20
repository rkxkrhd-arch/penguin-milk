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
   * ★ SC-007 — 미국 종목은 달러 병기와 지연 배지를 갖고, **국내는 원화만**이다.
   * 국내에 지연 배지가 새면 사용자는 실시간이 아닌 줄 안다.
   *
   * <p>기준환율은 2026-09-16에 이 헤더에서 빠졌다(`FxCard`). 그래서 여기서는
   * <b>어느 종목이든 헤더에 환율이 없다</b>는 것을 잡고, 화면에 한 번만 서는지는
   * `app/stocks/__tests__/page.test.tsx`가 잡는다.
   */
  it("국내 종목에는 달러 줄도 지연 배지도 없다", async () => {
    routes.map.set("/api/companies/1", krStock());
    renderHeader(1);

    expect(await screen.findByText("₩41,104")).toBeInTheDocument();
    expect(screen.queryByText(/\$/)).toBeNull();
    expect(screen.queryByText(/분 지연/)).toBeNull();
  });

  it("미국 종목에는 달러 보조와 지연 배지가 함께 온다", async () => {
    routes.map.set("/api/companies/5", usStock());
    renderHeader(5);

    expect(await screen.findByText("₩284,916")).toBeInTheDocument();
    expect(screen.getByText("$205.83")).toBeInTheDocument();
    // 지연 분은 하드코딩이 아니라 응답의 `delayedMinutes`에서 온다.
    expect(screen.getByText("15분 지연")).toBeInTheDocument();
  });

  /**
   * ★ **시장이 달라도 가격 줄 수가 같다** (2026-09-16 요청).
   *
   * 달러가 원화 **위**에 있던 동안에는 미국 종목에만 줄이 하나 더 붙어 헤더가 그만큼
   * 높아졌고, 종목을 갈아탈 때마다 그 아래 차트와 뉴스가 통째로 위아래로 움직였다.
   * 달러를 원화 **왼쪽**에 눕혀 그 차이를 없앴다.
   *
   * 높이는 jsdom이 재 주지 않으므로 **구조**로 잡는다: 두 숫자가 같은 부모 안에 있고,
   * 달러가 원화보다 앞선다. 두 줄로 되돌리면 부모가 갈려 여기서 깨진다.
   */
  it("달러가 원화와 같은 줄에, 원화보다 앞에 온다", async () => {
    routes.map.set("/api/companies/5", usStock());
    renderHeader(5);

    const krw = await screen.findByText("₩284,916");
    const usd = screen.getByText("$205.83");

    expect(usd.parentElement).toBe(krw.parentElement);
    // 문서 순서 — `DOCUMENT_POSITION_FOLLOWING`이면 달러가 앞이다.
    expect(usd.compareDocumentPosition(krw) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  /**
   * ★ **지연 배지가 제 줄을 갖지 않는다** (2026-09-16 요청).
   *
   * 달러를 원화 옆으로 눕혀도 헤더가 시장마다 21px 달랐다(1440에서 실측 86 대 65) —
   * `15분 지연`이 미국 종목에만 붙는 **한 줄**이었기 때문이다. 52주와 한 줄로 합쳐서 없앴다.
   *
   * 높이는 jsdom이 재 주지 않으므로 **같은 줄에 있다**는 것으로 잡는다.
   */
  it("지연 배지·52주·등락률이 가격 아래 한 줄에 온다", async () => {
    routes.map.set("/api/companies/5", usStock());
    renderHeader(5);

    const badge = await screen.findByText("15분 지연");
    const week52 = screen.getByText(/52주 최고 대비/);
    const change = screen.getByText("+2.40%");

    // 52주 글자가 들어 있는 상자의 부모가 그 줄이다. 셋이 같은 줄 안에 있어야 한다.
    const row = week52.parentElement!;
    expect(row.contains(badge)).toBe(true);
    expect(row.contains(change)).toBe(true);

    // 그리고 그 줄은 가격보다 **아래**다.
    const krw = screen.getByText("₩284,916");
    expect(krw.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  /**
   * ★ 크기는 **요청받은 값**이다 (2026-09-16).
   *
   * 종목명 32px · 등락률 22px(종목명과 같은 증가량 +8) · 달러는 옆 환율 카드 두 줄과 같은
   * 38px 높이. 셋 다 눈으로만 확인되면 다음 손질에서 조용히 되돌아간다.
   *
   * <p>원화(36px)가 여전히 가장 큰 숫자라는 것도 함께 잡는다 — SC-001이 그것을 요구한다.
   */
  it("종목명 32px · 등락률 22px · 달러는 원화의 절반", async () => {
    routes.map.set("/api/companies/5", usStock());
    renderHeader(5);

    const krw = await screen.findByText("₩284,916");
    expect(screen.getByText("엔비디아").className).toContain("text-[32px]");
    expect(screen.getByText("+2.40%").className).toContain("text-[22px]");
    // 원화 36px의 절반인 18px(`text-lg`)이다.
    expect(screen.getByText("$205.83").className).toContain("text-lg");
    // 현재가가 가장 큰 숫자다(SC-001).
    expect(krw.className).toContain("text-4xl");
  });

  /**
   * ★ 등락률이 **무엇에 대한 퍼센트인지** 말한다 (2026-09-16 요청).
   *
   * 옆의 `52주 최고 대비`와 한 줄에 서면서 둘 다 퍼센트·둘 다 음수일 수 있게 됐다.
   * 라벨이 없으면 어느 쪽이 무엇인지 글자만으로는 알 수 없다.
   */
  it("등락률에 `전일 대비` 라벨이 붙는다", async () => {
    routes.map.set("/api/companies/5", usStock());
    renderHeader(5);

    await screen.findByText("+2.40%");
    expect(screen.getByText("전일 대비")).toBeInTheDocument();
  });

  /**
   * ★ 기준환율은 **헤더가 갖지 않는다** (2026-09-16).
   *
   * 종목마다 달라지는 값이 아니라 화면에 하나뿐인 값이라 목록 위 카드로 올렸다.
   * 여기에 다시 들어오면 한 화면에 같은 환율이 두 번 적혀 있게 된다.
   */
  it("미국 종목이어도 헤더에는 기준환율이 없다", async () => {
    routes.map.set("/api/companies/5", usStock());
    renderHeader(5);

    expect(await screen.findByText("₩284,916")).toBeInTheDocument();
    expect(screen.queryByText(/기준환율/)).toBeNull();
    // 환율 원천을 부르지도 않는다 — 그리지 않는데 부르면 낭비다.
    expect(routes.called.filter((path) => path.startsWith("/api/fx/"))).toEqual([]);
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

/**
 * 실시간 시세 정합성 (S15P21E103 · `lib/quotes/`).
 *
 * <p>이 헤더에는 폴링이 없어서 예전에는 **화면을 연 시점의 값에 멈춰 있었다.** 같은 화면의
 * 주문 패널은 60초마다 갱신되므로 두 현재가가 최대 1분까지 벌어졌다. 이제 현재가의 소유자는
 * 시세 스토어 하나이고, 헤더는 거기에서 읽는다.
 */
describe("PriceHeader — 실시간 시세", () => {
  /** 폴링이 새 값을 들고 오면 달러와 원화가 **함께** 간다. 한쪽만 가면 두 줄이 다른 시각이다. */
  it("상세 응답보다 새로운 시세가 오면 그 값으로 바뀐다", async () => {
    routes.map.set("/api/companies/5", usStock());
    routes.map.set("/api/quotes/5", {
      companyId: 5,
      price: 210,
      currency: "USD",
      asOf: "2026-09-02T07:00:05Z",
      delayedMinutes: 15,
      changePct: 4.47,
      prevClose: 201.0109,
    });

    renderHeader(5);

    // 210 × 1,384.2 = 290,682. 서버가 준 `priceKrw`(284,916)는 옛 가격의 환산값이다.
    expect(await screen.findByText("₩290,682")).toBeInTheDocument();
    expect(screen.getByText("$210.00")).toBeInTheDocument();
    expect(screen.getByText("+4.47%")).toBeInTheDocument();
    expect(screen.queryByText("₩284,916")).toBeNull();
  });

  /**
   * ★ 순서 역전. 폴링 응답이 상세 응답보다 먼저 출발했어도 늦게 도착할 수 있다.
   * 그때 덮어쓰면 현재가가 뒤로 갔다가 다시 앞으로 간다.
   */
  it("상세 응답보다 오래된 시세가 오면 무시한다", async () => {
    routes.map.set("/api/companies/5", usStock());
    routes.map.set("/api/quotes/5", {
      companyId: 5,
      price: 100,
      currency: "USD",
      asOf: "2026-09-02T06:00:00Z",
      delayedMinutes: 15,
      changePct: -50,
      prevClose: 201.0109,
    });

    renderHeader(5);

    expect(await screen.findByText("₩284,916")).toBeInTheDocument();
    // 100달러짜리 값이 어떤 형태로도 새어 나오면 안 된다.
    expect(screen.queryByText("$100.00")).toBeNull();
    expect(screen.queryByText("-50.00%")).toBeNull();
  });

  /**
   * 국내 종목은 종목 통화가 곧 원화다. 여기서 환율을 곱하면 원화가 1,384배가 된다 —
   * 화면이 직접 환산하는 자리를 새로 만들 때 가장 먼저 깨지는 곳이다.
   */
  it("국내 종목은 새 시세가 와도 환율을 곱하지 않는다", async () => {
    routes.map.set("/api/companies/1", krStock());
    routes.map.set("/api/quotes/1", {
      companyId: 1,
      price: 42_000,
      currency: "KRW",
      asOf: "2026-09-02T07:00:05Z",
      delayedMinutes: 0,
      changePct: 0.05,
      prevClose: 41_978.44,
    });

    renderHeader(1);

    expect(await screen.findByText("₩42,000")).toBeInTheDocument();
  });

  /**
   * 시세를 한 번도 못 받은 상태에서 지연 표시를 띄우지 않는다.
   *
   * <p>그때 보이는 숫자는 방금 받은 상세 응답의 값이라 낡지 않았다. 실시간 갱신을 시작하지도
   * 못한 화면이 "지연되고 있다"고 말하면, 그 배지는 곧 아무도 안 보는 상시 경고가 된다
   * (2026-09-04에 좌측 레일의 환율 경고를 내린 것과 같은 이유다).
   */
  it("시세 조회가 계속 실패해도 도착한 값이 없으면 지연 배지를 띄우지 않는다", async () => {
    routes.map.set("/api/companies/5", usStock());
    // `/api/quotes/5`를 등록하지 않는다 → 목이 던진다

    renderHeader(5);

    expect(await screen.findByText("₩284,916")).toBeInTheDocument();
    expect(screen.queryByText("시세 정보가 지연되고 있습니다")).toBeNull();
  });
});
