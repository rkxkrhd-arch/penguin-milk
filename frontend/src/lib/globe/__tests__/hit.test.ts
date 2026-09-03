import { describe, expect, it } from "vitest";
import { geoOrthographic } from "d3-geo";
import type { Feature, Geometry } from "geojson";
import { hitCountry } from "../hit";
import type { CountryCode } from "@/api/news";

/**
 * 히트 테스트 (T015 · FR-004).
 *
 * **이 함수가 틀려도 화면은 그럴듯하게 그려진다** — 지구본이 돌고 툴팁도 뜨는데
 * 엉뚱한 나라가 잡힌다. 그래서 단위 테스트가 필요하다.
 */

const SIZE = 400;
const projection = geoOrthographic()
  .scale(SIZE / 2 - 2)
  .translate([SIZE / 2, SIZE / 2])
  .rotate([0, 0]); // 경도 0·위도 0이 정면 — 아프리카 기니만이 화면 중앙

/**
 * 위경도를 사각형으로 감싼 가짜 국가. 실제 국경이 아니라 판정 로직만 본다.
 *
 * ⚠️ **감김 방향이 시계 방향이어야 한다.** d3-geo의 폴리곤은 평면이 아니라 **구면**이라
 * 감김 방향이 안팎을 정한다 — 반시계로 감으면 같은 좌표가 "지구 전체에서 이 상자만 뺀 영역"이
 * 되어 `geoContains`가 거의 모든 점에 대해 true를 돌려준다. 그러면 이 테스트는
 * "엉뚱한 나라가 잡힌다"는 실패를 내는데, 원인은 구현이 아니라 픽스처다.
 *
 * TopoJSON에서 나온 실제 데이터는 d3 규약대로 감겨 있으므로 이 문제가 없다.
 */
function box(code: CountryCode, lon: number, lat: number, half = 8): { code: CountryCode; feature: Feature<Geometry>; centroid: [number, number] } {
  return {
    code,
    centroid: [lon, lat],
    feature: {
      type: "Feature",
      properties: {},
      geometry: {
        type: "Polygon",
        coordinates: [[
          [lon - half, lat - half],
          [lon - half, lat + half],
          [lon + half, lat + half],
          [lon + half, lat - half],
          [lon - half, lat - half],
        ]],
      },
    },
  };
}

/** 정면(경도 0) 근처의 가짜 국가와, 지구 반대편(경도 180)의 가짜 국가. */
const FRONT = box("de", 10, 20);
/**
 * **테두리(terminator)에 걸친 국가.** 정면(경도 0)에서 정확히 90° 떨어져 있다.
 * d3의 정사영 `invert`는 **구 밖 좌표를 null이 아니라 테두리로 클램프한다**(실측:
 * 화면 (399,200) → `[90, 0]`, dist = π/2). 가시 반구 검사가 없으면 지구 **바깥**을
 * 클릭해도 이 나라가 잡힌다.
 */
const RIM = box("kr", 90, 0);
const countries = [FRONT, RIM];

/** 위경도를 화면 좌표(CSS 픽셀)로. */
function project(lon: number, lat: number): [number, number] {
  const p = projection([lon, lat]);
  if (!p) throw new Error("투영 실패");
  return p;
}

describe("hitCountry", () => {
  it("구 밖을 누르면 null이다", () => {
    expect(hitCountry(projection, countries, 2, 2)).toBeNull();
    expect(hitCountry(projection, countries, SIZE - 2, SIZE - 2)).toBeNull();
  });

  it("정면의 국가는 잡힌다", () => {
    const [x, y] = project(10, 20);
    expect(hitCountry(projection, countries, x, y)?.code).toBe("de");
  });

  it("구 바깥을 클릭하면 테두리 국가가 잡히지 않는다 — d3가 좌표를 테두리로 클램프한다", () => {
    // ⚠️ 이 테스트가 가시 반구 검사(`geoDistance >= π/2 → null`)의 유일한 방어선이다.
    // 검사를 지우면 여기만 빨개진다 — 실제로 부숴서 확인했다.
    //
    // 화면 (399,200)은 disc(반지름 198) 바깥인데 invert가 `[90,0]`으로 클램프하고,
    // 그 점은 RIM 안이다. 사용자는 지구 옆 빈 공간을 눌렀는데 한국이 선택된다.
    expect(hitCountry(projection, countries, 399, 200)).toBeNull();
    expect(hitCountry(projection, countries, 200, 0)).toBeNull(); // 위쪽 바깥 → [0,90]
  });

  it("5개국 밖(바다)은 null이다 — 반응 없음이 '선택 불가'의 신호다", () => {
    const [x, y] = project(-40, -30); // 남대서양, 어느 박스에도 안 들어감
    expect(hitCountry(projection, countries, x, y)).toBeNull();
  });

  it("경계 밖 한 걸음은 잡히지 않는다", () => {
    const [inX, inY] = project(10, 20);
    expect(hitCountry(projection, countries, inX, inY)?.code).toBe("de");
    const [outX, outY] = project(10, 40); // half=8이라 위도 28 위는 밖
    expect(hitCountry(projection, countries, outX, outY)).toBeNull();
  });

  it("입력은 CSS 픽셀이다 — DPR 배율이 곱해진 좌표를 넣으면 어긋난다", () => {
    const [x, y] = project(10, 20);
    expect(hitCountry(projection, countries, x, y)?.code).toBe("de");
    // 고DPI에서 백킹 스토어 좌표(×2)를 그대로 넣으면 구 밖으로 나간다.
    expect(hitCountry(projection, countries, x * 2, y * 2)).toBeNull();
  });
});
