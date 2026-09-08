import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { TrendBars } from "../TrendBars";

/**
 * 창을 <b>데이터의 양 끝</b>으로 잡는다. 창을 따로 검사하지 않는 테스트의 기본값이다.
 *
 * <p>이 값을 쓰면 축이 데이터 범위와 같아지므로, 창이 응답에 실리기 전의 동작과 같다. 그래서
 * 기존 테스트의 기대값이 그대로 유지된다. 창이 데이터보다 <b>넓은</b> 경우는 아래
 * `창` describe가 따로 확인한다.
 */
function windowOf(daily: readonly { date: string }[]) {
  // 빈 배열이면 컴포넌트가 그래프를 그리지 않으므로 이 값은 쓰이지 않는다.
  return daily.length === 0
    ? { from: "2026-06-01", to: "2026-06-01" }
    : { from: daily[0].date, to: daily[daily.length - 1].date };
}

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
    render(<TrendBars daily={points([1, 2, 3])} window={windowOf(points([1, 2, 3]))} selectedDate={null} onPickDate={vi.fn()} />);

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
    render(<TrendBars daily={sparse} window={windowOf(sparse)} selectedDate={null} onPickDate={vi.fn()} />);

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
    render(<TrendBars daily={sparse} window={windowOf(sparse)} selectedDate={null} onPickDate={onPickDate} />);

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
    render(<TrendBars daily={[]} window={windowOf([])} selectedDate={null} onPickDate={vi.fn()} />);

    expect(screen.queryByTestId("trend-bars")).toBeNull();
  });

  /** 급증일은 색만으로 알리지 않는다 — 색을 구별하지 못하면 정보가 없다. */
  it("급증일은 이름에 `급증`이 들어간다", () => {
    render(<TrendBars daily={points([1, 9, 1], [1])} window={windowOf(points([1, 9, 1], [1]))} selectedDate={null} onPickDate={vi.fn()} />);

    const bars = screen.getAllByTestId("trend-bar");
    expect(bars[1]).toHaveAttribute("aria-label", "2026-06-02 9건 급증");
    expect(bars[0].getAttribute("aria-label")).not.toMatch(/급증/);
    expect(bars[1]).toHaveAttribute("data-spike", "true");
    expect(bars[0]).not.toHaveAttribute("data-spike");
  });

  /** 스크린리더는 막대 높이를 못 읽는다 — 날짜와 건수가 이름에 있어야 데이터로 전달된다. */
  it("막대 이름에 날짜와 건수가 있다", () => {
    render(<TrendBars daily={points([7])} window={windowOf(points([7]))} selectedDate={null} onPickDate={vi.fn()} />);

    expect(screen.getByTestId("trend-bar")).toHaveAttribute("aria-label", "2026-06-01 7건");
  });

  it("막대를 누르면 그 날짜를 올린다", async () => {
    const onPickDate = vi.fn();
    render(<TrendBars daily={points([1, 2])} window={windowOf(points([1, 2]))} selectedDate={null} onPickDate={onPickDate} />);

    await userEvent.click(screen.getAllByTestId("trend-bar")[1]);

    expect(onPickDate).toHaveBeenCalledWith("2026-06-02");
  });

  /** 같은 막대를 다시 누르면 풀린다 — 누른 것을 되돌리는 가장 가까운 방법이다. */
  it("선택된 막대를 다시 누르면 해제한다", async () => {
    const onPickDate = vi.fn();
    render(
      <TrendBars daily={points([1, 2])} window={windowOf(points([1, 2]))} selectedDate="2026-06-02" onPickDate={onPickDate} />,
    );

    await userEvent.click(screen.getAllByTestId("trend-bar")[1]);

    expect(onPickDate).toHaveBeenCalledWith(null);
  });

  it("선택된 막대만 눌린 상태다", () => {
    render(
      <TrendBars daily={points([1, 2, 3])} window={windowOf(points([1, 2, 3]))} selectedDate="2026-06-02" onPickDate={vi.fn()} />,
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
      <TrendBars daily={points([1, 2])} window={windowOf(points([1, 2]))} selectedDate="2026-06-02" onPickDate={onPickDate} />,
    );

    await userEvent.click(screen.getByRole("button", { name: "2026-06-02 해제" }));

    expect(onPickDate).toHaveBeenCalledWith(null);
  });

  it("선택이 없으면 사용법이 보인다", () => {
    render(<TrendBars daily={points([1, 2])} window={windowOf(points([1, 2]))} selectedDate={null} onPickDate={vi.fn()} />);

    expect(screen.getByText("막대를 누르면 그날로 좁혀집니다")).toBeInTheDocument();
  });

  /** 0건인 날도 눌러야 한다 — 높이가 0이면 클릭 대상이 사라진다. */
  it("0건인 막대도 누를 수 있다", async () => {
    const onPickDate = vi.fn();
    render(<TrendBars daily={points([0, 5])} window={windowOf(points([0, 5]))} selectedDate={null} onPickDate={onPickDate} />);

    const zero = screen.getAllByTestId("trend-bar")[0];
    expect(zero.style.height).not.toBe("0%");

    await userEvent.click(zero);
    expect(onPickDate).toHaveBeenCalledWith("2026-06-01");
  });

  /** 전부 0이면 최고값이 0이라 나눗셈이 깨진다 — 그래도 그려져야 한다. */
  it("전부 0이어도 깨지지 않는다", () => {
    render(<TrendBars daily={points([0, 0, 0])} window={windowOf(points([0, 0, 0]))} selectedDate={null} onPickDate={vi.fn()} />);

    expect(screen.getAllByTestId("trend-bar")).toHaveLength(3);
    for (const bar of screen.getAllByTestId("trend-bar")) {
      expect(bar.style.height).not.toContain("NaN");
    }
  });

  /** 가장 높은 막대가 100%다 — 비율이 뒤집히면 그래프가 거짓말을 한다. */
  it("가장 높은 막대가 가장 크다", () => {
    render(<TrendBars daily={points([2, 10, 5])} window={windowOf(points([2, 10, 5]))} selectedDate={null} onPickDate={vi.fn()} />);

    const heights = screen
      .getAllByTestId("trend-bar")
      .map((bar) => Number.parseFloat(bar.style.height));

    expect(heights[1]).toBe(100);
    expect(heights[1]).toBeGreaterThan(heights[2]);
    expect(heights[2]).toBeGreaterThan(heights[0]);
  });

  it("양 끝 날짜가 보인다", () => {
    render(<TrendBars daily={points([1, 2, 3])} window={windowOf(points([1, 2, 3]))} selectedDate={null} onPickDate={vi.fn()} />);

    expect(screen.getByText("2026-06-01")).toBeInTheDocument();
    expect(screen.getByText("2026-06-03")).toBeInTheDocument();
  });

  /*
    ── 키보드 (T037) ────────────────────────────────────────────────────────
    막대는 90개까지 나오고 전부 버튼이다. 하나하나가 탭 정지면 키보드 사용자는 결과 목록에
    닿기까지 탭을 90번 눌러야 한다. 그래프가 필터와 결과 **사이**에 있으므로 검색할 때마다
    그렇다. 그래서 묶음 전체를 탭 정지 하나로 만들고 안에서는 화살표로 움직인다.
  */
  describe("키보드", () => {
    it("막대 전체가 탭 정지 하나다", () => {
      render(<TrendBars daily={points([1, 2, 3, 4, 5])} window={windowOf(points([1, 2, 3, 4, 5]))} selectedDate={null} onPickDate={vi.fn()} />);

      const bars = screen.getAllByTestId("trend-bar");
      expect(bars.filter((bar) => bar.tabIndex === 0)).toHaveLength(1);
      expect(bars.filter((bar) => bar.tabIndex === -1)).toHaveLength(4);
    });

    /** 탭이 닿는 자리는 가장 최근 날이다 — 사용자가 먼저 보고 싶은 쪽이 그쪽이다. */
    it("고른 날이 없으면 마지막 막대가 탭 정지다", () => {
      render(<TrendBars daily={points([1, 2, 3])} window={windowOf(points([1, 2, 3]))} selectedDate={null} onPickDate={vi.fn()} />);

      const bars = screen.getAllByTestId("trend-bar");
      expect(bars[2].tabIndex).toBe(0);
    });

    /** 고른 날이 있으면 그 자리로 돌아와야 한다 — 되돌리려면 그 막대를 다시 찾아야 하므로. */
    it("고른 날이 있으면 그 막대가 탭 정지다", () => {
      render(
        <TrendBars daily={points([1, 2, 3])} window={windowOf(points([1, 2, 3]))} selectedDate="2026-06-01" onPickDate={vi.fn()} />,
      );

      const bars = screen.getAllByTestId("trend-bar");
      expect(bars[0].tabIndex).toBe(0);
    });

    it("화살표로 옆 막대로 옮겨간다", async () => {
      render(<TrendBars daily={points([1, 2, 3])} window={windowOf(points([1, 2, 3]))} selectedDate={null} onPickDate={vi.fn()} />);
      const bars = screen.getAllByTestId("trend-bar");

      bars[2].focus();
      await userEvent.keyboard("{ArrowLeft}");
      expect(bars[1]).toHaveFocus();

      await userEvent.keyboard("{ArrowRight}");
      expect(bars[2]).toHaveFocus();
    });

    it("Home과 End로 양 끝으로 간다", async () => {
      render(<TrendBars daily={points([1, 2, 3, 4])} window={windowOf(points([1, 2, 3, 4]))} selectedDate={null} onPickDate={vi.fn()} />);
      const bars = screen.getAllByTestId("trend-bar");

      bars[3].focus();
      await userEvent.keyboard("{Home}");
      expect(bars[0]).toHaveFocus();

      await userEvent.keyboard("{End}");
      expect(bars[3]).toHaveFocus();
    });

    /**
     * 순환시키지 않는다. 오른쪽 끝에서 한 번 더 누르면 3개월 전으로 튀는데, 막대는 이름을
     * 소리로만 알려 주므로 사용자가 어디로 갔는지 알 방법이 없다.
     */
    it("양 끝에서는 멈춘다", async () => {
      render(<TrendBars daily={points([1, 2, 3])} window={windowOf(points([1, 2, 3]))} selectedDate={null} onPickDate={vi.fn()} />);
      const bars = screen.getAllByTestId("trend-bar");

      bars[0].focus();
      await userEvent.keyboard("{ArrowLeft}");
      expect(bars[0]).toHaveFocus();

      bars[2].focus();
      await userEvent.keyboard("{ArrowRight}");
      expect(bars[2]).toHaveFocus();
    });

    /** 옮기는 것과 고르는 것은 다르다 — 훑어보는 동안 결과가 다시 조회되면 안 된다. */
    it("화살표로 옮기는 것만으로는 날짜가 걸리지 않는다", async () => {
      const onPickDate = vi.fn();
      render(<TrendBars daily={points([1, 2, 3])} window={windowOf(points([1, 2, 3]))} selectedDate={null} onPickDate={onPickDate} />);

      screen.getAllByTestId("trend-bar")[2].focus();
      await userEvent.keyboard("{ArrowLeft}{ArrowLeft}");

      expect(onPickDate).not.toHaveBeenCalled();
    });

    /** 빈 날은 건너뛴다 — 누를 수 없는 자리에 포커스가 멈추면 막힌 것으로 읽힌다. */
    it("빈 날을 건너뛰고 다음 막대로 간다", async () => {
      const sparse = [
        { date: "2026-06-01", count: 3, spike: false },
        { date: "2026-06-05", count: 2, spike: false },
      ];
      render(<TrendBars daily={sparse} window={windowOf(sparse)} selectedDate={null} onPickDate={vi.fn()} />);
      const bars = screen.getAllByTestId("trend-bar");

      bars[1].focus();
      await userEvent.keyboard("{ArrowLeft}");

      expect(bars[0]).toHaveFocus();
    });

    /**
     * 날짜를 고른 뒤 화살표로 옮기면 <b>탭 정지도 함께 옮겨져야 한다.</b> 고른 날을 포커스보다
     * 우선하면 실제 포커스는 새 막대에 있는데 `tabIndex=0`은 고른 막대에 남아, 탭으로 나갔다
     * 돌아왔을 때 방금 보던 자리가 아닌 곳으로 떨어진다(코드리뷰 2026-09-03 지적).
     */
    it("고른 날이 있어도 화살표로 옮기면 탭 정지가 따라온다", async () => {
      render(
        <TrendBars daily={points([1, 2, 3])} window={windowOf(points([1, 2, 3]))} selectedDate="2026-06-01" onPickDate={vi.fn()} />,
      );
      const bars = screen.getAllByTestId("trend-bar");
      expect(bars[0].tabIndex).toBe(0);

      bars[0].focus();
      await userEvent.keyboard("{ArrowRight}");

      expect(bars[1]).toHaveFocus();
      expect(bars[1].tabIndex).toBe(0);
      expect(bars[0].tabIndex).toBe(-1);
    });

    /** 누른 막대에도 브라우저가 포커스를 주므로 탭 정지가 그쪽이어야 한다. */
    it("막대를 누르면 그 막대가 탭 정지가 된다", async () => {
      render(<TrendBars daily={points([1, 2, 3])} window={windowOf(points([1, 2, 3]))} selectedDate={null} onPickDate={vi.fn()} />);
      const bars = screen.getAllByTestId("trend-bar");

      await userEvent.click(bars[0]);

      expect(bars[0].tabIndex).toBe(0);
      expect(bars[2].tabIndex).toBe(-1);
    });

    /**
     * 끝에서 멈추는 것과 브라우저가 가로 스크롤을 하는 것은 다른 일이다. 다루는 키면 이동하지
     * 못하는 경우에도 기본 동작을 막아야 그래프가 화면에서 밀려나지 않는다.
     */
    it("양 끝에서도 화살표의 기본 동작을 막는다", () => {
      render(<TrendBars daily={points([1, 2, 3])} window={windowOf(points([1, 2, 3]))} selectedDate={null} onPickDate={vi.fn()} />);
      const bars = screen.getAllByTestId("trend-bar");

      // fireEvent는 기본 동작이 막히면 false를 준다
      expect(fireEvent.keyDown(bars[0], { key: "ArrowLeft" })).toBe(false);
      expect(fireEvent.keyDown(bars[2], { key: "ArrowRight" })).toBe(false);
    });

    /** 우리가 다루지 않는 키는 그대로 흘려보낸다 — 그러지 않으면 페이지 조작을 방해한다. */
    it("다루지 않는 키는 막지 않는다", () => {
      render(<TrendBars daily={points([1, 2, 3])} window={windowOf(points([1, 2, 3]))} selectedDate={null} onPickDate={vi.fn()} />);
      const bars = screen.getAllByTestId("trend-bar");

      expect(fireEvent.keyDown(bars[0], { key: "ArrowDown" })).toBe(true);
    });

    /** 조작 방법이 바뀌었으므로 스크린리더에도 그렇게 안내돼야 한다. */
    it("막대 묶음이 toolbar로 안내된다", () => {
      render(<TrendBars daily={points([1, 2, 3])} window={windowOf(points([1, 2, 3]))} selectedDate={null} onPickDate={vi.fn()} />);

      expect(screen.getByRole("toolbar", { name: "일별 건수" })).toBeInTheDocument();
    });
  });
  /*
    ── 창 (S15P21E103-128 ③) ────────────────────────────────────────────────
    축의 양 끝은 서버가 쓴 창이다. 데이터의 양 끝으로 잡으면 창 앞뒤의 빈 구간이 사라져,
    90일 중 하루만 집계된 키워드가 막대 하나로 전체 너비를 채우고 그것이 3개월 전인지
    어제인지 알 수 없다.
  */
  describe("창", () => {
    it("데이터 앞뒤의 빈 구간도 자리로 남는다", () => {
      const oneDay = [{ date: "2026-06-10", count: 5, spike: false }];
      render(
        <TrendBars
          daily={oneDay}
          window={{ from: "2026-06-01", to: "2026-06-15" }}
          selectedDate={null}
          onPickDate={vi.fn()}
        />,
      );

      // 6/1~6/15 = 15칸. 막대 1 + 빈 칸 14(앞 9 · 뒤 5)
      expect(screen.getAllByTestId("trend-bar")).toHaveLength(1);
      expect(screen.getAllByTestId("trend-gap")).toHaveLength(14);
    });

    /**
     * 막대 하나가 전체 너비를 차지하지 않아야 한다. 이것이 이 항목의 전부다 — 창을 쓰지 않으면
     * 슬롯이 1개뿐이어서 그 막대가 폭을 다 먹고, 사용자는 그날이 창의 언제인지 알 수 없다.
     */
    it("하루만 집계돼도 막대가 폭을 다 먹지 않는다", () => {
      const oneDay = [{ date: "2026-06-10", count: 5, spike: false }];
      render(
        <TrendBars
          daily={oneDay}
          window={{ from: "2026-06-01", to: "2026-06-15" }}
          selectedDate={null}
          onPickDate={vi.fn()}
        />,
      );

      const slots = [
        ...screen.getAllByTestId("trend-bar"),
        ...screen.getAllByTestId("trend-gap"),
      ];
      expect(slots).toHaveLength(15);
    });

    /** 캡션도 창의 양 끝이다. 데이터의 첫 날짜를 적으면 축과 캡션이 서로 다른 말을 한다. */
    it("캡션이 창의 양 끝을 보여 준다", () => {
      const oneDay = [{ date: "2026-06-10", count: 5, spike: false }];
      render(
        <TrendBars
          daily={oneDay}
          window={{ from: "2026-06-01", to: "2026-06-15" }}
          selectedDate={null}
          onPickDate={vi.fn()}
        />,
      );

      expect(screen.getByText("2026-06-01")).toBeInTheDocument();
      expect(screen.getByText("2026-06-15")).toBeInTheDocument();
      expect(screen.queryByText("2026-06-10")).toBeNull();
    });

    /**
     * 창을 못 읽는 응답이 오면(계약상 없지만) 받은 것을 그대로 그린다.
     *
     * <p><b>캡션까지 함께 떨어져야 한다.</b> 축만 떨어지면 막대는 데이터 범위로 그려지는데
     * 캡션은 역전된 창을 그대로 보여 준다 — 그래프와 글자가 서로 다른 말을 한다
     * (코드리뷰 2026-09-03 2회차 지적).
     */
    it("창이 뒤집혀 있으면 축과 캡션이 함께 데이터 범위로 떨어진다", () => {
      render(
        <TrendBars
          daily={points([1, 2, 3])}
          window={{ from: "2026-06-30", to: "2026-06-01" }}
          selectedDate={null}
          onPickDate={vi.fn()}
        />,
      );

      expect(screen.getAllByTestId("trend-bar")).toHaveLength(3);
      expect(screen.queryAllByTestId("trend-gap")).toHaveLength(0);

      expect(screen.getByText("2026-06-01")).toBeInTheDocument();
      expect(screen.getByText("2026-06-03")).toBeInTheDocument();
      expect(screen.queryByText("2026-06-30")).toBeNull();
    });

    /** 날짜를 파싱할 수 없는 경우도 같은 경로다. */
    it("창을 파싱할 수 없으면 축과 캡션이 함께 데이터 범위로 떨어진다", () => {
      render(
        <TrendBars
          daily={points([1, 2, 3])}
          window={{ from: "언젠가", to: "오늘" }}
          selectedDate={null}
          onPickDate={vi.fn()}
        />,
      );

      expect(screen.getAllByTestId("trend-bar")).toHaveLength(3);
      expect(screen.getByText("2026-06-01")).toBeInTheDocument();
      expect(screen.getByText("2026-06-03")).toBeInTheDocument();
    });
  });
});
