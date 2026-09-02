import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { FX_UNAVAILABLE_MESSAGE, FxUnavailable } from "../FxUnavailable";
import { DualCurrency } from "@/components/stock/DualCurrency";

/**
 * 환율 성공값이 없을 때의 표시 (001 T056, FR-019·020).
 *
 * <p><b>문구의 주인이 하나인지가 이 테스트의 요점이다.</b> 002 `DualCurrency`가 임시로 들고
 * 있던 상수와 001 `FxRateLabel`의 인라인 문자열이 두 벌이었다 — 한쪽만 고치면 같은 장애에서
 * 화면마다 다른 말이 나온다.
 */
describe("FxUnavailable", () => {
  it("문구를 그린다", () => {
    render(<FxUnavailable />);

    expect(screen.getByText(FX_UNAVAILABLE_MESSAGE)).toBeInTheDocument();
  });

  it("의미색을 칠하지 않는다 — 모르는 값이지 손실이 아니다", () => {
    const { container } = render(<FxUnavailable />);

    const className = container.firstElementChild!.className;
    expect(className).not.toMatch(/neon-pink|neon-emerald/);
    expect(className).toContain("text-ink-dim");
  });

  it("달러를 아는 자리에서는 함께 보여 준다", () => {
    render(<FxUnavailable usdAmount={412.3} />);

    expect(screen.getByText("$412.30")).toBeInTheDocument();
    expect(screen.getByText(FX_UNAVAILABLE_MESSAGE)).toBeInTheDocument();
  });
});

describe("DualCurrency — 환율 없음", () => {
  it("원화 자리에 문구가 들어가고 달러는 그대로 보인다", () => {
    render(<DualCurrency priceKrw={null} price={412.3} currency="USD" />);

    expect(screen.getByText(FX_UNAVAILABLE_MESSAGE)).toBeInTheDocument();
    // 달러 줄은 위에서 이미 그린다 — 같은 값이 두 번 나오지 않아야 한다.
    expect(screen.getAllByText("$412.30")).toHaveLength(1);
  });

  it("국내 종목은 환율과 무관하다 — 원화가 그대로 나온다", () => {
    render(<DualCurrency priceKrw={71200} price={71200} currency="KRW" />);

    expect(screen.queryByText(FX_UNAVAILABLE_MESSAGE)).toBeNull();
    expect(screen.getByText("₩71,200")).toBeInTheDocument();
  });

  it("환율이 있으면 원화가 주, 달러가 보조다", () => {
    render(<DualCurrency priceKrw={570_000} price={412.3} currency="USD" />);

    expect(screen.getByText("₩570,000")).toBeInTheDocument();
    expect(screen.getByText("$412.30")).toBeInTheDocument();
    expect(screen.queryByText(FX_UNAVAILABLE_MESSAGE)).toBeNull();
  });
});
