import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/link", () => ({
  default: ({ children, href, ...rest }: { children: React.ReactNode; href: string }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

/**
 * 주소창을 대신하는 아주 작은 라우터.
 *
 * <p>`replace`가 파라미터를 갈아 끼우고 <b>구독자를 깨우는</b> 것까지 흉내 내야 "업종을
 * 바꾸면 그 업종으로 다시 조회한다"를 실제로 단언할 수 있다. 기록만 하고 끝내면
 * <b>URL은 쓰는데 그 값을 안 읽는 코드</b>도 통과한다.
 */
const nav = vi.hoisted(() => ({
  params: new URLSearchParams(),
  replaced: [] as string[],
  listeners: new Set<() => void>(),
}));
vi.mock("next/navigation", async () => {
  const React = await import("react");
  return {
    useSearchParams: () =>
      React.useSyncExternalStore(
        (onChange: () => void) => {
          nav.listeners.add(onChange);
          return () => nav.listeners.delete(onChange);
        },
        () => nav.params,
        () => nav.params,
      ),
    useRouter: () => ({
      replace: (href: string) => {
        nav.replaced.push(href);
        nav.params = new URLSearchParams(href.split("?")[1] ?? "");
        for (const listener of [...nav.listeners]) listener();
      },
      push: () => {},
    }),
  };
});

/** `when`까지 그대로 흉내 낸다 — 가드를 무시하면 "재지 않는다"를 단언할 수 없다. */
const perf = vi.hoisted(() => ({ marked: [] as string[] }));
vi.mock("@/lib/perf", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/perf")>();
  return {
    ...actual,
    markScreenReady: (entry: string, when = true) => {
      if (when) perf.marked.push(entry);
    },
  };
});

const routes = vi.hoisted(() => ({
  called: [] as string[],
  /** 상세가 돌려주는 업종 — `?industry=`가 없을 때 목록이 이걸로 열려야 한다. */
  detailIndustry: "finance",
  count: 3,
}));
vi.mock("@/api/client", () => {
  class ApiError extends Error {
    retryable = true;
  }
  return {
    ApiError,
    api: {
      get: async (path: string) => {
        routes.called.push(path);

        // 상세 — `/api/companies/42`
        const detailMatch = /^\/api\/companies\/(\d+)$/.exec(path);
        if (detailMatch) {
          const id = Number(detailMatch[1]);
          return {
            company: {
              id,
              market: "KR",
              code: "005930",
              name: "삼성전자",
              industry: routes.detailIndustry,
              currency: "KRW",
            },
            quote: {
              companyId: id,
              price: 71_200,
              currency: "KRW",
              changePct: -0.84,
              prevClose: 71_803,
              delayedMinutes: 0,
              asOf: "2026-09-16T05:00:00Z",
            },
            priceKrw: 71_200,
            week52: null,
            fx: null,
          };
        }

        // 스크리너 — `/api/companies?industry=&sort=`
        const params = new URLSearchParams(path.split("?")[1] ?? "");
        const sort = params.get("sort") ?? "change";
        const withBadge = sort === "per" || sort === "revenueYoy";
        return {
          industry: params.get("industry"),
          market: null,
          sort,
          count: routes.count,
          industryAvgChangePct: 1.83,
          items: Array.from({ length: routes.count }, (_, i) => {
            const id = i + 1;
            return {
              company: {
                id,
                market: "KR",
                code: `00000${id}`,
                name: `종목${id}`,
                industry: params.get("industry") ?? "semiconductor",
                currency: "KRW",
              },
              price: 10_000 * id,
              priceKrw: 10_000 * id,
              changePct: id,
              // 1번은 급증 + 토픽, 2번은 아무것도 없음, 3번은 평범한 배수
              volumeRatio: id === 1 ? 3.24 : id === 2 ? null : 0.8,
              newsCount: id === 1 ? 2 : 0,
              badge: withBadge ? { metric: "per", value: 8, industryAvg: 17.4 } : null,
            };
          }),
        };
      },
    },
  };
});

import { useSearchParams } from "next/navigation";
import { ScreenerRail } from "../ScreenerRail";
import { selectedCompanyId } from "@/lib/routes";
import { ingestQuote, resetQuotes, setQuoteTransportFactory } from "@/lib/quotes/quoteStore";

