import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ChartAxisRow, DateAxis, ValueAxis } from "../ChartAxis";
import { gridY } from "../ChartGrid";
import { PRICE_H, PRICE_PAD } from "../chartScale";

/**
 * ★ 여기서 지키는 것은 **눈금이 격자와 같은 자리에 선다**는 것이다 (정정 요청 ㉕).
 *
 * 눈금은 SVG 밖 HTML이라(`preserveAspectRatio="none"`에서 글자가 늘어난다) 자리를 백분율로
 * 잡는데, 그 계산을 `ChartGrid`와 따로 두면 **줄과 숫자가 몇 px씩 어긋난 채로 오래 간다.**
 * 그런 어긋남은 스크린샷으로만 보이고 아무도 버그로 접수하지 않는다. 그래서 두 곳이 같은
 * `gridY`를 지나는지를 직접 단언한다 — 한쪽 계산식을 고치면 여기가 빨개진다.
 */
describe("ValueAxis — 격자 줄에 값을 붙인다", () => {
  const ticks = (c: HTMLElement) => [...c.querySelectorAll("span")];

  it("★ 눈금의 세로 자리가 `gridY`와 같다 — 격자와 같은 계산을 지난다", () => {
    const { container } = render(
      <ValueAxis
        className="h-64"
        lines={5}
        height={PRICE_H}
        pad={PRICE_PAD}
        values={["5", "4", "3", "2", "1"]}
      />,
    );

    const tops = ticks(container).map((el) => el.style.top);
    const expected = Array.from(
      { length: 5 },
      (_, i) => `${(gridY(i, 5, PRICE_H, PRICE_PAD) / PRICE_H) * 100}%`,
    );

    expect(tops).toEqual(expected);
  });

  it("values 순서가 곧 위에서 아래다", () => {
    const { container } = render(
      <ValueAxis className="h-24" lines={3} height={96} values={["위", "가운데", "아래"]} />,
    );

    expect(ticks(container).map((el) => el.textContent)).toEqual(["위", "가운데", "아래"]);
  });

  /**
   * 통화를 아직 모를 때다(`formatLocalPrice`). **칸은 남는다** — 값이 도착해도 플롯의
   * 왼쪽 끝이 움직이지 않아야 한다(FR-028).
   */
  it("값이 없으면 숫자를 그리지 않지만 칸은 남는다", () => {
    const { container } = render(
      <ValueAxis className="h-64" lines={5} height={PRICE_H} pad={PRICE_PAD} values={[]} />,
    );

    expect(ticks(container)).toHaveLength(0);
    expect(container.firstElementChild?.className).toContain("w-14");
  });

  /**
   * ★ 숫자 다섯 개가 맥락 없이 읽히면 소음이다. 같은 정보를 차트의 `role="img"` 이름(구간의
   * 최저~최고)과 커서(`role="slider"`, 봉마다의 값)가 이미 준다.
   */
  it("★ 보조 기술에서는 빠진다", () => {
    const { container } = render(
      <ValueAxis className="h-24" lines={3} height={96} values={["3", "2", "1"]} />,
    );

    expect(container.firstElementChild?.getAttribute("aria-hidden")).toBe("true");
  });
});

describe("DateAxis — 봉을 전부 적지 않는다", () => {
  const labels = (c: HTMLElement) => [...c.querySelectorAll("span")].map((el) => el.textContent);
  const dates = (n: number) =>
    Array.from({ length: n }, (_, i) => `2026-01-${String((i % 28) + 1).padStart(2, "0")}`);

  /**
   * ★ `1Y`는 약 250봉이다. 다 적으면 글자가 겹쳐 **아무것도 읽히지 않는다** — 축을 붙인
   * 목적이 통째로 사라진다.
   */
  it("★ 250봉이어도 다섯 개만 적는다", () => {
    const { container } = render(<DateAxis dates={dates(250)} />);
    expect(labels(container)).toHaveLength(5);
  });

  it("★ 양 끝은 반드시 들어간다 — 구간이 언제부터 언제까지인지가 가장 중요하다", () => {
    const list = ["2026-06-01", "2026-07-01", "2026-08-01", "2026-09-01", "2026-10-01", "2026-11-01"];
    const { container } = render(<DateAxis dates={list} />);
    const shown = labels(container);

    expect(shown[0]).toBe("2026.06.01");
    expect(shown[shown.length - 1]).toBe("2026.11.01");
  });

  /**
   * 양 끝 라벨을 가운데 정렬로 두면 첫 라벨의 왼쪽 절반이 눈금 칸을 침범하고 마지막 라벨의
   * 오른쪽 절반이 플롯 밖으로 나간다.
   */
  it("양 끝 라벨은 안쪽으로 붙는다", () => {
    const { container } = render(<DateAxis dates={dates(20)} />);
    const spans = [...container.querySelectorAll("span")];

    expect(spans[0].className).toContain("translate-x-0");
    expect(spans[spans.length - 1].className).toContain("-translate-x-full");
    expect(spans[1].className).toContain("-translate-x-1/2");
  });

  it("봉이 눈금 수보다 적으면 겹친 자리를 걷어낸다 — 같은 날짜를 두 번 적지 않는다", () => {
    const { container } = render(<DateAxis dates={["2026-01-01", "2026-01-02"]} />);
    expect(labels(container)).toEqual(["2026.01.01", "2026.01.02"]);
  });

  it("봉이 없으면 줄째 없다", () => {
    const { container } = render(<DateAxis dates={[]} />);
    expect(container.firstElementChild).toBeNull();
  });
});

/**
 * ★ 커서 오버레이는 플롯 열을 기준으로 `left: %`를 잡는다. 눈금 칸이 그 상자 **안**에
 * 들어오면 봉은 플롯 폭으로 그려지는데 오버레이는 (눈금 + 플롯) 폭으로 계산되어 **전부
 * 오른쪽으로 밀린다.**
 */
describe("ChartAxisRow — 눈금 칸은 플롯 상자 밖이다", () => {
  it("★ `relative` 상자에는 플롯만 들어간다", () => {
    const { container } = render(
      <ChartAxisRow axis={<div data-testid="axis" />}>
        <div data-testid="plot" />
      </ChartAxisRow>,
    );

    const positioned = container.querySelector(".relative")!;
    expect(positioned.querySelector("[data-testid=plot]")).not.toBeNull();
    expect(positioned.querySelector("[data-testid=axis]")).toBeNull();
  });

  it("눈금이 없어도 같은 폭의 빈 칸이 선다 — 스켈레톤과 봉 0개인 응답", () => {
    const { container } = render(
      <ChartAxisRow>
        <div />
      </ChartAxisRow>,
    );

    expect(container.querySelector(".w-14")).not.toBeNull();
  });
});
