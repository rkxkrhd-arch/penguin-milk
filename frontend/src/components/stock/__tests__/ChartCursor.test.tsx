import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";

import type { components } from "@/api/schema";
import { ChartCursor, ChartReadout } from "../ChartCursor";
import { PriceChart } from "../PriceChart";
import { VolumeChart } from "../VolumeChart";

type Bar = components["schemas"]["Bar"];

/**
 * 차트 커서 — **가리킨 봉의 값을 말한다** (정정 요청 ㉕).
 *
 * ⚠️ **포인터로는 검증할 수 없다.** jsdom의 `getBoundingClientRect()`는 전부 0이라 커서가
 * 폭을 재지 못하고 아무 봉도 고르지 못한다(`ui/Tooltip` 테스트가 자리 규칙을 순수 함수로
 * 뺀 것과 같은 사정이다). 비율 → 인덱스 규칙은 `chartScale.nearestIndex`가 직접 단언하고,
 * 여기서는 **키보드 경로와 보조 기술에 전해지는 값**을 본다.
 *
 * 그 둘이 오히려 더 중요한 단언이다 — 호버로만 되는 정보는 키보드·스크린리더 사용자에게는
 * **없는 정보**이고, 축과 커서를 붙인 이유가 "값을 알 수 없다"를 고치려는 것이었다.
 */

beforeEach(() => {
  // 툴팁은 `#tooltip-root`로 포털한다(layout.tsx가 실제로 그린다). 없으면 아무것도 안 뜬다.
  document.body.innerHTML = '<div id="tooltip-root"></div>';
});

/**
 * ⚠️ **`{ hidden: true }`가 필요하다.** 읽음창 패널은 `aria-hidden`이라(같은 말을 `aria-valuetext`가
 * 이미 하므로) 접근성 트리에 없고, RTL의 `getByRole`은 기본적으로 그것을 찾지 못한다.
 * 지표 ⓘ 패널은 반대다 — 그쪽은 `aria-describedby`로 이어야 해서 트리에 남는다.
 */
const readoutPanel = () => screen.getByRole("tooltip", { hidden: true });
const noReadout = () => expect(screen.queryByRole("tooltip", { hidden: true })).toBeNull();

function bar(over: Partial<Bar> & Pick<Bar, "date" | "close">): Bar {
  return {
    volume: 1_000_000,
    ma20: null,
    ma60: null,
    volumeAvg20: null,
    volumeRatio: null,
    spike: false,
    ...over,
  };
}

describe("ChartCursor — 키보드로도 봉을 읽는다", () => {
  const POINTS = [
    { xPct: 0, yPct: 10 },
    { xPct: 50, yPct: 20 },
    { xPct: 100, yPct: 30 },
  ];

  function renderCursor() {
    return render(
      <div className="relative">
        <ChartCursor
          label="가격"
          points={POINTS}
          readout={(i) => <span>읽음창 {i}</span>}
          valueText={(i) => `${i}번 봉`}
        />
      </div>,
    );
  }

  const cursor = () => screen.getByRole("slider", { name: "가격 값 읽기" });

  /** 포커스 전에는 마지막 봉(가장 최근)을 가리킨다 — 빈 슬라이더를 두지 않는다. */
  it("처음에는 마지막 봉을 가리킨다", () => {
    renderCursor();
    expect(cursor()).toHaveAttribute("aria-valuenow", "2");
    expect(cursor()).toHaveAttribute("aria-valuetext", "2번 봉");
  });

  /**
   * ★ 값이 바뀌는 것을 `role="slider"`가 스스로 알린다 — 그래서 별도의 live 영역이 없다.
   * `aria-valuetext`가 안 따라 움직이면 스크린리더 사용자에게는 커서가 없는 것과 같다.
   */
  it("★ ←→로 봉을 옮기면 `aria-valuetext`가 따라 움직인다", async () => {
    const user = userEvent.setup();
    renderCursor();

    await user.tab();
    expect(cursor()).toHaveFocus();

    await user.keyboard("{ArrowLeft}");
    expect(cursor()).toHaveAttribute("aria-valuenow", "1");
    expect(cursor()).toHaveAttribute("aria-valuetext", "1번 봉");

    await user.keyboard("{ArrowLeft}");
    expect(cursor()).toHaveAttribute("aria-valuenow", "0");
  });

  it("양 끝에서 더 가지 않는다", async () => {
    const user = userEvent.setup();
    renderCursor();

    await user.tab();
    await user.keyboard("{Home}");
    await user.keyboard("{ArrowLeft}");
    expect(cursor()).toHaveAttribute("aria-valuenow", "0");

    await user.keyboard("{End}");
    await user.keyboard("{ArrowRight}");
    expect(cursor()).toHaveAttribute("aria-valuenow", "2");
  });

  it("포커스를 받으면 읽음창이 뜨고 벗어나면 사라진다", async () => {
    const user = userEvent.setup();
    renderCursor();

    await user.tab();
    expect(readoutPanel()).toHaveTextContent("읽음창 2");

    await user.tab();
    noReadout();
  });

  /** WAI-ARIA가 툴팁 해제 수단을 요구한다. */
  it("Escape로 커서를 내린다", async () => {
    const user = userEvent.setup();
    renderCursor();

    await user.tab();
    await user.keyboard("{Escape}");
    noReadout();
  });

  /**
   * ★ 읽음창은 `aria-valuetext`와 **같은 말**이다. 패널까지 읽히면 두 번 읽힌다 —
   * `ui/Tooltip`은 `children`이 노드면 패널을 `aria-hidden`으로 둔다.
   */
  it("★ 읽음창 패널은 보조 기술에서 빠진다 — 같은 말을 두 번 읽지 않는다", async () => {
    const user = userEvent.setup();
    renderCursor();

    await user.tab();
    expect(readoutPanel()).toHaveAttribute("aria-hidden", "true");
  });

  it("봉이 없으면 커서 자체가 없다", () => {
    render(
      <ChartCursor label="가격" points={[]} readout={() => null} valueText={() => ""} />,
    );
    expect(screen.queryByRole("slider")).toBeNull();
  });
});

