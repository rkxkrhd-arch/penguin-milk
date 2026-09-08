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

/**
 * 주소창을 대신하는 아주 작은 라우터.
 *
 * <p>화면이 업종·정렬을 <b>URL에서만</b> 읽으므로(`page.tsx` §업종과 정렬은 URL에 있다),
 * `replace`가 파라미터를 갈아 끼우고 <b>구독자를 깨우는</b> 것까지 흉내 내야 "칩을 누르면
 * 서버 필터가 바뀐다"를 실제로 단언할 수 있다. `replace`를 기록만 하고 끝내면 그 다음 조회가
 * 일어나지 않아, <b>URL은 쓰는데 그 값을 안 읽는 코드</b>도 통과한다.
 *
 * <p>`useSyncExternalStore`인 것은 진짜 라우터가 하는 일이 그것이어서다 — 렌더 중에 최신
 * 스냅샷을 읽고, 바뀌면 구독자만 다시 그린다.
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

/** 링크로 들어온 주소를 세운다. 렌더 전에 부른다 — 진입값이라 도중에 바꾸지 않는다. */
function enterWith(query: string) {
  nav.params = new URLSearchParams(query);
}

const routes = vi.hoisted(() => ({ called: [] as string[], count: 4 }));
vi.mock("@/api/client", () => {
  class ApiError extends Error {
    retryable = true;
  }
  return {
    ApiError,
    api: {
      get: async (path: string) => {
        routes.called.push(path);
        const params = new URLSearchParams(path.split("?")[1] ?? "");
        const sort = params.get("sort") ?? "change";
        const withBadge = sort === "per" || sort === "revenueYoy";
        return {
          industry: params.get("industry"),
          market: params.get("market"),
          sort,
          count: routes.count,
          industryAvgChangePct: -0.57,
          items: Array.from({ length: routes.count }, (_, i) => ({
            /*
              `market`을 안 받으면 **두 시장을 섞어 내린다** — 2026-09-07부터 화면이 그 호출을
              하므로, 목이 전부 KR을 주면 "섞여서 온다"를 단언할 수 없다.
            */
            company: {
              id: i + 1,
              market: params.get("market") ?? (i % 2 === 0 ? "KR" : "US"),
              code: i % 2 === 0 ? `00000${i}` : `TCK${i}`,
              name: `종목${i}`,
              industry: params.get("industry") ?? "semiconductor",
              currency: "KRW",
            },
            price: 41_104,
            priceKrw: 41_104,
            changePct: -2.08 + i,
            volumeRatio: 0.5,
            newsCount: 6,
            badge: withBadge
              ? { metric: sort === "per" ? "per" : "revenue_yoy", value: 8 + i, industryAvg: 17.4 }
              : null,
          })),
        };
      },
    },
  };
});

import StocksPage from "../page";

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <StocksPage />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  routes.called.length = 0;
  routes.count = 4;
  nav.params = new URLSearchParams();
  nav.replaced.length = 0;
  nav.listeners.clear();
});