/** 폴링을 세우지 않는다 — 구독은 그대로 세고 5초 타이머와 실제 요청만 없앤다. */
function stubTransport() {
  setQuoteTransportFactory(() => ({
    start: () => {},
    stop: () => {},
    setSubscriptions: () => {},
  }));
}

function renderRail(companyId: number | null, opts: { autoSelectFirst?: boolean } = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <ScreenerRail companyId={companyId} autoSelectFirst={opts.autoSelectFirst ?? false} />
    </QueryClientProvider>,
  );
}

/** 목록 안에서만 찾는다 — 바깥에 상세가 함께 서는 자리라 범위를 좁혀 두는 것이 맞다. */
const rail = () => screen.getByRole("navigation", { name: "종목" });

/** 링크로 들어온 주소를 세운다. 렌더 전에 부른다. */
function enterWith(query = "") {
  nav.params = new URLSearchParams(query);
}

beforeEach(() => {
  stubTransport();
  routes.called.length = 0;
  routes.detailIndustry = "finance";
  routes.count = 3;
  perf.marked.length = 0;
  nav.params = new URLSearchParams();
  nav.replaced.length = 0;
  nav.listeners.clear();
});

afterEach(() => resetQuotes());

describe("종목 목록 — 어떤 목록을 여는가", () => {
  /**
   * ★ `?industry=`가 없으면 **보고 있는 종목의 업종**으로 연다.
   *
   * 기본 업종(반도체)으로 열면 금융 종목을 보는 사용자에게 옆 종목이 아닌 남의 목록이 뜬다.
   * 그리고 **기본값으로 한 번 부른 뒤 다시 부르지 않는다** — 상세가 도착하기 전에는 조회를
   * 미룬다. 미루지 않으면 요청이 두 배가 되고 목록이 눈앞에서 갈아 끼워진다.
   */
  it("업종을 지정하지 않으면 그 종목의 업종으로 조회한다", async () => {
    enterWith();
    renderRail(42);

    await waitFor(() =>
      expect(routes.called).toContain("/api/companies?industry=finance&sort=change"),
    );
    expect(routes.called.some((path) => path.includes("industry=semiconductor"))).toBe(false);
  });

  /**
   * ★ **고른 종목이 없으면 상세를 조회하지 않는다.**
   *
   * 목록만 보는 화면에서 `useCompanyDetail`이 돌면 `/api/companies/0`이 나가 404가 된다.
   */
  it("고른 종목이 없으면 기본 업종으로 열고 상세를 부르지 않는다", async () => {
    enterWith();
    renderRail(null);

    await waitFor(() =>
      expect(routes.called).toContain("/api/companies?industry=semiconductor&sort=change"),
    );
    expect(routes.called.some((path) => /\/api\/companies\/\d+$/.test(path))).toBe(false);
  });

  /** ★ 주소가 이긴다 — 업종을 바꿔 둔 사용자가 종목을 눌러도 그 목록이 유지된다. */
  it("?industry=가 실려 오면 그쪽으로 조회한다", async () => {
    enterWith("industry=auto&sort=per");
    renderRail(42);

    await waitFor(() => expect(routes.called).toContain("/api/companies?industry=auto&sort=per"));
  });

  /**
   * ★ 지금 보고 있는 줄을 말한다.
   *
   * 링크는 **진짜 주소 이동**이므로 `aria-current="page"`가 참이다(`aria-pressed`가 아니다 —
   * 그건 눌러서 켜고 끄는 것으로 읽힌다).
   */
  it("선택된 줄에만 aria-current=page가 붙는다", async () => {
    enterWith();
    renderRail(2);

    const links = await within(rail()).findAllByRole("link");
    expect(links).toHaveLength(3);

    const current = links.filter((link) => link.getAttribute("aria-current") === "page");
    expect(current).toHaveLength(1);
    expect(current[0]).toHaveAttribute("href", "/stocks?industry=finance&sort=change&company=2");
  });

  /**
   * ★ 줄을 누르면 **지금 걸린 업종·정렬을 지고 간다.**
   *
   * 빼면 누르는 순간 목록이 그 종목의 업종으로 되돌아가 훑던 자리를 잃는다.
   */
  it("줄 링크가 업종·정렬을 싣는다", async () => {
    enterWith("industry=auto&sort=per");
    renderRail(42);

    const links = await within(rail()).findAllByRole("link");
    expect(links[0]).toHaveAttribute("href", "/stocks?industry=auto&sort=per&company=1");
  });
});

