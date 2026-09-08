import { render, screen, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { WelcomePanel } from "../WelcomePanel";

/**
 * 확정 뒤 환영 단계 (001 FR-024·025).
 *
 * <p>넘어가는 시점은 <b>누르는 사람이 정한다</b>(2026-09-08 오너 결정). 예전에는 몇 초 뒤
 * 저절로 넘어갔는데, 예고 없이 화면이 바뀌면 읽던 사람이 자기가 누른 줄 알고 시드 지급
 * 안내를 다 읽기 전에 사라질 수 있었다.
 */
afterEach(() => {
  vi.useRealTimers();
});

describe("환영 단계", () => {
  it("눌러서 넘어간다", async () => {
    const onContinue = vi.fn();

    render(<WelcomePanel nickname="펭귄일" onContinue={onContinue} />);
    await userEvent.click(screen.getByRole("button", { name: "바로 시작하기" }));

    expect(onContinue).toHaveBeenCalledTimes(1);
  });

  /**
   * 자동 이동을 되살리면 이 테스트가 잡는다. 시간을 크게 밀어도 아무 일이 없어야 한다 —
   * "누르지 않았는데 넘어갔다"는 사고는 실행 중에는 버그로 보이지 않고 사양처럼 보인다.
   */
  it("시간이 지나도 저절로 넘어가지 않는다", () => {
    vi.useFakeTimers();
    const onContinue = vi.fn();

    render(<WelcomePanel nickname="펭귄일" onContinue={onContinue} />);
    act(() => {
      vi.advanceTimersByTime(60_000);
    });

    expect(onContinue).not.toHaveBeenCalled();
  });

  it("확정된 닉네임과 시드 지급을 알린다", () => {
    render(<WelcomePanel nickname="부울경_4반_우재현" onContinue={vi.fn()} />);

    expect(screen.getByText("부울경_4반_우재현")).toBeInTheDocument();
    expect(screen.getByText(/1,000만원/)).toBeInTheDocument();
  });
});
