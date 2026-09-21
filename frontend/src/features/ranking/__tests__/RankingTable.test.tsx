import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

// next/link만 쓰므로 라우터 컨텍스트는 필요 없다.
const routes = vi.hoisted(() => ({
  map: new Map<string, unknown>(),
  called: [] as string[],
  replaced: [] as string[],
}));
vi.mock("@/api/client", () => ({
  AUTH_REQUIRED_EVENT: "auth:required",
  ApiError: class ApiError extends Error {
    retryable = false;
  },
  api: {
    get: async (path: string) => {
      routes.called.push(path);
      if (!routes.map.has(path)) throw new Error(`404 ${path}`);
      return routes.map.get(path);
    },
  },
}));

/**
 * `RequireAuth`(001 T067)가 라우터를 쓴다 — 비로그인이면 뉴스 화면으로 보낸다.
 * jsdom에는 app router가 없으므로 목을 두고, **어디로 보냈는지**를 단언 대상으로 삼는다.
 */
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: routes.replaced.push.bind(routes.replaced), push: () => {} }),
  usePathname: () => "/ranking",
  useSearchParams: () => new URLSearchParams(),
}));

import { RankingTable } from "../RankingTable";
import { MyRankBar } from "../MyRankBar";
import RankingPage from "@/app/ranking/page";

type Row = {
  rank: number;
  userId: number;
  nickname: string;
  totalAssetKrw: number;
  returnPct: number;
  checkRatePct: number | null;
  isRival: boolean;
  isMe: boolean;
};

function row(rank: number, over: Partial<Row> = {}): Row {
  return {
    rank,
    userId: rank,
    nickname: `u${String(rank).padStart(3, "0")}`,
    totalAssetKrw: 10_000_000 + (100 - rank) * 1_000,
    returnPct: 1.5,
    checkRatePct: 50,
    isRival: false,
    isMe: false,
    ...over,
  };
}

/** 한 페이지 응답 — 계약 `Ranking` 그대로. */
function page(over: { items?: Row[]; me?: Row | null; nextCursor?: string | null } = {}) {
  return {
    tab: "all" as const,
    updatedAt: "2026-09-02T05:32:00Z",
    fx: { rate: 1384.2, asOf: "2026-09-02T02:00:00Z", stale: false },
    total: 100,
    rivalCount: 0,
    me: over.me ?? null,
    items: over.items ?? Array.from({ length: 10 }, (_, i) => row(i + 1)),
    nextCursor: over.nextCursor ?? null,
  };
}

function renderTable(
  rows: Row[],
  over: { hasMore?: boolean; onMore?: () => void; isLoadingMore?: boolean } = {},
) {
  return render(
    <RankingTable
      rows={rows}
      total={100}
      hasMore={over.hasMore ?? false}
      onMore={over.onMore ?? (() => {})}
      isLoadingMore={over.isLoadingMore}
    />,
  );
}

beforeEach(() => {
  routes.map.clear();
  routes.called.length = 0;
  routes.replaced.length = 0;
});

describe("RankingTable", () => {
  it("확인율 30% 미만은 흐리게, null은 `—` (FR-003)", () => {
    renderTable([
      row(1, { nickname: "확인없음", checkRatePct: 18 }),
      row(2, { nickname: "확인많음", checkRatePct: 92 }),
      row(3, { nickname: "미거래", checkRatePct: null }),
    ]);

    expect(screen.getByText("18.00%").className).toContain("text-ink-faint");
    expect(screen.getByText("92.00%").className).not.toContain("text-ink-faint");
    expect(screen.getByText("—")).toBeInTheDocument();
  });

  it("확인율 30%는 흐리지 않다 — 경계는 미만이다", () => {
    renderTable([row(1, { checkRatePct: 30 })]);

    expect(screen.getByText("30.00%").className).not.toContain("text-ink-faint");
  });

  /**
   * ⚠️ <b>2026-09-21에 뒤집었다.</b> 종전 단언은 *"내 행의 닉네임은 링크가 아니다 — 자기
   * 포트폴리오로 가는 길은 헤더다"*였는데, <b>그 헤더가 없어졌다</b>(길은 계정 메뉴 안에 있다).
   * 표 안에서 옆줄이 전부 눌리는데 내 이름만 죽어 있을 이유가 사라졌고, 004 US4의 Independent
   * Test도 `내 닉네임 클릭`을 적고 있다.
   *
   * <p>내 줄만 목적지가 `me`인 것이 이 단언의 요점이다. 계정 메뉴와 같은 주소여야 자기
   * 포트폴리오가 한 주소이고 캐시도 한 칸이다.
   */
  it("내 행은 강조되고 닉네임이 `/portfolio/me`로 간다", () => {
    renderTable([row(1, { nickname: "나", isMe: true }), row(2)]);

    const me = screen.getByTestId("ranking-row-me");
    expect(me.className).toContain("border-neon-blue");
    expect(screen.getByRole("link", { name: "나" })).toHaveAttribute("href", "/portfolio/me");
    expect(screen.getByRole("link", { name: "u002" })).toHaveAttribute("href", "/portfolio/2");
  });

  it("수익률 0%는 손익 색을 받지 않는다 — 모르는 값에 의미색을 칠하지 않는다", () => {
    renderTable([row(1, { returnPct: -0.004 })]);

    // 반올림하면 0.00%다. 원본 부호로 색을 정하면 0%인데 분홍이 된다
    const cell = screen.getByText("0.00%");
    expect(cell.className).toContain("text-ink-dim");
    expect(cell.className).not.toContain("text-neon-pink");
  });
});

