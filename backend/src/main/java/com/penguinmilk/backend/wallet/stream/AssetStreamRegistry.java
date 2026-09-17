package com.penguinmilk.backend.wallet.stream;

import java.io.IOException;
import java.util.Collection;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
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

    private final Map<Long, Set<AssetConnection>> byWallet = new ConcurrentHashMap<>();

    /** 연결 하나. 지갑을 찾을 때 쓸 사용자 번호를 함께 들고 있다. */
    public record AssetConnection(long userId, long walletId, SseEmitter emitter) {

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
