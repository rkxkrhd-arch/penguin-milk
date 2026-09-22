import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

const routes = vi.hoisted(() => ({ map: new Map<string, unknown>(), called: [] as string[] }));
vi.mock("@/api/client", () => ({
  ApiError: class ApiError extends Error {
    retryable = true;
  },
  api: {
    get: async (path: string) => {
      routes.called.push(path);
      if (!routes.map.has(path)) throw new Error(`404 ${path}`);
      return routes.map.get(path);
    },
  },
}));

import { useState } from "react";
import { DEFAULT_RANGE, type ChartRange } from "@/api/stocks";
import { ChartSection } from "../ChartSection";

/**
 * `ChartSection`은 T037에서 `range`를 **props로 받게** 바뀌었다(소유자는 `StockDetailBody`).
 * 탭이 실제로 도는지 보려면 테스트가 그 소유자 역할을 해 줘야 한다.
 *
 * 기간이 차트와 **뉴스**까지 함께 갱신되는지는 여기서 볼 수 없다 —
 * 그건 `StockDetailBody.test.tsx`가 잠근다.
 */
function Harness({ companyId }: { companyId: number }) {
  const [range, setRange] = useState<ChartRange>(DEFAULT_RANGE);
  return <ChartSection companyId={companyId} range={range} onRangeChange={setRange} />;
}

function bars(count: number, close: number) {
  return Array.from({ length: count }, (_, i) => ({
    date: `2026-0${1 + (i % 9)}-0${1 + (i % 9)}`,
    close,
    volume: 1_000_000,
    ma20: null,
    ma60: null,
    volumeAvg20: null,
    volumeRatio: null,
    spike: false,
  }));
}

function renderSection() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <Harness companyId={5} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  routes.map.clear();
  routes.called.length = 0;
  // 용어 ⓘ 툴팁은 `#tooltip-root`로 포털한다(layout.tsx가 실제로 그린다).
  document.body.innerHTML = '<div id="tooltip-root"></div>';
});

