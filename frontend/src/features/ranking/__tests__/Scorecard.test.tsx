import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Scorecard } from "../Scorecard";
import { MyOrdersList } from "../MyOrdersList";

/**
 * 성적표와 주문 목록 (FR-019·020·022).
 *
 * <p>여기서 지키는 것은 <b>"없음"과 "0"의 구분</b>이다 — 확인율 `null`은 `—`, 채점 대기는
 * `0.00%`가 아니라 `채점 대기`다. 둘을 0으로 쓰면 아직 모르는 것과 나쁜 것이 같아 보인다.
 */

function scorecard(over: Record<string, unknown> = {}) {
  return {
    cumulativeReturnPct: 2.4,
    checkRatePct: 66.67,
    mddPct: 6.67,
    contributions: [
      { company: company(1, "삼성전자"), pctPoints: 3.72 },
      { company: company(2, "현대차"), pctPoints: -1.2 },
    ],
    ...over,
  };
}

function company(id: number, name: string) {
  return { id, market: "KR", code: String(id).padStart(6, "0"), name, industry: "semiconductor", currency: "KRW" };
}

function order(over: Record<string, unknown> = {}) {
  return {
    orderId: 1,
    executedAt: "2026-09-02T02:00:00Z",
    company: company(1, "삼성전자"),
    side: "buy",
    qty: 20,
    priceLocal: 71000,
    saw: { news: true, chart: false, volume: true, fin: false },
    t1: { status: "pending", closeLocal: null, returnPct: null },
    ...over,
  };
}

describe("Scorecard", () => {
  it("누적 수익률·확인율·MDD와 기여도를 그린다", () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    render(<Scorecard scorecard={scorecard() as any} />);

    expect(screen.getByText("+2.40%")).toBeInTheDocument();
    expect(screen.getByText("66.67%")).toBeInTheDocument();
    expect(screen.getByText("-6.67%")).toBeInTheDocument();   // MDD는 손실이라 부호를 붙인다
    expect(screen.getByText("+3.72%p")).toBeInTheDocument();
    expect(screen.getByText("-1.20%p")).toBeInTheDocument();
  });

  it("각주를 항상 남긴다 — 기여도 합이 총 손익과 다른 이유를 밝힌다", () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    render(<Scorecard scorecard={scorecard() as any} />);

    expect(screen.getByText(/기여도 합과 총 손익은 매매 비용만큼 다릅니다/)).toBeInTheDocument();
  });

  it("확인율이 null이면 — 를 쓴다 (주문 0건은 0%가 아니다)", () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    render(<Scorecard scorecard={scorecard({ checkRatePct: null }) as any} />);

    expect(screen.getByText("—")).toBeInTheDocument();
  });

  it("MDD가 0이면 -0.00%가 아니라 — 다 — 낙폭을 말할 수 없는 상태다", () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    render(<Scorecard scorecard={scorecard({ mddPct: 0 }) as any} />);

    expect(screen.queryByText("-0.00%")).toBeNull();
    expect(screen.getByText("—")).toBeInTheDocument();
  });

  it("기여도가 없으면 그 절과 각주를 그리지 않는다", () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    render(<Scorecard scorecard={scorecard({ contributions: [] }) as any} />);

    expect(screen.queryByText("종목별 기여도")).toBeNull();
    expect(screen.queryByText(/매매 비용만큼/)).toBeNull();
  });
});

describe("MyOrdersList", () => {
  it("확인 항목 4개를 이름과 함께 그린다 — 무엇을 보고 샀는지가 주문 옆에 남는다", () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    render(<MyOrdersList orders={[order()] as any} hasMore={false} onMore={() => {}} />);

    for (const label of ["뉴스", "차트", "거래량", "재무"]) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
    expect(screen.getByText("삼성전자")).toBeInTheDocument();
    expect(screen.getByText("매수")).toBeInTheDocument();
  });

  it("미채점은 채점 대기다 — 0.00%로 쓰지 않는다", () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    render(<MyOrdersList orders={[order()] as any} hasMore={false} onMore={() => {}} />);

    expect(screen.getByText("채점 대기")).toBeInTheDocument();
    expect(screen.queryByText("0.00%")).toBeNull();
  });

  it("채점된 주문은 성과율을 부호와 함께 쓴다", () => {
    const scored = order({ t1: { status: "scored", closeLocal: 72420, returnPct: 2 } });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    render(<MyOrdersList orders={[scored] as any} hasMore={false} onMore={() => {}} />);

    expect(screen.getByText("+2.00%")).toBeInTheDocument();
    expect(screen.queryByText("채점 대기")).toBeNull();
  });

  it("hasMore일 때만 더 보기가 있고, 누르면 콜백이 불린다", async () => {
    const userEvent = (await import("@testing-library/user-event")).default;
    let called = 0;

    const { unmount } = render(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      <MyOrdersList orders={[order()] as any} hasMore onMore={() => { called += 1; }} />,
    );
    await userEvent.click(screen.getByRole("button", { name: "더 보기" }));
    expect(called).toBe(1);
    unmount();

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    render(<MyOrdersList orders={[order()] as any} hasMore={false} onMore={() => {}} />);
    expect(screen.queryByRole("button", { name: "더 보기" })).toBeNull();
  });

  it("주문이 없으면 안내 문구를 쓴다 — 빈 표를 그리지 않는다", () => {
    render(<MyOrdersList orders={[]} hasMore={false} onMore={() => {}} />);

    expect(screen.getByText("아직 주문이 없어요")).toBeInTheDocument();
  });
});

