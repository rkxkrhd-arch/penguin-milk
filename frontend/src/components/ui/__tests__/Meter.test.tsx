import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { AssetMix, Meter } from "../Meter";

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

/**
 * 자산 구성 한 줄 — S9 포트폴리오와 S10 지갑이 **같은 것**을 그린다.
 *
 * <p>여기가 화면에서 유일하게 값을 <b>더하는</b> 자리라 가드를 이 층에 둔다. 더하는 것은
 * 서버가 같은 분모(총자산)로 나눠 준 몫이고, 금액도 환율도 여기서 만들지 않는다.
 */
describe("AssetMix — 현금 + 업종 한 막대", () => {
  const holding = (industry: string, weightPct: number, valueKrw = 1_000_000) => ({
    company: { industry },
    weightPct,
    valueKrw,
  });

  /**
   * 조각 하나 = 폭을 가진 툴팁 상자 + 그 안의 색칠된 span. 폭이 상자에 있는 것이 요점이다 —
   * 감싸면 flex 부모의 자식이 상자로 바뀌므로, 폭이 안쪽에 남으면 조각이 0으로 접힌다.
   */
  function segments(container: HTMLElement) {
    return [...container.querySelectorAll<HTMLElement>("div[style]")].map((box) => ({
      width: box.style.width,
      color: box.querySelector("span")!.className,
    }));
  }

  it("같은 업종의 보유를 한 조각으로 묶는다 — 조각마다 반올림해서 더하지 않는다", () => {
    // 15.71 + 6.95 = 22.66. 각자 반올림해 더하면 16 + 7 = 23이 되어 합이 어긋난다.
    const { container } = render(
      <AssetMix
        cashRatioPct={77.34}
        holdings={[holding("semiconductor", 15.71), holding("semiconductor", 6.95)]}
      />,
    );

    expect(screen.getByText("반도체")).toBeInTheDocument();
    expect(screen.getByText("22.66%")).toBeInTheDocument();
    expect(screen.getByText("현금")).toBeInTheDocument();
    expect(screen.getByText("77.34%")).toBeInTheDocument();
    // 두 조각이 막대를 정확히 채운다. 조각마다 반올림해서 더하면 100을 넘거나 모자란다
    // (jsdom이 CSS 값을 정규화하므로 읽어 온 문자열은 소수점 두 자리다).
    const widths = segments(container).map((s) => Number.parseFloat(s.width));
    expect(widths).toHaveLength(2);
    expect(widths.reduce((sum, w) => sum + w, 0)).toBeCloseTo(100, 2);
  });

  it("조각과 범례 점이 같은 색을 쓴다 — 범례가 가리키는 색이 막대에 없으면 아무 말도 못 한다", () => {
    const { container } = render(
      <AssetMix cashRatioPct={60} holdings={[holding("auto", 40)]} />,
    );

    // 클래스를 문자열로 조립하면 Tailwind가 빌드 때 못 보고 색이 통째로 빠진다(AGENTS.md §1)
    expect(segments(container).map((s) => s.color)).toEqual([
      "h-2.5 w-full bg-industry-fill-auto rounded-l-full ",
      "h-2.5 w-full bg-cash  rounded-r-full",
    ]);
    const dots = container.querySelectorAll("li span[aria-hidden]");
    expect([...dots].map((d) => d.className)).toEqual([
      "size-2 shrink-0 rounded-full bg-industry-fill-auto",
      "size-2 shrink-0 rounded-full bg-cash",
    ]);
  });

  it("보유가 없는 업종은 조각도 범례도 없다 — `0%`로 채우지 않는다(screens.md §7)", () => {
    const { container } = render(<AssetMix cashRatioPct={60} holdings={[holding("auto", 40)]} />);

    expect(screen.getByText("자동차")).toBeInTheDocument();
    expect(screen.queryByText("반도체")).toBeNull();
    expect(screen.queryByText("금융")).toBeNull();
    expect(segments(container)).toHaveLength(2); // 자동차 + 현금뿐이다
  });

  it("큰 업종부터 세우고 현금은 마지막이다 — 현금 자리가 방문마다 움직이지 않는다", () => {
    render(
      <AssetMix
        cashRatioPct={10}
        holdings={[holding("auto", 20), holding("semiconductor", 50), holding("oil", 20)]}
      />,
    );

    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "반도체50.00%",
      "자동차20.00%",
      "석유20.00%",
      "현금10.00%",
    ]);
  });

  /**
   * ★ 호버하면 정확히 얼마인지 보여야 한다(2026-09-08 요청). <b>호버로만 되면 없는 정보다</b>
   * (`AGENTS.md §6`) — 그래서 조각이 초점을 받고, 같은 말을 자기 이름으로 갖는다.
   */
  it("★ 조각은 비중과 금액을 읽어 준다 — 마우스가 없어도 닿는다", async () => {
    // 툴팁은 `#tooltip-root`로 포털한다(layout.tsx가 그린다). 없으면 아무것도 뜨지 않는다.
    const root = document.createElement("div");
    root.id = "tooltip-root";
    document.body.appendChild(root);

    render(
      <AssetMix
        cashRatioPct={60}
        cashKrw={6_000_000}
        holdings={[holding("auto", 40, 4_000_000)]}
      />,
    );

    const [auto, cash] = screen.getAllByLabelText(/비중/);
    expect(auto).toHaveAccessibleName("자동차 · 비중 40.00% · ₩4,000,000");
    expect(cash).toHaveAccessibleName("현금 · 비중 60.00% · ₩6,000,000");
    expect(auto).toHaveAttribute("tabindex", "0");

    /*
     * 호버하면 같은 말이 눈에도 보인다. **패널을 role로 찾지 않는다** — 트리거의 이름을
     * 되풀이하는 툴팁이라 패널이 `aria-hidden`이고(노드 `children` 규칙), 그래서 접근성
     * 쿼리에는 잡히지 않는 것이 맞다. 뜨는지는 포털 루트의 글자로 본다.
     */
    await userEvent.hover(auto);
    await waitFor(() => expect(root).toHaveTextContent("자동차 · 비중 40.00% · ₩4,000,000"));

    root.remove();
  });

  /**
   * 남의 현금 **금액**은 계약이 주지 않는다(004 FR-015). 모르는 것을 `0`이나 `—`로 채우면
   * 안다는 뜻이 된다 — 비중까지만 쓴다.
   */
  it("금액을 모르는 조각은 비중까지만 읽어 준다", () => {
    render(<AssetMix cashRatioPct={60} holdings={[holding("auto", 40, 4_000_000)]} />);

    expect(screen.getByLabelText(/^현금/)).toHaveAccessibleName("현금 · 비중 60.00%");
  });

  it("막대 자체는 이름을 갖지 않는다 — 값은 조각과 범례가 말한다", () => {
    render(<AssetMix cashRatioPct={100} holdings={[]} />);

    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.getByRole("listitem")).toHaveTextContent("현금100.00%");
  });
});