describe("ChartSection — 기간 전환", () => {
  /** 기본은 계약의 `default:`(3M)에서 온다. 화면이 제 나름의 기본을 만들면 서버와 갈린다. */
  it("처음 조회는 기본 기간 3M이다", async () => {
    routes.map.set("/api/companies/5/chart?range=3M", { range: "3M", bars: bars(3, 100) });

    renderSection();

    await waitFor(() => expect(routes.called).toContain("/api/companies/5/chart?range=3M"));
    expect(screen.getByRole("button", { name: "3M" })).toHaveAttribute("aria-pressed", "true");
  });

  /**
   * ★ 이 화면은 *"`3M` 캐시가 `1Y` 탭에 그려지는 일이 없다"*에 기대고 있고, 그 근거는
   * **`range`가 쿼리 키에 들어 있다는 것 하나다** — `lib/queryKeys.ts`의
   * `companyChart: (id, period) => ["company", id, "chart", period]`.
   * **`qk.companyChart`에서 `range`를 빼면 이 테스트가 깨진다** — 빼도 초록불이면
   * 그 docblock은 거짓말이 된다(AGENTS.md §9).
   */
  it("★ 탭을 바꾸면 새 기간으로 다시 조회한다 — 이전 기간 캐시를 그리지 않는다", async () => {
    routes.map.set("/api/companies/5/chart?range=3M", { range: "3M", bars: bars(3, 100) });
    routes.map.set("/api/companies/5/chart?range=1Y", { range: "1Y", bars: bars(8, 100) });

    const { container } = renderSection();
    await waitFor(() => expect(container.querySelectorAll("g > rect:first-of-type").length).toBe(3));

    await userEvent.click(screen.getByRole("button", { name: "1Y" }));

    await waitFor(() => expect(routes.called).toContain("/api/companies/5/chart?range=1Y"));
    // 봉 개수가 바뀐다 — 3M 응답이 그대로 남아 있으면 3개다.
    await waitFor(() => expect(container.querySelectorAll("g > rect:first-of-type").length).toBe(8));
  });

  /**
   * ★ 탭 목록은 계약 `ChartRange`의 값 전부다. 화면이 일부만 그리면 서버는 받는데 아무도 못 부르는
   * 기간이 생긴다. 순서는 짧은 것부터 — 백엔드 `PriceWindow.Range`의 선언 순서와 같다.
   */
  it("★ 기간 탭 다섯 개를 짧은 것부터 그린다 — 2W가 맨 앞이다", async () => {
    routes.map.set("/api/companies/5/chart?range=3M", { range: "3M", bars: bars(3, 100) });
    renderSection();

    const group = screen.getByRole("group", { name: "차트 기간" });
    const names = within(group)
      .getAllByRole("button")
      .map((b) => b.textContent);

    expect(names).toEqual(["2W", "1M", "3M", "6M", "1Y"]);
  });

  /** 새 탭도 제 기간으로 조회한다 — 탭만 늘고 요청이 안 바뀌면 3M 캐시가 2W 자리에 그려진다. */
  it("2W 탭은 range=2W로 조회한다", async () => {
    routes.map.set("/api/companies/5/chart?range=3M", { range: "3M", bars: bars(3, 100) });
    routes.map.set("/api/companies/5/chart?range=2W", { range: "2W", bars: bars(10, 100) });

    const { container } = renderSection();
    await waitFor(() => expect(container.querySelectorAll("g > rect:first-of-type").length).toBe(3));

    await userEvent.click(screen.getByRole("button", { name: "2W" }));

    await waitFor(() => expect(routes.called).toContain("/api/companies/5/chart?range=2W"));
    await waitFor(() => expect(container.querySelectorAll("g > rect:first-of-type").length).toBe(10));
  });

  /** 눌린 것은 하나뿐이다. `aria-current`로 바꾸거나 `aria-pressed`를 지우면 깨진다. */
  it("활성 탭만 aria-pressed=true다", async () => {
    routes.map.set("/api/companies/5/chart?range=3M", { range: "3M", bars: bars(3, 100) });
    renderSection();

    const group = screen.getByRole("group", { name: "차트 기간" });
    const pressed = within(group)
      .getAllByRole("button")
      .filter((b) => b.getAttribute("aria-pressed") === "true");

    expect(pressed).toHaveLength(1);
    expect(pressed[0]).toHaveAccessibleName("3M");
  });

  /**
   * ★ `bars: []` — 거래 정지·신규 상장. 두 차트가 `null`을 돌려주므로 예전에는
   * **`거래량` 라벨만 남아 아무것도 없는 제목**이 됐다.
   * 문구를 새로 만들지 않고(§7에 없다) 라벨을 감추고 격자를 남기는 것이 이 화면의 답이다.
   */
  it("봉이 0개면 거래량 라벨을 그리지 않고 격자만 남긴다", async () => {
    routes.map.set("/api/companies/5/chart?range=3M", { range: "3M", bars: [] });

    const { container } = renderSection();

    await waitFor(() => expect(screen.queryByText("불러오는 중")).toBeNull());
    expect(screen.queryByText("거래량")).toBeNull();
    expect(container.querySelectorAll("g > rect:first-of-type")).toHaveLength(0);
    // 축은 남는다 — "고장"이 아니라 "그릴 것이 없음"으로 읽혀야 한다.
    expect(container.querySelectorAll("line").length).toBeGreaterThan(0);
  });

  /**
   * ★ 스켈레톤과 실물의 높이가 어긋나면 도착하는 순간 아래 뉴스·지표 행이 밀린다 —
   * 스켈레톤을 둔 목적이 그걸 막는 것이다. 격자가 **같은 컴포넌트**를 지나는지로 잠근다.
   */
  it("스켈레톤 격자와 실물 격자의 줄 수가 같다", async () => {
    routes.map.set("/api/companies/5/chart?range=3M", { range: "3M", bars: bars(4, 100) });

    const { container } = renderSection();

    // 로딩 중 격자 = 가격 5 + 거래량 3
    expect(container.querySelectorAll("line")).toHaveLength(8);

    await waitFor(() => expect(container.querySelectorAll("g > rect:first-of-type").length).toBe(4));
    // 도착 후에도 같은 8줄이 남아 있다(가격 5 + 거래량 3). 범례 선은 별도 svg다.
    const gridLines = [...container.querySelectorAll("svg")]
      .filter((s) => s.getAttribute("viewBox")?.startsWith("0 0 1000"))
      .flatMap((s) => [...s.querySelectorAll(":scope > line")]);
    expect(gridLines).toHaveLength(8);
  });
});

