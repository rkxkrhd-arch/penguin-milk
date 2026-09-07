import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";

import { STOCK_TERMS } from "@/lib/stockTerms";
import { TermTooltip } from "../TermTooltip";

/**
 * 차트·헤더 용어 ⓘ (정정 요청 ㉖).
 *
 * ★ 여기서 지키는 것 둘.
 *
 * ① **모바일에서 열린다.** `ui/Tooltip`의 기본 동작(스스로 열기)은 터치에서 열리지 않는다 —
 *    `pointerdown`이 툴팁을 해제 상태로 만들고 뒤이은 `focus`가 막히기 때문이다(WAI-ARIA가
 *    요구하는 해제 수단이라 옳은 동작이다). 그래서 고정(클릭 토글)이 필요하고, 그것이
 *    **터치 사용자의 유일한 경로**다.
 *
 * ② **둘이 함께 열려 있지 않는다.** `MetricStrip`은 열림을 위로 올려 그것을 막았지만
 *    (380px 안에 280px 패널 둘이 겹쳤던 적이 있다) 이 ⓘ들은 흩어져 있어 공통 부모가 없다.
 *    대신 바깥 클릭으로 닫는다 — 목적은 같고 방법만 다르다.
 */

beforeEach(() => {
  // 툴팁은 `#tooltip-root`로 포털한다(layout.tsx가 실제로 그린다). 없으면 아무것도 안 뜬다.
  document.body.innerHTML = '<div id="tooltip-root"></div>';
});

const trigger = (name: string) => screen.getByRole("button", { name: `${name} 설명` });

describe("TermTooltip", () => {
  it("호버하면 3줄이 뜨고 벗어나면 사라진다", async () => {
    const user = userEvent.setup();
    render(<TermTooltip term="ma20" />);

    await user.hover(trigger("MA20"));
    const panel = screen.getByRole("tooltip");
    expect(panel).toHaveTextContent(STOCK_TERMS.ma20.help.whatIs);
    expect(panel).toHaveTextContent(STOCK_TERMS.ma20.help.whatToLook);
    expect(panel).toHaveTextContent(STOCK_TERMS.ma20.help.caveat);

    await user.unhover(trigger("MA20"));
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  /**
   * ★ 호버와 고정을 나누지 않으면 클릭 한 번에 `mouseenter`(열기) → `click`(토글=닫기)이
   * 연달아 일어나 **마우스로는 열 수 없다.** 클릭 뒤에 마우스를 떼도 남아 있어야 한다.
   */
  it("★ 클릭하면 고정된다 — 마우스를 떼도 남고 다시 누르면 풀린다", async () => {
    const user = userEvent.setup();
    render(<TermTooltip term="volume" />);

    await user.click(trigger("거래량"));
    await user.unhover(trigger("거래량"));
    expect(screen.getByRole("tooltip")).toBeInTheDocument();

    // 다시 눌러 고정을 풀고 커서를 뗀다 — 커서가 올라가 있는 동안에는 호버로 계속 떠 있는
    // 것이 맞다(`MetricStrip`의 같은 테스트와 같은 순서다).
    await user.click(trigger("거래량"));
    await user.unhover(trigger("거래량"));
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  /** WAI-ARIA가 툴팁 해제 수단으로 요구한다. */
  it("Escape로 고정을 푼다", async () => {
    const user = userEvent.setup();
    render(<TermTooltip term="volumeSpike" />);

    await user.click(trigger("거래량 급증"));
    await user.unhover(trigger("거래량 급증"));
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("★ 다른 곳을 누르면 닫힌다 — 두 패널이 겹친 채 남지 않는다", async () => {
    const user = userEvent.setup();
    render(
      <div>
        <TermTooltip term="ma20" />
        <button type="button">딴 것</button>
      </div>,
    );

    await user.click(trigger("MA20"));
    expect(screen.getByRole("tooltip")).toBeInTheDocument();

    // 커서가 딴 곳으로 옮겨 가므로 호버도 함께 풀린다 — 실제 클릭과 같은 순서다.
    await user.click(screen.getByRole("button", { name: "딴 것" }));
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  /**
   * ★ 툴팁 내용은 **설명하는 요소의 `aria-describedby`**로 전달된다. 패널을 `aria-hidden`으로
   * 두면 3줄이 통째로 사라진다 — `title` 속성을 거부한 이유가 이 내용을 모두에게 주려는
   * 것이었는데 정작 안 읽혔던 적이 있다(코드리뷰 2026-09-02).
   */
  it("★ 열려 있는 동안 `aria-describedby`로 3줄이 연결된다", async () => {
    const user = userEvent.setup();
    render(<TermTooltip term="week52FromHigh" />);

    expect(trigger("52주 최고 대비")).not.toHaveAttribute("aria-describedby");

    await user.hover(trigger("52주 최고 대비"));
    const id = trigger("52주 최고 대비").getAttribute("aria-describedby");
    expect(id).toBeTruthy();
    expect(screen.getByRole("tooltip").id).toBe(id);
    expect(screen.getByRole("tooltip")).not.toHaveAttribute("aria-hidden");
  });
});

/**
 * ★ 헌법 II가 참고 지표에 요구한 형식(`이게 뭔가 / 뭘 보면 되나 / 다만`)을 차트 용어도 지킨다.
 * `다만` 줄은 **믿으면 안 되는 이유**이고, 이동평균·거래량 급증은 초보자가 가장 쉽게 신호로
 * 오해하는 둘이라 지표보다 더 필요하다.
 */
describe("STOCK_TERMS — 일곱 개 모두 3줄이다", () => {
  it("★ `다만` 줄이 비어 있는 용어가 없다", () => {
    for (const [key, term] of Object.entries(STOCK_TERMS)) {
      expect(term.name, key).not.toBe("");
      expect(term.help.whatIs, key).not.toBe("");
      expect(term.help.whatToLook, key).not.toBe("");
      expect(term.help.caveat, key).not.toBe("");
    }
  });
});
