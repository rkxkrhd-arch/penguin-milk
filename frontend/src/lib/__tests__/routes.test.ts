import { describe, expect, it } from "vitest";
import {
  canonicalCompanyId,
  companyHref,
  screenerHref,
  selectedCompanyId,
} from "../routes";

/**
 * 주식 화면의 주소 (2026-09-16 · `app/stocks/page.tsx`).
 *
 * <p><b>목록과 상세가 한 주소를 쓴다.</b> 종목을 고르는 것이 화면을 옮기는 일이 아니라
 * 이 화면의 조건 하나를 바꾸는 일이 되면서, 업종·정렬과 종목이 같은 자리에 실린다.
 *
 * <p>여기서 지키는 것은 셋이다 — <b>적히는 순서</b>(흔들리면 같은 화면을 가리키는 주소가
 * 여러 벌이 된다), <b>싣지 않는 축</b>(`?industry=undefined`는 400이다), 그리고
 * <b>알아볼 수 없는 종목은 목록으로 떨어진다</b>는 것.
 */
describe("companyHref — 그 종목을 연 주소", () => {
  it("필터가 없으면 종목만 싣는다", () => {
    expect(companyHref(42)).toBe("/stocks?company=42");
  });

  /**
   * ★ 순서가 고정이다 — 업종 → 정렬 → 종목.
   *
   * 레일이 만드는 주소가 바로 이것이고, 순서가 흔들리면 같은 화면을 가리키는 주소가 여러
   * 벌이 되어 공유 링크와 테스트가 갈린다.
   */
  it("업종·정렬·종목을 정해진 차례로 싣는다", () => {
    expect(companyHref(7, { industry: "auto", sort: "per" })).toBe(
      "/stocks?industry=auto&sort=per&company=7",
    );
  });

  /** ★ 값이 없는 축은 **아예 적지 않는다** — `?sort=undefined`가 서버에 가면 400이다. */
  it("빈 축은 주소에 적지 않는다", () => {
    expect(companyHref(7, { industry: "auto" })).toBe("/stocks?industry=auto&company=7");
    expect(companyHref(7, { sort: "per" })).toBe("/stocks?sort=per&company=7");
  });
});

describe("screenerHref — 목록으로 돌아가는 주소", () => {
  /**
   * ★ **종목을 싣지 않는 것이 이 함수의 뜻이다.** 같은 화면이 종목을 지운 채 열린다 —
   * 실리면 `목록으로`가 상세를 다시 여는 링크가 된다.
   */
  it("종목을 싣지 않는다", () => {
    expect(screenerHref("finance", "change")).toBe("/stocks?industry=finance&sort=change");
    expect(screenerHref("finance")).toBe("/stocks?industry=finance");
  });
});

describe("selectedCompanyId — 주소가 지목한 종목", () => {
  const of = (query: string) => selectedCompanyId(new URLSearchParams(query));

  it("고른 종목을 읽는다", () => {
    expect(of("company=42")).toBe(42);
    expect(of("industry=auto&sort=per&company=7")).toBe(7);
  });

  it("종목이 없으면 목록이다", () => {
    expect(of("")).toBeNull();
    expect(of("industry=auto")).toBeNull();
  });

  /**
   * ★ **표기를 정규화된 10진수 하나로 제한한다.**
   *
   * `Number()`로만 보면 아래가 전부 통과해 같은 종목을 가리키는 주소가 여섯 개가 되고,
   * 각각 별개의 쿼리 캐시와 크롤 대상이 된다.
   */
  it.each(["007", "1e3", "0x10", "+5", "5.0", " 5", "0", "-3", "abc", ""])(
    "정규화되지 않은 표기(%s)는 목록으로 떨어뜨린다",
    (raw) => {
      expect(of(`company=${raw}`)).toBeNull();
    },
  );

  /**
   * ★ 자릿수가 많으면 정규식은 통과하지만 `Number`가 정밀도를 잃는다 —
   * 그대로 조회하면 `/api/companies/1e+22`가 나간다.
   */
  it("안전 정수를 넘는 값은 목록으로 떨어뜨린다", () => {
    expect(canonicalCompanyId("9".repeat(22))).toBeNull();
    expect(canonicalCompanyId(String(Number.MAX_SAFE_INTEGER))).toBe(Number.MAX_SAFE_INTEGER);
  });

  /**
   * ★ 만드는 쪽과 읽는 쪽이 같은 글자를 쓴다.
   *
   * 파라미터 이름이 갈리면 레일이 만든 링크를 화면이 못 알아보고, 누를 때마다 목록이 열린다.
   */
  it("companyHref가 만든 주소를 그대로 되읽는다", () => {
    const href = companyHref(99, { industry: "oil", sort: "volume" });
    expect(of(href.split("?")[1])).toBe(99);
  });
});
