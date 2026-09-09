import { render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { HeroGlobeSink } from "../HeroGlobeSink";
import { LANDING_PAGES } from "../landingPages";
import { useGlobeStore } from "@/lib/globe/store";

/**
 * 첫 칸이 지구본을 아래로 내린다 (010 FR-003a).
 *
 * ⚠️ **이 컴포넌트만 따로 세워서 본다.** 랜딩 전체를 렌더하면 `LandingGlobeStage`가 떠날 때
 * `leaveStage()`를 부르고 그것도 `globeSunken`을 비우므로, <b>이 컴포넌트가 정리를 안 해도
 * 화면 단위 테스트는 통과한다.</b> 실제로 정리를 지워 보고 확인했다 — 겹이 둘인 것은 의도지만,
 * 각자 자기 몫을 하는지는 각자 봐야 한다.
 *
 * ⚠️ **관찰자를 여기서 갈아 끼운다.** `vitest.setup.ts`의 스텁은 <b>항상 "보인다"</b>를
 * 돌려주므로 그것으로는 <b>화면을 벗어나면 올라오는지</b>를 볼 수 없다. 첫 칸을 지나 나라 칸으로
 * 넘어가는 순간이 이 화면의 핵심이라 그 전이를 직접 몰아 본다.
 */

interface Observed {
  target: Element;
  options?: IntersectionObserverInit;
  fire(isIntersecting: boolean): void;
  disconnected: boolean;
}

const observed: Observed[] = [];
let original: typeof IntersectionObserver;

beforeEach(() => {
  observed.length = 0;
  original = globalThis.IntersectionObserver;

  class Controllable implements IntersectionObserver {
    readonly root = null;
    readonly rootMargin = "";
    readonly thresholds: readonly number[] = [];

    constructor(
      private readonly callback: IntersectionObserverCallback,
      private readonly options?: IntersectionObserverInit,
    ) {}

    observe(target: Element): void {
      observed.push({
        target,
        options: this.options,
        disconnected: false,
        fire: (isIntersecting: boolean) =>
          this.callback(
            [{ target, isIntersecting, intersectionRatio: isIntersecting ? 1 : 0 } as IntersectionObserverEntry],
            this,
          ),
      });
    }

    unobserve(): void {}
    disconnect(): void {
      for (const entry of observed) entry.disconnected = true;
    }
    takeRecords(): IntersectionObserverEntry[] {
      return [];
    }
  }

  globalThis.IntersectionObserver = Controllable as unknown as typeof IntersectionObserver;
  useGlobeStore.getState().leaveStage();
});

afterEach(() => {
  globalThis.IntersectionObserver = original;
  useGlobeStore.getState().leaveStage();
  // ⚠️ `cleanup()`은 렌더 컨테이너만 걷는다. 직접 붙인 상자는 다음 테스트까지 살아남아
  // "칸이 없을 때"를 볼 수 없게 만든다 — 실제로 그 테스트가 먼저 걸렸다.
  document.getElementById(LANDING_PAGES[0].id)?.remove();
});

/** 히어로 칸을 대신하는 상자. id는 칸 목록의 첫 항목이 정한다. */
function renderWithHero() {
  const hero = document.createElement("div");
  hero.id = LANDING_PAGES[0].id;
  document.body.appendChild(hero);
  const result = render(<HeroGlobeSink />);
  return { ...result, hero };
}

describe("HeroGlobeSink (010 FR-003a)", () => {
  it("아무것도 그리지 않는다 — 훅 하나를 위한 컴포넌트다", () => {
    const { container } = renderWithHero();

    expect(container.firstChild).toBeNull();
  });

  it("★ 첫 칸이 보이면 가라앉고, 벗어나면 올라온다", () => {
    renderWithHero();

    expect(observed).toHaveLength(1);
    expect(observed[0].target.id).toBe(LANDING_PAGES[0].id);

    observed[0].fire(true);
    expect(useGlobeStore.getState().globeSunken).toBe(true);

    // 나라 칸으로 넘어가는 순간이다 — 지구본이 제자리로 올라와 주어가 된다.
    observed[0].fire(false);
    expect(useGlobeStore.getState().globeSunken).toBe(false);
  });

  it("★ 떠날 때 반드시 되돌린다 — 남기면 다음 화면들의 지구본이 아래에 잠긴 채로 굳는다", () => {
    const { unmount } = renderWithHero();

    observed[0].fire(true);
    expect(useGlobeStore.getState().globeSunken).toBe(true);

    unmount();

    expect(useGlobeStore.getState().globeSunken).toBe(false);
    expect(observed[0].disconnected).toBe(true);
  });

  it("절반을 넘게 보일 때만 가라앉는다 — 칸 경계에서 지구본이 떨리지 않는다", () => {
    renderWithHero();

    expect(observed[0].options?.threshold).toBe(0.5);
  });

  it("칸이 없으면 아무것도 관찰하지 않는다 — id는 칸 목록이 정한다", () => {
    render(<HeroGlobeSink />);

    expect(observed).toHaveLength(0);
    expect(useGlobeStore.getState().globeSunken).toBe(false);
  });
});
