import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** 스냅샷 재요청이 무엇을 불렀는지 본다. 폴링 테스트와 같은 방식이다. */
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
      return routes.map.get(path);
    },
  },
}));

import {
  RECONNECT_BASE_MS,
  createSocketTransport,
  CLOSE_POLICY_VIOLATION,
  FALLBACK_AFTER_FAILURES,
  SOCKET_PATH,
} from "../socketTransport";
import { STALE_AFTER_FAILURES } from "../transport";
import type { Quote } from "../merge";

/**
 * 가짜 소켓. 실제 서버가 없으므로 열림·메시지·끊김을 테스트가 직접 일으킨다.
 *
 * <p>브라우저의 `WebSocket`과 같은 자리에 꽂으므로 `readyState` 상수와 핸들러 이름을 그대로 맞춘다.
 */
class FakeSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  static instances: FakeSocket[] = [];

  readyState = FakeSocket.CONNECTING;
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: ((event: { code: number }) => void) | null = null;

  constructor(readonly url: string) {
    FakeSocket.instances.push(this);
  }

  send(payload: string): void {
    this.sent.push(payload);
  }

  close(): void {
    this.readyState = FakeSocket.CLOSED;
  }

  /* ── 테스트가 서버 역할을 하는 자리 ── */

  accept(): void {
    this.readyState = FakeSocket.OPEN;
    this.onopen?.();
  }

  deliver(payload: unknown): void {
    this.onmessage?.({ data: JSON.stringify(payload) });
  }

  deliverRaw(data: unknown): void {
    this.onmessage?.({ data });
  }

  /** 끊긴다. 기본값 `1006`은 브라우저가 비정상 종료에 쓰는 코드다. */
  drop(code = 1006): void {
    this.readyState = FakeSocket.CLOSED;
    this.onclose?.({ code });
  }

  /** 마지막으로 올려보낸 메시지. */
  get last(): { op: string; companyIds?: number[] } | undefined {
    const raw = this.sent.at(-1);
    return raw === undefined ? undefined : JSON.parse(raw);
  }
}

function quote(over: Partial<Quote> = {}): Quote {
  return {
    companyId: 1,
    price: 71500,
    currency: "KRW",
    asOf: "2026-09-15T05:12:03Z",
    delayedMinutes: 0,
    changePct: 0.99,
    prevClose: 70800,
    ...over,
  };
}