/**
 * 주문 펼침 (FR-024).
 *
 * <p>체크리스트가 "몇 개를 봤나"라면 펼침은 <b>"무엇을 봤나"</b>다. 여기서 지키는 것은 세 가지
 * 상태가 서로 섞이지 않는 것이다 — <b>기록이 없는 주문</b>(003 FR-007 이전)과 <b>훑기만 한
 * 주문</b>(스크롤)과 <b>기사를 연 주문</b>은 각각 다른 사실이고, 뭉개면 열지 않은 기사가 읽은
 * 것이 된다.
 */
describe("MyOrdersList — 펼침", () => {
  async function expand() {
    const userEvent = (await import("@testing-library/user-event")).default;
    await userEvent.click(screen.getByRole("button", { name: /무엇을 보고 샀나/ }));
  }

  function show(over: Record<string, unknown>) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    render(<MyOrdersList orders={[order(over)] as any} hasMore={false} onMore={() => {}} />);
  }

  it("기본은 접혀 있다 — 목록은 더 보기로 자라므로 다 펼쳐 두면 훑을 수 없다", () => {
    show({ sawNewsTopics: [{ id: 33, title: "중국 정부 수입 급등", date: "2026-09-02" }] });

    expect(screen.queryByText("중국 정부 수입 급등")).toBeNull();
    expect(screen.getByRole("button", { name: /무엇을 보고 샀나/ })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
  });

  it("펼치면 연 토픽의 제목이 그 레포트로 가는 링크가 된다", async () => {
    show({ sawNewsTopics: [{ id: 33, title: "중국 정부 수입 급등", date: "2026-09-02" }] });
    await expand();

    expect(screen.getByRole("link", { name: /중국 정부 수입 급등/ })).toHaveAttribute(
      "href",
      "/topics/33",
    );
  });

  /** 제목은 LLM 요약 생성 전이면 비어 있다 — `topicTitle`이 날짜로 대체한다. */
  it("제목이 없는 토픽은 날짜로 대신 적는다", async () => {
    show({ sawNewsTopics: [{ id: 7, title: null, date: "2026-09-02" }] });
    await expand();

    expect(screen.getByRole("link", { name: /9\/2 토픽/ })).toBeInTheDocument();
  });

  /**
   * ⚠️ <b>이 파일에서 가장 중요한 단언이다.</b> 스펙이 목록 스크롤도 `뉴스` 확인으로 인정하지만
   * (003 Assumptions) 그것은 "훑었다"이지 "읽었다"가 아니다. 여기에 그 종목의 토픽을 대신
   * 채우면 열지 않은 기사가 읽은 것이 된다.
   */
  it("뉴스는 켜졌는데 연 토픽이 없으면 훑었다고 적는다 — 기사를 대신 채우지 않는다", async () => {
    show({ saw: { news: true, chart: true, volume: false, fin: false }, sawNewsTopics: [] });
    await expand();

    expect(screen.getByText("목록을 훑었습니다 · 기사는 열지 않았습니다")).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("안 본 항목도 문장으로 남는다 — 빠진 자리는 세어 봐야 알고 문장은 읽힌다", async () => {
    show({ saw: { news: false, chart: true, volume: false, fin: false }, sawNewsTopics: [] });
    await expand();

    expect(screen.getByText("뉴스를 보지 않았습니다")).toBeInTheDocument();
    expect(screen.getByText("차트를 확인했습니다")).toBeInTheDocument();
    expect(screen.getByText("거래량을 보지 않았습니다")).toBeInTheDocument();
    expect(screen.getByText("지표를 열어 보지 않았습니다")).toBeInTheDocument();
  });

  it("넷 다 꺼진 주문은 한 줄이다 — 비어 있음 자체가 이 화면이 하려는 말이다", async () => {
    show({ saw: { news: false, chart: false, volume: false, fin: false }, sawNewsTopics: [] });
    await expand();

    expect(screen.getByText("아무것도 확인하지 않고 주문했습니다")).toBeInTheDocument();
    expect(screen.queryByText("차트를 보지 않았습니다")).toBeNull();
  });

  /**
   * `null`은 기록할 방법이 없던 주문이다. 빈 배열(열지 않았다)과 달라서 네 줄을 그리면
   * <b>모르는 것을 "보지 않았다"로 단언하게 된다.</b>
   */
  it("기록 이전 주문은 네 줄을 그리지 않는다", async () => {
    show({ saw: { news: true, chart: true, volume: true, fin: true }, sawNewsTopics: null });
    await expand();

    expect(screen.getByText("기록 이전 주문입니다")).toBeInTheDocument();
    expect(screen.queryByText("차트를 확인했습니다")).toBeNull();
  });

  it("다시 누르면 접힌다", async () => {
    const userEvent = (await import("@testing-library/user-event")).default;
    show({ sawNewsTopics: [{ id: 33, title: "중국 정부 수입 급등", date: "2026-09-02" }] });

    await expand();
    expect(screen.getByRole("link", { name: /중국 정부 수입 급등/ })).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: /접기/ }));
    expect(screen.queryByRole("link", { name: /중국 정부 수입 급등/ })).toBeNull();
  });
});