/**
 * ★ 여기서 지키는 것은 **축이 실제로 붙어 있다**는 것이다 (정정 요청 ㉕).
 *
 * 눈금 컴포넌트가 아무리 잘 동작해도 이 섹션이 붙이지 않으면 없는 기능이다. 그리고 통화는
 * `/chart`가 아니라 `/companies/{id}`가 주므로 **두 조회가 만나는 자리가 여기뿐**이다 —
 * `PriceChart`만 보는 테스트로는 잠글 수 없다.
 */
describe("ChartSection — 축 눈금", () => {
  const CHART = { range: "3M", bars: bars(4, 100) };

  /** 헤더가 이미 쓰는 조회다. 같은 쿼리 키라 요청은 한 번만 나간다. */
  const DETAIL = {
    company: { id: 5, market: "US", code: "NVDA", name: "엔비디아", industry: "semiconductor", currency: "USD" },
  };

  it("★ 세로축이 종목 통화로 값을 적는다 — 원화로 환산하지 않는다", async () => {
    routes.map.set("/api/companies/5/chart?range=3M", CHART);
    routes.map.set("/api/companies/5", DETAIL);

    renderSection();

    /*
     * 전 구간 종가 100이라 `extent`가 99~101로 넓힌다(평평한 계열 보호).
     * 맨 위 눈금이 `$101.00`이면 축이 `priceExtent`를 지난 것이다.
     */
    await waitFor(() => expect(screen.getByText("$101.00")).toBeInTheDocument());
    expect(screen.getByText("$99.00")).toBeInTheDocument();
  });

  /**
   * ★ 통화는 차트 응답에 없다. 아직 안 왔거나 실패했을 때 **기호를 추측하지 않는다** —
   * `$`를 붙였다가 `₩`로 바꾸는 것은 조용한 거짓말이다(`AGENTS.md §3`).
   */
  it("★ 통화 조회가 실패해도 차트는 살고, 눈금은 기호 없이 숫자만 쓴다", async () => {
    routes.map.set("/api/companies/5/chart?range=3M", CHART);
    // `/api/companies/5`는 없다 → 404

    const { container } = renderSection();

    await waitFor(() => expect(container.querySelectorAll("g > rect:first-of-type").length).toBe(4));
    expect(screen.getByText("101")).toBeInTheDocument();
    expect(screen.queryByText("$101.00")).toBeNull();
  });

  it("가로축이 첫 봉과 마지막 봉의 날짜를 적는다", async () => {
    routes.map.set("/api/companies/5/chart?range=3M", {
      range: "3M",
      bars: [
        { ...bars(1, 100)[0], date: "2026-06-01" },
        { ...bars(1, 100)[0], date: "2026-07-15" },
        { ...bars(1, 100)[0], date: "2026-09-02" },
      ],
    });

    renderSection();

    await waitFor(() => expect(screen.getByText("2026.06.01")).toBeInTheDocument());
    expect(screen.getByText("2026.09.02")).toBeInTheDocument();
  });

  /**
   * ★ 눈금 칸이 플롯과 **같은 줄**에 있어야 두 차트의 x가 맞는다. 스켈레톤·봉 0개도 같은
   * 폭의 빈 칸을 세워 두어야 도착할 때 플롯의 왼쪽 끝이 움직이지 않는다(FR-028).
   */
  it("★ 조회 중·봉 0개·도착 후 모두 같은 폭의 눈금 칸이 선다", async () => {
    routes.map.set("/api/companies/5/chart?range=3M", CHART);
    routes.map.set("/api/companies/5", DETAIL);

    const { container } = renderSection();

    // 조회 중 — 가격·거래량 두 줄
    expect(container.querySelectorAll(".w-14").length).toBe(2);

    // 도착 후 — 가격·거래량·날짜 세 줄
    await waitFor(() => expect(container.querySelectorAll(".w-14").length).toBe(3));
  });

  it("거래량 축은 0에서 시작하고 축약해서 적는다", async () => {
    routes.map.set("/api/companies/5/chart?range=3M", {
      range: "3M",
      bars: bars(3, 100).map((b) => ({ ...b, volume: 42_812_000 })),
    });
    routes.map.set("/api/companies/5", DETAIL);

    renderSection();

    // 4,281만 / 2,141만 / 0 — 정확한 값은 커서 읽음창이 준다.
    await waitFor(() => expect(screen.getByText("4,281만")).toBeInTheDocument());
    expect(screen.getByText("0")).toBeInTheDocument();
  });
});

