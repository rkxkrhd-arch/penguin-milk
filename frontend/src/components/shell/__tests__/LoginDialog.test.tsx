import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 로그인 유도 다이얼로그와 보호 라우트 (001 T066·T067, FR-003·007 · AU-06).
 *
 * <p><b>이 테스트가 막는 것</b>: 구독자가 없는 이벤트. 003 `OrderPanel`과 004 `/ranking`이
 * `auth:required`를 쏘고 있었는데 듣는 곳이 없어 비로그인 사용자에게 아무 일도 일어나지
 * 않았다. 여기서 "이벤트 → 다이얼로그"를 굳혀 두면 그 상태로 되돌아가지 않는다.
 */

const nav = vi.hoisted(() => ({ replaced: [] as string[] }));
const auth = vi.hoisted(() => ({
  value: { authenticated: false, nicknameConfirmed: false } as {
    authenticated: boolean;
    nicknameConfirmed: boolean;
    isLoading?: boolean;
  },
}));

vi.mock("@/api/client", () => ({ AUTH_REQUIRED_EVENT: "auth:required" }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: nav.replaced.push.bind(nav.replaced), push: () => {} }),
  usePathname: () => "/ranking",
  useSearchParams: () => new URLSearchParams("tab=rivals"),
}));

vi.mock("@/lib/session", () => ({
  useAuth: () => ({ isLoading: false, ...auth.value }),
}));

import { LoginDialog } from "../LoginDialog";
import { RequireAuth } from "../RequireAuth";

/** `DialogShell`이 포털하는 자리 — layout.tsx가 그리는 것을 테스트에서 만들어 준다. */
function withDialogRoot() {
  const root = document.createElement("div");
  root.id = "dialog-root";
  document.body.appendChild(root);
}

beforeEach(() => {
  document.body.innerHTML = "";
  nav.replaced.length = 0;
  auth.value = { authenticated: false, nicknameConfirmed: false };
  withDialogRoot();
});

describe("LoginDialog", () => {
  it("처음에는 아무것도 그리지 않는다 — 아무것도 누르지 않은 사용자에게 뜨면 FR-007 위반이다", () => {
    render(<LoginDialog />);

    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("auth:required를 받으면 열린다", async () => {
    render(<LoginDialog />);

    window.dispatchEvent(new CustomEvent("auth:required"));

    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "구글로 로그인" })).toBeInTheDocument();
  });

  it("returnTo가 지금 화면이다 — 로그인 후 원래 위치로 돌아온다", async () => {
    render(<LoginDialog />);

    window.dispatchEvent(new CustomEvent("auth:required"));

    const link = await screen.findByRole("link", { name: "구글로 로그인" });
    expect(link).toHaveAttribute(
      "href",
      "/oauth2/authorization/google?returnTo=" + encodeURIComponent("/ranking?tab=rivals"),
    );
  });

  it("이벤트가 returnTo를 실어 보내면 그것을 쓴다 — 보호 라우트에서 튕겨 온 경우", async () => {
    render(<LoginDialog />);

    window.dispatchEvent(
      new CustomEvent("auth:required", { detail: { returnTo: "/portfolio/7" } }),
    );

    const link = await screen.findByRole("link", { name: "구글로 로그인" });
    expect(link).toHaveAttribute(
      "href",
      "/oauth2/authorization/google?returnTo=" + encodeURIComponent("/portfolio/7"),
    );
  });

  it("닫을 수 있다 — 로그인 없이 계속 둘러보는 것이 이 스토리의 절반이다", async () => {
    render(<LoginDialog />);
    window.dispatchEvent(new CustomEvent("auth:required"));
    await screen.findByRole("dialog");

    await userEvent.click(screen.getByRole("button", { name: "둘러보기 계속" }));

    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("ESC로도 닫힌다", async () => {
    render(<LoginDialog />);
    window.dispatchEvent(new CustomEvent("auth:required"));
    await screen.findByRole("dialog");

    await userEvent.keyboard("{Escape}");

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("닫은 뒤 다시 요구되면 또 열린다 — 한 번 닫았다고 영구히 잠기지 않는다", async () => {
    render(<LoginDialog />);
    window.dispatchEvent(new CustomEvent("auth:required"));
    await screen.findByRole("dialog");
    await userEvent.click(screen.getByRole("button", { name: "둘러보기 계속" }));

    window.dispatchEvent(new CustomEvent("auth:required"));

    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });
});

describe("RequireAuth", () => {
  it("비로그인이면 보호 내용을 그리지 않고 뉴스 화면으로 보낸다", async () => {
    render(
      <RequireAuth>
        <p>내 지갑</p>
      </RequireAuth>,
    );

    await waitFor(() => expect(nav.replaced).toContain("/news"));
    expect(screen.queryByText("내 지갑")).toBeNull();
  });

  it("비로그인이면 가려던 경로를 실어 로그인 다이얼로그를 띄운다", async () => {
    render(
      <>
        <LoginDialog />
        <RequireAuth>
          <p>내 지갑</p>
        </RequireAuth>
      </>,
    );

    const link = await screen.findByRole("link", { name: "구글로 로그인" });
    expect(link).toHaveAttribute(
      "href",
      "/oauth2/authorization/google?returnTo=" + encodeURIComponent("/ranking?tab=rivals"),
    );
  });

  it("닉네임 미확정이면 다이얼로그가 아니라 닉네임 화면으로 보낸다 (FR-003)", async () => {
    auth.value = { authenticated: true, nicknameConfirmed: false };

    render(
      <RequireAuth>
        <p>내 지갑</p>
      </RequireAuth>,
    );

    await waitFor(() =>
      expect(nav.replaced).toContain(
        "/onboarding/nickname?returnTo=" + encodeURIComponent("/ranking?tab=rivals"),
      ),
    );
    expect(nav.replaced).not.toContain("/news");
  });

  it("닉네임까지 확정되면 내용을 그리고 아무 데도 보내지 않는다", async () => {
    auth.value = { authenticated: true, nicknameConfirmed: true };

    render(
      <RequireAuth>
        <p>내 지갑</p>
      </RequireAuth>,
    );

    expect(await screen.findByText("내 지갑")).toBeInTheDocument();
    expect(nav.replaced).toHaveLength(0);
  });
});
