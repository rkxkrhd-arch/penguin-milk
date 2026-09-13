import type { components } from "@/api/schema";

/** 계약의 현재가 — 값의 진실은 `contracts/openapi.yaml`의 `Quote`다. */
export type Quote = components["schemas"]["Quote"];

/**
 * 스토어가 들고 있는 현재가.
 *
 * `asOfMs`는 `asOf`를 한 번만 파싱해 둔 것이다. 병합은 값이 도착할 때마다 도는데 그때마다
 * 양쪽을 `Date.parse`하면 같은 문자열을 반복해서 푼다.
 */
export type StoredQuote = Quote & { readonly asOfMs: number };

/**
 * 새 현재가를 받아들일지 판정한다 — **이 프로젝트의 시세 병합 규칙은 여기 하나뿐이다.**
 *
 * <h4>왜 판정이 필요한가</h4>
 *
 * <p>같은 종목의 현재가가 여러 경로로 들어온다. 지금은 종목 상세 응답(`CompanyDetail.quote`),
 * 주문 패널 응답(`OrderPanel.quote`), 그리고 5초 주기 폴링(`/api/quotes/{id}`) 셋이고,
 * 나중에 소켓이 붙으면 넷이 된다. 경로마다 왕복 시간이 달라서 <b>늦게 출발한 요청이 먼저
 * 도착하는 일이 그냥 일어난다.</b> 판정이 없으면 마지막에 도착한 응답이 무조건 이기므로,
 * 화면의 현재가가 뒤로 갔다가 다시 앞으로 가는 것처럼 보인다.
 *
 * <h4>무엇으로 판정하나</h4>
 *
 * <p><b>`asOf` 하나다.</b> 계약의 `Quote`에는 시퀀스 번호가 없다. 수신 순서를 기준으로 삼는
 * 방법도 있지만 그것은 "먼저 도착한 것이 최신"이라는 틀린 전제를 코드로 옮기는 일이라
 * 순서 역전을 전혀 막지 못한다. 서버가 값을 계산한 시각이 유일하게 믿을 수 있는 기준이다.
 *
 * <p>백엔드가 나중에 `Quote.seq`를 계약에 추가하면 2차 기준을 그것으로 바꾼다. 판정을 이 함수
 * 하나로 좁혀 둔 이유가 그것이다 — 호출하는 쪽은 아무것도 고치지 않아도 된다.
 *
 * <h4>같은 `asOf`는 받아들이지 않는다</h4>
 *
 * <p>폴링은 파이프라인 배치 주기(5초)와 맞물려 있어서 <b>같은 값을 여러 번 받아 온다.</b>
 * 그때마다 새 객체를 만들면 값이 하나도 안 바뀌었는데 구독자 전부가 다시 그린다. 기존 참조를
 * 그대로 돌려주면 중복 이벤트가 여기서 조용히 사라진다 — 호출부가 `merged === prev`를 보고
 * 스토어를 건드릴지 결정한다(`quoteStore.ts`의 `ingest`).
 *
 * @param prev 지금 들고 있는 값. 없으면 `undefined`
 * @param next 새로 도착한 값
 * @returns 채택하면 새 값, 물리치면 **`prev`를 그대로**. 둘을 참조로 비교해서 구분한다
 */
export function mergeQuote(prev: StoredQuote | undefined, next: Quote): StoredQuote | undefined {
  const nextMs = Date.parse(next.asOf);

  /*
   * 계약이 `date-time`을 보장하지만 방어해 둔다. 이 값 하나에 병합 전체가 걸려 있어서,
   * `NaN`이 들어오면 모든 비교가 거짓이 되어 **그 뒤로 어떤 값도 채택되지 않는다.**
   * 화면은 멀쩡해 보이고 숫자만 영영 멈춘다 — 눈으로는 못 잡는 고장이다.
   */
  if (Number.isNaN(nextMs)) return prev;

  if (prev === undefined) return { ...next, asOfMs: nextMs };
  if (nextMs > prev.asOfMs) return { ...next, asOfMs: nextMs };

  /*
   * 시각이 같은데 숫자가 다르면 서버 쪽이 어긋난 것이다. 파이프라인이 5초 배치라 같은 `asOf`에
   * 다른 값이 실릴 자리가 없다(008 FR-008). 둘 중 어느 쪽이 옳은지 화면은 알 수 없으므로
   * **먼저 온 값을 지킨다** — 새 값을 받아들이면 같은 시각을 가리키는 숫자가 눈앞에서 바뀐다.
   */
  if (nextMs === prev.asOfMs && differs(prev, next) && process.env.NODE_ENV !== "production") {
    console.warn(
      `[quotes] 같은 asOf에 다른 값이 왔다 — companyId=${next.companyId} asOf=${next.asOf}`,
      { kept: prev.price, dropped: next.price },
    );
  }

  return prev;
}

/** 화면이 실제로 그리는 세 숫자만 본다. `delayedMinutes`는 종목의 성질이라 값이 아니다. */
function differs(a: Quote, b: Quote): boolean {
  return a.price !== b.price || a.changePct !== b.changePct || a.prevClose !== b.prevClose;
}
