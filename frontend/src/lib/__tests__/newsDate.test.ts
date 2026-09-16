import { afterEach, describe, expect, it, vi } from "vitest";
import { dateOrNull, shiftDate, todayIsoKst } from "../newsDate";

/**
 * 009 US2 — `?date=` 진입값 검사 (S24 · FR-017 · `plan-serving.md §S7`).
 *
 * <p>여기서 통과한 문자열은 <b>그대로</b> 요청 URL과 캐시 키에 실린다(`newsQuery`). 그래서 이 함수가
 * 느슨하면 서버가 400을 내고(네 조회가 통째로 죽는다), 고쳐 주면 같은 날이 두 가지 키를 갖는다.
 * 둘 다 안 되므로 엄격하게 받고 아니면 `null`(=오늘)이다.
 */
describe("dateOrNull", () => {
  it("YYYY-MM-DD를 그대로 돌려준다", () => {
    expect(dateOrNull("2020-03-13")).toBe("2020-03-13");
  });

  it("없으면 null — 화면은 오늘로 연다", () => {
    expect(dateOrNull(null)).toBe(null);
    expect(dateOrNull("")).toBe(null);
  });

  /** ★ 정규식은 통과하지만 달력에 없는 날. 서버의 `LocalDate.parse`가 400을 낸다. */
  it("★ 달력에 없는 날은 거른다", () => {
    expect(dateOrNull("2026-02-30")).toBe(null);
    expect(dateOrNull("2026-13-01")).toBe(null);
    expect(dateOrNull("2026-04-31")).toBe(null);
    expect(dateOrNull("2026-00-10")).toBe(null);
  });

  it("윤년은 달력이 안다", () => {
    expect(dateOrNull("2024-02-29")).toBe("2024-02-29");
    expect(dateOrNull("2026-02-29")).toBe(null);
  });

  /** ★ 느슨한 표기를 고쳐 주지 않는다 — 고쳐 주면 같은 날이 캐시 키를 둘 갖는다. */
  it("★ 자릿수가 모자라거나 시각이 붙은 것은 받지 않는다", () => {
    expect(dateOrNull("2026-1-5")).toBe(null);
    expect(dateOrNull("2026-09-16T00:00")).toBe(null);
    expect(dateOrNull("2026/09/16")).toBe(null);
    expect(dateOrNull(" 2026-09-16")).toBe(null);
    expect(dateOrNull("20260916")).toBe(null);
  });
});

/** 달·해 경계와 윤년을 넘는다 — `◀ ▶`가 매일 한 번씩 밟는 길이다. */
describe("shiftDate", () => {
  it("하루 앞뒤", () => {
    expect(shiftDate("2020-03-13", -1)).toBe("2020-03-12");
    expect(shiftDate("2020-03-13", 1)).toBe("2020-03-14");
  });

  it("달과 해를 넘는다", () => {
    expect(shiftDate("2020-03-01", -1)).toBe("2020-02-29"); // 윤년
    expect(shiftDate("2021-03-01", -1)).toBe("2021-02-28");
    expect(shiftDate("2020-12-31", 1)).toBe("2021-01-01");
    expect(shiftDate("2020-01-01", -1)).toBe("2019-12-31");
  });

  it("두 자리로 채운다 — 채우지 않으면 `dateOrNull`이 되읽기를 거부한다", () => {
    expect(shiftDate("2020-01-09", 1)).toBe("2020-01-10");
    expect(dateOrNull(shiftDate("2020-01-31", 1))).toBe("2020-02-01");
  });
});

/**
 * ★ 오늘은 <b>서울 달력</b>이다. 서버의 오늘(`NewsDateResolver`)이 KST라서 브라우저 로컬 날짜를 쓰면
 * 미국 저녁 사용자에게 `▶`가 하루 이르게 막히고 `오늘로`가 서버와 다른 날을 가리킨다.
 */
describe("todayIsoKst", () => {
  afterEach(() => vi.useRealTimers());

  it("★ UTC로는 아직 16일 저녁인데 서울은 17일이다", () => {
    expect(todayIsoKst(new Date("2026-09-16T16:30:00Z"))).toBe("2026-09-17");
  });

  it("UTC 자정 직전은 서울에서 이미 다음 날이다 — 해를 넘겨도 같다", () => {
    expect(todayIsoKst(new Date("2026-12-31T15:00:00Z"))).toBe("2027-01-01");
    expect(todayIsoKst(new Date("2026-12-31T14:59:59Z"))).toBe("2026-12-31");
  });

  it("인자가 없으면 지금이다", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-09-16T03:00:00Z"));
    expect(todayIsoKst()).toBe("2026-09-16");
  });
});
