"use client";

import { api, ApiError } from "@/api/client";
import type { Quote } from "./merge";

/**
 * 현재가를 받아 오는 주기 — **지금은 폴백 전용이다.**
 *
 * <p>2026-09-17부터 기본 전송은 웹소켓이고(011), 폴링은 <b>그 통로가 없을 때만</b> 돈다. 서버의
 * 전파 게이트가 기본값이 꺼짐이라 그런 환경이 실제로 있다(`socketTransport.ts`의
 * `FALLBACK_AFTER_FAILURES`).
 *
 * <p>값을 5초로 둔 근거는 그대로다. 파이프라인의 마이크로배치가 5초이므로(008 FR-008) 그보다
 * 자주 물어도 같은 값이 온다. `lib/trade.ts`의 `ORDER_PREVIEW_POLL_MS`가 같은 근거로 같은 값을
 * 쓰고, 한쪽을 고칠 일이 생기면 배치 주기가 바뀐 것이므로 두 곳을 함께 본다.
 */
export const QUOTE_POLL_MS = 5_000;

/** 몇 번 연속으로 실패해야 화면에 알리나. 한 번은 흔한 일이라 알리지 않는다. */
export const STALE_AFTER_FAILURES = 2;

/**
 * 현재가를 실어 나르는 것.
 *
 * <p><b>인터페이스를 따로 둔 이유는 소켓이었고, 그 소켓이 실제로 왔다.</b> 2026-09-17에
 * `socketTransport.ts`를 더하고 `quoteStore.ts`의 공장만 바꿨는데 <b>화면 코드는 한 줄도 바뀌지
 * 않았다.</b> 스토어와 화면이 값이 어떤 경로로 왔는지 모르게 해 둔 덕이다.
 */
export interface QuoteTransport {
  start(): void;
  stop(): void;
  setSubscriptions(companyIds: readonly number[]): void;
}

/**
 * 지금 값을 한 번 받아 온다 — 재연결 직후에 쓴다(FR-025).
 *
 * <p><b>끊긴 구간을 재생하지 않고 현재 상태를 한 번 받는다.</b> `/api/quotes/{id}`에는 `since`가
 * 없어서 놓친 구간을 되받을 방법이 아예 없다. 현재가는 누적이 아니라 최신 값 하나면 되는 값이라
 * 이것으로 충분하다 — 체결 내역이었다면 모자랐을 것이다.
 *
 * <p>여기서 받은 값이 그사이 도착한 것보다 오래되었어도 문제가 되지 않는다. 전부 `mergeQuote`를
 * 지나므로 `asOf`가 큰 쪽이 남는다.
 *
 * @returns 다시 물어도 같은 답이 오는 종목들. 부르는 쪽이 구독에서 내린다
 */
export async function fetchSnapshots(
  companyIds: readonly number[],
  onQuote: (quote: Quote) => void,
): Promise<number[]> {
  const settled = await Promise.allSettled(
    companyIds.map((id) => api.get<Quote>(`/api/quotes/${id}`)),
  );
  const gone: number[] = [];
  settled.forEach((result, i) => {
    if (result.status === "fulfilled") {
      onQuote(result.value);
      return;
    }
    // 판정은 서버가 준 `retryable`을 그대로 따른다. 네트워크 끊김은 참이라 여기 걸리지 않는다.
    if (result.reason instanceof ApiError && !result.reason.retryable) gone.push(companyIds[i]);
  });
  return gone;
}

export interface QuoteTransportOptions {
  /** 값이 하나 도착할 때마다. 순서는 보장하지 않는다 — 정리는 `mergeQuote`가 한다. */
  onQuote(quote: Quote): void;
  /** 시세가 멈췄는지 여부가 바뀔 때마다. */
  onStale(stale: boolean): void;
  intervalMs?: number;
}

/**
 * 폴링으로 현재가를 받아 온다 — **통로가 없을 때의 폴백이다**(011 FR-028).
 *
 * <p>기본 전송은 웹소켓이다(`socketTransport.ts`). 여기 남겨 둔 이유는 서버의 전파 게이트가
 * 기본값이 꺼짐이고, 그런 환경에서도 기존 조회 경로만으로 전 화면이 동작해야 하기 때문이다.
 *
 * <h4>재연결 뒤 누락 구간을 어떻게 메우나</h4>
 *
 * <p>`/api/quotes/{id}`에는 `since` 파라미터가 없어서 <b>놓친 구간을 다시 받아 오는 방법이
 * 없다.</b> 그래서 재생 대신 <b>스냅샷을 즉시 한 번 더 받는다.</b> 탭이 다시 보이는 순간과
 * 네트워크가 돌아온 순간이 그 자리다. 현재가는 누적이 아니라 최신값 하나면 되는 값이라
 * 이것으로 충분하다 — 체결 내역이었다면 이 방법으로는 모자랐을 것이다.
 *
 * <p>그렇게 받은 스냅샷이 그사이 도착한 값보다 오래되었더라도 문제가 되지 않는다.
 * 전부 `mergeQuote`를 지나므로 `asOf`가 큰 쪽이 남는다. 여기서 따로 잠글 필요가 없다.
 *
 * <h4>탭이 가려져 있으면 멈춘다</h4>
 *
 * <p>아무도 보지 않는 화면 때문에 5초마다 요청을 보낼 이유가 없다. `useOrderPreview`가
 * `refetchIntervalInBackground: false`로 같은 결정을 이미 해 두었다.
 */
