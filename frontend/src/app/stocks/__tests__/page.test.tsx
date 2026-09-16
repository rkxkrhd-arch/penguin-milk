import { render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 주식 화면의 **배선** (2026-09-16 · `app/stocks/page.tsx`).
 *
 * <p>목록과 상세가 한 주소를 쓰게 되면서, 이 화면이 하는 일은 셋으로 줄었다 —
 * 주소에서 종목을 읽고, 폭을 보고, <b>무엇을 마운트할지</b> 정한다. 목록 자체의 규칙은
 * `ScreenerRail`이, 상세는 `StockDetailShell`이 각자 자기 테스트를 갖는다.
 *
 * <p><b>여기서 지키는 것은 "감추지 않고 마운트하지 않는다"다.</b> `hidden wide:block`으로
 * 감추기만 하면 좁은 화면에서도 그 트리가 서서 조회를 하고, 화면에 닿지도 않는 응답을
 * 모바일이 받아 간다. 렌더 결과가 아니라 <b>실제로 나간 요청</b>을 단언하는 이유다.
 */

const nav = vi.hoisted(() => ({ params: new URLSearchParams(), replaced: [] as string[] }));
vi.mock("next/navigation", async () => {
  const React = await import("react");
  const listeners = new Set<() => void>();
  return {
    useSearchParams: () =>
      React.useSyncExternalStore(
        (onChange: () => void) => {
          listeners.add(onChange);
          return () => listeners.delete(onChange);
        },
        () => nav.params,
        () => nav.params,
      ),
    useRouter: () => ({
      replace: (href: string) => {
        nav.replaced.push(href);
        nav.params = new URLSearchParams(href.split("?")[1] ?? "");
        for (const listener of [...listeners]) listener();
      },
      push: () => {},
    }),
  };
});

vi.mock("next/link", () => ({
  default: ({ children, href, ...rest }: { children: React.ReactNode; href: string }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

/** 목록과 상세는 각자 테스트가 있다 — 여기서는 **어느 쪽이 섰는지**만 본다. */
vi.mock("@/components/stock/ScreenerRail", () => ({
  ScreenerRail: ({
    companyId,
    autoSelectFirst,
  }: {
    companyId: number | null;
    autoSelectFirst: boolean;
  }) => (
    <nav
      aria-label="종목"
      data-company={String(companyId)}
      data-auto-select={String(autoSelectFirst)}
    />
  ),
}));
vi.mock("@/components/stock/StockDetailShell", () => ({
  StockDetailShell: ({ companyId }: { companyId: number }) => (
    <section aria-label="종목 상세" data-company={String(companyId)} />
  ),
}));

vi.mock("@/api/client", () => {
  class ApiError extends Error {
    retryable = true;
  }
  return {
    ApiError,
    api: {
      get: async () => ({ rate: 1384.2, asOf: "2026-09-16T02:00:00Z", stale: false }),
    },
  };
});

import StocksPage from "../page";

/** 화면 폭을 흉내 낸다 — 무엇을 마운트할지가 이 축으로 갈린다(`useIsWide`). */
function setViewport(wide: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: wide,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  }));
}

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <StocksPage />
    </QueryClientProvider>,
  );
}

const list = () => screen.queryByRole("navigation", { name: "종목" });
const detail = () => screen.queryByRole("region", { name: "종목 상세" });

beforeEach(() => {
  vi.unstubAllGlobals();
  nav.params = new URLSearchParams();
  nav.replaced.length = 0;
});

describe("주식 화면 — 넓은 화면(wide)", () => {
  beforeEach(() => setViewport(true));

  /** ★ 목록은 늘 남는다 — 그것이 이 화면을 HTS로 만드는 것이다. */
  it("종목을 고르면 목록과 상세가 함께 선다", async () => {
    nav.params = new URLSearchParams("company=42");
    renderPage();

    await waitFor(() => expect(detail()).toBeInTheDocument());
    expect(list()).toBeInTheDocument();
    expect(detail()).toHaveAttribute("data-company", "42");
  });

  /** ★ 빈 칸을 보여 주지 않는다 — 목록에게 첫 종목을 열라고 시킨다(FR-007). */
  it("종목을 고르지 않았으면 첫 종목을 열라고 시킨다", async () => {
    renderPage();

    await waitFor(() => expect(list()).toBeInTheDocument());
    expect(list()).toHaveAttribute("data-auto-select", "true");
    expect(detail()).toBeNull();
  });
});