describe("S6 스크리너 — T046 조립", () => {
  /**
   * ★ 기본값 — 업종 첫 탭(반도체) · 정렬 **많이 오른 순**(FR-003).
   *
   * **`market`이 붙지 않는 것이 핵심이다**(2026-09-07 오너 결정 — 두 시장을 한 목록에).
   * 붙으면 서버가 한 시장만 걸러 주고 국기 구분도 의미를 잃는다. FR-002는 `기본 국내`로
   * 남아 있어 이 단언과 스펙이 어긋난 상태다 — 정정을 요청해 두었다.
   */
  it("★ 첫 조회는 반도체 · change이고 market을 보내지 않는다", async () => {
    renderPage();

    await waitFor(() =>
      expect(routes.called).toContain("/api/companies?industry=semiconductor&sort=change"),
    );
    expect(routes.called.some((path) => path.includes("market="))).toBe(false);
  });

  /**
   * ★ 시장을 고르는 컨트롤이 **없다.** 탭이 남아 있으면 눌러서 한 시장으로 좁힐 수 있게 되고,
   * 그 상태에서는 카드 국기가 전부 같은 것이 되어 이 화면의 전제가 무너진다.
   */
  it("★ 시장 탭이 없다", async () => {
    renderPage();
    await waitFor(() => expect(routes.called.length).toBeGreaterThan(0));

    expect(screen.queryByRole("group", { name: "시장" })).toBeNull();
    expect(screen.queryByRole("button", { name: "국내" })).toBeNull();
    // `미국`은 국가명이라 카드 안 `sr-only`에도 있다 — 누를 수 있는 것만 없어야 한다
    expect(screen.queryByRole("button", { name: "미국" })).toBeNull();
  });

  /** ★ 두 시장 종목이 **한 그리드에** 온다 — 국기는 카드가 그린다(`CompanyCard`). */
  it("★ 국내와 미국 종목이 한 목록에 섞여 온다", async () => {
    renderPage();

    await waitFor(() => expect(screen.getAllByRole("listitem")).toHaveLength(4));
    expect(screen.getAllByText("대한민국")).toHaveLength(2);
    expect(screen.getAllByText("미국")).toHaveLength(2);
  });

  /**
   * ★ 탭이 **서버 필터를 바꾼다.** 클라이언트에서 걸러내면 `count`와 업종 평균이 전체 기준으로
   * 남아 요약 줄이 목록과 어긋난다.
   */
  it("★ 업종 탭을 바꾸면 그 업종으로 다시 조회한다", async () => {
    renderPage();
    await waitFor(() => expect(routes.called.length).toBeGreaterThan(0));

    await userEvent.click(screen.getByRole("button", { name: "자동차" }));

    await waitFor(() => expect(routes.called).toContain("/api/companies?industry=auto&sort=change"));
  });

  /** ★ 드롭다운을 바꾸면 **서버 정렬**이 바뀐다 — 클라이언트에서 다시 세우지 않는다. */
  it("★ 정렬을 바꾸면 그 정렬로 다시 조회한다", async () => {
    renderPage();
    await waitFor(() => expect(routes.called.length).toBeGreaterThan(0));

    await userEvent.selectOptions(screen.getByLabelText("정렬"), "per");

    await waitFor(() =>
      expect(routes.called).toContain("/api/companies?industry=semiconductor&sort=per"),
    );
  });

  /**
   * FR-003 — **라벨은 이 문구 그대로.** 다듬으면 스펙 위반이다.
   *
   * 드롭다운이 되면서 `getByRole("button")`으로는 못 찾는다. `<option>`의 role은 `option`이고,
   * **접힌 상태에서도 접근성 트리에 있다** — 열어 보지 않아도 단언할 수 있다.
   */
  it("★ 정렬 라벨 4개가 FR-003 문구 그대로다", async () => {
    renderPage();
    const select = screen.getByLabelText("정렬");

    for (const label of [
      "많이 오른 순",
      "평소보다 많이 거래된 순",
      "이익 대비 싼 순",
      "잘 크고 있는 순",
    ]) {
      expect(within(select).getByRole("option", { name: label })).toBeInTheDocument();
    }
  });

  /**
   * ★ 라벨이 컨트롤에 **이어져 있어야** 한다. `<span>정렬</span>`을 옆에 두는 예전 배치를
   * 그대로 옮기면 스크린리더에서 이름 없는 콤보박스가 된다 — `getByLabelText`가 그것을 잡는다.
   */
  it("★ 정렬 드롭다운에 이름이 붙어 있다", async () => {
    renderPage();

    const select = screen.getByRole("combobox", { name: "정렬" });
    expect(select).toHaveValue("change");
  });

  it("업종 탭 6개가 한글 라벨로 있다", async () => {
    renderPage();
    const group = screen.getByRole("group", { name: "업종" });

    for (const label of ["반도체", "자동차", "석유", "금융", "통신", "재생에너지"]) {
      expect(within(group).getByRole("button", { name: label })).toBeInTheDocument();
    }
  });

  it("업종 탭은 눌린 것이 하나다", async () => {
    renderPage();

    const pressed = within(screen.getByRole("group", { name: "업종" }))
      .getAllByRole("button")
      .filter((b) => b.getAttribute("aria-pressed") === "true");
    expect(pressed).toHaveLength(1);
  });

  /**
   * FR-001 — 요약 줄 `반도체 · 4종목 · 업종 평균 -0.6%`.
   *
   * ⚠️ `/반도체/`로 기다리지 않는다 — **업종 탭 버튼이 같은 글자를 갖고 있어** 데이터가
   * 도착하기 전에 통과한다. 종목 수는 요약 줄에만 있으므로 그걸 기다린다.
   */
  it("요약 줄에 업종·종목수·업종 평균이 온다", async () => {
    renderPage();

    expect(await screen.findByText(/4종목/)).toBeInTheDocument();
    expect(screen.getByText(/업종 평균 -0\.6%/)).toBeInTheDocument();
    // 요약 줄의 업종명 — 탭이 아니라 `<p>` 안이다
    expect(screen.getByText(/4종목/).closest("p")?.textContent).toContain("반도체");
  });

  /**
   * ★ 종목이 0건이면 **평균을 말하지 않는다.** 계약이 `industryAvgChangePct`를 non-null로 두어
   * 서버가 0을 내리는데, `업종 평균 +0.0%`는 "평균이 0이다"라는 거짓이다(FR-023).
   */
  it("★ 0종목이면 업종 평균을 그리지 않는다 — 0.0%를 쓰지 않는다", async () => {
    routes.count = 0;
    renderPage();

    expect(await screen.findByText(/0종목/)).toBeInTheDocument();
    expect(screen.queryByText(/업종 평균/)).toBeNull();
  });

  /** 그리드는 카드 목록이다 — 001 골격의 4열 표가 남아 있으면 깨진다. */
  it("★ 표가 아니라 카드 그리드다", async () => {
    const { container } = renderPage();

    await waitFor(() => expect(screen.getAllByRole("listitem")).toHaveLength(4));
    expect(container.querySelector("table")).toBeNull();
  });

  it("카드에서 상세로 가는 링크가 붙는다", async () => {
    renderPage();
    await waitFor(() => expect(screen.getAllByRole("listitem")).toHaveLength(4));

    expect(screen.getAllByRole("link")[0]).toHaveAttribute("href", "/stocks/1");
  });
});

