import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * `useRequireLogin` (001 T068, FR-007 · AU-06).
 *
 * <p>진입은 자유롭고 <b>동작만</b> 막는다 — 그 차이가 "로그인 없이 체험"을 만든다.
 * 판정이 `nicknameConfirmed`인 것이 요점이다: 구글 인증만 마친 사람을 통과시키면 보호 API가
 * 403 `NICKNAME_REQUIRED`를 내므로 결국 실패한다.
 */

const auth = vi.hoisted(() => ({
  value: { authenticated: false, nicknameConfirmed: false },
}));

vi.mock("@/api/client", () => ({ AUTH_REQUIRED_EVENT: "auth:required" }));
vi.mock("@/lib/session", () => ({ useAuth: () => ({ isLoading: false, ...auth.value }) }));

import { useRequireLogin } from "../useRequireLogin";

function BuyButton({ onBuy }: { onBuy: () => void }) {
  const { loggedIn, run } = useRequireLogin();
  return (
    <>
      <button type="button" onClick={() => run(onBuy)}>
        매수
      </button>
      <span data-testid="state">{loggedIn ? "로그인" : "비로그인"}</span>
    </>
  );
}

let asked = 0;
// 리스너를 매 테스트에 더하고 지우지 않으면 다음 테스트가 두 번, 세 번 센다(직접 겪었다).
const count = () => {
  asked += 1;
};

beforeEach(() => {
  asked = 0;
  auth.value = { authenticated: false, nicknameConfirmed: false };
  window.addEventListener("auth:required", count);
});

afterEach(() => {
  window.removeEventListener("auth:required", count);
});

describe("useRequireLogin", () => {
  it("비로그인이면 동작을 부르지 않고 로그인을 요구한다", async () => {
    let bought = 0;
    render(<BuyButton onBuy={() => (bought += 1)} />);

    await userEvent.click(screen.getByRole("button", { name: "매수" }));

    expect(bought).toBe(0);
    expect(asked).toBe(1);
  });

  it("닉네임까지 확정되면 동작을 그대로 부른다", async () => {
    auth.value = { authenticated: true, nicknameConfirmed: true };
    let bought = 0;
    render(<BuyButton onBuy={() => (bought += 1)} />);

    await userEvent.click(screen.getByRole("button", { name: "매수" }));

    expect(bought).toBe(1);
    expect(asked).toBe(0);
  });

  it("구글 인증만 마친 사람은 통과시키지 않는다 — 보호 API가 403을 낸다", async () => {
    auth.value = { authenticated: true, nicknameConfirmed: false };
    let bought = 0;
    render(<BuyButton onBuy={() => (bought += 1)} />);

    await userEvent.click(screen.getByRole("button", { name: "매수" }));

    expect(bought).toBe(0);
    expect(asked).toBe(1);
    expect(screen.getByTestId("state")).toHaveTextContent("비로그인");
  });
});