describe("주식 화면 — 좁은 화면", () => {
  beforeEach(() => setViewport(false));

  /**
   * ★ **둘 중 하나만 선다.** 그 폭에는 목록 280 + 주문 320을 빼면 본문이 456px밖에 남지
   * 않아 3열이 들어가지 않는다.
   */
  it("종목을 고르면 상세만 선다", async () => {
    nav.params = new URLSearchParams("company=42");
    renderPage();

    await waitFor(() => expect(detail()).toBeInTheDocument());
    expect(list()).toBeNull();
  });

  it("종목을 고르지 않았으면 목록만 선다", async () => {
    renderPage();

    await waitFor(() => expect(list()).toBeInTheDocument());
    expect(detail()).toBeNull();
  });

  /**
   * ★ **자동 선택을 켜지 않는다.** 켜면 목록을 열자마자 상세로 끌려가 목록에 머물 수가 없다 —
   * 그 폭에서는 상세가 목록을 덮기 때문이다.
   */
  it("첫 종목을 저절로 열지 않는다", async () => {
    renderPage();

    await waitFor(() => expect(list()).toBeInTheDocument());
    expect(list()).toHaveAttribute("data-auto-select", "false");
  });
});

/**
 * 제목의 주인은 **지금 본문인 쪽**이다. 둘 다 두면 문서에 `h1`이 둘이 되고, 둘 다 없으면
 * 화면에 제목이 없다 — 카드 그리드를 걷으면서 실제로 잠깐 그렇게 됐다(1920에서 실측).
 *
 * <p>상세가 서 있을 때의 `h1`은 `PriceHeader`가 갖는다(여기서는 목으로 대신한다). 그래서
 * 이 화면이 확인할 수 있는 것은 <b>"상세가 서면 내가 제목을 내놓는다"</b>까지다.
 */
describe("주식 화면 — 제목은 하나다", () => {
  it("좁은 화면에서 목록만 서면 화면 제목을 그린다", async () => {
    setViewport(false);
    renderPage();

    await waitFor(() => expect(list()).toBeInTheDocument());
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("주식 거래소");
  });

  it("넓은 화면에서 첫 종목을 여는 동안에도 제목이 있다", async () => {
    setViewport(true);
    renderPage();

    await waitFor(() => expect(list()).toBeInTheDocument());
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  });

  /** ★ 상세가 서면 **이 화면은 제목을 내놓는다** — 그 자리는 `PriceHeader`의 종목명이다. */
  it("상세가 서면 화면 제목을 그리지 않는다", async () => {
    setViewport(true);
    nav.params = new URLSearchParams("company=42");
    renderPage();

    await waitFor(() => expect(detail()).toBeInTheDocument());
    expect(screen.queryAllByRole("heading", { level: 1 })).toHaveLength(0);
  });
});

/**
 * 기준환율 카드는 **화면에 하나**다 (2026-09-16 요청 · `FxCard`).
 *
 * <p>종목마다 달라지는 값이 아니라 목록 위에 서는 것이 요청이었고, 그러면
 * <b>목록이 없는 좁은 화면 상세에서 환율이 통째로 사라진다</b> — 미국 종목의 원화
 * 환산에 쓴 환율을 볼 길이 없어지므로 SC-007에 걸린다. 그래서 자리를 둘로 두되
 * 둘이 동시에 서지는 않게 했다.
 */
describe("주식 화면 — 기준환율 카드", () => {
  const fxCards = () => screen.queryAllByText(/기준환율/);

  it("넓은 화면에서 목록 위에 하나만 선다", async () => {
    setViewport(true);
    nav.params = new URLSearchParams("company=42");
    renderPage();

    await waitFor(() => expect(fxCards()).toHaveLength(1));
    // 목록과 같은 열에 있고, 상세 열에는 없다.
    expect(detail()!.contains(fxCards()[0])).toBe(false);
  });

  /** ★ 목록이 없으면 상세 위에 선다 — 그러지 않으면 모바일에서 환율이 사라진다. */
  it("좁은 화면 상세에서도 하나는 선다", async () => {
    setViewport(false);
    nav.params = new URLSearchParams("company=42");
    renderPage();

    await waitFor(() => expect(fxCards()).toHaveLength(1));
    expect(list()).toBeNull();
  });

  it("좁은 화면 목록에서도 하나만 선다", async () => {
    setViewport(false);
    renderPage();

    await waitFor(() => expect(fxCards()).toHaveLength(1));
  });
});

