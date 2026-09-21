import { afterEach, describe, expect, it } from "vitest";
import { destroyGlobeEngine, initGlobeEngine } from "../engine";

/**
 * 배경 슬롯에 붙는 캔버스 (005 FR-028 · `screens.md §3`).
 *
 * **2026-09-17까지 여기는 층 순서를 단언하는 파일이었다.** 슬롯에 캔버스가 둘이었고(별·지구본)
 * 별이 지구본 앞으로 나오면 깊이가 반대로 읽혔다 — 2026-09-04 이전에 실제로 그랬고 지구본이
 * 원판처럼 보이는 원인 중 하나였다. 오너 요청으로 별을 걷어내면서 캔버스가 하나가 되었으므로
 * 순서를 단언할 것이 없어졌다.
 *
 * ⚠️ **남은 셋은 여전히 화면을 봐야만 알 수 있는 종류다.** 슬롯에 붙지 않아도, 흐림이 빠져도,
 * 정리가 안 되어도 콘솔은 조용하다. 그래서 여기서 단언한다.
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

  it("캔버스 하나를 붙이고 그것이 지구본이다", () => {
    const slot = mountSlot();
    initGlobeEngine();

    const canvases = [...slot.querySelectorAll("canvas")];
    expect(canvases).toHaveLength(1);
    // 지구본은 이름을 갖는다(AGENTS.md §6) — 국가·건수는 툴팁과 폴백 목록이 읽어 준다.
    expect(canvases[0]?.getAttribute("role")).toBe("img");
  });

  it("위치가 지정되어 있고 포인터를 받지 않는다", () => {
    const slot = mountSlot();
    initGlobeEngine();

    const canvas = slot.querySelector("canvas") as HTMLCanvasElement | null;
    expect(canvas?.style.position).toBe("absolute");
    // 배경은 클릭 대상이 아니다(`screens.md §3`). 조작은 `GlobeStage`의 투명한 판이 받는다.
    expect(canvas?.style.pointerEvents).toBe("none");
  });

  it("배경일 때는 흐림이 걸린다 — 데이터가 주인공인 화면에서 지형이 읽히면 안 된다", () => {
    const slot = mountSlot();
    initGlobeEngine();

    const canvas = slot.querySelector("canvas") as HTMLCanvasElement | null;
    expect(canvas?.style.filter).toBe("blur(5px)");
  });

  it("★ 엔진을 버리고 다시 띄워도 흐림을 처음부터 적용한다", () => {
    const slot = mountSlot();
    initGlobeEngine();

    const first = slot.querySelector("canvas") as HTMLCanvasElement | null;
    expect(first?.style.filter).toBe("blur(5px)");

    destroyGlobeEngine();
    initGlobeEngine();

    const second = slot.querySelector("canvas") as HTMLCanvasElement | null;
    expect(second).not.toBe(first);
    expect(second?.style.filter).toBe("blur(5px)");
  });

  it("정리하면 걷힌다", () => {
    const slot = mountSlot();
    initGlobeEngine();
    expect(slot.querySelectorAll("canvas")).toHaveLength(1);

    destroyGlobeEngine();
    expect(slot.querySelectorAll("canvas")).toHaveLength(0);
  });
});
