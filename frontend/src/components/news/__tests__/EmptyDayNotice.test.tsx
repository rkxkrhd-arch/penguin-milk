import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { NewsGlobe } from "@/api/news";
import { EmptyDayNotice } from "../EmptyDayNotice";

/**
 * 오늘 볼 것이 없을 때의 안내 (005 FR-026).
 *
 * <p>2026-09-15에 지구본 위 요약 줄에서 이 한 줄만 남았다(오너 요청 — 같은 집계를 우측 카드가
 * 이미 말하고 있었다). 숫자는 갔지만 <b>안내는 남아야 한다</b>는 것이 이 파일이 지키는 것이다.
 */
function globe(counts: (number | null)[], industries: { industry: string; count: number }[] = []): NewsGlobe {
  const codes = ["kr", "us", "cn", "jp", "de"] as const;
  return {
    date: "2026-08-31",
    countries: codes.map((code, i) => ({
      code,
      name: code,
      viewOnly: false,
      topicCount: counts[i] ?? 0,
    })),
    industries,
  } as NewsGlobe;
}

describe("EmptyDayNotice — 오늘 볼 것이 없을 때만 선다", () => {
  const TEXT = "국가를 선택해 그곳의 업종 뉴스를 확인하세요";

  /**
   * ★ 집계가 0이면 우측 카드도 그릴 것이 없어 통째로 조용해진다. 그때 화면에 아무 말도 없으면
   * **고장과 구분되지 않는다** — 이 줄이 남은 이유가 그것이다.
   */
  it("★ 다섯 나라가 모두 0건이면 안내가 선다", () => {
    render(<EmptyDayNotice globe={globe([0, 0, 0, 0, 0])} />);

    expect(screen.getByText(TEXT)).toBeInTheDocument();
  });

  /** 조회에 실패한 나라(`null`)도 0으로 센다 — 둘 다 "지금 볼 것이 없다"는 상태다. */
  it("조회 실패도 0으로 센다", () => {
    render(<EmptyDayNotice globe={globe([null, null, null, null, null])} />);

    expect(screen.getByText(TEXT)).toBeInTheDocument();
  });

  /**
   * ★ **한 건이라도 있으면 사라진다.** 오늘 볼 것이 있는 날에 이 자리가 남아 있으면 지구본
   * 위에 빈 말이 하나 떠 있는 셈이 된다.
   */
  it("★ 한 건이라도 있으면 아무것도 그리지 않는다 — 표면까지 함께 사라진다", () => {
    const { container } = render(<EmptyDayNotice globe={globe([0, 1, 0, 0, 0])} />);

    expect(container).toBeEmptyDOMElement();
  });

  /**
   * ★ **세는 규칙은 지구본과 같아야 한다** (FR-022 · `S15P21E103-215`).
   *
   * <p>`industries[].count`는 <b>접지 않은</b> 원래 토픽 수이고 나라별 `topicCount`는
   * <b>업종당 1건으로 접은</b> 수다. 둘을 섞으면 화면이 나라별 합의 두세 배를 세게 되어,
   * 지구본에서 나라를 하나씩 눌러 더한 사용자에게는 숫자가 새어 나간 것으로 보인다.
   *
   * <p>여기서 그것이 드러나는 자리는 <b>안내를 띄울지 말지</b>다. 업종 쪽을 더하면 나라별
   * 합이 0인 날에도 "볼 것이 있다"로 잘못 읽어 안내가 사라진다.
   *
   * <p>이 단언은 2026-09-15에 세 번 자리를 옮겼다: 지구본 위 요약 줄 → 글로벌 집계 카드 →
   * 여기. 앞의 둘은 오너 요청으로 화면에서 사라졌고, 규칙을 지키는 자리는 남아야 한다.
   */
  it("★ 나라별 토픽 수로 센다 — 업종별 건수를 더하지 않는다", () => {
    // 나라별 합은 0이고 업종별 합은 12다. 업종 쪽을 더하면 안내가 사라진다.
    render(<EmptyDayNotice globe={globe([0, 0, 0, 0, 0], [{ industry: "semiconductor", count: 12 }])} />);

    expect(screen.getByText(TEXT)).toBeInTheDocument();
  });
});
