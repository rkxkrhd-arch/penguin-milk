import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 하단 탭 바 (001 FR-031·033).
 *
 * ⚠️ **여기서 지키는 것은 "종목 상세에서 주문 바와 겹치지 않는다"다.** 깨지면 모바일에서
 * 주문 바가 탭 바에 덮여 **매수·매도 버튼을 누를 수 없게 된다.** 렌더 결과가 아니라 주소별
 * 동작을 직접 단언한다.
 *
 * <p>2026-09-16에 판정이 **경로에서 `?company=`로** 옮겨 갔다(목록과 상세가 한 주소가 됐다).
 * 그래서 `/stocks` 하나로 두 경우를 다 확인한다 — 종목을 고른 주소와 고르지 않은 주소.
 */

const pathname = vi.hoisted(() => ({ current: "/news" }));
const search = vi.hoisted(() => ({ current: "" }));
vi.mock("next/navigation", () => ({
  usePathname: () => pathname.current,
  // 종목 상세는 이제 `?company=`로 구분된다(`navItems.hidesTabBar`).
  useSearchParams: () => new URLSearchParams(search.current),
  useRouter: () => ({ replace: () => {}, push: () => {} }),
}));

const routes = vi.hoisted(() => ({ map: new Map<string, unknown>() }));
vi.mock("@/api/client", () => ({
  ApiError: class ApiError extends Error {},
  AUTH_REQUIRED_EVENT: "auth:required",
  api: {
    get: async (path: string) => {
      if (!routes.map.has(path)) throw new Error(`404 ${path}`);
      return routes.map.get(path);
    },
    post: async () => undefined,
    delete: async () => undefined,
  },
}));

import { MobileTabBar } from "../MobileTabBar";
import { NAV_ITEMS, TOUR_ENTRY_ITEM } from "../navItems";
import { useTourStore } from "@/lib/tutorial/store";

function renderBar() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MobileTabBar />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  routes.map.clear();
  pathname.current = "/news";
  search.current = "";
  routes.map.set("/api/auth/me", {
    authenticated: true,
    nicknameConfirmed: true,
    user: { id: 1, nickname: "펭귄" },
  });
  // 스토어는 모듈 싱글턴이라 앞 테스트에서 연 것이 다음으로 샌다.
  useTourStore.setState({ open: false, index: 0, run: 0 });
});