/**
 * 이어 읽기 (FR-002 개정 2026-09-21).
 *
 * <p><b>`더 보기` 버튼이 남아 있는지를 먼저 잰다.</b> 관찰자만 두면 눈으로 보는 사람에게는
 * 멀쩡해 보이지만 탭으로 목록을 훑는 사람은 목록 끝에 닿을 방법이 없다 — 그 사고는 화면을
 * 봐서는 드러나지 않으므로 테스트가 대신 지킨다.
 *
 * <p>jsdom에는 `IntersectionObserver`가 없어 `vitest.setup`이 스텁을 세워 두었고, 그 스텁은
 * `observe()` 직후 <b>보이는 것으로</b> 한 번 알린다(010 T030). 그래서 여기서는 자동 이어 읽기가
 * 곧바로 한 번 일어난다 — 실제 브라우저에서 버튼이 화면 안에 있을 때와 같은 상황이다.
 */
describe("RankingTable — 이어 읽기", () => {
  it("더 남았으면 `더 보기`가 있고, 끝이면 없다", () => {
    const { unmount } = renderTable([row(1)], { hasMore: true });
    expect(screen.getByRole("button", { name: "더 보기" })).toBeInTheDocument();
    unmount();

    renderTable([row(1)], { hasMore: false });
    expect(screen.queryByTestId("ranking-more")).toBeNull();
  });

  it("★ 버튼을 누르면 이어 읽는다 — 키보드로 목록 끝에 닿는 유일한 길이다", async () => {
    const real = globalThis.IntersectionObserver;
    /*
     * 관찰자를 **말 없는 것으로** 바꾼다. `vitest.setup`의 스텁은 `observe()` 직후 보이는
     * 것으로 알리는데, 그러면 이 테스트는 버튼이 없어도 통과한다 — 세려는 것은 누른 것뿐이다.
     * 지우지 않고 바꾸는 이유: `next/link`가 같은 API로 프리페치를 건다(지우면 렌더가 죽는다).
     */
    globalThis.IntersectionObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
      takeRecords() {
        return [];
      }
    } as unknown as typeof IntersectionObserver;
    try {
      const onMore = vi.fn();
      renderTable([row(1)], { hasMore: true, onMore });

      expect(onMore).not.toHaveBeenCalled();
      await userEvent.click(screen.getByRole("button", { name: "더 보기" }));

      expect(onMore).toHaveBeenCalledTimes(1);
    } finally {
      globalThis.IntersectionObserver = real;
    }
  });

  it("버튼이 화면에 들어오면 알아서 이어 읽는다", () => {
    const onMore = vi.fn();
    renderTable([row(1)], { hasMore: true, onMore });

    expect(onMore).toHaveBeenCalled();
  });

  it("★ 불러오는 중에는 관찰자가 다시 부르지 않는다 — 같은 페이지를 두 번 붙이지 않는다", () => {
    const onMore = vi.fn();
    renderTable([row(1)], { hasMore: true, onMore, isLoadingMore: true });

    expect(onMore).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "불러오는 중" })).toBeDisabled();
  });

  it("몇 명 중 몇 명까지 보이는지 말한다 — 표에 들어선 사람이 듣는 문장이다", () => {
    const { container } = renderTable([row(1), row(2)], { hasMore: true });

    expect(container.querySelector("caption")!.textContent)
      .toContain("100명 가운데 2명까지");
  });
});

/**
 * 내 순위 고정 줄 (SC-001) — 예전의 `내 주변 ±3`과 `···`를 대신한다.
 */
