import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { formatKrw } from "@/lib/format";
import { JudgementScene } from "../JudgementScene";
import { DEMO_BADGE } from "../copy";
import { DEMO_COSTS, DEMO_RESULT, DEMO_SAW_RATE_PCT } from "../demoScenario";

/**
 * 모의 투자 장면 (010 US4 · FR-009·010).
 *
 * ⚠️ **숫자의 출처를 지킨다.** 이 절의 값은 `demoScenario.ts`에 **미리 계산해 둔 상수**이고,
 * 그 근거는 `spec/plan.md §14`의 확정 요율이다(국내 위탁수수료 0.015%). 화면에서 요율을 곱하기
 * 시작하면 프런트에 비용 계산 경로가 하나 더 생기고(헌법 III), 요율이 바뀔 때 두 곳을 고쳐야
 * 한다. 그래서 **컴포넌트가 상수와 같은 값을 그리는지**를 단언한다 — 숫자를 컴포넌트에 직접
 * 타이핑하면 이 테스트가 빨개진다.
 *
 * ⚠️ **`예시` 표시는 지울 수 없다.** 지우면 지어낸 숫자가 실제 시세로 읽힌다.
 */

describe("JudgementScene", () => {
  it("★ 비용 내역이 예시 상수와 같은 값을 그린다 — 화면에서 요율을 곱하지 않는다", async () => {
    render(<JudgementScene />);

    // 주문금액 · 위탁수수료 · 총 출금액 · 주문 후 현금 넷을 모두 본다.
    for (const amount of [
      DEMO_COSTS.amountKrw,
      DEMO_COSTS.feeKrw,
      DEMO_COSTS.settleKrw,
      DEMO_COSTS.cashAfterKrw,
    ]) {
      expect(await screen.findByText(formatKrw(amount))).toBeInTheDocument();
    }
  });

  it("★ 매수에는 세금 줄이 없다 — 증권거래세는 매도에만 붙는다 (`plan.md §14`)", () => {
    render(<JudgementScene />);

    expect(screen.queryByText("증권거래세")).toBeNull();
    expect(screen.queryByText("SEC 수수료")).toBeNull();
  });

  it("★ 예시 표시가 있다 — 지우면 지어낸 숫자가 실제 시세로 읽힌다", () => {
    render(<JudgementScene />);

    // 주문 확인과 하루 뒤, 둘 다 갖는다.
    expect(screen.getAllByText(DEMO_BADGE).length).toBeGreaterThanOrEqual(2);
  });

  it("확인율은 상수와 같고 방향 색을 쓰지 않는다 — 오른 값이 아니라 그냥 값이다", async () => {
    render(<JudgementScene />);

    const rate = await waitFor(() => screen.getByText(`${DEMO_SAW_RATE_PCT}%`));
    expect(rate.className).toContain("text-ink");
    expect(rate.className).not.toContain("neon-emerald");
    expect(rate.className).not.toContain("neon-pink");
  });

  it("하루 뒤 결과가 예시 상수와 같다", async () => {
    render(<JudgementScene />);

    expect(await screen.findByText(formatKrw(DEMO_RESULT.closeKrw))).toBeInTheDocument();
    expect(await screen.findByText(formatKrw(DEMO_RESULT.valueKrw))).toBeInTheDocument();
  });

  it("네 항목 전부가 자리를 지킨다 — 확인하지 않은 항목도 이름이 남는다", () => {
    render(<JudgementScene />);

    for (const label of ["뉴스", "차트", "거래량", "재무"]) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
  });
});