describe("종목 목록 — 요약 줄 (FR-001)", () => {
  it("업종·종목 수·업종 평균을 말한다", async () => {
    enterWith("industry=auto");
    renderRail(null);

    // 목록이 도착할 때까지 기다린다 — `자동차`만 보면 업종 드롭다운의 `<option>`이 걸려
    // **아직 아무것도 안 그려진 화면에서 통과한다.**
    await within(rail()).findAllByRole("link");

    // 한 줄로 붙어 있어야 요약이다 — 조각만 맞으면 순서가 뒤집혀도 통과한다.
    expect(rail()).toHaveTextContent("자동차 · 3종목 · 업종 평균 +1.8%");
  });

  /**
   * ★ **0건이면 평균을 말하지 않는다.** 계약이 `industryAvgChangePct`를 non-null로 두어
   * 서버가 `0`을 내리는데, 그것을 `업종 평균 +0.0%`로 그리면 *"평균이 0이다"*라는 거짓이 된다
   * (FR-023 — 0이나 `-`로 표시하지 않는다).
   */
  it("0종목이면 업종 평균을 그리지 않는다", async () => {
    routes.count = 0;
    enterWith();
    renderRail(null);

    await within(rail()).findByText(/0종목/);
    expect(rail()).toHaveTextContent("반도체 · 0종목");
    expect(rail()).not.toHaveTextContent("업종 평균");
  });
});

describe("종목 목록 — 줄이 지고 있는 것 (FR-004 · FR-005)", () => {
  /**
   * ★ 카드 그리드를 걷으면서 **거래량 배수·토픽 칩이 줄로 옮겨 왔다.** 여기서 빠지면
   * 그 정보가 서비스에서 통째로 사라진다 — 화면은 멀쩡해 보인다.
   */
  it("거래량 배수와 토픽 건수를 그린다", async () => {
    enterWith();
    renderRail(null);

    const links = await within(rail()).findAllByRole("link");
    expect(links[0]).toHaveTextContent("거래량 3.2×");
    expect(links[0]).toHaveTextContent("토픽 2건");
  });

  /** 급증(2배 이상)은 색만으로 말하지 않는다 — 읽히는 말이 따라붙는다(AGENTS.md §6). */
  it("급증에는 읽히는 말이 함께 붙는다", async () => {
    enterWith();
    renderRail(null);

    const links = await within(rail()).findAllByRole("link");
    expect(links[0]).toHaveTextContent("평소보다 많이 거래됨");
    expect(links[2]).not.toHaveTextContent("평소보다 많이 거래됨");
  });

  /** 토픽 0건이면 칩을 숨긴다(FR-004) — `토픽 0건`은 정보가 아니라 잡음이다. */
  it("토픽 0건과 배수 없음은 아무것도 그리지 않는다", async () => {
    enterWith();
    renderRail(null);

    const links = await within(rail()).findAllByRole("link");
    expect(links[1]).not.toHaveTextContent("토픽");
    expect(links[1]).not.toHaveTextContent("거래량");
  });

  /**
   * ★ 정렬 뱃지는 **업종 평균을 병기한다**(FR-005 · 헌법 II — 절대값 단독 금지).
   * `PER 8.0`만 보여 주면 사용자가 높은지 낮은지 알 수 없다.
   */
  it("그 지표로 정렬했을 때만 뱃지가 붙고, 업종 평균이 함께 온다", async () => {
    enterWith("sort=per");
    renderRail(null);

    const links = await within(rail()).findAllByRole("link");
    expect(links[0]).toHaveTextContent("PER");
    expect(links[0]).toHaveTextContent("업종 17.4");
  });

  it("다른 정렬에서는 뱃지가 없다", async () => {
    enterWith("sort=change");
    renderRail(null);

    const links = await within(rail()).findAllByRole("link");
    expect(links[0]).not.toHaveTextContent("PER");
  });
});

