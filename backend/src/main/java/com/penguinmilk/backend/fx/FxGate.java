package com.penguinmilk.backend.fx;

import java.time.Instant;
import org.springframework.lang.Nullable;

/**
 * 환율 단일 통과 지점(헌법 III). 원화 환산은 전부 이 게이트 하나를 거친다 —
 * 다른 곳에서 환율을 조회·계산·캐시하는 코드는 금지(ConstitutionArchTest가 검사).
 * at은 2차 리플레이 대비 시그니처만 열어 둔 것(헌법 VI) — 1차 구현은 무시한다.
 */
public interface FxGate {

    FxQuote getUsdKrwRate(@Nullable Instant at);

    default FxQuote getUsdKrwRate() {
        return getUsdKrwRate(null);
    }
}
