"use client";

import { useEffect } from "react";
import type { StoredQuote } from "./merge";
import { releaseQuote, retainQuote, useQuoteStore } from "./quoteStore";

export interface LiveQuote {
  /**
   * 지금까지 받은 것 중 가장 최신인 현재가. **아직 하나도 못 받았으면 `undefined`다.**
   *
   * <p>그때는 호출부가 자기 응답이 들고 온 값으로 떨어진다(`live ?? detail.quote`). 첫 프레임과
   * 쿼리 캐시 적중이 그 자리다 — 캐시에서 바로 그린 렌더는 `queryFn`을 지나지 않아
   * `ingestQuote`도 불리지 않는다.
   */
  quote: StoredQuote | undefined;
  /**
   * 시세 갱신이 멈췄나 (연속 실패 2회).
   *
   * <p>⚠️ <b>한 번이라도 값을 받은 뒤에만 참이 된다.</b> 한 번도 못 받은 상태에서 이 표시를
   * 띄우면, 실시간 갱신을 시작하지도 못한 화면이 "지연되고 있다"고 말하는 셈이다. 그때 보이는
   * 숫자는 방금 받은 REST 응답의 값이라 낡지 않았다.
   */
  stale: boolean;
}

/**
 * 화면이 현재가를 읽는 단 하나의 통로 (`AGENTS.md §4`).
 *
 * <p>마운트하는 동안 그 종목을 구독하고, 떠나면 내린다. 같은 종목을 여럿이 부르더라도
 * 요청은 하나다 — 참조 수를 `quoteStore`가 센다.
 */
export function useQuote(companyId: number): LiveQuote {
  const quote = useQuoteStore((state) => state.quotes.get(companyId));
  const stale = useQuoteStore((state) => state.stale);

  useEffect(() => {
    retainQuote(companyId);
    return () => releaseQuote(companyId);
  }, [companyId]);

  return { quote, stale: stale && quote !== undefined };
}
