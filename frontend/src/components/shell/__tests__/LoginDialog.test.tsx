import { act, render, screen, waitFor } from "@testing-library/react";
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

  /**
   * ⚠️ **이미 구글 로그인을 마친 사람에게 `구글로 로그인`을 내밀지 않는다**
   * (S15P21E103-237). 그 버튼을 누르면 인증을 다시 돌고 제자리로 온다. 그 사람에게 남은
   * 단계는 닉네임이고, 확정하는 순간 지갑과 시드가 생긴다(001 FR-024).
   */
  it("★ 닉네임만 남았으면 로그인이 아니라 닉네임을 안내한다", async () => {
    render(<LoginDialog />);

    window.dispatchEvent(new CustomEvent("auth:required", { detail: { needsNickname: true } }));

    expect(await screen.findByText("닉네임을 정해 주세요")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "구글로 로그인" })).toBeNull();
    expect(screen.getByRole("link", { name: "닉네임 정하러 가기" })).toHaveAttribute(
      "href",
      "/onboarding/nickname?returnTo=" + encodeURIComponent("/ranking?tab=rivals"),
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

  it("배경 요청의 401도 처음 한 번은 연다 — 세션이 끊긴 것을 알릴 길이 이것뿐인 자리가 있다", async () => {
    render(<LoginDialog />);

    window.dispatchEvent(
      new CustomEvent("auth:required", { detail: { reason: "response", path: "/api/orders" } }),
    );

    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });

  it("★ 닫은 뒤로는 배경 요청의 401이 다시 열지 못한다 — 폴링이 닫음을 되돌리면 닫은 것이 아니다", async () => {
    render(<LoginDialog />);
    window.dispatchEvent(new CustomEvent("auth:required", { detail: { reason: "response" } }));
    await screen.findByRole("dialog");
    await userEvent.click(screen.getByRole("button", { name: "둘러보기 계속" }));

    // `useFx()`의 60초 폴링이 401을 다시 받은 상황. 몇 번을 받아도 같아야 한다.
    //
    // ⚠️ `act`로 감싸는 것이 이 테스트의 전부다. 밖에서 쏘고 `waitFor(… toBeNull())`로 보면
    // **가드를 빼도 통과한다** — 열리는 렌더가 아직 흘러가기 전에 첫 검사가 성공해 버린다.
    await act(async () => {
      window.dispatchEvent(new CustomEvent("auth:required", { detail: { reason: "response" } }));
      window.dispatchEvent(new CustomEvent("auth:required", { detail: { reason: "response" } }));
    });

    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("닫은 뒤에도 사용자가 요구하면 열린다 — 닫음이 막는 것은 배경 요청뿐이다", async () => {
    render(<LoginDialog />);
    window.dispatchEvent(new CustomEvent("auth:required", { detail: { reason: "response" } }));
    await screen.findByRole("dialog");
    await userEvent.click(screen.getByRole("button", { name: "둘러보기 계속" }));

    // 매수 버튼(`useRequireLogin`)이나 보호 라우트 진입(`RequireAuth`)이 쏘는 쪽.
    window.dispatchEvent(new CustomEvent("auth:required", { detail: { reason: "action" } }));

    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });

  it("사용자 요구로 열었다가 닫아도 배경 요청은 여전히 막힌다 — 닫음은 마지막 닫기가 기준이다", async () => {
    render(<LoginDialog />);
    window.dispatchEvent(new CustomEvent("auth:required", { detail: { reason: "action" } }));
    await screen.findByRole("dialog");
    await userEvent.click(screen.getByRole("button", { name: "둘러보기 계속" }));

    await act(async () => {
      window.dispatchEvent(new CustomEvent("auth:required", { detail: { reason: "response" } }));
    });

    expect(screen.queryByRole("dialog")).toBeNull();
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
