"use client";

import { useEffect } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { qk } from "./queryKeys";
import type { Wallet } from "./session";

/** 계약 `contracts/README.md §②`. */
export const ASSET_STREAM_PATH = "/api/me/asset-stream";

/** 이벤트 이름. 서버의 `AssetPushService.EVENT_ASSET`과 같은 값이어야 한다. */
export const ASSET_EVENT = "asset";

/**
 * 브라우저가 스스로 다시 붙는 것을 <b>몇 번까지 지켜볼지</b>.
 *
 * <p>이 숫자가 없으면 서버의 게이트가 꺼진 환경에서 영영 두드린다. 그때 이 경로는 404이고,
 * `EventSource`는 그것을 일시적 장애와 구분하지 못해 무한히 재시도한다. 통로가 없어도 기존 조회
 * 경로만으로 전 화면이 동작해야 하므로(011 FR-028) 조용히 포기하는 편이 맞다.
 */
export const GIVE_UP_AFTER_FAILURES = 3;

/*
 * ─────────────────────────── 연결 관리 ───────────────────────────
 *
 * 참조 수를 모듈 변수에 둔다. `useWallet`을 부르는 곳이 셋인데(헤더 옆 칼럼, 포트폴리오,
 * 뉴스 카드) 각자 통로를 열면 한 사람이 연결을 셋 잡는다. 서버의 연결 상한이 100이라
 * 그만큼 다른 사람 자리가 준다.
 */

let source: EventSource | null = null;
let refs = 0;
let failures = 0;

/** 지금 자산 통로가 열려 있나. 테스트가 본다. */
export function assetStreamOpen(): boolean {
  return source !== null;
}

function close(): void {
  source?.close();
  source = null;
}

function open(client: QueryClient): void {
  if (source !== null || typeof EventSource === "undefined") return;

  const opened = new EventSource(ASSET_STREAM_PATH, { withCredentials: true });
  source = opened;

  opened.addEventListener(ASSET_EVENT, (event) => {
    if (source !== opened) return;
    let wallet: Wallet;
    try {
      wallet = JSON.parse((event as MessageEvent<string>).data) as Wallet;
    } catch {
      // 계약 밖의 것이다. 통로를 끊을 이유는 없다.
      return;
    }
    failures = 0;
    /*
     * **쿼리 캐시에 그대로 넣는다.** 서버가 보내는 값이 `GET /api/wallet`의 응답과 같은 타입이라
     * 사본을 만들 필요가 없다. 화면은 여전히 `useWallet`로 읽고, 값이 어디서 왔는지 모른다.
     */
    client.setQueryData(qk.wallet, wallet);
  });

  opened.onerror = () => {
    if (source !== opened) return;
    /*
     * `CONNECTING`이면 브라우저가 알아서 다시 붙는 중이다 — 그게 SSE를 고른 이유이므로 건드리지
     * 않는다. `CLOSED`는 브라우저가 포기한 것이고, 그때만 실패로 센다.
     */
    if (opened.readyState !== EventSource.CLOSED) return;
    failures += 1;
    if (failures >= GIVE_UP_AFTER_FAILURES) {
      close();
      return;
    }
    // 브라우저가 닫아 버렸으니 우리가 다시 연다. 간격은 서버가 `retry:`로 정하고 흩뜨린다.
    source = null;
    open(client);
  };
}

/** 통로를 하나 잡는다. `useAssetStream`이 마운트할 때 부른다. */
export function retainAssetStream(client: QueryClient): void {
  refs += 1;
  if (refs === 1) {
    failures = 0;
    open(client);
  }
}

/** 통로를 하나 놓는다. 마지막 하나가 떠나면 닫는다. */
export function releaseAssetStream(): void {
  if (refs === 0) return;
  refs -= 1;
  if (refs === 0) close();
}

/** 테스트가 다음 케이스로 넘어가기 전에 비운다. */
export function resetAssetStream(): void {
  close();
  refs = 0;
  failures = 0;
}

/**
 * 내 자산을 서버가 밀어 주는 대로 받는다 (011 FR-018·FR-025).
 *
 * <h4>왜 SSE인가</h4>
 *
 * <p>구독 대상이 "나" 하나뿐이라 <b>올려보낼 것이 없다.</b> 시세는 볼 종목이 계속 바뀌어 구독
 * 변경을 올려야 하지만 자산은 그렇지 않다. 그리고 얻는 것이 하나 있다 — 끊기면 브라우저가 알아서
 * 다시 연다. 배포는 머지마다 모든 연결을 끊는데 그 복구를 직접 짜지 않아도 된다.
 *
 * <h4>화면은 바뀌지 않는다</h4>
 *
 * <p>받은 값을 쿼리 캐시의 같은 키에 넣는다. 서버가 `GET /api/wallet`과 <b>같은 함수의 결과</b>를
 * 보내므로 사본이 생기지 않고, 화면은 여전히 `useWallet`로 읽는다.
 *
 * @param enabled 로그인하고 닉네임까지 확정했을 때만 참이어야 한다. 비로그인은 401이다
 */
export function useAssetStream(enabled: boolean): void {
  const client = useQueryClient();

  useEffect(() => {
    if (!enabled) return;
    retainAssetStream(client);
    return () => releaseAssetStream();
  }, [enabled, client]);
}
