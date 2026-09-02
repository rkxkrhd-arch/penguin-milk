import { geoContains, geoDistance, type GeoProjection } from "d3-geo";
import type { Feature, Geometry } from "geojson";
import type { CountryCode } from "@/api/news";

export interface CountryFeature {
  code: CountryCode;
  feature: Feature<Geometry>;
  /**
   * 정면 회전 목표(FR-006). 히트 테스트는 쓰지 않지만 호출자가 같이 받아 간다.
   * **필수다** — optional로 두면 값이 빠졌을 때 클릭이 조용히 무시된다.
   */
  centroid: [number, number];
}

/**
 * 커서 아래의 열람 국가를 찾는다 (T016 · FR-004 · research.md R-04).
 *
 * @param x,y **CSS 픽셀**이다. 캔버스 백킹 스토어 좌표(DPR 배율이 곱해진 값)를 넣으면
 *            고DPI 화면에서 커서와 판정이 어긋난다 — 배율 나누기는 호출자가 한다.
 * @return 5개국 중 하나, 또는 `null`. **`null`은 "선택 불가"의 유일한 신호다**(US1 Acceptance 4) —
 *         커서도 바뀌지 않고 툴팁도 뜨지 않는다.
 */
export function hitCountry(
  projection: GeoProjection,
  countries: readonly CountryFeature[],
  x: number,
  y: number,
): CountryFeature | null {
  const lonLat = projection.invert?.([x, y]);
  if (!lonLat || Number.isNaN(lonLat[0]) || Number.isNaN(lonLat[1])) return null;

  /*
   * **가시 반구 검사가 핵심이다 — 다만 이유가 흔히 알려진 것과 다르다.**
   *
   * 정사영의 `invert`는 뒷면 좌표를 돌려주지 않는다(구 안이면 항상 앞면 점이다).
   * 진짜 문제는 **구 바깥**이다: d3는 disc를 벗어난 좌표를 `null`이 아니라
   * **테두리로 클램프해서** 돌려준다 — 400px 지구본에서 화면 (399,200)이 `[90, 0]`이 된다
   * (실측). 검사가 없으면 사용자가 지구 옆 빈 공간을 눌렀는데 테두리에 걸친 나라가 선택된다.
   *
   * 회전 중심(`rotate`의 역)이 화면 정면이고, 거기서 정확히 90°(π/2)가 테두리다.
   * 그래서 `>` 가 아니라 `>=` 다 — 클램프된 좌표가 정확히 π/2로 오기 때문이다.
   */
  const rotate = projection.rotate?.() ?? [0, 0, 0];
  const center: [number, number] = [-rotate[0], -rotate[1]];
  if (geoDistance(center, lonLat as [number, number]) >= Math.PI / 2) return null;

  for (const country of countries) {
    if (geoContains(country.feature, lonLat as [number, number])) return country;
  }
  return null;
}
