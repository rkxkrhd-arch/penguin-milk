import { describe, expect, it } from "vitest";
import { highlightList } from "../engine";

/**
 * 어느 나라를 밝게 남길 것인가 — 렌더러가 받는 **강조 목록 하나**를 정하는 판단이다
 * (005 FR-023 · 010 FR-004).
 *
 * <p>jsdom에는 캔버스 렌더가 없으므로 그림 자체는 브라우저 실측이 본다. 여기서 재는 것은 그
 * 그림을 정하는 분기다 — `step()` 안에 있던 삼항 연산이라 한 줄도 잴 수 없었다.
 */
const idle = {
  highlightedCountries: [] as const,
  spotlightCountry: null,
  selectedCountry: null,
  hoveredCountry: null,
} as const;

describe("강조 목록을 어떻게 정하는가", () => {
  it("아무것도 없으면 비어 있다 — 다섯 나라가 모두 제 색이다", () => {
    expect(highlightList(idle)).toEqual([]);
  });

  /**
   * ★ **뉴스 페이지에서 나라를 고르면 나머지가 물러난다** (2026-09-22 오너 보고 — *"랜딩
   * 페이지의 지구본에는 적용되어 있는데 뉴스 페이지 지구본은 안 되어 있다"*).
   *
   * <p>이 단언이 없으면 `select()`가 목록을 채우지 않아도 아무 테스트도 빨개지지 않는다 —
   * 실제로 그 상태로 있었다.
   */
  it("★ 고른 나라가 목록에 들어간다 — 나머지는 흐려진다", () => {
    expect(highlightList({ ...idle, selectedCountry: "kr" })).toEqual(["kr"]);
  });

  it("랜딩이 비추는 나라도 같은 자리로 들어간다", () => {
    expect(highlightList({ ...idle, spotlightCountry: "us" })).toEqual(["us"]);
  });

  /**
   * ★ **고른 나라를 보면서 다른 나라를 가리킬 수 있다** — `/news`의 지구본은 조작 대상이다.
   * 가리킨 나라까지 물러나면 커서가 닿은 것이 물러나는 그림이 되고, 손이 닿았다는 신호가
   * 테두리 0.2px만 남는다(`targetLineWidth`).
   */
  it("★ 고른 나라를 보면서 가리킨 나라는 함께 밝다", () => {
    expect(highlightList({ ...idle, selectedCountry: "kr", hoveredCountry: "us" })).toEqual([
      "kr",
      "us",
    ]);
  });

  /**
   * 목록이 그대로 서명에 이어 붙으므로(`globeRenderSignature`) `kr`과 `kr,kr`이 다른 문자열이
   * 된다. 중복을 남기면 고른 나라에 커서를 올렸다 뗄 때마다 지구본 전체를 다시 그린다.
   */
  it("고른 나라를 가리켜도 두 번 들어가지 않는다", () => {
    expect(highlightList({ ...idle, selectedCountry: "kr", hoveredCountry: "kr" })).toEqual(["kr"]);
  });

  /** 고르지 않았을 때의 호버는 강조가 아니다 — `countryPaint`가 glow로 따로 답한다. */
  it("고른 나라가 없으면 가리킴만으로는 아무도 흐려지지 않는다", () => {
    expect(highlightList({ ...idle, hoveredCountry: "jp" })).toEqual([]);
  });

  /**
   * ★ **업종 행이 가장 세다**(005 FR-023). 그 목록은 "이 업종 토픽이 있는 나라"라는 답이고,
   * 고른 나라를 섞으면 답에 없는 나라가 함께 밝아진다.
   */
  it("★ 업종 행 강조가 고름·비춤을 덮는다", () => {
    expect(
      highlightList({
        highlightedCountries: ["us", "de"],
        spotlightCountry: "cn",
        selectedCountry: "kr",
        hoveredCountry: "jp",
      }),
    ).toEqual(["us", "de"]);
  });

  /**
   * ⚠️ **업종 행에서는 가리킴을 빼 주지 않는다.** 목록 밖을 가리켰다고 밝히면 커서가 답을
   * 뒤집는다 — 흐림이 이기는 이유는 `light.ts`의 `countryPaint` 주석에 있다.
   */
  it("업종 행 강조 중에는 목록 밖을 가리켜도 들어오지 않는다", () => {
    expect(
      highlightList({ ...idle, highlightedCountries: ["us"], hoveredCountry: "jp" }),
    ).toEqual(["us"]);
  });
});
