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
     * 경계에서의 변환(R-08) — 닉네임 유니크 제약(ux_users_nickname_ci·users_nickname CHECK 경합)만
     * NICKNAME_TAKEN으로 바꾼다. 그 외 무결성 위반(FK·CHECK·멱등 키 등)은 사용자 잘못이 아니거나
     * 각 도메인이 미리 CustomError로 변환했어야 하는 것 — INTERNAL로 흘려 로그를 남긴다.
     */
    @ExceptionHandler(DataIntegrityViolationException.class)
    public ResponseEntity<ErrorResponse> handleDataIntegrity(DataIntegrityViolationException ex) {
        if (isNicknameConstraint(ex)) {
            return ResponseEntity.status(ErrorCode.NICKNAME_TAKEN.httpStatus())
                    .body(ErrorResponse.of(ErrorCode.NICKNAME_TAKEN, ErrorCode.NICKNAME_TAKEN.defaultMessage(),
                            false, RequestIdFilter.currentRequestId(), null));
        }
        return handleUnknown(ex);
    }

    private boolean isNicknameConstraint(Throwable ex) {
        for (Throwable t = ex; t != null; t = t.getCause() == t ? null : t.getCause()) {
            String message = t.getMessage();
            if (message != null && message.contains("ux_users_nickname_ci")) {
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
