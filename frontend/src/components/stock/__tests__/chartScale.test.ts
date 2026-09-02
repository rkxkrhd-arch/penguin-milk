import { describe, expect, it } from "vitest";

import { extent, makeYScale, polylineSegments, VIEW_W, xAt } from "../chartScale";

/**
 * ★ 여기서 지키는 것은 **null 구간에서 선을 끊는 규칙**이다 (002 FR-010).
 *
 * `polylineSegments`를 `values.filter(v => v !== null)`로 "정리"하고 싶어지는 순간이 온다.
 * 그러면 앞뒤 구간이 한 직선으로 이어지고, **계산된 적 없는 이동평균이 화면에 그려진다.**
 * 상장 60거래일 미만 종목에서 MA60이 정확히 그 모양이라 FR-010(*"거래일이 부족한 선은
 * 그리지 않는다"*)이 조용히 깨진다 — 화면은 멀쩡해 보이고 아무도 눈치채지 못한다.
 */
describe("polylineSegments — null 구간에서 선을 끊는다 (FR-010)", () => {
  /** y를 그대로 돌려주면 좌표 문자열이 `x,값`이 되어 읽기 쉽다. */
  const identity = (v: number) => v;

  it("선행 null이 있으면 값이 있는 구간부터 그린다 — 앞으로 잇지 않는다", () => {
    const segments = polylineSegments([null, null, 10, 20, 30], identity);

    expect(segments).toHaveLength(1);
    // 첫 좌표의 x가 0이 아니라 index 2 자리다. 0에서 시작하면 없는 값을 그린 것이다.
    expect(segments[0].startsWith("0.00,")).toBe(false);
    expect(segments[0]).toBe(
      `${xAt(2, 5).toFixed(2)},10.00 ${xAt(3, 5).toFixed(2)},20.00 ${xAt(4, 5).toFixed(2)},30.00`,
    );
  });

  it("★ 중간 null은 구간을 둘로 쪼갠다 — 건너뛰고 이으면 없는 값이 선이 된다", () => {
    const segments = polylineSegments([10, 20, null, 40, 50], identity);

    expect(segments).toHaveLength(2);
    expect(segments[0]).toContain("10.00");
    expect(segments[0]).toContain("20.00");
    expect(segments[0]).not.toContain("40.00");
    expect(segments[1]).toContain("40.00");
    expect(segments[1]).toContain("50.00");
  });

  it("전 구간 null이면 아무것도 그리지 않는다 — 상장 60거래일 미만의 MA60", () => {
    expect(polylineSegments([null, null, null], identity)).toEqual([]);
  });

  it("점 하나짜리 구간은 버린다 — polyline 한 점은 선이 아니라 잡티다", () => {
    expect(polylineSegments([null, 10, null], identity)).toEqual([]);
  });

  it("x는 봉 개수로 균등 분할한다 — 달력이 아니라 거래일 기준이다", () => {
    expect(xAt(0, 5)).toBe(0);
    expect(xAt(4, 5)).toBe(VIEW_W);
    expect(xAt(2, 5)).toBe(VIEW_W / 2);
    // 봉이 하나뿐이면 0으로 나누지 않고 가운데 둔다.
    expect(xAt(0, 1)).toBe(VIEW_W / 2);
  });
});

describe("extent — 축 범위", () => {
  it("null을 무시하고 실제 값의 최소·최대를 잡는다", () => {
    expect(extent([null, 5, 30, null, 12])).toEqual({ min: 5, max: 30 });
  });

  it("전부 null이면 null — 호출부가 차트를 그리지 않는 신호다", () => {
    expect(extent([null, null])).toBeNull();
  });

  /**
   * 평평한 계열은 `max - min === 0`이라 스케일이 0으로 나눠진다. 폭을 벌리지 않으면
   * 좌표가 전부 NaN이 되고 **선이 통째로 사라진다** — 거래 정지 종목이 정확히 이 모양이다.
   */
  it("전 구간 같은 값이어도 높이 0이 되지 않는다", () => {
    const bounds = extent([100, 100, 100]);
    expect(bounds).not.toBeNull();
    expect(bounds!.max).toBeGreaterThan(bounds!.min);
  });
});

describe("makeYScale — SVG는 y가 아래로 자란다", () => {
  it("최댓값이 위(0), 최솟값이 아래(height)에 온다", () => {
    const toY = makeYScale(0, 100, 200);
    expect(toY(100)).toBe(0);
    expect(toY(0)).toBe(200);
    expect(toY(50)).toBe(100);
  });
});