/**
 * 차트 용어 ⓘ — 범례와 거래량 라벨에 실제로 붙어 있는지 (정정 요청 ㉖).
 */
describe("ChartSection — 용어 설명", () => {
  it("거래량 라벨과 이동평균 범례에 ⓘ가 붙는다", async () => {
    routes.map.set("/api/companies/5/chart?range=3M", {
      range: "3M",
      bars: bars(3, 100).map((b, i) => ({ ...b, ma20: 100 + i, volumeAvg20: 1_000_000 })),
    });

    renderSection();

    await waitFor(() =>
      expect(screen.getByRole("button", { name: "거래량 설명" })).toBeInTheDocument(),
    );
    expect(screen.getByRole("button", { name: "MA20 설명" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "20일 평균 거래량 설명" })).toBeInTheDocument();
  });

  /** **없는 것은 설명하지 않는다** — 그리지 않은 선의 ⓘ가 남으면 찾을 수 없는 선을 찾게 된다. */
  it("MA60을 그리지 않았으면 그 ⓘ도 없다", async () => {
    routes.map.set("/api/companies/5/chart?range=3M", {
      range: "3M",
      bars: bars(3, 100).map((b, i) => ({ ...b, ma20: 100 + i })),
    });

    renderSection();

    await waitFor(() => expect(screen.getByRole("button", { name: "MA20 설명" })).toBeInTheDocument());
    expect(screen.queryByRole("button", { name: "MA60 설명" })).toBeNull();
  });
});

/**
 * 확인 4항목의 차트 표시가 이 섹션에 붙어 있는가 (003 FR-007 · S15P21E103-177).
 *
 * <p>`useSawWatch`는 `data-saw` 속성 하나로 판정하므로, <b>속성이 떨어져 나가도 화면은
 * 멀쩡해 보인다.</b> 확인율만 조용히 0%로 돌아간다. 그 침묵을 막는 단언이다.
 *
 * <p>표시가 플롯이 아니라 **섹션**에 있어야 하는 이유는 스펙이 인정하는 신호 셋 중
 * `기간 탭 변경`이 플롯 밖에 있기 때문이다.
 */
describe("ChartSection — 확인 판정 표시", () => {
  it("섹션이 차트 확인 표시를 갖고, 기간 탭도 그 안에 있다", async () => {
    const { container } = renderSection();

    const marked = container.querySelector('[data-saw="chart"]');
    expect(marked).not.toBeNull();
    await waitFor(() => expect(screen.getByRole("button", { name: "3M" })).toBeInTheDocument());
    expect(marked?.contains(screen.getByRole("button", { name: "3M" }))).toBe(true);
  });
});
