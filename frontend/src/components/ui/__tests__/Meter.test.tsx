import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { AssetRatio, Meter } from "../Meter";

/**
 * 비율 막대 — S1 지갑 요약 카드와 S10 지갑 화면이 **같은 것**을 그린다 (001 FR-023 · NF-01).
 *
 * <p>공용 컴포넌트라 여기서 깨지면 두 화면이 함께 깨진다. 그래서 화면 쪽 테스트가 아니라
 * 이 층에 가드를 둔다.
 */
describe("AssetRatio — 쓰인 두 비율의 합 (001 FR-023)", () => {
  /**
   * ★ 현금과 주식을 각자 반올림하면 합이 101%가 된다.
   *
   * <p>`50.5`는 현금 51%, 주식 `(100 - 50.5).toFixed(0)` = 50%로 쓰였다. 돈을 다루는 화면에서
   * 비율 둘이 100을 넘으면 사용자는 그 숫자를 믿지 않는다.
   */
  it.each([50.5, 49.5, 2.5, 33.33, 0.4, 99.6, 66.666, 12.5])(
    "★ cashRatioPct=%s 일 때 두 비율의 합이 정확히 100이다",
    (percent) => {
      render(<AssetRatio cashRatioPct={percent} />);

      const [cash, stock] = screen
        .getAllByText(/^\d+%$/)
        .map((el) => Number(el.textContent!.replace("%", "")));

      expect(cash + stock).toBe(100);
    },
  );

  it("막대의 접근성 라벨도 쓰인 값과 같은 수를 말한다", () => {
    render(<AssetRatio cashRatioPct={50.5} />);

    // 보이는 글자와 스크린리더가 듣는 말이 갈리면 같은 화면이 두 가지로 읽힌다(AGENTS.md §6).
    expect(screen.getByRole("img", { name: "현금 51% · 주식 49%" })).toBeInTheDocument();
  });
});

describe("Meter — 막대", () => {
  it("범위를 벗어난 값을 잘라서 트랙을 넘지 않는다", () => {
    // 채워지는 막대는 인라인 style로 폭을 받는 유일한 요소다 — Tailwind JIT가 못 보는 값이라
    // 그렇게 두었다(컴포넌트 주석).
    const bar = (c: HTMLElement) => c.querySelector<HTMLElement>("[style]")!.style.width;

    const { container, rerender } = render(<Meter percent={140} label="넘침" />);
    expect(bar(container)).toBe("100%");

    rerender(<Meter percent={-20} label="음수" />);
    expect(bar(container)).toBe("0%");
  });

  it("라벨이 없으면 장식으로 보고 접근성 트리에서 뺀다", () => {
    const { container } = render(<Meter percent={40} />);

    // 옆에 숫자가 이미 텍스트로 있는 자리다. 이름 없는 img가 남으면 스크린리더가 "이미지"만 읽는다.
    expect(screen.queryByRole("img")).toBeNull();
    expect(container.firstElementChild).toHaveAttribute("aria-hidden", "true");
  });

  it("라벨이 있으면 그림으로 알린다 — 막대 길이는 소리로 전달되지 않는다", () => {
    render(<Meter percent={40} label="현금 40% · 주식 60%" />);

    expect(screen.getByRole("img", { name: "현금 40% · 주식 60%" })).toBeInTheDocument();
  });
});
