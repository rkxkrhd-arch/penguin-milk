package com.penguinmilk.backend.common.config;

import java.util.List;

/**
 * 저장 데이터가 아닌 고정 문구(FR-027, FR-023·FR-026, research.md R-15·R-09).
 * DB {@code market_info} 테이블을 만들지 않는다(헌법 V).
 */
public final class MarketInfoText {

    /** 매수 확인 다이얼로그 — 국내 시장 기본 정보 3줄. 매도·결과 다이얼로그엔 붙지 않는다. */
    public static final List<String> KR_BUY = List.of(
            "09:00–15:30(한국시간)에만 거래됩니다",
            "원화로 바로 결제됩니다",
            "팔 때 증권거래세 0.15%가 붙습니다");

    /** 매수 확인 다이얼로그 — 미국 시장 기본 정보 3줄. */
    public static final List<String> US_BUY = List.of(
            "한국시간 밤 22:30–05:00에 거래됩니다(서머타임 21:30–04:00)",
            "15분 지연 시세로 체결되고 환율이 적용됩니다",
            "팔아서 남은 이익에는 한국이 세금을 부과합니다");

    /** 미국 매도 확인 다이얼로그 — 양도소득세 안내 3줄. 표시 전용(FR-026). */
    public static final List<String> US_SELL_CAPITAL_GAINS = List.of(
            "미국이 아니라 한국이 부과합니다",
            "연 250만원까지 공제되고 이듬해 5월에 신고합니다",
            "잔고에서 바로 빠지지 않습니다");

    /** 매수 확인 다이얼로그의 시장 정보 3줄. 국내/미국 구분. */
    public static List<String> buyInfo(String market) {
        return "US".equals(market) ? US_BUY : KR_BUY;
    }

    private MarketInfoText() {
    }
}
