/**
 * 자산 푸시 (011 US2).
 *
 * <p>시세가 움직이면 <b>내 총 평가자산도 움직인다.</b> 그 값을 화면이 계산하지 않고 서버가 계산해
 * 밀어 준다. 산식이 하나여야 하고(NF-01), 환율이 한 곳만 통과해야 하기 때문이다(헌법 III).
 *
 * <h2>왜 시세와 전송이 다른가</h2>
 *
 * <p>시세는 볼 종목이 계속 바뀌어 <b>구독 변경을 올려보내야</b> 하므로 양방향이 필요하다. 자산은
 * 구독 대상이 "나" 하나뿐이라 올려보낼 것이 없다. 협상할 것이 없으면 단방향으로 충분하고, 그때
 * SSE가 얻는 것이 있다: 브라우저가 끊긴 연결을 알아서 다시 연다.
 *
 * <h2>흐르는 순서</h2>
 *
 * <ol>
 *   <li>{@link com.penguinmilk.backend.quote.stream.QuoteStreamPublisher}가 시세 묶음을 넘긴다.
 *   <li>{@link com.penguinmilk.backend.wallet.stream.AssetPushService}가 <b>다시 계산할 지갑만</b>
 *       표시한다: 연결이 살아 있고 그 종목을 들고 있는 지갑이다(FR-020).
 *   <li>자기 주기에 그 지갑들을 평가해 {@link com.penguinmilk.backend.wallet.stream.AssetStreamRegistry}의
 *       연결로 보낸다. 시세보다 성기다(FR-021).
 * </ol>
 *
 * <p>표시와 전송을 나눈 이유는, 표시하는 쪽이 시세 플러시 루프 위에서 돌기 때문이다. 거기서 지갑을
 * 평가하면 그만큼 다음 시세가 밀린다.
 */
package com.penguinmilk.backend.wallet.stream;
