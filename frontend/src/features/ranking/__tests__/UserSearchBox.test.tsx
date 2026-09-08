import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 유저 검색창 — 치는 동안(제안)과 고른 뒤(확정)를 나눈 컴포넌트 (FR-010·011).
 *
 * <p><b>세는 것은 요청 수와 확정 횟수다</b>(AGENTS.md §9). 목록이 보이는지만 확인하면
 * "글자마다 제안 API를 부르는" 회귀도, "엔터 없이 검색이 확정되는" 회귀도 그대로 통과한다.
 */

const routes = vi.hoisted(() => ({ called: [] as string[] }));
vi.mock("@/api/client", () => ({
  ApiError: class ApiError extends Error {},
  api: {
    get: async (path: string) => {
      routes.called.push(path);
      return { q: "펭귄", items: [{ id: 7, nickname: "펭귄대장" }, { id: 9, nickname: "아기펭귄" }] };
    },
  },
}));

import { UserSearchBox } from "../UserSearchBox";

const suggestCalls = () => routes.called.filter((path) => path.startsWith("/api/ranking/suggest"));
const input = () => screen.getByRole("combobox", { name: "유저 검색" });

function renderBox(value = "", handlers: { onChange?: (v: string) => void; onSubmit?: (t: string) => void } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={client}>
      <UserSearchBox value={value} onChange={handlers.onChange ?? (() => {})} onSubmit={handlers.onSubmit ?? (() => {})} />
    </QueryClientProvider>,
  );
  /** 값을 호출부가 들고 있으므로, 다시 렌더해 "친 상태"를 만든다. */
  const setValue = (next: string) =>
    view.rerender(
      <QueryClientProvider client={client}>
        <UserSearchBox value={next} onChange={handlers.onChange ?? (() => {})} onSubmit={handlers.onSubmit ?? (() => {})} />
      </QueryClientProvider>,
    );
  return { setValue };
}

/** 지연 없이 타이핑한다 — 디바운스(300ms)가 흐르기 전에 세기 위해서다. */
const typist = () => userEvent.setup({ delay: null });

beforeEach(() => {
  routes.called = [];
});

describe("UserSearchBox", () => {
  it("친 글자를 위로 올린다 — 값의 주인은 호출부다", async () => {
    const onChange = vi.fn();
    renderBox("", { onChange });

    await typist().type(input(), "펭");

    expect(onChange).toHaveBeenCalledWith("펭");
  });

  it("타이핑만으로는 검색을 확정하지 않는다 — 제안 API도 디바운스 뒤 한 번뿐이다", async () => {
    const onSubmit = vi.fn();
    const { setValue } = renderBox("", { onSubmit });
    const user = typist();

    // 호출부가 값을 들고 있으니 한 글자씩 반영해 실제 타이핑을 흉내 낸다.
    for (const term of ["펭", "펭귄", "펭귄대"]) {
      await user.type(input(), term.slice(-1));
      setValue(term);
    }

    expect(onSubmit).not.toHaveBeenCalled();
    expect(suggestCalls()).toEqual([]);   // 아직 디바운스 안 — 지우면 여기서 여러 건이 잡힌다

    await waitFor(() => expect(suggestCalls()).toHaveLength(1));
    expect(suggestCalls()[0]).toBe(`/api/ranking/suggest?q=${encodeURIComponent("펭귄대")}`);
  });

  it("엔터로 확정한다 — 친 글자 그대로, 한 번만", async () => {
    const onSubmit = vi.fn();
    renderBox("  펭귄  ", { onSubmit });

    await typist().type(input(), "{Enter}");

    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledWith("펭귄");   // 앞뒤 공백은 검색창이 다듬는다
  });

  it("2자 미만은 확정하지 않는다 — 제안도 부르지 않는다", async () => {
    const onSubmit = vi.fn();
    renderBox("펭", { onSubmit });

    await typist().type(input(), "{Enter}");
    await new Promise((resolve) => setTimeout(resolve, 400));

    expect(onSubmit).not.toHaveBeenCalled();
    expect(suggestCalls()).toEqual([]);
  });

  it("제안을 누르면 그 이름으로 확정된다 — 입력칸도 그 이름이 된다", async () => {
    const onChange = vi.fn();
    const onSubmit = vi.fn();
    renderBox("펭귄", { onChange, onSubmit });
    const user = typist();

    await user.click(input());
    const option = await screen.findByRole("option", { name: "아기펭귄" });
    await user.click(option);

    expect(onSubmit).toHaveBeenCalledWith("아기펭귄");
    expect(onChange).toHaveBeenCalledWith("아기펭귄");
  });

  it("↓로 옮기고 엔터로 고른다 — 포커스는 입력칸에 남는다", async () => {
    const onSubmit = vi.fn();
    renderBox("펭귄", { onSubmit });
    const user = typist();

    await user.click(input());
    await screen.findByRole("listbox", { name: "닉네임 제안" });
    await user.keyboard("{ArrowDown}{ArrowDown}");

    // 두 번째 항목이 활성이고, 그 사실을 aria-activedescendant가 알린다(포커스는 입력칸).
    expect(screen.getByRole("option", { name: "아기펭귄" })).toHaveAttribute("aria-selected", "true");
    expect(input()).toHaveFocus();

    await user.keyboard("{Enter}");
    expect(onSubmit).toHaveBeenCalledWith("아기펭귄");
  });

  it("Escape는 목록만 닫는다 — 검색은 확정되지 않는다", async () => {
    const onSubmit = vi.fn();
    renderBox("펭귄", { onSubmit });
    const user = typist();

    await user.click(input());
    await screen.findByRole("listbox", { name: "닉네임 제안" });
    await user.keyboard("{Escape}");

    expect(screen.queryByRole("listbox")).toBeNull();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("닉네임보다 긴 검색어는 애초에 들어가지 않는다", () => {
    renderBox();

    expect(input()).toHaveAttribute("maxlength", "16");
  });
});
