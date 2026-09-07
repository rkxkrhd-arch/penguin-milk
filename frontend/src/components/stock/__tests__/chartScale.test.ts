import { describe, expect, it } from "vitest";

import type { components } from "@/api/schema";
import {
  axisTicks,
  extent,
  makeYScale,
  nearestIndex,
  polylineSegments,
  priceExtent,
  VIEW_W,
  volumeMax,
  xAt,
  xPct,
  yPct,
} from "../chartScale";

type Bar = components["schemas"]["Bar"];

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

/**
 * ★ 여기서 지키는 것은 **축과 선이 같은 범위를 본다**는 것이다 (`ChartAxis` · 정정 요청 ㉕).
 *
 * `PriceChart`가 종가·MA20·MA60 셋을 모아 범위를 잡는데, 세로축 눈금이 그 계산을 따로 하면
 * (예: 종가만으로) **눈금이 가리키는 값과 선의 높이가 어긋난다.** 화면은 멀쩡해 보이고
 * 축이 있다는 사실 때문에 오히려 더 믿게 된다 — 축이 있는데 틀린 축은 없느니만 못하다.
 * 그래서 "무엇을 모으는가"까지 `priceExtent` 하나가 갖는다.
 */
describe("priceExtent — 세 계열을 함께 잡는다", () => {
  const bar = (over: Partial<Bar> & Pick<Bar, "date" | "close">): Bar => ({
    volume: 0,
    ma20: null,
    ma60: null,
    volumeAvg20: null,
    volumeRatio: null,
    spike: false,
    ...over,
  });

  it("★ 이동평균이 종가 밖으로 나가면 범위가 그만큼 넓어진다 — 종가만 보면 선이 잘린다", () => {
    const bars = [
      bar({ date: "2026-08-01", close: 100, ma20: 90, ma60: null }),
      bar({ date: "2026-08-02", close: 110, ma20: null, ma60: 130 }),
    ];

    expect(priceExtent(bars)).toEqual({ min: 90, max: 130 });
  });

  it("전부 null이면 null — 그릴 것이 없다", () => {
    expect(priceExtent([])).toBeNull();
  });
});

describe("volumeMax — 막대와 평균선 중 큰 쪽", () => {
  const bar = (date: string, volume: number, volumeAvg20: number | null): Bar => ({
    date,
    close: 0,
    volume,
    ma20: null,
    ma60: null,
    volumeAvg20,
    volumeRatio: null,
    spike: false,
  });

  it("평균선이 막대보다 위로 나가면 평균선이 위 끝이다", () => {
    expect(volumeMax([bar("2026-08-01", 100, 300), bar("2026-08-02", 200, null)])).toBe(300);
  });

  /**
   * ★ **아래 끝을 돌려주지 않는다.** 돌려주면 호출부가 그것을 축의 바닥으로 쓸 수 있게 되고,
   * 그 순간 100만 주와 110만 주가 1:10으로 보인다 — 막대 길이의 비율이 거짓이 된다.
   */
  it("★ 위 끝 하나만 준다 — 거래량 축의 바닥은 언제나 0이다", () => {
    expect(volumeMax([bar("2026-08-01", 100, null)])).toBe(100);
  });

  /**
   * ★ `extent`는 평평한 계열을 ±1로 넓힌다(높이 0을 막으려고). 그 값이 그대로 축 눈금에
   * 적히면 **전 구간 100주인 종목의 축 맨 위가 `101`**이 된다 — 없는 거래량이 눈금에 적힌다.
   */
  it("★ 전 구간 같은 값이어도 눈금은 실제 값이다 — ±1로 넓히지 않는다", () => {
    expect(volumeMax([bar("2026-08-01", 100, null), bar("2026-08-02", 100, null)])).toBe(100);
  });

  it("봉이 없으면 null", () => {
    expect(volumeMax([])).toBeNull();
  });
});

describe("axisTicks — 격자 줄마다 값 하나, 위에서 아래로", () => {
  it("맨 위가 max, 맨 아래가 min이다 — SVG y는 아래로 자란다", () => {
    expect(axisTicks(0, 100, 5)).toEqual([100, 75, 50, 25, 0]);
  });

  it("줄 수만큼 나온다 — `ChartGrid`에 넘긴 수와 같아야 짝이 맞는다", () => {
    expect(axisTicks(10, 40, 3)).toEqual([40, 25, 10]);
  });
});

/**
 * ★ 커서가 가리키는 봉 — `xAt`의 **역**이다. 둘이 어긋나면 십자선이 선 자리와 읽음창이 말하는
 * 값이 다른 봉이 된다.
 */
describe("nearestIndex — 가로 비율을 봉 인덱스로", () => {
  it("양 끝과 가운데가 xAt과 짝이 맞는다", () => {
    expect(nearestIndex(0, 5)).toBe(0);
    expect(nearestIndex(0.5, 5)).toBe(2);
    expect(nearestIndex(1, 5)).toBe(4);
  });

  it("★ 플롯 밖으로 나간 포인터는 끝 봉에 붙인다 — 커서가 사라졌다 나타나지 않게", () => {
    expect(nearestIndex(-0.3, 5)).toBe(0);
    expect(nearestIndex(1.4, 5)).toBe(4);
  });

  it("봉이 하나뿐이면 언제나 그 봉이다", () => {
    expect(nearestIndex(0.7, 1)).toBe(0);
  });
});

describe("xPct · yPct — SVG 밖 HTML이 쓰는 백분율", () => {
  it("xPct는 xAt과 같은 자리를 가리킨다 — 핀·커서가 봉 위에 서려면 같아야 한다", () => {
    for (const i of [0, 3, 9]) {
      expect(xPct(i, 10)).toBeCloseTo((xAt(i, 10) / VIEW_W) * 100);
    }
  });

  it("yPct는 0%가 위(max) · 100%가 아래(min)다", () => {
    // 여백이 없으면 max가 0%, min이 100%
    expect(yPct(100, 0, 100, 200)).toBeCloseTo(0);
    expect(yPct(0, 0, 100, 200)).toBeCloseTo(100);
    expect(yPct(50, 0, 100, 200)).toBeCloseTo(50);
  });

  it("여백을 주면 위아래 끝이 그만큼 안으로 들어온다 — 최고가 봉이 테두리에 붙지 않게", () => {
    // 높이 200, 여백 8 → max는 8/200 = 4%, min은 192/200 = 96%
    expect(yPct(100, 0, 100, 200, 8)).toBeCloseTo(4);
    expect(yPct(0, 0, 100, 200, 8)).toBeCloseTo(96);
  });
});
