import { describe, expect, it } from "vitest";
import { COUNTRY_LABEL, COUNTRY_ORDER } from "../country";
import { INDUSTRY_LABEL } from "../industry";
import {
  NO_FILTERS,
  PERIODS,
  asOfOrNull,
  clearedFilters,
  companyIdOrNull,
  hasFilters,
  searchParams,
  type SearchFilterState,
} from "../search";

/**
 * 006 US2 — 필터를 쿼리로 바꾸는 규칙(FR-005·FR-014).
 *
 * <p>이 함수가 요청 URL과 캐시 키를 <b>함께</b> 만든다. 그래서 여기가 틀리면 둘 중 하나가 아니라
 * 둘 다 틀린다 — 대신 갈릴 수는 없다.
 */
describe("searchParams", () => {
  const filters = (over: Partial<SearchFilterState> = {}): SearchFilterState => ({
    ...NO_FILTERS,
    ...over,
  });

  /**
   * <b>기본 전체는 파라미터를 안 보낸다</b>(FR-005). `period=all`을 실어 보내도 서버는 같게
   * 동작하지만, 빈 값과 기본값을 구별하지 않으면 캐시 키가 두 가지로 갈려 같은 조건을 두 번 부른다.
   */
  it("필터가 없으면 q만 실린다", () => {
    expect(searchParams("반도체", filters())).toBe("q=%EB%B0%98%EB%8F%84%EC%B2%B4");
  });

  it("걸린 필터만 실린다", () => {
    expect(searchParams("반도체", filters({ period: "1w", country: "kr" })))
      .toBe("q=%EB%B0%98%EB%8F%84%EC%B2%B4&period=1w&country=kr");
  });

  it("업종·종목 스코프·날짜도 실린다", () => {
    const query = searchParams("금리", filters({ industry: "finance", companyId: 7, date: "2026-08-30" }));

    expect(query).toContain("industry=finance");
    expect(query).toContain("companyId=7");
    expect(query).toContain("date=2026-08-30");
  });

  /**
   * `null`은 <b>빈 문자열이 아니다.</b> `country=`가 실려 나가면 서버가 계약 enum에 없는 값으로
   * 400을 낸다 — 필터를 해제했을 뿐인데 검색이 실패한다.
   */
  it("해제한 필터는 빈 값으로도 실리지 않는다", () => {
    const query = searchParams("반도체", filters({ country: null, industry: null }));

    expect(query).not.toContain("country");
    expect(query).not.toContain("industry");
  });

  /** `companyId: 0`은 없음이 아니다 — falsy로 판정하면 id가 0인 종목의 스코프가 조용히 사라진다. */
  it("companyId 0도 실린다", () => {
    expect(searchParams("반도체", filters({ companyId: 0 }))).toContain("companyId=0");
  });

  /** 검색어는 인코딩된다 — 공백·특수문자를 그대로 붙이면 쿼리가 깨진다. */
  it("검색어를 인코딩한다", () => {
    expect(searchParams("미국 금리", filters())).toBe("q=%EB%AF%B8%EA%B5%AD+%EA%B8%88%EB%A6%AC");
  });

  /** 같은 조건이면 같은 문자열이어야 한다 — 아니면 캐시가 매번 새 칸을 만든다. */
  it("같은 필터는 같은 문자열을 만든다", () => {
    const a = searchParams("반도체", filters({ period: "1m", country: "us" }));
    const b = searchParams("반도체", filters({ period: "1m", country: "us" }));

    expect(a).toBe(b);
  });
});

/**
 * 기준 시점(006 FR-017 · 009 FR-053) — 과거 모의투자 세션에서 들어올 때.
 *
 * <p>이 세 묶음이 지키는 것은 하나다: <b>기준 시점은 사용자가 풀 수 없다.</b> 풀리는 순간
 * 2020년 세션을 보던 사람 앞에 2026년 기사가 뜨고, 그것이 이 기능이 막으려던 장면이다.
 */
describe("기준 시점", () => {
  const filters = (over: Partial<SearchFilterState> = {}): SearchFilterState => ({
    ...NO_FILTERS,
    ...over,
  });

  it("쿼리에 실린다", () => {
    expect(searchParams("amd", filters({ asOf: "2020-06-20", period: "1m" })))
      .toBe("q=amd&period=1m&asOf=2020-06-20");
  });

  /**
   * <b>전체 해제가 기준 시점을 남긴다.</b> `NO_FILTERS`를 그대로 넣으면 해제 버튼 하나로
   * 세션 밖 기사가 들어온다.
   */
  it("전체 해제해도 기준 시점은 남는다", () => {
    const cleared = clearedFilters(filters({ asOf: "2020-06-20", period: "1w", country: "us" }));

    expect(cleared.asOf).toBe("2020-06-20");
    expect(cleared.period).toBe("all");
    expect(cleared.country).toBeNull();
  });

  it("세션 밖에서는 전체 해제가 지금 그대로다", () => {
    expect(clearedFilters(filters({ period: "1w" }))).toEqual(NO_FILTERS);
  });

  /**
   * <b>해제할 것이 있는가</b>에 기준 시점은 세지 않는다. 세면 사건 창 밖으로 나가 0건이 됐을 때
   * 풀 수 없는 것을 풀라고 안내하게 된다.
   */
  it("해제 대상을 세는 판정에는 들어가지 않는다", () => {
    expect(hasFilters(filters({ asOf: "2020-06-20" }))).toBe(false);
    expect(hasFilters(filters({ asOf: "2020-06-20", period: "1m" }))).toBe(true);
  });
});

