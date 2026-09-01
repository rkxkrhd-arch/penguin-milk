package com.penguinmilk.backend.fx;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * 공유 계약 ② 환율 — {@code GET /api/fx/usdkrw} = {@code getUsdKrwRate()}(FR-028 ②).
 * 비로그인도 부른다(security: []). 화면은 이 값으로 `오늘의 기준환율`과 고시 시각을 그리고,
 * stale이면 `⚠ 환율 정보가 지연되고 있습니다`를 붙인다 — 매매는 막지 않는다(FR-019).
 * 성공값이 한 번도 없으면 게이트가 FxUnavailableException을 던지고 전역 핸들러가
 * 503 FX_UNAVAILABLE로 바꾼다 — 이때만 미국 매매가 막힌다.
 */
@RestController
public class FxController {

    private final FxGate fxGate;

    public FxController(FxGate fxGate) {
        this.fxGate = fxGate;
    }

    @GetMapping("/api/fx/usdkrw")
    public FxQuote usdKrw() {
        return fxGate.getUsdKrwRate();
    }
}
