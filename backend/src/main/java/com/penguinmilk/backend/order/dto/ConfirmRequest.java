package com.penguinmilk.backend.order.dto;

import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import java.util.List;
import java.util.Objects;
import java.util.UUID;

/**
 * {@code POST /api/orders} 요청 바디 — openapi {@code OrderConfirm}(allOf {@code OrderRequestBase}).
 * {@code clientOrderId}는 {@code /preview}가 발급한 값(FR-008). {@code saw}는 확정 시점 확인 정보 4항목(FR-007).
 *
 * <p>{@code sawNewsTopicIds}는 그 확인의 <b>정체</b>다 — 뉴스에서 눌러서 연 토픽의 id. 4항목이
 * "몇 개를 봤나"라면 이쪽은 "무엇을 봤나"이고, 주문 목록의 펼침이 이것을 읽는다(004 FR-024).
 *
 * <p><b>{@code Saw} 안에 넣지 않았다.</b> 그 스키마가 불리언 넷이라는 전제를 화면의
 * {@code SAW_ITEMS} 순회와 {@code toSaw}가 쓰고 있어서, 종류가 다른 값을 끼우면 그 전제가 조용히
 * 깨진다. 형제 필드로 둔다.
 */
public record ConfirmRequest(
        @NotNull Long companyId,
        @NotNull @Pattern(regexp = "buy|sell") String side,
        @NotNull @Min(1) Integer qty,
        @NotNull UUID clientOrderId,
        @NotNull Saw saw,
        List<Long> sawNewsTopicIds) {

    /**
     * 비어 있는 것과 없는 것을 여기서 하나로 만든다.
     *
     * <p><b>V3 이후에 체결되는 주문은 언제나 배열을 갖는다.</b> 컬럼의 {@code NULL}은 오직
     * "V3 이전에 체결되어 기록할 방법이 없던 주문"만 뜻해야 한다(003 Assumptions · 004 FR-024).
     * 요청이 필드를 생략했다고 {@code NULL}을 쓰면 오늘 체결된 주문이 화면에서
     * {@code 기록 이전 주문입니다}가 된다.
     *
     * <p>{@code null} 원소를 걸러 내므로 배열 컬럼에 {@code NULL}이 섞이지 않는다 — DB에 CHECK를
     * 두지 않은 이유다. 중복은 같은 기사를 두 번 눌렀을 때 생기고, 화면이 한 번만 보여 주면 되므로
     * 여기서 접는다.
     */
    public ConfirmRequest {
        sawNewsTopicIds = sawNewsTopicIds == null
                ? List.of()
                : sawNewsTopicIds.stream().filter(Objects::nonNull).distinct().toList();
    }
}
