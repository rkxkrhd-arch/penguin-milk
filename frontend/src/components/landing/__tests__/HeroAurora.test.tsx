import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { HeroAurora } from "../HeroAurora";

/**
 * 히어로의 오로라 층 (2026-09-09 오너 요청 · 010 FR-014).
 *
 * <p><b>jsdom에는 WebGL2가 없다.</b> 그래서 이 스위트가 보는 것은 <b>그릴 수 없는 환경에서
 * 어떻게 되는가</b>이고, 그것이 마침 이 컴포넌트에서 가장 중요한 성질이다 — 오로라는 없어도
 * 되는 층이므로, 못 그리면 <b>아무것도 그리지 않아야 한다.</b>
 *
 * <p><b>밤하늘은 여기서 보지 않는다.</b> 그것은 칸 전체의 배경이고 `LandingHero`가 갖는다
 * (`LandingPage.test.tsx`가 그 자리에서 단언한다) — 오로라가 없어도 하늘은 남아야 하므로
 * 둘을 갈라 둔 것이 이 구조의 요점이다.
 *
 * <p><b>그림 자체는 단언하지 않는다.</b> 셰이더가 무엇을 그리는지는 픽셀을 봐야 알 수 있고
 * 그것은 눈으로 본다(`AGENTS.md §9` — 실제로 일어난 일만 단언한다). 여기서 잡을 수 있는 것은
 * <b>층이 화면과 낭독을 방해하지 않는다</b>는 계약뿐이다.
 */
describe("HeroAurora", () => {
  it("WebGL2가 없으면 오로라를 켜지 않는다", () => {
    const { container } = render(<HeroAurora />);

    /*
     * `data-ready`는 캔버스가 실제로 붙었을 때만 켜지고, 그 표시가 없으면 CSS가 이 상자를
     * `opacity-0`으로 남긴다. **폴백 그림을 두지 않는 것이 의도다** — 이 표시가 없는데도
     * 무언가 보이면 그것은 오로라가 아니라 정체를 알 수 없는 사각형이다.
     */
    expect(container.querySelector("[data-ready]")).toBeNull();
    expect(container.querySelector("canvas")).toBeNull();
  });

  it("클릭도 낭독도 가져가지 않는다", () => {
    const { container } = render(<HeroAurora />);
    const layer = container.firstElementChild as HTMLElement;

    // 화면을 덮는 상자는 그 아래의 링크·텍스트 선택을 막지 않는다(`AGENTS.md §7`).
    expect(layer.className).toContain("pointer-events-none");
    expect(layer).toHaveAttribute("aria-hidden");
  });
});
