"use client";

import { create } from "zustand";
import { mergeQuote, type Quote, type StoredQuote } from "./merge";
import { createSocketTransport } from "./socketTransport";
import type { QuoteTransport, QuoteTransportOptions } from "./transport";

/**
 * 현재가의 단일 소유자 (`AGENTS.md §4` — 푸시로 오는 것의 소유자는 Zustand다).
 *
 * <h4>왜 쿼리 캐시가 아닌가</h4>
 *
 * <p>같은 종목의 현재가가 <b>응답 다섯 군데에 사본으로</b> 들어 있다 —
 * `CompanyDetail.quote`, `OrderPanel.quote`, `OrderPreview.priceLocal`,
 * `Screener.items[].price`, `Wallet.positions[].priceLocal`이다. 각 응답은 자기 쿼리 키
 * 아래에 그대로 담기고, 키마다 갱신 주기가 다르다(상세는 폴링 없음, 주문 패널은 60초).
 * 그래서 <b>한 화면 안에서 헤더와 주문 패널이 최대 1분까지 벌어진 값을 보여 준다.</b>
 *
 * <p>이 스토어는 그 사본들 위에 <b>한 겹 위의 진실</b>을 둔다. 어느 응답에서 왔든 현재가는
 * `ingest`를 지나고, 화면은 `useQuote`로 읽는다. 그러면 소유자가 하나가 된다.
 *
 * <p>⚠️ <b>응답 전체를 복사하지 않는다.</b> `market`, `cashKrw`, `maxBuyQty`는 여전히 쿼리
 * 캐시가 소유한다. 여기 담는 것은 여러 경로로 <b>중복해서</b> 들어오는 현재가 하나뿐이다.
 * 나머지까지 들이면 `AGENTS.md §4`가 금지한 "쿼리가 가진 것의 사본"이 된다.
 */
interface QuoteState {
  /**
   * 종목 번호 → 현재가.
   *
   * `ReadonlyMap`이고 바뀔 때마다 새 `Map`으로 갈아 끼운다. 제자리에서 고치면 셀렉터가
   * 같은 참조를 보고 아무것도 바뀌지 않았다고 판단해 화면이 갱신되지 않는다.
   */
  quotes: ReadonlyMap<number, StoredQuote>;
  /** 시세 갱신이 멈췄나. 전송 계층이 연속 실패를 확인했을 때 참이 된다. */
  stale: boolean;
  ingest(quote: Quote): void;
  setStale(stale: boolean): void;
}

export const useQuoteStore = create<QuoteState>((set, get) => ({
  quotes: new Map(),
  stale: false,

  /**
   * 어디에서 왔든 현재가는 이 문 하나를 지난다 — REST 응답도, 소켓도, 폴백으로 내려간 폴링도.
   *
   * <p><b>물리친 값은 스토어를 건드리지 않는다.</b> `mergeQuote`가 기존 참조를 그대로
   * 돌려주므로 여기서 참조만 비교하면 된다. 중복 이벤트가 리렌더를 부르지 않는 지점이 여기다.
   */
  ingest: (quote) => {
    const prev = get().quotes.get(quote.companyId);
    const merged = mergeQuote(prev, quote);
    if (merged === prev || merged === undefined) return;

    const quotes = new Map(get().quotes);
    quotes.set(quote.companyId, merged);
    set({ quotes });
  },

  setStale: (stale) => {
    if (get().stale === stale) return;
    set({ stale });
  },
}));

/** 화면 밖(전송 계층·쿼리 훅)에서 부르는 통로. 훅이 아니므로 `queryFn` 안에서도 쓸 수 있다. */
export function ingestQuote(quote: Quote): void {
  useQuoteStore.getState().ingest(quote);
}

