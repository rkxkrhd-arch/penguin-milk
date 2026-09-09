import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { LandingIndicator } from "../LandingIndicator";
import { LANDING_PAGES } from "../landingPages";

/**
 * 어디쯤 왔는지 알려 주는 인디케이터 (010 FR-017).
 *
 * ⚠️ **점이 아니라 링크여야 한다.** 점만 그려 두면 어디쯤 왔는지는 알 수 있어도 그 칸으로 갈
 * 수는 없고, 키보드 사용자에게는 아무것도 아니다. 그래서 `role="link"`로 찾는다 — `div`로
 * 바뀌면 이 테스트가 먼저 빨개진다.
 *
 * ⚠️ **이름이 없으면 링크가 아니다.** 점은 `aria-hidden`이므로 이름은 옆의 이름표가 만든다.
 * 그 이름표를 지우면 스크린리더에 "링크"만 아홉 개 읽힌다.
 */

describe("LandingIndicator", () => {
  it("★ 칸마다 링크가 하나씩 있고 이름이 그 칸의 이름이다", () => {
    render(<LandingIndicator />);

    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(LANDING_PAGES.length);

    for (const page of LANDING_PAGES) {
      expect(screen.getByRole("link", { name: page.label })).toHaveAttribute(
        "href",
        `#${page.id}`,
      );
    }
  });

  it("★ 지금 칸을 `aria-current`로도 알린다 — 강조가 색과 크기에만 실리면 안 된다", () => {
    render(<LandingIndicator />);

    // 관찰 대상이 없는 상태에서는 첫 칸이 현재다(스텁이 요소를 찾지 못한다).
    const current = screen.getAllByRole("link").filter((l) => l.getAttribute("aria-current"));
    expect(current).toHaveLength(1);
    expect(current[0]).toHaveAccessibleName(LANDING_PAGES[0].label);
  });

  it("★ 라벨이 짧다 — 가장 긴 라벨이 칸의 오른쪽에 비워야 하는 폭을 정한다", () => {
    /*
     * 이름표는 화면 오른쪽에서 왼쪽으로 뻗는다. 길어지면 칸의 내용을 덮으므로
     * `StickySection`과 `CountryTour`가 비워 둔 폭(`lg:pr-40`)을 넘지 않아야 한다.
     * 인디케이터는 위치를 알리는 표시이고 칸을 요약하는 자리가 아니다.
     */
    for (const page of LANDING_PAGES) {
      expect(page.label.length).toBeLessThanOrEqual(6);
    }
  });

  it("나라가 다섯 칸을 차지한다 — 한 칸에 모으면 스크롤이 지구본을 돌릴 여지가 없다", () => {
    const countryPages = LANDING_PAGES.filter((p) => p.id.startsWith("landing-country-"));
    expect(countryPages).toHaveLength(5);
  });
});