describe("MobileTabBar", () => {
  it("항목이 좌측 레일과 같은 배열에서 온다", () => {
    renderBar();

    const bar = screen.getByRole("navigation", { name: "전역" });
    for (const item of NAV_ITEMS) {
      expect(within(bar).getByRole("link", { name: item.label })).toHaveAttribute(
        "href",
        item.href,
      );
    }
  });

  /**
   * ⚠️ **레일에만 계정 칸을 두었더니 640px 미만에서 로그아웃을 부를 방법이 사라졌다.**
   * 001 FR-008이 요구하는 로그아웃을 화면에서 누를 수 없게 되므로 탭 바에도 있어야 한다
   * (001 FR-012).
   */
  it("★ 로그인 사용자에게 계정 칸이 있다 — 여기가 없으면 모바일에서 로그아웃할 수 없다", async () => {
    renderBar();

    const trigger = await screen.findByRole("button", { name: "계정 메뉴" });
    expect(trigger).toHaveTextContent("펭");
  });

  it("비로그인에게는 같은 자리에 로그인 버튼이 있다 (001 FR-012)", async () => {
    routes.map.set("/api/auth/me", {
      authenticated: false,
      nicknameConfirmed: false,
      user: null,
    });
    renderBar();

    const login = await screen.findByRole("link", { name: "로그인" });
    expect(login.getAttribute("href")).toContain("/oauth2/authorization/google");
  });

  /**
   * ⚠️ **화면 안내 입구를 좌측 레일에만 두면 640px 미만에서 사라진다** (001 FR-043 ·
   * 2026-09-17). 그냥 없어지는 것으로 끝나지 않는다 — 처음 온 비로그인 방문자에게는 안내가
   * **저절로** 열리는데, 그 묻는 자리가 가리킬 것을 못 찾으면 오버레이는 2초 찾다 포기하고
   * <b>딤만 덮은 채 말풍선을 내지 못한다.</b> 그러면 `나중에`조차 없어서 화면이 어두운 채로
   * 남는다. 계정 칸이 여기 따라온 것과 같은 자리다(001 FR-012).
   */
  it("★ 화면 안내 입구가 있다 — 여기가 없으면 모바일에서 안내에 갇힌다", async () => {
    renderBar();

    const bar = screen.getByRole("navigation", { name: "전역" });
    const entry = within(bar).getByRole("button", { name: TOUR_ENTRY_ITEM.label });
    // 묻는 자리가 이 버튼을 찾아 가리킨다(FR-043a).
    expect(entry).toHaveAttribute("data-tour", TOUR_ENTRY_ITEM.tour);

    await userEvent.click(entry);

    expect(useTourStore.getState().open).toBe(true);
  });

  it("구글 프로필 이미지를 그리지 않는다 (001 FR-005 · 헌법 VII)", async () => {
    const { container } = renderBar();
    await screen.findByRole("button", { name: "계정 메뉴" });

    expect(container.querySelectorAll("img")).toHaveLength(0);
  });

  it("★ 종목 상세에서는 아예 렌더하지 않는다 — 하단 주문 바에 자리를 넘긴다", () => {
    // 경로가 아니라 **고른 종목이 있는가**로 판정한다(2026-09-16 — 목록과 상세가 한 주소다).
    pathname.current = "/stocks";
    search.current = "company=42";
    renderBar();

    // 숨기는 것이 아니라 없어야 한다. 둘 다 z-30이라 남아 있으면 주문 바 위에 그려지고,
    // 그러면 매수·매도 버튼을 누를 수 없다.
    expect(screen.queryByRole("navigation", { name: "전역" })).toBeNull();
  });

  it("★ 같은 주소라도 종목을 고르지 않았으면 그대로 있다 — 목록에는 주문 바가 없다", async () => {
    pathname.current = "/stocks";
    search.current = "industry=auto";
    renderBar();

    expect(await screen.findByRole("navigation", { name: "전역" })).toBeInTheDocument();
  });

  it("★ 랜딩에서는 아예 렌더하지 않는다 — 그 화면은 자기 상단 바를 갖는다 (010 FR-016)", () => {
    pathname.current = "/";
    renderBar();

    // 전역 내비를 그리지 않는 화면이다(`hidesGlobalNav`). 남아 있으면 랜딩 하단에
    // 갈 곳이 아닌 항목 넷이 서고, 소개 화면의 CTA와 목적지가 겹친다.
    expect(screen.queryByRole("navigation", { name: "전역" })).toBeNull();
  });

  it("스크리너(/stocks)에서는 렌더한다 — 그 화면에는 주문 바가 없다", () => {
    pathname.current = "/stocks";
    renderBar();

    expect(screen.getByRole("navigation", { name: "전역" })).toBeInTheDocument();
  });

  it("현재 경로가 활성이고 aria-current로도 전달된다", () => {
    pathname.current = "/ranking";
    renderBar();

    const bar = screen.getByRole("navigation", { name: "전역" });
    expect(within(bar).getByRole("link", { name: "랭킹" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("닉네임 미확정이면 랭킹이 잠긴다 (001 FR-003)", async () => {
    routes.map.set("/api/auth/me", {
      authenticated: true,
      nicknameConfirmed: false,
      user: null,
    });
    renderBar();

    // 첫 렌더에서는 인증 상태를 모르므로 링크로 그린다. 응답이 도착한 뒤에 잠긴다 —
    // `findByText("랭킹")`으로 기다리면 라벨이 처음부터 있어서 즉시 통과해 버린다.
    await waitFor(() =>
      expect(
        within(screen.getByRole("navigation", { name: "전역" })).queryByRole("link", {
          name: "랭킹",
        }),
      ).toBeNull(),
    );
    // 사라지는 것이 아니라 잠긴다 — 있는 자리가 바뀌면 사용자가 항목을 찾는다.
    expect(screen.getByText("랭킹")).toBeInTheDocument();
  });
});
