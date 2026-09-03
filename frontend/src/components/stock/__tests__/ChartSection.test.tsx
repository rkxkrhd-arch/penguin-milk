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
 * 기간이 차트·핀·**뉴스**까지 함께 갱신되는지는 여기서 볼 수 없다 —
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
