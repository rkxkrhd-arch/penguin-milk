package com.penguinmilk.backend.ranking;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

public interface RankingSnapshotRepository extends JpaRepository<RankingSnapshot, Long> {

    /** 복원 — 최신 배치 전체(같은 {@code capturedAt}). */
    List<RankingSnapshot> findByCapturedAt(OffsetDateTime capturedAt);

    /** 최신 배치 식별자. 스냅샷이 하나도 없으면 비어 있다. */
    @Query("select max(s.capturedAt) from RankingSnapshot s")
    Optional<OffsetDateTime> findMaxCapturedAt();

    /** MDD 입력 — 내 시계열, 오래된 것부터. {@code idx_ranksnap_user}가 받는다(FR-022). */
    List<RankingSnapshot> findByUserIdOrderByCapturedAtAsc(Long userId);

    /**
     * 스냅샷 잡의 중복 실행 방지 — blue/green 두 인스턴스가 같은 정각에 깨어난다.
     *
     * <p>트랜잭션 잠금이라 커밋·롤백 때 자동으로 풀린다. 잠금 라이브러리(ShedLock 등)를 들이지 않은 이유는
     * 이 한 줄로 끝나기 때문이다(헌법 V). 못 잡은 쪽은 그냥 종료한다 — 다음 정각에 다시 온다.
     *
     * @return 잠금을 얻었으면 {@code true}
     */
    @Query(value = "select pg_try_advisory_xact_lock(hashtext('ranking-snapshot'))", nativeQuery = true)
    boolean tryLockSnapshotJob();
}
