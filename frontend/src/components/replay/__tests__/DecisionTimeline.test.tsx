import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { DecisionTimeline, SAW_BUT_DID_NOT_TRADE } from "../DecisionTimeline";
import { SCORECARD } from "./fixtures";

/** 주차별 판단 이력 (009 S83 · FR-047) — 열람과 매매의 차집합이 문장 하나로 보인다. */
describe("DecisionTimeline", () => {
  it("토픽을 보고도 매매하지 않은 주차에 그 문장을 적는다", () => {
    render(<DecisionTimeline timeline={SCORECARD.timeline} />);

    const week3 = screen.getByRole("heading", { name: /3주차/ }).closest("li")!;
    expect(within(week3).getByText("WHO, 코로나19 팬데믹 선언")).toBeInTheDocument();
    expect(within(week3).getByText(SAW_BUT_DID_NOT_TRADE)).toBeInTheDocument();
    expect(SAW_BUT_DID_NOT_TRADE).toBe("이 주에는 토픽을 보고도 매매하지 않았습니다");
  });

  it("매매가 있는 주차는 주문을 나열하고 그 문장을 적지 않는다", () => {
    render(<DecisionTimeline timeline={SCORECARD.timeline} />);

    const week4 = screen.getByRole("heading", { name: /4주차/ }).closest("li")!;
    expect(within(week4).getByText("매도")).toBeInTheDocument();
    expect(within(week4).getByText("Apple")).toBeInTheDocument();
    expect(within(week4).getByText("10주 × $229.24")).toBeInTheDocument();
    expect(within(week4).getByText("₩2,800,000")).toBeInTheDocument();
    expect(within(week4).queryByText(SAW_BUT_DID_NOT_TRADE)).toBeNull();
  });

  it("아무것도 없는 주차와 빈 이력을 각각 말한다", () => {
    render(
      <DecisionTimeline
        timeline={[{ weekNo: 1, weekEndOn: "2020-02-07", viewedTopics: [], orders: [], sawButDidNotTrade: false }]}
      />,
    );
    expect(screen.getByText("열어 본 토픽도 매매도 없습니다")).toBeInTheDocument();

    render(<DecisionTimeline timeline={[]} />);
    expect(screen.getByText("진행한 주차가 없습니다")).toBeInTheDocument();
  });
});
