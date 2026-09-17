package com.penguinmilk.backend.order;

/**
 * 체결 기준값이 무엇인가 (003 FR-004·FR-031, 2026-09-17 개정).
 *
 * <p>장이 닫혀 있어도 매매할 수 있게 되면서, 화면은 <b>지금 보는 값이 현재가인지 종가인지</b>를
 * 알아야 한다. 값 자체는 같은 계약에서 오므로(FR-031 — 마감 후에도 원천이 마지막 체결가를 유지한다)
 * 숫자만으로는 구분되지 않는다.
 *
 * <p><b>{@code Quote}가 아니라 주문 쪽 응답에 싣는 이유</b>: 시세는 "이 종목의 값이 얼마인가"이고
 * 기준 선택은 "그 값으로 체결할 것인가"라는 주문의 판단이다. 같은 시세를 종목 목록도 읽는데
 * 거기에는 체결이라는 개념이 없다.
 *
 * <p>문자열인 것은 계약이 열거형으로 내려가기 때문이다 — 프론트의 생성된 타입이
 * {@code "live" | "close"}가 되어, 화면이 불리언을 뒤집어 읽을 자리가 없어진다.
 */
public final class PriceBasis {

    /** 장중 — 체결가는 확정 시점 현재가다(미국은 15분 지연 값). */
    public static final String LIVE = "live";

    /** 마감 중 — 체결가는 그 시장의 마지막 종가다(FR-031). */
    public static final String CLOSE = "close";

    private PriceBasis() {
    }

    /** 개폐 판정 하나를 기준 이름으로. 판정의 주인은 {@link MarketHours}이고 여기는 옮기기만 한다. */
    public static String of(boolean marketOpen) {
        return marketOpen ? LIVE : CLOSE;
    }
}