/**
 * `?asOf=` 진입(FR-017).
 *
 * <p><b>`companyIdOrNull`과 반대다.</b> 그쪽은 이상한 값을 버리고 열었지만(스코프는 덤이다),
 * 기준 시점은 막는 장치라 조용히 버리면 현재 기사가 뜬다. 그래서 그대로 넘겨 서버가 400을
 * 내게 둔다 — 요란하게 실패하는 쪽이 낫다.
 */
describe("asOfOrNull", () => {
  it("값이 있으면 그대로 넘긴다", () => {
    expect(asOfOrNull("2020-06-20")).toBe("2020-06-20");
  });

  it("없거나 빈 값이면 null이다", () => {
    expect(asOfOrNull(null)).toBeNull();
    expect(asOfOrNull("")).toBeNull();
    expect(asOfOrNull("   ")).toBeNull();
  });

  /** 이상한 값을 버리지 않는다 — 버리면 막으려던 것이 그대로 새어 나간다. */
  it("형식이 틀려도 버리지 않는다", () => {
    expect(asOfOrNull("어제")).toBe("어제");
    expect(asOfOrNull("2020-13-45")).toBe("2020-13-45");
  });
});

describe("hasFilters", () => {
  it("아무것도 없으면 false", () => {
    expect(hasFilters(NO_FILTERS)).toBe(false);
  });

  /** 0건 안내가 이 판정으로 갈린다 — 하나라도 걸려 있으면 "해제해 보세요"다(FR-009). */
  it.each([
    ["period", { period: "1w" as const }],
    ["country", { country: "kr" as const }],
    ["industry", { industry: "finance" as const }],
    ["companyId", { companyId: 7 }],
    ["date", { date: "2026-08-30" }],
  ])("%s 하나만 걸려도 true", (_name, over) => {
    expect(hasFilters({ ...NO_FILTERS, ...over })).toBe(true);
  });
});

/** `?companyId=` 진입(FR-014). */
describe("companyIdOrNull", () => {
  it("정수면 그 값이다", () => {
    expect(companyIdOrNull("7")).toBe(7);
    expect(companyIdOrNull("0")).toBe(0);
  });

  it("없으면 null이다", () => {
    expect(companyIdOrNull(null)).toBeNull();
  });

  /**
   * <b>잘못된 값이면 스코프 없이 연다.</b> 그대로 서버에 넘기면 400이 되어 검색 자체가 실패한다 —
   * 링크 하나가 잘못됐다고 결과 목록을 잃는 것은 나쁜 거래다.
   *
   * <p>`Number("")`는 0, `Number(" 1 ")`은 1, `Number("1e3")`은 1000이다. `Number`로 판정하면
   * 그 셋이 조용히 통과해 엉뚱한 종목의 스코프가 걸린다.
   */
  it.each(["", " ", "abc", "1.5", "-1", "1e3", " 7 ", "7px", "NaN", "Infinity"])(
    "`%s`는 스코프 없이 연다",
    (raw) => {
      expect(companyIdOrNull(raw)).toBeNull();
    },
  );

  /**
   * 안전 정수 범위를 넘는 값도 버린다. 정수 표기 검사만으로는 통과하는데, `Number()`가
   * `1e+22`가 되고 `String()`이 <b>지수 표기</b>를 내보내 `companyId=1e%2B22`로 실린다.
   * 서버의 `Long` 바인딩이 깨져 <b>검색 전체가 400</b>이다 — 스코프만 무시하려던 함수가
   * 검색을 죽인다(코드리뷰 2026-09-02).
   */
  it.each(["9".repeat(22), "9007199254740993", "1" + "0".repeat(20)])(
    "안전 정수를 넘는 `%s`는 스코프 없이 연다",
    (raw) => {
      expect(companyIdOrNull(raw)).toBeNull();
    },
  );

  /** 경계는 살린다 — 실제 id는 이 근처에 갈 일이 없지만 규칙이 임의로 좁아지면 안 된다. */
  it("안전 정수 최대값은 통과한다", () => {
    expect(companyIdOrNull(String(Number.MAX_SAFE_INTEGER))).toBe(Number.MAX_SAFE_INTEGER);
  });

  /** 걸러진 값이 쿼리에 지수 표기로 실리지 않는 것까지 본다 — 그게 이 검사의 목적이다. */
  it("걸러진 값은 쿼리에 실리지 않는다", () => {
    const query = searchParams("반도체", {
      ...NO_FILTERS,
      companyId: companyIdOrNull("9".repeat(22)),
    });

    expect(query).not.toContain("companyId");
    expect(query).not.toMatch(/e\+/i);
  });
});

/**
 * 라벨 표는 계약 enum을 <b>빠짐없이</b> 덮어야 한다. 빠지면 그 선택지는 칩이 안 그려져
 * 사용자가 고를 수 없고, 에러도 나지 않아 아무도 모른다.
 */
describe("필터 선택지", () => {
  it("기간 칩이 계약 enum 4개다", () => {
    expect(PERIODS.map((period) => period.value)).toEqual(["all", "3m", "1m", "1w"]);
  });

  it("국가 라벨이 COUNTRY_ORDER를 모두 덮는다", () => {
    for (const code of COUNTRY_ORDER) {
      expect(COUNTRY_LABEL[code]).toBeTruthy();
    }
    expect(Object.keys(COUNTRY_LABEL)).toHaveLength(COUNTRY_ORDER.length);
  });

  it("업종 라벨이 6개다 — 계약 Industry enum", () => {
    expect(Object.keys(INDUSTRY_LABEL)).toEqual([
      "semiconductor",
      "auto",
      "oil",
      "finance",
      "telecom",
      "renewable",
    ]);
  });
});
