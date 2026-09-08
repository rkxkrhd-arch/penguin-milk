import { afterEach, describe, expect, it } from "vitest";
import { destroyGlobeEngine, initGlobeEngine } from "../engine";

/**
 * 배경 슬롯의 층 순서 (005 FR-036 · `screens.md §2-8` ②).
 *
 * **별이 지구본 앞으로 나오면 깊이가 반대로 읽힌다.** 2026-09-04 이전에 실제로 그랬고, 그것이
 * 지구본을 원판처럼 보이게 하는 원인 중 하나였다. 그때는 별이 CSS 유틸이라 뉴스 페이지의
 * 콘텐츠 상자(z-20)에 얹혀 있었다.
 *
 * ⚠️ **이 규칙은 화면을 봐야만 알 수 있는 종류다.** 순서가 뒤집혀도 콘솔은 조용하고 두 캔버스는
 * 그대로 그려진다. 그래서 여기서 단언한다.
 */

function mountSlot(): HTMLElement {
  const slot = document.createElement("div");
  slot.id = "globe-backdrop";
  document.body.appendChild(slot);
  return slot;
}

describe("배경 슬롯", () => {
  afterEach(() => {
    destroyGlobeEngine();
    document.body.innerHTML = "";
  });

  it("캔버스 둘을 붙이고 지구본이 나중이다", () => {
    const slot = mountSlot();
    initGlobeEngine();

    const canvases = [...slot.querySelectorAll("canvas")];
    expect(canvases).toHaveLength(2);
    // 별은 장식이라 보조 기술에 아무것도 알리지 않고, 지구본만 이름을 갖는다(AGENTS.md §6).
    expect(canvases[0]?.getAttribute("aria-hidden")).toBe("true");
    expect(canvases[1]?.getAttribute("role")).toBe("img");
  });

  it("둘 다 위치가 지정되어 있다 — 한쪽만 그러면 그 쪽이 항상 위로 올라온다", () => {
    const slot = mountSlot();
    initGlobeEngine();

    for (const canvas of slot.querySelectorAll("canvas")) {
      expect((canvas as HTMLCanvasElement).style.position).toBe("absolute");
      // 배경은 클릭 대상이 아니다(`screens.md §3`). 조작은 `GlobeStage`의 투명한 판이 받는다.
      expect((canvas as HTMLCanvasElement).style.pointerEvents).toBe("none");
    }
  });

  it("별에는 흐림을 걸지 않는다 — 1px 점은 `blur(5px)`에 통째로 사라진다", () => {
    const slot = mountSlot();
    initGlobeEngine();

    const [stars, globe] = [...slot.querySelectorAll("canvas")] as HTMLCanvasElement[];
    expect(stars?.style.filter).toBe("none");
    expect(globe?.style.filter).toBe("blur(5px)");
  });

  it("정리하면 둘 다 걷힌다", () => {
    const slot = mountSlot();
    initGlobeEngine();
    expect(slot.querySelectorAll("canvas")).toHaveLength(2);

    destroyGlobeEngine();
    expect(slot.querySelectorAll("canvas")).toHaveLength(0);
  });
});