export function createPollingTransport({
  onQuote,
  onStale,
  intervalMs = QUOTE_POLL_MS,
}: QuoteTransportOptions): QuoteTransport {
  let ids: readonly number[] = [];
  let timer: ReturnType<typeof setInterval> | null = null;
  let running = false;
  /** 앞의 요청 묶음이 아직 안 끝났으면 건너뛴다. 느린 회선에서 요청이 쌓이는 것을 막는다. */
  let inFlight = false;
  /**
   * 요청이 나가 있는 동안 들어온 재요청을 기억한다.
   *
   * <p><b>그냥 건너뛰면 복귀 신호가 사라진다.</b> 탭이 돌아오거나 네트워크가 붙은 순간에
   * 마침 요청 하나가 떠 있으면 `inFlight` 때문에 스냅샷 재요청이 조용히 버려지는데, 날아가
   * 있던 그 요청은 <b>구간이 끊기기 전에 출발한 것</b>이라 누락 구간을 메우지 못한다.
   * 그러면 다음 주기(5초)까지 낡은 값이 남는다. 쌓지는 않고 <b>한 번만</b> 이어서 돈다.
   */
  let again = false;
  let failures = 0;
  /**
   * 멈춘 뒤에 도착한 응답을 버리기 위한 표시.
   *
   * 종목을 옮기면 `stop()` → `start()`가 도는데, 그때 이전 종목의 응답이 뒤늦게 도착하면
   * 아무도 구독하지 않는 값이 스토어에 들어간다.
   */
  let generation = 0;

  const hidden = (): boolean => typeof document !== "undefined" && document.hidden;

  async function tick(): Promise<void> {
    if (!running || ids.length === 0 || hidden()) return;
    if (inFlight) {
      again = true;
      return;
    }
    inFlight = true;
    const mine = generation;
    const asked = ids;

    try {
      const settled = await Promise.allSettled(
        asked.map((id) => api.get<Quote>(`/api/quotes/${id}`)),
      );
      if (mine !== generation) return;

      let ok = 0;
      settled.forEach((result, i) => {
        if (result.status === "fulfilled") {
          ok += 1;
          onQuote(result.value);
          return;
        }
        /*
         * 다시 물어도 같은 답이 오는 것은 구독에서 내린다 — 404가 그 자리다.
         * 판정은 서버가 준 `Error.retryable`을 그대로 따른다(`lib/queryClient.ts`와 같은 규칙).
         * 네트워크가 끊긴 경우(`status === 0`)는 `retryable`이 참이라 여기 걸리지 않는다.
         */
        if (result.reason instanceof ApiError && !result.reason.retryable) {
          const dropped = asked[i];
          ids = ids.filter((id) => id !== dropped);
        }
      });

      if (ok > 0) {
        failures = 0;
        onStale(false);
      } else {
        failures += 1;
        if (failures >= STALE_AFTER_FAILURES) onStale(true);
      }
    } finally {
      inFlight = false;
      if (again) {
        again = false;
        void tick();
      }
    }
  }

  function schedule(): void {
    unschedule();
    timer = setInterval(() => void tick(), intervalMs);
  }

  function unschedule(): void {
    if (timer === null) return;
    clearInterval(timer);
    timer = null;
  }

  /** 가려져 있는 동안이 곧 누락 구간이다 — 돌아오면 기다리지 않고 한 번 받는다. */
  function onVisibility(): void {
    if (!running) return;
    if (hidden()) {
      unschedule();
      return;
    }
    void tick();
    schedule();
  }

  /** 네트워크가 돌아온 순간도 같다. 다음 주기까지 기다리면 그만큼 낡은 값이 보인다. */
  function onOnline(): void {
    if (!running) return;
    void tick();
  }

  return {
    start(): void {
      if (running) return;
      running = true;
      generation += 1;
      failures = 0;
      again = false;
      if (typeof document !== "undefined") {
        document.addEventListener("visibilitychange", onVisibility);
      }
      if (typeof window !== "undefined") {
        window.addEventListener("online", onOnline);
      }
      if (hidden()) return;
      void tick();
      schedule();
    },

    stop(): void {
      if (!running) return;
      running = false;
      generation += 1;
      failures = 0;
      again = false;
      unschedule();
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVisibility);
      }
      if (typeof window !== "undefined") {
        window.removeEventListener("online", onOnline);
      }
    },

    setSubscriptions(companyIds: readonly number[]): void {
      const added = companyIds.some((id) => !ids.includes(id));
      ids = [...companyIds];
      // 새로 들어온 종목은 다음 주기를 기다리지 않는다 — 첫 값이 5초 뒤에 오면 늦다.
      if (added && running && !hidden()) void tick();
    },
  };
}
