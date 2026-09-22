import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({
  default: ({ children, href, ...rest }: { children: React.ReactNode; href: string }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const routes = vi.hoisted(() => ({ map: new Map<string, unknown>(), called: [] as string[] }));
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
        if (!routes.map.has(path)) throw new ApiError(false);
        return routes.map.get(path);
      },
    },
  };
});

import { RETRY_MESSAGE } from "@/components/shell/RetryCard";
import { NO_RELATED_NEWS, RELATED_NEWS_SHOWN } from "../RelatedNewsList";
import { StockDetailBody } from "../StockDetailBody";

/**
 * ★ T037이 요구하는 것은 하나다 — **기간 탭을 바꾸면 차트·뉴스가 함께 갱신된다**(FR-015).
 *
 * 이게 깨지는 방식은 조용하다: `RelatedNewsList`에 `range`를 넘기는 것을 빼먹으면 뉴스만
 * `3M`에 머무르고 차트는 `1Y`를 그린다. **화면은 멀쩡해 보이고** 사용자는 1년 차트 옆에서
 * 3개월치 뉴스를 읽는다. 아래 첫 테스트가 그것만 잡는다.
 */

const FX = { rate: 1384.2, asOf: "2026-09-02T02:00:00Z", stale: false };

const DETAIL = {
  company: { id: 5, market: "US", code: "NVDA", name: "엔비디아", industry: "semiconductor", currency: "USD" },
  quote: { companyId: 5, price: 205.8, currency: "USD", asOf: "2026-09-02T07:00:00Z", delayedMinutes: 15, changePct: 2.4, prevClose: 201.0 },
  priceKrw: 284_916,
  week52: { high: 233.6, low: 176.1, fromHighPct: -11.89 },
  fx: FX,
};

function bar(date: string, over: Record<string, unknown> = {}) {
  return {
    date,
    close: 100,
    volume: 1_000_000,
    ma20: null,
    ma60: null,
    volumeAvg20: null,
    volumeRatio: null,
    spike: false,
    ...over,
  };
}

function topic(id: number, date: string, title: string, code = "us", name = "미국") {
  return {
    id,
    date,
    country: { code, name, viewOnly: false },
    industry: "semiconductor",
    title,
    direction: "up",
    impact: "direct",
    keywords: [{ id: 1, term: "반도체" }],
  };
}

const CHART_3M = { range: "3M", bars: [bar("2026-08-01"), bar("2026-08-15"), bar("2026-08-31")] };
const CHART_1Y = {
  range: "1Y",
  bars: [bar("2025-12-01"), bar("2026-04-01"), bar("2026-08-01"), bar("2026-08-31")],
};

const TOPICS_3M = { range: "3M", items: [topic(7, "2026-08-15", "AI 칩 수요 급증")], caption: null };
const TOPICS_1Y = {
  range: "1Y",
  items: [topic(7, "2026-08-15", "AI 칩 수요 급증"), topic(9, "2025-12-05", "감산 합의")],
  caption: { topicId: 7, date: "2026-08-15", title: "AI 칩 수요 급증", volumeRatio: 4.527836, changePct: 1.4602 },
};

/**
 * 참고 지표 7종 — US4(T054)가 이 영역을 채운다. 여기서는 <b>이 영역이 따로 조회한다</b>는
 * 사실만 중요하다: 등록하지 않으면 오류 카드가 하나 더 뜬다(FR-028대로).
 */
const METRICS = {
  items: [
    {
      metric: "per",
      value: 18.4,
      industryAvg: 22.1,
      industryCount: 4,
      verdict: "good",
      help: { whatIs: "가", whatToLook: "나", caveat: "다" },
    },
  ],
};

function renderBody() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <StockDetailBody companyId={5} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  routes.map.clear();
  routes.called.length = 0;
  routes.map.set("/api/fx/usdkrw", FX);
  routes.map.set("/api/companies/5", DETAIL);
  routes.map.set("/api/companies/5/chart?range=3M", CHART_3M);
  routes.map.set("/api/companies/5/chart?range=1Y", CHART_1Y);
  routes.map.set("/api/companies/5/topics?range=3M", TOPICS_3M);
  routes.map.set("/api/companies/5/topics?range=1Y", TOPICS_1Y);
  // US4가 붙으면서 참고 지표도 조회한다 — 등록하지 않으면 그 영역도 오류 카드를 띄운다
  routes.map.set("/api/companies/5/metrics", METRICS);
});

