import { render, screen } from "@testing-library/react";
import { act } from "react";
import { describe, expect, it } from "vitest";
import { SawScope, useSawReport, useSawValue } from "@/features/trade/SawScope";

/**
 * 확인 4항목의 판정 (003 FR-007 · S15P21E103-177).
 *
 * <p><b>돈 경로다</b>(헌법 IX) — 이 값이 주문 기록에 그대로 들어가고 확인율이 되며, 확인율은
 * 랭킹에서 자산 동점을 가른다(004 FR-001). 잘못 켜지면 되돌릴 방법이 없다: 이미 저장된 주문의
 * 확인 항목은 나중에 판정을 고쳐도 복원되지 않는다.
 *
 * <h4>무엇을 지키려는 테스트인가</h4>
 *
 * <p>이 배선의 첫 판이 <b>"화면에 절반 이상 0.8초 보였나"</b>였다. 종목 상세는 세로로 길어서
 * 주문 패널까지 내려가는 동안 네 영역을 모두 지나가므로, 그 판정에서는 스크롤 한 번에 네 항목이
 * 전부 켜졌다. 확인율이 0%에서 100%로 옮겨 갈 뿐 여전히 아무것도 가르지 못한다.
 *
 * <p>그래서 <b>스치는 것과 만지는 것을 가르는 단언</b>이 이 파일의 중심이다. 특히
 * "커서가 제자리인 이벤트로는 켜지지 않는다"를 지우면 스크롤만으로 다시 다 켜진다.
 */

/** 판정 결과를 눈으로 볼 수 있게 내놓는다. 렌더 결과가 아니라 값을 단언한다(`AGENTS.md §9`). */
function Probe() {
  return <span data-testid="saw">{JSON.stringify(useSawValue())}</span>;
}

/** 지표 카드 대역 — 재무는 영역이 아니라 이 통로로 알린다. */
function Metrics() {
  const report = useSawReport();
  return (
    <button type="button" data-testid="tooltip" onClick={() => report?.("fin")}>
      ⓘ
    </button>
  );
}

/**
 * 종목 상세의 확인 영역 배치를 그대로 흉내 낸다.
 *
 * <b>거래량이 차트 안에 있는 것이 실제 구조다</b> — `ChartSection`이 `data-saw="chart"`이고
 * 그 안의 `VolumeChart`가 `data-saw="volume"`이다. 그래서 겹침 판정이 여기서 검사된다.
 */
function Stock({ companyId }: { companyId: number }) {
  return (
    <SawScope companyId={companyId}>
      <section data-saw="chart" data-testid="chart">
        <button type="button" data-testid="range">
          3M
        </button>
        <div data-saw="volume" data-testid="volume" />
      </section>
      <ul data-saw="news" data-testid="news">
        {/*
          실제 목록은 `next/link`로 토픽 레포트에 간다. 여기서 링크가 아니라 버튼인 것은
          판정이 <b>어느 영역을 만졌나</b>만 보기 때문이다 — 무슨 태그인지는 보지 않는다.
        */}
        <li>
          <button type="button" data-testid="headline">
            제목
          </button>
        </li>
      </ul>
      <p data-testid="outside">아무 표시도 없는 자리</p>
      <Metrics />
      <Probe />
    </SawScope>
  );
}

const NOTHING = { news: false, chart: false, volume: false, fin: false };

const saw = () => JSON.parse(screen.getByTestId("saw").textContent ?? "{}") as Record<string, boolean>;

/**
 * 커서를 움직인다.
 *
 * `PointerEvent`가 jsdom에 없으므로 `MouseEvent`로 보낸다 — 판정이 읽는 것은 `clientX`·
 * `clientY`·`target` 셋뿐이고 그 셋은 `MouseEvent`에 있다.
 */
function move(el: Element, x: number, y: number) {
  act(() => {
    el.dispatchEvent(new MouseEvent("pointermove", { clientX: x, clientY: y, bubbles: true }));
  });
}

/** 손이 움직였다고 인정받으려면 좌표가 다른 이벤트가 두 번 와야 한다 — 아래 첫 테스트가 그 이유다. */
function hover(el: Element) {
  move(el, 10, 10);
  move(el, 12, 14);
}

function press(el: Element) {
  act(() => {
    el.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
  });
}

