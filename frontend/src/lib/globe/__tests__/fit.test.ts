import { describe, expect, it } from "vitest";
import { geoOrthographic } from "d3-geo";
import { backingSize, fitProjection } from "../engine";
import { hitCountry } from "../hit";
import type { CountryCode } from "@/api/news";
import type { Feature, Geometry } from "geojson";

/**
 * 투영 좌표계 ↔ 포인터 좌표계 (2026-09-02 회귀).
 *
 * **눈에 보이는 영역과 클릭되는 영역이 달랐다.** 투영에 DPR을 곱해 백킹 스토어에 맞췄는데
 * 포인터 이벤트는 CSS 픽셀로 오므로, DPR 1.5에서 판정이 구 반지름의 47%만큼 밀렸다.
 * 화면은 멀쩡해 보여서 테스트가 없으면 다시 들어온다.
 */

/** 시계 방향 감김(d3-geo 구면 규약) 사각형 국가. */
function box(code: CountryCode, lon: number, lat: number, half = 8) {
  return {
    code,
    centroid: [lon, lat] as [number, number],
    feature: {
      type: "Feature",
      properties: {},
      geometry: {
        type: "Polygon",
        coordinates: [[
          [lon - half, lat - half], [lon - half, lat + half],
          [lon + half, lat + half], [lon + half, lat - half],
          [lon - half, lat - half],
        ]],
      },
    } as Feature<Geometry>,
  };
}

describe("fitProjection — 투영은 CSS 픽셀 좌표계다", () => {
  it.each([1, 1.25, 1.5, 2, 3])("DPR %s에서도 CSS 중앙이 구 중심이다", (dpr) => {
    const cssW = 620;
    const cssH = 620;
    const projection = fitProjection(geoOrthographic().rotate([0, 0]), cssW, cssH);

    // 백킹 스토어는 DPR배로 커지지만 투영은 영향받지 않는다.
    const backing = backingSize(cssW, cssH, dpr);
    expect(backing.w).toBe(Math.round(cssW * dpr));

    const center = projection.invert!([cssW / 2, cssH / 2]);
    expect(center![0]).toBeCloseTo(0, 6);
    expect(center![1]).toBeCloseTo(0, 6);
  });

  it("★ 그려지는 자리와 눌리는 자리가 같다 — DPR과 무관하게", () => {
    const cssW = 620;
    const cssH = 620;
    const projection = fitProjection(geoOrthographic().rotate([0, 0]), cssW, cssH);
    const de = box("de", 10, 20);

    // 이 좌표가 곧 화면에 그려지는 자리다(geoPath가 같은 투영을 쓴다).
    const drawnAt = projection([10, 20])!;
    // 사용자가 그 자리를 CSS 픽셀로 클릭한다.
    const hit = hitCountry(projection, [de], drawnAt[0], drawnAt[1]);

    expect(hit?.code).toBe("de");
  });

  it("투영에 DPR을 곱하면 판정이 밀린다 — 이 테스트가 지키는 것", () => {
    const cssW = 620;
    const cssH = 620;
    const dpr = 1.5;
    // 예전 코드: scale·translate에 dpr을 곱했다.
    const broken = geoOrthographic()
      .rotate([0, 0])
      .scale((Math.min(cssW, cssH) / 2 - 2) * dpr)
      .translate([Math.round(cssW * dpr) / 2, Math.round(cssH * dpr) / 2]);

    const de = box("de", 10, 20);
    const drawnAt = fitProjection(geoOrthographic().rotate([0, 0]), cssW, cssH)([10, 20])!;

    // 화면에 그려진 자리를 눌렀는데 어긋난 투영은 독일을 못 찾는다.
    expect(hitCountry(broken, [de], drawnAt[0], drawnAt[1])?.code).not.toBe("de");
  });
});