describe("ChartReadout — 날짜 한 줄 + 라벨/값 표", () => {
  it("`1Y`가 해를 넘기므로 연도까지 쓴다", () => {
    render(<ChartReadout date="2026-09-02" rows={[{ label: "종가", value: "$412.30" }]} />);
    expect(screen.getByText("2026.09.02")).toBeInTheDocument();
  });
});

/**
 * 붙어 있는지까지 본다 — 커서가 아무리 잘 동작해도 차트에 붙지 않으면 없는 기능이다.
 */
describe("차트에 붙은 커서", () => {
  it("가격 차트 — 종가와 있는 이동평균만 읽는다", async () => {
    const user = userEvent.setup();
    render(
      <PriceChart
        bars={[
          bar({ date: "2026-08-01", close: 100, ma20: 90 }),
          bar({ date: "2026-08-02", close: 120, ma20: 95 }),
        ]}
        currency="USD"
      />,
    );

    await user.tab();
    const panel = readoutPanel();

    expect(panel).toHaveTextContent("2026.08.02");
    expect(panel).toHaveTextContent("$120.00");
    expect(panel).toHaveTextContent("$95.00");
    // MA60은 전 구간 null이라 선을 안 그렸다 — 읽음창에도 없다.
    expect(panel).not.toHaveTextContent("MA60");
  });

  /**
   * ★ 통화를 아직 모를 때 기호를 **추측하지 않는다**(`formatLocalPrice`).
   * `$`를 붙였다가 `₩`로 바꾸는 것은 조용한 거짓말이다.
   */
  it("★ 통화를 모르면 기호 없이 숫자만 쓴다", async () => {
    const user = userEvent.setup();
    render(<PriceChart bars={[bar({ date: "2026-08-01", close: 100 })]} />);

    await user.tab();
    const panel = readoutPanel();

    expect(panel).toHaveTextContent("100");
    expect(panel.textContent).not.toContain("$");
    expect(panel.textContent).not.toContain("₩");
  });

  it("거래량 차트 — 정확한 주식 수와 배수를 읽는다", async () => {
    const user = userEvent.setup();
    render(
      <VolumeChart
        bars={[
          bar({ date: "2026-08-01", close: 1, volume: 1_000_000, volumeAvg20: 1_000_000, volumeRatio: 1 }),
          bar({
            date: "2026-08-02",
            close: 1,
            volume: 42_812_000,
            volumeAvg20: 13_300_000,
            volumeRatio: 3.218,
            spike: true,
          }),
        ]}
      />,
    );

    await user.tab();
    const panel = readoutPanel();

    // 축은 `4,281만`으로 줄이지만 읽음창은 "정확히 얼마인가"에 답한다.
    expect(panel).toHaveTextContent("42,812,000주");
    expect(panel).toHaveTextContent("13,300,000주");
    // 배수는 버림이다 — 서버 판정과 같은 편에 선다(`formatMultiple`).
    expect(panel).toHaveTextContent("3.2× 급증");
  });

  it("선행 20거래일이 모자라면 평균·배수 줄을 쓰지 않는다 — `-`나 `0`으로 채우지 않는다", async () => {
    const user = userEvent.setup();
    render(<VolumeChart bars={[bar({ date: "2026-08-01", close: 1, volume: 500 })]} />);

    await user.tab();
    const panel = readoutPanel();

    expect(panel).toHaveTextContent("500주");
    expect(panel).not.toHaveTextContent("20일 평균");
    expect(panel).not.toHaveTextContent("평소 대비");
  });
});
