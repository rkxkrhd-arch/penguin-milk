import { describe, expect, it } from "vitest";
import { geoOrthographic } from "d3-geo";
import { GLOBE_FILL, GLOBE_PEEK, backingSize, fitProjection } from "../engine";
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

/**
 * 아래로 가라앉은 지구본 (010 FR-003a).
 *
 * **랜딩 첫 칸의 히어로가 이 기하에 기대고 있다.** 그 칸의 글자는 표면 없이 놓이고, 그것이
 * 읽히는 근거는 <b>지구본이 글자 뒤에 오지 않는다</b>는 사실 하나다(`LandingHero`의 대비 문단).
 * 남는 몫이 커지면 그 근거가 조용히 무너진다 — 화면은 그럴듯하게 그려지므로 여기서 지킨다.
 */
describe("fitProjection — 아래로 가라앉는다 (010 FR-003a)", () => {
  const cssW = 1440;
  const cssH = 900;
  const sunk = (sink: number) =>
    fitProjection(geoOrthographic().rotate([0, 0]), cssW, cssH, 0, GLOBE_FILL, sink);

  it("기본값은 가라앉지 않은 것이다 — 다른 21개 화면의 지구본이 그대로여야 한다", () => {
    const withDefault = fitProjection(geoOrthographic().rotate([0, 0]), cssW, cssH);

    expect(withDefault.translate()[1]).toBeCloseTo(cssH / 2, 6);
    expect(withDefault.translate()).toEqual(sunk(0).translate());
  });

  it("★ 다 가라앉으면 아래에 지름의 30%만 남는다 — 70%가 가려진다", () => {
    const projection = sunk(1);
    const radius = projection.scale();
    const top = projection.translate()[1] - radius;

    // 화면 아래 끝까지 남는 띠가 곧 보이는 몫이다.
    expect(cssH - top).toBeCloseTo(GLOBE_PEEK * 2 * radius, 6);
    expect((cssH - top) / (2 * radius)).toBeCloseTo(0.3, 6);
  });

  it("가라앉아도 크기와 좌우 자리는 그대로다 — 내려가는 것뿐이다", () => {
    expect(sunk(1).scale()).toBeCloseTo(sunk(0).scale(), 6);
    expect(sunk(1).translate()[0]).toBeCloseTo(sunk(0).translate()[0], 6);
    // 아래로만 간다. 위로 올라가면 첫 칸에서 지구본이 글자를 덮는다.
    expect(sunk(1).translate()[1]).toBeGreaterThan(sunk(0).translate()[1]);
  });

  it("중간값은 두 자리를 선형으로 잇는다 — 엔진이 매 프레임 이 값을 넘긴다", () => {
    const half = sunk(0.5).translate()[1];

    expect(half).toBeCloseTo((sunk(0).translate()[1] + sunk(1).translate()[1]) / 2, 6);
  });

  it("세로가 짧아도 남는 몫은 지름 기준이다 — 화면 높이로 재면 작은 화면에서 어긋난다", () => {
    const short = fitProjection(geoOrthographic().rotate([0, 0]), 390, 700, 0, GLOBE_FILL, 1);
    const radius = short.scale();

    expect(700 - (short.translate()[1] - radius)).toBeCloseTo(GLOBE_PEEK * 2 * radius, 6);
  });
});
