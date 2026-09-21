import { describe, expect, it } from "vitest";
import { GLOBE_DPR_CAP, backingSize, globeDpr } from "../engine";

/**
 * 배치별 DPR 상한 (005 FR-028 · `engine.ts`의 `GLOBE_DPR_CAP`).
 *
 * **`backdrop`에서 DPR 2로 그린 디테일은 화면에 남지 않는다.** `attach()`가 캔버스에
 * `blur(5px)`를 걸고 진하기를 36%(밀집 화면 24%)까지 내리기 때문이다. 그래서 백킹
 * 스토어를 CSS 픽셀 수로 묶는다 — 1920×1080에서 830만 대신 207만이다.
 *
 * **`stage`는 2를 남긴다.** `/news`의 지구본은 흐림이 없는 1급 요소라 여기서 낮추면
 * 계단이 그대로 보인다. 두 값이 한 표에 있는 이유가 그것이고, 이 스위트는 상한을
 * 지우거나 두 배치를 같은 값으로 합치면 빨개진다.
 *
 * 순수 함수로 뺀 것은 `fitProjection`·`backingSize`와 같은 이유다 — 이 계산이 `step()`
 * 배선 안에 있으면 화면만 조용히 어긋나고 테스트가 닿지 않는다.
 */

describe("globeDpr — backdrop은 1로 누른다", () => {
  it("★ DPR 3 화면에서 backdrop은 1이다", () => {
    expect(globeDpr("backdrop", 3)).toBe(1);
  });

  it.each([1.25, 1.5, 2, 3, 4])("DPR %s에서도 backdrop은 1을 넘지 않는다", (ratio) => {
    expect(globeDpr("backdrop", ratio)).toBe(1);
  });

  it("★ 백킹 스토어가 CSS 픽셀 수만큼만 커진다 — 1920×1080에서 207만", () => {
    const backdrop = backingSize(1920, 1080, globeDpr("backdrop", 2));
    expect(backdrop.w * backdrop.h).toBe(1920 * 1080);

    // 상한이 없던 때는 DPR 2가 그대로 들어와 네 배였다.
    const uncapped = backingSize(1920, 1080, 2);
    expect(uncapped.w * uncapped.h).toBe(4 * backdrop.w * backdrop.h);
  });
});

describe("globeDpr — stage는 2까지 남긴다", () => {
  it("★ DPR 3 화면에서 stage는 2다", () => {
    expect(globeDpr("stage", 3)).toBe(2);
  });

  it("DPR 2는 그대로 2다 — stage에서는 낮추지 않는다", () => {
    expect(globeDpr("stage", 2)).toBe(2);
  });

  it("★ 같은 화면에서 stage가 backdrop보다 촘촘하다", () => {
    expect(globeDpr("stage", 3)).toBeGreaterThan(globeDpr("backdrop", 3));
  });
});

describe("globeDpr — 상한 아래는 건드리지 않는다", () => {
  it.each(["backdrop", "stage"] as const)("%s에서 DPR 1은 1 그대로다", (placement) => {
    expect(globeDpr(placement, 1)).toBe(1);
  });

  it("stage에서 DPR 1.5는 1.5 그대로다 — 상한이지 고정값이 아니다", () => {
    expect(globeDpr("stage", 1.5)).toBe(1.5);
  });
});

describe("globeDpr — 쓰레기 값은 1로 떨어진다", () => {
  it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY])(
    "devicePixelRatio가 %s면 1이다",
    (ratio) => {
      expect(globeDpr("stage", ratio)).toBe(1);
      expect(globeDpr("backdrop", ratio)).toBe(1);
    },
  );

  it("★ 백킹 스토어가 0이 되지 않는다 — 캔버스가 사라진다", () => {
    const backing = backingSize(1920, 1080, globeDpr("stage", 0));
    expect(backing.w).toBe(1920);
    expect(backing.h).toBe(1080);
  });
});

describe("GLOBE_DPR_CAP — 두 배치의 값", () => {
  it("backdrop 1 · stage 2", () => {
    expect(GLOBE_DPR_CAP.backdrop).toBe(1);
    expect(GLOBE_DPR_CAP.stage).toBe(2);
  });
});
