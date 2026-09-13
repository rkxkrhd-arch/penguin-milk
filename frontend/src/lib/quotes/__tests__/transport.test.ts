import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 경로별 응답을 갈아끼운다 — 다른 테스트들과 같은 방식이다.
 *
 * `ApiError`까지 여기 두는 이유: `vi.mock`의 공장은 파일 맨 위로 끌어올려지므로 바깥의
 * 클래스 선언을 참조하면 초기화 전에 읽혀 터진다.
 */
const routes = vi.hoisted(() => {
  class FakeApiError extends Error {
    constructor(
      readonly status: number,
      readonly retryable: boolean,
    ) {
      super(`${status}`);
      this.name = "ApiError";
    }
  }

  return {
    ApiError: FakeApiError,
    map: new Map<string, unknown>(),
    /** 재시도해 볼 만한 실패(네트워크 끊김). 구독에서 내리지 않는다. */
    fail: new Set<string>(),
    /** 다시 물어도 같은 답이 오는 실패(404). 구독에서 내려야 한다. */
    gone: new Set<string>(),
    called: [] as string[],
  };
});

vi.mock("@/api/client", () => ({
  ApiError: routes.ApiError,
  api: {
    get: async (path: string) => {
      routes.called.push(path);
      if (routes.gone.has(path)) throw new routes.ApiError(404, false);
      if (routes.fail.has(path)) throw new routes.ApiError(0, true);
      return routes.map.get(path);
    },
  },
}));

import { createPollingTransport, STALE_AFTER_FAILURES } from "../transport";
import type { Quote } from "../merge";

function quote(companyId: number, asOf = "2026-09-13T07:00:00Z"): Quote {
  return {
    companyId,
    price: 200,
    currency: "USD",
    asOf,
    delayedMinutes: 15,
    changePct: 2.4,
    prevClose: 195.31,
  };
}

/** 탭이 가려진 상태를 만든다. jsdom의 `document.hidden`은 읽기 전용이라 다시 정의해야 한다. */
function setHidden(hidden: boolean) {
  Object.defineProperty(document, "hidden", { value: hidden, configurable: true });
  document.dispatchEvent(new Event("visibilitychange"));
}

const calls = (path: string) => routes.called.filter((p) => p === path).length;

let stop: (() => void) | null = null;

beforeEach(() => {
  routes.map.clear();
  routes.fail.clear();
  routes.gone.clear();
  routes.called.length = 0;
  routes.map.set("/api/quotes/5", quote(5));
  routes.map.set("/api/quotes/7", quote(7));
  setHidden(false);
});

afterEach(() => {
  stop?.();
  stop = null;
});

/**
 * 주기가 도는 동안 호출 수를 세면 단언이 시간에 끌려간다 — 느린 머신에서만 빨개지고, 그런
 * 테스트는 곧 아무도 믿지 않게 된다(`AGENTS.md §9`).
 *
 * 그래서 **횟수를 세는 테스트는 주기가 한 번도 돌지 않을 만큼 길게 잡고**, `start()`와
 * 복귀 신호가 곧바로 부르는 것만 센다. 주기가 실제로 반복되는지를 봐야 하는 테스트만
 * {@link FAST}를 쓴다.
 */
const NEVER_REPEATS = 10_000;
const FAST = 20;

function start(
  options: {
    onQuote?: (q: Quote) => void;
    onStale?: (s: boolean) => void;
    intervalMs?: number;
  } = {},
) {
  const transport = createPollingTransport({
    onQuote: options.onQuote ?? (() => {}),
    onStale: options.onStale ?? (() => {}),
    intervalMs: options.intervalMs ?? NEVER_REPEATS,
  });
  stop = () => transport.stop();
  return transport;
}

