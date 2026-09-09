import { render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 셸의 골격 (001 FR-030~034 · 010 FR-016).
 *
 * ⚠️ **지켜야 할 것은 "예외가 랜딩 하나뿐"이다.** 001 FR-030은 내비와 콘텐츠의 분할을 라우트에
 * 따라 켜고 끄지 않는다고 정했고, 랜딩만 그 예외다(010 FR-016 · `hidesGlobalNav`). 예외가
 * 접두사 판정으로 새면 **모든 화면에서 내비가 사라진다.**
 *
 * ⚠️ **내비를 "그리지 않는 것"과 "렌더하지 않는 것"은 다르다.** 랜딩에서 레일 컴포넌트가
 * 마운트되면 훅은 그대로 돌아 환율 조회(`useFx`)가 나간다 — 랜딩이 쓰지 않는 값이다.
 * 그래서 호출된 경로 목록도 함께 본다(`AGENTS.md §9` — 실제로 일어난 일을 단언한다).
 */

const pathname = vi.hoisted(() => ({ current: "/news" }));
vi.mock("next/navigation", () => ({
  usePathname: () => pathname.current,
  useRouter: () => ({ replace: () => {}, push: () => {} }),
}));

const routes = vi.hoisted(() => ({ map: new Map<string, unknown>(), called: [] as string[] }));
vi.mock("@/api/client", () => ({
  ApiError: class ApiError extends Error {},
  AUTH_REQUIRED_EVENT: "auth:required",
  api: {
    get: async (path: string) => {
      routes.called.push(path);
      if (!routes.map.has(path)) throw new Error(`404 ${path}`);
      return routes.map.get(path);
    },
    post: async () => undefined,
    delete: async () => undefined,
  },
}));

import { ShellFrame } from "../ShellFrame";

const FX = { rate: 1384.2, asOf: "2026-09-01T00:30:00Z", stale: false };

function renderShell() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <ShellFrame>
        <p>화면 내용</p>
      </ShellFrame>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  routes.map.clear();
  routes.called.length = 0;
  pathname.current = "/news";
  routes.map.set("/api/fx/usdkrw", FX);
  routes.map.set("/api/auth/me", {
    authenticated: true,
    nicknameConfirmed: true,
    user: { id: 1, nickname: "펭귄" },
  });
  document.body.innerHTML = '<div id="tooltip-root"></div>';
});

describe("ShellFrame — 앱 화면", () => {
  it("내비와 배경 슬롯이 함께 있다 (001 FR-030)", async () => {
    renderShell();

    /*
     * ⚠️ **`전역` 내비는 트리에 둘이다.** 레일과 탭 바가 같은 이름을 갖고 폭으로 갈리는데
     * (`sm:flex` · `sm:hidden`), jsdom은 Tailwind를 적용하지 않으므로 둘 다 남는다. 브라우저에서는
     * 한쪽이 `display:none`이라 접근성 트리에서 빠진다. 그래서 레일이 있는지는 **레일만 갖는
     * 것**으로 본다 — 브랜드 마크다.
     */
    expect(await screen.findByRole("link", { name: "펭귄밀크 홈" })).toBeInTheDocument();
    expect(screen.getAllByRole("navigation", { name: "전역" })).toHaveLength(2);
    expect(document.getElementById("globe-backdrop")).not.toBeNull();
    expect(screen.getByText("화면 내용")).toBeInTheDocument();
  });

  it("배경 슬롯이 레일만큼 비켜선다 — 슬롯과 레일이 같은 상자여야 지구본 좌표가 맞는다", () => {
    renderShell();

    expect(document.getElementById("globe-backdrop")?.className).toContain("sm:left-16");
  });
});

describe("ShellFrame — 랜딩 (010 FR-016)", () => {
  beforeEach(() => {
    pathname.current = "/";
  });

  it("★ 전역 내비를 렌더하지 않는다 — 레일도 탭 바도 없다", async () => {
    renderShell();

    await screen.findByText("화면 내용");
    expect(screen.queryAllByRole("navigation", { name: "전역" })).toHaveLength(0);
    expect(screen.queryByRole("link", { name: "펭귄밀크 홈" })).toBeNull();
  });

  it("★ 레일이 없으므로 환율을 부르지 않는다 — 이른 반환으로는 이 조건을 만족하지 못한다", async () => {
    renderShell();

    await screen.findByText("화면 내용");
    // 레일이 마운트되면 `useFx()`가 돌아 이 경로가 호출된다. 랜딩이 쓰지 않는 값이다.
    await waitFor(() => expect(routes.called).not.toContain("/api/fx/usdkrw"));
  });

  it("★ 배경 슬롯이 비켜서지 않는다 — 비켜서면 지구본이 화면 중앙에서 32px 밀린다", () => {
    renderShell();

    expect(document.getElementById("globe-backdrop")?.className).not.toContain("sm:left-16");
  });

  it("콘텐츠 영역에 셸의 최대 폭과 여백을 걸지 않는다 — 랜딩이 폭을 자기가 정한다", () => {
    const { container } = renderShell();

    const main = container.querySelector("main");
    expect(main?.className).not.toContain("max-w-[1024px]");
    expect(main?.className).not.toContain("px-4");
  });
});

describe("ShellFrame — 예외는 랜딩 하나다", () => {
  it("★ 접두사로 새지 않는다 — `/news`·`/stocks`에서는 내비가 그대로 있다", async () => {
    for (const path of ["/news", "/stocks", "/ranking", "/search"]) {
      pathname.current = path;
      const { unmount } = renderShell();

      expect(await screen.findByRole("link", { name: "펭귄밀크 홈" })).toBeInTheDocument();
      unmount();
    }
  });
});
