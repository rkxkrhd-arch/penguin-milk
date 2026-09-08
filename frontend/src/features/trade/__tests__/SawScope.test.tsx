import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

/** 판정을 눈에 보이는 값으로 바꾼다 — 사슬만 보고 판정 자체는 보지 않는다. */
const WATCHED = { news: true, chart: false, volume: true, fin: false };
vi.mock("@/lib/useSawWatch", () => ({
  useSawWatch: () => ({ saw: WATCHED, report: () => {} }),
}));

import { SawScope, useSawValue } from "../SawScope";

function Probe() {
  return <span data-testid="probe">{JSON.stringify(useSawValue())}</span>;
}

/**
 * 확인 4항목이 판정하는 곳에서 쓰는 곳까지 닿는가 (003 FR-007 · S15P21E103-177).
 *
 * <p><b>이 테스트가 있는 이유는 실제로 끊겨 있었기 때문이다.</b> `OrderPanel`은 `saw`를 받아
 * 서버로 보내는데 넘겨주는 곳이 없어서 네 항목이 언제나 `false`였다. 그래서 모든 주문의
 * 확인율이 0%였고, 자산이 같을 때 순위를 가르는 `RankingOrder`의 2순위 비교가 무력했다.
 *
 * <p><b>렌더 결과가 아니라 값이 도착했는지를 단언한다</b>(`AGENTS.md §9`). "체크리스트가
 * 보인다"로 쓰면 네 항목이 전부 꺼진 채로도 통과한다 — 끊긴 상태가 정확히 그 모습이었다.
 */
describe("SawScope — 확인 4항목 전달", () => {
  it("판정한 값이 안쪽까지 그대로 닿는다", async () => {
    render(
      <SawScope companyId={1}>
        <Probe />
      </SawScope>,
    );
    await waitFor(() =>
      expect(screen.getByTestId("probe")).toHaveTextContent(JSON.stringify(WATCHED)),
    );
  });

  /**
   * 범위 밖에서는 던지지 않고 <b>아무것도 보지 않은 값</b>을 준다.
   *
   * <p>주문 패널이 종목 상세 밖에 서게 되어도 화면이 죽으면 안 되고, 그 자리에 판정할 요소가
   * 없는 것은 사실이기도 하다. 여기서 던지게 바꾸면 이 단언이 빨개진다.
   */
  it("범위 밖에서는 네 항목이 전부 꺼진 값이 온다", () => {
    render(<Probe />);
    expect(screen.getByTestId("probe")).toHaveTextContent(
      JSON.stringify({ news: false, chart: false, volume: false, fin: false }),
    );
  });
});
