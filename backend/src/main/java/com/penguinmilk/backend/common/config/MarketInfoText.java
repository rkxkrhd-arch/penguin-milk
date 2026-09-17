package com.penguinmilk.backend.common.config;

import java.util.List;

/**
 * 저장 데이터가 아닌 고정 문구(FR-027, FR-023·FR-026, research.md R-15·R-09).
 * DB {@code market_info} 테이블을 만들지 않는다(헌법 V).
 */
public final class MarketInfoText {

    /**
     * 매수 확인 다이얼로그 — 국내 시장 기본 정보 3줄. 매도·결과 다이얼로그엔 붙지 않는다.
     *
     * <p><b>{@code ~에만 거래됩니다}에서 고쳤다</b>(003 spec Assumptions, 2026-09-17). 마감 중에도
     * 매매하게 되면서, 밤에 다이얼로그를 연 사람이 이 줄을 읽고 "지금은 거래할 수 없다"로
     * 받아들이게 됐다. 이 세 줄은 확정 버튼 바로 옆에 뜨는 문구라 그 오해가 곧 이탈이다.
     *
     * <p>⚠️ <b>"종가"라고 쓰지 않는다.</b> 국내장은 16:00~18:00에 시간외단일가가 돌아 마감 뒤에도
     * 값이 움직이고 <b>그 가격에 체결된다</b> — 2026-09-17 실측으로 15:31에 252,500이던 삼성전자가
     * 16:42에 254,000으로 체결됐다. 정규장 종가가 아니라 <b>마지막으로 거래된 가격</b>이 맞는
     * 이름이고, 거래가 없는 구간에서는 그것이 곧 정규장 종가라 어느 시각에도 틀리지 않는다.
     */
    public static final List<String> KR_BUY = List.of(
            "09:00–15:30(한국시간)에 거래되고, 그 밖의 시간에는 마지막으로 거래된 가격에 체결됩니다",
            "원화로 바로 결제됩니다",
            "팔 때 증권거래세 0.15%가 붙습니다");

    /** 매수 확인 다이얼로그 — 미국 시장 기본 정보 3줄. 첫 줄의 개정 이유는 {@link #KR_BUY}와 같다. */
    public static final List<String> US_BUY = List.of(
            "한국시간 밤 22:30–05:00에 거래되고, 그 밖의 시간에는 마지막으로 거래된 가격에 체결됩니다(서머타임 21:30–04:00)",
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