describe("MyRankBar", () => {
  it("순위·닉네임·자산·수익률·확인율을 한 줄에 담는다", () => {
    render(<MyRankBar row={row(47, { nickname: "나", returnPct: 2.31, checkRatePct: 62.5 })} />);

    const bar = screen.getByTestId("ranking-me-bar");
    expect(bar).toHaveTextContent("47위");
    expect(bar).toHaveTextContent("나");
    expect(bar).toHaveTextContent("+2.31%");
    expect(bar).toHaveTextContent("62.50%");
  });

  it("주문 0건은 `—`다 — 0%로 쓰면 아무것도 확인하지 않은 사람과 구분되지 않는다", () => {
    render(<MyRankBar row={row(47, { checkRatePct: null })} />);

    expect(screen.getByTestId("ranking-me-bar")).toHaveTextContent("—");
  });

  /**
   * 100등에게는 이 줄이 자기 이름이 보이는 유일한 자리다 — 내 행이 목록 안으로 들어올 때까지
   * 스크롤해야 하므로, 표의 내 행만 링크로 두면 요청의 절반만 이룬다.
   */
  it("이름을 누르면 내 포트폴리오로 간다", () => {
    render(<MyRankBar row={row(47, { nickname: "나" })} />);

    expect(screen.getByRole("link", { name: "나" })).toHaveAttribute("href", "/portfolio/me");
  });
});

/**
 * 모바일 2줄 배치 (`screens.md §8` S8).
 *
 * <p>레이아웃은 CSS라 jsdom에서 실제 폭을 재지 못한다. 대신 <b>두 배치가 함께 선언돼 있는지</b>를
 * 본다 — 한쪽만 남으면 390px에서 가로 스크롤이 생기거나 데스크톱에서 표가 무너진다.
 * 머리글이 모바일에서 숨는 대신 각 셀이 `sr-only` 라벨을 갖는 것도 함께 지킨다.
 */
describe("RankingTable — 모바일 2줄", () => {
  it("행이 모바일 그리드와 데스크톱 표 행을 함께 갖는다", () => {
    renderTable([row(1)]);

    const tr = screen.getByTestId("ranking-row");
    expect(tr.className).toContain("grid");
    expect(tr.className).toContain("sm:table-row");
  });

  it("머리글은 모바일에서 숨는다 — 2줄 배치에 6칸 머리글이 맞지 않는다", () => {
    const { container } = renderTable([row(1)]);

    const thead = container.querySelector("thead")!;
    expect(thead.className).toContain("hidden");
    expect(thead.className).toContain("sm:table-header-group");
  });

  it("머리글이 없는 동안에도 무엇의 숫자인지 읽어 준다", () => {
    renderTable([row(1, { checkRatePct: 66.67 })]);

    // 머리글 셀(`수익률`)과 sr-only 라벨이 함께 있으므로 둘 이상이 잡힌다
    expect(screen.getAllByText(/수익률/).length).toBeGreaterThan(1);
    expect(screen.getAllByText(/확인율/).length).toBeGreaterThan(1);
  });
});

/**
 * 화면이 인증 상태로 무엇을 가르는가 (FR-005 개정 2026-09-08).
 *
 * <p>예전에 이 자리에 있던 것은 <b>가드</b>였다 — 비로그인·닉네임 미확정이면 조회조차 하지
 * 않고 다른 화면으로 보냈는지를 셌다. 지금 재는 것은 반대다: 순위표는 <b>누구에게나</b>
 * 나가야 하고, 갈리는 것은 <b>참여할 수 있는 조작</b>뿐이다.
 *
 * <p>어디로도 보내지 않았음을 `routes.replaced`로 함께 단언한다. 가드를 되살리면 조회 단언이
 * 아니라 <b>이쪽</b>이 먼저 깨진다 — 화면이 그려지지 않는 것과 다른 곳으로 떠난 것은 다르다.
 */