/**
 * ★ 관련 뉴스는 **앞 다섯 건만** 그리고 나머지는 헤더의 `더 보기`로 간다(2026-09-07).
 *
 * 자르기만 하고 링크를 빼먹으면 **6번째 뉴스가 어디에서도 닿지 않는다.** 화면은 오히려
 * 깔끔해 보이므로 눈으로는 잡히지 않는다 — 그래서 둘을 한 곳에서 단언한다.
 */
describe("관련 뉴스 — 다섯 건 + 더 보기", () => {
  /** 6건짜리 응답. 마지막 제목이 화면에 있으면 자르기가 빠진 것이다. */
  const SIX = {
    range: "3M",
    items: [
      topic(1, "2026-08-31", "여섯째"),
      topic(2, "2026-08-30", "다섯째"),
      topic(3, "2026-08-29", "넷째"),
      topic(4, "2026-08-28", "셋째"),
      topic(5, "2026-08-27", "둘째"),
      topic(6, "2026-08-26", "첫째"),
    ],
    caption: null,
  };

  it("★ 여섯 건이 와도 다섯 건만 그린다", async () => {
    routes.map.set("/api/companies/5/topics?range=3M", SIX);
    renderBody();

    const news = screen.getByLabelText("이 종목 관련 뉴스");
    await waitFor(() => expect(within(news).getByText("여섯째")).toBeInTheDocument());

    expect(within(news).getAllByRole("listitem")).toHaveLength(RELATED_NEWS_SHOWN);
    // 최신순 응답의 **뒤쪽**이 잘린다 — 앞을 자르면 최신 뉴스가 사라진다
    expect(within(news).queryByText("첫째")).toBeNull();
  });

  /**
   * ★ 목적지는 **그 업종의 뉴스 목록**(S4)이다. 종목 스코프(`?companyId=`)가 아니다 —
   * 그건 이 카드가 이미 보여 준 집합이라 `더 보기`가 같은 다섯 건으로 돌아온다.
   */
  it("★ 헤더의 `더 보기`가 그 업종의 뉴스 목록으로 간다", async () => {
    renderBody();

    const link = await screen.findByRole("link", { name: "반도체 뉴스 더 보기" });
    expect(link).toHaveAttribute(
      "href",
      "/search?q=%EB%B0%98%EB%8F%84%EC%B2%B4&industry=semiconductor",
    );
    /*
     * **보이는 말은 `더 보기`뿐이고 업종은 이름에만 있다**(오너 요청).
     * `exact` 조회라 눈에 보이는 말이 `반도체 뉴스 더 보기`로 되돌아가면 여기서 깨진다.
     * 위의 이름 단언과 짝이다 — 하나만 있으면 둘 중 한쪽으로 조용히 흐른다.
     */
    expect(within(link).getByText("더 보기")).toBeInTheDocument();
  });

  /**
   * 기간에 뉴스가 없어도 `더 보기`는 남는다 — 목적지는 **업종 전체**라 갈 곳이 있고,
   * *"이 기간에는 없다"*를 읽은 사용자가 다음에 하려는 일이 그것이다.
   */
  it("뉴스가 0건이어도 `더 보기`는 남는다", async () => {
    routes.map.set("/api/companies/5/topics?range=3M", { range: "3M", items: [], caption: null });
    renderBody();

    expect(await screen.findByText(NO_RELATED_NEWS)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "반도체 뉴스 더 보기" })).toBeInTheDocument();
  });

  /**
   * 업종은 상세 조회에서 온다. 실패했으면 **링크를 그리지 않는다** — 여기에 오류 카드를 두면
   * 상세 하나가 죽을 때 화면에 오류가 둘 뜬다(FR-028: 그 자리는 `PriceHeader`가 갖는다).
   *
   * <p>2026-09-16에 기댓값이 0에서 1로 바뀌었다 — 헤더가 차트와 한 카드가 되면서 <b>이 열
   * 안으로 들어왔기</b> 때문이다. 지키는 규칙은 그대로다: <b>한 번의 실패에 오류 카드는 하나다.</b>
   */
  it("상세 조회가 실패하면 `더 보기`를 그리지 않는다 — 오류 카드가 둘이 되지 않는다", async () => {
    routes.map.delete("/api/companies/5");
    renderBody();

    await waitFor(() => expect(screen.getByText("AI 칩 수요 급증")).toBeInTheDocument());

    expect(screen.queryByRole("link", { name: /더 보기/ })).toBeNull();
    expect(screen.getAllByRole("status")).toHaveLength(1);
    expect(screen.getByText(RETRY_MESSAGE)).toBeInTheDocument();
  });
});

