import { afterEach, describe, expect, it, vi } from "vitest";
import type { Quote } from "../merge";
import type { QuoteTransport, QuoteTransportOptions } from "../transport";
import {
  ingestQuote,
  releaseQuote,
  resetQuotes,
  retainQuote,
  setQuoteTransportFactory,
  useQuoteStore,
} from "../quoteStore";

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

/** 실제로 요청을 보내지 않고 **무엇이 불렸는지만** 기록하는 전송 계층. */
function fakeTransport() {
  const log = { started: 0, stopped: 0, subscriptions: [] as number[][] };
  let push: ((q: Quote) => void) | null = null;
  let setStale: ((stale: boolean) => void) | null = null;

  const factory = (options: QuoteTransportOptions): QuoteTransport => {
    push = options.onQuote;
    setStale = options.onStale;
    return {
      start: () => void (log.started += 1),
      stop: () => void (log.stopped += 1),
      setSubscriptions: (ids) => void log.subscriptions.push([...ids]),
    };
  };

  return {
    log,
    install: () => setQuoteTransportFactory(factory),
    push: (q: Quote) => push?.(q),
    setStale: (stale: boolean) => setStale?.(stale),
  };
}

const quotes = () => useQuoteStore.getState().quotes;

afterEach(() => resetQuotes());

describe("quoteStore — 현재가의 단일 소유자", () => {
  /**
   * ★ REST 초기 조회와 푸시의 순서 역전. 상세 응답이 느린 왕복 끝에 도착했을 때 이미 반영된
   * 더 최신 값을 덮으면, 화면의 현재가가 뒤로 갔다가 다시 앞으로 간다.
   */
  it("늦게 도착한 스냅샷이 더 최신 값을 덮지 않는다", () => {
    ingestQuote(quote({ asOf: "2026-09-13T07:00:05Z", price: 210 }));
    ingestQuote(quote({ asOf: "2026-09-13T07:00:00Z", price: 200 }));

    expect(quotes().get(5)?.price).toBe(210);
  });

  /**
   * ★ 중복 이벤트가 리렌더를 부르지 않는 지점. 스토어가 새 `Map`으로 갈아 끼우면 값이 하나도
   * 안 바뀌었는데 구독자 전부가 깨어난다.
   */
  it("같은 값이 다시 오면 스토어를 건드리지 않는다", () => {
    ingestQuote(quote());
    const before = quotes();

    ingestQuote(quote());

    expect(quotes()).toBe(before);
    expect(quotes().get(5)).toBe(before.get(5));
  });

  it("값이 바뀌면 Map을 새로 만든다 — 셀렉터가 알아차려야 한다", () => {
    ingestQuote(quote({ asOf: "2026-09-13T07:00:00Z" }));
    const before = quotes();

    ingestQuote(quote({ asOf: "2026-09-13T07:00:05Z", price: 210 }));

    expect(quotes()).not.toBe(before);
  });

  /**
   * ★ 같은 종목을 셋이 구독한다 — `PriceHeader`·`OrderPanel`·`MobileOrderBar`다.
   * 각자 폴링하면 한 화면에서 현재가가 갈리고, 그것이 이 스토어를 만든 이유다.
   */
  it("같은 종목을 여럿이 구독해도 전송 계층은 하나다", () => {
    const fake = fakeTransport();
    fake.install();

    retainQuote(5);
    retainQuote(5);
    retainQuote(5);

    expect(fake.log.started).toBe(1);
  });

  it("마지막 구독자가 떠날 때만 멈추고, 들고 있던 값도 버린다", () => {
    const fake = fakeTransport();
    fake.install();

    retainQuote(5);
    retainQuote(5);
    ingestQuote(quote());

    releaseQuote(5);
    expect(fake.log.stopped).toBe(0);
    expect(quotes().has(5)).toBe(true);

    releaseQuote(5);
    expect(fake.log.stopped).toBe(1);
    // 남겨 두면 이 종목으로 되돌아왔을 때 지난 가격이 한 프레임 먼저 뜬다.
    expect(quotes().has(5)).toBe(false);
  });

  it("구독 목록이 바뀌면 전송 계층에 그대로 알린다", () => {
    const fake = fakeTransport();
    fake.install();

    retainQuote(5);
    retainQuote(7);
    releaseQuote(5);

    expect(fake.log.subscriptions).toEqual([[5], [5, 7], [7]]);
  });

  it("전송 계층이 준 값은 스토어를 지나 들어온다", () => {
    const fake = fakeTransport();
    fake.install();
    retainQuote(5);

    fake.push(quote({ price: 222, asOf: "2026-09-13T07:00:10Z" }));

    expect(quotes().get(5)?.price).toBe(222);
  });

  it("구독이 모두 끝나면 지연 표시를 내린다 — 아무도 안 보는 화면에 경고를 남기지 않는다", () => {
    const fake = fakeTransport();
    fake.install();
    retainQuote(5);

    fake.setStale(true);
    expect(useQuoteStore.getState().stale).toBe(true);

    releaseQuote(5);
    expect(useQuoteStore.getState().stale).toBe(false);
  });

  it("지연 표시가 같은 값으로 다시 와도 스토어를 건드리지 않는다", () => {
    const setStale = useQuoteStore.getState().setStale;
    const listener = vi.fn();
    const unsubscribe = useQuoteStore.subscribe(listener);

    setStale(false);

    expect(listener).not.toHaveBeenCalled();
    unsubscribe();
  });
});
