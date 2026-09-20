package com.penguinmilk.backend.replay.dto;

import com.penguinmilk.backend.fx.FxQuote;
import com.penguinmilk.backend.order.dto.CompanyRef;
import java.math.BigDecimal;
import java.util.List;
import org.springframework.lang.Nullable;

/**
 * 계약 {@code ReplayPortfolio} — ④ 내 포트폴리오 변화(009 FR-033 ④ · FR-037 · FR-039).
 *
 * <p>평가는 <b>주차 종가·주차 환율</b>로만 한다. 이 record를 채우는 곳은 {@code ReplayValuationService}
 * 하나이고, 그 서비스는 실시간 현재가를 읽는 코드를 부르지 않는다({@code ReplaySourceScanTest}).
 *
 * @param prevTotalAssetKrw 직전 주차 종료일 기준 총 평가자산. 첫 주차면 시드
 * @param fx                그 주차 시점 환율 게이트 값. 미국 종목을 보유하지 않으면 {@code null}
 */
public record ReplayPortfolio(long totalAssetKrw, long cashKrw, long stockKrw, @Nullable Long prevTotalAssetKrw,
        @Nullable Long changeKrw, @Nullable BigDecimal changePct, long seedKrw, @Nullable FxQuote fx,
        List<PositionView> positions) {

    /** @param priceLocal 그 주차 종가(종목 통화) */
    public record PositionView(CompanyRef company, int qty, BigDecimal avgPriceLocal, BigDecimal avgFxRate,
            BigDecimal priceLocal, long valueKrw, long pnlKrw, BigDecimal pnlPct, BigDecimal weightPct) {
    }
}