describe("createSocketTransport — 시세 소켓", () => {
  let quotes: Quote[];
  let stale: boolean[];

  function make() {
    return createSocketTransport({
      onQuote: (q) => quotes.push(q),
      onStale: (s) => stale.push(s),
    });
  }

  /** 열린 소켓 하나를 준비한다. */
  function started(ids: number[] = [1, 7]) {
    const transport = make();
    transport.setSubscriptions(ids);
    transport.start();
    const socket = FakeSocket.instances.at(-1)!;
    socket.accept();
    return { transport, socket };
  }

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("WebSocket", FakeSocket);
    FakeSocket.instances = [];
    routes.map.clear();
    routes.gone.clear();
    routes.called.length = 0;
    quotes = [];
    stale = [];
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("연결은 하나다 — 종목이 여럿이어도 소켓을 하나만 연다", () => {
    started([1, 7, 42]);

    expect(FakeSocket.instances).toHaveLength(1);
    expect(FakeSocket.instances[0].url).toContain(SOCKET_PATH);
  });

  it("열리면 보고 있는 종목 전체를 올려보낸다", () => {
    const { socket } = started([1, 7]);

    expect(socket.last).toEqual({ op: "subscribe", companyIds: [1, 7] });
  });

  /**
   * ★ 종목을 옮길 때 재연결하지 않는다(FR-012). 다시 연결하면 그 틈에 도착한 값을 아무도 받지
   * 못하고, 배포 직후처럼 서버가 바쁠 때 연결이 한꺼번에 몰린다.
   */
  it("종목이 바뀌면 같은 소켓으로 목록을 다시 보낸다", () => {
    const { transport, socket } = started([1]);

    transport.setSubscriptions([1, 42]);

    expect(FakeSocket.instances).toHaveLength(1);
    expect(socket.last).toEqual({ op: "subscribe", companyIds: [1, 42] });
  });

  it("열리기 전에 바뀐 구독은 열리는 순간 통째로 나간다", () => {
    const transport = make();
    transport.setSubscriptions([1]);
    transport.start();
    const socket = FakeSocket.instances.at(-1)!;
    transport.setSubscriptions([1, 7]);
    expect(socket.sent).toHaveLength(0);

    socket.accept();

    expect(socket.last).toEqual({ op: "subscribe", companyIds: [1, 7] });
  });

  it("시세가 오면 그대로 넘긴다 — type은 떼어 낸다", () => {
    const { socket } = started();

    socket.deliver({ type: "quote", ...quote({ companyId: 7, price: 200 }) });

    expect(quotes).toHaveLength(1);
    expect(quotes[0]).toEqual(quote({ companyId: 7, price: 200 }));
    expect(quotes[0]).not.toHaveProperty("type");
  });

  /** 답하지 않으면 서버가 죽은 연결로 보고 정리한다(FR-017). */
  it("생존 확인에 답한다", () => {
    const { socket } = started();

    socket.deliver({ op: "ping" });

    expect(socket.last).toEqual({ op: "pong" });
  });

  /**
   * ★ 자격 없는 종목 하나 때문에 화면 전체가 죽으면 안 된다(FR-016). 거부된 종목만 내리고
   * 나머지는 계속 받는다.
   */
  it("구독이 거부돼도 연결을 끊지 않고 그 종목만 내린다", () => {
    const { transport, socket } = started([1, 99]);

    socket.deliver({ type: "error", code: "SUBSCRIPTION_DENIED", companyIds: [99] });
    socket.deliver({ type: "quote", ...quote({ companyId: 1 }) });
    transport.setSubscriptions([1, 99]);

    expect(socket.readyState).toBe(FakeSocket.OPEN);
    expect(quotes).toHaveLength(1);
  });

  it("계약 밖의 메시지는 흘려보낸다 — 통로를 끊지 않는다", () => {
    const { socket } = started();

    socket.deliverRaw("이건 JSON이 아니다");
    socket.deliver({ type: "무언가" });

    expect(socket.readyState).toBe(FakeSocket.OPEN);
    expect(quotes).toHaveLength(0);
  });

  it("끊기면 다시 붙는다", () => {
    const { socket } = started();

    socket.drop();
    vi.advanceTimersByTime(60_000);

    expect(FakeSocket.instances).toHaveLength(2);
  });

  /**
   * ★ 배포는 머지마다 모든 연결을 한꺼번에 끊는다. 고정 간격이면 전원이 같은 순간에 돌아와
   * 살아난 서버를 다시 눕힌다(FR-024).
   */
  it("재시도 간격을 흩뜨린다 — 두 전송이 같은 시각에 돌아오지 않는다", () => {
    const random = vi.spyOn(Math, "random");

    // 첫 재시도는 기준값의 절반에서 기준값 사이에 흩어진다.
    random.mockReturnValue(0);
    const a = started();
    a.socket.drop();

    random.mockReturnValue(0.99);
    const b = started();
    b.socket.drop();

    const before = FakeSocket.instances.length;
    vi.advanceTimersByTime(RECONNECT_BASE_MS * 0.6);
    expect(FakeSocket.instances.length).toBe(before + 1);

    vi.advanceTimersByTime(RECONNECT_BASE_MS);
    expect(FakeSocket.instances.length).toBe(before + 2);

    random.mockRestore();
  });

  it("연속으로 실패하면 화면에 알린다", () => {
    const { socket } = started();
    let live = socket;

    for (let i = 0; i < STALE_AFTER_FAILURES; i += 1) {
      live.drop();
      vi.advanceTimersByTime(60_000);
      live = FakeSocket.instances.at(-1)!;
    }

    expect(stale).toContain(true);
  });

  it("다시 붙으면 알림을 거둔다", () => {
    const { socket } = started();
    socket.drop();
    vi.advanceTimersByTime(60_000);

    FakeSocket.instances.at(-1)!.accept();

    expect(stale.at(-1)).toBe(false);
  });

  /**
   * ★ 소켓은 지나간 값을 재생하지 않는다(FR-025). 장이 조용하면 다음 틱이 몇 분 뒤라, 스냅샷을
   * 받지 않으면 그때까지 낡은 값이 화면에 남는다.
   */
  it("다시 붙으면 스냅샷을 한 번 받는다", async () => {
    routes.map.set("/api/quotes/1", quote({ companyId: 1 }));
    routes.map.set("/api/quotes/7", quote({ companyId: 7 }));
    const { socket } = started([1, 7]);
    expect(routes.called).toHaveLength(0);

    socket.drop();
    await vi.advanceTimersByTimeAsync(60_000);
    FakeSocket.instances.at(-1)!.accept();
    await vi.waitFor(() => expect(quotes).toHaveLength(2));

    expect(routes.called).toEqual(["/api/quotes/1", "/api/quotes/7"]);
  });

  it("처음 연결에는 스냅샷을 받지 않는다 — 화면이 이미 자기 응답의 값을 들고 있다", () => {
    started([1, 7]);

    expect(routes.called).toHaveLength(0);
  });

  /**
   * ★ 서버의 게이트가 꺼져 있으면 이 경로가 아예 없다. 그때도 기존 조회 경로만으로 전 화면이
   * 동작해야 한다(FR-028). 소켓만 고집하면 시세가 하나도 안 온다.
   */
  it("한 번도 열리지 못하면 폴링으로 내려간다", async () => {
    routes.map.set("/api/quotes/1", quote({ companyId: 1 }));
    const transport = make();
    transport.setSubscriptions([1]);
    transport.start();

    for (let i = 0; i < FALLBACK_AFTER_FAILURES; i += 1) {
      FakeSocket.instances.at(-1)!.drop();
      await vi.advanceTimersByTimeAsync(60_000);
    }

    await vi.waitFor(() => expect(routes.called.length).toBeGreaterThan(0));
    expect(FakeSocket.instances.length).toBeLessThanOrEqual(FALLBACK_AFTER_FAILURES);
    transport.stop();
  });

  /** 한 번이라도 열렸다면 서버가 살아 있다는 뜻이다. 그쪽은 계속 다시 붙는다. */
  it("한 번이라도 열린 뒤라면 폴링으로 내려가지 않는다", async () => {
    const { socket } = started([1]);
    let live = socket;

    for (let i = 0; i < FALLBACK_AFTER_FAILURES + 2; i += 1) {
      live.drop();
      await vi.advanceTimersByTimeAsync(60_000);
      live = FakeSocket.instances.at(-1)!;
    }

    expect(routes.called).toHaveLength(0);
    expect(FakeSocket.instances.length).toBeGreaterThan(FALLBACK_AFTER_FAILURES);
  });

  it("멈추면 다시 붙지 않는다", () => {
    const { transport, socket } = started();

    transport.stop();
    socket.drop();
    vi.advanceTimersByTime(60_000);

    expect(FakeSocket.instances).toHaveLength(1);
  });

  it("멈춘 뒤에 온 값은 버린다", () => {
    const { transport, socket } = started();

    transport.stop();
    socket.deliver({ type: "quote", ...quote() });

    expect(quotes).toHaveLength(0);
  });
/**
   * ★ 서버가 연결 상한을 넘어 이 연결을 끊었다(FR-029). **다시 붙으면 안 된다.**
   *
   * 붙으면 서버가 또 누군가를 밀어내고 밀려난 쪽이 또 붙는다. 탭을 상한보다 많이 연 사람에게서
   * 끊고 붙기가 끝없이 돈다.
   */
  it("상한으로 끊긴 연결은 다시 붙지 않는다", () => {
    const { socket } = started();

    socket.drop(CLOSE_POLICY_VIOLATION);
    vi.advanceTimersByTime(60_000);

    expect(FakeSocket.instances).toHaveLength(1);
    expect(stale.at(-1)).toBe(true);
  });

  it("상한으로 끊겨도 폴링으로 내려가지 않는다 — 통로가 없는 것이 아니다", async () => {
    routes.map.set("/api/quotes/1", quote({ companyId: 1 }));
    const { socket } = started([1]);

    socket.drop(CLOSE_POLICY_VIOLATION);
    await vi.advanceTimersByTimeAsync(60_000);

    expect(routes.called).toHaveLength(0);
  });

  it("보통의 끊김은 그대로 다시 붙는다", () => {
    const { socket } = started();

    socket.drop();
    vi.advanceTimersByTime(60_000);

    expect(FakeSocket.instances).toHaveLength(2);
  });
});
