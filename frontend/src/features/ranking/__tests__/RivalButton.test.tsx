import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * `+ 라이벌` 버튼 (FR-010·011).
 *
 * <p><b>렌더가 아니라 일어난 일을 단언한다</b>(AGENTS.md §9) — 어느 경로에 어떤 바디로
 * 몇 번 요청했는지를 본다. 버튼 글자만 보면 `✓ 라이벌`이 DELETE가 아니라 POST를 보내는
 * 버그가 그대로 통과한다.
 */

const calls = vi.hoisted(() => ({
  posts: [] as { path: string; body: unknown }[],
  deletes: [] as string[],
  /** 다음 요청이 실패해야 하면 채워 둔다. */
  failWith: null as { message: string } | null,
  /** 응답을 붙잡아 두고 그 사이 화면을 보기 위한 문. `null`이면 즉시 응답한다. */
  gate: null as Promise<void> | null,
  /** `vi.mock` 팩토리는 파일 맨 위로 끌어올려지므로 최상위 클래스를 참조할 수 없다. */
  ApiError: class extends Error {
    code = "RIVAL_LIMIT";
    retryable = false;
  },
}));

vi.mock("@/api/client", () => ({
  AUTH_REQUIRED_EVENT: "auth:required",
  ApiError: calls.ApiError,
  api: {
    get: async () => ({}),
    post: async (path: string, body: unknown) => {
      calls.posts.push({ path, body });
      if (calls.gate) await calls.gate;
      if (calls.failWith) throw new calls.ApiError(calls.failWith.message);
      return { rivalCount: 1 };
    },
    delete: async (path: string) => {
      calls.deletes.push(path);
      if (calls.failWith) throw new calls.ApiError(calls.failWith.message);
      return undefined;
    },
  },
}));

import { RivalButton } from "../RivalButton";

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
    nickname: "펭귄칠",
    totalAssetKrw: 10_500_000,
    returnPct: 5,
    checkRatePct: 66.67,
    isRival: false,
    isMe: false,
    ...over,
  };
}

function renderButton(data: Row) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
      <RivalButton row={data as any} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  calls.posts.length = 0;
  calls.deletes.length = 0;
  calls.failWith = null;
  calls.gate = null;
});

describe("RivalButton", () => {
  it("등록되지 않은 상대에게는 + 라이벌이 보이고, 누르면 POST /api/rivals 한 번이다", async () => {
    renderButton(row({ isRival: false, userId: 42 }));

    const button = screen.getByRole("button", { name: "+ 라이벌" });
    expect(button).toHaveAttribute("aria-pressed", "false");

    await userEvent.click(button);

    await waitFor(() => expect(calls.posts).toHaveLength(1));
    expect(calls.posts[0].path).toBe("/api/rivals");
    expect(calls.posts[0].body).toEqual({ userId: 42 });
    expect(calls.deletes).toHaveLength(0);
  });

  it("이미 라이벌이면 ✓ 라이벌이고, 누르면 DELETE /api/rivals/{id}다", async () => {
    renderButton(row({ isRival: true, userId: 42 }));

    const button = screen.getByRole("button", { name: "✓ 라이벌" });
    expect(button).toHaveAttribute("aria-pressed", "true");

    await userEvent.click(button);

    await waitFor(() => expect(calls.deletes).toEqual(["/api/rivals/42"]));
    expect(calls.posts).toHaveLength(0);
  });

  it("내 행에는 아무것도 렌더하지 않는다 — 자기 자신은 등록할 수 없다", () => {
    const { container } = renderButton(row({ isMe: true }));

    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("거부되면 서버 문구가 그 버튼 아래에 남는다 — 어느 행이 거부됐는지 보여야 한다", async () => {
    const alerted = vi.spyOn(window, "alert").mockImplementation(() => {});
    calls.failWith = { message: "라이벌은 20명까지 등록할 수 있습니다" };

    renderButton(row({ isRival: false }));
    await userEvent.click(screen.getByRole("button", { name: "+ 라이벌" }));

    expect(await screen.findByText("라이벌은 20명까지 등록할 수 있습니다")).toBeInTheDocument();
    expect(alerted).not.toHaveBeenCalled();
    alerted.mockRestore();
  });

  it("응답을 기다리는 동안 버튼이 잠긴다 — 연타로 같은 요청이 두 번 가지 않는다", async () => {
    let release = () => {};
    calls.gate = new Promise<void>((resolve) => {
      release = resolve;
    });

    renderButton(row({ isRival: false }));
    const button = screen.getByRole("button", { name: "+ 라이벌" });

    await userEvent.click(button);
    await waitFor(() => expect(button).toBeDisabled());

    await userEvent.click(button);   // 연타 — 잠겨 있으므로 아무 일도 없어야 한다
    expect(calls.posts).toHaveLength(1);

    release();
    await waitFor(() => expect(button).toBeEnabled());
  });
});
