package com.penguinmilk.backend.quote.stream;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonInclude;
import com.penguinmilk.backend.quote.QuoteMath;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;

/**
 * 시세 통로를 오가는 메시지 (011 계약 {@code contracts/README.md §①}).
 *
 * <p><b>웹소켓은 OpenAPI가 표현하지 못한다.</b> 그래서 REST처럼 계약 문서와 스키마를 대조할 수
 * 없고, <b>이 클래스와 그 직렬화 테스트가 계약 그 자체</b>다. 필드 이름 하나를 바꾸면 화면이 값을
 * 못 읽는데 컴파일도 테스트도 통과하는 일이 생기므로, {@code TickMessageContractTest}가 나가는
 * 모양을 글자 단위로 고정한다.
 *
 * <p>규약은 세 가지뿐이다. 올라오는 것은 <b>구독 설정</b>과 <b>생존 응답</b>, 내려가는 것은
 * <b>시세</b>와 <b>구독 거부</b>와 <b>생존 확인</b>이다. 주소 체계도 트랜잭션도 영수증도 없다 —
 * 구독 대상이 종목 하나뿐이라 상위 프로토콜이 풀어 주는 문제가 여기에는 없다(research R6).
 */
public final class QuoteStreamMessages {

    private QuoteStreamMessages() {
    }

    /** 올라오는 것 — 종목 목록 전체를 보낸다. 더하고 빼는 계산은 서버가 한다(FR-013). */
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Inbound(String op, List<Long> companyIds) {

        public static final String OP_SUBSCRIBE = "subscribe";
        public static final String OP_PONG = "pong";

        public boolean isSubscribe() {
            return OP_SUBSCRIBE.equals(op);
        }

        public boolean isPong() {
            return OP_PONG.equals(op);
        }

        /** 구독 목록이 없으면 빈 목록으로 본다 — 전부 해제하겠다는 뜻이다. */
        public List<Long> companyIdsOrEmpty() {
            return companyIds == null ? List.of() : companyIds;
        }
    }

    /**
     * 내려가는 시세 한 건.
     *
     * <p><b>수집 채널의 형식과 같은 뜻을 담되 종목 번호로 말한다.</b> 화면의 병합 함수가
     * {@code asOf}로 순서를 판정하므로(`frontend/src/lib/quotes/merge.ts`) 그 필드가 빠지면
     * 값이 뒤로 가는 것을 아무도 막지 못한다.
     */
    public record Tick(
            String type,
            long companyId,
            BigDecimal price,
            BigDecimal prevClose,
            String currency,
            int delayedMinutes,
            BigDecimal changePct,
            String asOf) {

        public static final String TYPE = "quote";

        /**
         * <b>{@code asOf}를 문자열로 들고 있는 것은 의도다.</b> {@link Instant}로 두면 나가는 모양이
         * Jackson의 전역 설정({@code write-dates-as-timestamps})에 좌우된다 — 누군가 그 값을 뒤집는
         * 순간 이 계약이 ISO-8601 문자열에서 epoch 숫자로 바뀌고, 화면의 순서 판정이 통째로 깨진다.
         * 계약은 전역 설정에 기대지 않는다.
         *
         * <p><b>{@code changePct}와 {@code delayedMinutes}를 함께 싣는 것은 계약을 한 벌로 두기
         * 위해서다.</b> 화면의 {@code Quote}가 둘을 필수로 요구하므로, 빼면 받는 쪽이 통로마다
         * 다른 모양을 다뤄야 한다. 등락률은 화면에서도 만들 수 있지만 그러면 산식이 두 벌이 되고
         * 반올림 자리가 갈린다 — {@link QuoteMath} 하나가 두 경로의 값을 만든다.
         */
        public static Tick of(QuoteTick tick) {
            return new Tick(TYPE, tick.companyId(), tick.price(), tick.prevClose(),
                    tick.currency(), tick.delayedMinutes(),
                    QuoteMath.changePct(tick.price(), tick.prevClose()),
                    tick.asOf().toString());
        }
    }

    /**
     * 구독 거부 — <b>그 구독만</b> 거부하고 연결은 유지한다(FR-016).
     *
     * <p>연결을 끊으면 같은 사용자가 보고 있던 <b>다른 종목까지</b> 함께 멈춘다. 자격 없는 종목
     * 하나 때문에 화면 전체가 죽는 것은 과한 처벌이다.
     */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record Error(String type, String code, List<Long> companyIds) {

        public static final String TYPE = "error";
        public static final String SUBSCRIPTION_DENIED = "SUBSCRIPTION_DENIED";

        public static Error subscriptionDenied(List<Long> companyIds) {
            return new Error(TYPE, SUBSCRIPTION_DENIED, companyIds);
        }
    }

    /** 생존 확인. 제한 시간 안에 응답이 없으면 죽은 연결로 본다(FR-017). */
    public record Ping(String op) {

        public static final String OP = "ping";

        public static Ping instance() {
            return new Ping(OP);
        }
    }
}
