package com.penguinmilk.backend.quote.stream;

import java.util.List;

/**
 * 플러시 한 번에 나온 시세 묶음을 받아 가는 쪽 (011 FR-008).
 *
 * <p><b>왜 컨플레이터를 직접 비우게 하지 않나.</b> 버퍼를 비우는 일은 한 번만 일어나야 한다.
 * 소비자가 각자 {@link QuoteConflator#drain()}을 부르면 먼저 부른 쪽이 값을 가져가고 나머지는
 * 빈손이 된다 — 시세는 오는데 자산이 안 움직이거나 그 반대가 되고, 어느 쪽이 이겼는지는 스레드
 * 스케줄에 달려 재현조차 되지 않는다.
 *
 * <p>그래서 비우는 주체를 하나로 두고({@link QuoteStreamPublisher}) 나온 묶음을 <b>같은
 * 목록으로</b> 나눠 준다. 시세 통로도 자산 푸시도 이 인터페이스의 구현일 뿐이다.
 */
public interface QuoteTickListener {

    /**
     * 이번 플러시에 나온 시세들.
     *
     * <p><b>여기서 오래 머물면 다음 플러시가 밀린다.</b> 무거운 일은 자기 쪽에서 모아 두고 자기
     * 주기에 처리한다 — 자산 푸시가 그렇게 한다.
     *
     * <p>예외를 던져도 다른 청취자에게 영향을 주지 않는다. 부르는 쪽이 하나씩 감싼다.
     */
    void onTicks(List<QuoteTick> ticks);
}
