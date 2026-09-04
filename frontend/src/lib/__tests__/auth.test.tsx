import { render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { act } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 탭 간 세션 동기 (T074, US5-1).
 *
 * <p>한 탭에서 로그아웃했는데 옆 탭이 그대로면, 그 탭은 남의 총자산을 계속 보여 준다.
 *
 * <p>⚠️ <b>여기서 붙잡는 것은 캐시를 비우는 방식이다.</b> `queryClient.clear()`처럼 쿼리를
 * 통째로 제거하면 화면에 붙어 있던 관찰자가 <b>지워진 객체를 가리킨 채 고아가 되어</b>
 * 옛 데이터를 든 채 재조회도 하지 않는다. 그래서 인증만은 캐시에 남기고 무효화로 다시 묻는다.
 */

const server = vi.hoisted(() => ({ calls: [] as string[], authed: true }));

vi.mock("@/api/client", () => ({
  ApiError: class ApiError extends Error {},
  AUTH_REQUIRED_EVENT: "auth:required",
  api: {
    get: async (path: string) => {
      server.calls.push(path);
      if (path === "/api/auth/me") {
        return server.authed
          ? { authenticated: true, nicknameConfirmed: true, user: { id: 1, nickname: "펭귄" } }
          : { authenticated: false, nicknameConfirmed: false, user: null };
      }
      if (path === "/api/wallet") {
        // 로그아웃한 세션으로 부르면 서버는 401이다. 그 401이 `auth:required`를 쏘아
        // 아무것도 누르지 않은 사용자에게 로그인 다이얼로그를 띄운다(FR-007).
        if (!server.authed) throw new Error("401");
        return { totalAssetKrw: 10_240_000 };
      }
      throw new Error(`404 ${path}`);
    },
    post: async () => undefined,
    delete: async () => undefined,
  },
}));

import { useSessionSync } from "../auth";
import { qk } from "../queryKeys";
import { useAuth, useWallet } from "../session";

/** `layout.tsx`가 셸에 걸어 둔 것과 같은 구성 — 동기 구독 하나에 인증·지갑 소비자가 붙는다. */
function Shell() {
  useSessionSync();
  const { authenticated, nicknameConfirmed, user } = useAuth();
  const { wallet } = useWallet(nicknameConfirmed);
  return (
    <>
      <span data-testid="who">{authenticated ? (user?.nickname ?? "?") : "비로그인"}</span>
      <span data-testid="asset">{wallet ? String(wallet.totalAssetKrw) : "없음"}</span>
    </>
  );
}

function renderShell() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <Shell />
    </QueryClientProvider>,
  );
  return queryClient;
}

/** 다른 탭이 쓴 것처럼 `storage` 이벤트를 만든다. 그 이벤트는 쓴 탭에는 오지 않는다. */
async function otherTabChangedSession() {
  await act(async () => {
    window.dispatchEvent(
      new StorageEvent("storage", { key: "penguin:session-changed", newValue: String(Date.now()) }),
    );
    await Promise.resolve();
  });
}

beforeEach(() => {
  server.calls.length = 0;
  server.authed = true;
});

describe("useSessionSync — 다른 탭의 로그아웃을 따라간다 (T074)", () => {
  it("★ 옆 탭이 로그아웃하면 이 탭도 비로그인이 된다", async () => {
    renderShell();
    await waitFor(() => expect(screen.getByTestId("who")).toHaveTextContent("펭귄"));
    await waitFor(() => expect(screen.getByTestId("asset")).toHaveTextContent("10240000"));

    server.authed = false;
    await otherTabChangedSession();

    // 무엇으로 바뀌었는지 모르므로 서버에 다시 묻는다.
    await waitFor(() => expect(screen.getByTestId("who")).toHaveTextContent("비로그인"));
    expect(screen.getByTestId("asset")).toHaveTextContent("없음");
  });

  it("★ 인증 답이 오기 전에 지갑을 부르지 않는다 — 401이 로그인 다이얼로그를 띄운다", async () => {
    renderShell();
    await waitFor(() => expect(screen.getByTestId("asset")).toHaveTextContent("10240000"));
    const walletCallsBefore = server.calls.filter((p) => p === "/api/wallet").length;

    server.authed = false;
    await otherTabChangedSession();
    await waitFor(() => expect(screen.getByTestId("who")).toHaveTextContent("비로그인"));

    // 로그아웃된 세션으로 지갑을 다시 부르면 401 → `auth:required` → 다이얼로그다.
    // 인증이 먼저 답하고 `enabled`가 스스로 닫혀야 한다.
    expect(server.calls.filter((p) => p === "/api/wallet")).toHaveLength(walletCallsBefore);
  });

  it("★ 세션에 딸린 캐시는 남기지 않는다 — 다음 사람이 남의 잔고를 보면 안 된다", async () => {
    const queryClient = renderShell();
    await waitFor(() => expect(screen.getByTestId("asset")).toHaveTextContent("10240000"));
    queryClient.setQueryData(qk.orders, [{ orderId: 1 }]);

    server.authed = false;
    await otherTabChangedSession();

    expect(queryClient.getQueryData(qk.wallet)).toBeUndefined();
    expect(queryClient.getQueryData(qk.orders)).toBeUndefined();
  });

  it("옆 탭이 로그인하면 이 탭도 따라간다 — 로그아웃이라고 단정하지 않는다", async () => {
    server.authed = false;
    renderShell();
    await waitFor(() => expect(screen.getByTestId("who")).toHaveTextContent("비로그인"));

    server.authed = true;
    await otherTabChangedSession();

    await waitFor(() => expect(screen.getByTestId("who")).toHaveTextContent("펭귄"));
    await waitFor(() => expect(screen.getByTestId("asset")).toHaveTextContent("10240000"));
  });

  it("다른 `storage` 키에는 반응하지 않는다", async () => {
    renderShell();
    await waitFor(() => expect(screen.getByTestId("who")).toHaveTextContent("펭귄"));
    const before = server.calls.length;

    await act(async () => {
      window.dispatchEvent(new StorageEvent("storage", { key: "그밖의키", newValue: "1" }));
      await Promise.resolve();
    });

    expect(server.calls).toHaveLength(before);
  });
});
