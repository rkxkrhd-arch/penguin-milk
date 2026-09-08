import { render, screen, waitFor } from "@testing-library/react";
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

function board(over: { top?: Row[]; around?: Row[]; me?: Row | null; rivalCount?: number } = {}) {
  const top = over.top ?? Array.from({ length: 10 }, (_, i) => row(i + 1));
  return {
    tab: "all" as const,
    updatedAt: "2026-09-02T05:32:00Z",
    fx: { rate: 1384.2, asOf: "2026-09-02T02:00:00Z", stale: false },
    total: 100,
    rivalCount: over.rivalCount ?? 0,
    me: over.me ?? null,
    top,
    around: over.around ?? [],
  };
}

function renderTable(data: ReturnType<typeof board>) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return render(<RankingTable board={data as any} />);
}

beforeEach(() => {
  routes.map.clear();
  routes.called.length = 0;
  routes.replaced.length = 0;
});

describe("RankingTable", () => {
  it("확인율 30% 미만은 흐리게, null은 `—` (FR-003)", () => {
    renderTable(
      board({
        top: [
          row(1, { nickname: "확인없음", checkRatePct: 18 }),
          row(2, { nickname: "확인많음", checkRatePct: 92 }),
          row(3, { nickname: "미거래", checkRatePct: null }),
        ],
      }),
    );

    expect(screen.getByText("18.00%").className).toContain("text-ink-faint");
    expect(screen.getByText("92.00%").className).not.toContain("text-ink-faint");
    expect(screen.getByText("—")).toBeInTheDocument();
  });

  it("확인율 30%는 흐리지 않다 — 경계는 미만이다", () => {
    renderTable(board({ top: [row(1, { checkRatePct: 30 })] }));

    expect(screen.getByText("30.00%").className).not.toContain("text-ink-faint");
  });

  it("내 행은 강조되고 닉네임이 링크가 아니다 — 자기 포트폴리오로 가는 길은 헤더다", () => {
    renderTable(board({ top: [row(1, { nickname: "나", isMe: true }), row(2)] }));

    const me = screen.getByTestId("ranking-row-me");
    expect(me.className).toContain("border-neon-blue");
    expect(screen.queryByRole("link", { name: "나" })).toBeNull();
    expect(screen.getByRole("link", { name: "u002" })).toHaveAttribute("href", "/portfolio/2");
  });

  it("생략 구간이 실제로 있을 때만 `···`를 그린다 (FR-002)", () => {
    renderTable(board({ around: [row(44), row(45)] }));
    expect(screen.getByTestId("ranking-gap")).toBeInTheDocument();
  });

  it("내 순위가 11이면 `···`가 없다 — 이어지는 구간을 접지 않는다", () => {
    renderTable(board({ around: [row(11), row(12), row(13)] }));
    expect(screen.queryByTestId("ranking-gap")).toBeNull();
  });

  it("around가 없으면 `···`도 없다 — 내가 top 안인 경우", () => {
    renderTable(board({ around: [] }));
    expect(screen.queryByTestId("ranking-gap")).toBeNull();
  });

  it("수익률 0%는 손익 색을 받지 않는다 — 모르는 값에 의미색을 칠하지 않는다", () => {
    renderTable(board({ top: [row(1, { returnPct: -0.004 })] }));

    // 반올림하면 0.00%다. 원본 부호로 색을 정하면 0%인데 분홍이 된다
    const cell = screen.getByText("0.00%");
    expect(cell.className).toContain("text-ink-dim");
    expect(cell.className).not.toContain("text-neon-pink");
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
    renderTable(board({ top: [row(1)] }));

    const tr = screen.getByTestId("ranking-row");
    expect(tr.className).toContain("grid");
    expect(tr.className).toContain("sm:table-row");
  });

  it("머리글은 모바일에서 숨는다 — 2줄 배치에 6칸 머리글이 맞지 않는다", () => {
    const { container } = renderTable(board({ top: [row(1)] }));

    const thead = container.querySelector("thead")!;
    expect(thead.className).toContain("hidden");
    expect(thead.className).toContain("sm:table-header-group");
  });

  it("머리글이 없는 동안에도 무엇의 숫자인지 읽어 준다", () => {
    renderTable(board({ top: [row(1, { checkRatePct: 66.67 })] }));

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

  /** 순위표 응답 하나 + 그 화면이 함께 읽는 것들. */
  function givenBoard(me: Row | null, top: Row[]) {
    routes.map.set("/api/fx/usdkrw", { rate: 1384.2, asOf: "2026-09-02T02:00:00Z", stale: false });
    routes.map.set("/api/ranking?tab=all", board({ me, top }));
  }

  it("비로그인도 순위표를 조회한다 — 아무 데로도 보내지 않는다", async () => {
    routes.map.set("/api/auth/me", { authenticated: false, nicknameConfirmed: false, user: null });
    givenBoard(null, [row(1), row(2)]);

    renderPage();

    expect(await screen.findByText("u001")).toBeInTheDocument();
    expect(routes.called).toContain("/api/ranking?tab=all");
    expect(routes.replaced).toEqual([]);
  });

  it("비로그인에게는 라이벌 버튼이 없다 — 401이 날 조작을 그리지 않는다", async () => {
    routes.map.set("/api/auth/me", { authenticated: false, nicknameConfirmed: false, user: null });
    givenBoard(null, [row(1), row(2)]);

    renderPage();
    await waitFor(() => expect(screen.getByText("u001")).toBeInTheDocument());

    expect(screen.queryByRole("button", { name: "+ 라이벌" })).toBeNull();
    expect(screen.queryByRole("combobox", { name: "유저 검색" })).toBeNull();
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
});
