import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { CountryTooltip } from "../CountryTooltip";

/**
 * 지구본 국가 호버 툴팁 (T029 · 005 FR-004).
 *
 * ⚠️ **2026-09-04 통합 전까지 테스트가 하나도 없었다.** 툴팁 표면을 `ui/Tooltip`으로 합치면서
 * 이 파일이 알약을 직접 조립하던 것을 걷어냈는데, 그때 조용히 아무것도 안 그리게 되어도
 * 알 방법이 없었다(포털 루트가 없으면 `null`을 돌려준다).
 */

beforeEach(() => {
  // 툴팁은 `#tooltip-root`로 포털한다(layout.tsx가 실제로 그린다). 없으면 아무것도 안 뜬다.
  document.body.innerHTML = '<div id="tooltip-root"></div>';
});

const root = () => document.getElementById("tooltip-root")!;

function renderTooltip(topicCount: number | null) {
  return render(
    <CountryTooltip code="kr" name="대한민국" topicCount={topicCount} clientX={120} clientY={80} />,
  );
}

/**
 * ★ **`0`과 `null`은 다른 말이다** (`screens.md §2-2`).
 *
 * `0`은 *"오늘 그 나라에 토픽이 없다"*이고 `null`은 *"조회에 실패해서 모른다"*다.
 * 모르는 값에 숫자를 쓰면 사용자가 "없다"로 읽는다 — 이 서비스에서 그건 거짓말이다.
 */
describe("CountryTooltip — 모르는 값에 숫자를 쓰지 않는다 (FR-004)", () => {
  it("건수가 있으면 그대로 쓴다", () => {
    renderTooltip(3);
    expect(root()).toHaveTextContent("대한민국");
    expect(root()).toHaveTextContent("토픽 3건");
  });

  it("★ 0건은 `토픽 0건`이다 — 토픽이 없다는 뜻이다", () => {
    renderTooltip(0);
    expect(root()).toHaveTextContent("토픽 0건");
  });

  it("★ 조회 실패는 `토픽 —`다 — 0으로 쓰지 않는다", () => {
    renderTooltip(null);
    expect(root()).toHaveTextContent("토픽 —");
    expect(root()).not.toHaveTextContent("0건");
  });
});

describe("CountryTooltip — 어디에 어떻게 그려지나", () => {
  it("커서 오른쪽 아래에 뷰포트 기준으로 붙는다", () => {
    renderTooltip(3);

    const panel = root().querySelector("[role=tooltip]") as HTMLElement;
    expect(panel.style.left).toBe("134px"); // 120 + 14
    expect(panel.style.top).toBe("94px"); // 80 + 14
    expect(panel.className).toContain("fixed");
  });

  /** 포인터를 가로채면 그 아래 지구본의 호버가 끊겨 툴팁이 깜빡인다(`screens.md §3`). */
  it("포인터를 가로채지 않는다", () => {
    renderTooltip(3);

    const panel = root().querySelector("[role=tooltip]") as HTMLElement;
    expect(panel.className).toContain("pointer-events-none");
  });

  /**
   * ★ 커서로만 닿는 것이라 스크린리더 사용자에게는 도달 경로가 없다. 같은 정보를
   * `CountryFallbackList`가 키보드로 준다 — `role="tooltip"`만 남기면 아무도 가리키지 않는
   * 고아 노드가 된다.
   */
  it("★ 보조 기술에서는 빠진다", () => {
    renderTooltip(3);

    expect(screen.queryByRole("tooltip")).toBeNull();
    expect(root().querySelector("[role=tooltip]")).toHaveAttribute("aria-hidden", "true");
  });
});
