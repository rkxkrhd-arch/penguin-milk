package com.penguinmilk.backend.common.error;

import com.penguinmilk.backend.common.web.RequestIdFilter;
import java.util.LinkedHashMap;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.ResponseEntity;
import org.springframework.validation.FieldError;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.servlet.resource.NoResourceFoundException;

/**
 * 에러의 유일한 출구(R-06). 서비스·컨트롤러는 try/catch를 두지 않는다 —
 * 알려진 실패는 CustomError를 던지고, 나머지는 그대로 던져 여기서 INTERNAL(500)이 된다.
 * 필터 계층 예외는 FilterExceptionBridge가 이 핸들러로 위임한다.
 * 응답·로그에 실명·이메일·프로필 이미지를 싣지 않는다(헌법 VII) — 원인 스택은 ERROR 로그에만.
 */
@RestControllerAdvice
public class GlobalExceptionHandler {

    private static final Logger log = LoggerFactory.getLogger(GlobalExceptionHandler.class);

    /** schema.sql — 닉네임 대소문자 무시 유니크 인덱스. */
    private static final String NICKNAME_UNIQUE_INDEX = "ux_users_nickname_ci";

    /** schema.sql {@code users.google_sub ... UNIQUE} — PostgreSQL이 자동으로 붙이는 제약명. */
    private static final String GOOGLE_SUB_UNIQUE_CONSTRAINT = "users_google_sub_key";

    @ExceptionHandler(CustomError.class)
    public ResponseEntity<ErrorResponse> handleCustomError(CustomError ex) {
        return ResponseEntity.status(ex.code().httpStatus())
                .body(ErrorResponse.of(ex.code(), ex.userMessage(), ex.retryable(),
                        RequestIdFilter.currentRequestId(), ex.details()));
    }

    @ExceptionHandler(MethodArgumentNotValidException.class)
    public ResponseEntity<ErrorResponse> handleValidation(MethodArgumentNotValidException ex) {
        Map<String, Object> details = new LinkedHashMap<>();
        for (FieldError fieldError : ex.getBindingResult().getFieldErrors()) {
            details.putIfAbsent(fieldError.getField(),
                    fieldError.getDefaultMessage() != null ? fieldError.getDefaultMessage() : "invalid");
        }
        return ResponseEntity.status(ErrorCode.VALIDATION.httpStatus())
                .body(ErrorResponse.of(ErrorCode.VALIDATION, ErrorCode.VALIDATION.defaultMessage(),
                        false, RequestIdFilter.currentRequestId(), details));
    }

    /**
     * 경계에서의 변환(R-08) — 가입 경로의 유니크 위반만 409로 바꾼다.
     *
     * <p>두 제약이 여기로 온다. 닉네임({@code ux_users_nickname_ci})은 다른 사람이 제출 순간 먼저
     * 확정한 경우이고, google_sub({@code users_google_sub_key})는 같은 계정이 동시에 두 번 확정을
     * 시도한 경우다 — 서비스의 사전 조회를 두 요청이 나란히 통과할 수 있어(TOCTOU) DB가 최후 방어선이다.
     * 둘 다 사용자에게는 "이미 있다"는 같은 종류의 실패이므로 409로 나가야 한다. 이걸 놓치면
     * 동시 가입이 500 INTERNAL이 되어 계약("이미 확정된 계정도 409")과 어긋난다(codex 리뷰).
     *
     * <p>그 밖의 무결성 위반(FK·CHECK·멱등 키 등)은 사용자 잘못이 아니거나 각 도메인이 미리
     * CustomError로 변환했어야 하는 것 — INTERNAL로 흘려 로그를 남긴다.
     */
    @ExceptionHandler(DataIntegrityViolationException.class)
    public ResponseEntity<ErrorResponse> handleDataIntegrity(DataIntegrityViolationException ex) {
        if (violates(ex, NICKNAME_UNIQUE_INDEX)) {
            return conflict(ErrorCode.NICKNAME_TAKEN.defaultMessage());
        }
        if (violates(ex, GOOGLE_SUB_UNIQUE_CONSTRAINT)) {
            return conflict("이미 닉네임을 확정한 계정입니다");
        }
        return handleUnknown(ex);
    }

    private ResponseEntity<ErrorResponse> conflict(String userMessage) {
        return ResponseEntity.status(ErrorCode.NICKNAME_TAKEN.httpStatus())
                .body(ErrorResponse.of(ErrorCode.NICKNAME_TAKEN, userMessage, false,
                        RequestIdFilter.currentRequestId(), null));
    }

    /** 드라이버가 제약명을 어느 깊이의 원인에 넣을지 몰라 사슬 전체를 훑는다. */
    private boolean violates(Throwable ex, String constraintName) {
        for (Throwable t = ex; t != null; t = t.getCause() == t ? null : t.getCause()) {
            String message = t.getMessage();
            if (message != null && message.contains(constraintName)) {
                return true;
            }
        }
        return false;
    }

    @ExceptionHandler({org.springframework.web.bind.MissingServletRequestParameterException.class,
            org.springframework.web.method.annotation.MethodArgumentTypeMismatchException.class,
            org.springframework.http.converter.HttpMessageNotReadableException.class})
    public ResponseEntity<ErrorResponse> handleBadRequest(Exception ex) {
        return ResponseEntity.status(ErrorCode.VALIDATION.httpStatus())
                .body(ErrorResponse.of(ErrorCode.VALIDATION, ErrorCode.VALIDATION.defaultMessage(),
                        false, RequestIdFilter.currentRequestId(), null));
    }

    @ExceptionHandler(NoResourceFoundException.class)
    public ResponseEntity<ErrorResponse> handleNoResource(NoResourceFoundException ex) {
        return ResponseEntity.status(ErrorCode.NOT_FOUND.httpStatus())
                .body(ErrorResponse.of(ErrorCode.NOT_FOUND, ErrorCode.NOT_FOUND.defaultMessage(),
                        false, RequestIdFilter.currentRequestId(), null));
    }

    @ExceptionHandler(Exception.class)
    public ResponseEntity<ErrorResponse> handleUnknown(Exception ex) {
        log.error("unhandled exception", ex);
        return ResponseEntity.status(ErrorCode.INTERNAL.httpStatus())
                .body(ErrorResponse.of(ErrorCode.INTERNAL, ErrorCode.INTERNAL.defaultMessage(),
                        false, RequestIdFilter.currentRequestId(), null));
    }
}
