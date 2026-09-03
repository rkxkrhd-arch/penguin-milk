import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { TrendBars } from "../TrendBars";

/** 최근 N일을 만든다 — 서버가 오래된 순으로 보낸다. */
function points(counts: number[], spikeAt: number[] = []) {
  return counts.map((count, i) => ({
    date: `2026-06-${String(i + 1).padStart(2, "0")}`,
    count,
    spike: spikeAt.includes(i),
  }));
}

describe("추이 막대 (006 US3)", () => {
  it("막대가 날짜 수만큼 그려진다", () => {
    render(<TrendBars daily={points([1, 2, 3])} selectedDate={null} onPickDate={vi.fn()} />);

    expect(screen.getAllByTestId("trend-bar")).toHaveLength(3);
  });

  /**
   * 서버가 집계 없는 날을 응답에서 뺀다(0으로 채우면 없는 사실이 된다). 그래서 프론트가 받은
   * 것을 그대로 나열하면 <b>시간축이 압축된다</b> — `6/1 · 6/2 · 8/29`가 연속 3일처럼 보인다.
   * 3개월이 사흘로 보이면 "언제 떴는지"(US3의 전부)가 거짓이 된다. 코드리뷰 2026-09-02 지적.
   */
  it("날짜가 띄어져 있으면 빈 날을 자리로 남긴다 — 시간축을 압축하지 않는다", () => {
    const sparse = [
      { date: "2026-06-01", count: 3, spike: false },
      { date: "2026-06-02", count: 5, spike: false },
      { date: "2026-06-06", count: 2, spike: false },
    ];
    render(<TrendBars daily={sparse} selectedDate={null} onPickDate={vi.fn()} />);

    // 6/1~6/6 = 달력 6일. 막대 3 + 빈 칸 3(6/3·6/4·6/5)
    expect(screen.getAllByTestId("trend-bar")).toHaveLength(3);
    expect(screen.getAllByTestId("trend-gap")).toHaveLength(3);
  });

  /** 빈 칸은 0건이 아니다 — 누를 수 없어야 한다. */
  it("빈 날은 누를 수 없다", async () => {
    const onPickDate = vi.fn();
    const sparse = [
      { date: "2026-06-01", count: 3, spike: false },
      { date: "2026-06-04", count: 2, spike: false },
    ];
    render(<TrendBars daily={sparse} selectedDate={null} onPickDate={onPickDate} />);

    const gaps = screen.getAllByTestId("trend-gap");
    expect(gaps).toHaveLength(2);
    for (const gap of gaps) {
      expect(gap.tagName).not.toBe("BUTTON");
    }
    await userEvent.click(gaps[0]);
    expect(onPickDate).not.toHaveBeenCalled();
  });

  /**
   * 서버가 빈 배열을 보내는 경우가 둘 있다 — 매칭 키워드가 없거나, 영문 키워드만 걸려
   * 일별 집계가 없거나. <b>0을 90개 그리면 "그날 뉴스가 0건"이라는 없는 사실</b>을 보여 준다.
   */
  it("비어 있으면 아무것도 그리지 않는다", () => {
    render(<TrendBars daily={[]} selectedDate={null} onPickDate={vi.fn()} />);

    expect(screen.queryByTestId("trend-bars")).toBeNull();
  });

  /** 급증일은 색만으로 알리지 않는다 — 색을 구별하지 못하면 정보가 없다. */
  it("급증일은 이름에 `급증`이 들어간다", () => {
    render(<TrendBars daily={points([1, 9, 1], [1])} selectedDate={null} onPickDate={vi.fn()} />);

    const bars = screen.getAllByTestId("trend-bar");
    expect(bars[1]).toHaveAttribute("aria-label", "2026-06-02 9건 급증");
    expect(bars[0].getAttribute("aria-label")).not.toMatch(/급증/);
    expect(bars[1]).toHaveAttribute("data-spike", "true");
    expect(bars[0]).not.toHaveAttribute("data-spike");
  });

  /** 스크린리더는 막대 높이를 못 읽는다 — 날짜와 건수가 이름에 있어야 데이터로 전달된다. */
  it("막대 이름에 날짜와 건수가 있다", () => {
    render(<TrendBars daily={points([7])} selectedDate={null} onPickDate={vi.fn()} />);

    expect(screen.getByTestId("trend-bar")).toHaveAttribute("aria-label", "2026-06-01 7건");
  });

  it("막대를 누르면 그 날짜를 올린다", async () => {
    const onPickDate = vi.fn();
    render(<TrendBars daily={points([1, 2])} selectedDate={null} onPickDate={onPickDate} />);

    await userEvent.click(screen.getAllByTestId("trend-bar")[1]);

    expect(onPickDate).toHaveBeenCalledWith("2026-06-02");
  });

  /** 같은 막대를 다시 누르면 풀린다 — 누른 것을 되돌리는 가장 가까운 방법이다. */
  it("선택된 막대를 다시 누르면 해제한다", async () => {
    const onPickDate = vi.fn();
    render(
      <TrendBars daily={points([1, 2])} selectedDate="2026-06-02" onPickDate={onPickDate} />,
    );

    await userEvent.click(screen.getAllByTestId("trend-bar")[1]);

    expect(onPickDate).toHaveBeenCalledWith(null);
  });

  it("선택된 막대만 눌린 상태다", () => {
    render(
      <TrendBars daily={points([1, 2, 3])} selectedDate="2026-06-02" onPickDate={vi.fn()} />,
    );

    const bars = screen.getAllByTestId("trend-bar");
    expect(bars.map((bar) => bar.getAttribute("aria-pressed"))).toEqual([
      "false",
      "true",
      "false",
    ]);
  });

  /**
   * <b>90개 중 어느 것을 눌렀는지 잊은 사용자</b>에게는 막대를 다시 누르는 방법이 없다.
   * 그래프 옆에 해제 버튼이 있어야 한다.
   */
  it("해제 버튼으로도 풀린다", async () => {
    const onPickDate = vi.fn();
    render(
      <TrendBars daily={points([1, 2])} selectedDate="2026-06-02" onPickDate={onPickDate} />,
    );

    await userEvent.click(screen.getByRole("button", { name: "2026-06-02 해제" }));

    expect(onPickDate).toHaveBeenCalledWith(null);
  });

  it("선택이 없으면 사용법이 보인다", () => {
    render(<TrendBars daily={points([1, 2])} selectedDate={null} onPickDate={vi.fn()} />);

    expect(screen.getByText("막대를 누르면 그날로 좁혀집니다")).toBeInTheDocument();
  });

  /** 0건인 날도 눌러야 한다 — 높이가 0이면 클릭 대상이 사라진다. */
  it("0건인 막대도 누를 수 있다", async () => {
    const onPickDate = vi.fn();
    render(<TrendBars daily={points([0, 5])} selectedDate={null} onPickDate={onPickDate} />);

    const zero = screen.getAllByTestId("trend-bar")[0];
    expect(zero.style.height).not.toBe("0%");

    await userEvent.click(zero);
    expect(onPickDate).toHaveBeenCalledWith("2026-06-01");
  });

  /** 전부 0이면 최고값이 0이라 나눗셈이 깨진다 — 그래도 그려져야 한다. */
  it("전부 0이어도 깨지지 않는다", () => {
    render(<TrendBars daily={points([0, 0, 0])} selectedDate={null} onPickDate={vi.fn()} />);

    expect(screen.getAllByTestId("trend-bar")).toHaveLength(3);
    for (const bar of screen.getAllByTestId("trend-bar")) {
      expect(bar.style.height).not.toContain("NaN");
    }
  });

  /** 가장 높은 막대가 100%다 — 비율이 뒤집히면 그래프가 거짓말을 한다. */
  it("가장 높은 막대가 가장 크다", () => {
    render(<TrendBars daily={points([2, 10, 5])} selectedDate={null} onPickDate={vi.fn()} />);

    const heights = screen
      .getAllByTestId("trend-bar")
      .map((bar) => Number.parseFloat(bar.style.height));

    expect(heights[1]).toBe(100);
    expect(heights[1]).toBeGreaterThan(heights[2]);
    expect(heights[2]).toBeGreaterThan(heights[0]);
  });

  it("양 끝 날짜가 보인다", () => {
    render(<TrendBars daily={points([1, 2, 3])} selectedDate={null} onPickDate={vi.fn()} />);

    expect(screen.getByText("2026-06-01")).toBeInTheDocument();
    expect(screen.getByText("2026-06-03")).toBeInTheDocument();
  });
});
