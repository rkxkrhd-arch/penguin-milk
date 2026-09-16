package com.penguinmilk.backend.order.dto;

import com.penguinmilk.backend.fx.FxQuote;
import java.math.BigDecimal;
import java.util.List;
import java.util.UUID;

/**
 * {@code POST /api/orders/preview} — openapi {@code OrderPreview} (allOf {@code Costs}).
 * <b>체결하지 않는다.</b> 수치는 "예상". {@code clientOrderId}가 멱등 키(FR-008, research.md R-13).
 *
 * @param fees         국내 매수 1줄(commission) / 국내 매도 2줄(+transferTax) / 미국 매수 1줄 / 미국 매도 2줄(+secFee)
 * @param settleKrw    매수 총 출금액({@code amount+fee}) | 매도 총 입금액({@code amount−fee−tax})
 * @param fx           미국만. 국내는 {@code null}. {@code stale}이면 다이얼로그에 ⚠
 * @param marketInfo   매수만 3줄(상수). 매도는 빈 배열
 * @param capitalGains 미국 매도만. 표시 전용(FR-026). 그 외 {@code null}
 *
 * <p>통화 필드가 따로 없다 — 계약 {@code OrderPreview}(allOf {@code Costs})에 없고 화면은 {@code company.currency}를
 * 읽는다. 009 {@code ReplayContractTest}가 이 스키마를 계약과 속성 단위로 대조하면서 드러나 걷어냈다(헌법 I).
 */
public record OrderPreviewResponse(
        UUID clientOrderId,
        CompanyRef company,
        String side,
        int qty,
        BigDecimal priceLocal,
        long amountKrw,
        List<FeeLine> fees,
        long feeKrw,
        long taxKrw,
        long settleKrw,
        long cashAfterKrw,
        FxQuote fx,
        List<String> marketInfo,
        CapitalGainsView capitalGains) {
}
