package com.penguinmilk.backend.scoring.dto;

import com.penguinmilk.backend.order.dto.CompanyRef;
import com.penguinmilk.backend.order.dto.Saw;
import com.penguinmilk.backend.wallet.Order;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;

/**
 * openapi {@code MyOrder} — {@code GET /api/users/me/orders} 항목 (FR-019·020).
 *
 * <p><b>본인만 본다.</b> 그래서 {@code executedAt}·{@code qty}가 있어도 된다 — FR-015의
 * 비노출 규칙은 <b>타인</b> 포트폴리오 열람에 걸리는 것이다.
 *
 * <p><b>{@code sawNewsTopics}의 {@code null}과 빈 목록은 다르다.</b> {@code null}은 003 FR-007
 * 이전에 체결되어 기록할 방법이 없던 주문이고, 빈 목록은 목록을 훑기만 하고 기사를 열지 않은
 * 주문이다. 화면이 그 둘을 다르게 적으므로({@code 기록 이전 주문입니다} / {@code 목록을 훑었습니다})
 * 여기서 하나로 뭉개면 안 된다.
 *
 * <p>필드가 계약과 정확히 같아야 한다. 003이 만들어 둔 {@code order.dto.MyOrderResponse}는
 * {@code fxRate}·{@code amountKrw}·{@code feeKrw}·{@code taxKrw}가 더 있어 계약과 어긋났고
 * 쓰이지도 않았다 — 004가 이 경로를 가져오면서 그것을 지우고 이 타입으로 대체한다.
 */
public record MyOrder(
        long orderId,
        OffsetDateTime executedAt,
        CompanyRef company,
        String side,
        int qty,
        BigDecimal priceLocal,
        Saw saw,
        List<SawNewsTopic> sawNewsTopics,
        OrderMetrics metrics,
        T1 t1) {

    /**
     * 그 주문에서 눌러서 연 토픽 한 줄 (003 FR-007 · FR-024).
     *
     * @param title 생성 전이면 {@code null} — 화면이 `M/D 토픽`으로 대체한다. 서버가 한국어
     *              문구를 갖지 않는다
     */
    public record SawNewsTopic(long id, String title, LocalDate date) {
    }

    /**
     * 체결 시점의 참고 지표 (003 FR-030 · 004 FR-029, V5).
     *
     * <p><b>{@code MyOrder.metrics} 자체가 {@code null}이면 V5 이전 주문이다</b> — 기록할 방법이
     * 없었다. 객체는 있는데 {@code per}·{@code pbr}이 {@code null}이면 그때 그 종목의 자료가
     * 없었다는 뜻이다(헌법 II — 0으로 채우지 않는다). 화면이 두 경우를 다르게 적으므로
     * {@code sawNewsTopics}와 같은 방식으로 {@code null}과 빈 값을 가른다.
     *
     * <p><b>업종 평균이 없다.</b> 값만 주고 해석은 읽는 쪽에 맡긴다 — 과거 업종 평균은 뷰라
     * 남아 있지 않고, 지금 평균을 실어 보내면 시점이 다른 두 수가 한 줄에 서게 된다.
     *
     * <p>⚠️ <b>이름이 {@code Metrics}가 아닌 이유.</b> springdoc은 <b>단순 클래스 이름</b>으로
     * 스키마를 잡는다. {@code MetricService.Metrics}(002 참고 지표 응답, {@code items} 하나)가
     * 이미 그 이름을 쓰고 있어서, 같은 이름을 쓰면 생성 문서에서 한쪽이 다른 쪽을 덮어쓴다 —
     * 실제로 {@code GET /api/companies/{companyId}/metrics}의 계약 검사가 깨졌다. 패키지가
     * 달라도 소용없다.
     */
    public record OrderMetrics(BigDecimal per, BigDecimal pbr) {

        /** 주문 행이 기록한 것을 그대로 옮긴다. 기록 이전 주문이면 {@code null}. */
        public static OrderMetrics of(Order order) {
            return order.isMetricRecorded()
                    ? new OrderMetrics(order.getMetricPer(), order.getMetricPbr())
                    : null;
        }
    }

    /**
     * T+1 채점 결과 (FR-019).
     *
     * @param status      {@code pending} → 화면 `채점 대기` · {@code scored}
     * @param closeLocal  T+1 종가(종목 통화). 미채점이면 {@code null}
     * @param returnPct   성과율 <b>% 단위</b>. 저장은 소수({@code orders.score_return})라 ×100 한 값이다.
     *                    매수 (종가 − 체결가) ÷ 체결가, 매도는 부호 반대
     */
    public record T1(String status, BigDecimal closeLocal, BigDecimal returnPct) {

        public static final String PENDING = "pending";
        public static final String SCORED = "scored";

        /** 아직 T+1 종가가 확정되지 않은 주문. 다음 폴링에서 채점된다. */
        public static T1 pending() {
            return new T1(PENDING, null, null);
        }
    }
}
