"use client";

import { fetchSnapshots, STALE_AFTER_FAILURES, createPollingTransport } from "./transport";
import type { QuoteTransport, QuoteTransportOptions } from "./transport";
import type { Quote } from "./merge";

/** 계약 `contracts/README.md §①`. 같은 출처이므로 경로만 안다. */
export const SOCKET_PATH = "/api/quotes/stream";

/** 첫 재시도까지의 간격. 여기서 시작해 두 배씩 늘린다. */
export const RECONNECT_BASE_MS = 1_000;

/** 재시도 간격의 천장. 이보다 더 벌리면 서버가 살아난 뒤에도 화면이 한참 죽어 있다. */
export const RECONNECT_MAX_MS = 30_000;

/**
 * 소켓이 **한 번도 열리지 못한 채** 이만큼 실패하면 폴링으로 내려간다.
 *
 * <p><b>이 값이 없으면 게이트가 꺼진 환경에서 시세가 아예 안 온다.</b> 서버의
 * `PENGUIN_QUOTES_STREAM_ENABLED`는 기본값이 꺼짐이고, 그때 이 경로는 존재하지 않는다.
 * 그런 환경에서도 기존 조회 경로만으로 전 화면이 동작해야 한다(011 FR-028).
 */
export const FALLBACK_AFTER_FAILURES = 3;

/**
 * 서버가 연결 상한을 넘어 끊었다는 뜻의 종료 코드 (RFC 6455 `1008`).
 *
 * <p>백엔드가 `CloseStatus.POLICY_VIOLATION`으로 닫는다(011 FR-029). **이 코드에는 다시 붙지
 * 않는다** — 붙으면 서버가 또 누군가를 밀어내고 그쪽이 또 붙어서 끝없이 돈다.
 */
export const CLOSE_POLICY_VIOLATION = 1008;

/** 서버가 내려보내는 메시지. 계약이 정한 것만 읽고 나머지는 무시한다. */
type Incoming =
  | ({ type: "quote" } & Quote)
  | { type: "error"; code: string; companyIds?: number[] }
  | { op: "ping" };

function socketUrl(): string {
  const { protocol, host } = window.location;
  return `${protocol === "https:" ? "wss:" : "ws:"}//${host}${SOCKET_PATH}`;
}

/**
 * 웹소켓으로 현재가를 받아 온다 (011 FR-011~FR-017).
 *
 * <h4>연결은 하나다</h4>
 *
 * <p>보고 있는 종목이 몇 개든 소켓은 하나다. 종목마다 열면 브라우저의 동시 연결 한도에 걸리는데,
 * <b>애초에 그 한도가 이 작업을 시작한 이유였다.</b> 종목이 바뀌면 다시 연결하지 않고 같은 소켓으로
 * 구독 목록을 다시 보낸다(FR-012).
 *
 * <h4>목록 전체를 보낸다</h4>
 *
 * <p>더하고 빼는 계산은 서버가 한다(FR-013). 화면이 차이를 계산해 보내면 한쪽이 유실됐을 때 두
 * 장부가 영영 어긋난 채로 남는다. 지금 보고 있는 것을 통째로 말하면 어긋날 자리가 없다.
 *
 * <h4>끊기면 늘려 가며 다시 붙는다</h4>
 *
 * <p>간격을 두 배씩 늘리고 <b>매번 흩뜨린다.</b> 배포는 머지마다 모든 연결을 한꺼번에 끊는데,
 * 고정 간격이면 전원이 같은 순간에 돌아와 살아난 서버를 다시 눕힌다(FR-024).
 *
 * <h4>한 번도 못 열리면 폴링으로 내려간다</h4>
 *
 * <p>서버의 게이트가 꺼져 있으면 이 경로가 없다. 그때 소켓만 고집하면 시세가 아예 안 온다.
 * <b>기존 조회 경로만으로도 전 화면이 동작해야 한다</b>(FR-028). 한 번이라도 열린 뒤에 끊긴
 * 것은 다르다 — 그쪽은 서버가 살아 있다는 뜻이라 계속 다시 붙는다.
 */
