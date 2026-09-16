import { describe, expect, it } from "vitest";
import { geoOrthographic } from "d3-geo";
import {
  ASIDE_INSET_PX,
  ASIDE_MIN_PX,
  asideInset,
  fitProjection,
  GLOBE_FILL_FOCUSED,
  panelInset,
  panelWidth,
  PANEL_MAX_WIDTH_PX,
  PANEL_MIN_WIDTH_PX,
  PANEL_SIDE_MIN_PX,
  PANEL_WIDTH_RATIO,
} from "../engine";
import { hitCountry } from "../hit";
import type { CountryCode } from "@/api/news";
import type { Feature, Geometry } from "geojson";

/**
 * 패널이 열리면 지구본이 남는 영역의 중앙으로 옮겨 앉는다 (005 FR-033).
 *
 * ⚠️ **중심만 옮기고 반지름을 그대로 두면 좁은 화면에서 지구본이 패널 뒤로 파고든다.**
 * 그리고 `fitProjection`이 그리는 자리와 눌리는 자리의 단일 출처이므로, 여기서 한 줄만
 * 틀려도 **보이는 나라와 눌리는 나라가 어긋난다** — 화면은 멀쩡해 보여서 알아채기 어렵다.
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

describe("panelInset — 패널이 가로로 먹는 폭", () => {
  it("패널이 닫혀 있으면 0이다", () => {
    expect(panelInset(false, 1440)).toBe(0);
  });

  it("640px 미만에서는 0이다 — 그 폭에서 패널은 하단 시트라 가로를 먹지 않는다", () => {
    expect(panelInset(true, PANEL_SIDE_MIN_PX - 1)).toBe(0);
    expect(panelInset(true, 390)).toBe(0);
  });

  it("640px 이상에서 열려 있으면 그 화면의 패널 폭만큼이다", () => {
    expect(panelInset(true, PANEL_SIDE_MIN_PX)).toBe(panelWidth(PANEL_SIDE_MIN_PX));
    expect(panelInset(true, 1920)).toBe(panelWidth(1920));
  });
});

/*
 * 패널 폭 (005 FR-033 · 2026-09-15 오너 요청 — *"오른쪽 화면 약 40%"*).
 *
 * <p>⚠️ **이 계산은 `BriefingPanel`의 `sm:w-[clamp(460px,40vw,720px)]`과 같아야 한다.**
 * 어긋나면 지구본이 비워 둔 자리와 패널이 실제로 선 자리가 달라져, 구체가 패널 뒤로
 * 파고들거나 반대편에 빈 띠가 남는다. 화면은 멀쩡해 보여서 알아채기 어렵다.
 */
describe("panelWidth — 화면의 40%, 하한 460 · 상한 720", () => {
  it("넓은 화면에서는 40%다", () => {
    expect(panelWidth(1600)).toBe(1600 * PANEL_WIDTH_RATIO);
  });

  /** 640~1150 구간에서 40%는 그전의 460보다 좁다 — 거기서는 하한이 이긴다. */
  it("좁은 화면에서는 하한이 이긴다 — 40%가 그전보다 좁아지는 구간이다", () => {
    expect(panelWidth(PANEL_SIDE_MIN_PX)).toBe(PANEL_MIN_WIDTH_PX);
    expect(panelWidth(1000)).toBe(PANEL_MIN_WIDTH_PX);
  });

  /** 상한이 없으면 2560 화면에서 1024px까지 벌어져 지구본이 구석으로 밀린다. */
  it("아주 넓은 화면에서는 상한이 이긴다", () => {
    expect(panelWidth(2560)).toBe(PANEL_MAX_WIDTH_PX);
  });

  /*
   * ⚠️ **"어느 폭에서도 절반을 넘지 않는다"는 단언을 걷었다.** 640px에서 하한 460은 화면의
   * 72%라 그 단언과 정면으로 부딪힌다 — 그런데 그 폭은 그전에도 460이었고, 거기서 패널이
   * 넓은 것은 하한을 둔 결과이지 결함이 아니다. 규칙보다 큰 단언은 정당한 값까지 막는다.
   * 40%가 실제로 적용되는 구간만 잰다.
   */
  it("40%가 이기는 구간에서는 패널이 화면의 절반을 넘지 않는다", () => {
    for (const w of [1280, 1440, 1600]) {
      expect(panelWidth(w)).toBe(w * PANEL_WIDTH_RATIO);
      expect(panelWidth(w)).toBeLessThan(w / 2);
    }
  });
});

