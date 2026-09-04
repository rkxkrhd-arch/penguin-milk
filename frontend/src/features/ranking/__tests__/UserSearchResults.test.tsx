import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 유저 검색 결과 (FR-010·011).
 *
 * <p><b>렌더가 아니라 일어난 일을 단언한다</b>(AGENTS.md §9) — 어느 경로를 몇 번 불렀는지,
 * 부르지 <b>않았는지</b>를 본다. 화면에 표가 보이는 것만 확인하면 2자 미만에도 서버를 두드리는
 * 회귀나, 라이벌 등록 뒤 결과가 낡은 채 남는 회귀가 그대로 통과한다.
 */

const server = vi.hoisted(() => ({
  gets: [] as string[],
  posts: [] as { path: string; body: unknown }[],
  /** 다음 GET이 돌려줄 몸통. 테스트마다 바꾼다. */
  search: null as unknown,
  fail: false,
  /** 일시적 실패를 흉내 낸다 — 그래야 `RetryCard`가 다시 시도 버튼을 준다(`AreaState`). */
  ApiError: class extends Error {
    code = "UPSTREAM_UNAVAILABLE";
    retryable = true;
  },
}));

vi.mock("@/api/client", () => ({
  AUTH_REQUIRED_EVENT: "auth:required",
  ApiError: server.ApiError,
  api: {
    get: async (path: string) => {
      server.gets.push(path);
      if (server.fail) throw new server.ApiError("일시적으로 불러올 수 없습니다 · 다시 시도");
      return server.search;
    },
    post: async (path: string, body: unknown) => {
      server.posts.push({ path, body });
      return { rivalCount: 1 };
    },
    delete: async () => undefined,
  },
}));

import { UserSearchResults } from "../UserSearchResults";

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

function row(over: Partial<Row> = {}): Row {
  return {
    rank: 7,
    userId: 42,
    nickname: "펭귄대장",
    totalAssetKrw: 12_000_000,
    returnPct: 20,
    checkRatePct: 50,
    isRival: false,
    isMe: false,
    ...over,
  };
}

function renderResults(query = "펭귄", enabled = true) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <UserSearchResults query={query} enabled={enabled} onClear={() => {}} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  server.gets = [];
  server.posts = [];
  server.fail = false;
  server.search = { q: "펭귄", total: 1, items: [row()] };
});

describe("UserSearchResults", () => {
  it("검색어를 인코딩해 계약 경로로 한 번 부른다", async () => {
    renderResults();

    await waitFor(() => expect(server.gets).toHaveLength(1));
    expect(server.gets[0]).toBe(`/api/ranking/search?q=${encodeURIComponent("펭귄")}`);
  });

  it("2자 미만이면 서버를 부르지 않는다 — 400을 오류 카드로 보여 주지 않기 위해", async () => {
    renderResults("펭");

    // 부르지 않았다는 것을 단언한다. 화면만 보면 가드를 지워도 통과한다.
    await waitFor(() => expect(screen.getByText(/검색 결과/)).toBeInTheDocument());
    expect(server.gets).toEqual([]);
  });

  it("닉네임 미확정이면 부르지 않는다 — 403이 로그인 다이얼로그를 띄운다", async () => {
    renderResults("펭귄", false);

    await waitFor(() => expect(screen.getByText(/검색 결과/)).toBeInTheDocument());
    expect(server.gets).toEqual([]);
  });

  it("전체 랭킹의 순위를 그대로 그린다 — 결과 안에서 1위부터 다시 매기지 않는다", async () => {
    server.search = { q: "펭귄", total: 2, items: [row({ rank: 3 }), row({ userId: 9, rank: 87 })] };
    renderResults();

    await waitFor(() => expect(screen.getByRole("table")).toBeInTheDocument());
    const ranks = screen.getAllByRole("row").slice(1).map((r) => r.firstElementChild?.textContent);
    expect(ranks).toEqual(["3", "87"]);
  });

  it("결과 행의 `+ 라이벌`이 그대로 동작한다", async () => {
    renderResults();
    await waitFor(() => expect(screen.getByRole("table")).toBeInTheDocument());

    await userEvent.click(screen.getByRole("button", { name: "+ 라이벌" }));

    await waitFor(() => expect(server.posts).toHaveLength(1));
    expect(server.posts[0]).toEqual({ path: "/api/rivals", body: { userId: 42 } });
  });

  it("내 행에는 라이벌 버튼이 없다 — 자기 자신은 등록할 수 없다", async () => {
    server.search = { q: "펭귄", total: 1, items: [row({ isMe: true })] };
    renderResults();

    await waitFor(() => expect(screen.getByRole("table")).toBeInTheDocument());
    expect(screen.queryByRole("button", { name: /라이벌/ })).toBeNull();
  });

  it("0건은 오류가 아니라 안내 문구다", async () => {
    server.search = { q: "고래", total: 0, items: [] };
    renderResults("고래");

    expect(await screen.findByText("그 닉네임을 가진 사용자가 없습니다")).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("잘라낸 사실을 숨기지 않는다 — total이 더 크면 좁히라고 말한다", async () => {
    server.search = { q: "펭귄", total: 25, items: [row()] };
    renderResults();

    expect(await screen.findByText(/검색어를 좁혀 보세요/)).toBeInTheDocument();
  });

  it("조회 실패는 이 영역만 바꾼다 — 검색창은 살아 있어야 다시 시도할 수 있다", async () => {
    server.fail = true;
    renderResults();

    // 문구의 주인은 001 RetryCard다(AGENTS.md §3) — 여기서 다른 말을 쓰지 않는다.
    expect(await screen.findByRole("button", { name: /다시 시도/ })).toBeInTheDocument();
  });
});