/**
 * 업종·정렬이 URL에 있다 (`screens.md S6` 진입점 · `contracts/README.md` 요청 ⑮ 선택지 A).
 *
 * <p>두 방향을 모두 단언한다 — **읽기**(주소를 열면 그 조건으로 조회한다)와
 * **쓰기**(컨트롤을 만지면 주소가 그렇게 바뀐다). 한쪽만 있으면 링크는 만드는데 안 읽거나,
 * 읽기는 하는데 주소가 안 바뀌어 **공유해도 기본 화면이 열리는** 상태를 놓친다.
 */
describe("S6 스크리너 — 업종·정렬이 주소에 실린다", () => {
  /** ★ S1 업종별 토픽 행·업종 뱃지가 만드는 주소(`screenerHref`)로 들어온 경우다. */
  it("★ `?industry=`로 들어오면 그 업종으로 조회한다", async () => {
    enterWith("industry=auto");
    renderPage();

    await waitFor(() => expect(routes.called).toContain("/api/companies?industry=auto&sort=change"));
  });

  /** ★ 그 업종 칩이 **켜진 채로** 열린다 — 목록만 바뀌고 칩이 첫 탭에 남으면 화면이 거짓말한다. */
  it("★ `?industry=`로 들어오면 그 업종 칩이 켜져 있다", async () => {
    enterWith("industry=telecom");
    renderPage();

    const group = screen.getByRole("group", { name: "업종" });
    expect(within(group).getByRole("button", { name: "통신" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(within(group).getByRole("button", { name: "반도체" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  });

  /** ★ 공유받은 링크가 **두 조건을 다 실어** 오는 경우 — 정렬까지 그대로 열려야 한다. */
  it("★ 업종과 정렬을 함께 실은 주소가 그대로 열린다", async () => {
    enterWith("industry=finance&sort=per");
    renderPage();

    await waitFor(() => expect(routes.called).toContain("/api/companies?industry=finance&sort=per"));
    expect(screen.getByRole("combobox", { name: "정렬" })).toHaveValue("per");
  });

  /**
   * ★ 모르는 값은 **그 축만** 기본값으로 떨어진다. 그대로 서버에 넘기면 400이라 목록을 통째로
   * 잃는데, 낡은 링크 하나 때문에 화면이 죽는 것은 나쁜 거래다(`lib/industry`의 `industryOrNull`).
   *
   * `constructor`를 쓰는 것은 `Object.prototype` 때문이다 — `MAP[key] !== undefined`로 걸렀다면
   * 함수를 얻어 통과하고 `?industry=constructor`가 그대로 서버로 나간다(`lib/lookup.ts`).
   */
  it("★ 계약에 없는 업종·정렬이 실려 오면 기본값으로 연다", async () => {
    enterWith("industry=constructor&sort=toString");
    renderPage();

    await waitFor(() =>
      expect(routes.called).toContain("/api/companies?industry=semiconductor&sort=change"),
    );
    expect(routes.called.some((path) => path.includes("constructor"))).toBe(false);
  });

  /** ★ 칩을 누르면 **주소가 바뀐다** — 이게 없으면 지금 보는 목록을 공유할 방법이 없다. */
  it("★ 업종을 바꾸면 주소에 실린다", async () => {
    renderPage();
    await waitFor(() => expect(routes.called.length).toBeGreaterThan(0));

    await userEvent.click(screen.getByRole("button", { name: "석유" }));

    expect(nav.replaced).toContain("/stocks?industry=oil&sort=change");
  });

  /**
   * ★ 한 축을 바꿔도 **다른 축이 주소에 남는다.** 안 그러면 정렬을 고른 사람이 업종을 바꾸는
   * 순간 정렬이 조용히 기본값으로 돌아간다.
   */
  it("★ 정렬을 걸어 둔 채 업종을 바꾸면 정렬이 주소에 남는다", async () => {
    enterWith("industry=auto&sort=revenueYoy");
    renderPage();
    await waitFor(() => expect(routes.called.length).toBeGreaterThan(0));

    await userEvent.click(screen.getByRole("button", { name: "금융" }));

    expect(nav.replaced).toContain("/stocks?industry=finance&sort=revenueYoy");
    await waitFor(() =>
      expect(routes.called).toContain("/api/companies?industry=finance&sort=revenueYoy"),
    );
  });

  /**
   * ★ 정렬이 기본값이어도 **주소에 적는다.** 생략하면 나중에 기본 정렬이 바뀔 때 옛 링크가
   * 다른 목록을 열게 된다 — 공유한 사람이 보던 화면이 아니게 된다.
   */
  it("★ 기본 정렬도 주소에 적힌다", async () => {
    renderPage();
    await waitFor(() => expect(routes.called.length).toBeGreaterThan(0));

    await userEvent.click(screen.getByRole("button", { name: "자동차" }));

    expect(nav.replaced).toContain("/stocks?industry=auto&sort=change");
  });
});
