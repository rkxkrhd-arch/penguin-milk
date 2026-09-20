import { describe, expect, it } from "vitest";
import { mergeQuote, type Quote, type StoredQuote } from "../merge";

function quote(over: Partial<Quote> = {}): Quote {
  return {
    companyId: 5,
    price: 200,
    currency: "USD",
    asOf: "2026-09-13T07:00:00Z",
    delayedMinutes: 15,
    changePct: 2.4,
    prevClose: 195.31,
    ...over,
  };
}

/** `prev` 자리에 넣을 값은 반드시 병합을 한 번 지나야 한다 — `asOfMs`가 거기서 붙는다. */
function stored(over: Partial<Quote> = {}): StoredQuote {
  return mergeQuote(undefined, quote(over))!;
}

describe("mergeQuote — 시세 병합 판정", () => {
  /**
   * ★ 순서 역전. REST 초기 조회가 소켓·폴링보다 늦게 도착하는 것이 이 프로젝트에서 실제로
   * 일어나는 경로다(상세 응답은 폴링이 없어 왕복이 길다). 판정을 "마지막에 온 것이 최신"으로
   * 되돌리는 변경이 여기서 걸린다.
   */
  it("asOf가 더 이른 값은 채택하지 않는다", () => {
    const prev = stored({ asOf: "2026-09-13T07:00:05Z", price: 210 });
    const merged = mergeQuote(prev, quote({ asOf: "2026-09-13T07:00:00Z", price: 200 }));

    expect(merged).toBe(prev);
    expect(merged?.price).toBe(210);
  });

  it("asOf가 더 늦은 값은 채택한다", () => {
    const prev = stored({ asOf: "2026-09-13T07:00:00Z", price: 200 });
    const merged = mergeQuote(prev, quote({ asOf: "2026-09-13T07:00:05Z", price: 210 }));

    expect(merged).not.toBe(prev);
    expect(merged?.price).toBe(210);
    expect(merged?.asOfMs).toBe(Date.parse("2026-09-13T07:00:05Z"));
  });

  /**
   * ★ 중복 이벤트. 폴링 주기(5초)와 파이프라인 배치 주기(5초)가 같아서 같은 값이 반복해서
   * 도착한다. **참조까지 같아야** 구독자가 다시 그리지 않는다 — 값만 같고 새 객체를 만들면
   * `Object.is` 비교가 깨져 5초마다 화면 전체가 다시 그려진다.
   */
  it("같은 asOf가 다시 오면 기존 참조를 그대로 돌려준다", () => {
    const prev = stored();
    expect(mergeQuote(prev, quote())).toBe(prev);
  });

  /**
   * ★ 같은 초 안의 두 번째 체결. **원천이 주는 시각이 초 단위다** — 한국투자증권 실시간 체결가가
   * `HHMMSS`로 온다. 거래가 활발한 종목은 한 초에 체결이 여러 번 나고 전부 같은 `asOf`를 단다.
   *
   * 이것을 물리치면 **그 초의 첫 체결가에서 화면이 멈춘다.** 다음 초가 올 때까지 가격이 굳는데,
   * 거래가 뜸한 종목이면 몇 분일 수도 있다. 2026-09-17까지 실제로 그렇게 동작했다.
   */
  it("같은 asOf에 다른 값이 오면 새 값을 채택한다 — 같은 초에 체결이 또 난 것이다", () => {
    const prev = stored({ price: 200 });

    const merged = mergeQuote(prev, quote({ price: 999 }));

    expect(merged).not.toBe(prev);
    expect(merged?.price).toBe(999);
    expect(merged?.asOfMs).toBe(prev.asOfMs);
  });

  it("같은 asOf에 등락률만 달라져도 채택한다", () => {
    const prev = stored({ changePct: 2.4 });

    expect(mergeQuote(prev, quote({ changePct: 2.9 }))?.changePct).toBe(2.9);
  });

  /** 같은 초를 받아들이게 되었다고 해서 **더 이른 값까지 받아들이면 안 된다.** */
  it("같은 초를 받아들여도 더 이른 asOf는 여전히 물리친다", () => {
    const prev = stored({ asOf: "2026-09-13T07:00:05Z", price: 210 });

    expect(mergeQuote(prev, quote({ asOf: "2026-09-13T07:00:04Z", price: 999 }))).toBe(prev);
  });

  /**
   * `NaN`이 한 번 들어와 `asOfMs`에 박히면 그 뒤의 모든 비교가 거짓이 되어 **숫자가 영영
   * 멈춘다.** 화면은 멀쩡해 보이므로 눈으로는 못 잡는다.
   */
  it("asOf를 못 읽는 값은 채택하지 않는다", () => {
    const prev = stored({ price: 200 });

    expect(mergeQuote(prev, quote({ asOf: "어제" }))).toBe(prev);
    expect(mergeQuote(undefined, quote({ asOf: "어제" }))).toBeUndefined();
  });

  it("들고 있는 값이 없으면 그대로 채택한다", () => {
    const merged = mergeQuote(undefined, quote({ price: 200 }));

    expect(merged?.price).toBe(200);
    expect(merged?.asOfMs).toBe(Date.parse("2026-09-13T07:00:00Z"));
  });
});
