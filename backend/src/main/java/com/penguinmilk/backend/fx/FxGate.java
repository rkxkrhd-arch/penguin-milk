package com.penguinmilk.backend.fx;

import java.time.Instant;
import org.springframework.lang.Nullable;

/**
 * 환율 단일 통과 지점(헌법 III). 원화 환산은 전부 이 게이트 하나를 거친다 —
 * 다른 곳에서 환율을 조회·계산·캐시하는 코드는 금지(ConstitutionArchTest가 검사).
 *
 * <p>{@code at}은 1차가 시그니처만 열어 두었고(헌법 VI) 009 리플레이가 구현했다(FR-039 · S5).
 * {@code null}이면 지금 환율(캐시 → fx_rate 최신 → 마지막 성공값)이고, 값을 주면 <b>그 시점
 * 이하의 최신 고시</b>다. 세션의 환산이 오늘 환율로 새지 않으려면 후자만 써야 한다 —
 * {@code replay} 패키지에서 무인자 호출은 {@code ReplaySourceScanTest}가 막는다(SC-011).
 */
public interface FxGate {

    FxQuote getUsdKrwRate(@Nullable Instant at);

    default FxQuote getUsdKrwRate() {
        return getUsdKrwRate(null);
    }
}
