package com.penguinmilk.backend.quote.stream;

import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.LongAdder;
import org.springframework.stereotype.Component;

/**
 * 종목당 최신 값 하나만 남긴다 (011 FR-006 · SC-003).
 *
 * <p><b>큐가 아니라 맵인 것이 요점이다.</b> 장중에는 원천이 화면이 그릴 수 있는 속도보다 빠르게
 * 값을 보낸다. 큐에 쌓으면 생산이 소비보다 빠른 동안 무한히 자라고, 상한을 두면 <b>무엇을 버릴지</b>
 * 를 정해야 한다. 덮어쓰기는 그 질문이 아예 없다 — 버퍼가 종목 수를 넘지 않고, 남는 것은 항상
 * 가장 최근 값이다.
 *
 * <p>이 최적화가 가능한 이유는 시세가 <b>최신 값만 의미 있는 데이터</b>이기 때문이다. 중간 값을
 * 버려도 결과가 같다. 체결 내역이었다면 못 한다 — 그쪽은 쌓이는 데이터라 하나를 버리면 그만큼
 * 사라진다.
 *
 * <p><b>플러시 주기를 여기에 두지 않는다.</b> 주기를 정하는 것은 부하 측정의 몫이고(T037),
 * 그 전에 상수를 박으면 근거 없는 상수가 주석만 남긴 채 굳는다. 이 클래스는 모으고 비우는 일만
 * 하고, 언제 비울지는 부르는 쪽이 정한다.
 */
@Component
public class QuoteConflator {

    /** 종목 번호 → 아직 내보내지 않은 가장 최근 값. */
    private final Map<Long, QuoteTick> pending = new ConcurrentHashMap<>();

    /**
     * 세는 값 둘. {@code volatile long}에 {@code ++}를 쓰면 원자적이지 않아 스레드가 둘 이상일 때
     * 조용히 덜 세고, 이 숫자로 설정값을 정할 것이라(T037) 덜 센 값을 쓰면 안 된다. 토픽이 둘이라
     * 컨슈머 스레드도 둘이다.
     */
    private final LongAdder dropped = new LongAdder();

    private final LongAdder superseded = new LongAdder();

    /**
     * 값 하나를 받는다. 같은 종목의 더 새로운 값만 남는다.
     *
     * <p>{@code merge}를 쓰는 이유는 읽고 비교해서 쓰는 사이에 다른 스레드가 끼어드는 것을 막기
     * 위해서다. 그 틈이 열리면 늦게 출발한 값이 최신 값을 덮는다.
     *
     * @return 실제로 반영했으면 {@code true}, 낡은 값이라 버렸으면 {@code false}
     */
    public boolean accept(QuoteTick tick) {
        QuoteTick kept = pending.merge(tick.companyId(), tick, (existing, incoming) -> {
            if (!incoming.isNewerThan(existing)) {
                return existing;
            }
            // 아직 내보내지 않은 값을 덮었다. 이것이 컨플레이션으로 접힌 중간 값이다.
            superseded.increment();
            return incoming;
        });
        boolean applied = kept == tick;
        if (!applied) {
            dropped.increment();
        }
        return applied;
    }

    /**
     * 모인 것을 전부 꺼내고 버퍼를 비운다.
     *
     * <p><b>꺼내는 동안 들어온 값은 다음 차례로 간다.</b> 키를 하나씩 제거하며 읽으므로 이 메서드가
     * 도는 중에 도착한 값이 사라지지 않는다. 맵을 통째로 갈아 끼우면 그 사이의 값이 새 맵과 옛 맵에
     * 갈려 한쪽이 버려질 수 있다.
     */
    public List<QuoteTick> drain() {
        return pending.keySet().stream()
                .map(pending::remove)
                .filter(java.util.Objects::nonNull)
                .toList();
    }

    /** 지금 대기 중인 종목 수. <b>종목 수를 넘으면 안 된다</b> — 넘으면 맵이 아니라 큐가 된 것이다. */
    public int pendingCount() {
        return pending.size();
    }

    /**
     * 순서가 뒤집혀 들어와 <b>거절한</b> 누적 개수(FR-030).
     *
     * <p>컨플레이션으로 접힌 값이 아니다. 접힌 값은 {@link #supersededCount()}가 센다. 둘을 섞으면
     * 부하 측정에서 "컨플레이션이 얼마나 줄였나"와 "원천이 얼마나 뒤섞여 오나"를 구분할 수 없다.
     */
    public long droppedCount() {
        return dropped.sum();
    }

    /**
     * 내보내기 전에 새 값이 덮어 <b>접힌</b> 누적 개수(FR-030).
     *
     * <p><b>컨플레이션의 효과가 이 값이다.</b> 들어온 건수 대비 이 값이 클수록 화면으로 나가는 양을
     * 그만큼 줄인 것이다. 0에 가깝다면 플러시 주기가 짧아 모을 틈이 없다는 뜻이고, 그때는 주기를
     * 늘리는 편이 낫다(T037).
     */
    public long supersededCount() {
        return superseded.sum();
    }
}
