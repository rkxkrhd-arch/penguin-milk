package com.penguinmilk.backend.common.error;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.OffsetDateTime;
import java.util.Map;

/** 공유 계약 ④ — openapi.yaml Error 스키마. message는 그대로 화면에 보이는 문구다. */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record ErrorResponse(
        String code,
        String message,
        boolean retryable,
        String requestId,
        OffsetDateTime timestamp,
        Map<String, Object> details) {

    public static ErrorResponse of(ErrorCode code, String message, boolean retryable, String requestId,
            Map<String, Object> details) {
        return new ErrorResponse(code.name(), message, retryable, requestId, OffsetDateTime.now(), details);
    }
}
