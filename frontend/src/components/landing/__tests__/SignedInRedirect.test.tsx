import { render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 랜딩에 온 로그인 사용자를 뉴스 화면으로 보낸다 (2026-09-14 오너 요청 · `screens.md §3`
 * 로그인·로그아웃 후 도착지).
 *
 * ⚠️ **실제로 일어난 일을 단언한다**(`AGENTS.md §9`) — 이 컴포넌트는 아무것도 그리지 않으므로
 * 렌더 결과로는 잴 것이 없다. 라우터에 무엇이 어떻게 불렸는지를 본다.
 *
 * ⚠️ **지키려는 것이 두 가지다.** 로그인한 사람을 보내는 것과, **비로그인 방문자를 그대로
 * 두는 것**이다. 뒤쪽이 빠지면 이 서비스가 처음인 사람이 소개 화면을 보기도 전에 밀려난다.
 *
 * ⚠️ **"답이 오기 전에는 보내지 않는다"는 테스트를 두지 않았다.** `useAuth()`가 도착 전까지
 * `authenticated: false`를 주므로 그 테스트는 가드를 지워도 통과한다 — 가짜 초록불이다
 * (`AGENTS.md §9` — 일부러 부숴 보고 그 테스트만 빨개지는지 확인한다).
 */

const nav = vi.hoisted(() => ({ replace: [] as string[], push: [] as string[] }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({
    replace: (href: string) => nav.replace.push(href),
    push: (href: string) => nav.push.push(href),
  }),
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
  },
}));

import { SignedInRedirect } from "../SignedInRedirect";

function renderRedirect() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <SignedInRedirect />
      <p>랜딩</p>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  routes.map.clear();
  routes.called.length = 0;
  nav.replace.length = 0;
  nav.push.length = 0;
});

describe("SignedInRedirect — 랜딩은 앱으로 들어가는 문이다 (010 FR-016)", () => {
  it("★ 로그인한 사람을 뉴스 화면으로 보낸다", async () => {
    routes.map.set("/api/auth/me", {
      authenticated: true,
      nicknameConfirmed: true,
      user: { id: 1, nickname: "펭귄" },
    });

    renderRedirect();

    await waitFor(() => expect(nav.replace).toContain("/news"));
    /*
     * `push`가 아니다. 쌓으면 뒤로 가기가 랜딩으로 돌아오고 그 자리에서 다시 밀려나
     * **뒤로 가기가 동작하지 않는 것처럼** 보인다(`RequireAuth`가 같은 것을 쓴다).
     */
    expect(nav.push).toEqual([]);
  });

  it("★ 비로그인 방문자는 그대로 둔다 — 이 화면이 그 사람의 첫 화면이다", async () => {
    routes.map.set("/api/auth/me", { authenticated: false, nicknameConfirmed: false, user: null });

    renderRedirect();

    // 답이 실제로 도착한 뒤에 본다 — 곧바로 단언하면 "아직 안 온 것"과 구분되지 않는다.
    await waitFor(() => expect(routes.called).toContain("/api/auth/me"));
    await screen.findByText("랜딩");
    expect(nav.replace).toEqual([]);
  });

  it("닉네임을 아직 정하지 않은 사람도 앱 안으로 보낸다 — `/news`는 그 사람에게도 열려 있다", async () => {
    routes.map.set("/api/auth/me", {
      authenticated: true,
      nicknameConfirmed: false,
      user: null,
    });

    renderRedirect();

    await waitFor(() => expect(nav.replace).toContain("/news"));
  });
});
