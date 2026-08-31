package com.penguinmilk.backend.fx;

import com.penguinmilk.backend.common.error.CustomError;
import com.penguinmilk.backend.common.error.ErrorCode;

/** 성공값이 한 번도 없는 상태(FR-019와 구분되는 유일한 차단 상태, clarify Q4) — 503, retryable. */
public class FxUnavailableException extends CustomError {

    public FxUnavailableException() {
        super(ErrorCode.FX_UNAVAILABLE);
    }
}
