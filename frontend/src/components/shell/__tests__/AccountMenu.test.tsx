import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 로그아웃 · 탈퇴 (001 T073·T074, FR-008·009 · US5-1·3).
 *
 * <p><b>여기서 지키는 것은 "실수로 탈퇴할 수 없다"와 "세션이 끝나면 캐시가 남지 않는다"다.</b>
 * 뒤엣것이 빠지면 로그아웃한 브라우저에서 다음 사람이 남의 총자산을 본다.
 */

const server = vi.hoisted(() => ({
  posts: [] as string[],
  deletes: [] as string[],
  failDelete: false,
}));

const nav = vi.hoisted(() => ({ replaced: [] as string[] }));

vi.mock("@/api/client", () => ({
  AUTH_REQUIRED_EVENT: "auth:required",
  ApiError: class extends Error {},
  api: {
    get: async () => ({}),
    post: async (path: string) => {
      server.posts.push(path);
      return undefined;
    },
    delete: async (path: string) => {
      server.deletes.push(path);
      if (server.failDelete) throw new Error("boom");
      return undefined;
    },
  },
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: nav.replaced.push.bind(nav.replaced), push: () => {} }),
}));

import { AccountMenu } from "../AccountMenu";

function renderMenu() {
  const root = document.createElement("div");
  root.id = "dialog-root";
  document.body.appendChild(root);

  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  // 세션에 딸린 값이 캐시에 있는 상태를 만든다 — 로그아웃이 이것을 지워야 한다.
  client.setQueryData(["wallet"], { totalAssetKrw: 10_000_000 });

  return { client, ...render(<QueryClientProvider client={client}><AccountMenu /></QueryClientProvider>) };
}

const openMenu = async () => {
  await userEvent.click(screen.getByRole("button", { name: "계정 메뉴" }));
};

beforeEach(() => {
  document.body.innerHTML = "";
  server.posts.length = 0;
  server.deletes.length = 0;
  server.failDelete = false;
  nav.replaced.length = 0;
  window.localStorage.clear();
});

describe("AccountMenu", () => {
  it("처음에는 닫혀 있다", () => {
    renderMenu();

    expect(screen.getByRole("button", { name: "계정 메뉴" })).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("열면 로그아웃과 탈퇴가 있다", async () => {
    renderMenu();

    await openMenu();

    expect(screen.getByRole("menuitem", { name: "로그아웃" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "회원 탈퇴" })).toBeInTheDocument();
  });

  it("바깥을 누르면 닫힌다 — 열어 둔 채 다른 곳을 눌러도 남지 않는다", async () => {
    renderMenu();
    await openMenu();

    await userEvent.click(document.body);

    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
  });

  it("로그아웃하면 세션에 딸린 캐시가 남지 않고 뉴스로 간다", async () => {
    const { client } = renderMenu();
    await openMenu();

    await userEvent.click(screen.getByRole("menuitem", { name: "로그아웃" }));

    await waitFor(() => expect(server.posts).toEqual(["/api/auth/logout"]));
    expect(client.getQueryData(["wallet"])).toBeUndefined();
    expect(nav.replaced).toEqual(["/"]);
  });

  it("로그아웃을 다른 탭에 알린다 — 옆 탭이 남의 자산을 계속 보여 주지 않게", async () => {
    renderMenu();
    await openMenu();

    await userEvent.click(screen.getByRole("menuitem", { name: "로그아웃" }));

    await waitFor(() =>
      expect(window.localStorage.getItem("penguin:session-changed")).not.toBeNull(),
    );
  });
});

describe("WithdrawDialog", () => {
  it("무엇이 사라지는지 적고, 확인 문구를 입력하기 전에는 탈퇴할 수 없다", async () => {
    renderMenu();
    await openMenu();
    await userEvent.click(screen.getByRole("menuitem", { name: "회원 탈퇴" }));

    expect(await screen.findByText("되돌릴 수 없습니다.")).toBeInTheDocument();
    expect(screen.getByText(/다른 사람이 나를 등록한 라이벌 관계/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "탈퇴하기" })).toBeDisabled();
    expect(server.deletes).toHaveLength(0);
  });

  it("틀린 문구로는 열리지 않는다", async () => {
    renderMenu();
    await openMenu();
    await userEvent.click(screen.getByRole("menuitem", { name: "회원 탈퇴" }));

    await userEvent.type(await screen.findByLabelText(/계속하려면/), "탈퇴할래요");

    expect(screen.getByRole("button", { name: "탈퇴하기" })).toBeDisabled();
  });

  it("확인 문구를 입력하면 탈퇴하고 뉴스로 간다", async () => {
    const { client } = renderMenu();
    await openMenu();
    await userEvent.click(screen.getByRole("menuitem", { name: "회원 탈퇴" }));

    await userEvent.type(await screen.findByLabelText(/계속하려면/), "탈퇴");
    await userEvent.click(screen.getByRole("button", { name: "탈퇴하기" }));

    await waitFor(() => expect(server.deletes).toEqual(["/api/users/me"]));
    expect(client.getQueryData(["wallet"])).toBeUndefined();
    expect(nav.replaced).toEqual(["/"]);
  });

  it("취소하면 아무 일도 일어나지 않는다", async () => {
    renderMenu();
    await openMenu();
    await userEvent.click(screen.getByRole("menuitem", { name: "회원 탈퇴" }));
    await screen.findByText("되돌릴 수 없습니다.");

    await userEvent.click(screen.getByRole("button", { name: "취소" }));

    await waitFor(() => expect(screen.queryByText("되돌릴 수 없습니다.")).toBeNull());
    expect(server.deletes).toHaveLength(0);
  });

  it("실패하면 안내하고 화면에 남는다 — 탈퇴됐다고 오해시키지 않는다", async () => {
    server.failDelete = true;
    renderMenu();
    await openMenu();
    await userEvent.click(screen.getByRole("menuitem", { name: "회원 탈퇴" }));

    await userEvent.type(await screen.findByLabelText(/계속하려면/), "탈퇴");
    await userEvent.click(screen.getByRole("button", { name: "탈퇴하기" }));

    expect(await screen.findByText(/탈퇴하지 못했어요/)).toBeInTheDocument();
    expect(nav.replaced).toHaveLength(0);
  });
});