describe("createPollingTransport — 현재가를 실어 나른다", () => {
  it("구독한 종목마다 부르고 도착한 값을 넘긴다", async () => {
    const onQuote = vi.fn<(quote: Quote) => void>();
    const transport = start({ onQuote });

    transport.setSubscriptions([5, 7]);
    transport.start();

    await vi.waitFor(() => expect(onQuote).toHaveBeenCalledTimes(2));

    const seen = new Set(onQuote.mock.calls.map(([q]) => q.companyId));
    expect(seen).toEqual(new Set([5, 7]));
  });

  it("구독이 없으면 아무것도 부르지 않는다", async () => {
    const transport = start();
    transport.start();

    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(routes.called).toHaveLength(0);
  });

  /**
   * ★ 새 종목은 다음 주기를 기다리지 않는다. 5초짜리 주기에서 첫 값이 5초 뒤에 오면,
   * 종목을 옮긴 사용자는 그동안 이전 화면에서 물려받은 값을 본다.
   */
  it("구독이 늘면 다음 주기를 기다리지 않고 바로 받는다", async () => {
    const transport = start();
    transport.setSubscriptions([5]);
    transport.start();
    await vi.waitFor(() => expect(calls("/api/quotes/5")).toBeGreaterThan(0));

    transport.setSubscriptions([5, 7]);

    await vi.waitFor(() => expect(calls("/api/quotes/7")).toBeGreaterThan(0));
  });

  /**
   * ★ 재연결 뒤 누락 구간. `/api/quotes/{id}`에 `since`가 없어 놓친 구간을 재생할 수 없으므로,
   * 돌아온 순간 **즉시 스냅샷을 한 번 더 받는 것**이 유일한 메우기다. 이 즉시 호출을 지우고
   * 주기에만 맡기는 변경이 여기서 걸린다.
   */
  it("탭이 가려지면 멈추고, 돌아오면 기다리지 않고 한 번 받는다", async () => {
    const transport = start();
    transport.setSubscriptions([5]);
    transport.start();
    await vi.waitFor(() => expect(calls("/api/quotes/5")).toBeGreaterThan(0));

    setHidden(true);
    const whileHidden = calls("/api/quotes/5");
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(calls("/api/quotes/5")).toBe(whileHidden);

    setHidden(false);
    // 주기가 한 번도 돌지 않는 설정이므로, 늘어난 한 번은 **복귀가 부른 것**이다.
    await vi.waitFor(() => expect(calls("/api/quotes/5")).toBe(whileHidden + 1));
  });

  it("네트워크가 돌아오면 즉시 한 번 받는다", async () => {
    const transport = start();
    transport.setSubscriptions([5]);
    transport.start();
    await vi.waitFor(() => expect(calls("/api/quotes/5")).toBeGreaterThan(0));

    const before = calls("/api/quotes/5");
    window.dispatchEvent(new Event("online"));

    await vi.waitFor(() => expect(calls("/api/quotes/5")).toBe(before + 1));
  });

  /**
   * ★ 요청이 떠 있는 동안 들어온 복귀 신호를 버리지 않는다.
   *
   * 날아가 있던 그 요청은 **구간이 끊기기 전에 출발한 것**이라 누락 구간을 메우지 못한다.
   * 쌓임을 막는 `inFlight` 가드가 여기까지 삼키면, 복귀했는데도 다음 주기까지 낡은 값이 남는다.
   */
  it("요청이 떠 있는 동안 온 복귀 신호는 버리지 않고 이어서 받는다", async () => {
    const transport = start();
    transport.setSubscriptions([5]);
    transport.start();
    // 첫 요청이 아직 안 끝난 시점이다 — `await` 없이 바로 신호를 보낸다.
    expect(calls("/api/quotes/5")).toBe(1);

    window.dispatchEvent(new Event("online"));

    await vi.waitFor(() => expect(calls("/api/quotes/5")).toBe(2));
  });

  /** 다만 쌓지는 않는다 — 신호가 세 번 와도 이어서 도는 것은 한 번이다. */
  it("복귀 신호가 몰려 와도 이어서 도는 것은 한 번뿐이다", async () => {
    const transport = start();
    transport.setSubscriptions([5]);
    transport.start();

    window.dispatchEvent(new Event("online"));
    window.dispatchEvent(new Event("online"));
    window.dispatchEvent(new Event("online"));

    await vi.waitFor(() => expect(calls("/api/quotes/5")).toBe(2));
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(calls("/api/quotes/5")).toBe(2);
  });

  it("한 번 실패한 것으로는 알리지 않고, 연속 실패해야 알린다", async () => {
    const onStale = vi.fn();
    routes.fail.add("/api/quotes/5");

    const transport = start({ onStale, intervalMs: FAST });
    transport.setSubscriptions([5]);
    transport.start();

    await vi.waitFor(() => expect(onStale).toHaveBeenCalledWith(true));
    // 첫 실패에서 곧바로 알렸다면 호출 수가 STALE_AFTER_FAILURES보다 앞선다.
    expect(calls("/api/quotes/5")).toBeGreaterThanOrEqual(STALE_AFTER_FAILURES);
  });

  it("실패하다 성공하면 지연 표시를 내린다", async () => {
    const onStale = vi.fn();
    routes.fail.add("/api/quotes/5");

    const transport = start({ onStale, intervalMs: FAST });
    transport.setSubscriptions([5]);
    transport.start();
    await vi.waitFor(() => expect(onStale).toHaveBeenCalledWith(true));

    routes.fail.delete("/api/quotes/5");

    await vi.waitFor(() => expect(onStale).toHaveBeenLastCalledWith(false));
  });

  /** 다시 물어도 같은 답이 오는 것을 5초마다 두드릴 이유가 없다. */
  it("다시 시도해도 소용없는 실패는 구독에서 내린다", async () => {
    routes.gone.add("/api/quotes/7");

    const transport = start({ intervalMs: FAST });
    transport.setSubscriptions([5, 7]);
    transport.start();
    await vi.waitFor(() => expect(calls("/api/quotes/7")).toBe(1));

    const before = calls("/api/quotes/7");
    await vi.waitFor(() => expect(calls("/api/quotes/5")).toBeGreaterThan(2));

    expect(calls("/api/quotes/7")).toBe(before);
  });

  it("멈추면 더 이상 부르지 않는다", async () => {
    const transport = start({ intervalMs: FAST });
    transport.setSubscriptions([5]);
    transport.start();
    await vi.waitFor(() => expect(calls("/api/quotes/5")).toBeGreaterThan(0));

    transport.stop();
    const after = calls("/api/quotes/5");

    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(calls("/api/quotes/5")).toBe(after);
  });

  /** 멈춘 뒤에 도착한 응답이 스토어로 새어 들어가면 아무도 구독하지 않는 값이 남는다. */
  it("멈춘 뒤에 도착한 응답은 버린다", async () => {
    const onQuote = vi.fn();
    const transport = start({ onQuote });
    transport.setSubscriptions([5]);
    transport.start();
    transport.stop();

    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(onQuote).not.toHaveBeenCalled();
  });
});