describe("StockDetailBody — T037 기간 연동", () => {
  it("★ 기간 탭을 바꾸면 차트와 뉴스가 함께 새 기간을 조회한다", async () => {
    renderBody();
    await waitFor(() => expect(screen.getByText("AI 칩 수요 급증")).toBeInTheDocument());

    // 처음에는 3M 하나씩
    expect(routes.called).toContain("/api/companies/5/chart?range=3M");
    expect(routes.called).toContain("/api/companies/5/topics?range=3M");

    await userEvent.click(screen.getByRole("button", { name: "1Y" }));

    // 둘 다 1Y로 따라간다 — 뉴스만 3M에 남으면 여기서 깨진다
    await waitFor(() => expect(routes.called).toContain("/api/companies/5/chart?range=1Y"));
    await waitFor(() => expect(routes.called).toContain("/api/companies/5/topics?range=1Y"));

    // 1Y에만 있는 토픽이 목록에 나타난다
    await waitFor(() => expect(screen.getByText("감산 합의")).toBeInTheDocument());
  });

  /**
   * ★ 뉴스와 캡션이 **같은 쿼리 키**를 쓴다는 설계를 잠근다(FR-015·FR-016 — 캡션이 가리키는
   * 토픽은 목록에 있는 토픽이다). 둘이 각자 다른 키로 조회하면 요청이 둘 나가고, 같은 화면에서
   * 다른 집합을 볼 수 있다.
   */
  it("뉴스와 캡션이 /topics를 한 번만 부른다", async () => {
    renderBody();
    await waitFor(() => expect(screen.getByText("AI 칩 수요 급증")).toBeInTheDocument());

    const topicCalls = routes.called.filter((p) => p.includes("/topics?range=3M"));
    expect(topicCalls).toHaveLength(1);
  });

  it("겹침이 있으면 캡션 한 줄이 뜬다 — 배수는 소수 1자리", async () => {
    renderBody();
    await userEvent.click(screen.getByRole("button", { name: "1Y" }));

    const caption = await screen.findByText(/거래량 4\.5×/);
    expect(caption).toBeInTheDocument();
    expect(screen.getByText("주가 +1.5%")).toBeInTheDocument();
    // 원본값이 그대로 새면 안 된다
    expect(screen.queryByText(/4\.527/)).toBeNull();
  });

  /** FR-016 — 겹침이 없으면 캡션이 **없다**. `겹침 없음` 같은 문구를 만들지 않는다. */
  it("겹침이 없으면 캡션 줄 자체가 없다", async () => {
    renderBody();
    await waitFor(() => expect(screen.getByText("AI 칩 수요 급증")).toBeInTheDocument());

    expect(screen.queryByText(/거래량 .*×/)).toBeNull();
    expect(screen.queryByText(/겹침/)).toBeNull();
  });

  it("토픽이 0건이면 §7 문구가 나온다", async () => {
    routes.map.set("/api/companies/5/topics?range=3M", { range: "3M", items: [], caption: null });
    renderBody();

    expect(await screen.findByText(NO_RELATED_NEWS)).toBeInTheDocument();
  });

  /**
   * ★ FR-028 — `/topics`가 죽어도 **가격 라인은 산다.** 뉴스·캡션만 사라진다.
   * 토픽과 차트를 한 조회로 묶으면 이 테스트가 깨진다.
   */
  it("토픽 조회가 실패해도 차트는 그려진다 — 뉴스·캡션만 사라진다", async () => {
    routes.map.delete("/api/companies/5/topics?range=3M");
    const { container } = renderBody();

    await waitFor(() => expect(container.querySelectorAll("polyline").length).toBeGreaterThan(0));

    const news = screen.getByLabelText("이 종목 관련 뉴스");
    expect(within(news).getByRole("status")).toBeInTheDocument(); // RetryCard
    expect(within(screen.getByLabelText("차트")).queryByRole("status")).toBeNull();
    /*
     * 오류 카드는 **하나뿐이다.** `/topics`만 죽였으므로 관련 뉴스 영역 하나가 떠야 한다 —
     * 캡션 자리에까지 띄우면 한 번 실패에 카드가 둘 뜬다.
     *
     * 차트(`/chart`)와 참고 지표(`/metrics`)는 각자 살아 있다. 셋이 따로 조회하고 따로
     * 실패하는 것이 FR-028이고, 그래서 이 숫자가 1이다.
     */
    expect(screen.getAllByRole("status")).toHaveLength(1);
  });

  /**
   * ★ 계약은 `Caption.title: string`인데 `schema.sql:136`이 NULL을 허용하고
   * `CompanyTopicService`가 그대로 담는다(LLM 요약 미생성 토픽). 막지 않으면
   * **데모 대표 한 줄이 주어 없이** `★ 8/15  · 거래량 4.5× · 주가 +1.5%`로 나간다.
   */
  it("★ 캡션 제목이 없으면 날짜로 대체한다 — 주어 없는 줄을 내보내지 않는다", async () => {
    routes.map.set("/api/companies/5/topics?range=3M", {
      range: "3M",
      items: [topic(7, "2026-08-15", "AI 칩 수요 급증")],
      caption: { topicId: 7, date: "2026-08-15", title: null, volumeRatio: 4.5, changePct: 1.4 },
    });

    renderBody();

    expect(await screen.findByText("8/15 토픽")).toBeInTheDocument();
  });

  /**
   * ★ 조회 중에 캡션 자리를 비워 두면 **캡션이 있는 종목에서 아래 뉴스·지표 행이 밀린다.**
   * 차트 스켈레톤이 범례 자리까지 잡아 두는 것과 같은 이유다(FR-028).
   * 도착해서 `null`이면 그때 줄이 사라진다 — 없을 때 빈 띠를 남기지는 않는다.
   */
  it("★ 조회 중에는 캡션 자리를 잡아 두고, 없는 것이 확인되면 없앤다", async () => {
    const { container } = renderBody();

    // 로딩 중 — 자리가 있다
    expect(container.querySelectorAll(".animate-pulse").length).toBeGreaterThan(0);

    await waitFor(() => expect(screen.getByText("AI 칩 수요 급증")).toBeInTheDocument());
    // 3M은 caption이 null이라 줄이 사라진다
    expect(screen.queryByText(/거래량 .*×/)).toBeNull();
  });
});

