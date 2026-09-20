package com.penguinmilk.backend.quote.stream;

import java.math.BigDecimal;
import java.time.Instant;

/**
 * 전파 계층을 흐르는 시세 한 건 (011 FR-014).
 *
 * <p><b>{@code asOf}가 순서와 중복 판정의 유일한 기준이다.</b> 도착 순서를 믿지 않는다 —
 * 수집기 재연결, 주기 조회와 실시간의 겹침, 컨슈머 재시작이 모두 늦게 출발한 값을 먼저 도착하게
 * 만든다. 화면도 같은 값으로 판정하므로({@code frontend/src/lib/quotes/merge.ts}) 서버와
 * 클라이언트의 판정 기준이 하나다.
 *
 * <p><b>{@code asOf}에는 원천이 정한 지연이 이미 반영되어 있다.</b> 미국 종목의 값이 15분 전인
 * 것은 정상이며 이 계층은 그것을 보정하지 않는다(011 FR-001a).
 *
 * <p><b>{@code currency}와 {@code delayedMinutes}는 종목의 성질이지 시세의 성질이 아니다.</b>
 * 수집 채널에는 둘 다 없고, 컨슈머가 {@code (market, code)}로 종목을 찾을 때 함께 실어 준다.
 * 여기 담아 두는 이유는 전파 계층 뒤쪽에서 종목을 다시 조회하지 않기 위해서다 — 틱마다 조회하면
 * 장중에 초당 수십 번이 된다.
 */
public record QuoteTick(
        long companyId,
        BigDecimal price,
        BigDecimal prevClose,
        String currency,
        int delayedMinutes,
        Instant asOf) {

    public QuoteTick {
        if (price == null || asOf == null) {
            throw new IllegalArgumentException("price와 asOf는 필수다 — asOf가 없으면 순서를 판정할 수 없다");
        }
    }

    /**
     * 이 값이 {@code other}보다 새로운가.
     *
     * <p><b>같은 시각에 같은 값이면 새롭지 않다.</b> 원천이 같은 체결을 두 번 보내거나 주기 조회와
     * 실시간이 같은 값을 물어 오는 일이 실제로 생기는데, 그때 상태를 갈아 끼우면 아무것도 바뀌지
     * 않은 리렌더가 구독자 전원에게 나간다.
     *
     * <p><b>같은 시각에 값이 다르면 새롭다.</b> 원천이 주는 시각이 초 단위라 한 초에 체결이 여러 번
     * 나는 것이 정상이기 때문이다. 시각만으로 판정하면 그 초의 첫 체결 가격이 굳는다.
     *
     * @param other 비교 대상. {@code null}이면 "가진 것이 없다"는 뜻이라 항상 새롭다
     */
    public boolean isNewerThan(QuoteTick other) {
        if (other == null || asOf.isAfter(other.asOf)) {
            return true;
        }
        // 같은 시각이라도 값이 달라졌으면 새 값이다. 원천이 주는 시각이 초 단위이기 때문이다
        // (KIS 실시간 체결가는 HHMMSS로 온다). 장중에 활발한 종목은 한 초에 체결이 여러 번 나는데,
        // 시각만 보고 거절하면 그 초의 첫 체결 가격이 굳고 나머지가 전부 버려진다.
        // 부하 측정(T036)에서 실제로 이렇게 버려지는 것을 확인하고 고쳤다.
        return asOf.equals(other.asOf) && price.compareTo(other.price) != 0;
    }
}