/*
 * ─────────────────────────── 구독 관리 ───────────────────────────
 *
 * 참조 수를 **스토어 상태에 두지 않는다.** 한 화면에서 `PriceHeader`·`OrderPanel`·
 * `MobileOrderBar` 셋이 같은 종목을 구독하는데, 이것이 상태면 마운트·언마운트마다
 * 구독자 전부가 다시 그린다. 화면에 그려지는 값이 아니므로 모듈 변수가 맞다.
 */

const counts = new Map<number, number>();
let transport: QuoteTransport | null = null;

/**
 * 기본 공장은 웹소켓이다. 테스트는 `setQuoteTransportFactory`로 갈아 끼운다.
 *
 * <p><b>폴링이 사라진 것이 아니다.</b> 서버의 게이트가 꺼져 있으면 시세 통로가 아예 없는데,
 * 그때 소켓 전송이 스스로 폴링으로 내려간다(`socketTransport.ts`의 `FALLBACK_AFTER_FAILURES`).
 * 화면은 어느 쪽으로 받고 있는지 알 필요가 없다.
 */
let makeTransport: (options: QuoteTransportOptions) => QuoteTransport = createSocketTransport;

/**
 * 이 종목의 현재가를 받기 시작한다. `useQuote`가 마운트할 때 부른다.
 *
 * 같은 종목을 여럿이 구독하면 요청은 여전히 하나다 — 셋이 각자 폴링하면 한 화면에서
 * 현재가가 갈리고, 그것이 이 스토어를 만든 이유다.
 */
export function retainQuote(companyId: number): void {
  counts.set(companyId, (counts.get(companyId) ?? 0) + 1);
  sync();
}

/**
 * 구독을 하나 내린다. `useQuote`가 언마운트할 때 부른다.
 *
 * <p>마지막 구독자가 떠나면 <b>들고 있던 값도 버린다.</b> 남겨 두면 그 종목으로 되돌아왔을 때
 * 지난 가격이 한 프레임 먼저 뜬다 — `useOrderPreview`가 `gcTime: 0`을 쓰는 이유와 같다.
 *
 * <p>개발 모드의 `reactStrictMode`에서는 마운트·정리·마운트가 한 번 더 돌아서 전송 계층이
 * 곧바로 섰다가 다시 뜬다. 요청이 한 번 더 나갈 뿐 상태는 어긋나지 않으므로 그대로 둔다.
 */
export function releaseQuote(companyId: number): void {
  const left = counts.get(companyId);
  if (left === undefined) return;
  if (left > 1) {
    counts.set(companyId, left - 1);
    return;
  }

  counts.delete(companyId);
  const quotes = new Map(useQuoteStore.getState().quotes);
  if (quotes.delete(companyId)) useQuoteStore.setState({ quotes });
  sync();
}

function sync(): void {
  const ids = [...counts.keys()];

  if (ids.length === 0) {
    transport?.stop();
    transport = null;
    useQuoteStore.getState().setStale(false);
    return;
  }

  if (transport === null) {
    transport = makeTransport({
      onQuote: (quote) => useQuoteStore.getState().ingest(quote),
      onStale: (stale) => useQuoteStore.getState().setStale(stale),
    });
    // 구독을 먼저 넘긴다 — `start()`가 곧바로 한 번 받아 오는데 그때 목록이 비어 있으면 안 된다.
    transport.setSubscriptions(ids);
    transport.start();
    return;
  }

  transport.setSubscriptions(ids);
}

/**
 * 전송 계층을 갈아 끼운다 — **테스트 전용이다.**
 *
 * 전송 방식을 고르는 것은 `makeTransport`의 기본값이다. 화면이 실행 중에 고르는 일은 없어야 한다.
 */
export function setQuoteTransportFactory(
  factory: (options: QuoteTransportOptions) => QuoteTransport,
): void {
  makeTransport = factory;
}

/** 테스트가 다음 케이스로 넘어가기 전에 모든 구독과 값을 비운다. */
export function resetQuotes(): void {
  transport?.stop();
  transport = null;
  counts.clear();
  makeTransport = createSocketTransport;
  useQuoteStore.setState({ quotes: new Map(), stale: false });
}