describe("종목 목록 — 컨트롤", () => {
  /**
   * ★ 업종을 바꿔도 **보고 있는 종목은 그대로다.**
   *
   * 목록을 좁히는 컨트롤이라 `replace`이고(뒤로 가기가 누른 횟수만큼 쌓이면 안 된다),
   * 바꾸지 않은 축(정렬)도 함께 적는다 — 주소 하나가 화면의 조건을 전부 말해야 한다.
   */
  it("업종을 바꾸면 종목을 지킨 채 주소를 갈아 끼운다", async () => {
    enterWith();
    renderRail(42);

    const select = await within(rail()).findByRole("combobox", { name: "업종" });
    await userEvent.selectOptions(select, "auto");

    expect(nav.replaced).toContain("/stocks?industry=auto&sort=change&company=42");
    await waitFor(() => expect(routes.called).toContain("/api/companies?industry=auto&sort=change"));
  });

  /** ★ 고른 종목이 없으면 **종목 없이** 다시 적는다 — 없는 종목을 주소에 만들지 않는다. */
  it("고른 종목이 없으면 주소에 종목을 싣지 않는다", async () => {
    enterWith();
    renderRail(null);

    const select = await within(rail()).findByRole("combobox", { name: "업종" });
    await userEvent.selectOptions(select, "oil");

    expect(nav.replaced).toContain("/stocks?industry=oil&sort=change");
  });

  it("정렬을 바꾸면 업종이 주소에 남는다", async () => {
    enterWith("industry=oil");
    renderRail(42);

    const select = await within(rail()).findByRole("combobox", { name: "정렬" });
    await userEvent.selectOptions(select, "volume");

    expect(nav.replaced).toContain("/stocks?industry=oil&sort=volume&company=42");
  });
});

/**
 * 자동 선택은 **주소를 바꿔서** 일어난다. 실제 화면은 그 주소에서 종목을 되읽으므로
 * (`app/stocks/page.tsx`) 한 번 고르면 멈춘다. 프롭을 고정한 채로 테스트하면 그 되먹임이
 * 없어 effect가 끝없이 돌고, **테스트만 무한 루프에 빠진다.** 화면과 같은 배선을 흉내 낸다.
 */
function AutoSelectHarness({ autoSelectFirst }: { autoSelectFirst: boolean }) {
  const params = useSearchParams();
  return (
    <ScreenerRail companyId={selectedCompanyId(params)} autoSelectFirst={autoSelectFirst} />
  );
}

function renderAutoSelect(autoSelectFirst: boolean) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <AutoSelectHarness autoSelectFirst={autoSelectFirst} />
    </QueryClientProvider>,
  );
}

describe("종목 목록 — 첫 종목 자동 선택 (FR-007)", () => {
  /**
   * ★ 넓은 화면에서는 **빈 칸을 보여 주지 않는다.** 목록이 도착하면 첫 종목을 연다.
   *
   * `replace`인 것이 중요하다 — `push`면 뒤로 가기로 돌아왔을 때 다시 자동으로 골라 버려
   * **화면을 떠날 수가 없다.**
   */
  it("켜져 있으면 목록이 도착하는 대로 첫 종목을 연다", async () => {
    enterWith();
    renderAutoSelect(true);

    await waitFor(() =>
      expect(nav.replaced).toContain("/stocks?industry=semiconductor&sort=change&company=1"),
    );
    // ★ **한 번만 한다.** 고른 뒤에도 계속 고르면 주소가 끝없이 갈아 끼워진다.
    expect(nav.replaced).toHaveLength(1);
  });

  /**
   * ★ **좁은 화면에서는 켜지 않는다.** 켜면 목록을 열자마자 상세로 끌려가 목록에 머물 수가
   * 없다 — 그 폭에는 둘이 함께 설 자리가 없기 때문이다.
   */
  it("꺼져 있으면 목록에 머문다", async () => {
    enterWith();
    renderAutoSelect(false);

    await within(rail()).findAllByRole("link");
    expect(nav.replaced).toHaveLength(0);
  });

  /** 이미 고른 종목이 있으면 건드리지 않는다 — 사용자가 고른 것을 첫 종목으로 되돌리면 안 된다. */
  it("이미 고른 종목이 있으면 바꾸지 않는다", async () => {
    enterWith("company=3");
    renderAutoSelect(true);

    await within(rail()).findAllByRole("link");
    expect(nav.replaced).toHaveLength(0);
  });
});

