package com.penguinmilk.backend.wallet.stream;

import java.io.IOException;
import java.util.Collection;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

/**
 * 자산 갱신을 받아 갈 연결 장부 (011 FR-018·FR-020·FR-032).
 *
 * <p><b>지갑 번호로 색인한다.</b> 시세가 오면 "그 종목을 들고 있는 지갑"을 찾아야 하는데, 그
 * 질의가 돌려주는 것이 지갑 번호다. 사용자 번호로 색인하면 매번 지갑을 되찾아야 한다.
 *
 * <p><b>한 사람이 탭을 여럿 열 수 있다.</b> 그래서 지갑 하나에 연결이 여럿이고, 전부에게 같은
 * 값을 보낸다.
 *
 * <p>시세 구독 장부와 마찬가지로 프로세스 메모리에만 둔다(FR-032). 전제는 트래픽을 받는
 * 인스턴스가 하나라는 것이고, 그 조건이 깨질 때 필요한 것은 스펙에 적혀 있다.
 */
@Component
public class AssetStreamRegistry {

    /** 열린 순서를 매기는 번호표. 프로세스 안에서만 쓴다. */
    private static final AtomicLong SEQUENCE = new AtomicLong();

    private final Map<Long, Set<AssetConnection>> byWallet = new ConcurrentHashMap<>();

    /**
     * 연결 하나. 지갑을 찾을 때 쓸 사용자 번호를 함께 들고 있다.
     *
     * <p>{@code openSeq}는 상한을 넘었을 때 <b>가장 오래된 것부터</b> 끊기 위한 것이다(FR-029).
     * 시각이 아니라 번호인 이유는, 배포 직후처럼 수십 개가 한꺼번에 붙으면 <b>시각이 같아져
     * 정렬이 무의미해지기</b> 때문이다. 그러면 아무나 끊긴다.
     */
    public record AssetConnection(long userId, long walletId, SseEmitter emitter, long openSeq) {

        public AssetConnection(long userId, long walletId, SseEmitter emitter) {
            this(userId, walletId, emitter, SEQUENCE.incrementAndGet());
        }

        /**
         * 한 건 보낸다.
         *
         * <p>예외를 삼키지 않는다 — 부르는 쪽이 실패한 연결을 장부에서 내린다. 여기서 조용히
         * 넘기면 죽은 연결이 영영 남아 아무에게도 닿지 않는 계산을 계속 만든다.
         */
        public void send(String eventName, Object payload) {
            try {
                emitter.send(SseEmitter.event().name(eventName).data(payload));
            } catch (IOException | IllegalStateException e) {
                throw new IllegalStateException("자산 갱신을 보내지 못했다: wallet=" + walletId, e);
            }
        }
    }

    public AssetConnection add(long userId, long walletId, SseEmitter emitter) {
        AssetConnection connection = new AssetConnection(userId, walletId, emitter);
        byWallet.computeIfAbsent(walletId, key -> ConcurrentHashMap.newKeySet()).add(connection);
        return connection;
    }

    /**
     * 상한을 넘은 만큼 <b>가장 오래된 연결부터</b> 골라 돌려준다 (FR-029).
     *
     * <p>여기서 끊지 않고 고르기만 한다. 끊는 방법은 전송이 아는 일이고, 이 장부는 전송을 모르는
     * 채로 두는 것이 낫다.
     *
     * @param cap 0 이하면 상한을 걸지 않는다
     */
    public List<AssetConnection> overCap(long walletId, int cap) {
        Collection<AssetConnection> open = connectionsOf(walletId);
        if (cap <= 0 || open.size() <= cap) {
            return List.of();
        }
        return open.stream()
                .sorted(Comparator.comparingLong(AssetConnection::openSeq))
                .limit(open.size() - (long) cap)
                .toList();
    }

    /** 인스턴스 전체에서 상한을 넘은 만큼 가장 오래된 연결부터 골라 돌려준다 (FR-029). */
    public List<AssetConnection> overCapAcrossInstance(int cap) {
        List<AssetConnection> all = byWallet.values().stream().flatMap(Set::stream).toList();
        if (cap <= 0 || all.size() <= cap) {
            return List.of();
        }
        return all.stream()
                .sorted(Comparator.comparingLong(AssetConnection::openSeq))
                .limit(all.size() - (long) cap)
                .toList();
    }

    /** 연결 하나를 지운다. 빈 지갑 항목은 남기지 않는다 — 남기면 대상 조회가 헛돈다. */
    public void remove(AssetConnection connection) {
        byWallet.computeIfPresent(connection.walletId(), (key, connections) -> {
            connections.remove(connection);
            return connections.isEmpty() ? null : connections;
        });
    }

    /** 지금 연결이 살아 있는 지갑들. 재계산 대상을 이 집합 안에서만 찾는다(FR-020). */
    public Set<Long> connectedWallets() {
        return Set.copyOf(byWallet.keySet());
    }

    public Collection<AssetConnection> connectionsOf(long walletId) {
        return byWallet.getOrDefault(walletId, Set.of());
    }

    /** 지표용 — 지금 열려 있는 자산 연결 수(FR-030). */
    public int connectionCount() {
        return byWallet.values().stream().mapToInt(Set::size).sum();
    }
}
