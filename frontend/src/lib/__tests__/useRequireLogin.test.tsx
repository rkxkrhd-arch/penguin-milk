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
/** 마지막 요구가 "닉네임이 남았다"였는지 — 이벤트가 무엇을 실어 보냈는가. */
let lastNeedsNickname: boolean | undefined;
// 리스너를 매 테스트에 더하고 지우지 않으면 다음 테스트가 두 번, 세 번 센다(직접 겪었다).
const count = (event: Event) => {
  asked += 1;
  lastNeedsNickname = (event as CustomEvent<{ needsNickname?: boolean }>).detail?.needsNickname;
};

beforeEach(() => {
  asked = 0;
  lastNeedsNickname = undefined;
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

  /**
   * ⚠️ 판정은 위 테스트 그대로이고, 여기서 지키는 것은 <b>막은 뒤에 무슨 말을 하느냐</b>다.
   * 이 값이 없으면 이미 구글 로그인을 마친 사람에게 `구글로 로그인`이 나가고, 그 버튼은
   * 인증을 다시 돌려 제자리로 데려온다(S15P21E103-237).
   */
  it("구글 인증만 마쳤으면 남은 단계가 닉네임임을 함께 알린다", async () => {
    auth.value = { authenticated: true, nicknameConfirmed: false };
    render(<BuyButton onBuy={() => {}} />);

    await userEvent.click(screen.getByRole("button", { name: "매수" }));

    expect(lastNeedsNickname).toBe(true);
  });

  it("비로그인은 닉네임이 아니라 로그인이 남았다고 알린다", async () => {
    render(<BuyButton onBuy={() => {}} />);

    await userEvent.click(screen.getByRole("button", { name: "매수" }));

    expect(lastNeedsNickname).toBe(false);
  });
});