describe("종목 목록 — 현재가는 하나다", () => {
  /**
   * ★ 선택된 줄은 **시세 스토어를 따른다**(`AGENTS.md §4` · MR !336).
   *
   * 목록 값은 스크리너 응답에서, 바로 옆 헤더 값은 `useQuote()`에서 온다. 그 둘이 이제 같은
   * 뷰포트에 나란히 서므로 선택된 줄만은 헤더와 같은 값을 써야 한다.
   *
   * **상세 응답이 이미 스토어를 채운다**(`useCompanyDetail`의 `ingestQuote`). 그래서 도착한
   * 뒤의 선택된 줄은 처음부터 스크리너 값(20,000)이 아니라 헤더와 같은 값(71,200)이다.
   */
  it("선택된 줄이 스크리너 값이 아니라 시세 스토어 값을 쓴다", async () => {
    enterWith();
    renderRail(2);

    const links = await within(rail()).findAllByRole("link");
    await waitFor(() => expect(links[1]).toHaveTextContent("71,200"));
    expect(links[1]).not.toHaveTextContent("20,000");
    expect(links[1]).toHaveTextContent("-0.84%");

    // 더 최신 값이 오면 따라간다 — 판정은 `asOf`가 한다(`lib/quotes/merge.ts`).
    act(() =>
      ingestQuote({
        companyId: 2,
        price: 25_500,
        currency: "KRW",
        changePct: 4.2,
        prevClose: 24_472,
        delayedMinutes: 0,
        asOf: "2026-09-16T06:00:00Z",
      }),
    );

    await waitFor(() => expect(links[1]).toHaveTextContent("25,500"));
    expect(links[1]).toHaveTextContent("+4.20%");
  });

  /**
   * ★ **선택되지 않은 줄은 구독하지 않는다.**
   *
   * 시세 전송은 id마다 요청을 따로 쏘고 5초마다 돈다 — 여덟 줄을 전부 태우면 5초당 여덟
   * 요청이다. 선택된 종목은 `PriceHeader`가 이미 구독하고 있어 참조 수만 늘고 요청은 늘지 않는다.
   */
  it("선택되지 않은 줄은 시세가 와도 바뀌지 않는다", async () => {
    enterWith();
    renderRail(2);

    const links = await within(rail()).findAllByRole("link");
    expect(links[0]).toHaveTextContent("10,000");

    act(() => {
      ingestQuote({
        companyId: 1,
        price: 99_900,
        currency: "KRW",
        changePct: 9.9,
        prevClose: 90_900,
        delayedMinutes: 0,
        asOf: "2026-09-16T06:00:00Z",
      });
      // 선택된 줄에도 값을 흘려 렌더를 한 번 더 돌린다 — 그래도 1번 줄은 옛 값 그대로여야 한다.
      ingestQuote({
        companyId: 2,
        price: 25_500,
        currency: "KRW",
        changePct: 4.2,
        prevClose: 24_472,
        delayedMinutes: 0,
        asOf: "2026-09-16T06:00:00Z",
      });
    });

    await waitFor(() => expect(links[1]).toHaveTextContent("25,500"));
    expect(links[0]).toHaveTextContent("10,000");
    expect(rail()).not.toHaveTextContent("99,900");
  });
});

describe("종목 목록 — 계측", () => {
  /**
   * ★ 목록을 그린 순간이 `screener:ready`다.
   *
   * 카드 그리드가 있을 때는 그쪽이 찍었다. 그리드를 걷었으므로 **이제 이 목록이 그 지표의
   * 주인이다** — 아무도 안 찍으면 대시보드에서 그 값이 조용히 사라진다.
   */
  it("목록이 그려지면 screener:ready를 찍는다", async () => {
    enterWith();
    renderRail(null);

    await within(rail()).findAllByRole("link");
    expect(perf.marked).toContain("screener:ready");
  });
});