/**
 * 확인 4항목의 뉴스 표시 (003 FR-007 · S15P21E103-177).
 *
 * <p>표시가 카드가 아니라 <b>목록</b>에 있어야 한다. 스펙이 세는 것은 `관련 뉴스 항목`이므로
 * 제목 줄과 `더 보기`까지 감싸는 카드에 붙이면 목록을 보지 않고 헤더만 스친 것도 확인이 된다.
 *
 * <p>속성이 떨어져 나가도 화면은 멀쩡해 보이고 확인율만 조용히 0%로 돌아간다.
 */
describe("관련 뉴스 — 확인 판정 표시", () => {
  it("뉴스 확인 표시가 목록에 붙고 제목이 그 안에 있다", async () => {
    const { container } = renderBody();

    await waitFor(() => expect(screen.getByText("AI 칩 수요 급증")).toBeInTheDocument());
    const marked = container.querySelector('[data-saw="news"]');
    expect(marked).not.toBeNull();
    expect(marked?.contains(screen.getByText("AI 칩 수요 급증"))).toBe(true);
    // 카드가 아니라 목록이다 — 헤더의 `더 보기`는 표시 밖에 있어야 한다.
    expect(marked?.contains(screen.getByRole("link", { name: /더 보기/ }))).toBe(false);
  });
});
