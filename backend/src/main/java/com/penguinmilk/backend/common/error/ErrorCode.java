package com.penguinmilk.backend.common.error;

import org.springframework.http.HttpStatus;

/**
 * contracts/openapi.yaml Error.code enum과 1:1 (OpenApiDiffTest·GlobalExceptionHandlerTest가 대조).
 * HTTP 상태·retryable 기본값을 코드가 가진다 — 컨트롤러가 상태를 정하지 않는다(R-06).
 */
public enum ErrorCode {

    UNAUTHENTICATED(HttpStatus.UNAUTHORIZED, false, "로그인이 필요합니다"),
    NICKNAME_REQUIRED(HttpStatus.FORBIDDEN, false, "닉네임을 먼저 정해 주세요"),
    NICKNAME_TAKEN(HttpStatus.CONFLICT, false, "이미 사용 중인 닉네임입니다"),
    VALIDATION(HttpStatus.BAD_REQUEST, false, "입력값이 올바르지 않습니다"),
    NOT_FOUND(HttpStatus.NOT_FOUND, false, "찾을 수 없습니다"),
    MARKET_CLOSED(HttpStatus.CONFLICT, false, "지금은 장이 열려 있지 않습니다"),
    INSUFFICIENT_CASH(HttpStatus.CONFLICT, false, "현금이 부족합니다"),
    INSUFFICIENT_QTY(HttpStatus.CONFLICT, false, "보유 수량이 부족합니다"),
    FX_UNAVAILABLE(HttpStatus.SERVICE_UNAVAILABLE, true, "환율 정보가 없습니다 · 다시 시도"),
    QUOTE_UNAVAILABLE(HttpStatus.SERVICE_UNAVAILABLE, true, "일시적으로 불러올 수 없습니다 · 다시 시도"),
    RIVAL_LIMIT(HttpStatus.CONFLICT, false, "라이벌은 20명까지 등록할 수 있습니다"),
    RIVAL_SELF(HttpStatus.CONFLICT, false, "자신을 라이벌로 등록할 수 없습니다"),
    UPSTREAM_UNAVAILABLE(HttpStatus.SERVICE_UNAVAILABLE, true, "일시적으로 불러올 수 없습니다 · 다시 시도"),
    INTERNAL(HttpStatus.INTERNAL_SERVER_ERROR, false, "요청을 처리하지 못했습니다");

    private final HttpStatus httpStatus;
    private final boolean retryableByDefault;
    private final String defaultMessage;

    ErrorCode(HttpStatus httpStatus, boolean retryableByDefault, String defaultMessage) {
        this.httpStatus = httpStatus;
        this.retryableByDefault = retryableByDefault;
        this.defaultMessage = defaultMessage;
    }

    public HttpStatus httpStatus() {
        return httpStatus;
    }

    public boolean retryableByDefault() {
        return retryableByDefault;
    }

    public String defaultMessage() {
        return defaultMessage;
    }
}
