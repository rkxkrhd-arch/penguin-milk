package com.penguinmilk.backend.quote.stream;

import java.util.Collections;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.stereotype.Component;

/**
 * 어떤 종목을 누가 보고 있는가 (011 FR-007·FR-013·FR-032).
 *
 * <p><b>프로세스 메모리에만 둔다.</b> 공유 저장소를 거치지 않는 근거는 {@code research.md} R8에
 * 있다 — {@code deploy/switch-blue-green.sh}가 upstream에 서버를 한 대만 올려서 트래픽을 받는
 * 인스턴스가 항상 하나다. 장부를 밖에 두면 인스턴스가 하나인데 왕복만 늘고, 공유 캐시는
 * {@code maxmemory 384mb}에 축출을 막아 둔 상태라 여유도 없다. <b>여러 인스턴스가 트래픽을 나눠
 * 받게 되는 날</b> 인스턴스 간 전달 계층이 필요해지고, 그 조건은 FR-032에 적혀 있다.
 *
 * <p><b>장부와 연결의 수명이 같다.</b> 연결이 죽었는데 장부에 남아 있으면 아무에게도 닿지 않는
 * 값을 계속 만든다. 그래서 {@link #remove(QuoteSubscriber)}가 전송 쪽의 연결 종료 처리와 한 쌍이다.
 */
@Component
public class QuoteSubscriptions {

    /**
     * 종목 번호 → 그 종목을 보고 있는 구독자들.
     *
     * <p>바깥 맵과 안쪽 집합이 모두 동시 접근에 안전해야 한다. 팬아웃이 도는 중에 구독이 들어오고
     * 나가기 때문이다. 안쪽을 보통 {@code HashSet}으로 두면 그 순간
     * {@code ConcurrentModificationException}이 난다.
     */
    private final Map<Long, Set<QuoteSubscriber>> byCompany = new ConcurrentHashMap<>();

    /**
     * 구독자가 보는 종목 집합을 {@code companyIds}로 맞춘다.
     *
     * <p><b>차이만 반영한다</b>(FR-013). 전부 해제하고 다시 구독하면 그 틈에 도착한 값을 아무도
     * 받지 못한다. 유지되는 종목은 건드리지 않으므로 그 틈이 생기지 않는다.
     */
    public void setSubscriptions(QuoteSubscriber subscriber, Set<Long> companyIds) {
        byCompany.forEach((companyId, subs) -> {
            if (!companyIds.contains(companyId)) {
                detach(companyId, subs, subscriber);
            }
        });
        for (Long companyId : companyIds) {
            byCompany.computeIfAbsent(companyId, k -> ConcurrentHashMap.newKeySet()).add(subscriber);
        }
    }

    /** 구독자를 장부에서 완전히 지운다. 연결이 끊기면 전송 쪽이 부른다(FR-007). */
    public void remove(QuoteSubscriber subscriber) {
        byCompany.forEach((companyId, subs) -> detach(companyId, subs, subscriber));
    }

    /**
     * 그 종목을 보고 있는 구독자들. 아무도 없으면 빈 집합이다.
     *
     * <p>돌려주는 집합은 살아 있는 뷰라 순회 도중 바뀔 수 있다. {@code ConcurrentHashMap}의
     * 집합이므로 순회가 깨지지는 않는다.
     */
    public Set<QuoteSubscriber> subscribersOf(long companyId) {
        return byCompany.getOrDefault(companyId, Collections.emptySet());
    }

    /** 아무도 보지 않는 종목에는 값을 만들지 않는다(FR-007). */
    public boolean isWatched(long companyId) {
        return !subscribersOf(companyId).isEmpty();
    }

    /** 지금 누군가 보고 있는 종목들. 지표와 수집기 구독 목록이 읽는다. */
    public Set<Long> watchedCompanies() {
        return Set.copyOf(byCompany.keySet());
    }

    /** 지표용 — 지금 장부에 올라 있는 구독의 총 개수(연결 수가 아니라 연결×종목이다). */
    public int subscriptionCount() {
        return byCompany.values().stream().mapToInt(Set::size).sum();
    }

    /**
     * 한 종목에서 구독자를 뺀다. <b>빈 집합이 되면 항목 자체를 지운다</b> — 남겨 두면 종목마다
     * 빈 집합이 쌓여 {@link #watchedCompanies()}가 아무도 보지 않는 종목을 계속 돌려준다.
     */
    private void detach(Long companyId, Set<QuoteSubscriber> subs, QuoteSubscriber subscriber) {
        subs.remove(subscriber);
        if (subs.isEmpty()) {
            byCompany.remove(companyId, subs);
        }
    }
}