describe("fitProjection — 남는 영역의 중앙 (005 FR-033)", () => {
  it("패널이 없으면 캔버스 중앙이 구 중심이다", () => {
    const p = fitProjection(geoOrthographic().rotate([0, 0]), 1376, 900);
    expect(p.translate()[0]).toBeCloseTo(688, 6);
  });

  it("★ 패널이 열리면 구 중심이 남는 영역의 중앙으로 간다", () => {
    const cssW = 1376;
    const inset = panelWidth(cssW); // 1376 × 0.4 = 550.4
    const p = fitProjection(geoOrthographic().rotate([0, 0]), cssW, 900, inset);
    expect(p.translate()[0]).toBeCloseTo((cssW - inset) / 2, 6);
  });

  it("★ 반지름도 남는 폭을 본다 — 중심만 옮기면 패널 뒤로 파고든다", () => {
    const cssW = 1216;
    const cssH = 800;
    // 패널이 열린 상태의 비율을 그대로 쓴다(005 FR-035) — 그때만 남는 영역을 꽉 채운다.
    const inset = panelWidth(cssW);
    const withPanel = fitProjection(geoOrthographic(), cssW, cssH, inset, GLOBE_FILL_FOCUSED);
    const free = cssW - inset;

    expect(withPanel.scale()).toBeCloseTo((free * GLOBE_FILL_FOCUSED) / 2 - 2, 6);
    // 구 전체가 남는 영역 안에 들어온다.
    expect(withPanel.translate()[0] + withPanel.scale()).toBeLessThanOrEqual(free);
  });

  it("★ 옮긴 뒤에도 그려지는 자리와 눌리는 자리가 같다", () => {
    const p = fitProjection(geoOrthographic().rotate([0, 0]), 1376, 900, panelWidth(1376));
    const de = box("de", 10, 20);

    // 이 좌표가 곧 화면에 그려지는 자리다(geoPath가 같은 투영을 쓴다).
    const drawnAt = p([10, 20])!;
    expect(hitCountry(p, [de], drawnAt[0], drawnAt[1])?.code).toBe("de");
  });

  it("패널 폭을 빼지 않은 투영으로 판정하면 어긋난다 — 이 테스트가 지키는 것", () => {
    const cssW = 1376;
    const cssH = 900;
    const shifted = fitProjection(geoOrthographic().rotate([0, 0]), cssW, cssH, panelWidth(cssW));
    const naive = fitProjection(geoOrthographic().rotate([0, 0]), cssW, cssH);
    const de = box("de", 10, 20);

    const drawnAt = shifted([10, 20])!;
    expect(hitCountry(naive, [de], drawnAt[0], drawnAt[1])?.code).not.toBe("de");
  });
});

describe("asideInset — 랜딩 나라 칸이 오른쪽에 비우는 폭 (010 FR-004 · 2026-09-11 요청 ㉕)", () => {
  it("비키지 않으면 0이다", () => {
    expect(asideInset(false, 1440)).toBe(0);
  });

  it("lg 미만에서는 0이다 — 목록이 지구본 옆에 설 자리가 없어 아래로 쌓인다", () => {
    expect(asideInset(true, ASIDE_MIN_PX - 1)).toBe(0);
  });

  it("lg 이상에서 비키면 그 폭만큼이다", () => {
    expect(asideInset(true, ASIDE_MIN_PX)).toBe(ASIDE_INSET_PX);
    expect(asideInset(true, 1920)).toBe(ASIDE_INSET_PX);
  });

  it("★ 반지름은 그대로고 중심만 왼쪽으로 간다 — 남는 폭이 높이보다 넓은 화면에서", () => {
    const centered = fitProjection(geoOrthographic(), 1440, 900, 0);
    const aside = fitProjection(geoOrthographic(), 1440, 900, ASIDE_INSET_PX);

    expect(aside.scale()).toBe(centered.scale());
    expect(aside.translate()[0]).toBe((1440 - ASIDE_INSET_PX) / 2);
    expect(aside.translate()[1]).toBe(centered.translate()[1]);
  });
});
