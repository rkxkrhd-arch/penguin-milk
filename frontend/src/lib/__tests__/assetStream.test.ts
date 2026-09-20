import { QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ASSET_EVENT,
  ASSET_STREAM_PATH,
  GIVE_UP_AFTER_FAILURES,
  assetStreamOpen,
  releaseAssetStream,
  resetAssetStream,
  retainAssetStream,
} from "../assetStream";
import { qk } from "../queryKeys";

/**
 * 가짜 `EventSource`. 실제 서버가 없으므로 이벤트와 끊김을 테스트가 직접 일으킨다.
 *
 * <p>브라우저와 같은 자리에 꽂으므로 `readyState` 상수와 `addEventListener` 이름을 그대로 맞춘다.
 */
class FakeEventSource {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 2;
  static instances: FakeEventSource[] = [];

  readyState = FakeEventSource.CONNECTING;
  onerror: (() => void) | null = null;
  private readonly listeners = new Map<string, ((event: MessageEvent<string>) => void)[]>();

  constructor(
    readonly url: string,
    readonly init?: EventSourceInit,
  ) {
    FakeEventSource.instances.push(this);
  }

  addEventListener(name: string, handler: (event: MessageEvent<string>) => void): void {
    const bucket = this.listeners.get(name) ?? [];
    bucket.push(handler);
    this.listeners.set(name, bucket);
  }

  close(): void {
    this.readyState = FakeEventSource.CLOSED;
  }

  /* ── 테스트가 서버 역할을 하는 자리 ── */

  /** 값을 하나 내려보낸다. */
  deliver(payload: unknown): void {
    const event = { data: JSON.stringify(payload) } as MessageEvent<string>;
    this.listeners.get(ASSET_EVENT)?.forEach((handler) => handler(event));
  }

  deliverRaw(data: string): void {
    this.listeners.get(ASSET_EVENT)?.forEach((handler) => handler({ data } as MessageEvent<string>));
  }

  /** 브라우저가 스스로 다시 붙는 중. */
  hiccup(): void {
    this.readyState = FakeEventSource.CONNECTING;
    this.onerror?.();
  }

  /** 브라우저가 포기했다. */
  giveUp(): void {
    this.readyState = FakeEventSource.CLOSED;
    this.onerror?.();
  }
}

const WALLET = {
  totalAssetKrw: 10_342_000,
  cashKrw: 4_200_000,
  pnlKrw: 342_000,
  pnlPct: 3.42,
};

describe("자산 통로 — 서버가 밀어 주는 값을 쿼리 캐시에 넣는다", () => {
  let client: QueryClient;

  function live(): FakeEventSource {
    return FakeEventSource.instances.at(-1)!;
  }

  beforeEach(() => {
    vi.stubGlobal("EventSource", FakeEventSource);
    FakeEventSource.instances = [];
    resetAssetStream();
    client = new QueryClient();
  });

  afterEach(() => {
    resetAssetStream();
    vi.unstubAllGlobals();
  });

  it("계약이 정한 경로로 연다 — 세션 쿠키를 함께 보낸다", () => {
    retainAssetStream(client);

    expect(live().url).toBe(ASSET_STREAM_PATH);
    expect(live().init?.withCredentials).toBe(true);
  });

  /**
   * ★ 서버가 `GET /api/wallet`과 <b>같은 함수의 결과</b>를 보낸다. 그래서 사본을 만들지 않고 같은
   * 키에 그대로 넣는다 — 화면은 값이 어디서 왔는지 모른다.
   */
  it("받은 값을 지갑 쿼리 키에 그대로 넣는다", () => {
    retainAssetStream(client);

    live().deliver(WALLET);

    expect(client.getQueryData(qk.wallet)).toEqual(WALLET);
  });

  it("계약 밖의 것이 오면 흘려보낸다 — 통로를 끊지 않는다", () => {
    retainAssetStream(client);

    live().deliverRaw("이건 JSON이 아니다");

    expect(client.getQueryData(qk.wallet)).toBeUndefined();
    expect(assetStreamOpen()).toBe(true);
  });

  /**
   * ★ `useWallet`을 부르는 곳이 셋이다. 각자 열면 한 사람이 연결을 셋 잡는데, 서버의 연결 상한이
   * 100이라 그만큼 다른 사람 자리가 준다.
   */
  it("여럿이 잡아도 통로는 하나다", () => {
    retainAssetStream(client);
    retainAssetStream(client);
    retainAssetStream(client);

    expect(FakeEventSource.instances).toHaveLength(1);
  });

  it("마지막 하나가 놓을 때까지 닫지 않는다", () => {
    retainAssetStream(client);
    retainAssetStream(client);

    releaseAssetStream();
    expect(assetStreamOpen()).toBe(true);

    releaseAssetStream();
    expect(assetStreamOpen()).toBe(false);
  });

  it("닫힌 뒤에 온 값은 캐시에 닿지 않는다", () => {
    retainAssetStream(client);
    const opened = live();

    releaseAssetStream();
    opened.deliver(WALLET);

    expect(client.getQueryData(qk.wallet)).toBeUndefined();
  });

  /**
   * ★ 브라우저가 알아서 다시 붙는 것이 SSE를 고른 이유다. 그 동작을 가로채면 직접 재연결을 짜야
   * 하고, 그러면 웹소켓을 쓰는 것과 다를 바가 없어진다.
   */
  it("브라우저가 다시 붙는 중이면 건드리지 않는다", () => {
    retainAssetStream(client);

    live().hiccup();

    expect(FakeEventSource.instances).toHaveLength(1);
    expect(assetStreamOpen()).toBe(true);
  });

  it("브라우저가 포기하면 우리가 다시 연다", () => {
    retainAssetStream(client);

    live().giveUp();

    expect(FakeEventSource.instances).toHaveLength(2);
  });

  /**
   * ★ 서버의 게이트가 꺼져 있으면 이 경로는 404다. `EventSource`는 그것을 일시적 장애와 구분하지
   * 못해 영영 두드린다. 통로가 없어도 기존 조회 경로만으로 전 화면이 동작해야 한다(FR-028).
   */
  it("계속 실패하면 조용히 포기한다", () => {
    retainAssetStream(client);

    for (let i = 0; i < GIVE_UP_AFTER_FAILURES; i += 1) {
      live().giveUp();
    }

    expect(assetStreamOpen()).toBe(false);
    expect(FakeEventSource.instances.length).toBeLessThanOrEqual(GIVE_UP_AFTER_FAILURES);
  });

  it("값이 한 번 오면 실패 횟수를 되돌린다 — 오래 살아 있던 연결이 한 번 끊겼다고 포기하지 않는다", () => {
    retainAssetStream(client);
    live().giveUp();
    live().giveUp();

    live().deliver(WALLET);
    live().giveUp();

    expect(assetStreamOpen()).toBe(true);
  });

  it("EventSource가 없는 환경에서도 터지지 않는다 — 서버 렌더가 이 자리를 지난다", () => {
    resetAssetStream();
    vi.stubGlobal("EventSource", undefined);

    expect(() => retainAssetStream(client)).not.toThrow();
    expect(assetStreamOpen()).toBe(false);
  });
});
