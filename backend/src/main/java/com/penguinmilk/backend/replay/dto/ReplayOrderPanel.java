package com.penguinmilk.backend.replay.dto;

import com.penguinmilk.backend.fx.FxQuote;
import com.penguinmilk.backend.order.dto.CompanyRef;
import java.math.BigDecimal;
import org.springframework.lang.Nullable;

/**
 * 계약 {@code ReplayOrderPanel} — 세션 주문 패널(009 FR-030·FR-039). 1차 {@code OrderPanel}과 다른 점은
 * 현재가 자리에 <b>주차 종가</b>가 오는 것뿐이다.
 *
 * @param closeLocal 커서 이하 마지막 거래일 종가. 일봉이 없으면 {@code null}
 * @param maxBuyQty  {@code floor(현금 / (종가 × (1 + 위탁수수료율) × 환율))}. 종가가 없으면 {@code null}
 */
public record ReplayOrderPanel(AsOfBadge asOf, boolean tradable, CompanyRef company, @Nullable BigDecimal closeLocal,
        @Nullable FxQuote fx, long cashKrw, int holdingQty, @Nullable Integer maxBuyQty) {
}