describe("useSawWatch — 확인 4항목 판정", () => {
  it("처음에는 아무것도 확인하지 않은 상태다", () => {
    render(<Stock companyId={1} />);
    expect(saw()).toEqual(NOTHING);
  });

  it("차트 위에서 커서를 움직이면 차트만 켜진다", () => {
    render(<Stock companyId={1} />);
    hover(screen.getByTestId("chart"));
    expect(saw()).toEqual({ ...NOTHING, chart: true });
  });

  /**
   * 기간 탭은 플롯 밖(섹션 위 줄)에 있다. 스펙이 <b>"기간 탭 변경"</b>을 차트 확인 신호로
   * 인정하므로, 표시가 플롯이 아니라 섹션에 있어야 이 단언이 통과한다.
   */
  it("기간 탭을 눌러도 차트를 확인한 것으로 센다", () => {
    render(<Stock companyId={1} />);
    press(screen.getByTestId("range"));
    expect(saw()).toEqual({ ...NOTHING, chart: true });
  });

  /**
   * <b>겹침은 가장 가까운 표시가 이긴다.</b> 상위로 거슬러 올라가며 둘 다 켜면 거래량을 본
   * 사람이 차트도 본 것이 되어 두 항목이 늘 함께 움직인다 — 네 항목이 사실상 셋이 된다.
   */
  it("차트 안의 거래량을 만지면 거래량만 켜지고 차트는 꺼져 있다", () => {
    render(<Stock companyId={1} />);
    hover(screen.getByTestId("volume"));
    expect(saw()).toEqual({ ...NOTHING, volume: true });
  });

  /**
   * ⚠️ <b>이 파일에서 가장 중요한 단언이다.</b>
   *
   * 마우스를 가만히 둔 채 화면을 굴리면 커서 아래의 요소가 계속 바뀌고, 브라우저는 그때도
   * 포인터 이벤트를 낸다. 좌표를 보지 않으면 <b>손을 대지 않아도 지나간 영역이 전부 켜진다</b> —
   * 걷어낸 노출 판정과 같아진다. 좌표 비교를 지우면 여기가 빨개진다.
   */
  it("커서가 제자리면 켜지지 않는다 — 스크롤이 만든 이벤트다", () => {
    render(<Stock companyId={1} />);
    move(screen.getByTestId("chart"), 40, 40);
    move(screen.getByTestId("volume"), 40, 40);
    move(screen.getByTestId("news"), 40, 40);
    expect(saw()).toEqual(NOTHING);
  });

  /** 터치에는 호버가 없다. 스펙이 거래량에 "호버 또는 탭"을 함께 적어 둔 이유다. */
  it("탭은 좌표가 바뀌지 않아도 켠다", () => {
    render(<Stock companyId={1} />);
    press(screen.getByTestId("volume"));
    expect(saw()).toEqual({ ...NOTHING, volume: true });
  });

  /** 키보드 사용자 — `ChartCursor`가 포커스를 받으면 커서를 세운다. */
  it("포커스가 들어오면 켜진다", () => {
    render(<Stock companyId={1} />);
    act(() => {
      screen.getByTestId("range").dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    });
    expect(saw()).toEqual({ ...NOTHING, chart: true });
  });

  it("뉴스 목록의 제목을 누르면 뉴스가 켜진다", () => {
    render(<Stock companyId={1} />);
    press(screen.getByTestId("headline"));
    expect(saw()).toEqual({ ...NOTHING, news: true });
  });

  it("표시가 없는 자리를 만져도 아무것도 켜지지 않는다", () => {
    render(<Stock companyId={1} />);
    hover(screen.getByTestId("outside"));
    press(screen.getByTestId("outside"));
    expect(saw()).toEqual(NOTHING);
  });

  /**
   * 재무는 영역 판정에서 빠져 있다 — 기준이 "툴팁 <b>열람</b>"이라 지표 카드를 스친 것으로
   * 켜면 안 된다. `MetricStrip`이 열림 상태를 갖고 있으므로 거기서 알린다.
   */
  it("툴팁을 열면 재무가 켜진다", () => {
    render(<Stock companyId={1} />);
    act(() => screen.getByTestId("tooltip").click());
    expect(saw()).toEqual({ ...NOTHING, fin: true });
  });

  /**
   * 차트를 보고 스크롤을 내려 주문하면 차트는 이미 화면 밖이다. 그때 꺼지면 아무도 아무것도
   * 못 본 것이 된다.
   */
  it("한 번 켜지면 다른 곳을 만져도 꺼지지 않는다", () => {
    render(<Stock companyId={1} />);
    hover(screen.getByTestId("chart"));
    hover(screen.getByTestId("volume"));
    act(() => screen.getByTestId("tooltip").click());
    expect(saw()).toEqual({ news: false, chart: true, volume: true, fin: true });
  });

  /**
   * <b>"이번 방문"이 단위다.</b> 종목을 옮기면 처음부터 다시 센다 — 엔비디아에서 차트를 본
   * 것이 삼성전자 주문의 확인 항목이 되면 안 된다.
   */
  it("종목을 옮기면 처음부터 다시 센다", () => {
    const { rerender } = render(<Stock companyId={1} />);
    hover(screen.getByTestId("chart"));
    expect(saw()).toEqual({ ...NOTHING, chart: true });

    rerender(<Stock companyId={2} />);
    expect(saw()).toEqual(NOTHING);
  });
});