/**
 * ★ 화면을 0.8배로 줄인다 (2026-09-16 오너 요청 — *"80%일 때 가장 예쁘다"*).
 *
 * <p>1440에서 콘텐츠가 최대 폭 1700에 못 미쳐 본문 열이 681px로 눌린다. 줌을 내리면 CSS
 * 뷰포트가 넓어져 1700이 걸리고 본문 열이 1020px이 된다 — 그 그림을 `zoom`으로 재현한다.
 *
 * <p><b>`wide`에서만이다.</b> 글자도 0.8배가 되어 캡션 12px이 9.6px이 되는데 좁은 화면에서는
 * 그것을 읽을 수 없고, 그 폭은 1열이라 눌릴 것도 없다. 크기는 jsdom이 재 주지 않으므로
 * 클래스로 잡는다.
 */
describe("주식 화면 — wide에서 0.8배", () => {
  it("화면 뿌리에 wide 한정 줌이 걸린다", async () => {
    setViewport(true);
    const { container } = renderPage();

    await waitFor(() => expect(list()).toBeInTheDocument());
    const root = container.firstElementChild!;
    expect(root.className).toContain("wide:[zoom:0.8]");
  });

  /** 좁은 화면에서도 클래스는 붙어 있지만 `wide:`라 걸리지 않는다 — 조건 없는 `zoom`이면 깨진다. */
  it("조건 없는 줌이 아니다", async () => {
    setViewport(false);
    const { container } = renderPage();

    await waitFor(() => expect(list()).toBeInTheDocument());
    expect(container.firstElementChild!.className).not.toMatch(/(^|\s)\[zoom:/);
  });
});

/**
 * ★ 스크롤 막대를 감춘다 (2026-09-16 오너 요청).
 *
 * <p><b>감추는 것과 스크롤을 없애는 것은 다르다</b>(`screens.md §9`). 막대만 사라지고 스크롤은
 * 그대로 되어야 한다 — `overflow: hidden`으로 때우면 긴 화면에서 아래를 볼 수 없게 된다.
 */
describe("주식 화면 — 스크롤 막대", () => {
  it("문서 막대를 감춘다", async () => {
    setViewport(true);
    renderPage();

    await waitFor(() => expect(list()).toBeInTheDocument());
    const root = document.documentElement;
    expect(root.getAttribute("data-hide-scrollbar")).toBe("true");
    expect(root.style.getPropertyValue("scrollbar-width")).toBe("none");
  });

  /** ★ 스크롤 자체는 살아 있다 — 문서에 `overflow: hidden`을 걸지 않는다. */
  it("스크롤까지 잠그지는 않는다", async () => {
    setViewport(true);
    renderPage();

    await waitFor(() => expect(list()).toBeInTheDocument());
    expect(document.documentElement.style.overflow).not.toBe("hidden");
    expect(document.body.style.overflow).not.toBe("hidden");
  });

  /** ★ 떠나면 되돌린다 — 남기면 다른 화면의 막대가 사라진 채로 굳는다. */
  it("화면을 떠나면 되돌린다", async () => {
    setViewport(true);
    const { unmount } = renderPage();

    await waitFor(() => expect(list()).toBeInTheDocument());
    unmount();

    expect(document.documentElement.getAttribute("data-hide-scrollbar")).toBeNull();
    expect(document.documentElement.style.getPropertyValue("scrollbar-width")).toBe("");
  });
});

describe("주식 화면 — 주소를 읽는 규칙", () => {
  beforeEach(() => setViewport(true));

  /**
   * ★ 알아볼 수 없는 종목 표기는 **목록으로 떨어뜨린다**(`selectedCompanyId`).
   *
   * 그대로 조회에 실으면 400이 나고, 낡은 링크 하나가 화면을 통째로 죽인다.
   */
  it.each(["007", "abc", "0"])("정규화되지 않은 ?company=%s는 목록으로 연다", async (raw) => {
    nav.params = new URLSearchParams(`company=${raw}`);
    renderPage();

    await waitFor(() => expect(list()).toBeInTheDocument());
    expect(detail()).toBeNull();
    expect(list()).toHaveAttribute("data-company", "null");
  });

  it("업종·정렬만 실려 와도 목록으로 연다", async () => {
    nav.params = new URLSearchParams("industry=auto&sort=per");
    renderPage();

    await waitFor(() => expect(list()).toBeInTheDocument());
    expect(detail()).toBeNull();
  });
});
