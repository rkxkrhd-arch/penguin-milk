import { describe, expect, it } from "vitest";
import {
  DRIFT_PX_PER_SEC,
  PARALLAX_MAX_PX,
  STAR_ALPHA_MAX,
  STAR_LAYERS,
  STAR_MAX,
  createStars,
  layerOffset,
  parallaxTarget,
  starCount,
  wrap,
} from "../starfield";

/**
 * 별 배경 (005 FR-036 · `screens.md §2-8` ②).
 *
 * 그려진 그림은 브라우저 실측이 맡는다. 여기서는 **개수와 상한, 그리고 감속 모드**를 지킨다.
 */

describe("별 수는 면적으로 정한다", () => {
  it("면적에 비례한다 — 고정 개수는 넓은 화면을 비게 만든다", () => {
    // 1440 화면의 콘텐츠 상자(레일 64px을 뺀 1376×900)에서 약 138개다.
    expect(starCount(1376, 900)).toBe(138);
    // 390×844 모바일에서 약 37개다.
    expect(starCount(390, 844)).toBe(37);
    expect(starCount(1376, 900)).toBeGreaterThan(starCount(688, 900));
  });

  it("상한에서 자른다 — 1920 화면이 여기 걸린다", () => {
    expect(starCount(1856, 1080)).toBe(STAR_MAX);
    expect(starCount(4000, 3000)).toBe(STAR_MAX);
  });

  it("크기가 0이면 하나도 만들지 않는다", () => {
    expect(starCount(0, 900)).toBe(0);
    expect(createStars(0, 0)).toHaveLength(0);
  });
});

describe("별 배치", () => {
  /** 결과를 고정한다 — 무작위를 그대로 쓰면 단언할 것이 없다. */
  const rand = () => 0.5;

  it("상자 안에 들어가고 알파 상한을 넘지 않는다", () => {
    const stars = createStars(1000, 800, rand);
    expect(stars.length).toBeGreaterThan(0);
    for (const star of stars) {
      expect(star.x).toBeGreaterThanOrEqual(0);
      expect(star.x).toBeLessThanOrEqual(1000);
      expect(star.y).toBeGreaterThanOrEqual(0);
      expect(star.y).toBeLessThanOrEqual(800);
      expect(star.alpha).toBeLessThanOrEqual(STAR_ALPHA_MAX);
      expect(star.layer).toBeGreaterThanOrEqual(0);
      expect(star.layer).toBeLessThan(STAR_LAYERS);
    }
  });

  it("층을 돌아가며 배정한다 — 무작위로 뽑으면 좁은 화면에서 한 층이 빈다", () => {
    const stars = createStars(390, 844, rand);
    const layers = new Set(stars.map((star) => star.layer));
    expect(layers.size).toBe(STAR_LAYERS);
  });

  it("먼 층이 더 흐리다 — 그것이 거리로 읽힌다", () => {
    const stars = createStars(1000, 800, rand);
    const near = stars.find((star) => star.layer === STAR_LAYERS - 1);
    const far = stars.find((star) => star.layer === 0);
    expect(far?.alpha).toBeLessThan(near?.alpha ?? 0);
  });
});

describe("시차", () => {
  it("뷰포트 중앙이 0이고 가장자리가 ±1이다", () => {
    expect(parallaxTarget({ x: 500, y: 400 }, 1000, 800, false)).toEqual([0, 0]);
    expect(parallaxTarget({ x: 1000, y: 800 }, 1000, 800, false)).toEqual([1, 1]);
    expect(parallaxTarget({ x: 0, y: 0 }, 1000, 800, false)).toEqual([-1, -1]);
  });

  it("상자 밖의 좌표는 잘린다 — 창을 벗어난 포인터가 배경을 더 밀면 안 된다", () => {
    expect(parallaxTarget({ x: 4000, y: -900 }, 1000, 800, false)).toEqual([1, -1]);
  });

  it("포인터가 없으면 0이다 — 그러면 배경이 제자리로 돌아온다", () => {
    expect(parallaxTarget(null, 1000, 800, false)).toEqual([0, 0]);
  });

  it("깊은 층이 더 많이 움직인다", () => {
    const parallax = [1, 1] as const;
    const far = layerOffset(0, parallax, 0, false);
    const near = layerOffset(STAR_LAYERS - 1, parallax, 0, false);
    expect(near[0]).toBeGreaterThan(far[0]);
    expect(near[0]).toBeCloseTo(PARALLAX_MAX_PX[STAR_LAYERS - 1], 6);
  });

  it("층별 최대 이동을 넘지 않는다", () => {
    for (let layer = 0; layer < STAR_LAYERS; layer += 1) {
      const [dx, dy] = layerOffset(layer, [1, -1], 0, false);
      expect(Math.abs(dx)).toBeLessThanOrEqual(PARALLAX_MAX_PX[layer]);
      expect(Math.abs(dy)).toBeLessThanOrEqual(PARALLAX_MAX_PX[layer]);
    }
  });
});

describe("표류", () => {
  it("가장 느린 층이 60초에 약 10px 움직인다 — 자전 90초와 같은 이유다", () => {
    expect(DRIFT_PX_PER_SEC[0] * 60).toBeCloseTo(10, 6);
  });

  it("시간이 지나면 움직인다", () => {
    const [x0] = layerOffset(0, [0, 0], 0, false);
    const [x1] = layerOffset(0, [0, 0], 60, false);
    expect(x1 - x0).toBeCloseTo(10, 6);
  });
});

describe("감속 모드", () => {
  it("시차 목표가 정확히 0이다", () => {
    expect(parallaxTarget({ x: 1000, y: 800 }, 1000, 800, true)).toEqual([0, 0]);
  });

  it("층의 이동량이 정확히 0이다 — 표류가 멈춘다", () => {
    for (let layer = 0; layer < STAR_LAYERS; layer += 1) {
      expect(layerOffset(layer, [0, 0], 9999, true)).toEqual([0, 0]);
    }
  });
});

describe("감싸기", () => {
  it("화면 밖으로 나간 별이 반대편에서 들어온다", () => {
    expect(wrap(1010, 1000)).toBe(10);
    expect(wrap(-10, 1000)).toBe(990);
    expect(wrap(0, 1000)).toBe(0);
  });

  it("크기가 0이면 0이다 — 0으로 나누지 않는다", () => {
    expect(wrap(500, 0)).toBe(0);
  });
});
