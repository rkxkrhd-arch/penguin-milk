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
 * 그 이름표를 지우면 스크린리더에 "링크"만 여섯 개 읽힌다. 이름표는 눈에서만 숨기고
 * (`opacity-0`) 접근성 트리에는 남겨야 한다 — `hidden`으로 바꾸면 이름이 함께 사라진다.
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
     *
     * **공백은 세지 않는다**(2026-09-10 — `투자 습관 교정`). 폭을 정하는 것은 글자이고, 공백은
     * `text-sm`에서 한글 한 글자의 4분의 1이다. 다만 공백도 둘을 넘기면 반 글자가 되므로 함께 본다.
     */
    for (const page of LANDING_PAGES) {
      expect(page.label.replace(/\s/g, "").length).toBeLessThanOrEqual(6);
      expect(page.label.length - page.label.replace(/\s/g, "").length).toBeLessThanOrEqual(2);
    }
  });

  it("★ 이름표는 늘 떠 있지 않는다 — 지금 칸도 호버·포커스에서만 보인다 (2026-09-10 오너 요청 ㉓)", () => {
    /*
     * 종전에는 지금 칸의 이름표만 `opacity-100`으로 상시 노출했다. 지구본 위에 상자 하나가
     * 계속 얹혀 있었고, 어디쯤 왔는지는 점의 크기·색과 `aria-current`가 이미 알린다(FR-017).
     * 첫 칸이 현재인 상태에서 도는 반복문이므로 그 분기가 돌아오면 여기가 빨개진다.
     */
    render(<LandingIndicator />);

    for (const page of LANDING_PAGES) {
      const label = screen.getByText(page.label);
      expect(label.className).toContain("opacity-0");
      expect(label.className).toContain("group-hover:opacity-100");
      // 눈에서만 숨긴다 — `hidden`이면 링크의 접근 가능한 이름까지 사라진다.
      expect(label.className.split(/\s+/)).not.toContain("hidden");
    }
  });

  it("★ 나라는 점 하나다 — 다섯이면 점 절반이 같은 종류가 된다 (2026-09-09 오너 요청)", () => {
    /*
     * 2026-09-09까지 나라가 다섯 칸이었다. 열 개의 점 중 다섯이 나라였으므로 **어디쯤 왔는지가
     * 아니라 나라 목록**이 되어 있었고, 다음 이야기로 가려면 다섯 번을 내려야 했다. 나라를
     * 바꾸는 일은 이제 그 칸 안의 목록이 받는다(`CountryTour`).
     */
    const countryPages = LANDING_PAGES.filter((p) => p.id.startsWith("landing-country"));
    expect(countryPages).toHaveLength(1);
    expect(LANDING_PAGES).toHaveLength(6);
  });
});
