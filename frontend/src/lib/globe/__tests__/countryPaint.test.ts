import { describe, expect, it } from "vitest";
import { COUNTRY_FILL_ALPHA } from "../light";
import { countryFillAlpha, shouldLabelCountry } from "../render";

/**
 * 지구본이 나라를 어떻게 다루는가 (2026-09-15 오너 요청) — 캔버스가 아니라 **판단**을 잰다.
 *
 * <p>jsdom에는 캔버스 렌더가 없으므로 그림 자체는 브라우저 실측이 본다. 여기서는 그림을 정하는
 * 두 가지 결정만 고정한다: 얼마나 진하게 칠하는가와, 코드를 적을 것인가.
 */
describe("열람국을 얼마나 진하게 칠하는가", () => {
  /**
   * ★ **오늘 볼 것이 있는 나라와 없는 나라가 갈린다.** 오너가 지목한 문제가 *"토픽 있는
   * 국가와 없는 국가의 시각 차이가 명확하지 않다"*였다.
   *
   * <p><b>고른 나라는 여기서 가르지 않는다</b>(2026-09-15). 그 신호는 전적으로 테두리가
   * 맡는다 — 채움까지 갈라 두면 0건인 나라를 골랐을 때 "골랐는데 옅은" 상태와 "오늘 볼 것이
   * 있는" 상태가 같은 세기로 만나 서로를 지운다.
   */
  it("★ 토픽이 있는 나라가 없는 나라보다 진하다", () => {
    expect(countryFillAlpha(false, COUNTRY_FILL_ALPHA.rest)).toBeLessThan(
      countryFillAlpha(true, COUNTRY_FILL_ALPHA.rest),
    );
  });

  /**
   * 오늘 볼 것이 없는 나라도 **칠해진다**. 아무것도 칠하지 않으면 일반 육지와 같아져
   * "고를 수 있는 곳"이라는 사실이 지구본에서 사라진다 — 그때는 하단 목록만이 유일한 단서다.
   */
  it("토픽이 없어도 0이 아니다 — 열람국이라는 사실은 남는다", () => {
    const idle = countryFillAlpha(false, COUNTRY_FILL_ALPHA.rest);
    expect(idle).toBeGreaterThan(0);
    // 다만 토픽이 있는 나라보다는 확실히 옅다 — 그래야 둘이 갈린다.
    expect(idle).toBeLessThan(COUNTRY_FILL_ALPHA.rest / 2);
  });

  /**
   * 호버와 업종 행 강조는 `countryPaint`가 정해서 넘긴다(`light.ts`). 그 값이 여기서 무시되면
   * 업종 통계에 마우스를 올려도 지구본이 반응하지 않는다.
   */
  it("토픽이 있는 나라는 `countryPaint`가 정한 세기를 그대로 쓴다", () => {
    for (const alpha of [COUNTRY_FILL_ALPHA.rest, COUNTRY_FILL_ALPHA.focus, COUNTRY_FILL_ALPHA.dimmed]) {
      expect(countryFillAlpha(true, alpha)).toBe(alpha);
    }
  });

  /**
   * ★ 오늘 볼 것이 없는 나라는 **호버해도 진해지지 않는다**. 그 나라의 세기는 `countryPaint`를
   * 지나지 않으므로, 이 단언이 깨지면 0건인 나라가 마우스만 올려도 토픽이 있는 것처럼 보인다.
   */
  it("★ 토픽이 없으면 호버·강조와 무관하게 같은 세기다", () => {
    for (const alpha of [COUNTRY_FILL_ALPHA.rest, COUNTRY_FILL_ALPHA.focus, COUNTRY_FILL_ALPHA.dimmed]) {
      expect(countryFillAlpha(false, alpha)).toBe(countryFillAlpha(false, 0));
    }
  });
});

/**
 * 채움이 단색에서 국기로 바뀌면서 알파 사다리를 다시 쟀다 (2026-09-17 오너 보고 —
 * *"랜딩 페이지에는 국기가 연하게 보이던데 ... 국기가 잘 보이도록"*).
 */
describe("국기를 얹은 뒤의 알파 사다리", () => {
  /**
   * ★ **흐려진 나라도 국기로 읽혀야 한다.** 단색은 22%로 깔아도 "그 나라 색의 옅은 자국"으로
   * 읽히지만, 국기는 여러 색이 한꺼번에 흐려져 육지 위에서 진흙이 된다. 실제 화면에서 중국의
   * 별과 일본의 원이 사라지는 경계가 이 언저리였다.
   */
  it("★ 흐려진 나라의 알파가 절반 아래로 내려가지 않는다", () => {
    expect(COUNTRY_FILL_ALPHA.dimmed).toBeGreaterThanOrEqual(0.5);
  });

  /**
   * ★ **그래도 대비로 강조한다는 규칙은 지킨다**(005 FR-023). 비추는 나라가 흐려진 나라보다
   * 뚜렷하게 진해야 목록에서 나라를 넘길 때 지구본이 따라 읽힌다. 두 배를 상한이 아니라
   * 하한으로 둔다 — `dimmed`를 더 올리면 여기서 걸린다.
   */
  it("★ 비추는 나라가 흐려진 나라보다 두 배 이상 진하다", () => {
    expect(COUNTRY_FILL_ALPHA.focus / COUNTRY_FILL_ALPHA.dimmed).toBeGreaterThanOrEqual(2);
  });

  /**
   * 흐려진 나라는 기본 상태보다 옅다. 이 순서가 뒤집히면 업종 행에 마우스를 올렸을 때 목록
   * **밖**의 나라가 더 밝아진다.
   */
  it("흐림 < 기본 < 비춤 순서가 유지된다", () => {
    expect(COUNTRY_FILL_ALPHA.dimmed).toBeLessThan(COUNTRY_FILL_ALPHA.rest);
    expect(COUNTRY_FILL_ALPHA.rest).toBeLessThan(COUNTRY_FILL_ALPHA.focus);
  });
});

describe("국가 코드를 적을 것인가", () => {
  /**
   * ★ **묻는 순간에만 적는다**(오너 요청). 다섯을 늘 적어 두면 지구본이 이름표를 단 지도가
   * 되어, 회전하는 구체보다 글자가 먼저 읽혔다.
   */
  it("★ 아무것도 고르거나 가리키지 않으면 한 나라도 적지 않는다", () => {
    for (const code of ["kr", "us", "cn", "jp", "de"] as const) {
      expect(shouldLabelCountry(code, null, null)).toBe(false);
    }
  });

  it("고른 나라에 적는다", () => {
    expect(shouldLabelCountry("kr", "kr", null)).toBe(true);
    expect(shouldLabelCountry("us", "kr", null)).toBe(false);
  });

  it("가리킨 나라에 적는다 — 고르지 않아도 된다", () => {
    expect(shouldLabelCountry("jp", null, "jp")).toBe(true);
  });

  /** 고른 나라를 보면서 다른 나라를 가리킬 수 있다. 그때는 둘 다 적힌다 — 견주는 중이다. */
  it("고른 나라와 가리킨 나라가 다르면 둘 다 적는다", () => {
    expect(shouldLabelCountry("kr", "kr", "us")).toBe(true);
    expect(shouldLabelCountry("us", "kr", "us")).toBe(true);
    expect(shouldLabelCountry("de", "kr", "us")).toBe(false);
  });
});