export function createSocketTransport(options: QuoteTransportOptions): QuoteTransport {
  const { onQuote, onStale } = options;

  let ids: readonly number[] = [];
  let socket: WebSocket | null = null;
  let running = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  /** 연속 실패 횟수. 열리면 0으로 돌아간다. */
  let failures = 0;
  /** 이 전송이 한 번이라도 열린 적이 있나. 폴백 판정이 이 값에 걸린다. */
  let everOpened = false;
  /** 폴링으로 내려갔으면 그 전송. 내려간 뒤에는 소켓을 다시 시도하지 않는다. */
  let fallback: QuoteTransport | null = null;
  /**
   * 멈춘 뒤에 도착한 이벤트를 버리기 위한 표시.
   *
   * 종목을 옮기면 `stop()` → `start()`가 도는데, 닫히는 중인 옛 소켓의 `onclose`가 그 뒤에
   * 도착해서 재연결을 예약하면 소켓이 둘이 된다.
   */
  let generation = 0;

  function send(payload: unknown): void {
    if (socket?.readyState !== WebSocket.OPEN) return;
    socket.send(JSON.stringify(payload));
  }

  function sendSubscription(): void {
    send({ op: "subscribe", companyIds: [...ids] });
  }

  /**
   * 재시도 간격: 두 배씩 늘리되 천장을 두고, 절반을 기준으로 나머지 절반을 흩뜨린다.
   *
   * <p>지수는 `failures - 1`이다. 이 함수는 실패를 센 <b>뒤에</b> 불리므로 그냥 `failures`를 쓰면
   * 첫 재시도부터 한 단계 늘어난 값이 나와 `RECONNECT_BASE_MS`가 이름과 다른 값이 된다.
   */
  function backoffMs(): number {
    const step = Math.min(Math.max(failures - 1, 0), 10);
    const full = Math.min(RECONNECT_MAX_MS, RECONNECT_BASE_MS * 2 ** step);
    return full / 2 + Math.random() * (full / 2);
  }

  function clearTimer(): void {
    if (timer === null) return;
    clearTimeout(timer);
    timer = null;
  }

  /**
   * 폴링으로 내려간다 — **돌아오지 않는다.**
   *
   * <p>게이트가 꺼진 환경에서 계속 소켓을 두드리면 그 실패가 영영 반복된다. 서버 설정이 바뀌는
   * 것은 배포 때이고, 배포하면 화면도 새로 뜬다.
   */
  function fallBackToPolling(): void {
    fallback = createPollingTransport(options);
    fallback.setSubscriptions(ids);
    fallback.start();
    onStale(false);
  }

  function scheduleReconnect(): void {
    clearTimer();
    timer = setTimeout(() => {
      timer = null;
      open();
    }, backoffMs());
  }

  function handleClose(mine: number, code?: number): void {
    if (!running || mine !== generation) return;
    socket = null;

    /*
     * 서버가 연결 상한을 넘어 이 연결을 끊었다(011 FR-029). **다시 붙지 않는다.**
     *
     * 붙으면 서버가 또 누군가를 밀어내고, 밀려난 쪽이 또 붙는다. 탭을 상한보다 많이 연 사람에게서
     * 끊고 붙기가 끝없이 돈다. 이 탭은 조용히 멈추고, 값은 기존 조회 경로로 받는다.
     */
    if (code === CLOSE_POLICY_VIOLATION) {
      onStale(true);
      return;
    }

    failures += 1;
    if (failures >= STALE_AFTER_FAILURES) onStale(true);

    // 한 번도 열린 적이 없다 = 이 경로가 없는 환경이다. 폴링으로 내려간다.
    if (!everOpened && failures >= FALLBACK_AFTER_FAILURES) {
      fallBackToPolling();
      return;
    }
    scheduleReconnect();
  }

  function handleMessage(raw: string): void {
    let message: Incoming;
    try {
      message = JSON.parse(raw) as Incoming;
    } catch {
      // 계약 밖의 것이다. 통로를 끊을 이유는 없다.
      return;
    }

    if ("op" in message && message.op === "ping") {
      // 답하지 않으면 서버가 죽은 연결로 보고 정리한다(FR-017).
      send({ op: "pong" });
      return;
    }

    if ("type" in message && message.type === "quote") {
      /*
       * 필드를 하나씩 옮긴다. 통째로 넘기면 `type`이 딸려 들어가고, 서버가 나중에 필드를 더하면
       * 그것까지 스토어에 쌓인다. 스토어가 들고 있는 것은 계약의 `Quote` 하나여야 한다.
       */
      onQuote({
        companyId: message.companyId,
        price: message.price,
        prevClose: message.prevClose,
        currency: message.currency,
        delayedMinutes: message.delayedMinutes,
        changePct: message.changePct,
        asOf: message.asOf,
      });
      return;
    }

    if ("type" in message && message.type === "error") {
      /*
       * 그 구독만 거부됐고 연결은 살아 있다(FR-016). 거부된 종목을 장부에서 내린다 —
       * 남겨 두면 다시 붙을 때마다 같은 거부를 받는다. 다른 종목은 계속 온다.
       */
      const denied = new Set(message.companyIds ?? []);
      if (denied.size > 0) ids = ids.filter((id) => !denied.has(id));
      return;
    }
  }

  function open(): void {
    if (!running || fallback !== null) return;
    const mine = generation;
    let created: WebSocket;
    try {
      created = new WebSocket(socketUrl());
    } catch {
      // 주소를 만들지 못했다(테스트 환경, 잘못된 출처). 실패로 세고 다음을 기약한다.
      handleClose(mine);
      return;
    }
    socket = created;

    created.onopen = () => {
      if (!running || mine !== generation) {
        created.close();
        return;
      }
      const reconnected = everOpened;
      everOpened = true;
      failures = 0;
      onStale(false);
      sendSubscription();
      /*
       * 다시 붙은 것이면 끊긴 구간이 있다. 소켓은 지나간 값을 재생하지 않으므로 스냅샷을 한 번
       * 받는다(FR-025) — 장이 조용하면 다음 틱이 몇 분 뒤라 그때까지 낡은 값이 남는다.
       * 처음 연결이면 화면이 이미 자기 응답의 값을 들고 있으므로 받지 않는다.
       */
      if (reconnected) void refresh(mine);
    };

    created.onmessage = (event) => {
      if (!running || mine !== generation) return;
      if (typeof event.data === "string") handleMessage(event.data);
    };

    created.onerror = () => {
      // 브라우저는 실패 사유를 주지 않는다. 정리는 onclose가 하므로 여기서는 아무것도 하지 않는다.
    };

    created.onclose = (event) => handleClose(mine, event?.code);
  }

  async function refresh(mine: number): Promise<void> {
    const gone = await fetchSnapshots(ids, (quote) => {
      if (running && mine === generation) onQuote(quote);
    });
    if (!running || mine !== generation || gone.length === 0) return;
    const dropped = new Set(gone);
    ids = ids.filter((id) => !dropped.has(id));
  }

  return {
    start(): void {
      if (running) return;
      running = true;
      generation += 1;
      failures = 0;
      everOpened = false;
      fallback = null;
      open();
    },

    stop(): void {
      if (!running) return;
      running = false;
      generation += 1;
      failures = 0;
      clearTimer();
      fallback?.stop();
      fallback = null;
      if (socket !== null) {
        // 핸들러를 먼저 떼어 낸다. 남겨 두면 닫는 동안 onclose가 재연결을 예약한다.
        socket.onopen = null;
        socket.onmessage = null;
        socket.onerror = null;
        socket.onclose = null;
        socket.close();
        socket = null;
      }
    },

    setSubscriptions(companyIds: readonly number[]): void {
      ids = [...companyIds];
      if (fallback !== null) {
        fallback.setSubscriptions(ids);
        return;
      }
      // 아직 안 열렸으면 보내지 않는다. 열리는 순간 `onopen`이 지금 목록을 통째로 보낸다.
      sendSubscription();
    },
  };
}
