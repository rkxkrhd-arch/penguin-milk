import { beforeEach, describe, expect, it } from "vitest";
import { useGlobeStore } from "../store";

/**
 * 지구본 스토어의 상태 전이 (005 FR-028·032).
 *
 * ⚠️ **여기서 지키는 것은 "무대를 떠날 때 아무것도 굳지 않는다"다.** 뉴스 페이지를 벗어날 때
 * 되돌리지 않는 값이 하나라도 있으면 다른 화면이 그 값을 물려받는다 — 흐리지 않은 배경 지구본,
 * 30%로 굳은 콘텐츠, 열리지 않은 패널을 위한 국가 선택이 전부 그런 사고다.
 */

beforeEach(() => {
  useGlobeStore.getState().leaveStage();
  useGlobeStore.getState().setDensity("normal");
});

describe("placement — 무대와 배경", () => {
  it("기본값은 배경이다 — 22개 화면 뒤에 깔린다 (005 FR-028)", () => {
    expect(useGlobeStore.getState().placement).toBe("backdrop");
  });

  it("무대로 올리면 placement만 바뀐다 — 크기를 바꾸는 값은 스토어에 없다 (005 FR-028)", () => {
    useGlobeStore.getState().enterStage();

    expect(useGlobeStore.getState().placement).toBe("stage");
    // 캔버스를 옮길 곳(`hostEl`)이 사라진 것이 이 개편의 핵심이다. 그 필드가 되살아나면
    // 화면을 옮길 때 지구본 크기가 다시 튄다.
    expect(useGlobeStore.getState()).not.toHaveProperty("hostEl");
  });
});

describe("leaveStage — 떠날 때 되돌린다", () => {
  it("★ 누르고 있던 중에 떠나도 grabbing이 굳지 않는다 (005 FR-032)", () => {
    useGlobeStore.getState().enterStage();
    useGlobeStore.getState().setGrabbing(true);

    useGlobeStore.getState().leaveStage();

    // 참으로 남으면 다음 화면의 콘텐츠가 30% 불투명도로 굳는다.
    expect(useGlobeStore.getState().grabbing).toBe(false);
  });

  it("선택·호버·강조를 함께 비운다 — 다시 들어왔을 때 유령 선택이 남지 않는다", () => {
    const s = useGlobeStore.getState();
    s.enterStage();
    s.select("us", [-98, 39]);
    s.hover("de");
    s.highlight(["kr", "jp"]);

    useGlobeStore.getState().leaveStage();

    const after = useGlobeStore.getState();
    expect(after.placement).toBe("backdrop");
    expect(after.selectedCountry).toBeNull();
    expect(after.hoveredCountry).toBeNull();
    expect(after.highlightedCountries).toEqual([]);
    expect(after.focusLonLat).toBeNull();
  });
});

describe("grabbing", () => {
  it("누르면 참, 놓으면 거짓이다", () => {
    useGlobeStore.getState().setGrabbing(true);
    expect(useGlobeStore.getState().grabbing).toBe(true);

    useGlobeStore.getState().setGrabbing(false);
    expect(useGlobeStore.getState().grabbing).toBe(false);
  });
});