describe("RankingPage 인증 경계", () => {
  function renderPage() {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    return render(
      <QueryClientProvider client={queryClient}>
        <RankingPage />
      </QueryClientProvider>,
    );
  }

  /** 순위표 첫 페이지 하나 + 그 화면이 함께 읽는 것들. 이어질 페이지는 두지 않는다. */
  function givenBoard(me: Row | null, items: Row[]) {
    routes.map.set("/api/fx/usdkrw", { rate: 1384.2, asOf: "2026-09-02T02:00:00Z", stale: false });
    routes.map.set("/api/ranking?tab=all", page({ me, items }));
  }

  it("비로그인도 순위표를 조회한다 — 아무 데로도 보내지 않는다", async () => {
    routes.map.set("/api/auth/me", { authenticated: false, nicknameConfirmed: false, user: null });
    givenBoard(null, [row(1), row(2)]);

    renderPage();

    expect(await screen.findByText("u001")).toBeInTheDocument();
    expect(routes.called).toContain("/api/ranking?tab=all");
    expect(routes.replaced).toEqual([]);
  });

  it("비로그인에게는 라이벌 버튼도 내 순위 줄도 없다 — 401이 날 조작을 그리지 않는다", async () => {
    routes.map.set("/api/auth/me", { authenticated: false, nicknameConfirmed: false, user: null });
    givenBoard(null, [row(1), row(2)]);

    renderPage();
    await waitFor(() => expect(screen.getByText("u001")).toBeInTheDocument());

    expect(screen.queryByRole("button", { name: "+ 라이벌" })).toBeNull();
    expect(screen.queryByRole("combobox", { name: "유저 검색" })).toBeNull();
    expect(screen.queryByTestId("ranking-me-bar")).toBeNull();
  });

  it("닉네임 미확정도 조회한다 — 닉네임 화면으로 튕기지 않는다", async () => {
    routes.map.set("/api/auth/me", { authenticated: true, nicknameConfirmed: false, user: null });
    givenBoard(null, [row(1)]);

    renderPage();

    expect(await screen.findByText("u001")).toBeInTheDocument();
    expect(routes.replaced).toEqual([]);
  });

  it("닉네임까지 확정되면 내 행과 라이벌 버튼이 함께 온다", async () => {
    routes.map.set("/api/auth/me", {
      authenticated: true,
      nicknameConfirmed: true,
      user: { id: 1, nickname: "penguin1" },
    });
    givenBoard(row(1, { isMe: true, nickname: "penguin1" }), [
      row(1, { isMe: true, nickname: "penguin1" }),
      row(2),
    ]);

    renderPage();

    expect(await screen.findByTestId("ranking-row-me")).toBeInTheDocument();
    expect(routes.called).toContain("/api/ranking?tab=all");
    // 내 행에는 버튼이 없고(FR-010) 남의 행에는 있다 — 하나만 잡히는 것이 그 뜻이다.
    expect(screen.getAllByRole("button", { name: "+ 라이벌" })).toHaveLength(1);
  });

  /**
   * ★ 100등의 자기 행 (SC-001). 목록에 없는 사람이라 <b>고정 줄이 유일한 자리</b>다 —
   * 여기가 깨지면 예전의 `내 주변 ±3`을 없앤 대가만 남고 얻은 것이 없다.
   */
  it("★ 내 행이 첫 페이지 밖이어도 고정 줄로 보인다", async () => {
    routes.map.set("/api/auth/me", {
      authenticated: true,
      nicknameConfirmed: true,
      user: { id: 100, nickname: "꼴찌" },
    });
    givenBoard(row(100, { userId: 100, nickname: "꼴찌", isMe: true }), [row(1), row(2)]);

    renderPage();

    const bar = await screen.findByTestId("ranking-me-bar");
    expect(bar).toHaveTextContent("100위");
    expect(bar).toHaveTextContent("꼴찌");
    // 목록에는 없다 — 고정 줄이 그 자리를 대신하는 것이 이 설계의 전부다.
    expect(screen.queryByTestId("ranking-row-me")).toBeNull();
  });

  it("★ 이어 붙인 목록에 같은 사람이 두 번 나오지 않는다 (SC-012)", async () => {
    routes.map.set("/api/auth/me", { authenticated: false, nicknameConfirmed: false, user: null });
    routes.map.set("/api/fx/usdkrw", { rate: 1384.2, asOf: "2026-09-02T02:00:00Z", stale: false });
    routes.map.set(
      "/api/ranking?tab=all",
      page({ items: [row(1), row(2)], nextCursor: "cursor-2" }),
    );
    routes.map.set(
      "/api/ranking?tab=all&cursor=cursor-2",
      page({ items: [row(3), row(4)], nextCursor: null }),
    );

    renderPage();

    // 관찰자가 첫 페이지 직후 두 번째를 부른다(`vitest.setup`의 스텁이 보이는 것으로 알린다).
    expect(await screen.findByText("u004")).toBeInTheDocument();
    expect(screen.getAllByText("u002")).toHaveLength(1);
    expect(screen.getAllByTestId("ranking-row")).toHaveLength(4);
    // 마지막 페이지에는 커서가 없으므로 `더 보기`도 사라진다.
    expect(screen.queryByTestId("ranking-more")).toBeNull();
  });
});
