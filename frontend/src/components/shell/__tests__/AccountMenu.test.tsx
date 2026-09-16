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

/**
 * 프로필 자리 (001 FR-005).
 *
 * ⚠️ **구글 프로필 이미지를 쓰지 않는다는 것이 여기서 지켜야 할 규칙이다.** 헌법 VII과
 * 001 FR-005가 표시를 금지하고, 계약의 `UserRef`에도 이미지가 없다. `<img>`가 하나라도
 * 생기면 그 규칙을 어긴 것이므로 개수를 직접 단언한다.
 */
describe("AccountMenu — 프로필 (001 FR-005)", () => {
  it("닉네임 첫 글자를 아바타로 쓴다", () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <AccountMenu nickname="펭귄왕" />
      </QueryClientProvider>,
    );

    expect(screen.getByRole("button", { name: "계정 메뉴" })).toHaveTextContent("펭");
  });

  it("★ 이미지를 하나도 그리지 않는다 — 구글 프로필 이미지 금지 (헌법 VII · 001 FR-005)", async () => {
    const { container } = render(
      <QueryClientProvider client={new QueryClient()}>
        <AccountMenu nickname="펭귄왕" />
      </QueryClientProvider>,
    );
    await userEvent.click(screen.getByRole("button", { name: "계정 메뉴" }));

    expect(container.querySelectorAll("img")).toHaveLength(0);
    /*
     * 아바타에 색을 **배정**하지 않는다 — 의미색·국가색과 다른 세 번째 색 축이 생긴다(AGENTS §1).
     *
     * ⚠️ **상호작용 표시는 이 규칙이 아니다**(2026-09-15). 레일 하단 컨트롤은 가리켰을 때 활성
     * 메뉴와 같은 옅은 시안이 돈다(오너 요청). 그것까지 막으면 이 칸만 레일에서 반응하지 않는
     * 자리가 된다. 여기서 재는 것은 **평상시 모습**이므로 `hover:` 접두가 붙은 클래스는 뺀다.
     */
    const trigger = screen.getByRole("button", { name: "계정 메뉴" });
    const resting = trigger.className
      .split(" ")
      .filter((c) => !c.startsWith("hover:"))
      .join(" ");
    for (const tone of ["neon-blue", "neon-emerald", "neon-pink", "country-"]) {
      expect(resting).not.toContain(tone);
    }
  });

  it("메뉴에 닉네임을 적는다 — 아바타가 한 글자라 누구인지 확인할 자리가 필요하다", async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <AccountMenu nickname="펭귄왕" />
      </QueryClientProvider>,
    );
    await userEvent.click(screen.getByRole("button", { name: "계정 메뉴" }));

    expect(screen.getByText("펭귄왕")).toBeInTheDocument();
    expect(screen.getByText("랭킹에 표시되는 이름")).toBeInTheDocument();
  });

  it("닉네임이 아직 없으면 빈 원이 아니라 아이콘으로 자리를 지킨다", () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <AccountMenu />
      </QueryClientProvider>,
    );

    const trigger = screen.getByRole("button", { name: "계정 메뉴" });
    expect(trigger.querySelector("svg")).not.toBeNull();
    expect(trigger.textContent).toBe("");
  });

  it("지갑 항목이 내 포트폴리오로 간다 — 두 화면이 하나로 합쳐졌다", async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <AccountMenu nickname="펭귄왕" />
      </QueryClientProvider>,
    );
    await userEvent.click(screen.getByRole("button", { name: "계정 메뉴" }));

    expect(screen.getByRole("menuitem", { name: "내 지갑" })).toHaveAttribute(
      "href",
      "/portfolio/me",
    );
  });

  /**
   * 과거 모의투자 진입점 (009 FR-018 · S8 · S41). **레일이 아니라 여기다** — 레일에 두면
   * `SideNav.test`의 모드 토글 가드(`/과거/` 없음)가 깨지고, FR-018의 "들어갔다 나오는 기능"과도
   * 어긋난다. 잠금 규칙은 지갑과 같다(replay 경로는 전부 닉네임 확정이 필요하다).
   */
  it("과거 모의투자 항목이 시나리오 선택 화면으로 간다 (009 FR-018)", async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <AccountMenu nickname="펭귄왕" />
      </QueryClientProvider>,
    );
    await userEvent.click(screen.getByRole("button", { name: "계정 메뉴" }));

    const item = screen.getByRole("menuitem", { name: "과거 모의투자" });
    expect(item.tagName).toBe("A");
    expect(item).toHaveAttribute("href", "/replay");
  });

  it("닉네임이 없으면 과거 모의투자 항목도 지갑과 같은 이유로 잠긴다", async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <AccountMenu />
      </QueryClientProvider>,
    );
    await userEvent.click(screen.getByRole("button", { name: "계정 메뉴" }));

    expect(screen.queryByRole("menuitem", { name: "과거 모의투자" })).toBeNull();
    const locked = screen.getByRole("menuitem", { name: /과거 모의투자 · 닉네임을 정한 뒤에/ });
    expect(locked).toHaveAttribute("aria-disabled", "true");
    expect(locked.tagName).not.toBe("A");
  });

  /**
   * ⚠️ 001 FR-003이 "내비 항목은 <b>비활성으로 두되</b> 없애지 않는다"고 정했고 레일은 그렇게
   * 하는데, 이 메뉴만 빠져 있었다. 눌리기는 하고 누르면 `RequireAuth`가 닉네임 화면으로
   * 되돌려서, 사용자는 왜 튕겼는지 모른 채 두 번 이동했다.
   */
  it("★ 닉네임이 없으면 지갑 항목이 잠기고 이유가 이름에 붙는다 (001 FR-003)", async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <AccountMenu />
      </QueryClientProvider>,
    );
    await userEvent.click(screen.getByRole("button", { name: "계정 메뉴" }));

    expect(screen.queryByRole("menuitem", { name: "내 지갑" })).toBeNull();
    const locked = screen.getByRole("menuitem", { name: /내 지갑 · 닉네임을 정한 뒤에/ });
    expect(locked).toHaveAttribute("aria-disabled", "true");
    expect(locked.tagName).not.toBe("A");
  });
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
