import { describe, expect, it } from "vitest";
import { COUNTRY_FILL_ALPHA } from "../light";
import { shouldLabelCountry } from "../render";

/**
 * 지구본이 나라를 어떻게 다루는가 (2026-09-15 오너 요청) — 캔버스가 아니라 **판단**을 잰다.
 *
 * <p>jsdom에는 캔버스 렌더가 없으므로 그림 자체는 브라우저 실측이 본다. 여기서는 그림을 정하는
 * 두 가지 결정만 고정한다: 얼마나 진하게 칠하는가와, 코드를 적을 것인가.
 */
describe("열람국을 얼마나 진하게 칠하는가", () => {
  /**
   * ⚠️ **토픽 수로 가르던 단언 넷이 2026-09-18에 사라졌다.**
   *
   * <p>`countryFillAlpha`가 오늘 토픽이 없는 나라를 18%로 칠해 "열람 대상이지만 볼 것이
   * 없다"를 말했다(2026-09-15 오너 요청 — *"토픽 있는 국가와 없는 국가의 시각 차이가 명확하지
   * 않다"*). 영토가 국기로 덮이면서 그 장치가 <b>국기를 희석하는 값</b>이 되었고, 오너가
   * *"국기들은 토픽 수 상관 없이 잘 보이도록"*으로 걷기로 했다. 함수도 함께 사라졌다.
   *
   * <p><b>남은 단언은 상호작용뿐이다.</b> 비추는 나라와 물러난 나라의 차이는 여전히 채움이
   * 말한다(005 FR-004·023) — 그건 희석이 아니라 후퇴라서 국기에도 성립한다.
   */
  it("평상시 국기는 제 색이다 — 흐리면 흐린 국기가 아니라 다른 색이 된다", () => {
    expect(COUNTRY_FILL_ALPHA.rest).toBe(1);
  });

  /**
   * ★ **비추는 나라와 나머지는 갈린다** (005 FR-004·023). 랜딩이 나라를 하나씩 비출 때
   * 나머지가 물러나지 않으면 목록에서 나라를 넘겨도 지구본이 가만히 있는 것처럼 보인다.
   */
  it("★ 물러난 나라는 확실히 옅다 — 대비로 강조한다", () => {
    expect(COUNTRY_FILL_ALPHA.dimmed).toBeLessThan(COUNTRY_FILL_ALPHA.rest);
    expect(COUNTRY_FILL_ALPHA.dimmed).toBeLessThanOrEqual(COUNTRY_FILL_ALPHA.rest / 2);
  });

  /**
   * 가리킴과 고름은 <b>테두리</b>가 말한다(`targetLineWidth`의 굵기와 번짐). 채움이 같은 말을
   * 한 번 더 하면 국기가 상태에 따라 색이 변하는 그림이 된다.
   */
  it("가리켜도 채움은 그대로다 — 그 신호는 테두리가 맡는다", () => {
    expect(COUNTRY_FILL_ALPHA.focus).toBe(COUNTRY_FILL_ALPHA.rest);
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
   *
   * <p>⚠️ <b>`rest < focus`는 2026-09-18에 빠졌다.</b> 그 둘이 같아진 것이 의도이기 때문이다
   * (오너 요청 — *"국기들은 토픽 수 상관 없이 잘 보이도록"*). 가리킴과 고름은 테두리가 말하고,
   * 채움이 지는 물음은 <b>"지금 주인공인가"</b> 하나만 남았다. 셋을 다시 갈라야 한다면 채움이
   * 아니라 국기 위에 덮는 층으로 해야 한다.
   */
  it("흐림이 기본보다 옅다 — 물러난 나라가 더 밝아지지 않는다", () => {
    expect(COUNTRY_FILL_ALPHA.dimmed).toBeLessThan(COUNTRY_FILL_ALPHA.rest);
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
