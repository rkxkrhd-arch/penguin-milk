package com.penguinmilk.backend.common.error;

import java.util.Map;

/**
 * 유일한 도메인 예외. 알려진 실패는 이걸 던지고, 그 외 예외는 잡지 않는다 —
 * 전부 GlobalExceptionHandler(유일한 출구)가 ErrorResponse로 바꾼다(R-06).
 */
public class CustomError extends RuntimeException {

    private final ErrorCode code;
    private final String userMessage;
    private final boolean retryable;
    private final transient Map<String, Object> details;

    public CustomError(ErrorCode code) {
        this(code, code.defaultMessage(), code.retryableByDefault(), null, null);
    }

    public CustomError(ErrorCode code, String userMessage) {
        this(code, userMessage, code.retryableByDefault(), null, null);
    }

    public CustomError(ErrorCode code, String userMessage, Map<String, Object> details) {
        this(code, userMessage, code.retryableByDefault(), details, null);
    }

    public CustomError(ErrorCode code, String userMessage, boolean retryable, Map<String, Object> details,
            Throwable cause) {
        super(code + ": " + userMessage, cause);
        this.code = code;
        this.userMessage = userMessage;
        this.retryable = retryable;
        this.details = details;
    }

    public ErrorCode code() {
        return code;
    }

    public String userMessage() {
        return userMessage;
    }

    public boolean retryable() {
        return retryable;
    }

    public Map<String, Object> details() {
        return details;
    }
}
