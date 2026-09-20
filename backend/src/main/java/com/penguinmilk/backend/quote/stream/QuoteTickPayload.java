package com.penguinmilk.backend.quote.stream;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.penguinmilk.backend.quote.QuoteMath;
import java.math.BigDecimal;
import java.time.Instant;

/**
 * 수집 채널에 실려 오는 시세 한 건 (007이 정한 형식 그대로).
 *
 * <p>011은 이 형식을 바꾸지 않는다. 수집기가 실시간 경로로 받았든 주기 조회로 받았든 같은 모양으로
 * 같은 채널에 넣으므로, <b>받는 쪽은 출처를 구분할 필요가 없다</b>(011 FR-003).
 *
 * <pre>{@code {"market":"KR","code":"005930","price":"71500","prevClose":"70800","asOf":1789458551}}</pre>
 *
 * <p><b>가격이 문자열인 것은 의도다.</b> 수집기가 원천의 표기를 그대로 넘긴다 — 중간에 부동소수로
 * 바꾸면 돈이 걸린 값에서 자릿수가 흔들린다. 여기서 {@link BigDecimal}로 받는다.
 *
 * <p><b>모르는 필드는 무시한다.</b> 007이 필드를 더해도 이 컨슈머가 기동에 실패하면 안 된다 —
 * 시세가 끊기는 것보다 모르는 필드를 흘려보내는 쪽이 낫다.
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record QuoteTickPayload(
        String market,
        String code,
        String price,
        String prevClose,
        Long asOf) {

    /** 순서 판정에 쓸 수 없는 값인가. 이런 값은 전파하지 않는다(FR-014). */
    public boolean isUsable() {
        return market != null && !market.isBlank()
                && code != null && !code.isBlank()
                && price != null && !price.isBlank()
                && asOf != null;
    }

    /**
     * 전파 계층이 다루는 모양으로 바꾼다.
     *
     * <p>종목 번호와 통화는 이 메시지에 없다. 부르는 쪽이 {@code (market, code)}로 찾아 넣는다 —
     * 그 조회가 이 변환의 유일한 바깥 의존이라 여기서 갈라 두면 나머지를 스프링 없이 검증할 수 있다
     * (헌법 VI, 트리거와 계산의 분리).
     *
     * <p>{@code prevClose}가 비어 있으면 현재가를 그대로 쓴다. 수집기가 그렇게 채워 보내지만
     * (목 주입은 생략할 수 있다) 등락률 계산이 0으로 나오는 편이 예외로 끊기는 것보다 낫다.
     */
    public QuoteTick toTick(long companyId, String currency) {
        BigDecimal now = new BigDecimal(price);
        BigDecimal prev = (prevClose == null || prevClose.isBlank()) ? now : new BigDecimal(prevClose);
        return new QuoteTick(companyId, now, prev, currency, QuoteMath.delayedMinutes(market),
                Instant.ofEpochSecond(asOf));
    }
}
