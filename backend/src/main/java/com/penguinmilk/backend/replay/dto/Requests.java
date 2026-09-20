package com.penguinmilk.backend.replay.dto;

import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;

/**
 * 009 세션 경로의 요청 몸통 넷. 주문 몸통은 1차 {@code order.dto.PreviewRequest}·{@code ConfirmRequest}를
 * 그대로 쓴다(계약이 {@code OrderRequestBase}·{@code OrderConfirm}을 재사용한다).
 */
public final class Requests {

    private Requests() {
    }

    /** {@code POST /api/replay/sessions} — 프리셋 식별자만 받는다. 자유 구간 인자는 없다(FR-020). */
    public record Start(@NotNull Long presetId) {
    }

    /**
     * {@code POST .../advance} — 화면이 보고 있는 주차. <b>일치 확인에만</b> 쓰고 목적지로 쓰지 않는다(FR-042).
     */
    public record Advance(@NotNull @Min(1) Integer currentWeek) {
    }

    /** {@code POST .../finish} — {@code skip}은 채점으로, {@code quit}은 일반 화면으로(FR-032). */
    public record Finish(@NotNull @Pattern(regexp = "skip|quit") String reason) {
    }

    /** {@code POST .../views} — 그 주차에 연 토픽(FR-047). */
    public record View(@NotNull Long topicId) {
    }
}
